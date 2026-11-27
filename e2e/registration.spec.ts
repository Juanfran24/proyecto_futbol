import { test, expect } from './fixtures';
import pg from 'pg';

let matchId: string | undefined;
test.afterAll(async () => {
  if (!matchId) return;
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  try {
    await db.query("delete from idempotency where key::text in(select detail->>'request_key' from audit where match_id=$1)", [matchId]);
    for (const table of ['registrations', 'guest_requests', 'publications', 'audit']) await db.query(`delete from ${table} where match_id=$1`, [matchId]);
    await db.query('delete from matches where id=$1', [matchId]);
  } finally { await db.end(); }
});

test('cuatro cambios, dos mensajes con un enlace y registro propio con acompañante', async ({ page, browser, testRoster }, info) => {
  await page.goto('/');
  await page.getByLabel('Correo', { exact: true }).fill('organizador@example.test');
  await page.getByLabel('Contraseña', { exact: true }).fill('FutbolDemo2026!');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await page.getByRole('button', { name: 'Nuevo partido', exact: true }).click();
  const create = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Crear convocatoria', exact: true }) });
  await create.getByLabel('Nombre', { exact: true }).fill('Registro unificado de prueba');
  await create.getByLabel('Cancha', { exact: true }).fill('Cancha Central');
  await create.getByLabel('Inicio (hora Bogotá)', { exact: true }).fill('2099-06-01T19:00');
  await create.getByLabel('Cierra la convocatoria (hora Bogotá)', { exact: true }).fill('2099-06-01T18:00');
  await create.getByLabel('Cambios', { exact: true }).selectOption('4');
  await create.getByRole('button', { name: 'Crear partido', exact: true }).click();
  await expect(page).toHaveURL(/\/p\/[a-f0-9-]+/);
  matchId = new URL(page.url()).pathname.split('/').pop();
  const url = page.url();
  await expect(page.getByLabel('Cantidad de cambios')).toHaveValue('4');
  await expect(page.getByText('0/4', { exact: true })).toBeVisible();

  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await visitor.goto(url);
    await expect(visitor.getByRole('heading', { name: 'Tu inscripción', exact: true })).toBeVisible();
    await visitor.getByLabel('Tu nombre y apellido', { exact: true }).fill('Visitante Uno');
    await visitor.getByLabel('Voy a llevar un invitado', { exact: true }).check();
    await visitor.getByLabel('Nombre y apellido de tu invitado', { exact: true }).fill('Amigo Uno');
    await expect(visitor.getByLabel('Preferencia de tu invitado', { exact: true })).toHaveCount(0);
    await expect(visitor.getByText('Los invitados van exclusivamente de cambio.', { exact: true })).toBeVisible();
    await visitor.screenshot({ path: info.outputPath('registro-con-acompanante.png') });
    await visitor.getByRole('button', { name: 'Solicitar inscripción', exact: true }).click();
    await expect(visitor.getByText('Solicitud enviada, pendiente de aprobación', { exact: true })).toBeVisible();
    await expect(visitor.getByText('0/14', { exact: true })).toBeVisible();
    await expect(visitor.getByText('0/4', { exact: true })).toBeVisible();
    await expect(visitor.getByRole('button', { name: 'Solicitar inscripción', exact: true })).toHaveCount(0);
    await expect(visitor.getByRole('button', { name: 'Efectivo', exact: true })).toHaveCount(0);
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.getByRole('button', { name: 'Convocatoria', exact: true }).click();
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    const requests = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Solicitudes de inscripción', exact: true }) });
    await expect(requests.getByRole('button', { name: 'Aprobar', exact: true })).toHaveCount(2);
    await expect(requests.getByText('Viene con: Visitante Uno', { exact: true })).toBeVisible();
    for (const [name, existing] of [['Visitante Uno', 'Camilo'], ['Amigo Uno', 'Daniela']]) {
      const form = requests.locator('form').filter({ has: page.getByRole('heading', { name: new RegExp(`^${name}`) }) });
      await form.getByLabel('¿Ya existe? Reutiliza su ficha', { exact: true }).selectOption(testRoster.players.find(p => p.name === existing)!.id);
      await form.getByRole('button', { name: 'Aprobar', exact: true }).click();
      await expect(form).toHaveCount(0);
    }
    await expect(page.getByText('1/14', { exact: true })).toBeVisible();
    await expect(page.getByText('1/4', { exact: true })).toBeVisible();

    await page.getByLabel('Cantidad de cambios').selectOption('3');
    await page.getByRole('button', { name: 'Actualizar cambios', exact: true }).click();
    await expect(page.getByText('1/3', { exact: true })).toBeVisible();
    await page.getByLabel('Cantidad de cambios').selectOption('4');
    await page.getByRole('button', { name: 'Actualizar cambios', exact: true }).click();
    await expect(page.getByText('1/4', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
    for (const title of ['Convocatoria general', 'Convocatoria para completar cupos']) {
      const text = await page.getByRole('textbox', { name: title, exact: true }).inputValue();
      expect(text.split('\n')).toHaveLength(5);
      expect(text.match(/https?:\/\/\S+/g)).toEqual([url]);
      expect(text).toContain('Cierra la convocatoria:');
      expect(text).not.toMatch(/Frecuentes|Invitados|Candado|efectivo/);
    }
    await visitor.goto(`${url}?grupo=invitados`);
    await expect(visitor.getByRole('heading', { name: 'Tu inscripción', exact: true })).toBeVisible();
    await expect(visitor.getByLabel('Voy a llevar un invitado', { exact: true })).toBeVisible();

    // Autocomplete reutilizando fichas del padrón en ambos campos
    const selfInput = visitor.getByLabel('Tu nombre y apellido', { exact: true });
    await selfInput.fill('Juli');
    await visitor.getByRole('listbox', { name: 'Sugerencias para Tu nombre y apellido' }).getByRole('button', { name: /Julián/ }).click();
    await expect(visitor.getByText(/Ficha existente seleccionada/)).toBeVisible();

    await visitor.getByLabel('Voy a llevar un invitado', { exact: true }).check();
    const guestInput = visitor.getByLabel('Nombre y apellido de tu invitado', { exact: true });
    await guestInput.fill('Esteb');
    await visitor.getByRole('listbox', { name: 'Sugerencias para Nombre y apellido de tu invitado' }).getByRole('button', { name: /Esteban/ }).click();
    await visitor.screenshot({ path: info.outputPath('registro-autocomplete.png') });
    await visitor.getByRole('button', { name: 'Solicitar inscripción', exact: true }).click();
    await expect(visitor.getByText('Solicitud enviada, pendiente de aprobación', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Convocatoria', exact: true }).click();
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    const julianId = testRoster.players.find(p => p.name === 'Julián')!.id;
    const estebanId = testRoster.players.find(p => p.name === 'Esteban')!.id;
    for (const [name, expectedId] of [['Julián', julianId], ['Esteban', estebanId]]) {
      const form = requests.locator('form').filter({ has: page.getByRole('heading', { name: new RegExp(`^${name}`) }) });
      await expect(form.getByLabel('¿Ya existe? Reutiliza su ficha', { exact: true })).toHaveValue(expectedId);
      await form.getByRole('button', { name: 'Aprobar', exact: true }).click();
      await expect(form).toHaveCount(0);
    }
    await expect(page.getByText('2/14', { exact: true })).toBeVisible();
    await expect(page.getByText('2/4', { exact: true })).toBeVisible();
  } finally { await visitor.close(); }
});
