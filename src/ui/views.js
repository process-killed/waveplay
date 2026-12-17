// WavePlay — home, library and playlist views.
import { $, $$, el, on, downloadBlob } from "../core/dom.js";
import { fmtTime, fmtBytes, relTime, prettyHost } from "../core/format.js";
import { library, libraryEvents } from "../library/library.js";
import { player } from "../player/player.js";
import { openAudioUrl } from "../url/openurl.js";
import { sampleAudio } from "../core/paths.js";
import { browserReport } from "../audio/support.js";
import { icon } from "./icons.js";
import { toast, confirmDialog, promptDialog, modal, errorPanel } from "./feedback.js";
import { trackRow, setCurrentList, openTrackMenu, playFromList } from "./trackrow.js";

let libTab = "all";
let libQuery = "";

/* ------------------------------- import ------------------------------- */

export async function importFiles(files, { playlistId = null } = {}) {
  if (!files || !files.length) return;
  const filesArr = Array.from(files);
  const t = toast(`Importing 0/${filesArr.length}…`, { timeout: 0 });
  const res = await library.addFiles(filesArr, {
    playlistId,
    onProgress: (done, total, name) => {
      t.node.querySelector(".grow").textContent = `Importing ${done}/${total} — ${name}`;
    },
  });
  t.close();

  const unsupported = res.added.filter((x) => x.supported === false);
  if (res.added.length) {
    toast(`Added ${res.added.length} track${res.added.length === 1 ? "" : "s"} to your library`, { type: "ok" });
  }
  if (unsupported.length) {
    const labels = [...new Set(unsupported.map((x) => x.format || "this format"))].join(", ");
    toast(`${unsupported.length} track(s) may not play here — this browser cannot decode ${labels}`, {
      type: "info", timeout: 9000,
      action: { label: "Details", onClick: () => showFormatHelp(labels) },
    });
  }
  if (res.rejected && res.rejected.length) {
    const names = res.rejected.slice(0, 3).map((r) => `${r.name} (${r.reason})`).join(", ");
    toast(`Skipped ${res.rejected.length} file(s): ${names}${res.rejected.length > 3 ? "…" : ""}`, { type: "error", timeout: 9000 });
  }
}

export function showFormatHelp(label = "") {
  const rows = browserReport();
  modal({
    title: "Format support in this browser",
    wide: true,
    body: el("div", { class: "stack" },
      el("p", { class: "small muted", text: label
        ? `This browser reported that it cannot decode ${label}. Browsers decode a fixed list of codecs — that list is below.`
        : "Browsers decode a fixed list of codecs. WavePlay reports exactly what this one can play." }),
      el("div", { class: "fmt-grid" },
        ...rows.map((r) => el("div", { class: `fmt-row ${r.supported ? "ok" : "no"}` },
          el("span", { class: "fmt-dot" }),
          el("span", { class: "fmt-label", text: r.label }),
          el("span", { class: "fmt-state", text: r.supported ? (r.level === "probably" ? "Supported" : "Maybe") : "Not supported" }),
        )),
      ),
      el("p", { class: "hint", text: "Tip: MP3 and WAV play everywhere. For a format this browser refuses, convert it in Audio tools → Format conversion (works when the browser can decode it) or open the file in Chrome, Edge or Safari." }),
    ),
    actions: [{ label: "Close", kind: "primary" }],
  });
}

export async function importM3uFile(file) {
  try {
    const text = await file.text();
    const entries = library.parseM3U(text);
    if (!entries.length) {
      toast("No remote URLs found in that playlist file", { type: "error" });
      return;
    }
    let added = 0;
    for (const e of entries.slice(0, 100)) {
      const label = e.label || e.url.split("/").pop();
      await library.addUrlTrack({ url: e.url, title: label, duration: e.duration });
      added++;
    }
    toast(`Imported ${added} link${added === 1 ? "" : "s"} from the playlist file`, { type: "ok" });
  } catch (err) {
    toast(`Could not read that playlist file: ${err.message}`, { type: "error" });
  }
}

/* ------------------------------- home ------------------------------- */

