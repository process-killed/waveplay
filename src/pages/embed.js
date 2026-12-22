// WavePlay — /embed : the embeddable player (v3).
// Playlists, chapters, A–B loop, sleep timer, preview stop, speed, volume,
// real waveform with played-progress, postMessage API and 5 layouts.
import { el, $ } from "../core/dom.js";
import { safeHttpUrl, fmtTime, prettyHost } from "../core/format.js";
import { AudioEngine } from "../audio/engine.js";
import { probeUrl } from "../url/urlplay.js";
import { tagsFromUrl, decodeAudio, peaksFromBuffer } from "../audio/metadata.js";
import { icon, injectSprite } from "../ui/icons.js";
import { page } from "../core/paths.js";

const q = new URLSearchParams(location.search);
const flag = (k, d = true) => {
  if (!q.has(k)) return d;
  const v = q.get(k);
  return !(v === "0" || v === "false" || v === "off" || v === "no");
};
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const num = (k, d, min, max) => {
  const v = Number(q.get(k));
  return Number.isFinite(v) ? clamp(v, min, max) : d;
};
const time = (raw) => {
  if (!raw) return null;
  const parts = String(raw).split(":").map(Number);
  if (parts.some((x) => Number.isNaN(x))) return null;
  return parts.reduce((a, n) => a * 60 + n, 0);
};

const opts = {
  urls: (q.get("urls") || q.get("url") || "")
    .split(/[|\n]/)
    .map((u) => u.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((u) => safeHttpUrl(u))
    .filter(Boolean),
  layout: ["compact", "full", "minimal", "bar", "bubble"].includes(q.get("layout")) ? q.get("layout") : "compact",
  theme: ["dark", "light", "auto"].includes(q.get("theme")) ? q.get("theme") : "dark",
  accent: /^#[0-9a-f]{6}$/i.test(q.get("accent") || "") ? q.get("accent") : "#8b7cff",
  accent2: /^#[0-9a-f]{6}$/i.test(q.get("accent2") || "") ? q.get("accent2") : "",
  art: flag("art"),
  info: flag("info"),
  wave: flag("wave", false),
  progress: flag("progress"),
  autoplay: flag("autoplay", false),
  loop: flag("loop", false),
  dl: flag("dl"),
  share: flag("share", false),
  powered: flag("powered"),
  transparent: flag("transparent", false),
  radius: clamp(Number(q.get("radius") || 16) || 0, 0, 40),
  volume: clamp(Number(q.get("volume") || 0.9) || 0.9, 0, 1),
  speed: clamp(Number(q.get("speed") || 1) || 1, 0.25, 3),
  start: time(q.get("start")) || 0,
  end: time(q.get("end")),
  preview: num("preview", 0, 0, 3600),
  skip: num("skip", 0, 0, 120),
  sleep: num("sleep", 0, 0, 600),
  chapters: (q.get("chapters") || "")
    .split("|")
    .map((row) => {
      const [t, ...rest] = row.split("=");
      const secs = time(t.trim());
      return secs === null ? null : { time: secs, label: rest.join("=").trim() || fmtTime(secs) };
    })
    .filter(Boolean)
    .sort((a, b) => a.time - b.time),
  playlist: flag("playlist", false),
  volumeSlider: flag("volumeSlider", false),
  speedBtn: flag("speedBtn", false),
  ab: flag("ab", false),
  marquee: flag("marquee", false),
  title: (q.get("title") || "").slice(0, 120),
  artist: (q.get("artist") || "").slice(0, 120),
  cover: safeHttpUrl(q.get("cover") || "") ? q.get("cover") : "",
  bg: /^#[0-9a-f]{6}$/i.test(q.get("bg") || "") ? q.get("bg") : "",
  muted: flag("muted", false),
};

// a preview length is just an end point relative to the start
if (!opts.end && opts.preview > 0) opts.end = opts.start + opts.preview;

const engine = new AudioEngine();
engine.setVolume(opts.volume);
engine.setRate(opts.speed);

const resolvedTheme = opts.theme === "auto"
  ? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")
  : opts.theme;
document.documentElement.dataset.theme = resolvedTheme;
document.documentElement.style.setProperty("--accent", opts.accent);
if (opts.accent2) document.documentElement.style.setProperty("--accent-2", opts.accent2);
document.body.dataset.bg = opts.transparent ? "transparent" : "solid";
if (opts.bg) {
  document.documentElement.style.setProperty("--embed-bg", opts.bg);
  document.body.style.setProperty("--embed-bg", opts.bg);
  document.body.classList.add("has-bg");
}
if (opts.muted) engine.setMuted(true);

let index = 0;
let track = { title: "", artist: "", album: "", duration: 0, picture: null };
let seeking = false;
let peaks = null;
let waveCtx = null;
let ab = { a: null, b: null };
let sleepTimer = null;
let sleepEnds = 0;
const hasMany = opts.urls.length > 1;

/* ------------------------------ helpers ------------------------------ */

const post = (event, data = {}) => {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ source: "waveplay-embed", event, ...data }, "*");
    }
  } catch { /* ignore */ }
};

