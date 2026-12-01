/** Contratos das respostas do Portal Admin Global (API /platform-admin). */

export interface PlatformProfile {
  id: string;
  email: string;
  name: string;
  jobTitle?: string | null;
  avatarUrl?: string | null;
  status?: string;
  mfaEnabled?: boolean;
  passwordResetRequired?: boolean;
  lastLoginAt?: string | null;
  sessionId?: string;
  roles: { code: string; name: string }[];
  permissions: string[];
}

export interface CompanyProfile {
  internalCode?: string | null;
  lifecycleStatus: string;
  planCode?: string | null;
  contractEndsAt?: string | null;
  commercialOwner?: string | null;
  implementationOwner?: string | null;
  primaryContactName?: string | null;
  primaryContactEmail?: string | null;
  healthScore?: number;
  storageUsedMb?: number;
  storageLimitMb?: number | null;
  notes?: string | null;
}

export interface CompanyRow {
  id: string;
  name: string;
  tradeName?: string | null;
  cnpj?: string | null;
  slug?: string | null;
  customDomain?: string | null;
  email?: string | null;
  phone?: string | null;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  segment?: string | null;
  maxUsers?: number | null;
  notes?: string | null;
  active?: boolean;
  status: string;
  areaAccessEnabled?: boolean;
  createdAt?: string;
  profile?: CompanyProfile | null;
  usage?: { users: number; modules: number; lastAccessAt?: string | null };
}

export interface CompanyListResponse {
  rows: CompanyRow[];
  total: number;
}

export interface AuditRow {
  id: string;
  userEmail?: string | null;
  action: string;
  companyId?: string | null;
  moduleCode?: string | null;
  targetType?: string | null;
  targetLabel?: string | null;
  result: string;
  justification?: string | null;
  beforeValue?: string | null;
  afterValue?: string | null;
  ip?: string | null;
  createdAt: string;
}

export interface CompanyDetail {
  company: CompanyRow;
  profile: CompanyProfile | null;
  usage: Record<string, number>;
  users: Array<{ id: string; name: string; email: string; role: string; status: string; active: boolean; lastLoginAt?: string | null }>;
  businessModules?: Array<{ code: string; name: string; core: boolean; active: boolean; exception: boolean }>;
  logs: AuditRow[];
  supportSessions?: SupportSession[];
  statusHistory?: Array<{ id: string; previousStatus?: string | null; newStatus: string; reason?: string | null; changedByEmail?: string | null; createdAt: string }>;
}

export interface ModuleCatalog {
  code: string;
  name: string;
  category?: string | null;
  route?: string | null;
  globalStatus: string;
}

export interface MatrixCompany {
  id: string;
  name: string;
  tradeName?: string | null;
  status?: string;
  planCode: string;
  modules: { moduleCode: string; status: string; readOnly: boolean; note?: string | null }[];
}

export interface MatrixPlan {
  code: string;
  name: string;
  businessModules: string[];
}

export interface BusinessModuleRow {
  code: string;
  name: string;
  menuOrder: number;
  core: boolean;
  members: string[];
}

export interface PlanRow {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  status?: string;
  monthlyPriceCents: number;
  setupPriceCents?: number;
  defaultUsers?: number | null;
  defaultBranches?: number | null;
  storageLimitMb?: number | null;
  supportLevel?: string | null;
  sla?: string | null;
  trialDays?: number | null;
  modules: { moduleCode: string; included: boolean }[];
}

export interface CompanyAuditEntry {
  id: string;
  action: string;
  module: string | null;
  entity: string;
  entityId: string | null;
  recordLabel: string | null;
  payload: string | null;
  beforeValue: string | null;
  afterValue: string | null;
  result: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  user: { id: string; name: string; email: string } | null;
}

export interface SystemHealth {
  status: string;
  provider?: string;
  environment: string;
  tables: number;
  responseMs: number;
  message?: string;
  version?: string | null;
  nodeVersion?: string;
  uptimeSeconds?: number;
  startedAt?: string;
  memoryRssBytes?: number;
  heapUsedBytes?: number;
  databaseSizeBytes?: number | null;
  connections?: number | null;
  migrations?: { applied: number; failed: number; lastName: string | null; lastAt: string | null } | null;
}

