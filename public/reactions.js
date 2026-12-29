(() => {
  const R = 11025; // low sample rate, 8-bit steps: the retro sound, with no audio files
  const ART = { // o skin, y gold, b blue, k dark, w white
    clap:    [],
    trumpet: ["............","..........y.",".........yy.","..y.y.y.yyy.","..y.y.yyyyy.","yyyyyyyyyyy.",".yyyyyyyyyy.","..y...y.yyy.","..yyyyy..yy.","..........y."],
    sigh:    [".....kkk....","....kooook..","....okook...","....oooo....",".....oo.....","oo..bbbb..oo",".obbbbbbbbo.","....bbbb....","....k..k....","...kk..kk..."],
    walk:    ["....kk......","...kooo.....","...oooo.....","....bb......","..obbbbo....","..o.bb..o...","....kkk.....","...kk.kk....","..kk...k....",".kk....kk..."]
  };
  const COL = { s: "#be703e", o: "#ffbe7d", y: "#ffd21f", b: "#2f7cf6", k: "#3b2416", w: "#fff" };
  const ALT = {
    clap: [],
    walk: ["....kk......","...kooo.....","...oooo.....","....bb......","...obbo.....","....bbo.....","....kk......","....kk......","....kk......","....kkk....."]
  };
  // Clapping hands: pixelated from Noto Emoji (Apache 2.0), see emoji-LICENSE.txt
  const IMG = { clap: ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIgAAACICAYAAAA8uqNSAAAE2klEQVR42u2dv2sUQRTHV0mihHjIYX4cHAq5FMHGQBDr9KksRP8AqzRWtmJrZWPlH6AgWtlfWg1C0hshEozxJMoZglFBG5v5js5jmNnN3d7n0w3e7u1tHm8+vnk7WxQAAAAA1XOKWzBYXDjf/h3z+c9fd0v9G57mTwIECBAgUA5j3IKTdQbr+N7+U2c8PXuTDAJMMUCAAA4C0c4Q6xzv9j6SQYApBggQwEEgu5NYzLfmyCDAFAMECOAgA0jsWkgqVv+FOoY6SCyWs5TdP0IGAQIECBAYFQdJdYre9oE7h3eaznj7Qd8ZNxZ+hR3gejN4fbH9Hd71JjqKdXxq/wgZBAgQIECgJEp/Lia3UxRb7rD/dizoFPrvbzbOOuOVW4fB79fjO3cbRU4HSXWOWMegDgJMMUCAwIBQeR3Ecwqd85/LJR133PGiO2wU21FOUmzEOYxVJ8ldF7GwnCP3s7pkECBAgACBkqi8DtJbP+N+YGbSGXbv7Tvj5avfXSdYveQev/vTHR++DzqGElsX8ZxA1mpMBzN+//TlL0n3GwcBphggQAAH+Y+DvJA6yGIn6BTdx+7nV27LnN8eDzuJIo7SfTIV/Hiqk5i/V1AHu/Fswj2f0e+S20nIIECAAAECJZF9LcZae/DWPmRtRZ1C6yCek9yfdY+fEAf5IY4ydVEcI+wk5tqOoD2vqXgOsxX+Pu1XIYMAUwwQIDAqDuLNofL/du336L/cced4WWvR8XKxE6wbeE7y6SjsJM2WOE/PGXtrNQuHaTdE6zRax7GczXAgMggQIECAAA7yF+kpbawWYYdYCs/RXj/Ixn5WJzHPL3WS2LUaMggQIECAABRFUUI/SGz/h9ZBvLqDOoSBOogSXScRB9LrtfDqFrIWpOc3r1+cJ/bZYTIIMMUAAQJ1cRCr/8PcE0ycJNohUp1k7Vz4BIaT6NpKf/NDkoOYPbk4CDDFAAECOMg/HcTb/+M47BiWU1TuJHo+6zmbVIweWhwEmGKAAIGacuJ7tVs9qeoE6hCxTuM926vo2kwxXu4NsOoser8q7lElgwABAgQIDIuD6H4VvfWjKKewelJzO4npBGQQAAIECBAYSAcx9yY/2HMPmHHXZrQuYe7/IVjHV17XyIzuj5L9WWEyCBAgQIDAkDqIhbdvqNRFivZk8HizrmHUSXwHATIIECBAgMAwOEj298BadZHUtRavh5S1FTIIECBAgMAwOoii74630Pe8+u9Tcd97q8/q6rOz3UffDOcAMggQIECAQB0dJDfmWo28V3ZlTc9gvB+m7lwhgwBTDBAgMBoOonUNC6tuoufrv3bf12Lu8VVztAdVe1TJIMAUAwQIjIqD5HYORffY8vZZXQ3vKzp0tON+jzqZPgtNBgGmGCBAYEgw99D09kFN7AdRXm0+dMbXlu6EHcd4/8zAO4nuiyprTV7PreyLqmtXSuq+qGQQIECAAIGKSK6DxK7NKPOtubjvs3pam63gHF/53uv6/UX4HXXeWovR75HbOcggQIAAAQIVEV0HsbD2LItdqzH3QDPw6iaWo+TGeAedOoeuRcXebzIIMMUAAQJ1cZBUUvcXiZ1jkx1FMXpg9T25FoPmGGQQIECAAIG6OsigkX3PtURO2jHIIECAAAECAAAAAAAAAAAAAAAAUDv+AHIr6ntslgOYAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIgAAACICAYAAAA8uqNSAAAEsklEQVR42u3dMU8TYRzH8aNABYlEEopQMCEqDMSFOEBMDMTFxcE3wKSLTjryChjddNHJN8Dg4kIkDEKMkclBkMSIRSmxpEQgBaqDLv/fJc+T40p7bb+f7WjvuLb/Ps8vz/PcNQgAAAAAAAAAAAAAAAAAAAAAAACA+tPSbC+49+LQnzj77+xuNtV7luI7AgoEFAiaNIPEzQw++cKW8/FMz0BTZxJaEFAgoEBABvmfGZbbzePlnZKt+G85+/jlrNleenVktqem887n6/EyDwebKpPQgoACAQWCRskgccc18gtp+4dheQlvNiIdb/FtxplJfDSTaAap97kfWhBQIKBAcEbaan0CP1/bLjo11mG2c/MFu726b7azwz32gFdH7PaXtUjnkzuwx8t2FiqasfIb5+wftss200wexcpslc4stCCgQECBoFEziM51BGNXbAa43mu2F1/uyuOtdv++kvwHdybRcQ8dF8lOu88///y7zRAyLqIZK6Qj2jCJrl/xrVehBQEFAgoECXXm4/zecQHpw0PrMWRcpPzp0GyH1nc86XKfUFHWk5R+m+0fnw/M9tpKmzOz+PheT7De6sxYvvUql+7aj5BxENDFgAJBnaj6OEjoOpT3dpxiSfvg2XZnHz4yYTPD4lObKabmLsgZ2MySKtrMkr2Zlgxijxd3riYonsgfWqN9o3XcKBikBQFdDCgQkEFO49qJ8+HcQtH2+fd6nNtrK3s2k8zuRcokaur+Rec4hW+uJuRQhim6j2hBQBcDCgTNqOZzMb41qZohRiaOnRlE6f6hjKGZRNaIhshcTtQ1r6E1s5LBQpnJM/fjuy6HFgR0MaBAkFBVHwfRzKHrL7JDto/X9R0619I/eujMMJoxtI8P9fm6nkQzhxofNpt6v5K438jYcz+0IKBAQIGADPKvIiVjBJJBfHMvt2bs/h8f2effeNHlHGeYmj1vM8jcfrTMoeT5qXTU/e356TiProntn8nSgoAuBhQIyCCnUN48cmYMHZfwjXOMP7PH//BgSx7vdmag0LjHvs0AwfEZv0WyPkSvRV5b2Y10OJ37ijs3QwsCCgQUCBolg/juB+JbA+q7TmbgsR1XCV27K/tHHveoNP3/faVI71++YL/jlb5fCC0IKBBQIGiUDBK+h5d7nEPp3Imu98je7pZxBbm3+6/jZH8i3a2JOh1aEFAgoEBQrxnE9/speo+t/OqJM2N415TKeo+Q4zY+dVoQUCCgQNAEGSRqJgnefbU73JG5Gs91MsF2uqk+QO7VDroYUCAgg1SoT404V1PzNaUJw/1BQBcDCgRkkNP1mb65mlAm6U3Xd+bQ+6Suu9fI6u/F0IKALgYUCOpUS9JP0Pubd8ue61pqfd2LT8T7pOo4kS/T0YKALgYUCBIq8YMGvnGSzKQdRwjd+10jTLXXi7TJ3NCwjQi5+UKsj6TSmYMWBBQIKBBUSUu9v4DIv0ej92nVa2GLJ9FOwHctrRxP7wOr+kc7zbbORZFBQBcDCgRkkPrMJCq/ascd9D6uqXSXc/9yyV6Xo79/o/T3XnxzK9XOHLQgoEBAgYAMkoyMUm3Vzhi0IKBAQIEAAAAAAAAAAAAAAAAAqIC/UUaBIrQRPkYAAAAASUVORK5CYII="] };
  const sprite = (name, f) => {
    if (IMG[name]) return IMG[name][f ? 1 : 0];
    const c = document.createElement("canvas");
    const g = c.getContext("2d"), px = [];
    const rows = f ? ALT[name] || (name === "sigh" ? ART[name].map((r) => [...r].reverse().join("")) : [...ART[name].slice(1), "............"]) : ART[name];
    const n = Math.max(rows[0].length, rows.length) + 2; c.width = c.height = n;
    rows.forEach((row, y) => (name === "walk" ? [...row].reverse() : [...row]).forEach((ch, x) => ch !== "." && px.push([x + (n - row.length >> 1), y + (n - rows.length >> 1), COL[ch]])));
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
  let out, claps, prev = -1; // prev: the last clap played, so the same one never plays twice in a row
  function audio() {
    if (ac) { ac.resume(); return ac; }
    ac = new (window.AudioContext || window.webkitAudioContext)();
    out = ac.createDynamicsCompressor(); out.connect(ac.destination);
    out.threshold.value = -8; out.ratio.value = 4; out.attack.value = 0.002; out.release.value = 0.12; // gentle, so more claps sound like more people
    claps = Promise.allSettled([1, 2, 3, 4].map((n) => fetch(`./sounds/clap-${n}.wav`).then((r) => r.arrayBuffer()).then((d) => ac.decodeAudioData(d))))
      .then((all) => all.filter((r) => r.status === "fulfilled").map((r) => r.value)); // lets many reactions stack without distorting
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
    trumpet: [0.9, (t) => {
      const k = Math.min(3, t / 0.14 | 0), f = [392, 523, 659, 784][k], w = TAU * f * t + 1.5 * Math.sin(TAU * 6 * t);
      return 0.45 * (Math.sin(w) + 0.6 * Math.sin(2 * w) + 0.35 * Math.sin(3 * w)) * Math.min(1, (t - k * 0.14) * 40, (0.9 - t) * 4);
    }],
    sigh: [1.2, (t) => {
      air += (noise() - air) * 0.25;
      return (air * 0.9 + 0.35 * Math.sin(TAU * (330 * t - 65 * t * t))) * Math.pow(Math.max(0, Math.sin(Math.PI * t / 1.2)), 1.5);
    }],
    walk: [3.2, (t) => {
      const step = (v) => v < 0 ? 0 : Math.sin(TAU * 95 * v) * Math.exp(-v * 45) + noise() * 0.4 * Math.exp(-v * 130);
      const v = t - 2.9; // the door slams behind them
      if (v >= 0) return Math.sin(TAU * 65 * v) * Math.exp(-v * 14) + noise() * 0.6 * Math.exp(-v * 30);
      return t < 2.4 ? step(t % 0.36) + 0.5 * step(t % 0.36 - 0.08) : 0;
    }]
  };
  function place(name, who, buffer, speed) {
    const r = (k) => (who * k) % 1, x = (r(97) - 0.5) * 60, z = -(5 + r(57) * 40);
    const s = ac.createBufferSource(), p = ac.createPanner(), wet = ac.createGain(), t = ac.currentTime + Math.hypot(x, z) / 343;
    s.buffer = buffer; s.playbackRate.value = speed;
    p.panningModel = "HRTF"; p.refDistance = 10; p.rolloffFactor = 0.2;
    p.positionX.value = x; p.positionZ.value = z; wet.gain.value = name === "clap" ? 0.3 : 0.7;
    if (name === "walk") { p.positionX.setValueAtTime(25, t); p.positionX.linearRampToValueAtTime(-25, t + buffer.duration); }
    s.connect(p); p.connect(out); p.connect(wet); wet.connect(hall); s.start(t);
    s.onended = () => { p.disconnect(); wet.disconnect(); };
  }
  function play(name, who) {
    const a = audio(), r = (k) => (who * k) % 1;
    if (name === "clap") return claps.then((list) => list.length && place(name, who, list[prev = (prev + 1 + (Math.random() * (list.length - 1) | 0)) % list.length], 0.96 + Math.random() * 0.08));
    const [len, fn] = tone[name], b = a.createBuffer(1, len * R, R);
    b.getChannelData(0).forEach((_, i, d) => d[i] = Math.round(Math.max(-1, Math.min(1, fn(i / R))) * 64) / 128);
    place(name, who, b, name === "walk" ? 1 : 0.9 + r(31) * 0.2);
  }

  const WORD = { clap: "clap", trumpet: "cheer on", sigh: "shrug", walk: "storm out" };
  const make = (tag, css, parent) => { const e = document.createElement(tag); e.style.cssText = css; parent.appendChild(e); return e; };

  function float(name) {
    if (document.querySelectorAll(`[data-ylz="${name}"]`).length >= 24) return; // sound still stacks
    const box = document.getElementById("ag-board-stage")?.getBoundingClientRect(), walk = name === "walk";
    const low = box ? Math.min(innerHeight - 140, Math.max(8, innerHeight - box.bottom)) : innerHeight * 0.1;
    const exit = box ? Math.max(8, box.left - 68) : 8;
    const x = walk ? innerWidth - 140 : !box ? 4 : Math.random() < 0.5 ? Math.max(4, box.left - 68) : Math.min(innerWidth - 68, box.right + 4);
    let door;
    if (walk) {
      door = make("div", `position:fixed;z-index:9998;left:${exit}px;bottom:${low}px;width:52px;height:74px;background:#14101c;border:5px solid #7a4a22;border-bottom:0;pointer-events:none`, document.body);
      const leaf = make("div", "height:100%;box-sizing:border-box;background:#c8813d;border:3px solid #5b3413;box-shadow:inset -9px 0 0 -4px #ffd21f;transform-origin:left", door);
      make("span", "position:absolute;left:8px;top:-22px;font:bold 11px monospace;background:#16803c;color:#fff;padding:1px 4px", door).textContent = "EXIT";
      leaf.animate([0, 0.55, 0.66, 0.8, 0.86, 1].map((offset, k) => ({ offset, transform: `scaleX(${k === 2 || k === 3 ? 0.15 : 1})` })), 3600);
    }
    const who = make("div", `position:fixed;z-index:9999;width:64px;height:64px;pointer-events:none;left:${x}px;bottom:${low}px`, document.body);
    const i = make("img", "width:64px;height:64px;image-rendering:pixelated;filter:drop-shadow(1px 0 rgba(255,0,90,.8)) drop-shadow(-1px 0 rgba(0,220,255,.8))", who);
    who.dataset.ylz = name; if (name === "clap") who.style.marginBottom = `${Math.random() * 60}px`;
    i.src = sprite(name); i.alt = "";
    make("span", `position:absolute;top:22px;${!walk && x > innerWidth / 2 ? "right" : "left"}:100%;white-space:nowrap;font:bold 12px monospace;color:#14101c;background:#fff8e7;border:2px solid #14101c;border-radius:4px;padding:1px 4px`, who).textContent = WORD[name];
    let f = 0;
    const flip = setInterval(() => i.src = sprite(name, ++f % 2), 220);
    let frames;
    if (walk) {
      const to = `translate(${exit - x}px, 0) scale(.3)`;
      frames = [...Array(11)].map((_, k) => ({ offset: k * 0.066, transform: `translate(${(exit - x) * k / 10}px, ${k % 2 ? -8 : 0}px)`, opacity: 1 }));
      frames.push({ offset: 0.8, transform: to, opacity: 0 }, { offset: 1, transform: to, opacity: 0 });
    } else {
      frames = [...Array(9)].map((_, k) => ({ transform: `translate(${k % 2 ? 14 : -4}px, ${-k * 9}vh) rotate(${k % 2 ? 9 : -9}deg)`, opacity: k > 6 ? (8 - k) / 2 : 1 }));
    }
    who.animate(frames, { duration: walk ? 3600 : 3200, easing: "linear" }).onfinish = () => { clearInterval(flip); who.remove(); door?.remove(); };
  }

  function show(name, who = Math.random()) {
    if (!ART[name] || off[name]) return;
    if (pref("fx", true)) float(name);
    if (pref("snd", spectator ? true : false)) {
      play(name, +who || Math.random());
      if (name === "clap") navigator.vibrate?.([25, 40, 15, 60, 8, 90, 4]);
    }
  }

  let taps = [];
  function bundle() {
    if (taps.push(Date.now()) > 1) return;
    const room = ch;
    setTimeout(() => {
      room?.send({ type: "broadcast", event: "r", payload: { n: "clap", s: seat, at: taps.map((t) => t - taps[0]) } });
      taps = [];
    }, 200);
  }

  function pad(room, sb, isSpectator) {
    spectator = isSpectator;
    document.addEventListener("pointerdown", audio, { once: true }); // browsers block sound until a tap
    if (sb && chId !== room.id) {
      if (ch) sb.removeChannel(ch);
      chId = room.id;
      ch = sb.channel("ylz-react-" + room.id);
      ch.on("broadcast", { event: "r" }, ({ payload }) => (Array.isArray(payload?.at) ? payload.at.slice(0, 12) : [0]).forEach((d) => setTimeout(() => show(payload?.n, payload?.s), Math.min(+d || 0, 400)))).subscribe();
    }
    const wrap = document.createElement("div");
    wrap.style.cssText = "display:grid;grid-template-columns:repeat(3,56px);gap:4px;justify-content:center;margin:12px 0";
    [["clap", 1, 2], ["trumpet", 2, 1], ["sigh", 2, 3], ["walk", 3, 2]].forEach(([n, row, col]) => {
      const b = document.createElement("button");
      b.type = "button"; b.setAttribute("aria-label", n);
      b.style.cssText = `grid-area:${row}/${col};width:56px;height:56px;border-radius:50%;border:3px solid #14101c;background:#fff8e7;padding:4px`;
      b.innerHTML = `<img src="${sprite(n)}" alt="" style="width:30px;image-rendering:pixelated;filter:drop-shadow(1px 0 #ff005a) drop-shadow(-1px 0 #00dcff)"><small style="display:block;font:bold 9px/1 monospace;color:#14101c">${WORD[n]}</small>`;
      const tap = () => {
        if (n !== "clap") { if (Date.now() - last < 700) return; last = Date.now(); }
        audio(); show(n, seat);
        if (n === "clap") bundle(); else ch?.send({ type: "broadcast", event: "r", payload: { n, s: seat } });
      };
      b.style.touchAction = "manipulation"; b.style.userSelect = "none";
      if (n === "clap") { b.onpointerdown = tap; b.onclick = (e) => e.detail === 0 && tap(); } else b.onclick = tap;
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
