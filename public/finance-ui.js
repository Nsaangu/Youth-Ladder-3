// ============================================================
// Youth Ladder Zambia: finance-ui.js
// The screens of the Money Manager: navigation, one-question-at-a-time forms,
// Home, add spending / money received / daily total, entries and setup.
// More screens live in finance-pages.js. Data is stored through the private
// dock (encrypted), so it opens only when the dock is unlocked.
// ============================================================
(() => {
  "use strict";
  const FC = window.FinanceCore;
  const FM = (window.FM = { FC, pages: {}, titles: {}, flash: null });
  let fin = null, cur = { page: "home", params: {} };
  const stack = [];
  FM.fin = () => fin;
  const $ = (id) => document.getElementById(id);

  // ---------- tiny element builder (text is always text, never HTML) ----------
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else if (["value", "checked", "disabled"].includes(k)) e[k] = v;
      else e.setAttribute(k, v === true ? "" : String(v));
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return e;
  }
  FM.h = h;
  const btn = (label, onclick, cls = "fm-btn") => h("button", { type: "button", class: cls, onclick }, label);
  FM.btn = btn;
  FM.card = (...kids) => h("div", { class: "fm-card" }, kids);
  FM.note = (t) => h("p", { class: "fm-note" }, t);
  FM.bar = (pct) => h("div", { class: "fm-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pct)) }, h("span", { style: `width:${Math.max(0, Math.min(100, pct))}%` }));
  FM.chips = (options, value, onPick) => h("div", { class: "fm-chips" }, options.map(([v, l]) => h("button", { type: "button", class: "fm-chip" + (v === value ? " on" : ""), "aria-pressed": String(v === value), onclick: () => onPick(v) }, l)));

  // ---------- toast ----------
  FM.toast = (msg) => {
    let t = $("fm-toast");
    if (!t) { t = h("div", { id: "fm-toast", class: "fm-toast", role: "status" }); document.body.append(t); }
    t.textContent = msg; t.classList.remove("hidden");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), 5000);
  };

  // ---------- saving (through the encrypted dock) ----------
  FM.save = async () => {
    const ok = await window.dockApi?.ext.write("finance", fin);
    if (!ok) FM.toast("Could not save. Please check your dock is unlocked.");
    else { try { document.dispatchEvent(new CustomEvent("finance:saved")); } catch { /* ignore */ } }
    return ok;
  };

  // ---------- navigation ----------
  function draw() {
    const root = $("money-root");
    if (!root || !fin) return;
    try {
      const page = FM.pages[cur.page] || FM.pages.home;
      const body = page(cur.params || {});
      root.replaceChildren(topbar(), body);
    } catch (err) {
      console.error("Money Manager could not show this page:", err);
      root.replaceChildren(h("div", { class: "fm-card" }, h("b", {}, "Something went wrong showing this page."), h("p", { class: "fm-note" }, "Your data is safe. Please go back, or refresh the page."), btn("Go to Home", FM.home)));
    }
  }
  FM.go = (page, params = {}) => { stack.push(cur); cur = { page, params }; draw(); window.scrollTo?.(0, 0); };
  FM.swap = (page, params = {}) => { cur = { page, params }; draw(); };
  FM.back = () => { cur = stack.pop() || { page: "home", params: {} }; draw(); window.scrollTo?.(0, 0); };
  FM.home = () => { stack.length = 0; cur = { page: "home", params: {} }; draw(); window.scrollTo?.(0, 0); };
  FM.refresh = draw;
  function topbar() {
    if (cur.page === "home") return h("div", { class: "fm-top" }, h("h2", { class: "fm-title" }, "💰 My Money"), btn("⚙️", () => FM.go("settings"), "fm-icon-btn"));
    return h("div", { class: "fm-top" }, btn("← Back", FM.back, "fm-btn-ghost"), h("h2", { class: "fm-title" }, FM.titles[cur.page] || ""));
  }

  // ---------- one-question-at-a-time forms ----------
  const optList = (f, values) => (typeof f.options === "function" ? f.options(values) : f.options) || [];
  const catChoices = () => {
    const n = {};
    for (const t of fin.tx) if (t.type === "expense") n[t.cat] = (n[t.cat] || 0) + 1;
    const first = ["food", "transport", "comms", "rent", "fun", "family"];
    return FC.visibleCats(fin).map((c, i) => ({ c, n: n[c.id] || 0, r: first.includes(c.id) ? first.indexOf(c.id) : 99 + i })).sort((a, b) => b.n - a.n || a.r - b.r).map((x) => x.c);
  };

  function widget(f, values, submit) {
    const init = values[f.key] !== undefined ? values[f.key] : f.def;
    const label = f.label ? h("label", { class: "fm-label" }, f.label) : null;
    const wrap = (...n) => h("div", { class: "fm-field" }, label, ...n);
    if (f.type === "chips") {
      let sel = init ?? null;
      const row = h("div", { class: "fm-chips" });
      const paint = () => row.replaceChildren(...optList(f, values).map(([v, l]) => h("button", { type: "button", class: "fm-chip" + (sel === v ? " on" : ""), "aria-pressed": String(sel === v), onclick: () => { sel = v; values[f.key] = v; paint(); if (f.autoNext) submit(); } }, l)));
      paint();
      return { node: wrap(row), read: () => { if (sel == null && !f.optional) return { error: "Please choose one" }; values[f.key] = sel ?? ""; return {}; } };
    }
    if (f.type === "cats") {
      let sel = init ?? null, more = false;
      const grid = h("div", { class: "fm-cats" });
      const paint = () => {
        const all = catChoices(), shown = more ? all : all.slice(0, 6);
        const items = shown.map((c) => h("button", { type: "button", class: "fm-cat" + (sel === c.id ? " on" : ""), onclick: () => { sel = c.id; values[f.key] = c.id; paint(); submit(); } }, h("span", { class: "fm-cat-i" }, c.icon), h("span", {}, c.name)));
        if (!more && all.length > 6) items.push(h("button", { type: "button", class: "fm-cat more", onclick: () => { more = true; paint(); } }, "More categories ▾"));
        grid.replaceChildren(...items);
      };
      paint();
      return { node: wrap(grid), read: () => { if (!sel) return { error: "Please choose a category" }; values[f.key] = sel; return {}; } };
    }
    const shown = f.type === "money" ? (init > 0 ? String(init / 100) : "") : init ?? "";
    const input = h("input", {
      class: "fm-input" + (f.big ? " fm-big-input" : ""), type: f.type === "date" ? "date" : f.type === "month" ? "month" : "text",
      inputmode: f.type === "money" || f.type === "dec" ? "decimal" : f.type === "num" ? "numeric" : null,
      placeholder: f.placeholder || (f.type === "money" ? "0" : ""), maxlength: f.max || null, autocomplete: "off", value: String(shown),
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } },
    });
    const read = () => {
      const raw = input.value.trim();
      if (f.type === "money") {
        const v = FC.parseMoney(raw);
        if (v === null) return { error: "Please type an amount like 1500 or 25.50" };
        if (!f.optional && v <= 0) return { error: "Please enter an amount" };
        values[f.key] = v;
      } else if (f.type === "num" || f.type === "dec") {
        if (raw === "") { if (!f.optional) return { error: "Please enter a number" }; values[f.key] = f.type === "num" ? 0 : 0; return {}; }
        const n = Number(raw.replace(",", "."));
        if (!Number.isFinite(n) || (f.type === "num" && !Number.isInteger(n)) || n < (f.min ?? 0) || n > (f.max2 ?? 1e9)) return { error: f.errorText || "That number does not look right" };
        values[f.key] = n;
      } else if (f.type === "date") {
        if (!FC.isDateKey(raw)) return { error: "Please choose a date" };
        if (f.noFuture && raw > FC.todayKey()) return { error: "That date is in the future" };
        values[f.key] = raw;
      } else if (f.type === "month") {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return { error: "Please choose a month" };
        values[f.key] = raw;
      } else {
        if (!raw && !f.optional) return { error: "Please fill this in" };
        values[f.key] = raw;
      }
      return {};
    };
    return { node: wrap(f.type === "money" ? h("div", { class: "fm-money" }, h("span", {}, "K"), input) : input), read };
  }

  function wizard({ steps, values = {}, onDone, onCancel, doneLabel = "Save" }) {
    const box = h("div", { class: "fm-wiz" });
    let i = 0;
    const on = (s) => !s.showIf || s.showIf(values);
    const nextIdx = (from) => { for (let j = from + 1; j < steps.length; j++) if (on(steps[j])) return j; return -1; };
    const prevIdx = (from) => { for (let j = from - 1; j >= 0; j--) if (on(steps[j])) return j; return -1; };
    let busy = false;
    const finish = async () => { if (busy) return; busy = true; try { await onDone(values); } finally { busy = false; } };
    function render() {
      const step = steps[i], readers = [];
      const err = h("p", { class: "fm-err", role: "alert" });
      const total = steps.filter(on).length, pos = steps.slice(0, i + 1).filter(on).length;
      const submit = () => {
        for (const r of readers) { const res = r(); if (res.error) { err.textContent = res.error; return; } }
        const msg = step.after ? step.after(values) : "";
        if (msg === "__finish") return finish();
        if (msg) { err.textContent = msg; return; }
        const n = nextIdx(i);
        if (n < 0) finish(); else { i = n; render(); window.scrollTo?.(0, 0); }
      };
      const fields = step.fields.filter((f) => !f.showIf || f.showIf(values)).map((f) => { const w = widget(f, values, submit); readers.push(w.read); return w.node; });
      const auto = step.fields.length === 1 && step.fields[0].autoNext;
      const last = nextIdx(i) < 0, p = prevIdx(i);
      const title = typeof step.title === "function" ? step.title(values) : step.title;
      const hint = typeof step.hint === "function" ? step.hint(values) : step.hint;
      box.replaceChildren(h("div", { class: "fm-wiz-body" },
        h("div", { class: "fm-progress", "aria-hidden": "true" }, h("span", { style: `width:${Math.round((pos / total) * 100)}%` })),
        h("h3", { class: "fm-q" }, title), hint ? h("p", { class: "fm-hint" }, hint) : null,
        ...fields, err,
        h("div", { class: "fm-btns" },
          p >= 0 ? btn("Back", () => { i = p; render(); }, "fm-btn-ghost") : onCancel ? btn("Cancel", onCancel, "fm-btn-ghost") : null,
          step.skippable ? btn("Skip", () => { const n = nextIdx(i); if (n < 0) finish(); else { i = n; render(); } }, "fm-btn-ghost") : null,
          (step.extra || []).map((x) => btn(x.label, x.fn, "fm-btn-ghost")),
          auto ? null : btn(last ? (step.doneLabel || doneLabel) : "Next", submit))));
    }
    render();
    return box;
  }
  FM.wizard = wizard;
  FM.titles.form = "";
  FM.pages.form = (p) => { FM.titles.form = p.title || ""; return wizard({ steps: p.steps, values: p.values || {}, doneLabel: p.doneLabel, onCancel: FM.back, onDone: async (v) => { await p.onDone(v); FM.back(); } }); };
  // open any set of steps as its own page
  FM.openForm = (title, steps, values, onDone, doneLabel) => { FM.titles.form = title; FM.go("form", { title, steps, values, onDone, doneLabel }); };

  // generic add / edit / delete list used by Settings, Debts, Big bills, Wallets...
  FM.listPage = ({ hint, items, line, empty, steps, valuesFor, apply, remove, addLabel, title }) => {
    const rows = items.map((it) => {
      const [main, sub] = line(it);
      return h("div", { class: "fm-row static" },
        h("span", { class: "fm-row-main" }, h("b", {}, main), sub ? h("small", {}, sub) : null),
        btn("Edit", () => FM.openForm(title, steps(it), valuesFor ? valuesFor(it) : {}, (v) => apply(v, it)), "fm-mini"),
        btn("✕", async () => { if (confirm("Remove this?")) { await remove(it); FM.refresh(); } }, "fm-mini danger"));
    });
    return h("div", {}, hint ? FM.note(hint) : null, rows.length ? h("div", { class: "fm-list" }, rows) : FM.card(h("p", { class: "fm-note" }, empty || "Nothing here yet.")),
      btn(addLabel || "＋ Add", () => FM.openForm(title, steps(null), valuesFor ? valuesFor(null) : {}, (v) => apply(v, null))));
  };

  // ---------- adding and editing entries ----------
  const TODAY = () => FC.todayKey();
  const natureFor = (v) => (v.cat === "comms" && v.sub === "plan" ? "fixed" : FC.cat(fin, v.cat).nature);
  const subsOf = (v) => (FC.cat(fin, v.cat).subs || []);
  const hasDetail = (v) => subsOf(v).length > 0 || (v.cat === "debt" && fin.debts.some((d) => FC.debtBalance(fin, d) > 0)) || (v.cat === "school" && fin.bills.length > 0);

  function spendSteps(edit) {
    return [
      { title: "How much did you spend?", fields: [{ key: "amt", type: "money", label: "Amount", big: true }, ...(edit ? [{ key: "d", type: "date", label: "Date", noFuture: true }] : [])] },
      { title: "What was it for?", fields: [{ key: "cat", type: "cats", autoNext: true }],
        after: (v) => { if (v._cat !== v.cat) { v.sub = ""; v.ref = ""; v._cat = v.cat; } return ""; } },
      { title: "What kind?", hint: "Optional, but it helps your insights.", skippable: true, showIf: hasDetail, fields: [
        { key: "sub", type: "chips", label: "Type", optional: true, showIf: (v) => subsOf(v).length > 0, options: (v) => subsOf(v) },
        { key: "wd", type: "money", label: "How much did you withdraw? (optional)", optional: true, showIf: (v) => v.cat === "momo" && v.sub === "fee" },
        { key: "ref", type: "chips", label: "Which debt?", optional: true, showIf: (v) => v.cat === "debt" && fin.debts.length > 0, options: () => fin.debts.filter((d) => FC.debtBalance(fin, d) > 0).map((d) => [d.id, d.name]) },
        { key: "ref", type: "chips", label: "Which fee?", optional: true, showIf: (v) => v.cat === "school" && fin.bills.length > 0, options: () => fin.bills.map((b) => [b.id, b.name]) },
      ] },
      { title: "Anything else?", hint: "All optional.", doneLabel: edit ? "Save changes" : "Save", fields: [
        { key: "name", type: "text", label: "Description", optional: true, max: 60, placeholder: "e.g. bread and eggs" },
        { key: "kind", type: "chips", label: "This was for", optional: true, def: "personal", options: FC.KINDS },
        ...(edit ? [{ key: "nature", type: "chips", label: "How often", optional: true, options: FC.NATURES }] : [{ key: "d", type: "date", label: "Date", def: TODAY(), noFuture: true }]),
      ] },
    ];
  }
  const sourceOptions = () => [...new Set([...fin.incomes.map((i) => i.name), "Salary", "Side gig", "Remittance", "Gift", "Other"])].slice(0, 9).map((s) => [s, s]);
  function receiveSteps(edit) {
    return [
      { title: "How much did you receive?", fields: [{ key: "amt", type: "money", label: "Amount", big: true }, ...(edit ? [{ key: "d", type: "date", label: "Date", noFuture: true }] : [])] },
      { title: "Where did it come from?", doneLabel: edit ? "Save changes" : "Save", fields: [
        { key: "src", type: "chips", options: sourceOptions },
        ...(edit ? [] : [{ key: "d", type: "date", label: "Date", def: TODAY(), noFuture: true }]),
      ] },
    ];
  }
  const dailySteps = () => [{ title: "What was your total spending today?", hint: "No need for details. You can itemise later.", doneLabel: "Save", fields: [
    { key: "amt", type: "money", label: "Total spent", big: true }, { key: "d", type: "date", label: "Date", def: TODAY(), noFuture: true }] }];

  async function addTx(type, v) {
    if (fin.tx.length >= FC.MAX_TX) return FM.toast("Your history is full. Download a report from Settings, then delete older entries.");
    const tx = { id: FC.uid(), d: v.d || TODAY(), type, amt: v.amt, name: type === "income" ? v.src || "" : v.name || (v.cat === "daily" ? "Daily total" : ""),
      cat: type === "income" ? "income" : v.cat || "misc", sub: v.sub || "", kind: v.kind || "personal", nature: type === "income" ? "variable" : natureFor(v), note: "", wd: v.wd || 0, src: v.src || "", ref: v.ref || "" };
    fin.tx.push(tx);
    await FM.save();
    FM.flash = { title: "Saved ✓", lines: FC.insightsAfter(fin, tx, TODAY()) };
    FM.home();
  }
  FM.pages.spend = (p) => { FM.titles.spend = "I spent"; return wizard({ steps: spendSteps(false), values: { ...(p.prefill || {}), _cat: p.prefill?.cat }, onCancel: FM.back, onDone: (v) => addTx("expense", v) }); };
  FM.pages.receive = () => { FM.titles.receive = "I received"; return wizard({ steps: receiveSteps(false), onCancel: FM.back, onDone: (v) => addTx("income", v) }); };
  FM.pages.daily = () => { FM.titles.daily = "Today's total"; return wizard({ steps: dailySteps(), onCancel: FM.back, onDone: (v) => addTx("expense", { ...v, cat: "daily" }) }); };
  FM.titles.spend = "I spent"; FM.titles.receive = "I received"; FM.titles.daily = "Today's total";

  // ---------- mobile money sent: only the amount is typed, the network charge is added for you ----------
  const MF = () => window.momoFees;
  const sendFee = (v) => (v.net && v.amt > 0 ? MF()?.calc(v.net, v.amt) : null);
  function sendSteps() {
    return [
      { title: "How much did you send?", hint: "Just the amount you sent. The network's charge is added for you.", fields: [{ key: "amt", type: "money", label: "Amount sent", big: true }] },
      { title: "Which network did you use?", fields: [{ key: "net", type: "chips", def: MF()?.lastNet?.(), autoNext: true, options: () => MF().NETWORKS.map(([id, name, icon]) => [id, `${icon} ${name}`]) }] },
      { title: "What was it for?", hint: "Optional. You can skip this.", skippable: true, fields: [{ key: "cat", type: "cats", autoNext: true }] },
      { title: (v) => { const c = sendFee(v); return c ? (c.fee > 0 ? `${MF().netName(v.net)} charges ${FC.fmt(c.fee)}` : `${MF().netName(v.net)} charges nothing for this`) : "Add the network charge"; },
        hint: (v) => { const c = sendFee(v); return c ? `We will save the ${FC.fmt(v.amt)} you sent and the ${FC.fmt(c.fee)} charge as two entries.${c.updated ? ` Rates set by the developers on ${c.updated}; your network's real charge may differ slightly.` : ""}` : "The charges for this network have not been set up yet. Type the charge from your message, or leave it empty."; },
        doneLabel: "Save", fields: [
          { key: "feeManual", type: "money", label: "Network charge (optional)", optional: true, showIf: (v) => !sendFee(v) },
          { key: "name", type: "text", label: "Who or what was it for? (optional)", optional: true, max: 60, placeholder: "e.g. Mum, school fees" },
          { key: "d", type: "date", label: "Date", def: TODAY(), noFuture: true }] },
    ];
  }
  async function addSend(v) {
    if (fin.tx.length + 2 > FC.MAX_TX) return FM.toast("Your history is full. Download a report from Settings, then delete older entries.");
    const c = sendFee(v), fee = c ? c.fee : v.feeManual || 0, name = MF().netName(v.net), d = v.d || TODAY();
    const cat = v.cat || "misc";
    const base = { d, type: "expense", kind: "personal", note: "", wd: 0, src: "", ref: "" };
    const main = { id: FC.uid(), ...base, amt: v.amt, name: v.name || `Sent via ${name}`, cat, sub: "", nature: natureFor({ cat }) };
    fin.tx.push(main);
    let feeTx = null;
    if (fee > 0) { feeTx = { id: FC.uid(), ...base, amt: fee, name: `${name} send charge`, cat: "momo", sub: "fee", nature: "variable" }; fin.tx.push(feeTx); }
    MF().rememberNet(v.net);
    await FM.save();
    FM.flash = { title: "Saved ✓", lines: [fee > 0 ? `${FC.fmt(v.amt)} sent, plus ${FC.fmt(fee)} network charge.` : `${FC.fmt(v.amt)} sent.`, ...FC.insightsAfter(fin, feeTx || main, TODAY())] };
    FM.home();
  }
  FM.pages.send = () => { FM.titles.send = "I sent mobile money"; MF()?.load?.(); return wizard({ steps: sendSteps(), onCancel: FM.back, onDone: addSend }); };
  FM.titles.send = "I sent mobile money";

  // ---------- entries (see, edit, delete) ----------
  FM.titles.entries = "My entries"; FM.titles.entry = "Edit entry";
  FM.pages.entries = (p) => {
    const filter = p.filter || "all", limit = p.limit || 25;
    const all = [...fin.tx].filter((t) => filter === "all" || (filter === "in" ? t.type === "income" : t.type === "expense")).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
    const rows = all.slice(0, limit).map((t) => {
      const c = t.type === "income" ? { icon: "💰", name: "Money received" } : FC.cat(fin, t.cat);
      return h("button", { type: "button", class: "fm-row", onclick: () => FM.go("entry", { id: t.id }) },
        h("span", { class: "fm-row-i" }, c.icon), h("span", { class: "fm-row-main" }, h("b", {}, t.name || c.name), h("small", {}, `${t.d} · ${c.name}`)),
        h("span", { class: "fm-amt " + (t.type === "income" ? "in" : "out") }, (t.type === "income" ? "+" : "-") + FC.fmt(t.amt)));
    });
    return h("div", {}, FM.chips([["all", "All"], ["out", "Spent"], ["in", "Received"]], filter, (v) => FM.swap("entries", { filter: v })),
      rows.length ? h("div", { class: "fm-list" }, rows) : FM.card(FM.note("No entries yet. Add one from the Home page.")),
      all.length > limit ? btn("Show more", () => FM.swap("entries", { filter, limit: limit + 25 }), "fm-btn-ghost") : null);
  };
  FM.pages.entry = (p) => {
    const t = fin.tx.find((x) => x.id === p.id);
    if (!t) return FM.card(FM.note("That entry no longer exists."));
    const income = t.type === "income";
    const values = { amt: t.amt, d: t.d, cat: t.cat, _cat: t.cat, sub: t.sub, ref: t.ref, wd: t.wd, name: t.name, kind: t.kind, nature: t.nature, src: t.src };
    return h("div", {},
      FM.card(h("b", {}, `${income ? "+" : "-"}${FC.fmt(t.amt)}`), h("p", { class: "fm-note" }, `${t.d} · ${income ? "Money received" : FC.cat(fin, t.cat).name}`),
        btn("🗑 Delete this entry", async () => { if (!confirm("Delete this entry?")) return; fin.tx = fin.tx.filter((x) => x.id !== t.id); await FM.save(); FM.toast("Deleted"); FM.back(); }, "fm-btn-ghost danger")),
      wizard({
        steps: income ? receiveSteps(true) : spendSteps(true), values, onCancel: FM.back, doneLabel: "Save changes",
        onDone: async (v) => {
          const old = t.cat;
          Object.assign(t, { amt: v.amt, d: v.d, name: income ? v.src || "" : v.name || "", src: income ? v.src : t.src });
          if (!income) { Object.assign(t, { cat: v.cat, sub: v.sub || "", kind: v.kind || "personal", wd: v.wd || 0, ref: v.ref || "", nature: v.nature || (old !== v.cat ? natureFor(v) : t.nature) }); }
          await FM.save(); FM.toast("Changes saved"); FM.back();
        },
      }));
  };

  // ---------- Home ----------
  FM.titles.home = "";
  FM.pages.home = () => {
    const today = TODAY(), cmp = FC.compare(fin, today), c = cmp.cur, plan = FC.plan(fin, today), sc = FC.score(fin, today), K = FC.fmt;
    const todaySpent = fin.tx.filter((t) => t.type === "expense" && t.d === today && t.cat !== "savings").reduce((a, t) => a + t.amt, 0);
    const fl = FM.flash; FM.flash = null;
    const kids = [];
    if (fl) kids.push(h("div", { class: "fm-card fm-flash" }, h("b", {}, fl.title), (fl.lines || []).map((l) => h("p", {}, l))));
    if (!fin.setupDone) kids.push(h("div", { class: "fm-card fm-setup" }, h("b", {}, "Set up your financial manager"), FM.note("A few quick questions, one at a time. Skip any you're unsure about."), btn("Start (about 3 min)", () => FM.go("setup"))));
    kids.push(h("div", { class: "fm-card" },
      h("small", { class: "fm-sub" }, FC.monthLabel(cmp.monthKey)),
      c.received > 0 ? [h("div", { class: "fm-big" }, K(c.net)), h("div", { class: "fm-sub" }, "left this month")] : [h("div", { class: "fm-big" }, K(c.spent)), h("div", { class: "fm-sub" }, "spent so far this month")],
      h("div", { class: "fm-stats" }, h("div", {}, h("small", {}, "Received"), h("b", {}, K(c.received))), h("div", {}, h("small", {}, "Spent"), h("b", {}, K(c.spent))))));
    kids.push(h("div", { class: "fm-card" },
      h("div", { class: "fm-stats" }, h("div", {}, h("small", {}, "Today so far"), h("b", {}, K(todaySpent))), h("div", {}, h("small", {}, "Daily cost this month"), h("b", {}, K(Math.round(c.spent / Math.max(1, cmp.day))))),
        h("div", {}, h("small", {}, "Safe to spend today"), h("b", {}, plan.perDay == null ? "—" : K(plan.perDay)))),
      plan.perDay == null ? FM.note("Add your income in Settings to see what is safe to spend each day.") : null));
    kids.push(h("div", { class: "fm-btns big" }, btn("＋ I spent", () => FM.go("spend")), btn("＋ I received", () => FM.go("receive"), "fm-btn alt")), h("div", { class: "fm-center" }, window.momoFees ? btn("📲 I sent mobile money", () => FM.go("send"), "fm-link") : null, window.momoFees ? " · " : null, btn("Just today's total", () => FM.go("daily"), "fm-link")));
    kids.push(h("button", { type: "button", class: "fm-card fm-scorecard", onclick: () => FM.go("score") },
      h("b", {}, "Savings Score"),
      !sc.ready ? h("span", { class: "fm-block fm-note" }, "Add your income and a few entries to see where your money could do more.")
        : sc.show ? h("span", { class: "fm-block" }, h("span", { class: "fm-score-n" }, `${sc.value}/10`), " ", sc.message) : h("span", { class: "fm-block" }, "We have room to grow, and that is good news. Tap to see where money is waiting for you. 🌱")));
    kids.push(h("p", { class: "fm-cheer" }, "💬 " + FC.encourage(fin, cmp, today)[0]));
    const tiles = [["compare", "📊", "Compare months"], ["entries", "🧾", "My entries"], ["plan", "🗓️", "Plan"], ["debts", "💳", "Debts"], ["family", "👪", "Family"], ["mobile", "📲", "Mobile money"], ["leaks", "🔍", "Where money leaks"], ["transport", "🚌", "Transport check"], ["report", "📄", "Report"]];
    kids.push(h("div", { class: "fm-tiles" }, tiles.map(([pg, ic, l]) => h("button", { type: "button", class: "fm-tile", onclick: () => FM.go(pg) }, h("span", {}, ic), l))));
    return h("div", {}, kids);
  };

  // ---------- guided setup ----------
  FM.titles.setup = "Set up";
  const yn = [["yes", "Yes"], ["no", "No"]];
  const setupSteps = () => [
    { title: "Let's set up your money manager", hint: "About 3 minutes. One question at a time. Skip anything you're unsure about, you can add it later.", fields: [],
      extra: [{ label: "Skip for now", fn: async () => { fin.setupSkipped = true; await FM.save(); FM.home(); } }] },
    { title: "What do you earn each month?", hint: "Your take-home pay, after deductions.", skippable: true, fields: [{ key: "inAmt", type: "money", label: "Net amount", big: true, optional: true }, { key: "inName", type: "text", label: "What do you call it?", def: "Salary", optional: true, max: 40 }] },
    { title: "How does it usually arrive?", skippable: true, showIf: (v) => v.inAmt > 0, fields: [
      { key: "inFreq", type: "chips", label: "How often", def: "monthly", optional: true, options: [["monthly", "Monthly"], ["twice", "Twice a month"], ["weekly", "Weekly"], ["irregular", "Irregular"]] },
      { key: "inRel", type: "chips", label: "How steady", def: "steady", optional: true, options: [["steady", "Steady"], ["late", "Sometimes late"], ["irregular", "Up and down"]] }] },
    { title: "Your regular monthly bills", hint: "Add the others later in Settings.", skippable: true, fields: [
      { key: "rent", type: "money", label: "Rent & housing", optional: true }, { key: "insur", type: "money", label: "Health insurance, such as NHIMA (if any)", optional: true }] },
    { title: "Do you owe anyone money?", skippable: true, fields: [{ key: "owes", type: "chips", options: yn, autoNext: true }] },
    { title: "Tell us about that debt", showIf: (v) => v.owes === "yes", skippable: true, fields: [
      { key: "dName", type: "text", label: "Who or what is it?", max: 40, optional: true }, { key: "dBal", type: "money", label: "How much is left to pay?", optional: true }, { key: "dMin", type: "money", label: "Smallest payment each month", optional: true }] },
    { title: "What does it cost you?", hint: "Interest or penalty per month, in percent. Mobile money loans can be high.", showIf: (v) => v.owes === "yes", skippable: true, fields: [
      { key: "dRate", type: "dec", label: "Percent per month", optional: true, max2: 200 },
      { key: "dType", type: "chips", label: "What kind", def: "formal", optional: true, options: [["formal", "Bank or lender"], ["momo", "Mobile money credit"], ["family", "Family or friend"]] }] },
    { title: "Do you support family?", hint: "A regular amount, and a guess for emergencies over a year.", skippable: true, fields: [
      { key: "famM", type: "money", label: "Regular support each month", optional: true }, { key: "famY", type: "money", label: "Emergency requests in a year (guess)", optional: true }] },
    { title: "Do you pay school fees?", skippable: true, fields: [{ key: "school", type: "chips", options: yn, autoNext: true }] },
    { title: "About the school fees", showIf: (v) => v.school === "yes", skippable: true, fields: [
      { key: "sName", type: "text", label: "What is it called?", def: "School fees", optional: true, max: 40 }, { key: "sAmt", type: "money", label: "Amount still to pay", optional: true }, { key: "sDue", type: "date", label: "Next due date", def: FC.addMonths(TODAY().slice(0, 7), 2) + "-01" }] },
    { title: "How do you usually get around?", skippable: true, fields: [{ key: "mode", type: "chips", autoNext: true, options: [["bus", "Bus / minibus"], ["yango", "Yango"], ["bicycle", "Bicycle"], ["car", "Car or motorbike"], ["walk", "I walk"]] }] },
    { title: "What does a trip cost?", showIf: (v) => v.mode === "bus" || v.mode === "yango", skippable: true, fields: [
      { key: "trip", type: "money", label: "Cost of one trip", optional: true }, { key: "trips", type: "num", label: "Trips per day", def: 2, optional: true, max2: 20 }] },
    { title: (v) => `How much for fun each month?`, hint: (v) => (v.inAmt > 0 ? `A common guide is about 5 to 10% of income, so roughly ${FC.fmt(Math.round(v.inAmt * 0.05))} to ${FC.fmt(Math.round(v.inAmt * 0.1))}.` : "Money for outings and treats, guilt-free."), skippable: true, fields: [{ key: "fun", type: "money", label: "Fun budget", optional: true }] },
    { title: "Your savings", hint: "Emergency money you have today, and a target. A common goal is 3 months of costs.", skippable: true, fields: [
      { key: "emNow", type: "money", label: "Emergency savings now", optional: true }, { key: "emTarget", type: "money", label: "Your target", optional: true }] },
    { title: "How much will you save each month?", skippable: true, fields: [{ key: "savePlan", type: "money", label: "Monthly saving", optional: true }] },
    { title: "How often do you cash out mobile money?", skippable: true, fields: [{ key: "cash", type: "chips", autoNext: true, options: [["20", "Almost every day"], ["4", "About weekly"], ["3", "A few times a month"], ["1", "Once a month"]] }] },
    { title: "Mobile money fees", hint: "A rough guess of what you pay in fees each month.", showIf: (v) => Number(v.cash) >= 3, skippable: true, fields: [{ key: "momoFees", type: "money", label: "Fees per month", optional: true }] },
    { title: "How do you buy data?", skippable: true, fields: [{ key: "data", type: "chips", autoNext: true, options: [["bundles", "Small bundles"], ["plan", "A monthly plan"], ["both", "Both"], ["none", "Neither"]] }] },
    { title: "Your data spending", hint: "Ask your provider for a monthly unlimited price to see if switching saves you money.", showIf: (v) => v.data === "bundles" || v.data === "both", skippable: true, fields: [
      { key: "bundleM", type: "money", label: "Spent on small bundles per month", optional: true }, { key: "planPrice", type: "money", label: "Price of a monthly unlimited plan (if you know)", optional: true }] },
    { title: "Snacks and meals on the road", skippable: true, fields: [{ key: "snackFreq", type: "chips", autoNext: true, options: [["20", "Most days"], ["8", "A few times a week"], ["2", "Rarely"]] }] },
    { title: "What does one usually cost?", showIf: (v) => Number(v.snackFreq) >= 8, skippable: true, fields: [{ key: "snackPrice", type: "money", label: "Price of a snack or meal", optional: true }] },
    { title: "A little about your situation", hint: "This helps us judge your money fairly. We never share it.", skippable: true, fields: [
      { key: "people", type: "num", label: "People who depend on your income, including you", def: 1, optional: true, min: 1, max2: 30 },
      { key: "anchor", type: "chips", label: "Your income feels", optional: true, options: [["A", "Close to basic costs"], ["B", "Low to moderate"], ["C", "Comfortable"], ["D", "High"]] }] },
    { title: "Women's needs categories?", hint: "Show categories for sanitary products and makeup & beauty.", skippable: true, fields: [{ key: "women", type: "chips", autoNext: true, options: [["yes", "Yes, show them"], ["no", "No, thanks"]] }] },
    { title: "You're all set 🎉", hint: "You can change anything later in Settings. Add your first entry whenever you like.", doneLabel: "Go to my money", fields: [] },
  ];
  function applySetup(v) {
    const m = (n) => n || 0, s = fin.settings, p = fin.profile;
    if (v.inAmt > 0) fin.incomes.push({ id: FC.uid(), name: v.inName || "Salary", amt: v.inAmt, freq: v.inFreq || "monthly", rel: v.inRel || "steady", day: 1 });
    if (v.rent > 0) fin.recurring.push({ id: FC.uid(), name: "Rent", amt: v.rent, cat: "rent", day: 1 });
    if (v.insur > 0) fin.recurring.push({ id: FC.uid(), name: "Health insurance", amt: v.insur, cat: "insurance", day: 1 });
    if (v.owes === "yes" && v.dBal > 0) fin.debts.push({ id: FC.uid(), name: v.dName || "Debt", start: v.dBal, min: m(v.dMin), pref: m(v.dMin), rate: v.dRate || 0, day: 1, type: v.dType || "formal" });
    fin.family = { monthlyMinor: m(v.famM), emergencyYearMinor: m(v.famY) };
    if (v.school === "yes" && v.sAmt > 0) fin.bills.push({ id: FC.uid(), name: v.sName || "School fees", total: v.sAmt, due: v.sDue || "" });
    if (v.mode) p.commuteMode = v.mode;
    if (v.trip > 0) p.perTripMinor = v.trip;
    if (v.trips != null && v.mode !== "walk") p.tripsPerDay = Math.min(20, v.trips || 2);
    s.funValue = m(v.fun); s.emergencyStartMinor = m(v.emNow); s.emergencyTargetMinor = m(v.emTarget); s.savePlanMinor = m(v.savePlan);
    if (v.cash) p.cashoutsPerMonth = Number(v.cash);
    p.momoFeesMonthlyMinor = m(v.momoFees); p.bundleMonthlyMinor = m(v.bundleM);
    if (v.planPrice > 0) s.assume.planPriceMinor = v.planPrice;
    if (v.snackFreq && v.snackPrice > 0) p.snackMonthlyMinor = Number(v.snackFreq) * v.snackPrice;
    if (v.people >= 1) s.people = Math.min(30, v.people);
    if (v.anchor) p.anchor = v.anchor;
    s.women = v.women === "yes";
    fin.setupDone = true;
  }
  FM.pages.setup = () => wizard({ steps: setupSteps(), onCancel: FM.back, doneLabel: "Next", onDone: async (v) => { applySetup(v); await FM.save(); FM.flash = { title: "All set 🎉", lines: ["Your money manager is ready. Add your first entry whenever you like."] }; FM.home(); } });

  // ---------- opening and closing (works with the private dock) ----------
  function start() {
    try { fin = FC.normalize(window.dockApi?.ext.read("finance")); } catch (err) { console.error("Could not read money data:", err); fin = FC.empty(); }
    stack.length = 0; cur = { page: "home", params: {} };
    draw();
  }
  document.addEventListener("dock:open", () => start());
  document.addEventListener("dock:locked", () => { fin = null; stack.length = 0; $("money-root")?.replaceChildren(); });
  FM.start = start;
})();
