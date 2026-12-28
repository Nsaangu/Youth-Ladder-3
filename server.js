const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Only the folder "public" is ever served to browsers. server.js, the SQL files, notes and tools live outside it.
const PUBLIC_DIR = path.join(__dirname, 'public');

app.disable('x-powered-by');
app.set('trust proxy', 1);

// ---------- Security headers (the same set is in vercel.json for the static files) ----------
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  // Always enforced: no plug-ins, no <base> tricks, no framing of the site by other sites, forms only post to us.
  'Content-Security-Policy': "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  // Watch-only (nothing is blocked): the browser console lists anything outside this allow-list. See SECURITY.md.
  'Content-Security-Policy-Report-Only': "default-src 'self'; script-src 'self' 'unsafe-inline' https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.google.com https://*.doubleclick.net https://*.adtrafficquality.google; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.google.com https://*.googlesyndication.com https://*.doubleclick.net; frame-src https://*.google.com https://*.googlesyndication.com https://*.doubleclick.net; media-src 'self' data: blob:; worker-src 'self' blob:",
};
app.use((req, res, next) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

app.use(express.json({ limit: '128kb' }));

// ---------- Simple rate limit (per person when logged in, otherwise per address) ----------
const rateBuckets = new Map(); // key -> { n, reset }
function rateLimit(max, windowMs, name) {
  return (req, res, next) => {
    const who = String(req.headers.authorization || '').slice(-24) || req.ip || 'anon';
    const key = `${name}:${who}`;
    const now = Date.now();
    let b = rateBuckets.get(key);
    if (!b || b.reset < now) { b = { n: 0, reset: now + windowMs }; rateBuckets.set(key, b); }
    if (++b.n > max) {
      res.set('Retry-After', String(Math.ceil((b.reset - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please slow down for a moment.' });
    }
    next();
  };
}
setInterval(() => { const now = Date.now(); for (const [k, b] of rateBuckets) if (b.reset < now) rateBuckets.delete(k); }, 60000).unref();
app.use('/api', rateLimit(240, 60000, 'api'));                        // everything: 240 calls a minute
app.use('/api/games/create', rateLimit(6, 60000, 'create'));           // making tables
app.use('/api/games/:id/join', rateLimit(30, 60000, 'join'));
app.use('/api/games/stream', rateLimit(20, 60000, 'stream'));
app.use('/api/push', rateLimit(60, 60000, 'push'));

// ---------- CORS for the Android app (it loads its pages from https://localhost and calls this server) ----------
const APP_ORIGINS = new Set(['https://localhost', 'capacitor://localhost']);
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && APP_ORIGINS.has(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') return res.status(204).end();
  }
  next();
});

// ---------- Server clock (lets the browser detect a wrong computer clock BEFORE login) ----------
app.get('/api/time', (req, res) => {
  res.set('Cache-Control', 'no-store, max-age=0');
  res.json({ now: Date.now() });
});

// ---------- The page the confirmation email links to ----------
app.get('/welcome', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(PUBLIC_DIR, 'welcome.html'));
});

// ---------- Public Supabase config reader (URL + publishable key only, no secrets) ----------
function readPublicSupabaseConfig() {
  let url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  let anonKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  if (!url || !anonKey) {
    try {
      const cfg = fs.readFileSync(path.join(PUBLIC_DIR, 'config.js'), 'utf8');
      const u = cfg.match(/SUPABASE_URL\s*:\s*["']([^"']+)["']/);
      const k = cfg.match(/SUPABASE_ANON_KEY\s*:\s*["']([^"']+)["']/);
      if (!url && u) url = u[1];
      if (!anonKey && k) anonKey = k[1];
    } catch { /* ignore */ }
  }
  return { url: url.replace(/\/+$/, ''), anonKey };
}

const SB_CFG = readPublicSupabaseConfig();

// ---------- Push notifications (see push-server.js and PUSH.md) ----------
const { createPush } = require('./push-server.js');
const push = createPush({ env: { ...process.env, SUPABASE_URL: SB_CFG.url, SUPABASE_ANON_KEY: SB_CFG.anonKey } });

// ---------- Auth verification via Supabase Auth ----------
const authCache = new Map(); // tokenHash -> { uid, exp, cachedAt }
const streamTickets = new Map(); // ticket -> { uid, roomId: number|null, exp }

function hashToken(tok) {
  return crypto.createHash('sha256').update(tok).digest('hex');
}

async function verifyBearerUser(req) {
  const raw = String(req.headers.authorization || '');
  const m = raw.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const token = m[1].trim();
  if (!token || !SB_CFG.url || !SB_CFG.anonKey) return null;

  const key = hashToken(token);
  const now = Date.now();
  const cached = authCache.get(key);
  if (cached && now - cached.cachedAt < 60000 && cached.exp > now) {
    return { uid: cached.uid, token };
  }

  try {
    const resp = await fetch(`${SB_CFG.url}/auth/v1/user`, {
      headers: {
        apikey: SB_CFG.anonKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) return null;
    const user = await resp.json();
    if (!user?.id) return null;
    authCache.set(key, { uid: user.id, exp: now + 5 * 60 * 1000, cachedAt: now });
    if (authCache.size > 500) {
      const firstKey = authCache.keys().next().value;
      authCache.delete(firstKey);
    }
    return { uid: user.id, token };
  } catch {
    return null;
  }
}

async function fetchUserProfileRow(uid, token) {
  try {
    const resp = await fetch(
      `${SB_CFG.url}/rest/v1/profiles?id=eq.${encodeURIComponent(uid)}&select=emoji_combo,role,is_head_developer&limit=1`,
      {
        headers: {
          apikey: SB_CFG.anonKey,
          Authorization: `Bearer ${token}`,
        },
      }
    );
    if (!resp.ok) return null;
    const rows = await resp.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}

async function fetchUserEmojiCombo(uid, token) {
  const row = await fetchUserProfileRow(uid, token);
  return row?.emoji_combo ? String(row.emoji_combo) : null;
}

// ---------- Single Game-Page Google AdSense & Per-Account Ad Opt-Out ----------
const AD_PREFS_FILE = '/tmp/ylz-ad-prefs.json';
const ADSENSE_CFG_FILE = '/tmp/ylz-adsense-cfg.json';

function readJsonFile(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonFile(file, data) {
  try { fs.writeFileSync(file, JSON.stringify(data)); } catch { /* ignore */ }
}

function readEnvAdsenseDefaults() {
  let clientId = process.env.ADSENSE_CLIENT_ID || '';
  let slotId = process.env.ADSENSE_GAME_SLOT_ID || '';
  if (!clientId || !slotId) {
    try {
      const cfg = fs.readFileSync(path.join(PUBLIC_DIR, 'config.js'), 'utf8');
      const c = cfg.match(/ADSENSE_CLIENT_ID\s*:\s*["']([^"']*)["']/);
      const s = cfg.match(/ADSENSE_GAME_SLOT_ID\s*:\s*["']([^"']*)["']/);
      if (!clientId && c) clientId = c[1];
      if (!slotId && s) slotId = s[1];
    } catch { /* ignore */ }
  }
  return { clientId: clientId.trim(), slotId: slotId.trim() };
}

const adPrefs = readJsonFile(AD_PREFS_FILE, {}); // uid -> boolean (true = ads on, false = ads off)
const envAds = readEnvAdsenseDefaults();
const savedAdsCfg = readJsonFile(ADSENSE_CFG_FILE, null);
const adsenseCfg = {
  enabled: savedAdsCfg ? savedAdsCfg.enabled !== false : true,
  clientId: (savedAdsCfg?.clientId ?? envAds.clientId) || '',
  slotId: (savedAdsCfg?.slotId ?? envAds.slotId) || '',
};

// ---------- Authoritative Real-Time African Board Games Store ----------
const ALLOWED_GAMES = new Set([
  'oware', 'ayoayo', 'bao', 'morabaraba', 'shisima',
  'tsoro', 'achi', 'seega', 'dara', 'fanorona', 'yote',
  'chess', 'checkers',
]);
// Max simultaneous (waiting + active) tables PER GAME
const MAX_GAME_INSTANCES = 15;
const STATE_FILE = '/tmp/ylz-african-games-state.json';

const gameStore = {
  nextId: 1,
  rooms: [],
};

function loadPersistedGames() {
  try {
    if (!fs.existsSync(STATE_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (Array.isArray(parsed?.rooms)) {
      gameStore.rooms = parsed.rooms;
      gameStore.nextId = Number(parsed.nextId) || (Math.max(0, ...gameStore.rooms.map((r) => Number(r.id) || 0)) + 1);
    }
  } catch { /* ignore corrupt temp file */ }
}

function savePersistedGames() {
  try {
    // Keep only active/waiting rooms + latest 12 finished/abandoned rooms
    const live = gameStore.rooms.filter((r) => r.status === 'waiting' || r.status === 'active');
    const rest = gameStore.rooms
      .filter((r) => r.status !== 'waiting' && r.status !== 'active')
      .slice(0, 12);
    gameStore.rooms = [...live, ...rest];
    fs.writeFileSync(STATE_FILE, JSON.stringify({ nextId: gameStore.nextId, rooms: gameStore.rooms }));
  } catch { /* ignore disk write errors */ }
}

loadPersistedGames();

function cleanupStaleRooms() {
  const now = Date.now();
  let changed = false;
  for (const r of gameStore.rooms) {
    const age = now - Date.parse(r.updated_at || r.created_at || 0);
    if ((r.status === 'waiting' && age > 30 * 60 * 1000) || (r.status === 'active' && age > 45 * 60 * 1000)) {
      r.status = 'abandoned';
      r.last_move = r.last_move || 'Table closed due to inactivity';
      r.updated_at = new Date(now).toISOString();
      changed = true;
    }
  }
  if (changed) savePersistedGames();
}

// Players are shown to each other only by a one-way code, never by their real account id.
const PID_SECRET = process.env.GAME_ID_SECRET || crypto.createHash('sha256').update('ylz-game-ids|' + (process.env.SUPABASE_ANON_KEY || 'dev')).digest('hex');
const pid = (uid) => (uid ? crypto.createHmac('sha256', PID_SECRET).update(String(uid)).digest('hex').slice(0, 20) : null);
function pub(room) {
  if (!room) return room;
  return { ...room, player1_id: pid(room.player1_id), player2_id: pid(room.player2_id) };
}

function activeRoomsList() {
  cleanupStaleRooms();
  const live = gameStore.rooms.filter((r) => r.status === 'waiting' || r.status === 'active');
  const recentDone = gameStore.rooms
    .filter((r) => r.status === 'finished')
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
    .slice(0, 3);
  return {
    rooms: [...live, ...recentDone].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)).map(pub),
    activeCount: live.length,
  };
}

// ---------- SSE Real-Time Clients ----------
const sseClients = new Set(); // { res, uid, roomId: number|null }

function sendSse(res, eventName, data) {
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch { /* closed stream */ }
}

function broadcastLobbyUpdate() {
  const snap = activeRoomsList();
  for (const c of sseClients) {
    sendSse(c.res, 'lobby', snap);
  }
}

function countRoomViewers(roomId) {
  const ids = new Set();
  for (const c of sseClients) {
    if (Number(c.roomId) === Number(roomId)) ids.add(c.uid);
  }
  return ids.size;
}

function broadcastRoomState(room) {
  const viewers = countRoomViewers(room.id);
  for (const c of sseClients) {
    if (Number(c.roomId) === Number(room.id)) {
      sendSse(c.res, 'room', { room: pub(room), viewers });
    }
  }
  broadcastLobbyUpdate();
}

function broadcastRoomHype(roomId, payload) {
  for (const c of sseClients) {
    if (Number(c.roomId) === Number(roomId)) {
      sendSse(c.res, 'hype', { roomId: Number(roomId), ...payload });
    }
  }
}

function issueStreamTicket(uid) {
  const now = Date.now();
  for (const [k, v] of streamTickets.entries()) {
    if (v.exp < now) streamTickets.delete(k);
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  streamTickets.set(ticket, { uid, exp: now + 2 * 60 * 60 * 1000 });
  return ticket;
}

const hypeThrottle = new Map(); // `${uid}:${roomId}` -> timestamp

// ---------- Notifications inbox (game replies and cheers) ----------
// Short-lived on purpose: it follows the lifetime of the game tables themselves.
// Announcements from the head developer are NOT stored here: they live in Supabase (forum-notifications.sql).
const NOTIF_FILE = '/tmp/ylz-notifications.json';
const NOTIF_TTL = 48 * 60 * 60 * 1000;
const NOTIF_MAX_PER_USER = 60;
const notifStore = (() => {
  const raw = readJsonFile(NOTIF_FILE, {});
  return { last: Number(raw.last) || 0, byUser: raw.byUser && typeof raw.byUser === 'object' ? raw.byUser : {} };
})();
let notifSaveTimer = null;
function saveNotifs() {
  if (notifSaveTimer) return;
  notifSaveTimer = setTimeout(() => { notifSaveTimer = null; writeJsonFile(NOTIF_FILE, notifStore); }, 400);
}
// ids are millisecond clocks that only go up, so they stay in order even if the server restarts
function nextNotifId() { notifStore.last = Math.max(notifStore.last + 1, Date.now()); return notifStore.last; }
const gameLabel = (k) => (k ? String(k).charAt(0).toUpperCase() + String(k).slice(1) : 'game');

// n = { key, type, room, merge: 'replace' | 'count', text: (count) => ({ title, body }) }
function notifyUser(uid, n) {
  if (!uid) return;
  const now = Date.now();
  const list = (notifStore.byUser[uid] || []).filter((x) => now - x.ts < NOTIF_TTL);
  let count = 1;
  const i = n.key ? list.findIndex((x) => x.key === n.key) : -1;
  if (i >= 0) { if (n.merge === 'count') count = (list[i].count || 1) + 1; list.splice(i, 1); }
  const t = n.text(count);
  list.push({
    id: nextNotifId(), key: n.key || null, type: n.type, count,
    title: String(t.title).slice(0, 90), body: String(t.body || '').slice(0, 160),
    room_id: n.room ? Number(n.room.id) : null, game_key: n.room ? n.room.game_key : null, ts: now,
  });
  notifStore.byUser[uid] = list.slice(-NOTIF_MAX_PER_USER);
  saveNotifs();
  // also a push, for people who are not looking at the site right now (generic text only)
  try { push.notifyUser(uid, /^game_(hype|encourage)$/.test(n.type) ? 'cheers' : 'games', String(n.type).replace('game_', '')); } catch { /* push is a bonus */ }
}
function clearNotifKey(uid, key) {
  const list = notifStore.byUser[uid];
  if (!list) return;
  const next = list.filter((x) => x.key !== key);
  if (next.length !== list.length) { notifStore.byUser[uid] = next; saveNotifs(); }
}
const otherPlayer = (room, uid) => (room.player1_id === uid ? room.player2_id : room.player1_id);

app.get('/api/push/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(push.config());
});
// called by the database when something happens (a cheer, a developer notice, a new post for moderators)
app.post('/api/push/hook', async (req, res) => {
  try {
    const r = await push.handleHook(String(req.headers['x-push-secret'] || ''), req.body);
    res.status(r.status).json(r.json);
  } catch { res.status(500).json({ error: 'failed' }); }
});

app.get('/api/notifications', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  res.set('Cache-Control', 'no-store');
  const after = Number(req.query.after) || 0;
  const now = Date.now();
  const items = (notifStore.byUser[auth.uid] || []).filter((x) => now - x.ts < NOTIF_TTL && x.id > after);
  res.json({ items, serverTime: now });
});

// ---------- Games API Routes ----------
app.get('/api/games', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const snap = activeRoomsList();
  const streamTicket = issueStreamTicket(auth.uid);
  res.json({ ...snap, streamTicket, me: pid(auth.uid) });
});

app.get('/api/games/stream', (req, res) => {
  const ticket = String(req.query.ticket || '');
  const info = streamTickets.get(ticket);
  if (!info || info.exp < Date.now()) {
    return res.status(401).end('Unauthorized');
  }
  const roomId = req.query.roomId ? Number(req.query.roomId) : null;

  let mine = 0;
  for (const c of sseClients) if (c.uid === info.uid) mine++;
  if (mine >= 4) { res.writeHead(429, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'Too many open game windows.' })); }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const client = { res, uid: info.uid, roomId: Number.isFinite(roomId) && roomId > 0 ? roomId : null };
  sseClients.add(client);
  sendSse(res, 'lobby', activeRoomsList());
  if (client.roomId) {
    const room = gameStore.rooms.find((r) => Number(r.id) === client.roomId);
    if (room) sendSse(res, 'room', { room: pub(room), viewers: countRoomViewers(client.roomId) });
    for (const c of sseClients) {
      if (Number(c.roomId) === client.roomId) {
        sendSse(c.res, 'viewers', { roomId: client.roomId, viewers: countRoomViewers(client.roomId) });
      }
    }
  }

  const hb = setInterval(() => {
    try { res.write(': ping\n\n'); } catch { clearInterval(hb); }
  }, 20000);

  req.on('close', () => {
    clearInterval(hb);
    sseClients.delete(client);
    if (client.roomId) {
      const viewers = countRoomViewers(client.roomId);
      for (const c of sseClients) {
        if (Number(c.roomId) === client.roomId) {
          sendSse(c.res, 'viewers', { roomId: client.roomId, viewers });
        }
      }
    }
  });
});

app.post('/api/games/create', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });

  const gameKey = String(req.body?.game_key || '');
  const boardState = req.body?.board_state;
  if (!ALLOWED_GAMES.has(gameKey)) return res.status(400).json({ error: 'Unsupported game.' });
  if (!boardState || typeof boardState !== 'object') return res.status(400).json({ error: 'Missing board state.' });

  cleanupStaleRooms();
  const liveRooms = gameStore.rooms.filter((r) => r.status === 'waiting' || r.status === 'active');
  const activeCount = liveRooms.length;
  const gameCount = liveRooms.filter((r) => r.game_key === gameKey).length;
  const myTables = liveRooms.filter((r) => r.player1_id === auth.uid || r.player2_id === auth.uid).length;
  if (myTables >= 2) return res.status(400).json({ error: 'You already have 2 games open. Finish or leave one first.' });
  if (gameCount >= MAX_GAME_INSTANCES) {
    return res.json({ ok: false, reason: 'max_instances', game_key: gameKey, game_count: gameCount, active_count: activeCount });
  }

  const emoji = await fetchUserEmojiCombo(auth.uid, auth.token);
  const nowIso = new Date().toISOString();
  const room = {
    id: gameStore.nextId++,
    game_key: gameKey,
    player1_id: auth.uid,
    player2_id: null,
    player1_emoji: emoji,
    player2_emoji: null,
    status: 'waiting',
    turn: 1,
    move_count: 0,
    winner: null,
    last_move: null,
    board_state: boardState,
    hype_count: 0,
    encourage_count: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };
  gameStore.rooms.unshift(room);
  savePersistedGames();
  broadcastLobbyUpdate();

  res.json({ ok: true, active_count: activeCount + 1, room: pub(room) });
});

