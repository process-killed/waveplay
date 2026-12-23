// WavePlay — settings view (appearance, performance, playback, data, PWA, about).
import { $, el, downloadBlob } from "../core/dom.js";
import { settings, setSetting, resetSettings, perf, accentContrast } from "../core/settings.js";
import { library } from "../library/library.js";
import { player } from "../player/player.js";
import * as db from "../library/db.js";
import { pwa, canInstall, promptInstall, showInstallHelp, applyUpdate, clearCaches, isStandalone, checkForUpdate } from "../pwa/pwa.js";
import { openInstallOptions } from "../pwa/install-options.js";
import { icon } from "./icons.js";
import { toast, confirmDialog, modal } from "./feedback.js";
import { fmtBytes, fmtTime } from "../core/format.js";
import { BUILD } from "../core/build.js";
import { browserReport } from "../audio/support.js";

const ACCENTS = ["#8b7cff", "#48c6ef", "#ff7a90", "#3ddc97", "#ffb84d", "#c084fc", "#5b8def"];

function row(label, desc, control) {
  return el("div", { class: "setting-row" },
    el("div", { style: { minWidth: "0" } },
      el("div", { class: "s-label", text: label }),
      desc ? el("div", { class: "s-desc", text: desc }) : null,
    ),
    el("div", { class: "s-control" }, control),
  );
}

function switchCtl(checked, onChange, label) {
  const b = el("button", {
    class: "switch", type: "button", role: "switch",
    "aria-checked": checked ? "true" : "false", "aria-label": label || "Toggle",
  });
  b.addEventListener("click", () => {
    const next = b.getAttribute("aria-checked") !== "true";
    b.setAttribute("aria-checked", next ? "true" : "false");
    onChange(next);
  });
  return b;
}

function seg(options, value, onChange) {
  const wrap = el("div", { class: "seg", role: "group" });
  for (const o of options) {
    const b = el("button", {
      type: "button", class: o.value === value ? "active" : "",
      onclick: () => {
        wrap.querySelectorAll("button").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        onChange(o.value);
      },
    }, o.label);
    wrap.append(b);
  }
  return wrap;
}

function section(title, ...children) {
  return el("section", { class: "card", style: { marginBottom: "16px" } },
    el("div", { class: "card-title" }, el("h2", { text: title })),
    ...children,
  );
}

