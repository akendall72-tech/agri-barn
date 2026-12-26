// Two-step sign-in (migration 0199)
//
// A code from an authenticator app, after the password. A platform owner has
// to have one: the database answers them only once they've signed in with it.
// The first time, the sign-in card walks them through setting it up; after
// that it asks for the code. Anyone else with an authenticator on their
// account is asked too. Supabase keeps the authenticators and checks the
// codes; the Platform page lists them, adds a spare and takes one off.

let mfaDone = null;            // called once the code being asked for is right
let mfaAsking = [];            // the authenticators whose code would do
let mfaSetup = null;           // the one being set up: { id, qr, secret }
let mfaProblem = "", mfaBusy = false;
let mfaList = null, mfaAdding = false, mfaSaid = "";   // the Platform page's card

const mfaVerified = (factors) => (factors || []).filter(f => f.factor_type === "totp" && f.status === "verified");

async function mfaSignedInWithCode() {
  const { data } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  return !!data && data.currentLevel === "aal2";
}

// After the password: anyone with an authenticator gives its code. Answers
// once it's right, or at once for someone with none, or already signed in
// with one.
async function secondStep(user) {
  const theirs = mfaVerified(user && user.factors);
  if (!theirs.length || await mfaSignedInWithCode()) return;
  mfaAsking = theirs.map(f => f.id);
  await new Promise(resolve => {
    mfaDone = resolve;
    showSecondStep("Enter your code");
  });
}

// A platform owner with no authenticator yet: set up here, before anything opens.
async function setUpSecondStep() {
  await new Promise(resolve => {
    mfaDone = resolve;
    mfaAsking = [];
    showSecondStep("Set up two-step sign-in");
    mfaStartSetup();
  });
}

function showSecondStep(heading) {
  mfaProblem = ""; mfaBusy = false; mfaSetup = null;
  document.body.classList.remove("signed-in");
  document.querySelectorAll("#signInForm, #joinForm, #joinToggle, #signInIntro").forEach(el => el.classList.add("hidden"));
  document.querySelector(".auth-card h1").textContent = heading;
  $("secondStep").classList.remove("hidden");
  drawSecondStep();
}

function hideSecondStep() {
  document.querySelectorAll("#signInForm, #joinToggle, #signInIntro").forEach(el => el.classList.remove("hidden"));
  document.querySelector(".auth-card h1").textContent = "Sign in";
  $("secondStep").classList.add("hidden");
  $("secondStep").innerHTML = "";
  mfaAsking = []; mfaSetup = null;
}

const mfaCodeBox = (button) => `
  <label for="mfaCode">Six-digit code</label>
  <input id="mfaCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" class="join-code">
  <button type="button" data-mfa="verify" ${mfaBusy ? "disabled" : ""}>${button}</button>
  <p class="error" role="alert">${esc(mfaProblem)}</p>`;

// Setting one up, on the sign-in card and on the Platform page.
function mfaSetupHtml() {
  if (!mfaSetup) return mfaProblem ? `<p class="error" role="alert">${esc(mfaProblem)}</p>` : `<p class="note">Getting it ready…</p>`;
  return `<ol class="mfa-steps">
      <li>On your phone, open an authenticator app: Apple's Passwords, Google Authenticator or Microsoft Authenticator.</li>
      <li>Add an account by scanning this.
        <img class="mfa-qr" src="${esc(mfaSetup.qr)}" alt="The code to scan" width="180" height="180">
        <span class="note">Can't scan it? Type this key instead:</span>
        <code class="mfa-key">${esc(mfaSetup.secret)}</code></li>
      <li>Type the six digits it shows.</li>
    </ol>${mfaCodeBox("Turn it on")}`;
}

function drawSecondStep() {
  const box = $("secondStep");
  box.innerHTML = (mfaAsking.length
    ? `<p class="note">Open the authenticator app on your phone and type the code it shows for Agri-Barn.</p>${mfaCodeBox("Continue")}`
    : `<p class="note">The Platform page reaches every company, so it takes more than a password: a code from an app on your phone,
        each time you sign in.</p>${mfaSetupHtml()}`)
    + `<p class="auth-join"><button type="button" data-mfa="leave">Sign in as someone else</button></p>`;
  if ($("mfaCode")) $("mfaCode").focus();
}

const mfaRedraw = () => mfaDone ? drawSecondStep() : renderPlatformBody();

