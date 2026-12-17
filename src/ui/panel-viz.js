// WavePlay — visualizer panel wiring (canvas lifecycle, modes, low-power guard).
import { $, $$, el } from "../core/dom.js";
import { settings, setSetting, perf } from "../core/settings.js";
import { player, engine } from "../player/player.js";
import { Visualizer, VIZ_MODES } from "../audio/visualizer.js";
import { icon } from "./icons.js";
import { toast } from "./feedback.js";

let viz = null;
let active = false;
let io = null;

function ensureViz() {
  const canvas = $("#vizCanvas");
  if (!canvas || viz) return viz;
  viz = new Visualizer(canvas, {
    mode: settings.vizMode,
    colorA: settings.vizColor,
    colorB: settings.vizColor2,
    sensitivity: settings.vizSensitivity,
    background: settings.vizBg,
    lowPower: perf.lowMemory,
  });
  io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting && active) viz.start();
      else if (!e.isIntersecting) viz.stop();
    }
  }, { threshold: 0.15 });
  io.observe(canvas);
  return viz;
}

function showNote(html) {
  const note = $("#vizNote");
  if (!note) return;
  note.hidden = false;
  note.innerHTML = html;
}

async function startViz() {
  const v = ensureViz();
  if (!v) return;
  if (!settings.vizEnabled) { showNote("Visualisations are switched off. <button class='btn btn-sm' id='vizForce'>Turn them on</button>"); bindForce(); return; }
  if (perf.lowMemory && !settings.vizForce) {
    showNote("This device is in Performance mode, so visualisations stay off by default. <button class='btn btn-sm' id='vizForce'>Enable anyway</button>");
    bindForce();
    return;
  }
  let analyser = null;
  if (engine.canUseFx) {
    const ok = await engine.ensureGraph();
    if (ok) analyser = engine.analyser;
  }
  v.attach(analyser);
  v.start();
  const note = $("#vizNote");
  if (note) {
    if (analyser) note.hidden = true;
    else {
      note.hidden = false;
      note.textContent = "Idle preview — start a local file or a CORS-enabled link for real audio analysis. Remote hosts that block CORS cannot be read by the browser.";
    }
  }
  const stage = document.querySelector(".viz-stage");
  if (stage) stage.classList.toggle("idle", !analyser);
}

function bindForce() {
  const btn = $("#vizForce");
  if (!btn) return;
  btn.addEventListener("click", async () => {
    setSetting("vizEnabled", true);
    setSetting("vizForce", true);
    await startViz();
  });
}

function stopViz() {
  if (viz) viz.stop();
}

export function activateVisualizer() {
  active = true;
  startViz();
}

export function deactivateVisualizer() {
  active = false;
  stopViz();
}

export function initVisualizer() {
  const canvas = $("#vizCanvas");
  if (!canvas) return;
  ensureViz();
  const note = $("#vizNote");
  if (note && perf.lowMemory && !settings.vizForce) {
    note.hidden = false;
    note.innerHTML = "This device is in Performance mode, so visualisations stay off by default. <button class='btn btn-sm' id='vizForce'>Enable anyway</button>";
    bindForce();
  }

  const modes = $("#vizModes");
  if (modes) {
    modes.innerHTML = "";
    for (const m of VIZ_MODES) {
      modes.append(el("button", {
        class: `chip${settings.vizMode === m.id ? " active" : ""}`,
        type: "button",
        "data-viz-mode": m.id,
      }, m.name));
    }
    modes.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-viz-mode]");
      if (!b) return;
      setSetting("vizMode", b.dataset.vizMode);
      $$("[data-viz-mode]", modes).forEach((x) => x.classList.toggle("active", x === b));
      if (viz) viz.setMode(b.dataset.vizMode);
    });
  }

  const sens = $("#vizSens");
  if (sens) {
    sens.value = String(settings.vizSensitivity || 1);
    sens.style.setProperty("--fill", `${((settings.vizSensitivity || 1) / 3) * 100}%`);
    sens.addEventListener("input", () => {
      const v = Number(sens.value);
      sens.style.setProperty("--fill", `${(v / 3) * 100}%`);
      setSetting("vizSensitivity", v);
      if (viz) viz.setSensitivity(v);
    });
  }

  const colorA = $("#vizColorA");
  const colorB = $("#vizColorB");
  if (colorA) {
    colorA.value = settings.vizColor;
    colorA.addEventListener("input", () => {
      setSetting("vizColor", colorA.value);
      if (viz) viz.setColors(colorA.value, settings.vizColor2);
    });
  }
  if (colorB) {
    colorB.value = settings.vizColor2;
    colorB.addEventListener("input", () => {
      setSetting("vizColor2", colorB.value);
      if (viz) viz.setColors(settings.vizColor, colorB.value);
    });
  }

  const bg = $("#vizBg");
  if (bg) {
    bg.value = settings.vizBg;
    bg.addEventListener("change", () => {
      setSetting("vizBg", bg.value);
      if (viz) viz.setBackground(bg.value);
    });
  }

  const fs = $("#vizFullscreen");
  if (fs) fs.addEventListener("click", () => {
    const stage = $(".viz-stage");
    if (!stage) return;
    if (!document.fullscreenElement) stage.requestFullscreen?.().catch(() => toast("Full screen is not available", { type: "error" }));
    else document.exitFullscreen?.();
  });

  player.addEventListener("play", () => { if (active) startViz(); });
  player.addEventListener("playing-track", () => { if (active) startViz(); });
  player.addEventListener("pause", () => stopViz());
  player.addEventListener("playing-track", () => { if (active && !engine.paused) startViz(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopViz();
    else if (active && !engine.paused) startViz();
  });
  window.addEventListener("beforeunload", () => { if (viz) viz.destroy(); });
}
