-- ============================================================
-- AGORA — migration 015: Agora OS — путь участника
-- Run once in Supabase Dashboard → SQL Editor → New query → Run.
-- Safe to re-run (idempotent; ваши правки названий и порогов не затирает).
-- Requires 001–008.
--
-- Что это
--   • os_members        — карточка участника: ступень, направление, откуда пришёл,
--                         кто пригласил, личный код приглашения.
--   • os_steps          — ступени (док. 35 «Role ladder»): 7 штук, с порогами.
--   • os_kinds          — виды вклада и сколько очков даёт каждый.
--   • os_badges         — бэджи и их уровни.
--   • os_tasks          — доска дел: что нужно Агоре, участник берёт и делает.
--   • os_contributions  — вклад: взял → сделал → организатор подтвердил.
--
-- Правила, зашитые в базу
--   • Очки даёт только подтверждённый вклад. Свой вклад подтвердить нельзя.
--   • Ступень 2 открывается сама, ступени 3–7 присваивает организатор
--     (система подсказывает, кто готов). 5–7 — только админ.
--   • Общего рейтинга и таблицы лидеров нет (док. 17 §7, док. 23 §21):
--     очки видят сам человек и организаторы.
--   • Деньги отмечаются бэджем, сумма не хранится, очков по умолчанию 0.
--     Поменять: update public.os_kinds set points = 10 where key = 'support';
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. Справочники (названия, очки, пороги правятся обычным update)
-- ------------------------------------------------------------
create table if not exists public.os_tracks (
  key text primary key, ord smallint not null, name_ru text not null, name_en text not null
);
insert into public.os_tracks (key, ord, name_ru, name_en) values
  ('site',       1, 'Стройка и площадка',     'Site operations'),
  ('community',  2, 'Люди и встречи',         'Hospitality and community'),
  ('land',       3, 'Земля и еда',            'Land and food'),
  ('tech',       4, 'Технологии',             'Technology and research'),
  ('enterprise', 5, 'Партнёрства и финансы',  'Enterprise and partnerships')
on conflict (key) do nothing;

create table if not exists public.os_steps (
  id smallint primary key check (id between 1 and 7),
  name_ru text not null, name_en text not null,
  about_ru text not null, about_en text not null,
  min_points integer not null default 0,
  min_deeds  integer not null default 0,
  by_role text not null default 'coordinator' check (by_role in ('auto', 'coordinator', 'admin'))
);
insert into public.os_steps (id, name_ru, name_en, about_ru, about_en, min_points, min_deeds, by_role) values
  (1, 'Наблюдатель', 'Observer',
      'Знакомится с Агорой: читает, приходит, смотрит, его ли это.',
      'Getting to know AGORA: reading, visiting, seeing if it fits.', 0, 0, 'auto'),
  (2, 'Участник', 'Contributor',
      'Анкета заполнена, первое дело сделано.',
      'Questionnaire completed, first deed done.', 0, 1, 'auto'),
  (3, 'Ответственный за дело', 'Task owner',
      'Берёт дело целиком и доводит до результата.',
      'Takes a whole task and brings it to a result.', 100, 3, 'coordinator'),
  (4, 'Ведущий смены', 'Shift lead',
      'Ведёт людей в общем деле и отвечает за их безопасность.',
      'Leads people in shared work and answers for their safety.', 300, 8, 'coordinator'),
  (5, 'Хранитель направления', 'Domain steward',
      'Отвечает за целое направление: план, люди, порядок.',
      'Responsible for a whole track: plan, people, order.', 800, 20, 'admin'),
  (6, 'Управляющий площадкой', 'Site operator',
      'Может вести всю площадку, когда основателей нет рядом.',
      'Can run the whole site when the founders are away.', 1800, 40, 'admin'),
  (7, 'Наставник', 'Network mentor',
      'Учит других вести площадки и помогает открывать новые Агоры.',
      'Teaches others to run sites and helps open new AGORAs.', 3000, 60, 'admin')
on conflict (id) do nothing;

