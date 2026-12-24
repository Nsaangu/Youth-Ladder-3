# Dark mode: the black-page notepad

Top bar (web) or app bar (Android): the 🌗 / 🌙 / ☀️ button cycles **Auto** (follows the phone or computer, the default), **Dark** and **Light**. Only that choice is stored on the device (`ylz-theme`).

## The look
* **Paper:** black sketchbook paper with a faint chalky tooth, silver-blue ruled lines and a coral margin line.
* **Scraps and cards:** charcoal sheets with a chalk outline, a chalk-dust shadow and brighter washi tape.
* **Ink:** headings in white gel pen with a soft glow; the yellow marker stripe becomes a neon highlighter.
* **Accents:** pink, teal and sun-yellow gel pens; pastel tints turn into deep tinted charcoal (pink notes stay pinkish, green ones greenish).
* **Stickers (buttons):** chalk outline and chalk offset shadow.
* **Support page:** twilight pastels and a breathing orb that glows like a lamp.
* **Calendar:** the heat levels get brighter the more you did. **Gantt chart:** gel-pen coloured bars.
* **Drawing journal:** black paper; pen colours that would vanish (near-black, dark blue/red) are shown in lighter versions. Saved drawings are never changed, and switching back to light shows them as they were drawn. The highlighter glows instead of darkening.
* **Game boards, emoji paper scraps** keep their own colours (they are physical objects), sitting on the black page.
* Contrast: every text/background pair in the theme was checked for at least 4.5:1 (`tools/audit-dark.py`).

## For the developer
* `dark-mode.css` is **generated** from the light CSS by `python3 tools/make-dark-css.py` (needs `pip install tinycss2`), so new light styles get a dark twin automatically. Run it again after you change any `*.css` or add Tailwind colour classes.
* Hand-made touches live in `tools/dark-hand.css`. Edit that file, not `dark-mode.css`.
* `python3 tools/audit-dark.py` prints any text that falls below 4.5:1.
* New canvas or SVG drawing code should call `window.ylTheme.isDark()` and listen for the `yl:theme` event.
* Files: `theme.js` (loads first so there is no flash), `dark-mode.css`, `tools/`, hooks in `dock-pencil.js`, `dock-planner.js`, `index.html`, `welcome.html`.
