// Platform (migration 0138, multi-org step 4)
//
// The page above every company, for platform owners: the companies, with
// their people and when they were last in; a new company; the accounts
// waiting to be placed in one; and the log of what was done here. A platform
// owner belongs to no company, so this is all they see; the database decides
// who that is (platform_owners), and every question here is a platform_*()
// function that refuses anyone else.

let pfCompanies = [], pfWaiting = [], pfLog = [], pfPeople = {}, pfError = null;
let pfOpen = null, pfBusy = false, pfMessage = "", pfProblem = "";
// Each company's signed usage agreements (0184), by company, and why there
// are none to show when the migration hasn't run.
let pfAgreements = {}, pfAgreementsNote = "";
// Whether Wallet cards can be signed (0208), and until when: Apple's
// certificate lasts about a year. Null when the function isn't there to ask.
let pfWallet = null;

async function loadPlatform() {
  if (!platformOwner) return;
  const [companies, waiting, log, agreements, wallet] = await Promise.all([
    db.rpc("platform_companies"), db.rpc("platform_people", { target: null }), db.rpc("platform_recent_log", { how_many: 40 }),
    db.rpc("platform_agreements", { target: null }), db.functions.invoke("wallet", { body: { action: "setup" } }).catch(() => ({})),
    mfaLoadList(), loadProgram609()]);
  pfWallet = wallet.data && "ready" in wallet.data ? wallet.data : null;
  pfError = (companies.error || waiting.error || log.error || {}).message || null;
  pfCompanies = companies.data || [];
  pfWaiting = waiting.data || [];
  pfLog = log.data || [];
  pfAgreements = {};
  (agreements.data || []).forEach(a => (pfAgreements[a.company_id] = pfAgreements[a.company_id] || []).push(a));
  pfAgreementsNote = !agreements.error ? ""
    : /platform_agreements|does not exist|schema cache/i.test(agreements.error.message)
      ? "Run migration 0184_usage_agreements.sql in the SQL editor to keep usage agreements here." : agreements.error.message;
  if (pfOpen) await pfLoadPeople(pfOpen);
  // How many IDs wait on the 609 Program page, in the sidebar.
  if (noCompany()) renderAppNav(viewShown);
}

async function pfLoadPeople(id) {
  const { data, error } = await db.rpc("platform_people", { target: id });
  pfPeople[id] = error ? [] : data || [];
}

const pfWhen = (at) => at ? new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "never";
const pfSize = (bytes) => bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(1)} GB`
  : bytes >= 1048576 ? `${Math.round(bytes / 1048576)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes || 0} bytes`;
const pfSlug = (name) => String(name || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

function platformView() {
  setTimeout(() => { if (!pfCompanies.length && !pfError) loadPlatform().then(renderPlatformBody); });
  return hero("Platform", "Every company on Agri-Barn, the accounts waiting for one, and what's been done here.")
    + `<div id="platformBody">${platformBody()}</div>`;
}

function renderPlatformBody() {
  const box = $("platformBody");
  if (box) box.innerHTML = platformBody();
}

function platformBody() {
  if (pfError) {
    return `<div class="card"><p class="error">${esc(/platform_|does not exist|schema cache/i.test(pfError)
      ? "Run migration 0138_platform.sql in the SQL editor, then reload this page." : pfError)}</p></div>`;
  }
  const people = pfCompanies.reduce((n, c) => n + Number(c.active || 0), 0);
  const unsigned = pfAgreementsNote ? 0
    : pfCompanies.filter(c => !c.deactivated_at && pfAgreementState(c.id).kind !== "current").length;
  return `<div class="sx cab-admin" style="${lit("teal")}">
    <div class="sx-tiles" style="--n:4">
      ${cabTile(pfCompanies.length === 1 ? "Company" : "Companies", sxNum(pfCompanies.length), "on Agri-Barn", { colour: "teal" })}
      ${cabTile("Active people", sxNum(people), "in all of them", { colour: "slate" })}
      ${cabTile("Accounts waiting", sxNum(pfWaiting.length), "to be put in a company", { colour: "amber", hot: pfWaiting.length > 0 })}
      ${cabTile("Agreements", sxNum(unsigned), "ending, ended or missing", { colour: "red", hot: unsigned > 0 })}
    </div>
    ${pfMessage ? `<p class="pf-ok">${esc(pfMessage)}</p>` : ""}
    ${pfProblem ? `<p class="error" role="alert">${esc(pfProblem)}</p>` : ""}
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>Companies</h3><span>${pfCompanies.length}</span></header>
      <div class="pf-companies">${pfCompanies.map(pfCompanyCard).join("") || `<p class="sx-empty">None yet.</p>`}</div>
    </section>
    ${pfWaitingCard()}
    ${pfNewCompanyCard()}
    ${pfWalletCard()}
    ${pfGoogleCard()}
    ${mfaCard()}
    ${pfLogCard()}
  </div>
  <div class="sx cab-admin how">${howPanel(PF_HOW, HELP_PAGES.platform)}</div>`;
}

const PF_HOW = [
  ["A new company", [
    "Make it here. Its short name is its id everywhere, so it can't change later. The name and legal name can.",
    "Then make its first owner's account in Supabase, under Authentication, with an email at one of its domains. That puts them in it by themselves. If not, they show under <b>Accounts waiting</b>.",
    "From there it's theirs: they set up their own locations, people and logos on Admin."]],
  ["Opening a company as its owner", [
    "For helping, two hours at most. You see and can change what its owners can, on the web page only.",
    "Everything you change is logged, with why you came, and its owners read that on Admin, Company."]],
  ["Usage agreements", [
    "<b>Download to sign</b> makes a PDF with the Terms of Service exactly as they read today. There are no prices in it.",
    "Add the signed copy with the day it ends. The one that ends last counts, and it turns amber 60 days before."]],
  ["Deactivating", [
    "Its people are signed out and see nothing: no new accounts, no join slips, no notifications. Nothing is deleted, and Reactivate puts it all back."]],
  [INSPECT_APP_NAME, [
    `A company that uses both can be linked by its organization's id there. ${INSPECT_APP_NAME} has to name the company back before anyone gets in.`]],
  ["Section 609 program", [
    "Prime Theory Labs' own certification. Each company has its own switch, off until you turn it on here.",
    `The IDs to check, the people, the course and the test are on the <button type="button" class="cab-goto" data-view="program609">609 Program page</button>.`]],
  ["SCORM courses", [
    `Each company has its own switch, off until you turn it on, and a number of courses it can have. One course can be up to ${SCORM_MAX_MB} MB unzipped.`,
    "Switched off, nothing new can be uploaded and no course can be given a newer version. What's there already still plays, and everyone's results stay.",
    "Videos, documents and tests made on the page don't count, and every company has those."]],
  ["Wallet cards", [
    "People add their forklift, crane and rigging, and EPA 609 certifications to Apple Wallet from My Certifications, on an iPhone. Every company has it.",
    "Apple's cards are signed with a certificate Apple gives us for about a year. Its panel here says until when, and turns amber 45 days before.",
    "On an Android phone or a computer it's Google Wallet instead, for the people named in Supabase until Google approves our cards. Its panel here asks Google each time this page opens."]],
  ["Signing in here", [
    "It takes your password and a code from an authenticator app. Keep a second authenticator, so losing a phone doesn't lock you out."]]
];

