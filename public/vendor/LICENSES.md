# Third-party open-source code used by the Pencil journal

Everything below is open source. The handwriting features run entirely in the browser:
no outside service, no cloud, nothing is uploaded.

## perfect-freehand 1.2.3 (vendor/perfect-freehand.js)
Turns raw pen points into a smooth, pressure-sensitive ink outline.
Source: https://github.com/steveruizok/perfect-freehand

MIT License

Copyright (c) 2021 Stephen Ruiz Ltd

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Algorithms written for this project from published, openly documented methods
(no third-party code copied)

- **One Euro Filter** - Casiez, Roussel & Vogel, "1 Euro Filter: A Simple Speed-based Low-pass Filter for Noisy Input in Interactive Systems", CHI 2012. Removes hand and sensor jitter while keeping fast strokes lag-free.
- **Ramer-Douglas-Peucker** line simplification (public-domain algorithm). Shrinks saved strokes and finds corners for shape snapping.
- **Least-squares / PCA ellipse and line fitting** (standard mathematics) for hold-to-snap shapes.
- **iCalendar (RFC 5545)** file format for calendar export and import.

## Self-hosted copies (pinned, so a CDN can never change the code that runs next to the private Dock)
* `supabase-js-2.121.0.js`: @supabase/supabase-js 2.121.0 (UMD build). MIT licence. https://github.com/supabase/supabase-js
* `font-awesome/`: Font Awesome 4.7.0. Fonts: SIL OFL 1.1. CSS: MIT. https://fontawesome.com/v4/license/
* Tailwind CSS 3.4.17 is compiled into `tailwind.css` at build time (`npm run build:css`). MIT licence.
To update supabase-js: `npm i @supabase/supabase-js@<version>`, copy `node_modules/@supabase/supabase-js/dist/umd/supabase.js` here under the new version name, and update the two `<script>` tags.
* `bip39-english.js`: the BIP39 English word list (2048 words) from @scure/bip39 1.6.0. MIT licence. Used to show the cloud-backup recovery key as 24 words.
