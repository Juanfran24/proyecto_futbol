import { ImageResponse } from 'next/og';
export const size = { width: 512, height: 512 };
export const contentType = 'image/png';
export default function Icon() {
  return new ImageResponse(<div style={{ width: '100%', height: '100%', background: '#173c2d', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><div style={{ width: 300, height: 300, borderRadius: '100%', background: '#e1f49a', color: '#173c2d', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 125, fontWeight: 800 }}>NP</div></div>, size);
}
