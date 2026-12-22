// WavePlay — embed generator v2: playlist URLs, 5 layouts, live preview, code.
import { $, el, copyText, debounce } from "../core/dom.js";
import { safeHttpUrl } from "../core/format.js";
import { injectSprite, hydrateIcons, icon } from "../ui/icons.js";
import { toast } from "../ui/feedback.js";
import { ROOT } from "../core/paths.js";

const DEFAULTS = {
  layout: "compact", theme: "dark", accent: "#8b7cff", accent2: "#48c6ef", art: true, info: true, wave: false,
  progress: true, share: false, powered: true, autoplay: false, loop: false, dl: true,
  transparent: false, radius: 16, width: 100, height: 180, volume: 90, speed: "1", start: 0,
  skip: 0, sleep: 0, end: "", preview: 0, chapters: "", playlist: false, ab: false,
  speedBtn: false, volumeSlider: false, marquee: false, muted: false, bg: "", cover: "",
};

let state = { ...DEFAULTS };

const embedBase = () => new URL("embed/", ROOT).href;

const TOGGLES = ["genArt", "genInfo", "genWave", "genProgress", "genShare", "genPowered", "genAutoplay", "genLoop", "genDl", "genTransparent", "genPlaylist", "genAB", "genSpeedBtn", "genVolumeSlider", "genMarquee", "genMuted"];
const FIELDS = ["genLayout", "genTheme", "genAccent", "genAccent2", "genVolume", "genRadius", "genWidth", "genHeight", "genSpeed", "genStart", "genTitle", "genSkip", "genSleep", "genEnd", "genPreview", "genChapters", "genBg", "genCover"];

const isOn = (id) => $(`#${id}`)?.getAttribute("aria-checked") === "true";

function readForm() {
  state.layout = $("#genLayout").value;
  state.theme = $("#genTheme").value;
  state.accent = $("#genAccent").value;
  state.art = isOn("genArt");
  state.info = isOn("genInfo");
  state.wave = isOn("genWave");
  state.progress = isOn("genProgress");
  state.share = isOn("genShare");
  state.powered = isOn("genPowered");
  state.autoplay = isOn("genAutoplay");
  state.loop = isOn("genLoop");
  state.dl = isOn("genDl");
  state.transparent = isOn("genTransparent");
  state.volume = Number($("#genVolume").value);
  state.radius = Number($("#genRadius").value);
  state.width = Math.max(200, Number($("#genWidth").value) || 100);
  state.height = Math.max(90, Number($("#genHeight").value) || 180);
  state.speed = $("#genSpeed").value;
  state.start = Math.max(0, Number($("#genStart").value) || 0);
  state.title = $("#genTitle").value.trim();
  state.accent2 = $("#genAccent2").value;
  state.skip = Math.max(0, Number($("#genSkip").value) || 0);
  state.sleep = Math.max(0, Number($("#genSleep").value) || 0);
  state.end = $("#genEnd").value.trim();
  state.preview = Math.max(0, Number($("#genPreview").value) || 0);
  state.playlist = isOn("genPlaylist");
  state.ab = isOn("genAB");
  state.speedBtn = isOn("genSpeedBtn");
  state.volumeSlider = isOn("genVolumeSlider");
  state.marquee = isOn("genMarquee");
  state.muted = isOn("genMuted");
  state.bg = $("#genBg").value;
  state.cover = $("#genCover").value.trim();
  state.chapters = $("#genChapters").value
    .split(/\n/)
    .map((row) => row.trim())
    .filter(Boolean)
    .join("|");
}

function urls() {
  return $("#genUrl").value
    .split(/[\n,]+/)
    .map((s) => safeHttpUrl(s.trim()))
    .filter(Boolean)
    .slice(0, 20);
}

