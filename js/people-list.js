// People list (migration 0140, multi-org step 5)
//
// Who works for the company, kept one of two ways. With Microsoft 365, its
// directory keeps it (0145, below: checked and synced from here, and every night
// by the microsoft-directory function), and only people it doesn't have are
// added by hand. Without, it's kept here: a bulk upload to put everyone on it at
// once (people-upload.js, 0194), then people added, changed (0195) and removed by hand. Who in a feed is who on the list is the
// database's answer (people_list_preview, 0193), and Training Status's people follow the list.
// Leavers are kept, marked as left. The admin page's People list tab is drawn
// here, and join slips are given from it.

let plRows = [], plRuns = [], plError = null, plMissing = false;
let plQuery = "", plFilter = "here", plAdding = false, plMessage = "", plProblem = "";
// Slips given while this page is open (0141). Their codes are shown only now:
// the database keeps a fingerprint, never the code.
let plSlips = [], plSlipBusy = false;
// Who becomes an admin or an owner when they first sign in (0210): owners see it.
let plChosen = new Map();
// The password slips of the last 90 days (0211), for owners: who made one, for whom,
// and whether it was used. Never their codes.
let plPasswordSlips = [], plPasswordSlipsAll = false;
async function plLoadPasswordSlips() {
  const { data, error } = isOwner() ? await db.rpc("recent_password_slips") : { data: [] };
  plPasswordSlips = error ? null : data || [];
}

async function loadEmployees() {
  // Owners see everyone; a location's admins their locations' people (the
  // database decides), for the Location Dashboard's Join slips tab.
  if (!me || !(isOwner() || isLocationAdmin())) return;
  const [rows, runs, nights, chosen] = await Promise.all([
    allRows(() => db.from("employees").select("*").order("last_name").order("first_name").order("id")),
    db.from("employee_runs").select("*").order("at", { ascending: false }).limit(5),
    company.microsoft_tenant && isOwner()
      ? db.from("microsoft_syncs").select("*").order("at", { ascending: false }).limit(1) : { data: [] },
    isOwner() ? db.from("chosen_roles").select("employee_id,role").is("used_at", null) : { data: [] },
    plLoadPasswordSlips()]);
  plMsLast = (!nights.error && nights.data && nights.data[0]) || null;
  plChosen = new Map((chosen.data || []).map(c => [c.employee_id, c.role]));
  plError = rows.error ? rows.error.message : null;
  plMissing = !!rows.error && /does not exist|schema cache/i.test(rows.error.message);
  plRows = rows.error ? [] : rows.data || [];
  plRuns = runs.error ? [] : runs.data || [];
}

// The account that's this person's, by number then email, as the database
// matches them.
function plAccount(e) {
  return people.find(p => e.employee_number && p.employee_number === e.employee_number)
    || people.find(p => e.email && (p.email || "").toLowerCase() === e.email) || null;
}

// People who've left whose account still signs in. Not one that's somebody here's
// now, such as an address given to a new hire.
function plStillIn() {
  const theirs = new Set(plRows.filter(e => e.here && !e.left_off_at).map(e => (plAccount(e) || {}).id).filter(Boolean));
  return plRows.filter(e => {
    const a = !e.here && !e.left_off_at ? plAccount(e) : null;
    return a && !a.deactivated_at && !theirs.has(a.id);
  });
}

function plPasswordSlipsHtml() {
  if (!isOwner() || !plPasswordSlips) return "";
  const when = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const how = (s) => s.used_at ? `<span class="badge b-current">Used</span><small>${esc(when(s.used_at))}</small>`
    : s.withdrawn_at ? `<span class="badge b-none">Canceled</span>`
    : new Date(s.expires_at) < new Date() ? `<span class="badge b-none">Ran out</span>` : `<span class="badge b-expiring">Not used yet</span>`;
  const shown = plPasswordSlipsAll ? plPasswordSlips : plPasswordSlips.slice(0, 8), more = plPasswordSlips.length - shown.length;
  return `<section class="sx-panel" id="plPasswordSlips" style="${lit("slate")}">
      <header><h3>Password slips</h3><span>Last 90 days</span></header>
      <p class="note">A password slip lets whoever has it set a new password for that person's account, so each one is listed here. The person is
        told on their phone when one is made for them, and again when it's used.</p>
      ${!plPasswordSlips.length ? `<p class="sx-empty">None made.</p>` : `<div class="lc-scroll"><table class="lc-table">
        <thead><tr><th>For</th><th>Made</th><th>By</th><th>What came of it</th></tr></thead>
        <tbody>${shown.map(s => `<tr><td><b>${esc(s.full_name || "")}</b><small>${esc(s.location || "")}</small></td>
          <td>${esc(when(s.made_at))}</td><td>${esc(s.made_by_name || "")}</td><td>${how(s)}</td></tr>`).join("")}</tbody></table></div>
        ${more > 0 ? `<div class="pl-actions"><button type="button" class="btn-secondary" data-pl-pwslips-all>Show all ${sxNum(plPasswordSlips.length)}</button></div>` : ""}`}
    </section>`;
}

// What their account signs in with, when that isn't the work email here: a
// number's, one an owner chose, or Microsoft's new one still to come (0196).
function plSignsIn(a, e) {
  const mail = (a.email || "").toLowerCase();
  return mail && e.email && mail !== e.email ? mail.replace(".signin.agri-barn.com", "") : "";
}

const plName = (e) => `${e.first_name || ""} ${e.last_name || ""}`.trim() || e.email || e.person_key;
const plPlace = (e) => locations[e.location_id] || e.store || "";

// Whether Microsoft 365 keeps the list, every night. Then there's no upload:
// the database refuses one (0193).
const plFromMicrosoft = () => !!(company.microsoft_tenant && company.microsoft_sync);

// What a feed would do to the list, worked out by the database as the update
// itself is (0193): who joins, leaves, moves and changes. Nothing is changed.
async function plCheck(people, feed) {
  const slim = people.map(p => ({ person_key: p.person_key || null, microsoft_id: p.microsoft_id || null, employee_number: p.employee_number || null,
    email: p.email || null, other_emails: p.other_emails || [], first_name: p.first_name, last_name: p.last_name, job: p.job || "",
    department: p.department || "", store: p.store || "" }));
  const { data, error } = await db.rpc("people_list_preview", { people: slim, feed });
  if (!error) return data;
  throw new Error(/people_list_preview|schema cache/i.test(error.message)
    ? "Run migration 0193_one_people_list.sql in the SQL editor first, then reload this page." : error.message);
}

// Training Status's people are the list's (0193), so once the list changes the
// page's copy is out of date, and an AGCO dealer's maps may be too.
async function plTrainingFollows() {
  await loadTrainingStatus();
  renderTsLive();
  if (companyHas("agco") && agcoMapsOutOfStep()) {
    const problem = await agcoRebuild();
    if (problem) console.error("redrawing the development maps", problem);
    renderAgcoLive(); renderAgcoTechs();
  }
}

