// WavePlay — one flow for "play this URL", used by the home page, /play, /embed.
import { probeUrl, playHls } from "./urlplay.js";
import { player, engine } from "../player/player.js";
import { library } from "../library/library.js";
import { tagsFromUrl } from "../audio/metadata.js";
import { safeMediaSrc } from "../core/format.js";

/**
 * Validate, probe and start a URL. Returns { ok, info, error }.
 * Never autoplays without a user gesture: callers invoke this from a click.
 */
export async function openAudioUrl(raw, { autoplay = true, onStatus = null, addToLibrary = false } = {}) {
  onStatus && onStatus("validating");
  const src = safeMediaSrc(raw);
  const info = await probeUrl(src || raw);
  if (!info.ok) return { ok: false, error: info.error, info: null };

  onStatus && onStatus("loading");
  try {
    if (info.kind === "hls") {
      await playHls(engine, info.url, { autoplay });
      player.current = {
        id: `hls:${info.url}`, source: "url", url: info.url, corsOk: true,
        title: decodeURIComponent(info.url.split("/").pop() || info.host), artist: info.host,
        album: "", duration: 0, fav: false, artBlob: null,
      };
      player.emit("track", { track: player.current, index: player.index });
      player.emit("playing-track", { track: player.current, index: player.index });
    } else {
      await player.playUrl(info.url, { corsOk: info.corsOk, autoplay });
    }
  } catch (err) {
    return {
      ok: false,
      info,
      error: {
        code: "hls",
        title: "The stream could not be started",
        hint: String(err && err.message ? err.message : err),
      },
    };
  }

  await library.rememberUrl(info.url, player.current ? player.current.title : info.url);
  if (addToLibrary) {
    await library.addUrlTrack({
      url: info.url,
      title: player.current ? player.current.title : "",
      artist: info.host,
      corsOk: info.corsOk,
      format: info.format ? info.format.label : "",
    });
  }

  // Best-effort remote tags (needs CORS); never blocks playback.
  if (info.corsOk) {
    tagsFromUrl(info.url)
      .then((tags) => {
        if (!tags) return;
        const t = player.current;
        if (!t || t.url !== info.url) return;
        if (tags.title) t.title = tags.title;
        if (tags.artist) t.artist = tags.artist;
        if (tags.album) t.album = tags.album;
        if (tags.picture && tags.picture.blob) { t.artBlob = tags.picture.blob; t.artMime = tags.picture.mime; }
        player.emit("track", { track: t, index: player.index });
      })
      .catch(() => {});
  }

  onStatus && onStatus("playing");
  return { ok: true, info, error: null };
}

/** Read ?url= from a query string and return a validated URL or null. */
export function urlFromQuery(search = location.search) {
  const params = new URLSearchParams(search);
  const raw = params.get("url") || params.get("src") || params.get("audio");
  return raw ? safeMediaSrc(raw) : null;
}
