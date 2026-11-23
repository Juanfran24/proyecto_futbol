import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) throw new Error('Solo Supabase local');
const pool = new pg.Pool({ connectionString: url });
const [mid, org, otherOrg, outsider] = Array.from({ length: 4 }, randomUUID);
const roles = ['STARTER', 'STARTER', 'STARTER', 'STARTER', 'SUB', 'SUB', 'WAIT', 'CANCELLED'];
const players = roles.map(() => randomUUID());
const ids = roles.map(() => randomUUID());

async function asUser(uid, sql, params) {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query(`set local role ${uid ? 'authenticated' : 'anon'}`);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid ?? '']);
    const { rows } = await db.query(sql, params);
    await db.query('commit');
    return rows[0]?.result;
  } catch (e) { await db.query('rollback'); throw e; }
  finally { db.release(); }
}
const demote = (id, version, exchange = null, key = randomUUID(), uid = org) => asUser(uid,
  'select demote_confirmed_starter($1,$2,$3,$4,$5) as result', [mid, id, version, key, exchange]);
const options = (version, uid = org) => asUser(uid, 'select confirmed_starter_options($1,$2) as result', [mid, version]);
const roster = async () => (await pool.query('select * from registrations where match_id=$1 order by confirmed_at,id', [mid])).rows;
const preserved = async () => (await pool.query(`select
  (select jsonb_agg(to_jsonb(a) order by player_id) from attendance a where match_id=$1) attendance,
  (select jsonb_agg(to_jsonb(c) order by id) from charges c where match_id=$1) charges,
  (select jsonb_agg(to_jsonb(p) order by p.id) from payments p join charges c on c.id=p.charge_id where c.match_id=$1) payments,
  (select jsonb_agg(to_jsonb(p) order by p.id) from players p join registrations r on r.player_id=p.id where r.match_id=$1) players`, [mid])).rows[0];
const publications = async () => (await pool.query('select * from publications where match_id=$1 order by version', [mid])).rows;
const audits = async () => (await pool.query("select actor,detail from audit where match_id=$1 and action='demote_confirmed_starter' order by (detail->>'version')::int", [mid])).rows;

