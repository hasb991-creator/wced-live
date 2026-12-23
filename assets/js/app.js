/* ==========================================================================
   app.js — Shared UI components, routing, theme, reviews & SEO
   ========================================================================== */
(function (w) {
  'use strict';
  const CFG = w.ONSIDE_CONFIG, Data = w.OnsideData, Time = w.OnsideTime;
  if (!CFG || !Data || !Time) return;

  const BRAND_NAME   = CFG.SITE_NAME || 'ويكد لايف';
  const BRAND_ACCENT = CFG.SITE_ACCENT || 'بلس';
  const BRAND_EN     = CFG.SITE_BRAND_EN || 'WCED';
  const BRAND_TAG    = CFG.SITE_TAGLINE || 'PREMIUM SPORTS STREAMING';
  const BRAND_DESC   = CFG.SITE_DESCRIPTION || 'مباريات اليوم ونتائج المباريات وجدول كرة القدم بتوقيت بغداد.';
  const TZ_LABEL     = CFG.TIMEZONE_LABEL || 'بغداد (GMT+3)';

  // Smart TV Polyfills
  if (typeof Element !== 'undefined') {
    if (!Element.prototype.replaceChildren) {
      Element.prototype.replaceChildren = function () {
        while (this.firstChild) this.removeChild(this.firstChild);
        for (var i = 0; i < arguments.length; i++) {
          var node = arguments[i];
          if (node == null || node === false) continue;
          this.appendChild(typeof node === 'object' && 'nodeType' in node ? node : document.createTextNode(String(node)));
        }
      };
    }
    if (!Element.prototype.append) {
      Element.prototype.append = function () {
        for (var i = 0; i < arguments.length; i++) {
          var node = arguments[i];
          if (node == null || node === false) continue;
          this.appendChild(typeof node === 'object' && 'nodeType' in node ? node : document.createTextNode(String(node)));
        }
      };
    }
    if (!Element.prototype.prepend) {
      Element.prototype.prepend = function () {
        var first = this.firstChild;
        for (var i = 0; i < arguments.length; i++) {
          var node = arguments[i];
          if (node == null || node === false) continue;
          this.insertBefore(typeof node === 'object' && 'nodeType' in node ? node : document.createTextNode(String(node)), first);
        }
      };
    }
    if (!Element.prototype.replaceWith) {
      Element.prototype.replaceWith = function () {
        var parent = this.parentNode;
        if (!parent) return;
        for (var i = 0; i < arguments.length; i++) {
          var node = arguments[i];
          if (node == null || node === false) continue;
          parent.insertBefore(typeof node === 'object' && 'nodeType' in node ? node : document.createTextNode(String(node)), this);
        }
        parent.removeChild(this);
      };
    }
    if (!Element.prototype.remove) {
      Element.prototype.remove = function () { if (this.parentNode) this.parentNode.removeChild(this); };
    }
  }

  const NS = 'http://www.w3.org/2000/svg';
  const $  = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const initial = n => Array.from(String(n || '').replace(/^نادي\s+/, '').replace(/^ال/, ''))[0] || '؟';
  const reduceMotion = w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const KNOWN_ROUTES = ['home', 'leagues', 'schedule', 'news', 'match'];

  function el(tag, cls) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    for (let i = 2; i < arguments.length; i++) {
      const k = arguments[i];
      if (k != null && k !== false) n.append(k);
    }
    return n;
  }
  function ic(name, cls) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
    s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(NS, 'use');
    u.setAttribute('href', '#i-' + name);
    s.appendChild(u);
    return s;
  }
  function link(cls, hrefVal, ...kids) {
    const a = el('a', cls, ...kids);
    a.href = hrefVal;
    return a;
  }

  function href(key, params, hash) {
    const base = (CFG.ROUTES && CFG.ROUTES[key]) || (CFG.ROUTES && CFG.ROUTES.home) || 'index.php';
    const q = new URLSearchParams();
    Object.keys(params || {}).forEach(k => {
      if (params[k] !== '' && params[k] != null) q.set(k, String(params[k]));
    });
    const s = q.toString();
    return base + (s ? '?' + s : '') + (hash ? '#' + hash : '');
  }
  function resolveRouteLinks(root) {
    $$('a[data-route-link]', root).forEach(a => {
      const k = a.dataset.routeLink;
      if (!CFG.ROUTES || !CFG.ROUTES[k]) return;
      const params = {};
      new URLSearchParams(a.dataset.routeQuery || '').forEach((v, key) => { params[key] = v; });
      a.setAttribute('href', href(k, params, a.dataset.routeHash || ''));
    });
  }
  function resolveRoute() {
    const b = document.body.dataset.page;
    if (KNOWN_ROUTES.includes(b)) return b;
    const path = (w.location.pathname.replace(/\/+$/, '') || '/');
    if (path.indexOf('leagues') !== -1) return 'leagues';
    if (path.indexOf('schedule') !== -1) return 'schedule';
    if (path.indexOf('news') !== -1) return 'news';
    if (path.indexOf('match') !== -1) return 'match';
    return 'home';
  }

  const STATUS_AR = {
    scheduled: 'لم تبدأ', live: 'مباشر', halftime: 'استراحة',
    finished: 'انتهت', postponed: 'مؤجلة', cancelled: 'ملغاة',
    suspended: 'موقوفة', unknown: 'غير محدد'
  };
  function dayWord(ymd) {
    const t = Time.today();
    if (ymd === t) return 'اليوم';
    if (ymd === Time.addDays(t, 1)) return 'غداً';
    if (ymd === Time.addDays(t, -1)) return 'أمس';
    return Time.formatLong(ymd);
  }
  const isLiveStatus = s => s === 'live' || s === 'halftime';
  const hasScore = m => m.homeScore !== null && m.awayScore !== null;

  function errorInfo(err) {
    const c = err && err.code, s = err && err.status;
    if (s === 404) return { title: 'غير موجود', text: 'لم نعثر على ما تبحث عنه. ربما تغيّر الرابط أو لم يعد متاحاً.' };
    if (c === 'TIMEOUT') return { title: 'انتهت مهلة الاتصال', text: 'الخادم يتأخر في الاستجابة. تحقق من اتصالك ثم أعد المحاولة.' };
    if (c === 'NETWORK') return { title: 'تعذر الاتصال بالخادم', text: 'تأكد من اتصالك بالإنترنت ثم أعد المحاولة.' };
    if (s >= 500) return { title: 'الخادم غير متاح مؤقتاً', text: 'حدثت مشكلة من جهتنا. أعد المحاولة بعد قليل.' };
    if (c === 'VALIDATION' || c === 'PARSE') return { title: 'بيانات غير صالحة', text: 'وصلت استجابة غير متوقعة من الخادم.' };
    return { title: 'حدث خطأ غير متوقع', text: 'أعد المحاولة، وإن استمرت المشكلة فتحقق من إعدادات الموقع.' };
  }
  function stateBox(kind, title, text, onRetry, extra) {
    const box = el('div', 'state-box ' + kind);
    box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    box.append(el('span', 'state-ic', ic(kind === 'error' ? 'alert' : 'search')), el('h3', null, title), el('p', null, text));
    if (onRetry) {
      const b = el('button', 'btn btn-ghost', ic('refresh'), 'إعادة المحاولة');
      b.type = 'button';
      b.addEventListener('click', onRetry);
      box.appendChild(b);
    }
    if (extra) box.appendChild(extra);
    return box;
  }
  function skeleton(kind, n) {
    const f = document.createDocumentFragment();
    for (let i = 0; i < (n || 1); i++) {
      const s = el('div', 'skel skel-' + kind);
      s.setAttribute('aria-hidden', 'true');
      f.appendChild(s);
    }
    return f;
  }

  const noticeMap = new Map();
  function setNotice(key, text, kind) {
    const host = $('[data-notice]');
    if (!host) return;
    let n = noticeMap.get(key);
    if (!text) { if (n) { n.remove(); noticeMap.delete(key); } return; }
    if (!n) {
      n = el('div', 'notice');
      n.setAttribute('role', 'status');
      noticeMap.set(key, n);
      host.appendChild(n);
    }
    n.className = 'notice' + (kind === 'warn' ? ' warn' : '');
    n.replaceChildren(ic(kind === 'warn' ? 'alert' : 'pulse'), el('span', null, text));
  }
  function noteResult(res) {
    setNotice('stale', res && res.stale
      ? 'تعذر تحديث البيانات من الخادم، لذلك نعرض آخر نسخة محفوظة (' + Time.formatTime(new Date(res.fetchedAt).toISOString()) + ').'
      : '', 'warn');
  }

  function logoPh(name, cls) { return el('span', 'logo-ph ' + (cls || ''), initial(name)); }
  function teamLogo(t, cls) {
    if (t && t.logo) {
      const img = el('img', 'logo-img ' + (cls || ''));
      img.src = t.logo; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.replaceWith(logoPh(t.name, cls)), { once: true });
      return img;
    }
    return logoPh((t && t.name) || '؟', cls);
  }
  function leagueBadge(l, cls) {
    if (l && l.logo) {
      const img = el('img', 'logo-img on-card ' + (cls || ''));
      img.src = l.logo; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.replaceWith(el('span', 'logo-ph on-card ' + (cls || ''), ic('trophy'))), { once: true });
      return img;
    }
    return el('span', 'logo-ph on-card ' + (cls || ''), ic('trophy'));
  }

  const ICONS = {
    logo: '<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 8.5l5 3.5-5 3.5z" fill="currentColor" stroke="none"/>',
    home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
    cal: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
    news: '<path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM19 8h2v10a2 2 0 0 1-2 2M9 8h6M9 12h6M9 16h4"/>',
    radio: '<circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2c3 3 4.5 6.5 4.5 10S15 19 12 22C9 19 7.5 15.5 7.5 12S9 5 12 2z"/>',
    send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.9L12 17.8 5.8 21.1 7 14.2 2 9.3l6.9-1z"/>',
    'chev-l': '<path d="M15 6l-6 6 6 6"/>',
    'chev-r': '<path d="M9 6l6 6-6 6"/>',
    'arrow-l': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    'arrow-r': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    lock: '<path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.4c2.1.7 3.5 2.6 3.5 5.6"/>',
    pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    server: '<path d="M3 4h18v7H3zM3 13h18v7H3zM7 7.5h.01M7 16.5h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
    pin: '<path d="M12 21s7-6.1 7-11a7 7 0 0 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    alert: '<circle cx="12" cy="12" r="10"/><path d="M12 7v6M12 16.5v.01"/>',
    ball: '<circle cx="12" cy="12" r="9"/><path d="M12 7l4 3-1.5 4.5h-5L8 10zM12 7V3M16 10l4-1M14.5 14.5l2 4M9.5 14.5l-2 4M8 10L4 9"/>'
  };

  function injectSprite() {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
    svg.innerHTML = Object.keys(ICONS).map(k => '<symbol id="i-' + k + '" viewBox="0 0 24 24">' + ICONS[k] + '</symbol>').join('');
    document.body.insertBefore(svg, document.body.firstChild);
  }

  const NAV = [
    { key: 'home', label: 'الرئيسية', icon: 'home' },
    { key: 'leagues', label: 'الدوريات', icon: 'trophy' },
    { key: 'schedule', label: 'جدول المباريات', icon: 'cal' },
    { key: 'news', label: 'الأخبار', icon: 'news' }
  ];

  function siteLogo() {
    const img = el('img', 'brand-logo');
    img.src = CFG.SITE_LOGO || 'assets/logo.jpg';
    img.alt = '';
    img.width = 48;
    img.height = 48;
    img.decoding = 'async';
    return img;
  }
  function brand() {
    const a = link('brand', href('home'),
      el('span', 'brand-mark', siteLogo()),
      el('span', 'brand-text',
        el('strong', null, BRAND_NAME + ' ', BRAND_ACCENT ? el('em', null, BRAND_ACCENT) : null),
        el('small', null, BRAND_TAG)));
    a.setAttribute('aria-label', BRAND_NAME + ' — الرئيسية');
    return a;
  }
  function telegramUrl() {
    const u = CFG.TELEGRAM_URL;
    return (typeof u === 'string' && /^https?:\/\//i.test(u)) ? u : 'https://t.me/WCEDLIVE';
  }
  function renderHeader(route) {
    const host = $('#siteHeader');
    if (!host) return;
    const nav = el('nav', 'nav');
    nav.setAttribute('aria-label', 'القائمة الرئيسية');
    NAV.forEach(n => {
      const a = link(null, href(n.key), ic(n.icon), n.label);
      if (n.key === route) a.setAttribute('aria-current', 'page');
      nav.appendChild(a);
    });
    const tg = link('pill tg', telegramUrl(), ic('send'), el('span', 'lbl', 'تلجرام'));
    tg.target = '_blank'; tg.rel = 'noopener noreferrer';
    const theme = el('button', 'icon-btn', ic('sun'));
    theme.type = 'button'; theme.id = 'themeToggle'; theme.setAttribute('aria-label', 'تبديل المظهر');
    const lang = el('button', 'pill', ic('globe'), el('span', 'lbl', 'English'));
    lang.type = 'button'; lang.id = 'langToggle';
    const header = el('header', 'site-header');
    header.id = 'top';
    header.appendChild(el('div', 'container header-row', brand(), nav, el('div', 'utilities', tg, theme, lang)));
    host.replaceWith(header);
  }
  function renderFooter() {
    const host = $('#siteFooter');
    if (!host) return;
    const list = items => {
      const ul = el('ul', 'footer-links');
      items.forEach(i => ul.appendChild(el('li', null, link(null, i[1], i[0]))));
      return ul;
    };
    const year = new Date().getFullYear();
    const f = el('footer', 'site-footer');
    const pageLinks = NAV.map(n => [n.label, href(n.key)]);
    if (CFG.ADMIN_URL) pageLinks.push(['لوحة التحكم', CFG.ADMIN_URL]);
    f.appendChild(el('div', 'container',
      el('div', 'footer-grid',
        el('div', null, brand(), el('p', null, BRAND_DESC)),
        el('div', null, el('h4', null, 'الصفحات'), list(pageLinks)),
        el('div', null, el('h4', null, 'اختصارات'), list([
          ['مباريات اليوم', href('schedule', { day: 'today' })],
          ['مباريات الغد', href('schedule', { day: 'tomorrow' })],
          ['المباريات المباشرة', href('schedule', { status: 'live' })],
          ['نتائج الأمس', href('schedule', { day: 'yesterday', status: 'finished' })],
          ['أرشيف النتائج', href('home', null, 'results')],
          ['تقييمات المستخدمين', href('home', null, 'reviews')]]))),
      el('div', 'footer-bottom', el('span', null, '© ' + year + ' جميع الحقوق محفوظة لـ ' + BRAND_NAME))));
    host.replaceWith(f);
  }

  let toastEl, toastTimer;
  function toast(msg) {
    if (!toastEl) {
      toastEl = el('div', 'toast');
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
  }

  function initChrome() {
    const btn = $('#themeToggle');
    const apply = theme => {
      document.documentElement.setAttribute('data-theme', theme);
      if (!btn) return;
      $('use', btn).setAttribute('href', theme === 'dark' ? '#i-sun' : '#i-moon');
      btn.setAttribute('aria-label', theme === 'dark' ? 'التبديل إلى المظهر الفاتح' : 'التبديل إلى المظهر الداكن');
    };
    apply(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
    btn && btn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      apply(next);
      try { localStorage.setItem('onside-theme', next); } catch (e) {}
    });
    const lang = $('#langToggle');
    lang && lang.addEventListener('click', () => toast('النسخة الإنجليزية غير متوفرة بعد.'));
    initHeaderScroll();
  }
  function initHeaderScroll() {
    const header = $('.site-header');
    if (!header) return;
    const root = document.documentElement;
    const syncH = () => root.style.setProperty('--header-h', header.offsetHeight + 'px');
    syncH();
    let last = 0, ticking = false;
    const onScroll = () => {
      const y = window.scrollY || 0;
      const mobile = window.matchMedia('(max-width: 820px)').matches;
      if (!mobile || y < 12) header.classList.remove('is-hidden');
      else if (y > last + 8) header.classList.add('is-hidden');
      else if (y < last - 8) header.classList.remove('is-hidden');
      last = y;
      ticking = false;
    };
    window.addEventListener('scroll', () => {
      if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
    }, { passive: true });
    window.addEventListener('resize', () => {
      syncH();
      if (!window.matchMedia('(max-width: 820px)').matches) header.classList.remove('is-hidden');
    }, { passive: true });
  }

  const TG_SEEN_KEY = 'onside-tg-join-v1';
  function initTelegramPrompt() {
    try { if (localStorage.getItem(TG_SEEN_KEY) === '1') return; } catch (e) {}
    if ($('#tgJoinModal')) return;
    const overlay = el('div', 'tg-modal-overlay');
    overlay.id = 'tgJoinModal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'tgJoinTitle');
    const title = el('h2', null, 'انضم لقناة التليجرام');
    title.id = 'tgJoinTitle';
    const join = el('a', 'btn tg-join-btn', ic('send'), 'انضم الآن');
    join.href = telegramUrl();
    join.target = '_blank';
    join.rel = 'noopener noreferrer';
    const later = el('button', 'btn btn-ghost');
    later.type = 'button';
    later.textContent = 'لاحقاً';
    overlay.appendChild(el('div', 'tg-modal',
      el('div', 'tg-modal-icon', ic('send')),
      title,
      el('p', null, 'تابع المباريات والأخبار مباشرة على قناة ' + BRAND_NAME + '.'),
      el('div', 'tg-modal-actions', join, later)));
    document.body.appendChild(overlay);
    document.body.classList.add('tg-modal-open');
    function dismiss() {
      try { localStorage.setItem(TG_SEEN_KEY, '1'); } catch (e) {}
      overlay.remove();
      document.body.classList.remove('tg-modal-open');
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') dismiss(); }
    later.addEventListener('click', dismiss);
    overlay.addEventListener('click', e => { if (e.target === overlay) dismiss(); });
    join.addEventListener('click', () => {
      try { localStorage.setItem(TG_SEEN_KEY, '1'); } catch (e) {}
      setTimeout(dismiss, 80);
    });
    document.addEventListener('keydown', onKey);
  }

  function statusChip(m) {
    if (isLiveStatus(m.status)) return el('span', 'status-chip live', el('i', 'live-dot'), STATUS_AR[m.status]);
    return el('span', 'status-chip', STATUS_AR[m.status]);
  }
  function scoreNode(m, cls) {
    const s = el('span', cls, el('b', null, String(m.homeScore)), el('i', null, '-'), el('b', null, String(m.awayScore)));
    s.setAttribute('aria-label', m.homeTeam.name + ' ' + m.homeScore + '، ' + m.awayTeam.name + ' ' + m.awayScore);
    return s;
  }
  function fixtureLabel(m) {
    return m.homeTeam.name + ' ضد ' + m.awayTeam.name + ' — ' + m.league.name + ' — ' + Time.formatTime(m.kickoff) + ' — ' + STATUS_AR[m.status];
  }
  function matchCard(m) {
    const a = link('match-card tone-' + m.league.tone, href('match', { id: m.id }));
    a.setAttribute('aria-label', fixtureLabel(m));
    const mid = hasScore(m)
      ? el('div', 'mc-vs score', el('b', null, String(m.homeScore)), el('i', null, '-'), el('b', null, String(m.awayScore)))
      : el('div', 'mc-vs', 'VS');
    a.append(
      el('i', 'pitch'),
      el('div', 'mc-top',
        el('span', 'mc-meta',
          el('span', 'mc-league', m.league.name), statusChip(m),
          el('span', 'mc-time', ic('clock'), Time.formatTime(m.kickoff), el('span', 'day', dayWord(Time.ymdOfIso(m.kickoff))))),
        el('span', 'onside-mark', BRAND_EN, el('b', null, '+'))),
      el('div', 'mc-fixture',
        el('div', 'mc-team', teamLogo(m.homeTeam, 'mc'), el('span', 'mc-name', m.homeTeam.name)),
        mid,
        el('div', 'mc-team', teamLogo(m.awayTeam, 'mc'), el('span', 'mc-name', m.awayTeam.name))),
      el('div', 'mc-cta', ic('play', 'fill'), 'شاهد الآن'));
    return a;
  }
  function fixtureRow(m) {
    const a = link('fixture-row tone-' + m.league.tone, href('match', { id: m.id }));
    a.setAttribute('aria-label', fixtureLabel(m) + (hasScore(m) ? ' — النتيجة ' + m.homeScore + ' مقابل ' + m.awayScore : ''));
    const live = isLiveStatus(m.status);
    const timeTxt = m.status === 'live' ? (m.minute !== null ? m.minute + "'" : 'مباشر') : (m.status === 'halftime' ? 'HT' : Time.formatTime(m.kickoff));
    const center = hasScore(m)
      ? el('div', 'fx-center' + (live ? ' live' : ''), scoreNode(m, 'fx-score'), live ? el('span', 'fx-sub', el('i', 'live-dot'), timeTxt) : null)
      : el('div', 'fx-center' + (live ? ' live' : ''), el('span', 'fx-time', timeTxt));
    a.append(
      el('div', 'fx-team home', teamLogo(m.homeTeam, 'sm'), el('span', 'name', m.homeTeam.name)),
      center,
      el('div', 'fx-team away', teamLogo(m.awayTeam, 'sm'), el('span', 'name', m.awayTeam.name)));
    return a;
  }
  function resultCard(m) {
    const a = link('result-card tone-' + m.league.tone, href('match', { id: m.id }));
    a.setAttribute('aria-label', m.homeTeam.name + ' ' + m.homeScore + '، ' + m.awayTeam.name + ' ' + m.awayScore + ' — ' + m.league.name);
    a.title = m.league.name;
    a.append(
      el('span', 'rc-team home', teamLogo(m.homeTeam, 'rc'), el('span', 'name', m.homeTeam.name)),
      el('span', 'rc-score', el('b', null, String(m.homeScore)), el('i', null, '-'), el('b', null, String(m.awayScore))),
      el('span', 'rc-team away', teamLogo(m.awayTeam, 'rc'), el('span', 'name', m.awayTeam.name)));
    return a;
  }
  function leagueGroups(list, renderItem, itemsClass) {
    const groups = [];
    list.forEach(m => {
      let g = groups.find(x => x.id === m.leagueId);
      if (!g) { g = { id: m.leagueId, league: m.league, items: [] }; groups.push(g); }
      g.items.push(m);
    });
    return groups.map(g => {
      const head = el('div', 'comp-head', leagueBadge(g.league, 'sm'),
        el('div', null, el('h3', null, g.league.name), g.league.country ? el('div', 'country', g.league.country) : null),
        el('span', 'badge-count', String(g.items.length)));
      const sec = el('section', 'comp-group tone-' + g.league.tone, head, el('div', itemsClass || 'fixtures', ...g.items.map(renderItem)));
      sec.setAttribute('aria-label', g.league.name);
      return sec;
    });
  }
  const NEWS_ICON = { 'أدلة': 'cal', 'شرح': 'pulse', 'نصائح': 'users', 'شفافية': 'lock', 'أخبار الموقع': 'news' };
  function newsCard(n) {
    const art = el('div', 'news-art tone-' + n.tone, ic(NEWS_ICON[n.category] || 'news'));
    if (n.image) {
      const img = el('img');
      img.src = n.image; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.remove(), { once: true });
      art.prepend(img);
    }
    const a = el('a', 'news-card', art,
      el('div', 'news-body',
        el('small', null, [n.category, n.publishedAt ? Time.formatShortIso(n.publishedAt) : ''].filter(Boolean).join(' • ')),
        el('h3', null, n.title), n.excerpt ? el('p', null, n.excerpt) : null));
    a.href = href('news', { slug: n.slug });
    return a;
  }
  function leagueTile(l) {
    return link('league-tile tone-' + l.tone, href('leagues', { id: l.id }),
      leagueBadge(l, 'lt'),
      el('h3', null, l.name),
      el('p', null, [l.country, l.competition].filter(Boolean).join(' • ')),
      el('div', 'lt-foot', el('span', null, 'تفاصيل الدوري'), ic('arrow-l')));
  }
  function leagueCard(l) {
    const a = link('league-card tone-' + l.tone, href('leagues', { id: l.id }));
    a.setAttribute('aria-label', l.name + ' — ' + l.country);
    const chips = el('div', 'lc-meta');
    if (l.competition) chips.appendChild(el('span', 'meta-chip', ic('trophy'), l.competition));
    if (l.teamCount) chips.appendChild(el('span', 'meta-chip', ic('users'), l.teamCount + ' فرق'));
    a.append(
      el('div', 'lc-head', leagueBadge(l),
        el('div', null, el('h3', null, l.name), l.country ? el('div', 'country', ic('pin'), l.country) : null)),
      l.description ? el('p', 'lc-desc', l.description) : null,
      chips,
      el('div', 'lc-foot', el('span', null, 'تفاصيل الدوري'), ic('arrow-l')));
    return a;
  }

  function bindTabs(root, onChange) {
    const tabs = $$('[role="tab"]', root);
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => onChange(t.dataset.filter));
      t.addEventListener('keydown', e => {
        const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
        let n = -1;
        if (e.key === 'ArrowLeft') n = i + (rtl ? 1 : -1);
        else if (e.key === 'ArrowRight') n = i + (rtl ? -1 : 1);
        else if (e.key === 'Home') n = 0;
        else if (e.key === 'End') n = tabs.length - 1;
        if (n < 0) return;
        e.preventDefault();
        const next = tabs[(n + tabs.length) % tabs.length];
        onChange(next.dataset.filter); next.focus();
      });
    });
    return tabs;
  }
  function syncTabs(tabs, filter, counter) {
    tabs.forEach(t => {
      const sel = t.dataset.filter === filter;
      t.setAttribute('aria-selected', sel ? 'true' : 'false');
      t.tabIndex = sel ? 0 : -1;
      const c = $('.count', t);
      if (c && counter) c.textContent = String(counter(t.dataset.filter));
    });
  }
  const urlParams = () => new URLSearchParams(location.search);
  function setParam(k, v, def) {
    const p = urlParams();
    if (v === def) p.delete(k); else p.set(k, v);
    const qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }

  // Hero carousel
  function heroPhoto(m) {
    const desk = m.coverUrl, mob = m.coverUrlMobile || m.coverUrl;
    if (!desk && !mob) return null;
    const wrap = el('div', 'hero-photo');
    wrap.setAttribute('aria-hidden', 'true');
    const pic = el('picture');
    if (m.coverUrlMobile && desk && m.coverUrlMobile !== desk) {
      const src = document.createElement('source');
      src.media = '(max-width: 820px)';
      src.srcset = m.coverUrlMobile;
      pic.appendChild(src);
    }
    const img = el('img');
    img.src = desk || mob; img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => wrap.remove(), { once: true });
    pic.appendChild(img);
    wrap.appendChild(pic);
    return wrap;
  }
  function heroSlide(m, i, total) {
    const s = el('article', 'hero-slide tone-' + m.league.tone);
    s.setAttribute('role', 'group'); s.setAttribute('aria-roledescription', 'slide'); s.setAttribute('aria-label', (i + 1) + ' من ' + total);
    const photo = heroPhoto(m);
    if (photo) s.classList.add('has-photo');
    const watch = link('btn btn-primary btn-sm hero-watch', href('match', { id: m.id }, 'player'), ic('play', 'fill'), 'مشاهدة الآن');
    const q4k = el('span', 'badge badge-4k', '4K');
    const hdr = el('span', 'badge badge-hdr', 'HDR');
    const live = isLiveStatus(m.status);
    const desc = [m.round, m.venue, m.channel].filter(Boolean).join(' • ');
    const ymd = Time.ymdOfIso(m.kickoff);
    const teamLine = t => {
      const logo = teamLogo(t, 'hero');
      logo.setAttribute('aria-hidden', 'true');
      return el('span', 't-team', logo, el('span', 't-name', t.name));
    };
    s.append(
      el('i', 'hero-bokeh'), el('i', 'hero-beam b1'), el('i', 'hero-beam b2'), el('i', 'hero-beam b3'),
      el('span', 'hero-ghost', BRAND_EN + '+'), el('i', 'hero-pitch'));
    if (photo) s.appendChild(photo);
    s.append(
      el('div', 'container hero-inner',
        el('div', 'hero-copy',
          el('div', 'hero-kicker', el('span', 'tag', 'المباراة المميزة • ' + m.league.name),
            live ? el('span', 'status', el('i', 'live-dot'), 'مباشر') : null),
          el('h2', 'hero-title', teamLine(m.homeTeam), el('span', 't-vs', hasScore(m) ? m.homeScore + ' - ' + m.awayScore : 'ضد'), teamLine(m.awayTeam)),
          el('ul', 'hero-meta',
            el('li', null, ic('cal'), dayWord(ymd)),
            el('li', null, ic('clock'), el('span', 'time', Time.formatTime(m.kickoff)), ' بتوقيت ' + TZ_LABEL),
            el('li', null, ic('trophy'), m.league.name)),
          el('div', 'hero-badges', q4k, hdr),
          desc ? el('p', 'hero-desc', desc) : null,
          el('div', 'hero-cta', watch))));
    return s;
  }
  function initHero(matches) {
    const stage = $('#heroStage');
    if (!stage) return;
    const hero = $('#hero');
    if (hero._heroCleanup) { try { hero._heroCleanup(); } catch (e) {} }
    const rail = $('.hero-rail', hero);
    const DUR = 8000;
    const n = matches.length;
    const slides = matches.map((m, i) => heroSlide(m, i, n));
    stage.replaceChildren(...slides);
    if (rail) rail.hidden = false;
    const thumbsBox = $('#railThumbs');
    if (!thumbsBox) return;
    thumbsBox.replaceChildren();
    thumbsBox.style.gridTemplateColumns = 'repeat(' + Math.max(1, n) + ', minmax(0, 1fr))';
    const thumbs = matches.map((m, i) => {
      const b = el('button', 'rail-thumb tone-' + m.league.tone,
        el('span', 'n', (i < 9 ? '0' : '') + (i + 1) + ' • ' + m.league.name),
        el('b', null, m.homeTeam.name + ' × ' + m.awayTeam.name),
        el('small', null, dayWord(Time.ymdOfIso(m.kickoff)) + ' • ' + Time.formatTime(m.kickoff)),
        el('span', 'bar', el('i')));
      b.type = 'button';
      b.style.setProperty('--thumb-t', 'var(--tone-hi)');
      b.setAttribute('aria-label', 'عرض المباراة المميزة ' + (i + 1) + ': ' + m.homeTeam.name + ' ضد ' + m.awayTeam.name);
      b.addEventListener('click', () => { go(i); restart(); });
      thumbsBox.appendChild(b);
      return b;
    });
    thumbsBox.style.setProperty('--dur', DUR + 'ms');
    let idx = 0, timer = null, paused = reduceMotion || n < 2, hover = false;
    const prev = $('#heroPrev'), next = $('#heroNext'), toggle = $('#heroToggle');
    function go(i) {
      if (!slides.length) return;
      idx = ((i % slides.length) + slides.length) % slides.length;
      slides.forEach((s, k) => {
        s.classList.toggle('is-active', k === idx);
        s.setAttribute('aria-hidden', k === idx ? 'false' : 'true');
        try { if (k === idx) s.removeAttribute('inert'); else s.setAttribute('inert', 'inert'); } catch (e) {}
      });
      thumbs.forEach((t, k) => {
        if (k === idx) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current');
        const bar = $('.bar i', t);
        if (!bar) return;
        bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '';
      });
    }
    function restart() {
      clearInterval(timer); timer = null;
      if (!paused && slides.length > 1) timer = setInterval(() => { if (!paused && !hover) go(idx + 1); }, DUR);
    }
    function syncToggle() {
      if (!toggle) return;
      $('use', toggle).setAttribute('href', paused ? '#i-play' : '#i-pause');
      toggle.setAttribute('aria-label', paused ? 'تشغيل التبديل التلقائي' : 'إيقاف التشغيل التلقائي');
      stage.setAttribute('aria-live', paused ? 'polite' : 'off');
      hero.classList.toggle('is-paused', paused);
    }
    const onPrev = () => { go(idx - 1); restart(); };
    const onNext = () => { go(idx + 1); restart(); };
    const onToggle = () => { paused = !paused; syncToggle(); restart(); };
    const onEnter = () => { hover = true; hero.classList.add('is-paused'); };
    const onLeave = () => { hover = false; hero.classList.toggle('is-paused', paused); };
    const onFocusIn = () => { hover = true; };
    const onFocusOut = () => { hover = false; };
    if (prev) prev.addEventListener('click', onPrev);
    if (next) next.addEventListener('click', onNext);
    if (toggle) toggle.addEventListener('click', onToggle);
    hero.addEventListener('mouseenter', onEnter);
    hero.addEventListener('mouseleave', onLeave);
    hero.addEventListener('focusin', onFocusIn);
    hero.addEventListener('focusout', onFocusOut);
    hero._heroCleanup = () => {
      clearInterval(timer);
      if (prev) prev.removeEventListener('click', onPrev);
      if (next) next.removeEventListener('click', onNext);
      if (toggle) toggle.removeEventListener('click', onToggle);
      hero.removeEventListener('mouseenter', onEnter);
      hero.removeEventListener('mouseleave', onLeave);
      hero.removeEventListener('focusin', onFocusIn);
      hero.removeEventListener('focusout', onFocusOut);
      hero._heroCleanup = null;
    };
    $$('.rail-ctrl button', hero).forEach(b => { b.hidden = n < 2; });
    go(0); syncToggle(); restart();
  }

  // Reviews backed by SQLite API
  function initReviews() {
    const form = $('#reviewForm');
    if (!form) return;
    const ratingBox = $('#rvRating'), msg = $('#reviewMessage');
    const nameIn = $('#rvName'), textIn = $('#rvText'), count = $('#rvCount'), list = $('#localReviews');
    if (!ratingBox || !nameIn || !textIn || !list) return;
    let rating = 5;
    ratingBox.appendChild(el('span', 'rl', 'التقييم:')).id = 'ratingLbl';
    const labels = [];
    for (let v = 1; v <= 5; v++) {
      const input = el('input', 'sr-only');
      input.type = 'radio'; input.name = 'rating'; input.value = String(v); input.checked = v === rating;
      input.setAttribute('aria-label', v + ' من 5');
      const lab = el('label', null, input, ic('star', 'fill'));
      input.addEventListener('change', () => { rating = v; paint(); });
      labels.push(lab);
      ratingBox.appendChild(lab);
    }
    const paint = () => labels.forEach((l, i) => l.classList.toggle('on', i < rating));
    paint();
    const stars = n => {
      const wEl = el('span', 'stars-row');
      for (let i = 1; i <= 5; i++) wEl.appendChild(ic('star', 'fill' + (i <= n ? ' on' : '')));
      return wEl;
    };
    function renderData(payload) {
      const items = Array.isArray(payload.items) ? payload.items : [];
      const avg = typeof payload.average === 'number' ? payload.average : 0;
      const cnt = typeof payload.count === 'number' ? payload.count : items.length;
      $('#scoreNum').textContent = avg.toFixed(1);
      $('#scoreCount').textContent = cnt + ' تقييمات';
      const sc = $('#scoreStars');
      sc.replaceChildren();
      for (let i = 1; i <= 5; i++) sc.appendChild(ic('star', 'fill' + (i <= Math.round(avg) ? ' on' : '')));
      list.hidden = !items.length;
      list.replaceChildren();
      if (items.length) {
        list.appendChild(el('h3', null, 'أحدث آراء المستخدمين'));
        items.forEach(r => list.appendChild(el('div', 'local-review',
          el('header', null, el('b', null, r.name), stars(r.rating)),
          el('p', null, r.text))));
      }
    }
    function refreshReviews(force) {
      Data.getReviews({ force: force }).then(res => renderData(res.data)).catch(() => {});
    }
    textIn.addEventListener('input', () => { count.textContent = textIn.value.length + '/500'; });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const name = nameIn.value.trim(), text = textIn.value.trim();
      msg.className = 'form-msg';
      if (name.length < 2) { msg.classList.add('err'); msg.textContent = 'اكتب اسماً من حرفين على الأقل.'; nameIn.focus(); return; }
      if (text.length < 3) { msg.classList.add('err'); msg.textContent = 'اكتب تعليقاً لا يقل عن 3 أحرف.'; textIn.focus(); return; }
      const submitBtn = $('button[type="submit"]', form);
      if (submitBtn) submitBtn.disabled = true;
      Data.postReview({ name: name, rating: rating, text: text }).then(() => {
        msg.classList.add('ok');
        msg.textContent = 'تم حفظ تقييمك بنجاح، شكراً لمشاركتك!';
        form.reset(); rating = 5; labels[4].firstChild.checked = true; paint(); count.textContent = '0/500';
        refreshReviews(true);
      }).catch(err => {
        msg.classList.add('err');
        msg.textContent = (err && err.message) || 'تعذر حفظ التقييم، حاول مجدداً.';
      }).finally(() => {
        if (submitBtn) submitBtn.disabled = false;
      });
    });
    refreshReviews(false);
  }

  // Dynamic SEO
  const Seo = (function () {
    const SC = CFG.SEO || {};
    const BRAND = SC.BRAND || BRAND_NAME;
    const head = document.head;
    const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trim() + '…' : s; };
    const abs = u => { try { return new URL(u, w.location.href).href; } catch (e) { return ''; } };
    function meta(attr, key, content) {
      const found = $$('meta[' + attr + '="' + key + '"]', head);
      found.slice(1).forEach(x => x.remove());
      let m = found[0];
      if (content == null || content === '') { if (m) m.remove(); return; }
      if (!m) { m = document.createElement('meta'); m.setAttribute(attr, key); head.appendChild(m); }
      m.setAttribute('content', content);
    }
    function set(o) {
      o = o || {};
      let title = clip(o.title || BRAND, 90);
      if (title.indexOf(BRAND) < 0 && (title + ' | ' + BRAND).length <= 90) title += ' | ' + BRAND;
      document.title = title;
      const desc = clip(o.description || SC.HOME_DESCRIPTION || '', 200);
      meta('name', 'description', desc);
      meta('name', 'keywords', (o.keywords || SC.KEYWORDS || []).join('، '));
      const url = o.canonical ? abs(o.canonical) : '';
      meta('property', 'og:site_name', BRAND);
      meta('property', 'og:title', title);
      meta('property', 'og:description', desc);
      meta('property', 'og:url', url);
    }
    return { set, clip, abs };
  })();

  function seoDefaults(route) {
    const SC = CFG.SEO || {};
    const homeUrl = href('home');
    if (route === 'home') Seo.set({ title: SC.HOME_TITLE, description: SC.HOME_DESCRIPTION, canonical: homeUrl });
    else if (route === 'leagues') Seo.set({ title: 'الدوريات والبطولات', description: 'تصفّح الدوريات والبطولات وترتيب الفرق على ' + BRAND_NAME, canonical: href('leagues') });
    else if (route === 'schedule') Seo.set({ title: 'جدول المباريات بتوقيت ' + TZ_LABEL, description: 'جدول مباريات اليوم والغد ونتائج الأمس بتوقيت ' + TZ_LABEL, canonical: href('schedule') });
    else if (route === 'match') Seo.set({ title: 'تفاصيل المباراة والبث المباشر', description: 'مشاهدة المباراة وتفاصيل الأحداث والتشكيلة على ' + BRAND_NAME, canonical: href('match') });
    else if (route === 'news') Seo.set({ title: 'الأخبار الرياضية', description: 'آخر الأخبار والمقالات والأدلة على ' + BRAND_NAME, canonical: href('news') });
  }

  const IS_MOCK = !!(Data.mode && Data.mode.mock);
  function showModeNotice() {
    if (!IS_MOCK) return;
    setNotice('mock', 'وضع المعاينة التجريبية مفعّل حالياً (لم يتم ربط config.js بخادم الـ VPS بعد). عدّل API_BASE_URL في config.js لعرض مبارياتك الحقيقية.');
  }

  const Onside = {
    pages: {}, route: 'home',
    IS_MOCK, el, ic, link, $, $$, href, toast, initial, dayWord, STATUS_AR, isLiveStatus, hasScore,
    errorInfo, stateBox, skeleton, setNotice, noteResult, teamLogo, leagueBadge, logoPh,
    matchCard, fixtureRow, resultCard, leagueGroups, newsCard, leagueTile, leagueCard, statusChip, scoreNode,
    bindTabs, syncTabs, urlParams, setParam, initHero, initReviews, resolveRouteLinks, Seo,
    boot() {
      injectSprite();
      const route = resolveRoute();
      Onside.route = route;
      document.body.dataset.page = route;
      document.body.classList.toggle('match-page', route === 'match');
      renderHeader(route);
      renderFooter();
      resolveRouteLinks(document);
      initChrome();
      initTelegramPrompt();
      showModeNotice();
      try { seoDefaults(route); } catch (e) {}
      const run = Onside.pages[route];
      if (run) run();
    }
  };
  w.Onside = Onside;
})(window);
