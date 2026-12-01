import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { Prisma, type TimeClockEntry } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditWriterService, type AuditActor } from '../../common/audit/audit-writer.service';
import { WorkItemEventBus } from '../my-day/work-item-event-bus';
import { AccessService } from '../access/access.service';
import { AuthPayload } from '../auth/auth.types';
import { VacationService, type DayCoverage } from './vacation.service';
import { detectDayOccurrences } from './attendance.logic';
import { TimeBankService } from './time-bank.service';
import {
  addDays,
  attributePunches,
  chainHash,
  companyTimeToUtc,
  dayKeyFor,
  dayRuleFromSchedule,
  effectiveWorkedMinutes,
  COMPANY_UTC_OFFSET_MINUTES,
  enumerateDays,
  evaluateDay,
  isValidDayKey,
  monthBounds,
  nationalHolidaysFor,
  parsePunchCsv,
  periodRefOf,
  plannedMinutesFromSchedule,
  previousMonthRef,
  ruleCrossesMidnight,
  validateCycleRules,
  validateProposedTimes,
  validateWeeklyRules,
  weekdayOf,
  type ScheduleRules,
  type ToleranceMark,
} from './time-clock.logic';

const MODULE = 'personnel';
/** Motivos categorizados de ajuste/abono. */
const ADJUSTMENT_CATEGORIES = ['ESQUECIMENTO', 'ATESTADO', 'TRABALHO_EXTERNO', 'TREINAMENTO', 'VIAGEM', 'OUTRO'];
/** Intervalo mínimo entre batidas do mesmo usuário (anti clique duplo). */
const MIN_PUNCH_INTERVAL_MS = 60_000;
const DEFAULT_TOLERANCE_MINUTES = 10;
const CALCULATION_ALGORITHM_VERSION = 'journey-v2.1';
const COMPANY_TIMEZONE = 'America/Sao_Paulo';

type Tx = Prisma.TransactionClient;
type PunchContext = {
  ip?: string;
  userAgent?: string;
  verifiedBiometricAttemptId?: string;
  sourceOverride?: 'FACIAL_KIOSK';
  auditActor?: AuditActor;
  createdById?: string | null;
};

