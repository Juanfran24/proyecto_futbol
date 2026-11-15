create extension if not exists pgcrypto with schema extensions;

create table public.organizers (
  user_id uuid primary key references auth.users(id), name text not null
);
create table public.players (
  id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name)) between 2 and 60 and name !~ '[+0-9]'),
  frequent boolean not null default true, created_at timestamptz not null default now()
);
create table public.invitations (
  id uuid primary key default gen_random_uuid(), player_id uuid not null references public.players,
  token_hash text not null unique, revoked_at timestamptz, created_at timestamptz not null default now()
);
create table public.player_sessions (
  id uuid primary key default gen_random_uuid(), player_id uuid not null references public.players,
  invitation_id uuid not null references public.invitations, token_hash text not null unique,
  expires_at timestamptz not null default (now() + interval '180 days'), revoked_at timestamptz
);
create table public.matches (
  id uuid primary key default gen_random_uuid(), title text not null, location text not null,
  starts_at timestamptz not null, locks_at timestamptz not null,
  duration_seconds integer not null default 3600 check (duration_seconds = 3600),
  starter_limit integer not null default 14 check (starter_limit between 1 and 14),
  sub_limit integer not null default 2 check (sub_limit in (2,3)),
  cost integer not null check (cost > 0),
  status text not null default 'ABIERTO' check (status in ('ABIERTO','CERRADO_CANDADO','EN_CANCHA_COBRO','FINALIZADO')),
  version integer not null default 0, started_at timestamptz, game_reviewed boolean not null default false,
  charges_fixed boolean not null default false, created_by uuid not null references public.organizers,
  check (locks_at <= starts_at)
);
create table public.guest_requests (
  id uuid primary key default gen_random_uuid(), match_id uuid not null references public.matches,
  name text not null check (length(trim(name)) between 2 and 60 and name !~ '[+0-9]'),
  preference text not null check (preference in ('ANY','SUB_ONLY')),
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  player_id uuid references public.players, created_at timestamptz not null default clock_timestamp(),
  unique(match_id, name)
);
create table public.registrations (
  id uuid primary key default gen_random_uuid(), match_id uuid not null references public.matches,
  player_id uuid not null references public.players, preference text not null check (preference in ('ANY','SUB_ONLY')),
  role text not null default 'WAIT' check (role in ('STARTER','SUB','WAIT','CANCELLED')),
  sub_position integer check (sub_position between 1 and 3), confirmed_at timestamptz not null default clock_timestamp(),
  unique(match_id,player_id), check ((role = 'SUB') = (sub_position is not null))
);
create unique index unique_sub_position on public.registrations(match_id,sub_position) where role = 'SUB';
create table public.attendance (
  match_id uuid not null references public.matches, player_id uuid not null references public.players,
  present boolean, initial boolean not null default false, reviewed boolean not null default false,
  primary key(match_id,player_id), check (not initial or present is true)
);
create table public.substitutions (
  id uuid primary key default gen_random_uuid(), match_id uuid not null references public.matches,
  out_player uuid not null references public.players, in_player uuid not null references public.players,
  second integer not null check (second between 0 and 3600), author uuid not null references public.organizers,
  created_at timestamptz not null default now(), check (out_player <> in_player)
);
create table public.charges (
  id uuid primary key default gen_random_uuid(), match_id uuid not null references public.matches,
  player_id uuid not null references public.players, amount integer not null check (amount >= 0), unique(match_id,player_id)
);
create table public.payments (
  id uuid primary key default gen_random_uuid(), charge_id uuid not null references public.charges,
  amount integer not null check (amount >= 0), author uuid not null references public.organizers,
  created_at timestamptz not null default now(), reversed_at timestamptz, reversed_by uuid references public.organizers
);
create unique index one_active_payment on public.payments(charge_id) where reversed_at is null;
create table public.publications (
  match_id uuid not null references public.matches, version integer not null,
  roster jsonb not null, created_at timestamptz not null default clock_timestamp(), primary key(match_id,version)
);
create table public.audit (
  id bigint generated always as identity primary key, match_id uuid references public.matches,
  actor text not null, action text not null, detail jsonb not null default '{}', created_at timestamptz not null default clock_timestamp()
);
create table public.idempotency (
  actor text not null, key uuid not null, request_hash text not null, result jsonb not null,
  created_at timestamptz not null default now(), primary key(actor,key)
);

