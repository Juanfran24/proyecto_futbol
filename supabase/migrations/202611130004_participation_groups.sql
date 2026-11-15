alter table public.players
  add column frequent_since timestamptz,
  add column group_revision bigint not null default 0;
update public.players set frequent_since=created_at where frequent;
alter table public.players add constraint frequent_membership_epoch check (frequent = (frequent_since is not null));

create table public.player_group_changes (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players,
  from_frequent boolean not null, to_frequent boolean not null,
  changed_at timestamptz not null default clock_timestamp(),
  author uuid not null references public.organizers,
  reason text not null, absence_streak integer not null check (absence_streak>=0),
  evidence_match_ids uuid[] not null default '{}',
  check (from_frequent <> to_frequent)
);
alter table public.player_group_changes enable row level security;
revoke all on public.player_group_changes from anon,authenticated;
create index player_group_changes_player_date on public.player_group_changes(player_id,changed_at desc);
create index reviewed_matches_date on public.matches(started_at desc,id) where status='FINALIZADO' and game_reviewed;

create function public.maintain_membership_epoch() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if tg_op='INSERT' then
    new.frequent_since := case when new.frequent then new.created_at else null end;
    new.group_revision := 0;
  elsif new.frequent is distinct from old.frequent then
    new.frequent_since := case when new.frequent then clock_timestamp() else null end;
    new.group_revision := old.group_revision+1;
  else
    new.frequent_since := old.frequent_since;
    new.group_revision := old.group_revision;
  end if;
  return new;
end $$;
create trigger maintain_membership_epoch before insert or update on public.players
for each row execute function public.maintain_membership_epoch();

-- Finalizar y cambiar de grupo se serializan para no actuar sobre una racha que
-- acaba de cambiar. No modifica la asistencia ni crea sanciones o cargos.
create function public.serialize_participation_close() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if new.status='FINALIZADO' and new.game_reviewed then
    perform pg_advisory_xact_lock(81304921);
  end if;
  return new;
end $$;
create trigger serialize_participation_close before insert or update of status,game_reviewed on public.matches
for each row execute function public.serialize_participation_close();

create function public.player_participation(pid uuid) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with person as (select * from players where id=pid),
  history as (
    select m.id,m.title,m.started_at as played_at,coalesce(a.present,false) as attended,
      case when a.present then 'PRESENT' when r.role='CANCELLED' then 'CANCELLED'
        when r.id is null then 'NO_SIGNUP' when r.role='WAIT' then 'WAITING' else 'ABSENT' end as reason
    from matches m cross join person p
    left join attendance a on a.match_id=m.id and a.player_id=p.id
    left join registrations r on r.match_id=m.id and r.player_id=p.id
    where m.status='FINALIZADO' and m.game_reviewed and m.started_at>=p.created_at
  ), cohort as (
    select h.*, row_number() over(order by h.played_at desc,h.id desc) as position
    from history h cross join person p where p.frequent and h.played_at>=p.frequent_since
  ), totals as (
    select count(*)::integer as total,count(*) filter(where attended)::integer as attended,
      max(played_at) filter(where attended) as last_attended_at from history
  ), streak as (
    select count(*)::integer as absences from cohort where not attended
      and position < coalesce((select min(position) from cohort where attended),9223372036854775807)
  )
  select jsonb_build_object('id',p.id,'name',p.name,'frequent',p.frequent,'frequent_since',p.frequent_since,
    'group_revision',p.group_revision,'total_matches',t.total,'attended_matches',t.attended,
    'attendance_percentage',case when t.total>0 then round(100.0*t.attended/t.total,1) else null end,
    'last_attended_at',t.last_attended_at,'consecutive_absences',s.absences,
    'needs_review',p.frequent and s.absences>=3,
    'last_match_id',(select id from cohort order by position limit 1),
    'absence_match_ids',coalesce((select jsonb_agg(id order by position) from cohort where position<=s.absences),'[]'),
    'recent_matches',coalesce((select jsonb_agg(to_jsonb(x) order by x.played_at desc,x.id desc) from
      (select * from history order by played_at desc,id desc limit 6) x),'[]'),
    'last_group_change',(select to_jsonb(g) from player_group_changes g where g.player_id=p.id order by changed_at desc,id desc limit 1))
  from person p cross join totals t cross join streak s;
$$;

