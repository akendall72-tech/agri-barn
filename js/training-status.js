// Training Status
//
// The AGCO dealer metric, Training Status for everyone, and its Classes tab
// (the course report).

// ---------------------------------------------------------------- training status
//
// Technician AGCO training hours, EPA 609 and everyone's training history
// (migration 0043). Its people are the People list's (0193), with their job and
// location; technicians are the jobs that count as technicians on Admin →
// Jobs. What they've taken is kept here: the history a company started with,
// credit given and classes completed.
//
// The dealer metric: a share of technicians need the full AGCO training hours.
//
// The database decides who sees which rows: everyone their own, a location
// admin their location's, owners everyone's. So the same page works for all
// three: it just shows whatever came back.

let tsPeople = [], tsSources = null, trainingStatusError = null;
// Who a driving test can be about: since 0092, people who passed the online
// course in the last 30 days and haven't been tested, from
// forklift_eligible_people(). The same list the app uses.
let evalPeople = [];
// The Training Manager's hand ticks (0153): technicians planned to get to the
// hours some other way, such as credit from outside. One plan for the company
// a year (0179), by person key; only the Training Manager changes it. These
// two are this year's; tsMarksAll is every year's.
let tsPlan = new Set();
let tsPlanMarks = new Map();       // person key -> { marked_by_name, marked_at }
let tsMarksAll = [];
// Each technician's AGCO hours they're registered for this year and haven't
// earned yet, with the classes (0152), by person key. Empty before 0152.
let tsRegistered = new Map();
// Another AGCO year on Training Status (0179): next year's plan, or how a past
// one ended. Its hours and registrations load when it's picked, into tsYears
// (year -> { hours, registered, error }); the dashboards keep to this year.
// tsAgcoYears: the years anyone has AGCO hours in, for the picker.
const tsYears = new Map();
let tsAgcoYears = [];
// agcoYear: the AGCO year Summary, Technicians and Planning show; null is this
// one. year is the History tab's class year.
let tsState = { tab: "summary", filter: "all", store: null, everyone: false, year: null, agcoYear: null };

// The dealer metric: the share of technicians who need 24+ AGCO hours. AGCO
// sets it, so it's a setting owners change on the admin page (65% by default).
const tsGoalPercent = () => {
  const value = Number(tsSources && tsSources.goal_percent);
  return value > 0 && value <= 100 ? value : 65;
};

// The hours a technician needs. AGCO's credits report states it per person
// inside the credit rule title ("... Number of Credits: 24"), and that wins —
// it is what AGCO actually applied to them. This is the answer for everyone
// the report is quiet about, and it supplies the wording everywhere. Owners
// change it on the admin page; migration 0052.
const tsRequiredHours = () => {
  const value = Number(tsSources && tsSources.required_hours);
  return value > 0 && value <= 200 ? value : 24;
};
const tsGoal = () => tsGoalPercent() / 100;

async function loadTrainingStatus() {
  const [people, sources, plan, evaluable, registered, agcoYears] = await Promise.all([
    allRows(() => db.from("training_status_people").select("*").order("person_key")),
    db.rpc("training_status_sources"),
    allRows(() => db.from("training_plan_marks").select("*").order("person_key").order("id")),
    db.rpc("forklift_eligible_people"),
    db.rpc("training_plan_registrations"),
    db.rpc("training_agco_years")
  ]);
  trainingStatusError = people.error ? people.error.message : null;
  tsPeople = people.data || [];
  // The driving test picker, loaded with everything else. Not yourself: the
  // database refuses it.
  const mine = ((me && me.email) || "").toLowerCase();
  evalPeople = (evaluable.data || [])
    .filter(r => (r.email || "").toLowerCase() !== mine);
  tsSources = sources.error ? null : sources.data;
  tsMarksAll = plan.error ? [] : plan.data || [];
  tsThisYearsMarks();
  tsRegistered = tsRegistrations(registered);
  tsAgcoYears = agcoYears.error ? [] : (agcoYears.data || []).map(Number);
  // Another year's hours are as fresh as this load.
  tsYears.clear();
}

const tsRegistrations = (answer) => new Map((answer.error ? [] : answer.data || [])
  .map(r => [r.person_key, { hours: Number(r.hours) || 0, classes: r.classes || [] }]));

// ---- the year -------------------------------------------------------------------------------
//
// This AGCO year is the calendar year the records are built for (0125); the
// picker offers next year, this one, and any year with hours.
const tsThisYear = () => Number(tsPeriod()) || new Date().getFullYear();
const tsShownYear = () => tsState.agcoYear || tsThisYear();
// A tick with no year (before 0179) is this year's.
const tsMarkYear = (r) => Number(r.plan_year) || tsThisYear();
const tsMarksOf = (y) => new Map(tsMarksAll.filter(r => tsMarkYear(r) === y).map(r => [r.person_key, r]));
function tsThisYearsMarks() {
  tsPlanMarks = tsMarksOf(tsThisYear());
  tsPlan = new Set(tsPlanMarks.keys());
}

async function tsLoadYear(y) {
  tsYears.set(y, { loading: true });
  const [hours, registered] = await Promise.all([
    db.rpc("training_agco_year", { plan_year: y }),
    db.rpc("training_plan_registrations", { plan_year: y })
  ]);
  tsYears.set(y, {
    error: hours.error ? (/does not exist|schema cache/i.test(hours.error.message)
      ? "Run migration 0179_training_years.sql in the SQL editor to see another year." : hours.error.message) : null,
    hours: new Map((hours.data || []).map(r => [r.person_key, { hours: Number(r.agco_hours) || 0, entries: r.agco_entries || [] }])),
    registered: tsRegistrations(registered)
  });
  if (tsShownYear() === y) tsRedraw();
}