export function renderHome() {
  const recent = library.recentlyPlayed(6);
  const node = $("#homeRecent");
  if (node) {
    node.innerHTML = "";
    if (!recent.length) {
      node.append(el("div", { class: "empty" },
        el("span", { html: icon("music", "ico-xl") }),
        el("h3", { text: "Nothing played yet" }),
        el("p", { text: "Paste an audio link above, drop files here, or open the sample track to hear WavePlay." }),
      ));
    } else {
      setCurrentList(recent);
      recent.forEach((t, i) => node.append(trackRow(t, { index: i })));
    }
  }

  const urlsNode = $("#recentUrls");
  if (urlsNode) {
    urlsNode.innerHTML = "";
    if (!library.recentUrls.length) {
      urlsNode.append(el("p", { class: "hint", text: "Links you play are kept here on this device only." }));
    } else {
      for (const u of library.recentUrls.slice(0, 6)) {
        urlsNode.append(el("button", {
          class: "chip", type: "button", title: u.url,
          onclick: () => { $("#urlInput").value = u.url; playUrlFromHome(u.url); },
        }, `${prettyHost(u.url)} · ${relTime(u.at)}`));
      }
    }
  }

  const stats = $("#homeStats");
  if (stats) {
    const n = library.tracks.length;
    stats.textContent = n ? `${n} track${n === 1 ? "" : "s"} · ${library.playlists.length} playlist${library.playlists.length === 1 ? "" : "s"} · ${library.favourites().length} favourite${library.favourites().length === 1 ? "" : "s"}` : "Your library is empty — add files or paste a link.";
  }
}

async function playUrlFromHome(raw) {
  const value = String(raw || "").trim();
  if (!value) { toast("Paste an audio link first", { type: "info" }); return; }
  const btn = $("#urlPlayBtn");
  if (btn) btn.setAttribute("aria-disabled", "true");
  const res = await openAudioUrl(value, { autoplay: true });
  if (btn) btn.setAttribute("aria-disabled", "false");
  if (!res.ok) {
    errorPanel(res.error, {
      onEdit: () => { $("#urlInput") && $("#urlInput").focus(); },
      onRetry: () => playUrlFromHome(value),
      onOpen: () => window.open(value, "_blank", "noopener"),
      onLocal: () => $("#fileInput") && $("#fileInput").click(),
    });
    return;
  }
  for (const w of res.info.warnings || []) toast(w, { type: "info", timeout: 7000 });
  const label = res.info.format ? res.info.format.label : "audio";
  toast(`Playing ${label}${res.info.corsOk ? "" : " (no CORS — EQ and visualizer unavailable)"}`, { type: "ok", timeout: 3200 });
}

export function initHome() {
  const form = $("#urlForm");
  if (form) {
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      playUrlFromHome($("#urlInput").value);
    });
  }
  const addBtn = $("#urlAddBtn");
  if (addBtn) {
    addBtn.addEventListener("click", async () => {
      const value = String($("#urlInput").value || "").trim();
      if (!value) { toast("Paste an audio link first", { type: "info" }); return; }
      const res = await openAudioUrl(value, { autoplay: false, addToLibrary: true });
      if (!res.ok) { errorPanel(res.error); return; }
      toast("Added to your library", { type: "ok" });
    });
  }

  const fileInput = $("#fileInput");
  if (fileInput) fileInput.addEventListener("change", async (ev) => {
    await importFiles(ev.target.files);
    ev.target.value = "";
  });
  const folderInput = $("#folderInput");
  if (folderInput) folderInput.addEventListener("change", async (ev) => {
    await importFiles(ev.target.files);
    ev.target.value = "";
  });
  on(document, "click", "[data-open-files]", (ev) => { ev.preventDefault(); $("#fileInput").click(); });
  on(document, "click", "[data-open-folder]", (ev) => { ev.preventDefault(); $("#folderInput").click(); });

  libraryEvents.addEventListener("urls-changed", renderHome);
  libraryEvents.addEventListener("history-changed", renderHome);

  const sample = $("#sampleBtn");
  if (sample) sample.addEventListener("click", () => playUrlFromHome(sampleAudio()));

  // drag & drop anywhere on the page
  let depth = 0;
  window.addEventListener("dragenter", (ev) => {
    if (!ev.dataTransfer || !Array.from(ev.dataTransfer.types || []).includes("Files")) return;
    depth++;
    document.body.classList.add("dragging");
  });
  window.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (!depth) document.body.classList.remove("dragging");
  });
  window.addEventListener("dragover", (ev) => {
    if (ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes("Files")) ev.preventDefault();
  });
  window.addEventListener("drop", async (ev) => {
    if (!ev.dataTransfer || !ev.dataTransfer.files || !ev.dataTransfer.files.length) return;
    ev.preventDefault();
    depth = 0;
    document.body.classList.remove("dragging");
    const files = Array.from(ev.dataTransfer.files);
    const audio = files.filter((f) => f.type.startsWith("audio") || /\.(mp3|wav|ogg|oga|opus|flac|m4a|aac|webm|weba|mp4)$/i.test(f.name));
    const m3u = files.find((f) => /\.m3u8?$/i.test(f.name));
    if (m3u && !audio.length) { await importM3uFile(m3u); return; }
    if (audio.length) await importFiles(audio);
    else toast("No audio files found in that drop", { type: "error" });
  });
}

