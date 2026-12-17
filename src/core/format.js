// WavePlay — formatting, URL and media-format helpers

export function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "--:--";
  const s = Math.floor(sec % 60);
  const m = Math.floor((sec / 60) % 60);
  const h = Math.floor(sec / 3600);
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function parseTime(str) {
  if (!str) return NaN;
  const parts = String(str).trim().split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return NaN;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

export function fmtBytes(bytes, digits = 1) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 100 ? 0 : digits)} ${units[i]}`;
}

export function fmtDate(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function relTime(ts) {
  if (!ts) return "";
  const diff = (Date.now() - ts) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)} d ago`;
  return fmtDate(ts);
}

/** Formats the browser can normally decode, for honest UI labels. */
export const FORMAT_INFO = {
  mp3: { label: "MP3", mime: "audio/mpeg" },
  wav: { label: "WAV", mime: "audio/wav" },
  ogg: { label: "OGG", mime: "audio/ogg" },
  oga: { label: "OGG", mime: "audio/ogg" },
  opus: { label: "Opus", mime: "audio/ogg" },
  aac: { label: "AAC", mime: "audio/aac" },
  m4a: { label: "M4A", mime: "audio/mp4" },
  mp4: { label: "MP4 audio", mime: "audio/mp4" },
  flac: { label: "FLAC", mime: "audio/flac" },
  weba: { label: "WebM", mime: "audio/webm" },
  webm: { label: "WebM", mime: "audio/webm" },
  m3u8: { label: "HLS stream", mime: "application/vnd.apple.mpegurl" },
  m3u: { label: "M3U playlist", mime: "audio/x-mpegurl" },
  aiff: { label: "AIFF", mime: "audio/aiff" },
  aif: { label: "AIFF", mime: "audio/aiff" },
  wma: { label: "WMA", mime: "audio/x-ms-wma" },
};

const AUDIO_MIME = /^audio\//i;

export function extOf(url = "") {
  try {
    const clean = String(url).split(/[?#]/)[0];
    const m = clean.match(/\.([a-z0-9]{2,5})$/i);
    return m ? m[1].toLowerCase() : "";
  } catch { return ""; }
}

export function formatFromUrl(url) {
  const ext = extOf(url);
  if (FORMAT_INFO[ext]) return { ext, ...FORMAT_INFO[ext] };
  return null;
}

export function formatFromMime(mime = "") {
  const m = String(mime).toLowerCase().split(";")[0].trim();
  if (!m) return null;
  for (const [ext, info] of Object.entries(FORMAT_INFO)) {
    if (info.mime === m) return { ext, ...info };
  }
  const ALIASES = {
    "audio/x-m4a": ["m4a", "M4A"],
    "audio/x-wav": ["wav", "WAV"],
    "audio/wave": ["wav", "WAV"],
    "audio/vnd.wave": ["wav", "WAV"],
    "audio/x-flac": ["flac", "FLAC"],
    "audio/mp4a-latm": ["m4a", "M4A"],
    "audio/x-aac": ["aac", "AAC"],
    "audio/x-mpeg": ["mp3", "MP3"],
    "audio/mpeg3": ["mp3", "MP3"],
    "audio/x-mpeg-3": ["mp3", "MP3"],
    "audio/x-ogg": ["ogg", "OGG"],
    "audio/vorbis": ["ogg", "OGG"],
    "application/ogg": ["ogg", "OGG"],
    "audio/x-ms-wma": ["wma", "WMA"],
  };
  if (ALIASES[m]) return { ext: ALIASES[m][0], label: ALIASES[m][1], mime: m };
  if (m === "audio/mpeg3" || m === "audio/x-mpeg-3") return { ext: "mp3", label: "MP3", mime: m };
  if (AUDIO_MIME.test(m)) return { ext: "", label: m.replace("audio/", "").toUpperCase(), mime: m };
  return null;
}

export const isAudioMime = (m = "") => AUDIO_MIME.test(String(m)) || /^application\/(ogg|x-mpegurl|vnd\.apple\.mpegurl)/i.test(String(m));

/** Canonicalise an http(s) URL; returns null when it is not a safe remote source. */
export function safeHttpUrl(input) {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (!raw) return null;
  let candidate = raw;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    // bare domain or path — assume https
    if (/^\/\//.test(candidate)) candidate = `https:${candidate}`;
    else if (/^[\w-]+(\.[\w-]+)+/.test(candidate)) candidate = `https://${candidate}`;
    else return null;
  }
  let url;
  try { url = new URL(candidate); } catch { return null; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname || /\s/.test(url.hostname)) return null;
  return url;
}

/** Only allow same-origin blob: URLs created by this app, or http(s). */
export function safeMediaSrc(src) {
  if (typeof src !== "string" || !src) return null;
  if (src.startsWith("blob:")) return src;
  if (src.startsWith("data:audio/")) return src;
  const u = safeHttpUrl(src);
  return u ? u.href : null;
}

export function prettyHost(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

export function truncate(str = "", n = 40) {
  const s = String(str);
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/** Human label for a byte rate (bitrate). */
export function fmtBitrate(bps) {
  if (!Number.isFinite(bps) || bps <= 0) return "—";
  return `${Math.round(bps / 1000)} kbps`;
}

export function pct(v, total) {
  if (!Number.isFinite(v) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(100, Math.max(0, (v / total) * 100));
}
