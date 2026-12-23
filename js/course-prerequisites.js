// Course prerequisites
//
// The online courses a class in the Course Catalog asks for first.

// ---- Online prerequisites (migration 0197) -------------------------------------------------
//
// The Training Manager ticks them on the course's form in the catalog. Until
// someone has finished them, they can't register for a class of it, and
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

// Curriculums and courses that are listed by themselves; a curriculum's
// modules only when one is ticked already.
function cpFormHtml(courseId) {
  if (!cuReady) return `<p class="note">Run migration 0197_curriculums.sql in the SQL editor to use online courses here.</p>`;
  const ticked = new Set(cuAsked.filter(p => p.course_id === courseId).map(p => p.online_course_id));
  const list = ocCourses.filter(c => ticked.has(c.id) || (c.current_version && (c.is_published || !cuPlansOf(c.id).length)));
  if (!list.length) return `<p class="note">No online courses yet. Add them on this dashboard, under Online Courses.</p>`;
  const off = isTrainingManager() ? "" : " disabled";
  return list.map(c => `<label class="tc-check"><input type="checkbox" data-cp-online="${esc(c.id)}"${ticked.has(c.id) ? " checked" : ""}${off}>
      ${esc(c.title)}${c.kind === "curriculum" ? " (curriculum)" : ""}${c.is_published || cuPlansOf(c.id).some(k => k.is_published) ? "" : " · not published, so not asked for yet"}</label>`).join("");
}

// Saves the ticks for a course. What went wrong, or null.
async function cpSaveForm(box, courseId) {
  if (!cuReady || !isTrainingManager()) return null;
  const online = [...box.querySelectorAll("[data-cp-online]:checked")].map(el => el.dataset.cpOnline).sort();
  const was = cuAsked.filter(p => p.course_id === courseId).map(p => p.online_course_id).sort();
  if (online.join() === was.join()) return null;
  const { error } = await db.rpc("set_course_prerequisites", { catalog_course: courseId, online });
  if (error) return error.message;
  cuAsked = cuAsked.filter(p => p.course_id !== courseId).concat(online.map(id => ({ course_id: courseId, online_course_id: id })));
  cpGaps = {};
  await loadCoursePrerequisites();
  return null;
}