export async function renderSettings() {
  const host = $("#settingsBody");
  if (!host) return;
  host.innerHTML = "";

  /* ---- appearance ---- */
  const accentSwatches = el("div", { class: "row", style: { gap: "6px" } },
    ...ACCENTS.map((c) => el("button", {
      type: "button",
      "aria-label": `Accent ${c}`,
      style: {
        width: "26px", height: "26px", borderRadius: "50%", border: settings.accent === c ? "2px solid var(--text)" : "1px solid var(--line)",
        background: c, cursor: "pointer", padding: "0",
      },
      onclick: () => { setSetting("accent", c); document.documentElement.style.setProperty("--accent-contrast", accentContrast(c)); renderSettings(); },
    })),
    el("input", {
      type: "color", value: settings.accent, "aria-label": "Custom accent colour",
      onchange: (ev) => { setSetting("accent", ev.target.value); document.documentElement.style.setProperty("--accent-contrast", accentContrast(ev.target.value)); renderSettings(); },
    }),
  );

  host.append(section("Appearance",
    row("Theme", "Dark is the default. Light theme keeps the same layout.", seg(
      [{ label: "Dark", value: "dark" }, { label: "Light", value: "light" }],
      settings.theme,
      (v) => setSetting("theme", v),
    )),
    row("Accent colour", "Used for highlights, sliders and the player.", accentSwatches),
    row("Text size", "Scales the whole interface.", seg(
      [{ label: "100%", value: 1 }, { label: "112%", value: 1.12 }, { label: "125%", value: 1.25 }],
      settings.fontScale,
      (v) => setSetting("fontScale", Number(v)),
    )),
    row("Reduce motion", "Turns off animations and transitions.", switchCtl(settings.reducedMotion, (v) => setSetting("reducedMotion", v), "Reduce motion")),
  ));

  /* ---- performance ---- */
  host.append(section("Performance",
    row("Performance mode", `Current profile: ${perf.mode}. Auto picks a mode from device memory and CPU count, and never assumes a fast device.`, seg(
      [{ label: "Auto", value: "auto" }, { label: "Low", value: "performance" }, { label: "Balanced", value: "balanced" }, { label: "Enhanced", value: "enhanced" }],
      settings.perfMode,
      (v) => { setSetting("perfMode", v); renderSettings(); },
    )),
    row("Visualizations", "Real-time audio visuals. Disabled automatically in Performance mode.", switchCtl(settings.vizEnabled, (v) => setSetting("vizEnabled", v), "Visualizations")),
    row("Remember playback position", "Resume long tracks where you left off.", switchCtl(settings.resumePositions, (v) => setSetting("resumePositions", v), "Remember position")),
  ));

  /* ---- playback ---- */
  const cross = el("input", {
    type: "range", min: "0", max: "12", step: "1", value: String(settings.crossfade || 0),
    style: { width: "120px" }, "aria-label": "Crossfade seconds",
  });
  cross.style.setProperty("--fill", `${((settings.crossfade || 0) / 12) * 100}%`);
  cross.addEventListener("input", () => {
    cross.style.setProperty("--fill", `${(Number(cross.value) / 12) * 100}%`);
    setSetting("crossfade", Number(cross.value));
    cross.nextElementSibling.textContent = Number(cross.value) ? `${cross.value}s` : "Off";
  });
  const activeEffects = [
    settings.eqEnabled ? "EQ" : null,
    settings.lofiEnabled ? "Lo-Fi" : null,
    settings.spatialEnabled ? "3D/8D" : null,
    (settings.reverbPreset && settings.reverbPreset !== "off") ? `Reverb (${settings.reverbPreset})` : null,
    Math.abs((settings.rate || 1) - 1) > 0.001 ? `${settings.rate}× speed` : null,
  ].filter(Boolean);

  host.append(section("Get the app",
    row("Android APK", "A real app icon that remembers the files you pick — no repeat file chooser.", el("button", {
      class: "btn btn-sm btn-primary", type: "button", onclick: () => openInstallOptions(),
    }, "Download / Install")),
    row("Install as PWA", isStandalone() ? "Already installed." : "Adds WavePlay to your home screen from this browser.", el("button", {
      class: "btn btn-sm", type: "button", onclick: () => openInstallOptions(),
    }, "Install options")),
  ));

  host.append(section("Sound",
    row("Sound Lab", activeEffects.length ? `Active: ${activeEffects.join(" · ")}` : "No processing — audio plays exactly as recorded.", el("div", { class: "row", style: { gap: "8px" } },
      el("span", { class: `badge ${activeEffects.length ? "badge-accent" : ""}`, text: settings.soundPreset && settings.soundPreset !== "original" ? settings.soundPreset : "original" }),
      el("button", { class: "btn btn-sm", type: "button", onclick: async () => {
        const [{ openFullPlayer }, { openFpPanel }] = await Promise.all([import("./playerbar.js"), import("./fppanel.js")]);
        openFullPlayer(); openFpPanel("spatial");
      } }, "Open Sound Lab"),
    )),
    row("Equalizer", settings.eqEnabled ? `${settings.eqBandCount}-band · ${settings.eqPreset}` : "Bypassed", el("button", {
      class: "btn btn-sm", type: "button", onclick: async () => {
        const [{ openFullPlayer }, { openFpPanel }] = await Promise.all([import("./playerbar.js"), import("./fppanel.js")]);
        openFullPlayer(); openFpPanel("equalizer");
      },
    }, "Open equalizer")),
    row("Reset all processing", "Turns off EQ, lo-fi, 3D audio, reverb and returns speed to 1×.", el("button", {
      class: "btn btn-sm btn-danger", type: "button",
      onclick: async () => {
        const { presetPatch } = await import("../audio/effects.js");
        updateSettings(presetPatch("original"));
        player.setRate(1);
        await player.applyProcessing();
        toast("Processing reset", { type: "ok" });
        renderSettings();
      },
    }, "Reset")),
  ));

  host.append(section("Playback",
    row("Crossfade", "Fades the current track out into the next one.", el("div", { class: "row" }, cross, el("span", { class: "small muted", text: settings.crossfade ? `${settings.crossfade}s` : "Off" }))),
    row("Volume normalisation", "Uses the browser's audio pipeline when available. May not affect every source.", switchCtl(settings.normalize, (v) => setSetting("normalize", v), "Normalise volume")),
    row("Save playback history", "Recently played is stored in this browser only.", switchCtl(settings.historyEnabled, (v) => setSetting("historyEnabled", v), "History")),
    row("Keyboard shortcuts", "Space, arrows, M, F, N, P, L, S and more.", switchCtl(settings.shortcuts, (v) => setSetting("shortcuts", v), "Shortcuts")),
    row("Confirm destructive actions", "Ask before deleting playlists or tracks.", switchCtl(settings.confirmDestructive, (v) => setSetting("confirmDestructive", v), "Confirmations")),
  ));

  /* ---- data ---- */
  const est = await db.storageEstimate();
  const stats = await library.stats();
  const usagePct = est.quota ? Math.min(100, (est.usage / est.quota) * 100) : 0;
  const usageBar = el("div", { class: "progress-track", style: { width: "140px" } }, el("i", { style: { width: `${usagePct}%` } }));

  const dataSection = section("Library & data",
    row("Stored audio files", `${stats.local} local file${stats.local === 1 ? "" : "s"} · ${fmtBytes(stats.bytes)} · ${fmtTime(stats.totalDuration)} of audio`, switchCtl(settings.storeFiles, (v) => {
      setSetting("storeFiles", v);
      toast(v ? "New imports will be kept for offline playback" : "New imports will only keep metadata", { type: "info" });
    }, "Store files")),
    row("Storage used", `${fmtBytes(est.usage)} of ${fmtBytes(est.quota)} available${db.isMemoryMode() ? " · private mode: data is not saved" : ""}`, usageBar),
    row("Export backup", "Settings and playlists as JSON. Audio files are not included.", el("button", {
      class: "btn btn-sm", type: "button",
      onclick: async () => {
        const payload = {
          app: "WavePlay", version: BUILD.version, exportedAt: new Date().toISOString(),
          settings: { ...settings }, playlists: library.playlists,
          tracks: library.tracks.map((t) => ({ ...t, blob: undefined, artBlob: undefined })),
        };
        downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), "waveplay-backup.json");
        toast("Backup downloaded", { type: "ok" });
      },
    }, "Export")),
    row("Clear history", "Removes the recently played list and recent links.", el("button", {
      class: "btn btn-sm btn-danger", type: "button",
      onclick: async () => {
        if (!(await confirmDialog({ title: "Clear history?", message: "Recently played tracks and recent links will be removed from this browser.", confirmLabel: "Clear" }))) return;
        await library.clearHistory();
        await library.clearUrls();
        toast("History cleared", { type: "ok" });
        renderSettings();
      },
    }, "Clear")),
    row("Clear application cache", "Frees the cached app shell. The app will re-download on next load.", el("button", {
      class: "btn btn-sm", type: "button",
      onclick: async () => {
        await clearCaches();
        toast("Cache cleared — reload to fetch a fresh copy", { type: "ok" });
        renderSettings();
      },
    }, "Clear cache")),
    row("Delete all local data", "Removes tracks, playlists, history, presets and settings from this browser.", el("button", {
      class: "btn btn-sm btn-danger", type: "button",
      onclick: async () => {
        if (!(await confirmDialog({ title: "Delete all local data?", message: "This cannot be undone. Your audio files on disk are not affected.", confirmLabel: "Delete everything" }))) return;
        await db.deleteDatabase();
        try { localStorage.clear(); } catch { /* ignore */ }
        location.reload();
      },
    }, "Delete")),
  );
  host.append(dataSection);

  /* ---- app ---- */
  const installed = isStandalone();
  host.append(section("App",
    row("Installation", installed ? "WavePlay is installed and opens in its own window." : "Install WavePlay for offline use and a cleaner window.", installed
      ? el("span", { class: "badge badge-ok", text: "Installed" })
      : el("button", { class: "btn btn-sm btn-primary", type: "button", onclick: () => openInstallOptions() }, el("span", { html: icon("install", "ico-sm") }), "Install")),
    row("Updates", pwa.updateReady ? "A new version is ready to load." : "WavePlay checks for updates in the background.", el("div", { class: "row" },
      pwa.updateReady
        ? el("button", { class: "btn btn-sm btn-primary", type: "button", onclick: () => applyUpdate() }, "Update now")
        : el("button", {
          class: "btn btn-sm", type: "button",
          onclick: async () => {
            const ok = await checkForUpdate();
            toast(ok ? "Checked for updates" : "Update check unavailable (no service worker)", { type: ok ? "ok" : "info" });
          },
        }, "Check now"),
    )),
    row("Reset settings", "Restores every preference to its default value.", el("button", {
      class: "btn btn-sm", type: "button",
      onclick: async () => {
        if (!(await confirmDialog({ title: "Reset settings?", message: "Your library and playlists stay. Preferences return to defaults.", confirmLabel: "Reset" }))) return;
        resetSettings();
        renderSettings();
        toast("Settings reset", { type: "ok" });
      },
    }, "Reset")),
  ));

  /* ---- format support ---- */
  const formats = browserReport();
  host.append(section("Format support in this browser",
    el("p", { class: "small muted", style: { marginTop: "-6px" } },
      "Browsers decode a fixed set of codecs. This list is what your browser reports right now — not a promise."),
    el("div", { class: "fmt-grid" },
      ...formats.map((f) => el("div", { class: `fmt-row ${f.supported ? "ok" : "no"}` },
        el("span", { class: "fmt-dot" }),
        el("span", { class: "fmt-label", text: f.label }),
        el("span", { class: "fmt-state", text: f.supported ? (f.level === "probably" ? "Supported" : "Maybe") : "Not supported" }),
      )),
    ),
  ));

  /* ---- shortcuts + about ---- */
  const shortcuts = [
    ["Space", "Play / pause"], ["← / →", "Rewind / forward 5s"], ["↑ / ↓", "Volume"],
    ["M", "Mute"], ["F", "Full-screen player"], ["N / P", "Next / previous"],
    ["L", "Loop mode"], ["S", "Shuffle"], ["/", "Search"], ["Ctrl/⌘ + K", "Command palette"],
    ["Esc", "Close panel"], ["?", "This shortcut list"],
  ];
  host.append(section("Keyboard shortcuts",
    el("div", { class: "kbd-guide" }, ...shortcuts.map(([k, d]) => el("div", {}, el("span", { text: d }), el("kbd", { text: k })))),
  ));

  host.append(section("About",
    el("div", { class: "spec-list" },
      el("div", {}, el("b", { text: "WavePlay" }), " — free online audio player, 100% browser-based."),
      el("div", {}, el("b", { text: "Version: " }), `${BUILD.version} · build ${BUILD.stamp}`),
      el("div", {}, el("b", { text: "Privacy: " }), "no accounts, no tracking, no uploads. Everything stays on this device."),
      el("div", { class: "row wrap", style: { gap: "10px", marginTop: "8px" } },
        el("a", { class: "btn btn-sm", href: "../help/", text: "Help centre" }),
        el("a", { class: "btn btn-sm", href: "../support/", text: "Support" }),
        el("a", { class: "btn btn-sm", href: "../privacy/", text: "Privacy" }),
        el("a", { class: "btn btn-sm", href: "https://github.com/process-killed", target: "_blank", rel: "noopener", text: "GitHub" }),
      ),
    ),
  ));
}

export function initSettings() {
  const btn = $("#settingsShortcuts");
  if (btn) btn.addEventListener("click", () => { location.hash = "#/settings"; });
  player.addEventListener("rate", () => {});
}
