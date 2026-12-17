// WavePlay — Sound Lab: one-tap presets plus fine control of lo-fi, reverb,
// 3D/8D spatial and playback speed.
import { $, $$, el } from "../core/dom.js";
import { settings, setSetting, updateSettings } from "../core/settings.js";
import { player, engine } from "../player/player.js";
import { SOUND_PRESETS, presetById, presetPatch, matchPreset } from "../audio/effects.js";
import { REVERB_PRESETS } from "../audio/engine.js";
import { icon } from "./icons.js";
import { toast } from "./feedback.js";

const SPATIAL_PRESETS = [
  { id: "off", name: "Off" },
  { id: "8d", name: "8D Orbit" },
  { id: "8d-fast", name: "8D Fast" },
  { id: "3d-wide", name: "3D Wide" },
  { id: "front", name: "Front" },
  { id: "hall", name: "Hall" },
  { id: "orbit-reverb", name: "Orbit + Reverb" },
];

let radarRaf = 0;

/* ------------------------------- radar ------------------------------- */

function radar() {
  const canvas = $("#spatialRadar");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const draw = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.floor(rect.width * dpr)) {
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
    }
    const w = canvas.width, h = canvas.height;
    const cx = w / 2, cy = h / 2;
    const R = Math.min(w, h) * 0.38;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath(); ctx.arc(cx, cy, (R * i) / 3, 0, Math.PI * 2); ctx.stroke();
    }
    const active = engine.spatialActive;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = active ? "rgba(139,124,255,0.22)" : "rgba(255,255,255,0.05)";
    ctx.fill();
    ctx.strokeStyle = active ? "#8b7cff" : "rgba(255,255,255,0.18)";
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
    ctx.fillStyle = active ? "#8b7cff" : "rgba(255,255,255,0.2)";
    ctx.beginPath(); ctx.arc(cx - R * 0.22, cy, R * 0.05, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + R * 0.22, cy, R * 0.05, 0, Math.PI * 2); ctx.fill();

    const s = engine.spatial || { angle: 0, radius: 2.4, height: 0 };
    const dist = Math.min(1, (s.radius || 2.4) / 5);
    const sx = cx + Math.sin(s.angle) * R * (0.35 + dist * 0.6);
    const sy = cy - Math.cos(s.angle) * R * (0.35 + dist * 0.6) - (s.height || 0) * 6 * dpr;
    const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, R * 0.3);
    grad.addColorStop(0, active ? "rgba(72,198,239,0.95)" : "rgba(255,255,255,0.25)");
    grad.addColorStop(1, "rgba(72,198,239,0)");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(sx, sy, R * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = active ? "#48c6ef" : "rgba(255,255,255,0.35)";
    ctx.beginPath(); ctx.arc(sx, sy, R * 0.055, 0, Math.PI * 2); ctx.fill();
    radarRaf = requestAnimationFrame(draw);
  };
  cancelAnimationFrame(radarRaf);
  draw();
}

/* ------------------------------- paint ------------------------------- */

function paintPresets() {
  const host = $("#soundPresets");
  if (!host) return;
  const activeId = matchPreset(settings);
  host.innerHTML = "";
  for (const p of SOUND_PRESETS) {
    host.append(el("button", {
      class: `sound-card${activeId === p.id ? " active" : ""}`,
      type: "button",
      "data-sound": p.id,
      title: p.desc,
    },
      el("span", { class: "sound-icon", html: icon(p.icon, "ico-sm") }),
      el("strong", { text: p.name }),
      el("span", { class: "sound-desc", text: p.desc }),
    ));
  }
  const badge = $("#soundActive");
  if (badge) {
    const p = presetById(activeId);
    badge.textContent = activeId === "custom" ? "Custom mix" : p.name;
    badge.className = `badge ${activeId === "original" ? "" : "badge-accent"}`;
  }
}

function paintControls() {
  const sw = (id, on) => { const n = $(`#${id}`); if (n) n.setAttribute("aria-checked", on ? "true" : "false"); };
  sw("lofiEnable", settings.lofiEnabled);
  sw("spatialEnable", settings.spatialEnabled);

  const setRange = (id, value, min, max) => {
    const n = $(`#${id}`);
    if (!n) return;
    n.value = String(value);
    n.style.setProperty("--fill", `${((Number(value) - min) / (max - min)) * 100}%`);
  };
  setRange("lofiCrush", Math.round((settings.lofiCrush ?? 0.6) * 100), 0, 100);
  setRange("lofiTone", settings.lofiTone ?? 4200, 400, 12000);
  setRange("lofiCrackle", Math.round((settings.lofiCrackle ?? 0.2) * 100), 0, 100);
  setRange("reverbWet", Math.round((settings.reverbWet ?? 0.2) * 100), 0, 100);
  setRange("spatialSpeed", settings.spatialSpeed ?? 0.09, 0, 0.4);
  setRange("spatialRadius", settings.spatialRadius ?? 2.4, 0.5, 5);
  setRange("spatialHeight", settings.spatialHeight ?? 0, -2, 2);

  $$("#reverbPresets [data-reverb]").forEach((b) => {
    b.classList.toggle("active", b.dataset.reverb === (settings.reverbPreset || "off"));
  });
  $$("#spatialPresets [data-spatial]").forEach((b) => {
    b.classList.toggle("active", settings.spatialEnabled && b.dataset.spatial === settings.spatialPreset);
  });
  $$("#speedChips [data-rate]").forEach((b) => {
    b.classList.toggle("active", Math.abs(Number(b.dataset.rate) - (settings.rate || 1)) < 0.001);
  });

  const rev = $("#reverbState");
  if (rev) {
    const on = (settings.reverbPreset || "off") !== "off";
    rev.textContent = on ? `${REVERB_PRESETS[settings.reverbPreset]?.label || "On"} ${Math.round((settings.reverbWet || 0) * 100)}%` : "Off";
    rev.className = `badge${on ? " badge-ok" : ""}`;
  }
  const state = $("#spatialState");
  if (state) {
    if (!settings.spatialEnabled) state.textContent = "Off";
    else if (!engine.canUseFx && player.current) state.textContent = "Needs CORS";
    else state.textContent = "Active";
  }
  const note = $("#spatialCorsNote");
  if (note) note.hidden = !((settings.spatialEnabled || settings.lofiEnabled || settings.eqEnabled) && !engine.canUseFx && player.current);
}

