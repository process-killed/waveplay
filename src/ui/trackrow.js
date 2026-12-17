// WavePlay — shared track row + context menu.
import { el, escapeHtml } from "../core/dom.js";
import { fmtTime, prettyHost } from "../core/format.js";
import { library } from "../library/library.js";
import { player } from "../player/player.js";
import { icon } from "./icons.js";
import { coverMarkup } from "./cover.js";
import { toast, modal, confirmDialog } from "./feedback.js";

export function artMarkup(track, size = 44) {
  return coverMarkup(track, { size });
}

export function trackRow(track, { index = 0, playlistId = null, showIndex = true, draggable = false } = {}) {
  const playing = player.current && player.current.id === track.id;
  const row = el("div", {
    class: `track-row${playing ? " playing" : ""}`,
    "data-track-id": track.id,
    role: "button",
    tabindex: "0",
    "aria-label": `${track.title}${track.artist ? ` by ${track.artist}` : ""}`,
    draggable: draggable ? "true" : null,
  });

  if (showIndex) {
    row.append(el("div", { class: "track-idx" },
      el("span", { class: "track-idx-num", text: String(index + 1) }),
      el("span", { class: "play-hint", html: icon(playing ? "pause" : "play", "fill ico-sm") }),
    ));
  } else {
    row.append(el("div", { class: "track-idx" }));
  }

  row.append(el("div", { class: "track-art", html: artMarkup(track) }));

  const sub = [track.artist, track.album].filter(Boolean).join(" · ")
    || (track.source === "url" ? prettyHost(track.url) : "Local file");
  const meta = el("div", { class: "track-meta" },
    el("div", { class: "track-title" }, track.title),
    el("div", { class: "track-sub", text: sub }),
  );
  if (track.supported === false) {
    const subRow = meta.querySelector(".track-sub");
    if (subRow) {
      subRow.append(el("span", { class: "badge badge-warn fmt-badge", text: `${track.format || "Unsupported"} — can't play here` }));
    }
  }
  row.append(meta);

  row.append(el("div", { class: "track-dur mono", text: track.duration ? fmtTime(track.duration) : "--:--" }));

  const actions = el("div", { class: "track-actions" });
  actions.append(el("button", {
    class: `icon-btn sm${track.fav ? " fav-on" : ""}`,
    type: "button",
    title: track.fav ? "Remove from favourites" : "Add to favourites",
    "aria-label": "Toggle favourite",
    "data-row-fav": track.id,
    html: icon("heart", track.fav ? "fill" : ""),
  }));
  actions.append(el("button", {
    class: "icon-btn sm",
    type: "button",
    title: "More actions",
    "aria-label": "More actions",
    "data-row-more": track.id,
    "data-playlist": playlistId || "",
    html: icon("more"),
  }));
  row.append(actions);

  row.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-row-fav]") || ev.target.closest("[data-row-more]")) return;
    playFromList(track);
  });
  row.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); playFromList(track); }
  });
  return row;
}

export function playFromList(track) {
  const list = currentList.length ? currentList : [track];
  const idx = Math.max(0, list.findIndex((t) => t.id === track.id));
  player.setQueue(list, idx);
  player.playIndex(idx);
}

/** The list the user is currently looking at, used for queue context. */
export let currentList = [];
export function setCurrentList(list) { currentList = list || []; }

/* ------------------------------- context menu ------------------------------- */

let activeMenu = null;

export function closeContextMenu() {
  if (activeMenu) { activeMenu.remove(); activeMenu = null; }
}

export function openTrackMenu(track, { x, y, playlistId = null } = {}) {
  closeContextMenu();
  const menu = el("div", { class: "context-menu", role: "menu" });
  const add = (label, ico, fn, cls = "") => menu.append(el("button", {
    type: "button", role: "menuitem", class: cls,
    onclick: () => { closeContextMenu(); fn(); },
  }, el("span", { html: icon(ico, "ico-sm") }), label));

  add("Play now", "play", () => playFromList(track));
  add("Play next", "queue", () => { player.enqueue(track, "next"); toast("Playing next", { timeout: 1800 }); });
  add("Add to queue", "plus", () => { player.enqueue(track); toast("Added to queue", { timeout: 1800 }); });
  add("Add to playlist…", "list", () => addToPlaylistDialog(track));
  add(track.fav ? "Remove from favourites" : "Add to favourites", "heart", () => library.toggleFav(track.id));
  if (track.source === "url") {
    add("Copy audio link", "link", async () => {
      const { copyText } = await import("../core/dom.js");
      const ok = await copyText(track.url);
      toast(ok ? "Link copied" : "Could not copy the link", { type: ok ? "ok" : "error" });
    });
  }
  if (playlistId) {
    menu.append(el("hr"));
    add("Remove from this playlist", "minus", () => library.removeFromPlaylist(playlistId, track.id));
  }
  menu.append(el("hr"));
  add("Remove from library", "trash", async () => {
    const ok = await confirmDialog({
      title: "Remove from library?",
      message: `“${track.title}” will be removed from your library and playlists. You can undo this for a few seconds.`,
      confirmLabel: "Remove",
    });
    if (!ok) return;
    const removed = await library.removeTrack(track.id);
    if (removed) {
      toast(`Removed “${track.title}”`, {
        action: { label: "Undo", onClick: () => library.restoreTrack(removed.track, removed.index) },
        timeout: 8000,
      });
    }
  }, "danger");

  document.body.append(menu);
  const rect = menu.getBoundingClientRect();
  const px = Math.min(x, window.innerWidth - rect.width - 10);
  const py = Math.min(y, window.innerHeight - rect.height - 10);
  menu.style.left = `${Math.max(8, px)}px`;
  menu.style.top = `${Math.max(8, py)}px`;
  activeMenu = menu;
  setTimeout(() => {
    document.addEventListener("click", closeContextMenu, { once: true });
    document.addEventListener("scroll", closeContextMenu, { once: true, capture: true });
  }, 0);
}

export function addToPlaylistDialog(track) {
  const body = el("div", { class: "stack" });
  const listNode = el("div", { class: "stack" });
  const render = () => {
    listNode.innerHTML = "";
    if (!library.playlists.length) {
      listNode.append(el("p", { class: "small muted", text: "No playlists yet. Create one below." }));
    }
    for (const pl of library.playlists) {
      listNode.append(el("button", {
        class: "btn btn-block", type: "button", style: { justifyContent: "flex-start" },
        onclick: async () => {
          const n = await library.addToPlaylist(pl.id, [track.id]);
          toast(n ? `Added to ${pl.name}` : "Already in that playlist", { type: n ? "ok" : "info" });
          render();
        },
      }, el("span", { html: icon("list", "ico-sm") }), `${pl.name} (${pl.trackIds.length})`));
    }
  };
  render();
  const input = el("input", { class: "input", placeholder: "New playlist name", type: "text" });
  body.append(listNode, el("div", { class: "divider" }), el("div", { class: "field-row" },
    input,
    el("button", {
      class: "btn btn-primary", type: "button",
      onclick: async () => {
        const name = input.value.trim();
        if (!name) return;
        const pl = await library.createPlaylist(name);
        await library.addToPlaylist(pl.id, [track.id]);
        input.value = "";
        toast(`Created “${pl.name}” and added the track`, { type: "ok" });
        render();
      },
    }, "Create & add"),
  ));
  modal({ title: "Add to playlist", body });
}
