// WavePlay — panels that open *inside* the full player (equalizer, Sound Lab,
// visualizer) instead of navigating to another page.
import { $ } from "../core/dom.js";
import { renderEqualizer } from "./panel-eq.js";
import { activateSoundLab, deactivateSoundLab } from "./panel-sound.js";
import { activateVisualizer, deactivateVisualizer } from "./panel-viz.js";

const TITLES = { equalizer: "Equalizer", spatial: "Sound Lab", visualizer: "Visualizer" };
let current = null;
let home = null;

export const fpPanelOpen = () => current;

export function openFpPanel(name) {
  const panel = $("#fpPanel");
  const body = $("#fpPanelBody");
  const section = document.getElementById(`view-${name}`);
  if (!panel || !body || !section) return;

  if (current === name) { closeFpPanel(); return; }
  if (current) closeFpPanel();

  home = { node: section, parent: section.parentElement, next: section.nextSibling };
  body.append(section);
  section.classList.add("active", "fp-embedded");
  panel.hidden = false;
  const title = $("#fpPanelTitle");
  if (title) title.textContent = TITLES[name] || name;
  current = name;

  if (name === "equalizer") renderEqualizer();
  if (name === "spatial") activateSoundLab();
  if (name === "visualizer") activateVisualizer();
  body.scrollTop = 0;
  document.querySelectorAll("[data-panel]").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.panel === name);
  });
}

export function closeFpPanel() {
  if (!current) return;
  if (current === "spatial") deactivateSoundLab();
  if (current === "visualizer") deactivateVisualizer();
  if (home && home.node) {
    home.node.classList.remove("fp-embedded", "active");
    if (home.next && home.next.parentElement === home.parent) home.parent.insertBefore(home.node, home.next);
    else home.parent.append(home.node);
  }
  current = null;
  home = null;
  const panel = $("#fpPanel");
  if (panel) panel.hidden = true;
  document.querySelectorAll("[data-panel]").forEach((b) => b.classList.remove("is-active"));
}

document.addEventListener("waveplay:view", () => { if (current) closeFpPanel(); });
