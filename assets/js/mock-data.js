/* ==========================================================================
   mock-data.js — Fallback demo data when API_BASE_URL is not connected yet
   ========================================================================== */
(function (w) {
  'use strict';
  var CFG = w.ONSIDE_CONFIG || {};
  function T() { return w.OnsideTime; }

  var LEAGUES = [
    { id: 'epl',      name: 'الدوري الإنجليزي الممتاز', nameEn: 'Premier League',    country: 'إنجلترا',  competition: 'دوري',      tone: 'purple', teamCount: 20, description: 'مباريات الدوري الإنجليزي الممتاز: جدول، نتائج وترتيب.' },
    { id: 'laliga',   name: 'الدوري الإسباني',          nameEn: 'La Liga',           country: 'إسبانيا',  competition: 'دوري',      tone: 'red',    teamCount: 20, description: 'مباريات الدوري الإسباني: جدول، نتائج وترتيب.' },
    { id: 'ucl',      name: 'دوري أبطال أوروبا',        nameEn: 'Champions League',  country: 'أوروبا',   competition: 'كأس قارية', tone: 'gold',   teamCount: 36, description: 'أبرز مباريات دوري أبطال أوروبا.' },
    { id: 'superlig', name: 'الدوري التركي الممتاز',    nameEn: 'Süper Lig',         country: 'تركيا',    competition: 'دوري',      tone: 'teal',   teamCount: 19, description: 'مباريات الدوري التركي الممتاز.' },
    { id: 'seriea',   name: 'الدوري الإيطالي',          nameEn: 'Serie A',           country: 'إيطاليا',  competition: 'دوري',      tone: 'blue',   teamCount: 20, description: 'مباريات الدوري الإيطالي.' },
    { id: 'iraq',     name: 'دوري نجوم العراق',         nameEn: 'Iraq Stars League', country: 'العراق',   competition: 'دوري',      tone: 'green',  teamCount: 20, description: 'مباريات دوري نجوم العراق.' }
  ];

  var TEAMS = {
    epl:      [['أرسنال', 'ARS', 'ملعب الإمارات'], ['مانشستر سيتي', 'MCI', 'ملعب الاتحاد'], ['ليفربول', 'LIV', 'ملعب أنفيلد'], ['تشيلسي', 'CHE', 'ستامفورد بريدج'], ['مانشستر يونايتد', 'MUN', 'أولد ترافورد'], ['توتنهام', 'TOT', 'ملعب توتنهام']],
    laliga:   [['ريال مدريد', 'RMA', 'سانتياغو برنابيو'], ['برشلونة', 'FCB', 'مونتجويك'], ['أتلتيكو مدريد', 'ATM', 'ميتروبوليتانو'], ['إشبيلية', 'SEV', 'رامون سانشيز'], ['فالنسيا', 'VAL', 'ميستايا'], ['فياريال', 'VIL', 'لا سيراميكا']],
    ucl:      [['بايرن ميونخ', 'BAY', 'أليانز أرينا'], ['باريس سان جيرمان', 'PSG', 'حديقة الأمراء'], ['إنتر ميلان', 'INT', 'جوزيبي مياتزا'], ['بوروسيا دورتموند', 'BVB', 'سيغنال إيدونا'], ['أرسنال', 'ARS', 'ملعب الإمارات'], ['ميلان', 'ACM', 'سان سيرو']],
    superlig: [['غلطة سراي', 'GAL', 'رامس بارك'], ['فنربخشة', 'FEN', 'شوكرو ساراج أوغلو'], ['بشكتاش', 'BES', 'توبراش'], ['طرابزون سبور', 'TRA', 'بابارا بارك'], ['باشاك شهير', 'BAS', 'فاتح تيريم'], ['قونيا سبور', 'KON', 'قونيا']],
    seriea:   [['نابولي', 'NAP', 'دييغو مارادونا'], ['ميلان', 'ACM', 'سان سيرو'], ['يوفنتوس', 'JUV', 'أليانز تورينو'], ['روما', 'ROM', 'الأولمبيكو'], ['إنتر ميلان', 'INT', 'مياتزا'], ['لاتسيو', 'LAZ', 'الأولمبيكو']],
    iraq:     [['الشرطة', 'SHB', 'ملعب الشعب الدولي'], ['القوة الجوية', 'QWA', 'ملعب المدينة الدولي'], ['الزوراء', 'ZWR', 'ملعب الزوراء'], ['الطلبة', 'TLB', 'ملعب المدينة'], ['زاخو', 'ZAK', 'ملعب زاخو'], ['النجف', 'NAJ', 'ملعب النجف']]
  };

  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function leagueById(id) { for (var i = 0; i < LEAGUES.length; i++) if (LEAGUES[i].id === id) return LEAGUES[i]; return null; }
  function team(leagueId, idx) {
    var t = TEAMS[leagueId][idx % TEAMS[leagueId].length];
    return { id: leagueId + '-t' + (idx + 1), name: t[0], shortName: t[1], logo: null, venue: t[2] };
  }
  function leagueSummary(l) {
    return { id: l.id, name: l.name, nameEn: l.nameEn, country: l.country, competition: l.competition, tone: l.tone, logo: null, teamCount: l.teamCount, description: l.description };
  }

  var KICKOFFS = ['17:30', '19:30', '21:00', '23:00'];
  function buildDay(ymd) {
    var today = T().today();
    var rel = ymd < today ? 'past' : (ymd > today ? 'future' : 'today');
    var h0 = hash('day:' + ymd);
    var out = [];
    for (var li = 0; li < 4; li++) {
      var league = LEAGUES[(h0 + li) % LEAGUES.length];
      for (var n = 1; n <= 2; n++) {
        var h = hash(ymd + league.id + n);
        var a = (h + n * 2) % 6;
        var b = (a + 1 + ((h >>> 3) + n) % 5) % 6;
        var k = out.length;
        var kickoff = T().baghdadToIso(ymd, KICKOFFS[k % 4]);
        var status = 'scheduled', minute = null, hs = null, as = null;
        if (rel === 'past') status = 'finished';
        else if (rel === 'today') status = k === 0 ? 'finished' : (k === 1 ? 'live' : 'scheduled');
        if (status !== 'scheduled') { hs = h % 4; as = (h >>> 2) % 3; }
        if (status === 'live') minute = 63;
        var home = team(league.id, a), away = team(league.id, b);
        out.push({
          id: ymd + '-' + league.id + '-' + n,
          leagueId: league.id,
          league: leagueSummary(league),
          kickoff: kickoff,
          status: status,
          minute: minute,
          homeTeam: { id: home.id, name: home.name, shortName: home.shortName, logo: null },
          awayTeam: { id: away.id, name: away.name, shortName: away.shortName, logo: null },
          homeScore: hs, awayScore: as,
          venue: home.venue,
          round: 'الجولة ' + (1 + (h % 30)),
          channel: 'beIN Sports HD'
        });
      }
    }
    out.sort(function (x, y) { return x.kickoff < y.kickoff ? -1 : (x.kickoff > y.kickoff ? 1 : 0); });
    return out;
  }

  var ID_RE = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+)-(\d+)$/;
  function findMatch(id) {
    var m = ID_RE.exec(String(id));
    if (!m || !T().isYmd(m[1]) || !leagueById(m[2])) return null;
    var list = buildDay(m[1]);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  var PLAYERS = ['حارس المرمى', 'مدافع أيمن', 'قلب دفاع', 'قلب دفاع', 'مدافع أيسر', 'وسط ميدان', 'وسط ميدان', 'صانع ألعاب', 'جناح أيمن', 'مهاجم صريح', 'جناح أيسر'];
  function lineupFor(matchId, side, teamObj) {
    var starters = [], subs = [];
    for (var i = 0; i < 11; i++) starters.push({ number: i === 0 ? 1 : i + 1, name: 'لاعب ' + (i + 1), position: i === 0 ? 'حارس' : PLAYERS[i] });
    for (var j = 11; j < 15; j++) subs.push({ number: j + 1, name: 'بديل ' + (j - 10), position: 'بديل' });
    return { team: teamObj, formation: side === 'h' ? '4-3-3' : '4-4-2', starters: starters, substitutes: subs };
  }
  function eventsFor(m) {
    if (m.status === 'scheduled') return [];
    var evs = [], seq = 0;
    for (var i = 0; i < m.homeScore; i++) evs.push({ id: m.id + '-e' + (seq++), minute: 12 + i * 18, type: 'goal', teamSide: 'home', player: 'مهاجم ' + m.homeTeam.name, detail: '' });
    for (var j = 0; j < m.awayScore; j++) evs.push({ id: m.id + '-e' + (seq++), minute: 20 + j * 17, type: 'goal', teamSide: 'away', player: 'مهاجم ' + m.awayTeam.name, detail: '' });
    return evs;
  }
  function statsFor(m) {
    if (m.status === 'scheduled') return [];
    return [
      { key: 'possession', label: 'الاستحواذ', home: 52, away: 48, unit: '%' },
      { key: 'shots', label: 'التسديدات', home: 12, away: 9, unit: '' },
      { key: 'shotsOnTarget', label: 'التسديدات على المرمى', home: 5, away: 4, unit: '' },
      { key: 'corners', label: 'الركنيات', home: 6, away: 3, unit: '' }
    ];
  }
  function standingsFor(leagueId) {
    var rows = [];
    for (var i = 0; i < 6; i++) {
      var t = team(leagueId, i);
      rows.push({ rank: i + 1, team: t, played: 12, won: 9 - i, drawn: 2, lost: 1 + i, goalsFor: 24 - i * 2, goalsAgainst: 8 + i * 2, points: (9 - i) * 3 + 2 });
    }
    return rows;
  }

  var NEWS = [
    ['guide-weekly-schedule', 'كيف تتابع جدول المباريات الأسبوعي بسهولة', 'دليل عملي لاستخدام صفحة جدول المباريات والفلاتر.', 'أدلة', 'teal', 0],
    ['live-player-servers', 'مشغل بث متعدد السيرفرات وجودة متكيفة', 'شرح مزايا المشغل الاحترافي واختيار السيرفر.', 'شرح', 'purple', 1],
    ['league-directory-intro', 'تعرّف على دليل الدوريات والترتيب', 'جولة سريعة في صفحة الدوريات والبحث.', 'أدلة', 'blue', 2]
  ].map(function (r) {
    return {
      slug: r[0], title: r[1], excerpt: r[2], category: r[3], tone: r[4], image: null,
      publishedAt: T().isoDaysAgo(r[5], '10:00'), author: CFG.SITE_NAME || 'فريق التحرير',
      body: [r[2], 'عند ربط الواجهة بالـ API الخاص بك على الـ VPS ستظهر هنا جميع الأخبار والمقالات التي تنشرها من لوحة التحكم.']
    };
  });

  var REV_KEY = 'onside-local-reviews-v1';
  function getReviews() {
    try {
      var d = JSON.parse(w.localStorage.getItem(REV_KEY) || '[]');
      if (!Array.isArray(d)) d = [];
    } catch (e) { d = []; }
    var cnt = d.length;
    var avg = cnt ? Math.round((d.reduce(function (s, r) { return s + (r.rating || 5); }, 0) / cnt) * 10) / 10 : 0;
    return { items: d, count: cnt, average: avg };
  }

  function route(path, params) {
    var m;
    if (path === '/public/bootstrap') {
      var day = buildDay(T().today());
      var hero = day.filter(function (x) { return x.status !== 'finished'; }).slice(0, 3);
      return { data: { serverTime: new Date().toISOString(), timezone: CFG.TIMEZONE, heroMatches: hero, heroMatchIds: hero.map(function (x) { return x.id; }), featuredLeagueIds: LEAGUES.map(function (l) { return l.id; }), liveCount: 1, features: { liveScores: true, lineups: true, statistics: true } }, meta: { mock: true } };
    }
    if (path === '/leagues') return { data: LEAGUES.map(leagueSummary), meta: { mock: true } };
    if ((m = /^\/leagues\/([A-Za-z0-9_-]+)$/.exec(path))) {
      var l = leagueById(m[1]);
      if (!l) throw w.OnsideApi.ApiError('البطولة غير موجودة', { code: 'HTTP', status: 404 });
      var s = leagueSummary(l); s.standings = standingsFor(l.id);
      return { data: s, meta: { mock: true } };
    }
    if (path === '/matches/results') {
      var res = [];
      for (var di = 1; di <= 3; di++) buildDay(T().addDays(T().today(), -di)).forEach(function (x) { if (x.status === 'finished') res.push(x); });
      return { data: res, meta: { mock: true } };
    }
    if (path === '/matches') {
      if (params && params.status === 'live') return { data: buildDay(T().today()).filter(function (x) { return x.status === 'live'; }), meta: { mock: true } };
      return { data: buildDay((params && params.date) || T().today()), meta: { mock: true } };
    }
    if ((m = /^\/matches\/([A-Za-z0-9_-]+)(?:\/(events|lineups|statistics|players))?$/.exec(path))) {
      var match = findMatch(m[1]);
      if (!match) throw w.OnsideApi.ApiError('المباراة غير موجودة', { code: 'HTTP', status: 404 });
      if (!m[2]) return { data: match, meta: { mock: true } };
      if (m[2] === 'players') {
        var demo = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
        return { data: [{ id: m[1] + '-s1', name: 'سيرفر 1 (FHD)', embed_url: demo, player_type: 'onside' }, { id: m[1] + '-s2', name: 'سيرفر 2 (Clappr)', embed_url: demo, player_type: 'clappr' }], meta: { mock: true } };
      }
      if (m[2] === 'events') return { data: eventsFor(match), meta: { mock: true } };
      if (m[2] === 'statistics') return { data: statsFor(match), meta: { mock: true } };
      return { data: { available: match.status !== 'scheduled', home: lineupFor(match.id, 'h', match.homeTeam), away: lineupFor(match.id, 'a', match.awayTeam) }, meta: { mock: true } };
    }
    if (path === '/news') return { data: NEWS.slice(0, (params && params.limit) ? +params.limit : 20), meta: { mock: true } };
    if ((m = /^\/news\/([A-Za-z0-9_-]+)$/.exec(path))) {
      var art = NEWS.find(function (n) { return n.slug === m[1]; });
      if (!art) throw w.OnsideApi.ApiError('الخبر غير موجود', { code: 'HTTP', status: 404 });
      return { data: art, meta: { mock: true } };
    }
    if (path === '/reviews') return { data: getReviews(), meta: { mock: true } };
    throw w.OnsideApi.ApiError('مسار غير معروف', { code: 'HTTP', status: 404 });
  }

  function respond(path, params) {
    return new Promise(function (resolve) {
      setTimeout(function () { resolve(route(path, params || {})); }, CFG.MOCK_LATENCY_MS || 120);
    });
  }
  function saveMockReview(payload) {
    var d = getReviews().items;
    d.unshift({ id: Date.now(), name: payload.name, rating: payload.rating, text: payload.text });
    try { w.localStorage.setItem(REV_KEY, JSON.stringify(d.slice(0, 20))); } catch (e) {}
    return Promise.resolve({ data: d[0], status: 201 });
  }

  w.OnsideMock = { respond: respond, saveReview: saveMockReview };
})(window);
