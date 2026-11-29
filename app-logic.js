// ============================================================
// Youth Ladder Zambia: app-logic.js (Supabase version)
//
// Needs this tag in index.html BEFORE app-logic.js:
//   <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
// ============================================================

const SUPABASE_URL = "https://styjillgiyrvxwogsqqs.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_8MulKytagYjt5y2lmjGBww_4TTj1MW3"; // public by design; RLS protects the data. NEVER put the service_role key here.
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---------- Small helpers ----------
const $ = (id) => document.getElementById(id);
const on = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
const show = (id) => $(id)?.classList.remove("hidden");
const hide = (id) => $(id)?.classList.add("hidden");
const setHTML = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STAFF = ["moderator", "admin", "developer"];

const state = { profile: null, helplines: [], published: [], pending: [], roleApps: [], developers: [] };
let pendingRegisterEmail = null;
let pendingRegisterId = null;
let pendingApplyForRole = false;

const role = () => state.profile?.role || null;
const isStaff = () => STAFF.includes(role());

// ---------- Load data from the server ----------
async function loadProfile() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { state.profile = null; return; }
  const { data } = await sb.from("profiles")
    .select("id,email,role,is_head_developer").eq("id", session.user.id).single();
  state.profile = data || null;
}

async function refreshData() {
  await loadProfile();
  const queries = [
    sb.from("helplines").select("id,name,number").order("id"),
    sb.from("posts").select("id,content,created_at").eq("status", "published")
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
  state.helplines = res[0].data || [];
  state.published = res[1].data || [];
  state.pending = isStaff() ? (res[2].data || []) : [];
  state.roleApps = role() === "developer" ? (res[3].data || []) : [];
  state.developers = role() === "developer" ? (res[4].data || []) : [];
  updateRoleUI();
  render();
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
      <div class="bg-white rounded-xl p-4 shadow-md">
        <p class="text-gray-700 whitespace-pre-wrap">${esc(post.content)}</p>
        <p class="text-xs text-gray-400 mt-2">Community member · ${esc(new Date(post.created_at).toLocaleDateString())}</p>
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
      <p class="text-xs text-gray-400 mt-1">ID: ${esc(app.verification_id || "not given")}</p>
      <div class="flex gap-2 mt-2">
        <button onclick="approveRoleApplication(${Number(app.id)})" class="text-sm bg-green-500 text-white px-3 py-1 rounded">Approve</button>
        <button onclick="rejectRoleApplication(${Number(app.id)})" class="text-sm bg-red-500 text-white px-3 py-1 rounded">Reject</button>
      </div>
    </div>`).join(""));
}

function switchTab(tabName) {
  document.querySelectorAll(".app-tab").forEach((tab) => tab.classList.add("hidden"));
  $(`tab-${tabName}`)?.classList.remove("hidden");
}
function openRoleLogin() { show("role-login-modal"); }
async function logout() {
  await sb.auth.signOut();
  state.profile = null;
  await refreshData();
  switchTab("feed");
}

// ---------- Actions that change data (the SERVER decides if they are allowed) ----------
async function run(request, okMessage) {
  const { error } = await request;
  if (error) { alert("That action was not allowed or failed: " + error.message); return false; }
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
// PRIVATE DOCK: encrypted on this device (AES-GCM, key from your passcode)
// Forgetting the passcode means the data cannot be recovered.
// ============================================================
const DOCK_STORE = "ylz-dock-encrypted";
const emptyDock = () => ({ journal: "", goodHabits: [], badHabits: [], goals: [], resolutions: [], monthlyIncome: 0, totalSavings: 0 });
let dockState = emptyDock();
let dockKey = null;
let dockSalt = null;
const hasDockPasscode = () => !!localStorage.getItem(DOCK_STORE);

function toB64(buf) {
  const bytes = new Uint8Array(buf); let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(passcode, salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passcode), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function persistDock() {
  if (!dockKey) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, dockKey,
    new TextEncoder().encode(JSON.stringify(dockState)));
  localStorage.setItem(DOCK_STORE, JSON.stringify({ salt: toB64(dockSalt), iv: toB64(iv), data: toB64(data) }));
}

async function unlockDockWith(passcode) {
  try {
    const blob = JSON.parse(localStorage.getItem(DOCK_STORE));
    const salt = fromB64(blob.salt);
    const key = await deriveKey(passcode, salt);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(blob.iv) }, key, fromB64(blob.data));
    dockState = { ...emptyDock(), ...JSON.parse(new TextDecoder().decode(plain)) };
    dockKey = key; dockSalt = salt;
    return true;
  } catch { return false; }
}

function renderDock() {
  const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
  setVal("private-journal", dockState.journal);
  setVal("monthly-income", dockState.monthlyIncome);
  setVal("total-savings", dockState.totalSavings);
  setHTML("good-habits-list", dockState.goodHabits.map((h) => `<p>✅ ${esc(h)}</p>`).join(""));
  setHTML("bad-habits-list", dockState.badHabits.map((h) => `<p>⏳ ${esc(h)}</p>`).join(""));
  setHTML("goals-list", dockState.goals.map((h) => `<p>📚 ${esc(h)}</p>`).join(""));
  setHTML("resolutions-list", dockState.resolutions.map((h) => `<p>🏃 ${esc(h)}</p>`).join(""));
  // Kept from the original: income minus total savings. Check this is the figure you want.
  setHTML("financial-summary", `<p>💸 Monthly balance: ZMW ${Number(dockState.monthlyIncome) - Number(dockState.totalSavings)}</p>`);
}

function enterDock() { switchTab("dock"); renderDock(); }

function openDock() {
  if (!hasDockPasscode()) return show("dock-first-setup-modal");
  if (localStorage.getItem("dock-notice-accepted") !== "true") return show("dock-warning-modal");
  if (dockKey) return enterDock();
  show("dock-unlock-modal");
}

async function addDockItem(inputId, listKey) {
  const el = $(inputId);
  const value = el.value.trim();
  if (!value) return alert("Please enter some content first");
  if (!dockKey) return alert("Please unlock your private dock first");
  dockState[listKey].push(value);
  await persistDock();
  el.value = "";
  renderDock();
}

// ============================================================
// Wire up buttons
// ============================================================
document.addEventListener("DOMContentLoaded", () => {
  // The old "shared access code" was checked in the browser, so anyone could bypass it.
  // Real access control now comes from logging in (see the database policies).
  hide("community-key-modal");

  // Close buttons
  document.querySelectorAll(".close-modal").forEach((btn) =>
    btn.addEventListener("click", (e) => e.target.closest(".fixed")?.classList.add("hidden")));

  // Open modals
  on("open-login-btn", () => show("login-modal"));
  on("open-register-btn", () => show("register-modal"));

  // ----- Private dock -----
  on("confirm-first-dock-key", async () => {
    const key1 = $("first-dock-key-1").value.trim();
    const key2 = $("first-dock-key-2").value.trim();
    if (key1.length < 8) return alert("Your private dock passcode must be at least 8 characters long");
    if (key1 !== key2) return alert("The two passcodes do not match, please re-enter");
    dockSalt = crypto.getRandomValues(new Uint8Array(16));
    dockKey = await deriveKey(key1, dockSalt);
    dockState = emptyDock();
    // Move any old unencrypted data from the previous version into the encrypted dock
    try {
      const legacy = localStorage.getItem("ylz-private-dock");
      if (legacy) dockState = { ...emptyDock(), ...JSON.parse(legacy) };
    } catch { /* ignore broken legacy data */ }
    await persistDock();
    localStorage.removeItem("ylz-private-dock");
    localStorage.removeItem("user-dock-passcode-set");
    $("first-dock-key-1").value = ""; $("first-dock-key-2").value = "";
    hide("dock-first-setup-modal");
    alert("Your private dock passcode is set. Please remember it: it cannot be recovered.");
    openDock();
  });

  on("accept-dock-warning", () => {
    localStorage.setItem("dock-notice-accepted", "true");
    hide("dock-warning-modal");
    openDock();
  });

  on("unlock-dock", async () => {
    const input = $("dock-unlock-key").value.trim();
    if (!(await unlockDockWith(input))) return alert("Wrong passcode, please try again");
    $("dock-unlock-key").value = "";
    hide("dock-unlock-modal");
    enterDock();
  });

  on("save-journal", async () => {
    if (!dockKey) return alert("Please unlock your private dock first");
    dockState.journal = $("private-journal").value.trim();
    await persistDock();
    alert("Private journal saved successfully");
  });
  on("add-good-habit", () => addDockItem("new-good-habit", "goodHabits"));
  on("add-bad-habit", () => addDockItem("new-bad-habit", "badHabits"));
  on("add-goal", () => addDockItem("new-goal", "goals"));
  on("add-resolution", () => addDockItem("new-resolution", "resolutions"));
  on("save-finances", async () => {
    if (!dockKey) return alert("Please unlock your private dock first");
    dockState.monthlyIncome = Number($("monthly-income").value) || 0;
    dockState.totalSavings = Number($("total-savings").value) || 0;
    await persistDock();
    renderDock();
    alert("Financial data saved successfully");
  });

  // ----- Register: email code is sent and checked by Supabase on the server -----
  on("send-verification-code", async () => {
    const email = $("register-email").value.trim().toLowerCase();
    const password = $("register-password").value;
    const verificationId = $("register-id")?.value.trim() || "";
    const applying = !!$("apply-for-admin-role")?.checked;
    if (!email || !password) return alert("Please enter your email and a password");
    if (password.length < 8) return alert("Your password must be at least 8 characters long");
    if (applying && !verificationId) return alert("Please enter your verification ID to apply for a role");
    const { error } = await sb.auth.signUp({ email, password });
    if (error) return alert("Could not send the code: " + error.message);
    pendingRegisterEmail = email;
    pendingRegisterId = verificationId;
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
      if (appError) alert("Your account is verified, but the role application failed: " + appError.message);
    }
    pendingRegisterEmail = null;
    hide("register-modal");
    alert("Your email is verified and you are logged in." + (pendingApplyForRole ? " Your role application is waiting for review." : ""));
  });

  // ----- Login -----
  on("submit-login", async () => {
    const email = $("login-email").value.trim().toLowerCase();
    const password = $("login-password").value;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      return alert(/not confirmed/i.test(error.message)
        ? "Please verify your email first: register again to get a new code."
        : "Wrong email or password");
    }
    hide("login-modal");
  });

  on("submit-role-login", async () => {
    const email = $("role-login-email").value.trim().toLowerCase();
    const password = $("role-login-password").value;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return alert("Invalid credentials");
    await loadProfile();
    if (!isStaff()) {
      await sb.auth.signOut();
      state.profile = null;
      return alert("This account does not have moderator, admin or developer access");
    }
    hide("role-login-modal");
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

  // ----- Developer panel -----
  on("add-new-helpline", async () => {
    const name = $("new-helpline-name").value.trim();
    const number = $("new-helpline-number").value.trim();
    if (!name || !number) return alert("Please fill both helpline name and number");
    const ok = await run(sb.from("helplines").insert({ name, number }), "New helpline added successfully");
    if (ok) { $("new-helpline-name").value = ""; $("new-helpline-number").value = ""; }
  });

  // Developers can no longer be "created" with a password in the browser.
  // The person registers normally, then the head developer promotes them here by email.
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
