// WavePlay — first-launch community gate.
// WavePlay is 100% browser-only, so real Telegram membership cannot be verified
// without a backend or a Telegram bot. The gate is an honest, configurable,
// user-confirmed step — it never claims to verify membership.
import { el, $ } from "../core/dom.js";
import { settings, setSetting } from "../core/settings.js";
import { icon } from "../ui/icons.js";
import { iconUrl, page } from "../core/paths.js";

export const GATE_CONFIG = {
  enabled: true,                       // set false to remove the gate entirely
  policy: "user-confirmed",            // "user-confirmed" | "off"
  telegramUrl: "https://t.me/Process_killed",
  githubUrl: "https://github.com/process-killed",
  title: "Join the WavePlay Community",
  body: "Join our Telegram community to receive updates, report bugs, share feedback and discover new features.",
};

export function gateRequired() {
  if (!GATE_CONFIG.enabled || GATE_CONFIG.policy === "off") return false;
  if (settings.gateEnabled === false) return false;
  return !settings.gateAccepted;
}

export function showGate() {
  if (!gateRequired()) return false;
  if ($("#wpGate")) return true;

  const joinBtn = el("a", {
    class: "btn btn-primary btn-lg btn-block",
    href: GATE_CONFIG.telegramUrl,
    target: "_blank",
    rel: "noopener noreferrer",
    html: `${icon("telegram")} Join Telegram Channel`,
  });
  joinBtn.addEventListener("click", () => {
    setSetting("gateJoined", true);
    contBtn.classList.add("btn-primary");
    note.textContent = "Thanks! Tap “I've joined — continue” to start using WavePlay.";
  });

  const contBtn = el("button", {
    class: "btn btn-lg btn-block", type: "button",
    onclick: () => {
      setSetting("gateAccepted", true);
      overlay.remove();
      document.body.classList.remove("no-scroll");
    },
  }, "I've joined — continue");

  const supportBtn = el("a", {
    class: "btn btn-ghost btn-block",
    href: page("support/"),
  }, "Contact support");

  const note = el("p", { class: "gate-note" },
    el("strong", { text: "How this works: " }),
    "WavePlay runs entirely in your browser with no backend, so it cannot check whether you actually joined. ",
    "The continue button is your own confirmation, not verified membership. ",
    "No Telegram login, password or account access is ever requested.",
  );

  const overlay = el("div", { class: "gate", id: "wpGate", role: "dialog", "aria-modal": "true", "aria-labelledby": "gateTitle" },
    el("div", { class: "gate-card" },
      el("img", { class: "gate-logo", src: iconUrl("icon-192.png"), alt: "WavePlay", width: "62", height: "62" }),
      el("h2", { id: "gateTitle", text: GATE_CONFIG.title }),
      el("p", { text: GATE_CONFIG.body }),
      el("div", { class: "gate-actions" }, joinBtn, contBtn, supportBtn),
      note,
    ),
  );

  document.body.append(overlay);
  document.body.classList.add("no-scroll");
  return true;
}

export function initGate() {
  // Only the app shell shows the gate; shared /play and /embed pages never block.
  if (document.body.dataset.gate === "off") return;
  showGate();
}
