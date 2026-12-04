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

  // ---------- state ----------
  const S = { ready: false, emoji: false, comments: false, review: true, my: null, blocked: new Set(), open: new Set(), loadedAt: 0, loading: null, ctlSig: "" };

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
        if (st.error || !st.data || !st.data.length) { S.ready = false; S.emoji = false; S.comments = false; }
        else {
          const m = Object.fromEntries(st.data.map((x) => [x.key, x.value]));
          S.ready = true; S.emoji = m.emoji_profiles_enabled !== false; S.comments = m.comments_enabled !== false; S.review = m.comments_need_review !== false;
        }
        const b = await sb.from("blocked_combos").select("combo");
        S.blocked = new Set((b.data || []).map((x) => x.combo));
        S.my = null;
        if (me()) { const r = await sb.from("profiles").select("emoji_combo").eq("id", me().id).maybeSingle(); S.my = r.data?.emoji_combo || null; }
        S.loadedAt = Date.now();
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
    const ids = [...document.querySelectorAll("#published-posts [data-post]")].map((c) => Number(c.dataset.post)); if (!ids.length || !S.comments) return;
    const r = await A().sb.from("comments").select("post_id").in("post_id", ids).eq("status", "published").limit(3000);
    if (r.error) return;
    for (const id of ids) counts[id] = 0;
    for (const x of r.data || []) counts[x.post_id] = (counts[x.post_id] || 0) + 1;
    document.querySelectorAll("#published-posts [data-post] .sc-toggle").forEach((b) => { b.textContent = countLabel(Number(b.closest("[data-post]").dataset.post)); });
  }
  function decorate() {
    document.querySelectorAll("#published-posts [data-post]").forEach((cardEl) => {
      const slot = cardEl.querySelector(".post-chip");
      if (slot) { const html = chip(slot.dataset.combo, "sm"); slot.innerHTML = html; const anon = cardEl.querySelector(".post-anon"); if (anon) anon.style.display = html ? "none" : ""; }
      const ex = cardEl.querySelector(".post-extras"); if (!ex) return;
      ex.replaceChildren();
      if (!S.ready || !S.comments) return;
      const id = Number(cardEl.dataset.post), panel = h("div", { class: "sc-panel" });
      ex.append(h("button", { type: "button", class: "sc-toggle", "aria-expanded": String(S.open.has(id)), onclick: (e) => { if (S.open.has(id)) { S.open.delete(id); panel.replaceChildren(); e.currentTarget.setAttribute("aria-expanded", "false"); } else { S.open.add(id); e.currentTarget.setAttribute("aria-expanded", "true"); openPanel(id, panel); } } }, countLabel(id)), panel);
      if (S.open.has(id)) openPanel(id, panel);
    });
    loadCounts();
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
    const items = (list.data || []).map((c) => h("div", { class: "sc-comment" },
      c.author_emoji && S.emoji && !S.blocked.has(c.author_emoji) ? frag(chipRaw(c.author_emoji, "sm")) : h("span", { class: "sc-anon" }, "💬"),
      h("div", { class: "sc-ctext" }, h("p", {}, c.content), h("small", {}, new Date(c.created_at).toLocaleDateString(), c.status === "pending" ? " · waiting for review" : "")),
      mine.has(c.id) ? h("button", { type: "button", class: "sc-x", "aria-label": "Delete my comment", onclick: async () => { if (!confirm("Delete your comment?")) return; await sb.from("comments").delete().eq("id", c.id); openPanel(id, panel); loadCounts(); } }, "✕")
        : staff ? h("button", { type: "button", class: "sc-x", "aria-label": "Hide this comment", onclick: async () => { if (!confirm("Hide this comment?")) return; await sb.from("comments").update({ status: "rejected" }).eq("id", c.id); openPanel(id, panel); loadCounts(); } }, "Hide") : null));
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

  // ---------- head developer / lead developer controls ----------
  const ctl = { anyOrder: true, picker: null, saved: null };
  async function renderControls() {
    const box = $("social-controls"); if (!box) return;
    const p = me(), head = !!p?.is_head_developer, lead = !!p?.is_lead_developer && p?.role === "developer";
    if (!p || p.role !== "developer" || !(head || lead)) { box.replaceChildren(); S.ctlSig = ""; return; }
    const sig = [head, lead, S.ready, S.emoji, S.comments, S.review, [...S.blocked].sort().join(",")].join("|");
    if (sig === S.ctlSig && box.children.length) return;
    S.ctlSig = sig;
    if (!S.ready) { box.replaceChildren(card(h("h3", {}, "Community controls"), h("p", { class: "sc-note" }, "Run supabase-community.sql in Supabase to switch these on."))); return; }
    const sb = A().sb, after = async () => { await loadAll(true); A().refresh(); };
    const toggles = [["emoji_profiles_enabled", "Emoji profiles", S.emoji], ["comments_enabled", "Comments", S.comments], ["comments_need_review", "Moderator review before comments show", S.review]].map(([key, text, on]) =>
      h("div", { class: "sc-toggle-row" }, h("span", {}, text), head
        ? h("div", { class: "sc-seg" }, ...[[true, "On"], [false, "Off"]].map(([v, l]) => h("button", { type: "button", class: "sc-segbtn" + (on === v ? " on" : ""), "aria-pressed": String(on === v), onclick: async () => { const r = await sb.rpc("set_site_setting", { p_key: key, p_value: v }); if (r.error) alert(friendly(r.error)); else await after(); } }, l)))
        : h("b", {}, on ? "On" : "Off")));
    const kids = [card(h("h3", {}, "Community controls"), head ? h("p", { class: "sc-note" }, "You are the head developer: full control.") : h("p", { class: "sc-note" }, "You are a lead developer: you can switch emoji combinations on and off."), ...toggles)];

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
    loadAll().then(() => { decorate(); renderControls(); loadPendingComments(); });
  }
  if (window.APP?.sb) window.APP.sb.auth.onAuthStateChange(() => { S.loadedAt = 0; });

  window.social = { chip, chipRaw, afterRender, renderProfile, reload: reloadEverything, EMOJI };
})();