function pfCompanyCard(c) {
  const open = pfOpen === c.id;
  return `<div class="pf-company ${open ? "open" : ""}${c.deactivated_at ? " off" : ""}">
      <button type="button" class="pf-company-head" data-pf-open="${esc(c.id)}" aria-expanded="${open}">
        <span class="pf-company-name"><b>${esc(c.name)}${c.deactivated_at ? ` <span class="badge b-expired">Deactivated</span>` : ""}</b><small>${esc(c.id)}${(c.email_domains || []).length ? ` · ${esc(c.email_domains.join(", "))}` : ""}</small></span>
        <span class="pf-company-facts">
          <span><b>${Number(c.active || 0)}</b> active</span>
          <span><b>${Number(c.owners || 0)}</b> ${Number(c.owners) === 1 ? "owner" : "owners"}</span>
          <span>last in ${esc(pfWhen(c.last_sign_in))}</span>
          <span>${esc(pfSize(Number(c.file_bytes || 0)))} of files</span>
          ${pfAgreementsNote ? "" : (() => { const a = pfAgreementState(c.id); return `<span class="badge ${a.badge}">${esc(a.label)}</span>`; })()}
        </span>
      </button>
      ${open ? pfCompanyDetail(c) : ""}
    </div>`;
}

function pfCompanyDetail(c) {
  const people = pfPeople[c.id];
  return `<div class="pf-detail">
      <div class="pf-fields">
        <div><label for="pfName-${esc(c.id)}">Name</label>
          <input type="text" id="pfName-${esc(c.id)}" maxlength="40" value="${esc(c.name)}"></div>
        <div><label for="pfLegal-${esc(c.id)}">Legal name</label>
          <input type="text" id="pfLegal-${esc(c.id)}" maxlength="80" value="${esc(c.legal_name)}"></div>
        <div class="pf-wide"><label for="pfDomains-${esc(c.id)}">Email domains</label>
          <input type="text" id="pfDomains-${esc(c.id)}" value="${esc((c.email_domains || []).join(", "))}" placeholder="dealer.com, dealer.onmicrosoft.com">
          <p class="note">A new account with one of these lands in this company by itself. Separate them with commas.</p></div>
      </div>
      <div class="pf-actions"><button type="button" data-pf-save="${esc(c.id)}" ${pfBusy ? "disabled" : ""}>Save changes</button>
        <span class="note">Made ${esc(pfWhen(c.created_at))}</span></div>
      ${pfAgreementSection(c)}
      <div class="pf-visit">
        <div><label for="pfWhy-${esc(c.id)}">Open it as its owner, to help</label>
          <input type="text" id="pfWhy-${esc(c.id)}" maxlength="300" placeholder="Why, for its owners: helping set up its locations">
          <p class="note">For two hours at most. You see and can change what its owners can, and everything you change is logged
            for them, with why you came.</p></div>
        <button type="button" class="ghost" data-pf-visit="${esc(c.id)}" ${pfBusy ? "disabled" : ""}>Open as its owner</button>
      </div>
      ${pfActiveSection(c)}
      ${pfInspectSection(c)}
      ${pfScormSection(c)}
      ${pf609Section(c)}
      <h4 class="sub">People</h4>
      ${!people ? `<p class="note">Loading…</p>` : !people.length ? `<p class="note">Nobody yet. Place its first owner from Accounts waiting.</p>` : `
      <div class="lc-scroll grows"><table class="lc-table pf-table">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Location</th><th>Last in</th></tr></thead>
        <tbody>${people.map(p => `<tr class="${p.deactivated_at ? "pf-gone" : ""}">
          <td>${esc(p.full_name || "No name yet")}${p.deactivated_at ? ` <span class="badge b-none">Deactivated</span>` : ""}</td>
          <td>${esc(p.email || "")}</td><td>${esc(p.role)}</td><td>${esc(p.location || "—")}</td>
          <td>${esc(pfWhen(p.last_sign_in))}</td></tr>`).join("")}</tbody>
      </table></div>`}
    </div>`;
}

