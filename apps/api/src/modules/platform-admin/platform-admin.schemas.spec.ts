import { describe, expect, it } from 'vitest';
import {
  changePasswordSchema,
  companyCreateSchema,
  companyUpdateSchema,
  planUpsertSchema,
  supportSessionSchema,
  teamMemberCreateSchema,
  ticketUpdateSchema,
} from './platform-admin.schemas';

describe('contratos de entrada do Portal Admin', () => {
  it('empresa: textos vazios viram null, e-mail é validado e chaves extras são descartadas', () => {
    const parsed = companyCreateSchema.parse({ name: ' Pacto Soluções ', tradeName: '', email: ' CONTATO@PACTO.COM.BR ', maxUsers: 40, hacker: true });
    expect(parsed).toMatchObject({ name: 'Pacto Soluções', tradeName: null, email: 'contato@pacto.com.br', maxUsers: 40 });
    expect(parsed).not.toHaveProperty('hacker');
    expect(companyCreateSchema.safeParse({ name: 'X' }).success).toBe(false);
    expect(companyCreateSchema.safeParse({ name: 'Empresa', email: 'sem-arroba' }).success).toBe(false);
    expect(companyUpdateSchema.safeParse({ status: 'ARCHIVED' }).success).toBe(false);
    expect(companyUpdateSchema.safeParse({ contractEndsAt: '31/02/2027' }).success).toBe(false);
    expect(companyUpdateSchema.parse({ contractEndsAt: '2027-02-28' }).contractEndsAt).toBe('2027-02-28');
  });

  it('plano: código normalizado e valores inteiros não negativos', () => {
    expect(planUpsertSchema.parse({ code: 'premium_2027', name: 'Premium', monthlyPriceCents: 129900 }).code).toBe('PREMIUM_2027');
    expect(planUpsertSchema.safeParse({ code: 'A B', name: 'Plano' }).success).toBe(false);
    expect(planUpsertSchema.safeParse({ code: 'PLANO', name: 'Plano', monthlyPriceCents: -1 }).success).toBe(false);
    expect(planUpsertSchema.safeParse({ code: 'PLANO', name: 'Plano', monthlyPriceCents: 10.5 }).success).toBe(false);
  });

  it('suporte exige justificativa e limita a duração', () => {
    const base = { companyId: '5b3e0e6e-9a1f-4c36-9df4-2f0bf3a7a111', reason: 'Diagnóstico', justification: 'Cliente relatou erro no painel' };
    expect(supportSessionSchema.safeParse({ ...base, minutes: 60 }).success).toBe(true);
    expect(supportSessionSchema.safeParse({ ...base, minutes: 600 }).success).toBe(false);
    expect(supportSessionSchema.safeParse({ ...base, justification: 'curta' }).success).toBe(false);
  });

  it('chamado precisa de alguma alteração e de valores conhecidos', () => {
    expect(ticketUpdateSchema.safeParse({}).success).toBe(false);
    expect(ticketUpdateSchema.safeParse({ status: 'Resolvido' }).success).toBe(true);
    expect(ticketUpdateSchema.safeParse({ priority: 'Urgentíssima' }).success).toBe(false);
  });

  it('senha nova com 10+ caracteres, letras e números', () => {
    expect(changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: 'curta1' }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: 'somenteletras' }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: 'Cerrado-2027' }).success).toBe(true);
  });

  it('convite de equipe exige papel e e-mail válido', () => {
    expect(teamMemberCreateSchema.safeParse({ name: 'Ana', email: 'ana@g360.test', roleCodes: [] }).success).toBe(false);
    expect(teamMemberCreateSchema.parse({ name: 'Ana', email: 'ANA@G360.TEST', roleCodes: ['TECHNICAL_SUPPORT'] }).email).toBe('ana@g360.test');
  });
});
