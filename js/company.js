// Company (migration 0133, multi-org step 2)
//
// The admin page's Company tab, for owners: the name everyone sees, the legal
// name at the foot of PDFs, and the app's two logos. Where the name is read
// from, and the built-in Agri-Service that stands in when there's nothing to
// read, is in core.js (company, setCompany).

// The most a logo can be, and a home photo (0161's bucket limit is 3 MB).
const LOGO_MAX_BYTES = 1024 * 1024;
const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
let coBusy = false, coMessage = "", coError = "";
// What the platform did to this company (0138, 0139): companies made, accounts
// placed, visits, and every change made during one.
let coLog = null;

async function loadCompanyLog() {
  const { data, error } = await db.from("platform_log").select("at,by_name,action,detail")
    .eq("company_id", company.id).order("at", { ascending: false }).limit(60);
  coLog = error ? [] : data || [];
}

const COMPANY_LOGOS = [
  { field: "logo_path", file: "logo", title: "Logo, in color",
    where: "On the app's sign-in screens, on white. A PNG; a clear background looks best." },
  { field: "logo_mono_path", file: "mark", title: "Logo, one color",
    where: "On the app's red headers and certificates, drawn in white. A PNG with a clear background: everything that isn't clear turns white." },
  { field: "home_photo_path", file: "home", title: "Home photo", photo: true,
    where: "Behind the home page, in the app and on this page. A JPEG or PNG, taller than it's wide works best on phones, up to 3 MB." }
];

function renderCompanyAdmin() {
  const box = $("companyAdmin");
  if (!box) return;
  if (companyMissing) {
    box.innerHTML = `<div class="sx cab-admin"><section class="sx-panel"><p class="error">Run migration 0133_companies.sql in the SQL editor, then reload this page.</p></section></div>`;
    return;
  }
  const changed = company.updated_at
    ? `Last changed ${esc(new Date(company.updated_at).toLocaleDateString())}${company.updated_by_name ? ` by ${esc(company.updated_by_name)}` : ""}.`
    : "";
  const has = COMPANY_LOGOS.filter(slot => company[slot.field]).length, connected = (on) => on ? "Connected" : "Not yet";
  box.innerHTML = `<div class="sx cab-admin cox" style="${lit("slate")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Setup · Company</span>
        <h2>${esc(company.name)}</h2>
        <p>What the app and this page call your company, how it looks, and the other services it's connected to. Phones pick up a
          change the next time the app's home page opens.</p>
      </div>
    </section>
    <div class="sx-tiles" style="--n:${"motive_company" in company ? 4 : 3}">
      ${cabTile("Pictures", `${has} of ${COMPANY_LOGOS.length}`, has === COMPANY_LOGOS.length ? "Both logos and the home photo" : "Logos and the home photo", { colour: has === COMPANY_LOGOS.length ? "green" : "amber" })}
      ${cabTile("IT tickets", itTicketEmail() ? "On" : "Off", itTicketEmail() ? esc(itTicketEmail()) : "No IT mailbox, so no card", { colour: itTicketEmail() ? "green" : "steel" })}
      ${cabTile("Microsoft 365", connected(company.microsoft_tenant), company.microsoft_tenant ? company.sign_in_microsoft ? "Sign-in with Microsoft is on" : "Sign-in with Microsoft is off" : "People use a password",
        { colour: company.microsoft_tenant ? "green" : "steel" })}
      ${"motive_company" in company ? cabTile("Motive", connected(company.motive_company), company.motive_company ? "Vehicles, mileage and the map" : "No vehicle locations", { colour: company.motive_company ? "green" : "steel" }) : ""}
    </div>
    <section class="sx-panel" style="${lit("slate")}">
      <header><h3>Name</h3><span>${changed}</span></header>
      <div class="co-fields">
        <div><label for="coName">Name</label>
          <input type="text" id="coName" maxlength="40" value="${esc(company.name)}"></div>
        <div><label for="coLegal">Legal name</label>
          <input type="text" id="coLegal" maxlength="80" value="${esc(company.legal_name)}"></div>
      </div>
      <div class="co-actions">
        <button type="button" id="coSave" ${coBusy ? "disabled" : ""}>Save</button>
      </div>
      ${coMessage ? `<p class="co-ok">${esc(coMessage)}</p>` : ""}
      ${coError ? `<p class="error">${esc(coError)}</p>` : ""}
    </section>
    <section class="sx-panel" style="${lit("amber")}">
      <header><h3>Logos and home photo</h3><span>${has} of ${COMPANY_LOGOS.length} added</span></header>
      <div class="co-logos">${COMPANY_LOGOS.map(coLogoSlot).join("")}</div>
      ${lfHtml()}
    </section>
    ${coItCard()}
    ${coFiscalCard()}
    ${coCraneCard()}
    ${coMicrosoftCard()}
    ${coMotiveCard()}
    <section class="sx-panel" style="${lit("steel")}">
      <header><h3>What Agri-Barn's platform did here</h3><span>The last 60</span></header>
      ${coLog === null ? `<p class="note">Loading…</p>` : !coLog.length ? `<p class="note">Nothing yet.</p>` : `
      <ul class="pf-log">${coLog.map(l => `<li><span>${esc(pfWhat(l))}</span>
        <small>${esc(new Date(l.at).toLocaleString())}${l.by_name ? ` · ${esc(l.by_name)}` : ""}</small></li>`).join("")}</ul>`}
    </section>
  </div>`;
  if (coLog === null) loadCompanyLog().then(renderCompanyAdmin);
}

