// WavePlay — support page: diagnostics, bug report builder, feature requests.
import { $, el, copyText, downloadBlob } from "../core/dom.js";
import { BUILD } from "../core/build.js";
import { injectSprite, hydrateIcons, icon } from "../ui/icons.js";
import { toast } from "../ui/feedback.js";
import { isStandalone } from "../pwa/pwa.js";
import * as db from "../library/db.js";
import { AudioEngine } from "../audio/engine.js";

const TELEGRAM = "https://t.me/Process_killed";
const GITHUB = "https://github.com/process-killed";

function formatSupport() {
  const a = document.createElement("audio");
  const check = (t) => {
    const v = a.canPlayType(t);
    return v ? v : "no";
  };
  return {
    mp3: check("audio/mpeg"),
    wav: check("audio/wav"),
    ogg: check('audio/ogg; codecs="vorbis"'),
    opus: check('audio/ogg; codecs="opus"'),
    aac: check("audio/aac"),
    m4a: check("audio/mp4"),
    flac: check("audio/flac"),
    webm: check('audio/webm; codecs="opus"'),
    hls: check("application/vnd.apple.mpegurl"),
  };
}

export async function collectDiagnostics() {
  const est = await db.storageEstimate();
  const nav = navigator;
  const conn = nav.connection || {};
  return {
    app: `WavePlay ${BUILD.version} (build ${BUILD.stamp})`,
    url: location.origin + location.pathname,
    userAgent: nav.userAgent,
    platform: nav.platform || "unknown",
    language: nav.language,
    viewport: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`,
    screen: `${screen.width}×${screen.height}`,
    memory: nav.deviceMemory ? `${nav.deviceMemory} GB (reported)` : "not reported",
    cores: nav.hardwareConcurrency || "not reported",
    network: conn.effectiveType ? `${conn.effectiveType}${conn.saveData ? " · data saver" : ""}` : "not reported",
    online: nav.onLine,
    standalone: isStandalone(),
    serviceWorker: "serviceWorker" in nav ? (nav.serviceWorker.controller ? "active" : "registered/idle") : "unsupported",
    storage: est.quota ? `${(est.usage / 1048576).toFixed(1)} MB of ${(est.quota / 1048576).toFixed(0)} MB` : "unknown",
    indexedDb: db.isMemoryMode() ? "unavailable (memory only)" : "available",
    mediaSession: "mediaSession" in nav ? "supported" : "unsupported",
    audioContext: !!(window.AudioContext || window.webkitAudioContext),
    codecs: formatSupport(),
  };
}

function diagText(d) {
  const lines = [
    "— WavePlay diagnostic report —",
    `App: ${d.app}`,
    `Page: ${d.url}`,
    `Browser: ${d.userAgent}`,
    `Platform: ${d.platform} · ${d.language}`,
    `Viewport: ${d.viewport} (screen ${d.screen})`,
    `Device memory: ${d.memory} · CPU cores: ${d.cores}`,
    `Network: ${d.network} · online: ${d.online}`,
    `Installed app: ${d.standalone} · service worker: ${d.serviceWorker}`,
    `Storage: ${d.storage} · IndexedDB: ${d.indexedDb}`,
    `Media Session: ${d.mediaSession} · Web Audio: ${d.audioContext}`,
    `Codec support: ${Object.entries(d.codecs).map(([k, v]) => `${k}=${v}`).join(", ")}`,
    "— no personal data, cookies or file contents are included —",
  ];
  return lines.join("\n");
}

async function boot() {
  injectSprite();
  hydrateIcons();

  const diag = await collectDiagnostics();
  const box = $("#diagBox");
  if (box) box.textContent = diagText(diag);

  $("#copyDiag")?.addEventListener("click", async () => {
    const ok = await copyText(diagText(diag));
    toast(ok ? "Diagnostics copied" : "Could not copy — select the text manually", { type: ok ? "ok" : "error" });
  });

  $("#downloadDiag")?.addEventListener("click", () => {
    downloadBlob(new Blob([diagText(diag)], { type: "text/plain" }), "waveplay-diagnostics.txt");
    toast("Diagnostics downloaded", { type: "ok" });
  });

  const shot = $("#bugShot");
  const shotPreview = $("#bugShotPreview");
  if (shot && shotPreview) {
    shot.addEventListener("change", () => {
      shotPreview.innerHTML = "";
      const f = shot.files[0];
      if (!f) return;
      const img = el("img", { alt: "Screenshot preview", style: { maxWidth: "100%", borderRadius: "10px", marginTop: "8px" } });
      img.src = URL.createObjectURL(f);
      shotPreview.append(img, el("p", { class: "hint", text: `${f.name} · ${(f.size / 1024).toFixed(0)} KB — attach this file manually in Telegram or GitHub; nothing is uploaded by this page.` }));
    });
  }

  $("#buildReport")?.addEventListener("click", async () => {
    const what = $("#bugWhat").value.trim();
    const steps = $("#bugSteps").value.trim();
    const expected = $("#bugExpected").value.trim();
    if (!what) { toast("Describe what went wrong first", { type: "error" }); return; }
    const report = [
      "### WavePlay bug report",
      "",
      `**What happened**\n${what}`,
      "",
      `**Steps to reproduce**\n${steps || "(not provided)"}`,
      "",
      `**Expected behaviour**\n${expected || "(not provided)"}`,
      "",
      "```",
      diagText(diag),
      "```",
    ].join("\n");
    $("#reportOut").hidden = false;
    $("#reportText").value = report;
    const ok = await copyText(report);
    toast(ok ? "Report copied — paste it in Telegram or GitHub" : "Report generated below", { type: ok ? "ok" : "info" });
  });

  $("#copyReport")?.addEventListener("click", async () => {
    const ok = await copyText($("#reportText").value);
    toast(ok ? "Report copied" : "Select the text and copy manually", { type: ok ? "ok" : "error" });
  });

  const tg = document.querySelectorAll("[data-telegram]");
  tg.forEach((n) => n.setAttribute("href", TELEGRAM));
  document.querySelectorAll("[data-github]").forEach((n) => n.setAttribute("href", GITHUB));
}

boot().catch((err) => console.error(err));
