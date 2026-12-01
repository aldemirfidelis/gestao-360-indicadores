import {
  getPlatformAdminAccessToken, getPlatformAdminRefreshToken, refreshPlatformAccess,
} from './platform-admin-api';
import { createSessionRefresher } from './session-refresh';
import { ApiError } from './api-error';
export { ApiError } from './api-error';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

export interface ApiOptions extends RequestInit {
  json?: unknown;
}

const TOKEN_KEY = 'g360.accessToken';
const REFRESH_KEY = 'g360.refreshToken';
const PLATFORM_COMPANY_CONTEXT_KEY = 'g360.platformAdmin.companyId';
const PLATFORM_BRIDGED_PREFIXES = ['/admin/', '/access/', '/integrations/external', '/orgnodes', '/prize/', '/users', '/lgpd'];

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(REFRESH_KEY);
}

export function setTokens(access: string, refresh?: string) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_KEY, access);
  if (refresh) window.localStorage.setItem(REFRESH_KEY, refresh);
}

export function clearTokens() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
}

const refreshAccess = createSessionRefresher(
  `${API_URL}/auth/refresh`, getAccessToken, getRefreshToken, setTokens,
);

function isPlatformAdminContext(path: string) {
  if (typeof window === 'undefined') return false;
  if (!/^\/platform-admin(?:\/|$)/.test(window.location.pathname)) return false;
  const pathname = path.split('?')[0];
  return PLATFORM_BRIDGED_PREFIXES.some((prefix) => {
    const root = prefix.replace(/\/$/, '');
    return pathname === root || pathname.startsWith(`${root}/`);
  });
}

/**
 * Download protegido com a mesma renovação de sessão do `api()`: planilhas e
 * arquivos não falham só porque o token de acesso expirou durante o uso.
 */
export async function apiBlob(path: string, opts: ApiOptions = {}): Promise<Blob> {
  const response = await request(path, opts);
  if (!response.ok) {
    const text = await response.text();
    const body: unknown = text ? safeJson(text) : null;
    const message = body && typeof body === 'object' && 'message' in body
      ? String((body as { message: unknown }).message)
      : 'Não foi possível baixar o arquivo.';
    throw new ApiError(response.status, message, body);
  }
  return response.blob();
}

/** Salva um download protegido com o nome informado. */
export async function downloadFile(path: string, fileName: string): Promise<void> {
  const blob = await apiBlob(path);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const res = await request(path, opts);
  const text = await res.text();
  const body: unknown = text ? safeJson(text) : null;

  if (!res.ok) {
    let message = `Erro ${res.status}`;
    if (body && typeof body === 'object' && 'message' in body) {
      message = String((body as { message: unknown }).message);
    }
    throw new ApiError(res.status, message, body);
  }
  return body as T;
}

/** Requisição autenticada com renovação de sessão (empresa ou Portal Admin). */
async function request(path: string, opts: ApiOptions = {}): Promise<Response> {
  const headers = new Headers(opts.headers);
  if (opts.json !== undefined) {
    headers.set('content-type', 'application/json');
  }
  const platformAdminContext = isPlatformAdminContext(path);
  const token = platformAdminContext ? getPlatformAdminAccessToken() : getAccessToken();
  const readSession = platformAdminContext ? getPlatformAdminRefreshToken : getRefreshToken;
  const session = readSession();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (platformAdminContext && typeof window !== 'undefined') {
    const companyId = window.localStorage.getItem(PLATFORM_COMPANY_CONTEXT_KEY);
    if (companyId) headers.set('x-platform-company-id', companyId);
  }

  const init: RequestInit = {
    ...opts,
    headers,
    body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.body,
  };

  const resolvedPath = platformAdminContext ? `/platform-admin${path}` : path;
  let res = await fetch(`${API_URL}${resolvedPath}`, init);

  const renew = platformAdminContext ? refreshPlatformAccess : refreshAccess;
  const nextToken = res.status === 401 && path !== '/auth/login' && path !== '/auth/demo'
    ? await renew(token, session) : null;
  if (nextToken && session === readSession() && (!platformAdminContext ||
      headers.get('x-platform-company-id') === window.localStorage.getItem(PLATFORM_COMPANY_CONTEXT_KEY))) {
    headers.set('authorization', `Bearer ${nextToken}`);
    res = await fetch(`${API_URL}${resolvedPath}`, { ...init, headers });
  }
  return res;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
