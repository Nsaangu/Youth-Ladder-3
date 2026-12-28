# Security review: Youth Ladder Zambia
Reviewed: code of the website, server, SQL files, Dock encryption and the Android app. Not reviewed (not in the project files): the live Supabase settings and the original tables (profiles, posts, comments...), the live Vercel deployment. `security-check.sql` lets you check the database part yourself.

## Found and fixed in this package
| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | **High** | The deployment published **everything** in the project folder: `server.js`, all `.sql` files (your database design and access rules), notes and tools. The server's block list could also be bypassed (`/server%2Ejs`, `//server.js`). | Website files now live in **`public/`**; only that folder is served (`outputDirectory: "public"`). Everything else (server, SQL, tools, notes) is no longer reachable. |
| 2 | Medium | No security headers: the site could be put in another site's frame (clickjacking), no `nosniff`, no referrer or permissions policy. | Added to the server and `vercel.json`: frame blocking, nosniff, referrer policy, permissions policy, HSTS, and a Content-Security-Policy that blocks plug-ins, `<base>` tricks, framing and foreign form posts. A second, wider CSP runs in **report-only** mode (nothing is blocked; the browser console lists what it would block) so you can tighten it safely. |
| 3 | Medium | Three third-party scripts ran on the same page as the Dock passcode box, unpinned and without integrity checks: Tailwind CDN, `supabase-js@2` (always "latest 2.x"), Font Awesome. If any of them were ever tampered with, it could read passcodes and login sessions. | supabase-js is now a **pinned local copy (2.121.0)**, Font Awesome 4.7.0 is local, and Tailwind is **compiled to `public/tailwind.css`** (no script runs in the browser; rebuild with `npm run build:css`). |
| 4 | Medium | Game rooms sent every player's **real account id** to every logged-in player. | Players now see only a one-way code; real ids never leave the server. |
| 5 | Medium | No rate limits. One person could create tables until the lobby was full, open unlimited live streams, or hammer the server. | Per-person/per-address limits on all `/api` calls, table creation, joining and streams; max 2 open games per person; max 4 live game windows per person. |
| 6 | Low | CORS also allowed `http://localhost`; WebView debugging was left to defaults in the Android app. | Only the app's own origins are allowed; WebView debugging is explicitly off. |
| 7 | Low | Only 9 passcodes were blocked for the Dock. | 40 very common ones are blocked (the Dock is attacked offline if its file is copied, so passcode strength matters most). |
| 8 | Low | The new post-alert trigger function had default execute rights. | Revoked (`forum-mod-alerts.sql`). |

## Needs YOUR action
1. **Deploy and check.** After deploying, open `/server.js`, `/forum-ads.sql` and `/package.json` on your site. You should get the normal site page, never code. In Vercel the **Output Directory is now `public`** (it comes from `vercel.json`).
2. **Run `security-check.sql`** in Supabase (read-only). Run it one numbered block at a time. The important questions: is RLS on for every table (block 1: no rows); can an ordinary user change their own `role` (block 5 must say PASS, it needs no editing); can people read other people's emails (block 7).
3. **Supabase > Authentication settings:** email confirmation ON; minimum password length 8 or more and leaked-password protection if your plan has it; enable CAPTCHA/bot protection for sign-up; **Site URL and Redirect URLs** limited to your real addresses (`https://youth-ladder-3.vercel.app` and its `/welcome`); switch off sign-in providers you do not use; staff (moderators, admins, developers) should use strong, unique passwords.
4. **Google AdSense** still loads a Google script on every page, including the page where the Dock passcode is typed. It is the one remaining third-party script. Safer: keep it, but load it only when the Games page opens (the code already supports this); do this only after AdSense has verified the site.
5. **Keep the Android signing key private** (`youth-ladder-release.jks` and its passwords). Anyone with it can publish a fake update to your players.
6. Optional hardening later: remove the inline `onclick="..."` handlers, then the second CSP can be made strict and enforced.

## Checked and fine
* No passwords, service keys or private keys in the code. The key in `config.js` is the public "publishable" key, which is meant to be public (access is controlled by the database rules).
* No HTML injection found: every place that builds HTML escapes user text; emoji profile chips are validated against a fixed list; announcements, notifications and moderator alerts use plain text.
* Database functions: all use `security definer` with a fixed `search_path`, check the caller's role inside, and are not callable by logged-out users. Developer/head-developer actions (announcements, fees, site settings, ads) are checked in the database, not just in the page.
* Dock encryption: PBKDF2-SHA256 with 600,000 rounds, AES-256-GCM, random salt and IV, key kept non-extractable in memory, nothing sent to a server, refuses data from newer versions. Update safety copies are encrypted too.
* Dependencies: `npm audit` reports 0 vulnerabilities for the website. (The Android project's build tools list advisories in a dev-only iOS helper that is never part of the app.)
* Android app: backup off, no cleartext traffic, only the main screen is exported, AdSense removed, WebView debugging off.

## Added later: encrypted cloud backup
See `CLOUD-BACKUP.md` (design, threat model and limits). Highlights: backup = a second AES-256-GCM lock with a random 256-bit key written as 24 words, around the already-encrypted Dock; the file has no header, name or text and is padded to hide its size; no cloud account is connected (the file goes through the device's Save/Share menu); the Android app blocks screenshots. Not yet independently audited.

## Added later: push notifications
See `PUSH.md`. Generic encrypted messages, discreet by default, addresses deleted on log-out, and the server holds only a narrow secret (not a database master key).

## Known limits (accepted for now)
* Game moves are trusted from the players' browsers. A determined player could claim a win. Impact is cosmetic.
* Login sessions live in the browser's storage (the normal Supabase way), so the real defence is keeping HTML injection impossible (see above).
* Game stream tickets travel in the web address (valid 2 hours, game data only).
* The Dock cannot protect a passcode that is easy to guess if someone gets a copy of the encrypted file. Encourage 3 to 4 unrelated words.
