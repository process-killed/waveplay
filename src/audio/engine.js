// WavePlay — audio engine.
//
// The Web Audio graph is built ONCE and never rewired: every stage has a dry /
// wet pair of gains, so switching effects is a short parameter ramp instead of
// a disconnect/reconnect (which is what used to click and crackle).
//
//   source → preamp → [15 biquads] → eqOut
//        → loDry ────────────────┐
//        → loIn → shaper → tone → loWet ─→ loSum
//        → spDry ────────────────┐
//        → spIn → panner → spWet ─→ spSum
//        → dry → analyser
//        → wetSend → convolver → wet → analyser
//   analyser → master → destination

const EQ_FREQS = {
  5: [60, 250, 1000, 4000, 12000],
  10: [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000],
  15: [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000],
};

export const bandFrequencies = (count) => EQ_FREQS[count] || EQ_FREQS[10];

export const REVERB_PRESETS = {
  off: { label: "Off", seconds: 0 },
  room: { label: "Room", seconds: 0.9 },
  plate: { label: "Plate", seconds: 1.6 },
  hall: { label: "Hall", seconds: 2.8 },
  cathedral: { label: "Cathedral", seconds: 4.2 },
};

const MAX_BANDS = 15;

const ERROR_TEXT = {
  1: { code: "aborted", title: "Playback was aborted", hint: "The load was cancelled before it finished. Try again." },
  2: { code: "network", title: "Network error", hint: "The audio could not be downloaded. Check your connection, then retry." },
  3: { code: "decode", title: "This file could not be decoded", hint: "The file may be damaged, or the codec is not supported by this browser." },
  4: { code: "unsupported", title: "The server refused to send playable audio", hint: "The link may be an HTML page, blocked by the host, or in a codec this browser cannot decode. Open the link in a new tab to check." },
};

export class AudioEngine extends EventTarget {
  constructor() {
    super();
    this.fx = new Audio();
    this.fx.crossOrigin = "anonymous";
    this.plain = new Audio();
    for (const el of [this.fx, this.plain]) {
      el.preload = "metadata";
      el.setAttribute("playsinline", "");
      this._wire(el);
    }
    this.active = this.fx;
    this.mode = "fx";
    this.ctx = null;
    this.nodes = null;
    this.spatial = null;
    this.lofi = null;
    this.reverb = { preset: "off", wet: 0 };
    this._bandCount = 10;
    this.userVolume = 0.85;
    this._fadeTimer = null;
    this._rate = 1;
    this._loadId = 0;
    this._orbitTimer = null;

    // Any user gesture is a chance to un-suspend the context.
    const kick = () => { if (this.ctx && this.ctx.state !== "running") this.resumeContext(); };
    if (typeof document !== "undefined") {
      document.addEventListener("pointerdown", kick, { passive: true });
      document.addEventListener("keydown", kick);
      document.addEventListener("visibilitychange", () => { if (!document.hidden && !this.paused) kick(); });
      window.addEventListener("pageshow", () => { if (!this.paused) kick(); });
      window.addEventListener("focus", () => { if (!this.paused) kick(); });
    }
  }

  /* ---------------- wiring ---------------- */

  _wire(el) {
    const emit = (type, detail) => {
      if (el !== this.active) return;
      this.dispatchEvent(new CustomEvent(type, { detail }));
    };
    el.addEventListener("timeupdate", () => emit("timeupdate", { currentTime: el.currentTime, duration: el.duration }));
    el.addEventListener("durationchange", () => emit("durationchange", { duration: el.duration }));
    el.addEventListener("loadedmetadata", () => emit("loadedmetadata", { duration: el.duration }));
    el.addEventListener("play", () => { emit("play"); this._startOrbit(); });
    el.addEventListener("playing", () => { emit("playing"); this._startOrbit(); this._setCrackle(this.lofi && this.lofi.enabled && this.lofi.crackle > 0); });
    el.addEventListener("pause", () => { emit("pause"); this._stopOrbit(); this._setCrackle(false); });
    el.addEventListener("waiting", () => emit("waiting"));
    el.addEventListener("canplay", () => emit("canplay"));
    el.addEventListener("ended", () => { emit("ended"); this._stopOrbit(); this._setCrackle(false); });
    el.addEventListener("ratechange", () => emit("ratechange", { rate: el.playbackRate }));
    el.addEventListener("volumechange", () => emit("volumechange", { volume: el.volume, muted: el.muted }));
    el.addEventListener("error", () => {
      if (el !== this.active) return;
      const code = el.error && el.error.code ? el.error.code : 2;
      emit("error", { ...(ERROR_TEXT[code] || ERROR_TEXT[2]), rawCode: code, src: el.currentSrc || el.src });
    });
  }

