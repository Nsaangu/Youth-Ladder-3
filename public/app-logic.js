// ============================================================
// Youth Ladder Zambia: app-logic.js
// Accounts, community feed, moderation, developer tools, account deletion.
// The private dock lives in dock.js. Your Supabase keys live in config.js.
// ============================================================

const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.YL_CONFIG || {};
const configured = !!SUPABASE_URL && !!SUPABASE_ANON_KEY &&
  !SUPABASE_URL.includes("YOUR-") && !SUPABASE_ANON_KEY.includes("YOUR-");
const sb = configured && window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

// ---------- Small helpers ----------
const $ = (id) => document.getElementById(id);
const on = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
const show = (id) => $(id)?.classList.remove("hidden");
const hide = (id) => $(id)?.classList.add("hidden");
const setHTML = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const friendly = (err) => /fetch|network|timeout/i.test(err?.message || "")
  ? "Could not reach the server. Check your internet connection."
  : (err?.message || "Something went wrong");
const STAFF = ["moderator", "admin", "developer"];

const state = { profile: null, helplines: [], published: [], pending: [], myPostIds: new Set(), myPending: [], roleApps: [], developers: [] };
let pendingRegisterEmail = null;          // set after sign-up, while we wait for the person to tap the link in their email

const role = () => state.profile?.role || null;
const isStaff = () => STAFF.includes(role());

// Used by social.js and floatbar.js
window.APP = { get sb() { return sb; }, get state() { return state; }, refresh: () => refreshData(), isStaff: () => isStaff(), role: () => role(), friendly };

// ---------- Notices for problems that only happen on some computers ----------
const notices = new Map();
function setNotice(key, text) { notices.set(key, text); paintNotices(); }
function clearNotice(key) { if (notices.delete(key)) paintNotices(); }
function paintNotices() {
  let box = $("app-notices");
  if (!box) { box = document.createElement("div"); box.id = "app-notices"; (document.querySelector("nav") || document.body).after(box); }
  box.replaceChildren(...[...notices.entries()].map(([key, text]) => {
    const row = document.createElement("div"); row.className = "app-banner"; row.setAttribute("role", "alert");
    const p = document.createElement("p"); p.textContent = text;
    const b = document.createElement("button"); b.type = "button"; b.textContent = "Dismiss"; b.addEventListener("click", () => clearNotice(key));
    row.append(p, b); return row;
  }));
}
// A computer clock that is wrong breaks logins: a brand-new login looks already expired (or "from the
// future"), so people get signed straight out. Laptops and PCs with a wrong clock or time zone are the
// usual cause. We now check the clock BEFORE login (against the server's time), not just after it.
const CLOCK_LIMIT_SECS = 120;       // more than 2 minutes out of step = show a warning
let clockSkewSecs = null;           // seconds this computer is AHEAD of the server (negative = behind); null = unknown
let lastClockCheck = 0;
let intentionalSignOut = false;

function clockMessage(skew) {
  const abs = Math.abs(skew), mins = Math.round(abs / 60);
  const size = mins >= 90 ? `${Math.round(mins / 60)} hour(s)` : `${Math.max(mins, 1)} minute(s)`;
  // Almost-exact whole hours usually means the time ZONE is wrong rather than the clock itself.
  const zoneHint = abs >= 3300 && Math.abs(abs - Math.round(abs / 3600) * 3600) <= 300
    ? "The difference is almost exact hours, so the time zone is probably set wrong. " : "";
  return `This computer's clock is about ${size} ${skew > 0 ? "ahead of" : "behind"} the real time. ${zoneHint}` +
    `That can stop you logging in, or sign you out right after you log in. Please turn on "Set time automatically" and ` +
    `"Set time zone automatically" (Windows: Settings, Time & language, Date & time, then Sync now).`;
}
const clockIsOff = () => clockSkewSecs !== null && Math.abs(clockSkewSecs) > CLOCK_LIMIT_SECS;

// Ask our server what time it is and compare, allowing for the network round trip.
// Falls back to the HTTP "Date" header if /api/time is not available (for example on a static host).
async function measureClockSkew() {
  const attempts = [
    { url: "/api/time?t=" + Date.now(), method: "GET", json: true },
    { url: location.pathname || "/", method: "HEAD", json: false },
  ];
  for (const a of attempts) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const t0 = Date.now();
      const resp = await fetch(a.url, { method: a.method, cache: "no-store", signal: ctrl.signal });
      const t1 = Date.now();
      if (!resp.ok) continue;
      let serverMs = NaN;
      if (a.json) serverMs = Number((await resp.json()).now);
      if (!Number.isFinite(serverMs)) serverMs = Date.parse(resp.headers.get("Date") || "");
      if (!Number.isFinite(serverMs)) continue;
      return Math.round(((t0 + t1) / 2 - serverMs) / 1000);
    } catch { /* try the next method */ }
    finally { clearTimeout(timer); }
  }
  return null;   // offline or blocked: say nothing rather than guess
}