function buildUrl() {
  const list = urls();
  const params = new URLSearchParams();
  if (list.length > 1) params.set("urls", list.map((u) => u.href).join("|"));
  else if (list.length === 1) params.set("url", list[0].href);
  params.set("layout", state.layout);
  params.set("theme", state.theme);
  params.set("accent", state.accent);
  params.set("art", state.art ? "1" : "0");
  params.set("info", state.info ? "1" : "0");
  params.set("wave", state.wave ? "1" : "0");
  params.set("progress", state.progress ? "1" : "0");
  params.set("share", state.share ? "1" : "0");
  params.set("powered", state.powered ? "1" : "0");
  params.set("autoplay", state.autoplay ? "1" : "0");
  params.set("loop", state.loop ? "1" : "0");
  params.set("dl", state.dl ? "1" : "0");
  params.set("transparent", state.transparent ? "1" : "0");
  params.set("volume", (state.volume / 100).toFixed(2));
  params.set("radius", String(state.radius));
  if (state.accent2 && state.accent2 !== "#48c6ef") params.set("accent2", state.accent2);
  if (state.skip > 0) params.set("skip", String(state.skip));
  if (state.sleep > 0) params.set("sleep", String(state.sleep));
  if (state.end) params.set("end", state.end);
  if (state.preview > 0) params.set("preview", String(state.preview));
  if (state.chapters) params.set("chapters", state.chapters);
  if (state.playlist) params.set("playlist", "1");
  if (state.ab) params.set("ab", "1");
  if (state.speedBtn) params.set("speedBtn", "1");
  if (state.volumeSlider) params.set("volumeSlider", "1");
  if (state.marquee) params.set("marquee", "1");
  if (state.muted) params.set("muted", "1");
  if (state.bg && state.bg !== "#0b0d12") params.set("bg", state.bg);
  if (state.cover) params.set("cover", state.cover);
  if (state.speed !== "1") params.set("speed", state.speed);
  if (state.start > 0) params.set("start", String(state.start));
  if (state.title) params.set("title", state.title);
  return { href: `${embedBase()}?${params.toString()}`, valid: list.length > 0, count: list.length };
}

function iframeCode(src) {
  const w = state.width >= 100 ? "100%" : `${state.width}px`;
  return `<iframe src="${src}" width="${w}" height="${state.height}" allow="autoplay; encrypted-media" loading="lazy" title="WavePlay audio player" style="border:0;border-radius:${state.radius}px;max-width:100%;"></iframe>`;
}

function update() {
  readForm();
  const { href, valid, count } = buildUrl();
  const frame = $("#genPreviewFrame");
  if (frame) {
    frame.src = href;
    frame.width = state.width >= 100 ? "100%" : String(state.width);
    frame.height = String(state.height);
    frame.style.borderRadius = `${state.radius}px`;
  }
  const code = $("#genCode");
  if (code) code.value = valid ? iframeCode(href) : "Paste at least one valid audio URL to generate embed code.";
  const direct = $("#genDirect");
  if (direct) direct.textContent = valid ? href : "—";
  const warn = $("#genWarn");
  if (warn) warn.hidden = valid;
  const summary = $("#genSummary");
  if (summary) {
    summary.textContent = valid
      ? `${count} track${count === 1 ? "" : "s"} · ${state.layout} · ${state.theme} · ${state.height}px tall`
      : "Waiting for an audio URL";
  }
}

const updateSoon = debounce(update, 240);

function setToggle(id, on) {
  const n = $(`#${id}`);
  if (n) n.setAttribute("aria-checked", on ? "true" : "false");
}

const EMBED_PRESETS = {
  compact: { layout: "compact", height: 180, art: true, info: true, wave: false, progress: true, radius: 16, transparent: false, powered: true, dl: true },
  podcast: { layout: "bar", height: 96, art: true, info: true, wave: false, progress: true, radius: 10, transparent: false, powered: true, dl: false },
  floating: { layout: "bubble", height: 260, art: true, info: true, wave: false, progress: true, radius: 24, transparent: true, powered: false, dl: false },
  wide: { layout: "full", height: 210, art: true, info: true, wave: true, progress: true, radius: 20, transparent: false, powered: true, dl: true },
  audiobook: { layout: "bar", height: 104, art: true, info: true, wave: false, progress: true, radius: 12, transparent: false, powered: false, dl: false, skip: 30, speedBtn: true, volumeSlider: true, sleep: 0, chapters: true },
};

