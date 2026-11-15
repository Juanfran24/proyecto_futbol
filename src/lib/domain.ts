import type { MatchView } from './types';
export const money = (n: number) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n);
export const bogota = (s: string) => new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s));
export const roleName = (role: string, pos?: number | null) => ({ STARTER: 'Titular', SUB: `Cambio C${pos ?? ''}`, WAIT: 'En espera', CANCELLED: 'Baja sin penalización' })[role] ?? role;
export function splitCost(cost: number, ids: string[]) {
  const sorted = [...ids].sort();
  return sorted.map((id, i) => ({ id, amount: Math.floor(cost / sorted.length) + (i < cost % sorted.length ? 1 : 0) }));
}
export function whatsapp(view: MatchView, base: string) {
  const { match: m, registrations: rs, publication: p, charges = [] } = view;
  const name = (id: string) => rs.find(r => r.player_id === id)?.name ?? view.players?.find(p => p.id === id)?.name ?? id;
  const registration = `${base}/p/${m.id}`;
  const callDetails = `Hora: ${bogota(m.starts_at)}\nCancha: ${m.location}\nCierra la convocatoria: ${bogota(m.locks_at)}\n${registration}`;
  return {
    convocatoria: `${m.title}\n${callDetails}`,
    restantes: `${m.title} — cupos restantes\n${callDetails}`,
    candado: p ? `LISTADO OFICIAL · convocatoria cerrada · versión ${p.version}\n${m.title} · ${bogota(m.starts_at)}\n${p.roster.map(r => `${roleName(r.role, r.sub_position)}: ${r.name}`).join('\n')}\n\nLa lista de espera NO está confirmada. Reemplazos solo con aprobación del organizador.\nEn espera: ${rs.filter(r => r.role === 'WAIT').map(r => r.name).join(', ') || 'Nadie'}` : 'Todavía no hay listado oficial: cierra la convocatoria primero.',
    pendientes: `💵 Pendientes · ${m.title}\n${charges.filter(c => !c.payment_id).map(c => `${name(c.player_id)}: ${money(c.amount)}`).join('\n') || 'Sin pendientes registrados.'}\nRecaudado: ${money(charges.filter(c => c.payment_id).reduce((s, c) => s + c.amount, 0))}\nFaltante: ${money(charges.filter(c => !c.payment_id).reduce((s, c) => s + c.amount, 0))}\nSolo efectivo. Las deudas se conservan después de finalizar.`
  };
}
