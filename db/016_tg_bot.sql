-- ============================================================
-- AGORA — migration 016: бот Telegram для участников
-- Run once in Supabase Dashboard → SQL Editor. Safe to re-run.
-- Requires 007, 014, 015. (После 016 файл 015 не перезапускать:
-- он вернёт старые уведомления без кнопок. Если пришлось — запустить 016 ещё раз.)
--
-- Как работает
--   • Telegram присылает события прямо в базу: POST /rest/v1/rpc/agora_tg_hook.
--     Чужой запрос отсекается секретом (Vault: agora_tg_hook_secret).
--   • Человек без аккаунта: заявка прямо в боте или регистрация на сайте.
--   • Участник: ступень, доска дел, отметить вклад, личное приглашение.
--   • Организатор: подтверждает вклад кнопкой.
--   • Посты канала по-прежнему попадают в журнал (вместо опроса из 014),
--     кроме постов со ссылкой на agorafundation.com/news/ — они там уже есть.
--   • Бот — админ канала: видит, что кто-то подписался. Имя не храним,
--     пока человек сам не откроет бота.
--
-- Включить (один раз, после запуска файла):  select public.agora_tg_hook_on();
-- Выключить (вернётся опрос раз в минуту):   select public.agora_tg_hook_off();
-- ============================================================

begin;

