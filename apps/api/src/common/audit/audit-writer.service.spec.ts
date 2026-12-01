import { describe, expect, it, vi } from 'vitest';
import { AuditWriterService } from './audit-writer.service';

function writer(create: ReturnType<typeof vi.fn>) {
  return new AuditWriterService({ auditLog: { create } } as never);
}

describe('AuditWriterService', () => {
  it('grava o registro com o usuário da empresa', async () => {
    const create = vi.fn().mockResolvedValue({});
    await writer(create).record({ companyId: 'c1', sub: 'u1' }, { action: 'CREATE', module: 'Filiais', entity: 'Branch', entityId: 'b1', message: 'Filial Centro' });
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][0].data).toMatchObject({ companyId: 'c1', userId: 'u1', recordLabel: 'Filial Centro', payload: '{"message":"Filial Centro"}' });
  });

  it('autor do Portal Admin (sem conta na empresa) é gravado no payload em vez de perder o registro', async () => {
    const fkError = Object.assign(new Error('Foreign key constraint violated'), { code: 'P2003', meta: { modelName: 'AuditLog', constraint: 'AuditLog_userId_fkey' } });
    const create = vi.fn().mockRejectedValueOnce(fkError).mockResolvedValueOnce({});
    await writer(create).record(
      { companyId: 'c1', sub: 'admin-1', email: 'owner@g360.test', name: 'Owner' },
      { action: 'CREATE', module: 'Filiais', entity: 'Branch', entityId: 'b1', message: 'Filial Centro' },
    );
    expect(create).toHaveBeenCalledTimes(2);
    const retry = create.mock.calls[1][0].data;
    expect(retry.userId).toBeNull();
    expect(JSON.parse(retry.payload)).toEqual({ message: 'Filial Centro', actor: { id: 'admin-1', email: 'owner@g360.test', name: 'Owner', origin: 'Portal Admin Global' } });
  });

  it('identidade marcada do Portal Admin grava direto sem o vínculo de usuário', async () => {
    const create = vi.fn().mockResolvedValue({});
    await writer(create).record(
      { companyId: 'c1', sub: 'admin-1', email: 'owner@g360.test', name: 'Owner', platformAdmin: true },
      { action: 'UPDATE', module: 'Parâmetros', entity: 'ParameterItem', after: { value: 1 } },
    );
    expect(create).toHaveBeenCalledOnce();
    const data = create.mock.calls[0][0].data;
    expect(data.userId).toBeNull();
    expect(JSON.parse(data.payload)).toEqual({ value: null, actor: { id: 'admin-1', email: 'owner@g360.test', name: 'Owner', origin: 'Portal Admin Global' } });
  });

  it('outros erros não são repetidos e nunca quebram a operação', async () => {
    const create = vi.fn().mockRejectedValue(Object.assign(new Error('boom'), { code: 'P2002' }));
    await expect(writer(create).record({ companyId: 'c1', sub: 'u1' }, { action: 'UPDATE', module: 'X', entity: 'Y' })).resolves.toBeUndefined();
    expect(create).toHaveBeenCalledOnce();
  });
});
