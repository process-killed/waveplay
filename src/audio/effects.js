// WavePlay — Sound Lab presets: one tap sets EQ + spatial + reverb + lo-fi + speed.
import { gainsForPreset } from "./eq.js";

const g = (id) => gainsForPreset(id, 10);

export const SOUND_PRESETS = [
  {
    id: "original", name: "Original", icon: "music",
    desc: "Everything bypassed — the file exactly as it is.",
    apply: { eqEnabled: false, eqPreset: "flat", spatialEnabled: false, reverbPreset: "off", reverbWet: 0, lofiEnabled: false, rate: 1 },
  },
  {
    id: "lofi", name: "Lo-Fi", icon: "wave",
    desc: "Crushed bits, rolled-off highs and light room ambience.",
    apply: {
      eqEnabled: true, eqPreset: "lofi", eqBands: g("lofi"), preamp: 2,
      lofiEnabled: true, lofiCrush: 0.62, lofiTone: 3600, lofiCrackle: 0.18,
      reverbPreset: "room", reverbWet: 0.16, spatialEnabled: false, rate: 1,
    },
  },
  {
    id: "slowed", name: "Slowed + Reverb", icon: "timer",
    desc: "0.85× speed with a long, spacious hall tail.",
    apply: {
      eqEnabled: true, eqPreset: "warm", eqBands: g("warm"), preamp: 1,
      lofiEnabled: false, reverbPreset: "hall", reverbWet: 0.46, spatialEnabled: false, rate: 0.85,
    },
  },
  {
    id: "slowed8d", name: "Slowed 8D", icon: "headphones",
    desc: "Slowed with the source circling your head.",
    apply: {
      eqEnabled: true, eqPreset: "warm", eqBands: g("warm"),
      lofiEnabled: false, reverbPreset: "hall", reverbWet: 0.34,
      spatialEnabled: true, spatialPreset: "8d", spatialSpeed: 0.07, spatialRadius: 2.6, spatialHeight: 0.2, rate: 0.88,
    },
  },
  {
    id: "nightcore", name: "Nightcore", icon: "speed",
    desc: "Faster and brighter — 1.25× with a little sparkle.",
    apply: {
      eqEnabled: true, eqPreset: "nightcore", eqBands: g("nightcore"),
      lofiEnabled: false, reverbPreset: "plate", reverbWet: 0.12, spatialEnabled: false, rate: 1.25,
    },
  },
  {
    id: "8d", name: "8D Audio", icon: "activity",
    desc: "The classic orbiting mix with room reverb.",
    apply: {
      eqEnabled: false, eqPreset: "flat", lofiEnabled: false,
      reverbPreset: "room", reverbWet: 0.2,
      spatialEnabled: true, spatialPreset: "8d", spatialSpeed: 0.1, spatialRadius: 2.6, spatialHeight: 0, rate: 1,
    },
  },
  {
    id: "3d", name: "3D Wide", icon: "grid",
    desc: "A fixed, wide stage with the source beside you.",
    apply: {
      eqEnabled: false, eqPreset: "flat", lofiEnabled: false,
      reverbPreset: "room", reverbWet: 0.12,
      spatialEnabled: true, spatialPreset: "3d-wide", spatialSpeed: 0, spatialRadius: 4, spatialHeight: 0, rate: 1,
    },
  },
  {
    id: "bass", name: "Bass Boost", icon: "volume",
    desc: "Low end pushed forward without clipping.",
    apply: {
      eqEnabled: true, eqPreset: "bass", eqBands: g("bass"), preamp: -2,
      lofiEnabled: false, reverbPreset: "off", reverbWet: 0, spatialEnabled: false, rate: 1,
    },
  },
  {
    id: "vocal", name: "Vocal Clarity", icon: "mic",
    desc: "Presence lift for podcasts and vocals.",
    apply: {
      eqEnabled: true, eqPreset: "vocal", eqBands: g("vocal"), preamp: 1,
      lofiEnabled: false, reverbPreset: "off", reverbWet: 0, spatialEnabled: false, rate: 1,
    },
  },
  {
    id: "vinyl", name: "Vinyl", icon: "clock",
    desc: "Warm low-pass with surface crackle.",
    apply: {
      eqEnabled: true, eqPreset: "warm", eqBands: g("warm"),
      lofiEnabled: true, lofiCrush: 0.85, lofiTone: 5200, lofiCrackle: 0.4,
      reverbPreset: "room", reverbWet: 0.1, spatialEnabled: false, rate: 1,
    },
  },
  {
    id: "concert", name: "Concert Hall", icon: "star",
    desc: "Distant source inside a cathedral reverb.",
    apply: {
      eqEnabled: true, eqPreset: "classical", eqBands: g("classical"),
      lofiEnabled: false, reverbPreset: "cathedral", reverbWet: 0.5,
      spatialEnabled: true, spatialPreset: "hall", spatialSpeed: 0.03, spatialRadius: 3.2, spatialHeight: 1.2, rate: 1,
    },
  },
];

export const presetById = (id) => SOUND_PRESETS.find((p) => p.id === id) || SOUND_PRESETS[0];

/** Settings patch for a preset id. */
export function presetPatch(id) {
  const p = presetById(id);
  return { ...p.apply, soundPreset: p.id };
}

/** Which preset best matches the current settings (for the "active" badge). */
export function matchPreset(s = {}) {
  const near = (a, b, tol = 0.02) => Math.abs((a ?? 0) - (b ?? 0)) <= tol;
  for (const p of SOUND_PRESETS) {
    const a = p.apply;
    if (!!a.spatialEnabled !== !!s.spatialEnabled) continue;
    if (!!a.lofiEnabled !== !!s.lofiEnabled) continue;
    if ((a.reverbPreset || "off") !== (s.reverbPreset || "off")) continue;
    if (!near(a.rate ?? 1, s.rate ?? 1, 0.01)) continue;
    if (!!a.eqEnabled !== !!s.eqEnabled) continue;
    if (a.eqEnabled && a.eqPreset !== s.eqPreset) continue;
    if (a.spatialEnabled && a.spatialPreset !== s.spatialPreset) continue;
    return p.id;
  }
  return "custom";
}
