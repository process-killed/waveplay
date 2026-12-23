# WavePlay — Free Online Audio Player

**Your music. Your browser. Your control.**

WavePlay is a complete, production-ready audio player that runs entirely in the browser. No backend, no accounts, no database, no API keys, no uploads. Local files and direct audio URLs are played, organised, equalised, visualised and embedded — all on the user's device.

- **SEO title:** WavePlay – Free Online Audio Player | Play MP3, Music & Audio Links
- **Version:** 1.12.0 (build 2026-12-17)
- **Stack:** HTML5, modern CSS, vanilla ES modules, Web Audio API, IndexedDB, Service Worker, Web App Manifest
- **Deployment:** any static host (Cloudflare Pages, GitHub Pages, Netlify, S3, nginx)

---

## 1. What is included

| Area | What works |
| --- | --- |
| **URL playback** | Direct MP3 / WAV / OGG / Opus / AAC / M4A / FLAC / WebM / MP4 links, HLS (`.m3u8`) via native support or a lazily loaded hls.js. Validation, format detection, content-type probing, CORS detection, honest error messages, retry, recent-link history. |
| **Local library** | Multi-file and folder import, drag & drop, ID3v2/ID3v1, MP4, FLAC and Ogg tag reading, embedded artwork, duration, search, sort, favourites, recently played, IndexedDB persistence, object-URL lifecycle management. |
| **Playlists** | Create, rename, delete, drag-reorder, dedupe, export/import M3U, smart playlists (Favourites, Recently played, All), undo on delete. |
| **Player** | Play/pause, next/prev, **live-drag seeking** (audio follows the thumb), keyboard seeking (±5 s, ±30 s, Home/End), volume, mute, 0.25×–3× speed, loop off/all/one, shuffle, queue editing, A–B repeat, sleep timer, 5 s back / 10 s forward, resume position, fade-in/out crossfade, Media Session (lock screen, headphone keys), live-stream detection. |
| **Equalizer** | 5/10/15-band Web Audio equalizer, 14 presets, preamp, balance, mono, custom preset save/delete, true bypass. |
| **Visualizer** | Eight canvas modes (bars, spectrum, waveform, circular, oscilloscope, particles, minimal, intensity), colour pickers, sensitivity, backgrounds, fullscreen. Stops when hidden or when the device is in Performance mode. |
| **Audio tools** | 16 local utilities: file info, metadata viewer, waveform, live visualizer, volume, trim, split, silence detection, speed, fades, WAV conversion, size estimator, duration calculator, ID3 tag writer, A–B comparison, M3U playlist generator. |
| **Embed system** | `/embed?url=…` player with layout, theme, accent, artwork, info, waveform, autoplay, loop, volume, download, transparency, radius and size options. Generator page with live preview and copyable iframe code. |
| **Shared playback** | `/play?url=…` page: artwork, title, source, big play button, add-to-library, copy link, embed link. No account required. |
| **PWA** | Manifest, service worker with precache + offline fallbacks, install prompt, per-platform install instructions, update flow with SKIP_WAITING, storage reporting, cache clearing, offline banner. |
| **SEO** | 14 indexable pages with unique titles/descriptions, canonicals, Open Graph and Twitter cards, JSON-LD on the home page, sitemap, robots.txt, semantic headings, descriptive internal links. `/play` and `/embed` are `noindex`. |
| **Accessibility** | Skip link, semantic landmarks, one H1 per page, visible focus, keyboard shortcuts, ARIA states on switches/sliders, reduced-motion support, adjustable text size. |
| **Performance** | Automatic Performance / Balanced / Enhanced profiles from device memory, CPU count and network hints; lazy module loading; rAF only while visuals are visible; bounded waveform resolution; no background timers; low-power visualizer mode. |

---

## 2. Project structure

