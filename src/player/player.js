// WavePlay — playback orchestration: queue, repeat, shuffle, crossfade,
// A–B repeat, sleep timer, resume positions, Media Session.
import { AudioEngine } from "../audio/engine.js";
import { library } from "../library/library.js";
import { settings, setSetting } from "../core/settings.js";
import { clamp } from "../core/dom.js";
import { prettyHost } from "../core/format.js";

export const engine = new AudioEngine();

class Player extends EventTarget {
  constructor() {
    super();
    this.queue = [];
    this.index = -1;
    this.current = null;
    this.loading = false;
    this.lastError = null;
    this.ab = { a: null, b: null };
    this._sleepTimer = null;
    this._sleepEnds = 0;
    this._fading = false;
    this._posTimer = 0;
    this._bind();
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  _bind() {
    engine.addEventListener("timeupdate", (e) => {
      this.emit("time", e.detail);
      this._checkAB(e.detail.currentTime);
      this._checkCrossfade(e.detail.currentTime, e.detail.duration);
      this._savePositionThrottled();
    });
    for (const type of ["play", "pause", "playing", "waiting", "canplay", "durationchange", "volumechange", "ratechange", "autoplayblocked", "sourcechange"]) {
      engine.addEventListener(type, (e) => this.emit(type, e.detail));
    }
    engine.addEventListener("ended", () => this._onEnded());
    engine.addEventListener("error", (e) => {
      this.lastError = e.detail;
      this.loading = false;
      this.emit("error", e.detail);
    });
    engine.addEventListener("loadedmetadata", (e) => {
      this.loading = false;
      this.emit("loaded", { duration: e.detail.duration, track: this.current });
      this._updateMediaSession();
    });
    engine.addEventListener("sourcechange", () => {
      this.emit("fx-changed", { canUseFx: engine.canUseFx });
    });
  }

  /* ------------------------------ queue ------------------------------ */

  setQueue(tracks, startIndex = 0, opts = {}) {
    this.queue = tracks.map((t) => ({ ...t }));
    this.index = clamp(startIndex, 0, Math.max(0, this.queue.length - 1));
    this.emit("queue-changed", { queue: this.queue, index: this.index });
    if (opts.shuffle && this.queue.length > 1) this.shuffleQueue(true);
  }

  enqueue(track, position = "end") {
    const copy = { ...track };
    if (position === "next") this.queue.splice(this.index + 1, 0, copy);
    else this.queue.push(copy);
    this.emit("queue-changed", { queue: this.queue, index: this.index });
  }

  enqueueMany(tracks, position = "end") {
    const copies = tracks.map((t) => ({ ...t }));
    if (position === "next") this.queue.splice(this.index + 1, 0, ...copies);
    else this.queue.push(...copies);
    this.emit("queue-changed", { queue: this.queue, index: this.index });
  }

  removeFromQueue(i) {
    if (i < 0 || i >= this.queue.length) return;
    const wasCurrent = i === this.index;
    this.queue.splice(i, 1);
    if (i < this.index) this.index--;
    else if (wasCurrent) this.index = Math.min(this.index, this.queue.length - 1);
    this.emit("queue-changed", { queue: this.queue, index: this.index });
  }

  moveInQueue(from, to) {
    if (from < 0 || from >= this.queue.length) return;
    const [item] = this.queue.splice(from, 1);
    this.queue.splice(clamp(to, 0, this.queue.length), 0, item);
    if (from === this.index) this.index = clamp(to, 0, this.queue.length - 1);
    else if (from < this.index && to >= this.index) this.index--;
    else if (from > this.index && to <= this.index) this.index++;
    this.emit("queue-changed", { queue: this.queue, index: this.index });
  }

  clearQueue(keepCurrent = true) {
    if (keepCurrent && this.current) {
      this.queue = [{ ...this.current }];
      this.index = 0;
    } else {
      this.queue = [];
      this.index = -1;
    }
    this.emit("queue-changed", { queue: this.queue, index: this.index });
  }

  shuffleQueue(on) {
    if (!this.queue.length) return;
    const current = this.queue[this.index];
    if (on) {
      const rest = this.queue.filter((_, i) => i !== this.index);
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      this.queue = current ? [current, ...rest] : rest;
      this.index = current ? 0 : 0;
    }
    this.emit("queue-changed", { queue: this.queue, index: this.index });
  }

  /* ------------------------------ playback ------------------------------ */

  async playIndex(i, opts = {}) {
    if (i < 0 || i >= this.queue.length) return false;
    const entry = this.queue[i];
    const track = library.getTrack(entry.id) || entry;
    this.index = i;
    this.current = track;
    this.loading = true;
    this.lastError = null;
    this.emit("track", { track, index: i });

    const resolved = await library.playableSrc(track);
    if (!resolved || !resolved.src) {
      this.loading = false;
      const err = { code: "missing", title: "Audio source unavailable", hint: "The file is no longer stored in this browser. Add it again from your device." };
      this.lastError = err;
      this.emit("error", err);
      return false;
    }

    let startAt = 0;
    if (settings.resumePositions && !opts.fromStart) {
      const saved = await library.getPosition(track.id);
      if (saved > 3 && (!track.duration || saved < track.duration - 5)) startAt = saved;
    }

    const ok = await engine.load({
      src: resolved.src,
      corsOk: resolved.corsOk === false ? "auto" : true,
      startAt,
      autoplay: opts.autoplay !== false,
    });
    if (!ok) {
      this.loading = false;
      const t = this.current || {};
      const fmt = t.format || (t.formatExt ? t.formatExt.toUpperCase() : "");
      if (t.supported === false || (fmt && /WMA|AMR|3GP|CAF/i.test(fmt))) {
        // Format we already know this browser cannot decode: say so precisely.
        this.lastError = {
          code: "format",
          title: `${fmt || "This format"} cannot be played in this browser`,
          hint: `Browsers decode a fixed set of codecs. ${/M4A|AAC/i.test(fmt) ? "Chrome, Edge and Safari" : "Chrome or Edge"} play ${fmt || "this format"}; you can also convert the file to MP3 or WAV in Audio tools → Format conversion.`,
          format: fmt,
        };
        this.emit("error", this.lastError);
        return false;
      }
      if (!this.lastError) {
        this.lastError = {
          code: "load",
          title: "This audio could not be loaded",
          hint: "The link may be expired, blocked by the server, or in a format this browser cannot decode.",
        };
        this.emit("error", this.lastError);
      }
      return false;
    }
    engine.setVolume(settings.muted ? 0 : settings.volume);
    engine.setMuted(settings.muted);
    engine.setRate(settings.rate);
    await this.applyProcessing();
    if (settings.crossfade > 0 && !opts.noFadeIn) {
      engine.el.volume = 0;
      engine.fadeTo(settings.volume, Math.min(settings.crossfade, 1.2));
    }
    this.emit("playing-track", { track, index: i });
    library.recordPlay(track).catch(() => {});
    this._updateMediaSession();
    this.emit("queue-changed", { queue: this.queue, index: this.index });
    return true;
  }

  async playTrack(track, opts = {}) {
    if (!track) return false;
    if (opts.queue) {
      this.setQueue(opts.queue, opts.index || 0);
      return this.playIndex(clamp(opts.index || 0, 0, this.queue.length - 1), opts);
    }
    const existing = this.queue.findIndex((t) => t.id === track.id);
    if (existing >= 0) return this.playIndex(existing, opts);
    this.queue.splice(this.index + 1, 0, { ...track });
    return this.playIndex(this.index + 1, opts);
  }

  /** Play an ad-hoc remote URL without adding it to the library. */
  async playUrl(url, { corsOk = false, title = "", autoplay = true } = {}) {
    const track = {
      id: `adhoc:${url}`,
      source: "url",
      url,
      corsOk,
      title: title || decodeURIComponent(url.split("/").pop() || prettyHost(url) || "Audio stream"),
      artist: prettyHost(url),
      album: "", genre: "", track: "", year: "",
      duration: 0, size: 0, mime: "", fileName: "",
      addedAt: Date.now(), lastPlayedAt: 0, playCount: 0, fav: false,
      artBlob: null, artMime: "", blob: null, hasBlob: false,
    };
    this.queue.splice(this.index + 1, 0, track);
    return this.playIndex(this.index + 1, { autoplay, fromStart: true });
  }

  async toggle() {
    if (!this.current) {
      if (this.queue.length) return this.playIndex(0);
      return false;
    }
    if (engine.paused) return engine.play();
    engine.pause();
    return false;
  }

  async next(auto = false) {
    if (!this.queue.length) return false;
    const repeat = settings.repeat;
    if (this.index + 1 < this.queue.length) return this.playIndex(this.index + 1);
    if (repeat === "all") return this.playIndex(0);
    if (auto) { this.emit("queue-ended"); return false; }
    return false;
  }

  async prev() {
    if (!this.queue.length) return false;
    if (engine.currentTime > 4) { engine.seek(0); return true; }
    if (this.index - 1 >= 0) return this.playIndex(this.index - 1);
    if (settings.repeat === "all") return this.playIndex(this.queue.length - 1);
    engine.seek(0);
    return true;
  }

  _onEnded() {
    this._savePosition(true);
    if (this.ab.a !== null) { this.clearAB(); }
    if (settings.repeat === "one") {
      engine.seek(0);
      engine.play();
      return;
    }
    this.next(true);
  }

  seek(t) { return engine.seek(t); }
  seekBy(d) { return engine.seekBy(d); }
  get currentTime() { return engine.currentTime; }
  get duration() { return engine.duration || (this.current && this.current.duration) || 0; }
  get isLive() { return engine.isLive; }

  setVolume(v) {
    const vol = clamp(Number(v) || 0, 0, 1);
    setSetting("volume", vol);
    if (vol > 0 && settings.muted) {
      setSetting("muted", false);
      engine.setMuted(false);
    }
    engine.setVolume(vol);
    this.emit("volume", { volume: vol, muted: settings.muted });
  }

  toggleMute() {
    const muted = !settings.muted;
    setSetting("muted", muted);
    engine.setMuted(muted);
    engine.setVolume(settings.volume);
    this.emit("volume", { volume: settings.volume, muted });
    return muted;
  }

  setRate(rate) {
    const r = clamp(Number(rate) || 1, 0.25, 3);
    setSetting("rate", r);
    engine.setRate(r);
    this.emit("rate", { rate: r });
  }

  setRepeat(mode) {
    setSetting("repeat", mode);
    this.emit("repeat", { mode });
  }

  cycleRepeat() {
    const order = ["off", "all", "one"];
    const nextMode = order[(order.indexOf(settings.repeat) + 1) % order.length];
    this.setRepeat(nextMode);
    return nextMode;
  }

  setShuffle(on) {
    const value = typeof on === "boolean" ? on : !settings.shuffle;
    setSetting("shuffle", value);
    if (value) this.shuffleQueue(true);
    this.emit("shuffle", { shuffle: value });
    return value;
  }

  /* ------------------------------ A–B repeat ------------------------------ */

  setA(time = engine.currentTime) { this.ab.a = time; this.emit("ab", { ...this.ab }); }
  setB(time = engine.currentTime) {
    if (this.ab.a === null) this.ab.a = 0;
    this.ab.b = Math.max(time, this.ab.a + 0.3);
    this.emit("ab", { ...this.ab });
  }
  clearAB() { this.ab = { a: null, b: null }; this.emit("ab", { ...this.ab }); }

  _checkAB(t) {
    const { a, b } = this.ab;
    if (a !== null && b !== null && t >= b) engine.seek(a);
  }

  /* ------------------------------ crossfade ------------------------------ */

  _checkCrossfade(t, duration) {
    const secs = Number(settings.crossfade) || 0;
    if (secs <= 0 || this._fading || !Number.isFinite(duration) || duration <= 0) return;
    const remaining = duration - t;
    if (remaining <= secs && remaining > 0.15 && this.index + 1 < this.queue.length) {
      this._fading = true;
      engine.fadeTo(0, remaining).then(() => { this._fading = false; });
    }
  }

  /* ------------------------------ sleep timer ------------------------------ */

  setSleepTimer(minutes) {
    this.clearSleepTimer();
    if (!minutes || minutes <= 0) { this.emit("sleep", { ends: 0 }); return; }
    this._sleepEnds = Date.now() + minutes * 60000;
    this._sleepTimer = setTimeout(() => {
      engine.fadeTo(0, 2).then(() => { engine.pause(); engine.setVolume(settings.volume); });
      this._sleepTimer = null;
      this._sleepEnds = 0;
      this.emit("sleep", { ends: 0, fired: true });
    }, minutes * 60000);
    this.emit("sleep", { ends: this._sleepEnds });
  }

  clearSleepTimer() {
    if (this._sleepTimer) clearTimeout(this._sleepTimer);
    this._sleepTimer = null;
    this._sleepEnds = 0;
  }

  get sleepEnds() { return this._sleepEnds; }

  /* ------------------------------ positions ------------------------------ */

  _savePositionThrottled() {
    const now = Date.now();
    if (now - this._posTimer < 5000) return;
    this._posTimer = now;
    this._savePosition();
  }

  _savePosition(force = false) {
    if (!this.current || !settings.resumePositions || engine.isLive) return;
    const t = engine.currentTime;
    if (!Number.isFinite(t) || t < 3) return;
    library.savePosition(this.current.id, t).catch(() => {});
  }

  /* ------------------------------ equalizer ------------------------------ */

  /** Apply EQ + 3D/8D spatial state to the live graph (idempotent). */
  async applyProcessing() {
    const needsGraph = settings.eqEnabled || settings.spatialEnabled || settings.lofiEnabled
      || (settings.reverbPreset && settings.reverbPreset !== "off");
    if (!needsGraph) {
      if (engine.hasFxGraph) engine.setEq([], 0, true);
      this.emit("processing", { eq: false, spatial: false, canUseFx: engine.canUseFx });
      return true;
    }
    const ok = await engine.ensureGraph();
    if (!ok) {
      this.emit("fx-unavailable", { mode: engine.mode, track: this.current });
      this.emit("processing-blocked", { track: this.current, mode: engine.mode });
      this.emit("processing", { eq: false, spatial: false, canUseFx: false });
      return false;
    }
    if (settings.eqEnabled) {
      engine.setEqBandCount(settings.eqBandCount || 10);
      engine.setEq(settings.eqBands || [], settings.preamp || 0, false);
    } else {
      engine.setEq([], 0, true);
    }
    engine.setBalance(settings.balance || 0);
    engine.setMono(!!settings.mono);
    engine.setLoFi({
      enabled: !!settings.lofiEnabled,
      crush: settings.lofiCrush,
      tone: settings.lofiTone,
      crackle: settings.lofiCrackle,
    });
    engine.setReverb({
      preset: settings.reverbPreset || "off",
      wet: settings.reverbPreset === "off" ? 0 : (settings.reverbWet ?? 0.2),
    });
    if (engine.spatial) {
      engine.setSpatial({
        enabled: !!settings.spatialEnabled,
        preset: settings.spatialPreset,
        speed: settings.spatialSpeed,
        radius: settings.spatialRadius,
        height: settings.spatialHeight,
        wet: settings.spatialWet,
      });
    }
    this.emit("processing", {
      eq: settings.eqEnabled, spatial: settings.spatialEnabled,
      lofi: settings.lofiEnabled, reverb: settings.reverbPreset !== "off", canUseFx: true,
    });
    return true;
  }

  applyEqNow() { return this.applyProcessing(); }

  async applySpatialNow() { return this.applyProcessing(); }

  /** Audible preview so EQ / 3D changes can be heard even with no track. */
  async previewProcessing() {
    const ok = await engine.ensureGraph();
    if (!ok) { this.emit("fx-unavailable", { mode: engine.mode }); return false; }
    await this.applyProcessing();
    return engine.playTestTone({ seconds: 6 });
  }

  /* ------------------------------ media session ------------------------------ */

  _updateMediaSession() {
    if (!("mediaSession" in navigator)) return;
    const t = this.current;
    if (!t) return;
    try {
      const art = library.artUrl(t);
      const artwork = art
        ? [
            { src: art, sizes: "96x96", type: "image/png" },
            { src: art, sizes: "512x512", type: "image/png" },
          ]
        : [{ src: new URL("../../assets/icons/icon-512.png", import.meta.url).href, sizes: "512x512", type: "image/png" }];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title || "WavePlay",
        artist: t.artist || "WavePlay",
        album: t.album || "",
        artwork,
      });
      navigator.mediaSession.setActionHandler("play", () => engine.play());
      navigator.mediaSession.setActionHandler("pause", () => engine.pause());
      navigator.mediaSession.setActionHandler("previoustrack", () => this.prev());
      navigator.mediaSession.setActionHandler("nexttrack", () => this.next());
      navigator.mediaSession.setActionHandler("stop", () => { engine.pause(); engine.seek(0); });
      navigator.mediaSession.setActionHandler("seekbackward", (d) => this.seekBy(-(d.seekOffset || 10)));
      navigator.mediaSession.setActionHandler("seekforward", (d) => this.seekBy(d.seekOffset || 10));
      navigator.mediaSession.setActionHandler("seekto", (d) => { if (typeof d.seekTime === "number") this.seek(d.seekTime); });
    } catch { /* Media Session is optional */ }
  }

  updateMediaPosition() {
    if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
    const dur = this.duration;
    if (!dur || !Number.isFinite(dur)) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: engine.rate,
        position: Math.min(engine.currentTime, dur),
      });
    } catch { /* ignore */ }
  }
}

export const player = new Player();
