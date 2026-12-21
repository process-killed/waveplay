// WavePlay — player bar + full-screen player (driven by [data-bind] hooks).
import { $, $$, el } from "../core/dom.js";
import { fmtTime } from "../core/format.js";
import { clamp } from "../core/dom.js";
import { settings, updateSettings } from "../core/settings.js";
import { player, engine } from "../player/player.js";
import { library, libraryEvents } from "../library/library.js";
import { icon } from "./icons.js";
import { coverMarkup } from "./cover.js";
import { openFpPanel, closeFpPanel } from "./fppanel.js";
import { modal, toast } from "./feedback.js";

let seeking = false;
let lastArtKey = null;
let posTick = 0;
const bindCache = new Map();

function bind(name) {
  let list = bindCache.get(name);
  if (!list) { list = $$(`[data-bind="${name}"]`); bindCache.set(name, list); }
  return list;
}

/** Call after DOM changes that add/remove bound nodes. */
export function refreshBindings() { bindCache.clear(); }

function setPlayIcons() {
  const paused = engine.paused;
  const markup = icon(paused ? "play" : "pause", "fill");
  for (const b of bind("play")) {
    b.innerHTML = markup;
    b.setAttribute("aria-label", paused ? "Play" : "Pause");
    b.dataset.state = paused ? "paused" : "playing";
  }
}

function paintArt(track) {
  const key = track ? `${track.id}:${!!track.artBlob}` : "none";
  if (key === lastArtKey) return;
  lastArtKey = key;
  for (const node of bind("art")) {
    node.innerHTML = track ? coverMarkup(track, { size: 96 }) : icon("music", "ico-lg");
    node.classList.toggle("has-art", !!(track && library.artUrl(track)));
  }
}

function seekTo(fraction) {
  const dur = player.duration;
  if (!dur || player.isLive) return;
  player.seek(fraction * dur);
}

export function syncPlayerUI() {
  const t = player.current;
  const dur = player.duration;
  const live = player.isLive && !dur;
  const cur = engine.currentTime;

  for (const n of bind("title")) n.textContent = t ? t.title : "Nothing playing";
  for (const n of bind("sub")) n.textContent = t ? (t.artist || (t.source === "url" ? "Audio link" : "Local file")) : "Add a file or paste an audio link";
  paintArt(t);

  for (const n of bind("cur")) n.textContent = live ? "LIVE" : fmtTime(cur);
  for (const n of bind("dur")) n.textContent = live ? "" : dur ? fmtTime(dur) : "--:--";
  const pct = dur ? Math.min(100, (cur / dur) * 100) : 0;
  for (const n of bind("seek")) {
    if (!seeking) n.value = String(dur ? Math.round((cur / dur) * 1000) : 0);
    n.style.setProperty("--fill", `${pct}%`);
    const seekable = engine.isSeekable;
    n.disabled = live || !dur || !seekable;
    n.title = !seekable && !live ? "This audio host does not support seeking" : "";
    n.setAttribute("aria-valuetext", live ? "Live stream" : `${fmtTime(cur)} of ${fmtTime(dur)}`);
  }
  for (const n of bind("progress")) n.style.setProperty("--fill", `${pct}%`);
  for (const n of bind("progressline")) n.style.width = `${pct}%`;
  for (const n of bind("fav")) {
    n.classList.toggle("fav-on", !!(t && t.fav));
    n.setAttribute("aria-pressed", t && t.fav ? "true" : "false");
    n.innerHTML = icon("heart", t && t.fav ? "fill" : "");
  }
  for (const n of bind("speed")) n.textContent = `${engine.rate}×`;
  for (const n of bind("volume")) {
    if (document.activeElement !== n) n.value = String(Math.round((settings.muted ? 0 : settings.volume) * 100));
    n.style.setProperty("--fill", `${(settings.muted ? 0 : settings.volume) * 100}%`);
  }
  for (const n of bind("mute")) n.innerHTML = icon(settings.muted || settings.volume === 0 ? "mute" : settings.volume < 0.5 ? "volume1" : "volume");
  for (const n of bind("shuffle")) {
    n.setAttribute("aria-pressed", settings.shuffle ? "true" : "false");
    n.classList.toggle("is-active", !!settings.shuffle);
  }
  for (const n of bind("repeat")) {
    const mode = settings.repeat;
    n.innerHTML = icon(mode === "one" ? "repeat1" : "repeat");
    n.setAttribute("aria-pressed", mode !== "off" ? "true" : "false");
    n.classList.toggle("is-active", mode !== "off");
    n.title = `Repeat: ${mode === "off" ? "off" : mode === "all" ? "playlist" : "track"} (L)`;
  }
  for (const n of bind("ab")) {
    const { a, b } = player.ab;
    n.textContent = a === null ? "A–B" : b === null ? `A ${fmtTime(a)}` : `${fmtTime(a)}–${fmtTime(b)}`;
    n.classList.toggle("is-active", a !== null);
  }
  for (const n of bind("queuecount")) n.textContent = String(player.queue.length);
  for (const n of bind("libcount")) n.textContent = String(library.tracks.length);
  for (const n of bind("spatial")) {
    n.classList.toggle("is-active", !!settings.spatialEnabled);
    n.setAttribute("aria-pressed", settings.spatialEnabled ? "true" : "false");
  }
  setPlayIcons();
  document.body.classList.toggle("is-playing", !engine.paused);
  document.body.classList.toggle("has-track", !!t);
}