// Shows the same warning inside the login / register windows (they sit on top of the page banner).
function paintClockWarnings() {
  for (const id of ["login-modal", "role-login-modal", "register-modal"]) {
    const card = $(id)?.firstElementChild;
    if (!card) continue;
    let box = card.querySelector(".clock-warn");
    if (!clockIsOff()) { box?.remove(); continue; }
    if (!box) {
      box = document.createElement("div"); box.className = "clock-warn"; box.setAttribute("role", "alert");
      const p = document.createElement("p");
      const btn = document.createElement("button"); btn.type = "button"; btn.textContent = "I fixed it, check again";
      btn.addEventListener("click", async () => {
        btn.disabled = true; btn.textContent = "Checking…";
        await runClockCheck({ force: true });
        btn.disabled = false; btn.textContent = "I fixed it, check again";   // if the clock is now right, the box is removed
      });
      box.append(p, btn); card.prepend(box);
    }
    box.querySelector("p").textContent = clockMessage(clockSkewSecs);
  }
}

async function runClockCheck({ force = false } = {}) {
  if (!force && clockSkewSecs !== null && Date.now() - lastClockCheck < 5 * 60 * 1000) return clockSkewSecs;
  lastClockCheck = Date.now();
  const skew = await measureClockSkew();
  if (skew === null) return clockSkewSecs;
  clockSkewSecs = skew;
  if (clockIsOff()) setNotice("clock", clockMessage(skew)); else clearNotice("clock");
  paintClockWarnings();
  return skew;
}

// Extra sentence for failed login / code messages, so a clock problem is not mistaken for a wrong password.
async function clockNote() {
  await runClockCheck();
  return clockIsOff() ? "\n\nAlso: " + clockMessage(clockSkewSecs) : "";
}

// After login we can also read the time the server stamped inside the login token.
function checkClock(session) {
  try {
    const iat = JSON.parse(atob(session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).iat;
    if (!iat) return;
    const skew = Math.round(Date.now() / 1000 - iat);
    if (Math.abs(skew) > CLOCK_LIMIT_SECS) {
      clockSkewSecs = skew; lastClockCheck = Date.now();
      setNotice("clock", clockMessage(skew)); paintClockWarnings();
    } else { clockSkewSecs = skew; clearNotice("clock"); paintClockWarnings(); }
  } catch { /* not a normal token: ignore */ }
}
try { localStorage.setItem("__ylz", "1"); localStorage.removeItem("__ylz"); }
catch { document.addEventListener("DOMContentLoaded", () => setNotice("storage", "Your browser is blocking site storage, so you will be signed out whenever the page reloads. Please allow cookies and site data for this site, or turn off strict tracking protection for it.")); }

// ---------- Load data from the server ----------
let profileProblem = false, refreshRun = 0;

// Returns { profile, problem }. It never changes anything by itself, so an older, slower
// refresh can no longer undo a newer one (that race made people look logged out).
async function loadProfile() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return { profile: null, problem: false };
  const read = async () => {
    let r = await sb.from("profiles").select("id,email,role,is_head_developer,is_lead_developer").eq("id", session.user.id).maybeSingle();
    if (r.error) r = await sb.from("profiles").select("id,email,role,is_head_developer").eq("id", session.user.id).maybeSingle();
    return r;
  };
  let r = await read();
  if (!r.error && !r.data) { await sb.rpc("ensure_my_profile"); r = await read(); }   // signed up but no profile row yet: create it
  if (r.data) return { profile: r.data, problem: false };
  // Signed in, but the profile could not be read. Do NOT pretend the person logged out.
  const keep = state.profile && state.profile.id === session.user.id ? state.profile : null;
  return { profile: keep, problem: !keep };
}

function showAuthProblem(on) {
  let b = $("auth-problem");
  if (!on) { b?.classList.add("hidden"); return; }
  if (!b) {
    const style = "margin:.5rem .5rem 0 0;padding:.3rem .8rem;border:2px solid #2b2b2b;border-radius:10px;background:#fff";
    const retry = Object.assign(document.createElement("button"), { type: "button", textContent: "Try again" });
    const out = Object.assign(document.createElement("button"), { type: "button", textContent: "Log out" });
    retry.style.cssText = style; out.style.cssText = style;
    retry.addEventListener("click", () => refreshData());
    out.addEventListener("click", () => logout());
    const msg = document.createElement("p");
    msg.textContent = "You are signed in, but we could not load your profile just now. This is usually a short connection problem.";
    b = document.createElement("div"); b.id = "auth-problem"; b.setAttribute("role", "alert");
    b.style.cssText = "margin:.6rem .8rem;padding:.8rem 1rem;border:2px solid #2b2b2b;border-radius:12px;background:#fff3c4;font-size:.9rem";
    b.append(msg, retry, out);
    (document.querySelector("nav") || document.body).after(b);
  }
  b.classList.remove("hidden");
}