app.post('/api/games/:id/join', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const roomId = Number(req.params.id);
  const room = gameStore.rooms.find((r) => Number(r.id) === roomId);
  if (!room) return res.json({ ok: false, reason: 'not_found' });

  if (room.player1_id === auth.uid || room.player2_id === auth.uid) {
    return res.json({ ok: true, room: pub(room) });
  }
  if (room.status !== 'waiting' || room.player2_id) {
    return res.json({ ok: false, reason: 'already_full' });
  }

  room.player2_id = auth.uid;
  room.player2_emoji = await fetchUserEmojiCombo(auth.uid, auth.token);
  room.status = 'active';
  room.last_move = 'Player 2 joined — game started';
  room.updated_at = new Date().toISOString();
  savePersistedGames();
  broadcastRoomState(room);
  notifyUser(room.player1_id, {
    key: `join:${room.id}`, type: 'game_join', room, merge: 'replace',
    text: () => ({ title: `🎲 Someone joined your ${gameLabel(room.game_key)} table`, body: `${room.player2_emoji || 'A player'} is ready. The game has started and you move first.` }),
  });

  res.json({ ok: true, room: pub(room) });
});

app.post('/api/games/:id/move', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const roomId = Number(req.params.id);
  const room = gameStore.rooms.find((r) => Number(r.id) === roomId);
  if (!room) return res.json({ ok: false, reason: 'not_found' });
  if (room.status !== 'active') return res.json({ ok: false, reason: 'not_active', room: pub(room) });

  const isTurnOwner = (room.turn === 1 && room.player1_id === auth.uid) || (room.turn === 2 && room.player2_id === auth.uid);
  if (!isTurnOwner) return res.json({ ok: false, reason: 'not_your_turn', room: pub(room) });

  const expectedMove = Number(req.body?.expected_move);
  if (room.move_count !== expectedMove) {
    return res.json({ ok: false, reason: 'stale_move', room: pub(room) });
  }

  const nextTurn = Number(req.body?.next_turn);
  const winnerRaw = req.body?.winner;
  const winner = winnerRaw === null || winnerRaw === undefined ? null : Number(winnerRaw);
  const nextState = req.body?.next_state;
  const lastMove = String(req.body?.last_move || '').slice(0, 120);

  if (![1, 2].includes(nextTurn)) return res.status(400).json({ error: 'Invalid turn.' });
  if (winner !== null && ![0, 1, 2].includes(winner)) return res.status(400).json({ error: 'Invalid winner.' });
  if (!nextState || typeof nextState !== 'object') return res.status(400).json({ error: 'Invalid board state.' });

  room.board_state = nextState;
  room.turn = nextTurn;
  room.move_count += 1;
  room.winner = winner;
  room.status = winner !== null ? 'finished' : 'active';
  room.last_move = lastMove;
  room.updated_at = new Date().toISOString();

  savePersistedGames();
  broadcastRoomState(room);

  const opp = otherPlayer(room, auth.uid);
  if (opp) {
    clearNotifKey(opp, `turn:${room.id}`);
    if (winner === null) {
      notifyUser(opp, {
        key: `turn:${room.id}`, type: 'game_turn', room, merge: 'replace',
        text: () => ({ title: `🎲 Your turn in ${gameLabel(room.game_key)}`, body: lastMove ? `Their move: ${lastMove}` : 'Your opponent has played.' }),
      });
    } else {
      const oppSeat = room.player1_id === opp ? 1 : 2;
      notifyUser(opp, {
        key: `over:${room.id}`, type: 'game_over', room, merge: 'replace',
        text: () => ({
          title: winner === 0 ? `🤝 ${gameLabel(room.game_key)}: it's a draw` : winner === oppSeat ? `🏆 You won at ${gameLabel(room.game_key)}!` : `🎲 ${gameLabel(room.game_key)} is over`,
          body: winner === 0 ? 'Well played, both of you.' : winner === oppSeat ? 'Well played!' : 'Your opponent won this one. Ask for a rematch!',
        }),
      });
    }
  }

  res.json({ ok: true, room: pub(room) });
});

