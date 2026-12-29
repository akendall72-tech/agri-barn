// Give Credit and Course Credits (migration 0121)
//
// Stage 1 of moving training off the UKG uploads (docs/lms-plan.html). The
// Training Manager gives anyone credit for any course by hand, and sets each
// catalog course's training hours and whether they count as AGCO credit.
//
// A credit is written into the same training record everything already reads,
// so Training Status, the AGCO metric and reports, crane qualification and the
// forklift driving test count it at once. It keeps the hours and AGCO setting
// it was given with: changing a course later only changes what's given after.
// Each Training Status upload puts the credits back on the records it rebuilds.
// The Technician Development Map isn't touched; it stays ticked by hand.

let tcCredits = [], tcError = null, tcNotSetUp = false, tcOlderLoaded = false, tcShowRemoved = false, tcSearch = "";
// The form in progress: the people picked, by their record's key.
let tcPicked = [];
// Course Credits rows changed and not saved yet: course id -> { training_hours, counts_for_agco }.
let ccDirty = {};

// How far back the list of credits loads; Show older brings the rest.
const TC_DAYS = 365;

async function loadTrainingCredits() {
  if (!isOwner()) return;
  const { data, error } = await allRows(() => db.from("training_credits").select("*")
    .gte("given_at", sinceDay(TC_DAYS)).order("given_at", { ascending: false }).order("id"));
  tcError = error ? error.message : null;
  tcNotSetUp = !!error && /does not exist|schema cache/i.test(error.message);
  if (error) return;
  const older = tcCredits.filter(c => c.given_at < sinceDay(TC_DAYS));
  tcCredits = (data || []).concat(older.filter(c => !(data || []).some(n => n.id === c.id)));
}

olderLoaders.credits = async () => {
  const { data, error } = await allRows(() => db.from("training_credits").select("*")
    .lt("given_at", sinceDay(TC_DAYS)).order("given_at", { ascending: false }).order("id"));
  if (!error) {
    tcCredits = tcCredits.concat((data || []).filter(c => !tcCredits.some(x => x.id === c.id)));
    tcOlderLoaded = true;
  }
  renderGiveCredit();
};

// ---- the course being given --------------------------------------------------------------

