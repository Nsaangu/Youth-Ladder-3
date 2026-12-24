// ============================================================
// Youth Ladder Zambia: finance-pages.js
// The insight, planning and settings screens of the Money Manager.
// Loads after finance-ui.js and adds pages to FM.pages.
// ============================================================
(() => {
  "use strict";
  const FM = window.FM, FC = FM.FC, P = FM.pages, T = FM.titles;
  const { h, btn, card, note } = FM;
  const K = FC.fmt, today = () => FC.todayKey();
  const fin = () => FM.fin();
  Object.assign(T, { compare: "Compare months", score: "Savings Score", leaks: "Where money leaks", transport: "Transport check", debts: "Debts", family: "Family support", mobile: "Mobile money",
    plan: "My plan", bills: "Big bills", outlook: "Look ahead", afford: "Can I afford it?", report: "Report", settings: "Settings", incomes: "Income sources", recurring: "Regular bills",
    fun: "Fun budget", cats: "Categories", assume: "My numbers", tier: "My income level", rough: "Add past totals" });
  const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
  const sec = (title, kids, open) => h("details", { class: "fm-sec", open: open ? "" : null }, h("summary", {}, title), kids);
  const row = (label, value, cls = "") => h("div", { class: "fm-kv " + cls }, h("span", {}, label), h("b", {}, value));
  const compactK = (minor) => { const k = minor / 100; return k >= 1e6 ? (k / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : k >= 1000 ? (k / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(Math.round(k)); };

  // ---------- simple SVG bar chart: two bars per group ----------
  const NS = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k of Object.keys(attrs || {})) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; };
  function groupedBars(groups, aName, bName, label) {
    const W = 320, H = 170, left = 6, bottom = 26, top = 18, max = Math.max(1, ...groups.flatMap((g) => [g.a, g.b]));
    const gw = (W - left - 6) / groups.length, bw = Math.min(26, gw * 0.36), y = (v) => H - bottom - (v / max) * (H - bottom - top);
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "fm-chart", role: "img", "aria-label": label });
    s.append(svg("line", { x1: left, y1: H - bottom, x2: W - 4, y2: H - bottom, class: "fm-axis" }));
    groups.forEach((g, i) => {
      const cx = left + i * gw + gw / 2;
      for (const [v, dx, cls] of [[g.a, -bw - 1, "fm-a"], [g.b, 1, "fm-b"]]) {
        s.append(svg("rect", { x: cx + dx, y: y(v), width: bw, height: Math.max(0, H - bottom - y(v)), rx: 3, class: cls }));
        if (v > 0) s.append(svg("text", { x: cx + dx + bw / 2, y: y(v) - 3, "text-anchor": "middle", class: "fm-val" }, compactK(v)));
      }
      s.append(svg("text", { x: cx, y: H - 8, "text-anchor": "middle", class: "fm-lab" }, g.label));
    });
    return h("div", {}, s, h("div", { class: "fm-legend" }, h("span", { class: "fm-dot a" }), aName, h("span", { class: "fm-dot b" }), bName));
  }

  // ---------- compare months ----------
  P.compare = (p) => {
    const f = fin(), cmp = FC.compare(f, today()), sel = p.with || "last", cur = cmp.cur;
    const other = { last: cmp.last, lastYear: cmp.lastYear, best: cmp.best }[sel];
    const kids = [card(h("b", {}, "💬 Encouragement"), FC.encourage(f, cmp, today()).map((m) => h("p", {}, m)))];
    kids.push(FM.chips([["last", "Last month"], ["lastYear", "Same month last year"], ["best", "My best month"]], sel, (v) => FM.swap("compare", { with: v })));
    if (!other.available) {
      kids.push(card(note(sel === "best" ? "Your best month shows up once you have a finished month with entries." : "There is nothing for that month yet. You can add rough totals to compare right away."),
        sel === "best" ? null : btn("Add rough totals", () => FM.go("rough"))));
      return h("div", {}, kids);
    }
    kids.push(note(`Comparing days 1 to ${cmp.day} of ${cur.label} with the same days of ${other.label}${other.est ? " (rough totals)" : ""}.`));
    const groups = [{ label: "Received", a: cur.received, b: other.received }, { label: "Spent", a: cur.spent, b: other.spent }, { label: "Left", a: Math.max(0, cur.net), b: Math.max(0, other.net) }];
    kids.push(card(h("b", {}, "The big picture"), groupedBars(groups, "This month", other.label, "Received, spent and left this month compared"),
      cur.net < 0 ? note(`This month is ${K(-cur.net)} over what you have received so far.`) : null));
    const ids = [...new Set([...Object.keys(cur.byCat), ...Object.keys(other.byCat || {})])].sort((a, b) => Math.max(cur.byCat[b] || 0, other.byCat?.[b] || 0) - Math.max(cur.byCat[a] || 0, other.byCat?.[a] || 0)).slice(0, 5);
    if (ids.length) {
      kids.push(card(h("b", {}, "Where it went"), groupedBars(ids.map((id) => ({ label: FC.cat(f, id).icon, a: cur.byCat[id] || 0, b: other.byCat?.[id] || 0 })), "This month", other.label, "Top spending categories compared"),
        h("div", { class: "fm-list" }, ids.map((id) => row(`${FC.cat(f, id).icon} ${FC.cat(f, id).name}`, `${K(cur.byCat[id] || 0)} vs ${K(other.byCat?.[id] || 0)}`)))));
    }
    return h("div", {}, kids);
  };
  P.rough = () => FM.wizard({ onCancel: FM.back, doneLabel: "Save", values: { month: FC.addMonths(FC.monthOf(today()), -1) }, steps: [
    { title: "Which month?", hint: "A rough total is fine. It lets you compare right away.", fields: [{ key: "month", type: "month", label: "Month" }] },
    { title: "Roughly how much?", fields: [{ key: "spent", type: "money", label: "Total spent", optional: true }, { key: "received", type: "money", label: "Total received", optional: true }] }],
    onDone: async (v) => { fin().history[v.month] = { spent: v.spent || 0, received: v.received || 0 }; await FM.save(); FM.toast("Saved"); FM.back(); } });

  // ---------- Savings Score ----------
  P.score = () => {
    const f = fin(), sc = FC.score(f, today());
    if (!sc.ready && sc.needDays) return card(h("b", {}, "Your Savings Score is on its way 🌱"), h("p", {}, `Log a few more days of spending so your score reflects real life (${sc.days} of 5 days so far).`), FM.bar((sc.days / 5) * 100), btn("Add spending", () => FM.go("spend")));
    if (!sc.ready) return card(h("b", {}, "Your Savings Score"), note("Add your income first (Settings, then Income sources), plus a few entries, and your score appears here."), btn("Add my income", () => FM.go("incomes")));
    const kids = [];
    kids.push(card(sc.show
      ? [h("div", { class: "fm-big" }, `${sc.value}/10`), h("p", { class: "fm-score-msg" }, sc.message)]
      : [h("div", { class: "fm-big small" }, "We have room to grow 🌱"), h("p", {}, "That is good news: it means there is money you can win back. Here is where it is hiding, and how to get it.")]));
    kids.push(card(h("b", {}, sc.tier.label), h("p", {}, FC.TIER_TEXT[sc.tier.id]), sc.tier.chosen ? note("You chose this income level yourself.") : null));
    kids.push(card(row("Money left on the table each month", K(sc.leaks.total)), row("As a share of your income", `${(sc.ratio * 100).toFixed(sc.ratio < 0.1 ? 1 : 0)}%`), row("Your income tier", sc.tier.label)));
    if (sc.top.length) {
      kids.push(card(h("b", {}, "Your top leaks"), sc.top.map((i) => row(i.label, K(i.amt) + (i.est ? " (estimate)" : ""))),
        h("p", { class: "fm-good" }, `Fixing these could recapture about ${K(sc.recapture)} a month.`),
        h("p", {}, sc.projected.show ? (sc.show ? `After fixing them your score could be ${sc.projected.value}/10: ${sc.projected.message}` : `After fixing them you could reach: ${sc.projected.message}`) : "After fixing them, you would be well on your way to a stronger score.")));
      kids.push(card(h("b", {}, "What you can do"), sc.top.slice(0, 3).map((i) => h("p", {}, "• " + FC.ACTIONS[i.id]))));
    } else kids.push(card(h("p", { class: "fm-good" }, "No avoidable leaks found right now. Lovely work! 🎉")));
    kids.push(sec("How this works", [
      note("We add up avoidable costs from the last 30 days: extra mobile money fees, small data bundles versus one plan, road food versus packing, avoidable ride-hailing, fun over your budget and late fees. The same waste weighs more when your income is close to basic living costs."),
      h("div", {}, FC.planningChecks(f, today()).map((c) => h("p", {}, (c.ok ? "✅ " : "⬜ ") + c.text))),
      note("Planning gaps slightly raise the risk. Estimates are labelled, and you can refine the numbers in Settings."),
      sc.capped ? note("Keep logging: the very top ratings unlock after a week or two of tracking.") : null,
      btn("Edit my numbers", () => FM.go("assume"), "fm-btn-ghost")]));
    return h("div", {}, kids);
  };

  // ---------- leaks ----------
  const explain = (i) => {
    const d = i.d, est = i.est ? " (based on your setup answers)" : "";
    return {
      momo: `You paid ${K(d.fees)} in fees across ${d.count} cash-outs${est}. ${d.withdrawn ? `One monthly withdrawal of the same total could cost about ${K(d.baseline)}.` : "Add how much you withdrew when you log a fee to see a sharper estimate."}`,
      data: `You spent ${K(d.bundles)} on small bundles${est}. A fixed monthly plan costs about ${K(d.plan)}.`,
      food: `You spent ${K(d.spent)} on snacks and road food${est}${d.count ? ` over ${d.count} purchases` : ""}. Packing from home could cost about ${K(d.packed)}.`,
      ride: `You spent ${K(d.spent)} on ride-hailing${est} (${d.count} trips). The bus for the same trips is about ${K(d.busFare)} each. We count only half the extra cost, because some rides are truly needed.`,
      fun: `You spent ${K(d.spent)} on fun against a budget of ${K(d.budget)}. Low-cost ideas: ${FC.LOW_COST_FUN.join(", ")}.`,
      late: `Late fees and penalties cost you ${K(d.spent)} this month.`,
    }[i.id];
  };
  P.leaks = () => {
    const lk = FC.leaks(fin(), today());
    if (!lk.items.length) return card(h("p", { class: "fm-good" }, "No leaks found in the last 30 days. 🎉"), note("Keep logging your spending and we will keep watching."));
    return h("div", {}, note("Tap a row to see the details. This is money left on the table, not a failure."),
      lk.items.map((i) => h("details", { class: "fm-sec" }, h("summary", {}, `${i.label}: ${K(i.amt)}${i.est ? " (estimate)" : ""}`), h("p", {}, explain(i)), h("p", { class: "fm-tip" }, "💡 " + FC.ACTIONS[i.id]))),
      card(row("Total each month", K(lk.total))));
  };

  // ---------- transport ----------
  const avgLogged = (sub) => { const t0 = FC.dayNum(today()), xs = fin().tx.filter((t) => t.type === "expense" && t.cat === "transport" && t.sub === sub && FC.dayNum(t.d) > t0 - 90); return xs.length ? Math.round(sum(xs, (t) => t.amt) / xs.length) : 0; };
  const tInputs = () => {
    const f = fin(), a = f.settings.assume, p = f.profile;
    return { mode: p.commuteMode || "bus", trips: p.tripsPerDay || 2, days: p.daysPerMonth || 22,
      bus: a.busFareMinor || avgLogged("bus") || (p.commuteMode === "bus" ? p.perTripMinor : 0), yango: a.yangoFareMinor || avgLogged("yango") || (p.commuteMode === "yango" ? p.perTripMinor : 0),
      bikeBuy: a.bikeBuyMinor, bikeUpkeep: a.bikeUpkeepMinor, car: a.carMonthlyMinor };
  };
  const tSteps = () => [
    { title: "How do you get around now?", fields: [{ key: "mode", type: "chips", options: [["bus", "Bus"], ["yango", "Yango"], ["bicycle", "Bicycle"], ["car", "Car / motorbike"], ["walk", "I walk"]] },
      { key: "trips", type: "num", label: "Trips per day", max2: 20, optional: true }, { key: "days", type: "num", label: "Days per month", max2: 31, optional: true }] },
    { title: "What does one trip cost?", hint: "Leave blank what you don't know.", skippable: true, fields: [{ key: "bus", type: "money", label: "Bus / minibus", optional: true }, { key: "yango", type: "money", label: "Yango", optional: true }] },
    { title: "Bicycle or your own vehicle?", hint: "Optional. A bicycle's price is spread over 24 months.", skippable: true, fields: [{ key: "bikeBuy", type: "money", label: "Bicycle price", optional: true }, { key: "bikeUpkeep", type: "money", label: "Bicycle upkeep per month", optional: true }, { key: "car", type: "money", label: "Car or motorbike total per month (fuel, service, insurance)", optional: true }] },
    { title: "Two quick questions", doneLabel: "Compare", fields: [{ key: "distance", type: "chips", label: "How far is your usual trip?", def: "medium", options: [["short", "Short (under 5 km)"], ["medium", "Medium"], ["long", "Long"]] },
      { key: "needs", type: "chips", label: "Do you travel at night or carry heavy loads?", def: "no", options: [["no", "Not usually"], ["yes", "Yes, often"]] }] }];
  P.transport = (p) => {
    const f = fin(), o = { ...tInputs(), ...(FM.tmp?.transport || {}) };
    const rows = FC.transport({ trips: o.trips, days: o.days, bus: o.bus, yango: o.yango, bikeBuy: o.bikeBuy, bikeUpkeep: o.bikeUpkeep, car: o.car, current: o.mode });
    const edit = btn(rows.length ? "Change my answers" : "Start", () => FM.openForm("Transport check", tSteps(), { ...o }, async (v) => {
      const a = f.settings.assume, pr = f.profile;
      pr.commuteMode = v.mode; pr.tripsPerDay = v.trips || 2; pr.daysPerMonth = v.days || 22;
      Object.assign(a, { busFareMinor: v.bus || 0, yangoFareMinor: v.yango || 0, bikeBuyMinor: v.bikeBuy || 0, bikeUpkeepMinor: v.bikeUpkeep || 0, carMonthlyMinor: v.car || 0 });
      FM.tmp = { ...(FM.tmp || {}), transport: { distance: v.distance, needs: v.needs } };
      await FM.save();
    }, "Compare"));
    if (!rows.length) return card(h("b", {}, "Compare Bus, Yango, bicycle and your own vehicle"), note("Answer a few quick questions and we will compare daily, monthly and yearly costs, and suggest the most practical option."), edit);
    const tmp = FM.tmp?.transport || {};
    return h("div", {}, rows.map((r) => card(h("b", {}, r.label), row("Per day", K(r.daily)), row("Per month", K(r.monthly)), row("Per year", K(r.annual)),
      r.save != null && r.id !== o.mode ? h("p", { class: r.save > 0 ? "fm-good" : "fm-note" }, r.save > 0 ? `Switching could save about ${K(r.save)} a month.` : `That would cost about ${K(-r.save)} more a month.`) : null, note(r.note))),
    card(h("b", {}, "Our suggestion"), h("p", {}, FC.transportAdvice(rows, { needs: tmp.needs === "yes", distance: tmp.distance })), note("The cheapest is not always the best: think about time, safety, weather and stress too.")), edit);
  };

  // ---------- debts ----------
  const debtSteps = () => [
    { title: "Who or what is it?", fields: [{ key: "name", type: "text", label: "Name", max: 40 }, { key: "type", type: "chips", label: "Kind", def: "formal", options: [["formal", "Bank or lender"], ["momo", "Mobile money credit"], ["family", "Family or friend"]] }] },
    { title: "How much is left to pay?", fields: [{ key: "start", type: "money", label: "Balance left", big: true }, { key: "min", type: "money", label: "Smallest payment each month", optional: true }] },
    { title: "Your plan", skippable: true, fields: [{ key: "pref", type: "money", label: "What you would like to pay each month", optional: true }, { key: "day", type: "num", label: "Due day of the month", def: 1, min: 1, max2: 31, optional: true }] },
    { title: "What does it cost?", hint: "Interest or penalty, in percent per month. Mobile money loans are often the most expensive.", skippable: true, fields: [{ key: "rate", type: "dec", label: "Percent per month", optional: true, max2: 200 }] }];
  const payText = (months) => (months == null ? "never at this payment" : months === 0 ? "paid off" : `about ${months} month${months === 1 ? "" : "s"}`);
  P.debts = () => {
    const f = fin(), order = FC.debtOrder(f), owed = sum(order, (x) => x.bal), mins = sum(order, (x) => x.d.min);
    const plan = order.slice(0, 3).map((x, i) => {
      const atMin = FC.payoff(x.bal, x.d.rate, x.d.min), atPref = FC.payoff(x.bal, x.d.rate, Math.max(x.d.pref, x.d.min));
      return card(h("b", {}, `${i + 1}. ${x.d.name}`), h("p", { class: "fm-note" }, i === 0 ? "Pay this one down first: it costs the most." : "Next in line."),
        row("Left to pay", K(x.bal)), row("At the minimum", payText(atMin.months)), x.d.pref > x.d.min ? row(`At ${K(x.d.pref)} a month`, payText(atPref.months)) : null,
        atMin.months == null && x.d.min > 0 ? h("p", { class: "fm-warn" }, "The minimum barely covers the interest. A little extra each month makes a big difference.") : null);
    });
    return h("div", {}, order.length ? card(row("Total owed", K(owed)), row("Minimums each month", K(mins)), note("Order: mobile money credit and the highest rates first, family loans last. Avoid new debt to cover everyday costs.")) : null, plan,
      FM.listPage({ title: "Debt", items: f.debts, empty: "No debts recorded. 🎉", addLabel: "＋ Add a debt", steps: debtSteps,
        line: (d) => [d.name, `Left ${K(FC.debtBalance(f, d))} · minimum ${K(d.min)}/month · ${d.rate}%/month`],
        valuesFor: (d) => (d ? { name: d.name, type: d.type, start: FC.debtBalance(f, d), min: d.min, pref: d.pref, day: d.day, rate: d.rate } : { type: "formal" }),
        apply: async (v, d) => { const rec = d || { id: FC.uid() }; Object.assign(rec, { name: v.name, type: v.type || "formal", start: v.start + (d ? FC.debtPaid(f, d.id) : 0), min: v.min || 0, pref: v.pref || 0, day: v.day || 1, rate: v.rate || 0 }); if (!d) f.debts.push(rec); await FM.save(); },
        remove: async (d) => { f.debts = f.debts.filter((x) => x.id !== d.id); await FM.save(); } }));
  };

  // ---------- family ----------
  P.family = () => {
    const f = fin(), pl = FC.plan(f, today()), t0 = FC.dayNum(today());
    const gifts = sum(f.tx.filter((t) => t.type === "expense" && t.cat === "family" && FC.dayNum(t.d) > t0 - 365 && t.sub !== "regular"), (t) => t.amt);
    const annual = f.family.monthlyMinor * 12 + f.family.emergencyYearMinor, inc = pl.income;
    const share = (x) => (inc > 0 ? Math.round((x / inc) * 100) : 0);
    const bars = [["Family support", f.family.monthlyMinor], ["Rent & bills", pl.rows[0].amt], ["Debt minimums", sum(FC.debtOrder(f), (x) => x.d.min)], ["School fees set-aside", sum(f.bills, (b) => FC.billView(f, b, today()).perMonth)], ["Savings plan", pl.rows[2].amt]];
    return h("div", {},
      card(row("Regular support each month", K(f.family.monthlyMinor)), row("Expected emergency help each year", K(f.family.emergencyYearMinor)), row("One-off gifts and help logged (12 months)", K(gifts)), row("Planned yearly total", K(annual)), inc > 0 ? row("Share of income", `${share(f.family.monthlyMinor)}% each month`) : null,
        btn("Edit my family plan", () => FM.openForm("Family support", [{ title: "Your family support", hint: "Family support is real and important. Planning it protects you and them.", doneLabel: "Save", fields: [
          { key: "m", type: "money", label: "Regular support each month", optional: true }, { key: "y", type: "money", label: "Emergency help you expect in a year", optional: true }] }],
        { m: f.family.monthlyMinor, y: f.family.emergencyYearMinor }, async (v) => { f.family = { monthlyMinor: v.m || 0, emergencyYearMinor: v.y || 0 }; await FM.save(); }))),
      inc > 0 ? card(h("b", {}, "How it compares each month"), bars.map(([l, v]) => h("div", {}, row(l, `${K(v)} (${share(v)}%)`), FM.bar(share(v))))) : null,
      card(h("b", {}, "Ideas that stay kind"), h("p", {}, "• Fixed monthly amount: predictable for you, and your family can plan around it."), h("p", {}, "• Emergency-only: more flexible, but easier to drain your own savings."),
        h("p", {}, "• Agree a small family 'help fund' each month so emergencies don't touch your emergency fund."), note("Saying \"not this month, but here is what I can do\" protects your stability without being unkind.")));
  };

  // ---------- mobile money ----------
  P.mobile = () => {
    const f = fin(), lk = FC.leaks(f, today()).items.find((i) => i.id === "momo"), mk = FC.monthOf(today());
    const fees = f.tx.filter((t) => t.type === "expense" && t.cat === "momo" && t.d.startsWith(mk)), feeSum = sum(fees, (t) => t.amt);
    return h("div", {},
      card(row("Fees this month", K(feeSum)), row("Fee entries logged", String(fees.length)), window.momoFees ? btn("📲 I sent mobile money (charge added for you)", () => FM.go("send")) : null, btn("＋ Log a mobile money fee", () => FM.go("spend", { prefill: { cat: "momo", sub: "fee", _cat: "momo" } })),
        note("Tip: when you log a fee, add how much you withdrew so the estimate below gets sharper.")),
      card(h("b", {}, "One monthly withdrawal?"), lk ? [row("Avoidable fees each month", K(lk.amt) + (lk.est ? " (estimate)" : "")), note(`Paying routine costs in cash after one bigger withdrawal could cost about ${K(lk.d.baseline)} in fees instead of ${K(lk.d.fees)}. Trade-off: you carry more cash, so keep it safe.`)]
        : note("Log a few fees (or answer the mobile money questions in setup) to see how much one monthly withdrawal could save.")),
      h("b", { class: "fm-h" }, "My wallets"),
      FM.listPage({ title: "Wallet", items: f.wallets, empty: "Add the balance you keep on each wallet.", addLabel: "＋ Add a wallet",
        steps: () => [{ title: "Which wallet?", doneLabel: "Save", fields: [{ key: "name", type: "text", label: "Provider (for example Airtel, MTN, Zamtel)", max: 30 }, { key: "bal", type: "money", label: "Balance", optional: true }] }],
        line: (w) => [w.name, `Balance ${K(w.bal)}`], valuesFor: (w) => (w ? { name: w.name, bal: w.bal } : {}),
        apply: async (v, w) => { const rec = w || { id: FC.uid() }; rec.name = v.name; rec.bal = v.bal || 0; if (!w) f.wallets.push(rec); await FM.save(); },
        remove: async (w) => { f.wallets = f.wallets.filter((x) => x.id !== w.id); await FM.save(); } }));
  };

  // ---------- plan ----------
  P.plan = () => {
    const f = fin(), pl = FC.plan(f, today()), em = FC.emergency(f, today());
    if (pl.income <= 0) return card(h("b", {}, "My plan"), note("Add your income first and your plan appears here, in the right order of priority."), btn("Add my income", () => FM.go("incomes")));
    return h("div", {},
      card(h("b", {}, "Where each month's money goes"), note("In the order that protects you most."), pl.rows.map((r, i) => h("div", {}, row(`${i + 1}. ${r.label}`, K(r.amt)), h("small", { class: "fm-note" }, r.note), FM.bar(pl.income > 0 ? (r.amt / pl.income) * 100 : 0))),
        row(pl.buffer >= 0 ? "6. Flexible buffer" : "Over your income by", K(Math.abs(pl.buffer)), pl.buffer >= 0 ? "good" : "warn"), pl.buffer < 0 ? note("Look at everyday essentials first, then the fun budget, for gentle savings.") : null),
      card(h("b", {}, "Emergency fund"), row("Saved so far", K(em.balance)), row("Target", K(em.target)), FM.bar(em.pct), note(`That covers about ${em.monthsCovered.toFixed(1)} months of essentials.`)),
      h("div", { class: "fm-tiles two" }, ...[["bills", "🎓", "Big bills"], ["outlook", "🔭", "Look ahead"], ["afford", "🛍️", "Can I afford it?"]].map(([pg, ic, l]) => h("button", { type: "button", class: "fm-tile", onclick: () => FM.go(pg) }, h("span", {}, ic), l))));
  };
  P.bills = () => {
    const f = fin();
    return FM.listPage({ title: "Big bill", hint: "School fees and other large payments. We show how much to set aside each month so they never become a crisis.", items: f.bills, empty: "No big bills yet.", addLabel: "＋ Add a big bill",
      steps: () => [{ title: "What is the bill?", fields: [{ key: "name", type: "text", label: "Name", max: 40, def: "School fees" }, { key: "total", type: "money", label: "Amount still to pay" }] }, { title: "When is it due?", doneLabel: "Save", fields: [{ key: "due", type: "date", label: "Due date", def: FC.addMonths(FC.monthOf(today()), 2) + "-01" }] }],
      line: (b) => { const v = FC.billView(f, b, today()); return [b.name, v.remaining <= 0 ? "Fully paid 🎉" : `Left ${K(v.remaining)} · due ${b.due || "no date"} · set aside ${K(v.perMonth)}/month${v.overdue ? " · OVERDUE" : ""}`]; },
      valuesFor: (b) => (b ? { name: b.name, total: FC.billView(f, b, today()).remaining, due: b.due } : {}),
      apply: async (v, b) => { const rec = b || { id: FC.uid() }; Object.assign(rec, { name: v.name, total: v.total + (b ? FC.billView(f, b, today()).paid : 0), due: v.due }); if (!b) f.bills.push(rec); await FM.save(); },
      remove: async (b) => { f.bills = f.bills.filter((x) => x.id !== b.id); await FM.save(); } });
  };
  P.outlook = () => {
    const f = fin(), fc = FC.forecast(f, today()), ol = FC.outlook(f, today());
    return h("div", {},
      card(h("b", {}, "Your savings if things stay as they are"), note(`Based on ${fc.basis}: about ${K(fc.net)} a month.`), fc.rows.map((r) => row(`In ${r.months} month${r.months === 1 ? "" : "s"}`, K(r.amt)))),
      h("b", { class: "fm-h" }, "The next 3 months"),
      ol.map((m) => card(h("b", {}, m.label), row("Money in", K(m.income)), row("Commitments", K(m.commitments)), row("Everyday and fun", K(m.everyday)), row("Left over", K(m.net), m.net < 0 ? "warn" : "good"),
        m.due.map((d) => h("p", { class: "fm-note" }, `📌 ${d.name} due: ${K(d.amt)}`)), m.stress ? h("p", { class: "fm-warn" }, "Heads up: big payments cluster here. Setting money aside now will keep this month calm.") : null)));
  };
  P.afford = (p) => {
    if (p.amount) {
      const r = FC.afford(fin(), today(), p.amount, p.months || 1);
      const kids = [card(h("b", {}, { ok: "✅ Looks comfortable", tight: "🟡 Possible, but tight", dip: "🟠 Would dip into savings", wait: "⏳ Better to wait or save for it", unknown: "Add your income first" }[r.verdict]), h("p", {}, r.text),
        row("Cost each month", K(r.per)), row("Your spare money each month", K(r.buffer)), r.notes.map((n) => h("p", { class: "fm-note" }, "• " + n)))];
      kids.push(btn("Check something else", () => FM.swap("afford", {}), "fm-btn-ghost"));
      return h("div", {}, kids);
    }
    return FM.wizard({ doneLabel: "Check", steps: [{ title: "How much is it?", fields: [{ key: "amount", type: "money", label: "Price", big: true }] },
      { title: "How would you pay?", fields: [{ key: "months", type: "chips", def: 1, options: [[1, "All at once"], [3, "Over 3 months"], [6, "Over 6 months"], [12, "Over 12 months"]] }] }],
    onCancel: FM.back, onDone: (v) => FM.swap("afford", { amount: v.amount, months: Number(v.months) || 1 }) });
  };

  // ---------- report ----------
  const download = (name, text) => { const url = URL.createObjectURL(new Blob([text], { type: "text/csv" })); const a = h("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 8000); };
  P.report = (p) => {
    const f = fin(), mk = p.month === "last" ? FC.addMonths(FC.monthOf(today()), -1) : FC.monthOf(today()), s = FC.sumMonth(f, mk), pl = FC.plan(f, today()), em = FC.emergency(f, today());
    const cats = Object.entries(s.byCat).sort((a, b) => b[1] - a[1]);
    const lk = FC.leaks(f, today()), sc = FC.score(f, today()), mo = lk.items.find((i) => i.id === "momo");
    return h("div", {},
      FM.chips([["this", "This month"], ["last", "Last month"]], p.month || "this", (v) => FM.swap("report", { month: v })),
      card(h("b", {}, FC.monthLabel(mk)), row("Received", K(s.received)), row("Spent", K(s.spent)), row("Saved", K(s.saved)), row(s.net >= 0 ? "Left over" : "Deficit", K(Math.abs(s.net)), s.net >= 0 ? "good" : "warn")),
      sec("Spending by category", cats.length ? cats.map(([id, v]) => h("div", {}, row(`${FC.cat(f, id).icon} ${FC.cat(f, id).name}`, K(v)), FM.bar(s.spent ? (v / s.spent) * 100 : 0))) : [note("No spending logged for this month.")], true),
      sec("Regular bills", f.recurring.length ? f.recurring.map((r) => row(r.name, `${K(r.amt)} · day ${r.day}`)) : [note("None added yet.")]),
      sec("Debts", FC.debtOrder(f).length ? FC.debtOrder(f).map((x) => row(x.d.name, `${K(x.bal)} left · min ${K(x.d.min)}`)) : [note("No debts. 🎉")]),
      sec("Family support", [row("Planned yearly total", K(f.family.monthlyMinor * 12 + f.family.emergencyYearMinor))]),
      sec("Leaks and savings ideas (last 30 days)", lk.items.length ? lk.items.map((i) => row(i.label, K(i.amt))) : [note("No leaks found.")]),
      sec("Mobile money", [row("Avoidable fees", mo ? K(mo.amt) : K(0))]),
      sec("Big bills", f.bills.length ? f.bills.map((b) => { const v = FC.billView(f, b, today()); return row(b.name, `${K(v.remaining)} left · due ${b.due || "no date"}`); }) : [note("None added yet.")]),
      sec("Emergency fund", [row("Saved", K(em.balance)), row("Target", K(em.target)), FM.bar(em.pct)]),
      sec("Savings Score", sc.ready ? [sc.show ? h("p", {}, `${sc.value}/10: ${sc.message}`) : h("p", {}, "We have room to grow 🌱"), row("Money left on the table", K(sc.leaks.total))] : [note("Add your income to see your score.")]),
      sec("Risks and next steps", FC.risks(f, today()).map((r) => h("p", {}, "• " + r)).concat(FC.risks(f, today()).length ? [] : [note("Nothing urgent. Keep it up!")])),
      card(h("b", {}, "Take it to a spreadsheet"), note("The file is not encrypted, so keep it somewhere safe."),
        h("div", { class: "fm-btns" }, btn("Copy", async () => { try { await navigator.clipboard.writeText(FC.toCSV(f)); FM.toast("Copied. Paste it into your spreadsheet."); } catch { FM.toast("Copy was blocked. Use Download instead."); } }, "fm-btn-ghost"),
          btn("Download CSV", () => download(`money-${FC.todayKey()}.csv`, FC.toCSV(f))))));
  };

  // ---------- settings ----------
  const incomeSteps = () => [
    { title: "What is the income?", fields: [{ key: "name", type: "text", label: "Name", max: 40, def: "Salary" }, { key: "amt", type: "money", label: "Net amount each time", big: true }] },
    { title: "How does it arrive?", doneLabel: "Save", fields: [{ key: "freq", type: "chips", label: "How often", def: "monthly", options: [["monthly", "Monthly"], ["twice", "Twice a month"], ["weekly", "Weekly"], ["seasonal", "Seasonal"], ["irregular", "Irregular"], ["oneoff", "One-off"]] },
      { key: "rel", type: "chips", label: "How steady", def: "steady", options: [["steady", "Steady"], ["late", "Sometimes late"], ["irregular", "Up and down"]] }] }];
  P.incomes = () => { const f = fin(); return FM.listPage({ title: "Income", hint: "Every source counts, big or small. We use a careful monthly average, not just your best month.", items: f.incomes, empty: "No income added yet.", addLabel: "＋ Add income", steps: incomeSteps,
    line: (i) => [i.name, `${K(i.amt)} · ${i.freq} · ${i.rel === "steady" ? "steady" : i.rel === "late" ? "sometimes late" : "up and down"}`], valuesFor: (i) => (i ? { ...i } : {}),
    apply: async (v, i) => { const rec = i || { id: FC.uid(), day: 1 }; Object.assign(rec, { name: v.name, amt: v.amt, freq: v.freq || "monthly", rel: v.rel || "steady" }); if (!i) f.incomes.push(rec); await FM.save(); },
    remove: async (i) => { f.incomes = f.incomes.filter((x) => x.id !== i.id); await FM.save(); } }); };
  P.recurring = () => { const f = fin(); return FM.listPage({ title: "Regular bill", hint: "Rent, insurance (like NHIMA), subscriptions and other bills that come every month.", items: f.recurring, empty: "No regular bills yet.", addLabel: "＋ Add a bill",
    steps: () => [{ title: "What is the bill?", fields: [{ key: "name", type: "text", label: "Name", max: 40 }, { key: "amt", type: "money", label: "Amount each month" }] }, { title: "What kind is it?", fields: [{ key: "cat", type: "cats", autoNext: true }] }],
    line: (r) => [r.name, `${K(r.amt)}/month · ${FC.cat(f, r.cat).name}`], valuesFor: (r) => (r ? { ...r } : {}),
    apply: async (v, r) => { const rec = r || { id: FC.uid(), day: 1 }; Object.assign(rec, { name: v.name, amt: v.amt, cat: v.cat }); if (!r) f.recurring.push(rec); await FM.save(); },
    remove: async (r) => { f.recurring = f.recurring.filter((x) => x.id !== r.id); await FM.save(); } }); };
  P.fun = () => { const f = fin(), s = f.settings; return FM.wizard({ doneLabel: "Save", onCancel: FM.back, values: { mode: s.funMode, amt: s.funMode === "amount" ? s.funValue : 0, val: s.funMode === "pct" ? s.funValue : 0, roll: s.funRollover ? "yes" : "no" }, steps: [
    { title: "How should we set your fun budget?", hint: "Money for outings and treats, guilt-free. When it runs out we flag it, we don't ban it.", fields: [{ key: "mode", type: "chips", options: [["amount", "A fixed amount"], ["pct", "A % of my income"]] }] },
    { title: (v) => (v.mode === "pct" ? "What percent?" : "How much each month?"), fields: [{ key: "val", type: "dec", label: "Value", optional: true, max2: 1e9, showIf: (v) => v.mode === "pct" }, { key: "amt", type: "money", label: "Amount", optional: true, showIf: (v) => v.mode !== "pct" }] },
    { title: "Roll over what you don't spend?", fields: [{ key: "roll", type: "chips", options: [["yes", "Yes, roll it over"], ["no", "No, reset each month"]] }] }],
    onDone: async (v) => { s.funMode = v.mode; s.funValue = v.mode === "pct" ? Math.min(100, Math.round(v.val || 0)) : v.amt || 0; s.funRollover = v.roll === "yes"; await FM.save(); FM.toast("Saved"); FM.back(); } }); };
  P.cats = () => { const f = fin(); return h("div", {},
    card(h("b", {}, "Categories for women's needs"), note("Sanitary and hygiene products, and makeup & beauty."), FM.chips([[true, "Show"], [false, "Hide"]], f.settings.women, async (v) => { f.settings.women = v; await FM.save(); FM.refresh(); })),
    FM.listPage({ title: "Category", hint: "Your own categories, alongside the built-in ones.", items: f.customCats.map((n) => ({ n })), empty: "No custom categories yet.", addLabel: "＋ Add a category",
      steps: () => [{ title: "Category name", doneLabel: "Save", fields: [{ key: "name", type: "text", label: "Name", max: 24 }] }], line: (c) => ["🏷️ " + c.n], valuesFor: (c) => (c ? { name: c.n } : {}),
      apply: async (v, c) => { const n = v.name.slice(0, 24); if (c) { f.customCats = f.customCats.map((x) => (x === c.n ? n : x)); for (const t of f.tx) if (t.cat === "c:" + c.n) t.cat = "c:" + n; for (const r of f.recurring) if (r.cat === "c:" + c.n) r.cat = "c:" + n; } else if (!f.customCats.includes(n)) f.customCats.push(n); await FM.save(); },
      remove: async (c) => { f.customCats = f.customCats.filter((x) => x !== c.n); for (const t of f.tx) if (t.cat === "c:" + c.n) t.cat = "misc"; for (const r of f.recurring) if (r.cat === "c:" + c.n) r.cat = "misc"; await FM.save(); } })); };
  P.assume = () => { const f = fin(), a = f.settings.assume; return FM.wizard({ doneLabel: "Save", onCancel: FM.back, values: { bulk: a.bulkPct, plan: a.planPriceMinor, packed: Math.round(a.packedShare * 100), bus: a.busFareMinor, ride: Math.round(a.rideNeededShare * 100) }, steps: [
    { title: "Mobile money and data", hint: "These are estimates. Change them to match what you really see.", fields: [{ key: "bulk", type: "dec", label: "Fee for one big withdrawal (% of the amount)", max2: 50, optional: true }, { key: "plan", type: "money", label: "Monthly unlimited data plan price", optional: true }] },
    { title: "Food and transport", fields: [{ key: "packed", type: "dec", label: "Packing from home costs this % of buying on the road", max2: 100, optional: true }, { key: "bus", type: "money", label: "Your usual bus fare per trip", optional: true }, { key: "ride", type: "dec", label: "Share of ride-hailing trips that are truly needed (%)", max2: 100, optional: true }] }],
    onDone: async (v) => { Object.assign(a, { bulkPct: v.bulk || 0, planPriceMinor: v.plan || 0, packedShare: Math.min(1, Math.max(0.05, (v.packed || 40) / 100)), busFareMinor: v.bus || 0, rideNeededShare: Math.min(1, (v.ride || 50) / 100) }); await FM.save(); FM.toast("Saved"); FM.back(); } }); };
  P.tier = () => { const f = fin(), s = f.settings; return FM.wizard({ doneLabel: "Save", onCancel: FM.back, values: { tier: s.tierOverride || "auto", people: s.people, basket: s.basketMinor }, steps: [
    { title: "How should we judge your income level?", hint: "We compare your income with the cost of basic living. Automatic works well for most people.", fields: [{ key: "tier", type: "chips", options: [["auto", "Automatic"], ["A", "Close to basic costs"], ["B", "Low to moderate"], ["C", "Comfortable"], ["D", "High"]] }] },
    { title: "Your household", hint: "The reference basket (JCTR, Lusaka, family of five) was K12,112.88 in June 2026. We scale it to the people you support. Update it if you have a newer figure.", fields: [
      { key: "people", type: "num", label: "People who depend on your income, including you", min: 1, max2: 30 }, { key: "basket", type: "money", label: "Reference monthly basket for five people" }] }],
    onDone: async (v) => { s.tierOverride = v.tier === "auto" ? "" : v.tier; s.people = v.people; s.basketMinor = v.basket; await FM.save(); FM.toast("Saved"); FM.back(); } }); };
  P.settings = () => {
    const f = fin();
    const items = [["incomes", "💵", "Income sources"], ["recurring", "🏠", "Regular bills"], ["fun", "🎉", "Fun budget"], ["cats", "🏷️", "Categories"], ["assume", "🔧", "My numbers"], ["tier", "📏", "My income level"], ["rough", "🗓️", "Add past totals"], ["setup", "🧭", "Run setup again"]];
    return h("div", {}, h("div", { class: "fm-tiles" }, items.map(([pg, ic, l]) => h("button", { type: "button", class: "fm-tile", onclick: () => FM.go(pg) }, h("span", {}, ic), l))),
      card(h("b", {}, "Your data"), note("Everything is encrypted on this device and opens with your dock passcode."),
        btn("Erase all money data", async () => { if (!confirm("This permanently erases ALL your money manager data on this device.")) return; if (prompt("Type ERASE to confirm.") !== "ERASE") return; Object.assign(f, FC.empty()); await FM.save(); FM.toast("Erased"); FM.home(); }, "fm-btn-ghost danger")));
  };
})();