async function refreshData() {
  if (!sb) return;
  const run = ++refreshRun;
  try {
    const loaded = await loadProfile();
    if (run !== refreshRun) return;          // a newer refresh has started; let it finish
    state.profile = loaded.profile; profileProblem = loaded.problem;
    const queries = [
      sb.from("helplines").select("id,name,number").order("id"),
      sb.from("posts").select("id,content,created_at,author_emoji").eq("status", "published")
        .order("created_at", { ascending: false }).limit(100),
    ];
    if (loaded.profile) {
      queries.push(
        sb.from("posts").select("id,content,created_at,status")
          .eq("author_id", loaded.profile.id).order("created_at", { ascending: false }).limit(100)
      );
    }
    if (isStaff()) {
      queries.push(sb.from("posts").select("id,content,created_at").eq("status", "pending").order("created_at"));
    }
    if (role() === "developer") {
      queries.push(sb.from("role_applications").select("id,target_role,verification_id,profiles(email)")
        .eq("status", "pending").order("created_at"));
      queries.push(sb.from("profiles").select("id,email").eq("role", "developer"));
    }
    const res = await Promise.all(queries);
    if (run !== refreshRun) return;
    if (res[1].error) res[1] = await sb.from("posts").select("id,content,created_at").eq("status", "published").order("created_at", { ascending: false }).limit(100);
    state.helplines = res[0].data || [];
    state.published = res[1].data || [];
    let idx = 2;
    if (loaded.profile) {
      let mineRes = res[idx++];
      if (mineRes?.error) mineRes = await sb.rpc("my_post_ids");
      const mineRows = mineRes?.data || [];
      state.myPostIds = new Set(mineRows.map((p) => Number(p.id)).filter(Number.isFinite));
      state.myPending = mineRows.filter((p) => p.status === "pending" && typeof p.content === "string");
    } else {
      state.myPostIds = new Set();
      state.myPending = [];
    }
    state.pending = isStaff() ? (res[idx++]?.data || []) : [];
    state.roleApps = role() === "developer" ? (res[idx++]?.data || []) : [];
    state.developers = role() === "developer" ? (res[idx++]?.data || []) : [];
    updateRoleUI();
    render();
  } catch (err) {
    console.error("Could not refresh data:", err);
  }
}

// ---------- UI ----------
function updateRoleUI() {
  showAuthProblem(profileProblem && !state.profile);
  if (!state.profile) {
    if (profileProblem) hide("auth-buttons"); else show("auth-buttons");
    hide("user-menu");
    hide("account-actions-card");
    hide("mod-nav-btn"); hide("admin-nav-btn"); hide("dev-nav-btn");
    return;
  }
  hide("auth-buttons"); show("user-menu");
  show("account-actions-card");
  const label = $("current-role");
  if (label) label.textContent = `Logged in as ${role()}`;
  if (isStaff()) show("mod-nav-btn"); else hide("mod-nav-btn");
  if (role() === "admin" || role() === "developer") show("admin-nav-btn"); else hide("admin-nav-btn");
  if (role() === "developer") show("dev-nav-btn"); else hide("dev-nav-btn");
}

