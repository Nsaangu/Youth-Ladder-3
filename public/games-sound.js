// ============================================================
// Youth Ladder Zambia: games-sound.js
// A sound for every move, in the "voice" of each game's pieces, plus a light tap
// on the phone's vibration motor, like setting a piece down on a board.
//
//   chess        wooden pieces: each kind has its own weight (pawn tap ... king thud),
//                knight = clip-clop, castling = two knocks, check = woodblock tick
//   checkers     crisp discs: slide + "tok", jumps hop, crowning stacks a second disc
//   oware / ayoayo / bao   seeds or stones: scooped up, then dropped into pits one by one
//                (one tick per seed, a hollow thock in the last pit), captures poured into the store
//   morabaraba (clay cows) · shisima (bottle caps) · tsoro (stone) · achi (wood) ·
//   seega (shells) · dara (pebbles in sand) · fanorona (wooden pegs) · yote (seeds)
//
// How it knows what happened: it compares the board before and after the move
// (pieces that appeared, vanished, were captured, seeds sown ...). Nothing is sent anywhere.
// The sounds are synthesised from noise and sine waves (window.fx.synth): no sound files.
// The header 🔊 button mutes everything, and there are separate switches for piece sounds and haptics.
// Exposes: window.gameSound
// ============================================================
(() => {
  "use strict";

  const SFX_KEY = "ylz-game-sfx", HAP_KEY = "ylz-game-haptics";
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const synth = () => window.fx?.synth || null;
  const rand = (a, b) => (synth()?.rand ? synth().rand(a, b) : a + Math.random() * (b - a));
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1);
  const supportsHaptics = () => typeof navigator.vibrate === "function" || IOS;

  const prefs = { sfx: true, haptics: true };
  try { prefs.sfx = localStorage.getItem(SFX_KEY) !== "off"; prefs.haptics = localStorage.getItem(HAP_KEY) !== "off"; } catch { /* private mode */ }

  // =========================================================
  // 1. What happened in this move?
  // =========================================================
  const cellsOf = (st) => (st && Array.isArray(st.nodes) ? st.nodes : st && Array.isArray(st.grid) ? st.grid : null);

  function describe(game, prev, next, mover, winner, text) {
    const base = { game, text: String(text || ""), winner: winner ?? null };
    if (!prev || !next) return { ...base, kind: "generic" };
    try {
      if (game === "chess") {
        const [from, to] = next.last || [];
        const pc = (prev.board?.[from] || next.board?.[to] || "wP")[1];
        const count = (x) => x.caps.w.length + x.caps.b.length;
        return {
          ...base, kind: "chess", piece: pc,
          capture: count(next) > count(prev),
          promo: prev.board[from]?.[1] === "P" && next.board[to]?.[1] !== "P",
          castle: pc === "K" && Math.abs(to - from) === 2,
          check: !!next.check, mate: (winner === 1 || winner === 2) && !!next.check, draw: winner === 0,
        };
      }
      if (game === "checkers") {
        const [from, to] = next.last || [];
        const caps = (x) => x.caps[0] + x.caps[1];
        return { ...base, kind: "checkers", capture: caps(next) > caps(prev), crowned: prev.board[from] < 3 && next.board[to] >= 3, chain: next.chain >= 0 };
      }
      if (game === "oware" || game === "ayoayo" || game === "bao") {
        const pp = prev.pits, np = next.pits;
        const score = (s) => (game === "bao" ? s.captured[0] + s.captured[1] : s.scores[0] + s.scores[1]);
        const captured = Math.max(0, score(next) - score(prev));
        let sown = null;
        if (game === "oware") { const start = mover === 1 ? 0 : 6; for (let i = start; i < start + 6; i++) if (pp[i] > 0 && np[i] === 0) { sown = pp[i]; break; } }
        if (sown == null) { sown = 0; for (let i = 0; i < pp.length; i++) sown += Math.max(0, np[i] - pp[i]); }
        return { ...base, kind: "sow", sown: Math.max(1, sown), captured };
      }
      const a = cellsOf(prev), b = cellsOf(next);
      if (a && b && a.length === b.length) {
        const enemy = mover === 1 ? 2 : 1, appeared = [], gone = [], lost = [];
        for (let i = 0; i < a.length; i++) {
          if (a[i] === 0 && b[i] !== 0) appeared.push(i);
          else if (a[i] !== 0 && b[i] === 0) (a[i] === mover ? gone : lost).push(i);
        }
        const hand = (s, seat) => (s.hand ? s.hand[seat - 1] : 0);
        const captured = lost.length + Math.max(0, hand(prev, enemy) - hand(next, enemy));
        let action = "none";
        if (appeared.length && gone.length) action = "slide";
        else if (appeared.length) action = "place";
        else if (captured) action = "remove";
        return { ...base, kind: "piece", action, captured, mill: /mill|in-a-row/i.test(base.text), jump: /jump/i.test(base.text) };
      }
    } catch { /* fall through */ }
    return { ...base, kind: "generic" };
  }

  // =========================================================
  // 2. Voices (materials)
  // =========================================================
  //  f = body pitch (Hz)   dec = ring time (s)   click = brightness of the contact "tick"
  const VOICE = {
    chess:      { mat: "wood",  f: 300, dec: 0.09,  click: 1900, ck: 1.0 },
    checkers:   { mat: "disc",  f: 540, dec: 0.045, click: 2700, ck: 1.2 },
    oware:      { mat: "seed",  f: 1250, gap: 0.062, pit: 240 },
    ayoayo:     { mat: "seed",  f: 980,  gap: 0.07,  pit: 200 },
    bao:        { mat: "stone", f: 720,  gap: 0.085, pit: 150 },
    morabaraba: { mat: "clay",  f: 460, dec: 0.085, click: 1500, ck: 0.8 },     // hollow clay cows: a mid "tonk"
    shisima:    { mat: "cap",   f: 900, dec: 0.035, click: 3300, ck: 1.1 },
    tsoro:      { mat: "stone", f: 175, dec: 0.075, click: 800,  ck: 0.7 },     // heavy stones: deep and dull
    achi:       { mat: "wood",  f: 330, dec: 0.07,  click: 1800, ck: 1.0 },
    seega:      { mat: "shell", f: 1500, dec: 0.04, click: 3600, ck: 1.1 },
    dara:       { mat: "sand",  f: 180, dec: 0.07,  click: 900,  ck: 0.6 },
    fanorona:   { mat: "wood",  f: 390, dec: 0.06,  click: 2000, ck: 1.0 },
    yote:       { mat: "seed",  f: 760, dec: 0.04,  click: 3000, ck: 0.9, gap: 0.07, pit: 200 },     // small seeds and pebbles: a dry "tik"
  };
  const CHESS = { P: { f: 430, dec: 0.06, pw: 0.8 }, N: { f: 350, dec: 0.07, pw: 0.95 }, B: { f: 310, dec: 0.08, pw: 0.95 }, R: { f: 240, dec: 0.11, pw: 1.15 }, Q: { f: 205, dec: 0.13, pw: 1.2 }, K: { f: 165, dec: 0.15, pw: 1.25 } };

  // a piece touching the board
  function tap(S, v, o = {}) {
    const t = o.t || 0, p = (o.pitch || 1) * rand(0.97, 1.03), pw = o.power || 1, long = o.long || 1;
    S.noise({ t, dur: 0.012, f: v.click * p, q: 1.1, gain: 0.05 * pw * (v.ck || 1) });
    S.tone({ t, dur: v.dec * long, f: v.f * p * 1.15, f2: v.f * p * 0.8, gain: 0.05 * pw, atk: 0.002 });
    if (v.mat === "wood" || v.mat === "clay" || v.mat === "stone") S.tone({ t, dur: v.dec * 0.6, f: v.f * p * 2.4, type: "triangle", gain: 0.018 * pw, atk: 0.002 });
    else if (v.mat === "shell" || v.mat === "cap") S.tone({ t, dur: 0.075, f: v.f * p * 2.1, gain: 0.02 * pw, atk: 0.001 });     // glassy ping
    else if (v.mat === "disc") S.tone({ t, dur: 0.03, f: v.f * p * 3, type: "triangle", gain: 0.012 * pw, atk: 0.001 });
    else if (v.mat === "sand") S.noise({ t, dur: 0.07, type: "lowpass", f: 1400, q: 0.6, gain: 0.03 * pw });                  // soft puff
  }
  const scrape = (S, t, dur, f1, f2, gain) => S.noise({ t, dur, f: f1, f2, q: 0.7, gain });
  const chime = (S, notes, t0, gap, gain) => notes.forEach((f, i) => S.tone({ t: t0 + i * gap, dur: 0.22, f, gain, atk: 0.004 }));
  const grains = (S, n, t0, span, f0, f1, g) => {
    for (let i = 0; i < n; i++) S.noise({ t: t0 + (span / n) * i + rand(0, 0.006), dur: rand(0.01, 0.026), f: f0 + ((f1 - f0) * i) / n + rand(-150, 150), q: rand(0.9, 1.7), gain: g * rand(0.5, 1) });
  };

  // =========================================================
  // 3. One sound per kind of move
  // =========================================================
  function chessSound(S, ev) {
    const c = CHESS[ev.piece] || CHESS.P, v = { ...VOICE.chess, f: c.f, dec: c.dec };
    scrape(S, 0, 0.035, 1800, 3200, 0.012);                                  // the piece slides, then lands
    const t = 0.04;
    if (ev.piece === "N") { tap(S, v, { t, power: c.pw }); tap(S, v, { t: t + 0.085, power: c.pw * 0.85, pitch: 0.88 }); }   // clip-clop
    else tap(S, v, { t, power: c.pw, long: ev.capture ? 1.2 : 1 });
    if (ev.piece === "Q") S.tone({ t, dur: 0.28, f: c.f * 4.2, gain: 0.012, atk: 0.004 });          // a little ring
    if (ev.piece === "K") S.tone({ t, dur: 0.22, f: c.f * 0.55, gain: 0.03, atk: 0.004 });          // deep body
    if (ev.castle) tap(S, { ...VOICE.chess, f: CHESS.R.f, dec: CHESS.R.dec }, { t: t + 0.13, power: 1.05 });   // the rook follows
    if (ev.capture) {
      tap(S, v, { t, power: 0.5, pitch: 1.35 });                              // sharper clack
      S.noise({ t: t + 0.02, dur: 0.03, f: 3000, q: 1.2, gain: 0.035 });
      scrape(S, t + 0.1, 0.06, 2600, 1400, 0.012);                            // the captured piece is swept aside
      tap(S, { ...VOICE.chess, f: 520, dec: 0.04 }, { t: t + 0.16, power: 0.45, pitch: 1.2 });
    }
    if (ev.promo) chime(S, [660, 880, 1320], t + 0.14, 0.07, 0.02);
    if (ev.mate) { S.tone({ t: t + 0.05, dur: 0.6, f: 110, f2: 70, gain: 0.06, atk: 0.004 }); S.tone({ t: t + 0.05, dur: 0.45, f: 220, f2: 150, gain: 0.025, atk: 0.004 }); }
    else if (ev.check) [0.17, 0.27].forEach((d) => S.tone({ t: t + d, dur: 0.05, f: 1250, f2: 1000, type: "triangle", gain: 0.03, atk: 0.002 }));
    else if (ev.draw) chime(S, [392, 392], t + 0.14, 0.12, 0.014);
  }

  function checkersSound(S, ev) {
    const v = VOICE.checkers;
    scrape(S, 0, 0.03, 2200, 3600, 0.01);
    tap(S, v, { t: 0.035 });
    if (ev.capture) { tap(S, v, { t: 0.105, power: 0.75, pitch: 0.85 }); S.noise({ t: 0.1, dur: 0.05, f: 3800, q: 1, gain: 0.03 }); }   // hop, and the jumped disc is knocked off
    if (ev.crowned) { tap(S, v, { t: 0.2, power: 0.7, pitch: 1.1 }); S.tone({ t: 0.205, dur: 0.09, f: 2600, gain: 0.02, atk: 0.001 }); chime(S, [784, 1175], 0.26, 0.06, 0.018); }   // a second disc is stacked on top
  }

  function seedDrop(S, v, t, pitch, last) {
    S.noise({ t, dur: 0.014, f: (v.mat === "stone" ? 2100 : 3300) * pitch * rand(0.95, 1.05), q: 1.3, gain: 0.03 });
    S.tone({ t, dur: v.mat === "stone" ? 0.045 : 0.03, f: v.f * pitch * rand(0.96, 1.05), gain: 0.022, atk: 0.002 });
    if (v.mat === "stone") S.tone({ t, dur: 0.06, f: v.pit * 1.1, gain: 0.025, atk: 0.002 });     // heavier stones thud in every pit
    if (last) S.tone({ t, dur: 0.13, f: v.pit, f2: v.pit * 0.72, gain: 0.05, atk: 0.002 });         // the last seed: a hollow thock
  }
  function sowGap(v, steps) { return Math.min(v.gap || 0.065, 1.15 / steps); }
  function seedsSound(S, ev) {
    const v = VOICE[ev.game] || VOICE.oware, steps = clamp(ev.sown, 1, 16), gap = sowGap(v, steps);
    grains(S, 7, 0, 0.09, v.f * 0.5, v.f * 1.4, 0.018);                       // scooping up the handful
    for (let i = 0; i < steps; i++) seedDrop(S, v, 0.13 + i * gap, 1 + (0.3 * i) / steps, i === steps - 1);
    if (ev.captured > 0) {
      const tEnd = 0.13 + (steps - 1) * gap;
      grains(S, 10, tEnd + 0.1, 0.16, v.f * 1.6, v.f * 0.5, 0.02);           // the captured seeds are swept up ...
      S.tone({ t: tEnd + 0.28, dur: 0.12, f: 150, f2: 95, gain: 0.04, atk: 0.003 });
      for (let i = 0; i < Math.min(ev.captured, 7); i++) seedDrop(S, v, tEnd + 0.3 + i * 0.045, 0.8, false);   // ... and poured into the store
    }
  }

  function piecesSound(S, ev) {
    const v = VOICE[ev.game] || VOICE.achi;
    let t = 0;
    if (ev.action === "slide" || ev.jump) { const d = ev.game === "fanorona" ? 0.09 : 0.05; scrape(S, 0, d, 1500, 3000, 0.012); t = d; }
    if (ev.action === "remove") scrape(S, 0, 0.06, 2600, 1400, 0.012);
    else tap(S, v, { t, power: ev.action === "place" ? 1 : 0.9 });
    if (ev.action === "none") return;
    if (ev.captured) {
      scrape(S, t + 0.05, 0.07, 2600, 1300, 0.012);
      for (let i = 0; i < Math.min(ev.captured, 5); i++) tap(S, v, { t: t + 0.09 + i * 0.06, power: 0.55, pitch: 1.35 + i * 0.05 });
      if (v.mat === "shell") grains(S, 8, t + 0.08, 0.14, 2500, 5200, 0.014);            // cowries clatter
    }
    if (ev.mill) chime(S, [523, 659, 784], t + 0.14, 0.075, 0.02);                         // a mill / three in a row
  }

  function genericSound(S, ev) { tap(S, VOICE[ev.game] || VOICE.achi, { power: 0.9 }); }

  const SOUNDS = { chess: chessSound, checkers: checkersSound, sow: seedsSound, piece: piecesSound, generic: genericSound };

  // =========================================================
  // 4. Haptics: a light tap, like a piece set down on a board
  // =========================================================
  let iosEl = null;
  function iosTick() {          // iOS has no Vibration API; toggling a hidden Safari "switch" gives a light haptic tick
    try {
      if (!iosEl) {
        const l = document.createElement("label"); l.setAttribute("aria-hidden", "true"); l.style.cssText = "position:fixed;left:-99px;top:-99px;opacity:0;pointer-events:none";
        const i = document.createElement("input"); i.type = "checkbox"; i.setAttribute("switch", ""); i.tabIndex = -1; l.append(i); document.body.append(l); iosEl = l;
      }
      iosEl.click();
    } catch { /* ignore */ }
  }
  function haptic(pattern) {
    if (!prefs.haptics || !pattern) return false;
    if (typeof navigator.vibrate === "function") { try { return navigator.vibrate(pattern); } catch { return false; } }
    if (IOS) { const arr = [].concat(pattern); let t = 0, n = 0; arr.forEach((ms, i) => { if (i % 2 === 0 && n < 4) { setTimeout(iosTick, t); n++; } t += ms; }); return true; }
    return false;
  }
  // pulse = a tap (ms); gap = quiet time. Patterns alternate [tap, gap, tap ...]
  function hapticFor(ev, own = true) {
    if (!own) return [6];                                                   // an opponent's piece: a lighter touch
    switch (ev.kind) {
      case "chess": return ev.mate ? [14, 50, 14, 50, 22] : ev.check ? [12, 60, 12] : ev.capture ? [14, 40, 9] : ev.piece === "P" ? [9] : [11];
      case "checkers": return ev.crowned ? [10, 50, 10, 50, 14] : ev.capture ? [14, 40, 9] : [10];
      case "sow": {
        const steps = clamp(ev.sown, 1, 9), gap = Math.max(20, Math.round(sowGap(VOICE[ev.game] || VOICE.oware, ev.sown) * 1000) - 6), out = [];
        for (let i = 0; i < steps; i++) { out.push(i === steps - 1 ? 11 : 6); if (i < steps - 1) out.push(gap); }
        if (ev.captured) out.push(70, 14);
        return out;
      }
      case "piece": return ev.mill ? [10, 50, 10, 50, 14] : ev.captured ? [14, 40, 9] : ev.action === "slide" ? [8] : [10];
      default: return [8];
    }
  }

  // =========================================================
  // 5. Public API
  // =========================================================
  const LEVEL = 0.75;      // keeps move sounds in line with the site's other small sounds
  function play(ev, opts = {}) {
    if (opts.haptics !== false) haptic(hapticFor(ev, opts.own !== false));
    if (!prefs.sfx) return false;
    const S0 = synth();
    if (!S0 || !S0.ready()) return false;
    const S = { ready: S0.ready, rand: S0.rand, noise: (o) => S0.noise({ ...o, gain: (o.gain ?? 0.05) * LEVEL }), tone: (o) => S0.tone({ ...o, gain: (o.gain ?? 0.05) * LEVEL }) };
    try { (SOUNDS[ev.kind] || genericSound)(S, ev); return true; } catch { return false; }
  }

  // the player's own move: called the instant they tap (before the network round trip)
  function onLocal(room, nextState, winner, text) {
    const ev = describe(room.game_key, room.board_state, nextState, room.turn, winner, text);
    play(ev, { own: true });
    return ev;
  }
  // somebody else's move arrived (opponent or a table you are watching)
  function onRemote(prevRoom, room, mySeat) {
    if (!prevRoom || room.move_count <= prevRoom.move_count) return null;
    const ev = room.move_count - prevRoom.move_count > 1
      ? { kind: "generic", game: room.game_key }
      : describe(room.game_key, prevRoom.board_state, room.board_state, prevRoom.turn, room.winner ?? null, room.last_move);
    play(ev, { own: false, haptics: mySeat > 0 });                          // spectators hear it but are not buzzed
    return ev;
  }

  function setSfx(on) { prefs.sfx = !!on; try { localStorage.setItem(SFX_KEY, on ? "on" : "off"); } catch { /* ignore */ } }
  function setHaptics(on) { prefs.haptics = !!on; try { localStorage.setItem(HAP_KEY, on ? "on" : "off"); } catch { /* ignore */ } }
  // a short demo so a switch gives instant feedback (and unlocks audio / haptics on iOS)
  function preview() { play({ kind: "piece", game: "achi", action: "place", captured: 0 }, { own: true }); }

  window.gameSound = {
    describe, play, onLocal, onRemote, preview, setSfx, setHaptics, supportsHaptics,
    prefs: () => ({ ...prefs }),
    __test: { VOICE, hapticFor, SOUNDS, sowGap },
  };
})();