// Draws one of Training Status's tabs for the year picked: that year's hours,
// registrations and ticks stand in for this year's while it's drawn.
function tsInShownYear(fn) {
  const y = tsShownYear(), data = tsYears.get(y);
  if (y === tsThisYear()) return fn(tsModel());
  const kept = [tsPlan, tsPlanMarks, tsRegistered];
  tsPlanMarks = tsMarksOf(y);
  tsPlan = new Set(tsPlanMarks.keys());
  tsRegistered = data.registered;
  try {
    return fn(tsModel(tsPeople.map(r => {
      const h = data.hours.get(r.person_key);
      return { ...r, agco_hours: h ? h.hours : 0, agco_entries: h ? h.entries : [], in_credits: true };
    })));
  } finally {
    [tsPlan, tsPlanMarks, tsRegistered] = kept;
  }
}

const tsYearTab = () => companyHas("agco") && ["summary", "techs", "plan"].includes(tsState.tab);

function tsYearPick() {
  if (!tsYearTab()) return "";
  const now = tsThisYear(), y = tsShownYear();
  const years = [...new Set([now + 1, now, y, ...tsAgcoYears])].filter(v => v >= 2000 && v <= now + 1).sort((a, b) => b - a);
  return `<select data-ts-agco-year aria-label="AGCO year" class="ts-year-pick">${years.map(v =>
    `<option value="${v}"${v === y ? " selected" : ""}>${v}${v === now ? " (this year)" : v === now + 1 ? " (next year)" : ""}</option>`).join("")}</select>`;
}

// The tab, for the year picked.
const tsShownBody = () => tsYearTab() ? tsYearBody() + AGCO_NOTE : tsBody(tsModel());

function tsYearBody() {
  const y = tsShownYear(), now = tsThisYear();
  if (y === now) return tsBody(tsModel());
  const data = tsYears.get(y);
  if (!data) tsLoadYear(y);
  if (!data || data.loading) return `<div class="card"><p class="note" style="margin:0">Loading ${y}…</p></div>`;
  if (data.error) return `<div class="card"><p class="note" style="margin:0">${esc(data.error)}</p></div>`;
  const note = y > now
    ? `${y} hasn't begun, so nobody has hours toward it yet. Planning shows who's registered for its classes and who's ticked.`
    : `${y} is over: each technician's AGCO hours for it, as their records have them now.`;
  return `<p class="note ts-year-note">${note}</p>` + tsInShownYear(m => tsBody(m));
}

// ---- the plan ------------------------------------------------------------------------------
//
// Someone is planned when they're ticked by hand, or, by themselves, when
// they're registered for AGCO classes this year that get them to the hours
// (0152): 4 hours and a 16-hour class isn't enough; add an 8-hour class and
// it is. The registered tick can't be taken off by hand; cancelling the seat
// takes it off. Anyone else is ticked by the Training Manager (0153). The
// app's TrainingStatusStore says the same.
const tsRegisteredHours = (t) => (tsRegistered.get(t.key) || {}).hours || 0;
const tsByRegistration = (t) => !t.met && tsRegisteredHours(t) > 0 && (t.hours || 0) + tsRegisteredHours(t) >= t.required;
const tsPlanned = (t) => !t.met && (tsPlan.has(t.key) || tsByRegistration(t));
// "Fendt Track Level 4 (16 hrs, Dec 2), Electrical (8 hrs, Dec 9)", for a tooltip.
const tsRegisteredClasses = (t) => ((tsRegistered.get(t.key) || {}).classes || [])
  .map(c => `${c.title} (${Number(c.hours)} hrs, ${usDate(c.starts_on)})`).join(", ");

// ---- names and numbers ---------------------------------------------------------------

