#!/usr/bin/env python3
"""Contrast audit of dark-mode.css: text vs background inside the same rule, plus common Tailwind pairings."""
import re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
import importlib.util, tinycss2
spec = importlib.util.spec_from_file_location("mk", os.path.join(os.path.dirname(__file__), "make-dark-css.py")); mk = importlib.util.module_from_spec(spec); spec.loader.exec_module(mk)
ROOT = mk.ROOT
css = open(os.path.join(mk.PUB, "dark-mode.css"), encoding="utf-8").read()
def rl(c):
    f = lambda v: (v / 255 / 12.92) if v / 255 <= 0.03928 else (((v / 255) + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
def over(fg, bg):   # composite translucent fg on bg
    a = fg[3]; return tuple(fg[i] * a + bg[i] * (1 - a) for i in range(3)) + (1.0,)
def ratio(fg, bg):
    fg = over(fg, bg); l1, l2 = sorted((rl(fg), rl(bg)), reverse=True); return (l1 + 0.05) / (l2 + 0.05)
VARS = {}
for m in re.finditer(r"html\[data-theme=\"dark\"\]\s*\{([^}]*)\}", css):
    for k, v in re.findall(r"(--[\w-]+)\s*:\s*([^;]+);", m.group(1)): VARS[k] = v.strip()
def resolve(v):
    for _ in range(3):
        m = re.search(r"var\((--[\w-]+)(?:,\s*([^)]*))?\)", v)
        if not m: break
        v = v.replace(m.group(0), VARS.get(m.group(1), m.group(2) or ""))
    return v
PAGE = (23, 23, 27, 1.0)
bad = []
for r in tinycss2.parse_stylesheet(css, skip_whitespace=True, skip_comments=True):
    items = [r] if r.type == "qualified-rule" else (tinycss2.parse_rule_list(r.content) if r.type == "at-rule" and r.content else [])
    for q in items:
        if q.type != "qualified-rule": continue
        d = {x.name: resolve(tinycss2.serialize(x.value)) for x in tinycss2.parse_declaration_list(q.content) if x.type == "declaration"}
        fg = mk.parse_color(d["color"]) if "color" in d else None
        bgv = d.get("background-color") or d.get("background")
        bg = None
        if bgv:
            cols = [mk.parse_color(m.group(0)) for m in mk.COLOR_RE.finditer(bgv)]
            cols = [c for c in cols if c and c[3] >= 0.5]
            bg = cols[0] if cols else None
        if fg and bg:
            rt = ratio(fg, bg)
            if rt < 4.5: bad.append((rt, " ".join(tinycss2.serialize(q.prelude).split())[:90], d["color"], bgv[:40]))
print("rules checked with text+background together; below 4.5:1 ->", len(bad))
for rt, s, c, b in sorted(bad)[:25]: print(f"  {rt:4.1f}  {s}  text {c}  on {b}")
# tailwind pairings: mapped text classes over mapped tinted backgrounds and over the card
print("\nTailwind text over dark tinted backgrounds / card (min 4.5):")
fails = 0
for fam in ["red", "amber", "yellow", "green", "teal", "blue", "indigo", "purple", "pink", "orange", "rose", "gray"]:
    for sh in (600, 700, 800, 900):
        base = mk.parse_color(mk.COLORS[(fam, str(sh))])
        if fam == "gray": fg = mk.parse_color(mk.GRAY_TEXT[str(sh)])
        else: fg = mk.map_text(base)
        for bgsh in (50, 100, 200):
            if fam == "gray": bgc = mk.parse_color(mk.GRAY_BG.get(str(bgsh), "#1c1c20"))
            else: bgc = mk.dark_tint(mk.parse_color(mk.COLORS[(fam, str(bgsh))]))
            rt = ratio(fg, bgc)
            if rt < 4.5: fails += 1; print(f"  {rt:4.1f}  text-{fam}-{sh} on bg-{fam}-{bgsh}")
        rt = ratio(fg, PAGE)
        if rt < 4.5: fails += 1; print(f"  {rt:4.1f}  text-{fam}-{sh} on card")
for sh in (300, 400, 500):
    fg = mk.parse_color(mk.GRAY_TEXT[str(sh)]); rt = ratio(fg, PAGE); print(f"  info: text-gray-{sh} on card = {rt:.1f}:1")
print("tailwind pairing failures:", fails)
