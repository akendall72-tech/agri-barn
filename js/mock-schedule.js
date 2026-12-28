// The Mock Schedule
//
// Planning next year's classes against the 24-hour metric (owners).

// ---- admin: the Mock Schedule (owners, migration 0078) ----------------------------
//
// A year's training planned on a calendar, to see how near it gets the company
// to AGCO's dealer metric: the share of technicians with 24 or more hours. Each
// class is a course from the catalog, which gives its name, level, hours, days
// and whether it's AGCO credit; only AGCO credit counts toward the metric. Who's
// in it is planned here too. The technicians are Training Status's, and hours
// they've already earned that year count too.
//
// Each class also carries what the Class Schedule needs (times, where, seats,
// who can register...), so Publish puts the ready ones on the schedule, the
// company calendar and the Open Seat Report, and registers the people planned
// in them (the Training Manager only, as the schedule's rules say). Until then
// nothing here reaches the app or anyone's record. Once published, a class's
// day, times and place are changed on the Class Schedule; people added here
// afterwards are registered when Publish is pressed again.
//
// A year's plan is one document, saved whole a moment after each change. A class
// runs on weekdays: a three-day class dropped on a Thursday runs Thu, Fri, Mon.
// Its hours count for the year it finishes in.

let mockRows = [], mockError = null;
let mockYear = new Date().getFullYear() + 1;
let mockMonth = 0;
let mockOpenId = null, mockFocus = null;
let mockUndo = [], mockRedo = [], mockLastGroup = null, mockLastGroupAt = 0;
let mockVersion = 0, mockSavedVersion = 0, mockSaving = false, mockSaveTimer = null;
let mockSavedAt = null, mockSaveError = null, mockConflict = false;
let mockTechView = { filter: "all", shop: "", search: "" };
// Who the class's add list shows: technicians short of the hours, every technician, or everyone.
let mockAddView = { search: "", shop: "", who: "short" };
// Everyone the add list matches, not only the 80 it draws, for Add all.
let mockCandKeys = [];
let mockDrag = null, mockMarked = "";

// The level colours, as the development map and Skills use them.
const MOCK_COLOR = { 0: "#6B5B95", 1: "#6E6763", 2: "#6E6763", 3: "#2F5D7C", 4: "#CC0033", 5: "#B8760D", 6: "#137026" };
const mockLevelName = (n) => Number(n) ? `Level ${n}` : "No level";
const mockColor = (c) => MOCK_COLOR[Number(c.level) || 0] || MOCK_COLOR[0];
// The same, lit for the page's dark; the PDF, on paper, keeps the plain ones.
const MOCK_LIT = { 0: "var(--lit-violet)", 1: "var(--lit-steel)", 2: "var(--lit-steel)", 3: "var(--lit-slate)", 4: "var(--lit-red)", 5: "var(--lit-amber)", 6: "var(--lit-green)" };
const mockLit = (c) => MOCK_LIT[Number(c.level) || 0] || MOCK_LIT[0];

async function loadMockSchedules() {
  const { data, error } = await db.from("mock_schedules").select("*");
  mockError = error ? error.message : null;
  mockRows = data || [];
}

// The year's plan, or a fresh one that isn't saved until something changes.
function mockRow() {
  let row = mockRows.find(r => Number(r.year) === mockYear);
  if (!row) {
    row = { year: mockYear, goal_percent: 65, required_hours: 24, plan: { courses: [] }, updated_at: null };
    mockRows.push(row);
  }
  if (!row.plan || !Array.isArray(row.plan.courses)) row.plan = { courses: [] };
  return row;
}
const mockCourses = () => mockRow().plan.courses;
const mockCourse = (id) => mockCourses().find(c => c.id === id);

// ---- days -------------------------------------------------------------------------

const msDate = (ymd) => new Date(ymd + "T12:00:00Z");
const msYmd = (d) => d.toISOString().slice(0, 10);
const msAdd = (ymd, n) => { const d = msDate(ymd); d.setUTCDate(d.getUTCDate() + n); return msYmd(d); };
const msDow = (ymd) => (msDate(ymd).getUTCDay() + 6) % 7;          // Monday 0 … Sunday 6
const msWeekday = (ymd) => msDow(ymd) < 5;
const msNextWeekday = (ymd) => { while (!msWeekday(ymd)) ymd = msAdd(ymd, 1); return ymd; };
const msBackWeekdays = (ymd, n) => { while (n > 0) { ymd = msAdd(ymd, -1); if (msWeekday(ymd)) n--; } return ymd; };
const msFmt = (ymd, opts) => msDate(ymd).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
const msNum = (n) => String(Math.round((Number(n) || 0) * 10) / 10);
const msMonthEnd = (m) => msAdd(m === 11 ? `${mockYear + 1}-01-01` : `${mockYear}-${pad2(m + 2)}-01`, -1);

// The weekdays a class runs, from its first.
function mockDays(c) {
  if (!c.start) return [];
  const n = Math.max(1, Math.min(20, Math.round(Number(c.days) || 1)));
  const out = [];
  for (let d = msNextWeekday(c.start); out.length < n; d = msAdd(d, 1)) if (msWeekday(d)) out.push(d);
  return out;
}
const mockLast = (c) => { const d = mockDays(c); return d[d.length - 1] || null; };
const mockInYear = (c) => !!c.start && (mockLast(c) || "").startsWith(String(mockYear));
function mockWhen(c) {
  const days = mockDays(c);
  if (!days.length) return "Not on the calendar";
  const f = (d) => msFmt(d, { weekday: "short", month: "short", day: "numeric" });
  return days.length === 1 ? f(days[0]) : `${f(days[0])} – ${f(days[days.length - 1])} · ${days.length} days`;
}

// ---- technicians and the metric ---------------------------------------------------

// Anyone on Training Status can go in a class, for planning; only technicians
// count toward the dealer metric.
const mockByPlace = (a, b) => (a.store || "").localeCompare(b.store || "") || (a.last_name || "").localeCompare(b.last_name || "")
  || (a.first_name || "").localeCompare(b.first_name || "");
