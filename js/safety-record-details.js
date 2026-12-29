// Safety Records: the rest of a person's record
//
// What safety-records.js shows beside their Safety Briefs and Safety Reports:
// the forklift certification from the course to every driving test in full,
// crane & rigging courses and lift plans, other safety courses, certificates
// with who issued them, the inspections they did and what they found, and the
// driving tests they gave. All of it is read from where it's kept: nothing is
// copied. The page and its PDF are drawn from the same x.more.
//
// Cards, online courses and the Course Catalog are here from signing in.
// Inspections, lift plans and what someone who's left had finished are years
// of history, so they're read for the people being looked at, once each.

// How many people one read asks about.
const SREC_PART = 80;
// A driving test is due this long after the course: forklift_test_days() in the database.
const SREC_TEST_DAYS = 30;
// A course is a safety one if its category in the Course Catalog says so, or its name has one of these.
const SREC_SAFETY = /\b(safety|osha|lockout|tagout|loto|hazard\w*|hazcom|hazmat|hazwoper|ppe|respirator\w*|confined space|fall protection|fire extinguisher\w*|first aid|cpr|aed|bloodborne|forklift\w*|crane\w*|rigging)\b/i;

let srecByAccount = new Map();      // account id: { plans, crane, forklift, checks, faults }
let srecLeftClasses = new Map();    // someone who's left, by their id here: what they'd finished
let srecReading = false;

// ---- reading it -------------------------------------------------------------------------------

const srecRead = (e) => e.accounts.every(p => srecByAccount.has(p.id)) && (e.here !== false || srecLeftClasses.has(e.id));

async function srecAsk(list, read) {
  const parts = [];
  for (let i = 0; i < list.length; i += SREC_PART) parts.push(list.slice(i, i + SREC_PART));
  const answers = await Promise.all(parts.map(part => allRows(() => read(part))));
  return { data: answers.flatMap(r => r.data || []), error: (answers.find(r => r.error) || {}).error || null };
}

async function srecReadMore(rows) {
  if (srecReading) return;
  srecReading = true;
  const want = rows.filter(e => !srecRead(e)), gone = want.filter(e => e.here === false);
  const ids = [...new Set(want.flatMap(e => e.accounts.map(p => p.id)))].filter(id => !srecByAccount.has(id));
  const by = (table, columns, who, day, only = (q) => q) => srecAsk(ids, part =>
    only(db.from(table).select(columns).in(who, part)).order(day, { ascending: false }).order("id"));
  const bad = (q) => q.eq("safe", false);
  // Their training record went when they left. Its two halves stay: the classes from before, and credit given since.
  const numbers = gone.map(srecNumber).filter(Boolean), mails = gone.map(e => srecMail(e.email)).filter(Boolean);
  const credits = (column, list) => srecAsk(list, part => db.from("training_credits")
    .select("id,employee_number,email,course,course_id,completed_on,source,hours").in(column, part).is("removed_at", null).order("id"));
  const before = (column, list) => srecAsk(list, part => db.from("training_history")
    .select("id,employee_number,email,title,completed_on").in(column, part).eq("kind", "class").order("id"));
  const [plans, crane, craneBad, lift, liftBad, checks, faults, ...left] = await Promise.all([
    by("lift_plans", "id,created_by,submitted_at,lift_date,location,job_description,load_description,crane_type,percent_capacity,status,reviewed_by,reviewed_at", "created_by", "submitted_at"),
    by("crane_inspections", "id,created_by,crane_id,inspected_on,safe", "created_by", "inspected_on"),
    by("crane_inspections", "id,created_by,items,answers,notes", "created_by", "inspected_on", bad),
    by("forklift_inspections", "id,created_by,forklift_id,inspected_on,safe", "created_by", "inspected_on"),
    by("forklift_inspections", "id,created_by,items,answers,notes", "created_by", "inspected_on", bad),
    by("fleet_checks", "id,created_by,vehicle_id,checked_on", "created_by", "checked_on"),
    by("fleet_faults", "id,check_id,vehicle_id,label,note,reported_on,reported_by,fixed_at,fixed_by_name,fix_note", "reported_by", "reported_on"),
    credits("employee_number", numbers), credits("email", mails), before("employee_number", numbers), before("email", mails)]);

  // An inspection with a problem brings what was wrong along with it.
  const found = new Map([...craneBad.data, ...liftBad.data].map(r => [r.id, r]));
  const sorted = (rows_, who = "created_by") => {
    const each = new Map();
    rows_.forEach(r => each.set(r[who], (each.get(r[who]) || []).concat(found.get(r.id) ? { ...r, ...found.get(r.id) } : r)));
    return each;
  };
  const lists = { plans: sorted(plans.data), crane: sorted(crane.data), forklift: sorted(lift.data), checks: sorted(checks.data), faults: sorted(faults.data, "reported_by") };
  ids.forEach(id => srecByAccount.set(id, Object.fromEntries(Object.entries(lists).map(([k, each]) => [k, each.get(id) || []]))));

  // As the database matches a training record: by number, or by email when one side has no number.
  const theirs = (e, r) => { const number = srecNumber(e), its = r.employee_number ? tsEmployeeNumber(r.employee_number) : "";
    return number && its ? number === its : !!r.email && srecMail(r.email) === srecMail(e.email); };
  const once = (a, b) => [...new Map([...a.data, ...b.data].map(r => [r.id, r])).values()];
  const given = once(left[0], left[1]), earlier = once(left[2], left[3]);
  gone.forEach(e => srecLeftClasses.set(e.id, [
    ...given.filter(r => theirs(e, r)).map(r => ({ course: r.course, completed: r.completed_on, course_id: r.course_id, kind: r.source, hours: r.hours })),
    ...earlier.filter(r => theirs(e, r)).map(r => ({ course: r.title, completed: r.completed_on }))]));

  const said = [plans, crane, craneBad, lift, liftBad, checks, faults, ...left].filter(r => r.error).map(r => r.error.message);
  if (said.length) srecError = [srecError, ...new Set(said)].filter(Boolean).join(" ");
  srecReading = false;
  srecDraw();
}

