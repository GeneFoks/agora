param([string]$Out = 'C:\agora\db\013_landscape_atlas.sql')
# Генератор SQL: «Атлас озеленения v3» → цифровой двойник (зоны, пути, постройки, каждое растение).
# Координаты сняты с листа «Общий план посадок»: d — м от дороги на запад, y — м от южной границы на север.
$inv = [Globalization.CultureInfo]::InvariantCulture
function N($v) { if ($null -eq $v) { 'null' } else { ([math]::Round([double]$v, 2)).ToString($inv) } }
function Q($s) { if ($null -eq $s -or $s -eq '') { 'null' } else { "'" + ($s -replace "'", "''") + "'" } }
function Arr($a) { if (-not $a -or $a.Count -eq 0) { "'{}'" } else { "'{" + (($a | ForEach-Object { $_ }) -join ',') + "}'" } }

# ─── Породы ──────────────────────────────────────────────────────────────────
# code, name_ru, name_en, kind, crown(Ø м), height(м), color, bloom, fruit, fall, why_ru
$species = @(
 @('LO','Живой дуб','Live oak','tree',18,12,'#4f6e57',@(),@(),@(),'Главное дерево тени: в центре двора жилого кольца и два у павильона, к юго-западу.'),
 @('CE','Техасский вяз','Cedar elm','tree',12,12,'#a8bd7a',@(),@(),@(),'Тень у парковки и вдоль служебной дороги, четыре — у служебной площадки форума.'),
 @('CK','Дуб шинкапин','Chinkapin oak','tree',9,12,'#b08a50',@(),@(),@(11),'Местный дуб вместо китайской фисташки: она дичает в природе Центрального Техаса, а шинкапин устойчив к увяданию дубов. Стоит вдоль служебной дороги.'),
 @('DW','Пустынная ива','Desert willow','tree',6,6,'#d996a8',@(5,6,7,8,9),@(),@(),'Сухой сад на самом солнце, без полива. Ивы цветут всё лето.'),
 @('SAB','Пальма сабаль','Sabal palm','palm',4,5,'#4e9c9a',@(),@(),@(),'Экзотическая «рамка» у входа и со стороны бань и деревни. Пережили мороз 2021 года, корневой гнилью не болеют.'),
 @('CM','Креп-мирт','Crape myrtle','tree',5,5,'#a8506e',@(6,7,8,9),@(),@(),'Шесть креп-миртов вокруг форума — цветут с июня по сентябрь.'),
 @('TML','Техасский горный лавр','Texas mountain laurel','tree',5,4,'#9a7ab8',@(3),@(),@(),'Закрывает фасад ангара с севера.'),
 @('OLV','Олива','Olive','tree',6,6,'#a3a99a',@(),@(10,11),@(),'Оливы с южной стороны ангара.'),
 @('PEC','Пекан','Pecan','tree',16,18,'#8c8a5e',@(),@(10,11),@(),'Пекану нужен сосед с другим типом цветения: 3 Pawnee (тип I) и 2 Kiowa (тип II) опыляют друг друга. Сажать, когда к зоне 13 дотянут воду.'),
 @('MUL','Шелковица Pakistan','Pakistan mulberry','tree',9,9,'#8a6aa0',@(),@(4,5,6),@(),'Быстрая тень и ягоды в мае. Стоит далеко от гамаков и тропы: пятна от ягод никому не мешают.'),
 @('PER','Хурма','Persimmon','tree',7,6,'#d9844a',@(),@(10,11,12),@(),'Самая высокая точка оси сада. Зимой оранжевые плоды на голых ветках. Одно дерево как проверка на гниль.'),
 @('JUJ','Зизифус','Jujube','tree',5,6,'#93955a',@(),@(8,9,10),@(),'Самый выносливый: жара, засуха, щелочь. Сорта рядом опыляют друг друга. Колючки — подальше от тропы.'),
 @('FIG','Инжир','Fig','tree',6,5,'#2f5a45',@(),@(6,7,8),@(),'Быстрее всех даёт густую тень над гамаками. Плоды срывают прямо с гамака. Летом собирать вовремя, чтобы не было ос.'),
 @('POM','Гранат','Pomegranate','tree',4,4,'#b9505a',@(5,6),@(9,10,11),@(),'Самые нарядные: красные цветы в мае–июне, плоды-фонарики осенью. Низкие, не закрывают вид. Корневой гнили не боятся.'),
 @('FEI','Фейхоа','Feijoa','shrub',3,3,'#a7aca8',@(5),@(10,11),@(),'Вечнозелёный серебристый фон круглый год. Закрывает сад от северного ветра. Цветы и плоды съедобны.'),
 @('CIT','Цитрус в кадке','Citrus in a tub','tub',1.6,1.6,'#e2b84a',@(3,4),@(11,12,1),@(),'Аромат цветов прямо у отдыхающих. На сильный мороз кадки заносят в баню или дом.'),
 @('LQ','Мушмула японская','Loquat','tree',4,5,'#6c8a3c',@(11,12),@(3,4),@(),'Вечнозелёная, тропический вид, цветёт зимой. Плоды весной — если не побьёт мороз.'),
 @('MP','Мексиканская слива','Mexican plum','tree',5,5,'#e6d6e2',@(2,3),@(),@(),'Местное дерево. Белое цветение в феврале, плоды для джема и птиц.'),
 @('RB','Оклахомский багрянник','Oklahoma redbud','tree',5,6,'#c45a92',@(3),@(),@(),'Розовое облако цветов в марте, глянцевые листья, растёт на щелочной глине.'),
 @('JUN','Можжевельник «Taylor»','Taylor juniper','column',1.4,6,'#2f4a42',@(),@(),@(),'Узкие тёмные колонны вместо кипарисов. Местный вид, засуха и щелочь не страшны. Горючий — не у бань, костров и домов.'),
 @('BAY','Лавр благородный','Bay laurel','tub',1.6,2,'#6c8a4c',@(),@(),@(),'Листья для бани и кухни. Ниже −10 °C заносить в техническое помещение.'),
 @('PB','Цезальпиния','Pride of Barbados','shrub',2,2.5,'#e07a30',@(6,7,8,9,10),@(),@(),'Огненные цветы с июня по октябрь. Зимой отмерзает до земли и весной отрастает.'),
 @('BB','Ежевика бесшипная','Thornless blackberry','shrub',1.6,1.5,'#4a3a5a',@(),@(5,6),@(),'Сорта Arapaho и Natchez. Ягоды в мае–июне, без колючек — удобно собирать.'),
 @('AGV','Агава, юкка, опунция','Agave, yucca, prickly pear','agave',1.4,1.2,'#5a9aa8',@(),@(),@(),'Сухой сад на самом солнце, без полива. Под ЛЭП — только низкие посадки.'),
 @('BAN','Банан','Banana','banana',3,4,'#7aa040',@(),@(),@(),'«Банановые джунгли» вокруг кольца бань.'),
 @('BAM','Кустовой бамбук','Clumping bamboo','bamboo',2,4.5,'#9aa840',@(),@(),@(),'Зелёная стена между кольцом бань и служебной дорогой.'),
 @('HED','Яупон','Yaupon holly','shrub',2.3,2.5,'#4a6e50',@(),@(11,12,1),@(),'Живая изгородь с трёх сторон RV; южное примыкание оставлено для заезда.'),
 @('ROS','Розмарин','Rosemary','bed',1,0.8,'#6e8e86',@(2,3,4),@(),@(),'Бордюры у бань — травы для бани и кухни.'),
 @('ERC','Красный кедр','Eastern red cedar','column',3,9,'#3f5e44',@(),@(),@(),'Северный ряд ветрозащиты ≈74 м, через 3,5 м. Кедр держать от построек на 10 м и дальше — он горючий.'),
 @('YAU','Яупон (ветрозащита)','Yaupon (windbreak)','shrub',2.5,3,'#4a6e50',@(),@(11,12,1),@(),'Южный ряд ветрозащиты, в шахматку с кедром, через 3 м.'),
 @('AGR','Агарита','Agarita','shrub',2,2,'#8aa060',@(2,3),@(5,6),@(),'Южный ряд ветрозащиты, в шахматку с кедром, через 3 м.'),
 @('TXP','Техасская хурма','Texas persimmon','tree',3,4,'#6a5a48',@(),@(7,8),@(),'Южный ряд ветрозащиты, в шахматку с кедром, через 3 м.'),
 @('POS','Падуб possumhaw','Possumhaw','shrub',3,4,'#7a9a7a',@(),@(11,12,1,2),@(),'Местный кустарник у ручья: красные ягоды всю зиму. В русле ничего не сажаем.'),
 @('RLD','Кизил roughleaf dogwood','Roughleaf dogwood','shrub',3,3,'#8aa58a',@(5),@(),@(),'Местный кустарник у ручья. В русле ничего не сажаем.'),
 @('ELB','Elbowbush','Elbowbush','shrub',2.5,2.5,'#9ab09a',@(2,3),@(),@(),'Местный кустарник у ручья. В русле ничего не сажаем.')
)
$spIndex = @{}; $i = 0; foreach ($s in $species) { $spIndex[$s[0]] = $s; $i++ }

