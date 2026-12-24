# Encrypted cloud backup of the private Dock

For people who want to keep their Dock after a browser wipe, a lost phone, or to open it on another device, without trusting any company with it.

## Using it
**My Dock > ☁ Cloud backup.**
1. *Set up:* the app creates a random 256-bit key and shows it as **24 words**. Write them on paper (not in photos, notes or the same cloud account). It asks you to re-type 3 of them to prove you wrote them down correctly.
2. *Back up:* the app makes one file of random-looking bytes and hands it to your device's own **Save / Share** menu. Choose iCloud Drive, OneDrive or Google Drive (on a computer: pick your synced folder). No sign-in happens in this app.
3. *Check:* "Check a backup file" opens the file with your words and tells you it is good, without changing anything.
4. *Restore (new phone, wiped browser):* on the "create your Dock" or unlock screen, tap **Restore from an encrypted cloud backup**, choose the file from your cloud, type the 24 words, then your usual Dock passcode.

## What the cloud company can see
A file of random bytes with a random name (like `3fa9c10be2d47a65.bin`), its rounded size, and when it was saved. **Not** the app name, file type, any readable text, or the contents.

## How it is built (standard parts only, nothing home-made)
* Two independent locks. The Dock is already encrypted with the passcode (PBKDF2-SHA256 600,000 rounds + AES-256-GCM). The backup wraps that **already-encrypted** text in a second AES-256-GCM lock. The backup code never sees your Dock's readable data.
* Key: 256 random bits from the device's secure random generator, written as 24 BIP39 words (with a check word that catches typing mistakes). It is never sent anywhere. Because it is random and 256 bits long, it cannot be guessed or "cracked": there is no weak password to attack. Even a future quantum computer leaves about 128-bit strength.
* Every backup uses a fresh random salt and nonce, and a fresh key derived with HKDF-SHA-256. File layout: `salt(32) | nonce(12) | key-commitment(32) | AES-256-GCM(ciphertext + tag)`.
* **No identifying bytes:** there is no magic number, version byte or text in the file. The format marker is inside the encrypted part. In tests, 40 backups of the same Dock had no byte position in common and the bytes pass randomness checks.
* **Size hiding:** the inside is padded with random bytes (Padme scheme, minimum 128 KiB, under 12% extra), so a nearly empty Dock and a medium one give files of the same size.
* A wrong phrase, a damaged file and a file that is not a backup all give the same answer. Any changed bit makes the file refuse to open.
* The phrase can be kept **inside the Dock** (locked by the Dock passcode) so backups take one tap, or not kept at all (you type it each time). It is never stored anywhere else.
* The Android app also blocks screenshots, screen recording and the recent-apps preview (`MainActivity.java`).

## Why there is no "connect Google Drive / OneDrive / iCloud" button
It was considered and deliberately left out, because it would weaken privacy:
* Connecting an account means OAuth sign-in, which tells Google or Microsoft that **this person uses this app** (a youth support service) and keeps access tokens in the browser. A saved file with a random name tells them nothing.
* It needs provider scripts or API keys in the page, next to the Dock passcode box. The Security Review removed that kind of third-party code.
* iCloud has no usable web API for apps like this.
The Save/Share route reaches all three, plus USB sticks and any other cloud, with none of those costs.

## "What if people forget the 24 words?" (what was built, and what was refused)
Built (all on the device, nothing sent anywhere):
* A **60-day reminder** in the 🔔 list, and a **"Check my words"** button that asks for 3 random words from the paper. "Check a backup file" also counts.
* **"Email myself a reminder (no secrets)"**: opens the person's email app with a note saying only the backup file name, which cloud, and where the paper is kept ("blue tin in the wardrobe"). The subject is just "Note to self". The screen refuses to continue if the text looks like the recovery words.
* Plain advice on safe places for the paper (two copies in two places, or an end-to-end-encrypted password manager; never email, photos, notes or cloud documents).

Refused: **emailing the 24 words.** Mail companies keep every message in readable form, mailboxes get broken into, and attackers and malware search mail for recovery phrases because 24 words from this list are easy to recognise ("no context" does not hide them). If the mailbox and the cloud are the same company (Gmail + Google Drive, Outlook + OneDrive), that company would hold both the lock and the key, which undoes the whole design. If our server sent the email, we would see the words too.