@Injectable()
export class PersonnelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriterService,
    private readonly workItems: WorkItemEventBus,
    private readonly vacations: VacationService,
    private readonly access: AccessService,
    private readonly timeBank: TimeBankService,
  ) {}

  // ------------------------------ Batida ------------------------------

  async punch(me: AuthPayload, body: any = {}, ctx?: PunchContext) {
    const syncId = normalizeSyncId(body?.syncId);

    // Retry após resposta perdida: devolve a mesma marcação antes de verificar
    // fechamento da competência ou a janela anti-duplo-clique.
    if (syncId) {
      const existing = await this.prisma.timeClockEntry.findFirst({ where: { companyId: me.companyId, syncId } });
      if (existing) return this.idempotentPunchResult(me, existing);
    }

    const now = new Date();
    const dayKey = await this.attributedDayKeyFor(me.companyId, me.sub, now);
    await this.assertPeriodOpen(me.companyId, periodRefOf(dayKey));

    const [company, user, profile] = await Promise.all([
      this.prisma.company.findUnique({ where: { id: me.companyId }, select: { name: true, cnpj: true } }),
      this.prisma.user.findFirst({
        where: { id: me.sub, companyId: me.companyId, active: true, deletedAt: null },
        select: { id: true, name: true, branchId: true },
      }),
      this.prisma.personnelEmployeeProfile.findFirst({
        where: { companyId: me.companyId, userId: me.sub },
        select: { cpf: true, allowPortalPunch: true },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);
    if (!user) throw new ForbiddenException('Colaborador inativo ou não encontrado.');
    if (!company) throw new NotFoundException('Empresa não encontrada.');

    const sequenceScope = user.branchId ?? `company:${me.companyId}`;
    const source = ctx?.sourceOverride ?? (ctx?.verifiedBiometricAttemptId ? 'FACIAL' : body?.source === 'MOBILE' ? 'MOBILE' : 'WEB');

    // Batida pelo portal (web/mobile) pode ser restrita: override por colaborador,
    // senão o padrão da empresa. Origens presenciais (facial/totem) sempre valem.
    if (['WEB', 'MOBILE'].includes(source)) {
      const allowPortal = profile?.allowPortalPunch ?? (await this.portalPunchDefault(me.companyId));
      if (!allowPortal) {
        throw new ForbiddenException('Batida pelo portal desabilitada para este colaborador. Use o reconhecimento facial no totem.');
      }
    }
    const deviceTime = body?.deviceTime ? new Date(body.deviceTime) : null;
    const deviceId = text(body?.deviceId)?.slice(0, 120) ?? null;

    // Serializa batidas simultâneas do mesmo colaborador no PostgreSQL para
    // preservar alternância, idempotência e cadeia técnica de integridade.
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:period:${periodRefOf(dayKey)}`}))`;
      const lockedPeriod = await tx.timesheetPeriod.findUnique({
        where: { companyId_periodRef: { companyId: me.companyId, periodRef: periodRefOf(dayKey) } },
        select: { status: true },
      });
      if (lockedPeriod?.status === 'CLOSED') throw new ConflictException(`Competência ${periodRefOf(dayKey)} está fechada para batidas e ajustes.`);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:${me.sub}:time-clock`}))`;
      if (syncId) {
        const existing = await tx.timeClockEntry.findFirst({ where: { companyId: me.companyId, syncId } });
        if (existing) return { entry: existing, created: false };
      }

      const lastEntry = await tx.timeClockEntry.findFirst({
        where: { companyId: me.companyId, userId: me.sub },
        orderBy: { createdAt: 'desc' },
        select: { hash: true, punchedAt: true, status: true },
      });
      if (lastEntry?.status === 'VALID' && now.getTime() - lastEntry.punchedAt.getTime() < MIN_PUNCH_INTERVAL_MS) {
        throw new ConflictException('Batida registrada há menos de 1 minuto. Aguarde para registrar novamente.');
      }
      const dayCount = await tx.timeClockEntry.count({
        where: { companyId: me.companyId, userId: me.sub, dayKey, status: 'VALID', treatments: { none: { action: 'EXCLUDE' } } },
      });
      const kind = dayCount % 2 === 0 ? 'IN' : 'OUT';
      const nsr = await this.nextNsr(tx, me.companyId, sequenceScope);
      const hash = chainHash(lastEntry?.hash ?? null, `${me.sub}|${now.toISOString()}|${kind}|${source}|${sequenceScope}|${nsr}`);
      const entry = await tx.timeClockEntry.create({
        data: {
          companyId: me.companyId,
          userId: me.sub,
          punchedAt: now,
          dayKey,
          kind,
          source,
          latitude: finiteOrNull(body?.latitude),
          longitude: finiteOrNull(body?.longitude),
          accuracy: finiteOrNull(body?.accuracy),
          ip: ctx?.ip ?? null,
          userAgent: ctx?.userAgent?.slice(0, 500) ?? null,
          note: text(body?.note),
          biometricAttemptId: ctx?.verifiedBiometricAttemptId ?? null,
          deviceTime: deviceTime && !Number.isNaN(deviceTime.getTime()) ? deviceTime : null,
          deviceId,
          syncId,
          sequenceScope,
          nsr,
          prevHash: lastEntry?.hash ?? null,
          hash,
          createdById: ctx?.createdById === undefined ? me.sub : ctx.createdById,
          receiptSnapshot: {
            create: {
              companyId: me.companyId,
              companyName: company.name,
              companyRegistrationMasked: maskRegistration(company.cnpj),
              employeeName: user.name,
              employeeRegistrationMasked: maskRegistration(profile?.cpf),
              timezone: COMPANY_TIMEZONE,
              snapshotOrigin: 'PUNCH',
              checksum: sha256(`${me.companyId}|${me.sub}|${now.toISOString()}|${sequenceScope}|${nsr}|${hash}`),
            },
          },
        },
      });
      return { entry, created: true };
    });

    if (!result.created) return this.idempotentPunchResult(me, result.entry);

    await this.audit.record(ctx?.auditActor ?? me, {
      module: MODULE,
      entity: 'TimeClockEntry',
      entityId: result.entry.id,
      action: 'PUNCH',
      message: `Batida ${result.entry.kind} em ${dayKey} (registro interno ${result.entry.nsr})`,
      after: { subjectUserId: me.sub, dayKey, kind: result.entry.kind, source, recordSequence: result.entry.nsr.toString(), deviceId },
    });
    this.workItems.markDirty(me.companyId, [me.sub], 'time-clock-punch');

    return { entry: serializeEntry(result.entry), day: await this.buildMyDay(me, dayKey), idempotent: false };
  }

  private async idempotentPunchResult(me: AuthPayload, entry: TimeClockEntry) {
    if (entry.companyId !== me.companyId || entry.userId !== me.sub) {
      throw new ConflictException('Identificador de sincronização já utilizado.');
    }
    return { entry: serializeEntry(entry), day: await this.buildMyDay(me, entry.dayKey), idempotent: true };
  }

  /** Próxima sequência interna do escopo, alocada atomicamente na transação. */
  private async nextNsr(tx: Tx, companyId: string, sequenceScope: string): Promise<bigint> {
    const key = `time-clock-sequence:${sequenceScope}`;
    const rows = await tx.$queryRaw<Array<{ value: bigint }>>`
      INSERT INTO "personnel_counters" ("companyId", "key", "value")
      VALUES (${companyId}, ${key}, 1)
      ON CONFLICT ("companyId", "key") DO UPDATE SET "value" = "personnel_counters"."value" + 1
      RETURNING "value"`;
    if (!rows[0]) throw new Error('Falha ao alocar sequência interna da marcação.');
    return rows[0].value;
  }

  /**
   * Dia de jornada da batida: se a escala de ONTEM atravessa a meia-noite,
   * a jornada de ontem está com par aberto e ainda estamos dentro da janela
   * (fim previsto + 4h, sem invadir a jornada de hoje), a batida pertence a ontem.
   */
  /** Padrão da empresa para batida pelo portal (default true quando não configurado). */
  private async portalPunchDefault(companyId: string): Promise<boolean> {
    const settings = await this.prisma.personnelSettings.findUnique({
      where: { companyId },
      select: { portalPunchDefault: true },
    });
    return settings?.portalPunchDefault ?? true;
  }

  private async attributedDayKeyFor(companyId: string, userId: string, now: Date): Promise<string> {
    const civilKey = dayKeyFor(now);
    const prevKey = addDays(civilKey, -1);
    const assignments = await this.assignmentsForRange(companyId, userId, prevKey, civilKey);
    const prevResolved = this.resolveRule(assignments, userId, prevKey);
    const prevRule = dayRuleFromSchedule(prevKey, prevResolved.rules, prevResolved.cycleAnchorDay);
    if (!prevRule || !ruleCrossesMidnight(prevRule)) return civilKey;

    const shiftEnd = companyTimeToUtc(prevKey, prevRule.end).getTime() + 86_400_000;
    let cutoff = shiftEnd + 4 * 60 * 60_000;
    const todayResolved = this.resolveRule(assignments, userId, civilKey);
    const todayRule = dayRuleFromSchedule(civilKey, todayResolved.rules, todayResolved.cycleAnchorDay);
    if (todayRule) cutoff = Math.min(cutoff, companyTimeToUtc(civilKey, todayRule.start).getTime() - 60_000);
    if (now.getTime() > cutoff) return civilKey;

    const prevCount = await this.prisma.timeClockEntry.count({
      where: { companyId, userId, dayKey: prevKey, status: 'VALID', treatments: { none: { action: 'EXCLUDE' } } },
    });
    return prevCount % 2 === 1 ? prevKey : civilKey;
  }

  // ------------------------------ Espelho ------------------------------

  async myMirror(me: AuthPayload, from?: string, to?: string) {
    const today = dayKeyFor(new Date());
    // Dias futuros não entram no espelho (seriam avaliados como falta).
    const requestedTo = from && to && isValidDayKey(to) ? to : today;
    const toKey = requestedTo > today ? today : requestedTo;
    const fromKey = from && isValidDayKey(from) ? from : `${today.slice(0, 7)}-01`;
    if (fromKey > toKey) throw new BadRequestException('Período inválido.');

    const days = await this.buildMirrorDays(me.companyId, me.sub, fromKey, toKey);
    const totals = sumTotals(days);
    return { from: fromKey, to: toKey, today, days: [...days].reverse(), totals };
  }

  /**
   * Espelho mensal de QUALQUER colaborador, para o Serviço Pessoal conferir/ajustar o
   * time todo no Controle de Ponto. Respeita a abrangência por área do solicitante
   * (mesmo escopo do espelho da equipe) — fora dela, 403.
   */
  async userMirror(me: AuthPayload, targetUserId: string, from?: string, to?: string) {
    const target = String(targetUserId ?? '').trim();
    if (!target) throw new BadRequestException('Informe o colaborador.');
    const visible = await this.visibleUserIdsFor(me);
    if (visible && !visible.has(target)) throw new ForbiddenException('Colaborador fora da sua abrangência.');
    const user = await this.prisma.user.findFirst({
      where: { id: target, companyId: me.companyId, deletedAt: null },
      select: { id: true, name: true, email: true, jobTitle: true },
    });
    if (!user) throw new NotFoundException('Colaborador não encontrado.');
    const today = dayKeyFor(new Date());
    const requestedTo = from && to && isValidDayKey(to) ? to : today;
    const toKey = requestedTo > today ? today : requestedTo;
    const fromKey = from && isValidDayKey(from) ? from : `${today.slice(0, 7)}-01`;
    if (fromKey > toKey) throw new BadRequestException('Período inválido.');
    const days = await this.buildMirrorDays(me.companyId, target, fromKey, toKey);
    const totals = sumTotals(days);
    return { user, from: fromKey, to: toKey, today, days: [...days].reverse(), totals };
  }

  async teamMirror(me: AuthPayload, day?: string) {
    const dayKey = day && isValidDayKey(day) ? day : dayKeyFor(new Date());
    const extendedFrom = addDays(dayKey, -1);
    const extendedTo = addDays(dayKey, 1);
    const visible = await this.visibleUserIdsFor(me);
    const [users, entries, assignments, coverageMap, holidays] = await Promise.all([
      this.prisma.user.findMany({
        where: { companyId: me.companyId, deletedAt: null, active: true, ...(visible ? { id: { in: [...visible] } } : {}) },
        select: { id: true, name: true, email: true, jobTitle: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.timeClockEntry.findMany({
        where: {
          companyId: me.companyId,
          dayKey: { gte: extendedFrom, lte: extendedTo },
          status: 'VALID',
          treatments: { none: { action: 'EXCLUDE' } },
          ...(visible ? { userId: { in: [...visible] } } : {}),
        },
        orderBy: { punchedAt: 'asc' },
      }),
      this.assignmentsForRange(me.companyId, null, extendedFrom, extendedTo),
      this.vacations.coverageForUsers(me.companyId, visible ? [...visible] : null, dayKey, dayKey),
      this.holidayMap(me.companyId, extendedFrom, dayKey),
    ]);
    const abonos = await this.prisma.timeAdjustmentRequest.findMany({
      where: {
        companyId: me.companyId,
        dayKey,
        type: 'ABONO_DIA',
        status: 'APPROVED',
        ...(visible ? { userId: { in: [...visible] } } : {}),
      },
      select: { userId: true, category: true },
    });
    const abonoByUser = new Map(abonos.map((abono) => [abono.userId, abono.category ?? 'OUTRO']));

    const entriesByUser = groupBy(entries, (e) => e.userId);
    const rows = users.map((user) => {
      const abonoCategory = abonoByUser.get(user.id);
      const dayRow = this.composeUserDays({
        userId: user.id,
        fromKey: dayKey,
        toKey: dayKey,
        entries: entriesByUser.get(user.id) ?? [],
        assignments,
        holidays,
        coverageDays: coverageMap.get(user.id) ?? new Map<string, DayCoverage>(),
        abonoDays: abonoCategory ? new Map([[dayKey, abonoCategory]]) : undefined,
      })[0];
      return {
        user,
        hasSchedule: dayRow.hasSchedule,
        plannedMinutes: dayRow.plannedMinutes,
        workedMinutes: dayRow.workedMinutes,
        status: dayRow.status,
        balanceMinutes: dayRow.balanceMinutes,
        holiday: dayRow.holiday,
        entries: dayRow.entries,
        detected: dayRow.detected,
      };
    });

    return { dayKey, weekday: weekdayOf(dayKey), rows };
  }

  /**
   * Painel da equipe em tempo real (Etapa 7): agregados do dia corrente +
   * pendências e banco a vencer, com a mesma visibilidade por área do espelho.
   */
  async teamDashboard(me: AuthPayload) {
    const mirror = await this.teamMirror(me);
    const visible = await this.visibleUserIdsFor(me);
    const scope = visible ? { userId: { in: [...visible] } } : {};
    const now = new Date();
    const in30d = new Date(now.getTime() + 30 * 24 * 60 * 60_000);
    const [openByType, pendingAdjustments, expiringCredits] = await Promise.all([
      this.prisma.attendanceOccurrence.groupBy({
        by: ['type'],
        where: { companyId: me.companyId, status: 'OPEN', ...scope },
        _count: { _all: true },
      }),
      this.prisma.timeAdjustmentRequest.count({
        where: { companyId: me.companyId, status: 'REQUESTED', ...scope },
      }),
      this.prisma.timeBankEntry.findMany({
        where: { companyId: me.companyId, kind: 'CREDIT', expiresAt: { gte: now, lte: in30d }, ...scope },
        select: { minutes: true, consumed: true },
      }),
    ]);
    let workingNow = 0;
    let finished = 0;
    let noPunch = 0;
    let covered = 0;
    for (const row of mirror.rows) {
      const punches = row.entries.length;
      if (punches % 2 === 1) workingNow += 1;
      else if (punches > 0) finished += 1;
      else if (['VACATION', 'LEAVE', 'JUSTIFIED', 'HOLIDAY', 'DAY_OFF'].includes(row.status)) covered += 1;
      else if (row.plannedMinutes > 0) noPunch += 1;
    }
    const openOccurrences = openByType.reduce((sum, item) => sum + item._count._all, 0);
    const criticalOccurrences = openByType
      .filter((item) => ['SHORT_REST', 'OVERLONG_DAY'].includes(item.type))
      .reduce((sum, item) => sum + item._count._all, 0);
    const bankExpiringMinutes = expiringCredits.reduce((sum, entry) => sum + Math.max(0, entry.minutes - entry.consumed), 0);
    return {
      dayKey: mirror.dayKey,
      team: mirror.rows.length,
      workingNow,
      finished,
      noPunch,
      covered,
      openOccurrences,
      criticalOccurrences,
      pendingAdjustments,
      bankExpiringMinutes,
    };
  }

  async summary(me: AuthPayload) {
    const today = dayKeyFor(new Date());
    const monthStart = `${today.slice(0, 7)}-01`;
    const visible = await this.visibleUserIdsFor(me);
    const [day, monthDays, pendingAdjustments, myPending, bank, profile] = await Promise.all([
      this.buildMyDay(me, today),
      this.buildMirrorDays(me.companyId, me.sub, monthStart, today),
      this.prisma.timeAdjustmentRequest.count({
        where: { companyId: me.companyId, status: 'REQUESTED', ...(visible ? { userId: { in: [...visible] } } : {}) },
      }),
      this.prisma.timeAdjustmentRequest.count({ where: { companyId: me.companyId, userId: me.sub, status: 'REQUESTED' } }),
      this.bankBalance(me.companyId, me.sub),
      this.prisma.personnelEmployeeProfile.findFirst({ where: { companyId: me.companyId, userId: me.sub }, select: { autoLunch: true, timeClockExempt: true } }),
    ]);
    return {
      today: day,
      month: sumTotals(monthDays),
      bank,
      pendingAdjustments,
      myPendingAdjustments: myPending,
      autoLunch: Boolean(profile?.autoLunch),
      timeClockExempt: Boolean(profile?.timeClockExempt),
      period: { ref: periodRefOf(today), status: await this.periodStatus(me.companyId, periodRefOf(today)) },
    };
  }

  /**
   * Banco de horas acumulado: competências FECHADAS vêm do livro-razão
   * (TimeBankEntry — inclui créditos vencidos/pagos e ajustes manuais); os
   * meses em aberto (atual + 2 anteriores) são calculados ao vivo.
   */
  private async bankBalance(companyId: string, userId: string) {
    const today = dayKeyFor(new Date());
    const closedRefs = new Set(
      (
        await this.prisma.timesheetPeriod.findMany({
          where: { companyId, status: 'CLOSED' },
          select: { periodRef: true },
        })
      ).map((period) => period.periodRef),
    );
    const closedMinutes = await this.timeBank.ledgerBalance(companyId, userId);
    let liveMinutes = 0;
    let ref = periodRefOf(today);
    for (let i = 0; i < 3; i++) {
      if (!closedRefs.has(ref)) {
        const { first, last } = monthBounds(ref);
        const to = last > today ? today : last;
        if (first <= to) {
          const days = await this.buildMirrorDays(companyId, userId, first, to);
          liveMinutes += days.reduce((sum, d) => sum + d.balanceMinutes, 0);
        }
      }
      ref = previousMonthRef(ref);
    }
    return { totalMinutes: closedMinutes + liveMinutes, closedMinutes, liveMinutes };
  }

  // ------------------------------ Importação ------------------------------

  /** Importa batidas de relógio/REP em CSV (email;data;hora ou email;ISO). */
  async importPunches(me: AuthPayload, body: any = {}) {
    const base64 = text(body?.contentBase64);
    const content = base64 ? Buffer.from(base64, 'base64').toString('utf8') : (text(body?.content) ?? '');
    if (!content.trim()) throw new BadRequestException('Envie o conteúdo CSV das batidas.');

    const parsed = parsePunchCsv(content);
    const errors = [...parsed.errors];
    if (!parsed.rows.length) {
      throw new BadRequestException(errors[0] ?? 'Nenhuma linha válida encontrada no arquivo.');
    }
    if (parsed.rows.length > 2000) throw new BadRequestException('Máximo de 2.000 batidas por importação.');

    const emails = [...new Set(parsed.rows.map((row) => row.email))];
    const eligible = await this.employeeUserIds(me.companyId, null);
    const users = await this.prisma.user.findMany({
      where: { companyId: me.companyId, deletedAt: null, active: true, id: { in: [...eligible] } },
      select: { id: true, email: true, branchId: true },
    });
    const userByEmail = new Map(users.map((u) => [u.email.toLowerCase(), u.id]));
    const branchByUser = new Map(users.map((u) => [u.id, u.branchId]));
    const unknownEmails = emails.filter((email) => !userByEmail.has(email));
    for (const email of unknownEmails) errors.push(`Colaborador não encontrado: ${email}`);

    const closedRefs = new Set(
      (
        await this.prisma.timesheetPeriod.findMany({
          where: { companyId: me.companyId, status: 'CLOSED' },
          select: { periodRef: true },
        })
      ).map((p) => p.periodRef),
    );

    // Agrupa por usuário, filtra competência fechada e ordena cronologicamente.
    const byUser = new Map<string, Date[]>();
    for (const row of parsed.rows) {
      const userId = userByEmail.get(row.email);
      if (!userId) continue;
      const dayKey = dayKeyFor(row.punchedAt);
      if (closedRefs.has(periodRefOf(dayKey))) {
        errors.push(`Linha ${row.line}: competência ${periodRefOf(dayKey)} fechada.`);
        continue;
      }
      const list = byUser.get(userId) ?? [];
      list.push(row.punchedAt);
      byUser.set(userId, list);
    }

    let imported = 0;
    let duplicates = 0;
    const affectedUsers: string[] = [];

    for (const [userId, times] of byUser) {
      const sorted = [...new Set(times.map((t) => t.getTime()))].sort((a, b) => a - b).map((t) => new Date(t));
      duplicates += times.length - sorted.length;
      const existing = await this.prisma.timeClockEntry.findMany({
        where: { companyId: me.companyId, userId, punchedAt: { in: sorted } },
        select: { punchedAt: true },
      });
      const existingSet = new Set(existing.map((e) => e.punchedAt.getTime()));
      const fresh = sorted.filter((t) => !existingSet.has(t.getTime()));
      duplicates += sorted.length - fresh.length;
      if (!fresh.length) continue;

      await this.prisma.$transaction(
        async (tx) => {
          const periodRefs = [...new Set(fresh.map((item) => periodRefOf(dayKeyFor(item))))].sort();
          for (const ref of periodRefs) {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:period:${ref}`}))`;
          }
          const closedDuringImport = await tx.timesheetPeriod.findFirst({
            where: { companyId: me.companyId, periodRef: { in: periodRefs }, status: 'CLOSED' },
            select: { periodRef: true },
          });
          if (closedDuringImport) throw new ConflictException(`Competência ${closedDuringImport.periodRef} foi fechada durante a importação.`);
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:${userId}:time-clock`}))`;
          const last = await tx.timeClockEntry.findFirst({
            where: { companyId: me.companyId, userId },
            orderBy: { createdAt: 'desc' },
            select: { hash: true },
          });
          let prevHash = last?.hash ?? null;
          // A batida é imutável: o kind gravado é apenas informativo (a apuração
          // deriva a alternância pela posição na jornada). Nada é atualizado depois.
          const freshDays = [...new Set(fresh.map((t) => dayKeyFor(t)))];
          const existingCounts = await tx.timeClockEntry.groupBy({
            by: ['dayKey'],
            where: {
              companyId: me.companyId,
              userId,
              dayKey: { in: freshDays },
              status: 'VALID',
              treatments: { none: { action: 'EXCLUDE' } },
            },
            _count: { _all: true },
          });
          const dayCounts = new Map(existingCounts.map((row) => [row.dayKey, row._count._all]));
          const sequenceScope = branchByUser.get(userId) ?? `company:${me.companyId}`;
          for (const punchedAt of fresh) {
            const duplicate = await tx.timeClockEntry.findFirst({
              where: { companyId: me.companyId, userId, punchedAt },
              select: { id: true },
            });
            if (duplicate) {
              duplicates += 1;
              continue;
            }
            const dayKey = dayKeyFor(punchedAt);
            const seq = dayCounts.get(dayKey) ?? 0;
            dayCounts.set(dayKey, seq + 1);
            const kind = seq % 2 === 0 ? 'IN' : 'OUT';
            const nsr = await this.nextNsr(tx, me.companyId, sequenceScope);
            const hash = chainHash(prevHash, `${userId}|${punchedAt.toISOString()}|${kind}|IMPORT|${sequenceScope}|${nsr}`);
            await tx.timeClockEntry.create({
              data: {
                companyId: me.companyId,
                userId,
                punchedAt,
                dayKey,
                kind,
                source: 'IMPORT',
                syncId: `import:${sha256(`${me.companyId}|${userId}|${punchedAt.toISOString()}`)}`,
                sequenceScope,
                nsr,
                prevHash,
                hash,
                createdById: me.sub,
              },
            });
            prevHash = hash;
            imported += 1;
          }
        },
        { timeout: 120_000, maxWait: 15_000 },
      );
      affectedUsers.push(userId);
    }

    await this.audit.record(me, {
      module: MODULE,
      entity: 'TimeClockEntry',
      action: 'IMPORT_PUNCHES',
      message: `Importação de batidas: ${imported} inseridas, ${duplicates} duplicadas, ${errors.length} erros`,
      after: { imported, duplicates, errorList: errors.slice(0, 20) },
    });
    if (affectedUsers.length) this.workItems.markDirty(me.companyId, affectedUsers, 'time-clock-import');

    return { imported, duplicates, errors };
  }

  // ------------------------------ Ajustes ------------------------------

  async requestAdjustment(me: AuthPayload, body: any = {}) {
    const dayKey = String(body?.dayKey ?? '');
    if (!isValidDayKey(dayKey)) throw new BadRequestException('Dia inválido (use YYYY-MM-DD).');
    if (dayKey > dayKeyFor(new Date())) throw new BadRequestException('Não é possível ajustar um dia futuro.');
    await this.assertPeriodOpen(me.companyId, periodRefOf(dayKey));

    // HORARIOS corrige a lista de batidas do dia; ABONO_DIA justifica a falta
    // sem criar batidas (jornada abonada no espelho após aprovação).
    const type = body?.type === 'ABONO_DIA' ? 'ABONO_DIA' : 'HORARIOS';
    const category = ADJUSTMENT_CATEGORIES.includes(String(body?.category)) ? String(body.category) : null;
    if (type === 'HORARIOS') {
      const timesError = validateProposedTimes(body?.proposedTimes);
      if (timesError) throw new BadRequestException(timesError);
    }
    const reason = text(body?.reason);
    if (!reason) throw new BadRequestException('Motivo do ajuste é obrigatório.');

    const request = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:period:${periodRefOf(dayKey)}`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:${me.sub}:adjustment:${dayKey}`}))`;
      const period = await tx.timesheetPeriod.findUnique({
        where: { companyId_periodRef: { companyId: me.companyId, periodRef: periodRefOf(dayKey) } },
        select: { status: true },
      });
      if (period?.status === 'CLOSED') throw new ConflictException(`Competência ${periodRefOf(dayKey)} está fechada para ajustes.`);
      const existing = await tx.timeAdjustmentRequest.findFirst({
        where: { companyId: me.companyId, userId: me.sub, dayKey, status: 'REQUESTED' },
      });
      if (existing) throw new ConflictException('Já existe uma solicitação pendente para este dia.');
      return tx.timeAdjustmentRequest.create({
        data: {
          companyId: me.companyId,
          userId: me.sub,
          dayKey,
          type,
          category,
          proposedTimes: type === 'HORARIOS' ? body.proposedTimes : [],
          reason,
        },
      });
    });
    await this.audit.record(me, {
      module: MODULE,
      entity: 'TimeAdjustmentRequest',
      entityId: request.id,
      action: 'ADJUSTMENT_REQUESTED',
      message: `${type === 'ABONO_DIA' ? 'Abono do dia' : 'Ajuste de ponto'} solicitado para ${dayKey}`,
      after: { dayKey, type, category, proposedTimes: type === 'HORARIOS' ? body.proposedTimes : [], reason },
    });
    this.workItems.markDirty(me.companyId, [me.sub], 'time-adjustment-requested');
    return request;
  }

  async myAdjustments(me: AuthPayload) {
    return this.prisma.timeAdjustmentRequest.findMany({
      where: { companyId: me.companyId, userId: me.sub },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async pendingAdjustments(me: AuthPayload) {
    const visible = await this.visibleUserIdsFor(me);
    const requests = await this.prisma.timeAdjustmentRequest.findMany({
      where: { companyId: me.companyId, status: 'REQUESTED', ...(visible ? { userId: { in: [...visible] } } : {}) },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    const withNames = await this.withUserNames(me.companyId, requests);
    return this.withCurrentPunches(me.companyId, withNames);
  }

  /**
   * Anexa as marcações que existem hoje no dia solicitado (`currentTimes`) para
   * que o aprovador compare "o que está registrado" com "o que foi pedido" e
   * enxergue exatamente qual horário muda — sem isso ele aprova às cegas.
   */
  private async withCurrentPunches(companyId: string, rows: Array<Record<string, any>>) {
    if (rows.length === 0) return [];

    const entries = await this.prisma.timeClockEntry.findMany({
      where: {
        companyId,
        status: 'VALID',
        OR: rows
          .filter((row) => row.userId && row.dayKey)
          .map((row) => ({ userId: row.userId as string, dayKey: row.dayKey as string })),
      },
      select: { userId: true, dayKey: true, punchedAt: true, source: true },
      orderBy: { punchedAt: 'asc' },
    });

    const byKey = new Map<string, Array<{ time: string; source: string }>>();
    for (const entry of entries) {
      const key = `${entry.userId}:${entry.dayKey}`;
      const list = byKey.get(key) ?? [];
      // HH:MM no fuso da empresa (mesmo offset fixo usado pelo cálculo do espelho).
      const local = new Date(entry.punchedAt.getTime() + COMPANY_UTC_OFFSET_MINUTES * 60_000);
      list.push({ time: local.toISOString().slice(11, 16), source: entry.source });
      byKey.set(key, list);
    }

    return rows.map((row) => {
      const list = byKey.get(`${row.userId}:${row.dayKey}`) ?? [];
      return {
        ...row,
        currentTimes: list.map((item) => item.time),
        currentSources: list.map((item) => item.source),
      };
    });
  }

  async decideAdjustment(me: AuthPayload, id: string, action: 'approve' | 'reject', body: any = {}) {
    const request = await this.prisma.timeAdjustmentRequest.findFirst({ where: { id, companyId: me.companyId } });
    if (!request) throw new NotFoundException('Solicitação de ajuste não encontrada.');
    if (request.status !== 'REQUESTED') throw new ConflictException('Esta solicitação já foi decidida.');
    // Governança: ninguém decide o próprio ajuste, e o líder só decide dentro
    // da própria abrangência (visibilidade por área).
    if (request.userId === me.sub) throw new ForbiddenException('Você não pode decidir a própria solicitação de ajuste.');
    const visibleForDecision = await this.visibleUserIdsFor(me);
    if (visibleForDecision && !visibleForDecision.has(request.userId)) {
      throw new NotFoundException('Solicitação de ajuste não encontrada.');
    }
    await this.assertPeriodOpen(me.companyId, periodRefOf(request.dayKey));

    const note = text(body?.note ?? body?.justification);
    if (action === 'reject' && !note) throw new BadRequestException('Justificativa é obrigatória para rejeitar.');

    const decided = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:period:${periodRefOf(request.dayKey)}`}))`;
      const lockedPeriod = await tx.timesheetPeriod.findUnique({
        where: { companyId_periodRef: { companyId: me.companyId, periodRef: periodRefOf(request.dayKey) } },
        select: { status: true },
      });
      if (lockedPeriod?.status === 'CLOSED') throw new ConflictException(`Competência ${periodRefOf(request.dayKey)} está fechada para ajustes.`);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:adjustment:${request.id}`}))`;
      const current = await tx.timeAdjustmentRequest.findUnique({ where: { id: request.id } });
      if (!current || current.companyId !== me.companyId) throw new NotFoundException('Solicitação de ajuste não encontrada.');
      if (current.status !== 'REQUESTED') throw new ConflictException('Esta solicitação já foi decidida.');
      if (action === 'approve') {
        await this.applyAdjustmentTx(tx, me, current);
      }
      return tx.timeAdjustmentRequest.update({
        where: { id: current.id },
        data: {
          status: action === 'approve' ? 'APPROVED' : 'REJECTED',
          decidedById: me.sub,
          decisionNote: note,
          decidedAt: new Date(),
        },
      });
    });

    await this.audit.record(me, {
      module: MODULE,
      entity: 'TimeAdjustmentRequest',
      entityId: request.id,
      action: action === 'approve' ? 'ADJUSTMENT_APPROVED' : 'ADJUSTMENT_REJECTED',
      message: `Ajuste de ${request.dayKey} ${action === 'approve' ? 'aprovado' : 'rejeitado'}`,
      before: { status: 'REQUESTED' },
      after: { status: decided.status, note },
    });
    this.workItems.markDirty(me.companyId, [request.userId, me.sub], 'time-adjustment-decided');
    if (action === 'approve') {
      // Ressincroniza a Central de Ocorrências do colaborador ao redor do dia:
      // a causa tratada (falta, batida ímpar...) é resolvida automaticamente.
      try {
        await this.syncOccurrences(me.companyId, [request.userId], addDays(request.dayKey, -1), addDays(request.dayKey, 1));
      } catch {
        // Falha no rescan não pode derrubar a aprovação; o scan diário cobre.
      }
    }
    return decided;
  }

  /** Aprovação: preserva as batidas brutas, cria tratamentos EXCLUDE e novas entradas MANUAL. */
  private async applyAdjustmentTx(tx: Tx, me: AuthPayload, request: { id: string; userId: string; dayKey: string; proposedTimes: unknown; type?: string }) {
    // Abono do dia não toca nas batidas: a aprovação por si só abona o espelho.
    if (request.type === 'ABONO_DIA') return;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:${request.userId}:time-clock`}))`;
    const originals = await tx.timeClockEntry.findMany({
      where: {
        companyId: me.companyId,
        userId: request.userId,
        dayKey: request.dayKey,
        status: 'VALID',
        treatments: { none: { action: 'EXCLUDE' } },
      },
      select: { id: true },
    });
    if (originals.length) {
      await tx.timeClockEntryTreatment.createMany({
        data: originals.map((entry) => ({
          companyId: me.companyId,
          entryId: entry.id,
          adjustmentRequestId: request.id,
          action: 'EXCLUDE',
          reason: `Substituída na apuração pelo ajuste ${request.id.slice(0, 8)}`,
          createdById: me.sub,
        })),
        skipDuplicates: true,
      });
    }
    const last = await tx.timeClockEntry.findFirst({
      where: { companyId: me.companyId, userId: request.userId },
      orderBy: { createdAt: 'desc' },
      select: { hash: true },
    });
    const user = await tx.user.findFirst({
      where: { id: request.userId, companyId: me.companyId },
      select: { branchId: true },
    });
    if (!user) throw new NotFoundException('Colaborador não encontrado.');
    const sequenceScope = user.branchId ?? `company:${me.companyId}`;
    let prevHash = last?.hash ?? null;
    const times = (request.proposedTimes as string[]) ?? [];
    for (let i = 0; i < times.length; i++) {
      const punchedAt = companyTimeToUtc(request.dayKey, times[i]);
      const kind = i % 2 === 0 ? 'IN' : 'OUT';
      const nsr = await this.nextNsr(tx, me.companyId, sequenceScope);
      const hash = chainHash(prevHash, `${request.userId}|${punchedAt.toISOString()}|${kind}|MANUAL|${sequenceScope}|${nsr}`);
      await tx.timeClockEntry.create({
        data: {
          companyId: me.companyId,
          userId: request.userId,
          punchedAt,
          dayKey: request.dayKey,
          kind,
          source: 'MANUAL',
          note: `Ajuste aprovado (solicitação ${request.id.slice(0, 8)})`,
          sequenceScope,
          nsr,
          prevHash,
          hash,
          adjustmentRequestId: request.id,
          createdById: me.sub,
        },
      });
      prevHash = hash;
    }
  }

  // ------------------------------ Escalas ------------------------------

  async listTemplates(me: AuthPayload) {
    const [templates, activeAssignments] = await Promise.all([
      this.prisma.workShiftTemplate.findMany({
        where: { companyId: me.companyId, deletedAt: null },
        orderBy: [{ active: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.workScheduleAssignment.groupBy({
        by: ['templateId'],
        where: { companyId: me.companyId, endsAt: null },
        _count: { _all: true },
      }),
    ]);
    const counts = new Map(activeAssignments.map((item) => [item.templateId, item._count._all]));
    return templates.map((template) => ({ ...template, activeAssignments: counts.get(template.id) ?? 0 }));
  }

  async createTemplate(me: AuthPayload, body: any = {}) {
    const name = text(body?.name);
    if (!name) throw new BadRequestException('Nome da escala é obrigatório.');
    const kind = body?.kind === 'CYCLE' ? 'CYCLE' : 'WEEKLY';
    if (kind === 'CYCLE') {
      const errors = validateCycleRules(body?.cycleRules);
      if (errors.length) throw new BadRequestException(`Ciclo inválido: ${errors.join('; ')}`);
    } else {
      const errors = validateWeeklyRules(body?.weeklyRules);
      if (errors.length) throw new BadRequestException(`Regras inválidas: ${errors.join('; ')}`);
    }
    const toleranceMinutes = clampInt(body?.toleranceMinutes, 0, 120, DEFAULT_TOLERANCE_MINUTES);

    try {
      const template = await this.prisma.workShiftTemplate.create({
        data: {
          companyId: me.companyId,
          name,
          description: text(body?.description),
          toleranceMinutes,
          kind,
          weeklyRules: kind === 'WEEKLY' ? body.weeklyRules : {},
          cycleRules: kind === 'CYCLE' ? body.cycleRules : Prisma.DbNull,
          worksHolidays: booleanValue(body?.worksHolidays, false),
          createdById: me.sub,
        },
      });
      await this.audit.record(me, {
        module: MODULE,
        entity: 'WorkShiftTemplate',
        entityId: template.id,
        action: 'CREATE',
        message: `Escala "${name}" criada`,
        after: { name, toleranceMinutes },
      });
      return template;
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException('Já existe uma escala com este nome.');
      throw error;
    }
  }

  async updateTemplate(me: AuthPayload, id: string, patch: any = {}) {
    const before = await this.prisma.workShiftTemplate.findFirst({ where: { id, companyId: me.companyId, deletedAt: null } });
    if (!before) throw new NotFoundException('Escala não encontrada.');
    const data: Prisma.WorkShiftTemplateUpdateInput = {};
    if ('name' in patch) {
      const name = text(patch.name);
      if (!name) throw new BadRequestException('Nome da escala é obrigatório.');
      data.name = name;
    }
    if ('description' in patch) data.description = text(patch.description);
    if ('toleranceMinutes' in patch) data.toleranceMinutes = clampInt(patch.toleranceMinutes, 0, 120, before.toleranceMinutes);
    if ('weeklyRules' in patch) {
      const errors = validateWeeklyRules(patch.weeklyRules);
      if (errors.length) throw new BadRequestException(`Regras inválidas: ${errors.join('; ')}`);
      data.weeklyRules = patch.weeklyRules;
    }
    if ('cycleRules' in patch && before.kind === 'CYCLE') {
      const errors = validateCycleRules(patch.cycleRules);
      if (errors.length) throw new BadRequestException(`Ciclo inválido: ${errors.join('; ')}`);
      data.cycleRules = patch.cycleRules;
    }
    if ('worksHolidays' in patch) data.worksHolidays = booleanValue(patch.worksHolidays, before.worksHolidays);
    if ('active' in patch) data.active = booleanValue(patch.active, before.active);
    const updated = await this.prisma.workShiftTemplate.update({ where: { id }, data });
    await this.audit.record(me, {
      module: MODULE,
      entity: 'WorkShiftTemplate',
      entityId: id,
      action: 'UPDATE',
      before: { name: before.name, active: before.active },
      after: data as Record<string, unknown>,
    });
    return updated;
  }

  async assignSchedule(me: AuthPayload, body: any = {}) {
    const templateId = text(body?.templateId);
    const userIds: string[] = Array.isArray(body?.userIds) ? body.userIds.filter((v: unknown) => typeof v === 'string') : [];
    if (!templateId) throw new BadRequestException('Escala é obrigatória.');
    if (!userIds.length) throw new BadRequestException('Selecione ao menos um colaborador.');

    const template = await this.prisma.workShiftTemplate.findFirst({
      where: { id: templateId, companyId: me.companyId, deletedAt: null, active: true },
    });
    if (!template) throw new NotFoundException('Escala não encontrada ou inativa.');
    const cycleAnchorDay = text(body?.cycleAnchorDay);
    if (template.kind === 'CYCLE') {
      if (!cycleAnchorDay || !isValidDayKey(cycleAnchorDay)) {
        throw new BadRequestException('Informe o primeiro dia de trabalho do ciclo (data âncora) para escalas cíclicas.');
      }
    }
    const eligible = await this.employeeUserIds(me.companyId, null);
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds }, companyId: me.companyId, deletedAt: null, active: true },
      select: { id: true },
    });
    if (users.length !== userIds.length || userIds.some((id) => !eligible.has(id))) {
      throw new NotFoundException('Um ou mais colaboradores não foram encontrados.');
    }

    // Congela a vigência: o cálculo usa este snapshot, não o template vivo.
    const rulesSnapshot = (
      template.kind === 'CYCLE'
        ? { kind: 'CYCLE', cycle: template.cycleRules, worksHolidays: template.worksHolidays }
        : template.worksHolidays
          ? { ...(template.weeklyRules as Record<string, unknown>), worksHolidays: true }
          : template.weeklyRules
    ) as Prisma.InputJsonValue;

    const startsAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.workScheduleAssignment.updateMany({
        where: { companyId: me.companyId, userId: { in: userIds }, endsAt: null },
        data: { endsAt: startsAt },
      });
      await tx.workScheduleAssignment.createMany({
        data: userIds.map((userId) => ({
          companyId: me.companyId,
          userId,
          templateId,
          startsAt,
          rulesSnapshot,
          toleranceSnapshot: template.toleranceMinutes,
          cycleAnchorDay: template.kind === 'CYCLE' ? cycleAnchorDay : null,
          createdById: me.sub,
        })),
      });
    });
    await this.audit.record(me, {
      module: MODULE,
      entity: 'WorkScheduleAssignment',
      entityId: templateId,
      action: 'ASSIGN',
      message: `Escala "${template.name}" atribuída a ${userIds.length} colaborador(es)`,
      after: {
        templateId,
        templateKind: template.kind,
        userIds,
        cycleAnchorDay: template.kind === 'CYCLE' ? cycleAnchorDay : null,
        toleranceSnapshot: template.toleranceMinutes,
        rulesSnapshot,
      },
    });
    return { assigned: userIds.length };
  }

  async listAssignments(me: AuthPayload) {
    const visible = await this.visibleUserIdsFor(me);
    const assignments = await this.prisma.workScheduleAssignment.findMany({
      where: { companyId: me.companyId, endsAt: null, ...(visible ? { userId: { in: [...visible] } } : {}) },
      include: {
        template: {
          select: { id: true, name: true, kind: true, toleranceMinutes: true, cycleRules: true, worksHolidays: true },
        },
      },
      orderBy: { startsAt: 'desc' },
      take: 500,
    });
    return this.withUserNames(me.companyId, assignments);
  }

  async options(me: AuthPayload) {
    const visible = await this.visibleUserIdsFor(me);
    const users = await this.prisma.user.findMany({
      where: { companyId: me.companyId, deletedAt: null, active: true, ...(visible ? { id: { in: [...visible] } } : {}) },
      select: { id: true, name: true, email: true, jobTitle: true },
      orderBy: { name: 'asc' },
    });
    return { users };
  }

  // ------------------------------ Feriados ------------------------------

  async listHolidays(me: AuthPayload, year?: string) {
    const y = /^\d{4}$/.test(String(year ?? '')) ? String(year) : String(new Date().getUTCFullYear());
    return this.prisma.companyHoliday.findMany({
      where: { companyId: me.companyId, dayKey: { gte: `${y}-01-01`, lte: `${y}-12-31` } },
      orderBy: { dayKey: 'asc' },
    });
  }

  async createHoliday(me: AuthPayload, body: any = {}) {
    const dayKey = String(body?.dayKey ?? '');
    if (!isValidDayKey(dayKey)) throw new BadRequestException('Data inválida (use YYYY-MM-DD).');
    const name = text(body?.name);
    if (!name) throw new BadRequestException('Nome do feriado é obrigatório.');
    const kind = ['NATIONAL', 'STATE', 'MUNICIPAL', 'COMPANY'].includes(body?.kind) ? body.kind : 'COMPANY';
    try {
      const holiday = await this.prisma.companyHoliday.create({
        data: { companyId: me.companyId, dayKey, name, kind, createdById: me.sub },
      });
      await this.audit.record(me, {
        module: MODULE,
        entity: 'CompanyHoliday',
        entityId: holiday.id,
        action: 'CREATE',
        message: `Feriado "${name}" em ${dayKey}`,
        after: { dayKey, name, kind },
      });
      return holiday;
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException('Já existe um feriado cadastrado nesta data.');
      throw error;
    }
  }

  async deleteHoliday(me: AuthPayload, id: string) {
    const holiday = await this.prisma.companyHoliday.findFirst({ where: { id, companyId: me.companyId } });
    if (!holiday) throw new NotFoundException('Feriado não encontrado.');
    await this.prisma.companyHoliday.delete({ where: { id } });
    await this.audit.record(me, {
      module: MODULE,
      entity: 'CompanyHoliday',
      entityId: id,
      action: 'DELETE',
      message: `Feriado "${holiday.name}" (${holiday.dayKey}) removido`,
      before: { dayKey: holiday.dayKey, name: holiday.name },
    });
    return { deleted: true };
  }

  /** Carrega os feriados nacionais do ano (fixos + Sexta-feira Santa), sem duplicar. */
  async generateHolidays(me: AuthPayload, body: any = {}) {
    const year = Number(body?.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BadRequestException('Ano inválido.');
    const list = nationalHolidaysFor(year);
    const result = await this.prisma.companyHoliday.createMany({
      data: list.map((holiday) => ({
        companyId: me.companyId,
        dayKey: holiday.dayKey,
        name: holiday.name,
        kind: 'NATIONAL',
        createdById: me.sub,
      })),
      skipDuplicates: true,
    });
    await this.audit.record(me, {
      module: MODULE,
      entity: 'CompanyHoliday',
      action: 'GENERATE',
      message: `Feriados nacionais de ${year} carregados (${result.count} novos)`,
      after: { year, created: result.count },
    });
    return { created: result.count, total: list.length };
  }

  // ------------------------------ Fechamento ------------------------------

  async listPeriods(me: AuthPayload) {
    const stored = await this.prisma.timesheetPeriod.findMany({
      where: { companyId: me.companyId },
      orderBy: { periodRef: 'desc' },
      take: 24,
    });
    const currentRef = periodRefOf(dayKeyFor(new Date()));
    const hasCurrent = stored.some((p) => p.periodRef === currentRef);
    const periods = hasCurrent
      ? stored
      : [{ id: null, companyId: me.companyId, periodRef: currentRef, status: 'OPEN', closedById: null, closedAt: null, totals: null }, ...stored];
    return this.withUserNames(me.companyId, periods, 'closedById');
  }

  async closePeriod(me: AuthPayload, ref: string) {
    this.assertPeriodRef(ref);
    const currentRef = periodRefOf(dayKeyFor(new Date()));
    if (ref > currentRef) throw new BadRequestException('Não é possível fechar uma competência futura.');
    // Fechamento transacional e versionado: cada fechamento gera uma versão
    // imutável do consolidado (reabrir + fechar de novo não apaga o anterior).
    const { period, totals } = await this.prisma.$transaction(async (tx) => {
      // O mesmo lock é adquirido por batidas/importações/ajustes. Enquanto o
      // snapshot é calculado, nenhum writer do módulo entra na competência.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:period:${ref}`}))`;
      const existing = await tx.timesheetPeriod.findUnique({
        where: { companyId_periodRef: { companyId: me.companyId, periodRef: ref } },
      });
      if (existing?.status === 'CLOSED') throw new ConflictException('Competência já está fechada.');
      // Consolida o mês por colaborador: alimenta banco de horas e folha sem
      // recalcular versões fechadas.
      const totals = await this.computeMonthTotals(me.companyId, ref);
      const version = (existing?.version ?? 0) + 1;
      const closedAt = new Date();
      const saved = await tx.timesheetPeriod.upsert({
        where: { companyId_periodRef: { companyId: me.companyId, periodRef: ref } },
        create: {
          companyId: me.companyId,
          periodRef: ref,
          status: 'CLOSED',
          closedById: me.sub,
          closedAt,
          totals,
          version,
        },
        update: { status: 'CLOSED', closedById: me.sub, closedAt, totals, version },
      });
      await tx.timesheetPeriodVersion.create({
        data: { companyId: me.companyId, periodRef: ref, version, totals, closedById: me.sub },
      });
      // Posta o saldo consolidado no livro-razão do banco de horas (com vencimento).
      const policy = await this.timeBank.getPolicy(me.companyId);
      await this.timeBank.postClosingEntries(tx, me.companyId, ref, totals.users, closedAt, me.sub, policy);
      return { period: saved, totals };
    }, { timeout: 120_000, maxWait: 15_000 });
    await this.audit.record(me, {
      module: MODULE,
      entity: 'TimesheetPeriod',
      entityId: period.id,
      action: 'PERIOD_CLOSED',
      message: `Competência ${ref} fechada (versão ${period.version}; ${totals.entries} batidas, ${Object.keys(totals.users).length} colaboradores)`,
      after: { version: period.version },
    });
    return period;
  }

  /**
   * Assistente de fechamento: pendências da competência antes de fechar
   * (colaboradores sem escala, dias inconsistentes, faltas, solicitações
   * abertas, ocorrências em aberto). Não altera nada.
   */
  async closingPreview(me: AuthPayload, ref: string) {
    this.assertPeriodRef(ref);
    const { first, last } = monthBounds(ref);
    const today = dayKeyFor(new Date());
    const to = last > today ? today : last;
    const status = await this.periodStatus(me.companyId, ref);

    const totals = await this.computeMonthTotals(me.companyId, ref);
    const userIds = Object.keys(totals.users);
    let inconsistentDays = 0;
    let absentDays = 0;
    const withoutSchedule: string[] = [];
    for (const [userId, data] of Object.entries(totals.users)) {
      inconsistentDays += data.inconsistentDays;
      absentDays += data.absentDays;
      // Tem batidas mas nenhuma jornada prevista no mês inteiro = sem escala.
      if (data.plannedMinutes === 0 && data.punches > 0) withoutSchedule.push(userId);
    }

    const [openAdjustments, openOccurrences] = await Promise.all([
      this.prisma.timeAdjustmentRequest.count({
        where: { companyId: me.companyId, status: 'REQUESTED', dayKey: { gte: first, lte: to } },
      }),
      this.prisma.attendanceOccurrence.count({
        where: { companyId: me.companyId, status: 'OPEN', dayKey: { gte: first, lte: to } },
      }),
    ]);

    const namedWithoutSchedule = withoutSchedule.length
      ? await this.prisma.user.findMany({ where: { id: { in: withoutSchedule }, companyId: me.companyId }, select: { id: true, name: true } })
      : [];

    const checklist = [
      { key: 'employees', label: 'Colaboradores apurados', count: userIds.length, blocking: false, ok: true },
      { key: 'without_schedule', label: 'Colaboradores com batida e sem escala', count: withoutSchedule.length, blocking: false, ok: withoutSchedule.length === 0 },
      { key: 'inconsistent', label: 'Dias com marcação incompleta', count: inconsistentDays, blocking: false, ok: inconsistentDays === 0 },
      { key: 'absences', label: 'Faltas não tratadas', count: absentDays, blocking: false, ok: absentDays === 0 },
      { key: 'open_adjustments', label: 'Solicitações de ajuste em aberto', count: openAdjustments, blocking: true, ok: openAdjustments === 0 },
      { key: 'open_occurrences', label: 'Ocorrências em aberto', count: openOccurrences, blocking: false, ok: openOccurrences === 0 },
    ];

    return {
      periodRef: ref,
      status,
      readyToClose: checklist.filter((item) => item.blocking).every((item) => item.ok),
      checklist,
      withoutSchedule: namedWithoutSchedule,
      totals: { employees: userIds.length, inconsistentDays, absentDays, openAdjustments, openOccurrences, entries: totals.entries },
    };
  }

  /**
   * Dias de um colaborador na competência, no formato de entrada do motor de
   * eventos de folha (pares efetivos pós-tolerância para o cálculo noturno).
   * Reusa a mesma apuração do espelho (fonte única de verdade).
   */
  async payrollDaysForUser(companyId: string, userId: string, ref: string) {
    this.assertPeriodRef(ref);
    const { first, last } = monthBounds(ref);
    const today = dayKeyFor(new Date());
    const to = last > today ? today : last;
    if (first > to) return [];
    const days = await this.buildMirrorDays(companyId, userId, first, to);
    return days.map((day) => {
      const marks = (day as { toleranceMarks?: Array<{ effective: Date }> }).toleranceMarks ?? [];
      const effective = marks.map((mark) => mark.effective);
      const pairs: Array<{ start: Date; end: Date }> = [];
      for (let i = 0; i + 1 < effective.length; i += 2) pairs.push({ start: effective[i], end: effective[i + 1] });
      // "Feriado trabalhado" p/ folha: feriado que não é dia normal de escala.
      const holidayWorked = Boolean(day.holiday) && day.plannedMinutes === 0 && !['JUSTIFIED', 'VACATION', 'LEAVE', 'HOLIDAY'].includes(day.status);
      return {
        dayKey: day.dayKey,
        status: day.status,
        plannedMinutes: day.plannedMinutes,
        workedMinutes: day.workedMinutes,
        pairs,
        isHoliday: holidayWorked,
      };
    });
  }

  /**
   * Dias completos de um colaborador na competência (espelho oficial da
   * Central Fiscal). Mesma apuração do espelho interno; valida visibilidade.
   */
  async mirrorDaysForUser(me: AuthPayload, userId: string, ref: string) {
    this.assertPeriodRef(ref);
    await this.assertCanViewTimesheetUser(me, userId);
    const { first, last } = monthBounds(ref);
    const today = dayKeyFor(new Date());
    const to = last > today ? today : last;
    if (first > to) return [];
    return this.buildMirrorDays(me.companyId, userId, first, to);
  }

  /** Consolidado do mês por colaborador (usado no fechamento e no relatório). */
  private async computeMonthTotals(companyId: string, ref: string) {
    const { first, last } = monthBounds(ref);
    const today = dayKeyFor(new Date());
    const to = last > today ? today : last;
    const [entryUsers, assignmentUsers] = await Promise.all([
      this.prisma.timeClockEntry.findMany({
        where: { companyId, dayKey: { gte: first, lte: to }, status: 'VALID', treatments: { none: { action: 'EXCLUDE' } } },
        select: { userId: true },
        distinct: ['userId'],
      }),
      this.prisma.workScheduleAssignment.findMany({
        where: {
          companyId,
          startsAt: { lte: companyTimeToUtc(to, '23:59') },
          OR: [{ endsAt: null }, { endsAt: { gte: companyTimeToUtc(first, '00:00') } }],
        },
        select: { userId: true },
        distinct: ['userId'],
      }),
    ]);
    const userIds = [...new Set([...entryUsers.map((u) => u.userId), ...assignmentUsers.map((u) => u.userId)])];
    const users: Record<string, { plannedMinutes: number; workedMinutes: number; balanceMinutes: number; absentDays: number; inconsistentDays: number; punches: number }> = {};
    let entries = 0;
    for (const userId of userIds) {
      const days = await this.buildMirrorDays(companyId, userId, first, to);
      const totals = sumTotals(days);
      const punches = days.reduce((sum, d) => sum + d.entries.length, 0);
      entries += punches;
      users[userId] = {
        plannedMinutes: totals.plannedMinutes,
        workedMinutes: totals.workedMinutes,
        balanceMinutes: totals.balanceMinutes,
        absentDays: totals.absentDays,
        inconsistentDays: totals.inconsistentDays,
        punches,
      };
    }
    return { entries, users };
  }

  /** Relatório da competência p/ folha: consolidado do fechamento ou cálculo ao vivo. */
  async periodReport(me: AuthPayload, ref: string) {
    this.assertPeriodRef(ref);
    const period = await this.prisma.timesheetPeriod.findUnique({
      where: { companyId_periodRef: { companyId: me.companyId, periodRef: ref } },
    });
    const stored = period?.status === 'CLOSED' ? ((period.totals as any)?.users as Record<string, any> | undefined) : undefined;
    const usersTotals = stored ?? (await this.computeMonthTotals(me.companyId, ref)).users;

    const visible = await this.visibleUserIdsFor(me);
    const ids = Object.keys(usersTotals).filter((id) => !visible || visible.has(id));
    const people = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ids }, companyId: me.companyId },
          select: { id: true, name: true, email: true },
        })
      : [];
    const byId = new Map(people.map((p) => [p.id, p]));
    const rows = ids
      .map((userId) => ({
        user: byId.get(userId) ?? { id: userId, name: 'Colaborador removido', email: '' },
        ...usersTotals[userId],
      }))
      .sort((a, b) => a.user.name.localeCompare(b.user.name, 'pt-BR'));

    return { periodRef: ref, status: period?.status ?? 'OPEN', closedAt: period?.closedAt ?? null, rows };
  }

  /** CSV do relatório da competência (download para conferência/folha). */
  async periodReportCsv(me: AuthPayload, ref: string) {
    const report = await this.periodReport(me, ref);
    const header = 'colaborador;email;horas_previstas;horas_trabalhadas;saldo_minutos;faltas;dias_inconsistentes;batidas';
    const lines = report.rows.map((row: any) =>
      [
        csvSafe(row.user.name),
        csvSafe(row.user.email),
        (row.plannedMinutes / 60).toFixed(2).replace('.', ','),
        (row.workedMinutes / 60).toFixed(2).replace('.', ','),
        String(row.balanceMinutes),
        String(row.absentDays),
        String(row.inconsistentDays),
        String(row.punches ?? ''),
      ].join(';'),
    );
    // BOM para o Excel abrir com acentuação correta.
    const content = Buffer.from(`\uFEFF${[header, ...lines].join('\r\n')}\r\n`, 'utf8');
    return { fileName: `ponto-${ref}.csv`, content, mimeType: 'text/csv; charset=utf-8' };
  }

  async reopenPeriod(me: AuthPayload, ref: string, body: any = {}) {
    this.assertPeriodRef(ref);
    const note = text(body?.note ?? body?.justification);
    if (!note) throw new BadRequestException('Justificativa é obrigatória para reabrir a competência.');
    const period = await this.prisma.timesheetPeriod.findUnique({
      where: { companyId_periodRef: { companyId: me.companyId, periodRef: ref } },
    });
    if (!period || period.status !== 'CLOSED') throw new ConflictException('Competência não está fechada.');
    const reopened = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${me.companyId}:period:${ref}`}))`;
      const current = await tx.timesheetPeriod.findUnique({
        where: { companyId_periodRef: { companyId: me.companyId, periodRef: ref } },
      });
      if (!current || current.status !== 'CLOSED') throw new ConflictException('Competência não está fechada.');
      const updated = await tx.timesheetPeriod.update({
        where: { id: current.id },
        data: { status: 'OPEN' },
      });
      // Registra quem/quando/por quê na versão que estava vigente.
      await tx.timesheetPeriodVersion.updateMany({
        where: { companyId: me.companyId, periodRef: ref, version: current.version },
        data: { reopenedById: me.sub, reopenedAt: new Date(), reopenNote: note },
      });
      // Remove os lançamentos de fechamento do razão; o próximo fechamento os repõe.
      await this.timeBank.removeClosingEntries(tx, me.companyId, ref);
      return updated;
    });
    await this.audit.record(me, {
      module: MODULE,
      entity: 'TimesheetPeriod',
      entityId: period.id,
      action: 'PERIOD_REOPENED',
      message: `Competência ${ref} reaberta (versão ${period.version}): ${note}`,
      after: { note, version: period.version },
    });
    return reopened;
  }

  /** Histórico de fechamentos da competência (versões imutáveis). */
  async periodVersions(me: AuthPayload, ref: string) {
    this.assertPeriodRef(ref);
    const versions = await this.prisma.timesheetPeriodVersion.findMany({
      where: { companyId: me.companyId, periodRef: ref },
      orderBy: { version: 'desc' },
    });
    return this.withUserNames(me.companyId, versions, 'closedById');
  }

  // ------------------------------ Internos ------------------------------

  private async buildMyDay(me: AuthPayload, dayKey: string) {
    const days = await this.buildMirrorDays(me.companyId, me.sub, dayKey, dayKey);
    const day = days[0];
    // Horários previstos do dia (portal do colaborador: próxima marcação/saída prevista).
    let expectedStartAt: Date | null = null;
    let expectedEndAt: Date | null = null;
    if (day.rule) {
      expectedStartAt = companyTimeToUtc(dayKey, day.rule.start);
      expectedEndAt = new Date(
        companyTimeToUtc(dayKey, day.rule.end).getTime() + (ruleCrossesMidnight(day.rule) ? 86_400_000 : 0),
      );
    }
    return { ...day, nextKind: day.entries.length % 2 === 0 ? 'IN' : 'OUT', expectedStartAt, expectedEndAt };
  }

  // ------------------------------ Central de Ocorrências ------------------------------

  /**
   * Sincroniza a Central de Ocorrências no intervalo: upsert idempotente das
   * detecções da apuração e resolução automática das que deixaram de existir
   * (ex.: falta abonada, batida corrigida). Tratadas (JUSTIFIED/DISMISSED)
   * nunca são reabertas.
   */
  async syncOccurrences(companyId: string, userIds: string[] | null, fromKey: string, toKey: string) {
    const users = userIds ?? [...(await this.employeeUserIds(companyId, null))];

    let created = 0;
    let updated = 0;
    let resolved = 0;
    for (const userId of users) {
      const days = await this.buildMirrorDays(companyId, userId, fromKey, toKey);
      const detectedKeys = new Set<string>();
      for (const day of days) {
        for (const detection of day.detected) {
          detectedKeys.add(`${day.dayKey}|${detection.type}`);
          const existing = await this.prisma.attendanceOccurrence.findUnique({
            where: { companyId_userId_dayKey_type: { companyId, userId, dayKey: day.dayKey, type: detection.type } },
          });
          if (!existing) {
            await this.prisma.attendanceOccurrence.create({
              data: {
                companyId,
                userId,
                dayKey: day.dayKey,
                type: detection.type,
                severity: detection.severity,
                minutes: detection.minutes ?? null,
                detail: (detection.detail ?? undefined) as Prisma.InputJsonValue | undefined,
              },
            });
            created += 1;
          } else {
            const reopen = existing.status === 'RESOLVED';
            await this.prisma.attendanceOccurrence.update({
              where: { id: existing.id },
              data: {
                severity: detection.severity,
                minutes: detection.minutes ?? null,
                detail: (detection.detail ?? undefined) as Prisma.InputJsonValue | undefined,
                lastSeenAt: new Date(),
                ...(reopen ? { status: 'OPEN', resolvedAt: null } : {}),
              },
            });
            updated += 1;
          }
        }
      }
      const open = await this.prisma.attendanceOccurrence.findMany({
        where: { companyId, userId, dayKey: { gte: fromKey, lte: toKey }, status: 'OPEN' },
        select: { id: true, dayKey: true, type: true },
      });
      const staleIds = open.filter((item) => !detectedKeys.has(`${item.dayKey}|${item.type}`)).map((item) => item.id);
      if (staleIds.length) {
        await this.prisma.attendanceOccurrence.updateMany({
          where: { id: { in: staleIds } },
          data: { status: 'RESOLVED', resolvedAt: new Date() },
        });
        resolved += staleIds.length;
      }
    }
    return { users: users.length, created, updated, resolved };
  }

  /** Varredura manual da Central de Ocorrências (gestor/DP, escopo por área). */
  async scanOccurrences(me: AuthPayload, body: any = {}) {
    const fromKey = String(body?.from ?? '');
    const toKey = String(body?.to ?? '');
    if (!isValidDayKey(fromKey) || !isValidDayKey(toKey) || fromKey > toKey) {
      throw new BadRequestException('Período inválido (use from/to YYYY-MM-DD).');
    }
    if (enumerateDays(fromKey, toKey).length > 62) throw new BadRequestException('Período máximo de 62 dias por varredura.');
    const visible = await this.visibleUserIdsFor(me);
    const result = await this.syncOccurrences(me.companyId, visible ? [...visible] : null, fromKey, toKey);
    await this.audit.record(me, {
      module: MODULE,
      entity: 'AttendanceOccurrence',
      action: 'SCAN',
      message: `Varredura de ocorrências ${fromKey}..${toKey}: ${result.created} novas, ${result.resolved} resolvidas`,
      after: result,
    });
    return result;
  }

  async listOccurrences(me: AuthPayload, query: any = {}) {
    const visible = await this.visibleUserIdsFor(me);
    const status = ['OPEN', 'JUSTIFIED', 'DISMISSED', 'RESOLVED'].includes(query?.status) ? query.status : undefined;
    const from = isValidDayKey(String(query?.from ?? '')) ? String(query.from) : undefined;
    const to = isValidDayKey(String(query?.to ?? '')) ? String(query.to) : undefined;
    const occurrences = await this.prisma.attendanceOccurrence.findMany({
      where: {
        companyId: me.companyId,
        ...(visible ? { userId: { in: [...visible] } } : {}),
        ...(status ? { status } : {}),
        ...(from || to ? { dayKey: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      },
      orderBy: [{ dayKey: 'desc' }, { severity: 'asc' }],
      take: 500,
    });
    return this.withUserNames(me.companyId, occurrences);
  }

  /** Ocorrências do próprio colaborador (portal). */
  async myOccurrences(me: AuthPayload) {
    const from = addDays(dayKeyFor(new Date()), -60);
    return this.prisma.attendanceOccurrence.findMany({
      where: { companyId: me.companyId, userId: me.sub, dayKey: { gte: from } },
      orderBy: { dayKey: 'desc' },
      take: 100,
    });
  }

  async treatOccurrence(me: AuthPayload, id: string, action: 'justify' | 'dismiss', body: any = {}) {
    const occurrence = await this.prisma.attendanceOccurrence.findFirst({ where: { id, companyId: me.companyId } });
    if (!occurrence) throw new NotFoundException('Ocorrência não encontrada.');
    const visible = await this.visibleUserIdsFor(me);
    if (visible && !visible.has(occurrence.userId)) throw new NotFoundException('Ocorrência não encontrada.');
    if (occurrence.status !== 'OPEN') throw new ConflictException('Esta ocorrência já foi tratada ou resolvida.');
    const note = text(body?.note ?? body?.justification);
    if (!note) throw new BadRequestException('Justificativa é obrigatória.');

    const treated = await this.prisma.attendanceOccurrence.update({
      where: { id },
      data: {
        status: action === 'justify' ? 'JUSTIFIED' : 'DISMISSED',
        justification: note,
        treatedById: me.sub,
        treatedAt: new Date(),
      },
    });
    await this.audit.record(me, {
      module: MODULE,
      entity: 'AttendanceOccurrence',
      entityId: id,
      action: action === 'justify' ? 'OCCURRENCE_JUSTIFIED' : 'OCCURRENCE_DISMISSED',
      message: `Ocorrência ${occurrence.type} de ${occurrence.dayKey} ${action === 'justify' ? 'justificada' : 'dispensada'}: ${note}`,
      before: { status: 'OPEN' },
      after: { status: treated.status },
    });
    return treated;
  }

  private async buildMirrorDays(companyId: string, userId: string, fromKey: string, toKey: string) {
    // Janela estendida em ±1 dia: jornadas noturnas têm a saída no dia civil
    // seguinte, e o primeiro dia do intervalo pode "doar" batidas para o anterior.
    const extendedFrom = addDays(fromKey, -1);
    const extendedTo = addDays(toKey, 1);
    const [entries, assignments, adjustments, coverageMap, holidays, profile] = await Promise.all([
      this.prisma.timeClockEntry.findMany({
        where: {
          companyId,
          userId,
          dayKey: { gte: extendedFrom, lte: extendedTo },
          status: 'VALID',
          treatments: { none: { action: 'EXCLUDE' } },
        },
        orderBy: { punchedAt: 'asc' },
      }),
      this.assignmentsForRange(companyId, userId, extendedFrom, extendedTo),
      this.prisma.timeAdjustmentRequest.findMany({
        where: { companyId, userId, dayKey: { gte: fromKey, lte: toKey } },
        orderBy: { createdAt: 'desc' },
      }),
      this.vacations.coverageForUsers(companyId, [userId], fromKey, toKey),
      this.holidayMap(companyId, extendedFrom, toKey),
      this.prisma.personnelEmployeeProfile.findFirst({ where: { companyId, userId }, select: { autoLunch: true, timeClockExempt: true } }),
    ]);
    const adjustmentByDay = new Map<string, (typeof adjustments)[number]>();
    const abonoDays = new Map<string, string>();
    for (const adjustment of adjustments) {
      if (!adjustmentByDay.has(adjustment.dayKey)) adjustmentByDay.set(adjustment.dayKey, adjustment);
      if ((adjustment as { type?: string }).type === 'ABONO_DIA' && adjustment.status === 'APPROVED') {
        abonoDays.set(adjustment.dayKey, (adjustment as { category?: string | null }).category ?? 'OUTRO');
      }
    }
    return this.composeUserDays({
      userId,
      fromKey,
      toKey,
      entries,
      assignments,
      holidays,
      coverageDays: coverageMap.get(userId) ?? new Map<string, DayCoverage>(),
      adjustmentByDay,
      abonoDays,
      flags: { autoLunch: Boolean(profile?.autoLunch), timeClockExempt: Boolean(profile?.timeClockExempt) },
    });
  }

  /**
   * Composição do espelho de um colaborador: atribui batidas ao dia de jornada
   * (jornadas noturnas puxam a saída do dia civil seguinte), aplica feriados,
   * cobertura de férias/afastamento e a tolerância por marcação, e avalia o dia.
   */
  private composeUserDays(input: {
    userId: string;
    fromKey: string;
    toKey: string;
    entries: Array<{
      id: string;
      punchedAt: Date;
      source: string;
      note: string | null;
      latitude: number | null;
      longitude: number | null;
    }>;
    assignments: Array<{ userId: string; startsAt: Date; endsAt: Date | null; rulesSnapshot?: unknown; toleranceSnapshot?: number | null; template: { weeklyRules: unknown; toleranceMinutes: number } }>;
    holidays: Map<string, string>;
    coverageDays: Map<string, DayCoverage>;
    adjustmentByDay?: Map<string, { id: string; status: string; reason: string }>;
    /** Dias com abono aprovado (falta justificada): dayKey → categoria. */
    abonoDays?: Map<string, string>;
    /** Config de ponto do colaborador: almoço automático e isenção (cargo de confiança). */
    flags?: { autoLunch: boolean; timeClockExempt: boolean };
  }) {
    const { userId, fromKey, toKey, entries, assignments, holidays, coverageDays, adjustmentByDay, abonoDays, flags } = input;
    const today = dayKeyFor(new Date());
    const byCivilDay = groupBy(entries, (e) => dayKeyFor(e.punchedAt));
    const ruleCache = new Map<string, ReturnType<PersonnelService['resolveRule']>>();
    const resolvedFor = (dayKey: string) => {
      let resolved = ruleCache.get(dayKey);
      if (!resolved) {
        resolved = this.resolveRule(assignments, userId, dayKey);
        ruleCache.set(dayKey, resolved);
      }
      return resolved;
    };
    const dayRuleAt = (dayKey: string) => {
      const resolved = resolvedFor(dayKey);
      return dayRuleFromSchedule(dayKey, resolved.rules, resolved.cycleAnchorDay);
    };

    const attributed = attributePunches({
      days: enumerateDays(addDays(fromKey, -1), toKey),
      byCivilDay,
      timeOf: (entry) => entry.punchedAt,
      ruleFor: dayRuleAt,
    });

    // Última saída do dia anterior à janela (para o cálculo de interjornada).
    let previousDayLastOut: Date | null = null;
    {
      const before = attributed.get(addDays(fromKey, -1)) ?? [];
      if (before.length > 0 && before.length % 2 === 0) previousDayLastOut = before[before.length - 1].punchedAt;
    }

    return enumerateDays(fromKey, toKey).map((dayKey) => {
      const dayEntries = attributed.get(dayKey) ?? [];
      const coverage = coverageDays.get(dayKey) ?? (abonoDays?.has(dayKey) ? ('JUSTIFIED' as const) : null);
      const holidayName = holidays.get(dayKey) ?? null;
      const resolved = resolvedFor(dayKey);
      const rule = dayRuleAt(dayKey);
      // Algumas escalas autorizadas mantêm a jornada prevista em feriados.
      const holidayCounts = Boolean(holidayName) && !resolved.worksHolidays;
      const abonado = Boolean(coverage) || holidayCounts;
      const plannedMinutes = abonado ? 0 : plannedMinutesFromSchedule(dayKey, resolved.rules, resolved.cycleAnchorDay);
      const punchTimes = dayEntries.map((entry) => entry.punchedAt);
      const base = effectiveWorkedMinutes({ punches: punchTimes, dayKey, rule: abonado ? null : rule, toleranceMinutes: resolved.toleranceMinutes });
      const marks = base.marks;
      let open = base.open;
      let workedMinutes = base.workedMinutes;

      // Almoço automático: com só entrada e saída (sem intervalo registrado), desconta o
      // intervalo previsto na escala — o colaborador não precisa bater o almoço.
      const breakMin = Math.max(0, rule?.breakMinutes ?? 0);
      const autoLunchApplied = Boolean(flags?.autoLunch) && !abonado && !open && dayEntries.length === 2 && breakMin > 0;
      if (autoLunchApplied) workedMinutes = Math.max(0, workedMinutes - breakMin);

      // Isento de ponto (cargo de confiança, CLT art. 62): não bate ponto; a jornada da
      // escala é considerada cumprida (previsto = trabalhado) para fins de cálculo/folha.
      const exemptApplied = Boolean(flags?.timeClockExempt) && !abonado && plannedMinutes > 0;
      if (exemptApplied) {
        workedMinutes = plannedMinutes;
        open = false;
      }

      const evaluation = exemptApplied
        ? evaluateDay({ punchCount: 2, workedMinutes: plannedMinutes, plannedMinutes, isToday: dayKey === today, hasOpenPair: false, coverage: null, isHoliday: holidayCounts })
        : evaluateDay({ punchCount: dayEntries.length, workedMinutes, plannedMinutes, isToday: dayKey === today, hasOpenPair: open, coverage, isHoliday: holidayCounts });
      let detected = exemptApplied ? [] : detectDayOccurrences({
        dayKey,
        status: evaluation.status,
        plannedMinutes,
        workedMinutes,
        punchTimes,
        rule,
        toleranceMinutes: resolved.toleranceMinutes,
        hasSchedule: resolved.hasSchedule,
        isHoliday: Boolean(holidayName),
        worksHolidays: resolved.worksHolidays,
        coverage,
        previousDayLastOut,
        isToday: dayKey === today,
      });
      // Com almoço automático, não cobra intervalo não registrado.
      if (autoLunchApplied) detected = detected.filter((d) => d.type !== 'MISSING_BREAK' && d.type !== 'SHORT_BREAK');
      previousDayLastOut =
        dayEntries.length > 0 && dayEntries.length % 2 === 0 ? dayEntries[dayEntries.length - 1].punchedAt : null;
      const adjustment = adjustmentByDay?.get(dayKey);
      return {
        dayKey,
        weekday: weekdayOf(dayKey),
        hasSchedule: resolved.hasSchedule,
        holiday: holidayName,
        rule,
        plannedMinutes,
        workedMinutes,
        ...evaluation,
        adjustment: adjustment ? { id: adjustment.id, status: adjustment.status, reason: adjustment.reason } : null,
        entries: dayEntries.map((entry, index) => publicEntry(entry, index)),
        toleranceMarks: marks,
        detected,
      };
    });
  }

  /** Feriados da empresa no intervalo, indexados por dayKey. */
  private async holidayMap(companyId: string, fromKey: string, toKey: string): Promise<Map<string, string>> {
    const rows = await this.prisma.companyHoliday.findMany({
      where: { companyId, dayKey: { gte: fromKey, lte: toKey } },
      select: { dayKey: true, name: true },
    });
    return new Map(rows.map((row) => [row.dayKey, row.name]));
  }

  /**
   * Abrangência do gestor: conjunto de userIds visíveis pela visibilidade por
   * área da plataforma (módulo access; null = sem restrição configurada).
   * O vínculo usuário→área vem do prontuário (PersonnelEmployeeProfile →
   * OrgEmployee.orgNode). O próprio usuário sempre se enxerga.
   */
  private async visibleUserIdsFor(me: AuthPayload): Promise<Set<string> | null> {
    let filter: string[] | null = null;
    try {
      filter = await this.access.listAreaFilter(me.sub, MODULE, 'view');
    } catch {
      filter = null;
    }
    return this.employeeUserIds(me.companyId, filter);
  }

  /**
   * Universo do ponto: apenas logins com cadastro de colaborador vinculado.
   * Quem existe só como conta de acesso (admin do portal, consultor) não bate
   * ponto e por isso não aparece em nenhuma visão do módulo — o cadastro
   * funcional é a fonte, nunca a lista de usuários.
   */
  private async employeeUserIds(companyId: string, orgNodeFilter: string[] | null): Promise<Set<string>> {
    const profiles = await this.prisma.personnelEmployeeProfile.findMany({
      where: {
        companyId,
        userId: { not: null },
        // Desligado continua no universo: o histórico de ponto e o fechamento
        // de meses anteriores precisam dele.
        ...(orgNodeFilter ? { employee: { is: { orgNodeId: { in: orgNodeFilter } } } } : {}),
      },
      select: { userId: true },
    });
    const ids = new Set<string>();
    for (const profile of profiles) if (profile.userId) ids.add(profile.userId);
    return ids;
  }

  /** Vigências que tocam o intervalo; userId null = empresa inteira (visão de equipe). */
  private async assignmentsForRange(companyId: string, userId: string | null, fromKey: string, toKey: string) {
    const from = companyTimeToUtc(fromKey, '00:00');
    const to = companyTimeToUtc(toKey, '23:59');
    return this.prisma.workScheduleAssignment.findMany({
      where: {
        companyId,
        ...(userId ? { userId } : {}),
        startsAt: { lte: to },
        OR: [{ endsAt: null }, { endsAt: { gte: from } }],
      },
      include: { template: { select: { name: true, kind: true, weeklyRules: true, toleranceMinutes: true, active: true } } },
      orderBy: { startsAt: 'desc' },
    });
  }

  // ------------------------------ Comprovante e memória de cálculo ------------------------------

  /** Dados imutáveis do extrato interno. Não é comprovante REP-P assinado/certificado. */
  async punchReceipt(me: AuthPayload, entryId: string) {
    const entry = await this.prisma.timeClockEntry.findFirst({
      where: { id: entryId, companyId: me.companyId, userId: me.sub },
      include: { receiptSnapshot: true },
    });
    if (!entry) throw new NotFoundException('Batida não encontrada.');
    let snapshot = entry.receiptSnapshot;
    if (!snapshot) {
      const [company, user, profile] = await Promise.all([
        this.prisma.company.findUnique({ where: { id: me.companyId }, select: { name: true, cnpj: true } }),
        this.prisma.user.findUnique({ where: { id: me.sub }, select: { name: true } }),
        this.prisma.personnelEmployeeProfile.findFirst({
          where: { companyId: me.companyId, userId: me.sub },
          select: { cpf: true },
          orderBy: { updatedAt: 'desc' },
        }),
      ]);
      if (!company || !user) throw new NotFoundException('Dados cadastrais da marcação não encontrados.');
      snapshot = await this.prisma.timeClockReceiptSnapshot.upsert({
        where: { entryId: entry.id },
        create: {
          companyId: me.companyId,
          entryId: entry.id,
          companyName: company.name,
          companyRegistrationMasked: maskRegistration(company.cnpj),
          employeeName: user.name,
          employeeRegistrationMasked: maskRegistration(profile?.cpf),
          timezone: COMPANY_TIMEZONE,
          snapshotOrigin: 'ON_DEMAND_LEGACY',
          checksum: sha256(`${entry.id}|${entry.hash}|${entry.punchedAt.toISOString()}|${entry.sequenceScope}|${entry.nsr}`),
        },
        update: {},
      });
    }
    await this.audit.record(me, {
      module: MODULE,
      entity: 'TimeClockEntry',
      entityId: entry.id,
      action: 'INTERNAL_RECORD_EXTRACT',
      message: `Extrato interno da marcação ${entry.nsr} emitido`,
    });
    return {
      documentType: 'INTERNAL_TIME_RECORD_EXTRACT',
      legalNotice: 'Extrato interno de marcação. Não substitui comprovante REP-P assinado nem comprova certificação legal do sistema.',
      company: { name: snapshot.companyName, registrationMasked: snapshot.companyRegistrationMasked },
      employee: { name: snapshot.employeeName, registrationMasked: snapshot.employeeRegistrationMasked },
      entry: {
        id: entry.id,
        dayKey: entry.dayKey,
        punchedAt: entry.punchedAt,
        recordedAt: entry.createdAt,
        kind: entry.kind,
        source: entry.source,
        nsr: entry.nsr.toString(),
        recordSequence: entry.nsr.toString(),
      },
      snapshot: {
        capturedAt: snapshot.capturedAt,
        origin: snapshot.snapshotOrigin,
        timezone: snapshot.timezone,
        checksum: snapshot.checksum,
      },
      generatedAt: new Date(),
    };
  }

  /**
   * "Entenda este cálculo": memória de cálculo do dia, reproduzível a partir
   * das mesmas funções puras usadas no espelho (batidas consideradas e
   * desconsideradas, regra/vigência aplicada, tolerâncias, pares e saldo).
   */
  async explainDay(me: AuthPayload, targetUserId: string, dayKey: string) {
    if (!isValidDayKey(dayKey)) throw new BadRequestException('Dia inválido (use YYYY-MM-DD).');
    await this.assertCanViewTimesheetUser(me, targetUserId);
    const extendedFrom = addDays(dayKey, -1);
    const extendedTo = addDays(dayKey, 1);
    const [entries, cancelled, assignments, coverageMap, holidays, user] = await Promise.all([
      this.prisma.timeClockEntry.findMany({
        where: {
          companyId: me.companyId,
          userId: targetUserId,
          dayKey: { gte: extendedFrom, lte: extendedTo },
          status: 'VALID',
          treatments: { none: { action: 'EXCLUDE' } },
        },
        orderBy: { punchedAt: 'asc' },
      }),
      this.prisma.timeClockEntry.findMany({
        where: {
          companyId: me.companyId,
          userId: targetUserId,
          dayKey,
          OR: [{ status: 'CANCELLED' }, { treatments: { some: { action: 'EXCLUDE' } } }],
        },
        include: { treatments: { where: { action: 'EXCLUDE' }, orderBy: { createdAt: 'desc' }, take: 1 } },
        orderBy: { punchedAt: 'asc' },
      }),
      this.assignmentsForRange(me.companyId, targetUserId, extendedFrom, extendedTo),
      this.vacations.coverageForUsers(me.companyId, [targetUserId], dayKey, dayKey),
      this.holidayMap(me.companyId, extendedFrom, dayKey),
      this.prisma.user.findFirst({ where: { id: targetUserId, companyId: me.companyId }, select: { id: true, name: true } }),
    ]);
    if (!user) throw new NotFoundException('Colaborador não encontrado.');

    const abono = await this.prisma.timeAdjustmentRequest.findFirst({
      where: { companyId: me.companyId, userId: targetUserId, dayKey, type: 'ABONO_DIA', status: 'APPROVED' },
      select: { category: true },
    });
    const day = this.composeUserDays({
      userId: targetUserId,
      fromKey: dayKey,
      toKey: dayKey,
      entries,
      assignments,
      holidays,
      coverageDays: coverageMap.get(targetUserId) ?? new Map<string, DayCoverage>(),
      abonoDays: abono ? new Map([[dayKey, abono.category ?? 'OUTRO']]) : undefined,
    })[0];

    const resolved = this.resolveRule(assignments, targetUserId, dayKey);
    const rule = dayRuleFromSchedule(dayKey, resolved.rules, resolved.cycleAnchorDay);
    const dayStart = companyTimeToUtc(dayKey, '00:00');
    const assignment = assignments.find(
      (a) => a.userId === targetUserId && a.startsAt.getTime() <= dayStart.getTime() + 86_399_000 && (!a.endsAt || a.endsAt.getTime() >= dayStart.getTime()),
    );

    const marks = (day as { toleranceMarks?: ToleranceMark[] }).toleranceMarks ?? [];
    const fmt = (date: Date) => formatCompanyTime(date);
    const pairs: string[] = [];
    const effective = marks.map((mark) => mark.effective);
    for (let i = 0; i + 1 < effective.length; i += 2) {
      const minutes = Math.round((effective[i + 1].getTime() - effective[i].getTime()) / 60_000);
      pairs.push(`${fmt(effective[i])} → ${fmt(effective[i + 1])} = ${minutes} min`);
    }

    const steps: string[] = [];
    if (assignment) {
      const kindLabel = assignment.template.kind === 'CYCLE' ? 'ciclo' : 'semanal';
      steps.push(
        `Escala vigente: "${assignment.template.name}" (${kindLabel}, vigência desde ${fmt(assignment.startsAt)}` +
          `${resolved.cycleAnchorDay ? `, âncora do ciclo em ${resolved.cycleAnchorDay}` : ''}). ` +
          (rule ? `Regra do dia: ${rule.start}–${rule.end}${rule.breakMinutes ? ` com ${rule.breakMinutes} min de intervalo` : ''}, tolerância de ±${resolved.toleranceMinutes} min por marcação.` : 'Dia de folga na escala.'),
      );
    } else {
      steps.push('Sem escala vigente para este dia: não há jornada prevista.');
    }
    if (day.holiday) {
      steps.push(
        resolved.worksHolidays
          ? `Feriado "${day.holiday}", mas esta escala trabalha normalmente em feriados (ex.: 12x36) — jornada prevista mantida.`
          : `Feriado "${day.holiday}": jornada prevista zerada (ausência não é falta; trabalho vira crédito).`,
      );
    }
    if (day.status === 'VACATION') steps.push('Dia coberto por férias aprovadas: jornada abonada (saldo 0).');
    if (day.status === 'LEAVE') steps.push('Dia coberto por afastamento/atestado: jornada abonada (saldo 0).');
    if (day.status === 'JUSTIFIED') steps.push('Dia abonado por ajuste aprovado (falta justificada): jornada abonada (saldo 0).');
    if (marks.length) {
      const described = marks.map((mark, index) => {
        const base = `${index + 1}ª ${mark.role === 'ENTRADA' ? 'entrada' : mark.role === 'SAIDA' ? 'saída' : 'marcação'}: ${fmt(mark.original)}`;
        return mark.clamped ? `${base} → considerada ${fmt(mark.effective)} (dentro da janela de tolerância)` : base;
      });
      steps.push(`Batidas consideradas (${marks.length}): ${described.join('; ')}.`);
    } else {
      steps.push('Nenhuma batida válida no dia.');
    }
    if (cancelled.length) {
      steps.push(
        `Batidas desconsideradas na apuração (${cancelled.length}, por tratamento de ajuste aprovado): ${cancelled.map((c) => fmt(c.punchedAt)).join(', ')}. O registro bruto original permanece imutável.`,
      );
    }
    if (pairs.length) steps.push(`Pareamento entrada/saída: ${pairs.join(' + ')} ⇒ ${day.workedMinutes} min trabalhados.`);
    steps.push(
      `Previsto ${day.plannedMinutes} min · trabalhado ${day.workedMinutes} min ⇒ saldo ${day.balanceMinutes >= 0 ? '+' : ''}${day.balanceMinutes} min (situação: ${day.status}).`,
    );

    const response = {
      dayKey,
      user,
      schedule: assignment
        ? { name: assignment.template.name, kind: assignment.template.kind, toleranceMinutes: resolved.toleranceMinutes, cycleAnchorDay: resolved.cycleAnchorDay, rule }
        : null,
      holiday: day.holiday,
      status: day.status,
      plannedMinutes: day.plannedMinutes,
      workedMinutes: day.workedMinutes,
      balanceMinutes: day.balanceMinutes,
      consideredEntries: (day.entries as Array<Record<string, unknown>>).map((entry, index) => ({
        ...entry,
        original: marks[index]?.original ?? null,
        effective: marks[index]?.effective ?? null,
        clamped: marks[index]?.clamped ?? false,
      })),
      cancelledEntries: cancelled.map((entry, index) => ({
        ...publicEntry(entry, index),
        treatmentReason: entry.treatments[0]?.reason ?? (entry.status === 'CANCELLED' ? 'Tratamento legado' : null),
      })),
      pairs,
      steps,
    };

    const inputHash = sha256(
      stableJson({
        algorithmVersion: CALCULATION_ALGORITHM_VERSION,
        dayKey,
        entries: entries.map((entry) => ({
          id: entry.id,
          punchedAt: entry.punchedAt,
          hash: entry.hash,
          status: entry.status,
          nsr: entry.nsr,
        })),
        excluded: cancelled.map((entry) => ({
          id: entry.id,
          status: entry.status,
          treatments: entry.treatments.map((item) => ({ id: item.id, requestId: item.adjustmentRequestId, createdAt: item.createdAt })),
        })),
        assignments: assignments.map((item) => ({
          id: item.id,
          startsAt: item.startsAt,
          endsAt: item.endsAt,
          rulesSnapshot: item.rulesSnapshot,
          toleranceSnapshot: item.toleranceSnapshot,
          cycleAnchorDay: item.cycleAnchorDay,
        })),
        holiday: day.holiday,
        status: day.status,
        plannedMinutes: day.plannedMinutes,
        workedMinutes: day.workedMinutes,
        balanceMinutes: day.balanceMinutes,
      }),
    );
    const snapshot = jsonValue(response);
    const memory = await this.prisma.timesheetCalculationMemory.upsert({
      where: {
        companyId_userId_dayKey_algorithmVersion_inputHash: {
          companyId: me.companyId,
          userId: targetUserId,
          dayKey,
          algorithmVersion: CALCULATION_ALGORITHM_VERSION,
          inputHash,
        },
      },
      create: {
        companyId: me.companyId,
        userId: targetUserId,
        dayKey,
        algorithmVersion: CALCULATION_ALGORITHM_VERSION,
        inputHash,
        snapshot,
        calculatedById: me.sub,
      },
      update: {},
      select: { id: true, algorithmVersion: true, inputHash: true, calculatedAt: true },
    });

    return { ...response, memory };
  }

  private resolveRule(
    assignments: Array<{
      userId: string;
      startsAt: Date;
      endsAt: Date | null;
      rulesSnapshot?: unknown;
      toleranceSnapshot?: number | null;
      cycleAnchorDay?: string | null;
      template: { weeklyRules: unknown; toleranceMinutes: number };
    }>,
    userId: string,
    dayKey: string,
  ): { rules: ScheduleRules | null; toleranceMinutes: number; hasSchedule: boolean; cycleAnchorDay: string | null; worksHolidays: boolean } {
    const dayStart = companyTimeToUtc(dayKey, '00:00');
    const match = assignments.find(
      (a) => a.userId === userId && a.startsAt.getTime() <= dayStart.getTime() + 86_399_000 && (!a.endsAt || a.endsAt.getTime() >= dayStart.getTime()),
    );
    if (!match) {
      return { rules: null, toleranceMinutes: DEFAULT_TOLERANCE_MINUTES, hasSchedule: false, cycleAnchorDay: null, worksHolidays: false };
    }
    // O snapshot congela a vigência: editar o template não reescreve o passado.
    const rules = (match.rulesSnapshot ?? match.template.weeklyRules) as ScheduleRules;
    return {
      rules,
      toleranceMinutes: match.toleranceSnapshot ?? match.template.toleranceMinutes,
      hasSchedule: true,
      cycleAnchorDay: match.cycleAnchorDay ?? null,
      worksHolidays: Boolean((rules as { worksHolidays?: boolean })?.worksHolidays),
    };
  }

  private async assertCanViewTimesheetUser(me: AuthPayload, targetUserId: string) {
    if (targetUserId === me.sub) return;
    const isAdmin = ['SUPER_ADMIN', 'COMPANY_ADMIN'].includes(String(me.role));
    if (!isAdmin) {
      const actor = await this.prisma.user.findFirst({
        where: { id: me.sub, companyId: me.companyId, active: true, deletedAt: null },
        select: {
          permissions: { select: { permission: { select: { key: true } } } },
          accessProfile: { select: { permissions: { select: { permission: { select: { key: true } } } } } },
        },
      });
      const keys = new Set<string>();
      actor?.permissions.forEach((item) => keys.add(item.permission.key));
      actor?.accessProfile?.permissions.forEach((item) => keys.add(item.permission.key));
      if (!keys.has('ponto:team') && !keys.has('ponto:manage')) {
        throw new ForbiddenException('Você não tem permissão para consultar a memória de cálculo de outro colaborador.');
      }
    }
    const visible = await this.visibleUserIdsFor(me);
    if (visible && !visible.has(targetUserId)) throw new ForbiddenException('Colaborador fora da sua abrangência de acesso.');
  }

  private async periodStatus(companyId: string, ref: string): Promise<string> {
    const period = await this.prisma.timesheetPeriod.findUnique({
      where: { companyId_periodRef: { companyId, periodRef: ref } },
      select: { status: true },
    });
    return period?.status ?? 'OPEN';
  }

  private async assertPeriodOpen(companyId: string, ref: string) {
    if ((await this.periodStatus(companyId, ref)) === 'CLOSED') {
      throw new ConflictException(`Competência ${ref} está fechada para batidas e ajustes.`);
    }
  }

  private assertPeriodRef(ref: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ref)) throw new BadRequestException('Competência inválida (use YYYY-MM).');
  }

  /** Resolve nomes de usuários referenciados por id (modelos sem @relation). */
  private async withUserNames<T extends Record<string, any>>(companyId: string, rows: T[], extraField?: string) {
    const ids = new Set<string>();
    for (const row of rows) {
      if (typeof row.userId === 'string') ids.add(row.userId);
      if (extraField && typeof row[extraField] === 'string') ids.add(row[extraField]);
      if (typeof row.decidedById === 'string') ids.add(row.decidedById);
    }
    if (!ids.size) return rows.map((row) => ({ ...row, user: null }));
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...ids] }, companyId },
      select: { id: true, name: true, email: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return rows.map((row) => ({
      ...row,
      user: typeof row.userId === 'string' ? (byId.get(row.userId) ?? null) : null,
      decidedBy: typeof row.decidedById === 'string' ? (byId.get(row.decidedById) ?? null) : null,
      ...(extraField ? { [`${extraField.replace(/Id$/, '')}User`]: byId.get(row[extraField]) ?? null } : {}),
    }));
  }
}

// ------------------------------ Helpers ------------------------------

function publicEntry(
  entry: {
    id: string;
    punchedAt: Date;
    source: string;
    note: string | null;
    latitude: number | null;
    longitude: number | null;
    nsr?: bigint | null;
  },
  index: number,
) {
  return {
    id: entry.id,
    punchedAt: entry.punchedAt,
    // Alternância derivada da posição na jornada atribuída (a batida em si é
    // imutável; o rótulo IN/OUT é interpretação da apuração).
    kind: index % 2 === 0 ? 'IN' : 'OUT',
    source: entry.source,
    note: entry.note,
    hasLocation: entry.latitude != null && entry.longitude != null,
    nsr: entry.nsr == null ? null : entry.nsr.toString(),
  };
}

/** Serializa uma batida para resposta HTTP (BigInt → number). */
function serializeEntry<T extends { nsr?: bigint | null }>(entry: T) {
  return { ...entry, nsr: entry.nsr == null ? null : entry.nsr.toString() };
}

/** HH:MM no fuso da empresa (UTC-3). */
function formatCompanyTime(date: Date): string {
  return new Date(date.getTime() - 3 * 60 * 60_000).toISOString().slice(11, 16);
}

function sumTotals(days: Array<{ plannedMinutes: number; workedMinutes: number; balanceMinutes: number; status: string }>) {
  const totals = {
    plannedMinutes: 0,
    workedMinutes: 0,
    balanceMinutes: 0,
    okDays: 0,
    inconsistentDays: 0,
    absentDays: 0,
  };
  for (const day of days) {
    totals.plannedMinutes += day.plannedMinutes;
    totals.workedMinutes += day.workedMinutes;
    totals.balanceMinutes += day.balanceMinutes;
    if (day.status === 'OK' || day.status === 'OVERTIME' || day.status === 'UNDERTIME') totals.okDays += 1;
    if (day.status === 'INCOMPLETE') totals.inconsistentDays += 1;
    if (day.status === 'ABSENT') totals.absentDays += 1;
  }
  return totals;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

function text(value: unknown): string | null {
  const t = String(value ?? '').trim();
  return t || null;
}

function normalizeSyncId(value: unknown): string | null {
  const syncId = text(value);
  if (!syncId) return null;
  if (syncId.length < 8 || syncId.length > 120 || !/^[A-Za-z0-9._:-]+$/.test(syncId)) {
    throw new BadRequestException('Identificador de sincronização inválido.');
  }
  return syncId;
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null || value === '') return fallback;
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  throw new BadRequestException('Valor booleano inválido.');
}

function maskRegistration(value: string | null | undefined): string | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits ? `***${digits.slice(-4)}` : null;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner) => {
    if (typeof inner === 'bigint') return inner.toString();
    if (inner instanceof Date) return inner.toISOString();
    return inner;
  });
}

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(stableJson(value)) as Prisma.InputJsonValue;
}

function finiteOrNull(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function csvSafe(value: string): string {
  return String(value ?? '').replaceAll(';', ',').replaceAll(/\r?\n/g, ' ');
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new BadRequestException('Valor numérico inválido.');
  return Math.min(max, Math.max(min, Math.round(n)));
}
