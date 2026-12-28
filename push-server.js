// ============================================================
// Youth Ladder Zambia: push-server.js
// Sends PUSH NOTIFICATIONS so people hear about things even when the site or app is closed.
//   * Web Push (VAPID): Chrome, Edge, Firefox, Safari (iPhone: after "Add to Home Screen") on phones and computers.
//   * Firebase Cloud Messaging (FCM v1): the Android app.
//
// PRIVACY RULES
//  * Messages are GENERIC. They never carry post text, game moves, names or anything private. Web Push messages are
//    end-to-end encrypted to the person's browser; FCM messages pass through Google in plain text, so they say only
//    "New notification". "Discreet" (the default) makes every push say just that, so a lock screen reveals nothing.
//  * Push addresses are stored in the database (push_subscriptions) only for people who switched push on, are removed on
//    log-out or switch-off, and are used for nothing else.
//  * This server has NO database master key. It asks the database for the push addresses of specific people using a narrow
//    secret (PUSH_SERVER_SECRET) that only allows that one lookup.
// Needs these settings (environment variables): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PUSH_SERVER_SECRET.
// Optional (Android app): FIREBASE_SERVICE_ACCOUNT_BASE64.
// ============================================================
'use strict';
const crypto = require('crypto');
let webpush = null;
try { webpush = require('web-push'); } catch { /* the library is installed with npm install */ }

