// ============================================================
// Youth Ladder Zambia: welcome.js
// The page at /welcome. People arrive here from the link in their confirmation email.
//
//  * standard Supabase link   -> the browser arrives with the login in the #hash; the Supabase client picks it up
//  * "token link" style       -> ?token_hash=...&type=signup  (finished with one tap, so email scanners can't use it up)
//  * "code" style             -> ?code=...                    (same-browser only)
//  * expired / used / broken  -> a friendly explanation and a "send me a new link" form
//  * opened with no link      -> "check your email" (or a normal welcome if they're already signed in)
// ============================================================
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const cfg = window.YL_CONFIG || {};
  const configured = !!cfg.SUPABASE_URL && !!cfg.SUPABASE_ANON_KEY && !String(cfg.SUPABASE_URL).includes("YOUR-") && !String(cfg.SUPABASE_ANON_KEY).includes("YOUR-");
  const PENDING_KEY = "ylz-pending-email";
  const WELCOME_URL = () => `${window.YL_SITE_URL || location.origin}/welcome`;

  // Read the link BEFORE the Supabase client starts (it removes the #hash once it has used it).
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(location.search);
  const pick = (k) => hash.get(k) || query.get(k) || "";
  const LINK = {
    type: pick("type"), error: pick("error"), errorCode: pick("error_code"), errorDesc: pick("error_description").replace(/\+/g, " "),
    tokens: !!hash.get("access_token"), code: query.get("code") || "", tokenHash: query.get("token_hash") || "",
  };
  const arrivedByLink = LINK.tokens || !!LINK.tokenHash || !!LINK.code;

  const sb = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

  // ---------- helpers ----------
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const pendingEmail = () => { try { return localStorage.getItem(PENDING_KEY) || ""; } catch { return ""; } };
  const say = (el, text, tone) => { if (!el) return; el.textContent = text; el.classList.remove("good", "bad"); if (tone) el.classList.add(tone); };
  const cleanUrl = () => { try { history.replaceState(null, "", "/welcome"); } catch { /* ignore */ } };     // never leave tokens in the address bar

  const STATES = ["loading", "tap", "welcome", "error", "check"];
  function setState(name) {
    for (const s of STATES) { const el = $("state-" + s); if (el) el.hidden = s !== name; }
    $("main").dataset.state = name;
    const t = $("state-" + name)?.querySelector(".title");
    if (t) { try { t.focus({ preventScroll: false }); } catch { /* ignore */ } }
  }

  function niceName(user) {
    const raw = String(user?.user_metadata?.name || user?.email?.split("@")[0] || "").replace(/\d+$/g, "").replace(/[._-]+/g, " ").trim();
    const words = raw.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
    return (words.join(" ") || "friend").slice(0, 24);
  }

  function confetti() {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const bits = ["🎉", "✨", "🌟", "🎊", "💛", "🌱"];
    for (let i = 0; i < 26; i++) {
      const s = document.createElement("span");
      s.className = "confetti"; s.setAttribute("aria-hidden", "true"); s.textContent = bits[Math.floor(Math.random() * bits.length)];
      s.style.left = Math.random() * 100 + "vw"; s.style.animationDuration = 2.6 + Math.random() * 2.4 + "s"; s.style.animationDelay = Math.random() * 0.8 + "s";
      document.body.append(s); setTimeout(() => s.remove(), 6500);
    }
  }

  // ---------- what went wrong with a link ----------
  function explainLink() {
    const blob = `${LINK.errorCode} ${LINK.error} ${LINK.errorDesc}`.toLowerCase();
    if (/expired/.test(blob)) return { title: "That link has expired", text: "Confirmation links only work for a short time, and only once. No problem: we'll send you a fresh one." };
    if (/denied|invalid|used|not found/.test(blob)) return { title: "This link can't be used again", text: "It may already have been opened (some email apps do that automatically), or it's no longer valid. If you've already confirmed, just log in. Otherwise we'll send a new link." };
    return { title: "This link didn't work", text: "Something went wrong while confirming your email. We can send you a new link." };
  }
  function showError(e) {
    cleanUrl();
    $("err-title").textContent = e.title; $("err-text").textContent = e.text;
    setState("error");
    const input = $("resend-email-error"); if (input && !input.value) input.value = pendingEmail();
  }

  // ---------- success ----------
  // A moderator application ticked at sign-up travels inside the new account (user metadata), so it still
  // works when the link is opened on another phone or browser. Saved once, then cleared.
  async function finishRoleApplication(user) {
    const md = user?.user_metadata || {};
    if (!md.apply_role) return null;
    try {
      const existing = await sb.from("role_applications").select("id").eq("user_id", user.id).limit(1);
      const has = !existing.error && (existing.data || []).length > 0;
      if (!has) {
        const ins = await sb.from("role_applications").insert({ user_id: user.id, target_role: "moderator", verification_id: String(md.role_reference || "").slice(0, 200) });
        if (ins.error) return false;
      }
      await sb.auth.updateUser({ data: { apply_role: false } });
      return true;
    } catch { return false; }
  }

  async function welcome(user) {
    cleanUrl();
    try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
    $("who").textContent = niceName(user);
    setState("welcome");
    if (arrivedByLink) confetti();
    const note = $("role-note");
    const applied = await finishRoleApplication(user);
    if (applied === true) { say(note, "Your moderator application is in. The team will review it and let you know.", "good"); note.hidden = false; }
    else if (applied === false) { say(note, "We couldn't save your moderator application just now. Please message the team from the Support page.", "bad"); note.hidden = false; }
  }

  // ---------- sending a new link ----------
  function resendError(err) {
    const m = String(err?.message || err || "");
    if (/rate|too many|limit|seconds/i.test(m)) return "We can only send a few emails each hour. Please wait a few minutes and try again.";
    if (/fetch|network|timeout/i.test(m)) return "Could not reach the server. Please check your internet connection.";
    return "We couldn't send the email just now. Please try again in a moment.";
  }
  function wireResend(formId, inputId) {
    const form = $(formId), input = $(inputId); if (!form || !input) return;
    const msg = form.querySelector(".note"), btn = form.querySelector("button"), label = btn.textContent;
    let timer = 0;
    const cooldown = (secs) => {
      let left = secs; btn.disabled = true; clearInterval(timer);
      timer = setInterval(() => { left--; if (left <= 0) { clearInterval(timer); btn.disabled = false; btn.textContent = label; } else btn.textContent = `Send again in ${left}s`; }, 1000);
      btn.textContent = `Send again in ${left}s`;
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = input.value.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say(msg, "Please type the email address you signed up with.", "bad"); input.focus(); return; }
      if (!sb) { say(msg, "The account service isn't set up on this site yet.", "bad"); return; }
      btn.disabled = true; say(msg, "Sending…");
      try {
        const { error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: WELCOME_URL() } });
        if (error) throw error;
        try { localStorage.setItem(PENDING_KEY, email); } catch { /* ignore */ }
        say(msg, `If ${email} still needs confirming, a new link is on its way. Check your inbox, Spam and Promotions.`, "good");
        cooldown(60);
      } catch (err) { say(msg, resendError(err), "bad"); cooldown(15); }
    });
  }

  // ---------- one tap to confirm ("token link" style emails) ----------
  async function confirmWithToken() {
    const btn = $("tap-confirm"), msg = $("tap-msg");
    btn.disabled = true; say(msg, "Confirming…");
    const type = ["signup", "email", "invite", "magiclink"].includes(LINK.type) ? LINK.type : "signup";
    try {
      const { data, error } = await sb.auth.verifyOtp({ token_hash: LINK.tokenHash, type });
      if (error || !data?.session) throw error || new Error("no session");
      await welcome(data.session.user);
    } catch (err) {
      LINK.errorCode = /expired/i.test(String(err?.message)) ? "otp_expired" : "access_denied"; LINK.errorDesc = String(err?.message || "");
      showError(explainLink());
    }
  }

  // ---------- start ----------
  async function main() {
    wireResend("resend-form-error", "resend-email-error");
    wireResend("resend-form-check", "resend-email-check");
    const pe = pendingEmail(); if (pe) { $("resend-email-check").value = pe; $("resend-email-error").value = pe; }

    if (!sb) { showError({ title: "We can't reach the account service", text: "This site isn't connected to its account service right now. Please try again later." }); return; }
    if (LINK.error || LINK.errorCode) { showError(explainLink()); return; }

    if (LINK.tokenHash) { setState("tap"); $("tap-confirm").addEventListener("click", confirmWithToken); return; }

    if (LINK.code) {
      try {
        const { data, error } = await sb.auth.exchangeCodeForSession(LINK.code);
        if (error || !data?.session) throw error || new Error("no session");
        await welcome(data.session.user);
      } catch { showError({ title: "Open the link where you signed up", text: "For your safety this kind of link only works in the same browser you used to sign up. Open it there, or just log in with your email and password." }); }
      return;
    }

    // standard link (login arrives in the #hash and the Supabase client picks it up) or simply visiting
    let session = null;
    for (let i = 0; i < (LINK.tokens ? 8 : 1) && !session; i++) {
      try { session = (await sb.auth.getSession()).data?.session || null; } catch { /* keep trying */ }
      if (!session && LINK.tokens) await wait(300);
    }
    if (session) { await welcome(session.user); return; }
    if (LINK.tokens) { showError({ title: "This link didn't work", text: "We couldn't finish signing you in from that link. We can send you a new one." }); return; }
    cleanUrl(); setState("check");
  }

  main();
})();
