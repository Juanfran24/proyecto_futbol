import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Solo Supabase local');
const server = new pg.Client({ connectionString: url.href });
const database = `test_legacy_${randomUUID().replaceAll('-', '')}`;
const scratchUrl = new URL(url);
scratchUrl.pathname = `/${database}`;
const db = new pg.Client({ connectionString: scratchUrl.href });
const migrate = async file => db.query(await readFile(new URL(`../supabase/migrations/${file}.sql`, import.meta.url), 'utf8'));
const [org, guest, host, candidate, other] = Array.from({ length: 5 }, randomUUID);
const fixtures = [false, true].map(full => ({ mid: randomUUID(), starter: randomUUID(), incoming: randomUUID(), full }));

async function asOrganizer(sql, args, inspect) {
  await db.query('begin');
  try {
    await db.query('set local role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [org]);
    const { rows } = await db.query(sql, args);
    if (inspect) {
      await db.query('reset role');
      await inspect();
    }
    return rows[0].result;
  } finally {
    await db.query('rollback');
  }
}
const demote = ({ mid, starter, full, incoming }, inspect) => asOrganizer(
  'select demote_confirmed_starter($1,$2,1,$3,$4) as result', [mid, starter, randomUUID(), full ? incoming : null], inspect
);
const rosterEntry = async id => (await db.query('select role,preference from registrations where id=$1', [id])).rows[0];
const snapshot = async () => (await db.query(`select
  (select jsonb_agg(to_jsonb(m) order by id) from matches m) matches,
  (select jsonb_agg(to_jsonb(r) order by id) from registrations r) registrations,
  (select jsonb_agg(to_jsonb(g) order by id) from guest_requests g) guest_requests,
  (select jsonb_agg(to_jsonb(p) order by match_id,version) from publications p) publications,
  (select count(*)::int from audit) audits,
  (select count(*)::int from idempotency) requests`)).rows[0];

await server.connect();
let created = false;
try {
  // Base vacía aparte en el servidor local. No se desactiva ningún trigger.
  await server.query(`create database "${database}" template template0`);
  created = true;
  await db.connect();
  assert.equal((await db.query('select current_database() as name')).rows[0].name, database);
  await db.query(`create schema extensions; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`);
  await migrate('202611130001_phase1');
  await migrate('202611130002_unified_registration');

  await db.query('insert into auth.users values($1)', [org]);
  await db.query("insert into organizers values($1,'Organizador temporal')", [org]);
  await db.query("insert into players(id,name) values($1,'Acompañante antiguo'),($2,'Titular vigente'),($3,'Cambio elegible'),($4,'Cambio fijo')",
    [guest, host, candidate, other]);
  for (const { mid, starter, incoming, full } of fixtures) {
    await db.query(`insert into matches(id,title,location,starts_at,locks_at,cost,created_by,status)
      values($1,'Partido legado de prueba','Cancha temporal',now()+interval '2 hours',now()+interval '1 hour',100,$2,'CERRADO_CANDADO')`, [mid, org]);
    await db.query(`insert into guest_requests(match_id,name,preference,status,player_id,inviter_player_id)
      values($1,'Acompañante antiguo','ANY','APPROVED',$2,$3)`, [mid, guest, host]);
    await db.query(`insert into registrations(id,match_id,player_id,preference,role,sub_position)
      values($1,$2,$3,'ANY','STARTER',null),($4,$2,$5,'ANY','STARTER',null),($6,$2,$7,'ANY','SUB',1)`,
    [starter, mid, guest, randomUUID(), host, incoming, candidate]);
    if (full) await db.query("insert into registrations(match_id,player_id,preference,role,sub_position) values($1,$2,'SUB_ONLY','SUB',2)", [mid, other]);
    await db.query('select publish_roster($1)', [mid]);
  }
  await migrate('202611130003_companions_sub_only');
  await migrate('202611130004_participation_groups');
  await migrate('202611130005_promote_confirmed_sub');
  await migrate('202611130006_demote_confirmed_starter');

  // Control: reproducir el efecto de 006 con los triggers activos, siempre con rollback.
  for (const fixture of fixtures) {
    assert.deepEqual(await rosterEntry(fixture.starter), { role: 'STARTER', preference: 'ANY' });
    await demote(fixture, async () => {
      assert.deepEqual(await rosterEntry(fixture.starter), { role: 'SUB', preference: 'SUB_ONLY' });
    });
  }
  await migrate('202611130007_guard_legacy_companion_demotion');
  const before = await snapshot();
  for (const fixture of fixtures) {
    const { mid, starter, incoming, full } = fixture;
    const choices = await asOrganizer('select confirmed_starter_options($1,1) as result', [mid]);
    assert.equal(choices.blocked, null);
    assert.equal(choices.free_position, full ? null : 2);
    assert.deepEqual(choices.candidates, full ? [incoming] : []);
    assert.deepEqual(Object.keys(choices.starter_blocks), [starter]);
    assert.match(choices.starter_blocks[starter], /aprobación antigua como acompañante/);
    await assert.rejects(() => demote(fixture), { code: 'P0001', message: choices.starter_blocks[starter] });
    assert.deepEqual(await snapshot(), before);
  }
  console.log('✓ Caso legado 002→003 aislado: 006 normalizaba ANY; 007 rechaza descenso e intercambio sin cambiar lista, historial, auditoría ni clave.');
} finally {
  try {
    try { await db.end(); }
    finally { if (created) await server.query(`drop database "${database}"`); }
  } finally { await server.end(); }
}
