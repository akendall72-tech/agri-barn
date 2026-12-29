// Course prerequisites
//
// The online courses a class in the Course Catalog asks for first.

// ---- Online prerequisites (migration 0197) -------------------------------------------------
//
// The Training Manager picks them on the course's form in the catalog, and leaves
// the tick on. Until someone has finished them, they can't register for a class of it, and
// neither can their admin register them; the Training Manager can still put
// anyone in. The database holds that rule (register_for_class()); this says so
// before they press anything, with the way to the course. Finished is having
// passed it here, or having the catalog course it counts as on their training
// record. One that isn't published isn't asked for.

// What each catalog course asks for, and whether you've finished it:
// { course_id, online_course_id, title, done, class_ids }.
let cpMine = [];
// Who isn't ready for a class, by class: class id -> Map of People list key -> what's missing.
let cpGaps = {};

const cpFor = (courseId) => cpMine.filter(p => p.course_id === courseId);
const cpForClass = (classId) => cpMine.filter(p => (p.class_ids || []).includes(classId));
// What stands between you and registering. Nothing does for the Training Manager.
const cpWaiting = (classId) => isTrainingManager() ? [] : cpForClass(classId).filter(p => !p.done);
const cpLink = (p) => `course.html?c=${encodeURIComponent(p.online_course_id)}`;

async function loadCoursePrerequisites() {
  const { data, error } = await db.rpc("my_course_prerequisites");
  cpMine = error ? [] : data || [];
}

// Read again, for someone back from taking one. True when something changed.
async function cpRefresh() {
  const was = JSON.stringify(cpMine);
  await loadCoursePrerequisites();
  return JSON.stringify(cpMine) !== was;
}

// The browser can bring the page back from a course just as it was left.
addEventListener("pageshow", (event) => {
  if (event.persisted && ["olt", "openseat", "catalog"].includes(viewShown)) showView(viewShown);
});

// ---- for everyone --------------------------------------------------------------------------

// In place of Register, on a class that asks for something first.
const cpTakeFirstHtml = (waiting) => `<span class="cr-first"><span class="cr-state wait">Before you can register</span>${waiting.map(p =>
  `<a href="${cpLink(p)}">Take ${esc(p.title)} &rarr;</a>`).join("")}</span>`;

// "Asks for Forklift Theory first", under a class's seats, unless the button beside it says so.
function cpClassNoteHtml(classId) {
  const asks = cpWaiting(classId).length ? [] : cpForClass(classId);
  return asks.length ? `<div class="cr-note">Asks for ${asks.map(p => esc(p.title)).join(" and ")} first</div>` : "";
}

// In the catalog, ahead of the prerequisites written in words.
const cpCatalogHtml = (courseId) => cpFor(courseId).map(p => `<li class="cat-online${p.done ? " done" : ""}">${esc(p.title)}, online · ${
  p.done ? "finished" : `<a href="${cpLink(p)}">Take it &rarr;</a>`}</li>`).join("");

// ---- registering other people --------------------------------------------------------------

// Read once a class, when someone starts to look for people for it.
async function cpLoadGaps(classId) {
  if (cpGaps[classId] || !cpForClass(classId).length) return;
  cpGaps[classId] = new Map();
  const { data } = await db.rpc("class_prerequisite_gaps", { target_class: classId });
  cpGaps[classId] = new Map((data || []).map(g => [g.person_key, g.missing || []]));
}
const cpMissing = (classId, personKey) => (cpGaps[classId] && cpGaps[classId].get(personKey)) || [];

// ---- the catalog's form --------------------------------------------------------------------
//
// One list of what people take before the course: courses picked from the
// catalog, and anything typed that isn't a course. It's kept in two places. An
// online course they must finish before registering is a row of
// course_online_prerequisites, the Training Manager's to change. Everything else
// is words in the course's own prerequisites, a course's title or what was
// typed, which the catalog lists and nothing checks; a title that's a course's
// is shown as that course here, and follows it when it's renamed.

// The open form's, in order: { course, online, text, must }: the catalog course,
// the online course people take for it, what it's called, and whether they must
// have finished it.
let cpBefore = [];

const cpSame = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
const cpHas = (list, x) => list.some(y => (x.course && y.course === x.course) || (x.online && y.online === x.online) || cpSame(y.text, x.text));
// Finishing one can only be asked of someone registering for a class.
const cpCanMust = (x) => !!x.online && wtMode() === "in_person";
const cpFromCourse = (k) => ({ course: k.id, online: (wtOf(k) || {}).id || null, text: k.title, must: false });
const cpFromOnline = (o, id) => {
  const k = o && allCourses.find(c => c.id === o.credit_course_id);
  return { course: k ? k.id : null, online: id, text: k ? k.title : o ? o.title : "An online course", must: true };
};
// Whether one course asks for another first, either way it's kept.
const cpAsksFor = (k, first) => (k.prerequisites || []).some(t => cpSame(t, first.title))
  || cuAsked.some(p => p.course_id === k.id && ocCourses.some(o => o.id === p.online_course_id && o.credit_course_id === first.id));

