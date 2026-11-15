import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname)) throw new Error('Estas pruebas solo se permiten en Supabase local');
const pool = new pg.Pool({ connectionString: url, max: 8 });
const org = '11111111-1111-4111-8111-111111111111';
const players = [], matches = [], keys = [];
async function rpc(action, args = {}, { authorized = true, key = randomUUID() } = {}) {
  keys.push(key);
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query(`set local role ${authorized ? 'authenticated' : 'anon'}`);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [authorized ? org : '']);
    const result = await db.query('select participation_rpc($1,$2::jsonb,$3) as result', [action,JSON.stringify(args),key]);
    await db.query('commit'); return result.rows[0].result;
  } catch (e) { await db.query('rollback'); throw e; } finally { db.release(); }
}
async function person(name, frequent = true) {
  const id = randomUUID(); players.push(id);
  await pool.query('insert into players(id,name,frequent) values($1,$2,$3)',[id,name,frequent]);
  return id;
}
async function game(title, reviewed = true, status = 'FINALIZADO') {
  const id = randomUUID(); matches.push(id);
  await pool.query("insert into matches(id,title,location,starts_at,locks_at,started_at,cost,status,game_reviewed,charges_fixed,created_by) values($1,$2,'Cancha de pruebas',clock_timestamp(),clock_timestamp()-interval '1 hour',clock_timestamp(),107,$3,$4,$4,$5)",[id,title,status,reviewed,org]);
  return id;
}
async function attendance(mid,pid,present) {
  await pool.query("insert into registrations(match_id,player_id,preference,role) values($1,$2,'ANY','STARTER')",[mid,pid]);
  await pool.query('insert into attendance(match_id,player_id,present,initial,reviewed) values($1,$2,$3,$3,true)',[mid,pid,present]);
}
async function removeGame(id) {
  for (const table of ['attendance','registrations','audit']) await pool.query(`delete from ${table} where match_id=$1`,[id]);
  await pool.query('delete from matches where id=$1',[id]);
}
const groupArgs = (p, frequent) => ({player_id:p.id,frequent,expected_revision:p.group_revision,expected_absences:p.consecutive_absences,expected_last_match_id:p.last_match_id});
try {
  const alice = await person('Frecuencia Alicia');
  const bruno = await person('Frecuencia Bruno');
  const carla = await person('Frecuencia Carla',false);
  const token = randomBytes(32).toString('hex');
  await pool.query("with i as(insert into invitations(player_id,token_hash) values($1,encode(extensions.digest($2,'sha256'),'hex')) returning id) insert into player_sessions(player_id,invitation_id,token_hash) select $1,id,encode(extensions.digest($2,'sha256'),'hex') from i",[alice,token]);
  const m0 = await game('Participación inicial');
  await attendance(m0,alice,true); await attendance(m0,bruno,true);
  await pool.query('insert into charges(match_id,player_id,amount) values($1,$2,107)',[m0,alice]);
  const m1 = await game('No se anotó'); await attendance(m1,bruno,true); await attendance(m1,carla,true);
  const m2 = await game('Baja avisada'); await attendance(m2,bruno,false);
  await pool.query("insert into registrations(match_id,player_id,preference,role) values($1,$2,'ANY','CANCELLED')",[m2,alice]);
  const diego = await person('Frecuencia Diego');
  const m3 = await game('Ausencia confirmada'); await attendance(m3,alice,false); await attendance(m3,bruno,true);
  await game('Registro sin revisar',false);
  await game('No finalizado',true,'EN_CANCHA_COBRO');

  let report = await rpc('participation');
  let a = report.players.find(p=>p.id===alice);
  const b = report.players.find(p=>p.id===bruno);
  const c = report.players.find(p=>p.id===carla);
  const d = report.players.find(p=>p.id===diego);
  assert.equal(a.total_matches,4); assert.equal(a.attended_matches,1); assert.equal(a.attendance_percentage,25);
  assert.equal(a.consecutive_absences,3); assert.equal(a.needs_review,true);
  assert.deepEqual(a.recent_matches.map(m=>m.reason),['ABSENT','CANCELLED','NO_SIGNUP','PRESENT']);
  assert.equal(b.attended_matches,3); assert.equal(b.attendance_percentage,75); assert.equal(b.consecutive_absences,0); assert.equal(b.needs_review,false);
  assert.ok(b.rank<a.rank);
  assert.equal(c.frequent,false); assert.equal(c.needs_review,false);
  assert.equal(d.total_matches,1); assert.equal(d.consecutive_absences,1); assert.equal(d.needs_review,false);
  console.log('✓ Frecuencia: ranking real, porcentaje, toda no asistencia cuenta; asistir corta la racha; se excluyen altas posteriores, partidos abiertos e incompletos.');

  const extra = await game('Dato nuevo antes de decidir');
  await assert.rejects(()=>rpc('set_frequency_group',groupArgs(a,false)),/participación cambió/i);
  await removeGame(extra);
  const returned = await game('Regresó antes de la decisión'); await attendance(returned,alice,true);
  assert.equal((await rpc('participation')).players.find(p=>p.id===alice).needs_review,false);
  await assert.rejects(()=>rpc('set_frequency_group',groupArgs(a,false)),/No hay 3/i);
  await removeGame(returned);
  console.log('✓ Las decisiones con datos desactualizados se rechazan; una nueva asistencia elimina el aviso sin cambiar de grupo.');

  const key = randomUUID(); const args = groupArgs(a,false);
  await Promise.all([rpc('set_frequency_group',args,{key}),rpc('set_frequency_group',args,{key})]);
  report = await rpc('participation'); a = report.players.find(p=>p.id===alice);
  assert.equal(a.frequent,false); assert.equal(a.frequent_since,null); assert.equal(a.group_revision,1); assert.equal(a.needs_review,false);
  assert.equal(a.attended_matches,1); assert.equal(a.total_matches,4);
  const changes = (await pool.query('select * from player_group_changes where player_id=$1',[alice])).rows;
  assert.equal(changes.length,1); assert.equal(changes[0].author,org); assert.equal(changes[0].absence_streak,3);
  assert.deepEqual(changes[0].evidence_match_ids,[m3,m2,m1]);
  assert.equal(Number((await pool.query('select sum(amount) as total from charges where player_id=$1',[alice])).rows[0].total),107);
  assert.equal(Number((await pool.query('select count(*) as total from payments where charge_id in(select id from charges where player_id=$1)',[alice])).rows[0].total),0);
  const publicSession = (await pool.query("select app_rpc('view',$1,'{}',$2,null) as result",[m0,token])).rows[0].result;
  assert.equal(publicSession.me,alice); assert.equal(publicSession.players,undefined); assert.equal(publicSession.charges,undefined);
  await assert.rejects(()=>rpc('set_frequency_group',args),/grupo cambió/i);
  console.log('✓ Descenso manual concurrente/idempotente: un cambio auditado con evidencia. Se conservan padrón raíz, sesión, historial y deuda.');

  await rpc('set_frequency_group',groupArgs(a,true));
  a = (await rpc('participation')).players.find(p=>p.id===alice);
  assert.equal(a.frequent,true); assert.equal(a.group_revision,2); assert.equal(a.consecutive_absences,0); assert.equal(a.needs_review,false);
  assert.equal(a.attended_matches,1); assert.equal(a.total_matches,4); assert.ok(a.frequent_since);
  await assert.rejects(()=>rpc('set_frequency_group',groupArgs(a,false)),/No hay 3/i);
  await assert.rejects(()=>rpc('participation',{}, {authorized:false}),/organizadores/i);
  await assert.rejects(()=>rpc('set_frequency_group',groupArgs(a,false),{authorized:false}),/organizadores/i);
  const denied = await pool.connect();
  try {
    for (const sql of ['select * from player_group_changes','select player_participation($1)','select participation_report()']) {
      await denied.query('begin'); await denied.query('set local role anon');
      await assert.rejects(()=>denied.query(sql,sql.includes('$1')?[alice]:[]),/permission denied/i);
      await denied.query('rollback');
    }
  } finally { denied.release(); }
  console.log('✓ Reingreso a frecuentes reinicia solo la racha; historial intacto. Reporte, cambios y helpers privados protegidos contra jugadores.');
} finally {
  await pool.query('delete from player_group_changes where player_id=any($1::uuid[])',[players]);
  await pool.query("delete from audit where detail->>'player_id'=any($1::text[])",[players]);
  await pool.query('delete from payments where charge_id in(select id from charges where match_id=any($1::uuid[]))',[matches]);
  for (const table of ['charges','attendance','substitutions','registrations','guest_requests','publications','audit']) await pool.query(`delete from ${table} where match_id=any($1::uuid[])`,[matches]);
  await pool.query('delete from matches where id=any($1::uuid[])',[matches]);
  await pool.query('delete from player_sessions where player_id=any($1::uuid[])',[players]);
  await pool.query('delete from invitations where player_id=any($1::uuid[])',[players]);
  await pool.query('delete from players where id=any($1::uuid[])',[players]);
  await pool.query('delete from idempotency where key=any($1::uuid[])',[keys]);
  await pool.end();
}