# ─── Растения ────────────────────────────────────────────────────────────────
$plants = New-Object System.Collections.ArrayList
function P($code, $num, $d, $y, $phase, $label) {
  $sp = $spIndex[$code]; if (-not $sp) { throw "no species $code" }
  if (-not $label) { $label = "$code-$num" }
  $id = ($label.ToLower() -replace '[^a-z0-9]+', '_').Trim('_')
  [void]$plants.Add([pscustomobject]@{ id = $id; code = $code; name = "$($sp[1]) $label"; d = $d; y = $y; r = $sp[4] / 2; h = $sp[5]; phase = $phase })
}
# Зона 01 — ворота и гостевая парковка
P CE 1 29 31 1; P CE 2 49 33 1
P DW 1 11 27.5 1; P DW 2 18.5 29 1; P DW 3 39 32 1
P SAB 1 56.5 28.5 1; P SAB 2 58.5 31.5 1; P SAB 3 57 15.5 1; P SAB 4 58.5 12.5 1
P JUN 1 59.5 15.5 1; P JUN 2 59.5 28.5 1; P JUN 3 63 15.5 1; P JUN 4 63 28.5 1; P JUN 5 59.5 9.5 1; P JUN 6 59.5 40 1
$k = 1; foreach ($yy in 11, 14, 17, 28, 31, 34, 37, 40) { P AGV $k 64 $yy 1; $k++ }              # у стены, со стороны участка
# под ЛЭП — вдоль настоящей (скошенной) линии фасада, в 1,5 м от границы
foreach ($yy in 6, 9, 12, 15, 18, 21, 24, 27, 30) { $fr = if ($yy -le 24.25) { 7.5 - 4.59 * $yy / 24.25 } else { 2.9 - 2.9 * ($yy - 24.25) / 7.57 }; P AGV $k ($fr + 1.5) $yy 1; $k++ } # под ЛЭП у дороги
# Зона 02 — RV, техпомещение; изгородь из яупона буквой П
for ($j = 0; $j -lt 14; $j++) { P HED ('{0:D2}' -f ($j + 1)) (99 - $j * 25 / 13) 25.5 1 }
for ($j = 0; $j -lt 5; $j++) { P HED ('{0:D2}' -f ($j + 15)) 99.5 (23.5 - $j * 2) 1 }
for ($j = 0; $j -lt 5; $j++) { P HED ('{0:D2}' -f ($j + 20)) 73.5 (23.5 - $j * 2) 1 }
P CE 7 112 12.4 2; P CK 1 124 12.4 2; P CE 8 136 12.4 2; P CK 2 148 12.4 2
# Зона 03 — кольцо бань (центр d 166, y 36)
for ($j = 0; $j -lt 13; $j++) { P BAM ($j + 1) (178 - $j * 2) 12.5 1 }
P LQ 1 182 13 1; P LQ 2 150 13 1
P BAY 1 162 30 1; P BAY 2 170 30 1
$g = @(@(187, 53), @(175, 60.5), @(139, 44)); $n = 1
foreach ($c in $g) { foreach ($o in @(@(0, 0), @(1.8, 1), @(-0.8, 1.9))) { P BAN $n ($c[0] + $o[0]) ($c[1] + $o[1]) 1; $n++ } }
$n = 1; foreach ($yy in 33.5, 38.5) { for ($j = 0; $j -lt 6; $j++) { P ROS $n (190 + $j * 2) $yy 1; $n++ } }
P CE 9 185 12.3 2
# Зона 04 — Сад Агоры (дворик с гамаками, центр d 214.6, y 35.4)
P FIG 1 221.6 42.9 1; P FIG 2 207.5 42.9 1; P FIG 3 221.6 28.5 1; P FIG 4 207.5 28.5 1
$n = 1; foreach ($dd in 223.6, 218, 211.8, 205.3) { P POM $n $dd 48.7 1; $n++ }
$n = 1; foreach ($dd in 222.1, 217.1, 212, 206.9) { P JUJ $n $dd 54.5 1; $n++ }
P MUL 1 224.6 61.8 1; P PER 1 214.6 61.8 1; P MUL 2 204.5 61.8 1
for ($j = 0; $j -lt 9; $j++) { P FEI ($j + 1) (227.2 - $j * 3.1) 66.8 1 }
P SAB 5 197.6 38.4 1; P SAB 6 197.6 33.6 1; P SAB 7 231.7 38.4 1; P SAB 8 231.7 33.6 1
P CIT 1 217.4 29.9 1; P CIT 2 211.8 29.9 1
foreach ($yy in 24.3, 20.5) { foreach ($dd in 226.3, 221.4, 216.5, 211.8, 207.1) { P AGV $k $dd $yy 1; $k++ } }
$n = 1; foreach ($dd in 223, 219.4, 215.8, 212.2, 208.6, 205) { P PB $n $dd 17 1; $n++ }
P DW 4 226.5 13 1; P DW 5 202.6 13 1
# Зона 05 — жилое кольцо (центр d 261.5, y 41.6)
P LO 1 264.4 45.7 2
P FIG 5 285.4 59 2; P FIG 6 260 71.8 2; P FIG 7 235.5 53.7 2; P FIG 8 278.8 16.2 2
P POM 5 280.3 66.8 2; P POM 6 248.8 68.5 2; P POM 7 234.9 28.2 2
P JUJ 5 271.3 71.3 2; P JUJ 6 239.6 61.6 2; P JUJ 7 243.9 17.4 2
$n = 1; foreach ($b in -54, -18, 18) { $rad = $b * [math]::PI / 180; P RB $n (261.5 - 24 * [math]::Sin($rad)) (41.6 + 24 * [math]::Cos($rad)) 1; $n++ }
P CK 3 269 12.4 2; P CE 10 293 12.3 2
# Зона 06 — ангар, павильон, форум
P LO 2 372.2 51 2; P LO 3 390.2 47.6 2
P CM 1 360.6 65 2; P CM 2 373.8 56.2 2; P CM 3 387.6 64 2; P CM 4 388 79.3 2; P CM 5 375 87.5 2; P CM 6 361 80 2
$n = 1; foreach ($dd in 346.6, 339, 331.4) { P TML $n $dd 50.8 2; P OLV $n $dd 27.7 2; $n++ }
P CE 3 399.8 15.3 2; P CE 4 389.8 15.3 2; P CE 5 373.8 15.3 2; P CE 6 360.8 15.3 2
foreach ($b in 30, 90, 150, 210, 270, 330) { $rad = $b * [math]::PI / 180; P AGV $k (374.4 - 18 * [math]::Sin($rad)) (72.1 + 18 * [math]::Cos($rad)) 2; $k++ }
P RB 4 393 84 1; P RB 5 356 84 1
P CK 4 305.2 12.7 2; P CE 11 317.2 12.7 2; P CK 5 329 12.7 2
# Зона 07 — ферма, теплица, пеканы, ветрозащита
P PEC 1 500 97.3 2 'PEC-1'; P PEC 2 480.4 106.3 2; P PEC 3 459.5 97.8 2; P PEC 4 439.1 105.8 2; P PEC 5 424.6 93.9 2
for ($j = 0; $j -lt 10; $j++) { P BB ($j + 1) (481 - $j * 2.5) 70.5 1 }
$a0 = @(418, 115.3); $a1 = @(489.7, 132); $L = [math]::Sqrt([math]::Pow($a1[0] - $a0[0], 2) + [math]::Pow($a1[1] - $a0[1], 2))
$ux = ($a1[0] - $a0[0]) / $L; $uy = ($a1[1] - $a0[1]) / $L; $nx = -$uy; $ny = $ux
for ($j = 0; $j -lt 21; $j++) { $t = $j * 3.5; P ERC ($j + 1) ($a0[0] + $ux * $t + $nx) ($a0[1] + $uy * $t + $ny) 2 ("WB-C" + ($j + 1)) }
$wbs = @('YAU', 'AGR', 'TXP')
for ($j = 0; $j -lt 25; $j++) { $t = 0.75 + $j * 3; P $wbs[$j % 3] ($j + 1) ($a0[0] + $ux * $t - $nx) ($a0[1] + $uy * $t - $ny) 2 ("WB-S" + ($j + 1)) }
# Зона 08 — звёздная поляна и ручей
P MP 1 558.4 66.4 1; P MP 2 559.4 43.7 1; P MP 3 539.8 41.5 1
$sh = @(@('POS', 640, 50), @('RLD', 656, 17.6), @('ELB', 588, 23.2)); $n = 1
foreach ($c in $sh) { foreach ($o in @(@(0, 0), @(2.2, 1.4), @(-1.2, 2.2))) { P $c[0] $n ($c[1] + $o[0]) ($c[2] + $o[1]) 1 ("SH-" + $n); $n++ } }