function applyEmbedPreset(name) {
  const p = EMBED_PRESETS[name];
  if (!p) return;
  $("#genLayout").value = p.layout;
  $("#genHeight").value = String(p.height);
  $("#genRadius").value = String(p.radius);
  setToggle("genArt", p.art);
  setToggle("genInfo", p.info);
  setToggle("genWave", p.wave);
  setToggle("genProgress", p.progress);
  setToggle("genDl", p.dl);
  setToggle("genPowered", p.powered);
  setToggle("genTransparent", p.transparent);
  if (p.skip !== undefined) $("#genSkip").value = String(p.skip);
  setToggle("genSpeedBtn", !!p.speedBtn);
  setToggle("genVolumeSlider", !!p.volumeSlider);
  setToggle("genPlaylist", false);
  update();
  toast(`Preset: ${name}`, { timeout: 1500 });
}

function resetAll() {
  $("#genUrl").value = "";
  $("#genLayout").value = DEFAULTS.layout;
  $("#genTheme").value = DEFAULTS.theme;
  $("#genAccent").value = DEFAULTS.accent;
  $("#genVolume").value = String(DEFAULTS.volume);
  $("#genRadius").value = String(DEFAULTS.radius);
  $("#genWidth").value = String(DEFAULTS.width);
  $("#genHeight").value = String(DEFAULTS.height);
  $("#genSpeed").value = DEFAULTS.speed;
  $("#genStart").value = String(DEFAULTS.start);
  $("#genTitle").value = "";
  setToggle("genArt", DEFAULTS.art);
  setToggle("genInfo", DEFAULTS.info);
  setToggle("genWave", DEFAULTS.wave);
  setToggle("genProgress", DEFAULTS.progress);
  setToggle("genShare", DEFAULTS.share);
  setToggle("genPowered", DEFAULTS.powered);
  setToggle("genAutoplay", DEFAULTS.autoplay);
  setToggle("genLoop", DEFAULTS.loop);
  setToggle("genDl", DEFAULTS.dl);
  setToggle("genTransparent", DEFAULTS.transparent);
  for (const id of ["genPlaylist", "genAB", "genSpeedBtn", "genVolumeSlider", "genMarquee"]) setToggle(id, false);
  $("#genSkip").value = "0";
  $("#genSleep").value = "0";
  $("#genEnd").value = "";
  $("#genPreview").value = "0";
  $("#genChapters").value = "";
  $("#genAccent2").value = DEFAULTS.accent2;
  $("#genBg").value = "#0b0d12";
  $("#genCover").value = "";
  setToggle("genMuted", false);
  state = { ...DEFAULTS };
  update();
  toast("Embed settings reset", { type: "ok", timeout: 1800 });
}

function boot() {
  injectSprite();
  hydrateIcons();

  const preset = new URLSearchParams(location.search).get("url");
  if (preset) $("#genUrl").value = preset;

  for (const id of FIELDS) {
    const n = $(`#${id}`);
    if (!n) continue;
    n.addEventListener("input", updateSoon);
    n.addEventListener("change", updateSoon);
  }
  $("#genUrl").addEventListener("input", updateSoon);

  for (const id of TOGGLES) {
    const n = $(`#${id}`);
    if (!n) continue;
    n.addEventListener("click", () => {
      n.setAttribute("aria-checked", n.getAttribute("aria-checked") === "true" ? "false" : "true");
      updateSoon();
    });
  }

  document.querySelectorAll("[data-preset-embed]").forEach((b) => {
    b.addEventListener("click", () => applyEmbedPreset(b.dataset.presetEmbed));
  });

  $("#genCopyCode").addEventListener("click", async () => {
    const ok = await copyText($("#genCode").value);
    toast(ok ? "Embed code copied" : "Could not copy — select the code manually", { type: ok ? "ok" : "error" });
  });
  $("#genCopyLink").addEventListener("click", async () => {
    const ok = await copyText($("#genDirect").textContent);
    toast(ok ? "Direct embed link copied" : "Could not copy the link", { type: ok ? "ok" : "error" });
  });
  $("#genReset").addEventListener("click", resetAll);
  $("#genOpen").addEventListener("click", () => {
    const { href, valid } = buildUrl();
    if (valid) window.open(href, "_blank", "noopener");
    else toast("Paste a valid audio URL first", { type: "error" });
  });

  update();
}

if (new URLSearchParams(location.search).get("embed") === "1") {
  document.body.classList.add("embedded");
}

boot();