// ---- working it out ---------------------------------------------------------------------------

const srecNumber = (e) => e.employee_number ? tsEmployeeNumber(e.employee_number) : "";
// A plain day ("2026-12-01"), or a moment as the day it was in Boise, where the 30 days are counted.
const srecDate = (ymd) => ymd ? srecDay(dateOnly(String(ymd).slice(0, 10))) : "";
const srecYmd = (moment) => new Date(moment).toLocaleDateString("en-CA", { timeZone: "America/Boise" });
const srecToday = () => srecYmd(new Date());
const srecNewest = (list, day = "at") => list.sort((a, b) => String(b[day] || "").localeCompare(String(a[day] || "")));
const srecPut = (map, key, value) => { if (key) map.set(key, (map.get(key) || []).concat(value)); return map; };

// What a course is about, as far as this page goes: "forklift" (it opens the
// driving test), "crane" (it counts toward the qualification), "safety", or "".
function srecAboutCourse(title, course) {
  if (course && course.counts_for_forklift) return "forklift";
  if (course && craneCourses().some(c => c.id === String(course.id))) return "crane";
  return SREC_SAFETY.test(title || "") || course && (/safety/i.test(course.category || "") || SREC_SAFETY.test(course.title)) ? "safety" : "";
}

// Read once for however many people are drawn: each card by whose it is and
// who gave the test, each online course's subject, and everyone's attempts.
function srecMoreBook() {
  const cards = { mail: new Map(), name: new Map(), gave: new Map() };
  certs.forEach(c => {
    if (srecMail(c.email)) srecPut(cards.mail, srecMail(c.email), c);
    else srecPut(cards.name, tsNameKey(c.operator_name || "", ""), c);
    srecPut(cards.gave, c.submitted_by, c);
  });
  const catalog = new Map(allCourses.map(c => [String(c.id), c]));
  const byTitle = new Map(allCourses.map(c => [craneCourseKey(c.record_name || c.title), c]));
  const itself = (c) => c.purpose === "forklift" ? "forklift" : srecAboutCourse(c.title, catalog.get(String(c.credit_course_id)));
  const online = new Map(ocCourses.map(c => {
    // A module is about what its curriculum is.
    const plans = cuPlansOf(c.id), about = [itself(c), ...plans.map(itself)];
    return [c.id, { title: c.title, credit: c.credit_course_id, opens: itself(c) === "forklift", within: plans.map(p => p.title).join(", "),
      about: ["forklift", "crane", "safety"].find(k => about.includes(k)) || "" }];
  }));
  const attempts = new Map();
  ocAttempts.forEach(a => srecPut(attempts, a.user_id, a));
  return { cards, catalog, byTitle, online, attempts };
}

const srecSpent = (seconds) => !seconds ? "" : seconds < 60 ? "under a minute" : seconds < 3600 ? `${Math.round(seconds / 60)} min`
  : `${Math.floor(seconds / 3600)} hr ${Math.round(seconds % 3600 / 60)} min`;
const srecMark = (a) => a.score_raw === null || a.score_raw === undefined ? "" : `${Math.round(a.score_max ? a.score_raw / a.score_max * 100 : a.score_raw)}%`;

