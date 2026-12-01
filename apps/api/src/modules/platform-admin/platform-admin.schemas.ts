import { z } from 'zod';
import { PLATFORM_MODULE_STATUSES } from './platform-admin.catalog';

/**
 * Contratos de entrada do Portal Admin Global. Chaves desconhecidas são
 * descartadas (o serviço só lê o que está aqui) e textos vazios viram null.
 */

const text = (max: number) =>
  z.string().trim().max(max, `Use até ${max} caracteres.`).transform((value) => (value === '' ? null : value)).nullish();

const requiredText = (min: number, max: number, label: string) =>
  z.string().trim().min(min, `${label}: informe ao menos ${min} caracteres.`).max(max, `${label}: use até ${max} caracteres.`);

const email = z
  .union([z.literal(''), z.string().trim().toLowerCase().pipe(z.email('E-mail inválido.'))])
  .transform((value) => (value === '' ? null : value))
  .nullish();

const count = (max = 1_000_000) => z.number().int('Use um número inteiro.').min(0, 'Use um número positivo.').max(max).nullish();

const dateText = z
  .string()
  .trim()
  .max(40)
  .transform((value) => (value === '' ? null : value))
  .refine((value) => value === null || !Number.isNaN(new Date(value).getTime()), 'Data inválida.')
  .nullish();

export const COMPANY_STATUS_VALUES = ['ACTIVE', 'SUSPENDED', 'INACTIVE'] as const;
export const COMPANY_LIFECYCLE_VALUES = ['ACTIVE', 'IMPLEMENTATION', 'TRIAL', 'SUSPENDED', 'INACTIVE'] as const;

const companyFields = {
  tradeName: text(200),
  cnpj: text(32),
  email,
  phone: text(40),
  addressLine: text(300),
  city: text(120),
  state: text(40),
  segment: text(120),
  maxUsers: count(100_000),
  notes: text(4000),
  status: z.enum(COMPANY_STATUS_VALUES).nullish(),
  areaAccessEnabled: z.boolean().nullish(),
  slug: text(63),
  customDomain: text(253),
  lifecycleStatus: z.enum(COMPANY_LIFECYCLE_VALUES).optional(),
  planCode: text(40),
  internalCode: text(40),
  commercialOwner: text(120),
  implementationOwner: text(120),
  primaryContactName: text(120),
  primaryContactEmail: email,
  contractEndsAt: dateText,
  storageLimitMb: count(),
  maxBranches: count(),
  maxDocuments: count(),
  maxForms: count(),
  maxIndicators: count(),
  maxIntegrations: count(),
};

export const companyCreateSchema = z.object({ name: requiredText(2, 200, 'Razão social'), ...companyFields });
export const companyUpdateSchema = z.object({ name: requiredText(2, 200, 'Razão social').optional(), ...companyFields });
export type CompanyCreateInput = z.infer<typeof companyCreateSchema>;
export type CompanyUpdateInput = z.infer<typeof companyUpdateSchema>;

export const companyStatusSchema = z.object({
  status: z.enum(COMPANY_STATUS_VALUES),
  reason: text(500),
});

export const moduleStatusSchema = z.object({
  status: z.enum(PLATFORM_MODULE_STATUSES),
  reason: text(500),
  note: text(500),
  readOnly: z.boolean().optional(),
  activationScheduledAt: dateText,
  expirationScheduledAt: dateText,
  trialEndsAt: dateText,
});

export const pageStatusSchema = z.object({
  status: z.enum(['HERDADO_DO_MODULO', 'ATIVO', 'BLOQUEADO']),
  reason: text(500),
  note: text(500),
});

export const planUpsertSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,40}$/, 'Código do plano: use de 2 a 40 letras, números, _ ou -.'),
  name: requiredText(2, 120, 'Nome do plano'),
  description: text(1000),
  monthlyPriceCents: z.number().int().min(0).max(1_000_000_000).optional(),
  setupPriceCents: z.number().int().min(0).max(1_000_000_000).optional(),
  defaultUsers: count(100_000),
  defaultBranches: count(10_000),
  storageLimitMb: count(),
  supportLevel: text(120),
  sla: text(120),
  trialDays: count(365),
  moduleCodes: z.array(z.string().trim().min(1).max(80)).max(500).optional(),
});

export const supportSessionSchema = z.object({
  companyId: z.guid('Selecione a empresa.'),
  reason: requiredText(3, 200, 'Motivo'),
  justification: requiredText(10, 1000, 'Justificativa'),
  minutes: z.number().int().min(5).max(240).optional(),
  readOnly: z.boolean().optional(),
});

export const featureFlagSchema = z.object({
  key: z.string().trim().regex(/^[a-zA-Z0-9_.:-]{2,120}$/, 'Chave inválida.'),
  name: text(200),
  description: text(1000),
  enabled: z.boolean(),
  rolloutPercentage: z.number().int().min(0).max(100).nullish(),
  environment: text(40),
  experimental: z.boolean().optional(),
});

export const TICKET_STATUSES = ['Aberto', 'Em análise', 'Em atendimento', 'Aguardando retorno do solicitante', 'Resolvido', 'Encerrado', 'Cancelado'] as const;
export const TICKET_PRIORITIES = ['Baixa', 'Média', 'Alta', 'Crítica'] as const;

export const contactReadSchema = z.object({ read: z.boolean() });
export const ticketMessageSchema = z.object({
  message: requiredText(1, 10_000, 'Resposta'),
  isInternal: z.boolean().optional(),
});
export const ticketUpdateSchema = z
  .object({
    status: z.enum(TICKET_STATUSES).optional(),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    assignedToUserId: z.guid().nullish(),
  })
  .refine((value) => value.status !== undefined || value.priority !== undefined || value.assignedToUserId !== undefined, 'Nada para atualizar.');

/** Senha interna: 10+ caracteres com letra e número; o resto fica a critério de quem cria. */
export const strongPassword = z
  .string()
  .min(10, 'A senha precisa ter ao menos 10 caracteres.')
  .max(128, 'A senha pode ter até 128 caracteres.')
  .refine((value) => /[A-Za-zÀ-ÿ]/.test(value) && /\d/.test(value), 'Use letras e números na senha.');

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Informe a senha atual.').max(128),
  newPassword: strongPassword,
});

export const PLATFORM_USER_STATUSES = ['ACTIVE', 'BLOCKED', 'INACTIVE'] as const;

export const teamMemberCreateSchema = z.object({
  name: requiredText(2, 120, 'Nome'),
  email: z.string().trim().toLowerCase().pipe(z.email('E-mail inválido.')),
  jobTitle: text(120),
  phone: text(40),
  roleCodes: z.array(z.string().trim().min(2).max(60)).min(1, 'Escolha ao menos um papel.').max(10),
});

export const teamMemberUpdateSchema = z.object({
  name: requiredText(2, 120, 'Nome').optional(),
  jobTitle: text(120),
  phone: text(40),
  roleCodes: z.array(z.string().trim().min(2).max(60)).min(1, 'Escolha ao menos um papel.').max(10).optional(),
  status: z.enum(PLATFORM_USER_STATUSES).optional(),
});

export const accessLogQuerySchema = z.object({
  result: z.enum(['SUCCESS', 'ERROR', 'DENIED']).optional(),
  q: z.string().trim().max(120).optional(),
  take: z.coerce.number().int().min(1).max(200).optional(),
  skip: z.coerce.number().int().min(0).max(100_000).optional(),
});
