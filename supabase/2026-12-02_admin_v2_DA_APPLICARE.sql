-- Admin v2 (02/12/2026) - BOZZA: NON ancora applicata, serve il via di Filippo.
-- Cosa fa: 1) tabella degli amministratori (id, non email) 2) registro degli accessi admin
--          3) funzioni get_admin_overview / get_admin_users / admin_reveal_email / get_admin_reports
--          4) get_admin_dashboard (vecchia, usata dalle app gia' installate) controlla gli id e maschera i dati
--          5) pulizia automatica: registro admin e segnalazioni oltre 12 mesi (come scritto in privacy).
-- Non modifica nessun dato esistente. Backup della funzione attuale: _backup_prima_admin_v2/get_admin_dashboard.sql
-- Per tornare indietro: ricreare la vecchia get_admin_dashboard dal backup e (se serve) drop delle nuove funzioni/tabelle.

-- 1) Amministratori (solo funzioni: nessun client puo' leggere o scrivere queste tabelle)
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;

-- 2) Registro degli accessi (chi, cosa, quando; mai il testo cercato ne' i dati visti)
create table if not exists public.admin_access_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null,
  action text not null,
  target_id uuid,
  detail text,
  created_at timestamptz not null default now()
);
alter table public.admin_access_log enable row level security;
revoke all on public.admin_access_log from anon, authenticated;
create index if not exists admin_access_log_created_idx on public.admin_access_log (created_at);

-- I due amministratori di oggi (id presi dalle email confermate, una volta sola)
insert into public.admin_users (user_id)
select u.id from auth.users u
where lower(u.email) in ('pippo.bonino@gmail.com', 'vdilas4@gmail.com') and u.email_confirmed_at is not null
on conflict do nothing;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated;

create or replace function public.admin_log(p_action text, p_target uuid default null, p_detail text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.admin_access_log (admin_id, action, target_id, detail)
  values (auth.uid(), p_action, p_target, left(p_detail, 200));
$$;
revoke all on function public.admin_log(text, uuid, text) from public, anon, authenticated;

-- Tipo di dispositivo ricavato dai dispositivi delle notifiche (c'e' solo per chi ha dato il permesso)
create or replace function public.admin_platform_of(p_endpoint text, p_ua text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_ua = 'seeva-app-ios' then 'iPhone (app)'
    when p_ua = 'seeva-app-android' then 'Android (app)'
    when p_endpoint like 'https://web.push.apple.com/%' then 'iPhone (web)'
    when p_endpoint like 'https://fcm.googleapis.com/%' then 'Chrome / Android (web)'
    else 'Altro (web)' end;
$$;
revoke all on function public.admin_platform_of(text, text) from public, anon, authenticated;

-- 3a) Contatori
create or replace function public.get_admin_overview()
returns json language plpgsql security definer set search_path = public, auth as $$
declare v_ph uuid := '00000000-0000-0000-0000-000000000001';
begin
  if not public.is_admin() then return json_build_object('authorized', false); end if;
  perform public.admin_log('overview');
  return json_build_object(
    'authorized', true,
    'generatedAt', now(),
    'totals', json_build_object(
      'accounts', (select count(*) from public.accounts where id <> v_ph),
      'withPush', (select count(distinct account_id) from public.push_subscriptions where account_id <> v_ph),
      'events', (select count(*) from public.events),
      'responses', (select count(*) from public.participants)),
    'active', json_build_object(
      'd7',  (select count(*) from public.accounts a join auth.users u on u.id = a.id where a.id <> v_ph and u.last_sign_in_at > now() - interval '7 days'),
      'd30', (select count(*) from public.accounts a join auth.users u on u.id = a.id where a.id <> v_ph and u.last_sign_in_at > now() - interval '30 days')),
    'byMethod', (select coalesce(json_object_agg(provider, n), '{}'::json) from (
      select i.provider, count(distinct i.user_id) n from auth.identities i join public.accounts a on a.id = i.user_id where a.id <> v_ph group by i.provider) t),
    'byPlatform', (select coalesce(json_object_agg(p, n), '{}'::json) from (
      select public.admin_platform_of(ps.endpoint, ps.user_agent) p, count(distinct ps.account_id) n from public.push_subscriptions ps where ps.account_id <> v_ph group by 1) t),
    'byLang', (select coalesce(json_object_agg(l, n), '{}'::json) from (
      select coalesce(lang, '?') l, count(*) n from public.accounts where id <> v_ph group by 1) t),
    'reports', json_build_object('total', (select count(*) from public.problem_reports),
                                 'last30', (select count(*) from public.problem_reports where created_at > now() - interval '30 days'))
  );
end $$;

-- 3b) Elenco utenti: ricerca e filtri, 50 per volta; cognome ridotto a iniziale, email mascherata
create or replace function public.get_admin_users(
  p_search text default null, p_method text default null, p_platform text default null,
  p_lang text default null, p_active int default null, p_limit int default 50, p_offset int default 0)
