import { UserRoleEnum } from '@prisma/client';

export interface AuthPayload {
  sub: string;
  /** Identifica a sessão persistida. Demonstrações e JWTs anteriores não têm este campo. */
  sessionId?: string;
  email: string;
  name: string;
  role: UserRoleEnum;
  /** Empresa EFETIVA da sessão (a de origem ou, p/ Super Admin, a empresa ativa escolhida). */
  companyId: string;
  /** Empresa de origem do usuário (User.companyId). Só difere de companyId quando impersonando. */
  homeCompanyId?: string;
  /** true quando o Super Admin está administrando uma empresa diferente da sua origem. */
  impersonating?: boolean;
  /** Código do perfil de acesso efetivo, usado por guards de sessão exclusiva. */
  accessProfileCode?: string | null;
}
