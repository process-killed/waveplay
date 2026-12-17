// WavePlay — audio metadata readers (ID3v2/v1, MP4/M4A, FLAC, Ogg, WAV header).
// Everything runs on ArrayBuffers in the page; nothing is uploaded.

const latin1 = (bytes, start, end) => {
  let out = "";
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]);
  return out;
};

function decodeText(bytes, start, end, encoding) {
  const slice = bytes.subarray(start, end);
  try {
    if (encoding === 1) {
      // UTF-16 with BOM
      if (slice[0] === 0xff && slice[1] === 0xfe) return new TextDecoder("utf-16le").decode(slice.subarray(2));
      if (slice[0] === 0xfe && slice[1] === 0xff) return new TextDecoder("utf-16be").decode(slice.subarray(2));
      return new TextDecoder("utf-16le").decode(slice);
    }
    if (encoding === 2) return new TextDecoder("utf-16be").decode(slice);
    if (encoding === 3) return new TextDecoder("utf-8").decode(slice);
  } catch { /* fall through to latin1 */ }
  return latin1(slice, 0, slice.length);
}

const clean = (s) => String(s || "").replace(/\u0000+$/g, "").replace(/^\u0000+/, "").trim();

function syncSafe(bytes, off) {
  return ((bytes[off] & 0x7f) << 21) | ((bytes[off + 1] & 0x7f) << 14) | ((bytes[off + 2] & 0x7f) << 7) | (bytes[off + 3] & 0x7f);
}

const GENRES = ["Blues", "Classic Rock", "Country", "Dance", "Disco", "Funk", "Grunge", "Hip-Hop", "Jazz", "Metal", "New Age", "Oldies", "Other", "Pop", "R&B", "Rap", "Reggae", "Rock", "Techno", "Industrial", "Alternative", "Ska", "Death Metal", "Pranks", "Soundtrack", "Euro-Techno", "Ambient", "Trip-Hop", "Vocal", "Jazz+Funk", "Fusion", "Trance", "Classical", "Instrumental", "Acid", "House", "Game", "Sound Clip", "Gospel", "Noise", "AlternRock", "Bass", "Soul", "Punk", "Space", "Meditative", "Instrumental Pop", "Instrumental Rock", "Ethnic", "Gothic", "Darkwave", "Techno-Industrial", "Electronic", "Pop-Folk", "Eurodance", "Dream", "Southern Rock", "Comedy", "Cult", "Gangsta", "Top 40", "Christian Rap", "Pop/Funk", "Jungle", "Native American", "Cabaret", "New Wave", "Psychedelic", "Rave", "Showtunes", "Trailer", "Lo-Fi", "Tribal", "Acid Punk", "Acid Jazz", "Polka", "Retro", "Musical", "Rock & Roll", "Hard Rock"];

function normaliseGenre(raw) {
  const s = clean(raw);
  const m = s.match(/^\(?(\d{1,3})\)?\s*(.*)$/);
  if (m && GENRES[Number(m[1])]) return m[2] ? `${GENRES[Number(m[1])]} / ${m[2]}` : GENRES[Number(m[1])];
  return s;
}

/* ------------------------------- ID3v2 ------------------------------- */

export function parseId3v2(buf) {
  const b = new Uint8Array(buf);
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return null;
  const major = b[3];
  const flags = b[5];
  let offset = 10;
  const tagSize = syncSafe(b, 6);
  const end = Math.min(b.length, 10 + tagSize);
  if (flags & 0x40) offset += major === 3 || major === 4 ? 4 : 0; // extended header (approx)
  const tags = {};
  let picture = null;

  while (offset < end - 10) {
    if (major === 2) {
      const id = latin1(b, offset, offset + 3);
      if (!/^[A-Z0-9]{3}$/.test(id)) break;
      const size = (b[offset + 3] << 16) | (b[offset + 4] << 8) | b[offset + 5];
      if (size <= 0) break;
      readFrame(tags, id, b, offset + 6, offset + 6 + size, (p) => { picture = picture || p; });
      offset += 6 + size;
    } else {
      const id = latin1(b, offset, offset + 4);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      let size = major === 4 ? syncSafe(b, offset + 4) : ((b[offset + 4] << 24) | (b[offset + 5] << 16) | (b[offset + 6] << 8) | b[offset + 7]) >>> 0;
      if (size <= 0 || offset + 10 + size > b.length + 4) break;
      readFrame(tags, id, b, offset + 10, Math.min(b.length, offset + 10 + size), (p) => { picture = picture || p; });
      offset += 10 + size;
    }
  }
  return { ...tags, picture, format: "ID3v2" };
}