  /* ---------------- getters ---------------- */

  get el() { return this.active; }
  get currentTime() { return this.active.currentTime || 0; }
  get duration() {
    const d = this.active.duration;
    return Number.isFinite(d) ? d : 0;
  }
  get isLive() {
    const d = this.active.duration;
    return d === Infinity || (Number.isFinite(d) && d === 0 && this.active.readyState >= 2);
  }
  get paused() { return this.active.paused; }
  get buffered() {
    try {
      const b = this.active.buffered;
      return b.length ? b.end(b.length - 1) : 0;
    } catch { return 0; }
  }
  /** False when the host sends no Accept-Ranges: writing currentTime would restart the file. */
  get isSeekable() {
    try {
      const s = this.active.seekable;
      return s.length > 0 && s.end(s.length - 1) > 0;
    } catch { return false; }
  }
  get canUseFx() { return this.mode === "fx"; }
  get analyser() { return this.nodes ? this.nodes.analyser : null; }
  get hasFxGraph() { return !!this.nodes; }
  get eqActive() {
    return !!(this.nodes && this.nodes.bands.slice(0, this._bandCount).some((b) => Math.abs(b.gain.value) > 0.01));
  }
  get spatialActive() { return !!(this.spatial && this.spatial.enabled); }
  get effectsActive() {
    return !!((this.lofi && this.lofi.enabled) || (this.reverb.preset !== "off" && this.reverb.wet > 0));
  }

  static canPlay(type) {
    const probe = document.createElement("audio");
    return !!probe.canPlayType(type);
  }

  /* ---------------- loading ---------------- */

  _resetFor(el) {
    this.stopFade();
    const other = el === this.fx ? this.plain : this.fx;
    try { other.pause(); } catch { /* ignore */ }
    if (this.active !== el) { try { this.active.pause(); } catch { /* ignore */ } }
    this.active = el;
    this.mode = el === this.fx ? "fx" : "plain";
    el.pause();
    el.playbackRate = this._rate;
    el.volume = this.userVolume;
  }

