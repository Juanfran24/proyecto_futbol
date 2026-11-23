import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) throw new Error('Estas pruebas solo se permiten en Supabase local');
const pool = new pg.Pool({ connectionString: url });
const [organizerA, organizerB, outsider] = Array.from({ length: 3 }, randomUUID);
const names = ['Titular Fijo', 'Cambio Alba', 'Cambio Bruno', 'Acompañante Carmen', 'Cambio Único', 'Espera Eva', 'Baja Fabio'];
const players = names.map(() => randomUUID());
const registrations = names.map(() => randomUUID());
const mid = randomUUID();
const keys = [randomUUID(), randomUUID()];
const roles = ['STARTER', 'SUB', 'SUB', 'SUB', 'SUB', 'WAIT', 'CANCELLED'];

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
const promote = (uid, id, version, key = randomUUID()) =>
  asUser(uid, 'select promote_confirmed_sub($1,$2,$3,$4) as result', [mid, id, version, key]);
const options = version => asUser(organizerA, 'select confirmed_sub_options($1,$2) as result', [mid, version]);
const roster = async () => (await pool.query('select to_jsonb(r) as r from registrations r where match_id=$1 order by confirmed_at,id', [mid])).rows.map(x => x.r);
const preserved = async () => (await pool.query(`select
  (select jsonb_agg(to_jsonb(a) order by player_id) from attendance a where match_id=$1) attendance,
  (select jsonb_agg(to_jsonb(c) order by id) from charges c where match_id=$1) charges,
  (select jsonb_agg(to_jsonb(p) order by p.id) from payments p join charges c on c.id=p.charge_id where c.match_id=$1) payments`, [mid])).rows[0];