function readFrame(tags, id, b, start, end, setPicture) {
  const enc = b[start];
  const body = () => decodeText(b, start + 1, end, enc);
  switch (id) {
    case "TIT2": case "TT2": tags.title = clean(body()); break;
    case "TPE1": case "TP1": tags.artist = clean(body()); break;
    case "TPE2": case "TP2": tags.albumArtist = clean(body()); break;
    case "TALB": case "TAL": tags.album = clean(body()); break;
    case "TCON": case "TCO": tags.genre = normaliseGenre(body()); break;
    case "TRCK": case "TRK": tags.track = clean(body()); break;
    case "TYER": case "TYE": case "TDRC": tags.year = clean(body()).slice(0, 4); break;
    case "TCOM": tags.composer = clean(body()); break;
    case "TBPM": tags.bpm = clean(body()); break;
    case "APIC": case "PIC": {
      let p = start + 1;
      let mime;
      if (id === "PIC") { mime = `image/${latin1(b, p, p + 3).toLowerCase()}`; p += 3; }
      else {
        let e = p;
        while (e < end && b[e] !== 0) e++;
        mime = latin1(b, p, e) || "image/jpeg";
        p = e + 1;
      }
      p += 1; // picture type
      if (enc === 1 || enc === 2) { while (p + 1 < end && !(b[p] === 0 && b[p + 1] === 0)) p += 2; p += 2; }
      else { while (p < end && b[p] !== 0) p++; p += 1; }
      if (p < end) {
        const data = b.subarray(p, end);
        if (data.length > 100) {
          setPicture({ blob: new Blob([data], { type: mime || "image/jpeg" }), mime: mime || "image/jpeg" });
        }
      }
      break;
    }
    default: break;
  }
}

/* ------------------------------- ID3v1 ------------------------------- */

export function parseId3v1(buf) {
  const b = new Uint8Array(buf);
  if (b.length < 128) return null;
  const off = b.length - 128;
  if (!(b[off] === 0x54 && b[off + 1] === 0x41 && b[off + 2] === 0x47)) return null;
  const str = (s, e) => clean(latin1(b, off + s, off + e));
  const genreIdx = b[off + 127];
  return {
    title: str(3, 33), artist: str(33, 63), album: str(63, 93), year: str(93, 97),
    genre: GENRES[genreIdx] || "", format: "ID3v1", picture: null,
  };
}

/* -------------------------------- MP4 -------------------------------- */

export function parseMp4(buf) {
  const b = new Uint8Array(buf);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = { picture: null, format: "MP4" };
  const findBox = (start, end, type) => {
    let p = start;
    while (p + 8 <= end) {
      const size = dv.getUint32(p);
      const t = latin1(b, p + 4, p + 8);
      if (size < 8) return null;
      const boxEnd = Math.min(end, p + size);
      if (t === type) return { start: p + 8, end: boxEnd };
      p = boxEnd;
    }
    return null;
  };
  const moov = findBox(0, b.length, "moov");
  if (!moov) return null;
  const udta = findBox(moov.start, moov.end, "udta");
  const meta = udta ? findBox(udta.start, udta.end, "meta") : null;
  const ilst = meta ? findBox(meta.start + 4, meta.end, "ilst") : null;
  if (!ilst) return out;
  let p = ilst.start;
  while (p + 8 <= ilst.end) {
    const size = dv.getUint32(p);
    const name = latin1(b, p + 4, p + 8);
    if (size < 8) break;
    const boxEnd = Math.min(ilst.end, p + size);
    const dataBox = findBox(p + 8, boxEnd, "data");
    if (dataBox) {
      const payload = dataBox.start + 8; // skip version/flags + locale
      const bytes = b.subarray(payload, dataBox.end);
      const text = () => clean(new TextDecoder("utf-8").decode(bytes));
      switch (name) {
        case "\u00a9nam": out.title = text(); break;
        case "\u00a9ART": out.artist = text(); break;
        case "aART": out.albumArtist = text(); break;
        case "\u00a9alb": out.album = text(); break;
        case "\u00a9gen": out.genre = text(); break;
        case "\u00a9day": out.year = text().slice(0, 4); break;
        case "trkn": if (bytes.length >= 4) out.track = String((bytes[2] << 8) | bytes[3]); break;
        case "covr": {
          const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
          const mime = isPng ? "image/png" : "image/jpeg";
          out.picture = { blob: new Blob([bytes], { type: mime }), mime };
          break;
        }
        default: break;
      }
    }
    p = boxEnd;
  }
  return out;
}

