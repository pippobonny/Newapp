-- Fase 2 (02/12/2026): 1) chi ha iniziato con Apple/Google e non ha finito il profilo
--                      2) controllo dei 14 anni anche lato server per Google e Apple.
-- Non modifica nessun dato esistente. Backup della versione precedente: _backup_prima_fase2/

-- 1) Quale accesso ha iniziato un utente che NON ha ancora un profilo (solo per le funzioni online, service_role).
create or replace function public.incomplete_signup_provider(p_email text)
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select i.provider
  from auth.users u
  join auth.identities i on i.user_id = u.id
  where lower(u.email) = lower(trim(coalesce(p_email, '')))
    and not exists (select 1 from public.accounts a where a.id = u.id)
  order by (i.provider = 'email'), i.created_at
  limit 1;
$$;
revoke all on function public.incomplete_signup_provider(text) from public, anon, authenticated;
grant execute on function public.incomplete_signup_provider(text) to service_role;

-- 2) complete_google_profile (usata da Google e Apple): stesse regole di create-account.
create or replace function public.complete_google_profile(p_username text, p_nome text, p_cognome text, p_data_nascita date, p_avatar_url text default null)
returns json
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_email text;
begin
  if auth.uid() is null then
    raise exception 'Devi accedere con Google prima di completare il profilo';
  end if;
  if exists (select 1 from public.accounts where id = auth.uid()) then
    raise exception 'Profilo già esistente per questo account';
  end if;
  if p_username is null or trim(p_username) = '' then
    raise exception 'Il nome utente è obbligatorio';
  end if;
  if exists (select 1 from public.accounts where lower(username) = lower(p_username)) then
    raise exception 'Questo nome utente è già in uso';
  end if;
  if p_data_nascita is null then
    raise exception 'La data di nascita è obbligatoria';
  end if;
  if p_data_nascita < date '1900-01-01' or p_data_nascita > current_date then
    raise exception 'Controlla la data di nascita.';
  end if;
  if p_data_nascita > (current_date - interval '14 years')::date then
    raise exception 'Per registrarti a seeva devi avere almeno 14 anni.';
  end if;

  select email into v_email from auth.users where id = auth.uid();

  insert into public.accounts (id, nome, cognome, username, email, data_nascita, avatar_url)
  values (auth.uid(), p_nome, p_cognome, trim(p_username), v_email, p_data_nascita, p_avatar_url);

  return json_build_object('id', auth.uid(), 'username', trim(p_username), 'avatarUrl', p_avatar_url);
end;
$function$;
