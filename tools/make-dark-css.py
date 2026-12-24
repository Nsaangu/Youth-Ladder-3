#!/usr/bin/env python3
"""
Builds dark-mode.css (generated part) from the site's light CSS files.
Run from the website folder:   python3 tools/make-dark-css.py
Needs:  pip install tinycss2

What it does: for every rule that sets light backgrounds, dark text, dark borders or dark shadows,
it writes a matching rule under  html[data-theme="dark"]  with the colours turned into their
"black notepad" versions (pastel paper -> deep tinted charcoal, ink -> chalk, neon/accent colours stay).
It also writes dark versions of the Tailwind classes the site actually uses.
Hand-made touches (the paper texture, the orb, the Support palette ...) live in tools/dark-hand.css
and are appended after the generated part.
Re-run it whenever the light CSS or the Tailwind classes in the pages change.
"""
import colorsys, glob, os, re, sys
import tinycss2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
PFX = 'html[data-theme="dark"]'
CHALK = (243, 239, 228)
CSS_FILES = ["custom-styles.css", "notebook.css", "social.css", "support.css", "dock-cards.css", "dock-calendar.css",
             "dock-planner.css", "finance.css", "pencil.css", "notify.css", "cloud-backup.css", "games.css", "welcome.css", "floatbar.css"]
# selectors that are physical game objects (boards, pits, pieces): they keep their own colours
EMOJI_PAPER = re.compile(r"\.ep([\s.:\[,>+~-]|$)")          # torn paper scraps with emoji prints stay light (ink is multiplied onto them)
KEEP_SELECTOR = re.compile(r"\.ag-(cell|disc|store|pit|bao-pit|sq|cp|ck|ck-sq|pip|promo-btn)\b|\.ag-board-stage\b")
ACCENT_VARS = ("--sun", "--pink", "--teal", "--gold")

def parse_color(tok):
    t = tok.strip().lower()
    m = re.fullmatch(r"#([0-9a-f]{3})", t)
    if m: return tuple(int(c * 2, 16) for c in m.group(1)) + (1.0,)
    m = re.fullmatch(r"#([0-9a-f]{6})([0-9a-f]{2})?", t)
    if m:
        h = m.group(1); a = int(m.group(2), 16) / 255 if m.group(2) else 1.0
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (a,)
    m = re.fullmatch(r"rgba?\(([^)]*)\)", t)
    if m:
        p = [x for x in re.split(r"[,\s/]+", m.group(1)) if x]
        try:
            r, g, b = (float(x) for x in p[:3]); a = float(p[3].rstrip("%")) / (100 if p[3].endswith("%") else 1) if len(p) > 3 else 1.0
            return (r, g, b, a)
        except ValueError: return None
    if t == "white": return (255, 255, 255, 1.0)
    if t == "black": return (0, 0, 0, 1.0)
    return None

def hls(rgb): return colorsys.rgb_to_hls(*(c / 255 for c in rgb[:3]))
def from_hls(h, l, s, a=1.0):
    r, g, b = colorsys.hls_to_rgb(h, max(0, min(1, l)), max(0, min(1, s)))
    return (round(r * 255), round(g * 255), round(b * 255), a)
def lum(c): return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255
def fmt(c):
    r, g, b, a = c
    if a >= 0.999: return "#%02x%02x%02x" % (round(r), round(g), round(b))
    return "rgba(%d, %d, %d, %s)" % (round(r), round(g), round(b), ("%.3f" % a).rstrip("0").rstrip("."))

def is_neon(h, l, s): return s >= 0.85 and l < 0.86
def kind_bg(c):
    """'dark' (changed), 'keep' (accent / already dark)"""
    h, l, s = hls(c)
    if l < 0.62: return "keep"
    if is_neon(h, l, s): return "keep"
    if l >= 0.80 or s < 0.45: return "dark"
    return "keep"
def map_bg(c):
    h, l, s = hls(c); a = c[3]
    if kind_bg(c) == "keep": return c
    if s < 0.1:                       # white / grey paper
        if l >= 0.995: return (26, 26, 30, a)
        if l >= 0.97: return (23, 23, 27, a)
        nl = 0.085 + (1 - l) * 0.55
        return from_hls(0.7, nl, 0.06, a)
    nl = 0.085 + (1 - l) * 0.5
    return from_hls(h, nl, min(0.55, s * 0.85), a)
