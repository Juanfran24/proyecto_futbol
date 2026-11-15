import { describe, it, expect } from 'vitest';
import { bogota, splitCost, whatsapp } from '../src/lib/domain';
import type { MatchView } from '../src/lib/types';

describe('reparto y mensajes', () => {
  it('reparte de forma exacta y determinista independientemente del orden', () => {
    for (let n = 1; n <= 30; n++) for (const cost of [1, 1000, 180001, 2147483647]) {
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const result = splitCost(cost, ids);
      expect(result.reduce((s, c) => s + c.amount, 0)).toBe(cost);
      expect(splitCost(cost, ids.reverse())).toEqual(result);
      expect(Math.max(...result.map(c => c.amount)) - Math.min(...result.map(c => c.amount))).toBeLessThanOrEqual(1);
    }
  });
  it('maneja lista vacía sin cargos ficticios', () => expect(splitCost(180000, [])).toEqual([]));
  it('muestra las fechas en Bogotá, no en la zona del dispositivo', () => {
    expect(bogota('2026-11-13T23:00:00Z')).toMatch(/6:00|18:00/);
  });
  it('el candado incluye versión y advierte que espera no está confirmada', () => {
    const v = { match: { id: 'm', title: 'Partido', starts_at: '2026-11-13T23:00:00Z', locks_at: '2026-11-13T22:00:00Z', cost: 1000 }, registrations: [], publication: { version: 2, roster: [] } } as unknown as MatchView;
    const text = whatsapp(v, 'https://partido.example');
    expect(text.candado).toContain('versión 2'); expect(text.candado).toContain('NO está confirmada');
    expect(text.convocatoria).not.toContain('?grupo=');
  });
  it('genera dos convocatorias breves con el mismo y único enlace', () => {
    const v = { match: { id: 'partido', title: 'Fútbol del sábado', location: 'Cancha Central', starts_at: '2026-11-13T23:00:00Z', locks_at: '2026-11-13T22:00:00Z', cost: 180000, sub_limit: 4 }, registrations: [], publication: null } as unknown as MatchView;
    const text = whatsapp(v, 'https://partido.example');
    for (const message of [text.convocatoria, text.restantes]) {
      expect(message.split('\n')).toHaveLength(5);
      expect(message.match(/https?:\/\/\S+/g)).toEqual(['https://partido.example/p/partido']);
      expect(message).toContain('Hora:'); expect(message).toContain('Cancha: Cancha Central'); expect(message).toContain('Cierra la convocatoria:');
      expect(message).not.toMatch(/frecuentes|invitados|candado|COP|efectivo|60 minutos|titulares|cambios|180\.000/i);
    }
    expect(text.convocatoria).not.toBe(text.restantes);
  });
});
