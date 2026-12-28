// ============================================================
// Youth Ladder Zambia: games-ui.js
// Real-time African Board Games section inside the Community tab.
// Chess, Checkers and 11 African board games. Strict max of 5 tables PER GAME,
// live watching (spectating), anonymous real-time spectator hype,
// and two closable Google AdSense placements.
// Uses Supabase `game_rooms` when installed, or automatically runs via
// the built-in Express real-time SSE games server (/api/games/*).
// ============================================================
(() => {
  "use strict";

  const MAX_PER_GAME = 15; // tables (waiting + active) allowed per game
  const $ = (id) => document.getElementById(id);
  const A = () => window.APP;
  const me = () => A()?.state?.profile || null;
  const G = () => window.AFRICAN_GAMES;
  const friendly = (e) => (A()?.friendly ? A().friendly(e) : e?.message || "Something went wrong");

  const S = {
    view: "feed", // "feed" | "games"
    backend: "auto", // "auto" | "supabase" | "api"
    rooms: [],
    activeCount: 0,
    openRoomId: null,
    openRoom: null,
    localUI: { selected: null },
    spectatorsOnline: 0,
    busy: false,
    hypeCooldownUntil: 0,
    lobbyChannel: null,
    roomChannel: null,
    roomChannelId: null,
    sseSource: null,
    sseRoomId: null,
    streamTicket: "",
    myPid: "",              // the one-way code the server uses for me (real account ids are never sent to other players)
    pollTimer: null,
    notice: "",
    lastKnownMoveByRoom: new Map(),
    adsEnabled: true,
    adsLoadedForUser: "",
    adsense: { enabled: true, clientId: "", slotId: "" },
    adMounted: { top: "", bottom: "" },
    adClosed: { top: false, bottom: false },
    adsScriptClient: "",
    filter: "all",
    lastSig: "",
    soundedMove: new Map(),   // roomId -> move number whose sound + tap already played when the player touched the board
  };

  function el(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else if (k === "disabled") node.disabled = !!v;
      else node.setAttribute(k, v === true ? "" : String(v));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid != null && kid !== false) node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return node;
  }

  function frag(html) {
    const t = document.createElement("template");
    t.innerHTML = String(html || "").trim();
    return t.content.firstElementChild;
  }

  function playerLabel(room, seat) {
    const emoji = seat === 1 ? room.player1_emoji : room.player2_emoji;
    const chipHtml = emoji && window.social?.chip ? window.social.chip(emoji, "sm") : "";
    const chipEl = chipHtml ? frag(chipHtml) : null;
    const myId = S.myPid || me()?.id;
    const isMe = me() && myId && ((seat === 1 && room.player1_id === myId) || (seat === 2 && room.player2_id === myId));
    const text = seat === 2 && !room.player2_id
      ? "Waiting for Player 2…"
      : `Player ${seat}${isMe ? " (You)" : ""}`;
    return el("span", { class: "inline-flex items-center gap-1.5" }, chipEl, text);
  }

  async function apiRequest(url, method = "GET", body = null) {
    const sb = A()?.sb;
    if (!sb) throw new Error("Not configured");
    const { data: { session } } = await sb.auth.getSession();
    const token = session?.access_token;
    if (!token) throw new Error("Please log in first.");

    const opts = {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    };
    const resp = await fetch(url, opts);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data?.error || "Request failed");
    return data;
  }

  // ---------- Community Tab View Switcher ----------
  function setCommunityView(next) {
    S.view = next === "games" ? "games" : "feed";
    const feedBox = $("community-feed-section");
    const gamesBox = $("community-games-section");
    const feedBtn = $("comm-tab-feed-btn");
    const gamesBtn = $("comm-tab-games-btn");
    if (feedBox) feedBox.classList.toggle("hidden", S.view !== "feed");
    if (gamesBox) gamesBox.classList.toggle("hidden", S.view !== "games");
    if (feedBtn) {
      feedBtn.classList.toggle("is-active", S.view === "feed");
      feedBtn.setAttribute("aria-selected", String(S.view === "feed"));
    }
    if (gamesBtn) {
      gamesBtn.classList.toggle("is-active", S.view === "games");
      gamesBtn.setAttribute("aria-selected", String(S.view === "games"));
    }

    if (S.view === "games") {
      loadAdsState();
      loadRooms();
      startPolling();
    } else {
      stopPolling();
    }
  }

  // ---------- Google AdSense: two closable placements + per-account opt-out ----------
  const adLocalKey = (uid) => `ylz-games-ads-${uid}`;
  const adClosedKey = (uid) => `ylz-games-adclosed-${uid}`;
  const AD_SLOTS = ["top", "bottom"];

  function effectiveAdsense() {
    const cfgClient = String(window.YL_CONFIG?.ADSENSE_CLIENT_ID || "").trim();
    const cfgSlot = String(window.YL_CONFIG?.ADSENSE_GAME_SLOT_ID || "").trim();
    return {
      enabled: S.adsense.enabled !== false,
      clientId: S.adsense.clientId || cfgClient,
      slotId: S.adsense.slotId || cfgSlot,
    };
  }

  function ensureAdsenseScript(clientId) {
    if (!clientId || S.adsScriptClient === clientId) return;
    // index.html already ships the official AdSense snippet in <head>; never load it twice.
    if (document.querySelector('script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]')) {
      S.adsScriptClient = clientId;
      return;
    }
    const sc = document.createElement("script");
    sc.async = true;
    sc.crossOrigin = "anonymous";
    sc.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
    document.head.append(sc);
    S.adsScriptClient = clientId;
  }

  function loadClosedAds(uid) {
    try {
      const raw = JSON.parse(sessionStorage.getItem(adClosedKey(uid)) || "{}");
      S.adClosed = { top: !!raw.top, bottom: !!raw.bottom };
    } catch { S.adClosed = { top: false, bottom: false }; }
  }

  // The small corner "×": hides that one ad for the rest of this browser session.
  function closeAd(slot) {
    S.adClosed[slot] = true;
    S.adMounted[slot] = "";
    const u = me();
    if (u) { try { sessionStorage.setItem(adClosedKey(u.id), JSON.stringify(S.adClosed)); } catch { /* ignore */ } }
    renderAdSpot();
  }

  async function loadAdsState(force = false) {
    const u = me();
    if (!u) {
      S.adsEnabled = true;
      S.adsLoadedForUser = "";
      renderAccountAdCard();
      renderAdSpot();
      return;
    }
    loadClosedAds(u.id);
    const localSaved = localStorage.getItem(adLocalKey(u.id));
    if (localSaved === "off") S.adsEnabled = false;
    else if (localSaved === "on") S.adsEnabled = true;

    if (!force && S.adsLoadedForUser === u.id) {
      renderAccountAdCard();
      renderAdSpot();
      return;
    }

    try {
      const data = await apiRequest("/api/ads/state");
      if (typeof data.adsEnabled === "boolean") {
        S.adsEnabled = data.adsEnabled;
        localStorage.setItem(adLocalKey(u.id), data.adsEnabled ? "on" : "off");
      }
      if (data.adsense) {
        S.adsense = {
          enabled: data.adsense.enabled !== false,
          clientId: String(data.adsense.clientId || "").trim(),
          slotId: String(data.adsense.slotId || "").trim(),
        };
      }
      S.adsLoadedForUser = u.id;
    } catch { /* keep local preference if offline */ }
    renderAccountAdCard();
    renderAdSpot();
  }

  async function setAdsEnabled(enabled) {
    const u = me();
    if (!u) return;
    const next = !!enabled;
    S.adsEnabled = next;
    localStorage.setItem(adLocalKey(u.id), next ? "on" : "off");
    if (next) {
      S.adClosed = { top: false, bottom: false };
      try { sessionStorage.removeItem(adClosedKey(u.id)); } catch { /* ignore */ }
    }
    S.adMounted = { top: "", bottom: "" };
    renderAccountAdCard();
    renderAdSpot();
    try {
      await apiRequest("/api/ads/preference", "POST", { adsEnabled: next });
    } catch { /* local preference still respected */ }
  }

  function renderAccountAdCard() {
    const box = $("account-ad-pref-card");
    if (!box) return;
    const u = me();
    if (!u) {
      box.classList.add("hidden");
      box.replaceChildren();
      return;
    }
    box.classList.remove("hidden");
    box.replaceChildren(
      el("h3", { class: "dock-card-title mb-1" }, "📢 Games Page Ad Preferences"),
      el("p", { class: "text-xs text-gray-500 mb-3" },
        "Control whether Google ads appear for your account inside the Board Games lounge. You can also close any single ad with its small × button."),
      el("div", { class: "sc-toggle-row", style: "border-bottom:0;padding-bottom:0" },
        el("span", { class: "text-sm font-semibold text-gray-700" },
          S.adsEnabled ? "Ads are ON for your account" : "Ads are turned OFF for your account"),
        el("div", { class: "sc-seg" },
          el("button", {
            type: "button",
            class: `sc-segbtn${S.adsEnabled ? " on" : ""}`,
            "aria-pressed": String(S.adsEnabled),
            onclick: () => setAdsEnabled(true),
          }, "On"),
          el("button", {
            type: "button",
            class: `sc-segbtn${!S.adsEnabled ? " on" : ""}`,
            "aria-pressed": String(!S.adsEnabled),
            onclick: () => setAdsEnabled(false),
          }, "Off")
        )
      )
    );
  }

  function isDeveloper(u) {
    return !!u && (u.role === "developer" || u.is_head_developer === true);
  }

  function renderAdSlot(slot) {
    const host = $(`ag-ad-${slot}`);
    if (!host) return;
    const u = me();
    const clear = () => { S.adMounted[slot] = ""; host.replaceChildren(); };

    // The top banner belongs to the lobby only; hide (don't destroy) it while a table is open
    // so the ad is never re-requested.
    host.hidden = slot === "top" && !!S.openRoom;

    const cfg = effectiveAdsense();
    if (!u || S.view !== "games" || !cfg.enabled || S.adClosed[slot]) { clear(); return; }

    if (!S.adsEnabled) {
      if (slot === "top") { clear(); return; }
      if (S.adMounted[slot] === "off") return;
      S.adMounted[slot] = "off";
      host.replaceChildren(
        el("div", { class: "ag-ad-offbar" },
          el("span", {}, "Ads are turned off for your account."),
          el("button", { type: "button", class: "ag-ad-optout", onclick: () => setAdsEnabled(true) }, "Turn ads back on")
        )
      );
      return;
    }

    const liveReady = Boolean(cfg.clientId && cfg.slotId);
    if (!liveReady && !isDeveloper(u)) { clear(); return; } // members never see an empty ad box

    const key = liveReady ? `live:${cfg.clientId}:${cfg.slotId}` : "dev-hint";
    if (S.adMounted[slot] === key && host.children.length) return;
    S.adMounted[slot] = key;

    let frameBody;
    if (liveReady) {
      ensureAdsenseScript(cfg.clientId);
      const ins = document.createElement("ins");
      ins.className = "adsbygoogle";
      ins.style.display = "block";
      ins.setAttribute("data-ad-client", cfg.clientId);
      ins.setAttribute("data-ad-slot", cfg.slotId);
      ins.setAttribute("data-ad-format", "auto");
      ins.setAttribute("data-full-width-responsive", "true");
      frameBody = el("div", { class: "ag-ad-frame is-live" }, ins);
      setTimeout(() => {
        try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* ignore */ }
      }, 40);
    } else {
      frameBody = el("div", { class: "ag-ad-frame" },
        el("p", { class: "text-xs text-gray-500 max-w-md" },
          "Developer note: the AdSense script is installed. Add your ad unit's Slot ID (AdSense → Ads → By ad unit) as ADSENSE_GAME_SLOT_ID in config.js, or in the Developer Control Panel, and ads will appear here. Members don't see this box."));
    }

    host.replaceChildren(
      el("aside", { class: `ag-ad-card ag-ad-${slot}`, "aria-label": "Advertisement" },
        el("button", {
          type: "button",
          class: "ag-ad-close",
          "aria-label": "Close ad",
          title: "Close ad",
          onclick: () => closeAd(slot),
        }, el("span", { "aria-hidden": "true" }, "×")),
        el("div", { class: "ag-ad-label" }, "Advertisement"),
        frameBody
      )
    );
  }

  function renderAdSpot() {
    AD_SLOTS.forEach(renderAdSlot);
  }

  // ---------- SSE Real-Time Stream (Built-In Express Server Backend) ----------
  function closeSse() {
    if (S.sseSource) {
      S.sseSource.close();
      S.sseSource = null;
      S.sseRoomId = null;
    }
  }

  function ensureSse(roomId = S.openRoomId) {
    if (S.backend !== "api" || !S.streamTicket || !me() || typeof EventSource === "undefined") return;
    const normRoom = roomId ? Number(roomId) : null;
    if (S.sseSource && S.sseSource.readyState !== 2 && S.sseRoomId === normRoom) return;
    closeSse();

    const q = new URLSearchParams({ ticket: S.streamTicket });
    if (normRoom) q.set("roomId", String(normRoom));
    const src = new EventSource(`/api/games/stream?${q.toString()}`);

    src.addEventListener("lobby", (ev) => {
      try {
        const snap = JSON.parse(ev.data);
        if (Array.isArray(snap.rooms)) {
          S.rooms = snap.rooms;
          S.activeCount = Number(snap.activeCount) || 0;
          if (S.openRoomId != null) {
            const match = S.rooms.find((r) => Number(r.id) === Number(S.openRoomId));
            if (match) applyIncomingRoom(match);
          }
          if (S.view === "games") renderGames();
        }
      } catch { /* ignore */ }
    });

    src.addEventListener("room", (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        if (payload?.room && Number(payload.room.id) === Number(S.openRoomId)) {
          if (typeof payload.viewers === "number") S.spectatorsOnline = payload.viewers;
          applyIncomingRoom(payload.room);
          if (S.view === "games") renderGames();
        }
      } catch { /* ignore */ }
    });

    src.addEventListener("viewers", (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        if (Number(payload?.roomId) === Number(S.openRoomId) && typeof payload.viewers === "number") {
          S.spectatorsOnline = payload.viewers;
          if (S.view === "games") renderGames();
        }
      } catch { /* ignore */ }
    });

    src.addEventListener("hype", (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        if (!payload || Number(payload.roomId) !== Number(S.openRoomId)) return;
        triggerIncomingHypeFx(payload);
      } catch { /* ignore */ }
    });

    src.onerror = () => {
      if (src.readyState === 2) {
        S.sseSource = null;
        S.sseRoomId = null;
        S.streamTicket = "";
      }
    };

    S.sseSource = src;
    S.sseRoomId = normRoom;
  }

  function triggerIncomingHypeFx(payload) {
    const stage = document.getElementById("ag-board-stage");
    if (payload.kind === "encourage") {
      window.fx?.encourageReceived?.({
        targetEl: stage,
        message: "Someone watching sent quiet encouragement!",
      });
    } else {
      window.fx?.hypeReceived?.({
        targetEl: stage,
        message: "Someone watching hyped up this match!",
      });
    }
    if (S.openRoom && Number(S.openRoom.id) === Number(payload.roomId)) {
      if (typeof payload.hype_count === "number") S.openRoom.hype_count = payload.hype_count;
      if (typeof payload.encourage_count === "number") S.openRoom.encourage_count = payload.encourage_count;
      renderGames();
    }
  }

  // ---------- Database & Realtime Sync ----------
  async function loadRooms() {
    const sb = A()?.sb;
    if (!sb || !me()) {
      S.rooms = [];
      S.activeCount = 0;
      renderGames();
      return;
    }

    if (S.backend !== "api") {
      const r = await sb
        .from("game_rooms")
        .select("*")
        .in("status", ["waiting", "active", "finished"])
        .order("updated_at", { ascending: false })
        .limit(120);

      if (!r.error) {
        S.backend = "supabase";
        startLobbyRealtime();
        const rows = r.data || [];
        const live = rows.filter((x) => x.status === "waiting" || x.status === "active");
        const recentDone = rows.filter((x) => x.status === "finished").slice(0, 3);
        S.rooms = [...live, ...recentDone];
        S.activeCount = live.length;

        if (S.openRoomId != null) {
          const updated = rows.find((x) => Number(x.id) === Number(S.openRoomId));
          if (updated) {
            applyIncomingRoom(updated);
          } else {
            const single = await sb.from("game_rooms").select("*").eq("id", S.openRoomId).maybeSingle();
            if (single.data) applyIncomingRoom(single.data);
          }
        }
        renderGames();
        return;
      }

      const missing = /42P01|PGRST205|does not exist|schema cache/i.test(`${r.error.code || ""} ${r.error.message || ""}`);
      if (!missing) {
        S.notice = friendly(r.error);
        renderGames();
        return;
      }
      S.backend = "api";
    }

    try {
      const data = await apiRequest("/api/games");
      S.rooms = data.rooms || [];
      S.activeCount = Number(data.activeCount) || 0;
      if (data.streamTicket) S.streamTicket = data.streamTicket;
      if (data.me) S.myPid = data.me;
      ensureSse(S.openRoomId);

      if (S.openRoomId != null) {
        const updated = S.rooms.find((x) => Number(x.id) === Number(S.openRoomId));
        if (updated) applyIncomingRoom(updated);
      }
    } catch (err) {
      S.notice = friendly(err);
    }
    renderGames();
  }

  function applyIncomingRoom(room) {
    if (!room) return;
    const prevMove = S.lastKnownMoveByRoom.get(room.id);
    const prevRoom = S.openRoom?.id === room.id ? S.openRoom : null;
    const prevStatus = prevRoom ? prevRoom.status : null;
    S.openRoom = room;
    S.lastKnownMoveByRoom.set(room.id, room.move_count);
    if (prevMove != null && room.move_count > prevMove) {
      S.localUI = { selected: null };
      const already = S.soundedMove.get(room.id);
      if (already != null && already >= room.move_count) {
        // our own move: its sound and tap already played the moment the player touched the board
      } else if (window.gameSound && prevRoom) {
        const uid = S.myPid || me()?.id;
        window.gameSound.onRemote(prevRoom, room, uid && room.player1_id === uid ? 1 : uid && room.player2_id === uid ? 2 : 0);
      } else window.fx?.click?.();
    }
    if (prevStatus && prevStatus !== "finished" && room.status === "finished" && room.winner != null) {
      const msg = room.winner === 0 ? "Match ended in a draw!" : `Player ${room.winner} wins ${G()?.BY_KEY[room.game_key]?.name || "the match"}!`;
      window.fx?.celebrate?.({ title: "Game Complete!", text: msg, power: 2 });
    }
  }

  function startLobbyRealtime() {
    const sb = A()?.sb;
    if (S.backend !== "supabase" || !sb || !me() || S.lobbyChannel) return;
    const ch = sb.channel("african-games-lobby", { config: { broadcast: { self: false } } });
    ch.on("postgres_changes", { event: "*", schema: "public", table: "game_rooms" }, () => {
      if (S.view === "games") loadRooms();
    });
    ch.on("broadcast", { event: "lobby:refresh" }, () => {
      if (S.view === "games") loadRooms();
    });
    ch.subscribe();
    S.lobbyChannel = ch;
  }

  function leaveRoomChannel() {
    const sb = A()?.sb;
    if (S.roomChannel && sb) {
      sb.removeChannel(S.roomChannel);
    }
    S.roomChannel = null;
    S.roomChannelId = null;
    S.spectatorsOnline = 0;
    if (S.backend === "api") ensureSse(null);
  }

  function joinRoomChannel(roomId) {
    if (S.backend === "api") {
      ensureSse(roomId);
      return;
    }
    const sb = A()?.sb;
    if (!sb || !me() || !roomId) return;
    if (S.roomChannelId === roomId && S.roomChannel) return;
    leaveRoomChannel();

    const ch = sb.channel(`african-game-room-${roomId}`, {
      config: {
        broadcast: { self: false },
        presence: { key: `viewer-${S.myPid || "p"}-${Math.random().toString(36).slice(2, 7)}` },
      },
    });

    ch.on("presence", { event: "sync" }, () => {
      const stateMap = ch.presenceState?.() || {};
      S.spectatorsOnline = Object.keys(stateMap).length;
      if (S.view === "games" && S.openRoomId === roomId) renderGames();
    });

    ch.on("broadcast", { event: "room:state" }, ({ payload }) => {
      if (!payload?.room || Number(payload.room.id) !== Number(roomId)) return;
      applyIncomingRoom(payload.room);
      loadRooms();
    });

    ch.on("broadcast", { event: "room:hype" }, ({ payload }) => {
      if (!payload || Number(payload.roomId) !== Number(roomId)) return;
      triggerIncomingHypeFx(payload);
    });

    ch.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        try { await ch.track({ watching: true }); } catch { /* ignore */ }
      }
    });

    S.roomChannel = ch;
    S.roomChannelId = roomId;
  }

  function startPolling() {
    if (S.pollTimer) return;
    S.pollTimer = setInterval(() => {
      if (!document.hidden && S.view === "games" && me()) loadRooms();
    }, 3500);
  }

  function stopPolling() {
    if (S.pollTimer) {
      clearInterval(S.pollTimer);
      S.pollTimer = null;
    }
  }

  // ---------- Per-game table counts ----------
  const isLive = (r) => r.status === "waiting" || r.status === "active";
  const liveCount = (key) => S.rooms.filter((r) => r.game_key === key && isLive(r)).length;

  // ---------- Actions ----------
  async function createRoom(gameKey) {
    const sb = A()?.sb;
    const engine = G()?.ENGINES?.[gameKey];
    if (!sb || !me() || !engine || S.busy) return;
    if (liveCount(gameKey) >= MAX_PER_GAME) {
      S.notice = `${G()?.BY_KEY[gameKey]?.name || "This game"} already has ${MAX_PER_GAME} tables open. Join or watch one instead!`;
      renderGames();
      return;
    }
    S.busy = true;
    S.notice = "";
    renderGames();
    try {
      let data = null;
      if (S.backend === "api") {
        data = await apiRequest("/api/games/create", "POST", {
          game_key: gameKey,
          board_state: engine.initState(),
        });
      } else {
        const r = await sb.rpc("create_game_room", {
          p_game_key: gameKey,
          p_board_state: engine.initState(),
        });
        if (r.error) throw r.error;
        data = r.data;
      }

      if (!data?.ok) {
        S.notice = data?.reason === "max_instances"
          ? `${G()?.BY_KEY[gameKey]?.name || "This game"} already has ${MAX_PER_GAME} tables open. Join or watch one instead!`
          : "Could not open table right now.";
      } else if (data.room) {
        S.openRoomId = data.room.id;
        S.localUI = { selected: null };
        applyIncomingRoom(data.room);
        joinRoomChannel(data.room.id);
        S.lobbyChannel?.send({ type: "broadcast", event: "lobby:refresh", payload: { roomId: data.room.id } });
      }
    } catch (err) {
      S.notice = friendly(err);
    } finally {
      S.busy = false;
      await loadRooms();
    }
  }

  async function joinRoom(roomId) {
    const sb = A()?.sb;
    if (!sb || !me() || S.busy) return;
    S.busy = true;
    S.notice = "";
    try {
      let data = null;
      if (S.backend === "api") {
        data = await apiRequest(`/api/games/${Number(roomId)}/join`, "POST", {});
      } else {
        const r = await sb.rpc("join_game_room", { p_room_id: roomId });
        if (r.error) throw r.error;
        data = r.data;
      }

      if (!data?.ok) {
        S.notice = "That table is already full or closed.";
      } else if (data.room) {
        S.openRoomId = data.room.id;
        S.localUI = { selected: null };
        applyIncomingRoom(data.room);
        joinRoomChannel(data.room.id);
        S.roomChannel?.send({ type: "broadcast", event: "room:state", payload: { room: data.room } });
        S.lobbyChannel?.send({ type: "broadcast", event: "lobby:refresh", payload: { roomId: data.room.id } });
      }
    } catch (err) {
      S.notice = friendly(err);
    } finally {
      S.busy = false;
      await loadRooms();
    }
  }

  function watchRoom(room) {
    S.openRoomId = room.id;
    S.localUI = { selected: null };
    applyIncomingRoom(room);
    joinRoomChannel(room.id);
    renderGames();
  }

  function closeViewer() {
    S.openRoomId = null;
    S.openRoom = null;
    S.localUI = { selected: null };
    leaveRoomChannel();
    loadRooms();
  }

  async function submitMove(room, { nextState, nextTurn, winner, lastMove }) {
    const sb = A()?.sb;
    if (!sb || !me() || S.busy) return;
    S.busy = true;
    S.notice = "";
    try { window.gameSound?.onLocal(room, nextState, winner, lastMove); S.soundedMove.set(room.id, room.move_count + 1); } catch { /* sound is optional */ }
    try {
      let data = null;
      if (S.backend === "api") {
        data = await apiRequest(`/api/games/${Number(room.id)}/move`, "POST", {
          expected_move: room.move_count,
          next_state: nextState,
          next_turn: nextTurn,
          winner: winner ?? null,
          last_move: lastMove || "",
        });
      } else {
        const r = await sb.rpc("submit_game_move", {
          p_room_id: room.id,
          p_expected_move: room.move_count,
          p_next_state: nextState,
          p_next_turn: nextTurn,
          p_winner: winner ?? null,
          p_last_move: lastMove || "",
        });
        if (r.error) throw r.error;
        data = r.data;
      }

      if (!data?.ok) {
        S.soundedMove.delete(room.id);
        if (data?.room) applyIncomingRoom(data.room);
        if (data?.reason === "not_your_turn") S.notice = "Waiting for the other player's turn.";
      } else if (data.room) {
        S.localUI = { selected: null };
        applyIncomingRoom(data.room);
        S.roomChannel?.send({ type: "broadcast", event: "room:state", payload: { room: data.room } });
        S.lobbyChannel?.send({ type: "broadcast", event: "lobby:refresh", payload: { roomId: data.room.id } });
      }
    } catch (err) {
      S.soundedMove.delete(room.id);
      S.notice = friendly(err);
    } finally {
      S.busy = false;
      renderGames();
    }
  }

  async function leaveOrCloseRoom(room) {
    const sb = A()?.sb;
    if (!sb || !me() || S.busy) return;
    S.busy = true;
    try {
      let data = null;
      if (S.backend === "api") {
        data = await apiRequest(`/api/games/${Number(room.id)}/leave`, "POST", {});
      } else {
        const r = await sb.rpc("leave_game_room", { p_room_id: room.id });
        if (r.error) throw r.error;
        data = r.data;
      }

      if (data?.room) {
        applyIncomingRoom(data.room);
        S.roomChannel?.send({ type: "broadcast", event: "room:state", payload: { room: data.room } });
        S.lobbyChannel?.send({ type: "broadcast", event: "lobby:refresh", payload: { roomId: data.room.id } });
        if (data.room.status === "abandoned") {
          closeViewer();
          return;
        }
      }
    } catch (err) {
      S.notice = friendly(err);
    } finally {
      S.busy = false;
      await loadRooms();
    }
  }

  async function sendSpectatorHype(room, kind, btn) {
    const sb = A()?.sb;
    if (!sb || !me()) return;
    if (Date.now() < S.hypeCooldownUntil) {
      S.notice = "Wait a moment before sending another cheer!";
      renderGames();
      return;
    }
    S.hypeCooldownUntil = Date.now() + 2500;

    if (kind === "encourage") {
      window.fx?.encourageFlower?.(btn);
    } else {
      window.fx?.hypeFirework?.(btn);
    }

    try {
      let data = null;
      if (S.backend === "api") {
        data = await apiRequest(`/api/games/${Number(room.id)}/hype`, "POST", { kind });
      } else {
        const r = await sb.rpc("send_game_hype", { p_room_id: room.id, p_kind: kind });
        if (r.error) throw r.error;
        data = r.data;
      }

      if (data?.ok) {
        if (S.openRoom && Number(S.openRoom.id) === Number(room.id)) {
          S.openRoom.hype_count = data.hype_count;
          S.openRoom.encourage_count = data.encourage_count;
        }
        S.roomChannel?.send({
          type: "broadcast",
          event: "room:hype",
          payload: {
            roomId: room.id,
            kind,
            hype_count: data.hype_count,
            encourage_count: data.encourage_count,
          },
        });
        renderGames();
      }
    } catch (err) {
      S.notice = friendly(err);
      renderGames();
    }
  }

  // ---------- Render ----------
  function renderArena(room) {
    const meta = G()?.BY_KEY?.[room.game_key];
    const engine = G()?.ENGINES?.[room.game_key];
    if (!meta || !engine) return el("p", {}, "Unsupported game.");

    const uid = S.myPid || me()?.id;
    const mySeat = uid && room.player1_id === uid ? 1 : uid && room.player2_id === uid ? 2 : 0;
    const isSpectator = mySeat === 0;
    const canAct = room.status === "active" && mySeat === room.turn && !S.busy;

    let statusHeadline = "";
    if (room.status === "waiting") {
      statusHeadline = mySeat === 1
        ? "Waiting for a second player to join… Spectators can already watch and hype!"
        : "Open seat — join as Player 2 or watch live!";
    } else if (room.status === "finished") {
      statusHeadline = room.winner === 0
        ? "Draw! Well played by both sides."
        : `Player ${room.winner} wins! ${room.last_move || ""}`;
    } else if (room.status === "abandoned") {
      statusHeadline = "This table was closed.";
    } else {
      statusHeadline = engine.getPrompt(room.board_state, room.turn, mySeat, S.localUI);
    }

    const topActions = [
      el("button", { type: "button", class: "ag-btn secondary", onclick: closeViewer }, "← All Tables"),
    ];
    if (room.status === "waiting" && !mySeat) {
      topActions.push(el("button", { type: "button", class: "ag-btn", disabled: S.busy, onclick: () => joinRoom(room.id) }, "Join as Player 2"));
    }
    if ((room.status === "waiting" || room.status === "active") && mySeat) {
      topActions.push(el("button", {
        type: "button",
        class: "ag-btn danger",
        disabled: S.busy,
        onclick: () => leaveOrCloseRoom(room),
      }, room.status === "waiting" ? "Close Table" : "Resign Match"));
    }

    const boardNode = engine.renderBoard({
      state: room.board_state,
      turn: room.turn,
      mySeat,
      canAct,
      localUI: S.localUI,
      onLocal: (patch) => { S.localUI = { ...S.localUI, ...patch }; renderGames(); },
      onAction: (moveRes) => submitMove(room, moveRes),
    });

    const hypeControls = [];
    if (isSpectator && (room.status === "waiting" || room.status === "active")) {
      hypeControls.push(
        el("button", {
          type: "button",
          class: "hype-up-btn",
          onclick: (e) => sendSpectatorHype(room, "hype", e.currentTarget),
        }, "🙌 Hype Match"),
        el("button", {
          type: "button",
          class: "encourage-btn",
          onclick: (e) => sendSpectatorHype(room, "encourage", e.currentTarget),
        }, "🌱 Encourage")
      );
    }

    return el("div", { class: "ag-arena", style: `--ag-a:${meta.a || "#92400e"};--ag-b:${meta.b || "#451a03"}` },
      el("div", { class: "ag-arena-top" },
        el("div", { class: "ag-arena-id" },
          el("span", { class: "ag-arena-icon", "aria-hidden": "true" }, meta.icon || "🎲"),
          el("div", {},
          el("div", { class: "ag-arena-title" }, `${meta.name} · Table #${room.id}`),
          el("div", { class: "ag-arena-sub" },
            `${meta.origin} · Move ${room.move_count} · ${S.spectatorsOnline || 1} in room`))
        ),
        el("div", { class: "ag-table-actions" }, ...topActions)
      ),
      el("div", { class: "ag-players-bar" },
        el("div", { class: `ag-seat-box${room.status === "active" && room.turn === 1 ? " is-turn" : ""}` },
          el("span", { class: "ag-seat-badge p1", "aria-hidden": "true" }),
          el("div", { class: "text-sm font-semibold" }, playerLabel(room, 1))
        ),
        el("div", { class: `ag-seat-box${room.status === "active" && room.turn === 2 ? " is-turn" : ""}` },
          el("span", { class: "ag-seat-badge p2", "aria-hidden": "true" }),
          el("div", { class: "text-sm font-semibold" }, playerLabel(room, 2))
        )
      ),
      el("div", { class: "ag-hud-status", role: "status" },
        el("strong", {}, statusHeadline),
        el("div", { class: "ag-hud-scores" },
          engine.getScoreText(room.board_state),
          room.last_move ? ` · Last: ${room.last_move}` : ""
        )
      ),
      el("div", { id: "ag-board-stage", class: "ag-board-stage" }, boardNode),
      el("div", { class: "ag-spectator-bar" },
        el("div", { class: "ag-spectator-stats" },
          `Spectator Cheers: 🙌 ${room.hype_count || 0} · 🌱 ${room.encourage_count || 0}`,
          isSpectator ? " · Watching live (anonymous cheers)" : ""
        ),
        el("div", { class: "flex flex-wrap gap-2" }, ...hypeControls)
      ),
      window.ylzReact?.pad(room, A()?.sb, isSpectator),
      el("div", { class: "ag-rules-box" }, el("strong", {}, "Rules: "), meta.rules)
    );
  }

  function renderLobby() {
    const catalog = G()?.CATALOG || [];
    const uid = S.myPid || me()?.id;
    const live = S.rooms.filter(isLive);
    const sorted = [...S.rooms].sort((x, y) => {
      const rank = (r) => (r.status === "active" ? 0 : r.status === "waiting" ? 1 : 2);
      return rank(x) - rank(y);
    });

    const chips = el("div", { class: "ag-chips", role: "tablist", "aria-label": "Game categories" },
      ...(G()?.CATEGORIES || [["all", "All games"]]).map(([key, label]) =>
        el("button", {
          type: "button",
          role: "tab",
          "aria-selected": String(S.filter === key),
          class: `ag-chip${S.filter === key ? " is-on" : ""}`,
          onclick: () => { S.filter = key; renderGames(); },
        }, label)));

    const tablesSection = el("section", {},
      el("div", { class: "ag-section-label" }, `Live tables · ${live.length} open`),
      sorted.length
        ? el("div", { class: "ag-tables-list" }, ...sorted.map((room) => {
          const meta = G()?.BY_KEY?.[room.game_key];
          const seated = uid && (room.player1_id === uid || room.player2_id === uid);
          const isWait = room.status === "waiting";
          const isActive = room.status === "active";
          const pill = isWait ? ["Waiting", "wait"] : isActive ? ["Live", "live"] : ["Finished", "done"];
          const statusText = isWait ? "Needs a second player"
            : isActive ? `Player ${room.turn}'s turn · move ${room.move_count}`
            : (room.winner === 0 ? "Ended in a draw" : `Player ${room.winner} won`);

          const btns = [];
          if (isWait && !seated) {
            btns.push(el("button", { type: "button", class: "ag-btn", disabled: S.busy, onclick: () => joinRoom(room.id) }, "Join game"));
          }
          btns.push(el("button", { type: "button", class: "ag-btn secondary", onclick: () => watchRoom(room) },
            seated ? "Open table" : (isWait || isActive ? "Watch & cheer" : "View result")));

          return el("div", { class: `ag-table-card is-${pill[1]}`, style: `--ag-a:${meta?.a || "#92400e"};--ag-b:${meta?.b || "#451a03"}` },
            el("div", { class: "ag-table-icon", "aria-hidden": "true" }, meta?.icon || "🎲"),
            el("div", { class: "ag-table-meta" },
              el("div", { class: "ag-table-title" },
                `${meta?.name || room.game_key} · #${room.id}`,
                el("span", { class: `ag-pill ${pill[1]}` }, pill[0])),
              el("div", { class: "ag-table-sub" }, `${statusText} · 🙌 ${room.hype_count || 0} · 🌱 ${room.encourage_count || 0}`),
              el("div", { class: "ag-table-seats" },
                playerLabel(room, 1),
                el("span", { class: "ag-vs", "aria-hidden": "true" }, "vs"),
                playerLabel(room, 2))
            ),
            el("div", { class: "ag-table-actions" }, ...btns)
          );
        }))
        : el("p", { class: "ag-empty" },
          "No tables yet — be the first! Pick a game below and a friend can join your table.")
    );

    const visible = catalog.filter((g) => S.filter === "all" || g.cat === S.filter);
    const catalogSection = el("section", {},
      el("div", { class: "ag-section-label" }, `Start a game · up to ${MAX_PER_GAME} tables each`),
      chips,
      el("div", { class: "ag-catalog-grid" }, ...visible.map((game) => {
        const n = liveCount(game.key);
        const full = n >= MAX_PER_GAME;
        const openRoom = S.rooms.find((r) => r.game_key === game.key && r.status === "waiting" && uid && r.player1_id !== uid);
        const catLabel = (G()?.CATEGORIES || []).find((c) => c[0] === game.cat)?.[1] || "";
        return el("article", { class: `ag-game-card${full ? " is-full" : ""}`, style: `--ag-a:${game.a};--ag-b:${game.b}` },
          el("div", { class: "ag-game-banner" },
            el("span", { class: "ag-game-icon", "aria-hidden": "true" }, game.icon),
            el("span", { class: "ag-game-cat" }, catLabel.replace(/^\S+\s/, ""))
          ),
          el("div", { class: "ag-game-body" },
            el("div", { class: "ag-game-name" }, game.name),
            el("div", { class: "ag-game-origin" }, game.origin),
            el("p", { class: "ag-game-desc" }, game.summary),
            el("div", { class: "ag-pips", role: "img", "aria-label": `${n} of ${MAX_PER_GAME} tables open` },
              ...Array.from({ length: MAX_PER_GAME }, (_, i) => el("span", { class: `ag-pip${i < n ? " on" : ""}` })),
              el("span", { class: "ag-pip-text" }, full ? "Full" : `${n}/${MAX_PER_GAME} tables`))
          ),
          el("div", { class: "ag-game-actions" },
            openRoom ? el("button", { type: "button", class: "ag-btn", disabled: S.busy, onclick: () => joinRoom(openRoom.id) }, "Join waiting table") : null,
            el("button", {
              type: "button",
              class: `ag-btn${openRoom ? " secondary" : ""}`,
              disabled: full || S.busy,
              onclick: () => createRoom(game.key),
            }, full ? `${MAX_PER_GAME}/${MAX_PER_GAME} tables full` : openRoom ? "New table" : "Start table")
          )
        );
      }))
    );

    return [window.ylzReact?.queue(live, A()?.sb), tablesSection, catalogSection].filter(Boolean);
  }

  function ensureGamesLayout() {
    const root = $("community-games-section");
    if (!root) return null;
    let top = $("ag-ad-top");
    let main = $("ag-main-root");
    let bottom = $("ag-ad-bottom");
    if (!top || !main || !bottom) {
      top = el("div", { id: "ag-ad-top", class: "ag-ad-host" });
      main = el("div", { id: "ag-main-root" });
      bottom = el("div", { id: "ag-ad-bottom", class: "ag-ad-host" });
      root.replaceChildren(top, main, bottom);
      S.adMounted = { top: "", bottom: "" };
      S.lastSig = "";
    }
    return { main };
  }

  // piece sounds + phone vibration switches (the header 🔊 button still mutes everything)
  function feelSwitches() {
    const gs = window.gameSound;
    if (!gs) return [];
    const p = gs.prefs(), out = [];
    const sw = (on, labelOn, labelOff, aria, flip) => {
      const b = el("button", { type: "button", class: `ag-stat ag-toggle${on ? " is-on" : ""}`, "aria-pressed": String(on), "aria-label": aria, onclick: () => { flip(!on); if (!on) gs.preview(); S.lastSig = ""; renderGames(); } }, on ? labelOn : labelOff);
      return b;
    };
    out.push(sw(p.sfx, "🔊 Piece sounds: on", "🔇 Piece sounds: off", "Piece sounds for every move", (v) => gs.setSfx(v)));
    if (gs.supportsHaptics()) out.push(sw(p.haptics, "📳 Haptic taps: on", "📴 Haptic taps: off", "Light phone vibration when a piece is placed", (v) => gs.setHaptics(v)));
    return out;
  }

  function renderGames() {
    const layout = ensureGamesLayout();
    if (!layout) return;
    const { main } = layout;

    // Skip rebuilding the DOM when nothing visible changed (polling every few seconds).
    const sig = JSON.stringify([me()?.id || null, S.rooms, S.openRoom, S.localUI, S.busy, S.notice, S.filter, S.spectatorsOnline, window.gameSound?.prefs?.()]);
    if (sig === S.lastSig && main.children.length) { renderAdSpot(); return; }
    S.lastSig = sig;

    if (!me()) {
      main.replaceChildren(
        el("div", { class: "ag-hero" },
          el("div", { class: "ag-hero-text" },
            el("h3", { class: "ag-title" }, "Board Games Lounge"),
            el("p", { class: "ag-hero-sub" }, "Please log in to play chess, checkers and African board games, or to watch live matches."))
        )
      );
      renderAdSpot();
      return;
    }

    const live = S.rooms.filter(isLive);
    const waiting = live.filter((r) => r.status === "waiting").length;
    const header = el("div", { class: "ag-hero" },
      el("div", { class: "ag-hero-text" },
        el("h3", { class: "ag-title" }, "Board Games Lounge"),
        el("p", { class: "ag-hero-sub" },
          "Chess, checkers and 11 classic African games — play live, or watch any table and send anonymous cheers.")
      ),
      el("div", { class: "ag-hero-stats" },
        el("span", { class: "ag-stat" }, `🟢 ${live.length - waiting} live`),
        el("span", { class: "ag-stat" }, `⏳ ${waiting} waiting`),
        el("span", { class: "ag-stat" }, `🎟️ Max ${MAX_PER_GAME} tables per game`),
        ...feelSwitches()
      ),
      S.notice ? el("p", { class: "ag-notice", role: "alert" }, S.notice) : null
    );

    const body = S.openRoom ? [renderArena(S.openRoom)] : renderLobby();
    main.replaceChildren(el("div", { class: "ag-shell" }, header, ...body));
    renderAdSpot();
  }

  function init() {
    const feedBtn = $("comm-tab-feed-btn");
    const gamesBtn = $("comm-tab-games-btn");
    if (feedBtn) feedBtn.addEventListener("click", () => setCommunityView("feed"));
    if (gamesBtn) gamesBtn.addEventListener("click", () => setCommunityView("games"));

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && S.view === "games" && me()) loadRooms();
    });
    if (A()?.sb) {
      A().sb.auth.onAuthStateChange((ev) => {
        if (ev === "SIGNED_OUT") {
          S.rooms = [];
          S.openRoomId = null;
          S.openRoom = null;
          S.streamTicket = "";
          S.adsLoadedForUser = "";
          S.adMounted = { top: "", bottom: "" };
          closeSse();
          leaveRoomChannel();
          if (S.lobbyChannel) { A().sb.removeChannel(S.lobbyChannel); S.lobbyChannel = null; }
          renderAccountAdCard();
          renderGames();
        } else if (ev === "SIGNED_IN") {
          loadAdsState(true);
          if (S.view === "games") loadRooms();
        }
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  window.africanGamesUI = {
    openGames: () => setCommunityView("games"),
    openFeed: () => setCommunityView("feed"),
    refresh: () => {
      loadAdsState();
      if (S.view === "games") loadRooms();
    },
    refreshAds: () => {
      S.adMounted = { top: "", bottom: "" };
      loadAdsState(true);
    },
  };
})();
