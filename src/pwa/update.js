// WavePlay — "a new version is available" banner with a real hard refresh.
// Checks a tiny version.json (no cache) so it also works without a service worker.
import { BUILD } from "../core/build.js";
import { el } from "../core/dom.js";

let banner = null;
let dismissed = false;
let checking = false;

const VERSION_URL = () => new URL("version.json", new URL("../../", import.meta.url)).href;

/** Clear caches, drop the service worker and reload with a cache-busting URL. */
export async function hardRefresh() {
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch { /* ignore */ }
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch { /* ignore */ }
  const url = new URL(location.href);
  url.searchParams.set("updated", Date.now().toString(36));
  location.replace(url.href);
}

function buildBanner(latest) {
  const bar = el("div", { class: "update-bar", role: "status", id: "updateBar" });
  bar.append(
    el("span", { class: "update-dot", "aria-hidden": "true" }),
    el("div", { class: "update-text" },
      el("strong", { text: "A new version of WavePlay is available" }),
      el("span", { text: latest ? `Version ${latest} is ready — reload to update.` : "Reload to get the latest version." }),
    ),
    el("button", { class: "btn btn-sm btn-primary", type: "button", id: "updateNow" }, "Update now"),
    el("button", { class: "icon-btn sm", type: "button", "aria-label": "Dismiss", id: "updateDismiss" }, "\u00d7"),
  );
  bar.querySelector("#updateNow").addEventListener("click", () => {
    bar.classList.add("busy");
    const btn = bar.querySelector("#updateNow");
    btn.textContent = "Updating…";
    hardRefresh();
  });
  bar.querySelector("#updateDismiss").addEventListener("click", () => {
    dismissed = true;
    bar.remove();
    banner = null;
  });
  return bar;
}

export function showUpdateBanner(latest = "") {
  if (dismissed) return;
  if (banner && document.body.contains(banner)) return;
  banner = buildBanner(latest);
  document.body.append(banner);
  document.documentElement.dataset.updateAvailable = "1";
}

export async function checkForUpdate() {
  if (checking || !navigator.onLine) return false;
  checking = true;
  try {
    const res = await fetch(`${VERSION_URL()}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json();
    if (data && data.version && data.version !== BUILD.version) {
      showUpdateBanner(data.version);
      return true;
    }
  } catch { /* offline or blocked — stay quiet */ }
  finally { checking = false; }
  return false;
}

export function initUpdateWatch() {
  if (typeof document === "undefined") return;
  // let a service-worker update also raise the banner
  document.addEventListener("waveplay:update-ready", () => showUpdateBanner(""));

  setTimeout(checkForUpdate, 4000);
  setInterval(checkForUpdate, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkForUpdate();
  });
  window.addEventListener("focus", () => checkForUpdate());
  window.addEventListener("online", () => checkForUpdate());
}