/* -------------------------------- FLAC -------------------------------- */

export function parseFlac(buf) {
  const b = new Uint8Array(buf);
  if (!(b[0] === 0x66 && b[1] === 0x4c && b[2] === 0x61 && b[3] === 0x43)) return null;
  let p = 4;
  const out = { picture: null, format: "FLAC" };
  while (p + 4 <= b.length) {
    const header = b[p];
    const last = header & 0x80;
    const type = header & 0x7f;
    const len = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
    const start = p + 4;
    const end = Math.min(b.length, start + len);
    if (type === 4) Object.assign(out, parseVorbisComment(b, start, end));
    if (type === 6) {
      const dv = new DataView(b.buffer, b.byteOffset);
      let q = start + 4;
      const mimeLen = dv.getUint32(q); q += 4;
      const mime = latin1(b, q, q + mimeLen); q += mimeLen;
      const descLen = dv.getUint32(q); q += 4 + descLen;
      q += 16; // dimensions + depth + colours
      const dataLen = dv.getUint32(q); q += 4;
      if (dataLen > 100 && q + dataLen <= end) {
        out.picture = { blob: new Blob([b.subarray(q, q + dataLen)], { type: mime || "image/jpeg" }), mime: mime || "image/jpeg" };
      }
    }
    if (last) break;
    p = end;
  }
  return out;
}

function parseVorbisComment(b, start, end) {
  const dv = new DataView(b.buffer, b.byteOffset);
  const out = {};
  try {
    let p = start;
    const vendorLen = dv.getUint32(p, true); p += 4 + vendorLen;
    const count = dv.getUint32(p, true); p += 4;
    for (let i = 0; i < count && p + 4 <= end; i++) {
      const len = dv.getUint32(p, true); p += 4;
      const str = clean(new TextDecoder("utf-8").decode(b.subarray(p, Math.min(end, p + len))));
      p += len;
      const eq = str.indexOf("=");
      if (eq < 0) continue;
      const key = str.slice(0, eq).toUpperCase();
      const val = str.slice(eq + 1);
      if (key === "TITLE") out.title = val;
      else if (key === "ARTIST") out.artist = val;
      else if (key === "ALBUM") out.album = val;
      else if (key === "GENRE") out.genre = val;
      else if (key === "TRACKNUMBER") out.track = val;
      else if (key === "DATE") out.year = val.slice(0, 4);
      else if (key === "ALBUMARTIST") out.albumArtist = val;
    }
  } catch { /* malformed comments are ignored */ }
  return out;
}

/* --------------------------------- Ogg --------------------------------- */

export function parseOgg(buf) {
  const b = new Uint8Array(buf);
  if (!(b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53)) return null;
  const text = latin1(b, 0, Math.min(b.length, 200000));
  const idx = text.indexOf("OpusTags");
  const vorbis = text.indexOf("\u0003vorbis");
  if (idx >= 0) {
    return { ...parseVorbisComment(b, idx + 8, b.length), picture: null, format: "Ogg Opus" };
  }
  if (vorbis >= 0) {
    return { ...parseVorbisComment(b, vorbis + 7, b.length), picture: null, format: "Ogg Vorbis" };
  }
  return { picture: null, format: "Ogg" };
}

/* --------------------------------- WAV --------------------------------- */

export function parseWavInfo(buf) {
  const b = new Uint8Array(buf);
  if (!(b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46)) return null;
  const dv = new DataView(b.buffer, b.byteOffset);
  let p = 12;
  let fmt = null;
  let dataSize = 0;
  while (p + 8 <= b.length) {
    const id = latin1(b, p, p + 4);
    const size = dv.getUint32(p + 4, true);
    if (id === "fmt ") {
      fmt = {
        channels: dv.getUint16(p + 10, true),
        sampleRate: dv.getUint32(p + 12, true),
        byteRate: dv.getUint32(p + 16, true),
        bits: dv.getUint16(p + 22, true),
      };
    } else if (id === "data") {
      dataSize = size;
      break;
    }
    p += 8 + size + (size % 2);
  }
  if (!fmt) return null;
  return {
    format: "WAV", ...fmt, dataSize,
    duration: fmt.byteRate ? dataSize / fmt.byteRate : 0,
    picture: null,
  };
}