// A company's usage agreement (0184): the one that ends last is its
// agreement. Within 60 days of ending, it's time to send the next.
const PF_AGREEMENT_MB = 20;   // the platform-agreements bucket's own limit
const PF_AGREEMENT_TYPES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

function pfDaysUntil(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if (!m) return null;
  const now = new Date();
  return Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}

// A year on from a "YYYY-MM-DD", the same day.
function pfYearOn(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${+m[1] + 1}-${m[2]}-${m[3] === "29" && m[2] === "02" ? "28" : m[3]}` : "";
}

function pfAgreementState(id) {
  const latest = (pfAgreements[id] || []).reduce((best, a) => !best || a.expires_on > best.expires_on ? a : best, null);
  if (!latest) return { kind: "none", badge: "b-none", label: "No agreement" };
  const days = pfDaysUntil(latest.expires_on);
  if (days < 0) return { kind: "ended", badge: "b-expired", label: `Agreement ended ${newsDate(latest.expires_on)}`, latest };
  if (days <= 60) {
    return { kind: "ending", badge: "b-expiring", latest,
      label: days === 0 ? "Agreement ends today" : `Agreement ends in ${days} ${days === 1 ? "day" : "days"}` };
  }
  return { kind: "current", badge: "b-current", label: `Agreement to ${newsDate(latest.expires_on)}`, latest };
}

function pfAgreementSection(c) {
  const id = esc(c.id);
  if (pfAgreementsNote) return `<h4 class="sub">Usage agreement</h4><p class="note">${esc(pfAgreementsNote)}</p>`;
  const rows = pfAgreements[c.id] || [], state = pfAgreementState(c.id), today = todayISO();
  return `<h4 class="sub">Usage agreement</h4>
      <p class="pf-agree-state"><span class="badge ${state.badge}">${esc(state.label)}</span>
        ${state.kind === "none" ? `<span class="note">Nothing signed on file yet.</span>`
          : state.kind !== "current" ? `<span class="note">Send the next one to sign.</span>` : ""}</p>
      ${rows.length ? `<ul class="pf-agreements">${rows.map(a => `<li>
          <span><button type="button" class="linkish" data-pf-ag-open="${esc(a.id)}">${esc(a.file_name || "Signed agreement")}</button>
            <small>${a.signed_on ? `Signed ${esc(newsDate(a.signed_on))} · ` : ""}ends ${esc(newsDate(a.expires_on))} · added
              ${esc(pfWhen(a.added_at))}${a.added_by_name ? ` by ${esc(a.added_by_name)}` : ""}</small>
            ${a.note ? `<small class="pf-agree-note">${esc(a.note)}</small>` : ""}</span>
          <button type="button" class="pf-danger pf-small" data-pf-ag-remove="${esc(a.id)}" ${pfBusy ? "disabled" : ""}>Remove</button>
        </li>`).join("")}</ul>` : ""}
      <div class="pf-agree-forms">
        <div class="pf-agree-box">
          <b>Send one to sign</b>
          <p class="note">A PDF for ${esc(c.legal_name || c.name)} to sign: the agreement to use Agri-Barn, with the Terms of Service
            as they read today. No prices: fees are agreed separately.</p>
          <div class="pf-fields">
            <div><label for="pfAgStart-${id}">Starts</label><input type="date" id="pfAgStart-${id}" value="${esc(today)}"></div>
            <div><label for="pfAgEnd-${id}">Ends</label><input type="date" id="pfAgEnd-${id}" value="${esc(pfYearOn(today))}"></div>
          </div>
          <p class="note">Printed on it. Leave them empty to fill in by hand.</p>
          <div class="pf-actions"><button type="button" class="ghost" data-pf-ag-download="${id}">Download to sign</button></div>
        </div>
        <div class="pf-agree-box">
          <b>Add the signed copy</b>
          <div class="pf-fields">
            <div class="pf-wide"><label for="pfAgFile-${id}">Signed agreement</label>
              <input type="file" id="pfAgFile-${id}" accept="application/pdf,image/jpeg,image/png">
              <p class="note">A PDF, or a scan as JPEG or PNG, up to ${PF_AGREEMENT_MB} MB.</p></div>
            <div><label for="pfAgSigned-${id}">Signed on</label><input type="date" id="pfAgSigned-${id}" max="${esc(today)}"></div>
            <div><label for="pfAgEnds-${id}">Ends on</label><input type="date" id="pfAgEnds-${id}"></div>
            <div class="pf-wide"><label for="pfAgNote-${id}">Note <span class="note">(optional, only the platform sees it)</span></label>
              <input type="text" id="pfAgNote-${id}" maxlength="300" placeholder="Signed by their general manager"></div>
          </div>
          <div class="pf-actions"><button type="button" data-pf-ag-add="${id}" ${pfBusy ? "disabled" : ""}>Add agreement</button></div>
        </div>
      </div>`;
}

// Opened straight away so the browser doesn't take it for a pop-up, then pointed at the file.
async function pfOpenAgreement(agreement) {
  const tab = window.open("", "_blank");
  const { data, error } = await db.storage.from("platform-agreements").createSignedUrl(agreement.file_path, 600);
  if (error || !data) { if (tab) tab.close(); pfProblem = error ? error.message : "The agreement couldn't be opened."; return renderPlatformBody(); }
  if (tab) tab.location = data.signedUrl; else window.location.href = data.signedUrl;
}

async function pfAddAgreement(c) {
  const id = c.id, file = ($("pfAgFile-" + id).files || [])[0];
  const signed = $("pfAgSigned-" + id).value, ends = $("pfAgEnds-" + id).value, note = $("pfAgNote-" + id).value.trim();
  const ext = file && PF_AGREEMENT_TYPES[file.type];
  pfProblem = !file ? "Choose the signed agreement's file."
    : !ext ? "The signed agreement has to be a PDF, or a scan as JPEG or PNG."
    : file.size > PF_AGREEMENT_MB * 1048576 ? `That file is over ${PF_AGREEMENT_MB} MB.`
    : !ends ? "Say when the agreement ends."
    : signed && signed > todayISO() ? "An agreement can't have been signed after today."
    : signed && ends <= signed ? "An agreement ends after the day it was signed." : "";
  if (pfProblem) return renderPlatformBody();
  const path = `${id}/${crypto.randomUUID()}.${ext}`;
  pfRun(async () => {
    const up = await db.storage.from("platform-agreements").upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) return up;
    const made = await db.rpc("platform_add_agreement", { target: id, path, name: file.name, signed: signed || null,
      expires: ends, why: note });
    if (made.error) await db.storage.from("platform-agreements").remove([path]);
    return made;
  }, `${c.name}'s agreement is on file, ending ${newsDate(ends)}.`);
}

