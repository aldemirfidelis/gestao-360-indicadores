import { UserRole, userCreateSchema } from '@g360/shared';
import { describe, expect, it } from 'vitest';
import { userUpdateSchema } from './user-input.schemas';

describe('Validação da edição de usuários', () => {
  it('preserva papel e situação quando a edição informa só o nome', () => {
    expect(userUpdateSchema.parse({ name: 'Pessoa Editada' })).toEqual({ name: 'Pessoa Editada' });
  });

  it('aceita mudanças explícitas de papel e situação', () => {
    expect(userUpdateSchema.parse({ role: UserRole.COMPANY_ADMIN, status: 'BLOCKED' }))
      .toEqual({ role: UserRole.COMPANY_ADMIN, status: 'BLOCKED' });
  });

  it('aplica os padrões no cadastro e aceita identificadores no formato já armazenado', () => {
    const companyId = '01234567-1234-0000-0000-0123456789ab';
    expect(userCreateSchema.parse({
      name: 'Pessoa Cadastrada', email: 'pessoa@example.test', password: 'senha-teste', companyId,
    })).toMatchObject({ companyId, role: UserRole.COLLABORATOR, status: 'ACTIVE' });
  });
});
