import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'Nuestro Partido', short_name: 'Partido', description: 'Tu fútbol semanal, organizado.', lang: 'es', start_url: '/', scope: '/', display: 'standalone', background_color: '#f4f5ef', theme_color: '#173c2d', icons: [{ src: '/icon', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/icon', sizes: '512x512', type: 'image/png', purpose: 'maskable' }, { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }] };
}