function coLogoSlot(slot) {
  const path = company[slot.field];
  const url = path ? db.storage.from("company-logos").getPublicUrl(path).data.publicUrl : null;
  const mono = slot.field === "logo_mono_path";
  const kind = slot.photo ? "a JPEG or PNG" : "a PNG";
  return `<div class="co-logo">
      <b>${esc(slot.title)}</b>
      <p class="note">${esc(slot.where)}</p>
      <div class="co-preview ${mono ? "co-preview-mono" : ""}${slot.photo ? " co-preview-photo" : ""}">
        ${url ? `<img src="${esc(url)}" alt="${esc(slot.title)}">`
          : `<span>${slot.photo ? "Agri-Barn's evening sky" : "Your company's name"}</span>`}
      </div>
      <div class="co-actions">
        <button type="button" class="btn-secondary" data-co-pick="${esc(slot.field)}" ${coBusy ? "disabled" : ""}>${path ? "Replace" : "Add"} ${kind}</button>
        <input type="file" accept="${slot.photo ? "image/jpeg,image/png" : "image/png"}" id="coFile-${esc(slot.field)}" data-co-logo="${esc(slot.field)}" hidden>
        ${path ? `<button type="button" class="btn-secondary" data-co-remove="${esc(slot.field)}" ${coBusy ? "disabled" : ""}>Remove</button>` : ""}
      </div>
    </div>`;
}

// Where Submit an IT Ticket sends its email (0144), in the app and on this page.
let coItBusy = false, coItMessage = "", coItError = "";
function coItCard() {
  return `<section class="sx-panel" style="${lit("teal")}">
      <header><h3>IT tickets</h3></header>
      <p class="note">The Support Center's <b>Submit an IT Ticket</b> opens an email to this address, filled in with who's asking and
        their location. Leave it empty if ${esc(company.name)} has no IT mailbox, and the card isn't shown.</p>
      <div class="co-fields co-fields-one">
        <div><label for="coIt">IT mailbox</label>
          <input type="email" id="coIt" maxlength="120" placeholder="it@yourcompany.com" value="${esc(company.it_ticket_email || "")}"></div>
      </div>
      <div class="co-actions"><button type="button" id="coItSave" ${coItBusy ? "disabled" : ""}>Save</button></div>
      ${coItMessage ? `<p class="co-ok">${esc(coItMessage)}</p>` : ""}
      ${coItError ? `<p class="error">${esc(coItError)}</p>` : ""}
    </section>`;
}

