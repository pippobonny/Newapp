-- seeva: numero di telefono degli account (Fil, 2026-12-30)
-- NON ANCORA ESEGUITO. Da applicare solo DOPO la revisione di Apple/Google e dopo il backup, con il via libera di Fil.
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

-- Dopo: alzare PHONE_FEATURE a true in data.js (nell'app nuova) e pubblicare.
-- Prossimo passo (non incluso): funzione "trova i miei contatti" con limiti di richieste, e punteggio di fiducia.
