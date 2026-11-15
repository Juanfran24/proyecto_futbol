import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { Pwa } from '@/components/pwa';
import { Icon } from '@/components/icons';
import { ConfirmationProvider } from '@/components/confirmation';
import './globals.css';

export const metadata: Metadata = {
  title: 'Nuestro Partido · Fútbol semanal',
  description: 'Convocatoria, minutos y efectivo para el partido semanal.',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Nuestro Partido' }
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#173c2d', viewportFit: 'cover' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es"><body><a className="skip-link" href="#main">Ir al contenido</a><header className="header"><Link href="/" className="brand" aria-label="Nuestro Partido, inicio"><span className="brand-mark"><Icon name="ball" /></span><span>Nuestro<span className="brand-word">Partido</span></span></Link><span className="header-tag">Nos vemos en la cancha.</span></header><Pwa /><ConfirmationProvider><main id="main">{children}</main></ConfirmationProvider><footer>Tu equipo. Tu partido. Las cuentas claras.<br />Hora de Bogotá · Solo efectivo</footer></body></html>;
}
