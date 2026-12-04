// ============================================================
// Youth Ladder Zambia: floatbar.js
// A tiny floating button on the left edge. Tap it and it "blows up" into
// quick buttons; tap again (or press Esc, or choose one) and it shrinks back.
// ============================================================
(() => {
  "use strict";

  const items = [
    { icon: "🏠", label: "Community", go: () => window.switchTab?.("feed") },
    { icon: "🆘", label: "Support", go: () => window.switchTab?.("support") },
    { icon: "📓", label: "My Dock", go: () => window.openDock?.() },
    { icon: "💰", label: "Money", go: () => window.openDock?.("money") },
    { icon: "😊", label: "My emojis", go: () => window.openProfile?.() },
    { icon: "🔊", label: "Sound", id: "sound", go: () => { window.fx?.setSound?.(!window.fx.soundOn()); paintSound(); }, keepOpen: true },
    { icon: "⚙️", label: "Controls", dev: true, go: () => window.switchTab?.("dev") },
  ];

  const el = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : String(v));
    }
    for (const k of kids) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  };

  let root, toggle, list;
  const open = () => root.dataset.open === "true";
  function setOpen(on) {
    root.dataset.open = String(on);
    toggle.setAttribute("aria-expanded", String(on));
    toggle.setAttribute("aria-label", on ? "Close quick menu" : "Open quick menu");
    toggle.textContent = on ? "✕" : "✨";
    if (on) { paintSound(); showDev(); }
  }
  function paintSound() {
    const b = list.querySelector('[data-id="sound"] .fb-ic'); if (!b) return;
    const on = window.fx?.soundOn ? window.fx.soundOn() : true;
    b.textContent = on ? "🔊" : "🔇";
  }
  function showDev() {
    const isDev = window.APP?.role?.() === "developer";
    list.querySelectorAll("[data-dev]").forEach((b) => { b.hidden = !isDev; });
  }

  function build() {
    if (document.getElementById("fb-root")) return;
    toggle = el("button", { type: "button", class: "fb-toggle", "aria-expanded": "false", "aria-controls": "fb-items", "aria-label": "Open quick menu", onclick: () => setOpen(!open()) }, "✨");
    list = el("div", { class: "fb-items", id: "fb-items", role: "menu" });
    items.forEach((it, i) => {
      list.append(el("button", { type: "button", role: "menuitem", class: "fb-item", style: `--i:${i}`, "data-id": it.id || null, "data-dev": it.dev ? "1" : null, hidden: it.dev ? true : null,
        onclick: () => { it.go(); if (!it.keepOpen) setOpen(false); } },
      el("span", { class: "fb-ic", "aria-hidden": "true" }, it.icon), el("span", { class: "fb-tag" }, it.label)));
    });
    root = el("div", { id: "fb-root", class: "fb", "data-open": "false" }, toggle, list);
    document.body.append(root);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && open()) { setOpen(false); toggle.focus(); } });
    document.addEventListener("pointerdown", (e) => { if (open() && !root.contains(e.target)) setOpen(false); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
  window.floatbar = { open: () => setOpen(true), close: () => setOpen(false) };
})();