const tsText = (value) => String(value ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();

// People are matched by their employee number (tsEmployeeNumber), then by
// work email. A name only stands in for someone with neither, which today is
// nobody: "Andrés  Pérez-Gómez" and "andres perez gomez" are the same key.
//
// THIS WRITES name_key, AND TWO OTHER PLACES READ IT. Change one and people
// stop matching their own records — which is what happened with accents until
// migration 0049. Keep all three the same:
//
//   supabase/migrations/0049_name_key_accents  training_name_key()
//   Agri-Barn/.../PersonName.swift             PersonName.key(_:)
//
// The rule: an accented letter becomes the plain letter under it, everything
// else that isn't a-z is a gap, lower case. A letter that isn't an accented
// ASCII letter -- ø, ß, æ -- is not folded; NFD leaves it alone and it becomes
// a gap. 0049 carries the list of names all three are checked against.
const tsNameKey = (first, last) => `${first} ${last}`.normalize("NFD").replace(/[̀-ͯ]/g, "")
  .toLowerCase().replace(/[^a-z]+/g, " ").trim();

// "004217", or "4217" from a spreadsheet that dropped the zeros: the same
// person. Digits are padded back to six; anything else is kept, in capitals.
// The database's employee_number_key() is the same rule.
const tsEmployeeNumber = (value) => {
  const text = tsText(value);
  if (!text) return "";
  return /^\d+$/.test(text) ? text.replace(/^0+/, "").padStart(6, "0") : text.toUpperCase();
};

// ---- the model --------------------------------------------------------------------------

// Field Support, the office, goes after the locations that sell and service,
// under whichever name it has now.
const tsStoreLast = (store) => store === "Field Support" || (!!storeLocation("Field Support") && storeLocation(store) === storeLocation("Field Support"));

// Whatever rows this person may see, worked into the metric.
function tsModel(rows = tsPeople) {
  const people = rows.map(r => ({
    key: r.person_key, number: r.employee_number || "", email: r.email || "", first: r.first_name, last: r.last_name,
    name: `${r.first_name} ${r.last_name}`.trim(), job: r.job, store: r.store || "No store",
    // Technician, parts, sales or other, as the database marked it (0180).
    isTech: r.is_technician, jobKind: r.job_kind || null, hours: r.agco_hours === null || r.agco_hours === undefined ? null : Number(r.agco_hours),
    // "Met" is worked out here rather than read from agco_met, which was
    // decided at upload time against whatever the requirement was then.
    // Otherwise changing the hours would move every label and none of the
    // numbers.
    //
    // The setting decides for everyone. The report states a figure per person
    // too (requiredInReport), but AGCO changes the requirement long before the
    // reports catch up, and every technician on the roster has a report figure
    // — so a setting that only filled gaps would move nobody.
    required: tsRequiredHours(),
    requiredInReport: Number(r.agco_required) || null,
    met: (Number(r.agco_hours) || 0) >= tsRequiredHours(),
    epa609: !!r.epa_609,
    inCredits: !!r.in_credits, classes: r.classes || [], entries: r.agco_entries || []
  }));
  const byName = (a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first);
  const techs = people.filter(p => p.isTech).sort((a, b) => a.store.localeCompare(b.store) || byName(a, b));
  const metCount = techs.filter(t => t.met).length;
  const goalCount = Math.ceil(techs.length * tsGoal() - 1e-9);
  const years = new Set();
  people.forEach(p => p.classes.forEach(c => years.add(c.completed.slice(0, 4))));
  return {
    people: people.sort(byName), techs, metCount, goalCount,
    pct: techs.length ? metCount / techs.length : 0,
    neededForGoal: Math.max(0, goalCount - metCount),
    epaCount: techs.filter(t => t.epa609).length,
    stores: [...new Set(people.map(p => p.store))].sort((a, b) =>
      tsStoreLast(a) - tsStoreLast(b) || a.localeCompare(b)),
    missingCredits: techs.filter(t => !t.inCredits),
    years: [...years].sort().reverse()
  };
}

// "2026", the year the AGCO hours count toward.
const tsPeriod = () => (tsSources && tsSources.credits && tsSources.credits.period) || "";
const tsHoursHead = () => `AGCO hours (${tsShownYear()})`;

// A course or credit the Training Manager gave by hand (0121).
// Credits this system wrote (0121): given by hand, from a completed class (0124), or an online course finished (0197).
const tsGivenTag = (c) => c && c.source === "manual"
  ? ` <span class="badge b-none ts-given">${{ class: "From a class", online: "Online course" }[c.kind] || "Given by hand"}</span>` : "";

// "16 hrs · Level 4 Balers · Feb 11" for each credit that makes up the hours.
function tsEntries(t) {
  if (!t.entries || !t.entries.length) return "";
  return `<div class="ts-entries">${t.entries.map(e => `<span>${esc(e.hours)} hrs${e.title ? ` · ${esc(e.title)}` : ""}${tsGivenTag(e)}${
    e.earned ? ` · ${esc(newsDate(e.earned).replace(/, \d{4}$/, ""))}` : ""}</span>`).join("")}</div>`;
}

const tsPct = (n) => `${(Math.round(n * 1000) / 10).toFixed(1)}%`;

// ---- the page -----------------------------------------------------------------------------

function trainingStatusView() {
  const admin = isAdmin();
  const agco = companyHas("agco");
  const intro = hero(admin ? "Training Status" : "My Training",
    admin ? (agco ? "Technician AGCO training hours against the dealer metric, EPA 609, and training history."
                  : "Everyone's training history, and who has and hasn't taken each class.")
          : (agco ? "Your AGCO training hours, EPA 609 and the classes you've completed." : "Your EPA 609 and the classes you've completed."));
  if (trainingStatusError) {
    return intro + `<div class="card"><p class="note">${/does not exist|schema cache/i.test(trainingStatusError)
      ? "Training Status isn't switched on yet." : esc(trainingStatusError)}</p></div>`;
  }
  const model = tsModel();
  if (!admin) return intro + tsSelfView(model);
  if (!model.people.length) {
    return intro + `<div class="card"><p class="note">${isOwner() ? "Nobody yet. Put everyone on Admin → People → <b>People list</b>, and they're here too."
      : "Nobody at your location is on the People list yet."}</p></div>`;
  }
  const scope = isOwner() ? "All locations" : myLocations().length > 1
    ? `Your locations: ${esc(myLocationNames().join(", "))}` : `Your location: ${esc(locations[profile.location_id] || "not set")}`;
  // An AGCO dealer's Summary, Technicians and Planning are all AGCO's hours (0149).
  const tabs = [["summary", "Summary"], ["techs", "Technicians"], ["history", "History"], ["plan", "Planning"], ["classes", "Classes"]]
    .filter(([id]) => agco || id === "history" || id === "classes");
  if (!tabs.some(([id]) => id === tsState.tab)) tsState.tab = tabs[0][0];
  return intro + `<div id="tsPage">
    <div class="row ts-tabs"><div class="chips" style="margin:0">${tabs.map(([id, label]) =>
      `<button class="chip${tsState.tab === id ? " on" : ""}" data-ts-tab="${id}">${label}</button>`).join("")}</div>
      <span class="ts-tabs-end"><span id="tsYearPick">${tsYearPick()}</span><span class="pill">${scope}</span></span></div>
    <div id="tsBody">${tsShownBody()}</div></div>`;
}

// An employee's own record: hours toward 24, 609, and what they've taken.
function tsSelfView(m) {
  const own = tsMine();
  const mine = (own && m.people.find(p => p.key === own.person_key)) || m.people[0];
  if (!mine) {
    const number = profile && profile.employee_number;
    return `<div class="card"><b>No training record found for you yet</b>
      <p class="note" style="margin-bottom:0">Records are matched by your employee number${number ? ` (#${esc(number)})` : ""},
        then by your work email${me.email ? ` (${esc(me.email)})` : ""}. If yours is kept under another number or
        address, ask the training department.</p></div>`;
  }
  const years = {};
  mine.classes.forEach(c => { (years[c.completed.slice(0, 4)] ||= []).push(c); });
  return `<div class="ts-cards">
      <div class="card ts-kpi"><small>${esc(mine.job.replace(/^\d+\s*-\s*/, "") || "Employee")} · ${esc(mine.store)}</small>
        <strong style="font-size:26px">${esc(mine.name)}</strong>
        ${mine.isTech && !companyHas("agco") ? `<span>${mine.epa609 ? `<span class="badge b-current">EPA 609</span>`
          : `<span class="badge b-expired">No EPA 609 yet</span>`}</span>` : ""}
        ${mine.isTech && companyHas("agco") ? `${mine.hours === null ? `<span class="note">Not on the credits report yet.</span>` : `
          <span>AGCO training hours${tsPeriod() ? ` in ${esc(tsPeriod())}` : " this year"}</span>${tsHoursCell(mine)}${tsEntries(mine)}
          <span>${mine.met ? `<span class="badge b-current">${tsRequiredHours()} hours met</span>`
            : `<span class="badge b-expired">${Math.max(0, mine.required - mine.hours)} more hours to reach ${mine.required}</span>`}
          ${mine.epa609 ? `<span class="badge b-current">EPA 609</span>` : `<span class="badge b-expired">No EPA 609 yet</span>`}</span>`}` : ""}
      </div></div>
    ${mine.isTech && companyHas("agco") ? AGCO_NOTE : ""}
    <div class="card"><h2>Classes completed</h2>
      ${Object.keys(years).length ? Object.keys(years).sort().reverse().map(y => `<div class="ts-year">${y}
        <span>${years[y].length}</span></div><ul class="ts-classes">${years[y].map(c =>
        `<li><span>${esc(c.course)}${tsGivenTag(c)}</span><time>${esc(newsDate(c.completed))}</time></li>`).join("")}</ul>`).join("")
      : `<p class="note">None on the OLT and ILT report yet.</p>`}
    </div>`;
}

// Records built here from the history and the credits, not the uploads (0125).
const tsBuiltHere = () => !!(tsSources && tsSources.records_from === "here");

function tsBody(model) {
  switch (tsState.tab) {
    case "techs": return tsTechsTab(model);
    case "history": return tsHistoryTab(model);
    case "plan": return tsPlanTab(model);
    // Who has and hasn't taken a class, which was its own Course Report page.
    case "classes": return `<div id="crPage">${crPageInner()}</div>`;
    default: return tsSummaryTab(model);
  }
}

// The bar with the goal's line on it.
function tsMeter(pct, projected = null) {
  return `<div class="ts-meter" role="img" aria-label="${tsPct(pct)} of technicians, goal ${tsGoalPercent()}%">
    ${projected !== null && projected > pct ? `<i class="ts-proj" style="width:${Math.min(100, projected * 100)}%"></i>` : ""}
    <i class="ts-now${pct >= tsGoal() ? " ok" : ""}" style="width:${Math.min(100, pct * 100)}%"></i>
    <b class="ts-goal" style="left:${tsGoalPercent()}%"><span>Goal ${tsGoalPercent()}%</span></b></div>`;
}

function tsSummaryTab(m) {
  const stores = m.stores.map(store => {
    const techs = m.techs.filter(t => t.store === store);
    if (!techs.length) return "";
    const met = techs.filter(t => t.met).length;
    const epa = techs.filter(t => t.epa609).length;
    return `<tr><td><b>${esc(store)}</b></td><td class="num">${techs.length}</td>
      <td class="num">${met}</td><td class="num">${tsPct(met / techs.length)}</td>
      <td class="num">${epa} of ${techs.length}</td></tr>`;
  }).join("");
  return `<div class="ts-cards">
      <div class="card ts-kpi">
        <small>Technicians with ${tsRequiredHours()}+ AGCO training hours in ${tsShownYear()}</small>
        <strong class="${m.pct >= tsGoal() ? "ok" : "short"}">${tsPct(m.pct)}</strong>
        ${tsMeter(m.pct)}
        <span>${m.metCount} of ${m.techs.length} technicians. ${m.neededForGoal
          ? `<b>${m.neededForGoal} more</b> needed to reach ${tsGoalPercent()}%${isOwner() ? "" : " here"} (${m.goalCount} technicians).`
          : "The dealer metric is met."}</span>
      </div>
      <div class="card ts-kpi">
        <small>Technicians with an EPA 609 credit</small>
        <strong>${tsPct(m.techs.length ? m.epaCount / m.techs.length : 0)}</strong>
        <span>${m.epaCount} of ${m.techs.length} technicians. ${m.techs.length - m.epaCount} still need one.</span>
      </div>
    </div>
    <div class="card"><h2>By location</h2>
      <div style="overflow-x:auto"><table class="ts-table">
        <thead><tr><th>Location</th><th class="num">Technicians</th><th class="num">${tsRequiredHours()}+ hrs</th>
          <th class="num">%</th><th class="num">EPA 609</th></tr></thead>
        <tbody>${stores}</tbody></table></div></div>
    ${m.missingCredits.length ? `<p class="note">Not on the credits report, so counted as not met:
      ${m.missingCredits.map(t => esc(t.name)).join(", ")}.</p>` : ""}`;
}

function tsHoursCell(t) {
  if (t.hours === null) return `<span class="note">Not on the report</span>`;
  const pct = Math.min(100, (t.hours / t.required) * 100);
  return `<div class="ts-hours"><div class="ts-bar"><i class="${t.met ? "ok" : ""}" style="width:${pct}%"></i></div>
    <span>${t.hours} hrs</span></div>`;
}

function tsTechsTab(m) {
  const filters = [["all", "All technicians"], ["hours", `Still need ${tsRequiredHours()} hrs`], ["609", "Missing 609"]];
  const keep = (t) => tsState.filter === "hours" ? !t.met : tsState.filter === "609" ? !t.epa609 : true;
  const groups = m.stores.map(store => {
    const techs = m.techs.filter(t => t.store === store && keep(t));
    if (!techs.length) return "";
    return `<tr class="ts-group"><td colspan="4">${esc(store)} <span>${techs.length}</span></td></tr>` +
      techs.map(t => `<tr><td><b>${esc(t.name)}</b><div class="note">${esc(t.job.replace(/^\d+\s*-\s*/, ""))}</div></td>
        <td>${tsHoursCell(t)}${tsEntries(t)}</td>
        <td>${t.met ? `<span class="badge b-current">Met</span>`
          : `<span class="badge b-expired">Needs ${Math.max(0, t.required - (t.hours || 0))} hrs</span>`}</td>
        <td>${t.epa609 ? `<span class="badge b-current">Yes</span>` : `<span class="badge b-expired">No</span>`}</td></tr>`).join("");
  }).join("");
  return `<div class="chips">${filters.map(([id, label]) =>
      `<button class="chip${tsState.filter === id ? " on" : ""}" data-ts-filter="${id}">${label}</button>`).join("")}</div>
    <div class="card" style="padding:0;overflow:hidden"><div style="overflow-x:auto"><table class="ts-table">
      <thead><tr><th>Technician</th><th>${tsHoursHead()}</th><th>24 hrs</th><th>EPA 609</th></tr></thead>
      <tbody>${groups || `<tr><td colspan="4" class="note">Nobody — everyone's there.</td></tr>`}</tbody>
    </table></div></div>`;
}

function tsHistoryTab(m) {
  const store = tsState.store && m.stores.includes(tsState.store) ? tsState.store
    : (m.stores.find(s => m.techs.some(t => t.store === s)) || m.stores[0]);
  const year = tsState.year && m.years.includes(tsState.year) ? tsState.year : (tsState.year === "all" ? "all" : m.years[0] || "all");
  const pool = tsState.everyone ? m.people : m.techs;
  const count = (s) => pool.filter(p => p.store === s).length;
  const people = pool.filter(p => p.store === store);
  const rows = people.map(p => {
    const classes = p.classes.filter(c => year === "all" || c.completed.startsWith(year));
    return `<tr><td><b>${esc(p.name)}</b><div class="note">${esc(p.job.replace(/^\d+\s*-\s*/, ""))}</div>
        ${p.isTech ? `<div class="ts-tags">${p.hours !== null ? `<span class="pill">${p.hours} AGCO hrs</span>` : ""}
          <span class="pill">${p.epa609 ? "609 ✓" : "No 609"}</span></div>` : ""}</td>
      <td>${classes.length ? `<ul class="ts-classes">${classes.map(c =>
        `<li><span>${esc(c.course)}${tsGivenTag(c)}</span><time>${esc(newsDate(c.completed))}</time></li>`).join("")}</ul>` : "—"}</td>
      <td class="num">${classes.length}</td></tr>`;
  }).join("");
  return `<div class="chips">${m.stores.filter(s => count(s)).map(s =>
      `<button class="chip${s === store ? " on" : ""}" data-ts-store="${esc(s)}">${esc(s)} <span class="ts-n">${count(s)}</span></button>`).join("")}</div>
    <div class="row" style="margin:-2px 0 12px">
      <label class="check" style="margin:0"><input type="checkbox" data-ts-everyone ${tsState.everyone ? "checked" : ""}>
        Everyone, not just technicians</label>
      <select data-ts-year style="width:auto;margin:0">
        ${m.years.map(y => `<option value="${y}"${y === year ? " selected" : ""}>${y}</option>`).join("")}
        <option value="all"${year === "all" ? " selected" : ""}>All years</option></select>
    </div>
    <div class="card" style="padding:0;overflow:hidden"><div style="overflow-x:auto"><table class="ts-table">
      <thead><tr><th>${esc(store)} (${people.length})</th><th>Classes completed${year === "all" ? "" : " in " + year}</th>
        <th class="num">Total</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="3" class="note">Nobody here.</td></tr>`}</tbody></table></div></div>`;
}

function tsPlanNumbers(m) {
  const planned = m.techs.filter(tsPlanned).length;
  const registered = m.techs.filter(tsByRegistration).length;
  const projected = m.techs.length ? (m.metCount + planned) / m.techs.length : 0;
  return { planned, registered, projected, stillNeeded: Math.max(0, m.goalCount - m.metCount - planned) };
}

// The words beside someone not there yet: registered, planned, or what's left.
function tsPlanNote(t) {
  const need = Math.max(0, t.required - (t.hours || 0)), reg = tsRegisteredHours(t);
  if (tsByRegistration(t)) return { kind: "registered", text: "Registered", title: `Registered for ${tsRegisteredClasses(t)}` };
  if (tsPlan.has(t.key)) {
    const mark = tsPlanMarks.get(t.key) || {};
    const by = `Ticked${mark.marked_by_name ? ` by ${mark.marked_by_name}` : " by the Training Manager"}${mark.marked_at ? `, ${usDate(String(mark.marked_at).slice(0, 10))}` : ""}`;
    return { kind: "planned", text: "Planned", title: reg ? `${by} · ${reg} hrs registered: ${tsRegisteredClasses(t)}` : by };
  }
  return reg ? { kind: "short", text: `needs ${need - reg} more`, title: `${reg} hrs registered: ${tsRegisteredClasses(t)}` }
    : { kind: "short", text: `needs ${need}`, title: "" };
}

function tsPlanTab(m) {
  const y = tsShownYear();
  if (y < tsThisYear()) {
    return `<div class="card"><p class="note" style="margin:0">${y} is over, so there's nothing left to plan.
      Summary and Technicians show how it ended.</p></div>`;
  }
  const n = tsPlanNumbers(m);
  const groups = m.stores.map(store => {
    const techs = m.techs.filter(t => t.store === store);
    if (!techs.length) return "";
    return `<tr class="ts-group"><td colspan="3">${esc(store)} <span>${techs.filter(t => t.met).length} of ${techs.length} met</span></td></tr>` +
      techs.map(t => `<tr class="${t.met ? "ts-met" : ""}">
        <td><label class="check" style="margin:0"><input type="checkbox" data-ts-plan="${esc(t.key)}"
          data-ts-plan-year="${y}" ${t.met || tsPlanned(t) ? "checked" : ""} ${t.met || tsByRegistration(t) || !isTrainingManager() ? "disabled" : ""}> <b>${esc(t.name)}</b></label></td>
        <td>${tsHoursCell(t)}</td>
        <td>${t.met ? `<span class="badge b-current">Met</span>` : (() => { const n = tsPlanNote(t);
          return n.kind === "registered" ? `<span class="badge b-current" title="${esc(n.title)}">Registered</span>
              <div class="note">${esc(tsRegisteredClasses(t))}</div>`
            : n.kind === "planned" ? `<span class="badge b-answered" title="${esc(n.title)}">Planned</span>`
            : `<span class="note" title="${esc(n.title)}">${n.text.replace(/^needs/, "Needs")} hrs${tsRegisteredHours(t)
              ? ` · ${tsRegisteredHours(t)} registered` : ""}</span>`; })()}</td></tr>`).join("");
  }).join("");
  return `<div class="ts-cards">
      <div class="card ts-kpi"><small>Now</small><strong>${tsPct(m.pct)}</strong>
        <span>${m.metCount} of ${m.techs.length} technicians have ${tsRequiredHours()}+ hours.</span></div>
      <div class="card ts-kpi"><small>With the plan</small>
        <strong class="${n.projected >= tsGoal() ? "ok" : "short"}">${tsPct(n.projected)}</strong>
        ${tsMeter(m.pct, n.projected)}
        <span>${n.planned} planned${n.registered ? `, ${n.registered} by registration` : ""}. ${n.stillNeeded
          ? `<b>${n.stillNeeded} more</b> to reach ${tsGoalPercent()}%.`
          : `That reaches ${tsGoalPercent()}%.`}</span></div>
    </div>
    <div class="row" style="margin:0 0 12px">
      <span class="note" style="flex:1">Anyone registered for AGCO classes in ${y} that get them to ${tsRequiredHours()} hours is
        planned by themselves, and stays planned while they're registered. ${tsPlanHandNote()}</span>
      ${isTrainingManager() ? `<button class="ghost" data-ts-clear ${tsPlan.size ? "" : "disabled"}>Clear the hand ticks</button>` : ""}
      <span class="msg" id="tsPlanMsg"></span></div>
    <div class="card" style="padding:0;overflow:hidden"><div style="overflow-x:auto"><table class="ts-table">
      <thead><tr><th>Technician</th><th>${tsHoursHead()}</th><th></th></tr></thead>
      <tbody>${groups}</tbody></table></div></div>`;
}

function tsRedraw() {
  const body = $("tsBody");
  if (!body) return;
  body.innerHTML = tsShownBody();
  document.querySelectorAll("[data-ts-tab]").forEach(b => b.classList.toggle("on", b.dataset.tsTab === tsState.tab));
  const pick = $("tsYearPick");
  if (pick) pick.innerHTML = tsYearPick();
}

// Who ticks by hand, in words for whoever's looking.
const tsPlanHandNote = () => isTrainingManager()
  ? "Tick anyone else you plan to get there some other way, such as credit from outside the company. Everyone who sees the plan sees your ticks."
  : "The Training Manager ticks anyone else planned to get there some other way, such as credit from outside the company.";

// Everywhere the plan shows, after a tick changes.
function tsPlanChanged() {
  tsRedraw();
  if (document.body.classList.contains("training-mode")) renderTrainingOverview();
  if (document.body.classList.contains("location-mode")) renderLocationOverview();
}

function tsPlanSaid(text, bad) {
  const msg = $("tsPlanMsg");
  if (msg) { msg.textContent = text; msg.className = "msg " + (bad ? "error" : "ok"); }
  else if (bad) alert(text);
}

// A tick, or untick, for a year, as it shows until the database says otherwise.
function tsMark(key, year, on) {
  tsMarksAll = tsMarksAll.filter(r => !(r.person_key === key && tsMarkYear(r) === year));
  if (on) tsMarksAll.push({ person_key: key, plan_year: year, marked_by_name: (profile && profile.full_name) || "",
    marked_at: new Date().toISOString() });
  tsThisYearsMarks();
}

// A tick saves at once, to that year's plan (0153, 0179). The database holds
// it to the Training Manager; the boxes are only there for them.
async function tsSetPlanned(key, on, year) {
  if (!isTrainingManager()) return;
  const { error } = on
    ? await db.from("training_plan_marks").insert({ person_key: key, plan_year: year })
    : await db.from("training_plan_marks").delete().eq("person_key", key).eq("plan_year", year);
  if (error && !(on && /duplicate/i.test(error.message))) {
    tsMark(key, year, !on);
    tsPlanChanged();
    return tsPlanSaid(/row-level|permission/i.test(error.message) ? "Only the Training Manager ticks the plan."
      : /plan_year|does not exist|schema cache/i.test(error.message) ? "Run migration 0179_training_years.sql in the SQL editor first."
      : `Not saved: ${error.message}`, true);
  }
  tsPlanSaid("Saved", false);
}

document.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-ts-tab]");
  if (tab) { tsState.tab = tab.dataset.tsTab; return tsRedraw(); }
  const filter = event.target.closest("[data-ts-filter]");
  if (filter) { tsState.filter = filter.dataset.tsFilter; return tsRedraw(); }
  const store = event.target.closest("[data-ts-store]");
  if (store) { tsState.store = store.dataset.tsStore; return tsRedraw(); }
  if (event.target.closest("[data-ts-clear]")) {
    // The year showing: Clear on next year's plan leaves this year's alone.
    const year = tsShownYear(), kept = tsMarksAll, keys = [...tsMarksOf(year).keys()];
    if (!isTrainingManager() || !keys.length) return;
    if (!confirm(`Clear all ${keys.length} hand ticks from the ${year} plan, for everyone? Anyone registered for classes that get them there stays planned.`)) return;
    tsMarksAll = tsMarksAll.filter(r => tsMarkYear(r) !== year);
    tsThisYearsMarks();
    tsPlanChanged();
    db.from("training_plan_marks").delete().in("person_key", keys).eq("plan_year", year).then(({ error }) => {
      if (error) { tsMarksAll = kept; tsThisYearsMarks(); tsPlanChanged(); tsPlanSaid(`Not cleared: ${error.message}`, true); }
      else tsPlanSaid("Cleared", false);
    });
  }
});

