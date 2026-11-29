-- ============================================================
-- AGORA — migration 012: каменный амфитеатр вместо Башни-Маяка (2026-11-28)
-- Площадь для публичных выступлений в центре Деревни (d 290, y 50).
-- Домики D1–D7 и башня пока убраны с карты (в 011 они остаются как история).
-- Скала стоит с северо-северо-запада: её центр на истинном азимуте 340°
-- (rotation_deg хранится в осях межевания: 340° − 1,68° ≈ 338°).
-- Расчёт тени на 21 июня: круг в тени в среднем на 65% светового дня,
-- вечером (17–21) — на 96%. Safe to re-run.
-- ============================================================
begin;

alter table public.site_objects drop constraint if exists site_objects_shape_check;
alter table public.site_objects add constraint site_objects_shape_check
  check (shape in ('box', 'house', 'pavilion', 'greenhouse', 'cylinder', 'tower', 'gate', 'rock_wall', 'ring',
                   'ring_path', 'ring_sectors', 'flat', 'flat_dashed', 'pond', 'pole', 'amphitheater'));

delete from public.site_objects
 where id in ('lighthouse', 'cabin_d1', 'cabin_d2', 'cabin_d3', 'cabin_d4', 'cabin_d5', 'cabin_d6', 'cabin_d7');

insert into public.site_objects (id, name_ru, name_en, category, shape, d, y, r, h, rotation_deg, phase, status, built_by, description_ru, visibility)
values ('amphitheater', 'Каменный амфитеатр — площадь для выступлений', 'Stone amphitheatre — the stage square',
        'landmark', 'amphitheater', 290, 50, 15, 12, 338, 1, 'planned', 'Геннадий и Евгений',
        'Площадь для публичных выступлений в центре. Стенка горы стоит так, чтобы летом на восходе и на закате в центре круга была тень.',
        'public')
on conflict (id) do update set
  name_ru = excluded.name_ru, name_en = excluded.name_en, category = excluded.category, shape = excluded.shape,
  d = excluded.d, y = excluded.y, r = excluded.r, h = excluded.h, rotation_deg = excluded.rotation_deg,
  phase = excluded.phase, description_ru = excluded.description_ru;

commit;

notify pgrst, 'reload schema';