create table if not exists public.os_kinds (
  key text primary key, ord smallint not null,
  name_ru text not null, name_en text not null,
  points integer not null check (points between 0 and 1000),
  is_deed boolean not null default true,       -- считается ли «делом» для ступеней
  self_report boolean not null default true,   -- может ли участник отметить сам
  needs_link boolean not null default false
);
insert into public.os_kinds (key, ord, name_ru, name_en, points, is_deed, self_report, needs_link) values
  ('task',    1, 'Дело для Агоры',             'A task for AGORA',            30, true,  true,  false),
  ('land',    2, 'День работы на земле',              'A day of work on the land',       30, true,  true,  false),
  ('skill',   3, 'Обмен умением или знанием',     'Sharing a skill or knowledge',     20, true,  true,  false),
  ('event',   4, 'Встреча',                 'A gathering',             20, true,  true,  false),
  ('idea',    5, 'Идея, которую взяли в работу',      'An idea that was put to work',    10, true,  true,  false),
  ('post',    6, 'Текст или видео об Агоре',                  'A post or video about AGORA',               10, true,  true,  true),
  ('repost',  7, 'Репост',                     'A repost',                   3, false, true,  true),
  ('support', 8, 'Поддержка деньгами или вещами',     'Support with money or things',   0, false, true,  false),
  ('invite',  9, 'Приглашённый человек',                'An invited person',                15, false, false, false),
  ('anketa', 10, 'Анкета агорца',                   'Completed the questionnaire',     10, false, false, false),
  ('test',   11, 'Тест Big Five',              'Big Five test',           5, false, false, false)
on conflict (key) do nothing;

create table if not exists public.os_badges (
  key text primary key, ord smallint not null,
  name_ru text not null, name_en text not null,
  hint_ru text not null, hint_en text not null,
  kinds text[] not null,       -- какие виды вклада считаем
  tiers integer[] not null     -- пороги уровней I, II, III
);
insert into public.os_badges (key, ord, name_ru, name_en, hint_ru, hint_en, kinds, tiers) values
  ('start',   1, 'Знакомство',       'Introduced',      'Заполнить анкету агорца',         'Complete the questionnaire',  '{anketa}',      '{1}'),
  ('hands',   2, 'Дело сделано',     'Done',            'Дела для Агоры',                  'Tasks done for AGORA',        '{task,idea}',   '{1,10,50}'),
  ('land',    3, 'На земле',         'On the land',     'Дни работы на земле',             'Days of work on the land',    '{land}',        '{1,7,30}'),
  ('meet',    4, 'Вместе',           'Together',        'Встречи',                         'Gatherings',                  '{event}',       '{1,5,20}'),
  ('teach',   5, 'Передаёт умение',  'Passes it on',    'Научить тому, что умеешь',        'Teach what you can do',       '{skill}',       '{1,5,20}'),
  ('voice',   6, 'Голос Агоры',      'Voice of AGORA',  'Посты и репосты об Агоре',        'Posts and reposts',           '{post,repost}', '{1,10,50}'),
  ('invite',  7, 'Зовёт людей',      'Brings people',   'Приглашённые, заполнившие анкету','Invited people who joined in','{invite}',      '{1,5,20}'),
  ('support', 8, 'Поддержка',        'Support',         'Поддержать проект',               'Support the project',         '{support}',     '{1}')
on conflict (key) do nothing;

-- ------------------------------------------------------------
-- 2. Участники, доска дел, вклад
-- ------------------------------------------------------------
create or replace function public.os_new_code()
returns text
language plpgsql volatile security definer set search_path = public
as $$
declare c text;
begin
  loop
    c := upper(substr(md5(gen_random_uuid()::text), 1, 7));
    exit when not exists (select 1 from public.os_members where ref_code = c);
  end loop;
  return c;
end;
$$;

create table if not exists public.os_members (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  step       smallint not null default 1 references public.os_steps(id),
  step_since timestamptz not null default now(),
  track      text references public.os_tracks(key),
  telegram   text check (telegram is null or telegram ~ '^[A-Za-z0-9_]{3,64}$'),
  src        text check (src is null or char_length(src) <= 40),
  invited_by uuid references auth.users(id) on delete set null,
  ref_code   text not null unique default public.os_new_code(),
  joined_at  timestamptz not null default now()
);
create index if not exists os_members_inv_idx on public.os_members (invited_by);

