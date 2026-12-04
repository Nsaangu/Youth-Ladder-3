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

const state = { profile: null, helplines: [], published: [], pending: [], roleApps: [], developers: [] };
let pendingRegisterEmail = null;
let pendingRegisterId = null;
let pendingApplyForRole = false;

const role = () => state.profile?.role || null;
const isStaff = () => STAFF.includes(role());

// Used by social.js and floatbar.js
window.APP = { get sb() { return sb; }, get state() { return state; }, refresh: () => refreshData(), isStaff: () => isStaff(), role: () => role(), friendly };

// ---------- Load data from the server ----------
async function loadProfile() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { state.profile = null; return; }
  let r = await sb.from("profiles").select("id,email,role,is_head_developer,is_lead_developer").eq("id", session.user.id).single();
  if (r.error) r = await sb.from("profiles").select("id,email,role,is_head_developer").eq("id", session.user.id).single();
  state.profile = r.data || null;
}

async function refreshData() {
  if (!sb) return;
  try {
    await loadProfile();
    const queries = [
      sb.from("helplines").select("id,name,number").order("id"),
      sb.from("posts").select("id,content,created_at,author_emoji").eq("status", "published")
        .order("created_at", { ascending: false }).limit(100),
    ];
    if (isStaff()) {
      queries.push(sb.from("posts").select("id,content,created_at").eq("status", "pending").order("created_at"));
    }
    if (role() === "developer") {
      queries.push(sb.from("role_applications").select("id,target_role,verification_id,profiles(email)")
        .eq("status", "pending").order("created_at"));
      queries.push(sb.from("profiles").select("id,email").eq("role", "developer"));
    }
    const res = await Promise.all(queries);
    if (res[1].error) res[1] = await sb.from("posts").select("id,content,created_at").eq("status", "published").order("created_at", { ascending: false }).limit(100);
    state.helplines = res[0].data || [];
    state.published = res[1].data || [];
    state.pending = isStaff() ? (res[2].data || []) : [];
    state.roleApps = role() === "developer" ? (res[3].data || []) : [];
    state.developers = role() === "developer" ? (res[4].data || []) : [];
    updateRoleUI();
    render();
  } catch (err) {
    console.error("Could not refresh data:", err);
  }
}

// ---------- UI ----------
function updateRoleUI() {
  if (!state.profile) {
    show("auth-buttons"); hide("user-menu");
    hide("mod-nav-btn"); hide("admin-nav-btn"); hide("dev-nav-btn");
    return;
  }
  hide("auth-buttons"); show("user-menu");
  const label = $("current-role");
  if (label) label.textContent = `Logged in as ${role()}`;
  if (isStaff()) show("mod-nav-btn"); else hide("mod-nav-btn");
  if (role() === "admin" || role() === "developer") show("admin-nav-btn"); else hide("admin-nav-btn");
  if (role() === "developer") show("dev-nav-btn"); else hide("dev-nav-btn");
}

function render() {
  setHTML("helplines-list", state.helplines.map((line) => `
    <div class="p-4 bg-blue-50 rounded-lg flex justify-between items-center">
      <div>
        <h3 class="font-bold text-blue-800">${esc(line.name)}</h3>
        <p class="text-sm text-gray-600 mt-1">${esc(line.number)}</p>
      </div>
      ${role() === "developer" ? `<button onclick="deleteHelpline(${Number(line.id)})" class="text-red-500"><i class="fa fa-trash"></i></button>` : ""}
    </div>`).join(""));

  setHTML("published-posts", state.profile
    ? state.published.map((post) => `
      <div class="bg-white rounded-xl p-4 shadow-md" data-post="${Number(post.id)}">
        <div class="post-head"><span class="post-chip" data-combo="${esc(post.author_emoji || "")}"></span><span class="text-xs text-gray-400"><span class="post-anon">Community member · </span>${esc(new Date(post.created_at).toLocaleDateString())}</span></div>
        <p class="text-gray-700 whitespace-pre-wrap mt-1">${esc(post.content)}</p>
        <div class="post-extras"></div>
      </div>`).join("")
    : `<p class="text-gray-500 p-4">Please log in to read and share community posts.</p>`);

  setHTML("mod-pending-posts", state.pending.map((post) => `
    <div class="p-3 bg-white rounded-lg border">
      <p class="text-gray-700 whitespace-pre-wrap">${esc(post.content)}</p>
      <div class="flex gap-2 mt-2">
        <button onclick="approvePendingPost(${Number(post.id)})" class="text-sm bg-green-500 text-white px-3 py-1 rounded">Approve</button>
        <button onclick="rejectPendingPost(${Number(post.id)})" class="text-sm bg-red-500 text-white px-3 py-1 rounded">Reject</button>
      </div>
    </div>`).join(""));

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
}