function renderPeopleList() {
  const box = $("peopleListAdmin");
  if (!box) return;
  if (plMissing) {
    box.innerHTML = `<div class="card"><p class="error">Run migration 0140_people_list.sql in the SQL editor, then reload this page.</p></div>`;
    return;
  }
  const leftOff = plRows.filter(e => e.left_off_at);
  const here = plRows.filter(e => e.here && !e.left_off_at), gone = plRows.filter(e => !e.here && !e.left_off_at);
  const noAccount = here.filter(e => !plAccount(e)), needSlip = plNeedsSlip(here);
  const byHand = plRows.filter(e => e.source === "by hand" && !e.left_off_at);
  const stillIn = new Set(plStillIn());
  const q = plQuery.trim().toLowerCase();
  const shown = (plFilter === "left" ? gone : plFilter === "leftoff" ? leftOff : plFilter === "noaccount" ? noAccount : plFilter === "byhand" ? byHand : here)
    .filter(e => !q || [plName(e), e.email, e.employee_number, e.job, plPlace(e)].some(v => String(v || "").toLowerCase().includes(q)));
  const last = plRuns[0];
  const tile = (id, label, n, sub, colour, hot) =>
    cabTile(label, sxNum(n), sub, { colour, data: `data-pl-filter="${id}"`, on: plFilter === id, hot });
  const titles = { here: "Here now", noaccount: "No account yet", byhand: "Added by hand", left: "Left", leftoff: "Left off the list" };

  // With nobody on it yet, the bulk upload comes first.
  const upload = plFromMicrosoft() || !isOwner() ? "" : puCardHtml();

  // The slips sheet is printed, so it stays a plain white card, above the rest.
  const place = listPlace(box, `${plFilter} ${plQuery}`);
  box.innerHTML = plSlipSheet() + `<div class="sx cab-admin pl" style="${lit("teal")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">People · People list</span>
        <h2>${sxNum(here.length)} ${here.length === 1 ? "person" : "people"} here</h2>
        <p>Everyone who works for ${esc(companyName())}, ${plFromMicrosoft() ? "kept up to date by Microsoft 365, every night, and anyone added by hand"
          : "kept here: add everyone at once with a bulk upload, then add and remove people as they come and go"}. Being on it is what lets someone in, with a join slip or Microsoft. Someone who leaves is
          marked as left, and their records are kept. Who can sign in, and what they can do, is on
          <button type="button" class="cab-goto" data-goto-tab="people">Accounts</button>.</p>
      </div>
    </section>
    ${plError && !plMissing ? `<p class="error">${esc(plError)}</p>` : ""}
    ${plMessage ? `<p class="pf-ok">${esc(plMessage)}</p>` : ""}
    ${plProblem ? `<p class="error">${esc(plProblem)}</p>` : ""}
    <div class="sx-tiles" style="--n:${leftOff.length || company.microsoft_tenant ? 5 : 4}">
      ${tile("here", "Here", here.length, "On the list now", "teal")}
      ${tile("noaccount", "No account yet", noAccount.length, !noAccount.length ? "Everyone has one" : !plMicrosoftSignIn() ? "Give them a join slip"
        : needSlip.length ? `${sxNum(needSlip.length)} ${needSlip.length === 1 ? "needs" : "need"} a join slip` : "They can use Microsoft: no slip needed",
        needSlip.length ? "amber" : "green", needSlip.length > 0)}
      ${tile("byhand", "Added by hand", byHand.length, plFromMicrosoft() ? "Microsoft never takes them off" : "One at a time, below", "steel")}
      ${tile("left", "Left", gone.length, stillIn.size ? `${sxNum(stillIn.size)} can still sign in` : "Kept, marked as left", stillIn.size ? "amber" : "muted", stillIn.size > 0)}
      ${leftOff.length || company.microsoft_tenant ? tile("leftoff", "Left off", leftOff.length, "Not people: every update skips them", "slate") : ""}
    </div>

    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>${esc(titles[plFilter] || titles.here)}</h3><span>${sxNum(shown.length)}${q ? " matching" : ""}</span>
        <input type="search" id="plSearch" class="cab-search" placeholder="Search name, number, email, job or location"
          aria-label="Search the People list" value="${esc(plQuery)}"></header>
      ${last ? `<div class="pl-run">
        <span><b>${last.undone_at ? "Undone:" : "Last change:"}</b> ${esc(new Date(last.at).toLocaleString())}${last.file ? ` from ${esc(last.file)}` : ""}
          · ${[[last.joined, "joined"], [last.changed, "changed"], [last.left_list, "left"], [last.back, "back"]]
            .filter(([n]) => n).map(([n, word]) => `${n} ${word}`).join(", ") || "nothing changed"}${last.by_name ? ` · ${esc(last.by_name)}` : ""}</span>
        ${!last.undone_at && last.by_name !== "migration 0140" ? `<button type="button" class="btn-secondary" data-pl-undo>Undo it</button>` : ""}
      </div>` : ""}
      ${plTwice()}
      ${plFilter !== "noaccount" ? "" : plTellHtml(here) + (needSlip.length ? `<div class="pl-actions"><button type="button"
        data-pl-slips-all ${plSlipBusy ? "disabled" : ""}>Join slips for ${plMicrosoftSignIn() ? `the ${needSlip.length} who ${needSlip.length === 1 ? "needs" : "need"} one` : `all ${needSlip.length} with no account`}</button></div>` : "")}
      ${plFilter === "left" && stillIn.size ? `<p class="note pl-leftoff-note"><b>${sxNum(stillIn.size)} of them can still sign in.</b> Deactivate their
        accounts on ${cabGoto("people", "Accounts")}${company.deactivate_leavers ? "" : `, and tick <b>Switch off the account of someone who leaves the list</b>,
        further down this page, so it's done by itself from now on`}.</p>` : ""}
      ${plFilter === "leftoff" ? `<p class="note pl-leftoff-note">Accounts that aren't people, like a test account or a
        shared mailbox. They aren't counted anywhere, can't get a join slip or sign in with Microsoft for a new account, and every
        Microsoft sync and bulk upload skips them. <b>Put back</b> returns someone to the list.</p>` : ""}
      ${!shown.length ? `<p class="sx-empty">Nobody${q ? " matches" : plFilter === "leftoff" ? " left off" : " here"}.</p>` : `
      <div class="lc-scroll"><table class="lc-table pl-table">
        <thead><tr><th>Name</th><th>Job</th><th>Location</th><th>Account</th><th></th></tr></thead>
        <tbody>${shown.map(e => { const a = plAccount(e); return `<tr class="${e.here || stillIn.has(e) ? "" : "pl-gone"}">
          <td><b>${esc(plName(e))}</b><small>${[e.employee_number && `#${e.employee_number}`, e.email].filter(Boolean).map(esc).join(" · ")}</small>${e.left_off_at ? `<small>Left off ${esc(new Date(e.left_off_at).toLocaleDateString())}${
            e.left_off_by_name ? ` by ${esc(e.left_off_by_name)}` : ""}${e.left_off_reason ? `: ${esc(e.left_off_reason)}` : ""}</small>`
            : e.here ? "" : `<small>Left ${esc(new Date(e.left_at).toLocaleDateString())}</small>`}</td>
          <td>${esc(e.job || "")}</td><td>${esc(plPlace(e))}</td>
          <td>${!a ? e.here && !e.left_off_at ? plNoAccountHtml(e) : `<span class="note">None yet</span>` : a.deactivated_at ? `<span class="badge b-none">Switched off</span>`
            : stillIn.has(e) ? `<span class="badge b-expired">Can still sign in</span>` : `<span class="badge b-current">Has one</span>`}
            ${a && !a.deactivated_at && plSignsIn(a, e) ? `<small>Signs in with ${esc(plSignsIn(a, e))}</small>` : ""}
            <small>${e.source === "by hand" ? "Added by hand" : e.source === "microsoft" ? "From Microsoft" : "Uploaded"}</small></td>
          <td class="pl-do"><span class="cab-actions">${e.left_off_at ? (isOwner() ? `<button type="button" class="pdf" data-pl-putback="${esc(e.id)}">Put back</button>` : "")
            : `${plSlipButton(e)}${plRowButtons(e)}`}</span></td>
        </tr>`; }).join("")}</tbody>
      </table></div>`}
    </section>

    ${plFromMicrosoft() ? "" : here.length ? plHandHtml() + upload : upload + plHandHtml()}

    ${company.microsoft_tenant && isOwner() ? plMicrosoftCard() : ""}
    ${plFromMicrosoft() ? plHandHtml() : ""}

    <section class="sx-panel" style="${lit("ember")}">
      <header><h3>When someone leaves</h3></header>
      <label class="pl-setting"><input type="checkbox" id="plDeactivate" ${company.deactivate_leavers ? "checked" : ""}>
        <span><b>Switch off the account of someone who leaves the list</b>, and back on if they return.
          Owners' accounts are never switched off this way. Off, an owner switches accounts off by hand on Accounts.</span></label>
    </section>

    ${plPasswordSlipsHtml()}
  </div>`;
  place();
}

// The locations to pick from, and the one someone's at even if it's closed.
const plPlaceOptions = (at) => allLocations.filter(l => l.is_active !== false || l.id === at)
  .map(l => `<option value="${esc(l.id)}" ${l.id === at ? "selected" : ""}>${esc(l.name)}</option>`).join("");