-- No acceso directo, ni siquiera para jugadores autenticados: la API de dominio es la RPC.
do $$ declare t text; begin
  foreach t in array array['organizers','players','invitations','player_sessions','matches','guest_requests','registrations','attendance','substitutions','charges','payments','publications','audit','idempotency'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
  end loop;
end $$;

create function public.publish_roster(mid uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v integer;
begin
  update matches set version = version + 1 where id = mid returning version into v;
  insert into publications(match_id,version,roster)
  select mid,v,coalesce(jsonb_agg(jsonb_build_object('player_id',r.player_id,'name',p.name,'role',r.role,'sub_position',r.sub_position) order by r.role,r.sub_position,r.confirmed_at,r.id),'[]')
  from registrations r join players p on p.id=r.player_id where r.match_id=mid and r.role in ('STARTER','SUB');
end $$;

create function public.promote(mid uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare m matches; r registrations; pos integer;
begin
  select * into m from matches where id=mid for update;
  -- Recalcula por orden original: un cambio que acepta titular tiene prioridad
  -- sobre alguien posterior en espera cuando se libera un titular.
  update registrations set role='WAIT',sub_position=null where match_id=mid and role<>'CANCELLED';
  for r in select * from registrations where match_id=mid and role='WAIT' order by confirmed_at,id loop
    if r.preference='ANY' and (select count(*) from registrations where match_id=mid and role='STARTER') < m.starter_limit then
      update registrations set role='STARTER',sub_position=null where id=r.id;
    else
      select s into pos from generate_series(1,m.sub_limit) s where not exists(select 1 from registrations where match_id=mid and role='SUB' and sub_position=s) order by s limit 1;
      if pos is not null then update registrations set role='SUB',sub_position=pos where id=r.id; end if;
    end if;
  end loop;
end $$;

-- Reproduce toda la línea temporal. Retorna tramos y segundos, no asume presencia sin alineación.
create function public.game_minutes(mid uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare active uuid[]; starts jsonb := '{}'::jsonb; totals jsonb := '{}'::jsonb; segments jsonb := '{}'::jsonb; e record; pid uuid; s integer;
begin
  select coalesce(array_agg(player_id),'{}'::uuid[]) into active from attendance where match_id=mid and initial and present;
  if cardinality(active)>14 then raise exception 'Máximo 14 jugadores en cancha'; end if;
  foreach pid in array active loop starts := starts || jsonb_build_object(pid::text,0); end loop;
  for e in select * from substitutions where match_id=mid order by second,created_at,id loop
    if not (e.out_player=any(active)) or e.in_player=any(active) then raise exception 'Evento inválido: quien sale debe estar en cancha y quien entra fuera'; end if;
    if not exists(select 1 from attendance where match_id=mid and player_id=e.in_player and present) then raise exception 'Quien entra debe tener asistencia confirmada'; end if;
    s := (starts->>e.out_player::text)::integer;
    totals := totals || jsonb_build_object(e.out_player::text,coalesce((totals->>e.out_player::text)::integer,0)+e.second-s);
    segments := segments || jsonb_build_object(e.out_player::text,coalesce(segments->e.out_player::text,'[]'::jsonb) || jsonb_build_array(jsonb_build_array(s,e.second)));
    active := array_append(array_remove(active,e.out_player),e.in_player);
    starts := starts || jsonb_build_object(e.in_player::text,e.second);
  end loop;
  foreach pid in array active loop
    s := (starts->>pid::text)::integer;
    totals := totals || jsonb_build_object(pid::text,coalesce((totals->>pid::text)::integer,0)+3600-s);
    segments := segments || jsonb_build_object(pid::text,coalesce(segments->pid::text,'[]'::jsonb) || jsonb_build_array(jsonb_build_array(s,3600)));
  end loop;
  return jsonb_build_object('seconds',totals,'segments',segments);
end $$;

create function public.match_view(mid uuid, is_org boolean, pid uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare result jsonb; gm jsonb;
begin
  select jsonb_build_object('match',to_jsonb(m)-'created_by',
    'registrations',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'player_id',r.player_id,'name',p.name,'role',r.role,'preference',r.preference,'sub_position',r.sub_position) order by r.confirmed_at,r.id) from registrations r join players p on p.id=r.player_id where r.match_id=mid),'[]'),
    'publication',(select to_jsonb(x) from publications x where x.match_id=mid order by version desc limit 1),
    'me',pid,'organizer',is_org) into result from matches m where m.id=mid;
  if is_org then
    gm := game_minutes(mid);
    result := result || jsonb_build_object(
      'players',coalesce((select jsonb_agg(to_jsonb(p) order by name) from players p),'[]'),
      'invitations',coalesce((select jsonb_agg(to_jsonb(i)-'token_hash' order by created_at desc) from invitations i),'[]'),
      'requests',coalesce((select jsonb_agg(to_jsonb(g) order by created_at) from guest_requests g where match_id=mid),'[]'),
      'attendance',coalesce((select jsonb_agg(to_jsonb(a)) from attendance a where match_id=mid),'[]'),
      'events',coalesce((select jsonb_agg(to_jsonb(e) order by second,created_at,id) from substitutions e where match_id=mid),'[]'),
      'minutes',gm,
      'charges',coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('payment_id',pay.id,'paid',pay.amount)) from charges c left join payments pay on pay.charge_id=c.id and pay.reversed_at is null where c.match_id=mid),'[]'),
      'audit',coalesce((select jsonb_agg(to_jsonb(a) order by id desc) from audit a where match_id=mid),'[]'));
  end if;
  return result;