async function coItSave() {
  const address = $("coIt").value.trim();
  coItMessage = ""; coItError = "";
  if (address && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    coItError = "That doesn't look like an email address."; return renderCompanyAdmin();
  }
  coItBusy = true; renderCompanyAdmin();
  const { error } = await db.from("companies").update({ it_ticket_email: address || null }).eq("id", company.id);
  coItBusy = false;
  if (error) { coItError = /it_ticket_email/.test(error.message) ? "Run migration 0144 first." : error.message; return renderCompanyAdmin(); }
  await coReload();
  coItMessage = address ? `IT tickets go to ${address}. The app picks it up the next time its home page opens.`
    : "No IT mailbox: the Submit an IT Ticket card is hidden.";
  renderCompanyAdmin();
}

// The month the fiscal year starts (0168), for Custom Programs that follow it.
let coFiscalMessage = "", coFiscalError = "";
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
function coFiscalCard() {
  if (company.fiscal_year_starts === undefined) return "";
  const start = company.fiscal_year_starts || 1;
  const end = MONTH_NAMES[(start + 10) % 12];
  return `<section class="sx-panel" style="${lit("green")}">
      <header><h3>Fiscal year</h3><span>${start === 1 ? "The calendar year" : `${MONTH_NAMES[start - 1]} to ${end}`}</span></header>
      <div class="co-fields co-fields-one">
        <div><label for="coFiscal">Starts in</label>
          <select id="coFiscal">${MONTH_NAMES.map((m, i) => `<option value="${i + 1}"${i + 1 === start ? " selected" : ""}>${m}</option>`).join("")}</select></div>
      </div>
      ${coFiscalMessage ? `<p class="co-ok">${esc(coFiscalMessage)}</p>` : ""}
      ${coFiscalError ? `<p class="error">${esc(coFiscalError)}</p>` : ""}
    </section>`;
}

// Whether one yearly crane inspection report covers several things (0204).
let coCraneMessage = "", coCraneError = "";
const CRANE_REPORTS = {
  shared: ["One report can cover several", "Upload it once and tick the cranes it covers, and the rigging hardware if that's in it too."],
  each: ["A report for each", "Every crane has its own report, and so does the rigging hardware."] };
function coCraneCard() {
  if (company.crane_reports === undefined) return "";
  return `<section class="sx-panel" style="${lit("ember")}">
      <header><h3>Yearly crane inspections</h3></header>
      <p class="note">How your outside inspection company gives you its reports, for adding them in the Crane Center.</p>
      <div class="co-picks" role="radiogroup" aria-label="Yearly crane inspection reports">${Object.entries(CRANE_REPORTS).map(([id, [title, text]]) =>
        `<label class="co-pick"><input type="radio" name="coCraneReports" value="${id}"${company.crane_reports === id ? " checked" : ""}>
          <span><b>${title}</b><small>${text}</small></span></label>`).join("")}</div>
      ${coCraneMessage ? `<p class="co-ok">${esc(coCraneMessage)}</p>` : ""}
      ${coCraneError ? `<p class="error">${esc(coCraneError)}</p>` : ""}
    </section>`;
}

