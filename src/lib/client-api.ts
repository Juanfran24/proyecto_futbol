'use client';

import { useRef, useState } from 'react';
export type Args = Record<string, unknown>;

export async function request(action: string, mid: string | null, args: Args = {}, key?: string) {
  const res = await fetch('/api/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, mid, args, key }), cache: 'no-store' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? 'El servidor no confirmó el cambio');
  return data;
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
