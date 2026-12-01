// ============================================================
// Youth Ladder Zambia: dock.js  (Private Dock)
// Everything here stays on the device, encrypted with the person's passcode.
// Needs (optional) fx.js for fireworks and dock-visuals.js for graphs and calendar.
// Exposes only window.openDock and window.dockApi.
// ============================================================
(() => {
  "use strict";

  const STORE = "ylz-dock-encrypted";
  const NOTICE_KEY = "dock-notice-accepted";
  const ATTEMPT_KEY = "ylz-dock-attempts";
  const LEGACY_PLAINTEXT = "ylz-private-dock";
  const FORMAT = 2;              // encryption envelope version
  const SCHEMA = 3;              // shape of the data inside
  const KDF_ITER = 600000;
  const LEGACY_ITER = 310000;
  const LIMIT = { journal: 100000, item: 200, items: 200, days: 1100, slips: 200 };
  const IDLE_MS = 5 * 60 * 1000;
  const AWAY_MS = 2 * 60 * 1000;
  const COMMON = new Set(["password", "password1", "12345678", "123456789", "1234567890", "qwertyuiop", "11111111", "00000000", "iloveyou"]);
  const MILESTONES = [21, 30, 60, 90, 120, 180, 270, 365];   // days; then every year
  const EXT_LIMIT = 1500000;                                  // max size of one add-on's data (characters)

  const LISTS = {
    goodHabits:  { box: "good-habits-list", input: "new-good-habit", add: "add-good-habit", icon: "✅", kind: "good" },
    badHabits:   { box: "bad-habits-list",  input: "new-bad-habit",  add: "add-bad-habit",  icon: "⏳", kind: "bad" },
    goals:       { box: "goals-list",       input: "new-goal",       add: "add-goal",       icon: "📚", kind: "goal" },
    resolutions: { box: "resolutions-list", input: "new-resolution", add: "add-resolution", icon: "🏃", kind: "daily" },
  };

  // ---------- tiny helpers ----------
  const $ = (id) => document.getElementById(id);
  const show = (id) => $(id)?.classList.remove("hidden");
  const hide = (id) => $(id)?.classList.add("hidden");
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const aad = (v) => enc.encode("youth-ladder-dock-v" + v);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, LIMIT.item);
  function b64(buf) {
    const bytes = new Uint8Array(buf); let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function toast(msg) {
    let t = $("dock-toast");
    if (!t) {
      t = el("div", "fixed bottom-24 left-1/2 -translate-x-1/2 z-[1200] max-w-sm bg-gray-900 text-white text-sm rounded-xl px-4 py-3 shadow-lg");
      t.id = "dock-toast"; t.setAttribute("role", "status");
      document.body.append(t);
    }
    t.textContent = msg; t.classList.remove("hidden");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), 6000);
  }
  function setStatus(msg, bad) {
    const s = $("dock-status");
    if (s) { s.textContent = msg; s.className = "mr-auto " + (bad ? "text-red-600" : "text-gray-500"); }
  }

  // ---------- date, streak and milestone helpers (pure; tested separately) ----------
  // START-HELPERS
  const pad2 = (n) => String(n).padStart(2, "0");
  const keyOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const todayKey = () => keyOf(new Date());
  const dayNum = (k) => { const [y, m, d] = k.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
  const keyFromNum = (n) => { const d = new Date(n * 86400000); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
  const isDateKey = (k) => typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k) && keyFromNum(dayNum(k)) === k;
  const todayNum = () => dayNum(todayKey());

  // Consecutive days ending today (or yesterday: today is still open)
  function streakOf(days) {
    if (!days.length) return 0;
    const set = new Set(days.map(dayNum)); const t = todayNum();
    let n = set.has(t) ? t : set.has(t - 1) ? t - 1 : null;
    if (n === null) return 0;
    let c = 0; while (set.has(n)) { c++; n--; }
    return c;
  }
  function bestOf(days) {
    const ns = [...new Set(days.map(dayNum))].sort((a, b) => a - b);
    let best = 0, run = 0, prev = null;
    for (const n of ns) { run = prev !== null && n === prev + 1 ? run + 1 : 1; if (run > best) best = run; prev = n; }
    return best;
  }
  function reachedList(n) {
    const out = MILESTONES.filter((m) => m <= n);
    for (let y = 2; y * 365 <= n; y++) out.push(y * 365);
    return out;
  }
  function nextMilestone(n) {
    const m = MILESTONES.find((x) => x > n);
    return m || (Math.floor(n / 365) + 1) * 365;
  }
  function mLabel(n) {
    if (n % 365 === 0) { const y = n / 365; return y === 1 ? "1 year" : `${y} years`; }
    if (n === 21) return "21 days";
    const mo = Math.round(n / 30);
    return mo === 1 ? "1 month" : `${mo} months`;
  }
  // END-HELPERS

  // ---------- data model ----------
  const emptyDock = () => ({
    schema: SCHEMA, journal: "", goodHabits: [], badHabits: [], goals: [], resolutions: [],
    incomeMinor: 0, savingsMinor: 0, goalMinor: 0, goalCelebrated: 0, log: [], updatedAt: 0, ext: {},
  });
  const toMinor = (n) => (Number.isSafeInteger(n) && n >= 0 && n <= 1e14 ? n : 0);
  const clampInt = (n, lo, hi) => (Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : lo);
  const cleanDays = (arr, max) => [...new Set((Array.isArray(arr) ? arr : []).filter(isDateKey))].sort().slice(-max);

  // Add-on data (for example the Money Manager) is kept as-is, but only if it is a sensible size
  function cleanExt(x) {
    const out = {};
    if (x && typeof x === "object" && !Array.isArray(x)) {
      for (const k of Object.keys(x)) {
        if (!/^[a-z][a-z0-9_-]{0,31}$/.test(k)) continue;
        try { if (JSON.stringify(x[k]).length <= EXT_LIMIT) out[k] = x[k]; } catch { /* skip */ }
      }
    }
    return out;
  }

  // Accepts anything (old formats, damaged data) and returns a clean, valid dock.
  function normalize(raw) {
    const d = emptyDock();
    if (!raw || typeof raw !== "object") return d;
    const today = todayKey();
    d.journal = typeof raw.journal === "string" ? raw.journal.slice(0, LIMIT.journal) : "";
    for (const name of Object.keys(LISTS)) {
      const seen = new Set();
      for (const it of Array.isArray(raw[name]) ? raw[name] : []) {
        const text = clean(typeof it === "string" ? it : it?.text);
        if (!text || seen.has(text.toLowerCase())) continue;
        seen.add(text.toLowerCase());
        const days = cleanDays(it?.days, LIMIT.days);
        if (isDateKey(it?.doneOn) && !days.includes(it.doneOn)) days.push(it.doneOn);   // older versions
        days.sort();
        d[name].push({
          id: typeof it?.id === "string" ? it.id : uid(),
          text,
          createdAt: Number(it?.createdAt) || Date.now(),
          done: it?.done === true,
          doneAt: isDateKey(it?.doneAt) ? it.doneAt : "",
          days,
          startedOn: isDateKey(it?.startedOn) ? it.startedOn : today,
          since: isDateKey(it?.since) ? it.since : today,
          slips: cleanDays(it?.slips, LIMIT.slips),
          best: clampInt(it?.best, 0, 100000),
          celebrated: (Array.isArray(it?.celebrated) ? it.celebrated : []).filter(Number.isInteger),
        });
        if (d[name].length >= LIMIT.items) break;
      }
    }
    d.incomeMinor = toMinor(raw.incomeMinor ?? Math.round(Number(raw.monthlyIncome) * 100));
    d.savingsMinor = toMinor(raw.savingsMinor ?? Math.round(Number(raw.totalSavings) * 100));
    d.goalMinor = toMinor(raw.goalMinor);
    d.goalCelebrated = toMinor(raw.goalCelebrated);
    const byDay = new Map();
    for (const e of Array.isArray(raw.log) ? raw.log : []) if (isDateKey(e?.d) && toMinor(e?.m) === e.m) byDay.set(e.d, e.m);
    d.log = [...byDay].map(([k, m]) => ({ d: k, m })).sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-LIMIT.days);
    d.ext = cleanExt(raw.ext);
    return d;
  }

  // ---------- session state (lives only in memory) ----------
  let key = null, salt = null, iter = KDF_ITER, data = null;
  let dirty = false, saveFailed = false, debounce = null, idleTimer = null, hiddenAt = 0;
  let chain = Promise.resolve();
  const exists = () => !!localStorage.getItem(STORE);

  // ---------- crypto ----------
  async function deriveKey(pass, saltBytes, iterations) {
    const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  function validBlob(b) {
    return !!b && typeof b === "object" && typeof b.salt === "string" && typeof b.iv === "string" &&
      typeof b.data === "string" && b.data.length < 4000000 &&
      (b.iter === undefined || (Number.isInteger(b.iter) && b.iter >= 100000 && b.iter <= 2000000));
  }
  async function decryptBlob(blob, pass) {
    try {
      if (!validBlob(blob)) return null;
      const v = Number(blob.v) || 1;
      const s = unb64(blob.salt), it = blob.iter || LEGACY_ITER;
      const k = await deriveKey(pass, s, it);
      const params = { name: "AES-GCM", iv: unb64(blob.iv) };
      if (v >= 2) params.additionalData = aad(v);
      const plain = await crypto.subtle.decrypt(params, k, unb64(blob.data));
      const parsed = JSON.parse(dec.decode(plain));
      return { data: normalize(parsed), key: k, salt: s, iter: it, v, schemaOld: parsed?.schema !== SCHEMA };
    } catch { return null; }
  }

  // ---------- saving (serialised, verified after writing) ----------
  const commit = () => { dirty = true; return save(); };
  function save() { chain = chain.then(doSave); return chain; }
  async function doSave() {
    if (!key || !data) return;
    dirty = false;
    try {
      data.updatedAt = Date.now();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(FORMAT) }, key, enc.encode(JSON.stringify(data)));
      const blob = JSON.stringify({ v: FORMAT, iter, salt: b64(salt), iv: b64(iv), data: b64(ct) });
      localStorage.setItem(STORE, blob);
      if (localStorage.getItem(STORE) !== blob) throw new Error("write could not be verified");
      saveFailed = false;
      setStatus("Saved · encrypted on this device");
    } catch {
      dirty = true;
      if (!saveFailed) toast("⚠ Your latest changes could not be saved (storage may be full or blocked). Use Backup now.");
      saveFailed = true;
      setStatus("⚠ Not saved", true);
    }
  }
  async function flush() {
    clearTimeout(debounce);
    if (key && dirty) await save();
  }

  // ---------- passcode, attempts ----------
  function passcodeProblem(p) {
    if (p.length < 8) return "Your private dock passcode must be at least 8 characters long";
    if (/^(.)\1+$/.test(p) || COMMON.has(p.toLowerCase())) return "That passcode is too easy to guess. Try a few words you will remember.";
    return "";
  }
  function attempts() {
    try { return JSON.parse(localStorage.getItem(ATTEMPT_KEY)) || { n: 0, until: 0 }; } catch { return { n: 0, until: 0 }; }
  }
  const waitLeft = () => Math.max(0, Math.ceil((attempts().until - Date.now()) / 1000));
  function recordFailure() {
    const a = attempts(); a.n += 1;
    a.until = a.n >= 3 ? Date.now() + Math.min(300, 2 ** (a.n - 2)) * 1000 : 0;
    try { localStorage.setItem(ATTEMPT_KEY, JSON.stringify(a)); } catch { /* ignore */ }
  }
  function adopt(r) { key = r.key; salt = r.salt; iter = r.iter; data = r.data; saveFailed = false; }
  async function rekey(pass) {
    salt = crypto.getRandomValues(new Uint8Array(16)); iter = KDF_ITER;
    key = await deriveKey(pass, salt, iter);
    await commit();
  }

  async function setup(p1, p2) {
    const problem = passcodeProblem(p1);
    if (problem) return problem;
    if (p1 !== p2) return "The two passcodes do not match, please re-enter";
    salt = crypto.getRandomValues(new Uint8Array(16)); iter = KDF_ITER;
    key = await deriveKey(p1, salt, iter);
    data = emptyDock();
    try { const old = localStorage.getItem(LEGACY_PLAINTEXT); if (old) data = normalize(JSON.parse(old)); } catch { /* ignore */ }
    saveFailed = false;
    await commit();
    if (saveFailed) { key = salt = data = null; return "Could not save to this device. Free some space or allow site storage, then try again."; }
    localStorage.removeItem(LEGACY_PLAINTEXT);
    localStorage.removeItem("user-dock-passcode-set");
    navigator.storage?.persist?.();
    return "";
  }

  async function unlock(pass) {
    const wait = waitLeft();
    if (wait) return `Too many wrong attempts. Try again in ${wait} seconds.`;
    let blob = null;
    try { blob = JSON.parse(localStorage.getItem(STORE)); } catch { /* ignore */ }
    const res = await decryptBlob(blob, pass);
    if (!res) { recordFailure(); return "Wrong passcode, please try again"; }
    localStorage.removeItem(ATTEMPT_KEY);
    adopt(res);
    if (res.iter < KDF_ITER || res.v < FORMAT) await rekey(pass);   // quietly upgrade older docks
    else if (res.schemaOld) await commit();                          // save the new data layout once
    navigator.storage?.persist?.();
    return "";
  }

  // ---------- locking ----------
  function clearDom() {
    const j = $("private-journal"); if (j) j.value = "";
    for (const id of ["monthly-income", "total-savings", "savings-goal"]) { const i = $(id); if (i) i.value = ""; }
    for (const cfg of Object.values(LISTS)) $(cfg.box)?.replaceChildren();
    $("financial-summary")?.replaceChildren();
    window.dockVisuals?.clear();
    try { document.dispatchEvent(new CustomEvent("dock:locked")); } catch { /* no add-ons listening */ }
    setStatus("Locked");
  }
  async function lock(message, opts = {}) {
    if (!key) return;
    if (!opts.discard) {
      await flush();
      if (saveFailed && !opts.force) {
        toast("⚠ Your dock stayed open because your latest changes could not be saved. Use Backup first.");
        return;
      }
    }
    key = salt = data = null; dirty = false;
    clearTimeout(idleTimer); clearTimeout(debounce);
    clearDom();
    if (["dock", "money"].some((t) => $("tab-" + t) && !$("tab-" + t).classList.contains("hidden"))) window.switchTab?.("feed");
    if (message) toast(message);
  }
  function bump() {
    clearTimeout(idleTimer);
    if (key) idleTimer = setTimeout(() => lock("Your private dock was locked after 5 minutes of inactivity."), IDLE_MS);
  }

  // ---------- milestones and celebrations ----------
  const milestonePower = (m) => { const i = MILESTONES.indexOf(m); return i >= 0 ? i + 2 : 10; };
  // Marks every milestone up to n as celebrated; returns the biggest NEW one (or 0)
  function claimMilestone(item, n) {
    const reached = reachedList(n);
    const fresh = reached.filter((m) => !item.celebrated.includes(m));
    item.celebrated = reached;
    return fresh.length ? Math.max(...fresh) : 0;
  }
  function celebrateMilestone(item, kind, m) {
    window.fx?.celebrate({
      title: kind === "bad" ? `🎉 ${mLabel(m)} free!` : `🎉 ${mLabel(m)} strong!`,
      text: kind === "bad" ? `${item.text}: ${mLabel(m)} without slipping. That takes real strength.` : `${item.text}: ${mLabel(m)} in a row. Keep it going!`,
      power: milestonePower(m),
    });
  }
  // Bad habits gain days just by time passing, so check whenever the dock opens or returns to view
  function checkBadMilestones() {
    if (!data) return;
    let changed = false;
    for (const item of data.badHabits) {
      const m = claimMilestone(item, daysFree(item));
      if (m) { changed = true; celebrateMilestone(item, "bad", m); }
    }
    if (changed) commit();
  }
  const daysFree = (item) => Math.max(0, todayNum() - dayNum(item.since));

  // ---------- view model for graphs and calendar ----------
  function viewModel() {
    const today = todayKey(), t = dayNum(today);
    const checkItems = [...data.goodHabits, ...data.resolutions];
    const wd = (t + 3) % 7, monday = t - wd;   // 1970-01-01 was a Thursday
    const weekly = [];
    for (let w = 7; w >= 0; w--) {
      const start = monday - w * 7; let count = 0;
      for (const i of checkItems) for (const k of i.days) { const n = dayNum(k); if (n >= start && n < start + 7) count++; }
      const [, m, d] = keyFromNum(start).split("-");
      weekly.push({ label: w === 0 ? "Now" : `${d}/${m}`, count, possible: checkItems.length * (w === 0 ? wd + 1 : 7) });
    }
    const streaks = [];
    for (const [list, kind] of [["goodHabits", "good"], ["resolutions", "daily"]]) {
      for (const i of data[list]) { const cur = streakOf(i.days), nx = nextMilestone(cur); streaks.push({ id: i.id, name: i.text, kind, current: cur, best: bestOf(i.days), next: nx, nextLabel: mLabel(nx) }); }
    }
    for (const i of data.badHabits) { const cur = daysFree(i), nx = nextMilestone(cur); streaks.push({ id: i.id, name: i.text, kind: "bad", current: cur, best: Math.max(i.best, cur), next: nx, nextLabel: mLabel(nx) }); }
    const calendarItems = [
      ...data.goodHabits.map((i) => ({ id: i.id, name: i.text, kind: "good", days: i.days, slips: [], startedOn: i.startedOn })),
      ...data.resolutions.map((i) => ({ id: i.id, name: i.text, kind: "daily", days: i.days, slips: [], startedOn: i.startedOn })),
      ...data.badHabits.map((i) => ({ id: i.id, name: i.text, kind: "bad", days: [], slips: i.slips, startedOn: i.startedOn })),
    ];
    return { today, weekly, streaks, calendarItems, savings: { log: data.log, goal: data.goalMinor, current: data.savingsMinor } };
  }
  function renderVisuals() {
    if (data) window.dockVisuals?.render(viewModel(), { toggleDay: toggleDayById, fmt });
  }

  // ---------- rendering ----------
  function renderList(name) {
    const cfg = LISTS[name], box = $(cfg.box);
    if (!box || !data) return;
    box.replaceChildren();
    if (!data[name].length) { box.append(el("p", "text-sm text-gray-400 italic", "Nothing here yet.")); return; }
    const today = todayKey();
    for (const item of data[name]) {
      const row = el("div", "dock-row");
      const mid = el("div", "dock-row-main");
      let checked = false;
      if (cfg.kind === "good" || cfg.kind === "daily") {
        checked = item.days.includes(today);
        const cur = streakOf(item.days), nx = nextMilestone(cur);
        mid.append(el("span", "dock-row-text" + (checked ? " is-done" : ""), `${cfg.icon} ${item.text}`));
        mid.append(el("small", "dock-row-hint", `🔥 ${cur} day${cur === 1 ? "" : "s"} in a row · ${nx - cur} to ${mLabel(nx)}`));
      } else if (cfg.kind === "goal") {
        checked = item.done;
        mid.append(el("span", "dock-row-text" + (checked ? " is-done" : ""), `${cfg.icon} ${item.text}`));
      } else {
        const n = daysFree(item), nx = nextMilestone(n);
        mid.append(el("span", "dock-row-text", `${cfg.icon} ${item.text}`));
        mid.append(el("small", "dock-row-hint", `${n} day${n === 1 ? "" : "s"} free · ${nx - n} to ${mLabel(nx)}`));
      }
      if (cfg.kind !== "bad") {
        const cb = el("input"); cb.type = "checkbox"; cb.checked = checked;
        cb.dataset.act = cfg.kind === "goal" ? "goal" : "day"; cb.dataset.list = name; cb.dataset.id = item.id;
        cb.setAttribute("aria-label", (cfg.kind === "goal" ? "Mark achieved: " : "Done today: ") + item.text);
        row.append(cb);
      }
      row.append(mid);
      if (cfg.kind === "bad") {
        const s = el("button", "dock-slip", "I slipped"); s.type = "button";
        s.dataset.act = "slip"; s.dataset.list = name; s.dataset.id = item.id;
        s.setAttribute("aria-label", "I slipped: " + item.text);
        row.append(s);
      }
      const del = el("button", "dock-del", "✕"); del.type = "button";
      del.dataset.act = "delete"; del.dataset.list = name; del.dataset.id = item.id;
      del.setAttribute("aria-label", "Delete: " + item.text);
      row.append(del);
      box.append(row);
    }
  }
  const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "ZMW" });
  const fmt = (minor) => money.format(minor / 100);
  function renderFinance() {
    if (!data) return;
    const set = (id, minor) => { const i = $(id); if (i) i.value = minor ? String(minor / 100) : ""; };
    set("monthly-income", data.incomeMinor); set("total-savings", data.savingsMinor); set("savings-goal", data.goalMinor);
    const box = $("financial-summary"); if (!box) return;
    box.replaceChildren(
      el("p", "", `💵 Monthly income: ${fmt(data.incomeMinor)}`),
      el("p", "", `🏦 Total savings: ${fmt(data.savingsMinor)}`));
    if (data.goalMinor > 0) box.append(el("p", "", `🎯 Savings goal: ${fmt(data.goalMinor)}`));
    if (data.incomeMinor > 0) box.append(el("p", "", `⏱ Your savings equal about ${(data.savingsMinor / data.incomeMinor).toFixed(1)} months of income`));
  }
  function renderAll() {
    const j = $("private-journal");
    if (j && data) { j.maxLength = LIMIT.journal; j.value = data.journal; }
    for (const name of Object.keys(LISTS)) renderList(name);
    renderFinance();
    renderVisuals();
  }
  function parseMoney(input) {
    if (!input) return 0;
    if (input.validity?.badInput) return null;
    const s = input.value.replace(/[,\s]/g, "");
    if (s === "") return 0;
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return null;
    const [whole, frac = ""] = s.split(".");
    return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  }

  // ---------- list actions ----------
  const requireOpen = () => { if (key && data) return true; toast("Please unlock your private dock first"); return false; };
  const findItem = (name, id) => (LISTS[name] ? data[name].find((i) => i.id === id) : undefined);

  async function addItem(name) {
    if (!requireOpen()) return;
    const cfg = LISTS[name], input = $(cfg.input), text = clean(input.value);
    if (!text) return toast("Please enter some content first");
    if (data[name].length >= LIMIT.items) return toast(`This list is full (${LIMIT.items} items). Delete some first.`);
    if (data[name].some((i) => i.text.toLowerCase() === text.toLowerCase())) return toast("That is already on the list");
    const today = todayKey();
    data[name].push({ id: uid(), text, createdAt: Date.now(), done: false, doneAt: "", days: [], startedOn: today, since: today, slips: [], best: 0, celebrated: [] });
    input.value = "";
    renderList(name); renderVisuals();
    await commit();
  }

  // Tick or untick one day of a habit/resolution (today from the list, any past day from the calendar)
  async function toggleDay(name, id, dayKey) {
    if (!requireOpen()) return;
    const item = findItem(name, id), kind = LISTS[name]?.kind;
    if (!item || (kind !== "good" && kind !== "daily") || !isDateKey(dayKey) || dayNum(dayKey) > todayNum()) return;
    const had = item.days.includes(dayKey);
    item.days = had ? item.days.filter((k) => k !== dayKey) : [...item.days, dayKey].sort().slice(-LIMIT.days);
    const m = claimMilestone(item, streakOf(item.days));
    renderList(name); renderVisuals();
    await commit();
    if (!had && m && !saveFailed) celebrateMilestone(item, kind, m);
  }
  function toggleDayById(id, dayKey) {
    for (const name of ["goodHabits", "resolutions"]) if (data?.[name].some((i) => i.id === id)) return toggleDay(name, id, dayKey);
  }
  async function toggleGoal(name, id, checked) {
    if (!requireOpen()) return;
    const item = findItem(name, id); if (!item) return;
    item.done = checked; item.doneAt = checked ? todayKey() : "";
    renderList(name);
    await commit();
  }
  async function slipHabit(name, id) {
    if (!requireOpen()) return;
    const item = findItem(name, id); if (!item) return;
    if (!confirm(`Restart the count for "${item.text}"? Slipping happens. Every restart still counts.`)) return;
    const t = todayKey();
    item.best = Math.max(item.best, daysFree(item));
    if (!item.slips.includes(t)) item.slips = [...item.slips, t].sort().slice(-LIMIT.slips);
    item.since = t; item.celebrated = [];
    renderList(name); renderVisuals();
    await commit();
    toast("Count restarted. Day one begins now, you've got this.");
  }
  async function removeItem(name, id) {
    if (!requireOpen() || !LISTS[name]) return;
    if (!confirm("Delete this item?")) return;
    data[name] = data[name].filter((i) => i.id !== id);
    renderList(name); renderVisuals();
    await commit();
  }

  // ---------- small password dialog (so passcodes are never typed into prompt()) ----------
  function askSecrets(title, labels) {
    return new Promise((resolve) => {
      const wrap = el("div", "fixed inset-0 bg-black/75 flex items-center justify-center z-[1100] p-4");
      const card = el("form", "bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl");
      card.append(el("h2", "text-xl font-bold text-gray-800 mb-4", title));
      const inputs = labels.map((l) => {
        const i = el("input", "w-full border-2 border-gray-200 rounded-xl p-3 mb-3");
        i.type = "password"; i.placeholder = l; i.autocomplete = "off"; i.setAttribute("aria-label", l);
        card.append(i); return i;
      });
      const row = el("div", "flex gap-2");
      const cancel = el("button", "flex-1 bg-gray-100 rounded-xl py-3 font-bold", "Cancel"); cancel.type = "button";
      const ok = el("button", "flex-1 bg-green-600 text-white rounded-xl py-3 font-bold", "Continue"); ok.type = "submit";
      row.append(cancel, ok); card.append(row); wrap.append(card); document.body.append(wrap);
      const done = (v) => { wrap.remove(); resolve(v); };
      cancel.onclick = () => done(null);
      card.onsubmit = (e) => { e.preventDefault(); done(inputs.map((i) => i.value.trim())); };
      wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") done(null); });
      inputs[0].focus();
    });
  }
  async function withBusy(btn, fn) {
    if (btn.disabled) return;
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = "Working…";
    try { await fn(); } finally { btn.disabled = false; btn.textContent = label; }
  }

  // ---------- toolbar actions ----------
  async function changePasscode() {
    if (!requireOpen()) return;
    const v = await askSecrets("Change passcode", ["Current passcode", "New passcode (minimum 8 characters)", "Confirm new passcode"]);
    if (!v) return;
    const [cur, n1, n2] = v;
    await flush();
    let blob = null; try { blob = JSON.parse(localStorage.getItem(STORE)); } catch { /* ignore */ }
    if (!(await decryptBlob(blob, cur))) return toast("Your current passcode is wrong");
    const problem = passcodeProblem(n1);
    if (problem) return toast(problem);
    if (n1 !== n2) return toast("The new passcodes do not match");
    await rekey(n1);
    if (!saveFailed) toast("Passcode changed. Old backup files still need the OLD passcode, so make a new backup.");
  }
  function download(filename, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = el("a"); a.href = url; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  async function backup() {
    if (!requireOpen()) return;
    await flush();
    const blob = localStorage.getItem(STORE);
    if (!blob || saveFailed) return toast("Could not read your saved dock, so no backup was made");
    download(`youth-ladder-dock-backup-${todayKey()}.json`, JSON.stringify(
      { app: "youth-ladder-dock", format: FORMAT, exportedAt: new Date().toISOString(), blob: JSON.parse(blob) }, null, 2));
    toast("Encrypted backup downloaded. You need your passcode to restore it.");
  }
  async function restore(file) {
    if (!file) return;
    if (file.size > 3000000) return toast("That file is too large to be a dock backup");
    let parsed = null;
    try { parsed = JSON.parse(await file.text()); } catch { /* ignore */ }
    if (parsed?.app !== "youth-ladder-dock" || !validBlob(parsed.blob)) return toast("That is not a valid dock backup file");
    const v = await askSecrets("Restore backup", ["Passcode this backup was made with"]);
    if (!v) return;
    const res = await decryptBlob(parsed.blob, v[0]);
    if (!res) return toast("Wrong passcode, or the backup file is damaged");
    if ((exists() || key) && !confirm("This replaces everything currently in your dock with the backup. Continue?")) return;
    adopt(res);
    await rekey(v[0]);
    if (saveFailed) return;
    for (const id of ["dock-first-setup-modal", "dock-unlock-modal"]) hide(id);
    localStorage.removeItem(ATTEMPT_KEY);
    toast("Backup restored.");
    openDock();
  }
  function wipe() {
    key = salt = data = null; dirty = false;
    clearTimeout(idleTimer); clearTimeout(debounce);
    localStorage.removeItem(STORE); localStorage.removeItem(ATTEMPT_KEY);
    clearDom();
  }
  function eraseDock() {
    if (!confirm("This permanently deletes your private dock from this device. Without a backup it cannot be recovered.")) return;
    if (prompt("Type ERASE to confirm.") !== "ERASE") return;
    wipe();
    hide("dock-unlock-modal");
    toast("Your private dock was erased. You can start a new one.");
  }

  // ---------- opening ----------
  let pendingTarget = "dock";
  function enterDock() {
    const target = pendingTarget; pendingTarget = "dock";
    window.switchTab?.(target);
    renderAll();
    setStatus("Unlocked · encrypted on this device");
    bump();
    checkBadMilestones();
    if (target !== "dock" && !window.FM) toast("The Money Manager files did not load. Please refresh the page, and check the finance files are uploaded.");
    if (target !== "dock") { try { document.dispatchEvent(new CustomEvent("dock:open", { detail: { target } })); } catch { /* ignore */ } }
  }
  function openDock() {
    if (!window.crypto?.subtle) return toast("This browser cannot do the encryption the private dock needs. Try a current browser over https.");
    if (!exists()) return show("dock-first-setup-modal");
    if (localStorage.getItem(NOTICE_KEY) !== "true") return show("dock-warning-modal");
    if (key) return enterDock();
    show("dock-unlock-modal");
    $("dock-unlock-key")?.focus();
  }

  // ---------- one-time UI wiring ----------
  function injectUI() {
    const tab = $("tab-dock");
    if (tab && !$("dock-toolbar")) {
      const bar = el("div", "flex flex-wrap items-center gap-2 mb-4 text-sm");
      bar.id = "dock-toolbar";
      const status = el("span", "mr-auto text-gray-500"); status.id = "dock-status"; status.setAttribute("role", "status");
      bar.append(status);
      for (const [act, label] of [["lock", "Lock now"], ["backup", "Backup"], ["restore", "Restore"], ["passcode", "Change passcode"]]) {
        const b = el("button", "px-3 py-1 bg-gray-100 rounded-lg", label); b.type = "button"; b.dataset.dock = act; bar.append(b);
      }
      const h = tab.querySelector("h2");
      (h ? h.after(bar) : tab.prepend(bar));
    }
    if (!$("dock-restore-file")) {
      const f = el("input", "hidden"); f.type = "file"; f.id = "dock-restore-file"; f.accept = "application/json,.json";
      f.addEventListener("change", () => { restore(f.files[0]); f.value = ""; });
      document.body.append(f);
    }
    const addLink = (modalId, act, label) => {
      const card = $(modalId)?.firstElementChild;
      if (card && !card.querySelector(`[data-dock="${act}"]`)) {
        const b = el("button", "mt-3 w-full text-sm text-gray-500 underline", label); b.type = "button"; b.dataset.dock = act; card.append(b);
      }
    };
    addLink("dock-first-setup-modal", "restore", "Restore from a backup file");
    addLink("dock-unlock-modal", "restore", "Restore from a backup file");
    addLink("dock-unlock-modal", "erase", "Forgot your passcode? Erase this dock and start over");
    for (const id of ["monthly-income", "total-savings", "savings-goal"]) { $(id)?.setAttribute("step", "0.01"); $(id)?.setAttribute("min", "0"); }
  }

  function init() {
    injectUI();

    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-dock]"); if (!b) return;
      ({
        lock: () => lock("Your private dock is locked."),
        backup, passcode: changePasscode, erase: eraseDock,
        restore: () => $("dock-restore-file").click(),
      })[b.dataset.dock]?.();
    });

    $("confirm-first-dock-key")?.addEventListener("click", (e) => withBusy(e.currentTarget, async () => {
      const msg = await setup($("first-dock-key-1").value.trim(), $("first-dock-key-2").value.trim());
      if (msg) return alert(msg);
      $("first-dock-key-1").value = ""; $("first-dock-key-2").value = "";
      hide("dock-first-setup-modal");
      alert("Your private dock passcode is set. Please remember it: it cannot be recovered. Use Backup inside the dock to keep a safe copy.");
      openDock();
    }));
    $("accept-dock-warning")?.addEventListener("click", () => {
      localStorage.setItem(NOTICE_KEY, "true");
      hide("dock-warning-modal");
      openDock();
    });
    $("unlock-dock")?.addEventListener("click", (e) => withBusy(e.currentTarget, async () => {
      const input = $("dock-unlock-key");
      const msg = await unlock(input.value.trim());
      if (msg) return alert(msg);
      input.value = "";
      hide("dock-unlock-modal");
      enterDock();
    }));
    for (const [inputId, btnId] of [["dock-unlock-key", "unlock-dock"], ["first-dock-key-2", "confirm-first-dock-key"]]) {
      $(inputId)?.addEventListener("keydown", (e) => { if (e.key === "Enter") $(btnId)?.click(); });
    }

    // Journal: autosaves 1 second after you stop typing
    const journal = $("private-journal");
    journal?.addEventListener("input", () => {
      if (!key || !data) return;
      data.journal = journal.value.slice(0, LIMIT.journal);
      dirty = true; setStatus("Unsaved changes…");
      clearTimeout(debounce); debounce = setTimeout(save, 1000);
    });
    $("save-journal")?.addEventListener("click", async () => {
      if (!requireOpen()) return;
      data.journal = journal.value.slice(0, LIMIT.journal);
      await commit();
      if (!saveFailed) toast("Private journal saved");
    });

    // Lists: add (button or Enter), tick, slip, delete
    for (const [name, cfg] of Object.entries(LISTS)) {
      $(cfg.add)?.addEventListener("click", () => addItem(name));
      $(cfg.input)?.addEventListener("keydown", (e) => { if (e.key === "Enter") addItem(name); });
      $(cfg.input)?.setAttribute("maxlength", String(LIMIT.item));
    }
    const tab = $("tab-dock");
    tab?.addEventListener("change", (e) => {
      const t = e.target, act = t.dataset?.act;
      if (act === "day") toggleDay(t.dataset.list, t.dataset.id, todayKey());
      else if (act === "goal") toggleGoal(t.dataset.list, t.dataset.id, t.checked);
    });
    tab?.addEventListener("click", (e) => {
      const t = e.target.closest("[data-act]"); if (!t) return;
      if (t.dataset.act === "delete") removeItem(t.dataset.list, t.dataset.id);
      else if (t.dataset.act === "slip") slipHabit(t.dataset.list, t.dataset.id);
    });

    $("save-finances")?.addEventListener("click", async () => {
      if (!requireOpen()) return;
      const inc = parseMoney($("monthly-income")), sav = parseMoney($("total-savings")), goal = parseMoney($("savings-goal"));
      if (inc === null || sav === null || goal === null) return toast("Please enter valid amounts: numbers only, up to 2 decimals");
      data.incomeMinor = inc; data.savingsMinor = sav; data.goalMinor = goal;
      const t = todayKey(), at = data.log.findIndex((e) => e.d === t);
      if (at >= 0) data.log[at].m = sav; else data.log = [...data.log, { d: t, m: sav }].slice(-LIMIT.days);
      let reached = false;
      if (goal > 0 && sav >= goal) { if (data.goalCelebrated !== goal) { reached = true; data.goalCelebrated = goal; } }
      else data.goalCelebrated = 0;                // below the goal: ready to celebrate again later
      renderFinance(); renderVisuals();
      await commit();
      if (saveFailed) return;
      if (reached) window.fx?.celebrate({ title: "🎯 Savings goal reached!", text: `You saved ${fmt(sav)}. That is real discipline.`, power: 9 });
      else toast("Financial data saved");
    });

    // Safety nets
    for (const ev of ["pointerdown", "keydown", "touchstart", "scroll"]) document.addEventListener(ev, bump, { capture: true, passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { hiddenAt = Date.now(); flush(); return; }
      if (key && hiddenAt && Date.now() - hiddenAt > AWAY_MS) lock("Your private dock was locked while you were away.");
      else if (key && data) { renderAll(); checkBadMilestones(); }   // refreshes "today" after midnight
      hiddenAt = 0;
    });
    window.addEventListener("pagehide", () => { if (dirty) save(); });
    window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
    window.addEventListener("storage", (e) => {
      if ((e.key === STORE || e.key === null) && key) lock("Your dock was changed in another tab, so it was locked. Unlock it again to see the latest version.", { discard: true });
    });
  }

  // Add-on storage: separate code keeps its own data inside the same encrypted dock
  const ext = {
    isOpen: () => !!(key && data),
    read: (name) => (key && data ? data.ext[name] : undefined),
    async write(name, value) {
      if (!requireOpen() || !/^[a-z][a-z0-9_-]{0,31}$/.test(name)) return false;
      let size = 0;
      try { size = JSON.stringify(value).length; } catch { return false; }
      if (size > EXT_LIMIT) { toast("This section is full. Download a report and delete older entries."); return false; }
      data.ext[name] = value;
      await commit();
      return !saveFailed;
    },
  };
  const openTarget = (target) => { pendingTarget = typeof target === "string" ? target : "dock"; return openDock(); };
  window.openDock = openTarget;
  window.dockApi = { open: openTarget, lock, exists, erase: wipe, ext };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
