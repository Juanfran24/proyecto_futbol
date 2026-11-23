import { randomBytes, randomUUID } from 'node:crypto';
import { test as base, expect } from '@playwright/test';
import pg from 'pg';

type TestRoster = { players: { id: string; name: string }[]; invitation: string };
export const test = base.extend<{ fixtureMatch: string }, { testRoster: TestRoster }>({
  testRoster: [async ({ browserName }, provide) => {
    if (browserName !== 'chromium') throw new Error('Estas pruebas están configuradas para Chromium local');
    const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
    const names = ['Ana','Bruno','Camilo','Daniela','Esteban','Felipe','Gabriela','Hugo','Isabel','Julián','Karen','Luis','María','Nicolás','Olga','Pablo','Raquel','Sergio'];
    const players = names.map(name => ({ id: randomUUID(), name }));
    const ids = players.map(p => p.id);
    const invitation = randomBytes(32).toString('hex');
    await db.connect();
    try {
      for (const p of players) await db.query('insert into players(id,name) values($1,$2)', [p.id,p.name]);
      await db.query("insert into invitations(player_id,token_hash) values($1,encode(extensions.digest($2,'sha256'),'hex'))",[players[0].id,invitation]);
      await provide({ players, invitation });
    } finally {
      await db.query('begin');
      try {
        await db.query("delete from idempotency where key::text in(select detail->>'request_key' from audit where detail->>'player_id'=any($1::text[]))",[ids]);
        await db.query("delete from audit where detail->>'player_id'=any($1::text[])",[ids]);
        await db.query('delete from player_group_changes where player_id=any($1::uuid[])',[ids]);
        await db.query('delete from player_sessions where player_id=any($1::uuid[])',[ids]);
        await db.query('delete from invitations where player_id=any($1::uuid[])',[ids]);
        await db.query('delete from players where id=any($1::uuid[])',[ids]);
        await db.query('commit');
      } catch (e) { await db.query('rollback'); throw e; }
      finally { await db.end(); }
    }
  }, { scope: 'worker', auto: true }],
  fixtureMatch: async ({ baseURL, testRoster }, provide) => {
    if (baseURL !== 'http://localhost:3000') throw new Error('Los fixtures solo se permiten en el entorno local de pruebas');
    const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
    const id = randomUUID();
    await db.connect();
    try {
      await db.query("insert into matches(id,title,location,starts_at,locks_at,cost,created_by) values($1,'Partido temporal de pruebas','Cancha de pruebas',now()+interval '2 days',now()+interval '1 day',180001,'11111111-1111-4111-8111-111111111111')", [id]);
      await db.query("insert into registrations(match_id,player_id,preference,confirmed_at) select $1,pid,'ANY',clock_timestamp()+position*interval '1 millisecond' from unnest($2::uuid[]) with ordinality as p(pid,position)", [id,testRoster.players.map(p => p.id)]);
      await db.query('select promote($1)', [id]);
      await provide(id);
    } finally {
      await db.query("delete from idempotency where key::text in(select detail->>'request_key' from audit where match_id=$1)", [id]);
      for (const table of ['registrations', 'guest_requests', 'publications', 'audit']) await db.query(`delete from ${table} where match_id=$1`, [id]);
      await db.query('delete from matches where id=$1', [id]);
      await db.end();
    }
  }
});
export { expect };
