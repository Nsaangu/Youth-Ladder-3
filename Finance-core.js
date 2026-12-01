// ============================================================
// Youth Ladder Zambia: finance-core.js
// The brain of the Money Manager. Pure logic only: no screen code,
// no storage. All money is whole ngwee (K1 = 100). Dates are "YYYY-MM-DD".
// Exposes window.FinanceCore (FC).
// ============================================================
(() => {
  "use strict";
  const FC = {};

  // ---------- small helpers ----------
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const num = (n, lo, hi, def = 0) => (Number.isFinite(Number(n)) && n !== null && n !== "" ? clamp(Math.round(Number(n)), lo, hi) : def);
  const flt = (n, lo, hi, def) => (Number.isFinite(Number(n)) && n !== null && n !== "" ? clamp(Number(n), lo, hi) : def);
  const str = (s, max = 80) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const oneOf = (v, list, def) => (list.includes(v) ? v : def);
  const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + f(x), 0);
  const MONEY_MAX = 1e12;
  FC.MAX_TX = 6000;
  FC.uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));

  // ---------- dates ----------
  const pad2 = (n) => String(n).padStart(2, "0");
  FC.keyOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  FC.todayKey = () => FC.keyOf(new Date());
  FC.dayNum = (k) => { const [y, m, d] = k.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
  FC.keyFromNum = (n) => { const d = new Date(n * 86400000); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
  FC.isDateKey = (k) => typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k) && FC.keyFromNum(FC.dayNum(k)) === k;
  FC.monthOf = (k) => k.slice(0, 7);
  FC.dim = (mk) => { const [y, m] = mk.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  FC.addMonths = (mk, n) => { const [y, m] = mk.split("-").map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${pad2((t % 12) + 1)}`; };
  FC.monthLabel = (mk) => { const [y, m] = mk.split("-").map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }); };
  FC.monthsBetween = (fromKey, toKey) => { const a = FC.monthOf(fromKey).split("-").map(Number), b = FC.monthOf(toKey).split("-").map(Number); return (b[0] - a[0]) * 12 + (b[1] - a[1]); };

  // ---------- money ----------
  FC.fmt = (minor) => {
    const neg = minor < 0, a = Math.abs(Math.round(minor || 0));
    const w = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ","), f = a % 100;
    return (neg ? "-" : "") + "K" + w + (f ? "." + pad2(f) : "");
  };
  // "1,500.50", "K 200", "ZK200" -> ngwee. Empty -> 0. Invalid -> null.
  FC.parseMoney = (s) => {
    const t = String(s ?? "").replace(/^\s*(zmw|zk|k)\s*/i, "").replace(/[,\s]/g, "");
    if (t === "") return 0;
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(t)) return null;
    const [w, f = ""] = t.split(".");
    return Number(w) * 100 + Number((f + "00").slice(0, 2));
  };

  // ---------- reference numbers ----------
  // JCTR Basic Needs and Nutrition Basket, family of five in Lusaka, June 2026: K12,112.88.
  // It is only a starting point. People can change it in Settings.
  FC.BASKET_MINOR = 1211288;
  FC.BASKET_PEOPLE = 5;

  // ---------- categories ----------
  FC.CATEGORIES = [
    { id: "rent", name: "Rent & Housing", icon: "🏠", nature: "fixed", essential: true },
    { id: "food", name: "Food & Groceries", icon: "🛒", nature: "variable", essential: true,
      subs: [["groceries", "Groceries & market"], ["snack", "Snacks, takeaway, road food"], ["eatout", "Restaurant"]] },
    { id: "transport", name: "Transport", icon: "🚌", nature: "variable", essential: true,
      subs: [["bus", "Bus / minibus"], ["yango", "Yango / taxi"], ["bicycle", "Bicycle"], ["car", "Fuel / car / motorbike"], ["other", "Other"]] },
    { id: "school", name: "School & Education Fees", icon: "🎓", nature: "lump", essential: true },
    { id: "fun", name: "Entertainment", icon: "🎉", nature: "variable" },
    { id: "comms", name: "Communication & Internet", icon: "📱", nature: "variable", essential: true,
      subs: [["airtime", "Airtime"], ["bundle", "Small data bundle"], ["plan", "Monthly data plan"]] },
    { id: "health", name: "Healthcare", icon: "💊", nature: "variable", essential: true },
    { id: "insurance", name: "Health Insurance (e.g. NHIMA)", icon: "🩺", nature: "fixed", essential: true },
    { id: "family", name: "Family Support", icon: "👪", nature: "variable", essential: true,
      subs: [["regular", "Regular monthly"], ["emergency", "Emergency help"], ["gift", "Gift / contribution"]] },
    { id: "debt", name: "Debt Repayment", icon: "💳", nature: "fixed", essential: true,
      subs: [["instalment", "Instalment"], ["late", "Late fee / penalty"], ["interest", "Interest"]] },
    { id: "savings", name: "Savings & Investments", icon: "🐖", nature: "fixed", saving: true,
      subs: [["emergency", "Emergency fund"], ["goal", "Savings goal"], ["group", "Savings group"], ["invest", "Investment / asset"]] },
    { id: "momo", name: "Mobile Money Fees", icon: "📲", nature: "variable", subs: [["fee", "Transfer / cash-out fee"]] },
    { id: "misc", name: "Miscellaneous / Emergency", icon: "🧰", nature: "variable" },
    { id: "sanitary", name: "Sanitary & Hygiene Products", icon: "🧼", nature: "variable", essential: true, women: true },
    { id: "beauty", name: "Makeup & Beauty", icon: "💄", nature: "variable", women: true },
    { id: "daily", name: "Daily total (not itemised)", icon: "📒", nature: "variable", hidden: true },
  ];
  FC.KINDS = [["personal", "Me"], ["business", "Business"], ["family", "Family"], ["debt", "Debt"]];
  FC.NATURES = [["variable", "Everyday"], ["fixed", "Regular bill"], ["lump", "Big one-off"]];
  FC.cat = (fin, id) => FC.CATEGORIES.find((c) => c.id === id)
    || (String(id).startsWith("c:") ? { id, name: String(id).slice(2), icon: "🏷️", nature: "variable", custom: true } : { id: "misc", name: "Miscellaneous / Emergency", icon: "🧰", nature: "variable" });
  // categories to show in pickers (women's ones only if switched on; "daily" never)
  FC.visibleCats = (fin) => [
    ...FC.CATEGORIES.filter((c) => !c.hidden && (!c.women || fin.settings.women)),
    ...fin.customCats.map((n) => FC.cat(fin, "c:" + n)),
  ];

  // ---------- data model ----------
  FC.empty = () => ({
    v: 1, setupDone: false, setupSkipped: false,
    settings: {
      women: false, people: 1, basketMinor: FC.BASKET_MINOR, tierOverride: "",
      funMode: "amount", funValue: 0, funRollover: false,
      emergencyStartMinor: 0, emergencyTargetMinor: 0, savePlanMinor: 0,
      assume: { bulkPct: 1, planPriceMinor: 0, packedShare: 0.4, rideNeededShare: 0.5, rideBusRatio: 0.35, busFareMinor: 0, yangoFareMinor: 0, bikeBuyMinor: 0, bikeUpkeepMinor: 0, carMonthlyMinor: 0 },
    },
    profile: { commuteMode: "", perTripMinor: 0, tripsPerDay: 2, daysPerMonth: 22, cashoutsPerMonth: 0, momoFeesMonthlyMinor: 0, bundleMonthlyMinor: 0, snackMonthlyMinor: 0, anchor: "" },
    incomes: [], recurring: [], debts: [], bills: [], wallets: [],
    family: { monthlyMinor: 0, emergencyYearMinor: 0 },
    tx: [], history: {}, customCats: [], celebrated: {},
  });

  FC.normalize = (raw) => {
    const d = FC.empty();
    if (!raw || typeof raw !== "object") return d;
    const rs = raw.settings || {}, ra = rs.assume || {}, rp = raw.profile || {};
    const money = (n) => num(n, 0, MONEY_MAX);
    d.setupDone = raw.setupDone === true; d.setupSkipped = raw.setupSkipped === true;
    Object.assign(d.settings, {
      women: rs.women === true, people: num(rs.people, 1, 30, 1), basketMinor: num(rs.basketMinor, 100, MONEY_MAX, FC.BASKET_MINOR),
      tierOverride: oneOf(rs.tierOverride, ["A", "B", "C", "D"], ""), funMode: oneOf(rs.funMode, ["amount", "pct"], "amount"),
      funValue: num(rs.funValue, 0, MONEY_MAX), funRollover: rs.funRollover === true,
      emergencyStartMinor: money(rs.emergencyStartMinor), emergencyTargetMinor: money(rs.emergencyTargetMinor), savePlanMinor: money(rs.savePlanMinor),
    });
    Object.assign(d.settings.assume, {
      bulkPct: flt(ra.bulkPct, 0, 50, 1), planPriceMinor: money(ra.planPriceMinor), packedShare: flt(ra.packedShare, 0.05, 1, 0.4),
      rideNeededShare: flt(ra.rideNeededShare, 0, 1, 0.5), rideBusRatio: flt(ra.rideBusRatio, 0.05, 1, 0.35),
      busFareMinor: money(ra.busFareMinor), yangoFareMinor: money(ra.yangoFareMinor), bikeBuyMinor: money(ra.bikeBuyMinor), bikeUpkeepMinor: money(ra.bikeUpkeepMinor), carMonthlyMinor: money(ra.carMonthlyMinor),
    });
    Object.assign(d.profile, {
      commuteMode: oneOf(rp.commuteMode, ["bus", "yango", "bicycle", "car", "walk"], ""), perTripMinor: money(rp.perTripMinor),
      tripsPerDay: num(rp.tripsPerDay, 0, 20, 2), daysPerMonth: num(rp.daysPerMonth, 0, 31, 22), cashoutsPerMonth: num(rp.cashoutsPerMonth, 0, 200),
      momoFeesMonthlyMinor: money(rp.momoFeesMonthlyMinor), bundleMonthlyMinor: money(rp.bundleMonthlyMinor), snackMonthlyMinor: money(rp.snackMonthlyMinor),
      anchor: oneOf(rp.anchor, ["A", "B", "C", "D"], ""),
    });
    const list = (a, max, f) => { const out = []; for (const x of Array.isArray(a) ? a : []) { const v = x && typeof x === "object" ? f(x) : null; if (v) out.push(v); if (out.length >= max) break; } return out; };
    const id = (x) => (typeof x.id === "string" && x.id ? x.id.slice(0, 60) : FC.uid());
    const dayOf = (n) => num(n, 1, 31, 1);
    d.incomes = list(raw.incomes, 30, (x) => ({ id: id(x), name: str(x.name, 40) || "Income", amt: money(x.amt), freq: oneOf(x.freq, ["monthly", "twice", "weekly", "seasonal", "irregular", "oneoff"], "monthly"), rel: oneOf(x.rel, ["steady", "late", "irregular"], "steady"), day: dayOf(x.day) }));
    d.recurring = list(raw.recurring, 60, (x) => ({ id: id(x), name: str(x.name, 40) || "Bill", amt: money(x.amt), cat: str(x.cat, 40) || "misc", day: dayOf(x.day) }));
    d.debts = list(raw.debts, 30, (x) => ({ id: id(x), name: str(x.name, 40) || "Debt", start: money(x.start), min: money(x.min), pref: money(x.pref), rate: flt(x.rate, 0, 200, 0), day: dayOf(x.day), type: oneOf(x.type, ["formal", "momo", "family"], "formal") }));
    d.bills = list(raw.bills, 30, (x) => ({ id: id(x), name: str(x.name, 40) || "Big bill", total: money(x.total), due: FC.isDateKey(x.due) ? x.due : "" }));
    d.wallets = list(raw.wallets, 10, (x) => ({ id: id(x), name: str(x.name, 30) || "Wallet", bal: money(x.bal) }));
    d.family = { monthlyMinor: money(raw.family?.monthlyMinor), emergencyYearMinor: money(raw.family?.emergencyYearMinor) };
    d.customCats = [...new Set((Array.isArray(raw.customCats) ? raw.customCats : []).map((s) => str(s, 24)).filter(Boolean))].slice(0, 20);
    d.tx = list(raw.tx, 8000, (x) => {
      if (!FC.isDateKey(x.d) || !(x.type === "expense" || x.type === "income")) return null;
      const amt = num(x.amt, 0, MONEY_MAX); if (amt <= 0) return null;
      const cat = str(x.cat, 40) || "misc";
      return { id: id(x), d: x.d, type: x.type, amt, name: str(x.name, 60), cat, sub: str(x.sub, 20), kind: oneOf(x.kind, FC.KINDS.map((k) => k[0]), "personal"),
        nature: oneOf(x.nature, ["variable", "fixed", "lump"], FC.cat(d, cat).nature), note: str(x.note, 120), wd: money(x.wd), src: str(x.src, 40), ref: str(x.ref, 60) };
    });
    d.history = {};
    for (const k of Object.keys(raw.history && typeof raw.history === "object" ? raw.history : {}).slice(0, 120)) {
      if (/^\d{4}-\d{2}$/.test(k)) d.history[k] = { spent: money(raw.history[k]?.spent), received: money(raw.history[k]?.received) };
    }
    d.celebrated = {};
    for (const k of Object.keys(raw.celebrated && typeof raw.celebrated === "object" ? raw.celebrated : {}).slice(0, 100)) if (raw.celebrated[k] === true) d.celebrated[str(k, 40)] = true;
    return d;
  };

  // ---------- month totals and comparisons ----------
  // upTo = only count days 1..upTo (so "this month so far" can be compared fairly)
  FC.sumMonth = (fin, mk, upTo) => {
    const o = { spent: 0, received: 0, saved: 0, byCat: {}, byCatVar: {}, nExp: 0, nInc: 0, est: false };
    for (const t of fin.tx) {
      if (!t.d.startsWith(mk)) continue;
      if (upTo && Number(t.d.slice(8)) > upTo) continue;
      if (t.type === "income") { o.received += t.amt; o.nInc++; }
      else if (t.cat === "savings") o.saved += t.amt;
      else { o.spent += t.amt; o.nExp++; o.byCat[t.cat] = (o.byCat[t.cat] || 0) + t.amt; if (t.nature === "variable") o.byCatVar[t.cat] = (o.byCatVar[t.cat] || 0) + t.amt; }
    }
    const h = fin.history[mk], frac = upTo ? Math.min(1, upTo / FC.dim(mk)) : 1;
    if (!o.nExp && h?.spent) { o.spent = Math.round(h.spent * frac); o.est = true; }
    if (!o.nInc && h?.received) { o.received = Math.round(h.received * frac); o.est = true; }
    o.net = o.received - o.spent;
    return o;
  };
  FC.hasData = (s) => s.spent > 0 || s.received > 0;

  FC.bestMonth = (fin, curKey) => {
    const keys = new Set([...fin.tx.map((t) => t.d.slice(0, 7)), ...Object.keys(fin.history)]);
    let best = null;
    for (const k of keys) {
      if (k >= curKey) continue;
      const s = FC.sumMonth(fin, k);
      if (!FC.hasData(s)) continue;
      const score = s.received > 0 ? s.net : -s.spent;     // best saving, or lowest spending if no income was logged
      if (!best || score > best.score) best = { key: k, score };
    }
    return best ? best.key : null;
  };

  FC.compare = (fin, today) => {
    const mk = FC.monthOf(today), day = Number(today.slice(8));
    const make = (key, label) => (key ? { key, label, ...FC.sumMonth(fin, key, day), available: FC.hasData(FC.sumMonth(fin, key, day)) } : { key: null, label, available: false });
    const lastKey = FC.addMonths(mk, -1), yearKey = FC.addMonths(mk, -12), bestKey = FC.bestMonth(fin, mk);
    return {
      day, dim: FC.dim(mk), monthKey: mk, cur: { key: mk, label: FC.monthLabel(mk), ...FC.sumMonth(fin, mk, day) },
      last: make(lastKey, FC.monthLabel(lastKey)), lastYear: make(yearKey, FC.monthLabel(yearKey)),
      best: bestKey ? make(bestKey, FC.monthLabel(bestKey)) : { key: null, label: "Your best month", available: false },
    };
  };

  FC.loggingStreak = (fin, today) => {
    const days = new Set(fin.tx.map((t) => FC.dayNum(t.d))); const t = FC.dayNum(today);
    let n = days.has(t) ? t : days.has(t - 1) ? t - 1 : null, c = 0;
    if (n === null) return 0;
    while (days.has(n)) { c++; n--; }
    return c;
  };

  // Warm, never harsh. Returns up to three short messages.
  FC.encourage = (fin, cmp, today) => {
    const out = [], K = FC.fmt;
    const streak = FC.loggingStreak(fin, today);
    if (streak >= 3) out.push(`🔥 ${streak} days in a row of tracking. Small habits build big results.`);
    const { cur, last, best } = cmp;
    if (last.available && cur.spent > 0 && cur.spent < last.spent) out.push(`🎉 You have spent ${K(last.spent - cur.spent)} less than at this point last month. Lovely control!`);
    else if (last.available && cur.spent > last.spent * 1.1 && cur.spent > 0) out.push("💛 Spending is a little higher than this time last month. Small tweaks can balance it, and there is still time this month.");
    if (last.available) {
      let top = null;
      for (const c of Object.keys(last.byCat || {})) { const drop = (last.byCat[c] || 0) - (cur.byCat[c] || 0); if (drop > 0 && (!top || drop > top.drop)) top = { c, drop }; }
      if (top && top.drop >= 500) out.push(`👏 Your ${FC.cat(fin, top.c).name.toLowerCase()} spending is down ${K(top.drop)} compared with last month.`);
    }
    if (last.available && cur.received > 0 && cur.net > last.net) out.push(`💪 You are ${K(cur.net - last.net)} ahead of last month so far.`);
    if (best.available && cur.received > 0) out.push(cur.net >= best.net ? "🏆 You are on pace to match or beat your best month!" : `🌱 Your best month (${best.label}) shows what you can do. It is within reach.`);
    if (!out.length) out.push(FC.hasData(cur) ? "🌟 Every entry you add makes your picture clearer. You are doing the hard part: paying attention." : "🌟 Welcome! Add your first entry and your money picture starts to grow. You've got this.");
    return out.slice(0, 3);
  };

  // ---------- income and tiers ----------
  FC.FREQ = { monthly: 1, twice: 2, weekly: 4.33, seasonal: 1 / 6, irregular: 1, oneoff: 0 };
  FC.REL = { steady: 1, late: 0.9, irregular: 0.7 };
  FC.sourcesMonthly = (fin) => Math.round(sum(fin.incomes, (i) => i.amt * FC.FREQ[i.freq] * FC.REL[i.rel]));
  // A realistic month, not the best month: the lower of recent months and expected income
  FC.sustainableIncome = (fin, today) => {
    const mk = FC.monthOf(today), vals = [];
    for (let i = 1; i <= 3; i++) { const s = FC.sumMonth(fin, FC.addMonths(mk, -i)); if (s.received > 0) vals.push(s.received); }
    const src = FC.sourcesMonthly(fin);
    if (vals.length) { const avg = Math.round(sum(vals) / vals.length); return { amt: src > 0 ? Math.min(avg, src) : avg, basis: "history" }; }
    if (src > 0) return { amt: src, basis: "sources" };
    const cur = FC.sumMonth(fin, mk);
    return cur.received > 0 ? { amt: cur.received, basis: "this month" } : { amt: 0, basis: "none" };
  };
  FC.baseline = (fin) => Math.round((fin.settings.basketMinor / FC.BASKET_PEOPLE) * fin.settings.people);
  FC.TIERS = {
    A: { id: "A", label: "Close to basic living costs", mult: 2.0 },
    B: { id: "B", label: "Low to moderate income", mult: 1.5 },
    C: { id: "C", label: "Comfortable middle income", mult: 1.0 },
    D: { id: "D", label: "High income", mult: 0.6 },
  };
  FC.tier = (fin, income) => {
    const base = FC.baseline(fin), ratio = income > 0 && base > 0 ? income / base : 0;
    let id = fin.settings.tierOverride;
    if (!id) id = income > 0 ? (ratio < 1.15 ? "A" : ratio < 2 ? "B" : ratio < 4 ? "C" : "D") : fin.profile.anchor || "B";
    return { ...FC.TIERS[id], ratio, baseline: base, chosen: !!fin.settings.tierOverride };
  };

  // ---------- fun budget ----------
  FC.funBudget = (fin, income, today) => {
    const s = fin.settings, base = s.funMode === "pct" ? Math.round((income * s.funValue) / 100) : s.funValue;
    let rollover = 0;
    if (s.funRollover && base > 0) { const prev = FC.sumMonth(fin, FC.addMonths(FC.monthOf(today), -1)); if (FC.hasData(prev)) rollover = Math.max(0, base - (prev.byCat.fun || 0)); }
    return { base, rollover, total: base + rollover };
  };

  // ---------- leakage (money left on the table) ----------
  FC.WINDOW_DAYS = 30;
  FC.leaks = (fin, today) => {
    const t0 = FC.dayNum(today), a = fin.settings.assume, p = fin.profile;
    const win = fin.tx.filter((t) => t.type === "expense" && FC.dayNum(t.d) > t0 - FC.WINDOW_DAYS && FC.dayNum(t.d) <= t0);
    const pick = (cat, sub) => win.filter((t) => t.cat === cat && (!sub || t.sub === sub));
    const items = [], add = (id, label, amt, est, d) => { if (amt > 0) items.push({ id, label, amt: Math.round(amt), est, d }); };
    const income = FC.sustainableIncome(fin, today).amt;

    // 1. Mobile money: many small cash-outs versus one monthly withdrawal
    const fees = pick("momo", "fee"), feeSum = sum(fees, (t) => t.amt), withdrawn = sum(fees, (t) => t.wd);
    if (fees.length) {
      const baseline = withdrawn * a.bulkPct / 100;
      add("momo", "Mobile money fees", withdrawn > 0 ? Math.max(0, feeSum - baseline) : fees.length >= 4 ? feeSum * 0.3 : 0, false, { fees: feeSum, count: fees.length, withdrawn, baseline: Math.round(baseline) });
    } else if (p.momoFeesMonthlyMinor > 0 && p.cashoutsPerMonth >= 4) add("momo", "Mobile money fees", p.momoFeesMonthlyMinor * 0.3, true, { fees: p.momoFeesMonthlyMinor, count: p.cashoutsPerMonth, withdrawn: 0, baseline: 0 });

    // 2. Data: small bundles versus one fixed monthly plan
    const bundles = sum(pick("comms", "bundle"), (t) => t.amt), bundleAmt = bundles || p.bundleMonthlyMinor;
    if (a.planPriceMinor > 0) add("data", "Small data bundles", Math.max(0, bundleAmt - a.planPriceMinor), !bundles, { bundles: bundleAmt, plan: a.planPriceMinor });

    // 3. Food bought on the road versus packing from home
    const snacks = pick("food", "snack"), snackAmt = sum(snacks, (t) => t.amt) || p.snackMonthlyMinor;
    add("food", "Snacks and road food", snackAmt * (1 - a.packedShare), !snacks.length, { spent: snackAmt, packed: Math.round(snackAmt * a.packedShare), count: snacks.length });

    // 4. Ride-hailing premium (we assume about half of rides are genuinely needed)
    const rides = pick("transport", "yango"), buses = pick("transport", "bus");
    let rideSpent = sum(rides, (t) => t.amt), rideCount = rides.length, est = false;
    if (!rideSpent && p.commuteMode === "yango" && p.perTripMinor > 0) { rideCount = p.tripsPerDay * p.daysPerMonth; rideSpent = p.perTripMinor * rideCount; est = true; }
    if (rideSpent > 0) {
      const busFare = a.busFareMinor || (buses.length ? Math.round(sum(buses, (t) => t.amt) / buses.length) : 0) || Math.round((rideSpent / Math.max(1, rideCount)) * a.rideBusRatio);
      const premium = Math.max(0, rideSpent - rideCount * busFare);
      add("ride", "Ride-hailing (Yango)", premium * a.rideNeededShare, est, { spent: rideSpent, count: rideCount, busFare, premium });
    }

    // 5. Fun spending beyond the protected fun budget
    const fb = FC.funBudget(fin, income, today), funSpent = sum(pick("fun"), (t) => t.amt);
    if (fb.total > 0) add("fun", "Fun spending over your fun budget", Math.max(0, funSpent - fb.total), false, { spent: funSpent, budget: fb.total });

    // 6. Late fees and penalties
    const late = sum(pick("debt", "late"), (t) => t.amt);
    add("late", "Late fees and penalties", late, false, { spent: late });

    items.sort((x, y) => y.amt - x.amt);
    return { items, total: sum(items, (i) => i.amt), income };
  };

  // ---------- Savings Score ----------
  FC.scoreFor = (leakTotal, income, mult, gaps = 0) => {
    if (!(income > 0)) return null;
    const ratio = leakTotal / income, eff = ratio * mult * (1 + 0.1 * gaps);
    return { value: clamp(Math.round(10 * Math.exp(-3.5 * eff)), 1, 10), ratio, eff };
  };
  FC.scoreMessage = (v) => ({
    5: "You are right on track with the average saver.", 6: "Good.", 7: "Great.", 8: "Incredible.", 9: "you are of legend.",
    10: "YOU ARE WORLD CLASS! but remember, Money is only saved to later be ENJOYED or relieve stress in emergencies, don't just save to save for the sake of saving, but keep it up.",
  }[v] || "");
  FC.TIER_TEXT = {
    A: "Because your income is close to basic living costs, waste that would be harmless for someone earning more hits your financial safety much harder.",
    B: "Because your income leaves only a little room beyond the basics, money that leaks away matters more than it would with a bigger income.",
    C: "You have some breathing room, so leaks are less risky for your basics, but fixing them still grows your savings quickly.",
    D: "Your income gives you plenty of breathing room, so leaks hurt less, but recapturing them still builds your savings faster.",
  };
  FC.ACTIONS = {
    momo: "Plan one bigger mobile money cash-out each month and pay routine costs in cash. (Trade-off: you carry more cash, so keep it safe.)",
    data: "Switch from many small bundles to one fixed monthly plan. (Trade-off: less flexibility when you are short on cash.)",
    food: "Pack lunch and snacks from home on most work or school days. (Trade-off: needs some planning and prep time.)",
    ride: "Use the bus for routine trips and keep Yango for night, rain or heavy loads. (Trade-off: more waiting and less comfort.)",
    fun: "Plan your outings against your fun budget and choose low-cost options once it runs low. (Trade-off: fewer spontaneous plans.)",
    late: "Pay a few days before the due date, even a small amount, to avoid penalties. (Trade-off: you plan your cash a little earlier.)",
  };
  FC.LOW_COST_FUN = ["a walk or football with friends", "a movie night at home", "a church, club or community event", "cooking together instead of eating out"];

  FC.planningChecks = (fin, today) => {
    const em = FC.emergency(fin, today);
    const lateDebt = FC.leaks(fin, today).items.some((i) => i.id === "late");
    return [
      { ok: fin.family.monthlyMinor > 0 || fin.family.emergencyYearMinor > 0, text: "Family support is planned" },
      { ok: em.monthsCovered >= 1, text: "Emergency fund covers at least 1 month" },
      { ok: !lateDebt, text: "No late fees or penalties this month" },
      { ok: fin.settings.funValue > 0, text: "A fun budget is set" },
    ];
  };
  FC.daysLogged = (fin, today) => {
    const t0 = FC.dayNum(today);
    return new Set(fin.tx.filter((t) => t.type === "expense" && FC.dayNum(t.d) > t0 - FC.WINDOW_DAYS && FC.dayNum(t.d) <= t0).map((t) => t.d)).size;
  };
  FC.score = (fin, today) => {
    const lk = FC.leaks(fin, today), tier = FC.tier(fin, lk.income);
    const gaps = FC.planningChecks(fin, today).filter((c) => !c.ok).length;
    const s = FC.scoreFor(lk.total, lk.income, tier.mult, gaps);
    if (!s) return { ready: false, tier, leaks: lk };
    // A rating needs real evidence: 5 days of tracking, or setup answers that already show leaks.
    // The very top ratings unlock after a week (9) and two weeks (10) of tracking.
    const days = FC.daysLogged(fin, today);
    if (days < 5 && !(fin.setupDone && lk.items.length)) return { ready: false, needDays: 5 - days, days, tier, leaks: lk };
    const cap = days >= 14 ? 10 : days >= 7 ? 9 : 8;
    const top = lk.items.slice(0, 3), recapture = sum(top, (i) => i.amt);
    const after = FC.scoreFor(Math.max(0, lk.total - recapture), lk.income, tier.mult, gaps);
    const v = Math.min(s.value, cap), v2 = Math.min(after.value, cap);
    return {
      ready: true, value: v, show: v >= 5, message: FC.scoreMessage(v), ratio: s.ratio, tier, leaks: lk, days, capped: s.value > cap,
      top, recapture, projected: { value: v2, show: v2 >= 5, message: FC.scoreMessage(v2) }, gaps,
    };
  };

  // ---------- debts ----------
  FC.debtPaid = (fin, id) => sum(fin.tx.filter((t) => t.type === "expense" && t.ref === id), (t) => t.amt);
  FC.debtBalance = (fin, d) => Math.max(0, d.start - FC.debtPaid(fin, d.id));
  FC.payoff = (balance, ratePct, payment) => {
    if (balance <= 0) return { months: 0, interest: 0 };
    if (!(payment > 0)) return { months: null, interest: 0 };
    let bal = balance, interest = 0;
    for (let m = 1; m <= 600; m++) {
      const i = Math.round((bal * ratePct) / 100);
      if (payment <= i) return { months: null, interest };
      bal = bal + i - payment; interest += i;
      if (bal <= 0) return { months: m, interest };
    }
    return { months: null, interest };
  };
  // Expensive, penalty-prone debt first: mobile-money credit, then highest rate, family loans last
  FC.debtOrder = (fin) => [...fin.debts].map((d) => ({ d, bal: FC.debtBalance(fin, d) })).filter((x) => x.bal > 0)
    .sort((a, b) => (b.d.type === "momo") - (a.d.type === "momo") || (a.d.type === "family") - (b.d.type === "family") || b.d.rate - a.d.rate || a.bal - b.bal);

  // ---------- big bills (school fees and other lump sums) ----------
  FC.billView = (fin, b, today) => {
    const paid = sum(fin.tx.filter((t) => t.type === "expense" && t.ref === b.id), (t) => t.amt);
    const remaining = Math.max(0, b.total - paid);
    const months = b.due ? FC.monthsBetween(today, b.due) : 0;
    const overdue = b.due && b.due < today && remaining > 0;
    return { remaining, paid, overdue, months, perMonth: remaining > 0 && b.due ? Math.ceil(remaining / Math.max(1, months)) : 0 };
  };

  // ---------- emergency fund ----------
  FC.emergencyBalance = (fin) => fin.settings.emergencyStartMinor + sum(fin.tx.filter((t) => t.cat === "savings" && t.sub === "emergency"), (t) => t.amt);

  // ---------- budget in the strict order of priority ----------
  const ESSENTIAL_FIXED = ["rent", "insurance"], CRITICAL = ["school", "family", "debt"], EVERYDAY = ["food", "transport", "health", "comms", "sanitary"];
  FC.avgMonthly = (fin, today, f) => {
    const mk = FC.monthOf(today), vals = [];
    for (let i = 1; i <= 3; i++) { const s = FC.sumMonth(fin, FC.addMonths(mk, -i)); if (FC.hasData(s) && !s.est) vals.push(f(s)); }
    return vals.length ? Math.round(sum(vals) / vals.length) : null;
  };
  FC.plan = (fin, today) => {
    const inc = FC.sustainableIncome(fin, today), income = inc.amt, mk = FC.monthOf(today);
    const rec = (cats, not = false) => sum(fin.recurring.filter((r) => cats.includes(r.cat) !== not), (r) => r.amt);
    const bills = sum(fin.bills, (b) => FC.billView(fin, b, today).perMonth);
    const debtMin = sum(FC.debtOrder(fin), (x) => x.d.min);
    const essentialFixed = rec(ESSENTIAL_FIXED), critical = rec(CRITICAL) + bills + fin.family.monthlyMinor + debtMin;
    const planned = fin.settings.savePlanMinor;
    const everyday = FC.avgMonthly(fin, today, (s) => sum(EVERYDAY, (c) => s.byCatVar[c] || 0))
      ?? sum(EVERYDAY, (c) => FC.sumMonth(fin, mk).byCatVar[c] || 0);
    const otherBills = rec([...ESSENTIAL_FIXED, ...CRITICAL], true);
    const fun = FC.funBudget(fin, income, today).total;
    const rows = [
      { id: "fixed", label: "Essential fixed bills", note: "rent, utilities, insurance", amt: essentialFixed },
      { id: "critical", label: "Critical commitments", note: "school fees, family support, minimum debt payments", amt: critical },
      { id: "savings", label: "Planned savings", note: "emergency fund", amt: planned },
      { id: "everyday", label: "Everyday essentials", note: "food, transport, health, airtime", amt: everyday + otherBills },
      { id: "fun", label: "Protected fun budget", note: "enjoy it, guilt-free", amt: fun },
    ];
    const buffer = income - sum(rows, (r) => r.amt);
    // safe-to-spend per day: what is left for everyday spending after the commitments above
    const dim = FC.dim(mk), day = Number(today.slice(8)), daysLeft = dim - day + 1;
    const spentVar = sum(fin.tx.filter((t) => t.type === "expense" && t.d.startsWith(mk) && t.nature === "variable" && t.cat !== "savings"), (t) => t.amt);
    const allowance = income - essentialFixed - critical - planned;
    const perDay = income > 0 ? Math.max(0, Math.floor((allowance - spentVar) / daysLeft)) : null;
    return { income, basis: inc.basis, rows, buffer, perDay, daysLeft, spentVar, commitments: essentialFixed + critical + planned, everyday: everyday + otherBills, fun };
  };

  FC.emergency = (fin, today) => {
    const balance = FC.emergencyBalance(fin), pl = FC.plan(fin, today);
    const monthly = pl.rows[0].amt + pl.rows[1].amt + pl.rows[3].amt;
    const target = fin.settings.emergencyTargetMinor || monthly * 3;
    return { balance, target, essentialMonthly: monthly, monthsCovered: monthly > 0 ? balance / monthly : 0, pct: target > 0 ? Math.min(100, Math.round((balance / target) * 100)) : 0 };
  };

  // ---------- forecasts and outlook ----------
  FC.forecast = (fin, today) => {
    const pl = FC.plan(fin, today), vals = [], mk = FC.monthOf(today);
    for (let i = 1; i <= 3; i++) { const s = FC.sumMonth(fin, FC.addMonths(mk, -i)); if (FC.hasData(s) && !s.est && s.received > 0) vals.push(s.net); }
    const net = vals.length ? Math.round(sum(vals) / vals.length) : Math.round(pl.buffer);
    const start = FC.emergencyBalance(fin);
    return { net, basis: vals.length ? "your last months" : "your plan", rows: [1, 3, 6, 12].map((m) => ({ months: m, amt: start + net * m })) };
  };
  FC.outlook = (fin, today) => {
    const pl = FC.plan(fin, today), mk = FC.monthOf(today), rows = [];
    for (let i = 0; i < 3; i++) {
      const key = FC.addMonths(mk, i);
      const due = fin.bills.map((b) => ({ b, v: FC.billView(fin, b, today) })).filter((x) => x.b.due && x.b.due.startsWith(key) && x.v.remaining > 0).map((x) => ({ name: x.b.name, amt: x.v.remaining }));
      const dueSum = sum(due, (x) => x.amt);
      rows.push({ key, label: FC.monthLabel(key), income: pl.income, commitments: pl.commitments, everyday: pl.everyday + pl.fun, net: pl.income - pl.commitments - pl.everyday - pl.fun, due, stress: due.length > 1 || (pl.income > 0 && dueSum > pl.income * 0.5) });
    }
    return rows;
  };

  FC.afford = (fin, today, amount, months) => {
    const pl = FC.plan(fin, today), em = FC.emergency(fin, today), per = Math.ceil(amount / Math.max(1, months));
    const soon = fin.bills.map((b) => ({ b, v: FC.billView(fin, b, today) })).filter((x) => x.v.remaining > 0 && x.b.due && FC.dayNum(x.b.due) - FC.dayNum(today) <= 60);
    let verdict = "wait", text = "This is more than your plan can carry right now. Waiting or saving towards it would be kinder to your stability.";
    if (pl.income <= 0) { verdict = "unknown"; text = "Add your income first so we can check this properly."; }
    else if (per <= pl.buffer * 0.5) { verdict = "ok"; text = "This looks comfortable inside your plan."; }
    else if (per <= pl.buffer) { verdict = "tight"; text = "Possible, but it uses most of your spare money."; }
    else if (months <= 1 && amount <= pl.buffer + em.balance * 0.2) { verdict = "dip"; text = "You could do it, but it would dip into your emergency savings."; }
    const notes = [];
    if (soon.length) notes.push(`School or big bills due within 60 days: ${soon.map((x) => x.b.name).join(", ")}.`);
    if (fin.debts.length) notes.push("Check your debt payments still fit this month.");
    if (fin.family.monthlyMinor > 0 || fin.family.emergencyYearMinor > 0) notes.push("Keep your family support plan in mind.");
    if (em.monthsCovered < 1) notes.push("Your emergency fund is under one month, so protect it.");
    return { verdict, text, per, buffer: pl.buffer, notes };
  };

  // ---------- transport ----------
  FC.transport = (o) => {
    const rows = [], add = (id, label, monthly, note) => rows.push({ id, label, monthly, daily: Math.round(monthly / Math.max(1, o.days)), annual: monthly * 12, note });
    const trips = o.trips * o.days;
    if (o.bus > 0) add("bus", "Bus / minibus", o.bus * trips, "Cheapest per trip. Waiting time, crowding and rainy-season delays.");
    if (o.yango > 0) add("yango", "Yango / ride-hailing", o.yango * trips, "Fast and comfortable. Surge pricing can double a fare.");
    if (o.bikeBuy > 0 || o.bikeUpkeep > 0) add("bicycle", "Bicycle", Math.round(o.bikeBuy / 24) + o.bikeUpkeep, "Almost no fares and good for health. Rain, long distances, heavy loads, safety and theft are the limits. Cost shown spreads the purchase over 24 months.");
    if (o.car > 0) add("car", "Own car or motorbike", o.car, "Most flexible. Fuel, servicing, tyres, insurance, parking and breakdown risk all add up.");
    const cur = rows.find((r) => r.id === o.current);
    for (const r of rows) r.save = cur ? cur.monthly - r.monthly : null;
    return rows;
  };
  FC.transportAdvice = (rows, o) => {
    if (!rows.length) return "Fill in what you know about each option to compare them.";
    const get = (id) => rows.find((r) => r.id === id);
    const cheapest = [...rows].sort((a, b) => a.monthly - b.monthly)[0];
    if (o.needs && get("yango")) return "Use the bus or your cheapest option for routine trips, and keep Yango for the night, heavy-load or rainy trips you really need it for.";
    if (o.distance === "short" && get("bicycle") && cheapest.id === "bicycle") return "A bicycle looks best for a short commute: lowest cost and good for your health. Keep a bus or Yango option for rainy days.";
    if (o.distance === "long" && cheapest.id === "bicycle") return "The bicycle is cheapest on paper, but a long commute may be tiring and risky. The bus is probably the best practical choice.";
    return `${cheapest.label} is the most affordable practical option for you right now.`;
  };

  // ---------- risks ----------
  FC.risks = (fin, today) => {
    const out = [], pl = FC.plan(fin, today), em = FC.emergency(fin, today), K = FC.fmt;
    if (fin.incomes.some((i) => i.rel !== "steady")) out.push("Some of your income can arrive late, so keep a small buffer for slow months.");
    for (const x of FC.debtOrder(fin)) if (x.d.rate >= 10 || x.d.type === "momo") { out.push(`${x.d.name} is expensive credit. Paying it down first saves the most.`); break; }
    if (pl.income > 0 && em.monthsCovered < 1) out.push("Your emergency fund covers less than a month of essentials.");
    if (pl.income > 0 && pl.buffer < 0) out.push(`Your plan is ${K(-pl.buffer)} over your income each month.`);
    if (pl.income > 0 && fin.family.monthlyMinor > pl.income * 0.3) out.push("Family support is over 30% of your income. A fixed monthly amount can protect you.");
    for (const b of fin.bills) { const v = FC.billView(fin, b, today); if (v.overdue) out.push(`${b.name} is past its due date.`); else if (v.remaining > 0 && b.due && FC.dayNum(b.due) - FC.dayNum(today) <= 45) out.push(`${b.name} is due soon (${K(v.remaining)} left).`); }
    return out.slice(0, 5);
  };

  // ---------- messages after saving an entry ----------
  FC.insightsAfter = (fin, t, today) => {
    const out = [], K = FC.fmt, mk = FC.monthOf(today), cur = FC.sumMonth(fin, mk);
    if (t.type === "income") { out.push(`Money in this month: ${K(cur.received)}. Left so far: ${K(cur.net)}.`); return out; }
    const todaySpent = sum(fin.tx.filter((x) => x.type === "expense" && x.d === today && x.cat !== "savings"), (x) => x.amt);
    out.push(`Today's daily cost so far: ${K(todaySpent)}.`);
    const inc = FC.sustainableIncome(fin, today).amt, fb = FC.funBudget(fin, inc, today);
    if (t.cat === "fun" && fb.total > 0 && (cur.byCat.fun || 0) >= fb.total) out.push("You have used your fun budget for this month. No stress, just plan the rest. Try " + FC.LOW_COST_FUN[Math.floor(Math.random() * FC.LOW_COST_FUN.length)] + ".");
    else if (t.cat === "momo") out.push(`Mobile money fees this month: ${K(cur.byCat.momo || 0)}.`);
    else if (t.cat === "transport" && t.sub === "yango") out.push("Tip: the bus for routine trips and Yango for the ones you really need can save a lot.");
    return out.slice(0, 2);
  };

  // ---------- export ----------
  const csvCell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  FC.toCSV = (fin) => {
    const head = ["date", "type", "amount_ZK", "category", "subtype", "description", "for", "kind", "note"];
    const rows = [...fin.tx].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).map((t) => [t.d, t.type, (t.amt / 100).toFixed(2), FC.cat(fin, t.cat).name, t.sub, t.name, t.kind, t.nature, t.note]);
    return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
  };

  window.FinanceCore = FC;
})();