const tcKey = (name) => craneCourseKey(name);
// A catalog course, by its title. A course goes on records under its title (0183).
const tcCourse = (typed) => {
  const key = tcKey(typed);
  return key ? allCourses.find(c => tcKey(c.title) === key) || null : null;
};
// What a catalog course counts for, beyond its hours. A course typed by a
// name the catalog doesn't have counts for neither.
function tcCounts(course) {
  const counts = [];
  // Ticked "Counts for the crane & rigging qualification" (0157): the credit
  // carries the course, and that's what qualifies (0183).
  if (course && course.counts_for_crane) counts.push("Qualifies for crane work");
  // Ticked "Finishing it opens the forklift driving test" (0151).
  if (course && course.counts_for_forklift) counts.push("Opens the forklift driving test");
  return counts;
}
// Every course name worth offering: the catalog's, then any already on a record.
function tcCourseNames() {
  const names = new Map();
  allCourses.forEach(c => names.set(tcKey(c.title), c.title));
  tsPeople.forEach(p => (p.classes || []).forEach(k => { if (!names.has(tcKey(k.course))) names.set(tcKey(k.course), k.course); }));
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

const tcName = (p) => `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.email || p.person_key;
const tcHours = (n) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 1 });
const tcToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Boise" });

// ---- Give Credit ---------------------------------------------------------------------------

function renderGiveCredit() {
  const box = $("giveCredit");
  if (!box) return;
  if (tcNotSetUp) {
    box.innerHTML = `<div class="sx cab-admin"><section class="sx-panel"><p class="error">Run migration 0121_give_credit.sql in the SQL editor, then reload this page.</p></section></div>`;
    return;
  }
  const typed = ($("tcCourse") || {}).value || "";
  const byHand = tcCredits.filter(c => c.source !== "class" && !c.removed_at), month = sinceDay(30);
  const recent = byHand.filter(c => String(c.given_at) >= month);
  const place = listPlace(box, `removed ${tcShowRemoved}`);
  box.innerHTML = `<div class="sx cab-admin gcx" style="${lit("green")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Records · Give Credit</span>
        <h2>A course that isn't on their record</h2>
        <p>A class kept on paper, one taken somewhere else, or anything done outside Agri-Barn. It goes on their training record
          straight away and counts everywhere a class does.</p>
      </div>
    </section>
    <div class="sx-tiles" style="--n:3">
      ${cabTile("Last 30 days", sxNum(recent.length), recent.length === 1 ? "credit given" : "credits given", { colour: "green" })}
      ${cabTile("Hours given", tcHours(recent.reduce((n, c) => n + Number(c.hours || 0), 0)), "in the last 30 days", { colour: "teal" })}
      ${cabTile("From online courses", sxNum(byHand.filter(c => c.source === "online").length), "given by a course itself, in the last year", { colour: "slate" })}
    </div>
    <section class="sx-panel tc-form" id="tcForm" style="${lit("green")}">
      <header><h3>Give credit</h3></header>
      <div class="fields">
        <div class="wide"><label for="tcCourse">Course</label>
          <input id="tcCourse" list="tcCourses" maxlength="200" autocomplete="off" value="${esc(typed)}"
            placeholder="Pick from the catalog, or type a course name">
          <datalist id="tcCourses">${tcCourseNames().map(n => `<option value="${esc(n)}">`).join("")}</datalist>
          <p class="note tc-course-note" id="tcCourseNote"></p></div>
        <div class="wide"><label for="tcFind">People</label>
          <div class="tc-picked" id="tcPicked"></div>
          <input id="tcFind" type="text" enterkeyhint="search" autocomplete="off" placeholder="Search by name, number or location">
          <div class="tc-matches" id="tcMatches"></div></div>
        <div><label for="tcDate">Completed on</label><input id="tcDate" type="date" max="${tcToday()}" value="${tcToday()}"></div>
        <div><label for="tcHours">Training hours</label><input id="tcHours" type="number" min="0" max="1000" step="0.5" inputmode="decimal">
          <p class="note">From the catalog. Change it here for this credit only.</p></div>
        <div data-feature="agco"><label>AGCO</label><label class="tc-check" for="tcAgco"><input id="tcAgco" type="checkbox"> Counts as AGCO credit</label></div>
        <div><label for="tcNote">Note (optional)</label><input id="tcNote" maxlength="500" placeholder="Paper roster on file"></div>
      </div>
      <div class="row"><button type="button" data-tc-act="give">Give credit</button><span class="msg"></span></div>
    </section>
    ${tcListHtml()}
  </div>`;
  place();
  tcFillFromCourse(false);
  tcDrawPicked();
}

// The course chosen sets the hours and AGCO box, and says what it counts for.
function tcFillFromCourse(fill = true) {
  const input = $("tcCourse");
  if (!input) return;
  const course = tcCourse(input.value);
  const note = $("tcCourseNote");
  const counts = tcCounts(course);
  note.innerHTML = [
    ...counts.map(c => `<span class="badge b-current">${esc(c)}</span>`),
    !course && input.value.trim() ? "<span>Not in the catalog: set its hours below.</span>" : ""
  ].filter(Boolean).join(" ");
  if (fill) {
    $("tcHours").value = course && course.training_hours != null ? String(Number(course.training_hours)) : "";
    $("tcAgco").checked = !!(course && course.counts_for_agco);
  }
}

function tcDrawPicked() {
  const box = $("tcPicked");
  if (!box) return;
  const byKey = new Map(tsPeople.map(p => [p.person_key, p]));
  box.innerHTML = tcPicked.map(k => `<button type="button" class="chip on" data-tc-unpick="${esc(k)}"
    aria-label="Take off ${esc(tcName(byKey.get(k) || {}))}">${esc(tcName(byKey.get(k) || { person_key: k }))} ×</button>`).join("");
  const button = document.querySelector('[data-tc-act="give"]');
  if (button) button.textContent = tcPicked.length > 1 ? `Give credit to ${tcPicked.length} people` : "Give credit";
}

function tcDrawMatches() {
  const words = ($("tcFind").value || "").toLowerCase().split(/\s+/).filter(Boolean);
  const box = $("tcMatches");
  if (!words.length) { box.innerHTML = ""; return; }
  const found = tsPeople.filter(p => !tcPicked.includes(p.person_key)
      && words.every(w => `${tcName(p)} ${p.employee_number || ""} ${p.store || ""} ${p.email || ""}`.toLowerCase().includes(w)))
    .sort((a, b) => tcName(a).localeCompare(tcName(b))).slice(0, 8);
  box.innerHTML = found.map(p => `<button type="button" class="tc-match" data-tc-pick="${esc(p.person_key)}">
      <b>${esc(tcName(p))}</b><span>${esc([p.store, (p.job || "").replace(/^\d+\s*-\s*/, ""), p.employee_number && `#${p.employee_number}`].filter(Boolean).join(" · "))}</span>
    </button>`).join("") || `<p class="note">Nobody by that name on the training roster. They need to be on the People list.</p>`;
}

function tcListHtml() {
  if (tcError && !tcNotSetUp) return `<section class="sx-panel" id="tcList"><p class="error">${esc(tcError)}</p></section>`;
  const q = tcSearch.toLowerCase();
  // Credits from a completed class (0124) follow its grades, so they're there,
  // not here. One an online course gave (0197) is, so it can be taken off.
  const byHand = tcCredits.filter(c => c.source !== "class");
  const removed = byHand.filter(c => c.removed_at).length;
  const shown = byHand.filter(c => (tcShowRemoved || !c.removed_at)
    && (!q || `${c.person_name} ${c.course} ${c.note} ${c.given_by_name}`.toLowerCase().includes(q)));
  return `<section class="sx-panel" id="tcList" style="${lit("teal")}">
      <header><h3>Given by hand, and by online courses</h3><span>${shown.length} shown</span>
        <input id="tcSearch" type="search" class="cab-search" autocomplete="off" placeholder="Search people, courses or notes" value="${esc(tcSearch)}"></header>
      ${removed ? `<div class="cab-filters"><label class="tc-check" for="tcRemoved"><input id="tcRemoved" type="checkbox"${tcShowRemoved ? " checked" : ""}> Show removed (${removed})</label></div>` : ""}
      ${shown.length ? `<div class="lc-scroll"><table class="lc-table tc-table">
        <thead><tr><th>Completed</th><th>Person</th><th>Course</th><th class="num">Hours</th><th data-feature="agco">AGCO</th><th>Given</th><th></th></tr></thead>
        <tbody>${shown.map(c => `<tr class="${c.removed_at ? "tc-removed" : ""}">
          <td>${esc(newsDate(c.completed_on))}</td>
          <td>${esc(c.person_name || c.email || c.employee_number)}</td>
          <td>${esc(c.course)}${c.source === "online" ? ` <span class="badge b-none">Online course</span>` : ""}${c.note ? `<small>${esc(c.note)}</small>` : ""}</td>
          <td class="num">${esc(tcHours(c.hours))}</td>
          <td data-feature="agco">${c.counts_for_agco ? `<span class="badge b-current">AGCO</span>` : ""}</td>
          <td><small>${esc(c.given_by_name || "")} · ${esc(newsDate(String(c.given_at).slice(0, 10)))}</small>${c.removed_at
            ? `<small>Removed by ${esc(c.removed_by_name || "someone")}, ${esc(newsDate(String(c.removed_at).slice(0, 10)))}</small>` : ""}</td>
          <td>${c.removed_at || !isTrainingManager() ? "" : `<button type="button" class="pdf" data-tc-remove="${esc(c.id)}">Remove</button>`}</td>
        </tr>`).join("")}</tbody></table></div>`
        : `<p class="sx-empty">${tcCredits.length ? "Nothing matches." : "No credit given yet."}</p>`}
      ${tcOlderLoaded ? "" : showOlderHtml("credits", "Show older credits", `Showing credits given in the last ${TC_DAYS} days.`)}
    </section>`;
}

async function tcGive(button) {
  const box = $("tcForm");
  const typed = $("tcCourse").value.trim();
  const course = tcCourse(typed);
  const name = course ? course.title : typed;
  const hoursText = $("tcHours").value, date = $("tcDate").value;
  const hours = Number(hoursText);
  if (!name) return speak(box, "Pick or type the course.", true);
  if (!tcPicked.length) return speak(box, "Pick at least one person.", true);
  if (!date) return speak(box, "Say when they completed it.", true);
  if (date > tcToday()) return speak(box, "The date completed can't be in the future.", true);
  if (hoursText === "" || !(hours >= 0 && hours <= 1000)) return speak(box, "Give the training hours, from 0 to 1000.", true);

  // The same course on the same day already on their record would count twice.
  const byKey = new Map(tsPeople.map(p => [p.person_key, p]));
  const already = tcPicked.filter(k => ((byKey.get(k) || {}).classes || [])
    .some(c => tcKey(c.course) === tcKey(name) && c.completed === date)).map(k => tcName(byKey.get(k)));
  if (already.length && !confirm(`${already.join(", ")} already ${already.length === 1 ? "has" : "have"} ${name} on ${newsDate(date)}. `
      + "Giving it again would count those hours twice. Give it anyway?")) return;

  button.disabled = true;
  speak(box, "Saving…", false);
  const { data, error } = await db.rpc("give_training_credit", {
    people: tcPicked, course: name, course_id: course ? course.id : null, completed_on: date,
    hours, counts_for_agco: $("tcAgco").checked, note: $("tcNote").value.trim()
  });
  button.disabled = false;
  if (error) return speak(box, error.message, true);
  const names = tcPicked.map(k => tcName(byKey.get(k) || { person_key: k }));
  const counts = tcCounts(course);
  tcPicked = [];
  await Promise.all([loadTrainingCredits(), loadTrainingStatus()]);
  renderGiveCredit();
  renderTsLive();
  $("tcCourse").value = "";
  tcFillFromCourse();
  const who = names.length > 2 ? `${names.length} people` : names.join(" and ");
  speak($("tcForm"), `Saved. ${who} ${names.length === 1 ? "has" : "have"} ${name}${counts.includes("Qualifies for crane work")
    ? `, and ${names.length === 1 ? "is" : "are"} now qualified for crane work` : ""}.${data !== names.length ? ` (${data} given.)` : ""}`, false);
}

document.addEventListener("input", (event) => {
  if (event.target.id === "tcCourse") tcFillFromCourse();
  if (event.target.id === "tcFind") tcDrawMatches();
  if (event.target.id === "tcSearch") {
    tcSearch = event.target.value;
    const at = event.target.selectionStart;
    $("tcList").outerHTML = tcListHtml();
    const again = $("tcSearch");
    again.focus();
    again.setSelectionRange(at, at);
  }
});

document.addEventListener("change", (event) => {
  if (event.target.id === "tcRemoved") { tcShowRemoved = event.target.checked; return renderGiveCredit(); }
  const row = event.target.closest("[data-cc-course]");
  if (row) ccMark(row);
});

document.addEventListener("click", async (event) => {
  const pick = event.target.closest("[data-tc-pick]");
  if (pick) {
    tcPicked.push(pick.dataset.tcPick);
    $("tcFind").value = "";
    tcDrawMatches();
    tcDrawPicked();
    return $("tcFind").focus();
  }
  const unpick = event.target.closest("[data-tc-unpick]");
  if (unpick) { tcPicked = tcPicked.filter(k => k !== unpick.dataset.tcUnpick); return tcDrawPicked(); }
  const give = event.target.closest('[data-tc-act="give"]');
  if (give) return tcGive(give);
  const remove = event.target.closest("[data-tc-remove]");
  if (remove) {
    const credit = tcCredits.find(c => c.id === remove.dataset.tcRemove);
    if (!credit || !confirm(`Remove ${credit.course} from ${credit.person_name}'s record? It comes off their training record `
        + "and its hours stop counting. The list keeps a note that it was given and removed.")) return;
    remove.disabled = true;
    const { error } = await db.rpc("remove_training_credit", { credit: credit.id });
    if (error) { remove.disabled = false; return alert(error.message); }
    await Promise.all([loadTrainingCredits(), loadTrainingStatus()]);
    renderGiveCredit();
    return renderTsLive();
  }
  if (event.target.closest('[data-cc-act="save"]')) return ccSave(event.target.closest('[data-cc-act="save"]'));
  if (event.target.closest('[data-cc-act="undo"]')) { ccDirty = {}; return renderCourseCredits(); }
});

