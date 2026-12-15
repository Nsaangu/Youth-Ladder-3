// ============================================================
// Youth Ladder Zambia: games-engine.js
// Complete rule engines & interactive SVG/grid boards for 11 authentic
// African board games: Oware, Ayoayo, Bao, Morabaraba, Shisima,
// Tsoro Yematatu, Achi, Seega, Dara, Fanorona, and Yoté.
// ============================================================
(() => {
  "use strict";

  const CATALOG = [
    {
      key: "oware",
      name: "Oware",
      origin: "Ghana · West Africa",
      summary: "2×6 mancala sowing with 2-or-3 capture & grand-slam protection.",
      rules: "Pick any pit on your bottom/top row with seeds to sow counter-clockwise. Landing in an opponent pit to make 2 or 3 captures backwards. First to 25 seeds wins.",
    },
    {
      key: "ayoayo",
      name: "Ayoayo",
      origin: "Nigeria · Yoruba",
      summary: "Multi-lap relay mancala where pits reaching 4 seeds are captured.",
      rules: "Sow counter-clockwise; if your last seed lands in an occupied pit, keep relaying. Any pit reaching 4 seeds during sowing goes to its side's owner (or to you on your final drop in an opponent pit).",
    },
    {
      key: "bao",
      name: "Bao la Kiswahili",
      origin: "Tanzania & Kenya · East Africa",
      summary: "4×8 strategic mancala — choose direction & capture across the center line.",
      rules: "Tap one of your pits (2+ seeds preferred) and choose Left or Right around your 16-pit ring. Landing on your inner row opposite an occupied opponent inner pit captures & re-sows!",
    },
    {
      key: "morabaraba",
      name: "Morabaraba",
      origin: "South Africa & Botswana",
      summary: "12 cows per player on 24 intersections — form mills to capture.",
      rules: "Place all 12 cows, then slide along lines (fly anywhere when down to 3). Aligning 3 cows in a row lets you shoot an opponent cow.",
    },
    {
      key: "shisima",
      name: "Shisima",
      origin: "Kenya · Tiriki",
      summary: "Octagonal wheel alignment race through the center water hole.",
      rules: "Slide 1 of your 3 pieces along any rim edge or spoke into an adjacent empty spot. First to line up all 3 pieces straight through the center wins.",
    },
    {
      key: "tsoro",
      name: "Tsoro Yematatu",
      origin: "Zimbabwe · Shona",
      summary: "Classic 7-point triangle alignment duel.",
      rules: "Alternate placing 3 pieces each, then slide along lines to an adjacent empty point. First to form 3-in-a-row along any line wins.",
    },
    {
      key: "achi",
      name: "Achi",
      origin: "Ghana · Ashanti",
      summary: "3×3 line-and-diagonal alignment with 4 pieces per player.",
      rules: "Place 4 pieces each on the 9 intersections, then slide into the single empty space along orthogonal or diagonal lines to get 3-in-a-row.",
    },
    {
      key: "seega",
      name: "Seega",
      origin: "Egypt & Sudan",
      summary: "5×5 custodian capture — sandwich enemy stones orthogonally.",
      rules: "Place 2 stones per turn (center square stays open). Then slide 1 step orthogonally to trap opponent stones between two of yours. Center square is a safe sanctuary.",
    },
    {
      key: "dara",
      name: "Dara",
      origin: "Nigeria & Niger",
      summary: "5×6 drop-and-slide strategy — build exact 3-in-a-row to capture.",
      rules: "Drop 12 stones without making 3-in-a-row, then slide 1 step orthogonally. Forming an exact 3-in-a-row captures any 1 opponent stone.",
    },
    {
      key: "fanorona",
      name: "Fanorona",
      origin: "Madagascar",
      summary: "5×9 approach & withdrawal line captures with chained moves.",
      rules: "Slide along board lines toward or away from adjacent opponent stones to capture entire contiguous lines. Chain captures or tap End Turn.",
    },
    {
      key: "yote",
      name: "Yoté",
      origin: "Senegal & Mali · West Africa",
      summary: "5×6 tactical drop, step & jump capture with a bonus removal.",
      rules: "On your turn: drop a stone from hand, step 1 square, or jump an adjacent enemy stone to capture it plus remove 1 extra enemy stone!",
    },
  ];

  const BY_KEY = Object.fromEntries(CATALOG.map((g) => [g.key, g]));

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

  function svgEl(tag, attrs = {}, ...kids) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, String(v));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid != null && kid !== false) node.append(kid);
    }
    return node;
  }

  const clone = (x) => JSON.parse(JSON.stringify(x));
  const seatLabel = (s) => (s === 1 ? "Player 1" : "Player 2");

  // Shared SVG piece token (distinct color + pattern/ring for non-hue-only clarity)
  function svgPiece(owner, x, y, r = 13, selected = false) {
    const g = svgEl("g", { class: `ag-piece p${owner}${selected ? " is-sel" : ""}` });
    if (selected) {
      g.append(svgEl("circle", { cx: x, cy: y, r: r + 5, fill: "none", stroke: "#f59e0b", "stroke-width": 3, "stroke-dasharray": "4 2" }));
    }
    if (owner === 1) {
      g.append(
        svgEl("circle", { cx: x, cy: y, r, fill: "#b45309", stroke: "#451a03", "stroke-width": 2.2 }),
        svgEl("circle", { cx: x, cy: y, r: r * 0.44, fill: "#fde68a" })
      );
    } else {
      g.append(
        svgEl("circle", { cx: x, cy: y, r, fill: "#0f766e", stroke: "#042f2e", "stroke-width": 2.2 }),
        svgEl("circle", { cx: x, cy: y, r: r * 0.56, fill: "none", stroke: "#ccfbf1", "stroke-width": 2.2 })
      );
    }
    return g;
  }

  // =========================================================================
  // 1. OWARE (2x6 Mancala)
  // =========================================================================
  const owareEngine = {
    initState: () => ({ pits: Array(12).fill(4), scores: [0, 0] }),
    legalPits(state, turn) {
      const start = turn === 1 ? 0 : 6;
      const oppStart = turn === 1 ? 6 : 0;
      const own = [];
      for (let i = start; i < start + 6; i++) if (state.pits[i] > 0) own.push(i);
      const oppSum = state.pits.slice(oppStart, oppStart + 6).reduce((a, b) => a + b, 0);
      if (oppSum > 0) return own;
      const feeders = own.filter((idx) => {
        const next = owareEngine.simulateSow(state.pits, idx, turn).pits;
        return next.slice(oppStart, oppStart + 6).reduce((a, b) => a + b, 0) > 0;
      });
      return feeders;
    },
    simulateSow(pitsIn, idx, turn) {
      const pits = pitsIn.slice();
      let seeds = pits[idx];
      pits[idx] = 0;
      let pos = idx;
      while (seeds > 0) {
        pos = (pos + 1) % 12;
        if (pos === idx) continue;
        pits[pos]++;
        seeds--;
      }
      const oppStart = turn === 1 ? 6 : 0;
      const oppEnd = oppStart + 5;
      const testPits = pits.slice();
      let captured = 0;
      let cur = pos;
      while (cur >= oppStart && cur <= oppEnd && (testPits[cur] === 2 || testPits[cur] === 3)) {
        captured += testPits[cur];
        testPits[cur] = 0;
        cur--;
      }
      const oppRemaining = testPits.slice(oppStart, oppStart + 6).reduce((a, b) => a + b, 0);
      // Grand slam rule: do not capture all of opponent's seeds
      if (captured > 0 && oppRemaining > 0) {
        return { pits: testPits, captured };
      }
      return { pits, captured: 0 };
    },
    playPit(state, turn, idx) {
      const { pits, captured } = owareEngine.simulateSow(state.pits, idx, turn);
      const scores = state.scores.slice();
      scores[turn - 1] += captured;
      const nextTurn = turn === 1 ? 2 : 1;
      let winner = null;
      if (scores[0] >= 25) winner = 1;
      else if (scores[1] >= 25) winner = 2;
      else if (scores[0] === 24 && scores[1] === 24) winner = 0;
      else {
        const nextState = { pits, scores };
        const oppMoves = owareEngine.legalPits(nextState, nextTurn);
        if (!oppMoves.length) {
          scores[0] += pits.slice(0, 6).reduce((a, b) => a + b, 0);
          scores[1] += pits.slice(6, 12).reduce((a, b) => a + b, 0);
          for (let i = 0; i < 12; i++) pits[i] = 0;
          winner = scores[0] > scores[1] ? 1 : scores[1] > scores[0] ? 2 : 0;
        }
      }
      return {
        nextState: { pits, scores },
        nextTurn,
        winner,
        lastMove: `${seatLabel(turn)} sowed pit ${(idx % 6) + 1}${captured ? ` (+${captured})` : ""}`,
      };
    },
    getScoreText: (s) => `P1 Captured: ${s.scores[0]} · P2 Captured: ${s.scores[1]}`,
    getPrompt: (s, turn, mySeat) =>
      mySeat === turn ? "Your turn — tap one of your highlighted pits to sow." : `${seatLabel(turn)} is choosing a pit…`,
    renderBoard({ state, turn, mySeat, canAct, onAction }) {
      const legal = canAct ? new Set(owareEngine.legalPits(state, turn)) : new Set();
      return renderTwoRowMancala({
        pits: state.pits,
        scores: state.scores,
        legal,
        turn,
        mySeat,
        canAct,
        onPitClick: (idx) => onAction(owareEngine.playPit(state, turn, idx)),
      });
    },
  };

  // =========================================================================
  // 2. AYOAYO (2x6 Relay Mancala, capture on 4)
  // =========================================================================
  const ayoayoEngine = {
    initState: () => ({ pits: Array(12).fill(4), scores: [0, 0] }),
    legalPits(state, turn) {
      const start = turn === 1 ? 0 : 6;
      const own = [];
      for (let i = start; i < start + 6; i++) if (state.pits[i] > 0) own.push(i);
      return own;
    },
    playPit(state, turn, idx) {
      const pits = state.pits.slice();
      const scores = state.scores.slice();
      let cur = idx;
      let totalCaptured = 0;
      let laps = 0;
      while (laps < 40) {
        laps++;
        let seeds = pits[cur];
        if (!seeds) break;
        pits[cur] = 0;
        let pos = cur;
        let lastPos = cur;
        while (seeds > 0) {
          pos = (pos + 1) % 12;
          if (pos === cur && pits[cur] === 0 && seeds >= 12) continue;
          pits[pos]++;
          seeds--;
          lastPos = pos;
          const pitOwner = pos < 6 ? 1 : 2;
          if (pits[pos] === 4) {
            if (seeds > 0) {
              scores[pitOwner - 1] += 4;
              if (pitOwner === turn) totalCaptured += 4;
              pits[pos] = 0;
            } else {
              // Last seed makes 4: active player captures if opponent pit, else pit owner captures
              const taker = pitOwner !== turn ? turn : pitOwner;
              scores[taker - 1] += 4;
              if (taker === turn) totalCaptured += 4;
              pits[pos] = 0;
              cur = -1;
              break;
            }
          }
        }
        if (cur === -1) break;
        if (pits[lastPos] > 1) {
          cur = lastPos;
        } else {
          break;
        }
      }

      const nextTurn = turn === 1 ? 2 : 1;
      const rem = pits.reduce((a, b) => a + b, 0);
      let winner = null;
      if (rem <= 4 || ayoayoEngine.legalPits({ pits, scores }, nextTurn).length === 0) {
        scores[0] += pits.slice(0, 6).reduce((a, b) => a + b, 0);
        scores[1] += pits.slice(6, 12).reduce((a, b) => a + b, 0);
        pits.fill(0);
        winner = scores[0] > scores[1] ? 1 : scores[1] > scores[0] ? 2 : 0;
      }
      return {
        nextState: { pits, scores },
        nextTurn,
        winner,
        lastMove: `${seatLabel(turn)} sowed pit ${(idx % 6) + 1}${totalCaptured ? ` (+${totalCaptured})` : ""}`,
      };
    },
    getScoreText: (s) => `P1 Captured: ${s.scores[0]} · P2 Captured: ${s.scores[1]}`,
    getPrompt: (s, turn, mySeat) =>
      mySeat === turn ? "Your turn — pick a pit for relay sowing (4 seeds captures!)." : `${seatLabel(turn)} is thinking…`,
    renderBoard({ state, turn, mySeat, canAct, onAction }) {
      const legal = canAct ? new Set(ayoayoEngine.legalPits(state, turn)) : new Set();
      return renderTwoRowMancala({
        pits: state.pits,
        scores: state.scores,
        legal,
        turn,
        mySeat,
        canAct,
        onPitClick: (idx) => onAction(ayoayoEngine.playPit(state, turn, idx)),
      });
    },
  };

  function renderTwoRowMancala({ pits, scores, legal, turn, mySeat, canAct, onPitClick }) {
    // Flip perspective for Player 2 so your own row is always at the bottom
    const flip = mySeat === 2;
    const bottomIdxs = flip ? [6, 7, 8, 9, 10, 11] : [0, 1, 2, 3, 4, 5];
    const topIdxs = flip ? [5, 4, 3, 2, 1, 0] : [11, 10, 9, 8, 7, 6];
    const topOwner = flip ? 1 : 2;
    const botOwner = flip ? 2 : 1;

    const renderPit = (idx, owner) => {
      const count = pits[idx];
      const active = canAct && legal.has(idx);
      const dots = Math.min(count, 10);
      const seedRow = el("div", { class: "ag-seed-dots", "aria-hidden": "true" },
        ...Array.from({ length: dots }, () => el("span", { class: "ag-seed-dot" }))
      );
      return el("button", {
        type: "button",
        class: `ag-pit ${owner === 1 ? "p1" : "p2"}${active ? " is-legal" : ""}`,
        disabled: !active,
        "aria-label": `Player ${owner} pit ${(idx % 6) + 1}, ${count} seeds`,
        onclick: () => active && onPitClick(idx),
      }, el("span", { class: "ag-pit-num" }, String(count)), seedRow);
    };

    const topStore = el("div", { class: `ag-store p${topOwner}` },
      el("span", { class: "ag-store-lbl" }, `P${topOwner}`),
      el("strong", {}, String(scores[topOwner - 1]))
    );
    const botStore = el("div", { class: `ag-store p${botOwner}` },
      el("span", { class: "ag-store-lbl" }, `P${botOwner}`),
      el("strong", {}, String(scores[botOwner - 1]))
    );

    const grid = el("div", { class: "ag-mancala-grid" },
      el("div", { class: "ag-mancala-row" }, ...topIdxs.map((i) => renderPit(i, topOwner))),
      el("div", { class: "ag-mancala-row" }, ...bottomIdxs.map((i) => renderPit(i, botOwner)))
    );

    return el("div", { class: "ag-mancala-wrap" }, topStore, grid, botStore);
  }

  // =========================================================================
  // 3. BAO LA KISWAHILI (4x8 Mancala)
  // =========================================================================
  const BAO_RINGS = {
    // Clockwise around each player's 2 rows
    1: [16, 17, 18, 19, 20, 21, 22, 23, 31, 30, 29, 28, 27, 26, 25, 24],
    2: [0, 1, 2, 3, 4, 5, 6, 7, 15, 14, 13, 12, 11, 10, 9, 8],
  };
  const baoEngine = {
    initState: () => ({ pits: Array(32).fill(2), captured: [0, 0] }),
    legalPits(state, turn) {
      const ring = BAO_RINGS[turn];
      const twoPlus = ring.filter((i) => state.pits[i] >= 2);
      if (twoPlus.length) return twoPlus;
      return ring.filter((i) => state.pits[i] > 0);
    },
    isInner(idx, turn) {
      return turn === 1 ? (idx >= 16 && idx <= 23) : (idx >= 8 && idx <= 15);
    },
    oppInner(idx, turn) {
      return turn === 1 ? idx - 8 : idx + 8;
    },
    playPit(state, turn, idx, dir) {
      const pits = state.pits.slice();
      const captured = state.captured.slice();
      const ring = BAO_RINGS[turn];
      let cur = idx;
      let turnCaptures = 0;
      let laps = 0;

      while (laps < 30) {
        laps++;
        let seeds = pits[cur];
        if (!seeds) break;
        pits[cur] = 0;
        let rPos = ring.indexOf(cur);
        while (seeds > 0) {
          rPos = (rPos + dir + 16) % 16;
          pits[ring[rPos]]++;
          seeds--;
        }
        const land = ring[rPos];
        const opp = baoEngine.oppInner(land, turn);
        if (baoEngine.isInner(land, turn) && pits[opp] > 0 && pits[land] > 1) {
          const taken = pits[opp];
          pits[opp] = 0;
          captured[turn - 1] += taken;
          turnCaptures += taken;
          // Re-sow captured seeds from the edge of inner row toward center in same direction
          let kSeeds = taken;
          let kPos = dir > 0 ? (turn === 1 ? 15 : 7) : (turn === 1 ? 8 : 0);
          while (kSeeds > 0) {
            kPos = (kPos + dir + 16) % 16;
            pits[ring[kPos]]++;
            kSeeds--;
          }
          const kLand = ring[kPos];
          if (pits[kLand] > 1) { cur = kLand; continue; }
          break;
        }
        if (pits[land] > 1) { cur = land; continue; }
        break;
      }

      const nextTurn = turn === 1 ? 2 : 1;
      const oppInnerRange = nextTurn === 1 ? pits.slice(16, 24) : pits.slice(8, 16);
      const oppInnerLeft = oppInnerRange.reduce((a, b) => a + b, 0);
      const oppMoves = baoEngine.legalPits({ pits, captured }, nextTurn);
      let winner = null;
      if (oppInnerLeft === 0 || oppMoves.length === 0) {
        winner = turn;
      }

      return {
        nextState: { pits, captured },
        nextTurn,
        winner,
        lastMove: `${seatLabel(turn)} sowed ${dir > 0 ? "↻" : "↺"}${turnCaptures ? ` (captured ${turnCaptures})` : ""}`,
      };
    },
    getScoreText: (s) => `P1 Captured: ${s.captured[0]} · P2 Captured: ${s.captured[1]}`,
    getPrompt: (s, turn, mySeat, localUI) => {
      if (mySeat !== turn) return `${seatLabel(turn)} is planning a Bao move…`;
      return localUI.selected != null
        ? "Choose sowing direction (↺ Left or ↻ Right)."
        : "Your turn — tap one of your highlighted pits (2+ seeds) to sow.";
    },
    renderBoard({ state, turn, mySeat, canAct, localUI, onLocal, onAction }) {
      const legal = canAct ? new Set(baoEngine.legalPits(state, turn)) : new Set();
      const rows = mySeat === 2 ? [3, 2, 1, 0] : [0, 1, 2, 3];
      const cols = mySeat === 2 ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

      const board = el("div", { class: "ag-bao-grid" });
      rows.forEach((r, visualRow) => {
        const owner = r < 2 ? 2 : 1;
        const rowEl = el("div", { class: `ag-bao-row${visualRow === 1 ? " is-mid" : ""}` });
        cols.forEach((c) => {
          const idx = r * 8 + c;
          const active = canAct && legal.has(idx);
          const isSel = localUI.selected === idx;
          rowEl.append(el("button", {
            type: "button",
            class: `ag-bao-pit p${owner}${active ? " is-legal" : ""}${isSel ? " is-sel" : ""}`,
            disabled: !active,
            "aria-label": `Row ${r + 1} Col ${c + 1}, ${state.pits[idx]} seeds`,
            onclick: () => onLocal({ selected: isSel ? null : idx }),
          }, String(state.pits[idx])));
        });
        board.append(rowEl);
      });

      const wrap = el("div", { class: "ag-bao-wrap" }, board);
      if (canAct && localUI.selected != null) {
        wrap.append(el("div", { class: "ag-action-bar" },
          el("button", {
            type: "button", class: "ag-choice-btn",
            onclick: () => onAction(baoEngine.playPit(state, turn, localUI.selected, -1)),
          }, "↺ Sow Counter-Clockwise"),
          el("button", {
            type: "button", class: "ag-choice-btn",
            onclick: () => onAction(baoEngine.playPit(state, turn, localUI.selected, 1)),
          }, "↻ Sow Clockwise"),
          el("button", {
            type: "button", class: "ag-choice-btn alt",
            onclick: () => onLocal({ selected: null }),
          }, "Cancel")
        ));
      }
      return wrap;
    },
  };

  // =========================================================================
  // 4. MORABARABA (24-Node Concentric Squares + Diagonals)
  // =========================================================================
  const MORA_COORDS = (() => {
    const ringPts = (d) => [
      [200 - d, 200 - d], [200, 200 - d], [200 + d, 200 - d],
      [200 + d, 200], [200 + d, 200 + d], [200, 200 + d],
      [200 - d, 200 + d], [200 - d, 200],
    ];
    return [...ringPts(160), ...ringPts(110), ...ringPts(60)];
  })();
  const MORA_MILLS = (() => {
    const m = [];
    for (const b of [0, 8, 16]) {
      m.push([b, b + 1, b + 2], [b + 2, b + 3, b + 4], [b + 4, b + 5, b + 6], [b + 6, b + 7, b + 0]);
    }
    for (let i = 0; i < 8; i++) m.push([i, i + 8, i + 16]);
    return m;
  })();
  const MORA_EDGES = (() => {
    const e = [];
    for (const b of [0, 8, 16]) for (let i = 0; i < 8; i++) e.push([b + i, b + ((i + 1) % 8)]);
    for (let i = 0; i < 8; i++) { e.push([i, i + 8], [i + 8, i + 16]); }
    return e;
  })();
  const MORA_ADJ = Array.from({ length: 24 }, (_, idx) => {
    const out = [];
    for (const [a, b] of MORA_EDGES) { if (a === idx) out.push(b); else if (b === idx) out.push(a); }
    return out;
  });

  const morabarabaEngine = {
    initState: () => ({ nodes: Array(24).fill(0), hand: [12, 12], mustCapture: false }),
    isInMill(nodes, idx, player) {
      return MORA_MILLS.some((line) => line.includes(idx) && line.every((n) => nodes[n] === player));
    },
    capturableNodes(nodes, opp) {
      const oppNodes = [];
      for (let i = 0; i < 24; i++) if (nodes[i] === opp) oppNodes.push(i);
      const nonMills = oppNodes.filter((i) => !morabarabaEngine.isInMill(nodes, i, opp));
      return nonMills.length ? nonMills : oppNodes;
    },
    hasAnyMove(state, player) {
      if (state.hand[player - 1] > 0) return state.nodes.some((v) => v === 0);
      const count = state.nodes.filter((v) => v === player).length;
      if (count <= 2) return false;
      if (count === 3) return state.nodes.some((v) => v === 0);
      for (let i = 0; i < 24; i++) {
        if (state.nodes[i] === player && MORA_ADJ[i].some((n) => state.nodes[n] === 0)) return true;
      }
      return false;
    },
    getScoreText: (s) => {
      const b1 = s.nodes.filter((v) => v === 1).length;
      const b2 = s.nodes.filter((v) => v === 2).length;
      return `P1 Cows: ${b1} (+${s.hand[0]} in hand) · P2 Cows: ${b2} (+${s.hand[1]} in hand)`;
    },
    getPrompt: (s, turn, mySeat, localUI) => {
      if (mySeat !== turn) return s.mustCapture ? `${seatLabel(turn)} formed a mill — choosing a cow…` : `${seatLabel(turn)} is thinking…`;
      if (s.mustCapture) return "Mill formed! Tap a highlighted opponent cow to capture.";
      if (s.hand[turn - 1] > 0) return `Place a cow (${s.hand[turn - 1]} left in hand).`;
      const onBoard = s.nodes.filter((v) => v === turn).length;
      if (onBoard === 3) return localUI.selected != null ? "Tap any empty point to fly your cow." : "Flying mode (3 cows left) — pick a cow to move.";
      return localUI.selected != null ? "Tap an adjacent empty point to slide." : "Your turn — tap one of your cows to slide.";
    },
    renderBoard({ state, turn, mySeat, canAct, localUI, onLocal, onAction }) {
      const opp = turn === 1 ? 2 : 1;
      const placing = state.hand[turn - 1] > 0;
      const onBoard = state.nodes.filter((v) => v === turn).length;
      const flying = !placing && onBoard === 3;
      const shootTargets = canAct && state.mustCapture ? new Set(morabarabaEngine.capturableNodes(state.nodes, opp)) : new Set();

      const validDest = new Set();
      if (canAct && !state.mustCapture) {
        if (placing) {
          state.nodes.forEach((v, i) => { if (v === 0) validDest.add(i); });
        } else if (localUI.selected != null) {
          if (flying) state.nodes.forEach((v, i) => { if (v === 0) validDest.add(i); });
          else MORA_ADJ[localUI.selected].forEach((n) => { if (state.nodes[n] === 0) validDest.add(n); });
        }
      }

      const handleNode = (idx) => {
        if (!canAct) return;
        const next = clone(state);
        if (state.mustCapture) {
          if (!shootTargets.has(idx)) return;
          next.nodes[idx] = 0;
          next.mustCapture = false;
          const oppTotal = next.nodes.filter((v) => v === opp).length + next.hand[opp - 1];
          const oppBlocked = next.hand[opp - 1] === 0 && !morabarabaEngine.hasAnyMove(next, opp);
          const winner = (oppTotal <= 2 || oppBlocked) ? turn : null;
          onAction({ nextState: next, nextTurn: opp, winner, lastMove: `${seatLabel(turn)} captured a cow` });
          return;
        }
        if (placing) {
          if (state.nodes[idx] !== 0) return;
          next.nodes[idx] = turn;
          next.hand[turn - 1]--;
          if (morabarabaEngine.isInMill(next.nodes, idx, turn)) {
            next.mustCapture = true;
            onAction({ nextState: next, nextTurn: turn, winner: null, lastMove: `${seatLabel(turn)} formed a mill!` });
          } else {
            const oppBlocked = next.hand[opp - 1] === 0 && !morabarabaEngine.hasAnyMove(next, opp);
            onAction({ nextState: next, nextTurn: opp, winner: oppBlocked ? turn : null, lastMove: `${seatLabel(turn)} placed a cow` });
          }
          return;
        }
        if (state.nodes[idx] === turn) {
          onLocal({ selected: localUI.selected === idx ? null : idx });
          return;
        }
        if (localUI.selected != null && validDest.has(idx)) {
          next.nodes[localUI.selected] = 0;
          next.nodes[idx] = turn;
          if (morabarabaEngine.isInMill(next.nodes, idx, turn)) {
            next.mustCapture = true;
            onAction({ nextState: next, nextTurn: turn, winner: null, lastMove: `${seatLabel(turn)} formed a mill!` });
          } else {
            const oppBlocked = next.hand[opp - 1] === 0 && !morabarabaEngine.hasAnyMove(next, opp);
            onAction({ nextState: next, nextTurn: opp, winner: oppBlocked ? turn : null, lastMove: `${seatLabel(turn)} moved a cow` });
          }
        }
      };

      const svg = svgEl("svg", { viewBox: "0 0 400 400", class: "ag-svg-board", role: "group", "aria-label": "Morabaraba board" });
      MORA_EDGES.forEach(([a, b]) => {
        const [x1, y1] = MORA_COORDS[a], [x2, y2] = MORA_COORDS[b];
        svg.append(svgEl("line", { x1, y1, x2, y2, stroke: "#78350f", "stroke-width": 3, "stroke-linecap": "round" }));
      });
      MORA_COORDS.forEach(([x, y], i) => {
        const occ = state.nodes[i];
        const isDest = validDest.has(i);
        const isShoot = shootTargets.has(i);
        const isMovable = canAct && !state.mustCapture && !placing && occ === turn &&
          (flying || MORA_ADJ[i].some((n) => state.nodes[n] === 0));
        const clickable = isDest || isShoot || isMovable;

        svg.append(svgEl("circle", {
          cx: x, cy: y, r: isDest ? 9 : 5.5,
          fill: isDest ? "#fde68a" : "#78350f",
          stroke: isDest ? "#d97706" : "none",
          "stroke-width": isDest ? 2.5 : 0,
        }));
        if (occ) svg.append(svgPiece(occ, x, y, 13.5, localUI.selected === i));
        if (isShoot) {
          svg.append(svgEl("circle", { cx: x, cy: y, r: 19, fill: "none", stroke: "#dc2626", "stroke-width": 2.8, "stroke-dasharray": "4 3" }));
        }
        svg.append(svgEl("circle", {
          cx: x, cy: y, r: 22, fill: "transparent",
          style: clickable ? "cursor:pointer" : "",
          onclick: () => clickable && handleNode(i),
        }));
      });
      return svg;
    },
  };

  // =========================================================================
  // 5. SHISIMA (9-Point Octagon + Center)
  // =========================================================================
  const SHISIMA_COORDS = (() => {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 4;
      pts.push([180 + Math.cos(a) * 130, 180 + Math.sin(a) * 130]);
    }
    pts.push([180, 180]);
    return pts;
  })();
  const SHISIMA_EDGES = [
    [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 0],
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [6, 8], [7, 8],
  ];
  const SHISIMA_ADJ = Array.from({ length: 9 }, (_, i) =>
    SHISIMA_EDGES.filter(([a, b]) => a === i || b === i).map(([a, b]) => (a === i ? b : a))
  );
  const SHISIMA_WINS = [[0, 8, 4], [1, 8, 5], [2, 8, 6], [3, 8, 7]];

  const shisimaEngine = {
    initState: () => ({ nodes: [2, 2, 2, 0, 1, 1, 1, 0, 0] }),
    checkWin(nodes, player) {
      return SHISIMA_WINS.some((line) => line.every((n) => nodes[n] === player));
    },
    getScoreText: () => "3 pieces each · Align 3 straight through center to win",
    getPrompt: (s, turn, mySeat, localUI) =>
      mySeat !== turn
        ? `${seatLabel(turn)} is sliding a piece…`
        : localUI.selected != null
          ? "Tap an adjacent empty spot along a line."
          : "Your turn — tap one of your 3 pieces to slide.",
    renderBoard({ state, turn, canAct, localUI, onLocal, onAction }) {
      const validDest = new Set();
      if (canAct && localUI.selected != null) {
        SHISIMA_ADJ[localUI.selected].forEach((n) => { if (state.nodes[n] === 0) validDest.add(n); });
      }
      const handleNode = (i) => {
        if (!canAct) return;
        if (state.nodes[i] === turn) { onLocal({ selected: localUI.selected === i ? null : i }); return; }
        if (localUI.selected != null && validDest.has(i)) {
          const next = clone(state);
          next.nodes[localUI.selected] = 0;
          next.nodes[i] = turn;
          const winner = shisimaEngine.checkWin(next.nodes, turn) ? turn : null;
          onAction({ nextState: next, nextTurn: turn === 1 ? 2 : 1, winner, lastMove: `${seatLabel(turn)} slid a piece` });
        }
      };
      const svg = svgEl("svg", { viewBox: "0 0 360 360", class: "ag-svg-board", role: "group", "aria-label": "Shisima board" });
      SHISIMA_EDGES.forEach(([a, b]) => {
        const [x1, y1] = SHISIMA_COORDS[a], [x2, y2] = SHISIMA_COORDS[b];
        svg.append(svgEl("line", { x1, y1, x2, y2, stroke: "#78350f", "stroke-width": 3.5 }));
      });
      svg.append(svgEl("circle", { cx: 180, cy: 180, r: 22, fill: "#fef3c7", stroke: "#92400e", "stroke-width": 2 }));
      SHISIMA_COORDS.forEach(([x, y], i) => {
        const occ = state.nodes[i];
        const isDest = validDest.has(i);
        const isMov = canAct && occ === turn && SHISIMA_ADJ[i].some((n) => state.nodes[n] === 0);
        svg.append(svgEl("circle", { cx: x, cy: y, r: isDest ? 11 : 7, fill: isDest ? "#fde68a" : "#78350f", stroke: isDest ? "#d97706" : "none", "stroke-width": 2.5 }));
        if (occ) svg.append(svgPiece(occ, x, y, 16, localUI.selected === i));
        svg.append(svgEl("circle", {
          cx: x, cy: y, r: 24, fill: "transparent",
          style: (isDest || isMov) ? "cursor:pointer" : "",
          onclick: () => (isDest || isMov) && handleNode(i),
        }));
      });
      return svg;
    },
  };

  // =========================================================================
  // 6. TSORO YEMATATU (7-Node Triangle Alignment)
  // =========================================================================
  const TSORO_COORDS = [
    [180, 48],
    [115, 164], [180, 164], [245, 164],
    [50, 280], [180, 280], [310, 280],
  ];
  const TSORO_LINES = [[0, 1, 4], [0, 2, 5], [0, 3, 6], [1, 2, 3], [4, 5, 6]];
  const TSORO_EDGES = [
    [0, 1], [1, 4], [0, 2], [2, 5], [0, 3], [3, 6],
    [1, 2], [2, 3], [4, 5], [5, 6],
  ];
  const TSORO_ADJ = Array.from({ length: 7 }, (_, i) =>
    TSORO_EDGES.filter(([a, b]) => a === i || b === i).map(([a, b]) => (a === i ? b : a))
  );

  const tsoroEngine = {
    initState: () => ({ nodes: Array(7).fill(0), hand: [3, 3] }),
    checkWin: (nodes, player) => TSORO_LINES.some((l) => l.every((n) => nodes[n] === player)),
    getScoreText: (s) => `P1 Hand: ${s.hand[0]} · P2 Hand: ${s.hand[1]}`,
    getPrompt: (s, turn, mySeat, localUI) => {
      if (mySeat !== turn) return `${seatLabel(turn)} is playing…`;
      if (s.hand[turn - 1] > 0) return `Tap an empty point to place a piece (${s.hand[turn - 1]} left).`;
      return localUI.selected != null ? "Tap an adjacent empty point to slide." : "Tap one of your pieces to slide.";
    },
    renderBoard({ state, turn, canAct, localUI, onLocal, onAction }) {
      const placing = state.hand[turn - 1] > 0;
      const validDest = new Set();
      if (canAct) {
        if (placing) state.nodes.forEach((v, i) => { if (v === 0) validDest.add(i); });
        else if (localUI.selected != null) TSORO_ADJ[localUI.selected].forEach((n) => { if (state.nodes[n] === 0) validDest.add(n); });
      }
      const handleNode = (i) => {
        if (!canAct) return;
        const next = clone(state);
        if (placing) {
          if (state.nodes[i] !== 0) return;
          next.nodes[i] = turn;
          next.hand[turn - 1]--;
          const winner = tsoroEngine.checkWin(next.nodes, turn) ? turn : null;
          onAction({ nextState: next, nextTurn: turn === 1 ? 2 : 1, winner, lastMove: `${seatLabel(turn)} placed a piece` });
          return;
        }
        if (state.nodes[i] === turn) { onLocal({ selected: localUI.selected === i ? null : i }); return; }
        if (localUI.selected != null && validDest.has(i)) {
          next.nodes[localUI.selected] = 0;
          next.nodes[i] = turn;
          const winner = tsoroEngine.checkWin(next.nodes, turn) ? turn : null;
          onAction({ nextState: next, nextTurn: turn === 1 ? 2 : 1, winner, lastMove: `${seatLabel(turn)} slid a piece` });
        }
      };
      const svg = svgEl("svg", { viewBox: "0 0 360 330", class: "ag-svg-board", role: "group", "aria-label": "Tsoro Yematatu board" });
      TSORO_EDGES.forEach(([a, b]) => {
        const [x1, y1] = TSORO_COORDS[a], [x2, y2] = TSORO_COORDS[b];
        svg.append(svgEl("line", { x1, y1, x2, y2, stroke: "#78350f", "stroke-width": 4 }));
      });
      TSORO_COORDS.forEach(([x, y], i) => {
        const occ = state.nodes[i];
        const isDest = validDest.has(i);
        const isMov = canAct && !placing && occ === turn && TSORO_ADJ[i].some((n) => state.nodes[n] === 0);
        svg.append(svgEl("circle", { cx: x, cy: y, r: isDest ? 12 : 8, fill: isDest ? "#fde68a" : "#78350f", stroke: isDest ? "#d97706" : "none", "stroke-width": 2.5 }));
        if (occ) svg.append(svgPiece(occ, x, y, 17, localUI.selected === i));
        svg.append(svgEl("circle", {
          cx: x, cy: y, r: 25, fill: "transparent",
          style: (isDest || isMov) ? "cursor:pointer" : "",
          onclick: () => (isDest || isMov) && handleNode(i),
        }));
      });
      return svg;
    },
  };

  // =========================================================================
  // 7. ACHI (3x3 Grid + Diagonals, 4 Pieces Each)
  // =========================================================================
  const ACHI_COORDS = [
    [70, 70], [180, 70], [290, 70],
    [70, 180], [180, 180], [290, 180],
    [70, 290], [180, 290], [290, 290],
  ];
  const ACHI_LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ];
  const ACHI_EDGES = [
    [0, 1], [1, 2], [3, 4], [4, 5], [6, 7], [7, 8],
    [0, 3], [3, 6], [1, 4], [4, 7], [2, 5], [5, 8],
    [0, 4], [4, 8], [2, 4], [4, 6],
  ];
  const ACHI_ADJ = Array.from({ length: 9 }, (_, i) =>
    ACHI_EDGES.filter(([a, b]) => a === i || b === i).map(([a, b]) => (a === i ? b : a))
  );

  const achiEngine = {
    initState: () => ({ nodes: Array(9).fill(0), hand: [4, 4] }),
    checkWin: (nodes, player) => ACHI_LINES.some((l) => l.every((n) => nodes[n] === player)),
    getScoreText: (s) => `P1 Hand: ${s.hand[0]} · P2 Hand: ${s.hand[1]}`,
    getPrompt: (s, turn, mySeat, localUI) => {
      if (mySeat !== turn) return `${seatLabel(turn)} is playing…`;
      if (s.hand[turn - 1] > 0) return `Tap any empty intersection to place (${s.hand[turn - 1]} left).`;
      return localUI.selected != null ? "Tap the adjacent empty point to slide." : "Tap one of your pieces next to the empty space.";
    },
    renderBoard({ state, turn, canAct, localUI, onLocal, onAction }) {
      const placing = state.hand[turn - 1] > 0;
      const validDest = new Set();
      if (canAct) {
        if (placing) state.nodes.forEach((v, i) => { if (v === 0) validDest.add(i); });
        else if (localUI.selected != null) ACHI_ADJ[localUI.selected].forEach((n) => { if (state.nodes[n] === 0) validDest.add(n); });
      }
      const handleNode = (i) => {
        if (!canAct) return;
        const next = clone(state);
        if (placing) {
          if (state.nodes[i] !== 0) return;
          next.nodes[i] = turn;
          next.hand[turn - 1]--;
          const winner = achiEngine.checkWin(next.nodes, turn) ? turn : null;
          onAction({ nextState: next, nextTurn: turn === 1 ? 2 : 1, winner, lastMove: `${seatLabel(turn)} placed a piece` });
          return;
        }
        if (state.nodes[i] === turn) { onLocal({ selected: localUI.selected === i ? null : i }); return; }
        if (localUI.selected != null && validDest.has(i)) {
          next.nodes[localUI.selected] = 0;
          next.nodes[i] = turn;
          const winner = achiEngine.checkWin(next.nodes, turn) ? turn : null;
          onAction({ nextState: next, nextTurn: turn === 1 ? 2 : 1, winner, lastMove: `${seatLabel(turn)} slid a piece` });
        }
      };
      const svg = svgEl("svg", { viewBox: "0 0 360 360", class: "ag-svg-board", role: "group", "aria-label": "Achi board" });
      ACHI_EDGES.forEach(([a, b]) => {
        const [x1, y1] = ACHI_COORDS[a], [x2, y2] = ACHI_COORDS[b];
        svg.append(svgEl("line", { x1, y1, x2, y2, stroke: "#78350f", "stroke-width": 4 }));
      });
      ACHI_COORDS.forEach(([x, y], i) => {
        const occ = state.nodes[i];
        const isDest = validDest.has(i);
        const isMov = canAct && !placing && occ === turn && ACHI_ADJ[i].some((n) => state.nodes[n] === 0);
        svg.append(svgEl("circle", { cx: x, cy: y, r: isDest ? 12 : 8, fill: isDest ? "#fde68a" : "#78350f", stroke: isDest ? "#d97706" : "none", "stroke-width": 2.5 }));
        if (occ) svg.append(svgPiece(occ, x, y, 18, localUI.selected === i));
        svg.append(svgEl("circle", {
          cx: x, cy: y, r: 26, fill: "transparent",
          style: (isDest || isMov) ? "cursor:pointer" : "",
          onclick: () => (isDest || isMov) && handleNode(i),
        }));
      });
      return svg;
    },
  };

  // =========================================================================
  // 8. SEEGA (5x5 Custodian Capture)
  // =========================================================================
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  function orthoNeighbors(r, c, rows, cols) {
    return DIRS4.map(([dr, dc]) => [r + dr, c + dc]).filter(([nr, nc]) => nr >= 0 && nr < rows && nc >= 0 && nc < cols);
  }

  const seegaEngine = {
    initState: () => ({ grid: Array(25).fill(0), hand: [12, 12], stepInTurn: 0 }),
    hasMove(grid, player) {
      for (let i = 0; i < 25; i++) {
        if (grid[i] !== player) continue;
        const r = Math.floor(i / 5), c = i % 5;
        if (orthoNeighbors(r, c, 5, 5).some(([nr, nc]) => grid[nr * 5 + nc] === 0)) return true;
      }
      return false;
    },
    getScoreText: (s) => {
      const b1 = s.grid.filter((v) => v === 1).length;
      const b2 = s.grid.filter((v) => v === 2).length;
      return `P1 Stones: ${b1}${s.hand[0] ? ` (+${s.hand[0]} hand)` : ""} · P2 Stones: ${b2}${s.hand[1] ? ` (+${s.hand[1]} hand)` : ""}`;
    },
    getPrompt: (s, turn, mySeat, localUI) => {
      if (mySeat !== turn) return `${seatLabel(turn)} is playing…`;
      if (s.hand[0] > 0 || s.hand[1] > 0) {
        return `Place stone ${s.stepInTurn + 1} of 2 (center square stays open until movement).`;
      }
      return localUI.selected != null ? "Tap an adjacent empty square to move." : "Tap one of your stones to slide orthogonally.";
    },
    renderBoard({ state, turn, canAct, localUI, onLocal, onAction }) {
      const placing = state.hand[0] > 0 || state.hand[1] > 0;
      const opp = turn === 1 ? 2 : 1;
      const validDest = new Set();
      if (canAct) {
        if (placing) {
          state.grid.forEach((v, i) => { if (v === 0 && i !== 12) validDest.add(i); });
        } else if (localUI.selected != null) {
          const r = Math.floor(localUI.selected / 5), c = localUI.selected % 5;
          orthoNeighbors(r, c, 5, 5).forEach(([nr, nc]) => {
            const idx = nr * 5 + nc;
            if (state.grid[idx] === 0) validDest.add(idx);
          });
        }
      }

      const handleCell = (i) => {
        if (!canAct) return;
        const next = clone(state);
        if (placing) {
          if (!validDest.has(i)) return;
          next.grid[i] = turn;
          next.hand[turn - 1]--;
          const finishTurn = next.stepInTurn >= 1 || next.hand[turn - 1] === 0;
          next.stepInTurn = finishTurn ? 0 : next.stepInTurn + 1;
          const nextT = finishTurn ? (next.hand[opp - 1] > 0 || next.hand[turn - 1] === 0 ? opp : turn) : turn;
          onAction({ nextState: next, nextTurn: nextT, winner: null, lastMove: `${seatLabel(turn)} placed a stone` });
          return;
        }
        if (state.grid[i] === turn) { onLocal({ selected: localUI.selected === i ? null : i }); return; }
        if (localUI.selected != null && validDest.has(i)) {
          next.grid[localUI.selected] = 0;
          next.grid[i] = turn;
          const r = Math.floor(i / 5), c = i % 5;
          let caps = 0;
          for (const [dr, dc] of DIRS4) {
            const mr = r + dr, mc = c + dc;
            const fr = r + dr * 2, fc = c + dc * 2;
            if (fr >= 0 && fr < 5 && fc >= 0 && fc < 5) {
              const mid = mr * 5 + mc;
              const far = fr * 5 + fc;
              if (mid !== 12 && next.grid[mid] === opp && next.grid[far] === turn) {
                next.grid[mid] = 0;
                caps++;
              }
            }
          }
          const oppCount = next.grid.filter((v) => v === opp).length;
          const winner = (oppCount <= 1 || !seegaEngine.hasMove(next.grid, opp)) ? turn : null;
          onAction({ nextState: next, nextTurn: opp, winner, lastMove: `${seatLabel(turn)} moved${caps ? ` & captured ${caps}` : ""}` });
        }
      };

      const gridEl = el("div", { class: "ag-grid ag-grid-5" });
      for (let i = 0; i < 25; i++) {
        const occ = state.grid[i];
        const isCenter = i === 12;
        const isDest = validDest.has(i);
        const isMov = canAct && !placing && occ === turn && orthoNeighbors(Math.floor(i / 5), i % 5, 5, 5).some(([nr, nc]) => state.grid[nr * 5 + nc] === 0);
        const btn = el("button", {
          type: "button",
          class: `ag-cell${isCenter ? " is-sanctuary" : ""}${isDest ? " is-legal" : ""}${localUI.selected === i ? " is-sel" : ""}`,
          disabled: !(isDest || isMov),
          "aria-label": `Row ${Math.floor(i / 5) + 1} Col ${i % 5 + 1}${isCenter ? " (Sanctuary)" : ""}`,
          onclick: () => handleCell(i),
        },
        occ ? el("span", { class: `ag-disc p${occ}` }) : (isCenter ? el("span", { class: "ag-center-mark" }, "✦") : null));
        gridEl.append(btn);
      }
      return gridEl;
    },
  };

  // =========================================================================
  // 9. DARA (5x6 Drop & Exact 3-in-a-Row Capture)
  // =========================================================================
  const daraEngine = {
    initState: () => ({ grid: Array(30).fill(0), hand: [12, 12], mustCapture: false }),
    lineRunLen(grid, idx, player, dr, dc) {
      const r0 = Math.floor(idx / 6), c0 = idx % 6;
      let len = 1;
      for (const s of [-1, 1]) {
        let r = r0 + dr * s, c = c0 + dc * s;
        while (r >= 0 && r < 5 && c >= 0 && c < 6 && grid[r * 6 + c] === player) {
          len++; r += dr * s; c += dc * s;
        }
      }
      return len;
    },
    makesThreeOrMore(grid, idx, player) {
      return daraEngine.lineRunLen(grid, idx, player, 0, 1) >= 3 ||
        daraEngine.lineRunLen(grid, idx, player, 1, 0) >= 3;
    },
    makesExactThree(grid, idx, player) {
      return daraEngine.lineRunLen(grid, idx, player, 0, 1) === 3 ||
        daraEngine.lineRunLen(grid, idx, player, 1, 0) === 3;
    },
    hasMove(grid, player) {
      for (let i = 0; i < 30; i++) {
        if (grid[i] !== player) continue;
        if (orthoNeighbors(Math.floor(i / 6), i % 6, 5, 6).some(([nr, nc]) => grid[nr * 6 + nc] === 0)) return true;
      }
      return false;
    },
    getScoreText: (s) => {
      const b1 = s.grid.filter((v) => v === 1).length;
      const b2 = s.grid.filter((v) => v === 2).length;
      return `P1: ${b1}${s.hand[0] ? ` (+${s.hand[0]} hand)` : ""} · P2: ${b2}${s.hand[1] ? ` (+${s.hand[1]} hand)` : ""}`;
    },
    getPrompt: (s, turn, mySeat, localUI) => {
      if (mySeat !== turn) return s.mustCapture ? `${seatLabel(turn)} made 3-in-a-row — picking a capture…` : `${seatLabel(turn)} is thinking…`;
      if (s.mustCapture) return "Exact 3-in-a-row! Tap any opponent stone to remove it.";
      if (s.hand[turn - 1] > 0) return `Drop a stone (${s.hand[turn - 1]} left) without forming 3-in-a-row.`;
      return localUI.selected != null ? "Tap an adjacent empty square to slide." : "Tap one of your stones to slide.";
    },
    renderBoard({ state, turn, canAct, localUI, onLocal, onAction }) {
      const opp = turn === 1 ? 2 : 1;
      const placing = state.hand[turn - 1] > 0;
      const validDest = new Set();
      const capTargets = new Set();

      if (canAct) {
        if (state.mustCapture) {
          state.grid.forEach((v, i) => { if (v === opp) capTargets.add(i); });
        } else if (placing) {
          const safe = [];
          const fallback = [];
          state.grid.forEach((v, i) => {
            if (v !== 0) return;
            const t = state.grid.slice();
            t[i] = turn;
            if (!daraEngine.makesThreeOrMore(t, i, turn)) safe.push(i);
            else fallback.push(i);
          });
          (safe.length ? safe : fallback).forEach((i) => validDest.add(i));
        } else if (localUI.selected != null) {
          orthoNeighbors(Math.floor(localUI.selected / 6), localUI.selected % 6, 5, 6).forEach(([nr, nc]) => {
            const idx = nr * 6 + nc;
            if (state.grid[idx] === 0) validDest.add(idx);
          });
        }
      }

      const handleCell = (i) => {
        if (!canAct) return;
        const next = clone(state);
        if (state.mustCapture) {
          if (!capTargets.has(i)) return;
          next.grid[i] = 0;
          next.mustCapture = false;
          const oppLeft = next.grid.filter((v) => v === opp).length;
          const winner = (oppLeft <= 2 || !daraEngine.hasMove(next.grid, opp)) ? turn : null;
          onAction({ nextState: next, nextTurn: opp, winner, lastMove: `${seatLabel(turn)} captured a stone` });
          return;
        }
        if (placing) {
          if (!validDest.has(i)) return;
          next.grid[i] = turn;
          next.hand[turn - 1]--;
          onAction({ nextState: next, nextTurn: opp, winner: null, lastMove: `${seatLabel(turn)} dropped a stone` });
          return;
        }
        if (state.grid[i] === turn) { onLocal({ selected: localUI.selected === i ? null : i }); return; }
        if (localUI.selected != null && validDest.has(i)) {
          next.grid[localUI.selected] = 0;
          next.grid[i] = turn;
          if (daraEngine.makesExactThree(next.grid, i, turn)) {
            next.mustCapture = true;
            onAction({ nextState: next, nextTurn: turn, winner: null, lastMove: `${seatLabel(turn)} formed 3-in-a-row!` });
          } else {
            const oppBlocked = next.hand[opp - 1] === 0 && !daraEngine.hasMove(next.grid, opp);
            onAction({ nextState: next, nextTurn: opp, winner: oppBlocked ? turn : null, lastMove: `${seatLabel(turn)} slid a stone` });
          }
        }
      };

      const gridEl = el("div", { class: "ag-grid ag-grid-6" });
      for (let i = 0; i < 30; i++) {
        const occ = state.grid[i];
        const isDest = validDest.has(i);
        const isCap = capTargets.has(i);
        const isMov = canAct && !state.mustCapture && !placing && occ === turn &&
          orthoNeighbors(Math.floor(i / 6), i % 6, 5, 6).some(([nr, nc]) => state.grid[nr * 6 + nc] === 0);
        gridEl.append(el("button", {
          type: "button",
          class: `ag-cell${isDest ? " is-legal" : ""}${isCap ? " is-capture" : ""}${localUI.selected === i ? " is-sel" : ""}`,
          disabled: !(isDest || isCap || isMov),
          "aria-label": `Row ${Math.floor(i / 6) + 1} Col ${(i % 6) + 1}`,
          onclick: () => handleCell(i),
        }, occ ? el("span", { class: `ag-disc p${occ}` }) : null));
      }
      return gridEl;
    },
  };

  // =========================================================================
  // 10. FANORONA (5x9 Madagascar Intersecting Board)
  // =========================================================================
  const FANO_DIRS8 = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
  const fanoronaEngine = {
    initState() {
      const g = Array(45).fill(0);
      for (let r = 0; r < 2; r++) for (let c = 0; c < 9; c++) g[r * 9 + c] = 2;
      const mid = [2, 1, 2, 1, 0, 2, 1, 2, 1];
      mid.forEach((v, c) => { g[2 * 9 + c] = v; });
      for (let r = 3; r < 5; r++) for (let c = 0; c < 9; c++) g[r * 9 + c] = 1;
      return { grid: g, chainPos: null, lastDir: null, visited: [], pendingChoice: null };
    },
    neighbors(idx) {
      const r = Math.floor(idx / 9), c = idx % 9;
      const dirs = (r + c) % 2 === 0 ? FANO_DIRS8 : DIRS4;
      return dirs.map(([dr, dc]) => ({ r: r + dr, c: c + dc, dr, dc }))
        .filter((p) => p.r >= 0 && p.r < 5 && p.c >= 0 && p.c < 9)
        .map((p) => ({ idx: p.r * 9 + p.c, dr: p.dr, dc: p.dc }));
    },
    lineCaptures(grid, from, to, dr, dc, opp) {
      const r2 = Math.floor(to / 9), c2 = to % 9;
      const r1 = Math.floor(from / 9), c1 = from % 9;
      const approach = [];
      let r = r2 + dr, c = c2 + dc;
      while (r >= 0 && r < 5 && c >= 0 && c < 9 && grid[r * 9 + c] === opp) {
        approach.push(r * 9 + c); r += dr; c += dc;
      }
      const withdraw = [];
      r = r1 - dr; c = c1 - dc;
      while (r >= 0 && r < 5 && c >= 0 && c < 9 && grid[r * 9 + c] === opp) {
        withdraw.push(r * 9 + c); r -= dr; c -= dc;
      }
      return { approach, withdraw };
    },
    legalMoves(state, turn) {
      const opp = turn === 1 ? 2 : 1;
      const moves = [];
      const starts = state.chainPos != null ? [state.chainPos] : Array.from({ length: 45 }, (_, i) => i).filter((i) => state.grid[i] === turn);
      for (const from of starts) {
        for (const nb of fanoronaEngine.neighbors(from)) {
          if (state.grid[nb.idx] !== 0) continue;
          if (state.chainPos != null) {
            if (state.visited.includes(nb.idx)) continue;
            if (state.lastDir && state.lastDir[0] === nb.dr && state.lastDir[1] === nb.dc) continue;
          }
          const caps = fanoronaEngine.lineCaptures(state.grid, from, nb.idx, nb.dr, nb.dc, opp);
          const isCap = caps.approach.length > 0 || caps.withdraw.length > 0;
          if (state.chainPos != null && !isCap) continue;
          moves.push({ from, to: nb.idx, dr: nb.dr, dc: nb.dc, caps, isCap });
        }
      }
      const capMoves = moves.filter((m) => m.isCap);
      return capMoves.length ? capMoves : (state.chainPos != null ? [] : moves);
    },
    applyCapture(state, turn, move, side) {
      const opp = turn === 1 ? 2 : 1;
      const next = clone(state);
      next.grid[move.from] = 0;
      next.grid[move.to] = turn;
      const captured = side === "withdraw" ? move.caps.withdraw : move.caps.approach;
      captured.forEach((p) => { next.grid[p] = 0; });
      next.pendingChoice = null;

      const oppLeft = next.grid.filter((v) => v === opp).length;
      if (oppLeft === 0) {
        next.chainPos = null; next.lastDir = null; next.visited = [];
        return { nextState: next, nextTurn: opp, winner: turn, lastMove: `${seatLabel(turn)} captured ${captured.length} & won!` };
      }

      if (captured.length > 0) {
        const probe = {
          ...next,
          chainPos: move.to,
          lastDir: [move.dr, move.dc],
          visited: [...(state.visited || [move.from]), move.to],
        };
        const more = fanoronaEngine.legalMoves(probe, turn);
        if (more.length > 0) {
          return { nextState: probe, nextTurn: turn, winner: null, lastMove: `${seatLabel(turn)} captured ${captured.length} (chain available)` };
        }
      }
      next.chainPos = null; next.lastDir = null; next.visited = [];
      const oppMoves = fanoronaEngine.legalMoves(next, opp);
      return {
        nextState: next,
        nextTurn: opp,
        winner: oppMoves.length === 0 ? turn : null,
        lastMove: `${seatLabel(turn)} ${captured.length ? `captured ${captured.length}` : "moved"}`,
      };
    },
    getScoreText: (s) => {
      const b1 = s.grid.filter((v) => v === 1).length;
      const b2 = s.grid.filter((v) => v === 2).length;
      return `P1: ${b1} stones · P2: ${b2} stones`;
    },
    getPrompt: (s, turn, mySeat, localUI) => {
      if (mySeat !== turn) return `${seatLabel(turn)} is playing Fanorona…`;
      if (s.pendingChoice) return "Both directions hit enemies — choose Forward or Backward capture.";
      if (s.chainPos != null) return "Chain capture! Continue capturing with the glowing stone, or End Turn.";
      return localUI.selected != null ? "Tap a highlighted intersection to move/capture." : "Your turn — tap a movable stone (captures are mandatory).";
    },
    renderBoard({ state, turn, canAct, localUI, onLocal, onAction }) {
      const opp = turn === 1 ? 2 : 1;
      const legal = canAct && !state.pendingChoice ? fanoronaEngine.legalMoves(state, turn) : [];
      const activeSrc = state.chainPos != null ? state.chainPos : localUI.selected;
      const movableSrcs = new Set(legal.map((m) => m.from));
      const destMap = new Map();
      if (activeSrc != null) {
        legal.filter((m) => m.from === activeSrc).forEach((m) => destMap.set(m.to, m));
      }

      const handleNode = (idx) => {
        if (!canAct || state.pendingChoice) return;
        if (state.chainPos == null && movableSrcs.has(idx)) {
          onLocal({ selected: localUI.selected === idx ? null : idx });
          return;
        }
        const m = destMap.get(idx);
        if (!m) return;
        if (m.caps.approach.length > 0 && m.caps.withdraw.length > 0) {
          const next = clone(state);
          next.pendingChoice = m;
          onAction({ nextState: next, nextTurn: turn, winner: null, lastMove: `${seatLabel(turn)} choosing capture side…` });
        } else {
          const side = m.caps.approach.length > 0 ? "approach" : "withdraw";
          onAction(fanoronaEngine.applyCapture(state, turn, m, side));
        }
      };

      const svg = svgEl("svg", { viewBox: "0 0 460 270", class: "ag-svg-board ag-fano-svg", role: "group", "aria-label": "Fanorona board" });
      for (let i = 0; i < 45; i++) {
        const r = Math.floor(i / 9), c = i % 9;
        const x1 = 30 + c * 50, y1 = 35 + r * 50;
        for (const nb of fanoronaEngine.neighbors(i)) {
          if (nb.idx <= i) continue;
          const nr = Math.floor(nb.idx / 9), nc = nb.idx % 9;
          svg.append(svgEl("line", { x1, y1, x2: 30 + nc * 50, y2: 35 + nr * 50, stroke: "#78350f", "stroke-width": 2.2 }));
        }
      }
      for (let i = 0; i < 45; i++) {
        const r = Math.floor(i / 9), c = i % 9;
        const x = 30 + c * 50, y = 35 + r * 50;
        const occ = state.grid[i];
        const isDest = destMap.has(i);
        const isSrc = canAct && state.chainPos == null && movableSrcs.has(i);
        svg.append(svgEl("circle", { cx: x, cy: y, r: isDest ? 8.5 : 4.5, fill: isDest ? "#fde68a" : "#78350f", stroke: isDest ? "#d97706" : "none", "stroke-width": 2 }));
        if (occ) svg.append(svgPiece(occ, x, y, 13, activeSrc === i));
        svg.append(svgEl("circle", {
          cx: x, cy: y, r: 22, fill: "transparent",
          style: (isDest || isSrc) ? "cursor:pointer" : "",
          onclick: () => (isDest || isSrc) && handleNode(i),
        }));
      }

      const wrap = el("div", { class: "ag-fano-wrap" }, svg);
      if (canAct && state.pendingChoice) {
        const m = state.pendingChoice;
        wrap.append(el("div", { class: "ag-action-bar" },
          el("button", {
            type: "button", class: "ag-choice-btn",
            onclick: () => onAction(fanoronaEngine.applyCapture(state, turn, m, "approach")),
          }, `Capture Forward (${m.caps.approach.length})`),
          el("button", {
            type: "button", class: "ag-choice-btn",
            onclick: () => onAction(fanoronaEngine.applyCapture(state, turn, m, "withdraw")),
          }, `Capture Backward (${m.caps.withdraw.length})`)
        ));
      } else if (canAct && state.chainPos != null) {
        wrap.append(el("div", { class: "ag-action-bar" },
          el("button", {
            type: "button", class: "ag-choice-btn alt",
            onclick: () => {
              const next = clone(state);
              next.chainPos = null; next.lastDir = null; next.visited = [];
              const oppMoves = fanoronaEngine.legalMoves(next, opp);
              onAction({ nextState: next, nextTurn: opp, winner: oppMoves.length === 0 ? turn : null, lastMove: `${seatLabel(turn)} ended capture chain` });
            },
          }, "End Turn")
        ));
      }
      return wrap;
    },
  };

  // =========================================================================
  // 11. YOTE (5x6 Drop / Step / Jump + Bonus Enemy Removal)
  // =========================================================================
  const yoteEngine = {
    initState: () => ({ grid: Array(30).fill(0), hand: [12, 12], mustBonusCapture: false }),
    hasMove(state, player) {
      if (state.hand[player - 1] > 0 && state.grid.some((v) => v === 0)) return true;
      const opp = player === 1 ? 2 : 1;
      for (let i = 0; i < 30; i++) {
        if (state.grid[i] !== player) continue;
        const r = Math.floor(i / 6), c = i % 6;
        for (const [dr, dc] of DIRS4) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < 5 && nc >= 0 && nc < 6) {
            if (state.grid[nr * 6 + nc] === 0) return true;
            const jr = r + dr * 2, jc = c + dc * 2;
            if (jr >= 0 && jr < 5 && jc >= 0 && jc < 6 && state.grid[nr * 6 + nc] === opp && state.grid[jr * 6 + jc] === 0) return true;
          }
        }
      }
      return false;
    },
    getScoreText: (s) => {
      const b1 = s.grid.filter((v) => v === 1).length;
      const b2 = s.grid.filter((v) => v === 2).length;
      return `P1: ${b1} board (+${s.hand[0]} hand) · P2: ${b2} board (+${s.hand[1]} hand)`;
    },
    getPrompt: (s, turn, mySeat, localUI) => {
      if (mySeat !== turn) return s.mustBonusCapture ? `${seatLabel(turn)} jumped! Choosing bonus capture…` : `${seatLabel(turn)} is thinking…`;
      if (s.mustBonusCapture) return "Jump capture! Tap any opponent stone on the board for your bonus capture.";
      if (localUI.selected != null) return "Tap an adjacent empty square, or jump over an enemy stone.";
      return s.hand[turn - 1] > 0
        ? `Tap an empty square to drop (${s.hand[turn - 1]} in hand), or tap your stone to move/jump.`
        : "Your turn — tap one of your stones to step or jump-capture.";
    },
    renderBoard({ state, turn, canAct, localUI, onLocal, onAction }) {
      const opp = turn === 1 ? 2 : 1;
      const bonusTargets = new Set();
      const stepDests = new Set();
      const jumpDests = new Map();

      if (canAct) {
        if (state.mustBonusCapture) {
          state.grid.forEach((v, i) => { if (v === opp) bonusTargets.add(i); });
        } else if (localUI.selected != null) {
          const r = Math.floor(localUI.selected / 6), c = localUI.selected % 6;
          for (const [dr, dc] of DIRS4) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < 5 && nc >= 0 && nc < 6) {
              const adj = nr * 6 + nc;
              if (state.grid[adj] === 0) stepDests.add(adj);
              const jr = r + dr * 2, jc = c + dc * 2;
              if (jr >= 0 && jr < 5 && jc >= 0 && jc < 6 && state.grid[adj] === opp && state.grid[jr * 6 + jc] === 0) {
                jumpDests.set(jr * 6 + jc, adj);
              }
            }
          }
        }
      }

      const checkWinAfter = (next) => {
        const oppTotal = next.grid.filter((v) => v === opp).length + next.hand[opp - 1];
        if (oppTotal === 0 || !yoteEngine.hasMove(next, opp)) return turn;
        return null;
      };

      const handleCell = (i) => {
        if (!canAct) return;
        const next = clone(state);
        if (state.mustBonusCapture) {
          if (!bonusTargets.has(i)) return;
          next.grid[i] = 0;
          next.mustBonusCapture = false;
          onAction({ nextState: next, nextTurn: opp, winner: checkWinAfter(next), lastMove: `${seatLabel(turn)} took bonus stone` });
          return;
        }
        if (state.grid[i] === turn) {
          onLocal({ selected: localUI.selected === i ? null : i });
          return;
        }
        if (localUI.selected != null) {
          if (jumpDests.has(i)) {
            const mid = jumpDests.get(i);
            next.grid[localUI.selected] = 0;
            next.grid[mid] = 0;
            next.grid[i] = turn;
            const oppBoard = next.grid.filter((v) => v === opp).length;
            if (oppBoard > 0) {
              next.mustBonusCapture = true;
              onAction({ nextState: next, nextTurn: turn, winner: null, lastMove: `${seatLabel(turn)} jumped an enemy stone!` });
            } else if (next.hand[opp - 1] > 0) {
              next.hand[opp - 1]--;
              onAction({ nextState: next, nextTurn: opp, winner: checkWinAfter(next), lastMove: `${seatLabel(turn)} jumped & removed 1 from hand` });
            } else {
              onAction({ nextState: next, nextTurn: opp, winner: turn, lastMove: `${seatLabel(turn)} cleared the board!` });
            }
            return;
          }
          if (stepDests.has(i)) {
            next.grid[localUI.selected] = 0;
            next.grid[i] = turn;
            onAction({ nextState: next, nextTurn: opp, winner: checkWinAfter(next), lastMove: `${seatLabel(turn)} stepped` });
            return;
          }
        }
        if (state.grid[i] === 0 && state.hand[turn - 1] > 0 && localUI.selected == null) {
          next.grid[i] = turn;
          next.hand[turn - 1]--;
          onAction({ nextState: next, nextTurn: opp, winner: checkWinAfter(next), lastMove: `${seatLabel(turn)} placed a stone` });
        }
      };

      const gridEl = el("div", { class: "ag-grid ag-grid-6" });
      for (let i = 0; i < 30; i++) {
        const occ = state.grid[i];
        const isBonus = bonusTargets.has(i);
        const isJump = jumpDests.has(i);
        const isStep = stepDests.has(i);
        const canDrop = canAct && !state.mustBonusCapture && localUI.selected == null && state.hand[turn - 1] > 0 && occ === 0;
        const isOwn = canAct && !state.mustBonusCapture && occ === turn;
        const clickable = isBonus || isJump || isStep || canDrop || isOwn;
        gridEl.append(el("button", {
          type: "button",
          class: `ag-cell${(isStep || canDrop) ? " is-legal" : ""}${(isJump || isBonus) ? " is-capture" : ""}${localUI.selected === i ? " is-sel" : ""}`,
          disabled: !clickable,
          "aria-label": `Row ${Math.floor(i / 6) + 1} Col ${(i % 6) + 1}`,
          onclick: () => clickable && handleCell(i),
        }, occ ? el("span", { class: `ag-disc p${occ}` }) : null));
      }
      return gridEl;
    },
  };

  const ENGINES = {
    oware: owareEngine,
    ayoayo: ayoayoEngine,
    bao: baoEngine,
    morabaraba: morabarabaEngine,
    shisima: shisimaEngine,
    tsoro: tsoroEngine,
    achi: achiEngine,
    seega: seegaEngine,
    dara: daraEngine,
    fanorona: fanoronaEngine,
    yote: yoteEngine,
  };

  window.AFRICAN_GAMES = { CATALOG, BY_KEY, ENGINES };
})();

