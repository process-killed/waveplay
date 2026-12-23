// WavePlay — PWA: service worker registration, update flow, install prompt,
// offline status and cache management.
import { el } from "../core/dom.js";
import { ROOT } from "../core/paths.js";
import { toast } from "../ui/feedback.js";
import { engine } from "../player/player.js";

export const pwaEvents = new EventTarget();
const emit = (type, detail) => pwaEvents.dispatchEvent(new CustomEvent(type, { detail }));

export const pwa = {
  registration: null,
  deferredPrompt: null,
  updateReady: false,
  installed: false,
  online: navigator.onLine,
};

export function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches
    || window.matchMedia("(display-mode: fullscreen)").matches
    || window.navigator.standalone === true;
}

export function canInstall() { return !!pwa.deferredPrompt && !isStandalone(); }

export async function promptInstall() {
  if (!pwa.deferredPrompt) return { outcome: "unavailable" };
  const ev = pwa.deferredPrompt;
  pwa.deferredPrompt = null;
  ev.prompt();
  const choice = await ev.userChoice;
  emit("install-choice", choice);
  if (choice.outcome === "accepted") toast("WavePlay is being installed", { type: "ok" });
  return choice;
}

export async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return null;
  if (!/^https?:$/.test(location.protocol)) return null; // file:// cannot host a SW
  try {
    const reg = await navigator.serviceWorker.register(new URL("service-worker.js", ROOT).href, { scope: ROOT });
    pwa.registration = reg;
    reg.addEventListener("updatefound", () => {
      const sw = reg.installing;
      if (!sw) return;
      sw.addEventListener("statechange", () => {
        if (sw.state === "installed" && navigator.serviceWorker.controller) {
          pwa.updateReady = true;
          emit("update-available");
          toast("A new version of WavePlay is ready", {
            action: { label: "Update", onClick: () => applyUpdate() },
            timeout: 12000,
          });
        }
      });
    });
    setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
    return reg;
  } catch (err) {
    console.warn("[WavePlay] service worker registration failed:", err && err.message);
    return null;
  }
}

export async function applyUpdate() {
  if (!pwa.registration) { location.reload(); return; }
  const playing = !engine.paused;
  if (playing) {
    engine.pause();
    toast("Paused playback for the update — press play again after reloading", { timeout: 6000 });
  }
  const waiting = pwa.registration.waiting;
  if (waiting) {
    waiting.postMessage({ type: "SKIP_WAITING" });
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
  } else {
    location.reload();
  }
}

export async function checkForUpdate() {
  if (!pwa.registration) return false;
  try {
    await pwa.registration.update();
    return true;
  } catch { return false; }
}

export async function clearCaches() {
  if (!("caches" in window)) return false;
  const names = await caches.keys();
  await Promise.all(names.map((n) => caches.delete(n)));
  return true;
}

function paintOnlineState() {
  const dot = document.querySelector("[data-online-dot]");
  if (dot) dot.classList.toggle("off", !navigator.onLine);
  const banner = document.getElementById("offlineBanner");
  if (banner) banner.hidden = navigator.onLine;
  const label = document.querySelector("[data-online-label]");
  if (label) label.textContent = navigator.onLine ? "Online" : "Offline";
}

export function initPwa() {
  pwa.installed = isStandalone();
  paintOnlineState();
  window.addEventListener("online", () => { pwa.online = true; paintOnlineState(); emit("online"); toast("Back online", { type: "ok", timeout: 2200 }); });
  window.addEventListener("offline", () => { pwa.online = false; paintOnlineState(); emit("offline"); toast("You are offline — saved playlists still work, remote links do not", { timeout: 5000 }); });

  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
    pwa.deferredPrompt = ev;
    emit("installable");
  });
  window.addEventListener("appinstalled", () => {
    pwa.installed = true;
    pwa.deferredPrompt = null;
    emit("installed");
    toast("WavePlay installed — open it from your home screen", { type: "ok" });
  });

  document.addEventListener("click", (ev) => {
    const b = ev.target instanceof Element ? ev.target.closest("[data-install]") : null;
    if (!b) return;
    ev.preventDefault();
    import("./install-options.js").then((m) => m.openInstallOptions());
  });

  registerServiceWorker();
  return pwa;
}

/** Honest, browser-specific installation instructions. */
export function installInstructions() {
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isFirefox = /Firefox|FxiOS/i.test(ua);
  if (isIOS) {
    return {
      title: "Install on iPhone / iPad",
      steps: [
        "Open WavePlay in Safari (installation is not available in Chrome on iOS).",
        "Tap the Share button in the toolbar.",
        "Scroll down and choose “Add to Home Screen”.",
        "Tap “Add” — WavePlay opens in its own window, offline-ready.",
      ],
    };
  }
  if (isAndroid) {
    return {
      title: "Install on Android",
      steps: [
        isFirefox
          ? "Open the browser menu (⋮) and choose “Install” or “Add to Home screen”."
          : "Tap the browser menu (⋮) and choose “Install app” or “Add to Home screen”.",
        "Confirm the install prompt.",
        "WavePlay appears in your app drawer and works offline.",
      ],
    };
  }
  return {
    title: "Install on desktop",
    steps: [
      "Look for the install icon in the address bar (Chrome, Edge, Brave).",
      "Or open the browser menu and choose “Install WavePlay”.",
      "Firefox desktop has no install prompt — bookmark the page instead; offline mode still works after the first visit.",
    ],
  };
}

export function showInstallHelp() {
  import("../ui/feedback.js").then(({ modal }) => {
    const info = installInstructions();
    const body = el("div", { class: "stack" },
      el("p", { class: "small muted", text: "WavePlay is a Progressive Web App. Once installed it opens like a normal app and keeps working offline." }),
      el("h3", { text: info.title, style: { marginBottom: "6px" } }),
      el("ol", { class: "small", style: { paddingLeft: "1.1rem", color: "var(--muted)" } }, ...info.steps.map((s) => el("li", { text: s, style: { marginBottom: "6px" } }))),
      el("p", { class: "hint", text: "If no install option appears, the browser may not support installation on this device — the site still works in a tab." }),
    );
    modal({ title: "How to install WavePlay", body, actions: [{ label: "Got it", kind: "primary" }] });
  });
}