function flash(btn, text) {
  const old = btn.innerHTML;
  btn.textContent = text;
  setTimeout(() => { btn.innerHTML = old; }, 1200);
}

/* ------------------------------ markup ------------------------------ */

function build() {
  injectSprite();
  const root = $("#embedRoot");
  root.innerHTML = "";
  const player = el("div", {
    class: `embed-player layout-${opts.layout}${opts.transparent ? " transparent" : ""}`,
    id: "ep",
  });
  player.style.setProperty("--embed-radius", `${opts.radius}px`);

  const art = el("div", { class: "embed-art", id: "epArt" });
  if (!opts.art) art.hidden = true;
  art.innerHTML = icon("music");

  const title = el("div", { class: `embed-title${opts.marquee ? " marquee" : ""}`, id: "epTitle", text: "Loading…" });
  const sub = el("div", { class: "embed-sub", id: "epSub", text: opts.urls[0] ? prettyHost(opts.urls[0].href) : "No audio link" });
  const infoBox = el("div", { class: "embed-info" }, title, sub);
  if (!opts.info) infoBox.hidden = true;

  const main = el("div", { class: "embed-main" }, infoBox);

  if (opts.wave) {
    const wave = el("canvas", { class: "embed-wave", id: "epWave", "aria-label": "Waveform — click to seek" });
    wave.addEventListener("click", (ev) => {
      const r = wave.getBoundingClientRect();
      seekToFraction(clamp((ev.clientX - r.left) / r.width, 0, 1));
    });
    main.append(wave);
  }

  const seek = el("input", {
    type: "range", class: "embed-seek", id: "epSeek", min: "0", max: "1000", value: "0",
    "aria-label": "Seek", step: "1",
  });
  const cur = el("span", { class: "embed-time", id: "epCur", text: "0:00" });
  const dur = el("span", { class: "embed-time", id: "epDur", text: "0:00" });
  if (opts.progress) main.append(el("div", { class: "embed-row" }, cur, seek, dur));

  const actions = el("div", { class: "embed-actions" });

  if (hasMany) {
    actions.append(el("button", { class: "embed-btn", id: "epPrev", type: "button", "aria-label": "Previous track", html: icon("prev", "fill") }));
  }
  if (opts.skip > 0) {
    actions.append(el("button", { class: "embed-btn opt", id: "epBack", type: "button", "aria-label": `Back ${opts.skip} seconds`, html: icon("back5") }));
  }
  actions.append(el("button", { class: "embed-btn primary", id: "epPlay", type: "button", "aria-label": "Play", html: icon("play", "fill") }));
  if (opts.skip > 0) {
    actions.append(el("button", { class: "embed-btn opt", id: "epFwd", type: "button", "aria-label": `Forward ${opts.skip} seconds`, html: icon("forward5") }));
  }
  if (hasMany) {
    actions.append(el("button", { class: "embed-btn", id: "epNext", type: "button", "aria-label": "Next track", html: icon("next", "fill") }));
  }
  actions.append(el("button", { class: "embed-btn", id: "epMute", type: "button", "aria-label": "Mute", html: icon("volume") }));
  actions.append(el("button", { class: "embed-btn", id: "epMore", type: "button", "aria-label": "More options", "aria-expanded": "false", html: icon("more") }));
  if (opts.share) actions.append(el("button", { class: "embed-btn opt", id: "epShare", type: "button", "aria-label": "Share", html: icon("link") }));
  if (opts.dl) {
    actions.append(el("a", {
      class: "embed-btn embed-dl", id: "epDl", href: "#", download: "", target: "_blank", rel: "noopener",
      "aria-label": "Download audio", html: icon("download"),
    }));
  }

  if (hasMany) actions.append(el("span", { class: "embed-count", id: "epCount", text: `1/${opts.urls.length}` }));

  player.append(art, main, actions);
  if (opts.powered) {
    player.append(el("a", { class: "embed-footer", href: page(""), target: "_blank", rel: "noopener", text: "WavePlay" }));
  }
  player.append(buildSheet());
  root.append(player);

  bindEvents(seek, cur, dur, actions);
}

