// ============================================================
// Youth Ladder Zambia: dock-calendar.js
// Private calendar events inside the encrypted dock, plus:
//   * "Add to my private dock" for public community events
//   * Export your dock calendar as a standard .ics file (Apple, Google, Outlook...)
//   * Import a .ics file from those apps into the dock
// Nothing is sent anywhere. Events live in the dock's encrypted add-on storage
// (window.dockApi.ext "calendar"); files are made and read in the browser.
// Exposes: window.dockCalendar
// ============================================================
(() => {
  "use strict";

  const KEY = "calendar";
  const LIMIT = { events: 500, title: 80, note: 400 };
  const CAT_MS = 2 * 3600e3;                       // Zambia time, UTC+2, no daylight saving
  const pad = (n) => String(n).padStart(2, "0");
  const CRLF = "\r\n";

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }
  const btn = (cls, text, label, onclick) => {
    const b = el("button", cls, text); b.type = "button";
    if (label) b.setAttribute("aria-label", label);
    if (onclick) b.addEventListener("click", onclick);
    return b;
  };

  // ---------- date helpers ----------
  const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
  const isTime = (s) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const addDays = (key, n) => { const d = new Date(Date.parse(key + "T00:00:00Z") + n * 86400e3); return d.toISOString().slice(0, 10); };
  const catWall = (ms) => { const iso = new Date(ms + CAT_MS).toISOString(); return { date: iso.slice(0, 10), time: iso.slice(11, 16) }; };
  const dayNum = (k) => Math.round(Date.parse(k + "T00:00:00Z") / 86400e3);
  const niceDate = (k) => new Date(Date.parse(k + "T12:00:00Z")).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

  // ---------- storage ----------
  const api = () => window.dockApi?.ext;
  const isOpen = () => !!api()?.isOpen?.();

  function clean(x) {
    if (!x || typeof x !== "object") return null;
    const title = String(x.title ?? "").replace(/\s+/g, " ").trim().slice(0, LIMIT.title);
    if (!title || !isDate(x.date)) return null;
    const time = isTime(x.time) ? x.time : "";
    const out = { id: /^[\w-]{1,48}$/.test(String(x.id || "")) ? String(x.id) : uid(), title, date: x.date, time };
    if (isDate(x.endDate) && x.endDate >= x.date) out.endDate = x.endDate;
    if (time && isTime(x.endTime)) out.endTime = x.endTime;
    if (time && x.tz === "CAT") out.tz = "CAT";
    const note = String(x.note ?? "").trim().slice(0, LIMIT.note); if (note) out.note = note;
    const emoji = String(x.emoji ?? "").trim().slice(0, 8); out.emoji = emoji || "📌";
    out.src = ["public", "mine", "imported"].includes(x.src) ? x.src : "mine";
    if (Number.isInteger(x.pid)) out.pid = x.pid;
    return out;
  }
  const sortEv = (a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || ""));
  function readAll() {
    const raw = api()?.read?.(KEY);
    const list = Array.isArray(raw?.events) ? raw.events : [];
    return list.map(clean).filter(Boolean).sort(sortEv).slice(0, LIMIT.events);
  }
  async function writeAll(list) {
    const ok = await api()?.write?.(KEY, { v: 1, events: list.slice(0, LIMIT.events) });
    return !!ok;
  }
  function endKey(ev) { return ev.endDate && ev.endDate > ev.date ? ev.endDate : ev.date; }
  function eventsOn(key) { return readAll().filter((e) => e.date <= key && endKey(e) >= key); }
  function eventsByDay() {
    const map = {};
    for (const e of readAll()) {
      const span = Math.min(60, dayNum(endKey(e)) - dayNum(e.date));
      for (let i = 0; i <= span; i++) { const k = addDays(e.date, i); (map[k] = map[k] || []).push(e); }
    }
    return map;
  }

  async function add(ev) {
    if (!isOpen()) return false;
    const e = clean({ ...ev, id: ev.id || uid() }); if (!e) return false;
    const list = readAll();
    if (list.length >= LIMIT.events) { toast("Your dock calendar is full (500 events). Delete some old ones first."); return false; }
    list.push(e); return writeAll(list);
  }
  async function remove(id) { if (!isOpen()) return false; return writeAll(readAll().filter((e) => e.id !== id)); }

  // =========================================================
  // iCalendar (RFC 5545) writing
  // =========================================================
  const icsEsc = (t) => String(t).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  function fold(line) {
    const enc = new TextEncoder(); if (enc.encode(line).length <= 75) return line;
    let out = "", cur = "", bytes = 0, limit = 75;
    for (const ch of line) { const b = enc.encode(ch).length; if (bytes + b > limit) { out += cur + CRLF + " "; cur = ""; bytes = 0; limit = 74; } cur += ch; bytes += b; }
    return out + cur;
  }
  const stampUtc = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`; };
  const stampDay = (k) => k.replace(/-/g, "");
  const stampFloat = (k, t) => `${k.replace(/-/g, "")}T${t.replace(":", "")}00`;

  // dock event -> neutral ICS shape
  function toIcsShape(e) {
    if (!e.time) return { uid: `${e.id}@dock.youth-ladder`, kind: "day", start: e.date, end: addDays(endKey(e), 1), summary: e.title, desc: e.note };
    if (e.tz === "CAT") {
      const start = Date.parse(`${e.date}T${e.time}:00+02:00`);
      const end = e.endTime ? Date.parse(`${endKey(e)}T${e.endTime}:00+02:00`) : start + 3600e3;
      return { uid: `${e.id}@dock.youth-ladder`, kind: "utc", start, end: end > start ? end : start + 3600e3, summary: e.title, desc: e.note };
    }
    const startF = stampFloat(e.date, e.time);
    let endDay = endKey(e), endT = e.endTime;
    if (!endT) { const mins = Number(e.time.slice(0, 2)) * 60 + Number(e.time.slice(3)) + 60; endT = `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`; if (mins >= 1440) endDay = addDays(endDay, 1); }
    return { uid: `${e.id}@dock.youth-ladder`, kind: "float", start: startF, end: stampFloat(endDay, endT), summary: e.title, desc: e.note };
  }
  function vevent(x, stamp) {
    const L = ["BEGIN:VEVENT", `UID:${x.uid}`, `DTSTAMP:${stamp}`];
    if (x.kind === "day") L.push(`DTSTART;VALUE=DATE:${stampDay(x.start)}`, `DTEND;VALUE=DATE:${stampDay(x.end)}`);
    else if (x.kind === "utc") L.push(`DTSTART:${stampUtc(x.start)}`, `DTEND:${stampUtc(x.end)}`);
    else L.push(`DTSTART:${x.start}`, `DTEND:${x.end}`);
    L.push(`SUMMARY:${icsEsc(x.summary)}`);
    if (x.desc) L.push(`DESCRIPTION:${icsEsc(x.desc)}`);
    L.push("TRANSP:TRANSPARENT", "END:VEVENT");
    return L.map(fold).join(CRLF);
  }
  function buildIcs(shapes, name = "Youth Ladder") {
    const stamp = stampUtc(Date.now());
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Youth Ladder Zambia//Private Dock//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${icsEsc(name)}`]
      .concat(shapes.map((x) => vevent(x, stamp))).concat(["END:VCALENDAR"]).join(CRLF) + CRLF;
  }
  function download(text, filename) {
    const blob = new Blob([text], { type: "text/calendar;charset=utf-8" }), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // public community events (absolute times) -> ICS / Google link / dock event
  function publicShape(p) {
    const start = Date.parse(p.starts_at), end = p.ends_at ? Date.parse(p.ends_at) : start + 3600e3;
    return { uid: `yl-public-${p.id}@youth-ladder`, kind: "utc", start, end: end > start ? end : start + 3600e3, summary: `${p.emoji ? p.emoji + " " : ""}${p.title}`.trim(), desc: p.details || "" };
  }
  const publicIcs = (p) => buildIcs([publicShape(p)], "Youth Ladder event");
  function publicGoogleUrl(p) {
    const s = publicShape(p);
    return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(s.summary) +
      "&dates=" + stampUtc(s.start) + "/" + stampUtc(s.end) + (s.desc ? "&details=" + encodeURIComponent(s.desc) : "") + "&ctz=Africa%2FLusaka";
  }
  function fromPublic(p) {
    const s = catWall(Date.parse(p.starts_at)); const out = { id: `pub-${p.id}`, title: p.title, date: s.date, time: s.time, tz: "CAT", note: p.details || "", emoji: p.emoji || "📌", src: "public", pid: Number(p.id) };
    if (p.ends_at) { const e = catWall(Date.parse(p.ends_at)); out.endDate = e.date; out.endTime = e.time; }
    return out;
  }

  // =========================================================
  // iCalendar reading (import)
  // =========================================================
  const icsUnesc = (t) => String(t).replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
  function tzOffsetMs(ms, tz) {
    const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const q = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(+q.year, +q.month - 1, +q.day, +q.hour, +q.minute, +q.second) - Math.floor(ms / 1000) * 1000;
  }
  function zonedToUtc(y, mo, d, h, mi, tz) {
    const guess = Date.UTC(y, mo - 1, d, h, mi, 0); const u1 = guess - tzOffsetMs(guess, tz); return guess - tzOffsetMs(u1, tz);
  }
  function parseDt(value, params) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value).trim()); if (!m) return null;
    const [, y, mo, d, hh, mi, , z] = m; const dateKey = `${y}-${mo}-${d}`;
    if (hh === undefined || /VALUE=DATE(?!-)/i.test(params)) return { allDay: true, date: dateKey };
    if (z) { const ms = Date.UTC(+y, +mo - 1, +d, +hh, +mi); return { ms, ...catWall(ms), tz: "CAT" }; }
    const tzid = /TZID=([^;:]+)/i.exec(params)?.[1]?.replace(/"/g, "");
    if (tzid) { try { const ms = zonedToUtc(+y, +mo, +d, +hh, +mi, tzid); return { ms, ...catWall(ms), tz: "CAT" }; } catch { /* unknown zone: treat as floating */ } }
    return { date: dateKey, time: `${hh}:${mi}`, tz: "" };
  }
  function parseIcs(text) {
    const lines = String(text).replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
    const events = []; let cur = null, repeating = 0, skipped = 0;
    for (const line of lines) {
      if (/^BEGIN:VEVENT/i.test(line)) { cur = {}; continue; }
      if (/^END:VEVENT/i.test(line)) {
        if (cur) {
          const s = cur.DTSTART, e = cur.DTEND; if (!s || !cur.SUMMARY) { skipped++; cur = null; continue; }
          const ev = { title: icsUnesc(cur.SUMMARY.value), src: "imported", emoji: "📥" };
          const note = [cur.LOCATION ? "📍 " + icsUnesc(cur.LOCATION.value) : "", cur.DESCRIPTION ? icsUnesc(cur.DESCRIPTION.value) : ""].filter(Boolean).join("\n");
          if (note) ev.note = note;
          if (s.allDay) { ev.date = s.date; if (e?.allDay && e.date > addDays(s.date, 1)) ev.endDate = addDays(e.date, -1); }
          else { ev.date = s.date; ev.time = s.time; if (s.tz) ev.tz = s.tz; if (e && !e.allDay) { ev.endDate = e.date; ev.endTime = e.time; } }
          if (cur.RRULE) repeating++;
          const c = clean(ev); if (c) events.push(c); else skipped++;
        }
        cur = null; continue;
      }
      if (!cur) continue;
      const m = /^([A-Za-z0-9-]+)((?:;[^:]*)*):(.*)$/.exec(line); if (!m) continue;
      const name = m[1].toUpperCase(), params = m[2] || "", value = m[3];
      if (name === "DTSTART" || name === "DTEND") { const d = parseDt(value, params); if (d) cur[name] = d; }
      else if (["SUMMARY", "DESCRIPTION", "LOCATION", "RRULE"].includes(name)) cur[name] = { value, params };
    }
    return { events, repeating, skipped };
  }
  async function importText(text) {
    const parsed = parseIcs(text); const list = readAll();
    const keyOf = (e) => `${e.title.toLowerCase()}|${e.date}|${e.time || ""}`;
    const have = new Set(list.map(keyOf)); let added = 0, dup = 0;
    for (const e of parsed.events) {
      if (list.length >= LIMIT.events) break;
      if (have.has(keyOf(e))) { dup++; continue; } have.add(keyOf(e)); list.push(e); added++;
    }
    if (added) await writeAll(list);
    return { added, dup, repeating: parsed.repeating, skipped: parsed.skipped, total: parsed.events.length };
  }

  // =========================================================
  // toast + unlock-then-add flow (used from the community page)
  // =========================================================
  function toast(msg) {
    let t = document.getElementById("dc-toast");
    if (!t) { t = el("div", "dc-toast"); t.id = "dc-toast"; t.setAttribute("role", "status"); t.setAttribute("aria-live", "polite"); document.body.append(t); }
    t.textContent = msg; t.classList.add("is-on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("is-on"), 5500);
  }
  let pending = null;
  async function finishPending() {
    if (!pending || !isOpen()) return;
    const ev = pending; pending = null; toast(await addOrExists(ev));
    window.dockApi?.switchSection?.("calendar");
  }
  document.addEventListener("dock:open", () => { setTimeout(finishPending, 150); });
  document.addEventListener("dock:locked", () => { /* keep the pending add: the person may still unlock */ });

  async function addOrExists(ev) {
    if (typeof ev.pid === "number" && readAll().some((e) => e.pid === ev.pid)) return "That event is already in your private calendar. ✓";
    return (await add(ev)) ? `Added “${ev.title}” to your private dock calendar. 🔒📅` : "Could not add it. Please try again.";
  }
  // Public event -> private dock. Asks the person to unlock the dock first if needed.
  async function addPublic(pub) {
    const ev = fromPublic(pub);
    if (!isOpen()) {
      pending = ev;
      toast("Unlock your private dock to finish adding this event. It stays encrypted on your device.");
      if (typeof window.openDock === "function") window.openDock("calendar"); else toast("The private dock is not available on this page.");
      return "pending";
    }
    const msg = await addOrExists(ev); toast(msg); return msg.includes("already") ? "exists" : msg.startsWith("Added") ? "added" : "error";
  }

  // =========================================================
  // UI inside the dock calendar (called by dock-visuals.js)
  // =========================================================
  function timeLabel(e) {
    if (!e.time) return "All day";
    const z = e.tz === "CAT" ? " CAT" : ""; return e.endTime ? `${e.time}–${e.endTime}${z}` : `${e.time}${z}`;
  }

  function renderDay(card, key, h) {
    const list = eventsOn(key);
    const wrap = el("div", "dc-day"); wrap.append(el("div", "dc-day-head", `📅 Events${list.length ? ` (${list.length})` : ""}`));
    if (!isOpen()) return;
    if (!list.length) wrap.append(el("p", "dc-quiet", "No events on this day."));
    for (const e of list) {
      const row = el("div", "dc-ev");
      row.append(el("span", "dc-ev-e", e.emoji));
      const body = el("div", "dc-ev-body"); body.append(el("strong", "", e.title), el("span", "dc-quiet", `${timeLabel(e)}${e.src === "public" ? " · from the community" : e.src === "imported" ? " · imported" : ""}`));
      if (e.note) body.append(el("span", "dc-ev-note", e.note));
      const acts = el("div", "dc-ev-acts");
      acts.append(btn("dc-mini", "⬇ .ics", `Download ${e.title} for Apple or Google Calendar`, () => { download(buildIcs([toIcsShape(e)], e.title), `${e.title.replace(/[^\w-]+/g, "-").slice(0, 40) || "event"}.ics`); }));
      acts.append(btn("dc-mini", "🗑", `Delete ${e.title}`, async () => { if (await remove(e.id)) h.redraw(); }));
      row.append(body, acts); wrap.append(row);
    }
    const form = el("div", "dc-form hidden");
    const title = el("input", "dc-input"); title.type = "text"; title.maxLength = LIMIT.title; title.placeholder = "Event name"; title.setAttribute("aria-label", "Event name");
    const date = el("input", "dc-input"); date.type = "date"; date.value = key; date.setAttribute("aria-label", "Date");
    const all = el("input"); all.type = "checkbox"; all.checked = true;
    const t1 = el("input", "dc-input"); t1.type = "time"; t1.value = "09:00"; t1.disabled = true; t1.setAttribute("aria-label", "Start time");
    const t2 = el("input", "dc-input"); t2.type = "time"; t2.value = "10:00"; t2.disabled = true; t2.setAttribute("aria-label", "End time");
    all.addEventListener("change", () => { t1.disabled = t2.disabled = all.checked; });
    const emoji = el("input", "dc-input dc-narrow"); emoji.type = "text"; emoji.maxLength = 8; emoji.value = "📌"; emoji.setAttribute("aria-label", "Emoji");
    const note = el("textarea", "dc-input"); note.rows = 2; note.maxLength = LIMIT.note; note.placeholder = "Note (optional)"; note.setAttribute("aria-label", "Note");
    const msg = el("p", "dc-quiet"); msg.setAttribute("role", "status");
    const lab = (txt, ...k) => { const l = el("label", "dc-lab"); l.append(el("span", "", txt), ...k); return l; };
    const allLab = el("label", "dc-check"); allLab.append(all, el("span", "", "All day"));
    const save = btn("dc-btn primary", "Save event", null, async () => {
      if (!title.value.trim()) { msg.textContent = "Please name the event."; return; }
      if (!isDate(date.value)) { msg.textContent = "Please choose a date."; return; }
      if (!all.checked && t2.value && t2.value <= t1.value) { msg.textContent = "The end time must be after the start."; return; }
      const ok = await add({ title: title.value, date: date.value, time: all.checked ? "" : t1.value, endTime: all.checked ? "" : t2.value, note: note.value, emoji: emoji.value, src: "mine" });
      if (ok) h.redraw(); else msg.textContent = "Could not save. Please try again.";
    });
    form.append(title, el("div", "dc-two", lab("Date", date), lab("Emoji", emoji)), allLab, el("div", "dc-two", lab("Starts", t1), lab("Ends", t2)), note,
      el("p", "dc-quiet", "Times are your own local time. Events from the community use Zambia time (CAT)."), el("div", "dc-row", save, btn("dc-btn", "Cancel", null, () => form.classList.add("hidden"))), msg);
    const addBtn = btn("dc-btn", "➕ Add event", null, () => { form.classList.toggle("hidden"); if (!form.classList.contains("hidden")) title.focus(); });
    wrap.append(addBtn, form); card.append(wrap);
  }

  // The "Export / Import" bar + coming-up list under the calendar grid
  function renderTools(box, h, vm) {
    if (!isOpen()) return;
    const wrap = el("div", "dc-tools");
    const upcoming = readAll().filter((e) => endKey(e) >= vm.today).slice(0, 4);
    if (upcoming.length) {
      wrap.append(el("div", "dc-day-head", "⏭ Coming up in my calendar"));
      for (const e of upcoming) {
        const b = btn("dc-up", `${e.emoji} ${e.title} · ${niceDate(e.date)}${e.time ? " " + e.time : ""}`, `Show ${e.title} on the calendar`, () => h.selectDay(e.date));
        wrap.append(b);
      }
    }
    const row = el("div", "dc-row");
    row.append(btn("dc-btn", "📤 Export to Apple / Google Calendar", null, () => openDialog(vm, h)), btn("dc-btn", "📥 Import a calendar file", null, () => openDialog(vm, h, true)));
    wrap.append(row); box.append(wrap);
  }

  function openDialog(vm, h, focusImport) {
    document.getElementById("dc-back")?.remove();
    const back = el("div", "dc-back"); back.id = "dc-back";
    const dlg = el("div", "dc-dialog"); dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-modal", "true"); dlg.setAttribute("aria-labelledby", "dc-title"); dlg.tabIndex = -1;
    const opener = document.activeElement;
    const close = () => { document.removeEventListener("keydown", onKey, true); back.remove(); opener?.focus?.(); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    document.addEventListener("keydown", onKey, true);
    back.addEventListener("click", (e) => { if (e.target === back) close(); });

    const evs = readAll();
    const habitItems = (vm.calendarItems || []).filter((i) => (i.kind === "bad" ? i.slips : i.days).length);
    const hasJournal = (vm.journalDates || []).length;
    const o = { events: el("input"), habits: el("input"), journal: el("input"), planner: el("input") };
    for (const k of Object.keys(o)) o[k].type = "checkbox";
    o.events.checked = evs.length > 0; o.events.disabled = !evs.length;
    o.habits.disabled = !habitItems.length; o.journal.disabled = !hasJournal;
    const plannerMs = Object.entries(window.dockPlanner?.milestonesByDay?.() || {}).flatMap(([d, l]) => l.map((m) => ({ d, ...m })));
    o.planner.disabled = !plannerMs.length;
    const optRow = (input, text, sub) => { const l = el("label", "dc-opt"); l.append(input, el("span", "", ""), ); l.lastChild.append(el("strong", "", text), el("small", "", sub)); return l; };

    const status = el("p", "dc-status"); status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite");
    const dl = btn("dc-btn primary", "⬇ Download calendar file (.ics)", null, () => {
      const shapes = [];
      if (o.events.checked) evs.forEach((e) => shapes.push(toIcsShape(e)));
      const cutoff = addDays(vm.today, -365);
      if (o.habits.checked) {
        for (const it of habitItems) for (const d of (it.kind === "bad" ? it.slips : it.days)) if (d >= cutoff && shapes.length < 1500) shapes.push({ uid: `h-${it.id}-${d}@dock.youth-ladder`, kind: "day", start: d, end: addDays(d, 1), summary: it.kind === "bad" ? `⏳ Slip: ${it.name}` : `✅ ${it.name}` });
      }
      if (o.journal.checked) for (const d of vm.journalDates || []) if (d >= cutoff && shapes.length < 1500) shapes.push({ uid: `j-${d}@dock.youth-ladder`, kind: "day", start: d, end: addDays(d, 1), summary: "📓 Journal entry" });
      if (o.planner.checked) for (const m of plannerMs) if (shapes.length < 1500) shapes.push({ uid: `p-${m.id}@dock.youth-ladder`, kind: "day", start: m.d, end: addDays(m.d, 1), summary: `🎯 ${m.plan}: ${m.title}` });
      if (!shapes.length) { status.textContent = "Choose at least one thing to export."; return; }
      download(buildIcs(shapes, "Youth Ladder (private dock)"), `youth-ladder-calendar-${vm.today}.ics`);
      status.textContent = `Saved a calendar file with ${shapes.length} item${shapes.length === 1 ? "" : "s"}. Now open it in Apple or Google Calendar (steps below).`;
    });

    const file = el("input"); file.type = "file"; file.accept = ".ics,text/calendar"; file.className = "dc-file"; file.id = "dc-file"; file.setAttribute("aria-label", "Choose a calendar file to import");
    file.addEventListener("change", async () => {
      const f = file.files?.[0]; if (!f) return;
      if (f.size > 2e6) { status.textContent = "That file is too big (over 2 MB)."; return; }
      try {
        const r = await importText(await f.text());
        status.textContent = r.total === 0 ? "No events were found in that file." :
          `Imported ${r.added} event${r.added === 1 ? "" : "s"}${r.dup ? `, skipped ${r.dup} already here` : ""}${r.repeating ? `. ${r.repeating} repeating event${r.repeating === 1 ? " was" : "s were"} added once, on the first date` : ""}.`;
        h.redraw();
      } catch { status.textContent = "Could not read that file. Please choose a .ics file."; }
      file.value = "";
    });

    dlg.append(
      el("h3", "dc-h", "📤 Your calendar and Apple / Google Calendar"),
      el("p", "dc-warn", "🔒 Your dock is private and encrypted. A calendar file is not. Once you save it or add it to Apple or Google Calendar, those apps can read it. Only export what you are comfortable sharing with them."),
      optRow(o.events, `My events (${evs.length})`, "Everything you added here, including community events you saved"),
      optRow(o.habits, "Habit check-ins", habitItems.length ? "Names of habits and the days you ticked (last year)" : "No habit check-ins yet"),
      optRow(o.planner, `Planner milestones (${plannerMs.length})`, plannerMs.length ? "Milestone names and dates from your Full goal planner" : "No planner milestones yet"),
      optRow(o.journal, "Journal days", hasJournal ? "Only a 📓 marker on days you wrote. Never the words or drawings" : "No journal entries yet"),
      el("div", "dc-row", dl), status,
      (() => { const d = el("details", "dc-how"); d.append(el("summary", "", "How do I open the file in Apple or Google Calendar?"));
        const ul = el("ul", ""); for (const t of ["iPhone, iPad or Mac (Apple Calendar): tap or open the downloaded file, then choose Add to Calendar.", "Google Calendar (computer): go to calendar.google.com, click ⚙ Settings, then Import & export, choose the file, and Import.", "Outlook and others: use File, then Import (or Open) and pick the .ics file.", "Imports are copies. If you change something later in the dock, export again."]) ul.append(el("li", "", t)); d.append(ul); return d; })(),
      el("h4", "dc-sub", "📥 Bring a calendar into your dock"),
      el("p", "dc-quiet", "In Apple or Google Calendar, export your calendar as a .ics file, then choose it here. It's read in your browser and saved only inside your encrypted dock."),
      (() => { const l = el("label", "dc-btn"); l.setAttribute("for", "dc-file"); l.textContent = "Choose a .ics file"; return l; })(), file,
      el("div", "dc-row", btn("dc-btn", "Close", null, close)));
    back.append(dlg); document.body.append(back);
    if (focusImport) file.focus(); else dlg.focus();
  }

  window.dockCalendar = {
    events: readAll, eventsOn, eventsByDay, add, remove, addPublic, renderDay, renderTools,
    publicIcs, publicGoogleUrl, download, isOpen, toast,
    __test: { buildIcs, parseIcs, toIcsShape, publicShape, fold, clean, fromPublic, zonedToUtc, publicGoogleUrl },
  };
})();
