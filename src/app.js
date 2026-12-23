// WavePlay — application bootstrap for the main app shell.
import { $, $$, el } from "./core/dom.js";
import { initSettings, settings, setSetting } from "./core/settings.js";
import { injectSprite, hydrateIcons, icon } from "./ui/icons.js";
import { library, libraryEvents } from "./library/library.js";
import { player, engine } from "./player/player.js";
import { initPlayerUI, syncPlayerUI } from "./ui/playerbar.js";
import { initHome, initLibrary, initPlaylists } from "./ui/views.js";
import { initEqualizer } from "./ui/panel-eq.js";
import { initVisualizer } from "./ui/panel-viz.js";
import { initSoundLab } from "./ui/panel-sound.js";
import { initSettings as initSettingsView } from "./ui/settings-view.js";
import { initOverlays } from "./ui/overlays.js";
import { initRouter } from "./ui/router.js";
import { initPwa, canInstall, pwaEvents } from "./pwa/pwa.js";
import { openInstallOptions } from "./pwa/install-options.js";
import { initUpdateWatch } from "./pwa/update.js";
import { initGate } from "./support/gate.js";
import { toast, confirmDialog, promptDialog } from "./ui/feedback.js";
import { playFromList } from "./ui/trackrow.js";

/* ------------------------------- queue panel ------------------------------- */

function renderQueue() {
  const list = $("#queueList");
  if (!list) return;
  list.innerHTML = "";
  if (!player.queue.length) {
    list.append(el("div", { class: "empty", style: { padding: "24px 12px" } },
      el("span", { html: icon("queue", "ico-lg") }),
      el("h3", { text: "Queue is empty" }),
      el("p", { class: "small", text: "Play a track or add one from your library." }),
    ));
    return;
  }
  player.queue.forEach((t, i) => {
    const row = el("div", { class: `q-row${i === player.index ? " playing" : ""}`, "data-q-index": String(i) },
      el("span", { class: "q-num", text: String(i + 1) }),
      el("div", { style: { minWidth: "0", flex: "1 1 auto" } },
        el("div", { class: "q-title", text: t.title }),
        el("div", { class: "q-sub", text: t.artist || (t.source === "url" ? "Audio link" : "Local file") }),
      ),
      el("button", { class: "icon-btn sm", type: "button", title: "Remove from queue", "data-q-remove": String(i), html: icon("x", "ico-sm") }),
    );
    row.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-q-remove]")) return;
      player.playIndex(i);
    });
    list.append(row);
  });
}

function initQueue() {
  player.addEventListener("queue-changed", renderQueue);
  player.addEventListener("playing-track", renderQueue);
  libraryEvents.addEventListener("playlists-changed", renderQueue);

  const clear = $("#queueClear");
  if (clear) clear.addEventListener("click", async () => {
    if (!player.queue.length) return;
    if (settings.confirmDestructive) {
      const ok = await confirmDialog({ title: "Clear the queue?", message: "The current track keeps playing. Nothing is removed from your library.", confirmLabel: "Clear queue" });
      if (!ok) return;
    }
    player.clearQueue(true);
    toast("Queue cleared", { type: "ok" });
  });

  const save = $("#queueSave");
  if (save) save.addEventListener("click", async () => {
    if (!player.queue.length) { toast("The queue is empty", { type: "info" }); return; }
    const name = await promptDialog({ title: "Save queue as playlist", label: "Playlist name", value: "Queue " + new Date().toLocaleDateString() });
    if (!name) return;
    const pl = await library.createPlaylist(name);
    await library.addToPlaylist(pl.id, player.queue.map((t) => t.id));
    toast(`Saved ${player.queue.length} tracks to “${pl.name}”`, { type: "ok" });
  });
}

/* ------------------------------- install banner ------------------------------- */

function initInstallBanner() {
  const banner = $("#installBanner");
  if (!banner) return;
  const dismissed = settings.installDismissedAt && Date.now() - settings.installDismissedAt < 7 * 24 * 3600 * 1000;
  const show = () => {
    if (dismissed || !canInstall()) { banner.hidden = true; return; }
    banner.hidden = false;
  };
  show();
  pwaEvents.addEventListener("installable", show);
  pwaEvents.addEventListener("installed", () => { banner.hidden = true; });
  const close = banner.querySelector("[data-dismiss-install]");
  if (close) close.addEventListener("click", () => {
    setSetting("installDismissedAt", Date.now());
    banner.hidden = true;
  });
  const how = banner.querySelector("[data-install-help]");
  if (how) how.addEventListener("click", openInstallOptions);
}

/* ------------------------------- boot ------------------------------- */

function fatal(err) {
  console.error("[WavePlay] startup error", err && err.stack ? err.stack : err);
  const host = document.getElementById("bootError");
  if (!host) return;
  host.hidden = false;
  host.innerHTML = `<div class="notice error"><span class="ico-wrap"></span><div><strong>WavePlay could not start</strong><span>${String(err && err.message ? err.message : err)}</span><span class="small muted">Try a hard reload (Ctrl/Cmd + Shift + R). If it keeps happening, <a href="support/">report it</a>.</span></div></div>`;
}

async function boot() {
  injectSprite();
  hydrateIcons();
  initSettings();
  initPwa();
  initUpdateWatch();

  await library.init();
  initPlayerUI();
  initHome();
  initLibrary();
  initPlaylists();
  initEqualizer();
  initVisualizer();
  initSoundLab();
  initSettingsView();
  initQueue();
  initOverlays();
  initRouter();
  initInstallBanner();

  renderQueue();
  syncPlayerUI();

  // Restore the last track (paused, at its saved position) so resume works.
  const last = library.recentlyPlayed(1)[0];
  if (last) {
    player.setQueue([last], 0);
    player.playIndex(0, { autoplay: false }).catch(() => {});
  }

  // Debug/test hook (read-only use by the project's own checks).
  window.WavePlay = { player, engine, library, settings, BUILD: (await import("./core/build.js")).BUILD };

  document.documentElement.dataset.booted = "1";
  document.body.classList.add("app-ready");

  // Defer the community gate a frame so the app is painted behind it.
  requestAnimationFrame(() => initGate());

  window.addEventListener("beforeunload", () => {
    library.releaseObjectUrls();
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => boot().catch(fatal));
} else {
  boot().catch(fatal);
}