def _rl(c):
    f = lambda v: (v / 255 / 12.92) if v / 255 <= 0.03928 else (((v / 255) + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
def _contrast_on_paper(c):
    l1, l2 = sorted((_rl(c), _rl((50, 46, 36))), reverse=True); return (l1 + 0.05) / (l2 + 0.05)
def map_text(c):
    """Text must stay readable (4.5:1) on the dark paper: dark colours are flipped to chalk/pastel, mid colours are lifted only if needed."""
    if lum(c) >= 0.4 and _contrast_on_paper(c) >= 4.8: return c
    h, l, s = hls(c)
    a = max(c[3], 0.62)
    if s < 0.12: return (243, 239, 228, a) if l <= 0.22 else from_hls(0.12, min(0.86, 0.95 - 0.5 * l), 0.1, a)
    return from_hls(h, min(0.92, max(0.78, 1.15 - l * 0.9)), min(0.95, s), a)
def dark_tint(c):
    """Tailwind 50-200 tints always become deep tinted charcoal (so text on them stays readable)."""
    h, l, s = hls(c)
    if s < 0.1: return map_bg(c)
    return from_hls(h, 0.085 + (1 - l) * 0.5, min(0.55, s * 0.85), c[3])
def map_line(c):
    h, l, s = hls(c)
    if lum(c) < 0.35: return (CHALK[0], CHALK[1], CHALK[2], min(1, c[3] * 0.85))
    if lum(c) > 0.75: return from_hls(h, 0.1 + (1 - l) * 0.9, s * 0.4, c[3])
    return c
def map_shadow(c, blur0):
    a = c[3]
    if lum(c) < 0.35: return (CHALK[0], CHALK[1], CHALK[2], a * 0.45) if blur0 else (0, 0, 0, min(0.7, a * 2))
    if lum(c) > 0.75: return (24, 24, 28, a)
    return c

COLOR_RE = re.compile(r"#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)|\bwhite\b|\bblack\b")
def subst(value, fn):
    changed = False
    def rep(m):
        nonlocal changed
        c = parse_color(m.group(0))
        if not c: return m.group(0)
        n = fn(c)
        if n != c: changed = True
        return fmt(n)
    return COLOR_RE.sub(rep, value), changed

def split_selectors(sel):
    out, depth, cur = [], 0, ""
    for ch in sel:
        if ch in "([": depth += 1
        if ch in ")]": depth -= 1
        if ch == "," and depth == 0: out.append(cur.strip()); cur = ""
        else: cur += ch
    if cur.strip(): out.append(cur.strip())
    return out
def prefix(sel):
    parts = []
    for s in split_selectors(sel):
        if s.startswith(":root"): parts.append(PFX + s[5:])
        elif s.startswith("html"): parts.append(PFX + s[4:] if not s.startswith("html[") else s.replace("html", PFX, 1))
        else: parts.append(PFX + " " + s)
    return ",\n".join(parts)

BG_PROPS = {"background", "background-color", "background-image"}
LINE_PROPS = {"border", "border-color", "border-top", "border-bottom", "border-left", "border-right", "border-top-color", "border-bottom-color",
              "border-left-color", "border-right-color", "outline", "outline-color", "stroke"}
def rule_overrides(selector, content):
    decls = [d for d in tinycss2.parse_declaration_list(content) if d.type == "declaration"]
    by = {d.name: tinycss2.serialize(d.value).strip() for d in decls}
    imp = {d.name: d.important for d in decls}
    # does this rule paint an accent (bright / neon / var accent) background?
    bg_accent = False
    for n in BG_PROPS | {"fill"}:
        v = by.get(n)
        if not v: continue
        if "gradient" in v and "transparent" in v: continue          # a highlighter stripe is not a solid accent background
        if any(f"var({a}" in v for a in ACCENT_VARS): bg_accent = True
        for m in COLOR_RE.finditer(v):
            c = parse_color(m.group(0))
            if c and c[3] >= 0.6 and kind_bg(c) == "keep" and lum(c) > 0.45: bg_accent = True
    out = []
    for d in decls:
        n, v = d.name, by[d.name]
        new, ch = None, False
        if n in BG_PROPS or n == "fill": new, ch = subst(v, map_bg)
        elif n == "color" or n == "caret-color":
            if bg_accent:
                pc = parse_color(v)
                if "var(--ink" in v or (pc and lum(pc) >= 0.8): new, ch = "#1b1b1f", True
            else: new, ch = subst(v, map_text)
        elif n in LINE_PROPS: new, ch = subst(v, map_line)
        elif n in ("box-shadow", "text-shadow"):
            blur0 = bool(re.match(r"^\s*(inset\s+)?-?[\d.]+(px)?\s+-?[\d.]+(px)?\s+0(px)?\s", v))
            new, ch = subst(v, lambda c: map_shadow(c, blur0))
        elif n.startswith("--"):
            if re.search(r"paper|card|sage|mint|sky|lavender|peach|butter|rose|surface|(^|-)bg", n): new, ch = subst(v, map_bg)
            elif re.search(r"ink|text|muted", n): new, ch = subst(v, map_text)
            elif re.search(r"line|soft|border", n): new, ch = subst(v, map_line)
        if ch and new is not None: out.append(f"  {n}: {new}{' !important' if imp.get(n) else ''};")
    if bg_accent and "color" not in by and any(n in by for n in BG_PROPS):
        out.append("  color: #1b1b1f;")
    return out

def walk(rules, indent, emit, fname):
    for r in rules:
        if r.type == "qualified-rule":
            sel = tinycss2.serialize(r.prelude).strip()
            if fname == "games.css" and KEEP_SELECTOR.search(sel): continue
            if fname == "social.css" and EMOJI_PAPER.search(sel): continue
            body = rule_overrides(sel, r.content)
            if body: emit(f"{indent}{prefix(sel)} {{\n" + "\n".join(indent + b for b in body) + f"\n{indent}}}\n")
        elif r.type == "at-rule" and r.at_keyword in ("media", "supports") and r.content:
            inner = []
            walk(tinycss2.parse_rule_list(r.content), indent + "  ", inner.append, fname)
            if inner: emit(f"{indent}@{r.at_keyword} {tinycss2.serialize(r.prelude).strip()} {{\n" + "".join(inner) + f"{indent}}}\n")

# ---------------- Tailwind classes actually used ----------------
PALETTE = {
 "gray": "f9fafb f3f4f6 e5e7eb d1d5db 9ca3af 6b7280 4b5563 374151 1f2937 111827",
 "red": "fef2f2 fee2e2 fecaca fca5a5 f87171 ef4444 dc2626 b91c1c 991b1b 7f1d1d",
 "amber": "fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f",
 "yellow": "fefce8 fef9c3 fef08a fde047 facc15 eab308 ca8a04 a16207 854d0e 713f12",
 "green": "f0fdf4 dcfce7 bbf7d0 86efac 4ade80 22c55e 16a34a 15803d 166534 14532d",
 "teal": "f0fdfa ccfbf1 99f6e4 5eead4 2dd4bf 14b8a6 0d9488 0f766e 115e59 134e4a",
 "blue": "eff6ff dbeafe bfdbfe 93c5fd 60a5fa 3b82f6 2563eb 1d4ed8 1e40af 1e3a8a",
 "indigo": "eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81",
 "purple": "faf5ff f3e8ff e9d5ff d8b4fe c084fc a855f7 9333ea 7e22ce 6b21a8 581c87",
 "pink": "fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843",
 "orange": "fff7ed ffedd5 fed7aa fdba74 fb923c f97316 ea580c c2410c 9a3412 7c2d12",
 "rose": "fff1f2 ffe4e6 fecdd3 fda4af fb7185 f43f5e e11d48 be123c 9f1239 881337",
}
SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]
COLORS = {}
for name, row in PALETTE.items():
    for sh, hx in zip(SHADES, row.split()): COLORS[(name, str(sh))] = "#" + hx
# custom colours from tailwind-config.js
cfg = open(os.path.join(ROOT, "tailwind.config.js"), encoding="utf-8").read()
for cname, body in re.findall(r"(\w+):\s*\{([^}]*)\}", cfg):
    for k, v in re.findall(r"(\w+):\s*'(#[0-9a-fA-F]{6})'", body): COLORS[(cname, k)] = v
GRAY_TEXT = {"900": "#f1ede2", "800": "#ebe7db", "700": "#d9d5c9", "600": "#c0bcb0", "500": "#a8a498", "400": "#8f8b80", "300": "#6f6c64", "200": "#4c4a45", "100": "#36352f", "50": "#2a2a2e"}
GRAY_BG = {"50": "#1c1c20", "100": "#222227", "200": "#2c2c32", "300": "#3a3a41", "400": "#4a4a52", "800": "#2a2a30", "900": "#1e1e23"}
GRAY_LINE = {"100": "rgba(243,239,228,.10)", "200": "rgba(243,239,228,.16)", "300": "rgba(243,239,228,.26)", "400": "rgba(243,239,228,.36)", "500": "rgba(243,239,228,.46)", "700": "rgba(243,239,228,.6)", "800": "rgba(243,239,228,.78)", "900": "rgba(243,239,228,.85)"}

def esc(cls): return re.sub(r"([:/.\[\]%])", r"\\\1", cls)
def tw_rules():
    toks = set()
    for f in glob.glob(os.path.join(PUB, "*.js")) + glob.glob(os.path.join(PUB, "*.html")):
        toks.update(re.findall(r"[A-Za-z0-9:_\-/\.\[\]%]+", open(f, encoding="utf-8", errors="ignore").read()))
    pat = re.compile(r"^((?:(?:hover|focus|active|focus-within|disabled):)*)(bg|text|border|from|to|via|ring|divide|placeholder|outline|fill|stroke)-(white|black|[a-z]+-\d{2,3}|[a-z]+-\d{2,3}/\d+|white/\d+|black/\d+)$")
    out, seen = [], set()
    for t in sorted(toks):
        m = pat.match(t)
        if not m or t in seen: continue
        seen.add(t)
        variants, kind, rest = m.groups()
        name, _, op = rest.partition("/")
        alpha = int(op) / 100 if op else None
        val = None
        if name in ("white", "black"): base = (255, 255, 255, 1.0) if name == "white" else None
        else:
            cn, _, sh = name.rpartition("-")
            hx = COLORS.get((cn, sh)); base = parse_color(hx) if hx else None
            if not hx: continue
        if name == "black": continue
        shade = name.rpartition("-")[2] if "-" in name else "0"
        cn = name.rpartition("-")[0]
        if kind in ("bg", "from", "to", "via", "fill"):
            if name == "white": new = (26, 26, 30, alpha if alpha else 1.0)
            elif cn == "gray" and shade in GRAY_BG: new = parse_color(GRAY_BG[shade])
            else:
                c = (*base[:3], alpha if alpha else 1.0)
                new = dark_tint(c) if int(shade) <= 200 else c
        elif kind in ("text", "placeholder"):
            if name == "white": continue
            if cn == "gray" and shade in GRAY_TEXT: new = parse_color(GRAY_TEXT[shade])
            elif int(shade) >= 400: new = map_text(base)
            else: continue
        else:  # border / ring / divide / outline / stroke
            if name == "white": new = (243, 239, 228, 0.2)
            elif cn == "gray" and shade in GRAY_LINE: new = parse_color(GRAY_LINE[shade].replace(".", "0.", 1) if False else GRAY_LINE[shade])
            elif int(shade) <= 300: h, l, s = hls(base); new = from_hls(h, 0.28, min(0.5, s * 0.6))
            elif int(shade) >= 700 and lum(base) < 0.35: new = map_line(base)
            else: continue
        css = fmt(new) if new else None
        if not css: continue
        sel = "." + esc(t)
        for v in [x for x in variants.split(":") if x]: sel += ":" + v
        prop = {"bg": "background-color", "text": "color", "border": "border-color", "ring": "--tw-ring-color", "divide": "border-color", "placeholder": "color",
                "outline": "outline-color", "fill": "fill", "stroke": "stroke", "from": "--tw-gradient-from", "to": "--tw-gradient-to", "via": "--tw-gradient-via"}[kind]
        if kind == "placeholder": sel += "::placeholder"
        if kind == "divide": sel = sel + " > :not([hidden]) ~ :not([hidden])"
        out.append(f"{PFX} {sel} {{ {prop}: {css}; }}")
    return out

def main():
    out = ["/* GENERATED by tools/make-dark-css.py: do not edit by hand. Edit tools/dark-hand.css instead. */\n"]
    for f in CSS_FILES:
        p = os.path.join(PUB, f)
        if not os.path.exists(p): continue
        chunks = []
        walk(tinycss2.parse_stylesheet(open(p, encoding="utf-8").read(), skip_whitespace=True, skip_comments=True), "", chunks.append, f)
        out.append(f"\n/* ===== {f} ===== */\n" + "".join(chunks))
    out.append("\n/* ===== Tailwind classes used by the pages ===== */\n" + "\n".join(tw_rules()) + "\n")
    hand = open(os.path.join(ROOT, "tools", "dark-hand.css"), encoding="utf-8").read()
    out.append("\n/* ===== hand-made: black notepad paper, glow, special objects ===== */\n" + hand)
    open(os.path.join(PUB, "dark-mode.css"), "w", encoding="utf-8").write("".join(out))
    print("dark-mode.css written:", sum(len(x) for x in out), "bytes")

if __name__ == "__main__": main()
