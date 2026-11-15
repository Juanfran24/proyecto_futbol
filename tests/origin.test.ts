import { it, expect } from 'vitest';
import { sameOrigin } from '../src/lib/origin';
it('permite el host público detrás de un bind interno de Next', () => {
  expect(sameOrigin(new Request('http://0.0.0.0:3000/api/rpc', { headers: { origin: 'http://localhost:3000', host: 'localhost:3000', 'sec-fetch-site': 'same-origin' } }))).toBe(true);
});
it('rechaza orígenes ajenos, origen ausente y solicitudes cross-site', () => {
  const cases: Record<string, string>[] = [{ host: 'localhost:3000', origin: 'https://malicioso.example' }, { host: 'localhost:3000' }, { host: 'localhost:3000', origin: 'http://localhost:3000', 'sec-fetch-site': 'cross-site' }];
  for (const headers of cases) {
    expect(sameOrigin(new Request('http://localhost:3000/api/rpc', { headers }))).toBe(false);
  }
});