create table if not exists public.os_tasks (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 3 and 160),
  details    text check (char_length(details) <= 3000),
  track      text references public.os_tracks(key),
  points     integer not null default 30 check (points between 0 and 1000),
  slots      integer not null default 1 check (slots between 1 and 500),
  due_on     date,
  status     text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.os_contributions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null references public.os_kinds(key),
  task_id     uuid references public.os_tasks(id) on delete set null,
  title       text not null check (char_length(title) between 1 and 160),
  details     text check (char_length(details) <= 2000),
  link        text check (link is null or (char_length(link) <= 500 and link ~ '^https?://')),
  done_on     date not null default current_date,
  status      text not null default 'pending' check (status in ('taken', 'pending', 'confirmed', 'declined')),
  points      integer not null default 0,
  origin      text not null default 'self' check (origin in ('self', 'org', 'auto')),
  auto_ref    text,                       -- чтобы автоматический вклад не задвоился
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  created_at  timestamptz not null default now()
);
create index if not exists os_contrib_user_idx on public.os_contributions (user_id, status);
create index if not exists os_contrib_status_idx on public.os_contributions (status, created_at);
create unique index if not exists os_contrib_auto_idx on public.os_contributions (user_id, kind, auto_ref) where auto_ref is not null;
-- одно и то же дело человек берёт один раз
create unique index if not exists os_contrib_task_idx on public.os_contributions (user_id, task_id) where task_id is not null;

-- Читать: своё или организатор. Писать — только через функции ниже.
alter table public.os_tracks        enable row level security;
alter table public.os_steps         enable row level security;
alter table public.os_kinds         enable row level security;
alter table public.os_badges        enable row level security;
alter table public.os_members       enable row level security;
alter table public.os_tasks         enable row level security;
alter table public.os_contributions enable row level security;

do $$
declare x text;
begin
  foreach x in array array['os_tracks', 'os_steps', 'os_kinds', 'os_badges', 'os_tasks'] loop
    execute format('drop policy if exists %I on public.%I', x || '_read', x);
    execute format('create policy %I on public.%I for select to authenticated using (true)', x || '_read', x);
  end loop;
  foreach x in array array['os_members', 'os_contributions'] loop
    execute format('drop policy if exists %I on public.%I', x || '_read', x);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid() or public.agora_is_coordinator())', x || '_read', x);
  end loop;
  foreach x in array array['os_tracks', 'os_steps', 'os_kinds', 'os_badges', 'os_tasks', 'os_members', 'os_contributions'] loop
    execute format('revoke all on public.%I from anon, authenticated', x);
    execute format('grant select on public.%I to authenticated', x);
  end loop;
end $$;

-- ------------------------------------------------------------
-- 3. Заявки /join: откуда человек узнал и кто пригласил
-- ------------------------------------------------------------
alter table public.applications
  add column if not exists heard    text,
  add column if not exists src      text,
  add column if not exists ref_code text;
alter table public.applications drop constraint if exists applications_origin_chk;
alter table public.applications add constraint applications_origin_chk check (
  (heard is null or heard in ('telegram', 'instagram', 'youtube', 'tiktok', 'friend', 'search', 'event', 'other'))
  and (src is null or src ~ '^[a-z0-9_-]{1,40}$')
  and (ref_code is null or ref_code ~ '^[A-Z0-9]{4,12}$'));
grant insert (heard, src, ref_code) on public.applications to anon, authenticated;

-- ------------------------------------------------------------
-- 4. Внутренние функции (из браузера недоступны)
-- ------------------------------------------------------------
-- Сообщение организаторам в тот же чат Telegram, куда приходят заявки (007).
create or replace function public.os_notify(p_text text)
returns void
language plpgsql security definer set search_path = public
as $$
declare tok text; chat text;
begin
  select decrypted_secret into tok  from vault.decrypted_secrets where name = 'agora_tg_bot_token';
  select decrypted_secret into chat from vault.decrypted_secrets where name = 'agora_tg_chat_id';
  if tok is null or chat is null then return; end if;
  perform net.http_post(
    url     := 'https://api.telegram.org/bot' || tok || '/sendMessage',
    body    := jsonb_build_object('chat_id', chat, 'text', left(p_text, 3500), 'disable_web_page_preview', true),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 20000);
exception when others then
  insert into public.agora_notify_log (info) values ('os error: ' || sqlstate || ' ' || sqlerrm);
