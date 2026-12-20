// ============================================================
// Youth Ladder Zambia: dock-visuals.js
// Draws the calendar, selected-day summary, goal progress graph,
// streaks and weekly consistency inside the private dock.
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
  const IDS = ["dock-calendar", "dock-calendar-day", "dock-planner", "dock-goals-progress", "dock-streaks", "dock-weekly"];

  let vm = null, handlers = null, viewMonth = null, selected = "all", selectedDay = null;

  function render(model, h) {
    vm = model; handlers = h;
    if (!selectedDay || !/^\d{4}-\d{2}-\d{2}$/.test(selectedDay)) selectedDay = vm.today;
    drawCalendar(); drawDaySummary(); window.dockPlanner?.render(vm, calApi()); drawGoalsProgress(); drawStreaks(); drawWeekly();
  }
  function clear() {
    vm = null; handlers = null; viewMonth = null; selected = "all"; selectedDay = null;
    for (const id of IDS) $(id)?.replaceChildren();
    window.dockPlanner?.clear();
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

    const head = el("div", "cal-head");
    const mk = (label, aria, fn) => { const b = el("button", "cal-nav", label); b.type = "button"; b.setAttribute("aria-label", aria); b.addEventListener("click", fn); return b; };
    const shift = (n) => { const d = new Date(viewMonth.y, viewMonth.m + n, 1); viewMonth = { y: d.getFullYear(), m: d.getMonth() }; drawCalendar(); };
    const title = el("strong", "cal-title", new Date(viewMonth.y, viewMonth.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" }));
    head.append(mk("‹", "Previous month", () => shift(-1)), title, mk("›", "Next month", () => shift(1)),
      mk("Today", "Jump to this month", () => { viewMonth = { y: ty, m: tm - 1 }; selectedDay = vm.today; drawCalendar(); drawDaySummary(); }));
    box.append(head);

    const sel = el("select", "cal-select");
    sel.setAttribute("aria-label", "Choose what the calendar shows");
    const opt = (value, label) => { const o = el("option", "", label); o.value = value; return o; };
    sel.append(opt("all", "Overview of everything"));
    for (const i of items) sel.append(opt(i.id, (i.kind === "bad" ? "⏳ " : i.kind === "daily" ? "🏃 " : "✅ ") + i.name));
    sel.value = selected;
    sel.addEventListener("change", () => { selected = sel.value; drawCalendar(); });
    box.append(sel);

    const grid = el("div", "cal-grid");
    for (const d of ["M", "T", "W", "T", "F", "S", "S"]) grid.append(el("div", "cal-dow", d));
    const offset = (new Date(viewMonth.y, viewMonth.m, 1).getDay() + 6) % 7;
    const dim = new Date(viewMonth.y, viewMonth.m + 1, 0).getDate();
    for (let i = 0; i < offset; i++) grid.append(el("div", "cal-empty"));
    const todayN = dayNum(vm.today);
    const moneyDays = new Set(vm.moneyDays || []);
    const journalDays = new Set(vm.journalDates || []);

    for (let d = 1; d <= dim; d++) {
      const key = `${viewMonth.y}-${pad(viewMonth.m + 1)}-${pad(d)}`;
      const n = dayNum(key);
      const future = n > todayN;
      let cls = "cal-day" + (key === vm.today ? " today" : "") + (future ? " future" : "") + (!item && key === selectedDay ? " is-selected" : "");
      const label = `${d}`;
      let aria = new Date(viewMonth.y, viewMonth.m, d).toLocaleDateString(undefined, { dateStyle: "full" });
      let interactive = false;

      if (!item) {
        const done = checkItems.filter((i) => i.days.includes(key)).length;
        if (checkItems.length && done) cls += ` lvl${Math.min(4, Math.ceil((done / checkItems.length) * 4))}`;
        const slipped = badItems.some((i) => i.slips.includes(key));
        if (slipped) cls += " slip";
        if (journalDays.has(key)) cls += " has-journal";
        aria += done ? `, ${done} check-ins` : "";
        aria += slipped ? ", a slip" : "";
        aria += journalDays.has(key) ? ", journal entry saved" : "";
        const nEv = vm.eventsByDay?.[key]?.length || 0;
        if (nEv) { cls += " has-event"; aria += `, ${nEv} event${nEv === 1 ? "" : "s"}`; }
        const nMs = vm.plannerByDay?.[key]?.length || 0;
        if (nMs) { cls += " has-milestone"; aria += `, ${nMs} planner milestone${nMs === 1 ? "" : "s"}`; }
        interactive = true;                      // future days too, so planned events can be opened
      } else if (item.kind === "bad") {
        if (item.slips.includes(key)) { cls += " slip"; aria += ", slipped"; }
        else if (n >= dayNum(item.startedOn) && !future) { cls += " clean"; aria += ", clean day"; }
      } else {
        const done = item.days.includes(key);
        if (done) { cls += " done"; aria += ", done"; }
        interactive = !future;
      }

      const cell = interactive ? el("button", cls) : el("div", cls);
      if (interactive) {
        cell.type = "button";
        cell.addEventListener("click", () => {
          if (!item) {
            selectedDay = key;
            drawCalendar();
            drawDaySummary();
          } else {
            handlers.toggleDay(item.id, key);
          }
        });
      }
      cell.setAttribute("aria-label", aria);
      cell.append(el("span", "cal-num", label));
      if (!item && (journalDays.has(key) || moneyDays.has(key) || vm.eventsByDay?.[key]?.length || vm.plannerByDay?.[key]?.length)) {
        const marks = el("span", "cal-marks");
        const dayMood = vm.journalMoods?.[key]?.[0];
        if (journalDays.has(key)) marks.append(el("span", "cal-dot", dayMood || "📓"));
        if (moneyDays.has(key)) marks.append(el("span", "cal-dot", "💰"));
        if (vm.eventsByDay?.[key]?.length) marks.append(el("span", "cal-dot", "📅"));
        if (vm.plannerByDay?.[key]?.length) marks.append(el("span", "cal-dot", "🎯"));
        cell.append(marks);
      }
      grid.append(cell);
    }
    box.append(grid);

    const legend = !item
      ? "Tap any day to see check-ins and open its journal. 📓 = journal entry. 💰 = money logged. ✖ = a slip."
      : item.kind === "bad" ? "Green = clean day. ✖ = a slip (the streak restarts the next day)."
      : "Tap a day to tick or untick it. Stamped days build your streak.";
    box.append(el("p", "cal-legend", legend + (!item ? " 📅 = event. 🎯 = planner milestone." : "")));
    if (!item) window.dockCalendar?.renderTools(box, calApi(), vm);
  }

  // what dock-calendar.js needs from us: redraw after a change, and jump to a day
  function calApi() {
    return {
      redraw: () => handlers?.refresh?.(),
      selectDay: (key) => { selectedDay = key; const [y, m] = key.split("-").map(Number); viewMonth = { y, m: m - 1 }; drawCalendar(); drawDaySummary(); },
    };
  }

  // ---------- selected day summary (links Calendar <-> Journal) ----------
  function drawDaySummary() {
    const box = $("dock-calendar-day"); if (!box || !vm) return;
    box.replaceChildren();
    const key = selectedDay || vm.today;
    const [y, m, d] = key.split("-").map(Number);
    const nice = new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

    const card = el("div", "cal-day-card");
    const head = el("div", "cal-day-card-head");
    head.append(el("strong", "", `📌 ${nice}` + (key === vm.today ? " (Today)" : "")));
    const isFuture = key > vm.today;
    if (!isFuture) {
      const jBtn = el("button", "cal-nav", vm.journalEntries?.[key] ? "📓 Read / Edit Journal" : "📓 Write Journal");
      jBtn.type = "button";
      jBtn.addEventListener("click", () => handlers.openJournal?.(key));
      head.append(jBtn);
    }
    card.append(head);

    const moods = vm.journalMoods?.[key] || [];
    if (moods.length) {
      const mRow = el("div", "j-entry-moods mt-1");
      moods.forEach((em) => mRow.append(el("span", "j-mood-pill", em)));
      card.append(mRow);
    }

    const doneItems = vm.calendarItems.filter((i) => i.kind !== "bad" && i.days.includes(key));
    const slippedItems = vm.calendarItems.filter((i) => i.kind === "bad" && i.slips.includes(key));
    if (doneItems.length) {
      card.append(el("p", "text-xs text-gray-700 mt-1", "✅ Done: " + doneItems.map((i) => i.name).join(", ")));
    }
    if (slippedItems.length) {
      card.append(el("p", "text-xs text-rose-700 mt-1", "⏳ Slipped: " + slippedItems.map((i) => i.name).join(", ")));
    }
    const entry = (vm.journalEntries?.[key] || "").trim();
    if (entry) {
      const snippet = entry.length > 140 ? entry.slice(0, 140).trimEnd() + "…" : entry;
      card.append(el("p", "cal-journal-preview mt-2", `“${snippet}”`));
    } else if (!doneItems.length && !slippedItems.length && !moods.length && !isFuture) {
      card.append(el("p", "text-xs text-gray-400 italic mt-1", "No check-ins or journal entry for this day yet."));
    }
    window.dockCalendar?.renderDay(card, key, calApi());
    window.dockPlanner?.renderDay(card, key, calApi());
    box.append(card);
  }

  // ---------- goal progress graph ----------
  function drawGoalsProgress() {
    const box = $("dock-goals-progress"); if (!box || !vm) return;
    box.replaceChildren();
    const goals = vm.goalsProgress || [];
    if (!goals.length) {
      box.append(empty("No goals yet. Add a Personal Growth Goal or set a Money target to track your progress graph here."));
      const row = el("div", "flex flex-wrap gap-2 mt-2");
      const b1 = el("button", "cal-nav", "📚 Add Personal Goal"); b1.type = "button"; b1.addEventListener("click", () => handlers.openSection?.("goals"));
      const b2 = el("button", "cal-nav", "💰 Open Money Goals"); b2.type = "button"; b2.addEventListener("click", () => handlers.openSection?.("money"));
      row.append(b1, b2);
      box.append(row);
      return;
    }

    const avgPct = Math.round(goals.reduce((a, g) => a + g.pct, 0) / goals.length);
    const doneCount = goals.filter((g) => g.done || g.pct >= 100).length;
    const summary = el("div", "goal-summary-row mb-3");
    summary.append(
      el("span", "text-sm font-semibold text-gray-700", `Overall progress: ${avgPct}%`),
      el("span", "streak-badge", `${doneCount} of ${goals.length} complete`)
    );
    box.append(summary);

    // SVG Goal Progress Bar Chart (up to 8 goals cleanly charted)
    const shown = goals.slice(0, 8);
    const rowH = 28, top = 8, bottom = 18, left = 112, right = 34, W = 340, H = top + shown.length * rowH + bottom;
    const chartW = W - left - right;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Progress graph toward your goals" });

    // Guide lines at 0%, 50%, 100%
    for (const mark of [0, 50, 100]) {
      const x = left + (mark / 100) * chartW;
      s.append(svg("line", { x1: x, y1: top, x2: x, y2: H - bottom, class: mark === 0 ? "chart-axis" : "chart-ghost" }));
      s.append(svg("text", { x, y: H - 5, "text-anchor": "middle", class: "chart-label" }, `${mark}%`));
    }

    shown.forEach((g, idx) => {
      const y = top + idx * rowH + 4;
      const barH = 16;
      const shortName = g.name.length > 16 ? g.name.slice(0, 15).trimEnd() + "…" : g.name;
      s.append(svg("text", { x: left - 6, y: y + 12, "text-anchor": "end", class: "chart-goal-name" }, shortName));
      s.append(svg("rect", { x: left, y, width: chartW, height: barH, rx: 6, class: "chart-goal-track" }));
      const fillW = Math.max(g.pct > 0 ? 6 : 0, (Math.min(100, g.pct) / 100) * chartW);
      if (fillW > 0) {
        const cls = g.pct >= 100 ? "chart-goal-fill is-done" : g.category === "money" ? "chart-goal-fill is-money" : "chart-goal-fill";
        s.append(svg("rect", { x: left, y, width: fillW, height: barH, rx: 6, class: cls }));
      }
      s.append(svg("text", { x: left + chartW + 5, y: y + 12, class: "chart-value" }, `${g.pct}%`));
    });
    box.append(s);

    // Interactive rows below chart to inspect or jump to that goal's section
    const list = el("div", "mt-3 space-y-2");
    for (const g of goals) {
      const item = el("button", "goal-mini-row");
      item.type = "button";
      item.addEventListener("click", () => handlers.openSection?.(g.section));
      const icon = g.category === "money" ? "💰" : (g.done || g.pct >= 100 ? "✅" : "📚");
      const leftTxt = el("span", "goal-mini-name", `${icon} ${g.name}`);
      const rightTxt = el("span", "goal-mini-meta", g.detail ? `${g.detail} · ${g.pct}%` : `${g.pct}%`);
      item.append(leftTxt, rightTxt);
      list.append(item);
    }
    box.append(list);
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

  window.dockVisuals = { render, clear };
})();
