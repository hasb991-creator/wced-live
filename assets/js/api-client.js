/* ==========================================================================
   api-client.js — Cross-origin public JSON API client (Static Frontend)
   ========================================================================== */
(function (w) {
  'use strict';
  var CFG = w.ONSIDE_CONFIG || {};

  function ApiError(message, info) {
    var e = new Error(message);
    e.name = 'ApiError';
    info = info || {};
    e.code = info.code || 'UNKNOWN';
    e.status = info.status || 0;
    e.retryAfterMs = info.retryAfterMs || 0;
    e.url = info.url || '';
    e.cause = info.cause;
    return e;
  }

  var inflight = new Map();

  function buildUrl(path, params) {
    if (typeof path !== 'string' || path.charAt(0) !== '/') {
      throw ApiError('مسار API غير صالح', { code: 'CONFIG' });
    }
    var base = String(CFG.API_BASE_URL || '').trim();
    var url = new URL(base, w.location.href);
    if (CFG.API_QUERY_MODE || /\.php$/i.test(url.pathname)) {
      url.searchParams.set('route', path);
    } else {
      url.pathname = url.pathname.replace(/\/+$/, '') + path;
    }
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v === undefined || v === null || v === '') return;
      url.searchParams.set(k, String(v));
    });
    return url.toString();
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function retriable(err) {
    return err.code === 'TIMEOUT' || err.code === 'NETWORK' || err.status === 429 || (err.status >= 500 && err.status < 600);
  }

  async function attempt(url, timeoutMs) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      if (ctrl) { try { ctrl.abort(); } catch (e) {} }
    }, timeoutMs);

    try {
      var res;
      try {
        var fetchOpts = {
          method: 'GET',
          headers: { Accept: 'application/json' },
          credentials: 'omit',
          mode: 'cors',
          redirect: 'follow'
        };
        if (ctrl && ctrl.signal) fetchOpts.signal = ctrl.signal;
        res = await fetch(url, fetchOpts);
      } catch (err) {
        if (timedOut) throw ApiError('انتهت مهلة الاتصال بالخادم', { code: 'TIMEOUT', url: url, cause: err });
        throw ApiError('تعذر الاتصال بالخادم', { code: 'NETWORK', url: url, cause: err });
      }
      if (!res.ok) {
        var ra = parseInt(res.headers.get('Retry-After') || '0', 10);
        throw ApiError('استجابة غير ناجحة (' + res.status + ')', {
          code: 'HTTP', status: res.status, retryAfterMs: ra > 0 ? ra * 1000 : 0, url: url
        });
      }
      var body;
      try { body = await res.json(); } catch (err) { throw ApiError('استجابة JSON غير صالحة', { code: 'PARSE', url: url, cause: err }); }
      if (!body || typeof body !== 'object' || Array.isArray(body) || !('data' in body)) {
        throw ApiError('بنية الاستجابة غير متوقعة', { code: 'PARSE', url: url });
      }
      var meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
      return { data: body.data, meta: meta, status: res.status };
    } finally {
      clearTimeout(timer);
    }
  }

  async function run(url, timeoutMs, retries) {
    var n = 0;
    for (;;) {
      try { return await attempt(url, timeoutMs); }
      catch (err) {
        if (n >= retries || !retriable(err)) throw err;
        n += 1;
        var wait = Math.min(err.retryAfterMs || (300 * Math.pow(2, n - 1)), 2500) + Math.floor(Math.random() * 150);
        await sleep(wait);
      }
    }
  }

  function request(path, opts) {
    opts = opts || {};
    var url;
    try { url = buildUrl(path, opts.params); } catch (err) { return Promise.reject(err); }
    var key = 'GET ' + url;
    var shared = inflight.get(key);
    if (!shared) {
      shared = run(url, opts.timeoutMs || CFG.REQUEST_TIMEOUT_MS || 15000, opts.retries == null ? (CFG.MAX_RETRIES || 2) : opts.retries)
        .finally(function () { inflight.delete(key); });
      inflight.set(key, shared);
    }
    var sig = opts.signal;
    if (!sig) return shared;
    if (sig.aborted) return Promise.reject(ApiError('أُلغي الطلب', { code: 'ABORTED', url: url }));
    return new Promise(function (resolve, reject) {
      var onAbort = function () { reject(ApiError('أُلغي الطلب', { code: 'ABORTED', url: url })); };
      sig.addEventListener('abort', onAbort, { once: true });
      shared.then(
        function (v) { sig.removeEventListener('abort', onAbort); resolve(v); },
        function (e) { sig.removeEventListener('abort', onAbort); reject(e); }
      );
    });
  }

  async function post(path, body, opts) {
    opts = opts || {};
    var url;
    try { url = buildUrl(path); } catch (err) { return Promise.reject(err); }
    var timeoutMs = opts.timeoutMs || CFG.REQUEST_TIMEOUT_MS || 15000;
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      if (ctrl) { try { ctrl.abort(); } catch (e) {} }
    }, timeoutMs);
    try {
      var res;
      try {
        var fetchOpts = {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          credentials: 'omit',
          mode: 'cors',
          redirect: 'follow',
          body: JSON.stringify(body || {})
        };
        if (ctrl && ctrl.signal) fetchOpts.signal = ctrl.signal;
        res = await fetch(url, fetchOpts);
      } catch (err) {
        if (timedOut) throw ApiError('انتهت مهلة الاتصال', { code: 'TIMEOUT', url: url, cause: err });
        throw ApiError('تعذر الاتصال بالخادم', { code: 'NETWORK', url: url, cause: err });
      }
      var parsed = null;
      try { parsed = await res.json(); } catch (err) {}
      if (!res.ok) {
        var errMsg = (parsed && parsed.error) ? parsed.error : ('استجابة غير ناجحة (' + res.status + ')');
        throw ApiError(errMsg, { code: 'HTTP', status: res.status, url: url });
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !('data' in parsed)) {
        throw ApiError('بنية الاستجابة غير متوقعة', { code: 'PARSE', url: url });
      }
      return { data: parsed.data, status: res.status };
    } finally {
      clearTimeout(timer);
    }
  }

  w.OnsideApi = { request: request, post: post, buildUrl: buildUrl, ApiError: ApiError, _inflight: inflight };
})(window);
