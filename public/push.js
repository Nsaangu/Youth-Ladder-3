// ============================================================
// Youth Ladder Zambia: push.js
// Turns push notifications on or off for THIS device (works when the site or app is closed).
//   * Browsers and installed web apps: Web Push (needs sw.js).  * The Android app: Firebase (the Capacitor plugin).
// Only an address for this device is stored on the server (nothing about what you read, and no message text), only if you
// switch it on, and it is deleted when you switch it off or log out. Messages are generic ("Discreet" says only
// "New notification"). Exposes: window.ylPush
// ============================================================
(() => {
  "use strict";

  const A = () => window.APP;
  const sb = () => A()?.sb;
  const KEY = (uid) => `ylz-push:${uid}`;
  const uid = () => A()?.state?.profile?.id || null;
  const native = () => !!(window.Capacitor?.isNativePlatform?.() && window.Capacitor?.Plugins?.PushNotifications && window.YL_FCM_READY);
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1);
  const standalone = () => !!(navigator.standalone || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches));
  const webOk = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  let cfg = null;
  async function config() {
    if (cfg) return cfg;
    try { const r = await fetch("/api/push/config", { cache: "no-store" }); cfg = r.ok ? await r.json() : { enabled: false }; } catch { cfg = { enabled: false }; }
    return cfg;
  }
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY(uid()))); } catch { return null; } };
  const save = (v) => { try { v ? localStorage.setItem(KEY(uid()), JSON.stringify(v)) : localStorage.removeItem(KEY(uid())); } catch { /* ignore */ } };
  const b64uToBytes = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4), raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };

  async function status() {
    const c = await config();
    const useApp = native() && !!c.fcm, useWeb = !native() && webOk() && !!c.webpush;
    const st = load();
    return {
      configured: !!c.enabled && (!!c.webpush || !!c.fcm),
      supported: useApp || (useWeb && !(IOS && !standalone())),
      needsInstall: !native() && IOS && !standalone() && !!c.webpush,
      enabled: !!st, kind: st?.kind || (useApp ? "fcm" : "webpush"),
      permission: "Notification" in window ? Notification.permission : "unsupported",
    };
  }

  async function rpc(name, args) {
    const r = await sb().rpc(name, args);
    if (r.error) throw new Error(r.error.message || "failed");
    return r.data;
  }

  let appToken = null, listening = false;
  function appRegister() {
    const PN = window.Capacitor.Plugins.PushNotifications;
    return new Promise(async (resolve, reject) => {
      const t = setTimeout(() => reject(new Error("timeout")), 20000);
      if (!listening) {
        listening = true;
        PN.addListener("registration", (tok) => { appToken = tok.value; });
        PN.addListener("pushNotificationActionPerformed", () => { window.ylNotify?.open?.(); });
      }
      const done = (tok) => { clearTimeout(t); resolve(tok); };
      const poll = setInterval(() => { if (appToken) { clearInterval(poll); done(appToken); } }, 200);
      PN.addListener("registrationError", () => { clearInterval(poll); clearTimeout(t); reject(new Error("registration failed")); });
      try { await PN.register(); } catch (e) { clearInterval(poll); clearTimeout(t); reject(e); }
    });
  }

  // returns { ok:true } or { ok:false, reason }
  async function enable(cats) {
    const c = await config();
    if (!c.enabled) return { ok: false, reason: "not-configured" };
    if (!uid() || !sb()) return { ok: false, reason: "login" };
    try {
      if (native()) {
        if (!c.fcm) return { ok: false, reason: "not-configured" };
        const PN = window.Capacitor.Plugins.PushNotifications;
        const p = await PN.requestPermissions();
        if (p.receive !== "granted") return { ok: false, reason: "denied" };
        const token = await appRegister();
        await rpc("push_subscribe", { p_kind: "fcm", p_endpoint: null, p_p256dh: null, p_auth: null, p_token: token, p_cats: cats });
        save({ kind: "fcm", token }); return { ok: true };
      }
      if (!webOk() || !c.webpush) return { ok: false, reason: "unsupported" };
      if (IOS && !standalone()) return { ok: false, reason: "ios-install" };
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return { ok: false, reason: "denied" };
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(c.webpush) }));
      const j = sub.toJSON();
      await rpc("push_subscribe", { p_kind: "webpush", p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_token: null, p_cats: cats });
      save({ kind: "webpush", endpoint: j.endpoint }); return { ok: true };
    } catch (e) {
      return { ok: false, reason: /Registration failed|push service|AbortError|NotSupported/i.test(String(e)) ? "blocked" : "failed" };
    }
  }

  async function disable() {
    const st = load();
    try { if (st) await rpc("push_unsubscribe", { p_endpoint: st.endpoint || null, p_token: st.token || null }); } catch { /* the address will be cleaned up by the server later */ }
    try {
      if (st?.kind === "fcm") await window.Capacitor?.Plugins?.PushNotifications?.unregister?.();
      else if (webOk()) { const reg = await navigator.serviceWorker.getRegistration("/"); const sub = await reg?.pushManager?.getSubscription(); await sub?.unsubscribe(); }
    } catch { /* ignore */ }
    save(null); return { ok: true };
  }
  // called just before a log-out, so a shared phone never keeps getting someone else's pushes
  const forgetDevice = () => disable();

  async function syncCats(cats) {
    const st = load(); if (!st || !uid()) return;
    try { await rpc("push_set_cats", { p_endpoint: st.endpoint || null, p_token: st.token || null, p_cats: cats }); } catch { /* try again next time */ }
  }
  // after login: if this device was subscribed, make sure the server still has it (and under the right account)
  async function refresh(cats) {
    const st = load(); if (!st || !uid()) return;
    try {
      if (st.kind === "webpush" && webOk()) {
        const reg = await navigator.serviceWorker.getRegistration("/"); const sub = await reg?.pushManager?.getSubscription();
        if (!sub) return save(null);
        const j = sub.toJSON();
        await rpc("push_subscribe", { p_kind: "webpush", p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_token: null, p_cats: cats });
      } else if (st.kind === "fcm" && st.token) await rpc("push_subscribe", { p_kind: "fcm", p_endpoint: null, p_p256dh: null, p_auth: null, p_token: st.token, p_cats: cats });
    } catch { /* offline */ }
  }

  window.ylPush = { config, status, enable, disable, forgetDevice, syncCats, refresh, __test: { b64uToBytes } };
})();
