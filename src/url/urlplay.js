// WavePlay — audio URL intelligence: validation, format detection, CORS probe,
// honest error reporting and HLS handling (native, else lazily loaded hls.js).
import { asset } from "../core/paths.js";
import { safeHttpUrl, formatFromUrl, formatFromMime, extOf, isAudioMime, prettyHost, fmtBytes } from "../core/format.js";

const PROBE_TIMEOUT = 9000;

export const URL_ERRORS = {
  invalid: {
    title: "That is not a valid audio link",
    hint: "Paste a full link that starts with http:// or https://, for example https://example.com/song.mp3",
  },
  notmedia: {
    title: "This link is a web page, not an audio file",
    hint: "A normal website URL returns HTML, not audio. Open the page, right-click the audio player and copy the direct media link (it usually ends in .mp3, .m4a, .ogg, .wav or .m3u8).",
  },
  denied: {
    title: "Access denied by the server",
    hint: "The host refused the request (401/403). The file may be private, or the link may have expired. Check the link in a new tab.",
  },
  notfound: {
    title: "Audio not found (404)",
    hint: "The file was moved or deleted, or the shared link has expired. Ask the sender for a fresh link.",
  },
  expired: {
    title: "This link has expired",
    hint: "Signed media links usually carry an expiry time. Reload the original page to get a new link.",
  },
  network: {
    title: "Could not reach the audio",
    hint: "Check your internet connection. If the link works in a browser tab but not here, the host may be blocking cross-site requests.",
  },
  unsupported: {
    title: "This browser cannot decode that format",
    hint: "Try MP3, WAV, OGG/Opus or M4A/AAC. Formats like WMA or DRM-protected files are not supported by browsers.",
  },
  hls: {
    title: "HLS stream could not be played",
    hint: "This browser has no native HLS support and the stream could not be loaded. Try Safari or iOS, or use a direct MP3 link.",
  },
};

function fail(code, extra = {}) {
  return { ok: false, error: { code, ...(URL_ERRORS[code] || URL_ERRORS.network), ...extra } };
}

function looksLikeExpiry(url) {
  try {
    const u = new URL(url);
    for (const key of ["expires", "expire", "expiry", "Expires"]) {
      const v = u.searchParams.get(key);
      if (v && /^\d{9,13}$/.test(v)) {
        const ms = v.length > 10 ? Number(v) : Number(v) * 1000;
        if (ms < Date.now()) return true;
      }
    }
  } catch { /* ignore */ }
  return false;
}

/** Validate + probe a URL. Never throws. */
export async function probeUrl(raw) {
  const url = safeHttpUrl(raw);
  if (!url) return fail("invalid");
  const href = url.href;
  const fromExt = formatFromUrl(href);
  const isHls = fromExt && fromExt.ext === "m3u8";

  if (looksLikeExpiry(href)) return fail("expired", { url: href });

  const result = {
    ok: true,
    url: href,
    host: prettyHost(href),
    corsOk: false,
    contentType: "",
    format: fromExt || null,
    size: 0,
    kind: isHls ? "hls" : "audio",
    warnings: [],
    verified: false,
  };

  if (isHls) return result;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT);
  const init = { mode: "cors", credentials: "omit", redirect: "follow", signal: controller.signal };

  let res = null;
  try {
    res = await fetch(href, { ...init, method: "HEAD" });
    if (!res.ok && [403, 405, 501].includes(res.status)) {
      res = await fetch(href, { ...init, method: "GET", headers: { Range: "bytes=0-1" } });
    }
  } catch {
    res = null;
  } finally {
    clearTimeout(timer);
  }

  if (res) {
    result.corsOk = true;
    result.verified = true;
    result.contentType = (res.headers.get("content-type") || "").toLowerCase();
    const len = Number(res.headers.get("content-length"));
    if (Number.isFinite(len) && len > 2) result.size = len;

    if (res.status === 401 || res.status === 403) return fail("denied", { url: href, status: res.status });
    if (res.status === 404 || res.status === 410) return fail("notfound", { url: href, status: res.status });
    if (res.status >= 500) return fail("network", { url: href, status: res.status });

    if (/text\/html|application\/xhtml/i.test(result.contentType)) {
      return fail("notmedia", { url: href, contentType: result.contentType });
    }
    const byMime = formatFromMime(result.contentType);
    if (byMime) result.format = byMime;
    else if (result.contentType && !isAudioMime(result.contentType) && !/octet-stream|application\/vnd\.apple\.mpegurl/i.test(result.contentType)) {
      result.warnings.push(`The server reported “${result.contentType}”, which is not an audio type. Playback may fail.`);
    }
    if (/mpegurl/i.test(result.contentType) || extOf(href) === "m3u8") result.kind = "hls";
    if (fromExt && byMime && fromExt.ext !== byMime.ext && !(fromExt.ext === "oga" && byMime.ext === "ogg")) {
      result.warnings.push(`The link ends in .${fromExt.ext} but the server sent ${byMime.label}. Playing what the server sends.`);
    }
  } else {
    // CORS-blocked or offline. Confirm whether the host is reachable at all.
    try {
      await fetch(href, { mode: "no-cors", credentials: "omit", cache: "no-store" });
      result.corsOk = false;
      result.warnings.push("This host does not allow cross-origin checks, so metadata, EQ and the visualizer are unavailable for it. Playback may still work.");
    } catch {
      if (!navigator.onLine) return fail("network", { url: href, offline: true });
      result.corsOk = false;
      result.warnings.push("The link could not be verified from this browser. Playback will be attempted directly.");
    }
  }

  if (result.format && result.format.ext === "wma") return fail("unsupported", { url: href });
  return result;
}

/* ------------------------------- HLS ------------------------------- */

let hlsLoader = null;

async function loadHlsLib() {
  if (window.Hls) return window.Hls;
  if (hlsLoader) return hlsLoader;
  hlsLoader = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = asset("vendor/hls.min.js");
    script.async = true;
    script.onload = () => (window.Hls ? resolve(window.Hls) : reject(new Error("hls.js failed to initialise")));
    script.onerror = () => reject(new Error("hls.js could not be loaded"));
    document.head.append(script);
  });
  return hlsLoader;
}

export function nativeHlsSupported() {
  const a = document.createElement("audio");
  return !!a.canPlayType("application/vnd.apple.mpegurl");
}

/**
 * Play an HLS stream into the engine. Native HLS (Safari/iOS) is preferred;
 * other browsers get hls.js loaded on demand (MSE required).
 */
export async function playHls(engine, url, { autoplay = true } = {}) {
  const el = await engine.prepareStream();
  if (nativeHlsSupported()) {
    el.src = url;
    el.load();
    await engine.waitForMetadata();
    if (autoplay) await engine.play();
    return { ok: true, mode: "native" };
  }
  const Hls = await loadHlsLib();
  if (!Hls || !Hls.isSupported()) throw new Error("This browser cannot play HLS streams (Media Source Extensions unavailable).");
  const hls = new Hls({ enableWorker: true, lowLatencyMode: false });
  hls.attachMedia(el);
  hls.loadSource(url);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("HLS stream timed out")), 15000);
    hls.on(Hls.Events.MANIFEST_PARSED, () => { clearTimeout(timer); resolve(); });
    hls.on(Hls.Events.ERROR, (_evt, data) => {
      if (data && data.fatal) { clearTimeout(timer); reject(new Error(`HLS error: ${data.type} / ${data.details}`)); }
    });
  });
  engine.setActiveHls(hls);
  if (autoplay) await engine.play();
  return { ok: true, mode: "hls.js" };
}
