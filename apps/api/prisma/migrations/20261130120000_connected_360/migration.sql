-- Gestão 360 1.0 — Conexão 360
-- Aditiva e idempotente: só acrescenta colunas/índice e preenche vínculos vazios.

-- 1) Pendências de impacto registram quem resolveu, quando e com qual observação.
ALTER TABLE "ImpactAnalysisItem" ADD COLUMN IF NOT EXISTS "resolvedAt" TIMESTAMP(3);
ALTER TABLE "ImpactAnalysisItem" ADD COLUMN IF NOT EXISTS "resolvedById" TEXT;
ALTER TABLE "ImpactAnalysisItem" ADD COLUMN IF NOT EXISTS "resolutionNote" TEXT;

DO $$
BEGIN
  ALTER TABLE "ImpactAnalysisItem"
    ADD CONSTRAINT "ImpactAnalysisItem_resolvedById_fkey"
    FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "ImpactAnalysisItem_companyId_responsibleUserId_status_idx"
  ON "ImpactAnalysisItem"("companyId", "responsibleUserId", "status");

-- Estado legado "DONE" (gravado pela versão anterior) passa a "RESOLVED".
UPDATE "ImpactAnalysisItem" SET "status" = 'RESOLVED' WHERE "status" = 'DONE';

-- 2) Tratativa ligada ao primeiro desvio do mesmo indicador/período (só onde não há vínculo).
UPDATE "TreatmentCase" t
SET "deviationId" = d."id"
FROM (
  SELECT DISTINCT ON (dv."companyId", dv."indicatorId", dv."periodRef")
         dv."id", dv."companyId", dv."indicatorId", dv."periodRef"
  FROM "Deviation" dv
  WHERE dv."deletedAt" IS NULL
  ORDER BY dv."companyId", dv."indicatorId", dv."periodRef", dv."openedAt" ASC, dv."createdAt" ASC, dv."id" ASC
) d
WHERE t."deviationId" IS NULL
  AND t."companyId" = d."companyId"
  AND t."indicatorId" = d."indicatorId"
  AND t."periodRef" = d."periodRef";

-- 3) Planos criados a partir de desvios entram na tratativa do mesmo indicador/período.
UPDATE "ActionPlan" a
SET "treatmentId" = t."id"
FROM "Deviation" d, "TreatmentCase" t
WHERE a."treatmentId" IS NULL
  AND a."deletedAt" IS NULL
  AND a."deviationId" = d."id"
  AND a."companyId" = d."companyId"
  AND d."deletedAt" IS NULL
  AND t."companyId" = a."companyId"
  AND t."indicatorId" = d."indicatorId"
  AND t."periodRef" = d."periodRef";

-- 4) Tratativa presa antes da fase de ações (o plano existia, mas a tratativa nunca
--    foi sincronizada) passa a refletir os planos, pela mesma regra da API. Situações
--    já na fase de ações ou decididas (evidência, reavaliação, resolvida...) não mudam.
WITH agg AS (
  SELECT a."companyId", a."treatmentId" AS id,
         bool_and(a."status" IN ('DONE', 'DONE_LATE', 'CANCELLED', 'EFFECTIVE', 'INEFFECTIVE')) AS all_final,
         bool_or(
           a."dueDate" IS NOT NULL
           AND a."dueDate" < NOW()
           AND a."status" NOT IN ('DONE', 'DONE_LATE', 'CANCELLED', 'EFFECTIVE', 'INEFFECTIVE')
         ) AS any_overdue
  FROM "ActionPlan" a
  WHERE a."treatmentId" IS NOT NULL AND a."deletedAt" IS NULL
  GROUP BY a."companyId", a."treatmentId"
),
target AS (
  SELECT "companyId", id,
         (CASE WHEN all_final THEN 'AWAITING_REEVALUATION'
               WHEN any_overdue THEN 'ACTIONS_OVERDUE'
               ELSE 'ACTIONS_IN_PROGRESS' END)::"TreatmentStatus" AS status
  FROM agg
)
UPDATE "TreatmentCase" t
SET "status" = target.status, "updatedAt" = NOW()
FROM target
WHERE t."id" = target.id
  AND t."companyId" = target."companyId"
  AND t."status" IN (
    'OUT_OF_GOAL', 'AWAITING_CAUSE_ANALYSIS', 'CAUSE_ANALYSIS_CREATED',
    'MEETING_SCHEDULED', 'MEETING_COMPLETED', 'ACTION_PLAN_CREATED'
  )
  AND t."status" <> target.status;

-- 5) Tratativa cujo desvio já tem causa analisada (e ainda sem plano) deixa de "aguardar análise".
UPDATE "TreatmentCase" t
SET "status" = 'CAUSE_ANALYSIS_CREATED', "updatedAt" = NOW()
FROM "Deviation" d
WHERE t."deviationId" = d."id"
  AND t."companyId" = d."companyId"
  AND d."deletedAt" IS NULL
  AND t."status" IN ('OUT_OF_GOAL', 'AWAITING_CAUSE_ANALYSIS')
  AND NOT EXISTS (
    SELECT 1 FROM "ActionPlan" a
    WHERE a."treatmentId" = t."id" AND a."companyId" = t."companyId" AND a."deletedAt" IS NULL
  )
  AND (
    (d."rootCause" IS NOT NULL AND btrim(d."rootCause") <> '')
    OR EXISTS (SELECT 1 FROM "DeviationAnalysis" da WHERE da."deviationId" = d."id")
  );
