/* ==========================================================================
   config.js — الإعدادات المركزية للموقع المجاني (GitHub Pages / Cloudflare Pages)
   ========================================================================== */
(function (w) {
  'use strict';

  var cfg = {
    // 1) هوية الموقع
    SITE_NAME: 'ويكد لايف',
    SITE_ACCENT: 'بلس',
    SITE_BRAND_EN: 'WCED',
    SITE_TAGLINE: 'PREMIUM SPORTS STREAMING',
    SITE_DESCRIPTION: 'مباريات اليوم ونتائج المباريات وجدول كرة القدم بتوقيت بغداد مع بث مباشر وتفاصيل شاملة.',
    SITE_LOGO: 'assets/logo.jpg',
    TELEGRAM_URL: 'https://t.me/WCEDLIVE',

    // 2) الربط مع سيرفر Cloudflare Worker المجاني (يسحب المباريات من messisporat تلقائياً + حفظ مباشر للسيرفرات)
    USE_STATIC_JSON: false,
    STATIC_DATA_URL: 'data/site-data.json',

    API_BASE_URL: 'https://wced-api.ii9555315.workers.dev',
    API_QUERY_MODE: false,

    USE_MOCK: false,
    MOCK_LATENCY_MS: 120,

    // رابط لوحة الإدارة السريعة (تظهر بالفوتر؛ اتركه فارغاً لإخفائه من الزوار وافتح editor.html مباشرة)
    ADMIN_URL: '',

    // 3) التوقيت والتحديث والكاش (مضغوط لتوفير استهلاك الطلبات وتحمل زيارات عالية)
    TIMEZONE: 'Asia/Baghdad',
    TIMEZONE_LABEL: 'بغداد (GMT+3)',
    REQUEST_TIMEOUT_MS: 15000,
    MAX_RETRIES: 2,
    LIVE_REFRESH_MS: 180000,
    DISABLE_PRESENCE: true,
    FINISHED_BOARD_MINUTES: 15,
    FINISHED_HERO_MINUTES: 0,
    RESULTS_DAYS: 7,

    CACHE_TTL_MS: {
      bootstrap: 60000,
      leagues: 600000,
      league: 300000,
      matchesToday: 60000,
      matchesPast: 300000,
      matchesResults: 180000,
      matchesFuture: 300000,
      matchesLive: 45000,
      match: 60000,
      events: 60000,
      lineups: 300000,
      statistics: 60000,
      players: 90000,
      news: 300000,
      article: 300000
    },

    ROUTES: {
      home: 'index.html',
      leagues: 'leagues.html',
      schedule: 'schedule.html',
      news: 'news.html',
      match: 'match.html'
    },

    SEO: {
      BRAND: 'ويكد لايف',
      HOME_TITLE: 'ويكد لايف | مباريات اليوم ونتائج مباشرة • جدول المباريات بتوقيت بغداد',
      HOME_DESCRIPTION: 'تابع مباريات اليوم ونتائجها وجدول المباريات بتوقيت بغداد، مع صفحة مستقلة لكل مباراة ومشغل بث مباشر متعدد السيرفرات.',
      KEYWORDS: [
        'ويكد لايف', 'Wced Live', 'مباريات اليوم', 'جدول مباريات اليوم', 'نتائج المباريات',
        'مباريات الغد', 'بث مباشر مباريات اليوم', 'مشاهدة المباريات', 'كرة القدم'
      ]
    }
  };

  w.ONSIDE_CONFIG = cfg;
})(window);