returns json language plpgsql security definer set search_path = public, auth as $$
declare
  v_ph uuid := '00000000-0000-0000-0000-000000000001';
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_off int := greatest(coalesce(p_offset, 0), 0);
  v_s text := nullif(trim(coalesce(p_search, '')), '');
  v_like text;
  v_result json;
begin
  if not public.is_admin() then return json_build_object('authorized', false); end if;
  perform public.admin_log('users_list', null,
    concat_ws(',', case when v_s is not null then 'ricerca' end, case when p_method is not null then 'metodo' end,
              case when p_platform is not null then 'piattaforma' end, case when p_lang is not null then 'lingua' end,
              case when p_active is not null then 'attivi' end));
  v_like := case when v_s is null then null else '%' || replace(replace(replace(v_s, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  select json_build_object('authorized', true, 'total', coalesce(max(t.total), 0),
    'users', coalesce(json_agg(json_build_object(
      'id', t.id, 'username', t.username, 'nome', t.nome,
      'cognomeIniziale', case when coalesce(t.cognome, '') = '' then null else left(t.cognome, 1) || '.' end,
      'emailMascherata', case when t.email is null then null else left(split_part(t.email, '@', 1), 1) || '***@' || split_part(t.email, '@', 2) end,
      'createdAt', t.created_at, 'lastSignInAt', t.last_sign_in_at, 'lang', t.lang,
      'methods', t.methods, 'platforms', t.platforms,
      'eventsCreated', t.ev_created, 'eventsResponded', t.ev_responded, 'eventsInvited', t.ev_invited,
      'lastResponseAt', t.last_resp) order by t.created_at desc), '[]'::json))
  into v_result
  from (
    select f.*, count(*) over () as total from (
      select a.id, a.username, a.nome, a.cognome, a.email, a.created_at, a.lang, u.last_sign_in_at,
        coalesce((select array_agg(distinct i.provider order by i.provider) from auth.identities i where i.user_id = a.id), '{}') as methods,
        coalesce((select array_agg(distinct public.admin_platform_of(ps.endpoint, ps.user_agent)) from public.push_subscriptions ps where ps.account_id = a.id), '{}') as platforms,
        (select count(*) from public.events e where e.created_by_account_id = a.id) as ev_created,
        (select count(distinct p.event_id) from public.participants p where p.account_id = a.id) as ev_responded,
        (select count(*) from public.event_invitees ei where ei.account_id = a.id) as ev_invited,
        (select max(p.created_at) from public.participants p where p.account_id = a.id) as last_resp
      from public.accounts a left join auth.users u on u.id = a.id
      where a.id <> v_ph
    ) f
    where (v_like is null or f.username ilike v_like or f.nome ilike v_like or f.cognome ilike v_like or f.email ilike v_like)
      and (p_method is null or p_method = any (f.methods))
      and (p_platform is null or p_platform = any (f.platforms))
      and (p_lang is null or f.lang = p_lang)
      and (p_active is null or f.last_sign_in_at > now() - make_interval(days => p_active))
    order by f.created_at desc
    limit v_limit offset v_off
  ) t;
  return v_result;
end $$;

-- 3c) "Mostra email": una persona alla volta, scrive nel registro
create or replace function public.admin_reveal_email(p_user_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  if not public.is_admin() then return json_build_object('authorized', false); end if;
  select email into v_email from public.accounts where id = p_user_id and id <> '00000000-0000-0000-0000-000000000001';
  perform public.admin_log('reveal_email', p_user_id);
  return json_build_object('authorized', true, 'email', v_email);
end $$;

-- 3d) Segnalazioni (problem_reports): nessun client le puo' leggere, solo gli admin da qui
create or replace function public.get_admin_reports(p_limit int default 50, p_offset int default 0, p_tipo text default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_off int := greatest(coalesce(p_offset, 0), 0); v_result json;
begin
  if not public.is_admin() then return json_build_object('authorized', false); end if;
  perform public.admin_log('reports_list');
  select json_build_object('authorized', true, 'total', coalesce(max(t.total), 0),
    'reports', coalesce(json_agg(json_build_object('id', t.id, 'createdAt', t.created_at, 'tipo', t.tipo, 'username', t.username,
      'message', left(t.message, 2000), 'pageUrl', t.page_url, 'userAgent', left(t.user_agent, 120)) order by t.created_at desc), '[]'::json))
  into v_result
  from (select r.*, count(*) over () as total from public.problem_reports r
        where (p_tipo is null or r.tipo = p_tipo) order by r.created_at desc limit v_limit offset v_off) t;
  return v_result;
end $$;

-- 4) La vecchia funzione (ancora chiamata dalle app gia' installate): ora controlla gli id e NON restituisce piu' email/cognome in chiaro
create or replace function public.get_admin_dashboard()
returns json language plpgsql security definer set search_path to 'public' as $function$
declare v_placeholder_id uuid := '00000000-0000-0000-0000-000000000001';
begin
  if not public.is_admin() then return json_build_object('authorized', false); end if;
  perform public.admin_log('dashboard_vecchia');
  return json_build_object(
    'authorized', true, 'generatedAt', now(),
    'totals', json_build_object(
      'accounts', (select count(*) from public.accounts where id <> v_placeholder_id),
      'withApp', (select count(distinct account_id) from public.push_subscriptions where account_id <> v_placeholder_id),
      'events', (select count(*) from public.events), 'responses', (select count(*) from public.participants)),
    'users', (select coalesce(json_agg(row_to_json(t)), '[]'::json) from (
      select a.id, a.username, a.nome,
        case when coalesce(a.cognome, '') = '' then null else left(a.cognome, 1) || '.' end as cognome,
        case when a.email is null then null else left(split_part(a.email, '@', 1), 1) || '***@' || split_part(a.email, '@', 2) end as email,
        a.created_at as "createdAt",
        exists(select 1 from public.push_subscriptions ps where ps.account_id = a.id) as "hasApp",
        (select count(*) from public.push_subscriptions ps where ps.account_id = a.id) as "pushDevices",
        (select count(*) from public.events e where e.created_by_account_id = a.id) as "eventsCreated",
        (select count(distinct p.event_id) from public.participants p where p.account_id = a.id) as "eventsResponded",
        (select count(*) from public.event_invitees ei where ei.account_id = a.id) as "eventsInvited",
        (select max(p.created_at) from public.participants p where p.account_id = a.id) as "lastResponseAt"
      from public.accounts a where a.id <> v_placeholder_id order by a.created_at desc) t));
end $function$;

-- Permessi: solo utenti collegati possono chiamarle (e dentro controllano is_admin)
revoke all on function public.get_admin_overview() from public, anon;
revoke all on function public.get_admin_users(text, text, text, text, int, int, int) from public, anon;
revoke all on function public.admin_reveal_email(uuid) from public, anon;
revoke all on function public.get_admin_reports(int, int, text) from public, anon;
grant execute on function public.get_admin_overview() to authenticated;
grant execute on function public.get_admin_users(text, text, text, text, int, int, int) to authenticated;
grant execute on function public.admin_reveal_email(uuid) to authenticated;
grant execute on function public.get_admin_reports(int, int, text) to authenticated;

-- 5) Pulizia settimanale (12 mesi): oggi nulla da cancellare (segnalazioni dal 24/08/2026)
select cron.schedule('purge-admin-access-log', '30 3 * * 0', $$delete from public.admin_access_log where created_at < now() - interval '12 months'$$);
select cron.schedule('purge-old-problem-reports', '40 3 * * 0', $$delete from public.problem_reports where created_at < now() - interval '12 months'$$);