/* ------------------------------ more sheet ------------------------------ */

function buildSheet() {
  const sheet = el("div", { class: "embed-sheet", id: "epSheet", hidden: "", role: "dialog", "aria-label": "Player options" });
  const head = el("div", { class: "embed-sheet-head" },
    el("strong", { text: "Options" }),
    el("button", { class: "embed-btn", id: "epSheetClose", type: "button", "aria-label": "Close", html: icon("x") }),
  );
  const body = el("div", { class: "embed-sheet-body" });

  if (opts.volumeSlider) {
    const vol = el("input", { type: "range", id: "epVol", min: "0", max: "100", value: String(Math.round(opts.volume * 100)), "aria-label": "Volume" });
    vol.addEventListener("input", () => engine.setVolume(Number(vol.value) / 100));
    body.append(el("div", { class: "embed-field" }, el("span", { class: "embed-label", text: "Volume" }), vol));
  }

  if (opts.speedBtn) {
    const chips = el("div", { class: "embed-chips", id: "epSpeedChips" });
    for (const r of [0.75, 0.85, 1, 1.25, 1.5, 2]) {
      chips.append(el("button", {
        class: `embed-chip${Math.abs(engine.rate - r) < 0.001 ? " active" : ""}`,
        type: "button", "data-rate": String(r),
      }, `${r}×`));
    }
    chips.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-rate]");
      if (!b) return;
      engine.setRate(Number(b.dataset.rate));
      chips.querySelectorAll("[data-rate]").forEach((x) => x.classList.toggle("active", x === b));
      post("rate", { rate: engine.rate });
    });
    body.append(el("div", { class: "embed-field" }, el("span", { class: "embed-label", text: "Speed" }), chips));
  }

  if (opts.ab) {
    const btn = el("button", { class: "embed-chip wide", id: "epAB", type: "button" }, "A–B: set A");
    btn.addEventListener("click", () => {
      if (ab.a === null) { ab.a = engine.currentTime; btn.textContent = `A ${fmtTime(ab.a)} — set B`; }
      else if (ab.b === null) { ab.b = engine.currentTime; btn.textContent = `${fmtTime(ab.a)}–${fmtTime(ab.b)} — clear`; }
      else { ab = { a: null, b: null }; btn.textContent = "A–B: set A"; }
    });
    body.append(el("div", { class: "embed-field" }, el("span", { class: "embed-label", text: "Loop section" }), btn));
  }

  const sleepBtn = el("button", { class: "embed-chip wide", id: "epSleep", type: "button" }, "Sleep timer: off");
  sleepBtn.addEventListener("click", () => {
    const cycle = [0, 15, 30, 60, 90];
    const next = cycle[(cycle.indexOf(Math.round(sleepEnds ? (sleepEnds - Date.now()) / 60000 : 0)) + 1) % cycle.length] || 15;
    setSleep(next);
    sleepBtn.textContent = next ? `Sleep in ${next} min` : "Sleep timer: off";
  });
  body.append(el("div", { class: "embed-field" }, el("span", { class: "embed-label", text: "Timer" }), sleepBtn));

  if (opts.chapters.length) {
    const list = el("div", { class: "embed-list", id: "epChapters" });
    opts.chapters.forEach((c) => {
      list.append(el("button", { class: "embed-list-row", type: "button", "data-seek": String(c.time) },
        el("span", { class: "embed-list-time", text: fmtTime(c.time) }),
        el("span", { class: "embed-list-label", text: c.label }),
      ));
    });
    list.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-seek]");
      if (b) { engine.seek(Number(b.dataset.seek)); closeSheet(); engine.play(); }
    });
    body.append(el("div", { class: "embed-field column" }, el("span", { class: "embed-label", text: "Chapters" }), list));
  }

  if (opts.playlist && hasMany) {
    const list = el("div", { class: "embed-list", id: "epPlaylist" });
    opts.urls.forEach((u, i) => {
      list.append(el("button", { class: "embed-list-row", type: "button", "data-track": String(i) },
        el("span", { class: "embed-list-time", text: String(i + 1) }),
        el("span", { class: "embed-list-label", text: decodeURIComponent(u.href.split("/").pop() || u.href).slice(0, 60) }),
      ));
    });
    list.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-track]");
      if (b) { loadIndex(Number(b.dataset.track), { autoplay: true }); closeSheet(); }
    });
    body.append(el("div", { class: "embed-field column" }, el("span", { class: "embed-label", text: "Playlist" }), list));
  }

  sheet.append(head, body);
  return sheet;
}

