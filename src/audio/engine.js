// WavePlay — audio engine: dual-element playback + optional Web Audio graph
// (EQ / analyser / balance / mono). Element output stays the source of truth so
// playback never depends on the Web Audio graph being available.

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
    this.userVolume = 0.85;
    this._fadeTimer = null;
    this._fadeTarget = null;
    this._rate = 1;
    this._loadId = 0;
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
    el.addEventListener("play", () => emit("play"));
    el.addEventListener("playing", () => emit("playing"));
    el.addEventListener("pause", () => emit("pause"));
    el.addEventListener("waiting", () => emit("waiting"));
    el.addEventListener("canplay", () => emit("canplay"));
    el.addEventListener("ended", () => emit("ended"));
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

  static canPlay(type) {
    const probe = document.createElement("audio");
    return !!probe.canPlayType(type);
  }

  /* ---------------- loading ---------------- */

  /**
   * Load a source. corsOk=true routes through the Web Audio graph (needed for
   * EQ/visualizer); false keeps direct element output so playback still works
   * when the server sends no CORS headers.
   */
  async load({ src, corsOk = true, startAt = 0, autoplay = false, rate = null } = {}) {
    const id = ++this._loadId;
    if (this.hls) { try { this.hls.destroy(); } catch { /* ignore */ } this.hls = null; }
    const el = corsOk ? this.fx : this.plain;
    const other = corsOk ? this.plain : this.fx;
    this.stopFade();
    try { other.pause(); } catch { /* ignore */ }
    if (this.active !== el) {
      try { this.active.pause(); } catch { /* ignore */ }
    }
    this.active = el;
    this.mode = corsOk ? "fx" : "plain";
    el.pause();
    el.playbackRate = rate || this._rate;
    el.volume = this.userVolume;

    const meta = new Promise((resolve) => {
      const done = (ok) => {
        cleanup();
        resolve(ok);
      };
      const onMeta = () => done(true);
      const onErr = () => done(false);
      const timer = setTimeout(() => done(false), 20000);
      function cleanup() {
        clearTimeout(timer);
        el.removeEventListener("loadedmetadata", onMeta);
        el.removeEventListener("error", onErr);
      }
      el.addEventListener("loadedmetadata", onMeta, { once: true });
      el.addEventListener("error", onErr, { once: true });
    });

    el.src = src;
    el.load();

    const ok = await meta;
    if (id !== this._loadId) return false;
    if (!ok) return false;
    if (startAt > 0 && Number.isFinite(startAt) && startAt < (el.duration || Infinity)) {
      try { el.currentTime = startAt; } catch { /* not seekable yet */ }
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

  /** Resolve once the active element has metadata (or failed / timed out). */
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

  /** Attach a decoded blob (local file) — always CORS-safe. */
  async loadBlob(blob, opts = {}) {
    const url = URL.createObjectURL(blob);
    const ok = await this.load({ src: url, corsOk: true, ...opts });
    return { ok, url };
  }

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
  }

  toggle() { return this.el.paused ? this.play() : (this.pause(), Promise.resolve(false)); }

  seek(seconds) {
    const dur = this.duration;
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
    if (this.nodes) this.nodes.master.gain.value = 1;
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
    // pitch preservation is the browser default for HTMLMediaElement playbackRate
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
    if (this.nodes) return true;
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
      const bypassGain = this.ctx.createGain();

      this.nodes = {
        source, preamp, master, panner, mono, analyser, bypassGain,
        bands: [], connected: false,
      };
      this._connectChain(false);
      if (this.ctx.state === "suspended") { try { await this.ctx.resume(); } catch { /* ignore */ } }
      return true;
    } catch {
      this.nodes = null;
      return false;
    }
  }

  _connectChain(useEq) {
    const n = this.nodes;
    if (!n) return;
    try { n.source.disconnect(); } catch { /* ignore */ }
    try { n.preamp.disconnect(); } catch { /* ignore */ }
    try { n.bypassGain.disconnect(); } catch { /* ignore */ }
    try { n.mono.disconnect(); } catch { /* ignore */ }
    if (n.panner) { try { n.panner.disconnect(); } catch { /* ignore */ } }
    n.bands.forEach((b) => { try { b.disconnect(); } catch { /* ignore */ } });

    n.source.connect(n.preamp);
    let tail = n.preamp;
    if (useEq && n.bands.length) {
      n.bands.forEach((band) => { tail.connect(band); tail = band; });
    }
    if (n.panner) { tail.connect(n.panner); tail = n.panner; }
    tail.connect(n.mono);
    n.mono.connect(n.analyser);
    n.analyser.connect(n.master);
    n.master.connect(this.ctx.destination);
    n.connected = true;
    n.master.gain.value = 1;
  }

  /** Create/refresh biquad bands for the given band count. */
  setEqBandCount(count) {
    if (!this.nodes) return;
    const n = this.nodes;
    n.bands.forEach((b) => { try { b.disconnect(); } catch { /* ignore */ } });
    n.bands = bandFrequencies(count).map((f, i) => {
      const b = this.ctx.createBiquadFilter();
      const last = i === bandFrequencies(count).length - 1;
      b.type = i === 0 ? "lowshelf" : last ? "highshelf" : "peaking";
      b.frequency.value = f;
      b.Q.value = 1.1;
      b.gain.value = 0;
      return b;
    });
    this._connectChain(true);
  }

  /** gains: array of dB values matching the band count. */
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

  get sampleRate() { return this.ctx ? this.ctx.sampleRate : 0; }

  dispose() {
    this.stopFade();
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
