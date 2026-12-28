-- Chat dell'evento (ramo "chat", 2026-12-28). NON APPLICATO: serve ok di Fil.
-- Cosa cambia (tutto additivo, i commenti esistenti restano com'e'):
--  1) event_comments: + reply_to_id (risposta a un messaggio), + image_path (foto, bucket event-photos, nome 'event-chat-*')
--  2) nuova tabella event_comment_reactions (emoji; account o ospite per nome)
--  3) nuova tabella event_typing ("sta scrivendo...", righe vecchie ignorate/ripulite)
--  4) post_event_comment: nuova versione con p_reply_to e p_image_path (la vecchia a 3 parametri resta)
--  5) get_event_chat(p_event_id, p_since): messaggi nuovi/modificati + reazioni + chi scrive (per il polling ogni ~3 s)
--  6) react_event_comment, set_event_typing
--  (vocali: file nel bucket event-audio gia' esistente, stessa regola di nome degli attuali)
-- Nessun accesso diretto alle tabelle: RLS attiva senza policy, tutto via RPC SECURITY DEFINER (come oggi).
-- Per tornare indietro: DROP delle 2 tabelle/funzioni nuove e ALTER TABLE ... DROP COLUMN delle 2 colonne.

alter table public.event_comments
  add column if not exists reply_to_id uuid references public.event_comments(id) on delete set null,
  add column if not exists image_path text,
  add column if not exists audio_path text,      -- vocale: nome file nel bucket event-audio ('event-audio-*')
  add column if not exists audio_seconds integer;

create table if not exists public.event_comment_reactions (
  comment_id uuid not null references public.event_comments(id) on delete cascade,
  who text not null,                -- 'a:<account uuid>' oppure 'g:<nome ospite minuscolo>'
  emoji text not null check (char_length(emoji) <= 8),
  created_at timestamptz not null default now(),
  primary key (comment_id, who, emoji)
);
alter table public.event_comment_reactions enable row level security;

create table if not exists public.event_typing (
  event_id uuid not null references public.events(id) on delete cascade,
  who text not null,
  name text not null,
  at timestamptz not null default now(),
  primary key (event_id, who)
);
alter table public.event_typing enable row level security;

create or replace function public.post_event_comment(p_event_id uuid, p_name text, p_message text, p_reply_to uuid, p_image_path text default null, p_audio_path text default null, p_audio_seconds integer default null)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v_account_id uuid; v_name text; v_message text; v_id uuid; v_event record; v_reply uuid;
begin
  select id into v_event from public.events where id = p_event_id;
  if v_event.id is null then raise exception 'Evento non trovato'; end if;
  v_message := coalesce(nullif(trim(p_message), ''), '');
  if v_message = '' and p_image_path is null and p_audio_path is null then raise exception 'Messaggio vuoto'; end if;
  if length(v_message) > 500 then raise exception 'Messaggio troppo lungo'; end if;
  if p_image_path is not null and p_image_path !~ '^event-chat-[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$' then raise exception 'Foto non valida'; end if;
  if p_audio_path is not null and p_audio_path !~ '^event-audio-[A-Za-z0-9_-]+\.(webm|m4a|ogg|mp4|mp3|aac|wav)$' then raise exception 'Vocale non valido'; end if;
  v_account_id := auth.uid();
  if v_account_id is not null then
    select username into v_name from public.accounts where id = v_account_id;
  else
    v_name := nullif(trim(p_name), '');
    if v_name is null then raise exception 'Nome mancante'; end if;
  end if;
  if p_reply_to is not null then
    select id into v_reply from public.event_comments where id = p_reply_to and event_id = p_event_id;
  end if;
  insert into public.event_comments (event_id, account_id, author_name, message, reply_to_id, image_path, audio_path, audio_seconds)
  values (p_event_id, v_account_id, v_name, v_message, v_reply, p_image_path, p_audio_path, least(greatest(p_audio_seconds, 0), 600))
  returning id into v_id;
  delete from public.event_typing where event_id = p_event_id and who = coalesce('a:' || v_account_id::text, 'g:' || lower(v_name));
  return json_build_object('id', v_id);
end $$;

create or replace function public.react_event_comment(p_comment_id uuid, p_name text, p_emoji text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_who text; v_ok boolean;
begin
  select true into v_ok from public.event_comments where id = p_comment_id;
  if v_ok is null then raise exception 'Messaggio non trovato'; end if;
  if auth.uid() is not null then v_who := 'a:' || auth.uid()::text;
  elsif nullif(trim(p_name), '') is not null then v_who := 'g:' || lower(trim(p_name));
  else raise exception 'Nome mancante'; end if;
  if exists (select 1 from public.event_comment_reactions where comment_id = p_comment_id and who = v_who and emoji = p_emoji) then
    delete from public.event_comment_reactions where comment_id = p_comment_id and who = v_who and emoji = p_emoji;
  else
    insert into public.event_comment_reactions (comment_id, who, emoji) values (p_comment_id, v_who, p_emoji);
  end if;
end $$;

create or replace function public.set_event_typing(p_event_id uuid, p_name text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_who text; v_name text;
begin
  if auth.uid() is not null then
    v_who := 'a:' || auth.uid()::text;
    select username into v_name from public.accounts where id = auth.uid();
  else
    v_name := nullif(trim(p_name), '');
    if v_name is null then return; end if;
    v_who := 'g:' || lower(v_name);
  end if;
  insert into public.event_typing (event_id, who, name, at) values (p_event_id, v_who, v_name, now())
  on conflict (event_id, who) do update set at = now(), name = excluded.name;
  delete from public.event_typing where at < now() - interval '1 minute';
end $$;

-- Tutto il messaggio di chat dell'evento (p_since null) oppure solo cio' che e' cambiato dopo p_since.
-- Restituisce anche gli id ancora presenti (per far sparire i messaggi cancellati) e chi sta scrivendo.
create or replace function public.get_event_chat(p_event_id uuid, p_since timestamptz default null)
returns json language sql security definer set search_path to 'public' as $$
  select json_build_object(
    'now', now(),
    'ids', coalesce((select json_agg(c.id) from public.event_comments c where c.event_id = p_event_id and not public.is_block_between(auth.uid(), c.account_id)), '[]'::json),
    'comments', coalesce((select json_agg(json_build_object(
        'id', c.id, 'authorName', c.author_name, 'accountId', c.account_id, 'message', c.message,
        'isFromResponse', c.is_from_response, 'createdAt', c.created_at,
        'replyToId', c.reply_to_id, 'imagePath', c.image_path, 'audioPath', c.audio_path, 'audioSeconds', c.audio_seconds,
        'reactions', coalesce((select json_agg(json_build_object('emoji', r.emoji, 'who', r.who)) from public.event_comment_reactions r where r.comment_id = c.id), '[]'::json)
      ) order by c.created_at)
      from public.event_comments c
      where c.event_id = p_event_id and not public.is_block_between(auth.uid(), c.account_id)
        and (p_since is null or c.created_at > p_since
             or exists (select 1 from public.event_comment_reactions r where r.comment_id = c.id and r.created_at > p_since))), '[]'::json),
    'typing', coalesce((select json_agg(json_build_object('who', t.who, 'name', t.name)) from public.event_typing t where t.event_id = p_event_id and t.at > now() - interval '6 seconds'), '[]'::json)
  );
$$;

grant execute on function public.post_event_comment(uuid, text, text, uuid, text, text, integer) to anon, authenticated;
grant execute on function public.react_event_comment(uuid, text, text) to anon, authenticated;
grant execute on function public.set_event_typing(uuid, text) to anon, authenticated;
grant execute on function public.get_event_chat(uuid, timestamptz) to anon, authenticated;
