// WavePlay — tiny bootstrap for static content pages (icons + saved theme).
import { injectSprite, hydrateIcons } from "../ui/icons.js";

try {
  const raw = localStorage.getItem("waveplay.settings.v1");
  if (raw) {
    const s = JSON.parse(raw);
    if (s && s.theme === "light") document.documentElement.dataset.theme = "light";
    if (s && s.accent) document.documentElement.style.setProperty("--accent", s.accent);
  }
} catch { /* storage blocked — keep defaults */ }

injectSprite();
hydrateIcons();

// content pages: same update banner as the app
import("./../pwa/update.js").then((m) => m.initUpdateWatch()).catch(() => {});
