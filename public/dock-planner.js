// ============================================================
// Youth Ladder Zambia: dock-planner.js
// "Full goal planner mode": a bigger plan for a big goal (for example learning
// a language, or preparing for the Chinese HSK exam).
//   * Phases drawn as a Gantt chart inside the Calendar page of the private dock
//   * Milestone checks (tick them off, fireworks when you reach them)
//   * Milestones also appear on the calendar grid and in the day card
// Nothing is sent anywhere. Plans live in the dock's encrypted add-on storage
// (window.dockApi.ext "planner"). The chart stays locked until the first plan exists.
// Exposes: window.dockPlanner
// ============================================================
(() => {
  "use strict";

  const KEY = "planner";
  const LIMIT = { plans: 12, phases: 40, ms: 20, title: 80 };
  const COLORS_L = ["#ffd1dc", "#c8f0e4", "#ffe9a8", "#d6c8f5", "#c5e3ff", "#ffd9b3"];
  const COLORS_D = ["#e0699f", "#2cc3ae", "#e6b422", "#9a80ee", "#5aa0e6", "#f0883e"];   // gel-pen colours on black paper
  const dark = () => !!window.ylTheme?.isDark?.();
  const INKC = () => (dark() ? "#f3efe4" : "#2b2b2b");
  const NS = "http://www.w3.org/2000/svg";
  const pad = (n) => String(n).padStart(2, "0");

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }
  function svg(tag, attrs, text) {
    const e = document.createElementNS(NS, tag);
    for (const k of Object.keys(attrs || {})) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  const btn = (cls, text, label, onclick) => {
    const b = el("button", cls, text); b.type = "button";
    if (label) b.setAttribute("aria-label", label);
    if (onclick) b.addEventListener("click", onclick);
    return b;
  };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID().slice(0, 18) : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  const text = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

  // ---------- dates (all "YYYY-MM-DD" strings, no time zones involved) ----------
  const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
  const dayNum = (k) => Math.round(Date.parse(k + "T00:00:00Z") / 86400e3);
  const fromNum = (n) => new Date(n * 86400e3).toISOString().slice(0, 10);
  const addDays = (k, n) => fromNum(dayNum(k) + n);
  const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const niceDate = (k) => new Date(Date.parse(k + "T12:00:00Z")).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const shortDate = (k) => new Date(Date.parse(k + "T12:00:00Z")).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

  // ---------- storage ----------
  const api = () => window.dockApi?.ext;
  const isOpen = () => !!api()?.isOpen?.();

  function cleanMs(x) {
    if (!x || typeof x !== "object") return null;
    const title = text(x.title, LIMIT.title);
    if (!title || !isDate(x.date)) return null;
    return { id: /^[\w-]{1,48}$/.test(String(x.id || "")) ? String(x.id) : uid(), title, date: x.date, done: !!x.done };
  }
  function cleanPhase(x) {
    if (!x || typeof x !== "object") return null;
    const title = text(x.title, LIMIT.title);
    if (!title || !isDate(x.start) || !isDate(x.end)) return null;
    const [start, end] = x.start <= x.end ? [x.start, x.end] : [x.end, x.start];
    return {
      id: /^[\w-]{1,48}$/.test(String(x.id || "")) ? String(x.id) : uid(), title, start, end, done: !!x.done,
      ms: (Array.isArray(x.ms) ? x.ms : []).map(cleanMs).filter(Boolean).slice(0, LIMIT.ms),
    };
  }
  function cleanPlan(x) {
    if (!x || typeof x !== "object") return null;
    const title = text(x.title, LIMIT.title);
    if (!title || !isDate(x.start) || !isDate(x.end)) return null;
    const [start, end] = x.start <= x.end ? [x.start, x.end] : [x.end, x.start];
    return {
      id: /^[\w-]{1,48}$/.test(String(x.id || "")) ? String(x.id) : uid(), title, start, end,
      emoji: text(x.emoji, 8) || "🗺", tpl: ["language", "hsk", "blank"].includes(x.tpl) ? x.tpl : "blank",
      phases: (Array.isArray(x.phases) ? x.phases : []).map(cleanPhase).filter(Boolean).slice(0, LIMIT.phases),
      won: !!x.won,
    };
  }
  function readAll() {
    const raw = api()?.read?.(KEY);
    return (Array.isArray(raw?.plans) ? raw.plans : []).map(cleanPlan).filter(Boolean).slice(0, LIMIT.plans);
  }
  async function writeAll(plans) { return !!(await api()?.write?.(KEY, { v: 1, plans: plans.slice(0, LIMIT.plans) })); }

  // ---------- progress maths ----------
  const phasePct = (p) => (p.ms.length ? Math.round((p.ms.filter((m) => m.done).length / p.ms.length) * 100) : p.done ? 100 : 0);
  function planPct(plan) {
    if (!plan.phases.length) return 0;
    let w = 0, s = 0;
    for (const p of plan.phases) { const d = dayNum(p.end) - dayNum(p.start) + 1; w += d; s += d * phasePct(p); }
    return w ? Math.round(s / w) : 0;
  }
  function nextMilestone(plan, today) {
    const open = plan.phases.flatMap((p) => p.ms.filter((m) => !m.done).map((m) => ({ ...m, phase: p.title })));
    open.sort((a, b) => a.date.localeCompare(b.date));
    return open.find((m) => m.date >= today) || open[0] || null;
  }

  // ---------- templates ----------
  function spread(start, weeks, phases) {
    const total = Math.max(7, weeks * 7);
    const at = (f) => addDays(start, Math.round(Math.min(1, Math.max(0, f)) * (total - 1)));
    return phases.map(([title, a, b, ms]) => ({ id: uid(), title, start: at(a), end: at(b), done: false, ms: ms.map(([f, t]) => ({ id: uid(), title: t, date: at(f), done: false })) }));
  }
  const HSK_WORDS = [150, 300, 600, 1200, 2500, 5000];
  const HSK_WEEKS = [8, 12, 16, 24, 36, 48];
  function build(opts) {
    const start = isDate(opts.start) ? opts.start : todayLocal();
    const weeks = Math.min(104, Math.max(2, Math.round(Number(opts.weeks)) || 12));
    const end = addDays(start, weeks * 7 - 1);
    if (opts.tpl === "hsk") {
      const n = Math.min(6, Math.max(1, Math.round(Number(opts.level)) || 1)), W = HSK_WORDS[n - 1];
      const q = (f) => `${Math.round(W * f)} words`;
      const first = n === 1 ? ["Pinyin & tones", 0, 0.2, [[0.2, "Read pinyin with the right tones"]]] : [`Revise HSK ${n - 1} words`, 0, 0.12, [[0.12, `Revision quiz: 80% or better`]]];
      return {
        id: uid(), title: text(opts.title, LIMIT.title) || `Chinese HSK ${n}`, start, end, emoji: "🀄", tpl: "hsk", won: false,
        phases: spread(start, weeks, [
          first,
          [`Vocabulary (${W} words)`, 0.05, 0.8, [[0.2, `${q(0.25)} learned`], [0.4, `${q(0.5)} learned`], [0.6, `${q(0.75)} learned`], [0.8, `All ${W} words learned`]]],
          ["Characters & stroke order", 0.1, 0.75, [[0.45, "Write half of the characters from memory"], [0.75, "Write all the level's characters"]]],
          ["Grammar patterns", 0.15, 0.7, [[0.4, "Half of the grammar points done"], [0.7, "All grammar points reviewed"]]],
          ["Listening practice", 0.2, 0.9, [[0.5, "Listening practice: 60% or better"], [0.9, "Listening practice: 80% or better"]]],
          ["Reading practice", 0.3, 0.9, [[0.55, "Reading practice: 60% or better"], [0.9, "Reading practice: 80% or better"]]],
          ["Mock exams & exam day", 0.8, 1, [[0.85, "First full mock exam"], [0.93, "Two mocks at 60% or better"], [0.97, "Exam booked"], [1, "Sit the HSK exam"]]],
        ]),
      };
    }
    if (opts.tpl === "language") {
      const L = text(opts.language, 30) || "the language";
      return {
        id: uid(), title: text(opts.title, LIMIT.title) || `Learn ${L}`, start, end, emoji: "🗣", tpl: "language", won: false,
        phases: spread(start, weeks, [
          ["Sounds & basics", 0, 0.18, [[0.1, "Read the alphabet or sounds aloud"], [0.18, `Introduce myself in ${L}`]]],
          ["Core words", 0.08, 0.55, [[0.25, "First 200 words"], [0.4, "500 words"], [0.55, "1000 words"]]],
          ["Grammar", 0.15, 0.7, [[0.4, "Present tense feels easy"], [0.7, "Past and future tenses"]]],
          ["Listening & speaking", 0.25, 0.9, [[0.45, "First 5-minute chat"], [0.9, "A 15-minute conversation"]]],
          ["Reading & writing", 0.4, 0.9, [[0.65, "Read a short story"], [0.9, "Write a one-page letter"]]],
          ["Revision & practice test", 0.85, 1, [[0.92, "Take a practice test"], [1, "Course complete"]]],
        ]),
      };
    }
    return {
      id: uid(), title: text(opts.title, LIMIT.title) || "My big goal", start, end, emoji: "🗺", tpl: "blank", won: false,
      phases: spread(start, weeks, [["First steps", 0, 0.34, [[0.34, "First step done"]]]]),
    };
  }

  // ---------- state shared with the dock ----------
  let vm = null, h = null, sel = null, zoom = "weeks", openPh = new Set(), ganttLeft = null, focusKey = null, hl = null;
  const today = () => vm?.today || todayLocal();
  const host = () => document.getElementById("dock-planner");

  async function mutate(fn, focus) {
    if (!isOpen()) return false;
    const plans = readAll(); fn(plans);
    focusKey = focus || null;
    const ok = await writeAll(plans);
    if (ok) (h?.redraw ? h.redraw() : draw());
    return ok;
  }
  const planOf = (plans, id) => plans.find((p) => p.id === id);

  function celebrateFor(plan, phase, ms, beforePlanPct, beforePhasePct) {
    const fx = window.fx; if (!fx?.celebrate) return;
    const nowPlan = planPct(plan), nowPhase = phasePct(phase);
    if (nowPlan >= 100 && beforePlanPct < 100) fx.celebrate({ title: `🏆 ${plan.title}: complete!`, text: "Every milestone is ticked. You did it, well done!", power: 5 });
    else if (nowPhase >= 100 && beforePhasePct < 100) fx.celebrate({ title: `🎉 Phase done: ${phase.title}`, text: `${plan.title} is ${nowPlan}% complete.`, power: 4 });
    else fx.celebrate({ title: "🎯 Milestone reached!", text: ms.title, power: 2 });
  }

  async function toggleMs(planId, phaseId, msId, value) {
    let fired = null;
    await mutate((plans) => {
      const plan = planOf(plans, planId), phase = plan?.phases.find((p) => p.id === phaseId), ms = phase?.ms.find((m) => m.id === msId);
      if (!ms) return;
      const bp = planPct(plan), bph = phasePct(phase);
      ms.done = value;
      if (value) fired = () => celebrateFor(plan, phase, ms, bp, bph);
    }, `ms-${msId}`);
    fired?.();
  }

  // =========================================================
  // Gantt chart
  // =========================================================
  function range(plan) {
    let lo = dayNum(plan.start), hi = dayNum(plan.end);
    for (const p of plan.phases) { lo = Math.min(lo, dayNum(p.start)); hi = Math.max(hi, dayNum(p.end)); for (const m of p.ms) { lo = Math.min(lo, dayNum(m.date)); hi = Math.max(hi, dayNum(m.date)); } }
    lo -= 2; hi += 2;
    if (hi - lo > 1100) hi = lo + 1100;
    return { lo, hi, total: hi - lo + 1 };
  }

  function drawGantt(plan) {
    const ROW = 36, HEAD = 34, LABEL = 118;
    const { lo, total } = range(plan), t = dayNum(today()), D = dark(), INK = INKC();
    const MUTED = D ? "#b8b4a8" : "#57534e", GRID = D ? "rgba(243,239,228,0.16)" : "rgba(43,43,43,0.18)", STRIPE = D ? "rgba(243,239,228,0.05)" : "rgba(43,43,43,0.045)", PAPER = D ? "#121216" : "#fffdf6", FILLP = D ? "rgba(255,255,255,0.32)" : "rgba(43,43,43,0.28)", BARTXT = D ? "#0b0b0d" : INK, MSF = D ? "#16161a" : "#fff", RED = D ? "#ff6b8b" : "#dc2626";
    const dw = Math.max(zoom === "weeks" ? 9 : 3.2, 260 / total);
    const W = Math.ceil(total * dw), phases = [...plan.phases].sort((a, b) => a.start.localeCompare(b.start));
    const Hh = HEAD + Math.max(1, phases.length) * ROW;
    const X = (n) => (n - lo) * dw;

    const labels = el("div", "pl-labels"); labels.style.width = LABEL + "px";
    labels.append(el("div", "pl-lab-head", "Phase"));
    for (const p of phases) {
      const b = btn("pl-lab" + (hl === p.id ? " is-hl" : ""), `${p.title}`, `${p.title}, ${phasePct(p)} percent. Show details`, () => openPhase(p.id));
      b.style.height = ROW + "px"; labels.append(b);
    }

    const s = svg("svg", { width: W, height: Hh, viewBox: `0 0 ${W} ${Hh}`, role: "img",
      "aria-label": `Gantt chart for ${plan.title}: ${phases.length} phases from ${niceDate(plan.start)} to ${niceDate(plan.end)}. The same details are listed below the chart.` });
    s.append(svg("rect", { x: 0, y: 0, width: W, height: Hh, fill: PAPER }));
    phases.forEach((p, i) => { if (i % 2) s.append(svg("rect", { x: 0, y: HEAD + i * ROW, width: W, height: ROW, fill: STRIPE })); });

    // time scale
    for (let n = lo; n < lo + total; n++) {
      const d = new Date(n * 86400e3);
      if (zoom === "weeks" ? d.getUTCDay() === 1 : d.getUTCDate() === 1) {
        const x = X(n);
        s.append(svg("line", { x1: x, y1: 0, x2: x, y2: Hh, stroke: GRID, "stroke-width": 1 }));
        const lab = zoom === "weeks" ? shortDate(fromNum(n)) : d.toLocaleDateString(undefined, { month: "short", year: d.getUTCMonth() === 0 ? "2-digit" : undefined, timeZone: "UTC" });
        s.append(svg("text", { x: x + 3, y: 21, "font-size": 11, fill: MUTED }, lab));
      }
    }
    s.append(svg("line", { x1: 0, y1: HEAD, x2: W, y2: HEAD, stroke: INK, "stroke-width": 1.5 }));

    // bars + milestones
    phases.forEach((p, i) => {
      const y = HEAD + i * ROW, x = X(dayNum(p.start)), w = Math.max(6, (dayNum(p.end) - dayNum(p.start) + 1) * dw), pct = phasePct(p);
      const g = svg("g", { class: "pl-bar" + (hl === p.id ? " is-hl" : ""), tabindex: 0, role: "button", "aria-label": `${p.title}, ${shortDate(p.start)} to ${shortDate(p.end)}, ${pct} percent done` });
      g.append(svg("rect", { x, y: y + 8, width: w, height: 20, rx: 7, fill: (D ? COLORS_D : COLORS_L)[i % COLORS_L.length], stroke: INK, "stroke-width": 1.5 }));
      if (pct > 0) g.append(svg("rect", { x: x + 1, y: y + 9, width: Math.max(0, (w - 2) * pct / 100), height: 18, rx: 6, fill: FILLP }));
      if (w > 46) g.append(svg("text", { x: x + 7, y: y + 22, "font-size": 11, "font-weight": 700, fill: BARTXT }, `${pct}%`));
      g.addEventListener("click", () => openPhase(p.id));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPhase(p.id); } });
      s.append(g);
      for (const m of p.ms) {
        const cx = X(dayNum(m.date)) + dw / 2, cy = y + 18, r = 8, late = !m.done && m.date < today();
        const d = svg("polygon", { points: `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`, fill: m.done ? "#22c55e" : MSF, stroke: late ? RED : INK, "stroke-width": 2, class: "pl-ms" });
        d.append(svg("title", {}, `${m.done ? "✓ " : ""}${m.title} · ${niceDate(m.date)}`));
        d.addEventListener("click", (e) => { e.stopPropagation(); openPhase(p.id, m.id); });
        s.append(d);
      }
    });
    if (!phases.length) s.append(svg("text", { x: 12, y: HEAD + 22, "font-size": 12, fill: MUTED }, "No phases yet. Add one below."));

    // today line
    if (t >= lo && t < lo + total) {
      const x = X(t) + dw / 2;
      s.append(svg("line", { x1: x, y1: HEAD - 6, x2: x, y2: Hh, stroke: RED, "stroke-width": 2, "stroke-dasharray": "5 4" }));
      s.append(svg("text", { x: x + 4, y: 11, "font-size": 10, "font-weight": 700, fill: RED }, "today"));
    }

    const scroll = el("div", "pl-scroll"); scroll.tabIndex = 0; scroll.setAttribute("aria-label", "Gantt chart. Scroll sideways to see more dates.");
    scroll.append(s);
    scroll.addEventListener("scroll", () => { ganttLeft = scroll.scrollLeft; }, { passive: true });
    requestAnimationFrame(() => { scroll.scrollLeft = ganttLeft ?? Math.max(0, X(t) - 70); });
    return el("div", "pl-gantt", labels, scroll);
  }

  function openPhase(phaseId, msId) {
    openPh.add(phaseId); hl = phaseId; focusKey = msId ? `ms-${msId}` : `ph-${phaseId}`;
    draw();
    const box = host()?.querySelector(`[data-ph="${phaseId}"]`); box?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }

  // =========================================================
  // Panel under the calendar
  // =========================================================
  function draw() {
    const box = host(); if (!box) return;
    box.replaceChildren();
    if (!isOpen()) return;
    const plans = readAll();
    if (!plans.length) { box.append(teaser()); return; }
    if (!plans.some((p) => p.id === sel)) sel = plans[0].id;
    const plan = plans.find((p) => p.id === sel);

    const tabs = el("div", "pl-tabs"); tabs.setAttribute("role", "tablist");
    for (const p of plans) {
      const b = btn("pl-tab" + (p.id === sel ? " is-on" : ""), `${p.emoji} ${p.title}`, null, () => { sel = p.id; ganttLeft = null; hl = null; draw(); });
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(p.id === sel)); tabs.append(b);
    }
    if (plans.length < LIMIT.plans) tabs.append(btn("pl-tab pl-new", "＋ New", "Create a new planner goal", () => openCreator()));

    const pct = planPct(plan), nm = nextMilestone(plan, today());
    const head = el("div", "pl-head");
    const bar = el("div", "pl-prog"); bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100"); bar.setAttribute("aria-valuenow", String(pct)); bar.setAttribute("aria-label", `${plan.title} progress`);
    const fill = el("span"); fill.style.width = pct + "%"; bar.append(fill);
    head.append(el("div", "pl-title", el("strong", "", `${plan.emoji} ${plan.title}`), el("span", "pl-quiet", `${niceDate(plan.start)} → ${niceDate(plan.end)}`)), bar,
      el("p", "pl-quiet", `${pct}% done` + (nm ? ` · Next milestone: ${nm.title} (${shortDate(nm.date)})` : plan.phases.length ? " · All milestones are ticked 🎉" : "")));

    const zoomRow = el("div", "pl-zoom");
    for (const [z, t] of [["weeks", "Weeks"], ["months", "Months"]]) {
      const b = btn("pl-chip" + (zoom === z ? " is-on" : ""), t, `Show the chart by ${t.toLowerCase()}`, () => { zoom = z; ganttLeft = null; draw(); });
      b.setAttribute("aria-pressed", String(zoom === z)); zoomRow.append(b);
    }
    zoomRow.append(btn("pl-chip", "Jump to today", null, () => { ganttLeft = null; draw(); }));

    box.append(tabs, head, zoomRow, drawGantt(plan),
      el("p", "pl-legend", "◇ milestone · ◆ green = ticked · red outline = its date has passed. Tap a bar or diamond to open it."),
      detailsList(plan), settings(plan));
    if (focusKey) { const t = box.querySelector(`[data-fk="${focusKey}"]`); focusKey = null; t?.focus?.({ preventScroll: true }); }
  }

  function teaser() {
    const t = el("div", "pl-teaser");
    t.append(el("p", "pl-lock", "🔒 Full goal planner"),
      el("p", "", "Big goals need a map. Switch on Full planner mode to unlock a Gantt chart here in your calendar, with phases, milestone checks and fireworks when you reach them. Good for learning a language or preparing for an exam like the Chinese HSK."),
      btn("dc-btn primary", "🗺 Create a Full planner goal", null, () => openCreator()));
    return t;
  }

  function detailsList(plan) {
    const wrap = el("div", "pl-list");
    const phases = [...plan.phases].sort((a, b) => a.start.localeCompare(b.start));
    for (const p of phases) {
      const pct = phasePct(p), det = el("details", "pl-phase"); det.dataset.ph = p.id; det.open = openPh.has(p.id);
      det.addEventListener("toggle", () => { det.open ? openPh.add(p.id) : openPh.delete(p.id); });
      const sum = el("summary", "", el("span", "pl-sum-t", p.title), el("span", "pl-pill", `${pct}%`), el("span", "pl-quiet", `${shortDate(p.start)} → ${shortDate(p.end)}`));
      sum.dataset.fk = `ph-${p.id}`; det.append(sum);

      if (!p.ms.length) {
        const l = el("label", "pl-check"); const c = el("input"); c.type = "checkbox"; c.checked = p.done; c.dataset.fk = `done-${p.id}`;
        c.addEventListener("change", () => mutate((pl) => { const ph = planOf(pl, plan.id)?.phases.find((x) => x.id === p.id); if (ph) ph.done = c.checked; }, `done-${p.id}`));
        l.append(c, el("span", "", "This phase is finished")); det.append(l);
      }
      for (const m of [...p.ms].sort((a, b) => a.date.localeCompare(b.date))) {
        const late = !m.done && m.date < today(), row = el("div", "pl-ms-row" + (m.done ? " is-done" : "") + (late ? " is-late" : ""));
        const l = el("label", "pl-check"), c = el("input"); c.type = "checkbox"; c.checked = m.done; c.dataset.fk = `ms-${m.id}`;
        c.addEventListener("change", () => toggleMs(plan.id, p.id, m.id, c.checked));
        l.append(c, el("span", "", el("strong", "", m.title), el("small", "", `${niceDate(m.date)}${late ? " · past its date: tick it or move it" : ""}`)));
        const d = el("input", "dc-input pl-date"); d.type = "date"; d.value = m.date; d.setAttribute("aria-label", `Date for ${m.title}`);
        d.addEventListener("change", () => { if (isDate(d.value)) mutate((pl) => { const x = planOf(pl, plan.id)?.phases.find((q) => q.id === p.id)?.ms.find((q) => q.id === m.id); if (x) x.date = d.value; }, `ms-${m.id}`); });
        row.append(l, d, twoStep("🗑", `Delete milestone ${m.title}`, () => mutate((pl) => { const ph = planOf(pl, plan.id)?.phases.find((q) => q.id === p.id); if (ph) ph.ms = ph.ms.filter((q) => q.id !== m.id); })));
        det.append(row);
      }
      if (p.ms.length < LIMIT.ms) det.append(addMsForm(plan, p));
      det.append(phaseEdit(plan, p));
      wrap.append(det);
    }
    if (plan.phases.length < LIMIT.phases) wrap.append(addPhaseForm(plan));
    return wrap;
  }

  function twoStep(label, aria, run) {
    const b = btn("dc-mini", label, aria);
    b.addEventListener("click", () => {
      if (b.dataset.arm) { run(); return; }
      b.dataset.arm = "1"; b.textContent = "Sure?"; setTimeout(() => { if (b.isConnected) { delete b.dataset.arm; b.textContent = label; } }, 3500);
    });
    return b;
  }

  function addMsForm(plan, p) {
    const f = el("div", "pl-inline");
    const t = el("input", "dc-input"); t.type = "text"; t.maxLength = LIMIT.title; t.placeholder = "Add a milestone check…"; t.setAttribute("aria-label", `New milestone for ${p.title}`);
    const d = el("input", "dc-input pl-date"); d.type = "date"; d.value = p.end; d.setAttribute("aria-label", "Milestone date");
    const go = btn("dc-mini", "＋", "Add milestone", () => {
      if (!text(t.value, 80) || !isDate(d.value)) return;
      mutate((pl) => { const ph = planOf(pl, plan.id)?.phases.find((q) => q.id === p.id); if (ph && ph.ms.length < LIMIT.ms) ph.ms.push({ id: uid(), title: text(t.value, LIMIT.title), date: d.value, done: false }); });
    });
    t.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
    f.append(t, d, go); return f;
  }

  function phaseEdit(plan, p) {
    const d = el("details", "pl-edit"); d.append(el("summary", "", "Edit this phase"));
    const t = el("input", "dc-input"); t.type = "text"; t.maxLength = LIMIT.title; t.value = p.title; t.setAttribute("aria-label", "Phase name");
    const a = el("input", "dc-input"); a.type = "date"; a.value = p.start; a.setAttribute("aria-label", "Phase start");
    const b = el("input", "dc-input"); b.type = "date"; b.value = p.end; b.setAttribute("aria-label", "Phase end");
    const save = btn("dc-btn primary", "Save phase", null, () => {
      if (!text(t.value, 80) || !isDate(a.value) || !isDate(b.value)) return;
      mutate((pl) => { const ph = planOf(pl, plan.id)?.phases.find((q) => q.id === p.id); if (ph) { ph.title = text(t.value, LIMIT.title); ph.start = a.value <= b.value ? a.value : b.value; ph.end = a.value <= b.value ? b.value : a.value; } }, `ph-${p.id}`);
    });
    d.append(t, el("div", "dc-two", el("label", "dc-lab", el("span", "", "Starts"), a), el("label", "dc-lab", el("span", "", "Ends"), b)),
      el("div", "dc-row", save, twoStep("🗑 Delete phase", `Delete phase ${p.title}`, () => mutate((pl) => { const x = planOf(pl, plan.id); if (x) x.phases = x.phases.filter((q) => q.id !== p.id); }))));
    return d;
  }

  function addPhaseForm(plan) {
    const f = el("div", "pl-inline pl-addphase");
    const t = el("input", "dc-input"); t.type = "text"; t.maxLength = LIMIT.title; t.placeholder = "Add a phase (a block of time on the chart)…"; t.setAttribute("aria-label", "New phase name");
    const a = el("input", "dc-input pl-date"); a.type = "date"; a.value = today() > plan.end ? plan.start : today() < plan.start ? plan.start : today(); a.setAttribute("aria-label", "Phase start");
    const b = el("input", "dc-input pl-date"); b.type = "date"; b.value = plan.end; b.setAttribute("aria-label", "Phase end");
    const go = btn("dc-mini", "＋", "Add phase", () => {
      if (!text(t.value, 80) || !isDate(a.value) || !isDate(b.value)) return;
      const id = uid();
      mutate((pl) => { const x = planOf(pl, plan.id); if (x && x.phases.length < LIMIT.phases) x.phases.push({ id, title: text(t.value, LIMIT.title), start: a.value <= b.value ? a.value : b.value, end: a.value <= b.value ? b.value : a.value, done: false, ms: [] }); }, `ph-${id}`);
    });
    t.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
    f.append(t, a, b, go); return f;
  }

  function settings(plan) {
    const d = el("details", "pl-edit pl-plan-edit"); d.append(el("summary", "", "⚙ Plan settings"));
    const t = el("input", "dc-input"); t.type = "text"; t.maxLength = LIMIT.title; t.value = plan.title; t.setAttribute("aria-label", "Plan name");
    const a = el("input", "dc-input"); a.type = "date"; a.value = plan.start; a.setAttribute("aria-label", "Plan start");
    const b = el("input", "dc-input"); b.type = "date"; b.value = plan.end; b.setAttribute("aria-label", "Plan end");
    const save = btn("dc-btn primary", "Save plan", null, () => {
      if (!text(t.value, 80) || !isDate(a.value) || !isDate(b.value)) return;
      mutate((pl) => { const x = planOf(pl, plan.id); if (x) { x.title = text(t.value, LIMIT.title); x.start = a.value <= b.value ? a.value : b.value; x.end = a.value <= b.value ? b.value : a.value; } });
    });
    d.append(t, el("div", "dc-two", el("label", "dc-lab", el("span", "", "Starts"), a), el("label", "dc-lab", el("span", "", "Ends"), b)),
      el("div", "dc-row", save, twoStep("🗑 Delete this plan", `Delete plan ${plan.title}`, () => mutate((pl) => { const i = pl.findIndex((q) => q.id === plan.id); if (i >= 0) pl.splice(i, 1); }))));
    return d;
  }

  // =========================================================
  // Creator dialog ("Full planner mode")
  // =========================================================
  function openCreator(prefill = "") {
    if (!isOpen()) { window.dockCalendar?.toast?.("Unlock your private dock first."); return; }
    document.getElementById("pl-back")?.remove();
    const back = el("div", "dc-back"); back.id = "pl-back";
    const dlg = el("div", "dc-dialog"); dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-modal", "true"); dlg.setAttribute("aria-labelledby", "pl-h"); dlg.tabIndex = -1;
    const opener = document.activeElement;
    const close = () => { document.removeEventListener("keydown", onKey, true); back.remove(); opener?.focus?.(); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    document.addEventListener("keydown", onKey, true);
    back.addEventListener("click", (e) => { if (e.target === back) close(); });

    const tpl = el("select", "dc-input"); tpl.setAttribute("aria-label", "Template");
    for (const [v, l] of [["language", "🗣 Language course"], ["hsk", "🀄 Chinese HSK exam"], ["blank", "🗺 Blank goal (my own phases)"]]) { const o = el("option", "", l); o.value = v; tpl.append(o); }
    const title = el("input", "dc-input"); title.type = "text"; title.maxLength = LIMIT.title; title.value = text(prefill, LIMIT.title); title.setAttribute("aria-label", "Goal name");
    const lang = el("input", "dc-input"); lang.type = "text"; lang.maxLength = 30; lang.placeholder = "For example: French, Bemba, Spanish"; lang.setAttribute("aria-label", "Language");
    const level = el("select", "dc-input"); level.setAttribute("aria-label", "HSK level");
    for (let i = 1; i <= 6; i++) { const o = el("option", "", `HSK ${i} (about ${HSK_WORDS[i - 1]} words)`); o.value = String(i); level.append(o); }
    const start = el("input", "dc-input"); start.type = "date"; start.value = today(); start.setAttribute("aria-label", "Start date");
    const weeks = el("input", "dc-input"); weeks.type = "number"; weeks.min = "2"; weeks.max = "104"; weeks.value = "24"; weeks.setAttribute("aria-label", "Weeks");
    const langRow = el("label", "dc-lab", el("span", "", "Which language?"), lang), lvRow = el("label", "dc-lab", el("span", "", "Exam level"), level);
    const sync = () => {
      langRow.style.display = tpl.value === "language" ? "" : "none"; lvRow.style.display = tpl.value === "hsk" ? "" : "none";
      if (tpl.value === "hsk") weeks.value = String(HSK_WEEKS[Number(level.value) - 1]); else if (tpl.value === "language") weeks.value = "24"; else weeks.value = "12";
    };
    tpl.addEventListener("change", sync); level.addEventListener("change", sync); sync();
    const msg = el("p", "dc-status"); msg.setAttribute("role", "status");
    const go = btn("dc-btn primary", "🗺 Create my planner", null, async () => {
      const plan = build({ tpl: tpl.value, title: title.value, language: lang.value, level: level.value, start: start.value, weeks: weeks.value });
      if (!isDate(start.value)) { msg.textContent = "Please choose a start date."; return; }
      go.disabled = true;
      const ok = await mutate((pl) => { if (pl.length >= LIMIT.plans) return; pl.push(plan); sel = plan.id; ganttLeft = null; hl = null; });
      go.disabled = false;
      if (!ok) { msg.textContent = "Could not save. Please try again."; return; }
      close(); window.dockApi?.switchSection?.("calendar");
      window.dockCalendar?.toast?.("Full planner mode is on. Your Gantt chart is unlocked in the calendar. 🗺");
    });
    dlg.append(
      el("h3", "dc-h", "🗺 Full goal planner mode"),
      el("p", "dc-quiet", "Pick a starting point. Everything can be changed afterwards: dates, phases and milestones."),
      el("label", "dc-lab", el("span", "", "Template"), tpl), el("label", "dc-lab", el("span", "", "Goal name"), title), langRow, lvRow,
      el("div", "dc-two", el("label", "dc-lab", el("span", "", "Starts"), start), el("label", "dc-lab", el("span", "", "Weeks to get there"), weeks)),
      el("p", "dc-quiet", "HSK template uses the classic levels 1 to 6 and a suggested timeline. Adjust it to your own pace and your exam date."),
      el("div", "dc-row", go, btn("dc-btn", "Cancel", null, close)), msg);
    back.append(dlg); document.body.append(back); dlg.focus();
  }

  // =========================================================
  // Hooks for the calendar grid and the selected-day card
  // =========================================================
  function milestonesByDay() {
    const map = {};
    for (const plan of readAll()) for (const p of plan.phases) for (const m of p.ms) (map[m.date] = map[m.date] || []).push({ planId: plan.id, phaseId: p.id, id: m.id, title: m.title, plan: plan.title, emoji: plan.emoji, done: m.done });
    return map;
  }
  function renderDay(card, key, handlers) {
    if (!isOpen()) return;
    const list = milestonesByDay()[key]; if (!list?.length) return;
    const wrap = el("div", "dc-day"); wrap.append(el("div", "dc-day-head", `🎯 Planner milestones (${list.length})`));
    for (const m of list) {
      const l = el("label", "pl-check"), c = el("input"); c.type = "checkbox"; c.checked = m.done;
      c.addEventListener("change", async () => { h = handlers || h; await toggleMs(m.planId, m.phaseId, m.id, c.checked); });
      l.append(c, el("span", "", el("strong", "", m.title), el("small", "", `${m.emoji} ${m.plan}`))); wrap.append(l);
    }
    card.append(wrap);
  }

  function render(model, handlers) { vm = model; h = handlers; draw(); }
  document.addEventListener("yl:theme", () => { try { draw(); } catch { /* not open */ } });
  function clear() { vm = null; sel = null; hl = null; ganttLeft = null; openPh = new Set(); host()?.replaceChildren(); document.getElementById("pl-back")?.remove(); }

  // "Plan it" button in the Goals section
  function wireGoalsButton() {
    const b = document.getElementById("goal-to-planner"); if (!b || b.dataset.wired) return; b.dataset.wired = "1";
    b.addEventListener("click", () => { const v = document.getElementById("new-goal")?.value || ""; openCreator(v); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wireGoalsButton); else wireGoalsButton();

  window.dockPlanner = {
    render, clear, openCreator, milestonesByDay, renderDay, plans: readAll,
    __test: { build, cleanPlan, phasePct, planPct, range, addDays, dayNum },
  };
})();
