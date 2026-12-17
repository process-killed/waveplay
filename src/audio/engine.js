// WavePlay — audio engine: dual-element playback + Web Audio graph
// (EQ / balance / mono / 3D-8D spatial / analyser).
//
// Element output stays the source of truth so playback never depends on the
// graph being available. Two elements exist because a MediaElementSource from a
// cross-origin file without CORS headers outputs silence — so CORS-capable
// playback runs through `fx`, and everything else through `plain` (direct).

const EQ_FREQS = {
  5: [60, 250, 1000, 4000, 12000],
  10: [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000],
  15: [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000],
};

export const bandFrequencies = (count) => EQ_FREQS[count] || EQ_FREQS[10];

const ERROR_TEXT = {
  1: { code: "aborted", title: "Playback was aborted", hint: "The load was cancelled before it finished. Try again." },
  2: { code: "network", title: "Network error", hint: "The audio could not be downloaded. Check your connection, then retry." },
  3: { code: "decode", title: "This file could not be decoded", hint: "The file may be damaged, or the codec is not supported by this browser." },
  4: { code: "unsupported", title: "Format not supported by this browser", hint: "Try an MP3, WAV, OGG or M4A file, or open the link in a different browser." },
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
    this.userVolume = 0.85;
    this._fadeTimer = null;
    this._rate = 1;
    this._loadId = 0;
    this._orbitTimer = null;
    this._orbitAngle = 0;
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
    el.addEventListener("playing", () => { emit("playing"); this._startOrbit(); });
    el.addEventListener("pause", () => { emit("pause"); this._stopOrbit(); });
    el.addEventListener("waiting", () => emit("waiting"));
    el.addEventListener("canplay", () => emit("canplay"));
    el.addEventListener("ended", () => { emit("ended"); this._stopOrbit(); });
    el.addEventListener("ratechange", () => emit("ratechange", { rate: el.playbackRate }));
    el.addEventListener("volumechange", () => emit("volumechange", { volume: el.volume, muted: el.muted }));
    el.addEventListener("error", () => {
      if (el !== this.active) return;
      const code = el.error && el.error.code ? el.error.code : 2;
      emit("error", { ...(ERROR_TEXT[code] || ERROR_TEXT[2]), rawCode: code });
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
  get canUseFx() { return this.mode === "fx"; }
  get analyser() { return this.nodes ? this.nodes.analyser : null; }
  get hasFxGraph() { return !!this.nodes; }
  get eqActive() {
    return !!(this.nodes && this.nodes.bands.length && this.nodes.bands.some((b) => Math.abs(b.gain.value) > 0.01));
  }
  get spatialActive() { return !!(this.spatial && this.spatial.enabled); }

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

  _loadInto(el, src, { startAt = 0, autoplay = false } = {}) {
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

  /**
   * Load a source.
   * corsOk: true → CORS element, false → plain element, "auto" → try CORS first
   * and fall back (maximises EQ/visualizer/3D availability).
   */
  async load({ src, corsOk = true, startAt = 0, autoplay = false } = {}) {
    const id = ++this._loadId;
    if (this.hls) { try { this.hls.destroy(); } catch { /* ignore */ } this.hls = null; }

    let ok = false;
    if (corsOk === false) {
      this._resetFor(this.plain);
      ok = await this._loadInto(this.plain, src);
      if (!ok && id === this._loadId) {
        this._resetFor(this.fx);
        ok = await this._loadInto(this.fx, src);
      }
    } else if (corsOk === "auto") {
      this._resetFor(this.fx);
      ok = await this._loadInto(this.fx, src);
      if (!ok && id === this._loadId) {
        this._resetFor(this.plain);
        ok = await this._loadInto(this.plain, src);
      }
    } else {
      this._resetFor(this.fx);
      ok = await this._loadInto(this.fx, src);
    }
    if (id !== this._loadId) return false;
    if (!ok) return false;

    const dur = this.duration;
    if (startAt > 0 && Number.isFinite(startAt) && (!dur || startAt < dur)) {
      try { this.active.currentTime = startAt; } catch { /* not seekable yet */ }
    }
    this.dispatchEvent(new CustomEvent("sourcechange", { detail: { mode: this.mode } }));
    if (autoplay) await this.play().catch(() => {});
    return true;
  }

  /** Prepare the CORS element for an external stream (HLS via MSE). */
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

  async play() {
    if (this.mode === "fx") await this.ensureGraph();
    if (this.ctx && this.ctx.state === "suspended") {
      try { await this.ctx.resume(); } catch { /* ignore */ }
    }
    this.stopFade();
    this.el.volume = this.userVolume;
    try {
      await this.el.play();
      this._startOrbit();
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

  /* ---------------- fades ---------------- */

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

  /* ---------------- web audio graph ---------------- */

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
      this.ctx = new AC();
      const source = this.ctx.createMediaElementSource(this.fx);
      const preamp = this.ctx.createGain();
      const master = this.ctx.createGain();
      const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      const mono = this.ctx.createGain();
      mono.channelCount = 1;
      mono.channelCountMode = "explicit";
      mono.channelInterpretation = "speakers";
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.8;

      this.nodes = { source, preamp, master, panner, mono, analyser, bands: [], connected: false, spatialIn: null };
      this._buildSpatial();
      this._connectChain(false);
      if (this.ctx.state === "suspended") { try { await this.ctx.resume(); } catch { /* ignore */ } }
      return true;
    } catch {
      this.nodes = null;
      return false;
    }
  }

  _buildSpatial() {
    const ctx = this.ctx;
    if (!ctx) return;
    const input = ctx.createGain();
    const panner = ctx.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = 1;
    panner.maxDistance = 24;
    panner.rolloffFactor = 0.6;
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = this._impulse(2.4, 2.6);
    const wetSend = ctx.createGain();
    dry.gain.value = 1;
    wet.gain.value = 0;
    wetSend.gain.value = 1;
    this.spatial = {
      enabled: false, input, panner, dry, wet, wetSend, convolver,
      preset: "8d", speed: 0.12, radius: 2.2, height: 0, angle: 0, depth: 1,
    };
    this._setPannerPos(0, 0, -2.2);
  }

  /** Short synthetic impulse response for the room/reverb effect. */
  _impulse(seconds = 2.4, decay = 2.6) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * seconds));
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
      }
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

  _connectChain(useEq) {
    const n = this.nodes;
    if (!n) return;
    const cut = (node) => { try { node.disconnect(); } catch { /* ignore */ } };
    cut(n.source); cut(n.preamp); cut(n.mono); cut(n.analyser); cut(n.master);
    if (n.panner) cut(n.panner);
    n.bands.forEach(cut);

    n.source.connect(n.preamp);
    let tail = n.preamp;
    if (useEq && n.bands.length) {
      n.bands.forEach((band) => { tail.connect(band); tail = band; });
    }
    if (n.panner) { tail.connect(n.panner); tail = n.panner; }
    tail.connect(n.mono);

    if (this.spatial && this.spatial.enabled) {
      const s = this.spatial;
      cut(s.input); cut(s.panner); cut(s.dry); cut(s.wet); cut(s.convolver); cut(s.wetSend);
      n.mono.connect(s.input);
      s.input.connect(s.panner);
      s.panner.connect(s.dry);
      s.panner.connect(s.wetSend);
      s.wetSend.connect(s.convolver);
      s.convolver.connect(s.wet);
      s.dry.connect(n.analyser);
      s.wet.connect(n.analyser);
    } else {
      n.mono.connect(n.analyser);
    }
    n.analyser.connect(n.master);
    n.master.connect(this.ctx.destination);
    n.connected = true;
    n.master.gain.value = 1;
  }

  setEqBandCount(count) {
    if (!this.nodes) return;
    const n = this.nodes;
    n.bands.forEach((b) => { try { b.disconnect(); } catch { /* ignore */ } });
    const freqs = bandFrequencies(count);
    n.bands = freqs.map((f, i) => {
      const b = this.ctx.createBiquadFilter();
      const last = i === freqs.length - 1;
      b.type = i === 0 ? "lowshelf" : last ? "highshelf" : "peaking";
      b.frequency.value = f;
      b.Q.value = 1.1;
      b.gain.value = 0;
      return b;
    });
    this._connectChain(true);
  }

  setEq(gains = [], preampDb = 0, bypass = false) {
    if (!this.nodes) return;
    const n = this.nodes;
    if (!n.bands.length) this.setEqBandCount(gains.length || 10);
    n.preamp.gain.value = bypass ? 1 : 10 ** (preampDb / 20);
    n.bands.forEach((band, i) => {
      const db = bypass ? 0 : Number(gains[i] || 0);
      band.gain.value = Math.max(-24, Math.min(24, db));
    });
    this._connectChain(!bypass);
  }

  setBalance(value) {
    if (!this.nodes || !this.nodes.panner) return;
    this.nodes.panner.pan.value = Math.max(-1, Math.min(1, Number(value) || 0));
  }

  setMono(on) {
    if (!this.nodes) return;
    this.nodes.mono.channelCount = on ? 1 : 2;
  }

  /* ---------------- 3D / 8D spatial ---------------- */

  /** opts: {enabled, preset, speed (rotations/sec), radius, height, wet} */
  setSpatial(opts = {}) {
    if (!this.spatial) return false;
    const s = this.spatial;
    if (opts.preset !== undefined) s.preset = opts.preset;
    if (opts.speed !== undefined) s.speed = Number(opts.speed);
    if (opts.radius !== undefined) s.radius = Number(opts.radius);
    if (opts.height !== undefined) s.height = Number(opts.height);
    if (opts.wet !== undefined) s.wet.gain.value = Math.max(0, Math.min(1, Number(opts.wet)));
    if (opts.enabled !== undefined) s.enabled = !!opts.enabled;
    this._connectChain(this.nodes && this.nodes.bands.length > 0);
    if (s.enabled) { this._applySpatialPreset(); this._startOrbit(); }
    else this._stopOrbit();
    return s.enabled;
  }

  _applySpatialPreset() {
    const s = this.spatial;
    if (!s) return;
    switch (s.preset) {
      case "8d": s.speed = 0.09; s.radius = 2.4; s.height = 0; s.wet.gain.value = 0.18; break;
      case "8d-fast": s.speed = 0.22; s.radius = 3.0; s.height = 0; s.wet.gain.value = 0.14; break;
      case "3d-wide": s.speed = 0; s.radius = 4.0; s.height = 0; s.wet.gain.value = 0.1; s.angle = Math.PI / 2; break;
      case "front": s.speed = 0; s.radius = 1.6; s.height = 0; s.wet.gain.value = 0.05; s.angle = 0; break;
      case "hall": s.speed = 0.03; s.radius = 3.2; s.height = 1.2; s.wet.gain.value = 0.42; break;
      case "orbit-reverb": s.speed = 0.14; s.radius = 3.4; s.height = 0.6; s.wet.gain.value = 0.3; break;
      default: s.speed = 0; s.radius = 2.2; s.height = 0; s.wet.gain.value = 0; break;
    }
    if (!s.speed) this._setPannerPos(Math.sin(s.angle) * s.radius, s.height, -Math.cos(s.angle) * s.radius);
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

  /** Short noise/tone burst so users can hear EQ and spatial changes. */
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
    noiseGain.gain.value = 0.12;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.28, now + 0.15);
    g.gain.setValueAtTime(0.28, now + seconds - 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.linearRampToValueAtTime(880, now + seconds * 0.8);
    osc.connect(g);
    noise.connect(noiseGain);
    noiseGain.connect(g);
    const target = this.nodes.preamp;
    g.connect(target);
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