  _loadInto(el, src) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        el.removeEventListener("loadedmetadata", onMeta);
        el.removeEventListener("error", onErr);
        resolve(ok);
      };
      const onMeta = () => finish(true);
      const onErr = () => finish(false);
      const timer = setTimeout(() => finish(el.readyState >= 1), 20000);
      el.addEventListener("loadedmetadata", onMeta, { once: true });
      el.addEventListener("error", onErr, { once: true });
      el.src = src;
      try { el.load(); } catch { finish(false); }
    });
  }

  async load({ src, corsOk = true, startAt = 0, autoplay = false } = {}) {
    const id = ++this._loadId;
    if (this.hls) { try { this.hls.destroy(); } catch { /* ignore */ } this.hls = null; }

    let ok = false;
    const tryPair = async (first, second) => {
      this._resetFor(first);
      ok = await this._loadInto(first, src);
      if (!ok && second && id === this._loadId) {
        this._resetFor(second);
        ok = await this._loadInto(second, src);
      }
    };
    if (corsOk === false) await tryPair(this.plain, this.fx);
    else await tryPair(this.fx, this.plain);

    if (id !== this._loadId) return false;
    if (!ok) {
      const code = (this.active.error && this.active.error.code) || 4;
      this.dispatchEvent(new CustomEvent("error", {
        detail: { ...(ERROR_TEXT[code] || ERROR_TEXT[4]), rawCode: code, src, bothFailed: true },
      }));
      return false;
    }

    const dur = this.duration;
    if (startAt > 0 && Number.isFinite(startAt) && (!dur || startAt < dur)) {
      try { this.active.currentTime = startAt; } catch { /* not seekable yet */ }
    }
    this.dispatchEvent(new CustomEvent("sourcechange", { detail: { mode: this.mode } }));
    if (autoplay) await this.play().catch(() => {});
    return true;
  }

  async prepareStream() {
    this.stopFade();
    try { this.plain.pause(); } catch { /* ignore */ }
    if (this.active !== this.fx) { try { this.active.pause(); } catch { /* ignore */ } }
    this.active = this.fx;
    this.mode = "fx";
    this._loadId++;
    this.fx.pause();
    if (this.hls) { try { this.hls.destroy(); } catch { /* ignore */ } this.hls = null; }
    try { this.fx.removeAttribute("src"); this.fx.load(); } catch { /* ignore */ }
    this.dispatchEvent(new CustomEvent("sourcechange", { detail: { mode: "fx" } }));
    return this.fx;
  }

  waitForMetadata(timeout = 20000) {
    const el = this.active;
    return new Promise((resolve) => {
      if (el.readyState >= 1) { resolve(true); return; }
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        el.removeEventListener("loadedmetadata", onMeta);
        el.removeEventListener("error", onErr);
        resolve(ok);
      };
      const onMeta = () => finish(true);
      const onErr = () => finish(false);
      const timer = setTimeout(() => finish(false), timeout);
      el.addEventListener("loadedmetadata", onMeta, { once: true });
      el.addEventListener("error", onErr, { once: true });
    });
  }

  setActiveHls(hls) { this.hls = hls; }

  /* ---------------- transport ---------------- */

  /** Resume the AudioContext — safe to call at any time. */
  async resumeContext() {
    if (!this.ctx) return false;
    if (this.ctx.state === "running") return true;
    try { await this.ctx.resume(); } catch { /* needs a gesture */ }
    return this.ctx.state === "running";
  }

  async play() {
    // The Web Audio graph is only created when an effect or the analyser needs
    // it — plain playback stays on the element, which is what keeps low-end
    // phones from crackling.
    if (this.nodes) await this.resumeContext();
    // a track that reached its end restarts from the top instead of doing nothing
    const dur = this.duration;
    if (dur > 0 && this.active.currentTime >= dur - 0.05) {
      try { this.active.currentTime = 0; } catch { /* ignore */ }
    }
    this.stopFade();
    this.el.volume = this.userVolume;
    try {
      this.el.preload = "auto";
      await this.el.play();
      await this.resumeContext();
      this._startOrbit();
      this._setCrackle(this.lofi && this.lofi.enabled && this.lofi.crackle > 0);
      return true;
    } catch (err) {
      if (err && err.name === "NotAllowedError") {
        this.dispatchEvent(new CustomEvent("autoplayblocked", { detail: { error: err } }));
      } else if (err && err.name !== "AbortError") {
        this.dispatchEvent(new CustomEvent("error", {
          detail: { code: "play", title: "Playback could not start", hint: "Press play again, or reload the audio source.", error: String(err && err.message || err) },
        }));
      }
      return false;
    }
  }

  pause() {
    try { this.el.pause(); } catch { /* ignore */ }
    this._stopOrbit();
    this._setCrackle(false);
  }

  toggle() { return this.el.paused ? this.play() : (this.pause(), Promise.resolve(false)); }

  seek(seconds) {
    const dur = this.duration;
    if (this.isLive) return this.currentTime;
    const t = Math.max(0, Math.min(seconds, dur || seconds));
    try { this.el.currentTime = t; } catch { /* not seekable */ }
    return t;
  }

  seekBy(delta) { return this.seek(this.currentTime + delta); }

  setVolume(v) {
    this.userVolume = Math.max(0, Math.min(1, Number(v) || 0));
    this.el.volume = this.userVolume;
    this.fx.volume = this.userVolume;
    this.plain.volume = this.userVolume;
  }

  setMuted(muted) {
    this.el.muted = !!muted;
    this.fx.muted = !!muted;
    this.plain.muted = !!muted;
  }

  setRate(rate) {
    this._rate = Math.max(0.25, Math.min(3, Number(rate) || 1));
    this.fx.playbackRate = this._rate;
    this.plain.playbackRate = this._rate;
  }

  get rate() { return this._rate; }

  fadeTo(level, seconds = 0.6) {
    this.stopFade();
    const from = this.el.volume;
    const to = Math.max(0, Math.min(1, level));
    if (seconds <= 0 || !Number.isFinite(seconds)) { this.el.volume = to; return Promise.resolve(); }
    return new Promise((resolve) => {
      const started = performance.now();
      const step = () => {
        const t = Math.min(1, (performance.now() - started) / (seconds * 1000));
        this.el.volume = from + (to - from) * t;
        if (t < 1) this._fadeTimer = requestAnimationFrame(step);
        else { this._fadeTimer = null; resolve(); }
      };
      this._fadeTimer = requestAnimationFrame(step);
    });
  }

  stopFade() {
    if (this._fadeTimer) { cancelAnimationFrame(this._fadeTimer); this._fadeTimer = null; }
  }

  /* ---------------- graph (built once, never rewired) ---------------- */

  _ramp(param, value, time = 0.03) {
    if (!param) return;
    try {
      param.setTargetAtTime(value, this.ctx.currentTime, Math.max(0.005, time / 3));
    } catch {
      try { param.value = value; } catch { /* ignore */ }
    }
  }

  async ensureGraph() {
    if (this.nodes) {
      if (this.ctx && this.ctx.state === "suspended") {
        try { await this.ctx.resume(); } catch { /* ignore */ }
      }
      return true;
    }
    if (this.mode !== "fx") return false;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      // 'playback' asks the browser for a larger buffer: fewer underruns/glitches.
      const ctx = new AC({ latencyHint: "playback" });
      this.ctx = ctx;
      const source = ctx.createMediaElementSource(this.fx);
      const preamp = ctx.createGain();
      const eqOut = ctx.createGain();

      const bands = [];
      for (let i = 0; i < MAX_BANDS; i++) {
        const b = ctx.createBiquadFilter();
        b.type = "peaking";
        b.frequency.value = bandFrequencies(15)[i];
        b.Q.value = 1.1;
        b.gain.value = 0;
        bands.push(b);
      }

      /* lo-fi */
      const loDry = ctx.createGain(); loDry.gain.value = 1;
      const loIn = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      shaper.curve = this._crushCurve(0.9);
      shaper.oversample = "2x";            // smooths the quantiser so it does not alias
      const tone = ctx.createBiquadFilter();
      tone.type = "lowpass";
      tone.frequency.value = 12000;
      tone.Q.value = 0.6;
      const smooth = ctx.createBiquadFilter();
      smooth.type = "lowpass";
      smooth.frequency.value = 8500;
      smooth.Q.value = 0.4;
      const loWet = ctx.createGain(); loWet.gain.value = 0;
      const loSum = ctx.createGain();

      /* 3D */
      const spDry = ctx.createGain(); spDry.gain.value = 1;
      const spIn = ctx.createGain();
      const panner = ctx.createPanner();
      panner.panningModel = "HRTF";
      panner.distanceModel = "inverse";
      panner.refDistance = 1;
      panner.maxDistance = 24;
      panner.rolloffFactor = 0.6;
      const spWet = ctx.createGain(); spWet.gain.value = 0;
      const spSum = ctx.createGain();

      /* reverb */
      const dry = ctx.createGain(); dry.gain.value = 1;
      const wetSend = ctx.createGain();
      const convolver = ctx.createConvolver();
      const wet = ctx.createGain(); wet.gain.value = 0;

      const stereo = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = (typeof window !== "undefined" && window.innerWidth < 900) ? 1024 : 2048;
      analyser.smoothingTimeConstant = 0.8;
      const master = ctx.createGain();
      master.gain.value = 0.0001;

      /* ---- connect once ---- */
      source.connect(preamp);
      let tail = preamp;
      bands.forEach((b) => { tail.connect(b); tail = b; });
      tail.connect(eqOut);

      eqOut.connect(loDry); loDry.connect(loSum);
      eqOut.connect(loIn); loIn.connect(shaper); shaper.connect(smooth); smooth.connect(tone); tone.connect(loWet); loWet.connect(loSum);

      loSum.connect(spDry); spDry.connect(spSum);
      loSum.connect(spIn); spIn.connect(panner); panner.connect(spWet); spWet.connect(spSum);

      spSum.connect(dry); dry.connect(analyser);
      spSum.connect(wetSend); wetSend.connect(convolver); convolver.connect(wet); wet.connect(analyser);

      if (stereo) { analyser.connect(stereo); stereo.connect(master); }
      else analyser.connect(master);
      master.connect(ctx.destination);

      this.nodes = {
        source, preamp, bands, eqOut,
        loDry, loIn, shaper, smooth, tone, loWet, loSum,
        spDry, spIn, panner, spWet, spSum,
        dry, wetSend, convolver, wet, analyser, stereo, master,
      };
      this.lofi = { enabled: false, crush: 0.9, tone: 12000, crackle: 0, crackleGain: null, crackleSrc: null };
      this.spatial = { enabled: false, preset: "8d", speed: 0.09, radius: 2.4, height: 0, angle: 0, panner };
      this._setPannerPos(0, 0, -2.4);

      // fade the graph in so attaching it mid-playback does not click
      const now = ctx.currentTime;
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(1, now + 0.06);

      ctx.addEventListener("statechange", () => {
        if (ctx.state !== "running" && !this.active.paused) {
          // Chrome suspends the context on some interruptions; recover on the next tick
          setTimeout(() => { if (!this.active.paused) this.resumeContext(); }, 120);
        }
      });
      if (ctx.state === "suspended") { try { await ctx.resume(); } catch { /* ignore */ } }
      return true;
    } catch {
      this.nodes = null;
      return false;
    }
  }

  _crushCurve(amount = 0.8) {
    // amount 0 = clean, 1 = heavy crush. 48 steps at full crush is clearly audible.
    const a = Math.max(0, Math.min(1, amount));
    const steps = Math.max(2, Math.round(2 + (1 - a) ** 1.8 * 48));
    const n = 4096;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.round(x * steps) / steps;
    }
    return curve;
  }

  _impulse(seconds = 2.4, decay = 2.6) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    // Mono impulse halves convolution cost — inaudible difference on a phone
    // speaker, and it keeps reverb from starving the audio thread.
    const len = Math.max(1, Math.floor(rate * Math.min(seconds, 2.6)));
    const buf = ctx.createBuffer(1, len, rate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
    }
    return buf;
  }

  _setPannerPos(x, y, z) {
    const p = this.spatial && this.spatial.panner;
    if (!p) return;
    if (p.positionX) {
      const t = this.ctx.currentTime;
      p.positionX.setTargetAtTime(x, t, 0.02);
      p.positionY.setTargetAtTime(y, t, 0.02);
      p.positionZ.setTargetAtTime(z, t, 0.02);
    } else if (p.setPosition) {
      p.setPosition(x, y, z);
    }
  }

  /** Configure the fixed 15-band bank for a 5/10/15 layout — no reconnection. */
  setEqBandCount(count) {
    if (!this.nodes) return;
    const n = Math.max(1, Math.min(MAX_BANDS, Number(count) || 10));
    this._bandCount = n;
    const freqs = bandFrequencies(n);
    this.nodes.bands.forEach((b, i) => {
      if (i < n) {
        const last = i === n - 1;
        b.type = i === 0 ? "lowshelf" : last ? "highshelf" : "peaking";
        b.frequency.value = freqs[i];
        b.Q.value = 1.1;
      } else {
        b.type = "peaking";
        b.frequency.value = 18000;
        b.Q.value = 0.7;
        b.gain.value = 0;
      }
    });
  }

  setEq(gains = [], preampDb = 0, bypass = false) {
    if (!this.nodes) return;
    if (gains.length && gains.length !== this._bandCount) this.setEqBandCount(gains.length);
    this._ramp(this.nodes.preamp.gain, bypass ? 1 : 10 ** (preampDb / 20), 0.04);
    this.nodes.bands.forEach((band, i) => {
      const db = bypass || i >= this._bandCount ? 0 : Number(gains[i] || 0);
      this._ramp(band.gain, Math.max(-24, Math.min(24, db)), 0.05);
    });
  }

  setBalance(value) {
    const v = Math.max(-1, Math.min(1, Number(value) || 0));
    this._balance = v;
    if (!this.nodes || !this.nodes.stereo) return;
    this._ramp(this.nodes.stereo.pan, v, 0.05);
  }

  setMono(on) {
    if (!this.nodes) return;
    this.nodes.spSum.channelCount = on ? 1 : 2;
  }

  /* ---------------- lo-fi ---------------- */

  setLoFi({ enabled, crush, tone, crackle } = {}) {
    if (!this.lofi || !this.nodes) return false;
    const l = this.lofi;
    const n = this.nodes;
    if (crush !== undefined && Math.abs(crush - l.crush) > 0.001) {
      l.crush = Math.max(0, Math.min(1, Number(crush)));
      n.shaper.curve = this._crushCurve(l.crush);
    }
    if (tone !== undefined && tone !== l.tone) {
      l.tone = Math.max(400, Math.min(20000, Number(tone)));
      this._ramp(n.tone.frequency, l.tone, 0.06);
    }
    if (crackle !== undefined) l.crackle = Math.max(0, Math.min(1, Number(crackle)));
    if (enabled !== undefined) l.enabled = !!enabled;
    this._ramp(n.loDry.gain, l.enabled ? 0 : 1, 0.05);
    this._ramp(n.loWet.gain, l.enabled ? 1 : 0, 0.05);
    if (l.enabled && l.crackle > 0) this._ensureCrackle();
    this._setCrackle(l.enabled && l.crackle > 0 && !this.paused);
    return l.enabled;
  }

  _ensureCrackle() {
    const ctx = this.ctx;
    const l = this.lofi;
    if (!ctx || !l || l.crackleSrc) return;
    const seconds = 6;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);

    // soft, low-passed hiss (not white noise)
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.965 + white * 0.035;
      data[i] = last * 0.45;
    }
    // sparse, very soft ticks with a short decay envelope
    const gap = () => Math.floor(ctx.sampleRate * (0.18 + Math.random() * 0.55));
    for (let t = gap(); t < len - 400; t += gap()) {
      const amp = 0.05 + Math.random() * 0.07;
      const dur = Math.floor(ctx.sampleRate * 0.003);
      for (let k = 0; k < dur; k++) {
        data[t + k] += amp * Math.exp(-k / (dur * 0.4)) * (Math.random() * 2 - 1);
      }
    }
    // fade the loop edges so the repeat never clicks
    const fade = Math.floor(ctx.sampleRate * 0.03);
    for (let i = 0; i < fade; i++) {
      const g = i / fade;
      data[i] *= g;
      data[len - 1 - i] *= g;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3000;
    lp.Q.value = 0.3;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(lp);
    lp.connect(g);
    g.connect(this.nodes.loSum);
    try { src.start(); } catch { /* ignore */ }
    l.crackleSrc = src;
    l.crackleGain = g;
  }

  _setCrackle(on) {
    const l = this.lofi;
    if (!l || !l.crackleGain) return;
    this._ramp(l.crackleGain.gain, on ? l.crackle * 0.12 : 0, 0.25);
  }

  /* ---------------- reverb ---------------- */

  setReverb({ preset, wet } = {}) {
    if (!this.nodes) return;
    const n = this.nodes;
    if (preset !== undefined) {
      const next = REVERB_PRESETS[preset] ? preset : "off";
      if (next !== this.reverb.preset) {
        this.reverb.preset = next;
        const secs = REVERB_PRESETS[next].seconds;
        n.convolver.buffer = secs > 0 ? this._impulse(secs, 2.4) : null;
      }
    }
    if (wet !== undefined) this.reverb.wet = Math.max(0, Math.min(1, Number(wet)));
    const target = this.reverb.preset === "off" ? 0 : this.reverb.wet;
    this._ramp(n.wet.gain, target, 0.08);
    this._ramp(n.dry.gain, 1, 0.05);
  }

  /* ---------------- 3D / 8D ---------------- */

  setSpatial(opts = {}) {
    if (!this.spatial || !this.nodes) return false;
    const s = this.spatial;
    if (opts.preset !== undefined) s.preset = opts.preset;
    if (opts.speed !== undefined) s.speed = Number(opts.speed);
    if (opts.radius !== undefined) s.radius = Number(opts.radius);
    if (opts.height !== undefined) s.height = Number(opts.height);
    if (opts.enabled !== undefined) s.enabled = !!opts.enabled;
    this._ramp(this.nodes.spDry.gain, s.enabled ? 0 : 1, 0.05);
    this._ramp(this.nodes.spWet.gain, s.enabled ? 1 : 0, 0.05);
    if (s.enabled) {
      this._setPannerPos(Math.sin(s.angle) * s.radius, s.height, -Math.cos(s.angle) * s.radius);
      this._startOrbit();
    } else {
      this._stopOrbit();
    }
    return s.enabled;
  }

  _startOrbit() {
    const s = this.spatial;
    if (!s || !s.enabled || !s.speed || this._orbitTimer) return;
    this._orbitTimer = setInterval(() => {
      if (document.hidden || this.active.paused) return;
      s.angle = (s.angle + s.speed * 0.06 * Math.PI * 2) % (Math.PI * 2);
      this._setPannerPos(Math.sin(s.angle) * s.radius, s.height, -Math.cos(s.angle) * s.radius);
    }, 60);
  }

  _stopOrbit() {
    if (this._orbitTimer) { clearInterval(this._orbitTimer); this._orbitTimer = null; }
  }

  async playTestTone({ seconds = 6 } = {}) {
    const ok = await this.ensureGraph();
    if (!ok) return false;
    if (this.ctx.state === "suspended") { try { await this.ctx.resume(); } catch { /* ignore */ } }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.26, now + 0.15);
    g.gain.setValueAtTime(0.26, now + seconds - 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.linearRampToValueAtTime(880, now + seconds * 0.8);
    osc.connect(g);
    noise.connect(noiseGain);
    noiseGain.connect(g);
    g.connect(this.nodes.preamp);
    osc.start(now); noise.start(now);
    osc.stop(now + seconds); noise.stop(now + seconds);
    return true;
  }

  get sampleRate() { return this.ctx ? this.ctx.sampleRate : 0; }

  dispose() {
    this.stopFade();
    this._stopOrbit();
    try { this.fx.pause(); this.plain.pause(); } catch { /* ignore */ }
    try { this.fx.removeAttribute("src"); this.fx.load(); } catch { /* ignore */ }
    try { this.plain.removeAttribute("src"); this.plain.load(); } catch { /* ignore */ }
    if (this.nodes) {
      try { this.nodes.master.disconnect(); } catch { /* ignore */ }
      this.nodes = null;
    }
    if (this.ctx) { try { this.ctx.close(); } catch { /* ignore */ } this.ctx = null; }
  }
}
