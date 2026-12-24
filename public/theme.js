// ============================================================
// Youth Ladder Zambia: theme.js   (loaded FIRST in <head>, so the page never flashes light)
// Light = the cream notebook.  Dark = a black-page notepad (chalk and gel-pen colours).
// Modes: "auto" (follows the phone or computer, the default), "dark", "light".
// Only the choice is stored on the device (ylz-theme). Exposes: window.ylTheme
// ============================================================
(() => {
  "use strict";
  const KEY = "ylz-theme";
  const mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const LABEL = { auto: "Auto", dark: "Dark", light: "Light" };
  const ICON = { auto: "🌗", dark: "🌙", light: "☀️" };
  const NEXT = { auto: "dark", dark: "light", light: "auto" };
  const BAR = { dark: "#0b0b0d", light: "#fdf8ee" };
  let mode = "auto";
  try { const s = localStorage.getItem(KEY); if (s === "dark" || s === "light" || s === "auto") mode = s; } catch { /* private mode */ }

  const isDark = () => mode === "dark" || (mode === "auto" && !!mq && mq.matches);
  const buttons = new Set();

  function metaTheme(dark) {
    let m = document.querySelector('meta[name="theme-color"]');
    if (!m && document.head) { m = document.createElement("meta"); m.name = "theme-color"; document.head.append(m); }
    if (m) m.content = dark ? BAR.dark : BAR.light;
  }
  function apply(silent) {
    const dark = isDark(), root = document.documentElement;
    root.dataset.theme = dark ? "dark" : "light";
    root.style.colorScheme = dark ? "dark" : "light";
    root.style.backgroundColor = dark ? "#0b0b0d" : "";        // no white flash while the stylesheets load
    metaTheme(dark);
    try {
      const S = window.Capacitor?.Plugins?.StatusBar;        // Android app: system bar colours follow the page
      S?.setStyle?.({ style: dark ? "DARK" : "LIGHT" });
      S?.setBackgroundColor?.({ color: dark ? "#121215" : "#fbf5e6" });
    } catch { /* not in the app */ }
    for (const b of [...buttons]) { if (!b.isConnected && b._seen) { buttons.delete(b); continue; } if (b.isConnected) b._seen = true; paint(b); }
    if (!silent) document.dispatchEvent(new CustomEvent("yl:theme", { detail: { mode, dark } }));
  }
  function set(m) {
    if (!LABEL[m]) return;
    mode = m;
    try { localStorage.setItem(KEY, m); } catch { /* ignore */ }
    apply();
  }
  function paint(b) {
    b.textContent = ICON[mode];
    const next = LABEL[NEXT[mode]];
    b.title = `Theme: ${LABEL[mode]}${mode === "auto" ? " (follows your device)" : ""}. Tap for ${next}.`;
    b.setAttribute("aria-label", b.title);
  }
  function createButton(cls = "sound-toggle") {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls + " yl-theme-btn";
    b.addEventListener("click", () => set(NEXT[mode]));
    buttons.add(b); paint(b); return b;
  }
  function mount() {
    if (document.querySelector(".yl-theme-btn")) return;
    const snd = document.querySelector(".sound-toggle");
    const btn = createButton("sound-toggle");
    if (snd?.parentNode) snd.before(btn);
    else (document.querySelector("nav > div") || document.body).append(btn);
  }
  // ink colours for drawings made in light mode: near-black ink would vanish on black paper, so it is shown as chalk
  function ink(c) {
    if (!isDark() || typeof c !== "string") return c;
    const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
    if (!m) return c;
    const n = parseInt(m[1], 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, l = (mx + mn) / 2;
    if (l > 0.5) return c;
    const d = mx - mn;
    if (d < 0.08) return "#f3efe4";                                         // black-ish ink -> chalk
    let h; if (mx === r / 255) h = ((g - b) / 255 / d) % 6; else if (mx === g / 255) h = (b - r) / 255 / d + 2; else h = (r - g) / 255 / d + 4;
    h = (h * 60 + 360) % 360; const s = Math.min(1, d / (1 - Math.abs(2 * l - 1) || 1)), L = Math.min(0.72, 0.9 - l * 0.55);
    const k = (n2) => { const a = s * Math.min(L, 1 - L), kk = (n2 + h / 30) % 12; return Math.round(255 * (L - a * Math.max(-1, Math.min(kk - 3, Math.min(9 - kk, 1))))); };
    return "#" + [k(0), k(8), k(4)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  apply(true);
  if (mq) (mq.addEventListener ? mq.addEventListener("change", () => { if (mode === "auto") apply(); }) : mq.addListener?.(() => { if (mode === "auto") apply(); }));
  window.addEventListener("storage", (e) => { if (e.key === KEY && e.newValue) { mode = e.newValue; apply(); } });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();

  window.ylTheme = { mode: () => mode, isDark, set, toggle: () => set(NEXT[mode]), createButton, ink, onChange: (fn) => document.addEventListener("yl:theme", fn) };
})();
