'use client';

import { createContext, useContext } from 'react';
import type { CompanyRow, InboxSummary, PlatformProfile } from './admin-types';
import type { SectionKey } from './admin-sections';

export type NavigateParams = Record<string, string | null | undefined>;

export interface AdminContextValue {
  me: PlatformProfile;
  /** O usuário interno tem esta permissão (com curingas)? */
  can: (permission: string) => boolean;
  section: SectionKey;
  /** Troca de seção registrando no histórico (o voltar do navegador funciona). */
  navigate: (section: SectionKey, params?: NavigateParams) => void;
  /** Atualiza parâmetros da seção atual (detalhe aberto, aba, filtros). */
  setParams: (params: NavigateParams, options?: { push?: boolean }) => void;
  companies: CompanyRow[];
  companiesLoading: boolean;
  companyId: string;
  company: CompanyRow | null;
  setCompanyId: (companyId: string) => void;
  openCompanySwitcher: () => void;
  openCommandPalette: () => void;
  inbox: InboxSummary | null;
  logout: () => Promise<void>;
}

export const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin() {
  const value = useContext(AdminContext);
  if (!value) throw new Error('useAdmin precisa estar dentro do Portal Admin Global.');
  return value;
}