function openSheet() {
  const s = $("#epSheet");
  if (!s) return;
  s.hidden = false;
  $("#epMore")?.setAttribute("aria-expanded", "true");
}
function closeSheet() {
  const s = $("#epSheet");
  if (!s) return;
  s.hidden = true;
  $("#epMore")?.setAttribute("aria-expanded", "false");
}

/* ------------------------------ behaviour ------------------------------ */

function seekToFraction(f) {
  if (!engine.duration || !engine.isSeekable) return;
  engine.seek(clamp(f, 0, 1) * engine.duration);
  post("seek", { time: engine.currentTime });
}

function setSleep(minutes) {
  if (sleepTimer) { clearTimeout(sleepTimer); sleepTimer = null; }
  sleepEnds = minutes ? Date.now() + minutes * 60000 : 0;
  if (minutes) {
    sleepTimer = setTimeout(() => {
      engine.fadeTo(0, 2).then(() => { engine.pause(); engine.setVolume(opts.volume); });
      sleepTimer = null; sleepEnds = 0;
      post("sleep");
    }, minutes * 60000);
  }
}

function bindEvents(seek, cur, dur, actions) {
  $("#epPlay")?.addEventListener("click", async () => {
    if (opts.muted && engine.el.muted) {
      engine.setMuted(false);
      $("#epMute").innerHTML = icon("volume");
    }
    if (engine.paused) await engine.play();
    else engine.pause();
  });
  $("#epMute")?.addEventListener("click", () => {
    const m = !engine.el.muted;
    engine.setMuted(m);
    $("#epMute").innerHTML = icon(m ? "mute" : "volume");
  });
  $("#epPrev")?.addEventListener("click", () => go(-1));
  $("#epNext")?.addEventListener("click", () => go(1));
  $("#epBack")?.addEventListener("click", () => engine.seekBy(-opts.skip));
  $("#epFwd")?.addEventListener("click", () => engine.seekBy(opts.skip));
  $("#epMore")?.addEventListener("click", () => {
    const s = $("#epSheet");
    if (s && s.hidden) openSheet(); else closeSheet();
  });
  $("#epSheetClose")?.addEventListener("click", closeSheet);
  $("#epShare")?.addEventListener("click", async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: track.title || "WavePlay", url });
      else { await navigator.clipboard.writeText(url); flash($("#epShare"), "Copied"); }
    } catch { /* cancelled */ }
  });

  seek.addEventListener("pointerdown", () => { seeking = true; });
  seek.addEventListener("input", () => {
    if (engine.duration) cur.textContent = fmtTime((Number(seek.value) / 1000) * engine.duration);
  });
  seek.addEventListener("change", () => {
    seekToFraction(Number(seek.value) / 1000);
    seeking = false;
  });

  engine.addEventListener("timeupdate", () => {
    if (!seeking) seek.value = String(engine.duration ? Math.round((engine.currentTime / engine.duration) * 1000) : 0);
    cur.textContent = fmtTime(engine.currentTime);
    dur.textContent = engine.duration ? fmtTime(engine.duration) : "0:00";
    if (peaks && waveCtx) drawWaveProgress(engine.currentTime / (engine.duration || 1));
    const canSeek = engine.isSeekable;
    seek.disabled = !canSeek;
    seek.title = canSeek ? "" : "This audio host does not support seeking";
    if (ab.a !== null && ab.b !== null && engine.currentTime >= ab.b) engine.seek(ab.a);
    if (opts.end && engine.currentTime >= opts.end) { engine.pause(); engine.seek(opts.end); post("ended"); }
    post("time", { time: engine.currentTime, duration: engine.duration });
  });
  engine.addEventListener("play", () => { $("#epPlay").innerHTML = icon("pause", "fill"); $("#epPlay").setAttribute("aria-label", "Pause"); post("play"); });
  engine.addEventListener("pause", () => { $("#epPlay").innerHTML = icon("play", "fill"); $("#epPlay").setAttribute("aria-label", "Play"); post("pause"); });
  engine.addEventListener("loadedmetadata", () => { dur.textContent = fmtTime(engine.duration); });
  engine.addEventListener("ended", () => {
    if (opts.loop) { engine.seek(0); engine.play(); }
    else if (hasMany) go(1);
    post("ended");
  });
  engine.addEventListener("error", (e) => {
    const t = $("#epTitle");
    if (t) t.textContent = (e.detail && e.detail.title) || "Playback error";
    const s = $("#epSub");
    if (s) s.textContent = "Open this link in WavePlay for details";
    post("error", { message: (e.detail && e.detail.title) || "error" });
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { closeSheet(); return; }
    if (ev.target instanceof HTMLInputElement) return;
    if (ev.key === " " || ev.key === "Spacebar") { ev.preventDefault(); $("#epPlay").click(); }
    else if (ev.key === "ArrowRight") engine.seekBy(opts.skip || 5);
    else if (ev.key === "ArrowLeft") engine.seekBy(-(opts.skip || 5));
    else if (ev.key === "ArrowUp") { ev.preventDefault(); engine.setVolume(clamp(engine.userVolume + 0.05, 0, 1)); }
    else if (ev.key === "ArrowDown") { ev.preventDefault(); engine.setVolume(clamp(engine.userVolume - 0.05, 0, 1)); }
  });

  // ---- parent page API ----
  window.addEventListener("message", (ev) => {
    const d = ev.data;
    if (!d || d.source !== "waveplay-parent") return;
    switch (d.action) {
      case "play": engine.play(); break;
      case "pause": engine.pause(); break;
      case "toggle": engine.toggle(); break;
      case "seek": if (Number.isFinite(d.time)) engine.seek(d.time); break;
      case "track": if (Number.isFinite(d.index)) loadIndex(clamp(d.index, 0, opts.urls.length - 1), { autoplay: true }); break;
      case "volume": if (Number.isFinite(d.value)) engine.setVolume(clamp(d.value, 0, 1)); break;
      case "rate": if (Number.isFinite(d.rate)) engine.setRate(clamp(d.rate, 0.25, 3)); break;
      case "next": go(1); break;
      case "prev": go(-1); break;
      default: break;
    }
  });
}

