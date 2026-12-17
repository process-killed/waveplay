// WavePlay — format capability detection and content sniffing.
// Browsers decode a fixed set of codecs; this module reports honestly what the
// current browser can play and identifies files by their bytes, not their name.

export const FORMATS = [
  { ext: "mp3", label: "MP3", mime: "audio/mpeg", codecs: ["audio/mpeg", "audio/mp3", "audio/x-mpeg"] },
  { ext: "m4a", label: "M4A / AAC", mime: "audio/mp4", codecs: ["audio/mp4", 'audio/mp4; codecs="mp4a.40.2"', "audio/x-m4a"] },
  { ext: "aac", label: "AAC", mime: "audio/aac", codecs: ["audio/aac", "audio/aacp", "audio/x-aac"] },
  { ext: "wav", label: "WAV", mime: "audio/wav", codecs: ["audio/wav", "audio/wave", "audio/x-wav"] },
  { ext: "ogg", label: "OGG Vorbis", mime: "audio/ogg", codecs: ["audio/ogg", 'audio/ogg; codecs="vorbis"'] },
  { ext: "opus", label: "Opus", mime: "audio/ogg", codecs: ['audio/ogg; codecs="opus"', "audio/opus"] },
  { ext: "flac", label: "FLAC", mime: "audio/flac", codecs: ["audio/flac", "audio/x-flac"] },
  { ext: "webm", label: "WebM audio", mime: "audio/webm", codecs: ["audio/webm", 'audio/webm; codecs="opus"'] },
  { ext: "aiff", label: "AIFF", mime: "audio/aiff", codecs: ["audio/aiff", "audio/x-aiff"] },
  { ext: "wma", label: "WMA", mime: "audio/x-ms-wma", codecs: ["audio/x-ms-wma"] },
  { ext: "amr", label: "AMR", mime: "audio/amr", codecs: ["audio/amr"] },
  { ext: "3gp", label: "3GP audio", mime: "audio/3gpp", codecs: ["audio/3gpp", "audio/3gpp2"] },
  { ext: "m3u8", label: "HLS stream", mime: "application/vnd.apple.mpegurl", codecs: ["application/vnd.apple.mpegurl"] },
];

export const AUDIO_EXT_RE = /\.(mp3|m4a|m4b|mp4|aac|wav|wave|ogg|oga|opus|flac|webm|weba|aif|aiff|wma|amr|3gp|3gpp|caf|mka|m3u|m3u8)$/i;

const probeEl = () => (typeof document !== "undefined" ? document.createElement("audio") : null);

/** "probably" | "maybe" | "" — the browser's own answer. */
export function canPlayAny(codecs = []) {
  const el = probeEl();
  if (!el) return "";
  let best = "";
  for (const c of codecs) {
    const v = el.canPlayType(c);
    if (v === "probably") return "probably";
    if (v === "maybe") best = "maybe";
  }
  return best;
}

export function formatByExt(ext = "") {
  const e = String(ext).toLowerCase().replace(/^\./, "");
  const direct = FORMATS.find((f) => f.ext === e);
  if (direct) return direct;
  if (e === "m4b" || e === "mp4") return FORMATS.find((f) => f.ext === "m4a");
  if (e === "oga" || e === "mka") return FORMATS.find((f) => f.ext === "ogg");
  if (e === "weba") return FORMATS.find((f) => f.ext === "webm");
  if (e === "aif") return FORMATS.find((f) => f.ext === "aiff");
  if (e === "m3u") return FORMATS.find((f) => f.ext === "m3u8");
  return null;
}

/** { level, label, ext } for a file extension. */
export function supportFor(ext) {
  const fmt = formatByExt(ext);
  if (!fmt) return { level: "", label: String(ext || "").toUpperCase() || "Unknown", ext };
  return { level: canPlayAny(fmt.codecs), label: fmt.label, ext: fmt.ext };
}

/** Full matrix for the settings screen. */
export function browserReport() {
  return FORMATS.map((f) => {
    const level = canPlayAny(f.codecs);
    return { ext: f.ext, label: f.label, level, supported: !!level };
  });
}

/* ------------------------------ sniffing ------------------------------ */