const mockEveryone = () => tsPeople.slice().sort(mockByPlace);
const mockTechs = () => tsPeople.filter(p => p.is_technician).sort(mockByPlace);
const mockName = (p) => `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.email || "Someone";

// Hours already on their record for the plan's year, from Training Status, where
// each block carries the day it was earned. Up to a day, for the month strip.
const mockEarned = (p, upTo) => (p.agco_entries || [])
  .filter(e => String(e.earned || "").startsWith(String(mockYear)) && (!upTo || String(e.earned) <= upTo))
  .reduce((t, e) => t + (Number(e.hours) || 0), 0);

// Only AGCO credit counts toward the dealer metric. A class typed in before the
// catalog (no course) counts, as it always did.
const mockCounts = (c) => c.agco !== false;

function mockStats(upTo) {
  const row = mockRow(), techs = mockTechs();
  const need = Number(row.required_hours) || 24, goal = (Number(row.goal_percent) || 65) / 100;
  const planned = new Map();
  mockCourses().forEach(c => {
    if (!mockCounts(c) || !mockInYear(c) || (upTo && mockLast(c) > upTo)) return;
    (c.people || []).forEach(k => planned.set(k, (planned.get(k) || 0) + (Number(c.hours) || 0)));
  });
  const people = techs.map(p => {
    const earned = mockEarned(p, upTo), plan = planned.get(p.person_key) || 0;
    return { p, earned, plan, total: earned + plan, met: earned + plan >= need - 1e-9 };
  });
  const met = people.filter(x => x.met).length;
  const goalCount = Math.ceil(techs.length * goal - 1e-9);
  return { people, met, total: techs.length, pct: techs.length ? met / techs.length : 0, goal, goalCount,
    short: Math.max(0, goalCount - met), need, earned: people.reduce((t, x) => t + x.earned, 0), ...mockAverage(people) };
}

// Hours per technician, on average: earned, planned and the two together.
function mockAverage(people) {
  const n = people.length || 1, sum = (f) => people.reduce((t, x) => t + x[f], 0) / n;
  return { avg: sum("total"), avgEarned: sum("earned"), avgPlan: sum("plan") };
}

// What's worth knowing about one person in one class.
function mockWarnings(c, key) {
  const out = [], days = new Set(mockDays(c));
  const clash = mockCourses().filter(o => o.id !== c.id && (o.people || []).includes(key)
    && mockDays(o).some(d => days.has(d)));
  if (clash.length) out.push(`Also in ${clash.map(o => o.title || "another class").join(", ")} those days`);
  // Since 2026, a Level 5 course comes before any Level 6 (the requirements article).
  if (Number(c.level) === 6) {
    const map = (agcoPeople || []).find(r => r.person_key === key);
    const l5 = map && (map.levels || []).find(l => l.level === 5);
    const first = mockDays(c)[0];
    const planned = mockCourses().some(o => Number(o.level) === 5 && (o.people || []).includes(key)
      && o.start && first && mockLast(o) < first);
    if (map && !(l5 && l5.state === "done") && !planned) out.push("Needs Level 5 before Level 6");
  }
  return out;
}

// ---- the catalog, and what the Class Schedule needs ---------------------------------

const mockCatalog = (c) => c.course_id ? allCourses.find(k => k.id === c.course_id) || null : null;
// "Level 4" in the catalog is 4 here, for the colours; "3 Days" is three days.
const mockCatalogLevel = (k) => Number((String(k.level || "").match(/\d/) || [0])[0]) || 0;
const mockCatalogDays = (k) => { const m = String(k.duration || "").match(/(\d+)\s*day/i); return m ? Math.max(1, Math.min(20, Number(m[1]))) : 1; };

// The course picked: its name, level, hours, days and AGCO credit, from the catalog.
function mockApplyCourse(c, k) {
  Object.assign(c, { course_id: k.id, title: k.title, level: mockCatalogLevel(k), days: mockCatalogDays(k),
    hours: k.training_hours == null ? null : Number(k.training_hours), agco: !!k.counts_for_agco });
}

// Where it's held, in words.
function mockWhere(c) {
  if (c.where === "online") return "Online";
  if (c.where === "venue") return c.venue || "";
  if (c.where === "location") return [locations[c.location_id], c.venue].filter(Boolean).join(" · ");
  return c.place || "";
}

const mockHhmm = (t) => String(t || "").slice(0, 5);
const mockAnd = (list) => list.length <= 1 ? (list[0] || "") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
const mockClock = (t) => { const [h, m] = mockHhmm(t).split(":").map(Number); return isNaN(h) ? "" : `${(h % 12) || 12}:${pad2(m || 0)} ${h < 12 ? "AM" : "PM"}`; };

// What's been published: the plan keeps each class's scheduled class id.
const mockPub = (c) => ((mockRow().plan.published || {})[c.id]) || null;
// Its class on the Class Schedule, while the page has it.
const mockOnSchedule = (c) => { const p = mockPub(c); return p ? scClasses.find(x => x.id === p.id) || null : null; };
// "on" (scheduled), "cancelled", "draft", "gone" (deleted from the Class Schedule,
// so it can be published again), "done" (published, and long over), or "" (not yet).
function mockPubState(c) {
  const p = mockPub(c);
  if (!p) return "";
  const on = mockOnSchedule(c);
  if (on) return on.status === "scheduled" ? "on" : on.status;
  if (scError) return "on";
  return (mockLast(c) || "") < sinceDay(SC_DAYS) ? "done" : "gone";
}
// On the schedule: its day, times and place are the Class Schedule's to change now.
const mockLocked = (c) => ["on", "cancelled", "draft", "done"].includes(mockPubState(c));

// What a class still needs before it can go on the schedule.
function mockMissing(c) {
  const seats = Number(c.seats), start = mockHhmm(c.start_time), end = mockHhmm(c.end_time);
  return [
    !mockCatalog(c) && "a course from the catalog",
    takenOnline(mockCatalog(c)) && "a course taught in person (this one is Online in the catalog)",
    !c.start && "a day on the calendar",
    c.start && mockDays(c)[0] < todayISO() && "a first day that hasn't passed",
    (!start || !end) && "the times it starts and ends",
    start && end && end <= start && "an end time after the start",
    (c.where || "location") === "location" && !c.location_id && "a location",
    c.where === "venue" && !String(c.venue || "").trim() && "where it's held",
    c.where === "online" && c.meeting_url && !/^https?:\/\/.+/i.test(c.meeting_url) && "a meeting link starting https://",
    !(Number.isInteger(seats) && seats >= 1 && seats <= 500) && "seats",
    c.register_by && c.start && c.register_by > mockDays(c)[0] && "a register-by date before it starts"
  ].filter(Boolean);
}

// The class as the Class Schedule keeps it (scheduled_classes, 0122).
function mockScheduledRow(c) {
  const days = mockDays(c), where = c.where || "location", k = mockCatalog(c);
  return {
    course_id: k.id, title: k.title, starts_on: days[0], ends_on: days[days.length - 1],
    start_time: mockHhmm(c.start_time), end_time: mockHhmm(c.end_time),
    timezone: where === "location" ? scLocationZone(c.location_id) : c.timezone || "America/Boise",
    location_id: where === "location" ? c.location_id : null,
    venue: where === "online" ? "" : String(c.venue || "").trim(),
    address: where === "venue" ? String(c.address || "").trim() : "",
    is_online: where === "online", meeting_url: where === "online" && c.meeting_url ? c.meeting_url.trim() : null,
    instructor: String(c.instructor || "").trim(), seats: Number(c.seats), register_by: c.register_by || null,
    registration: c.registration || "everyone",
    training_hours: c.hours == null || c.hours === "" ? null : Number(c.hours), counts_for_agco: !!c.agco,
    details: String(c.details || "").trim(), status: "scheduled"
  };
}

// ---- changing the plan: every change can be undone, and saves itself ----------------

function mockSnapshot() {
  const r = mockRow();
  return JSON.stringify({ goal_percent: r.goal_percent, required_hours: r.required_hours, plan: r.plan });
}

// Typing in one box is one change, not a change per letter.
function mockChange(fn, { group = null, keepEditor = false } = {}) {
  const now = Date.now();
  if (!group || group !== mockLastGroup || now - mockLastGroupAt > 4000) {
    mockUndo.push(mockSnapshot());
    if (mockUndo.length > 100) mockUndo.shift();
  }
  mockLastGroup = group; mockLastGroupAt = now;
  mockRedo = [];
  fn(mockRow());
  mockVersion++;
  mockQueueSave();
  renderMockSchedule({ keepEditor });
}

function mockUndoStep(back) {
  const from = back ? mockUndo : mockRedo, to = back ? mockRedo : mockUndo;
  if (!from.length) return;
  to.push(mockSnapshot());
  // What's been published stays published: undo never forgets it, or a class
  // could go on the schedule twice.
  const published = mockRow().plan.published;
  Object.assign(mockRow(), JSON.parse(from.pop()));
  mockRow().plan.published = published || {};
  mockLastGroup = null;
  mockVersion++;
  mockQueueSave();
  if (mockOpenId && !mockCourse(mockOpenId)) mockOpenId = null;
  renderMockSchedule();
}

function mockQueueSave() {
  clearTimeout(mockSaveTimer);
  mockSaveTimer = setTimeout(mockSave, 700);
  renderMockStatus();
}

// The whole year, in one write. Saved over only the copy this page loaded:
// if another owner saved in between, the page says so rather than losing it.
async function mockSave(overwrite = false) {
  clearTimeout(mockSaveTimer);
  if (mockSaving) { mockSaveTimer = setTimeout(mockSave, 400); return; }
  if (mockVersion === mockSavedVersion && !overwrite) return;
  const row = mockRow(), version = mockVersion;
  const body = { year: row.year, goal_percent: Number(row.goal_percent) || 65,
    required_hours: Number(row.required_hours) || 24, plan: row.plan };
  mockSaving = true; mockSaveError = null;
  renderMockStatus();
  const table = db.from("mock_schedules");
  const { data, error } = overwrite ? await table.upsert(body, { onConflict: "company_id,year" }).select("updated_at")
    : row.updated_at ? await table.update(body).eq("year", row.year).eq("updated_at", row.updated_at).select("updated_at")
    : await table.insert(body).select("updated_at");
  mockSaving = false;
  if (error && error.code !== "23505") {
    mockSaveError = /row-level/i.test(error.message) ? "Only owners can change the mock schedule." : error.message;
  } else if (error || !(data || []).length) {
    mockConflict = true;
  } else {
    row.updated_at = data[0].updated_at;
    mockSavedVersion = version; mockSavedAt = new Date(); mockConflict = false;
    if (mockVersion !== version) mockQueueSave();
  }
  renderMockStatus();
}

const mockUnsaved = () => mockVersion !== mockSavedVersion;

window.addEventListener("beforeunload", (event) => {
  if (mockUnsaved()) { event.preventDefault(); event.returnValue = ""; }
});

function mockNewId() { return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

let mockFlashTimer = null;
function mockFlash(text) {
  const el = $("msFlash");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("hidden", !text);
  clearTimeout(mockFlashTimer);
  mockFlashTimer = setTimeout(() => el.classList.add("hidden"), 4000);
}

// ---- drawing it ---------------------------------------------------------------------

function renderMockSchedule({ keepEditor = false } = {}) {
  const host = $("mockSchedule");
  if (!host) return;
  if (!isOwner()) { host.innerHTML = `<div class="sx cab-admin"><section class="sx-panel"><p class="note">Owners only.</p></section></div>`; return; }
  if (mockError) {
    host.innerHTML = `<div class="sx cab-admin"><section class="sx-panel"><p class="error">The mock schedule couldn't be loaded (${esc(mockError)}).
      If that says the table doesn't exist, run migration 0078_mock_schedule.sql in the SQL editor, then reload this
      page.</p></section></div>`;
    return;
  }
  if (!host.querySelector(".ms-shell")) {
    host.innerHTML = `<div class="sx cab-admin ms-shell" style="${lit("teal")}">
      <section class="sx-hero">
        <div class="sx-hero-text">
          <span class="sx-kicker">Planning · Mock Schedule</span>
          <h2>A year of classes, worked out first</h2>
          <p>Put a year's classes on a calendar, add people, and see how close it gets you to AGCO's dealer metric. Nobody but owners
            sees it until it's published.</p>
        </div>
        <button type="button" class="pg-new" data-ms-act="new">${icon("plus", 17)}New class</button>
      </section>
      <section class="sx-panel ms-head" id="msHead" style="${lit("teal")}"></section>
      <div class="ms-board">
        <section class="sx-panel ms-cal" id="msCal" style="${lit("slate")}"></section>
        <section class="sx-panel ms-tray" id="msTray" data-ms-drop="tray" style="${lit("amber")}"></section>
      </div>
      <div id="msEditor"></div>
      <section class="sx-panel" id="msTechs" style="${lit("green")}"></section>
      <section class="sx-panel" id="msOthers" style="${lit("steel")}" hidden></section>
    </div>`;
  }
  renderMockHead();
  renderMockCalendar();
  renderMockTray();
  if (keepEditor) mockEditorRefresh(); else renderMockEditor();
  renderMockTechs();
  renderMockOthers();
}

function renderMockHead() {
  const row = mockRow(), s = mockStats();
  const now = new Date().getFullYear();
  const years = [...new Set([now, now + 1, now + 2, now + 3, mockYear, ...mockRows.map(r => Number(r.year))])].sort();
  const focus = mockFocus && tsPeople.find(p => p.person_key === mockFocus);
  const shops = [...new Set(s.people.map(x => x.p.store || "No store"))];
  $("msHead").innerHTML = `
    <div class="ms-top">
      <select id="msYear" aria-label="Year">${years.map(y =>
        `<option value="${y}"${y === mockYear ? " selected" : ""}>${y}</option>`).join("")}</select>
      <span class="ms-status" id="msStatus"></span>
      <span class="ms-tools">
        <button type="button" class="ghost" data-ms-act="undo" ${mockUndo.length ? "" : "disabled"} title="Undo (Ctrl+Z)">&#8630; Undo</button>
        <button type="button" class="ghost" data-ms-act="redo" ${mockRedo.length ? "" : "disabled"} title="Redo (Ctrl+Shift+Z)">Redo &#8631;</button>
        <button type="button" class="ghost" data-ms-act="startover" ${mockCourses().length ? "" : "disabled"}>Start over</button>
        <button type="button" class="ghost" data-ms-act="pdf" ${s.total ? "" : "disabled"} title="Every technician and class, as a PDF">${icon("doc", 15)}PDF</button>
        <button type="button" data-ms-act="publish" ${isTrainingManager() ? "" : "disabled"} title="${isTrainingManager()
          ? "Put the ready classes on the Class Schedule and the Open Seat Report, and register who's in them"
          : "Only the Training Manager puts classes on the schedule"}">${icon("calendarCheck", 15)}Publish to the Open Seat Report</button>
      </span>
    </div>
    <div class="ms-score">
      <div class="ms-pct ${s.pct >= s.goal ? "ok" : "short"}">${Math.round(s.pct * 100)}%</div>
      <div class="ms-score-text">
        <b>${s.met} of ${s.total} technicians</b> reach ${msNum(s.need)} hours in ${mockYear} with this plan.
        ${!s.total ? "" : s.short
          ? `<span class="short">${s.short} more needed for ${msNum(s.goal * 100)}% (${s.goalCount} technicians).</span>`
          : `<span class="ok">That meets the ${msNum(s.goal * 100)}% goal.</span>`}
        <div class="ms-meter" role="img" aria-label="${Math.round(s.pct * 100)}% of technicians, goal ${msNum(s.goal * 100)}%">
          <i class="${s.pct >= s.goal ? "ok" : ""}" style="width:${Math.min(100, s.pct * 100)}%"></i>
          <b style="left:${Math.min(100, s.goal * 100)}%"></b></div>
      </div>
      <div class="ms-avg" title="Every technician's earned and planned hours for ${mockYear}, added up and divided by ${s.total}">
        <b>${msNum(s.avg)}<small>hrs</small></b>
        <span>average per technician</span>
        <em>${msNum(s.avgEarned)} earned + ${msNum(s.avgPlan)} planned</em>
      </div>
      <div class="ms-goal">
        <label for="msGoal">Goal</label>
        <input id="msGoal" type="number" min="1" max="100" step="1" value="${msNum(row.goal_percent)}"> % of technicians with
        <input id="msHours" type="number" min="1" max="200" step="0.5" value="${msNum(row.required_hours)}" aria-label="Hours needed"> hours
      </div>
    </div>
    ${shops.length > 1 ? `<div class="ms-shops">${shops.map(shop => {
      const here = s.people.filter(x => (x.p.store || "No store") === shop);
      const met = here.filter(x => x.met).length;
      return `<span class="ms-shop${met / here.length >= s.goal ? " ok" : ""}"><b>${esc(shop)}</b>
        ${met}/${here.length} · ${Math.round(met / here.length * 100)}% · <span class="ms-shop-avg">${msNum(mockAverage(here).avg)} hrs avg</span></span>`;
    }).join("")}</div>` : ""}
    ${focus ? `<p class="ms-focusing">Showing ${esc(mockName(focus))}'s classes on the calendar.
      <button type="button" class="linkish" data-ms-act="clear-focus">Show everyone's</button></p>` : ""}
    ${mockPubSummary()}
    <p class="ms-flash hidden" id="msFlash" role="status"></p>`;
  renderMockStatus();
}

// ---- publishing to the Open Seat Report ---------------------------------------------

// What Publish would do: classes ready to go on, those not ready and why, and
// those already on whose plan has people not registered yet (the database
// skips anyone already on, so asking again is safe).
function mockPublishPlan() {
  const fresh = [], notReady = [], again = [];
  mockCourses().filter(c => c.start).forEach(c => {
    const state = mockPubState(c);
    if (state === "on") { if ((c.people || []).length) again.push(c); return; }
    if (state && state !== "gone") return;
    const missing = mockMissing(c);
    if (missing.length) notReady.push({ c, missing }); else fresh.push(c);
  });
  return { fresh, notReady, again };
}

function mockPubSummary() {
  const on = mockCourses().filter(c => mockLocked(c)).length, plan = mockPublishPlan();
  const parts = [plan.fresh.length && `${plan.fresh.length} ready to publish`, on && `${on} on the Class Schedule`,
    plan.notReady.length && `${plan.notReady.length} ${plan.notReady.length === 1 ? "needs" : "need"} something before ${
      plan.notReady.length === 1 ? "it" : "they"} can go on`].filter(Boolean);
  return parts.length ? `<p class="ms-pubsum">${icon("calendarCheck", 15)}${esc(parts.join(" · "))}.${
    isTrainingManager() ? "" : " Only the Training Manager publishes."}</p>` : "";
}

async function mockPublish(button) {
  const { fresh, notReady, again } = mockPublishPlan();
  const title = (c) => c.title || "A class";
  const waiting = notReady.length ? `\n\nNot ready, so staying here: ${notReady.map(x => `${title(x.c)} (needs ${mockAnd(x.missing)})`).join("; ")}.` : "";
  if (!fresh.length && !again.length) return alert(`Nothing to publish.${waiting || " Every class on the calendar is on the Class Schedule already."}`);
  const people = fresh.reduce((t, c) => t + (c.people || []).length, 0);
  if (!confirm(`${fresh.length ? `Put ${fresh.length} ${fresh.length === 1 ? "class" : "classes"} on the Class Schedule, the company calendar and the Open Seat Report${
      people ? `, and register the ${people} ${people === 1 ? "technician" : "technicians"} planned in them` : ""}?` : ""}${
      again.length ? `${fresh.length ? " " : ""}Anyone added to the ${again.length} ${again.length === 1 ? "class" : "classes"} already published is registered too.` : ""}