const plHandHtml = () => `<section class="sx-panel" style="${lit("green")}">
      <header><h3>Add someone by hand</h3></header>
      <p class="sx-sub">${plFromMicrosoft() ? `For someone Microsoft doesn't have yet: a new hire, a contractor. They need an employee
        number or a work email. Type the work email they'll have if you know it: that's how Microsoft finds them here once their account is made.`
        : `A new hire, a contractor, anyone who's started. They need an employee number or a work email.`}</p>
      <div class="pl-fields">
        <div><label for="plFirst">First name</label><input type="text" id="plFirst" maxlength="60"></div>
        <div><label for="plLast">Last name</label><input type="text" id="plLast" maxlength="60"></div>
        <div><label for="plNumber">Employee number</label><input type="text" id="plNumber" maxlength="20"></div>
        <div><label for="plEmail">Work email</label><input type="email" id="plEmail" maxlength="120"></div>
        <div><label for="plJob">Job</label><input type="text" id="plJob" maxlength="80"></div>
        <div><label for="plLocation">Location</label><select id="plLocation"><option value="">—</option>
          ${plPlaceOptions()}</select></div>
      </div>
      <div class="pl-actions"><button type="button" id="plAdd" ${plAdding ? "disabled" : ""}>Add to the list</button></div>
    </section>`;

// What an owner can do to someone on the list. Anyone's details can be edited
// (0195). Microsoft's people come and go with Microsoft, so there they're only
// left off; anyone else is removed and put back here (0194). One typed in by
// mistake can be deleted once removed.
function plRowButtons(e) {
  if (!isOwner()) return "";
  const button = (does, words, title) => `<button type="button" class="pdf" data-pl-${does}="${esc(e.id)}"${title ? ` title="${esc(title)}"` : ""}>${words}</button>`;
  const edit = button("edit", "Edit", "Change their name, number, email, job or location");
  if (e.source === "microsoft" && plFromMicrosoft()) {
    return edit + (e.here ? button("leaveoff", "Leave off", "Not a person: a test account or a shared mailbox. Every update skips them") : "");
  }
  if (e.here) return edit + button("remove", "Remove", "They've left: marked as left, and kept");
  return button("back", "Put back") + edit + (e.source === "by hand" ? button("delete", "Delete", "Added by mistake: gone for good") : "");
}

// Edit (0195): someone's details in a box over the list, so the place in it is
// kept. The database refuses a number or email somebody else has, or one their
// account signs in with, and asks before changing one records are kept under.
const PL_EDIT = { plEdFirst: "first_name", plEdLast: "last_name", plEdNumber: "employee_number", plEdEmail: "email",
  plEdJob: "job", plEdDept: "department", plEdPlace: "location_id" };

function plEditOpen(row) {
  const old = $("plEdit");
  if (old) old.remove();
  const known = (field) => [...new Set(plRows.filter(r => r.here && !r.left_off_at).map(r => r[field]).filter(Boolean))].sort((a, b) => a.localeCompare(b))
    .map(v => `<option value="${esc(v)}"></option>`).join("");
  const text = (id, label, size, more = "") => `<div><label for="${id}">${label}</label><input type="text" id="${id}" maxlength="${size}"
    value="${esc(row[PL_EDIT[id]] || "")}" autocomplete="off" ${more}></div>`;
  const box = document.createElement("dialog");
  box.id = "plEdit"; box.className = "cab-admin pl-edit"; box.setAttribute("aria-labelledby", "plEdTitle");
  box.innerHTML = `<form class="sx-panel" style="${lit("teal")}" novalidate>
      <header><h3 id="plEdTitle">Edit ${esc(plName(row))}</h3></header>
      ${row.source === "microsoft" && plFromMicrosoft() ? `<p class="sx-sub">Microsoft 365 keeps this person: whatever it has for their name, work email,
        job, department and location comes back the next night, so change those there. Their employee number, and anything blank in Microsoft, is kept here.</p>` : ""}
      <div class="pl-fields">
        ${text("plEdFirst", "First name", 60)}${text("plEdLast", "Last name", 60)}
        ${text("plEdNumber", "Employee number", 20)}${text("plEdEmail", "Work email", 120, `inputmode="email" autocapitalize="off" spellcheck="false"`)}
        ${text("plEdJob", "Job", 120, `list="plEdJobs"`)}${text("plEdDept", "Department", 120, `list="plEdDepts"`)}
        <div><label for="plEdPlace">Location</label><select id="plEdPlace"><option value="">—</option>${plPlaceOptions(row.location_id)}</select></div>
      </div>
      <datalist id="plEdJobs">${known("job")}</datalist><datalist id="plEdDepts">${known("department")}</datalist>
      <div id="plEdSays" aria-live="polite"></div>
      <div class="pl-actions pl-edit-do"><button type="submit">Save</button><button type="button" class="ghost" data-pl-edit-close>Cancel</button></div>
    </form>`;
  document.body.append(box);
  const says = $("plEdSays"), form = box.querySelector("form");
  // What was asked is about what was typed then, so typing again takes it back.
  form.addEventListener("input", () => { says.innerHTML = ""; });
  form.addEventListener("submit", (e) => { e.preventDefault(); plEditSave(row, e.submitter && e.submitter.dataset.plEditRecords || null); });
  box.addEventListener("click", (e) => { if (e.target.closest("[data-pl-edit-close]")) box.close(); });
  box.addEventListener("close", () => box.remove());
  box.showModal();
}

async function plEditSave(row, records) {
  const box = $("plEdit"), says = $("plEdSays");
  const details = {};
  Object.entries(PL_EDIT).forEach(([id, field]) => { const v = $(id).value.trim(); if (v !== (row[field] || "")) details[field] = v; });
  const typed = (field) => field in details ? details[field] : row[field] || "";
  const problem = (words) => { says.innerHTML = `<p class="error">${esc(words)}</p>`; };
  if (!Object.keys(details).length) return box.close();
  if (!typed("first_name") && !typed("last_name")) return problem("A person on the list needs a name.");
  if (!typed("employee_number") && !typed("email")) return problem("A person on the list needs an employee number or a work email.");
  const buttons = [...box.querySelectorAll("button")];
  buttons.forEach(b => { b.disabled = true; });
  const { data, error } = await db.rpc("edit_on_people_list", { person: row.id, details, records });
  buttons.forEach(b => { b.disabled = false; });
  if (error) {
    return problem(/edit_on_people_list|schema cache/i.test(error.message)
      ? "Run migration 0195_edit_people.sql in the SQL editor first, then reload this page." : error.message);
  }
  if (data.ask) {
    const one = /^1 [^,]*$/.test(data.ask);
    says.innerHTML = `<div class="pl-ask"><p><b>${esc(data.ask)}</b> ${one ? "is" : "are"} kept under ${esc(data.under)}. Bring ${
        one ? "it" : "them"} along, unless ${one ? "it's" : "they're"} really somebody else's.</p>
      <div class="pl-actions pl-edit-do"><button type="submit" data-pl-edit-records="move">Bring ${one ? "it" : "them"} along</button>
        <button type="submit" class="ghost" data-pl-edit-records="leave">Leave ${one ? "it" : "them"} there</button></div></div>`;
    return says.querySelector("button").focus();
  }
  box.close();
  const now = { ...row, ...details }, account = plAccount(row);
  // An employee's account goes to their new location by itself (0207).
  const went = details.location_id && account && account.role === "employee" && !data.account_at
    && account.location_id !== details.location_id;
  await plReload(!data.changed ? `Nothing about ${plName(row)} changed.`
    : `${plName(now)} is updated.${went ? ` Their account is at ${locations[details.location_id] || "their new location"} too.` : ""}${
      data.account_at ? ` Their account is still at ${data.account_at}${account && account.role !== "employee"
        ? `, since ${account.role === "owner" ? "an owner's" : "an admin's"} doesn't move by itself` : ""}: to move it, open Accounts.` : ""}`);
  // There's more to do, so it's brought into view.
  if (data.account_at) document.querySelector("#peopleListAdmin .sx > .pf-ok").scrollIntoView({ block: "center" });
}

// Two rows here now with one work email: someone added by hand and brought by
// a feed as well, from before a feed looked for them by email (0193).
function plTwice() {
  const by = new Map();
  plRows.filter(e => e.here && !e.left_off_at && e.email).forEach(e => by.set(e.email, [...(by.get(e.email) || []), e]));
  const twice = [...by.values()].filter(l => l.length > 1 && l.some(e => e.source === "by hand") && l.some(e => e.source !== "by hand"));
  return !twice.length ? "" : `<p class="error">On the list twice: ${esc(twice.map(l => plName(l[0])).join(", "))}. Search the name and
    press <b>Remove</b> on the one added by hand.</p>`;
}

// Whether someone can make their own account with Microsoft, needing no slip:
// the company signs in with it and their work email is at one of its domains, as
// the database asks (before_user_created, 0142). With Microsoft keeping the list,
// someone its directory doesn't have has no Microsoft account to use.
const plMicrosoftSignIn = () => !!(company.microsoft_tenant && company.sign_in_microsoft);
const plCanUseMicrosoft = (e) => plMicrosoftSignIn() && !!e.email && (company.email_domains || []).includes(e.email.toLowerCase().split("@")[1])
  && (!plFromMicrosoft() || !!e.microsoft_id);
// With no account yet: the ones to give a slip to, and the ones who only need telling.
const plWaiting = (rows) => rows.filter(e => e.here && !e.left_off_at && !plAccount(e) && (e.employee_number || e.email));
const plNeedsSlip = (rows) => plWaiting(rows).filter(e => !plCanUseMicrosoft(e));
const PL_MS_TELL = "Your Agri-Barn account is ready to set up. Open the Agri-Barn app, or go to agri-barn.com. Type your work email, "
  + "then tap Continue with Microsoft and sign in the way you do for work. That's all: no code and no new password.";

// A slip button for someone on the list: a join slip with no account yet, a
// password slip with one. An admin doesn't give password slips for admins or
// owners (the database refuses too).
function plSlipButton(e) {
  if (!e.here || (!e.employee_number && !e.email)) return "";
  const a = plAccount(e);
  if (a && (a.deactivated_at || (["admin", "owner"].includes(a.role) && !isOwner()))) return "";
  return `<button type="button" class="pdf" data-pl-slip="${esc(e.id)}" data-kind="${a ? "password" : "join"}"
    ${plSlipBusy ? "disabled" : ""}>${a ? "Password slip" : "Join slip"}</button>`;
}

