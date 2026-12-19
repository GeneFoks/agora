-- ============================================================
-- AGORA — migration 014: новости из Telegram → журнал стройки на сайте
-- Run once in Supabase Dashboard → SQL Editor. Safe to re-run.
-- Requires 007 (бот AGORA, ключ в Vault: agora_tg_bot_token).
--
-- Как работает
--   • Бот AGORA должен быть администратором в t.me/agorausa.
--   • Раз в минуту база сама спрашивает у Telegram новые сообщения (getUpdates)
--     и складывает посты в таблицу news_posts. Сайт показывает их в «Журнале
--     стройки» и на главной.
--   • Канал: каждый пост — новость. Группа: новостью становится сообщение
--     администратора с хештегом #новость (или #новости, #news); сам хештег
--     на сайте не показывается. Ответы в обсуждениях не берём.
--   • Правка поста в Telegram обновляет новость. Удаление Telegram не сообщает —
--     скрыть новость: update public.news_posts set status = 'hidden' where message_id = …;
--   • Фото и видео на сайте показываются встроенным постом Telegram.
--   • Хештеги темы: #стройка #земля #сообщество #документы #сайт → метка новости.
-- ============================================================

begin;

create extension if not exists pg_cron;
create extension if not exists http with schema extensions;

-- Новости
create table if not exists public.news_posts (
  id            bigserial primary key,
  chat_id       bigint not null,
  chat_username text,
  message_id    bigint not null,
  media_group   text,
  posted_at     timestamptz not null,
  edited_at     timestamptz,
  text          text,
  has_media     boolean not null default false,
  tag           text not null default 'Новости',
  status        text not null default 'published' check (status in ('published', 'hidden')),
  created_at    timestamptz not null default now(),
  unique (chat_id, message_id)
);
create index if not exists news_posts_time_idx on public.news_posts (posted_at desc);
alter table public.news_posts enable row level security;
drop policy if exists news_posts_read on public.news_posts;
drop policy if exists news_posts_edit on public.news_posts;
create policy news_posts_read on public.news_posts for select to anon, authenticated using (status = 'published');
create policy news_posts_edit on public.news_posts for all to authenticated
  using (public.agora_is_coordinator()) with check (public.agora_is_coordinator());
revoke all on public.news_posts from anon, authenticated;
grant select (id, chat_username, message_id, posted_at, edited_at, text, has_media, tag) on public.news_posts to anon, authenticated;
grant insert, update, delete on public.news_posts to authenticated;

-- Служебные настройки (не видны сайту)
create table if not exists public.agora_settings (
  key   text primary key,
  value text not null
);
alter table public.agora_settings enable row level security;   -- без политик: только владелец
revoke all on public.agora_settings from anon, authenticated;
insert into public.agora_settings (key, value) values ('news_chat', 'agorausa'), ('tg_offset', '0')
on conflict (key) do nothing;

-- Метка новости по хештегу
create or replace function public.agora_news_tag(t text)
returns text language sql immutable as $$
  select case
    when t ~* '#стройк'     then 'Стройка'
    when t ~* '#земл'       then 'Земля'
    when t ~* '#сообществ'  then 'Сообщество'
    when t ~* '#документ'   then 'Документы'
    when t ~* '#сайт'       then 'Сайт'
    else 'Новости'
  end;
$$;

