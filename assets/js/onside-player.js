  /* ==== onside-player.js ==== */
/*!
 * OnsidePlayer — مشغّل البث المباشر (مطابق لبنية ومنطق المشغل الاحترافي الكامل)
 * الواجهة العامة: w.OnsidePlayer = { mount(hostEl, source), destroy(hostEl) }
 */
(function (w, d) {
  'use strict';

  const HLS_CDN = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
  const FIT_MODES = ['contain', 'cover', 'fill'];
  let hlsLoadPromise = null;

  function loadHls() {
    if (w.Hls) return Promise.resolve(w.Hls);
    if (hlsLoadPromise) return hlsLoadPromise;
    hlsLoadPromise = new Promise(function (resolve, reject) {
      const s = d.createElement('script');
      s.src = HLS_CDN;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.onload = function () { resolve(w.Hls); };
      s.onerror = function () { hlsLoadPromise = null; reject(new Error('Failed to load hls.js')); };
      d.head.appendChild(s);
    });
    return hlsLoadPromise;
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function deepMerge(target, src) {
    if (!src || typeof src !== 'object') return target;
    Object.keys(src).forEach(function (k) {
      const v = src[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (!target[k] || typeof target[k] !== 'object') target[k] = {};
        deepMerge(target[k], v);
      } else {
        target[k] = v;
      }
    });
    return target;
  }

  function getForwardBuffer(media) {
    try {
      const ct = Number(media && media.currentTime);
      const buf = media && media.buffered;
      if (!buf || !buf.length || !Number.isFinite(ct)) return 0;
      for (let i = 0; i < buf.length; i += 1) {
        const start = buf.start(i);
        const end = buf.end(i);
        if (ct >= start - 0.35 && ct <= end + 0.35) {
          return Math.max(0, end - ct);
        }
      }
      const lastEnd = buf.end(buf.length - 1);
      return Number.isFinite(lastEnd) ? Math.max(0, lastEnd - ct) : 0;
    } catch (e) {
      return 0;
    }
  }

  /* =========================================================================
   * AdapterPlayer (مطابق لـ hls-shaka-adapter.js)
   * ========================================================================= */
  class AdapterPlayer {
    constructor(media) {
      this.media = media || null;
      this.hls = null;
      this.listeners = new Map();
      this.requestFilters = [];
      this.manifestUri = '';
      this.isLiveStream = true;
      this.lastBandwidthEstimate = 0;
      this.recoveries = { media: 0, network: 0 };
      this.userSeekedBehind = false;
      this._gapRecoveryTimer = 0;
      this._lastGapRecoveryAt = 0;
      this._startupGateCleanup = null;
      this._startupPromise = Promise.resolve();
      this.config = {
        abr: {
          enabled: true,
          defaultBandwidthEstimate: 900000,
          restrictions: { maxHeight: Infinity, maxBandwidth: Infinity }
        },
        streaming: {
          lowLatencyMode: false,
          bufferingGoal: 28,
          rebufferingGoal: 4.5,
          bufferBehind: 36,
          retryParameters: { maxAttempts: 6 }
        },
        manifest: {
          defaultPresentationDelay: 18
        }
      };

      this._netEngine = {
        registerRequestFilter: (fn) => {
          if (typeof fn === 'function') this.requestFilters.push(fn);
        },
        clearAllRequestFilters: () => {
          this.requestFilters = [];
        }
      };

      this._onMediaWaiting = () => {
        this._emit('buffering', { buffering: true });
        this._scheduleGapRecovery('waiting');
      };
      this._onMediaPlaying = () => {
        this._clearGapRecovery();
        this._emit('buffering', { buffering: false });
      };
      this._onMediaCanPlay = () => {
        if (this.media && !this.media.paused) {
          this._clearGapRecovery();
          this._emit('buffering', { buffering: false });
        }
      };
      this._onMediaStalled = () => {
        this._emit('buffering', { buffering: true });
        this._scheduleGapRecovery('stalled');
      };
      this._onMediaError = () => {
        const err = this.media && this.media.error;
        if (err) this._emit('error', { detail: { code: err.code || 0, message: err.message || 'MediaElementError' } });
      };

      if (this.media) this._bindMedia(this.media);
    }

    _bindMedia(media) {
      media.addEventListener('waiting', this._onMediaWaiting);
      media.addEventListener('playing', this._onMediaPlaying);
      media.addEventListener('canplay', this._onMediaCanPlay);
      media.addEventListener('stalled', this._onMediaStalled);
      media.addEventListener('error', this._onMediaError);
    }

    _unbindMedia(media) {
      if (!media) return;
      media.removeEventListener('waiting', this._onMediaWaiting);
      media.removeEventListener('playing', this._onMediaPlaying);
      media.removeEventListener('canplay', this._onMediaCanPlay);
      media.removeEventListener('stalled', this._onMediaStalled);
      media.removeEventListener('error', this._onMediaError);
    }

    addEventListener(type, fn) {
      if (!type || typeof fn !== 'function') return;
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      const set = this.listeners.get(type);
      if (set) set.delete(fn);
    }

    _emit(type, payload) {
      const set = this.listeners.get(type);
      if (!set || !set.size) return;
      const evt = Object.assign({ type: type }, payload || {});
      set.forEach(function (fn) {
        try { fn(evt); } catch (e) {}
      });
    }

    getNetworkingEngine() {
      return this._netEngine;
    }

    configure(cfg) {
      deepMerge(this.config, cfg || {});
      this._applyLiveSyncConfig();
      this._applyAbrConfig();
      return true;
    }

    _getSafeStartDelaySeconds() {
      const delay = Number(this.config && this.config.manifest && this.config.manifest.defaultPresentationDelay);
      return Number.isFinite(delay) && delay >= 0 ? Math.max(12, delay) : 18;
    }

    _getMinimumReadyBufferSeconds() {
      const rebuf = Number(this.config && this.config.streaming && this.config.streaming.rebufferingGoal);
      const base = Number.isFinite(rebuf) && rebuf > 0 ? rebuf : 4.5;
      return Math.max(4, Math.min(8, base + 0.75));
    }

    _clearGapRecovery() {
      if (this._gapRecoveryTimer) {
        clearTimeout(this._gapRecoveryTimer);
        this._gapRecoveryTimer = 0;
      }
    }

    _scheduleGapRecovery(reason) {
      const media = this.media;
      if (!media || media.paused) return;
      this._clearGapRecovery();
      const timeoutMs = reason === 'stalled' ? 1200 : 900;
      this._gapRecoveryTimer = setTimeout(() => {
        this._gapRecoveryTimer = 0;
        const now = Date.now();
        if (now - this._lastGapRecoveryAt < 1800) return;
        const m = this.media;
        if (!m || m.paused) return;
        try {
          const ct = Number(m.currentTime);
          const buf = m.buffered;
          if (buf && buf.length) {
            for (let i = 0; i < buf.length; i += 1) {
              const s = buf.start(i);
              const e = buf.end(i);
              if (ct + 0.12 < s && s - ct <= 6) {
                this._lastGapRecoveryAt = now;
                m.currentTime = s + 0.08;
                return;
              }
              if (ct >= s && ct <= e) break;
            }
          }
          if (this.isLive() && !this.userSeekedBehind && getForwardBuffer(m) < 0.35) {
            const range = this.seekRange();
            const safeDelay = this._getSafeStartDelaySeconds();
            const liveSync = Number(this.hls && this.hls.liveSyncPosition);
            const target = Number.isFinite(liveSync) && liveSync > 0
              ? liveSync
              : Math.max(range.start, range.end - safeDelay);
            if (Number.isFinite(target) && range.end > range.start && Math.abs(target - ct) > 1.25) {
              this._lastGapRecoveryAt = now;
              m.currentTime = Math.max(range.start, Math.min(range.end - 1, target));
              return;
            }
          }
          if (this.hls && getForwardBuffer(m) < 0.2) {
            this._lastGapRecoveryAt = now;
            this.hls.startLoad();
          }
        } catch (e) {}
      }, timeoutMs);
    }

    _clearStartupGate() {
      if (typeof this._startupGateCleanup === 'function') {
        try { this._startupGateCleanup(); } catch (e) {}
      }
      this._startupGateCleanup = null;
      this._startupPromise = Promise.resolve();
    }

    _installStartupGate() {
      const media = this.media;
      this._clearStartupGate();
      if (!media || typeof media.play !== 'function') return Promise.resolve();
      const origPlay = media.play.bind(media);
      let released = false;
      let wantPlay = !media.paused || !!media.autoplay;
      let resolveGate = function () {};
      const gatePromise = new Promise(function (res) { resolveGate = res; });

      const cleanup = () => {
        clearTimeout(hardTimer);
        clearTimeout(softTimer);
        media.removeEventListener('loadeddata', checkReady);
        media.removeEventListener('canplay', checkReady);
        media.removeEventListener('progress', checkReady);
        media.removeEventListener('timeupdate', checkReady);
        if (media.play === gatedPlay) media.play = origPlay;
        if (this._startupGateCleanup === cleanup) this._startupGateCleanup = null;
        resolveGate();
      };

      const release = () => {
        if (released) return;
        released = true;
        try {
          if (this.isLive()) {
            const range = this.seekRange();
            const safeDelay = this._getSafeStartDelaySeconds();
            const liveSync = Number(this.hls && this.hls.liveSyncPosition);
            const target = Number.isFinite(liveSync) && liveSync > 0
              ? liveSync
              : (range.end > range.start ? Math.max(range.start, range.end - safeDelay) : NaN);
            if (Number.isFinite(target) && (media.currentTime <= 0.5 || range.end - media.currentTime < Math.max(6, safeDelay * 0.55))) {
              media.currentTime = Math.max(range.start, Math.min(range.end - 1, target));
            }
          }
        } catch (e) {}
        cleanup();
        this._emit('buffering', { buffering: false });
        if (wantPlay) {
          try {
            const p = origPlay();
            if (p && typeof p.catch === 'function') p.catch(function () {});
          } catch (e) {}
        }
      };

      const checkReady = () => {
        if (released) return;
        const fb = getForwardBuffer(media);
        const minBuf = this._getMinimumReadyBufferSeconds();
        if (media.readyState >= 3 && fb >= minBuf) release();
      };

      const gatedPlay = function () {
        wantPlay = true;
        checkReady();
        if (released) return origPlay();
        return gatePromise.then(function () {
          try { return origPlay(); } catch (e) {}
        });
      };

      media.play = gatedPlay;
      this._startupGateCleanup = cleanup;
      this._startupPromise = gatePromise;

      try {
        if (!media.paused) {
          wantPlay = true;
          origPlay().catch(function () {});
          media.pause();
        }
      } catch (e) {}

      this._emit('buffering', { buffering: true });
      media.addEventListener('loadeddata', checkReady);
      media.addEventListener('canplay', checkReady);
      media.addEventListener('progress', checkReady);
      media.addEventListener('timeupdate', checkReady);

      const softTimer = setTimeout(function () {
        if (!released && media.readyState >= 2 && getForwardBuffer(media) >= 2.5) release();
      }, 4200);
      const hardTimer = setTimeout(function () { release(); }, 7000);
      setTimeout(checkReady, 0);
      return gatePromise;
    }

    _buildHlsConfig() {
      const self = this;
      const streaming = (this.config && this.config.streaming) || {};
      const manifest = (this.config && this.config.manifest) || {};
      const abr = (this.config && this.config.abr) || {};
      const delaySec = Math.max(12, Number(manifest.defaultPresentationDelay) || 18);
      const bufGoal = Math.max(24, Number(streaming.bufferingGoal) || 28);
      const bufBehind = Math.max(30, Number(streaming.bufferBehind) || 36);
      const retries = Math.max(4, Number(streaming.retryParameters && streaming.retryParameters.maxAttempts) || 6);

      return {
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: bufBehind,
        maxBufferLength: bufGoal,
        maxMaxBufferLength: Math.max(48, bufGoal * 2),
        maxBufferSize: 60 * 1000 * 1000,
        maxBufferHole: 0.5,
        highBufferWatchdogPeriod: 2,
        nudgeOffset: 0.15,
        nudgeMaxRetry: 8,
        maxFragLookUpTolerance: 0.25,
        liveSyncDuration: delaySec,
        liveMaxLatencyDuration: Infinity,
        maxLiveSyncPlaybackRate: 1,
        liveDurationInfinity: true,
        startFragPrefetch: true,
        testBandwidth: true,
        progressive: true,
        abrEwmaFastLive: 3,
        abrEwmaSlowLive: 9,
        abrBandWidthFactor: 0.78,
        abrBandWidthUpFactor: 0.52,
        abrMaxWithRealBitrate: true,
         defaultAudioCodec: undefined,
        abrEwmaDefaultEstimate: Math.max(350000, Number(abr.defaultBandwidthEstimate) || 900000),
        capLevelToPlayerSize: false,
        startLevel: -1,
        manifestLoadingMaxRetry: retries,
        manifestLoadingRetryDelay: 700,
        manifestLoadingMaxRetryTimeout: 12000,
        levelLoadingMaxRetry: retries,
        levelLoadingRetryDelay: 700,
        levelLoadingMaxRetryTimeout: 12000,
        fragLoadingMaxRetry: retries + 2,
        fragLoadingRetryDelay: 600,
        fragLoadingMaxRetryTimeout: 15000,
        fetchSetup: function (context, initParams) {
          const req = {
            uris: [context.url],
            method: (initParams && initParams.method) || 'GET',
            headers: Object.assign({}, (initParams && initParams.headers) || {}),
            body: initParams ? initParams.body : undefined,
            allowCrossSiteCredentials: !!(initParams && initParams.credentials === 'include')
          };
          for (let i = 0; i < self.requestFilters.length; i += 1) {
            try { self.requestFilters[i](0, req); } catch (e) {}
          }
          const finalUrl = (Array.isArray(req.uris) && req.uris[0]) ? req.uris[0] : context.url;
          const nextInit = Object.assign({}, initParams || {}, {
            method: req.method || 'GET',
            headers: req.headers || {},
            credentials: req.allowCrossSiteCredentials ? 'include' : ((initParams && initParams.credentials) || 'same-origin')
          });
          return new Request(finalUrl, nextInit);
        },
        xhrSetup: function (xhr, url) {
          const req = {
            uris: [url],
            method: 'GET',
            headers: {},
            allowCrossSiteCredentials: false
          };
          for (let i = 0; i < self.requestFilters.length; i += 1) {
            try { self.requestFilters[i](0, req); } catch (e) {}
          }
          const finalUrl = (Array.isArray(req.uris) && req.uris[0]) ? req.uris[0] : url;
          if (finalUrl !== url) {
            xhr.open(req.method || 'GET', finalUrl, true);
          }
          xhr.withCredentials = !!req.allowCrossSiteCredentials;
          Object.keys(req.headers || {}).forEach(function (k) {
            try { xhr.setRequestHeader(k, req.headers[k]); } catch (e) {}
          });
        }
      };
    }

    _applyLiveSyncConfig() {
      if (!this.hls || !this.hls.config) return;
      const delaySec = this._getSafeStartDelaySeconds();
      const streaming = (this.config && this.config.streaming) || {};
      this.hls.config.lowLatencyMode = false;
      this.hls.config.liveSyncDurationCount = undefined;
      this.hls.config.liveMaxLatencyDurationCount = undefined;
      this.hls.config.liveSyncDuration = delaySec;
      this.hls.config.liveMaxLatencyDuration = Infinity;
      this.hls.config.maxLiveSyncPlaybackRate = 1;
      if (Number.isFinite(Number(streaming.bufferingGoal))) {
        const bg = Math.max(20, Number(streaming.bufferingGoal));
        this.hls.config.maxBufferLength = bg;
        this.hls.config.maxMaxBufferLength = Math.max(44, bg * 2);
      }
      if (Number.isFinite(Number(streaming.bufferBehind))) {
        this.hls.config.backBufferLength = Math.max(24, Number(streaming.bufferBehind));
      }
    }

    _applyAbrConfig() {
      const hls = this.hls;
      if (!hls || ! Array.isArray(hls.levels) || !hls.levels.length) return;
      const abr = (this.config && this.config.abr) || {};
      const restr = abr.restrictions || {};
      const maxH = Number(restr.maxHeight);
      const maxBw = Number(restr.maxBandwidth);

      if (abr.enabled === false) return;

      let capIdx = -1;
      hls.levels.forEach(function (lvl, idx) {
        const hOk = !Number.isFinite(maxH) || !lvl.height || lvl.height <= maxH;
        const bOk = !Number.isFinite(maxBw) || !lvl.bitrate || lvl.bitrate <= maxBw;
        if (hOk && bOk) capIdx = idx;
      });
      hls.autoLevelCapping = capIdx >= 0 ? capIdx : -1;
      if (hls.currentLevel < 0) hls.nextLevel = -1;
    }

    async load(uri) {
      this.manifestUri = String(uri || '').trim();
      if (!this.manifestUri) throw new Error('Empty manifest URI');
      await this.unload();
      const media = this.media;
      if (!media) throw new Error('No video element attached');

      const isDirectMp4 = /\.mp4(\?|$)/i.test(this.manifestUri);
      if (isDirectMp4) {
        media.src = this.manifestUri;
        media.load();
        return;
      }

      await loadHls().catch(function () {});

      if (w.Hls && w.Hls.isSupported()) {
        const startupPromise = this._installStartupGate();
        const hls = new w.Hls(this._buildHlsConfig());
        this.hls = hls;
        this._applyLiveSyncConfig();

        await new Promise((resolve, reject) => {
          let settled = false;
          const finishOk = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const finishErr = (err) => {
            if (settled) return;
            settled = true;
            this._clearStartupGate();
            reject(err || new Error('HLS load failed'));
          };

          hls.on(w.Hls.Events.MEDIA_ATTACHED, () => {
            try { hls.loadSource(this.manifestUri); } catch (e) { finishErr(e); }
          });

          hls.on(w.Hls.Events.MANIFEST_PARSED, (evt, data) => {
            this._applyLiveSyncConfig();
            this._applyAbrConfig();
            if (data && Array.isArray(data.levels) && data.levels.length > 1) {
              const sorted = data.levels
                .map(function (l, idx) { return { idx: idx, bw: Number(l.bitrate || 0), h: Number(l.height || 0) }; })
                .sort(function (a, b) { return (a.bw - b.bw) || (a.h - b.h); });
              const safePick = sorted[Math.min(1, sorted.length - 1)];
              if (safePick && this.config.abr && this.config.abr.enabled !== false) {
                hls.startLevel = safePick.idx;
              }
            }
            this._emit('trackschanged');
            this._emit('adaptation');
            finishOk();
          });

          hls.on(w.Hls.Events.LEVEL_LOADED, (evt, data) => {
            const details = data && data.details;
            if (details) {
              this.isLiveStream = !!details.live;
              if (details.live && Number.isFinite(details.targetduration) && details.targetduration > 0) {
                const segDelay = Math.max(this._getSafeStartDelaySeconds(), Math.ceil(details.targetduration * 3.2));
                this.config.manifest.defaultPresentationDelay = segDelay;
                this._applyLiveSyncConfig();
              }
            }
            this._emit('trackschanged');
          });

          hls.on(w.Hls.Events.LEVEL_SWITCHED, () => {
            this._emit('adaptation');
            this._emit('variantchanged');
            this._emit('trackschanged');
          });

          hls.on(w.Hls.Events.AUDIO_TRACKS_UPDATED, () => this._emit('trackschanged'));
          hls.on(w.Hls.Events.AUDIO_TRACK_SWITCHED, () => this._emit('trackschanged'));
          hls.on(w.Hls.Events.SUBTITLE_TRACKS_UPDATED, () => this._emit('trackschanged'));
          hls.on(w.Hls.Events.SUBTITLE_TRACK_SWITCH, () => this._emit('trackschanged'));

          hls.on(w.Hls.Events.FRAG_LOADED, (evt, data) => {
            const stats = (data && data.frag && data.frag.stats) || (data && data.stats);
            if (stats && stats.total && stats.loading && stats.loading.end > stats.loading.start) {
              const durSec = (stats.loading.end - stats.loading.start) / 1000;
              if (durSec > 0.02) {
                this.lastBandwidthEstimate = Math.round((stats.total * 8) / durSec);
              }
            }
            if (this.media && getForwardBuffer(this.media) >= this._getMinimumReadyBufferSeconds()) {
              this._emit('buffering', { buffering: false });
            }
          });

          hls.on(w.Hls.Events.BUFFER_APPENDED, () => {
            if (this.media && getForwardBuffer(this.media) >= 2.5) {
              this._emit('buffering', { buffering: false });
            }
          });

          hls.on(w.Hls.Events.ERROR, (evt, data) => {
            if (!data) return;
            if (data.details === 'bufferStalledError' || data.details === 'bufferSeekOverHole' || data.details === 'bufferNudgeOnStall') {
              this._emit('buffering', { buffering: true });
              this._scheduleGapRecovery('hls-' + data.details);
            }
            if (!data.fatal) return;

            if (data.type === w.Hls.ErrorTypes.NETWORK_ERROR && this.recoveries.network < 4) {
              this.recoveries.network += 1;
              try { hls.startLoad(); return; } catch (e) {}
            }
            if (data.type === w.Hls.ErrorTypes.MEDIA_ERROR && this.recoveries.media < 3) {
              this.recoveries.media += 1;
              try { hls.recoverMediaError(); return; } catch (e) {}
            }

            const errObj = new Error(data.details || data.type || 'Fatal HLS error');
            errObj.code = data.response && data.response.code ? data.response.code : (data.type || 'HLS_FATAL');
            if (!settled) {
              finishErr(errObj);
            } else {
              this._emit('error', { detail: errObj });
            }
          });

          try {
            hls.attachMedia(media);
          } catch (e) {
            finishErr(e);
          }
        });

        await Promise.race([
          startupPromise,
          new Promise(function (r) { setTimeout(r, 4500); })
        ]);
        return;
      }

      if (media.canPlayType('application/vnd.apple.mpegurl') || media.canPlayType('application/x-mpegURL')) {
        const startupPromise = this._installStartupGate();
        await new Promise((resolve, reject) => {
          const onMeta = () => { cleanup(); resolve(); };
          const onErr = () => { cleanup(); this._clearStartupGate(); reject(new Error('Native HLS error')); };
          const cleanup = () => {
            media.removeEventListener('loadedmetadata', onMeta);
            media.removeEventListener('error', onErr);
          };
          media.addEventListener('loadedmetadata', onMeta, { once: true });
          media.addEventListener('error', onErr, { once: true });
          media.src = this.manifestUri;
          media.load();
        });
        await Promise.race([
          startupPromise,
          new Promise(function (r) { setTimeout(r, 4500); })
        ]);
        return;
      }

      throw new Error('HLS is not supported in this browser');
    }

    async unload() {
      this._clearGapRecovery();
      this._clearStartupGate();
      this.recoveries.media = 0;
      this.recoveries.network = 0;
      if (this.hls) {
        try { this.hls.destroy(); } catch (e) {}
        this.hls = null;
      }
      if (this.media) {
        try {
          this.media.pause();
          this.media.removeAttribute('src');
          this.media.load();
        } catch (e) {}
      }
    }

    async destroy() {
      await this.unload();
      if (this.media) this._unbindMedia(this.media);
      this.listeners.clear();
      this.requestFilters = [];
    }

    isLive() {
      if (this.hls) return !!this.isLiveStream;
      if (!this.media) return false;
      return !Number.isFinite(this.media.duration) || this.media.duration === Infinity;
    }

    seekRange() {
      const m = this.media;
      if (!m) return { start: 0, end: 0 };
      try {
        const s = m.seekable;
        if (s && s.length) {
          return { start: s.start(0), end: s.end(s.length - 1) };
        }
        const b = m.buffered;
        if (b && b.length) {
          return { start: b.start(0), end: b.end(b.length - 1) };
        }
        if (Number.isFinite(m.duration) && m.duration > 0) {
          return { start: 0, end: m.duration };
        }
      } catch (e) {}
      return { start: 0, end: 0 };
    }

    getVariantTracks() {
      const hls = this.hls;
      if (!hls || !Array.isArray(hls.levels) || !hls.levels.length) {
        const vw = (this.media && this.media.videoWidth) || 0;
        const vh = (this.media && this.media.videoHeight) || 0;
        if (vw || vh) {
          return [{
            id: 0,
            active: true,
            width: vw,
            height: vh,
            bandwidth: this.lastBandwidthEstimate || 0,
            frameRate: 0,
            language: 'und',
            label: ''
          }];
        }
        return [];
      }
      const activeLevel = hls.currentLevel >= 0 ? hls.currentLevel : hls.nextLoadLevel;
      const audioTrack = (Array.isArray(hls.audioTracks) && hls.audioTracks[hls.audioTrack]) || null;
      return hls.levels.map(function (lvl, idx) {
        return {
          id: idx,
          active: idx === activeLevel,
          width: Number(lvl.width || 0),
          height: Number(lvl.height || 0),
          bandwidth: Number(lvl.bitrate || 0),
          frameRate: Number(lvl.frameRate || 0),
          language: (audioTrack && audioTrack.lang) || 'und',
          label: (audioTrack && audioTrack.name) || lvl.name || ''
        };
      });
    }

    selectVariantTrack(track, clearBuffer) {
      const hls = this.hls;
      if (!hls || !track) return;
      const idx = typeof track.id === 'number' ? track.id : Number(track);
      if (!Number.isFinite(idx) || idx < 0 || idx >= hls.levels.length) return;
      if (clearBuffer) {
        hls.currentLevel = idx;
      } else {
        hls.nextLevel = idx;
        hls.loadLevel = idx;
      }
      this._emit('variantchanged');
      this._emit('trackschanged');
    }

    getAudioTracks() {
      const hls = this.hls;
      if (!hls || !Array.isArray(hls.audioTracks)) return [];
      return hls.audioTracks.map(function (t, idx) {
        return {
          id: idx,
          active: idx === hls.audioTrack,
          language: t.lang || 'und',
          label: t.name || t.lang || ('Audio ' + (idx + 1)),
          channelsCount: Number(t.channels || 0)
        };
      });
    }

    selectAudioTrack(track) {
      const hls = this.hls;
      if (!hls || !track) return;
      const idx = typeof track.id === 'number' ? track.id : Number(track.id);
      if (Number.isFinite(idx)) {
        hls.audioTrack = idx;
        this._emit('trackschanged');
      }
    }

    selectAudioLanguage(lang) {
      const tracks = this.getAudioTracks();
      const found = tracks.find(function (t) { return t.language === lang || t.label === lang; });
      if (found) this.selectAudioTrack(found);
    }

    getTextTracks() {
      const hls = this.hls;
      if (hls && Array.isArray(hls.subtitleTracks) && hls.subtitleTracks.length) {
        return hls.subtitleTracks.map(function (t, idx) {
          return {
            id: idx,
            active: idx === hls.subtitleTrack,
            language: t.lang || 'und',
            label: t.name || t.lang || ('CC ' + (idx + 1))
          };
        });
      }
      const m = this.media;
      if (!m || !m.textTracks) return [];
      const list = [];
      for (let i = 0; i < m.textTracks.length; i += 1) {
        const tt = m.textTracks[i];
        list.push({
          id: i,
          active: tt.mode === 'showing',
          language: tt.language || 'und',
          label: tt.label || tt.language || ('CC ' + (i + 1))
        });
      }
      return list;
    }

    setTextTrackVisibility(visible) {
      const hls = this.hls;
      if (hls && Array.isArray(hls.subtitleTracks) && hls.subtitleTracks.length) {
        hls.subtitleDisplay = !!visible;
        if (!visible) hls.subtitleTrack = -1;
      }
      const m = this.media;
      if (m && m.textTracks) {
        for (let i = 0; i < m.textTracks.length; i += 1) {
          m.textTracks[i].mode = visible && i === 0 ? 'showing' : 'disabled';
        }
      }
      this._emit('trackschanged');
    }

    selectTextTrack(track) {
      if (!track) return;
      const idx = Number(track.id);
      const hls = this.hls;
      if (hls && Array.isArray(hls.subtitleTracks) && hls.subtitleTracks.length) {
        hls.subtitleDisplay = true;
        hls.subtitleTrack = idx;
        this._emit('trackschanged');
        return;
      }
      const m = this.media;
      if (m && m.textTracks) {
        for (let i = 0; i < m.textTracks.length; i += 1) {
          m.textTracks[i].mode = i === idx ? 'showing' : 'disabled';
        }
        this._emit('trackschanged');
      }
    }

    getStats() {
      const variants = this.getVariantTracks();
      const active = variants.find(function (v) { return v.active; }) || variants[0] || {};
      const bw = Number(
        (this.hls && this.hls.bandwidthEstimate) ||
        this.lastBandwidthEstimate ||
        active.bandwidth ||
        0
      );
      return {
        width: Number(active.width || (this.media && this.media.videoWidth) || 0),
        height: Number(active.height || (this.media && this.media.videoHeight) || 0),
        streamBandwidth: Number(active.bandwidth || 0),
        estimatedBandwidth: Number.isFinite(bw) ? bw : 0,
        droppedFrames: 0,
        decodedFrames: 0
      };
    }

    getDrmInfo() {
      return null;
    }
  }

  /* =========================================================================
   * HTML Template (مطابق لـ index.html في full-player-blueprint.txt)
   * ========================================================================= */
  function buildPlayerTemplate(posterTitle, posterSubtitle, badgeText) {
    return (
      '<section class="player-card" aria-label="مشغل البث المباشر">' +
        '<div id="videoStage" class="video-stage controls-visible">' +
          '<video id="liveVideo" autoplay="autoplay" muted="muted" playsinline="playsinline" webkit-playsinline="webkit-playsinline" x-webkit-airplay="allow" preload="auto" controlslist="nodownload noplaybackrate"></video>' +
          '<div id="visualPoster" class="visual-poster" aria-hidden="true">' +
            '<div class="poster-grid"></div>' +
            '<div class="poster-glow"></div>' +
            '<div class="poster-copy">' +
              '<span class="poster-kicker">تغطية مباشرة</span>' +
              '<strong id="posterTitle"></strong>' +
              '<small id="posterSubtitle"></small>' +
            '</div>' +
          '</div>' +
          '<header class="player-head">' +
            '<div class="head-badges">' +
              '<div id="networkBadge" class="network-badge" data-tone="good">' +
                '<span class="network-dot"></span>' +
                '<span id="networkText">جاهز للبث</span>' +
              '</div>' +
              '<div class="live-badge">' +
                '<span class="pulse-dot"></span>' +
                '<span id="badgeText"></span>' +
              '</div>' +
            '</div>' +
          '</header>' +
          '<div class="rights-watermark" aria-label="حقوق البث محفوظة للمنصة">' +
            '<span id="rightsMark" class="rights-mark">ON+</span>' +
            '<div class="rights-copy">' +
              '<strong id="rightsName">ويكد لايف</strong>' +
            '</div>' +
          '</div>' +
          '<div id="loadingState" class="loading-state" role="status" aria-live="polite">' +
            '<div class="loader-ring"></div>' +
            '<div class="loading-copy">' +
              '<strong id="loadingTitle">جاري تجهيز البث</strong>' +
              '<small id="loadingSubtitle">لحظات ونبدأ المشاهدة</small>' +
            '</div>' +
          '</div>' +
          '<div id="emptyState" class="empty-state is-hidden">' +
            '<div class="state-card">' +
              '<span class="state-badge">البث غير مفعّل</span>' +
              '<h2>لم يتم ضبط رابط البث بعد</h2>' +
              '<p>اختر سيرفراً آخر من القائمة بالأعلى لمتابعة المشاهدة المباشرة.</p>' +
            '</div>' +
          '</div>' +
          '<div id="errorState" class="error-state is-hidden" role="alert">' +
            '<div class="state-card">' +
              '<span class="state-badge danger">تعذر تشغيل البث</span>' +
              '<h2 id="errorTitle">انقطع الاتصال بالمصدر</h2>' +
              '<p id="errorMessage">تحقق من صلاحية الرابط أو من إعدادات CORS و DRM ثم أعد المحاولة.</p>' +
              '<div class="state-actions">' +
                '<button id="retryButton" type="button" class="action-btn">إعادة المحاولة</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<button id="bigPlayButton" type="button" class="big-play" aria-label="تشغيل البث">' +
            '<span class="play-icon"></span>' +
          '</button>' +
          '<div id="tapRight" class="tap-feedback tap-right">+10</div>' +
          '<div id="tapLeft" class="tap-feedback tap-left">\u221210</div>' +
          '<div id="controlsLayer" class="controls-layer is-visible">' +
            '<div id="timelineShell" class="timeline-shell">' +
              '<div class="timeline-base"></div>' +
              '<div id="timelineBuffer" class="timeline-buffer"></div>' +
              '<div id="timelinePlayed" class="timeline-played"></div>' +
              '<input id="seekRange" class="timeline-range" type="range" min="0" max="1000" value="1000" step="1" aria-label="شريط التقدم" />' +
            '</div>' +
            '<div class="controls-row">' +
              '<div class="controls-group controls-left">' +
                '<button id="playButton" type="button" class="control-btn" aria-label="تشغيل أو إيقاف">' +
                  '<span id="playIcon" class="play-icon"></span>' +
                '</button>' +
                '<div class="volume-wrap">' +
                  '<button id="muteButton" type="button" class="control-btn" aria-label="كتم أو تشغيل الصوت">' +
                    '<span id="volumeIcon" class="speaker-icon"></span>' +
                  '</button>' +
                  '<input id="volumeRange" class="volume-range" type="range" min="0" max="1" step="0.02" value="1" aria-label="مستوى الصوت" />' +
                '</div>' +
                '<span id="timeLabel" class="time-label">LIVE</span>' +
                '<button id="liveEdgeButton" type="button" class="live-edge-btn" aria-label="العودة إلى البث المباشر">' +
                  '<i></i>' +
                  '<span id="liveEdgeText">LIVE</span>' +
                '</button>' +
              '</div>' +
              '<div class="controls-group controls-right">' +
                '<button id="statsButton" type="button" class="pill-btn is-hidden" aria-label="معلومات البث">' +
                  '<span>INFO</span>' +
                '</button>' +
                '<button id="audioButton" type="button" class="control-btn is-hidden" aria-label="المسار الصوتي">' +
                  '<span class="control-text">A</span>' +
                '</button>' +
                '<button id="captionsButton" type="button" class="control-btn is-hidden" aria-label="الترجمة">' +
                  '<span class="control-text">CC</span>' +
                '</button>' +
                '<button id="latencyButton" type="button" class="pill-btn is-hidden" aria-label="وضع التأخير">' +
                  '<span class="latency-icon"></span>' +
                  '<span id="latencyBadge">LIVE</span>' +
                '</button>' +
                '<button id="airplayButton" type="button" class="control-btn is-hidden" aria-label="AirPlay">' +
                  '<span class="airplay-icon"></span>' +
                '</button>' +
                '<button id="castButton" type="button" class="control-btn is-hidden" aria-label="البث إلى شاشة خارجية">' +
                  '<span class="cast-icon"></span>' +
                '</button>' +
                '<button id="pipButton" type="button" class="control-btn is-hidden" aria-label="صورة داخل صورة">' +
                  '<span class="pip-icon"></span>' +
                '</button>' +
                '<button id="qualityButton" type="button" class="pill-btn" aria-label="جودة الفيديو">' +
                  '<span id="qualityBadge">AUTO</span>' +
                  '<i id="qualityTag">HD</i>' +
                '</button>' +
                '<button id="fitButton" type="button" class="control-btn is-hidden" aria-label="الحجم الأصلي" title="تغيير أبعاد الفيديو (V)">' +
                  '<span class="fit-icon"></span>' +
                '</button>' +
                '<button id="fullscreenButton" type="button" class="control-btn" aria-label="ملء الشاشة">' +
                  '<span class="fullscreen-icon"></span>' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div id="qualityMenu" class="player-menu is-hidden" role="dialog" aria-label="قائمة الجودات">' +
            '<div class="menu-head">' +
              '<strong>جودة العرض</strong>' +
              '<small id="qualityHint">اختر الدقة المناسبة لاتصالك</small>' +
            '</div>' +
            '<div id="qualityList" class="menu-list"></div>' +
          '</div>' +
          '<div id="audioMenu" class="player-menu is-hidden" role="dialog" aria-label="قائمة الصوت">' +
            '<div class="menu-head">' +
              '<strong>المسار الصوتي</strong>' +
              '<small>اختر لغة أو قناة الصوت</small>' +
            '</div>' +
            '<div id="audioList" class="menu-list"></div>' +
          '</div>' +
          '<div id="captionsMenu" class="player-menu is-hidden" role="dialog" aria-label="قائمة الترجمة">' +
            '<div class="menu-head">' +
              '<strong>الترجمة</strong>' +
              '<small>اختر لغة الترجمة أو أوقفها</small>' +
            '</div>' +
            '<div id="captionsList" class="menu-list"></div>' +
          '</div>' +
          '<div id="latencyMenu" class="player-menu is-hidden" role="dialog" aria-label="وضع التأخير">' +
            '<div class="menu-head">' +
              '<strong>تأخير البث</strong>' +
              '<small>وازن بين السرعة وثبات المشاهدة</small>' +
            '</div>' +
            '<div class="menu-list">' +
              '<button type="button" class="menu-option is-active" data-latency="0">' +
                '<span>مباشر</span>' +
                '<small>أقرب للحظة الحالية</small>' +
              '</button>' +
              '<button type="button" class="menu-option" data-latency="8">' +
                '<span>متوازن</span>' +
                '<small>ثبات أفضل للشبكات المتوسطة</small>' +
              '</button>' +
              '<button type="button" class="menu-option" data-latency="20">' +
                '<span>ثابت</span>' +
                '<small>تخزين أكبر لتقليل التقطيع</small>' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div id="statsPanel" class="stats-panel is-hidden" role="dialog" aria-label="إحصاءات البث">' +
            '<div class="menu-head">' +
              '<strong>معلومات البث</strong>' +
              '<small id="statsEngine">HLS Engine</small>' +
            '</div>' +
            '<div class="stats-grid">' +
              '<div><span>الدقة</span><strong id="statResolution">\u2014</strong></div>' +
              '<div><span>سرعة البث</span><strong id="statBitrate">\u2014</strong></div>' +
              '<div><span>زمن التأخير</span><strong id="statLatency">\u2014</strong></div>' +
              '<div><span>المخزن</span><strong id="statBuffer">\u2014</strong></div>' +
              '<div><span>النقل</span><strong id="statTransport">\u2014</strong></div>' +
              '<div><span>الحماية</span><strong id="statDrm">\u2014</strong></div>' +
              '<div><span>الصيغة</span><strong id="statFormat">\u2014</strong></div>' +
            '</div>' +
          '</div>' +
          '<div id="toast" class="toast" role="status" aria-live="polite"></div>' +
        '</div>' +
      '</section>'
    );
  }

  /* =========================================================================
   * Controller Logic (مطابق لـ player.min.js في full-player-blueprint.txt)
   * ========================================================================= */
  function mount(hostEl, source) {
    if (!hostEl) return null;
    destroy(hostEl);

    const cfg = Object.assign({
      title: (source && source.name) || 'البث المباشر',
      subtitle: 'مشاهدة مباشرة بجودة متكيفة مع سرعة الاتصال',
      badgeText: 'مباشر الآن',
      streamUrl: String((source && source.url) || '').trim(),
      backupStreamUrl: String((source && source.backupUrl) || '').trim(),
      poster: (source && source.poster) || '',
      autoplay: true,
      muted: true,
      lowLatency: false,
      liveEdgeDelaySeconds: 18,
      hlsLiveSegmentsDelay: 9,
      preferNativeHlsOnApple: false,
      defaultVideoFit: 'contain',
      drm: (source && source.drm) || { clearKeys: {}, licenseServers: {}, headers: {}, withCredentials: false },
      requestHeaders: (source && source.headers) || {},
      withCredentials: !!(source && source.withCredentials)
    }, w.PLAYER_CONFIG || {});

    hostEl.className = 'op-root';
    hostEl.innerHTML = buildPlayerTemplate();

    const u = function (id) {
      return hostEl.querySelector('#' + id);
    };

    const n = u('liveVideo');
    const g = u('videoStage');
    const _ = u('controlsLayer');
    const pe = u('qualityMenu');
    const ge = u('audioMenu');
    const Ae = u('captionsMenu');
    const we = u('latencyMenu');
    const ve = u('statsPanel');
    const Oe = [pe, ge, Ae, we, ve];

    let r = null;
    let h = null;
    let Q = null;
    let $ = null;
    let Y = null;
    let Z = null;
    let V = null;
    let _e = false;
    let D = 0;
    let Ve = 0;
    let I = !!cfg.autoplay;
    let ee = false;
    let destroyed = false;

    const H = {
      mode: 'http',
      presentationDelaySeconds: Math.max(12, Number(cfg.liveEdgeDelaySeconds) || 18),
      safetySegments: Math.max(6, Number(cfg.hlsLiveSegmentsDelay) || 9)
    };

    let S = 'contain';

    function be(mode, showToast) {
      if (showToast === undefined) showToast = true;
      S = FIT_MODES.includes(mode) ? mode : 'contain';
      FIT_MODES.forEach(function (i) {
        g.classList.toggle('video-fit-' + i, i === S);
      });
      const labels = {
        contain: 'الحجم الأصلي',
        cover: 'ملء الشاشة',
        fill: 'تمدد كامل'
      };
      u('fitButton').setAttribute('aria-label', labels[S]);
      u('fitButton').setAttribute('title', labels[S] + ' (V)');
      try {
        localStorage.setItem('majed-player-fit', S);
      } catch (e) {}
      if (showToast) wToast(labels[S]);
    }

    function Le() {
      const nextIdx = (FIT_MODES.indexOf(S) + 1) % FIT_MODES.length;
      be(FIT_MODES[nextIdx], true);
      N();
      P();
    }

    function te(url) {
      try {
        const a = new URL(url, w.location.href);
        if (a.pathname.endsWith('.mpd')) return 'DASH';
        if (a.pathname.endsWith('.m3u8')) return 'HLS';
        if (a.pathname.endsWith('.mp4')) return 'MP4';
      } catch (e) {}
      return 'STREAM';
    }

    function Ee(bw) {
      if (!bw || !Number.isFinite(bw)) return '\u2014';
      return bw >= 1e6 ? (bw / 1e6).toFixed(2) + ' Mbps' : Math.round(bw / 1e3) + ' Kbps';
    }

    function Te(sec) {
      if (!Number.isFinite(sec)) return '00:00';
      const a = Math.max(0, Math.floor(sec));
      const t = Math.floor(a / 3600);
      const i = Math.floor((a % 3600) / 60);
      const l = a % 60;
      return t > 0
        ? t + ':' + String(i).padStart(2, '0') + ':' + String(l).padStart(2, '0')
        : String(i).padStart(2, '0') + ':' + String(l).padStart(2, '0');
    }

    function wToast(msg) {
      const el = u('toast');
      if (!el) return;
      el.textContent = msg;
      el.classList.add('is-visible');
      clearTimeout($);
      $ = setTimeout(function () {
        el.classList.remove('is-visible');
      }, 1900);
    }

    function v(text, tone) {
      if (!tone) tone = 'good';
      const a = u('networkBadge');
      const i = u('networkText');
      if (a) a.dataset.tone = tone;
      if (i) i.textContent = text;
    }

    function c(show, title, subtitle) {
      const i = u('loadingState');
      if (!i) return;
      if (title) u('loadingTitle').textContent = title;
      if (subtitle) u('loadingSubtitle').textContent = subtitle;
      i.classList.toggle('is-hidden', !show);
    }

    function re(show) {
      g.classList.toggle('is-empty', show);
      u('emptyState').classList.toggle('is-hidden', !show);
      if (show) {
        c(false);
        u('bigPlayButton').classList.add('is-hidden');
        v('بانتظار الرابط', 'warn');
      }
    }

    function A(show, title, msg) {
      g.classList.toggle('has-error', show);
      const i = u('errorState');
      if (title) u('errorTitle').textContent = title;
      if (msg) u('errorMessage').textContent = msg;
      i.classList.toggle('is-hidden', !show);
      if (show) {
        c(false);
        v('انقطع البث', 'danger');
      }
    }

    function N(exceptEl) {
      Oe.forEach(function (a) {
        if (a && a !== exceptEl) a.classList.add('is-hidden');
      });
      u('statsButton').classList.toggle('is-active', !ve.classList.contains('is-hidden'));
      u('qualityButton').classList.toggle('is-active', !pe.classList.contains('is-hidden'));
      u('audioButton').classList.toggle('is-active', !ge.classList.contains('is-hidden'));
      u('captionsButton').classList.toggle('is-active', !Ae.classList.contains('is-hidden'));
      u('latencyButton').classList.toggle('is-active', !we.classList.contains('is-hidden'));
    }

    function O(menuEl) {
      const wasHidden = menuEl.classList.contains('is-hidden');
      N(menuEl);
      menuEl.classList.toggle('is-hidden', !wasHidden);
      N(wasHidden ? menuEl : null);
      P();
    }

    function P() {
      g.classList.add('controls-visible');
      _.classList.add('is-visible');
      clearTimeout(Q);
      const anyMenuOpen = Oe.some(function (a) { return a && !a.classList.contains('is-hidden'); });
      if (!n.paused && !anyMenuOpen && !g.classList.contains('has-error') && !g.classList.contains('is-empty')) {
        Q = setTimeout(function () {
          g.classList.remove('controls-visible');
          _.classList.remove('is-visible');
        }, 3200);
      }
    }

    function ie() {
      const paused = n.paused;
      u('playIcon').className = paused ? 'play-icon' : 'pause-icon';
      u('bigPlayButton').classList.toggle('is-hidden', !paused || g.classList.contains('is-empty') || g.classList.contains('has-error'));
    }

    function se() {
      const muted = n.muted || n.volume === 0;
      u('volumeIcon').classList.toggle('is-muted', muted);
      u('volumeRange').value = muted ? '0' : String(n.volume);
    }

    function E() {
      if (r) {
        const range = r.seekRange();
        return { start: range.start, end: range.end, isLive: r.isLive() };
      }
      if (n.seekable && n.seekable.length) {
        const start = n.seekable.start(0);
        const end = n.seekable.end(n.seekable.length - 1);
        const isLive = !Number.isFinite(n.duration) || n.duration === Infinity || end - start > 120;
        return { start: start, end: end, isLive: isLive };
      }
      return { start: 0, end: Number.isFinite(n.duration) ? n.duration : 0, isLive: true };
    }

    function U() {
      const baseDelay = Math.max(0, Number(cfg.liveEdgeDelaySeconds) || 0);
      const segDelay = Number(H && H.presentationDelaySeconds);
      return Math.max(baseDelay, Number.isFinite(segDelay) ? segDelay : 0) + D;
    }

    function R(silent) {
      if (r) r.userSeekedBehind = false;
      const range = E();
      if (range.end > range.start) {
        const target = Math.max(range.start, range.end - U());
        n.currentTime = target;
        if (!silent) wToast(D === 0 ? 'العودة إلى اللحظة المباشرة' : 'تم ضبط التأخير على ' + D + ' ثوانٍ');
      }
      q();
    }

    function ne() {
      return getForwardBuffer(n);
    }

    function q() {
      const range = E();
      const span = Math.max(0, range.end - range.start);
      const seekRange = u('seekRange');
      const playedEl = u('timelinePlayed');
      const bufferEl = u('timelineBuffer');
      const timeLabel = u('timeLabel');
      const liveEdgeBtn = u('liveEdgeButton');
      const liveEdgeTxt = u('liveEdgeText');

      u('timelineShell').classList.toggle('is-disabled', span < 4);
      seekRange.disabled = span < 4;

      if (span >= 4) {
        const ratio = clamp((n.currentTime - range.start) / span, 0, 1);
        if (!_e) seekRange.value = String(Math.round(ratio * 1000));
        playedEl.style.width = (ratio * 100).toFixed(2) + '%';
        if (n.buffered && n.buffered.length) {
          const bEnd = n.buffered.end(n.buffered.length - 1);
          const bRatio = clamp((bEnd - range.start) / span, 0, 1);
          bufferEl.style.width = (bRatio * 100).toFixed(2) + '%';
        }
      } else {
        playedEl.style.width = '100%';
        bufferEl.style.width = '100%';
        seekRange.value = '1000';
      }

      if (range.isLive) {
        const behind = Math.max(0, range.end - n.currentTime);
        const isBehind = behind > Math.max(12, U() + 6);
        liveEdgeBtn.classList.toggle('is-behind', isBehind);
        liveEdgeTxt.textContent = isBehind ? 'LIVE -' + Math.round(behind) + 's' : 'LIVE';
        timeLabel.textContent = isBehind ? '-' + Te(behind) : 'LIVE';
      } else {
        liveEdgeBtn.classList.remove('is-behind');
        liveEdgeTxt.textContent = 'VOD';
        timeLabel.textContent = Te(n.currentTime) + ' / ' + Te(range.end);
      }
    }

    function le(height) {
      if (!height) return 'SD';
      if (height >= 2160) return '4K';
      if (height >= 1440) return 'QHD';
      if (height >= 1080) return 'FHD';
      if (height >= 720) return 'HD';
      return 'SD';
    }

    function M() {
      const listEl = u('qualityList');
      const badgeEl = u('qualityBadge');
      const tagEl = u('qualityTag');
      listEl.innerHTML = '';

      if (!r) {
        badgeEl.textContent = 'AUTO';
        tagEl.textContent = 'LIVE';
        const btn = d.createElement('button');
        btn.type = 'button';
        btn.className = 'menu-option is-active';
        btn.innerHTML = '<span>تلقائي</span><small>يدار بواسطة المتصفح</small>';
        btn.addEventListener('click', function () { N(); });
        listEl.appendChild(btn);
        return;
      }

      const variants = r.getVariantTracks();
      const activeTrack = variants.find(function (j) { return j.active; });
      const activeLang = activeTrack ? activeTrack.language : null;
      const filtered = variants.filter(function (j) { return !activeLang || j.language === activeLang; });
      const byKey = new Map();

      filtered.forEach(function (j) {
        const key = (j.height || 0) + '-' + Math.round((j.bandwidth || 0) / 1000);
        if (!byKey.has(key) || j.bandwidth > byKey.get(key).bandwidth) {
          byKey.set(key, j);
        }
      });

      const sorted = Array.from(byKey.values()).sort(function (a, b) {
        return (b.height || 0) - (a.height || 0) || (b.bandwidth || 0) - (a.bandwidth || 0);
      });

      const autoBtn = d.createElement('button');
      autoBtn.type = 'button';
      autoBtn.className = 'menu-option ' + (h === null ? 'is-active' : '');
      const activeDesc = activeTrack && activeTrack.height
        ? 'الحالي ' + activeTrack.height + 'p \u2022 ' + Ee(activeTrack.bandwidth)
        : 'اختيار ذكي حسب سرعة الإنترنت';
      autoBtn.innerHTML = '<span>تلقائي (موصى به)</span><small>' + activeDesc + '</small>';
      autoBtn.addEventListener('click', function () {
        h = null;
        r.configure({ abr: { enabled: true } });
        M();
        N();
        wToast('تم تفعيل الجودة التلقائية');
      });
      listEl.appendChild(autoBtn);

      sorted.forEach(function (j) {
        const btn = d.createElement('button');
        const isSel = h === j.id;
        const label = j.height ? (j.height + 'p') : Ee(j.bandwidth);
        const fps = j.frameRate && j.frameRate > 30 ? ' \u2022 ' + Math.round(j.frameRate) + 'fps' : '';
        btn.type = 'button';
        btn.className = 'menu-option ' + (isSel ? 'is-active' : '');
        btn.innerHTML = '<span>' + label + '</span><small>' + Ee(j.bandwidth) + fps + '</small>';
        btn.addEventListener('click', function () {
          h = j.id;
          r.configure({ abr: { enabled: false } });
          r.selectVariantTrack(j, false);
          M();
          N();
          wToast('تم التبديل إلى ' + label + ' بسلاسة');
        });
        listEl.appendChild(btn);
      });

      const current = h === null
        ? activeTrack
        : (sorted.find(function (j) { return j.id === h; }) || activeTrack);
      badgeEl.textContent = h === null ? 'AUTO' : ((current && current.height) ? current.height + 'p' : 'MAN');
      tagEl.textContent = le(current ? current.height : n.videoHeight);
    }

    function oe() {
      const btn = u('audioButton');
      const listEl = u('audioList');
      listEl.innerHTML = '';
      if (!r) {
        btn.classList.add('is-hidden');
        return;
      }
      const audioTracks = typeof r.getAudioTracks === 'function' ? r.getAudioTracks() : [];
      if (audioTracks.length) {
        btn.classList.toggle('is-hidden', audioTracks.length <= 1);
        audioTracks.forEach(function (track, idx) {
          const item = d.createElement('button');
          item.type = 'button';
          item.className = 'menu-option ' + (track.active ? 'is-active' : '');
          item.innerHTML = '<span>' + (track.label || track.language || ('مسار ' + (idx + 1))) + '</span><small>' + (track.channelsCount ? (track.channelsCount + 'ch') : 'Audio') + '</small>';
          item.addEventListener('click', function () {
            r.selectAudioTrack(track);
            oe();
            N();
            wToast('تم تغيير المسار الصوتي');
          });
          listEl.appendChild(item);
        });
        return;
      }
      btn.classList.add('is-hidden');
    }

    function ae() {
      const btn = u('captionsButton');
      const listEl = u('captionsList');
      listEl.innerHTML = '';
      if (!r) {
        btn.classList.add('is-hidden');
        return;
      }
      const tracks = r.getTextTracks();
      btn.classList.toggle('is-hidden', tracks.length === 0);
      if (!tracks.length) return;

      const anyActive = tracks.some(function (t) { return t.active; });
      const offBtn = d.createElement('button');
      offBtn.type = 'button';
      offBtn.className = 'menu-option ' + (anyActive ? '' : 'is-active');
      offBtn.innerHTML = '<span>إيقاف الترجمة</span><small>Off</small>';
      offBtn.addEventListener('click', function () {
        r.setTextTrackVisibility(false);
        ae();
        N();
        wToast('تم إيقاف الترجمة');
      });
      listEl.appendChild(offBtn);

      tracks.forEach(function (t) {
        const item = d.createElement('button');
        item.type = 'button';
        item.className = 'menu-option ' + (t.active ? 'is-active' : '');
        item.innerHTML = '<span>' + (t.label || t.language || 'Subtitle') + '</span><small>' + (t.language || '').toUpperCase() + '</small>';
        item.addEventListener('click', function () {
          r.setTextTrackVisibility(true);
          r.selectTextTrack(t);
          ae();
          N();
          wToast('تم تفعيل الترجمة');
        });
        listEl.appendChild(item);
      });
    }

    function Ie() {
      const res = n.videoWidth ? (n.videoWidth + '\u00d7' + n.videoHeight) : '\u2014';
      const range = E();
      const lat = range.isLive && range.end > range.start ? Math.max(0, range.end - n.currentTime) : 0;
      const buf = ne();
      let bw = 0;
      let drmScheme = 'بدون DRM';

      if (r) {
        const st = r.getStats();
        bw = st.streamBandwidth || st.estimatedBandwidth || 0;
        const di = r.getDrmInfo();
        if (di && di.keySystem) drmScheme = di.keySystem;
      }

      u('statResolution').textContent = res;
      u('statBitrate').textContent = Ee(bw);
      u('statLatency').textContent = range.isLive ? lat.toFixed(1) + 's' : 'VOD';
      u('statBuffer').textContent = buf.toFixed(1) + 's';
      if (u('statTransport')) {
        u('statTransport').textContent = H && H.mode === 'p2p'
          ? 'P2P ' + (H.peers || 0) + ' peers'
          : 'HTTP/HLS +' + Math.round(U()) + 's';
      }
      u('statDrm').textContent = drmScheme;
      u('statFormat').textContent = te(V || cfg.streamUrl || '');

      if (!g.classList.contains('has-error') && !g.classList.contains('is-empty')) {
        if (buf < 1.2 && !n.paused) {
          v('تخزين منخفض', 'warn');
        } else if (n.readyState >= 3) {
          v(H && H.mode === 'p2p' ? 'بث مستقر \u2022 P2P' : 'بث مستقر', 'good');
        }
      }
    }

    function de(drmCfg) {
      const out = {};
      if (!drmCfg) return out;
      if (drmCfg.clearKeys && Object.keys(drmCfg.clearKeys).length) out.clearKeys = drmCfg.clearKeys;
      if (drmCfg.licenseServers && Object.keys(drmCfg.licenseServers).length) out.servers = drmCfg.licenseServers;
      return out;
    }

    function ce(player) {
      const headers = Object.assign({}, cfg.requestHeaders || {}, (cfg.drm && cfg.drm.headers) || {});
      const withCreds = Boolean(cfg.withCredentials || (cfg.drm && cfg.drm.withCredentials));
      const neEng = player.getNetworkingEngine();
      if (!neEng) return;
      neEng.clearAllRequestFilters();
      neEng.registerRequestFilter(function (type, req) {
        req.allowCrossSiteCredentials = withCreds;
        Object.entries(headers).forEach(function (entry) {
          if (entry[1] !== undefined && entry[1] !== null && entry[1] !== '') {
            req.headers[entry[0]] = String(entry[1]);
          }
        });
      });
    }

    function ue() {
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      const dl = Number((conn && conn.downlink) || 0);
      const saveData = Boolean(conn && conn.saveData);
      if (saveData || (dl > 0 && dl <= 2.5)) {
        return { defaultBandwidthEstimate: 650000, maxHeight: 720, maxBandwidth: 2600000 };
      }
      if (dl > 0 && dl <= 5) {
        return { defaultBandwidthEstimate: 1100000, maxHeight: 1080, maxBandwidth: 4800000 };
      }
      return { defaultBandwidthEstimate: 1600000, maxHeight: Infinity, maxBandwidth: Infinity };
    }

    async function fe() {
      if (r) {
        try { await r.destroy(); } catch (e) {}
        r = null;
      }
      n.removeAttribute('src');
      n.load();
    }

    async function me() {
      try {
        await n.play();
      } catch (e) {
        if (!n.muted) {
          n.muted = true;
          se();
          try {
            await n.play();
            wToast('بدأ التشغيل بدون صوت تلقائياً \u2014 اضغط الصوت للتفعيل');
            return;
          } catch (err) {}
        }
        ie();
        c(false);
      }
    }

    async function B(url, isBackup) {
      const streamUrl = (url || cfg.streamUrl || '').trim();
      V = streamUrl;
      A(false);

      if (!streamUrl) {
        await fe();
        re(true);
        return;
      }

      re(false);
      g.classList.remove('has-frames');
      c(true, 'جاري تجهيز البث', 'نتصل بالمصدر ونضبط أفضل جودة متاحة');
      v('جاري الاتصال...', 'warn');

      await fe();
      if (destroyed) return;

      n.muted = Boolean(cfg.muted);
      se();

      try {
        u('statsEngine').textContent = 'HLS Engine';
        r = new AdapterPlayer(n);
        ce(r);
        const netProfile = ue();
        const safeDelay = Math.max(12, Number(cfg.liveEdgeDelaySeconds) || 18);

        r.configure({
          drm: de(cfg.drm),
          abr: {
            enabled: true,
            defaultBandwidthEstimate: netProfile.defaultBandwidthEstimate,
            switchInterval: 6,
            bandwidthUpgradeTarget: 0.72,
            bandwidthDowngradeTarget: 0.9,
            restrictions: {
              maxHeight: netProfile.maxHeight,
              maxBandwidth: netProfile.maxBandwidth
            }
          },
          streaming: {
            lowLatencyMode: false,
            bufferingGoal: 28,
            rebufferingGoal: 4.5,
            bufferBehind: 36,
            safeSeekOffset: 6,
            stallEnabled: true,
            stallThreshold: 1.5,
            stallSkip: 0.25,
            retryParameters: {
              maxAttempts: 6,
              baseDelay: 700,
              backoffFactor: 1.8,
              fuzzFactor: 0.3,
              timeout: 15000
            }
          },
          manifest: {
            defaultPresentationDelay: safeDelay,
            availabilityWindowOverride: 240,
            dash: { ignoreMinBufferTime: true, autoCorrectDrift: true },
            hls: { ignoreManifestProgramDateTime: false, liveSegmentsDelay: Math.max(6, Number(cfg.hlsLiveSegmentsDelay) || 9) }
          }
        });

        r.addEventListener('buffering', function (evt) {
          c(Boolean(evt.buffering), 'جاري موازنة البث', 'نحافظ على استقرار المشاهدة');
        });
        r.addEventListener('adaptation', M);
        r.addEventListener('trackschanged', function () { M(); oe(); ae(); });
        r.addEventListener('variantchanged', M);
        r.addEventListener('error', function (evt) {
          he((evt && evt.detail) || evt, isBackup);
        });

        await r.load(streamUrl);
        if (destroyed) return;
        M();
        oe();
        ae();
        R(true);
        if (I) await me();
      } catch (err) {
        if (!destroyed) he(err, isBackup);
      }
    }

    function he(err, isBackup) {
      console.error('Player error:', err);
      if (!isBackup && cfg.backupStreamUrl && cfg.backupStreamUrl !== V) {
        wToast('جاري التحويل إلى الرابط الاحتياطي...');
        B(cfg.backupStreamUrl, true);
        return;
      }
      const code = err && err.code ? (' (Code: ' + err.code + ')') : '';
      A(true, 'تعذر تشغيل البث المباشر', 'تأكد من أن الرابط يعمل ويدعم CORS أو جرّب سيرفراً آخر من الأعلى.' + code);
    }

    function K() {
      if (g.classList.contains('is-empty')) return;
      if (g.classList.contains('has-error')) {
        B(V || cfg.streamUrl);
        return;
      }
      if (n.paused) {
        me();
      } else {
        n.pause();
      }
      P();
    }

    function W(deltaSec) {
      const range = E();
      if (range.end <= range.start) return;
      const nextTime = clamp(n.currentTime + deltaSec, range.start, Math.max(range.start, range.end - 1));
      n.currentTime = nextTime;
      if (r) r.userSeekedBehind = (range.end - nextTime) > (U() + 6);
      const fbEl = deltaSec > 0 ? u('tapRight') : u('tapLeft');
      fbEl.classList.add('is-active');
      setTimeout(function () { fbEl.classList.remove('is-active'); }, 420);
      q();
      P();
    }

    async function J() {
      try {
        if (d.fullscreenElement || d.webkitFullscreenElement) {
          if (d.exitFullscreen) await d.exitFullscreen();
          else if (d.webkitExitFullscreen) d.webkitExitFullscreen();
          if (screen.orientation && screen.orientation.unlock) {
            try { screen.orientation.unlock(); } catch (e) {}
          }
        } else {
          if (g.requestFullscreen) await g.requestFullscreen();
          else if (g.webkitRequestFullscreen) g.webkitRequestFullscreen();
          else if (n.webkitEnterFullscreen) n.webkitEnterFullscreen();
          if (screen.orientation && screen.orientation.lock) {
            try { await screen.orientation.lock('landscape'); } catch (e) {}
          }
        }
      } catch (e) {}
      P();
    }

    async function Se() {
      try {
        if (d.pictureInPictureElement) {
          await d.exitPictureInPicture();
        } else if (d.pictureInPictureEnabled && !n.disablePictureInPicture) {
          await n.requestPictureInPicture();
        } else if (typeof n.webkitSetPresentationMode === 'function') {
          const mode = n.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
          n.webkitSetPresentationMode(mode);
        }
      } catch (e) {}
    }

    function xe() {
      const pipBtn = u('pipButton');
      const airplayBtn = u('airplayButton');
      const castBtn = u('castButton');

      if ((d.pictureInPictureEnabled && !n.disablePictureInPicture) || typeof n.webkitSetPresentationMode === 'function') {
        pipBtn.classList.remove('is-hidden');
      }
      if (typeof w.WebKitPlaybackTargetAvailabilityEvent !== 'undefined' && typeof n.webkitShowPlaybackTargetPicker === 'function') {
        n.addEventListener('webkitplaybacktargetavailabilitychanged', function (evt) {
          airplayBtn.classList.toggle('is-hidden', evt.availability !== 'available');
        });
      }
      if ('remote' in n && n.remote && typeof n.remote.watchAvailability === 'function') {
        n.remote.watchAvailability(function (avail) {
          castBtn.classList.toggle('is-hidden', !avail);
        }).catch(function () {
          castBtn.classList.remove('is-hidden');
        });
      }
    }

    async function G() {
      try {
        if ('wakeLock' in navigator && !n.paused && !Z) {
          Z = await navigator.wakeLock.request('screen');
          Z.addEventListener('release', function () { Z = null; });
        }
      } catch (e) {}
    }

    async function X_release() {
      try {
        if (Z) {
          await Z.release();
          Z = null;
        }
      } catch (e) {}
    }

    function Ce() {
      var siteCfg = w.ONSIDE_CONFIG || {};
      var rm = u('rightsMark'), rn = u('rightsName');
      if (rm) rm.textContent = (siteCfg.SITE_BRAND_EN ? String(siteCfg.SITE_BRAND_EN).slice(0, 2).toUpperCase() : 'ON') + '+';
      if (rn) rn.textContent = siteCfg.SITE_NAME || 'ويكد لايف';
      u('posterTitle').textContent = cfg.title || 'البث المباشر';
      u('posterSubtitle').textContent = cfg.subtitle || 'مشاهدة مباشرة بجودة متكيفة';
      u('badgeText').textContent = cfg.badgeText || 'مباشر الآن';
      if (cfg.poster) {
        n.poster = cfg.poster;
        u('visualPoster').style.backgroundImage =
          'linear-gradient(180deg, rgba(4,7,14,.25), rgba(4,7,14,.88)), url("' + cfg.poster + '")';
        u('visualPoster').style.backgroundSize = 'cover';
        u('visualPoster').style.backgroundPosition = 'center';
      }
    }

    const onDocClick = function (evt) {
      if (!evt.target.closest('.player-menu, .stats-panel, #qualityButton, #audioButton, #captionsButton, #latencyButton, #statsButton')) {
        N();
      }
    };

    const onKeyDown = function (evt) {
      if (!d.body.contains(hostEl)) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((evt.target && evt.target.tagName) || '')) return;
      if (evt.code === 'Space' || evt.key === 'k' || evt.key === 'K') {
        evt.preventDefault();
        K();
      } else if (evt.key === 'm' || evt.key === 'M') {
        evt.preventDefault();
        n.muted = !n.muted;
        se();
      } else if (evt.key === 'f' || evt.key === 'F') {
        evt.preventDefault();
        J();
      } else if (evt.key === 'v' || evt.key === 'V') {
        evt.preventDefault();
        Le();
      } else if (evt.key === 'l' || evt.key === 'L') {
        evt.preventDefault();
        R(false);
      } else if (evt.key === 'c' || evt.key === 'C') {
        evt.preventDefault();
        if (!u('captionsButton').classList.contains('is-hidden')) O(Ae);
      } else if (evt.key === 'ArrowRight') {
        evt.preventDefault();
        W(10);
      } else if (evt.key === 'ArrowLeft') {
        evt.preventDefault();
        W(-10);
      }
    };

    const onVisibilityChange = function () {
      if (!d.hidden && !n.paused) G();
    };

    function ke() {
      u('playButton').addEventListener('click', K);
      u('bigPlayButton').addEventListener('click', K);
      u('retryButton').addEventListener('click', function () { B(V || cfg.streamUrl); });

      u('muteButton').addEventListener('click', function () {
        n.muted = !n.muted;
        if (!n.muted && n.volume === 0) n.volume = 0.7;
        se();
        P();
      });

      u('volumeRange').addEventListener('input', function (evt) {
        const val = Number(evt.target.value);
        n.volume = clamp(val, 0, 1);
        n.muted = val === 0;
        se();
        P();
      });

      u('seekRange').addEventListener('input', function (evt) {
        _e = true;
        const range = E();
        const span = Math.max(0, range.end - range.start);
        if (span > 0) {
          const ratio = Number(evt.target.value) / 1000;
          u('timelinePlayed').style.width = (ratio * 100).toFixed(2) + '%';
        }
      });

      u('seekRange').addEventListener('change', function (evt) {
        const range = E();
        const span = Math.max(0, range.end - range.start);
        if (span > 0) {
          const ratio = Number(evt.target.value) / 1000;
          const nextTime = range.start + span * ratio;
          n.currentTime = nextTime;
          if (r) r.userSeekedBehind = (range.end - nextTime) > (U() + 6);
        }
        _e = false;
        q();
        P();
      });

      u('liveEdgeButton').addEventListener('click', function () { R(false); });
      u('qualityButton').addEventListener('click', function () { O(pe); });
      u('audioButton').addEventListener('click', function () { O(ge); });
      u('captionsButton').addEventListener('click', function () { O(Ae); });
      u('latencyButton').addEventListener('click', function () { O(we); });
      u('statsButton').addEventListener('click', function () { O(ve); });
      u('fitButton').addEventListener('click', Le);
      u('fullscreenButton').addEventListener('click', J);
      u('pipButton').addEventListener('click', Se);

      u('airplayButton').addEventListener('click', function () {
        if (typeof n.webkitShowPlaybackTargetPicker === 'function') n.webkitShowPlaybackTargetPicker();
      });

      u('castButton').addEventListener('click', function () {
        if (n.remote && typeof n.remote.prompt === 'function') {
          n.remote.prompt().catch(function () {});
        }
      });

      we.querySelectorAll('[data-latency]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          D = Number(btn.dataset.latency || 0);
          we.querySelectorAll('[data-latency]').forEach(function (x) {
            x.classList.toggle('is-active', x === btn);
          });
          u('latencyBadge').textContent = D === 0 ? 'LIVE' : ('-' + D + 's');
          N();
          R(false);
        });
      });

      g.addEventListener('mousemove', P, { passive: true });
      g.addEventListener('touchstart', P, { passive: true });

      g.addEventListener('click', function (evt) {
        if (evt.target.closest('.controls-layer, .player-menu, .stats-panel, .state-card, .big-play')) return;
        const now = Date.now();
        const rect = g.getBoundingClientRect();
        const relX = (evt.clientX - rect.left) / Math.max(1, rect.width);

        if (now - Ve < 280) {
          if (relX > 0.62) W(10);
          else if (relX < 0.38) W(-10);
          else J();
          Ve = 0;
          return;
        }
        Ve = now;
        N();
        if (w.matchMedia('(pointer: coarse)').matches) {
          if (g.classList.contains('controls-visible')) {
            g.classList.remove('controls-visible');
            _.classList.remove('is-visible');
          } else {
            P();
          }
        } else {
          K();
        }
      });

      d.addEventListener('click', onDocClick);
      d.addEventListener('keydown', onKeyDown);

      n.addEventListener('loadeddata', function () {
        g.classList.add('has-frames');
        c(false);
        M();
        oe();
        ae();
        q();
      });

      n.addEventListener('playing', function () {
        ee = true;
        g.classList.add('has-frames');
        c(false);
        ie();
        v('بث مستقر', 'good');
        G();
        P();
      });

      n.addEventListener('pause', function () {
        ie();
        X_release();
        P();
      });

      n.addEventListener('waiting', function () {
        c(true, 'جاري استعادة البث', 'نوازن الدقة لتفادي التقطيع');
        v('جاري التخزين...', 'warn');
      });

      n.addEventListener('timeupdate', q);
      n.addEventListener('progress', q);
      n.addEventListener('volumechange', se);

      d.addEventListener('visibilitychange', onVisibilityChange);
    }

    Ce();
    be(S, false);
    xe();
    ke();
    ie();
    se();

    Y = setInterval(function () {
      q();
      Ie();
    }, 1000);

    B(cfg.streamUrl);

    hostEl._opCleanup = function () {
      destroyed = true;
      clearInterval(Y);
      clearTimeout(Q);
      clearTimeout($);
      d.removeEventListener('click', onDocClick);
      d.removeEventListener('keydown', onKeyDown);
      d.removeEventListener('visibilitychange', onVisibilityChange);
      X_release();
      if (r) {
        try { r.destroy(); } catch (e) {}
        r = null;
      }
      try {
        n.pause();
        n.removeAttribute('src');
        n.load();
      } catch (e) {}
    };

    return {
      loadStream: function (url, extraCfg) {
        if (extraCfg && typeof extraCfg === 'object') {
          Object.assign(cfg, extraCfg);
          Ce();
        }
        return B(url);
      },
      seekToLiveEdge: function () { return R(false); },
      setVideoFit: function (mode) { return be(mode, true); },
      getVideoElement: function () { return n; },
      destroy: function () { destroy(hostEl); }
    };
  }

  function destroy(hostEl) {
    if (!hostEl) return;
    if (typeof hostEl._opCleanup === 'function') {
      try { hostEl._opCleanup(); } catch (e) {}
      hostEl._opCleanup = null;
    }
  }

  w.OnsidePlayer = { mount: mount, destroy: destroy };
})(window, document);
