-- Migración incremental: conserva partidos, sesiones, inscripciones y pagos existentes.
alter table public.matches drop constraint matches_sub_limit_check;
alter table public.matches add constraint matches_sub_limit_check check (sub_limit in (2,3,4));
alter table public.registrations drop constraint registrations_sub_position_check;
alter table public.registrations add constraint registrations_sub_position_check check (sub_position between 1 and 4);

alter table public.guest_requests
  add column requested_player_id uuid references public.players,
  add column inviter_player_id uuid references public.players,
  add column inviter_request_id uuid references public.guest_requests on delete set null,
  add constraint one_inviter check (inviter_player_id is null or inviter_request_id is null);

-- Entrada única: inscripción propia y solicitud de un acompañante en UNA transacción.
-- app_rpc('view') resuelve la identidad, bloquea el partido y aplica su cierre por reloj del servidor.
create function public.join_match(mid uuid, args jsonb default '{}', session_token text default null, request_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  snapshot jsonb; m matches; pid uuid; actor_id text; self_name text; pref text;
  self_request uuid; companion_request uuid; registered boolean; result jsonb;
  reqhash text; cached idempotency;
begin
  if request_key is null then raise exception 'Falta clave de idempotencia'; end if;
  snapshot := app_rpc('view',mid,'{}',session_token,null);
  select * into m from matches where id=mid for update;
  pid := (snapshot->>'me')::uuid;
  actor_id := case when (snapshot->>'organizer')::boolean then 'org:'||auth.uid()::text when pid is not null then 'player:'||pid::text else 'public:'||mid::text end;
  reqhash := encode(digest('join'||mid::text||args::text,'sha256'),'hex');
  select * into cached from idempotency where actor=actor_id and key=request_key;
  if found then
    if cached.request_hash<>reqhash then raise exception 'Clave reutilizada con datos distintos'; end if;
    return cached.result;
  end if;
  if m.status not in ('ABIERTO','CERRADO_CANDADO') then raise exception 'El juego ya inició. El registro está cerrado'; end if;
  pref := coalesce(args->>'preference','ANY');
  if pref not in ('ANY','SUB_ONLY') then raise exception 'Preferencia inválida'; end if;
  registered := exists(select 1 from registrations where match_id=mid and player_id=pid and role<>'CANCELLED');
  if pid is not null then select name into self_name from players where id=pid;
  else self_name := trim(args->>'name'); end if;

  if pid is not null and m.status='ABIERTO' and not registered then
    perform app_rpc('register',mid,jsonb_build_object('preference',pref,'player_id',pid),session_token,md5('join:self:'||request_key::text)::uuid);
    registered := true;
  elsif not registered then
    insert into guest_requests(match_id,name,preference,requested_player_id)
    values(mid,self_name,pref,pid) returning id into self_request;
  end if;

  if coalesce((args->>'bring_guest')::boolean,false) then
    if lower(trim(args->>'guest_name'))=lower(self_name) then raise exception 'Registra a tu invitado con un nombre distinto del tuyo; usa apellidos si hace falta'; end if;
    insert into guest_requests(match_id,name,preference,inviter_player_id,inviter_request_id)
    values(mid,trim(args->>'guest_name'),coalesce(args->>'guest_preference','ANY'),pid,case when pid is null then self_request else null end)
    returning id into companion_request;
  end if;

  result := jsonb_build_object('ok',true,'self_status',case when registered then 'REGISTERED' else 'PENDING' end,'request_id',self_request,'guest_request_id',companion_request);
  insert into audit(match_id,actor,action,detail) values(mid,actor_id,'join',jsonb_build_object('request_key',request_key,'player_id',pid,'self_request',self_request,'guest_request',companion_request));
  insert into idempotency(actor,key,request_hash,result) values(actor_id,request_key,reqhash,result);
  return result;
end $$;

create function public.set_match_sub_limit(mid uuid, args jsonb default '{}', session_token text default null, request_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare m matches; limit_value integer; actor_id text; reqhash text; cached idempotency; result jsonb;
begin
  if request_key is null then raise exception 'Falta clave de idempotencia'; end if;
  if not exists(select 1 from organizers where user_id=auth.uid()) then raise exception 'Solo organizadores'; end if;
  perform app_rpc('view',mid,'{}',session_token,null);
  select * into m from matches where id=mid for update;
  actor_id := 'org:'||auth.uid()::text;
  reqhash := encode(digest('set_sub_limit'||mid::text||args::text,'sha256'),'hex');
  select * into cached from idempotency where actor=actor_id and key=request_key;
  if found then
    if cached.request_hash<>reqhash then raise exception 'Clave reutilizada con datos distintos'; end if;
    return cached.result;
  end if;
  limit_value := (args->>'sub_limit')::integer;
  if limit_value is null or limit_value not in (2,3,4) then raise exception 'Elige 2, 3 o 4 cambios'; end if;
  if m.status<>'ABIERTO' then raise exception 'La convocatoria ya cerró. No se pueden cambiar los cupos'; end if;
  if (select count(*) from registrations where match_id=mid and role='SUB')>limit_value then raise exception 'No puedes reducir cambios con cupos ya confirmados. Registra primero las bajas necesarias'; end if;
  update matches set sub_limit=limit_value where id=mid;
  perform promote(mid);
  result := jsonb_build_object('ok',true,'sub_limit',limit_value);
  insert into audit(match_id,actor,action,detail) values(mid,actor_id,'set_sub_limit',jsonb_build_object('before',m.sub_limit,'after',limit_value,'request_key',request_key));
  insert into idempotency(actor,key,request_hash,result) values(actor_id,request_key,reqhash,result);
  return result;
end $$;

revoke all on function public.join_match(uuid,jsonb,text,uuid) from public;
revoke all on function public.set_match_sub_limit(uuid,jsonb,text,uuid) from public;
grant execute on function public.join_match(uuid,jsonb,text,uuid) to anon,authenticated;
grant execute on function public.set_match_sub_limit(uuid,jsonb,text,uuid) to anon,authenticated;
