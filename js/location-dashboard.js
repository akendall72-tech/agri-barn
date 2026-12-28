// The Location Dashboard
//
// One location at a glance for its admins and owners: To do first, then the
// vehicles kept there, the yearly crane and rigging inspections, upcoming classes, on-boarding, the Safety Brief and
// Safety Reports, the technician dealer metric, EPA 609, forklift cards and
// crane qualifications (each with the required operators). Who holds which certification is its own tab, in
// location-certifications.js.

// ---- the Location dashboard ------------------------------------------------------
//
// One location at a glance, for the people who look after it: what needs doing,
// the AGCO dealer metric, EPA 609, forklift cards, crane qualifications and
// upcoming classes, for the people there. An admin sees their own location and
// any they're covering (0099) and switches between them; an owner can look at
// any. The database has already limited what's loaded to what this person may
// see, so this only sorts it by location.
let lxLocation = null;
// The month the Safety Brief and Reports panel shows, filled in on first draw:
// sxMonthKey is in safety-dashboard.js, which loads after this file.
let lxSafetyMonth = null;
// Which vehicles the Fleet panel lists: a tile's (check, overdue, soon, tires),
// "all", or none, as it opens.
let lxFleetShow = null;
// The drop-downs that are open, so ticking a plan or a tile's redraw keeps them.
const lxOpen = new Set();

function lxChoices() {
  if (!isAdmin()) return [];
  return isOwner() ? allLocations.filter(l => l.is_active !== false).map(l => l.id)
    : myLocations().filter(id => locations[id]);
}
function lxCurrent() {
  const choices = lxChoices();
  if (!choices.includes(lxLocation)) {
    lxLocation = choices.includes(profile && profile.location_id) ? profile.location_id : choices[0] || null;
  }
  return lxLocation;
}
function lxName(id = lxCurrent()) { return (id && locations[id]) || "Location"; }
function isLocationAdmin() { return lxChoices().length > 0; }

function showLocation() {
  viewShown = null; screenTouched = false;
  if (!isLocationAdmin()) return showHome();
  $("home").classList.add("hidden");
  $("view").classList.add("hidden");
  $("admin").classList.remove("hidden");
  setMode("location");
  document.body.dataset.page = "location";
  safely(renderLocationOverview, renderLocationCerts, renderLocationSlips, renderLocationPrograms, renderLocationOnboarding);
  document.querySelector('#locationNav [data-tab="locationoverview"]').click();
  window.scrollTo(0, 0);
}

// The locations to switch between, under the Overview: an admin's own and the
// ones they cover, or every location for an owner.
function renderLocationNav() {
  const box = $("locationPicks");
  if (!box) return;
  const choices = lxChoices(), here = lxCurrent();
  box.innerHTML = choices.length > 1 ? `<div class="nav-group">${isOwner() ? "Locations" : "Your locations"}</div>`
    + choices.map(id => `<button type="button" class="nav-item${id === here ? " active" : ""}" data-lx-location="${esc(id)}"
        aria-current="${id === here}">${icon("building", 18)}<span>${esc(lxName(id))}${
          !isOwner() && id !== (profile && profile.location_id) ? ` <small class="note">covering</small>` : ""}</span></button>`).join("")
    : "";
}

$("admin").addEventListener("change", (event) => {
  if (event.target.id === "lxSafetyMonth") { lxSafetyMonth = event.target.value; renderLocationOverview(); }
});
$("admin").addEventListener("click", (event) => {
  const vehicle = event.target.closest("[data-lx-fleet]");
  if (vehicle) { openFleetId = vehicle.dataset.lxFleet; fvPanel = null; showView("fleetvehicle"); }
  const some = event.target.closest("[data-lx-vehicles]");
  if (some) {
    const pick = some.dataset.lxVehicles;
    lxFleetShow = lxFleetShow === pick ? null : pick;
    renderLocationOverview();
    const again = document.querySelector(`#lxOverview [data-lx-vehicles="${pick}"]`);
    if (again) again.focus({ preventScroll: true });
  }
});
// A drop-down opening or closing doesn't bubble, so it's caught on the way down.
$("admin").addEventListener("toggle", (event) => {
  const key = event.target.dataset && event.target.dataset.lxDrop;
  if (key) event.target.open ? lxOpen.add(key) : lxOpen.delete(key);
}, true);

document.addEventListener("click", (event) => {
  const pick = event.target.closest("[data-lx-location]");
  if (!pick) return;
  lxLocation = pick.dataset.lxLocation;
  lxFleetShow = null; lxOpen.clear();
  setMode("location");
  safely(renderLocationOverview, renderLocationCerts, renderLocationSlips, renderLocationPrograms, renderLocationOnboarding);
  $("adminTitle").textContent = `${lxName()} Dashboard`;
  window.scrollTo(0, 0);
});

