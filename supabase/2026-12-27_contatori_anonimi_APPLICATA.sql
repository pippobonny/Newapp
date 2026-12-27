-- Contatori anonimi dei passi (27/12/2026) - APPLICATA il 27/12/2026 su Supabase (migrazione "contatori_anonimi_passi") con il via di Filippo.
-- Scopo: capire dove la gente si ferma (link aperto -> risposta -> profilo; iscrizione iniziata -> finita ->
--        primo evento) SENZA sapere chi e'.
-- Cosa si salva: SOLO "giorno + nome del passo + tipo di dispositivo (iphone/android/web) + quante volte".
-- Cosa NON si salva: nessun account, nessun indirizzo IP, nessun id di evento o di dispositivo, nessun orario
--                    preciso (solo il giorno). Non si puo' risalire a una persona.
-- Non modifica nessuna tabella o funzione esistente (solo cose nuove).
-- Per tornare indietro: vedi ROLLBACK in fondo.

-- 1) Tabella dei conteggi (nessun client la legge o la scrive direttamente: solo le funzioni qui sotto)
create table if not exists public.app_steps (
  day date not null,
  step text not null,
  platform text not null,
  n bigint not null default 0,
  primary key (day, step, platform)
);
alter table public.app_steps enable row level security;
revoke all on public.app_steps from anon, authenticated;

-- 2) Scrive un conteggio. Accetta solo i nomi di passo dell'elenco: qualsiasi altro testo viene ignorato.
create or replace function public.track_step(p_step text, p_platform text)
returns void language plpgsql security definer set search_path = public as $$
declare v_platform text := case when p_platform in ('ios', 'android') then p_platform else 'web' end;
begin
  if p_step is null or p_step not in (
    'session_start',
    'invite_opened', 'invite_answered', 'invite_profile_tapped',
    'signup_shown', 'signup_started', 'signup_done',
    'home_first_shown', 'home_first_create_tap',
    'create_opened', 'event_created', 'created_share_wa', 'created_share_other',
    'push_prompt_shown', 'push_enabled', 'push_skipped'
  ) then
    return;
  end if;
  insert into public.app_steps (day, step, platform, n)
  values ((now() at time zone 'Europe/Rome')::date, p_step, v_platform, 1)
  on conflict (day, step, platform) do update set n = public.app_steps.n + 1;
end $$;
revoke all on function public.track_step(text, text) from public;
grant execute on function public.track_step(text, text) to anon, authenticated;

-- 3) Lettura per gli amministratori (stesso controllo del pannello admin)
create or replace function public.admin_app_steps(p_days int default 30)
returns table(day date, step text, platform text, n bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then return; end if;
  return query
    select s.day, s.step, s.platform, s.n from public.app_steps s
    where s.day >= (now() at time zone 'Europe/Rome')::date - greatest(1, least(p_days, 400))
    order by s.day desc, s.step, s.platform;
end $$;
revoke all on function public.admin_app_steps(int) from public, anon;
grant execute on function public.admin_app_steps(int) to authenticated;

-- 4) Pulizia: i conteggi si tengono 13 mesi (da richiamare a mano o con la pulizia automatica gia' esistente)
create or replace function public.purge_old_app_steps()
returns void language sql security definer set search_path = public as $$
  delete from public.app_steps where day < (now() at time zone 'Europe/Rome')::date - 400;
$$;
revoke all on function public.purge_old_app_steps() from public, anon, authenticated;

-- Per leggere i numeri da SQL (esempio): somma ultimi 30 giorni per passo
--   select step, platform, sum(n) from public.app_steps where day > current_date - 30 group by 1,2 order by 1,2;

-- ROLLBACK:
--   drop function if exists public.track_step(text, text);
--   drop function if exists public.admin_app_steps(int);
--   drop function if exists public.purge_old_app_steps();
--   drop table if exists public.app_steps;
