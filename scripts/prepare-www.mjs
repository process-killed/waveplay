// Copy the static site into www/ for Capacitor. Only what the app needs ships.
import { cp, rm, mkdir, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "www");

const FILES = [
  "index.html", "404.html", "manifest.webmanifest", "service-worker.js",
  "version.json", "robots.txt", "sitemap.xml", "capacitor.config.json",
];
const DIRS = [
  "assets", "src",
  "play", "embed", "embed-generator", "tools", "help", "support",
  "privacy", "terms", "install", "docs", "get-app",
  "mp3-player", "audio-url-player", "online-audio-player", "audio-embed-generator",
];

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

let files = 0;
for (const f of FILES) {
  const src = path.join(ROOT, f);
  if (existsSync(src)) { await cp(src, path.join(OUT, f)); files++; }
}
for (const d of DIRS) {
  const src = path.join(ROOT, d);
  if (!existsSync(src)) continue;
  await cp(src, path.join(OUT, d), {
    recursive: true,
    filter: (s) => !s.endsWith(".DS_Store"),
  });
  files++;
}

// the in-app service worker is pointless inside a bundled WebView and can
// serve a stale shell after an app update — drop it from the APK build.
const sw = path.join(OUT, "service-worker.js");
if (existsSync(sw)) await rm(sw, { force: true });

console.log(`www/ ready — ${files} entries`);
