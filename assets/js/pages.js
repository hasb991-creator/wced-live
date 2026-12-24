/* ==========================================================================
   pages.js — Page controllers for Home, Leagues, Schedule, News & Match
   ========================================================================== */
(function (w) {
  'use strict';
  const O = w.Onside, Data = w.OnsideData, Time = w.OnsideTime, CFG = w.ONSIDE_CONFIG || {};
  if (!O || !Data || !Time) return;
  const { el, ic, $, href } = O;
  const isAbort = e => e && e.code === 'ABORTED';
  const nowIso = ts => new Date(ts || Date.now()).toISOString();
  const BRAND = CFG.SITE_NAME || 'ويكد لايف';
  const BRAND_EN = CFG.SITE_BRAND_EN || 'WCED';
  const TZ_LABEL = CFG.TIMEZONE_LABEL || 'بغداد (GMT+3)';

  function mount(host, o) {
    if (!host) return function () { return Promise.resolve(null); };
    let token = 0;
    async function run(opts) {
      opts = opts || {};
      const my = ++token;
      if (!opts.silent) { host.setAttribute('aria-busy', 'true'); host.replaceChildren(O.skeleton(o.skel, o.n)); }
      try {
        const res = await o.load(opts);
        if (my !== token) return null;
        O.noteResult(res);
        if (o.isEmpty && o.isEmpty(res.data)) host.replaceChildren(O.stateBox('empty', o.emptyTitle, o.emptyText));
        else o.render(res, host);
        return res;
      } catch (err) {
        if (my !== token || isAbort(err)) return null;
        if (opts.silent) { O.toast('تعذر تحديث البيانات الآن. سنعيد المحاولة لاحقاً.'); return null; }
        const info = O.errorInfo(err);
        host.replaceChildren(O.stateBox('error', info.title, info.text, () => run()));
        return null;
      } finally {
        if (my === token) host.removeAttribute('aria-busy');
      }
    }
    return run;
  }
  const byKickoff = (a, b) => (a.kickoff < b.kickoff ? -1 : a.kickoff > b.kickoff ? 1 : 0);
  const ORDER = { live: 0, halftime: 0, scheduled: 1, finished: 2 };
  const rank = m => (m.status in ORDER ? ORDER[m.status] : 3);

  /* ===================== الرئيسية ===================== */
  O.pages.home = function () {
    try { O.initReviews(); } catch (e) {}
    try { heroSection(); } catch (e) {}
    try { todaySection(); } catch (e) {}
    try { resultsSection(); } catch (e) {}
    try {
      mount($('#homeNews'), {
        skel: 'news', n: 3,
        load: o => Data.getNews({ limit: 3, force: o.force }),
        isEmpty: d => !d.length, emptyTitle: 'لا توجد أخبار بعد', emptyText: 'ستظهر آخر الأخبار هنا عند نشرها.',
        render: (res, host) => host.replaceChildren(...res.data.slice(0, 3).map(O.newsCard))
      })();
    } catch (e) {}
  };

  function resultsSection() {
    const host = $('#resultsDays');
    if (!host) return;
    const days = CFG.RESULTS_DAYS > 0 ? CFG.RESULTS_DAYS : 7;
    const note = $('#resultsNote');
    if (note) note.textContent = 'نتائج المباريات المنتهية خلال آخر ' + days + ' أيام — بتوقيت ' + TZ_LABEL + '.';
    mount(host, {
      skel: 'result', n: 6,
      load: o => Data.getRecentResults({ days: days, force: o && o.force }).then(res =>
        Object.assign({}, res, { data: res.data.filter(m => m.status === 'finished' && m.homeScore !== null && m.awayScore !== null).slice(0, 60) })),
      isEmpty: d => !d.length, emptyTitle: 'لا توجد نتائج بعد', emptyText: 'ستظهر هنا نتائج المباريات فور انتهائها. افتح الجدول لاختيار يوم آخر.',
      render: (res, host) => {
        const byDay = new Map();
        res.data.slice().sort((a, b) => (a.kickoff < b.kickoff ? 1 : a.kickoff > b.kickoff ? -1 : 0)).forEach(m => {
          const d = Time.ymdOfIso(m.kickoff);
          if (!byDay.has(d)) byDay.set(d, []);
          byDay.get(d).push(m);
        });
        host.replaceChildren(...Array.from(byDay.entries()).map(([d, list]) =>
          el('section', 'results-day',
            el('div', 'results-day-head',
              el('h3', null, O.dayWord(d) === Time.formatLong(d) ? Time.formatLong(d) : O.dayWord(d) + ' — ' + Time.formatLong(d)),
              O.link('results-day-link', href('schedule', { date: d, status: 'finished' }), 'كل مباريات اليوم', ic('arrow-l'))),
            el('div', 'result-grid', ...list.map(O.resultCard)))));
      }
    })();
  }

  function onHeroBoard(m, now) {
    if (!m || m.status !== 'finished') return true;
    const mins = CFG.FINISHED_HERO_MINUTES;
    if (!(mins > 0)) return false;
    const t = m.finishedAt ? Date.parse(m.finishedAt) : Date.parse(m.kickoff) + 2 * 3600000;
    return Number.isFinite(t) && (now - t) < mins * 60000;
  }

  function heroSection() {
    const stage = $('#heroStage'), rail = $('#hero .hero-rail');
    if (!stage) return;
    if (rail) rail.hidden = true;
    let heroList = [], heroTick = null;
    const msg = (kind, t, x, retry) => stage.replaceChildren(el('div', 'container hero-empty', O.stateBox(kind, t, x, retry)));
    function paint(list) {
      heroList = list.slice(0, 20);
      if (!heroList.length) {
        if (rail) rail.hidden = true;
        msg('empty', 'لا توجد مباراة مميزة حالياً', 'ستظهر هنا أبرز المواجهات عندما تتوفر.');
        return;
      }
      O.initHero(heroList);
    }
    function pruneHero() {
      const now = Date.now();
      const next = heroList.filter(m => onHeroBoard(m, now));
      if (next.length === heroList.length) return;
      paint(next);
    }
    async function run() {
      stage.setAttribute('aria-busy', 'true');
      stage.replaceChildren(O.skeleton('hero'));
      try {
        const b = await Data.getBootstrap();
        let matches = [];
        if (Array.isArray(b.data.heroMatches) && b.data.heroMatches.length) {
          matches = b.data.heroMatches.filter(m => onHeroBoard(m, Date.now()));
        } else {
          const ids = (b.data.heroMatchIds || []).slice(0, 20);
          const settled = await Promise.allSettled(ids.map(id => Data.getMatch(id)));
          matches = settled.filter(r => r.status === 'fulfilled').map(r => r.value.data).filter(m => onHeroBoard(m, Date.now()));
        }
        if (!matches.length) {
          const today = await Data.getMatchesByDate(Time.today());
          const live = today.data.filter(m => O.isLiveStatus(m.status));
          const pool = live.length ? live : today.data.slice().sort(byKickoff);
          matches = pool.filter(m => onHeroBoard(m, Date.now())).slice(0, 3);
        }
        O.noteResult(b);
        paint(matches);
        clearInterval(heroTick);
        heroTick = setInterval(pruneHero, 30000);
      } catch (err) {
        const i = O.errorInfo(err);
        msg('error', i.title, i.text, run);
      } finally { stage.removeAttribute('aria-busy'); }
    }
    run();
  }

  const boardMs = () => (CFG.FINISHED_BOARD_MINUTES > 0 ? CFG.FINISHED_BOARD_MINUTES : 15) * 60000;
  function onTodayBoard(m, now) {
    if (m.status !== 'finished') return true;
    const t = m.finishedAt ? Date.parse(m.finishedAt) : Date.parse(m.kickoff) + 2 * 3600000;
    return !isFinite(t) || (now || Date.now()) - t < boardMs();
  }

  function todaySection() {
    const panel = $('#todayGrid');
    const today = Time.today(), tomorrow = Time.addDays(today, 1), yesterday = Time.addDays(today, -1);
    const st = { f: 'all', today: null, tomorrow: null, yesterday: null, loading: true, err: {}, sig: '' };
    const tabs = O.bindTabs($('#todayTabs'), v => { st.f = v; render(); });
    const activeYesterday = () => (st.yesterday || []).filter(m => onTodayBoard(m) && (O.isLiveStatus(m.status) || m.status === 'scheduled' || (m.status === 'finished' && onTodayBoard(m))));
    const boardToday = () => {
      if (!st.today && !st.yesterday) return null;
      const tList = (st.today || []).filter(m => onTodayBoard(m));
      const yList = activeYesterday();
      const map = new Map();
      [...yList, ...tList].forEach(m => map.set(m.id, m));
      return Array.from(map.values());
    };
    const sigOf = () => (boardToday() || []).map(m => m.id + ':' + m.status).join('|');
    const listFor = f => {
      if (f === 'tomorrow') return st.tomorrow;
      const base = boardToday();
      if (!base) return null;
      return f === 'live' ? base.filter(m => O.isLiveStatus(m.status)) : base;
    };
    function render() {
      O.syncTabs(tabs, st.f, f => { const l = listFor(f); return l ? l.length : '–'; });
      panel.setAttribute('aria-labelledby', 'tab-' + st.f);
      panel.setAttribute('aria-busy', st.loading ? 'true' : 'false');
      if (st.loading) { const sk = el('div', 'match-grid'); sk.appendChild(O.skeleton('card', 3)); panel.replaceChildren(sk); return; }
      const err = st.f === 'tomorrow' ? st.err.tomorrow : st.err.today;
      if (err) { const i = O.errorInfo(err); panel.replaceChildren(O.stateBox('error', i.title, i.text, load)); return; }
      st.sig = sigOf();
      const list = (listFor(st.f) || []).slice().sort((a, b) => rank(a) - rank(b) || byKickoff(a, b));
      panel.replaceChildren(...(list.length ? O.leagueGroups(list, O.matchCard, 'match-grid')
        : [O.stateBox('empty', st.f === 'live' ? 'لا توجد مباريات مباشرة الآن' : 'لا توجد مباريات', st.f === 'tomorrow' ? 'لا مباريات مجدولة غداً.' : 'جرّب تبويباً آخر أو افتح الجدول الكامل.')]));
    }
    async function load() {
      st.loading = true; render();
      const r = await Promise.allSettled([Data.getMatchesByDate(today), Data.getMatchesByDate(tomorrow), Data.getMatchesByDate(yesterday)]);
      st.today = r[0].status === 'fulfilled' ? r[0].value.data : null;
      st.tomorrow = r[1].status === 'fulfilled' ? r[1].value.data : null;
      st.yesterday = r[2].status === 'fulfilled' ? r[2].value.data : null;
      st.err = { today: r[0].reason, tomorrow: r[1].reason, yesterday: r[2].reason };
      if (r[0].status === 'fulfilled') O.noteResult(r[0].value);
      st.loading = false; render();
    }
    render(); load();
    setInterval(() => {
      if (document.visibilityState !== 'visible' || st.loading || (!st.today && !st.yesterday)) return;
      if (sigOf() !== st.sig) render();
    }, 30000);
    if (CFG.LIVE_REFRESH_MS > 0) {
      setInterval(() => {
        if (document.visibilityState !== 'visible') return;
        const allCurrent = (st.today || []).concat(st.yesterday || []);
        const hasLive = allCurrent.some(m => O.isLiveStatus(m.status));
        if (!hasLive) return;
        Promise.allSettled([Data.getMatchesByDate(today, { force: true }), Data.getMatchesByDate(tomorrow), Data.getMatchesByDate(yesterday, { force: true })]).then(r => {
          if (r[0].status === 'fulfilled') { st.today = r[0].value.data; O.noteResult(r[0].value); }
          if (r[1].status === 'fulfilled') st.tomorrow = r[1].value.data;
          if (r[2].status === 'fulfilled') st.yesterday = r[2].value.data;
          render();
        });
      }, CFG.LIVE_REFRESH_MS);
    }
  }

  /* ===================== الدوريات ===================== */
  O.pages.leagues = function () {
    const id = O.urlParams().get('id');
    if (id) leagueDetail(id); else leagueDirectory();
  };
  const normAr = s => String(s || '').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').trim();

  function leagueDirectory() {
    $('#leagueDirectory').hidden = false;
    const grid = $('#leaguesGrid'), input = $('#leagueSearch'), count = $('#leagueCount');
    let all = [], loaded = false;
    input.value = (O.urlParams().get('q') || '').slice(0, 80);
    function draw() {
      if (!loaded) return;
      const raw = input.value.trim(), q = normAr(raw);
      const list = q ? all.filter(l => normAr([l.name, l.nameEn, l.country, l.competition].join(' ')).includes(q)) : all;
      count.textContent = q ? 'نتائج البحث: ' + list.length + ' من ' + all.length : 'عدد البطولات: ' + all.length;
      if (!list.length) {
        const clear = el('button', 'btn btn-primary', 'مسح البحث'); clear.type = 'button';
        clear.addEventListener('click', () => { input.value = ''; O.setParam('q', '', ''); draw(); input.focus(); });
        grid.replaceChildren(O.stateBox('empty', 'لا توجد نتائج', 'لم نجد بطولة تطابق «' + raw + '». جرّب اسماً آخر أو اسم الدولة.', null, clear));
      } else grid.replaceChildren(...list.map(O.leagueCard));
    }
    input.addEventListener('input', () => { O.setParam('q', input.value.trim(), ''); draw(); });
    $('#leagueSearchForm').addEventListener('submit', e => e.preventDefault());
    mount(grid, {
      skel: 'league', n: 6,
      load: o => Data.getLeagues(o),
      isEmpty: d => !d.length, emptyTitle: 'لا توجد بطولات بعد', emptyText: 'ستظهر البطولات هنا عند إضافتها من لوحة التحكم.',
      render: res => { all = res.data; loaded = true; draw(); }
    })();
  }

  function leagueDetail(id) {
    const host = $('#leagueDetail');
    host.hidden = false;
    const h1 = $('#leaguesH1');
    mount(host, {
      skel: 'block', n: 2,
      load: o => Data.getLeague(id, o),
      render: res => {
        const l = res.data;
        h1.textContent = l.name;
        O.Seo.set({
          title: l.name + ' — جدول المباريات والنتائج والترتيب',
          description: 'مباريات ' + l.name + (l.country ? ' (' + l.country + ')' : '') + ' ونتائجها وترتيب الفرق على ' + BRAND,
          canonical: href('leagues', { id: l.id })
        });
        const head = el('div', 'detail-head tone-' + l.tone, O.leagueBadge(l, 'lg'),
          el('div', null, el('h2', null, l.name), el('p', null, [l.country, l.competition, l.nameEn].filter(Boolean).join(' • '))),
          O.link('btn btn-primary', href('schedule', { league: l.id }), 'مباريات هذه البطولة', ic('arrow-l')));
        const back = O.link('back-link', href('leagues'), ic('arrow-r'), 'كل البطولات');
        const rows = (l.standings || []);
        let table;
        if (rows.length) {
          const th = ['#', 'الفريق', 'لعب', 'فاز', 'تعادل', 'خسر', 'له', 'عليه', 'النقاط'];
          table = el('div', 'table-wrap', el('table', 'table',
            el('caption', 'sr-only', 'ترتيب ' + l.name),
            el('thead', null, el('tr', null, ...th.map(t => { const c = el('th', null, t); c.scope = 'col'; return c; }))),
            el('tbody', null, ...rows.map(r => el('tr', null,
              el('td', null, String(r.rank)),
              el('td', 'team', el('span', 'fx-team', O.teamLogo(r.team, 'sm'), el('span', 'name', r.team.name))),
              el('td', null, String(r.played)), el('td', null, String(r.won)), el('td', null, String(r.drawn)), el('td', null, String(r.lost)),
              el('td', null, String(r.goalsFor)), el('td', null, String(r.goalsAgainst)), el('td', 'pts', String(r.points)))))));
        } else table = el('div', 'empty', el('b', null, 'الترتيب غير متاح بعد'), 'سيظهر جدول الترتيب عند إضافته من لوحة التحكم.');
        const side = el('section', 'panel tone-' + l.tone,
          el('h2', null, ic('trophy'), 'عن البطولة'),
          el('p', null, l.description || 'لا يوجد وصف لهذه البطولة بعد.'),
          el('div', 'lc-meta', l.country ? el('span', 'meta-chip', ic('pin'), l.country) : null, l.teamCount ? el('span', 'meta-chip', ic('users'), l.teamCount + ' فرق') : null));
        host.replaceChildren(back, head, el('div', 'detail-cols', el('section', null, el('h2', 'sec-title', 'ترتيب الدوري'), table), side));
      }
    })();
  }

  /* ===================== جدول المباريات ===================== */
  O.pages.schedule = function () {
    const P = O.urlParams();
    const today0 = Time.today();
    let date = today0;
    if (Time.isYmd(P.get('date'))) date = P.get('date');
    else if (P.get('day') === 'yesterday') date = Time.addDays(today0, -1);
    else if (P.get('day') === 'tomorrow') date = Time.addDays(today0, 1);
    const STATUS_F = [['all', 'الكل'], ['live', 'مباشر'], ['upcoming', 'قادمة'], ['finished', 'انتهت']];
    let status = STATUS_F.some(s => s[0] === P.get('status')) ? P.get('status') : 'all';
    let leagueId = Data.isValidId(P.get('league')) ? P.get('league') : '';
    let list = null, lastRes = null;

    const panel = $('#schedPanel'), picker = $('#datePicker'), refreshBtn = $('#refreshBtn');
    const updated = $('#updatedAt'), heading = $('#dateHeading'), summary = $('#schedSummary'), note = $('#leagueFilterNote');

    function syncUrl() {
      const q = new URLSearchParams();
      if (date !== Time.today()) q.set('date', date);
      if (status !== 'all') q.set('status', status);
      if (leagueId) q.set('league', leagueId);
      const s = q.toString();
      history.replaceState(null, '', w.location.pathname + (s ? '?' + s : '') + w.location.hash);
    }

    const dayBox = $('#dayQuick');
    const dayBtns = [[-1, 'أمس'], [0, 'اليوم'], [1, 'غداً']].map(d => {
      const b = el('button', null, d[1]); b.type = 'button';
      b.addEventListener('click', () => setDate(Time.addDays(Time.today(), d[0])));
      dayBox.appendChild(b); return { b, off: d[0] };
    });
    const stBox = $('#statusChips');
    const stBtns = STATUS_F.map(s => {
      const cnt = el('span', 'count', ''); const b = el('button', null, s[1], ' ', cnt); b.type = 'button';
      b.addEventListener('click', () => { status = s[0]; syncUrl(); paint(); });
      stBox.appendChild(b); return { b, key: s[0], cnt };
    });

    function paintControls() {
      const t = Time.today();
      dayBtns.forEach(d => d.b.setAttribute('aria-pressed', date === Time.addDays(t, d.off) ? 'true' : 'false'));
      picker.value = date;
      heading.textContent = Time.formatLong(date);
      stBtns.forEach(s => s.b.setAttribute('aria-pressed', s.key === status ? 'true' : 'false'));
      O.Seo.set({ title: 'جدول مباريات ' + Time.formatLong(date), description: 'مباريات ونتائج ' + Time.formatLong(date) + ' بتوقيت ' + TZ_LABEL, canonical: href('schedule', { date }) });
    }
    const matchStatus = m => (O.isLiveStatus(m.status) ? 'live' : m.status === 'scheduled' ? 'upcoming' : m.status === 'finished' ? 'finished' : 'other');

    function paint() {
      paintControls();
      if (!list) return;
      const scoped = leagueId ? list.filter(m => m.leagueId === leagueId) : list;
      stBtns.forEach(s => { s.cnt.textContent = String(s.key === 'all' ? scoped.length : scoped.filter(m => matchStatus(m) === s.key).length); });
      const shown = scoped.filter(m => status === 'all' || matchStatus(m) === status).sort(byKickoff);
      note.replaceChildren();
      if (leagueId) {
        const name = (list.find(m => m.leagueId === leagueId) || {}).league;
        const x = el('button', null, ic('x')); x.type = 'button'; x.setAttribute('aria-label', 'إلغاء تصفية البطولة');
        x.addEventListener('click', () => { leagueId = ''; syncUrl(); paint(); });
        note.append(el('span', 'filter-pill', 'البطولة: ' + (name ? name.name : leagueId), x));
      }
      if (!shown.length) {
        const reset = status !== 'all' || leagueId ? (() => { const b = el('button', 'btn btn-primary', 'عرض كل مباريات اليوم'); b.type = 'button'; b.addEventListener('click', () => { status = 'all'; leagueId = ''; syncUrl(); paint(); }); return b; })() : null;
        summary.textContent = '';
        panel.replaceChildren(O.stateBox('empty', list.length ? 'لا توجد مباريات ضمن هذا الفلتر' : 'لا توجد مباريات في هذا اليوم', list.length ? 'جرّب فلتراً آخر.' : 'اختر يوماً آخر من الأزرار أو من منتقي التاريخ.', null, reset));
        return;
      }
      const leagueCount = new Set(shown.map(m => m.leagueId)).size;
      summary.textContent = shown.length + ' مباراة في ' + leagueCount + ' بطولة • التوقيت: ' + TZ_LABEL;
      panel.replaceChildren(el('div', 'fixtures', ...shown.map(O.fixtureRow)));
    }

    const run = mount(panel, {
      skel: 'row', n: 8,
      load: o => Data.getMatchesByDate(date, { force: o && o.force }),
      render: res => {
        list = res.data; lastRes = res;
        updated.textContent = 'آخر تحديث: ' + Time.formatTime(nowIso(res.fetchedAt)) + (res.stale ? ' • نسخة محفوظة' : '');
        paint();
      }
    });
    async function load(opts) {
      list = null; summary.textContent = ''; paintControls();
      stBtns.forEach(s => { s.cnt.textContent = ''; });
      const my = ++seq;
      refreshBtn.disabled = true; refreshBtn.classList.add('is-loading');
      try { await run(opts); } finally { if (my === seq) { refreshBtn.disabled = false; refreshBtn.classList.remove('is-loading'); } }
    }
    let seq = 0;
    function setDate(d) {
      if (!Time.isYmd(d) || d === date) { paintControls(); return; }
      date = d; syncUrl(); load();
    }
    picker.addEventListener('change', () => setDate(picker.value));
    refreshBtn.addEventListener('click', () => load({ force: true }));
    syncUrl();
    load();
    if (CFG.LIVE_REFRESH_MS > 0) {
      setInterval(() => {
        if (document.visibilityState !== 'visible' || !lastRes) return;
        const hasLive = list && list.some(m => O.isLiveStatus(m.status));
        if (date !== Time.today() && !hasLive) return;
        run({ force: true, silent: true });
      }, CFG.LIVE_REFRESH_MS);
    }
  };

  /* ===================== الأخبار ===================== */
  O.pages.news = function () {
    const slug = O.urlParams().get('slug');
    if (slug) newsArticle(slug); else newsList();
  };
  function newsList() {
    $('#newsList').hidden = false;
    const grid = $('#newsGrid'), chips = $('#newsChips');
    let all = [], cat = 'الكل';
    const p = O.urlParams().get('cat');
    function draw() {
      const cats = ['الكل'].concat(Array.from(new Set(all.map(n => n.category).filter(Boolean))));
      if (!cats.includes(cat)) cat = 'الكل';
      chips.replaceChildren(...cats.map(c => {
        const b = el('button', 'chip', c); b.type = 'button'; b.setAttribute('aria-pressed', c === cat ? 'true' : 'false');
        b.addEventListener('click', () => { cat = c; O.setParam('cat', c, 'الكل'); draw(); });
        return b;
      }));
      const list = all.filter(n => cat === 'الكل' || n.category === cat);
      grid.classList.toggle('lead', cat === 'الكل' && list.length > 2);
      grid.replaceChildren(...list.map(O.newsCard));
    }
    mount(grid, {
      skel: 'news', n: 6,
      load: o => Data.getNews({ force: o.force }),
      isEmpty: d => !d.length, emptyTitle: 'لا توجد أخبار بعد', emptyText: 'ستظهر الأخبار هنا عند نشرها.',
      render: res => { all = res.data; if (p) cat = p; draw(); }
    })();
  }
  function newsArticle(slug) {
    const host = $('#newsArticle');
    host.hidden = false;
    mount(host, {
      skel: 'block', n: 2,
      load: o => Data.getArticle(slug, o),
      render: res => {
        const n = res.data;
        const artUrl = href('news', { slug: n.slug || slug });
        O.Seo.set({ title: n.title, description: n.excerpt || n.title, canonical: artUrl });
        const meta = el('div', 'meta', n.category ? el('span', 'meta-chip', n.category) : null,
          n.publishedAt ? el('span', null, Time.formatShortIso(n.publishedAt)) : null,
          n.author ? el('span', null, n.author) : null);
        const art = el('div', 'news-art tone-' + n.tone, ic('news'));
        if (n.image) {
          const img = el('img'); img.src = n.image; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
          img.addEventListener('error', () => img.remove(), { once: true });
          art.prepend(img);
        }
        host.replaceChildren(el('article', 'article',
          O.link('back-link', href('news'), ic('arrow-r'), 'كل الأخبار'),
          meta, el('h1', null, n.title), art, ...(n.body || [n.excerpt]).filter(Boolean).map(t => el('p', null, t))));
      }
    })();
  }

  /* ===================== تفاصيل المباراة ===================== */
  O.pages.match = function () {
    const id = O.urlParams().get('id');
    const state = $('#matchState'), content = $('#matchContent');
    if (!id) { matchPicker(state); return; }
    if (!Data.isValidId(id)) {
      state.replaceChildren(O.stateBox('error', 'رابط غير صالح', 'معرّف المباراة في الرابط غير صحيح.', null, O.link('btn btn-primary', href('schedule'), 'جدول المباريات')));
      return;
    }

    const set = (sel, txt) => { const n = $(sel); if (n) n.textContent = txt; };
    let token = 0, timer = null, current = null, hasStream = false;

    const evHost = $('#mEvents'), luHost = $('#mLineups'), stHost = $('#mStats');
    const runEvents = mount(evHost, {
      skel: 'row', n: 3, load: o => Data.getMatchEvents(id, { force: o.force }),
      isEmpty: d => !d.length, emptyTitle: 'لا توجد أحداث حتى الآن', emptyText: 'ستظهر الأهداف والبطاقات هنا عند توفرها.',
      render: (res, host) => host.replaceChildren(eventsBoard(res.data))
    });
    const runLineups = mount(luHost, {
      skel: 'block', n: 1, load: o => Data.getMatchLineups(id, { force: o.force }),
      isEmpty: d => !d.available, emptyTitle: 'لم تُعلن التشكيلة بعد', emptyText: 'ستظهر التشكيلة الرسمية هنا عند إضافتها.',
      render: (res, host) => host.replaceChildren(lineupBoard(res.data))
    });
    const runStats = mount(stHost, {
      skel: 'row', n: 3, load: o => Data.getMatchStatistics(id, { force: o.force }),
      isEmpty: d => !d.length, emptyTitle: 'لا توجد إحصاءات بعد', emptyText: 'تظهر الإحصاءات بعد بداية المباراة.',
      render: (res, host) => host.replaceChildren(el('div', 'stat-rows', ...res.data.map(statRow)))
    });

    function eventItem(e) {
      const icon = e.type === 'yellow' ? el('i', 'card-y') : e.type === 'red' ? el('i', 'card-r') : ic(e.type === 'goal' ? 'ball' : e.type === 'sub' ? 'arrow-r' : 'pulse');
      const label = { goal: 'هدف', yellow: 'بطاقة صفراء', red: 'بطاقة حمراء', sub: 'تبديل', var: 'مراجعة الفيديو', other: 'حدث' }[e.type];
      return el('li', 'ev', el('span', 'min', e.minute + "'"), el('span', 'ev-ic', icon),
        el('span', 'ev-main', el('b', null, e.player || label), el('small', null, [label, e.detail].filter(Boolean).join(' • '))));
    }
    function eventCol(kind, team, items) {
      const head = el('div', 'ev-col-head', O.teamLogo(team, 'xs'), el('b', null, team.name));
      const list = items.length ? el('ol', 'events', ...items.map(eventItem)) : el('p', 'ev-empty', 'لا أحداث');
      return el('div', 'ev-col ' + kind, head, list);
    }
    function eventsBoard(list) {
      const newest = list.slice().sort((a, b) => b.minute - a.minute || String(b.id).localeCompare(String(a.id)));
      return el('div', 'ev-split',
        eventCol('home', current.homeTeam, newest.filter(e => e.teamSide !== 'away')),
        eventCol('away', current.awayTeam, newest.filter(e => e.teamSide === 'away')));
    }
    function formationLines(raw) {
      const nums = String(raw || '').split(/[^0-9]+/).map(Number).filter(n => n > 0 && n <= 6);
      if (!nums.length) return [4, 3, 3];
      if (nums[0] === 1 && nums.reduce((a, b) => a + b, 0) === 11) nums.shift();
      const sum = nums.reduce((a, b) => a + b, 0);
      if (sum === 10) return nums;
      if (sum < 10) { nums[nums.length - 1] += 10 - sum; return nums; }
      const out = []; let s = 0;
      for (const n of nums) {
        if (s + n > 10) { if (10 - s > 0) out.push(10 - s); break; }
        out.push(n); s += n;
        if (s === 10) break;
      }
      return out.length ? out : [4, 3, 3];
    }
    function shortPlayerName(n) {
      const parts = String(n || '').trim().split(/\s+/);
      return parts.length <= 2 ? parts.join(' ') : parts[0] + ' ' + parts[parts.length - 1];
    }
    function pitchRows(side) {
      const starters = (side.starters || []).slice();
      const gkIdx = starters.findIndex(p => p.position === 'حارس');
      const gk = gkIdx >= 0 ? starters.splice(gkIdx, 1)[0] : starters.shift();
      const lines = formationLines(side.formation);
      const rows = [{ kind: 'gk', players: gk ? [gk] : [] }];
      let i = 0;
      lines.forEach(count => {
        rows.push({ kind: 'line', players: starters.slice(i, i + count) });
        i += count;
      });
      if (i < starters.length && rows.length) rows[rows.length - 1].players = rows[rows.length - 1].players.concat(starters.slice(i));
      return rows;
    }
    function pitchMan(p) {
      const man = el('div', 'pitch-man');
      man.append(
        el('span', 'pitch-dot', p.number !== null && p.number !== undefined ? String(p.number) : ''),
        el('span', 'pitch-name', shortPlayerName(p.name)));
      man.title = [p.number, p.name, p.position].filter(v => v !== null && v !== undefined && v !== '').join(' — ');
      return man;
    }
    function pitchView(side) {
      const field = el('div', 'pitch-field');
      field.setAttribute('role', 'img');
      field.setAttribute('aria-label', 'ملعب ' + ((side.team && side.team.name) || 'الفريق'));
      field.append(
        el('i', 'pitch-half'), el('i', 'pitch-circle'), el('i', 'pitch-spot'),
        el('i', 'pitch-box top'), el('i', 'pitch-box bot'), el('i', 'pitch-six top'), el('i', 'pitch-six bot'),
        el('div', 'pitch-brand', BRAND_EN, el('b', null, '+'))
      );
      const xi = el('div', 'pitch-xi');
      pitchRows(side).forEach(row => {
        const line = el('div', 'pitch-row' + (row.kind === 'gk' ? ' gk' : ''));
        row.players.forEach(p => line.appendChild(pitchMan(p)));
        xi.appendChild(line);
      });
      field.appendChild(xi);
      const wrap = el('div', 'pitch-view');
      wrap.appendChild(field);
      if (side.substitutes && side.substitutes.length) {
        wrap.append(
          el('h4', 'pitch-subs-title', 'البدلاء'),
          el('ul', 'pitch-subs', ...side.substitutes.map(p =>
            el('li', null, el('span', 'num', p.number === null ? '' : String(p.number)), el('span', null, p.name), el('span', 'pos', p.position))))
        );
      }
      return wrap;
    }
    function lineupBoard(data) {
      const home = data.home, away = data.away;
      const homeTeam = (home && home.team) || current.homeTeam;
      const awayTeam = (away && away.team) || current.awayTeam;
      const tabs = el('div', 'pitch-tabs');
      tabs.setAttribute('role', 'tablist');
      const stage = el('div', 'pitch-stage');
      function tabBtn(team, side, selected) {
        const b = el('button', 'pitch-tab' + (selected ? ' active' : ''));
        b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', selected ? 'true' : 'false');
        b.append(O.teamLogo(team, 'xs'), el('span', 'pitch-tab-txt', el('b', null, team.name), side.formation ? el('small', null, side.formation) : null));
        return b;
      }
      const homeBtn = tabBtn(homeTeam, home, true), awayBtn = tabBtn(awayTeam, away, false);
      function show(side, btn) {
        [homeBtn, awayBtn].forEach(x => { x.classList.toggle('active', x === btn); x.setAttribute('aria-selected', x === btn ? 'true' : 'false'); });
        stage.replaceChildren(pitchView(side));
      }
      homeBtn.addEventListener('click', () => show(home, homeBtn));
      awayBtn.addEventListener('click', () => show(away, awayBtn));
      tabs.append(homeBtn, awayBtn);
      show(home, homeBtn);
      return el('div', 'pitch-board', tabs, stage);
    }
    function statRow(s) {
      const a = el('i'), b = el('i', 'b');
      const total = s.home + s.away;
      a.style.flex = (total > 0 ? s.home : 1) + ' 1 0'; b.style.flex = (total > 0 ? s.away : 1) + ' 1 0';
      const fmt = v => (Number.isInteger(v) ? String(v) : v.toFixed(1)) + (s.unit || '');
      return el('div', 'stat-row', el('div', 'vals', el('span', null, fmt(s.home)), el('span', 'lbl', s.label), el('span', null, fmt(s.away))), el('div', 'bars', a, b));
    }

    function matchTexts(m) {
      const ymd = Time.ymdOfIso(m.kickoff), long = Time.formatLong(ymd), time = Time.formatTime(m.kickoff);
      const h = m.homeTeam.name, a = m.awayTeam.name, lg = m.league.name;
      const live = O.isLiveStatus(m.status), fin = m.status === 'finished';
      const sc = O.hasScore(m) ? m.homeScore + '-' + m.awayScore : '';
      let title, desc, body;
      if (fin) {
        title = 'نتيجة مباراة ' + h + ' ضد ' + a + (sc ? ' ' + sc : '') + ' | ' + lg;
        desc = 'انتهت مباراة ' + h + ' ضد ' + a + ' في ' + lg + (sc ? ' بنتيجة ' + sc : '') + ' بتاريخ ' + long + ' بتوقيت ' + TZ_LABEL;
        body = desc + '. تجد أعلاه الأحداث والتشكيلة والإحصاءات.';
      } else if (live) {
        title = h + (sc ? ' ' + sc + ' ' : ' ضد ') + a + ' مباشر الآن | ' + lg;
        desc = 'تابع مباراة ' + h + ' ضد ' + a + ' مباشرة الآن في ' + lg + (sc ? ' — النتيجة الحالية ' + sc : '');
        body = 'مباراة ' + h + ' ضد ' + a + ' ضمن ' + lg + ' جارية الآن (الانطلاق ' + time + ' بتوقيت ' + TZ_LABEL + ').';
      } else {
        title = h + ' ضد ' + a + (hasStream ? ' بث مباشر' : ' — موعد المباراة') + ' | ' + lg;
        desc = 'موعد مباراة ' + h + ' ضد ' + a + ' ضمن ' + lg + ' بتاريخ ' + long + ' الساعة ' + time + ' بتوقيت ' + TZ_LABEL;
        body = desc + '. تظهر مصادر المشاهدة والتشكيلة والأحداث هنا عند توفرها.';
      }
      return { title, desc, body };
    }
    function fillHero(m) {
      const ymd = Time.ymdOfIso(m.kickoff);
      const started = O.hasScore(m);
      document.body.className = document.body.className.replace(/\btone-\w+/g, '').trim();
      document.body.classList.add('tone-' + m.league.tone);
      set('#mEyebrow', m.league.name);
      set('#mTitle', 'تفاصيل مباراة ' + m.homeTeam.name + ' ضد ' + m.awayTeam.name);
      set('#mHome', m.homeTeam.name); set('#mAway', m.awayTeam.name);
      $('#mHomeLogo').replaceChildren(O.teamLogo(m.homeTeam, 'lg'));
      $('#mAwayLogo').replaceChildren(O.teamLogo(m.awayTeam, 'lg'));
      const heroBox = document.querySelector('.match-hero');
      if (heroBox) {
        const cover = m.coverUrlMobile && window.matchMedia('(max-width: 820px)').matches ? (m.coverUrlMobile || m.coverUrl) : (m.coverUrl || m.coverUrlMobile);
        heroBox.classList.toggle('has-cover', !!cover);
        heroBox.style.setProperty('--match-cover', cover ? 'url("' + cover.replace(/"/g, '') + '")' : 'none');
      }
      const scoreBox = $('#mScore'), timeEl = $('#mTime');
      scoreBox.hidden = !started; timeEl.hidden = started;
      if (started) scoreBox.replaceChildren(O.scoreNode(m, 'match-score'));
      set('#mTime', Time.formatTime(m.kickoff));
      set('#mTimeNote', 'بتوقيت ' + TZ_LABEL + ' — ' + O.dayWord(ymd));
      const pill = $('#mStatusPill');
      pill.className = 'status-pill' + (O.isLiveStatus(m.status) ? ' live' : '');
      pill.replaceChildren(...(O.isLiveStatus(m.status) ? [el('i', 'live-dot')] : []), O.STATUS_AR[m.status] + (m.status === 'live' && m.minute !== null ? ' • الدقيقة ' + m.minute : ''));
      set('#mLeague', m.league.name);
      set('#mDate', Time.formatLong(ymd) + ' — ' + Time.formatTime(m.kickoff));
      set('#mVenue', m.venue || 'غير متوفر');
      set('#mRound', m.round || 'غير متوفر');
      set('#mChannel', m.channel || 'غير متوفر');
      set('#mStatus', O.STATUS_AR[m.status]);
      set('#mCrumb', m.homeTeam.name + ' ضد ' + m.awayTeam.name);
      const t = matchTexts(m);
      set('#mDetailsText', t.body);
      O.Seo.set({ title: t.title, description: t.desc, canonical: href('match', { id: m.id }) });
      const tags = $('#mTags');
      if (!tags.childElementCount) {
        [['مباريات اليوم', href('schedule')], [m.league.name, href('schedule', { league: m.league.id })], ['مباريات الغد', href('schedule', { day: 'tomorrow' })], ['نتائج أمس', href('schedule', { day: 'yesterday', status: 'finished' })], ['الأخبار', href('news')]]
          .forEach(tg => tags.appendChild(O.link(null, tg[1], tg[0])));
      }
      const stats = $('#mStatsPanel'); if (stats) stats.hidden = false;
    }

    let playersReady = false, activeSource = null;
    function destroyPlayer(host) {
      if (w.OnsidePlayer) w.OnsidePlayer.destroy(host);
      if (w.ClapprPlayer) w.ClapprPlayer.destroy(host);
      host.replaceChildren();
      host.className = 'player-placeholder';
    }
    function playSource(source) {
      const host = $('#player');
      if (!host) return;
      destroyPlayer(host);
      if (!source) { host.textContent = 'لا يوجد رابط بث متاح'; return; }
      activeSource = source;
      if (source.type === 'clappr' && w.ClapprPlayer) w.ClapprPlayer.mount(host, source);
      else if (source.type === 'iframe') {
        host.className = 'op-root';
        const iframe = el('iframe', 'op-iframe');
        iframe.src = source.url;
        iframe.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');
        iframe.setAttribute('allowfullscreen', 'allowfullscreen');
        iframe.setAttribute('referrerpolicy', 'no-referrer');
        host.appendChild(el('div', 'op-stage', iframe));
      } else if (w.OnsidePlayer) w.OnsidePlayer.mount(host, source);
      else host.textContent = 'تعذر تحميل المشغّل';
    }
    function setPlayersLoading() {
      const host = $('#player'), serversEl = $('#mpServers'), refreshBtn = $('#mpRefresh'), note = $('#mServersNote');
      if (serversEl) { serversEl.hidden = true; serversEl.replaceChildren(); }
      if (refreshBtn) refreshBtn.hidden = true;
      if (note) note.textContent = 'جاري تحميل مصادر المشاهدة…';
      if (host) {
        destroyPlayer(host);
        host.setAttribute('aria-busy', 'true');
        host.replaceChildren(el('div', 'player-loading', el('span', 'skel skel-block', ''), el('p', null, 'جاري تحميل البث…')));
      }
    }
    function fillPlayers() {
      const host = $('#player'), serversEl = $('#mpServers'), refreshBtn = $('#mpRefresh'), note = $('#mServersNote'), viewersEl = $('#mpViewers');
      if (!host || !Data.getMatchPlayers) return;
      if (!playersReady) setPlayersLoading();
      Data.getMatchPlayers(id).then(res => {
        const list = res.data || [];
        playersReady = true;
        hasStream = list.length > 0;
        host.removeAttribute('aria-busy');
        if (!list.length) {
          if (note) note.textContent = 'لا توجد مصادر مشاهدة مضافة لهذه المباراة حالياً';
          if (serversEl) { serversEl.hidden = true; serversEl.replaceChildren(); }
          if (refreshBtn) refreshBtn.hidden = true;
          if (viewersEl) viewersEl.hidden = true;
          destroyPlayer(host);
          host.textContent = 'لا يوجد رابط بث متاح حالياً';
          return;
        }
        if (viewersEl) viewersEl.hidden = false;
        if (note) note.textContent = '';
        if (serversEl) {
          serversEl.hidden = false;
          serversEl.replaceChildren();
          list.forEach((s, i) => {
            const b = el('button', 'mp-srv' + (i === 0 ? ' active' : ''), s.name || ('سيرفر ' + (i + 1)));
            b.type = 'button';
            b.dataset.id = String(s.id);
            b.addEventListener('click', () => {
              Array.prototype.forEach.call(serversEl.children, x => x.classList.toggle('active', x === b));
              playSource(s);
            });
            serversEl.appendChild(b);
          });
        }
        if (refreshBtn) {
          refreshBtn.hidden = false;
          refreshBtn.onclick = () => { if (activeSource) playSource(activeSource); };
        }
        playSource(list[0]);
      }).catch(() => {
        if (activeSource) return;
        playersReady = true;
        host.removeAttribute('aria-busy');
        if (note) note.textContent = 'تعذر تحميل مصادر المشاهدة. أعد المحاولة.';
        destroyPlayer(host);
        host.replaceChildren(el('p', null, 'تعذر تحميل البث الآن'), el('button', 'btn btn-ghost btn-sm', 'إعادة المحاولة'));
        const retry = host.querySelector('button');
        if (retry) retry.addEventListener('click', () => { playersReady = false; fillPlayers(); });
      });
    }
    function fillRelated(m) {
      const host = $('#mRelated');
      Data.getMatchesByDate(Time.ymdOfIso(m.kickoff)).then(r => {
        const others = r.data.filter(x => x.id !== m.id).slice(0, 6);
        host.replaceChildren(...(others.length ? others.map(x => O.link(null, href('match', { id: x.id }), el('span', null, x.homeTeam.name + ' ضد ' + x.awayTeam.name), el('small', null, Time.formatTime(x.kickoff)))) : [el('span', 'empty-note', 'لا توجد مباريات أخرى في هذا اليوم.')]));
      }).catch(() => host.replaceChildren(el('span', 'empty-note', 'تعذر تحميل المباريات ذات الصلة.')));
    }
    function scheduleRefresh(m) {
      clearInterval(timer); timer = null;
      if (CFG.LIVE_REFRESH_MS > 0 && O.isLiveStatus(m.status)) {
        const jitter = Math.floor(Math.random() * 6000);
        timer = setInterval(() => { if (document.visibilityState === 'visible') load({ silent: true, force: true }); }, CFG.LIVE_REFRESH_MS + jitter);
      }
    }

    async function load(opts) {
      opts = opts || {};
      const my = ++token;
      if (!opts.silent) { content.hidden = true; state.replaceChildren(O.skeleton('block', 3)); state.setAttribute('aria-busy', 'true'); }
      try {
        const res = await Data.getMatch(id, { force: opts.force });
        if (my !== token) return;
        current = res.data;
        state.replaceChildren(); state.removeAttribute('aria-busy'); content.hidden = false;
        O.noteResult(res);
        fillHero(current);
        if (!opts.silent || !playersReady) fillPlayers();
        const sub = { force: opts.force, silent: opts.silent };
        runEvents(sub);
        if (!opts.silent) runLineups(sub);
        runStats(sub);
        if (!opts.silent) fillRelated(current);
        scheduleRefresh(current);
      } catch (err) {
        if (my !== token || isAbort(err)) return;
        if (opts.silent) { O.toast('تعذر تحديث المباراة الآن.'); return; }
        const i = O.errorInfo(err);
        state.removeAttribute('aria-busy');
        state.replaceChildren(O.stateBox('error', i.title, i.text, err.status === 404 ? null : () => load(), err.status === 404 ? O.link('btn btn-primary', href('schedule'), 'جدول المباريات') : null));
      }
    }
    const rb = $('#matchRefresh');
    if (rb) rb.addEventListener('click', async () => { rb.disabled = true; rb.classList.add('is-loading'); await load({ silent: true, force: true }); rb.disabled = false; rb.classList.remove('is-loading'); });
    load();

    // Live presence heartbeat (skipped when DISABLE_PRESENCE is enabled to save API quota)
    if (!CFG.DISABLE_PRESENCE) {
      function pingNow() {
        Data.pingPresence(id).then(r => {
          const c = $('#mpViewersCount');
          if (c && r && typeof r.viewers === 'number') c.textContent = String(r.viewers);
        }).catch(() => {});
      }
      pingNow();
      setInterval(() => { if (document.visibilityState === 'visible') pingNow(); }, 35000);
      window.addEventListener('pagehide', () => Data.leavePresence(id));
    }
  };

  function matchPicker(state) {
    state.setAttribute('aria-busy', 'true');
    state.replaceChildren(O.skeleton('row', 4));
    Data.getMatchesByDate(Time.today()).then(res => {
      O.noteResult(res);
      state.removeAttribute('aria-busy');
      if (!res.data.length) { state.replaceChildren(O.stateBox('empty', 'اختر مباراة', 'لا توجد مباريات اليوم. افتح جدول المباريات لاختيار يوم آخر.', null, O.link('btn btn-primary', href('schedule'), 'جدول المباريات'))); return; }
      state.replaceChildren(el('section', 'panel', el('h2', null, ic('cal'), 'اختر مباراة اليوم'), el('div', 'fixtures', ...res.data.slice().sort(byKickoff).map(O.fixtureRow))));
    }).catch(err => {
      const i = O.errorInfo(err);
      state.replaceChildren(O.stateBox('error', i.title, i.text, () => matchPicker(state)));
    });
  }

  O.boot();
})(window);