// Every safety course on their record, online and in person, newest first.
function srecCourses(x, accounts, book) {
  const taken = accounts.flatMap(p => book.attempts.get(p.id) || []);
  const finished = new Set(taken.filter(a => a.completed_at).map(a => a.course_id));
  const rows = taken.map(a => ({ a, c: book.online.get(a.course_id) })).filter(({ a, c }) => c && c.about
    // One left open is worth saying only while the course isn't finished.
    && (a.completed_at || a.status === "failed" || !finished.has(a.course_id))).map(({ a, c }) => {
    const mark = srecMark(a), done = !!a.completed_at;
    return { about: c.about, title: c.title, done, opens: done && c.opens, credit: c.credit, online: true,
      at: srecYmd(a.completed_at || (a.status === "failed" ? a.updated_at : a.started_at)),
      how: ["Online", c.within && `part of ${c.within}`, srecSpent(a.total_seconds)].filter(Boolean).join(" · "),
      word: done ? (a.status === "completed" ? "Completed" : "Passed") : a.status === "failed" ? "Not passed" : "Started, not finished", mark: done || a.status === "failed" ? mark : "" };
  });
  const near = (a, b) => Math.abs(dateOnly(a) - dateOnly(b)) < 1.5 * 86400000;
  ((x.roster && x.roster.classes) || []).forEach(c => {
    const course = book.catalog.get(String(c.course_id)) || book.byTitle.get(craneCourseKey(c.course)) || null;
    let about = srecAboutCourse(c.course, course);
    // Only credit for the catalog course itself qualifies (0183): the same class by name alone is a safety class.
    if (about === "crane" && !c.course_id) about = "safety";
    const at = String(c.completed || "").slice(0, 10);
    if (!about || !at) return;
    // The credit an online course gave is the pass already listed.
    if (c.kind === "online" && rows.some(r => r.online && r.done && r.credit === c.course_id && near(r.at, at))) return;
    const months = about === "crane" ? (craneCourses().find(k => k.id === String(c.course_id)) || {}).months : null;
    rows.push({ about, title: c.course, done: true, opens: about === "forklift", at, word: "Completed", mark: "",
      until: craneExpiry({ completed: at }, months), how: [{ class: "Class", online: "Online", manual: "Credit given by hand" }[c.kind] || "On their training record from before Agri-Barn",
        Number(c.hours) ? srecCount(Number(c.hours), "hour") : ""].filter(Boolean).join(" · ") });
  });
  return srecNewest(rows);
}

// How a recorded test, or a card added from a list, came out.
function srecResult(c) {
  if (c.approval === "rejected") return { word: "Turned down", tone: "no" };
  if (c.passed_driving === false) return { word: "Not passed", tone: "bad" };
  return c.source === "app" ? { word: "Passed", tone: "ok" } : { word: "Card on file", tone: "ok" };
}
const srecClasses = (c) => (c.truck_classes || []).map(k => /^class/i.test(k) ? k : `Class ${k}`).join(", ");

// Every driving test of theirs, each with its questions as asked.
function srecTests(x, mails, book) {
  const own = [...new Set(mails)].flatMap(m => book.cards.mail.get(m) || []);
  // A name only where the card has no email.
  const named = (book.cards.name.get(tsNameKey(x.name, "")) || []);
  return srecNewest([...own, ...named].map(c => {
    // The database dates a test three years on whatever its result: only a passed one is a card.
    const result = srecResult(c), parts = evalParts(c).filter(p => p.met !== null);
    const until = result.tone === "ok" && c.expiration_date ? String(c.expiration_date).slice(0, 10) : "";
    return { c, at: c.evaluation_date || "", ...result, parts, met: parts.filter(p => p.met).length, missed: parts.filter(p => !p.met), named: !srecMail(c.email),
      until: !until ? "" : `${until < srecToday() ? "Ran out" : "Good until"} ${srecDate(until)}` };
  }));
}

// The one that counts today, as the Forklift Center picks it.
const srecCard = (tests) => newestCert(tests.map(t => t.c).filter(c => c.approval !== "rejected"));

// The lines about a test under its heading: label, then words.
function srecTestFacts({ c, parts, met, until, named }) {
  const app = c.source === "app";
  return [["Truck types", srecClasses(c) || "None recorded"], [app ? "Tested by" : "Evaluated by", c.evaluator_name || "Not recorded"],
    c.course_completed_on && ["Course passed", srecDate(c.course_completed_on)],
    until && ["Card", until],
    ["Questions", parts.length ? `${met} of ${parts.length} met` : "None kept with it"],
    c.test_notes && ["Tester's notes", c.test_notes],
    c.approval === "rejected" && ["Turned down", [c.approved_by_name, c.approved_at && srecDay(c.approved_at), c.approval_note].filter(Boolean).join(" · ") || "By the Training Manager"],
    c.evaluator_attested_at && ["Responsibilities", `The tester accepted OSHA's evaluator responsibilities ${srecDay(c.evaluator_attested_at)}`],
    ["On file", app ? `Recorded in Agri-Barn${c.submitted_at ? ` ${srecDay(c.submitted_at)}` : ""}` : "Added from a list of cards they already had"],
    named && ["Matched", "By name, since the card has no email"]].filter(Boolean);
}

