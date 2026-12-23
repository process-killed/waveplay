// WavePlay — command palette, keyboard shortcuts, global search.
import { $, $$, el, isEditableTarget } from "../core/dom.js";
import { settings, setSetting } from "../core/settings.js";
import { library } from "../library/library.js";
import { player, engine } from "../player/player.js";
import { icon } from "./icons.js";
import { modal, toast } from "./feedback.js";
import { showView } from "./router.js";
import { speedDialog, openFullPlayer, closeFullPlayer, syncPlayerUI } from "./playerbar.js";
import { openFpPanel } from "./fppanel.js";
import { openInstallOptions } from "../pwa/install-options.js";
import { playFromList } from "./trackrow.js";
import { canInstall, promptInstall, showInstallHelp } from "../pwa/pwa.js";
import { page } from "../core/paths.js";

/* ------------------------------- palette ------------------------------- */

function commands() {
  const base = [
    { label: "Play / pause", icon: "play", run: () => player.toggle(), kbd: "Space" },
    { label: "Next track", icon: "next", run: () => player.next(), kbd: "N" },
    { label: "Previous track", icon: "prev", run: () => player.prev(), kbd: "P" },
    { label: "Toggle shuffle", icon: "shuffle", run: () => player.setShuffle(), kbd: "S" },
    { label: "Cycle repeat", icon: "repeat", run: () => player.cycleRepeat(), kbd: "L" },
    { label: "Playback speed…", icon: "speed", run: () => speedDialog() },
    { label: "Open full player", icon: "fullscreen", run: () => openFullPlayer(), kbd: "F" },
    { label: "Go to Home", icon: "home", run: () => showView("home", { push: true }) },
    { label: "Go to Library", icon: "music", run: () => showView("library", { push: true }) },
    { label: "Go to Playlists", icon: "list", run: () => showView("playlists", { push: true }) },
    { label: "Equalizer (in player)", icon: "sliders", run: () => { openFullPlayer(); openFpPanel("equalizer"); } },
    { label: "Sound Lab (in player)", icon: "headphones", run: () => { openFullPlayer(); openFpPanel("spatial"); } },
    { label: "Visualizer (in player)", icon: "activity", run: () => { openFullPlayer(); openFpPanel("visualizer"); } },
    { label: "Go to Settings", icon: "settings", run: () => showView("settings", { push: true }) },
    { label: "Add files to library", icon: "upload", run: () => $("#fileInput") && $("#fileInput").click() },
    { label: "Embed generator", icon: "code", run: () => { location.href = page("embed-generator/"); } },
    { label: "Audio tools", icon: "scissors", run: () => { location.href = page("tools/"); } },
    { label: "Install app", icon: "install", run: () => openInstallOptions() },
    { label: "Keyboard shortcuts", icon: "keyboard", run: () => showShortcuts(), kbd: "?" },
    { label: "Help centre", icon: "info", run: () => { location.href = page("help/"); } },
  ];
  const tracks = library.search("").slice(0, 40).map((t) => ({
    label: t.title,
    sub: t.artist || (t.source === "url" ? "Audio link" : "Local file"),
    icon: "music",
    run: () => playFromList(t),
  }));
  return [...base, ...tracks];
}

export function openPalette() {
  if ($("#wpPalette")) return;
  const input = el("input", { type: "search", placeholder: "Search tracks or type a command…", "aria-label": "Command palette" });
  const list = el("div", { class: "palette-list" });
  const box = el("div", { class: "palette-box" }, input, list);
  const overlay = el("div", { class: "palette", id: "wpPalette", role: "dialog", "aria-label": "Command palette" }, box);
  let items = [];
  let sel = 0;

  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); };
  const renderList = (q = "") => {
    const all = commands();
    const needle = q.trim().toLowerCase();
    items = (needle ? all.filter((c) => `${c.label} ${c.sub || ""}`.toLowerCase().includes(needle)) : all).slice(0, 24);
    sel = 0;
    list.innerHTML = "";
    if (!items.length) {
      list.append(el("div", { class: "palette-empty", text: "No matches" }));
      return;
    }
    items.forEach((c, i) => {
      const b = el("button", {
        class: `palette-item${i === 0 ? " sel" : ""}`, type: "button",
        onclick: () => { close(); c.run(); },
        onmouseenter: () => { sel = i; paintSel(); },
      },
        el("span", { html: icon(c.icon, "ico-sm") }),
        el("span", { class: "grow", text: c.label }),
        c.sub ? el("span", { class: "small muted", text: c.sub }) : null,
        c.kbd ? el("span", { class: "kbd", text: c.kbd }) : null,
      );
      list.append(b);
    });
  };
  const paintSel = () => {
    $$(".palette-item", list).forEach((n, i) => n.classList.toggle("sel", i === sel));
    const node = list.children[sel];
    if (node && node.scrollIntoView) node.scrollIntoView({ block: "nearest" });
  };
  const onKey = (ev) => {
    if (ev.key === "Escape") { ev.stopPropagation(); close(); }
    else if (ev.key === "ArrowDown") { ev.preventDefault(); sel = Math.min(items.length - 1, sel + 1); paintSel(); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); sel = Math.max(0, sel - 1); paintSel(); }
    else if (ev.key === "Enter") {
      ev.preventDefault();
      const c = items[sel];
      if (c) { close(); c.run(); }
    }
  };
  input.addEventListener("input", () => renderList(input.value));
  document.addEventListener("keydown", onKey, true);
  overlay.addEventListener("click", (ev) => { if (ev.target === overlay) close(); });
  document.body.append(overlay);
  renderList("");
  setTimeout(() => input.focus(), 20);
}