try {
  for (const id of [org, otherOrg, outsider]) await pool.query('insert into auth.users(id,email) values($1,$2)', [id, `${id}@demotion.test`]);
  for (const id of [org, otherOrg]) await pool.query("insert into organizers values($1,'Organizador temporal')", [id]);
  await pool.query(`insert into matches(id,title,location,starts_at,locks_at,cost,created_by,starter_limit,sub_limit)
    values($1,'Prueba temporal de descenso','Cancha de pruebas',now()+interval '2 hours',now()+interval '1 hour',100,$2,4,4)`, [mid, org]);
  for (const [i, id] of players.entries()) {
    await pool.query('insert into players(id,name) values($1,$2)', [id, `Prueba ${'ABCDEFGH'[i]}`]);
    await pool.query(`insert into registrations(id,match_id,player_id,preference,role,sub_position,confirmed_at)
      values($1,$2,$3,$4,$5,$6,now()+$7*interval '1 minute')`,
    [ids[i], mid, id, i === 4 ? 'SUB_ONLY' : 'ANY', roles[i], i === 4 ? 1 : i === 5 ? 3 : null, i]);
  }
  await pool.query(`insert into guest_requests(match_id,name,preference,status,player_id,inviter_player_id)
    values($1,'Prueba F','SUB_ONLY','APPROVED',$2,$3)`, [mid, players[5], players[0]]);
  await pool.query(`insert into attendance(match_id,player_id,present,initial,reviewed)
    select $1,id,ord<3,ord=1,true from unnest($2::uuid[]) with ordinality as p(id,ord)`, [mid, players.slice(0, 6)]);
  const charge = (await pool.query('insert into charges(match_id,player_id,amount) values($1,$2,100) returning id', [mid, players[0]])).rows[0].id;
  await pool.query('insert into payments(charge_id,amount,author) values($1,100,$2)', [charge, org]);
  const before = await roster();
  const invariants = await preserved();

  await assert.rejects(() => options(0, null), /permission denied/);
  await assert.rejects(() => options(0, outsider), /Solo organizadores/);
  await assert.rejects(() => demote(ids[0], 0, null, randomUUID(), null), /permission denied/);
  await assert.rejects(() => demote(ids[0], 0, null, randomUUID(), outsider), /Solo organizadores/);
  await assert.rejects(() => asUser(org, 'select * from registrations where match_id=$1', [mid]), /permission denied/);
  await assert.rejects(() => demote(ids[0], 0), /Primero debe estar publicada/);
  assert.equal((await pool.query('select status from matches where id=$1', [mid])).rows[0].status, 'ABIERTO');
  await pool.query("update matches set status='CERRADO_CANDADO' where id=$1", [mid]);
  await assert.rejects(() => demote(ids[0], 0), /Primero debe estar publicada/);
  await pool.query('select publish_roster($1)', [mid]);
  const official = (await publications())[0];
  assert.deepEqual(await options(1), { blocked: null, free_position: 2, candidates: [], starter_blocks: {} });
  assert.match((await options(0)).blocked, /lista oficial cambió/);
  await assert.rejects(() => demote(ids[0], 0), /lista oficial cambió/);
  await assert.rejects(() => demote(ids[0], 1, ids[4]), /cupo de cambio libre/);
  for (const id of [...ids.slice(4), randomUUID()]) await assert.rejects(() => demote(id, 1), /no es un titular confirmado/);
  assert.deepEqual(await roster(), before);

  const racers = [org, otherOrg];
  const race = await Promise.allSettled(racers.map((uid, i) => demote(ids[i], 1, null, randomUUID(), uid)));
  const win = race.findIndex(x => x.status === 'fulfilled');
  assert.notEqual(win, -1);
  assert.equal(race[1-win].status, 'rejected');
  assert.match(race[1-win].reason.message, /lista oficial cambió/);
  assert.deepEqual(race[win].value, { registration_id: ids[win], exchange_registration_id: null, version: 2 });
  const movedOnce = before.map((r, i) => i === win ? { ...r, role: 'SUB', sub_position: 2 } : r);
  assert.deepEqual(await roster(), movedOnce);
  assert.deepEqual(await options(2), { blocked: null, free_position: 4, candidates: [], starter_blocks: {} });

  await demote(ids[2], 2);
  const full = movedOnce.map((r, i) => i === 2 ? { ...r, role: 'SUB', sub_position: 4 } : r);
  assert.deepEqual(await options(3), { blocked: null, free_position: null, candidates: [ids[win], ids[2]], starter_blocks: {} });
  await assert.rejects(() => demote(ids[3], 3), /Elige un cambio confirmado/);
  await assert.rejects(() => demote(ids[3], 3, ids[4]), /Se inscribió solo como cambio/);
  await assert.rejects(() => demote(ids[3], 3, ids[5]), /acompañantes/);
  for (const id of [ids[3], ids[6], ids[7], randomUUID()]) await assert.rejects(() => demote(ids[3], 3, id), /no es un cambio confirmado/);
  assert.deepEqual(await roster(), full);

  const key = randomUUID();
  const receipt = await demote(ids[3], 3, ids[2], key);
  assert.deepEqual(receipt, { registration_id: ids[3], exchange_registration_id: ids[2], version: 4 });
  const swapped = full.map((r, i) => i === 2 ? { ...r, role: 'STARTER', sub_position: null }
    : i === 3 ? { ...r, role: 'SUB', sub_position: 4 } : r);
  assert.deepEqual(await roster(), swapped);
  assert.deepEqual(await preserved(), invariants);
  const published = await publications();
  assert.deepEqual(published[0], official);
  assert.equal(published.length, 4);
  assert.deepEqual(published[3].roster.map(({ player_id, role, sub_position }) => ({ player_id, role, sub_position })),
    swapped.filter(r => ['STARTER','SUB'].includes(r.role)).sort((a,b) => a.role !== b.role ? a.role === 'STARTER' ? -1 : 1 : a.sub_position-b.sub_position)
      .map(({ player_id, role, sub_position }) => ({ player_id, role, sub_position })));
  const trail = await audits();
  assert.equal(trail.length, 3);
  assert.equal(trail[0].actor, `org:${racers[win]}`);
  assert.deepEqual(trail[2].detail, { request_key: key, registration_id: ids[3], player_id: players[3],
    exchange_registration_id: ids[2], exchange_player_id: players[2], sub_position: 4, from_version: 3, version: 4 });
  await assert.rejects(() => demote(ids[3], 3, ids[win], key), /Clave reutilizada/);
  await assert.rejects(() => demote(ids[3], 4, ids[2], key), /Clave reutilizada/);
  await assert.rejects(() => asUser(org, 'select promote_confirmed_sub($1,$2,$3,$4) as result', [mid, ids[3], 4, key]), /Clave reutilizada/);

  const mixedRace = await Promise.allSettled([
    demote(ids[2], 4, ids[3]),
    asUser(otherOrg, 'select promote_confirmed_sub($1,$2,$3,$4) as result', [mid, ids[3], 4, randomUUID()])
  ]);
  assert.equal(mixedRace.filter(x => x.status === 'fulfilled').length, 1);
  assert.match(mixedRace.find(x => x.status === 'rejected').reason.message, /lista oficial cambió/);
  const finalRoster = await roster();
  const finalTrail = await audits();
  await asUser(org, "select app_rpc('start',$1,'{}',null,$2) as result", [mid, randomUUID()]);
  await assert.rejects(() => demote(ids[1-win], 5), /ya inició/);
  assert.match((await options(5)).blocked, /ya inició/);
  assert.deepEqual(await demote(ids[3], 3, ids[2], key), receipt);
  assert.deepEqual(await audits(), finalTrail);
  assert.equal((await publications()).length, 5);
  assert.deepEqual(await roster(), finalRoster);
  assert.deepEqual(await preserved(), invariants);
  console.log('✓ Paso a cambio: primer C libre, intercambio exacto, permisos, versión, carreras y replay sin escrituras adicionales.');
} finally {
  try {
    await pool.query('delete from payments where charge_id in(select id from charges where match_id=$1)', [mid]);
    for (const table of ['charges', 'attendance', 'guest_requests', 'registrations', 'publications', 'audit', 'matches']) {
      await pool.query(`delete from ${table} where ${table === 'matches' ? 'id' : 'match_id'}=$1`, [mid]);
    }
    await pool.query('delete from idempotency where actor=any($1::text[])', [[`org:${org}`, `org:${otherOrg}`]]);
    await pool.query('delete from players where id=any($1::uuid[])', [players]);
    await pool.query('delete from organizers where user_id=any($1::uuid[])', [[org, otherOrg]]);
    await pool.query('delete from auth.users where id=any($1::uuid[])', [[org, otherOrg, outsider]]);
  } finally { await pool.end(); }
}
