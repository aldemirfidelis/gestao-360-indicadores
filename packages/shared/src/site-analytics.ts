// Visitantes do site e da demonstração (Portal Admin Global): contrato entre o
// rastreador do site (web) e a coleta da API. Nunca carrega o que a pessoa digita.
import { isDemoRouteAllowed } from './product-scope';

export const SITE_EVENT_TYPES = [
  /** Página do site aberta. */
  'page_view',
  /** Seção da página inicial que apareceu na tela (label = id da seção). */
  'section_view',
  /** Marco de rolagem da página inicial (label = 25, 50, 75 ou 100). */
  'scroll',
  /** Botão "Acesse a Demonstração" (label = onde estava o botão). */
  'demo_click',
  /** Sessão da demonstração aberta. */
  'demo_start',
  /** A demonstração não abriu (label = mensagem mostrada). */
  'demo_error',
  /** Página aberta dentro da demonstração. */
  'demo_page',
  /** "Entrar no sistema" (label = onde). */
  'login_click',
  /** "Solicitar meu trial" (label = onde). */
  'trial_click',
  /** Botão do WhatsApp (label = qual botão). */
  'whatsapp_click',
  /** Formulário de contato enviado (label = tipo da solicitação). */
  'form_submit',
] as const;
export type SiteEventType = (typeof SITE_EVENT_TYPES)[number];

/** Seções da página inicial, de cima para baixo (ids no HTML): a ordem define "até onde chegou". */
export const HOME_SECTIONS = ['inicio', 'frentes', 'chamada-final', 'rodape'] as const;

const ID_SEGMENT = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|c[a-z0-9]{20,})$/;
const SAFE_SEGMENT = /^[a-z0-9][a-z0-9._-]*$/;

/**
 * Caminho guardado nas visitas: sem parâmetros e sem identificadores, para somar
 * "/indicators/<id>" de todo mundo em "/indicators/:id". Null para o que não é caminho.
 */
export function normalizeSitePath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const path = raw.split(/[?#]/)[0];
  if (!path.startsWith('/')) return null;
  const segments = path
    .split('/')
    .filter(Boolean)
    .slice(0, 6)
    .map((segment) => {
      const s = segment.toLowerCase();
      return s.length > 60 || ID_SEGMENT.test(s) || !SAFE_SEGMENT.test(s) ? ':id' : s;
    });
  return `/${segments.join('/')}`;
}

/** Conserva as campanhas e, durante o transporte, apenas a presença do clique. */
export function siteEntryPath(raw: string, includeClickSource = false): string {
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  try {
    const url = new URL(raw, 'https://site.invalid');
    if (url.origin !== 'https://site.invalid') return '/';
    const params = new URLSearchParams();
    // Envia os sinais de atribuição antes das campanhas, pois há limite no tamanho do lote.
    if (includeClickSource) {
      if (['gclid', 'gbraid', 'wbraid'].some((key) => url.searchParams.has(key))) params.set('gclid', '1');
      if (url.searchParams.has('fbclid')) params.set('fbclid', '1');
    }
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
      const value = url.searchParams.get(key)?.trim().slice(0, 120);
      if (value) params.set(key, value);
    }
    const query = params.toString();
    return (normalizeSitePath(url.pathname) ?? '/') + (query ? `?${query}` : '');
  } catch {
    return '/';
  }
}

export function siteReferrerOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

/** Área da demonstração ("/monthly-results/:id" → "monthly-results"); null fora das rotas da demo. */
export function demoAreaOf(raw: string | null | undefined): string | null {
  const path = normalizeSitePath(raw);
  if (!path || path === '/' || !isDemoRouteAllowed(path)) return null;
  return path.split('/')[1];
}
