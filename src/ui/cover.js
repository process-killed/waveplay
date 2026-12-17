// WavePlay — deterministic cover art for tracks without embedded artwork.
import { escapeHtml } from "../core/dom.js";
import { library } from "../library/library.js";

const hash = (str = "") => {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
};

export function initials(title = "") {
  const words = String(title).replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "♪";
  return (words[0][0] + (words[1] ? words[1][0] : "")).toUpperCase();
}

/** <img> when the track has artwork, otherwise a stable gradient tile. */
export function coverMarkup(track, { size = 44 } = {}) {
  const url = track ? library.artUrl(track) : null;
  if (url) {
    return `<img src="${url}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async">`;
  }
  const seed = hash(`${track?.title || ""}${track?.artist || ""}`);
  const hue = seed % 360;
  const hue2 = (hue + 48) % 360;
  return `<span class="art-ph" style="--h1:${hue};--h2:${hue2}" aria-hidden="true">${escapeHtml(initials(track?.title || ""))}</span>`;
}
