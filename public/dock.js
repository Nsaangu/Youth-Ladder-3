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
  const NEWER_MSG = "This dock was saved by a newer version of the app. Nothing has been changed. Please refresh or update the app, then unlock again.";
  const KDF_ITER = 600000;
  const LEGACY_ITER = 310000;
  const LIMIT = { journal: 100000, item: 200, items: 200, days: 1100, slips: 200 };
  const IDLE_MS = 5 * 60 * 1000;
  const AWAY_MS = 2 * 60 * 1000;
  const COMMON = new Set(["password", "password1", "12345678", "123456789", "1234567890", "qwertyuiop", "11111111", "00000000", "iloveyou", "password12", "password123", "passw0rd", "87654321", "qwertyui", "qwerty123", "iloveyou1", "letmein1", "welcome1", "welcome123", "admin123", "abc12345", "abcd1234", "zambia123", "lusaka123", "football1", "princess1", "monkey123", "dragon123", "sunshine1", "master123", "superman1", "whatever1", "trustno1", "changeme", "mydock123", "private123", "asdfghjkl", "zxcvbnm1", "1q2w3e4r", "1qaz2wsx"]);
  const MILESTONES = [21, 30, 60, 90, 120, 180, 270, 365];   // days; then every year
  const EXT_LIMIT = 1500000;                                  // max size of one add-on's data (characters)

  const LISTS = {
    goodHabits:  { box: "good-habits-list", input: "new-good-habit", add: "add-good-habit", icon: "✅", kind: "good" },
    badHabits:   { box: "bad-habits-list",  input: "new-bad-habit",  add: "add-bad-habit",  icon: "⏳", kind: "bad" },
    goals:       { box: "goals-list",       input: "new-goal",       add: "add-goal",       icon: "📚", kind: "goal" },
    resolutions: { box: "resolutions-list", input: "new-resolution", add: "add-resolution", icon: "🏃", kind: "daily" },
  };

  const DOCK_SECTIONS = [
    { id: "calendar",    icon: "📅", label: "Calendar",    title: "📅 Calendar & Goal Progress" },
    { id: "journal",     icon: "📓", label: "Journal",     title: "📓 Private Journal" },
    { id: "goodHabits",  icon: "✅", label: "Good Habits", title: "✅ Good Habits to Build" },
    { id: "badHabits",   icon: "⏳", label: "Bad Habits",  title: "⏳ Bad Habits to Break" },
    { id: "goals",       icon: "📚", label: "Goals",       title: "📚 Personal Growth Goals" },
    { id: "resolutions", icon: "🏃", label: "Resolutions", title: "🏃 Daily Resolutions" },
    { id: "money",       icon: "💰", label: "Money",       title: "💰 Money Manager" },
  ];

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

  const DAY_EMOJIS = ["😊", "😄", "🤩", "😌", "🥳", "💪", "🙏", "🥰", "😎", "🤔", "😴", "😅", "😔", "😢", "😤", "😰", "🔥", "🌱", "💡", "📚", "💰", "🏃", "🎵", "❤️"];
  const POSITIVE_EMOJIS = new Set(["😊", "😄", "🤩", "😌", "🥳", "💪", "🙏", "🥰", "😎", "🔥", "🌱", "💡", "📚", "💰", "🏃", "🎵", "❤️"]);
  const NEGATIVE_EMOJIS = new Set(["😔", "😢", "😤", "😰"]);
  const isIPad = () => /iPad/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isPhoneJournalUI = () => !isIPad() && window.innerWidth < 768;

  // ---------- data model ----------
  const STROKE_KINDS = new Set(["pen", "ball", "pencil", "hl", "erase"]);
  const LEGACY_Y = 0.2467;   // old pad was ~600x185: squeeze its height into the top of the new 4:5 page so nothing is stretched
  function cleanStrokes(list, legacyOk) {
    if (!Array.isArray(list)) return [];
    const r4 = (n) => Math.round(n * 10000) / 10000;
    return list.slice(0, 600).map((st) => {
      if (!st || !Array.isArray(st.pts)) return null;
      const legacy = !!legacyOk && typeof st.k !== "string";
      const kind = legacy ? (st.c === "__erase__" ? "erase" : "ball") : (STROKE_KINDS.has(st.k) ? st.k : (st.c === "__erase__" ? "erase" : "ball"));
      const ySc = legacy ? LEGACY_Y : 1;
      const pts = st.pts.slice(0, 2500).map((p) => (Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
        ? [r4(Math.max(0, Math.min(1, Number(p[0])))), r4(Math.max(0, Math.min(1, Number(p[1]) * ySc))), Math.max(0.05, Math.min(1, Number(p[2] ?? 0.5)))]
        : null)).filter(Boolean);
      if (!pts.length) return null;
      const out = { c: typeof st.c === "string" ? st.c.slice(0, 16) : "#2b2b2b", w: Math.max(1, Math.min(48, Number(st.w) || 2.5)), k: kind, pts };
      if (st.sh) out.sh = 1;
      return out;
    }).filter(Boolean);
  }
  const emptyDock = () => ({
    schema: SCHEMA, journal: "", journalEntries: {}, journalMoods: {}, journalSketches: {}, journalExtras: {}, goodHabits: [], badHabits: [], goals: [], resolutions: [],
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
    if (raw.journalEntries && typeof raw.journalEntries === "object" && !Array.isArray(raw.journalEntries)) {
      const keys = Object.keys(raw.journalEntries).filter(isDateKey).sort().slice(-LIMIT.days);
      for (const k of keys) {
        const v = raw.journalEntries[k];
        if (typeof v === "string" && v.trim()) d.journalEntries[k] = v.slice(0, LIMIT.journal);
      }
    }
    if (d.journal.trim() && Object.keys(d.journalEntries).length === 0) {
      d.journalEntries[today] = d.journal;
    }
    if (raw.journalMoods && typeof raw.journalMoods === "object" && !Array.isArray(raw.journalMoods)) {
      const mKeys = Object.keys(raw.journalMoods).filter(isDateKey).sort().slice(-LIMIT.days);
      for (const k of mKeys) {
        const arr = Array.isArray(raw.journalMoods[k]) ? raw.journalMoods[k].filter((x) => typeof x === "string" && x.length <= 8).slice(0, 3) : [];
        if (arr.length) d.journalMoods[k] = arr;
      }
    }
    if (raw.journalSketches && typeof raw.journalSketches === "object" && !Array.isArray(raw.journalSketches)) {
      const sKeys = Object.keys(raw.journalSketches).filter(isDateKey).sort().slice(-LIMIT.days);
      for (const k of sKeys) {
        const strokes = cleanStrokes(raw.journalSketches[k], true);
        if (strokes.length) d.journalSketches[k] = strokes;
      }
    }
    // extra entries written on the same date (each has its own text and sketch)
    if (raw.journalExtras && typeof raw.journalExtras === "object" && !Array.isArray(raw.journalExtras)) {
      const eKeys = Object.keys(raw.journalExtras).filter(isDateKey).sort().slice(-LIMIT.days);
      for (const k of eKeys) {
        const list = Array.isArray(raw.journalExtras[k]) ? raw.journalExtras[k].slice(0, 8).map((x) => {
          if (!x || typeof x !== "object") return null;
          const text = typeof x.text === "string" ? x.text.slice(0, LIMIT.journal) : "";
          const strokes = cleanStrokes(x.strokes, false);
          if (!text.trim() && !strokes.length) return null;      // empty drafts are dropped
          const id = /^[\w-]{4,40}$/.test(String(x.id || "")) ? String(x.id) : uid().replace(/[^\w-]/g, "").slice(0, 36);
          const ms = typeof x.t === "string" ? Date.parse(x.t) : NaN;
          return { id, t: Number.isNaN(ms) ? "" : new Date(ms).toISOString(), text, strokes };
        }).filter(Boolean) : [];
        if (list.length) d.journalExtras[k] = list;
      }
    }
    for (const name of Object.keys(LISTS)) {
      const seen = new Set();
      for (const it of Array.isArray(raw[name]) ? raw[name] : []) {
        const text = clean(typeof it === "string" ? it : it?.text);
        if (!text || seen.has(text.toLowerCase())) continue;
        seen.add(text.toLowerCase());
        const days = cleanDays(it?.days, LIMIT.days);
        if (isDateKey(it?.doneOn) && !days.includes(it.doneOn)) days.push(it.doneOn);   // older versions
        days.sort();
        const doneFlag = it?.done === true;
        const progress = doneFlag ? 100 : clampInt(it?.progress, 0, 100);
        d[name].push({
          id: typeof it?.id === "string" ? it.id : uid(),
          text,
          createdAt: Number(it?.createdAt) || Date.now(),
          done: doneFlag || progress >= 100,
          doneAt: isDateKey(it?.doneAt) ? it.doneAt : "",
          progress: doneFlag ? 100 : progress,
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
  let activeSection = "calendar";
  let journalDate = todayKey();
  let journalCalMonth = null;
  let emojiRecapMonth = todayKey().slice(0, 7);
  let readerIdx = 0;
  let dockFbRoot = null, dockFbToggle = null, dockFbList = null;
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
      return { data: normalize(parsed), key: k, salt: s, iter: it, v, schemaOld: parsed?.schema !== SCHEMA, schemaNewer: Number(parsed?.schema) > SCHEMA };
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
    // An older copy of the site must never open (and then overwrite) a dock saved by a newer version
    if (blob && Number(blob.v) > FORMAT) return NEWER_MSG;
    const res = await decryptBlob(blob, pass);
    if (!res) { recordFailure(); return "Wrong passcode, please try again"; }
    if (res.schemaNewer) return NEWER_MSG;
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
    const jd = $("journal-date"); if (jd) jd.value = "";
    $("journal-entry-status")?.replaceChildren();
    $("journal-mood-picker")?.replaceChildren();
    $("journal-reader")?.replaceChildren();
    $("journal-entry-tabs")?.replaceChildren();
    window.dockCards?.close?.();
    journalSlot = 0; slotDate = "";
    $("journal-emoji-recap")?.replaceChildren();
    $("journal-history")?.replaceChildren();
    window.dockPencil?.unmount();
    for (const cfg of Object.values(LISTS)) $(cfg.box)?.replaceChildren();
    $("dock-beta-share")?.classList.add("hidden");
    $("dock-beta-share")?.replaceChildren();
    window.dockVisuals?.clear();
    setDockFbOpen(false);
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
    if ($("tab-dock") && !$("tab-dock").classList.contains("hidden")) window.switchTab?.("feed");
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

  // ---------- Dock sections & Dock blow-up button ----------
  function setDockFbOpen(on) {
    if (!dockFbRoot || !dockFbToggle) return;
    dockFbRoot.dataset.open = String(on);
    dockFbToggle.setAttribute("aria-expanded", String(on));
    dockFbToggle.setAttribute("aria-label", on ? "Close dock sections menu" : "Open dock sections menu");
    dockFbToggle.textContent = on ? "✕" : "✨";
  }
  function syncDockSectionUI() {
    const idx = Math.max(0, DOCK_SECTIONS.findIndex((s) => s.id === activeSection));
    const meta = DOCK_SECTIONS[idx];
    const lbl = $("dock-section-name");
    if (lbl) lbl.textContent = meta.title;
    const backBtn = $("dock-back-cal");
    if (backBtn) backBtn.classList.toggle("hidden", meta.id === "calendar");
    const nextBtn = $("dock-next-sec");
    if (nextBtn) {
      const nextMeta = DOCK_SECTIONS[(idx + 1) % DOCK_SECTIONS.length];
      nextBtn.dataset.nextSec = nextMeta.id;
      nextBtn.textContent = `Next: ${nextMeta.label} ›`;
    }
    if (dockFbList) {
      dockFbList.querySelectorAll("[data-dock-sec]").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.dockSec === activeSection);
      });
    }
  }
  async function switchDockSection(name) {
    const next = DOCK_SECTIONS.some((s) => s.id === name) ? name : "calendar";
    if (activeSection === "journal" && next !== "journal" && key && dirty) await flush();
    activeSection = next;
    document.querySelectorAll("#tab-dock [data-dock-section]").forEach((sec) => {
      sec.classList.toggle("hidden", sec.dataset.dockSection !== activeSection);
    });
    syncDockSectionUI();
    setDockFbOpen(false);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
    if (!data) return;
    if (activeSection === "calendar") renderVisuals();
    else if (activeSection === "journal") {
      renderJournal();
      renderJournalSectionExtras();
      checkWeeklyRose(todayKey());
    }
    else if (activeSection === "money") {
      if (window.FM) {
        if (window.FM.fin()) window.FM.refresh();
        else window.FM.start?.();
      }
    }
  }

  // ---------- view model for graphs and calendar ----------
  const moneyFmt = new Intl.NumberFormat(undefined, { style: "currency", currency: "ZMW" });
  const fmt = (minor) => moneyFmt.format(minor / 100);

  function buildGoalsProgress() {
    const goals = [];
    for (const g of data.goals) {
      const pct = g.done ? 100 : clampInt(g.progress, 0, 100);
      goals.push({
        id: g.id, name: g.text, category: "personal",
        pct, done: g.done || pct >= 100,
        detail: g.done || pct >= 100 ? "Achieved" : `${pct}%`,
        section: "goals",
      });
    }
    const FC = window.FinanceCore;
    const rawFin = data.ext?.finance;
    if (FC && rawFin) {
      const fin = FC.normalize(rawFin);
      const today = todayKey();
      const em = FC.emergency(fin, today);
      if (em.target > 0) {
        goals.push({
          id: "fin-emergency", name: "Emergency Fund", category: "money",
          pct: em.pct, done: em.balance >= em.target,
          detail: `${FC.fmt(em.balance)} / ${FC.fmt(em.target)}`,
          section: "money",
        });
      }
      for (const b of fin.bills) {
        if (b.total <= 0) continue;
        const bv = FC.billView(fin, b, today);
        const pct = Math.min(100, Math.round((bv.paid / b.total) * 100));
        goals.push({
          id: "bill-" + b.id, name: b.name, category: "money",
          pct, done: bv.remaining <= 0,
          detail: `${FC.fmt(bv.paid)} / ${FC.fmt(b.total)}`,
          section: "money",
        });
      }
      for (const d of fin.debts) {
        if (d.start <= 0) continue;
        const paid = FC.debtPaid(fin, d.id);
        const pct = Math.min(100, Math.round((paid / d.start) * 100));
        goals.push({
          id: "debt-" + d.id, name: `Pay off ${d.name}`, category: "money",
          pct, done: paid >= d.start,
          detail: `${FC.fmt(paid)} / ${FC.fmt(d.start)}`,
          section: "money",
        });
      }
    } else if (data.goalMinor > 0) {
      const pct = Math.min(100, Math.round((data.savingsMinor / data.goalMinor) * 100));
      goals.push({
        id: "legacy-savings", name: "Savings Goal", category: "money",
        pct, done: data.savingsMinor >= data.goalMinor,
        detail: `${fmt(data.savingsMinor)} / ${fmt(data.goalMinor)}`,
        section: "money",
      });
    }
    return goals;
  }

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
    const moneyDays = new Set((data.log || []).map((e) => e.d));
    const txList = data.ext?.finance?.tx;
    if (Array.isArray(txList)) for (const tx of txList) if (isDateKey(tx?.d)) moneyDays.add(tx.d);

    const jDates = new Set([
      ...Object.keys(data.journalEntries || {}),
      ...Object.keys(data.journalMoods || {}),
      ...Object.keys(data.journalSketches || {}),
      ...Object.keys(data.journalExtras || {}),
    ]);
    return {
      today, weekly, streaks, calendarItems,
      eventsByDay: window.dockCalendar?.eventsByDay?.() || {},
      plannerByDay: window.dockPlanner?.milestonesByDay?.() || {},
      journalDates: [...jDates].sort(),
      journalEntries: data.journalEntries || {},
      journalMoods: data.journalMoods || {},
      moneyDays: [...moneyDays],
      goalsProgress: buildGoalsProgress(),
    };
  }
  function renderDockBetaShare() {
    const box = $("dock-beta-share");
    if (!box) return;
    const on = !!(window.social?.beta?.().dockShare && window.APP?.state?.profile && window.APP?.sb && data);
    box.classList.toggle("hidden", !on);
    if (!on) { box.replaceChildren(); return; }
    if (box.dataset.composing === "1") return;

    const buildSuggestion = () => {
      const doneGoal = (data.goals || []).find((g) => g.done || g.progress >= 100);
      let topDays = 0;
      for (const item of [...(data.goodHabits || []), ...(data.resolutions || [])]) {
        const s = streakOf(item.days || []);
        if (s > topDays) topDays = s;
      }
      for (const item of (data.badHabits || [])) {
        const s = daysFree(item);
        if (s > topDays) topDays = s;
      }
      if (topDays >= 3) return `Just reached a ${topDays}-day streak on one of my personal habits! Taking it one day at a time 💪`;
      if (doneGoal) return "Just completed one of my personal growth goals! Proud of the progress 🎯";
      return "Staying consistent with my personal goals and checking in today 🌱";
    };

    const wrap = el("div", "beta-dock-share");
    const info = el("div", "flex items-center gap-2 flex-wrap");
    const badge = el("span", "beta-badge", "BETA");
    const lbl = el("span", "text-xs font-semibold text-gray-700", "Want to encourage others with a win? (Posted anonymously)");
    info.append(badge, lbl);

    const openBtn = el("button", "sc-btn small", "🎉 Share a Win Anonymously");
    openBtn.type = "button";
    openBtn.addEventListener("click", () => {
      box.dataset.composing = "1";
      const form = el("div", "beta-dock-share flex-col items-stretch");
      const title = el("div", "flex items-center justify-between gap-2 w-full");
      title.append(el("span", "text-xs font-bold text-gray-700", "Preview anonymous Community post (no journal or money details included):"));
      const ta = el("textarea", "sc-input w-full mt-1");
      ta.rows = 2; ta.maxLength = 500; ta.value = buildSuggestion();

      const actions = el("div", "flex gap-2 mt-2 justify-end w-full");
      const cancelBtn = el("button", "cal-nav", "Cancel"); cancelBtn.type = "button";
      const sendBtn = el("button", "sc-btn small", "Share"); sendBtn.type = "button";
      cancelBtn.addEventListener("click", () => { delete box.dataset.composing; renderDockBetaShare(); });
      sendBtn.addEventListener("click", async () => {
        const msg = ta.value.trim();
        if (!msg) return toast("Write a short message first.");
        sendBtn.disabled = true; sendBtn.textContent = "Sending…";
        const sb = window.APP.sb, content = `[Topic: Wins & Milestones]\n${msg}`;
        let live = true;
        let res = await sb.rpc("create_post", { p_content: content });
        if (res.error && /42883|PGRST202|could not find|does not exist/i.test(`${res.error.code} ${res.error.message}`)) {
          live = false;                                 // forum-mod-alerts.sql not installed yet: old review queue
          res = await sb.from("posts").insert({ author_id: window.APP.state.profile.id, content, status: "pending" });
        }
        if (res.error) {
          sendBtn.disabled = false; sendBtn.textContent = "Share";
          toast(window.APP.friendly ? window.APP.friendly(res.error) : "Could not share right now.");
          return;
        }
        delete box.dataset.composing;
        renderDockBetaShare();
        window.APP.refresh?.();
        toast(live ? "Shared anonymously with the Community! 🎉" : "Shared anonymously to the moderator review queue! 🎉");
      });
      actions.append(cancelBtn, sendBtn);
      form.append(title, ta, actions);
      box.replaceChildren(form);
      ta.focus();
    });

    wrap.append(info, openBtn);
    box.replaceChildren(wrap);
  }

  function renderVisuals() {
    if (data) {
      window.dockVisuals?.render(viewModel(), {
        toggleDay: toggleDayById,
        openJournal: openJournalOn,
        openSection: switchDockSection,
        refresh: renderVisuals,
        fmt,
      });
      renderDockBetaShare();
    }
  }

  // ---------- per-day journal, Apple Pencil pad, 3-emoji ranker & old entry viewers ----------
  function saveJournalBuffer(text) {
    if (!data) return;
    const val = String(text || "").slice(0, LIMIT.journal);
    const x = curExtra();
    if (x) { x.text = val; return; }                       // writing in "Entry 2, 3…" of the day
    if (val.trim()) data.journalEntries[journalDate] = val;
    else delete data.journalEntries[journalDate];
    if (journalDate === todayKey()) data.journal = val;
  }
  function updateJournalStatus(val) {
    const st = $("journal-entry-status");
    if (!st) return;
    const len = (val || "").trim().length;
    const strokes = entryStrokes().length;
    const moods = data?.journalMoods?.[journalDate]?.length || 0;
    const parts = [];
    if (entrySlotCount(journalDate) > 1) parts.push(`entry ${journalSlot + 1} of ${entrySlotCount(journalDate)}`);
    if (len) parts.push(`${len} chars`);
    if (strokes) parts.push(`${strokes} ink stroke${strokes === 1 ? "" : "s"}`);
    if (moods) parts.push(`${moods}/3 emojis`);
    st.textContent = parts.length ? `Saved · ${parts.join(" · ")}` : "No entry yet for this day";
  }

  // Paint vector strokes cleanly on any canvas
  function paintStrokesOnCanvas(canvas, strokes, opts) {
    if (!canvas) return;
    if (window.dockPencil?.paint) { window.dockPencil.paint(canvas, strokes, opts); return; }
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(220, Math.round(rect.width || canvas.clientWidth || 320));
    const cssH = Math.max(100, Math.round(rect.height || canvas.clientHeight || 160));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr;
      canvas.height = cssH * dpr;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const st of strokes || []) {
      const pts = st.pts || [];
      if (!pts.length) continue;
      const isErase = st.c === "__erase__";
      ctx.save();
      ctx.globalCompositeOperation = isErase ? "destination-out" : "source-over";
      ctx.strokeStyle = isErase ? "rgba(0,0,0,1)" : (st.c || "#2b2b2b");
      if (pts.length === 1) {
        const [nx, ny, p] = pts[0];
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.arc(nx * cssW, ny * cssH, Math.max(0.8, (st.w || 2.5) * (0.5 + p * 0.85)) / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0, p0] = pts[i - 1];
        const [x1, y1, p1] = pts[i];
        ctx.lineWidth = Math.max(0.8, (st.w || 2.5) * (0.45 + ((p0 + p1) / 2) * 1.1));
        ctx.beginPath();
        ctx.moveTo(x0 * cssW, y0 * cssH);
        ctx.lineTo(x1 * cssW, y1 * cssH);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // ---------- Pencil journal (drawing engine lives in dock-pencil.js) ----------
  function pencilChanged() {
    if (!key || !data) return;
    dirty = true; setStatus("Unsaved changes…");
    updateJournalStatus($("private-journal")?.value || "");
    clearTimeout(debounce);
    debounce = setTimeout(async () => {
      if (!key || !data) return;
      await save();
      if (!saveFailed && data) renderJournalSectionExtras();
    }, 900);
  }
  const pencilApi = {
    date: () => `${journalDate}#${journalSlot}`,
    isOpen: () => !!(key && data),
    getStrokes: () => entryStrokes(),
    setStrokes: (list) => {
      if (!key || !data) return false;
      const x = curExtra();
      if (x) x.strokes = list || [];
      else {
        if (!data.journalSketches) data.journalSketches = {};
        if (list && list.length) data.journalSketches[journalDate] = list; else delete data.journalSketches[journalDate];
      }
      pencilChanged();
      return true;
    },
    toast: (m) => toast(m),
  };
  function mountPencil() {
    const host = $("journal-pencil");
    if (!host) return;
    if (window.dockPencil) window.dockPencil.mount(host, pencilApi);
    else host.replaceChildren(el("p", "text-sm text-gray-500", "The Pencil journal files did not load. Please refresh the page."));
  }

  // ---------- several entries on one date ----------
  const MAX_EXTRA = 8;                       // so up to 9 entries per day
  let journalSlot = 0, slotDate = "";        // which entry of the day is open in the editor (0 = first)
  const extrasList = (k) => data?.journalExtras?.[k] || [];
  const curExtra = () => (journalSlot > 0 ? extrasList(journalDate)[journalSlot - 1] || null : null);
  const entryText = () => { const x = curExtra(); return x ? x.text : (data?.journalEntries?.[journalDate] || ""); };
  const entryStrokes = () => { const x = curExtra(); return x ? x.strokes : (data?.journalSketches?.[journalDate] || []); };
  const entrySlotCount = (k) => 1 + extrasList(k).length;
  const hhmm = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

  function renderEntryTabs() {
    const box = $("journal-entry-tabs");
    if (!box || !data) return;
    box.replaceChildren();
    const n = entrySlotCount(journalDate);
    const row = el("div", "j-entry-tabs");
    row.setAttribute("role", "tablist"); row.setAttribute("aria-label", "Entries for this day");
    for (let s = 0; s < n; s++) {
      const x = s ? extrasList(journalDate)[s - 1] : null;
      const b = el("button", "j-entry-tab" + (s === journalSlot ? " is-on" : ""), `Entry ${s + 1}${x?.t ? " · " + hhmm(x.t) : ""}`);
      b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(s === journalSlot));
      b.addEventListener("click", async () => {
        if (s === journalSlot) return;
        if (key && dirty) await flush();
        journalSlot = s; renderJournal();
      });
      row.append(b);
    }
    const add = el("button", "j-entry-tab j-entry-add", "＋ New entry");
    add.type = "button"; add.disabled = n > MAX_EXTRA;
    add.setAttribute("aria-label", "Start another entry for this same day");
    add.addEventListener("click", addJournalEntry);
    row.append(add);
    if (entryText().trim() || entryStrokes().length || n > 1) {
      const del = el("button", "j-entry-tab j-entry-del", "🗑");
      del.type = "button"; del.setAttribute("aria-label", "Delete this entry");
      del.addEventListener("click", deleteJournalEntry);
      row.append(del);
    }
    box.append(row);
  }
  async function addJournalEntry() {
    if (!requireOpen()) return;
    if (!data.journalExtras) data.journalExtras = {};
    const list = data.journalExtras[journalDate] || (data.journalExtras[journalDate] = []);
    if (list.length >= MAX_EXTRA) { toast(`That's the most entries for one day (${MAX_EXTRA + 1}).`); return; }
    if (!entryText().trim() && !entryStrokes().length) { toast("Write or draw something in this entry first."); return; }
    list.push({ id: uid().replace(/[^\w-]/g, "").slice(0, 36), t: new Date().toISOString(), text: "", strokes: [] });
    journalSlot = list.length;
    renderJournal();
    $("private-journal")?.focus();
    await commit();
  }
  async function deleteJournalEntry() {
    if (!requireOpen()) return;
    if (!confirm("Delete this entry? This cannot be undone.")) return;
    const k = journalDate, ex = extrasList(k);
    if (journalSlot > 0) ex.splice(journalSlot - 1, 1);
    else if (ex.length) {                                  // the first entry goes: the next one takes its place
      const next = ex.shift();
      if (next.text.trim()) data.journalEntries[k] = next.text; else delete data.journalEntries[k];
      if (next.strokes.length) data.journalSketches[k] = next.strokes; else delete data.journalSketches[k];
      if (k === todayKey()) data.journal = next.text;
    } else {
      delete data.journalEntries[k]; delete data.journalSketches[k];
      if (k === todayKey()) data.journal = "";
    }
    if (!ex.length && data.journalExtras) delete data.journalExtras[k];
    journalSlot = Math.max(0, journalSlot - 1);
    renderJournal();
    await commit();
    renderJournalSectionExtras();
  }

  // the card viewer (dock-cards.js) reads a snapshot of every day that has something in it
  function entriesFor(k) {
    const out = [];
    const t0 = data.journalEntries?.[k] || "", s0 = data.journalSketches?.[k] || [];
    if (t0.trim() || s0.length) out.push({ id: "main", slot: 0, t: "", text: t0, strokes: s0 });
    extrasList(k).forEach((x, i) => { if (x.text.trim() || x.strokes.length) out.push({ id: x.id, slot: i + 1, t: x.t || "", text: x.text, strokes: x.strokes }); });
    return out;
  }
  function journalDeck() {
    return getAllJournalDatesDesc().map((k) => ({ date: k, moods: [...(data.journalMoods?.[k] || [])], entries: entriesFor(k) }));
  }
  function openCards() {
    if (!requireOpen()) return;
    if (!window.dockCards) { toast("The cards viewer did not load. Please refresh the page."); return; }
    const deck = journalDeck();
    if (!deck.length) { toast("No journal entries yet. Write one first. ✍️"); return; }
    window.dockCards.open({
      deck, start: journalDate, isToday: todayKey(), paint: paintStrokesOnCanvas,
      onEdit: async (date, slot) => { await openJournalOn(date, slot); $("private-journal")?.scrollIntoView?.({ block: "center", behavior: "smooth" }); },
    });
  }

  // 3-Emoji Day Ranker
  function renderMoodPicker() {
    const box = $("journal-mood-picker");
    if (!box || !data) return;
    box.replaceChildren();
    const cur = [...(data.journalMoods[journalDate] || [])];

    const header = el("div", "flex flex-wrap items-center justify-between gap-2 mb-2");
    header.append(el("span", "text-xs font-semibold text-gray-700", "Rank your day in 3 emojis:"));
    if (cur.length) {
      const clr = el("button", "text-xs text-gray-500 underline", "Clear emojis");
      clr.type = "button";
      clr.addEventListener("click", async () => {
        if (!requireOpen()) return;
        delete data.journalMoods[journalDate];
        renderMoodPicker(); updateJournalStatus($("private-journal")?.value || "");
        await commit(); renderJournalSectionExtras();
      });
      header.append(clr);
    }
    box.append(header);

    const slotsRow = el("div", "j-mood-slots");
    for (let i = 0; i < 3; i++) {
      const em = cur[i] || "";
      const s = el("button", "j-mood-slot" + (em ? " is-full" : ""), em || `${i + 1}`);
      s.type = "button";
      s.setAttribute("aria-label", em ? `Remove emoji ${em}` : `Empty emoji slot ${i + 1}`);
      if (em) {
        s.addEventListener("click", async () => {
          if (!requireOpen()) return;
          cur.splice(i, 1);
          if (cur.length) data.journalMoods[journalDate] = cur;
          else delete data.journalMoods[journalDate];
          renderMoodPicker(); updateJournalStatus($("private-journal")?.value || "");
          await commit(); renderJournalSectionExtras();
        });
      }
      slotsRow.append(s);
    }
    box.append(slotsRow);

    const grid = el("div", "j-mood-grid");
    for (const em of DAY_EMOJIS) {
      const b = el("button", "j-mood-btn", em);
      b.type = "button";
      b.disabled = cur.length >= 3;
      b.addEventListener("click", async () => {
        if (!requireOpen() || cur.length >= 3) return;
        cur.push(em);
        data.journalMoods[journalDate] = cur;
        renderMoodPicker(); updateJournalStatus($("private-journal")?.value || "");
        await commit(); renderJournalSectionExtras();
        checkWeeklyRose(journalDate);
      });
      grid.append(b);
    }
    box.append(grid);
  }

  // Rose + cloud encouragement when a 7-day stretch has emoji check-ins and zero positive emojis
  let lastRoseWeekKey = "";
  function checkWeeklyRose(anchorKey) {
    if (!data?.journalMoods || !window.fx?.roseBloom) return;
    const endKey = isDateKey(anchorKey) ? anchorKey : todayKey();
    const endN = dayNum(endKey);
    let rankedDays = 0;
    let totalEmojis = 0;
    let positiveCount = 0;

    for (let n = endN - 6; n <= endN; n++) {
      const k = keyFromNum(n);
      const list = data.journalMoods[k];
      if (!Array.isArray(list) || !list.length) continue;
      rankedDays++;
      for (const em of list) {
        totalEmojis++;
        if (POSITIVE_EMOJIS.has(em)) positiveCount++;
      }
    }

    if (positiveCount > 0) {
      lastRoseWeekKey = "";
      return;
    }
    if (rankedDays >= 3 && totalEmojis > 0 && lastRoseWeekKey !== endKey) {
      lastRoseWeekKey = endKey;
      window.fx.roseBloom("Just because the week had thorns doesn't mean it wasn't hiding a rose.");
    }
  }

  // General Mood of the Month Summary + negative-streak encouragement
  function renderEmojiRecap() {
    const box = $("journal-emoji-recap");
    if (!box || !data) return;
    box.replaceChildren();
    const curMonth = todayKey().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(emojiRecapMonth)) emojiRecapMonth = curMonth;

    const shiftMonth = (delta) => {
      const [y, m] = emojiRecapMonth.split("-").map(Number);
      const d = new Date(Date.UTC(y, m - 1 + delta, 1));
      const next = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
      if (next <= curMonth) { emojiRecapMonth = next; renderEmojiRecap(); }
    };
    const [ry, rm] = emojiRecapMonth.split("-").map(Number);
    const label = new Date(Date.UTC(ry, rm - 1, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

    const head = el("div", "cal-head");
    const prev = el("button", "cal-nav", "‹"); prev.type = "button"; prev.setAttribute("aria-label", "Previous month");
    prev.addEventListener("click", () => shiftMonth(-1));
    const next = el("button", "cal-nav", "›"); next.type = "button"; next.setAttribute("aria-label", "Next month");
    next.disabled = emojiRecapMonth >= curMonth;
    next.addEventListener("click", () => shiftMonth(1));
    head.append(prev, el("strong", "cal-title", label), next);
    box.append(head);

    const monthDays = Object.entries(data.journalMoods || {})
      .filter(([d, list]) => d.startsWith(emojiRecapMonth) && Array.isArray(list) && list.length)
      .sort((a, b) => a[0].localeCompare(b[0]));

    if (!monthDays.length) {
      box.append(el("p", "text-sm text-gray-400 italic", `No mood check-ins in ${label} yet. Pick 3 emojis above to see the general mood of the month.`));
      return;
    }

    const counts = new Map();
    let posTotal = 0, negTotal = 0;
    let curNegDays = 0, maxNegDays = 0;
    let curNegRun = 0, maxNegRun = 0;

    for (const [, list] of monthDays) {
      let dayPos = 0, dayNeg = 0;
      for (const em of list) {
        counts.set(em, (counts.get(em) || 0) + 1);
        if (POSITIVE_EMOJIS.has(em)) {
          posTotal++;
          dayPos++;
          curNegRun = 0;
        } else if (NEGATIVE_EMOJIS.has(em)) {
          negTotal++;
          dayNeg++;
          curNegRun++;
          if (curNegRun > maxNegRun) maxNegRun = curNegRun;
        }
      }
      if (dayNeg > 0 && dayNeg >= dayPos) {
        curNegDays++;
        if (curNegDays > maxNegDays) maxNegDays = curNegDays;
      } else if (dayPos > dayNeg) {
        curNegDays = 0;
      }
    }

    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const hasNegStreak = maxNegDays >= 2 || maxNegRun >= 3;
    const toneText = hasNegStreak || negTotal > posTotal
      ? "🌧️ Heavy stretch in this month — be gentle with yourself"
      : posTotal >= negTotal * 2
        ? "☀️ Mostly bright & steady"
        : "🌤️ Balanced & reflective";

    box.append(el("span", "j-mood-tone-pill", toneText));

    if (hasNegStreak) {
      const note = el("div", "j-mood-encourage");
      note.append(el("strong", "", "💛 A gentle note for your month"));
      note.append(el("span", "", curNegDays >= 2
        ? "You've walked through a streak of heavy feelings lately. Even when days feel weighed down, showing up to name what you feel takes quiet strength — take one small step at a time, lighter days are ahead."
        : "This month carried a tough stretch of heavy moments, and you made it through every single one of them. Be proud of how gently you kept going."));
      box.append(note);
    }

    const medals = ["🥇", "🥈", "🥉"];
    const topStr = sorted.slice(0, 3).map(([em, c]) => `${em} (${c}×)`).join(" · ");
    box.append(el("p", "text-xs text-gray-600 mb-3", `General mood across ${monthDays.length} day${monthDays.length === 1 ? "" : "s"} in ${label} · Leading feelings: ${topStr}`));

    const maxC = sorted[0][1];
    const list = el("div", "space-y-2");
    sorted.slice(0, 8).forEach(([em, c], idx) => {
      const row = el("div", "j-recap-row");
      row.append(el("span", "j-recap-rank", medals[idx] || `#${idx + 1}`));
      row.append(el("span", "j-recap-em", em));
      const track = el("div", "j-recap-track");
      const fill = el("div", "j-recap-fill");
      fill.style.width = `${Math.round((c / maxC) * 100)}%`;
      track.append(fill);
      row.append(track, el("span", "j-recap-cnt", `${c}×`));
      list.append(row);
    });
    box.append(list);
  }

  // Helper: all dates that have journal content (text, 3-emoji rank, or Apple Pencil sketch)
  function getAllJournalDatesDesc() {
    if (!data) return [];
    const set = new Set();
    for (const [k, v] of Object.entries(data.journalEntries || {})) if (v?.trim()) set.add(k);
    for (const [k, v] of Object.entries(data.journalMoods || {})) if (v?.length) set.add(k);
    for (const [k, v] of Object.entries(data.journalSketches || {})) if (v?.length) set.add(k);
    for (const [k, v] of Object.entries(data.journalExtras || {})) if (v?.some((x) => x.text.trim() || x.strokes.length)) set.add(k);
    return [...set].sort().reverse();
  }

  function buildEntryBodyNodes(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const nice = new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    const moods = data.journalMoods?.[dateKey] || [];
    const text = (data.journalEntries?.[dateKey] || "").trim();
    const strokes = data.journalSketches?.[dateKey] || [];

    const frag = document.createDocumentFragment();
    const meta = el("div", "j-entry-meta");
    meta.append(el("strong", "j-entry-date", nice + (dateKey === todayKey() ? " · Today" : "")));
    if (moods.length) {
      const mWrap = el("span", "j-entry-moods");
      moods.forEach((em) => mWrap.append(el("span", "j-mood-pill", em)));
      meta.append(mWrap);
    }
    frag.append(meta);
    if (text) frag.append(el("p", "j-entry-body", text));
    if (strokes.length) {
      const cv = el("canvas", "j-entry-sketch");
      frag.append(cv);
      requestAnimationFrame(() => paintStrokesOnCanvas(cv, strokes));
    }
    const more = extrasList(dateKey).filter((x) => x.text.trim() || x.strokes.length).length;
    if (!text && !strokes.length && moods.length && !more) {
      frag.append(el("p", "text-xs text-gray-400 italic mt-2", "Ranked with emojis (no written note)."));
    }
    if (more) frag.append(el("p", "text-xs text-gray-500 mt-2", `+ ${more} more ${more === 1 ? "entry" : "entries"} on this day. Tap 🃏 Old entries to read them as cards.`));
    return frag;
  }

  // Old Journal Entries Reader:
  // Phone (<768px & not iPad): Squircle stacked playing cards with swipe + speed-matched card slide SFX
  // iPad & Laptop (>=768px or iPad): Spiral-bound flipbook notebook with swipe UP to turn to older page
  function renderJournalReader() {
    const box = $("journal-reader");
    if (!box || !data) return;
    box.replaceChildren();
    const dates = getAllJournalDatesDesc();
    if (!dates.length) {
      box.append(el("p", "text-sm text-gray-400 italic", "Your saved journal entries, 3-emoji rankings, and Pencil sketches will appear here."));
      return;
    }
    readerIdx = Math.max(0, Math.min(dates.length - 1, readerIdx));

    if (isPhoneJournalUI()) {
      renderPhoneCardDeck(box, dates);
    } else {
      renderFlipbookReader(box, dates);
    }
  }

  function renderPhoneCardDeck(box, dates) {
    box.append(el("p", "text-xs text-gray-500 mb-3", "Swipe left or right to slide through your squircle entry cards."));
    const stage = el("div", "deck-stage");
    const count = Math.min(3, dates.length - readerIdx);

    // Render back-to-front so top card (pos 0) sits on top
    for (let pos = count - 1; pos >= 0; pos--) {
      const dk = dates[readerIdx + pos];
      const card = el("div", "deck-card");
      card.dataset.pos = String(pos);
      const topRow = el("div", "deck-card-top");
      topRow.append(el("span", "deck-count", `Card ${readerIdx + pos + 1} / ${dates.length}`));
      const editBtn = el("button", "cal-nav", "Open"); editBtn.type = "button";
      editBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
      editBtn.addEventListener("click", () => openJournalOn(dk));
      topRow.append(editBtn);
      card.append(topRow, buildEntryBodyNodes(dk));

      if (pos === 0) {
        let sx = 0, sy = 0, st = 0, lastX = 0, lastT = 0, vel = 0, dragging = false, lastDragSfx = 0;
        card.addEventListener("pointerdown", (e) => {
          if (e.target.closest("button")) return;
          sx = lastX = e.clientX; sy = e.clientY;
          st = lastT = performance.now();
          vel = 0; dragging = true;
          card.classList.add("is-dragging");
          card.setPointerCapture?.(e.pointerId);
        });
        card.addEventListener("pointermove", (e) => {
          if (!dragging) return;
          const now = performance.now();
          const dx = e.clientX - sx, dy = e.clientY - sy;
          const dt = Math.max(8, now - lastT);
          vel = Math.abs(e.clientX - lastX) / dt;
          lastX = e.clientX; lastT = now;
          card.style.transform = `translate3d(${dx}px, ${dy * 0.14}px, 0) rotate(${dx * 0.045}deg)`;
          if (Math.abs(dx) > 18 && now - lastDragSfx > 165 && vel > 0.12) {
            lastDragSfx = now;
            window.fx?.cardSlide(Math.min(1.8, vel * 0.85));
          }
        });
        const endDrag = (e) => {
          if (!dragging) return;
          dragging = false;
          card.classList.remove("is-dragging");
          const dx = e.clientX - sx;
          const totalDt = Math.max(16, performance.now() - st);
          const releaseSpeed = Math.max(vel, Math.abs(dx) / totalDt);
          const dir = dx < -65 || (dx < -25 && releaseSpeed > 0.48) ? 1 : (dx > 65 || (dx > 25 && releaseSpeed > 0.48) ? -1 : 0);
          if (dir !== 0) {
            const nextIdx = readerIdx + dir;
            if (nextIdx >= 0 && nextIdx < dates.length) {
              window.fx?.cardSlide(releaseSpeed);
              card.style.transition = "transform 0.22s ease-out, opacity 0.22s ease-out";
              card.style.transform = `translate3d(${dx < 0 ? -360 : 360}px, 18px, 0) rotate(${dx < 0 ? -18 : 18}deg)`;
              card.style.opacity = "0";
              setTimeout(() => { readerIdx = nextIdx; renderJournalReader(); }, 200);
              return;
            }
          }
          card.style.transition = "transform 0.25s cubic-bezier(0.2, 1.3, 0.4, 1)";
          card.style.transform = "";
          setTimeout(() => { card.style.transition = ""; }, 260);
        };
        card.addEventListener("pointerup", endDrag);
        card.addEventListener("pointercancel", endDrag);
      }
      stage.append(card);
    }
    box.append(stage);

    const nav = el("div", "flex items-center justify-between gap-2 mt-3");
    const newer = el("button", "cal-nav", "‹ Newer"); newer.type = "button"; newer.disabled = readerIdx <= 0;
    newer.addEventListener("click", () => { if (readerIdx > 0) { window.fx?.cardSlide(0.9); readerIdx--; renderJournalReader(); } });
    const older = el("button", "cal-nav", "Older ›"); older.type = "button"; older.disabled = readerIdx >= dates.length - 1;
    older.addEventListener("click", () => { if (readerIdx < dates.length - 1) { window.fx?.cardSlide(0.9); readerIdx++; renderJournalReader(); } });
    nav.append(newer, el("span", "text-xs text-gray-500", `${readerIdx + 1} of ${dates.length}`), older);
    box.append(nav);
  }

  function renderFlipbookReader(box, dates) {
    box.append(el("p", "text-xs text-gray-500 mb-3", "Spiral flipbook: swipe up on a page to flip to an older entry, or swipe down for newer."));
    const wrap = el("div", "flipbook-wrap");

    // Top metallic spiral rings
    const spiral = el("div", "fbk-spiral");
    spiral.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 12; i++) spiral.append(el("span", "fbk-coil"));
    wrap.append(spiral);

    const stage = el("div", "fbk-stage");
    const dk = dates[readerIdx];
    const hasOlder = readerIdx < dates.length - 1;

    if (hasOlder) {
      const under = el("div", "fbk-page fbk-under");
      under.append(el("div", "fbk-under-hint", "Older entry underneath…"), buildEntryBodyNodes(dates[readerIdx + 1]));
      stage.append(under);
    }

    const page = el("div", "fbk-page fbk-top");
    const head = el("div", "fbk-page-head");
    head.append(el("span", "fbk-page-num", `Page ${readerIdx + 1} of ${dates.length}`));
    const editBtn = el("button", "cal-nav", "Edit this day"); editBtn.type = "button";
    editBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    editBtn.addEventListener("click", () => openJournalOn(dk));
    head.append(editBtn);

    const body = el("div", "fbk-page-body");
    body.append(buildEntryBodyNodes(dk));
    const footHint = el("div", "fbk-swipe-cue", hasOlder ? "↑ Swipe up to flip to older page" : "📖 Earliest journal page");
    page.append(head, body, footHint);
    stage.append(page);
    wrap.append(stage);
    box.append(wrap);

    // Swipe UP to flip page up around the top spiral to an older entry; Swipe DOWN for newer
    let sy = 0, st = 0, lastY = 0, lastT = 0, vel = 0, dragging = false;
    page.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      sy = lastY = e.clientY; st = lastT = performance.now();
      vel = 0; dragging = true;
      page.classList.add("is-dragging");
      page.setPointerCapture?.(e.pointerId);
    });
    page.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const now = performance.now();
      const dy = e.clientY - sy;
      const dt = Math.max(8, now - lastT);
      vel = Math.abs(e.clientY - lastY) / dt;
      lastY = e.clientY; lastT = now;
      if (dy < 0 && hasOlder) {
        const deg = Math.min(72, Math.abs(dy) * 0.35);
        page.style.transform = `rotateX(${deg}deg)`;
      } else if (dy > 0 && readerIdx > 0) {
        page.style.transform = `translateY(${Math.min(28, dy * 0.22)}px)`;
      }
    });
    const endFlip = (e) => {
      if (!dragging) return;
      dragging = false;
      page.classList.remove("is-dragging");
      const dy = e.clientY - sy;
      const totalDt = Math.max(16, performance.now() - st);
      const speed = Math.max(vel, Math.abs(dy) / totalDt);
      if ((dy < -50 || (dy < -20 && speed > 0.38)) && hasOlder) {
        window.fx?.notebookFlip(speed);
        page.style.transition = "transform 0.32s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.32s ease";
        page.style.transform = "rotateX(95deg)";
        page.style.opacity = "0.1";
        setTimeout(() => { readerIdx++; renderJournalReader(); }, 290);
        return;
      }
      if ((dy > 50 || (dy > 20 && speed > 0.38)) && readerIdx > 0) {
        window.fx?.notebookFlip(speed);
        readerIdx--;
        renderJournalReader();
        return;
      }
      page.style.transition = "transform 0.24s ease";
      page.style.transform = "";
      setTimeout(() => { page.style.transition = ""; }, 250);
    };
    page.addEventListener("pointerup", endFlip);
    page.addEventListener("pointercancel", endFlip);

    const nav = el("div", "flex items-center justify-between gap-2 mt-3");
    const newer = el("button", "cal-nav", "↓ Newer page"); newer.type = "button"; newer.disabled = readerIdx <= 0;
    newer.addEventListener("click", () => { if (readerIdx > 0) { window.fx?.notebookFlip(0.9); readerIdx--; renderJournalReader(); } });
    const older = el("button", "cal-nav", "↑ Older page"); older.type = "button"; older.disabled = !hasOlder;
    older.addEventListener("click", () => {
      if (!hasOlder) return;
      window.fx?.notebookFlip(0.9);
      page.style.transition = "transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease";
      page.style.transform = "rotateX(95deg)";
      page.style.opacity = "0.1";
      setTimeout(() => { readerIdx++; renderJournalReader(); }, 270);
    });
    nav.append(newer, el("span", "text-xs text-gray-500", `Page ${readerIdx + 1} of ${dates.length}`), older);
    box.append(nav);
  }

  function renderJournal() {
    if (!data) return;
    const today = todayKey();
    if (!isDateKey(journalDate) || journalDate > today) journalDate = today;
    const jd = $("journal-date");
    if (jd) { jd.max = today; jd.value = journalDate; }
    const nextBtn = $("journal-next-day");
    if (nextBtn) nextBtn.disabled = journalDate >= today;
    if (slotDate !== journalDate) { slotDate = journalDate; journalSlot = 0; }          // a new day starts on its first entry
    journalSlot = Math.max(0, Math.min(journalSlot, extrasList(journalDate).length));
    const j = $("private-journal");
    const entry = entryText();
    if (j) { j.maxLength = LIMIT.journal; j.value = entry; }
    renderEntryTabs();
    renderMoodPicker();
    mountPencil();
    updateJournalStatus(entry);
  }
  function renderJournalSectionExtras() {
    renderJournalReader();
    renderEmojiRecap();
    renderJournalHistory();
  }
  function renderJournalHistory() {
    const box = $("journal-history");
    if (!box || !data) return;
    box.replaceChildren();
    const today = todayKey();
    const [sy, sm] = journalDate.split("-").map(Number);
    if (!journalCalMonth) journalCalMonth = { y: sy, m: sm - 1 };

    const head = el("div", "cal-head");
    const mk = (label, aria, fn) => { const b = el("button", "cal-nav", label); b.type = "button"; b.setAttribute("aria-label", aria); b.addEventListener("click", fn); return b; };
    const shiftM = (n) => { const d = new Date(journalCalMonth.y, journalCalMonth.m + n, 1); journalCalMonth = { y: d.getFullYear(), m: d.getMonth() }; renderJournalHistory(); };
    const title = el("strong", "cal-title", new Date(journalCalMonth.y, journalCalMonth.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" }));
    head.append(mk("‹", "Previous month", () => shiftM(-1)), title, mk("›", "Next month", () => shiftM(1)),
      mk("Today", "Jump to today", () => openJournalOn(today)));
    box.append(head);

    const grid = el("div", "cal-grid j-cal-grid");
    for (const d of ["M", "T", "W", "T", "F", "S", "S"]) grid.append(el("div", "cal-dow", d));
    const offset = (new Date(journalCalMonth.y, journalCalMonth.m, 1).getDay() + 6) % 7;
    const dim = new Date(journalCalMonth.y, journalCalMonth.m + 1, 0).getDate();
    for (let i = 0; i < offset; i++) grid.append(el("div", "cal-empty"));

    for (let d = 1; d <= dim; d++) {
      const k = `${journalCalMonth.y}-${pad2(journalCalMonth.m + 1)}-${pad2(d)}`;
      const future = k > today;
      const hasText = !!data.journalEntries[k]?.trim();
      const hasSketch = !!data.journalSketches?.[k]?.length;
      const moods = data.journalMoods?.[k] || [];
      const has = hasText || hasSketch || moods.length > 0;
      const cls = "cal-day j-cal-day" + (k === today ? " today" : "") + (future ? " future" : "") + (has ? " has-entry" : "") + (k === journalDate ? " is-selected" : "");
      const cell = future ? el("div", cls) : el("button", cls);
      if (!future) {
        cell.type = "button";
        cell.addEventListener("click", () => openJournalOn(k));
      }
      cell.setAttribute("aria-label", `${k}${has ? ", has journal entry" : ""}`);
      cell.append(el("span", "cal-num", String(d)));
      if (has) cell.append(el("span", "cal-dot", moods[0] || "📓"));
      grid.append(cell);
    }
    box.append(grid);
  }
  async function openJournalOn(dateKey, slot = 0) {
    const today = todayKey();
    const target = isDateKey(dateKey) && dateKey <= today ? dateKey : today;
    if (key && dirty) await flush();
    journalDate = target;
    slotDate = target; journalSlot = Number.isInteger(slot) && slot > 0 ? slot : 0;
    const [y, m] = target.split("-").map(Number);
    journalCalMonth = { y, m: m - 1 };
    const dates = getAllJournalDatesDesc();
    const foundIdx = dates.indexOf(target);
    if (foundIdx >= 0) readerIdx = foundIdx;
    if (activeSection !== "journal") await switchDockSection("journal");
    else { renderJournal(); renderJournalSectionExtras(); }
  }
  async function shiftJournalDate(delta) {
    const next = keyFromNum(dayNum(journalDate) + delta);
    if (next > todayKey()) return;
    await openJournalOn(next);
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
        const pct = item.done ? 100 : clampInt(item.progress, 0, 100);
        checked = item.done || pct >= 100;
        mid.append(el("span", "dock-row-text" + (checked ? " is-done" : ""), `${cfg.icon} ${item.text}`));
        const progRow = el("div", "goal-item-prog");
        const track = el("div", "goal-mini-track");
        const fill = el("div", "goal-mini-fill"); fill.style.width = `${pct}%`;
        track.append(fill);
        const pctTag = el("span", "goal-pct-tag", `${pct}%`);
        const minus = el("button", "goal-step-btn", "−25%"); minus.type = "button";
        minus.dataset.act = "goal-step"; minus.dataset.list = name; minus.dataset.id = item.id; minus.dataset.delta = "-25";
        minus.disabled = pct <= 0;
        const plus = el("button", "goal-step-btn", "+25%"); plus.type = "button";
        plus.dataset.act = "goal-step"; plus.dataset.list = name; plus.dataset.id = item.id; plus.dataset.delta = "25";
        plus.disabled = pct >= 100;
        progRow.append(track, pctTag, minus, plus);
        mid.append(progRow);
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

  function renderAll() {
    renderJournal();
    renderJournalSectionExtras();
    for (const name of Object.keys(LISTS)) renderList(name);
    renderVisuals();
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
    data[name].push({ id: uid(), text, createdAt: Date.now(), done: false, doneAt: "", progress: 0, days: [], startedOn: today, since: today, slips: [], best: 0, celebrated: [] });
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
  async function setGoalProgress(name, id, nextPct) {
    if (!requireOpen()) return;
    const item = findItem(name, id); if (!item) return;
    const wasDone = item.done;
    const pct = clampInt(nextPct, 0, 100);
    item.progress = pct;
    item.done = pct >= 100;
    item.doneAt = item.done ? todayKey() : "";
    renderList(name); renderVisuals();
    await commit();
    if (!wasDone && item.done && !saveFailed) {
      window.fx?.celebrate({ title: "🎯 Goal achieved!", text: `${item.text} — 100% complete!`, power: 6 });
    }
  }
  async function toggleGoal(name, id, checked) {
    return setGoalProgress(name, id, checked ? 100 : 0);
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
    if (!saveFailed) toast("Passcode changed. Old backup files (and cloud backups) still need the OLD passcode, so make a new backup.");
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
    if (parsed?.app !== "youth-ladder-dock") return toast("That is not a valid dock backup file");
    return restoreBlob(parsed.blob);
  }
  // Shared by the backup file and the cloud backup: takes the Dock's own encrypted blob, asks for its passcode, installs it.
  async function restoreBlob(blob) {
    if (!validBlob(blob)) return toast("That is not a valid dock backup file");
    if (Number(blob.v) > FORMAT) return toast("That backup was made by a newer version of the app. Please update the app first.");
    const v = await askSecrets("Restore backup", ["Passcode this backup was made with"]);
    if (!v) return;
    const res = await decryptBlob(blob, v[0]);
    if (!res) return toast("Wrong passcode, or the backup file is damaged");
    if ((exists() || key) && !confirm("This replaces everything currently in your dock with the backup. Continue?")) return;
    try { await window.ylUpdateGuard?.keepCopy?.("Before restoring a backup"); } catch { /* the copy is a bonus */ }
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
  let pendingSection = "calendar";
  function enterDock() {
    const sec = pendingSection || "calendar";
    pendingSection = "calendar";
    journalDate = todayKey();
    const [y, m] = journalDate.split("-").map(Number);
    journalCalMonth = { y, m: m - 1 };
    window.switchTab?.("dock");
    try { document.dispatchEvent(new CustomEvent("dock:open", { detail: { target: sec } })); } catch { /* ignore */ }
    renderAll();
    switchDockSection(sec);
    setStatus("Unlocked · encrypted on this device");
    bump();
    checkBadMilestones();
    if (sec === "money" && !window.FM) toast("The Money Manager files did not load. Please refresh the page, and check the finance files are uploaded.");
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
      const bar = el("div", "flex flex-wrap items-center gap-2 mb-3 text-sm");
      bar.id = "dock-toolbar";
      const status = el("span", "mr-auto text-gray-500"); status.id = "dock-status"; status.setAttribute("role", "status");
      bar.append(status);
      for (const [act, label] of [["lock", "Lock now"], ["backup", "Backup"], ["cloud", "☁ Cloud backup"], ["restore", "Restore"], ["passcode", "Change passcode"]]) {
        const b = el("button", "px-3 py-1 bg-gray-100 rounded-lg", label); b.type = "button"; b.dataset.dock = act; bar.append(b);
      }

      // Streamlined section bar: current title + Calendar shortcut + sequential Next flow link
      const secBar = el("div", "dock-section-bar flex flex-wrap items-center justify-between gap-2 mb-4");
      secBar.id = "dock-section-bar";
      const secName = el("span", "dock-section-name", "📅 Calendar & Goal Progress");
      secName.id = "dock-section-name";
      const navGroup = el("div", "flex items-center gap-1.5 ml-auto");
      const backCal = el("button", "dock-flow-btn hidden", "← Calendar");
      backCal.type = "button"; backCal.id = "dock-back-cal";
      backCal.addEventListener("click", () => switchDockSection("calendar"));
      const nextSec = el("button", "dock-flow-btn is-next", "Next: Journal ›");
      nextSec.type = "button"; nextSec.id = "dock-next-sec";
      nextSec.addEventListener("click", () => switchDockSection(nextSec.dataset.nextSec || "journal"));
      navGroup.append(backCal, nextSec);
      secBar.append(secName, navGroup);

      const h = tab.querySelector("h2");
      if (h) { h.after(bar); bar.after(secBar); }
      else { tab.prepend(secBar); tab.prepend(bar); }
    }

    // Dock's own blow-up icon button (same look & spring animation as the home page floatbar)
    if (tab && !$("dock-fb-root")) {
      dockFbToggle = el("button", "fb-toggle", "✨");
      dockFbToggle.type = "button";
      dockFbToggle.setAttribute("aria-expanded", "false");
      dockFbToggle.setAttribute("aria-controls", "dock-fb-items");
      dockFbToggle.setAttribute("aria-label", "Open dock sections menu");
      dockFbToggle.addEventListener("click", () => setDockFbOpen(dockFbRoot.dataset.open !== "true"));

      dockFbList = el("div", "fb-items");
      dockFbList.id = "dock-fb-items";
      dockFbList.setAttribute("role", "menu");
      DOCK_SECTIONS.forEach((sec, i) => {
        const itemBtn = el("button", "fb-item" + (sec.id === activeSection ? " is-active" : ""));
        itemBtn.type = "button";
        itemBtn.setAttribute("role", "menuitem");
        itemBtn.style.setProperty("--i", String(i));
        itemBtn.dataset.dockSec = sec.id;
        itemBtn.addEventListener("click", () => switchDockSection(sec.id));
        const ic = el("span", "fb-ic", sec.icon); ic.setAttribute("aria-hidden", "true");
        const tag = el("span", "fb-tag", sec.label);
        itemBtn.append(ic, tag);
        dockFbList.append(itemBtn);
      });

      dockFbRoot = el("div", "fb dock-fb");
      dockFbRoot.id = "dock-fb-root";
      dockFbRoot.dataset.open = "false";
      dockFbRoot.append(dockFbToggle, dockFbList);
      tab.append(dockFbRoot);

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && dockFbRoot.dataset.open === "true") {
          setDockFbOpen(false);
          dockFbToggle.focus();
        }
      });
      document.addEventListener("pointerdown", (e) => {
        if (dockFbRoot.dataset.open === "true" && !dockFbRoot.contains(e.target)) {
          setDockFbOpen(false);
        }
      });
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
    addLink("dock-first-setup-modal", "cloudrestore", "☁ Restore from an encrypted cloud backup");
    addLink("dock-unlock-modal", "restore", "Restore from a backup file");
    addLink("dock-unlock-modal", "cloudrestore", "☁ Restore from an encrypted cloud backup");
    addLink("dock-unlock-modal", "erase", "Forgot your passcode? Erase this dock and start over");
  }

  function init() {
    injectUI();

    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-dock]"); if (!b) return;
      ({
        lock: () => lock("Your private dock is locked."),
        backup, passcode: changePasscode, erase: eraseDock,
        restore: () => $("dock-restore-file").click(),
        cloud: () => window.ylCloudBackup?.open(),
        cloudrestore: () => window.ylCloudBackup?.openRestore(),
      })[b.dataset.dock]?.();
    });

    $("confirm-first-dock-key")?.addEventListener("click", (e) => withBusy(e.currentTarget, async () => {
      const msg = await setup($("first-dock-key-1").value.trim(), $("first-dock-key-2").value.trim());
      if (msg) return alert(msg);
      $("first-dock-key-1").value = ""; $("first-dock-key-2").value = "";
      localStorage.setItem(NOTICE_KEY, "true");
      hide("dock-first-setup-modal");
      toast("Private dock created & encrypted on this device. Use Backup anytime.");
      enterDock();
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

    // Per-day Journal: autosaves 1 second after you stop typing + date switcher
    const journal = $("private-journal");
    journal?.addEventListener("input", () => {
      if (!key || !data) return;
      saveJournalBuffer(journal.value);
      dirty = true; setStatus("Unsaved changes…");
      const st = $("journal-entry-status");
      if (st) st.textContent = "Typing…";
      clearTimeout(debounce);
      debounce = setTimeout(async () => {
        await save();
        if (!saveFailed) { updateJournalStatus(journal.value); renderJournalSectionExtras(); }
      }, 1000);
    });
    $("save-journal")?.addEventListener("click", async () => {
      if (!requireOpen()) return;
      saveJournalBuffer(journal.value);
      await commit();
      if (!saveFailed) {
        updateJournalStatus(journal.value);
        renderJournalSectionExtras();
        toast("Private journal saved");
      }
    });
    let lastPhoneMode = isPhoneJournalUI();
    window.addEventListener("resize", () => {
      if (!key || !data || activeSection !== "journal") return;
      const curPhone = isPhoneJournalUI();
      if (curPhone !== lastPhoneMode) { lastPhoneMode = curPhone; renderJournalReader(); }
    });
    document.querySelectorAll("[data-open-cards]").forEach((b) => b.addEventListener("click", openCards));
    $("journal-prev-day")?.addEventListener("click", () => shiftJournalDate(-1));
    $("journal-next-day")?.addEventListener("click", () => shiftJournalDate(1));
    $("journal-today-btn")?.addEventListener("click", () => openJournalOn(todayKey()));
    $("journal-date")?.addEventListener("change", (e) => {
      const val = e.target.value;
      if (isDateKey(val)) openJournalOn(val);
    });

    // Lists: add (button or Enter), tick, goal step, slip, delete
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
      else if (t.dataset.act === "goal-step") {
        const item = findItem(t.dataset.list, t.dataset.id);
        if (item) {
          const cur = item.done ? 100 : clampInt(item.progress, 0, 100);
          setGoalProgress(t.dataset.list, t.dataset.id, cur + Number(t.dataset.delta || 0));
        }
      }
    });

    // Refresh calendar / goal graph whenever Money Manager saves
    document.addEventListener("finance:saved", () => {
      if (key && data && activeSection === "calendar") renderVisuals();
    });
    document.addEventListener("social:updated", renderDockBetaShare);
    document.addEventListener("app:tab", (e) => {
      if (e.detail?.tab === "dock") renderDockBetaShare();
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
  const openTarget = (target) => {
    pendingSection = typeof target === "string" && DOCK_SECTIONS.some((s) => s.id === target) ? target : "calendar";
    return openDock();
  };
  window.openDock = openTarget;
  // For the cloud backup: only the Dock's own ENCRYPTED text leaves this file, never anything readable.
  const cloud = { rawBlob: () => { try { return localStorage.getItem(STORE); } catch { return null; } }, flush, restoreBlob };
  window.dockApi = { open: openTarget, switchSection: switchDockSection, openJournalOn, lock, exists, erase: wipe, ext, cloud };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