```
waveplay/
├── index.html                  App shell (home, library, playlists, visualizer, equalizer, settings)
├── play/index.html             Shared playback route  /play?url=…
├── embed/index.html            Embeddable player       /embed?url=…
├── embed-generator/index.html  Embed builder with live preview
├── tools/index.html            Audio tools studio
├── help/ support/ privacy/ terms/ install/
├── mp3-player/ audio-url-player/ online-audio-player/ audio-embed-generator/   SEO landing pages
├── 404.html
├── manifest.webmanifest
├── service-worker.js           App-shell caching, offline fallbacks
├── robots.txt · sitemap.xml
├── assets/
│   ├── css/base.css            Tokens, reset, typography, controls
│   ├── css/app.css             App shell, player bar, responsive layout
│   ├── css/pages.css           Standalone pages, docs, tools, embed
│   ├── icons/                  App icons 16–512, maskable, apple-touch, OG cover
│   ├── audio/waveplay-sample.wav   Bundled 16 s sample (plays offline)
│   └── vendor/hls.min.js       hls.js (Apache-2.0), loaded only for .m3u8 streams
├── src/
│   ├── app.js                  App bootstrap
│   ├── core/                   dom, format, settings, paths, build
│   ├── audio/                  engine, eq presets, visualizer, metadata parsers
│   ├── library/                IndexedDB wrapper, library + playlists + history
│   ├── player/                 Playback orchestration (queue, repeat, A–B, sleep)
│   ├── ui/                     icons, feedback, playerbar, views, panels, router, overlays
│   ├── url/                    URL probing and the shared "open this URL" flow
│   ├── pwa/                    Service worker registration, install, updates
│   ├── support/                First-launch community gate
│   ├── tools/                  WAV encoding, DSP helpers, ID3 writer
│   └── pages/                  Entry points for play, embed, generator, tools, support, static
└── scripts/set-site-url.py     Point the canonical/OG/sitemap URLs at your domain
```

No build step is required. Everything is native ES modules, so the folder can be uploaded as-is.

---

## 3. Run it locally

Service workers need `http(s)://`, so open the folder through a tiny static server:

```bash
cd waveplay
python3 -m http.server 8080
# → http://localhost:8080
```

Any static server works (`npx serve`, `php -S`, nginx, Live Server). Opening `index.html` with `file://` also works for playback, but the service worker and install prompt stay disabled — that is a browser rule, not a bug.

### Testing playback quickly

1. Press **Play sample** — the bundled WAV plays offline.
2. Drag an MP3 onto the page, or use **Add files**.
3. Paste a direct audio URL into the home box and press **Play**.
4. Open `/play?url=<encoded audio url>` and `/embed?url=<encoded audio url>`.

---

## 4. Deploying

Full instructions: **[DEPLOYMENT.md](DEPLOYMENT.md)**. The short version:

**Cloudflare Pages** — connect the repo, framework preset *None*, build command empty, output directory `/` (or drag-and-drop the folder in the dashboard).

**GitHub Pages** — push the folder, then Settings → Pages → *Deploy from a branch* → `main` / `/ (root)`. All paths are relative, so it works from `user.github.io/waveplay/` without changes.

**Netlify / Vercel / S3 / nginx** — upload the folder; set `404.html` as the not-found page; serve `.webmanifest` as `application/manifest+json` and `.m3u8` as `application/vnd.apple.mpegurl`.

### Before going live

1. Run `python3 scripts/set-site-url.py https://your-domain.com` so canonicals, OG URLs, `robots.txt` and `sitemap.xml` point at your domain instead of the placeholder `https://waveplay.app`.
2. Optional: change the community-gate policy in `src/support/gate.js` (`GATE_CONFIG.enabled`, `policy`, `telegramUrl`).
3. Optional: adjust `src/core/build.js` (`version`, `stamp`) and the `?v=` query strings in the HTML files to bust caches.

---

## 5. Architecture notes

**Two audio elements.** Playback never depends on the Web Audio graph. A CORS-enabled element (`crossOrigin="anonymous"`) feeds the EQ/analyser graph; a plain element handles hosts that send no CORS headers. That is why playback still works when the equalizer and visualizer cannot: the engine switches elements rather than failing.

**Equalizer.** `source → preamp → biquad chain → stereo panner → mono downmix → [spatial] → analyser → destination`. Bypass rebuilds the chain without the filters, so "off" is a true bypass rather than a flat EQ.

**Spatial audio (3D / 8D).** A `PannerNode` in HRTF mode orbits the mono-downmixed signal around the listener, with a `ConvolverNode` fed by a synthetic impulse response for the room. Position updates run on a 60 ms timer that stops when playback pauses or the tab is hidden. `Preview effect` plays a six-second sweep through the live chain so the effect can be heard even with no track loaded.

