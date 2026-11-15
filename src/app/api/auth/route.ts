import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { sameOrigin } from '@/lib/origin';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Origen no permitido' }, { status: 403 });
  try {
    const body = z.object({ email: z.email().optional(), password: z.string().max(200).optional(), logout: z.boolean().optional() }).parse(await req.json());
    const db = await supabase();
    const { error } = body.logout ? await db.auth.signOut() : await db.auth.signInWithPassword({ email: body.email ?? '', password: body.password ?? '' });
    if (error) return NextResponse.json({ error: 'No fue posible ingresar. Revisa tus credenciales.' }, { status: 401 });
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Revisa la configuración de Supabase y los datos ingresados.' }, { status: 400 });
  }
}
