// WavePlay — /embed : the embeddable player (v2).
// Single track or playlist, 5 layouts, real waveform when CORS allows,
// keyboard control, Media Session and a full set of URL options.
import { el, $ } from "../core/dom.js";
import { safeHttpUrl, fmtTime, prettyHost, fmtBytes } from "../core/format.js";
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
  start: Math.max(0, Number(q.get("start") || 0) || 0),
  title: (q.get("title") || "").slice(0, 120),
  artist: (q.get("artist") || "").slice(0, 120),
};

const hueOf = (str = "") => {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h % 360;
};
const initialsOf = (title = "") => {
  const words = String(title).replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "\u266a";
  return (words[0][0] + (words[1] ? words[1][0] : "")).toUpperCase();
};

const engine = new AudioEngine();
engine.setVolume(opts.volume);
engine.setRate(opts.speed);

const resolvedTheme = opts.theme === "auto"
  ? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")
  : opts.theme;
document.documentElement.dataset.theme = resolvedTheme;
document.documentElement.style.setProperty("--accent", opts.accent);
document.body.dataset.bg = opts.transparent ? "transparent" : "solid";

let index = 0;
let track = { title: "", artist: "", album: "", duration: 0, picture: null };
let seeking = false;
let peaks = null;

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

  const title = el("div", { class: "embed-title", id: "epTitle", text: "Loading…" });
  const sub = el("div", { class: "embed-sub", id: "epSub", text: opts.urls[0] ? prettyHost(opts.urls[0].href) : "No audio link" });
  const infoBox = el("div", { class: "embed-info" }, title, sub);
  if (!opts.info) infoBox.hidden = true;

  const main = el("div", { class: "embed-main" }, infoBox);

  if (opts.wave) {
    const wave = el("canvas", { class: "embed-wave", id: "epWave", "aria-label": "Waveform" });
    wave.addEventListener("click", (ev) => {
      const r = wave.getBoundingClientRect();
      const frac = clamp((ev.clientX - r.left) / r.width, 0, 1);
      if (engine.duration) engine.seek(frac * engine.duration);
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

  const playBtn = el("button", { class: "embed-btn primary", id: "epPlay", type: "button", "aria-label": "Play", html: icon("play", "fill") });
  const actions = el("div", { class: "embed-actions" }, playBtn);

  if (opts.urls.length > 1) {
    actions.prepend(el("button", { class: "embed-btn", id: "epPrev", type: "button", "aria-label": "Previous track", html: icon("prev", "fill") }));
    actions.append(el("button", { class: "embed-btn", id: "epNext", type: "button", "aria-label": "Next track", html: icon("next", "fill") }));
    actions.append(el("span", { class: "embed-count", id: "epCount", text: `1/${opts.urls.length}` }));
  }

  actions.append(el("button", { class: "embed-btn", id: "epMute", type: "button", "aria-label": "Mute", html: icon("volume") }));
  if (opts.share) actions.append(el("button", { class: "embed-btn", id: "epShare", type: "button", "aria-label": "Copy link", html: icon("link") }));
  if (opts.dl) {
    actions.append(el("a", {
      class: "embed-btn embed-dl", id: "epDl", href: "#", download: "", target: "_blank", rel: "noopener",
      "aria-label": "Download audio", html: icon("download"),
    }));
  }

  player.append(art, main, actions);
  if (opts.powered) {
    player.append(el("a", { class: "embed-footer", href: page(""), target: "_blank", rel: "noopener", text: "WavePlay" }));
  }
  root.append(player);

  /* ---- events ---- */
  playBtn.addEventListener("click", async () => {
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
  $("#epShare")?.addEventListener("click", async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: track.title || "WavePlay", url });
      else { await navigator.clipboard.writeText(url); flash(playBtn, "Copied"); }
    } catch { /* user cancelled */ }
  });

  seek.addEventListener("pointerdown", () => { seeking = true; });
  seek.addEventListener("input", () => {
    if (engine.duration) cur.textContent = fmtTime((Number(seek.value) / 1000) * engine.duration);
  });
  seek.addEventListener("change", () => {
    if (engine.duration) engine.seek((Number(seek.value) / 1000) * engine.duration);
    seeking = false;
  });

  engine.addEventListener("timeupdate", () => {
    if (!seeking) seek.value = String(engine.duration ? Math.round((engine.currentTime / engine.duration) * 1000) : 0);
    cur.textContent = fmtTime(engine.currentTime);
    dur.textContent = engine.duration ? fmtTime(engine.duration) : "0:00";
  });
  engine.addEventListener("play", () => { playBtn.innerHTML = icon("pause", "fill"); playBtn.setAttribute("aria-label", "Pause"); });
  engine.addEventListener("pause", () => { playBtn.innerHTML = icon("play", "fill"); playBtn.setAttribute("aria-label", "Play"); });
  engine.addEventListener("loadedmetadata", () => { dur.textContent = fmtTime(engine.duration); });
  engine.addEventListener("ended", () => {
    if (opts.loop) { engine.seek(0); engine.play(); }
    else if (opts.urls.length > 1) go(1);
  });
  engine.addEventListener("error", (e) => {
    title.textContent = (e.detail && e.detail.title) || "Playback error";
    sub.textContent = "Open this link in WavePlay for details";
    playBtn.innerHTML = icon("refresh");
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === " " || ev.key === "Spacebar") { ev.preventDefault(); playBtn.click(); }
    else if (ev.key === "ArrowRight") engine.seekBy(5);
    else if (ev.key === "ArrowLeft") engine.seekBy(-5);
    else if (ev.key === "ArrowUp") { ev.preventDefault(); engine.setVolume(clamp(engine.userVolume + 0.05, 0, 1)); }
    else if (ev.key === "ArrowDown") { ev.preventDefault(); engine.setVolume(clamp(engine.userVolume - 0.05, 0, 1)); }
  });
}

