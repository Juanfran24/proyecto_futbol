import { ImageResponse } from 'next/og';
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';
export default function AppleIcon() {
  return new ImageResponse(<div style={{ width: '100%', height: '100%', background: '#173c2d', color: '#e1f49a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 74, fontWeight: 800 }}>NP</div>, size);
}