**Passkeys, fingerprint and face scan** (not built yet; possible as an optional extra):
* A fingerprint or face is not a secret that can be used as a key: websites cannot read it, and it cannot be changed if copied. What it can do is unlock a key stored in the phone's secure chip. That is what a passkey does.
* A passkey can give the app a secret (WebAuthn "PRF") that could wrap the recovery key, so restoring on a new phone would need only the file and a fingerprint. But: support differs between browsers and phones; a passkey belongs to one website address, so it would not work in the Android app and would be lost if the site address ever changed; and it moves trust to whoever keeps the passkey (Apple, Google, Microsoft or a password manager) and to the person's account with them. If that account is lost, so is the backup.
* So passkeys could be an extra "easy unlock" next to the 24 words, never a replacement. It needs testing on real phones, which could not be done here.

## Safety-net pieces (built): "half by email, half by chat" done safely
**My Dock > ☁ Cloud backup > Add a safety net.** The recovery key is split into **3 pieces of 25 words, and any 2 rebuild it** (or **2 pieces that are both needed**, if the person prefers the strictest option). The original 24 words keep working too.
* **One piece alone is useless.** It is perfectly random, so it gives no information about the key to a mail company, a chat app, a phone company or anyone who breaks into one account. (Shamir secret sharing over GF(256), threshold 2; tested: every pair rebuilds the key, a single piece looks uniformly random even for an all-zero key.) This is why plain "first 12 words / last 12 words" halves are NOT used: each of those would hand over half the key.
* **Sent by the person's own apps, never by us.** Buttons open the email app, Telegram, WhatsApp or the text-message app with the piece already typed in, to be sent to themselves or a trusted person from their own accounts, plus Copy and "Show piece" for paper. A bot or our server would see the pieces, so there is no bot.
* **Restore with any two pieces**: on the words screen choose "Two safety-net pieces", type two different pieces, then the file opens exactly as with the 24 words. Pieces that do not fit give the same generic failure.
* **Why 2 of 3 and not 2 of 2:** with 2-of-2, losing either channel (a deleted chat, a closed email account) loses the backup forever. With 2-of-3 one piece can be lost and nothing is lost. That is the real answer to "make sure they never forget".
* **Best practice shown in the app:** never put two pieces in the same account or company; ideally one on paper, one in an app, one with someone trusted.

Honest notes on the channels (what each company can see of a piece):
| Channel | Readable by | Main risk |
|---|---|---|
| Paper | nobody | lost, burnt, found |
| Signal "Note to Self" | nobody | phone lost with no backup |
| WhatsApp | not readable in transit; chat backups in Google Drive / iCloud are **not** encrypted unless the person turned on encrypted backup | backup in the same cloud as the file |
| Telegram (normal chats) | Telegram (cloud chats are not end-to-end encrypted) | the company, or a hacked account |
| Email | the mail company | hacked mailbox |
| Text message | phone companies | SIM swap (which can also take over email) |
Because every piece alone is useless, a single failure above does not open the backup. What it does NOT protect against: someone who controls the person's phone with all the apps logged in (they could collect two pieces), or an adversary able to reach two of the companies at once.
* The links (`tg://`, `wa.me`, `sms:`) depend on the apps installed and could not be tried on real phones here. Copy always works.
* Pieces belong to ONE recovery key. After "Make a new recovery phrase", old pieces are useless: make new ones and write the date beside each.

## Limits you should know about (honest list)
* **Lose the 24 words = the backup can never be opened.** There is no reset and no copy with us. Also keep your Dock passcode: the backup still needs it.
* Do not store the words in the same cloud account as the file; that undoes the protection.
* A backup is a snapshot. Deleting something later in the Dock does not remove it from older backup files. Delete old files when you do not need them. After changing the Dock passcode, make a new backup (old backups need the old passcode).
* The cloud company can still see that a file exists, roughly when, and how often you save one.
* Someone who has your unlocked phone, or malware on it, can see what you see. A phrase shown on screen can be photographed.
* **This code has not had an independent security audit.** It uses only the browser's standard cryptography (Web Crypto), and its tests include the official BIP39 test vectors, tampering, wrong keys and randomness checks. For people whose safety depends on it, an audit by a professional cryptographer is recommended before promoting it as life-critical.

Files: `public/backup-crypto.js` (the format and the piece splitting), `public/cloud-backup.js` (screens), `public/cloud-backup.css`, `public/vendor/bip39-english.js` (word list), hooks in `public/dock.js` and `public/update-guard.js`.
