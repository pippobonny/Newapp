-- seeva: numero di telefono degli account (Fil, 2026-12-30)
-- APPLICATO il 30/12/2026 (Apple ok, Google non stava revisionando; backup in schema backup_20261230).
-- Cosa fa: aggiunge una tabella con il numero (in chiaro, protetto), due funzioni (salva il mio numero / leggi il mio numero)
-- e, se due account dichiarano lo stesso numero, scrive una segnalazione in problem_reports (la stessa che Fil legge gia').
-- La vecchia app non e' toccata: il numero e' facoltativo lato database.
-- Verificato: accounts.id = auth.uid() (vedi get_own_account).

create table if not exists public.account_phones (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  phone      text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  status     text not null default 'non_confermato' check (status in ('non_confermato', 'confermato', 'in_contestazione')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists account_phones_phone_idx on public.account_phones (phone);

alter table public.account_phones enable row level security;
revoke all on public.account_phones from anon, authenticated;
grant select on public.account_phones to authenticated;
drop policy if exists "il proprietario vede il suo numero" on public.account_phones;
create policy "il proprietario vede il suo numero" on public.account_phones
  for select to authenticated using (account_id = auth.uid());
-- nessuna policy di scrittura: si scrive solo da set_my_phone (security definer)

create or replace function public.set_my_phone(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  other_id uuid;
  other_email text;
  me_username text;
  is_conflict boolean := false;
  masked text := '';
begin
  if me is null then raise exception 'non autenticato'; end if;
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'numero non valido'; end if;

  select ap.account_id, a.email into other_id, other_email
    from public.account_phones ap join public.accounts a on a.id = ap.account_id
   where ap.phone = p_phone and ap.account_id <> me
   limit 1;
  is_conflict := other_id is not null;

  insert into public.account_phones (account_id, phone, status)
  values (me, p_phone, case when is_conflict then 'in_contestazione' else 'non_confermato' end)
  on conflict (account_id) do update
    set phone = excluded.phone, status = excluded.status, updated_at = now();

  if is_conflict then
    update public.account_phones set status = 'in_contestazione', updated_at = now() where account_id = other_id;
    select username into me_username from public.accounts where id = me;
    insert into public.problem_reports (message, username, account_id, tipo)
    values ('NUMERO DOPPIO ' || p_phone || ': lo hanno dichiarato due account. Nuovo: ' || coalesce(me_username, me::text)
            || ' (' || me::text || ') - gia'' presente: ' || other_id::text || '. Da controllare e, se serve, fondere.',
            me_username, me, 'telefono_doppio');
    masked := left(split_part(other_email, '@', 1), 1) || '***@' || split_part(other_email, '@', 2);
  end if;

  return jsonb_build_object('status', case when is_conflict then 'conflict' else 'ok' end, 'masked_email', masked);
end;
$$;

create or replace function public.get_my_phone()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce((select jsonb_build_object('phone', phone, 'status', status) from public.account_phones where account_id = auth.uid()), '{}'::jsonb);
$$;

revoke all on function public.set_my_phone(text) from public, anon;
revoke all on function public.get_my_phone() from public, anon;
grant execute on function public.set_my_phone(text) to authenticated;
grant execute on function public.get_my_phone() to authenticated;


-- ===== Solo per amministratori (Fil, Virgi): collegare i numeri agli account dalla schermata "Collega numeri" =====
create or replace function public.admin_phone_accounts()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'non autorizzato'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'username', a.username, 'nome', a.nome, 'cognome', a.cognome,
                                        'avatar', a.avatar_url, 'phone', p.phone, 'status', p.status) order by lower(a.username))
      from public.accounts a left join public.account_phones p on p.account_id = a.id
     where a.id <> '00000000-0000-0000-0000-000000000001'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_set_phone(p_account uuid, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare other_username text;
begin
  if not public.is_admin() then raise exception 'non autorizzato'; end if;
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'numero non valido'; end if;
  if not exists (select 1 from public.accounts where id = p_account) then raise exception 'account inesistente'; end if;
  select a.username into other_username
    from public.account_phones ap join public.accounts a on a.id = ap.account_id
   where ap.phone = p_phone and ap.account_id <> p_account limit 1;
  if other_username is not null then
    return jsonb_build_object('status', 'conflict', 'other_username', other_username);
  end if;
  insert into public.account_phones (account_id, phone, status) values (p_account, p_phone, 'confermato')
  on conflict (account_id) do update set phone = excluded.phone, status = 'confermato', updated_at = now();
  return jsonb_build_object('status', 'ok');
end;
$$;

revoke all on function public.admin_phone_accounts() from public, anon;
revoke all on function public.admin_set_phone(uuid, text) from public, anon;
grant execute on function public.admin_phone_accounts() to authenticated;
grant execute on function public.admin_set_phone(uuid, text) to authenticated;

-- Dopo: alzare PHONE_FEATURE a true in data.js (nell'app nuova) e pubblicare.
-- Prossimo passo (non incluso): funzione "trova i miei contatti" con limiti di richieste, e punteggio di fiducia.
