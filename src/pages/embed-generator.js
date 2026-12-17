// WavePlay — embed generator: build a player URL, live preview and iframe code.
import { $, el, copyText, debounce } from "../core/dom.js";
import { safeHttpUrl } from "../core/format.js";
import { injectSprite, hydrateIcons, icon } from "../ui/icons.js";
import { toast } from "../ui/feedback.js";
import { ROOT } from "../core/paths.js";

const DEFAULTS = {
  layout: "compact", theme: "dark", accent: "#8b7cff", art: true, info: true, wave: false,
  autoplay: false, loop: false, volume: 0.9, dl: true, transparent: false, radius: 16, width: 100, height: 180,
};

let state = { ...DEFAULTS };

const embedBase = () => new URL("embed/", ROOT).href;

function readForm() {
  state.layout = $("#genLayout").value;
  state.theme = $("#genTheme").value;
  state.accent = $("#genAccent").value;
  state.art = $("#genArt").getAttribute("aria-checked") === "true";
  state.info = $("#genInfo").getAttribute("aria-checked") === "true";
  state.wave = $("#genWave").getAttribute("aria-checked") === "true";
  state.autoplay = $("#genAutoplay").getAttribute("aria-checked") === "true";
  state.loop = $("#genLoop").getAttribute("aria-checked") === "true";
  state.dl = $("#genDl").getAttribute("aria-checked") === "true";
  state.transparent = $("#genTransparent").getAttribute("aria-checked") === "true";
  state.volume = Number($("#genVolume").value) / 100;
  state.radius = Number($("#genRadius").value);
  state.width = Math.max(200, Number($("#genWidth").value) || 100);
  state.height = Math.max(90, Number($("#genHeight").value) || 180);
}

function buildUrl() {
  const raw = $("#genUrl").value.trim();
  const url = safeHttpUrl(raw);
  const params = new URLSearchParams();
  if (url) params.set("url", url.href);
  params.set("layout", state.layout);
  params.set("theme", state.theme);
  params.set("accent", state.accent);
  params.set("art", state.art ? "1" : "0");
  params.set("info", state.info ? "1" : "0");
  params.set("wave", state.wave ? "1" : "0");
  params.set("autoplay", state.autoplay ? "1" : "0");
  params.set("loop", state.loop ? "1" : "0");
  params.set("dl", state.dl ? "1" : "0");
  params.set("transparent", state.transparent ? "1" : "0");
  params.set("volume", state.volume.toFixed(2));
  params.set("radius", String(state.radius));
  return { href: `${embedBase()}?${params.toString()}`, valid: !!url };
}

function iframeCode(src) {
  const w = state.width >= 100 ? "100%" : `${state.width}px`;
  return `<iframe src="${src}" width="${w}" height="${state.height}" allow="autoplay" loading="lazy" title="WavePlay audio player" style="border:0;border-radius:${state.radius}px;max-width:100%;"></iframe>`;
}

function update() {
  readForm();
  const { href, valid } = buildUrl();
  const frame = $("#genPreviewFrame");
  if (frame) {
    frame.src = href;
    frame.width = state.width >= 100 ? "100%" : String(state.width);
    frame.height = String(state.height);
    frame.style.borderRadius = `${state.radius}px`;
  }
  const code = $("#genCode");
  if (code) code.value = valid ? iframeCode(href) : "Paste a valid audio URL to generate embed code.";
  const direct = $("#genDirect");
  if (direct) direct.textContent = valid ? href : "—";
  const warn = $("#genWarn");
  if (warn) {
    warn.hidden = valid;
  }
  const summary = $("#genSummary");
  if (summary) {
    summary.textContent = valid
      ? `${state.layout} · ${state.theme} · ${state.height}px tall · artwork ${state.art ? "on" : "off"} · waveform ${state.wave ? "on" : "off"}`
      : "Waiting for an audio URL";
  }
}

const updateSoon = debounce(update, 260);

function resetAll() {
  $("#genUrl").value = "";
  $("#genLayout").value = DEFAULTS.layout;
  $("#genTheme").value = DEFAULTS.theme;
  $("#genAccent").value = DEFAULTS.accent;
  $("#genVolume").value = String(DEFAULTS.volume * 100);
  $("#genRadius").value = String(DEFAULTS.radius);
  $("#genWidth").value = String(DEFAULTS.width);
  $("#genHeight").value = String(DEFAULTS.height);
  for (const [id, val] of [["genArt", true], ["genInfo", true], ["genWave", false], ["genAutoplay", false], ["genLoop", false], ["genDl", true], ["genTransparent", false]]) {
    const n = $(`#${id}`);
    if (n) n.setAttribute("aria-checked", val ? "true" : "false");
  }
  state = { ...DEFAULTS };
  update();
  toast("Embed settings reset", { type: "ok", timeout: 1800 });
}

function boot() {
  injectSprite();
  hydrateIcons();

  const preset = new URLSearchParams(location.search).get("url");
  if (preset) $("#genUrl").value = preset;

  for (const id of ["genLayout", "genTheme", "genAccent", "genVolume", "genRadius", "genWidth", "genHeight"]) {
    const n = $(`#${id}`);
    if (!n) continue;
    n.addEventListener("input", updateSoon);
    n.addEventListener("change", updateSoon);
  }
  $("#genUrl").addEventListener("input", updateSoon);

  for (const id of ["genArt", "genInfo", "genWave", "genAutoplay", "genLoop", "genDl", "genTransparent"]) {
    const n = $(`#${id}`);
    if (!n) continue;
    n.addEventListener("click", () => {
      n.setAttribute("aria-checked", n.getAttribute("aria-checked") === "true" ? "false" : "true");
      updateSoon();
    });
  }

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

boot();
