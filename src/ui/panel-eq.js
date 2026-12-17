// WavePlay — equalizer panel (5/10/15 band, presets, preamp, balance, mono).
import { $, $$, el } from "../core/dom.js";
import { settings, setSetting, updateSettings } from "../core/settings.js";
import { player, engine } from "../player/player.js";
import { PRESETS, gainsForPreset, ensureBands } from "../audio/eq.js";
import { bandFrequencies } from "../audio/engine.js";
import { icon } from "./icons.js";
import { toast, promptDialog, confirmDialog } from "./feedback.js";

const fmtFreq = (f) => (f >= 1000 ? `${Math.round(f / 100) / 10}k` : String(f));

export function bands() {
  const count = settings.eqBandCount || 10;
  if (!Array.isArray(settings.eqBands) || settings.eqBands.length !== count) {
    settings.eqBands = gainsForPreset(settings.eqPreset || "flat", count);
  }
  return settings.eqBands;
}

export function renderEqualizer() {
  const wrap = $("#eqBands");
  if (!wrap) return;
  const count = settings.eqBandCount || 10;
  const gains = bands();
  const freqs = bandFrequencies(count);
  wrap.innerHTML = "";
  freqs.forEach((f, i) => {
    const input = el("input", {
      type: "range", min: "-12", max: "12", step: "0.5", value: String(gains[i] ?? 0),
      "aria-label": `${fmtFreq(f)} hertz gain`, "data-eq-band": String(i),
    });
    const val = el("div", { class: "eq-val", text: `${(gains[i] ?? 0) > 0 ? "+" : ""}${gains[i] ?? 0}` });
    input.style.setProperty("--fill", `${((gains[i] ?? 0) + 12) / 24 * 100}%`);
    input.addEventListener("input", () => {
      const v = Number(input.value);
      settings.eqBands[i] = v;
      val.textContent = `${v > 0 ? "+" : ""}${v}`;
      input.style.setProperty("--fill", `${((v + 12) / 24) * 100}%`);
      if (!settings.eqEnabled) enableEq(true);
      player.applyEqNow();
    });
    input.addEventListener("change", () => {
      setSetting("eqPreset", "custom");
      renderPresetChips();
    });
    wrap.append(el("div", { class: "eq-band" }, input, val, el("div", { class: "eq-freq", text: fmtFreq(f) })));
  });

  renderPresetChips();
  const enable = $("#eqEnable");
  if (enable) enable.setAttribute("aria-checked", settings.eqEnabled ? "true" : "false");
  const preamp = $("#eqPreamp");
  if (preamp) { preamp.value = String(settings.preamp || 0); preamp.style.setProperty("--fill", `${((settings.preamp || 0) + 12) / 24 * 100}%`); }
  const balance = $("#eqBalance");
  if (balance) { balance.value = String(settings.balance || 0); balance.style.setProperty("--fill", `${((settings.balance || 0) + 1) / 2 * 100}%`); }
  const mono = $("#eqMono");
  if (mono) mono.setAttribute("aria-checked", settings.mono ? "true" : "false");
  const cnt = $("#eqBandCount");
  if (cnt) $$("button", cnt).forEach((b) => b.classList.toggle("active", Number(b.dataset.count) === count));
}

function renderPresetChips() {
  const node = $("#eqPresets");
  if (!node) return;
  node.innerHTML = "";
  const entries = Object.entries(PRESETS).map(([id, p]) => ({ id, name: p.name }));
  for (const custom of settings.customPresets || []) entries.push({ id: `custom:${custom.name}`, name: custom.name, custom });
  for (const p of entries) {
    const chip = el("button", {
      class: `chip${settings.eqPreset === p.id ? " active" : ""}`,
      type: "button",
      "data-preset": p.id,
    }, p.name);
    node.append(chip);
  }
}

async function enableEq(on) {
  if (on && !engine.canUseFx && player.current) {
    toast("Equalizer needs a CORS-enabled source. Local files and most direct links work.", { type: "error", timeout: 6000 });
  }
  updateSettings({ eqEnabled: on });
  const enable = $("#eqEnable");
  if (enable) enable.setAttribute("aria-checked", on ? "true" : "false");
  await player.applyEqNow();
}

