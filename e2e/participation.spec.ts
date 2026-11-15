import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const candidate = randomUUID();
const regular = randomUUID();
const ownedMatches: string[] = [];
test.beforeAll(async () => {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  try {
    await db.query("insert into players(id,name) values($1,'Control Asistencia'),($2,'Control Constante')",[candidate,regular]);
    for (let i = 0; i < 3; i++) {
      const id = randomUUID(); ownedMatches.push(id);
      await db.query("insert into matches(id,title,location,starts_at,locks_at,started_at,cost,status,game_reviewed,charges_fixed,created_by) values($1,$2,'Pruebas de participación',clock_timestamp(),clock_timestamp()-interval '1 hour',clock_timestamp(),107,'FINALIZADO',true,true,'11111111-1111-4111-8111-111111111111')",[id,`Asistencia temporal ${i + 1}`]);
      await db.query("insert into registrations(match_id,player_id,preference,role) values($1,$2,'ANY','STARTER')",[id,regular]);
      await db.query('insert into attendance(match_id,player_id,present,initial,reviewed) values($1,$2,true,true,true)',[id,regular]);
      await db.query('insert into charges(match_id,player_id,amount) values($1,$2,107)',[id,regular]);
      if (i === 1) await db.query("insert into registrations(match_id,player_id,preference,role) values($1,$2,'ANY','CANCELLED')",[id,candidate]);
      if (i === 2) {
        await db.query("insert into registrations(match_id,player_id,preference,role) values($1,$2,'ANY','STARTER')",[id,candidate]);
        await db.query('insert into attendance(match_id,player_id,present,initial,reviewed) values($1,$2,false,false,true)',[id,candidate]);
      }
    }
  } finally { await db.end(); }
});
test.afterAll(async () => {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  try {
    await db.query("delete from idempotency where key::text in(select detail->>'request_key' from audit where detail->>'player_id'=any($1::text[]))",[[candidate,regular]]);
    await db.query('delete from player_group_changes where player_id=any($1::uuid[])',[[candidate,regular]]);
    await db.query("delete from audit where detail->>'player_id'=any($1::text[])",[[candidate,regular]]);
    await db.query('delete from payments where charge_id in(select id from charges where match_id=any($1::uuid[]))',[ownedMatches]);
    for (const table of ['charges','attendance','registrations','guest_requests','publications','audit']) await db.query(`delete from ${table} where match_id=any($1::uuid[])`,[ownedMatches]);
    await db.query('delete from matches where id=any($1::uuid[])',[ownedMatches]);
    await db.query('delete from players where id=any($1::uuid[])',[[candidate,regular]]);
  } finally { await db.end(); }
});

test('admin ve alerta, revisa evidencia y mueve de grupo sin eliminar historial', async ({ page }, info) => {
  await page.goto('/');
  await page.getByLabel('Correo', { exact: true }).fill('organizador@example.test');
  await page.getByLabel('Contraseña', { exact: true }).fill('FutbolDemo2026!');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  const link = page.getByRole('link', { name: /Participación y grupos/ });
  await expect(link).toContainText('faltas consecutivas');
  await link.click();
  await expect(page.getByRole('heading', { name: 'Participación y grupos', exact: true })).toBeVisible();
  await page.getByLabel('Buscar jugador en participación').fill('Control Asistencia');
  const person = page.getByTestId(`participation-player-${candidate}`);
  await expect(person.locator('.participation-metrics dd').nth(0)).toHaveText('0/3');
  await expect(person.locator('.participation-metrics dd').nth(2)).toHaveText('3');
  await person.getByText('Ver últimos partidos', { exact: true }).click();
  for (const reason of ['Ausente','Baja avisada','No se anotó']) await expect(person.getByText(reason, { exact: true })).toBeVisible();
  for (const width of [320,390,768,1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await person.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('participacion-alerta-movil.png') });
  const move = person.getByRole('button', { name: 'Mover Control Asistencia al grupo raíz', exact: true });
  await move.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Volver', exact: true }).click();
  await expect(move).toBeVisible();
  await move.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(person.getByText('Grupo raíz', { exact: true })).toBeVisible();
  await expect(person.getByRole('button', { name: 'Marcar Control Asistencia como frecuente', exact: true })).toBeVisible();
  await expect(person.locator('.participation-metrics dd').nth(0)).toHaveText('0/3');
  await expect(page.getByText(/El grupo se actualizó en la app/)).toBeVisible();
  await person.getByRole('button', { name: 'Marcar Control Asistencia como frecuente', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(person.getByText('Frecuentes', { exact: true })).toBeVisible();
  await expect(person.locator('.participation-metrics dd').nth(2)).toHaveText('0');
  await expect(person.locator('.participation-metrics dd').nth(0)).toHaveText('0/3');
  await expect(person.getByRole('button', { name: 'Mover Control Asistencia al grupo raíz', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Historial de cambios de grupo' })).toBeVisible();
});

test('jugador sin sesión de organizador no consulta frecuencia ni acciones de grupo', async ({ page, request }) => {
  await page.goto('/admin/participacion');
  await expect(page.getByRole('alert').filter({ hasText: 'Solo organizadores' })).toBeVisible();
  await expect(page.getByText('Control Asistencia', { exact: true })).toHaveCount(0);
  const response = await request.post('/api/rpc', { headers: { Origin:'http://localhost:3000' }, data: { action:'participation', args:{} } });
  expect(response.status()).toBe(400);
  expect((await response.json()).error).toContain('Solo organizadores');
});
