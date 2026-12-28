// ============================================================
// Youth Ladder Zambia: notify.js
// Notification centre (🔔):
//   * 🎲 someone joins or plays in a game you are in, and when it ends
//   * 🙌 / 🌸 someone hypes you up or encourages you (posts, comments and games; always anonymous)
//   * 📣 an upcoming update, sent by the head developer (shown as a banner until dismissed)
//   * 🛡 "Update safety": the private Dock is only on this device; shows its safety copies
// Notifications are short and never contain private Dock content.
// Exposes: window.ylNotify = { createBell, open, cheer, add, refresh }
// ============================================================
(() => {
  "use strict";

  const A = () => window.APP;
  const me = () => A()?.state?.profile || null;
  const $ = (id) => document.getElementById(id);
  const MAX_ITEMS = 80;
  const DEFAULT_PREFS = { games: true, cheers: true, updates: true, mod: true, device: false, discreet: true };

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }
  const btn = (cls, text, aria, fn) => { const b = el("button", cls, text); b.type = "button"; if (aria) b.setAttribute("aria-label", aria); if (fn) b.addEventListener("click", fn); return b; };
  const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

  // ---------- per-person storage (this device only) ----------
  let uid = null, store = null, prefs = { ...DEFAULT_PREFS }, annList = [], devList = [];
  const sKey = () => `ylz-notif:${uid}`, pKey = () => `ylz-notif-prefs:${uid}`;
  function loadStore() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(sKey())); } catch { /* ignore */ }
    store = { items: Array.isArray(s?.items) ? s.items.slice(0, MAX_ITEMS) : [], after: Number(s?.after) || 0, modAfter: Number(s?.modAfter) || 0, noteAfter: Number(s?.noteAfter) || 0, hasNotes: !!s?.hasNotes, annRead: Array.isArray(s?.annRead) ? s.annRead : [], annDismissed: Array.isArray(s?.annDismissed) ? s.annDismissed : [], ann: Array.isArray(s?.ann) ? s.ann : [] };
    annList = store.ann;
    try { prefs = { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(pKey())) || {}) }; } catch { prefs = { ...DEFAULT_PREFS }; }
  }
  const saveStore = () => { try { localStorage.setItem(sKey(), JSON.stringify({ ...store, ann: annList.slice(0, 10) })); } catch { /* storage full: ignore */ } };
  const savePrefs = () => { try { localStorage.setItem(pKey(), JSON.stringify(prefs)); } catch { /* ignore */ } };

  // which kinds of push this person wants (sent with the device address; "discreet" hides all details)
  const catsFromPrefs = () => ["games", "cheers", "updates", A()?.isStaff?.() ? "mod" : null].filter((c) => c && prefs[c]).concat(prefs.discreet ? ["discreet"] : []);
  const group = (type) => (type === "mod_post" ? "mod" : type === "update" ? "updates" : /^(game_hype|game_encourage|hype|encourage|comment|reaction)$/.test(type) ? "cheers" : "games");
  const ICON = { comment: "💬", reaction: "💛", game_join: "🎲", game_turn: "🎲", game_over: "🏆", game_hype: "🙌", game_encourage: "🌸", hype: "🙌", encourage: "🌸", update: "📣", mod_post: "📝" };

  // ---------- adding ----------
  const newToasts = [];
  function add(n, { quiet = false } = {}) {
    if (!uid || !store) return;
    if (!prefs[group(n.type)]) return;
    const item = { id: n.id || `l${Date.now()}${Math.random().toString(36).slice(2, 6)}`, key: n.key || null, type: n.type, title: clip(n.title, 90), body: clip(n.body, n.type === "mod_post" ? 600 : 160), ts: n.ts || Date.now(), read: false, room_id: n.room_id || null, game_key: n.game_key || null, count: n.count || 1, post_id: n.post_id || null, flag: !!n.flag };
    if (item.key) store.items = store.items.filter((x) => x.key !== item.key);
    if (store.items.some((x) => x.id === item.id)) return;
    store.items.unshift(item);
    store.items = store.items.slice(0, MAX_ITEMS);
    saveStore(); paintBell();
    if (!quiet && Date.now() - item.ts < 120000) newToasts.push(item);
    if (panel) drawPanel();
  }
  function flushToasts() {
    const list = newToasts.splice(0).slice(-3);
    for (const it of list) { const t = it.type === "mod_post" ? { ...it, body: clip(it.body, 90) } : it; toast(t); deviceAlert(t); }
  }

  // anonymous hype / encouragement on posts and comments (called by social.js)
  function cheer({ kind, n = 1, comment = false }) {
    if (!uid || store?.hasNotes) return;
    const enc = kind === "encourage", key = `post:${kind}`;
    const prev = store.items.find((x) => x.key === key && !x.read);
    const total = (prev?.count || 0) + Math.max(1, n);
    add({
      key, type: enc ? "encourage" : "hype", count: total, ts: Date.now(),
      title: total > 1 ? (enc ? `🌸 ${total} people sent you encouragement` : `🙌 ${total} people hyped you up`)
        : enc ? (comment ? "🌸 Someone encouraged your comment" : "🌸 Someone encouraged your post") : (comment ? "🙌 Someone hyped up your comment" : "🙌 Someone hyped up your post"),
      body: "Sent anonymously, just for you.",
    }, { quiet: true });   // social.js already shows its own fireworks for these
  }

  // ---------- polling ----------
  async function token() { try { const { data } = await A().sb.auth.getSession(); return data?.session?.access_token || null; } catch { return null; } }
  // moderators: every newly published post, with its full text (the author stays anonymous)
  let modBusy = false;
  async function pollMod() {
    if (modBusy || !uid || !prefs.mod || !A()?.isStaff?.()) return;
    modBusy = true;
    try {
      const r = await A().sb.from("mod_post_alerts").select("id,post_id,content,needs_attention,created_at").gt("id", store.modAfter || 0).order("id", { ascending: true }).limit(40);
      if (r.error || !Array.isArray(r.data)) return;          // forum-mod-alerts.sql not installed yet
      const rows = store.modAfter ? r.data : r.data.slice(-10);   // first time: only the latest few
      for (const a of r.data) store.modAfter = Math.max(store.modAfter || 0, a.id);
      for (const a of rows) add({ id: `m${a.id}`, key: `modpost:${a.id}`, type: "mod_post", ts: Date.parse(a.created_at) || Date.now(), post_id: a.post_id, flag: !!a.needs_attention,
        title: a.needs_attention ? "🚩 New post that may need care" : "📝 New post published", body: a.content });
      saveStore(); flushToasts();
    } catch { /* offline */ } finally { modBusy = false; }
  }
  const NOTE = { hype: "🙌 Someone hyped your post", encourage: "🌸 Someone encouraged your post", hype_comment: "🙌 Someone hyped your comment", encourage_comment: "🌸 Someone encouraged your comment", care: "💛 Someone sent you care", strength: "💪 Someone sent you strength", relate: "🤝 Someone relates to your post", comment: "💬 New comment on your post" };
  let noteBusy = false;
  async function pollPosts() {
    const sb = A()?.sb; if (!sb || !uid || noteBusy) return;
    noteBusy = true;
    try {
      const r = await sb.from("post_notes").select("id,post_id,kind,snippet,created_at").gt("id", store.noteAfter || 0).order("id", { ascending: false }).limit(30);
      if (r.error) return; // forum-post-notes.sql not installed yet
      store.hasNotes = true;
      for (const n of (r.data || []).reverse()) {
        store.noteAfter = n.id;
        add({ id: `p${n.id}`, type: n.kind === "comment" ? "comment" : /^encourage/.test(n.kind) ? "encourage" : /^hype/.test(n.kind) ? "hype" : "reaction",
          title: NOTE[n.kind] || "Someone reacted to your post", body: `Post: “${n.snippet}”`, ts: Date.parse(n.created_at) || Date.now() });
      }
      saveStore(); flushToasts();
    } catch { /* offline */ } finally { noteBusy = false; }
  }
  async function pollServer() {
    pollMod(); pollPosts();
    const t = await token(); if (!t || !uid) return;
    try {
      const r = await fetch(`/api/notifications?after=${store.after}`, { headers: { Authorization: `Bearer ${t}` }, cache: "no-store" });
      if (!r.ok) return;
      const { items } = await r.json();
      for (const s of items || []) {
        store.after = Math.max(store.after, s.id);
        add({ id: `s${s.id}`, key: s.key, type: s.type, title: s.title, body: s.body, ts: s.ts, room_id: s.room_id, game_key: s.game_key, count: s.count });
      }
      saveStore(); flushToasts();
    } catch { /* offline: try again next time */ }
  }
  async function pollAnnouncements() {
    const sb = A()?.sb; if (!sb || !uid) return;
    try {
      const r = await sb.from("app_announcements").select("id,title,body,kind,version,scheduled_for,created_at").order("created_at", { ascending: false }).limit(10);
      if (r.error) return;          // table not installed yet: nothing to show
      annList = r.data || []; saveStore();
      if (!prefs.updates) { paintBanner(); return; }
      paintBell(); paintBanner(); if (panel) drawPanel();
      const fresh = annList.find((a) => !store.annRead.includes(a.id) && Date.now() - Date.parse(a.created_at) < 120000);
      if (fresh) { toast({ type: "update", title: `📣 ${fresh.title}`, body: "" }); deviceAlert({ title: fresh.title, body: fresh.body }); }
    } catch { /* ignore */ }
  }
  let tPoll = null, tAnn = null;
  function startPolling() {
    stopPolling();
    const tick = () => { if (!document.hidden) pollServer(); };
    pollServer(); pollAnnouncements();
    tPoll = setInterval(() => { document.hidden ? (Math.random() < 0.25 && pollServer()) : pollServer(); }, 20000);
    tAnn = setInterval(pollAnnouncements, 180000);
    document.addEventListener("visibilitychange", onVis);
    void tick;
  }
  function stopPolling() { clearInterval(tPoll); clearInterval(tAnn); document.removeEventListener("visibilitychange", onVis); }
  function onVis() { if (!document.hidden && uid) { pollServer(); pollAnnouncements(); } }

  // ---------- who is logged in ----------
  function watchLogin() {
    const id = me()?.id || null;
    if (id === uid) return;
    stopPolling(); closePanel();
    uid = id; store = null; annList = []; devList = [];
    if (uid) {
      loadStore(); startPolling();
      if (location.search.includes("notif=1")) { history.replaceState(null, "", location.pathname); open(); }
      window.ylPush?.refresh(catsFromPrefs());                       // keep this device's push address up to date
      const auth = A()?.sb?.auth;                                     // a log-out removes this device's push address first
      try {
        if (auth && typeof auth.signOut === "function" && !auth.__ylPush) { const orig = auth.signOut.bind(auth); auth.signOut = async (...a) => { try { await window.ylPush?.forgetDevice(); } catch { /* ignore */ } return orig(...a); }; auth.__ylPush = true; }
      } catch { /* never let this stop the bell from working */ }
    } else { $("yl-ann-banner")?.replaceChildren(); }
    paintBell(); paintBanner(); mountDevComposer();
  }
  setInterval(watchLogin, 1500);

  // ---------- 🔔 bell ----------
  const bells = new Set();
  function unreadCount() {
    if (!store) return 0;
    const own = store.items.filter((x) => !x.read).length;
    const ann = prefs.updates ? annList.filter((a) => !store.annRead.includes(a.id) && !expired(a)).length : 0;
    return own + ann;
  }
  function paintBell() {
    const n = unreadCount();
    for (const b of [...bells]) {
      if (b.isConnected) b._seen = true; else if (b._seen) { bells.delete(b); continue; }   // forget bells that were removed from the page
      b.hidden = !uid;
      const badge = b.querySelector(".yl-n-badge");
      badge.textContent = n > 9 ? "9+" : String(n); badge.hidden = n === 0;
      b.setAttribute("aria-label", n ? `Notifications, ${n} unread` : "Notifications");
    }
  }
  function createBell(cls = "yl-n-bell") {
    const b = btn(cls, "", "Notifications", () => open());
    b.append(el("span", "yl-n-ico", "🔔"), el("span", "yl-n-badge"));
    b.hidden = !uid; bells.add(b); paintBell(); return b;
  }
  function mountWebBell() {
    const menu = $("user-menu"); if (!menu || menu.querySelector(".yl-n-bell")) return;
    menu.prepend(createBell("yl-n-bell"));
  }

  // ---------- 📣 announcement banner ----------
  function expired(a) {
    const created = Date.parse(a.created_at), when = a.scheduled_for ? Date.parse(a.scheduled_for) : null;
    return when ? Date.now() > when + 24 * 3600e3 : Date.now() > created + 14 * 24 * 3600e3;
  }
  function when(a) {
    if (!a.scheduled_for) return "";
    const t = Date.parse(a.scheduled_for), d = t - Date.now();
    const nice = new Date(t).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    let rel;
    if (d < -3600e3) rel = "done"; else if (d < 3600e3) rel = d < 0 ? "happening now" : "in under an hour";
    else if (d < 36 * 3600e3) rel = `in about ${Math.round(d / 3600e3)} hours`; else rel = `in ${Math.round(d / 86400e3)} days`;
    return `${nice} (${rel})`;
  }
  const annIcon = (a) => (a.kind === "maintenance" ? "🛠" : a.kind === "info" ? "ℹ️" : "📣");
  const SAFE_LINE = "Your private Dock stays on your device. Updates never change it, and a safety copy is kept before every new version.";
  function paintBanner() {
    let box = $("yl-ann-banner");
    if (!box) { box = el("div"); box.id = "yl-ann-banner"; const main = document.querySelector("main"); (main || document.body).before(box); }
    box.replaceChildren();
    if (!uid || !store || !prefs.updates) return;
    const a = annList.find((x) => !store.annDismissed.includes(x.id) && !expired(x));
    if (!a) return;
    const card = el("div", "yl-ann"); card.setAttribute("role", "region"); card.setAttribute("aria-label", "Notice from the developers");
    const w = when(a);
    card.append(el("strong", "yl-ann-t", `${annIcon(a)} ${a.title}${a.version ? ` · v${a.version}` : ""}`), w ? el("p", "yl-ann-w", `🗓 ${w}`) : null, a.body ? el("p", "", a.body) : null,
      a.kind === "update" ? el("p", "yl-ann-safe", `🛡 ${SAFE_LINE}`) : null);
    const row = el("div", "yl-ann-row");
    row.append(btn("yl-n-btn", "Read more", null, () => open()), btn("yl-n-btn primary", "Got it", `Dismiss notice: ${a.title}`, () => { store.annDismissed.push(a.id); if (!store.annRead.includes(a.id)) store.annRead.push(a.id); saveStore(); paintBanner(); paintBell(); if (panel) drawPanel(); }));
    card.append(row); box.append(card);
  }

  // ---------- in-app toast + device alerts ----------
  let toastBox = null, toastT = null;
  function toast(it) {
    if (!toastBox) { toastBox = el("div", "yl-n-toast"); toastBox.setAttribute("role", "status"); toastBox.setAttribute("aria-live", "polite"); document.body.append(toastBox); }
    toastBox.replaceChildren(el("strong", "", it.title), it.body ? el("span", "", it.body) : null, btn("yl-n-btn", "View", "Open notifications", () => { toastBox.classList.remove("on"); open(); }));
    toastBox.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => toastBox.classList.remove("on"), 7000);
  }
  async function deviceAlert(it) {
    if (!prefs.device || !document.hidden) return;
    if ((await window.ylPush?.status?.())?.enabled) return; // push already alerts this device
    try {
      const LN = window.Capacitor?.Plugins?.LocalNotifications;
      if (LN) { await LN.schedule({ notifications: [{ id: Math.floor(Date.now() % 2e9), title: clip(it.title, 60), body: clip(it.body, 120), schedule: { at: new Date(Date.now() + 300) } }] }); return; }
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      const o = { body: clip(it.body, 120), tag: "yl-" + (it.key || it.id || "n"), icon: "/icon-192.png" };
      const reg = await navigator.serviceWorker?.getRegistration?.("/");
      if (reg?.showNotification) await reg.showNotification(clip(it.title, 60), o);      // the only way phone browsers allow it
      else new Notification(clip(it.title, 60), o);
    } catch { /* ignore */ }
  }
  async function askDevicePermission() {
    try {
      const LN = window.Capacitor?.Plugins?.LocalNotifications;
      if (LN) { const r = await LN.requestPermissions(); return r.display === "granted"; }
      if ("Notification" in window) {
        const ok = (await Notification.requestPermission()) === "granted";
        if (ok) navigator.serviceWorker?.register?.("/sw.js").catch(() => {});
        return ok;
      }
    } catch { /* ignore */ }
    return false;
  }

  // ---------- panel ----------
  let panel = null, opener = null, snaps = [];
  const rel = (ts) => { const d = Date.now() - ts; if (d < 60e3) return "just now"; if (d < 3600e3) return `${Math.round(d / 60e3)} min ago`; if (d < 86400e3) return `${Math.round(d / 3600e3)} h ago`; return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
  function open() {
    if (!uid || panel) return;
    opener = document.activeElement;
    const back = el("div", "yl-n-back"); const dlg = el("div", "yl-n-dialog"); dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-modal", "true"); dlg.setAttribute("aria-labelledby", "yl-n-h"); dlg.tabIndex = -1;
    back.append(dlg); back.addEventListener("click", (e) => { if (e.target === back) closePanel(); });
    document.addEventListener("keydown", onKey, true);
    panel = { back, dlg, settings: false }; document.body.append(back);
    window.ylUpdateGuard?.list().then((l) => { snaps = l; if (panel) drawPanel(); }).catch(() => {});
    drawPanel(); dlg.focus(); pollServer(); pollAnnouncements();
  }
  function closePanel() { if (!panel) return; document.removeEventListener("keydown", onKey, true); panel.back.remove(); panel = null; opener?.focus?.(); }
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); closePanel(); } };

  function goTo(it) {
    store.items.find((x) => x.id === it.id).read = true; saveStore(); paintBell(); closePanel();
    if (/^game_/.test(it.type)) { window.switchTab?.("feed"); setTimeout(() => $("comm-tab-games-btn")?.click(), 60); }
    else if (/^(hype|encourage)$/.test(it.type)) { window.switchTab?.("feed"); }
  }

  function drawPanel() {
    if (!panel) return;
    const d = panel.dlg; d.replaceChildren();
    const head = el("div", "yl-n-head", el("h2", "", "🔔 Notifications"));
    head.firstChild.id = "yl-n-h";
    head.append(btn("yl-n-btn", panel.settings ? "Back" : "⚙", panel.settings ? "Back to notifications" : "Notification settings", () => { panel.settings = !panel.settings; drawPanel(); }), btn("yl-n-btn", "✕", "Close", closePanel));
    d.append(head);
    if (panel.settings) return drawSettings(d);

    const anns = prefs.updates ? annList.filter((a) => !expired(a)) : [];
    const items = store.items;
    if (!anns.length && !items.length) d.append(el("p", "yl-n-empty", "Nothing new yet. You will see it here when someone joins or plays in your game, or cheers you on."));
    for (const a of anns) {
      const unread = !store.annRead.includes(a.id);
      const w = when(a), c = el("div", "yl-n-item is-ann" + (unread ? " unread" : ""));
      c.append(el("div", "yl-n-ico", annIcon(a)), el("div", "yl-n-txt", el("strong", "", `${a.title}${a.version ? ` · v${a.version}` : ""}`), w ? el("span", "", `🗓 ${w}`) : null, a.body ? el("span", "", a.body) : null, a.kind === "update" ? el("small", "yl-ann-safe", `🛡 ${SAFE_LINE}`) : null));
      if (unread) c.append(btn("yl-n-btn", "Got it", `Mark notice read: ${a.title}`, () => { store.annRead.push(a.id); saveStore(); paintBell(); drawPanel(); }));
      d.append(c);
    }
    if (items.length) {
      const bar = el("div", "yl-n-bar", btn("yl-n-btn", "Mark all read", null, () => { store.items.forEach((x) => (x.read = true)); annList.forEach((a) => { if (!store.annRead.includes(a.id)) store.annRead.push(a.id); }); saveStore(); paintBell(); drawPanel(); }), btn("yl-n-btn", "Clear", "Clear all notifications", () => { store.items = []; saveStore(); paintBell(); drawPanel(); }));
      d.append(bar);
    }
    for (const it of items) {
      if (it.type === "mod_post") { d.append(modRow(it)); continue; }
      const row = btn("yl-n-item" + (it.read ? "" : " unread"), "", `${it.title}. ${it.body}`, () => goTo(it));
      row.append(el("span", "yl-n-ico", ICON[it.type] || "🔔"), el("span", "yl-n-txt", el("strong", "", it.title), it.body ? el("span", "", it.body) : null, el("small", "", rel(it.ts))));
      d.append(row);
    }
    d.append(safetyBlock());
  }

  function modRow(it) {
    const c = el("div", "yl-n-item yl-n-mod" + (it.read ? "" : " unread") + (it.flag ? " is-flag" : ""));
    const msg = el("small", "yl-n-modmsg");
    const remove = btn("yl-n-btn danger", "Remove post", `Remove this post: ${clip(it.body, 40)}`, async () => {
      if (!remove.dataset.arm) { remove.dataset.arm = "1"; remove.textContent = "Tap again to remove"; setTimeout(() => { if (remove.isConnected) { delete remove.dataset.arm; remove.textContent = "Remove post"; } }, 4000); return; }
      remove.disabled = true;
      const r = await A().sb.from("posts").update({ status: "rejected" }).eq("id", it.post_id);
      if (r.error) { remove.disabled = false; msg.textContent = `Could not remove it: ${r.error.message}`; return; }
      store.items = store.items.filter((x) => x.id !== it.id); saveStore(); paintBell(); A().refresh?.(); drawPanel();
    });
    const done = btn("yl-n-btn", it.read ? "Read" : "Mark read", null, () => { it.read = true; saveStore(); paintBell(); drawPanel(); });
    c.append(el("span", "yl-n-ico", it.flag ? "🚩" : "📝"), el("span", "yl-n-txt", el("strong", "", it.title), el("span", "yl-n-postbody", it.body), el("small", "", `${rel(it.ts)} · post #${it.post_id}`), msg, el("span", "yl-n-actions", done, remove)));
    return c;
  }

  function safetyBlock() {
    const g = window.ylUpdateGuard, st = g?.status?.() || {};
    const box = el("details", "yl-n-safe"); box.append(el("summary", "", "🛡 Update safety for my private Dock"));
    box.append(el("p", "", `Version ${window.YL_APP_VERSION || "?"}. Your Dock is saved only on this device and is encrypted with your passcode. Updates do not read, move or change it. Before each new version runs, a safety copy of the encrypted Dock is kept here (the last 3).`));
    if (st.damaged) box.append(el("p", "yl-n-warn", "⚠ Your saved Dock looks damaged. Restore the newest copy below, then unlock with your usual passcode."));
    if (!snaps.length) box.append(el("p", "yl-n-small", "No safety copy yet. One is made when an update arrives, or when the Dock exists the next time the site opens."));
    for (const s of snaps) {
      const b = btn("yl-n-btn", "Restore", `Restore the safety copy from ${s.ts}`, null);
      b.addEventListener("click", async () => {
        if (!b.dataset.arm) { b.dataset.arm = "1"; b.textContent = "Tap again to restore"; setTimeout(() => { if (b.isConnected) { delete b.dataset.arm; b.textContent = "Restore"; } }, 4000); return; }
        try { await window.dockApi?.lock?.("", { force: true }); await g.restore(s.id); b.textContent = "Restored. Reloading…"; setTimeout(() => location.reload(), 700); }
        catch (e) { b.textContent = "Could not restore"; }
      });
      box.append(el("div", "yl-n-snap", el("span", "", `${new Date(s.ts).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · ${s.reason}`), b));
    }
    box.append(el("p", "yl-n-small", "Tip: also use Backup inside My Dock to keep a file outside this device. Uninstalling the app or clearing site data removes the Dock and these copies."));
    return box;
  }

  function drawSettings(d) {
    const mk = (k, label, extra) => {
      const l = el("label", "yl-n-set"); const c = el("input"); c.type = "checkbox"; c.checked = !!prefs[k];
      c.addEventListener("change", async () => {
        if (k === "device" && c.checked) { const ok = await askDevicePermission(); if (!ok) { c.checked = false; prefs.device = false; savePrefs(); return alert("Device alerts are blocked. Allow notifications for this site or app in your phone or browser settings."); } }
        prefs[k] = c.checked; savePrefs(); paintBell(); paintBanner(); window.ylPush?.syncCats(catsFromPrefs());
      });
      l.append(c, el("span", "", el("strong", "", label), el("small", "", extra))); return l;
    };
    d.append(mk("games", "🎲 Game replies", "Someone joins your table, plays their turn, or the game ends."),
      mk("cheers", "🙌 Hype and encouragement", "Anonymous cheers on your posts, comments and games."),
      mk("updates", "📣 Update notices", "Heads-up from the developers about upcoming updates."),
      A()?.isStaff?.() ? mk("mod", "📝 New posts (moderators)", "An alert with the full text of every new post, so you can remove anything that does not belong.") : null,
      mk("device", "📲 Alert me outside the app", "Shows a phone or browser alert while the site or app is open in the background. For alerts when everything is closed, use push below."));
    const box = el("div", "yl-n-push"); d.append(box); fillPush(box);
  }

  // ---------- push notifications (work even when the site or app is closed) ----------
  async function fillPush(box) {
    const P = window.ylPush; if (!P) return;
    const st = await P.status();
    if (!st.configured || !box.isConnected) return;
    box.replaceChildren(el("h3", "yl-n-pushh", "🔔 Push notifications"), el("p", "yl-n-small", "Hear about things even when this site or app is closed. Messages are generic (they never contain your posts or moves) and a company that delivers them (Google, Apple or Mozilla) can only see that something arrived, not what it was."));
    const msg = el("p", "yl-n-small yl-n-pushmsg"); msg.setAttribute("role", "status");
    const dis = el("label", "yl-n-set"), dc = el("input"); dc.type = "checkbox"; dc.checked = !!prefs.discreet;
    dc.addEventListener("change", () => { prefs.discreet = dc.checked; savePrefs(); P.syncCats(catsFromPrefs()); });
    dis.append(dc, el("span", "", el("strong", "", "🕶 Discreet (recommended)"), el("small", "", "Every push just says \"New notification\", so nobody glancing at your lock screen learns anything.")));
    if (st.needsInstall) { box.append(el("p", "yl-n-small", "On iPhone and iPad: tap Share, then \"Add to Home Screen\", open Youth Ladder from its new icon, and come back to this page to turn push on."), msg); return; }
    if (!st.supported) { box.append(el("p", "yl-n-small", "This browser cannot receive push notifications. The Android app and most up-to-date browsers can."), msg); return; }
    const b = btn("yl-n-btn" + (st.enabled ? "" : " primary"), st.enabled ? "Turn off push on this device" : "Turn on push on this device", null, async () => {
      b.disabled = true; msg.textContent = "Working…";
      if (st.enabled) { await P.disable(); }
      else {
        const r = await P.enable(catsFromPrefs());
        if (!r.ok) {
          msg.textContent = { denied: "Notifications are blocked. Allow them for this site (or app) in your browser or phone settings, then try again.", blocked: "This browser blocked push (some privacy browsers do). Try another browser or the Android app.", "ios-install": "Add this site to your Home Screen first.", login: "Please log in first.", unsupported: "This browser cannot receive push.", "not-configured": "Push is not switched on for this site yet." }[r.reason] || "Could not turn push on. Please try again.";
          b.disabled = false; return;
        }
      }
      fillPush(box);
    });
    box.append(dis, el("div", "yl-n-actions", b), msg);
    if (st.enabled) msg.textContent = "Push is on for this device.";
  }

  // ---------- head developer: send an update notice ----------
  async function mountDevComposer() {
    const root = $("dev-announce-root"); if (!root) return;
    root.replaceChildren();
    if (!uid || !me()?.is_head_developer) return;
    const sb = A()?.sb; if (!sb) return;
    const card = el("div", "p-4 bg-indigo-50 rounded-lg yl-dev-ann");
    card.append(el("h3", "font-bold text-indigo-800", "📣 Notify everyone about an update"), el("p", "text-sm text-gray-600 mt-1", "Appears as a banner and in the 🔔 list for every signed-in person. Only the head developer can send or retract notices."));
    const title = el("input", "w-full border rounded-lg p-3 mt-3"); title.maxLength = 80; title.placeholder = "Title, e.g. Update coming: Full goal planner"; title.setAttribute("aria-label", "Notice title");
    const body = el("textarea", "w-full border rounded-lg p-3 mt-2"); body.maxLength = 600; body.rows = 3; body.placeholder = "What is changing and what should people expect? (max 600 characters)"; body.setAttribute("aria-label", "Notice message");
    const kind = el("select", "border rounded-lg p-3 mt-2 w-full"); kind.setAttribute("aria-label", "Type of notice");
    for (const [v, t] of [["update", "📣 Upcoming update"], ["maintenance", "🛠 Maintenance (site may be unavailable)"], ["info", "ℹ️ General information"]]) { const o = el("option", "", t); o.value = v; kind.append(o); }
    const ver = el("input", "w-full border rounded-lg p-3 mt-2"); ver.maxLength = 24; ver.placeholder = "Version label (optional), e.g. 1.4"; ver.setAttribute("aria-label", "Version label");
    const wl = el("label", "block text-sm text-gray-600 mt-2", "When will it happen? (optional)"); const at = el("input", "w-full border rounded-lg p-3 mt-1"); at.type = "datetime-local"; wl.append(at);
    const msg = el("p", "text-sm mt-2"); msg.setAttribute("role", "status");
    const send = btn("bg-indigo-600 text-white px-4 py-2 rounded-lg font-bold mt-3", "Send notification", null, async () => {
      if (!clip(title.value, 80)) { msg.textContent = "Please add a title."; return; }
      send.disabled = true; msg.textContent = "Sending…";
      const r = await sb.rpc("post_app_announcement", { p_title: clip(title.value, 80), p_body: String(body.value || "").trim().slice(0, 600), p_kind: kind.value, p_version: clip(ver.value, 24) || null, p_scheduled_for: at.value ? new Date(at.value).toISOString() : null });
      send.disabled = false;
      if (r.error) { msg.textContent = /42883|PGRST202|does not exist|could not find/i.test(`${r.error.code} ${r.error.message}`) ? "Run forum-notifications.sql in Supabase first (see the SQL files in the Developer panel)." : `Could not send: ${r.error.message}`; return; }
      msg.textContent = "Sent ✓ Everyone will see it within a few minutes."; title.value = body.value = ver.value = at.value = "";
      await pollAnnouncements(); listPast();
    });
    const past = el("div", "mt-4"); past.append();
    card.append(title, body, kind, ver, wl, send, msg, el("h4", "font-semibold mt-4 text-sm text-gray-700", "Recent notices"), past);
    root.append(card);
    async function listPast() {
      const r = await sb.rpc("dev_list_app_announcements");
      past.replaceChildren();
      if (r.error || !Array.isArray(r.data) || !r.data.length) { past.append(el("p", "text-xs text-gray-400 italic", r.error ? "Notices will be listed here once forum-notifications.sql is installed." : "No notices sent yet.")); return; }
      for (const a of r.data) {
        const row = el("div", "flex items-center gap-2 justify-between border-t py-2");
        row.append(el("span", "text-sm", `${a.retracted_at ? "⛔ " : annIcon(a)} ${a.title}${a.scheduled_for ? ` · ${new Date(a.scheduled_for).toLocaleDateString()}` : ""}`));
        if (!a.retracted_at) { const b = btn("px-3 py-1.5 bg-gray-100 rounded-lg text-sm", "Retract", `Retract notice ${a.title}`, async () => { if (!b.dataset.arm) { b.dataset.arm = "1"; b.textContent = "Sure?"; return; } await sb.rpc("retract_app_announcement", { p_id: a.id }); await pollAnnouncements(); listPast(); }); row.append(b); }
        past.append(row);
      }
    }
    listPast();
  }
  document.addEventListener("app:tab", (e) => { if (e.detail?.tab === "dev") mountDevComposer(); });

  navigator.serviceWorker?.addEventListener?.("message", (e) => { if (e.data && e.data.yl === "notification-click") open(); });
  function init() { mountWebBell(); paintBanner(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  document.addEventListener("yl:update-guard", () => { window.ylUpdateGuard?.list().then((l) => { snaps = l; }).catch(() => {}); });
  window.ylNotify = { createBell, open, cheer, add, refresh: () => { pollServer(); pollAnnouncements(); }, __test: { group, expired, when } };
})();
