// WavePlay — local audio I/O helpers for the tools studio (no server, no uploads).

/** Encode channel data to a 16-bit PCM WAV blob. */
export function encodeWav(channels, sampleRate) {
  const numCh = channels.length;
  const len = channels[0].length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = len * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  let off = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export function cloneChannels(audioBuffer, from = 0, to = audioBuffer.length) {
  const start = Math.max(0, Math.min(audioBuffer.length, Math.floor(from)));
  const end = Math.max(start, Math.min(audioBuffer.length, Math.floor(to)));
  const out = [];
  for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
    out.push(audioBuffer.getChannelData(c).slice(start, end));
  }
  return out;
}

/** Apply gain, fades and simple (linear-interpolated) speed change. */
export function processChannels(channels, sampleRate, { gain = 1, fadeIn = 0, fadeOut = 0, speed = 1 } = {}) {
  let out = channels.map((ch) => Float32Array.from(ch));
  const total = out[0] ? out[0].length : 0;
  if (!total) return { channels: out, sampleRate };
  const fi = Math.min(total, Math.floor(fadeIn * sampleRate));
  const fo = Math.min(total, Math.floor(fadeOut * sampleRate));
  for (const ch of out) {
    for (let i = 0; i < total; i++) {
      let g = gain;
      if (fi > 0 && i < fi) g *= i / fi;
      if (fo > 0 && i > total - fo) g *= (total - i) / fo;
      ch[i] *= g;
    }
  }
  if (Math.abs(speed - 1) > 0.001 && speed > 0.05) {
    const newLen = Math.max(1, Math.floor(total / speed));
    out = out.map((ch) => {
      const dst = new Float32Array(newLen);
      for (let i = 0; i < newLen; i++) {
        const src = i * speed;
        const i0 = Math.floor(src);
        const i1 = Math.min(total - 1, i0 + 1);
        const t = src - i0;
        dst[i] = ch[i0] * (1 - t) + ch[i1] * t;
      }
      return dst;
    });
  }
  return { channels: out, sampleRate };
}

export function peakDb(channels, from, to) {
  let peak = 0;
  for (const ch of channels) {
    for (let i = from; i < to; i++) {
      const v = Math.abs(ch[i]);
      if (v > peak) peak = v;
    }
  }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}

/** Detect silent ranges (seconds) using an RMS window. */
export function detectSilence(channels, sampleRate, { thresholdDb = -40, minSilence = 0.6 } = {}) {
  const total = channels[0] ? channels[0].length : 0;
  const win = Math.max(256, Math.floor(sampleRate * 0.05));
  const threshold = 10 ** (thresholdDb / 20);
  const regions = [];
  let start = -1;
  for (let i = 0; i < total; i += win) {
    let sum = 0, n = 0;
    const end = Math.min(total, i + win);
    for (const ch of channels) {
      for (let j = i; j < end; j++) { sum += ch[j] * ch[j]; n++; }
    }
    const rms = n ? Math.sqrt(sum / n) : 0;
    const silent = rms < threshold;
    if (silent && start < 0) start = i;
    if (!silent && start >= 0) {
      const dur = (i - start) / sampleRate;
      if (dur >= minSilence) regions.push({ start: start / sampleRate, end: i / sampleRate, duration: dur });
      start = -1;
    }
  }
  if (start >= 0) {
    const dur = (total - start) / sampleRate;
    if (dur >= minSilence) regions.push({ start: start / sampleRate, end: total / sampleRate, duration: dur });
  }
  return regions;
}

/** Peaks for drawing. */
export function drawPeaks(canvas, peaks, color = "#8b7cff", color2 = "#48c6ef") {
  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, color);
  g.addColorStop(1, color2);
  ctx.fillStyle = g;
  const n = peaks.length;
  const bw = w / n;
  for (let i = 0; i < n; i++) {
    const v = Math.max(0.005, peaks[i]);
    const bh = v * h * 0.9;
    ctx.fillRect(i * bw, (h - bh) / 2, Math.max(1, bw * 0.8), bh);
  }
}

/** Build an ID3v2.3 tag and prepend it to MP3 data (strips an existing tag). */
export function writeId3v23(mp3Bytes, tags) {
  const enc = new TextEncoder();
  const textFrame = (id, value) => {
    if (!value) return new Uint8Array(0);
    // UTF-16LE with BOM (encoding byte 0x01)
    const body = new Uint8Array(1 + 2 + value.length * 2);
    body[0] = 0x01;
    body[1] = 0xff;
    body[2] = 0xfe;
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      body[3 + i * 2] = code & 0xff;
      body[4 + i * 2] = code >> 8;
    }
    const frame = new Uint8Array(10 + body.length);
    for (let i = 0; i < 4; i++) frame[i] = id.charCodeAt(i);
    const size = body.length;
    frame[4] = (size >>> 24) & 0xff;
    frame[5] = (size >>> 16) & 0xff;
    frame[6] = (size >>> 8) & 0xff;
    frame[7] = size & 0xff;
    frame.set(body, 10);
    return frame;
  };

  const frames = [
    textFrame("TIT2", tags.title),
    textFrame("TPE1", tags.artist),
    textFrame("TALB", tags.album),
    textFrame("TCON", tags.genre),
    textFrame("TRCK", tags.track),
    textFrame("TYER", tags.year),
  ].filter((f) => f.length);

  const bodyLen = frames.reduce((a, f) => a + f.length, 0);
  const header = new Uint8Array(10);
  header[0] = 0x49; header[1] = 0x44; header[2] = 0x33; // ID3
  header[3] = 0x03; header[4] = 0x00; header[5] = 0x00;
  header[6] = (bodyLen >>> 21) & 0x7f;
  header[7] = (bodyLen >>> 14) & 0x7f;
  header[8] = (bodyLen >>> 7) & 0x7f;
  header[9] = bodyLen & 0x7f;

  let audio = mp3Bytes;
  if (audio[0] === 0x49 && audio[1] === 0x44 && audio[2] === 0x33) {
    const size = ((audio[6] & 0x7f) << 21) | ((audio[7] & 0x7f) << 14) | ((audio[8] & 0x7f) << 7) | (audio[9] & 0x7f);
    audio = audio.subarray(10 + size);
  }
  const out = new Uint8Array(header.length + bodyLen + audio.length);
  out.set(header, 0);
  let off = header.length;
  for (const f of frames) { out.set(f, off); off += f.length; }
  out.set(audio, off);
  return new Blob([out], { type: "audio/mpeg" });
}

export const estimateBytes = (seconds, kbps) => Math.round((seconds * kbps * 1000) / 8);

export function formatDb(db) {
  if (!Number.isFinite(db)) return "−∞ dB";
  return `${db > 0 ? "+" : ""}${db.toFixed(1)} dB`;
}