# ─── Постройки и площадки ───────────────────────────────────────────────────
# id, name_ru, category, shape, d, y, w, l, h, r, rot, phase, status, visibility
$objs = @(
 @('culvert','Въезд с CR 132 и переезд над канавой (culvert)','infrastructure','box',2,5,8,7,0.2,$null,0,1,'planned','public'),
 @('parking_p1','Гостевая парковка P1 — 21 место (19 обычных + 2 для людей с инвалидностью)','parking','flat',32,16.5,46,15,$null,$null,0,1,'planned','public'),
 @('gate','Арка — главный вход','landmark','gate',61,22,1.2,10,5.5,$null,0,1,'planned','public'),
 @('rock_fence_s','Каменная стена у входа, южное крыло','landmark','rock_wall',61,13,1,8,1.8,$null,0,1,'planned','public'),
 @('rock_fence_n','Каменная стена у входа, северное крыло','landmark','rock_wall',61,35,1,16,1.8,$null,0,1,'planned','public'),
 @('rv_1','RV основателя (Евгений)','residence','box',95.5,18,2.6,11,3.4,$null,0,0,'planned','members'),
 @('rv_2','RV основателя (Геннадий)','residence','box',90.5,18,2.6,11,3.4,$null,0,0,'planned','members'),
 @('rv_3','Место RV под аренду №1 (5 × 12 м)','lodging','flat_dashed',85.5,18,5,12,$null,$null,0,2,'planned','public'),
 @('rv_4','Место RV под аренду №2 (5 × 12 м)','lodging','flat_dashed',80.5,18,5,12,$null,$null,0,2,'planned','public'),
 @('tech','Техническое помещение 3 × 5 м','utility','box',77.5,21.5,3,5,3,$null,0,0,'planned','public'),
 @('nursery','Питомник: 25 деревьев в мягких горшках (место уточнить на разметке)','farm','flat_dashed',115.5,20,15,10,$null,$null,0,1,'planned','public'),
 @('bath_ring','Кольцо пяти бань — общая насыпь Ø45 м, двор Ø18 м','wellness','berm_ring',166,36,$null,$null,1.2,22.5,0,2,'planned','public'),
 @('bath_b1','Баня B1','wellness','house',157,48,4,3,3,$null,36,2,'planned','public'),
 @('bath_b2','Баня B2','wellness','house',175,48,4,3,3,$null,-36,2,'planned','public'),
 @('bath_b3','Баня B3','wellness','house',180.5,31.2,4,3,3,$null,-108,2,'planned','public'),
 @('bath_b4','Баня B4','wellness','house',166,20.5,4,3,3,$null,180,2,'planned','public'),
 @('bath_b5','Баня B5','wellness','house',151.5,31.2,4,3,3,$null,108,2,'planned','public'),
 @('bath_pool','Малый бассейн 6 × 3 м','water','pond',166,40,6,3,$null,$null,0,2,'planned','public'),
 @('bath_plunge','Купель Ø2 м','wellness','cylinder',171,38.5,$null,$null,0.6,1,0,2,'planned','public'),
 @('bath_fire','Костровая зона Ø2,4 м','feature','ring',166,32,$null,$null,0.4,1.2,0,2,'planned','public'),
 @('hammock_court','Сад Агоры: дворик с гамаками 10 × 10 м','feature','flat',214.6,35.4,10,10,$null,$null,0,1,'planned','public'),
 @('homes_ring','Жилое кольцо Ø54 м, двор Ø30 м','residence','berm_ring',261.5,41.6,$null,$null,0.6,27,0,3,'planned','public'),
 @('hangar','Ангар 24 × 15 м','building','box',338.4,39.8,24,15,7,$null,0,2,'planned','public'),
 @('pavilion','Павильон 6,1 × 12,2 м','building','pavilion',349.4,59.7,12.2,6.1,4.5,$null,0,2,'planned','public'),
 @('amphitheater','Форум — каменный амфитеатр для выступлений','landmark','amphitheater',374.4,72.1,$null,$null,8,12,338,2,'planned','public'),
 @('parking_p2','Служебная площадка P2','parking','flat',381.5,25.8,43,17,$null,$null,0,2,'planned','public'),
 @('greenhouse','Теплица 15 × 11 м','farm','greenhouse',448,30,14,11,3.5,$null,0,2,'planned','public'),
 @('star_meadow','Звёздная поляна — круг низкой бизоньей травы Ø15 м','feature','disc',548,55,$null,$null,$null,7.5,0,1,'planned','public')
)
# 10 домов жилого кольца
$hb = @(72, 36, 0, -36, -72, -108, -144, 180, 144, 108)
for ($j = 0; $j -lt 10; $j++) {
  $rad = $hb[$j] * [math]::PI / 180
  $objs += , @("home_h$($j + 1)", "Дом H$($j + 1)", 'lodging', 'house', (261.5 - 21 * [math]::Sin($rad)), (41.6 + 21 * [math]::Cos($rad)), 6, 5, 4, $null, $hb[$j], 3, 'planned', 'public')
}
# 6 посадочных блоков фермы
$n = 1; foreach ($yy in 62.9, 52.9, 43.35) { foreach ($dd in 467.5, 435.2) { $objs += , @("farm_b$n", "Ферма: посадочный блок $n (29 × 8 м)", 'farm', 'flat', $dd, $yy, 29, 7.8, $null, $null, 0, 2, 'planned', 'public'); $n++ } }

