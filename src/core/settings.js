// WavePlay — persistent settings (localStorage) + device performance profile

const KEY = "waveplay.settings.v1";

export const DEFAULTS = {
  theme: "dark",
  accent: "#8b7cff",
  accent2: "#48c6ef",
  perfMode: "auto",
  reducedMotion: false,
  fontScale: 1,
  volume: 0.85,
  muted: false,
  rate: 1,
  shuffle: false,
  repeat: "off", // off | all | one
  eqEnabled: false,
  eqPreampDb: 0,
  soundPreset: "original",
  lofiEnabled: false,
  lofiCrush: 0.6,
  lofiTone: 4200,
  lofiCrackle: 0.2,
  reverbPreset: "off",
  reverbWet: 0,
  spatialEnabled: false,
  spatialPreset: "8d",
  spatialSpeed: 0.09,
  spatialRadius: 2.4,
  spatialHeight: 0,
  spatialWet: 0.18,
  eqPreset: "flat",
  eqBands: null, // array of gains, filled per band count
  eqBandCount: 10,
  preamp: 0,
  balance: 0,
  mono: false,
  crossfade: 0, // seconds
  normalize: false,
  resumePositions: true,
  historyEnabled: true,
  vizMode: "bars",
  vizSensitivity: 1,
  vizColor: "#8b7cff",
  vizColor2: "#48c6ef",
  vizBg: "solid",
  vizEnabled: true,
  vizForce: false,
  installDismissedAt: 0,
  gateAccepted: false,
  gateJoined: false,
  gateEnabled: true,
  storeFiles: true,
  lastView: "home",
  shortcuts: true,
  confirmDestructive: true,
  customPresets: [],
};

export const settings = { ...DEFAULTS };

const listeners = new Set();

function readStored() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch { return {}; }
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage full or blocked */ }
  }, 120);
}

export function loadSettings() {
  const stored = readStored();
  for (const k of Object.keys(DEFAULTS)) {
    if (stored[k] !== undefined && stored[k] !== null) settings[k] = stored[k];
  }
  return settings;
}

export function setSetting(key, value, opts = {}) {
  if (settings[key] === value) return value;
  settings[key] = value;
  scheduleSave();
  if (opts.apply !== false) applySettings();
  listeners.forEach((fn) => fn(key, value));
  return value;
}

export function updateSettings(patch) {
  let changed = false;
  for (const [k, v] of Object.entries(patch)) {
    if (settings[k] !== v) { settings[k] = v; changed = true; }
  }
  if (changed) { scheduleSave(); applySettings(); listeners.forEach((fn) => fn(null, patch)); }
}

export function onSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetSettings() {
  Object.assign(settings, DEFAULTS);
  scheduleSave();
  applySettings();
  listeners.forEach((fn) => fn(null, settings));
}

/* ---------------- device profile ---------------- */

export function detectPerfMode() {
  if (settings.perfMode !== "auto") return settings.perfMode;
  const mem = navigator.deviceMemory || 0; // GB, Chrome only
  const cores = navigator.hardwareConcurrency || 0;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const slowNet = !!(navigator.connection && /2g/.test(navigator.connection.effectiveType || ""));
  if (saveData || slowNet) return "performance";
  // Conservative: unknown values never select enhanced.
  if (mem && mem <= 2) return "performance";
  if (cores && cores <= 2) return "performance";
  if (mem >= 8 && cores >= 8) return "enhanced";
  if (!mem && cores >= 8 && !/Mobi|Android/i.test(navigator.userAgent)) return "balanced";
  return "balanced";
}

export const perf = {
  mode: "balanced",
  get lowMemory() { return this.mode === "performance"; },
  get canVisualize() { return settings.vizEnabled && (this.mode !== "performance" || settings.vizForce); },
  get artworkSize() { return this.mode === "performance" ? 96 : this.mode === "enhanced" ? 512 : 256; },
  get waveformBuckets() { return this.mode === "performance" ? 160 : this.mode === "enhanced" ? 900 : 400; },
  get maxDecodeBytes() { return this.mode === "performance" ? 12 * 1024 * 1024 : 60 * 1024 * 1024; },
};

/* ---------------- apply to document ---------------- */

export function applySettings() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme === "light" ? "light" : "dark";
  root.style.setProperty("--accent", settings.accent);
  root.style.setProperty("--accent-2", settings.accent2 || DEFAULTS.accent2);
  root.style.setProperty("--fs-scale", String(settings.fontScale || 1));
  perf.mode = detectPerfMode();
  root.dataset.perf = perf.mode;
  root.dataset.reducedMotion = settings.reducedMotion ? "on" : "off";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", settings.theme === "light" ? "#f6f7fb" : "#0b0d12");
}

/** Contrast-safe text colour for a given accent. */
export function accentContrast(hex) {
  const h = String(hex).replace("#", "");
  if (h.length !== 6) return "#0b0d12";
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.28 ? "#0b0d12" : "#ffffff";
}

export function initSettings() {
  loadSettings();
  applySettings();
  document.documentElement.style.setProperty("--accent-contrast", accentContrast(settings.accent));
  onSettings((key) => {
    if (key === null || key === "accent") {
      document.documentElement.style.setProperty("--accent-contrast", accentContrast(settings.accent));
    }
  });
  return settings;
}