function flash(btn, text) {
  const old = btn.innerHTML;
  btn.textContent = text;
  setTimeout(() => { btn.innerHTML = old; }, 1200);
}

/* ------------------------------ loading ------------------------------ */

function paintMeta() {
  const t = $("#epTitle");
  const s = $("#epSub");
  if (t) t.textContent = track.title || "Audio";
  if (s) s.textContent = [track.artist, track.album].filter(Boolean).join(" · ") || (opts.urls[index] ? prettyHost(opts.urls[index].href) : "");
  const art = $("#epArt");
  if (art) {
    if (track.picture) {
      art.innerHTML = "";
      art.append(el("img", { src: URL.createObjectURL(track.picture), alt: "" }));
    } else if (opts.art) {
      const h1 = hueOf(`${track.title}${track.artist}`);
      const h2 = (h1 + 48) % 360;
      art.innerHTML = `<span class="art-ph" style="--h1:${h1};--h2:${h2}">${initialsOf(track.title)}</span>`;
    }
  }
  const dl = $("#epDl");
  if (dl && opts.urls[index]) dl.href = opts.urls[index].href;
  const count = $("#epCount");
  if (count) count.textContent = `${index + 1}/${opts.urls.length}`;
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
    const sub = $("#epSub");
    if (sub) sub.textContent = "This link could not be played";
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
    if (opts.urls.length > 1) {
      navigator.mediaSession.setActionHandler("previoustrack", () => go(-1));
      navigator.mediaSession.setActionHandler("nexttrack", () => go(1));
    }
  } catch { /* optional */ }
}

/* ------------------------------ waveform ------------------------------ */

function drawStaticBars(canvas, active = false) {
  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const n = Math.max(16, Math.floor(w / (8 * dpr)));
  const bw = w / n;
  ctx.fillStyle = opts.accent;
  for (let i = 0; i < n; i++) {
    const v = 0.25 + Math.abs(Math.sin(i * 0.7)) * 0.6;
    const bh = v * h * 0.8;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(i * bw + bw * 0.22, (h - bh) / 2, bw * 0.56, bh);
  }
  ctx.globalAlpha = 1;
  if (!active) return;
  // animate from the analyser when the graph is available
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
    if (len > 24 * 1024 * 1024) return; // too big to decode inside an embed
    const buf = await res.arrayBuffer();
    const audio = await decodeAudio(buf, 24 * 1024 * 1024);
    peaks = peaksFromBuffer(audio, 160);
    const ctx = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = opts.accent;
    const bw = w / peaks.length;
    for (let i = 0; i < peaks.length; i++) {
      const bh = Math.max(2, peaks[i] * h * 0.9);
      ctx.globalAlpha = 0.8;
      ctx.fillRect(i * bw, (h - bh) / 2, Math.max(1, bw * 0.7), bh);
    }
    ctx.globalAlpha = 1;
  } catch { /* keep the decorative bars */ }
}

/* ------------------------------ boot ------------------------------ */

async function boot() {
  build();
  if (!opts.urls.length) {
    const t = $("#epTitle");
    if (t) t.textContent = "No audio URL in this embed";
    return;
  }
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