-- Забрать новые сообщения у Telegram и сохранить посты
create or replace function public.agora_news_poll()
returns integer
language plpgsql security definer set search_path = public, extensions
as $$
declare
  tok    text;
  chatnm text;
  off    bigint;
  resp   record;
  body   jsonb;
  u      jsonb;
  m      jsonb;
  is_edit boolean;
  ctype  text;
  txt    text;
  media  boolean;
  admin_ok boolean;
  mem    record;
  saved  integer := 0;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'agora_tg_bot_token';
  if tok is null then return 0; end if;
  select value into chatnm from public.agora_settings where key = 'news_chat';
  select value::bigint into off from public.agora_settings where key = 'tg_offset';

  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '8000');
  select * into resp from extensions.http_get(
    'https://api.telegram.org/bot' || tok || '/getUpdates?timeout=0&limit=100&offset=' || off ||
    '&allowed_updates=' || extensions.urlencode('["channel_post","edited_channel_post","message","edited_message"]'));
  if resp.status <> 200 then
    insert into public.agora_notify_log (info) values ('news poll: HTTP ' || resp.status || ' ' || left(coalesce(resp.content, ''), 200));
    return 0;
  end if;
  body := resp.content::jsonb;

  for u in select * from jsonb_array_elements(coalesce(body -> 'result', '[]'::jsonb)) loop
    off := greatest(off, (u ->> 'update_id')::bigint + 1);
    m := coalesce(u -> 'channel_post', u -> 'edited_channel_post', u -> 'message', u -> 'edited_message');
    continue when m is null;
    continue when lower(coalesce(m -> 'chat' ->> 'username', '')) <> lower(chatnm);
    is_edit := u ? 'edited_channel_post' or u ? 'edited_message';
    ctype := m -> 'chat' ->> 'type';
    txt := coalesce(m ->> 'text', m ->> 'caption', '');
    media := m ?| array['photo', 'video', 'animation', 'document', 'video_note'];

    if ctype in ('group', 'supergroup') then
      -- в группе: только сообщения администраторов с хештегом #новость / #новости / #news, без ответов
      continue when m ? 'reply_to_message' and not (m ? 'is_automatic_forward');
      if txt !~* '#(новост|news)' then
        -- подпись альбома бывает только у первого фото: остальные фото альбома прикрепляем к уже сохранённой новости
        if m ? 'media_group_id' then
          update public.news_posts set has_media = true where media_group = m ->> 'media_group_id';
        end if;
        continue;
      end if;
      admin_ok := (m -> 'sender_chat' ->> 'id') = (m -> 'chat' ->> 'id');   -- «от имени группы»
      if not admin_ok and m ? 'from' then
        select * into mem from extensions.http_get('https://api.telegram.org/bot' || tok || '/getChatMember?chat_id=' ||
          (m -> 'chat' ->> 'id') || '&user_id=' || (m -> 'from' ->> 'id'));
        admin_ok := mem.status = 200 and (mem.content::jsonb -> 'result' ->> 'status') in ('creator', 'administrator');
      end if;
      continue when not admin_ok;
    elsif ctype <> 'channel' then
      continue;
    end if;

    -- альбом: одна новость на альбом, текст берём из подписи
    if m ? 'media_group_id' and exists (select 1 from public.news_posts where media_group = m ->> 'media_group_id') then
      update public.news_posts
         set has_media = true,
             text = case when coalesce(text, '') = '' and txt <> '' then txt else text end,
             tag  = case when coalesce(text, '') = '' and txt <> '' then public.agora_news_tag(txt) else tag end
       where media_group = m ->> 'media_group_id';
      continue;
    end if;
    continue when txt = '' and not media;

    insert into public.news_posts (chat_id, chat_username, message_id, media_group, posted_at, text, has_media, tag)
    values ((m -> 'chat' ->> 'id')::bigint, m -> 'chat' ->> 'username', (m ->> 'message_id')::bigint, m ->> 'media_group_id',
            to_timestamp((m ->> 'date')::bigint), txt, media, public.agora_news_tag(txt))
    on conflict (chat_id, message_id) do update
      set text = excluded.text, has_media = public.news_posts.has_media or excluded.has_media,
          tag = excluded.tag, edited_at = case when is_edit then now() else public.news_posts.edited_at end;
    saved := saved + 1;
  end loop;

  update public.agora_settings set value = off::text where key = 'tg_offset';
  return saved;
exception when others then
  insert into public.agora_notify_log (info) values ('news poll error: ' || sqlerrm);
  return 0;
end;
$$;
revoke all on function public.agora_news_poll() from public, anon, authenticated;

-- Раз в минуту
select cron.unschedule(jobid) from cron.job where jobname = 'agora-news-poll';
select cron.schedule('agora-news-poll', '* * * * *', 'select public.agora_news_poll()');

commit;

notify pgrst, 'reload schema';

-- Проверка (необязательно): какой бот и что он видит
--   select extensions.http_get('https://api.telegram.org/bot' || (select decrypted_secret from vault.decrypted_secrets where name = 'agora_tg_bot_token') || '/getMe');
--   select public.agora_news_poll();          -- сколько постов сохранено прямо сейчас
--   select * from public.news_posts order by posted_at desc;
--   select * from public.agora_notify_log order by id desc limit 5;