// ---- Course Credits ---------------------------------------------------------------------------
//
// Every course's training hours and AGCO credit on one page, to go through
// when AGCO's list changes. A credit already given keeps what it was given
// with; a change here applies to credit given from now on.

function renderCourseCredits() {
  const box = $("courseCredits");
  if (!box) return;
  const problem = (html) => { box.innerHTML = `<div class="sx cab-admin"><section class="sx-panel"><p class="error">${html}</p></section></div>`; };
  if (coursesError) return problem(esc(coursesError));
  if (allCourses.length && !("training_hours" in allCourses[0])) {
    return problem("Run migration 0121_give_credit.sql in the SQL editor, then reload this page.");
  }
  const value = (c, f) => (ccDirty[c.id] && f in ccDirty[c.id]) ? ccDirty[c.id][f] : c[f];
  const changed = Object.keys(ccDirty).length;
  const agco = companyHas("agco"), noHours = allCourses.filter(c => c.is_active && c.training_hours == null).length;
  box.innerHTML = `<div class="sx cab-admin ccx" style="${lit("teal")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Content · Course Credits</span>
        <h2>What each course is worth</h2>
        <p>${agco ? "Every course's training hours, and whether they count toward AGCO's hours, on one page. Go through it when AGCO changes which courses count."
          : "Every course's training hours, on one page."}</p>
      </div>
    </section>
    <div class="sx-tiles" style="--n:${agco ? 3 : 2}">
      ${cabTile("Courses", sxNum(allCourses.length), `${allCourses.filter(c => c.is_active).length} showing in the catalog`, { colour: "teal" })}
      ${agco ? cabTile("AGCO credit", sxNum(allCourses.filter(c => c.counts_for_agco).length), "count toward AGCO's hours", { colour: "slate" }) : ""}
      ${cabTile("No hours", sxNum(noHours), noHours ? "add nothing to anyone's hours" : "Every course has its hours", { colour: noHours ? "amber" : "green" })}
    </div>
    <section class="sx-panel" id="ccPanel" style="${lit("teal")}">
      <header><h3>Every course</h3><span>${changed ? `${changed} not saved yet` : "By category"}</span></header>
      ${allCourses.length ? `<div class="lc-scroll grows"><table class="lc-table cc-table">
        <thead><tr><th>Course</th><th class="num">Training hours</th><th data-feature="agco">AGCO credit</th><th>Last changed</th></tr></thead>
        <tbody>${groupCourses(allCourses).map(([cat, courses]) => `<tr class="cab-group"><td colspan="4">${esc(cat)}</td></tr>
          ${courses.map(c => `<tr data-cc-course="${esc(c.id)}" class="${ccDirty[c.id] ? "cc-dirty" : ""}${c.is_active ? "" : " cc-off"}">
            <td><b>${esc(c.title)}</b>${c.is_active ? "" : ` <span class="badge b-none">Not showing</span>`}
              ${tcCounts(c).map(t => `<small>${esc(t)}</small>`).join("")}</td>
            <td class="num"><input type="number" min="0" max="1000" step="0.5" inputmode="decimal" data-cc="training_hours"
              aria-label="Training hours for ${esc(c.title)}" value="${esc(value(c, "training_hours") ?? "")}"></td>
            <td data-feature="agco"><input type="checkbox" data-cc="counts_for_agco" aria-label="${esc(c.title)} counts as AGCO credit"${value(c, "counts_for_agco") ? " checked" : ""}></td>
            <td><small>${c.credits_changed_at ? `${esc(newsDate(String(c.credits_changed_at).slice(0, 10)))} · ${esc(c.credits_changed_by_name || "")}` : "Not changed yet"}</small></td>
          </tr>`).join("")}`).join("")}</tbody></table></div>` : `<p class="sx-empty">No courses in the catalog yet.</p>`}
      <div class="row cc-bar"><button type="button" data-cc-act="save"${changed ? "" : " disabled"}>${changed
        ? `Save ${changed} ${changed === 1 ? "change" : "changes"}` : "No changes to save"}</button>
        ${changed ? `<button type="button" class="ghost" data-cc-act="undo">Undo changes</button>` : ""}<span class="msg"></span></div>
    </section>
  </div>`;
}