// Deactivating a company (0158): its people are signed out and see nothing
// until it's reactivated. Nothing is deleted. The reason goes in the log its
// owners read.
function pfActiveSection(c) {
  if (!("deactivated_at" in c)) {
    return `<p class="note pf-switch">Run migration 0158_company_deactivation.sql in the SQL editor to deactivate a company.</p>`;
  }
  if (c.deactivated_at) {
    return `<div class="pf-switch off">
        <div><b>Deactivated ${esc(pfWhen(c.deactivated_at))}</b>${c.deactivated_by_name ? ` by ${esc(c.deactivated_by_name)}` : ""}
          ${c.deactivated_reason ? `<q>${esc(c.deactivated_reason)}</q>` : ""}
          <p class="note">Its people are signed out and see nothing; no new accounts, join slips or notifications. Everything it had
            is still here. You can still open it as its owner.</p></div>
        <button type="button" data-pf-on="${esc(c.id)}" ${pfBusy ? "disabled" : ""}>Reactivate</button>
      </div>`;
  }
  return `<div class="pf-switch">
      <div><label for="pfOffWhy-${esc(c.id)}">Deactivate this company</label>
        <input type="text" id="pfOffWhy-${esc(c.id)}" maxlength="300" placeholder="Why, for its owners: the agreement ended">
        <p class="note">Everyone in it is signed out and sees nothing until it's reactivated: no new accounts, join slips or
          notifications. Nothing is deleted. Its owners read the reason in their log once it's back.</p></div>
      <button type="button" class="pf-danger" data-pf-off="${esc(c.id)}" ${pfBusy ? "disabled" : ""}>Deactivate</button>
    </div>`;
}

// The company's organization in Field Status (0162). Field Status names the
// company back (its setup/agri_barn_link.sql prints the organization's id);
// both have to, before anyone opens it from Agri-Barn. Empty unlinks.
function pfInspectSection(c) {
  if (!("inspect_org" in c)) {
    return `<p class="note pf-switch">Run migration 0162_field_ready_link.sql to link a company to ${esc(INSPECT_APP_NAME)}.</p>`;
  }
  return `<div class="pf-switch">
      <div><label for="pfInspect-${esc(c.id)}">${esc(INSPECT_APP_NAME)} organization</label>
        <input type="text" id="pfInspect-${esc(c.id)}" maxlength="36" spellcheck="false" autocomplete="off"
          value="${esc(c.inspect_org || "")}" placeholder="Its id in ${esc(INSPECT_APP_NAME)}, or empty: not linked">
        <p class="note">${c.inspect_org ? "Linked." : "Not linked."} Its owners tick who may open ${esc(INSPECT_APP_NAME)} from
          Agri-Barn, on People. ${esc(INSPECT_APP_NAME)} has to name this company back (${esc(c.id)}) before anyone gets in.</p></div>
      <button type="button" class="ghost" data-pf-inspect="${esc(c.id)}" ${pfBusy ? "disabled" : ""}>Save link</button>
    </div>`;
}