create table if not exists public.os_tg_people (
  tg_id      bigint primary key,
  username   text,
  first_name text,
  user_id    uuid unique references auth.users(id) on delete cascade,
  src        text,
  ref_code   text,
  state      text,              -- чего бот ждёт следующим сообщением
  in_channel boolean,
  applied_at timestamptz,
  started_at timestamptz,
  blocked    boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.os_tg_codes (
  code       text primary key,
  user_id    uuid not null unique references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.os_tg_people enable row level security;  -- без политик: только функции
alter table public.os_tg_codes  enable row level security;
revoke all on public.os_tg_people, public.os_tg_codes from anon, authenticated;
insert into public.agora_settings (key, value) values ('tg_bot', 'agora_zayavki_bot') on conflict (key) do nothing;

-- ------------------------------------------------------------
-- 1. Отправка
-- ------------------------------------------------------------
create or replace function public.os_tg_api(p_method text, p_body jsonb)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare tok text;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'agora_tg_bot_token';
  if tok is null then return; end if;
  perform net.http_post(
    url := 'https://api.telegram.org/bot' || tok || '/' || p_method, body := p_body,
    headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 20000);
exception when others then
  insert into public.agora_notify_log (info) values ('os tg: ' || sqlstate || ' ' || sqlerrm);
end;
$$;

create or replace function public.os_btn(p_text text, p_data text) returns jsonb
language sql immutable as $$ select jsonb_build_object('text', p_text, 'callback_data', p_data) $$;
create or replace function public.os_url(p_text text, p_url text) returns jsonb
language sql immutable as $$ select jsonb_build_object('text', p_text, 'url', p_url) $$;

create or replace function public.os_tg_msg(p_chat text, p_text text, p_kb jsonb default null)
returns jsonb
language sql immutable as $$
  select jsonb_build_object('chat_id', p_chat, 'text', left(p_text, 4000), 'disable_web_page_preview', true)
      || case when p_kb is null then '{}'::jsonb
              else jsonb_build_object('reply_markup', jsonb_build_object('inline_keyboard', p_kb)) end
$$;

create or replace function public.os_tg_to_user(p_user uuid, p_text text, p_kb jsonb default null)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare c bigint;
begin
  select tg_id into c from public.os_tg_people where user_id = p_user and not blocked;
  if c is not null then perform public.os_tg_api('sendMessage', public.os_tg_msg(c::text, p_text, p_kb)); end if;
end;
$$;

-- ------------------------------------------------------------
-- 2. Уведомления: организатору — с кнопками, участнику — об итоге
-- ------------------------------------------------------------
create or replace function public.os_on_contribution()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare chat text; nm text; kn text; kb jsonb;
begin
  if new.status = 'pending' and new.origin = 'self' and (tg_op = 'INSERT' or old.status <> 'pending') then
    select decrypted_secret into chat from vault.decrypted_secrets where name = 'agora_tg_chat_id';
    select name into nm from public.profiles where id = new.user_id;
    select name_ru into kn from public.os_kinds where key = new.kind;
    if chat is not null then
      kb := jsonb_build_array(
        jsonb_build_array(public.os_btn('✅ Подтвердить', 'ok:' || new.id), public.os_btn('Не принять', 'no:' || new.id)),
        jsonb_build_array(public.os_url('Открыть на сайте', 'https://agorafundation.com/members?tab=deeds')));
      perform public.os_tg_api('sendMessage', public.os_tg_msg(chat,
        '✋ Вклад на подтверждение' || E'\n\n' || coalesce(nm, '—') || ' · ' || kn || E'\n' || new.title ||
        coalesce(E'\n\n' || left(new.details, 1000), '') || coalesce(E'\n' || new.link, ''), kb));
    end if;
  elsif tg_op = 'UPDATE' and new.reviewed_by is not null and new.status <> old.status then
    if new.status = 'confirmed' then
      perform public.os_tg_to_user(new.user_id, '✅ Вклад подтверждён: ' || new.title ||
        case when new.points > 0 then E'\n+' || new.points || ' к очкам вклада' else '' end ||
        coalesce(E'\nОрганизатор: ' || new.review_note, ''), jsonb_build_array(jsonb_build_array(public.os_btn('Мой путь', 'path'))));
    elsif new.status = 'declined' then
      perform public.os_tg_to_user(new.user_id, 'Вклад пока не принят: ' || new.title ||
        coalesce(E'\nОрганизатор: ' || new.review_note, '') || E'\nМожно дополнить и отправить ещё раз.',
        jsonb_build_array(jsonb_build_array(public.os_btn('Мои дела', 'mine'))));
    end if;
  end if;
  return null;
exception when others then
  insert into public.agora_notify_log (info) values ('os contribution: ' || sqlstate || ' ' || sqlerrm);
  return null;
end;
$$;
drop trigger if exists os_contrib_tg on public.os_contributions;
create trigger os_contrib_tg after insert or update of status on public.os_contributions
  for each row execute function public.os_on_contribution();

create or replace function public.os_on_step()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.step > old.step then
    perform public.os_tg_to_user(new.user_id, (select '⭐ Новая ступень: ' || name_ru || E'\n' || about_ru from public.os_steps where id = new.step),
      jsonb_build_array(jsonb_build_array(public.os_btn('Мой путь', 'path'))));
  end if;
  return null;
exception when others then return null;
end;
$$;
drop trigger if exists os_step_tg on public.os_members;
create trigger os_step_tg after update of step on public.os_members
  for each row execute function public.os_on_step();

-- Те же функции, что в 015, но без своего уведомления: его шлёт триггер выше.
create or replace function public.agora_os_report(p_kind text, p_title text, p_details text default null,
                                                  p_link text default null, p_done_on date default null)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare uid uuid := auth.uid(); k public.os_kinds; new_id uuid;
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
  return new_id;
end;
$$;

create or replace function public.agora_os_submit(p_id uuid, p_details text default null, p_link text default null)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare c public.os_contributions;
begin
  if nullif(trim(p_link), '') is not null and trim(p_link) !~ '^https?://' then raise exception 'os_bad_link'; end if;
  update public.os_contributions
     set status = 'pending', done_on = current_date,
         details = coalesce(nullif(left(trim(p_details), 2000), ''), details),
         link = coalesce(nullif(trim(p_link), ''), link)
   where id = p_id and user_id = auth.uid() and (status = 'taken' or (status = 'declined' and origin = 'self'))
  returning * into c;
  if c.id is null then raise exception 'os_not_found'; end if;
end;
$$;

-- ------------------------------------------------------------
-- 3. Связь аккаунта с Telegram (кнопка на /path)
-- ------------------------------------------------------------
create or replace function public.agora_tg_link()
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare c text; who public.os_tg_people;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into who from public.os_tg_people where user_id = auth.uid();
  delete from public.os_tg_codes where user_id = auth.uid() or expires_at < now();
  c := replace(gen_random_uuid()::text, '-', '');
  insert into public.os_tg_codes (code, user_id, expires_at) values (c, auth.uid(), now() + interval '30 minutes');
  return jsonb_build_object('linked', who.tg_id is not null, 'username', who.username,
    'url', 'https://t.me/' || (select value from public.agora_settings where key = 'tg_bot') || '?start=L' || c);
end;
$$;

create or replace function public.agora_tg_status()
returns jsonb
language sql stable security definer set search_path = public
as $$ select jsonb_build_object('linked', t.tg_id is not null, 'username', t.username)
        from (select 1) one left join public.os_tg_people t on t.user_id = auth.uid() $$;

create or replace function public.agora_tg_unlink()
returns void
language sql volatile security definer set search_path = public
as $$ update public.os_tg_people set user_id = null, state = null where user_id = auth.uid() $$;

-- Для воронки организатора: только количества.
create or replace function public.agora_os_tg_stats()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select case when public.agora_is_coordinator() then jsonb_build_object(
    'started', count(*) filter (where started_at is not null),
    'linked',  count(*) filter (where user_id is not null),
    'joined',  count(*) filter (where in_channel)) end
  from public.os_tg_people
$$;

-- ------------------------------------------------------------
-- 4. Экраны бота
-- ------------------------------------------------------------
create or replace function public.os_tg_error(p text) returns text
language sql immutable as $$
  select case
    when p like '%os_need_consent%'  then 'Сначала подтверди согласие на сайте: agorafundation.com/consent'
    when p like '%os_need_title%'    then 'Напиши коротко, что сделано.'
    when p like '%os_need_link%'     then 'Нужна ссылка на пост. Пришли её вместе с текстом одним сообщением.'
    when p like '%os_bad_link%'      then 'Ссылка должна начинаться с https://'
    when p like '%os_too_many%'      then 'У тебя уже 15 вкладов ждут подтверждения. Подожди, пока организатор их посмотрит.'
    when p like '%os_task_closed%'   then 'Это дело уже закрыто.'
    when p like '%os_task_full%'     then 'На это дело уже набрались люди.'
    when p like '%os_already_taken%' then 'Ты уже брал(а) это дело.'
    when p like '%os_own%'           then 'Свой вклад подтверждает другой организатор.'
    when p like '%os_not_found%'     then 'Запись не найдена: возможно, её уже отменили.'
    when p like '%not allowed%'      then 'Это могут только организаторы.'
    when p like '%too_many_applications%' then 'Сейчас слишком много заявок. Попробуй через час.'
    else 'Что-то пошло не так. Попробуй ещё раз или зайди на agorafundation.com'
  end
$$;

create or replace function public.os_tg_home(p public.os_tg_people)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare nm text; st record; q text; kb jsonb;
begin
  q := '?src=' || coalesce(p.src, 'bot') || coalesce('&ref=' || p.ref_code, '');
  if p.user_id is null then
    return jsonb_build_object('text',
      'Привет' || coalesce(', ' || p.first_name, '') || '! Это бот АГОРЫ — сообщества, которое строит первое поселение на своей земле в Техасе.' || E'\n\n' ||
      'Здесь можно оставить заявку, а участникам — брать дела, отмечать вклад и видеть свой путь.',
      'kb', jsonb_build_array(
        jsonb_build_array(public.os_btn('Хочу участвовать', 'app')),
        jsonb_build_array(public.os_url('Создать аккаунт', 'https://agorafundation.com/register' || q || '&next=/path')),
        jsonb_build_array(public.os_url('У меня есть аккаунт', 'https://agorafundation.com/path' || q || '#telegram')),
        jsonb_build_array(public.os_url('О проекте', 'https://agorafundation.com/' || q), public.os_url('Канал', 'https://t.me/agorausa'))));
  end if;
  select name into nm from public.profiles where id = p.user_id;
  select m.step, s.name_ru into st from public.os_members m join public.os_steps s on s.id = m.step where m.user_id = p.user_id;
  kb := jsonb_build_array(
    jsonb_build_array(public.os_btn('⭐ Мой путь', 'path'), public.os_btn('🛠 Что нужно Агоре', 'board')),
    jsonb_build_array(public.os_btn('✋ Отметить вклад', 'report'), public.os_btn('📋 Мои дела', 'mine')),
    jsonb_build_array(public.os_btn('👥 Пригласить', 'invite'), public.os_url('Сайт', 'https://agorafundation.com/path')));
  if public.agora_is_coordinator() then
    kb := kb || jsonb_build_array(jsonb_build_array(public.os_btn('✅ На подтверждение (' ||
      (select count(*) from public.os_contributions where status = 'pending') || ')', 'queue')));
  end if;
  return jsonb_build_object('text', coalesce(nm, 'Привет') || ', твоя ступень: ' || st.step || ' · ' || st.name_ru || E'\n\nЧто делаем?', 'kb', kb);
end;
$$;

-- Нажатие кнопки или команда. Права проверяют те же функции, что и на сайте.
create or replace function public.os_tg_do(p public.os_tg_people, p_cmd text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  cmd text := split_part(p_cmd, ':', 1); arg text := nullif(split_part(p_cmd, ':', 2), '');
  back jsonb := jsonb_build_array(jsonb_build_array(public.os_btn('← Меню', 'home')));
  s jsonb; n public.os_steps; cur public.os_steps; r record; txt text; txt_b text; kb jsonb := '[]'::jsonb;
begin
  update public.os_tg_people set state = null where tg_id = p.tg_id;

  -- заявка: доступна и без аккаунта
  if cmd = 'app' then
    if p.user_id is not null then return public.os_tg_home(p); end if;
    if p.applied_at > now() - interval '7 days' then
      return jsonb_build_object('text', 'Твоя заявка уже у нас. Чтобы не ждать, можно сразу создать аккаунт и заполнить анкету.', 'kb',
        jsonb_build_array(jsonb_build_array(public.os_url('Создать аккаунт', 'https://agorafundation.com/register?src=bot&next=/path'))) || back);
    end if;
    if arg is null then
      return jsonb_build_object('text', 'Как хочешь участвовать?', 'kb', jsonb_build_array(
        jsonb_build_array(public.os_btn('Приехать и строить', 'app:visit')),
        jsonb_build_array(public.os_btn('Помогать дистанционно', 'app:remote')),
        jsonb_build_array(public.os_btn('Собрать агору рядом с собой', 'app:local')),
        jsonb_build_array(public.os_btn('Предложить проект или идею', 'app:project')),
        jsonb_build_array(public.os_btn('Другое', 'app:other'))) || back);
    end if;
    if arg not in ('visit', 'remote', 'local', 'project', 'other') then return public.os_tg_home(p); end if;
    update public.os_tg_people set state = 'app:' || arg where tg_id = p.tg_id;
    return jsonb_build_object('text', 'Напиши одним сообщением: кто ты, чем занимаешься и что можешь привнести.' || E'\n\n' ||
      'Отправляя сообщение, ты соглашаешься, что мы сохраним его вместе с твоим именем и Telegram, чтобы связаться с тобой. Видят только координаторы АГОРЫ.', 'kb', back);
  end if;

  if cmd = 'home' or p.user_id is null then return public.os_tg_home(p); end if;

  if cmd = 'path' then
    s := public.agora_os_me();
    select * into cur from public.os_steps where id = (s->>'step')::int;
    select * into n from public.os_steps where id = (s->>'step')::int + 1;
    txt := '⭐ Ступень ' || cur.id || ' из 7 · ' || cur.name_ru || E'\n' || cur.about_ru || E'\n\n' ||
      'Очки вклада: ' || (s->>'points') || E'\nДел сделано: ' || (s->>'deeds') || E'\nПришли от тебя: ' || (s->>'invited');
    if n.id is not null then
      txt := txt || E'\n\nДальше — ' || n.name_ru || ':' ||
        E'\n' || case when (s->>'anketa')::boolean then '✓' else '○' end || ' анкета' ||
        E'\n' || case when (s->>'deeds')::int >= n.min_deeds then '✓' else '○' end || ' дела: ' || least((s->>'deeds')::int, n.min_deeds) || ' из ' || n.min_deeds ||
        case when n.min_points > 0 then E'\n' || case when (s->>'points')::int >= n.min_points then '✓' else '○' end || ' очки: ' || least((s->>'points')::int, n.min_points) || ' из ' || n.min_points else '' end ||
        case when n.by_role <> 'auto' then E'\nСтупень присваивает организатор.' else '' end;
    end if;
    select string_agg(b.name_ru || case when array_length(b.tiers, 1) > 1 then ' ' || repeat('I', x.lvl) else '' end, ', ' order by b.ord) into txt_b
      from public.os_badges b
      cross join lateral (select count(*)::int as lvl from unnest(b.tiers) t
        where t <= (select (e->>'count')::int from jsonb_array_elements(s->'badges') e where e->>'key' = b.key)) x
      where x.lvl > 0;
    txt := txt || coalesce(E'\n\nБэджи: ' || txt_b, '');
    if not (s->>'anketa')::boolean then
      kb := jsonb_build_array(jsonb_build_array(public.os_url('Заполнить анкету', 'https://agorafundation.com/anketa')));
    end if;
    return jsonb_build_object('text', txt, 'kb', kb || back);

  elsif cmd = 'board' then
    txt := '🛠 Что сейчас нужно Агоре';
    for r in select * from public.agora_os_board() b where not b.mine and b.taken < b.slots limit 8 loop
      txt := txt || E'\n\n• ' || r.title || ' (+' || r.points || ')' || coalesce(E'\n' || left(r.details, 300), '') ||
        coalesce(E'\nдо ' || to_char(r.due_on, 'DD.MM.YYYY'), '');
      kb := kb || jsonb_build_array(jsonb_build_array(public.os_btn('Беру: ' || left(r.title, 40), 'take:' || r.id)));
    end loop;
    if kb = '[]'::jsonb then txt := 'Свободных дел сейчас нет. Если сделал(а) что-то сам(а), отметь вклад.';
      kb := jsonb_build_array(jsonb_build_array(public.os_btn('✋ Отметить вклад', 'report'))); end if;
    return jsonb_build_object('text', txt, 'kb', kb || back);

  elsif cmd = 'take' then
    perform public.agora_os_take(arg::uuid);
    return jsonb_build_object('text', 'Дело за тобой. Когда закончишь, открой «Мои дела» и нажми «Сделано».', 'kb',
      jsonb_build_array(jsonb_build_array(public.os_btn('📋 Мои дела', 'mine'))) || back);

  elsif cmd = 'mine' then
    txt := '📋 Мои дела';
    for r in select * from public.os_contributions c where c.user_id = p.user_id and c.origin = 'self'
             and c.status in ('taken', 'pending', 'declined') order by c.created_at desc limit 8 loop
      txt := txt || E'\n\n• ' || r.title || ' — ' || case r.status when 'taken' then 'в работе' when 'pending' then 'ждёт подтверждения' else 'не принято' end ||
        coalesce(E'\nОрганизатор: ' || r.review_note, '');
      if r.status <> 'pending' then
        kb := kb || jsonb_build_array(jsonb_build_array(public.os_btn('Сделано: ' || left(r.title, 35), 'done:' || r.id)));
      end if;
      if r.status <> 'declined' then
        kb := kb || jsonb_build_array(jsonb_build_array(public.os_btn('Отменить: ' || left(r.title, 35), 'drop:' || r.id)));
      end if;
    end loop;
    if txt = '📋 Мои дела' then txt := 'Сейчас у тебя нет дел в работе.';
      kb := jsonb_build_array(jsonb_build_array(public.os_btn('🛠 Что нужно Агоре', 'board'))); end if;
    return jsonb_build_object('text', txt, 'kb', kb || back);

  elsif cmd = 'done' then
    update public.os_tg_people set state = 'done:' || (arg::uuid) where tg_id = p.tg_id;
    return jsonb_build_object('text', 'Что получилось? Напиши одним сообщением, можно со ссылкой.', 'kb', back);

  elsif cmd = 'drop' then
    perform public.agora_os_drop(arg::uuid);
    return jsonb_build_object('text', 'Отменено.', 'kb', back);

  elsif cmd = 'report' then
    for r in select * from public.os_kinds where self_report order by ord loop
      kb := kb || jsonb_build_array(jsonb_build_array(public.os_btn(r.name_ru || case when r.points > 0 then ' · +' || r.points else '' end, 'rep:' || r.key)));
    end loop;
    return jsonb_build_object('text', '✋ Что это было?', 'kb', kb || back);

  elsif cmd = 'rep' then
    select * into r from public.os_kinds where key = arg and self_report;
    if r.key is null then return public.os_tg_home(p); end if;
    update public.os_tg_people set state = 'rep:' || r.key where tg_id = p.tg_id;
    return jsonb_build_object('text', r.name_ru || E'.\n\n' || case
        when r.needs_link then 'Пришли ссылку и пару слов одним сообщением.'
        when r.key = 'support' then 'Напиши коротко, чем поддержал(а). Сумму писать не нужно, мы её не храним.'
        else 'Напиши одним сообщением, что сделал(а). Если есть ссылка, добавь её.' end, 'kb', back);

  elsif cmd = 'invite' then
    s := public.agora_os_me();
    return jsonb_build_object('text', '👥 Твоя личная ссылка:' || E'\n\nhttps://agorafundation.com/join?ref=' || (s->>'ref_code') ||
      E'\n\nИли сразу в бот:\nhttps://t.me/' || (select value from public.agora_settings where key = 'tg_bot') || '?start=r' || (s->>'ref_code') ||
      E'\n\nКогда человек зарегистрируется по ней и заполнит анкету, приглашение засчитается тебе.', 'kb', back);

  elsif cmd = 'queue' then
    if not public.agora_is_coordinator() then raise exception 'not allowed'; end if;
    select q.* into r from public.agora_os_queue('pending') q where q.user_id <> p.user_id order by q.created_at limit 1;
    if r.id is null then return jsonb_build_object('text', 'Всё проверено, очередь пуста.', 'kb', back); end if;
    return jsonb_build_object('text', '✋ ' || coalesce(r.name, 'Имя скрыто') || E'\n' || r.title || ' · +' || r.would_give ||
        coalesce(E'\n\n' || left(r.details, 1500), '') || coalesce(E'\n' || r.link, ''),
      'kb', jsonb_build_array(jsonb_build_array(public.os_btn('✅ Подтвердить', 'ok:' || r.id), public.os_btn('Не принять', 'no:' || r.id))) || back);

  elsif cmd in ('ok', 'no') then
    if not public.agora_is_coordinator() then raise exception 'not allowed'; end if;
    select c.title, c.status, pr.name into r from public.os_contributions c left join public.profiles pr on pr.id = c.user_id where c.id = arg::uuid;
    if r.status in ('confirmed', 'declined') then
      return jsonb_build_object('text', 'Уже проверено: ' || r.title || ' — ' || case r.status when 'confirmed' then 'подтверждено' else 'не принято' end || '.',
        'kb', jsonb_build_array(jsonb_build_array(public.os_btn('Следующий', 'queue'))) || back);
    end if;
    perform public.agora_os_review(arg::uuid, cmd = 'ok', null);
    return jsonb_build_object('text', case when cmd = 'ok' then '✅ Подтверждено: ' else 'Не принято: ' end || r.title || ' · ' || coalesce(r.name, '—'),
      'kb', jsonb_build_array(jsonb_build_array(public.os_btn('Следующий', 'queue'))) || back);

  elsif cmd = 'stop' then
    update public.os_tg_people set user_id = null where tg_id = p.tg_id;
    return jsonb_build_object('text', 'Telegram отключён от аккаунта. Подключить снова можно на agorafundation.com/path.');
  end if;
  return public.os_tg_home(p);
end;
$$;

-- Обычный текст: ответ на вопрос бота.
create or replace function public.os_tg_text(p public.os_tg_people, p_text text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  cmd text := split_part(coalesce(p.state, ''), ':', 1); arg text := split_part(coalesce(p.state, ''), ':', 2);
  body text := trim(p_text); url text; ttl text;
  ok_kb jsonb := jsonb_build_array(jsonb_build_array(public.os_btn('⭐ Мой путь', 'path')), jsonb_build_array(public.os_btn('← Меню', 'home')));
begin
  if cmd = '' then return public.os_tg_home(p); end if;
  if body = '' then return jsonb_build_object('text', 'Мне нужен текст. Напиши одним сообщением.'); end if;
  url := substring(body from 'https?://[^\s]+');

  if cmd = 'app' and p.user_id is null then
    if char_length(body) < 10 then return jsonb_build_object('text', 'Напиши чуть подробнее: кто ты и чем занимаешься.'); end if;
    insert into public.applications (name, telegram, format, about, lang, src, ref_code)
    values (left(coalesce(nullif(trim(p.first_name), ''), 'Telegram'), 120), coalesce('@' || p.username, 'id ' || p.tg_id), arg, left(body, 3000), 'ru',
            coalesce(p.src, 'bot'), p.ref_code);
    update public.os_tg_people set state = null, applied_at = now() where tg_id = p.tg_id;
    return jsonb_build_object('text', 'Заявка у нас, спасибо! Мы читаем каждую лично.' || E'\n\n' ||
      'Следующий шаг — аккаунт и анкета (~15 минут). После этого откроется твой путь в Агоре.', 'kb',
      jsonb_build_array(jsonb_build_array(public.os_url('Создать аккаунт', 'https://agorafundation.com/register?src=' || coalesce(p.src, 'bot') ||
        coalesce('&ref=' || p.ref_code, '') || '&next=/path'))));
  end if;
  if p.user_id is null then return public.os_tg_home(p); end if;

  if cmd = 'rep' then
    ttl := trim(split_part(trim(replace(body, coalesce(url, ''), '')), E'\n', 1));
    if ttl = '' then select name_ru into ttl from public.os_kinds where key = arg; end if;
    perform public.agora_os_report(arg, left(ttl, 160), case when body <> ttl then body end, url);
  elsif cmd = 'done' then
    perform public.agora_os_submit(arg::uuid, body, url);
  else
    return public.os_tg_home(p);
  end if;
  update public.os_tg_people set state = null where tg_id = p.tg_id;
  return jsonb_build_object('text', 'Отправлено. Организатор посмотрит, и я напишу тебе итог.', 'kb', ok_kb);
end;
$$;

-- Пост канала → журнал (как в 014, без опроса).
create or replace function public.os_tg_news(u jsonb)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare m jsonb := coalesce(u->'channel_post', u->'edited_channel_post'); txt text; media boolean;
begin
  if lower(coalesce(m->'chat'->>'username', '')) <> (select lower(value) from public.agora_settings where key = 'news_chat') then return; end if;
  txt := coalesce(m->>'text', m->>'caption', '');
  media := m ?| array['photo', 'video', 'animation', 'document', 'video_note'];
  if (txt || coalesce((m->'entities')::text, '') || coalesce((m->'caption_entities')::text, '')) ~* 'agorafundation\.com/news/' then return; end if;
  if m ? 'media_group_id' and exists (select 1 from public.news_posts where media_group = m->>'media_group_id') then
    update public.news_posts set has_media = true,
      text = case when coalesce(text, '') = '' and txt <> '' then txt else text end,
      tag  = case when coalesce(text, '') = '' and txt <> '' then public.agora_news_tag(txt) else tag end
    where media_group = m->>'media_group_id';
    return;
  end if;
  if txt = '' and not media then return; end if;
  insert into public.news_posts (chat_id, chat_username, message_id, media_group, posted_at, text, has_media, tag)
  values ((m->'chat'->>'id')::bigint, m->'chat'->>'username', (m->>'message_id')::bigint, m->>'media_group_id',
          to_timestamp((m->>'date')::bigint), txt, media, public.agora_news_tag(txt))
  on conflict (chat_id, message_id) do update
    set text = excluded.text, has_media = public.news_posts.has_media or excluded.has_media, tag = excluded.tag,
        edited_at = case when u ? 'edited_channel_post' then now() else public.news_posts.edited_at end;
end;
$$;

-- ------------------------------------------------------------
-- 5. Вход: сюда пишет Telegram
-- ------------------------------------------------------------
create or replace function public.agora_tg_hook(jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  u jsonb := $1; secret text; cb jsonb; m jsonb; f jsonb; p public.os_tg_people; res jsonb; pay text; uid uuid; st text; chat text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'agora_tg_hook_secret';
  if secret is null or coalesce(current_setting('request.headers', true)::jsonb->>'x-telegram-bot-api-secret-token', '') <> secret then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  begin
    if u ? 'channel_post' or u ? 'edited_channel_post' then perform public.os_tg_news(u); return '{}'; end if;

    if u ? 'chat_member' then  -- подписка на канал: только факт, без имени
      if lower(coalesce(u->'chat_member'->'chat'->>'username', '')) = (select lower(value) from public.agora_settings where key = 'news_chat') then
        insert into public.os_tg_people (tg_id, in_channel)
        values ((u->'chat_member'->'new_chat_member'->'user'->>'id')::bigint, (u->'chat_member'->'new_chat_member'->>'status') in ('member', 'administrator', 'creator'))
        on conflict (tg_id) do update set in_channel = excluded.in_channel;
      end if;
      return '{}';
    end if;

    if u ? 'my_chat_member' then
      st := u->'my_chat_member'->'new_chat_member'->>'status';
      if u->'my_chat_member'->'chat'->>'type' = 'private' then
        update public.os_tg_people set blocked = (st = 'kicked') where tg_id = (u->'my_chat_member'->'chat'->>'id')::bigint;
      elsif st = 'administrator' then
        select decrypted_secret into chat from vault.decrypted_secrets where name = 'agora_tg_chat_id';
        if chat is not null then
          perform public.os_tg_api('sendMessage', public.os_tg_msg(chat, 'Бот подключён к каналу «' || coalesce(u->'my_chat_member'->'chat'->>'title', '') || '».'));
        end if;
      end if;
      return '{}';
    end if;

    cb := u->'callback_query';
    m := coalesce(cb->'message', u->'message');
    f := coalesce(cb->'from', u->'message'->'from');
    if m is null or f is null or m->'chat'->>'type' <> 'private' or (f->>'is_bot')::boolean then return '{}'; end if;

    insert into public.os_tg_people (tg_id, username, first_name, started_at)
    values ((f->>'id')::bigint, f->>'username', left(f->>'first_name', 100), now())
    on conflict (tg_id) do update set username = excluded.username, first_name = excluded.first_name, blocked = false,
      started_at = coalesce(public.os_tg_people.started_at, now())
    returning * into p;

    pay := coalesce(m->>'text', m->>'caption', '');
    if cb is null and pay ~ '^/start\s+\S' then
      pay := trim(substr(pay, 7));
      if pay ~ '^L[0-9a-f]{32}$' then
        delete from public.os_tg_codes where code = substr(pay, 2) and expires_at > now() returning user_id into uid;
        if uid is null then
          return jsonb_build_object('method', 'sendMessage') || public.os_tg_msg(p.tg_id::text, 'Ссылка устарела. Открой «Мой путь» на сайте и нажми «Подключить Telegram» ещё раз.',
            jsonb_build_array(jsonb_build_array(public.os_url('Мой путь', 'https://agorafundation.com/path#telegram'))));
        end if;
        update public.os_tg_people set user_id = null where user_id = uid;
        update public.os_tg_people set user_id = uid, state = null where tg_id = p.tg_id returning * into p;
        perform public.os_ensure_member(uid);
        update public.os_members set telegram = coalesce(telegram, case when p.username ~ '^[A-Za-z0-9_]{3,64}$' then p.username end) where user_id = uid;
      elsif pay ~* '^r[a-z0-9]{4,12}$' and exists (select 1 from public.os_members where ref_code = upper(substr(pay, 2))) then
        update public.os_tg_people set ref_code = coalesce(ref_code, upper(substr(pay, 2))) where tg_id = p.tg_id returning * into p;
      elsif pay ~ '^[a-z0-9_-]{1,40}$' then
        update public.os_tg_people set src = coalesce(src, pay) where tg_id = p.tg_id returning * into p;
      end if;
      pay := '/start';
    end if;

    -- дальше действуем от имени связанного аккаунта: права те же, что на сайте
    perform set_config('request.jwt.claim.sub', coalesce(p.user_id::text, ''), true);
    perform set_config('request.jwt.claims', case when p.user_id is null then '{}' else jsonb_build_object('sub', p.user_id, 'role', 'authenticated')::text end, true);

    begin
      if cb is not null then res := public.os_tg_do(p, coalesce(cb->>'data', 'home'));
      elsif pay ~ '^/' then
        res := public.os_tg_do(p, case split_part(split_part(substr(pay, 2), ' ', 1), '@', 1)
          when 'path' then 'path' when 'board' then 'board' when 'report' then 'report' when 'mine' then 'mine'
          when 'invite' then 'invite' when 'join' then 'app' when 'stop' then 'stop' else 'home' end);
      else res := public.os_tg_text(p, pay);
      end if;
    exception when others then
      if sqlerrm !~ '^(os_|not allowed|too_many)' then
        insert into public.agora_notify_log (info) values ('tg bot: ' || sqlstate || ' ' || sqlerrm);
      end if;
      res := jsonb_build_object('text', public.os_tg_error(sqlerrm), 'kb', jsonb_build_array(jsonb_build_array(public.os_btn('← Меню', 'home'))));
    end;

    if cb is not null then
      perform public.os_tg_api('answerCallbackQuery', jsonb_build_object('callback_query_id', cb->>'id'));
      return jsonb_build_object('method', 'editMessageText', 'message_id', m->'message_id') || public.os_tg_msg(p.tg_id::text, res->>'text', res->'kb');
    end if;
    return jsonb_build_object('method', 'sendMessage') || public.os_tg_msg(p.tg_id::text, res->>'text', res->'kb');
  exception when others then  -- Telegram всегда получает 200, иначе он шлёт то же самое снова и снова
    insert into public.agora_notify_log (info) values ('tg hook: ' || sqlstate || ' ' || sqlerrm);
    return '{}';
  end;
end;
$$;

-- ------------------------------------------------------------
-- 6. Включение и выключение (только владелец, в SQL Editor)
-- ------------------------------------------------------------
create or replace function public.agora_tg_hook_on()
returns text
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare tok text; sec text; r extensions.http_response; bot text; api text;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'agora_tg_bot_token';
  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS', '8000');
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '20000');
  if tok is null then return 'Нет токена бота: сначала agora_tg_setup (007).'; end if;
  api := 'https://api.telegram.org/bot' || tok || '/';
  select decrypted_secret into sec from vault.decrypted_secrets where name = 'agora_tg_hook_secret';
  if sec is null then
    sec := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    perform vault.create_secret(sec, 'agora_tg_hook_secret', 'Telegram webhook secret');
  end if;
  r := extensions.http_get(api || 'getMe');
  bot := r.content::jsonb->'result'->>'username';
  if bot is null then return 'Telegram не ответил: ' || left(r.content, 200); end if;
  insert into public.agora_settings (key, value) values ('tg_bot', bot) on conflict (key) do update set value = excluded.value;
  r := extensions.http_post(api || 'setWebhook', jsonb_build_object(
    -- ключ публичный (он же в supabaseClient.js); защита — secret_token
    'url', 'https://coohrbdmzfysnenoclbs.supabase.co/rest/v1/rpc/agora_tg_hook?apikey=sb_publishable_nJoq76v_sMb1h5KH_B-TVw_A3kWYSox',
    'secret_token', sec, 'max_connections', 10,
    'allowed_updates', jsonb_build_array('message', 'callback_query', 'channel_post', 'edited_channel_post', 'chat_member', 'my_chat_member'))::text, 'application/json');
  if r.status <> 200 then return 'setWebhook: ' || left(r.content, 300); end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'agora-news-poll';
  r := extensions.http_post(api || 'setMyCommands', jsonb_build_object('commands', jsonb_build_array(
    jsonb_build_object('command', 'start',  'description', 'Меню'),
    jsonb_build_object('command', 'join',   'description', 'Хочу участвовать'),
    jsonb_build_object('command', 'path',   'description', 'Мой путь'),
    jsonb_build_object('command', 'board',  'description', 'Что нужно Агоре'),
    jsonb_build_object('command', 'report', 'description', 'Отметить вклад'),
    jsonb_build_object('command', 'mine',   'description', 'Мои дела'),
    jsonb_build_object('command', 'invite', 'description', 'Пригласить человека'),
    jsonb_build_object('command', 'stop',   'description', 'Отключить Telegram от аккаунта')))::text, 'application/json');
  r := extensions.http_post(api || 'setMyShortDescription', jsonb_build_object('short_description',
    'Бот сообщества АГОРА: заявка, твой путь, дела и вклад. agorafundation.com')::text, 'application/json');
  r := extensions.http_post(api || 'setMyDescription', jsonb_build_object('description',
    'АГОРА — сообщество, которое строит первое поселение на своей земле в Техасе. Здесь можно оставить заявку, взять дело, отметить вклад и видеть свой путь. Нажми «Старт».')::text, 'application/json');
  return 'Готово: бот @' || bot || ' включён.';
end;
$$;

create or replace function public.agora_tg_hook_off()
returns text
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare tok text; r extensions.http_response;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'agora_tg_bot_token';
  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS', '8000');
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '20000');
  r := extensions.http_get('https://api.telegram.org/bot' || tok || '/deleteWebhook');
  perform cron.schedule('agora-news-poll', '* * * * *', 'select public.agora_news_poll()');
  return 'Бот выключен, посты канала снова забирает опрос раз в минуту.';
end;
$$;

-- ------------------------------------------------------------
-- 7. Права
-- ------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'os\_%' or p.proname like 'agora\_tg\_%' or p.proname like 'agora\_os\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'agora\_os\_%' or f.proname in ('agora_tg_link', 'agora_tg_status', 'agora_tg_unlink') then
      execute format('grant execute on function %s to authenticated', f.sig);
    elsif f.proname = 'agora_tg_hook' then
      execute format('grant execute on function %s to anon', f.sig);
    end if;
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';
