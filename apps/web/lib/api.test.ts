import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, apiBlob, clearTokens, setTokens, getAccessToken } from './api';
import { platformAdminApi, setPlatformAdminTokens } from './platform-admin-api';

const response = (data: unknown, status = 200) => Response.json(data, { status });

describe('renovação de sessão do cliente HTTP', () => {
  const storage = new Map<string, string>();
  const fetchMock = vi.fn<typeof fetch>();
  const location = { pathname: '/meu-dia' };

  beforeEach(() => {
    storage.clear();
    fetchMock.mockReset();
    location.pathname = '/meu-dia';
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', {
      location,
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('download protegido também renova a sessão expirada e devolve o arquivo', async () => {
    setTokens('expired-access', 'session-refresh');
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/auth/refresh')) return response({ accessToken: 'renewed' });
      return new Headers(init?.headers).get('authorization') === 'Bearer renewed'
        ? new Response('a;b|1;2', { status: 200, headers: { 'content-type': 'text/csv' } })
        : response({}, 401);
    });
    const blob = await apiBlob('/reports/indicators.csv');
    await expect(blob.text()).resolves.toBe('a;b|1;2');
    await expect(apiBlob('/reports/indicators.csv')).resolves.toBeInstanceOf(Blob);
  });

  it('download protegido com erro informa a mensagem da API', async () => {
    setTokens('valid-access', 'session-refresh');
    fetchMock.mockResolvedValue(response({ message: 'Você não tem acesso a este registro.' }, 403));
    await expect(apiBlob('/vision360/export-xlsx?type=INDICATOR&id=x')).rejects.toMatchObject({ status: 403, message: 'Você não tem acesso a este registro.' });
  });

  it('compartilha uma renovação entre consultas concorrentes', async () => {
    setTokens('expired-access', 'session-refresh');
    let renewals = 0;
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/auth/refresh')) {
        renewals++;
        return response({ accessToken: 'renewed' });
      }
      return new Headers(init?.headers).get('authorization') === 'Bearer renewed'
        ? response({ ok: true }) : response({}, 401);
    });

    await expect(Promise.all([api('/indicators'), api('/projects')])).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(renewals).toBe(1);
  });

  it.each([false, true])('ignora renovação atrasada após trocar ou sair da sessão (nova sessão: %s)', async (replace) => {
    setTokens('original-access', 'original-session');
    let complete!: (value: Response) => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    fetchMock.mockResolvedValueOnce(response({}, 401)).mockImplementationOnce(() => {
      entered();
      return new Promise<Response>((resolve) => { complete = resolve; });
    });
    const assertion = expect(api('/actions', { method: 'POST', json: { title: 'Teste' } })).rejects.toMatchObject({ status: 401 });
    await started;
    clearTokens();
    if (replace) setTokens('new-access', 'new-session');
    complete(response({ accessToken: 'stale-access' }));
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getAccessToken()).toBe(replace ? 'new-access' : null);
  });

  it('não renova uma sessão anterior quando as credenciais informadas são recusadas', async () => {
    setTokens('old-access', 'old-session');
    fetchMock.mockResolvedValue(response({}, 401));
    await expect(api('/auth/login', { method: 'POST' })).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([api, platformAdminApi])('preserva a sessão se o serviço de renovação falhar', async (request) => {
    setTokens('expired-access', 'company-session');
    setPlatformAdminTokens('expired-access', 'admin-session');
    fetchMock.mockImplementation(async (url) => response({}, String(url).endsWith('/auth/refresh') ? 503 : 401));
    await expect(request('/users')).rejects.toMatchObject({ status: 503 });
    expect(storage.get('g360.refreshToken')).toBe('company-session');
    expect(storage.get('g360.platformAdmin.refreshToken')).toBe('admin-session');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('descarta a empresa do operador anterior ao iniciar outra sessão administrativa', () => {
    setPlatformAdminTokens('first-access', 'first-session');
    storage.set('g360.platformAdmin.companyId', 'first-company');
    setPlatformAdminTokens('renewed-access');
    expect(storage.get('g360.platformAdmin.companyId')).toBe('first-company');
    setPlatformAdminTokens('second-access', 'second-session');
    expect(storage.has('g360.platformAdmin.companyId')).toBe(false);
  });

  it('mantém a empresa original de uma requisição em renovação no Portal Global', async () => {
    location.pathname = '/platform-admin';
    setPlatformAdminTokens('expired-access', 'platform-session');
    storage.set('g360.platformAdmin.companyId', 'original-company');
    fetchMock.mockImplementation(async (url) => {
      if (String(url).endsWith('/auth/refresh')) {
        storage.set('g360.platformAdmin.companyId', 'another-company');
        return response({ accessToken: 'renewed' });
      }
      return response({}, 401);
    });
    await Promise.all([
      expect(platformAdminApi('/users')).rejects.toThrow('Erro 401'),
      expect(api('/orgnodes')).rejects.toMatchObject({ status: 401 }),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('mantém uma operação administrativa no Portal Global quando apenas a empresa está conectada', async () => {
    location.pathname = '/platform-admin';
    setTokens('company-access', 'company-session');
    fetchMock.mockResolvedValue(response({}, 401));
    await expect(api('/users', { method: 'POST', json: {} })).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/platform-admin\/users$/);
    expect(new Headers(options?.headers).has('authorization')).toBe(false);
  });
});