// A row edited: kept until saved, and the button counts it.
function ccMark(row) {
  const course = allCourses.find(c => c.id === row.dataset.ccCourse);
  if (!course) return;
  const hours = row.querySelector('[data-cc="training_hours"]').value;
  const now = { training_hours: hours === "" ? null : Number(hours), counts_for_agco: row.querySelector('[data-cc="counts_for_agco"]').checked };
  const same = (now.training_hours ?? null) === (course.training_hours == null ? null : Number(course.training_hours))
    && now.counts_for_agco === !!course.counts_for_agco;
  if (same) delete ccDirty[course.id]; else ccDirty[course.id] = now;
  row.classList.toggle("cc-dirty", !same);
  const changed = Object.keys(ccDirty).length, button = document.querySelector('[data-cc-act="save"]');
  button.disabled = !changed;
  button.textContent = changed ? `Save ${changed} ${changed === 1 ? "change" : "changes"}` : "No changes to save";
}

async function ccSave(button) {
  const card = $("ccPanel");
  const bad = Object.entries(ccDirty).find(([, v]) => v.training_hours != null && !(v.training_hours >= 0 && v.training_hours <= 1000));
  if (bad) return speak(card, "Training hours are a number from 0 to 1000.", true);
  button.disabled = true;
  speak(card, "Saving…", false);
  for (const [id, row] of Object.entries(ccDirty)) {
    const { data, error } = await db.from("courses").update(row).eq("id", id).select("id");
    if (error || !(data || []).length) {
      button.disabled = false;
      return speak(card, error ? error.message : "Not saved: only the Training Manager changes course credits.", true);
    }
  }
  const saved = Object.keys(ccDirty).length;
  ccDirty = {};
  await loadCourses();
  renderCourseCredits();
  renderCoursesAdmin();
  speak($("ccPanel"), `Saved ${saved} ${saved === 1 ? "course" : "courses"}.`, false);
}

