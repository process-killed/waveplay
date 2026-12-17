// WavePlay — canvas visualizer. rAF runs only while the canvas is visible,
// the tab is in the foreground and a source is attached.

export const VIZ_MODES = [
  { id: "bars", name: "Bars" },
  { id: "spectrum", name: "Spectrum" },
  { id: "waveform", name: "Waveform" },
  { id: "circular", name: "Circular" },
  { id: "oscilloscope", name: "Oscilloscope" },
  { id: "particles", name: "Particles" },
  { id: "minimal", name: "Minimal" },
  { id: "intensity", name: "Intensity" },
];

export class Visualizer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true });
    this.mode = opts.mode || "bars";
    this.colorA = opts.colorA || "#8b7cff";
    this.colorB = opts.colorB || "#48c6ef";
    this.sensitivity = opts.sensitivity || 1;
    this.background = opts.background || "solid";
    this.lowPower = !!opts.lowPower;
    this.analyser = null;
    this.running = false;
    this.visible = true;
    this._raf = 0;
    this._last = 0;
    this.freq = new Uint8Array(1024);
    this.wave = new Uint8Array(1024);
    this.particles = [];
    this._t = 0;
    this._onVis = () => {
      this.visible = !document.hidden;
      if (this.visible && this.running) this._loop();
    };
    document.addEventListener("visibilitychange", this._onVis);
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas);
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = this.lowPower ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.w = w; this.h = h; this.dpr = dpr;
  }

  setMode(mode) { this.mode = mode; this._frame(); }
  setColors(a, b) { this.colorA = a; this.colorB = b || a; }
  setSensitivity(v) { this.sensitivity = Math.max(0.3, Math.min(3, Number(v) || 1)); }
  setBackground(bg) { this.background = bg; }

  attach(analyser) {
    this.analyser = analyser || null;
    if (analyser) {
      analyser.fftSize = this.lowPower ? 1024 : 2048;
      this.freq = new Uint8Array(analyser.frequencyBinCount);
      this.wave = new Uint8Array(analyser.fftSize);
    }
    this._frame();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._loop();
  }

  stop() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  destroy() {
    this.stop();
    document.removeEventListener("visibilitychange", this._onVis);
    this._ro.disconnect();
  }

  _loop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    const tick = (ts) => {
      if (!this.running) return;
      const minGap = this.lowPower ? 1000 / 30 : 1000 / 60;
      if (!this.visible) { this._raf = requestAnimationFrame(tick); return; }
      if (ts - this._last >= minGap) {
        this._last = ts;
        this._frame(ts);
      }
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  _frame(ts = performance.now()) {
    if (!this.ctx || !this.w) return;
    this._t = ts / 1000;
    if (this.analyser) {
      this.analyser.getByteFrequencyData(this.freq);
      this.analyser.getByteTimeDomainData(this.wave);
    }
    const c = this.ctx;
    c.clearRect(0, 0, this.w, this.h);
    if (this.background === "gradient") {
      const g = c.createLinearGradient(0, 0, this.w, this.h);
      g.addColorStop(0, "rgba(12,14,22,1)");
      g.addColorStop(1, "rgba(6,8,14,1)");
      c.fillStyle = g;
      c.fillRect(0, 0, this.w, this.h);
    } else if (this.background === "solid") {
      c.fillStyle = "#05060a";
      c.fillRect(0, 0, this.w, this.h);
    }
    const draw = {
      bars: this._bars, spectrum: this._spectrum, waveform: this._waveform,
      circular: this._circular, oscilloscope: this._oscilloscope,
      particles: this._particles, minimal: this._minimal, intensity: this._intensity,
    }[this.mode] || this._bars;
    c.save();
    draw.call(this, c, this.w, this.h);
    c.restore();
  }

  _gradient(c, x0, x1) {
    const g = c.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, this.colorA);
    g.addColorStop(1, this.colorB);
    return g;
  }

  _energy() {
    if (!this.analyser) return 0.12 + Math.sin(this._t * 1.4) * 0.04;
    let sum = 0;
    const n = Math.min(48, this.freq.length);
    for (let i = 0; i < n; i++) sum += this.freq[i];
    return sum / n / 255;
  }

  _bars(c, w, h) {
    const n = this.lowPower ? 42 : 72;
    const gap = w / n;
    const bw = Math.max(2, gap * 0.55);
    c.fillStyle = this._gradient(c, 0, w);
    for (let i = 0; i < n; i++) {
      const idx = Math.floor((i / n) ** 1.6 * (this.freq.length * 0.62));
      const v = this.analyser ? this.freq[idx] / 255 : 0.08 + Math.abs(Math.sin(this._t * 2 + i * 0.4)) * 0.1;
      const bh = Math.max(2, Math.min(1, (v ** 0.72) * this.sensitivity * 1.35) * h * 0.86);
      const x = i * gap + (gap - bw) / 2;
      const r = Math.min(bw / 2, 4);
      c.globalAlpha = 0.9;
      c.beginPath();
      c.roundRect ? c.roundRect(x, h - bh, bw, bh, r) : c.rect(x, h - bh, bw, bh);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  _spectrum(c, w, h) {
    const n = this.lowPower ? 64 : 128;
    const g = c.createLinearGradient(0, h, 0, 0);
    g.addColorStop(0, `${this.colorA}00`);
    g.addColorStop(0.5, this.colorA);
    g.addColorStop(1, this.colorB);
    c.beginPath();
    c.moveTo(0, h);
    for (let i = 0; i <= n; i++) {
      const idx = Math.floor((i / n) ** 1.4 * (this.freq.length * 0.6));
      const v = this.analyser ? this.freq[idx] / 255 : 0.06;
      const x = (i / n) * w;
      const y = h - Math.min(1, (v ** 0.72) * this.sensitivity * 1.3) * h * 0.9;
      c.lineTo(x, y);
    }
    c.lineTo(w, h);
    c.closePath();
    c.fillStyle = g;
    c.fill();
  }

  _waveform(c, w, h) {
    const mid = h / 2;
    c.lineWidth = Math.max(1.5, 2 * (this.dpr || 1));
    c.strokeStyle = this._gradient(c, 0, w);
    c.beginPath();
    const len = this.wave.length;
    const step = Math.max(1, Math.floor(len / (this.lowPower ? 120 : 260)));
    for (let i = 0; i < len; i += step) {
      const v = this.analyser ? (this.wave[i] - 128) / 128 : Math.sin(this._t * 2 + i / 30) * 0.06;
      const x = (i / len) * w;
      const y = mid + v * mid * 0.9 * this.sensitivity;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }

  _oscilloscope(c, w, h) {
    c.strokeStyle = "rgba(255,255,255,0.06)";
    c.lineWidth = 1;
    for (let x = 0; x < w; x += w / 12) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    for (let y = 0; y < h; y += h / 6) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    c.strokeStyle = this.colorB;
    c.lineWidth = 2 * (this.dpr || 1);
    c.beginPath();
    const len = this.wave.length;
    for (let i = 0; i < len; i++) {
      const v = this.analyser ? (this.wave[i] - 128) / 128 : Math.sin(this._t * 3 + i / 40) * 0.05;
      const x = (i / len) * w;
      const y = h / 2 + v * h * 0.42 * this.sensitivity;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }

  _circular(c, w, h) {
    const cx = w / 2, cy = h / 2;
    const base = Math.min(w, h) * 0.18;
    const n = this.lowPower ? 48 : 84;
    c.strokeStyle = this._gradient(c, 0, w);
    c.lineWidth = Math.max(2, Math.min(w, h) * 0.008);
    c.lineCap = "round";
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const idx = Math.floor((i / n) * (this.freq.length * 0.55));
      const v = this.analyser ? this.freq[idx] / 255 : 0.08 + Math.abs(Math.sin(this._t + i * 0.3)) * 0.06;
      const len = base * 0.22 + Math.min(1, (v ** 0.72) * this.sensitivity * 1.3) * base * 0.9;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * base, cy + Math.sin(a) * base);
      c.lineTo(cx + Math.cos(a) * (base + len), cy + Math.sin(a) * (base + len));
      c.stroke();
    }
    c.beginPath();
    c.arc(cx, cy, base * 0.86, 0, Math.PI * 2);
    c.strokeStyle = "rgba(255,255,255,0.08)";
    c.lineWidth = 1;
    c.stroke();
    const e = this._energy();
    c.beginPath();
    c.arc(cx, cy, base * (0.4 + e * 0.5), 0, Math.PI * 2);
    c.fillStyle = this.colorA;
    c.globalAlpha = 0.25 + e * 0.5;
    c.fill();
    c.globalAlpha = 1;
  }

  _particles(c, w, h) {
    const e = this._energy();
    const max = this.lowPower ? 40 : 110;
    if (this.particles.length === 0) {
      for (let i = 0; i < max; i++) {
        this.particles.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6, r: 1 + Math.random() * 2.2 });
      }
    }
    c.fillStyle = this._gradient(c, 0, w);
    for (const p of this.particles) {
      p.x += p.vx * (1 + e * 6); p.y += p.vy * (1 + e * 6);
      if (p.x < 0) p.x = w; if (p.x > w) p.x = 0;
      if (p.y < 0) p.y = h; if (p.y > h) p.y = 0;
      c.globalAlpha = 0.35 + e * 0.6;
      c.beginPath();
      c.arc(p.x, p.y, p.r * (1 + e * 2), 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  _minimal(c, w, h) {
    const mid = h / 2;
    c.strokeStyle = "rgba(255,255,255,0.08)";
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, mid); c.lineTo(w, mid); c.stroke();
    c.strokeStyle = this.colorA;
    c.lineWidth = 2 * (this.dpr || 1);
    c.beginPath();
    const n = 80;
    for (let i = 0; i <= n; i++) {
      const idx = Math.floor((i / n) * (this.freq.length * 0.5));
      const v = this.analyser ? this.freq[idx] / 255 : 0.05;
      const x = (i / n) * w;
      const y = mid - Math.min(1, v * this.sensitivity) * h * 0.32;
      i === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
    }
    c.stroke();
    c.beginPath();
    for (let i = 0; i <= n; i++) {
      const idx = Math.floor((i / n) * (this.freq.length * 0.5));
      const v = this.analyser ? this.freq[idx] / 255 : 0.05;
      const x = (i / n) * w;
      const y = mid + Math.min(1, v * this.sensitivity) * h * 0.32;
      i === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
    }
    c.globalAlpha = 0.4;
    c.stroke();
    c.globalAlpha = 1;
  }

  _intensity(c, w, h) {
    const e = this._energy();
    const cx = w / 2, cy = h / 2;
    const r = Math.min(w, h) * (0.16 + e * 0.42 * this.sensitivity);
    const g = c.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.7);
    g.addColorStop(0, this.colorA);
    g.addColorStop(0.55, `${this.colorB}66`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(cx, cy, r * 1.7, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = this.colorB;
    c.globalAlpha = 0.85;
    c.fill();
    c.globalAlpha = 1;
  }
}
