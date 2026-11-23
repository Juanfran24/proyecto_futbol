create function public.demote_starter_block(m public.matches) returns text
language sql stable set search_path = public, pg_temp as $$
  select case
    when (m).started_at is not null or (m).status in ('EN_CANCHA_COBRO','FINALIZADO')
      then 'El partido ya inició; no se puede cambiar la lista oficial.'
    when (m).status <> 'CERRADO_CANDADO' or not exists (
      select 1 from publications p where p.match_id=(m).id and p.version=(m).version
    ) then 'Primero debe estar publicada la lista oficial.'
    when (select count(*) from registrations where match_id=(m).id and role='STARTER') > (m).starter_limit
      or exists(select 1 from registrations where match_id=(m).id and role='SUB' and sub_position > (m).sub_limit)
      then 'La lista oficial no coincide con los límites de cupos.'
  end
$$;

create function public.first_free_sub_position(m public.matches) returns integer
language sql stable set search_path = public, pg_temp as $$
  select min(pos) from generate_series(1,(m).sub_limit) as c(pos)
  where not exists(select 1 from registrations r where r.match_id=(m).id and r.role='SUB' and r.sub_position=c.pos)
$$;

create function public.confirmed_starter_options(mid uuid, expected_version integer) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m matches; blocked text; free_position integer; candidates uuid[] := '{}';
begin
  if not exists(select 1 from organizers where user_id=auth.uid()) then raise exception 'Solo organizadores'; end if;
  select * into m from matches where id=mid for share;
  if not found or m.version is distinct from expected_version then
    blocked := 'La lista oficial cambió. Actualiza antes de elegir.';
  else
    blocked := demote_starter_block(m);
  end if;
  if blocked is null then
    free_position := first_free_sub_position(m);
    if free_position is null then
      select coalesce(array_agg(r.id order by r.sub_position),'{}') into candidates
        from registrations r where r.match_id=mid and r.role='SUB' and starter_candidate_block(r) is null;
      if cardinality(candidates)=0 then blocked := 'No hay cambios elegibles para intercambiar.'; end if;
    end if;
  end if;
  return jsonb_build_object('blocked',blocked,'free_position',free_position,'candidates',candidates);
end $$;

create function public.demote_confirmed_starter(mid uuid, registration_id uuid, expected_version integer,
  request_key uuid, exchange_registration_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := auth.uid(); actor_id text := 'org:'||uid::text; m matches; r registrations; incoming registrations;
  cached idempotency; reqhash text; blocked text; position integer; receipt jsonb;
begin
  if not exists(select 1 from organizers where user_id=uid) then raise exception 'Solo organizadores'; end if;
  if mid is null or registration_id is null or expected_version is null or request_key is null then
    raise exception 'Faltan el partido, la inscripción, la versión o la clave de idempotencia.';
  end if;

  select * into m from matches where id=mid for update;
  if not found then raise exception 'Partido inexistente'; end if;
  reqhash := encode(digest(jsonb_build_array('demote_confirmed_starter',mid,registration_id,expected_version,exchange_registration_id)::text,'sha256'),'hex');
  insert into idempotency(actor,key,request_hash,result) values(actor_id,request_key,reqhash,'{}')
  on conflict (actor,key) do nothing;
  if not found then
    select * into strict cached from idempotency where actor=actor_id and key=request_key;
    if cached.request_hash <> reqhash then raise exception 'Clave reutilizada con datos distintos'; end if;
    return cached.result;
  end if;

  if m.version <> expected_version then raise exception 'La lista oficial cambió. Actualiza y vuelve a confirmar.'; end if;
  blocked := demote_starter_block(m);
  if blocked is not null then raise exception '%',blocked; end if;
  select * into r from registrations where id=registration_id and match_id=mid and role='STARTER';
  if not found then raise exception 'La persona ya no es un titular confirmado.'; end if;

  position := first_free_sub_position(m);
  if position is not null then
    if exchange_registration_id is not null then raise exception 'Hay un cupo de cambio libre; no corresponde intercambiar.'; end if;
  else
    if exchange_registration_id is null then raise exception 'Elige un cambio confirmado para intercambiar.'; end if;
    select * into incoming from registrations where id=exchange_registration_id and match_id=mid;
    blocked := starter_candidate_block(incoming);
    if blocked is not null then raise exception '%',blocked; end if;
    position := incoming.sub_position;
    -- Libera el C exacto antes de asignarlo; el índice único no es diferible.
    update registrations set role='STARTER',sub_position=null where id=incoming.id;
  end if;
  update registrations set role='SUB',sub_position=position where id=r.id;

  perform publish_roster(mid);
  insert into audit(match_id,actor,action,detail)
  values(mid,actor_id,'demote_confirmed_starter',jsonb_build_object(
    'request_key',request_key,'registration_id',r.id,'player_id',r.player_id,
    'exchange_registration_id',incoming.id,'exchange_player_id',incoming.player_id,
    'sub_position',position,'from_version',m.version,'version',m.version+1
  ));
  receipt := jsonb_build_object('registration_id',r.id,'exchange_registration_id',incoming.id,'version',m.version+1);
  update idempotency set result=receipt where actor=actor_id and key=request_key;
  return receipt;
end $$;

revoke all on function public.demote_starter_block(public.matches) from public,anon,authenticated;
revoke all on function public.first_free_sub_position(public.matches) from public,anon,authenticated;
revoke all on function public.confirmed_starter_options(uuid,integer) from public,anon,authenticated;
revoke all on function public.demote_confirmed_starter(uuid,uuid,integer,uuid,uuid) from public,anon,authenticated;
grant execute on function public.confirmed_starter_options(uuid,integer) to authenticated;
grant execute on function public.demote_confirmed_starter(uuid,uuid,integer,uuid,uuid) to authenticated;