# ─── Пути ────────────────────────────────────────────────────────────────────
$paths = @(
 @('sr_main','Служебный проезд 6 м вдоль южной границы','road',1,'planned',6,'[[0,5],[70,5],[76,8.5],[529,8.5],[529,29.7],[514,29.7]]'),
 @('sr_p2','Проезд к площадке P2','road',2,'planned',4,'[[406,8.5],[406,37],[401,41]]'),
 @('sr_hangar','Проезд к ангару','road',2,'planned',4,'[[339,8.5],[339,22],[354,24.5]]'),
 @('guest_walk','Гостевая тропа: от арки до звёздной поляны','walkway',1,'planned',3,'[[61,22],[68,26],[80,32],[100,31.5],[130,36.5],[143.5,36],[188.5,36],[197,36],[214.6,35.4],[232,37],[234.5,41.6],[288.5,41.6],[300,46],[310,52],[330,57],[345,60],[360,63],[372,58],[385,58],[392,61],[405,56],[425,58],[440,59],[457,58],[470,66],[494,75],[539,63.5]]'),
 @('creek','Ручей','creek',0,'done',3,'[[675,21.6],[662,30.9],[650,33.5],[635,31.9],[620,20.6],[602,9.6],[584.4,0]]')
)

# ─── Зоны атласа ─────────────────────────────────────────────────────────────
$zones = @(
 @('z01_entry','01 · Ворота и гостевая парковка','Gate and guest parking',0,70,'#D3D1C7','false',1),
 @('z02_rv','02 · RV, техпомещение, питомник','RV, tech room, nursery',70,128,'#E8E0C8','false',2),
 @('z03_baths','03 · Кольцо пяти бань','Ring of five baths',128,197,'#F5C4B3','false',3),
 @('z04_garden','04 · Сад Агоры','Agora garden',197,236,'#F0D9A8','false',4),
 @('z05_homes','05 · Жилое кольцо','Homes ring',236,310,'#CECBF6','false',5),
 @('z06_events','06 · Ангар, павильон и форум','Hangar, pavilion and forum',310,400,'#F2CBB8','false',6),
 @('z07_farm','07 · Ферма, теплица и сад','Farm, greenhouse and orchard',400,515,'#C0DD97','false',7),
 @('z08_meadow','08 · Звёздная поляна','Star meadow',515,560,'#EAF3DE','false',8),
 @('z08_creek','08 · Ручей — прибрежная полоса, без построек','Creek buffer — no building',560,695,'#B5D4F4','true',9)
)