end $$;

create function public.app_rpc(action text, mid uuid default null, args jsonb default '{}', session_token text default null, request_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  org boolean; uid uuid := auth.uid(); pid uuid; v_actor text; m matches; inv invitations; r registrations; target registrations;
  token text; res jsonb; old idempotency; reqhash text; v uuid; n integer; idx integer; amount integer; rec record;
begin
  select exists(select 1 from organizers where user_id=uid) into org;
  if session_token is not null then
    select s.player_id into pid from player_sessions s join invitations i on i.id=s.invitation_id
    where s.token_hash=encode(digest(session_token,'sha256'),'hex') and s.revoked_at is null and i.revoked_at is null and s.expires_at>clock_timestamp();
  end if;
  v_actor := case when org then 'org:'||uid::text when pid is not null then 'player:'||pid::text else 'public:'||coalesce(mid::text,'global') end;
  if action='list' then
    if not org then raise exception 'Solo organizadores'; end if;
    return jsonb_build_object('matches',coalesce((select jsonb_agg(to_jsonb(x) order by starts_at desc) from matches x),'[]'));
  end if;
  if action not in ('view','guest','redeem','register','cancel') and not org then raise exception 'Solo organizadores'; end if;
  if action in ('register','cancel') and not org and pid is null then raise exception 'Identifícate con tu invitación personal'; end if;
  if action <> 'view' and request_key is null then raise exception 'Falta clave de idempotencia'; end if;
  -- Serializa también acciones sin partido (creación, canje e invitaciones).
  if mid is not null then
    select * into m from matches where id=mid for update;
    if not found then raise exception 'Partido inexistente'; end if;
    if m.status='ABIERTO' and clock_timestamp()>=m.locks_at then
      update matches set status='CERRADO_CANDADO' where id=mid;
      perform publish_roster(mid);
      insert into audit(match_id,actor,action) values(mid,'server','candado');
      select * into m from matches where id=mid;
    end if;
  else
    perform pg_advisory_xact_lock(7183421);
  end if;
  if action='view' then
    if mid is null then raise exception 'Falta partido'; end if;
    return match_view(mid,org,pid);
  end if;
  reqhash := encode(digest(action||coalesce(mid::text,'')||args::text,'sha256'),'hex');
  select * into old from idempotency where idempotency.actor=v_actor and key=request_key;
  if found then
    if old.request_hash<>reqhash then raise exception 'Clave reutilizada con datos distintos'; end if;
    return old.result;
  end if;

  case action
  when 'create' then
    insert into matches(title,location,starts_at,locks_at,cost,sub_limit,created_by)
    values(left(trim(args->>'title'),100),left(trim(args->>'location'),160),(args->>'starts_at')::timestamptz,(args->>'locks_at')::timestamptz,(args->>'cost')::integer,coalesce((args->>'sub_limit')::integer,2),uid) returning id into mid;
    res := jsonb_build_object('id',mid);
  when 'player' then
    insert into players(name) values(trim(args->>'name')) returning id into v;
    res := jsonb_build_object('player_id',v);
  when 'invite' then
    token := args->>'token';
    if length(token)<40 then raise exception 'Token inseguro'; end if;
    insert into invitations(player_id,token_hash) values((args->>'player_id')::uuid,encode(digest(token,'sha256'),'hex')) returning id into v;
    res := jsonb_build_object('invitation_id',v);
  when 'revoke' then
    update invitations set revoked_at=clock_timestamp() where id=(args->>'invitation_id')::uuid;
    res := jsonb_build_object('ok',true);
  when 'redeem' then
    select * into inv from invitations where token_hash=encode(digest(args->>'invitation','sha256'),'hex') and revoked_at is null for update;
    if not found then raise exception 'Invitación inválida o revocada. Solicita otra al organizador'; end if;
    token := args->>'new_session';
    if length(token)<40 then raise exception 'Token inseguro'; end if;
    insert into player_sessions(player_id,invitation_id,token_hash) values(inv.player_id,inv.id,encode(digest(token,'sha256'),'hex'));
    res := jsonb_build_object('ok',true);
  when 'guest' then
    if m.status not in ('ABIERTO','CERRADO_CANDADO') then raise exception 'El juego ya inició. Solicitudes de reemplazo cerradas'; end if;
    insert into guest_requests(match_id,name,preference) values(mid,trim(args->>'name'),args->>'preference') returning id into v;
    res := jsonb_build_object('ok',true,'request_id',v);
  when 'approve' then
    if m.status not in ('ABIERTO','CERRADO_CANDADO') then raise exception 'El juego ya inició: registro de reemplazos cerrado'; end if;
    select * into rec from guest_requests where id=(args->>'request_id')::uuid and match_id=mid and status='PENDING' for update;
    if not found then raise exception 'Solicitud no pendiente'; end if;
    if args->>'player_id' is not null and args->>'player_id'<>'' then
      v := (args->>'player_id')::uuid;
    else
      insert into players(name,frequent) values(rec.name,false) returning id into v;
    end if;
    update guest_requests set status='APPROVED',player_id=v where id=rec.id;
    insert into registrations(match_id,player_id,preference) values(mid,v,rec.preference)
    on conflict(match_id,player_id) do update set role='WAIT',sub_position=null,preference=excluded.preference,confirmed_at=clock_timestamp() where registrations.role='CANCELLED';
    if m.status='ABIERTO' then perform promote(mid); end if;
    res := jsonb_build_object('ok',true);
  when 'reject' then
    update guest_requests set status='REJECTED' where id=(args->>'request_id')::uuid and match_id=mid and status='PENDING';
    res := jsonb_build_object('ok',true);
  when 'register' then
    if m.status<>'ABIERTO' then raise exception 'Candado aplicado. Solo el organizador puede aprobar reemplazos'; end if;
    v := case when org then (args->>'player_id')::uuid else pid end;
    insert into registrations(match_id,player_id,preference) values(mid,v,args->>'preference')
    on conflict(match_id,player_id) do update set role='WAIT',sub_position=null,preference=excluded.preference,confirmed_at=clock_timestamp() where registrations.role='CANCELLED';
    perform promote(mid);
    res := jsonb_build_object('ok',true);
  when 'cancel' then
    if m.status not in ('ABIERTO','CERRADO_CANDADO') then raise exception 'El juego ya inició: corrige asistencia, no la convocatoria'; end if;
    if m.status<>'ABIERTO' and not org then raise exception 'Candado aplicado: solicita la baja al organizador'; end if;
    v := case when org then (args->>'player_id')::uuid else pid end;
    update registrations set role='CANCELLED',sub_position=null where match_id=mid and player_id=v;
    -- Aún no inició el juego: una marca preliminar de asistencia no genera deuda.
    delete from attendance where match_id=mid and player_id=v;
    if m.status='ABIERTO' then perform promote(mid); else perform publish_roster(mid); end if;
    res := jsonb_build_object('ok',true);
  when 'replace' then
    if m.status<>'CERRADO_CANDADO' then raise exception 'Los reemplazos oficiales se aprueban después del candado y antes del inicio'; end if;
    select * into r from registrations where match_id=mid and player_id=(args->>'out_player')::uuid and role in ('STARTER','SUB');
    select * into target from registrations where match_id=mid and player_id=(args->>'in_player')::uuid and role='WAIT';
    if r.id is null or target.id is null then raise exception 'Selecciona un confirmado y un jugador elegible en espera'; end if;
    if target.preference='SUB_ONLY' and r.role='STARTER' then raise exception 'El reemplazo solo acepta cambio'; end if;
    update registrations set role='CANCELLED',sub_position=null where id=r.id;
    delete from attendance where match_id=mid and player_id=r.player_id;
    update registrations set role=r.role,sub_position=r.sub_position where id=target.id;
    perform publish_roster(mid);
    res := jsonb_build_object('ok',true);
  when 'fill' then
    if m.status<>'CERRADO_CANDADO' then raise exception 'Solo tras el candado y antes del inicio'; end if;
    select * into r from registrations where match_id=mid and player_id=(args->>'player_id')::uuid and role='WAIT';
    if r.id is null then raise exception 'Debe estar en espera'; end if;
    if args->>'role'='STARTER' and r.preference='ANY' and (select count(*) from registrations where match_id=mid and role='STARTER')<m.starter_limit then
      update registrations set role='STARTER' where id=r.id;
    elsif args->>'role'='SUB' then
      select s into idx from generate_series(1,m.sub_limit) s where not exists(select 1 from registrations where match_id=mid and role='SUB' and sub_position=s) order by s limit 1;
      if idx is null then raise exception 'No hay cupo de cambio'; end if;
      update registrations set role='SUB',sub_position=idx where id=r.id;
    else raise exception 'No hay cupo compatible'; end if;
    perform publish_roster(mid);
    res := jsonb_build_object('ok',true);
  when 'close' then
    if m.status='ABIERTO' then
      update matches set status='CERRADO_CANDADO' where id=mid;
      perform publish_roster(mid);
    end if;
    res := jsonb_build_object('ok',true);
  when 'attendance' then
    if m.charges_fixed or m.status='FINALIZADO' then raise exception 'Asistencia fijada para cobros'; end if;
    v := (args->>'player_id')::uuid;
    if not exists(select 1 from registrations where match_id=mid and player_id=v and role in ('STARTER','SUB')) then raise exception 'Solo participantes confirmados'; end if;
    insert into attendance(match_id,player_id,present,initial,reviewed) values(mid,v,(args->>'present')::boolean,coalesce((args->>'initial')::boolean,false),true)
    on conflict(match_id,player_id) do update set present=excluded.present,initial=excluded.initial,reviewed=true;
    perform game_minutes(mid);
    update matches set game_reviewed=false where id=mid;
    res := jsonb_build_object('ok',true);
  when 'start' then
    if m.status<>'CERRADO_CANDADO' then raise exception 'Cierra la lista antes de iniciar'; end if;
    if not exists(select 1 from attendance where match_id=mid and present and initial) then raise exception 'Confirma asistencia y alineación inicial'; end if;
    update matches set status='EN_CANCHA_COBRO',started_at=clock_timestamp() where id=mid;
    res := jsonb_build_object('ok',true);
  when 'event' then
    if m.status<>'EN_CANCHA_COBRO' then raise exception 'Inicia el partido antes de registrar o corregir eventos'; end if;
    if args->>'event_id' is not null and args->>'event_id'<>'' then
      select * into rec from substitutions where id=(args->>'event_id')::uuid and match_id=mid;
      args := args || jsonb_build_object('before',to_jsonb(rec));
      update substitutions set out_player=(args->>'out_player')::uuid,in_player=(args->>'in_player')::uuid,second=(args->>'second')::integer,author=uid where id=(args->>'event_id')::uuid and match_id=mid returning id into v;
      if not found then raise exception 'Evento inexistente'; end if;
    else
      insert into substitutions(match_id,out_player,in_player,second,author) values(mid,(args->>'out_player')::uuid,(args->>'in_player')::uuid,(args->>'second')::integer,uid) returning id into v;
    end if;
    args := args || jsonb_build_object('event_id',v);
    perform game_minutes(mid);
    update matches set game_reviewed=false where id=mid;
    res := jsonb_build_object('ok',true);
  when 'delete_event' then
    if m.status<>'EN_CANCHA_COBRO' then raise exception 'Registro cerrado'; end if;
    delete from substitutions where id=(args->>'event_id')::uuid and match_id=mid returning * into rec;
    if not found then raise exception 'Evento inexistente'; end if;
    args := args || jsonb_build_object('before',to_jsonb(rec));
    perform game_minutes(mid);
    update matches set game_reviewed=false where id=mid;
    res := jsonb_build_object('ok',true);
  when 'review' then
    if m.status<>'EN_CANCHA_COBRO' then raise exception 'Inicia el juego'; end if;
    if exists(select 1 from registrations reg left join attendance a on a.match_id=reg.match_id and a.player_id=reg.player_id where reg.match_id=mid and reg.role in ('STARTER','SUB') and (a.present is null or not coalesce(a.reviewed,false))) then raise exception 'Revisa la asistencia de todos los confirmados'; end if;
    perform game_minutes(mid);
    update matches set game_reviewed=true where id=mid;
    res := jsonb_build_object('ok',true);
  when 'fix_charges' then
    if not m.game_reviewed then raise exception 'Revisa primero el registro y la asistencia'; end if;
    if m.charges_fixed then res := jsonb_build_object('ok',true);
    else
      select count(*) into n from attendance where match_id=mid and present;
      if n=0 then raise exception 'No hay asistentes'; end if;
      idx := 0;
      for rec in select player_id from attendance where match_id=mid and present order by player_id loop
        amount := m.cost/n + case when idx < m.cost%n then 1 else 0 end;
        insert into charges(match_id,player_id,amount) values(mid,rec.player_id,amount);
        idx := idx+1;
      end loop;
      update matches set charges_fixed=true where id=mid;
      res := jsonb_build_object('ok',true);
    end if;
  when 'pay' then
    select * into rec from charges where id=(args->>'charge_id')::uuid and match_id=mid for update;
    if not found then raise exception 'Cargo inexistente'; end if;
    insert into payments(charge_id,amount,author) values(rec.id,rec.amount,uid) on conflict(charge_id) where reversed_at is null do nothing;
    res := jsonb_build_object('ok',true);
  when 'reverse_payment' then
    update payments set reversed_at=clock_timestamp(),reversed_by=uid where id=(args->>'payment_id')::uuid and reversed_at is null and charge_id in(select id from charges where match_id=mid);
    res := jsonb_build_object('ok',true);
  when 'finalize' then
    if m.status<>'EN_CANCHA_COBRO' or not m.game_reviewed or not m.charges_fixed then raise exception 'Revisa registro y fija cargos antes de finalizar'; end if;
    update matches set status='FINALIZADO' where id=mid;
    res := jsonb_build_object('ok',true);
  else raise exception 'Operación desconocida';
  end case;
  insert into audit(match_id,actor,action,detail) values(mid,v_actor,action,(args-'token'-'invitation'-'new_session') || jsonb_build_object('request_key',request_key));
  insert into idempotency(actor,key,request_hash,result) values(v_actor,request_key,reqhash,res);
  return res;
end $$;

revoke all on function public.publish_roster(uuid) from public,anon,authenticated;
revoke all on function public.promote(uuid) from public,anon,authenticated;
revoke all on function public.game_minutes(uuid) from public,anon,authenticated;
revoke all on function public.match_view(uuid,boolean,uuid) from public,anon,authenticated;
revoke all on function public.app_rpc(text,uuid,jsonb,text,uuid) from public;
grant execute on function public.app_rpc(text,uuid,jsonb,text,uuid) to anon,authenticated;
