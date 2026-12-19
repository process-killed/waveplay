// WavePlay — Audio Tools studio. Every operation runs locally in the browser.
import { $, $$, el, downloadBlob, clamp } from "../core/dom.js";
import { fmtTime, fmtBytes, fmtBitrate, prettyHost } from "../core/format.js";
import { tagsFromBlob, mediaDuration, decodeAudio, peaksFromBuffer, parseWavInfo } from "../audio/metadata.js";
import { encodeWav, processChannels, cloneChannels, detectSilence, drawPeaks, writeId3v23, estimateBytes, formatDb, peakDb } from "../tools/audio-io.js";
import { injectSprite, hydrateIcons, icon } from "../ui/icons.js";
import { toast } from "../ui/feedback.js";
import { perf } from "../core/settings.js";

const state = {
  file: null,
  buffer: null,      // ArrayBuffer of the file
  audio: null,       // decoded AudioBuffer
  tags: null,
  info: null,
  extra: null,       // second file for A/B
  extraAudio: null,
};

/* ------------------------------ shared helpers ------------------------------ */

const AUDIO_ACCEPT = "audio/*,.mp3,.m4a,.m4b,.aac,.wav,.ogg,.oga,.opus,.flac,.weba,.webm,.mp4,.aif,.aiff,.wma,.amr,.3gp,.caf,.mka";

