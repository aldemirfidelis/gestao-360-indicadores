import { describe, expect, it } from 'vitest';
import { StructuralHardeningPipe } from './structural-hardening.pipe';

describe('StructuralHardeningPipe', () => {
  const pipe = new StructuralHardeningPipe();
  const body = { type: 'body' as const };

  it('preserva uma carga normal com listas de valores e objetos', () => {
    const data = { lines: [{ id: 1, tags: ['gestão', 'qualidade'], note: null }] };
    expect(pipe.transform(data, body)).toBe(data);
  });

  it('conta os valores primitivos no mesmo limite das estruturas da carga', () => {
    const data = { lists: [Array(30_000).fill(null), Array(30_000).fill('')] };
    expect(() => pipe.transform(data, body)).toThrow('Payload rejeitado: estrutura grande demais.');
  });
});
