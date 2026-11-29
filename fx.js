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
  function tone({ t = 0, dur = 0.06, f = 200, f2 = null, type = "sine", gain = 0.03 }) {
    const c = audio(); if (!c) return;
    const now = c.currentTime + t;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f, now);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, now + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + 0.008);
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
  function whistle() { tone({ dur: 0.45, f: 500, f2: 1500, type: "triangle", gain: 0.012 }); }
  function boom() {
    noise({ dur: 0.5, type: "lowpass", f: 1800, f2: 200, gain: 0.09 });
    tone({ dur: 0.3, f: 110, f2: 45, gain: 0.06 });
    for (let i = 0; i < 5; i++) noise({ t: rand(0.1, 0.5), dur: 0.02, f: rand(3000, 6000), q: 2, gain: 0.025 });
  }
  function chime() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ t: i * 0.11, dur: 0.35, f, type: "sine", gain: 0.03 }));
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

  window.fx = { celebrate, fireworks, pageFlip, click, setSound, soundOn: () => soundOn };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountToggle); else mountToggle();
})();
