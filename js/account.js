// Your Account
//
// Who's signed in, and Delete My Account (0159), as the app's Settings has
// them: what's deleted, what the company keeps, then asked again. The
// account function does the work (accountAction, in people.js), and the page
// signs out after, saying so. Google Play asks for a way to delete an account
// on the web as well as in the app; the public page delete-account.html
// sends people here as ?open=account.
//
// Opened from your name in the top bar, or the sidebar.

let accountDeleting = false, accountProblem = "";
const ACCOUNT_ASKED_KEY = "agri.openAccount";

// ?open=account (from delete-account.html): kept for this tab through signing
// in, Microsoft's round trip included, and taken off the address. Once
// they're in, start() calls openAccountWhenAsked(). And ?signedout=deleted,
// where a deletion lands, says it's done.
(function accountAsked() {
  const asked = new URLSearchParams(location.search);
  if (asked.get("signedout") === "deleted") {
    $("authError").textContent = "Your account has been deleted.";
    $("authError").className = "co-ok";
    history.replaceState(null, "", location.pathname);
    return;
  }
  if (asked.get("open") !== "account") return;
  try { sessionStorage.setItem(ACCOUNT_ASKED_KEY, "1"); } catch { window.accountAsked = true; }
  history.replaceState(null, "", location.pathname);
  if (!$("authError").textContent) {
    $("authError").textContent = "Sign in, and your account opens, with Delete My Account.";
    $("authError").className = "co-ok";
  }
})();

function openAccountWhenAsked() {
  let asked = !!window.accountAsked;
  try {
    asked = asked || sessionStorage.getItem(ACCOUNT_ASKED_KEY) === "1";
    sessionStorage.removeItem(ACCOUNT_ASKED_KEY);
  } catch { /* private window: the flag above */ }
  window.accountAsked = false;
  if (asked) showView("account");
}

function accountView() {
  const line = (label, value) => `<div class="acct-line"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  return hero("Your Account", "Who's signed in here, and deleting your account.")
    + `<div class="card acct">
        ${line("Signed in as", (me && me.email) || "—")}
        ${line("Name", (profile && profile.full_name) || "—")}
        ${noCompany() ? "" : line("Location", locations[profile && profile.location_id] || "No location set")}
        ${noCompany() ? "" : line("Company", companyName())}
        <p class="note" style="margin:12px 0 0">Your name and location come from your company's People list: ask the
          training department if either needs changing. Your groups are in the app's Settings, and so is your password, unless you only sign in with Microsoft: your IT changes that one.</p>
      </div>`
    + `<div class="card acct">
        <h2>Delete My Account</h2>
        <p><b>What's deleted.</b> Your sign-in, and everything that's yours alone: your posts, comments and reactions
          on Social, your own reminders, certifications you added yourself and their pictures, your photo, your
          Personal Inventory, the Fitness Challenge and Trivia, and events you signed up for.</p>
        ${noCompany() ? "" : `<p><b>What ${esc(companyName())} keeps.</b> Its work records, which are the company's: your
          training record and courses, forklift and crane records, inspections, lift plans, safety briefs and
          reports, and support requests. Your name stays on those.</p>`}
        <p><b>It can't be undone.</b> You'll be signed out on every phone and computer. If you work here again, your
          manager can give you a join slip for a new account.</p>
        ${accountProblem ? `<p class="error">${esc(accountProblem)}</p>` : ""}
        <button type="button" class="danger" data-account-delete ${accountDeleting ? "disabled" : ""}>${
          accountDeleting ? "Deleting…" : "Delete My Account"}</button>
      </div>`;
}

// Your name in the top bar opens it, by keyboard too.
$("who").addEventListener("click", () => { if (me) showView("account"); });
$("who").addEventListener("keydown", (event) => {
  if (me && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); showView("account"); }
});

document.addEventListener("click", async (event) => {
  if (!event.target.closest("[data-account-delete]") || accountDeleting) return;
  if (!confirm("Delete your account for good? This can't be undone.")) return;
  accountDeleting = true;
  accountProblem = "";
  showView("account");
  const { problem } = await accountAction({ action: "deleteMine" });
  if (problem) {
    accountDeleting = false;
    accountProblem = problem;
    return showView("account");
  }
  // Gone: signed out everywhere already; this tab starts again, saying so.
  signingOut = true;
  await db.auth.signOut().catch(() => {});
  location.replace(location.pathname + "?signedout=deleted");
});