// Everything the dashboard shows for one location, worked out once: the page
// draws it, and the PDF report prints it.
function lxFigures(loc) {
  const name = lxName(loc);
  // A store's name finds its location with storeLocation (0132), old names included.
  const here = (store) => storeLocation(store) === loc;
  const byName = (a, b) => a.name.localeCompare(b.name);
  const today = new Date(new Date().toDateString()), DAY = 86400000;
  const short = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  // Who's here: on the People list at this location, and with an account here.
  const roster = tsPeople.filter(r => here(r.store));
  const accounts = people.filter(p => p.location_id === loc && !p.deactivated_at);
  const emails = new Set([...roster.map(r => r.email), ...accounts.map(p => p.email)]
    .map(e => String(e || "").trim().toLowerCase()).filter(Boolean));
  const nameKeys = new Set([...roster.map(r => tsNameKey(r.first_name, r.last_name)),
    ...accounts.map(p => tsNameKey(p.full_name || "", ""))].filter(Boolean));
  // A forklift card carries an email, or for an old one only a name.
  const atLocation = (email, who) => {
    const e = String(email || "").trim().toLowerCase();
    return e ? emails.has(e) : nameKeys.has(tsNameKey(who || "", ""));
  };

  // The AGCO dealer metric, for this location's technicians.
  const m = tsModel(roster);
  const goal = tsGoalPercent(), need = tsRequiredHours();
  const shortBy = (t) => Math.max(0, t.required - (t.hours || 0));
  const notMet = m.techs.filter(t => !t.met).sort((a, b) => shortBy(a) - shortBy(b) || byName(a, b));
  const met = m.techs.filter(t => t.met).sort((a, b) => (b.hours || 0) - (a.hours || 0) || byName(a, b));
  // Close, and not already registered for classes that get them there (0152).
  const close = notMet.filter(t => t.hours !== null && shortBy(t) <= 8 && !tsByRegistration(t));
  const no609 = m.techs.filter(t => !t.epa609).sort(byName);
  const metGoal = m.techs.length && m.pct >= tsGoal();

  // Forklift cards: each person's newest, as the Safety dashboard counts them.
  const cards = certsPerPerson().filter(r => atLocation(r.email, r.operator_name))
    .map(r => ({ r, st: certStatusNow(r), name: r.operator_name || r.email || "Someone" }));
  const fkDays = (r) => Math.round((new Date(r.expiration_date) - new Date()) / DAY);
  const fk = {
    certified: cards.filter(x => x.st[1] === "b-current"),
    expiring: cards.filter(x => x.st[1] === "b-expiring").sort((a, b) => String(a.r.expiration_date).localeCompare(String(b.r.expiration_date))),
    expired: cards.filter(x => x.st[0] === "Expired"),
    removed: cards.filter(x => x.st[0] === "Removed")
  };
  const testsDue = evalPeople.filter(p => atLocation(p.email, p.name));
  // The Safety Manager's required operators here, forklift (0100) and crane
  // (0102), the ones who don't hold it first.
  const requiredHere = (kind) => reqKinds[kind].rows.filter(r => here(reqStoreOf(r)))
    .map(r => ({ r, st: reqKinds[kind].status(r), name: reqName(r) }))
    .sort((a, b) => (a.st.met - b.st.met) || a.name.localeCompare(b.name));
  const required = requiredHere("forklift"), reqNot = required.filter(x => !x.st.met);
  const craneRequired = requiredHere("crane"), craneReqNot = craneRequired.filter(x => !x.st.met);

  // The Safety Brief and Safety Reports, for everyone with an account here by
  // the month's end. A report is only a count (0101): who sent one is kept
  // from everyone but the Safety Manager, and what it says from the admin.
  // What the company uses (0176): a feature switched off has no tiles, panels or to-dos here.
  const has = { fork: companyHas("forklift_certification"), crane: companyHas("crane_qualification"),
    desk: companyHas("safety_desk"), reports: companyHas("safety_reports") };
  const sKey = lxSafetyMonth || (lxSafetyMonth = sxMonthKey()), thisMonth = sKey === sxMonthKey();
  const sBrief = safetyBriefs.find(b => b.is_published && String(b.month).slice(0, 7) === sKey) || null;
  const sRows = sxPeopleIn(sKey).filter(p => p.location_id === loc).map(p => {
    const res = sBrief ? briefResult(sBrief, p.id) : null;
    return { p, name: p.full_name || p.email || "No name yet",
      brief: !sBrief ? null : res && res.passed_at ? "passed" : res && res.tries ? "failed" : res ? "started" : "none",
      reports: srCounts ? ((srCounts.find(c => c.person_id === p.id && c.month === sKey) || {}).reports || 0) : null };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const briefPassed = sRows.filter(x => x.brief === "passed").length;
  const reportSent = sRows.filter(x => x.reports > 0).length;
  const needsBrief = has.desk && sBrief ? sRows.filter(x => x.brief !== "passed") : [];
  const needsReport = has.reports && srCounts ? sRows.filter(x => !x.reports) : [];
  const sMissing = sRows.filter(x => needsBrief.includes(x) || needsReport.includes(x));

  // Crane qualifications, from the course on Training Status.
  const crane = roster.map(r => ({ r, st: craneStatus(r), name: `${r.first_name} ${r.last_name}`.trim() }))
    .filter(x => x.st.kind !== "none");
  const soon = (d) => d && (d - today) / DAY <= 60;
  const cr = {
    qualified: crane.filter(x => x.st.kind === "qualified" && !soon(x.st.expires)),
    expiring: crane.filter(x => x.st.kind === "qualified" && soon(x.st.expires)).sort((a, b) => a.st.expires - b.st.expires),
    expired: crane.filter(x => x.st.kind === "expired"),
    removed: crane.filter(x => x.st.kind === "removed")
  };
  const techsNoCrane = roster.filter(r => r.is_technician && craneStatus(r).kind === "none");

  // DOT Medical Card, Welding, CPR and First Aid, the four people add for
  // themselves (0130): who's here, and what's run out or about to.
  const lc = lcFigures(loc);

  // Upcoming classes with someone from here on the roster.
  const internal = trainingReports.internal && trainingReports.internal.data;
  const todayKey = osrToday();
  const classes = internal ? (internal.classes || []).filter(c => (c.endDate || c.startDate || "9999") >= todayKey)
    .map(c => ({ c, who: (c.roster || []).filter(p => here(p.storeName)) })).filter(x => x.who.length)
    .sort((a, b) => (a.c.startDate || "9999").localeCompare(b.c.startDate || "9999") || a.c.title.localeCompare(b.c.title)) : [];

  // Waiting on this location's admin.
  const plansWaiting = plans.filter(p => p.status === "submitted" && p.location_id === loc);
  const inspTodo = inspections.filter(r => r.location_id === loc && !r.post_submitted_at
    && (inspForms.find(f => f.id === r.form_id) || {}).has_after_class);

  // The vehicles kept here (0111), the most pressing first: service or
  // equipment overdue, bald tires or something a weekly check found that
  // isn't fixed yet (0186), then coming due or worn, then the ones with no
  // service logged yet.
  const fleet = fvLoaded ? fvActive().filter(v => v.location_id === loc).map(v => {
    const due = fvDue(v), flagged = fvOpen(v);
    const gear = fvGearOn(v).map(e => ({ e, due: fvGearDue(e) })).filter(g => g.due && (g.due.level === "soon" || g.due.level === "overdue"));
    const rank = due.level === "overdue" || v.tire_condition === "replace" || flagged.length || gear.some(g => g.due.level === "overdue") ? 0
      : due.level === "soon" || v.tire_condition === "worn" || gear.length ? 1 : due.level === "unknown" ? 2 : 3;
    return { v, due, gear, rank, flagged, checked: fvCheckedThisWeek(v) };
  }).sort((a, b) => a.rank - b.rank || b.due.used - a.due.used
    || String(a.v.fleet_number).localeCompare(String(b.v.fleet_number), "en", { numeric: true })) : [];
  const fleetOverdue = fleet.filter(x => x.due.level === "overdue"), fleetSoon = fleet.filter(x => x.due.level === "soon");
  const gearOverdue = fleet.flatMap(x => x.gear.filter(g => g.due.level === "overdue").map(g => ({ ...g, v: x.v })));
  const tiresOut = fleet.filter(x => x.v.tire_condition === "replace"), tiresWorn = fleet.filter(x => x.v.tire_condition === "worn");
  const fleetChecked = fleet.filter(x => x.checked).length, fleetFlagged = fleet.filter(x => x.flagged.length);
  const fleetYear = fvToday().slice(0, 4), fleetIds = new Set(fleet.map(x => x.v.id));
  const spent = fvServices.filter(s => fleetIds.has(s.vehicle_id) && String(s.done_on).startsWith(fleetYear) && s.cost != null)
    .reduce((total, s) => total + Number(s.cost), 0);
  const fleetTone = fleetOverdue.length || tiresOut.length || gearOverdue.length || fleetFlagged.length ? "red"
    : fleetSoon.length || tiresWorn.length || fleet.some(x => x.gear.length) ? "amber" : "teal";

  // The daily inspections here (0119, 0171): what's out of service, and what
  // hasn't had today's inspection yet, on a weekday.
  const dailyTodo = (kind, list, go) => {
    const out = list.filter(x => x.state === "problem" || x.state === "out"), due = list.filter(x => x.state === "due");
    return [
      out.length && { n: out.length, tone: "red", text: `${kind}${out.length === 1 ? " is" : "s are"} out of service`,
        items: out.map(x => `${x.name} · ${x.failed.map(i => i.label).join(", ") || "failed its inspection"}`), go },
      due.length && { n: due.length, tone: "amber", text: `${kind}${due.length === 1 ? " hasn't" : "s haven't"} had today's inspection`,
        items: due.map(x => x.name), go }];
  };
  const liftsHere = fiActive().filter(f => f.location_id === loc)
    .map(f => ({ name: `${f.name} · ${fiClass(f.truck_class)}`, state: fiState(f), failed: fiFailed(fiLast(f)) }));
  const cranesHere = ciActive().filter(c => c.location_id === loc)
    .map(c => ({ name: c.name, state: ciState(c), failed: ciFailed(ciLast(c)) }));
  // The outside company's yearly inspections (0204), of each crane and the
  // rigging hardware: none where there's no crane.
  const yearly = cyAt(loc);

  const todo = [
    ...dailyTodo("forklift", liftsHere, ["forklift", "Forklift Center"]),
    ...dailyTodo("crane", cranesHere, ["rigging", "Crane Center"]),
    ...cyTodo(yearly),
    has.fork && reqNot.length && { n: reqNot.length, tone: "red", text: `required forklift ${reqNot.length === 1 ? "operator isn't" : "operators aren't"} certified`,
      items: reqNot.map(x => `${x.name} · ${x.st.label}${x.r.note ? ` · ${x.r.note}` : ""}`) },
    has.crane && craneReqNot.length && { n: craneReqNot.length, tone: "red", text: `required crane ${craneReqNot.length === 1 ? "operator isn't" : "operators aren't"} qualified`,
      items: craneReqNot.map(x => `${x.name} · ${x.st.label}${x.r.note ? ` · ${x.r.note}` : ""}`) },
    plansWaiting.length && { n: plansWaiting.length, tone: "red", text: `${plansWaiting.length === 1 ? "lift plan" : "lift plans"} waiting for approval`,
      items: plansWaiting.map(p => `${p.created_by_name || "Someone"}: ${firstLine(p.job_description) || "Untitled lift"}`), go: ["rigging", "Crane Center"] },
    inspTodo.length && { n: inspTodo.length, tone: "amber", text: `${inspTodo.length === 1 ? "inspection" : "inspections"} with the after-class part to finish`,
      items: inspTodo.map(r => `${(inspForms.find(f => f.id === r.form_id) || {}).name || "Inspection"} · ${r.created_by_name || ""}`), go: ["inspection", "Inspection Center"] },
    fleetOverdue.length && { n: fleetOverdue.length, tone: "red", text: `${fleetOverdue.length === 1 ? "vehicle is" : "vehicles are"} overdue for service`,
      items: fleetOverdue.map(x => `${fvName(x.v)} · ${fvDueText(x.due, fvUnit(x.v))} · ${x.v.driver_name || "No driver"}`), go: ["fleet", "Fleet Center"] },
    fleetFlagged.length && { n: fleetFlagged.length, tone: "red", text: `${fleetFlagged.length === 1 ? "vehicle has" : "vehicles have"} something a weekly check found to fix`,
      items: fleetFlagged.map(x => ({ fleet: x.v.id, text: `${fvName(x.v)} · ${x.flagged.map(f => f.note ? `${f.label}: ${f.note}` : f.label).join("; ")}` })),
      go: ["fleet", "Fleet Center"] },
    tiresOut.length && { n: tiresOut.length, tone: "red", text: `${tiresOut.length === 1 ? "vehicle needs" : "vehicles need"} new tires`,
      items: tiresOut.map(x => `${fvName(x.v)}${x.v.tread_32nds != null ? ` · ${x.v.tread_32nds}/32"` : ""} · ${x.v.driver_name || "No driver"}`), go: ["fleet", "Fleet Center"] },
    gearOverdue.length && { n: gearOverdue.length, tone: "amber", text: `${gearOverdue.length === 1 ? "piece" : "pieces"} of equipment overdue for service`,
      items: gearOverdue.map(g => `${g.e.kind} on ${fvName(g.v)} · ${fvDueText(g.due, "hr")}`), go: ["fleet", "Fleet Center"] },
    no609.length && { n: no609.length, tone: "violet", text: `${no609.length === 1 ? "technician" : "technicians"} without EPA 609`,
      items: no609.map(t => t.name) },
    has.fork && fk.expired.length && { n: fk.expired.length, tone: "red", text: `forklift ${fk.expired.length === 1 ? "card" : "cards"} expired`,
      items: fk.expired.map(x => `${x.name} · expired ${fmtDate(x.r.expiration_date)}`) },
    has.fork && fk.expiring.length && { n: fk.expiring.length, tone: "amber", text: `forklift ${fk.expiring.length === 1 ? "card runs" : "cards run"} out in the next 60 days`,
      items: fk.expiring.map(x => `${x.name} · ${fkDays(x.r)} day${fkDays(x.r) === 1 ? "" : "s"}`) },
    has.fork && testsDue.length && { n: testsDue.length, tone: "slate", text: `forklift driving ${testsDue.length === 1 ? "test" : "tests"} due`,
      items: testsDue.map(p => `${p.name} · by ${p.last_day ? fmtDate(p.last_day) : "the deadline"}`) },
    has.crane && cr.expired.length && { n: cr.expired.length, tone: "red", text: `crane ${cr.expired.length === 1 ? "qualification" : "qualifications"} expired`,
      items: cr.expired.map(x => `${x.name} · expired ${short(x.st.expires)}`) },
    has.crane && cr.expiring.length && { n: cr.expiring.length, tone: "amber", text: `crane ${cr.expiring.length === 1 ? "qualification runs" : "qualifications run"} out in the next 60 days`,
      items: cr.expiring.map(x => `${x.name} · ${short(x.st.expires)}`) },
    lc.expired.length && { n: lc.expired.length, tone: "red", text: `DOT medical, welding, CPR or first aid ${lc.expired.length === 1 ? "card has" : "cards have"} expired`,
      items: lc.expired.map(x => `${x.who} · ${x.kind} · ${x.cell.text.replace(/^Expired/, "expired")}`), tab: ["locationcerts", "Certifications"] },
    lc.expiring.length && { n: lc.expiring.length, tone: "amber", text: `DOT medical, welding, CPR or first aid ${lc.expiring.length === 1 ? "card runs" : "cards run"} out in the next ${LC_SOON_DAYS} days`,
      items: lc.expiring.map(x => `${x.who} · ${x.kind} · ${x.cell.sub}`), tab: ["locationcerts", "Certifications"] },
    close.length && { n: close.length, tone: "teal", text: `${close.length === 1 ? "technician is" : "technicians are"} within 8 hours of ${need}`,
      items: close.map(t => `${t.name} · needs ${shortBy(t)}`) },
    thisMonth && needsBrief.length && { n: needsBrief.length, tone: "ember", text: `${needsBrief.length === 1 ? "person hasn't" : "people haven't"} passed this month's Safety Brief`,
      items: needsBrief.map(x => `${x.name} · ${x.brief === "failed" ? "not passed yet" : x.brief === "started" ? "started" : "not taken"}`) },
    thisMonth && needsReport.length && { n: needsReport.length, tone: "ember", text: `${needsReport.length === 1 ? "person hasn't" : "people haven't"} sent a Safety Report this month`,
      items: needsReport.map(x => x.name) },
    // On-boarding items past their day (0190).
    obTodo(loc)
  ].filter(Boolean);

  // Where this location lands with the plan: everyone met, plus everyone
  // planned (registered for classes that get them there, 0152, or ticked by
  // whoever's looking), against the dealer goal.
  const planned = m.techs.filter(tsPlanned).length;
  const plan = { planned, registered: m.techs.filter(tsByRegistration).length,
    projected: m.techs.length ? (m.metCount + planned) / m.techs.length : 0,
    stillNeeded: Math.max(0, Math.ceil(m.techs.length * goal / 100 - 1e-9) - m.metCount - planned) };

  return {
    plan, has,
    name, today, short, roster, accounts, m, goal, need, shortBy, notMet, met, close, no609, metGoal, cards, fkDays,
    fk, testsDue, required, reqNot, craneRequired, craneReqNot, sKey, thisMonth, sBrief, sRows, briefPassed,
    reportSent, needsBrief, needsReport, sMissing, soon, cr, techsNoCrane, internal, classes, plansWaiting,
    inspTodo, fleet, fleetOverdue, fleetSoon, gearOverdue, tiresOut, tiresWorn, fleetChecked, fleetFlagged, fleetYear, spent,
    fleetTone, lc, yearly, todo
  };
}

function lxPlural(n, one, many = one + "s") { return `${n} ${n === 1 ? one : many}`; }
// How many not there yet are registered for classes that get them there (0152).
const lxRegistered = (people) => people.filter(tsByRegistration).length;

// The lists behind a panel's figures are drop-downs, closed until they're
// wanted: how many, what of, and who. Open ones stay open through a redraw.
const lxDrop = (key, tone, n, text, body) => `<details data-lx-drop="${esc(key)}"${lxOpen.has(key) ? " open" : ""}>
    <summary style="--tone:var(--lit-${tone})"><b>${sxNum(n)}</b><span>${text}</span></summary><div class="lx-drop-body">${body}</div></details>`;
const lxDrops = (...drops) => `<div class="lx-todo lx-drops">${drops.filter(Boolean).join("")}</div>`;

function renderLocationOverview() {
  const box = $("lxOverview");
  if (!box) return;
  renderLocationNav();
  const loc = lxCurrent();
  if (!loc) {
    box.innerHTML = `<div class="card"><p class="note">You aren't the admin of a location yet.</p></div>`;
    return;
  }
  const figures = lxFigures(loc);
  const { name, short, roster, accounts, m, no609, cards, fkDays, fk,
    testsDue, required, reqNot, craneRequired, craneReqNot, sKey, sBrief, sRows, briefPassed, reportSent, sMissing,
    soon, cr, techsNoCrane, internal, classes, lc, todo, has } = figures;
  if (document.body.classList.contains("location-mode")) $("adminTitle").textContent = `${name} Dashboard`;
  const plural = lxPlural;
  const line = (who, sub, note, tone) => `<div class="tx-who-row tx-line"><span class="tx-who-name"><b>${esc(who)}</b>${
    sub ? `<small>${esc(sub)}</small>` : ""}</span><span class="tx-note lx-note-${tone}">${note}</span></div>`;
  const list = (rows) => `<div class="tx-who-list">${rows.join("")}</div>`;
  const clear = (text) => `<p class="sx-empty sx-clear">${icon("checkCircle", 18)} ${text}</p>`;
  const job = (r) => (r.job || "").replace(/^\d+\s*-\s*/, "");
  const noReports = !roster.length;
  const taken = [...cr.expired, ...cr.removed, ...cr.expiring, ...cr.qualified];
  const mail = [...new Set(sMissing.map(x => (x.p.email || "").trim()).filter(e => /@/.test(e)))];
  const safetyRows = (rows) => `<div class="lx-safety">${rows.map(x => `<div class="lx-safety-row">
      <span class="tx-who-name"><b>${esc(x.name)}</b></span>
      ${!has.desk ? "" : `<span class="tx-note lx-note-${x.brief === "passed" ? "ok" : x.brief === null ? "quiet" : x.brief === "none" ? "bad" : "warn"}">${
        x.brief === null ? "No brief" : x.brief === "passed" ? "Brief passed" : x.brief === "failed" ? "Brief not passed yet" : x.brief === "started" ? "Brief started" : "Brief not taken"}</span>`}
      ${!has.reports ? "" : `<span class="tx-note lx-note-${x.reports === null ? "quiet" : x.reports ? "ok" : "bad"}">${
        x.reports === null ? "—" : x.reports ? `${x.reports} report${x.reports === 1 ? "" : "s"}` : "No report"}</span>`}
    </div>`).join("")}</div>`;
  // The Safety Manager's required operators, forklift and crane alike.
  const operators = (key, rows, not, word) => rows.length && lxDrop(key, not.length ? "red" : "green", rows.length,
    `required ${rows.length === 1 ? "operator" : "operators"}, ${not.length ? `${not.length} not ${word}` : `all ${word}`}`,
    list(rows.map(x => line(x.name, x.r.note || "", esc(x.st.label), x.st.tone))));

  box.innerHTML = `<div class="sx lx" style="${lit("slate")}">
    <div class="lx-pdfbar"><span class="lx-count">${plural(roster.length, "person", "people")} on the People list · ${plural(accounts.length, "app account")}</span>
      <span class="msg" role="status"></span>
      <button type="button" data-lx-pdf>${icon("doc", 15)}Export PDF</button></div>

    <div class="sx-grid">
      <section class="sx-panel sx-full" style="${lit(todo.length ? "amber" : "green")}">
        <header><h3>To do</h3><span>${todo.length ? plural(todo.length, "thing") + " to look at" : "All clear"}</span></header>
        ${todo.length ? `<div class="lx-todo">${todo.map(t => `<details data-lx-drop="${esc(t.text)}"${lxOpen.has(t.text) ? " open" : ""}>
            <summary style="--tone:var(--lit-${t.tone})"><b>${sxNum(t.n)}</b><span>${esc(t.text)}</span></summary>
            <ul>${t.items.map(i => typeof i === "string" ? `<li>${esc(i)}</li>`
              : `<li><button type="button" class="lx-todo-open" ${i.yearly ? `data-cy-see="${esc(i.yearly)}"` : `data-lx-fleet="${esc(i.fleet)}"`}>${esc(i.text)} &rsaquo;</button></li>`).join("")}</ul>
            ${t.go ? `<button type="button" class="sx-link" data-view="${t.go[0]}">Open the ${esc(t.go[1])} &rsaquo;</button>` : ""}
            ${t.tab ? `<button type="button" class="sx-link" data-lx-tab="${t.tab[0]}">Open ${esc(t.tab[1])} &rsaquo;</button>` : ""}
          </details>`).join("")}</div>`
          : `<p class="sx-empty sx-clear">${icon("checkCircle", 18)} Nothing waiting at ${esc(name)}: no lift plans to approve, every technician has EPA 609${
            has.fork ? ", every required forklift operator is certified" : ""}${has.crane ? ", every required crane operator is qualified" : ""}, and no vehicle is overdue for service or needs tires.</p>`}
      </section>

      ${lxFleetHtml(figures)}

      ${lxYearlyHtml(figures, loc)}

      <section class="sx-panel sx-full" style="${lit("teal")}">
        <header><h3>Upcoming training</h3><span>${classes.length
          ? `${plural(new Set(classes.flatMap(x => x.who.map(p => p.email || p.name))).size, "person", "people")} enrolled` : ""}</span></header>
        ${classes.length ? lxDrops(lxDrop("classes", "teal", classes.length, `${classes.length === 1 ? "class" : "classes"} coming up${
            classes[0].c.startDate ? `, the first ${esc(osrRange(classes[0].c.startDate, classes[0].c.endDate))}` : ""}`,
          `<div class="lx-classes">${classes.map(({ c, who }) => `<div class="lx-class">
            <b>${esc(c.title)}</b>
            <small>${esc([c.startDate ? osrRange(c.startDate, c.endDate) : "", c.city].filter(Boolean).join(" · "))}</small>
            <span>${esc(who.map(p => p.name || `${p.first} ${p.last}`.trim()).join(", "))}</span></div>`).join("")}</div>`))
          : `<p class="sx-empty">${internal ? `Nobody from ${esc(name)} is enrolled in an upcoming class on the latest Open Seat Report.`
            : "The Open Seat Report hasn't been published yet."}</p>`}
      </section>

      ${obOverviewHtml(loc)}

      ${!has.desk && !has.reports ? "" : `<section class="sx-panel sx-full" style="${lit("ember")}">
        <header><h3>${has.desk && has.reports ? "Safety Brief &amp; Reports" : has.desk ? "Safety Brief" : "Safety Reports"}</h3><span>${esc(sxMonthName(sKey))}</span>
          <select id="lxSafetyMonth" class="tx-store" aria-label="Month">${sxMonthOptions(sKey)}</select></header>
        ${sRows.length ? `<div class="lx-safety-sum">
          ${!has.desk ? "" : `<div><b>${sBrief ? `${briefPassed}<small> of ${sRows.length}</small>` : "—"}</b><span>${sBrief
            ? `passed the ${esc(sxMonthName(sKey))} Safety Brief` : `No Safety Brief was published for ${esc(sxMonthName(sKey))}`}</span></div>`}
          ${!has.reports ? "" : `<div><b>${srCounts ? `${reportSent}<small> of ${sRows.length}</small>` : "—"}</b><span>${srCounts
            ? "sent at least one Safety Report" : "Report counts need migration 0101"}</span></div>`}
        </div>
        ${lxDrops(
          lxDrop("safety-missing", sMissing.length ? "amber" : "green", sMissing.length, "Missing something", sMissing.length
            ? `${mail.length ? `<div class="row sx-who-mail">${bccButtons(mail).html}
                <button type="button" class="ghost" data-sd-copy="${esc(mail.join("; "))}">Copy the addresses</button><span class="msg"></span></div>` : ""}${safetyRows(sMissing)}`
            : clear(`Everyone at ${esc(name)} has ${has.desk && has.reports
              ? "passed the brief and sent a report" : has.desk ? "passed the brief" : "sent a report"} for ${esc(sxMonthName(sKey))}.`)),
          lxDrop("safety-everyone", "slate", sRows.length, "Everyone", safetyRows(sRows)))}
        <p class="sx-sub">Everyone with an app account at ${esc(name)} by the end of the month. Who sent a Safety Report is a count only; what it says stays with the Safety Manager.</p>`
        : `<p class="sx-empty">Nobody at ${esc(name)} has an app account yet.</p>`}
      </section>`}

      ${companyHas("agco") ? lxDealerHtml(figures) : ""}

      <section class="sx-panel" style="${lit("violet")}">
        <header><h3>EPA 609</h3><span>${m.techs.length ? `${m.techs.length - no609.length} of ${m.techs.length} have it` : ""}</span></header>
        ${!m.techs.length ? `<p class="sx-empty">No technicians here.</p>` : !no609.length ? clear("Every technician here has it.")
          : lxDrops(lxDrop("no609", "violet", no609.length, no609.length === 1 ? "still needs it" : "still need it",
            list(no609.map(t => line(t.name, t.job ? t.job.replace(/^\d+\s*-\s*/, "") : "", "needs it", "warn")))))}
      </section>

      ${!has.fork ? "" : `<section class="sx-panel" style="${lit(reqNot.length || fk.expired.length ? "red" : fk.expiring.length ? "amber" : "green")}">
        <header><h3>Forklift cards</h3></header>
        <div class="sx-trio"><div><b>${sxNum(fk.certified.length)}</b><span>Certified</span></div>
          <div class="amber"><b>${sxNum(fk.expiring.length)}</b><span>Expiring</span></div>
          <div class="red"><b>${sxNum(fk.expired.length)}</b><span>Expired</span></div></div>
        ${lxDrops(
          operators("fk-required", required, reqNot, "certified"),
          cards.length && lxDrop("fk-cards", "slate", cards.length, cards.length === 1 ? "person with a card" : "people with a card",
            list([...fk.expired, ...fk.expiring, ...fk.removed, ...fk.certified].map(x =>
              line(x.name, (x.r.truck_classes || []).join(", "),
                x.st[0] === "Expired" ? `expired ${fmtDate(x.r.expiration_date)}`
                : x.st[1] === "b-expiring" ? `${fkDays(x.r)} days left`
                : x.st[1] === "b-current" ? `until ${fmtDate(x.r.expiration_date)}` : esc(x.st[0]).toLowerCase(),
                x.st[1] === "b-current" ? "ok" : x.st[1] === "b-expiring" ? "warn" : "bad")))),
          testsDue.length && lxDrop("fk-tests", "slate", testsDue.length, `due a driving test, online course passed`,
            list(testsDue.map(p => line(p.name, "", p.last_day ? `by ${esc(fmtDate(p.last_day))}` : "due", "warn")))))}
        ${cards.length ? "" : `<p class="sx-empty">Nobody at ${esc(name)} has a forklift card on record.</p>`}
      </section>`}

      ${!has.crane ? "" : `<section class="sx-panel" style="${lit(craneReqNot.length || cr.expired.length ? "red" : cr.expiring.length ? "amber" : "green")}">
        <header><h3>Crane qualifications</h3><span>${esc(craneCourse())}</span></header>
        <div class="sx-trio"><div><b>${sxNum(cr.qualified.length)}</b><span>Qualified</span></div>
          <div class="amber"><b>${sxNum(cr.expiring.length)}</b><span>Expiring</span></div>
          <div class="red"><b>${sxNum(cr.expired.length + cr.removed.length)}</b><span>Expired · removed</span></div></div>
        ${lxDrops(
          operators("cr-required", craneRequired, craneReqNot, "qualified"),
          taken.length && lxDrop("cr-taken", "slate", taken.length, taken.length === 1 ? "person who's taken it" : "people who've taken it",
            list(taken.map(x => line(x.name, job(x.r),
              x.st.kind === "expired" ? `expired ${short(x.st.expires)}` : x.st.kind === "removed" ? "removed"
              : x.st.expires ? `until ${short(x.st.expires)}` : "qualified",
              x.st.kind === "qualified" ? (soon(x.st.expires) ? "warn" : "ok") : "bad")))),
          techsNoCrane.length && lxDrop("cr-not", "slate", techsNoCrane.length, techsNoCrane.length === 1 ? "technician who hasn't" : "technicians who haven't",
            list(techsNoCrane.map(r => line(`${r.first_name} ${r.last_name}`.trim(), job(r), "not taken", "quiet")))))}
        ${taken.length ? "" : `<p class="sx-empty">${noReports ? "Nobody here is on the latest Training Status reports yet." : `Nobody at ${esc(name)} has taken the course.`}</p>`}
      </section>`}

      ${(() => {
        // DOT medical, welding, CPR and first aid at a glance; who has what is
        // its own page (location-certifications.js).
        const holding = lc.rows.filter(x => CERT_KINDS.some(k => x.cells[k.id].tone !== "none")).length;
        return `<section class="sx-panel sx-full" style="${lit(lc.expired.length ? "red" : lc.expiring.length ? "amber" : "slate")}">
          <header><h3>Certifications</h3><span>DOT medical · welding · CPR · first aid</span>
            <button type="button" class="sx-link" data-lx-tab="locationcerts">Who has what &rsaquo;</button></header>
          <div class="lx-certs">
            <div class="sx-trio"><div><b>${sxNum(holding)}</b><span>Hold one</span></div>
              <div class="amber"><b>${sxNum(lc.expiring.length)}</b><span>Expiring</span></div>
              <div class="red"><b>${sxNum(lc.expired.length)}</b><span>Expired</span></div></div>
            <div class="lx-cert-kinds">${CERT_KINDS.map(k => {
              const have = lc.count(k.id), bad = lc.count(k.id, "bad"), warn = lc.count(k.id, "warn");
              return `<div class="lx-cert-${bad ? "bad" : warn ? "warn" : have ? "ok" : "none"}"><b>${sxNum(have)}</b><span>${esc(k.name)}</span>
                <small>${have ? [bad ? `${bad} expired` : "", warn ? `${warn} expiring` : "", !bad && !warn ? "all current" : ""].filter(Boolean).join(" · ") : "nobody yet"}</small></div>`;
            }).join("")}</div>
          </div>
          <div class="lx-certs-foot">
            <p class="sx-sub">Optional: people add their own in the app or on the web page, under HR, My Certifications.
              <b>Who has what</b> lists everyone here with every certification, forklift, crane and EPA 609 included.</p>
            <button type="button" data-lx-tab="locationcerts">Open Certifications</button>
          </div>
        </section>`;
      })()}
    </div>
  </div>`;
}

// The vehicles here. A tile that has any is a button: it lists just those,
// this week's checks first. Everyone's is a drop-down under them.
function lxFleetHtml({ name, fleet, fleetOverdue, fleetSoon, tiresOut, tiresWorn, fleetChecked, fleetYear, spent, fleetTone }) {
  const unchecked = fleet.filter(x => !x.checked), worn = [...tiresOut, ...tiresWorn];
  const groups = { check: [unchecked.length === 1 ? "Needs this week's check" : "Need this week's check", unchecked], overdue: ["Overdue for service", fleetOverdue],
    soon: ["Service coming up", fleetSoon], tires: ["Worn tires", worn], all: ["All vehicles", fleet] };
  // A list that's emptied since it was opened (the last check came in) closes.
  const shown = lxFleetShow && groups[lxFleetShow][1].length ? lxFleetShow : null;
  const tile = (id, tone, none) => {
    const [label, list] = groups[id];
    return list.length
      ? `<button type="button" class="lx-fleet-tile${shown === id ? " on" : ""}" data-lx-vehicles="${id}" aria-expanded="${shown === id}" style="${lit(tone)}">
          <b>${sxNum(list.length)}</b><span>${label}</span><small>${shown === id ? "Hide them" : list.length === 1 ? "See it" : "See them"}</small></button>`
      : `<div class="lx-fleet-tile none" style="${lit("green")}"><b>0</b><span>${label}</span><small>${none}</small></div>`;
  };
  const row = (x) => `<button type="button" class="lx-fleet-row" data-lx-fleet="${esc(x.v.id)}"
      aria-label="${esc(`${fvName(x.v)}: ${FV_LEVEL[x.due.level][0]}, ${fvDueText(x.due, fvUnit(x.v))}`)}">
    ${fvRing(x.due, 44)}
    <span class="lx-fleet-who"><b>${esc(fvNumber(x.v))}</b>${fvNickHtml(x.v)}
      <small>${esc([fvDescription(x.v) || FV_KINDS[x.v.kind], x.v.driver_name || "No driver"].join(" · "))}</small></span>
    <span class="lx-fleet-due">${fvBar(x.due, fvUnit(x.v))}</span>
    <span class="lx-fleet-tags">${fvTireChip(x.v)}${x.flagged.length ? `<span class="fv-tire" style="${lit("red")}">${
      x.flagged.length} to fix</span>` : ""}${x.gear.map(g => `<span class="fv-tire" style="${lit(g.due.level === "overdue" ? "red" : "amber")}">${
      esc(g.e.kind)} <small>· ${esc(fvDueText(g.due, "hr").split(" · ")[0])}</small></span>`).join("")}
      ${x.checked ? `<span class="cab-tag" style="${lit("green")}">Checked</span>` : `<span class="cab-tag fv-due-tag">Check due</span>`}</span>
  </button>`;
  const list = (rows) => `<div class="lx-fleet-list">${rows.map(row).join("")}</div>`;
  return `<section class="sx-panel sx-full lx-fleet" style="${lit(fleetTone)}">
    <header><h3>Fleet</h3><span>${fleet.length ? `${lxPlural(fleet.length, "vehicle")} · ${fleetChecked} checked this week` : ""}</span>
      <button type="button" class="sx-link" data-view="fleet">Fleet Center &rsaquo;</button></header>
    ${!fvLoaded ? `<p class="sx-empty">${fvNotSetUp ? "The Fleet Center isn't switched on yet." : fvError ? "The Fleet Center couldn't be loaded." : "Loading…"}</p>`
    : !fleet.length ? `<p class="sx-empty">No vehicles at ${esc(name)} yet. Drivers add their own in the Fleet Center, and you can add one for anyone here.</p>`
    : `<div class="lx-fleet-tiles">
        ${tile("check", "amber", "All checked")}
        ${tile("overdue", "red", "None overdue")}
        ${tile("soon", "amber", "None due soon")}
        ${tile("tires", tiresOut.length ? "red" : "amber", "All good")}
        <div class="lx-fleet-tile" style="${lit("teal")}"><b>${spent >= 10000 ? `$${(spent / 1000).toFixed(1)}k` : `$${Math.round(spent).toLocaleString("en-US")}`}</b>
          <span>Spent in ${fleetYear}</span><small>Service and repairs</small></div>
      </div>
      ${shown && shown !== "all" ? `<h4>${groups[shown][0]} · ${groups[shown][1].length}</h4>${list(groups[shown][1])}` : ""}
      <button type="button" class="lx-fleet-all${shown === "all" ? " on" : ""}" data-lx-vehicles="all" aria-expanded="${shown === "all"}">
        <b>${sxNum(fleet.length)}</b><span>${fleet.length === 1 ? "vehicle here" : "vehicles here, the most pressing first"}</span></button>
      ${shown === "all" ? list(fleet) : ""}`}
  </section>`;
}

// The technicians' dealer metric: where the location stands and lands with the
// plan, with the technicians themselves in two drop-downs.
function lxDealerHtml({ name, m, goal, need, notMet, met, close, metGoal, plan, roster }) {
  const registered = lxRegistered(notMet), lands = plan.projected * 100 >= goal;
  const gauge = (kind, value, label, ok) => `<div class="tx-gauge${kind}${ok ? " ok" : ""}" style="--p:${Math.min(100, value * 100)}%;--g:${goal}" role="img"
      aria-label="${label}: ${tsPct(value)} of ${esc(name)} technicians, goal ${goal}%"><i class="tx-gauge-goal"></i>
      <b>${Math.round(value * 100)}<small>%</small></b><span>${label}</span></div>`;
  return `<section class="sx-panel sx-full lx-metric" style="${lit(metGoal ? "green" : "amber")}">
    <header><h3>Technician dealer metric</h3><span>Goal ${goal}% dealer-wide</span>
      <button type="button" class="sx-link" data-view="training">Training Center &rsaquo;</button></header>
    ${!m.techs.length ? `<p class="sx-empty">${roster.length ? "Nobody here has Technician in their job title."
      : "Nobody here is on the latest Training Status reports yet."}</p>`
    : `<div class="lx-metric-top"><div>
          <p class="lx-metric-head">${tsPct(m.pct)} have ${need}+ hours</p>
          <p>${m.metCount} of ${m.techs.length} technicians here. ${metGoal
            ? `<b class="ok">At or above the ${goal}% goal.</b>` : `The dealer goal is ${goal}%.`}${close.length ? ` ${close.length} ${close.length === 1 ? "is" : "are"} within 8 hours.` : ""}${
              registered ? ` ${registered} ${registered === 1 ? "is" : "are"} registered for classes that get them there.` : ""}
            <b class="${lands ? "ok" : ""}">With the plan, ${tsPct(plan.projected)}</b>: ${plan.planned} planned${
              plan.stillNeeded ? `, ${plan.stillNeeded} more here for ${goal}%.` : `, which reaches ${goal}%.`}</p></div>
        <div class="lx-gauges">${gauge("", m.pct, "Now", metGoal)}${gauge(" plan", plan.projected, "Planned", lands)}</div></div>
      ${lxDrops(
        lxDrop("dealer-not", notMet.length ? "amber" : "green", notMet.length, "Not there yet",
          notMet.length ? `<p class="sx-sub">Closest first. Anyone registered for AGCO classes this year that get them to ${need} hours is planned by
              themselves. ${tsPlanHandNote()}</p><div class="tx-who-list">${notMet.map(t => txWhoRow(t, true)).join("")}</div>`
            : `<p class="sx-empty sx-clear">${icon("checkCircle", 18)} Every technician here has ${need} hours.</p>`),
        lxDrop("dealer-met", "green", met.length, `Have ${need}+ hours`,
          met.length ? `<div class="tx-who-list">${met.map(t => txWhoRow(t, false)).join("")}</div>` : `<p class="sx-empty">Nobody here yet.</p>`))}`}
    ${AGCO_NOTE}
  </section>`;
}

// ---- the location report, as a PDF ------------------------------------------------
//
// The dashboard on paper, for a meeting or the file, in the page's order: To
// do, the fleet, the yearly crane and rigging inspections, upcoming classes, on-boarding, the Safety Brief and Reports
// for the month the dashboard is showing, the dealer metric, EPA 609, forklift
// cards and crane qualifications with the required operators, and the cards
// people add themselves. What's in a drop-down on the page is printed in full.
// As on the page, a Safety Report is only a count. jsPDF's fonts are Latin-1,
// so dashes and quotes are made plain.
function lxReportPdf(loc) {
  const f = lxFigures(loc), month = sxMonthName(f.sKey);
  const latin = (t) => String(t ?? "").replace(/[–—]/g, "-").replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"').replace(/…/g, "...").replace(/[^\x00-\xFF]/g, "").replace(/[ \t]+\n/g, "\n").trim();
  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter" });
  const W = 612, H = 792, M = 44, CW = W - M * 2, BOTTOM = H - M - 20;
  const red = [204, 0, 51], ink = [30, 30, 30], grey = [110, 110, 110], light = [246, 245, 243], rule = [226, 224, 222];
  const green = [23, 112, 47], amber = [180, 110, 10], ember = [194, 65, 12], violet = [109, 40, 217], teal = [14, 116, 120];
  const TONES = { red, amber, ember, violet, teal, slate: grey, green };
  const asOf = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const money = (n) => `$${Math.round(n).toLocaleString("en-US")}`;
  const job = (text) => String(text || "").replace(/^\d+\s*-\s*/, "");
  let y = 0;

  const smallHead = () => {
    doc.setFillColor(...red); doc.rect(0, 0, W, 6, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...grey);
    doc.text(latin(`${companyCaps()}  -  ${f.name.toUpperCase()} LOCATION REPORT  -  ${asOf.toUpperCase()}`), M, 24);
    y = 42;
  };
  const ensure = (h, then) => { if (y + h > BOTTOM) { doc.addPage(); smallHead(); if (then) then(); } };
  // A section's heading keeps its opening lines with it, never alone at a page's foot.
  const section = (title, sub) => {
    ensure(130); y += 24;
    doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(...ink); doc.text(latin(title).toUpperCase(), M, y);
    doc.setFillColor(...red); doc.rect(M, y + 6, 40, 2.5, "F"); y += 22;
    if (sub) { doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...grey);
      doc.splitTextToSize(latin(sub), CW).forEach(l => { doc.text(l, M, y); y += 12; }); y += 4; }
  };
  const subhead = (text) => {
    y += 12; ensure(44);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(...ink); doc.text(latin(text), M, y); y += 8;
  };
  const note = (text) => {
    y += 12; doc.setFont("helvetica", "italic"); doc.setFontSize(8.8); doc.setTextColor(...grey);
    doc.splitTextToSize(latin(text), CW).forEach(l => { ensure(12); doc.text(l, M, y); y += 11.5; });
  };
  // A table: columns of [label, width, "r" for right-aligned]; rows of strings.
  // opts.color(row, i) colours a cell; opts.bold is the column set in bold.
  const table = (cols, rows, opts = {}) => {
    const xs = []; cols.reduce((x, c) => (xs.push(x), x + c[1]), M);
    const head = () => {
      doc.setFillColor(238, 236, 233); doc.rect(M, y, CW, 17, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(...grey);
      cols.forEach(([label, w, a], i) => doc.text(label.toUpperCase(), a ? xs[i] + w - 5 : xs[i] + 5, y + 11.5, a ? { align: "right" } : {}));
      y += 17;
    };
    if (!rows.length) {
      doc.setFont("helvetica", "italic"); doc.setFontSize(9); doc.setTextColor(...grey);
      doc.text(latin(opts.empty || "None."), M, y + 4); y += 12; return;
    }
    doc.setFontSize(8.8);
    const laid = rows.map(row => {
      // Measured in the type it's drawn in: bold runs wider.
      const cells = row.map((v, i) => {
        doc.setFont("helvetica", opts.bold === i || (i > 0 && opts.color && opts.color(row, i)) ? "bold" : "normal");
        return doc.splitTextToSize(latin(v), cols[i][1] - 10);
      });
      return { row, cells, h: Math.max(...cells.map(c => c.length)) * 11 + 8 };
    });
    // The header never sits at the foot of a page without a row under it.
    ensure(17 + laid[0].h); head();
    laid.forEach(({ row, cells, h }, n) => {
      ensure(h, head);
      doc.setFontSize(8.8);
      if (n % 2) { doc.setFillColor(...light); doc.rect(M, y, CW, h, "F"); }
      cells.forEach((lines, i) => {
        const color = opts.color ? opts.color(row, i) : null;
        doc.setFont("helvetica", opts.bold === i || (color && i > 0) ? "bold" : "normal"); doc.setTextColor(...(color || ink));
        lines.forEach((l, j) => doc.text(l, cols[i][2] ? xs[i] + cols[i][1] - 5 : xs[i] + 5, y + 12 + j * 11, cols[i][2] ? { align: "right" } : {}));
      });
      doc.setDrawColor(...rule); doc.line(M, y + h, M + CW, y + h);
      y += h;
    });
  };
  // Rows that carry their own colour: [cells, colour of the status column].
  const toned = (rows) => { const tones = new Map(rows.map(([cells, tone]) => [cells, tone])); return [rows.map(r => r[0]), tones]; };

  // A row of figures, as the page's tiles: [label, value, what it is, colour].
  const tiles = (list) => {
    const gap = 8, tw = (CW - gap * (list.length - 1)) / list.length, th = 50;
    y += 2; ensure(th + 30);
    list.forEach(([label, value, color], i) => {
      const x = M + i * (tw + gap);
      doc.setFillColor(...light); doc.roundedRect(x, y, tw, th, 4, 4, "F");
      doc.setFillColor(...color); doc.rect(x, y, 3, th, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(19); doc.setTextColor(...(color === grey ? ink : color)); doc.text(latin(value), x + 11, y + 23);
      doc.setFontSize(7); doc.setTextColor(...grey); doc.text(latin(label).toUpperCase(), x + 11, y + 38);
    });
    y += th + 10;
  };

  // The band.
  doc.setFillColor(...red); doc.rect(0, 0, W, 84, "F");
  doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(22); doc.text(latin(companyCaps()), M, 38);
  doc.setFontSize(10); doc.text("LOCATION REPORT", M, 56);
  doc.setFontSize(20); doc.text(latin(f.name), W - M, 40, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(9);
  doc.text(latin(`Prepared ${asOf}${profile && profile.full_name ? ` by ${profile.full_name}` : ""}`), W - M, 58, { align: "right" });
  y = 108;
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...grey);
  doc.text(latin(`Training, safety, certifications and vehicles at ${f.name}: ${lxPlural(f.roster.length, "person", "people")} on the People list, ${lxPlural(f.accounts.length, "app account")}.`), M, y);
  const techs = f.m.techs.length, people = f.sRows.length, worn = f.tiresOut.length + f.tiresWorn.length;


  // To do.
  section("To do", f.todo.length ? `${lxPlural(f.todo.length, "thing")} to look at, as of ${asOf}.`
    : `Nothing waiting at ${f.name}: no lift plans to approve, every technician has EPA 609, every required operator holds it, no card or qualification has run out, and no vehicle is overdue for service or needs tires.`);
  if (f.todo.length) {
    const [rows, tones] = toned(f.todo.map(t => [[String(t.n), t.text[0].toUpperCase() + t.text.slice(1),
      t.items.map(i => typeof i === "string" ? i : i.text).join("; ")], TONES[t.tone] || ink]));
    table([["", 30, "r"], ["What", 190], ["Who", CW - 220]], rows, { color: (row, i) => i < 2 ? tones.get(row) : null });
  }

  // The fleet.
  section("Fleet", f.fleet.length
    ? `${lxPlural(f.fleet.length, "vehicle")} kept at ${f.name}, the most pressing first. ${f.fleetChecked} of ${f.fleet.length} checked this week${
      f.fleetFlagged.length ? `; ${f.fleetFlagged.length} with something a weekly check found still to fix` : ""}.`
    : !fvLoaded ? "The Fleet Center couldn't be read." : `No vehicles at ${f.name} yet.`);
  if (f.fleet.length) {
    const unchecked = f.fleet.length - f.fleetChecked;
    tiles([["To check this week", String(unchecked), unchecked ? amber : green],
      ["Overdue for service", String(f.fleetOverdue.length), f.fleetOverdue.length ? red : green],
      ["Service coming up", String(f.fleetSoon.length), f.fleetSoon.length ? amber : green],
      ["Worn tires", String(worn), f.tiresOut.length ? red : worn ? amber : green],
      [`Spent in ${f.fleetYear}`, money(f.spent), teal]]);
    const levelColor = { ok: green, soon: amber, overdue: red, unknown: grey };
    const tireColor = { good: green, fair: amber, worn: ember, replace: red };
    const [rows, tones] = toned(f.fleet.map(x => [[`${fvName(x.v)}\n${fvDescription(x.v) || FV_KINDS[x.v.kind]}`, x.v.driver_name || "No driver",
      fvReadingText(x.v, fvReading(x.v)) || (fvMeter(x.v) === "none" ? "No meter" : "-"), `${FV_LEVEL[x.due.level][0]}\n${fvDueText(x.due, fvUnit(x.v))}`,
      x.v.tire_condition ? `${FV_TIRES[x.v.tire_condition].title}${x.v.tread_32nds != null ? ` - ${x.v.tread_32nds}/32"` : ""}` : "Not checked",
      x.checked ? "Checked" : "Not yet"],
      { 3: levelColor[x.due.level], 4: tireColor[x.v.tire_condition] || grey, 5: x.checked ? green : amber }]));
    table([["Vehicle", 112], ["Driver", 90], ["Meter", 62, "r"], ["Next service", 132], ["Tires", 70], ["This week", CW - 466]], rows,
      { bold: 0, color: (row, i) => tones.get(row)[i] || null });
    const gear = f.fleet.flatMap(x => x.gear.map(g => ({ ...g, v: x.v })));
    if (gear.length) {
      subhead("Equipment coming due");
      const [gearRows, gearTones] = toned(gear.map(g => [[`${g.e.kind}${g.e.make || g.e.model ? ` - ${[g.e.make, g.e.model].filter(Boolean).join(" ")}` : ""}`,
        fvName(g.v), `${FV_LEVEL[g.due.level][0]}: ${fvDueText(g.due, "hr")}`], g.due.level === "overdue" ? red : amber]));
      table([["Equipment", 200], ["On", 90], ["Service", CW - 290]], gearRows, { bold: 0, color: (row, i) => i === 2 ? gearTones.get(row) : null });
    }
  }

  // The yearly crane and rigging inspections (0204), where there's a crane.
  if (f.yearly.length) {
    section("Yearly crane & rigging inspections", `Each crane and ${f.name}'s rigging hardware, inspected by an outside company once a year. ${
      f.yearly.filter(x => ["ok", "soon"].includes(x.st.level)).length} of ${f.yearly.length} in date.`);
    const levelColor = { ok: green, soon: amber, overdue: red, none: amber };
    const [rows, tones] = toned(f.yearly.map(({ s, st }) => [[s.name, st.last ? cyDate(st.last.inspected_on) : "-", st.last ? st.last.inspected_by : "-",
      st.last ? cyDate(st.last.due_on) : "-", st.level === "none" ? "Nothing on record" : st.level === "overdue" ? `Overdue by ${cyDays(-st.days)}`
        : st.days ? `${cyDays(st.days)} left` : "Due today"], levelColor[st.level]]));
    table([["What", 150], ["Last inspected", 86], ["By", 120], ["Next due", 80], ["Status", CW - 436]], rows,
      { bold: 0, color: (row, i) => i === 4 ? tones.get(row) : null });
  }

  // Upcoming training.
  section("Upcoming training", f.classes.length ? `${lxPlural(f.classes.length, "class", "classes")} with someone from ${f.name} enrolled, from the latest Open Seat Report.`
    : f.internal ? `Nobody from ${f.name} is enrolled in an upcoming class on the latest Open Seat Report.` : "The Open Seat Report hasn't been published yet.");
  if (f.classes.length) {
    table([["Class", 190], ["When", 110], ["Where", 80], ["From here", CW - 380]], f.classes.map(({ c, who }) => [c.title,
      c.startDate ? osrRange(c.startDate, c.endDate, true) : "-", c.city || "-", who.map(p => p.name || `${p.first} ${p.last}`.trim()).join(", ")]), { bold: 0 });
  }

  // On-boarding (0190), for a company that has someone on a track here.
  {
    const going = obAt(loc).filter(obRecent), late = going.filter(x => x.s.late.length).length;
    if (going.length) {
      section("On-boarding", `${lxPlural(going.length, "person", "people")} on a checklist here${late ? `, ${late} with something overdue` : ""}.`);
      const [rows, tones] = toned(going.map(x => [[obWho(x), x.t.name, fmtDate(x.a.start_date), `${x.s.done} of ${x.s.total}`, obStatus(x.s)],
        x.s.late.length ? red : x.s.finished ? green : ink]));
      table([["Name", 140], ["Checklist", 110], ["Started", 80], ["Done", 60, "r"], ["Where it stands", CW - 390]], rows,
        { bold: 0, color: (row, i) => i === 4 ? tones.get(row) : null });
    }
  }

  // The Safety Brief and Safety Reports, as far as the company has them (0176).
  if (f.has.desk || f.has.reports) section(`${f.has.desk && f.has.reports ? "Safety Brief & Reports" : f.has.desk ? "Safety Brief" : "Safety Reports"} - ${month}`, people
    ? `${!f.has.desk ? "" : f.sBrief ? `${f.briefPassed} of ${people} passed the ${month} Safety Brief.` : `No Safety Brief was published for ${month}.`} ${
      f.has.reports && srCounts ? `${f.reportSent} of ${people} sent at least one Safety Report.` : ""} Everyone with an app account here by the end of the month.${
      f.has.reports ? " A Safety Report shows only as a count; what it says stays with the Safety Manager." : ""}`
    : `Nobody at ${f.name} has an app account yet.`);
  if (people && f.has.desk && f.has.reports) {
    const briefWord = { passed: "Passed", failed: "Not passed yet", started: "Started", none: "Not taken" };
    const [rows, tones] = toned(f.sRows.map(x => [[x.name, x.brief === null ? "No brief" : briefWord[x.brief],
      x.reports === null ? "-" : x.reports ? lxPlural(x.reports, "report") : "None"],
      [x.brief === "passed" ? green : x.brief === null ? grey : x.brief === "none" ? red : amber, x.reports === null ? grey : x.reports ? green : red]]));
    table([["Name", 220], ["Safety Brief", 150], ["Safety Reports", CW - 370]], rows,
      { bold: 0, color: (row, i) => i ? tones.get(row)[i - 1] : null });
  } else if (people && (f.has.desk || f.has.reports)) {
    // The one the company has.
    const briefWord = { passed: "Passed", failed: "Not passed yet", started: "Started", none: "Not taken" };
    const [rows, tones] = toned(f.sRows.map(x => f.has.desk
      ? [[x.name, x.brief === null ? "No brief" : briefWord[x.brief]], x.brief === "passed" ? green : x.brief === null ? grey : x.brief === "none" ? red : amber]
      : [[x.name, x.reports === null ? "-" : x.reports ? lxPlural(x.reports, "report") : "None"], x.reports === null ? grey : x.reports ? green : red]));
    table([["Name", 220], [f.has.desk ? "Safety Brief" : "Safety Reports", CW - 220]], rows,
      { bold: 0, color: (row, i) => i ? tones.get(row) : null });
  }

  // The technicians' dealer metric, for an AGCO dealer (0149).
  if (companyHas("agco")) section("Technician dealer metric", techs
    ? `${f.m.metCount} of ${techs} technicians here have ${f.need} or more AGCO hours (${tsPct(f.m.pct)}). With the plan, ${tsPct(f.plan.projected)}: ${f.plan.planned} planned${f.plan.registered ? `, ${f.plan.registered} of them registered for classes that get them there` : ""}. The dealer goal is ${f.goal}%, dealer-wide. Not there yet are listed first, closest first.`
    : f.roster.length ? "Nobody here has Technician in their job title." : "Nobody here is on the latest Training Status reports yet.");
  if (techs && companyHas("agco")) {
    tiles([["Now", tsPct(f.m.pct), f.metGoal ? green : amber], ["With the plan", tsPct(f.plan.projected), f.plan.projected * 100 >= f.goal ? green : amber],
      ["Dealer goal", `${f.goal}%`, grey], ["Not there yet", String(f.notMet.length), f.notMet.length ? amber : green]]);
    const [rows, tones] = toned([...f.notMet, ...f.met].map(t => [[t.name, job(t.job), t.hours === null ? "-" : String(t.hours),
      t.met ? "Met" : `Needs ${f.shortBy(t)}${tsByRegistration(t) ? " - registered" : tsPlan.has(t.key) ? " - planned" : ""}`], t.met ? green : amber]));
    table([["Technician", 170], ["Job", 190], ["AGCO hours", 70, "r"], ["Status", CW - 430]], rows,
      { bold: 0, color: (row, i) => i === 3 ? tones.get(row) : null });
  }

  // EPA 609.
  section("EPA 609", techs ? (f.no609.length ? `${techs - f.no609.length} of ${techs} technicians have it. Still need it:`
    : "Every technician here has it.") : "No technicians here.");
  if (f.no609.length) table([["Technician", 220], ["Job", CW - 220]], f.no609.map(t => [t.name, job(t.job)]), { bold: 0 });

  // Forklift cards.
  if (f.has.fork) {
  section("Forklift cards", `${lxPlural(f.cards.length, "card")} on record for people here: ${f.fk.certified.length} current, ${f.fk.expiring.length} running out in the next 60 days, ${f.fk.expired.length} expired.`);
  if (f.required.length) {
    subhead(`Required operators - ${f.required.length - f.reqNot.length} of ${f.required.length} certified`);
    const [rows, tones] = toned(f.required.map(x => [[x.name, x.st.label, x.r.note || "-"], x.st.met ? green : x.st.tone === "warn" ? amber : red]));
    table([["Name", 170], ["Status", 160], ["Why they're required", CW - 330]], rows, { bold: 0, color: (row, i) => i === 1 ? tones.get(row) : null });
    subhead("Everyone with a card");
  }
  {
    const [rows, tones] = toned([...f.fk.expired, ...f.fk.expiring, ...f.fk.removed, ...f.fk.certified].map(x => [[x.name,
      (x.r.truck_classes || []).join(", ") || "-",
      x.st[0] === "Expired" ? `Expired ${fmtDate(x.r.expiration_date)}` : x.st[1] === "b-expiring" ? `${f.fkDays(x.r)} days left`
        : x.st[1] === "b-current" ? `Until ${fmtDate(x.r.expiration_date)}` : x.st[0]],
      x.st[1] === "b-current" ? green : x.st[1] === "b-expiring" ? amber : red]));
    table([["Name", 200], ["Truck classes", 150], ["Status", CW - 350]], rows,
      { bold: 0, color: (row, i) => i === 2 ? tones.get(row) : null, empty: `Nobody at ${f.name} has a forklift card on record.` });
  }
  if (f.testsDue.length) note(`Passed the online course and due a driving test: ${f.testsDue.map(p => p.name).join(", ")}.`);
  }

  // Crane qualifications.
  if (f.has.crane) {
  section("Crane qualifications", `From ${craneCourse()}: ${f.cr.qualified.length + f.cr.expiring.length} qualified (${f.cr.expiring.length} running out in the next 60 days), ${f.cr.expired.length} expired, ${f.cr.removed.length} removed.`);
  if (f.craneRequired.length) {
    subhead(`Required operators - ${f.craneRequired.length - f.craneReqNot.length} of ${f.craneRequired.length} qualified`);
    const [rows, tones] = toned(f.craneRequired.map(x => [[x.name, x.st.label, x.r.note || "-"], x.st.met ? green : x.st.tone === "warn" ? amber : red]));
    table([["Name", 170], ["Status", 160], ["Why they're required", CW - 330]], rows, { bold: 0, color: (row, i) => i === 1 ? tones.get(row) : null });
    subhead("Everyone who's taken it");
  }
  {
    const [rows, tones] = toned([...f.cr.expired, ...f.cr.removed, ...f.cr.expiring, ...f.cr.qualified].map(x => [[x.name, job(x.r.job),
      x.st.kind === "expired" ? `Expired ${f.short(x.st.expires)}` : x.st.kind === "removed" ? "Removed"
        : x.st.expires ? `Until ${f.short(x.st.expires)}` : "Qualified"],
      x.st.kind === "qualified" ? (f.soon(x.st.expires) ? amber : green) : red]));
    table([["Name", 200], ["Job", 190], ["Status", CW - 390]], rows,
      { bold: 0, color: (row, i) => i === 2 ? tones.get(row) : null, empty: `Nobody at ${f.name} has taken the course.` });
  }
  if (f.techsNoCrane.length) note(`Technicians who haven't taken it: ${f.techsNoCrane.map(r => `${r.first_name} ${r.last_name}`.trim()).join(", ")}.`);
  }

  // DOT Medical Card, Welding, CPR and First Aid: everyone here who holds one.
  {
    const holders = f.lc.rows.filter(x => CERT_KINDS.some(k => x.cells[k.id].tone !== "none"));
    section("DOT medical, welding, CPR & first aid", holders.length
      ? `Optional; people add their own in the app. ${lxPlural(holders.length, "person", "people")} here ${holders.length === 1 ? "holds" : "hold"} at least one: ${
        f.lc.expired.length} expired, ${f.lc.expiring.length} running out in the next ${LC_SOON_DAYS} days.`
      : `Optional; people add their own in the app. Nobody at ${f.name} has added one yet.`);
    if (holders.length) {
      const toneColor = { ok: green, warn: amber, bad: red, none: grey };
      const [rows, tones] = toned(holders.map(x => [[x.name, ...CERT_KINDS.map(k => {
        const c = x.cells[k.id];
        return c.tone === "none" ? "-" : [c.text, c.sub, c.detail].filter(Boolean).join("\n");
      })], CERT_KINDS.map(k => toneColor[x.cells[k.id].tone])]));
      table([["Name", 140], ...CERT_KINDS.map(k => [k.short, (CW - 140) / 4])], rows,
        { bold: 0, color: (row, i) => i ? tones.get(row)[i - 1] : null });
    }
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setDrawColor(220); doc.line(M, H - M + 2, M + CW, H - M + 2);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...grey);
    doc.text(latin(`${companyLegal()}  -  ${f.name} Location Report  -  ${asOf}  -  For internal use`), M, H - M + 14);
    doc.setFont("helvetica", "bold"); doc.text(`Page ${p} of ${pages}`, W - M, H - M + 14, { align: "right" });
  }
  doc.save(`${f.name} Location Report ${fvToday()}.pdf`);
}

$("admin").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-lx-pdf]");
  if (!btn) return;
  const row = btn.closest(".lx-pdfbar");
  btn.disabled = true; speak(row, "Making the report…", false);
  try { lxReportPdf(lxCurrent()); speak(row, `Downloaded the ${lxName()} report.`, false); }
  catch (e) { speak(row, `Couldn't make it: ${e.message}`, true); }
  btn.disabled = false;
});

HOW_IT_WORKS.locationoverview = () => [
  ["What's here", [
    "One location's people and equipment: what needs doing, and how everything stands. It reads the same records as everything else, so it's always current.",
    "Its admins and owners see it. If you look after more than one location, pick which at the top."]],
  ["To do", [
    "Start here. Each line is something waiting, with how many. Click one to see who or what.",
    "<b>Equipment</b> is what's out of service, not inspected today, due an outside inspection, or waiting to be fixed. <b>People</b> is who needs a certification, or has one running out. <b>Paperwork</b> is what's waiting for you to approve or finish.",
    "A line goes by itself once the thing is done. There's nothing to tick off here."]],
  ["Fleet", [
    "The four buttons list the vehicles that need this week's check, are overdue for service, have one coming up, or have worn tires. The bar under them opens every vehicle.",
    "Click a vehicle for its page in the Fleet Center."]],
  ["Training and certifications", [
    "Everything starts as its counts, and a long list opens when you click it.",
    (companyHas("safety_desk") || companyHas("safety_reports")) && "The Safety part is for one month at a time. <b>Missing something</b> is who still has to do theirs, with a button to email them all. A Safety Report is only ever a count here: what it says stays with the Safety Manager.",
    companyHas("agco") && "The two dials are where the location is on AGCO's metric now, and where it lands with everyone who's planned."]],
  ["Export PDF", [
    "Everything here in the same order, with every list printed in full whatever's open on the page. The Safety part is for the month that's showing, so pick another first if you need it."]],
  ["The other pages", [
    "Certifications, Programs, On-boarding and Join slips are in the menu, for the same location."]]
];