export function speedDialog() {
  const body = el("div", { class: "stack" });
  const chips = el("div", { class: "eq-preset-list" });
  const rates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const paint = () => {
    chips.innerHTML = "";
    for (const r of rates) {
      chips.append(el("button", {
        class: `chip ${Math.abs(engine.rate - r) < 0.001 ? "active" : ""}`,
        type: "button",
        onclick: () => { player.setRate(r); paint(); syncPlayerUI(); },
      }, `${r}×`));
    }
  };
  paint();
  const custom = el("input", { class: "input", type: "number", min: "0.25", max: "3", step: "0.05", value: String(engine.rate), "aria-label": "Custom speed" });
  body.append(
    el("p", { class: "small muted", text: "Playback speed from 0.25× to 3×. Pitch is preserved where the browser supports it." }),
    chips,
    el("div", { class: "field-row" },
      custom,
      el("button", {
        class: "btn", type: "button",
        onclick: () => {
          const v = clamp(Number(custom.value) || 1, 0.25, 3);
          player.setRate(v);
          custom.value = String(v);
          paint(); syncPlayerUI();
        },
      }, "Set"),
      el("button", { class: "btn btn-ghost", type: "button", onclick: () => { player.setRate(1); custom.value = "1"; paint(); syncPlayerUI(); } }, "Reset"),
    ),
  );
  modal({ title: "Playback speed", body });
}

function sleepDialog() {
  const body = el("div", { class: "stack" },
    el("p", { class: "small muted", text: "Playback fades out and pauses when the timer ends." }),
  );
  const row = el("div", { class: "eq-preset-list" });
  for (const min of [5, 10, 15, 30, 45, 60, 90]) {
    row.append(el("button", {
      class: "chip", type: "button",
      onclick: () => {
        player.setSleepTimer(min);
        toast(`Sleep timer set for ${min} minutes`, { type: "ok" });
        syncPlayerUI();
      },
    }, `${min} min`));
  }
  body.append(row, el("button", {
    class: "btn btn-ghost btn-block", type: "button",
    onclick: () => { player.clearSleepTimer(); toast("Sleep timer cancelled"); syncPlayerUI(); },
  }, "Cancel timer"));
  modal({ title: "Sleep timer", body });
}

