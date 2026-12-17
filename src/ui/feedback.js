// WavePlay — toasts, modals, confirm/prompt dialogs.
import { el } from "../core/dom.js";
import { icon, injectSprite } from "./icons.js";

function toastRoot() {
  let root = document.getElementById("toasts");
  if (!root) {
    root = el("div", { id: "toasts", role: "status", "aria-live": "polite" });
    document.body.append(root);
  }
  return root;
}

const MAX_TOASTS = 3;

export function toast(message, { type = "info", timeout = 4200, action = null } = {}) {
  injectSprite();
  const root = toastRoot();
  // collapse duplicates instead of stacking the same message
  for (const existing of Array.from(root.children)) {
    if (existing.dataset.msg === message) existing.remove();
  }
  while (root.children.length >= MAX_TOASTS) root.firstElementChild.remove();
  const ico = type === "error" ? "alert" : type === "ok" ? "check" : "info";
  const node = el("div", { class: `toast ${type}`, role: "status", "data-msg": message },
    el("span", { html: icon(ico) }),
    el("span", { class: "grow", text: message }),
  );
  if (action && action.label) {
    node.append(el("button", {
      class: "toast-action",
      type: "button",
      onclick: () => { action.onClick && action.onClick(); remove(); },
    }, action.label));
  }
  root.append(node);
  const remove = () => {
    node.classList.add("out");
    setTimeout(() => node.remove(), 220);
  };
  if (timeout > 0) setTimeout(remove, timeout);
  return { close: remove, node };
}

let openModals = 0;

export function closeModal(node) {
  if (!node) return;
  node.remove();
  openModals = Math.max(0, openModals - 1);
  if (!openModals) document.body.classList.remove("no-scroll");
}

export function modal({ title, body, actions = [], wide = false, onClose = null, dismissible = true }) {
  injectSprite();
  const content = el("div", { class: "modal" + (wide ? " wide" : ""), role: "dialog", "aria-modal": "true", "aria-label": title || "Dialog" });
  if (title) content.append(el("h2", { text: title }));
  const bodyNode = el("div", { class: "modal-body" });
  if (typeof body === "string") bodyNode.innerHTML = body;
  else if (body) bodyNode.append(body);
  content.append(bodyNode);

  const footer = el("div", { class: "modal-actions" });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey);
    closeModal(backdrop);
    onClose && onClose();
  };
  for (const a of actions) {
    footer.append(el("button", {
      class: `btn ${a.kind === "primary" ? "btn-primary" : a.kind === "danger" ? "btn-danger" : a.kind === "ghost" ? "btn-ghost" : ""}`,
      type: "button",
      onclick: async () => {
        const keep = a.onClick ? await a.onClick(close, content) : false;
        if (!keep) close();
      },
    }, a.label));
  }
  if (actions.length) content.append(footer);

  const backdrop = el("div", { class: "modal-backdrop" }, content);
  backdrop.addEventListener("click", (ev) => {
    if (dismissible && ev.target === backdrop) close();
  });
  const onKey = (ev) => {
    if (ev.key === "Escape" && dismissible) { ev.stopPropagation(); close(); }
  };
  document.addEventListener("keydown", onKey);
  document.body.append(backdrop);
  document.body.classList.add("no-scroll");
  openModals++;
  setTimeout(() => {
    const focusable = content.querySelector("input, textarea, select, button.btn-primary, button");
    focusable && focusable.focus();
  }, 40);
  return { close, node: content, body: bodyNode };
}

export function confirmDialog({ title = "Are you sure?", message = "", confirmLabel = "Confirm", danger = true } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const m = modal({
      title,
      body: el("p", { class: "muted", text: message }),
      actions: [
        { label: "Cancel", kind: "ghost", onClick: () => done(false) },
        { label: confirmLabel, kind: danger ? "danger" : "primary", onClick: () => done(true) },
      ],
      onClose: () => done(false),
    });
    return m;
  });
}

export function promptDialog({ title = "Rename", label = "Name", value = "", placeholder = "", confirmLabel = "Save" } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const input = el("input", { class: "input", value, placeholder, type: "text" });
    const body = el("div", {},
      el("div", { class: "field" }, el("label", { text: label }), input),
    );
    const m = modal({
      title,
      body,
      actions: [
        { label: "Cancel", kind: "ghost", onClick: () => done(null) },
        { label: confirmLabel, kind: "primary", onClick: () => done(input.value.trim() || null) },
      ],
      onClose: () => done(null),
    });
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        done(input.value.trim() || null);
        m.close();
      }
    });
  });
}

/** Error panel with troubleshooting + retry / edit actions. */
export function errorPanel(error, { onRetry = null, onEdit = null, onHelp = null, onOpen = null, onLocal = null } = {}) {
  injectSprite();
  const body = el("div", { class: "stack" },
    el("div", { class: "notice error" },
      el("span", { html: icon("alert") }),
      el("div", {},
        el("strong", { text: error.title || "Something went wrong" }),
        el("span", { text: error.hint || "" }),
      ),
    ),
  );
  if (error.code === "cors") {
    body.append(el("p", { class: "small muted", text: "CORS is a browser security rule: the audio host must send an Access-Control-Allow-Origin header before this page can read metadata or run the equalizer. Playback itself often still works." }));
  }
  body.append(el("p", { class: "small muted" },
    "Still stuck? ", el("a", { href: "help/#errors", text: "Read the troubleshooting guide" }), "."));
  if (error.code === "unsupported") {
    body.append(el("p", { class: "small muted", text: "If the file plays in a browser tab but not here, the host is probably blocking cross-site media. Downloading it and adding it to your library always works." }));
  }
  const actions = [{ label: "Close", kind: "ghost" }];
  if (onLocal) actions.unshift({ label: "Add local file", onClick: () => { onLocal(); return false; } });
  if (onOpen) actions.unshift({ label: "Open link", onClick: () => { onOpen(); return false; } });
  if (onHelp) actions.unshift({ label: "Help", onClick: () => { onHelp(); return true; } });
  if (onEdit) actions.unshift({ label: "Edit link", onClick: () => { onEdit(); return false; } });
  if (onRetry) actions.unshift({ label: "Retry", kind: "primary", onClick: () => { onRetry(); return false; } });
  return modal({ title: error.title || "Playback error", body, actions });
}