// Removed, or removed and put back: who, when and why.
const srecRemoved = (r) => !r ? "" : r.revoked === false ? `Removed once, and put back by ${r.changed_by_name || "an owner"} ${srecDay(r.changed_at)}.`
  : r.changed_at ? `Removed by ${r.changed_by_name || "an owner"} ${srecDay(r.changed_at)}: ${r.reason || "no reason kept"}` : "Removed.";

// Where they are between the course and the test, when there's something to say.
function srecTestDue(x, courses, tests) {
  const last = courses.find(c => c.opens);
  if (x.left || !last || tests.some(t => t.tone === "ok" && t.at >= last.at)) return "";
  const day = dateOnly(last.at);
  day.setDate(day.getDate() + SREC_TEST_DAYS);
  const due = srecYmd(day), card = srecCard(tests), open = due >= srecToday();
  // Retaking it with a card that's still good renews it, or doesn't.
  if (card && ["b-current", "b-expiring"].includes(certStatusNow(card)[1])) {
    return `Passed the course again ${srecDate(last.at)}. ${open ? `A driving test by ${srecDate(due)} renews their card.` : `No driving test followed in ${SREC_TEST_DAYS} days, so it didn't renew their card.`}`;
  }
  return open ? `Passed the course ${srecDate(last.at)}. Their driving test has to be done by ${srecDate(due)}.`
    : `Passed the course ${srecDate(last.at)}, and the ${SREC_TEST_DAYS} days for a driving test ran out ${srecDate(due)}. They take the course again first.`;
}

const srecMustHold = (kind, x) => reqKinds[kind].rows.some(r => x.number && r.employee_number ? tsEmployeeNumber(r.employee_number) === x.number
  : !!x.email && srecMail(r.email) === x.email);