// One slip, to print or copy. `from` is the company it's for: the Platform page makes one for another's owner.
function plSlipCard(s, from = companyName()) {
  const until = new Date(s.expires_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return `<div class="pl-slip">
        <div class="pl-slip-head"><b>${esc(from)}</b><span>${s.kind === "password" ? "Password slip" : "Join slip"}${s.location ? ` · ${esc(s.location)}` : ""}</span></div>
        <div class="pl-slip-name">${esc(s.full_name)}</div>
        <div class="pl-slip-code">${esc(s.code)}</div>
        <div class="pl-slip-small">Sign in as <b>${esc(s.sign_in)}</b> · use by ${esc(until)} · works once</div>
        <ol>
          <li>Open the Agri-Barn app on your phone, or go to agri-barn.com.</li>
          <li>Tap <b>Have a join slip?</b> on the sign-in screen and enter the code.</li>
          <li>Check it's your name, then pick ${s.kind === "password" ? "a new" : "your own"} password. Keep this slip private.</li>
        </ol>
      </div>`;
}

// The slips given so far, to print or copy before leaving the page.
function plSlipSheet() {
  if (!plSlips.length) return "";
  return `<div class="card pl-sheet">
      <h2>Slips to hand out (${plSlips.length})</h2>
      <p class="note">These codes are shown only now. Print them, or copy them down, before leaving this page; a lost one is
        replaced by giving a new slip, which cancels the old.</p>
      <div class="pl-actions"><button type="button" data-pl-print>Print slips</button>
        <button type="button" class="btn-secondary" data-pl-clear>Done</button></div>
      <div class="pl-print">${plSlips.map(s => plSlipCard(s)).join("")}</div>
    </div>`;
}

async function plMakeSlips(list) {
  plSlipBusy = true; plProblem = ""; plMessage = "";
  plRedrawSlips();
  const problems = [];
  for (const e of list) {
    const kind = plAccount(e) ? "password" : "join";
    const { data, error } = await db.rpc("make_join_slip", { person: e.id, slip_kind: kind });
    if (error) problems.push(error.message);
    else if (data && data[0]) {
      plSlips = plSlips.filter(s => s.person !== e.id);
      plSlips.push({ ...data[0], kind, person: e.id });
    }
  }
  await plLoadPasswordSlips();
  plSlipBusy = false;
  plProblem = problems.length ? [...new Set(problems)].join(" ") : "";
  plRedrawSlips();
  const sheet = document.querySelector(".pl-sheet");
  if (sheet) sheet.scrollIntoView({ behavior: "smooth", block: "start" });
}

// Names in a sheet or in Microsoft that no location here goes by. Each can be made
// one right there (0210's plan); one that's nearly a name here is more likely a
// slip of the keys, so it starts unticked.
function plNearly(name) {
  const near = (a, b) => {
    let row = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  };
  const key = storeKey(name);
  return allLocations.find(l => near(key, storeKey(l.name)) <= (key.length > 6 ? 2 : 1)) || null;
}
let plPlacesBusy = false;
function plPlacesHtml(pv, feed, also) {
  if (!pv.unplaced.length) return "";
  return `<div class="pl-places"><p><b>${plCount(pv.unplaced.length, "location")} ${feed === "microsoft" ? "in Microsoft" : "in the sheet"} ${pv.unplaced.length === 1 ? "isn't" : "aren't"} here yet.</b>
      ${also} Tick the ones to make. For another name for a location you have, add it to that location's other names on
      <button type="button" class="cab-goto" data-goto-tab="org">Groups &amp; Locations</button> instead.</p>
    ${pv.unplaced.map(u => { const like = plNearly(u.store); return `<label class="check"><input type="checkbox" data-pl-place="${esc(u.store)}"${like ? "" : " checked"}${plPlacesBusy ? " disabled" : ""}>
      <span><b>${esc(u.store)}</b> ${plCount(Number(u.people), "person", "people")}${like ? `. Nearly ${esc(like.name)}: a slip of the keys?` : ""}</span></label>`; }).join("")}
    <div class="row"><button type="button" class="pdf" data-pl-places="${feed}"${plPlacesBusy ? " disabled" : ""}>Make the ticked ones locations</button><span class="msg" role="status"></span></div></div>`;
}
// Each on the time zone most of the others keep: Groups & Locations changes it.
async function plMakePlaces(button) {
  const feed = button.dataset.plPlaces, row = button.closest(".row");
  const names = [...button.closest(".pl-places").querySelectorAll("[data-pl-place]:checked")].map(b => b.dataset.plPlace);
  if (!names.length) return speak(row, "Tick at least one.", true);
  const zones = {};
  allLocations.forEach(l => { if (l.timezone) zones[l.timezone] = (zones[l.timezone] || 0) + 1; });
  const timezone = Object.keys(zones).sort((a, b) => zones[b] - zones[a])[0] || "America/Boise";
  const first = Math.max(0, ...allLocations.map(l => l.sort_order || 0));
  plPlacesBusy = true; speak(row, "Making them…", false);
  const { data, error } = await db.from("locations").insert(names.map((name, i) => ({ id: slugify(name, "-"), name, sort_order: first + (i + 1) * 10, is_active: true, timezone }))).select("id");
  plPlacesBusy = false;
  if (error || !(data || []).length) {
    return speak(row, error ? /duplicate key/i.test(error.message) ? "One of them is a location's short name already. Look on Groups & Locations." : error.message : "Nothing made: only an owner can add locations.", true);
  }
  await loadAll();
  renderOrg();
  const zone = (EVENT_ZONES.find(z => z[0] === timezone) || [timezone, timezone])[1].split(" (")[0];
  try {
    if (feed === "microsoft") plMsPlan = await plCheck(plMsPeople(), "microsoft"); else puSheet.plan = await plCheck(puSheet.people, "upload");
    plProblem = ""; plMessage = `Made ${names.join(", ")}, on ${zone} time. Groups & Locations changes that.`;
  } catch (problem) { plProblem = problem.message; }
  renderPeopleList();
}

// Wherever the slips were given from: the People list or the Location Dashboard.
function plRedrawSlips() {
  renderPeopleList();
  if (typeof renderLocationSlips === "function") renderLocationSlips();
}

// What someone with no account yet does about it, in their row.
const plNoAccountHtml = (e) => plNoAccountYet(e) + (plChosen.has(e.id) ? `<small>Becomes ${plChosen.get(e.id) === "owner" ? "an owner" : "an admin"} when they sign in</small>` : "");
const plNoAccountYet = (e) => !e.employee_number && !e.email ? `<span class="note">None yet: needs a number or email first</span>`
  : !plMicrosoftSignIn() ? `<span class="note">None yet</span>`
  : plCanUseMicrosoft(e) ? `<span class="note">None yet: can use Microsoft</span>` : `<span class="cab-tag pl-tag-slip">Needs a join slip</span>`;

// The ones Microsoft lets in: nobody has to give them anything, only say so.
// The app sends no email, so it's copied into the admin's own.
function plTellHtml(rows) {
  const can = plWaiting(rows).filter(plCanUseMicrosoft), emails = can.map(e => e.email);
  if (!can.length) return "";
  return `<div class="pl-tell"><p><b>${can.length === 1 ? `${esc(plName(can[0]))} doesn't` : `${sxNum(can.length)} of them don't`} need a slip.</b>
      They type their work email on the sign-in screen and tap <b>Continue with Microsoft</b>, and their account is made. They only need telling:</p>
    <div class="row"><button type="button" class="pdf" data-pl-copy="${esc(emails.join("; "))}" data-said="Copied. Paste them into BCC.">Copy ${can.length === 1 ? "their email" : `their ${can.length} emails`}</button>
      <button type="button" class="pdf" data-pl-copy="${esc(PL_MS_TELL)}" data-said="Copied. Paste it into your email.">Copy what to tell them</button><span class="msg" role="status"></span></div></div>`;
}

// The Location Dashboard's Join slips tab: this location's people, for its admins.
function renderLocationSlips() {
  const box = $("locationSlips");
  if (!box) return;
  if (plMissing) {
    box.innerHTML = `<div class="card"><p class="error">Run migration 0140_people_list.sql in the SQL editor, then reload this page.</p></div>`;
    return;
  }
  const loc = lxCurrent();
  const everyone = plRows.filter(e => e.here && !e.left_off_at && e.location_id === loc);
  const waiting = plWaiting(everyone), needSlip = plNeedsSlip(everyone), ms = plMicrosoftSignIn();
  // The ones to do something about first.
  const here = [...needSlip, ...everyone.filter(e => !needSlip.includes(e))];
  // The Field Status tick (0162), for an employee here with an account, at a
  // company linked to it: an admin gives it to their location's employees.
  const tickCell = (a) => {
    if (!a || a.deactivated_at || a.role !== "employee" || !companyLinkedToInspect()) return "";
    if (!inspectTicks) {
      if (!inspectTicksLoading) loadInspectTicks();
      return "";
    }
    const on = !!(inspectTicks[a.id] || {}).inspect_access;
    return `<label class="check" style="margin:6px 0 0;font-size:12.5px;white-space:nowrap">
      <input type="checkbox" data-inspect-for="${esc(a.id)}"${on ? " checked" : ""}> Opens ${esc(INSPECT_APP_NAME)}</label>`;
  };
  const place = listPlace(box, loc);
  box.innerHTML = plSlipSheet() + `<div class="sx cab-admin lx" style="${lit("slate")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">${esc(lxName())} · Join slips</span>
        <h2>${!waiting.length ? "Everyone here has an account" : !ms ? `${sxNum(waiting.length)} with no account yet`
          : needSlip.length ? `${sxNum(needSlip.length)} ${needSlip.length === 1 ? "needs" : "need"} a join slip` : "Nobody here needs a slip"}</h2>
        ${ms ? `<p>${esc(companyName())} signs in with Microsoft, so most people make their own account with their work email and need
          nothing from you. A join slip is for someone Microsoft can't let in, like a person with no work email: a code they type into
          the app to make their account and pick a password. It lasts 14 days and works once, and giving a new one cancels the last.</p>
        <p>A <b>password slip</b> is for someone who signs in with an Agri-Barn password and has forgotten it. Someone who uses
          Microsoft goes to your IT for that.</p>`
        : `<p>Someone here with no account yet gets a join slip: a code they type into the app to make their own account and
          password. Someone who's forgotten their password gets a password slip. Each lasts 14 days and works once; giving a
          new one cancels the last.</p>`}
      </div>
    </section>
    ${plProblem ? `<p class="error">${esc(plProblem)}</p>` : ""}
    <div class="sx-tiles" style="--n:${ms ? 4 : 3}">
      ${cabTile("On the list", sxNum(here.length), `at ${esc(lxName())}`, { colour: "slate", data: 'data-sx-go=""' })}
      ${cabTile("Have an account", sxNum(here.filter(e => plAccount(e)).length), "Can sign in", { colour: "green", data: 'data-sx-go=""' })}
      ${ms ? cabTile("Can use Microsoft", sxNum(waiting.length - needSlip.length), "No account yet, and no slip needed", { colour: "teal", data: 'data-sx-go=""' }) : ""}
      ${cabTile(ms ? "Need a join slip" : "No account yet", sxNum(needSlip.length), needSlip.length ? ms ? "Microsoft can't let them in" : "Give them a join slip" : ms ? "Nobody" : "Nobody waiting",
        { colour: needSlip.length ? "amber" : "green", hot: needSlip.length > 0, data: 'data-sx-go=""' })}
    </div>
    <section class="sx-panel" style="${lit("slate")}">
      <header><h3>People at ${esc(lxName())}</h3><span>${sxNum(here.length)}</span></header>
      ${plTellHtml(here)}
      ${needSlip.length ? `<div class="pl-actions"><button type="button" data-pl-slips-here ${plSlipBusy ? "disabled" : ""}>
        Join slips for ${ms ? `the ${needSlip.length} who ${needSlip.length === 1 ? "needs" : "need"} one` : `all ${needSlip.length} at ${esc(lxName())} with no account`}</button></div>` : ""}
      ${!here.length ? `<p class="sx-empty">Nobody at ${esc(lxName())} on the People list yet.</p>` : `
      <div class="lc-scroll"><table class="lc-table pl-table">
        <thead><tr><th>Name</th><th>Sign in as</th><th>Job</th><th>Account</th><th></th></tr></thead>
        <tbody>${here.map(e => { const a = plAccount(e); return `<tr>
          <td><b>${esc(plName(e))}</b></td><td>${esc(e.email || (e.employee_number ? `${e.employee_number}@${company.id}` : ""))}</td>
          <td>${esc(e.job || "")}</td>
          <td>${!a ? plNoAccountHtml(e) : a.deactivated_at ? `<span class="badge b-none">Switched off</span>` : `<span class="badge b-current">Has one</span>`}${tickCell(a)}</td>
          <td class="pl-do">${plSlipButton(e)}</td></tr>`; }).join("")}</tbody>
      </table></div>`}
    </section>
  </div>`;
  place();
}

// ------------------------------------------------------------ Microsoft 365
// The directory's people, checked here before they change the list (0145,
// 0193). The microsoft-directory function reads Microsoft with the company's
// choices (or the ones being tried); the database says who each one is and what
// would change; and an owner says who anyone left over is: new, the same person
// as someone on the list, or not a person at all. The first update takes the
// list over from the upload. After that the function does it each night, and
// stops for an owner when it would take off too many.
let plMsLast = null, plMsGroups = null, plMsBusy = "", plMsRead = null, plMsMessage = "", plMsProblem = "";
// What the check found (plMsPlan), and what the owner has said about it: who
// someone new is on the list already (plMsSame, email -> employee id), who
// isn't a person (plMsOff, emails), and who stays though Microsoft hasn't got
// them (plMsKeep, employee ids).
let plMsPlan = null, plMsSame = new Map(), plMsOff = new Set(), plMsKeep = new Set();
const PL_MS_PLACES = [["officeLocation", "Office"], ["department", "Department"], ["city", "City"],
  ["companyName", "Company name"], ["none", "Not from Microsoft"]];

// The choices as they stand on the page, saved or not.
function plMsChoices() {
  const who = $("plMsWho"), group = $("plMsGroup");
  const groupId = who && who.value === "group" ? (group && group.value) || company.microsoft_group_id || "" : "";
  return {
    group_id: groupId || null,
    group_name: groupId ? ((plMsGroups || []).find(g => g.id === groupId) || {}).name || company.microsoft_group_name || null : null,
    location_field: ($("plMsPlace") && $("plMsPlace").value) || company.microsoft_location_field || "officeLocation",
    number_field: ($("plMsNumber") && $("plMsNumber").value) || company.microsoft_number_field || "employeeId",
  };
}

// The directory's people, each under whoever on the list the owner said they are.
const plRow = (id) => plRows.find(e => e.id === id) || null;
const plMsPeople = () => (plMsRead ? plMsRead.people : []).map(p => {
  const same = plRow(plMsSame.get(p.email));
  return same ? { ...p, person_key: same.person_key } : p;
});

// People here that the upload brought: until Microsoft's first update takes
// them over, the nights would stop (0193).
const plStillUploads = () => plRows.filter(e => e.here && !e.left_off_at && e.source === "upload").length;

function plMicrosoftCard() {
  const groupMode = plMsGroupMode();
  const groupId = groupMode ? plMsChoices().group_id : null;
  const groups = plMsGroups || (company.microsoft_group_id ? [{ id: company.microsoft_group_id, name: company.microsoft_group_name || "The chosen group" }] : []);
  const last = plMsLast, on = plFromMicrosoft(), waiting = plStillUploads();
  return `<section class="sx-panel" id="plMicrosoft" style="${lit("slate")}">
      <header><h3>From Microsoft 365</h3>${on ? `<span class="badge b-current">On, every night</span>` : ""}</header>
      <p class="note">${on ? `${esc(company.name)}'s Microsoft 365 keeps this list, and Training Status's people with it. Someone added in Microsoft is here by the next morning and can sign in with Microsoft; someone switched off or
          removed there is marked as left. To keep the list here instead, untick the box below.`
        : `${esc(company.name)}'s Microsoft 365 is connected, so its directory can keep this list, and Training Status's people with it.
          <b>Check what it would do</b>, say who anyone left over is, press <b>Update the list now</b>, and then tick
          the box.`}</p>
      <p class="note">A blank in Microsoft never wipes out what's here: someone with no Job title, Office or Employee ID there keeps the job,
        location and employee number they have on this list.</p>
      ${last ? `<p class="${last.ok ? "pl-ms-last" : "error"}"><b>${last.ok ? "Last night" : "The overnight sync stopped"}</b>
        (${esc(new Date(last.at).toLocaleString())}): ${esc(last.note)}${last.ok ? "." : ". Check it below and update the list by hand if it's right."}</p>` : ""}
      <label class="pl-setting"><input type="checkbox" id="plMsSync" ${company.microsoft_sync ? "checked" : ""} ${!on && waiting ? "disabled" : ""}>
        <span><b>Keep the list up to date from Microsoft 365, every night.</b> ${!on && waiting
          ? `Update the list from here once first, so you've seen who it changes: ${plCount(waiting, "person is", "people are")} still from a bulk upload.`
          : `It takes off at most a tenth of the list in one night (and never everyone at a location) without an owner checking it here.`}</span></label>
      <div class="pl-fields">
        <div><label for="plMsWho">Who's on the list</label><select id="plMsWho">
          <option value="everyone" ${groupMode ? "" : "selected"}>Everyone in the directory</option>
          <option value="group" ${groupMode ? "selected" : ""}>Members of one Microsoft group</option></select></div>
        ${groupMode ? `<div><label for="plMsGroup">Group</label><select id="plMsGroup">
          ${!groups.length ? `<option value="">${plMsBusy === "groups" ? "Loading the groups…" : "No groups"}</option>` : ""}
          ${groups.map(g => `<option value="${esc(g.id)}" ${g.id === groupId ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></div>` : ""}
        <div><label for="plMsPlace">Location comes from</label><select id="plMsPlace">
          ${PL_MS_PLACES.map(([v, label]) => `<option value="${v}" ${v === plMsChoices().location_field ? "selected" : ""}>${label}</option>`).join("")}</select></div>
        <div><label for="plMsNumber">Employee number comes from</label><select id="plMsNumber">
          <option value="employeeId" ${plMsChoices().number_field === "employeeId" ? "selected" : ""}>Employee ID</option>
          <option value="none" ${plMsChoices().number_field === "none" ? "selected" : ""}>Not from Microsoft</option></select></div>
      </div>
      <div class="pl-actions">
        <button type="button" class="btn-secondary" id="plMsSave" ${plMsBusy ? "disabled" : ""}>Save these choices</button>
        <button type="button" id="plMsCheck" ${plMsBusy ? "disabled" : ""}>${plMsBusy === "read" ? "Reading Microsoft 365…" : "Check what it would do"}</button>
      </div>
      ${plMsMessage ? `<p class="pf-ok">${esc(plMsMessage)}</p>` : ""}
      ${plMsProblem ? `<p class="error">${esc(plMsProblem)}</p>` : ""}
      ${plMsPlan ? plMsPreviewHtml() : ""}
    </section>`;
}

// What a feed would change about people already here, for its preview: a line
// each, opening to who. Where says where the new job titles come from.
const plMore = (title, rows) => !rows.length ? "" : `<details class="pl-ms-more"><summary>${title}</summary><ul>${rows.map(x => `<li>${x}</li>`).join("")}</ul></details>`;
function plChangesHtml(pv, where) {
  const kind = (id) => ((JOB_KINDS.find(k => k.id === id) || {}).label || id).toLowerCase();
  const place = (id) => esc(locations[id] || "No location");
  return `${pv.technicians_now !== pv.technicians_after ? `<p class="${pv.technicians_after < pv.technicians_now ? "error" : "note"}">Technicians:
        <b>${pv.technicians_now}</b> now, <b>${pv.technicians_after}</b> after. A job title decides who's a technician, as
        <button type="button" class="cab-goto" data-goto-tab="jobs">Jobs</button> says.</p>` : ""}
      ${plMore(`${plCount(pv.jobs.length, "person counts", "people count")} as something else by their job title ${where}`,
        pv.jobs.map(j => `<b>${esc(j.name)}</b>: ${esc(j.from || "no job")} (${esc(kind(j.was))}) to ${esc(j.to)} (${esc(kind(j.now))})`))}
      ${plMore(`${plCount(pv.moved.length, "person moves", "people move")} location`,
        pv.moved.map(m => `<b>${esc(m.name)}</b>: ${place(m.from)} to ${place(m.to)}`).concat(pv.moved.length
          ? ["An employee's account moves with them. An admin's or an owner's stays until you change it on Accounts."] : []))}
      ${plMore(`${plCount(pv.renamed.length, "name changes", "names change")}`, pv.renamed.map(m => `<b>${esc(m.from)}</b> to <b>${esc(m.to)}</b> (${esc(m.email || "")})`))}
      ${plMore(`${plCount((pv.sign_ins || []).length, "account signs", "accounts sign")} in with a new email`, (pv.sign_ins || []).map(s =>
        `<b>${esc(s.name)}</b>: ${esc(s.from)} to ${esc(s.to)}`).concat((pv.sign_ins || []).length ? ["They stay signed in. Whoever uses a password uses the new email with it from then on."] : []))}
      ${plMore(`${plCount(pv.back.length, "person comes", "people come")} back, having left`, pv.back.map(n => `<b>${esc(n)}</b>`))}`;
}

const plCount = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const plMsGroupMode = () => $("plMsWho") ? $("plMsWho").value === "group" : !!company.microsoft_group_id;

// Who'd be taken off as things stand, and whether that's enough to ask about:
// the database's guard, once those being kept are counted as added by hand.
function plMsLeaving() {
  const all = plMsPlan.leaving.map(plRow).filter(Boolean), going = all.filter(e => !plMsKeep.has(e.id));
  const hereNow = plMsPlan.here_now - (all.length - going.length);
  return { all, going, hereNow, ask: !!plMsPlan.emptied || going.length > Math.max(3, Math.ceil(hereNow * 0.1)) };
}

function plMsPreviewHtml() {
  const pv = plMsPlan, out = plMsRead.left_out || {}, off = plMsLeaving();
  const place = (id) => locations[id] || "No location";
  const busy = plMsBusy ? "disabled" : "";
  // Anyone new, and anyone the owner (or the same name) says is someone here already.
  const matched = plMsRead.people.filter(p => plMsSame.has(p.email))
    .map(p => ({ email: p.email, name: `${p.first_name} ${p.last_name}`.trim(), job: p.job, same: plRow(plMsSame.get(p.email)) }));
  const fresh = [...matched, ...pv.joined];
  // Who a new one could be: anyone Microsoft hasn't matched, each only once.
  const spare = [...pv.leaving, ...pv.by_hand].map(plRow).filter(Boolean);
  const who = (p) => `<select data-pl-ms-who="${esc(p.email)}" aria-label="Who ${esc(p.name)} is" ${busy}>
      <option value="new">New to the list</option>
      <option value="off" ${plMsOff.has(p.email) ? "selected" : ""}>Not a person: leave off</option>
      ${p.same || spare.length ? `<optgroup label="The same person as…">${[p.same, ...spare].filter(Boolean).map(e =>
        `<option value="${esc(e.id)}" ${p.same && p.same.id === e.id ? "selected" : ""}>${esc([plName(e), e.employee_number && `#${e.employee_number}`,
          plPlace(e)].filter(Boolean).join(" · "))}</option>`).join("")}</optgroup>` : ""}</select>`;
  const noEmail = new Set((out.no_email || []).map(n => tsNameKey(n, "")));
  const joining = fresh.filter(p => !p.same && !plMsOff.has(p.email)).length;
  return `<div class="pl-ms-preview">
      <p><b>Microsoft has ${plCount(pv.total, "person", "people")}.</b> ${pv.matched === pv.total ? "All" : pv.matched} ${pv.matched === 1 ? "is" : "are"}
        on the list already${pv.joined.length ? `, ${pv.joined.length} ${pv.joined.length === 1 ? "is" : "are"} new` : ""}${off.all.length
          ? `, and ${off.all.length} on the list ${off.all.length === 1 ? "isn't" : "aren't"} in Microsoft` : ""}${pv.skipped
          ? `; ${plCount(pv.skipped, "account")} you've left off ${pv.skipped === 1 ? "is" : "are"} skipped` : ""}.</p>

      ${fresh.length ? `<h4>Not found by their work email (${fresh.length})</h4>
      <p class="note">Say who each one is. ${matched.length ? `${matched.length === 1 ? "One is" : `${matched.length} are`} already matched to someone on
        the list with the same name: check ${matched.length === 1 ? "it's" : "each is"} the same person. ` : ""}A shared mailbox or a system account is
        <b>Not a person</b>: every sync skips it from then on.</p>
      <div class="lc-scroll"><table class="lc-table pl-table pl-ms-table"><thead><tr><th>Name in Microsoft</th><th>Job</th><th>Location</th><th>Who they are</th></tr></thead>
        <tbody>${fresh.map(p => `<tr><td><b>${esc(p.name)}</b><small>${esc(p.email)}</small></td><td>${esc(p.job || (p.same && p.same.job) || "")}</td>
          <td>${esc(p.same ? plPlace(p.same) : place(p.location_id))}</td><td>${who(p)}</td></tr>`).join("")}</tbody></table></div>` : ""}

      ${off.all.length ? `<h4>On the list, not in Microsoft (${off.all.length})</h4>
      <p class="note">They'd be marked as left, and come off Training Status. Tick <b>Keep</b> for anyone who still works here: they stay, as if
        added by hand, until Microsoft has them.
        <button type="button" class="cab-goto" data-pl-ms-keep-all="${off.going.length ? "1" : ""}" ${busy}>${off.going.length ? "Keep everyone" : "Keep nobody"}</button></p>
      <div class="lc-scroll"><table class="lc-table pl-table pl-ms-table"><thead><tr><th>Name</th><th>Number</th><th>Job</th><th>Location</th><th></th></tr></thead>
        <tbody>${off.all.map(e => `<tr><td><b>${esc(plName(e))}</b><small>${esc(e.email || "No email here")}${
          noEmail.has(tsNameKey(e.first_name, e.last_name)) ? ". In Microsoft, with no email there" : ""}</small></td>
          <td>${esc(e.employee_number || "")}</td><td>${esc(e.job || "")}</td><td>${esc(plPlace(e))}</td>
          <td><label class="check"><input type="checkbox" data-pl-ms-keep="${esc(e.id)}" ${plMsKeep.has(e.id) ? "checked" : ""} ${busy}> Keep</label></td></tr>`).join("")}</tbody></table></div>` : ""}

      ${pv.jobs.length || pv.moved.length || pv.renamed.length || (pv.sign_ins || []).length || pv.numbers.length || pv.back.length || pv.unplaced.length || pv.no_place
        || pv.technicians_now !== pv.technicians_after ? `<h4>What else would change</h4>` : ""}
      ${plChangesHtml(pv, "in Microsoft")}
      ${plMore(`${plCount(pv.numbers.length, "Employee ID")} in Microsoft ${pv.numbers.length === 1 ? "isn't" : "aren't"} used`,
        pv.numbers.map(m => `<b>${esc(m.name)}</b>: ${esc(m.theirs)} in Microsoft, ${m.ours ? `${esc(m.ours)} here, which stays` : "which someone else here has"}`))}
      ${plPlacesHtml(pv, "microsoft", "Anyone already on the list keeps the location they have.")}
      ${pv.no_place ? `<p class="note">${plCount(pv.no_place, "person", "people")} would have no location, so ${pv.no_place === 1 ? "is" : "are"} on no
        location's lists: fill in ${esc((PL_MS_PLACES.find(([v]) => v === plMsChoices().location_field) || [])[1] || "Office")} for them in Microsoft.</p>` : ""}
      ${out.no_email && out.no_email.length ? plMore(`${plCount(out.no_email.length, "account")} left out, with no email in Microsoft`,
        out.no_email.map(esc)) : ""}
      ${out.guests || out.switched_off ? `<p class="note">Also left out: ${plCount(out.guests || 0, "guest")} and ${
        plCount(out.switched_off || 0, "account")} switched off in Microsoft.</p>` : ""}

      ${off.ask ? `<label class="pl-setting"><input type="checkbox" id="plMsEveryone">
        <span><b>That's right: go ahead.</b> This marks ${off.going.length} of ${off.hereNow} people as left${
          pv.emptied ? `, and leaves nobody from Microsoft at ${esc(pv.emptied)}` : ""}.</span></label>` : ""}
      <div class="pl-actions"><button type="button" id="plMsApply" ${busy || (pv.total ? "" : "disabled")}>${
        plMsBusy === "apply" ? "Updating the list…" : plMsBusy === "again" ? "Checking…" : "Update the list now"}</button>
        <span class="note">${[joining && `${joining} join`, off.going.length && `${off.going.length} marked as left`,
          plMsOff.size && `${plMsOff.size} left off`].filter(Boolean).join(", ") || "Nobody joins or leaves"}. <b>Undo it</b> takes it back.</span></div>
    </div>`;
}

// What the directory just read would do, with what the owner has said so far.
// The first time, someone new with the same name as one person Microsoft
// hasn't got is taken to be them, for the owner to check.
async function plMsCheck(first) {
  plMsPlan = await plCheck(plMsPeople(), "microsoft");
  if (!first) return;
  const alike = plMsPlan.joined.filter(p => p.like && plRow(p.like));
  if (!alike.length) return;
  alike.forEach(p => plMsSame.set(p.email, p.like));
  plMsPlan = await plCheck(plMsPeople(), "microsoft");
}

function plMsForget() {
  plMsRead = null; plMsPlan = null;
  plMsSame = new Map(); plMsOff = new Set(); plMsKeep = new Set();
}

// The choices kept, for the nights to read Microsoft the same way.
async function plMsSave() {
  const c = plMsChoices();
  if ($("plMsWho").value === "group" && !c.group_id) return "Choose the group.";
  const { error } = await db.from("companies").update({ microsoft_group_id: c.group_id, microsoft_group_name: c.group_name,
    microsoft_location_field: c.location_field, microsoft_number_field: c.number_field }).eq("id", company.id);
  if (error) return /column/.test(error.message) ? "Run migration 0145 first." : error.message;
  setCompany(await db.rpc("my_company"));
  return null;
}

// The list brought up to date with everything said above: those kept, then
// Microsoft's people, then the accounts that aren't people left off.
async function plMsApply() {
  const off = plMsLeaving(), everyone = !!($("plMsEveryone") && $("plMsEveryone").checked);
  if (off.ask && !everyone) return "Tick that it's right to take them off, or keep the ones who still work here.";
  const problem = await plMsSave();
  if (problem) return problem;
  const keep = off.all.filter(e => plMsKeep.has(e.id)).map(e => e.id);
  if (keep.length) {
    const { error } = await db.rpc("keep_on_people_list", { keep });
    if (error) return error.message;
  }
  const { data, error } = await db.rpc("sync_employees", { people: plMsPeople(), feed: "microsoft", file: "Microsoft 365", everyone_confirmed: everyone });
  if (error) return error.message;
  const followed = await plAccountsFollow();
  await loadEmployees();
  const notPeople = [...plMsOff].map(mail => plRows.find(e => e.here && e.email === mail)).filter(Boolean), failed = [];
  for (const e of notPeople) {
    const { error: no } = await db.rpc("leave_off_people_list", { employee: e.id, leave: true, reason: "Not a person" });
    if (no) failed.push(plName(e));
  }
  plMsForget();
  await plReload(`From Microsoft 365: ${data.joined - notPeople.length + failed.length} joined, ${data.changed} changed, ${data.left} left${
    data.back ? `, ${data.back} back` : ""}${notPeople.length - failed.length ? `, ${notPeople.length - failed.length} left off` : ""}${
    data.accounts ? `; ${data.accounts} accounts switched off or on` : ""}.${followed}${failed.length ? ` Not left off: ${failed.join(", ")}. Press Leave off beside each.` : ""}${
    plFromMicrosoft() ? "" : " Now tick Keep the list up to date, under From Microsoft 365, to have it done every night."}`);
  return null;
}

async function plMsCall(body) {
  const { data, error } = await db.functions.invoke("microsoft-directory", { body });
  if (error) {
    let said = error.message;
    try { said = (await error.context.json()).error || said; } catch { /* no body */ }
    throw new Error(/Failed to send|not found|404/i.test(said) ? "The microsoft-directory function isn't deployed yet." : said);
  }
  return data;
}

// After an update from Microsoft, or undoing one (0196): the accounts whose
// email changed take the new one. Answers what to say about it. What doesn't
// go through now is tried tonight.
async function plAccountsFollow() {
  if (!company.microsoft_tenant) return "";
  let said = "";
  try {
    const { changed = 0, waiting = 0 } = await plMsCall({ action: "accounts" }) || {};
    said = (changed ? ` ${plCount(changed, "account signs", "accounts sign")} in with ${changed === 1 ? "its" : "their"} new email now.` : "")
      + (waiting ? ` ${plCount(waiting, "account")} couldn't take ${waiting === 1 ? "its" : "their"} new email yet: it's tried again every night.` : "");
  } catch (err) { console.warn("accounts taking their new email", err); }
  return said;
}

// The accounts again: a change to the list can move one to another location
// (0207), rename it or switch it off or on.
async function plReadAccounts() {
  const { data, error } = await allRows(() => db.from("profiles")
    .select("id,full_name,email,role,location_id,groups,deactivated_at,created_at,employee_number,company_id").order("id"));
  if (!error && data) { people = data; renderPeople(); }
}

async function plMsLoadGroups() {
  if (plMsGroups || plMsBusy) return;
  plMsBusy = "groups"; renderPeopleList();
  try { plMsGroups = (await plMsCall({ action: "groups" })).groups || []; }
  catch (err) { plMsProblem = err.message; plMsGroups = null; }
  plMsBusy = ""; renderPeopleList();
}

async function plReload(message) {
  await Promise.all([loadEmployees(), plReadAccounts()]);
  plMessage = message || ""; plAdding = false;
  // A check from before the list changed no longer says what it would do.
  plMsForget();
  renderPeopleList();
  await plTrainingFollows();
}

// Someone off the list, or back on it, by hand (0194).
async function plSetHere(row, here) {
  plProblem = ""; plMessage = "";
  const { data, error } = await db.rpc("remove_from_people_list", { person: row.id, remove: !here });
  if (error) {
    plProblem = /remove_from_people_list|schema cache/i.test(error.message)
      ? "Run migration 0194_bulk_upload.sql in the SQL editor first, then reload this page." : error.message;
    return renderPeopleList();
  }
  return plReload(`${plName(row)} is ${here ? "back on the list" : "marked as left"}.${data.accounts ? ` Their account is switched ${here ? "back on" : "off"}.` : ""}`);
}

document.addEventListener("click", async (e) => {
  const filter = e.target.closest("[data-pl-filter]");
  if (filter) { plFilter = filter.dataset.plFilter; return renderPeopleList(); }
  if (e.target.closest("#plAdd")) {
    const first = $("plFirst").value.trim(), last = $("plLast").value.trim();
    const number = $("plNumber").value.trim(), email = $("plEmail").value.trim().toLowerCase();
    plProblem = ""; plMessage = "";
    if (!first && !last) { plProblem = "A person on the list needs a name."; return renderPeopleList(); }
    if (!number && !email) { plProblem = "A person on the list needs an employee number or a work email."; return renderPeopleList(); }
    const place = $("plLocation").value;
    plAdding = true; renderPeopleList();
    const { error } = await db.from("employees").insert({ first_name: first, last_name: last, employee_number: number || null,
      email: email || null, job: $("plJob").value.trim(), location_id: place || null,
      store: place ? locations[place] || "" : "", source: "by hand" });
    if (error) {
      const there = plRows.find(r => (number && r.employee_number === tsEmployeeNumber(number)) || (email && r.email === email));
      plAdding = false;
      plProblem = !/duplicate|unique/i.test(error.message) ? error.message
        : there && there.left_off_at ? `${plName(there)} has that employee number or email, and is left off the list. Put back, under Left off, returns them.`
        : there && !there.here ? `${plName(there)} has that employee number or email, and has left. Find them under Left and press Put back.`
        : "Someone with that employee number or email is already on the list.";
      return renderPeopleList();
    }
    return plReload(`${first} ${last}`.trim() + " is on the list.");
  }
  const remove = e.target.closest("[data-pl-remove]");
  if (remove) {
    const row = plRows.find(r => r.id === remove.dataset.plRemove);
    if (!row || !confirm(`Remove ${plName(row)}? They're marked as left and come off Training Status. Their records are kept, and Put back, under Left, `
      + `returns them. ${!plAccount(row) ? "They have no account." : company.deactivate_leavers ? "Their account is switched off."
        : "Their account stays on: switch it off on Accounts if it should go."}`)) return;
    return plSetHere(row, false);
  }
  const edit = e.target.closest("[data-pl-edit]");
  if (edit) {
    const row = plRows.find(r => r.id === edit.dataset.plEdit);
    return row && plEditOpen(row);
  }
  const back = e.target.closest("[data-pl-back]");
  if (back) {
    const row = plRows.find(r => r.id === back.dataset.plBack);
    return row && plSetHere(row, true);
  }
  const gone = e.target.closest("[data-pl-delete]");
  if (gone) {
    const row = plRows.find(r => r.id === gone.dataset.plDelete);
    if (!row || !confirm(`Delete ${plName(row)} from the People list for good? Only for someone added by mistake: someone who worked here stays under Left.`)) return;
    const { error } = await db.from("employees").delete().eq("id", row.id);
    if (error) { plProblem = error.message; return renderPeopleList(); }
    return plReload(`${plName(row)} is deleted from the list.`);
  }
  const leaveOff = e.target.closest("[data-pl-leaveoff]");
  if (leaveOff) {
    const row = plRows.find(r => r.id === leaveOff.dataset.plLeaveoff);
    if (!row) return;
    const reason = prompt(`Leave ${plName(row)} off the People list?\n\nFor an account that isn't a person, like a test account or a shared `
      + "mailbox. They won't be counted anywhere, can't get a join slip or sign in with Microsoft for a new account, and every "
      + "Microsoft sync skips them. An account they already have isn't touched. Put back undoes it.\n\nWhy? (optional)",
      row.job && /test|shared|dummy|demo/i.test(row.job) ? row.job : "Test account");
    if (reason === null) return;
    const { error } = await db.rpc("leave_off_people_list", { employee: row.id, leave: true, reason });
    if (error) { plProblem = /leave_off_people_list/.test(error.message) ? "Run migration 0170_left_off_the_list.sql first." : error.message; return renderPeopleList(); }
    return plReload(`${plName(row)} is left off the list. Every update skips them; Left off has them.`);
  }
  const putBack = e.target.closest("[data-pl-putback]");
  if (putBack) {
    const row = plRows.find(r => r.id === putBack.dataset.plPutback);
    if (!row || !confirm(`Put ${plName(row)} back on the People list? They'll count as a person again, and the next update keeps or `
      + "takes them off as it would anyone.")) return;
    const { error } = await db.rpc("leave_off_people_list", { employee: row.id, leave: false });
    if (error) { plProblem = error.message; return renderPeopleList(); }
    return plReload(`${plName(row)} is back on the list.`);
  }
  const places = e.target.closest("[data-pl-places]");
  if (places) return plMakePlaces(places);
  const copy = e.target.closest("[data-pl-copy]");
  if (copy) {
    try { await navigator.clipboard.writeText(copy.dataset.plCopy); speak(copy.closest(".row"), copy.dataset.said, false); }
    catch { speak(copy.closest(".row"), "Couldn't copy. Your browser may have blocked it.", true); }
    return;
  }
  const slip = e.target.closest("[data-pl-slip]");
  if (slip) {
    const row = plRows.find(r => r.id === slip.dataset.plSlip);
    if (row) plMakeSlips([row]);
    return;
  }
  if (e.target.closest("[data-pl-slips-all]")) {
    const list = plNeedsSlip(plRows);
    if (list.length && confirm(`Give ${plural(list.length, "join slip")}? Any slip they already have stops working.`)) plMakeSlips(list);
    return;
  }
  if (e.target.closest("[data-pl-slips-here]")) {
    const list = plNeedsSlip(plRows.filter(r => r.location_id === lxCurrent()));
    if (list.length && confirm(`Give ${plural(list.length, "join slip")} for ${lxName()}? Any slip they already have stops working.`)) plMakeSlips(list);
    return;
  }
  if (e.target.closest("[data-pl-print]")) {
    document.body.classList.add("printing-slips");
    window.print();
    return;
  }
  if (e.target.closest("[data-pl-clear]")) {
    if (!confirm("Done with these slips? Their codes won't be shown again.")) return;
    plSlips = [];
    return plRedrawSlips();
  }
  if (e.target.closest("#plMsSave")) {
    plMsMessage = ""; plMsProblem = (await plMsSave()) || "";
    if (!plMsProblem) plMsMessage = "Saved. The next sync reads Microsoft 365 this way.";
    return renderPeopleList();
  }
  if (e.target.closest("#plMsCheck")) {
    const c = plMsChoices();
    plMsMessage = ""; plMsProblem = ""; plMsForget();
    if ($("plMsWho").value === "group" && !c.group_id) { plMsProblem = "Choose the group."; return renderPeopleList(); }
    plMsBusy = "read"; renderPeopleList();
    try {
      plMsRead = await plMsCall({ action: "read", group_id: c.group_id, location_field: c.location_field, number_field: c.number_field });
      if (!plMsRead.people.length) plMsProblem = "Microsoft has nobody with an email address to put on the list.";
      else await plMsCheck(true);
    } catch (err) { plMsProblem = err.message; plMsForget(); }
    plMsBusy = ""; renderPeopleList();
    return;
  }
  const keepAll = e.target.closest("[data-pl-ms-keep-all]");
  if (keepAll) {
    plMsKeep = new Set(keepAll.dataset.plMsKeepAll ? plMsPlan.leaving : []);
    return renderPeopleList();
  }
  if (e.target.closest("#plMsApply")) {
    plMsProblem = ""; plMsMessage = "";
    // Read before the card redraws, which forgets the tick.
    const going = plMsApply();
    plMsBusy = "apply"; renderPeopleList();
    const problem = await going.catch(err => err.message);
    plMsBusy = "";
    if (problem) plMsProblem = problem;
    return renderPeopleList();
  }
  if (e.target.closest("[data-pl-pwslips-all]")) { plPasswordSlipsAll = true; return renderPeopleList(); }
  if (e.target.closest("[data-pl-undo]")) {
    if (!confirm("Put the list back as it was before the last change? Anyone it switched off is switched back on.")) return;
    const { data, error } = await db.rpc("undo_employee_run");
    if (error) { plProblem = error.message; return renderPeopleList(); }
    const followed = await plAccountsFollow();
    return plReload(`Undone: ${data.restored} put back, ${data.removed} taken off${data.accounts ? `, ${data.accounts} accounts on again` : ""}.${followed}`);
  }
});

