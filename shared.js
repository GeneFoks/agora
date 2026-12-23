(function() {
  var p = window.location.pathname.replace(/\/+$/, '').split('/').pop().replace(/\.html$/, '');
  if (p === '' || p === 'index') p = 'home';

  // Откуда человек пришёл (?src= / ?utm_source=) и кто пригласил (?ref=).
  // Помним первую метку: её забирает заявка /join и новый аккаунт (os.js).
  try {
    var q = new URLSearchParams(window.location.search);
    var src = (q.get('src') || q.get('utm_source') || '').toLowerCase();
    var ref = (q.get('ref') || '').toUpperCase();
    if (/^[a-z0-9_-]{1,40}$/.test(src) && !localStorage.getItem('agora_src')) localStorage.setItem('agora_src', src);
    if (/^[A-Z0-9]{4,12}$/.test(ref) && !localStorage.getItem('agora_ref')) localStorage.setItem('agora_ref', ref);
  } catch (e) {}

  var links = [
    { href: '/',      slug: 'home',  key: 'nav.home' },
    { href: '/manifesto', slug: 'manifesto', key: 'nav.manifesto' },
    { href: '/agora-01', slug: 'agora-01', key: 'nav.agora01' },
    { href: '/map', slug: 'map', key: 'nav.map' },
    { href: '/journal', slug: 'journal', key: 'nav.journal' },
    { href: '/people', slug: 'people', key: 'nav.people' },
    { href: '/about', slug: 'about', key: 'nav.about' },
    { href: '/join',  slug: 'join',  key: 'nav.join' },
  ];

  // Signed in? supabase-js keeps the session under this localStorage key.
  function hasSession() {
    try { return !!localStorage.getItem('sb-coohrbdmzfysnenoclbs-auth-token'); } catch (e) { return false; }
  }

  function renderNav() {
    var lang = window.AgoraI18n ? window.AgoraI18n.getLang() : 'ru';
    var t = function(k) { return window.AgoraI18n ? window.AgoraI18n.t(k) : k; };
    var signed = hasSession();
    var accHref = signed ? '/cabinet' : '/login';
    var accKey = signed ? 'nav.cabinet' : 'nav.login';
    var accActive = ['cabinet', 'login', 'register', 'consent', 'reset', 'anketa', 'test', 'members', 'path'].indexOf(p) !== -1;

    document.getElementById('nav-placeholder').innerHTML =
      '<nav>' +
        '<a href="/" class="nav-logo">AGORA <span>·</span> FOUNDATION</a>' +
        '<div class="nav-links">' +
          links.map(function(l) {
            return '<a href="' + l.href + '" class="' + (p === l.slug ? 'active' : '') + '" data-i18n="' + l.key + '">' + t(l.key) + '</a>';
          }).join('') +
          '<a href="' + accHref + '" class="' + (accActive ? 'active' : '') + '" data-i18n="' + accKey + '">' + t(accKey) + '</a>' +
          '<a href="' + (window.AGORA_PAGE_LANG === 'en' ? '#apply' : '/join') + '" class="nav-cta" data-i18n="nav.cta">' + t('nav.cta') + '</a>' +
          '<div class="lang-switcher">' +
            '<button class="lang-btn' + (lang === 'ru' ? ' active' : '') + '" data-lang="ru" onclick="window.AgoraI18n.setLang(\'ru\')">RU</button>' +
            '<button class="lang-btn' + (lang === 'en' ? ' active' : '') + '" data-lang="en" onclick="window.AgoraI18n.setLang(\'en\')">EN</button>' +
          '</div>' +
          '<button class="theme-toggle" onclick="window.AgoraTheme.set(window.AgoraTheme.get()===\'dark\'?\'light\':\'dark\')" title="Light / dark">' +
            '<svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.5A8.5 8.5 0 1 1 11.5 3 7 7 0 0 0 21 12.5z"/></svg>' +
            '<svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4 12H2M22 12h-2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' +
          '</button>' +
        '</div>' +
        '<button class="nav-burger" aria-label="Menu" onclick="this.closest(\'nav\').classList.toggle(\'nav-open\')">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>' +
        '</button>' +
      '</nav>';
  }

  function renderFooter() {
    var t = function(k) { return window.AgoraI18n ? window.AgoraI18n.t(k) : k; };

    document.getElementById('footer-placeholder').innerHTML =
      '<footer>' +
        '<div class="footer-inner">' +
          '<div>' +
            '<div class="footer-logo">AGORA <span>·</span> FOUNDATION</div>' +
            '<p class="footer-desc" data-i18n="footer.desc">' + t('footer.desc') + '</p>' +
          '</div>' +
          '<div class="footer-col">' +
            '<h4 data-i18n="footer.nav">' + t('footer.nav') + '</h4>' +
            links.map(function(l) {
              return '<a href="' + l.href + '" data-i18n="' + l.key + '">' + t(l.key) + '</a>';
            }).join('') +
            '<a href="/faq">Вопросы и ответы</a>' +
            '<a href="/privacy">Твои данные · Privacy</a>' +
            '<a href="/en" lang="en">AGORA in English</a>' +
          '</div>' +
          '<div class="footer-col">' +
            '<h4 data-i18n="footer.contact">' + t('footer.contact') + '</h4>' +
            '<a href="https://t.me/agorausa" target="_blank">Telegram: t.me/agorausa</a>' +
            '<a href="https://www.instagram.com/agora_here/" target="_blank" rel="noopener">Instagram: @agora_here</a>' +
            '<a href="https://t.me/agora_zayavki_bot?start=site" target="_blank" rel="noopener">' + (window.AgoraI18n && window.AgoraI18n.getLang() === 'en' ? 'Telegram bot' : 'Бот участника') + '</a>' +
            '<a href="https://gofund.me/41a2c4cc1" target="_blank">GoFundMe</a>' +
            '<a href="https://bestiehere.com/signup?ref=D46EB3DC" target="_blank" data-i18n="nav.app">' + t('nav.app') + '</a>' +
            '<a href="' + (window.AGORA_PAGE_LANG === 'en' ? '#apply' : '/join') + '" data-i18n="nav.cta">' + t('nav.cta') + '</a>' +
            '<a href="https://towerusajobs.com/" target="_blank" rel="noopener" data-i18n="footer.tower">' + t('footer.tower') + '</a>' +
          '</div>' +
        '</div>' +
        '<div class="footer-bottom">' +
          '<span data-i18n="footer.bottom">' + t('footer.bottom') + '</span>' +
          '<span style="font-style:italic;font-family:\'Cormorant Garamond\',serif;font-size:13px;" data-i18n="footer.quote">' + t('footer.quote') + '</span>' +
        '</div>' +
      '</footer>';
  }

  // ── Scroll reveal ──────────────────────────────────────────────────────────
  function initScrollReveal() {
    var els = document.querySelectorAll('.card, .problem-item, .value-row, .zone-card, .highlight, .stat-item');
    if (!els.length) return;

    els.forEach(function (el, i) {
      el.classList.add('reveal');
      el.style.transitionDelay = (Math.min(i % 6, 5) * 60) + 'ms';
    });

    if (!('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('in-view'); });
      return;
    }

    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          obs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

    els.forEach(function (el) { obs.observe(el); });
  }

  // ── Plot counter (reads AGORA plot data if present on the page) ────────────
  function initPlotCounter() {
    var el = document.getElementById('plotCounter');
    if (!el) return;
    var total = parseInt(el.getAttribute('data-total'), 10) || 12;
    var sold = parseInt(el.getAttribute('data-sold'), 10) || 0;
    var pct = Math.round((sold / total) * 100);
    var fill = el.querySelector('.plot-counter-fill');
    var text = el.querySelector('.plot-counter-text');
    if (text) {
      var label = window.AgoraI18n ? window.AgoraI18n.t('map.counter.label') : 'plots taken';
      text.innerHTML = '<strong>' + sold + ' / ' + total + '</strong> ' + label;
    }
    if (fill) {
      requestAnimationFrame(function () {
        setTimeout(function () { fill.style.width = pct + '%'; }, 100);
      });
    }
  }

  // ── Hero video parallax (depth effect while scrolling) ─────────────────────
  function initHeroParallax() {
    var el = document.getElementById('heroParallax');
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var ticking = false;
    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        var y = window.scrollY;
        if (y < window.innerHeight) {
          el.style.transform = 'translateY(' + (y * 0.35) + 'px)';
        }
        ticking = false;
      });
    }, { passive: true });
  }

  // Render nav & footer; re-render nav on lang change so text updates
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() { renderNav(); renderFooter(); initScrollReveal(); initPlotCounter(); initHeroParallax(); });
  } else {
    renderNav();
    renderFooter();
    initScrollReveal();
    initPlotCounter();
    initHeroParallax();
  }

  // Re-render nav/footer whenever language changes
  var _origSetLang = null;
  var _interval = setInterval(function() {
    if (window.AgoraI18n && !_origSetLang) {
      _origSetLang = window.AgoraI18n.setLang;
      window.AgoraI18n.setLang = function(lang) {
        _origSetLang(lang);
        renderNav();
        renderFooter();
      };
      clearInterval(_interval);
    }
  }, 50);
})();
