// ============================================================
// Youth Ladder Zambia: games-ui.js
// Real-time African Board Games section inside the Community tab.
// Supports all 11 African board games, strict max 5 active instances,
// live watching (spectating), and anonymous real-time spectator hype.
// Uses Supabase `game_rooms` when installed, or automatically runs via
// the built-in Express real-time SSE games server (/api/games/*).
// ============================================================
(() => {
  "use strict";

  const MAX_INSTANCES = 5;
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
    pollTimer: null,
    notice: "",
    lastKnownMoveByRoom: new Map(),
    adsEnabled: true,
    adsLoadedForUser: "",
    adsense: { enabled: true, clientId: "", slotId: "" },
    adMountedKey: "",
    adsScriptClient: "",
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
    const isMe = me() && ((seat === 1 && room.player1_id === me().id) || (seat === 2 && room.player2_id === me().id));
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

  // ---------- Single Game-Page Ad Spot & Per-Account Opt-Out ----------
  const adLocalKey = (uid) => `ylz-games-ads-${uid}`;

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
    if (document.querySelector(`script[data-adsense-client="${clientId}"]`)) {
      S.adsScriptClient = clientId;
      return;
    }
    const sc = document.createElement("script");
    sc.async = true;
    sc.crossOrigin = "anonymous";
    sc.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
    sc.dataset.adsenseClient = clientId;
    document.head.append(sc);
    S.adsScriptClient = clientId;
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
        "Control whether the single Google AdSense banner appears for your account inside the African Board Games lounge."),
      el("div", { class: "sc-toggle-row", style: "border-bottom:0;padding-bottom:0" },
        el("span", { class: "text-sm font-semibold text-gray-700" },
          S.adsEnabled ? "Ad spot is ON for your account" : "Ads are turned OFF for your account"),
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

  function renderAdSpot() {
    const host = $("ag-ad-root");
    if (!host) return;
    const u = me();
    if (!u || S.view !== "games") {
      S.adMountedKey = "";
      host.replaceChildren();
      return;
    }

    const cfg = effectiveAdsense();
    if (!cfg.enabled) {
      S.adMountedKey = "";
      host.replaceChildren();
      return;
    }

    if (!S.adsEnabled) {
      if (S.adMountedKey === "off") return;
      S.adMountedKey = "off";
      host.replaceChildren(
        el("div", { class: "ag-ad-offbar" },
          el("span", {}, "Ads are turned off for your account."),
          el("button", {
            type: "button",
            class: "ag-ad-optout",
            onclick: () => setAdsEnabled(true),
          }, "Turn ads back on")
        )
      );
      return;
    }

    const liveReady = Boolean(cfg.clientId && cfg.slotId);
    const nextKey = liveReady ? `live:${cfg.clientId}:${cfg.slotId}` : `ready:${u.role || "user"}`;
    if (S.adMountedKey === nextKey && host.children.length) return;
    S.adMountedKey = nextKey;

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
      const hint = u.role === "developer"
        ? "Single Google AdSense spot ready — add your Publisher ID (ca-pub-...) & Slot ID in Developer Control Panel or config.js."
        : "Single sponsored ad spot reserved (Google AdSense not configured yet).";
      frameBody = el("div", { class: "ag-ad-frame" },
        el("p", { class: "text-xs text-gray-500 max-w-md" }, hint)
      );
    }

    host.replaceChildren(
      el("aside", { class: "ag-ad-card", "aria-label": "Sponsored advertisement" },
        el("div", { class: "ag-ad-head" },
          el("span", { class: "ag-ad-label" }, "Sponsored · Single Games Ad Spot"),
          el("button", {
            type: "button",
            class: "ag-ad-optout",
            onclick: () => setAdsEnabled(false),
          }, "Turn off ads for my account")
        ),
        frameBody
      )
    );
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
        .limit(18);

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
    const prevStatus = S.openRoom?.id === room.id ? S.openRoom.status : null;
    S.openRoom = room;
    S.lastKnownMoveByRoom.set(room.id, room.move_count);
    if (prevMove != null && room.move_count > prevMove) {
      S.localUI = { selected: null };
      window.fx?.click?.();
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
        presence: { key: `viewer-${me().id}-${Math.random().toString(36).slice(2, 7)}` },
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

  // ---------- Actions ----------
  async function createRoom(gameKey) {
    const sb = A()?.sb;
    const engine = G()?.ENGINES?.[gameKey];
    if (!sb || !me() || !engine || S.busy) return;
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
          ? `Maximum ${MAX_INSTANCES} games are already active. Watch or join an open table!`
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
        if (data?.room) applyIncomingRoom(data.room);
        if (data?.reason === "not_your_turn") S.notice = "Waiting for the other player's turn.";
      } else if (data.room) {
        S.localUI = { selected: null };
        applyIncomingRoom(data.room);
        S.roomChannel?.send({ type: "broadcast", event: "room:state", payload: { room: data.room } });
        S.lobbyChannel?.send({ type: "broadcast", event: "lobby:refresh", payload: { roomId: data.room.id } });
      }
    } catch (err) {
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

    const uid = me()?.id;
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

    return el("div", { class: "ag-arena" },
      el("div", { class: "ag-arena-top" },
        el("div", {},
          el("div", { class: "ag-arena-title" }, `${meta.name} · Table #${room.id}`),
          el("div", { class: "ag-arena-sub" },
            `${meta.origin} · Move ${room.move_count} · ${S.spectatorsOnline || 1} in room`)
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
      el("div", { class: "ag-rules-box" }, el("strong", {}, "Rules: "), meta.rules)
    );
  }

  function renderLobby() {
    const catalog = G()?.CATALOG || [];
    const atLimit = S.activeCount >= MAX_INSTANCES;
    const uid = me()?.id;

    const tablesSection = el("div", {},
      el("div", { class: "ag-section-label" }, `Live Tables (${S.activeCount} / ${MAX_INSTANCES} max)`),
      S.rooms.length
        ? el("div", { class: "ag-tables-list" }, ...S.rooms.map((room) => {
          const meta = G()?.BY_KEY?.[room.game_key];
          const seated = uid && (room.player1_id === uid || room.player2_id === uid);
          const isWait = room.status === "waiting";
          const isActive = room.status === "active";
          const statusText = isWait ? "Waiting for Player 2" : isActive ? `Live · Player ${room.turn}'s turn` : (room.winner === 0 ? "Finished · Draw" : `Finished · Player ${room.winner} won`);

          const btns = [];
          if (isWait && !seated) {
            btns.push(el("button", { type: "button", class: "ag-btn", disabled: S.busy, onclick: () => joinRoom(room.id) }, "Join Game"));
          }
          btns.push(el("button", { type: "button", class: "ag-btn secondary", onclick: () => watchRoom(room) },
            seated ? "Open Table" : (isWait || isActive ? "Watch & Hype Live" : "View Result")));

          return el("div", { class: "ag-table-card" },
            el("div", { class: "ag-table-meta" },
              el("div", { class: "ag-table-title" }, `${meta?.name || room.game_key} · Table #${room.id}`),
              el("div", { class: "ag-table-sub" }, `${statusText} · 🙌 ${room.hype_count || 0} · 🌱 ${room.encourage_count || 0}`),
              el("div", { class: "ag-table-seats" },
                playerLabel(room, 1),
                el("span", { "aria-hidden": "true" }, "vs"),
                playerLabel(room, 2)
              )
            ),
            el("div", { class: "ag-table-actions" }, ...btns)
          );
        }))
        : el("p", { class: "text-sm text-gray-500 bg-white rounded-xl p-4 border" },
          "No tables are open right now. Pick any of the 11 African board games below to start a match!")
    );

    const catalogSection = el("div", {},
      el("div", { class: "ag-section-label" }, `Choose from 11 African Board Games${atLimit ? " (5/5 tables currently full)" : ""}`),
      el("div", { class: "ag-catalog-grid" }, ...catalog.map((game) =>
        el("div", { class: "ag-game-card" },
          el("div", {},
            el("div", { class: "ag-game-name" }, game.name),
            el("div", { class: "ag-game-origin" }, game.origin),
            el("p", { class: "ag-game-desc" }, game.summary)
          ),
          el("button", {
            type: "button",
            class: "ag-btn",
            disabled: atLimit || S.busy,
            onclick: () => createRoom(game.key),
          }, atLimit ? "5 / 5 Tables Full" : "Start Table")
        )
      ))
    );

    return [tablesSection, catalogSection];
  }

  function ensureGamesLayout() {
    const root = $("community-games-section");
    if (!root) return null;
    let main = $("ag-main-root");
    let ad = $("ag-ad-root");
    if (!main || !ad) {
      main = el("div", { id: "ag-main-root" });
      ad = el("div", { id: "ag-ad-root" });
      root.replaceChildren(main, ad);
    }
    return { main, ad };
  }

  function renderGames() {
    const layout = ensureGamesLayout();
    if (!layout) return;
    const { main } = layout;
    if (!me()) {
      main.replaceChildren(
        el("div", { class: "ag-header-card" },
          el("h3", { class: "ag-title" }, "African Board Games Lounge"),
          el("p", { class: "text-sm text-gray-600 mt-2" }, "Please log in to play or watch live matches among the 11 African board games."))
      );
      renderAdSpot();
      return;
    }

    const header = el("div", { class: "ag-header-card" },
      el("div", { class: "ag-header-top" },
        el("h3", { class: "ag-title" }, "11 African Board Games"),
        el("span", { class: `ag-capacity${S.activeCount >= MAX_INSTANCES ? " is-full" : ""}` },
          `Active Instances: ${S.activeCount} / ${MAX_INSTANCES} max`)
      ),
      el("p", { class: "text-sm text-gray-600 mt-1" },
        "Play real-time matches across 11 classic African games, or watch any live table and send anonymous hype!"),
      S.notice ? el("p", { class: "text-sm text-red-700 font-semibold mt-2", role: "alert" }, S.notice) : null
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
          S.adMountedKey = "";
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
      S.adMountedKey = "";
      loadAdsState(true);
    },
  };
})();