// The QR code comes as a picture written out in text; the address of one has
// to have its #s and spaces escaped.
function mfaPicture(qr) {
  const svg = String(qr || "").replace(/^data:image\/svg\+xml;[^,]*,/, "");
  return /^\s*</.test(svg) ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : String(qr || "");
}

async function mfaStartSetup() {
  mfaSetup = null; mfaProblem = "";
  // One started before and never finished goes first.
  const { data: had } = await db.auth.mfa.listFactors();
  for (const f of ((had && had.all) || []).filter(f => f.status !== "verified")) await db.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await db.auth.mfa.enroll({ factorType: "totp", issuer: "Agri-Barn", friendlyName: `Agri-Barn ${Date.now()}` });
  if (error) mfaProblem = error.message;
  else mfaSetup = { id: data.id, qr: mfaPicture(data.totp.qr_code), secret: data.totp.secret };
  mfaRedraw();
}

async function mfaVerify() {
  const code = ($("mfaCode") ? $("mfaCode").value : "").replace(/\D/g, "");
  if (mfaBusy) return;
  if (code.length !== 6) { mfaProblem = "The code is six digits."; return mfaRedraw(); }
  mfaBusy = true; mfaProblem = ""; mfaRedraw();
  // Whichever of their authenticators it came from.
  let refused = null;
  for (const factorId of mfaSetup ? [mfaSetup.id] : mfaAsking) {
    refused = (await db.auth.mfa.challengeAndVerify({ factorId, code })).error;
    if (!refused) break;
  }
  mfaBusy = false;
  if (refused) {
    mfaProblem = /invalid|expired/i.test(refused.message) ? "That code didn't match. Wait for the next one, then type it." : refused.message;
    return mfaRedraw();
  }
  if (mfaDone) {
    const done = mfaDone;
    mfaDone = null;
    hideSecondStep();
    return done();
  }
  mfaAdding = false; mfaSetup = null; mfaSaid = "Added. A code from either one signs you in.";
  await mfaLoadList();
  renderPlatformBody();
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-mfa]");
  if (!button) return;
  const what = button.dataset.mfa;
  if (what === "verify") return mfaVerify();
  if (what === "leave") { signingOut = true; await db.auth.signOut(); return location.reload(); }
  if (what === "add") { mfaAdding = true; mfaSaid = ""; renderPlatformBody(); return mfaStartSetup(); }
  if (what === "cancel") { mfaAdding = false; mfaSetup = null; mfaProblem = ""; return renderPlatformBody(); }
  if (what === "remove") {
    if (!confirm("Take this authenticator off your account? Its codes stop working. You may be asked for a code from the other one.")) return;
    const { error } = await db.auth.mfa.unenroll({ factorId: button.dataset.id });
    if (error) { mfaSaid = error.message; return renderPlatformBody(); }
    // A sign-in made with it is worth a password alone now: start again.
    await db.auth.refreshSession();
    location.reload();
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.id === "mfaCode") { event.preventDefault(); mfaVerify(); }
});

// ---------------------------------------------------------------- the Platform page's card

async function mfaLoadList() {
  const { data } = await db.auth.mfa.listFactors();
  mfaList = mfaVerified(data && data.all);
}

function mfaCard() {
  if (!mfaList) return "";
  return `<section class="sx-panel" style="${lit("violet")}">
      <header><h3>Two-step sign-in</h3></header>
      <p class="note">Signing in here takes your password and a code from one of these. Keep a second, on another phone or in a
        password manager, in case you lose the first.</p>
      <div class="mfa-list">${mfaList.map(f => `<div><b>Authenticator app</b>
          <span class="note">added ${esc(pfWhen(f.created_at))}</span>
          ${mfaList.length > 1 ? `<button type="button" class="pdf" data-mfa="remove" data-id="${esc(f.id)}">Remove</button>` : ""}</div>`).join("")}</div>
      ${mfaSaid ? `<p class="note" role="status">${esc(mfaSaid)}</p>` : ""}
      ${mfaAdding ? `<div class="mfa-add">${mfaSetupHtml()}
          <button type="button" class="ghost" data-mfa="cancel">Cancel</button></div>`
        : `<div class="pf-actions"><button type="button" class="ghost" data-mfa="add">Add another</button></div>`}
    </section>`;
}
