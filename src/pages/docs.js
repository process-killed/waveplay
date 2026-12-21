// WavePlay — developer docs page: live demos, copy buttons, TOC and filtering.
const SAMPLE = new URL("../assets/audio/waveplay-sample.wav", location.href).href;
const EMBED = new URL("../embed/", location.href).href;

/* ---------- live demo iframes ---------- */
function demoUrl(extra) {
  const params = new URLSearchParams(extra);
  if (!params.has("url") && !params.has("urls")) params.set("url", SAMPLE);
  return `${EMBED}?${params.toString()}`;
}

for (const frame of document.querySelectorAll(".demo-frame[data-demo]")) {
  frame.src = demoUrl(frame.dataset.demo);
}

for (const link of document.querySelectorAll("[data-open-demo]")) {
  link.href = demoUrl(link.dataset.openDemo);
  link.target = "_blank";
  link.rel = "noopener";
}

/* ---------- copy buttons ---------- */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch { return false; }
  }
}

for (const btn of document.querySelectorAll("[data-copy]")) {
  btn.addEventListener("click", async () => {
    const code = btn.parentElement.querySelector("code");
    if (!code) return;
    const ok = await copyText(code.textContent);
    const old = btn.textContent;
    btn.textContent = ok ? "✓ Copied" : "Press Ctrl+C";
    btn.classList.toggle("ok", ok);
    setTimeout(() => { btn.textContent = old; btn.classList.remove("ok"); }, 1600);
  });
}

/* ---------- table of contents scroll-spy ---------- */
const tocLinks = Array.from(document.querySelectorAll("#docToc a"));
const sections = tocLinks
  .map((a) => document.getElementById(a.getAttribute("href").slice(1)))
  .filter(Boolean);

if ("IntersectionObserver" in window) {
  const spy = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      tocLinks.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#${entry.target.id}`));
    }
  }, { rootMargin: "-15% 0px -70% 0px", threshold: 0 });
  sections.forEach((s) => spy.observe(s));
}

/* ---------- parameter filter ---------- */
const search = document.getElementById("docSearch");
const tables = Array.from(document.querySelectorAll(".param-table"));
const headings = Array.from(document.querySelectorAll(".docs-body h3"));

function filterTables(query) {
  const q = query.trim().toLowerCase();
  let shown = 0;
  for (const table of tables) {
    let visible = 0;
    for (const row of table.querySelectorAll("tbody tr")) {
      const match = !q || row.textContent.toLowerCase().includes(q);
      row.hidden = !match;
      if (match) visible++;
    }
    table.hidden = visible === 0;
    shown += visible;
  }
  // hide the little "Source / Layout / Playback" headings when their table is empty
  for (const h of headings) {
    const next = h.nextElementSibling;
    if (next && next.classList.contains("param-table")) h.hidden = next.hidden;
  }
  document.body.classList.toggle("docs-filtering", !!q);
  return shown;
}

if (search) {
  search.addEventListener("input", () => filterTables(search.value));
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "/" && document.activeElement !== search) {
      ev.preventDefault();
      search.focus();
      search.select();
    }
    if (ev.key === "Escape" && document.activeElement === search) {
      search.value = "";
      filterTables("");
      search.blur();
    }
  });
}

/* ---------- smooth anchor offset for the sticky header ---------- */
document.addEventListener("click", (ev) => {
  const a = ev.target.closest('a[href^="#"]');
  if (!a) return;
  const id = a.getAttribute("href").slice(1);
  const target = document.getElementById(id);
  if (!target) return;
  ev.preventDefault();
  const top = target.getBoundingClientRect().top + window.scrollY - 74;
  window.scrollTo({ top, behavior: "smooth" });
  history.replaceState(null, "", `#${id}`);
});