function render() {
  const PHONE_ICON = '<svg class="sp-ico sp-line-ico" viewBox="0 0 64 64" width="38" height="38" aria-hidden="true" focusable="false"><path class="f" d="M20 8h24q4 0 4 4v40q0 4-4 4H20q-4 0-4-4V12q0-4 4-4Z"/><path d="M27 14h10M30 50h4"/><path d="M52 16c4 3 4 9 0 12M56 12c7 6 7 16 0 22"/></svg>';
  setHTML("helplines-list", state.helplines.length ? state.helplines.map((line) => {
    const dial = String(line.number || "").replace(/[^\d+]/g, "");
    return `
    <div class="sp-line">
      ${PHONE_ICON}
      <div class="sp-line-body">
        <h4 class="sp-line-name">${esc(line.name)}</h4>
        <p class="sp-line-num">${esc(line.number)}</p>
      </div>
      ${dial.replace(/\D/g, "").length >= 3 ? `<a class="sp-btn primary" href="tel:${esc(dial)}" aria-label="Call ${esc(line.name)}">📞 Call</a>` : ""}
      ${role() === "developer" ? `<button type="button" onclick="deleteHelpline(${Number(line.id)})" class="sp-line-del" aria-label="Delete ${esc(line.name)}"><i class="fa fa-trash"></i></button>` : ""}
    </div>`;
  }).join("") : '<p class="sp-muted">No helplines have been added yet. A developer can add them from the Developer panel.</p>');

  const splitTopic = (raw) => {
    const s = String(raw || "");
    const m = s.match(/^\[Topic:\s*([^\]]{1,40})\]\s*\n?/);
    return m ? { topic: m[1].trim(), body: s.slice(m[0].length) } : { topic: "", body: s };
  };

  const myPendBox = $("my-pending-posts");
  if (myPendBox) {
    if (state.profile && state.myPending.length) {
      myPendBox.classList.remove("hidden");
      myPendBox.innerHTML = `
        <div class="bg-amber-50 border border-amber-200 rounded-xl p-4 shadow-sm space-y-2">
          <h3 class="text-sm font-bold text-amber-900">⏳ Your posts waiting for review</h3>
          ${state.myPending.map((post) => {
            const { topic, body } = splitTopic(post.content);
            return `
            <div class="p-3 bg-white rounded-lg border border-amber-100">
              <div class="flex items-center justify-between gap-2 mb-1">
                <span class="text-xs text-gray-400">${esc(new Date(post.created_at).toLocaleDateString())}${topic ? ` · ${esc(topic)}` : ""}</span>
                <button type="button" onclick="takeDownPost(${Number(post.id)})" class="post-takedown-btn" aria-label="Take down my post">🗑 Take down</button>
              </div>
              <p class="text-sm text-gray-700 whitespace-pre-wrap">${esc(body)}</p>
            </div>`;
          }).join("")}
        </div>`;
    } else {
      myPendBox.classList.add("hidden");
      myPendBox.innerHTML = "";
    }
  }

  setHTML("published-posts", state.profile
    ? state.published.map((post) => {
      const { topic, body } = splitTopic(post.content);
      const isMine = state.myPostIds.has(Number(post.id));
      return `
      <div class="bg-white rounded-xl p-4 shadow-md" data-post="${Number(post.id)}" data-topic="${esc(topic)}" data-created="${esc(post.created_at || "")}">
        <div class="post-head">
          <span class="post-chip" data-combo="${esc(post.author_emoji || "")}"></span>
          <span class="text-xs text-gray-400"><span class="post-anon">Community member · </span>${esc(new Date(post.created_at).toLocaleDateString())}</span>
          <span class="post-head-right">
            ${topic ? `<span class="beta-topic-badge">${esc(topic)}</span>` : ""}
            ${isMine ? `<button type="button" onclick="takeDownPost(${Number(post.id)})" class="post-takedown-btn" aria-label="Take down my post">🗑 Take down</button>` : ""}
          </span>
        </div>
        <p class="text-gray-700 whitespace-pre-wrap mt-1">${esc(body)}</p>
        <div class="post-extras"></div>
      </div>`;
    }).join("")
    : `<p class="text-gray-500 p-4">Please log in to read and share community posts.</p>`);

  setHTML("mod-pending-posts", state.pending.map((post) => {
    const { topic, body } = splitTopic(post.content);
    return `
    <div class="p-3 bg-white rounded-lg border">
      ${topic ? `<span class="beta-topic-badge mb-1">${esc(topic)}</span>` : ""}
      <p class="text-gray-700 whitespace-pre-wrap">${esc(body)}</p>
      <div class="flex gap-2 mt-2">
        <button onclick="approvePendingPost(${Number(post.id)})" class="text-sm bg-green-500 text-white px-3 py-1 rounded">Approve</button>
        <button onclick="rejectPendingPost(${Number(post.id)})" class="text-sm bg-red-500 text-white px-3 py-1 rounded">Reject</button>
      </div>
    </div>`;
  }).join(""));

  setHTML("admin-pending-accounts",
    `<p class="text-sm text-gray-500">Accounts are verified automatically by email code. Moderator/admin applications are reviewed in the Developer panel.</p>`);

  setHTML("dev-accounts-list", state.developers.map((dev) => `
    <div class="p-3 bg-white rounded-lg border flex justify-between items-center">
      <p class="text-gray-700">${esc(dev.email)}</p>
      ${state.profile?.is_head_developer && dev.id !== state.profile.id
        ? `<button onclick="removeDeveloper('${esc(dev.id)}')" class="text-red-500"><i class="fa fa-trash"></i> Remove</button>` : ""}
    </div>`).join(""));

  setHTML("dev-pending-role-applications", state.roleApps.map((app) => `
    <div class="p-3 bg-white rounded-lg border">
      <p class="text-gray-700">${esc(app.profiles?.email)} applied for ${esc(app.target_role)} role</p>
      <p class="text-xs text-gray-400 mt-1">Reference: ${esc(app.verification_id || "not given")}</p>
      <div class="flex gap-2 mt-2">
        <button onclick="approveRoleApplication(${Number(app.id)})" class="text-sm bg-green-500 text-white px-3 py-1 rounded">Approve</button>
        <button onclick="rejectRoleApplication(${Number(app.id)})" class="text-sm bg-red-500 text-white px-3 py-1 rounded">Reject</button>
      </div>
    </div>`).join(""));
  window.social?.afterRender?.();
  window.africanGamesUI?.refresh?.();
}

