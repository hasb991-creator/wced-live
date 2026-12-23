/* ==========================================================================
   clappr-player.js — Clappr 0.3 HLS/MP4 player wrapper
   ========================================================================== */
(function (w) {
  'use strict';

  var CLAPPR_SRC = 'https://cdn.jsdelivr.net/npm/clappr@0.3.13/dist/clappr.min.js';
  var libP = null;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('clappr')); };
      document.head.appendChild(s);
    });
  }

  function loadClappr() {
    if (w.Clappr && w.Clappr.Player) return Promise.resolve(w.Clappr);
    if (libP) return libP;
    libP = loadScript(CLAPPR_SRC).then(function () {
      if (!w.Clappr || !w.Clappr.Player) throw new Error('clappr');
      return w.Clappr;
    }).catch(function (err) {
      libP = null;
      throw err;
    });
    return libP;
  }

  function mimeOf(url) {
    var path = String(url || '').split('?')[0].toLowerCase();
    if (/\.mp4$/i.test(path)) return 'video/mp4';
    return 'application/vnd.apple.mpegurl';
  }

  function destroy(host) {
    if (!host) return;
    if (host._cp && host._cp.destroy) {
      try { host._cp.destroy(); } catch (e) {}
    }
    host._cp = null;
    while (host.firstChild) host.removeChild(host.firstChild);
  }

  function mount(host, source) {
    if (!host || !source || !source.url) return { destroy: function () {} };
    destroy(host);
    host.className = 'cp-root';
    host.removeAttribute('role');
    var box = document.createElement('div');
    box.className = 'cp-box';
    box.id = 'cpBox_' + String(Date.now());
    host.appendChild(box);
    var gen = (host._cpGen = (host._cpGen || 0) + 1);
    loadClappr().then(function (Clappr) {
      if (host._cpGen !== gen) return;
      var player = new Clappr.Player({
        source: source.url,
        mimeType: mimeOf(source.url),
        parent: box,
        parentId: '#' + box.id,
        width: '100%',
        height: '100%',
        autoPlay: true,
        mute: true,
        playbackNotSupportedMessage: 'تعذر تشغيل هذا المصدر في مشغل Clappr',
        mediacontrol: { seekbar: '#00a8af', buttons: '#ffffff' },
        playback: {
          playInline: true,
          recycleVideo: true,
          hlsjsConfig: {
            enableWorker: true,
            lowLatencyMode: false,
            maxBufferLength: 40,
            maxMaxBufferLength: 80,
            liveSyncDurationCount: 4,
            liveDurationInfinity: true
          }
        }
      });
      host._cp = player;
    }).catch(function () {
      if (host._cpGen !== gen) return;
      host.className = 'player-placeholder';
      host.textContent = 'تعذر تحميل مشغل Clappr. تحقق من الاتصال ثم حدّث السيرفر.';
    });
    return { destroy: function () { destroy(host); } };
  }

  w.ClapprPlayer = { mount: mount, destroy: destroy };
})(window);
