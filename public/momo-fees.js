// ============================================================
// Youth Ladder Zambia: momo-fees.js
// Mobile money SEND charges for Airtel Money, MTN MoMo and Zamtel Kwacha.
//  * Developers type each network's charge table once (Developer tab > "Mobile money send charges").
//  * In My Money, "I sent mobile money" only asks how much was sent and which network;
//    the network charge is worked out from these tables and saved as its own entry.
// The tables are stored with the site's other developer settings (site_config, key "momo_send_fees").
// Everyone who is logged in can read them; only developers can change them. A copy is kept on the
// device so the Money Manager still works offline.
// Each table is a list of rows "up to K..." with a charge, plus one last row for "anything above".
// A charge is either a fixed amount (K) or a percentage of the amount sent (%).
// Exposes: window.momoFees
// ============================================================
(() => {
  "use strict";

  const KEY = "momo_send_fees", CACHE = "ylz-momo-fees-v1", LAST = "ylz-momo-last-net";
  const NETWORKS = [["airtel", "Airtel Money", "🔴"], ["mtn", "MTN MoMo", "🟡"], ["zamtel", "Zamtel Kwacha", "🟢"]];
  const MAX_ROWS = 30, MAX_MINOR = 1e11;
  const A = () => window.APP;

  const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const minor = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= MAX_MINOR ? n : null; };
  const kw = (m) => "K" + (m / 100).toLocaleString("en-US", { minimumFractionDigits: m % 100 ? 2 : 0, maximumFractionDigits: 2 });

  // ---------- clean what comes from the database or the cache ----------
  function cleanRows(rows) {
    const out = []; let prev = -1;
    for (const r of Array.isArray(rows) ? rows.slice(0, MAX_ROWS) : []) {
      if (!r || typeof r !== "object") continue;
      const last = r.upTo === null || r.upTo === undefined;
      const upTo = last ? null : minor(r.upTo);
      if (!last && (upTo === null || upTo <= prev)) continue;
      const kind = r.kind === "pct" ? "pct" : "flat";
      const v = kind === "pct" ? Math.min(100, Math.max(0, Number(r.v))) : minor(r.v);
      if (v === null || !Number.isFinite(v)) continue;
      out.push({ upTo, kind, v: kind === "pct" ? Math.round(v * 1000) / 1000 : v });
      if (last) break;
      prev = upTo;
    }
    return out;
  }
  function clean(raw) {
    const nets = {};
    for (const [id] of NETWORKS) {
      const n = raw?.nets?.[id];
      const rows = cleanRows(n?.rows);
      if (rows.length) nets[id] = { rows, note: clip(n?.note, 90), updated: /^\d{4}-\d{2}-\d{2}$/.test(n?.updated || "") ? n.updated : "" };
    }
    return { v: 1, nets };
  }
  let cfg = { v: 1, nets: {} };
  try { cfg = clean(JSON.parse(localStorage.getItem(CACHE))); } catch { /* none yet */ }

  // ---------- reading ----------
  async function load() {
    const sb = A()?.sb;
    if (!sb) return cfg;
    try {
      const r = await sb.from("site_config").select("value").eq("key", KEY).maybeSingle();
      if (!r.error) {
        cfg = clean(r.data?.value);
        try { localStorage.setItem(CACHE, JSON.stringify(cfg)); } catch { /* storage full */ }
        document.dispatchEvent(new CustomEvent("momo:fees"));
      }
    } catch { /* offline: keep the copy on the device */ }
    return cfg;
  }

  // ---------- the calculation ----------
  // amt in ngwee (K1 = 100). Returns null if this network has no table; { fee, row, ... } otherwise.
  function calc(net, amt) {
    const t = cfg.nets[net];
    const a = minor(amt);
    if (!t || a === null || a <= 0) return null;
    const row = t.rows.find((r) => r.upTo === null || a <= r.upTo);
    if (!row) return null;
    const fee = row.kind === "pct" ? Math.round((a * row.v) / 100) : row.v;
    return { fee, row, net, updated: t.updated, note: t.note };
  }
  const hasFees = (net) => !!cfg.nets[net];
  const netName = (id) => (NETWORKS.find((n) => n[0] === id) || [id, id])[1];
  const lastNet = () => { try { const v = localStorage.getItem(LAST); return NETWORKS.some((n) => n[0] === v) ? v : undefined; } catch { return undefined; } };
  const rememberNet = (id) => { try { localStorage.setItem(LAST, id); } catch { /* ignore */ } };

  // =========================================================
  // Developer editor
  // =========================================================
  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }
  const parseK = (s) => {
    const t = String(s ?? "").replace(/[Kk,\s]/g, "");
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
  };
  const isDev = () => A()?.role?.() === "developer" || !!A()?.state?.profile?.is_head_developer;

  let draft = null;     // { airtel: { rows:[{upTo,kind,v}], note }, ... } while editing
  function startDraft() {
    draft = {};
    for (const [id] of NETWORKS) {
      const t = cfg.nets[id];
      draft[id] = { note: t?.note || "", rows: t ? t.rows.map((r) => ({ ...r })) : [{ upTo: null, kind: "flat", v: 0 }] };
    }
  }
  const fmtIn = (m) => (m === null || m === undefined ? "" : String(m / 100));

  function drawEditor() {
    const root = document.getElementById("dev-momo-root");
    if (!root) return;
    root.replaceChildren();
    if (!isDev()) return;
    if (!draft) startDraft();

    const card = el("div", "p-4 bg-teal-50 rounded-lg yl-momo-dev");
    card.append(el("h3", "font-bold text-teal-800", "📲 Mobile money send charges"),
      el("p", "text-sm text-gray-600 mt-1", "Type each network's charge for sending money. In My Money, people then only enter how much they sent: the charge is added for them. Each row is \"up to K…\" and the last row covers everything above. A charge is a fixed amount (K) or a percentage (%) of the amount sent."));

    const msg = el("p", "text-sm mt-2"); msg.setAttribute("role", "status");
    for (const [id, name, icon] of NETWORKS) {
      const d = draft[id];
      const box = el("details", "mt-3 bg-white rounded-lg border p-3"); box.open = id === NETWORKS[0][0] || cfg.nets[id] === undefined;
      const upd = cfg.nets[id]?.updated;
      box.append(el("summary", "font-semibold cursor-pointer", `${icon} ${name}`, el("span", "text-xs text-gray-500 ml-2", cfg.nets[id] ? `saved${upd ? ` on ${upd}` : ""}` : "not set yet")));
      const rowsBox = el("div", "mt-2 space-y-2");
      const paint = () => {
        rowsBox.replaceChildren();
        d.rows.forEach((r, i) => {
          const last = r.upTo === null;
          const row = el("div", "flex flex-wrap items-center gap-2");
          const label = last ? el("span", "text-sm w-36", `Above ${i ? kw(d.rows[i - 1].upTo) : "K0"}`) : el("span", "text-sm", "Up to K");
          row.append(label);
          if (!last) {
            const up = el("input", "border rounded-lg p-2 w-24"); up.type = "text"; up.inputMode = "decimal"; up.value = fmtIn(r.upTo); up.placeholder = "50"; up.setAttribute("aria-label", `${name} row ${i + 1}: up to amount in kwacha`);
            up.addEventListener("input", () => { r.upTo = parseK(up.value); });
            row.append(up);
          }
          row.append(el("span", "text-sm", "charge"));
          const ch = el("input", "border rounded-lg p-2 w-24"); ch.type = "text"; ch.inputMode = "decimal"; ch.value = r.kind === "pct" ? String(r.v) : fmtIn(r.v); ch.placeholder = "0.50"; ch.setAttribute("aria-label", `${name} row ${i + 1}: charge`);
          const kind = el("select", "border rounded-lg p-2"); kind.setAttribute("aria-label", "Fixed amount or percentage");
          for (const [v, t] of [["flat", "K"], ["pct", "%"]]) { const o = el("option", "", t); o.value = v; if (r.kind === v) o.selected = true; kind.append(o); }
          const readCharge = () => { r.touched = true; r.kind = kind.value; r.v = r.kind === "pct" ? Number(String(ch.value).replace(/[%\s,]/g, "")) : parseK(ch.value); };
          ch.addEventListener("input", readCharge); kind.addEventListener("change", () => { readCharge(); });
          row.append(ch, kind);
          if (!last && d.rows.length > 1) {
            const del = el("button", "px-3 py-2 bg-gray-100 rounded-lg text-sm", "🗑"); del.type = "button"; del.setAttribute("aria-label", `Delete row ${i + 1}`);
            del.addEventListener("click", () => { d.rows.splice(i, 1); paint(); }); row.append(del);
          }
          rowsBox.append(row);
        });
      };
      paint();
      const add = el("button", "px-3 py-2 bg-gray-100 rounded-lg text-sm mt-2", "＋ Add a row"); add.type = "button";
      add.addEventListener("click", () => {
        if (d.rows.length >= MAX_ROWS) return;
        const lastUp = d.rows.length > 1 ? d.rows[d.rows.length - 2].upTo : 0;
        d.rows.splice(d.rows.length - 1, 0, { upTo: lastUp === null ? null : (lastUp || 0) + 5000, kind: "flat", v: 0 }); paint();
      });
      const note = el("input", "border rounded-lg p-2 w-full mt-2"); note.type = "text"; note.maxLength = 90; note.value = d.note; note.placeholder = "Where these rates come from, e.g. Airtel tariff, Jan 2027"; note.setAttribute("aria-label", `${name} source note`);
      note.addEventListener("input", () => { d.note = note.value; });
      box.append(rowsBox, add, note); card.append(box);
    }

    // quick test
    const test = el("div", "mt-4 p-3 bg-white rounded-lg border");
    const amt = el("input", "border rounded-lg p-2 w-28"); amt.type = "text"; amt.inputMode = "decimal"; amt.placeholder = "500"; amt.setAttribute("aria-label", "Test amount in kwacha");
    const out = el("p", "text-sm mt-2 text-gray-700");
    const showTest = () => {
      const a = parseK(amt.value); if (!a) { out.textContent = ""; return; }
      const parts = NETWORKS.map(([id, name]) => { const c = previewCalc(draft[id], a); return `${name}: ${c === null ? "no table" : kw(c)}`; });
      out.textContent = `Sending ${kw(a)} costs  ${parts.join("  ·  ")}`;
    };
    amt.addEventListener("input", showTest);
    test.append(el("label", "text-sm font-semibold", "Try an amount: K ", amt), out);

    const save = el("button", "bg-teal-600 text-white px-4 py-2 rounded-lg font-bold mt-3", "Save charges"); save.type = "button";
    save.addEventListener("click", async () => {
      const problem = validate();
      if (problem) { msg.textContent = problem; msg.className = "text-sm mt-2 text-red-700"; return; }
      save.disabled = true; msg.textContent = "Saving…"; msg.className = "text-sm mt-2";
      const today = new Date().toISOString().slice(0, 10);
      const value = { v: 1, nets: {} };
      for (const [id] of NETWORKS) {
        const rows = isFilled(draft[id].rows) ? cleanRows(draft[id].rows) : [];
        if (rows.length) value.nets[id] = { rows, note: clip(draft[id].note, 90), updated: today };
      }
      const sb = A().sb;
      let r = await sb.rpc("set_site_config", { p_key: KEY, p_value: value });
      if (r.error) r = await sb.from("site_config").upsert({ key: KEY, value }, { onConflict: "key" });
      save.disabled = false;
      if (r.error) { msg.textContent = `Could not save: ${r.error.message}. (Run forum-beta.sql in Supabase if you have not yet.)`; msg.className = "text-sm mt-2 text-red-700"; return; }
      cfg = clean(value); try { localStorage.setItem(CACHE, JSON.stringify(cfg)); } catch { /* ignore */ }
      startDraft(); msg.textContent = "Saved ✓ People will see the new charges the next time they open My Money."; msg.className = "text-sm mt-2 text-green-700";
      drawEditor(); const m2 = document.querySelector("#dev-momo-root [role=status]"); if (m2) { m2.textContent = msg.textContent; m2.className = msg.className; }
    });
    card.append(test, save, msg);
    root.append(card);
  }

  function previewCalc(d, a) {
    const rows = cleanRows(d.rows); if (!rows.length) return null;
    const row = rows.find((r) => r.upTo === null || a <= r.upTo); if (!row) return null;
    return row.kind === "pct" ? Math.round((a * row.v) / 100) : row.v;
  }
  const isFilled = (rows) => rows.length > 1 || rows.some((r) => r.touched || (r.v !== 0 && r.v !== null));
  function validate() {
    let any = false;
    for (const [id, name] of NETWORKS) {
      const rows = draft[id].rows;
      if (!isFilled(rows)) continue;
      any = true;
      let prev = 0;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i], last = i === rows.length - 1;
        if (!last && (r.upTo === null || r.upTo <= prev)) return `${name}: row ${i + 1}: "Up to" must be a number bigger than the row above.`;
        if (r.v === null || Number.isNaN(r.v)) return `${name}: row ${i + 1}: please type the charge (0 is allowed).`;
        if (r.kind === "pct" && (r.v < 0 || r.v > 100)) return `${name}: row ${i + 1}: a percentage must be between 0 and 100.`;
        if (!last) prev = r.upTo;
      }
      if (rows[rows.length - 1].upTo !== null) return `${name}: the last row must be "Above ...".`;
    }
    return any ? "" : "Add the charges for at least one network first.";
  }

  function init() { if (isDev()) drawEditor(); }
  document.addEventListener("app:tab", (e) => { if (e.detail?.tab === "dev") { draft = null; drawEditor(); } });
  setInterval(() => { const root = document.getElementById("dev-momo-root"); if (root && !root.firstChild && isDev()) { draft = null; drawEditor(); } else if (root?.firstChild && !isDev()) root.replaceChildren(); }, 2500);
  setTimeout(() => { load(); init(); }, 1800);

  window.momoFees = { NETWORKS, load, calc, hasFees, netName, lastNet, rememberNet, kw, get: () => cfg, __test: { clean, cleanRows, previewCalc } };
})();