/* ------------------------------ loading ------------------------------ */

function paintMeta() {
  const t = $("#epTitle");
  const s = $("#epSub");
  if (t) {
    const label = track.title || "Audio";
    if (opts.marquee && label.length > 26) {
      t.innerHTML = "";
      t.append(el("span", { text: label }));
    } else {
      t.textContent = label;
    }
  }
  if (s) s.textContent = [track.artist, track.album].filter(Boolean).join(" · ") || (opts.urls[index] ? prettyHost(opts.urls[index].href) : "");
  const art = $("#epArt");
  if (art) {
    if (opts.cover) {
      art.innerHTML = "";
      art.append(el("img", { src: opts.cover, alt: "", loading: "lazy", decoding: "async" }));
    } else if (track.picture) {
      art.innerHTML = "";
      art.append(el("img", { src: URL.createObjectURL(track.picture), alt: "" }));
    } else if (opts.art) {
      const hue = (() => { let h = 0; const str = `${track.title}${track.artist}`; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h % 360; })();
      const words = String(track.title || "").replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
      const initials = words.length ? (words[0][0] + (words[1] ? words[1][0] : "")).toUpperCase() : "♪";
      art.innerHTML = `<span class="art-ph" style="--h1:${hue};--h2:${(hue + 48) % 360}">${initials}</span>`;
    }
  }
  const dl = $("#epDl");
  if (dl && opts.urls[index]) dl.href = opts.urls[index].href;
  const count = $("#epCount");
  if (count) count.textContent = `${index + 1}/${opts.urls.length}`;
  document.querySelectorAll("#epPlaylist [data-track]").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.track) === index);
  });
}

