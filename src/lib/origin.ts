/** Compara el host HTTP real, no el hostname interno de Next (0.0.0.0/proxy). */
export function sameOrigin(req: Request): boolean {
  try {
    const origin = new URL(req.headers.get('origin') ?? '');
    const host = req.headers.get('host') ?? new URL(req.url).host;
    const site = req.headers.get('sec-fetch-site');
    return ['http:', 'https:'].includes(origin.protocol) && origin.host === host && (!site || site === 'same-origin');
  } catch { return false; }
}
