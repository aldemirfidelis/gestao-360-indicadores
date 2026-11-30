import { createSessionRefresher } from './session-refresh';
import { ApiError } from './api-error';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

const ACCESS_KEY = 'g360.platformAdmin.accessToken';
const REFRESH_KEY = 'g360.platformAdmin.refreshToken';
const COMPANY_CONTEXT_KEY = 'g360.platformAdmin.companyId';

export interface PlatformAdminApiOptions extends RequestInit {
  json?: unknown;
}

export function getPlatformAdminAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(ACCESS_KEY);
}

export function getPlatformAdminRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(REFRESH_KEY);
}

export function setPlatformAdminTokens(accessToken: string, refreshToken?: string) {
  if (typeof window === 'undefined') return;
  if (refreshToken && refreshToken !== getPlatformAdminRefreshToken()) {
    window.localStorage.removeItem(COMPANY_CONTEXT_KEY);
  }
  window.localStorage.setItem(ACCESS_KEY, accessToken);
  if (refreshToken) window.localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearPlatformAdminTokens() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
  window.localStorage.removeItem(COMPANY_CONTEXT_KEY);
}

export function normalizePlatformAdminPath(path: string): string {
  const withLeadingSlash = path.startsWith('/') ? path : `/${path}`;
  if (withLeadingSlash === '/platform-admin') return '';
  if (withLeadingSlash.startsWith('/platform-admin/')) {
    return withLeadingSlash.slice('/platform-admin'.length);
  }
  return withLeadingSlash;
}

export const refreshPlatformAccess = createSessionRefresher(
  `${API_URL}/platform-admin/auth/refresh`,
  getPlatformAdminAccessToken, getPlatformAdminRefreshToken, setPlatformAdminTokens,
);

export async function platformAdminApi<T>(path: string, opts: PlatformAdminApiOptions = {}): Promise<T> {
  const headers = new Headers(opts.headers);
  if (opts.json !== undefined) headers.set('content-type', 'application/json');
  const token = getPlatformAdminAccessToken();
  const session = getPlatformAdminRefreshToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (typeof window !== 'undefined') {
    const companyId = window.localStorage.getItem(COMPANY_CONTEXT_KEY);
    if (companyId) headers.set('x-platform-company-id', companyId);
  }

  const init: RequestInit = {
    ...opts,
    headers,
    body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.body,
  };
  const normalizedPath = normalizePlatformAdminPath(path);
  let res = await fetch(`${API_URL}/platform-admin${normalizedPath}`, init);

  const nextToken = res.status === 401 && normalizedPath !== '/auth/login'
    ? await refreshPlatformAccess(token, session) : null;
  if (nextToken && session === getPlatformAdminRefreshToken() &&
      headers.get('x-platform-company-id') === window.localStorage.getItem(COMPANY_CONTEXT_KEY)) {
    const retryHeaders = new Headers(headers);
    retryHeaders.set('authorization', `Bearer ${nextToken}`);
    res = await fetch(`${API_URL}/platform-admin${normalizedPath}`, { ...init, headers: retryHeaders });
  }

  const text = await res.text();
  const body = text ? safeJson(text) : null;
  if (!res.ok) {
    const message = body && typeof body === 'object' && 'message' in body ? String((body as { message: unknown }).message) : `Erro ${res.status}`;
    throw new ApiError(res.status, message, body);
  }
  return body as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