async function loadIndex(i, { autoplay = false } = {}) {
  const url = opts.urls[i];
  if (!url) return;
  index = i;
  const title = $("#epTitle");
  if (title) title.textContent = "Loading…";
  track = {
    title: opts.title || decodeURIComponent(url.href.split("/").pop() || "Audio"),
    artist: opts.artist || "",
    album: "", duration: 0, picture: null,
  };
  paintMeta();

  const probe = await probeUrl(url.href);
  if (!probe.ok) {
    if (title) title.textContent = probe.error.title;
    const s = $("#epSub");
    if (s) s.textContent = "This link could not be played";
    post("error", { message: probe.error.title });
    return;
  }

  const ok = await engine.load({ src: probe.url, corsOk: probe.corsOk, autoplay: false, startAt: opts.start });
  if (!ok) {
    if (title) title.textContent = "This audio could not be loaded";
    return;
  }
  if (probe.corsOk) {
    tagsFromUrl(probe.url).then((tags) => {
      if (!tags || index !== i) return;
      track = { ...track, ...tags };
      if (opts.title) track.title = opts.title;
      if (opts.artist) track.artist = opts.artist;
      paintMeta();
      updateMediaSession();
    }).catch(() => {});
  }
  updateMediaSession();
  if (opts.wave) drawWave(probe);
  post("ready", { tracks: opts.urls.length, duration: engine.duration });
  if (autoplay) engine.play().catch(() => {});
}

function go(delta) {
  const next = (index + delta + opts.urls.length) % opts.urls.length;
  loadIndex(next, { autoplay: true });
}

function updateMediaSession() {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || "WavePlay",
      artist: track.artist || "",
      album: track.album || "",
    });
    navigator.mediaSession.setActionHandler("play", () => engine.play());
    navigator.mediaSession.setActionHandler("pause", () => engine.pause());
    if (hasMany) {
      navigator.mediaSession.setActionHandler("previoustrack", () => go(-1));
      navigator.mediaSession.setActionHandler("nexttrack", () => go(1));
    }
  } catch { /* optional */ }
}

/* ------------------------------ waveform ------------------------------ */

function canvasSetup(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  return canvas.getContext("2d");
}

function drawStaticBars(canvas, active = false) {
  const ctx = canvasSetup(canvas);
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const n = Math.max(16, Math.floor(w / 8));
  const bw = w / n;
  ctx.fillStyle = opts.accent;
  for (let i = 0; i < n; i++) {
    const v = 0.25 + Math.abs(Math.sin(i * 0.7)) * 0.6;
    const bh = v * h * 0.8;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(i * bw + bw * 0.22, (h - bh) / 2, bw * 0.56, bh);
  }
  ctx.globalAlpha = 1;
  if (!active) return;
  const loop = () => {
    const a = engine.analyser;
    if (!a) return;
    const data = new Uint8Array(a.frequencyBinCount);
    a.getByteFrequencyData(data);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = opts.accent;
    for (let i = 0; i < n; i++) {
      const idx = Math.floor((i / n) * data.length * 0.55);
      const v = 0.12 + (data[idx] / 255) * 0.85;
      const bh = Math.max(2, v * h * 0.9);
      ctx.globalAlpha = 0.85;
      ctx.fillRect(i * bw + bw * 0.22, (h - bh) / 2, bw * 0.56, bh);
    }
    ctx.globalAlpha = 1;
    if (!engine.paused) requestAnimationFrame(loop);
  };
  loop();
}