document.addEventListener("change", async (e) => {
  if (["plMsWho", "plMsGroup", "plMsPlace", "plMsNumber"].includes(e.target.id)) {
    // Choices changed: what was read no longer says what they'd do. Drawing
    // again keeps what's picked, since the card reads it from the page.
    plMsForget(); plMsMessage = "";
    if (e.target.id === "plMsWho" && e.target.value === "group") plMsLoadGroups();
    return renderPeopleList();
  }
  // Who someone new in Microsoft is: new, not a person, or someone on the list.
  const says = e.target.closest("[data-pl-ms-who]");
  if (says) {
    const mail = says.dataset.plMsWho, was = plMsSame.get(mail) || null;
    plMsSame.delete(mail); plMsOff.delete(mail);
    if (says.value === "off") plMsOff.add(mail);
    else if (says.value !== "new") { plMsSame.set(mail, says.value); plMsKeep.delete(says.value); }
    // Someone matched, or unmatched, changes who's left over: worked out again.
    if (was || plMsSame.has(mail)) {
      plMsBusy = "again"; plMsProblem = ""; renderPeopleList();
      try { await plMsCheck(false); } catch (err) { plMsProblem = err.message; }
      plMsBusy = "";
    }
    return renderPeopleList();
  }
  const keeps = e.target.closest("[data-pl-ms-keep]");
  if (keeps) {
    plMsKeep[keeps.checked ? "add" : "delete"](keeps.dataset.plMsKeep);
    return renderPeopleList();
  }
  if (e.target.id === "plMsSync") {
    const on = e.target.checked;
    if (!confirm(on ? "Every night, the People list and Training Status are brought up to date from Microsoft 365, with the choices saved here. "
      + "People it keeps are added and removed in Microsoft while this is on. Turn it on?"
      : "Stop keeping the list from Microsoft 365? Nobody on it changes, and you add and remove people here.")) {
      e.target.checked = !on; return;
    }
    const { error } = await db.from("companies").update({ microsoft_sync: on }).eq("id", company.id);
    if (error) { plMsProblem = /column/.test(error.message) ? "Run migration 0145 first." : error.message; e.target.checked = !on; return renderPeopleList(); }
    setCompany(await db.rpc("my_company"));
    plMsMessage = on ? "The list will be brought up to date from Microsoft 365 every night, at about 2 AM Mountain."
      : "The nightly sync is off. Add and remove people here, or add a lot at once with a bulk upload, below.";
    return renderPeopleList();
  }
  if (e.target.id !== "plDeactivate") return;
  const on = e.target.checked;
  if (on && !confirm("From the next time the list is brought up to date, anyone who leaves it has their account switched off. Turn this on?")) {
    e.target.checked = false; return;
  }
  const { error } = await db.from("companies").update({ deactivate_leavers: on }).eq("id", company.id);
  if (error) { plProblem = error.message; e.target.checked = !on; return renderPeopleList(); }
  company = { ...company, deactivate_leavers: on };
  plMessage = on ? "Leavers' accounts will be switched off from the next update." : "Leavers' accounts are left alone.";
  renderPeopleList();
});

