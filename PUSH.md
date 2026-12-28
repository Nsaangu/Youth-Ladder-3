# Push notifications (they arrive even when the site or app is closed)

## What people get
| Where | How it arrives |
|---|---|
| Computer or Android phone, in a browser | Web Push: a normal system notification, even with the browser tab closed (the browser must be running) |
| iPhone / iPad (iOS 16.4 or newer) | Web Push, after "Share > Add to Home Screen" and opening the site from that icon |
| The Android app | Firebase (FCM) push, even when the app is closed |
Events: someone joins or plays in your game, someone cheers you on, a developer notice, and (moderators only) a new post to review.
Each person switches it on for each device in **🔔 > ⚙ > Push notifications**, and picks which kinds they want. It also still works as before inside the site.

## Privacy design
* **Messages are generic.** A push never contains post text, game moves or names. Web Push is end-to-end encrypted to the browser. Firebase text passes through Google readable, so it only ever says the category or "New notification".
* **Discreet is ON by default:** every push says just "New notification", so a lock screen reveals nothing.
* **Stored in the database:** only a device's push address (a web address or token), its encryption keys, and which categories are wanted. No message text. Nobody can read that table directly; people manage their own entry through `push_subscribe`, `push_unsubscribe` and `push_set_cats`.
* **Cleaned up:** switching push off, logging out, deleting the account, or a dead address (the push service answers "gone") all delete the entry. At most 6 devices per person.
* **The website server has no database master key.** It looks up push addresses with `push_targets()`, which only works with a secret (`PUSH_SERVER_SECRET`) and returns only the people named for one event. If the server were broken into, an attacker could send generic pushes to people who turned push on. They would not get any messages, posts or accounts through this.
* **What the push companies see:** Google, Apple or Mozilla (depending on the browser) see that a device received a message and when, not what was in it.
* The service worker (`sw.js`) only shows notifications and opens the site when tapped. It has no caching and does not touch requests, so updates and the Dock are not affected.

## Setup (one time)
1. **Database:** Supabase > SQL Editor: run `forum-push.sql`. Also Database > Extensions: make sure **pg_net** is on (the file tries to turn it on). Triggers are created for cheers, developer notices and moderator alerts if those tables exist (`forum-hype.sql`, `forum-notifications.sql`, `forum-mod-alerts.sql`).
2. **Settings on your host (Vercel > Project > Settings > Environment Variables):**
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (put your real contact email: `mailto:you@yourdomain`), `PUSH_SERVER_SECRET`. The values are in `PUSH-SETTINGS-PRIVATE.txt` (delivered separately) or make fresh ones with `npm install && npm run push:keys`. Redeploy afterwards.
3. **Tell the database the secret and the address:** run the two-line SQL from `PUSH-SETTINGS-PRIVATE.txt` (it fills `push_config`, using your real site address).
4. **Try it:** open the site in Chrome on a computer, log in, 🔔 > ⚙ > "Turn on push on this device". Close the tab. From a second account, join one of your game tables. A notification should appear.
5. **Android app:** needs Firebase (free):
   a. console.firebase.google.com > Add project > Add app > Android, package name `zm.youthladder.app`. Download `google-services.json`.
   b. GitHub (for the APK builder): add a secret `GOOGLE_SERVICES_JSON_BASE64` with the output of `base64 -w0 google-services.json`. (Android Studio users: put the file in `android/app/`.)
   c. Firebase > Project settings > Service accounts > Generate new private key. On your host add the setting `FIREBASE_SERVICE_ACCOUNT_BASE64` = `base64 -w0 thatfile.json`. Redeploy.
   d. Rebuild the APK. The build prints "push notifications are switched on in the app". Without the Firebase file the app is built without push on purpose (so it cannot crash).
6. **iPhone:** nothing to set up, but people must Add to Home Screen first. The screen tells them.

## If it does not work
| Symptom | Likely cause |
|---|---|
| No "Push notifications" section in the settings | The 4 settings or the SQL are not set yet (`/api/push/config` must say `"enabled":true`) |
| "Notifications are blocked" | The person denied the permission: browser/phone settings > this site > allow |
| "This browser blocked push" | Some privacy browsers (Brave by default) switch the push service off |
| Turned on but nothing arrives | Step 3 not done (`push_config`), or `pg_net` is off (cheers, notices and moderator alerts need it; game pushes do not) |
| iPhone: no section | Not opened from the Home Screen icon, or iOS older than 16.4 |
| Android app: no section | APK built without `google-services.json` or without `FIREBASE_SERVICE_ACCOUNT_BASE64` set |
| Late or missing on some phones | Battery savers on some phones (Xiaomi, Tecno, Infinix and others) stop apps in the background. Allow the app to run in the background |

## Honest limits
* Push is "best effort": phones and push companies may delay or drop messages. The 🔔 list in the site is always the full record.
* Two game pushes within 20 seconds become one; cheers within 45 seconds become one.
* Dead or blocked devices are cleaned up automatically after the push service reports them gone.
* Not tested on real phones from this environment. Tested: the encrypted Web Push (decrypted like a browser would), the VAPID signature, Firebase login and message format, discreet mode, throttling, clean-up of dead addresses, hook security, the service worker, the switch-on and switch-off flows, and the SQL syntax.

Files: `push-server.js`, `public/sw.js`, `public/push.js`, `public/manifest.webmanifest`, icons, `forum-push.sql`, `tools/make-push-keys.js`; hooks in `server.js` and `public/notify.js`.