async function drawWave(probe) {
  const canvas = $("#epWave");
  if (!canvas) return;
  drawStaticBars(canvas, false);
  if (!probe.corsOk) return;
  try {
    const res = await fetch(probe.url, { mode: "cors", credentials: "omit" });
    if (!res.ok) return;
    const len = Number(res.headers.get("content-length")) || 0;
    if (len > 24 * 1024 * 1024) return;
    const buf = await res.arrayBuffer();
    const audio = await decodeAudio(buf, 24 * 1024 * 1024);
    peaks = peaksFromBuffer(audio, 160);
    waveCtx = canvasSetup(canvas);
    drawWaveBase();
    drawWaveProgress(0);
  } catch { /* keep the decorative bars */ }
}

function drawWaveBase() {
  const canvas = $("#epWave");
  if (!canvas || !peaks || !waveCtx) return;
  const w = canvas.width, h = canvas.height;
  waveCtx.clearRect(0, 0, w, h);
  waveCtx.fillStyle = opts.accent;
  waveCtx.globalAlpha = 0.35;
  const bw = w / peaks.length;
  for (let i = 0; i < peaks.length; i++) {
    const bh = Math.max(2, peaks[i] * h * 0.9);
    waveCtx.fillRect(i * bw, (h - bh) / 2, Math.max(1, bw * 0.7), bh);
  }
  waveCtx.globalAlpha = 1;
}

function drawWaveProgress(frac) {
  const canvas = $("#epWave");
  if (!canvas || !peaks || !waveCtx) return;
  const w = canvas.width, h = canvas.height;
  drawWaveBase();
  const cut = clamp(frac, 0, 1) * w;
  waveCtx.save();
  waveCtx.beginPath();
  waveCtx.rect(0, 0, cut, h);
  waveCtx.clip();
  waveCtx.fillStyle = opts.accent2 || opts.accent;
  waveCtx.globalAlpha = 1;
  const bw = w / peaks.length;
  for (let i = 0; i < peaks.length; i++) {
    const bh = Math.max(2, peaks[i] * h * 0.9);
    waveCtx.fillRect(i * bw, (h - bh) / 2, Math.max(1, bw * 0.7), bh);
  }
  waveCtx.restore();
}

/* ------------------------------ public API ------------------------------ */
// A tiny handle for integrators (and for the parent page through postMessage).
window.waveplayEmbed = {
  play: () => engine.play(),
  pause: () => engine.pause(),
  toggle: () => engine.toggle(),
  seek: (t) => engine.seek(Number(t) || 0),
  track: (i) => loadIndex(clamp(Number(i) || 0, 0, opts.urls.length - 1), { autoplay: true }),
  volume: (v) => engine.setVolume(clamp(Number(v) || 0, 0, 1)),
  rate: (r) => engine.setRate(clamp(Number(r) || 1, 0.25, 3)),
  get state() {
    return {
      playing: !engine.paused, time: engine.currentTime, duration: engine.duration,
      index, tracks: opts.urls.length, rate: engine.rate, volume: engine.userVolume,
      title: track.title, error: engine.el.error ? engine.el.error.code : null,
    };
  },
  engine,
};

/* ------------------------------ boot ------------------------------ */

async function boot() {
  build();
  if (!opts.urls.length) {
    const t = $("#epTitle");
    if (t) t.textContent = "No audio URL in this embed";
    return;
  }
  if (opts.sleep > 0) setSleep(opts.sleep);
  await loadIndex(0, { autoplay: opts.autoplay });
  if (opts.wave) {
    const canvas = $("#epWave");
    if (canvas) {
      engine.addEventListener("play", () => drawStaticBars(canvas, true));
      engine.addEventListener("playing", () => drawStaticBars(canvas, true));
    }
  }
}

boot().catch((err) => {
  const t = document.getElementById("epTitle");
  if (t) t.textContent = "Embed failed to load";
  console.error(err);
});
