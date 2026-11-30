import { ApiError } from './api-error';

/** A API devolve apenas um novo access token; o refresh identifica a sessão. */
export function createSessionRefresher(
  endpoint: string,
  getAccess: () => string | null,
  getRefresh: () => string | null,
  saveAccess: (access: string) => void,
) {
  let pending: { session: string; result: Promise<string | null> } | undefined;

  async function renew(session: string) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: session }),
    });
    if (response.status === 401 || response.status === 403 || getRefresh() !== session) return null;
    if (!response.ok) throw new ApiError(response.status, 'Não foi possível renovar a sessão.', null);
    const { accessToken } = await response.json();
    if (typeof accessToken !== 'string' || !accessToken) throw new Error('Resposta de renovação inválida.');
    if (getRefresh() !== session) return null;
    saveAccess(accessToken);
    return accessToken;
  }

  return async (access: string | null, session: string | null) => {
    if (!session || session !== getRefresh()) return null;
    const current = getAccess();
    if (current !== access) return current;
    if (pending?.session !== session) pending = { session, result: renew(session) };
    const request = pending;
    try {
      const next = await request.result;
      return getRefresh() === session ? next : null;
    } finally {
      if (pending === request) pending = undefined;
    }
  };
}
