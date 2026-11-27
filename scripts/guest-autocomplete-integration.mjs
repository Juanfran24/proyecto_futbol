import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
  throw new Error('Estas pruebas solo se permiten en Supabase local');
}
const pool = new pg.Pool({ connectionString: url });
const organizer = randomUUID();
const [p1, p2, p3] = [randomUUID(), randomUUID(), randomUUID()];
const players = [p1, p2, p3];
const [openMatch, finishedMatch] = [randomUUID(), randomUUID()];
const matches = [openMatch, finishedMatch];

async function asUser(uid, sql, params) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query(`set local role ${uid ? 'authenticated' : 'anon'}`);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid ?? '']);
    const { rows } = await db.query(sql, params);
    await db.query('commit');
    return rows[0].result;
  } catch (e) {
    await db.query('rollback');
    throw e;
  } finally { db.release(); }
}

try {
  await pool.query('insert into auth.users(id,email) values($1,$2)', [organizer, `${organizer}@autocomplete.test`]);
  await pool.query("insert into organizers values($1,'Organizador autocomplete')", [organizer]);
  await pool.query('insert into players(id,name,frequent) values($1,$2,true),($3,$4,false),($5,$6,true)', [
    p1, 'Julián Gómez', p2, 'María José', p3, 'Mateo Ruiz'
  ]);
  await pool.query(`insert into matches(id,title,location,starts_at,locks_at,cost,created_by,status)
    values($1,'Partido abierto autocomplete','Cancha 1',now()+interval '2 days',now()+interval '1 day',100,$3,'ABIERTO'),
          ($2,'Partido finalizado autocomplete','Cancha 1',now()-interval '2 days',now()-interval '3 days',100,$3,'FINALIZADO')`,
    [openMatch, finishedMatch, organizer]);

  // 1. Búsqueda acotada y sin tildes
  assert.deepEqual(await asUser(null, 'select search_players($1,$2) as result', [openMatch, 'J']), []);
  const hits = await asUser(null, 'select search_players($1,$2) as result', [openMatch, 'julian']);
  assert.equal(hits.length, 1);
  assert.deepEqual(Object.keys(hits[0]).sort(), ['id', 'name']);
  assert.equal(hits[0].id, p1);
  assert.equal(hits[0].name, 'Julián Gómez');

  // Partido finalizado no expone búsqueda
  assert.deepEqual(await asUser(null, 'select search_players($1,$2) as result', [finishedMatch, 'julian']), []);

  // Vista pública sigue sin exponer el padrón
  const publicView = await asUser(null, "select app_rpc('view',$1,'{}',null,null) as result", [openMatch]);
  assert.equal(publicView.players, undefined);

  // 2. Rechaza elegir la misma ficha para uno mismo y para el invitado
  await assert.rejects(
    () => asUser(null, 'select join_match($1,$2,null,$3) as result', [
      openMatch,
      JSON.stringify({ requested_player_id: p1, preference: 'ANY', bring_guest: true, guest_requested_player_id: p1 }),
      randomUUID()
    ]),
    /persona distinta/
  );

  // 3. Registro unificado reutilizando fichas sugeridas -> quedan PENDING
  const joinKey = randomUUID();
  const joined = await asUser(null, 'select join_match($1,$2,null,$3) as result', [
    openMatch,
    JSON.stringify({ requested_player_id: p1, preference: 'ANY', bring_guest: true, guest_requested_player_id: p2 }),
    joinKey
  ]);
  assert.equal(joined.self_status, 'PENDING');
  assert.ok(joined.request_id);
  assert.ok(joined.guest_request_id);

  const reqs = (await pool.query('select id,name,status,preference,requested_player_id from guest_requests where match_id=$1 order by created_at', [openMatch])).rows;
  assert.equal(reqs.length, 2);
  assert.equal(reqs[0].status, 'PENDING');
  assert.equal(reqs[0].requested_player_id, p1);
  assert.equal(reqs[1].status, 'PENDING');
  assert.equal(reqs[1].preference, 'SUB_ONLY');
  assert.equal(reqs[1].requested_player_id, p2);
  assert.equal((await pool.query('select count(*)::int as c from registrations where match_id=$1', [openMatch])).rows[0].c, 0);

  // 4. Organizador aprueba usando las fichas sugeridas sin duplicar jugadores
  await asUser(organizer, "select app_rpc('approve',$1,$2,null,$3) as result", [openMatch, JSON.stringify({ request_id: joined.request_id, player_id: p1 }), randomUUID()]);
  await asUser(organizer, "select app_rpc('approve',$1,$2,null,$3) as result", [openMatch, JSON.stringify({ request_id: joined.guest_request_id, player_id: p2 }), randomUUID()]);
  const regs = (await pool.query('select player_id,role,preference from registrations where match_id=$1 order by confirmed_at', [openMatch])).rows;
  assert.deepEqual(regs, [
    { player_id: p1, role: 'STARTER', preference: 'ANY' },
    { player_id: p2, role: 'SUB', preference: 'SUB_ONLY' }
  ]);
  console.log('guest-autocomplete-integration: OK');
} finally {
  await pool.query("delete from idempotency where key::text in(select detail->>'request_key' from audit where match_id=any($1::uuid[]))", [matches]);
  for (const table of ['registrations', 'guest_requests', 'publications', 'audit']) {
    await pool.query(`delete from ${table} where match_id=any($1::uuid[])`, [matches]);
  }
  await pool.query('delete from matches where id=any($1::uuid[])', [matches]);
  await pool.query('delete from players where id=any($1::uuid[])', [players]);
  await pool.query('delete from organizers where user_id=$1', [organizer]);
  await pool.query('delete from auth.users where id=$1', [organizer]);
  await pool.end();
}
