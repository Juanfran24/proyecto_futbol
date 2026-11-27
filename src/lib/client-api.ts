'use client';

import { useRef, useState } from 'react';
export type Args = Record<string, unknown>;
export class PromotionRejected extends Error {}
export class PromotionSessionChanged extends Error {}

export async function request(action: string, mid: string | null, args: Args = {}, key?: string) {
  const controller = ['view', 'search_players', 'promote_confirmed_sub', 'demote_confirmed_starter'].includes(action) ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), 12000) : undefined;
  try {
    const res = await fetch('/api/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, mid, args, key }), cache: 'no-store', signal: controller?.signal });
    const data = await res.json();
    if (res.status === 409 && data.code === 'promotion_rejected') throw new PromotionRejected(data.error);
    if (res.status === 403 && data.code === 'promotion_session_changed') throw new PromotionSessionChanged(data.error);
    if (!res.ok) throw new Error(data.error ?? 'El servidor no confirmó el cambio');
    return data;
  } catch (error) {
    if (controller?.signal.aborted) throw new Error('El servidor tardó demasiado en responder.');
    throw error;
  } finally { clearTimeout(timeout); }
}

export function useActions(mid: string | null, reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const keys = useRef(new Map<string, string>());
  const running = useRef(false);
  async function run(action: string, args: Args = {}) {
    if (running.current) return;
    running.current = true; setBusy(true); setNotice('');
    const signature = JSON.stringify([action, mid, args]);
    const key = keys.current.get(signature) ?? crypto.randomUUID();
    keys.current.set(signature, key);
    try {
      const result = await request(action, mid, args, key);
      await reload();
      keys.current.delete(signature);
      setNotice('Cambio confirmado.');
      return result;
    } catch (e) {
      setNotice(`No quedó confirmado en esta pantalla: ${e instanceof Error ? e.message : 'Sin conexión'}. Puedes reintentar de forma segura.`);
    } finally { running.current = false; setBusy(false); }
  }
  return { run, busy, notice, setNotice };
}
