-- Búsqueda acotada del padrón para autocompletado y soporte de ficha sugerida en join_match.
create function public.search_players(mid uuid, query text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  q text := translate(lower(trim(coalesce(query, ''))), 'áéíóúüñ', 'aeiouun');
  escaped text;
begin
  if mid is null or length(q) < 2 then
    return '[]'::jsonb;
  end if;
  if not exists (
    select 1 from matches where id = mid and status in ('ABIERTO', 'CERRADO_CANDADO')
  ) then
    return '[]'::jsonb;
  end if;
  escaped := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name))
    from (
      select p.id, p.name
      from players p
      where translate(lower(p.name), 'áéíóúüñ', 'aeiouun') like '%' || escaped || '%' escape '\'
      order by
        (translate(lower(p.name), 'áéíóúüñ', 'aeiouun') like escaped || '%' escape '\') desc,
        p.name
      limit 8
    ) s
  ), '[]'::jsonb);
end $$;

create or replace function public.join_match(mid uuid, args jsonb default '{}', session_token text default null, request_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  snapshot jsonb; m matches; pid uuid; actor_id text; self_name text; pref text;
  req_pid uuid; guest_req_pid uuid; guest_name text;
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

  if pid is not null then
    select name into self_name from players where id=pid;
    req_pid := pid;
  elsif nullif(trim(coalesce(args->>'requested_player_id','')),'') is not null then
    req_pid := (args->>'requested_player_id')::uuid;
    select name into self_name from players where id=req_pid;
    if not found then raise exception 'Ficha de jugador inexistente'; end if;
  else
    self_name := trim(args->>'name');
  end if;

  if pid is not null and m.status='ABIERTO' and not registered then
    perform app_rpc('register',mid,jsonb_build_object('preference',pref,'player_id',pid),session_token,md5('join:self:'||request_key::text)::uuid);
    registered := true;
  elsif not registered then
    insert into guest_requests(match_id,name,preference,requested_player_id)
    values(mid,self_name,pref,req_pid) returning id into self_request;
  end if;

  if coalesce((args->>'bring_guest')::boolean,false) then
    if nullif(trim(coalesce(args->>'guest_requested_player_id','')),'') is not null then
      guest_req_pid := (args->>'guest_requested_player_id')::uuid;
      select name into guest_name from players where id=guest_req_pid;
      if not found then raise exception 'Ficha de invitado inexistente'; end if;
    else
      guest_name := trim(args->>'guest_name');
    end if;
    if req_pid is not null and guest_req_pid = req_pid then
      raise exception 'El invitado debe ser una persona distinta de ti';
    end if;
    if lower(guest_name)=lower(self_name) then
      raise exception 'Registra a tu invitado con un nombre distinto del tuyo; usa apellidos si hace falta';
    end if;
    insert into guest_requests(match_id,name,preference,requested_player_id,inviter_player_id,inviter_request_id)
    values(mid,guest_name,coalesce(args->>'guest_preference','ANY'),guest_req_pid,pid,case when pid is null then self_request else null end)
    returning id into companion_request;
  end if;

  result := jsonb_build_object('ok',true,'self_status',case when registered then 'REGISTERED' else 'PENDING' end,'request_id',self_request,'guest_request_id',companion_request);
  insert into audit(match_id,actor,action,detail) values(mid,actor_id,'join',jsonb_build_object('request_key',request_key,'player_id',pid,'requested_player_id',req_pid,'guest_requested_player_id',guest_req_pid,'self_request',self_request,'guest_request',companion_request));
  insert into idempotency(actor,key,request_hash,result) values(actor_id,request_key,reqhash,result);
  return result;
end $$;

revoke all on function public.search_players(uuid,text) from public;
grant execute on function public.search_players(uuid,text) to anon,authenticated;
