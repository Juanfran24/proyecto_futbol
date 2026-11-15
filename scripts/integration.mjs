import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) throw new Error('Las pruebas solo se permiten en Supabase LOCAL, nunca en producción.');
const pool = new pg.Pool({ connectionString: url, max: 12 });
const orgId = '11111111-1111-4111-8111-111111111111';
const matches = [], players = [], keys = [];
async function rpc(action, mid, args = {}, { org = true, token = null, key = randomUUID() } = {}) {
  keys.push(key);
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${org ? 'authenticated' : 'anon'}`);
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [org ? orgId : '']);
    const specialized = { join: 'join_match', set_sub_limit: 'set_match_sub_limit' }[action];
    const { rows } = specialized
      ? await c.query(`select public.${specialized}($1,$2::jsonb,$3,$4) as result`, [mid, JSON.stringify(args), token, key])
      : await c.query('select public.app_rpc($1,$2,$3::jsonb,$4,$5) as result', [action, mid, JSON.stringify(args), token, key]);
    await c.query('commit');
    return rows[0].result;
  } catch (e) { await c.query('rollback'); throw e; }
  finally { c.release(); }
}
async function player(name) {
  const { rows } = await pool.query('insert into public.players(name) values($1) returning id', [name]);
  const id = rows[0].id; players.push(id);
  const invite = randomBytes(32).toString('hex'), token = randomBytes(32).toString('hex');
  await pool.query(`with i as (insert into public.invitations(player_id,token_hash) values($1,encode(extensions.digest($2,'sha256'),'hex')) returning id)
    insert into public.player_sessions(player_id,invitation_id,token_hash) select $1,id,encode(extensions.digest($3,'sha256'),'hex') from i`, [id, invite, token]);
  return { id, token, invite };
}
async function match(title, limit = 14, subLimit = 2) {
  const r = await rpc('create', null, { title, location: 'Prueba automatizada', starts_at: new Date(Date.now() + 172800000).toISOString(), locks_at: new Date(Date.now() + 86400000).toISOString(), cost: 180001, sub_limit: subLimit });
  matches.push(r.id); await pool.query('update matches set starter_limit=$1 where id=$2', [limit, r.id]); return r.id;
}
async function register(mid, p, preference = 'ANY') { return rpc('register', mid, { preference }, { org: false, token: p.token }); }
async function view(mid, org = true, token = null) { return rpc('view', mid, {}, { org, token }); }
async function rejects(fn, pattern) { await assert.rejects(fn, pattern); }
try {
  await pool.query('select 1 from public.organizers where user_id=$1', [orgId]);
  const [a, b, c, subA, subB] = await Promise.all(['Prueba Ana','Prueba Bruno','Prueba Camilo','Prueba Daniela','Prueba Esteban'].map(player));
  const mid = await match('Integración concurrencia', 1);
  await register(mid, subA, 'SUB_ONLY'); await register(mid, subB, 'SUB_ONLY');
  await Promise.all([register(mid, a), register(mid, b)]);
  let v = await view(mid);
  assert.equal(v.registrations.filter(r => r.role === 'STARTER').length, 1);
  assert.equal(v.registrations.filter(r => r.role === 'WAIT').length, 1);
  assert.deepEqual(v.registrations.filter(r => r.role === 'SUB').map(r => r.sub_position).sort(), [1, 2]);
  const winner = [a,b].find(p => v.registrations.some(r => r.player_id === p.id && r.role === 'STARTER'));
  const loser = winner.id === a.id ? b : a;
  console.log('✓ 1. Dos confirmaciones simultáneas: un último cupo, un jugador en espera; C1/C2 únicos.');

  const count = v.registrations.length;
  const guest = await rpc('guest', mid, { name: 'Invitado Individual', preference: 'ANY' }, { org: false });
  await rejects(() => rpc('guest', mid, { name: 'Juan +1', preference: 'ANY' }, { org: false }), /check constraint/i);
  v = await view(mid); assert.equal(v.registrations.length, count);
  await rpc('approve', mid, { request_id: guest.request_id, player_id: a.id });
  assert.equal((await view(mid)).registrations.filter(r => r.player_id === a.id).length, 1);
  console.log('✓ 2. Invitado pendiente no reserva, Juan +1 se rechaza y aprobación reutiliza ficha existente.');

  await register(mid, c);
  await rpc('cancel', mid, {}, { org: false, token: winner.token });
  assert.equal((await view(mid)).registrations.find(r => r.player_id === loser.id).role, 'STARTER');
  await pool.query("update matches set locks_at=now()-interval '1 minute' where id=$1", [mid]);
  await rejects(() => register(mid, winner), /candado/i);
  await rejects(() => rpc('cancel', mid, {}, { org: false, token: loser.token }), /candado/i);
  v = await view(mid, false, loser.token); assert.equal(v.match.status, 'CERRADO_CANDADO'); assert.equal(v.publication.version, 1);
  await rpc('attendance',mid,{player_id:loser.id,present:true,initial:true});
  await rejects(() => rpc('replace', mid, { out_player: loser.id, in_player: c.id }, { org: false, token: loser.token }), /organizadores/i);
  await rpc('replace', mid, { out_player: loser.id, in_player: c.id });
  v = await view(mid); assert.equal(v.publication.version, 2); assert.equal(v.registrations.find(r => r.player_id === c.id).role, 'STARTER');
  assert.ok(!v.attendance.some(a=>a.player_id===loser.id));
  assert.ok(v.audit.some(a => a.action === 'replace'));
  const late = await rpc('guest',mid,{name:'Reemplazo Individual',preference:'ANY'},{org:false});
  await rpc('approve',mid,{request_id:late.request_id,player_id:winner.id});
  assert.equal((await view(mid)).registrations.find(r=>r.player_id===winner.id).role,'WAIT');
  await rpc('cancel',mid,{player_id:c.id});
  assert.equal((await view(mid)).registrations.find(r=>r.player_id===winner.id).role,'WAIT');
  await rpc('fill',mid,{player_id:winner.id,role:'STARTER'});
  assert.equal((await view(mid)).publication.version,4);
  console.log('✓ 3. Baja promueve por orden, reloj del servidor aplica candado y reemplazo exclusivo de organizador publica v2 auditada.');

  const promoteMatch = await match('Integración prioridad de cambio', 1);
  for (const p of [a,b,c,subA]) await register(promoteMatch,p);
  await rpc('attendance',promoteMatch,{player_id:a.id,present:true,initial:true});
  await rpc('cancel',promoteMatch,{}, {org:false,token:a.token});
  const promoted = await view(promoteMatch);
  assert.equal(promoted.registrations.find(r=>r.player_id===b.id).role,'STARTER');
  assert.equal(promoted.registrations.find(r=>r.player_id===subA.id).role,'SUB');
  assert.ok(!promoted.attendance.some(att=>att.player_id===a.id));
  console.log('✓ Extra: el primer cambio elegible asciende a titular y espera cubre el cambio, sin alterar el orden.');

  const game = await match('Integración juego y cobro');
  for (const p of [a,b,c]) await register(game,p);
  await rpc('close',game);
  for (const p of [a,b,c]) await rpc('attendance',game,{player_id:p.id,present:p.id!==c.id,initial:p.id===a.id});
  await rpc('start',game);
  await rpc('event',game,{out_player:a.id,in_player:b.id,second:1800});
  await rpc('event',game,{out_player:b.id,in_player:a.id,second:3000});
  await rpc('event',game,{out_player:a.id,in_player:b.id,second:3300});
  v = await view(game); assert.equal(v.minutes.seconds[b.id],1500); assert.equal(v.minutes.seconds[c.id],undefined);
  await rejects(() => rpc('event',game,{out_player:a.id,in_player:b.id,second:3500}), /evento inválido/i);
  const e = v.events[0];
  await rpc('event',game,{event_id:e.id,out_player:a.id,in_player:b.id,second:1740});
  assert.equal((await view(game)).minutes.seconds[b.id],1560);
  await rpc('event',game,{event_id:e.id,out_player:a.id,in_player:b.id,second:1800});
  assert.equal((await view(game)).minutes.seconds[b.id],1500);
  console.log('✓ 4. Entra 30, sale 50, reingresa 55: 25 minutos; correcciones recalculan y eventos inválidos se revierten.');

  await rpc('review',game); await rpc('fix_charges',game);
  v = await view(game); assert.equal(v.charges.reduce((s,c)=>s+c.amount,0),180001); assert.equal(v.charges.length,2);
  assert.ok(!v.charges.some(ch=>ch.player_id===c.id));
  const charge = v.charges[0];
  await Promise.all([rpc('pay',game,{charge_id:charge.id}),rpc('pay',game,{charge_id:charge.id})]);
  assert.equal(Number((await pool.query('select count(*) from payments where charge_id=$1 and reversed_at is null',[charge.id])).rows[0].count),1);
  let paid = (await view(game)).charges.find(ch=>ch.id===charge.id);
  await rpc('reverse_payment',game,{payment_id:paid.payment_id});
  const reversed = (await pool.query('select * from payments where id=$1',[paid.payment_id])).rows[0];
  assert.equal(reversed.reversed_by,orgId); assert.ok(reversed.reversed_at);
  const key = randomUUID();
  await Promise.all([rpc('pay',game,{charge_id:charge.id},{key}),rpc('pay',game,{charge_id:charge.id},{key})]);
  assert.equal(Number((await pool.query('select count(*) from payments where charge_id=$1 and reversed_at is null',[charge.id])).rows[0].count),1);
  console.log('✓ 5. Reparto exacto, ausencias sin cargo, cobros simultáneos e idénticos con un único pago activo; reversión auditada.');

  const publicView = await view(game,false,a.token);
  for (const key of ['charges','players','audit','attendance','minutes','invitations','requests']) assert.equal(publicView[key],undefined);
  for (const action of ['pay','finalize','player','approve','attendance','reverse_payment']) await rejects(()=>rpc(action,game,{}, {org:false,token:a.token}),/organizadores/i);
  const conn = await pool.connect();
  try {
    await conn.query('begin'); await conn.query('set local role anon');
    await rejects(()=>conn.query('select * from public.charges'),/permission denied/i);
    await conn.query('rollback'); await conn.query('begin'); await conn.query('set local role anon');
    await rejects(()=>conn.query('select public.match_view($1,true,null)',[game]),/permission denied/i);
    await conn.query('rollback');
  } finally {conn.release();}
  await rpc('finalize',game);
  v = await view(game); assert.equal(v.match.status,'FINALIZADO'); assert.equal(v.charges.filter(c=>!c.payment_id).length,1);
  paid = v.charges.find(ch=>!ch.payment_id); await rpc('pay',game,{charge_id:paid.id});
  assert.equal((await view(game)).charges.filter(c=>!c.payment_id).length,0);
  await rpc('reverse_payment',game,{payment_id:(await view(game)).charges.find(ch=>ch.id===paid.id).payment_id});
  assert.equal((await view(game)).charges.filter(c=>!c.payment_id).length,1);
  console.log('✓ 6. Jugadores sin acceso a cobros/padrón ni operaciones de organizador; RLS y helpers protegidos; finalizar conserva deuda cobrable.');

  const capacityMatch = await match('Integración máximo en cancha');
  const seedPlayers = (await pool.query("select id from players where id::text like '22222222-2222-4222-8222-%' order by id limit 15")).rows;
  assert.equal(seedPlayers.length,15);
  for (const p of seedPlayers) await rpc('register',capacityMatch,{player_id:p.id,preference:'ANY'});
  for (const p of seedPlayers.slice(0,14)) await rpc('attendance',capacityMatch,{player_id:p.id,present:true,initial:true});
  await rejects(()=>rpc('attendance',capacityMatch,{player_id:seedPlayers[14].id,present:true,initial:true}),/máximo 14/i);
  assert.equal((await view(capacityMatch)).attendance.filter(a=>a.initial).length,14);
  console.log('✓ Extra: el jugador simultáneo número 15 se rechaza y su cambio se revierte por completo.');

  const fourth = await match('Integración cuarto cambio', 1, 4);
  const f = await player('Prueba Fernanda');
  await register(fourth,a);
  for (const p of [b,c,subA]) await register(fourth,p,'SUB_ONLY');
  await Promise.all([register(fourth,subB,'SUB_ONLY'),register(fourth,f,'SUB_ONLY')]);
  let fourView = await view(fourth);
  assert.deepEqual(fourView.registrations.filter(r=>r.role==='SUB').map(r=>r.sub_position).sort(),[1,2,3,4]);
  assert.equal(fourView.registrations.filter(r=>r.role==='WAIT').length,1);
  await rejects(()=>rpc('set_sub_limit',fourth,{sub_limit:3}),/reducir/i);
  await rejects(()=>rpc('set_sub_limit',fourth,{sub_limit:5}),/2, 3 o 4/i);
  await rejects(()=>rpc('set_sub_limit',fourth,{sub_limit:4},{org:false,token:a.token}),/organizadores/i);
  await rpc('close',fourth);
  fourView = await view(fourth);
  assert.ok(fourView.publication.roster.some(r=>r.sub_position===4));
  await rejects(()=>rpc('set_sub_limit',fourth,{sub_limit:4}),/cerró/i);
  const expanded = await match('Integración ampliar cupos',1);
  for (const p of [a,b,c,subA,subB,f]) await register(expanded,p);
  const expandKey = randomUUID();
  await Promise.all([rpc('set_sub_limit',expanded,{sub_limit:4},{key:expandKey}),rpc('set_sub_limit',expanded,{sub_limit:4},{key:expandKey})]);
  assert.equal((await view(expanded)).registrations.filter(r=>r.role==='SUB').length,4);
  console.log('✓ Nuevo: C1–C4 únicos, concurrencia por C4, ampliación idempotente con promoción y límites protegidos tras cierre.');

  const unified = await match('Integración inscripción unificada');
  const joinKey = randomUUID();
  // Intento manipulado: ni siquiera enviar ANY permite que el acompañante sea titular.
  const joinArgs = {preference:'ANY',bring_guest:true,guest_name:'Prueba Acompañante',guest_preference:'ANY'};
  await Promise.all([rpc('join',unified,joinArgs,{org:false,token:a.token,key:joinKey}),rpc('join',unified,joinArgs,{org:false,token:a.token,key:joinKey})]);
  let unifiedView = await view(unified);
  assert.equal(unifiedView.registrations.length,1); assert.equal(unifiedView.requests.length,1);
  assert.equal(unifiedView.requests[0].inviter_player_id,a.id);
  assert.equal(unifiedView.requests[0].status,'PENDING');
  assert.equal(unifiedView.requests[0].preference,'SUB_ONLY');
  await rejects(()=>rpc('join',unified,{preference:'ANY',bring_guest:true,guest_name:'Juan +1'},{org:false,token:b.token}),/check constraint/i);
  assert.ok(!(await view(unified)).registrations.some(r=>r.player_id===b.id));
  const pair = await rpc('join',unified,{name:'Prueba Solicitante',preference:'ANY',bring_guest:true,guest_name:'Prueba Compañero',guest_preference:'ANY'},{org:false});
  unifiedView = await view(unified);
  assert.equal(unifiedView.registrations.length,1);
  assert.equal(unifiedView.requests.find(r=>r.id===pair.guest_request_id).inviter_request_id,pair.request_id);
  assert.equal(unifiedView.requests.find(r=>r.id===pair.guest_request_id).preference,'SUB_ONLY');
  assert.equal(unifiedView.requests.filter(r=>r.status==='PENDING').length,3);
  await rpc('approve',unified,{request_id:pair.request_id,player_id:b.id});
  await rpc('approve',unified,{request_id:pair.guest_request_id,player_id:c.id});
  assert.equal((await view(unified)).registrations.length,3);
  assert.equal((await view(unified)).registrations.find(r=>r.player_id===b.id).role,'STARTER');
  assert.equal((await view(unified)).registrations.find(r=>r.player_id===c.id).role,'SUB');
  assert.equal((await view(unified,false,a.token)).requests,undefined);
  await rejects(()=>rpc('join',unified,{name:'Mismo Nombre',bring_guest:true,guest_name:'mismo nombre'},{org:false}),/nombre distinto/i);
  await rpc('approve',unified,{request_id:unifiedView.requests[0].id,player_id:f.id});
  const extraCompanion = await rpc('join',unified,{bring_guest:true,guest_name:'Prueba Espera Cambio',guest_preference:'ANY'},{org:false,token:a.token});
  await rpc('approve',unified,{request_id:extraCompanion.guest_request_id,player_id:subB.id});
  assert.equal((await view(unified)).registrations.find(r=>r.player_id===subB.id).role,'WAIT');
  assert.equal((await view(unified)).registrations.filter(r=>r.role==='STARTER').length,2);
  await rpc('cancel',unified,{player_id:c.id});
  assert.equal((await view(unified)).registrations.find(r=>r.player_id===subB.id).role,'SUB');
  await rpc('register',unified,{player_id:c.id,preference:'ANY'});
  const returnedCompanion = (await view(unified)).registrations.find(r=>r.player_id===c.id);
  assert.equal(returnedCompanion.preference,'SUB_ONLY'); assert.equal(returnedCompanion.role,'WAIT');
  await rejects(()=>pool.query("update registrations set role='STARTER',sub_position=null,preference='ANY' where match_id=$1 and player_id=$2",[unified,c.id]),/invitados.*cambio/i);
  const duplicateCompanion = await rpc('join',unified,{bring_guest:true,guest_name:'Prueba Duplicado Titular'},{org:false,token:a.token});
  await rejects(()=>rpc('approve',unified,{request_id:duplicateCompanion.guest_request_id,player_id:b.id}),/confirmada como titular/i);
  assert.equal((await view(unified)).registrations.find(r=>r.player_id===b.id).role,'STARTER');
  const beforeClosing = (await view(unified)).registrations.length;
  await rpc('close',unified);
  await rejects(()=>rpc('fill',unified,{player_id:c.id,role:'STARTER'}),/compatible/i);
  const closedRequest = await rpc('join',unified,{preference:'ANY',bring_guest:false},{org:false,token:subA.token});
  unifiedView = await view(unified);
  assert.equal(unifiedView.requests.find(r=>r.id===closedRequest.request_id).requested_player_id,subA.id);
  assert.equal(unifiedView.registrations.length,beforeClosing); assert.equal(unifiedView.publication.version,1);
  assert.deepEqual(await rpc('join',unified,joinArgs,{org:false,token:a.token,key:joinKey}),{ok:true,self_status:'REGISTERED',request_id:null,guest_request_id:unifiedView.requests[0].id});
  console.log('✓ Nuevo: inscripción propia + invitado atómica e idempotente, aprobación individual, relación de acompañante y cierre sin reservas tardías.');
  console.log('✓ Nuevo: invitados solo cambio, incluso con ANY manipulado, ficha reutilizada, reinscripción, promoción y vacantes de titular libres.');

  const redeemKey = randomUUID(), secret = randomBytes(32).toString('hex');
  await rpc('redeem',null,{invitation:a.invite,new_session:secret},{org:false,key:redeemKey});
  await rpc('redeem',null,{invitation:a.invite,new_session:secret},{org:false,key:redeemKey});
  assert.equal((await view(game,false,secret)).me,a.id);
  const invitation = (await pool.query('select id from invitations where player_id=$1',[a.id])).rows[0];
  await rpc('revoke',game,{invitation_id:invitation.id});
  assert.equal((await view(game,false,secret)).me,null);
  assert.equal((await view(game,false,a.token)).me,null);
  console.log('✓ Extra: canje idempotente de invitación y revocación inmediata de todos sus navegadores.');
  console.log('\nTodas las pruebas de integración contra Supabase/PostgreSQL local pasaron.');
} finally {
  // Limpieza acotada únicamente a los UUID creados por esta ejecución.
  await pool.query("delete from idempotency where key::text in(select detail->>'request_key' from audit where match_id=any($1::uuid[]))",[matches]);
  await pool.query('delete from payments where charge_id in(select id from charges where match_id=any($1::uuid[]))',[matches]);
  for (const table of ['charges','substitutions','attendance','registrations','guest_requests','publications','audit']) await pool.query(`delete from ${table} where match_id=any($1::uuid[])`,[matches]);
  await pool.query('delete from matches where id=any($1::uuid[])',[matches]);
  await pool.query('delete from player_sessions where player_id=any($1::uuid[])',[players]);
  await pool.query('delete from invitations where player_id=any($1::uuid[])',[players]);
  await pool.query('delete from players where id=any($1::uuid[])',[players]);
  await pool.query('delete from idempotency where key=any($1::uuid[])',[keys]);
  await pool.query("delete from audit where match_id is null and detail->>'request_key'=any($1::text[])",[keys]);
  await pool.end();
}
