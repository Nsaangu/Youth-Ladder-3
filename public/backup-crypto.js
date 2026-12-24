// ============================================================
// Youth Ladder Zambia: backup-crypto.js
// The sealed-file format for cloud backups of the private Dock. Nothing here talks to any server.
//
// WHAT IT PROTECTS: a backup file that can sit in iCloud Drive, OneDrive or Google Drive without the
// provider (or anyone who gets into it) being able to read it, or even tell what kind of file it is.
//
// DESIGN (only standard Web Crypto primitives, no home-made ciphers):
//  * Recovery key: 256 random bits from the device's secure random generator, written as 24 words
//    (BIP39 word list, with a built-in check word). It is never sent anywhere.
//  * Each backup uses a fresh random 32-byte salt and 12-byte nonce.
//      encKey    = HKDF-SHA-256(recoveryKey, salt, "enc")    -> AES-256-GCM key
//      commitKey = HKDF-SHA-256(recoveryKey, salt, "commit") -> HMAC-SHA-256 key
//      file      = salt(32) | nonce(12) | HMAC(commitKey, salt|nonce) (32) | AES-256-GCM ciphertext+tag
//    The HMAC ties the file to exactly one key (so a file cannot be made to open under two keys).
//  * The file has NO magic bytes, NO version byte, NO text: every byte is random-looking. The format
//    version and a "this is mine" marker live INSIDE the encrypted part.
//  * The secret inside is the Dock's own already-encrypted blob (encrypted with the passcode), so the
//    data is encrypted twice with two unrelated keys. Backing up never needs the Dock to be decrypted.
//  * Size hiding: the inside is padded with random bytes using the Padme scheme, with a 128 KiB minimum,
//    so a small Dock and a medium Dock give the same file size and big ones reveal very little.
//  * 256-bit key + AES-256 means even a future quantum computer (Grover) leaves about 128-bit security.
// What the cloud company can still see: that some file of random bytes exists in the account, its
// (rounded) size, and when it was saved. It cannot see the name of the app, the type or the contents.
// Exposes: window.ylBackupCrypto  (and module.exports when run in Node, for the tests)
// ============================================================
(function (root) {
  "use strict";
  const S = () => (root.crypto && root.crypto.subtle) || (typeof require === "function" ? require("node:crypto").webcrypto.subtle : null);
  // the secure random generator hands out at most 65,536 bytes per call, so fill big buffers in pieces
  const rnd = (n) => {
    const g = root.crypto || require("node:crypto").webcrypto, a = new Uint8Array(n);
    for (let i = 0; i < n; i += 65536) g.getRandomValues(a.subarray(i, Math.min(n, i + 65536)));
    return a;
  };
  const te = new TextEncoder(), td = new TextDecoder();
  const WORDS = root.YL_BIP39_WORDS;                      // loaded from vendor/bip39-english.js (the tests set it up in Node)

  const SALT = 32, NONCE = 12, COMMIT = 32, TAG = 16, MIN_PLAIN = 131072, MAX_INNER = 4300000;
  const MAGIC = te.encode("YLZBKP01");                   // lives only inside the encrypted part
  const HEADER = 8 + 1 + 8 + 4;                          // magic, version, time, length

  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  const eq = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };

  // ---------- recovery key <-> 24 words ----------
  async function sha256(bytes) { return new Uint8Array(await S().digest("SHA-256", bytes)); }
  async function entropyToWords(ent) {
    if (!(ent instanceof Uint8Array) || ent.length !== 32) throw new Error("recovery key must be 32 bytes");
    const h = await sha256(ent);
    const bits = [...ent, h[0]].map((b) => b.toString(2).padStart(8, "0")).join("");     // 256 + 8 check bits
    const out = [];
    for (let i = 0; i < 24; i++) out.push(WORDS[parseInt(bits.slice(i * 11, i * 11 + 11), 2)]);
    return out;
  }
  // returns { ok:true, entropy } or { ok:false, reason, index }
  async function wordsToEntropy(list) {
    const words = list.map((w) => String(w || "").trim().toLowerCase());
    if (words.length !== 24) return { ok: false, reason: "count" };
    let bits = "";
    for (let i = 0; i < 24; i++) {
      let idx = WORDS.indexOf(words[i]);
      if (idx < 0 && words[i].length >= 4) { const m = WORDS.filter((w) => w.startsWith(words[i].slice(0, 4))); if (m.length === 1 && m[0].startsWith(words[i])) idx = WORDS.indexOf(m[0]); }
      if (idx < 0) return { ok: false, reason: "word", index: i };
      bits += idx.toString(2).padStart(11, "0");
    }
    const ent = new Uint8Array(32);
    for (let i = 0; i < 32; i++) ent[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
    const check = parseInt(bits.slice(256, 264), 2);
    if ((await sha256(ent))[0] !== check) return { ok: false, reason: "checksum" };
    return { ok: true, entropy: ent };
  }
  async function newRecoveryKey() { const entropy = rnd(32); return { entropy, words: await entropyToWords(entropy) }; }

  // ---------- padding (Padme: leaks almost nothing about the length, costs at most ~12%) ----------
  function padme(L) {
    if (L < 2) return L;
    const E = Math.floor(Math.log2(L)), S = Math.floor(Math.log2(E)) + 1, z = 2 ** (E - S);
    return Math.ceil(L / z) * z;
  }
  const paddedSize = (innerLen) => Math.max(MIN_PLAIN, padme(HEADER + innerLen));

  // ---------- keys ----------
  async function keys(entropy, salt) {
    const base = await S().importKey("raw", entropy, "HKDF", false, ["deriveBits"]);
    const bits = (info) => S().deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: te.encode(info) }, base, 256);
    const enc = await S().importKey("raw", await bits("ylz/cloud-backup/enc/v1"), "AES-GCM", false, ["encrypt", "decrypt"]);
    const com = await S().importKey("raw", await bits("ylz/cloud-backup/commit/v1"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return { enc, com };
  }

  // ---------- seal / open ----------
  // innerText: the Dock's encrypted blob as a string. Returns the file bytes.
  async function seal(entropy, innerText, when) {
    const inner = te.encode(String(innerText));
    if (inner.length < 2 || inner.length > MAX_INNER) throw new Error("the Dock is too large or empty to back up");
    const total = paddedSize(inner.length);
    const plain = rnd(total);                                   // random padding everywhere, then the real parts on top
    plain.set(MAGIC, 0); plain[8] = 1;
    new DataView(plain.buffer).setBigUint64(9, BigInt(when || Date.now()));
    new DataView(plain.buffer).setUint32(17, inner.length);
    plain.set(inner, HEADER);
    const salt = rnd(SALT), nonce = rnd(NONCE), k = await keys(entropy, salt);
    const commit = new Uint8Array(await S().sign("HMAC", k.com, cat(salt, nonce)));
    const ct = new Uint8Array(await S().encrypt({ name: "AES-GCM", iv: nonce }, k.enc, plain));
    return cat(salt, nonce, commit, ct);
  }
  // Returns { ok:true, inner, madeAt } or { ok:false } (the same answer for a wrong key, a damaged file or a file that is not ours).
  async function open(entropy, bytes) {
    try {
      if (!(bytes instanceof Uint8Array) || bytes.length < SALT + NONCE + COMMIT + TAG + MIN_PLAIN || bytes.length > MAX_INNER * 1.3 + 400000) return { ok: false };
      const salt = bytes.subarray(0, SALT), nonce = bytes.subarray(SALT, SALT + NONCE), commit = bytes.subarray(SALT + NONCE, SALT + NONCE + COMMIT), ct = bytes.subarray(SALT + NONCE + COMMIT);
      const k = await keys(entropy, salt);
      const want = new Uint8Array(await S().sign("HMAC", k.com, cat(salt, nonce)));
      if (!eq(want, commit)) return { ok: false };
      const plain = new Uint8Array(await S().decrypt({ name: "AES-GCM", iv: nonce }, k.enc, ct));
      if (!eq(plain.subarray(0, 8), MAGIC) || plain[8] !== 1) return { ok: false };
      const dv = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
      const len = dv.getUint32(17), madeAt = Number(dv.getBigUint64(9));
      if (len < 2 || HEADER + len > plain.length) return { ok: false };
      return { ok: true, inner: td.decode(plain.subarray(HEADER, HEADER + len)), madeAt };
    } catch { return { ok: false }; }
  }

  // ---------- safety-net pieces: split the recovery key so that ANY 2 pieces rebuild it (Shamir, threshold 2) ----------
  // Each piece on its own is perfectly random: it gives an attacker no information at all about the key.
  // So one piece can sit in an email, one in a chat app, one on paper, and no single company or account can open the backup.
  // Maths: for every byte s of the key a random byte a is drawn and piece x holds  y = s + a*x  (in GF(256), the AES field).
  // Any two pieces give the line back:  a = (y1+y2)/(x1+x2),  s = y1 + a*x1.
  // A piece is written as 25 words: 256 bits of y + 3 bits for the piece number x + 16 check bits  = 275 bits = 25 x 11.
  const gmul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = (a << 1) ^ (a & 0x80 ? 0x11b : 0); a &= 0xff; b >>= 1; } return r; };
  const ginv = (a) => { let r = 1; for (let i = 0; i < 254; i++) r = gmul(r, a); return r; };      // a^254 = a^-1 in GF(256)
  async function splitKey(entropy, n) {
    if (!(entropy instanceof Uint8Array) || entropy.length !== 32) throw new Error("recovery key must be 32 bytes");
    if (n !== 2 && n !== 3) throw new Error("pieces: 2 or 3");
    const a = rnd(32), out = [];
    for (let x = 1; x <= n; x++) { const y = new Uint8Array(32); for (let i = 0; i < 32; i++) y[i] = entropy[i] ^ gmul(a[i], x); out.push({ x, y }); }
    a.fill(0); return out;
  }
  async function shareCheck(x, y) { return (await sha256(cat(te.encode("ylz-share"), Uint8Array.of(x), y))).subarray(0, 2); }
  async function shareToWords(sh) {
    const chk = await shareCheck(sh.x, sh.y);
    const bits = [...sh.y].map((b) => b.toString(2).padStart(8, "0")).join("") + sh.x.toString(2).padStart(3, "0") + [...chk].map((b) => b.toString(2).padStart(8, "0")).join("");
    const out = []; for (let i = 0; i < 25; i++) out.push(WORDS[parseInt(bits.slice(i * 11, i * 11 + 11), 2)]);
    return out;
  }
  async function wordsToShare(list) {
    const words = list.map((w) => String(w || "").trim().toLowerCase());
    if (words.length !== 25) return { ok: false, reason: "count" };
    let bits = "";
    for (let i = 0; i < 25; i++) {
      let idx = WORDS.indexOf(words[i]);
      if (idx < 0 && words[i].length >= 4) { const m = WORDS.filter((w) => w.startsWith(words[i].slice(0, 4))); if (m.length === 1 && m[0].startsWith(words[i])) idx = WORDS.indexOf(m[0]); }
      if (idx < 0) return { ok: false, reason: "word", index: i };
      bits += idx.toString(2).padStart(11, "0");
    }
    const y = new Uint8Array(32); for (let i = 0; i < 32; i++) y[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
    const x = parseInt(bits.slice(256, 259), 2), chk = [parseInt(bits.slice(259, 267), 2), parseInt(bits.slice(267, 275), 2)];
    if (x < 1 || x > 7) return { ok: false, reason: "checksum" };
    const want = await shareCheck(x, y);
    if (want[0] !== chk[0] || want[1] !== chk[1]) return { ok: false, reason: "checksum" };
    return { ok: true, share: { x, y } };
  }
  function combineShares(a, b) {
    if (!a || !b || a.x === b.x || a.x < 1 || b.x < 1) return null;
    const inv = ginv(a.x ^ b.x), s = new Uint8Array(32);
    for (let i = 0; i < 32; i++) { const slope = gmul(a.y[i] ^ b.y[i], inv); s[i] = a.y[i] ^ gmul(slope, a.x); }
    return s;
  }

  const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  // a plain random name, so the file name says nothing about the app or the contents
  const randomFileName = () => hex(rnd(8)) + ".bin";
  async function fingerprint(text) { return hex((await sha256(te.encode(String(text)))).subarray(0, 8)); }

  const api = { splitKey, shareToWords, wordsToShare, combineShares, newRecoveryKey, entropyToWords, wordsToEntropy, seal, open, padme, paddedSize, randomFileName, fingerprint, WORDS: () => WORDS, MIN_PLAIN, OVERHEAD: SALT + NONCE + COMMIT + TAG };
  root.ylBackupCrypto = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
