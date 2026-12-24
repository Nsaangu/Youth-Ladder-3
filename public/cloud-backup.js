// ============================================================
// Youth Ladder Zambia: cloud-backup.js
// Screens for the encrypted cloud backup of the private Dock (the crypto is in backup-crypto.js).
//
// PRIVACY RULES THIS FILE FOLLOWS
//  * No cloud account is connected. No sign-in, no tokens, no provider scripts, no provider API.
//    The finished file is handed to the device's own "Save / Share" menu (iCloud Drive, OneDrive,
//    Google Drive or anything else) or saved to a folder the person picks. The provider only ever
//    receives a file of random bytes with a random name.
//  * The recovery phrase (24 words) is shown once, never sent anywhere, never logged, never written
//    to this device in the clear. If the person chooses "remember it", it is stored INSIDE the Dock
//    (encrypted by the Dock passcode, same as everything else there).
//  * Only the Dock's already-encrypted text is ever backed up; the Dock is not decrypted for this.
//  * Wrong phrase, damaged file and "not our file" all give the same answer.
// Exposes: window.ylCloudBackup = { open, openRestore }
// ============================================================
(() => {
  "use strict";

  const C = () => window.ylBackupCrypto;
  const D = () => window.dockApi;
  const META = "ylz-cloud-bk-meta";                // { at, fp, size, name }: time and a fingerprint of the ENCRYPTED text, nothing readable
  const EXT = "backupkey";                         // lives inside the Dock: { v:1, words:"w1 w2 ... w24" }
  const MAX_FILE = 6 * 1024 * 1024;

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }
  const btn = (cls, text, fn, aria) => { const b = el("button", cls, text); b.type = "button"; if (aria) b.setAttribute("aria-label", aria); if (fn) b.addEventListener("click", fn); return b; };
  const p = (text, cls) => el("p", cls || "ylcb-p", text);
  const when = (t) => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.round(n / 1024) + " KB");
  const meta = () => { try { return JSON.parse(localStorage.getItem(META)); } catch { return null; } };
  const setMeta = (m) => { try { localStorage.setItem(META, JSON.stringify(m)); } catch { /* ignore */ } };
  const CHECKED = "ylz-cloud-bk-checked", REMINDED = "ylz-cloud-bk-reminded";
  const DAY = 86400000, CHECK_EVERY = 60 * DAY;
  const num = (k) => { try { return Number(localStorage.getItem(k)) || 0; } catch { return 0; } };
  const stamp = (k) => { try { localStorage.setItem(k, String(Date.now())); } catch { /* ignore */ } };
  const savedWords = () => { try { const v = D()?.ext?.read(EXT); return v && typeof v.words === "string" && v.words.split(" ").length === 24 ? v.words.split(" ") : null; } catch { return null; } };
  const dockOpen = () => !!D()?.ext?.isOpen?.();

  // ---------- modal ----------
  let modal = null, opener = null, wipe = [];
  function show(titleText, ...content) {
    if (!modal) {
      opener = document.activeElement;
      const back = el("div", "ylcb-back"), dlg = el("div", "ylcb-dialog");
      dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-modal", "true"); dlg.setAttribute("aria-labelledby", "ylcb-h"); dlg.tabIndex = -1;
      back.append(dlg); document.body.append(back);
      back.addEventListener("click", (e) => { if (e.target === back) close(); });
      document.addEventListener("keydown", onKey, true);
      modal = { back, dlg };
    }
    modal.dlg.replaceChildren();
    const h = el("h2", "ylcb-h", titleText); h.id = "ylcb-h";
    modal.dlg.append(el("div", "ylcb-head", h, btn("ylcb-x", "✕", close, "Close")), ...content);
    modal.dlg.scrollTop = 0; modal.dlg.focus();
    return modal.dlg;
  }
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  function close() {
    for (const f of wipe.splice(0)) { try { f(); } catch { /* ignore */ } }       // forget words and files held in memory
    if (!modal) return;
    document.removeEventListener("keydown", onKey, true);
    modal.back.remove(); modal = null; opener?.focus?.();
  }
  const status = () => { const s = el("p", "ylcb-status"); s.setAttribute("role", "status"); s.setAttribute("aria-live", "polite"); return s; };

  // ---------- the 24 word boxes ----------
  // mode "enter": 24 boxes the person fills in. Returns { node, words(), focus() }.
  function wordGrid(positions, count) {
    const words = C().WORDS(), valid = (w) => { w = w.trim().toLowerCase(); return words.includes(w) || (w.length >= 4 && words.filter((x) => x.startsWith(w.slice(0, 4))).length === 1 && words.some((x) => x.startsWith(w))); };
    const grid = el("div", "ylcb-grid"), inputs = [];
    const idxs = positions || Array.from({ length: count || 24 }, (_, i) => i);
    for (const i of idxs) {
      const cell = el("label", "ylcb-cell"), num = el("span", "ylcb-num", String(i + 1));
      const inp = el("input", "ylcb-word"); inp.type = "password";
      inp.setAttribute("autocomplete", "off"); inp.setAttribute("autocapitalize", "none"); inp.setAttribute("autocorrect", "off"); inp.setAttribute("spellcheck", "false"); inp.setAttribute("aria-label", `Word number ${i + 1}`);
      inp.name = "w" + Math.random().toString(36).slice(2);
      inp.addEventListener("input", () => {
        // pasting the whole phrase into any box fills the rest
        const parts = inp.value.trim().split(/[\s,]+/).filter(Boolean);
        if (parts.length > 1) { const at = inputs.indexOf(inp); parts.forEach((w, k) => { if (inputs[at + k]) inputs[at + k].value = w; }); inputs.forEach(mark); inputs[Math.min(inputs.length - 1, at + parts.length)].focus(); return; }
        mark(inp);
        if (/\s$/.test(inp.value)) { inp.value = inp.value.trim(); inputs[inputs.indexOf(inp) + 1]?.focus(); }
      });
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); inputs[inputs.indexOf(inp) + 1]?.focus(); } });
      inp.addEventListener("blur", () => mark(inp));
      const mark = (x) => { const v = x.value.trim(); x.parentNode.classList.toggle("is-ok", !!v && valid(v)); x.parentNode.classList.toggle("is-bad", !!v && !valid(v)); };
      cell.append(num, inp); grid.append(cell); inputs.push(inp);
    }
    const toggle = btn("ylcb-btn", "Show words", () => { const t = inputs[0].type === "password"; inputs.forEach((x) => { x.type = t ? "text" : "password"; }); toggle.textContent = t ? "Hide words" : "Show words"; });
    const node = el("div", "", grid, el("div", "ylcb-row", toggle));
    wipe.push(() => inputs.forEach((x) => { x.value = ""; }));
    return { node, inputs, values: () => inputs.map((x) => x.value), focus: () => inputs[0].focus() };
  }
  async function readPhrase(g) {
    const r = await C().wordsToEntropy(g.values());
    if (r.ok) return { ok: true, entropy: r.entropy };
    const msg = r.reason === "word" ? `Word number ${r.index + 1} is not one of the recovery words. Check the spelling.`
      : r.reason === "checksum" ? "The 24 words are all real words, but not in a valid combination. Check the order and look for a word that is slightly wrong."
        : "Please fill in all 24 words.";
    return { ok: false, msg };
  }

  // ---------- handing the file to the device ----------
  const bytesToBase64 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const mkFile = (bytes, name) => new File([bytes], name, { type: "application/octet-stream" });
  const caps = () => {
    const P = window.Capacitor?.Plugins;
    const app = !!(P?.Filesystem && P?.Share);
    let share = false;
    try { share = !!(navigator.canShare && navigator.canShare({ files: [mkFile(new Uint8Array(1), "x.bin")] })); } catch { /* no */ }
    return { app, share, picker: typeof window.showSaveFilePicker === "function" };
  };
  async function viaShare(bytes, name) {
    const P = window.Capacitor?.Plugins;
    if (P?.Filesystem && P?.Share) {
      try { const l = await P.Filesystem.readdir({ path: "", directory: "CACHE" }); for (const f of l.files || []) if (/^[0-9a-f]{16}\.bin$/.test(f.name || f)) await P.Filesystem.deleteFile({ path: f.name || f, directory: "CACHE" }); } catch { /* nothing to clean */ }
      await P.Filesystem.writeFile({ path: name, data: bytesToBase64(bytes), directory: "CACHE" });
      const { uri } = await P.Filesystem.getUri({ path: name, directory: "CACHE" });
      await P.Share.share({ title: "Encrypted backup", files: [uri], dialogTitle: "Save to your cloud" });
      return true;
    }
    await navigator.share({ files: [mkFile(bytes, name)], title: "Encrypted backup" });
    return true;
  }
  async function viaPicker(bytes, name) {
    const h = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: "Encrypted file", accept: { "application/octet-stream": [".bin"] } }] });
    const w = await h.createWritable(); await w.write(bytes); await w.close(); return true;
  }
  function viaDownload(bytes, name) {
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const a = el("a"); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000); return true;
  }

  // ---------- "note to self": WHERE things are, never the words ----------
  // The 24 words must never go through email: mail companies keep and scan mail, and 24 words from this list are easy to recognise.
  // This note holds only the file name, the date, the cloud used and a hint about where the paper is kept.
  function looksLikeWords(text) {
    const toks = String(text).toLowerCase().split(/[^a-z]+/).filter(Boolean), list = C().WORDS();
    let run = 0, best = 0; for (const t of toks) { if (list.includes(t)) { run++; best = Math.max(best, run); } else run = 0; }
    if (best >= 6) return true;
    const real = savedWords(); if (real) { const mine = new Set(real); if (new Set(toks.filter((t) => mine.has(t))).size >= 3) return true; }
    return false;
  }
  function noteScreen(back) {
    const m = meta(), msg = status();
    const place = el("input", "ylcb-text"); place.type = "text"; place.maxLength = 60; place.placeholder = "e.g. OneDrive, Google Drive, iCloud"; place.setAttribute("aria-label", "Which cloud did you save the file to");
    const hint = el("input", "ylcb-text"); hint.type = "text"; hint.maxLength = 120; hint.placeholder = "e.g. blue tin in my wardrobe (do NOT type the words)"; hint.setAttribute("aria-label", "Where is your paper copy kept");
    const go = btn("ylcb-btn primary", "Open my email app", () => {
      if (looksLikeWords(place.value) || looksLikeWords(hint.value)) { msg.textContent = "That looks like your recovery words. Please do not put them in an email. Describe where the paper is instead."; return; }
      const body = ["Reminder for myself", "", `Backup file name: ${m?.name || "(make a backup first)"}`, `Saved on: ${m ? when(m.at) : "-"}`, `Saved in: ${place.value.trim() || "-"}`, `Paper copy is kept: ${hint.value.trim() || "-"}`, "", "The recovery words are NOT in this email and must never be."].join("\n");
      const a = el("a"); a.href = "mailto:?subject=" + encodeURIComponent("Note to self") + "&body=" + encodeURIComponent(body);
      document.body.append(a); a.click(); a.remove();
    });
    show("Email myself a reminder",
      p("This opens your email app with a note that says WHERE things are: the file name, which cloud, and where your paper is. It never contains the 24 words, and the subject does not mention this app."),
      el("label", "ylcb-lab", el("span", "", "Which cloud did you use?"), place), el("label", "ylcb-lab", el("span", "", "Where is your paper copy?"), hint), msg,
      el("div", "ylcb-row", go, btn("ylcb-btn", "Back", back || close)));
  }

  // ---------- do you still have your words? ----------
  function memoryTest(then) {
    const words = savedWords();
    if (!words) return;
    const pos = []; while (pos.length < 3) { const r = crypto.getRandomValues(new Uint32Array(1))[0] % 24; if (!pos.includes(r)) pos.push(r); }
    pos.sort((a, b) => a - b);
    const g = wordGrid(pos), msg = status();
    const norm = (x) => String(x || "").trim().toLowerCase();
    show("Do you still have your 24 words?", p(`Look at your paper (not the screen) and type word numbers ${pos.map((x) => x + 1).join(", ")}. This keeps the words fresh and proves your paper is right.`), g.node, msg,
      el("div", "ylcb-row", btn("ylcb-btn primary", "Check", () => {
        const v = g.values(), good = pos.every((x, i) => norm(v[i]) === words[x] || (norm(v[i]).length >= 4 && words[x].startsWith(norm(v[i]))));
        if (!good) { msg.textContent = "Not quite. Look at your paper again. If you cannot find it, make a NEW recovery phrase and backup now while you still can (see \"Recovery phrase options\")."; return; }
        stamp(CHECKED); show("Your words are safe ✓", p("Your paper copy matches. We will remind you to check again in about two months."), el("div", "ylcb-row", btn("ylcb-btn primary", "Done", () => (then || open)()))); }),
        btn("ylcb-btn", "Cancel", () => (then || open)())));
    g.focus();
  }
  async function remindIfDue() {
    const m = meta(); if (!m || !window.ylNotify?.add) return;
    const last = Math.max(num(CHECKED), m.at), now = Date.now();
    if (now - last < CHECK_EVERY || now - num(REMINDED) < 14 * DAY) return;
    stamp(REMINDED);
    window.ylNotify.add({ key: "bk:remind", type: "update", title: "🔐 Do you still have your 24 words?", body: "Open My Dock > ☁ Cloud backup and tap \"Check my words\". It takes a minute and makes sure you never lose your backup.", ts: now });
  }
  document.addEventListener("dock:open", () => { setTimeout(remindIfDue, 4000); });

  // ---------- making a backup ----------
  async function build(entropy) {
    await D().cloud.flush();
    const raw = D().cloud.rawBlob();
    if (!raw) throw new Error("There is no saved Dock on this device yet.");
    const bytes = await C().seal(entropy, raw, Date.now());
    const check = await C().open(entropy, bytes);                          // prove it opens before anyone relies on it
    if (!check.ok || check.inner !== raw) throw new Error("The self-check failed, so no file was made.");
    return { bytes, name: C().randomFileName(), fp: await C().fingerprint(raw) };
  }

  function deliverScreen(made) {
    const c = caps(), msg = status();
    const done = (m) => { msg.textContent = m; };
    const run = (fn, okText) => async () => { try { await fn(made.bytes, made.name); done(okText); } catch (e) { if (e && e.name === "AbortError") done("Cancelled. Nothing was saved."); else done("That did not work here. Try one of the other buttons."); } };
    const row = el("div", "ylcb-actions");
    if (c.app || c.share) row.append(btn("ylcb-btn primary big", "Save to iCloud, OneDrive or Google Drive…", run(viaShare, "Saved. If you chose your cloud app, check that the file appears there."), "Open the share menu to save the encrypted file"));
    if (c.picker) row.append(btn("ylcb-btn big", "Choose a folder on this computer…", run(viaPicker, "Saved to the folder you chose."), "Choose a folder to save the encrypted file"));
    row.append(btn("ylcb-btn" + (c.app || c.share || c.picker ? "" : " primary big"), "Download the file", run(viaDownload, "Downloaded. Now move it into your cloud folder."), "Download the encrypted file"));
    const help = el("details", "ylcb-details");
    help.append(el("summary", "", "How do I get it into iCloud, OneDrive or Google Drive?"),
      el("ul", "ylcb-list",
        el("li", "", el("b", "", "iPhone / iPad: "), "tap the first button, then \"Save to Files\" and choose iCloud Drive (or the OneDrive / Google Drive app if listed)."),
        el("li", "", el("b", "", "Android: "), "tap the first button, then choose Drive or OneDrive in the list."),
        el("li", "", el("b", "", "Computer: "), "choose your OneDrive, Google Drive or iCloud Drive folder when asked where to save. It then syncs by itself."),
        el("li", "", "Any other cloud, USB stick or second device works the same way. For extra safety, keep two copies in two places.")));
    const fin = btn("ylcb-btn primary", "I have saved it", () => { setMeta({ at: Date.now(), fp: made.fp, size: made.bytes.length, name: made.name }); made.bytes = null; close(); open(); }, "Finish");
    const note = btn("ylcb-btn", "Email myself a reminder (no secrets)", () => { setMeta({ at: Date.now(), fp: made.fp, size: made.bytes.length, name: made.name }); noteScreen(() => deliverScreen(made)); });
    wipe.push(() => { made.bytes = null; });
    show("Your encrypted backup is ready",
      p("This file looks like random noise. Your cloud company cannot read it, and cannot even tell it belongs to this app."),
      el("div", "ylcb-box", el("div", "", el("b", "", "File name: "), made.name), el("div", "", el("b", "", "Size: "), kb(made.bytes.length), " (padded on purpose, so the size says little about your data)")),
      row, msg, help,
      p("Keep your 24-word recovery phrase safe and away from this cloud account. Without it nobody can open this file, not you and not us.", "ylcb-p ylcb-warn"),
      el("div", "ylcb-row", fin, note));
  }

  async function backupNow(entropy) {
    const msg = status(); msg.textContent = "Encrypting…";
    show("Making your backup…", msg);
    try { deliverScreen(await build(entropy)); }
    catch (e) { show("Backup not made", p(String(e?.message || "Something went wrong."), "ylcb-p ylcb-warn"), el("div", "ylcb-row", btn("ylcb-btn", "Back", () => open()))); }
  }

  // ---------- recovery phrase screens ----------
  function revealScreen(words, next, title) {
    const grid = el("div", "ylcb-grid ylcb-show");
    const hidden = el("div", "ylcb-veil");
    hidden.append(p("Make sure nobody can see your screen. Never photograph or screenshot these words.", "ylcb-p ylcb-warn"), btn("ylcb-btn primary", "Show my 24 words", () => { reveal(); }));
    const holder = el("div", "", hidden);
    const reveal = () => {
      grid.replaceChildren(...words.map((w, i) => el("div", "ylcb-cell", el("span", "ylcb-num", String(i + 1)), el("span", "ylcb-w", w))));
      holder.replaceChildren(grid, el("div", "ylcb-row",
        btn("ylcb-btn", "Hide", () => { grid.replaceChildren(); holder.replaceChildren(hidden); }),
        btn("ylcb-btn", "Copy", async () => { try { await navigator.clipboard.writeText(words.join(" ")); setTimeout(() => navigator.clipboard.writeText(" ").catch(() => {}), 60000); cmsg.textContent = "Copied. Paste it into a password manager, then it is cleared from the clipboard in 1 minute."; } catch { cmsg.textContent = "Copying is not allowed here. Write the words on paper instead."; } })));
    };
    const cmsg = status();
    wipe.push(() => { grid.replaceChildren(); });
    show(title || "Your recovery phrase",
      p("These 24 words are the only key to your backup. Write them on paper, in this order, and keep the paper somewhere safe."),
      el("ul", "ylcb-list", el("li", "", "Do not take a screenshot or save them in your photos or notes."), el("li", "", "Do not keep them in the same iCloud, OneDrive or Google account as the backup file."), el("li", "", "We cannot recover them for you. If they are lost, the backup can never be opened.")),
      el("details", "ylcb-details", el("summary", "", "Where to keep them so you never lose them"),
        el("ul", "ylcb-list",
          el("li", "", el("b", "", "Good: "), "two paper copies in two different safe places (for example at home and with someone you fully trust)."),
          el("li", "", el("b", "", "Good: "), "a password manager that is end-to-end encrypted, as a secure note. Not in the same cloud account as the backup file."),
          el("li", "", el("b", "", "Never: "), "email, text messages, photos, screenshots, notes apps or cloud documents. Those are kept and scanned by companies, and 24 words like these are easy to recognise."),
          el("li", "", "You can email yourself a reminder of WHERE the paper is. That note never contains the words."))),
      holder, cmsg, el("div", "ylcb-row", next));
  }

  function verifyScreen(words, then) {
    const pos = []; while (pos.length < 3) { const r = crypto.getRandomValues(new Uint32Array(1))[0] % 24; if (!pos.includes(r)) pos.push(r); }
    pos.sort((a, b) => a - b);
    const g = wordGrid(pos), msg = status();
    const go = btn("ylcb-btn primary", "Check my words", () => {
      const v = g.values(), good = pos.every((x, i) => (v[i] || "").trim().toLowerCase() === words[x] || ((v[i] || "").trim().toLowerCase().length >= 4 && words[x].startsWith((v[i] || "").trim().toLowerCase()) && (v[i] || "").trim().toLowerCase().slice(0, 4) === words[x].slice(0, 4)));
      if (!good) { msg.textContent = "Those do not match. Look at your paper and try again, or go back to see the words again."; return; }
      then();
    });
    show("Check that you wrote them down", p(`Type word numbers ${pos.map((x) => x + 1).join(", ")} from your paper.`), g.node, msg, el("div", "ylcb-row", go));
    g.focus();
  }

  // ---------- setup ----------
  function setup() {
    try { localStorage.removeItem(PIECES); } catch { /* ignore */ }
    show("Encrypted cloud backup",
      p("Keep your private Dock safe even if you wipe your browser, lose your phone, or want to open it on another device."),
      el("ul", "ylcb-list",
        el("li", "", el("b", "", "Double locked. "), "Your Dock is already encrypted with your passcode. The backup adds a second lock with a random 256-bit key that only you hold, written as 24 words."),
        el("li", "", el("b", "", "Invisible to the cloud. "), "The file is random-looking noise with a random name: no app name, no file type, no readable part. iCloud, OneDrive and Google cannot read it or tell what it is."),
        el("li", "", el("b", "", "No account is connected. "), "You save the file with your device's own Save or Share menu into the cloud you already use. Nothing is sent to us."),
        el("li", "", el("b", "", "No way back without the words. "), "If you lose the 24 words, nobody can open the backup, including us. That is what makes it private.")),
      el("div", "ylcb-row", btn("ylcb-btn primary", "Create my recovery phrase", async () => {
        const k = await C().newRecoveryKey();
        wipe.push(() => { k.entropy.fill(0); });
        revealScreen(k.words, btn("ylcb-btn primary", "I have written them down", () => verifyScreen(k.words, () => remember(k))));
      }), btn("ylcb-btn", "Not now", close)));
  }
  function remember(k) {
    const choice = { v: "dock" };
    const mk = (val, title, text, checked) => {
      const l = el("label", "ylcb-opt"), r = el("input"); r.type = "radio"; r.name = "ylcb-rem"; r.checked = checked; r.addEventListener("change", () => { choice.v = val; });
      l.append(r, el("span", "", el("b", "", title), el("small", "", text))); return l;
    };
    show("How should backups work from now on?",
      mk("dock", "Remember the phrase inside my Dock (recommended)", "One tap to back up. The phrase is stored inside your Dock, locked by your Dock passcode like everything else there, and never leaves your device.", true),
      mk("ask", "Do not keep it on this device", "Safest if your device might be taken. You type the 24 words each time you make a backup.", false),
      el("div", "ylcb-row", btn("ylcb-btn primary", "Create my first backup", async () => {
        if (choice.v === "dock") { const ok = await D().ext.write(EXT, { v: 1, words: k.words.join(" ") }); if (!ok) return show("Could not save", p("Your Dock could not store the phrase, so nothing was changed. Your Dock is still safe. Please try again.", "ylcb-p ylcb-warn"), el("div", "ylcb-row", btn("ylcb-btn", "Back", () => open()))); }
        backupNow(k.entropy);
      })));
  }

  // ---------- typed phrase (or two safety-net pieces) ----------
  async function readPiece(g, label) {
    const r = await C().wordsToShare(g.values());
    if (r.ok) return { ok: true, share: r.share };
    return { ok: false, msg: r.reason === "word" ? `${label}: word number ${r.index + 1} is not one of the recovery words.` : r.reason === "checksum" ? `${label}: the 25 words are real words but do not form a valid piece. Check the order and look for a word that is slightly wrong.` : `${label}: please fill in all 25 words.` };
  }
  function askPhrase(title, intro, then) {
    let mode = "words";
    const draw = () => {
      const msg = status(), tabs = el("div", "ylcb-tabs");
      for (const [m, t] of [["words", "My 24 words"], ["pieces", "Two safety-net pieces"]]) {
        const b = btn("ylcb-tab" + (mode === m ? " is-on" : ""), t, () => { mode = m; draw(); }); b.setAttribute("aria-pressed", String(mode === m)); tabs.append(b);
      }
      if (mode === "words") {
        const g = wordGrid();
        show(title, p(intro), tabs, g.node, msg, el("div", "ylcb-row", btn("ylcb-btn primary", "Continue", async () => {
          const r = await readPhrase(g); if (!r.ok) { msg.textContent = r.msg; return; }
          wipe.push(() => r.entropy.fill(0)); then(r.entropy);
        }), btn("ylcb-btn", "Cancel", close)));
        g.focus();
      } else {
        const a = wordGrid(null, 25), b = wordGrid(null, 25);
        show(title, p("Type any two of your three pieces (25 words each). Each piece alone reveals nothing."), tabs, el("h3", "ylcb-h3", "First piece"), a.node, el("h3", "ylcb-h3", "Second piece"), b.node, msg,
          el("div", "ylcb-row", btn("ylcb-btn primary", "Continue", async () => {
            const ra = await readPiece(a, "First piece"); if (!ra.ok) { msg.textContent = ra.msg; return; }
            const rb = await readPiece(b, "Second piece"); if (!rb.ok) { msg.textContent = rb.msg; return; }
            const key = C().combineShares(ra.share, rb.share);
            if (!key) { msg.textContent = "These are the same piece. Use two DIFFERENT pieces."; return; }
            wipe.push(() => key.fill(0)); then(key);
          }), btn("ylcb-btn", "Cancel", close)));
        a.focus();
      }
    };
    draw();
  }

  // ---------- safety net: split the phrase into pieces, any 2 rebuild it ----------
  const PIECES = "ylz-cloud-bk-pieces";
  const piecesMeta = () => { try { return JSON.parse(localStorage.getItem(PIECES)); } catch { return null; } };
  function sendLinks(text) {
    const q = encodeURIComponent(text);
    return [
      ["✉ Email to myself", "mailto:?subject=" + encodeURIComponent("Note to self") + "&body=" + q],
      ["✈ Telegram", "tg://msg?text=" + q],
      ["💬 WhatsApp", "https://wa.me/?text=" + q],
      ["📱 Text message", "sms:?&body=" + q],
    ];
  }
  function go(url) { const a = el("a"); a.href = url; if (/^https?:/.test(url)) { a.target = "_blank"; a.rel = "noopener noreferrer"; } document.body.append(a); a.click(); a.remove(); }
  function safetyNet(entropy) {
    const choice = { n: 3 };
    const opt = (n, title, text, checked) => { const l = el("label", "ylcb-opt"), r = el("input"); r.type = "radio"; r.name = "ylcb-n"; r.checked = checked; r.addEventListener("change", () => { choice.n = n; }); l.append(r, el("span", "", el("b", "", title), el("small", "", text))); return l; };
    show("Safety net: split your recovery phrase",
      p("Instead of one set of 24 words that you must never lose, make a few PIECES. Each piece alone is useless random words, even to us, to a mail company or to a chat app. Together they rebuild your key."),
      opt(3, "3 pieces, any 2 work (recommended)", "You can lose or forget ONE piece and still restore. Keep them in three different places.", true),
      opt(2, "2 pieces, both needed", "Stricter: nobody can restore without both, and losing either one loses the backup for good.", false),
      el("details", "ylcb-details", el("summary", "", "How the pieces are sent (and why there is no bot)"),
        el("ul", "ylcb-list",
          el("li", "", "Your own apps send them: your email app, Telegram, WhatsApp or text messages, from your own accounts. Nothing goes through our server, because a bot or server that sends them would see them."),
          el("li", "", "Never put two pieces in the same account or the same company. Best: one on paper, one in an app, one with someone you trust."),
          el("li", "", "Signal's \"Note to Self\" or a paper note are the safest places. WhatsApp chats are private in transit but its backups may not be encrypted. Normal Telegram chats are readable by Telegram. Text messages are readable by phone companies and can be taken over by a SIM swap. Email is readable by the mail company."))),
      el("div", "ylcb-row", btn("ylcb-btn primary", "Create my pieces", async () => {
        const parts = await C().splitKey(entropy, choice.n);
        const words = []; for (const s2 of parts) { words.push(await C().shareToWords(s2)); s2.y.fill(0); }
        wipe.push(() => { words.forEach((w) => w.fill("")); });
        pieceScreen(words, choice.n);
      }), btn("ylcb-btn", "Not now", () => open())));
  }
  function pieceScreen(words, n) {
    const done = new Set(), cards = el("div", "ylcb-pieces"), fin = btn("ylcb-btn primary", "Finish", () => { try { localStorage.setItem(PIECES, JSON.stringify({ at: Date.now(), n })); } catch { /* ignore */ } close(); open(); });
    const when_ = new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    words.forEach((w, i) => {
      const card = el("div", "ylcb-piece"), body = el("div", "ylcb-piecebody"), msg = status();
      const text = `Piece ${i + 1} of ${n}, made ${when_}\n\n${w.join(" ")}\n\nOne piece alone opens nothing.`;
      const showBtn = btn("ylcb-btn", "Show piece " + (i + 1), () => {
        body.replaceChildren(el("div", "ylcb-grid ylcb-show", ...w.map((x, k) => el("div", "ylcb-cell", el("span", "ylcb-num", String(k + 1)), el("span", "ylcb-w", x)))), btn("ylcb-btn", "Hide", () => { body.replaceChildren(showBtn); }));
      });
      body.append(showBtn);
      const send = el("div", "ylcb-row");
      for (const [label, url] of sendLinks(text)) send.append(btn("ylcb-btn", label, () => go(url)));
      send.append(btn("ylcb-btn", "📋 Copy", async () => { try { await navigator.clipboard.writeText(text); setTimeout(() => navigator.clipboard.writeText(" ").catch(() => {}), 60000); msg.textContent = "Copied. Paste it where you want to keep it. It is cleared from the clipboard in 1 minute."; } catch { msg.textContent = "Copying is not allowed here. Use Show piece and write it on paper."; } }));
      const saved = el("label", "ylcb-check"), cb = el("input"); cb.type = "checkbox";
      cb.addEventListener("change", () => { cb.checked ? done.add(i) : done.delete(i); fin.disabled = done.size < n; });
      saved.append(cb, el("span", "", `I have saved piece ${i + 1} in its own safe place`));
      card.append(el("h3", "ylcb-h3", `Piece ${i + 1} of ${n}`), body, send, msg, saved);
      cards.append(card);
    });
    fin.disabled = true;
    show("Your pieces",
      p(n === 3 ? "Send or write down each piece in a DIFFERENT place. Any two of the three will restore your backup." : "Send or write down each piece in a DIFFERENT place. You will need BOTH to restore."),
      cards, p("These pieces belong to your current recovery key. If you ever make a new recovery phrase, make new pieces too. Write today's date next to each piece.", "ylcb-p ylcb-sub"), el("div", "ylcb-row", fin));
  }
  async function startSafetyNet() {
    const w = savedWords();
    if (w) { const r = await C().wordsToEntropy(w); if (r.ok) { wipe.push(() => r.entropy.fill(0)); return safetyNet(r.entropy); } }
    askPhrase("Safety net", "Type your 24 words (or two existing pieces) to make pieces.", (e) => safetyNet(e));
  }

  // ---------- reading a backup file (check / restore) ----------
  function fileStep(mode) {
    const msg = status(), inp = el("input"); inp.type = "file"; inp.id = "ylcb-file"; inp.setAttribute("aria-label", "Choose the backup file");
    inp.addEventListener("change", async () => {
      const f = inp.files[0]; if (!f) return;
      if (f.size > MAX_FILE) { msg.textContent = "That file is too big to be a backup."; return; }
      const bytes = new Uint8Array(await f.arrayBuffer()); inp.value = "";
      wipe.push(() => { bytes.fill(0); });
      askPhrase(mode === "check" ? "Check a backup" : "Restore from a cloud backup", "Type your 24-word recovery phrase.", async (entropy) => {
        const m2 = status(); m2.textContent = "Opening…"; show("Opening…", m2);
        const r = await C().open(entropy, bytes);
        if (!r.ok) return show("Could not open it", p("This file did not open with those words. Check the words (and their order) and make sure you picked the right file. Nothing on this device was changed.", "ylcb-p ylcb-warn"), el("div", "ylcb-row", btn("ylcb-btn", "Try again", () => fileStep(mode)), btn("ylcb-btn", "Close", close)));
        if (mode === "check") stamp(CHECKED);
        if (mode === "check") return show("This backup is good ✓", p(`Made on ${when(r.madeAt)}. It opens correctly with your words. Nothing was changed on this device.`), el("div", "ylcb-row", btn("ylcb-btn primary", "Done", close)));
        let blob = null; try { blob = JSON.parse(r.inner); } catch { /* damaged */ }
        if (!blob) return show("Could not open it", p("The backup opened but its content is not usable. Nothing was changed.", "ylcb-p ylcb-warn"), el("div", "ylcb-row", btn("ylcb-btn", "Close", close)));
        show("Backup found ✓", p(`Made on ${when(r.madeAt)}. Next you will be asked for the Dock passcode you had when this backup was made.`),
          el("div", "ylcb-row", btn("ylcb-btn primary", "Restore it to this device", async () => { close(); await D().cloud.restoreBlob(blob); }), btn("ylcb-btn", "Cancel", close)));
      });
    });
    show(mode === "check" ? "Check a backup" : "Restore from a cloud backup",
      p(mode === "check" ? "Choose the backup file from your cloud folder to make sure it opens. Nothing is changed." : "Step 1: choose the backup file from your iCloud Drive, OneDrive or Google Drive folder (or wherever you saved it)."),
      el("label", "ylcb-file", el("span", "", "Choose file"), inp), msg,
      el("div", "ylcb-row", btn("ylcb-btn", "Cancel", close)));
  }

  // ---------- main screen ----------
  async function open() {
    const m = meta(), open_ = dockOpen(), words = savedWords();
    const rows = [];
    let line = "No backup made yet.", fresh = false;
    if (m) {
      let now = null; try { now = await C().fingerprint(D().cloud.rawBlob() || ""); } catch { /* ignore */ }
      fresh = now && now === m.fp;
      line = `Last backup: ${when(m.at)} · ${fresh ? "up to date ✓" : "your Dock has changed since then"}`;
    }
    rows.push(p(line, "ylcb-p ylcb-line"));
    if (m) {
      const c = Math.max(num(CHECKED), 0), age = c ? Math.floor((Date.now() - c) / DAY) : null;
      rows.push(p(c ? `Recovery words last checked: ${age === 0 ? "today" : age + " days ago"}${Date.now() - c > CHECK_EVERY ? " (time to check again)" : ""}` : "Recovery words: not checked yet", "ylcb-p ylcb-sub"));
    }
    const acts = el("div", "ylcb-actions");
    if (!open_) rows.push(p("Unlock your private Dock to set up or make a backup. You can still check a backup file or restore one.", "ylcb-p"));
    else if (!words && !m) acts.append(btn("ylcb-btn primary big", "Set up encrypted cloud backup", setup));
    else if (words) acts.append(btn("ylcb-btn primary big", "Back up now", async () => {
      const r = await C().wordsToEntropy(words);
      if (!r.ok) return show("Cannot back up", p("The phrase stored in your Dock could not be read. Use \"Make a new recovery phrase\" in the options.", "ylcb-p ylcb-warn"), el("div", "ylcb-row", btn("ylcb-btn", "Back", () => open())));
      wipe.push(() => r.entropy.fill(0)); backupNow(r.entropy);
    }));
    else acts.append(btn("ylcb-btn primary big", "Back up now (type my phrase)", () => askPhrase("Back up now", "Type your 24-word recovery phrase to lock this backup.", backupNow)));
    if (m && words && open_) acts.append(btn("ylcb-btn", "Check my words (are they on my paper?)", () => memoryTest()));
    if (m) acts.append(btn("ylcb-btn", "Email myself a reminder (no secrets)", () => noteScreen(() => open())));
    if (m && open_) { const pm = piecesMeta(); acts.append(btn("ylcb-btn" + (pm ? "" : " primary"), pm ? `Safety-net pieces: made ${new Date(pm.at).toLocaleDateString()} (${pm.n === 3 ? "any 2 of 3" : "2 of 2"}). Make new ones` : "Add a safety net (split my phrase into pieces)", () => startSafetyNet())); }
    acts.append(btn("ylcb-btn", "Check a backup file", () => fileStep("check")), btn("ylcb-btn", "Restore from a cloud backup", () => fileStep("restore")));
    rows.push(acts);
    if (open_ && (words || m)) {
      const adv = el("details", "ylcb-details"); adv.append(el("summary", "", "Recovery phrase options"));
      if (words) {
        adv.append(p("Your phrase is kept inside your Dock, locked by your Dock passcode.", "ylcb-p"),
          el("div", "ylcb-row",
            btn("ylcb-btn", "Show my 24 words", () => revealScreen(words, btn("ylcb-btn primary", "Done", () => open()), "Your recovery phrase")),
            btn("ylcb-btn", "Forget it on this device", async () => { if (confirm("Remove the phrase from this device? Make sure the 24 words are safely on paper first. You will type them for each backup.")) { await D().ext.write(EXT, null); open(); } })));
      } else adv.append(p("Your phrase is not kept on this device. You type it for each backup.", "ylcb-p"));
      adv.append(el("div", "ylcb-row", btn("ylcb-btn", "Make a new recovery phrase", () => { if (confirm("A new phrase locks future backups. Older backup files can only be opened with the OLD words. Continue?")) setup(); })));
      rows.push(adv);
    }
    rows.push(el("details", "ylcb-details", el("summary", "", "What can the cloud company see?"),
      el("ul", "ylcb-list",
        el("li", "", "A file of random bytes with a random name, its rounded size, and when it was saved."),
        el("li", "", "Not the app, not the file type, not a single readable word, not what is inside."),
        el("li", "", "Your Dock stays locked by your passcode inside the backup, so even someone with the file and the 24 words still needs your passcode."),
        el("li", "", "Backups keep a snapshot. Deleting something in your Dock does not delete it from older backup files, so delete old files when you no longer need them."),
        el("li", "", "After you change your Dock passcode, make a new backup: old backups need the old passcode."))));
    rows.push(el("div", "ylcb-row", btn("ylcb-btn", "Close", close)));
    show("☁ Encrypted cloud backup", ...rows);
  }

  const openRestore = () => { fileStep("restore"); };
  window.ylCloudBackup = { open, openRestore };
})();