function cpFill(course) {
  cpBefore = (course ? cuAsked.filter(p => p.course_id === course.id) : [])
    .map(p => cpFromOnline(ocCourses.find(o => o.id === p.online_course_id), p.online_course_id))
    .sort((a, b) => a.text.localeCompare(b.text));
  ((course && course.prerequisites) || []).forEach(text => {
    const k = allCourses.find(c => c.id !== editingCourseId && cpSame(c.title, text));
    const o = k ? null : ocCourses.find(c => !c.credit_course_id && cpSame(c.title, text));
    const x = k ? cpFromCourse(k) : { course: null, online: o ? o.id : null, text, must: false };
    if (!cpHas(cpBefore, x)) cpBefore.push(x);
  });
}

function cpStepHtml(x, i) {
  const k = allCourses.find(c => c.id === x.course), o = ocCourses.find(c => c.id === x.online);
  const what = k || o ? [x.online ? `Online, taken here${o && o.kind === "curriculum" ? " (a curriculum)" : ""}` : takenOnline(k) ? "Online, on another website" : "In person",
    k && !k.is_active && !(o && o.is_published) && "hidden from the catalog"].filter(Boolean).join(" · ") : "Not a course in the catalog";
  const can = cpCanMust(x), manager = isTrainingManager();
  const ready = !o || (o.current_version && (o.is_published || cuPlansOf(o.id).some(c => c.is_published)));
  return `<li class="cp-step" data-cp="${i}">
      <div><b>${esc(x.text)}</b><small>${what}</small>
        ${can ? `<label class="tc-check"><input type="checkbox" data-cp-must${x.must ? " checked" : ""}${manager ? "" : " disabled"}>
            They can't register for a class until they've finished it</label>${x.must && !ready
          ? `<small class="cp-wait">It isn't published yet, so it isn't asked for until it is.</small>` : ""}` : ""}</div>
      <button type="button" class="ghost" data-cp-act="remove" aria-label="Take out ${esc(x.text)}"${can && x.must && !manager
        ? ` disabled title="Only the Training Manager takes out one they must finish"` : ""}>Remove</button>
    </li>`;
}

// The catalog, by category, without what's in the list already.
function cpOptionsHtml() {
  const self = allCourses.find(c => c.id === editingCourseId);
  const groups = groupCourses(allCourses.filter(k => k.id !== editingCourseId && !cpHas(cpBefore, cpFromCourse(k)))).map(([category, list]) =>
    `<optgroup label="${esc(category)}">${list.map(k => {
      const after = self && cpAsksFor(k, self);
      return `<option value="c:${esc(k.id)}"${after ? " disabled" : ""}>${esc(k.title)}${takenOnline(k) && !/online/i.test(k.title) ? " · online" : ""}${
        k.is_active ? "" : " · hidden"}${after ? " (it comes after this one)" : ""}</option>`;
    }).join("")}</optgroup>`);
  // Ones no catalog course has, which only a class can ask for.
  const loose = wtMode() !== "in_person" || !isTrainingManager() ? [] : ocCourses.filter(o => !o.local && o.current_version
    && !allCourses.some(k => k.id === o.credit_course_id) && (o.is_published || !cuPlansOf(o.id).length) && !cpHas(cpBefore, cpFromOnline(o, o.id)));
  if (loose.length) groups.push(`<optgroup label="Online courses not in the catalog">${loose.map(o =>
    `<option value="o:${esc(o.id)}">${esc(o.title)}</option>`).join("")}</optgroup>`);
  return groups.join("");
}