**Metadata.** Hand-written parsers for ID3v2.2/2.3/2.4 (text frames + APIC artwork), ID3v1, MP4/M4A `ilst` atoms (including `covr`), FLAC Vorbis comments + PICTURE blocks, Ogg Opus/Vorbis comments and the WAV `fmt ` chunk. Artwork is kept as a `Blob` and turned into an object URL on demand — never a base64 string in the DOM.

**Storage.** IndexedDB stores tracks (metadata, optional file blob, artwork), playlists, history, resume positions and recent URLs. If IndexedDB is blocked (private mode), the app falls back to an in-memory store and says so in Settings. A quota failure keeps metadata and drops the audio rather than losing the track.

**Memory discipline.** At most three track object URLs and eighty artwork URLs are alive; the rest are revoked. Visualizations stop on `visibilitychange`, on `IntersectionObserver` exit and on pause. Waveform buckets scale with the performance profile (160 / 400 / 900).

**Service worker.** Pre-caches the app shell, never caches cross-origin audio, never intercepts `Range` requests (seeking must reach the network). Navigations are network-first with cache fallback; assets are cache-first. Updates wait for the user (`SKIP_WAITING` message) and warn before reloading during playback.

---

## 6. Honest limitations

These are browser rules, not missing features:

- **A web page is not an audio file.** WavePlay detects HTML responses and explains the difference instead of pretending.
- **CORS.** Metadata, waveform and the equalizer need `Access-Control-Allow-Origin` from the audio host. Playback still works without it.
- **Codecs.** WMA, DRM-protected files and some exotic containers cannot be decoded by browsers. Support is reported per-browser, never advertised blindly.
- **Autoplay.** Browsers block sound without a user gesture; the play button is always available.
- **Encoding.** Browsers can reliably encode only WAV, so the tools export 16-bit PCM WAV. MP3/OGG encoding is deliberately not faked.
- **Offline.** Only the app shell and locally stored files work offline. Remote links need a connection.
- **Telegram gate.** Without a backend, membership cannot be verified. The gate is an honest, configurable, user-confirmed step and says so on screen.
- **EQ and 3D audio need CORS.** The Web Audio graph cannot read a cross-origin stream the server refuses to share. WavePlay tries the CORS element first and falls back to direct playback, then tells you plainly when processing is bypassed — and offers a test sweep so the filters can still be heard.

---

## 7. Privacy

No accounts, no analytics, no tracking, no uploads, no third-party runtime services. Audio files are read with the File API and stored in the browser's own IndexedDB when the user allows it. Everything can be deleted from **Settings → Library & data**. See `privacy/index.html`.

---

## 8. Browser support

| Browser | Playback | EQ / visualizer | PWA install | Notes |
| --- | --- | --- | --- | --- |
| Chrome / Edge desktop | ✅ | ✅ | ✅ | Full feature set |
| Firefox desktop | ✅ | ✅ | ➖ | No install prompt; offline still works after first visit |
| Safari 16+ macOS | ✅ | ✅ | ✅ | HLS native |
| Chrome Android | ✅ | ✅ | ✅ | Primary mobile target |
| Firefox Android | ✅ | ✅ | ➖ | Install via browser menu |
| Safari iOS 16+ | ✅ | ✅ (after gesture) | ✅ (Share → Add to Home Screen) | No folder import, no install prompt |
| Samsung Internet | ✅ | ✅ | ✅ | — |

Tested in this repository's 1.2.0 build with headless Chromium: equalizer band application (`[7,6,4,2,0,-1,-1,0,0,1]` reaching the live graph), 3D orbit (panner X moving 1.02 → 2.18 while playing), drag-seek to 75% landing at 12.6 s of a 16 s file, click-seek to 25%, the mobile queue sheet, and all seven views. Original coverage: sample playback, URL playback, seek, equalizer graph creation, queue, playlists, settings, `/play`, `/embed`, embed generator, tools (16 panels) and a 360×800 mobile layout with no horizontal overflow.

---

## 9. Credits

- **hls.js** (Apache-2.0) — vendored in `assets/vendor/hls.min.js`, loaded only when an `.m3u8` stream is played in a browser without native HLS.
- Icons are drawn as inline SVG in `src/ui/icons.js`; the logo, app icons and OG image are generated PNGs in `assets/`.
- Sample audio is a synthesised 16-second pad generated for this project.

---

## 10. Licence

Source published by [process-killed](https://github.com/process-killed). Keep the attribution if you redistribute. hls.js remains under its own Apache-2.0 licence.
