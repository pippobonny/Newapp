-- Doppioni e collegamento invitato <-> profilo (ramo "doppioni", 2026-12-28). APPLICATO su Supabase il 2026-12-28 (ok Fil), con in piu revoke da anon.
-- Solo funzioni NUOVE (nessuna tabella cambiata, nessuna funzione vecchia toccata: le app vecchie continuano a funzionare).
--  1) suggest_pending_invites: per chi e' loggato, gli inviti ancora "solo nome" che portano il suo nome (username, nome, nome+cognome).
--  2) claim_my_invitee: "Si', sono io": collega l'invitato (e la sua risposta) al profilo, con gli stessi controlli di (2).
--  3) organizer_link_invitee: chi organizza collega un invitato "solo nome" (es. "Miki") a un profilo (es. Michela Molino).
-- Rollback: drop function public.suggest_pending_invites(),
--           public.claim_my_invitee(uuid), public.organizer_link_invitee(uuid,uuid);

create or replace function public.suggest_pending_invites()
returns table(invitee_id uuid, invitee_name text, event_id uuid, event_name text, organizer_name text)
language plpgsql security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); v_u text; v_n text; v_nc text; v_first text;
begin
  if v_uid is null then return; end if;
  select lower(a.username), lower(trim(coalesce(a.nome, ''))), lower(trim(coalesce(a.nome, '') || ' ' || coalesce(a.cognome, '')))
    into v_u, v_n, v_nc from public.accounts a where a.id = v_uid;
  if v_u is null then return; end if;
  v_first := split_part(v_n, ' ', 1);
  return query
  select i.id, i.name, e.id, e.name, e.created_by
  from public.event_invitees i join public.events e on e.id = i.event_id
  where i.account_id is null
    and lower(i.name) in (v_u, v_n, v_nc, v_first)
    and e.cancelled_at is null
    and e.created_by_account_id is distinct from v_uid
    and e.created_at > now() - interval '120 days'
    and not exists (select 1 from public.event_invitees j where j.event_id = e.id and j.account_id = v_uid)
  order by e.created_at desc
  limit 10;
end $$;

create or replace function public.claim_my_invitee(p_invitee_id uuid)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); v_username text; v_n text; v_nc text; v_inv record; v_new_name text;
begin
  if v_uid is null then raise exception 'Serve un accesso'; end if;
  select username, lower(trim(coalesce(nome, ''))), lower(trim(coalesce(nome, '') || ' ' || coalesce(cognome, '')))
    into v_username, v_n, v_nc from public.accounts where id = v_uid;
  select * into v_inv from public.event_invitees where id = p_invitee_id;
  if v_inv.id is null then raise exception 'Invito non trovato'; end if;
  if v_inv.account_id is not null then raise exception 'Questo invito è già collegato a un profilo'; end if;
  if lower(v_inv.name) not in (lower(v_username), v_n, v_nc, split_part(v_n, ' ', 1)) then
    raise exception 'Questo invito non porta il tuo nome';
  end if;
  if exists (select 1 from public.event_invitees j where j.event_id = v_inv.event_id and j.account_id = v_uid) then
    raise exception 'Sei già in questo evento';
  end if;
  v_new_name := case when exists (select 1 from public.event_invitees x where x.event_id = v_inv.event_id and lower(x.name) = lower(v_username) and x.id <> v_inv.id)
                     then v_inv.name else v_username end;
  update public.event_invitees set account_id = v_uid, name = v_new_name, claimed_at = coalesce(claimed_at, now()) where id = v_inv.id;
  update public.participants set account_id = v_uid, name = v_new_name
   where id = (select p.id from public.participants p where p.event_id = v_inv.event_id and p.account_id is null and lower(p.name) = lower(v_inv.name) limit 1)
     and not exists (select 1 from public.participants q where q.event_id = v_inv.event_id and q.account_id = v_uid);
  return json_build_object('eventId', v_inv.event_id);
end $$;

create or replace function public.organizer_link_invitee(p_invitee_id uuid, p_account_id uuid)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); v_inv record; v_ev record; v_username text; v_new_name text;
begin
  if v_uid is null then raise exception 'Serve un accesso'; end if;
  select * into v_inv from public.event_invitees where id = p_invitee_id;
  if v_inv.id is null then raise exception 'Invitato non trovato'; end if;
  select * into v_ev from public.events where id = v_inv.event_id;
  if v_ev.created_by_account_id is distinct from v_uid then raise exception 'Solo chi organizza può collegare un invitato a un profilo'; end if;
  if v_inv.account_id is not null then raise exception 'Questo invitato è già collegato a un profilo'; end if;
  select username into v_username from public.accounts where id = p_account_id;
  if v_username is null then raise exception 'Profilo non trovato'; end if;
  if exists (select 1 from public.event_invitees j where j.event_id = v_inv.event_id and j.account_id = p_account_id) then
    raise exception 'Questa persona è già tra gli invitati';
  end if;
  v_new_name := case when exists (select 1 from public.event_invitees x where x.event_id = v_inv.event_id and lower(x.name) = lower(v_username) and x.id <> v_inv.id)
                     then v_inv.name else v_username end;
  update public.event_invitees set account_id = p_account_id, name = v_new_name, claimed_at = coalesce(claimed_at, now()) where id = v_inv.id;
  update public.participants set account_id = p_account_id, name = v_new_name
   where id = (select p.id from public.participants p where p.event_id = v_inv.event_id and p.account_id is null and lower(p.name) = lower(v_inv.name) limit 1)
     and not exists (select 1 from public.participants q where q.event_id = v_inv.event_id and q.account_id = p_account_id);
  return json_build_object('eventId', v_inv.event_id, 'name', v_new_name);
end $$;

grant execute on function public.suggest_pending_invites() to authenticated;
grant execute on function public.claim_my_invitee(uuid) to authenticated;
grant execute on function public.organizer_link_invitee(uuid, uuid) to authenticated;