HOW_IT_WORKS.givecredit = () => [
  ["What to use it for", [
    `Anything someone completed that Agri-Barn doesn't already know about: a class kept on paper, a manufacturer's class, one they took at their last job.`,
    `Don't use it for a class on the Class Schedule. Finishing that one on ${cabGoto("grades", "Grade Classes")} gives everyone who passed their credit, and giving it here too would count it twice.`,
    "An online course gives its own credit when someone passes, if its catalog course says so. Those are in the list below, marked <b>Online course</b>."]],
  ["The course", [
    "Pick it from the catalog when you can. Its hours fill themselves in, and only a course from the catalog can do more than add hours.",
    (companyHas("crane_qualification") || companyHas("forklift_certification"))
      && `Under the name it says what else it does: ${[companyHas("crane_qualification") && "<b>Qualifies for crane work</b>", companyHas("forklift_certification") && "<b>Opens the forklift driving test</b>"].filter(Boolean).join(", or ")}. That happens as soon as you give it.`,
    "Any other name can be typed. It goes on their record with the hours you give it, and counts for nothing else."]],
  ["The people", [
    "Search by name, employee number or location, and pick as many as you like: they all get the same course, date and hours.",
    "Someone who doesn't come up isn't on the People list. An owner adds them there first."]],
  ["The date and the hours", [
    `The date is the day they finished it, not today's. It decides which year the hours count in${companyHas("crane_qualification") ? ", and when a crane qualification runs out" : ""}.`,
    "Changing the hours here changes them for this credit only. The course keeps its own.",
    companyHas("agco") && "<b>Counts as AGCO credit</b> puts the hours toward AGCO's yearly requirement. It starts as the catalog has it.",
    "It warns you if someone already has the same course on the same day."]],
  ["Taking one back", [
    "<b>Remove</b> takes the course off their record, and the hours with it. The list keeps a line saying who gave it and who removed it: tick <b>Show removed</b> to see those.",
    companyHas("crane_qualification") && "If it was what qualified them for crane work, they aren't qualified any more, unless they have another.",
    "Only the Training Manager gives or removes credit."]]
];

