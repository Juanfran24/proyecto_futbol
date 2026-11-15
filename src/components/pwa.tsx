'use client';
import { useEffect, useState } from 'react';
export function Pwa() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener('online', update); window.addEventListener('offline', update);
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return offline ? <div className="offline" role="alert">Sin conexión. Ningún cambio nuevo se considera confirmado. Reconecta y reintenta.</div> : null;
}
