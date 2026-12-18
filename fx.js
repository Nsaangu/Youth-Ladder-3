// ============================================================
// Youth Ladder Zambia: fx.js
// Subtle click sounds, page-flip, fireworks and celebration banners.
// All sounds are synthesized in the browser, so there are no audio files to load.
// Exposes: window.fx = { celebrate, fireworks, pageFlip, click, setSound, soundOn }
// ============================================================
(() => {
  "use strict";

  const SOUND_KEY = "ylz-sound";
  const reduced = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const rand = (a, b) => a + Math.random() * (b - a);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- audio ----------
  let ctx = null, master = null, noiseBuf = null;
  let soundOn = localStorage.getItem(SOUND_KEY) !== "off";

  function audio() {
    if (!soundOn) return null;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.7;
        master.connect(ctx.destination);
        const len = ctx.sampleRate * 1.5;
        noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === "suspended") ctx.resume();
      return ctx;
    } catch { return null; }
  }

  // A short burst of filtered noise (paper, clicks, whooshes, bangs)
  function noise({ t = 0, dur = 0.05, type = "bandpass", f = 2400, f2 = null, q = 1, gain = 0.05 }) {
    const c = audio(); if (!c) return;
    const now = c.currentTime + t;
    const src = c.createBufferSource(); src.buffer = noiseBuf;
    const filt = c.createBiquadFilter(); filt.type = type; filt.Q.value = q;
    filt.frequency.setValueAtTime(f, now);
    if (f2) filt.frequency.exponentialRampToValueAtTime(f2, now + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + Math.min(0.01, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filt); filt.connect(g); g.connect(master);
    src.start(now, rand(0, 0.5)); src.stop(now + dur + 0.05);
  }
  function tone({ t = 0, dur = 0.06, f = 200, f2 = null, type = "sine", gain = 0.03, atk = 0.008 }) {
    const c = audio(); if (!c) return;
    const now = c.currentTime + t;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f, now);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, now + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + Math.min(atk, dur / 2));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(master);
    o.start(now); o.stop(now + dur + 0.05);
  }

  // Soft pencil-tap click: a tiny paper "tick" plus a low wooden "thock"
  function click() {
    const v = rand(0.9, 1.1);
    noise({ dur: 0.025, f: 2600 * v, q: 0.9, gain: 0.04 });
    tone({ dur: 0.04, f: 210 * v, f2: 120 * v, gain: 0.022 });
  }
  function flipSound() {
    noise({ dur: 0.5, f: 600, f2: 3400, q: 0.6, gain: 0.06 });
    noise({ t: 0.22, dur: 0.38, f: 3000, f2: 800, q: 0.6, gain: 0.045 });
    noise({ t: 0.62, dur: 0.05, f: 1500, q: 1.2, gain: 0.05 });
  }
  // Playing card sliding across a table; duration and pitch scale with swipe speed (px/ms)
  function cardSlide(speed = 0.8) {
    const s = Math.max(0.15, Math.min(3, Number(speed) || 0.8));
    const dur = Math.max(0.055, Math.min(0.24, 0.24 - s * 0.07));
    const f1 = 750 + s * 420;
    const f2 = Math.min(4800, f1 * (1.35 + s * 0.15));
    const gain = Math.max(0.03, Math.min(0.095, 0.032 + s * 0.025));
    noise({ dur, f: f1, f2, q: 1.1, gain });
    // Soft table settle thud at the end of the slide
    noise({ t: dur * 0.72, dur: 0.035, type: "lowpass", f: 650 + s * 200, gain: gain * 0.6 });
    tone({ t: dur * 0.72, dur: 0.03, f: 140 + s * 25, f2: 90, gain: 0.015 });
  }
  // Spiral notebook page flipping up; duration scales with swipe speed
  function notebookFlip(speed = 0.8) {
    const s = Math.max(0.15, Math.min(3, Number(speed) || 0.8));
    const dur = Math.max(0.11, Math.min(0.32, 0.31 - s * 0.075));
    const f1 = 900 + s * 300;
    noise({ dur, f: f1, f2: Math.min(4200, f1 * 2.1), q: 0.7, gain: 0.055 });
    noise({ t: dur * 0.45, dur: dur * 0.6, f: 2400, f2: 950, q: 0.8, gain: 0.04 });
    tone({ t: dur * 0.82, dur: 0.025, f: 340, f2: 180, gain: 0.012 });
  }
  // Playing cards brushing against each other (journal card viewer).
  //   lift    a card slides up off the pile        shuffle  riffle: the top card goes to the back
  //   swipe   a card is flicked away               settle   a card comes to rest on the pile
  // Friction is faked with many tiny filtered-noise grains, then a soft paper thud when a card lands.
  function cardBrush(kind = "lift", speed = 1) {
    const s = Math.max(0.3, Math.min(2.5, Number(speed) || 1));
    const BOOST = 1.5;                                            // a little louder than the other small sounds, so the brushing is easy to hear
    const nz = (o) => noise({ ...o, gain: (o.gain ?? 0.05) * BOOST });
    const tn = (o) => tone({ ...o, gain: (o.gain ?? 0.05) * BOOST });
    const grains = (n, t0, span, f0, f1, g) => {
      for (let i = 0; i < n; i++) nz({ t: t0 + (span / n) * i + rand(0, 0.008), dur: rand(0.012, 0.032), f: rand(f0, f1), q: rand(0.8, 1.9), gain: g * rand(0.5, 1) });
    };
    if (kind === "lift") {
      nz({ dur: 0.12, f: 1700, f2: 4300, q: 0.9, gain: 0.034 });
      grains(6, 0.008, 0.1, 3000, 6800, 0.017);
    } else if (kind === "settle") {
      nz({ dur: 0.085, f: 3900, f2: 1700, q: 0.8, gain: 0.03 });
      grains(3, 0, 0.06, 2500, 5200, 0.012);
      nz({ t: 0.05, dur: 0.05, type: "lowpass", f: 540, gain: 0.034 });
      tn({ t: 0.05, dur: 0.04, f: 135, f2: 82, gain: 0.013 });
    } else if (kind === "shuffle") {
      for (let i = 0; i < 4; i++) nz({ t: i * 0.058 + rand(0, 0.014), dur: 0.1, f: 1900 + i * 420, f2: 5400, q: 1, gain: 0.03 });
      grains(12, 0, 0.3, 2400, 7200, 0.015);
      nz({ t: 0.25, dur: 0.055, type: "lowpass", f: 600, gain: 0.036 });
      tn({ t: 0.255, dur: 0.04, f: 128, f2: 80, gain: 0.014 });
    } else {            // swipe
      const dur = Math.max(0.12, Math.min(0.26, 0.27 - s * 0.07));
      nz({ dur, f: 900 + s * 480, f2: 5200, q: 0.8, gain: 0.05 });
      grains(9, 0, dur, 3000, 7600, 0.02);
      nz({ t: dur * 0.8, dur: 0.05, type: "lowpass", f: 560, gain: 0.03 });
    }
  }
  function whistle() { tone({ dur: 0.45, f: 500, f2: 1500, type: "triangle", gain: 0.012 }); }
  function boom() {
    noise({ dur: 0.5, type: "lowpass", f: 1800, f2: 200, gain: 0.09 });
    tone({ dur: 0.3, f: 110, f2: 45, gain: 0.06 });
    for (let i = 0; i < 5; i++) noise({ t: rand(0.1, 0.5), dur: 0.02, f: rand(3000, 6000), q: 2, gain: 0.025 });
  }
  function chime() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ t: i * 0.11, dur: 0.35, f, type: "sine", gain: 0.03 }));
  }

  // Rising C major chord piano SFX (C4 - E4 - G4 - C5 - E5 - G5 - C6)
  let pendingPiano = false;
  function pianoNote(freq, delaySec, dur = 1.05, vol = 0.065) {
    const c = audio(); if (!c) return;
    const now = c.currentTime + delaySec;
    const filt = c.createBiquadFilter();
    filt.type = "lowpass";
    filt.frequency.setValueAtTime(Math.min(5800, freq * 6), now);
    filt.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 2.1), now + dur);

    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(vol, now + 0.007);
    env.gain.exponentialRampToValueAtTime(vol * 0.42, now + 0.14);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    filt.connect(env);
    env.connect(master);

    const harmonics = [
      ["triangle", 1, 0.55],
      ["sine", 1, 0.45],
      ["sine", 2, 0.3],
      ["sine", 3, 0.12],
      ["sine", 4, 0.04],
    ];
    for (const [type, mult, amp] of harmonics) {
      const o = c.createOscillator();
      const hg = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq * mult, now);
      hg.gain.value = amp;
      o.connect(hg);
      hg.connect(filt);
      o.start(now);
      o.stop(now + dur + 0.06);
    }
    // Soft felt hammer attack
    noise({ t: delaySec, dur: 0.014, type: "lowpass", f: 1400, gain: 0.015 });
  }
  function risingCPiano() {
    const c = audio();
    if (!c) return;
    const play = () => {
      const notes = [
        [261.63, 0.00, 0.95, 0.055], // C4
        [329.63, 0.11, 0.95, 0.058], // E4
        [392.00, 0.22, 0.95, 0.062], // G4
        [523.25, 0.34, 1.05, 0.066], // C5
        [659.25, 0.47, 1.15, 0.068], // E5
        [783.99, 0.61, 1.25, 0.070], // G5
        [1046.50, 0.76, 1.55, 0.075], // C6
      ];
      for (const [f, t, d, v] of notes) pianoNote(f, t, d, v);
    };
    if (c.state === "suspended" && !pendingPiano) {
      pendingPiano = true;
      const resumeAndPlay = () => {
        pendingPiano = false;
        c.resume?.().then(() => { if (soundOn) play(); }).catch(() => {});
      };
      document.addEventListener("pointerdown", resumeAndPlay, { once: true, capture: true });
      document.addEventListener("keydown", resumeAndPlay, { once: true, capture: true });
      return;
    }
    play();
  }

  // One soft click for every press of a button, link, checkbox or select
  document.addEventListener("pointerdown", (e) => {
    const t = e.target.closest?.("button, [role='button'], a[href], summary, select, input[type='checkbox'], input[type='file'], label[for]");
    if (!t || t.disabled || t.getAttribute("aria-disabled") === "true") return;
    click();
  }, { capture: true, passive: true });
  // Keyboard presses (Enter/Space) arrive as clicks with detail 0
  document.addEventListener("click", (e) => {
    if (e.detail !== 0 || !e.isTrusted) return;
    if (e.target.closest?.("button, [role='button'], a[href], input[type='checkbox']")) click();
  }, { capture: true, passive: true });

  function setSound(on) {
    soundOn = !!on;
    localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off");
    const b = document.getElementById("sound-toggle");
    if (b) {
      b.textContent = soundOn ? "🔊" : "🔇";
      b.setAttribute("aria-label", soundOn ? "Sound on. Tap to mute." : "Sound off. Tap to turn on.");
      b.setAttribute("aria-pressed", String(!soundOn));
    }
  }
  function mountToggle() {
    const host = document.querySelector("nav > div");
    if (!host || document.getElementById("sound-toggle")) return;
    const b = document.createElement("button");
    b.type = "button"; b.id = "sound-toggle"; b.className = "sound-toggle";
    b.addEventListener("click", () => { setSound(!soundOn); if (soundOn) click(); });
    host.insertBefore(b, document.getElementById("auth-buttons") || host.lastElementChild);
    setSound(soundOn);
  }

  // ---------- page flip (used on login) ----------
  function pageFlip() {
    flipSound();
    if (reduced()) return Promise.resolve();
    const o = document.createElement("div");
    o.className = "pf-overlay"; o.setAttribute("aria-hidden", "true");
    o.innerHTML = '<div class="pf-page"><div class="pf-front"><span>Youth Ladder</span><small>turning the page…</small></div><div class="pf-back"></div></div>';
    document.body.append(o);
    return wait(1100).then(() => o.remove());
  }

  // ---------- fireworks ----------
  let canvas = null, g = null, raf = 0, pending = 0;
  const rockets = [], parts = [];
  const HUES = [338, 48, 168, 200, 280, 20];

  function sizeCanvas() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function ensureCanvas() {
    if (canvas) return;
    canvas = document.createElement("canvas");
    canvas.className = "fx-canvas"; canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas);
    g = canvas.getContext("2d");
    addEventListener("resize", sizeCanvas);
    sizeCanvas();
  }
  function launch() {
    pending--;
    whistle();
    rockets.push({ x: rand(innerWidth * 0.15, innerWidth * 0.85), y: innerHeight, vy: -rand(8, 11) * (innerHeight / 800 + 0.4), hue: HUES[Math.floor(rand(0, HUES.length))] });
  }
  function explode(r, power) {
    boom();
    const n = 46 + power * 7;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), s = rand(1.2, 5.2);
      parts.push({
        x: r.x, y: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: 1, decay: rand(0.009, 0.018), hue: r.hue + rand(-18, 18),
        confetti: Math.random() < 0.3, rot: rand(0, 6.28), vr: rand(-0.2, 0.2), size: rand(2, 4.5),
      });
    }
  }
  function frame(power) {
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(0, 0, innerWidth, innerHeight);
    g.globalCompositeOperation = "lighter";
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.y += r.vy; r.vy += 0.12;
      g.fillStyle = `hsl(${r.hue} 100% 70%)`; g.fillRect(r.x - 1.5, r.y, 3, 8);
      if (r.vy > -1.2) { explode(r, power); rockets.splice(i, 1); }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.x += p.vx; p.y += p.vy; p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.05; p.life -= p.decay; p.rot += p.vr;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      g.fillStyle = `hsla(${p.hue} 100% ${p.confetti ? 68 : 62}% / ${p.life})`;
      if (p.confetti) { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.size, -p.size / 2, p.size * 2, p.size); g.restore(); }
      else { g.beginPath(); g.arc(p.x, p.y, p.size / 1.6, 0, 6.283); g.fill(); }
    }
    if (rockets.length || parts.length || pending > 0) raf = requestAnimationFrame(() => frame(power));
    else { raf = 0; g.clearRect(0, 0, innerWidth, innerHeight); canvas.style.display = "none"; }
  }
  function fireworks(power = 3) {
    if (reduced()) return;
    ensureCanvas();
    canvas.style.display = "block";
    const bursts = Math.min(12, 3 + power);
    for (let i = 0; i < bursts; i++) { pending++; setTimeout(launch, i * 380 + rand(0, 160)); }
    if (!raf) raf = requestAnimationFrame(() => frame(power));
  }

  // ---------- Hype Up firework + slow-building vibration -> explosion burst ----------
  function vib(pattern) {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch { /* ignore unsupported haptic engines */ }
  }

  function hypeFirework(originEl) {
    // Slow-building haptic pulses over ~1085ms leading up to the 1120ms explosion
    vib([15, 130, 24, 110, 36, 90, 50, 70, 72, 50, 96, 35, 135, 20, 165]);

    // Rising anticipation whistle + shimmer hiss timed to 1120ms climax
    tone({ t: 0, dur: 1.08, f: 340, f2: 1680, type: "triangle", gain: 0.018 });
    noise({ t: 0.04, dur: 1.04, f: 900, f2: 3600, q: 1.4, gain: 0.032 });

    if (reduced()) {
      setTimeout(() => {
        vib([320, 45, 180, 45, 110]);
        boom();
        chime();
      }, 1120);
      return;
    }

    ensureCanvas();
    canvas.style.display = "block";

    const rect = originEl?.getBoundingClientRect?.();
    const startX = rect
      ? Math.max(70, Math.min(innerWidth - 70, rect.left + rect.width / 2))
      : innerWidth * 0.5;
    const startY = rect ? Math.min(innerHeight - 20, Math.max(innerHeight * 0.55, rect.top)) : innerHeight - 24;
    const apexX = Math.max(90, Math.min(innerWidth - 90, startX + rand(-70, 70)));
    const apexY = Math.max(90, innerHeight * 0.25);

    const FLIGHT_MS = 1120;
    const t0 = performance.now();
    let burstDone = false;
    pending++;

    const tickLead = () => {
      const elapsed = performance.now() - t0;
      const p = Math.min(1, elapsed / FLIGHT_MS);
      const ease = 1 - Math.pow(1 - p, 2.2);
      const x = startX + (apexX - startX) * p;
      const y = startY + (apexY - startY) * ease;

      // Glowing rising trail spark
      parts.push({
        x: x + rand(-2, 2), y: y + 4, vx: rand(-0.4, 0.4), vy: rand(0.6, 1.8),
        life: 0.55, decay: 0.045, hue: 44 + rand(-10, 14), confetti: false, rot: 0, vr: 0, size: 2.6,
      });

      if (p >= 1 && !burstDone) {
        burstDone = true;
        pending--;
        // Matching burst vibration at exact explosion moment + SFX + large firework bloom
        vib([320, 45, 180, 45, 110]);
        explode({ x: apexX, y: apexY, hue: 46 }, 6);
        explode({ x: apexX, y: apexY, hue: 338 }, 4);
        tone({ t: 0.05, dur: 0.45, f: 523.25, type: "sine", gain: 0.03 });
        tone({ t: 0.12, dur: 0.48, f: 783.99, type: "sine", gain: 0.03 });
        tone({ t: 0.20, dur: 0.55, f: 1046.5, type: "sine", gain: 0.035 });

        // Follow-up side bursts
        pending += 2;
        setTimeout(() => {
          pending--;
          explode({ x: rand(innerWidth * 0.2, innerWidth * 0.45), y: rand(innerHeight * 0.2, innerHeight * 0.4), hue: 168 }, 4);
          vib([140, 40, 80]);
        }, 290);
        setTimeout(() => {
          pending--;
          explode({ x: rand(innerWidth * 0.55, innerWidth * 0.8), y: rand(innerHeight * 0.18, innerHeight * 0.38), hue: 280 }, 4);
          vib([110]);
        }, 560);
        return;
      }
      if (!burstDone) requestAnimationFrame(tickLead);
    };

    if (!raf) raf = requestAnimationFrame(() => frame(5));
    requestAnimationFrame(tickLead);
  }

  // ---------- celebration banner (queued so several never overlap) ----------
  let queue = Promise.resolve();
  function celebrate({ title, text = "", power = 3 }) {
    queue = queue.then(async () => {
      const b = document.createElement("div");
      b.className = "celebrate-banner"; b.setAttribute("role", "status");
      const h = document.createElement("strong"); h.textContent = title;
      const p = document.createElement("span"); p.textContent = text;
      b.append(h, p); document.body.append(b);
      chime(); fireworks(power);
      await wait(5200);
      b.classList.add("leaving");
      await wait(400);
      b.remove();
    });
    return queue;
  }

  // ---------- sprouting rose + cloud encouragement ----------
  let roseActive = false;
  async function roseBloom(message = "Just because the week had thorns doesn't mean it wasn't hiding a rose.") {
    if (roseActive) return;
    roseActive = true;
    try {
      // Gentle warm chime if sound is enabled
      [392.0, 493.88, 587.33, 739.99].forEach((f, i) => tone({ t: i * 0.14, dur: 0.42, f, type: "sine", gain: 0.02 }));

      const wrap = document.createElement("div");
      wrap.className = "fx-rose-wrap";
      wrap.setAttribute("role", "status");
      wrap.setAttribute("aria-live", "polite");

      const cloud = document.createElement("div");
      cloud.className = "fx-rose-cloud";
      const txt = document.createElement("p");
      txt.className = "fx-rose-cloud-text";
      txt.textContent = message;
      cloud.append(txt);

      const puffs = document.createElement("div");
      puffs.className = "fx-rose-puffs";
      puffs.setAttribute("aria-hidden", "true");
      puffs.innerHTML = "<span></span><span></span>";

      const rose = document.createElement("div");
      rose.className = "fx-rose-svg";
      rose.setAttribute("aria-hidden", "true");
      rose.innerHTML = `
        <svg viewBox="0 0 120 175" width="116" height="168" fill="none" xmlns="http://www.w3.org/2000/svg">
          <!-- stem with gentle curve and thorns -->
          <path d="M60 175 C60 144, 57 115, 60 72" stroke="#15803d" stroke-width="5.5" stroke-linecap="round"/>
          <path d="M58 145 L49 140 L58 136 Z" fill="#166534"/>
          <path d="M61 124 L70 118 L60 115 Z" fill="#166534"/>
          <path d="M58 102 L50 97 L58 94 Z" fill="#166534"/>
          <!-- leaves -->
          <path d="M58 130 C41 128, 30 116, 33 103 C46 105, 56 116, 58 130 Z" fill="#22c55e" stroke="#14532d" stroke-width="1.8"/>
          <path d="M61 112 C78 109, 89 96, 85 84 C72 86, 63 97, 61 112 Z" fill="#16a34a" stroke="#14532d" stroke-width="1.8"/>
          <!-- calyx sepals -->
          <path d="M60 76 C50 74, 44 65, 48 59 C54 63, 58 68, 60 76 Z" fill="#15803d"/>
          <path d="M60 76 C70 74, 76 65, 72 59 C66 63, 62 68, 60 76 Z" fill="#15803d"/>
          <!-- outer rose petals -->
          <path d="M60 72 C36 72, 28 48, 42 32 C50 24, 62 28, 60 44 Z" fill="#e11d48" stroke="#881337" stroke-width="1.6"/>
          <path d="M60 72 C84 72, 92 48, 78 32 C70 24, 58 28, 60 44 Z" fill="#be123c" stroke="#881337" stroke-width="1.6"/>
          <!-- middle & center bloom -->
          <path d="M60 70 C43 68, 39 43, 52 30 C59 24, 68 27, 71 37 C76 50, 72 68, 60 70 Z" fill="#f43f5e" stroke="#881337" stroke-width="1.6"/>
          <path d="M60 56 C49 54, 48 39, 57 33 C65 29, 72 37, 68 47 C66 53, 63 56, 60 56 Z" fill="#fb7185" stroke="#9f1239" stroke-width="1.5"/>
          <path d="M56 44 C56 38, 63 36, 64 42 C64 47, 58 48, 56 44 Z" fill="#ffe4e6"/>
        </svg>`;

      wrap.append(cloud, puffs, rose);
      document.body.append(wrap);

      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      wrap.classList.add("is-sprouting");

      // Realistic reading duration for 14 words + sprout animation
      await wait(reduced() ? 4500 : 5400);

      wrap.classList.add("is-leaving");
      await wait(reduced() ? 250 : 750);
      wrap.remove();
    } finally {
      roseActive = false;
    }
  }

  // ---------- Hype received effect: rising C chord piano SFX + rising thumbs up ----------
  let hypeRxQueue = Promise.resolve();
  function hypeReceived({ targetEl = null, message = "Someone hyped up your post!" } = {}) {
    hypeRxQueue = hypeRxQueue.then(async () => {
      risingCPiano();

      let ax = innerWidth * 0.5;
      let ay = innerHeight * 0.72;
      const rect = targetEl?.getBoundingClientRect?.();
      if (rect && rect.width > 0 && rect.bottom > 40 && rect.top < innerHeight - 40) {
        ax = Math.max(90, Math.min(innerWidth - 90, rect.left + rect.width * 0.5));
        ay = Math.max(170, Math.min(innerHeight - 90, rect.top + rect.height * 0.6));
      }

      const stage = document.createElement("div");
      stage.className = "fx-hype-stage";
      stage.setAttribute("role", "status");
      stage.setAttribute("aria-live", "polite");

      const origin = document.createElement("div");
      origin.className = "fx-hype-origin";
      origin.style.left = `${ax}px`;
      origin.style.top = `${ay}px`;

      const ring = document.createElement("div");
      ring.className = "fx-hype-ring";
      ring.setAttribute("aria-hidden", "true");
      origin.append(ring);

      const hero = document.createElement("div");
      hero.className = "fx-hype-hero";
      hero.setAttribute("aria-hidden", "true");
      hero.textContent = "👍";
      origin.append(hero);

      // Rising floating thumbs-up & sparkle accents
      const offsets = [-68, -36, -12, 16, 44, 72, -48, 52];
      offsets.forEach((dx, i) => {
        const p = document.createElement("span");
        p.className = "fx-hype-thumb";
        p.setAttribute("aria-hidden", "true");
        p.textContent = i % 3 === 1 ? "✨" : "👍";
        p.style.setProperty("--dx", `${dx}px`);
        p.style.setProperty("--delay", `${(i * 0.09).toFixed(2)}s`);
        p.style.setProperty("--rise", `${150 + (i % 4) * 38}px`);
        origin.append(p);
      });

      const pill = document.createElement("div");
      pill.className = "fx-hype-pill";
      pill.textContent = `🙌 ${message}`;
      origin.append(pill);

      stage.append(origin);
      document.body.append(stage);

      await wait(reduced() ? 2400 : 3600);
      stage.classList.add("is-leaving");
      await wait(450);
      stage.remove();
    });
    return hypeRxQueue;
  }

  // ---------- Encourage flower sprout from button + low rumble vibration ----------
  function encourageBloomAudio() {
    tone({ t: 0.00, dur: 0.88, f: 110, f2: 164.81, type: "sine", gain: 0.022 });
    noise({ t: 0.08, dur: 0.78, type: "lowpass", f: 480, f2: 1150, gain: 0.012 });
    [659.25, 830.61, 987.77, 1318.5].forEach((f, i) =>
      tone({ t: 0.88 + i * 0.09, dur: 0.65, f, type: "sine", gain: 0.024 }));
  }

  function buildFlowerNode() {
    const wrap = document.createElement("div");
    wrap.className = "fx-flower-wrap";
    wrap.setAttribute("aria-hidden", "true");
    wrap.innerHTML = `
      <div class="fx-flower-soil"></div>
      <svg class="fx-flower-svg" viewBox="0 0 96 124" width="84" height="108" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path class="fx-fl-stem" d="M48 122 C48 96, 44 74, 49 44" stroke="#16a34a" stroke-width="4.2" stroke-linecap="round"/>
        <path class="fx-fl-leaf-l" d="M47 92 C33 90, 24 80, 27 70 C38 71, 45 81, 47 92 Z" fill="#4ade80" stroke="#15803d" stroke-width="1.6"/>
        <path class="fx-fl-leaf-r" d="M48 76 C62 73, 71 63, 68 53 C57 54, 50 65, 48 76 Z" fill="#22c55e" stroke="#15803d" stroke-width="1.6"/>
        <g class="fx-fl-head">
          <ellipse cx="49" cy="25" rx="8.5" ry="14" fill="#fb7185" stroke="#be123c" stroke-width="1.4"/>
          <ellipse cx="49" cy="25" rx="8.5" ry="14" transform="rotate(72 49 42)" fill="#fda4af" stroke="#be123c" stroke-width="1.4"/>
          <ellipse cx="49" cy="25" rx="8.5" ry="14" transform="rotate(144 49 42)" fill="#fb7185" stroke="#be123c" stroke-width="1.4"/>
          <ellipse cx="49" cy="25" rx="8.5" ry="14" transform="rotate(216 49 42)" fill="#fda4af" stroke="#be123c" stroke-width="1.4"/>
          <ellipse cx="49" cy="25" rx="8.5" ry="14" transform="rotate(288 49 42)" fill="#fb7185" stroke="#be123c" stroke-width="1.4"/>
          <circle cx="49" cy="42" r="7.5" fill="#fde047" stroke="#ca8a04" stroke-width="1.4"/>
          <circle cx="46.5" cy="40" r="1.4" fill="#fef9c3"/>
        </g>
      </svg>`;
    [[-24, -68, "0.88s"], [22, -74, "0.96s"], [-10, -88, "1.04s"], [14, -92, "1.12s"], [0, -104, "1.18s"]].forEach(([sx, sy, del]) => {
      const sp = document.createElement("span");
      sp.className = "fx-flower-spark";
      sp.textContent = "✨";
      sp.style.setProperty("--sx", `${sx}px`);
      sp.style.setProperty("--sy", `${sy}px`);
      sp.style.setProperty("--del", del);
      wrap.append(sp);
    });
    return wrap;
  }

  async function encourageFlower(originEl) {
    // Low continuous earth-rumble vibration (~920ms) until flower sprouts, then soft bloom pulse
    vib([14, 18, 14, 18, 16, 16, 18, 15, 20, 14, 22, 14, 24, 14, 26, 14, 28, 14, 30, 12, 34, 12, 38]);
    encourageBloomAudio();
    setTimeout(() => vib([55, 25, 30]), 940);

    const rect = originEl?.getBoundingClientRect?.();
    const ax = rect
      ? Math.max(54, Math.min(innerWidth - 54, rect.left + rect.width / 2))
      : innerWidth * 0.5;
    const ay = rect
      ? Math.max(130, Math.min(innerHeight - 28, rect.top + 3))
      : innerHeight * 0.65;

    const stage = document.createElement("div");
    stage.className = "fx-flower-stage";
    stage.setAttribute("aria-hidden", "true");

    const origin = document.createElement("div");
    origin.className = "fx-flower-origin";
    origin.style.left = `${ax}px`;
    origin.style.top = `${ay}px`;
    origin.append(buildFlowerNode());
    stage.append(origin);
    document.body.append(stage);

    await wait(reduced() ? 1800 : 2850);
    stage.classList.add("is-leaving");
    await wait(450);
    stage.remove();
  }

  function encourageReceived({ targetEl = null, message = "Someone sent quiet encouragement!" } = {}) {
    hypeRxQueue = hypeRxQueue.then(async () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone({ t: i * 0.11, dur: 0.72, f, type: "sine", gain: 0.028 }));

      let ax = innerWidth * 0.5;
      let ay = innerHeight * 0.72;
      const rect = targetEl?.getBoundingClientRect?.();
      if (rect && rect.width > 0 && rect.bottom > 40 && rect.top < innerHeight - 40) {
        ax = Math.max(90, Math.min(innerWidth - 90, rect.left + rect.width * 0.5));
        ay = Math.max(170, Math.min(innerHeight - 70, rect.top + rect.height * 0.68));
      }

      const stage = document.createElement("div");
      stage.className = "fx-flower-stage";
      stage.setAttribute("role", "status");
      stage.setAttribute("aria-live", "polite");

      const origin = document.createElement("div");
      origin.className = "fx-flower-origin";
      origin.style.left = `${ax}px`;
      origin.style.top = `${ay}px`;
      origin.append(buildFlowerNode());

      const pill = document.createElement("div");
      pill.className = "fx-hype-pill fx-enc-pill";
      pill.textContent = `🌸 ${message}`;
      origin.append(pill);

      stage.append(origin);
      document.body.append(stage);

      await wait(reduced() ? 2400 : 3500);
      stage.classList.add("is-leaving");
      await wait(450);
      stage.remove();
    });
    return hypeRxQueue;
  }

  window.fx = { celebrate, fireworks, hypeFirework, hypeReceived, encourageFlower, encourageReceived, risingCPiano, pageFlip, click, cardSlide, cardBrush, notebookFlip, roseBloom, setSound, soundOn: () => soundOn,
    // building blocks for other sound modules (games-sound.js): same audio context, same mute button
    synth: { noise, tone, rand, ready: () => !!audio() } };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountToggle); else mountToggle();
})();
