/* ==========================================================================
   data-service.js — Data service supporting VPS API + automatic Mock fallback
   ========================================================================== */
(function (w) {
  'use strict';
  var CFG = w.ONSIDE_CONFIG || {};
  var Api = w.OnsideApi;
  var TZ = CFG.TIMEZONE || 'Asia/Baghdad';

  var Time = (function () {
    var dtfYmd = null, dtfTime = null, dtfParts = null, dtfLong = null, dtfShort = null;
    try { dtfYmd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }); } catch (e) {}
    try { dtfTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); } catch (e) {}
    try { dtfParts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }); } catch (e) {}
    try { dtfLong = new Intl.DateTimeFormat('ar-u-nu-latn', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) {}
    try { dtfShort = new Intl.DateTimeFormat('ar-u-nu-latn', { timeZone: TZ, day: 'numeric', month: 'long' }); } catch (e) {}

    var RE = /^(\d{4})-(\d{2})-(\d{2})$/;
    var pad2 = function (n) { return n < 10 ? '0' + n : String(n); };
    function baghdadShifted(date) { return new Date(date.getTime() + 3 * 3600000); }
    function isYmd(s) {
      var m = RE.exec(String(s));
      if (!m) return false;
      var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
      return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
    }
    function ymdOf(date) {
      if (dtfYmd) { try { var s = dtfYmd.format(date); if (RE.test(s)) return s; } catch (e) {} }
      var b = baghdadShifted(date);
      return b.getUTCFullYear() + '-' + pad2(b.getUTCMonth() + 1) + '-' + pad2(b.getUTCDate());
    }
    function today() { return ymdOf(new Date()); }
    function addDays(ymd, n) { var m = RE.exec(ymd); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)).toISOString().slice(0, 10); }
    function offsetMinutes(utcMs) {
      if (dtfParts && typeof dtfParts.formatToParts === 'function') {
        try {
          var p = {};
          dtfParts.formatToParts(new Date(utcMs)).forEach(function (x) { p[x.type] = x.value; });
          var asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
          return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
        } catch (e) {}
      }
      return 180;
    }
    function baghdadToIso(ymd, hhmm) {
      var m = RE.exec(ymd), t = /^(\d{2}):(\d{2})$/.exec(hhmm);
      var guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
      return new Date(guess - offsetMinutes(guess) * 60000).toISOString();
    }
    function isoDaysAgo(n, hhmm) { return baghdadToIso(addDays(today(), -n), hhmm || '12:00'); }
    function formatTime(iso) {
      var d = new Date(iso);
      if (isNaN(d)) return '--:--';
      if (dtfTime) { try { return dtfTime.format(d); } catch (e) {} }
      var b = baghdadShifted(d);
      return pad2(b.getUTCHours()) + ':' + pad2(b.getUTCMinutes());
    }
    function ymdOfIso(iso) { var d = new Date(iso); return isNaN(d) ? '' : ymdOf(d); }
    function formatLong(ymd) {
      var m = RE.exec(ymd);
      if (!m) return '';
      var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
      if (dtfLong) { try { return dtfLong.format(dt); } catch (e) {} }
      return ymd;
    }
    function formatShortIso(iso) {
      var d = new Date(iso);
      if (isNaN(d)) return '';
      if (dtfShort) { try { return dtfShort.format(d); } catch (e) {} }
      return ymdOf(d);
    }
    function formatDateTime(iso) { return formatShortIso(iso) + ' • ' + formatTime(iso); }
    return { TZ: TZ, isYmd: isYmd, today: today, addDays: addDays, baghdadToIso: baghdadToIso, isoDaysAgo: isoDaysAgo, formatTime: formatTime, formatLong: formatLong, formatShortIso: formatShortIso, formatDateTime: formatDateTime, ymdOfIso: ymdOfIso };
  })();
  w.OnsideTime = Time;

  var ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  var STATUSES = { scheduled: 1, live: 1, halftime: 1, finished: 1, postponed: 1, cancelled: 1, suspended: 1, unknown: 1 };
  var TONES = ['purple', 'red', 'teal', 'blue', 'gold', 'green'];
  var EVENT_TYPES = { goal: 1, yellow: 1, red: 1, sub: 1, var: 1 };
  var PLAYER_TYPES = { iframe: 1, hls: 1, mp4: 1, clappr: 1, onside: 1 };

  function bad(msg) { return Api.ApiError(msg, { code: 'VALIDATION' }); }
  function str(v, max) {
    if (typeof v !== 'string' && typeof v !== 'number') return '';
    return String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '').trim().slice(0, max || 200);
  }
  function id(v) { v = str(v, 64); return ID_RE.test(v) ? v : ''; }
  function slugId(v) {
    v = str(v, 80);
    if (!v || v.indexOf('/') !== -1 || v.indexOf('\\') !== -1 || v.indexOf('..') !== -1) return '';
    return ID_RE.test(v) ? v : v.slice(0, 64);
  }
  function safeAssetOrHttpsUrl(v) {
    v = str(v, 500);
    if (!v) return null;
    if (/^(assets|uploads)\/[A-Za-z0-9_.\-\/]+$/.test(v) && v.indexOf('..') === -1) return v;
    try {
      var u = new URL(v, w.location.href);
      if ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) return u.toString();
      return null;
    } catch (e) { return null; }
  }
  function mediaUrl(v) {
    v = str(v, 2000);
    if (!v) return '';
    try {
      var u = new URL(v, w.location.href);
      if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return '';
      return u.toString();
    } catch (e) { return ''; }
  }
  function intOrNull(v, max) { return typeof v === 'number' && isFinite(v) && v >= 0 && v <= (max || 99) && Math.floor(v) === v ? v : null; }
  function isoOrEmpty(v) { v = str(v, 40); var d = new Date(v); return v && !isNaN(d) ? d.toISOString() : ''; }
  function tone(v, seed) {
    v = str(v, 12);
    if (TONES.indexOf(v) !== -1) return v;
    var h = 0, s = String(seed || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return TONES[h % TONES.length];
  }
  function arr(v) { if (!Array.isArray(v)) throw bad('يُنتظر مصفوفة'); return v; }
  function unwrapData(raw) { return (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.data !== undefined) ? raw.data : raw; }
  function pick(o) {
    if (!o || typeof o !== 'object') return undefined;
    for (var i = 1; i < arguments.length; i++) { var k = arguments[i]; if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k]; }
    return undefined;
  }

  function playerOpt(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var type = str(pick(raw, 'player_type', 'playerType', 'type'), 12);
    if (!PLAYER_TYPES[type]) return null;
    var url = mediaUrl(pick(raw, 'embed_url', 'embedUrl', 'url', 'src'));
    if (!url) return null;
    var backupUrl = mediaUrl(pick(raw, 'backup_url', 'backupUrl'));
    var pid = id(raw.id);
    return { id: pid || ('pl_' + Math.random().toString(36).slice(2, 8)), name: str(pick(raw, 'name', 'label'), 80) || 'سيرفر', type: type, url: url, backupUrl: backupUrl };
  }
  function leagueRef(l) {
    if (!l || typeof l !== 'object') return null;
    var lid = id(l.id); if (!lid) return null;
    return { id: lid, name: str(l.name, 120) || 'بطولة', nameEn: str(l.nameEn, 120), country: str(l.country, 80), competition: str(l.competition, 60), tone: tone(l.tone, lid), logo: safeAssetOrHttpsUrl(l.logo), teamCount: intOrNull(l.teamCount, 500), description: str(l.description, 400) };
  }
  function teamRef(t) {
    if (!t || typeof t !== 'object') return null;
    var tid = id(t.id); if (!tid) return null;
    return { id: tid, name: str(t.name, 80) || 'فريق', shortName: str(t.shortName, 8), logo: safeAssetOrHttpsUrl(t.logo) };
  }
  function standingRow(r) {
    var t = teamRef(r && r.team); if (!t) return null;
    return { rank: intOrNull(r.rank, 500) || 0, team: t, played: intOrNull(r.played, 500) || 0, won: intOrNull(r.won, 500) || 0, drawn: intOrNull(r.drawn, 500) || 0, lost: intOrNull(r.lost, 500) || 0, goalsFor: intOrNull(r.goalsFor, 999) || 0, goalsAgainst: intOrNull(r.goalsAgainst, 999) || 0, points: intOrNull(r.points, 999) || 0 };
  }
  function league(raw) {
    raw = unwrapData(raw);
    var l = leagueRef(raw);
    if (!l) throw bad('بيانات بطولة غير صالحة');
    if (Array.isArray(raw.standings)) l.standings = raw.standings.map(standingRow).filter(Boolean);
    return l;
  }
  function match(raw) {
    raw = unwrapData(raw);
    if (!raw || typeof raw !== 'object') throw bad('بيانات مباراة غير صالحة');
    var mid = id(raw.id), home = teamRef(raw.homeTeam), away = teamRef(raw.awayTeam), kick = isoOrEmpty(raw.kickoff);
    var lg = leagueRef(raw.league) || (id(raw.leagueId) ? { id: id(raw.leagueId), name: 'بطولة', country: '', tone: tone('', raw.leagueId), logo: null } : null);
    if (!mid || !home || !away || !kick || !lg) throw bad('مباراة ناقصة الحقول');
    var status = STATUSES[raw.status] ? raw.status : 'unknown';
    var started = status === 'live' || status === 'halftime' || status === 'finished' || status === 'suspended';
    var minute = status === 'live' ? intOrNull(raw.minute, 130) : null;
    return {
      id: mid, leagueId: lg.id, league: lg, kickoff: kick, status: status, minute: minute,
      homeTeam: home, awayTeam: away,
      homeScore: started ? intOrNull(raw.homeScore) : null,
      awayScore: started ? intOrNull(raw.awayScore) : null,
      venue: str(raw.venue, 100), round: str(raw.round, 60), channel: str(raw.channel, 80),
      finishedAt: status === 'finished' ? (isoOrEmpty(raw.finishedAt) || null) : null,
      coverUrl: safeAssetOrHttpsUrl(raw.coverUrl), coverUrlMobile: safeAssetOrHttpsUrl(raw.coverUrlMobile)
    };
  }
  function matchList(list) { var out = []; arr(list).forEach(function (m) { try { out.push(match(m)); } catch (e) {} }); return out; }
  function eventItem(e) {
    if (!e || typeof e !== 'object') return null;
    var min = intOrNull(e.minute, 150); if (min === null) return null;
    return { id: str(e.id, 64), minute: min, type: EVENT_TYPES[e.type] ? e.type : 'other', teamSide: e.teamSide === 'away' ? 'away' : 'home', player: str(e.player, 80), detail: str(e.detail, 120) };
  }
  function playerItem(p) {
    if (!p || typeof p !== 'object') return null;
    var n = str(p.name, 80); if (!n) return null;
    return { number: intOrNull(p.number, 99), name: n, position: str(p.position, 20) };
  }
  function lineupSide(s) {
    if (!s || typeof s !== 'object') return null;
    return { team: teamRef(s.team), formation: str(s.formation, 12), starters: (Array.isArray(s.starters) ? s.starters : []).map(playerItem).filter(Boolean), substitutes: (Array.isArray(s.substitutes) ? s.substitutes : []).map(playerItem).filter(Boolean) };
  }
  function lineups(raw) {
    raw = unwrapData(raw);
    if (!raw || typeof raw !== 'object') throw bad('تشكيلة غير صالحة');
    return { available: raw.available !== false && !!raw.home && !!raw.away, home: lineupSide(raw.home), away: lineupSide(raw.away) };
  }
  function stats(list) {
    return arr(list).map(function (s) {
      if (!s || typeof s !== 'object') return null;
      var h = typeof s.home === 'number' && isFinite(s.home) ? s.home : null;
      var a = typeof s.away === 'number' && isFinite(s.away) ? s.away : null;
      var label = str(s.label, 60); if (!label || h === null || a === null) return null;
      return { key: str(s.key, 40), label: label, home: h, away: a, unit: s.unit === '%' ? '%' : '' };
    }).filter(Boolean);
  }
  function newsItem(raw) {
    raw = unwrapData(raw);
    if (!raw || typeof raw !== 'object') throw bad('خبر غير صالح');
    var slug = slugId(raw.slug) || id(raw.id), title = str(raw.title, 200), pub = isoOrEmpty(raw.publishedAt);
    if (!slug || !title) throw bad('خبر ناقص الحقول');
    var n = { slug: slug, title: title, excerpt: str(raw.excerpt, 400), category: str(raw.category, 40), tone: tone(raw.tone, slug), image: safeAssetOrHttpsUrl(raw.image), publishedAt: pub, author: str(raw.author, 80) };
    if (Array.isArray(raw.body)) n.body = raw.body.map(function (p) { return str(p, 4000); }).filter(Boolean).slice(0, 80);
    return n;
  }
  function newsList(list) { var out = []; arr(list).forEach(function (n) { try { out.push(newsItem(n)); } catch (e) {} }); return out; }
  function applyRemoteSite(s) {
    if (!s || typeof s !== 'object') return;
    if (s.site_name) CFG.SITE_NAME = s.site_name;
    if (s.site_accent !== undefined) CFG.SITE_ACCENT = s.site_accent;
    if (s.site_brand_en) CFG.SITE_BRAND_EN = s.site_brand_en;
    if (s.site_logo) CFG.SITE_LOGO = s.site_logo;
    if (s.telegram_url) CFG.TELEGRAM_URL = s.telegram_url;
    if (s.notice_text !== undefined) CFG.NOTICE_TEXT = s.notice_text;
    try {
      var bNames = document.querySelectorAll('.brand-text strong');
      bNames.forEach(function (el) {
        if (s.site_name) {
          el.textContent = s.site_name + ' ';
          if (CFG.SITE_ACCENT) { var em = document.createElement('em'); em.textContent = CFG.SITE_ACCENT; el.appendChild(em); }
        }
      });
      if (s.site_logo) document.querySelectorAll('.brand-logo').forEach(function (im) { im.src = s.site_logo; });
      if (s.telegram_url) document.querySelectorAll('a.pill.tg, #tgJoin').forEach(function (a) { a.href = s.telegram_url; });
      if (s.notice_text) {
        var box = document.querySelector('[data-notice]');
        if (box) { box.textContent = s.notice_text; box.style.display = 'block'; }
      }
    } catch (e) {}
  }

  function bootstrap(raw) {
    raw = unwrapData(raw);
    raw = raw && typeof raw === 'object' ? raw : {};
    if (raw.site) applyRemoteSite(raw.site);
    var f = raw.features && typeof raw.features === 'object' ? raw.features : {};
    var hm = Array.isArray(raw.heroMatches) ? matchList(raw.heroMatches).slice(0, 20) : null;
    return {
      heroMatchIds: (Array.isArray(raw.heroMatchIds) ? raw.heroMatchIds : []).map(id).filter(Boolean).slice(0, 20),
      heroMatches: hm,
      featuredLeagueIds: (Array.isArray(raw.featuredLeagueIds) ? raw.featuredLeagueIds : []).map(id).filter(Boolean).slice(0, 12),
      liveCount: intOrNull(raw.liveCount, 999) || 0,
      features: { liveScores: f.liveScores === true, lineups: f.lineups !== false, statistics: f.statistics !== false }
    };
  }

  var IS_STATIC = !!CFG.USE_STATIC_JSON;
  function mockReason() {
    if (IS_STATIC) return '';
    if (CFG.USE_MOCK) return 'config';
    var h = '';
    try { h = new URL(CFG.API_BASE_URL, w.location.href).hostname.toLowerCase(); } catch (e) { return 'invalid-base-url'; }
    if (!h || h === 'example.com' || /\.example\.com$/.test(h)) return 'placeholder-host';
    return '';
  }
  var MOCK_REASON = mockReason();
  var IS_MOCK = !!MOCK_REASON;

  var mem = new Map();
  var inflight = new Map();

  var staticDbPromise = null;
  function loadStaticDb(force) {
    if (staticDbPromise && !force) return staticDbPromise;
    var url = CFG.STATIC_DATA_URL || 'data/site-data.json';
    var sep = url.indexOf('?') === -1 ? '?' : '&';
    staticDbPromise = w.fetch(url + sep + '_v=' + Math.floor(Date.now() / 15000), { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw Api.ApiError('تعذر تحميل ملف البيانات', { code: 'HTTP', status: r.status });
        return r.json();
      })
      .then(function (db) {
        if (db && db.site && typeof db.site === 'object') {
          if (db.site.site_name) CFG.SITE_NAME = db.site.site_name;
          if (db.site.site_accent !== undefined) CFG.SITE_ACCENT = db.site.site_accent;
          if (db.site.site_brand_en) CFG.SITE_BRAND_EN = db.site.site_brand_en;
          if (db.site.site_tagline) CFG.SITE_TAGLINE = db.site.site_tagline;
          if (db.site.site_description) CFG.SITE_DESCRIPTION = db.site.site_description;
          if (db.site.site_logo) CFG.SITE_LOGO = db.site.site_logo;
          if (db.site.telegram_url) CFG.TELEGRAM_URL = db.site.telegram_url;
        }
        return db || {};
      })
      .catch(function (err) {
        staticDbPromise = null;
        throw err;
      });
    return staticDbPromise;
  }

  function resolveStaticRoute(path, params, force) {
    return loadStaticDb(force).then(function (db) {
      var leagues = Array.isArray(db.leagues) ? db.leagues : [];
      var leagueMap = {};
      leagues.forEach(function (l) { if (l && l.id) leagueMap[l.id] = l; });
      var rawMatches = Array.isArray(db.matches) ? db.matches : [];
      var matches = rawMatches.map(function (m) {
        var copy = Object.assign({}, m);
        if (!copy.league && copy.leagueId && leagueMap[copy.leagueId]) copy.league = leagueMap[copy.leagueId];
        return copy;
      });
      var news = Array.isArray(db.news) ? db.news : [];
      var rx;

      if (path === '/public/bootstrap') {
        var hero = matches.filter(function (m) { return m.featured && m.status !== 'finished'; });
        if (!hero.length) hero = matches.filter(function (m) { return m.status !== 'finished'; }).slice(0, 3);
        var liveCnt = matches.filter(function (m) { return m.status === 'live' || m.status === 'halftime'; }).length;
        return { data: { heroMatches: hero, heroMatchIds: hero.map(function (x) { return x.id; }), featuredLeagueIds: leagues.map(function (l) { return l.id; }), liveCount: liveCnt, features: { liveScores: true, lineups: true, statistics: true } }, meta: { static: true } };
      }
      if (path === '/leagues') return { data: leagues, meta: { static: true } };
      if ((rx = /^\/leagues\/([A-Za-z0-9_-]+)$/.exec(path))) {
        var lg = leagueMap[rx[1]];
        if (!lg) throw Api.ApiError('البطولة غير موجودة', { code: 'HTTP', status: 404 });
        return { data: lg, meta: { static: true } };
      }
      if (path === '/matches/results') {
        var days = Math.max(1, Math.min(30, +(params && params.days) || 7));
        var cutoff = Time.addDays(Time.today(), -days);
        var res = matches.filter(function (m) {
          return m.status === 'finished' && Time.ymdOfIso(m.kickoff) >= cutoff;
        }).sort(function (a, b) { return a.kickoff < b.kickoff ? 1 : (a.kickoff > b.kickoff ? -1 : 0); });
        return { data: res, meta: { static: true } };
      }
      if (path === '/matches') {
        if (params && params.status === 'live') {
          return { data: matches.filter(function (m) { return m.status === 'live' || m.status === 'halftime'; }), meta: { static: true } };
        }
        var d = (params && params.date) || Time.today();
        return { data: matches.filter(function (m) { return Time.ymdOfIso(m.kickoff) === d; }).sort(function (a, b) { return a.kickoff < b.kickoff ? -1 : (a.kickoff > b.kickoff ? 1 : 0); }), meta: { static: true, date: d } };
      }
      if ((rx = /^\/matches\/([A-Za-z0-9_-]+)(?:\/(events|lineups|statistics|players))?$/.exec(path))) {
        var mt = matches.find(function (m) { return m.id === rx[1]; });
        if (!mt) throw Api.ApiError('المباراة غير موجودة', { code: 'HTTP', status: 404 });
        if (!rx[2]) return { data: mt, meta: { static: true } };
        if (rx[2] === 'players') return { data: Array.isArray(mt.players) ? mt.players : [], meta: { static: true } };
        if (rx[2] === 'events') return { data: Array.isArray(mt.events) ? mt.events : [], meta: { static: true } };
        if (rx[2] === 'statistics') return { data: Array.isArray(mt.statistics) ? mt.statistics : [], meta: { static: true } };
        var lu = mt.lineups && typeof mt.lineups === 'object' ? mt.lineups : { available: false, home: null, away: null };
        if (lu.home && !lu.home.team) lu.home = Object.assign({ team: mt.homeTeam }, lu.home);
        if (lu.away && !lu.away.team) lu.away = Object.assign({ team: mt.awayTeam }, lu.away);
        return { data: lu, meta: { static: true } };
      }
      if (path === '/news') {
        var nList = news.slice();
        if (params && params.category) nList = nList.filter(function (n) { return n.category === params.category; });
        if (params && params.limit > 0) nList = nList.slice(0, +params.limit);
        return { data: nList, meta: { static: true } };
      }
      if ((rx = /^\/news\/([A-Za-z0-9_-]+)$/.exec(path))) {
        var art = news.find(function (n) { return n.slug === rx[1]; });
        if (!art) throw Api.ApiError('الخبر غير موجود', { code: 'HTTP', status: 404 });
        return { data: art, meta: { static: true } };
      }
      if (path === '/reviews') {
        var rList = [];
        try { rList = JSON.parse(w.localStorage.getItem('onside-local-reviews-v1') || '[]'); if (!Array.isArray(rList)) rList = []; } catch (e) { rList = []; }
        var cnt = rList.length;
        var avg = cnt ? Math.round((rList.reduce(function (s, r) { return s + (r.rating || 5); }, 0) / cnt) * 10) / 10 : 0;
        return { data: { items: rList, count: cnt, average: avg }, meta: { static: true } };
      }
      throw Api.ApiError('مسار غير معروف', { code: 'HTTP', status: 404 });
    });
  }

  function fetchSource(spec) {
    if (IS_STATIC) return resolveStaticRoute(spec.path, spec.params, spec.force);
    if (IS_MOCK && w.OnsideMock) return w.OnsideMock.respond(spec.path, spec.params);
    return Api.request(spec.path, { params: spec.params });
  }

  function load(spec) {
    var key = spec.key;
    var cached = IS_MOCK ? null : mem.get(key);
    var now = Date.now();
    if (cached && !spec.force && now - cached.t < spec.ttl) {
      return Promise.resolve({ data: cached.data, meta: cached.meta || {}, mock: false, stale: false, fetchedAt: cached.t });
    }
    var shared = inflight.get(key);
    if (!shared) {
      shared = Promise.resolve(fetchSource(spec)).then(function (res) {
        var data = spec.normalize(res.data);
        var meta = res.meta || {};
        var entry = { t: Date.now(), data: data, meta: meta };
        if (!IS_MOCK) mem.set(key, entry);
        return { data: data, meta: meta, mock: IS_MOCK || meta.mock === true, stale: false, fetchedAt: entry.t };
      }).finally(function () { inflight.delete(key); });
      inflight.set(key, shared);
    }
    var p = shared.catch(function (err) {
      if (!IS_MOCK && cached && err.code !== 'ABORTED' && err.status !== 404 && err.code !== 'VALIDATION') {
        return { data: cached.data, meta: cached.meta || {}, mock: false, stale: true, fetchedAt: cached.t, error: err };
      }
      throw err;
    });
    if (!spec.signal) return p;
    var sig = spec.signal;
    if (sig.aborted) return Promise.reject(Api.ApiError('أُلغي الطلب', { code: 'ABORTED' }));
    return new Promise(function (resolve, reject) {
      sig.addEventListener('abort', function () { reject(Api.ApiError('أُلغي الطلب', { code: 'ABORTED' })); }, { once: true });
      p.then(resolve, reject);
    });
  }

  function needId(v, what) { var x = id(v); if (!x) throw bad('معرّف ' + what + ' غير صالح'); return x; }
  function reject(e) { return Promise.reject(e); }

  function viewerId() {
    var vid = '';
    try {
      vid = w.sessionStorage.getItem('onside-viewer-id') || '';
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(vid)) {
        var buf = new Uint8Array(12);
        if (w.crypto && w.crypto.getRandomValues) w.crypto.getRandomValues(buf);
        else for (var i = 0; i < 12; i++) buf[i] = (Math.random() * 256) | 0;
        vid = 'v_' + Array.prototype.map.call(buf, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        w.sessionStorage.setItem('onside-viewer-id', vid);
      }
    } catch (e) { vid = 'v_' + String(Date.now()); }
    return vid;
  }

  var TTL = CFG.CACHE_TTL_MS || {};
  var Data = {
    mode: { mock: IS_MOCK, reason: MOCK_REASON, timezone: TZ },
    getBootstrap: function (o) { o = o || {}; return load({ key: 'bootstrap', path: '/public/bootstrap', ttl: TTL.bootstrap || 30000, normalize: bootstrap, signal: o.signal, force: o.force }); },
    getLeagues: function (o) { o = o || {}; return load({ key: 'leagues', path: '/leagues', ttl: TTL.leagues || 300000, normalize: function (d) { return arr(d).map(function (x) { try { return league(x); } catch (e) { return null; } }).filter(Boolean); }, signal: o.signal, force: o.force }); },
    getLeague: function (lid, o) { o = o || {}; try { lid = needId(lid, 'البطولة'); } catch (e) { return reject(e); } return load({ key: 'league:' + lid, path: '/leagues/' + lid, ttl: TTL.league || 120000, normalize: league, signal: o.signal, force: o.force }); },
    getMatchesByDate: function (ymd, o) {
      o = o || {};
      if (!Time.isYmd(ymd)) return reject(bad('تاريخ غير صالح'));
      var t = Time.today();
      var ttl = ymd === t ? (TTL.matchesToday || 15000) : (ymd < t ? (TTL.matchesPast || 120000) : (TTL.matchesFuture || 120000));
      return load({ key: 'matches:date:' + ymd, path: '/matches', params: { date: ymd }, ttl: ttl, normalize: matchList, signal: o.signal, force: o.force });
    },
    getRecentResults: function (o) {
      o = o || {};
      var days = Math.max(1, Math.min(30, o.days || CFG.RESULTS_DAYS || 7));
      return load({ key: 'matches:results:' + days, path: '/matches/results', params: { days: days, limit: 80 }, ttl: TTL.matchesResults || 60000, normalize: matchList, signal: o.signal, force: o.force });
    },
    getLiveMatches: function (o) { o = o || {}; return load({ key: 'matches:live', path: '/matches', params: { status: 'live' }, ttl: TTL.matchesLive || 10000, normalize: matchList, signal: o.signal, force: o.force }); },
    getMatch: function (mid, o) {
      o = o || {};
      try { mid = needId(mid, 'المباراة'); } catch (e) { return reject(e); }
      return load({
        key: 'match:' + mid, path: '/matches/' + mid, ttl: TTL.match || 15000,
        normalize: function (d) {
          if (d && Array.isArray(d.players) && !IS_MOCK) {
            var pls = d.players.map(function (x) { try { return playerOpt(x); } catch (e) { return null; } }).filter(Boolean);
            mem.set('players:' + mid, { t: Date.now(), data: pls, meta: {} });
          }
          return match(d);
        },
        signal: o.signal, force: o.force
      });
    },
    getMatchEvents: function (mid, o) { o = o || {}; try { mid = needId(mid, 'المباراة'); } catch (e) { return reject(e); } return load({ key: 'events:' + mid, path: '/matches/' + mid + '/events', ttl: TTL.events || 15000, normalize: function (d) { return arr(d).map(eventItem).filter(Boolean); }, signal: o.signal, force: o.force }); },
    getMatchLineups: function (mid, o) { o = o || {}; try { mid = needId(mid, 'المباراة'); } catch (e) { return reject(e); } return load({ key: 'lineups:' + mid, path: '/matches/' + mid + '/lineups', ttl: TTL.lineups || 120000, normalize: lineups, signal: o.signal, force: o.force }); },
    getMatchStatistics: function (mid, o) { o = o || {}; try { mid = needId(mid, 'المباراة'); } catch (e) { return reject(e); } return load({ key: 'stats:' + mid, path: '/matches/' + mid + '/statistics', ttl: TTL.statistics || 15000, normalize: stats, signal: o.signal, force: o.force }); },
    getMatchPlayers: function (mid, o) {
      o = o || {};
      try { mid = needId(mid, 'المباراة'); } catch (e) { return reject(e); }
      return load({ key: 'players:' + mid, path: '/matches/' + mid + '/players', ttl: TTL.players || 30000, normalize: function (d) { return arr(d).map(function (x) { try { return playerOpt(x); } catch (e) { return null; } }).filter(Boolean); }, signal: o.signal, force: o.force });
    },
    pingPresence: function (mid) {
      try { mid = needId(mid, 'المباراة'); } catch (e) { return reject(e); }
      if (IS_MOCK || IS_STATIC || CFG.DISABLE_PRESENCE) return Promise.resolve({ viewers: 1 });
      return Api.post('/matches/' + encodeURIComponent(mid) + '/presence', { viewer_id: viewerId() }, { timeoutMs: 5000 }).then(function (r) {
        var n = r && r.data && r.data.viewers;
        return { viewers: (typeof n === 'number' && isFinite(n) && n >= 0) ? Math.floor(n) : 1 };
      });
    },
    leavePresence: function (mid) {
      try { mid = needId(mid, 'المباراة'); } catch (e) { return; }
      if (IS_MOCK || IS_STATIC || CFG.DISABLE_PRESENCE) return;
      var url = Api.buildUrl('/matches/' + encodeURIComponent(mid) + '/presence/leave');
      var body = JSON.stringify({ viewer_id: viewerId() });
      try {
        if (w.navigator && typeof w.navigator.sendBeacon === 'function') { w.navigator.sendBeacon(url, new Blob([body], { type: 'application/json' })); return; }
        w.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true, mode: 'cors', credentials: 'omit' });
      } catch (e) {}
    },
    getNews: function (o) {
      o = o || {};
      var limit = o.limit > 0 ? Math.min(+o.limit, 50) : 0;
      var params = {};
      if (limit) params.limit = limit;
      if (o.category) params.category = str(o.category, 40);
      return load({ key: 'news:' + (limit || 'all') + ':' + (params.category || ''), path: '/news', params: params, ttl: TTL.news || 120000, normalize: newsList, signal: o.signal, force: o.force });
    },
    getArticle: function (slug, o) {
      o = o || {};
      slug = slugId(slug);
      if (!slug) return reject(bad('معرّف الخبر غير صالح'));
      return load({ key: 'article:' + slug, path: '/news/' + encodeURIComponent(slug), ttl: TTL.article || 180000, normalize: newsItem, signal: o.signal, force: o.force });
    },
    getReviews: function (o) {
      o = o || {};
      return load({ key: 'reviews', path: '/reviews', ttl: 5000, normalize: function (d) { return d && typeof d === 'object' ? d : { items: [], count: 0, average: 0 }; }, force: o.force });
    },
    postReview: function (payload) {
      if ((IS_MOCK || IS_STATIC) && w.OnsideMock) return w.OnsideMock.saveReview(payload);
      return Api.post('/reviews', payload, { timeoutMs: 8000 }).then(function (r) { mem.delete('reviews'); return r; });
    },
    isValidId: function (v) { return !!id(v); },
    clearCache: function () { mem.clear(); }
  };

  w.OnsideData = Data;
})(window);