document.addEventListener("change", (event) => {
  const box = event.target.closest("[data-ts-plan]");
  if (box) {
    // Training Status's Planning says which year; the dashboards plan this one.
    const key = box.dataset.tsPlan, year = Number(box.dataset.tsPlanYear) || tsThisYear();
    if (!isTrainingManager()) { box.checked = !box.checked; return; }
    tsMark(key, year, box.checked);
    tsPlanChanged();
    return tsSetPlanned(key, box.checked, year);
  }
  if (event.target.matches("[data-ts-agco-year]")) {
    const y = Number(event.target.value);
    tsState.agcoYear = y === tsThisYear() ? null : y;
    return tsRedraw();
  }
  if (event.target.matches("[data-ts-everyone]")) { tsState.everyone = event.target.checked; return tsRedraw(); }
  if (event.target.matches("[data-ts-year]")) { tsState.year = event.target.value; return tsRedraw(); }
});

// ---- admin: the goal and the hours -----------------------------------------------------------

// What's read from Training Status elsewhere on the dashboards: the reports, and
// the two boxes on Settings.
function renderTsLive() {
  renderReports();
  const goalInput = $("tsGoalInput");
  if (goalInput && document.activeElement !== goalInput) goalInput.value = tsGoalPercent();
  const hoursInput = $("tsHoursInput");
  if (hoursInput && document.activeElement !== hoursInput) hoursInput.value = tsRequiredHours();
  const tiles = $("tsGoalTiles");
  if (!tiles) return;
  const m = tsModel(), met = m.techs.length && m.pct >= tsGoal();
  tiles.innerHTML = cabTile("Technicians", sxNum(m.techs.length), "on the People list", { colour: "slate" })
    + cabTile("Have the hours", tsPct(m.pct), `${tsRequiredHours()} or more this year`, { colour: met ? "green" : "amber" })
    + cabTile("To the goal", met ? "Met" : sxNum(m.neededForGoal), met ? `${tsGoalPercent()}% or better`
      : `more ${m.neededForGoal === 1 ? "technician" : "technicians"} for ${tsGoalPercent()}%`, { colour: met ? "green" : "steel" });
}