function createPush({ env, fetchImpl, now = () => Date.now() }) {
  const doFetch = fetchImpl || fetch;
  const VAPID_PUB = env.VAPID_PUBLIC_KEY || '';
  const VAPID_PRIV = env.VAPID_PRIVATE_KEY || '';
  const SUBJECT = env.VAPID_SUBJECT || 'mailto:admin@example.com';
  const SECRET = env.PUSH_SERVER_SECRET || '';
  const SB_URL = (env.SUPABASE_URL || '').replace(/\/$/, '');
  const SB_KEY = env.SUPABASE_ANON_KEY || '';

  let fcmAccount = null;
  try {
    if (env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
      const j = JSON.parse(Buffer.from(env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8'));
      if (j.project_id && j.client_email && j.private_key) fcmAccount = j;
    }
  } catch { /* ignore: FCM stays off */ }

  const webOk = !!(webpush && VAPID_PUB && VAPID_PRIV);
  if (webOk) { try { webpush.setVapidDetails(SUBJECT, VAPID_PUB, VAPID_PRIV); } catch { /* bad keys: Web Push stays off */ } }
  const enabled = !!(SECRET && SB_URL && SB_KEY && (webOk || fcmAccount));

  const config = () => ({ enabled, webpush: webOk && enabled ? VAPID_PUB : null, fcm: !!(fcmAccount && enabled) });

  // ---------- what a push says ----------
  // Categories: games, cheers, updates, mod.  `discreet` hides even the category.
  const CAT_TEXT = {
    games: { title: '🎲 Game update', body: 'Open Youth Ladder to see it.' },
    cheers: { title: '🙌 A cheer for you', body: 'Open Youth Ladder to see it.' },
    updates: { title: '📣 News from the developers', body: 'Open Youth Ladder to read it.' },
    mod: { title: '📝 New post to review', body: 'Open Youth Ladder to look.' },
  };
  const NOTE = { hype: "🙌 Someone hyped your post", encourage: "🌸 Someone encouraged your post", hype_comment: "🙌 Someone hyped your comment", encourage_comment: "🌸 Someone encouraged your comment", care: "💛 Someone sent you care", strength: "💪 Someone sent you strength", relate: "🤝 Someone relates to your post", comment: "💬 New comment on your post" };
  const GENERIC = { title: 'New notification', body: 'Open Youth Ladder.' };
  function compose(msg, discreet) {
    if (discreet) return { ...GENERIC, c: 'any' };
    const t = CAT_TEXT[msg.cat] || GENERIC;
    if (msg.cat === 'cheers' && msg.snippet) return { title: NOTE[msg.sub] || t.title, body: `Post: “${msg.snippet}”`, c: msg.cat };
    return { title: t.title, body: t.body, c: msg.cat };
  }
  // the encrypted Web Push payload may carry a little more (a sub-type, the announcement title); nothing private
  function webPayload(msg, discreet) {
    if (discreet) return { c: 'any' };
    const p = { c: msg.cat };
    if (msg.sub) p.s = String(msg.sub).slice(0, 20);
    if (msg.cat === 'cheers' && msg.snippet) { p.t = String(msg.snippet).slice(0, 60); p.p = msg.post; }
    if (msg.cat === 'updates' && msg.title) p.t = String(msg.title).slice(0, 80);
    if (msg.cat === 'mod' && msg.flag) p.f = 1;
    return p;
  }

  // ---------- asking the database who to notify ----------
  async function rpc(name, body) {
    const r = await doFetch(`${SB_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`database ${name} failed (${r.status})`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  }
  const targets = (cat, users, audience) => rpc('push_targets', { p_secret: SECRET, p_cat: cat, p_users: users || null, p_audience: audience || null });
  const prune = (ids) => (ids.length ? rpc('push_prune', { p_secret: SECRET, p_ids: ids }).catch(() => {}) : null);

  // ---------- Firebase (Android app) ----------
  let fcmTok = null;
  const b64u = (b) => Buffer.from(b).toString('base64url');
  async function fcmAccessToken() {
    if (fcmTok && fcmTok.exp > now() + 60000) return fcmTok.value;
    const iat = Math.floor(now() / 1000);
    const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = b64u(JSON.stringify({ iss: fcmAccount.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 }));
    const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(fcmAccount.private_key);
    const r = await doFetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${head}.${claim}.${b64u(sig)}`,
    });
    if (!r.ok) throw new Error('could not get a Firebase access token');
    const j = await r.json();
    fcmTok = { value: j.access_token, exp: now() + (Number(j.expires_in) || 3600) * 1000 };
    return fcmTok.value;
  }
  async function sendFcm(token, note) {
    const at = await fcmAccessToken();
    const r = await doFetch(`https://fcm.googleapis.com/v1/projects/${fcmAccount.project_id}/messages:send`, {
      method: 'POST', headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, notification: { title: note.title, body: note.body }, data: { c: note.c }, android: { priority: 'HIGH', ttl: '3600s' } } }),
    });
    if (r.ok) return { ok: true };
    const text = await r.text().catch(() => '');
    return { ok: false, gone: r.status === 404 || /UNREGISTERED/.test(text) };
  }

  // ---------- sending ----------
  async function sendOne(sub, msg) {
    const discreet = !!sub.discreet;
    try {
      if (sub.kind === 'webpush' && webOk) {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(webPayload(msg, discreet)),
          { TTL: 3600, urgency: 'normal', topic: (discreet ? 'any' : String(msg.cat || 'any') + (msg.post || '')).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) });
        return { ok: true };
      }
      if (sub.kind === 'fcm' && fcmAccount) return await sendFcm(sub.token, compose(msg, discreet));
    } catch (e) {
      return { ok: false, gone: e && (e.statusCode === 404 || e.statusCode === 410) };
    }
    return { ok: false };
  }

  // never send the same kind of push to the same person more than once in a short while
  const lastSent = new Map();
  const MIN_GAP = { games: 20000, cheers: 45000, updates: 0, mod: 8000 };
  const shouldSend = (uid, cat, post) => {
    const gap = MIN_GAP[cat] ?? 15000, k = `${uid}:${cat}:${post || ''}`, t = now();
    if (gap && t - (lastSent.get(k) || 0) < gap) return false;
    lastSent.set(k, t);
    if (lastSent.size > 5000) for (const [kk, v] of lastSent) if (t - v > 120000) lastSent.delete(kk);
    return true;
  };

  async function deliver(msg, users, audience) {
    if (!enabled) return { sent: 0 };
    let list = [];
    try { list = (await targets(msg.cat, users, audience)) || []; } catch { return { sent: 0 }; }
    if (users) { const ok = new Set(users.filter((u) => shouldSend(u, msg.cat, msg.post))); list = list.filter((s) => ok.has(s.user_id)); }
    let sent = 0; const dead = [];
    for (let i = 0; i < list.length; i += 25) {
      const res = await Promise.all(list.slice(i, i + 25).map((s) => sendOne(s, msg)));
      res.forEach((r, k) => { if (r.ok) sent++; else if (r.gone) dead.push(list[i + k].id); });
    }
    await prune(dead);
    return { sent, pruned: dead.length };
  }

  // used by the games code in server.js
  const notifyUser = (uid, cat, sub) => {
    const p = deliver({ cat, sub }, [uid], null).catch(() => {});
    globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil?.(p); // keep Vercel awake until the push has left
    return p;
  };

  // called by database triggers (cheers, developer notices, new posts for moderators)
  async function handleHook(headerSecret, body) {
    if (!enabled || !headerSecret || headerSecret.length !== SECRET.length || !crypto.timingSafeEqual(Buffer.from(headerSecret), Buffer.from(SECRET))) return { status: 401, json: { error: 'no' } };
    const ev = body && body.event;
    if (ev === 'cheer' && /^[0-9a-f-]{36}$/i.test(String(body.user || ''))) return { status: 200, json: await deliver({ cat: 'cheers', sub: String(body.kind || ''), post: Number(body.post) || '', snippet: String(body.snippet || '').slice(0, 60) }, [body.user], null) };
    if (ev === 'update') return { status: 200, json: await deliver({ cat: 'updates', title: String(body.title || '') }, null, 'all') };
    if (ev === 'modpost') return { status: 200, json: await deliver({ cat: 'mod', flag: !!body.flag }, null, 'staff') };
    return { status: 400, json: { error: 'unknown event' } };
  }

  return { config, enabled: () => enabled, handleHook, notifyUser, deliver, __test: { compose, webPayload } };
}

module.exports = { createPush };
