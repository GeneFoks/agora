// АГОРА ТЕХАС — зоны по «Атласу озеленения v3» (декабрь 2026, концепт, не проектная документация).
// from / to — расстояние в метрах от передней границы у County Road 132, по длине участка.
// 0 м = x северо-восточного угла у дороги (P1). Те же зоны — в 3D-карте (таблица site_zones).
// stage: очередь (I — 2027, II — 2028, III — позже).
window.AGORA_LAND_PLAN = {
  version: 'Атлас озеленения v3',
  front_x: 694.687,   // x северо-восточного угла (P1) в метрах межевания; d = front_x − x
  zones: [
    { n: 1, from: -10, to: 70, color: '#c9c5b8', stage: 'I',
      ru: 'Ворота и гостевая парковка', en: 'Gate and guest parking',
      d_ru: 'Въезд с CR 132 через переезд над канавой, парковка на 21 место, каменная стена и арка. Вязы и пустынные ивы для тени, под ЛЭП — только агавы', d_en: 'Entrance from CR 132 over the ditch, 21-car parking, stone wall and arch. Elms and desert willows for shade, only agaves under the power line' },
    { n: 2, from: 70, to: 128, color: '#e3d8b8', stage: 'I',
      ru: 'RV и техническое помещение', en: 'RV and tech room',
      d_ru: '4 места RV (2 основателей, 2 под аренду), техпомещение 3×5 м, изгородь из 24 яупонов, питомник на 25 горшков', d_en: '4 RV spots (2 for founders, 2 for rent), 3×5 m tech room, a hedge of 24 yaupons, a 25-pot nursery' },
    { n: 3, from: 128, to: 197, color: '#f0b9a3', stage: 'II',
      ru: 'Кольцо пяти бань', en: 'Ring of five baths',
      d_ru: 'Общая насыпь Ø45 м, двор Ø18 м: малый бассейн, купель, костровая. 9 бананов, 13 кустовых бамбуков, розмарин', d_en: 'A shared Ø45 m berm, Ø18 m court: small pool, plunge, fire pit. 9 bananas, 13 clumping bamboos, rosemary' },
    { n: 4, from: 197, to: 236, color: '#ecd29a', stage: 'I',
      ru: 'Сад Агоры', en: 'Agora garden',
      d_ru: 'Дворик 10×10 м с гамаками: инжир, гранат, зизифус, хурма, шелковица, изгородь из фейхоа, сухой сад с агавами', d_en: 'A 10×10 m hammock court: fig, pomegranate, jujube, persimmon, mulberry, a feijoa hedge, a dry garden with agaves' },
    { n: 5, from: 236, to: 310, color: '#c3bff0', stage: 'III',
      ru: 'Жилое кольцо', en: 'Homes ring',
      d_ru: '10 домов вокруг двора Ø30 м, живой дуб в центре, по плодовому дереву на дом', d_en: '10 homes around a Ø30 m court, a live oak in the middle, one fruit tree per home' },
    { n: 6, from: 310, to: 400, color: '#efc2ad', stage: 'II',
      ru: 'Ангар, павильон и форум', en: 'Hangar, pavilion and forum',
      d_ru: 'Ангар 24×15 м, павильон, форум — каменный амфитеатр, служебная площадка P2. Живые дубы, креп-мирты, оливы', d_en: '24×15 m hangar, pavilion, the forum (a stone amphitheatre), service yard P2. Live oaks, crape myrtles, olives' },
    { n: 7, from: 400, to: 515, color: '#b6d58a', stage: 'II',
      ru: 'Ферма, теплица и сад', en: 'Farm, greenhouse and orchard',
      d_ru: '6 посадочных блоков, теплица 15×11 м, 5 пеканов, ветрозащита ≈74 м вдоль северной границы, ежевика', d_en: '6 planting blocks, 15×11 m greenhouse, 5 pecans, a ≈74 m windbreak along the north line, blackberries' },
    { n: 8, from: 515, to: 560, color: '#e3eed2', stage: 'I',
      ru: 'Звёздная поляна', en: 'Star meadow',
      d_ru: 'Круг низкой бизоньей травы Ø15 м посреди цветочного луга. Ни деревьев, ни фонарей', d_en: 'A Ø15 m circle of low buffalo grass in a wildflower meadow. No trees, no lights' },
    { n: 9, from: 560, to: 720, color: '#a9cdee', stage: '—',
      ru: 'Ручей — прибрежная полоса', en: 'Creek buffer',
      d_ru: 'Без построек. Три группы местных кустарников, в русле ничего не сажаем', d_en: 'No buildings. Three groups of native shrubs, nothing planted in the channel' }
  ],
  road: { width: 6, to: 529, turnaround_d: 529, turnaround_diameter: 0,
          ru: 'Служебный проезд 6 м вдоль южной границы', en: '6 m service drive along the south line' },
  stages: {
    'I': { ru: 'I · 2027', en: 'I · 2027' },
    'II': { ru: 'II · 2028', en: 'II · 2028' },
    'III': { ru: 'III · позже', en: 'III · later' },
    '—': { ru: 'без построек', en: 'no building' }
  }
};