// Whether the company can upload SCORM courses, and how many (0206). Ones over
// the number, or there when it's switched off, stay and still play.
function pfScormSection(c) {
  if (!("scorm" in c)) {
    return `<p class="note pf-switch">Run migration 0206_course_documents_and_scorm.sql to choose which companies can upload SCORM courses.</p>`;
  }
  const n = Number(c.scorm_courses || 0), id = esc(c.id);
  return `<div class="pf-switch">
      <div><b>SCORM courses: ${c.scorm ? "on" : "off"}</b>
        <p class="note">${c.scorm ? `It has ${n} of the ${c.scorm_limit} it can have. One course can be up to ${SCORM_MAX_MB} MB unzipped.`
          : n ? `Nothing new can be uploaded. The ${n === 1 ? "one it has still plays" : `${n} it has still play`}.`
            : "On, it can upload courses made in Captivate and tools like it. It can make its own with videos, documents and tests either way."}</p>
        ${c.scorm ? `<div class="pf-scorm"><label for="pfScorm-${id}">How many it can have</label>
          <input type="number" id="pfScorm-${id}" min="1" max="100" step="1" value="${esc(c.scorm_limit)}">
          <button type="button" class="ghost" data-pf-scorm-most="${id}" ${pfBusy ? "disabled" : ""}>Save number</button></div>` : ""}</div>
      <button type="button" class="ghost" data-pf-scorm="${id}" ${pfBusy ? "disabled" : ""}>${c.scorm ? "Switch it off" : "Switch it on"}</button>
    </div>`;
}

// Prime Theory Labs' Section 609 program (0205): on, the company's people find
// it in Online Courses on the web page. The 609 Program page runs it.
function pf609Section(c) {
  if (!("course_609" in c)) {
    return `<p class="note pf-switch">Run migration 0205_section_609_program.sql to give a company the Section 609 program.</p>`;
  }
  const inIt = s6pPeople.filter(r => r.company_id === c.id).length;
  return `<div class="pf-switch">
      <div><b>Section 609 program: ${c.course_609 ? "on" : "off"}</b>
        <p class="note">${c.course_609 ? "Its people can register, study and take the test in Online Courses, on the web page."
          : "On, its people can register for Section 609 certification in Online Courses, on the web page."}
          ${inIt ? `${s6Count(inIt, "person has", "people have")} registered.` : ""} ${c.course_609 ? "Off, nothing is deleted."
            : s6p && (!s6p.slides || !s6p.test) ? "Add the slides and questions on the 609 Program page first." : ""}</p></div>
      <button type="button" class="ghost" data-pf-course="${esc(c.id)}" ${pfBusy ? "disabled" : ""}>${c.course_609 ? "Switch it off" : "Switch it on"}</button>
    </div>`;
}

function pfWaitingCard() {
  return `<section class="sx-panel" style="${lit("amber")}">
      <header><h3>Accounts waiting</h3><span>${pfWaiting.length}</span></header>
      <p class="note">Accounts that belong to no company yet: made under Supabase → Authentication → Users with an email no company
        lists. Place each in its company, as an employee, an admin or its owner. Someone already in a company can't be moved.</p>
      ${!pfWaiting.length ? `<p class="sx-empty">None waiting.</p>` : `
      <div class="pf-waiting">${pfWaiting.map(p => `<div class="pf-wait">
          <span class="pf-wait-who"><b>${esc(p.full_name || p.email || "An account")}</b><small>${esc(p.email || "")} · made ${esc(pfWhen(p.created_at))}</small></span>
          <select id="pfTo-${esc(p.id)}" aria-label="Company for ${esc(p.email || "")}">
            ${pfCompanies.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select>
          <select id="pfRole-${esc(p.id)}" aria-label="Role for ${esc(p.email || "")}">
            <option value="employee">Employee</option><option value="admin">Admin</option><option value="owner">Owner</option></select>
          <button type="button" data-pf-place="${esc(p.id)}" ${pfBusy ? "disabled" : ""}>Place</button>
        </div>`).join("")}</div>`}
    </section>`;
}