const ascii = (bytes, start, len) => {
  let s = "";
  for (let i = start; i < start + len && i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
};

/** Identify a container from its first bytes. */
export function sniff(bytes) {
  if (!bytes || bytes.length < 12) return null;
  const b = bytes;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return { ext: "mp3", label: "MP3", mime: "audio/mpeg" };
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) {
    const kind = ascii(b, 8, 4);
    if (kind === "WAVE") return { ext: "wav", label: "WAV", mime: "audio/wav" };
    if (kind === "AVI ") return null;
    return { ext: "wav", label: "RIFF audio", mime: "audio/wav" };
  }
  if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return { ext: "ogg", label: "OGG", mime: "audio/ogg" };
  if (b[0] === 0x66 && b[1] === 0x4c && b[2] === 0x61 && b[3] === 0x43) return { ext: "flac", label: "FLAC", mime: "audio/flac" };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: "webm", label: "WebM / Matroska", mime: "audio/webm" };
  if (ascii(b, 4, 4) === "ftyp") {
    const brand = ascii(b, 8, 4);
    if (/M4A|M4B|mp42|mp41|isom|iso2|dash|M4V|avc1/i.test(brand)) return { ext: "m4a", label: "M4A / MP4 audio", mime: "audio/mp4" };
    return { ext: "m4a", label: "MP4 container", mime: "audio/mp4" };
  }
  if (b[0] === 0xff && (b[1] === 0xf1 || b[1] === 0xf9 || b[1] === 0xf0)) return { ext: "aac", label: "AAC (ADTS)", mime: "audio/aac" };
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return { ext: "mp3", label: "MPEG audio", mime: "audio/mpeg" };
  if (ascii(b, 0, 4) === "FORM" && /AIFF|AIFC/.test(ascii(b, 8, 4))) return { ext: "aiff", label: "AIFF", mime: "audio/aiff" };
  if (ascii(b, 0, 4) === "caff") return { ext: "caf", label: "CAF", mime: "audio/x-caf" };
  if (ascii(b, 0, 5) === "#!AMR") return { ext: "amr", label: "AMR", mime: "audio/amr" };
  if (b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xb2 && b[3] === 0x75) return { ext: "wma", label: "WMA / ASF", mime: "audio/x-ms-wma" };
  if (ascii(b, 0, 4) === "fLaC") return { ext: "flac", label: "FLAC", mime: "audio/flac" };
  return null;
}

/**
 * Decide whether a File is audio, using type → extension → bytes.
 * Returns { ok, ext, label, mime, level, supported, reason }
 */
export async function classifyFile(file) {
  const name = file.name || "";
  const mime = (file.type || "").toLowerCase();
  const extFromName = (name.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || "";
  const looksAudioMime = /^audio\//.test(mime)
    || /^(application\/(ogg|x-mpegurl|vnd\.apple\.mpegurl|x-ms-wma|mp4))$/.test(mime);

  // Always look at the bytes: extensions lie, and phones often send no type.
  let sniffed = null;
  try {
    const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    sniffed = sniff(head);
  } catch { sniffed = null; }

  if (!sniffed && !looksAudioMime && !AUDIO_EXT_RE.test(name)) {
    return { ok: false, reason: "not an audio file", ext: extFromName };
  }

  // Prefer what the bytes say; fall back to the name/type.
  const ext = (sniffed && sniffed.ext) || extFromName;
  const fmt = formatByExt(ext);
  const level = fmt ? canPlayAny(fmt.codecs) : "";
  return {
    ok: true,
    ext: fmt ? fmt.ext : ext,
    label: (fmt ? fmt.label : (sniffed ? sniffed.label : (ext || "audio").toUpperCase())),
    mime: (sniffed && sniffed.mime) || mime || (fmt ? fmt.mime : ""),
    level,
    supported: !!level,
    sniffed: !!sniffed,
    mismatch: !!(sniffed && extFromName && formatByExt(extFromName) && formatByExt(extFromName).ext !== fmt?.ext),
  };
}

/** Human sentence for an unsupported format. */
export function unsupportedHint(label = "this format") {
  const other = /M4A|AAC/i.test(label) ? "Chrome, Edge and Safari" : "Chrome or Edge";
  return `This browser cannot decode ${label}. ${other} can play it, or convert the file to MP3/WAV first (Audio tools → Format conversion).`;
}