document.addEventListener("input", (e) => {
  if (e.target.id !== "plSearch") return;
  plQuery = e.target.value;
  const at = e.target.selectionStart;
  renderPeopleList();
  const box = $("plSearch");
  if (box) { box.focus(); box.setSelectionRange(at, at); }
});

window.addEventListener("afterprint", () => document.body.classList.remove("printing-slips"));

HOW_IT_WORKS.peoplelist = () => [
  ["What the list is", [
    "Everyone who works here. Training records, on-boarding, the pickers, the reports and who can sign in all go by it, so it's the first thing to get right.",
    "Someone on the list doesn't have an account yet, and an account isn't on the list by itself. <b>No account yet</b> is who still needs a way in.",
    `Training Status's people are always this list's. Nothing else adds someone there or takes them off.`,
    `Move someone to another location and their account moves too, so their new location's admin gets their lift plans and inspections from then on. An admin's or an owner's account doesn't move by itself: change it on ${cabGoto("people", "Accounts")}.`]],
  plFromMicrosoft() ? ["Kept by Microsoft 365", [
    "Your company's Microsoft directory fills it, every night. Change someone's name, email, job, department or location in Microsoft: what it has comes back the next night.",
    "<b>Edit</b> here is for an employee number, and for anything Microsoft leaves blank. A blank there never wipes out what's here.",
    "A new hire Microsoft doesn't have yet can be added by hand. Once IT has made their account, Microsoft takes them over.",
    "<b>Check what it would do</b> reads Microsoft and changes nothing. A night that would take off more than a tenth of the list, or everyone at a location, stops and says so here."]]
  : ["Kept here", [
    "<b>Bulk upload</b> adds a lot of people at once, from a sheet you download and fill in. It adds and updates. It never takes anyone off, and a blank leaves what's here.",
    "A location in the sheet, or in Microsoft, that isn't here yet can be made from what the check shows: tick it, and it's a location. One that's nearly the name of yours isn't ticked, since it may only be misspelled.",
    "From then on, <b>Add someone</b>, <b>Edit</b> and <b>Remove</b> as people come and go.",
    `A company on Microsoft 365 can have its directory keep the list instead: connect it on ${cabGoto("company", "Company")}.`]],
  ["Getting someone in", [
    "<b>Join slip</b> gives someone a code to make their account with. It's shown once, lasts 14 days and works once.",
    "<b>Password slip</b> is the same for someone who has an account and has forgotten their password. Using it signs them out everywhere else.",
    "They're told on their phone when a password slip is made for them and when it's used, and owners see the last 90 days' under <b>Password slips</b>.",
    "At a company that signs in with Microsoft, most people only need telling to use it. The page marks who needs a slip."]],
  ["When someone leaves", [
    "They're marked as left, by Remove or by Microsoft. Their records all stay, and <b>Put back</b>, under Left, returns them.",
    `Whether their account is switched off by itself is the tick near the foot of the page. Otherwise deactivate it on ${cabGoto("people", "Accounts")}.`,
    "Anyone who's left and can still sign in is counted on the <b>Left</b> tile, marked in the list under it, and named as needing attention on Admin's Overview.",
    "<b>Leave off</b> is for something that isn't a person, such as a test account or a shared mailbox. It's skipped from then on and counted nowhere."]],
  ["Numbers and emails", [
    "Someone's records are kept under their employee number, or their work email if they have none. Change either and you're asked whether the records come along.",
    "Two people never share a number or an email here.",
    "<b>Undo it</b>, beside the last upload or update, puts the list back as it was."]]
];
