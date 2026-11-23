-- La actualización del rol activaría el trigger de 003 y normalizaría ANY a SUB_ONLY.
-- No corregir esa inconsistencia histórica como efecto secundario de un movimiento.
create function public.legacy_companion_demotion_block(r public.registrations) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when (r).preference <> 'SUB_ONLY' and exists (
    select 1 from guest_requests g where g.match_id=(r).match_id and g.player_id=(r).player_id
      and g.status='APPROVED' and (g.inviter_player_id is not null or g.inviter_request_id is not null)
  ) then 'No se puede pasar a cambio: este titular tiene una aprobación antigua como acompañante incompatible con su preferencia. No se modificó la inscripción.' end
$$;

revoke all on function public.legacy_companion_demotion_block(public.registrations) from public,anon,authenticated;

create or replace function public.confirmed_starter_options(mid uuid, expected_version integer) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m matches; blocked text; free_position integer; candidates uuid[] := '{}'; starter_blocks jsonb := '{}';
begin
  if not exists(select 1 from organizers where user_id=auth.uid()) then raise exception 'Solo organizadores'; end if;
  select * into m from matches where id=mid for share;
  if not found or m.version is distinct from expected_version then
    blocked := 'La lista oficial cambió. Actualiza antes de elegir.';
  else
    blocked := demote_starter_block(m);
  end if;
  if blocked is null then
    select coalesce(jsonb_object_agg(r.id, reason.text), '{}') into starter_blocks
      from registrations r cross join lateral (select legacy_companion_demotion_block(r) as text) reason
      where r.match_id=mid and r.role='STARTER' and reason.text is not null;
    free_position := first_free_sub_position(m);
    if free_position is null then
      select coalesce(array_agg(r.id order by r.sub_position),'{}') into candidates
        from registrations r where r.match_id=mid and r.role='SUB' and starter_candidate_block(r) is null;
      if cardinality(candidates)=0 then blocked := 'No hay cambios elegibles para intercambiar.'; end if;
    end if;
  end if;
  return jsonb_build_object('blocked',blocked,'free_position',free_position,'candidates',candidates,'starter_blocks',starter_blocks);
end $$;

create or replace function public.demote_confirmed_starter(mid uuid, registration_id uuid, expected_version integer,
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
  blocked := legacy_companion_demotion_block(r);
  if blocked is not null then raise exception '%',blocked; end if;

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
