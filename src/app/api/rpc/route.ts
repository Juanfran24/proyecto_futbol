import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { sameOrigin } from '@/lib/origin';

export const runtime = 'nodejs';
const input = z.object({
  action: z.string().min(1).max(40), mid: z.uuid().nullable().optional(),
  args: z.record(z.string(), z.unknown()).default({}), key: z.uuid().optional()
});
const promotionInput = z.object({
  registration_id: z.uuid(), expected_version: z.int().min(0).max(2147483647),
  scope: z.string().regex(/^[a-f0-9]{64}$/)
}).strict();
const demotionInput = promotionInput.extend({ exchange_registration_id: z.uuid().nullable() });
async function promotionScope(db: Awaited<ReturnType<typeof supabase>>) {
  const { data, error } = await db.auth.getClaims();
  if (error || !data?.claims.sub || !data.claims.session_id) return null;
  // Identificador de recuperación, no credencial: PostgreSQL sigue autorizando mediante auth.uid().
  return createHash('sha256').update(`promotion:${data.claims.sub}:${data.claims.session_id}`).digest('hex');
}
export async function POST(req: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Origen no permitido' }, { status: 403, headers });
  try {
    if (Number(req.headers.get('content-length') ?? 0) > 16384) throw new Error('Solicitud demasiado grande');
    const raw = await req.text();
    if (raw.length > 16384) throw new Error('Solicitud demasiado grande');
    const body = input.parse(JSON.parse(raw));
    const db = await supabase();
    if (body.action === 'search_players') {
      const { query } = z.object({ query: z.string().trim().min(2).max(60) }).parse(body.args);
      const { data, error } = await db.rpc('search_players', { mid: z.uuid().parse(body.mid), query });
      if (error) return NextResponse.json({ error: 'No se pudo consultar el listado.' }, { status: 400, headers });
      return NextResponse.json(data ?? [], { headers });
    }
    if (body.action === 'promote_confirmed_sub' || body.action === 'demote_confirmed_starter') {
      const { scope, ...args } = (body.action === 'promote_confirmed_sub' ? promotionInput : demotionInput).parse(body.args);
      if (scope !== await promotionScope(db)) {
        return NextResponse.json({ error: 'La sesión de recuperación no coincide.', code: 'promotion_session_changed' }, { status: 403, headers });
      }
      const { data, error } = await db.rpc(body.action, {
        ...args, mid: z.uuid().parse(body.mid), request_key: z.uuid().parse(body.key)
      });
      if (error?.code === 'P0001') return NextResponse.json({ error: error.message, code: 'promotion_rejected' }, { status: 409, headers });
      if (error) return NextResponse.json({ error: 'No se recibió la confirmación del servidor.' }, { status: 500, headers });
      return NextResponse.json(data, { headers });
    }
    const jar = await cookies();
    // Derivación estable para que un reintento tras perder la respuesta entregue la misma cookie.
    // La invitación aporta 256 bits de entropía; nunca guardamos tokens en claro en PostgreSQL.
    const session = body.action === 'redeem' ? createHash('sha256').update(`session:${String(body.args.invitation)}:${body.key}`).digest('hex') : undefined;
    const participation = ['participation', 'set_frequency_group'].includes(body.action);
    const rpcName = participation ? 'participation_rpc' : body.action === 'join' ? 'join_match' : body.action === 'set_sub_limit' ? 'set_match_sub_limit' : 'app_rpc';
    const { data, error } = await db.rpc(rpcName, participation ? {
      action: body.action, args: body.args, request_key: body.key ?? null
    } : {
      ...(rpcName === 'app_rpc' ? { action: body.action } : {}), mid: body.mid ?? null,
      args: session ? { ...body.args, new_session: session } : body.args,
      session_token: jar.get('player_session')?.value ?? null, request_key: body.key ?? null
    });
    if (error) {
      const message = error.code === 'P0001' ? error.message.replace(/Candado aplicado\.?/g, 'La convocatoria ya cerró.').replace(/después del candado/g, 'después del cierre').replace(/tras el candado/g, 'tras el cierre')
        : error.code === '23514' ? 'Datos no válidos. Usa un nombre individual de 2 a 60 caracteres, sin +1 ni números, y revisa los importes y fechas.'
        : error.code === '23505' ? 'Este registro ya existe. Actualiza la pantalla antes de reintentar.'
        : 'No fue posible validar la operación. Revisa los datos o contacta al organizador.';
      return NextResponse.json({ error: message }, { status: 400, headers });
    }
    if (body.action === 'view' && data?.organizer) {
      const scope = await promotionScope(db);
      if (scope) {
        data.promotion_scope = scope;
        if (data.match.status === 'CERRADO_CANDADO') {
          const params = { mid: body.mid, expected_version: data.match.version };
          const [promotion, demotion] = await Promise.all([
            db.rpc('confirmed_sub_options', params), db.rpc('confirmed_starter_options', params)
          ]);
          if (!promotion.error) data.promotion = promotion.data;
          if (!demotion.error) data.demotion = demotion.data;
        }
      }
    }
    if (session) jar.set('player_session', session, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 180 * 86400 });
    return NextResponse.json(data, { headers });
  } catch (e) {
    const message = e instanceof z.ZodError || e instanceof SyntaxError ? 'Solicitud inválida. Revisa los datos.' : e instanceof Error ? e.message : 'No se confirmó el cambio';
    return NextResponse.json({ error: message }, { status: 400, headers });
  }
}