# ─── SQL ─────────────────────────────────────────────────────────────────────
$sb = New-Object System.Text.StringBuilder
function W($s) { [void]$sb.AppendLine($s) }
W '-- ============================================================'
W '-- AGORA — migration 013: «Атлас озеленения v3» на 3D-карте (2026-12-14)'
W '-- Генплан атласа заменяет мастер-план v2: 9 зон, пути, постройки и каждое'
W '-- растение отдельной записью (порода, номер как в атласе, очередь посадки).'
W '-- Сгенерировано скриптом из координат листа «Общий план посадок».'
W '-- Старые объекты v2 удаляются (кроме водомера, щита и датчика ручья).'
W '-- ============================================================'
W 'begin;'
W ''
W '-- Породы (справочник для карточек: цветение, плоды, «почему здесь»)'
W 'create table if not exists public.site_plant_species ('
W "  code     text primary key check (code ~ '^[A-Z]{2,4}`$'),"
W '  name_ru  text not null,'
W '  name_en  text,'
W "  kind     text not null check (kind in ('tree', 'palm', 'shrub', 'column', 'agave', 'banana', 'bamboo', 'tub', 'bed')),"
W '  crown    numeric not null,'
W '  height   numeric not null,'
W "  color    text not null check (color ~ '^#[0-9A-Fa-f]{6}`$'),"
W "  bloom    smallint[] not null default '{}',"
W "  fruit    smallint[] not null default '{}',"
W "  fall     smallint[] not null default '{}',"
W '  why_ru   text,'
W '  why_en   text,'
W '  sort     integer not null default 0'
W ');'
W 'alter table public.site_plant_species enable row level security;'
W 'drop policy if exists site_plant_species_read on public.site_plant_species;'
W 'drop policy if exists site_plant_species_edit on public.site_plant_species;'
W 'create policy site_plant_species_read on public.site_plant_species for select to anon, authenticated using (true);'
W 'create policy site_plant_species_edit on public.site_plant_species for all to authenticated using (public.agora_is_coordinator()) with check (public.agora_is_coordinator());'
W 'revoke all on public.site_plant_species from anon, authenticated;'
W 'grant select on public.site_plant_species to anon, authenticated;'
W 'grant insert, update, delete on public.site_plant_species to authenticated;'
W ''
W '-- Растение = объект категории plant со ссылкой на породу'
W 'alter table public.site_objects add column if not exists species text references public.site_plant_species(code) on update cascade;'
W 'alter table public.site_objects drop constraint if exists site_objects_category_check;'
W "alter table public.site_objects add constraint site_objects_category_check check (category in ('building', 'residence', 'lodging', 'wellness', 'farm', 'utility', 'infrastructure', 'parking', 'landmark', 'feature', 'water', 'reserve', 'plant'));"
W 'alter table public.site_objects drop constraint if exists site_objects_shape_check;'
W "alter table public.site_objects add constraint site_objects_shape_check check (shape in ('box', 'house', 'pavilion', 'greenhouse', 'cylinder', 'tower', 'gate', 'rock_wall', 'ring', 'ring_path', 'ring_sectors', 'flat', 'flat_dashed', 'pond', 'pole', 'amphitheater', 'berm_ring', 'disc', 'plant'));"
W 'alter table public.site_paths drop constraint if exists site_paths_type_check;'
W "alter table public.site_paths add constraint site_paths_type_check check (type in ('ribbon_road', 'road', 'track', 'trail', 'walkway', 'hedge', 'utility', 'creek'));"
W ''
W '-- Убираем мастер-план v2'
W "delete from public.site_objects where id not in ('water_meter', 'power_panel', 'creek_gauge');"
W 'delete from public.site_paths;'
W 'delete from public.site_tree_areas;'
W 'delete from public.site_zones;'
W "update public.site_objects set d = 3,    y = 29,   name_ru = 'Водомер у въезда' where id = 'water_meter';"
W "update public.site_objects set d = 77.5, y = 15.5 where id = 'power_panel';"
W "update public.site_objects set d = 642,  y = 30   where id = 'creek_gauge';"
W ''
W 'insert into public.site_zones (id, name_ru, name_en, d_from, d_to, color, no_build, sort) values'
W (($zones | ForEach-Object { "  ($(Q $_[0]), $(Q $_[1]), $(Q $_[2]), $(N $_[3]), $(N $_[4]), $(Q $_[5]), $($_[6]), $($_[7]))" }) -join ",`n")
W 'on conflict (id) do update set name_ru = excluded.name_ru, name_en = excluded.name_en, d_from = excluded.d_from, d_to = excluded.d_to, color = excluded.color, no_build = excluded.no_build, sort = excluded.sort;'
W ''
W 'insert into public.site_paths (id, name_ru, type, phase, status, width, points, closed) values'
W (($paths | ForEach-Object { "  ($(Q $_[0]), $(Q $_[1]), $(Q $_[2]), $($_[3]), $(Q $_[4]), $(N $_[5]), '$($_[6])'::jsonb, false)" }) -join ",`n")
W 'on conflict (id) do update set name_ru = excluded.name_ru, type = excluded.type, phase = excluded.phase, status = excluded.status, width = excluded.width, points = excluded.points;'
W ''
W 'insert into public.site_plant_species (code, name_ru, name_en, kind, crown, height, color, bloom, fruit, fall, why_ru, sort) values'
$rows = @(); $si = 0
foreach ($s in $species) { $si++; $rows += "  ($(Q $s[0]), $(Q $s[1]), $(Q $s[2]), $(Q $s[3]), $(N $s[4]), $(N $s[5]), $(Q $s[6]), $(Arr $s[7]), $(Arr $s[8]), $(Arr $s[9]), $(Q $s[10]), $si)" }
W ($rows -join ",`n")
W 'on conflict (code) do update set name_ru = excluded.name_ru, name_en = excluded.name_en, kind = excluded.kind, crown = excluded.crown, height = excluded.height, color = excluded.color, bloom = excluded.bloom, fruit = excluded.fruit, fall = excluded.fall, why_ru = excluded.why_ru, sort = excluded.sort;'
W ''
W 'insert into public.site_objects (id, name_ru, category, shape, d, y, w, l, h, r, rotation_deg, phase, status, visibility) values'
W (($objs | ForEach-Object { "  ($(Q $_[0]), $(Q $_[1]), $(Q $_[2]), $(Q $_[3]), $(N $_[4]), $(N $_[5]), $(N $_[6]), $(N $_[7]), $(N $_[8]), $(N $_[9]), $(N $_[10]), $($_[11]), $(Q $_[12]), $(Q $_[13]))" }) -join ",`n")
W 'on conflict (id) do update set name_ru = excluded.name_ru, category = excluded.category, shape = excluded.shape, d = excluded.d, y = excluded.y, w = excluded.w, l = excluded.l, h = excluded.h, r = excluded.r, rotation_deg = excluded.rotation_deg, phase = excluded.phase, visibility = excluded.visibility;'
W ''
W "-- Растения: $($plants.Count) шт."
W 'insert into public.site_objects (id, name_ru, category, shape, species, d, y, r, h, phase, status, visibility) values'
W (($plants | ForEach-Object { "  ($(Q $_.id), $(Q $_.name), 'plant', 'plant', $(Q $_.code), $(N $_.d), $(N $_.y), $(N $_.r), $(N $_.h), $($_.phase), 'planned', 'public')" }) -join ",`n")
W 'on conflict (id) do update set name_ru = excluded.name_ru, species = excluded.species, d = excluded.d, y = excluded.y, r = excluded.r, h = excluded.h, phase = excluded.phase;'
W ''
W 'commit;'
W ''
W "notify pgrst, 'reload schema';"
[IO.File]::WriteAllText($Out, $sb.ToString(), (New-Object Text.UTF8Encoding $false))
"plants: $($plants.Count); objects: $($objs.Count); species: $($species.Count)"
$plants | Group-Object code | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Count)" } | Out-String
$dup = $plants | Group-Object id | Where-Object Count -gt 1; if ($dup) { "DUPLICATE IDS: " + ($dup.Name -join ', ') }