Everyone registered is told on the app. A class that's full puts the rest on its waitlist.${waiting}`)) return;

  button.disabled = true;
  mockFlash("Publishing…");
  const done = { classes: 0, registered: 0, waitlisted: 0 }, failed = [];
  const register = async (c, classId) => {
    if (!(c.people || []).length) return;
    const { data, error } = await db.rpc("register_for_class", { target_class: classId, people: c.people });
    if (error) return failed.push(`${title(c)}: registering, ${error.message}`);
    done.registered += data.registered || 0; done.waitlisted += data.waitlisted || 0;
    if (data.registered || data.waitlisted) notify("class_notices", classId);
  };
  for (const c of fresh) {
    const { data, error } = await db.from("scheduled_classes").insert(mockScheduledRow(c)).select("id").single();
    if (error) { failed.push(`${title(c)}: ${/row-level/i.test(error.message) ? "only the Training Manager schedules classes" : error.message}`); continue; }
    // Kept with the plan at once, so it's never published twice.
    const row = mockRow();
    row.plan.published = { ...(row.plan.published || {}), [c.id]: { id: data.id, at: new Date().toISOString() } };
    mockVersion++;
    done.classes++;
    await register(c, data.id);
  }
  for (const c of again) await register(c, mockPub(c).id);
  await mockSave();
  await scReload();
  button.disabled = false;
  renderMockSchedule();
  mockFlash([done.classes && `Published ${done.classes} ${done.classes === 1 ? "class" : "classes"}`,
    done.registered && `${done.registered} registered`, done.waitlisted && `${done.waitlisted} on a waitlist`].filter(Boolean).join(", ")
    + (done.classes || done.registered || done.waitlisted ? "." : "Nobody new to register.")
    + (failed.length ? ` Not done: ${failed.join("; ")}.` : ""));
}