/* ------------------------------ dispatch ------------------------------ */

export function parseTags(buf) {
  if (!buf || buf.byteLength < 12) return null;
  const b = new Uint8Array(buf);
  let tags = null;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) tags = parseId3v2(buf);
  if (!tags && b[0] === 0x66 && b[1] === 0x4c && b[2] === 0x61 && b[3] === 0x43) tags = parseFlac(buf);
  if (!tags && b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67) tags = parseOgg(buf);
  if (!tags && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) tags = parseMp4(buf);
  if (!tags && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) {
    const wav = parseWavInfo(buf);
    if (wav) tags = wav;
  }
  if (!tags) {
    // MP3 without an ID3v2 tag may still carry ID3v1 at the end
    tags = parseId3v1(buf);
  }
  return tags || { picture: null };
}

/** Read tags from a File/Blob, reading only the head (and tail for MP4/ID3v1). */
export async function tagsFromBlob(file) {
  const head = await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer();
  const b = new Uint8Array(head);
  const isMp4 = b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;
  const moovMissing = isMp4 && !latin1(b, 0, Math.min(b.length, 1024 * 1024)).includes("moov");
  if (moovMissing && file.size <= 60 * 1024 * 1024) {
    return parseTags(await file.arrayBuffer());
  }
  if (!isMp4 && file.size > 128) {
    const tail = await file.slice(Math.max(0, file.size - 128)).arrayBuffer();
    const headTags = parseTags(head);
    if (headTags && (headTags.title || headTags.artist || headTags.album)) return headTags;
    const tailTags = parseId3v1(tail);
    if (tailTags) return { ...headTags, ...tailTags, picture: headTags.picture || null };
    return headTags;
  }
  return parseTags(head);
}

/** Fetch tags from a remote URL using a ranged request (needs CORS). */
export async function tagsFromUrl(url, bytes = 512 * 1024) {
  const res = await fetch(url, {
    headers: { Range: `bytes=0-${bytes - 1}` },
    mode: "cors",
    credentials: "omit",
  });
  if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  return parseTags(buf);
}

/** Duration via a throwaway audio element. */
export function mediaDuration(src) {
  return new Promise((resolve) => {
    const a = new Audio();
    a.preload = "metadata";
    let done = false;
    const finish = (v) => { if (done) return; done = true; a.removeAttribute("src"); resolve(v); };
    a.addEventListener("loadedmetadata", () => finish(Number.isFinite(a.duration) ? a.duration : 0), { once: true });
    a.addEventListener("error", () => finish(0), { once: true });
    setTimeout(() => finish(Number.isFinite(a.duration) ? a.duration : 0), 12000);
    a.src = src;
  });
}

/** Decode audio to an AudioBuffer (bounded by size to protect low-memory devices). */
export async function decodeAudio(blobOrBuffer, maxBytes = 60 * 1024 * 1024) {
  const buf = blobOrBuffer instanceof Blob ? await blobOrBuffer.arrayBuffer() : blobOrBuffer;
  if (buf.byteLength > maxBytes) {
    throw new Error(`File is too large to decode in this browser (${Math.round(buf.byteLength / 1048576)} MB).`);
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  try {
    const audio = await ctx.decodeAudioData(buf.slice(0));
    return audio;
  } finally {
    try { ctx.close(); } catch { /* ignore */ }
  }
}

/** Peak envelope for waveform drawing, computed from an AudioBuffer. */
export function peaksFromBuffer(audioBuffer, buckets = 400) {
  const ch = audioBuffer.numberOfChannels;
  const len = audioBuffer.length;
  const block = Math.max(1, Math.floor(len / buckets));
  const data = [];
  for (let c = 0; c < ch; c++) data.push(audioBuffer.getChannelData(c));
  const peaks = new Float32Array(buckets);
  for (let i = 0; i < buckets; i++) {
    let max = 0;
    const start = i * block;
    const end = Math.min(len, start + block);
    for (let c = 0; c < ch; c++) {
      const arr = data[c];
      for (let j = start; j < end; j += 4) {
        const v = Math.abs(arr[j]);
        if (v > max) max = v;
      }
    }
    peaks[i] = max;
  }
  return peaks;
}
