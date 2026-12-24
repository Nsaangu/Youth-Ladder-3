// ============================================================
// Youth Ladder Zambia: dock-pencil.js
// The Pencil journal: a notes-app style handwriting page for the private dock.
//
// Built only from open-source parts that run in the browser (no cloud, no upload):
//   * perfect-freehand (MIT)            vendor/perfect-freehand.js: ink outline & pressure
//   * One Euro Filter (Casiez 2012)     written here: removes hand/sensor jitter, no lag when fast
//   * Ramer-Douglas-Peucker             written here: small saved strokes, corner finding
//   * PCA ellipse / line fitting        written here: "hold to snap" perfect shapes
// See vendor/LICENSES.md.
//
// dock.js owns the encrypted data. This file only draws and edits the stroke list it is
// handed, and tells dock.js when it changed. Exposes: window.dockPencil
// ============================================================
(() => {
  "use strict";

  const PF = window.PerfectFreehand || null;
  const PAGE = { w: 1000, h: 1250 };       // logical page (4:5). Strokes are saved as 0..1 of the page.
  const REF_W = 600;                       // stroke widths are "pixels on a 600px wide page"
  const MAX_STROKES = 600;
  const MAX_PTS = 2500;
  const PREF_KEY = "ylz-pencil-prefs-v1";
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const r4 = (n) => Math.round(n * 10000) / 10000;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  const btn = (cls, text, label, onclick) => {
    const b = el("button", cls, text); b.type = "button";
    if (label) { b.setAttribute("aria-label", label); b.title = label; }
    if (onclick) b.addEventListener("click", onclick);
    return b;
  };

  // =========================================================
  // 1. Pens
  // =========================================================
  const PENS = {
    pen:    { name: "Fountain pen", icon: "🖋️", min: 1, max: 10, def: 2.8, thinning: 0.6, smoothing: 0.62, streamline: 0.3, taperS: 1.2, taperE: 3.2, alpha: 1 },
    ball:   { name: "Ballpoint", icon: "🖊️", min: 1, max: 8, def: 2.2, thinning: 0.12, smoothing: 0.55, streamline: 0.25, taperS: 0, taperE: 0, alpha: 1 },
    pencil: { name: "Pencil", icon: "✏️", min: 1, max: 9, def: 2.8, thinning: 0.4, smoothing: 0.5, streamline: 0.25, taperS: 0.8, taperE: 2, alpha: 0.9, grain: true },
    hl:     { name: "Highlighter", icon: "🖍️", min: 8, max: 34, def: 16, thinning: 0, smoothing: 0.6, streamline: 0.4, taperS: 0, taperE: 0, alpha: 0.38, multiply: true, cap: true },
    erase:  { name: "Eraser", icon: "🧽", min: 6, max: 40, def: 14 },
  };
  const COLORS = [["#2b2b2b", "Ink"], ["#1d4ed8", "Blue"], ["#db2777", "Pink"], ["#0d9488", "Teal"], ["#16a34a", "Green"], ["#ea580c", "Orange"], ["#7c3aed", "Purple"], ["#b91c1c", "Red"]];
  const HL_COLORS = [["#fde047", "Yellow"], ["#86efac", "Green"], ["#f9a8d4", "Pink"], ["#93c5fd", "Blue"], ["#fdba74", "Orange"]];
  const PAPERS = [["lined", "Lined"], ["grid", "Grid"], ["dots", "Dots"], ["blank", "Blank"]];

  const defaultPrefs = () => ({
    tool: "pen", smooth: 55, snap: true, finger: false, paper: "lined",
    tools: { pen: { size: 2.8, color: "#2b2b2b" }, ball: { size: 2.2, color: "#1d4ed8" }, pencil: { size: 2.8, color: "#2b2b2b" }, hl: { size: 16, color: "#fde047" }, erase: { size: 14 } },
  });
  function loadPrefs() {
    const d = defaultPrefs();
    try {
      const raw = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
      if (PENS[raw.tool]) d.tool = raw.tool;
      if (Number.isFinite(raw.smooth)) d.smooth = clamp(raw.smooth, 0, 100);
      if (typeof raw.snap === "boolean") d.snap = raw.snap;
      if (typeof raw.finger === "boolean") d.finger = raw.finger;
      if (PAPERS.some((p) => p[0] === raw.paper)) d.paper = raw.paper;
      for (const k of Object.keys(d.tools)) {
        const t = raw.tools?.[k]; if (!t) continue;
        if (Number.isFinite(t.size)) d.tools[k].size = clamp(t.size, PENS[k].min, PENS[k].max);
        if (typeof t.color === "string" && /^#[0-9a-f]{6}$/i.test(t.color) && k !== "erase") d.tools[k].color = t.color;
      }
    } catch { /* use defaults */ }
    return d;
  }
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(M.prefs)); } catch { /* private mode */ } };

  // =========================================================
  // 2. Math: One Euro filter, RDP, shape recognition
  // =========================================================
  // Casiez, Roussel & Vogel (CHI 2012). Smooths hard when the pen is slow (jitter), lightly when fast (no lag).
  class OneEuro {
    constructor(minCutoff, beta, dCutoff = 1) { this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.t = null; this.x = 0; this.dx = 0; }
    static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
    filter(x, t) {
      if (this.t == null) { this.t = t; this.x = x; this.dx = 0; return x; }
      const dt = Math.max(1 / 480, t - this.t); this.t = t;
      const dx = (x - this.x) / dt;
      this.dx += OneEuro.alpha(this.dCutoff, dt) * (dx - this.dx);
      const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
      this.x += OneEuro.alpha(cutoff, dt) * (x - this.x);
      return this.x;
    }
  }

  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    if (!l2) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0, 1);
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }
  // Ramer-Douglas-Peucker (iterative, keeps extra columns such as pressure)
  function rdp(pts, eps) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [s, e] = stack.pop(); let md = 0, mi = -1;
      for (let i = s + 1; i < e; i++) { const d = segDist(pts[i], pts[s], pts[e]); if (d > md) { md = d; mi = i; } }
      if (md > eps && mi > 0) { keep[mi] = 1; stack.push([s, mi], [mi, e]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  const pathLen = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]); return l; };

  // "Hold to snap": turns a rough line / circle / oval / triangle / rectangle into a clean one.
  function recognize(pts) {
    if (pts.length < 6) return null;
    const len = pathLen(pts); if (len < 40) return null;
    const a = pts[0], z = pts[pts.length - 1], chord = dist(a, z);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); }
    const diag = Math.hypot(maxX - minX, maxY - minY);

    // straight line
    if (chord > 0.82 * len) {
      let md = 0; for (const p of pts) md = Math.max(md, segDist(p, a, z));
      if (md < 0.06 * chord) return { type: "line", pts: sample([a, z], 14) };
      return null;
    }
    // closed shapes
    if (chord > 0.3 * len) return null;
    const ring = pts.concat([pts[0]]);
    const poly = rdp(ring, 0.07 * diag); poly.pop();   // corners (last == first removed)
    const corners = mergeClose(poly, 0.12 * diag);
    if (corners.length === 3) return { type: "triangle", pts: sample(corners.concat([corners[0]]), 12) };
    if (corners.length === 4) {
      const axisAligned = corners.every((c, i) => {
        const n = corners[(i + 1) % 4]; const ang = Math.abs(Math.atan2(n[1] - c[1], n[0] - c[0])) % (Math.PI / 2);
        return Math.min(ang, Math.PI / 2 - ang) < 0.17;
      });
      if (axisAligned) { const r = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY], [minX, minY]]; return { type: "rectangle", pts: sample(r, 12) }; }
      const q = corners.concat([corners[0]]); if (isConvexQuad(corners)) return { type: "quad", pts: sample(q, 12) };
    }
    // ellipse / circle by PCA
    const n = pts.length; let cx = 0, cy = 0; for (const p of pts) { cx += p[0]; cy += p[1]; } cx /= n; cy /= n;
    let sxx = 0, syy = 0, sxy = 0; for (const p of pts) { const dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), c = Math.cos(th), s = Math.sin(th);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of pts) { const dx = p[0] - cx, dy = p[1] - cy, u = dx * c + dy * s, v = -dx * s + dy * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const ua = (u1 - u0) / 2, vb = (v1 - v0) / 2, uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
    if (ua < 8 || vb < 8) return null;
    let err = 0; for (const p of pts) { const dx = p[0] - cx, dy = p[1] - cy, u = (dx * c + dy * s - uc) / ua, v = (-dx * s + dy * c - vc) / vb; err += Math.abs(u * u + v * v - 1); }
    err /= n;
    if (err > 0.26) return null;
    let A = ua, B = vb, rot = th; if (Math.abs(A - B) / Math.max(A, B) < 0.14) { A = B = (A + B) / 2; rot = 0; }
    const ox = cx + uc * c - vc * s, oy = cy + uc * s + vc * c, out = [];
    for (let i = 0; i <= 72; i++) { const t = (i / 72) * Math.PI * 2, x = A * Math.cos(t), y = B * Math.sin(t); out.push([ox + x * Math.cos(rot) - y * Math.sin(rot), oy + x * Math.sin(rot) + y * Math.cos(rot)]); }
    return { type: A === B ? "circle" : "ellipse", pts: out };
  }
  function sample(poly, per) {
    const out = [];
    for (let i = 0; i < poly.length - 1; i++) for (let k = 0; k < per; k++) { const t = k / per; out.push([poly[i][0] + (poly[i + 1][0] - poly[i][0]) * t, poly[i][1] + (poly[i + 1][1] - poly[i][1]) * t]); }
    out.push(poly[poly.length - 1].slice(0, 2)); return out;
  }
  function mergeClose(poly, tol) {
    const out = []; for (const p of poly) { if (!out.length || dist(out[out.length - 1], p) > tol) out.push(p); }
    if (out.length > 1 && dist(out[0], out[out.length - 1]) <= tol) out.pop(); return out;
  }
  function isConvexQuad(q) {
    let sign = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4]; const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (!cr) return false; const sg = cr > 0 ? 1 : -1; if (sign && sg !== sign) return false; sign = sg; }
    return true;
  }

  // =========================================================
  // 3. Drawing a stroke
  // =========================================================
  function pathFromOutline(o) {
    const p = new Path2D(); if (!o || !o.length) return p;
    p.moveTo(o[0][0], o[0][1]);
    for (let i = 1; i < o.length; i++) { const n = o[(i + 1) % o.length]; p.quadraticCurveTo(o[i][0], o[i][1], (o[i][0] + n[0]) / 2, (o[i][1] + n[1]) / 2); }
    p.closePath(); return p;
  }
  const grainCache = new Map();
  function grainPattern(ctx, color) {
    if (grainCache.has(color)) return grainCache.get(color);
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), img = g.createImageData(64, 64);
    let seed = 1234567; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const rgb = [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
    for (let i = 0; i < 64 * 64; i++) { img.data[i * 4] = rgb[0]; img.data[i * 4 + 1] = rgb[1]; img.data[i * 4 + 2] = rgb[2]; img.data[i * 4 + 3] = rnd() < 0.18 ? 90 : 150 + rnd() * 105; }
    g.putImageData(img, 0, 0); const pat = ctx.createPattern(c, "repeat"); grainCache.set(color, pat); return pat;
  }

  function strokeOptions(kind, sizePx, realPressure, last, snapped) {
    const P = PENS[kind] || PENS.ball;
    const taper = (n) => (n ? n * sizePx : false);
    return {
      size: sizePx, thinning: snapped ? 0 : P.thinning, smoothing: snapped ? 0 : P.smoothing, streamline: snapped ? 0 : P.streamline,
      simulatePressure: !realPressure, last,
      start: { taper: snapped ? false : taper(P.taperS), cap: true }, end: { taper: snapped ? false : taper(P.taperE), cap: true },
    };
  }
  const hasRealPressure = (pts) => { for (const p of pts) if (Math.abs((p[2] ?? 0.5) - 0.5) > 0.02) return true; return false; };

  // Curve through the kept points (centripetal-free uniform Catmull-Rom), so saved strokes stay smooth.
  function densify(pts) {
    const n = pts.length; if (n < 3) return pts;
    const out = [pts[0]];
    for (let i = 0; i < n - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
      const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), steps = Math.min(14, Math.floor(d / 2.2));
      for (let k = 1; k <= steps; k++) {
        const t = k / (steps + 1), t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, e) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - e) * t2 + (-a + 3 * b - 3 * c + e) * t3);
        out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), p1[2] + (p2[2] - p1[2]) * t]);
      }
      out.push(p2);
    }
    return out;
  }

  // pts: px points [x, y, pressure]
  function outlineFor(pts, st, s, last, realP) {
    const kind = st.k === "erase" ? "ball" : (st.k || "ball");
    const size = Math.max(0.8, (st.w || 2.5) * s);
    if (!PF) return null;
    return PF.getStroke(st.sh ? pts : densify(pts), strokeOptions(kind, size, realP, last, !!st.sh));
  }

  function drawStroke(ctx, st, W, H, s, live) {
    const src = live ? st.pts : st.pts.map((p) => [p[0] * W, p[1] * H, p[2]]);
    if (!src.length) return;
    const realP = hasRealPressure(src);
    const kind = st.k || "ball", P = PENS[kind] || PENS.ball;
    let path = null, cacheKey = `${Math.round(W)}x${Math.round(H)}`;
    if (!live && st._pc && st._pc.key === cacheKey) path = st._pc.path;
    if (!path) {
      const o = outlineFor(src, st, s, !live, realP);
      if (o) path = pathFromOutline(o);
      if (path && !live) Object.defineProperty(st, "_pc", { value: { key: cacheKey, path }, writable: true, configurable: true, enumerable: false });
    }
    ctx.save();
    if (kind === "erase") ctx.globalCompositeOperation = "destination-out";      // old (v1) eraser strokes
    else if (P.multiply) ctx.globalCompositeOperation = DARK() ? "screen" : "multiply";   // a highlighter lights up black paper instead of darkening it
    ctx.globalAlpha = kind === "erase" ? 1 : P.alpha ?? 1;
    const color = kind === "erase" ? "#000" : (window.ylTheme?.ink(st.c || "#2b2b2b") || st.c || "#2b2b2b");   // saved colours are never changed, only shown lighter on black paper
    if (path) {
      ctx.fillStyle = P.grain && /^#[0-9a-f]{6}$/i.test(color) ? grainPattern(ctx, color) : color;
      ctx.fill(path);
    } else {       // very old browsers: plain round line
      ctx.strokeStyle = color; ctx.lineCap = ctx.lineJoin = "round"; ctx.lineWidth = Math.max(1, st.w * s); ctx.beginPath();
      src.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); if (src.length === 1) ctx.lineTo(src[0][0] + 0.1, src[0][1]); ctx.stroke();
    }
    ctx.restore();
  }
  const DARK = () => !!window.ylTheme?.isDark?.();
  document.addEventListener("yl:theme", () => { try { fullRedraw(); } catch { /* journal not open */ } });
  function drawAll(ctx, strokes, W, H, s) { for (const st of strokes) drawStroke(ctx, st, W, H, s, false); }

  function drawPaper(ctx, W, H, kind) {
    const dk = DARK();
    ctx.fillStyle = dk ? "#0f0f12" : "#fffdf6"; ctx.fillRect(0, 0, W, H);
    const k = W / PAGE.w, gap = 44 * k;
    ctx.lineWidth = Math.max(1, k * 1.1);
    if (kind === "lined") {
      ctx.strokeStyle = dk ? "rgba(140,175,255,0.22)" : "rgba(96,165,250,0.34)"; ctx.beginPath();
      for (let y = gap * 2; y < H; y += gap) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(W, Math.round(y) + 0.5); } ctx.stroke();
      ctx.strokeStyle = dk ? "rgba(255,107,107,0.34)" : "rgba(239,68,68,0.28)"; ctx.beginPath(); ctx.moveTo(78 * k, 0); ctx.lineTo(78 * k, H); ctx.stroke();
    } else if (kind === "grid") {
      const g = 40 * k; ctx.strokeStyle = dk ? "rgba(140,175,255,0.17)" : "rgba(96,165,250,0.24)"; ctx.beginPath();
      for (let y = g; y < H; y += g) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(W, Math.round(y) + 0.5); }
      for (let x = g; x < W; x += g) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, H); } ctx.stroke();
    } else if (kind === "dots") {
      const g = 40 * k; ctx.fillStyle = dk ? "rgba(243,239,228,0.32)" : "rgba(43,43,43,0.3)";
      for (let y = g; y < H; y += g) for (let x = g; x < W; x += g) { ctx.beginPath(); ctx.arc(x, y, Math.max(1, 1.5 * k), 0, Math.PI * 2); ctx.fill(); }
    }
  }

  // Static painter for previews (old entries reader). Crops to the drawing so small sketches stay readable.
  function paint(canvas, strokes, opts = {}) {
    if (!canvas) return;
    const list = (strokes || []).filter((s) => s && s.pts && s.pts.length);
    const cssW = Math.max(200, Math.round(canvas.clientWidth || canvas.getBoundingClientRect().width || 320));
    const maxH = opts.maxH || 230;
    let bx0 = 1, by0 = 1, bx1 = 0, by1 = 0;
    for (const st of list) for (const p of st.pts) { bx0 = Math.min(bx0, p[0]); by0 = Math.min(by0, p[1]); bx1 = Math.max(bx1, p[0]); by1 = Math.max(by1, p[1]); }
    if (!list.length) { canvas.width = cssW; canvas.height = 10; canvas.style.height = "10px"; return; }
    const pad = 0.03; bx0 = clamp(bx0 - pad, 0, 1); by0 = clamp(by0 - pad * 0.8, 0, 1); bx1 = clamp(bx1 + pad, 0, 1); by1 = clamp(by1 + pad * 0.8, 0, 1);
    const bw = Math.max(0.12, bx1 - bx0), bh = Math.max(0.06, by1 - by0), ratio = PAGE.h / PAGE.w;
    const Wp = Math.min(cssW / bw, maxH / (bh * ratio)), Hp = Wp * ratio;
    const cssH = Math.max(40, Math.round(bh * Hp)), dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr); canvas.style.height = cssH + "px";
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cssW, cssH);
    const ink = document.createElement("canvas"); ink.width = canvas.width; ink.height = canvas.height;
    const ic = ink.getContext("2d"); ic.setTransform(dpr, 0, 0, dpr, 0, 0);
    ic.translate((cssW - bw * Wp) / 2 - bx0 * Wp, -by0 * Hp);
    drawAll(ic, list, Wp, Hp, Wp / REF_W);
    ctx.drawImage(ink, 0, 0, ink.width, ink.height, 0, 0, cssW, cssH);
  }

  // =========================================================
  // 4. The editor
  // =========================================================
  const M = {
    api: null, host: null, root: null, cv: null, ctx: null, ink: null, ictx: null, stage: null, hint: null,
    W: 0, H: 0, dpr: 1, s: 1, rect: null, strokes: [], date: "", undo: [], redo: [],
    prefs: loadPrefs(), live: null, erasing: null, raf: 0, penSeen: false, full: false, ro: null, ui: {},
    lastArr: null, ringAt: null, pc: null, paperKey: "",
  };

  const kindNow = () => M.prefs.tool;
  const toolCfg = () => M.prefs.tools[M.prefs.tool] || { size: 14 };
  const fingerOn = () => !!M.prefs.finger;

  function size() {
    const r = M.cv.getBoundingClientRect();
    const cssW = Math.max(160, Math.round(r.width)), cssH = Math.max(200, Math.round(r.height));
    let dpr = Math.min(3, window.devicePixelRatio || 1);
    while (cssW * cssH * dpr * dpr > 9e6 && dpr > 1) dpr -= 0.25;
    if (cssW === M.W && cssH === M.H && dpr === M.dpr) { M.rect = r; return false; }
    M.W = cssW; M.H = cssH; M.dpr = dpr; M.s = cssW / REF_W; M.rect = r;
    for (const c of [M.cv, M.ink]) { c.width = Math.round(cssW * dpr); c.height = Math.round(cssH * dpr); }
    M.ictx = M.ink.getContext("2d"); M.ctx = M.cv.getContext("2d");
    return true;
  }

  function ensurePaper() {
    const key = `${M.W}x${M.H}x${M.dpr}:${M.prefs.paper}:${DARK() ? "d" : "l"}`;
    if (M.pc && M.paperKey === key) return;
    M.pc = M.pc || document.createElement("canvas"); M.pc.width = Math.round(M.W * M.dpr); M.pc.height = Math.round(M.H * M.dpr);
    const g = M.pc.getContext("2d"); g.setTransform(M.dpr, 0, 0, M.dpr, 0, 0); drawPaper(g, M.W, M.H, M.prefs.paper); M.paperKey = key;
  }
  function renderInk() {
    if (!M.ictx) return;
    const g = M.ictx; g.setTransform(M.dpr, 0, 0, M.dpr, 0, 0); g.clearRect(0, 0, M.W, M.H);
    drawAll(g, M.strokes, M.W, M.H, M.s);
  }
  function renderFrame() {
    M.raf = 0; if (!M.ctx) return;
    const g = M.ctx; g.setTransform(M.dpr, 0, 0, M.dpr, 0, 0);
    ensurePaper();
    g.drawImage(M.pc, 0, 0, M.pc.width, M.pc.height, 0, 0, M.W, M.H);
    g.drawImage(M.ink, 0, 0, M.ink.width, M.ink.height, 0, 0, M.W, M.H);
    const L = M.live;
    if (L && L.pts.length) {
      const pts = L.snapped ? L.snapped.px : L.pts.concat(L.pred || []);
      const tmp = { k: kindNow(), c: L.color, w: L.w, sh: L.snapped ? 1 : 0, pts };
      drawStroke(g, tmp, M.W, M.H, M.s, true);
    }
    if (M.erasing && M.ringAt) {
      g.save(); g.strokeStyle = DARK() ? "rgba(243,239,228,0.7)" : "rgba(43,43,43,0.55)"; g.setLineDash([4, 3]); g.lineWidth = 1.5; g.beginPath();
      g.arc(M.ringAt[0], M.ringAt[1], toolCfg().size * M.s, 0, Math.PI * 2); g.stroke(); g.restore();
    }
  }
  const schedule = () => { if (!M.raf) M.raf = requestAnimationFrame(renderFrame); };
  function fullRedraw() { if (!M.cv) return; size(); renderInk(); schedule(); }

  // ---------- data in / out ----------
  function syncFromApi() {
    const arr = M.api?.getStrokes?.() || [];
    if (arr !== M.lastArr) { M.lastArr = arr; M.strokes = arr; }
    return arr;
  }
  function commit(list) {
    if (!M.api?.isOpen?.()) return false;
    M.strokes = list; M.lastArr = list;
    M.api.setStrokes(list);
    return true;
  }
  function pushHistory(a) { M.undo.push(a); if (M.undo.length > 120) M.undo.shift(); M.redo = []; updateButtons(); }

  function addStroke(st) {
    const list = syncFromApi().slice();
    if (list.length >= MAX_STROKES) { M.api.toast?.("This page is full. Erase or clear some strokes to keep writing."); return false; }
    list.push(st); if (!commit(list)) return false;
    pushHistory({ t: "add", stroke: st }); renderInk(); schedule(); return true;
  }
  function deleteStrokes(items) {   // items: [{i, stroke}] ascending i
    const list = syncFromApi().slice();
    for (let k = items.length - 1; k >= 0; k--) list.splice(items[k].i, 1);
    commit(list); renderInk(); schedule();
  }
  function doUndo() {
    const a = M.undo.pop(); if (!a || !M.api?.isOpen?.()) return;
    if (a.t === "add") { const list = syncFromApi().slice(); const i = list.lastIndexOf(a.stroke); if (i >= 0) list.splice(i, 1); commit(list); }
    else if (a.t === "del") { const list = syncFromApi().slice(); for (const it of a.items) list.splice(Math.min(it.i, list.length), 0, it.stroke); commit(list); }
    else if (a.t === "clear") commit(a.strokes.slice());
    M.redo.push(a); renderInk(); schedule(); updateButtons();
  }
  function doRedo() {
    const a = M.redo.pop(); if (!a || !M.api?.isOpen?.()) return;
    if (a.t === "add") { const list = syncFromApi().slice(); list.push(a.stroke); commit(list); }
    else if (a.t === "del") deleteStrokes(a.items);
    else if (a.t === "clear") commit([]);
    M.undo.push(a); renderInk(); schedule(); updateButtons();
  }
  function doClear() {
    const list = syncFromApi(); if (!list.length) return;
    const old = list.slice(); commit([]); pushHistory({ t: "clear", strokes: old }); renderInk(); schedule();
    M.api.toast?.("Page cleared. Tap ↩ Undo to bring it back.");
  }

  // ---------- pointer handling ----------
  function pressureOf(e) {
    if (e.pointerType !== "pen") return 0.5;
    const p = e.pressure > 0 ? e.pressure : 0.5; return clamp(Math.pow(p, 0.85), 0.05, 1);
  }
  function filters() {
    const sm = M.prefs.smooth / 100;
    const minCutoff = 3.4 - 2.9 * sm;          // 0.5 .. 3.4 Hz  (more smoothing = lower cutoff)
    const beta = 0.014 - 0.010 * sm;           // faster strokes get less smoothing, so ink never lags
    return { fx: new OneEuro(minCutoff, beta), fy: new OneEuro(minCutoff, beta), fp: null };
  }
  function samplePoint(e, L, push = true) {
    const r = M.rect || M.cv.getBoundingClientRect();
    const x = clamp(e.clientX - r.left, 0, M.W), y = clamp(e.clientY - r.top, 0, M.H), t = e.timeStamp / 1000, pr = pressureOf(e);
    L.raw = [x, y, pr];
    L.fp = L.fp == null ? pr : L.fp + 0.35 * (pr - L.fp);
    const p = [L.fx.filter(x, t), L.fy.filter(y, t), L.fp];
    if (push) L.pts.push(p);
    return p;
  }

  function refreshTouchAction() { if (M.cv) M.cv.style.touchAction = (fingerOn() || M.penSeen) ? "none" : "pan-y pinch-zoom"; }
  function markPen() { if (!M.penSeen) { M.penSeen = true; refreshTouchAction(); setHint(); } }

  function onDown(e) {
    if (!M.api?.isOpen?.()) return;
    if (e.pointerType === "pen") { markPen(); autoGuard(); }
    if (e.pointerType === "touch" && !fingerOn()) return;           // finger scrolls the page (palm rejection)
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (M.live || M.erasing) return;
    e.preventDefault(); try { M.cv.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone: keep drawing anyway */ } M.cv.focus?.({ preventScroll: true }); M.rect = M.cv.getBoundingClientRect();
    syncFromApi();
    if (kindNow() === "erase") { M.erasing = { id: e.pointerId, base: syncFromApi().slice() }; M.cv.focus?.({ preventScroll: true }); M.ringAt = [e.clientX - M.rect.left, e.clientY - M.rect.top]; eraseAt(M.ringAt); schedule(); return; }
    const tc = toolCfg(), f = filters();
    M.live = { id: e.pointerId, ...f, pts: [], raw: null, pred: [], color: tc.color, w: tc.size, anchor: null, holdT: 0, snapped: null, type: e.pointerType, t0: e.timeStamp };
    const p = samplePoint(e, M.live); M.live.anchor = [p[0], p[1]];
    armHold(); schedule();
  }
  function onMove(e) {
    if (M.erasing && e.pointerId === M.erasing.id) {
      for (const ce of (e.getCoalescedEvents?.() || [e])) { M.ringAt = [ce.clientX - M.rect.left, ce.clientY - M.rect.top]; eraseAt(M.ringAt); }
      schedule(); return;
    }
    const L = M.live; if (!L || e.pointerId !== L.id) return;
    const evs = e.getCoalescedEvents?.(); const list = evs && evs.length ? evs : [e];
    for (const ce of list) { if (L.pts.length < MAX_PTS * 2) samplePoint(ce, L); }
    // predicted points hide the tiny draw delay (Apple Pencil / modern browsers); never saved
    // "tip bridge": the ink always reaches the real pen tip while the body stays smooth; predicted points lead it a little
    L.pred = [];
    if (!L.snapped) {
      const last = L.pts[L.pts.length - 1], r = M.rect;
      L.pred.push([L.raw[0], L.raw[1], last[2]]);
      for (const q of (e.getPredictedEvents?.() || []).slice(0, 3)) L.pred.push([clamp(q.clientX - r.left, 0, M.W), clamp(q.clientY - r.top, 0, M.H), last[2]]);
    }
    if (L.snapped && dist(L.raw, L.snapAt) > 14) { L.snapped = null; }          // moved on: back to freehand
    if (dist(L.raw, L.anchor) > 3.5) { L.anchor = [L.raw[0], L.raw[1]]; armHold(); }
    schedule();
  }
  function armHold() {
    const L = M.live; if (!L) return; clearTimeout(L.holdT);
    if (!M.prefs.snap || kindNow() === "erase") return;
    L.holdT = setTimeout(() => {
      if (!M.live || M.live !== L || L.snapped) return;
      const guess = recognize(L.pts.map((p) => [p[0], p[1]]));
      if (guess) { L.snapped = { type: guess.type, px: guess.pts.map((p) => [p[0], p[1], 0.55]) }; L.snapAt = [L.raw[0], L.raw[1]]; setHint(`Snapped to a ${guess.type}. Lift to keep it, or keep moving to cancel.`); try { navigator.vibrate?.(8); } catch { /* ignore */ } schedule(); }
    }, 620);
  }
  function onUp(e) {
    if (M.erasing && e.pointerId === M.erasing.id) {
      const now = new Set(syncFromApi()); const items = [];
      M.erasing.base.forEach((stroke, i) => { if (!now.has(stroke)) items.push({ i, stroke }); });   // original positions, so Undo restores the exact order
      M.erasing = null; M.ringAt = null;
      if (items.length) pushHistory({ t: "del", items }); schedule(); updateButtons(); return;
    }
    const L = M.live; if (!L || e.pointerId !== L.id) return;
    clearTimeout(L.holdT); M.live = null; setHint();
    let px;
    if (L.snapped) px = L.snapped.px;
    else {
      if (e.type === "pointerup" && M.rect) L.raw = [clamp(e.clientX - M.rect.left, 0, M.W), clamp(e.clientY - M.rect.top, 0, M.H), L.fp ?? 0.5];
      settle(L);                                    // let the filter catch up to where the pen lifted: no hook at the end
      px = L.pts.slice();
    }
    if (!px.length) { schedule(); return; }
    const eps = 0.22 + Math.min(2.5, px.length / 3000);
    let simp = L.snapped ? px : rdp(px, eps);
    if (simp.length > MAX_PTS) simp = rdp(simp, eps * 3).slice(0, MAX_PTS);
    const st = { c: L.color, w: r4(L.w), k: kindNow(), pts: simp.map((p) => [r4(p[0] / M.W), r4(p[1] / M.H), Math.round(clamp(p[2] ?? 0.5, 0.05, 1) * 100) / 100]) };
    if (L.snapped) st.sh = 1;
    addStroke(st); updateButtons(); schedule();
  }

  function settle(L) {
    if (!L.raw || !L.pts.length) return;
    let t = L.fx.t;
    for (let i = 0; i < 90; i++) {
      const last = L.pts[L.pts.length - 1]; if (dist(last, L.raw) < 0.45) break;
      t += 0.005; L.pts.push([L.fx.filter(L.raw[0], t), L.fy.filter(L.raw[1], t), L.fp ?? 0.5]);
    }
    const last = L.pts[L.pts.length - 1]; if (dist(last, L.raw) >= 0.45) L.pts.push([L.raw[0], L.raw[1], L.fp ?? 0.5]);
  }
  function eraseAt(pos) {
    const r = toolCfg().size * M.s, list = syncFromApi(); if (!list.length) return;
    const gone = new Set();
    for (const st of list) {
      const hw = (st.w || 2) * M.s * 0.5 + r, pts = st.pts; let touched = false;
      if (pts.length === 1) touched = Math.hypot(pts[0][0] * M.W - pos[0], pts[0][1] * M.H - pos[1]) < hw;
      else for (let j = 1; j < pts.length && !touched; j++) {
        const a = [pts[j - 1][0] * M.W, pts[j - 1][1] * M.H], b = [pts[j][0] * M.W, pts[j][1] * M.H];
        if (Math.min(a[0], b[0]) - hw > pos[0] || Math.max(a[0], b[0]) + hw < pos[0] || Math.min(a[1], b[1]) - hw > pos[1] || Math.max(a[1], b[1]) + hw < pos[1]) continue;
        touched = segDist(pos, a, b) < hw;
      }
      if (touched) gone.add(st);
    }
    if (!gone.size) return;
    commit(list.filter((x) => !gone.has(x))); renderInk();
  }

  // =========================================================
  // 5. Toolbar + page
  // =========================================================
  function setHint(msg) {
    if (!M.hint) return;
    if (msg) { M.hint.textContent = msg; return; }
    if (G.on) { M.hint.textContent = "✍️ Draw mode: fingers and palms are ignored. Write with the Pencil; tap ✍️ with it (or hold a finger on ✍️) to unlock."; return; }
    const touch = (navigator.maxTouchPoints || 0) > 0;
    M.hint.textContent = M.penSeen ? "✓ Pencil detected: write directly. Fingers scroll the page (palm rejection)." + (fingerOn() ? " (Finger drawing is on.)" : "")
      : touch && !fingerOn() ? "Apple Pencil writes directly. Using a finger? Turn on ☝️ Finger draws."
      : "Draw with your mouse, finger or pen. Hold still at the end of a stroke to snap lines, circles and boxes.";
  }
  function updateButtons() {
    const U = M.ui; if (!U.undo) return;
    U.undo.disabled = !M.undo.length; U.redo.disabled = !M.redo.length;
  }

  function buildUi() {
    const root = el("div", "jp-root"); root.setAttribute("role", "group"); root.setAttribute("aria-label", "Pencil journal page");
    const bar = el("div", "jp-bar");
    const row1 = el("div", "jp-row"), row2 = el("div", "jp-row");
    const U = M.ui = {};

    U.tools = {};
    const toolGroup = el("div", "jp-group"); toolGroup.setAttribute("role", "radiogroup"); toolGroup.setAttribute("aria-label", "Tool");
    for (const [k, P] of Object.entries(PENS)) {
      const b = btn("jp-tool", P.icon, P.name, () => { M.prefs.tool = k; savePrefs(); syncUi(); });
      b.setAttribute("role", "radio"); U.tools[k] = b; toolGroup.append(b);
    }
    U.undo = btn("jp-btn", "↩", "Undo", doUndo); U.redo = btn("jp-btn", "↪", "Redo", doRedo);
    const clr = btn("jp-btn", "🗑", "Clear page", doClear);
    const focus = btn("jp-btn", "⛶", "Focus mode (full screen)", () => toggleFull());
    const png = btn("jp-btn", "⬇ PNG", "Save this page as an image", exportPng);
    row1.append(toolGroup, U.undo, U.redo, clr, el("span", "jp-spacer"), focus, png);

    U.colors = el("div", "jp-colors"); U.colors.setAttribute("role", "radiogroup"); U.colors.setAttribute("aria-label", "Colour");
    U.size = document.createElement("input"); U.size.type = "range"; U.size.step = "0.1"; U.size.className = "jp-range"; U.size.setAttribute("aria-label", "Pen size");
    U.size.addEventListener("input", () => { toolCfg().size = Number(U.size.value); savePrefs(); U.sizeVal.textContent = Number(U.size.value).toFixed(1); });
    U.sizeVal = el("span", "jp-val");
    U.smooth = document.createElement("input"); U.smooth.type = "range"; U.smooth.min = "0"; U.smooth.max = "100"; U.smooth.step = "5"; U.smooth.className = "jp-range"; U.smooth.setAttribute("aria-label", "Handwriting smoothing");
    U.smooth.addEventListener("input", () => { M.prefs.smooth = Number(U.smooth.value); savePrefs(); U.smoothVal.textContent = U.smooth.value + "%"; });
    U.smoothVal = el("span", "jp-val");
    const lab = (t, ...kids) => { const l = el("label", "jp-field"); l.append(el("span", "jp-lab", t), ...kids); return l; };

    U.snap = btn("jp-chip", "🔷 Snap shapes", "Hold still to snap to perfect lines, circles and boxes", () => { M.prefs.snap = !M.prefs.snap; savePrefs(); syncUi(); });
    U.finger = btn("jp-chip", "☝️ Finger draws", "Let a finger draw (Apple Pencil always draws)", () => { M.prefs.finger = !M.prefs.finger; savePrefs(); refreshTouchAction(); syncUi(); setHint(); });
    U.paper = document.createElement("select"); U.paper.className = "jp-select"; U.paper.setAttribute("aria-label", "Paper");
    for (const [v, l] of PAPERS) { const o = document.createElement("option"); o.value = v; o.textContent = l; U.paper.append(o); }
    U.paper.addEventListener("change", () => { M.prefs.paper = U.paper.value; savePrefs(); schedule(); });
    U.guard = btn("jp-chip jp-guard", "✍️ Draw mode", "Draw mode: ignore touches from fingers and palms. Tap with the Pencil to switch, or hold a finger to unlock.", () => toggleGuard());
    U.guard.setAttribute("data-hold", ""); U.guard._onHold = () => exitGuard(true);
    row2.append(U.colors, lab("Size", U.size, U.sizeVal), lab("Smoothing", U.smooth, U.smoothVal), U.snap, U.finger, U.guard, lab("Paper", U.paper));

    bar.append(row1, row2);
    const stage = el("div", "jp-stage"); const cv = el("canvas", "jp-canvas"); cv.tabIndex = 0; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Drawing page. Use Apple Pencil, mouse or finger to write or draw.");
    const ink = document.createElement("canvas");
    stage.append(cv);
    const hint = el("p", "jp-hint"); hint.setAttribute("aria-live", "polite");
    const exit = btn("jp-exit", "✕ Done", "Leave focus mode (hold a finger, or tap with the Pencil)", () => toggleFull(false));
    exit.setAttribute("data-hold", ""); exit._onHold = () => toggleFull(false);
    root.append(bar, stage, hint, exit);

    M.root = root; M.cv = cv; M.ink = ink; M.stage = stage; M.hint = hint;
    cv.addEventListener("pointerdown", onDown); cv.addEventListener("pointermove", onMove);
    cv.addEventListener("pointerup", onUp); cv.addEventListener("pointercancel", onUp);
    cv.addEventListener("pointerenter", (e) => { if (e.pointerType === "pen") markPen(); });
    cv.addEventListener("contextmenu", (e) => e.preventDefault());
    root.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); doRedo(); }
    });
    M.ro = new ResizeObserver(() => { if (M.cv?.isConnected) fullRedraw(); }); M.ro.observe(stage);
    return root;
  }

  function syncUi() {
    const U = M.ui, k = M.prefs.tool, P = PENS[k], tc = toolCfg();
    for (const [name, b] of Object.entries(U.tools)) { b.classList.toggle("is-on", name === k); b.setAttribute("aria-checked", String(name === k)); }
    U.size.min = String(P.min); U.size.max = String(P.max); U.size.value = String(tc.size); U.sizeVal.textContent = Number(tc.size).toFixed(1);
    U.smooth.value = String(M.prefs.smooth); U.smoothVal.textContent = M.prefs.smooth + "%";
    U.colors.replaceChildren();
    if (k !== "erase") {
      for (const [hex, label] of (k === "hl" ? HL_COLORS : COLORS)) {
        const sw = btn("jp-swatch" + (tc.color === hex ? " is-on" : ""), "", label, () => { tc.color = hex; savePrefs(); syncUi(); });
        sw.style.background = hex; sw.setAttribute("role", "radio"); sw.setAttribute("aria-checked", String(tc.color === hex)); U.colors.append(sw);
      }
      const custom = document.createElement("input"); custom.type = "color"; custom.className = "jp-custom"; custom.value = tc.color; custom.setAttribute("aria-label", "Custom colour");
      custom.addEventListener("change", () => { tc.color = custom.value; savePrefs(); syncUi(); }); U.colors.append(custom);
    } else U.colors.append(el("span", "jp-note", "Touch a stroke with the eraser to remove it."));
    U.snap.classList.toggle("is-on", !!M.prefs.snap); U.snap.setAttribute("aria-pressed", String(!!M.prefs.snap));
    U.finger.classList.toggle("is-on", fingerOn()); U.finger.setAttribute("aria-pressed", String(fingerOn()));
    U.guard.classList.toggle("is-on", G.on); U.guard.setAttribute("aria-pressed", String(G.on)); U.guard.textContent = G.on ? "✍️ Draw mode: ON" : "✍️ Draw mode";
    if (M.root) M.root.dataset.draw = G.on ? "on" : "off";
    U.paper.value = M.prefs.paper; U.smooth.disabled = k === "erase"; U.snap.disabled = k === "erase";
    refreshTouchAction(); updateButtons(); setHint(); schedule();
  }

  // ---------- focus mode ----------
  function toggleFull(on) {
    const want = on === undefined ? !M.full : !!on;
    if (want === M.full || !M.root) return;
    M.full = want;
    // A transformed ancestor (the notebook cards are slightly tilted) would trap "position: fixed", so while
    // in focus mode the page lives directly under <body>, and goes back to its place afterwards.
    if (M.full) { M.holder = document.createComment("pencil-page"); M.root.before(M.holder); document.body.append(M.root); }
    else if (M.holder?.parentNode) { M.holder.replaceWith(M.root); M.holder = null; }
    M.root.classList.toggle("is-full", M.full);
    if (M.full && M.penSeen) autoGuard();
    document.documentElement.classList.toggle("jp-lock", M.full);
    if (M.full) { M.fullKey = (e) => { if (e.key === "Escape") toggleFull(false); }; document.addEventListener("keydown", M.fullKey); M.cv.focus?.({ preventScroll: true }); }
    else if (M.fullKey) { document.removeEventListener("keydown", M.fullKey); M.fullKey = null; }
    requestAnimationFrame(() => { fullRedraw(); setTimeout(fullRedraw, 120); });
  }

  // ---------- save as picture ----------
  function exportPng() {
    const W = 1600, H = Math.round(W * (PAGE.h / PAGE.w)), c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"); drawPaper(g, W, H, M.prefs.paper);
    const ink = document.createElement("canvas"); ink.width = W; ink.height = H; const ig = ink.getContext("2d");
    drawAll(ig, syncFromApi(), W, H, W / REF_W);
    g.drawImage(ink, 0, 0);
    c.toBlob((blob) => {
      if (!blob) return; const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = `youth-ladder-sketch-${M.date || "page"}.png`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      M.api.toast?.("Saved as a picture on your device.");
    }, "image/png");
  }

  // =========================================================
  // 5b. Draw mode: palm / finger guard
  // =========================================================
  // While Draw mode is on, a resting palm or a stray finger can't tap buttons, scroll, zoom, select text
  // or open the long-press menu anywhere on the page. The Pencil (and a mouse) always work.
  //   * Safari reports Apple Pencil as BOTH pointer events (pointerType "pen") and touch events
  //     (touchType "stylus"); only touches with touchType "direct" (fingers / palms) are discarded.
  //   * It turns on by itself the first time the Pencil touches the page, and off again when you leave.
  //   * To turn it off: tap ✍️ with the Pencil, or HOLD a finger on it (a quick finger tap is ignored on purpose).
  const G = { on: false, optOut: false, lastFinger: 0, lastPen: 0, hold: null, flashT: 0, io: null };
  // Draw mode belongs to the Pencil page: the moment that page is hidden or gone (another dock section, locked, left the tab) it switches itself off
  const padShowing = () => !!M.root && M.root.isConnected && M.root.getClientRects().length > 0;
  const HOLD_MS = 650;
  const isFingerTouchEvent = (e) => {
    const t = e.changedTouches && e.changedTouches.length ? [...e.changedTouches] : [];
    return !(t.length && t.every((x) => x.touchType === "stylus"));       // no stylus info = treat as a finger
  };
  const fingerCanvas = (target) => M.prefs.finger && !!target?.closest?.(".jp-canvas");
  const inTextField = (target) => !!target?.closest?.("textarea, input:not([type=range]):not([type=checkbox]):not([type=color])");

  function flashHint() {
    const now = performance.now(); if (now - G.flashT < 2500 || !M.hint) return; G.flashT = now;
    setHint("✍️ Draw mode is on, so fingers and palms are ignored. Use the Pencil, or hold a finger on ✍️ to unlock.");
    setTimeout(() => { if (G.on) setHint(); }, 2600);
  }
  function startHold(elm) {
    if (G.hold) return;
    elm.classList.add("is-holding");
    G.hold = { elm, t: setTimeout(() => { const h = G.hold; G.hold = null; h.elm.classList.remove("is-holding"); try { navigator.vibrate?.(10); } catch { /* optional */ } h.elm._onHold?.(); }, HOLD_MS) };
  }
  function cancelHold(showHint) {
    if (!G.hold) return;
    clearTimeout(G.hold.t); G.hold.elm.classList.remove("is-holding"); G.hold = null; if (showHint) flashHint();
  }

  function guardTouch(e) {
    if (!G.on) return;
    if (!padShowing()) { exitGuard(false); return; }
    if (!isFingerTouchEvent(e) || fingerCanvas(e.target)) return;
    if (e.cancelable) e.preventDefault();                       // no tap, no scroll, no pinch, no selection
    e.stopImmediatePropagation();
    G.lastFinger = performance.now();
    if (e.type === "touchstart" && !e.target.closest?.("[data-hold]")) flashHint();
  }
  function guardPointer(e) {
    if (!G.on) return;
    if (!padShowing()) { exitGuard(false); return; }
    const now = performance.now();
    if (e.pointerType === "pen") { G.lastPen = now; return; }
    if (e.pointerType !== "touch" || fingerCanvas(e.target)) return;
    const hold = e.target.closest?.("[data-hold]");
    if (hold) { if (e.type === "pointerdown") startHold(hold); else if (e.type === "pointerup" || e.type === "pointercancel") cancelHold(true); }
    e.stopImmediatePropagation(); G.lastFinger = now;
  }
  function guardClick(e) {
    if (!G.on) return;
    if (!padShowing()) { exitGuard(false); return; }
    if (e.pointerType === "pen" || e.pointerType === "mouse") return;
    const fromTouch = e.pointerType === "touch" || (G.lastFinger > G.lastPen && performance.now() - G.lastFinger < 1000);
    if (!fromTouch || fingerCanvas(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }
  function guardMisc(e) {
    if (!G.on) return;
    if (e.type === "selectstart" && inTextField(e.target)) return;      // typing in the journal still works
    if (e.type === "contextmenu" && e.pointerType === "mouse") return;
    e.preventDefault();
  }
  const GUARD_LISTENERS = [
    ["touchstart", guardTouch, { capture: true, passive: false }], ["touchmove", guardTouch, { capture: true, passive: false }],
    ["touchend", guardTouch, { capture: true, passive: false }], ["touchcancel", guardTouch, { capture: true, passive: false }],
    ["pointerdown", guardPointer, true], ["pointermove", guardPointer, true], ["pointerup", guardPointer, true], ["pointercancel", guardPointer, true],
    ["click", guardClick, true], ["dblclick", guardClick, true], ["mousedown", guardClick, true], ["mouseup", guardClick, true], ["auxclick", guardClick, true],
    ["contextmenu", guardMisc, true], ["selectstart", guardMisc, true], ["dragstart", guardMisc, true],
    ["gesturestart", guardMisc, true], ["gesturechange", guardMisc, true], ["gestureend", guardMisc, true],
  ];
  function enterGuard(manual) {
    if (G.on || !M.root) return;
    G.on = true; if (manual) G.optOut = false;
    document.documentElement.classList.add("jp-draw");
    try { window.getSelection()?.removeAllRanges(); } catch { /* ignore */ }
    for (const [t, fn, o] of GUARD_LISTENERS) window.addEventListener(t, fn, o);
    // react immediately (not on the next touch) when the page disappears
    try { G.io = new IntersectionObserver((en) => { if (G.on && en.every((x) => !x.isIntersecting) && !padShowing()) exitGuard(false); }); G.io.observe(M.root); } catch { /* old browsers: the per-touch check still covers it */ }
    if (M.ui.guard) syncUi(); setHint();
  }
  function exitGuard(manual) {
    if (!G.on) return;
    G.on = false; if (manual) G.optOut = true;
    cancelHold(false); document.documentElement.classList.remove("jp-draw");
    try { G.io?.disconnect(); } catch { /* ignore */ } G.io = null;
    for (const [t, fn, o] of GUARD_LISTENERS) window.removeEventListener(t, fn, o);
    if (M.ui.guard) syncUi(); setHint();
  }
  const toggleGuard = () => (G.on ? exitGuard(true) : enterGuard(true));
  function autoGuard() { if (!G.on && !G.optOut) enterGuard(false); }       // the Pencil touched the page: switch on by itself

  // =========================================================
  // 6. Public API for dock.js
  // =========================================================
  function mount(host, api) {
    if (!host || !api) return;
    M.api = api;
    if (M.host !== host || !M.root || !M.root.isConnected) {
      unmount(true); M.host = host; host.replaceChildren(buildUi()); syncUi();
    }
    const date = api.date?.() || "";
    if (date !== M.date) { M.date = date; M.undo = []; M.redo = []; M.lastArr = null; updateButtons(); }
    syncFromApi();
    requestAnimationFrame(() => { fullRedraw(); setTimeout(fullRedraw, 80); });
  }
  function unmount(keepHost) {
    exitGuard(false); G.optOut = false;                       // leaving the journal page always hands the screen back to fingers
    clearTimeout(M.live?.holdT); M.live = null; M.erasing = null;
    if (M.full) toggleFull(false);
    M.holder?.remove(); M.holder = null;
    M.ro?.disconnect(); M.ro = null;
    if (M.root) M.root.remove();
    if (M.host && !keepHost) M.host.replaceChildren();
    Object.assign(M, { pc: null, paperKey: "", root: null, cv: null, ctx: null, ink: null, ictx: null, stage: null, hint: null, W: 0, H: 0, strokes: [], lastArr: null, undo: [], redo: [], date: "", ui: {}, host: keepHost ? M.host : null });
  }
  window.dockPencil = {
    mount, unmount, paint, refresh: fullRedraw,
    __test: { OneEuro, rdp, recognize, segDist, pathLen, PAGE, REF_W, guardOn: () => G.on },
    drawMode: { on: () => G.on, enter: () => enterGuard(true), exit: () => exitGuard(true) },
  };
})();
