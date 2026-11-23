import pg from 'pg';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

test.use({ trace: 'off', screenshot: 'off' });

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('Correo', { exact: true }).fill('organizador@example.test');
  await page.getByLabel('Contraseña', { exact: true }).fill('FutbolDemo2026!');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tus partidos' })).toBeVisible();
}

async function withDatabase(check: (db: pg.Client) => Promise<void>) {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  try { await check(db); }
  finally { await db.end(); }
}
const publish = async (db: pg.Client, mid: string) => {
  await db.query("update matches set status='CERRADO_CANDADO' where id=$1", [mid]);
  await db.query('select publish_roster($1)', [mid]);
};
const move = (page: Page, name: string) => page.getByRole('button', { name: `Pasar a cambio: ${name}`, exact: true });
const status = (page: Page) => page.getByRole('group', { name: 'Estado del movimiento de la lista oficial' });
const dialog = (page: Page) => page.getByRole('dialog');
const confirm = (page: Page) => dialog(page).getByRole('button', { name: 'Confirmar', exact: true });
const group = (page: Page, role: string) => page.locator(`.roster-group--${role}`);
const official = (page: Page) => page.getByRole('textbox', { name: 'Listado oficial de cierre' });
const showWhatsApp = (page: Page) => page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
const storedKey = (page: Page) => page.evaluate(() => {
  const slot = Object.keys(sessionStorage).find(key => key.startsWith('pending-promotion:'));
  return slot ? JSON.parse(sessionStorage.getItem(slot)!).key as string : null;
});
const publications = async (db: pg.Client, id: string) => (await db.query('select version from publications where match_id=$1 order by version', [id])).rows.map(r => r.version);
const audits = async (db: pg.Client, id: string) => (await db.query(`select action,detail->>'request_key' as key
  from audit where match_id=$1 and action in ('demote_confirmed_starter','promote_confirmed_sub') order by (detail->>'version')::int`, [id])).rows;

test('paso a cambio usa el primer C libre sin llenar la vacante de titular ni mover la espera', async ({ page, fixtureMatch, testRoster }) => {
  await withDatabase(async db => {
    await login(page);
    await page.goto(`/p/${fixtureMatch}`);
    await expect(page.getByRole('heading', { name: 'Lista de participantes' })).toBeVisible();
    await expect(move(page, 'Ana')).toHaveCount(0);
    await db.query("update registrations set role='CANCELLED',sub_position=null where match_id=$1 and player_id=$2", [fixtureMatch, testRoster.players[14].id]);
    await publish(db, fixtureMatch);
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await move(page, 'Ana').click();
    await expect(dialog(page)).toContainText('Ana pasará a cambio C1. Nadie subirá a titular ni saldrá de la espera.');
    await expect(dialog(page).getByRole('button', { name: 'Volver', exact: true })).toBeFocused();
    await confirm(page).click();
    await expect(status(page)).toContainText('Paso a cambio de Ana confirmado en la versión 2');
    await expect(status(page)).toBeFocused();
    await expect(group(page, 'sub').getByText('Ana', { exact: true })).toBeVisible();
    await expect(group(page, 'sub').locator('.participant-row').filter({ hasText: 'Pablo' })).toContainText('Cambio C2');
    await expect(group(page, 'wait').getByText('Raquel', { exact: true })).toBeVisible();
    await showWhatsApp(page);
    await expect(official(page)).toHaveValue(/versión 2[\s\S]*Cambio C1: Ana[\s\S]*Cambio C2: Pablo/);
    await expect(official(page)).not.toHaveValue(/(?:Titular|Cambio C\d): Raquel|Titular: Ana/);
    await expect(official(page)).toHaveValue(/En espera: Raquel, Sergio/);
    expect(await publications(db, fixtureMatch)).toEqual([1, 2]);
    expect(await audits(db, fixtureMatch)).toHaveLength(1);
  });
});

