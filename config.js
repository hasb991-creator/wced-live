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

    // 2) وضع العمل المجاني الكامل بدون VPS (يقرأ من ملف data/site-data.json مباشرة!)
    // يمكنك إدارة وتعديل المباريات والسيرفرات من صفحة editor.html
    USE_STATIC_JSON: true,
    STATIC_DATA_URL: 'data/site-data.json',

    // إذا اشتريت VPS لاحقاً، غيّر USE_STATIC_JSON إلى false وضع رابط الـ API هنا:
    API_BASE_URL: 'https://api.example.com/api.php',
    API_QUERY_MODE: true,

    USE_MOCK: false,
    MOCK_LATENCY_MS: 120,

    // رابط لوحة الإدارة السريعة (تظهر بالفوتر؛ اتركه فارغاً لإخفائه من الزوار وافتح editor.html مباشرة)
    ADMIN_URL: '',

    // 3) التوقيت والتحديث
    TIMEZONE: 'Asia/Baghdad',
    TIMEZONE_LABEL: 'بغداد (GMT+3)',
    REQUEST_TIMEOUT_MS: 15000,
    MAX_RETRIES: 2,
    LIVE_REFRESH_MS: 45000,
    FINISHED_BOARD_MINUTES: 15,
    FINISHED_HERO_MINUTES: 0,
    RESULTS_DAYS: 7,

    CACHE_TTL_MS: {
      bootstrap: 30000,
      leagues: 300000,
      league: 120000,
      matchesToday: 15000,
      matchesPast: 120000,
      matchesResults: 60000,
      matchesFuture: 120000,
      matchesLive: 10000,
      match: 15000,
      events: 15000,
      lineups: 120000,
      statistics: 15000,
      players: 30000,
      news: 120000,
      article: 180000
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
