import { randomUUID } from 'node:crypto';
import { test as base, expect } from '@playwright/test';
import pg from 'pg';

export const test = base.extend<{ fixtureMatch: string }>({
  fixtureMatch: async ({ baseURL }, provide) => {
    if (baseURL !== 'http://localhost:3000') throw new Error('Los fixtures solo se permiten en el entorno local de pruebas');
    const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
    const id = randomUUID();
    await db.connect();
    try {
      await db.query("insert into matches(id,title,location,starts_at,locks_at,cost,created_by) values($1,'Partido temporal de pruebas','Cancha de pruebas',now()+interval '2 days',now()+interval '1 day',180001,'11111111-1111-4111-8111-111111111111')", [id]);
      await db.query("insert into registrations(match_id,player_id,preference,confirmed_at) select $1,id,'ANY',clock_timestamp()+row_number() over(order by id)*interval '1 millisecond' from players where id::text like '22222222-2222-4222-8222-%'", [id]);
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
