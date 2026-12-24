// ============================================================
// Youth Ladder Zambia: update-guard.js   (loads BEFORE everything else)
// Keeps the private Dock safe when the site or the app is updated.
//  * When a new version runs for the first time, it first stores a safety copy of the
//    ENCRYPTED dock (a plain copy of the scrambled data; it never needs your passcode
//    and never reads your content). The last 3 copies are kept in this browser/app.
//  * If the saved dock is ever found damaged, it says so and offers the newest copy.
//  * It never deletes, edits or "fixes" the live dock by itself.
// Exposes: window.ylUpdateGuard
// ============================================================
(() => {
  "use strict";
  const STORE = "ylz-dock-encrypted", VER_KEY = "ylz-app-ver", DB = "ylz-safe", OS = "dock-snapshots", KEEP = 3;
  const version = String(window.YL_APP_VERSION || "0");
  const status = { version, previous: null, updated: false, damaged: false, copied: false, error: null };

  const openDb = () => new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error("no indexedDB"));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(OS)) r.result.createObjectStore(OS, { keyPath: "id" }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const run = (mode, fn) => openDb().then((db) => new Promise((res, rej) => {
    const t = db.transaction(OS, mode), st = t.objectStore(OS), out = fn(st);
    t.oncomplete = () => { db.close(); res(out && "result" in out ? out.result : undefined); };
    t.onerror = t.onabort = () => { db.close(); rej(t.error); };
  }));
  const all = () => run("readonly", (st) => st.getAll()).then((r) => (r || []).sort((a, b) => b.id - a.id));
  const put = (rec) => run("readwrite", (st) => st.put(rec));
  const del = (id) => run("readwrite", (st) => st.delete(id));

  function looksValid(raw) {
    try {
      const b = JSON.parse(raw);
      return !!b && typeof b === "object" && typeof b.salt === "string" && typeof b.iv === "string" && typeof b.data === "string" && b.data.length > 0 && b.data.length < 4000000;
    } catch { return false; }
  }
  async function snapshot(raw, reason) {
    const list = await all();
    if (list[0] && list[0].blob === raw) return false;            // nothing new to keep
    await put({ id: Date.now(), ts: new Date().toISOString(), reason, appVer: status.previous || version, size: raw.length, blob: raw });
    for (const old of (await all()).slice(KEEP)) await del(old.id);
    return true;
  }

  async function start() {
    let raw = null, prev = null;
    try { raw = localStorage.getItem(STORE); prev = localStorage.getItem(VER_KEY); } catch { /* storage blocked */ }
    status.previous = prev; status.updated = !!prev && prev !== version;
    try { navigator.storage?.persist?.(); } catch { /* ignore */ }
    if (raw) {
      if (!looksValid(raw)) status.damaged = true;
      else {
        try {
          const list = await all();
          if (status.updated) status.copied = await snapshot(raw, `Before update to ${version}`);
          else if (!list.length) status.copied = await snapshot(raw, "First safety copy");
        } catch (e) { status.error = String(e?.message || e); }
      }
    }
    try { localStorage.setItem(VER_KEY, version); } catch { /* ignore */ }
    document.dispatchEvent(new CustomEvent("yl:update-guard", { detail: { ...status } }));
    return { ...status };
  }
  const ready = start();

  async function restore(id) {
    const rec = (await all()).find((r) => r.id === id);
    if (!rec || !looksValid(rec.blob)) throw new Error("That copy cannot be used.");
    const cur = localStorage.getItem(STORE);
    if (cur && looksValid(cur)) await snapshot(cur, "Before restoring an older copy");   // never lose what is there now
    localStorage.setItem(STORE, rec.blob);
    if (localStorage.getItem(STORE) !== rec.blob) throw new Error("Could not write the copy back.");
    return true;
  }

  // keep a copy of the CURRENT (still encrypted) dock before something replaces it
  async function keepCopy(reason) {
    const cur = localStorage.getItem(STORE);
    if (cur && looksValid(cur)) await snapshot(cur, reason || "Before a change");
  }
  window.ylUpdateGuard = { version, ready, keepCopy, status: () => ({ ...status }), list: () => all().then((l) => l.map(({ blob, ...m }) => m)), restore };
})();
