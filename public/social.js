// ============================================================
// Youth Ladder Zambia: social.js
// Emoji profiles (3 emojis per person), comments on posts, the comment
// moderation queue, and the head-developer / lead-developer controls.
// Needs window.APP from app-logic.js and the tables from
// supabase-community.sql. If those are missing it stays quietly hidden.
// ============================================================
(() => {
  "use strict";

  // key, glyph, name. Friendly, nothing suggestive or violent. Must match emoji_palette in the database.
  const EMOJI = [
    ["lion", "🦁", "lion"], ["tiger", "🐯", "tiger"], ["panda", "🐼", "panda"], ["fox", "🦊", "fox"], ["frog", "🐸", "frog"], ["octopus", "🐙", "octopus"],
    ["butterfly", "🦋", "butterfly"], ["turtle", "🐢", "turtle"], ["owl", "🦉", "owl"], ["dolphin", "🐬", "dolphin"], ["penguin", "🐧", "penguin"], ["giraffe", "🦒", "giraffe"],
    ["elephant", "🐘", "elephant"], ["zebra", "🦓", "zebra"], ["sunflower", "🌻", "sunflower"], ["rainbow", "🌈", "rainbow"], ["moon", "🌙", "moon"], ["star", "⭐", "star"],
    ["blossom", "🌸", "blossom"], ["clover", "🍀", "clover"], ["wave", "🌊", "wave"], ["cactus", "🌵", "cactus"], ["mushroom", "🍄", "mushroom"], ["sun", "☀️", "sun"],
    ["apple", "🍎", "apple"], ["watermelon", "🍉", "watermelon"], ["pizza", "🍕", "pizza"], ["doughnut", "🍩", "doughnut"], ["mango", "🥭", "mango"], ["pineapple", "🍍", "pineapple"],
    ["cookie", "🍪", "cookie"], ["honey", "🍯", "honey"], ["guitar", "🎸", "guitar"], ["headphones", "🎧", "headphones"], ["palette", "🎨", "paint palette"], ["books", "📚", "books"],
    ["football", "⚽", "football"], ["basketball", "🏀", "basketball"], ["bicycle", "🚲", "bicycle"], ["rocket", "🚀", "rocket"], ["dice", "🎲", "dice"], ["puzzle", "🧩", "puzzle"],
    ["telescope", "🔭", "telescope"], ["balloon", "🎈", "balloon"], ["kite", "🪁", "kite"], ["piano", "🎹", "piano keys"], ["drum", "🥁", "drum"], ["compass", "🧭", "compass"],
  ];
  const GLYPH = {}, NAME = {};
  for (const [k, g, n] of EMOJI) { GLYPH[k] = g; NAME[k] = n; }

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else if (k === "value" || k === "checked" || k === "disabled") e[k] = v;
      else e.setAttribute(k, v === true ? "" : String(v));
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return e;
  }
  const frag = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const A = () => window.APP;
  const me = () => A()?.state?.profile || null;
  const friendly = (e) => (A()?.friendly ? A().friendly(e) : e?.message || "Something went wrong");

  // ---------- beta engagement config (all OFF until developer activates) ----------
  const BETA_ITEMS = [
    ["beta_reactions_enabled", "reactions", "Supportive Reactions", "One-tap ❤️ Care, 💪 Keep going, and 🙏 Relatable buttons on posts."],
    ["beta_prompt_enabled", "prompt", "Pinned Daily Prompt", "Conversation starter card at the top of the Community feed."],
    ["beta_topics_enabled", "topics", "Topic Tags & Filters", "Let members tag posts and filter by topic chips."],
    ["beta_dock_share_enabled", "dockShare", "Dock Milestone Share", "Optional anonymous 'Share win' button inside Private Dock."],
    ["beta_polls_enabled", "polls", "Community Poll & Active Sort", "Weekly anonymous poll card plus Most Active post sorting."],
  ];
  const TOPICS = ["Wins & Milestones", "School & Hustle", "Mental Health", "Money Tips", "Advice"];
  const REACTIONS = [["care", "❤️", "Care"], ["strength", "💪", "Keep going"], ["relate", "🙏", "Relatable"]];
  const DAILY_PROMPTS = [
    "What is one small win you are proud of from the last few days?",
    "What is helping you stay calm or focused this week?",
    "What is one goal you are quietly working toward right now?",
    "What advice would you share with another young person having a tough day?",
    "What skill, lesson, or habit has helped you grow recently?",
    "What is one thing you are grateful for today, big or small?",
    "How are you taking care of your mind and energy going into the new week?",
  ];
  const DEFAULT_POLL = {
    id: "weekly-energy-v1",
    question: "How is your energy feeling this week?",
    options: ["Strong & focused", "Taking it step by step", "A bit tired, hanging in", "Need encouragement today"],
  };

  // ---------- state ----------
  const S = {
    ready: false, emoji: false, comments: false, review: true, my: null, blocked: new Set(), open: new Set(), loadedAt: 0, loading: null, ctlSig: "",
    beta: { reactions: false, prompt: false, topics: false, dockShare: false, polls: false },
    promptText: "", pollConfig: null,
    composerTopic: "", filterTopic: "", sortBy: "latest",
    reactData: {}, pollVotes: {},
    hypedPostsToday: new Map(), hypeDayKey: "", hypeUserChecked: "", hypeClaiming: false, hypeLastClaimAt: 0,
  };

  // ---------- emoji chips: printed on a scrap of ripped, crumpled paper (styled in social.css) ----------
  const parts = (c) => { const p = String(c || "").split("."); return p.length === 3 && p.every((k) => GLYPH[k]) ? p : null; };
  const hash = (s) => { let n = 0; for (let i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) >>> 0; return n; };
  const label = (p) => p.map((k) => NAME[k]).join(", ");
  function chipRaw(combo, size = "md") {
    const p = parts(combo); if (!p) return "";
    return `<span class="ep ${esc(size)} v${hash(combo) % 4}" role="img" aria-label="${esc(label(p))}"><span class="ep-paper"></span>${p.map((k, i) => `<span class="ep-g g${i}" aria-hidden="true">${GLYPH[k]}</span>`).join("")}</span>`;
  }
  const oneRaw = (key) => `<span class="ep one v${hash(key) % 4}" role="img" aria-label="${esc(NAME[key])}"><span class="ep-paper"></span><span class="ep-g g1" aria-hidden="true">${GLYPH[key]}</span></span>`;
  // what other people see: nothing if the feature is off or the combination was switched off
  const chip = (combo, size) => (S.emoji && !S.blocked.has(combo) ? chipRaw(combo, size) : "");

  // ---------- loading the switches and my own profile ----------
  async function loadAll(force) {
    if (S.loading) return S.loading;
    if (!force && Date.now() - S.loadedAt < 20000) return;
    S.loading = (async () => {
      try {
        const sb = A()?.sb; if (!sb) return;
        const st = await sb.from("site_settings").select("key,value");
        if (st.error || !st.data || !st.data.length) {
          S.ready = false; S.emoji = false; S.comments = false;
          S.beta = { reactions: false, prompt: false, topics: false, dockShare: false, polls: false };
          S.promptText = ""; S.pollConfig = null;
        } else {
          const m = Object.fromEntries(st.data.map((x) => [x.key, x.value]));
          S.ready = true; S.emoji = m.emoji_profiles_enabled !== false; S.comments = m.comments_enabled !== false; S.review = m.comments_need_review !== false;
          S.beta = {
            reactions: m.beta_reactions_enabled === true,
            prompt: m.beta_prompt_enabled === true,
            topics: m.beta_topics_enabled === true,
            dockShare: m.beta_dock_share_enabled === true,
            polls: m.beta_polls_enabled === true,
          };
          S.promptText = typeof m.beta_prompt_text === "string" ? m.beta_prompt_text.trim() : "";
          S.pollConfig = m.beta_poll_config && typeof m.beta_poll_config === "object" && m.beta_poll_config.question && Array.isArray(m.beta_poll_config.options)
            ? m.beta_poll_config : null;
          const sc = await sb.from("site_config").select("key,value");
          if (!sc.error && Array.isArray(sc.data)) {
            const cm = Object.fromEntries(sc.data.map((x) => [x.key, x.value]));
            if (typeof cm.beta_prompt_text === "string") S.promptText = cm.beta_prompt_text.trim();
            if (cm.beta_poll_config && typeof cm.beta_poll_config === "object" && cm.beta_poll_config.question && Array.isArray(cm.beta_poll_config.options)) {
              S.pollConfig = cm.beta_poll_config;
            }
          }
        }
        const b = await sb.from("blocked_combos").select("combo");
        S.blocked = new Set((b.data || []).map((x) => x.combo));
        S.my = null;
        if (me()) { const r = await sb.from("profiles").select("emoji_combo").eq("id", me().id).maybeSingle(); S.my = r.data?.emoji_combo || null; }
        S.loadedAt = Date.now();
        try { document.dispatchEvent(new CustomEvent("social:updated", { detail: { beta: { ...S.beta } } })); } catch { /* ignore */ }
      } catch (e) { console.error("social: could not load", e); } finally { S.loading = null; }
    })();
    return S.loading;
  }
  async function reloadEverything() { await loadAll(true); A()?.refresh(); renderProfile(); }

  // ---------- the emoji picker (three slots + 48 emojis) ----------
  function makePicker(onChange) {
    const slots = [null, null, null];
    const slotRow = h("div", { class: "sc-slots" }), grid = h("div", { class: "sc-grid" });
    const paint = () => {
      slotRow.replaceChildren(...slots.map((k, i) => h("button", { type: "button", class: "sc-slot" + (k ? " full" : ""), "aria-label": k ? `Slot ${i + 1}: ${NAME[k]}. Tap to clear.` : `Empty slot ${i + 1}`, onclick: () => { slots[i] = null; paint(); onChange(); } }, k ? frag(oneRaw(k)) : "?")));
      grid.replaceChildren(...EMOJI.map(([k, , n]) => h("button", { type: "button", class: "sc-pick", "aria-label": n, onclick: () => { const i = slots.indexOf(null); if (i < 0) return; slots[i] = k; paint(); onChange(); } }, frag(oneRaw(k)))));
    };
    paint();
    return {
      node: h("div", {}, slotRow, grid), slots,
      combo: () => (slots.every(Boolean) ? slots.join(".") : null),
      set: (c) => { const p = parts(c); if (p) { p.forEach((k, i) => (slots[i] = k)); paint(); onChange(); } },
      clear: () => { slots.fill(null); paint(); onChange(); },
    };
  }

  // ---------- my profile page ----------
  const card = (...kids) => h("div", { class: "sc-card" }, kids);
  function renderProfile() {
    const root = $("profile-root"); if (!root) return;
    const user = me();
    loadAll().then(() => {
      if (!user) return root.replaceChildren(card(h("h3", {}, "My emoji profile"), h("p", {}, "Log in to make your own emoji profile.")));
      if (!S.ready) return root.replaceChildren(card(h("h3", {}, "My emoji profile"), h("p", { class: "sc-note" }, "Emoji profiles are not set up yet.")));
      if (!S.emoji) return root.replaceChildren(card(h("h3", {}, "My emoji profile"), h("p", {}, "Emoji profiles are switched off for now. They will be back soon! 🌈")));
      const mine = S.my && !S.blocked.has(S.my) ? S.my : null;
      const kids = [h("h3", {}, "My emoji profile"), h("div", { class: "sc-big" }, mine ? frag(chipRaw(mine, "lg")) : h("p", {}, "You don't have one yet.")),
        h("p", { class: "sc-note" }, "Three emojis that are yours. They show next to your posts and comments instead of your name, so you stay private.")];
      const msg = h("p", { class: "sc-msg", role: "status" });
      let picker = null, checking = 0;
      const saveBtn = h("button", { type: "button", class: "sc-btn", disabled: true }, "Save my profile");
      const check = async () => {
        const c = picker.combo(); saveBtn.disabled = true;
        if (!c) { msg.textContent = "Pick three emojis. Tap a slot to remove one."; return; }
        if (S.blocked.has(c)) { msg.textContent = "That combination is not available. Try another."; return; }
        const run = ++checking; msg.textContent = "Checking…";
        const r = await A().sb.rpc("emoji_combo_status", { p_combo: c });
        if (run !== checking) return;
        const t = r.error ? friendly(r.error) : { free: "✅ That one is free!", taken: "That combination is already taken. Try another!", blocked: "That combination is not available. Try another.", invalid: "Please choose three emojis from the list." }[r.data] || "";
        msg.textContent = t; saveBtn.disabled = !(r.data === "free");
        if (c === S.my) { msg.textContent = "That is your current profile."; saveBtn.disabled = true; }
      };
      picker = makePicker(check);
      saveBtn.addEventListener("click", async () => {
        const c = picker.combo(); if (!c) return; saveBtn.disabled = true; msg.textContent = "Saving…";
        const [k1, k2, k3] = c.split(".");
        const r = await A().sb.rpc("set_my_emoji", { p_k1: k1, p_k2: k2, p_k3: k3 });
        if (r.error) { msg.textContent = friendly(r.error); saveBtn.disabled = false; return; }
        window.fx?.celebrate?.({ title: "Your new look! ✨", text: "Your emoji profile is saved.", power: 2 });
        await reloadEverything();
      });
      const surprise = h("button", { type: "button", class: "sc-btn alt", onclick: async () => {
        msg.textContent = "Finding a free one…";
        for (let i = 0; i < 10; i++) {
          const c = [0, 0, 0].map(() => EMOJI[Math.floor(Math.random() * EMOJI.length)][0]).join(".");
          if (S.blocked.has(c)) continue;
          const r = await A().sb.rpc("emoji_combo_status", { p_combo: c });
          if (r.data === "free") { picker.set(c); return; }
        }
        msg.textContent = "Could not find one just now. Try picking your own!";
      } }, "🎲 Surprise me");
      kids.push(h("h4", {}, mine ? "Change my emojis" : "Choose my emojis"), picker.node, msg, h("div", { class: "sc-row" }, surprise, saveBtn));
      if (mine) kids.push(h("button", { type: "button", class: "sc-link", onclick: async () => { if (!confirm("Remove your emoji profile?")) return; const r = await A().sb.rpc("clear_my_emoji"); if (r.error) alert(friendly(r.error)); else await reloadEverything(); } }, "Remove my emoji profile"));
      root.replaceChildren(card(kids));
      check();
    });
  }
  window.openProfile = () => { window.switchTab?.("profile"); renderProfile(); };

  // ---------- comments ----------
  const counts = {};
  const countLabel = (id) => `💬 Comments${counts[id] ? " (" + counts[id] + ")" : ""}`;
  async function loadCounts() {
    const ids = [...document.querySelectorAll("#published-posts [data-post]")].map((c) => Number(c.dataset.post)); if (!ids.length) return;
    if (S.comments) {
      const r = await A().sb.from("comments").select("post_id").in("post_id", ids).eq("status", "published").limit(3000);
      if (!r.error) {
        for (const id of ids) counts[id] = 0;
        for (const x of r.data || []) counts[x.post_id] = (counts[x.post_id] || 0) + 1;
        document.querySelectorAll("#published-posts [data-post] .sc-toggle").forEach((b) => { b.textContent = countLabel(Number(b.closest("[data-post]").dataset.post)); });
      }
    }
    if (S.beta.polls && S.sortBy === "active") applyFeedFilters();
  }

  // ---------- Hype Up & Encourage (either/or, max 1 per post per day, anonymous, zero public counts) ----------
  const localDayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const hypeStoreKey = (uid, day) => `ylz-hype-posts-${uid}-${day}`;
  const readLocalHyped = (uid, day) => {
    const map = new Map();
    try {
      const raw = JSON.parse(localStorage.getItem(hypeStoreKey(uid, day)) || "{}");
      if (Array.isArray(raw)) {
        for (const id of raw) if (Number.isFinite(Number(id))) map.set(Number(id), "hype");
      } else if (raw && typeof raw === "object") {
        for (const [k, v] of Object.entries(raw)) {
          if (Number.isFinite(Number(k))) map.set(Number(k), v === "encourage" ? "encourage" : "hype");
        }
      }
    } catch { /* ignore */ }
    return map;
  };
  const writeLocalHyped = (uid, day, map) => {
    try { localStorage.setItem(hypeStoreKey(uid, day), JSON.stringify(Object.fromEntries(map))); } catch { /* ignore */ }
  };
  function hypeToast(msg) {
    let t = $("hype-toast");
    if (!t) {
      t = h("div", { id: "hype-toast", role: "status", class: "fixed bottom-24 left-1/2 -translate-x-1/2 z-[1260] max-w-sm bg-gray-900 text-white text-sm rounded-xl px-4 py-2.5 shadow-lg" });
      document.body.append(t);
    }
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.add("hidden"), 4200);
  }
  function paintSupportPair(hypeBtn, encBtn, chosen) {
    const used = !!chosen;
    if (hypeBtn) {
      hypeBtn.classList.toggle("used", used);
      hypeBtn.classList.toggle("chosen", chosen === "hype");
      hypeBtn.setAttribute("aria-disabled", String(used));
      hypeBtn.textContent = chosen === "hype" ? "✨ Hyped today" : "🙌 Hype Up";
      hypeBtn.title = used
        ? "You already sent today's hype or encouragement on this post — come back tomorrow!"
        : "Send anonymous hype (choose Hype or Encourage, max 1 per post per day)";
    }
    if (encBtn) {
      encBtn.classList.toggle("used", used);
      encBtn.classList.toggle("chosen", chosen === "encourage");
      encBtn.setAttribute("aria-disabled", String(used));
      encBtn.textContent = chosen === "encourage" ? "🌸 Encouraged today" : "🌱 Encourage";
      encBtn.title = used
        ? "You already sent today's hype or encouragement on this post — come back tomorrow!"
        : "Send quiet anonymous encouragement (choose Hype or Encourage, max 1 per post per day)";
    }
  }
  function syncHypeButtons() {
    document.querySelectorAll("#published-posts [data-post]").forEach((cardEl) => {
      const postId = Number(cardEl.dataset.post);
      const chosen = S.hypedPostsToday.get(postId) || null;
      cardEl.querySelectorAll(".hype-up-row, .sc-cmeta").forEach((box) => {
        paintSupportPair(box.querySelector(".hype-up-btn"), box.querySelector(".encourage-btn"), chosen);
      });
    });
  }
  async function loadHypeState() {
    const user = me(), sb = A()?.sb;
    if (!user) {
      S.hypedPostsToday = new Map(); S.hypeUserChecked = ""; S.hypeDayKey = "";
      return;
    }
    const day = localDayKey();
    const locMap = readLocalHyped(user.id, day);
    if (S.hypeUserChecked === user.id && S.hypeDayKey === day) {
      for (const [pid, kind] of locMap) if (!S.hypedPostsToday.has(pid)) S.hypedPostsToday.set(pid, kind);
      syncHypeButtons();
      return;
    }
    S.hypeUserChecked = user.id; S.hypeDayKey = day;
    S.hypedPostsToday = locMap;
    if (sb) {
      const r = await sb.rpc("hyped_posts_today", { p_day: day });
      if (!r.error && Array.isArray(r.data)) {
        const next = new Map();
        for (const x of r.data) {
          const pid = Number(x.post_id);
          if (Number.isFinite(pid)) next.set(pid, x.kind === "encourage" ? "encourage" : "hype");
        }
        S.hypedPostsToday = next;
        writeLocalHyped(user.id, day, S.hypedPostsToday);
      }
    }
    syncHypeButtons();
  }
  async function sendHype(target, btnEl) {
    const { postId = null, commentId = null, kind = "hype" } =
      typeof target === "object" && target !== null ? target : { postId: target };
    const pid = Number(postId);
    const supportKind = kind === "encourage" ? "encourage" : "hype";
    const user = me(), sb = A()?.sb;
    if (!user) return hypeToast("Please log in to send support.");
    const day = localDayKey();
    const locMap = readLocalHyped(user.id, day);
    if (S.hypedPostsToday.has(pid) || locMap.has(pid)) {
      if (!S.hypedPostsToday.has(pid)) S.hypedPostsToday.set(pid, locMap.get(pid));
      syncHypeButtons();
      return hypeToast("You can only choose either Hype Up or Encourage once per post per day!");
    }
    btnEl.disabled = true;
    const r = sb
      ? (commentId
          ? await sb.rpc("send_comment_hype", { p_comment_id: commentId, p_day: day, p_kind: supportKind })
          : await sb.rpc("send_post_hype", { p_post_id: pid, p_day: day, p_kind: supportKind }))
      : { error: { code: "NO_SB" } };
    btnEl.disabled = false;

    const triggerEffect = () => {
      if (supportKind === "encourage") {
        window.fx?.encourageFlower?.(btnEl);
        hypeToast("Encouragement sent anonymously! 🌸 (1 per post per day)");
      } else {
        window.fx?.hypeFirework?.(btnEl);
        hypeToast("Hype sent anonymously! 🙌 (1 per post per day)");
      }
    };

    const missingFn = r.error && (/42883|PGRST202|could not find|does not exist/i.test(`${r.error.code || ""} ${r.error.message || ""}`) || r.error.code === "NO_SB");
    if (missingFn) {
      S.hypedPostsToday.set(pid, supportKind); writeLocalHyped(user.id, day, S.hypedPostsToday); syncHypeButtons();
      triggerEffect();
      return;
    }
    if (r.error) return hypeToast(friendly(r.error));
    if (r.data?.ok === false && r.data?.reason === "already_hyped_today") {
      if (!S.hypedPostsToday.has(pid)) S.hypedPostsToday.set(pid, locMap.get(pid) || supportKind);
      writeLocalHyped(user.id, day, S.hypedPostsToday); syncHypeButtons();
      return hypeToast("You can only choose either Hype Up or Encourage once per post per day!");
    }
    S.hypedPostsToday.set(pid, supportKind); writeLocalHyped(user.id, day, S.hypedPostsToday); syncHypeButtons();
    triggerEffect();
  }
  async function claimMissedHypes(force = false) {
    const user = me(), sb = A()?.sb;
    if (!user || !sb || S.hypeClaiming) return;
    if (!force && Date.now() - S.hypeLastClaimAt < 4000) return;
    S.hypeClaiming = true;
    S.hypeLastClaimAt = Date.now();
    let rows = [];
    try {
      const r = await sb.rpc("claim_missed_hypes");
      if (!r.error && Array.isArray(r.data)) rows = r.data;
    } finally {
      S.hypeClaiming = false;
    }
    if (!rows.length) return;
    const findEl = (list) => {
      for (const row of list) {
        if (row.comment_id) {
          const cel = document.querySelector(`#published-posts [data-comment="${Number(row.comment_id)}"]`);
          if (cel) return cel;
        }
        const pel = document.querySelector(`#published-posts [data-post="${Number(row.post_id)}"]`);
        if (pel) return pel;
      }
      return null;
    };
    const trigger = () => {
      const hypes = rows.filter((x) => x.kind !== "encourage");
      const encs = rows.filter((x) => x.kind === "encourage");
      for (const [list, kind] of [[hypes, "hype"], [encs, "encourage"]]) {
        if (list.length) window.ylNotify?.cheer?.({ kind, n: list.length, comment: list.every((x) => !!x.comment_id) });
      }
      if (hypes.length) {
        const hasComment = hypes.some((x) => !!x.comment_id);
        window.fx?.hypeReceived?.({
          targetEl: findEl(hypes),
          message: hypes.length > 1
            ? "Your posts & comments received anonymous hype while you were away!"
            : (hasComment ? "Someone hyped up your comment!" : "Someone hyped up your post!"),
        });
      }
      if (encs.length) {
        const hasComment = encs.some((x) => !!x.comment_id);
        window.fx?.encourageReceived?.({
          targetEl: findEl(encs),
          message: encs.length > 1
            ? "Someone sent quiet encouragement while you were away!"
            : (hasComment ? "Someone encouraged your comment!" : "Someone encouraged your post!"),
        });
      }
    };
    // If login page-flip animation is currently playing, wait for it to finish
    if (document.querySelector(".pf-overlay")) setTimeout(trigger, 1050);
    else trigger();
  }

  // ---------- beta: reactions (Supabase post_reactions + safe local fallback) ----------
  const localReactRead = () => { try { return JSON.parse(localStorage.getItem("ylz-beta-reactions") || "{}"); } catch { return {}; } };
  const localReactWrite = (v) => { try { localStorage.setItem("ylz-beta-reactions", JSON.stringify(v)); } catch { /* ignore */ } };
  function paintReactionRow(postId, row) {
    const info = S.reactData[postId] || { counts: {}, mine: new Set() };
    row.replaceChildren(...REACTIONS.map(([key, icon, title]) => {
      const n = info.counts[key] || 0;
      const on = info.mine.has(key);
      return h("button", {
        type: "button", class: "beta-react-btn" + (on ? " on" : ""), "aria-pressed": String(on), title,
        onclick: () => toggleReaction(postId, key, row),
      }, `${icon} ${title}`, n ? h("span", { class: "beta-react-cnt" }, String(n)) : null);
    }));
  }
  async function loadReactions() {
    const ids = [...document.querySelectorAll("#published-posts [data-post]")].map((c) => Number(c.dataset.post));
    if (!ids.length || !S.beta.reactions) return;
    const sb = A()?.sb, user = me();
    const r = sb ? await sb.from("post_reactions").select("post_id,user_id,reaction").in("post_id", ids).limit(3000) : { error: true };
    if (!r.error && Array.isArray(r.data)) {
      for (const id of ids) S.reactData[id] = { counts: {}, mine: new Set(), remote: true };
      for (const row of r.data) {
        const box = S.reactData[row.post_id]; if (!box) continue;
        box.counts[row.reaction] = (box.counts[row.reaction] || 0) + 1;
        if (user && row.user_id === user.id) box.mine.add(row.reaction);
      }
    } else {
      const loc = localReactRead();
      for (const id of ids) {
        const entry = loc[id] || {};
        const countsMap = {}, mineSet = new Set();
        for (const [k] of REACTIONS) if (entry[k]) { countsMap[k] = 1; mineSet.add(k); }
        S.reactData[id] = { counts: countsMap, mine: mineSet, remote: false };
      }
    }
    document.querySelectorAll("#published-posts [data-post]").forEach((cardEl) => {
      const id = Number(cardEl.dataset.post);
      const row = cardEl.querySelector(".beta-react-row");
      if (row) paintReactionRow(id, row);
    });
  }
  async function toggleReaction(postId, key, row) {
    const user = me(), sb = A()?.sb;
    if (!user) return alert("Please log in to react to posts.");
    const info = S.reactData[postId] || (S.reactData[postId] = { counts: {}, mine: new Set(), remote: false });
    const had = info.mine.has(key);
    if (had) { info.mine.delete(key); info.counts[key] = Math.max(0, (info.counts[key] || 1) - 1); }
    else { info.mine.add(key); info.counts[key] = (info.counts[key] || 0) + 1; }
    paintReactionRow(postId, row);

    if (info.remote && sb) {
      const res = had
        ? await sb.from("post_reactions").delete().eq("post_id", postId).eq("user_id", user.id).eq("reaction", key)
        : await sb.from("post_reactions").insert({ post_id: postId, user_id: user.id, reaction: key });
      if (!res.error) return;
    }
    const loc = localReactRead();
    loc[postId] = loc[postId] || {};
    if (had) delete loc[postId][key]; else loc[postId][key] = true;
    localReactWrite(loc);
  }

  // ---------- beta: daily prompt, community poll, topic picker & active sort ----------
  function activePrompt() {
    if (S.promptText) return S.promptText;
    const dayIdx = Math.floor(Date.now() / 86400000) % DAILY_PROMPTS.length;
    return DAILY_PROMPTS[dayIdx];
  }
  function activePoll() {
    return S.pollConfig || DEFAULT_POLL;
  }
  async function renderPollCard(wrap) {
    const poll = activePoll();
    const sb = A()?.sb, user = me();
    const cardEl = h("div", { class: "sc-card beta-poll-card" },
      h("div", { class: "beta-head-row" }, h("span", { class: "beta-badge" }, "BETA · CHECK-IN POLL"), h("span", { class: "text-xs text-gray-400" }, "Anonymous")),
      h("h4", { class: "beta-card-title" }, poll.question));
    const listBox = h("div", { class: "space-y-2 mt-2" }, h("p", { class: "sc-note" }, "Loading poll…"));
    cardEl.append(listBox);
    wrap.append(cardEl);

    let countsArr = poll.options.map(() => 0);
    let myVote = null;
    let useRemote = false;

    if (sb) {
      const r = await sb.from("forum_poll_votes").select("option_index,user_id").eq("poll_id", poll.id).limit(3000);
      if (!r.error && Array.isArray(r.data)) {
        useRemote = true;
        for (const row of r.data) {
          if (row.option_index >= 0 && row.option_index < countsArr.length) countsArr[row.option_index]++;
          if (user && row.user_id === user.id) myVote = row.option_index;
        }
      }
    }
    if (!useRemote) {
      try {
        const loc = JSON.parse(localStorage.getItem("ylz-beta-poll-" + poll.id) || "null");
        if (loc && Number.isInteger(loc.idx) && loc.idx >= 0 && loc.idx < countsArr.length) {
          myVote = loc.idx;
          countsArr[myVote] = 1;
        }
      } catch { /* ignore */ }
    }

    const paintPoll = () => {
      const total = countsArr.reduce((a, b) => a + b, 0);
      const showResults = myVote !== null;
      listBox.replaceChildren(...poll.options.map((opt, idx) => {
        const pct = total ? Math.round((countsArr[idx] / total) * 100) : 0;
        const picked = myVote === idx;
        return h("button", {
          type: "button", class: "beta-poll-opt" + (picked ? " on" : ""),
          onclick: async () => {
            if (!me()) return alert("Please log in to vote in the poll.");
            if (myVote !== null) countsArr[myVote] = Math.max(0, countsArr[myVote] - 1);
            myVote = idx;
            countsArr[idx]++;
            paintPoll();
            if (useRemote && sb) {
              const res = await sb.from("forum_poll_votes").upsert({ poll_id: poll.id, user_id: me().id, option_index: idx }, { onConflict: "poll_id,user_id" });
              if (!res.error) return;
            }
            try { localStorage.setItem("ylz-beta-poll-" + poll.id, JSON.stringify({ idx })); } catch { /* ignore */ }
          },
        },
        showResults ? h("span", { class: "beta-poll-fill", style: `width:${pct}%` }) : null,
        h("span", { class: "beta-poll-label" }, (picked ? "✓ " : "") + opt),
        showResults ? h("span", { class: "beta-poll-pct" }, `${pct}%`) : null);
      }));
      if (showResults) listBox.append(h("p", { class: "text-xs text-gray-400 mt-1" }, `${total} vote${total === 1 ? "" : "s"} · tap any choice to update`));
    };
    paintPoll();
  }

  function renderBetaFeed() {
    const top = $("feed-beta-top");
    const picker = $("feed-topic-picker");
    const filter = $("feed-filter-bar");
    const user = me();

    if (top) {
      top.replaceChildren();
      if (S.beta.prompt) {
        const promptText = activePrompt();
        top.append(h("div", { class: "sc-card beta-prompt-card" },
          h("div", { class: "beta-head-row" }, h("span", { class: "beta-badge" }, "BETA · TODAY'S PROMPT")),
          h("p", { class: "beta-prompt-text" }, promptText),
          h("button", {
            type: "button", class: "sc-btn small",
            onclick: () => {
              const ta = $("new-post-content");
              if (!ta) return;
              if (S.beta.topics && !S.composerTopic) { S.composerTopic = "Advice"; renderTopicPicker(); }
              if (!ta.value.trim()) ta.value = `Prompt: "${promptText}"\n\n`;
              ta.focus();
              ta.scrollIntoView?.({ behavior: "smooth", block: "center" });
            },
          }, "✍️ Reply to prompt")));
      }
      if (S.beta.polls && user) renderPollCard(top);
    }

    renderTopicPicker();

    if (filter) {
      const showFilter = (S.beta.topics || S.beta.polls) && !!user;
      filter.classList.toggle("hidden", !showFilter);
      if (!showFilter) filter.replaceChildren();
      else {
        const kids = [];
        if (S.beta.topics) {
          kids.push(h("div", { class: "beta-topic-bar" },
            ...[["", "All topics"], ...TOPICS.map((t) => [t, t])].map(([val, lbl]) => h("button", {
              type: "button", class: "beta-topic-chip" + (S.filterTopic === val ? " on" : ""),
              onclick: () => { S.filterTopic = val; renderBetaFeed(); applyFeedFilters(); },
            }, lbl))));
        }
        if (S.beta.polls) {
          kids.push(h("div", { class: "beta-sort-bar" },
            h("span", { class: "text-xs text-gray-500 font-semibold" }, "Sort:"),
            ...[["latest", "Latest"], ["active", "💬 Most Active"]].map(([val, lbl]) => h("button", {
              type: "button", class: "beta-topic-chip" + (S.sortBy === val ? " on" : ""),
              onclick: () => { S.sortBy = val; renderBetaFeed(); applyFeedFilters(); },
            }, lbl))));
        }
        filter.replaceChildren(...kids);
      }
    }
    applyFeedFilters();
  }

  function renderTopicPicker() {
    const picker = $("feed-topic-picker"); if (!picker) return;
    const on = S.beta.topics && !!me();
    picker.classList.toggle("hidden", !on);
    if (!on) { picker.replaceChildren(); return; }
    picker.replaceChildren(
      h("span", { class: "text-xs font-semibold text-gray-600 block mb-1.5" }, "Tag a topic (optional):"),
      h("div", { class: "beta-topic-bar" },
        ...TOPICS.map((t) => h("button", {
          type: "button", class: "beta-topic-chip" + (S.composerTopic === t ? " on" : ""),
          onclick: () => { S.composerTopic = S.composerTopic === t ? "" : t; renderTopicPicker(); },
        }, t))));
  }

  function applyFeedFilters() {
    const host = $("published-posts"); if (!host) return;
    const cards = [...host.querySelectorAll("[data-post]")];
    if (!cards.length) return;
    const score = (c) => {
      const id = Number(c.dataset.post);
      const rInfo = S.reactData[id];
      const rCount = rInfo ? Object.values(rInfo.counts || {}).reduce((a, b) => a + b, 0) : 0;
      return (counts[id] || 0) * 2 + rCount;
    };
    if (S.beta.polls && S.sortBy === "active") {
      cards.sort((a, b) => score(b) - score(a) || Number(b.dataset.post) - Number(a.dataset.post));
    } else {
      cards.sort((a, b) => Date.parse(b.dataset.created || 0) - Date.parse(a.dataset.created || 0));
    }
    cards.forEach((c) => {
      const match = !S.beta.topics || !S.filterTopic || c.dataset.topic === S.filterTopic;
      c.style.display = match ? "" : "none";
      host.append(c);
    });
  }

  function decorate() {
    renderBetaFeed();
    document.querySelectorAll("#published-posts [data-post]").forEach((cardEl) => {
      const slot = cardEl.querySelector(".post-chip");
      if (slot) { const html = chip(slot.dataset.combo, "sm"); slot.innerHTML = html; const anon = cardEl.querySelector(".post-anon"); if (anon) anon.style.display = html ? "none" : ""; }
      const ex = cardEl.querySelector(".post-extras"); if (!ex) return;
      ex.replaceChildren();
      const id = Number(cardEl.dataset.post);
      const chosen = S.hypedPostsToday.get(id) || null;
      const hypeBtn = h("button", { type: "button", class: "hype-up-btn", onclick: (e) => sendHype({ postId: id, kind: "hype" }, e.currentTarget) });
      const encBtn = h("button", { type: "button", class: "encourage-btn", onclick: (e) => sendHype({ postId: id, kind: "encourage" }, e.currentTarget) });
      paintSupportPair(hypeBtn, encBtn, chosen);
      ex.append(h("div", { class: "hype-up-row" }, hypeBtn, encBtn));
      if (S.beta.reactions) {
        const rRow = h("div", { class: "beta-react-row" });
        paintReactionRow(id, rRow);
        ex.append(rRow);
      }
      if (!S.ready || !S.comments) return;
      const panel = h("div", { class: "sc-panel" });
      ex.append(h("button", { type: "button", class: "sc-toggle", "aria-expanded": String(S.open.has(id)), onclick: (e) => { if (S.open.has(id)) { S.open.delete(id); panel.replaceChildren(); e.currentTarget.setAttribute("aria-expanded", "false"); } else { S.open.add(id); e.currentTarget.setAttribute("aria-expanded", "true"); openPanel(id, panel); } } }, countLabel(id)), panel);
      if (S.open.has(id)) openPanel(id, panel);
    });
    loadCounts();
    loadReactions();
    loadHypeState();
  }
  async function openPanel(id, panel) {
    panel.replaceChildren(h("p", { class: "sc-note" }, "Loading comments…"));
    const sb = A().sb, user = me();
    const [list, mineQ] = await Promise.all([
      sb.from("comments").select("id,content,created_at,author_emoji,status").eq("post_id", id).in("status", ["published", "pending"]).order("created_at").limit(100),
      user ? sb.from("comments").select("id").eq("post_id", id).eq("author_id", user.id) : Promise.resolve({ data: [] }),
    ]);
    if (list.error) { panel.replaceChildren(h("p", { class: "sc-note" }, "Comments are not available right now.")); return; }
    const mine = new Set((mineQ.data || []).map((x) => x.id)), staff = A().isStaff();
    const chosen = S.hypedPostsToday.get(Number(id)) || null;
    const items = (list.data || []).map((c) => {
      let cHype = null, cEnc = null;
      if (c.status === "published") {
        cHype = h("button", { type: "button", class: "hype-up-btn sm", onclick: (e) => sendHype({ postId: id, commentId: c.id, kind: "hype" }, e.currentTarget) });
        cEnc = h("button", { type: "button", class: "encourage-btn sm", onclick: (e) => sendHype({ postId: id, commentId: c.id, kind: "encourage" }, e.currentTarget) });
        paintSupportPair(cHype, cEnc, chosen);
      }
      return h("div", { class: "sc-comment", "data-comment": String(c.id) },
        c.author_emoji && S.emoji && !S.blocked.has(c.author_emoji) ? frag(chipRaw(c.author_emoji, "sm")) : h("span", { class: "sc-anon" }, "💬"),
        h("div", { class: "sc-ctext" },
          h("p", {}, c.content),
          h("div", { class: "sc-cmeta" },
            h("small", {}, new Date(c.created_at).toLocaleDateString(), c.status === "pending" ? " · waiting for review" : ""),
            cHype, cEnc)),
        mine.has(c.id) ? h("button", { type: "button", class: "sc-x", "aria-label": "Delete my comment", onclick: async () => { if (!confirm("Delete your comment?")) return; await sb.from("comments").delete().eq("id", c.id); openPanel(id, panel); loadCounts(); } }, "✕")
          : staff ? h("button", { type: "button", class: "sc-x", "aria-label": "Hide this comment", onclick: async () => { if (!confirm("Hide this comment?")) return; await sb.from("comments").update({ status: "rejected" }).eq("id", c.id); openPanel(id, panel); loadCounts(); } }, "Hide") : null);
    });
    const msg = h("p", { class: "sc-msg", role: "status" });
    const ta = h("textarea", { class: "sc-input", maxlength: "500", rows: "2", placeholder: user ? "Say something kind…" : "Log in to comment", disabled: !user });
    const send = h("button", { type: "button", class: "sc-btn", disabled: !user, onclick: async () => {
      const content = ta.value.trim(); if (!content) { msg.textContent = "Write something first."; return; }
      send.disabled = true; msg.textContent = "Sending…";
      const r = await sb.from("comments").insert({ post_id: id, author_id: user.id, content });
      send.disabled = false;
      if (r.error) { msg.textContent = friendly(r.error); return; }
      ta.value = ""; await openPanel(id, panel);
      const m2 = panel.querySelector(".sc-msg"); if (m2) m2.textContent = S.review ? "Thanks! A moderator will check it before it appears. 💛" : "Posted! 🎉";
      loadCounts();
    } }, "Post comment");
    panel.replaceChildren(items.length ? h("div", { class: "sc-list" }, items) : h("p", { class: "sc-note" }, "No comments yet. Be the first!"),
      h("div", { class: "sc-form" }, ta, h("div", { class: "sc-row" }, h("small", { class: "sc-note" }, "Be kind. Comments are checked by moderators."), send), msg));
  }

  // ---------- moderators: comments waiting for review ----------
  async function loadPendingComments() {
    const box = $("mod-pending-comments"); if (!box) return;
    if (!A()?.isStaff() || !S.ready || !S.comments) { box.replaceChildren(); return; }
    const sb = A().sb;
    const r = await sb.from("comments").select("id,content,created_at,post_id,author_emoji").eq("status", "pending").order("created_at").limit(50);
    if (r.error) { box.replaceChildren(); return; }
    if (!r.data.length) { box.replaceChildren(h("p", { class: "sc-note" }, "No comments waiting. 🎉")); return; }
    const act = (c, status) => async () => { await sb.from("comments").update({ status }).eq("id", c.id); loadPendingComments(); loadCounts(); };
    box.replaceChildren(...r.data.map((c) => h("div", { class: "p-3 bg-white rounded-lg border sc-mod" },
      c.author_emoji ? frag(chipRaw(c.author_emoji, "sm")) : null, h("p", { class: "text-gray-700 whitespace-pre-wrap" }, c.content), h("small", { class: "text-xs text-gray-400" }, `On post #${c.post_id}`),
      h("div", { class: "flex gap-2 mt-2" }, h("button", { type: "button", class: "text-sm bg-green-500 text-white px-3 py-1 rounded", onclick: act(c, "published") }, "Approve"), h("button", { type: "button", class: "text-sm bg-red-500 text-white px-3 py-1 rounded", onclick: act(c, "rejected") }, "Reject")))));
  }

  // ---------- developer controls (including Forum Engagement Beta) ----------
  const ctl = { anyOrder: true, picker: null, saved: null };
  async function saveSetting(key, value) {
    const sb = A().sb;
    let r = await sb.rpc("set_site_setting", { p_key: key, p_value: !!value });
    if (r.error) r = await sb.from("site_settings").upsert({ key, value: !!value }, { onConflict: "key" });
    if (r.error) {
      alert("Could not save beta setting: " + friendly(r.error) + "\n\nTip: Run forum-beta.sql in Supabase SQL Editor first.");
      return false;
    }
    return true;
  }

  async function saveConfig(key, value) {
    const sb = A().sb;
    let r = await sb.rpc("set_site_config", { p_key: key, p_value: value });
    if (r.error) r = await sb.from("site_config").upsert({ key, value }, { onConflict: "key" });
    if (r.error) {
      alert("Could not save config: " + friendly(r.error) + "\n\nTip: Run forum-beta.sql in Supabase SQL Editor first.");
      return false;
    }
    return true;
  }

  async function renderControls() {
    const box = $("social-controls"); if (!box) return;
    const p = me(), isDev = p?.role === "developer", head = !!p?.is_head_developer, lead = !!p?.is_lead_developer && isDev;
    if (!p || !isDev) { box.replaceChildren(); S.ctlSig = ""; return; }
    const sig = [isDev, head, lead, S.ready, S.emoji, S.comments, S.review, S.promptText, JSON.stringify(S.pollConfig),
      JSON.stringify(S.beta), [...S.blocked].sort().join(",")].join("|");
    if (sig === S.ctlSig && box.children.length) return;
    S.ctlSig = sig;

    const sb = A().sb, after = async () => { await loadAll(true); A().refresh(); };
    const kids = [];

    // 1. Developer-activated & controlled Forum Engagement Beta card (available to every developer)
    const betaRows = BETA_ITEMS.map(([sKey, prop, title, desc]) => {
      const on = !!S.beta[prop];
      return h("div", { class: "sc-toggle-row" },
        h("div", { class: "flex-1 pr-2" },
          h("div", { class: "font-semibold text-sm flex items-center gap-1.5" }, title, h("span", { class: "beta-badge" }, "BETA")),
          h("p", { class: "sc-note" }, desc)),
        h("div", { class: "sc-seg" }, ...[[true, "On"], [false, "Off"]].map(([v, l]) => h("button", {
          type: "button", class: "sc-segbtn" + (on === v ? " on" : ""), "aria-pressed": String(on === v),
          onclick: async () => { if (await saveSetting(sKey, v)) await after(); },
        }, l))));
    });

    const betaExtras = [];
    if (S.beta.prompt) {
      const pInput = h("input", { type: "text", class: "sc-input", value: S.promptText, placeholder: "Optional custom prompt (leave empty for rotating daily prompt)", maxlength: "240" });
      betaExtras.push(h("div", { class: "sc-beta-sub" },
        h("label", { class: "text-xs font-semibold text-gray-700 block mb-1" }, "Pinned Prompt Text:"),
        h("div", { class: "flex gap-2" }, pInput, h("button", {
          type: "button", class: "sc-btn small",
          onclick: async () => { if (await saveConfig("beta_prompt_text", pInput.value.trim())) await after(); },
        }, "Save"))));
    }
    if (S.beta.polls) {
      const curPoll = activePoll();
      const qIn = h("input", { type: "text", class: "sc-input mb-2", value: curPoll.question, placeholder: "Poll question", maxlength: "160" });
      const oIn = h("input", { type: "text", class: "sc-input mb-2", value: curPoll.options.join(", "), placeholder: "Comma-separated options (2 to 5)", maxlength: "260" });
      betaExtras.push(h("div", { class: "sc-beta-sub" },
        h("label", { class: "text-xs font-semibold text-gray-700 block mb-1" }, "Community Poll Builder:"),
        qIn, oIn,
        h("button", {
          type: "button", class: "sc-btn small",
          onclick: async () => {
            const q = qIn.value.trim();
            const opts = oIn.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 5);
            if (!q || opts.length < 2) return alert("Enter a poll question and at least 2 comma-separated options.");
            const cfg = { id: "poll-" + Date.now(), question: q, options: opts };
            if (await saveConfig("beta_poll_config", cfg)) await after();
          },
        }, "Publish Poll")));
    }

    kids.push(card(
      h("div", { class: "beta-head-row" }, h("h3", {}, "🧪 Forum Engagement Beta"), h("span", { class: "beta-badge" }, "DEVELOPER ONLY")),
      h("p", { class: "sc-note" }, "All beta tools start OFF by default. Turn individual features on or off anytime."),
      h("div", { class: "flex flex-wrap gap-2" },
        h("button", {
          type: "button", class: "sc-btn small",
          onclick: async () => { for (const [k] of BETA_ITEMS) await saveSetting(k, true); await after(); },
        }, "Turn All Beta On"),
        h("button", {
          type: "button", class: "sc-btn small danger",
          onclick: async () => { for (const [k] of BETA_ITEMS) await saveSetting(k, false); await after(); },
        }, "Turn All Beta Off")),
      ...betaRows,
      ...betaExtras));

    // 1b. Google AdSense configuration for the single Games page ad spot
    const adMsg = h("p", { class: "sc-msg", role: "status" });
    const adEnable = h("input", { type: "checkbox", checked: true });
    const adClient = h("input", {
      type: "text",
      class: "sc-input mb-2",
      placeholder: "Publisher ID (e.g. ca-pub-1234567890123456)",
      value: window.YL_CONFIG?.ADSENSE_CLIENT_ID || "",
      maxlength: "40",
    });
    const adSlot = h("input", {
      type: "text",
      class: "sc-input mb-2",
      placeholder: "Games Ad Slot ID (e.g. 1234567890)",
      value: window.YL_CONFIG?.ADSENSE_GAME_SLOT_ID || "",
      maxlength: "30",
    });
    const adCard = card(
      h("h3", {}, "📢 Google AdSense (Games Page)"),
      h("p", { class: "sc-note" }, "Controls the single ad spot on the African Board Games page. Individual users can always turn ads off for their own account."),
      h("label", { class: "sc-check" }, adEnable, " Enable Google AdSense on Games page"),
      adClient,
      adSlot,
      adMsg,
      h("button", {
        type: "button",
        class: "sc-btn small",
        onclick: async () => {
          const sess = await sb.auth.getSession();
          const token = sess?.data?.session?.access_token;
          if (!token) return;
          adMsg.textContent = "Saving…";
          const resp = await fetch("/api/ads/config", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              enabled: !!adEnable.checked,
              clientId: adClient.value.trim(),
              slotId: adSlot.value.trim(),
            }),
          });
          const out = await resp.json().catch(() => ({}));
          if (!resp.ok) {
            adMsg.textContent = out?.error || "Could not save AdSense settings.";
            return;
          }
          adMsg.textContent = "Saved! Games page ad spot updated.";
          window.africanGamesUI?.refreshAds?.();
        },
      }, "Save AdSense Config")
    );
    kids.push(adCard);
    sb.auth.getSession().then(({ data }) => {
      const tok = data?.session?.access_token;
      if (!tok) return;
      fetch("/api/ads/state", { headers: { Authorization: `Bearer ${tok}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((st) => {
          if (!st?.adsense) return;
          adEnable.checked = st.adsense.enabled !== false;
          if (st.adsense.clientId) adClient.value = st.adsense.clientId;
          if (st.adsense.slotId) adSlot.value = st.adsense.slotId;
        })
        .catch(() => {});
    });

    // 1c. Download Supabase SQL update files (developer only)
    const sqlFiles = [
      ["forum-beta.sql", "Forum Engagement Beta switches, reactions & polls"],
      ["forum-hype.sql", "Anonymous Hype Up & Encourage for posts & comments"],
      ["post-delete.sql", "Author self-service post take-down policies & RPC"],
      ["forum-games.sql", "Chess, Checkers & 11 African games: tables, 5-per-game limit & spectator hype (re-run to upgrade)"],
      ["support-page.sql", "Support page: events beta (countdown, banner, calendar) & private help requests to the team"],
      ["forum-ads.sql", "Per-account ad preference & AdSense site settings"],
      ["delete-user.sql", "Account self-deletion & admin deletion audit log"],
    ];
    const sqlMsg = h("p", { class: "sc-msg", role: "status" });
    const downloadSql = async (endpoint, filename) => {
      try {
        sqlMsg.textContent = `Preparing ${filename}…`;
        const sess = await sb.auth.getSession();
        const token = sess?.data?.session?.access_token;
        if (!token) { sqlMsg.textContent = "Please log in again."; return; }
        const resp = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } });
        if (!resp.ok) {
          const err = await resp.json().catch(() => ({}));
          sqlMsg.textContent = err?.error || "Download failed.";
          return;
        }
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        sqlMsg.textContent = `Downloaded ${filename}.`;
      } catch (e) {
        sqlMsg.textContent = friendly(e);
      }
    };
    kids.push(card(
      h("h3", {}, "🗄️ Download Supabase SQL Parts"),
      h("p", { class: "sc-note" }, "Download individual SQL update files or the combined bundle to run manually in Supabase -> SQL Editor."),
      h("div", { class: "mb-2" },
        h("button", {
          type: "button",
          class: "sc-btn small",
          onclick: () => downloadSql("/api/dev/sql-bundle", "supabase-all-updates.sql"),
        }, "⬇ Download All Combined (supabase-all-updates.sql)")
      ),
      ...sqlFiles.map(([fname, desc]) =>
        h("div", { class: "sc-toggle-row" },
          h("div", { class: "flex-1 pr-2" },
            h("div", { class: "font-semibold text-sm" }, fname),
            h("p", { class: "sc-note" }, desc)),
          h("button", {
            type: "button",
            class: "sc-btn small alt",
            onclick: () => downloadSql(`/api/dev/sql/${encodeURIComponent(fname)}`, fname),
          }, "Download"))
      ),
      sqlMsg
    ));

    if (head || lead) {
      if (!S.ready) {
        kids.push(card(h("h3", {}, "Community controls"), h("p", { class: "sc-note" }, "Run supabase-community.sql in Supabase to switch these on.")));
      } else {
        const toggles = [["emoji_profiles_enabled", "Emoji profiles", S.emoji], ["comments_enabled", "Comments", S.comments], ["comments_need_review", "Moderator review before comments show", S.review]].map(([key, text, on]) =>
          h("div", { class: "sc-toggle-row" }, h("span", {}, text), head
            ? h("div", { class: "sc-seg" }, ...[[true, "On"], [false, "Off"]].map(([v, l]) => h("button", { type: "button", class: "sc-segbtn" + (on === v ? " on" : ""), "aria-pressed": String(on === v), onclick: async () => { if (await saveSetting(key, v)) await after(); } }, l)))
            : h("b", {}, on ? "On" : "Off")));
        kids.push(card(h("h3", {}, "Community controls"), head ? h("p", { class: "sc-note" }, "You are the head developer: full control.") : h("p", { class: "sc-note" }, "You are a lead developer: you can switch emoji combinations on and off."), ...toggles));

        if (head) {
          const leads = h("div", { class: "sc-list" }, h("p", { class: "sc-note" }, "Loading developers…"));
          kids.push(card(h("h3", {}, "Lead developer"), h("p", { class: "sc-note" }, "A lead developer can switch emoji combinations on or off. Only developers can be made lead."), leads));
          sb.from("profiles").select("id,email,is_lead_developer,is_head_developer").eq("role", "developer").then((r) => {
            const rows = (r.data || []).filter((d) => !d.is_head_developer);
            leads.replaceChildren(...(rows.length ? rows.map((d) => h("div", { class: "sc-toggle-row" }, h("span", {}, d.email, d.is_lead_developer ? " ⭐ lead" : ""),
              h("button", { type: "button", class: "sc-btn small", onclick: async () => { const x = await sb.rpc("set_lead_developer", { p_target: d.id, p_make_lead: !d.is_lead_developer }); if (x.error) alert(friendly(x.error)); else { S.ctlSig = ""; renderControls(); } } }, d.is_lead_developer ? "Remove lead" : "Make lead"))) : [h("p", { class: "sc-note" }, "No other developers yet.")]));
          });
        }

        // combinations
        const status = h("p", { class: "sc-msg", role: "status" });
        const perms = (c) => { const [a, b, d] = c.split("."); return [...new Set([[a, b, d], [a, d, b], [b, a, d], [b, d, a], [d, a, b], [d, b, a]].map((x) => x.join(".")))]; };
        const picker = makePicker(() => { const c = picker.combo(); ctl.saved = picker.slots.slice(); status.textContent = c ? (S.blocked.has(c) ? "Currently switched off." : "Currently available.") : "Pick three emojis."; });
        if (ctl.saved) { picker.slots.splice(0, 3, ...ctl.saved); picker.set(picker.combo() || ""); }
        const run = async (block) => {
          const c = picker.combo(); if (!c) { status.textContent = "Pick three emojis first."; return; }
          const r = await sb.rpc("set_combos_blocked", { p_combos: ctl.anyOrder ? perms(c) : [c], p_blocked: block, p_note: null });
          if (r.error) { status.textContent = friendly(r.error); return; }
          status.textContent = block ? "Switched off. Anyone using it can pick a new one." : "Switched on again."; await after();
        };
        const any = h("input", { type: "checkbox", checked: ctl.anyOrder, onchange: (e) => { ctl.anyOrder = e.target.checked; } });
        const off = [...S.blocked].sort();
        kids.push(card(h("h3", {}, "Emoji combinations"), h("p", { class: "sc-note" }, "Pick three emojis, then switch that combination off or on."), picker.node,
          h("label", { class: "sc-check" }, any, " Apply to every order of these emojis"), status,
          h("div", { class: "sc-row" }, h("button", { type: "button", class: "sc-btn danger", onclick: () => run(true) }, "Switch off"), h("button", { type: "button", class: "sc-btn", onclick: () => run(false) }, "Switch on")),
          h("h4", {}, `Switched off (${off.length})`),
          off.length ? h("div", { class: "sc-offlist" }, off.map((c) => h("div", { class: "sc-offitem" }, frag(chipRaw(c, "sm")), h("button", { type: "button", class: "sc-x", onclick: async () => { const r = await sb.rpc("set_combos_blocked", { p_combos: [c], p_blocked: false, p_note: null }); if (r.error) alert(friendly(r.error)); else await after(); } }, "Switch on")))) : h("p", { class: "sc-note" }, "None. Every combination is available.")));
      }
    }
    box.replaceChildren(...kids);
  }

  // ---------- printed-ink look: a filter that roughens the edges and drops out tiny specks of ink ----------
  function ensureDefs() {
    if (document.getElementById("ep-defs") || !document.body) return;
    const wrap = document.createElement("div");
    wrap.id = "ep-defs"; wrap.setAttribute("aria-hidden", "true"); wrap.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
    wrap.innerHTML = '<svg width="0" height="0" focusable="false"><filter id="ep-ink" x="-4%" y="-4%" width="108%" height="108%">' +
      '<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="rough"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="rough" scale="1.4" xChannelSelector="R" yChannelSelector="G" result="edge"/>' +
      '<feTurbulence type="fractalNoise" baseFrequency="1.7" numOctaves="2" seed="9" result="grain"/>' +
      '<feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  3.4 0 0 0 -0.32" result="holes"/>' +
      '<feComposite in="edge" in2="holes" operator="in"/></filter></svg>';
    document.body.append(wrap);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ensureDefs); else ensureDefs();

  // ---------- called by app-logic.js after the feed is drawn ----------
  function afterRender() {
    loadAll().then(() => { decorate(); renderControls(); loadPendingComments(); claimMissedHypes(); });
  }
  if (window.APP?.sb) {
    window.APP.sb.auth.onAuthStateChange((ev) => {
      S.loadedAt = 0;
      if (ev === "SIGNED_OUT") { S.hypedPostsToday = new Map(); S.hypeUserChecked = ""; S.hypeDayKey = ""; }
      else if (ev === "SIGNED_IN") S.hypeLastClaimAt = 0;
    });
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && me()) claimMissedHypes(); });
  setInterval(() => { if (!document.hidden && me()) claimMissedHypes(); }, 25000);

  window.social = {
    chip, chipRaw, afterRender, renderProfile, reload: reloadEverything, EMOJI,
    beta: () => ({ ...S.beta }),
    selectedTopic: () => (S.beta.topics ? S.composerTopic : ""),
    resetComposer: () => { S.composerTopic = ""; renderTopicPicker(); },
  };
})();