$("admin").addEventListener("click", async (event) => {
  const button = event.target.closest('button[data-act="ts-goal"]');
  if (!button) return;
  const card = $("tsGoalCard");
  const value = Number($("tsGoalInput").value);
  const hours = Number($("tsHoursInput").value);
  if (!(value > 0 && value <= 100)) return speak(card, "Enter a percentage from 1 to 100.", true);
  if (!(hours > 0 && hours <= 200)) return speak(card, "Enter the hours as a number from 1 to 200.", true);

  // Changing the hours re-decides who has met the requirement, so say how
  // many people move before it is saved rather than after.
  const before = tsRequiredHours();
  if (hours !== before) {
    const techs = tsPeople.filter(r => r.is_technician);
    const metNow = techs.filter(r => (Number(r.agco_hours) || 0) >= before).length;
    const metAfter = techs.filter(r => (Number(r.agco_hours) || 0) >= hours).length;
    if (!confirm(
          `Change the requirement from ${before} to ${hours} hours?\n\n` +
          `It applies to every technician. ${metNow} of ${techs.length} have met it now; `
          + `${metAfter} of ${techs.length} would meet ${hours}.\n\n` +
          `Nothing needs uploading again: the app and this page work it out as they go.`)) return;
  }

  button.disabled = true;
  const { data, error } = await db.from("training_status")
    .upsert({ id: "current", goal_percent: value, required_hours: hours }, { onConflict: "company_id,id" })
    .select("goal_percent, required_hours");
  button.disabled = false;
  if (error) return speak(card, error.message, true);
  if (!data || !data.length) return speak(card, "Not saved: only an owner can change this.", true);
  await loadTrainingStatus();
  renderTsLive();
  speak(card, `Saved. ${tsGoalPercent()}% of technicians with ${tsRequiredHours()}+ hours.`, false);
});