HOW_IT_WORKS.coursecredits = () => [
  ["What the numbers do", [
    "<b>Training hours</b> are what a course adds to someone's record when they complete it, whether they're graded in a class, pass it online or are given credit by hand.",
    companyHas("agco") && "<b>AGCO credit</b> puts those hours toward AGCO's yearly requirement, so they count in the dealer metric, on Training Status and in the AGCO Training Hours report.",
    "A course with no hours can still be completed. It just adds nothing to anyone's hours."]],
  ["Changing them", [
    "Change as many as you like: each changed line lights up, and nothing is saved until you press <b>Save</b>. <b>Undo changes</b> puts them all back.",
    "Last changed says who changed a course's numbers, and when.",
    `The same boxes are on each course's form in the ${cabGoto("courses", "Course Catalog")}. It's the same number in both places.`]],
  ["What a change doesn't touch", [
    "<b>Credit already given</b> keeps the hours it was given with. A change is for credit given from now on, so nobody's record moves under them.",
    "To correct one that was given wrong, remove it and give it again.",
    "A class already on the Class Schedule keeps the hours it was scheduled with, which can be changed on the class itself."]],
  ["Who can change them", [
    "Only the Training Manager. A course marked <b>Not showing</b> is hidden from the catalog, but can still be given as credit."]]
];