app.post('/api/games/:id/leave', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const roomId = Number(req.params.id);
  const room = gameStore.rooms.find((r) => Number(r.id) === roomId);
  if (!room) return res.json({ ok: false, reason: 'not_found' });

  if (room.player1_id !== auth.uid && room.player2_id !== auth.uid) {
    return res.status(403).json({ error: 'Only seated players can close or resign.' });
  }

  if (room.status === 'waiting' && room.player1_id === auth.uid) {
    room.status = 'abandoned';
    room.last_move = 'Host closed table';
    room.updated_at = new Date().toISOString();
  } else if (room.status === 'active') {
    room.status = 'finished';
    room.winner = room.player1_id === auth.uid ? 2 : 1;
    room.last_move = room.player1_id === auth.uid ? 'Player 1 resigned' : 'Player 2 resigned';
    room.updated_at = new Date().toISOString();
  }

  savePersistedGames();
  broadcastRoomState(room);

  if (room.status === 'finished' && room.winner) {
    const opp = otherPlayer(room, auth.uid);
    if (opp) {
      clearNotifKey(opp, `turn:${room.id}`);
      notifyUser(opp, {
        key: `over:${room.id}`, type: 'game_over', room, merge: 'replace',
        text: () => ({ title: `🏆 You won at ${gameLabel(room.game_key)}!`, body: 'Your opponent resigned.' }),
      });
    }
  }

  res.json({ ok: true, room: pub(room) });
});