// The signed-in person's own training row: by their employee number, then
// their work email, as the database's rule does. Never by name: an owner or
// admin sees other people's rows, and a namesake's must never come back as theirs.
function tsMine() {
  const number = (profile && profile.employee_number) || "";
  const email = ((me && me.email) || "").toLowerCase();
  return (number && tsPeople.find(r => r.employee_number === number))
    || (email && tsPeople.find(r => (r.email || "").toLowerCase() === email)) || null;
}

// ---------------------------------------------------------------- course report
//
// One class, and who has and hasn't taken it: Training Status's Classes tab,
// as in the app (CourseReportTab.swift), for location admins and owners. It
// was its own Course Report page. It reads the same uploads as the rest of
// Training Status, so it needs no data of its own and has the same reach: an admin sees their own location, an owner everyone. That's the
// database's answer, not this page's, which is why the report says whose list
// it is.
//
// "Hasn't taken it" means everyone visible with no completion of that class,
// which is only as good as the last upload. The foot of the page says when
// that was.

// jobs: the kinds of job ticked (jobPicksHtml); none is everyone.
let crState = { course: null, search: "", filter: "notTaken", jobs: [] };

const CR_FILTERS = [["notTaken", "Not taken"], ["taken", "Taken"], ["all", "Everyone"]];

