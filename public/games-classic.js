// ============================================================
// Youth Ladder Zambia: games-classic.js
// Adds Chess and Checkers (full rule engines + boards) to the games
// registry created by games-engine.js, and attaches icon / colour /
// category metadata to every game for the upgraded lobby.
// Load order: games-engine.js -> games-classic.js -> games-ui.js
// ============================================================
(() => {
  "use strict";

  const G = window.AFRICAN_GAMES;
  if (!G) return;

  const clone = (x) => JSON.parse(JSON.stringify(x));
  const rc = (i) => [Math.floor(i / 8), i % 8];
  const inB = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const TEXT_VS = "\uFE0E"; // force text (not emoji) rendering of chess glyphs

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

  // =========================================================================
  // CHESS
  // Seat 1 = White (bottom), Seat 2 = Black. Board index 0 = a8, 63 = h1.
  // =========================================================================
  const FILES = "abcdefgh";
  const sqName = (i) => FILES[i % 8] + (8 - Math.floor(i / 8));
  const GLYPH = { K: "\u265A", Q: "\u265B", R: "\u265C", B: "\u265D", N: "\u265E", P: "\u265F" };
  const PIECE_NAME = { K: "king", Q: "queen", R: "rook", B: "bishop", N: "knight", P: "pawn" };
  const PIECE_VALUE = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
  const KNIGHT_D = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const KING_D = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const BISHOP_D = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ROOK_D = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const PROMOS = ["Q", "R", "B", "N"];

  function chessStartBoard() {
    const b = Array(64).fill("");
    const back = ["R", "N", "B", "Q", "K", "B", "N", "R"];
    for (let c = 0; c < 8; c++) {
      b[c] = "b" + back[c];
      b[8 + c] = "bP";
      b[48 + c] = "wP";
      b[56 + c] = "w" + back[c];
    }
    return b;
  }

  function attacked(board, sq, by) {
    const [r, c] = rc(sq);
    const pr = by === "w" ? r + 1 : r - 1;
    for (const dc of [-1, 1]) {
      if (inB(pr, c + dc) && board[pr * 8 + c + dc] === by + "P") return true;
    }
    for (const [dr, dc] of KNIGHT_D) {
      const nr = r + dr, nc = c + dc;
      if (inB(nr, nc) && board[nr * 8 + nc] === by + "N") return true;
    }
    for (const [dr, dc] of KING_D) {
      const nr = r + dr, nc = c + dc;
      if (inB(nr, nc) && board[nr * 8 + nc] === by + "K") return true;
    }
    for (const [dr, dc] of ROOK_D) {
      let nr = r + dr, nc = c + dc;
      while (inB(nr, nc)) {
        const p = board[nr * 8 + nc];
        if (p) { if (p[0] === by && (p[1] === "R" || p[1] === "Q")) return true; break; }
        nr += dr; nc += dc;
      }
    }
    for (const [dr, dc] of BISHOP_D) {
      let nr = r + dr, nc = c + dc;
      while (inB(nr, nc)) {
        const p = board[nr * 8 + nc];
        if (p) { if (p[0] === by && (p[1] === "B" || p[1] === "Q")) return true; break; }
        nr += dr; nc += dc;
      }
    }
    return false;
  }

  function pseudoMoves(st, from) {
    const b = st.board, p = b[from];
    if (!p) return [];
    const col = p[0], t = p[1], enemy = col === "w" ? "b" : "w";
    const [r, c] = rc(from);
    const out = [];
    const add = (to, extra) => out.push({ from, to, ...(extra || {}) });

    if (t === "P") {
      const dir = col === "w" ? -1 : 1;
      const startR = col === "w" ? 6 : 1;
      const lastR = col === "w" ? 0 : 7;
      const one = r + dir;
      if (inB(one, c) && !b[one * 8 + c]) {
        const to = one * 8 + c;
        if (one === lastR) PROMOS.forEach((pr) => add(to, { promo: pr }));
        else add(to);
        const twoTo = (r + 2 * dir) * 8 + c;
        if (r === startR && !b[twoTo]) add(twoTo, { dbl: true });
      }
      for (const dc of [-1, 1]) {
        const nc = c + dc;
        if (!inB(one, nc)) continue;
        const to = one * 8 + nc, tp = b[to];
        if (tp && tp[0] === enemy) {
          if (one === lastR) PROMOS.forEach((pr) => add(to, { promo: pr }));
          else add(to);
        } else if (!tp && to === st.ep) {
          add(to, { ep: true });
        }
      }
    } else if (t === "N" || t === "K") {
      for (const [dr, dc] of (t === "N" ? KNIGHT_D : KING_D)) {
        const nr = r + dr, nc = c + dc;
        if (!inB(nr, nc)) continue;
        const tp = b[nr * 8 + nc];
        if (!tp || tp[0] === enemy) add(nr * 8 + nc);
      }
      if (t === "K") {
        const home = col === "w" ? 60 : 4;
        if (from === home && !attacked(b, home, enemy)) {
          // King side
          if (st.castle[col + "K"] && b[home + 3] === col + "R" && !b[home + 1] && !b[home + 2]
            && !attacked(b, home + 1, enemy) && !attacked(b, home + 2, enemy)) {
            add(home + 2, { castle: "K" });
          }
          // Queen side
          if (st.castle[col + "Q"] && b[home - 4] === col + "R" && !b[home - 1] && !b[home - 2] && !b[home - 3]
            && !attacked(b, home - 1, enemy) && !attacked(b, home - 2, enemy)) {
            add(home - 2, { castle: "Q" });
          }
        }
      }
    } else {
      const dirs = t === "R" ? ROOK_D : t === "B" ? BISHOP_D : ROOK_D.concat(BISHOP_D);
      for (const [dr, dc] of dirs) {
        let nr = r + dr, nc = c + dc;
        while (inB(nr, nc)) {
          const tp = b[nr * 8 + nc];
          if (!tp) add(nr * 8 + nc);
          else { if (tp[0] === enemy) add(nr * 8 + nc); break; }
          nr += dr; nc += dc;
        }
      }
    }
    return out;
  }

  function boardAfter(b, m) {
    const nb = b.slice();
    const p = nb[m.from], col = p[0];
    nb[m.from] = "";
    if (m.ep) nb[m.to + (col === "w" ? 8 : -8)] = "";
    nb[m.to] = m.promo ? col + m.promo : p;
    if (m.castle === "K") { nb[m.to - 1] = nb[m.to + 1]; nb[m.to + 1] = ""; }
    else if (m.castle === "Q") { nb[m.to + 1] = nb[m.to - 2]; nb[m.to - 2] = ""; }
    return nb;
  }

  function legalMoves(st, col) {
    const enemy = col === "w" ? "b" : "w";
    const out = [];
    for (let i = 0; i < 64; i++) {
      const p = st.board[i];
      if (!p || p[0] !== col) continue;
      for (const m of pseudoMoves(st, i)) {
        const nb = boardAfter(st.board, m);
        if (!attacked(nb, nb.indexOf(col + "K"), enemy)) out.push(m);
      }
    }
    return out;
  }

  function applyChess(st, m) {
    const p = st.board[m.from], col = p[0], t = p[1];
    const captured = m.ep ? (col === "w" ? "bP" : "wP") : st.board[m.to];
    const nb = boardAfter(st.board, m);
    const castle = { ...st.castle };
    if (t === "K") { castle[col + "K"] = false; castle[col + "Q"] = false; }
    const corners = { 0: "bQ", 7: "bK", 56: "wQ", 63: "wK" };
    if (corners[m.from]) castle[corners[m.from]] = false;
    if (corners[m.to]) castle[corners[m.to]] = false;
    const caps = { w: st.caps.w.slice(), b: st.caps.b.slice() };
    if (captured) caps[captured[0]].push(captured[1]);
    return {
      board: nb,
      castle,
      ep: m.dbl ? (m.from + m.to) / 2 : -1,
      half: (t === "P" || captured) ? 0 : st.half + 1,
      last: [m.from, m.to],
      caps,
      check: false,
    };
  }

  function insufficientMaterial(board) {
    const rest = board.filter((p) => p && p[1] !== "K");
    if (!rest.length) return true;
    return rest.length === 1 && (rest[0][1] === "B" || rest[0][1] === "N");
  }

  // Returns { state, winner, check } after `m` is played by `col`.
  function chessPlay(st, m, col) {
    const enemy = col === "w" ? "b" : "w";
    const next = applyChess(st, m);
    const inCheck = attacked(next.board, next.board.indexOf(enemy + "K"), col);
    next.check = inCheck;
    const replies = legalMoves(next, enemy);
    let winner = null;
    let ending = "";
    if (!replies.length) {
      if (inCheck) { winner = col === "w" ? 1 : 2; ending = "checkmate"; }
      else { winner = 0; ending = "stalemate"; }
    } else if (next.half >= 100) { winner = 0; ending = "50-move draw"; }
    else if (insufficientMaterial(next.board)) { winner = 0; ending = "insufficient material"; }
    return { state: next, winner, ending, check: inCheck };
  }

  const matSum = (list) => list.reduce((s, t) => s + (PIECE_VALUE[t] || 0), 0);
  const glyphs = (list) => list.map((t) => GLYPH[t] + TEXT_VS).join("") || "—";

  const chessEngine = {
    initState: () => ({
      board: chessStartBoard(),
      castle: { wK: true, wQ: true, bK: true, bQ: true },
      ep: -1,
      half: 0,
      last: null,
      check: false,
      caps: { w: [], b: [] },
    }),

    getScoreText(s) {
      const diff = matSum(s.caps.b) - matSum(s.caps.w); // + = White ahead
      const edge = diff === 0 ? "Material level" : diff > 0 ? `White +${diff}` : `Black +${-diff}`;
      return `White took ${glyphs(s.caps.b)} · Black took ${glyphs(s.caps.w)} · ${edge}`;
    },

    getPrompt(s, turn, mySeat, localUI) {
      const who = turn === 1 ? "White" : "Black";
      const chk = s.check ? "Check! " : "";
      if (mySeat !== turn) return `${chk}${who} is thinking…`;
      if (localUI?.promo) return "Choose what your pawn becomes.";
      return `${chk}${localUI?.selected != null ? "Tap a highlighted square to move." : "Your move — tap one of your pieces."}`;
    },

    renderBoard({ state, turn, mySeat, canAct, localUI, onLocal, onAction }) {
      const col = turn === 1 ? "w" : "b";
      const flip = mySeat === 2;
      const sel = localUI?.selected ?? null;
      const legal = canAct ? legalMoves(state, col) : [];
      const movable = new Set(legal.map((m) => m.from));
      const dests = new Map();
      if (sel != null) {
        legal.filter((m) => m.from === sel).forEach((m) => {
          dests.set(m.to, (dests.get(m.to) || []).concat(m));
        });
      }

      const play = (m) => {
        const res = chessPlay(state, m, col);
        const piece = state.board[m.from][1];
        const name = `${turn === 1 ? "White" : "Black"} ${PIECE_NAME[piece]}`;
        const tail = res.ending === "checkmate" ? " — checkmate!"
          : res.ending ? ` — ${res.ending}`
          : res.check ? " — check!" : "";
        const cap = state.board[m.to] || m.ep ? " ×" : "";
        const extra = m.promo ? ` =${m.promo}` : m.castle ? (m.castle === "K" ? " (O-O)" : " (O-O-O)") : "";
        onAction({
          nextState: res.state,
          nextTurn: turn === 1 ? 2 : 1,
          winner: res.winner,
          lastMove: `${name} ${sqName(m.from)}→${sqName(m.to)}${cap}${extra}${tail}`,
        });
      };

      const handle = (i) => {
        if (!canAct || localUI?.promo) return;
        const p = state.board[i];
        if (sel != null && dests.has(i)) {
          const ms = dests.get(i);
          if (ms.length > 1 || ms[0].promo) onLocal({ promo: { from: sel, to: i } });
          else play(ms[0]);
          return;
        }
        if (p && p[0] === col && movable.has(i)) onLocal({ selected: sel === i ? null : i });
        else if (sel != null) onLocal({ selected: null });
      };

      const grid = el("div", { class: `ag-chess${flip ? " is-flipped" : ""}`, role: "grid", "aria-label": "Chess board" });
      for (let vr = 0; vr < 8; vr++) {
        for (let vc = 0; vc < 8; vc++) {
          const r = flip ? 7 - vr : vr, c = flip ? 7 - vc : vc;
          const i = r * 8 + c, p = state.board[i];
          const isDest = dests.has(i);
          const cls = [
            "ag-sq",
            (r + c) % 2 === 0 ? "light" : "dark",
            sel === i ? "is-sel" : "",
            isDest ? "is-dest" : "",
            isDest && (p || dests.get(i).some((m) => m.ep)) ? "is-cap" : "",
            state.last && (state.last[0] === i || state.last[1] === i) ? "is-last" : "",
            state.check && p === col + "K" ? "is-check" : "",
            canAct && movable.has(i) && sel == null ? "is-movable" : "",
          ].filter(Boolean).join(" ");
          const clickable = canAct && !localUI?.promo && (isDest || movable.has(i) || sel === i);
          grid.append(el("button", {
            type: "button",
            class: cls,
            disabled: !clickable,
            "aria-label": `${sqName(i)}${p ? " " + (p[0] === "w" ? "white" : "black") + " " + PIECE_NAME[p[1]] : ""}`,
            onclick: () => handle(i),
          },
          vc === 0 ? el("span", { class: "ag-coord rank" }, String(8 - r)) : null,
          vr === 7 ? el("span", { class: "ag-coord file" }, FILES[c]) : null,
          p ? el("span", { class: `ag-cp ${p[0] === "w" ? "cw" : "cb"}` }, GLYPH[p[1]] + TEXT_VS) : null));
        }
      }

      const wrap = el("div", { class: "ag-chess-wrap" }, grid);
      if (localUI?.promo && canAct) {
        const { from, to } = localUI.promo;
        wrap.append(el("div", { class: "ag-promo", role: "group", "aria-label": "Promotion choice" },
          ...PROMOS.map((pr) => el("button", {
            type: "button",
            class: `ag-promo-btn ${col === "w" ? "cw" : "cb"}`,
            "aria-label": `Promote to ${PIECE_NAME[pr]}`,
            onclick: () => {
              const m = legal.find((x) => x.from === from && x.to === to && x.promo === pr);
              if (m) play(m);
            },
          }, GLYPH[pr] + TEXT_VS)),
          el("button", { type: "button", class: "ag-choice-btn alt", onclick: () => onLocal({ promo: null, selected: null }) }, "Cancel")));
      }
      return wrap;
    },
  };

  // =========================================================================
  // CHECKERS (English / American draughts, 8x8)
  // Values: 0 empty, 1 = P1 man, 2 = P2 man, 3 = P1 king, 4 = P2 king.
  // Captures are compulsory, multi-jumps are chained one jump per move
  // (state.chain = the piece that must keep jumping). Men crowned mid-jump stop.
  // =========================================================================
  const ckOwner = (v) => (v === 1 || v === 3 ? 1 : v === 2 || v === 4 ? 2 : 0);
  const ckIsKing = (v) => v >= 3;
  const ckDirs = (v) => {
    if (ckIsKing(v)) return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    return ckOwner(v) === 1 ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
  };

  function ckStart() {
    const b = Array(64).fill(0);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if ((r + c) % 2 !== 1) continue;
        if (r <= 2) b[r * 8 + c] = 2;
        else if (r >= 5) b[r * 8 + c] = 1;
      }
    }
    return b;
  }

  function ckJumps(b, i) {
    const v = b[i], p = ckOwner(v), [r, c] = rc(i), out = [];
    for (const [dr, dc] of ckDirs(v)) {
      const lr = r + 2 * dr, lc = c + 2 * dc;
      if (!inB(lr, lc)) continue;
      const mid = (r + dr) * 8 + (c + dc);
      if (b[mid] && ckOwner(b[mid]) !== p && !b[lr * 8 + lc]) out.push({ from: i, to: lr * 8 + lc, over: mid });
    }
    return out;
  }

  function ckSteps(b, i) {
    const [r, c] = rc(i), out = [];
    for (const [dr, dc] of ckDirs(b[i])) {
      const nr = r + dr, nc = c + dc;
      if (inB(nr, nc) && !b[nr * 8 + nc]) out.push({ from: i, to: nr * 8 + nc, over: null });
    }
    return out;
  }

  function ckMoves(st, p) {
    if (st.chain != null && st.chain >= 0) return ckJumps(st.board, st.chain);
    const jumps = [], steps = [];
    for (let i = 0; i < 64; i++) {
      if (ckOwner(st.board[i]) !== p) continue;
      jumps.push(...ckJumps(st.board, i));
      steps.push(...ckSteps(st.board, i));
    }
    return jumps.length ? jumps : steps;
  }

  function ckApply(st, m, p) {
    const b = st.board.slice();
    const wasKing = ckIsKing(b[m.from]);
    let v = b[m.from];
    b[m.from] = 0;
    const isJump = m.over != null;
    if (isJump) b[m.over] = 0;
    let crowned = false;
    const tr = Math.floor(m.to / 8);
    if (!wasKing && ((p === 1 && tr === 0) || (p === 2 && tr === 7))) { v = p === 1 ? 3 : 4; crowned = true; }
    b[m.to] = v;
    const caps = st.caps.slice();
    if (isJump) caps[p - 1]++;
    const chain = isJump && !crowned && ckJumps(b, m.to).length ? m.to : -1;
    const quiet = (isJump || !wasKing) ? 0 : st.quiet + 1;
    return { board: b, chain, quiet, last: [m.from, m.to], caps, crowned };
  }

  const ckCount = (b, p) => b.filter((v) => ckOwner(v) === p).length;

  const checkersEngine = {
    initState: () => ({ board: ckStart(), chain: -1, quiet: 0, last: null, caps: [0, 0] }),

    getScoreText(s) {
      return `P1 pieces ${ckCount(s.board, 1)} · P2 pieces ${ckCount(s.board, 2)} · Captured P1 ${s.caps[0]} / P2 ${s.caps[1]}`;
    },

    getPrompt(s, turn, mySeat) {
      if (mySeat !== turn) return `${turn === 1 ? "Player 1" : "Player 2"} is playing…`;
      if (s.chain >= 0) return "Keep jumping with the same piece!";
      const mustJump = ckMoves(s, turn).some((m) => m.over != null);
      return mustJump ? "You must capture — tap a glowing piece." : "Your move — tap one of your pieces.";
    },

    renderBoard({ state, turn, mySeat, canAct, localUI, onLocal, onAction }) {
      const flip = mySeat === 2;
      const moves = canAct ? ckMoves(state, turn) : [];
      const sel = state.chain >= 0 && canAct ? state.chain : (localUI?.selected ?? null);
      const movable = new Set(moves.map((m) => m.from));
      const forced = moves.some((m) => m.over != null);
      const dests = new Map(moves.filter((m) => m.from === sel).map((m) => [m.to, m]));

      const play = (m) => {
        const res = ckApply(state, m, turn);
        const { crowned, ...nextState } = res;
        let winner = null, nextTurn = turn, text;
        const moverName = `Player ${turn}`;
        if (m.over != null) text = `${moverName} jumped a piece${crowned ? " and was crowned!" : res.chain >= 0 ? " — can jump again" : ""}`;
        else text = `${moverName} moved${crowned ? " and was crowned!" : ""}`;
        if (res.chain < 0) {
          nextTurn = turn === 1 ? 2 : 1;
          const oppMoves = ckMoves({ ...nextState, chain: -1 }, nextTurn);
          if (ckCount(nextState.board, nextTurn) === 0 || !oppMoves.length) { winner = turn; text += " — no moves left for the opponent!"; }
          else if (nextState.quiet >= 80) { winner = 0; text = "Draw — 40 moves without a capture or man move"; }
        }
        onAction({ nextState, nextTurn, winner, lastMove: text });
      };

      const handle = (i) => {
        if (!canAct) return;
        if (sel != null && dests.has(i)) { play(dests.get(i)); return; }
        if (state.chain >= 0) return;
        if (ckOwner(state.board[i]) === turn && movable.has(i)) onLocal({ selected: sel === i ? null : i });
        else if (sel != null) onLocal({ selected: null });
      };

      const grid = el("div", { class: `ag-checkers${flip ? " is-flipped" : ""}`, role: "grid", "aria-label": "Checkers board" });
      for (let vr = 0; vr < 8; vr++) {
        for (let vc = 0; vc < 8; vc++) {
          const r = flip ? 7 - vr : vr, c = flip ? 7 - vc : vc;
          const i = r * 8 + c, v = state.board[i];
          const playable = (r + c) % 2 === 1;
          const isDest = dests.has(i);
          const cls = [
            "ag-ck-sq",
            playable ? "dark" : "light",
            sel === i ? "is-sel" : "",
            isDest ? "is-dest" : "",
            isDest && dests.get(i).over != null ? "is-cap" : "",
            state.last && (state.last[0] === i || state.last[1] === i) ? "is-last" : "",
            canAct && forced && movable.has(i) && sel == null ? "is-forced" : "",
            canAct && !forced && movable.has(i) && sel == null ? "is-movable" : "",
          ].filter(Boolean).join(" ");
          const clickable = canAct && playable && (isDest || (state.chain < 0 && movable.has(i)) || sel === i);
          grid.append(el("button", {
            type: "button",
            class: cls,
            disabled: !clickable,
            "aria-label": playable ? `Row ${r + 1} column ${c + 1}${v ? ", Player " + ckOwner(v) + (ckIsKing(v) ? " king" : " piece") : ""}` : "Light square",
            onclick: () => handle(i),
          }, v ? el("span", { class: `ag-ck p${ckOwner(v)}${ckIsKing(v) ? " is-king" : ""}` }, ckIsKing(v) ? "\u265B" + TEXT_VS : null) : null));
        }
      }
      return el("div", { class: "ag-chess-wrap" }, grid);
    },
  };

  // =========================================================================
  // Register + metadata (icon, colours, category) for the upgraded lobby
  // =========================================================================
  const NEW_GAMES = [
    {
      key: "chess",
      name: "Chess",
      origin: "Worldwide · The classic",
      summary: "Full rules: castling, en passant, promotion, check & checkmate.",
      rules: "Player 1 is White and moves first. Tap a piece, then a highlighted square. Protect your king — checkmate wins; stalemate, the 50-move rule or too little material is a draw. Pawns reaching the far side can become a queen, rook, bishop or knight.",
    },
    {
      key: "checkers",
      name: "Checkers",
      origin: "Worldwide · Draughts",
      summary: "8×8 draughts with compulsory captures, multi-jumps and kings.",
      rules: "Move diagonally forward on the dark squares. If you can jump an opponent piece you must — keep jumping with the same piece while you can. Reach the far row to become a king (moves both ways). Capture or block every opposing piece to win.",
    },
  ];

  NEW_GAMES.slice().reverse().forEach((g) => { G.CATALOG.unshift(g); G.BY_KEY[g.key] = g; });
  G.ENGINES.chess = chessEngine;
  G.ENGINES.checkers = checkersEngine;

  const META = {
    chess:      { icon: "\u265E", cat: "classic", a: "#334155", b: "#0f172a" },
    checkers:   { icon: "\u26C0", cat: "classic", a: "#dc2626", b: "#7f1d1d" },
    oware:      { icon: "\uD83C\uDF30", cat: "mancala", a: "#b45309", b: "#78350f" },
    ayoayo:     { icon: "\uD83C\uDF3E", cat: "mancala", a: "#ca8a04", b: "#854d0e" },
    bao:        { icon: "\uD83E\uDEA8", cat: "mancala", a: "#0f766e", b: "#134e4a" },
    morabaraba: { icon: "\uD83D\uDC04", cat: "lines", a: "#7c3aed", b: "#4c1d95" },
    shisima:    { icon: "\uD83E\uDD8B", cat: "lines", a: "#0891b2", b: "#164e63" },
    tsoro:      { icon: "\uD83D\uDD3A", cat: "lines", a: "#e11d48", b: "#881337" },
    achi:       { icon: "\u2694\uFE0F", cat: "lines", a: "#16a34a", b: "#14532d" },
    seega:      { icon: "\uD83C\uDFFA", cat: "capture", a: "#ea580c", b: "#7c2d12" },
    dara:       { icon: "\uD83C\uDFAF", cat: "capture", a: "#2563eb", b: "#1e3a8a" },
    fanorona:   { icon: "\uD83E\uDDED", cat: "capture", a: "#c026d3", b: "#701a75" },
    yote:       { icon: "\uD83E\uDD41", cat: "capture", a: "#65a30d", b: "#365314" },
  };
  G.CATALOG.forEach((g) => Object.assign(g, META[g.key] || { icon: "\uD83C\uDFB2", cat: "capture", a: "#92400e", b: "#451a03" }));
  G.CATEGORIES = [
    ["all", "All games"],
    ["classic", "\u265E Classics"],
    ["mancala", "\uD83C\uDF30 Seed games"],
    ["lines", "\uD83D\uDD3A Lines & mills"],
    ["capture", "\u2694\uFE0F Capture"],
  ];

  // Exposed for automated tests only
  G.__classic = { legalMoves, chessPlay, chessEngine, checkersEngine, ckMoves, ckApply, clone };
})();