// Microsoft 365 (0142): connecting it, and Microsoft sign-in on or off.
// What it says after IT's approval comes back starts as its message.
let coMsLink = "", coMsBusy = false, coMsMessage = "", coMsError = "";
if (window.microsoftResult) ({ ok: coMsMessage, no: coMsError } = window.microsoftResult);
function coMicrosoftCard() {
  const on = !!company.sign_in_microsoft, tenant = company.microsoft_tenant;
  const said = `${coMsMessage ? `<p class="co-ok">${esc(coMsMessage)}</p>` : ""}${coMsError ? `<p class="error">${esc(coMsError)}</p>` : ""}`;
  return `<section class="sx-panel" id="coMicrosoft" style="${lit("slate")}">
      <header><h3>Microsoft 365</h3><span>${tenant ? "Connected" : "Not connected"}</span></header>
      ${tenant ? `
        <p class="note">Connected${company.microsoft_connected_at ? ` ${esc(new Date(company.microsoft_connected_at).toLocaleDateString())}` : ""}${
          company.microsoft_connected_by ? ` by ${esc(company.microsoft_connected_by)}` : ""}. People whose work email is at
          ${esc((company.email_domains || []).join(", ") || "its domains")} and who are on the People list can sign in with their
          Microsoft account: the sign-in screens offer it once they type their email. Anyone already with an account here signs in
          with Microsoft into the account they have.</p>
        <p class="note">The People list can keep itself up to date from Microsoft 365's directory, every night: see
          <b>From Microsoft 365</b> on Admin &rarr; People list.</p>
        <label class="pl-setting"><input type="checkbox" id="coMsOn" ${on ? "checked" : ""}>
          <span><b>Sign in with Microsoft</b> for ${esc(company.name)}.</span></label>
        <div class="co-actions"><button type="button" class="btn-secondary" id="coMsDisconnect" ${coMsBusy ? "disabled" : ""}>Disconnect</button></div>
        ${said}`
      : `
        <p class="note">If ${esc(company.name)} uses Microsoft 365, its people can sign in with their work Microsoft account instead of
          a password, and nobody hands out passwords. It needs your Microsoft 365 administrator to approve Agri-Barn once:
          make the link, send it to them, and they click <b>Accept</b>. Microsoft then tells Agri-Barn which directory they
          run, and its email domains; it may ask them to sign in once more for that.</p>
        <div class="co-actions"><button type="button" id="coMsLink" ${coMsBusy ? "disabled" : ""}>Make a link for IT</button></div>
        ${coMsLink ? `<div class="co-mslink"><input type="text" id="coMsLinkText" readonly value="${esc(coMsLink)}">
          <button type="button" class="btn-secondary" id="coMsCopy">Copy</button></div>
          <p class="note">Good for a week, once. It needs a Global Administrator or Privileged Role Administrator of your Microsoft 365;
            if that's you, open it yourself. When it's approved, this page says so.</p>` : ""}
        ${said}`}
    </section>`;
}

// Motive (0164): the company's vehicles, mileage and locations come into the
// Fleet Center. An owner connects it once, signing in to Motive themselves or
// sending the link to whoever manages their Motive account.
let coMoLink = "", coMoBusy = false, coMoMessage = "", coMoError = "";
if (window.motiveResult) ({ ok: coMoMessage, no: coMoError } = window.motiveResult);
function coMotiveCard() {
  if (!("motive_company" in company)) return "";
  const said = `${coMoMessage ? `<p class="co-ok">${esc(coMoMessage)}</p>` : ""}${coMoError ? `<p class="error">${esc(coMoError)}</p>` : ""}`;
  return `<section class="sx-panel" id="coMotive" style="${lit("teal")}">
      <header><h3>Motive</h3><span>${company.motive_company ? "Connected" : "Not connected"}</span></header>
      ${company.motive_company ? `
        <p class="note">Connected to <b>${esc(company.motive_company_name || "your Motive account")}</b>${
          company.motive_connected_at ? ` ${esc(new Date(company.motive_connected_at).toLocaleDateString())}` : ""}${
          company.motive_connected_by ? ` by ${esc(company.motive_connected_by)}` : ""}. Agri-Barn reads your vehicles, their
          mileage and where they are, and changes nothing in Motive.</p>
        <div class="co-actions"><button type="button" class="btn-secondary" id="coMoDisconnect" ${coMoBusy ? "disabled" : ""}>Disconnect</button></div>
        ${said}`
      : `
        <p class="note">If ${esc(company.name)} uses Motive, connect it once and your vehicles come into the Fleet Center by fleet
          number, their mileage keeps itself up to date, and owners and location admins see where they are on a map. Agri-Barn
          only reads from Motive. It needs someone who manages your Motive account to sign in and approve it.</p>
        <div class="co-actions"><button type="button" id="coMoConnect" ${coMoBusy ? "disabled" : ""}>Connect Motive</button></div>
        ${coMoLink ? `<div class="co-mslink"><input type="text" id="coMoLinkText" readonly value="${esc(coMoLink)}">
          <button type="button" class="btn-secondary" id="coMoCopy">Copy</button>
          <button type="button" id="coMoOpen">Open</button></div>
          <p class="note">Good for a day, once. Open it if you manage your Motive account; otherwise copy it to whoever does.
            When it's approved, this page says so.</p>` : ""}
        ${said}`}
    </section>`;
}

