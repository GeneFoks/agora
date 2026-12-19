// ── AGORA NEWS / UPDATES ─────────────────────────────────────────────────────
// Каждое обновление — объект. Новые добавляются В НАЧАЛО массива.
// num — порядковый номер («патч»), dateText — КОГДА ЭТО ПРОИЗОШЛО (дата события, не публикации), tag — одна из:
// «Стройка» | «Земля» | «Документы» | «Сайт» | «Сообщество»
window.AGORA_NEWS = [
  {
    num: '003',
    dateText: '14 декабря 2026',
    tag: 'Земля',
    title: 'Мы купили землю',
    html: '<p>Мы давно здесь ничего не выкладывали — ждали этого момента. Дождались: 14 декабря 2026 года землю оформили, она наша.</p>' +
          '<p>АГОРА ТЕХАС — 14,8 акра (около 6 гектаров) в Центральном Техасе. Первая земля AGORA. Пока здесь только трава, ручей у западной границы и дорога у въезда. Всё остальное будем строить шаг за шагом и показывать здесь.</p>' +
          '<p>Ближайшие шаги: разметка — границы, въезд, места под RV; первые посадки и капельный полив; техпомещение и вода.</p>' +
          '<p>План участка — зоны, будущие постройки и каждое дерево — можно посмотреть и пройтись по нему в 3D на <a href="/map">карте земли</a>.</p>' +
          '<p><a href="/news/kupili-zemlyu">Страница новости →</a></p>'
  },
  {
    num: '002',
    dateText: '10 ноября 2026',
    tag: 'Сайт',
    title: 'Сайт перестроен по Blueprint 1.0',
    html: '<p>Весь сайт собран заново на основе проектного корпуса: новая главная с Хартией строителя и четырьмя горизонтами, полный манифест, страница первой земли Agora-01 с фазами и честным статусом, журнал, люди и четыре круга участия.</p>' +
          '<p>Из обновлений дизайна: свой знак-фавикон, карточки для соцсетей, чертёжная сетка в статус-панелях, мобильное меню. Убраны старые обещания и цифры, не подтверждённые делом.</p>'
  },
  {
    num: '001',
    dateText: '18 октября 2026',
    tag: 'Документы',
    title: 'Blueprint 1.0 завершён',
    html: '<p>Закончен полный проектный корпус AGORA: 40 документов — от манифеста и конституции до инженерии воды, финансовой модели, плана первых 100 дней и протокола масштабирования — и книга-манифест «АГОРА. Незаконченная цивилизация».</p>' +
          '<p>Что это меняет: у проекта теперь есть единый источник правды. Каждое утверждение в нём помечено — что решено, что является целью, что гипотезой, а что нужно проверить.</p>' +
          '<p>Что дальше: идёт поиск и проверка участка ~18 акров в районе Остина. Ни один участок пока не куплен. Следующая запись появится, когда будет реальное продвижение — по земле или по подготовке.</p>'
  }
];

// ── Новости из Telegram (t.me/agorausa) ─────────────────────────────────────
// Посты канала база забирает сама (db/014_telegram_news.sql) и отдаёт сюда.
// Они идут поверх записей выше, номера продолжаются: 004, 005, …
var AGORA_NEWS_API = 'https://coohrbdmzfysnenoclbs.supabase.co/rest/v1/news_posts' +
  '?select=id,chat_username,message_id,posted_at,text,has_media,tag&order=posted_at.desc&limit=50';
