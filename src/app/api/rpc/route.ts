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
export async function POST(req: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Origen no permitido' }, { status: 403, headers });
  try {
    if (Number(req.headers.get('content-length') ?? 0) > 16384) throw new Error('Solicitud demasiado grande');
    const raw = await req.text();
    if (raw.length > 16384) throw new Error('Solicitud demasiado grande');
    const body = input.parse(JSON.parse(raw));
    const db = await supabase();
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
    if (session) jar.set('player_session', session, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 180 * 86400 });
    return NextResponse.json(data, { headers });
  } catch (e) {
    const message = e instanceof z.ZodError || e instanceof SyntaxError ? 'Solicitud inválida. Revisa los datos.' : e instanceof Error ? e.message : 'No se confirmó el cambio';
    return NextResponse.json({ error: message }, { status: 400, headers });
  }
}