/* ------------------------------- library ------------------------------- */

export function renderLibrary() {
  const listNode = $("#libList");
  if (!listNode) return;
  let list = libQuery ? library.search(libQuery) : library.sorted();
  if (libTab === "fav") list = list.filter((t) => t.fav);
  if (libTab === "recent") list = list.filter((t) => t.lastPlayedAt).sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  setCurrentList(list);
  listNode.innerHTML = "";

  const count = $("#libCount");
  if (count) {
    const total = library.tracks.length;
    count.textContent = total ? `${list.length} of ${total} track${total === 1 ? "" : "s"}` : "No tracks yet";
  }

  if (!list.length) {
    const empty = el("div", { class: "empty" },
      el("span", { html: icon(libQuery ? "search" : "folder", "ico-xl") }),
      el("h3", { text: libQuery ? "No matches" : libTab === "fav" ? "No favourites yet" : "Your library is empty" }),
      el("p", { text: libQuery ? `Nothing matched “${libQuery}”. Try a shorter search.` : "Add audio files from your device, or paste a direct audio link on the Home tab. Files stay in your browser." }),
    );
    if (!libQuery && libTab === "all") {
      empty.append(el("div", { class: "row wrap", style: { justifyContent: "center", gap: "8px" } },
        el("button", { class: "btn btn-primary", type: "button", "data-open-files": "" }, el("span", { html: icon("upload", "ico-sm") }), "Add files"),
        el("a", { class: "btn", href: "#/home" }, "Paste a link"),
      ));
    }
    listNode.append(empty);
    return;
  }
  const frag = document.createDocumentFragment();
  list.forEach((t, i) => frag.append(trackRow(t, { index: i })));
  listNode.append(frag);
}

