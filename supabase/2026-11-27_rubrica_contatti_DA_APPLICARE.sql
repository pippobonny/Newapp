-- Rubrica iPhone (2026-11-27): "chi dei miei contatti e' gia' su seeva?"
-- DA APPLICARE A MANO (non ancora su Supabase). Senza questa funzione l'app
-- funziona lo stesso: i contatti scelti finiscono tutti tra "da invitare col link".
--
-- Privacy:
--  - l'app manda SOLO l'impronta SHA-256 dell'email (minuscola, senza spazi),
--    mai nomi/numeri/email in chiaro, e solo dopo che la persona ha detto Si';
--  - i numeri di telefono NON si confrontano (accounts non ha il telefono);
--  - solo utenti con account (auth.uid()), massimo 300 impronte per chiamata;
--  - restituisce gli stessi dati pubblici di search_people (nome utente, foto,
--    nome e cognome), mai l'email.
-- Nota: un'impronta di email non e' un segreto assoluto (si puo' indovinare
-- provando email note), per questo il limite e il login obbligatorio.

create or replace function public.match_contact_emails(p_hashes text[])
returns table(id uuid, username text, avatar_url text, full_name text, email_hash text)
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null then
    return;
  end if;
  if p_hashes is null or coalesce(array_length(p_hashes, 1), 0) = 0 then
    return;
  end if;
  if array_length(p_hashes, 1) > 300 then
    raise exception 'troppi contatti';
  end if;
  return query
  select a.id, a.username, a.avatar_url,
         nullif(trim(coalesce(a.nome, '') || ' ' || coalesce(a.cognome, '')), '') as full_name,
         encode(sha256(convert_to(lower(trim(a.email)), 'UTF8')), 'hex') as email_hash
  from public.accounts a
  where a.email is not null
    and a.id is distinct from auth.uid()
    and encode(sha256(convert_to(lower(trim(a.email)), 'UTF8')), 'hex') = any (p_hashes)
  limit 300;
end;
$function$;

revoke all on function public.match_contact_emails(text[]) from public, anon;
grant execute on function public.match_contact_emails(text[]) to authenticated;