function cpDraw(focus) {
  const box = $("courseBefore");
  if (!box) return;
  const typed = $("cpWords") ? $("cpWords").value : "", options = cpOptionsHtml();
  const self = allCourses.find(c => c.id === editingCourseId), after = self ? allCourses.filter(k => k.id !== self.id && cpAsksFor(k, self)) : [];
  const musts = cpBefore.some(cpCanMust);
  box.innerHTML = `
    <p class="note ca-help">Pick the courses someone takes <b>before</b> this one. Leave it empty if anyone can take it.</p>
    <div class="cp-path">
      <p class="cp-when">First</p>
      ${cpBefore.length ? `<ol class="cp-steps">${cpBefore.map(cpStepHtml).join("")}</ol>` : `<p class="cp-none">Nothing: anyone can take it</p>`}
      <div class="cp-add">
        <div><label for="cpPick">Add a course they take first</label>
          <select id="cpPick"${options ? "" : " disabled"}><option value="">${options ? "Choose a course…" : "No other courses in the catalog"}</option>${options}</select></div>
        <div><label for="cpWords">Or something that isn't a course</label>
          <div class="ca-audience-add"><input type="text" id="cpWords" maxlength="200" placeholder="Current 609 certification" value="${esc(typed)}">
            <button type="button" class="pdf" data-cp-act="words">Add</button></div></div>
      </div>
      <p class="cp-when">Then</p>
      <div class="cp-this"><small>This course</small><b id="cpThis"></b></div>
    </div>
    ${cpBefore.length ? `<p class="note ca-help">People see ${cpBefore.length === 1 ? "it" : "these"} under Prerequisites in the catalog. ${musts
      ? `One that's ticked also stops them registering until they've finished it, and stops their admin registering them; the Training Manager can still put anyone in.
        The rest are only listed: nothing stops anyone.${isTrainingManager() ? "" : " Only the Training Manager changes the ticks."}`
      : "Nothing stops anyone taking this one without them."}</p>` : ""}
    ${after.length ? `<p class="note ca-help">The other way round, this course is taken first for <b>${after.map(k => esc(k.title)).join("</b>, <b>")}</b>.
      Change that on ${after.length === 1 ? "its" : "their"} own form.</p>` : ""}`;
  cpNameThis();
  const el = focus && box.querySelector(focus);
  if (el) el.focus();
}
const cpNameThis = () => { if ($("cpThis")) $("cpThis").textContent = $("courseTitle").value.trim() || "The one you're adding"; };

function cpAddWords() {
  const text = $("cpWords").value.trim().replace(/\s+/g, " ");
  $("cpWords").value = "";
  if (!text) return;
  const k = allCourses.find(c => c.id !== editingCourseId && cpSame(c.title, text));
  cpAdd(k ? cpFromCourse(k) : { course: null, online: null, text, must: false });
}
// An online one stops people registering unless that's unticked.
function cpAdd(x) {
  if (cpHas(cpBefore, x)) return;
  x.must = cpCanMust(x) && isTrainingManager();
  cpBefore.push(x);
}

$("courseEditor").addEventListener("change", (event) => {
  const el = event.target;
  if (el.id === "cpPick" && el.value) {
    const [kind, id] = [el.value.slice(0, 1), el.value.slice(2)];
    cpAdd(kind === "c" ? cpFromCourse(allCourses.find(k => k.id === id)) : cpFromOnline(ocCourses.find(o => o.id === id), id));
    cpDraw("#cpPick");
  } else if (el.matches("[data-cp-must]")) {
    const i = Number(el.closest("[data-cp]").dataset.cp);
    cpBefore[i].must = el.checked;
    cpDraw(`[data-cp="${i}"] [data-cp-must]`);
  }
});
$("courseEditor").addEventListener("input", (event) => { if (event.target.id === "courseTitle") cpNameThis(); });
$("courseEditor").addEventListener("keydown", (event) => {
  if (event.target.id !== "cpWords" || event.key !== "Enter") return;
  event.preventDefault();
  cpAddWords();
  cpDraw("#cpWords");
});
$("courseEditor").addEventListener("click", (event) => {
  const button = event.target.closest("[data-cp-act]");
  if (!button) return;
  if (button.dataset.cpAct === "words") cpAddWords();
  else cpBefore.splice(Number(button.closest("[data-cp]").dataset.cp), 1);
  cpDraw(button.dataset.cpAct === "words" ? "#cpWords" : "#cpPick");
});

// What the course's own row keeps: everything but the ones they must finish,
// which the catalog lists by themselves. Something typed and not added counts.
function cpWordsToSave() {
  cpAddWords();
  return uniqueText(cpBefore.filter(x => !(x.must && cpCanMust(x))).map(x => x.text));
}

// Saves the ones they must finish. What went wrong, or null.
async function cpSaveForm(courseId) {
  if (!isTrainingManager()) return null;
  const online = cpBefore.filter(x => x.must && cpCanMust(x)).map(x => x.online).sort();
  const was = cuAsked.filter(p => p.course_id === courseId).map(p => p.online_course_id).sort();
  if (online.join() === was.join()) return null;
  const { error } = await db.rpc("set_course_prerequisites", { catalog_course: courseId, online });
  if (error) return error.message;
  cuAsked = cuAsked.filter(p => p.course_id !== courseId).concat(online.map(id => ({ course_id: courseId, online_course_id: id })));
  cpGaps = {};
  await loadCoursePrerequisites();
  return null;
}

// A course with a new title is renamed in the lists it's in. What went wrong, or null.
async function cpRename(id, was, title) {
  if (!was || was === title) return null;
  for (const k of allCourses.filter(c => c.id !== id && (c.prerequisites || []).some(t => cpSame(t, was)))) {
    const { error } = await db.from("courses").update({ prerequisites: k.prerequisites.map(t => cpSame(t, was) ? title : t) }).eq("id", k.id);
    if (error) return error.message;
  }
  return null;
}