app.post('/api/games/:id/hype', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const roomId = Number(req.params.id);
  const room = gameStore.rooms.find((r) => Number(r.id) === roomId);
  if (!room || (room.status !== 'waiting' && room.status !== 'active')) {
    return res.json({ ok: false, reason: 'room_closed' });
  }

  const throttleKey = `${auth.uid}:${roomId}`;
  const now = Date.now();
  if (now - (hypeThrottle.get(throttleKey) || 0) < 2000) {
    return res.json({ ok: false, reason: 'cooldown' });
  }
  hypeThrottle.set(throttleKey, now);

  const kind = String(req.body?.kind || '').toLowerCase() === 'encourage' ? 'encourage' : 'hype';
  if (kind === 'encourage') room.encourage_count += 1;
  else room.hype_count += 1;
  room.updated_at = new Date().toISOString();
  savePersistedGames();

  for (const pid of [room.player1_id, room.player2_id]) {
    if (!pid) continue;
    notifyUser(pid, {
      key: `cheer:${room.id}:${kind}`, type: kind === 'encourage' ? 'game_encourage' : 'game_hype', room, merge: 'count',
      text: (n) => (kind === 'encourage'
        ? { title: n > 1 ? `🌸 ${n} people sent you encouragement` : '🌸 Someone sent you encouragement', body: `Anonymous, during your ${gameLabel(room.game_key)} game.` }
        : { title: n > 1 ? `🙌 ${n} people hyped you up` : '🙌 Someone hyped you up', body: `Anonymous, during your ${gameLabel(room.game_key)} game.` }),
    });
  }

  broadcastRoomHype(roomId, {
    kind,
    hype_count: room.hype_count,
    encourage_count: room.encourage_count,
  });
  broadcastLobbyUpdate();

  res.json({
    ok: true,
    kind,
    hype_count: room.hype_count,
    encourage_count: room.encourage_count,
  });
});