function switchTab(tabName) {
  document.querySelectorAll(".app-tab").forEach((tab) => tab.classList.add("hidden"));
  $(`tab-${tabName}`)?.classList.remove("hidden");
  document.querySelectorAll(".mobile-bottom-nav [data-tab]").forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("is-active", active);
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  const navProf = $("nav-profile-btn");
  if (navProf) navProf.classList.toggle("is-active", tabName === "profile");
  const crisisFab = $("crisis-help-fab");
  if (crisisFab) crisisFab.classList.toggle("hidden", tabName === "support");
  window.scrollTo?.({ top: 0, behavior: "smooth" });
  try { document.dispatchEvent(new CustomEvent("app:tab", { detail: { tab: tabName } })); } catch { /* ignore */ }
}
function openRoleLogin() { show("role-login-modal"); runClockCheck({ force: true }); }

async function logout() {
  await window.dockApi?.lock("", { force: true });   // never leave the private dock open after logout
  intentionalSignOut = true;
  if (sb) await sb.auth.signOut();
  state.profile = null;
  state.myPostIds = new Set();
  state.myPending = [];
  await refreshData();
  switchTab("feed");
}

// ---------- Actions that change data (the SERVER decides if they are allowed) ----------
async function run(request, okMessage) {
  const { error } = await request;
  if (error) { alert("That action was not allowed or failed: " + friendly(error)); return false; }
  if (okMessage) alert(okMessage);
  await refreshData();
  return true;
}
window.deleteHelpline = (id) => run(sb.from("helplines").delete().eq("id", id));
window.approvePendingPost = (id) => run(sb.from("posts").update({ status: "published" }).eq("id", id));
window.rejectPendingPost = (id) => run(sb.from("posts").update({ status: "rejected" }).eq("id", id));
window.approveRoleApplication = (id) => run(sb.rpc("approve_role_application", { app_id: id }));
window.rejectRoleApplication = (id) => run(sb.from("role_applications").update({ status: "rejected" }).eq("id", id));
window.removeDeveloper = (id) =>
  confirm("Remove this developer's access?") && run(sb.rpc("set_user_role", { target_id: id, new_role: "user" }));

function confirmPostTakeDown() {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "fixed inset-0 bg-black/75 flex items-center justify-center z-[1100] p-4";
    const card = document.createElement("div");
    card.className = "bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl";
    const h3 = document.createElement("h3");
    h3.className = "text-lg font-bold text-gray-800 mb-2";
    h3.textContent = "Take down this post?";
    const p = document.createElement("p");
    p.className = "text-sm text-gray-600 mb-5";
    p.textContent = "This permanently removes your post and its comments from the community feed.";
    const row = document.createElement("div");
    row.className = "flex gap-2";
    const cancel = document.createElement("button");
    cancel.type = "button"; cancel.className = "flex-1 bg-gray-100 rounded-xl py-2.5 font-bold text-sm"; cancel.textContent = "Keep post";
    const ok = document.createElement("button");
    ok.type = "button"; ok.className = "flex-1 bg-red-600 text-white rounded-xl py-2.5 font-bold text-sm"; ok.textContent = "Take down";
    row.append(cancel, ok); card.append(h3, p, row); wrap.append(card); document.body.append(wrap);
    const done = (v) => { wrap.remove(); resolve(v); };
    cancel.onclick = () => done(false);
    ok.onclick = () => done(true);
    wrap.addEventListener("click", (e) => { if (e.target === wrap) done(false); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") done(false); });
    ok.focus();
  });
}