// The inspections they did: a line for each machine, then everything they found.
function srecInspected(accounts, inYear) {
  const machines = new Map(), problems = [];
  const theirs = accounts.map(p => srecByAccount.get(p.id)).filter(Boolean);
  const count = (key, name, kind, at, wrong) => {
    const m = machines.get(key) || { name, kind, n: 0, wrong: 0, first: at, last: at };
    m.n++; if (wrong) m.wrong++;
    if (at < m.first) m.first = at;
    if (at > m.last) m.last = at;
    machines.set(key, m);
  };
  const daily = (list, idOf, of, kindOf, gone) => list.filter(r => inYear(dateOnly(r.inspected_on))).forEach(r => {
    const machine = of.find(m => m.id === idOf(r)), name = machine ? machine.name : gone;
    count(idOf(r), name, machine ? kindOf(machine) : "", r.inspected_on, !r.safe);
    if (r.safe) return;
    (r.items || []).filter(i => ((r.answers || {})[i.id] || {}).status === "problem").forEach(i =>
      problems.push({ at: r.inspected_on, name, what: i.label, note: r.answers[i.id].note || "", since: "Kept out of use until it passed" }));
  });
  daily(theirs.flatMap(t => t.crane), r => r.crane_id, ciCranes, c => CI_KINDS[c.kind] || "Crane", "A crane that's been removed");
  daily(theirs.flatMap(t => t.forklift), r => r.forklift_id, fiForklifts, () => "Forklift", "A forklift that's been removed");
  const faults = theirs.flatMap(t => t.faults), wrong = new Set(faults.map(f => f.check_id));
  const vehicle = (id) => { const v = fvVehicles.find(k => k.id === id); return v ? fvName(v) : "A vehicle that's been removed"; };
  theirs.flatMap(t => t.checks).filter(r => inYear(dateOnly(r.checked_on))).forEach(r => count(r.vehicle_id, vehicle(r.vehicle_id), "Vehicle, weekly check", r.checked_on, wrong.has(r.id)));
  faults.filter(f => inYear(dateOnly(f.reported_on))).forEach(f => problems.push({ at: f.reported_on, name: vehicle(f.vehicle_id), what: f.label, note: f.note,
    since: f.fixed_at ? `Fixed ${srecDay(f.fixed_at)}${f.fixed_by_name ? ` by ${f.fixed_by_name}` : ""}${f.fix_note ? `: ${f.fix_note}` : ""}` : "Not fixed yet" }));
  const list = [...machines.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  return { machines: list, problems: srecNewest(problems), n: list.reduce((n, m) => n + m.n, 0) };
}

const SREC_PLAN = { submitted: ["Waiting for review", "no"], changes_requested: ["Sent back for changes", "no"], approved: ["Approved", "ok"] };
function srecPlans(accounts, inYear) {
  return srecNewest(accounts.flatMap(p => (srecByAccount.get(p.id) || { plans: [] }).plans).filter(r => inYear(new Date(r.submitted_at))).map(r => {
    const [word, tone] = SREC_PLAN[r.status] || [r.status, "no"], reviewer = r.status !== "submitted" && people.find(p => p.id === r.reviewed_by);
    return { at: r.submitted_at, title: lpSummary(r), tone,
      about: [r.lift_date && `Lift on ${srecDate(r.lift_date)}`, CI_KINDS[r.crane_type], r.load_description, r.percent_capacity && `${Math.round(r.percent_capacity)}% of capacity`].filter(Boolean).join(" · "),
      result: [word, r.status !== "submitted" && r.reviewed_at && srecDay(r.reviewed_at), reviewer && reviewer.full_name].filter(Boolean).join(" · ") };
  }));
}

// Everything above for one person: srecPerson()'s x, and the year picked.
function srecMore(x, accounts, mails, book) {
  const inYear = (date) => srec.year === "all" || String(date.getFullYear()) === srec.year;
  const picked = (list) => list.filter(r => r.at ? inYear(dateOnly(String(r.at).slice(0, 10))) : srec.year === "all");
  const all = srecCourses(x, accounts, book.more), tests = srecTests(x, mails, book.more), about = (k) => picked(all.filter(c => c.about === k));
  const forklift = companyHas("forklift_certification"), crane = companyHas("crane_qualification");
  const pulled = crane && x.roster ? craneOverrides.get(x.roster.person_key) : null;
  return {
    forklift: !forklift ? null : { courses: about("forklift"), tests: picked(tests), due: srecTestDue(x, all, tests), must: srecMustHold("forklift", x),
      removed: [...new Set(tests.map(t => t.c.match_key))].map(k => srecRemoved(forkliftRemovals[k])).filter(Boolean) },
    crane: !crane ? null : { courses: about("crane"), must: srecMustHold("crane", x), removed: pulled ? [srecRemoved(pulled)] : [] },
    courses: about("safety"),
    plans: srecPlans(accounts, inYear),
    inspected: srecInspected(accounts, inYear),
    gave: !forklift ? [] : picked(srecNewest(accounts.flatMap(p => book.more.cards.gave.get(p.id) || [])
      .map(c => ({ at: c.evaluation_date || "", who: c.operator_name || c.email || "Someone", classes: srecClasses(c), ...srecResult(c) })))),
    held: srecHeld(x, srecCard(tests), all)
  };
}

// The certificates: those worked out, then each one they added, with who issued it.
function srecHeld(x, card, courses) {
  const mine = lcHeld(x), rigged = courses.find(c => c.about === "crane");
  // A card is issued by whoever gave the test, on the day; crane & rigging comes from the course.
  const from = { forklift: card && srecResult(card).tone === "ok" && [srecDate(card.evaluation_date), card.evaluator_name], crane: rigged && [srecDate(rigged.at), `Course: ${rigged.title}`] };
  return x.certs.flatMap(c => {
    const added = mine.filter(m => m.kind === c.id);
    if (!CERT_KINDS.some(k => k.id === c.id) || !added.length) {
      // The ones not everyone needs are left out when there's none.
      return c.cell.tone === "none" && !SREC_ALWAYS.includes(c.id) ? [] : [{ name: c.name, issued: (from[c.id] || [])[0] || "", by: (from[c.id] || [])[1] || "", cell: c.cell }];
    }
    return added.map(m => ({ name: c.name, detail: m.name && m.name !== c.name ? m.name : "", issued: srecDate(m.issued_on), id: m.photo_path ? m.id : "",
      by: [m.issued_by, m.number && `No. ${m.number}`].filter(Boolean).join(" · "), cell: lcDated(m.expires_on, LC_SOON_DAYS) }));
  });
}

// ---- on screen --------------------------------------------------------------------------------

const SREC_TONE = { ok: "srec-ok", no: "srec-no", warn: "srec-no", wait: "srec-no", bad: "srec-bad", none: "srec-none" };
// heads: words. rows: cells of [html, class].
const srecTable = (heads, rows) => `<table class="lc-table"><thead><tr>${heads.map(h => `<th>${h}</th>`).join("")}</tr></thead>
  <tbody>${rows.map(cells => `<tr>${cells.map(([html, cls]) => `<td${cls ? ` class="${cls}"` : ""}>${html}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const srecTwo = (title, about) => `<b>${esc(title)}</b>${about ? `<small>${esc(about)}</small>` : ""}`;
const srecNote = (text, cls = "") => `<p class="srec-line${cls}">${esc(text)}</p>`;
const srecCourseTone = (r) => !r.done ? "srec-no" : r.until && srecYmd(r.until) < srecToday() ? "srec-bad" : "srec-ok";
const srecUntil = (r) => r.until ? `${srecYmd(r.until) < srecToday() ? "Ran out" : "Good until"} ${srecDay(r.until)}` : "";
const srecCourseResult = (r) => [r.word, r.mark].filter(Boolean).join(", ");
const srecCourseTable = (rows) => srecTable(["Date", "Course", "Result"], rows.map(r => [[esc(srecDate(r.at)), "srec-small"], [srecTwo(r.title, r.how)],
  [esc([srecCourseResult(r), srecUntil(r)].filter(Boolean).join(" · ")), srecCourseTone(r)]]));

function srecTestHtml(t, open) {
  const several = new Set(t.parts.map(p => p.section)).size > 1;
  return `<details class="srec-test"${open ? " open" : ""}><summary><span><b>${esc(t.c.source === "app" ? "Driving test" : "Certification card")}${t.at ? ` · ${esc(srecDate(t.at))}` : ""}</b>
      <small>${esc([srecClasses(t.c), t.parts.length && `${t.met} of ${t.parts.length} met`, t.until].filter(Boolean).join(" · "))}</small></span><em class="${SREC_TONE[t.tone]}">${esc(t.word)}</em></summary>
    <dl class="insp-answers">${srecTestFacts(t).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
    ${t.parts.length ? srecTable(["Question", "Result"], t.parts.map(p => [[srecTwo(p.label, [several && p.section, p.note].filter(Boolean).join(" · "))],
      [p.met ? "Met" : "Not met", p.met ? "srec-ok" : "srec-bad"]])) : ""}
    <button type="button" class="ghost" data-eval-pdf="${esc(t.c.id)}">${icon("doc", 15)}This test's PDF</button></details>`;
}

// Every part of a person's record beside the briefs and reports, in order:
// its title, how much there is, its stripe, what's in it ("" when there's nothing), and what to say then.
const srecWhenNone = (what) => `No ${what} ${srec.year === "all" ? "on file" : `in ${srec.year}`}.`;
function srecMoreParts(x, open) {
  const m = x.more, f = m.forklift, c = m.crane, i = m.inspected;
  return [
    { title: "Certifications", count: "As of today", colour: "teal", none: "No certifications.", html: srecTable(["Certification", "Issued", "By", "Today"], m.held.map(h =>
      [[srecTwo(h.name, h.detail) + (h.id ? `<button type="button" class="lc-pic" data-lc-photo="${esc(h.id)}">${icon("camera", 13)}Card</button>` : "")],
        [esc(h.issued || "—"), h.issued ? "srec-small" : "srec-small srec-bare"], [esc(h.by || "—"), h.by ? "" : "srec-bare"], [esc(srecCertText(h.cell)), SREC_TONE[h.cell.tone] || "srec-none"]])) },
    f && { title: "Forklift certification", count: f.tests.length ? srecCount(f.tests.length, "driving test or card", "driving tests and cards") : "", colour: "amber", none: srecWhenNone("forklift course or driving test"),
      html: [f.must && srecNote("On the list of people who have to be certified."), ...f.removed.map(r => srecNote(r, " bad")), f.due && srecNote(f.due, " warn"),
        // With nothing to say but this, the part's own "none" line says it.
        (f.must || f.removed.length || f.due) && !f.courses.length && !f.tests.length && srecNote(srecWhenNone("forklift course or driving test")),
        f.courses.length && `<h4>The course</h4>${srecCourseTable(f.courses)}`,
        f.tests.length && `<h4>Driving tests and cards</h4>${f.tests.map((t, n) => srecTestHtml(t, open && !n)).join("")}`].filter(Boolean).join("") },
    c && { title: "Crane & rigging", count: c.courses.length ? srecCount(c.courses.length, "course") : "", colour: "steel", none: srecWhenNone("crane & rigging course"),
      html: [c.must && srecNote("On the list of people who have to be qualified."), ...c.removed.map(r => srecNote(r, " bad")),
        (c.must || c.removed.length) && !c.courses.length && srecNote(srecWhenNone("crane & rigging course")),
        c.courses.length && srecCourseTable(c.courses)].filter(Boolean).join("") },
    { title: "Other safety training", count: srecCount(m.courses.filter(r => r.done).length, "course completed", "courses completed"), colour: "violet", none: srecWhenNone("other safety courses"),
      html: m.courses.length ? srecCourseTable(m.courses) : "" },
    { title: "Lift plans", count: srecCount(m.plans.length, "plan"), colour: "steel", none: srecWhenNone("lift plans"), html: m.plans.length ? srecTable(["Sent", "Lift plan", "Review"],
      m.plans.map(p => [[esc(srecDay(p.at)), "srec-small"], [srecTwo(p.title, p.about)], [esc(p.result), SREC_TONE[p.tone]]])) : "" },
    { title: "Inspections they did", count: srecCount(i.n, "inspection"), colour: "teal", none: srecWhenNone("crane, forklift or vehicle inspections"),
      html: i.n || i.problems.length ? srecTable(["Machine", "Inspections", "First and last", "With a problem"], i.machines.map(k => [[srecTwo(k.name, k.kind)], [String(k.n)],
        [esc(k.first === k.last ? srecDate(k.first) : `${srecDate(k.first)} to ${srecDate(k.last)}`), "srec-small"], [k.wrong ? String(k.wrong) : "None", k.wrong ? "srec-no" : "srec-none"]]))
        + (i.problems.length ? `<h4>What they found</h4>${srecTable(["Date", "Problem", "Since"], i.problems.map(p =>
          [[esc(srecDate(p.at)), "srec-small"], [srecTwo(`${p.name}: ${p.what}`, p.note)], [esc(p.since), p.since === "Not fixed yet" ? "srec-no" : ""]]))}` : "") : "" },
    f && { title: "Driving tests they gave", count: srecCount(m.gave.length, "test"), colour: "amber", none: srecWhenNone("driving tests given"), html: m.gave.length ? srecTable(["Tested", "Who", "Result"],
      m.gave.map(g => [[esc(srecDate(g.at)), "srec-small"], [srecTwo(g.who, g.classes)], [esc(g.word), SREC_TONE[g.tone]]])) : "" }
  ].filter(Boolean);
}

// ---- in the PDF -------------------------------------------------------------------------------

const srecPdfTone = (text) => /^(Not passed|Not met|Not certified|Expire|Removed|Turned down|Not fixed|Started|Sent back|Waiting)|Ran out|days? left/.test(text) ? "warn"
  : /^(Passed|Met|Completed|Approved|Card on file|Good until|Fixed|Until|Qualified|Certified|Holds|Since)/.test(text) ? "ok" : text === "None" ? "muted" : null;
const srecPdfLast = (row, i) => i === row.length - 1 ? srecPdfTone(row[i]) : null;
const srecLinesOf = (...list) => list.filter(Boolean).join("\n");

// One person's, in full and in the page's order, with every test's questions.
// `own` draws the briefs and reports where they go.
function srecPdfMore(pdf, x, own) {
  const m = x.more, f = m.forklift, c = m.crane, i = m.inspected, w = pdf.width;
  const list = (cols, rows, empty) => pdf.table(cols, rows, { bold: 1, empty, color: srecPdfLast });
  const four = (first, what, about, last) => [[first, 74], [what, 168], [about, w - 382], [last, 140]];
  const courses = (rows, empty) => list(four("Date", "Course", "How", "Result"), rows.map(r => [srecDate(r.at), r.title, r.how, srecLinesOf(srecCourseResult(r), srecUntil(r))]), empty);
  pdf.section("Certifications", "As of the day this was prepared.", "teal");
  pdf.table([["Certification", 140], ["Issued", 80], ["By", w - 370], ["Status", 150]], m.held.map(h => [h.name, h.issued || "-", srecLinesOf(h.by, h.detail) || "-", srecCertText(h.cell)]),
    { bold: 0, color: srecPdfLast });
  if (f) {
    pdf.section("Forklift certification", [f.must && "On the list of people who have to be certified.", ...f.removed, f.due].filter(Boolean).join(" "), "amber");
    courses(f.courses, srecWhenNone("forklift course"));
    list(four("Tested", "Driving test or card", "By", "Result"), f.tests.map(t => [srecDate(t.at) || "-", srecClasses(t.c) || "No truck types recorded",
      t.c.evaluator_name || "Not recorded", srecLinesOf(t.word, t.until)]), srecWhenNone("driving test or card"));
    f.tests.filter(t => t.c.source === "app" || t.parts.length).forEach(t => {
      pdf.keep(150);   // a test's heading stays with its first questions
      pdf.section(`Driving test, ${srecDate(t.at) || "no date"}`, srecTestFacts(t).map(([k, v]) => `${k}: ${v}`).join(".  "), t.tone === "ok" ? "green" : "red");
      if (t.parts.length) pdf.table([["Question", w - 80], ["Result", 80]], t.parts.map(p => [srecLinesOf(p.label, p.note && `Note: ${p.note}`), p.met ? "Met" : "Not met"]), { color: srecPdfLast });
    });
  }
  if (c) {
    pdf.section("Crane & rigging", [c.must && "On the list of people who have to be qualified.", ...c.removed].filter(Boolean).join(" "), "steel");
    courses(c.courses, srecWhenNone("crane & rigging course"));
  }
  pdf.section("Other safety training", "", "violet");
  courses(m.courses, srecWhenNone("other safety courses"));
  own();
  pdf.section("Lift plans", "", "steel");
  list(four("Sent", "Lift plan", "About", "Review"), m.plans.map(p => [srecDay(p.at), p.title, p.about, p.result]), srecWhenNone("lift plans"));
  pdf.section("Inspections they did", i.n ? `${srecCount(i.n, "inspection")} of cranes, forklifts and vehicles.` : "", "teal");
  pdf.table([["Machine", 140], ["Kind", w - 460], ["Inspections", 76, "r"], ["First and last", 160], ["With a problem", 84, "r"]], i.machines.map(k => [k.name, k.kind || "-", String(k.n),
    k.first === k.last ? srecDate(k.first) : `${srecDate(k.first)} to ${srecDate(k.last)}`, k.wrong ? String(k.wrong) : "None"]), { bold: 0, empty: srecWhenNone("inspections") });
  if (i.problems.length) list(four("Date", "What they found", "Their note", "Since"), i.problems.map(p => [srecDate(p.at), `${p.name}: ${p.what}`, p.note || "-", p.since]));
  if (f) {
    pdf.section("Driving tests they gave", "", "amber");
    list(four("Tested", "Who", "Truck types", "Result"), m.gave.map(g => [srecDate(g.at) || "-", g.who, g.classes || "-", g.word]), srecWhenNone("driving tests given"));
  }
}

// The same as rows of a location's PDF: { at, row: [record, what, status] }.
// A driving test says which questions weren't met; a person's own PDF has every one.
function srecMoreLines(x) {
  const m = x.more, course = (kind) => (r) => ({ at: r.at, row: [kind, srecLinesOf(r.title, r.how), srecLinesOf([`${r.word}${/finished$/.test(r.word) ? "" : ` ${srecDate(r.at)}`}`, r.mark].filter(Boolean).join(", "), srecUntil(r))] });
  return [
    ...(m.forklift ? m.forklift.courses.map(course("Forklift course")) : []),
    ...(m.forklift ? m.forklift.tests.map(t => ({ at: t.at, row: [t.c.source === "app" ? "Driving test" : "Forklift card", srecLinesOf(srecClasses(t.c) || "No truck types recorded",
      `By ${t.c.evaluator_name || "someone not recorded"}${t.parts.length ? `, ${t.met} of ${t.parts.length} questions met` : ""}`, ...t.missed.map(p => `Not met: ${p.label}${p.note ? ` (${p.note})` : ""}`)),
      srecLinesOf(`${t.word}${t.at ? ` ${srecDate(t.at)}` : ""}`, t.until)] })) : []),
    ...(m.crane ? m.crane.courses.map(course("Crane course")) : []),
    ...m.courses.map(course("Safety course")),
    ...m.plans.map(p => ({ at: String(p.at).slice(0, 10), row: ["Lift plan", srecLinesOf(p.title, p.about), srecLinesOf(p.result, `Sent ${srecDay(p.at)}`)] })),
    ...m.inspected.machines.map(k => ({ at: k.last, row: ["Inspections", srecLinesOf(k.name, `${srecCount(k.n, "inspection")}, ${k.first === k.last ? srecDate(k.first) : `${srecDate(k.first)} to ${srecDate(k.last)}`}`),
      k.wrong ? `${k.wrong} with a problem` : "No problems"] })),
    ...m.inspected.problems.map(p => ({ at: p.at, row: ["Problem found", srecLinesOf(`${p.name}: ${p.what}`, p.note), srecLinesOf(`Found ${srecDate(p.at)}`, p.since)] })),
    ...m.gave.map(g => ({ at: g.at, row: ["Gave a test", srecLinesOf(g.who, g.classes), `${g.word}${g.at ? ` ${srecDate(g.at)}` : ""}`] }))
  ];
}
// What was removed or is due, for the line under their name.
const srecMoreNotes = (x) => [...(x.more.forklift ? [...x.more.forklift.removed.map(r => `Forklift: ${r}`), x.more.forklift.due] : []), ...(x.more.crane ? x.more.crane.removed.map(r => `Crane: ${r}`) : [])].filter(Boolean);
