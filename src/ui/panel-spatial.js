// WavePlay — 3D / 8D spatial audio panel (HRTF panner, orbit, room reverb).
import { $, $$, el } from "../core/dom.js";
import { settings, setSetting, updateSettings } from "../core/settings.js";
import { player, engine } from "../player/player.js";
import { icon } from "./icons.js";
import { toast } from "./feedback.js";

const PRESETS = [
  { id: "off", name: "Off", desc: "Plain stereo, no spatial processing." },
  { id: "8d", name: "8D Orbit", desc: "The sound circles your head, slowly." },
  { id: "8d-fast", name: "8D Fast", desc: "Faster orbit for energetic tracks." },
  { id: "3d-wide", name: "3D Wide", desc: "Wide stage, sound sits beside you." },
  { id: "front", name: "Front Stage", desc: "Close and centred, like a speaker in front." },
  { id: "hall", name: "Concert Hall", desc: "Distant with a long, wet reverb tail." },
  { id: "orbit-reverb", name: "Orbit + Reverb", desc: "Rotating source inside a large room." },
];

let radarRaf = 0;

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

    // rings
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath(); ctx.arc(cx, cy, (R * i) / 3, 0, Math.PI * 2); ctx.stroke();
    }
    // head
    const active = engine.spatialActive;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = active ? "rgba(139,124,255,0.22)" : "rgba(255,255,255,0.05)";
    ctx.fill();
    ctx.strokeStyle = active ? "#8b7cff" : "rgba(255,255,255,0.18)";
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
    // ears
    ctx.fillStyle = active ? "#8b7cff" : "rgba(255,255,255,0.2)";
    ctx.beginPath(); ctx.arc(cx - R * 0.22, cy, R * 0.05, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + R * 0.22, cy, R * 0.05, 0, Math.PI * 2); ctx.fill();

    // source
    const s = engine.spatial || { angle: 0, radius: 2.2 };
    const dist = Math.min(1, (s.radius || 2.2) / 5);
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

function stopRadar() { cancelAnimationFrame(radarRaf); radarRaf = 0; }

function paint() {
  const enabled = settings.spatialEnabled;
  const sw = $("#spatialEnable");
  if (sw) sw.setAttribute("aria-checked", enabled ? "true" : "false");
  $$("#spatialPresets [data-spatial]").forEach((b) => {
    b.classList.toggle("active", b.dataset.spatial === settings.spatialPreset && enabled);
  });
  const speed = $("#spatialSpeed");
  if (speed) { speed.value = String(settings.spatialSpeed ?? 0.09); speed.style.setProperty("--fill", `${((settings.spatialSpeed ?? 0.09) / 0.4) * 100}%`); }
  const radius = $("#spatialRadius");
  if (radius) { radius.value = String(settings.spatialRadius ?? 2.4); radius.style.setProperty("--fill", `${((settings.spatialRadius ?? 2.4) / 5) * 100}%`); }
  const wet = $("#spatialWet");
  if (wet) { wet.value = String(Math.round((settings.spatialWet ?? 0.18) * 100)); wet.style.setProperty("--fill", `${(settings.spatialWet ?? 0.18) * 100}%`); }
  const height = $("#spatialHeight");
  if (height) { height.value = String(settings.spatialHeight ?? 0); height.style.setProperty("--fill", `${(((settings.spatialHeight ?? 0) + 2) / 4) * 100}%`); }

  const desc = $("#spatialDesc");
  const preset = PRESETS.find((p) => p.id === settings.spatialPreset);
  if (desc) desc.textContent = preset ? preset.desc : "";
  const state = $("#spatialState");
  if (state) {
    if (!enabled) state.textContent = "Off";
    else if (!engine.canUseFx && player.current) state.textContent = "Unavailable for this source";
    else state.textContent = "Active";
  }
  const note = $("#spatialCorsNote");
  if (note) note.hidden = !(enabled && !engine.canUseFx && player.current);
}

async function apply() {
  await player.applyProcessing();
  paint();
  radar();
}

export function activateSpatial() { paint(); radar(); }
export function deactivateSpatial() { stopRadar(); }

export function initSpatial() {
  const host = $("#spatialPresets");
  if (host) {
    host.innerHTML = "";
    for (const p of PRESETS) {
      host.append(el("button", { class: "chip", type: "button", "data-spatial": p.id }, p.name));
    }
    host.addEventListener("click", async (ev) => {
      const b = ev.target.closest("[data-spatial]");
      if (!b) return;
      const id = b.dataset.spatial;
      if (id === "off") {
        updateSettings({ spatialEnabled: false, spatialPreset: "off" });
      } else {
        const map = { "8d": [0.09, 2.4, 0, 0.18], "8d-fast": [0.22, 3, 0, 0.14], "3d-wide": [0, 4, 0, 0.1], front: [0, 1.6, 0, 0.05], hall: [0.03, 3.2, 1.2, 0.42], "orbit-reverb": [0.14, 3.4, 0.6, 0.3] }[id] || [0.09, 2.4, 0, 0.18];
        updateSettings({
          spatialEnabled: true, spatialPreset: id,
          spatialSpeed: map[0], spatialRadius: map[1], spatialHeight: map[2], spatialWet: map[3],
        });
      }
      await apply();
      toast(id === "off" ? "3D audio off" : `3D audio: ${b.textContent}`, { type: "ok", timeout: 1800 });
    });
  }

  const sw = $("#spatialEnable");
  if (sw) sw.addEventListener("click", async () => {
    const on = !settings.spatialEnabled;
    updateSettings({ spatialEnabled: on, spatialPreset: on && settings.spatialPreset === "off" ? "8d" : settings.spatialPreset });
    await apply();
    if (on && !engine.canUseFx && player.current) {
      toast("This source can't be processed (no CORS headers). Try a local file or press Preview sound.", { type: "error", timeout: 7000 });
    }
  });

  const bind = (id, key, transform, after) => {
    const n = $(`#${id}`);
    if (!n) return;
    n.addEventListener("input", () => {
      const v = transform(Number(n.value));
      setSetting(key, v);
      if (!settings.spatialEnabled) { setSetting("spatialEnabled", true); }
      n.style.setProperty("--fill", `${((Number(n.value) - Number(n.min)) / (Number(n.max) - Number(n.min))) * 100}%`);
      if (after) after(v);
      player.applyProcessing().then(paint);
    });
  };
  bind("spatialSpeed", "spatialSpeed", (v) => v);
  bind("spatialRadius", "spatialRadius", (v) => v);
  bind("spatialHeight", "spatialHeight", (v) => v);
  bind("spatialWet", "spatialWet", (v) => v / 100);

  const preview = $("#spatialPreview");
  if (preview) preview.addEventListener("click", async () => {
    const ok = await player.previewProcessing();
    toast(ok ? "Playing a test sweep through the 3D panner" : "Audio processing is unavailable for this source", { type: ok ? "ok" : "error" });
  });

  player.addEventListener("playing-track", paint);
  player.addEventListener("fx-changed", paint);
  player.addEventListener("processing", paint);
  paint();
  radar();
}