function handleAction(action, node) {
  switch (action) {
    case "play": player.toggle(); break;
    case "next": player.next(); break;
    case "prev": player.prev(); break;
    case "shuffle": player.setShuffle(); syncPlayerUI(); break;
    case "repeat": player.cycleRepeat(); syncPlayerUI(); break;
    case "fav": {
      const t = player.current;
      if (!t) { toast("Nothing is playing yet", { type: "info" }); break; }
      (async () => {
        let track = library.getTrack(t.id);
        if (!track && t.source === "url") {
          track = await library.addUrlTrack({ url: t.url, title: t.title, artist: t.artist, corsOk: !!t.corsOk });
          toast("Saved to your library", { type: "ok", timeout: 2000 });
        }
        if (!track) { toast("This track is not in your library", { type: "info" }); return; }
        const fav = await library.toggleFav(track.id);
        t.fav = !!fav;
        syncPlayerUI();
        toast(fav ? "Added to favourites" : "Removed from favourites", { type: "ok", timeout: 2200 });
      })();
      break;
    }
    case "mute": player.toggleMute(); syncPlayerUI(); break;
    case "volume-down": player.setVolume(settings.volume - 0.05); syncPlayerUI(); break;
    case "volume-up": player.setVolume(settings.volume + 0.05); syncPlayerUI(); break;
    case "seek-back": player.seekBy(-5); break;
    case "seek-fwd": player.seekBy(10); break;
    case "speed": speedDialog(); break;
    case "sleep": sleepDialog(); break;
    case "expand": openFullPlayer(); break;
    case "collapse": closeFullPlayer(); break;
    case "fp-panel": openFpPanel(node.dataset.panel); break;
    case "fp-panel-close": closeFpPanel(); break;
    case "fullscreen": {
      const target = $("#fullplayer");
      if (!document.fullscreenElement) target?.requestFullscreen?.().catch(() => toast("Full screen is not available in this browser", { type: "error" }));
      else document.exitFullscreen?.();
      break;
    }
    case "spatial": {
      const next = !settings.spatialEnabled;
      updateSettings({
        spatialEnabled: next,
        spatialPreset: next && (!settings.spatialPreset || settings.spatialPreset === "off") ? "8d" : settings.spatialPreset,
      });
      player.applyProcessing().then(syncPlayerUI);
      toast(next ? "3D / 8D audio on" : "3D / 8D audio off", { type: "ok", timeout: 1800 });
      syncPlayerUI();
      break;
    }
    case "ab": {
      const { a, b } = player.ab;
      if (a === null) { player.setA(); toast(`A set at ${fmtTime(player.currentTime)}`, { timeout: 2000 }); }
      else if (b === null) { player.setB(); toast(`B set at ${fmtTime(player.currentTime)} — looping`, { timeout: 2200 }); }
      else { player.clearAB(); toast("A–B repeat cleared", { timeout: 2000 }); }
      syncPlayerUI();
      break;
    }
    default: break;
  }
}

export function openFullPlayer() {
  const fp = $("#fullplayer");
  if (!fp) return;
  fp.classList.add("open");
  fp.setAttribute("aria-hidden", "false");
  const back = $("#fpBackdrop");
  if (back && window.innerWidth > 760) back.hidden = false;
  document.body.classList.add("no-scroll");
  syncPlayerUI();
}

export function closeFullPlayer() {
  const fp = $("#fullplayer");
  if (!fp) return;
  closeFpPanel();
  fp.classList.remove("open");
  fp.setAttribute("aria-hidden", "true");
  const back = $("#fpBackdrop");
  if (back) back.hidden = true;
  document.body.classList.remove("no-scroll");
}