export function initLibrary() {
  const tabs = $("#libTabs");
  if (tabs) {
    tabs.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-libtab]");
      if (!b) return;
      libTab = b.dataset.libtab;
      $$("[data-libtab]", tabs).forEach((x) => x.classList.toggle("active", x === b));
      renderLibrary();
    });
  }
  const sort = $("#libSort");
  if (sort) {
    sort.value = library.sortKey;
    sort.addEventListener("change", () => { library.sortKey = sort.value; renderLibrary(); });
  }
  const search = $("#libSearch");
  if (search) {
    search.addEventListener("input", () => { libQuery = search.value; renderLibrary(); });
  }
  const imp = $("#libImport");
  if (imp) imp.addEventListener("click", () => $("#fileInput").click());
  const impFolder = $("#libImportFolder");
  if (impFolder) impFolder.addEventListener("click", () => $("#folderInput").click());
  const m3u = $("#libImportM3u");
  if (m3u) m3u.addEventListener("change", async (ev) => {
    if (ev.target.files[0]) await importM3uFile(ev.target.files[0]);
    ev.target.value = "";
  });
  const clearAll = $("#libClear");
  if (clearAll) clearAll.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "Clear the whole library?",
      message: "Every imported track, playlist and playback position stored in this browser will be removed. Downloaded files on your device are not affected.",
      confirmLabel: "Delete everything",
    });
    if (!ok) return;
    for (const t of library.tracks.slice()) await library.removeTrack(t.id);
    for (const p of library.playlists.slice()) await library.deletePlaylist(p.id);
    toast("Library cleared", { type: "ok" });
  });

  on(document, "click", "[data-row-fav]", async (ev, node) => {
    ev.stopPropagation();
    await library.toggleFav(node.dataset.rowFav);
  });
  on(document, "click", "[data-row-more]", (ev, node) => {
    ev.stopPropagation();
    const track = library.getTrack(node.dataset.rowMore) || (player.current && player.current.id === node.dataset.rowMore ? player.current : null);
    if (!track) return;
    const rect = node.getBoundingClientRect();
    openTrackMenu(track, { x: rect.left, y: rect.bottom + 6, playlistId: node.dataset.playlist || null });
  });
  document.addEventListener("contextmenu", (ev) => {
    const row = ev.target.closest(".track-row");
    if (!row) return;
    const id = row.dataset.trackId;
    const track = library.getTrack(id);
    if (!track) return;
    ev.preventDefault();
    openTrackMenu(track, { x: ev.clientX, y: ev.clientY });
  });

  libraryEvents.addEventListener("library-changed", renderLibrary);
  libraryEvents.addEventListener("track-updated", renderLibrary);
  libraryEvents.addEventListener("playlists-changed", () => renderLibrary());
  player.addEventListener("playing-track", () => {
    $$(".track-row").forEach((r) => {
      r.classList.toggle("playing", player.current && r.dataset.trackId === player.current.id);
    });
  });
}

/* ------------------------------- playlists ------------------------------- */

let openPlaylistId = null;

export function renderPlaylists() {
  const grid = $("#plGrid");
  const detail = $("#plDetail");
  if (!grid || !detail) return;

  if (openPlaylistId) {
    grid.hidden = true;
    detail.hidden = false;
    renderPlaylistDetail(openPlaylistId);
    return;
  }
  grid.hidden = false;
  detail.hidden = true;
  grid.innerHTML = "";

  const smart = [
    { id: "smart:fav", name: "Favourites", desc: "Every track you marked", icon: "heart", count: library.favourites().length },
    { id: "smart:recent", name: "Recently played", desc: "Your listening history", icon: "clock", count: library.recentlyPlayed(50).length },
    { id: "smart:all", name: "All tracks", desc: "Everything in the library", icon: "music", count: library.tracks.length },
  ];
  for (const s of smart) {
    grid.append(el("button", { class: "pl-card", type: "button", "data-smart": s.id },
      el("div", { class: "pl-cover", html: icon(s.icon, "ico-xl") }),
      el("div", { class: "pl-name", text: s.name }),
      el("div", { class: "pl-meta", text: `${s.count} track${s.count === 1 ? "" : "s"}` }),
    ));
  }
  for (const pl of library.playlists) {
    const card = el("div", { class: "pl-card", role: "button", tabindex: "0", "data-playlist-id": pl.id },
      el("div", { class: "pl-cover", html: library.playlistCoverUrl(pl)
        ? `<img src="${library.playlistCoverUrl(pl)}" alt="" loading="lazy" decoding="async">`
        : icon(pl.trackIds.length ? "list" : "plus", "ico-xl") }),
      el("div", { class: "pl-name", text: pl.name }),
      el("div", { class: "pl-meta", text: `${pl.trackIds.length} track${pl.trackIds.length === 1 ? "" : "s"}` }),
      el("button", { class: "icon-btn sm pl-del", type: "button", title: "Delete playlist", "data-del-playlist": pl.id, html: icon("trash", "ico-sm") }),
    );
    card.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-del-playlist]")) return;
      openPlaylistId = pl.id;
      renderPlaylists();
    });
    card.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { openPlaylistId = pl.id; renderPlaylists(); }
    });
    grid.append(card);
  }
  grid.append(el("button", { class: "pl-card", type: "button", "data-new-playlist": "" },
    el("div", { class: "pl-cover", style: { background: "transparent", border: "1.5px dashed var(--line-strong)" } }, el("span", { html: icon("plus", "ico-xl") })),
    el("div", { class: "pl-name", text: "New playlist" }),
    el("div", { class: "pl-meta", text: "Create a collection" }),
  ));
}