export function initEqualizer() {
  const cnt = $("#eqBandCount");
  if (cnt) {
    cnt.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-count]");
      if (!b) return;
      const count = Number(b.dataset.count);
      settings.eqBandCount = count;
      settings.eqBands = gainsForPreset(settings.eqPreset && !settings.eqPreset.startsWith("custom:") ? settings.eqPreset : "flat", count);
      setSetting("eqBandCount", count);
      setSetting("eqBands", settings.eqBands);
      renderEqualizer();
      player.applyEqNow();
    });
  }

  const presets = $("#eqPresets");
  if (presets) {
    presets.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-preset]");
      if (!b) return;
      const id = b.dataset.preset;
      let gains;
      if (id.startsWith("custom:")) {
        const found = (settings.customPresets || []).find((p) => `custom:${p.name}` === id);
        gains = found ? ensureBands(found.gains, settings.eqBandCount) : gainsForPreset("flat", settings.eqBandCount);
      } else {
        gains = gainsForPreset(id, settings.eqBandCount);
      }
      updateSettings({ eqPreset: id, eqBands: gains, eqEnabled: true });
      renderEqualizer();
      player.applyEqNow();
      toast(`Preset: ${b.textContent}`, { timeout: 1600 });
    });
  }

  const enable = $("#eqEnable");
  if (enable) enable.addEventListener("click", () => enableEq(!settings.eqEnabled));

  const reset = $("#eqReset");
  if (reset) reset.addEventListener("click", async () => {
    updateSettings({ eqBands: gainsForPreset("flat", settings.eqBandCount), eqPreset: "flat", preamp: 0, balance: 0, mono: false });
    renderEqualizer();
    await player.applyEqNow();
    toast("Equalizer reset", { type: "ok" });
  });

  const save = $("#eqSavePreset");
  if (save) save.addEventListener("click", async () => {
    const name = await promptDialog({ title: "Save equalizer preset", label: "Preset name", value: "My preset" });
    if (!name) return;
    const list = (settings.customPresets || []).filter((p) => p.name !== name);
    list.push({ name, gains: bands().slice(), count: settings.eqBandCount });
    setSetting("customPresets", list);
    setSetting("eqPreset", `custom:${name}`);
    renderPresetChips();
    toast(`Saved preset “${name}”`, { type: "ok" });
  });

  const delPreset = $("#eqDeletePreset");
  if (delPreset) delPreset.addEventListener("click", async () => {
    if (!settings.eqPreset || !settings.eqPreset.startsWith("custom:")) {
      toast("Select one of your saved presets first", { type: "info" });
      return;
    }
    const name = settings.eqPreset.slice(7);
    const ok = await confirmDialog({ title: `Delete preset “${name}”?`, message: "This only removes the saved preset from this browser.", confirmLabel: "Delete" });
    if (!ok) return;
    setSetting("customPresets", (settings.customPresets || []).filter((p) => p.name !== name));
    setSetting("eqPreset", "flat");
    renderEqualizer();
    toast("Preset deleted", { type: "ok" });
  });

  const preamp = $("#eqPreamp");
  if (preamp) {
    preamp.addEventListener("input", () => {
      const v = Number(preamp.value);
      preamp.style.setProperty("--fill", `${((v + 12) / 24) * 100}%`);
      setSetting("preamp", v);
      player.applyEqNow();
    });
  }
  const balance = $("#eqBalance");
  if (balance) {
    balance.addEventListener("input", () => {
      const v = Number(balance.value);
      balance.style.setProperty("--fill", `${((v + 1) / 2) * 100}%`);
      setSetting("balance", v);
      if (settings.eqEnabled) player.applyEqNow();
      else engine.setBalance(v);
    });
  }
  const mono = $("#eqMono");
  if (mono) mono.addEventListener("click", () => {
    const v = !settings.mono;
    setSetting("mono", v);
    mono.setAttribute("aria-checked", v ? "true" : "false");
    if (settings.eqEnabled) player.applyEqNow(); else engine.setMono(v);
  });

  player.addEventListener("fx-changed", (e) => {
    const note = $("#eqCorsNote");
    if (!note) return;
    const ok = e.detail && e.detail.canUseFx;
    note.hidden = !!ok;
  });
  renderEqualizer();
}