function filePicker(onPick, { accept = AUDIO_ACCEPT, label = "Choose an audio file" } = {}) {
  const input = el("input", { type: "file", accept, hidden: true });
  const zone = el("div", { class: "drop-file", role: "button", tabindex: "0" },
    el("span", { html: icon("upload", "ico-lg") }),
    el("div", { text: label }),
    el("div", { class: "hint", text: "Files never leave your device. Nothing is uploaded." }),
  );
  const open = () => input.click();
  zone.addEventListener("click", open);
  zone.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); open(); } });
  zone.addEventListener("dragover", (ev) => { ev.preventDefault(); zone.classList.add("hot"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("hot"));
  zone.addEventListener("drop", (ev) => {
    ev.preventDefault();
    zone.classList.remove("hot");
    const f = ev.dataTransfer.files[0];
    if (f) onPick(f);
  });
  input.addEventListener("change", () => { if (input.files[0]) onPick(input.files[0]); });
  return { zone, input };
}

async function ensureBuffer() {
  if (state.buffer) return state.buffer;
  if (!state.file) return null;
  state.buffer = await state.file.arrayBuffer();
  return state.buffer;
}

async function ensureAudio() {
  if (state.audio) return state.audio;
  const buf = await ensureBuffer();
  if (!buf) return null;
  state.audio = await decodeAudio(buf, perf.maxDecodeBytes);
  return state.audio;
}

function requireFile(panel, render) {
  if (state.file) { render(); return; }
  const picker = filePicker(async (f) => { await setFile(f); render(); }, { label: "Choose an audio file to use with these tools" });
  panel.append(el("div", { class: "notice info", style: { marginBottom: "12px" } },
    el("span", { html: icon("info") }),
    el("div", {}, el("strong", { text: "No audio loaded" }), el("span", { text: "Pick a file below — it stays on your device." })),
  ), picker.zone, picker.input);
}

async function setFile(file) {
  state.file = file;
  state.buffer = null;
  state.audio = null;
  state.tags = null;
  state.info = null;
  try { state.tags = await tagsFromBlob(file); } catch { state.tags = null; }
  const url = URL.createObjectURL(file);
  const duration = await mediaDuration(url);
  URL.revokeObjectURL(url);
  state.info = { duration, size: file.size, type: file.type || "unknown", name: file.name };
  paintFileBar();
}

function paintFileBar() {
  const bar = $("#toolsFile");
  if (!bar) return;
  bar.innerHTML = "";
  if (!state.file) {
    bar.append(el("span", { class: "small muted", text: "No file loaded" }));
    return;
  }
  bar.append(
    el("span", { html: icon("music", "ico-sm") }),
    el("div", { style: { minWidth: "0" } },
      el("div", { class: "small", style: { fontWeight: "600" }, text: state.file.name }),
      el("div", { class: "hint", text: `${fmtBytes(state.info.size)} · ${state.info.duration ? fmtTime(state.info.duration) : "duration unknown"} · ${state.info.type}` }),
    ),
    el("div", { class: "grow" }),
    el("button", { class: "btn btn-sm btn-ghost", type: "button", onclick: () => { state.file = null; state.audio = null; state.buffer = null; state.tags = null; paintFileBar(); rerender(); } }, "Clear"),
  );
}

function infoTable(rows) {
  return el("table", { class: "info-table" }, ...rows.map(([k, v]) => el("tr", {}, el("th", { text: k }), el("td", { text: v === undefined || v === null || v === "" ? "—" : String(v) }))));
}

function exportWav(channels, sampleRate, name) {
  const blob = encodeWav(channels, sampleRate);
  downloadBlob(blob, name);
  toast(`Exported ${name} (${fmtBytes(blob.size)})`, { type: "ok" });
  return blob;
}

const safeName = (n, suffix) => `${(n || "audio").replace(/\.[^.]+$/, "").replace(/[^\w -]+/g, "_")}${suffix}`;

/* ------------------------------ tool definitions ------------------------------ */

const TOOLS = [
  {
    id: "info", name: "File information", icon: "info",
    desc: "Read container, duration, sample rate and bitrate estimates for the loaded file.",
    render(panel) {
      requireFile(panel, async () => {
        const info = state.info || {};
        const wav = state.buffer ? parseWavInfo(state.buffer) : null;
        const bitrate = info.duration ? (info.size * 8) / info.duration : 0;
        panel.append(infoTable([
          ["File name", info.name],
          ["Size", fmtBytes(info.size)],
          ["MIME type", info.type],
          ["Duration", info.duration ? fmtTime(info.duration) : "unknown"],
          ["Estimated bitrate", fmtBitrate(bitrate)],
          ["Format", (state.tags && state.tags.format) || (info.name || "").split(".").pop().toUpperCase()],
          ["Sample rate", wav ? `${wav.sampleRate} Hz` : "see metadata / browser"],
          ["Channels", wav ? wav.channels : "—"],
          ["Bit depth", wav ? `${wav.bits} bit` : "—"],
        ]));
        panel.append(el("p", { class: "hint", style: { marginTop: "10px" }, text: "Sample rate and channel counts come from the file header when available; for compressed formats the browser decoder holds that detail." }));
      });
    },
  },
  {
    id: "metadata", name: "Metadata viewer", icon: "tag",
    desc: "Read ID3, MP4, FLAC or Ogg tags and embedded artwork.",
    render(panel) {
      requireFile(panel, async () => {
        const t = state.tags || {};
        const rows = [["Title", t.title], ["Artist", t.artist], ["Album", t.album], ["Album artist", t.albumArtist], ["Genre", t.genre], ["Track", t.track], ["Year", t.year], ["Tag format", t.format]];
        panel.append(infoTable(rows));
        if (t.picture && t.picture.blob) {
          const url = URL.createObjectURL(t.picture.blob);
          panel.append(el("div", { style: { marginTop: "14px" } },
            el("div", { class: "label", text: "Embedded artwork" }),
            el("img", { src: url, alt: "Embedded album artwork", style: { width: "160px", height: "160px", objectFit: "cover", borderRadius: "12px", marginTop: "6px" } }),
          ));
        } else {
          panel.append(el("p", { class: "hint", style: { marginTop: "12px" }, text: "No embedded artwork found in this file." }));
        }
      });
    },
  },
  {
    id: "waveform", name: "Waveform viewer", icon: "wave",
    desc: "Decode the file and draw its real peak envelope.",
    render(panel) {
      requireFile(panel, async () => {
        const canvas = el("canvas", { style: { width: "100%", height: "180px", background: "var(--bg-3)", borderRadius: "12px", border: "1px solid var(--line)" } });
        const status = el("p", { class: "hint", text: "Decoding…" });
        panel.append(canvas, status);
        try {
          const audio = await ensureAudio();
          const peaks = peaksFromBuffer(audio, perf.waveformBuckets);
          drawPeaks(canvas, peaks);
          status.textContent = `${audio.numberOfChannels} channel(s) · ${audio.sampleRate} Hz · ${fmtTime(audio.duration)} · ${peaks.length} buckets`;
        } catch (err) {
          status.textContent = `Could not decode: ${err.message}`;
        }
      });
    },
  },
  {
    id: "visualizer", name: "Live visualizer", icon: "activity",
    desc: "Play the loaded file with a real-time spectrum drawn from its audio.",
    render(panel) {
      requireFile(panel, async () => {
        const canvas = el("canvas", { style: { width: "100%", height: "200px", background: "#05060a", borderRadius: "12px" } });
        const btn = el("button", { class: "btn btn-primary btn-sm", type: "button" }, "Play with visuals");
        panel.append(canvas, el("div", { class: "row", style: { marginTop: "10px" } }, btn));
        const audio = new Audio();
        audio.src = URL.createObjectURL(state.file);
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        src.connect(analyser);
        analyser.connect(ctx.destination);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let raf = 0;
        const draw = () => {
          const c = canvas.getContext("2d");
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const rect = canvas.getBoundingClientRect();
          if (canvas.width !== Math.floor(rect.width * dpr)) { canvas.width = Math.floor(rect.width * dpr); canvas.height = Math.floor(rect.height * dpr); }
          analyser.getByteFrequencyData(data);
          c.clearRect(0, 0, canvas.width, canvas.height);
          const n = 64, bw = canvas.width / n;
          for (let i = 0; i < n; i++) {
            const v = data[Math.floor((i / n) * data.length * 0.6)] / 255;
            const bh = Math.max(2, v * canvas.height);
            c.fillStyle = `hsl(${250 - i * 2}, 80%, ${55 + v * 20}%)`;
            c.fillRect(i * bw + 2, canvas.height - bh, bw - 4, bh);
          }
          raf = requestAnimationFrame(draw);
        };
        btn.addEventListener("click", async () => {
          if (audio.paused) {
            await ctx.resume();
            await audio.play();
            btn.textContent = "Pause";
            draw();
          } else {
            audio.pause();
            btn.textContent = "Play with visuals";
            cancelAnimationFrame(raf);
          }
        });
        audio.addEventListener("ended", () => { btn.textContent = "Play with visuals"; cancelAnimationFrame(raf); });
      });
    },
  },
  {
    id: "volume", name: "Volume adjustment", icon: "volume",
    desc: "Boost or cut the level, normalise peaks and export a WAV copy.",
    render(panel) {
      requireFile(panel, async () => {
        const gain = el("input", { type: "range", min: "-24", max: "24", step: "0.5", value: "0" });
        const val = el("span", { class: "mono small", text: "0 dB" });
        gain.addEventListener("input", () => { val.textContent = `${gain.value} dB`; });
        const norm = el("button", { class: "btn btn-sm", type: "button" }, "Normalise to −1 dB");
        const out = el("button", { class: "btn btn-primary btn-sm", type: "button" }, "Export WAV");
        panel.append(
          el("div", { class: "card" },
            el("div", { class: "label", text: "Gain" }),
            el("div", { class: "row" }, gain, val),
            el("div", { class: "row wrap", style: { marginTop: "14px" } }, norm, out),
            el("p", { class: "hint", style: { marginTop: "10px" }, text: "Boosting can clip. Normalise sets the loudest peak to −1 dBFS before export." }),
          ),
        );
        norm.addEventListener("click", async () => {
          const audio = await ensureAudio();
          const peak = peakDb([audio.getChannelData(0)], 0, audio.length);
          if (!Number.isFinite(peak)) return;
          gain.value = String(clamp(-1 - peak, -24, 24));
          val.textContent = `${Number(gain.value).toFixed(1)} dB`;
        });
        out.addEventListener("click", async () => {
          const audio = await ensureAudio();
          const { channels, sampleRate } = processChannels(cloneChannels(audio), audio.sampleRate, { gain: 10 ** (Number(gain.value) / 20) });
          exportWav(channels, sampleRate, safeName(state.file.name, "-volume.wav"));
        });
      });
    },
  },
  {
    id: "trim", name: "Trim audio", icon: "scissors",
    desc: "Cut a section out of the file and export it as WAV.",
    render(panel) {
      requireFile(panel, async () => {
        const dur = state.info.duration || 0;
        const start = el("input", { class: "input", type: "text", value: "0:00", "aria-label": "Start time" });
        const end = el("input", { class: "input", type: "text", value: fmtTime(dur), "aria-label": "End time" });
        const out = el("button", { class: "btn btn-primary btn-sm", type: "button" }, "Trim & export");
        panel.append(el("div", { class: "card" },
          el("div", { class: "grid grid-2" },
            el("div", { class: "field" }, el("label", { text: "Start (m:ss)" }), start),
            el("div", { class: "field" }, el("label", { text: "End (m:ss)" }), end),
          ),
          el("p", { class: "hint", text: `File duration: ${fmtTime(dur)}. Precision is limited by the browser's decoder, not by the player.` }),
          out,
        ));
        out.addEventListener("click", async () => {
          const audio = await ensureAudio();
          const s = toSec(start.value) ?? 0;
          const e = toSec(end.value) ?? audio.duration;
          if (e <= s) { toast("End time must be after the start time", { type: "error" }); return; }
          const channels = cloneChannels(audio, s * audio.sampleRate, e * audio.sampleRate);
          exportWav(channels, audio.sampleRate, safeName(state.file.name, `-trim-${Math.round(s)}s.wav`));
        });
      });
    },
  },
  {
    id: "split", name: "Split audio", icon: "grid",
    desc: "Split the file into equal parts and download each one.",
    render(panel) {
      requireFile(panel, async () => {
        const parts = el("input", { class: "input", type: "number", min: "2", max: "20", value: "2", "aria-label": "Number of parts" });
        const out = el("button", { class: "btn btn-primary btn-sm", type: "button" }, "Split & download");
        panel.append(el("div", { class: "card" },
          el("div", { class: "field" }, el("label", { text: "Number of parts" }), parts),
          el("p", { class: "hint", text: "Each part is exported as a separate WAV file. Your browser may ask before downloading several files." }),
          out,
        ));
        out.addEventListener("click", async () => {
          const n = clamp(Number(parts.value) || 2, 2, 20);
          const audio = await ensureAudio();
          const per = audio.length / n;
          for (let i = 0; i < n; i++) {
            const channels = cloneChannels(audio, i * per, (i + 1) * per);
            const blob = encodeWav(channels, audio.sampleRate);
            downloadBlob(blob, safeName(state.file.name, `-part${i + 1}.wav`));
            await new Promise((r) => setTimeout(r, 400));
          }
          toast(`Exported ${n} parts`, { type: "ok" });
        });
      });
    },
  },
  {
    id: "silence", name: "Silence detection", icon: "mic",
    desc: "Find quiet passages so you can trim or split around them.",
    render(panel) {
      requireFile(panel, async () => {
        const th = el("input", { type: "range", min: "-60", max: "-20", step: "1", value: "-40" });
        const thVal = el("span", { class: "mono small", text: "-40 dB" });
        th.addEventListener("input", () => { thVal.textContent = `${th.value} dB`; });
        const run = el("button", { class: "btn btn-primary btn-sm", type: "button" }, "Detect silence");
        const out = el("div", { style: { marginTop: "12px" } });
        panel.append(el("div", { class: "card" },
          el("div", { class: "label", text: "Silence threshold" }),
          el("div", { class: "row" }, th, thVal),
          el("div", { style: { marginTop: "12px" } }, run),
          out,
        ));
        run.addEventListener("click", async () => {
          out.innerHTML = "";
          out.append(el("p", { class: "hint", text: "Analysing…" }));
          const audio = await ensureAudio();
          const regions = detectSilence([...Array(audio.numberOfChannels).keys()].map((c) => audio.getChannelData(c)), audio.sampleRate, { thresholdDb: Number(th.value) });
          out.innerHTML = "";
          if (!regions.length) { out.append(el("p", { class: "hint", text: "No silent region longer than 0.6 s was found at this threshold." })); return; }
          out.append(infoTable(regions.slice(0, 40).map((r, i) => [`#${i + 1}`, `${fmtTime(r.start)} → ${fmtTime(r.end)} (${r.duration.toFixed(2)} s)`])));
          out.append(el("p", { class: "hint", text: `${regions.length} silent region(s) found. Use Trim to cut around them.` }));
        });
      });
    },
  },
  {
    id: "speed", name: "Speed editor", icon: "speed",
    desc: "Change playback speed permanently and export the result.",
    render(panel) {
      requireFile(panel, async () => {
        const sp = el("input", { type: "range", min: "0.5", max: "2", step: "0.05", value: "1" });
        const val = el("span", { class: "mono small", text: "1.00×" });
        sp.addEventListener("input", () => { val.textContent = `${Number(sp.value).toFixed(2)}×`; });
        const out = el("button", { class: "btn btn-primary btn-sm", type: "button" }, "Export WAV");
        panel.append(el("div", { class: "card" },
          el("div", { class: "label", text: "Speed" }),
          el("div", { class: "row" }, sp, val),
          el("p", { class: "hint", style: { marginTop: "8px" }, text: "This resamples the audio, so pitch changes with speed (like a tape). For pitch-preserved playback use the player's speed control instead." }),
          el("div", { style: { marginTop: "12px" } }, out),
        ));
        out.addEventListener("click", async () => {
          const audio = await ensureAudio();
          const { channels, sampleRate } = processChannels(cloneChannels(audio), audio.sampleRate, { speed: Number(sp.value) });
          exportWav(channels, sampleRate, safeName(state.file.name, `-${Number(sp.value).toFixed(2)}x.wav`));
        });
      });
    },
  },
  {
    id: "fade", name: "Fade in / out", icon: "sliders",
    desc: "Add smooth fades at the start and end of the track.",
    render(panel) {
      requireFile(panel, async () => {
        const fin = el("input", { type: "range", min: "0", max: "10", step: "0.1", value: "2" });
        const fout = el("input", { type: "range", min: "0", max: "10", step: "0.1", value: "3" });
        const a = el("span", { class: "mono small", text: "2.0 s" });
        const b = el("span", { class: "mono small", text: "3.0 s" });
        fin.addEventListener("input", () => { a.textContent = `${Number(fin.value).toFixed(1)} s`; });
        fout.addEventListener("input", () => { b.textContent = `${Number(fout.value).toFixed(1)} s`; });
        const out = el("button", { class: "btn btn-primary btn-sm", type: "button" }, "Apply & export");
        panel.append(el("div", { class: "card" },
          el("div", { class: "grid grid-2" },
            el("div", {}, el("div", { class: "label", text: "Fade in" }), el("div", { class: "row" }, fin, a)),
            el("div", {}, el("div", { class: "label", text: "Fade out" }), el("div", { class: "row" }, fout, b)),
          ),
          el("div", { style: { marginTop: "14px" } }, out),
        ));
        out.addEventListener("click", async () => {
          const audio = await ensureAudio();
          const { channels, sampleRate } = processChannels(cloneChannels(audio), audio.sampleRate, { fadeIn: Number(fin.value), fadeOut: Number(fout.value) });
          exportWav(channels, sampleRate, safeName(state.file.name, "-faded.wav"));
        });
      });
    },
  },
  {
    id: "convert", name: "Format conversion", icon: "refresh",
    desc: "Convert anything the browser can decode into a standard WAV file.",
    render(panel) {
      requireFile(panel, async () => {
        const out = el("button", { class: "btn btn-primary btn-sm", type: "button" }, "Convert to WAV");
        panel.append(el("div", { class: "card" },
          el("p", { class: "small muted", text: "Browsers can decode many formats but only encode a few. WavePlay writes uncompressed 16-bit PCM WAV — universally supported and lossless from the decoded audio. MP3/OGG encoding is not available without a large encoder library, so it is not offered." }),
          out,
          el("p", { class: "hint", style: { marginTop: "10px" }, text: `Current file: ${state.file.name}` }),
        ));
        out.addEventListener("click", async () => {
          const audio = await ensureAudio();
          exportWav(cloneChannels(audio), audio.sampleRate, safeName(state.file.name, ".wav"));
        });
      });
    },
  },
  {
    id: "size", name: "Size estimator", icon: "download",
    desc: "Estimate encoded file size from duration and bitrate.",
    render(panel) {
      const dur = el("input", { class: "input", type: "text", value: state.info ? fmtTime(state.info.duration) : "3:30", "aria-label": "Duration" });
      const kbps = el("input", { class: "input", type: "number", min: "32", max: "1411", value: "192", "aria-label": "Bitrate in kbps" });
      const out = el("div", { class: "stack" });
      const calc = () => {
        const secs = toSec(dur.value) || 0;
        const kb = Number(kbps.value) || 0;
        out.innerHTML = "";
        out.append(infoTable([
          ["Duration", fmtTime(secs)],
          ["Bitrate", `${kb} kbps`],
          ["Estimated size", fmtBytes(estimateBytes(secs, kb))],
          ["Per minute", fmtBytes(estimateBytes(60, kb))],
        ]));
      };
      panel.append(el("div", { class: "card" },
        el("div", { class: "grid grid-2" },
          el("div", { class: "field" }, el("label", { text: "Duration (m:ss)" }), dur),
          el("div", { class: "field" }, el("label", { text: "Bitrate (kbps)" }), kbps),
        ),
        el("button", { class: "btn btn-sm", type: "button", onclick: calc }, "Calculate"),
        out,
        el("p", { class: "hint", text: "Estimates exclude container overhead and metadata." }),
      ));
      calc();
    },
  },
  {
    id: "duration", name: "Duration calculator", icon: "clock",
    desc: "Work out duration from size and bitrate, or read it from a file.",
    render(panel) {
      const size = el("input", { class: "input", type: "number", min: "1", value: "5", "aria-label": "Size in MB" });
      const kbps = el("input", { class: "input", type: "number", min: "32", max: "1411", value: "192", "aria-label": "Bitrate" });
      const out = el("div", {});
      panel.append(el("div", { class: "card" },
        el("div", { class: "grid grid-2" },
          el("div", { class: "field" }, el("label", { text: "File size (MB)" }), size),
          el("div", { class: "field" }, el("label", { text: "Bitrate (kbps)" }), kbps),
        ),
        el("button", {
          class: "btn btn-sm", type: "button",
          onclick: () => {
            const seconds = ((Number(size.value) || 0) * 8 * 1024 * 1024) / ((Number(kbps.value) || 1) * 1000);
            out.innerHTML = "";
            out.append(infoTable([["Estimated duration", fmtTime(seconds)], ["In seconds", `${seconds.toFixed(1)} s`]]));
          },
        }, "Calculate"),
        out,
        el("p", { class: "hint", text: "Approximate — real files include headers and variable bitrate sections." }),
      ));
    },
  },
  {
    id: "editor", name: "Metadata editor", icon: "edit",
    desc: "Edit ID3 tags on an MP3 and download the updated file.",
    render(panel) {
      requireFile(panel, async () => {
        const isMp3 = /\.mp3$/i.test(state.file.name) || state.file.type === "audio/mpeg";
        const t = state.tags || {};
        const mk = (label, value, key) => {
          const input = el("input", { class: "input", value: value || "", "data-tag": key, "aria-label": label });
          return el("div", { class: "field" }, el("label", { text: label }), input);
        };
        const out = el("button", { class: "btn btn-primary btn-sm", type: "button", disabled: isMp3 ? null : "disabled" }, "Save tags & download MP3");
        panel.append(el("div", { class: "card" },
          isMp3 ? null : el("div", { class: "notice", style: { marginBottom: "12px" } }, el("span", { html: icon("alert") }), el("div", {}, el("strong", { text: "MP3 only" }), el("span", { text: "Writing tags is implemented for MP3 (ID3v2.3). Other containers are read-only here." }))),
          el("div", { class: "grid grid-2" },
            mk("Title", t.title, "title"), mk("Artist", t.artist, "artist"),
            mk("Album", t.album, "album"), mk("Genre", t.genre, "genre"),
            mk("Track", t.track, "track"), mk("Year", t.year, "year"),
          ),
          out,
        ));
        out.addEventListener("click", async () => {
          const tags = {};
          $$("[data-tag]", panel).forEach((n) => { tags[n.dataset.tag] = n.value; });
          const buf = await ensureBuffer();
          const blob = writeId3v23(new Uint8Array(buf), tags);
          downloadBlob(blob, safeName(state.file.name, "-tagged.mp3"));
          toast("Saved with new tags", { type: "ok" });
        });
      });
    },
  },
  {
    id: "ab", name: "A–B comparison", icon: "headphones",
    desc: "Load two files and switch between them instantly.",
    render(panel) {
      const wrap = el("div", { class: "ab-grid" });
      const makePlayer = (label, which) => {
        const card = el("div", { class: "card" });
        const audio = el("audio", { controls: "", style: { width: "100%" }, preload: "metadata" });
        const picker = filePicker((f) => {
          audio.src = URL.createObjectURL(f);
          card.querySelector(".ab-name").textContent = f.name;
        }, { label: `Choose ${label} file` });
        card.append(el("div", { class: "label", text: label }), el("div", { class: "ab-name small", text: "No file" }), picker.zone, picker.input, audio);
        return card;
      };
      wrap.append(makePlayer("Track A", "a"), makePlayer("Track B", "b"));
      panel.append(wrap, el("p", { class: "hint", style: { marginTop: "10px" }, text: "Each player is independent — pause one before starting the other for a clean comparison." }));
    },
  },
  {
    id: "playlist", name: "Playlist generator", icon: "list",
    desc: "Turn a selection of files into an M3U playlist file.",
    render(panel) {
      const list = el("div", { class: "stack" });
      const files = [];
      const renderList = () => {
        list.innerHTML = "";
        if (!files.length) { list.append(el("p", { class: "hint", text: "No files selected yet." })); return; }
        files.forEach((f, i) => list.append(el("div", { class: "row-between" }, el("span", { class: "small", text: `${i + 1}. ${f.name}` }), el("button", { class: "icon-btn sm", type: "button", onclick: () => { files.splice(i, 1); renderList(); }, html: icon("x", "ico-sm") }))));
      };
      const picker = filePicker((f) => { files.push(f); renderList(); }, { label: "Add audio files (you can add more than one at a time)" });
      picker.input.multiple = true;
      picker.input.addEventListener("change", () => {
        for (const f of picker.input.files) files.push(f);
        renderList();
      });
      const name = el("input", { class: "input", value: "WavePlay playlist", "aria-label": "Playlist name" });
      panel.append(el("div", { class: "card" },
        picker.zone, picker.input, list,
        el("div", { class: "field", style: { marginTop: "14px" } }, el("label", { text: "Playlist name" }), name),
        el("button", {
          class: "btn btn-primary btn-sm", type: "button",
          onclick: () => {
            if (!files.length) { toast("Add at least one file", { type: "error" }); return; }
            const lines = ["#EXTM3U", `#PLAYLIST:${name.value}`];
            for (const f of files) lines.push(`#EXTINF:-1,${f.name}`, f.name);
            downloadBlob(new Blob([lines.join("\n")], { type: "audio/x-mpegurl" }), safeName(name.value, ".m3u"));
            toast("M3U playlist downloaded", { type: "ok" });
          },
        }, "Download M3U"),
        el("p", { class: "hint", text: "M3U stores file names, not audio data. Keep the playlist next to the files so your player can find them." }),
      ));
      renderList();
    },
  },
];

function toSec(v) {
  if (!v) return null;
  const parts = String(v).trim().split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return null;
  return parts.reduce((a, n) => a * 60 + n, 0);
}

/* ------------------------------ page wiring ------------------------------ */

let activeId = "info";

function renderActive() {
  const panel = $("#toolPanel");
  if (!panel) return;
  panel.innerHTML = "";
  const tool = TOOLS.find((t) => t.id === activeId) || TOOLS[0];
  panel.append(
    el("div", { class: "tool-head" }, el("h2", { text: tool.name }), el("p", { text: tool.desc })),
  );
  tool.render(panel);
}

function rerender() { renderActive(); }

function boot() {
  injectSprite();
  hydrateIcons();
  paintFileBar();

  const nav = $("#toolsNav");
  for (const t of TOOLS) {
    nav.append(el("button", { type: "button", "data-tool": t.id, class: t.id === activeId ? "active" : "" },
      el("span", { html: icon(t.icon, "ico-sm") }), t.name));
  }
  nav.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-tool]");
    if (!b) return;
    activeId = b.dataset.tool;
    $$("[data-tool]", nav).forEach((x) => x.classList.toggle("active", x === b));
    renderActive();
  });

  const picker = filePicker((f) => { setFile(f).then(renderActive); }, { label: "Choose an audio file" });
  const host = $("#toolsPicker");
  if (host) { host.append(picker.zone, picker.input); }

  renderActive();
}

if (new URLSearchParams(location.search).get("embed") === "1") {
  document.body.classList.add("embedded");
}

boot();
