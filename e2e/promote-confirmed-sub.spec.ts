import pg from 'pg';
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

// No capturar credenciales ni enlaces personales en trazas automáticas.
test.use({ trace: 'off', screenshot: 'off' });

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('Correo', { exact: true }).fill('organizador@example.test');
  await page.getByLabel('Contraseña', { exact: true }).fill('FutbolDemo2026!');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tus partidos' })).toBeVisible();
}
async function closeWithVacancy(db: pg.Client, mid: string, firstStarter: string) {
  await db.query("update registrations set role='CANCELLED',sub_position=null where match_id=$1 and player_id=$2", [mid, firstStarter]);
  await db.query("update matches set status='CERRADO_CANDADO' where id=$1", [mid]);
  await db.query('select publish_roster($1)', [mid]);
}
const connect = async () => {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  return db;
};
type Attempt = { key: string; args: { registration_id: string; expected_version: number; scope: string } };
const storedKeys = (page: Page) => page.evaluate(() => {
  const slot = Object.keys(sessionStorage).find(key => key.startsWith('pending-promotion:'));
  return slot ? Object.keys(JSON.parse(sessionStorage.getItem(slot)!)).sort() : [];
});
const counts = async (db: pg.Client, mid: string) => (await db.query(`select
    (select count(*)::int from publications where match_id=$1) as versions,
    (select count(*)::int from audit where match_id=$1 and action='promote_confirmed_sub') as audits`, [mid])).rows[0];