try {
  for (const id of [organizerA, organizerB, outsider]) await pool.query('insert into auth.users(id,email) values($1,$2)', [id, `${id}@promotion.test`]);
  for (const id of [organizerA, organizerB]) await pool.query("insert into organizers values($1,'Organizador temporal')", [id]);
  await pool.query(`insert into matches(id,title,location,starts_at,locks_at,cost,created_by,starter_limit,sub_limit)
    values($1,'Prueba temporal de ascenso','Cancha de pruebas',now()+interval '1 hour',now()-interval '10 min',100,$2,2,4)`, [mid, organizerA]);
  for (const [i, id] of players.entries()) {
    await pool.query('insert into players(id,name) values($1,$2)', [id, names[i]]);
    await pool.query(`insert into registrations(id,match_id,player_id,preference,role,sub_position,confirmed_at)
      values($1,$2,$3,$4,$5,$6,now()+$7*interval '1 minute')`,
    [registrations[i], mid, id, i === 4 ? 'SUB_ONLY' : 'ANY', roles[i], roles[i] === 'SUB' ? i : null, i]);
  }
  await pool.query(`insert into guest_requests(match_id,name,preference,status,player_id,inviter_player_id)
    values($1,$2,'ANY','APPROVED',$3,$4)`, [mid, names[3], players[3], players[0]]);
  assert.equal((await roster())[3].preference, 'SUB_ONLY');
  await pool.query('insert into attendance values($1,$2,true,true,true),($1,$3,true,false,true),($1,$4,false,false,true)', [mid, ...players.slice(0, 3)]);
  const charge = (await pool.query('insert into charges(match_id,player_id,amount) values($1,$2,100) returning id', [mid, players[0]])).rows[0].id;
  await pool.query('insert into payments(charge_id,amount,author) values($1,100,$2)', [charge, organizerB]);
  const before = await roster();
  const beforePreserved = await preserved();

  await assert.rejects(() => promote(null, registrations[1], 0), /permission denied/);
  await assert.rejects(() => promote(outsider, registrations[1], 0), /Solo organizadores/);
  assert.match((await options(0)).blocked, /Primero debe estar publicada/);
  await assert.rejects(() => promote(organizerA, registrations[1], 0), /Primero debe estar publicada/);
  assert.equal((await pool.query('select status from matches where id=$1', [mid])).rows[0].status, 'ABIERTO');
  await pool.query("update matches set status='CERRADO_CANDADO' where id=$1", [mid]);
  await assert.rejects(() => promote(organizerA, registrations[1], 0), /Primero debe estar publicada/);
  await pool.query('select publish_roster($1)', [mid]);
  const officialBefore = await pool.query('select * from publications where match_id=$1', [mid]);
  const choices = await options(1);
  assert.equal(choices.blocked, null);
  assert.equal(choices.candidates[registrations[1]], null);
  assert.match(choices.candidates[registrations[3]], /acompañantes/);
  assert.match(choices.candidates[registrations[4]], /Se inscribió solo como cambio/);
  await assert.rejects(() => promote(organizerA, registrations[3], 1), /acompañantes/);
  await assert.rejects(() => promote(organizerB, registrations[4], 1), /Se inscribió solo como cambio/);
  for (const index of [0, 5, 6]) await assert.rejects(() => promote(organizerA, registrations[index], 1), /no es un cambio confirmado/);
  await assert.rejects(() => promote(organizerA, registrations[1], 0), /lista oficial cambió/);
  assert.deepEqual(await roster(), before);

  const organizers = [organizerA, organizerB];
  const race = await Promise.allSettled(organizers.map((uid, i) => promote(uid, registrations[i+1], 1, keys[i])));
  const win = race.findIndex(x => x.status === 'fulfilled');
  assert.notEqual(win, -1);
  assert.equal(race[1-win].status, 'rejected');
  assert.match(String(race[1-win].reason), /lista oficial cambió/);
  const winner = registrations[win+1];
  const other = registrations[2-win];
  assert.deepEqual(race[win].value, { registration_id: winner, version: 2 });
  assert.match((await options(2)).blocked, /No hay cupo de titular/);
  assert.match((await options(1)).blocked, /lista oficial cambió/);
  await assert.rejects(() => promote(organizers[1-win], other, 2), /No hay cupo de titular/);
  await assert.rejects(() => promote(organizers[win], other, 1, keys[win]), /Clave reutilizada/);
  await assert.rejects(() => promote(organizers[win], winner, 2, keys[win]), /Clave reutilizada/);

  const expected = before.map(r => r.id === winner ? { ...r, role: 'STARTER', sub_position: null } : r);
  assert.deepEqual(await roster(), expected);
  assert.deepEqual(await preserved(), beforePreserved);
  const published = (await pool.query('select * from publications where match_id=$1 order by version', [mid])).rows;
  assert.equal(published.length, 2);
  assert.deepEqual(published[0], officialBefore.rows[0]);
  assert.deepEqual(published[1].roster, expected.filter(r => ['STARTER','SUB'].includes(r.role))
    .sort((a,b) => a.role === b.role ? a.sub_position - b.sub_position : a.role === 'STARTER' ? -1 : 1)
    .map(r => ({ player_id: r.player_id, role: r.role, sub_position: r.sub_position, name: names[players.indexOf(r.player_id)] })));
  // Inicio real mediante la operación existente; el replay no revalida estado, versión ni rol.
  await asUser(organizerA, "select app_rpc('start',$1,'{}',null,$2) as result", [mid, randomUUID()]);
  await assert.rejects(() => promote(organizers[1-win], other, 2), /ya inició/);
  assert.deepEqual(await promote(organizers[win], winner, 1, keys[win]), race[win].value);
  const audits = (await pool.query("select actor,detail from audit where match_id=$1 and action='promote_confirmed_sub'", [mid])).rows;
  assert.equal(audits.length, 1);
  assert.equal(audits[0].actor, `org:${organizers[win]}`);
  assert.equal(audits[0].detail.request_key, keys[win]);
  assert.equal(audits[0].detail.registration_id, winner);
  assert.deepEqual(await roster(), expected);
  assert.deepEqual(await preserved(), beforePreserved);
  assert.equal((await pool.query('select version from matches where id=$1', [mid])).rows[0].version, 2);
  console.log('✓ Ascenso oficial: acceso, estado/versión, preferencias, última vacante concurrente, replay, publicación y preservación.');
} finally {
  try {
    await pool.query('delete from payments where charge_id in(select id from charges where match_id=$1)', [mid]);
    for (const table of ['charges', 'attendance', 'guest_requests', 'registrations', 'publications', 'audit', 'matches']) {
      await pool.query(`delete from ${table} where ${table === 'matches' ? 'id' : 'match_id'}=$1`, [mid]);
    }
    await pool.query('delete from idempotency where actor=any($1::text[])', [[`org:${organizerA}`, `org:${organizerB}`]]);
    await pool.query('delete from players where id=any($1::uuid[])', [players]);
    await pool.query('delete from organizers where user_id=any($1::uuid[])', [[organizerA, organizerB]]);
    await pool.query('delete from auth.users where id=any($1::uuid[])', [[organizerA, organizerB, outsider]]);
  } finally { await pool.end(); }
}
