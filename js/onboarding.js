// On-boarding (migration 0190)
//
// An owner makes tracks on Admin → On-boarding: each a list of items with a
// title, a description, how many days from a person's start it's due by and
// a contact from the People list. Then they add people from the People list,
// each with their start date. The Location Dashboard shows the progress of
// everyone on a track at the location, and its On-boarding tab their
// checklists, where the location's admins and the owners tick items off,
// each after a "Mark it done?". A person sees their own under HR, read only.
// The database decides who sees and ticks what; the app says the same
// (Onboarding.swift).
//
// A checklist whose last item is ticked is kept as a record (0192): a copy
// the database makes, which nothing done later to the track changes, and which
// stays when the person leaves or comes off the track. From then on the record
// is what's shown. They're under Completed on HR, the Location Dashboard and
// Admin, each with a PDF.

let obTracks = [], obItems = [], obAssigned = [], obChecks = [], obOwn = [], obRecords = [];
let obError = null, obMissing = false;
// Admin → On-boarding: the open track ("new" while one is being made), the
// item open in the editor ("new" for one being added), and whether retired
// tracks are listed.
const obAdmin = { track: null, item: null, retired: false };
// Whose checklists are open, on the Location Dashboard, HR and Admin, by
// their assignment's id (a record's own, once they're off the track).
const obOpen = new Set();
// Completed, on each of those: what's typed in its search, and whether it's
// all listed.
const obDoneFind = { hr: "", location: "", admin: "" }, obDoneAll = { hr: false, location: false, admin: false };

const OB_PERSON = "id, first_name, last_name, job, email, employee_number, location_id, store, here, left_off_at";

async function loadOnboarding() {
  if (!me || noCompany()) return;
  const [t, i, a, c] = await Promise.all([
    allRows(() => db.from("onboarding_tracks").select("*").order("name").order("id")),
    allRows(() => db.from("onboarding_items").select("*").order("track_id").order("sort_order").order("id")),
    allRows(() => db.from("onboarding_assignments").select("*").order("start_date").order("id")),
    allRows(() => db.from("onboarding_checks").select("*").order("id"))
  ]);
  const failed = [t, i, a, c].find(x => x.error);
  obMissing = !!failed && /does not exist|schema cache/i.test(failed.error.message);
  obError = failed && !obMissing ? failed.error.message : null;
  if (failed) { obTracks = []; obItems = []; obAssigned = []; obChecks = []; obOwn = []; obRecords = []; return; }
  obTracks = t.data || [];
  obItems = i.data || [];
  obAssigned = a.data || [];
  obChecks = c.data || [];
  // Owners and admins have the People list (people-list.js). Anyone else
  // reads their own row of it, which is all the database shows them.
  await obLoadRecords();
  obOwn = [];
  const ids = [...new Set([...obAssigned, ...obRecords].map(x => x.employee_id).filter(Boolean))];
  if (!(isOwner() || isLocationAdmin()) && ids.length) {
    const own = await db.from("employees").select(OB_PERSON).in("id", ids);
    obOwn = own.error ? [] : own.data || [];
  }
}

// The completed checklists, newest first. Before 0192 there are none, and a
// finished checklist is worked out from its ticks.
async function obLoadRecords() {
  const { data, error } = await allRows(() => db.from("onboarding_records").select("*").order("finished_at", { ascending: false }).order("id"));
  obRecords = error ? [] : data || [];
}

// ---- reading them --------------------------------------------------------------------------

const obPerson = (id) => plRows.find(e => e.id === id) || obOwn.find(e => e.id === id) || null;
const obName = (e) => e ? plName(e) : "Someone";
const obTrack = (id) => obTracks.find(t => t.id === id) || null;
const obItemsOf = (trackId) => obItems.filter(i => i.track_id === trackId)
  .sort((x, y) => (x.sort_order - y.sort_order) || String(x.created_at).localeCompare(String(y.created_at)));