var AGORA_NEWS_KEY = 'sb_publishable_nJoq76v_sMb1h5KH_B-TVw_A3kWYSox';
var MONTHS_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
function agoraEsc(s) { return String(s || '').replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function agoraLinkify(s) { return s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>'); }
function agoraFromTelegram(p, num) {
  // служебные хештеги убираем; первая короткая строка — заголовок, остальное — абзацы
  var text = String(p.text || '').replace(/#(новост[ьи]|news|стройк[аи]|земля|сообществ[оа]|документы|сайт)(?=[\s.,!?]|$)/gi, '').replace(/[ \t]+\n/g, '\n').trim();
  var lines = text.split('\n'), title = '', rest = text;
  if (lines[0] && lines[0].length <= 90) { title = lines[0].trim(); rest = lines.slice(1).join('\n').trim(); }
  else { var m = text.match(/^(.{20,90}?[.!?])\s/); title = m ? m[1] : text.slice(0, 80) + '…'; rest = m ? text.slice(m[1].length).trim() : text; }
  if (!title) title = 'Новости с земли';
  var d = new Date(p.posted_at), user = p.chat_username || 'agorausa', link = 'https://t.me/' + user + '/' + p.message_id;
  var html = rest.split(/\n{2,}/).filter(Boolean).map(function (par) { return '<p>' + agoraLinkify(agoraEsc(par)).replace(/\n/g, '<br>') + '</p>'; }).join('');
  if (p.has_media) html += '<div class="news-tg" data-post="' + agoraEsc(user + '/' + p.message_id) + '"></div>';
  html += '<p class="news-tg-link"><a href="' + link + '" target="_blank" rel="noopener">Обсудить в Telegram →</a></p>';
  return { num: String(num).padStart(3, '0'), dateText: d.getDate() + ' ' + MONTHS_RU[d.getMonth()] + ' ' + d.getFullYear(), tag: agoraEsc(p.tag || 'Новости'), title: agoraEsc(title), html: html };
}
// Встроенный пост Telegram (фото, видео, альбом) — официальный виджет
function agoraMountTelegramPosts(root) {
  (root || document).querySelectorAll('.news-tg[data-post]').forEach(function (el) {
    if (el.dataset.mounted) return; el.dataset.mounted = '1';
    var s = document.createElement('script');
    s.async = true; s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.setAttribute('data-telegram-post', el.dataset.post); s.setAttribute('data-width', '100%');
    el.appendChild(s);
  });
}

// ── Рендер ───────────────────────────────────────────────────────────────────
(function () {
  var staticNews = window.AGORA_NEWS.slice();
  var base = staticNews.length ? parseInt(staticNews[0].num, 10) : 0;
  function loadTelegram() {
    if (!window.fetch) return;
    fetch(AGORA_NEWS_API, { headers: { apikey: AGORA_NEWS_KEY, Authorization: 'Bearer ' + AGORA_NEWS_KEY } })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        if (!rows || !rows.length) return;
        var tg = rows.slice().reverse().map(function (p, i) { return agoraFromTelegram(p, base + i + 1); }).reverse();
        window.AGORA_NEWS = tg.concat(staticNews);
        renderFeed();
      })
      .catch(function () { /* без сети — остаются записи из файла */ });
  }
  function renderFeed() {
    var feed = document.getElementById('news-feed');
    if (feed) {
      feed.innerHTML = window.AGORA_NEWS.map(function (n, i) {
        return '<article class="news-entry' + (i === 0 ? ' news-latest' : '') + '">' +
          '<div class="news-head">' +
            '<span class="news-num">Обновление ' + n.num + '</span>' +
            '<span class="news-chip">' + n.tag + '</span>' +
            (i === 0 ? '<span class="news-chip news-chip-new">Новое</span>' : '') +
            '<span class="news-date">' + n.dateText + '</span>' +
          '</div>' +
          '<h2 class="news-title">' + n.title + '</h2>' +
          '<div class="news-body">' + n.html + '</div>' +
        '</article>';
      }).join('');
      agoraMountTelegramPosts(feed);
    }

    var strip = document.getElementById('news-latest-strip');
    if (strip && window.AGORA_NEWS.length) {
      var n = window.AGORA_NEWS[0];
      strip.innerHTML =
        '<a href="/journal" class="news-strip-inner">' +
          '<span class="news-strip-dot"></span>' +
          '<span class="news-strip-label">Обновление ' + n.num + ' · ' + n.dateText + '</span>' +
          '<span class="news-strip-title">' + n.title + '</span>' +
          '<span class="news-strip-arrow">→</span>' +
        '</a>';
    }
  }
  function start() { renderFeed(); loadTelegram(); }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