// Wallet cards are signed with a certificate Apple gives Prime Theory Labs for
// about a year. Run out, none can be added and none already in Wallet updates.
function pfWalletCard() {
  if (!pfWallet) return "";
  const days = pfWallet.ready ? Math.floor((new Date(pfWallet.until) - Date.now()) / 864e5) : -1;
  const soon = days <= 45;
  return `<section class="sx-panel" style="${lit(!soon ? "green" : days < 0 ? "red" : "amber")}">
      <header><h3>Apple Wallet cards</h3><span>${!pfWallet.ready ? "Not set up" : days < 0 ? "Run out" : soon ? "Renew it" : "Working"}</span></header>
      <p class="note">${!pfWallet.ready ? `Cards can't be made: ${esc(pfWallet.why || "the signing secret doesn't read")}.`
        : `Apple's certificate for signing cards ${days < 0 ? "ran out" : "is good until"} ${esc(pfWhen(pfWallet.until))}.`}
        ${!pfWallet.ready ? "Run <code>tools/wallet/wallet-key.sh</code> and put what it makes in Supabase, as <code>WALLET_SIGNING</code>."
          : !soon ? "This turns amber 45 days before."
          : `Run <code>tools/wallet/wallet-key.sh renew</code> and put the new secret in Supabase. ${days < 0 ? "Until then nobody can add a card, and cards already in Wallet don't update."
            : "Once it runs out nobody can add a card, and cards already in Wallet stop updating."}`}
        ${pfWallet.push ? "" : "Phones can't be told when a card changes: the certificate didn't open a connection to Apple."}</p>
    </section>`;
}

// Google's are made with a key Prime Theory Labs has at Google. Until Google has
// looked at our cards it calls each one a test, so only testers are offered one.
function pfGoogleCard() {
  const google = pfWallet && pfWallet.google;
  if (!google) return "";
  const open = google.for === "everyone";
  return `<section class="sx-panel" style="${lit(google.ready ? open ? "green" : "amber" : google.why ? "red" : "steel")}">
      <header><h3>Google Wallet cards</h3><span>${google.ready ? open ? "Working" : "Testing" : google.why ? "Not working" : "Not set up"}</span></header>
      <p class="note">${google.why ? `Google can't be asked for cards: ${esc(google.why)}.`
        : !google.ready ? "Put the service account's key in Supabase, as <code>GOOGLE_WALLET_KEY</code>."
        : open ? "Google takes our key, and everyone with a certification is offered a card."
        : `Google takes our key. ${google.for === "testers" ? "Only the emails in <code>GOOGLE_WALLET_FOR</code>, in Supabase, are offered a card."
          : "Nobody is offered a card yet: put the testers' work emails in Supabase, as <code>GOOGLE_WALLET_FOR</code>."}
          Once Google has approved publishing, make it <code>everyone</code>.`}</p>
    </section>`;
}

function pfNewCompanyCard() {
  return `<section class="sx-panel" style="${lit("green")}">
      <header><h3>New company</h3></header>
      <p class="note">It starts empty. Then: make its first owner's account in Supabase (Authentication → Users), with an email at one of
        its domains so it lands here, or place it from Accounts waiting as its owner. They set up its locations and people from the admin page.</p>
      <div class="pf-fields">
        <div><label for="pfNewName">Name</label><input type="text" id="pfNewName" maxlength="40" placeholder="Ridgeline Ag"></div>
        <div><label for="pfNewLegal">Legal name</label><input type="text" id="pfNewLegal" maxlength="80" placeholder="Ridgeline Ag Supply, Inc."></div>
        <div><label for="pfNewId">Short name</label><input type="text" id="pfNewId" maxlength="40" placeholder="ridgeline-ag">
          <p class="note">Lower case and dashes. It can't change later.</p></div>
        <div><label for="pfNewDomains">Email domains</label><input type="text" id="pfNewDomains" placeholder="ridgelineag.com"></div>
      </div>
      <div class="pf-actions"><button type="button" id="pfCreate" ${pfBusy ? "disabled" : ""}>Make the company</button></div>
    </section>`;
}

function pfLogCard() {
  const name = (id) => (pfCompanies.find(c => c.id === id) || {}).name || id || "";
  const what = pfWhat;
  return `<section class="sx-panel" style="${lit("steel")}">
      <header><h3>What's been done here</h3></header>
      ${!pfLog.length ? `<p class="note">Nothing yet.</p>` : `
      <ul class="pf-log">${pfLog.map(l => `<li><span>${esc(what(l))}${l.company_id ? ` · <b>${esc(name(l.company_id))}</b>` : ""}</span>
        <small>${esc(new Date(l.at).toLocaleString())}${l.by_name ? ` · ${esc(l.by_name)}` : ""}</small></li>`).join("")}</ul>`}
      <p class="note">A company's owners can read what was done to their company.</p>
    </section>`;
}

// One line of the log, in words: shared with Admin -> Company (company.js).
function pfWhat(l) {
  const d = l.detail || {};
  const table = String(d.table || "").replace(/_/g, " ");
  return l.action === "account placed" ? `${d.name || d.email || "An account"} placed as ${d.role}`
    : l.action === "company created" ? "Company made"
    : l.action === "company changed" ? "Company changed"
    : l.action === "company deactivated" ? `Company deactivated${d.reason ? `: ${d.reason}` : ""}`
    : l.action === "company reactivated" ? "Company reactivated"
    : l.action === "agreement added" ? `Usage agreement added${d.expires_on ? `, ending ${newsDate(d.expires_on)}` : ""}`
    : l.action === "agreement removed" ? "Usage agreement removed"
    : l.action === "scorm on" ? `SCORM courses on${d.courses ? `, up to ${d.courses}` : ""}`
    : l.action === "scorm off" ? "SCORM courses switched off"
    : l.action === "609 program on" ? "Section 609 program switched on"
    : l.action === "609 program off" ? "Section 609 program switched off"
    : l.action === "visit started" ? `Visit started${d.reason ? `: ${d.reason}` : ""}`
    : l.action === "visit ended" ? "Visit ended"
    : ["added", "changed", "removed"].includes(l.action)
      ? `${l.action[0].toUpperCase()}${l.action.slice(1)} in ${table}${d.name ? `: ${d.name}` : ""}`
    : l.action;
}

// The bar across the page while a platform owner is visiting a company, and
// back to the Platform when the visit runs out.
function showVisit() {
  const bar = $("visitBar");
  if (!bar) return;
  bar.classList.toggle("hidden", !visit);
  document.body.classList.toggle("visiting", !!visit);
  clearTimeout(showVisit.timer);
  if (!visit) return;
  const until = new Date(visit.ends_at);
  bar.innerHTML = `<span>Visiting <b>${esc(visit.company_name)}</b> as its owner until
      ${esc(until.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))}. Everything you change here is logged for its owners.</span>
    <button type="button" data-pf-leave>Back to the Platform</button>`;
  showVisit.timer = setTimeout(() => location.reload(), Math.max(0, until - Date.now()) + 1000);
}

const pfDomains = (text) => String(text || "").split(/[\s,;]+/).map(d => d.trim().replace(/^@/, "").toLowerCase()).filter(Boolean);

async function pfRun(work, done) {
  pfBusy = true; pfMessage = ""; pfProblem = ""; renderPlatformBody();
  const { error } = await work();
  pfBusy = false;
  if (error) pfProblem = error.message;
  else pfMessage = done;
  await loadPlatform();
  renderPlatformBody();
}

document.addEventListener("click", (e) => {
  const open = e.target.closest("[data-pf-open]");
  if (open) {
    const id = open.dataset.pfOpen;
    pfOpen = pfOpen === id ? null : id;
    renderPlatformBody();
    if (pfOpen && !pfPeople[pfOpen]) pfLoadPeople(pfOpen).then(renderPlatformBody);
    return;
  }
  const save = e.target.closest("[data-pf-save]");
  if (save) {
    const id = save.dataset.pfSave;
    pfRun(() => db.rpc("platform_save_company", { target: id, new_name: $("pfName-" + id).value.trim(),
      new_legal_name: $("pfLegal-" + id).value.trim(), domains: pfDomains($("pfDomains-" + id).value), creating: false }), "Saved.");
    return;
  }
  const place = e.target.closest("[data-pf-place]");
  if (place) {
    const id = place.dataset.pfPlace, to = $("pfTo-" + id).value, role = $("pfRole-" + id).value;
    const who = (pfWaiting.find(p => p.id === id) || {}).email || "this account";
    const where = (pfCompanies.find(c => c.id === to) || {}).name || to;
    if (!confirm(`Place ${who} in ${where} as ${role === "owner" ? "its owner" : `an ${role === "admin" ? "admin" : "employee"}`}? It can't be moved to another company after.`)) return;
    pfOpen = to; delete pfPeople[to];
    pfRun(() => db.rpc("platform_place_person", { person: id, target: to, new_role: role }), `${who} is in ${where} now.`);
    return;
  }
  const go = e.target.closest("[data-pf-visit]");
  if (go) {
    const id = go.dataset.pfVisit;
    pfBusy = true; pfProblem = ""; renderPlatformBody();
    db.rpc("platform_start_visit", { target: id, why: ($("pfWhy-" + id).value || "").trim() }).then(({ error }) => {
      if (error) { pfBusy = false; pfProblem = error.message; renderPlatformBody(); return; }
      location.reload();
    });
    return;
  }
  const link = e.target.closest("[data-pf-inspect]");
  if (link) {
    const id = link.dataset.pfInspect, c = pfCompanies.find(x => x.id === id) || { name: id };
    const org = ($("pfInspect-" + id).value || "").trim().toLowerCase();
    if (org && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(org)) {
      pfProblem = `That isn't a ${INSPECT_APP_NAME} organization id: it looks like 8-4-4-4-12 letters and numbers.`;
      return renderPlatformBody();
    }
    if (!org && c.inspect_org && !confirm(`Unlink ${c.name} from ${INSPECT_APP_NAME}? Nobody can open it from Agri-Barn `
      + `until it's linked again. The ticks stay.`)) return;
    pfRun(() => db.rpc("platform_link_inspect", { target: id, org: org || null }),
      org ? `${c.name} is linked to ${INSPECT_APP_NAME}.` : `${c.name} isn't linked to ${INSPECT_APP_NAME}.`);
    return;
  }
  const scorm = e.target.closest("[data-pf-scorm]");
  if (scorm) {
    const id = scorm.dataset.pfScorm, c = pfCompanies.find(x => x.id === id) || { name: id }, n = Number(c.scorm_courses || 0);
    if (c.scorm && !confirm(`Switch SCORM off for ${c.name}? It can't upload new courses or newer versions until it's on again.${n ? " The courses it has still play." : ""}`)) return;
    pfRun(() => db.rpc("platform_set_scorm", { target: id, turn_on: !c.scorm, how_many: null }), `SCORM courses are ${c.scorm ? "off" : "on"} for ${c.name}.`);
    return;
  }
  const most = e.target.closest("[data-pf-scorm-most]");
  if (most) {
    const id = most.dataset.pfScormMost, c = pfCompanies.find(x => x.id === id) || { name: id };
    const many = Number($("pfScorm-" + id).value);
    if (!Number.isInteger(many) || many < 1 || many > 100) {
      pfProblem = "How many SCORM courses is a whole number from 1 to 100.";
      pfMessage = "";
      renderPlatformBody();
      return;
    }
    pfRun(() => db.rpc("platform_set_scorm", { target: id, turn_on: null, how_many: many }), `${c.name} can have ${many} SCORM ${many === 1 ? "course" : "courses"}.`);
    return;
  }
  const s609 = e.target.closest("[data-pf-course]");
  if (s609) {
    const id = s609.dataset.pfCourse, c = pfCompanies.find(x => x.id === id) || { name: id };
    if (c.course_609 && !confirm(`Switch Section 609 off for ${c.name}? Its people can't study or take the test until it's on again. Nothing is deleted.`)) return;
    pfRun(() => db.rpc("platform_set_609", { target: id, turn_on: !c.course_609 }), `Section 609 is ${c.course_609 ? "off" : "on"} for ${c.name}.`);
    return;
  }
  const off = e.target.closest("[data-pf-off]");
  if (off) {
    const id = off.dataset.pfOff, c = pfCompanies.find(x => x.id === id) || { name: id };
    const why = ($("pfOffWhy-" + id).value || "").trim();
    if (!why) { pfProblem = `Say why ${c.name} is being deactivated. Its owners read it in their log.`; return renderPlatformBody(); }
    const typed = prompt(`Deactivate ${c.name}? Everyone in it is signed out and sees nothing until it's reactivated. `
      + `Nothing is deleted.\n\nType ${id} to deactivate it.`);
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== id) { pfProblem = `That wasn't ${id}, so nothing changed.`; return renderPlatformBody(); }
    pfRun(() => db.rpc("platform_set_company_active", { target: id, active: false, why }), `${c.name} is deactivated.`);
    return;
  }
  const on = e.target.closest("[data-pf-on]");
  if (on) {
    const id = on.dataset.pfOn, c = pfCompanies.find(x => x.id === id) || { name: id };
    if (!confirm(`Reactivate ${c.name}? Its people can sign in again and find everything as it was.`)) return;
    pfRun(() => db.rpc("platform_set_company_active", { target: id, active: true, why: null }), `${c.name} is active again.`);
    return;
  }
  const download = e.target.closest("[data-pf-ag-download]");
  if (download) {
    const id = download.dataset.pfAgDownload, c = pfCompanies.find(x => x.id === id);
    if (!c) return;
    const starts = $("pfAgStart-" + id).value, ends = $("pfAgEnd-" + id).value;
    if (starts && ends && ends <= starts) { pfProblem = "The agreement has to end after it starts."; return renderPlatformBody(); }
    download.disabled = true;
    uaDownload(c, starts, ends).then(file => { pfProblem = ""; pfMessage = `Downloaded ${file}.`; },
      error => { pfMessage = ""; pfProblem = error.message; }).then(renderPlatformBody);
    return;
  }
  const addAgreement = e.target.closest("[data-pf-ag-add]");
  if (addAgreement) {
    const c = pfCompanies.find(x => x.id === addAgreement.dataset.pfAgAdd);
    if (c) pfAddAgreement(c);
    return;
  }
  const openAgreement = e.target.closest("[data-pf-ag-open]");
  if (openAgreement) {
    const a = Object.values(pfAgreements).flat().find(x => x.id === openAgreement.dataset.pfAgOpen);
    if (a) pfOpenAgreement(a);
    return;
  }
  const removeAgreement = e.target.closest("[data-pf-ag-remove]");
  if (removeAgreement) {
    const a = Object.values(pfAgreements).flat().find(x => x.id === removeAgreement.dataset.pfAgRemove);
    if (!a) return;
    const c = pfCompanies.find(x => x.id === a.company_id) || { name: a.company_id };
    if (!confirm(`Remove ${c.name}'s agreement ending ${newsDate(a.expires_on)}? Its file is deleted too. Its owners' log says it was removed.`)) return;
    pfRun(async () => {
      const gone = await db.rpc("platform_remove_agreement", { agreement: a.id });
      if (!gone.error && gone.data) await db.storage.from("platform-agreements").remove([gone.data]);
      return gone;
    }, `${c.name}'s agreement is removed.`);
    return;
  }
  if (e.target.closest("[data-pf-leave]")) {
    db.rpc("platform_end_visit").then(() => location.reload());
    return;
  }
  if (e.target.closest("#pfCreate")) {
    const name = $("pfNewName").value.trim(), legal = $("pfNewLegal").value.trim();
    const id = $("pfNewId").value.trim() || pfSlug(name);
    if (!name || !legal) { pfProblem = "A new company needs a name and a legal name."; return renderPlatformBody(); }
    pfOpen = id;
    pfRun(() => db.rpc("platform_save_company", { target: id, new_name: name, new_legal_name: legal,
      domains: pfDomains($("pfNewDomains").value), creating: true }), `${name} is made.`);
  }
});

// The short name follows the name until it's typed into itself.
document.addEventListener("input", (e) => {
  if (e.target.id === "pfNewName" && $("pfNewId") && !$("pfNewId").dataset.typed) $("pfNewId").value = pfSlug(e.target.value);
  if (e.target.id === "pfNewId") e.target.dataset.typed = "1";
});
