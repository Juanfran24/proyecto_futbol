-- La regla corresponde a los acompañantes registrados mediante «llevo invitado».
-- Las inscripciones propias conservan su elección de rol.
create function public.enforce_companion_request() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if new.inviter_player_id is not null or new.inviter_request_id is not null then
    perform 1 from matches where id=new.match_id for update;
    new.preference := 'SUB_ONLY';
    if new.status='APPROVED' then
      if exists(select 1 from registrations where match_id=new.match_id and player_id=new.player_id and role='STARTER') then
        raise exception 'Esta persona ya está confirmada como titular. No puede aprobarse también como invitado de cambio; revisa su inscripción existente';
      end if;
      -- Reutilizar una ficha ya inscrita tampoco permite conservar preferencia ANY.
      update registrations set preference='SUB_ONLY'
      where match_id=new.match_id and player_id=new.player_id and preference<>'SUB_ONLY';
    end if;
  end if;
  return new;
end $$;

create function public.enforce_companion_registration() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform 1 from matches where id=new.match_id for update;
  if exists(select 1 from guest_requests where match_id=new.match_id and player_id=new.player_id and status='APPROVED'
    and (inviter_player_id is not null or inviter_request_id is not null)) then
    new.preference := 'SUB_ONLY';
    if new.role='STARTER' then raise exception 'Los invitados van exclusivamente de cambio; no pueden ocupar un puesto de titular'; end if;
  end if;
  return new;
end $$;

create trigger companion_request_sub_only before insert or update on public.guest_requests
for each row execute function public.enforce_companion_request();
create trigger companion_registration_sub_only before insert or update on public.registrations
for each row execute function public.enforce_companion_registration();

-- Actualiza solicitudes aún pendientes; no reescribe partidos jugados ni listas históricas.
insert into public.audit(match_id,actor,action,detail)
select match_id,'server:policy','companion_sub_only',jsonb_build_object('request_id',id,'before',preference,'after','SUB_ONLY')
from public.guest_requests where status='PENDING' and preference<>'SUB_ONLY' and (inviter_player_id is not null or inviter_request_id is not null);
update public.guest_requests set preference='SUB_ONLY'
where status='PENDING' and preference<>'SUB_ONLY' and (inviter_player_id is not null or inviter_request_id is not null);

revoke all on function public.enforce_companion_request() from public,anon,authenticated;
revoke all on function public.enforce_companion_registration() from public,anon,authenticated;
