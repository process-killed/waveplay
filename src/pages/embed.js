// WavePlay — /embed : the embeddable player (used inside an iframe).
import { el, $ } from "../core/dom.js";
import { safeHttpUrl, fmtTime, prettyHost } from "../core/format.js";
import { AudioEngine } from "../audio/engine.js";
import { probeUrl } from "../url/urlplay.js";
import { tagsFromUrl } from "../audio/metadata.js";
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
  url: safeHttpUrl(q.get("url") || ""),
  theme: q.get("theme") === "light" ? "light" : "dark",
  accent: /^#[0-9a-f]{6}$/i.test(q.get("accent") || "") ? q.get("accent") : "#8b7cff",
  layout: ["compact", "full", "minimal"].includes(q.get("layout")) ? q.get("layout") : "compact",
  art: flag("art"),
  info: flag("info"),
  wave: flag("wave", false),
  autoplay: flag("autoplay", false),
  loop: flag("loop", false),
  dl: flag("dl"),
  transparent: flag("transparent", false),
  radius: clamp(Number(q.get("radius") || 16) || 0, 0, 40),
  volume: clamp(Number(q.get("volume") || 0.9) || 0.9, 0, 1),
};

const engine = new AudioEngine();
engine.setVolume(opts.volume);

document.documentElement.dataset.theme = opts.theme;
document.documentElement.style.setProperty("--accent", opts.accent);
document.body.dataset.bg = opts.transparent ? "transparent" : "solid";

let track = { title: "WavePlay", artist: "", duration: 0 };
let seeking = false;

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
  const sub = el("div", { class: "embed-sub", id: "epSub", text: opts.url ? prettyHost(opts.url.href) : "No audio link" });
  const infoBox = el("div", { class: "embed-info" }, title, sub);
  if (!opts.info) infoBox.hidden = true;

  const seek = el("input", { type: "range", class: "embed-seek", id: "epSeek", min: "0", max: "1000", value: "0", "aria-label": "Seek" });
  const cur = el("span", { class: "embed-time", id: "epCur", text: "0:00" });
  const dur = el("span", { class: "embed-time", id: "epDur", text: "0:00" });
  const row = el("div", { class: "embed-row" }, cur, seek, dur);

  const main = el("div", { class: "embed-main" }, infoBox);
  if (opts.wave) {
    const canvas = el("canvas", { class: "embed-wave", id: "epWave" });
    main.append(canvas);
  }
  main.append(row);

  const playBtn = el("button", { class: "embed-btn primary", id: "epPlay", type: "button", "aria-label": "Play", html: icon("play", "fill") });
  const muteBtn = el("button", { class: "embed-btn", id: "epMute", type: "button", "aria-label": "Mute", html: icon("volume") });
  const actions = el("div", { class: "embed-actions" }, playBtn, muteBtn);

  if (opts.dl && opts.url) {
    actions.append(el("a", { class: "embed-btn embed-dl", href: opts.url.href, download: "", target: "_blank", rel: "noopener", "aria-label": "Download audio", html: icon("download") }));
  }

  player.append(art, main, actions);
  player.append(el("a", { class: "embed-footer", href: page(""), target: "_blank", rel: "noopener", text: "WavePlay" }));
  root.append(player);

  playBtn.addEventListener("click", async () => {
    if (engine.paused) await engine.play();
    else engine.pause();
  });
  muteBtn.addEventListener("click", () => {
    const m = !engine.el.muted;
    engine.setMuted(m);
    muteBtn.innerHTML = icon(m ? "mute" : "volume");
  });
  seek.addEventListener("input", () => { seeking = true; if (engine.duration) cur.textContent = fmtTime((Number(seek.value) / 1000) * engine.duration); });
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
  });
  engine.addEventListener("error", (e) => {
    title.textContent = (e.detail && e.detail.title) || "Playback error";
    sub.textContent = "Open this link in WavePlay for details";
    playBtn.innerHTML = icon("refresh");
  });
}

function paintMeta() {
  const t = $("#epTitle");
  const s = $("#epSub");
  if (t) t.textContent = track.title || "Audio";
  if (s) s.textContent = [track.artist, track.album].filter(Boolean).join(" · ") || (opts.url ? prettyHost(opts.url.href) : "");
  const art = $("#epArt");
  if (art && track.picture) {
    art.innerHTML = "";
    art.append(el("img", { src: URL.createObjectURL(track.picture), alt: "" }));
  }
}

/* lightweight animated bars for the embed waveform */
function startWave() {
  const canvas = $("#epWave");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let analyser = null;
  let data = null;
  engine.ensureGraph().then((ok) => {
    if (ok) { analyser = engine.analyser; data = new Uint8Array(analyser.frequencyBinCount); }
  }).catch(() => {});

  const draw = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.floor(rect.width * dpr)) {
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
    }
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const bars = Math.max(12, Math.floor(w / 6));
    const bw = w / bars;
    ctx.fillStyle = opts.accent;
    if (analyser) analyser.getByteFrequencyData(data);
    for (let i = 0; i < bars; i++) {
      let v = 0.18;
      if (analyser && data) {
        const idx = Math.floor((i / bars) * data.length * 0.6);
        v = 0.1 + (data[idx] / 255) * 0.9;
      } else {
        v = 0.15 + Math.abs(Math.sin(performance.now() / 700 + i * 0.5)) * 0.25;
      }
      const bh = Math.max(2, v * h);
      ctx.globalAlpha = 0.85;
      ctx.fillRect(i * bw + bw * 0.2, h - bh, bw * 0.6, bh);
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(draw);
  };
  draw();
}

async function boot() {
  build();
  if (!opts.url) {
    const t = $("#epTitle");
    if (t) t.textContent = "No audio URL in this embed";
    return;
  }
  const probe = await probeUrl(opts.url.href);
  if (!probe.ok) {
    const t = $("#epTitle");
    if (t) t.textContent = probe.error.title;
    const s = $("#epSub");
    if (s) s.textContent = "Tap to open in WavePlay";
    return;
  }
  track.title = decodeURIComponent(opts.url.href.split("/").pop() || "Audio");
  paintMeta();

  const ok = await engine.load({ src: probe.url, corsOk: probe.corsOk, autoplay: false });
  if (!ok) {
    const t = $("#epTitle");
    if (t) t.textContent = "This audio could not be loaded";
    return;
  }
  if (probe.corsOk) {
    tagsFromUrl(probe.url).then((tags) => {
      if (!tags) return;
      track = { ...track, ...tags };
      paintMeta();
    }).catch(() => {});
  }
  if (opts.wave) startWave();
  if (opts.autoplay) {
    // Browsers may block this; the play button stays available.
    engine.play().catch(() => {});
  }
}

boot().catch((err) => {
  const t = document.getElementById("epTitle");
  if (t) t.textContent = "Embed failed to load";
  console.error(err);
});