function coConsentLink(state) {
  const q = new URLSearchParams({ client_id: MICROSOFT_CLIENT_ID, scope: "https://graph.microsoft.com/.default",
    redirect_uri: `${SUPABASE_URL}/functions/v1/microsoft-connected`, state });
  return `https://login.microsoftonline.com/organizations/v2.0/adminconsent?${q}`;
}

// Asks for the company again, so what's shown is what was kept.
async function coReload() {
  setCompany(await db.rpc("my_company"));
}

async function coSave() {
  const name = $("coName").value.trim(), legal = $("coLegal").value.trim();
  coMessage = ""; coError = "";
  if (!name || !legal) { coError = "The name and the legal name both need filling in."; return renderCompanyAdmin(); }
  coBusy = true; renderCompanyAdmin();
  const { error } = await db.from("companies").update({ name, legal_name: legal }).eq("id", company.id);
  coBusy = false;
  if (error) { coError = error.message; return renderCompanyAdmin(); }
  await coReload();
  coMessage = "Saved. The app picks it up the next time someone opens its home page.";
  renderCompanyAdmin();
}

async function coSetLogo(field, file) {
  coMessage = ""; coError = "";
  const slot = COMPANY_LOGOS.find(s => s.field === field);
  if (!slot || !file) return;
  const types = slot.photo ? ["image/jpeg", "image/png"] : ["image/png"];
  if (!types.includes(file.type)) { coError = slot.photo ? "A home photo has to be a JPEG or PNG." : "A logo has to be a PNG."; return renderCompanyAdmin(); }
  const most = slot.photo ? PHOTO_MAX_BYTES : LOGO_MAX_BYTES;
  if (file.size > most) { coError = `That picture is over ${slot.photo ? 3 : 1} MB. Save a smaller copy and try again.`; return renderCompanyAdmin(); }
  coBusy = true; renderCompanyAdmin();
  // A new name each time, so the app sees the change and fetches it rather
  // than keeping its copy of the old one.
  const path = `${company.id}/${slot.file}-${Date.now()}.${file.type === "image/jpeg" ? "jpg" : "png"}`;
  const old = company[field];
  const up = await db.storage.from("company-logos").upload(path, file, { contentType: file.type });
  if (up.error) { coBusy = false; coError = up.error.message; return renderCompanyAdmin(); }
  const { error } = await db.from("companies").update({ [field]: path }).eq("id", company.id);
  if (error) {
    await db.storage.from("company-logos").remove([path]);
    coBusy = false;
    coError = /home_photo_path/.test(error.message) ? "Run migration 0161_company_home_photo.sql in the SQL editor first." : error.message;
    return renderCompanyAdmin();
  }
  if (old) await db.storage.from("company-logos").remove([old]);
  await coReload();
  coBusy = false;
  coMessage = slot.photo ? "Home photo saved. It's behind this page's home now, and the app's from the next time its home page opens."
    : `${slot.title} saved. The app shows it from the next time its home page opens.`;
  renderCompanyAdmin();
}

async function coRemoveLogo(field) {
  const slot = COMPANY_LOGOS.find(s => s.field === field);
  if (!slot || !confirm(slot.photo ? "Remove the home photo? The home page goes back to Agri-Barn's evening sky."
    : `Remove "${slot.title}"? Your company's name shows in its place.`)) return;
  coMessage = ""; coError = "";
  coBusy = true; renderCompanyAdmin();
  const old = company[field];
  const { error } = await db.from("companies").update({ [field]: null }).eq("id", company.id);
  if (error) { coBusy = false; coError = error.message; return renderCompanyAdmin(); }
  if (old) await db.storage.from("company-logos").remove([old]);
  await coReload();
  coBusy = false;
  coMessage = slot.photo ? "Removed. The home page shows Agri-Barn's evening sky." : "Removed. Your company's name shows in its place.";
  renderCompanyAdmin();
}

