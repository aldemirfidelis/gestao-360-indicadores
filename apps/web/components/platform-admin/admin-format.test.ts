import { describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/api-error';
import {
  apiErrorMessage,
  auditActionLabel,
  auditDiff,
  centsFromInput,
  deviceLabel,
  formatBytes,
  formatDateOnly,
  formatRelative,
  formatUptime,
  isValidCnpj,
  lifecycleLabel,
  maskCnpj,
  moneyInputFromCents,
  niceAxisMax,
  planLabel,
  ticketStatusTone,
} from './admin-format';

describe('rótulos do Portal Admin', () => {
  it('traduz situações e ações e humaniza códigos desconhecidos', () => {
    expect(lifecycleLabel('IMPLEMENTATION')).toBe('Em implantação');
    expect(auditActionLabel('COMPANY_SUSPEND')).toBe('Suspendeu empresa');
    expect(auditActionLabel('LOGIN')).toBe('Entrada');
    expect(auditActionLabel('NOVA_ACAO_QUALQUER')).toBe('Nova acao qualquer');
    expect(ticketStatusTone('Aberto')).toBe('yellow');
  });

  it('descreve o dispositivo pelo user-agent', () => {
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')).toBe('Chrome no Windows');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Safari no iPhone');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge no Windows');
    expect(deviceLabel(null)).toBe('Dispositivo não informado');
  });
});

describe('formatos', () => {
  it('converte valores em reais para centavos e de volta', () => {
    expect(centsFromInput('2.490,00')).toBe(249000);
    expect(centsFromInput('R$ 99,9')).toBe(9990);
    expect(centsFromInput('1299.5')).toBe(129950);
    expect(centsFromInput('')).toBe(0);
    expect(centsFromInput('12,345')).toBeNull();
    expect(centsFromInput('abc')).toBeNull();
    expect(moneyInputFromCents(249000)).toBe('2490,00');
  });

  it('formata bytes, tempo no ar e datas relativas', () => {
    expect(formatBytes(1536)).toBe('1,5 KB');
    expect(formatBytes(52_428_800)).toBe('50 MB');
    expect(formatUptime(3 * 86_400 + 4 * 3_600)).toBe('3 d 4 h');
    expect(formatUptime(125)).toBe('2 min');
    const now = new Date('2026-12-01T15:00:00-03:00');
    expect(formatRelative('2026-12-01T14:55:00-03:00', now)).toBe('há 5 min');
    expect(formatRelative('2026-11-30T09:10:00-03:00', now)).toBe('ontem às 09:10');
    expect(formatRelative('2026-11-25T09:10:00-03:00', now)).toBe('há 6 dias');
  });

  it('data sem hora não volta um dia no fuso de Brasília e planos ganham nome legível', () => {
    expect(formatDateOnly('2027-03-31T00:00:00.000Z')).toBe('31/03/2027');
    expect(planLabel('CORPORATIVO')).toBe('Corporativo');
    expect(planLabel('PROFISSIONAL', new Map([['PROFISSIONAL', 'Profissional Plus']]))).toBe('Profissional Plus');
    expect(planLabel(null)).toBe('Sem plano');
  });

  it('mascara e valida CNPJ', () => {
    expect(maskCnpj('11222333000181')).toBe('11.222.333/0001-81');
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11.222.333/0001-80')).toBe(false);
    expect(isValidCnpj('00.000.000/0000-00')).toBe(false);
  });

  it('escolhe um teto de eixo redondo com a marca do meio inteira', () => {
    expect(niceAxisMax(0)).toBe(4);
    expect(niceAxisMax(1)).toBe(2);
    expect(niceAxisMax(7)).toBe(8);
    expect(niceAxisMax(23)).toBe(30);
    expect(niceAxisMax(140)).toBe(150);
    for (const value of [3, 9, 11, 37, 99, 101, 999, 1234]) {
      const top = niceAxisMax(value);
      expect(top).toBeGreaterThanOrEqual(value);
      expect(Number.isInteger(top / 2)).toBe(true);
    }
  });
});

describe('auditoria', () => {
  it('lista só os campos que mudaram', () => {
    const diff = auditDiff(JSON.stringify({ name: 'A', status: 'ACTIVE', updatedAt: '1' }), JSON.stringify({ name: 'A', status: 'SUSPENDED', updatedAt: '2' }));
    expect(diff).toEqual([{ key: 'status', before: 'ACTIVE', after: 'SUSPENDED' }]);
    expect(auditDiff(null, '{"a":1}')).toBeNull();
    expect(auditDiff('texto', '{"a":1}')).toBeNull();
  });
});

describe('mensagens de erro da API', () => {
  it('usa a primeira regra de validação quando houver', () => {
    const error = new ApiError(400, 'Validação falhou', { message: 'Validação falhou', issues: [{ message: 'E-mail inválido.', path: ['email'] }] });
    expect(apiErrorMessage(error)).toBe('E-mail inválido.');
    expect(apiErrorMessage(new ApiError(409, 'Já existe empresa com este CNPJ.', { message: 'Já existe empresa com este CNPJ.' }))).toBe('Já existe empresa com este CNPJ.');
    expect(apiErrorMessage(new TypeError('Failed to fetch'))).toBe('Sem conexão com o servidor. Tente novamente.');
  });
});
