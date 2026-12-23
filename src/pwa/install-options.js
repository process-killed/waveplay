// WavePlay — "get the app" chooser: native APK or PWA, side by side.
import { el } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { modal, toast } from "../ui/feedback.js";
import { APP_CONFIG, hasApk } from "../core/app-config.js";
import { canInstall, promptInstall, isStandalone } from "./pwa.js";

const isAndroid = /android/i.test(navigator.userAgent);
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function apkCard() {
  const card = el("div", { class: "install-card" });
  card.append(
    el("div", { class: "install-icon", html: icon("download") }),
    el("div", { class: "install-body" },
      el("strong", { text: "Android app (APK)" }),
      el("p", { text: "A real app icon, works offline, and files you pick are remembered — you won't be asked to choose them again." }),
      el("div", { class: "row wrap", style: { gap: "8px", marginTop: "10px" } },
        el("a", {
          class: "btn btn-sm btn-primary", href: APP_CONFIG.apkUrl, download: "", rel: "noopener",
          onclick: () => toast("Downloading the APK — open it to install", { type: "ok" }),
        }, "Download APK"),
        el("button", { class: "btn btn-sm btn-ghost", type: "button", onclick: () => showApkHelp() }, "How to install"),
      ),
      el("p", { class: "hint", style: { marginTop: "8px" },
        text: `Version ${APP_CONFIG.androidVersion} · ${APP_CONFIG.androidSize} · Android ${APP_CONFIG.androidMinSdk}+ · no ads, no tracking, no permissions beyond file access you grant.` }),
    ),
  );
  return card;
}

function pwaCard() {
  const card = el("div", { class: "install-card" });
  const body = el("div", { class: "install-body" },
    el("strong", { text: "Install as PWA" }),
    el("p", { text: "Adds WavePlay to your home screen straight from this browser. Nothing to download, updates itself." }),
  );
  const actions = el("div", { class: "row wrap", style: { gap: "8px", marginTop: "10px" } });
  if (isStandalone()) {
    actions.append(el("span", { class: "badge badge-accent", text: "Already installed" }));
  } else if (canInstall()) {
    actions.append(el("button", {
      class: "btn btn-sm btn-primary", type: "button",
      onclick: async () => { const ok = await promptInstall(); if (ok) toast("Installing WavePlay…", { type: "ok" }); },
    }, "Install app"));
  } else {
    actions.append(el("button", {
      class: "btn btn-sm", type: "button",
      onclick: () => showPwaHelp(),
    }, isIOS ? "Add to Home Screen" : "How to install"));
  }
  body.append(actions);
  card.append(el("div", { class: "install-icon", html: icon("install") }), body);
  return card;
}

export function openInstallOptions() {
  const body = el("div", { class: "stack", style: { gap: "12px" } },
    el("p", { class: "small muted", style: { margin: "0" },
      text: "Two ways to keep WavePlay on your phone. Both are free, both play your files locally." }),
    hasApk() ? apkCard() : null,
    pwaCard(),
    el("p", { class: "hint", style: { margin: "2px 0 0" },
      text: isIOS
        ? "On iPhone the browser install is the only option — Apple does not allow APK files."
        : "The APK and the PWA use the same code and the same local library format." }),
  );
  modal({
    title: "Take WavePlay everywhere",
    body,
    actions: [{ label: "Close", kind: "ghost" }],
  });
}

export function showApkHelp() {
  modal({
    title: "Install the WavePlay APK",
    body: el("div", { class: "prose", style: { margin: 0 } },
      el("ol", {},
        el("li", { text: "Tap Download APK. If your browser warns about this type of file, choose “Download anyway”." }),
        el("li", { text: "Open the downloaded file from your notifications or the Files app." }),
        el("li", { text: "Android asks to allow installs from this source — allow it once for your browser." }),
        el("li", { text: "Tap Install. Play Protect may say the app is unknown; choose “Install anyway” (it is not from the Play Store)." }),
        el("li", { text: "Open WavePlay and pick your music once. The app keeps a reference to those files, so it will not ask again." }),
      ),
      el("p", { class: "hint", text: "The APK requests no storage or microphone permission. File access is granted per folder by you, through Android's own picker." }),
    ),
    actions: [
      { label: "Download", kind: "primary", onClick: () => { window.open(APP_CONFIG.apkUrl, "_blank", "noopener"); return true; } },
      { label: "Close", kind: "ghost" },
    ],
  });
}

export function showPwaHelp() {
  const steps = isIOS
    ? ["Open WavePlay in Safari.", "Tap the Share button.", "Choose “Add to Home Screen”.", "Tap Add — WavePlay appears like an app."]
    : isAndroid
      ? ["Open WavePlay in Chrome.", "Tap the ⋮ menu.", "Choose “Install app” or “Add to Home screen”.", "Confirm."]
      : ["Open WavePlay in Chrome or Edge.", "Click the install icon in the address bar.", "Or open the ⋮ menu → “Install WavePlay”."];
  modal({
    title: "Install WavePlay",
    body: el("div", { class: "prose", style: { margin: 0 } },
      el("ol", {}, ...steps.map((t) => el("li", { text: t }))),
      el("p", { class: "hint", text: "Once installed it opens without browser chrome and works offline." }),
    ),
    actions: [{ label: "Got it", kind: "primary" }],
  });
}