// The newest completion of a class, or null.
function crCompletion(person, course) {
  return person.classes.filter(c => c.course === course)
    .reduce((best, c) => !best || c.completed > best.completed ? c : best, null);
}

// "Twin Falls · Technician Master", from "4070 - Technician Master".
const crShopJob = (p) => [p.store, (p.job || "").replace(/^\d+\s*-\s*/, "")].filter(Boolean).join(" · ");

// Every class anyone visible has completed, with how many people took it.
function crCourses(model) {
  const counts = new Map();
  model.people.forEach(p => new Set(p.classes.map(c => c.course)).forEach(name =>
    counts.set(name, (counts.get(name) || 0) + 1)));
  return [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
}

// Who's on the list, by location then surname, and how many have taken it.
function crList(model) {
  const pool = model.people.filter(p => jobPicked(p, crState.jobs));
  const course = crState.course;
  const taken = pool.filter(p => crCompletion(p, course));
  const shown = crState.filter === "notTaken" ? pool.filter(p => !crCompletion(p, course))
    : crState.filter === "taken" ? taken : pool;
  const byShop = (a, b) => a.store.localeCompare(b.store) || a.last.localeCompare(b.last)
    || a.first.localeCompare(b.first);
  return { pool, taken: taken.length, shown: [...shown].sort(byShop) };
}

HOW_IT_WORKS.trainingsettings = () => [
  ["What the two numbers are", [
    "AGCO asks its dealers for a share of their technicians to have a number of AGCO training hours each year. Those are the two numbers here, and AGCO decides both.",
    "<b>The hours</b> decide who has met the requirement. <b>The percent</b> decides whether the company has."]],
  ["Where they show", [
    `Training Status, the Training dashboard's ${cabGoto("trainingoverview", "Overview")}, the ${cabGoto("rpagco", "AGCO Training Hours")} and ${cabGoto("rpout", "Year-End Outlook")} reports, and each Location Dashboard, in the app and on this page.`,
    "They change everywhere as soon as you save. Nothing has to be uploaded again."]],
  ["Before it saves", [
    "Changing the hours moves people in and out of having met it, so it asks first, and says how many have met it now and how many would.",
    "It works on the hours already on everyone's records. Nobody's hours change."]],
  ["What counts toward the hours", [
    `Only courses marked as AGCO credit, on ${cabGoto("coursecredits", "Course Credits")}.`,
    `Only technicians are counted, and ${cabGoto("jobs", "Jobs")} says which job titles are one.`,
    `The ${cabGoto("mock", "Mock Schedule")} keeps a goal of its own for each year, so you can plan for numbers AGCO hasn't announced yet.`]]
];
