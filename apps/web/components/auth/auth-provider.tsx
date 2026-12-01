'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { isProductRouteActive } from '@g360/shared';
import { useRouter, usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, clearTokens, getAccessToken, getRefreshToken, setTokens } from '@/lib/api';
import {
  SUPER_ADMIN_ONLY_PERMISSION,
  canAccess,
  defaultLandingFor,
} from '@/components/shell/navigation';
import { authPublicRoutes } from '@/lib/public-site';
import { track } from '@/lib/site-analytics';


export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  companyId: string;
  homeCompanyId?: string;
  impersonating?: boolean;
  activeCompany?: { id: string; name: string } | null;
  avatarUrl?: string | null;
  jobTitle?: string | null;
  accessProfile?: { id: string; code: string; name: string } | null;
  permissions?: string[];
  isDemo?: boolean;
}

interface AuthCtx {
  user: AuthUser | null;
  loading: boolean;
  hasPermission: (permissions?: string | string[]) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  loginDemo: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
  /** Super Admin: troca a empresa ativa (null = volta à empresa de origem) e recarrega. */
  switchCompany: (companyId: string | null) => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

const PUBLIC_PATHS = [...authPublicRoutes, '/login', '/platform-admin', '/portal-seguranca'];
const PLATFORM_ACCESS_KEY = 'g360.platformAdmin.accessToken';

function currentSession() {
  // A demonstração tem apenas o token de acesso; as outras sessões podem renová-lo.
  return getRefreshToken() || getAccessToken();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const publicPath = PUBLIC_PATHS.some(route => pathname === route || pathname.startsWith(`${route}/`));

  const refreshUser = async (signal?: AbortSignal) => {
    const session = currentSession();
    const profile = await api<AuthUser & { sub?: string }>('/auth/me', { signal });
    if (signal?.aborted || !session || currentSession() !== session) return null;
    const normalized = { ...profile, id: profile.sub ?? profile.id, permissions: profile.permissions ?? [] };
    setUser((current) => {
      if (current && !sameAuthScope(current, normalized)) {
        queryClient.clear();
      }
      return normalized;
    });
    return normalized;
  };

  useEffect(() => {
    const session = currentSession();
    if (!session) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    refreshUser(controller.signal)
      .catch((error: unknown) => {
        if (controller.signal.aborted || session !== currentSession()) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          clearTokens();
          setUser(null);
        } else {
          setProfileUnavailable(true);
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loading && !profileUnavailable && !publicPath && !user) router.replace('/login');
  }, [loading, profileUnavailable, publicPath, user, router]);

  const login = async (email: string, password: string) => {
    // Host de origem: permite ao backend validar que o usuário pertence à empresa
    // do subdomínio/domínio acessado (multi-tenant por host).
    const host = typeof window !== 'undefined' ? window.location.host : undefined;
    const out = await api<{
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
    }>('/auth/login', { method: 'POST', json: { email, password, host } });
    setTokens(out.accessToken, out.refreshToken);
    setProfileUnavailable(false);
    queryClient.clear();
    const profile = out.user;
    setUser(profile);
    // Super Admin escolhe qual empresa administrar antes de entrar.
    if (profile?.role === 'SUPER_ADMIN') {
      router.replace('/selecionar-empresa');
      return;
    }
    // Login exclusivo do totem: vai direto para a tela de reconhecimento facial.
    if (profile?.accessProfile?.code === 'TOTEM' && isProductRouteActive('/totem')) {
      router.replace('/totem');
      return;
    }
    // Só consulta preferências do Meu Dia quando o perfil realmente possui o
    // módulo. Perfis de módulo único entram diretamente na primeira rota que
    // suas permissões permitem.
    let preferredLanding: string | null = null;
    if (canAccess(profile, ['myday:view'])) {
      try {
        const pref = await api<{ landingPage?: string }>('/my-day/preferences');
        if (pref?.landingPage && typeof pref.landingPage === 'string' && pref.landingPage.startsWith('/')) {
          preferredLanding = pref.landingPage;
        }
      } catch {
        /* usa a primeira rota acessível */
      }
    }
    if (currentSession() === out.refreshToken) router.replace(defaultLandingFor(profile, preferredLanding));
  };

  const loginDemo = async () => {
    let out: { accessToken: string; refreshToken: string; user: AuthUser };
    try {
      out = await api<{ accessToken: string; refreshToken: string; user: AuthUser }>('/auth/demo', { method: 'POST' });
    } catch (err) {
      track('demo_error', err instanceof Error ? err.message : 'Falha ao abrir a demonstração');
      throw err;
    }
    // Ainda na página pública: a visita registra a entrada antes de virar sessão da demo.
    track('demo_start');
    queryClient.clear();
    clearTokens(); // Não herdar o refresh token de uma sessão administrativa.
    setTokens(out.accessToken, out.refreshToken);
    setProfileUnavailable(false);
    setUser(out.user);
    router.replace('/meu-dia');
  };

  const switchCompany = async (companyId: string | null) => {
    await api('/platform/switch', { method: 'POST', json: { companyId } });
    queryClient.clear();
    // Reload duro: zera o cache do React Query e refaz todas as queries já no
    // escopo da nova empresa efetiva (recomputada no backend a cada requisição).
    if (typeof window !== 'undefined') window.location.assign('/meu-dia');
  };

  const logout = async () => {
    const session = currentSession();
    try {
      await api('/auth/logout', { method: 'POST', json: { refreshToken: getRefreshToken() } });
    } catch {
      /* no-op */
    }
    if (session !== currentSession()) return;
    clearTokens();
    queryClient.clear();
    setUser(null);
    router.replace('/login');
  };

  const hasPermission = (permissions?: string | string[]) => {
    if (!permissions || (Array.isArray(permissions) && permissions.length === 0)) return true;
    if (
      pathname.startsWith('/platform-admin') &&
      typeof window !== 'undefined' &&
      window.localStorage.getItem(PLATFORM_ACCESS_KEY)
    ) {
      return true;
    }
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    const required = Array.isArray(permissions) ? permissions : [permissions];
    if (required.includes(SUPER_ADMIN_ONLY_PERMISSION)) return false;
    const granted = new Set(user.permissions ?? []);
    return required.some((permission) => granted.has(permission) || granted.has(`${permission.split(':')[0]}:manage`));
  };

  if (profileUnavailable && !publicPath) {
    return (
      <main className="grid min-h-screen place-content-center gap-3 p-6 text-center">
        <p role="alert">Não foi possível carregar seu perfil.</p>
        <button type="button" className="underline" onClick={() => window.location.reload()}>Tentar novamente</button>
      </main>
    );
  }

  return <Ctx.Provider value={{ user, loading, hasPermission, login, loginDemo, logout, refreshUser, switchCompany }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth fora de AuthProvider');
  return ctx;
}

function sameAuthScope(a: AuthUser, b: AuthUser) {
  return (
    a.id === b.id &&
    a.companyId === b.companyId &&
    a.homeCompanyId === b.homeCompanyId &&
    a.role === b.role &&
    Boolean(a.impersonating) === Boolean(b.impersonating)
  );
}
