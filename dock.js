// ============================================================
// Youth Ladder Zambia: dock.js  (Private Dock)
// Everything here stays on the device, encrypted with the person's passcode.
// Self-contained: it only exposes window.openDock and window.dockApi.
// ============================================================
(() => {
  "use strict";

  const STORE = "ylz-dock-encrypted";
  const NOTICE_KEY = "dock-notice-accepted";
  const ATTEMPT_KEY = "ylz-dock-attempts";
  const LEGACY_PLAINTEXT = "ylz-private-dock";
  const FORMAT = 2;
  const KDF_ITER = 600000;       // PBKDF2 iterations for new docks
  const LEGACY_ITER = 310000;    // what the earlier version used
  const LIMIT = { journal: 100000, item: 200, items: 200 };
  const IDLE_MS = 5 * 60 * 1000; // auto-lock after 5 minutes of no activity
  const AWAY_MS = 2 * 60 * 1000; // auto-lock if the page was hidden this long
  const COMMON = new Set(["password", "password1", "12345678", "123456789", "1234567890", "qwertyuiop", "11111111", "00000000", "iloveyou"]);

  const LISTS = {
    goodHabits:  { box: "good-habits-list", input: "new-good-habit", add: "add-good-habit", icon: "✅" },
    badHabits:   { box: "bad-habits-list",  input: "new-bad-habit",  add: "add-bad-habit",  icon: "⏳" },
    goals:       { box: "goals-list",       input: "new-goal",       add: "add-goal",       icon: "📚" },
    resolutions: { box: "resolutions-list", input: "new-resolution", add: "add-resolution", icon: "🏃", daily: true },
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
  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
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

  // ---------- data model ----------
  const emptyDock = () => ({ v: FORMAT, journal: "", goodHabits: [], badHabits: [], goals: [], resolutions: [], incomeMinor: 0, savingsMinor: 0, updatedAt: 0 });
  const toMinor = (n) => (Number.isSafeInteger(n) && n >= 0 && n <= 1e14 ? n : 0);

  // Accepts anything (old formats, damaged data) and returns a clean, valid dock.
  function normalize(raw) {
    const d = emptyDock();
    if (!raw || typeof raw !== "object") return d;
    d.journal = typeof raw.journal === "string" ? raw.journal.slice(0, LIMIT.journal) : "";
    for (const name of Object.keys(LISTS)) {
      const seen = new Set();
      for (const it of Array.isArray(raw[name]) ? raw[name] : []) {
        const text = clean(typeof it === "string" ? it : it?.text);
        if (!text || seen.has(text.toLowerCase())) continue;
        seen.add(text.toLowerCase());
        d[name].push({
          id: typeof it?.id === "string" ? it.id : uid(),
          text,
          done: it?.done === true,
          doneOn: typeof it?.doneOn === "string" ? it.doneOn : "",
          createdAt: Number(it?.createdAt) || Date.now(),
        });
        if (d[name].length >= LIMIT.items) break;
      }
    }
    d.incomeMinor = toMinor(raw.incomeMinor ?? Math.round(Number(raw.monthlyIncome) * 100));
    d.savingsMinor = toMinor(raw.savingsMinor ?? Math.round(Number(raw.totalSavings) * 100));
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
  // Rejects odd files (a huge iteration count in a crafted backup could freeze the browser).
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
      return { data: normalize(JSON.parse(dec.decode(plain))), key: k, salt: s, iter: it, v };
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
    if (res.iter < KDF_ITER || res.v < FORMAT) await rekey(pass); // quietly upgrade older docks
    navigator.storage?.persist?.();
    return "";
  }

  // ---------- locking ----------
  function clearDom() {
    const j = $("private-journal"); if (j) j.value = "";
    for (const id of ["monthly-income", "total-savings"]) { const i = $(id); if (i) i.value = ""; }
    for (const cfg of Object.values(LISTS)) $(cfg.box)?.replaceChildren();
    $("financial-summary")?.replaceChildren();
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
    if (!$("tab-dock")?.classList.contains("hidden")) window.switchTab?.("feed");
    if (message) toast(message);
  }
  function bump() {
    clearTimeout(idleTimer);
    if (key) idleTimer = setTimeout(() => lock("Your private dock was locked after 5 minutes of inactivity."), IDLE_MS);
  }

  // ---------- rendering ----------
  function renderList(name) {
    const cfg = LISTS[name], box = $(cfg.box);
    if (!box || !data) return;
    box.replaceChildren();
    const today = todayKey();
    if (!data[name].length) { box.append(el("p", "text-sm text-gray-400 italic", "Nothing here yet.")); return; }
    for (const item of data[name]) {
      const checked = cfg.daily ? item.doneOn === today : item.done;
      const row = el("div", "flex items-center gap-2 py-1");
      const cb = el("input"); cb.type = "checkbox"; cb.checked = checked;
      cb.dataset.act = "toggle"; cb.dataset.list = name; cb.dataset.id = item.id;
      cb.setAttribute("aria-label", "Mark done: " + item.text);
      const label = el("span", "flex-1 break-words" + (checked ? " line-through text-gray-400" : ""), `${cfg.icon} ${item.text}`);
      const del = el("button", "text-red-500 px-2", "✕"); del.type = "button";
      del.dataset.act = "delete"; del.dataset.list = name; del.dataset.id = item.id;
      del.setAttribute("aria-label", "Delete: " + item.text);
      row.append(cb, label, del); box.append(row);
    }
  }
  const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "ZMW" });
  const fmt = (minor) => money.format(minor / 100);
  function renderFinance() {
    if (!data) return;
    const set = (id, minor) => { const i = $(id); if (i) i.value = minor ? String(minor / 100) : ""; };
    set("monthly-income", data.incomeMinor); set("total-savings", data.savingsMinor);
    const box = $("financial-summary"); if (!box) return;
    box.replaceChildren(
      el("p", "", `💵 Monthly income: ${fmt(data.incomeMinor)}`),
      el("p", "", `🏦 Total savings: ${fmt(data.savingsMinor)}`));
    if (data.incomeMinor > 0) box.append(el("p", "", `⏱ Your savings equal about ${(data.savingsMinor / data.incomeMinor).toFixed(1)} months of income`));
  }
  function renderAll() {
    const j = $("private-journal");
    if (j && data) { j.maxLength = LIMIT.journal; j.value = data.journal; }
    for (const name of Object.keys(LISTS)) renderList(name);
    renderFinance();
  }
  function parseMoney(input) {
    if (input.validity?.badInput) return null;
    const s = input.value.replace(/[,\s]/g, "");
    if (s === "") return 0;
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return null;
    const [whole, frac = ""] = s.split(".");
    return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  }

  // ---------- list actions ----------
  const requireOpen = () => { if (key && data) return true; toast("Please unlock your private dock first"); return false; };
  async function addItem(name) {
    if (!requireOpen()) return;
    const cfg = LISTS[name], input = $(cfg.input), text = clean(input.value);
    if (!text) return toast("Please enter some content first");
    if (data[name].length >= LIMIT.items) return toast(`This list is full (${LIMIT.items} items). Delete some first.`);
    if (data[name].some((i) => i.text.toLowerCase() === text.toLowerCase())) return toast("That is already on the list");
    data[name].push({ id: uid(), text, done: false, doneOn: "", createdAt: Date.now() });
    input.value = "";
    renderList(name);
    await commit();
  }
  async function toggleItem(name, id, checked) {
    if (!requireOpen() || !LISTS[name]) return;
    const item = data[name].find((i) => i.id === id); if (!item) return;
    if (LISTS[name].daily) item.doneOn = checked ? todayKey() : ""; else item.done = checked;
    renderList(name);
    await commit();
  }
  async function removeItem(name, id) {
    if (!requireOpen() || !LISTS[name]) return;
    if (!confirm("Delete this item?")) return;
    data[name] = data[name].filter((i) => i.id !== id);
    renderList(name);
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
    await rekey(v[0]); // re-saves in the current format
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
  function enterDock() {
    window.switchTab?.("dock");
    renderAll();
    setStatus("Unlocked · encrypted on this device");
    bump();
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
    $("monthly-income")?.setAttribute("step", "0.01"); $("monthly-income")?.setAttribute("min", "0");
    $("total-savings")?.setAttribute("step", "0.01"); $("total-savings")?.setAttribute("min", "0");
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

    // Lists: add (button or Enter), tick, delete
    for (const [name, cfg] of Object.entries(LISTS)) {
      $(cfg.add)?.addEventListener("click", () => addItem(name));
      $(cfg.input)?.addEventListener("keydown", (e) => { if (e.key === "Enter") addItem(name); });
      $(cfg.input)?.setAttribute("maxlength", String(LIMIT.item));
    }
    tabListeners();

    $("save-finances")?.addEventListener("click", async () => {
      if (!requireOpen()) return;
      const inc = parseMoney($("monthly-income")), sav = parseMoney($("total-savings"));
      if (inc === null || sav === null) return toast("Please enter valid amounts: numbers only, up to 2 decimals");
      data.incomeMinor = inc; data.savingsMinor = sav;
      await commit();
      renderFinance();
      if (!saveFailed) toast("Financial data saved");
    });

    // Safety nets
    for (const ev of ["pointerdown", "keydown", "touchstart", "scroll"]) document.addEventListener(ev, bump, { capture: true, passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { hiddenAt = Date.now(); flush(); return; }
      if (key && hiddenAt && Date.now() - hiddenAt > AWAY_MS) lock("Your private dock was locked while you were away.");
      else if (key) { for (const n of Object.keys(LISTS)) renderList(n); }   // refreshes "done today" at midnight
      hiddenAt = 0;
    });
    window.addEventListener("pagehide", () => { if (dirty) save(); });
    window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
    // If another tab changes or erases the dock, lock this one so it cannot overwrite the newer data.
    window.addEventListener("storage", (e) => {
      if ((e.key === STORE || e.key === null) && key) lock("Your dock was changed in another tab, so it was locked. Unlock it again to see the latest version.", { discard: true });
    });
  }

  function tabListeners() {
    const tab = $("tab-dock"); if (!tab) return;
    tab.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset?.act === "toggle") toggleItem(t.dataset.list, t.dataset.id, t.checked);
    });
    tab.addEventListener("click", (e) => {
      const t = e.target.closest("[data-act='delete']");
      if (t) removeItem(t.dataset.list, t.dataset.id);
    });
  }

  window.openDock = openDock;
  window.dockApi = { open: openDock, lock, exists, erase: wipe };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