end;
$$;

create or replace function public.os_ensure_member(p_user uuid)
returns void
language sql volatile security definer set search_path = public
as $$
  insert into public.os_members (user_id, joined_at)
  select u.id, u.created_at from auth.users u where u.id = p_user
  on conflict (user_id) do nothing;
$$;

create or replace function public.os_anketa_done(p_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((select (anketa_progress->>'completed_at') is not null
                   from public.profiles where id = p_user), false);
$$;

create or replace function public.os_stats(p_user uuid, out points integer, out deeds integer,
                                           out waiting integer, out last_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select coalesce(sum(c.points) filter (where c.status = 'confirmed'), 0)::int,
         (count(*) filter (where c.status = 'confirmed' and k.is_deed))::int,
         (count(*) filter (where c.status = 'pending'))::int,
         max(c.created_at)
  from public.os_contributions c join public.os_kinds k on k.key = c.kind
  where c.user_id = p_user;
$$;

-- Автоматический вклад (анкета, тест, встреча, приглашение).
create or replace function public.os_auto(p_user uuid, p_kind text, p_ref text, p_title text)
returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  if not exists (select 1 from auth.users where id = p_user) then return; end if;
  perform public.os_ensure_member(p_user);
  insert into public.os_contributions (user_id, kind, title, status, points, origin, auto_ref, reviewed_at)
  select p_user, k.key, left(coalesce(p_title, k.name_ru), 160), 'confirmed', k.points, 'auto', p_ref, now()
  from public.os_kinds k where k.key = p_kind
  on conflict (user_id, kind, auto_ref) where auto_ref is not null do nothing;
end;
$$;

-- Пересчёт после любого изменения: ступень 1 → 2 и зачёт пригласившему.
create or replace function public.os_refresh(p_user uuid)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare m public.os_members; s record; st public.os_steps;
begin
  perform public.os_ensure_member(p_user);
  select * into m from public.os_members where user_id = p_user;
  if m.user_id is null or not public.os_anketa_done(p_user) then return; end if;

  if m.invited_by is not null then
    perform public.os_auto(m.invited_by, 'invite', p_user::text, null);
  end if;

  if m.step = 1 then
    select * into s from public.os_stats(p_user);
    select * into st from public.os_steps where id = 2;
    if s.points >= st.min_points and s.deeds >= st.min_deeds then
      update public.os_members set step = 2, step_since = now() where user_id = p_user;
      insert into public.growth_log (user_id, kind, payload, visibility)
      values (p_user, 'step_changed', jsonb_build_object('from', 1, 'to', 2), 'coordinators');
    end if;
  end if;
end;
$$;

alter table public.growth_log drop constraint if exists growth_log_kind_check;
alter table public.growth_log add constraint growth_log_kind_check
  check (kind in ('role_changed', 'skill_added', 'skill_learning', 'test_taken', 'anketa_completed', 'note', 'step_changed'));

-- ------------------------------------------------------------
-- 5. Триггеры: всё, что система видит сама
-- ------------------------------------------------------------
create or replace function public.os_on_profile()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.os_ensure_member(new.id);
  if tg_op = 'UPDATE' and (old.anketa_progress->>'completed_at') is null
     and (new.anketa_progress->>'completed_at') is not null then
    perform public.os_auto(new.id, 'anketa', 'anketa', null);
    perform public.os_refresh(new.id);
  end if;
  return null;
exception when others then  -- учёт пути никогда не мешает регистрации и анкете
  insert into public.agora_notify_log (info) values ('os profile: ' || sqlstate || ' ' || sqlerrm);
  return null;
end;
$$;
drop trigger if exists os_profile_ins on public.profiles;
create trigger os_profile_ins after insert on public.profiles
  for each row execute function public.os_on_profile();
drop trigger if exists os_profile_upd on public.profiles;
create trigger os_profile_upd after update of anketa_progress on public.profiles
  for each row execute function public.os_on_profile();

create or replace function public.os_on_test()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.os_auto(new.user_id, 'test', 'test', null);
  return null;
exception when others then
  insert into public.agora_notify_log (info) values ('os test: ' || sqlstate || ' ' || sqlerrm);
  return null;
end;
$$;
drop trigger if exists os_test_ins on public.ipip_results;
create trigger os_test_ins after insert on public.ipip_results
  for each row execute function public.os_on_test();

create or replace function public.os_on_attend()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare ttl text;
begin
  if new.status = 'attended' then
    select title_ru into ttl from public.events where id = new.event_id;
    perform public.os_auto(new.user_id, 'event', new.event_id::text, ttl);
    perform public.os_refresh(new.user_id);
  elsif tg_op = 'UPDATE' and old.status = 'attended' then
    -- отметку сняли — снимаем и вклад
    delete from public.os_contributions
     where user_id = new.user_id and kind = 'event' and auto_ref = new.event_id::text;
  end if;
  return null;
exception when others then
  insert into public.agora_notify_log (info) values ('os event: ' || sqlstate || ' ' || sqlerrm);
  return null;
end;
$$;
drop trigger if exists os_attend on public.event_registrations;
create trigger os_attend after insert or update of status on public.event_registrations
  for each row execute function public.os_on_attend();

-- ------------------------------------------------------------
-- 6. Функции участника
-- ------------------------------------------------------------
create or replace function public.os_state(p_user uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  with m as (select * from public.os_members where user_id = p_user),
       s as (select * from public.os_stats(p_user)),
       n as (select st.* from public.os_steps st, m where st.id = m.step + 1)
  select jsonb_build_object(
    'step', m.step, 'step_since', m.step_since, 'track', m.track, 'telegram', m.telegram,
    'src', m.src, 'ref_code', m.ref_code, 'joined_at', m.joined_at,
    'points', s.points, 'deeds', s.deeds, 'waiting', s.waiting,
    'anketa', public.os_anketa_done(p_user),
    'invited', (select count(*) from public.os_members i where i.invited_by = p_user),
    'ready', coalesce((select public.os_anketa_done(p_user) and s.points >= n.min_points and s.deeds >= n.min_deeds from n), false),
    'badges', (select coalesce(jsonb_agg(jsonb_build_object('key', b.key, 'count', c.n) order by b.ord), '[]'::jsonb)
               from public.os_badges b
               cross join lateral (select count(*)::int as n from public.os_contributions x
                                   where x.user_id = p_user and x.status = 'confirmed' and x.kind = any (b.kinds)) c),
    'contributions', (select coalesce(jsonb_agg(to_jsonb(c) - 'user_id' - 'auto_ref' - 'reviewed_by' order by c.created_at desc), '[]'::jsonb)
                      from (select * from public.os_contributions where user_id = p_user
                            order by created_at desc limit 200) c)
  ) from m, s;
$$;

create or replace function public.agora_os_me()
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
begin
  if auth.uid() is null then return null; end if;
  perform public.os_ensure_member(auth.uid());
  return public.os_state(auth.uid());
end;
$$;

-- Первая отметка «откуда пришёл» + привязка заявки /join по подтверждённому email.
create or replace function public.agora_os_claim(p_src text default null, p_ref text default null)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare uid uuid := auth.uid(); u record; app record; inviter uuid; ref text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform public.os_ensure_member(uid);
  select email, email_confirmed_at, created_at into u from auth.users where id = uid;

  if u.email_confirmed_at is not null then
    update public.applications set user_id = uid
     where user_id is null and email is not null and lower(email) = lower(u.email);
  end if;
  select telegram, src, ref_code, heard into app from public.applications
   where user_id = uid order by created_at limit 1;

  update public.os_members set
    src = coalesce(src, case when p_src ~ '^[a-z0-9_-]{1,40}$' then p_src end, app.src, app.heard),
    telegram = coalesce(telegram, substring(regexp_replace(trim(app.telegram), '^(https?://t\.me/|@)', '', 'i') from '^[A-Za-z0-9_]{3,64}$'))
  where user_id = uid;

  -- пригласивший засчитывается один раз и только новым аккаунтам
  ref := upper(coalesce(p_ref, app.ref_code));
  if ref is not null and u.created_at > now() - interval '14 days' then
    select user_id into inviter from public.os_members where ref_code = ref and user_id <> uid;
    if inviter is not null
       and not exists (select 1 from public.os_members where user_id = inviter and invited_by = uid) then
      update public.os_members set invited_by = inviter where user_id = uid and invited_by is null;
    end if;
  end if;
  perform public.os_refresh(uid);
end;
$$;

create or replace function public.agora_os_set_profile(p_track text, p_telegram text)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare tg text := nullif(regexp_replace(trim(coalesce(p_telegram, '')), '^(https?://t\.me/|@)', '', 'i'), '');
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if tg is not null and tg !~ '^[A-Za-z0-9_]{3,64}$' then raise exception 'os_bad_telegram'; end if;
  perform public.os_ensure_member(auth.uid());
  update public.os_members set track = nullif(p_track, ''), telegram = tg where user_id = auth.uid();
end;
$$;

-- «Я сделал» — своё дело, не с доски.
create or replace function public.agora_os_report(p_kind text, p_title text, p_details text default null,
                                                  p_link text default null, p_done_on date default null)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare uid uuid := auth.uid(); k public.os_kinds; new_id uuid; nm text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if not public.agora_has_consent() then raise exception 'os_need_consent'; end if;
  select * into k from public.os_kinds where key = p_kind and self_report;
  if k.key is null then raise exception 'os_bad_kind'; end if;
  if nullif(trim(p_title), '') is null then raise exception 'os_need_title'; end if;
  if k.needs_link and nullif(trim(p_link), '') is null then raise exception 'os_need_link'; end if;
  if nullif(trim(p_link), '') is not null and trim(p_link) !~ '^https?://' then raise exception 'os_bad_link'; end if;
  if p_done_on > current_date + 1 or p_done_on < date '2025-01-01' then raise exception 'os_bad_date'; end if;
  perform public.os_ensure_member(uid);
  if (select count(*) from public.os_contributions where user_id = uid and status = 'pending') >= 15 then
    raise exception 'os_too_many';
  end if;
  insert into public.os_contributions (user_id, kind, title, details, link, done_on)
  values (uid, k.key, left(trim(p_title), 160), nullif(left(trim(p_details), 2000), ''),
          nullif(trim(p_link), ''), coalesce(p_done_on, current_date))
  returning id into new_id;
  select name into nm from public.profiles where id = uid;
  perform public.os_notify('✋ Новый вклад на подтверждение' || E'\n\n' || coalesce(nm, '—') || ': ' || k.name_ru ||
    E'\n' || left(trim(p_title), 160) || E'\n\nПодтвердить: https://agorafundation.com/members?tab=deeds');
  return new_id;
end;
$$;

-- Доска дел: беру → сделал. Отказаться можно, пока не подтверждено.
create or replace function public.agora_os_take(p_task uuid)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare uid uuid := auth.uid(); tk public.os_tasks; new_id uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if not public.agora_has_consent() then raise exception 'os_need_consent'; end if;
  select * into tk from public.os_tasks where id = p_task for update;  -- два человека на одно место
  if tk.id is null or tk.status <> 'open' then raise exception 'os_task_closed'; end if;
  if exists (select 1 from public.os_contributions where task_id = p_task and user_id = uid) then
    raise exception 'os_already_taken';
  end if;
  if (select count(*) from public.os_contributions where task_id = p_task and status <> 'declined') >= tk.slots then
    raise exception 'os_task_full';
  end if;
  perform public.os_ensure_member(uid);
  insert into public.os_contributions (user_id, kind, task_id, title, status)
  values (uid, 'task', p_task, tk.title, 'taken') returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.agora_os_submit(p_id uuid, p_details text default null, p_link text default null)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare c public.os_contributions; nm text;
begin
  if nullif(trim(p_link), '') is not null and trim(p_link) !~ '^https?://' then raise exception 'os_bad_link'; end if;
  update public.os_contributions
     set status = 'pending', done_on = current_date,
         details = coalesce(nullif(left(trim(p_details), 2000), ''), details),
         link = coalesce(nullif(trim(p_link), ''), link)
   where id = p_id and user_id = auth.uid() and (status = 'taken' or (status = 'declined' and origin = 'self'))
  returning * into c;
  if c.id is null then raise exception 'os_not_found'; end if;
  select name into nm from public.profiles where id = auth.uid();
  perform public.os_notify('✋ Дело сделано, ждёт подтверждения' || E'\n\n' || coalesce(nm, '—') || ': ' || c.title ||
    E'\n\nПодтвердить: https://agorafundation.com/members?tab=deeds');
end;
$$;

create or replace function public.agora_os_drop(p_id uuid)
returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  delete from public.os_contributions
   where id = p_id and user_id = auth.uid() and origin = 'self' and status in ('taken', 'pending');
  if not found then raise exception 'os_not_found'; end if;
end;
$$;

-- Открытые дела со свободными местами (без имён тех, кто взял).
create or replace function public.agora_os_board()
returns table (id uuid, title text, details text, track text, points integer, slots integer, taken integer, due_on date, mine boolean)
language sql stable security definer set search_path = public
as $$
  select t.id, t.title, t.details, t.track, t.points, t.slots,
         (select count(*)::int from public.os_contributions c where c.task_id = t.id and c.status <> 'declined'),
         t.due_on,
         exists (select 1 from public.os_contributions c where c.task_id = t.id and c.user_id = auth.uid())
  from public.os_tasks t
  where auth.uid() is not null and t.status = 'open'
  order by t.due_on nulls last, t.created_at desc;
$$;

-- ------------------------------------------------------------
-- 7. Функции организатора
-- ------------------------------------------------------------
create or replace function public.agora_os_review(p_id uuid, p_ok boolean, p_note text default null)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare c public.os_contributions; pts integer;
begin
  if not public.agora_is_coordinator() then raise exception 'not allowed'; end if;
  select * into c from public.os_contributions where id = p_id for update;
  if c.id is null then raise exception 'os_not_found'; end if;
  if c.user_id = auth.uid() then raise exception 'os_own'; end if;
  if c.status = 'taken' then raise exception 'os_not_submitted'; end if;
  select coalesce((select t.points from public.os_tasks t where t.id = c.task_id),
                  (select k.points from public.os_kinds k where k.key = c.kind), 0) into pts;
  update public.os_contributions
     set status = case when p_ok then 'confirmed' else 'declined' end,
         points = case when p_ok then pts else 0 end,
         reviewed_by = auth.uid(), reviewed_at = now(),
         review_note = nullif(left(trim(p_note), 500), '')
   where id = p_id;
  perform public.os_refresh(c.user_id);
end;
$$;

-- Организатор сам отмечает, что сделал человек (сразу подтверждено).
create or replace function public.agora_os_add_for(p_user uuid, p_kind text, p_title text, p_done_on date default null)
returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  if not public.agora_is_coordinator() then raise exception 'not allowed'; end if;
  if p_user = auth.uid() then raise exception 'os_own'; end if;
  if nullif(trim(p_title), '') is null then raise exception 'os_need_title'; end if;
  if not exists (select 1 from public.os_kinds where key = p_kind and self_report) then raise exception 'os_bad_kind'; end if;
  perform public.os_ensure_member(p_user);
  insert into public.os_contributions (user_id, kind, title, done_on, status, points, origin, reviewed_by, reviewed_at)
  select p_user, k.key, left(trim(p_title), 160), coalesce(p_done_on, current_date), 'confirmed', k.points, 'org', auth.uid(), now()
  from public.os_kinds k where k.key = p_kind;
  perform public.os_refresh(p_user);
end;
$$;

-- Ступень: координатор — до 4-й и не себе; админ — любую.
create or replace function public.agora_os_set_step(p_user uuid, p_step integer)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare was smallint;
begin
  if not public.agora_is_coordinator() then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.os_steps where id = p_step) then raise exception 'os_bad_step'; end if;
  perform public.os_ensure_member(p_user);
  select step into was from public.os_members where user_id = p_user for update;
  if was is null then raise exception 'os_not_found'; end if;
  if not public.agora_is_admin() and (p_user = auth.uid() or was > 4
       or (select by_role from public.os_steps where id = p_step) = 'admin') then
    raise exception 'os_admin_only';
  end if;
  if was = p_step then return; end if;
  update public.os_members set step = p_step, step_since = now() where user_id = p_user;
  insert into public.growth_log (user_id, kind, payload, visibility)
  values (p_user, 'step_changed', jsonb_build_object('from', was, 'to', p_step), 'coordinators');
end;
$$;

create or replace function public.agora_os_task_save(p_id uuid, p_title text, p_details text, p_track text,
                                                     p_points integer, p_slots integer, p_due date, p_status text)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare r uuid;
begin
  if not public.agora_is_coordinator() then raise exception 'not allowed'; end if;
  if char_length(trim(coalesce(p_title, ''))) < 3 then raise exception 'os_need_title'; end if;
  if p_id is null then
    insert into public.os_tasks (title, details, track, points, slots, due_on)
    values (left(trim(p_title), 160), nullif(trim(p_details), ''), nullif(p_track, ''), coalesce(p_points, 30), coalesce(p_slots, 1), p_due)
    returning id into r;
  else
    update public.os_tasks set title = left(trim(p_title), 160), details = nullif(trim(p_details), ''),
      track = nullif(p_track, ''), points = coalesce(p_points, points), slots = coalesce(p_slots, slots),
      due_on = p_due, status = coalesce(p_status, status)
    where id = p_id returning id into r;
    if r is null then raise exception 'os_not_found'; end if;
  end if;
  return r;
end;
$$;

-- Люди: где каждый на пути. Имя скрыто, если человек выбрал «только мне».
create or replace function public.agora_os_people()
returns table (user_id uuid, name text, telegram text, src text, heard text, invited_by_name text, joined_at timestamptz,
               consent boolean, anketa boolean, step smallint, track text, points integer, deeds integer,
               waiting integer, last_at timestamptz, ready boolean)
language sql stable security definer set search_path = public
as $$
  select m.user_id, case when p.header_visibility <> 'self' then p.name end,
         m.telegram, m.src, (select a.heard from public.applications a where a.user_id = m.user_id order by a.created_at limit 1),
         (select case when ip.header_visibility <> 'self' then ip.name end from public.profiles ip where ip.id = m.invited_by),
         m.joined_at, p.consent_at is not null, public.os_anketa_done(m.user_id),
         m.step, m.track, s.points, s.deeds, s.waiting, s.last_at,
         coalesce(public.os_anketa_done(m.user_id) and s.points >= n.min_points and s.deeds >= n.min_deeds, false)
  from public.os_members m
  join public.profiles p on p.id = m.user_id
  cross join lateral public.os_stats(m.user_id) s
  left join public.os_steps n on n.id = m.step + 1
  where public.agora_is_coordinator()
  order by m.joined_at desc;
$$;

-- Вклад всех участников для проверки.
create or replace function public.agora_os_queue(p_status text default 'pending')
returns table (id uuid, user_id uuid, name text, kind text, title text, details text, link text, done_on date,
               status text, points integer, would_give integer, origin text, review_note text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select c.id, c.user_id, case when p.header_visibility <> 'self' then p.name end, c.kind, c.title, c.details, c.link,
         c.done_on, c.status, c.points, coalesce(t.points, k.points), c.origin, c.review_note, c.created_at
  from public.os_contributions c
  join public.os_kinds k on k.key = c.kind
  left join public.os_tasks t on t.id = c.task_id
  left join public.profiles p on p.id = c.user_id
  where public.agora_is_coordinator() and c.status = p_status and (c.origin <> 'auto' or p_status <> 'confirmed')
  order by c.created_at desc limit 300;
$$;

-- ------------------------------------------------------------
-- 8. Права на функции
-- ------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'os\_%' or p.proname like 'agora\_os\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'agora\_os\_%' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------
-- 9. Все, кто уже зарегистрирован, получают карточку и зачёт
-- ------------------------------------------------------------
select public.os_ensure_member(id) from auth.users;
select public.os_auto(id, 'anketa', 'anketa', null) from public.profiles where (anketa_progress->>'completed_at') is not null;
select public.os_auto(user_id, 'test', 'test', null) from (select distinct user_id from public.ipip_results) q;
select public.os_auto(r.user_id, 'event', r.event_id::text, e.title_ru)
  from public.event_registrations r join public.events e on e.id = r.event_id where r.status = 'attended';
select public.os_refresh(user_id) from public.os_members;

commit;

notify pgrst, 'reload schema';

-- Итог: сколько участников и на каких ступенях.
select s.id as ступень, s.name_ru as название, count(m.user_id) as людей
from public.os_steps s left join public.os_members m on m.step = s.id
group by s.id, s.name_ru order by s.id;