function switchTab(tabName) {
  document.querySelectorAll(".app-tab").forEach((tab) => tab.classList.add("hidden"));
  $(`tab-${tabName}`)?.classList.remove("hidden");
}
function openRoleLogin() { show("role-login-modal"); }

async function logout() {
  await window.dockApi?.lock("", { force: true });   // never leave the private dock open after logout
  if (sb) await sb.auth.signOut();
  state.profile = null;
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

  on("open-login-btn", () => show("login-modal"));
  on("open-register-btn", () => show("register-modal"));

  if (!sb) {
    console.error("Supabase is not configured: check config.js and the Supabase script tag in index.html.");
    alert("This site is not fully set up yet (missing Supabase settings). Please tell the site owner.");
    return;
  }

  // ----- Register: the email code is sent and checked by Supabase on the server -----
  on("send-verification-code", async () => {
    const email = $("register-email").value.trim().toLowerCase();
    const password = $("register-password").value;
    const reference = $("register-id")?.value.trim() || "";
    const applying = !!$("apply-for-admin-role")?.checked;
    if (!email || !password) return alert("Please enter your email and a password");
    if (password.length < 8) return alert("Your password must be at least 8 characters long");
    if (applying && !reference) return alert("Please fill in the reference field to apply for a role");
    const { error } = await sb.auth.signUp({ email, password });
    if (error) return alert("Could not send the code: " + friendly(error));
    pendingRegisterEmail = email;
    pendingRegisterId = reference;
    pendingApplyForRole = applying;
    show("email-verification-field");
    alert("We emailed a 6-digit code to " + email + ". Enter it below to finish. Check your spam folder too.");
  });

  on("submit-register", async () => {
    if (!pendingRegisterEmail) return alert("Please request a verification code first");
    const token = $("email-verification-code").value.trim();
    const { data, error } = await sb.auth.verifyOtp({ email: pendingRegisterEmail, token, type: "signup" });
    if (error) return alert("That code is wrong or has expired. Please request a new one.");
    if (pendingApplyForRole && data.user) {
      const { error: appError } = await sb.from("role_applications").insert({
        user_id: data.user.id, target_role: "moderator", verification_id: pendingRegisterId,
      });
      if (appError) alert("Your account is verified, but the role application failed: " + friendly(appError));
    }
    const applied = pendingApplyForRole;
    pendingRegisterEmail = null;
    hide("register-modal");
    window.fx?.pageFlip();
    alert("Your email is verified and you are logged in." + (applied ? " Your role application is waiting for review." : ""));
  });

  // ----- Login -----
  on("submit-login", async () => {
    const email = $("login-email").value.trim().toLowerCase();
    const password = $("login-password").value;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      if (/fetch|network|timeout/i.test(error.message)) return alert(friendly(error));
      return alert(/not confirmed/i.test(error.message)
        ? "Please verify your email first: register again to get a new code."
        : "Wrong email or password");
    }
    hide("login-modal");
    window.fx?.pageFlip();   // page-turn animation and sound
  });

  on("submit-role-login", async () => {
    const email = $("role-login-email").value.trim().toLowerCase();
    const password = $("role-login-password").value;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return alert(/fetch|network|timeout/i.test(error.message) ? friendly(error) : "Invalid credentials");
    await loadProfile();
    if (!isStaff()) {
      await sb.auth.signOut();
      state.profile = null;
      return alert("This account does not have moderator, admin or developer access");
    }
    hide("role-login-modal");
    window.fx?.pageFlip();
    await refreshData();
  });

  // ----- Posting: goes straight to the moderator queue -----
  on("submit-new-post", async () => {
    if (!state.profile) return alert("Please log in first to post content");
    const content = $("new-post-content").value.trim();
    if (!content) return alert("Please write your post content first");
    if (content.length > 2000) return alert("Posts can be at most 2000 characters");
    const ok = await run(sb.from("posts").insert({ author_id: state.profile.id, content, status: "pending" }));
    if (ok) {
      $("new-post-content").value = "";
      alert("Your post has been submitted to the moderator review queue");
    }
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
  sb.auth.onAuthStateChange(() => setTimeout(refreshData, 0));
  refreshData();
});