test('ascenso oficial: confirma, refresca un conflicto y recupera un commit sin respuesta aunque la fila se mueva', async ({ page, fixtureMatch, testRoster }, info) => {
  const db = await connect();
  try {
    const [olga, pablo] = testRoster.players.slice(14, 16);
    await db.query('update registrations set preference=$3 where match_id=$1 and player_id=$2', [fixtureMatch, pablo.id, 'SUB_ONLY']);
    await closeWithVacancy(db, fixtureMatch, testRoster.players[0].id);

    await login(page);
    await page.goto(`/p/${fixtureMatch}`);
    const action = page.getByRole('button', { name: `Pasar a titular: ${olga.name}`, exact: true });
    const list = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lista de participantes' }) });
    const dialog = page.getByRole('dialog');
    const status = page.locator('.promotion-status');
    const assertRole = (group: string, person: string) =>
      expect(list.locator(`.roster-group--${group}`).getByText(person, { exact: true })).toBeVisible();
    await expect(action).toBeEnabled();
    await expect(list.getByText('Se inscribió solo como cambio; no puede pasar a titular.')).toBeVisible();
    await expect(page.getByRole('button', { name: `Pasar a titular: ${pablo.name}`, exact: true })).toHaveCount(0);
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await action.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const box = await action.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: info.outputPath(`ascenso-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await action.focus();
    await action.click();
    await expect(dialog.getByRole('button', { name: 'Volver' })).toBeFocused();
    await expect(dialog.getByText(/Pasar a Olga/)).toBeVisible();
    await page.screenshot({ path: info.outputPath('ascenso-confirmacion-movil.png') });
    await page.keyboard.press('Escape');
    await expect(action).toBeFocused();
    await expect(dialog).not.toBeVisible();

    const attempts: Attempt[] = [];
    let committedWithoutResponse = false;
    await page.route('**/api/rpc', async route => {
      const payload = route.request().postDataJSON();
      if (payload.action !== 'promote_confirmed_sub') return route.continue();
      attempts.push({ key: payload.key, args: payload.args });
      if (attempts.length !== 2) return route.continue();
      const response = await route.fetch({ maxRetries: 0 });
      committedWithoutResponse = response.ok() && (await response.json()).version === 3;
      await route.abort('connectionreset');
    });

    await action.click();
    // Un organizador publica otra versión mientras la primera elección sigue abierta.
    await db.query('select publish_roster($1)', [fixtureMatch]);
    await dialog.getByRole('button', { name: 'Confirmar' }).click();
    await expect(status).toContainText('La lista oficial cambió');
    await expect(status).not.toContainText('Lista actualizada');
    await expect(status).toBeFocused();
    await expect(action).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Reintentar confirmación' })).toHaveCount(0);
    expect(attempts).toHaveLength(1);

    await action.click();
    await dialog.getByRole('button', { name: 'Confirmar' }).click();
    await expect(status).toContainText('No se pudo verificar el ascenso de Olga');
    expect(committedWithoutResponse).toBe(true);
    // Ni el commit ni su respuesta perdida mueven una fila de forma optimista.
    await assertRole('sub', olga.name);
    expect(await storedKeys(page)).toEqual(['expected_version', 'key', 'registration_id']);
    await page.reload();
    await assertRole('starter', olga.name);
    await expect(action).toHaveCount(0);
    await page.getByRole('button', { name: 'Reintentar confirmación' }).click();
    await expect(status).toContainText('Ascenso de Olga a titular confirmado en la versión 3');
    await expect(status).toBeFocused();
    expect(attempts).toHaveLength(3);
    expect(attempts[0].args.expected_version).toBe(1);
    expect(attempts[0].key).not.toBe(attempts[1].key);
    expect(attempts[1].args.expected_version).toBe(2);
    expect(attempts[2]).toEqual(attempts[1]);
    expect(await storedKeys(page)).toEqual([]);
    expect(await counts(db, fixtureMatch)).toEqual({ versions: 3, audits: 1 });
    await assertRole('sub', pablo.name);
    await assertRole('wait', 'Raquel');
    await expect(list.getByText('No hay cupo de titular en la lista oficial.')).toBeVisible();

    await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
    const official = page.getByRole('textbox', { name: 'Listado oficial de cierre' });
    await expect(official).toHaveValue(/versión 3[\s\S]*Titular: Olga[\s\S]*Cambio C2: Pablo/);
    await expect(official).not.toHaveValue(/Cambio C1: Olga/);
    await expect(page.getByText(/· promote_confirmed_sub$/)).toHaveCount(1);
  } finally {
    await db.end();
  }
});

test('ascenso: recarga antes del commit y el timeout de escritura conservan la misma operación', async ({ page, fixtureMatch, testRoster }) => {
  const db = await connect();
  const attempts: Attempt[] = [];
  const hold = Promise.withResolvers<void>();
  try {
    await closeWithVacancy(db, fixtureMatch, testRoster.players[0].id);
    await login(page);
    await page.clock.install();
    await page.route('**/api/rpc', async route => {
      const payload = route.request().postDataJSON();
      if (payload.action !== 'promote_confirmed_sub') return route.continue();
      attempts.push({ key: payload.key, args: payload.args });
      if (attempts.length > 2) return route.continue();
      await hold.promise;
      await route.abort().catch(() => {});
    });
    await page.goto(`/p/${fixtureMatch}`);
    await page.getByRole('button', { name: 'Pasar a titular: Olga' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
    await expect.poll(() => attempts.length).toBe(1);
    expect(await counts(db, fixtureMatch)).toEqual({ versions: 1, audits: 0 });
    await page.reload();
    const retry = page.getByRole('button', { name: 'Reintentar confirmación' });
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect.poll(() => attempts.length).toBe(2);
    await expect(retry).toBeDisabled();
    await page.clock.fastForward(12001);
    await expect(retry).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Actualizar', exact: true })).toBeEnabled();
    expect(await counts(db, fixtureMatch)).toEqual({ versions: 1, audits: 0 });
    await retry.click();
    await expect(page.getByRole('status').filter({ hasText: 'Ascenso de Olga a titular confirmado en la versión 2' })).toBeVisible();
    expect(attempts).toHaveLength(3);
    expect(attempts[1]).toEqual(attempts[0]);
    expect(attempts[2]).toEqual(attempts[0]);
    expect(await storedKeys(page)).toEqual([]);
    expect(await counts(db, fixtureMatch)).toEqual({ versions: 2, audits: 1 });
  } finally {
    hold.resolve();
    await db.end();
  }
});

test.describe('recuperación sin registrar enlaces personales', () => {
  test('primer view agota su plazo: reintentar recupera enlaces absolutos y la convocatoria comparte un solo enlace', async ({ page, fixtureMatch }) => {
    const hold = Promise.withResolvers<void>();
    let views = 0;
    await login(page);
    await page.clock.install();
    await page.route('**/api/rpc', async route => {
      const action = route.request().postDataJSON().action;
      if (action === 'invite') return route.fulfill({ json: { invitation_id: randomUUID() } });
      if (action !== 'view' || ++views > 1) return route.continue();
      await hold.promise;
      await route.abort().catch(() => {});
    });
    try {
      await page.goto(`/p/${fixtureMatch}`);
      await expect.poll(() => views).toBe(1);
      await page.clock.fastForward(12001);
      await expect(page.getByRole('status').filter({ hasText: 'El servidor tardó demasiado en responder.' })).toBeVisible();
      await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
      await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
      for (const label of ['Convocatoria general', 'Convocatoria para completar cupos']) {
        const text = await page.getByRole('textbox', { name: label, exact: true }).inputValue();
        expect(text.match(/https?:\/\/[^\s]+/g)).toEqual([new URL(`/p/${fixtureMatch}`, page.url()).href]);
      }
      await page.getByRole('button', { name: 'Padrón', exact: true }).click();
      await page.getByRole('searchbox', { name: 'Buscar en el padrón' }).fill('Olga');
      await page.getByRole('button', { name: 'Crear invitación' }).click();
      // La respuesta es simulada; solo se comprueba un booleano, sin guardar el fragmento personal.
      const absolute = await page.locator('textarea[readonly]').evaluate((field: HTMLTextAreaElement) => {
        try {
          const url = new URL(field.value);
          return url.origin === location.origin && url.pathname === '/invite' && url.hash.startsWith('#token=') && url.hash.length === 71;
        } catch { return false; }
      });
      expect(absolute).toBe(true);
    } finally { hold.resolve(); }
  });

  test('pendiente de otra sesión: visitante, jugador y nuevo acceso no recuperan ni escriben la operación', async ({ page, fixtureMatch, testRoster }) => {
    const db = await connect();
    const headers = { origin: 'http://localhost:3000' };
    try {
      await closeWithVacancy(db, fixtureMatch, testRoster.players[0].id);
      await login(page);
      await page.goto(`/p/${fixtureMatch}`);
      const rpc = (action: string, args = {}, key?: string) =>
        page.request.post('/api/rpc', { headers, data: { action, mid: fixtureMatch, args, key } });
      const organizerView = await (await rpc('view')).json();
      const args = {
        registration_id: organizerView.registrations.find((r: { name: string }) => r.name === 'Olga').id,
        expected_version: 1,
        scope: organizerView.promotion_scope
      };
      const key = randomUUID();
      // Simula la operación guardada antes de enviar; permanece en esta misma pestaña.
      await page.evaluate(({ mid, scope, pending }) => sessionStorage.setItem(`pending-promotion:${mid}:${scope}`, JSON.stringify(pending)), {
        mid: fixtureMatch, scope: args.scope, pending: { key, registration_id: args.registration_id, expected_version: 1 }
      });
      await page.reload();
      const retry = page.getByRole('button', { name: 'Reintentar confirmación' });
      await expect(retry).toBeVisible();
      expect((await page.request.post('/api/auth', { headers, data: { logout: true } })).ok()).toBe(true);
      for (const identity of ['visitor', 'player']) {
        if (identity === 'player') expect((await rpc('redeem', { invitation: testRoster.invitation }, randomUUID())).ok()).toBe(true);
        await page.reload();
        await expect(page.getByRole('heading', { name: 'Tu inscripción' })).toBeVisible();
        await expect(retry).toHaveCount(0);
        const view = await (await rpc('view')).json();
        expect(view.organizer).toBe(false);
        expect(view.promotion).toBeUndefined();
        expect(view.promotion_scope).toBeUndefined();
        expect(Boolean(view.me)).toBe(identity === 'player');
        expect((await rpc('promote_confirmed_sub', args, key)).status()).toBe(403);
      }
      await login(page);
      await page.goto(`/p/${fixtureMatch}`);
      await expect(page.getByRole('button', { name: 'Pasar a titular: Olga' })).toBeEnabled();
      await expect(retry).toHaveCount(0);
      expect((await rpc('promote_confirmed_sub', args, key)).status()).toBe(403);
      expect(await counts(db, fixtureMatch)).toEqual({ versions: 1, audits: 0 });
    } finally { await db.end(); }
  });
});
