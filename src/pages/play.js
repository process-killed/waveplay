// WavePlay — /play : shared audio link page (no account needed).
import { $, el, copyText } from "../core/dom.js";
import { initSettings } from "../core/settings.js";
import { injectSprite, hydrateIcons, icon } from "../ui/icons.js";
import { library } from "../library/library.js";
import { player } from "../player/player.js";
import { initPlayerUI, syncPlayerUI } from "../ui/playerbar.js";
import { probeUrl } from "../url/urlplay.js";
import { urlFromQuery } from "../url/openurl.js";
import { tagsFromUrl } from "../audio/metadata.js";
import { fmtBytes, prettyHost, safeHttpUrl } from "../core/format.js";
import { toast, errorPanel } from "../ui/feedback.js";

const info = { url: null, probe: null, tags: null };

function setText(sel, text) {
  const n = $(sel);
  if (n) n.textContent = text;
}

function paint() {
  const p = info.probe || {};
  const t = info.tags || {};
  const title = t.title || (player.current && player.current.title) || (info.url ? decodeURIComponent(info.url.split("/").pop() || "") : "Shared audio");
  setText("#playTitle", title || "Shared audio");
  const sub = [t.artist, t.album].filter(Boolean).join(" · ") || (p.host ? `From ${p.host}` : "");
  setText("#playSub", sub || "Direct audio link");
  const art = $("#playArt");
  if (art) {
    art.innerHTML = t.picture && t.picture.blob
      ? `<img src="${URL.createObjectURL(t.picture.blob)}" alt="Track artwork">`
      : icon("music", "ico-xl");
  }
  const meta = $("#playMeta");
  if (meta) {
    const bits = [];
    if (p.format && p.format.label) bits.push(p.format.label);
    if (player.duration) bits.push(`${Math.round(player.duration)}s`);
    if (p.size) bits.push(fmtBytes(p.size));
    if (p.corsOk) bits.push("CORS ok");
    meta.textContent = bits.join(" · ");
  }
  const src = $("#playSrc");
  if (src && info.url) src.textContent = info.url;
}

async function load(raw) {
  const url = safeHttpUrl(raw);
  if (!url) {
    errorPanel({ code: "invalid", title: "That link is not valid", hint: "Shared playback links must point to an http(s) audio file." });
    return;
  }
  info.url = url.href;
  $("#playLoading").hidden = false;
  const probe = await probeUrl(url.href);
  $("#playLoading").hidden = true;
  if (!probe.ok) {
    errorPanel(probe.error, { onRetry: () => load(url.href) });
    return;
  }
  info.probe = probe;
  player.current = null;
  const ok = await player.playUrl(probe.url, { corsOk: probe.corsOk, autoplay: false });
  if (!ok && player.lastError) errorPanel(player.lastError, { onRetry: () => player.toggle() });
  if (probe.corsOk) {
    tagsFromUrl(probe.url).then((tags) => { if (tags) { info.tags = tags; paint(); } }).catch(() => {});
  }
  paint();
  syncPlayerUI();
  const playBtn = $("#bigPlay");
  if (playBtn) playBtn.hidden = false;
}

async function boot() {
  injectSprite();
  hydrateIcons();
  initSettings();
  await library.init();
  initPlayerUI();

  const raw = urlFromQuery();
  const missing = $("#playMissing");
  if (!raw) {
    if (missing) missing.hidden = false;
    return;
  }
  if (missing) missing.hidden = true;

  const addBtn = $("#addToLibrary");
  if (addBtn) addBtn.addEventListener("click", async () => {
    if (!info.url) return;
    await library.addUrlTrack({
      url: info.url,
      title: (info.tags && info.tags.title) || (player.current && player.current.title) || "",
      artist: (info.tags && info.tags.artist) || "",
      corsOk: !!(info.probe && info.probe.corsOk),
      format: info.probe && info.probe.format ? info.probe.format.label : "",
    });
    toast("Added to your library", { type: "ok" });
  });

  const copyBtn = $("#copyPlayLink");
  if (copyBtn) copyBtn.addEventListener("click", async () => {
    const ok = await copyText(location.href);
    toast(ok ? "Playback link copied" : "Could not copy the link", { type: ok ? "ok" : "error" });
  });

  const playBtn = $("#bigPlay");
  if (playBtn) playBtn.addEventListener("click", () => player.toggle());

  const embedBtn = $("#makeEmbed");
  if (embedBtn && info.url) {
    embedBtn.href = `../embed-generator/?url=${encodeURIComponent(info.url)}`;
  }

  await load(raw);
  player.addEventListener("playing-track", paint);
  player.addEventListener("loaded", paint);
}

boot().catch((err) => {
  console.error(err);
  errorPanel({ title: "This page could not start", hint: String(err.message || err) });
});
