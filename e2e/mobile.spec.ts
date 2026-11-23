import { test, expect } from './fixtures';
import pg from 'pg';

let createdMatch: string | undefined;
test.afterAll(async () => {
  if (!createdMatch) return;
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  try {
    await db.query("delete from idempotency where key::text in(select detail->>'request_key' from audit where match_id=$1)", [createdMatch]);
    await db.query('delete from payments where charge_id in(select id from charges where match_id=$1)', [createdMatch]);
    for (const t of ['charges', 'substitutions', 'attendance', 'registrations', 'guest_requests', 'publications', 'audit']) await db.query(`delete from ${t} where match_id=$1`, [createdMatch]);
    await db.query('delete from matches where id=$1', [createdMatch]);
  } finally { await db.end(); }
});

test('recorrido móvil: crear, convocar, jugar, repartir y cobrar deuda después de finalizar', async ({ page, testRoster }, info) => {
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/');
  await page.getByLabel('Correo', { exact: true }).fill('organizador@example.test');
  await page.getByLabel('Contraseña', { exact: true }).fill('FutbolDemo2026!');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tus partidos' })).toBeVisible();
  await page.getByRole('button', { name: 'Nuevo partido', exact: true }).click();
  const create = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Crear convocatoria', exact: true }) });
  await create.getByLabel('Nombre', { exact: true }).fill('Partido E2E móvil');
  await create.getByLabel('Cancha', { exact: true }).fill('Cancha ficticia');
  await create.getByLabel('Inicio (hora Bogotá)', { exact: true }).fill('2099-06-01T19:00');
  await create.getByLabel('Cierra la convocatoria (hora Bogotá)', { exact: true }).fill('2099-06-01T18:00');
  await create.getByLabel('Costo total COP').fill('1001');
  await create.getByRole('button', { name: 'Crear partido', exact: true }).click();
  await expect(page).toHaveURL(/\/p\/[a-f0-9-]+/);
  createdMatch = new URL(page.url()).pathname.split('/').pop();
  const roster = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Inscribir desde el padrón', exact: true }) });
  const list = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lista de participantes', exact: true }) });
  for (const name of ['Ana', 'Bruno']) {
    await roster.getByLabel('Jugador', { exact: true }).selectOption(testRoster.players.find(p => p.name === name)!.id);
    await roster.getByRole('button', { name: 'Confirmar por el jugador', exact: true }).click();
    await expect(list.getByText(name, { exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Cerrar convocatoria ahora', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByText('Lista oficial · v1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Juego', exact: true }).click();
  for (const name of ['Ana', 'Bruno']) {
    const row = page.locator('.attendance-row').filter({ has: page.getByText(name, { exact: true }) });
    await row.getByRole('button', { name: 'Asistió', exact: true }).click();
    await expect(row.getByRole('button', { name: 'Asistió', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // No hay actualización optimista: el check cambia solo al confirmar PostgreSQL.
    if (name === 'Ana') { await row.getByLabel('Arrancó en cancha').click(); await expect(row.getByLabel('Arrancó en cancha')).toBeChecked(); }
  }
  await page.getByRole('button', { name: 'Iniciar partido', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByText('En cancha · v1', { exact: true })).toBeVisible();
  await page.getByRole('heading', { name: 'Registro de cambios' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Registrar sustitución', exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('juego-movil.png') });
  await page.getByLabel('Sale', { exact: true }).selectOption({ label: 'Ana' });
  await page.getByLabel('Entra', { exact: true }).selectOption({ label: 'Bruno' });
  await page.getByLabel('Minuto', { exact: true }).fill('30');
  const eventKeys: string[] = [];
  await page.route('**/api/rpc', async route => {
    const body = route.request().postDataJSON();
    if (body.action === 'event') {
      eventKeys.push(body.key);
      if (eventKeys.length === 1) {
        // PostgreSQL confirma el evento, pero el celular pierde la respuesta.
        await route.fetch(); await route.abort('failed'); return;
      }
    }
    await route.continue();
  });
  await page.getByRole('button', { name: 'Registrar sustitución', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Puedes reintentar de forma segura');
  await page.getByRole('button', { name: 'Registrar sustitución', exact: true }).click();
  await expect(page.getByText('Sale Ana → entra Bruno', { exact: true })).toBeVisible();
  await expect(page.getByText('Sale Ana → entra Bruno', { exact: true })).toHaveCount(1);
  expect(eventKeys).toHaveLength(2); expect(eventKeys[0]).toBe(eventKeys[1]);
  await page.unroute('**/api/rpc');
  await page.getByRole('button', { name: 'Confirmar revisión del registro', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByRole('button', { name: '✓ Registro revisado (volver a confirmar)', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Efectivo', exact: true }).click();
  await page.getByRole('button', { name: 'Fijar cargos', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Checklist de pagos' })).toBeVisible();
  await page.getByRole('heading', { name: 'Checklist de pagos' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('cobro-movil.png') });
  await expect(page.getByRole('button', { name: 'Marcar pagado', exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Marcar pagado', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Marcar pagado', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Finalizar conservando saldos', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByText('Finalizado · v1', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Marcar pagado', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Marcar pagado', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Marcar pagado', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Revertir', exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Listado oficial de cierre' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Listado oficial de cierre', exact: true })).toHaveValue(/versión 1/);
});

test('jugador activa navegador sin cuenta, no ve cobros y recibe aviso offline', async ({ page, context, fixtureMatch, testRoster }) => {
  await page.goto(`/invite#token=${testRoster.invitation}`);
  await page.getByRole('button', { name: 'Activar en este navegador' }).click();
  await expect(page.getByText(/Acceso activado/)).toBeVisible();
  const cookie = (await context.cookies()).find(c => c.name === 'player_session');
  expect(cookie?.httpOnly).toBe(true); expect(cookie?.sameSite).toBe('Lax');
  await page.goto(`/p/${fixtureMatch}`);
  await expect(page.getByText('Ana · Titular', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Efectivo', exact: true })).toHaveCount(0);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await expect(page.getByRole('alert').filter({ hasText: 'Sin conexión' })).toBeVisible();
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('desactualizados');
  await page.reload();
  await expect(page.getByRole('heading', { name: /Estás sin conexión/ })).toBeVisible();
  await context.setOffline(false);
});

test('API rechaza escrituras de otro origen', async ({ request }) => {
  const res = await request.post('/api/rpc', { headers: { Origin: 'https://malicioso.example' }, data: { action: 'view', mid: '00000000-0000-0000-0000-000000000000' } });
  expect(res.status()).toBe(403);
});

test('PWA publica manifiesto instalable e icono PNG sin servicios externos', async ({ request }) => {
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBe(true);
  const data = await manifest.json(); expect(data.display).toBe('standalone');
  expect(data.icons.some((i: { type: string; sizes: string }) => i.type === 'image/png' && i.sizes === '512x512')).toBe(true);
  const icon = await request.get('/icon'); expect(icon.ok()).toBe(true); expect(icon.headers()['content-type']).toContain('image/png');
});
