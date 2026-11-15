'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';

const ConfirmationContext = createContext<((message: string) => Promise<boolean>) | null>(null);

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const resolve = useRef<((value: boolean) => void) | null>(null);
  const ask = useCallback((text: string) => new Promise<boolean>(done => {
    if (resolve.current) { done(false); return; }
    resolve.current = done; setMessage(text);
  }), []);
  const finish = useCallback((accepted: boolean) => {
    const done = resolve.current; resolve.current = null;
    dialog.current?.close(); setMessage(null); done?.(accepted);
  }, []);
  useEffect(() => { if (message && !dialog.current?.open) dialog.current?.showModal(); }, [message]);
  return <ConfirmationContext.Provider value={ask}>{children}<dialog ref={dialog} className="confirmation-sheet" aria-labelledby="confirmation-title" aria-describedby="confirmation-description" onCancel={e => { e.preventDefault(); finish(false); }} onClose={() => { if (resolve.current) finish(false); }}>
    <span className="sheet-handle" aria-hidden="true" /><Icon name="shield" className="sheet-icon" />
    <h2 id="confirmation-title">Confirma esta acción</h2><p id="confirmation-description">{message}</p>
    <div className="dialog-actions"><button type="button" className="secondary" onClick={() => finish(false)}>Volver</button><button type="button" onClick={() => finish(true)}>Confirmar<Icon name="arrow" /></button></div>
  </dialog></ConfirmationContext.Provider>;
}

export function useConfirm() {
  const ask = useContext(ConfirmationContext);
  if (!ask) throw new Error('Falta ConfirmationProvider');
  return ask;
}