export function initPlayerUI() {
  document.addEventListener("click", (ev) => {
    const node = ev.target instanceof Element ? ev.target.closest("[data-action]") : null;
    if (!node) return;
    const action = node.dataset.action;
    if (!action) return;
    ev.preventDefault();
    handleAction(action, node);
  });

  // ---------- seeking: live while dragging, committed on release ----------
  const seekInputs = () => $$('[data-bind="seek"]');
  let seekRaf = 0;

  const beginSeek = (input) => { seeking = true; input.classList.add("seeking"); };
  const liveSeek = (input) => {
    if (seekRaf) return;
    seekRaf = requestAnimationFrame(() => {
      seekRaf = 0;
      seekTo(Number(input.value) / 1000);
      for (const n of bind("cur")) n.textContent = fmtTime(player.duration * (Number(input.value) / 1000));
    });
  };
  const endSeek = (input) => {
    if (!seeking) return;
    seekTo(Number(input.value) / 1000);
    seeking = false;
    input.classList.remove("seeking");
    syncPlayerUI();
  };

  document.addEventListener("pointerdown", (ev) => {
    const input = ev.target instanceof Element ? ev.target.closest('[data-bind="seek"]') : null;
    if (input) beginSeek(input);
  });
  document.addEventListener("touchstart", (ev) => {
    const input = ev.target instanceof Element ? ev.target.closest('[data-bind="seek"]') : null;
    if (input) beginSeek(input);
  }, { passive: true });
  document.addEventListener("input", (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.matches('[data-bind="seek"]')) {
      if (!seeking) beginSeek(t);
      liveSeek(t);
    } else if (t.matches('[data-bind="volume"]')) {
      player.setVolume(Number(t.value) / 100);
    }
  });
  document.addEventListener("change", (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.matches('[data-bind="seek"]')) endSeek(t);
  });
  document.addEventListener("pointerup", (ev) => {
    const input = ev.target instanceof Element ? ev.target.closest('[data-bind="seek"]') : null;
    if (input) endSeek(input);
  });
  document.addEventListener("pointercancel", () => { seeking = false; syncPlayerUI(); });
  document.addEventListener("touchend", (ev) => {
    const input = ev.target instanceof Element ? ev.target.closest('[data-bind="seek"]') : null;
    if (input) endSeek(input);
  });
  // keyboard: the slider steps in 0.1% units, so give it real seek keys
  document.addEventListener("keydown", (ev) => {
    const input = ev.target instanceof Element ? ev.target.closest('[data-bind="seek"]') : null;
    if (!input) return;
    const map = { ArrowRight: 5, ArrowLeft: -5, PageUp: 30, PageDown: -30 };
    if (ev.key in map) { ev.preventDefault(); player.seekBy(map[ev.key]); syncPlayerUI(); }
    else if (ev.key === "Home") { ev.preventDefault(); player.seek(0); syncPlayerUI(); }
    else if (ev.key === "End") { ev.preventDefault(); player.seek(player.duration); syncPlayerUI(); }
  });

  // keyboard: commit as soon as the value changes
  document.addEventListener("keyup", (ev) => {
    const input = ev.target instanceof Element ? ev.target.closest('[data-bind="seek"]') : null;
    if (input && /Arrow|Home|End|Page/.test(ev.key)) endSeek(input);
  });

  player.addEventListener("track", syncPlayerUI);
  player.addEventListener("playing-track", syncPlayerUI);
  player.addEventListener("time", () => {
    syncPlayerUI();
    if (Date.now() - posTick > 1000) { posTick = Date.now(); player.updateMediaPosition(); }
  });
  for (const type of ["play", "pause", "playing", "loaded", "volume", "rate", "repeat", "shuffle", "queue-changed", "fx-changed", "ab", "processing"]) {
    player.addEventListener(type, syncPlayerUI);
  }
  player.addEventListener("error", (e) => {
    const err = e.detail || {};
    toast(err.title || "Playback error", { type: "error", timeout: 6000 });
  });
  libraryEvents.addEventListener("track-updated", syncPlayerUI);
  libraryEvents.addEventListener("library-changed", syncPlayerUI);

  const trackArea = document.querySelector(".pb-track");
  if (trackArea) {
    trackArea.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-action]")) return;
      if (window.innerWidth <= 760) openFullPlayer();
    });
  }

  // swipe down on the full player to close (mobile)
  const backdrop = $("#fpBackdrop");
  if (backdrop) backdrop.addEventListener("click", () => closeFullPlayer());

  const fp = $("#fullplayer");
  if (fp) {
    let startY = null;
    fp.addEventListener("touchstart", (ev) => { if (ev.touches.length === 1 && fp.scrollTop <= 0) startY = ev.touches[0].clientY; }, { passive: true });
    fp.addEventListener("touchmove", (ev) => {
      if (startY === null) return;
      const dy = ev.touches[0].clientY - startY;
      if (dy > 0) fp.style.transform = `translateY(${Math.min(dy, 200)}px)`;
    }, { passive: true });
    fp.addEventListener("touchend", (ev) => {
      if (startY === null) return;
      const dy = (ev.changedTouches[0] || {}).clientY - startY;
      fp.style.transform = "";
      if (dy > 90) closeFullPlayer();
      startY = null;
    });
  }

  syncPlayerUI();
}