document.addEventListener("click", async (e) => {
  if (e.target.closest("#coMsLink")) {
    coMsMessage = ""; coMsError = ""; coMsBusy = true; renderCompanyAdmin();
    const { data, error } = await db.rpc("start_microsoft_connect");
    coMsBusy = false;
    if (error) { coMsError = error.message; return renderCompanyAdmin(); }
    coMsLink = coConsentLink(data); return renderCompanyAdmin();
  }
  if (e.target.closest("#coMsCopy")) {
    coMsError = "";
    try { await navigator.clipboard.writeText(coMsLink); coMsMessage = "Copied. Send it to your Microsoft 365 administrator."; }
    catch { $("coMsLinkText").select(); coMsMessage = "Select the link and copy it."; }
    return renderCompanyAdmin();
  }
  if (e.target.closest("#coMsDisconnect")) {
    if (!confirm("Disconnect Microsoft 365? Nobody new can join with Microsoft, and the sign-in screens stop offering it. Accounts made with Microsoft stay.")) return;
    coMsMessage = ""; coMsError = "";
    const { error } = await db.rpc("set_microsoft_sign_in", { turn_on: false, disconnect: true });
    if (error) coMsError = error.message; else { await coReload(); coMsMessage = "Microsoft 365 is disconnected."; }
    return renderCompanyAdmin();
  }
  if (e.target.closest("#coMoConnect")) {
    coMoMessage = ""; coMoError = ""; coMoBusy = true; renderCompanyAdmin();
    const { data, error } = await db.functions.invoke("motive", { body: { action: "connect" } });
    let said = data;
    if (error) said = await (error.context && error.context.json ? error.context.json().catch(() => null) : null);
    coMoBusy = false;
    if (!said || !said.url) { coMoError = (said && said.error) || "Motive couldn't be reached. Try again in a minute."; return renderCompanyAdmin(); }
    coMoLink = said.url; return renderCompanyAdmin();
  }
  if (e.target.closest("#coMoOpen")) { location.href = coMoLink; return; }
  if (e.target.closest("#coMoCopy")) {
    coMoError = "";
    try { await navigator.clipboard.writeText(coMoLink); coMoMessage = "Copied. Send it to whoever manages your Motive account."; }
    catch { $("coMoLinkText").select(); coMoMessage = "Select the link and copy it."; }
    return renderCompanyAdmin();
  }
  if (e.target.closest("#coMoDisconnect")) {
    if (!confirm("Disconnect Motive? Vehicles stop updating from it and their locations are forgotten. Nothing in Motive changes.")) return;
    coMoMessage = ""; coMoError = "";
    const { error } = await db.rpc("disconnect_motive");
    if (error) coMoError = error.message; else { await coReload(); coMoMessage = "Motive is disconnected."; }
    return renderCompanyAdmin();
  }
  if (e.target.closest("#coItSave")) return coItSave();
  if (e.target.closest("#coSave")) coSave();
  const pick = e.target.closest("[data-co-pick]");
  if (pick) $("coFile-" + pick.dataset.coPick).click();
  const remove = e.target.closest("[data-co-remove]");
  if (remove) coRemoveLogo(remove.dataset.coRemove);
});
document.addEventListener("change", async (e) => {
  if (e.target.id === "coFiscal") {
    coFiscalMessage = ""; coFiscalError = "";
    const month = Number(e.target.value);
    const { error } = await db.from("companies").update({ fiscal_year_starts: month }).eq("id", company.id);
    if (error) coFiscalError = error.message;
    else { await coReload(); coFiscalMessage = `The fiscal year starts in ${MONTH_NAMES[month - 1]}.`; }
    return renderCompanyAdmin();
  }
  if (e.target.name === "coCraneReports") {
    coCraneMessage = ""; coCraneError = "";
    const { error } = await db.from("companies").update({ crane_reports: e.target.value }).eq("id", company.id);
    if (error) coCraneError = error.message;
    else { await coReload(); coCraneMessage = `Saved: ${CRANE_REPORTS[company.crane_reports][0].toLowerCase()}, here and in the app.`; }
    return renderCompanyAdmin();
  }
  if (e.target.id === "coMsOn") {
    coMsMessage = ""; coMsError = "";
    const { error } = await db.rpc("set_microsoft_sign_in", { turn_on: e.target.checked, disconnect: false });
    if (error) coMsError = error.message; else { await coReload(); coMsMessage = e.target.checked ? "Microsoft sign-in is on." : "Microsoft sign-in is off."; }
    return renderCompanyAdmin();
  }
  const input = e.target.closest("[data-co-logo]");
  if (input) coSetLogo(input.dataset.coLogo, input.files && input.files[0]);
});

