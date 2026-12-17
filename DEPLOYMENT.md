# Deploying WavePlay

WavePlay is a static site: HTML, CSS, ES modules, icons, a manifest and a service worker. There is nothing to build, no server code and no environment variables. Upload the folder and it runs.

- [0. Before you deploy](#0-before-you-deploy)
- [1. Cloudflare Pages](#1-cloudflare-pages)
- [2. GitHub Pages](#2-github-pages)
- [3. Netlify](#3-netlify)
- [4. Vercel](#4-vercel)
- [5. Any web server (nginx, Apache, S3)](#5-any-web-server)
- [6. Server configuration reference](#6-server-configuration-reference)
- [7. Verifying the deployment](#7-verifying-the-deployment)
- [8. Updating a live deployment](#8-updating-a-live-deployment)
- [9. Troubleshooting](#9-troubleshooting)

---

## 0. Before you deploy

1. **Set your domain** (canonicals, Open Graph, sitemap):

   ```bash
   python3 scripts/set-site-url.py https://audio.example.com
   ```

   This replaces the placeholder `https://waveplay.app` everywhere it appears.

2. **Optional — community gate.** `src/support/gate.js`:

   ```js
   export const GATE_CONFIG = {
     enabled: true,                 // false removes the first-launch gate
     policy: "user-confirmed",      // "user-confirmed" | "off"
     telegramUrl: "https://t.me/Process_killed",
     githubUrl: "https://github.com/process-killed",
     title: "Join the WavePlay Community",
     body: "…",
   };
   ```

   The gate never claims to verify membership — it cannot, without a backend or a Telegram bot.

3. **Optional — version stamp.** `src/core/build.js` holds `version` and `stamp`; both are shown in Settings → About. Bump them, and the `?v=` query strings in the HTML `<link>`/`<script>` tags, when you publish changes so returning visitors get the new files.

4. **Check locally first:**

   ```bash
   python3 -m http.server 8080
   # open http://localhost:8080
   ```

---

## 1. Cloudflare Pages

**Git integration**

| Setting | Value |
| --- | --- |
| Framework preset | *None* |
| Build command | *(leave empty)* |
| Build output directory | `/` (or the folder that contains `index.html`) |
| Root directory | the folder you pushed |

**Direct upload** — Workers & Pages → *Create* → *Pages* → *Upload assets*, then drag the whole folder in.

Cloudflare Pages serves `404.html` automatically, sets sensible cache headers, and supports custom domains with free TLS. No `_headers`/`_redirects` files are needed; if you want extra hardening you can add:

```
# _headers
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/service-worker.js
  Cache-Control: no-cache
```

---

## 2. GitHub Pages

```bash
git init
git add .
git commit -m "WavePlay 1.0.0"
git branch -M main
git remote add origin https://github.com/<user>/<repo>.git
git push -u origin main
```

Then **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/ (root)`**.

Because every path in the project is relative, it works from `https://<user>.github.io/<repo>/` with no changes. Notes:

- `.nojekyll` is included so the `assets/` folder is served untouched.
- GitHub Pages serves `404.html` for unknown paths.
- A project page lives under a sub-path; the service worker scope follows the folder automatically (`scope: ROOT`, computed from the module URL).
- If you use a custom domain, add a `CNAME` file and re-run `scripts/set-site-url.py`.

---

## 3. Netlify

- **Drag & drop:** app.netlify.com → *Add new site* → *Deploy manually* → drop the folder.
- **Git:** build command empty, publish directory `/` (or the folder with `index.html`).

`netlify.toml` (optional):

```toml
[build]
  publish = "."

[[headers]]
  for = "/service-worker.js"
  [headers.values]
    Cache-Control = "no-cache"

[[headers]]
  for = "/assets/*"
  [headers.values]
    Cache-Control = "public, max-age=31536000, immutable"
```

---

## 4. Vercel

Import the repository, framework preset **Other**, build command empty, output directory `.`. `vercel.json` (optional):

```json
{
  "headers": [
    { "source": "/service-worker.js", "headers": [{ "key": "Cache-Control", "value": "no-cache" }] },
    { "source": "/assets/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] }
  ]
}
```

---

## 5. Any web server

### nginx

```nginx
server {
  listen 443 ssl http2;
  server_name audio.example.com;
  root /var/www/waveplay;
  index index.html;

  # clean URLs for the folder-based pages
  location / { try_files $uri $uri/ $uri/index.html =404; }
  error_page 404 /404.html;

  location = /service-worker.js { add_header Cache-Control "no-cache"; }
  location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }

  types {
    application/manifest+json webmanifest;
    application/vnd.apple.mpegurl m3u8;
    audio/wav wav;
  }

  add_header X-Content-Type-Options nosniff;
  add_header Referrer-Policy strict-origin-when-cross-origin;
}
```

### Apache

```apache
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteCond %{REQUEST_FILENAME} -d
  RewriteRule ^(.*)$ $1/index.html [L]
</IfModule>
ErrorDocument 404 /404.html
AddType application/manifest+json .webmanifest
AddType application/vnd.apple.mpegurl .m3u8
<FilesMatch "service-worker\.js$">
  Header set Cache-Control "no-cache"
</FilesMatch>
```

### Amazon S3 + CloudFront

- Upload the folder, enable static website hosting, set `index.html` as the index document and `404.html` as the error document.
- Content types must be correct — S3 sets `webmanifest` to `application/octet-stream` by default; set it to `application/manifest+json` (otherwise the install prompt may not appear).
- Add a CloudFront invalidation for `/service-worker.js` on each release.

---

## 6. Server configuration reference

| File | Correct type | Cache |
| --- | --- | --- |
| `index.html`, `*/index.html` | `text/html` | `no-cache` (or short) |
| `assets/css/*.css` | `text/css` | 1 year, immutable (bump `?v=`) |
| `src/**/*.js` | `text/javascript` | 1 year, immutable (bump `?v=`) |
| `service-worker.js` | `text/javascript` | **`no-cache`** |
| `manifest.webmanifest` | `application/manifest+json` | 1 day |
| `assets/icons/*.png` | `image/png` | 1 year |
| `assets/audio/*.wav` | `audio/wav` | 1 year |
| `sitemap.xml` | `application/xml` | 1 hour |
| `robots.txt` | `text/plain` | 1 hour |

Never cache `service-worker.js`: a stale worker is the most common cause of "my update did not appear".

---

## 7. Verifying the deployment

1. **Home page** loads, the sample track plays, the URL box accepts a direct MP3.
2. **DevTools → Application → Manifest** shows WavePlay with icons and no errors.
3. **Application → Service Workers** shows an activated worker; reload once and confirm it controls the page.
4. **Network** tab, offline mode on: reload — the app shell still opens (no connection needed).
5. **Lighthouse** (mobile) — PWA installable, no console errors.
6. `/play?url=<encoded>` and `/embed?url=<encoded>` open and play.
7. `https://your-domain/sitemap.xml` and `/robots.txt` return the new domain.
8. Test one `.m3u8` link: Safari/iOS plays natively; Chrome fetches `assets/vendor/hls.min.js` on demand.

---

## 8. Updating a live deployment

1. Edit the source files.
2. Bump `src/core/build.js` (`version`, `stamp`) and the `?v=` strings in the HTML files.
3. Change the service worker cache name in `service-worker.js` (`VERSION = "waveplay-v1.0.1"`) — this is what makes old caches drop.
4. Deploy.
5. Returning visitors see a "A new version of WavePlay is ready" toast with an **Update** button; if audio is playing, the app pauses first and tells them.

---

## 9. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Install prompt never appears | Manifest content type wrong, no icon ≥192 px, or site not on HTTPS | Fix MIME type; serve over HTTPS; check DevTools → Manifest |
| App does not open offline | Service worker not registered (file://, or scope/path mismatch) | Serve over HTTP(S) from the folder root; check Application → Service Workers |
| Old version keeps loading | `service-worker.js` cached by the CDN | Add `Cache-Control: no-cache` for that file; bump `VERSION` |
| 404 on `/play/` | Server does not resolve directory indexes | Add the `try_files`/`RewriteRule` rules above |
| Audio plays in a tab but not in the player | The host sends no CORS headers | Expected: playback still works, EQ/visualizer are disabled for that link |
| Fonts/icons look wrong after upload | `assets/` not uploaded, or `_`-prefixed folder skipped by Jekyll | Upload the whole folder; keep `.nojekyll` for GitHub Pages |
| Blank page with a module error | Opened via `file://` and a browser blocks module imports | Use a local server (`python3 -m http.server`) |