export interface DashboardPayload {
  generatedAt?: string;
  cards: Record<string, number | string | null | undefined>;
  alerts: { code: string; label: string; count: number }[];
  charts: {
    companiesByPlan?: { planCode: string; planName?: string; companies: number }[];
    loginsByDay?: { day: string; logins: number }[];
    topCompanies?: { companyId: string; name: string; logins: number }[];
  };
  health: SystemHealth;
  recentAudit: AuditRow[];
}

export interface InboxSummary {
  unreadContacts: number;
  openTickets: number;
  lastContactAt?: string | null;
}

export interface ContactMessage {
  id: string;
  name: string;
  company: string;
  role?: string | null;
  email: string;
  phone?: string | null;
  requestType: string;
  message: string;
  read: boolean;
  siteVisitId?: string | null;
  createdAt: string;
}

export interface TicketMessage {
  id: string;
  message: string;
  isInternal: boolean;
  createdAt: string;
  authorName?: string | null;
  authorRole?: string | null;
  user?: { id: string; name: string; email: string } | null;
}

export interface SupportTicket {
  id: string;
  title: string;
  description?: string;
  type?: string;
  priority: string;
  status: string;
  module?: string | null;
  requesterName: string;
  requesterEmail: string;
  createdAt: string;
  updatedAt?: string;
  closedAt?: string | null;
  company?: { id: string; name: string } | null;
  assignedToUser?: { id: string; name: string } | null;
  messages?: TicketMessage[];
  attachments?: Array<{ id: string; fileName: string; fileUrl: string; fileType: string; fileSize: number }>;
}

export interface CompanySession {
  id: string;
  createdAt: string;
  expiresAt: string;
  ip?: string | null;
  userAgent?: string | null;
  user: { id: string; name: string; email: string; role?: string; company?: { id: string; name: string; tradeName?: string | null } | null };
}

export interface InternalSession {
  id: string;
  createdAt: string;
  lastSeenAt?: string | null;
  expiresAt: string;
  ip?: string | null;
  userAgent?: string | null;
  user: { id: string; name: string; email: string };
}

export interface SessionsPayload {
  companySessions: CompanySession[];
  adminSessions: InternalSession[];
  deniedLast24h?: number;
  activeSupport?: number;
}

export interface SupportSession {
  id: string;
  companyId: string;
  companyName?: string;
  adminEmail: string;
  reason: string;
  justification: string;
  readOnly: boolean;
  startsAt?: string;
  expiresAt: string;
  endedAt?: string | null;
  createdAt: string;
  state?: 'ACTIVE' | 'ENDED' | 'EXPIRED';
}

export interface AccessLogRow {
  id: string;
  userEmail?: string | null;
  action: string;
  result: string;
  message?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  path?: string | null;
  createdAt: string;
}

export interface TeamMember {
  id: string;
  email: string;
  name: string;
  jobTitle?: string | null;
  phone?: string | null;
  status: string;
  mfaEnabled: boolean;
  passwordResetRequired: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
  roles: { code: string; name: string }[];
  activeSessions: number;
}

export interface TeamRole {
  code: string;
  name: string;
  description?: string | null;
  system: boolean;
  status: string;
  members: number;
  permissions: { key: string; description: string; group: string }[];
}

export interface AccountSession {
  id: string;
  ip?: string | null;
  userAgent?: string | null;
  createdAt: string;
  lastSeenAt?: string | null;
  expiresAt: string;
  current: boolean;
}

export interface EmailSettings {
  configured: boolean;
  source: 'db' | 'env' | 'none';
  host: string | null;
  port: number;
  secure: boolean;
  username: string | null;
  hasPassword: boolean;
  fromName: string | null;
  fromAddress: string | null;
  replyTo: string | null;
  status: string;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}

export interface Mailbox {
  id: string;
  address: string;
  displayName: string | null;
  purpose: string | null;
  isDefault: boolean;
  active: boolean;
}

export interface SeoPresencePayload {
  settings: Record<string, string>;
  publicUrls: string[];
  protectedPrefixes: string[];
  robotsPolicy: { oaiSearchBot: string; gptBot: string };
  generatedFiles: Record<string, string>;
}

export interface MigrationRow {
  name: string;
  finishedAt: string | null;
  startedAt: string;
  rolledBackAt: string | null;
  steps: number;
  failed: boolean;
}

export interface FeatureFlagRow {
  id?: string;
  key: string;
  name: string;
  description?: string | null;
  enabled: boolean;
  rolloutPercentage?: number | null;
  environment?: string | null;
  experimental?: boolean;
  updatedAt?: string;
}
