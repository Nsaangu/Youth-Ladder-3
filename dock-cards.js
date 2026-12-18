// ============================================================
// Youth Ladder Zambia: dock-cards.js
// "Old entries" as floating cards (opened from the Private Journal).
//
//  * One pile of cards per DATE. Swipe the pile left / right (like Reigns) to move to
//    an older / newer date. The next date waits underneath while you drag.
//  * Several entries written on the same date sit in a stack.
//      single tap  -> the top card rises (and the cards underneath fan out their tabs)
//      double tap  -> the top card goes to the back, the one below rises to the top
//  * On a phone the cards fill almost the whole screen.
//  * Sound: cards brushing against each other (window.fx.cardBrush, respects the mute button).
//
// dock.js hands this module a snapshot of the entries: window.dockCards.open({deck, ...}).
// Nothing here stores or sends anything.
// ============================================================
(() => {
  "use strict";

  const reduced = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sfx = (kind, speed) => { try { window.fx?.cardBrush?.(kind, speed); } catch { /* sound is optional */ } };
  const buzz = (ms = 6) => { try { navigator.vibrate?.(ms); } catch { /* optional */ } };
  const HINT_KEY = "ylz-cards-hint";

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }
  const btn = (cls, text, label, onclick) => {
    const b = el("button", cls, text); b.type = "button";
    if (label) { b.setAttribute("aria-label", label); }
    if (onclick) b.addEventListener("click", onclick);
    return b;
  };
  const parts = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  const weekday = (k) => parts(k).toLocaleDateString(undefined, { weekday: "long" });
  const longDate = (k) => parts(k).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  const shortDate = (k) => parts(k).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const hhmm = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

  let V = null;     // the open viewer (null when closed)

  // ---------- one card ----------
  function buildCard(day, entry, n, total) {
    const isMood = entry.slot < 0;
    const c = el("article", `dcv-card tone-${n % 4}`);
    c.dataset.id = entry.id;
    c.setAttribute("aria-label", `${weekday(day.date)} ${longDate(day.date)}${total > 1 ? `, entry ${n + 1} of ${total}` : ""}`);
    const head = el("header", "dcv-head");
    head.append(el("div", "dcv-wd", weekday(day.date) + (day.date === V.today ? " · Today" : "")), el("div", "dcv-dt", longDate(day.date)));
    if (day.moods.length) head.append(el("div", "dcv-moods", ...day.moods.map((m) => el("span", "dcv-mood", m))));
    const label = total > 1 ? `Entry ${n + 1} of ${total}${entry.t ? " · " + hhmm(entry.t) : ""}` : (entry.t ? hhmm(entry.t) : "");
    const body = el("div", "dcv-body");
    if (label) body.append(el("div", "dcv-meta", label));
    if (isMood) body.append(el("p", "dcv-text dcv-quiet", "You ranked this day with emojis. There's no written note."));
    if (entry.text && entry.text.trim()) body.append(el("p", "dcv-text", entry.text));
    if (entry.strokes && entry.strokes.length) {
      const cv = el("canvas", "dcv-sketch"); cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Pencil drawing from this entry");
      body.append(cv);
      requestAnimationFrame(() => { try { V?.paint?.(cv, entry.strokes, { maxH: 420 }); } catch { /* ignore */ } });
    }
    const foot = el("footer", "dcv-foot");
    foot.append(btn("dcv-edit", isMood ? "✏️ Open this day" : "✏️ Edit this entry", `Edit this entry from ${longDate(day.date)}`, () => { const o = V; close(); o?.onEdit?.(day.date, Math.max(0, entry.slot)); }));
    const tab = el("button", "dcv-tab", label || `Entry ${n + 1}`); tab.type = "button"; tab.setAttribute("aria-label", `Bring ${label || "entry " + (n + 1)} to the top`);
    tab.addEventListener("click", (e) => { e.stopPropagation(); bringToTop(day.date, entry.id); });
    c.append(el("div", "dcv-tape"), head, body, foot, tab);
    return c;
  }

  function entriesOf(day) {
    return day.entries.length ? day.entries : [{ id: "mood", slot: -1, t: "", text: "", strokes: [] }];
  }
  function orderOf(day) {
    if (!V.orders.has(day.date)) V.orders.set(day.date, entriesOf(day).map((e) => e.id).reverse());   // latest entry on top
    return V.orders.get(day.date);
  }

  // Positions every card of one pile: top card + a few visible edges beneath it.
  function layout(deck, day, raised) {
    const ord = orderOf(day), cards = new Map([...deck.children].map((c) => [c.dataset.id, c]));
    ord.forEach((id, k) => {
      const c = cards.get(id); if (!c) return;
      const depth = Math.min(k, 3), side = k % 2 ? 1 : -1;
      const dy = k === 0 ? (raised ? -V.rise : 0) : (raised ? k * 34 - V.rise * 0.4 : k * 9);
      const rot = reduced() || k === 0 ? 0 : side * (raised ? depth * 1.1 : depth * 1.7);
      const sc = k === 0 ? (raised ? 1.025 : 1) : 1 - depth * 0.035;
      c.style.transform = `translate(0, ${dy}px) rotate(${rot}deg) scale(${sc})`;
      c.style.zIndex = String(50 - k);
      c.style.opacity = k > 3 ? "0" : "1";
      c.classList.toggle("is-top", k === 0);
      c.classList.toggle("is-raised", k === 0 && raised);
      c.classList.toggle("is-under", k > 0);
      c.classList.toggle("show-tab", raised && k > 0 && k <= 3);
      c.setAttribute("aria-hidden", k === 0 ? "false" : "true");
      const tb = c.querySelector(".dcv-tab"); if (tb) tb.tabIndex = raised && k > 0 && k <= 3 ? 0 : -1;
    });
    deck.setAttribute("aria-label", `${entriesOf(day).length} ${entriesOf(day).length === 1 ? "entry" : "entries"} on ${longDate(day.date)}`);
  }

  function buildDeck(i) {
    const day = V.deck[i];
    const deck = el("div", "dcv-deck"); deck.dataset.date = day.date;
    const list = entriesOf(day);
    // cards are created in entry order (Entry 1 first) so numbering stays stable while the stack is shuffled
    list.forEach((e, ix) => deck.append(buildCard(day, e, ix, list.length)));
    layout(deck, day, false);
    return deck;
  }

  // ---------- actions ----------
  function curDay() { return V.deck[V.idx]; }
  function relayout(deck) { layout(deck || V.cur, curDay(), V.raised); }

  function toggleRaised() {
    if (V.busy) return;
    V.raised = !V.raised; relayout(); sfx(V.raised ? "lift" : "settle"); announce();
  }
  function bringToTop(date, id) {
    if (V.busy || curDay().date !== date) return;
    const ord = orderOf(curDay()), at = ord.indexOf(id); if (at <= 0) return;
    ord.splice(at, 1); ord.unshift(id); V.raised = true; relayout(); sfx("shuffle"); buzz(); announce();
  }
  async function cycle() {
    if (V.busy) return;
    const day = curDay(), ord = orderOf(day);
    if (ord.length < 2) { nudge(); return; }
    V.busy = true;
    const topEl = V.cur.querySelector(`[data-id="${CSS.escape(ord[0])}"]`);
    sfx("shuffle"); buzz();
    topEl?.classList.add("is-leaving");
    await wait(reduced() ? 0 : 210);
    ord.push(ord.shift());                    // the top card goes to the back
    V.raised = true;                          // the card that was right below rises to the top
    topEl?.classList.remove("is-leaving");
    relayout();
    announce();
    await wait(reduced() ? 0 : 280);
    V.busy = false;
  }
  function nudge() {   // only one card on this date: a little wiggle instead
    const top = V.cur.querySelector(".is-top"); if (!top || reduced()) { sfx("settle"); return; }
    top.classList.remove("is-nudge"); void top.offsetWidth; top.classList.add("is-nudge"); sfx("settle");
  }

  function announce() {
    const day = curDay(), ord = orderOf(day), list = entriesOf(day);
    const topId = ord[0], n = list.findIndex((e) => e.id === topId) + 1;
    V.status.textContent = `${weekday(day.date)} ${longDate(day.date)}. Day ${V.idx + 1} of ${V.deck.length}.${list.length > 1 ? ` Showing entry ${n} of ${list.length}.` : ""}${V.raised ? " Card lifted." : ""}`;
    V.counter.textContent = `${shortDate(day.date)} · ${V.idx + 1} / ${V.deck.length}`;
    V.older.disabled = V.idx >= V.deck.length - 1;
    V.newer.disabled = V.idx <= 0;
    V.shuffle.style.visibility = list.length < 2 ? "hidden" : "visible";
  }

  // ---------- moving between dates ----------
  function neighborIndex(dir) { const i = V.idx + dir; return i >= 0 && i < V.deck.length ? i : -1; }   // dir +1 = older, -1 = newer

  function showUnder(dir) {
    V.underSide = dir; V.under.replaceChildren();
    const i = neighborIndex(dir);
    V.underDeck = null;
    if (i < 0) return;
    V.underDeck = buildDeck(i); V.underDeck.dataset.idx = String(i);
    V.under.append(V.underDeck);
  }
  function setLabels(dx, W) {
    const p = clamp(Math.abs(dx) / (W * 0.45), 0, 1);
    const dir = dx < 0 ? 1 : -1, i = neighborIndex(dir);
    V.labL.style.opacity = dx < 0 ? String(p) : "0";
    V.labR.style.opacity = dx > 0 ? String(p) : "0";
    const txt = i < 0 ? (dir === 1 ? "✨ That's your first entry" : "✨ That's your newest entry") : (dir === 1 ? `◀ Older · ${shortDate(V.deck[i].date)}` : `Newer · ${shortDate(V.deck[i].date)} ▶`);
    (dx < 0 ? V.labL : V.labR).textContent = txt;
  }
  function resetDrag(animated) {
    V.wrap.style.transition = animated ? "transform .3s cubic-bezier(.2,.9,.3,1.2)" : "none";
    V.wrap.style.transform = ""; V.labL.style.opacity = V.labR.style.opacity = "0";
    if (V.underDeck) { V.under.style.transition = animated ? "transform .3s ease, opacity .3s" : "none"; V.under.style.transform = "scale(.92)"; V.under.style.opacity = "0"; }
  }

  async function goTo(dir, speed = 1) {       // dir +1 = older (swipe left), -1 = newer (swipe right)
    const i = neighborIndex(dir);
    if (V.busy) return;
    if (i < 0) { sfx("settle"); resetDrag(true); return; }
    V.busy = true;
    if (!V.underDeck || V.underSide !== dir) showUnder(dir);
    const W = V.area.clientWidth;
    sfx("swipe", speed); buzz();
    const sign = dir === 1 ? -1 : 1;                              // swipe left reveals the older day
    const ms = reduced() ? 0 : 260;
    void V.under.offsetWidth;                                     // make sure the "coming forward" animation starts from the resting pose
    V.wrap.style.transition = `transform ${ms}ms cubic-bezier(.5,0,.9,.6), opacity ${ms}ms`;
    V.wrap.style.transform = `translateX(${sign * W * 1.3}px) rotate(${sign * 24}deg)`;
    V.wrap.style.opacity = "0.2";
    V.under.style.transition = `transform ${ms}ms ease-out, opacity ${ms}ms`; V.under.style.transform = "scale(1)"; V.under.style.opacity = "1";
    await wait(ms + 10);
    // the deck that was waiting underneath becomes the current one (no rebuild, no flicker)
    const promoted = V.underDeck;
    V.idx = i; V.raised = false; V.cur = promoted;
    V.wrap.replaceChildren(promoted); V.under.replaceChildren(); V.underDeck = null;
    V.wrap.style.transition = "none"; V.wrap.style.transform = ""; V.wrap.style.opacity = "1";
    V.under.style.transition = "none"; V.under.style.transform = "scale(.92)"; V.under.style.opacity = "0";
    relayout(promoted);
    promoted.classList.remove("dcv-enter"); void promoted.offsetWidth; promoted.classList.add("dcv-enter");
    announce(); V.busy = false;
  }

  // ---------- touch / mouse ----------
  function onDown(e) {
    if (V.busy || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (e.target.closest("button, a, input, textarea")) return;       // let real buttons do their own thing
    V.drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, dx: 0, mode: null, samples: [{ t: e.timeStamp, x: e.clientX }] };
  }
  function onMove(e) {
    const D = V.drag; if (!D || e.pointerId !== D.id) return;
    const dx = e.clientX - D.x0, dy = e.clientY - D.y0;
    if (!D.mode) {
      if (Math.abs(dx) > 9 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        D.mode = "swipe";
        try { V.wrap.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        V.wrap.style.transition = "none"; V.under.style.transition = "none";
        showUnder(dx < 0 ? 1 : -1);
      } else if (Math.abs(dy) > 12) { D.mode = "scroll"; return; }
      else return;
    }
    if (D.mode !== "swipe") return;
    e.preventDefault();
    const W = V.area.clientWidth, side = dx < 0 ? 1 : -1;
    if (V.underSide !== side && Math.abs(dx) > 14) showUnder(side);
    D.dx = dx; D.samples.push({ t: e.timeStamp, x: e.clientX }); if (D.samples.length > 6) D.samples.shift();
    const hasNext = neighborIndex(side) >= 0, eff = hasNext ? dx : dx * 0.3;         // rubber band at the ends
    const rot = reduced() ? 0 : eff / 18;
    V.wrap.style.transform = `translateX(${eff}px) rotate(${rot}deg)`;
    const p = hasNext ? clamp(Math.abs(dx) / (W * 0.5), 0, 1) : 0;
    V.under.style.transform = `scale(${0.92 + 0.08 * p})`; V.under.style.opacity = String(0.35 + 0.65 * p);
    setLabels(dx, W);
  }
  function onUp(e) {
    const D = V.drag; if (!D || e.pointerId !== D.id) return;
    V.drag = null;
    const W = V.area.clientWidth;
    if (D.mode === "swipe") {
      try { V.wrap.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      const a = D.samples[0], b = D.samples[D.samples.length - 1];
      const vx = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;                    // px per ms
      const far = Math.abs(D.dx) > W * 0.26, flick = Math.abs(vx) > 0.5 && Math.abs(D.dx) > 32;
      if (far || flick) goTo(D.dx < 0 ? 1 : -1, Math.min(2.5, Math.abs(vx) * 1.6 + 0.4));
      else { resetDrag(true); }
      return;
    }
    if (D.mode === "scroll") return;
    // a tap
    if (Math.abs(e.clientX - D.x0) < 10 && Math.abs(e.clientY - D.y0) < 10 && e.timeStamp - D.t0 < 450) onTap();
  }
  function onCancel(e) { const D = V.drag; if (!D || e.pointerId !== D.id) return; V.drag = null; if (D.mode === "swipe") resetDrag(true); }

  // single tap = lift / lower   double tap = top card to the back
  function onTap() {
    const now = performance.now();
    if (V.pendingTap && now - V.lastTap < 300) { clearTimeout(V.pendingTap); V.pendingTap = 0; V.lastTap = 0; cycle(); return; }
    V.lastTap = now;
    V.pendingTap = setTimeout(() => { V.pendingTap = 0; toggleRaised(); }, 250);
  }

  function onKey(e) {
    if (!V) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === "Tab") {      // keep focus inside the pop-up
      const f = [...V.dlg.querySelectorAll("button:not([disabled]):not([tabindex='-1']):not([hidden]), [tabindex='0']")].filter((x) => x.offsetParent !== null || x === V.dlg);
      if (!f.length) return; const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.target.closest?.("textarea, input")) return;
    if (e.key === "ArrowLeft") { e.preventDefault(); goTo(1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); goTo(-1); }
    else if ((e.key === "Enter" || e.key === " ") && document.activeElement === V.wrap) { e.preventDefault(); toggleRaised(); }
    else if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); cycle(); }
  }

  // ---------- open / close ----------
  function open(o) {
    close();
    const deck = Array.isArray(o?.deck) ? o.deck.filter((d) => d && d.date) : [];
    if (!deck.length) return;
    const start = Math.max(0, deck.findIndex((d) => d.date === o.start));
    V = { deck, idx: start, orders: new Map(), raised: false, busy: false, drag: null, today: o.isToday || "", paint: o.paint, onEdit: o.onEdit, opener: document.activeElement, pendingTap: 0, lastTap: 0, underSide: 0, underDeck: null, rise: 18 };

    const back = el("div", "dcv-back"); back.setAttribute("role", "presentation");
    const dlg = el("div", "dcv-dialog"); dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-modal", "true"); dlg.setAttribute("aria-label", "Old journal entries as cards"); dlg.tabIndex = -1;
    const top = el("div", "dcv-top");
    const closeBtn = btn("dcv-ic dcv-close", "✕", "Close old entries", () => close());
    V.counter = el("div", "dcv-counter");
    V.older = btn("dcv-ic", "◀", "Older day", () => goTo(1));
    V.newer = btn("dcv-ic", "▶", "Newer day", () => goTo(-1));
    V.shuffle = btn("dcv-ic dcv-shuffle", "🔀", "Send the top card to the back (next card)", () => cycle());
    top.append(closeBtn, V.older, V.counter, V.newer, V.shuffle);
    if (deck.some((d) => d.entries.length > 1)) dlg.classList.add("has-stack");   // leave room under the cards for the fanned tabs
    V.status = el("div", "dcv-sr"); V.status.setAttribute("role", "status"); V.status.setAttribute("aria-live", "polite");

    V.area = el("div", "dcv-area");
    V.under = el("div", "dcv-underwrap"); V.under.style.transform = "scale(.92)"; V.under.style.opacity = "0";
    V.wrap = el("div", "dcv-deckwrap"); V.wrap.tabIndex = 0; V.wrap.setAttribute("role", "group"); V.wrap.setAttribute("aria-roledescription", "stack of journal cards");
    V.labL = el("div", "dcv-lab left"); V.labR = el("div", "dcv-lab right");
    V.area.append(V.under, V.wrap, V.labL, V.labR);

    V.cur = buildDeck(V.idx); V.wrap.append(V.cur);

    const seen = Number(localStorage.getItem(HINT_KEY) || 0);
    const hint = el("p", "dcv-hint", "Swipe ◀ ▶ for other days · tap to lift · double-tap = next card");
    if (seen >= 3) hint.classList.add("is-quiet");
    try { localStorage.setItem(HINT_KEY, String(seen + 1)); } catch { /* private mode */ }

    dlg.append(top, hint, V.area, V.status);
    back.append(dlg); document.body.append(back); document.documentElement.classList.add("dcv-lock");
    V.back = back; V.dlg = dlg;

    V.wrap.addEventListener("pointerdown", onDown); V.wrap.addEventListener("pointermove", onMove);
    V.wrap.addEventListener("pointerup", onUp); V.wrap.addEventListener("pointercancel", onCancel);
    back.addEventListener("pointerdown", (e) => { if (e.target === back) close(); });
    document.addEventListener("keydown", onKey, true);
    V.onLock = () => close(); document.addEventListener("dock:locked", V.onLock);

    announce(); sfx("shuffle");
    V.wrap.focus({ preventScroll: true });
  }
  function close() {
    if (!V) return;
    const o = V; V = null;
    clearTimeout(o.pendingTap);
    document.removeEventListener("keydown", onKey, true); document.removeEventListener("dock:locked", o.onLock);
    document.documentElement.classList.remove("dcv-lock");
    o.back?.remove();
    try { o.opener?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
  }

  window.dockCards = { open, close, isOpen: () => !!V, __test: { get: () => V } };
})();
