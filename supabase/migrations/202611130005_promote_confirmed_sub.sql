-- Comparte los motivos entre la lectura del organizador y la escritura bloqueada.
create function public.starter_vacancy_block(m public.matches) returns text
language sql stable set search_path = public, pg_temp as $$
  select case
    when (m).status in ('EN_CANCHA_COBRO','FINALIZADO') or (m).started_at is not null
      then 'El partido ya inició; no se puede cambiar la lista oficial.'
    when (m).status <> 'CERRADO_CANDADO' or not exists (
      select 1 from publications p where p.match_id=(m).id and p.version=(m).version
    ) then 'Primero debe estar publicada la lista oficial.'
    when (select count(*) from registrations r where r.match_id=(m).id and r.role='STARTER') >= (m).starter_limit
      then 'No hay cupo de titular en la lista oficial.'
  end
$$;

create function public.starter_candidate_block(r public.registrations) returns text
language sql stable set search_path = public, pg_temp as $$
  select case
    when (r).id is null or (r).role <> 'SUB' then 'La persona ya no es un cambio confirmado.'
    when exists (
      select 1 from guest_requests g where g.match_id=(r).match_id and g.player_id=(r).player_id
        and g.status='APPROVED' and (g.inviter_player_id is not null or g.inviter_request_id is not null)
    ) then 'Los acompañantes van exclusivamente de cambio.'
    when (r).preference <> 'ANY' then 'Se inscribió solo como cambio; no puede pasar a titular.'
  end
$$;

create function public.confirmed_sub_options(mid uuid, expected_version integer) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m matches;
begin
  if not exists(select 1 from organizers where user_id=auth.uid()) then raise exception 'Solo organizadores'; end if;
  select * into m from matches where id=mid for share;
  if not found or m.version is distinct from expected_version then
    return jsonb_build_object('blocked','La lista oficial cambió. Actualiza antes de elegir.','candidates','{}'::jsonb);
  end if;
  return jsonb_build_object('blocked',starter_vacancy_block(m),'candidates',coalesce((
    select jsonb_object_agg(r.id,starter_candidate_block(r))
    from registrations r where r.match_id=mid and r.role='SUB'
  ),'{}'::jsonb));
end $$;

create function public.promote_confirmed_sub(mid uuid, registration_id uuid, expected_version integer, request_key uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := auth.uid(); actor_id text := 'org:'||uid::text; m matches; r registrations;
  cached idempotency; reqhash text; blocked text; receipt jsonb;
begin
  if not exists(select 1 from organizers where user_id=uid) then raise exception 'Solo organizadores'; end if;
  if mid is null or registration_id is null or expected_version is null or request_key is null then
    raise exception 'Faltan el partido, la inscripción, la versión o la clave de idempotencia.';
  end if;

  select * into m from matches where id=mid for update;
  if not found then raise exception 'Partido inexistente'; end if;
  reqhash := encode(digest(jsonb_build_array('promote_confirmed_sub',mid,registration_id,expected_version)::text,'sha256'),'hex');
  -- La reserva también serializa la misma clave si se usa contra dos partidos distintos.
  -- Si hay un rechazo, PostgreSQL revierte la reserva y cualquier otra escritura.
  insert into idempotency(actor,key,request_hash,result) values(actor_id,request_key,reqhash,'{}')
  on conflict (actor,key) do nothing;
  if not found then
    select * into strict cached from idempotency where actor=actor_id and key=request_key;
    if cached.request_hash <> reqhash then raise exception 'Clave reutilizada con datos distintos'; end if;
    return cached.result;
  end if;

  if m.version <> expected_version then raise exception 'La lista oficial cambió. Actualiza y vuelve a confirmar.'; end if;
  blocked := starter_vacancy_block(m);
  if blocked is not null then raise exception '%',blocked; end if;
  select * into r from registrations where id=registration_id and match_id=mid;
  blocked := starter_candidate_block(r);
  if blocked is not null then raise exception '%',blocked; end if;

  update registrations set role='STARTER',sub_position=null where id=r.id;
  perform publish_roster(mid);
  insert into audit(match_id,actor,action,detail)
  values(mid,actor_id,'promote_confirmed_sub',jsonb_build_object(
    'request_key',request_key,'registration_id',r.id,'player_id',r.player_id,
    'from_sub_position',r.sub_position,'from_version',m.version,'version',m.version+1
  ));
  receipt := jsonb_build_object('registration_id',r.id,'version',m.version+1);
  update idempotency set result=receipt where actor=actor_id and key=request_key;
  return receipt;
end $$;

revoke all on function public.starter_vacancy_block(public.matches) from public,anon,authenticated;
revoke all on function public.starter_candidate_block(public.registrations) from public,anon,authenticated;
revoke all on function public.confirmed_sub_options(uuid,integer) from public,anon,authenticated;
revoke all on function public.promote_confirmed_sub(uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.confirmed_sub_options(uuid,integer) to authenticated;
grant execute on function public.promote_confirmed_sub(uuid,uuid,integer,uuid) to authenticated;
