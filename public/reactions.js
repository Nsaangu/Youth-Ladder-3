(() => {
  const R = 11025; // low sample rate, 8-bit steps: the retro sound, with no audio files
  const ART = { // o skin, y gold, b blue, k dark, w white
    clap:    ["..w......w..","...w....w...","..oo....oo..",".ooo....ooo.",".oooo..oooo.","..ooo..ooo..","..ooooooooo.","...ooooooo..","....bb.bb...","...bbb.bbb.."],
    trumpet: ["............","..........y.",".........yy.","..y.y.y.yyy.","..y.y.yyyyy.","yyyyyyyyyyy.",".yyyyyyyyyy.","..y...y.yyy.","..yyyyy..yy.","..........y."],
    sigh:    [".....kkk....","....kooook..","....okook...","....oooo....",".....oo.....","oo..bbbb..oo",".obbbbbbbbo.","....bbbb....","....k..k....","...kk..kk..."],
    walk:    ["....kk......","...kooo.....","...oooo.....","....bb......","..obbbbo....","..o.bb..o...","....kkk.....","...kk.kk....","..kk...k....",".kk....kk..."]
  };
  const COL = { o: "#ffbe7d", y: "#ffd21f", b: "#2f7cf6", k: "#3b2416", w: "#fff" };
  const ALT = {
    clap: ["............","....w..w....",".....ww.....",".....oo.....","....oooo....","...oooooo...","...oooooo...","....oooo....","....bbbb....","...bbbbbb..."],
    walk: ["....kk......","...kooo.....","...oooo.....","....bb......","...obbo.....","....bbo.....","....kk......","....kk......","....kk......","....kkk....."]
  };
  const sprite = (name, f) => {
    const c = document.createElement("canvas"); c.width = c.height = 14;
    const g = c.getContext("2d"), px = [];
    const rows = f ? ALT[name] || (name === "sigh" ? ART[name].map((r) => [...r].reverse().join("")) : [...ART[name].slice(1), "............"]) : ART[name];
    rows.forEach((row, y) => [...row].forEach((ch, x) => ch !== "." && px.push([x + 1, y + 2, COL[ch]])));
    g.fillStyle = "#14101c"; px.forEach(([x, y]) => g.fillRect(x - 1, y - 1, 3, 3));
    px.forEach(([x, y, col]) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); });
    return c.toDataURL();
  };

  const pref = (k, d) => { try { const v = localStorage.getItem("ylz-r-" + k); return v === null ? d : v === "1"; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem("ylz-r-" + k, v ? "1" : "0"); } catch {} };

  let off = {}, timer, ac, hall, ch, chId, last = 0, spectator = true;
  // Each visitor gets an anonymous "seat", so their reactions always come from the same spot in their own voice.
  const seat = (() => {
    try { const v = +sessionStorage.getItem("ylz-seat") || Math.random(); sessionStorage.setItem("ylz-seat", v); return v; }
    catch { return Math.random(); }
  })();
  let out;
  function audio() {
    if (ac) { ac.resume(); return ac; }
    ac = new (window.AudioContext || window.webkitAudioContext)();
    out = ac.createDynamicsCompressor(); out.connect(ac.destination); // lets many reactions stack without distorting
    // Simulated 100 m x 100 m hall: distinct wall echoes, then a soft tail that loses its brightness.
    const sr = ac.sampleRate, buf = ac.createBuffer(2, sr * 3, sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = sr * 0.08 | 0; i < d.length; i++) {
        const t = i / sr;
        lp += (Math.random() * 2 - 1 - lp) * Math.max(0.08, 0.6 - t * 0.25);
        d[i] = lp * Math.exp(-6.9 * t / 2.8) * 0.5;
      }
      [0.023, 0.11, 0.17, 0.29, 0.34, 0.58].forEach((t, k) => d[(t + c * 0.004 * (k % 3)) * sr | 0] += (k % 2 === c ? 0.7 : 0.35) / (1 + 4 * t));
    }
    hall = ac.createConvolver(); hall.buffer = buf; hall.connect(out);
    return ac;
  }
  const noise = () => Math.random() * 2 - 1, TAU = 2 * Math.PI;
  let air = 0;
  const tone = {
    clap: [0.14, (t) => noise() * (Math.exp(-t * 60) + 0.5 * Math.exp(-Math.abs(t - 0.012) * 300))],
    trumpet: [0.9, (t) => {
      const k = Math.min(3, t / 0.14 | 0), f = [392, 523, 659, 784][k], w = TAU * f * t + 1.5 * Math.sin(TAU * 6 * t);
      return 0.45 * (Math.sin(w) + 0.6 * Math.sin(2 * w) + 0.35 * Math.sin(3 * w)) * Math.min(1, (t - k * 0.14) * 40, (0.9 - t) * 4);
    }],
    sigh: [1.2, (t) => {
      air += (noise() - air) * 0.25;
      return (air * 0.9 + 0.35 * Math.sin(TAU * (330 * t - 65 * t * t))) * Math.pow(Math.max(0, Math.sin(Math.PI * t / 1.2)), 1.5);
    }],
    walk: [1.8, (t) => {
      const u = t % 0.36, step = (v) => v < 0 ? 0 : Math.sin(TAU * 95 * v) * Math.exp(-v * 45) + noise() * 0.4 * Math.exp(-v * 130);
      return step(u) + 0.5 * step(u - 0.08);
    }]
  };
  function play(name, who) {
    const a = audio(), [len, fn] = tone[name], b = a.createBuffer(1, len * R, R);
    b.getChannelData(0).forEach((_, i, d) => d[i] = Math.round(Math.max(-1, Math.min(1, fn(i / R))) * 64) / 128);
    const r = (k) => (who * k) % 1;
    const x = (r(97) - 0.5) * 60, z = -(5 + r(57) * 40);
    const s = a.createBufferSource(), p = a.createPanner(), wet = a.createGain(), t = a.currentTime + Math.hypot(x, z) / 343;
    s.buffer = b; s.playbackRate.value = 0.9 + r(31) * 0.2;
    p.panningModel = "HRTF"; p.refDistance = 10; p.rolloffFactor = 0.2;
    p.positionX.value = x; p.positionZ.value = z; wet.gain.value = 0.7;
    if (name === "walk") { p.positionX.setValueAtTime(25, t); p.positionX.linearRampToValueAtTime(-25, t + len); }
    s.connect(p); p.connect(out); p.connect(wet); wet.connect(hall); s.start(t);
  }

  function float(name) {
    const i = document.createElement("img"), box = document.getElementById("ag-board-stage")?.getBoundingClientRect(), side = !box ? 4 : Math.random() < 0.5 ? Math.max(4, box.left - 68) : Math.min(innerWidth - 68, box.right + 4);
    i.src = sprite(name); i.alt = name;
    i.style.cssText = `position:fixed;z-index:9999;width:64px;height:64px;pointer-events:none;image-rendering:pixelated;left:${side}px;bottom:10vh;filter:drop-shadow(1px 0 rgba(255,0,90,.8)) drop-shadow(-1px 0 rgba(0,220,255,.8))`;
    document.body.appendChild(i);
    let f = 0;
    const flip = setInterval(() => i.src = sprite(name, ++f % 2), 220);
    const frames = name === "walk"
      ? [...Array(11)].map((_, k) => ({ transform: `translate(${(innerWidth - 68 - side) - k * (innerWidth - 68) / 10}px, ${k % 2 ? -10 : 0}px) rotate(${k % 2 ? 6 : -6}deg)` }))
      : [...Array(9)].map((_, k) => ({ transform: `translate(${k % 2 ? 18 : -6}px, ${-k * 9}vh) rotate(${k % 2 ? 14 : -14}deg) scale(${k % 2 ? 1.2 : 0.9})`, opacity: k > 6 ? (8 - k) / 2 : 1 }));
    i.animate(frames, { duration: 3200, easing: "linear" }).onfinish = () => { clearInterval(flip); i.remove(); };
  }

  function show(name, who = Math.random()) {
    if (!ART[name] || off[name]) return;
    if (pref("fx", true)) float(name);
    if (pref("snd", spectator ? true : false)) {
      play(name, +who || Math.random());
      if (name === "clap") navigator.vibrate?.([25, 40, 15, 60, 8, 90, 4]);
    }
  }

  function pad(room, sb, isSpectator) {
    spectator = isSpectator;
    document.addEventListener("pointerdown", audio, { once: true }); // browsers block sound until a tap
    if (sb && chId !== room.id) {
      if (ch) sb.removeChannel(ch);
      chId = room.id;
      ch = sb.channel("ylz-react-" + room.id);
      ch.on("broadcast", { event: "r" }, ({ payload }) => show(payload?.n, payload?.s)).subscribe();
    }
    const wrap = document.createElement("div");
    wrap.style.cssText = "display:grid;grid-template-columns:repeat(3,56px);gap:4px;justify-content:center;margin:12px 0";
    [["clap", 1, 2], ["trumpet", 2, 1], ["sigh", 2, 3], ["walk", 3, 2]].forEach(([n, row, col]) => {
      const b = document.createElement("button");
      b.type = "button"; b.setAttribute("aria-label", n);
      b.style.cssText = `grid-area:${row}/${col};width:56px;height:56px;border-radius:50%;border:3px solid #14101c;background:#fff8e7;padding:4px`;
      b.innerHTML = `<img src="${sprite(n)}" alt="" style="width:100%;image-rendering:pixelated;filter:drop-shadow(1px 0 #ff005a) drop-shadow(-1px 0 #00dcff)">`;
      b.onclick = () => {
        if (Date.now() - last < 700) return;
        last = Date.now(); audio(); show(n, seat);
        ch?.send({ type: "broadcast", event: "r", payload: { n, s: seat } });
      };
      wrap.appendChild(b);
    });
    [["snd", "Sound", !isSpectator ? false : true, 1], ["fx", "Effects", true, 3]].forEach(([k, label, d, col]) => {
      const t = document.createElement("button");
      const paint = () => t.textContent = `${label} ${pref(k, d) ? "on" : "off"}`;
      t.type = "button"; t.style.cssText = `grid-area:3/${col};font-size:11px`; paint();
      t.onclick = () => { save(k, !pref(k, d)); audio(); paint(); };
      wrap.appendChild(t);
    });
    const info = document.createElement("div");
    info.style.cssText = "text-align:center;font-size:11px";
    const clock = document.createElement("strong");
    info.append(clock, wrap);
    clearInterval(timer);
    if (!sb) return info;
    sb.from("react_flags").select("key,enabled").then(({ data }) => (data || []).forEach(({ key, enabled }) => {
      off[key] = !enabled;
      const b = wrap.querySelector(`[aria-label="${key}"]`);
      if (b) b.style.visibility = enabled ? "" : "hidden";
    }));
    if (room.status === "active") {
      let ping = 0;
      const beat = async () => {
        const t0 = performance.now(), slow = /2g/.test(navigator.connection?.effectiveType || "") ? 2000 : 0;
        const { data } = await sb.rpc("turn_clock", { p_room: room.id, p_ping: Math.round(ping + slow) });
        ping = performance.now() - t0;
        if (data != null) clock.textContent = `Time left to move: ${data}s`;
      };
      beat(); timer = setInterval(() => clock.isConnected ? beat() : clearInterval(timer), 3000);
    }
    return info;
  }

  function panel(sb) {
    const box = document.createElement("div");
    sb.from("react_flags").select("key,enabled").order("key").then(({ data, error }) => {
      if (error) { box.textContent = "Run forum-reactions.sql to enable the game switches."; return; }
      data.forEach(({ key, enabled }) => {
        const t = document.createElement("button"); t.type = "button"; t.className = "sp-onbtn"; t.style.margin = "4px";
        const paint = () => { t.textContent = `Game ${key} (beta): ${enabled ? "on" : "off"}`; t.setAttribute("aria-pressed", enabled); };
        t.onclick = async () => {
          const r = await sb.from("react_flags").update({ enabled: !enabled }).eq("key", key).select();
          if (!r.error && r.data.length) { enabled = !enabled; off[key] = !enabled; paint(); }
        };
        paint(); box.appendChild(t);
      });
    });
    return box;
  }

  function queue(rooms, sb) {
    const waiting = rooms.filter((r) => r.status === "waiting").sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    if (!waiting.length) return null;
    const d = document.createElement("div");
    d.innerHTML = "<strong>Waiting for an opponent: </strong>";
    sb?.from("react_flags").select("enabled").eq("key", "queue").maybeSingle().then(({ data }) => { if (data?.enabled === false) d.remove(); });
    waiting.forEach((r) => {
      const c = document.createElement("span"); c.style.marginRight = "8px";
      c.innerHTML = window.social?.chip && r.player1_emoji ? window.social.chip(r.player1_emoji, "sm") : "🙂";
      d.appendChild(c);
    });
    return d;
  }
  window.ylzReact = { pad, queue, panel };
})();