function renderMockStatus() {
  const el = $("msStatus");
  if (!el) return;
  const row = mockRow();
  if (mockConflict) {
    el.innerHTML = `<span class="error">Another owner saved the ${mockYear} plan since this page loaded it.</span>
      <button type="button" class="pdf" data-ms-act="load-theirs">Load theirs</button>
      <button type="button" class="pdf" data-ms-act="keep-mine">Keep mine</button>`;
  } else if (mockSaveError) {
    el.innerHTML = `<span class="error">Not saved: ${esc(mockSaveError)}</span>
      <button type="button" class="pdf" data-ms-act="retry">Try again</button>`;
  } else if (mockSaving || mockUnsaved()) {
    el.textContent = "Saving…";
  } else {
    el.textContent = mockSavedAt ? `Saved ${mockSavedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
      : row.updated_at ? `Saved ${new Date(row.updated_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
      : "Nothing planned yet";
  }
  const undo = document.querySelector('[data-ms-act="undo"]'), redo = document.querySelector('[data-ms-act="redo"]');
  if (undo) undo.disabled = !mockUndo.length;
  if (redo) redo.disabled = !mockRedo.length;
}

function renderMockCalendar() {
  const box = $("msCal");
  const courses = mockCourses().filter(c => c.start);
  const today = msYmd(new Date());

  const months = Array.from({ length: 12 }, (_, m) => {
    const key = `${mockYear}-${pad2(m + 1)}`;
    const n = courses.filter(c => mockDays(c)[0].startsWith(key)).length;
    const pct = mockStats(msMonthEnd(m)).pct;
    return `<button type="button" class="ms-month${m === mockMonth ? " on" : ""}" data-ms-month="${m}"
        title="By the end of ${msFmt(`${key}-01`, { month: "long" })}: ${Math.round(pct * 100)}% of technicians">
      <b>${msFmt(`${key}-01`, { month: "short" })}</b><span>${n ? `${n} ${n === 1 ? "class" : "classes"}` : "–"}</span>
      <i style="--p:${Math.min(100, pct * 100)}%"></i><small>${Math.round(pct * 100)}%</small></button>`;
  }).join("");

  const first = `${mockYear}-${pad2(mockMonth + 1)}-01`, last = msMonthEnd(mockMonth);
  const weeks = [];
  for (let wk = msAdd(first, -msDow(first)); wk <= last; wk = msAdd(wk, 7)) weeks.push(wk);

  const weekHtml = (wk) => {
    const days = Array.from({ length: 7 }, (_, i) => msAdd(wk, i));
    const segs = [];
    courses.forEach(c => {
      const cols = mockDays(c).map(d => days.indexOf(d)).filter(i => i >= 0);
      if (cols.length) segs.push({ c, c0: Math.min(...cols), c1: Math.max(...cols), first: mockDays(c)[0] === days[Math.min(...cols)] });
    });
    segs.sort((a, b) => a.c0 - b.c0 || (b.c1 - b.c0) - (a.c1 - a.c0));
    const lanes = [];
    segs.forEach(s => {
      let lane = lanes.findIndex(end => end < s.c0);
      if (lane < 0) { lane = lanes.length; lanes.push(-1); }
      lanes[lane] = s.c1; s.lane = lane;
    });
    return `<div class="ms-week" style="--lanes:${Math.max(1, lanes.length)}">
      <div class="ms-days">${days.map(d => `<div class="ms-day${d.slice(0, 7) !== first.slice(0, 7) ? " out" : ""}${
        msWeekday(d) ? "" : " wkend"}${d === today ? " today" : ""}" data-day="${d}"><span>${Number(d.slice(8))}</span></div>`).join("")}</div>
      <div class="ms-bars">${segs.map(s => {
        const people = (s.c.people || []).length, dim = mockFocus && !(s.c.people || []).includes(mockFocus);
        const locked = mockLocked(s.c), counts = mockCounts(s.c);
        return `<button type="button" class="ms-bar${s.c.id === mockOpenId ? " open" : ""}${dim ? " dim" : ""}${s.first ? "" : " cont"}${
            locked ? " pub" : ""}${counts ? "" : " noagco"}"
            draggable="${locked ? "false" : "true"}" data-ms-course="${esc(s.c.id)}"
            style="grid-column:${s.c0 + 1}/${s.c1 + 2};grid-row:${s.lane + 1};--c:${mockLit(s.c)}"
            title="${esc(`${s.c.title || "Untitled class"} · ${mockLevelName(s.c.level)} · ${msNum(s.c.hours)} hours${counts ? "" : ", not AGCO credit"} · ${people} ${people === 1 ? "person" : "people"} · ${mockWhen(s.c)}${locked ? " · on the Class Schedule" : ""}`)}">
          <b>${locked ? "✓ " : ""}${esc(s.c.title || "Untitled class")}</b><span>${counts ? `${msNum(s.c.hours)}h` : "no credit"} · ${people}</span></button>`;
      }).join("")}</div>
    </div>`;
  };

  box.innerHTML = `
    <div class="ms-months" aria-label="Months">${months}</div>
    <div class="ms-cal-head">
      <button type="button" class="ghost" data-ms-step="-1" ${mockMonth ? "" : "disabled"} aria-label="Previous month">&lsaquo;</button>
      <h3>${msFmt(first, { month: "long", year: "numeric" })}</h3>
      <button type="button" class="ghost" data-ms-step="1" ${mockMonth < 11 ? "" : "disabled"} aria-label="Next month">&rsaquo;</button>
      <span class="note">Drag a class to move it, or onto a month above. Double-click a day to add a class there.</span>
    </div>
    <div class="ms-dow">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => `<span>${d}</span>`).join("")}</div>
    <div class="ms-grid">${weeks.map(weekHtml).join("")}</div>`;
}

function renderMockTray() {
  const box = $("msTray");
  const waiting = mockCourses().filter(c => !c.start);
  const placed = mockCourses().filter(c => c.start).sort((a, b) => a.start.localeCompare(b.start));
  const chip = (c) => `<button type="button" class="ms-chip${c.id === mockOpenId ? " open" : ""}" draggable="true"
      data-ms-course="${esc(c.id)}" style="--c:${mockLit(c)}">
    <b>${esc(c.title || "Pick a course")}</b><span>${esc(mockLevelName(c.level))} · ${Number(c.days) || 1}d · ${msNum(c.hours)}h${
      mockCounts(c) ? "" : ", not AGCO credit"} · ${(c.people || []).length} people</span></button>`;
  box.innerHTML = `
    <header><h3>Not on the calendar</h3><span>${waiting.length || "None"}</span></header>
    ${waiting.length ? `<div class="ms-chips">${waiting.map(chip).join("")}</div>`
      : `<p class="note">New classes wait here until they're dragged onto a day.</p>`}
    <p class="note ms-drop-hint">Drag a class here to take it off the calendar. It stays in the plan, but its hours
      don't count.</p>
    <h4 class="sub">On the calendar <span class="ms-n">${placed.length}</span></h4>
    ${placed.length ? `<ul class="ms-placed">${placed.map(c => `<li><button type="button" class="linkish" data-ms-open="${esc(c.id)}"
        style="--c:${mockLit(c)}"><i></i><span>${esc(msFmt(mockDays(c)[0], { month: "short", day: "numeric" }))}</span>
        ${esc(c.title || "Pick a course")}${mockLocked(c) ? ` <small class="ms-pubmark" title="On the Class Schedule">✓ published</small>` : ""}</button></li>`).join("")}</ul>`
      : `<p class="note">Nothing yet.</p>`}
    <div class="ms-legend">${[3, 4, 5, 6, 0].map(n => `<span style="--c:${MOCK_LIT[n]}"><i></i>${mockLevelName(n)}</span>`).join("")}</div>`;
}

function renderMockEditor() {
  const box = $("msEditor");
  const c = mockOpenId && mockCourse(mockOpenId);
  if (!c) { box.innerHTML = ""; return; }
  const shops = [...new Set(mockEveryone().map(p => p.store).filter(Boolean))];
  const k = mockCatalog(c), locked = mockLocked(c), where = c.where || "location", need = msNum(mockRow().required_hours);
  const shown = classCourses(c.course_id);
  const val = (v) => esc(v ?? "");
  box.innerHTML = `<section class="sx-panel ms-editor" id="msEditorCard" style="--accent:var(--c);--c:${mockLit(c)}">
    <div class="ms-ed-top">
      <h3><i class="ms-sw"></i><span id="msEdTitle">${esc(c.title || "New class")}</span></h3>
      <div class="row">
        <button type="button" class="ghost" data-ms-act="duplicate" title="Another session of this class, not on the calendar yet">Copy</button>
        <button type="button" class="ghost" data-ms-act="delete">Delete</button>
        <button type="button" data-ms-act="close">Done</button>
      </div>
    </div>
    <p class="ms-ready" id="msReady"></p>
    <div class="ms-ed-grid">
      <div>
        <fieldset class="ms-lock"${locked ? " disabled" : ""}>
          <h4 class="ms-ed-h">The class</h4>
          <div class="fields">
            <div class="wide"><label for="msCourse">Course</label>
              <select id="msCourse" data-ms-field="course"><option value="">Pick a course from the catalog</option>
                ${!k && c.title ? `<option value="" selected>${esc(c.title)} (typed in, not from the catalog)</option>` : ""}
                ${groupCourses(shown).map(([cat, list]) => `<optgroup label="${esc(cat)}">${list.map(x =>
                  `<option value="${esc(x.id)}"${x.id === c.course_id ? " selected" : ""}>${esc(x.title)}</option>`).join("")}</optgroup>`).join("")}
              </select>
              <p class="note" id="msCourseNote"></p></div>
            <div><label for="msStart">First day</label>
              <input id="msStart" data-ms-field="start" type="date" min="${mockYear}-01-01" max="${mockYear}-12-31" value="${val(c.start)}"></div>
            <div><label for="msDaysIn">Days</label>
              <input id="msDaysIn" data-ms-field="days" type="number" min="1" max="20" step="1" value="${Number(c.days) || 1}"></div>
            <div><label for="msHoursIn">Training hours</label>
              <input id="msHoursIn" data-ms-field="hours" type="number" min="0" max="200" step="0.5" value="${val(c.hours)}">
              <p class="note">From the catalog. Change it here for this class only.</p></div>
            <div><span class="cs-label">AGCO</span>
              <label class="tc-check" for="msAgco"><input id="msAgco" type="checkbox" data-ms-field="agco"${c.agco !== false ? " checked" : ""}> Counts as AGCO credit</label>
              <p class="note">Only AGCO credit counts toward the ${need} hours.</p></div>
          </div>
          <h4 class="ms-ed-h">For the Open Seat Report</h4>
          <div class="fields">
            <div><label for="msTimeStart">Starts</label>
              <input id="msTimeStart" data-ms-field="start_time" type="time" step="900" value="${val(mockHhmm(c.start_time))}"></div>
            <div><label for="msTimeEnd">Ends</label>
              <input id="msTimeEnd" data-ms-field="end_time" type="time" step="900" value="${val(mockHhmm(c.end_time))}">
              <p class="note">Each day, on the clock where it's held.</p></div>
            <div class="wide"><span class="cs-label" id="msWhereLabel">Where</span>
              <div class="seg cs-where" role="radiogroup" aria-labelledby="msWhereLabel">
                ${[["location", "At a location"], ["venue", "Somewhere else"], ["online", "Online"]].map(([w, label]) =>
                  `<label><input type="radio" name="msWhere" data-ms-field="where" value="${w}"${w === where ? " checked" : ""}> ${label}</label>`).join("")}
              </div></div>
            ${where === "location" ? `<div><label for="msLocation">Location</label>
                <select id="msLocation" data-ms-field="location_id"><option value="">Pick a location</option>${allLocations
                  .filter(l => l.is_active !== false || l.id === c.location_id).map(l =>
                  `<option value="${esc(l.id)}"${l.id === c.location_id ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select></div>
              <div><label for="msRoom">Room (optional)</label>
                <input id="msRoom" data-ms-field="venue" maxlength="200" placeholder="Training room" value="${val(c.venue)}"></div>` : ""}
            ${where === "venue" ? `<div><label for="msVenue">Venue</label>
                <input id="msVenue" data-ms-field="venue" maxlength="200" placeholder="AGCO facility" value="${val(c.venue)}"></div>
              <div><label for="msAddress">Address (optional)</label>
                <input id="msAddress" data-ms-field="address" maxlength="300" value="${val(c.address)}"></div>` : ""}
            ${where === "online" ? `<div class="wide"><label for="msMeeting">Meeting link (optional)</label>
                <input id="msMeeting" data-ms-field="meeting_url" type="url" maxlength="2000" placeholder="https://teams.microsoft.com/…" value="${val(c.meeting_url)}"></div>` : ""}
            ${where !== "location" ? `<div><label for="msZone">Time zone</label>
                <select id="msZone" data-ms-field="timezone">${EVENT_ZONES.map(([z, label]) =>
                  `<option value="${esc(z)}"${z === (c.timezone || "America/Boise") ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></div>` : ""}
            <div><label for="msInstructor">Instructor (optional)</label>
              <input id="msInstructor" data-ms-field="instructor" maxlength="200" value="${val(c.instructor)}"></div>
            <div><label for="msSeats">Seats</label>
              <input id="msSeats" data-ms-field="seats" type="number" min="1" max="500" step="1" inputmode="numeric" value="${val(c.seats)}"></div>
            <div><label for="msRegisterBy">Register by (optional)</label>
              <input id="msRegisterBy" data-ms-field="register_by" type="date" value="${val(c.register_by)}"></div>
            <div><label for="msWho">Who can register</label>
              <select id="msWho" data-ms-field="registration">${SC_WHO.map(([w, label]) =>
                `<option value="${w}"${w === (c.registration || "everyone") ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></div>
            <div class="wide"><label for="msDetails">Details (optional)</label>
              <textarea id="msDetails" data-ms-field="details" rows="2" maxlength="4000" placeholder="What to bring, where to park">${val(c.details)}</textarea></div>
          </div>
        </fieldset>
        <p class="ms-when" id="msWhen"></p>
      </div>
      <div class="ms-roster">
        <h3>People <span class="ms-n" id="msSeatCount"></span></h3>
        <div id="msRosterNotes"></div>
        <ul class="ms-people" id="msInClass"></ul>
        <div class="ms-add">
          <label for="msAddSearch">Add people</label>
          <div class="ms-add-bar">
            <input id="msAddSearch" type="search" placeholder="Search by name" autocomplete="off" value="${esc(mockAddView.search)}">
            <select id="msAddShop" aria-label="Location"><option value="">Every location</option>${shops.map(s =>
              `<option${s === mockAddView.shop ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>
            <select id="msAddWho" aria-label="Who to show">${[["short", "Technicians short of the hours"], ["techs", "Every technician"],
              ["parts", "Every parts person"], ["sales", "Every salesperson"], ["everyone", "Everyone"]].map(([v, label]) => `<option value="${v}"${mockAddView.who === v ? " selected" : ""}>${label}</option>`).join("")}</select>
          </div>
          <ul class="ms-people ms-cands" id="msCands"></ul>
        </div>
      </div>
    </div>
  </section>`;
  mockEditorRefresh();
}

// The parts of the open class that change as it's edited, without redrawing the
// boxes being typed in.
function mockEditorRefresh() {
  const c = mockOpenId && mockCourse(mockOpenId);
  if (!c || !$("msEditorCard")) return renderMockEditor();
  $("msEditorCard").style.setProperty("--c", mockLit(c));
  $("msEdTitle").textContent = c.title || "New class";
  const days = mockDays(c);
  $("msWhen").textContent = mockWhen(c)
    + (c.start && c.start_time && c.end_time ? ` · ${mockClock(c.start_time)} to ${mockClock(c.end_time)}` : "")
    + (c.start && !mockInYear(c) ? `. It finishes in ${mockLast(c).slice(0, 4)}, so its hours count for that year` : "")
    + (days.length > 1 && msDow(days[days.length - 1]) < msDow(days[0])
      ? `. It runs over a weekend: the Class Schedule shows it from ${msFmt(days[0], { weekday: "short", month: "short", day: "numeric" })} to ${
        msFmt(days[days.length - 1], { weekday: "short", month: "short", day: "numeric" })}.` : "");
  const k = mockCatalog(c);
  $("msCourseNote").textContent = k
    ? [k.category, k.level || "No level", k.duration, k.counts_for_agco ? "AGCO credit" : "Not AGCO credit"].filter(Boolean).join(" · ")
    : c.title ? "Typed in before classes came from the catalog. Pick its course to publish it." : "";
  const state = mockPubState(c), on = mockOnSchedule(c), pub = mockPub(c);
  const ready = $("msReady");
  const missing = mockMissing(c);
  ready.className = `ms-ready ${state === "on" || state === "done" ? "on" : state === "cancelled" || state === "gone" ? "warn" : missing.length ? "" : "go"}`;
  ready.innerHTML = state === "on" || state === "done"
    ? `${icon("checkCircle", 16)}<span><b>On the Class Schedule</b> since ${esc(new Date(pub.at).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}${
      on && (on.starts_on !== days[0] || on.ends_on !== days[days.length - 1]) ? `, now ${esc(msFmt(on.starts_on, { month: "short", day: "numeric" }))}${
        on.ends_on !== on.starts_on ? ` – ${esc(msFmt(on.ends_on, { month: "short", day: "numeric" }))}` : ""}` : ""}.
      Change its day, times or place on the Class Schedule; anyone added here is registered when you publish again.</span>`
    : state === "cancelled" ? `${icon("warning", 16)}<span><b>Cancelled</b> on the Class Schedule.</span>`
    : state === "draft" ? `${icon("warning", 16)}<span><b>A draft</b> on the Class Schedule: put it on the schedule there.</span>`
    : state === "gone" ? `${icon("warning", 16)}<span><b>No longer on the Class Schedule.</b> Publish puts it on again.</span>`
    : missing.length ? `${icon("info", 16)}<span>Before it can be published, it needs ${esc(mockAnd(missing))}.</span>`
    : `${icon("calendarCheck", 16)}<span><b>Ready to publish.</b> Publish, at the top, puts it on the schedule and registers who's in it.</span>`;
  renderMockRoster();
}

function renderMockRoster() {
  const c = mockOpenId && mockCourse(mockOpenId);
  if (!c || !$("msInClass")) return;
  const s = mockStats(), by = new Map(s.people.map(x => [x.p.person_key, x]));
  const all = new Map(mockEveryone().map(p => [p.person_key, p]));
  const nameOf = (k) => all.has(k) ? mockName(all.get(k)) : k;
  const inClass = (c.people || []).slice().sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const seats = Number(c.seats) || 0, hours = Number(c.hours) || 0;
  const others = inClass.filter(k => all.has(k) && !by.has(k)).length;
  $("msSeatCount").textContent = seats ? `${inClass.length} of ${seats} seats` : `${inClass.length}`;
  $("msRosterNotes").innerHTML = (seats && inClass.length > seats
      ? `<p class="ms-warn">${inClass.length - seats} more than the seats.</p>` : "")
    + (!c.start ? `<p class="note">Not on the calendar, so its hours don't count yet.</p>` : "")
    + (!mockCounts(c) ? `<p class="note">Not AGCO credit, so it doesn't move anyone toward ${msNum(s.need)}.</p>`
      : !hours ? `<p class="note">No hours entered, so it doesn't move anyone toward ${msNum(s.need)}.</p>` : "")
    + (others ? `<p class="note">${others} ${others === 1 ? "isn't a technician" : "aren't technicians"}: in the class, and not counted toward the hours.</p>` : "")
    + (mockLocked(c) ? `<p class="note">On the Class Schedule: anyone added here is registered when you publish again. Taking someone
        out here doesn't cancel their registration; do that on the Open Seat Report.</p>` : "");
  $("msInClass").innerHTML = inClass.length ? inClass.map(k => {
    const x = by.get(k), p = x ? x.p : all.get(k), warn = mockWarnings(c, k);
    return `<li><span class="ms-who"><b>${esc(nameOf(k))}</b>
        <small>${p ? esc([p.store, x ? "" : p.job || "Not a technician"].filter(Boolean).join(" · ")) : "No longer on Training Status"}</small>
        ${warn.map(w => `<em class="ms-warn">${esc(w)}</em>`).join("")}</span>
      ${x ? `<span class="ms-hrs ${x.met ? "ok" : "short"}" title="Earned and planned for ${mockYear}">${msNum(x.total)} h</span>` : ""}
      <button type="button" class="pdf" data-ms-remove="${esc(k)}">Remove</button></li>`;
  }).join("") : `<li class="ms-none">Nobody yet. Add people below.</li>`;

  const words = mockAddView.search.toLowerCase().split(/\s+/).filter(Boolean);
  const taken = new Set(c.people || []);
  // Parts and sales people (0180) aren't counted toward the hours, as anyone else who isn't a technician.
  const job = ["parts", "sales"].includes(mockAddView.who) ? mockAddView.who : null;
  const pool = mockAddView.who === "everyone" || job
    ? mockEveryone().filter(p => !job || jobKindOf(p) === job).map(p => by.get(p.person_key) || { p, other: true }) : s.people;
  const cands = pool.filter(x => !taken.has(x.p.person_key)
    && (!mockAddView.shop || x.p.store === mockAddView.shop)
    && (mockAddView.who !== "short" || !x.met)
    && words.every(w => mockName(x.p).toLowerCase().includes(w)));
  mockCandKeys = cands.map(x => x.p.person_key);
  $("msCands").innerHTML = cands.length ? cands.slice(0, 80).map(x => `<li>
      <span class="ms-who"><b>${esc(mockName(x.p))}</b><small>${esc([x.p.store, x.other ? x.p.job : ""].filter(Boolean).join(" · "))}</small></span>
      ${x.other ? `<span class="ms-hrs ms-other" title="Not a technician: not counted toward the hours">—</span>`
        : `<span class="ms-hrs ${x.met ? "ok" : "short"}">${msNum(x.total)}${hours && mockCounts(c) ? ` → ${msNum(x.total + hours)}` : ""} h</span>`}
      <button type="button" data-ms-add="${esc(x.p.person_key)}">Add</button></li>`).join("")
      + (cands.length > 1 ? `<li class="ms-none"><button type="button" class="ghost" data-ms-act="add-all">Add all ${cands.length}</button></li>` : "")
    : `<li class="ms-none">${(mockAddView.who === "everyone" || job ? pool.length : s.total) ? "Nobody else matches."
      : job ? `No ${JOB_PICK_NOUN[job]} on Training Status yet.`
      : mockAddView.who === "everyone" ? "Nobody on Training Status yet." : "No technicians on Training Status yet."}</li>`;
}

function renderMockTechs() {
  const box = $("msTechs");
  const s = mockStats();
  if (!s.total) {
    box.innerHTML = `<header><h3>Technicians</h3></header><p class="sx-empty">No technicians yet. They're the people on the People list whose job
      counts as a technician.</p>`;
    return;
  }
  if (!$("msTechRows")) {
    const shops = [...new Set(s.people.map(x => x.p.store).filter(Boolean))];
    box.innerHTML = `<header><h3>Technicians</h3><span>Hours earned and planned</span>
        <input id="msTechSearch" type="search" class="cab-search" placeholder="Search by name" autocomplete="off" value="${esc(mockTechView.search)}"></header>
      <div class="cab-filters">
        <div class="chips" id="msTechPills"></div>
        <select id="msTechShop" aria-label="Location"><option value="">Every location</option>${shops.map(x =>
          `<option${x === mockTechView.shop ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>
      </div>
      <div class="lc-scroll grows"><table class="lc-table ms-table"><thead><tr><th>Technician</th><th>Location</th>
        <th class="num">Earned</th><th class="num">Planned</th><th class="num">Total</th><th>Classes</th></tr></thead>
        <tbody id="msTechRows"></tbody><tfoot id="msTechAvg"></tfoot></table></div>`;
  }
  const short = s.people.filter(x => !x.met).length;
  $("msTechPills").innerHTML = [["all", "All", s.total], ["short", `Short of ${msNum(s.need)}`, short], ["met", `Reach ${msNum(s.need)}`, s.total - short]]
    .map(([id, label, n]) => `<button type="button" class="chip${mockTechView.filter === id ? " on" : ""}" data-ms-techs="${id}">${label} · ${n}</button>`).join("");
  renderMockTechRows(s);
}

function renderMockTechRows(s = mockStats()) {
  const body = $("msTechRows");
  if (!body) return;
  const words = mockTechView.search.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = s.people.filter(x => (mockTechView.filter === "all" || (mockTechView.filter === "met") === x.met)
    && (!mockTechView.shop || x.p.store === mockTechView.shop)
    && words.every(w => mockName(x.p).toLowerCase().includes(w)));
  const all = mockCourses().slice().sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999"));
  body.innerHTML = rows.map(x => {
    const key = x.p.person_key;
    const theirs = all.filter(c => (c.people || []).includes(key));
    const others = all.filter(c => !(c.people || []).includes(key));
    return `<tr class="${mockFocus === key ? "focus" : ""}">
      <td><button type="button" class="linkish" data-ms-focus="${esc(key)}">${esc(mockName(x.p))}</button></td>
      <td>${esc(x.p.store || "")}</td>
      <td class="num">${msNum(x.earned)}</td><td class="num">${msNum(x.plan)}</td>
      <td class="num ${x.met ? "ok" : "short"}">${msNum(x.total)}${x.met ? " ✓" : ` <small>${msNum(s.need - x.total)} short</small>`}</td>
      <td><div class="ms-tclasses">${theirs.map(c => {
          const warn = mockWarnings(c, key);
          return `<button type="button" class="ms-tag" data-ms-open="${esc(c.id)}" style="--c:${mockLit(c)}"
              title="${esc(warn.join(". ") || mockWhen(c))}">${c.start ? esc(msFmt(mockDays(c)[0], { month: "short", day: "numeric" })) + " · " : ""}${
              esc(c.title || "Untitled class")}${warn.length ? " ⚠" : ""}</button>`;
        }).join("")}
        ${others.length ? `<select data-ms-addto="${esc(key)}" aria-label="Add ${esc(mockName(x.p))} to a class">
          <option value="">+ Add to…</option>${others.map(c => `<option value="${esc(c.id)}">${c.start
            ? esc(msFmt(mockDays(c)[0], { month: "short", day: "numeric" })) + " · " : "Not placed · "}${esc(c.title || "Untitled class")}</option>`).join("")}
        </select>` : ""}</div></td>
    </tr>`;
  }).join("") || `<tr><td colspan="6" class="note">Nobody matches.</td></tr>`;
  const foot = $("msTechAvg");
  if (foot) {
    const a = mockAverage(rows);
    foot.innerHTML = rows.length ? `<tr class="ms-avg-row"><td colspan="2">Average of ${rows.length === s.total ? "all" : "these"} ${rows.length}</td>
      <td class="num">${msNum(a.avgEarned)}</td><td class="num">${msNum(a.avgPlan)}</td><td class="num">${msNum(a.avg)}</td><td></td></tr>` : "";
  }
}

// Everyone in a class who isn't a technician: in the plan, not in the metric.
function mockOthersInClasses() {
  const techs = new Set(mockTechs().map(p => p.person_key));
  const keys = new Set(mockCourses().flatMap(c => c.people || []).filter(k => !techs.has(k)));
  return mockEveryone().filter(p => keys.has(p.person_key));
}

function renderMockOthers() {
  const box = $("msOthers");
  if (!box) return;
  const people = mockOthersInClasses();
  box.hidden = !people.length;
  if (!people.length) { box.innerHTML = ""; return; }
  const all = mockCourses().slice().sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999"));
  box.innerHTML = `<header><h3>Everyone else in classes</h3><span>${people.length}, not counted toward the hours</span></header>
    <div class="lc-scroll grows"><table class="lc-table ms-table"><thead><tr><th>Name</th><th>Location</th><th>Job</th><th>Classes</th></tr></thead>
      <tbody>${people.map(p => `<tr class="${mockFocus === p.person_key ? "focus" : ""}">
        <td><button type="button" class="linkish" data-ms-focus="${esc(p.person_key)}">${esc(mockName(p))}</button></td>
        <td>${esc(p.store || "")}</td><td>${esc(p.job || "")}</td>
        <td><div class="ms-tclasses">${all.filter(c => (c.people || []).includes(p.person_key)).map(c =>
          `<button type="button" class="ms-tag" data-ms-open="${esc(c.id)}" style="--c:${mockLit(c)}" title="${esc(mockWhen(c))}">${
            c.start ? esc(msFmt(mockDays(c)[0], { month: "short", day: "numeric" })) + " · " : ""}${esc(c.title || "Untitled class")}</button>`).join("")}</div></td>
      </tr>`).join("")}</tbody></table></div>`;
}

// ---- the plan as a PDF ---------------------------------------------------------------
//
// What the Technicians list shows with All picked: every technician, their location,
// hours earned, planned and in all, and their classes in the level's colour. The
// score and each location's share go first, and the classes by date last. Landscape,
// for the width. jsPDF's fonts are Latin-1, so dashes and quotes are swapped for
// plain ones and anything else outside it is dropped.
function mockPdf() {
  const s = mockStats(), year = mockYear;
  const latin = (t) => String(t ?? "").replace(/[\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, "...").replace(/[^\x00-\xFF]/g, "").trim();
  const rgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter", orientation: "landscape" });
  const W = 792, H = 612, M = 36, CW = W - M * 2, BOTTOM = H - M - 18;
  const red = [204, 0, 51], ink = [30, 30, 30], grey = [110, 110, 110], green = [23, 112, 47], short = [168, 0, 42];
  const day = (d) => msFmt(d, { month: "short", day: "numeric" });
  let y = 0;

  const smallHead = () => {
    doc.setFillColor(...red); doc.rect(0, 0, W, 6, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...grey);
    doc.text(`${companyCaps()}  -  MOCK SCHEDULE ${year}`, M, 24);
    y = 40;
  };
  const newPage = (then) => { doc.addPage(); smallHead(); if (then) then(); };

  // The band and the score.
  doc.setFillColor(...red); doc.rect(0, 0, W, 58, "F");
  doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.text(companyCaps(), M, 30);
  doc.setFontSize(9); doc.text(`MOCK SCHEDULE ${year}`, M, 45);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9);
  doc.text(`Printed ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`, W - M, 28, { align: "right" });
  doc.text("Planning only - not anyone's training record", W - M, 42, { align: "right" });
  y = 84;
  const met = s.pct >= s.goal;
  doc.setFont("helvetica", "bold"); doc.setFontSize(34); doc.setTextColor(...(met ? green : short));
  doc.text(`${Math.round(s.pct * 100)}%`, M, y + 10);
  doc.setFontSize(12); doc.setTextColor(...ink);
  doc.text(`${s.met} of ${s.total} technicians reach ${msNum(s.need)} hours in ${year} with this plan.`, M + 100, y - 4);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(...(met ? green : short));
  doc.text(s.short ? `${s.short} more needed for ${msNum(s.goal * 100)}% (${s.goalCount} technicians).`
    : `That meets the ${msNum(s.goal * 100)}% goal.`, M + 100, y + 11);
  // The meter, with the goal marked.
  const mx = M + 100, mw = 300, my = y + 19;
  doc.setFillColor(232, 230, 228); doc.roundedRect(mx, my, mw, 6, 3, 3, "F");
  doc.setFillColor(...(met ? green : [217, 119, 6])); doc.roundedRect(mx, my, Math.max(6, mw * Math.min(1, s.pct)), 6, 3, 3, "F");
  doc.setFillColor(...ink); doc.rect(mx + mw * Math.min(1, s.goal) - 1, my - 3, 2, 12, "F");
  // Hours per technician, on average, beside the score and clear of its words.
  doc.setFont("helvetica", "bold"); doc.setFontSize(12);
  const said = doc.getTextWidth(`${s.met} of ${s.total} technicians reach ${msNum(s.need)} hours in ${year} with this plan.`);
  const ax = Math.max(mx + mw, M + 100 + said) + 36;
  doc.setDrawColor(226, 224, 222); doc.line(ax - 20, y - 16, ax - 20, y + 26);
  doc.setFont("helvetica", "bold"); doc.setFontSize(24); doc.setTextColor(...ink);
  const avgText = `${msNum(s.avg)} hrs`;
  doc.text(avgText, ax, y + 8);
  const lx2 = ax + doc.getTextWidth(avgText) + 10;
  doc.setFontSize(10.5); doc.text("average per technician", lx2, y - 2);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...grey);
  doc.text(`${msNum(s.avgEarned)} earned + ${msNum(s.avgPlan)} planned`, lx2, y + 11);
  y += 44;
  // Each location.
  const shops = [...new Set(s.people.map(x => x.p.store || "No store"))];
  if (shops.length > 1) {
    doc.setFontSize(9); let x = M;
    shops.forEach(shop => {
      const here = s.people.filter(p => (p.p.store || "No store") === shop), m = here.filter(p => p.met).length;
      const label = latin(`${shop}  ${m}/${here.length} - ${Math.round(m / here.length * 100)}% - ${msNum(mockAverage(here).avg)} hrs avg`);
      const w = doc.getTextWidth(label) + 16;
      if (x + w > M + CW) { x = M; y += 20; }
      const ok = m / here.length >= s.goal;
      doc.setFillColor(...(ok ? [228, 243, 232] : [246, 244, 242])); doc.roundedRect(x, y - 11, w, 16, 8, 8, "F");
      doc.setTextColor(...(ok ? green : ink)); doc.setFont("helvetica", "bold"); doc.text(label, x + 8, y);
      x += w + 6;
    });
    y += 18;
  }
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...grey);
  doc.text(latin(`Earned is what Training Status has for ${year} so far; planned is the classes in this plan that finish in ${year}.`), M, y + 4);
  y += 14;
  // The level colours.
  let lx = M;
  [3, 4, 5, 6, 0].forEach(n => {
    doc.setFillColor(...rgb(MOCK_COLOR[n])); doc.rect(lx, y - 6, 8, 8, "F");
    doc.setTextColor(...grey); doc.text(mockLevelName(n), lx + 11, y + 1); lx += doc.getTextWidth(mockLevelName(n)) + 26;
  });
  y += 14;

  // Every technician.
  const all = mockCourses().slice().sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999"));
  const cols = [["Technician", 150], ["Location", 92], ["Earned", 50, "r"], ["Planned", 52, "r"], ["Total", 76, "r"], ["Classes", CW - 150 - 92 - 50 - 52 - 76]];
  const xs = []; cols.reduce((x, c) => (xs.push(x), x + c[1]), M);
  const tableHead = () => {
    doc.setFillColor(240, 238, 236); doc.rect(M, y, CW, 18, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...grey);
    cols.forEach(([label, w, align], i) => doc.text(label.toUpperCase(), align ? xs[i] + w - 6 : xs[i] + 6, y + 12, align ? { align: "right" } : {}));
    y += 18;
  };
  tableHead();
  s.people.forEach((x, n) => {
    const key = x.p.person_key;
    const theirs = all.filter(c => (c.people || []).includes(key));
    doc.setFontSize(9);
    const lines = theirs.map(c => latin(`${c.start ? day(mockDays(c)[0]) + "  " : "Not placed  "}${c.title || "Untitled class"}  (${msNum(c.hours)}h${mockCounts(c) ? "" : ", not AGCO credit"})`));
    const wrapped = lines.map(l => doc.splitTextToSize(l, cols[5][1] - 22));
    // Room for the "8 short" line under a total that falls short.
    const h = Math.max(x.met ? 1 : 2, wrapped.reduce((t, w) => t + w.length, 0)) * 11.5 + 9;
    if (y + h > BOTTOM) newPage(tableHead);
    if (n % 2) { doc.setFillColor(250, 249, 248); doc.rect(M, y, CW, h, "F"); }
    doc.setDrawColor(230, 228, 226); doc.line(M, y + h, M + CW, y + h);
    const top = y + 13;
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...ink);
    doc.text(doc.splitTextToSize(latin(mockName(x.p)), cols[0][1] - 10)[0], xs[0] + 6, top);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...grey);
    doc.text(doc.splitTextToSize(latin(x.p.store || ""), cols[1][1] - 10)[0] || "", xs[1] + 6, top);
    doc.setTextColor(...ink);
    doc.text(msNum(x.earned), xs[2] + cols[2][1] - 6, top, { align: "right" });
    doc.text(msNum(x.plan), xs[3] + cols[3][1] - 6, top, { align: "right" });
    doc.setFont("helvetica", "bold"); doc.setTextColor(...(x.met ? green : short));
    doc.text(x.met ? `${msNum(x.total)}  OK` : msNum(x.total), xs[4] + cols[4][1] - 6, top, { align: "right" });
    if (!x.met) { doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text(`${msNum(s.need - x.total)} short`, xs[4] + cols[4][1] - 6, top + 10, { align: "right" }); }
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    let ly = top;
    if (!theirs.length) { doc.setTextColor(...grey); doc.text("-", xs[5] + 6, ly); }
    theirs.forEach((c, i) => {
      doc.setFillColor(...rgb(mockColor(c))); doc.rect(xs[5] + 6, ly - 7, 7, 7, "F");
      doc.setTextColor(...ink);
      wrapped[i].forEach(line => { doc.text(line, xs[5] + 18, ly); ly += 11.5; });
    });
    y += h;
  });
  // The average, under the list.
  if (y + 22 > BOTTOM) newPage(tableHead);
  doc.setDrawColor(...grey); doc.line(M, y, M + CW, y);
  doc.setFillColor(246, 244, 242); doc.rect(M, y + 0.5, CW, 20, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...ink);
  doc.text(`Average of all ${s.total}`, xs[0] + 6, y + 14);
  doc.text(msNum(s.avgEarned), xs[2] + cols[2][1] - 6, y + 14, { align: "right" });
  doc.text(msNum(s.avgPlan), xs[3] + cols[3][1] - 6, y + 14, { align: "right" });
  doc.text(msNum(s.avg), xs[4] + cols[4][1] - 6, y + 14, { align: "right" });
  y += 21;

  // Everyone else in classes: not technicians, so no hours.
  const others = mockOthersInClasses();
  if (others.length) {
    if (y + 80 > BOTTOM) newPage(); else y += 22;
    doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...ink); doc.text("EVERYONE ELSE IN CLASSES", M, y);
    doc.setFillColor(...red); doc.rect(M, y + 5, 36, 2, "F");
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...grey);
    doc.text("Not technicians: in the plan, and not counted toward the hours.", M + 190, y);
    y += 16;
    const ocols = [["Name", 150], ["Location", 92], ["Job", 150], ["Classes", CW - 150 - 92 - 150]];
    const oxs = []; ocols.reduce((x, c) => (oxs.push(x), x + c[1]), M);
    const otherHead = () => {
      doc.setFillColor(240, 238, 236); doc.rect(M, y, CW, 18, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...grey);
      ocols.forEach(([label], i) => doc.text(label.toUpperCase(), oxs[i] + 6, y + 12));
      y += 18;
    };
    otherHead();
    others.forEach((p, n) => {
      const theirs = all.filter(c => (c.people || []).includes(p.person_key));
      doc.setFontSize(9);
      const wrapped = theirs.map(c => doc.splitTextToSize(latin(`${c.start ? day(mockDays(c)[0]) + "  " : "Not placed  "}${c.title || "Untitled class"}`), ocols[3][1] - 22));
      const h = Math.max(1, wrapped.reduce((t, w) => t + w.length, 0)) * 11.5 + 9;
      if (y + h > BOTTOM) newPage(otherHead);
      if (n % 2) { doc.setFillColor(250, 249, 248); doc.rect(M, y, CW, h, "F"); }
      doc.setDrawColor(230, 228, 226); doc.line(M, y + h, M + CW, y + h);
      const top = y + 13;
      doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...ink);
      doc.text(doc.splitTextToSize(latin(mockName(p)), ocols[0][1] - 10)[0], oxs[0] + 6, top);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...grey);
      doc.text(doc.splitTextToSize(latin(p.store || ""), ocols[1][1] - 10)[0] || "", oxs[1] + 6, top);
      doc.text(doc.splitTextToSize(latin(p.job || ""), ocols[2][1] - 10)[0] || "", oxs[2] + 6, top);
      let ly = top;
      theirs.forEach((c, i) => {
        doc.setFillColor(...rgb(mockColor(c))); doc.rect(oxs[3] + 6, ly - 7, 7, 7, "F");
        doc.setTextColor(...ink);
        wrapped[i].forEach(line => { doc.text(line, oxs[3] + 18, ly); ly += 11.5; });
      });
      y += h;
    });
  }

  // The classes, by date.
  if (all.length) {
    if (y + 80 > BOTTOM) newPage(); else y += 22;
    doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...ink); doc.text("THE CLASSES", M, y);
    doc.setFillColor(...red); doc.rect(M, y + 5, 36, 2, "F"); y += 16;
    const ccols = [["When", 170], ["Class", CW - 170 - 70 - 50 - 80 - 120 - 60], ["Level", 70], ["Hours", 50, "r"], ["People", 80, "r"], ["Where", 120], ["Seats", 60, "r"]];
    const cxs = []; ccols.reduce((x, c) => (cxs.push(x), x + c[1]), M);
    const classHead = () => {
      doc.setFillColor(240, 238, 236); doc.rect(M, y, CW, 18, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...grey);
      ccols.forEach(([label, w, align], i) => doc.text(label.toUpperCase(), align ? cxs[i] + w - 6 : cxs[i] + 6, y + 12, align ? { align: "right" } : {}));
      y += 18;
    };
    classHead();
    all.forEach((c, n) => {
      doc.setFontSize(9);
      const title = doc.splitTextToSize(latin(`${c.title || "Untitled class"}${mockCounts(c) ? "" : " (not AGCO credit)"}`), ccols[1][1] - 20);
      const h = title.length * 11.5 + 9;
      if (y + h > BOTTOM) newPage(classHead);
      if (n % 2) { doc.setFillColor(250, 249, 248); doc.rect(M, y, CW, h, "F"); }
      doc.setDrawColor(230, 228, 226); doc.line(M, y + h, M + CW, y + h);
      const top = y + 13;
      doc.setFont("helvetica", "normal"); doc.setTextColor(...(c.start ? ink : grey));
      doc.text(latin(c.start ? mockWhen(c) : "Not on the calendar"), cxs[0] + 6, top);
      doc.setFillColor(...rgb(mockColor(c))); doc.rect(cxs[1] + 6, top - 7, 7, 7, "F");
      doc.setFont("helvetica", "bold"); doc.setTextColor(...ink);
      title.forEach((line, i) => doc.text(line, cxs[1] + 18, top + i * 11.5));
      doc.setFont("helvetica", "normal");
      doc.text(mockLevelName(c.level), cxs[2] + 6, top);
      doc.text(msNum(c.hours), cxs[3] + ccols[3][1] - 6, top, { align: "right" });
      doc.text(String((c.people || []).length), cxs[4] + ccols[4][1] - 6, top, { align: "right" });
      doc.setTextColor(...grey); doc.text(doc.splitTextToSize(latin(mockWhere(c) || "-"), ccols[5][1] - 10)[0], cxs[5] + 6, top);
      doc.text(c.seats ? String(c.seats) : "-", cxs[6] + ccols[6][1] - 6, top, { align: "right" });
      y += h;
    });
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setDrawColor(220); doc.line(M, H - M + 2, M + CW, H - M + 2);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...grey);
    doc.text(`${companyLegal()}  -  Mock Schedule ${year}  -  planning only`, M, H - M + 14);
    doc.setFont("helvetica", "bold"); doc.text(`Page ${p} of ${pages}`, W - M, H - M + 14, { align: "right" });
  }
  doc.save(`Mock Schedule ${year}.pdf`);
  mockFlash("Downloaded the PDF.");
}

// ---- what people do -----------------------------------------------------------------

function mockOpen(id, { jump = false } = {}) {
  mockOpenId = id;
  const c = mockCourse(id);
  if (jump && c && c.start) mockMonth = Number(mockDays(c)[0].slice(5, 7)) - 1;
  renderMockCalendar(); renderMockTray(); renderMockEditor();
  $("msEditorCard") && $("msEditorCard").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function mockAddClass(start = null) {
  const id = mockNewId();
  mockOpenId = id;
  // As the Class Schedule's form starts a class: 8 to 4, at your location, 12 seats, open to everyone.
  mockChange(r => r.plan.courses.push({ id, course_id: null, title: "", level: 0, days: 1, hours: null, agco: true, start,
    start_time: "08:00", end_time: "16:00", where: "location", location_id: (profile && profile.location_id) || null, venue: "",
    address: "", meeting_url: "", timezone: "America/Boise", instructor: "", seats: 12, register_by: null, registration: "everyone",
    details: "", people: [] }));
  const course = $("msCourse");
  if (course) { $("msEditorCard").scrollIntoView({ behavior: "smooth", block: "nearest" }); course.focus(); }
}

async function mockSwitchYear(year) {
  if (mockUnsaved()) await mockSave();
  mockYear = year; mockMonth = 0; mockOpenId = null; mockFocus = null;
  // Drawn afresh, since the technicians' note names the year.
  $("mockSchedule").innerHTML = "";
  mockUndo = []; mockRedo = []; mockLastGroup = null; mockSavedAt = null; mockConflict = false; mockSaveError = null;
  renderMockSchedule();
}

function msDayAt(week, x) {
  const cells = [...week.querySelectorAll(".ms-day")];
  let day = cells[0].dataset.day;
  cells.forEach(cell => { if (x >= cell.getBoundingClientRect().left) day = cell.dataset.day; });
  return day;
}

const mockDropStart = (day) => msBackWeekdays(msNextWeekday(day), mockDrag ? mockDrag.offset : 0);

// The days a class would land on, lit while it's dragged.
function msMark(start, other) {
  const key = (start || "") + "|" + (other ? other.dataset.msMonth ?? "tray" : "");
  if (key === mockMarked) return;
  mockMarked = key;
  document.querySelectorAll(".ms-day.target, .ms-day.bad, .ms-month.over, .ms-tray.over")
    .forEach(el => el.classList.remove("target", "bad", "over"));
  if (other) other.classList.add("over");
  if (start && mockDrag) {
    const c = mockCourse(mockDrag.id);
    const bad = !start.startsWith(String(mockYear));
    mockDays({ ...c, start }).forEach(d => {
      const cell = document.querySelector(`.ms-day[data-day="${d}"]`);
      if (cell) cell.classList.add(bad ? "bad" : "target");
    });
  }
}

function mockSetField(c, field, value) {
  if (["title", "place", "venue", "address", "meeting_url", "instructor", "details"].includes(field)) c[field] = String(value);
  else if (["location_id", "timezone", "registration", "start_time", "end_time", "register_by"].includes(field)) c[field] = value || null;
  else if (field === "where") {
    // The room at a location and a venue elsewhere share a box: a new place starts empty.
    c.where = value || "location"; c.venue = "";
    if (c.where === "location" && !c.location_id) c.location_id = (profile && profile.location_id) || null;
  }
  else if (field === "agco") c.agco = !!value;
  else if (field === "course") { const k = allCourses.find(x => x.id === value); if (k) mockApplyCourse(c, k); }
  else if (field === "level") c.level = Number(value) || 0;
  else if (field === "days") c.days = Math.max(1, Math.min(20, Math.round(Number(value)) || 1));
  else if (field === "hours") c.hours = value === "" ? null : Math.max(0, Math.min(200, Number(value) || 0));
  else if (field === "seats") c.seats = value === "" ? null : Math.max(1, Math.round(Number(value)) || 1);
  else if (field === "start") c.start = value || null;
}

(function wireMockSchedule() {
  const host = $("mockSchedule");
  if (!host) return;

  host.addEventListener("click", async (event) => {
    const t = event.target;
    const month = t.closest("[data-ms-month]");
    if (month) { mockMonth = Number(month.dataset.msMonth); return renderMockCalendar(); }
    const step = t.closest("[data-ms-step]");
    if (step) { mockMonth = Math.max(0, Math.min(11, mockMonth + Number(step.dataset.msStep))); return renderMockCalendar(); }
    const course = t.closest("[data-ms-course]");
    if (course) return mockOpen(course.dataset.msCourse);
    const open = t.closest("[data-ms-open]");
    if (open) return mockOpen(open.dataset.msOpen, { jump: true });
    const focus = t.closest("[data-ms-focus]");
    if (focus) {
      mockFocus = mockFocus === focus.dataset.msFocus ? null : focus.dataset.msFocus;
      renderMockHead(); renderMockCalendar(); renderMockTechRows(); renderMockOthers();
      if (mockFocus) $("msCal").scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    const techs = t.closest("[data-ms-techs]");
    if (techs) { mockTechView.filter = techs.dataset.msTechs; return renderMockTechs(); }
    const c = mockOpenId && mockCourse(mockOpenId);
    const add = t.closest("[data-ms-add]");
    if (add && c) {
      const key = add.dataset.msAdd;
      return mockChange(() => { mockCourse(c.id).people = [...new Set([...(c.people || []), key])]; }, { keepEditor: true });
    }
    const remove = t.closest("[data-ms-remove]");
    if (remove && c) {
      const key = remove.dataset.msRemove;
      return mockChange(() => { mockCourse(c.id).people = (c.people || []).filter(k => k !== key); }, { keepEditor: true });
    }
    const act = t.closest("[data-ms-act]");
    if (!act) return;
    switch (act.dataset.msAct) {
      case "new": return mockAddClass();
      case "close": mockOpenId = null; renderMockCalendar(); renderMockTray(); return renderMockEditor();
      case "undo": return mockUndoStep(true);
      case "redo": return mockUndoStep(false);
      case "clear-focus": mockFocus = null; renderMockHead(); renderMockCalendar(); return renderMockTechRows();
      case "retry": return mockSave();
      case "keep-mine": return mockSave(true);
      case "load-theirs":
        await loadMockSchedules();
        mockUndo = []; mockRedo = []; mockSavedVersion = mockVersion; mockConflict = false;
        if (mockOpenId && !mockCourse(mockOpenId)) mockOpenId = null;
        return renderMockSchedule();
      case "pdf": return mockPdf();
      case "publish": return mockPublish(act);
      case "startover":
        if (!confirm(`Take every class off the ${mockYear} plan? Undo brings them back while this page is open.`)) return;
        mockOpenId = null;
        return mockChange(r => { r.plan.courses = []; });
      case "duplicate": {
        if (!c) return;
        const id = mockNewId();
        mockOpenId = id;
        mockChange(r => r.plan.courses.push({ ...JSON.parse(JSON.stringify(c)), id, start: null, people: [] }));
        return mockFlash("Copied. The copy is under Not on the calendar, with nobody in it yet.");
      }
      case "delete":
        if (!c) return;
        if (mockLocked(c) ? !confirm(`Take ${c.title || "this class"} out of the plan? It stays on the Class Schedule and the Open Seat Report, with whoever's registered; cancel it there if it isn't running.`)
          : (c.people || []).length && !confirm(`Delete ${c.title || "this class"}? ${c.people.length} technicians come out of it.`)) return;
        mockOpenId = null;
        return mockChange(r => { r.plan.courses = r.plan.courses.filter(x => x.id !== c.id); });
      case "add-all": {
        if (!c) return;
        const keys = mockCandKeys.slice();
        return mockChange(() => { mockCourse(c.id).people = [...new Set([...(c.people || []), ...keys])]; }, { keepEditor: true });
      }
    }
  });

  host.addEventListener("dblclick", (event) => {
    const week = event.target.closest(".ms-week");
    if (!week || event.target.closest(".ms-bar")) return;
    const day = msNextWeekday(msDayAt(week, event.clientX));
    if (!day.startsWith(String(mockYear))) return mockFlash(`Classes go on the ${mockYear} calendar.`);
    mockAddClass(day);
  });

  host.addEventListener("input", (event) => {
    const t = event.target;
    if (t.id === "msAddSearch") { mockAddView.search = t.value; return renderMockRoster(); }
    if (t.id === "msTechSearch") { mockTechView.search = t.value; return renderMockTechRows(); }
    const field = t.dataset.msField;
    // Boxes typed in save as they're typed; pickers save on change, below.
    if (!["hours", "days", "seats", "venue", "address", "meeting_url", "instructor", "details"].includes(field) || !mockOpenId) return;
    const id = mockOpenId;
    mockChange(() => mockSetField(mockCourse(id), field, t.value), { group: `${field}:${id}`, keepEditor: true });
  });

  host.addEventListener("change", async (event) => {
    const t = event.target;
    if (t.id === "msYear") return mockSwitchYear(Number(t.value));
    if (t.id === "msGoal" || t.id === "msHours") {
      const n = Number(t.value), ok = t.id === "msGoal" ? n > 0 && n <= 100 : n > 0 && n <= 200;
      if (!ok) return renderMockHead();
      return mockChange(r => { r[t.id === "msGoal" ? "goal_percent" : "required_hours"] = n; }, { keepEditor: true });
    }
    if (t.id === "msAddShop") { mockAddView.shop = t.value; return renderMockRoster(); }
    if (t.id === "msAddWho") { mockAddView.who = t.value; return renderMockRoster(); }
    if (t.id === "msTechShop") { mockTechView.shop = t.value; return renderMockTechRows(); }
    if (t.dataset.msAddto) {
      const key = t.dataset.msAddto, id = t.value;
      if (!id) return;
      return mockChange(() => { const c = mockCourse(id); c.people = [...new Set([...(c.people || []), key])]; }, { keepEditor: true });
    }
    const field = t.dataset.msField;
    if (!field || !mockOpenId) return;
    const id = mockOpenId;
    if (field === "start" && t.value && !t.value.startsWith(String(mockYear))) {
      t.value = mockCourse(id).start || "";
      return mockFlash(`Classes go on the ${mockYear} calendar.`);
    }
    if (field === "start" && t.value) mockMonth = Number(msNextWeekday(t.value).slice(5, 7)) - 1;
    const typed = ["hours", "days", "seats", "venue", "address", "meeting_url", "instructor", "details"].includes(field);
    // A new course or place redraws the form: its boxes follow.
    mockChange(() => mockSetField(mockCourse(id), field, t.type === "checkbox" ? t.checked : t.value),
      { group: typed ? `${field}:${id}` : null, keepEditor: !["course", "where"].includes(field) });
  });

  host.addEventListener("dragstart", (event) => {
    const el = event.target.closest && event.target.closest("[data-ms-course]");
    const c = el && mockCourse(el.dataset.msCourse);
    if (!c) return;
    if (mockLocked(c)) {
      event.preventDefault();
      return mockFlash(`${c.title || "That class"} is on the Class Schedule: move it there.`);
    }
    let offset = 0;
    const week = el.closest(".ms-week");
    if (week && c.start) offset = Math.max(0, mockDays(c).indexOf(msDayAt(week, event.clientX)));
    mockDrag = { id: c.id, offset };
    mockMarked = "";
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", c.id);
    el.classList.add("dragging");
  });

  host.addEventListener("dragover", (event) => {
    if (!mockDrag) return;
    const week = event.target.closest(".ms-week"), tray = event.target.closest(".ms-tray"),
      month = event.target.closest("[data-ms-month]");
    if (!week && !tray && !month) return msMark(null, null);
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    msMark(week ? mockDropStart(msDayAt(week, event.clientX)) : null, tray || month);
  });

  host.addEventListener("drop", (event) => {
    if (!mockDrag) return;
    const week = event.target.closest(".ms-week"), tray = event.target.closest(".ms-tray"),
      month = event.target.closest("[data-ms-month]");
    if (!week && !tray && !month) return;
    event.preventDefault();
    const id = mockDrag.id;
    let start = null;
    if (month) {
      mockMonth = Number(month.dataset.msMonth);
      start = msNextWeekday(`${mockYear}-${pad2(mockMonth + 1)}-01`);
    } else if (week) {
      start = mockDropStart(msDayAt(week, event.clientX));
    }
    mockDrag = null; msMark(null, null);
    if (start && !start.startsWith(String(mockYear))) {
      renderMockCalendar();
      return mockFlash(`Classes go on the ${mockYear} calendar.`);
    }
    const c = mockCourse(id);
    if (!c || (c.start || null) === start) return renderMockSchedule({ keepEditor: true });
    mockChange(() => { mockCourse(id).start = start; });
  });

  host.addEventListener("dragend", () => {
    mockDrag = null; msMark(null, null);
    host.querySelectorAll(".dragging").forEach(el => el.classList.remove("dragging"));
  });

  document.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
    if ($("tab-mock").classList.contains("hidden") || $("admin").classList.contains("hidden")) return;
    if (event.target.closest("input, textarea, select")) return;
    event.preventDefault();
    mockUndoStep(!event.shiftKey);
  });
})();

HOW_IT_WORKS.mock = () => [
  ["What it's for", [
    "Working out a year of training before booking any of it: which classes, when, who goes, and whether that's enough to meet AGCO's dealer metric.",
    `Until it's published, nothing here reaches the app, the company calendar or anyone's training record, and the people in it aren't told. The ${cabGoto("classschedule", "Class Schedule")} is the real one.`,
    "Each year has its own plan. Pick the year at the top."]],
  ["Building it", [
    "<b>New class</b> starts one under <b>Not on the calendar</b>. Pick its course and the hours, days and level fill in. Then drag it onto a day, or onto a month along the top.",
    "Double-clicking a day makes a class right there. Classes run on weekdays, so a three-day class dropped on a Thursday runs Thursday, Friday and Monday.",
    "Drag one back to Not on the calendar to take it off. It stays in the plan, and its hours stop counting.",
    "<b>Copy</b>, on an open class, makes another session of it with the same settings."]],
  ["Adding people", [
    "Open a class. The list starts with the technicians who are short of the hours, with what the class would bring each of them to. <b>Add all</b> takes everyone showing.",
    "Parts, sales or anyone else can go in a class too. They're registered when it's published, and don't count toward the metric.",
    "It warns you about someone in two classes at once, a class with more people than seats, and a Level 6 class for someone who hasn't done Level 5."]],
  ["The score", [
    `How many technicians reach the hours, from what they've already earned in ${mockYear} and what's planned here. Under it is each location's share.`,
    "Only AGCO credit counts. A class that isn't is striped on the calendar, and moves nobody.",
    "Under each month is where the plan has you by the end of it. A class counts for the year it finishes in.",
    `The goal and the hours here are for this plan only. The ones everyone is measured by are on ${cabGoto("trainingsettings", "Settings")}.`]],
  ["Publishing", [
    "<b>Publish to the Open Seat Report</b> puts every class that's ready on the Class Schedule and registers the people in it, who are told on the app. Only the Training Manager can.",
    "It says first what it will do, and which classes aren't ready and why. Those stay here.",
    "A published class has a &#10003; and can't be dragged. Change its day, times or place on the Class Schedule from then on.",
    "Adding someone here and publishing again registers just them. Taking someone out here doesn't cancel their registration: do that on the Open Seat Report."]],
  ["Saving", [
    "Every change saves itself a moment later. <b>Undo</b> steps back through the last hundred changes while the page is open.",
    "If another owner saved the same year while you had it open, it asks whether to load theirs or keep yours.",
    "<b>PDF</b> has the score, every technician with their hours and classes, and every class by date, to print or send. <b>Start over</b> empties the plan for the year."]]
];