// ---------- Ads Preference & Google AdSense Config Routes ----------
app.get('/api/ads/state', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const adsEnabled = adPrefs[auth.uid] !== false;
  res.json({
    adsEnabled,
    adsense: {
      enabled: adsenseCfg.enabled,
      clientId: adsenseCfg.clientId,
      slotId: adsenseCfg.slotId,
    },
  });
});

app.post('/api/ads/preference', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const adsEnabled = req.body?.adsEnabled !== false;
  adPrefs[auth.uid] = adsEnabled;
  writeJsonFile(AD_PREFS_FILE, adPrefs);
  res.json({ ok: true, adsEnabled });
});

app.post('/api/ads/config', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const profile = await fetchUserProfileRow(auth.uid, auth.token);
  if (!profile || (profile.role !== 'developer' && !profile.is_head_developer)) {
    return res.status(403).json({ error: 'Only developers can update AdSense settings.' });
  }

  const enabled = req.body?.enabled !== false;
  const clientId = String(req.body?.clientId || '').trim();
  const slotId = String(req.body?.slotId || '').trim();

  if (clientId && !/^ca-pub-\d{8,24}$/.test(clientId)) {
    return res.status(400).json({ error: 'Publisher ID must look like ca-pub-1234567890123456.' });
  }
  if (slotId && !/^\d{5,20}$/.test(slotId)) {
    return res.status(400).json({ error: 'Ad Slot ID must be numeric (for example 1234567890).' });
  }

  adsenseCfg.enabled = enabled;
  adsenseCfg.clientId = clientId;
  adsenseCfg.slotId = slotId;
  writeJsonFile(ADSENSE_CFG_FILE, adsenseCfg);

  res.json({ ok: true, adsense: { ...adsenseCfg } });
});