function renderPlaylistDetail(id) {
  const detail = $("#plDetail");
  detail.innerHTML = "";
  const isSmart = id.startsWith("smart:");
  const pl = isSmart ? null : library.getPlaylist(id);
  if (!isSmart && !pl) { openPlaylistId = null; renderPlaylists(); return; }

  const tracks = isSmart
    ? (id === "smart:fav" ? library.favourites() : id === "smart:recent" ? library.recentlyPlayed(50) : library.sorted())
    : library.playlistTracks(id);
  const title = isSmart
    ? ({ "smart:fav": "Favourites", "smart:recent": "Recently played", "smart:all": "All tracks" })[id]
    : pl.name;
  const duration = tracks.reduce((a, t) => a + (t.duration || 0), 0);

  const head = el("div", { class: "row-between wrap", style: { marginBottom: "16px", gap: "12px" } },
    el("div", { class: "row", style: { gap: "12px", minWidth: "0" } },
      el("button", { class: "icon-btn", type: "button", "data-back-playlists": "", title: "Back", html: icon("chev-left") }),
      el("div", {},
        el("h2", { style: { fontSize: "1.4rem", margin: "0" }, text: title }),
        el("div", { class: "small muted", text: `${tracks.length} track${tracks.length === 1 ? "" : "s"} · ${fmtTime(duration)}${pl && pl.description ? ` · ${pl.description}` : ""}` }),
      ),
    ),
    el("div", { class: "row wrap", style: { gap: "6px" } },
      el("button", { class: "btn btn-primary btn-sm", type: "button", "data-pl-play": "", disabled: tracks.length ? null : "disabled" }, el("span", { html: icon("play", "fill ico-sm") }), "Play"),
      el("button", { class: "btn btn-sm", type: "button", "data-pl-shuffle": "", disabled: tracks.length ? null : "disabled" }, el("span", { html: icon("shuffle", "ico-sm") }), "Shuffle"),
      !isSmart ? el("button", { class: "btn btn-sm", type: "button", "data-pl-rename": "" }, el("span", { html: icon("edit", "ico-sm") }), "Edit") : null,
      !isSmart ? el("label", { class: "btn btn-sm", style: { cursor: "pointer" } }, el("span", { html: icon("upload", "ico-sm") }), "Cover",
        el("input", { type: "file", accept: "image/*", hidden: true, "data-pl-cover": id })) : null,
      !isSmart ? el("button", { class: "btn btn-sm", type: "button", "data-pl-export": "" }, el("span", { html: icon("download", "ico-sm") }), "Export M3U") : null,
      !isSmart ? el("button", { class: "btn btn-sm", type: "button", "data-pl-dedupe": "" }, el("span", { html: icon("copy", "ico-sm") }), "Remove duplicates") : null,
      !isSmart ? el("button", { class: "btn btn-sm btn-danger", type: "button", "data-pl-delete": "" }, el("span", { html: icon("trash", "ico-sm") }), "Delete") : null,
    ),
  );
  detail.append(head);

  if (!tracks.length) {
    detail.append(el("div", { class: "empty" },
      el("span", { html: icon("list", "ico-xl") }),
      el("h3", { text: "This playlist is empty" }),
      el("p", { text: "Open your library and use the ⋯ menu on any track to add it here." }),
      el("a", { class: "btn", href: "#/library" }, "Go to library"),
    ));
    return;
  }

  setCurrentList(tracks);
  const listNode = el("div", { class: "tracklist", "data-playlist-list": id });
  tracks.forEach((t, i) => {
    const row = trackRow(t, { index: i, playlistId: isSmart ? null : id, draggable: !isSmart });
    if (!isSmart) {
      row.dataset.index = String(i);
      row.addEventListener("dragstart", (ev) => {
        ev.dataTransfer.setData("text/plain", String(i));
        row.classList.add("dragging");
      });
      row.addEventListener("dragend", () => row.classList.remove("dragging"));
      row.addEventListener("dragover", (ev) => { ev.preventDefault(); row.classList.add("drag-over"); });
      row.addEventListener("dragleave", () => row.classList.remove("drag-over"));
      row.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        row.classList.remove("drag-over");
        const from = Number(ev.dataTransfer.getData("text/plain"));
        if (Number.isFinite(from)) await library.reorderPlaylist(id, from, i);
      });
    }
    listNode.append(row);
  });
  detail.append(listNode);

  const coverInput = detail.querySelector("[data-pl-cover]");
  if (coverInput) {
    coverInput.addEventListener("change", async () => {
      const f = coverInput.files && coverInput.files[0];
      if (!f) return;
      await library.setPlaylistCover(id, f);
      toast("Playlist cover updated", { type: "ok" });
      renderPlaylists();
    });
  }

  detail.onclick = async (ev) => {
    const back = ev.target.closest("[data-back-playlists]");
    if (back) { openPlaylistId = null; renderPlaylists(); return; }
    if (ev.target.closest("[data-pl-play]")) { player.setQueue(tracks, 0); player.playIndex(0); return; }
    if (ev.target.closest("[data-pl-shuffle]")) {
      player.setQueue(tracks, 0, { shuffle: true });
      player.playIndex(0);
      return;
    }
    if (ev.target.closest("[data-pl-rename]") && pl) {
      const name = await promptDialog({ title: "Playlist details", label: "Playlist name", value: pl.name });
      if (!name) return;
      const desc = await promptDialog({ title: "Description", label: "Optional description", value: pl.description || "" });
      await library.renamePlaylist(id, name, desc || "");
      renderPlaylists();
      return;
    }
    if (ev.target.closest("[data-pl-export]") && pl) {
      const text = library.exportM3U(id);
      downloadBlob(new Blob([text], { type: "audio/x-mpegurl" }), `${pl.name.replace(/[^\w-]+/g, "_")}.m3u`);
      toast("Playlist exported as M3U", { type: "ok" });
      return;
    }
    if (ev.target.closest("[data-pl-dedupe]") && pl) {
      const n = await library.dedupePlaylist(id);
      toast(n ? `Removed ${n} duplicate${n === 1 ? "" : "s"}` : "No duplicates found", { type: "ok" });
      renderPlaylists();
      return;
    }
    if (ev.target.closest("[data-pl-delete]") && pl) {
      const ok = await confirmDialog({ title: `Delete “${pl.name}”?`, message: "The playlist is removed. Tracks stay in your library.", confirmLabel: "Delete playlist" });
      if (!ok) return;
      const removed = await library.deletePlaylist(id);
      openPlaylistId = null;
      renderPlaylists();
      if (removed) toast(`Deleted “${removed.playlist.name}”`, { action: { label: "Undo", onClick: () => library.restorePlaylist(removed.playlist, removed.index) } });
    }
  };
}

