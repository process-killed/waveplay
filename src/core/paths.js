// WavePlay — resolves project paths from the module URL so the app works at
// any base path (root, /waveplay/, or a sub-folder on any static host).
const ROOT_URL = new URL("../../", import.meta.url);

export const ROOT = ROOT_URL.href;
export const asset = (path) => new URL(`assets/${path}`, ROOT_URL).href;
export const page = (path = "") => new URL(path, ROOT_URL).href;
export const iconUrl = (name) => asset(`icons/${name}`);
export const sampleAudio = () => asset("audio/waveplay-sample.wav");
