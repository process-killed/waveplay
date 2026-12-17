// WavePlay — local audio library, playlists, history and object-URL lifecycle.
import * as db from "./db.js";
import { tagsFromBlob, mediaDuration } from "../audio/metadata.js";
import { classifyFile } from "../audio/support.js";
import { uid, clamp } from "../core/dom.js";
import { settings } from "../core/settings.js";
import { fmtTime } from "../core/format.js";

export const libraryEvents = new EventTarget();
const emit = (type, detail) => libraryEvents.dispatchEvent(new CustomEvent(type, { detail }));

const SORTS = {
  added: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
  title: (a, b) => (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" }),
  artist: (a, b) => (a.artist || "").localeCompare(b.artist || "", undefined, { sensitivity: "base" }) || (a.title || "").localeCompare(b.title || ""),
  album: (a, b) => (a.album || "").localeCompare(b.album || "", undefined, { sensitivity: "base" }) || (a.track || 0) - (b.track || 0),
  duration: (a, b) => (b.duration || 0) - (a.duration || 0),
  played: (a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0),
};

export const library = {
  tracks: [],
  playlists: [],
  history: [],
  recentUrls: [],
  ready: false,
  sortKey: "added",
  sortDir: 1,

  /* ------------------------------ load ------------------------------ */

  async init() {
    const [tracks, playlists, history, urls] = await Promise.all([
      db.getAll("tracks"), db.getAll("playlists"), db.getAll("history"), db.getAll("urls"),
    ]);
    this.tracks = tracks.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    this.playlists = playlists.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    this.history = history.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 200);
    this.recentUrls = urls.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 30);
    this.ready = true;
    emit("ready");
    return this;
  },

  /* ------------------------------ tracks ------------------------------ */

  getTrack(id) { return this.tracks.find((t) => t.id === id) || null; },

  sorted() {
    const arr = this.tracks.slice();
    const fn = SORTS[this.sortKey] || SORTS.added;
    arr.sort((a, b) => fn(a, b) * (this.sortDir >= 0 ? 1 : -1));
    return arr;
  },

  search(q) {
    const needle = String(q || "").trim().toLowerCase();
    if (!needle) return this.sorted();
    const words = needle.split(/\s+/);
    return this.sorted().filter((t) => {
      const hay = `${t.title} ${t.artist} ${t.album} ${t.genre} ${t.fileName || ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  },

  favourites() { return this.sorted().filter((t) => t.fav); },

  recentlyPlayed(limit = 20) {
    return this.tracks.slice()
      .filter((t) => t.lastPlayedAt)
      .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
      .slice(0, limit);
  },

  /** Import local files. onProgress(done, total, name); returns { added, skipped, rejected } */
  async addFiles(files, { onProgress, playlistId } = {}) {
    const all = Array.from(files || []).filter(Boolean);
    const added = [];
    const rejected = [];
    let done = 0;
    for (const file of all) {
      let kind;
      try {
        kind = await classifyFile(file);
      } catch (err) {
        kind = { ok: false, reason: err.message || "could not read the file" };
      }
      if (!kind.ok) {
        rejected.push({ name: file.name || "(unnamed)", reason: kind.reason || "unsupported" });
      } else {
        try {
          const track = await this._trackFromFile(file, kind);
          added.push(track);
          emit("track-added", track);
        } catch (err) {
          emit("import-error", { file: file.name, message: err.message });
          rejected.push({ name: file.name || "(unnamed)", reason: err.message });
        }
      }
      done++;
      onProgress && onProgress(done, all.length, file.name || "");
      if (done % 3 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    if (playlistId && added.length) await this.addToPlaylist(playlistId, added.map((t) => t.id));
    emit("library-changed", { added: added.length, skipped: rejected.length });
    return { added, skipped: rejected.length, rejected };
  },

  async _trackFromFile(file, kind = {}) {
    const objectUrl = URL.createObjectURL(file);
    let tags = {};
    try { tags = (await tagsFromBlob(file)) || {}; } catch { tags = {}; }
    let duration = 0;
    try { duration = await mediaDuration(objectUrl); } catch { duration = 0; }
    URL.revokeObjectURL(objectUrl);

    const base = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
    const track = {
      id: uid("trk"),
      source: "local",
      title: tags.title || base || file.name,
      artist: tags.artist || "",
      album: tags.album || "",
      albumArtist: tags.albumArtist || "",
      genre: tags.genre || "",
      track: tags.track || "",
      year: tags.year || "",
      duration: Number(duration) || 0,
      size: file.size,
      mime: file.type || kind.mime || "",
      fileName: file.name,
      addedAt: Date.now(),
      lastPlayedAt: 0,
      playCount: 0,
      fav: false,
      artBlob: tags.picture ? tags.picture.blob : null,
      artMime: tags.picture ? tags.picture.mime : "",
      format: kind.label || "",
      formatExt: kind.ext || "",
      supported: kind.supported !== false,
      blob: null,
      hasBlob: false,
    };
    if (settings.storeFiles) {
      track.blob = file;
      track.hasBlob = true;
      try {
        await db.put("tracks", track);
      } catch (err) {
        if (err.message === "QUOTA") {
          track.blob = null; track.hasBlob = false;
          await db.put("tracks", track);
          emit("storage-full", { file: file.name });
        } else throw err;
      }
    } else {
      await db.put("tracks", track);
    }
    this.tracks.unshift(track);
    return track;
  },

  async addUrlTrack({ url, title, artist = "", album = "", duration = 0, corsOk = false, format = "" }) {
    const existing = this.tracks.find((t) => t.source === "url" && t.url === url);
    if (existing) {
      existing.lastPlayedAt = Date.now();
      await db.put("tracks", existing);
      return existing;
    }
    const track = {
      id: `url:${url}`,
      source: "url",
      url,
      corsOk,
      title: title || url.split("/").pop() || url,
      artist, album,
      genre: "", track: "", year: "",
      duration: Number(duration) || 0,
      size: 0, mime: "", fileName: title || "",
      format,
      addedAt: Date.now(), lastPlayedAt: Date.now(), playCount: 0, fav: false,
      artBlob: null, artMime: "", blob: null, hasBlob: false,
    };
    this.tracks.unshift(track);
    await db.put("tracks", track);
    emit("library-changed", { added: 1 });
    return track;
  },

  async updateTrack(id, patch) {
    const t = this.getTrack(id);
    if (!t) return null;
    Object.assign(t, patch);
    await db.put("tracks", t);
    emit("track-updated", t);
    return t;
  },

  async toggleFav(id) {
    const t = this.getTrack(id);
    if (!t) return null;
    t.fav = !t.fav;
    await db.put("tracks", t);
    emit("track-updated", t);
    return t.fav;
  },

  async removeTrack(id) {
    const idx = this.tracks.findIndex((t) => t.id === id);
    if (idx < 0) return null;
    const [removed] = this.tracks.splice(idx, 1);
    await db.del("tracks", id);
    for (const pl of this.playlists) {
      if (pl.trackIds.includes(id)) {
        pl.trackIds = pl.trackIds.filter((x) => x !== id);
        pl.updatedAt = Date.now();
        await db.put("playlists", pl);
      }
    }
    emit("library-changed", { removed: 1 });
    return { track: removed, index: idx };
  },

  /** Restore a removed track (undo). */
  async restoreTrack(track, index = 0) {
    if (!track) return;
    if (this.tracks.some((t) => t.id === track.id)) return;
    this.tracks.splice(clamp(index, 0, this.tracks.length), 0, track);
    await db.put("tracks", track);
    emit("library-changed", { restored: 1 });
  },

  /* ------------------------------ object URLs ------------------------------ */

  _urlCache: new Map(),
  _urlOrder: [],

  async playableSrc(track) {
    if (!track) return null;
    if (track.source === "url") return { src: track.url, corsOk: !!track.corsOk };
    let blob = track.blob;
    if (!blob) {
      const row = await db.get("tracks", track.id);
      blob = row && row.blob ? row.blob : null;
      if (blob) track.blob = blob;
    }
    if (!blob) return null;
    let url = this._urlCache.get(track.id);
    if (!url) {
      url = URL.createObjectURL(blob);
      this._urlCache.set(track.id, url);
      this._urlOrder.push(track.id);
      while (this._urlOrder.length > 3) {
        const old = this._urlOrder.shift();
        const oldUrl = this._urlCache.get(old);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        this._urlCache.delete(old);
      }
    }
    return { src: url, corsOk: true };
  },

  artUrl(track) {
    if (!track || !track.artBlob) return null;
    if (!this._artCache) { this._artCache = new Map(); this._artOrder = []; }
    let url = this._artCache.get(track.id);
    if (!url) {
      url = URL.createObjectURL(track.artBlob);
      this._artCache.set(track.id, url);
      this._artOrder.push(track.id);
      while (this._artOrder.length > 80) {
        const old = this._artOrder.shift();
        const oldUrl = this._artCache.get(old);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        this._artCache.delete(old);
      }
    }
    return url;
  },

  releaseObjectUrls() {
    for (const url of this._urlCache.values()) URL.revokeObjectURL(url);
    this._urlCache.clear();
    this._urlOrder = [];
  },

  /* ------------------------------ playlists ------------------------------ */

  async createPlaylist(name, description = "") {
    const pl = {
      id: uid("pl"), name: (name || "New playlist").slice(0, 80), description: description.slice(0, 240),
      trackIds: [], createdAt: Date.now(), updatedAt: Date.now(),
    };
    this.playlists.push(pl);
    await db.put("playlists", pl);
    emit("playlists-changed");
    return pl;
  },

  getPlaylist(id) { return this.playlists.find((p) => p.id === id) || null; },

  async setPlaylistCover(id, blob) {
    const pl = this.getPlaylist(id);
    if (!pl) return;
    pl.coverBlob = blob || null;
    pl.updatedAt = Date.now();
    await db.put("playlists", pl);
    emit("playlists-changed");
  },

  playlistCoverUrl(pl) {
    if (!pl || !pl.coverBlob) return null;
    if (!this._coverCache) { this._coverCache = new Map(); }
    let url = this._coverCache.get(pl.id);
    if (!url) {
      url = URL.createObjectURL(pl.coverBlob);
      this._coverCache.set(pl.id, url);
    }
    return url;
  },

  async renamePlaylist(id, name, description) {
    const pl = this.getPlaylist(id);
    if (!pl) return;
    if (name !== undefined) pl.name = String(name).slice(0, 80) || pl.name;
    if (description !== undefined) pl.description = String(description).slice(0, 240);
    pl.updatedAt = Date.now();
    await db.put("playlists", pl);
    emit("playlists-changed");
  },

  async deletePlaylist(id) {
    const idx = this.playlists.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    const [removed] = this.playlists.splice(idx, 1);
    await db.del("playlists", id);
    emit("playlists-changed");
    return { playlist: removed, index: idx };
  },

  async restorePlaylist(pl, index = 0) {
    if (!pl || this.playlists.some((p) => p.id === pl.id)) return;
    this.playlists.splice(clamp(index, 0, this.playlists.length), 0, pl);
    await db.put("playlists", pl);
    emit("playlists-changed");
  },

  async addToPlaylist(playlistId, trackIds) {
    const pl = this.getPlaylist(playlistId);
    if (!pl) return 0;
    let n = 0;
    for (const id of trackIds) {
      if (!pl.trackIds.includes(id)) { pl.trackIds.push(id); n++; }
    }
    pl.updatedAt = Date.now();
    await db.put("playlists", pl);
    emit("playlists-changed");
    return n;
  },

  async removeFromPlaylist(playlistId, trackId) {
    const pl = this.getPlaylist(playlistId);
    if (!pl) return;
    pl.trackIds = pl.trackIds.filter((id) => id !== trackId);
    pl.updatedAt = Date.now();
    await db.put("playlists", pl);
    emit("playlists-changed");
  },

  async reorderPlaylist(playlistId, from, to) {
    const pl = this.getPlaylist(playlistId);
    if (!pl) return;
    if (from < 0 || from >= pl.trackIds.length) return;
    const [id] = pl.trackIds.splice(from, 1);
    pl.trackIds.splice(clamp(to, 0, pl.trackIds.length), 0, id);
    pl.updatedAt = Date.now();
    await db.put("playlists", pl);
    emit("playlists-changed");
  },

  playlistTracks(playlistId) {
    const pl = this.getPlaylist(playlistId);
    if (!pl) return [];
    return pl.trackIds.map((id) => this.getTrack(id)).filter(Boolean);
  },

  async dedupePlaylist(playlistId) {
    const pl = this.getPlaylist(playlistId);
    if (!pl) return 0;
    const seen = new Set();
    const before = pl.trackIds.length;
    pl.trackIds = pl.trackIds.filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
    pl.updatedAt = Date.now();
    await db.put("playlists", pl);
    emit("playlists-changed");
    return before - pl.trackIds.length;
  },

  /* ------------------------------ M3U ------------------------------ */

  exportM3U(playlistId) {
    const pl = this.getPlaylist(playlistId);
    const tracks = playlistId ? this.playlistTracks(playlistId) : this.sorted();
    const lines = ["#EXTM3U", `#PLAYLIST:${pl ? pl.name : "WavePlay"}`];
    for (const t of tracks) {
      const label = [t.artist, t.title].filter(Boolean).join(" - ") || t.title;
      lines.push(`#EXTINF:${Math.round(t.duration || 0)},${label}`);
      if (t.source === "url") lines.push(t.url);
      else lines.push(`# local file: ${t.fileName || t.title}`);
    }
    return lines.join("\n");
  },

  /** Parse an M3U/M3U8 text file; only remote URLs can be re-added automatically. */
  parseM3U(text) {
    const out = [];
    const lines = String(text).split(/\r?\n/);
    let pending = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) {
        if (line.toUpperCase().startsWith("#EXTINF:")) {
          const body = line.slice(8);
          const comma = body.indexOf(",");
          const dur = Number(body.slice(0, comma));
          const label = comma >= 0 ? body.slice(comma + 1) : "";
          pending = { duration: Number.isFinite(dur) ? dur : 0, label };
        }
        continue;
      }
      if (/^https?:\/\//i.test(line)) {
        out.push({ url: line, duration: pending ? pending.duration : 0, label: pending ? pending.label : "" });
      }
      pending = null;
    }
    return out;
  },

  /* ------------------------------ history ------------------------------ */

  async recordPlay(track) {
    if (!track) return;
    track.lastPlayedAt = Date.now();
    track.playCount = (track.playCount || 0) + 1;
    await db.put("tracks", track);
    if (!settings.historyEnabled) return;
    const row = {
      id: uid("h"), trackId: track.id, title: track.title, artist: track.artist || "",
      url: track.source === "url" ? track.url : "", at: Date.now(),
    };
    this.history.unshift(row);
    await db.put("history", row);
    if (this.history.length > 200) {
      const drop = this.history.splice(200);
      for (const d of drop) await db.del("history", d.id);
    }
    emit("history-changed");
  },

  async clearHistory() {
    this.history = [];
    await db.clear("history");
    emit("history-changed");
  },

  async rememberUrl(url, title) {
    const row = { url, title: title || url, at: Date.now() };
    this.recentUrls = [row, ...this.recentUrls.filter((r) => r.url !== url)].slice(0, 30);
    await db.put("urls", row, "url");
    emit("urls-changed");
  },

  async clearUrls() {
    this.recentUrls = [];
    await db.clear("urls");
    emit("urls-changed");
  },

  async savePosition(key, position) {
    if (!settings.resumePositions || !key) return;
    await db.put("positions", { key, position: Math.max(0, position), at: Date.now() }, "key");
  },

  async getPosition(key) {
    if (!settings.resumePositions || !key) return 0;
    const row = await db.get("positions", key);
    return row ? row.position || 0 : 0;
  },

  async stats() {
    const local = this.tracks.filter((t) => t.source === "local");
    const totalDuration = this.tracks.reduce((a, t) => a + (t.duration || 0), 0);
    return {
      tracks: this.tracks.length,
      local: local.length,
      remote: this.tracks.length - local.length,
      playlists: this.playlists.length,
      favourites: this.tracks.filter((t) => t.fav).length,
      totalDuration,
      totalDurationLabel: fmtTime(totalDuration),
      bytes: local.reduce((a, t) => a + (t.size || 0), 0),
    };
  },
};