test('cambios llenos: elección explícita, ambos nombres y C exacto al refrescar Lista y WhatsApp', async ({ page, fixtureMatch, testRoster }, info) => {
  await withDatabase(async db => {
    await db.query('update matches set sub_limit=3 where id=$1', [fixtureMatch]);
    await db.query("update registrations set role='SUB',sub_position=3 where match_id=$1 and player_id=$2", [fixtureMatch, testRoster.players[16].id]);
    await db.query("update registrations set preference='SUB_ONLY' where match_id=$1 and player_id=$2", [fixtureMatch, testRoster.players[15].id]);
    await publish(db, fixtureMatch);
    await login(page);
    await page.goto(`/p/${fixtureMatch}`);
    const action = move(page, 'Ana');
    const picker = page.getByRole('combobox', { name: '¿Quién pasa a titular en lugar de Ana?' });
    const review = page.getByRole('button', { name: 'Revisar intercambio' });
    await action.click();
    await expect(picker).toBeFocused();
    await expect(picker).toHaveValue('');
    await expect(review).toBeDisabled();
    await expect(picker.locator('option')).toHaveText(['Elige un cambio', 'C1 · Olga', 'C3 · Raquel']);
    await page.getByRole('button', { name: 'Cancelar elección' }).click();
    await expect(action).toBeFocused();
    await expect(picker).toHaveCount(0);
    await action.click();
    await picker.selectOption({ label: 'C3 · Raquel' });
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await action.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      for (const control of [action, picker, review]) {
        const box = await control.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.width).toBeGreaterThanOrEqual(44);
      }
      await picker.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`intercambio-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await review.click();
    await expect(dialog(page)).toContainText('Ana pasará a cambio C3 y Raquel pasará a titular.');
    await expect(dialog(page).getByRole('button', { name: 'Volver', exact: true })).toBeFocused();
    await page.screenshot({ path: info.outputPath('intercambio-confirmacion-390.png') });
    await page.keyboard.press('Escape');
    await expect(review).toBeFocused();
    expect(await publications(db, fixtureMatch)).toEqual([1]);
    await review.click();
    await confirm(page).click();
    await expect(status(page)).toContainText('Intercambio de Ana confirmado en la versión 2');
    await expect(status(page)).toBeFocused();
    const newSub = group(page, 'sub').locator('.participant-row').filter({ hasText: 'Ana' });
    await expect(newSub).toContainText('Cambio C3');
    await expect(group(page, 'starter').getByText('Raquel', { exact: true })).toBeVisible();
    await expect(group(page, 'wait').getByText('Sergio', { exact: true })).toBeVisible();
    await showWhatsApp(page);
    await expect(official(page)).toHaveValue(/versión 2[\s\S]*Titular: Raquel[\s\S]*Cambio C1: Olga[\s\S]*Cambio C2: Pablo[\s\S]*Cambio C3: Ana/);
    expect(await publications(db, fixtureMatch)).toEqual([1, 2]);
    expect(await audits(db, fixtureMatch)).toHaveLength(1);
  });
});

test('una respuesta vieja tras navegación interna no puede finalizar el segundo movimiento pendiente', async ({ page, fixtureMatch, testRoster }) => {
  await withDatabase(async db => {
    const firstCommitted = Promise.withResolvers<void>();
    const releaseOld = Promise.withResolvers<void>();
    const releaseSecond = Promise.withResolvers<void>();
    const oldDone = Promise.withResolvers<void>();
    const attempts: { action: string; key: string; args: Record<string, unknown> }[] = [];
    await db.query("update registrations set role='CANCELLED',sub_position=null where match_id=$1 and player_id=$2", [fixtureMatch, testRoster.players[14].id]);
    await publish(db, fixtureMatch);
    await login(page);
    await page.goto(`/p/${fixtureMatch}`);
    const documentMarker = await page.evaluate(() => performance.timeOrigin);
    let completionCount = 0;
    let releasedOld = false;
    let lateReads = 0;
    page.on('request', req => {
      if (releasedOld && req.url().endsWith('/api/rpc') && req.postDataJSON()?.action === 'view') lateReads++;
    });
    page.on('requestfinished', req => {
      if (req.url().endsWith('/api/rpc') && req.postDataJSON()?.action === 'demote_confirmed_starter' && ++completionCount === 2) oldDone.resolve();
    });
    await page.route('**/api/rpc', async route => {
      const { action, key, args } = route.request().postDataJSON();
      if (!['demote_confirmed_starter', 'promote_confirmed_sub'].includes(action)) return route.continue();
      attempts.push({ action, key, args });
      if (attempts.length === 1) {
        const response = await route.fetch();
        if (!response.ok()) throw new Error(`No se aplicó el primer movimiento: HTTP ${response.status()}`);
        firstCommitted.resolve();
        await releaseOld.promise;
        await route.fulfill({ response });
      } else if (attempts.length === 3) {
        await releaseSecond.promise;
        await route.abort().catch(() => {});
      } else await route.continue();
    });
    try {
      await move(page, 'Ana').click();
      await confirm(page).click();
      await firstCommitted.promise;
      await expect(group(page, 'starter').getByText('Ana', { exact: true })).toBeVisible(); // Sin optimismo.
      expect(await publications(db, fixtureMatch)).toEqual([1, 2]);
      await page.getByRole('link', { name: 'Nuestro Partido, inicio', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Tus partidos' })).toBeVisible();
      await page.locator(`a[href="/p/${fixtureMatch}"]`).click();
      await expect(group(page, 'sub').getByText('Ana', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentMarker);
      const retry = page.getByRole('button', { name: 'Reintentar confirmación' });
      await retry.click();
      await expect(status(page)).toContainText('Paso a cambio de Ana confirmado en la versión 2');
      expect(attempts[1]).toEqual(attempts[0]);

      await page.getByRole('button', { name: 'Pasar a titular: Pablo', exact: true }).click();
      await confirm(page).click();
      await expect.poll(() => attempts.length).toBe(3);
      expect(attempts[2].key).not.toBe(attempts[0].key);
      expect(await storedKey(page)).toBe(attempts[2].key);
      releasedOld = true;
      releaseOld.resolve();
      await oldDone.promise;
      // Dejar que el componente anterior procese la respuesta antes de recargar.
      await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      await expect(status(page)).toContainText('Guardando el cambio en la lista oficial');
      expect(await storedKey(page)).toBe(attempts[2].key);
      expect(lateReads).toBe(0);
      releasedOld = false;
      await page.reload();
      await expect(retry).toBeEnabled();
      expect(await storedKey(page)).toBe(attempts[2].key);
      releaseSecond.resolve();
      await retry.click();
      await expect(status(page)).toContainText('Ascenso de Pablo a titular confirmado en la versión 3');
      expect(attempts[3]).toEqual(attempts[2]);
      expect(await storedKey(page)).toBeNull();
      await expect(group(page, 'starter').getByText('Pablo', { exact: true })).toBeVisible();
      await showWhatsApp(page);
      await expect(official(page)).toHaveValue(/versión 3[\s\S]*Titular: Pablo[\s\S]*Cambio C1: Ana/);
      expect(await publications(db, fixtureMatch)).toEqual([1, 2, 3]);
      expect(await audits(db, fixtureMatch)).toEqual([attempts[0], attempts[2]].map(({ action, key }) => ({ action, key })));
    } finally {
      releaseOld.resolve();
      releaseSecond.resolve();
    }
  });
});

test('la Lista muestra el bloqueo por titular legado sin ofrecer el movimiento', async ({ page, fixtureMatch }) => {
  await withDatabase(async db => {
    await publish(db, fixtureMatch);
    await login(page);
    // La inconsistencia real se reproduce con SQL en una BD desechable, no en el backend de Playwright.
    const reason = 'No se puede pasar a cambio: este titular tiene una aprobación antigua como acompañante incompatible con su preferencia. No se modificó la inscripción.';
    await page.route('**/api/rpc', async route => {
      if (route.request().postDataJSON()?.action !== 'view') return route.continue();
      const response = await route.fetch();
      const view = await response.json();
      const ana = view.registrations.find((r: { name: string }) => r.name === 'Ana');
      view.demotion.starter_blocks[ana.id] = reason;
      await route.fulfill({ response, json: view });
    });
    await page.goto(`/p/${fixtureMatch}`);
    const row = group(page, 'starter').locator('.participant-row').filter({ hasText: 'Ana' });
    await expect(row.getByText(reason, { exact: true })).toBeVisible();
    await expect(move(page, 'Ana')).toHaveCount(0);
    await expect(move(page, 'Bruno')).toBeEnabled();
    expect(await publications(db, fixtureMatch)).toEqual([1]);
    expect(await audits(db, fixtureMatch)).toEqual([]);
  });
});

test('si el movimiento termina en Padrón, conserva el foco en su buscador', async ({ page, fixtureMatch, testRoster }) => {
  await withDatabase(async db => {
    const applied = Promise.withResolvers<boolean>();
    const release = Promise.withResolvers<void>();
    await db.query("update registrations set role='CANCELLED',sub_position=null where match_id=$1 and player_id=$2", [fixtureMatch, testRoster.players[14].id]);
    await publish(db, fixtureMatch);
    await login(page);
    await page.route('**/api/rpc', async route => {
      if (route.request().postDataJSON()?.action !== 'demote_confirmed_starter') return route.continue();
      const response = await route.fetch();
      applied.resolve(response.ok());
      await release.promise;
      await route.fulfill({ response });
    });
    try {
      await page.goto(`/p/${fixtureMatch}`);
      await move(page, 'Ana').click();
      await confirm(page).click();
      expect(await applied.promise).toBe(true);
      await page.getByRole('button', { name: 'Padrón', exact: true }).click();
      const search = page.getByRole('searchbox', { name: 'Buscar en el padrón' });
      await search.fill('Bru');
      await expect(search).toBeFocused();
      release.resolve();
      await expect(status(page)).toContainText('Paso a cambio de Ana confirmado en la versión 2');
      await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      await expect(search).toBeFocused();
      await page.keyboard.type('no');
      await expect(search).toHaveValue('Bruno');
      expect(await publications(db, fixtureMatch)).toEqual([1, 2]);
      expect(await audits(db, fixtureMatch)).toHaveLength(1);
    } finally { release.resolve(); }
  });
});