# ─── JSON для локальной проверки (не публикуется) ───────────────────────────
$J = [ordered]@{}
$J.zones = @($zones | ForEach-Object { [ordered]@{ id = $_[0]; name_ru = $_[1]; name_en = $_[2]; d_from = $_[3]; d_to = $_[4]; color = $_[5]; no_build = ($_[6] -eq 'true'); sort = $_[7]; visibility = 'public' } })
$J.paths = @($paths | ForEach-Object { [ordered]@{ id = $_[0]; name_ru = $_[1]; type = $_[2]; phase = $_[3]; status = $_[4]; width = $_[5]; points = ($_[6] | ConvertFrom-Json); closed = $false; visibility = 'public' } })
$ob = @($objs | ForEach-Object { [ordered]@{ id = $_[0]; name_ru = $_[1]; category = $_[2]; shape = $_[3]; d = $_[4]; y = $_[5]; w = $_[6]; l = $_[7]; h = $_[8]; r = $_[9]; rotation_deg = $_[10]; phase = $_[11]; status = $_[12]; visibility = $_[13]; photos = @() } })
$ob += @($plants | ForEach-Object { [ordered]@{ id = $_.id; name_ru = $_.name; category = 'plant'; shape = 'plant'; species = $_.code; d = $_.d; y = $_.y; r = $_.r; h = $_.h; rotation_deg = 0; phase = $_.phase; status = 'planned'; visibility = 'public'; photos = @() } })
$ob += [ordered]@{ id = 'water_meter'; name_ru = 'Водомер у въезда'; category = 'utility'; shape = 'box'; d = 3; y = 29; w = 0.6; l = 0.6; h = 0.4; rotation_deg = 0; phase = 0; status = 'planned'; visibility = 'public'; photos = @() }
$J.objects = $ob
$J.species = @($species | ForEach-Object { [ordered]@{ code = $_[0]; name_ru = $_[1]; name_en = $_[2]; kind = $_[3]; crown = $_[4]; height = $_[5]; color = $_[6]; bloom = @($_[7]); fruit = @($_[8]); fall = @($_[9]); why_ru = $_[10] } })
[IO.File]::WriteAllText('C:\agora\_atlas_tmp\atlas.json', ($J | ConvertTo-Json -Depth 6 -Compress), (New-Object Text.UTF8Encoding $false))
'json ok'