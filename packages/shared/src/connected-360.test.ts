import { describe, expect, it } from 'vitest';
import {
  ENTITY_360,
  ENTITY_360_ORDER,
  ENTITY_360_TYPES,
  entity360Href,
  entity360Label,
  isEntity360Active,
  normalizeEntity360Type,
  orgNodeTypeLabel,
  status360,
} from './connected-360';

describe('Conexão 360 — vocabulário comum', () => {
  it('normaliza tipos canônicos, minúsculos e apelidos legados', () => {
    expect(normalizeEntity360Type('indicator')).toBe('INDICATOR');
    expect(normalizeEntity360Type('RISK_REGISTER')).toBe('RISK');
    expect(normalizeEntity360Type('SECTOR')).toBe('ORG_NODE');
    expect(normalizeEntity360Type('AREA')).toBe('ORG_NODE');
    expect(normalizeEntity360Type('okr')).toBe('OKR_OBJECTIVE');
    expect(normalizeEntity360Type('REQUISITO')).toBeNull();
    expect(normalizeEntity360Type('')).toBeNull();
  });

  it('cada tipo tem definição e aparece uma vez na ordem de exibição', () => {
    for (const type of ENTITY_360_TYPES) expect(ENTITY_360[type].label).toBeTruthy();
    expect(new Set(ENTITY_360_ORDER).size).toBe(ENTITY_360_TYPES.length);
  });

  it('respeita o escopo do produto: módulos suspensos não são ativos nem têm tela', () => {
    expect(isEntity360Active('INDICATOR')).toBe(true);
    expect(isEntity360Active('PROCESS')).toBe(true);
    expect(isEntity360Active('DOCUMENT')).toBe(true);
    expect(isEntity360Active('RISK')).toBe(false);
    expect(isEntity360Active('AUDIT')).toBe(false);
    expect(entity360Href('RISK', 'r1')).toBeNull();
  });

  it('monta o endereço da tela de cada registro', () => {
    expect(entity360Href('INDICATOR', 'i1')).toBe('/indicators/i1');
    expect(entity360Href('STRATEGIC_OBJECTIVE', 'o1', { mapId: 'm1' })).toBe('/strategy/m1?objective=o1');
    expect(entity360Href('STRATEGIC_OBJECTIVE', 'o1')).toBe('/strategy');
    expect(entity360Href('TREATMENT', 't1', { indicatorId: 'i9' })).toBe('/indicators/i9');
    expect(entity360Href('ORG_NODE', 'n1')).toBe('/org?node=n1');
    expect(entity360Href('MONTHLY_MEETING', 'mm')).toBe('/monthly-results/mm');
  });

  it('traduz status, usa o farol nos indicadores e marca atraso', () => {
    expect(status360('INDICATOR', 'ACTIVE', { light: 'RED' })).toEqual({ label: 'Fora da meta', tone: 'red', overdue: false });
    expect(status360('INDICATOR', 'INACTIVE', { light: 'GREEN' }).label).toBe('Inativo');
    expect(status360('DEVIATION', 'WAITING_ACTION')).toEqual({ label: 'Aguardando plano', tone: 'yellow', overdue: false });
    const now = new Date('2026-11-30T12:00:00Z');
    expect(status360('ACTION_PLAN', 'IN_PROGRESS', { dueDate: '2026-11-01', now })).toEqual({
      label: 'Em andamento · atrasado',
      tone: 'red',
      overdue: true,
    });
    expect(status360('ACTION_PLAN', 'DONE', { dueDate: '2026-11-01', now }).overdue).toBe(false);
    expect(status360('OKR_OBJECTIVE', 'AT_RISK').tone).toBe('yellow');
    expect(status360('PROCESS', 'ALGO_NOVO').label).toBe('Algo novo');
  });

  it('rotula tipos e unidades organizacionais na semântica atual', () => {
    expect(entity360Label('action_plan')).toBe('Plano de ação');
    expect(orgNodeTypeLabel('SECTOR')).toBe('Área');
    expect(orgNodeTypeLabel('AREA')).toBe('Setor');
    expect(orgNodeTypeLabel('UNIT')).toBe('Pilar');
    expect(orgNodeTypeLabel('DIRECTORATE')).toBe('Diretriz');
  });
});