/* ------------------------------- shortcuts ------------------------------- */

export function showShortcuts() {
  const rows = [
    ["Space", "Play / pause"], ["← →", "Rewind / forward"], ["↑ ↓", "Volume"],
    ["M", "Mute"], ["F", "Full-screen player"], ["N", "Next track"], ["P", "Previous track"],
    ["L", "Loop mode"], ["S", "Shuffle"], ["/", "Focus search"], ["Ctrl/⌘ + K", "Command palette"],
    ["Esc", "Close panel"], ["?", "Show this list"],
  ];
  modal({
    title: "Keyboard shortcuts",
    body: el("div", { class: "kbd-guide" }, ...rows.map(([k, d]) => el("div", {}, el("span", { text: d }), el("kbd", { text: k })))),
    actions: [{ label: "Close", kind: "primary" }],
  });
}

function onKeyDown(ev) {
  if (isEditableTarget(ev.target)) return;
  if ($("#wpPalette") || document.querySelector(".modal-backdrop")) return;

  const meta = ev.ctrlKey || ev.metaKey;
  if (meta && ev.key.toLowerCase() === "k") { ev.preventDefault(); openPalette(); return; }
  if (meta || ev.altKey) return;

  switch (ev.key) {
    case " ":
      if (ev.target instanceof Element && ev.target.closest("button, a, [role=button]")) return;
      ev.preventDefault(); player.toggle(); break;
    case "ArrowLeft": ev.preventDefault(); player.seekBy(-5); break;
    case "ArrowRight": ev.preventDefault(); player.seekBy(10); break;
    case "ArrowUp": ev.preventDefault(); player.setVolume(Math.min(1, settings.volume + 0.05)); syncPlayerUI(); break;
    case "ArrowDown": ev.preventDefault(); player.setVolume(Math.max(0, settings.volume - 0.05)); syncPlayerUI(); break;
    case "m": case "M": player.toggleMute(); syncPlayerUI(); break;
    case "f": case "F": openFullPlayer(); break;
    case "n": case "N": player.next(); break;
    case "p": case "P": player.prev(); break;
    case "l": case "L": player.cycleRepeat(); syncPlayerUI(); break;
    case "s": case "S": player.setShuffle(); syncPlayerUI(); break;
    case "/": {
      const s = $("#globalSearch");
      if (s) { ev.preventDefault(); s.focus(); }
      break;
    }
    case "?": showShortcuts(); break;
    case "Escape": closeFullPlayer(); break;
    default: break;
  }
}

export function initOverlays() {
  document.addEventListener("keydown", (ev) => {
    if (!settings.shortcuts && ev.key !== "Escape") return;
    onKeyDown(ev);
  });

  const paletteBtn = $("#paletteBtn");
  if (paletteBtn) paletteBtn.addEventListener("click", openPalette);

  const search = $("#globalSearch");
  if (search) {
    search.addEventListener("input", () => {
      const v = search.value.trim();
      if (!v) return;
      showView("library", { push: true });
      const libSearch = $("#libSearch");
      if (libSearch) {
        libSearch.value = v;
        libSearch.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    search.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); showView("library", { push: true }); }
    });
  }

  const themeBtn = $("#themeToggle");
  if (themeBtn) themeBtn.addEventListener("click", () => {
    const next = settings.theme === "dark" ? "light" : "dark";
    setSetting("theme", next);
    themeBtn.innerHTML = icon(next === "dark" ? "moon" : "sun");
    toast(`${next === "dark" ? "Dark" : "Light"} theme`, { timeout: 1500 });
  });
  if (themeBtn) themeBtn.innerHTML = icon(settings.theme === "dark" ? "moon" : "sun");

  const queueBtn = $("#queueToggle");
  if (queueBtn) queueBtn.addEventListener("click", () => {
    const app = $("#app");
    app.classList.toggle("with-queue");
    queueBtn.setAttribute("aria-pressed", app.classList.contains("with-queue") ? "true" : "false");
  });

  document.addEventListener("waveplay:view", () => {
    const search2 = $("#globalSearch");
    if (search2) search2.value = "";
  });
}
