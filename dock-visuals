// ============================================================
// Youth Ladder Zambia: dock-visuals.js
// Draws the calendar and graphs inside the private dock.
// It only draws what dock.js hands it; it never stores or sends anything.
// Exposes: window.dockVisuals = { render, clear }
// ============================================================
(() => {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function svg(tag, attrs, text) {
    const e = document.createElementNS(NS, tag);
    for (const k of Object.keys(attrs || {})) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  const dayNum = (k) => { const [y, m, d] = k.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
  const shortDate = (k) => { const [, m, d] = k.split("-"); return `${d}/${m}`; };
  const IDS = ["dock-calendar", "dock-streaks", "dock-weekly", "savings-chart"];

  let vm = null, handlers = null, viewMonth = null, selected = "all";

  function render(model, h) {
    vm = model; handlers = h;
    drawCalendar(); drawStreaks(); drawWeekly(); drawSavings();
  }
  function clear() {
    vm = null; handlers = null; viewMonth = null; selected = "all";
    for (const id of IDS) $(id)?.replaceChildren();
  }
  const empty = (msg) => el("p", "text-sm text-gray-400 italic", msg);

  // ---------- calendar ----------
  function drawCalendar() {
    const box = $("dock-calendar"); if (!box || !vm) return;
    box.replaceChildren();
    const [ty, tm] = vm.today.split("-").map(Number);
    if (!viewMonth) viewMonth = { y: ty, m: tm - 1 };
    const items = vm.calendarItems;
    if (selected !== "all" && !items.some((i) => i.id === selected)) selected = "all";
    const item = items.find((i) => i.id === selected) || null;
    const checkItems = items.filter((i) => i.kind !== "bad");
    const badItems = items.filter((i) => i.kind === "bad");

    // header: month navigation
    const head = el("div", "cal-head");
    const mk = (label, aria, fn) => { const b = el("button", "cal-nav", label); b.type = "button"; b.setAttribute("aria-label", aria); b.addEventListener("click", fn); return b; };
    const shift = (n) => { const d = new Date(viewMonth.y, viewMonth.m + n, 1); viewMonth = { y: d.getFullYear(), m: d.getMonth() }; drawCalendar(); };
    const title = el("strong", "cal-title", new Date(viewMonth.y, viewMonth.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" }));
    head.append(mk("‹", "Previous month", () => shift(-1)), title, mk("›", "Next month", () => shift(1)),
      mk("Today", "Jump to this month", () => { viewMonth = { y: ty, m: tm - 1 }; drawCalendar(); }));
    box.append(head);

    // which habit to look at
    const sel = el("select", "cal-select");
    sel.setAttribute("aria-label", "Choose what the calendar shows");
    const opt = (value, label) => { const o = el("option", "", label); o.value = value; return o; };
    sel.append(opt("all", "Overview of everything"));
    for (const i of items) sel.append(opt(i.id, (i.kind === "bad" ? "⏳ " : i.kind === "daily" ? "🏃 " : "✅ ") + i.name));
    sel.value = selected;
    sel.addEventListener("change", () => { selected = sel.value; drawCalendar(); });
    box.append(sel);

    // grid
    const grid = el("div", "cal-grid");
    for (const d of ["M", "T", "W", "T", "F", "S", "S"]) grid.append(el("div", "cal-dow", d));
    const offset = (new Date(viewMonth.y, viewMonth.m, 1).getDay() + 6) % 7;
    const dim = new Date(viewMonth.y, viewMonth.m + 1, 0).getDate();
    for (let i = 0; i < offset; i++) grid.append(el("div", "cal-empty"));
    const todayN = dayNum(vm.today);
    const logDays = new Set((vm.savings.log || []).map((e) => e.d));

    for (let d = 1; d <= dim; d++) {
      const key = `${viewMonth.y}-${pad(viewMonth.m + 1)}-${pad(d)}`;
      const n = dayNum(key);
      const future = n > todayN;
      let cls = "cal-day" + (key === vm.today ? " today" : "") + (future ? " future" : "");
      let label = `${d}`, aria = new Date(viewMonth.y, viewMonth.m, d).toLocaleDateString(undefined, { dateStyle: "full" });
      let interactive = false;

      if (!item) {
        const done = checkItems.filter((i) => i.days.includes(key)).length;
        if (checkItems.length && done) cls += ` lvl${Math.min(4, Math.ceil((done / checkItems.length) * 4))}`;
        const slipped = badItems.some((i) => i.slips.includes(key));
        if (slipped) cls += " slip";
        aria += done ? `, ${done} check-ins` : "";
        aria += slipped ? ", a slip" : "";
      } else if (item.kind === "bad") {
        if (item.slips.includes(key)) { cls += " slip"; aria += ", slipped"; }
        else if (n >= dayNum(item.startedOn) && !future) { cls += " clean"; aria += ", clean day"; }
      } else {
        const done = item.days.includes(key);
        if (done) { cls += " done"; aria += ", done"; }
        interactive = !future;
      }

      const cell = interactive ? el("button", cls) : el("div", cls);
      if (interactive) { cell.type = "button"; cell.addEventListener("click", () => handlers.toggleDay(item.id, key)); }
      cell.setAttribute("aria-label", aria);
      cell.append(el("span", "cal-num", label));
      if (logDays.has(key) && !item) cell.append(el("span", "cal-dot", "💰"));
      grid.append(cell);
    }
    box.append(grid);

    const legend = !item
      ? "Darker days = more habits ticked. ✖ = a slip. 💰 = savings updated. Pick a habit above to edit its days."
      : item.kind === "bad" ? "Green = clean day. ✖ = a slip (the streak restarts the next day)."
      : "Tap a day to tick or untick it. Stamped days build your streak.";
    box.append(el("p", "cal-legend", legend));
  }

  // ---------- streak and milestone bars ----------
  function drawStreaks() {
    const box = $("dock-streaks"); if (!box || !vm) return;
    box.replaceChildren();
    const rows = vm.streaks.slice().sort((a, b) => b.current - a.current).slice(0, 12);
    if (!rows.length) { box.append(empty("Add a habit and your streaks will grow here.")); return; }
    for (const r of rows) {
      const wrap = el("div", "streak-row");
      const top = el("div", "streak-top");
      top.append(el("span", "streak-name", (r.kind === "bad" ? "⏳ " : r.kind === "daily" ? "🏃 " : "✅ ") + r.name));
      top.append(el("span", "streak-badge", r.kind === "bad" ? `${r.current} day${r.current === 1 ? "" : "s"} free` : `🔥 ${r.current}`));
      const track = el("div", "bar-track"); track.setAttribute("role", "progressbar");
      track.setAttribute("aria-valuemin", "0"); track.setAttribute("aria-valuemax", String(r.next)); track.setAttribute("aria-valuenow", String(r.current));
      const fill = el("div", "bar-fill"); fill.style.width = Math.min(100, (r.current / r.next) * 100) + "%";
      track.append(fill);
      wrap.append(top, track, el("small", "streak-hint", `${r.next - r.current} day${r.next - r.current === 1 ? "" : "s"} to ${r.nextLabel}` + (r.best > r.current ? ` · best ${r.best}` : "")));
      box.append(wrap);
    }
  }

  // ---------- weekly consistency (bar chart) ----------
  function drawWeekly() {
    const box = $("dock-weekly"); if (!box || !vm) return;
    box.replaceChildren();
    if (!vm.weekly.some((w) => w.possible)) { box.append(empty("Add a good habit or daily resolution to see your weekly consistency.")); return; }
    const W = 320, H = 160, left = 22, bottom = 22, top = 14;
    const max = Math.max(1, ...vm.weekly.map((w) => Math.max(w.possible, w.count)));
    const bw = (W - left - 6) / vm.weekly.length;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Check-ins per week for the last 8 weeks" });
    const y = (v) => H - bottom - (v / max) * (H - bottom - top);
    s.append(svg("line", { x1: left, y1: H - bottom, x2: W, y2: H - bottom, class: "chart-axis" }));
    s.append(svg("text", { x: 2, y: top + 4, class: "chart-label" }, String(max)));
    s.append(svg("text", { x: 2, y: H - bottom, class: "chart-label" }, "0"));
    vm.weekly.forEach((w, i) => {
      const x = left + i * bw + bw * 0.15, width = bw * 0.7;
      s.append(svg("rect", { x, y: y(w.possible), width, height: H - bottom - y(w.possible), rx: 3, class: "chart-ghost" }));
      if (w.count) s.append(svg("rect", { x, y: y(w.count), width, height: H - bottom - y(w.count), rx: 3, class: "chart-bar" }));
      if (w.count) s.append(svg("text", { x: x + width / 2, y: y(w.count) - 3, "text-anchor": "middle", class: "chart-value" }, String(w.count)));
      s.append(svg("text", { x: x + width / 2, y: H - 8, "text-anchor": "middle", class: "chart-label" }, w.label));
    });
    box.append(s, el("p", "cal-legend", "Filled bars = check-ins. Dotted outlines = what was possible that week."));
  }

  // ---------- savings line chart ----------
  function drawSavings() {
    const box = $("savings-chart"); if (!box || !vm) return;
    box.replaceChildren();
    const { log, goal, current } = vm.savings;
    const fmt = handlers.fmt;
    if (goal > 0) {
      const pct = Math.min(100, Math.round((current / goal) * 100));
      const label = el("p", "text-sm mb-1", `🎯 ${pct}% of your goal: ${fmt(current)} of ${fmt(goal)}`);
      const track = el("div", "bar-track"); track.setAttribute("role", "progressbar");
      track.setAttribute("aria-valuemin", "0"); track.setAttribute("aria-valuemax", "100"); track.setAttribute("aria-valuenow", String(pct));
      const fill = el("div", "bar-fill"); fill.style.width = pct + "%"; track.append(fill);
      box.append(label, track);
    }
    if (log.length < 2) {
      box.append(el("p", "text-sm text-gray-400 italic mt-2", log.length ? "Save your savings again on another day to see your line grow." : "Save your savings to start your graph."));
      return;
    }
    const W = 320, H = 170, left = 34, right = 10, top = 12, bottom = 24;
    const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
    const x0 = dayNum(log[0].d), x1 = dayNum(log[log.length - 1].d);
    const maxV = Math.max(goal, ...log.map((e) => e.m), 1) * 1.1;
    const X = (k) => left + ((dayNum(k) - x0) / Math.max(1, x1 - x0)) * (W - left - right);
    const Y = (v) => H - bottom - (v / maxV) * (H - bottom - top);
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Your savings over time" });
    s.append(svg("line", { x1: left, y1: H - bottom, x2: W - right, y2: H - bottom, class: "chart-axis" }));
    s.append(svg("line", { x1: left, y1: top, x2: left, y2: H - bottom, class: "chart-axis" }));
    s.append(svg("text", { x: left - 4, y: top + 4, "text-anchor": "end", class: "chart-label" }, compact.format(maxV / 1.1 / 100)));
    s.append(svg("text", { x: left - 4, y: H - bottom, "text-anchor": "end", class: "chart-label" }, "0"));
    s.append(svg("text", { x: left, y: H - 8, class: "chart-label" }, shortDate(log[0].d)));
    s.append(svg("text", { x: W - right, y: H - 8, "text-anchor": "end", class: "chart-label" }, shortDate(log[log.length - 1].d)));
    const pts = log.map((e) => `${X(e.d).toFixed(1)},${Y(e.m).toFixed(1)}`);
    s.append(svg("polygon", { points: `${X(log[0].d)},${H - bottom} ${pts.join(" ")} ${X(log[log.length - 1].d)},${H - bottom}`, class: "chart-area" }));
    if (goal > 0) {
      s.append(svg("line", { x1: left, y1: Y(goal), x2: W - right, y2: Y(goal), class: "chart-goal" }));
      s.append(svg("text", { x: W - right, y: Y(goal) - 3, "text-anchor": "end", class: "chart-label" }, "Goal"));
    }
    s.append(svg("polyline", { points: pts.join(" "), class: "chart-line" }));
    for (const e of log) {
      const c = svg("circle", { cx: X(e.d), cy: Y(e.m), r: 3, class: "chart-dot" });
      c.append(svg("title", {}, `${e.d}: ${fmt(e.m)}`));
      s.append(c);
    }
    box.append(s);
  }

  window.dockVisuals = { render, clear };
})();