window.takeDownPost = async (id) => {
  if (!state.profile || !sb) return;
  const postId = Number(id);
  if (!Number.isFinite(postId) || !state.myPostIds.has(postId)) return;
  if (!(await confirmPostTakeDown())) return;

  clearNotice("takedown");
  const r = await sb.rpc("delete_my_post", { p_post_id: postId });
  const missingFn = r.error && /42883|PGRST202|could not find|does not exist/i.test(`${r.error.code || ""} ${r.error.message || ""}`);
  if (missingFn) {
    const del = await sb.from("posts").delete().eq("id", postId).eq("author_id", state.profile.id).select("id");
    if (del.error) { setNotice("takedown", "Could not take down post: " + friendly(del.error)); return; }
    if (!del.data || !del.data.length) {
      setNotice("takedown", "Could not take down this post yet. Run post-delete.sql in Supabase SQL Editor first.");
      return;
    }
  } else if (r.error) {
    setNotice("takedown", "Could not take down post: " + friendly(r.error));
    return;
  }
  await refreshData();
};

// ============================================================
// Delete accounts (the server enforces who may do it; see delete-user.sql)
// ============================================================
function canDelete(target) {
  if (!state.profile || target.id === state.profile.id || target.is_head_developer) return false;
  if (role() === "developer") return target.role !== "developer" || !!state.profile.is_head_developer;
  if (role() === "admin") return ["user", "moderator"].includes(target.role);
  return false;
}

async function searchUsers() {
  const term = $("user-search-input")?.value.trim() || "";
  if (term.length < 3) return alert("Type at least 3 letters of the email");
  const safe = term.replace(/[%_\\]/g, "\\$&");
  const { data, error } = await sb.from("profiles")
    .select("id,email,role,is_head_developer")
    .ilike("email", `%${safe}%`).order("email").limit(20);
  if (error) return alert("Search failed: " + friendly(error));
  setHTML("user-search-results", (data || []).map((u) => `
    <div class="p-3 bg-white rounded-lg border flex justify-between items-center">
      <div>
        <p class="text-gray-700 break-all">${esc(u.email)}</p>
        <p class="text-xs text-gray-400">${esc(u.role)}</p>
      </div>
      ${canDelete(u) ? `<button onclick="adminDeleteUser('${esc(u.id)}')" class="text-red-500 ml-2"><i class="fa fa-trash"></i> Delete</button>` : ""}
    </div>`).join("") || `<p class="text-sm text-gray-500">No users found.</p>`);
}

window.adminDeleteUser = async (id) => {
  if (!confirm("Permanently delete this user, all their posts and their details? This cannot be undone.")) return;
  const reason = prompt("Reason for deleting (saved in the audit log). Do not include personal details:", "");
  if (reason === null) return;
  const ok = await run(sb.rpc("admin_delete_user", { target_id: id, reason }), "User deleted.");
  if (ok) searchUsers();
};

async function deleteMyAccount() {
  if (!state.profile) return;
  const typed = prompt("This permanently deletes your account, your posts and your details.\nType DELETE to confirm.");
  if (typed !== "DELETE") return;
  const { error } = await sb.rpc("delete_my_account");
  if (error) return alert("Could not delete your account: " + friendly(error));
  await window.dockApi?.lock("", { force: true });
  if (window.dockApi?.exists() && confirm("Also erase your private dock from this device?")) window.dockApi.erase();
  intentionalSignOut = true;
  await sb.auth.signOut({ scope: "local" });
  state.profile = null;
  await refreshData();
  switchTab("feed");
  alert("Your account has been deleted.");
}

