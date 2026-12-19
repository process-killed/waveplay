// WavePlay — hash router for the app views (works with back/forward buttons).
import { $$ } from "../core/dom.js";
import { renderHome, renderLibrary, renderPlaylists } from "./views.js";
import { renderEqualizer } from "./panel-eq.js";
import { activateVisualizer, deactivateVisualizer } from "./panel-viz.js";
import { renderSettings } from "./settings-view.js";
import { activateSoundLab, deactivateSoundLab } from "./panel-sound.js";

export const VIEWS = ["home", "library", "playlists", "visualizer", "equalizer", "spatial", "tools", "embedgen", "settings"];
let current = "home";

const renderers = {
  home: renderHome,
  library: renderLibrary,
  playlists: renderPlaylists,
  equalizer: renderEqualizer,
  settings: renderSettings,
  visualizer: () => {},
  spatial: () => {},
  tools: () => loadFrame("frameTools", "tools/?embed=1"),
  embedgen: () => loadFrame("frameEmbed", "embed-generator/?embed=1"),
};

import { page } from "../core/paths.js";

/** Studio pages run in an iframe so navigating never unloads the audio player. */
function loadFrame(id, path) {
  const frame = document.getElementById(id);
  if (!frame) return;
  const url = page(path);
  if (frame.dataset.loaded !== url) {
    frame.src = url;
    frame.dataset.loaded = url;
  }
}

export function parseHash() {
  const m = String(location.hash || "").match(/^#\/?([a-z-]+)/i);
  const name = m ? m[1].toLowerCase() : "home";
  return VIEWS.includes(name) ? name : "home";
}

export function showView(name, { push = false } = {}) {
  const view = VIEWS.includes(name) ? name : "home";
  if (push && parseHash() !== view) {
    location.hash = `#/${view}`;
    return;
  }
  if (current === "visualizer" && view !== "visualizer") deactivateVisualizer();
  if (current === "spatial" && view !== "spatial") deactivateSoundLab();
  current = view;

  for (const id of VIEWS) {
    const section = document.getElementById(`view-${id}`);
    if (section) section.classList.toggle("active", id === view);
  }
  $$("[data-view]").forEach((n) => {
    const on = n.dataset.view === view;
    n.classList.toggle("active", on);
    if (on) n.setAttribute("aria-current", "page");
    else n.removeAttribute("aria-current");
  });
  const render = renderers[view];
  if (render) Promise.resolve(render()).catch((err) => console.warn("[WavePlay] view render failed", view, err));
  if (view === "visualizer") activateVisualizer();
  if (view === "spatial") activateSoundLab();
  const main = document.getElementById("main");
  if (main && push) main.scrollIntoView({ block: "start", behavior: "auto" });
  document.dispatchEvent(new CustomEvent("waveplay:view", { detail: { view } }));
}

export function initRouter() {
  window.addEventListener("hashchange", () => showView(parseHash()));
  document.addEventListener("click", (ev) => {
    const link = ev.target instanceof Element ? ev.target.closest("[data-view]") : null;
    if (!link) return;
    ev.preventDefault();
    showView(link.dataset.view, { push: true });
  });
  showView(parseHash());
}
