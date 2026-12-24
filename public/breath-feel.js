// ============================================================
// Youth Ladder Zambia: breath-feel.js
// A tactile feel for "Breathe with me" (Support page).
//   Sound : a soft WASHBOARD (a quick scrape over tin teeth) mixed with a bright wooden XYLOPHONE.
//   Touch : the phone's vibration motor taps on EXACTLY the same beats as that sound.
// How the match is made: each breathing phase is built ONCE as a list of beats
//   { t: seconds, note: Hz | null, ... }
// and BOTH the sound and the vibration pattern are generated from that same list.
// A scrape tick = a short tap. A xylophone note = a slightly longer tap. Louder = a longer tap
// (a phone motor can only be on or off, so tap length stands in for loudness).
//   Breathe in  (4 s): the scrape speeds up while the xylophone climbs a happy pentatonic scale.
//   Hold        (2 s): one note rings; a few soft, slow taps, like a heartbeat.
//   Breathe out (6 s): the scrape slows down and the notes walk back down, fading to a last low note.
// Sound uses window.fx.synth (no sound files). Vibration uses navigator.vibrate (Android, Chrome);
// iPhones have no vibration API, so they get a light tick on the main beats instead.
// Sound and touch each have their own switch, and a timing nudge if one feels early or late.
// Exposes: window.breathFeel
// ============================================================
(() => {
  "use strict";

  const KEYS = { sfx: "ylz-breath-sfx", buzz: "ylz-breath-buzz", sync: "ylz-breath-sync" };
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1);
  const canVibrate = () => typeof navigator.vibrate === "function";
  const canBuzz = () => canVibrate() || IOS;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, p) => a + (b - a) * p;

  const prefs = { sfx: true, buzz: true, sync: 0 };
  try {
    prefs.sfx = localStorage.getItem(KEYS.sfx) !== "off";
    prefs.buzz = localStorage.getItem(KEYS.buzz) !== "off";
    prefs.sync = clamp(Number(localStorage.getItem(KEYS.sync)) || 0, -100, 100);
  } catch { /* private mode */ }
  const save = (k, v) => { try { localStorage.setItem(KEYS[k], String(v)); } catch { /* ignore */ } };

  // C major pentatonic, C5 up to E6: it can never sound wrong, whichever notes land together
  const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

  // =========================================================
  // 1. The beats (shared by sound and vibration)
  // =========================================================
  // beat: { t, e (energy 0..1), accent (bool), stroke (0|1 = washboard down/up), note (Hz|null), ring (seconds the note rings) }
  function buildPhase(kind, secs) {
    const S = Math.max(1, Number(secs) || 4), beats = [];
    if (kind === "in") {
      let t = 0, i = 0, n = 0;
      while (t < S - 0.12) {
        const p = t / S, isNote = i % 5 === 0;
        beats.push({ t, e: lerp(0.45, 1, p), accent: i % 4 === 0, stroke: i % 2, note: isNote ? SCALE[Math.min(SCALE.length - 1, n++)] : null, ring: 0.5 });
        t += lerp(0.13, 0.08, p); i++;                                  // the scrape speeds up
      }
    } else if (kind === "hold") {
      beats.push({ t: 0, e: 0.55, accent: true, stroke: 0, note: SCALE[SCALE.length - 1], ring: 1.1 });
      for (const t of [0.75, 1.35, 1.9]) if (t < S - 0.08) beats.push({ t, e: 0.3, accent: false, stroke: 1, note: null, ring: 0 });
    } else {                                                              // "out"
      let t = 0, i = 0, n = SCALE.length - 1;
      while (t < S - 0.7) {
        const p = t / S, isNote = i % 5 === 0;
        beats.push({ t, e: lerp(1, 0.3, p), accent: i % 4 === 0, stroke: i % 2, note: isNote ? SCALE[Math.max(0, n--)] : null, ring: 0.45 });
        t += lerp(0.09, 0.24, p); i++;                                  // the scrape slows down
      }
      beats.push({ t: Math.max(t + 0.1, S - 0.5), e: 0.4, accent: true, stroke: 0, note: SCALE[0], ring: 1.3 });
    }
    return beats;
  }
  function buildFinish() {
    return [SCALE[0], SCALE[2], SCALE[3], SCALE[5]].map((f, i, a) => ({ t: i * 0.3, e: 0.6 + i * 0.1, accent: true, stroke: i % 2, note: f, ring: i === a.length - 1 ? 1.4 : 0.6 }));
  }

  // =========================================================
  // 2. Vibration pattern from the beats
  // =========================================================
  const pulseMs = (b) => {
    const base = b.note ? (b.ring > 1 ? 22 : 16) : b.accent ? 10 : 7;
    return Math.round(base * (0.75 + 0.45 * b.e));
  };
  // alternating [tap, quiet, tap, quiet ...]; every tap starts on its beat (to the millisecond)
  function toPattern(beats) {
    const out = []; let cursor = 0;
    beats.forEach((b, i) => {
      const at = Math.round(b.t * 1000), p = pulseMs(b);
      if (i === 0) cursor = at;
      else { out.push(Math.max(1, at - cursor)); cursor = Math.max(at, cursor + 1); }   // quiet time up to this beat
      out.push(p); cursor += p;
    });
    return out;
  }
  // the vibration API accepts at most 99 entries in one pattern: thin the quietest scrape taps if needed
  function fitPattern(beats) {
    let use = beats;
    while (toPattern(use).length > 96) {
      const keep = use.filter((b, i) => b.note || b.accent || i % 2 === 0);
      if (keep.length === use.length) break;
      use = keep;
    }
    return { beats: use, pattern: toPattern(use) };
  }

  // =========================================================
  // 3. Sound from the beats
  // =========================================================
  const LEVEL = 0.8;   // gentle: this is a calming exercise
  function playSound(S, beats, delay) {
    const nz = (o) => S.noise({ ...o, t: o.t + delay, gain: o.gain * LEVEL });
    const tn = (o) => S.tone({ ...o, t: o.t + delay, gain: o.gain * LEVEL });
    for (const b of beats) {
      const t = b.t, e = b.e, up = b.stroke === 1;
      // washboard: a thimble dragged over tin teeth (a short bright scrape and a tiny metallic ping)
      nz({ t, dur: b.accent ? 0.03 : 0.022, f: up ? 4300 : 3500, q: 1.6, gain: 0.03 * e });
      tn({ t, dur: 0.02, f: up ? 3100 : 2650, type: "sine", gain: 0.007 * e, atk: 0.002 });
      if (b.accent) nz({ t, dur: 0.014, type: "lowpass", f: 900, gain: 0.014 * e });          // thimble knock on the board
      // xylophone: a tuned wooden bar, a fundamental plus a short bright overtone
      if (b.note) {
        const g = 0.055 * (0.6 + 0.5 * e);
        tn({ t, dur: b.ring, f: b.note, type: "sine", gain: g, atk: 0.002 });
        tn({ t, dur: Math.min(0.2, b.ring), f: b.note * 3, type: "sine", gain: g * 0.32, atk: 0.001 });
        tn({ t, dur: 0.07, f: b.note * 6, type: "sine", gain: g * 0.12, atk: 0.001 });
        nz({ t, dur: 0.012, f: 5200, q: 1.2, gain: 0.014 * e });                               // mallet click
      }
    }
  }

  // =========================================================
  // 4. Play: one start moment for sound and touch
  // =========================================================
  let iosEl = null, timers = [];
  function iosTick() {
    try {
      if (!iosEl) {
        const l = document.createElement("label"); l.setAttribute("aria-hidden", "true"); l.style.cssText = "position:fixed;left:-99px;top:-99px;opacity:0;pointer-events:none";
        const i = document.createElement("input"); i.type = "checkbox"; i.setAttribute("switch", ""); i.tabIndex = -1; l.append(i); document.body.append(l); iosEl = l;
      }
      iosEl.click();
    } catch { /* ignore */ }
  }
  function stop() {
    timers.forEach(clearTimeout); timers = [];
    try { navigator.vibrate?.(0); } catch { /* ignore */ }
  }
  function play(rawBeats) {
    stop();
    const { beats, pattern } = fitPattern(rawBeats);
    const sync = prefs.sync;                                    // + = buzz later, − = sound later
    const soundDelay = sync < 0 ? -sync / 1000 : 0, buzzDelay = sync > 0 ? sync : 0;
    const S0 = window.fx?.synth;
    if (prefs.sfx && S0?.ready?.()) {
      try { playSound({ noise: S0.noise, tone: S0.tone }, beats, soundDelay); } catch { /* sound is optional */ }
    }
    if (prefs.buzz) {
      if (canVibrate()) {
        const go = () => { try { navigator.vibrate(pattern); } catch { /* ignore */ } };
        buzzDelay ? timers.push(setTimeout(go, buzzDelay)) : go();
      } else if (IOS) {
        let last = -1;
        for (const b of beats) {
          if (!(b.note || b.accent) || b.t - last < 0.09) continue;
          last = b.t; timers.push(setTimeout(iosTick, b.t * 1000 + buzzDelay + soundDelay * 1000));
        }
      }
    }
    return { beats, pattern };
  }

  const api = {
    phase: (kind, secs) => play(buildPhase(kind, secs)),
    finish: () => play(buildFinish()),
    demo: () => play(buildPhase("in", 2.2)),
    stop,
    prefs,
    canBuzz,
    controls,
    __test: { buildPhase, buildFinish, toPattern, fitPattern, pulseMs },
  };

  // =========================================================
  // 5. Little control panel inside the breathing card
  // =========================================================
  function controls() {
    const d = document.createElement("details"); d.className = "sp-feel";
    const sum = document.createElement("summary"); sum.textContent = "🎵 Sound & touch"; d.append(sum);
    const row = (labelText, hint, input) => {
      const l = document.createElement("label"); l.className = "sp-feel-row";
      const s = document.createElement("span"); const b = document.createElement("strong"); b.textContent = labelText; s.append(b);
      if (hint) { const sm = document.createElement("small"); sm.textContent = hint; s.append(sm); }
      l.append(input, s); return l;
    };
    const cb = (key, checked) => { const c = document.createElement("input"); c.type = "checkbox"; c.checked = checked; c.addEventListener("change", () => { prefs[key] = c.checked; save(key, c.checked ? "on" : "off"); if (!c.checked) stop(); }); return c; };
    d.append(row("Washboard & xylophone sound", "A soft scrape and wooden notes that rise as you breathe in and fall as you breathe out.", cb("sfx", prefs.sfx)));
    const buzz = cb("buzz", prefs.buzz);
    if (!canBuzz()) { buzz.disabled = true; buzz.checked = false; }
    d.append(row("Vibration on every beat", canBuzz() ? (IOS ? "iPhones give a light tick on the main beats." : "Your phone taps exactly with the sound.") : "This device cannot vibrate from a web page.", buzz));
    if (canBuzz()) {
      const wrap = document.createElement("div"); wrap.className = "sp-feel-sync";
      const lab = document.createElement("label"); lab.textContent = "If the buzz feels early or late, nudge it:";
      const r = document.createElement("input"); r.type = "range"; r.min = "-100"; r.max = "100"; r.step = "10"; r.value = String(prefs.sync); r.id = "sp-feel-sync"; lab.htmlFor = "sp-feel-sync";
      const ends = document.createElement("div"); ends.className = "sp-feel-ends"; const a = document.createElement("span"); a.textContent = "buzz sooner"; const z = document.createElement("span"); z.textContent = "buzz later"; ends.append(a, z);
      r.addEventListener("input", () => { prefs.sync = Number(r.value); save("sync", prefs.sync); });
      wrap.append(lab, r, ends); d.append(wrap);
    }
    const t = document.createElement("button"); t.type = "button"; t.className = "sp-btn"; t.textContent = "Try it"; t.addEventListener("click", () => api.demo());
    d.append(t);
    if (window.fx && window.fx.soundOn && !window.fx.soundOn()) { const p = document.createElement("p"); p.className = "sp-quiet sp-p"; p.textContent = "Sound is muted with the 🔊 button at the top of the page. Vibration still works."; d.append(p); }
    return d;
  }

  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  window.breathFeel = api;
})();
