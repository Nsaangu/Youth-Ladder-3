# Breathe with me: washboard + xylophone, with matching vibration

Support page > "Breathe with me". Press Start and every phase now has sound and touch:

* **Breathe in (4 s):** a soft washboard scrape speeds up while a wooden xylophone climbs a scale.
* **Hold (2 s):** one note rings, with a few slow taps like a heartbeat.
* **Breathe out (6 s):** the scrape slows and the notes walk back down to a low last note.
* **Finish:** four rising notes.

**Exact match:** each phase is built once as a list of beats. The sound AND the vibration pattern are both generated from that list, so every scrape tick and every note has a tap at the same millisecond. A note is a slightly longer tap than a scrape tick; louder moments get longer taps (phone motors can only be on or off).

Controls in "🎵 Sound & touch": sound on/off, vibration on/off, a timing nudge (some phones play sound a little later than they buzz), and "Try it".

Notes
* Vibration works on Android (Chrome and the Android app). iPhones have no vibration API for web pages, so they get a light tick on the main beats only.
* Sound follows the 🔊 button at the top; vibration still works when sound is muted.
* Everything is made in the browser, no sound files. Nothing is stored except the three switches on the device.
* File: `breath-feel.js` (hooks in `support.js`, styles in `support.css`).