// ---------- Developer-Only Supabase SQL Export Routes ----------
const SQL_EXPORT_FILES = [
  'delete-user.sql',
  'forum-beta.sql',
  'forum-hype.sql',
  'post-delete.sql',
  'forum-games.sql',
  'forum-ads.sql',
  'support-page.sql',
  'forum-notifications.sql',
  'forum-mod-alerts.sql',
];
const SQL_EXPORT_SET = new Set(SQL_EXPORT_FILES);

async function verifyDeveloperRequest(req, res) {
  const auth = await verifyBearerUser(req);
  if (!auth) {
    res.status(401).json({ error: 'Please log in first.' });
    return null;
  }
  const profile = await fetchUserProfileRow(auth.uid, auth.token);
  if (!profile || (profile.role !== 'developer' && !profile.is_head_developer)) {
    res.status(403).json({ error: 'Only developers can download Supabase SQL files.' });
    return null;
  }
  return auth;
}

app.get('/api/dev/sql-bundle', async (req, res) => {
  const auth = await verifyDeveloperRequest(req, res);
  if (!auth) return;

  const chunks = [];
  for (const name of SQL_EXPORT_FILES) {
    const fp = path.join(__dirname, name);
    if (!fs.existsSync(fp)) continue;
    const body = fs.readFileSync(fp, 'utf8').trim();
    chunks.push(`/* FILE: ${name} */\n\n${body}`);
  }

  res.setHeader('Content-Type', 'application/sql; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="supabase-all-updates.sql"');
  res.send(chunks.join('\n\n\n') + '\n');
});

app.get('/api/dev/sql/:name', async (req, res) => {
  const auth = await verifyDeveloperRequest(req, res);
  if (!auth) return;

  const name = path.basename(String(req.params.name || ''));
  if (!SQL_EXPORT_SET.has(name)) {
    return res.status(404).json({ error: 'SQL file not found.' });
  }
  const fp = path.join(__dirname, name);
  if (!fs.existsSync(fp)) {
    return res.status(404).json({ error: 'SQL file not found.' });
  }

  res.setHeader('Content-Type', 'application/sql; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(fs.readFileSync(fp, 'utf8'));
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

// Pages and scripts are always re-checked, so an update can never leave a mix of old and new files on a device
app.use(express.static(PUBLIC_DIR, {
  dotfiles: 'ignore',
  index: false,
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  },
}));

app.use((req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, req, res, _next) => {
  if (req.path.startsWith('/api')) {
    return res.status(err?.status || 400).json({ error: 'Invalid request' });
  }
  res.status(500).send('Server error');
});

if (require.main === module || !process.env.VERCEL) {
  app.listen(PORT, HOST, () => {
    console.log(`Youth Ladder Zambia running at http://${HOST}:${PORT}`);
  });
}

module.exports = app;