export function paintSoundLab() { paintPresets(); paintControls(); }

/* ------------------------------- actions ------------------------------- */

async function applyPreset(id) {
  const p = presetById(id);
  updateSettings(presetPatch(id));
  if (p.apply.rate) player.setRate(p.apply.rate);
  const ok = await player.applyProcessing();
  paintSoundLab();
  if (!ok) {
    toast(`${p.name} applied — but this source can't be processed (no CORS). Try Preview.`, { type: "error", timeout: 7000 });
  } else {
    toast(`${p.name} applied`, { type: "ok", timeout: 1600 });
  }
}

export function initSoundLab() {
  const host = $("#soundPresets");
  if (host) {
    host.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-sound]");
      if (b) applyPreset(b.dataset.sound);
    });
  }

  const rev = $("#reverbPresets");
  if (rev) {
    rev.innerHTML = "";
    for (const [id, p] of Object.entries(REVERB_PRESETS)) {
      rev.append(el("button", { class: "chip", type: "button", "data-reverb": id }, p.label));
    }
    rev.addEventListener("click", async (ev) => {
      const b = ev.target.closest("[data-reverb]");
      if (!b) return;
      const id = b.dataset.reverb;
      updateSettings({ reverbPreset: id, reverbWet: id === "off" ? 0 : (settings.reverbWet || 0.25) });
      await player.applyProcessing();
      paintSoundLab();
    });
  }

  const sp = $("#spatialPresets");
  if (sp) {
    sp.innerHTML = "";
    for (const p of SPATIAL_PRESETS) sp.append(el("button", { class: "chip", type: "button", "data-spatial": p.id }, p.name));
    sp.addEventListener("click", async (ev) => {
      const b = ev.target.closest("[data-spatial]");
      if (!b) return;
      const id = b.dataset.spatial;
      const map = {
        "8d": [0.09, 2.4, 0, "room", 0.2], "8d-fast": [0.22, 3, 0, "room", 0.16],
        "3d-wide": [0, 4, 0, "room", 0.12], front: [0, 1.6, 0, "off", 0],
        hall: [0.03, 3.2, 1.2, "cathedral", 0.45], "orbit-reverb": [0.14, 3.4, 0.6, "hall", 0.32],
      }[id] || [0.09, 2.4, 0, "room", 0.2];
      updateSettings({
        spatialEnabled: id !== "off", spatialPreset: id,
        spatialSpeed: map[0], spatialRadius: map[1], spatialHeight: map[2],
        reverbPreset: map[3], reverbWet: map[4],
      });
      await player.applyProcessing();
      paintSoundLab();
    });
  }

  const speed = $("#speedChips");
  if (speed) {
    speed.innerHTML = "";
    for (const r of [0.75, 0.85, 1, 1.1, 1.25, 1.5]) {
      speed.append(el("button", { class: "chip", type: "button", "data-rate": String(r) }, `${r}×`));
    }
    speed.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-rate]");
      if (!b) return;
      player.setRate(Number(b.dataset.rate));
      paintSoundLab();
    });
  }

  const sw = (id, key) => {
    const n = $(`#${id}`);
    if (!n) return;
    n.addEventListener("click", async () => {
      const on = !settings[key];
      updateSettings({ [key]: on });
      const ok = await player.applyProcessing();
      paintSoundLab();
      if (on && !ok) toast("This source can't be processed (no CORS). Use Preview to hear the effect.", { type: "error", timeout: 7000 });
    });
  };
  sw("lofiEnable", "lofiEnabled");
  sw("spatialEnable", "spatialEnabled");

  const bind = (id, key, transform = (v) => v) => {
    const n = $(`#${id}`);
    if (!n) return;
    n.addEventListener("input", () => {
      const raw = Number(n.value);
      setSetting(key, transform(raw));
      n.style.setProperty("--fill", `${((raw - Number(n.min)) / (Number(n.max) - Number(n.min))) * 100}%`);
      player.applyProcessing();
      paintPresets();
    });
  };
  bind("lofiCrush", "lofiCrush", (v) => v / 100);
  bind("lofiTone", "lofiTone");
  bind("lofiCrackle", "lofiCrackle", (v) => v / 100);
  bind("reverbWet", "reverbWet", (v) => v / 100);
  bind("spatialSpeed", "spatialSpeed");
  bind("spatialRadius", "spatialRadius");
  bind("spatialHeight", "spatialHeight");

  const preview = $("#soundPreview");
  if (preview) preview.addEventListener("click", async () => {
    const ok = await player.previewProcessing();
    toast(ok ? "Playing a 6-second sweep through the effect chain" : "Processing is unavailable for this source", { type: ok ? "ok" : "error" });
  });

  const reset = $("#soundReset");
  if (reset) reset.addEventListener("click", () => applyPreset("original"));

  player.addEventListener("processing", paintControls);
  player.addEventListener("playing-track", paintControls);
  player.addEventListener("fx-changed", paintControls);

  paintSoundLab();
  radar();
}

export function activateSoundLab() { paintSoundLab(); radar(); }
export function deactivateSoundLab() { cancelAnimationFrame(radarRaf); radarRaf = 0; }