HOW_IT_WORKS.company = () => [
  ["The name", [
    "<b>Name</b> is what everyone sees: headings, certificates and reports, in the app and on this page. <b>Legal name</b> goes at the foot of PDFs.",
    "Changing either changes it everywhere from then on. A PDF somebody has already downloaded keeps the old one."]],
  ["Logos and the home photo", [
    "The <b>color logo</b> sits on white, on the app's sign-in screens. The <b>one-color logo</b> is drawn in white on the app's red headers and certificates: everything in it that isn't clear turns white, so it needs a clear background.",
    "A logo is a PNG of up to 1 MB. Without one, your company's name shows in type.",
    "<b>Look</b> reads your website and shows the pictures there that could be your logo. Pick one and it's saved for you: only one with a clear background can be the one-color logo. Nothing changes until you pick.",
    "The <b>home photo</b> is behind the home page, in the app and here: a JPEG or PNG of up to 3 MB. Without one, it's Agri-Barn's evening sky."]],
  ["IT tickets", [
    "<b>Submit an IT Ticket</b> in the Support Center opens an email to this address, with who's asking and their location filled in.",
    "Leave it empty and the card isn't shown, in the app or on this page."]],
  company.fiscal_year_starts !== undefined && ["Fiscal year", [
    `The month it starts, for any ${cabGoto("programs", "program")} set to follow the fiscal year. Starting in January, it's the calendar year. It's saved as you pick it.`]],
  company.crane_reports !== undefined && ["Yearly crane inspections", [
    "<b>One report can cover several:</b> whoever adds it ticks each crane it covers, and the rigging hardware if that's in it. <b>A report for each:</b> every crane gets its own, and so does the rigging hardware.",
    "Pick whichever is how your inspection company sends them. Changing it leaves the reports already added as they are."]],
  ["Microsoft 365", [
    "Connecting it lets people sign in with their work Microsoft account, so there's no password to hand out. Make the link, send it to your Microsoft 365 administrator, and they approve it once. The link works for a week.",
    "Only someone on the People list, with an email at one of your company's domains, can get in that way. Anyone who already has an account here signs in to the same one.",
    `It can also keep the ${cabGoto("peoplelist", "People list")} up to date every night. That's switched on there, not here.`,
    "<b>Disconnect</b> stops both. Accounts made with Microsoft stay, and those people need a password slip to sign in."]],
  "motive_company" in company && ["Motive", [
    "Connecting it brings your vehicles' mileage and locations into the Fleet Center. Someone who manages your Motive account signs in and approves it. The link works for a day.",
    "Agri-Barn only reads from Motive. Owners see every vehicle on the map, and location admins see their locations'.",
    "<b>Disconnect</b> stops the updates and deletes every location Agri-Barn has. The vehicles and their mileage stay."]],
  ["What Agri-Barn's platform did here", [
    "Prime Theory Labs, who make Agri-Barn, can open your company to help, for two hours at a time. Each visit is listed with why they came and every change they made, and so is any account they placed here.",
    "It can't be edited or cleared. Only your company's owners can read it."]]
];