const obPeopleOn = (trackId) => obAssigned.filter(a => a.track_id === trackId);
const obCheck = (a, i) => obChecks.find(c => c.assignment_id === a.id && c.item_id === i.id) || null;
const obWorking = (e) => !!e && e.here !== false && !e.left_off_at;
// "2026-12-17" moved by some days.
const obDay = (ymd, n) => { const [y, m, d] = ymd.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
// "Sun, Dec 20", and "Dec 13" for when something was done: each with the year
// instead, or as well, once it isn't this one.
const obThisYear = (d) => d.getFullYear() === new Date().getFullYear();
const obDate = (ymd) => { const d = dateOnly(ymd);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(obThisYear(d) ? { weekday: "short" } : { year: "numeric" }) }); };
const obDayOf = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(obThisYear(d) ? {} : { year: "numeric" }) });
const obDone = (at) => obDayOf(new Date(at)), obShort = (ymd) => obDayOf(dateOnly(ymd));
const obPhone = (digits) => String(digits || "").replace(/^(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");

// Their People list row is the signed-in person's: by employee number, then
// work email, as the database decides.
const obIsMe = (e) => !!e && !!me && ((!!profile && !!profile.employee_number && e.employee_number === profile.employee_number)
  || (!!e.email && !!me.email && e.email.toLowerCase() === me.email.toLowerCase()));

// One person's checklist on one track, as it stands today: its record once
// it's finished.
function obList(a) {
  const record = obRecords.find(r => r.assignment_id === a.id);
  if (record) return obRecordList(a, record);
  const today = todayISO(), week = obDay(today, 7);
  const list = obItemsOf(a.track_id).map(i => {
    const check = obCheck(a, i), due = obDay(a.start_date, i.due_days);
    const state = check ? "done" : due < today ? "late" : due === today ? "today" : due <= week ? "soon" : "later";
    return { i, check, due, state };
  });
  const done = list.filter(x => x.check).length;
  const open = list.filter(x => !x.check).sort((x, y) => x.due.localeCompare(y.due));
  const finished = list.length > 0 && done === list.length;
  return { a, list, done, total: list.length, late: open.filter(x => x.state === "late"), next: open[0] || null, finished,
    finishedAt: finished ? list.map(x => x.check.done_at).sort().pop() : null };
}

function obRecordList(a, record) {
  const list = record.items.map(i => ({ i, check: { done_at: i.done_at, done_by_name: i.done_by_name }, due: i.due, state: "done" }));
  return { a, list, done: list.length, total: list.length, late: [], next: null, finished: true, finishedAt: record.finished_at, record };
}

// A checklist with whose it is and which track: someone on one, or a record
// of someone who may be off the track, or off the People list.
const obOn = (a) => ({ a, e: obPerson(a.employee_id), t: obTrack(a.track_id), s: obList(a) });
function obFromRecord(r) {
  const a = obAssigned.find(x => x.id === r.assignment_id) || { id: r.id, track_id: null, employee_id: r.employee_id, start_date: r.start_date };
  return { a, e: obPerson(r.employee_id), t: { name: r.track_name, details: r.track_details }, s: obRecordList(a, r) };
}
// Whose a checklist is: a record keeps their name as it was.
const obWho = (x) => x.s.record ? x.s.record.person_name || obName(x.e) : obName(x.e);

// Every finished checklist, the latest first.
function obCompleted() {
  return [...obRecords.map(obFromRecord), ...obAssigned.map(obOn).filter(x => x.t && x.e && x.s.finished && !x.s.record)]
    .sort((x, y) => String(y.s.finishedAt).localeCompare(String(x.s.finishedAt)));
}
// Where someone is now, or was when they finished if they're off the list.
const obPlaceOf = (x) => x.e ? x.e.location_id : x.s.record && x.s.record.location_id;

function obStatus(s) {
  if (!s.total) return "No items on the track yet";
  if (s.finished) return `Finished ${obDone(s.finishedAt)}`;
  if (s.late.length) return `${s.late.length} overdue`;
  return s.next.state === "today" ? `${s.next.i.title}, due today` : `Next: ${s.next.i.title}, by ${obDate(s.next.due)}`;
}
const obTone = (s) => s.late.length ? "red" : s.finished ? "green" : s.next && s.next.state === "today" ? "amber" : "teal";
const obBar = (s) => `<span class="ob-bar" role="img" aria-label="${s.done} of ${s.total} done"><i style="width:${
  s.total ? Math.round(s.done / s.total * 100) : 0}%"></i></span>`;

// Everyone on a track at a location, still working there: the overdue first,
// then by start date, the finished last.
function obAt(loc) {
  return obSorted(obAssigned.map(obOn).filter(x => x.t && obWorking(x.e) && x.e.location_id === loc));
}
const obSorted = (rows) => rows.sort((x, y) => (x.s.finished - y.s.finished) || (y.s.late.length > 0) - (x.s.late.length > 0)
  || x.a.start_date.localeCompare(y.a.start_date) || obName(x.e).localeCompare(obName(y.e)));
// Finished within the last two weeks: still worth seeing on the Overview.
const obRecent = (x) => !x.s.finished || (Date.now() - new Date(x.s.finishedAt)) < 14 * 864e5;

// Who may tick a person's items: an owner, or an admin of their location
// who isn't them. The database holds the same rule.
const obCanTick = (e) => !!e && (isOwner() || (isAdmin() && myLocations().includes(e.location_id) && !obIsMe(e)));
// Whose checklists an owner or admin looks after, not their own: everyone's
// for an owner, their locations' for an admin.
const obLooksAfter = (x) => isOwner() || (isAdmin() && myLocations().includes(obPlaceOf(x)));

// ---- a checklist -------------------------------------------------------------------------

function obContactHtml(i) {
  if (!i.contact_name && !i.contact_phone) return "";
  return `<span class="ob-contact">${icon("person", 14)}<span>Ask <b>${esc(i.contact_name || "the contact")}</b>${
    i.contact_job ? `, ${esc(i.contact_job)}` : ""}${
    i.contact_email ? ` · <a href="mailto:${esc(i.contact_email)}">${esc(i.contact_email)}</a>` : ""}${
    i.contact_phone ? ` · <a href="tel:${esc(i.contact_phone)}">${esc(obPhone(i.contact_phone))}</a>` : ""}</span></span>`;
}

function obDueText(y) {
  if (y.check) return `Done ${obDone(y.check.done_at)}${y.check.done_by_name ? ` by ${y.check.done_by_name}` : ""}`;
  if (y.state === "late") return `Overdue: due ${obDate(y.due)}`;
  if (y.state === "today") return "Due today";
  return `Due by ${obDate(y.due)}`;
}

function obChecklistHtml(x, canTick) {
  if (!x.s.total) return `<p class="sx-empty">No items on ${esc(x.t.name)} yet.</p>`;
  // On a finished one, only an item the track still has can be taken back.
  const ticks = (y) => canTick && (!x.s.record || obItems.some(i => i.id === y.i.id));
  return `<ol class="ob-list">${x.s.list.map(y => `<li class="ob-item ob-${y.state}">
      ${ticks(y) ? `<button type="button" class="ob-tick${y.check ? " on" : ""}" data-ob-tick="${esc(x.a.id)}|${esc(y.i.id)}"
          aria-pressed="${!!y.check}" aria-label="${y.check ? "Done, untick" : "Mark done"}: ${esc(y.i.title)}">${y.check ? icon("check", 16) : ""}</button>`
        : `<span class="ob-tick${y.check ? " on" : ""}" aria-hidden="true">${y.check ? icon("check", 16) : ""}</span>`}
      <div class="ob-what">
        <div class="ob-line"><b>${esc(y.i.title)}</b><span class="ob-due">${esc(obDueText(y))}</span></div>
        ${y.i.details ? `<p>${esc(y.i.details)}</p>` : ""}
        ${obContactHtml(y.i)}
      </div></li>`).join("")}</ol>`;
}

// Anyone's, as a row that opens: their name, track and start, how far along
// and what's next. `where` adds their location, on a list of several.
function obRowHtml(x, attrs, where = "") {
  return `<button type="button" class="ob-row" ${attrs} style="${lit(obTone(x.s))}">
    <span class="ob-who"><b>${esc(obWho(x))}</b><small>${esc([x.t.name, where].filter(Boolean).join(" · "))} · started ${esc(obShort(x.a.start_date))}</small></span>
    ${obBar(x.s)}
    <span class="ob-count"><b>${x.s.done}<small>/${x.s.total}</small></b><small title="${esc(obStatus(x.s))}">${esc(obStatus(x.s))}</small></span>
  </button>`;
}

// The row with the checklist under it once it's opened.
function obCardHtml(x, where = "") {
  const open = obOpen.has(x.a.id), r = x.s.record, working = obWorking(x.e);
  // Someone who has left, or is off the track, keeps the checklist they have.
  const canTick = obCanTick(x.e) && working && obAssigned.some(a => a.id === x.a.id);
  const note = canTick ? "" : obIsMe(x.e) ? "Someone else ticks your own on-boarding."
    : x.s.finished ? "" : "Only an admin of their location or an owner ticks these.";
  return `<div class="ob-card${open ? " open" : ""}" style="${lit(obTone(x.s))}">
    ${obRowHtml(x, `data-ob-toggle="${esc(x.a.id)}" aria-expanded="${open}"`, where)}
    ${open ? `<div class="ob-body">${obChecklistHtml(x, canTick)}
      ${note ? `<p class="sx-sub">${note}</p>` : ""}
      ${x.s.finished ? `<p class="sx-sub">${esc(obRecordLine(x))}</p>
        <div class="row ob-acts"><button type="button" class="pdf" data-ob-pdf="${esc(x.a.id)}">Download PDF</button>
          ${r && !r.assignment_id && isOwner() ? `<button type="button" class="ghost danger" data-ob-forget="${esc(r.id)}">Delete the record</button>` : ""}</div>` : ""}</div>` : ""}
  </div>`;
}

// What a record says of the person when they finished, and where they are since.
function obRecordLine(x) {
  const r = x.s.record;
  const was = r ? [r.person_job, r.location_name, r.employee_number && `employee ${r.employee_number}`].filter(Boolean).join(", ") : "";
  const since = !r ? "" : !x.e || !obWorking(x.e) ? "Has left since." : !r.assignment_id ? "Off the track since." : "";
  return [`Started ${obFull(x.a.start_date)}, finished ${new Date(x.s.finishedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.`,
    was && `Then ${was}.`, since].filter(Boolean).join(" ");
}
const obFull = (ymd) => dateOnly(ymd).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

// Completed, wherever it's shown: a search, then the checklists, newest first.
function obCompletedHtml(scope, rows, manyPlaces) {
  if (!rows.length) return `<section class="sx-panel" style="${lit("green")}"><header><h3>Completed</h3><span>0</span></header>
    <p class="sx-empty">No checklist is finished yet. One is kept here for good once its last item is ticked.</p></section>`;
  return `<section class="sx-panel" style="${lit("green")}">
    <header><h3>Completed</h3><span>${rows.length}</span>${rows.length > 5 || obDoneFind[scope] ? `
      <input type="search" class="cab-search" data-ob-find="${scope}" aria-label="Search completed checklists"
        placeholder="Search name, track or location" autocomplete="off" value="${esc(obDoneFind[scope])}">` : ""}</header>
    <p class="sx-sub">Each finished checklist, kept as it was when its last item was ticked. It stays when the person leaves, comes off
      the track, or the track changes.</p>
    <div class="ob-cards" data-ob-done="${scope}">${obDoneCards(scope, rows, manyPlaces)}</div>
  </section>`;
}
const OB_DONE_SHOWN = 20;
function obDoneCards(scope, rows, manyPlaces) {
  const place = (x) => (x.s.record && x.s.record.location_name) || locations[obPlaceOf(x)] || "";
  const words = obDoneFind[scope].toLowerCase().split(/\s+/).filter(Boolean);
  const found = rows.filter(x => words.every(w => `${obWho(x)} ${x.t.name} ${place(x)}`.toLowerCase().includes(w)));
  if (!found.length) return `<p class="sx-empty">No completed checklist matches that.</p>`;
  const shown = obDoneAll[scope] ? found : found.slice(0, OB_DONE_SHOWN);
  return shown.map(x => obCardHtml(x, manyPlaces ? place(x) : "")).join("")
    + (shown.length < found.length ? `<button type="button" class="sx-link" data-ob-all="${scope}">Show all ${found.length} &rsaquo;</button>` : "");
}
// The completed checklists each place lists.
const OB_DONE_ROWS = {
  hr: () => obCompleted().filter(x => !obIsMe(x.e) && obLooksAfter(x)),
  location: () => obCompleted().filter(x => obPlaceOf(x) === lxCurrent()),
  admin: () => obCompleted()
};
const obManyPlaces = (scope) => scope === "admin" || (scope === "hr" && (isOwner() || myLocations().length > 1));
const obDoneSection = (scope) => obCompletedHtml(scope, OB_DONE_ROWS[scope](), obManyPlaces(scope));

// ---- the Location Dashboard ------------------------------------------------------------------

// The Overview's panel: a bar for each person, opening their checklist.
function obOverviewHtml(loc) {
  const rows = obAt(loc).filter(obRecent);
  if (!rows.length) return "";
  const late = rows.reduce((n, x) => n + x.s.late.length, 0);
  return `<section class="sx-panel sx-full" style="${lit(late ? "red" : "teal")}">
    <header><h3>On-boarding</h3><span>${lxPlural(rows.length, "person", "people")}${late ? ` · ${lxPlural(late, "item")} overdue` : ""}</span>
      <button type="button" class="sx-link" data-lx-tab="locationonboarding">Checklists &rsaquo;</button></header>
    <div class="ob-rows">${rows.map(x => obRowHtml(x, `data-ob-go="${esc(x.a.id)}"`)).join("")}</div>
  </section>`;
}

// For the Overview's To do: everyone with something overdue.
function obTodo(loc) {
  const late = obAt(loc).filter(x => x.s.late.length);
  return late.length && { n: late.length, tone: "red", text: `${late.length === 1 ? "person has" : "people have"} on-boarding overdue`,
    items: late.map(x => `${obName(x.e)} · ${x.s.late.map(y => y.i.title).join(", ")}`), tab: ["locationonboarding", "On-boarding"] };
}

function renderLocationOnboarding() {
  const box = $("lxOnboarding");
  if (!box) return;
  const loc = lxCurrent();
  if (!loc) { box.innerHTML = `<div class="card"><p class="note">You aren't the admin of a location yet.</p></div>`; return; }
  if (obMissing) { box.innerHTML = `<div class="card"><p class="note">On-boarding isn't switched on yet: run migration 0190_onboarding.sql.</p></div>`; return; }
  const going = obAt(loc).filter(x => !x.s.finished);
  box.innerHTML = `<div class="sx cab-admin ob" style="${lit("teal")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">${esc(lxName(loc))} · On-boarding</span>
        <h2>${going.length ? `${lxPlural(going.length, "person", "people")} on-boarding` : "Nobody on-boarding"}</h2>
        <p>Everyone here on an on-boarding track, with each item due by its days from their start. Open someone to see their
          checklist and tick an item off once it's done: you're asked to confirm, and a tick can be taken back. Owners make the
          tracks and add people on Admin → On-boarding.</p>
      </div>
    </section>
    ${obError ? `<p class="error">${esc(obError)}</p>` : ""}
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>In progress</h3><span>${going.length}</span></header>
      ${going.length ? `<div class="ob-cards">${going.map(x => obCardHtml(x)).join("")}</div>` : `<p class="sx-empty">Nobody at ${esc(lxName(loc))} is on-boarding.</p>`}
    </section>
    ${obDoneSection("location")}
  </div>`;
}

// ---- HR ------------------------------------------------------------------------------------------

// Your own, the ones still going first: a record of one you're off since too.
function obMine() {
  const on = obAssigned.map(obOn).filter(x => x.t && obIsMe(x.e));
  const off = obRecords.filter(r => !obAssigned.some(a => a.id === r.assignment_id)).map(obFromRecord).filter(x => obIsMe(x.e));
  return [...on, ...off].sort((x, y) => (x.s.finished - y.s.finished) || x.a.start_date.localeCompare(y.a.start_date));
}
// Everyone else still going whom you look after.
const obOthers = () => obSorted(obAssigned.map(obOn)
  .filter(x => x.t && obWorking(x.e) && !x.s.finished && !obIsMe(x.e) && obLooksAfter(x)));

// The HR page's card: everyone's, once the company has a track. Your own
// checklist for an employee; for admins and owners, the people they look
// after and the completed ones too.
function obHrCard() {
  if (!obTracks.length) return "";
  const mine = obMine(), shown = mine[0], looksAfter = isOwner() || isLocationAdmin();
  const yours = shown && `${shown.t.name}: ${shown.s.done} of ${shown.s.total} done. ${obStatus(shown.s)}.`;
  let text = yours || "Your checklist for your first days and weeks shows here when you're put on one.", late = shown ? shown.s.late.length : 0;
  if (looksAfter) {
    const others = obOthers(), done = OB_DONE_ROWS.hr().length, behind = others.filter(x => x.s.late.length).length;
    late = late || behind;
    text = [shown && !shown.s.finished && `Yours, ${yours}`,
      `${others.length ? lxPlural(others.length, "person", "people") : "Nobody"} on-boarding${isOwner() ? "" : " at the locations you look after"}${
        behind ? `, ${behind} with something overdue` : ""}.`,
      done && `${done} completed.`].filter(Boolean).join(" ");
  }
  return `<button type="button" class="link-card" data-view="myonboarding"
      style="width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer;${lit(late ? "red" : "amber")}">
      <span class="well">${icon("userPlus")}</span>
      <span><b>${looksAfter ? "On-boarding" : "My On-boarding"}</b><span>${esc(text)}</span>
        <span class="go">${looksAfter ? "Open the checklists" : shown ? "Open your checklist" : "Open on-boarding"} &rarr;</span></span></button>`;
}

function myOnboardingView() {
  const looksAfter = isOwner() || isLocationAdmin();
  return hero(looksAfter ? "On-boarding" : "My On-boarding", looksAfter
    ? "Everyone on-boarding at the locations you look after, and every checklist that's been completed. Open someone to tick an item off once it's done."
    : "What to get done in your first days and weeks, when each is due, and who to ask.")
    + `<div id="obHr">${obHrHtml()}</div>`;
}

function obHrHtml() {
  const looksAfter = isOwner() || isLocationAdmin(), mine = obMine();
  if (!looksAfter && !mine.length) return `<div class="card"><b>You aren't on an on-boarding checklist</b>
    <p class="note" style="margin-bottom:0">One shows here, with what to get done and who to ask, when an owner puts you on one.</p></div>`;
  const going = looksAfter ? obOthers() : [];
  return `<div class="sx cab-admin ob" style="${lit("amber")}">${mine.map(x => `
    <section class="sx-panel" style="${lit(obTone(x.s))}">
      <header><h3>${looksAfter ? "Yours · " : ""}${esc(x.t.name)}</h3><span>${x.s.done} of ${x.s.total} done · started ${esc(obDate(x.a.start_date))}</span></header>
      ${x.t.details ? `<p class="sx-sub">${esc(x.t.details)}</p>` : ""}
      <div class="ob-mine-bar">${obBar(x.s)}<b>${esc(obStatus(x.s))}</b></div>
      ${obChecklistHtml(x, false)}
      ${x.s.finished ? `<div class="row ob-acts"><button type="button" class="pdf" data-ob-pdf="${esc(x.a.id)}">Download PDF</button></div>`
        : `<p class="sx-sub">${isOwner() ? "Another owner or your location's admin ticks each item off here once it's done." : "Your location admin ticks each item off once it's done."}</p>`}
    </section>`).join("")}${looksAfter ? `
    <section class="sx-panel" style="${lit(going.some(x => x.s.late.length) ? "red" : "teal")}">
      <header><h3>In progress</h3><span>${going.length}</span></header>
      ${going.length ? `<div class="ob-cards">${going.map(x => obCardHtml(x, obManyPlaces("hr") ? plPlace(x.e) : "")).join("")}</div>`
        : `<p class="sx-empty">Nobody ${isOwner() ? "" : "at the locations you look after "}is on-boarding.</p>`}
      <p class="sx-sub">${isOwner() ? "You make the tracks and add people on Admin → On-boarding." : "An owner makes the tracks and adds people."}</p>
    </section>
    ${obDoneSection("hr")}` : ""}</div>`;
}

// ---- Admin → On-boarding ---------------------------------------------------------------------

function renderOnboardingAdmin() {
  const box = $("onboardingAdmin");
  if (!box) return;
  if (!isOwner()) { box.innerHTML = ""; return; }
  if (obMissing) {
    box.innerHTML = `<div class="card"><p class="error">Run migration 0190_onboarding.sql in the SQL editor, then reload this page.</p></div>`;
    return;
  }
  const live = obTracks.filter(t => !t.retired_at), retired = obTracks.filter(t => t.retired_at);
  if (obAdmin.track && obAdmin.track !== "new" && !obTrack(obAdmin.track)) obAdmin.track = null;
  if (!obAdmin.track && live.length) obAdmin.track = live[0].id;
  const going = obAssigned.map(obOn).filter(x => x.t && obWorking(x.e) && !x.s.finished), finished = obCompleted().length;
  const late = going.reduce((n, x) => n + x.s.late.length, 0);
  const shown = obAdmin.retired ? obTracks : live;
  const t = obAdmin.track === "new" ? null : obTrack(obAdmin.track);

  box.innerHTML = `<div class="sx cab-admin ob" style="${lit("teal")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">People · On-boarding</span>
        <h2>On-boarding checklists</h2>
        <p>A track is a checklist for a kind of new hire, Technicians say. Give it items, each with what to do, how many days from
          someone's start it's due by and who to ask, then add people from the People list with their start date. Their location's
          admins and the owners tick items off on the Location Dashboard and in the app; each person sees their own under HR.</p>
      </div>
    </section>
    ${obError ? `<p class="error">${esc(obError)}</p>` : ""}
    <div class="sx-tiles">
      ${cabTile("Tracks", sxNum(live.length), retired.length ? `${retired.length} retired` : "In use", { colour: "teal" })}
      ${cabTile("On-boarding", sxNum(going.length), going.length === 1 ? "person in progress" : "people in progress", { colour: "slate" })}
      ${cabTile("Overdue", sxNum(late), late === 1 ? "item past its day" : "items past their day", { colour: late ? "red" : "green", hot: late > 0 })}
      ${cabTile("Completed", sxNum(finished), finished === 1 ? "checklist kept" : "checklists kept", { colour: "green" })}
    </div>
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>Tracks</h3><span>${live.length}${retired.length ? ` · ${retired.length} retired` : ""}</span></header>
      <div class="chips ob-tracks">
        ${shown.map(x => `<button type="button" class="chip${x.id === obAdmin.track ? " on" : ""}" data-oba-track="${esc(x.id)}">${esc(x.name)}${
          x.retired_at ? " · retired" : ""} <small>${obPeopleOn(x.id).length}</small></button>`).join("")}
        <button type="button" class="chip${obAdmin.track === "new" ? " on" : ""}" data-oba-track="new">+ New track</button>
        ${retired.length ? `<label class="check ob-show-retired"><input type="checkbox" data-oba-retired${obAdmin.retired ? " checked" : ""}> Show retired</label>` : ""}
      </div>
    </section>
    ${obAdmin.track === "new" ? obTrackFormHtml(null) : t ? obTrackHtml(t) : `<section class="sx-panel"><p class="sx-empty">No tracks yet. Make the first with + New track.</p></section>`}
    ${obTracks.length ? obDoneSection("admin") : ""}
  </div>`;
}

function obTrackFormHtml(t) {
  return `<section class="sx-panel" style="${lit("teal")}">
    <header><h3>${t ? "The track" : "A new track"}</h3>${t && t.retired_at ? `<span class="badge">Retired</span>` : ""}</header>
    <div class="fields">
      <div class="wide"><label for="obaName">Name</label>
        <input type="text" id="obaName" maxlength="80" placeholder="Technicians" value="${esc(t ? t.name : "")}"></div>
      <div class="wide"><label for="obaDetails">What it's for (optional, shown to the people on it)</label>
        <textarea id="obaDetails" rows="2" maxlength="1000" placeholder="Your first 90 days as a technician">${esc(t ? t.details : "")}</textarea></div>
    </div>
    <div class="row">
      <button type="button" data-oba-act="save-track">${t ? "Save the track" : "Make the track"}</button>
      ${t ? (t.retired_at ? `<button type="button" class="ghost" data-oba-act="unretire">Bring it back</button>`
        : `<button type="button" class="ghost" data-oba-act="retire">Retire it</button>`) : ""}
      ${t && !obPeopleOn(t.id).length ? `<button type="button" class="ghost danger" data-oba-act="delete-track">Delete it</button>` : ""}
      <span class="msg" id="obaTrackMsg" role="status"></span>
    </div>
    ${t && obPeopleOn(t.id).length ? `<p class="sx-sub">Retiring it stops it being offered; everyone on it keeps their checklist. A track
      with nobody on it can be deleted.</p>` : ""}
  </section>`;
}

function obTrackHtml(t) {
  const items = obItemsOf(t.id), on = obPeopleOn(t.id).map(a => ({ a, e: obPerson(a.employee_id), t, s: obList(a) }))
    .sort((x, y) => (x.s.finished - y.s.finished) || x.a.start_date.localeCompare(y.a.start_date));
  const columns = 5;
  return obTrackFormHtml(t) + `
  <section class="sx-panel" style="${lit("amber")}">
    <header><h3>Items</h3><span>${items.length} · in the order they're listed</span></header>
    ${items.length || obAdmin.item === "new" ? `<div class="lc-scroll grows"><table class="lc-table cab-list ob-items">
      <thead><tr><th>#</th><th>Item</th><th>Due</th><th>Contact</th><th></th></tr></thead>
      <tbody>${items.map((i, n) => `<tr class="${obAdmin.item === i.id ? "open" : ""}" data-oba-item="${esc(i.id)}">
          <td>${n + 1}</td>
          <td><b>${esc(i.title)}</b>${i.details ? `<small>${esc(firstLine(i.details))}</small>` : ""}</td>
          <td class="when">${i.due_days === 0 ? "First day" : `Within ${lxPlural(i.due_days, "day")}`}</td>
          <td>${i.contact_name ? `<b>${esc(i.contact_name)}</b>${i.contact_job ? `<small>${esc(i.contact_job)}</small>` : ""}` : `<span class="lc-none">—</span>`}${
            i.contact_phone ? `<small class="ob-tel">${esc(obPhone(i.contact_phone))}</small>` : ""}${
            i.contact_id && !obWorking(obPerson(i.contact_id)) && obPerson(i.contact_id) ? `<small class="ob-warn">Has left: pick someone else</small>` : ""}</td>
          <td class="pl-do"><span class="cab-actions">
            <button type="button" class="ghost cab-arrow" data-oba-move="up" aria-label="Move ${esc(i.title)} up"${n === 0 ? " disabled" : ""}>&uarr;</button>
            <button type="button" class="ghost cab-arrow" data-oba-move="down" aria-label="Move ${esc(i.title)} down"${n === items.length - 1 ? " disabled" : ""}>&darr;</button>
            <button type="button" class="pdf" data-oba-edit="${esc(i.id)}" aria-expanded="${obAdmin.item === i.id}">${obAdmin.item === i.id ? "Close" : "Edit"}</button></span></td>
        </tr>
        ${obAdmin.item === i.id ? `<tr class="editor"><td colspan="${columns}">${obItemFormHtml(i)}</td></tr>` : ""}`).join("")}
        ${obAdmin.item === "new" ? `<tr class="editor"><td colspan="${columns}">${obItemFormHtml(null)}</td></tr>` : ""}
      </tbody>
    </table></div>` : `<p class="sx-empty">No items yet.</p>`}
    ${obAdmin.item === "new" ? "" : `<div class="row cab-add"><button type="button" data-oba-act="add-item">Add an item</button></div>`}
  </section>
  <section class="sx-panel" style="${lit("slate")}">
    <header><h3>People on it</h3><span>${on.length}</span></header>
    ${on.length ? `<div class="lc-scroll grows"><table class="lc-table cab-list ob-people">
      <thead><tr><th>Name</th><th>Started</th><th>Progress</th><th></th></tr></thead>
      <tbody>${on.map(x => `<tr class="${obWorking(x.e) ? "" : "off"}" data-oba-person="${esc(x.a.id)}">
          <td><b>${esc(obName(x.e))}</b><small>${esc([x.e && rpJob(x.e), x.e && plPlace(x.e)].filter(Boolean).join(" · "))}${obWorking(x.e) ? "" : " · has left"}</small></td>
          <td><input type="date" class="ob-start" data-oba-start="${esc(x.a.id)}" value="${esc(x.a.start_date)}"${x.s.record ? ` disabled title="Finished: their completed checklist keeps it"` : ""} aria-label="${esc(obName(x.e))}'s start date"></td>
          <td><span class="ob-progress" style="${lit(obTone(x.s))}">${obBar(x.s)}<small>${x.s.done} of ${x.s.total} · ${esc(obStatus(x.s))}</small></span></td>
          <td class="pl-do"><button type="button" class="ghost danger" data-oba-remove="${esc(x.a.id)}">Take off</button></td>
        </tr>`).join("")}</tbody>
    </table></div>` : `<p class="sx-empty">Nobody on ${esc(t.name)} yet.</p>`}
    ${t.retired_at ? `<p class="sx-sub">Bring the track back to add people to it.</p>` : `<div class="row cab-add ob-add">
      <div class="ob-who-to-add"><label for="obaPersonFind">Add someone to ${esc(t.name)}</label>${obPersonPicker(t)}</div>
      <div><label for="obaStart">Start date</label><input type="date" id="obaStart" value="${esc(obAdmin.start || todayISO())}"></div>
      <button type="button" data-oba-act="add-person">Add them</button>
      <span class="msg" id="obaPersonMsg" role="status"></span>
    </div>`}
  </section>`;
}

// Who to add: anyone working here, whoever came onto the People list lately
// first, since they're usually who it is.
function obPersonPicker(t) {
  const taken = new Set(obPeopleOn(t.id).map(a => a.employee_id));
  return peoplePickerHtml("obaPerson", {
    people: () => plRows.filter(obWorking),
    off: (e) => taken.has(e.id) ? "On it already" : "",
    top: () => {
      // The first list's day is everyone's, so it says nothing about who's new.
      const first = plRows.map(e => e.first_seen || "").filter(Boolean).sort()[0] || "", since = new Date(Date.now() - 60 * 864e5).toISOString();
      return { label: "New on the People list", note: (e) => `Added ${obDone(e.first_seen)}`,
        rows: plRows.filter(e => e.first_seen && e.first_seen >= since && e.first_seen.slice(0, 10) !== first.slice(0, 10))
          .sort((x, y) => y.first_seen.localeCompare(x.first_seen)).slice(0, 8) };
    }
  });
}

// An item's contact: the people who are contacts already first, the most used
// at the top.
function obContactPicker(i) {
  const uses = (e) => obItems.filter(x => x.contact_id === e.id).length;
  return peoplePickerHtml("obaContact", {
    value: i && i.contact_id, optional: true,
    people: () => plRows.filter(obWorking),
    warn: (e) => obWorking(e) ? "" : "Has left: pick someone else",
    top: () => ({ label: "Contacts on your items", rows: plRows.filter(uses).sort((x, y) => uses(y) - uses(x)),
      note: (e) => lxPlural(uses(e), "item") }),
    // Their phone, if another item has it. The last person's number never stays with someone else.
    onPick: (e, before) => {
      const box = $("obaPhone"), known = (id) => (obItems.find(x => x.contact_id === id && x.contact_phone) || {}).contact_phone || "";
      const typed = box.value.replace(/\D/g, "");
      if (!typed || before) box.value = e ? obPhone(known(e.id)) : "";
    }
  });
}

function obItemFormHtml(i) {
  return `<div class="ob-item-form" data-oba-form="${esc(i ? i.id : "new")}">
    <div class="fields">
      <div class="wide"><label for="obaTitle">Title</label>
        <input type="text" id="obaTitle" maxlength="120" placeholder="Safety orientation" value="${esc(i ? i.title : "")}"></div>
      <div class="wide"><label for="obaItemDetails">Description (optional)</label>
        <textarea id="obaItemDetails" rows="3" maxlength="2000" placeholder="What to do, where, and what to bring">${esc(i ? i.details : "")}</textarea></div>
      <div class="wide"><label for="obaContactFind">Contact (optional)</label>${obContactPicker(i)}</div>
      <div><label for="obaPhone">Contact's phone (optional)</label>
        <input type="tel" id="obaPhone" maxlength="20" placeholder="(208) 555-0100" value="${esc(i ? obPhone(i.contact_phone) : "")}"></div>
      <div><label for="obaDays">Due within (days of starting)</label>
        <input type="number" id="obaDays" min="0" max="365" step="1" value="${i ? i.due_days : 7}">
        <small class="note">0 is their first day.</small></div>
    </div>
    <div class="row">
      <button type="button" data-oba-act="save-item">${i ? "Save the item" : "Add the item"}</button>
      <button type="button" class="ghost" data-oba-act="cancel-item">Cancel</button>
      ${i ? `<button type="button" class="ghost danger" data-oba-act="delete-item">Delete it</button>` : ""}
      <span class="msg" id="obaItemMsg" role="status"></span>
    </div>
  </div>`;
}

// ---- what the controls do ------------------------------------------------------------------

// Everything that shows on-boarding, drawn again.
function obRedraw() {
  safely(renderOnboardingAdmin, renderLocationOnboarding, renderLocationOverview);
  // The page itself, not showView(): that would jump to the top mid-checklist.
  if (viewShown === "myonboarding" && $("obHr")) safely(() => { $("obHr").innerHTML = obHrHtml(); });
  else if (viewShown === "hr") showView("hr");
}

// The list something's in, alone, so a form being filled in above it on Admin
// keeps what's typed: Completed's, or the people in progress on HR or the
// Location Dashboard.
function obRedrawList(inside) {
  const done = inside.closest("[data-ob-done]");
  if (done) { const scope = done.dataset.obDone; done.innerHTML = obDoneCards(scope, OB_DONE_ROWS[scope](), obManyPlaces(scope)); return; }
  if (inside.closest("#obHr")) $("obHr").innerHTML = obHrHtml(); else renderLocationOnboarding();
}

const obSay = (id, text, bad = true) => { const el = $(id); if (el) { el.textContent = text; el.classList.toggle("error", bad); } };

async function obSaveTrack() {
  const name = $("obaName").value.trim(), details = $("obaDetails").value.trim();
  if (!name) return obSay("obaTrackMsg", "Give the track a name.");
  const making = obAdmin.track === "new";
  const { data, error } = making
    ? await db.from("onboarding_tracks").insert({ name, details }).select("*").single()
    : await db.from("onboarding_tracks").update({ name, details }).eq("id", obAdmin.track).select("*").single();
  if (error) return obSay("obaTrackMsg", /duplicate|unique/i.test(error.message) ? "There's already a track with that name." : error.message);
  obTracks = obTracks.filter(t => t.id !== data.id).concat([data]).sort((x, y) => x.name.localeCompare(y.name));
  obAdmin.track = data.id;
  renderOnboardingAdmin();
  obSay("obaTrackMsg", making ? "Made. Now give it items." : "Saved.", false);
}

async function obSetRetired(on) {
  const t = obTrack(obAdmin.track);
  if (!t) return;
  if (on && !confirm(`Retire ${t.name}? It stops being offered; the ${lxPlural(obPeopleOn(t.id).length, "person", "people")} on it keep their checklists.`)) return;
  const { data, error } = await db.from("onboarding_tracks").update({ retired_at: on ? new Date().toISOString() : null })
    .eq("id", t.id).select("*").single();
  if (error) return obSay("obaTrackMsg", error.message);
  Object.assign(t, data);
  if (on) obAdmin.retired = true;
  renderOnboardingAdmin();
}

async function obDeleteTrack() {
  const t = obTrack(obAdmin.track);
  if (!t || !confirm(`Delete ${t.name} and its ${lxPlural(obItemsOf(t.id).length, "item")}? This can't be undone.`)) return;
  const { error } = await db.from("onboarding_tracks").delete().eq("id", t.id);
  if (error) return obSay("obaTrackMsg", /foreign key|violates/i.test(error.message) ? "Someone is on it: retire it instead." : error.message);
  obTracks = obTracks.filter(x => x.id !== t.id);
  obItems = obItems.filter(i => i.track_id !== t.id);
  obAdmin.track = null;
  renderOnboardingAdmin();
}

async function obSaveItem() {
  const editing = obAdmin.item, t = obTrack(obAdmin.track);
  const title = $("obaTitle").value.trim(), details = $("obaItemDetails").value.trim();
  const days = Number($("obaDays").value), phone = $("obaPhone").value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!title) return obSay("obaItemMsg", "Give the item a title.");
  if (!Number.isInteger(days) || days < 0 || days > 365) return obSay("obaItemMsg", "Due within is a whole number of days, 0 to 365.");
  if (phone && phone.length !== 10) return obSay("obaItemMsg", "A phone number is ten digits, area code first.");
  if (pkUnfinished("obaContact")) return obSay("obaItemMsg", "Pick the contact from the list, or clear the search.");
  const row = { title, details, due_days: days, contact_id: $("obaContact").value || null, contact_phone: phone };
  const items = obItemsOf(t.id);
  const { data, error } = editing === "new"
    ? await db.from("onboarding_items").insert({ ...row, track_id: t.id,
        sort_order: items.length ? Math.max(...items.map(i => i.sort_order)) + 1 : 1 }).select("*").single()
    : await db.from("onboarding_items").update(row).eq("id", editing).select("*").single();
  if (error) return obSay("obaItemMsg", error.message);
  obItems = obItems.filter(i => i.id !== data.id).concat([data]);
  obAdmin.item = null;
  obRedraw();
}

async function obDeleteItem() {
  const i = obItems.find(x => x.id === obAdmin.item);
  if (!i) return;
  // Completed checklists keep it (0192).
  const ticked = obChecks.filter(c => c.item_id === i.id && !obRecords.some(r => r.assignment_id === c.assignment_id)).length;
  if (!confirm(`Delete "${i.title}" from the track?${ticked ? ` It comes off the checklists still going, with the ${lxPlural(ticked, "tick")} it has.` : ""} This can't be undone.`)) return;
  const { error } = await db.from("onboarding_items").delete().eq("id", i.id);
  if (error) return obSay("obaItemMsg", error.message);
  obItems = obItems.filter(x => x.id !== i.id);
  obChecks = obChecks.filter(c => c.item_id !== i.id);
  obAdmin.item = null;
  // It may have been the last thing someone was waiting on.
  await obLoadRecords();
  obRedraw();
}

// Swaps an item with the one above or below it.
async function obMove(id, way) {
  const i = obItems.find(x => x.id === id);
  if (!i) return;
  const list = obItemsOf(i.track_id), at = list.indexOf(i), other = list[way === "up" ? at - 1 : at + 1];
  if (!other) return;
  // Numbered afresh, so two items with the same number can't stay stuck.
  const order = list.slice();
  order.splice(at, 1);
  order.splice(order.indexOf(other) + (way === "up" ? 0 : 1), 0, i);
  const changed = order.map((x, n) => ({ x, n: n + 1 })).filter(({ x, n }) => x.sort_order !== n);
  for (const { x, n } of changed) {
    const { error } = await db.from("onboarding_items").update({ sort_order: n }).eq("id", x.id);
    if (error) { alert(`Couldn't move it: ${error.message}`); break; }
    x.sort_order = n;
  }
  obRedraw();
}

async function obAddPerson() {
  const t = obTrack(obAdmin.track), who = $("obaPerson").value, start = $("obaStart").value;
  if (!who || pkUnfinished("obaPerson")) {
    obSay("obaPersonMsg", "Search for someone and pick them from the list.");
    const find = $("obaPersonFind");
    return find && find.focus();
  }
  if (!start) return obSay("obaPersonMsg", "Give their start date.");
  const { data, error } = await db.from("onboarding_assignments").insert({ track_id: t.id, employee_id: who, start_date: start })
    .select("*").single();
  if (error) return obSay("obaPersonMsg", /duplicate|unique/i.test(error.message) ? "They're on it already." : error.message);
  obAssigned.push(data);
  // Ready for the next one, who may have started the same day.
  obAdmin.start = start;
  renderOnboardingAdmin();
  $("obaPersonFind").focus({ preventScroll: true });
  obSay("obaPersonMsg", `Added ${obName(obPerson(who))}. They're told in the app, if they have it.`, false);
  notify("onboarding_added", data.id);
  safely(renderLocationOnboarding, renderLocationOverview);
}

async function obRemovePerson(id) {
  const a = obAssigned.find(x => x.id === id), e = a && obPerson(a.employee_id), t = a && obTrack(a.track_id);
  if (!a) return;
  const ticked = obChecks.filter(c => c.assignment_id === id).length, kept = obRecords.some(r => r.assignment_id === id);
  if (!confirm(`Take ${obName(e)} off ${t ? t.name : "the track"}? ${kept ? "Their finished checklist stays under Completed."
    : `${ticked ? `Their ${lxPlural(ticked, "tick")} ${ticked === 1 ? "goes" : "go"} too. ` : ""}This can't be undone.`}`)) return;
  const { error } = await db.from("onboarding_assignments").delete().eq("id", id);
  if (error) return alert(`Couldn't take them off: ${error.message}`);
  obAssigned = obAssigned.filter(x => x.id !== id);
  obChecks = obChecks.filter(c => c.assignment_id !== id);
  obOpen.delete(id);
  if (kept) await obLoadRecords();
  obRedraw();
}

// A completed checklist made by mistake, once its person is off the track.
async function obForget(id) {
  const r = obRecords.find(x => x.id === id);
  if (!r || !confirm(`Delete ${r.person_name || "this person"}'s completed ${r.track_name} checklist? It's the only copy, and this can't be undone.`)) return;
  const { error } = await db.from("onboarding_records").delete().eq("id", id);
  if (error) return alert(`Couldn't delete it: ${error.message}`);
  obRecords = obRecords.filter(x => x.id !== id);
  obRedraw();
}

async function obSetStart(id, value) {
  const a = obAssigned.find(x => x.id === id);
  if (!a || !value || value === a.start_date) return;
  const { error } = await db.from("onboarding_assignments").update({ start_date: value }).eq("id", id);
  if (error) { alert(`Couldn't change the start date: ${error.message}`); return renderOnboardingAdmin(); }
  a.start_date = value;
  obRedraw();
}

// Ticks or unticks an item, once they've said so.
async function obTick(button) {
  const [aid, iid] = button.dataset.obTick.split("|");
  const a = obAssigned.find(x => x.id === aid), i = obItems.find(x => x.id === iid);
  if (!a || !i) return;
  const e = obPerson(a.employee_id), s = obList(a), done = !s.finished && !obCheck(a, i);
  if (!confirm(done ? `Mark "${i.title}" done for ${obName(e)}?${s.done === s.total - 1 ? " That's the last one: their checklist moves to Completed." : ""}`
    : `Untick "${i.title}" for ${obName(e)}? ${s.finished ? "Their checklist comes off Completed and goes back to in progress." : "It goes back to not done."}`)) return;
  button.disabled = true;
  const { data, error } = await db.rpc("check_onboarding_item", { assignment: aid, item: iid, done });
  if (error) { button.disabled = false; return alert(`That didn't save: ${error.message}`); }
  obChecks = obChecks.filter(c => !(c.assignment_id === aid && c.item_id === iid));
  if (done) obChecks.push({ id: `local-${aid}-${iid}`, assignment_id: aid, item_id: iid, done_at: data || new Date().toISOString(),
    done_by: me.id, done_by_name: (profile && profile.full_name) || me.email || "" });
  // The last tick made a record of it, and a tick taken back took it away.
  if (s.finished || (done && obList(a).finished)) await obLoadRecords();
  obRedraw();
}

// A completed checklist as a PDF: whose, when they started and finished, then
// each item with when it was due, when it was done and who ticked it. jsPDF's
// fonts are Latin-1, so dashes and quotes go plain.
function obPdf(id) {
  const x = [...obCompleted(), ...obMine()].find(y => y.a.id === id);
  if (!x || !x.s.finished) return;
  const r = x.s.record, name = obWho(x);
  const latin = (t) => String(t ?? "").replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/…/g, "...").replace(/·/g, "-").replace(/[^\x00-\xFF]/g, "");
  const date = (at) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const day = (ymd) => dateOnly(ymd).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter" });
  const W = 612, H = 792, M = 44, CW = W - M * 2, BOTTOM = H - M - 20;
  const red = [204, 0, 51], ink = [30, 30, 30], grey = [110, 110, 110], light = [246, 245, 243];
  // The item, then due, done and who ticked it.
  const cols = [["Item", M + 8], ["Due", M + 268], ["Done", M + 345], ["Ticked by", M + 422]];
  let y = 0;
  const head = () => {
    doc.setFillColor(238, 236, 233); doc.rect(M, y, CW, 17, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(...grey);
    cols.forEach(([label, at]) => doc.text(label.toUpperCase(), at, y + 11.5));
    y += 22;
  };
  doc.setFillColor(...red); doc.rect(0, 0, W, 84, "F");
  doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(22); doc.text(latin(companyCaps()), M, 38);
  doc.setFontSize(10); doc.text("ON-BOARDING COMPLETED", M, 56);
  doc.setFontSize(18); doc.text(latin(name), W - M, 40, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(latin(x.t.name), W - M, 58, { align: "right" });
  y = 106;

  const facts = [["Started", day(x.a.start_date)], ["Finished", date(x.s.finishedAt)], ["Items done", `${x.s.done} of ${x.s.total}`],
    ["Job", r ? r.person_job : rpJob(x.e)], ["Location", r ? r.location_name : plPlace(x.e)], ["Employee number", r ? r.employee_number : x.e.employee_number]]
    .filter(([, value]) => value);
  const deep = Math.ceil(facts.length / 3) * 32 + 12;
  doc.setFillColor(...light); doc.roundedRect(M, y, CW, deep, 4, 4, "F"); doc.setFillColor(...red); doc.rect(M, y, 3, deep, "F");
  facts.forEach(([label, value], n) => {
    const at = M + 14 + (n % 3) * (CW / 3), down = y + 17 + Math.floor(n / 3) * 32;
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(...grey); doc.text(label.toUpperCase(), at, down);
    doc.setFontSize(11); doc.setTextColor(...ink); doc.text(doc.splitTextToSize(latin(value), CW / 3 - 20)[0], at, down + 14);
  });
  y += deep + 18;
  head();
  x.s.list.forEach((z, n) => {
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
    const title = doc.splitTextToSize(latin(`${n + 1}. ${z.i.title}`), 250);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
    const about = z.i.details ? doc.splitTextToSize(latin(z.i.details), 250) : [];
    const by = doc.splitTextToSize(latin(z.check.done_by_name || "-"), CW - 430);
    const tall = Math.max(title.length * 12 + about.length * 10.5, by.length * 11) + 10;
    if (y + tall > BOTTOM) {
      doc.addPage(); doc.setFillColor(...red); doc.rect(0, 0, W, 6, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...grey);
      doc.text(latin(`${companyCaps()}  -  ON-BOARDING COMPLETED  -  ${name.toUpperCase()}`), M, 24);
      y = 40; head();
    }
    if (n % 2) { doc.setFillColor(...light); doc.rect(M, y - 3, CW, tall, "F"); }
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...ink); doc.text(title, cols[0][1], y + 8);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...grey);
    if (about.length) doc.text(about, cols[0][1], y + 8 + title.length * 12);
    doc.setFontSize(9); doc.setTextColor(...ink);
    doc.text(latin(day(z.due)), cols[1][1], y + 8); doc.text(latin(date(z.check.done_at)), cols[2][1], y + 8); doc.text(by, cols[3][1], y + 8);
    y += tall;
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setDrawColor(220); doc.line(M, H - M + 2, M + CW, H - M + 2);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...grey);
    doc.text(latin(`${companyLegal()}  -  On-boarding  -  ${name}`), M, H - M + 14);
    doc.setFont("helvetica", "bold"); doc.text(`Page ${p} of ${pages}`, W - M, H - M + 14, { align: "right" });
  }
  doc.save(latin(`On-boarding - ${name} - ${x.t.name}.pdf`).replace(/[\\/:*?"<>|]/g, "-"));
}

document.addEventListener("click", (event) => {
  const tick = event.target.closest("[data-ob-tick]");
  if (tick) return obTick(tick);
  const toggle = event.target.closest("[data-ob-toggle]");
  if (toggle) {
    const id = toggle.dataset.obToggle;
    if (obOpen.has(id)) obOpen.delete(id); else obOpen.add(id);
    return obRedrawList(toggle);
  }
  const pdf = event.target.closest("[data-ob-pdf]");
  if (pdf) return obPdf(pdf.dataset.obPdf);
  const forget = event.target.closest("[data-ob-forget]");
  if (forget) return obForget(forget.dataset.obForget);
  const all = event.target.closest("[data-ob-all]");
  if (all) { obDoneAll[all.dataset.obAll] = true; return obRedrawList(all); }
  const go = event.target.closest("[data-ob-go]");
  if (go) {
    obOpen.add(go.dataset.obGo);
    renderLocationOnboarding();
    const tab = document.querySelector('#locationNav [data-tab="locationonboarding"]');
    if (tab) tab.click();
    return;
  }
  const track = event.target.closest("[data-oba-track]");
  if (track) { obAdmin.track = track.dataset.obaTrack; obAdmin.item = obAdmin.start = null; return renderOnboardingAdmin(); }
  const edit = event.target.closest("[data-oba-edit]");
  if (edit) { obAdmin.item = obAdmin.item === edit.dataset.obaEdit ? null : edit.dataset.obaEdit; return renderOnboardingAdmin(); }
  const move = event.target.closest("[data-oba-move]");
  if (move) return obMove(move.closest("[data-oba-item]").dataset.obaItem, move.dataset.obaMove);
  const remove = event.target.closest("[data-oba-remove]");
  if (remove) return obRemovePerson(remove.dataset.obaRemove);
  const act = event.target.closest("[data-oba-act]");
  if (!act) return;
  const run = {
    "save-track": obSaveTrack, retire: () => obSetRetired(true), unretire: () => obSetRetired(false), "delete-track": obDeleteTrack,
    "add-item": () => { obAdmin.item = "new"; renderOnboardingAdmin(); const f = $("obaTitle"); if (f) f.focus(); },
    "cancel-item": () => { obAdmin.item = null; renderOnboardingAdmin(); },
    "save-item": obSaveItem, "delete-item": obDeleteItem, "add-person": obAddPerson
  }[act.dataset.obaAct];
  if (run) run();
});

document.addEventListener("change", (event) => {
  const t = event.target;
  if (t.matches("[data-oba-retired]")) { obAdmin.retired = t.checked; return renderOnboardingAdmin(); }
  if (t.matches("[data-oba-start]")) return obSetStart(t.dataset.obaStart, t.value);
});

// Searching Completed redraws its list alone, so the typing isn't interrupted.
document.addEventListener("input", (event) => {
  const scope = event.target.dataset && event.target.dataset.obFind;
  if (!scope) return;
  obDoneFind[scope] = event.target.value;
  const list = event.target.closest(".sx-panel").querySelector("[data-ob-done]");
  if (list) obRedrawList(list);
});

HOW_IT_WORKS.onboarding = () => [
  ["Tracks and items", [
    "A track is a checklist for one kind of new hire: technicians, say, or parts. Its name and the line under it are what the people on it see.",
    "Each item has a title, and can have a description, a day it's due and someone to ask. <b>Due within</b> counts from the person's start date, and 0 is their first day.",
    "The contact comes from the People list, so their name, job and email stay right by themselves. One who has left is flagged for you to replace."]],
  ["Putting someone on", [
    "Pick them from the People list and check the start date. They're told in the app, and see their own checklist under HR, to read only.",
    "Someone can be on more than one track. <b>Take off</b> removes them, and their ticks with them."]],
  ["Who ticks", [
    "The admins of the person's location, and owners. Nobody ticks their own, unless they're an owner.",
    `They do it under HR in the app, on the web page, or on the ${cabGoto("locationonboarding", "Location Dashboard")}. It asks first, and keeps who ticked it and when.`,
    "Their location's admins are told on the morning an item is due, and once more the next morning if it's still open."]],
  ["Changing a track", [
    "A new item reaches everyone still going. Deleting one takes it off their checklists, ticks and all, and says how many first.",
    "<b>Retire it</b> stops a track being offered and keeps the checklists. One nobody is on can be deleted."]],
  ["Finished ones", [
    "Ticking the last item finishes a checklist, and a copy is kept for good as it was that day. It stays when they leave, and nothing you change on the track later changes it.",
    "They're all under <b>Completed</b>, to search or save as a PDF. To delete one made by mistake, take the person off the track first."]]
];

HOW_IT_WORKS.locationonboarding = () => [
  ["What's here", [
    "Everyone new at this location who's on a checklist, with how far they've got and what's next, then every checklist finished here.",
    `Owners make the checklists and put people on them${isOwner() ? `, on ${cabGoto("onboarding", "On-boarding")}` : ". If someone new isn't here, ask one"}.`]],
  ["Ticking items off", [
    "Open someone and tick what's done. It asks first, so a stray click never ticks one, and keeps the day and who ticked it. A tick can be taken back.",
    "Nobody ticks their own, unless they're an owner. The person sees theirs under HR, to read only."]],
  ["Due and overdue", [
    "Each item is due so many days after the start date. One that's past its day is overdue: red here, and on the location's To do.",
    "The location's admins are told on the morning an item is due, and once more the next morning if it's still open."]],
  ["Finished ones", [
    "Ticking the last item finishes it, and it's kept for good as it was that day, even after they leave. Open one to download it as a PDF.",
    "Taking back a tick on a finished one puts it back in progress."]]
];
