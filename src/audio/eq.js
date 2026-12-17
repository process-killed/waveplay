// WavePlay — equalizer presets and band mapping
import { bandFrequencies } from "./engine.js";

const F10 = bandFrequencies(10);

/** Presets are authored on the 10-band scale and interpolated for 5/15 bands. */
export const PRESETS = {
  flat: { name: "Normal", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  bass: { name: "Bass Boost", gains: [7, 6, 4, 2, 0, -1, -1, 0, 0, 1] },
  classical: { name: "Classical", gains: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4] },
  dance: { name: "Dance", gains: [5, 4, 1, 0, 0, -2, -3, -2, 3, 4] },
  electronic: { name: "Electronic", gains: [5, 4, 1, 0, -2, -1, 1, 2, 4, 5] },
  hiphop: { name: "Hip-Hop", gains: [6, 5, 2, 3, -1, -1, 1, 0, 2, 3] },
  jazz: { name: "Jazz", gains: [4, 3, 1, 2, -1, -1, 0, 1, 3, 4] },
  pop: { name: "Pop", gains: [-1, 2, 4, 5, 3, 0, -1, -1, 2, 3] },
  rock: { name: "Rock", gains: [5, 3, -1, -2, -1, 1, 3, 5, 4, 3] },
  vocal: { name: "Vocal", gains: [-2, -1, 1, 4, 5, 5, 3, 1, -1, -2] },
  acoustic: { name: "Acoustic", gains: [3, 3, 2, 1, 2, 2, 3, 3, 2, 1] },
  podcast: { name: "Podcast", gains: [-3, -2, 0, 3, 5, 5, 3, 1, -1, -2] },
  loudness: { name: "Loudness", gains: [6, 4, 0, -2, -3, -1, 2, 4, 5, 4] },
  treble: { name: "Treble Boost", gains: [-2, -1, 0, 0, 0, 1, 3, 5, 6, 6] },
  lofi: { name: "Lo-Fi", gains: [3, 2, 1, 0, -1, -2, -3, -4, -5, -6] },
  warm: { name: "Warm", gains: [3, 2, 1, 0, 0, -1, -2, -2, -1, 0] },
  nightcore: { name: "Nightcore", gains: [-1, 0, 1, 2, 3, 4, 4, 3, 2, 1] },
};

export const PRESET_IDS = Object.keys(PRESETS);

/** Interpolate a 10-band preset onto an arbitrary band layout (log frequency). */
export function gainsForPreset(id, bandCount = 10) {
  if (id && PRESETS[id]) {
    const src = PRESETS[id].gains;
    if (bandCount === 10) return src.slice();
    const targets = bandFrequencies(bandCount);
    return targets.map((f) => {
      if (f <= F10[0]) return src[0];
      if (f >= F10[F10.length - 1]) return src[src.length - 1];
      let i = 0;
      while (i < F10.length - 1 && F10[i + 1] < f) i++;
      const lo = F10[i], hi = F10[i + 1];
      const t = (Math.log(f) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
      return Math.round((src[i] + (src[i + 1] - src[i]) * t) * 10) / 10;
    });
  }
  return new Array(bandCount).fill(0);
}

export const BAND_COUNTS = [5, 10, 15];

/** Reasonable defaults when a preset is picked but the band count differs. */
export function ensureBands(gains, bandCount) {
  const out = new Array(bandCount).fill(0);
  if (Array.isArray(gains)) {
    for (let i = 0; i < bandCount; i++) {
      if (Number.isFinite(gains[i])) out[i] = Math.max(-12, Math.min(12, gains[i]));
    }
  }
  return out;
}