// ============================================================
// Wire up buttons
// ============================================================
document.addEventListener("DOMContentLoaded", () => {
  hide("community-key-modal");   // the old browser-side access code is gone; login is the real gate

  document.querySelectorAll(".close-modal").forEach((btn) =>
    btn.addEventListener("click", (e) => e.target.closest(".fixed")?.classList.add("hidden")));
  document.querySelectorAll(".fixed.inset-0").forEach((modal) =>
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.classList.add("hidden"); }));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.querySelectorAll(".fixed.inset-0:not(.hidden)").forEach((m) => m.classList.add("hidden"));
  });

  on("open-login-btn", () => { show("login-modal"); runClockCheck({ force: true }); });
  on("open-register-btn", () => { show("register-modal"); showRegisterStep(pendingRegisterEmail ? "check" : "form", pendingRegisterEmail); runClockCheck({ force: true }); });
  runClockCheck();                                          // check as soon as the page loads
  window.addEventListener("focus", () => runClockCheck());  // re-check when coming back to the tab (at most every 5 min)

  if (!sb) {
    console.error("Supabase is not configured: check config.js and the Supabase script tag in index.html.");
    alert("This site is not fully set up yet (missing Supabase settings). Please tell the site owner.");
    return;
  }

  // ----- Register: Supabase emails a confirmation LINK. It opens /welcome, which finishes sign-up and greets the person -----
  const WELCOME_URL = () => `${window.YL_SITE_URL || location.origin}/welcome`;
  const PENDING_EMAIL_KEY = "ylz-pending-email";       // lets /welcome pre-fill "send me a new link"
  const rememberEmail = (email) => { try { localStorage.setItem(PENDING_EMAIL_KEY, email); } catch { /* private mode */ } };
  const cooldownTimers = {};
  function startCooldown(btnId, secs, label) {
    const b = $(btnId); if (!b) return;
    b.dataset.label = b.dataset.label || b.textContent;
    clearInterval(cooldownTimers[btnId]);
    let left = secs; b.disabled = true; b.textContent = `${label} in ${left}s`;
    cooldownTimers[btnId] = setInterval(() => {
      left--;
      if (left <= 0) { clearInterval(cooldownTimers[btnId]); b.disabled = false; b.textContent = b.dataset.label; }
      else b.textContent = `${label} in ${left}s`;
    }, 1000);
  }
  const emailProblem = (err) => /rate|too many|limit|seconds/i.test(err?.message || "")
    ? "We've sent a few emails already. Please wait a few minutes and try again."
    : friendly(err);
  const say = (id, text, good) => { const el = $(id); if (!el) return; el.textContent = text; el.classList.toggle("text-green-700", !!good); el.classList.toggle("text-red-600", !good && !!text); };

  function showRegisterStep(step, email) {                 // "form" or "check"
    $("register-form")?.classList.toggle("hidden", step !== "form");
    $("register-check")?.classList.toggle("hidden", step !== "check");
    if (step === "check") { $("register-sent-to").textContent = email || ""; say("register-msg", ""); }
  }

  on("create-account", async () => {
    const email = $("register-email").value.trim().toLowerCase();
    const password = $("register-password").value;
    const reference = $("register-id")?.value.trim() || "";
    const applying = !!$("apply-for-admin-role")?.checked;
    if (!email || !password) return alert("Please enter your email and a password");
    if (password.length < 8) return alert("Your password must be at least 8 characters long");
    if (applying && !reference) return alert("Please fill in the reference field to apply for a role");
    const btn = $("create-account"); const label = btn.textContent; btn.disabled = true; btn.textContent = "Creating your account…";
    // A moderator application travels inside the new account, so it still works if the link is opened on another phone or browser.
    const meta = applying ? { apply_role: true, role_reference: reference.slice(0, 200) } : {};
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: WELCOME_URL(), data: meta } });
    btn.disabled = false; btn.textContent = label;
    if (error) return alert("Could not create the account: " + emailProblem(error));
    // Supabase hides whether an address is already registered: an existing confirmed account comes back with no identities.
    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return alert("There is already an account with that email. Please log in instead.");
    }
    rememberEmail(email);
    if (data?.session) {                                   // email confirmation is switched off in Supabase: they're already in
      hide("register-modal");
      window.location.href = "/welcome";
      return;
    }
    pendingRegisterEmail = email;
    showRegisterStep("check", email);
    startCooldown("register-resend", 60, "Send again");
  });

  on("register-resend", async () => {
    if (!pendingRegisterEmail) return;
    $("register-resend").disabled = true;
    const { error } = await sb.auth.resend({ type: "signup", email: pendingRegisterEmail, options: { emailRedirectTo: WELCOME_URL() } });
    say("register-msg", error ? emailProblem(error) : "Sent again! Check your inbox and your Spam folder.", !error);
    startCooldown("register-resend", error ? 15 : 60, "Send again");
  });
  on("register-change-email", () => { pendingRegisterEmail = null; showRegisterStep("form"); });

  // ----- Login -----
  on("submit-login", async () => {
    const email = $("login-email").value.trim().toLowerCase();
    const password = $("login-password").value;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      if (/fetch|network|timeout/i.test(error.message)) return alert(friendly(error));
      if (/not confirmed/i.test(error.message)) {
        rememberEmail(email); show("login-resend-wrap");
        return alert("Your email isn't confirmed yet. Please open the confirmation link we emailed you (check Spam too), or use \"send it again\" below.");
      }
      return alert("Wrong email or password" + await clockNote());
    }
    hide("login-modal");
    window.fx?.pageFlip();   // page-turn animation and sound
  });

  on("login-resend", async () => {
    const email = $("login-email").value.trim().toLowerCase();
    if (!email) return alert("Please type your email address above first.");
    $("login-resend").disabled = true;
    const { error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: WELCOME_URL() } });
    if (!error) rememberEmail(email);
    say("login-resend-msg", error ? emailProblem(error) : "If that address needs confirming, a new link is on its way. Check Spam too.", !error);
    startCooldown("login-resend", error ? 15 : 60, "send it again");
  });

  on("submit-role-login", async () => {
    const email = $("role-login-email").value.trim().toLowerCase();
    const password = $("role-login-password").value;
    // Check the account on a separate, temporary connection so a wrong or non-staff
    // account never logs the person who is already signed in out.
    const probe = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "ylz-role-probe" } });
    const attempt = await probe.auth.signInWithPassword({ email, password });
    if (attempt.error) return alert((/fetch|network|timeout/i.test(attempt.error.message) ? friendly(attempt.error) : "Invalid credentials") + await clockNote());
    const found = await probe.from("profiles").select("role").eq("id", attempt.data.user.id).maybeSingle();
    await probe.auth.signOut({ scope: "local" });
    if (!STAFF.includes(found.data?.role)) return alert("That account does not have moderator, admin or developer access. You are still signed in as before.");
    const real = await sb.auth.signInWithPassword({ email, password });
    if (real.error) return alert(friendly(real.error));
    hide("role-login-modal");
    window.fx?.pageFlip();
    await refreshData();
  });

  // ----- Posting: goes live straight away, moderators get an alert with the content -----
  on("submit-new-post", async () => {
    if (!state.profile) return alert("Please log in first to post content");
    const raw = $("new-post-content").value.trim();
    if (!raw) return alert("Please write your post content first");
    const topic = window.social?.selectedTopic?.() || "";
    const content = topic ? `[Topic: ${topic}]\n${raw}` : raw;
    if (content.length > 2000) return alert("Posts can be at most 2000 characters");
    let live = true;
    let r = await sb.rpc("create_post", { p_content: content });
    if (r.error && /42883|PGRST202|could not find|does not exist/i.test(`${r.error.code} ${r.error.message}`)) {
      live = false;                                     // forum-mod-alerts.sql not installed yet: use the old review queue
      r = await sb.from("posts").insert({ author_id: state.profile.id, content, status: "pending" });
    }
    if (r.error) return alert(friendly(r.error));
    $("new-post-content").value = "";
    window.social?.resetComposer?.();
    window.fx?.pageFlip?.();
    await refreshData();
    alert(live ? "Your post is live! 🎉 Moderators have been notified." : "Your post has been submitted to the moderator review queue");
  });

  // ----- Admin: user search -----
  $("user-search-input")?.addEventListener("keydown", (e) => { if (e.key === "Enter") searchUsers(); });

  // ----- Developer panel -----
  on("add-new-helpline", async () => {
    const name = $("new-helpline-name").value.trim();
    const number = $("new-helpline-number").value.trim();
    if (!name || !number) return alert("Please fill both helpline name and number");
    const ok = await run(sb.from("helplines").insert({ name, number }), "New helpline added successfully");
    if (ok) { $("new-helpline-name").value = ""; $("new-helpline-number").value = ""; }
  });

  // Developers are promoted by email: the person registers normally first.
  on("create-new-dev-account", async () => {
    if (!state.profile?.is_head_developer) return alert("Only the head developer can add developers");
    const email = $("new-dev-email").value.trim().toLowerCase();
    if (!email) return alert("Please enter the email of a registered user");
    const { data: target } = await sb.from("profiles").select("id").eq("email", email).maybeSingle();
    if (!target) return alert("No registered user has that email. Ask them to register first.");
    const ok = await run(sb.rpc("set_user_role", { target_id: target.id, new_role: "developer" }), "Developer access granted");
    if (ok) $("new-dev-email").value = "";
  });

  // Refresh whenever login state changes (setTimeout avoids a known supabase-js deadlock)
  sb.auth.onAuthStateChange((event, session) => {
    if (session && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) checkClock(session);   // no network calls inside this callback
    if (event === "SIGNED_IN") clearNotice("signout");
    if (event === "SIGNED_IN" && pendingRegisterEmail) {      // they tapped the email link (maybe in another tab): this tab joins in
      pendingRegisterEmail = null;
      setTimeout(() => { hide("register-modal"); showRegisterStep("form"); window.fx?.pageFlip?.(); }, 0);
    }
    if (event === "SIGNED_OUT") {
      setTimeout(async () => {
        const { data } = await sb.auth.getSession();       // only a real sign-out counts, not a message from another tab
        if (!data.session && !intentionalSignOut) setNotice("signout", "You were signed out. Common reasons: this computer's clock is wrong, a browser setting or extension is blocking site storage, or you logged out in another tab. Please log in again.");
        intentionalSignOut = false;
      }, 0);
    }
    setTimeout(refreshData, 0);
  });
  refreshData();
});
