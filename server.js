const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.use(express.json({ limit: '128kb' }));

// ---------- CORS for the Android app (it loads its pages from https://localhost and calls this server) ----------
const APP_ORIGINS = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost']);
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

app.use((req, res, next) => {
  const blocked = [
    '/server.js',
    '/package.json',
    '/package-lock.json',
    '/delete-user.sql',
    '/forum-beta.sql',
    '/forum-hype.sql',
    '/post-delete.sql',
    '/forum-games.sql',
    '/forum-ads.sql',
    '/support-page.sql',
  ];
  if (blocked.includes(req.path)) {
    return res.status(404).send('Not found');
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
  res.sendFile(path.join(__dirname, 'welcome.html'));
});

// ---------- Public Supabase config reader (URL + publishable key only, no secrets) ----------
function readPublicSupabaseConfig() {
  let url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  let anonKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  if (!url || !anonKey) {
    try {
      const cfg = fs.readFileSync(path.join(__dirname, 'config.js'), 'utf8');
      const u = cfg.match(/SUPABASE_URL\s*:\s*["']([^"']+)["']/);
      const k = cfg.match(/SUPABASE_ANON_KEY\s*:\s*["']([^"']+)["']/);
      if (!url && u) url = u[1];
      if (!anonKey && k) anonKey = k[1];
    } catch { /* ignore */ }
  }
  return { url: url.replace(/\/+$/, ''), anonKey };
}

const SB_CFG = readPublicSupabaseConfig();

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
      const cfg = fs.readFileSync(path.join(__dirname, 'config.js'), 'utf8');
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
const MAX_GAME_INSTANCES = 5;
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

function activeRoomsList() {
  cleanupStaleRooms();
  const live = gameStore.rooms.filter((r) => r.status === 'waiting' || r.status === 'active');
  const recentDone = gameStore.rooms
    .filter((r) => r.status === 'finished')
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
    .slice(0, 3);
  return {
    rooms: [...live, ...recentDone].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)),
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
      sendSse(c.res, 'room', { room, viewers });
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

// ---------- Games API Routes ----------
app.get('/api/games', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const snap = activeRoomsList();
  const streamTicket = issueStreamTicket(auth.uid);
  res.json({ ...snap, streamTicket });
});

app.get('/api/games/stream', (req, res) => {
  const ticket = String(req.query.ticket || '');
  const info = streamTickets.get(ticket);
  if (!info || info.exp < Date.now()) {
    return res.status(401).end('Unauthorized');
  }
  const roomId = req.query.roomId ? Number(req.query.roomId) : null;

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
    if (room) sendSse(res, 'room', { room, viewers: countRoomViewers(client.roomId) });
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

  res.json({ ok: true, active_count: activeCount + 1, room });
});

app.post('/api/games/:id/join', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const roomId = Number(req.params.id);
  const room = gameStore.rooms.find((r) => Number(r.id) === roomId);
  if (!room) return res.json({ ok: false, reason: 'not_found' });

  if (room.player1_id === auth.uid || room.player2_id === auth.uid) {
    return res.json({ ok: true, room });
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

  res.json({ ok: true, room });
});

app.post('/api/games/:id/move', async (req, res) => {
  const auth = await verifyBearerUser(req);
  if (!auth) return res.status(401).json({ error: 'Please log in first.' });
  const roomId = Number(req.params.id);
  const room = gameStore.rooms.find((r) => Number(r.id) === roomId);
  if (!room) return res.json({ ok: false, reason: 'not_found' });
  if (room.status !== 'active') return res.json({ ok: false, reason: 'not_active', room });

  const isTurnOwner = (room.turn === 1 && room.player1_id === auth.uid) || (room.turn === 2 && room.player2_id === auth.uid);
  if (!isTurnOwner) return res.json({ ok: false, reason: 'not_your_turn', room });

  const expectedMove = Number(req.body?.expected_move);
  if (room.move_count !== expectedMove) {
    return res.json({ ok: false, reason: 'stale_move', room });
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

  res.json({ ok: true, room });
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

  res.json({ ok: true, room });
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

app.use(express.static(__dirname));

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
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