create function public.participation_report() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with stats as (select player_participation(id) as data from players),
  ordered as (
    select data, row_number() over(order by (data->>'attended_matches')::integer desc,
      (data->>'attendance_percentage')::numeric desc nulls last,data->>'name',data->>'id') as rank from stats
  )
  select jsonb_build_object(
    'players',coalesce((select jsonb_agg(data||jsonb_build_object('rank',rank) order by rank) from ordered),'[]'),
    'review_count',(select count(*) from stats where (data->>'needs_review')::boolean),
    'frequent_count',(select count(*) from players where frequent),
    'root_count',(select count(*) from players where not frequent),
    'reviewed_matches',(select count(*) from matches where status='FINALIZADO' and game_reviewed and started_at is not null),
    'group_changes',coalesce((select jsonb_agg(to_jsonb(g) order by changed_at desc,id desc) from
      (select c.*,p.name,o.name as author_name from player_group_changes c join players p on p.id=c.player_id
       join organizers o on o.user_id=c.author order by c.changed_at desc,c.id desc limit 30) g),'[]'));
$$;

create function public.participation_rpc(action text, args jsonb default '{}', request_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare p players; metrics jsonb; desired boolean; actor_id text; reqhash text; cached idempotency;
  event_id uuid; result jsonb; evidence uuid[]; reason_value text;
begin
  if not exists(select 1 from organizers where user_id=auth.uid()) then raise exception 'Solo organizadores'; end if;
  if action='participation' then return participation_report(); end if;
  if action<>'set_frequency_group' then raise exception 'Operación desconocida'; end if;
  if request_key is null then raise exception 'Falta clave de idempotencia'; end if;
  perform pg_advisory_xact_lock(81304921);
  select * into p from players where id=(args->>'player_id')::uuid for update;
  if not found then raise exception 'Jugador inexistente'; end if;
  actor_id := 'org:'||auth.uid()::text;
  reqhash := encode(digest(action||args::text,'sha256'),'hex');
  select * into cached from idempotency where actor=actor_id and key=request_key;
  if found then
    if cached.request_hash<>reqhash then raise exception 'Clave reutilizada con datos distintos'; end if;
    return cached.result;
  end if;
  desired := (args->>'frequent')::boolean;
  if desired is null then raise exception 'Elige el grupo de destino'; end if;
  if (args->>'expected_revision')::bigint is distinct from p.group_revision then raise exception 'El grupo cambió. Actualiza la pantalla antes de continuar'; end if;
  metrics := player_participation(p.id);
  if p.frequent<>desired then
    if not desired then
      if (metrics->>'consecutive_absences')::integer<3 then raise exception 'No hay 3 faltas consecutivas para revisar este descenso'; end if;
      if (args->>'expected_absences')::integer is distinct from (metrics->>'consecutive_absences')::integer
        or (args->>'expected_last_match_id')::uuid is distinct from (metrics->>'last_match_id')::uuid then
        raise exception 'La participación cambió. Actualiza la pantalla y revisa la racha antes de continuar';
      end if;
    end if;
    select coalesce(array_agg(value::uuid),'{}'::uuid[]) into evidence
    from jsonb_array_elements_text(case when desired then '[]'::jsonb else metrics->'absence_match_ids' end);
    reason_value := case when desired then 'MANUAL_ADMISSION' else 'THREE_CONSECUTIVE_ABSENCES' end;
    update players set frequent=desired where id=p.id;
    insert into player_group_changes(player_id,from_frequent,to_frequent,author,reason,absence_streak,evidence_match_ids)
    values(p.id,p.frequent,desired,auth.uid(),reason_value,(metrics->>'consecutive_absences')::integer,evidence) returning id into event_id;
    insert into audit(actor,action,detail) values(actor_id,action,jsonb_build_object('player_id',p.id,'from_frequent',p.frequent,
      'to_frequent',desired,'reason',reason_value,'absence_streak',metrics->'consecutive_absences',
      'evidence_match_ids',evidence,'group_change_id',event_id,'request_key',request_key));
  end if;
  result := jsonb_build_object('ok',true,'player_id',p.id,'frequent',desired,'changed',p.frequent<>desired,'group_change_id',event_id);
  insert into idempotency(actor,key,request_hash,result) values(actor_id,request_key,reqhash,result);
  return result;
end $$;

revoke all on function public.maintain_membership_epoch() from public,anon,authenticated;
revoke all on function public.serialize_participation_close() from public,anon,authenticated;
revoke all on function public.player_participation(uuid) from public,anon,authenticated;
revoke all on function public.participation_report() from public,anon,authenticated;
revoke all on function public.participation_rpc(text,jsonb,uuid) from public;
grant execute on function public.participation_rpc(text,jsonb,uuid) to anon,authenticated;
notify pgrst, 'reload schema';
