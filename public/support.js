// ============================================================
// Youth Ladder Zambia: support.js
// The Support tab: calm tools + "talk to the team" inside Youth Ladder,
// outside help (helplines come from the database, never hardcoded), and a
// BETA "Events" feature (countdown + banner + pop-up calendar) that only the
// head developer or a lead developer can switch on and off.
// Needs: support-page.sql (run once in Supabase).
// ============================================================
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const A = () => window.APP;
  const me = () => A()?.state?.profile || null;
  const sb = () => A()?.sb || null;
  const reduceMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  function h(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else if (k === "value" || k === "checked" || k === "disabled") e[k] = v;
      else e.setAttribute(k, v === true ? "" : String(v));
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return e;
  }

  // ---------- hand-drawn sketch icons (drawn from scratch for this site: free to use anywhere) ----------
  const ICONS = {
    sprout: '<path class="f" d="M32 36C20 36 12 30 12 20c12 0 20 6 20 16Z"/><path class="f" d="M32 30c0-10 8-18 20-18 0 12-8 18-20 18Z"/><path d="M32 54C32 44 31 38 32 28"/><path d="M18 55c8 2 20 2 28 0"/>',
    heart: '<path class="f" d="M32 52C14 40 8 28 14 20c5-7 15-5 18 3 3-8 13-10 18-3 6 8 0 20-18 32Z"/><path d="M50 8v6M47 11h6M10 40v5M7.5 42.5h5"/>',
    cloudsun: '<circle class="f2" cx="44" cy="20" r="9"/><path d="M44 5v3M44 32v3M29 20h3M56 20h3M34 10l2 2M52 28l2 2M54 10l-2 2"/><path class="f" d="M18 52C9 52 7 41 15 39c0-8 12-10 16-3 6-4 16 2 14 10 8 1 8 6 0 6Z"/>',
    moon: '<path class="f" d="M40 10C28 12 22 24 28 36c6 12 20 14 28 6-12 2-22-8-20-20 1-6 2-9 4-12Z"/><path d="M14 14v6M11 17h6M22 48v5M19.5 50.5h5M52 14v4M50 16h4"/>',
    chat: '<path class="f" d="M10 12h34q6 0 6 6v14q0 6-6 6H28l-10 8v-8h-8q-6 0-6-6V18q0-6 6-6Z"/><path d="M18 25h0M27 25h0M36 25h0" stroke-width="4"/><path d="M52 30q6 0 6 6v10q0 6-6 6v6l-8-6H34" />',
    book: '<path class="f" d="M8 16c10-4 18-2 24 4 6-6 14-8 24-4v34c-10-4-18-2-24 4-6-6-14-8-24-4Z"/><path d="M32 20v34M15 24c4-1 8 0 11 2M15 32c4-1 8 0 11 2M38 26c3-2 7-3 11-2M38 34c3-2 7-3 11-2"/>',
    phone: '<path class="f" d="M20 8h24q4 0 4 4v40q0 4-4 4H20q-4 0-4-4V12q0-4 4-4Z"/><path d="M27 14h10M30 50h4"/><path d="M52 16c4 3 4 9 0 12M56 12c7 6 7 16 0 22"/>',
    house: '<path class="f" d="M16 30v22h32V30"/><path d="M8 33 32 12l24 21"/><path class="f2" d="M28 52V40h8v12"/>',
    friends: '<circle class="f" cx="22" cy="20" r="8"/><circle class="f2" cx="43" cy="22" r="7"/><path class="f" d="M6 54c0-14 8-20 16-20s16 6 16 20Z"/><path class="f2" d="M36 54c0-10 4-15 9-15s13 4 13 15Z"/>',
    clinic: '<path class="f" d="M26 10h12v16h16v12H38v16H26V38H10V26h16Z"/>',
    sparkle: '<path class="f" d="M32 8c2 12 6 18 20 24-14 6-18 12-20 24-2-12-6-18-20-24 14-6 18-12 20-24Z"/><path d="M52 8v8M48 12h8"/>',
    cal: '<path class="f" d="M10 16h44v38H10Z"/><path d="M10 28h44M20 8v14M44 8v14"/><path d="M20 38h6M30 38h6M40 38h6M20 46h6M30 46h6"/>',
    leaf: '<path class="f" d="M12 52C10 30 24 12 52 10c2 26-12 42-34 42"/><path d="M12 52C22 40 32 30 44 20"/>',
    bell: '<path class="f" d="M32 8c-9 0-14 7-14 16 0 10-4 14-8 18h44c-4-4-8-8-8-18 0-9-5-16-14-16Z"/><path d="M26 50c1 5 11 5 12 0"/>',
  };
  function icon(name, size = 44, cls = "") {
    const t = document.createElement("template");
    t.innerHTML = `<svg class="sp-ico ${cls}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true" focusable="false">${ICONS[name] || ""}</svg>`;
    return t.content.firstElementChild;
  }

  // ---------- Zambia time (CAT = UTC+2, no daylight saving) ----------
  const CAT_MS = 2 * 3600e3;
  const pad = (n) => String(n).padStart(2, "0");
  const catParts = (ms) => { const d = new Date(ms + CAT_MS); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), hh: d.getUTCHours(), mm: d.getUTCMinutes(), wd: d.getUTCDay() }; };
  const dayKey = (ms) => { const p = catParts(ms); return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`; };
  const dayStartMs = (key) => Date.parse(`${key}T00:00:00+02:00`);
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const fmtDate = (ms) => { const p = catParts(ms); return `${WD[p.wd]} ${p.d} ${MONTHS[p.m].slice(0, 3)} ${p.y}`; };
  const fmtTime = (ms) => { const p = catParts(ms); return `${pad(p.hh)}:${pad(p.mm)}`; };
  const toInput = (ms) => { const p = catParts(ms); return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}T${pad(p.hh)}:${pad(p.mm)}`; };
  const fromInput = (v) => (v ? Date.parse(`${v}:00+02:00`) : NaN);

  // The countdown uses the SERVER's time when the login clock check found this PC's clock is wrong.
  function serverNow() {
    // eslint-disable-next-line no-undef
    const skew = typeof clockSkewSecs === "number" ? clockSkewSecs : 0;
    return Date.now() - skew * 1000;
  }

  // ---------- state ----------
  const S = {
    built: false, panel: "inside",
    beta: false, betaChecked: false, setupMissing: false,
    events: [], eventsErr: "", focusId: null,
    requests: [], inbox: [], inboxErr: "",
    cal: null, tick: null, loadedAt: 0, lastMood: "", lastAffirm: -1,
    editing: null, draftBanner: "", busy: false,
  };
  const isManager = () => { const p = me(); return !!p && (p.is_head_developer === true || (p.role === "developer" && p.is_lead_developer === true)); };
  const isStaff = () => !!A()?.isStaff?.();
  const evMs = (e) => ({ start: Date.parse(e.starts_at), end: e.ends_at ? Date.parse(e.ends_at) : Date.parse(e.starts_at) + 6 * 3600e3 });
  const friendly = (e) => {
    const m = String(e?.message || e || "");
    if (/does not exist|schema cache|42P01|PGRST20/i.test(m)) return "The support tables are not set up yet. Run support-page.sql in Supabase first.";
    return A()?.friendly ? A().friendly(e) : m || "Something went wrong";
  };
  const scrollTo = (el) => el?.scrollIntoView?.({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });

  // =========================================================
  // Page shell (built once)
  // =========================================================
  const MOODS = [
    { e: "😊", l: "Good", t: "That's lovely to hear. Little good moments are worth noticing, so take a second to enjoy this one.", a: ["affirm", "journal"] },
    { e: "😌", l: "Calm", t: "A calm moment is a gift. You could write down what helped, so you can find your way back to it later.", a: ["journal", "affirm"] },
    { e: "😕", l: "Meh", t: "Some days are just flat, and that's okay. A few slow breaths or a short walk can nudge things a little.", a: ["breathe", "affirm"] },
    { e: "😔", l: "Low", t: "I'm sorry it feels heavy. You don't have to carry it alone. Try something gentle, and think about telling someone you trust.", a: ["breathe", "team", "outside"] },
    { e: "😰", l: "Overwhelmed", t: "That's a lot to hold. Let's slow things down first. Breathe, and look around you. Then, if you want, reach out for help.", a: ["breathe", "ground", "outside"] },
  ];
  const ACTIONS = { breathe: "🌬️ Breathe with me", ground: "🌿 Ground myself", journal: "📓 Write in my journal", team: "💌 Message the team", outside: "🌍 See outside help", affirm: "✨ A kind word" };
  const AFFIRM = [
    "You don't have to have it all figured out today.",
    "Small steps still count as progress.",
    "Asking for help is a strong thing to do.",
    "Rest is not laziness. It's how you refill.",
    "You are allowed to take up space.",
    "Hard days pass, and you've gotten through hard days before.",
    "Be as kind to yourself as you'd be to a good friend.",
    "You matter, even on the days it doesn't feel that way.",
    "Not every thought is true. Some are just tired.",
    "One breath, one moment. That's enough for now.",
    "Your feelings make sense. They're telling you something.",
    "There are people who would be glad to hear from you.",
  ];
  const GROUND = [["👀", "5", "things you can see"], ["✋", "4", "things you can feel"], ["👂", "3", "things you can hear"], ["👃", "2", "things you can smell"], ["👅", "1", "thing you can taste"]];
  const CATS = [["talk", "💬", "I'd like someone to talk to"], ["account", "🔑", "Account or login help"], ["report", "🚩", "Report a concern"], ["idea", "💡", "Share an idea"], ["other", "📝", "Something else"]];
  const CAT_LABEL = Object.fromEntries(CATS.map(([k, , l]) => [k, l]));

  function build() {
    const tab = $("tab-support");
    if (!tab || S.built) return;
    S.built = true;
    const helplines = $("helplines-list") || h("div", { id: "helplines-list" });

    const hero = h("section", { class: "sp-hero", "aria-labelledby": "sp-title" },
      h("div", { class: "sp-hero-art", "aria-hidden": "true" },
        icon("cloudsun", 64, "sp-float a"), icon("sprout", 56, "sp-float b"), icon("heart", 46, "sp-float c"), icon("moon", 48, "sp-float d")),
      h("p", { class: "sp-kicker" }, "Support"),
      h("h2", { id: "sp-title", class: "sp-title" }, "You're not alone here"),
      h("p", { class: "sp-lead" }, "Take a breath. Whatever today looks like, there's a gentle place to land: tools to help you feel steadier, people here who care, and help outside when you need more."));

    const seg = h("div", { class: "sp-seg", role: "tablist", "aria-label": "Kinds of support" },
      ...[["inside", "house", "Inside Youth Ladder", "Calm tools & our team"], ["outside", "phone", "Outside help", "Helplines & people near you"]].map(([key, ic, label, sub]) =>
        h("button", { type: "button", role: "tab", id: `sp-tab-${key}`, "aria-controls": `sp-panel-${key}`, class: "sp-segbtn", "data-panel": key, onclick: () => setPanel(key) },
          icon(ic, 34), h("span", { class: "sp-segtext" }, h("strong", {}, label), h("small", {}, sub)))));

    const inside = h("div", { id: "sp-panel-inside", class: "sp-panel", role: "tabpanel", "aria-labelledby": "sp-tab-inside" },
      buildMood(), buildCalm(), buildTeam(), h("div", { id: "sp-inbox" }), h("div", { id: "sp-lead" }));

    const outside = h("div", { id: "sp-panel-outside", class: "sp-panel", role: "tabpanel", "aria-labelledby": "sp-tab-outside", hidden: true },
      h("section", { class: "sp-card tone-rose sp-urgent" },
        h("div", { class: "sp-card-head" }, icon("bell", 40), h("div", {}, h("h3", { class: "sp-h" }, "If you or someone else is in danger right now"),
          h("p", { class: "sp-p" }, "Please call your local emergency number or go to the nearest clinic or hospital straight away. Don't wait, and try not to be alone. You can also ask a person near you to stay with you while you get help."))),
      ),
      h("section", { class: "sp-card tone-sky" },
        h("div", { class: "sp-card-head" }, icon("phone", 40), h("div", {}, h("h3", { class: "sp-h" }, "Helplines"), h("p", { class: "sp-p" }, "Trained people you can talk to. Tap Call, or read the number out to a friend who can help you dial."))),
        helplines),
      h("section", { class: "sp-card tone-butter" },
        h("div", { class: "sp-card-head" }, icon("friends", 40), h("div", {}, h("h3", { class: "sp-h" }, "People who can help near you"), h("p", { class: "sp-p" }, "You don't need the perfect words. Reaching out to any one of these is a good first step."))),
        h("div", { class: "sp-people" }, ...[
          ["house", "A trusted adult", "A parent, aunt or uncle, older cousin, or neighbour who listens without judging."],
          ["book", "A school or college counsellor", "Counsellors and teachers you trust can help with stress, grades, or home worries."],
          ["clinic", "Your nearest clinic", "Nurses and clinical staff can check your health and point you to counselling."],
          ["sprout", "A faith or community leader", "Many people find comfort and practical help through their church, mosque or community group."],
          ["friends", "A friend you trust", "Sometimes saying it out loud to someone your age is enough to feel lighter."],
        ].map(([ic, t, d]) => h("div", { class: "sp-person" }, icon(ic, 38), h("div", {}, h("strong", {}, t), h("span", {}, d)))))),
      h("section", { class: "sp-card tone-lavender" },
        h("div", { class: "sp-card-head" }, icon("chat", 40), h("div", {}, h("h3", { class: "sp-h" }, "Not sure how to start?"), h("p", { class: "sp-p" }, "Here are a few ways to open the conversation. Use them word for word, or make them your own."))),
        h("ul", { class: "sp-says" }, ...[
          "“I've been struggling lately and I'd like to talk to someone.”",
          "“Can I tell you something that's been on my mind? I don't need you to fix it. I just need you to listen.”",
          "“I'm not feeling like myself and I don't know who else to ask.”",
        ].map((t) => h("li", {}, t)))),
      h("section", { class: "sp-card tone-sage" },
        h("div", { class: "sp-card-head" }, icon("heart", 40), h("div", {}, h("h3", { class: "sp-h" }, "Helping a friend"), h("p", { class: "sp-p" }, "If someone you care about is struggling:"))),
        h("ul", { class: "sp-tips" }, ...[
          "Listen first. You don't have to have answers.",
          "Say you're glad they told you, and that you take it seriously.",
          "Don't promise to keep it secret if you think they're in danger. Bringing in a trusted adult is a caring thing to do.",
          "Encourage them to talk to a helpline, counsellor or clinic, and offer to go with them.",
          "Look after yourself too. It's okay to share the load.",
        ].map((t) => h("li", {}, t)))));

    // sketchy hand-drawn filter shared by icons
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    defs.setAttribute("width", "0"); defs.setAttribute("height", "0"); defs.setAttribute("aria-hidden", "true"); defs.style.position = "absolute";
    defs.innerHTML = '<filter id="sp-wobble"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="1.6"/></filter>';

    const root = h("div", { id: "support-root", class: "sp-root" }, defs, hero, seg, inside, outside);
    tab.replaceChildren(root);
    setPanel(S.panel);
  }

  function setPanel(key) {
    S.panel = key;
    document.querySelectorAll("#tab-support .sp-segbtn").forEach((b) => {
      const on = b.dataset.panel === key; b.classList.toggle("is-on", on); b.setAttribute("aria-selected", String(on));
    });
    $("sp-panel-inside") && ($("sp-panel-inside").hidden = key !== "inside");
    $("sp-panel-outside") && ($("sp-panel-outside").hidden = key !== "outside");
  }

  // ---------- mood check-in (private: nothing is saved) ----------
  function buildMood() {
    const out = h("div", { id: "sp-mood-out", class: "sp-mood-out", "aria-live": "polite" });
    const row = h("div", { class: "sp-moods", role: "group", "aria-label": "How are you feeling?" }, ...MOODS.map((m, i) =>
      h("button", { type: "button", class: "sp-mood", "aria-pressed": "false", onclick: (ev) => {
        row.querySelectorAll(".sp-mood").forEach((b) => b.setAttribute("aria-pressed", "false"));
        ev.currentTarget.setAttribute("aria-pressed", "true");
        S.lastMood = m.l;
        out.replaceChildren(h("p", { class: "sp-p" }, m.t), h("div", { class: "sp-actions" }, ...m.a.map((k) => h("button", { type: "button", class: "sp-btn", onclick: () => runAction(k) }, ACTIONS[k]))));
      } }, h("span", { class: "sp-mood-e" }, m.e), h("span", {}, m.l))));
    return h("section", { class: "sp-card tone-peach", id: "sp-mood" },
      h("div", { class: "sp-card-head" }, icon("sparkle", 40), h("div", {}, h("h3", { class: "sp-h" }, "How are you feeling today?"), h("p", { class: "sp-p sp-quiet" }, "Only you see this. Nothing is saved or sent anywhere."))),
      row, out);
  }

  function runAction(k) {
    if (k === "breathe") { setPanel("inside"); scrollTo($("sp-breath")); startBreath(); }
    else if (k === "ground") { setPanel("inside"); scrollTo($("sp-ground")); }
    else if (k === "affirm") { setPanel("inside"); scrollTo($("sp-affirm")); nextAffirm(); }
    else if (k === "journal") { if (typeof window.openDock === "function") window.openDock(); else window.switchTab?.("dock"); }
    else if (k === "team") { setPanel("inside"); scrollTo($("sp-team")); $("sp-msg")?.focus?.({ preventScroll: true }); }
    else if (k === "outside") { setPanel("outside"); scrollTo($("sp-tab-outside")); }
  }

  // ---------- calm corner: breathing, grounding, kind words ----------
  const BR = { timers: [], running: false };
  function stopBreath(msg) {
    BR.timers.forEach(clearTimeout); BR.timers = []; BR.running = false;
    window.breathFeel?.stop();
    const orb = $("sp-orb"), cue = $("sp-cue"), btn = $("sp-breath-btn");
    if (orb) { orb.style.transitionDuration = "0.6s"; orb.style.transform = "scale(0.62)"; }
    if (cue) cue.textContent = msg || "Ready when you are";
    if (btn) btn.textContent = "Start breathing";
  }
  function startBreath() {
    if (BR.running) return;
    BR.running = true;
    const orb = $("sp-orb"), cue = $("sp-cue"), btn = $("sp-breath-btn"), count = $("sp-cycles");
    if (!orb || !cue) return;
    if (btn) btn.textContent = "Stop";
    const phases = [["Breathe in", 4, 1], ["Hold gently", 2, 1], ["Breathe out", 6, 0.62]];
    const TOTAL = 5; let cycle = 0;
    const run = (pi) => {
      if (!BR.running) return;
      if (pi === 0) { cycle++; if (cycle > TOTAL) { stopBreath("Lovely. Notice how you feel now."); window.breathFeel?.finish(); if (count) count.textContent = ""; return; } if (count) count.textContent = `Round ${cycle} of ${TOTAL}`; }
      const [label, secs, scale] = phases[pi];
      window.breathFeel?.phase(["in", "hold", "out"][pi], secs);   // washboard + xylophone, with matching vibration
      orb.style.transitionDuration = `${secs}s`; orb.style.transform = `scale(${scale})`;
      let left = secs; cue.textContent = `${label} · ${left}`;
      const tickT = () => { left--; if (left > 0 && BR.running) { cue.textContent = `${label} · ${left}`; BR.timers.push(setTimeout(tickT, 1000)); } };
      BR.timers.push(setTimeout(tickT, 1000));
      BR.timers.push(setTimeout(() => run((pi + 1) % 3), secs * 1000));
    };
    run(0);
  }

  function nextAffirm() {
    let i; do { i = Math.floor(Math.random() * AFFIRM.length); } while (i === S.lastAffirm && AFFIRM.length > 1);
    S.lastAffirm = i;
    const el = $("sp-affirm-text"); if (el) el.textContent = AFFIRM[i];
  }

  function buildCalm() {
    const orb = h("div", { id: "sp-orb", class: "sp-orb", "aria-hidden": "true" });
    const breath = h("section", { class: "sp-card tone-sky", id: "sp-breath" },
      h("div", { class: "sp-card-head" }, icon("cloudsun", 40), h("div", {}, h("h3", { class: "sp-h" }, "Breathe with me"), h("p", { class: "sp-p" }, "In for 4, hold for 2, out for 6. Five slow rounds."))),
      h("div", { class: "sp-breath-stage" }, h("div", { class: "sp-orb-wrap" }, orb), h("p", { id: "sp-cue", class: "sp-cue", "aria-live": "polite" }, "Ready when you are"), h("p", { id: "sp-cycles", class: "sp-quiet sp-p" }, "")),
      window.breathFeel?.controls() || null,
      h("div", { class: "sp-actions center" }, h("button", { id: "sp-breath-btn", type: "button", class: "sp-btn primary", onclick: () => (BR.running ? stopBreath() : startBreath()) }, "Start breathing")));

    const done = new Set();
    const steps = h("div", { class: "sp-steps" }, ...GROUND.map(([e, n, t], i) =>
      h("button", { type: "button", class: "sp-step", "aria-pressed": "false", onclick: (ev) => {
        const b = ev.currentTarget; const on = !done.has(i); on ? done.add(i) : done.delete(i);
        b.classList.toggle("done", on); b.setAttribute("aria-pressed", String(on));
        const msg = $("sp-ground-done"); if (msg) msg.hidden = done.size < GROUND.length;
      } }, h("span", { class: "sp-step-e" }, e), h("span", {}, h("b", {}, n), " ", t))));
    const ground = h("section", { class: "sp-card tone-sage", id: "sp-ground" },
      h("div", { class: "sp-card-head" }, icon("leaf", 40), h("div", {}, h("h3", { class: "sp-h" }, "Come back to the room"), h("p", { class: "sp-p" }, "When your mind is racing, slowly notice the world around you. Tap each one as you find it."))),
      steps,
      h("p", { id: "sp-ground-done", class: "sp-done", hidden: true }, "Well done. Take one more slow breath and notice how your body feels now."));

    const affirm = h("section", { class: "sp-card tone-lavender", id: "sp-affirm" },
      h("div", { class: "sp-card-head" }, icon("sparkle", 40), h("div", {}, h("h3", { class: "sp-h" }, "A kind word"))),
      h("blockquote", { id: "sp-affirm-text", class: "sp-quote", "aria-live": "polite" }, AFFIRM[0]),
      h("div", { class: "sp-actions" }, h("button", { type: "button", class: "sp-btn", onclick: nextAffirm }, "Another one"),
        h("button", { type: "button", class: "sp-btn ghost", onclick: () => runAction("journal") }, "📓 Open my private journal")));
    S.lastAffirm = 0;
    return h("div", { class: "sp-grid" }, breath, ground, affirm);
  }

  // =========================================================
  // Talk to the Youth Ladder team (internal support)
  // =========================================================
  function timeAgo(iso) {
    const s = Math.max(0, (serverNow() - Date.parse(iso)) / 1000);
    if (s < 90) return "just now"; if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} hr ago`; return `${Math.round(s / 86400)} day(s) ago`;
  }

  let teamCat = "talk";
  function buildTeam() {
    const msg = h("textarea", { id: "sp-msg", class: "sp-input", rows: "4", maxlength: "1000", placeholder: "Write as much or as little as you like. A real person on the team will read this privately.", "aria-label": "Your message to the team" });
    const count = h("span", { class: "sp-quiet" }, "0 / 1000");
    msg.addEventListener("input", () => { count.textContent = `${msg.value.length} / 1000`; });
    const mail = h("input", { id: "sp-mail-ok", type: "checkbox" });
    const status = h("p", { id: "sp-team-status", class: "sp-note", role: "status", "aria-live": "polite" });
    const chips = h("div", { class: "sp-chips", role: "radiogroup", "aria-label": "What is this about?" }, ...CATS.map(([k, e, l]) =>
      h("button", { type: "button", role: "radio", class: "sp-chip" + (k === teamCat ? " is-on" : ""), "aria-checked": String(k === teamCat), "data-cat": k, onclick: () => {
        teamCat = k; chips.querySelectorAll(".sp-chip").forEach((c) => { const on = c.dataset.cat === k; c.classList.toggle("is-on", on); c.setAttribute("aria-checked", String(on)); });
        const u = $("sp-talk-note"); if (u) u.hidden = k !== "talk";
      } }, `${e} ${l}`)));
    const send = h("button", { type: "button", class: "sp-btn primary", onclick: async () => {
      if (!me()) { status.textContent = "Please log in to message the team."; return; }
      if (!sb()) return;
      const text = msg.value.trim();
      if (text.length < 5) { status.textContent = "Please write a little more so we can understand."; return; }
      send.disabled = true; status.textContent = "Sending…";
      const r = await sb().rpc("submit_support_request", { p_category: teamCat, p_message: text, p_contact_ok: !!mail.checked });
      send.disabled = false;
      if (r.error) { status.textContent = friendly(r.error); return; }
      const d = r.data || {};
      if (d.ok) { msg.value = ""; count.textContent = "0 / 1000"; status.textContent = "Thank you for reaching out. Your message has gone to the team privately. You'll see their reply below."; await loadRequests(); }
      else status.textContent = { too_many_open: "You already have 3 open messages. Please wait for a reply first.", too_soon: "Please wait a couple of minutes before sending another message.", not_logged_in: "Please log in to message the team.", bad_message: "Please write between 5 and 1000 characters." }[d.reason] || "Could not send right now.";
    } }, "Send privately");

    return h("section", { class: "sp-card tone-butter", id: "sp-team" },
      h("div", { class: "sp-card-head" }, icon("chat", 40), h("div", {}, h("h3", { class: "sp-h" }, "Talk to the Youth Ladder team"),
        h("p", { class: "sp-p" }, "Send a private message to our moderators and admins. Nobody else on the site can see it."))),
      chips,
      h("p", { id: "sp-talk-note", class: "sp-callout" }, "The team reads messages when they can, which may not be straight away. If you are in danger or need someone right now, please use the ", h("button", { type: "button", class: "sp-link", onclick: () => runAction("outside") }, "outside help"), " tab."),
      msg, h("div", { class: "sp-row" }, count),
      h("label", { class: "sp-check" }, mail, h("span", {}, "It's okay for the team to email me back (they'll only see your email if you tick this).")),
      h("div", { class: "sp-actions" }, send), status,
      h("div", { id: "sp-mine" }));
  }

  async function loadRequests() {
    const box = $("sp-mine"); if (!box) return;
    if (!me() || !sb()) { box.replaceChildren(); return; }
    const r = await sb().from("support_requests").select("id,category,message,status,staff_reply,created_at").order("created_at", { ascending: false }).limit(10);
    if (r.error) { S.requests = []; box.replaceChildren(); return; }
    S.requests = r.data || [];
    if (!S.requests.length) { box.replaceChildren(); return; }
    box.replaceChildren(h("h4", { class: "sp-sub" }, "Your messages"), ...S.requests.map((q) =>
      h("div", { class: "sp-req" },
        h("div", { class: "sp-req-top" }, h("span", { class: "sp-pill " + (q.staff_reply ? "ok" : "wait") }, q.staff_reply ? "Answered" : q.status === "resolved" ? "Closed" : "Waiting"), h("span", { class: "sp-quiet" }, `${CAT_LABEL[q.category] || ""} · ${timeAgo(q.created_at)}`)),
        h("p", { class: "sp-req-msg" }, q.message),
        q.staff_reply ? h("blockquote", { class: "sp-reply" }, h("strong", {}, "From the team: "), q.staff_reply) : null)));
  }

  // ---------- staff inbox ----------
  async function loadInbox() {
    const box = $("sp-inbox"); if (!box) return;
    if (!me() || !isStaff() || !sb()) { box.replaceChildren(); return; }
    const r = await sb().rpc("support_inbox");
    if (r.error) { S.inbox = []; S.inboxErr = friendly(r.error); } else { S.inbox = r.data || []; S.inboxErr = ""; }
    renderInbox();
  }
  function renderInbox() {
    const box = $("sp-inbox"); if (!box) return;
    if (!me() || !isStaff()) { box.replaceChildren(); return; }
    const open = S.inbox.filter((x) => x.status === "open");
    const rows = S.inboxErr ? [h("p", { class: "sp-note" }, S.inboxErr)] : !S.inbox.length ? [h("p", { class: "sp-p sp-quiet" }, "No messages right now. 🌿")]
      : S.inbox.map((q) => {
        const ta = h("textarea", { class: "sp-input", rows: "2", maxlength: "1000", placeholder: "Write a kind, clear reply…", "aria-label": "Reply" }, "");
        ta.value = q.staff_reply || "";
        const send = async (resolve) => {
          const r = await sb().rpc("answer_support_request", { p_id: q.id, p_reply: ta.value, p_resolve: resolve });
          if (r.error) return alert(friendly(r.error)); await loadInbox();
        };
        return h("div", { class: "sp-req" + (q.status === "open" ? " is-open" : "") },
          h("div", { class: "sp-req-top" }, h("span", { class: "sp-pill " + (q.status === "open" ? "wait" : "ok") }, q.status === "open" ? "Open" : "Resolved"),
            h("span", { class: "sp-quiet" }, `${q.member_label} · ${CAT_LABEL[q.category] || q.category} · ${timeAgo(q.created_at)}`)),
          h("p", { class: "sp-req-msg" }, q.message),
          q.contact_email ? h("p", { class: "sp-quiet" }, `They said you may email: ${q.contact_email}`) : null,
          q.status === "open" ? h("div", {}, ta, h("div", { class: "sp-actions" }, h("button", { type: "button", class: "sp-btn primary", onclick: () => send(true) }, "Reply & resolve"), h("button", { type: "button", class: "sp-btn ghost", onclick: () => { ta.value = ""; send(true); } }, "Resolve without reply"))) : (q.staff_reply ? h("blockquote", { class: "sp-reply" }, q.staff_reply) : null));
      });
    box.replaceChildren(h("section", { class: "sp-card tone-lavender" },
      h("div", { class: "sp-card-head" }, icon("bell", 40), h("div", {}, h("h3", { class: "sp-h" }, "Support inbox"), h("p", { class: "sp-p" }, `For moderators, admins and developers · ${open.length} open. Members' identities stay private unless they chose to share an email.`))),
      ...rows));
  }

  // =========================================================
  // BETA: Events (countdown + banner + pop-up calendar)
  // =========================================================
  async function loadBeta() {
    const c = sb(); if (!c || !me()) { S.beta = false; return; }
    const r = await c.from("support_flags").select("enabled").eq("key", "events_beta").maybeSingle();
    if (r.error) { S.beta = false; S.setupMissing = true; } else { S.setupMissing = false; S.beta = r.data?.enabled === true; }
    S.betaChecked = true;
  }
  async function loadEvents() {
    S.events = []; S.eventsErr = "";
    const c = sb(); if (!c || !me() || (!S.beta && !isManager())) return;
    const r = await c.from("support_events").select("id,title,details,starts_at,ends_at,emoji,tone,banner,pinned").order("starts_at", { ascending: true }).limit(80);
    if (r.error) { S.eventsErr = friendly(r.error); return; }
    S.events = r.data || [];
  }

  function pickFocus() {
    const now = serverNow();
    const live = S.events.filter((e) => evMs(e).end >= now).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    return live.find((e) => e.id === S.focusId) || live.find((e) => e.pinned) || live[0] || null;
  }

  function bannerNode(ev) {
    const wrap = h("div", { class: `sp-banner tone-${ev.tone || "sage"}` });
    if (ev.banner && /^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(ev.banner)) {
      const img = h("img", { alt: `${ev.title} banner`, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
      img.addEventListener("error", () => { img.remove(); wrap.classList.add("is-art"); wrap.append(artFor(ev)); });
      img.src = ev.banner; wrap.append(img);
    } else { wrap.classList.add("is-art"); wrap.append(artFor(ev)); }
    return wrap;
  }
  function artFor(ev) {
    return h("div", { class: "sp-banner-art", "aria-hidden": "true" }, icon("sparkle", 34, "sp-float a"), h("span", { class: "sp-banner-emoji" }, ev.emoji || "🌱"), icon("leaf", 34, "sp-float c"));
  }

  const hostVisible = () => { const b = $("sp-events"); return !!b && !b.closest(".app-tab")?.classList.contains("hidden") && !b.closest("#community-feed-section")?.classList.contains("hidden"); };

  // "Add to my private dock" + "Add to my phone calendar" (Apple / Google) for one public event
  function eventAddButtons(ev) {
    const out = [];
    const dc = window.dockCalendar;
    if (dc) out.push(h("button", { type: "button", class: "sp-btn", title: "Saved only inside your encrypted private dock", onclick: () => dc.addPublic(ev) }, "🔒 Add to my private dock"));
    if (dc) {
      const slug = (ev.title || "event").replace(/[^\w-]+/g, "-").slice(0, 40) || "event";
      out.push(h("details", { class: "sp-menu" },
        h("summary", { class: "sp-menu-sum", "aria-label": "Add this event to your phone calendar" }, h("span", { class: "sp-btn" }, "📲 Add to my phone calendar")),
        h("div", { class: "sp-menu-list" },
          h("button", { type: "button", class: "sp-btn", onclick: () => dc.download(dc.publicIcs(ev), `${slug}.ics`) }, "🍎 Apple / Outlook (.ics file)"),
          h("a", { class: "sp-btn", href: dc.publicGoogleUrl(ev), target: "_blank", rel: "noopener noreferrer" }, "🗓️ Google Calendar ↗"),
          h("p", { class: "sp-menu-note" }, "This is a public event, so nothing private is shared. Google opens in a new tab."))));
    }
    return out;
  }

  function renderEvents() {
    const box = $("sp-events"); if (!box) return;
    if (S.tick) { clearInterval(S.tick); S.tick = null; }
    const showCard = me() && (S.beta || isManager());
    if (!showCard) { box.replaceChildren(); return; }
    const ev = pickFocus();
    const upcoming = S.events.filter((e) => evMs(e).end >= serverNow()).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    const preview = !S.beta;
    const head = h("div", { class: "sp-card-head" }, icon("cal", 40), h("div", {}, h("h3", { class: "sp-h" }, "Coming up ", h("span", { class: "sp-beta" }, "BETA")),
      preview ? h("p", { class: "sp-p sp-quiet" }, "Preview: only you can see this while the beta is switched off.") : h("p", { class: "sp-p sp-quiet" }, "Moments to look forward to.")));
    const calBtn = h("button", { type: "button", class: "sp-btn", onclick: (e) => openCalendar(e.currentTarget) }, "📅 Open calendar");
    const addTools = (evt) => eventAddButtons(evt);

    if (S.eventsErr) { box.replaceChildren(h("section", { class: "sp-card tone-lavender" }, head, h("p", { class: "sp-note" }, S.eventsErr))); return; }
    if (!ev) {
      box.replaceChildren(h("section", { class: "sp-card tone-lavender sp-events" }, head,
        h("p", { class: "sp-p" }, isManager() ? "No upcoming events yet. Add the first one in Lead developer tools below." : "Nothing is coming up right now. Check back soon. 🌱"),
        h("div", { class: "sp-actions" }, calBtn)));
      return;
    }

    const units = [["d", "Days"], ["h", "Hours"], ["m", "Min"], ["s", "Sec"]];
    const cd = h("div", { class: "sp-cd", role: "timer", "aria-live": "off" }, ...units.map(([k, l]) => h("div", { class: "sp-cd-unit" }, h("span", { class: "sp-cd-n", "data-u": k }, "0"), h("span", { class: "sp-cd-l" }, l))));
    const status = h("p", { class: "sp-cd-status" });
    const { start, end } = evMs(ev);
    const when = h("p", { class: "sp-p sp-when" }, `${fmtDate(start)} · ${fmtTime(start)} CAT` + (ev.ends_at ? ` – ${dayKey(end) === dayKey(start) ? fmtTime(end) : fmtDate(end) + " " + fmtTime(end)}` : ""));
    const chips = upcoming.length > 1 ? h("div", { class: "sp-chips small", role: "group", "aria-label": "Choose an event to count down to" }, ...upcoming.slice(0, 4).map((e) =>
      h("button", { type: "button", class: "sp-chip" + (e.id === ev.id ? " is-on" : ""), "aria-pressed": String(e.id === ev.id), onclick: () => { S.focusId = e.id; renderEvents(); } }, `${e.emoji || "🌱"} ${e.title.length > 22 ? e.title.slice(0, 21) + "…" : e.title}`))) : null;

    box.replaceChildren(h("section", { class: `sp-card sp-events tone-${ev.tone || "sage"}` }, head,
      h("div", { class: "sp-events-grid" }, bannerNode(ev),
        h("div", { class: "sp-events-info" }, h("h4", { class: "sp-ev-title" }, `${ev.emoji || "🌱"} ${ev.title}`), when, ev.details ? h("p", { class: "sp-p" }, ev.details) : null, cd, status)),
      chips, h("div", { class: "sp-actions" }, calBtn, ...addTools(ev))));

    const tick = () => {
      const now = serverNow(); const diff = start - now;
      const set = (k, v) => { const n = box.querySelector(`[data-u="${k}"]`); if (n) n.textContent = String(v); };
      if (now >= start && now <= end) { ["d", "h", "m", "s"].forEach((k) => set(k, 0)); status.textContent = "It's happening now! 🎉"; cd.setAttribute("aria-label", "Happening now"); return; }
      if (now > end) { clearInterval(S.tick); S.tick = null; S.focusId = null; renderEvents(); return; }
      const t = Math.floor(diff / 1000); const d = Math.floor(t / 86400), hr = Math.floor((t % 86400) / 3600), mi = Math.floor((t % 3600) / 60), se = t % 60;
      set("d", d); set("h", pad(hr)); set("m", pad(mi)); set("s", pad(se)); status.textContent = "";
      if (se === 0 || !cd.getAttribute("aria-label")) cd.setAttribute("aria-label", `${d} days, ${hr} hours and ${mi} minutes to go`);
    };
    tick();
    S.tick = setInterval(() => { if (!hostVisible()) return; tick(); }, 1000);
  }

  // ---------- pop-up calendar ----------
  function openCalendar(opener) {
    const nowP = catParts(serverNow());
    S.cal = S.cal || { y: nowP.y, m: nowP.m, sel: null };
    const back = h("div", { class: "sp-modal-back", role: "presentation" });
    const dialog = h("div", { class: "sp-modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "sp-cal-title", tabindex: "-1" });
    back.append(dialog);
    const close = () => { document.removeEventListener("keydown", onKey, true); back.remove(); opener?.focus?.(); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    document.addEventListener("keydown", onKey, true);

    const draw = () => {
      const { y, m } = S.cal; const first = new Date(Date.UTC(y, m, 1)); const lead = (first.getUTCDay() + 6) % 7; const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const today = dayKey(serverNow());
      const onDay = (key) => { const s = dayStartMs(key), e = s + 86400e3; return S.events.filter((ev) => { const { start, end } = evMs(ev); return start < e && (ev.ends_at ? end : start) >= s; }); };
      const cells = [...DOW.map((d) => h("span", { class: "sp-dow" }, d)), ...Array.from({ length: lead }, () => h("span", { class: "sp-day empty" }))];
      for (let d = 1; d <= dim; d++) {
        const key = `${y}-${pad(m + 1)}-${pad(d)}`; const evs = onDay(key);
        cells.push(h("button", { type: "button", class: "sp-day" + (key === today ? " today" : "") + (S.cal.sel === key ? " sel" : "") + (evs.length ? " has" : ""), "aria-label": `${d} ${MONTHS[m]}${evs.length ? `, ${evs.length} event${evs.length > 1 ? "s" : ""}` : ""}`, "aria-pressed": String(S.cal.sel === key),
          onclick: () => { S.cal.sel = S.cal.sel === key ? null : key; draw(); } },
        h("span", {}, d), evs.length ? h("span", { class: "sp-dots" }, ...evs.slice(0, 3).map((ev) => h("i", { class: `tone-${ev.tone || "sage"}` }))) : null));
      }
      const listFor = S.cal.sel ? onDay(S.cal.sel) : S.events.filter((ev) => evMs(ev).end >= serverNow()).slice(0, 5);
      const label = S.cal.sel ? `On ${fmtDate(dayStartMs(S.cal.sel) + 3600e3)}` : "Coming up";
      dialog.replaceChildren(
        h("div", { class: "sp-modal-head" }, h("h3", { id: "sp-cal-title", class: "sp-h" }, "📅 Calendar"), h("button", { type: "button", class: "sp-x", "aria-label": "Close calendar", onclick: close }, "×")),
        h("div", { class: "sp-cal-nav" },
          h("button", { type: "button", class: "sp-btn small", "aria-label": "Previous month", onclick: () => { S.cal.m--; if (S.cal.m < 0) { S.cal.m = 11; S.cal.y--; } draw(); } }, "‹"),
          h("strong", { class: "sp-cal-month" }, `${MONTHS[m]} ${y}`),
          h("button", { type: "button", class: "sp-btn small", "aria-label": "Next month", onclick: () => { S.cal.m++; if (S.cal.m > 11) { S.cal.m = 0; S.cal.y++; } draw(); } }, "›")),
        h("div", { class: "sp-cal-grid" }, cells),
        h("div", { class: "sp-actions" }, h("button", { type: "button", class: "sp-btn small ghost", onclick: () => { const p = catParts(serverNow()); S.cal = { y: p.y, m: p.m, sel: null }; draw(); } }, "Today")),
        h("h4", { class: "sp-sub" }, label),
        listFor.length ? h("ul", { class: "sp-evlist" }, ...listFor.map((ev) => { const { start } = evMs(ev); return h("li", { class: `tone-${ev.tone || "sage"}` },
          h("span", { class: "sp-evlist-e" }, ev.emoji || "🌱"), h("span", {}, h("strong", {}, ev.title), h("small", {}, `${fmtDate(start)} · ${fmtTime(start)} CAT`),
            h("span", { class: "sp-evlist-links" },
              h("button", { type: "button", class: "sp-link", onclick: () => { S.focusId = ev.id; renderEvents(); close(); } }, "Count down to this"),
              window.dockCalendar ? h("button", { type: "button", class: "sp-link", onclick: async () => { close(); await window.dockCalendar.addPublic(ev); } }, "🔒 Add to my private dock") : null)));
        })) : h("p", { class: "sp-p sp-quiet" }, S.cal.sel ? "Nothing planned this day." : "No upcoming events yet."));
    };
    draw(); document.body.append(back); dialog.focus();
  }

  // ---------- lead developer tools ----------
  function toneSwatches(current, onPick) {
    return h("div", { class: "sp-tones", role: "radiogroup", "aria-label": "Colour" }, ...["sage", "peach", "sky", "lavender", "butter", "rose"].map((t) =>
      h("button", { type: "button", role: "radio", "aria-checked": String(t === current), "aria-label": t, class: `sp-tone tone-${t}` + (t === current ? " is-on" : ""), onclick: () => onPick(t) })));
  }
  async function compressBanner(file) {
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) throw new Error("Please choose a PNG, JPG or WebP image.");
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Could not read that image.")); i.src = url; });
      const sc = Math.min(1, 720 / img.width); const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(img.width * sc)); c.height = Math.max(1, Math.round(img.height * sc));
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      let q = 0.78, out = c.toDataURL("image/jpeg", q);
      while (out.length > 180000 && q > 0.35) { q -= 0.1; out = c.toDataURL("image/jpeg", q); }
      if (out.length > 200000) throw new Error("That image is too detailed. Try a smaller or simpler one.");
      return out;
    } finally { URL.revokeObjectURL(url); }
  }

  function renderLead() {
    const box = $("sp-lead"); if (!box) return;
    if (!me() || !isManager()) { box.replaceChildren(); return; }
    const c = sb();
    const ed = S.editing || { id: null, title: "", details: "", starts: "", ends: "", emoji: "🌱", tone: "sage", banner: "", pinned: false };
    const msg = h("p", { class: "sp-note", role: "status", "aria-live": "polite" });
    const setBeta = async (on) => {
      msg.textContent = "Saving…"; const r = await c.rpc("set_support_events_beta", { p_enabled: on });
      if (r.error) { msg.textContent = friendly(r.error); return; }
      await refreshAll(true);
    };
    const toggle = h("div", { class: "sp-toggle-row" },
      h("div", {}, h("strong", {}, "Events countdown & calendar ", h("span", { class: "sp-beta" }, "BETA")), h("p", { class: "sp-p sp-quiet" }, S.beta ? "On: everyone sees the countdown, banner and calendar at the top of the Community page." : "Off: members can't see it. You can still prepare events and preview them on the Community page.")),
      h("div", { class: "sp-onoff", role: "group", "aria-label": "Events beta" }, ...[[true, "On"], [false, "Off"]].map(([v, l]) => h("button", { type: "button", class: "sp-onbtn" + (S.beta === v ? " on" : ""), "aria-pressed": String(S.beta === v), onclick: () => setBeta(v) }, l))));

    const title = h("input", { class: "sp-input", type: "text", maxlength: "80", placeholder: "Event name, e.g. Youth Day Gathering", "aria-label": "Event name", value: ed.title });
    const details = h("textarea", { class: "sp-input", rows: "2", maxlength: "400", placeholder: "A line or two about it (optional)", "aria-label": "Details" }); details.value = ed.details;
    const starts = h("input", { class: "sp-input", type: "datetime-local", "aria-label": "Starts (Zambia time)", value: ed.starts });
    const ends = h("input", { class: "sp-input", type: "datetime-local", "aria-label": "Ends (optional, Zambia time)", value: ed.ends });
    const emoji = h("input", { class: "sp-input narrow", type: "text", maxlength: "8", "aria-label": "Emoji", value: ed.emoji });
    const pinned = h("input", { type: "checkbox", checked: !!ed.pinned });
    let tone = ed.tone, banner = ed.banner;
    const bannerHost = h("div", { class: "sp-banner-edit" });
    const paintBanner = () => bannerHost.replaceChildren(bannerNode({ title: title.value || "Event", emoji: emoji.value, tone, banner }));
    const toneHost = h("div", {}); const paintTone = () => toneHost.replaceChildren(toneSwatches(tone, (t) => { tone = t; paintTone(); paintBanner(); }));
    paintTone(); paintBanner();
    const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", id: "sp-banner-file", class: "sp-file", "aria-label": "Upload banner image", onchange: async () => {
      const f = file.files?.[0]; if (!f) return;
      try { msg.textContent = "Preparing image…"; banner = await compressBanner(f); msg.textContent = "Banner ready."; paintBanner(); } catch (e) { msg.textContent = e.message; }
    } });
    const url = h("input", { class: "sp-input", type: "url", placeholder: "…or paste an image link (https://…)", "aria-label": "Banner image link", value: banner.startsWith("https://") ? banner : "" });
    url.addEventListener("change", () => { const v = url.value.trim(); if (!v) return; if (!/^https:\/\//i.test(v)) { msg.textContent = "Image links must start with https://"; return; } banner = v; paintBanner(); });
    title.addEventListener("input", paintBanner); emoji.addEventListener("change", paintBanner);

    const save = h("button", { type: "button", class: "sp-btn primary", onclick: async () => {
      const s = fromInput(starts.value), e = ends.value ? fromInput(ends.value) : null;
      if (!title.value.trim()) { msg.textContent = "Please give the event a name."; return; }
      if (!Number.isFinite(s)) { msg.textContent = "Please choose a start date and time."; return; }
      if (e != null && (!Number.isFinite(e) || e < s)) { msg.textContent = "The end must be after the start."; return; }
      msg.textContent = "Saving…";
      const r = await c.rpc("save_support_event", { p_id: ed.id, p_title: title.value.trim(), p_details: details.value.trim(), p_starts_at: new Date(s).toISOString(), p_ends_at: e == null ? null : new Date(e).toISOString(), p_emoji: emoji.value.trim() || "🌱", p_tone: tone, p_banner: banner || null, p_pinned: !!pinned.checked });
      if (r.error) { msg.textContent = friendly(r.error); return; }
      S.editing = null; S.focusId = null; await refreshAll(true);
    } }, ed.id ? "Save changes" : "Add event");

    const list = S.events.length ? h("ul", { class: "sp-evlist manage" }, ...S.events.map((ev) => { const { start } = evMs(ev); return h("li", { class: `tone-${ev.tone || "sage"}` },
      h("span", { class: "sp-evlist-e" }, ev.emoji || "🌱"), h("span", {}, h("strong", {}, ev.title, ev.pinned ? " 📌" : ""), h("small", {}, `${fmtDate(start)} · ${fmtTime(start)} CAT`)),
      h("span", { class: "sp-evlist-act" },
        h("button", { type: "button", class: "sp-btn small", onclick: () => { S.editing = { id: ev.id, title: ev.title, details: ev.details || "", starts: toInput(start), ends: ev.ends_at ? toInput(Date.parse(ev.ends_at)) : "", emoji: ev.emoji, tone: ev.tone, banner: ev.banner || "", pinned: ev.pinned }; renderLead(); scrollTo($("sp-lead")); } }, "Edit"),
        h("button", { type: "button", class: "sp-btn small ghost", "aria-label": `Delete ${ev.title}`, onclick: async () => { if (!confirm(`Delete “${ev.title}”?`)) return; const r = await c.rpc("delete_support_event", { p_id: ev.id }); if (r.error) { msg.textContent = friendly(r.error); return; } await refreshAll(true); } }, "Delete"))); })) : h("p", { class: "sp-p sp-quiet" }, "No events yet.");

    box.replaceChildren(h("section", { class: "sp-card tone-lavender", id: "sp-lead-card" },
      h("div", { class: "sp-card-head" }, icon("bell", 40), h("div", {}, h("h3", { class: "sp-h" }, "Lead developer tools"), h("p", { class: "sp-p" }, "Only the head developer and lead developers see this."))),
      S.setupMissing ? h("p", { class: "sp-note" }, "The support tables are not set up yet. Run support-page.sql in Supabase, then reload.") : null,
      toggle, window.ylzReact?.panel(c),
      h("h4", { class: "sp-sub" }, ed.id ? "Edit event" : "Add an event"),
      h("p", { class: "sp-p sp-quiet" }, "Times are Zambia time (CAT). The countdown is the same for everyone, wherever they are."),
      h("div", { class: "sp-form" }, title, details,
        h("div", { class: "sp-two" }, h("label", {}, h("span", { class: "sp-quiet" }, "Starts"), starts), h("label", {}, h("span", { class: "sp-quiet" }, "Ends (optional)"), ends)),
        h("div", { class: "sp-two" }, h("label", {}, h("span", { class: "sp-quiet" }, "Emoji"), emoji), h("label", { class: "sp-check" }, pinned, h("span", {}, "Show this one in the countdown"))),
        h("div", {}, h("span", { class: "sp-quiet" }, "Colour"), toneHost),
        h("div", {}, h("span", { class: "sp-quiet" }, "Banner shown beside the countdown"), bannerHost,
          h("div", { class: "sp-actions" }, h("label", { class: "sp-btn small", for: "sp-banner-file" }, "🖼️ Upload banner"), file, h("button", { type: "button", class: "sp-btn small ghost", onclick: () => { banner = ""; url.value = ""; paintBanner(); } }, "Remove banner")), url),
        h("div", { class: "sp-actions" }, save, ed.id ? h("button", { type: "button", class: "sp-btn ghost", onclick: () => { S.editing = null; renderLead(); } }, "Cancel") : null)),
      msg, h("h4", { class: "sp-sub" }, "All events"), list));
  }

  // =========================================================
  // orchestration
  // =========================================================
  // The countdown / banner / calendar sit on the Community page, so they load there (and on Support for leads).
  async function refreshEvents() {
    await loadBeta(); await loadEvents(); renderEvents(); renderLead();
  }
  async function refreshAll(force = false) {
    build();
    if (!force && Date.now() - S.loadedAt < 15000) return;
    S.loadedAt = Date.now();
    await loadBeta(); await loadEvents();
    renderEvents(); renderLead();
    await Promise.all([loadRequests(), loadInbox()]);
  }

  function init() {
    build();
    // close the phone-calendar dropdown when clicking elsewhere or pressing Escape
    document.addEventListener("click", (e) => { document.querySelectorAll("details.sp-menu[open]").forEach((d) => { if (!d.contains(e.target)) d.removeAttribute("open"); }); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelectorAll("details.sp-menu[open]").forEach((d) => { d.removeAttribute("open"); d.querySelector("summary")?.focus(); }); });
    document.addEventListener("app:tab", (e) => {
      const tab = e.detail?.tab;
      if (tab === "support") refreshAll(true);
      else { stopBreath(); if (tab === "feed") refreshEvents(); }
    });
    // Re-check after login state changes (profile arrives after the first paint).
    let lastUid = null;
    setInterval(() => {
      const uid = me()?.id || null;
      if (uid !== lastUid) { lastUid = uid; S.loadedAt = 0; if (uid) { if (!$("tab-support")?.classList.contains("hidden")) refreshAll(true); else refreshEvents(); } else { S.beta = false; S.events = []; renderEvents(); renderLead(); renderInbox(); } }
    }, 1500);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  window.supportPage = { refresh: () => refreshAll(true), startBreath, stopBreath };
})();
