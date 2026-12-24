# Notifications and update-safe Dock

## 🔔 What people get
| When | Notification |
|---|---|
| Someone joins your game table | 🎲 "Someone joined your Oware table" |
| Your opponent plays (when it is your turn) | 🎲 "Your turn in Oware" (one per table, replaced by the newest) |
| A game ends or your opponent resigns | 🏆 / 🎲 result |
| Someone hypes or encourages you on a post, comment or game | 🙌 / 🌸 anonymous; several in a row become "3 people hyped you up" |
| The head developer announces an update | 📣 banner at the top until dismissed, plus an entry in the list |

The bell is in the top bar (web) and the app bar (Android). Settings (⚙ in the panel) switch each kind on or off and turn on **device alerts** (browser or phone notification while the site/app is open in the background).

Not included: alerts while the app is completely closed. That needs Firebase push (FCM) and a Firebase project; ask if you want it added.

## 📣 Head developer: sending an update notice
1. Run `forum-notifications.sql` once in Supabase (SQL Editor). It is also in the Developer panel SQL list.
2. Developer tab > "Notify everyone about an update": title, message, type, version, date and time, **Send**. "Retract" removes it for everyone.
3. Only `profiles.is_head_developer = true` can post or retract. This is checked in the database, not only in the page.

## 🛡 Updates never touch the Dock
* The Dock is saved only on the device (encrypted). No update, server or notification reads or changes it.
* `update-guard.js` keeps a safety copy of the encrypted Dock whenever `YL_APP_VERSION` (in `version.js`) changes. The last 3 are kept and can be restored from 🔔 > "Update safety".
* An old cached copy of the site cannot open a Dock saved by a newer version.
* Scripts and pages are served with `Cache-Control: no-cache`, so old and new files never mix.
* Release routine: change `version.js`, deploy. See `UPDATING.md` in the Android project for the signing key that keeps the app updatable.

Files: `notify.js`, `notify.css`, `update-guard.js`, `version.js`, `forum-notifications.sql`; hooks in `server.js` (`/api/notifications`), `social.js`, `dock.js`, `index.html`.