export function initPlaylists() {
  on(document, "click", "[data-new-playlist]", async () => {
    const name = await promptDialog({ title: "New playlist", label: "Playlist name", value: "My playlist" });
    if (!name) return;
    const pl = await library.createPlaylist(name);
    openPlaylistId = pl.id;
    renderPlaylists();
  });
  on(document, "click", "[data-smart]", (ev, node) => {
    openPlaylistId = node.dataset.smart;
    renderPlaylists();
  });
  on(document, "click", "[data-del-playlist]", async (ev, node) => {
    ev.stopPropagation();
    const pl = library.getPlaylist(node.dataset.delPlaylist);
    if (!pl) return;
    const ok = await confirmDialog({ title: `Delete “${pl.name}”?`, message: "The playlist is removed. Tracks stay in your library.", confirmLabel: "Delete playlist" });
    if (!ok) return;
    const removed = await library.deletePlaylist(pl.id);
    renderPlaylists();
    if (removed) toast(`Deleted “${removed.playlist.name}”`, { action: { label: "Undo", onClick: () => library.restorePlaylist(removed.playlist, removed.index) } });
  });
  const m3u = $("#plImportM3u");
  if (m3u) m3u.addEventListener("change", async (ev) => {
    if (ev.target.files[0]) await importM3uFile(ev.target.files[0]);
    ev.target.value = "";
  });
  libraryEvents.addEventListener("playlists-changed", renderPlaylists);
  libraryEvents.addEventListener("library-changed", renderPlaylists);
}
