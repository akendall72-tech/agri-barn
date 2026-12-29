// The online half of a catalog course
//
// What people take when a course in the catalog is Online, built in its form.

// ---- What people take ----------------------------------------------------------------------
//
// An Online catalog course and the online course people take are one thing to
// whoever builds it, so they're made and changed in one form: the Course
// Catalog's, on the Training dashboard. Underneath they're two rows that are
// kept together: the online course's credit_course_id names its catalog course
// (0197), which is also what puts it on training records when it's finished,
// and its title, description and whether people can see it follow the form's.
//
// Picking Online asks what people take: a curriculum (curriculums.js), videos,
// documents and a test or a SCORM file (online-courses.js), or nothing here,
// for a course on another website that the catalog only lists.
//
// An online course no Online catalog course has, as every one was before this,
// is listed over the catalog, to be put in it or deleted.

// The one in the open form: its kind ("" until picked, or "elsewhere"), its
// online course's id, and whether its file was uploaded since the form opened.
let wtPart = { kind: "", id: null, fresh: false };
let wtShown = "";          // the mode the form's boxes were last filled in for
let wtSource = null;       // the catalog course the form was filled in from
let wtLooseOpen = false;

const WT_KINDS = [
  ["curriculum", "A curriculum", "Several modules put together as one course: SCORM files, videos, documents and tests, with a final exam if you want one"],
  ["built", "Videos, documents and a test", "YouTube videos to watch, PDFs to read and questions you write here, in any mix"],
  ["scorm12", "One SCORM file", "A single zip from Captivate or another authoring tool"],
  ["elsewhere", "It's on another website", "The catalog only lists it, and you give the credit yourself on Give Credit"]
];
const wtKindName = (kind) => (WT_KINDS.find(([k]) => k === kind) || [])[1] || "";

// The online course that's a catalog course's, if it has one here.
const wtOf = (course) => course ? ocCourses.filter(o => !o.local && o.credit_course_id === course.id)
  .sort((a, b) => b.is_published - a.is_published || !!b.current_version - !!a.current_version || a.title.localeCompare(b.title))[0] || null : null;
const wtCourse = () => ocCourses.find(c => c.id === wtPart.id) || null;
const wtIsOnline = () => $("courseEditor").querySelector('[name="courseTaken"]:checked').value === "online";
// in_person, here (taken on this page and in the app), or elsewhere.
const wtMode = () => !wtIsOnline() ? "in_person" : wtPart.kind === "elsewhere" ? "elsewhere" : "here";

// "3 finished · 2 in progress"
function wtTaken(c) {
  const all = ocAttempts.filter(a => a.course_id === c.id);
  const people = (pred) => new Set(all.filter(pred).map(a => a.user_id)).size;
  const done = people(a => a.completed_at), going = people(a => !a.completed_at && !["failed", "not attempted"].includes(a.status));
  return done || going ? `${done} finished · ${going} in progress` : "Nobody has taken it yet";
}
const wtFacts = (c) => c.kind === "curriculum" ? cuCount(cuModulesOf(c.id).length, "module") : cuFacts(c);

// ---- opening and leaving the form ----------------------------------------------------------

// For the course the form was just filled in with. `attach` is an online course
// being put in the catalog; `online` opens an in-person one as Online.
function wtFill(course, { copy = false, attach = null, online = false } = {}) {
  wtDrop();
  wtSource = course;
  const taken = !!attach || online || takenOnline(course);
  $("courseEditor").querySelector(`[name="courseTaken"][value="${taken ? "online" : "in_person"}"]`).checked = true;
  const o = attach || (taken && !copy ? wtOf(course) : null);
  if (o) wtPart = { kind: o.kind, id: o.id, fresh: false };
  else if (takenOnline(course) && !copy) wtPart.kind = "elsewhere";
  wtShow();
}

// Something in it that closing the form would lose.
const wtUnsaved = () => !!wtPart.fresh || Object.values(cuDrafts).some(d => cuKey(d) !== d.was)
  || Object.values(ocEdits).some(d => ocKey(d) !== d.was);

// True when it's all right to leave what's being built.
function wtMayLeave() {
  if (ocBusy) { speak($("courseEditor"), "An upload is still going. Wait for it to finish.", true); return false; }
  return !wtUnsaved() || confirm("Leave without saving what people take? Tests and changes you haven't saved go. "
    + "SCORM files you uploaded are kept, under Online courses not in the catalog.");
}

function wtDrop() {
  ocCourses = ocCourses.filter(c => !c.local);
  ocLocal = [];
  ocEdits = {};
  cuDrafts = {};
  wtPart = { kind: "", id: null, fresh: false };
  wtShown = "";
}

// ---- drawing it ----------------------------------------------------------------------------

// The form as this kind of course needs it: what doesn't apply is put away,
// and the boxes that mean something else online say so.
function wtShow(focus) {
  const editor = $("courseEditor"), mode = wtMode(), c = wtCourse(), course = wtSource;
  editor.querySelectorAll("[data-when]").forEach(el => el.classList.toggle("hidden", !el.dataset.when.split(" ").includes(mode)));
  $("courseShowingLabel").textContent = mode === "here" ? "Who can see it" : "Showing in the catalog";
  const [yes, no] = $("courseShowing").options;
  yes.text = mode === "here" ? "Everyone: they can take it now" : "Yes";
  no.text = mode === "here" ? "Nobody yet: it's a draft" : "No, hidden";
  if (mode !== wtShown) {
    wtShown = mode;
    $("courseShowing").value = (mode === "here" ? c && c.is_published : !course || course.is_active) ? "yes" : "no";
    $("courseForklift").checked = mode === "here" ? !!c && c.purpose === "forklift" : !!course && !!course.counts_for_forklift;
  }
  const other = ocCourses.find(x => x.purpose === "forklift" && x.id !== wtPart.id);
  cpDraw();
  $("courseForkliftOther").textContent = other ? ` Only one online course can be the one: ticking this takes it off ${other.title}.` : "";
  wtDraw(focus);
}

function wtDraw(focus) {
  const box = $("courseTakes");
  if (!box) return;
  if (!wtIsOnline()) { box.innerHTML = ""; return; }
  const c = wtCourse(), kept = c && c.current_version && !wtPart.fresh;
  // A SCORM file can't be picked by a company without SCORM, or with all it can have (0206).
  const stop = wtPart.kind === "scorm12" ? "" : ocScormStop();
  box.innerHTML = `${kept ? wtKeptHtml(c) : `<div class="cab-choices" role="radiogroup" aria-labelledby="courseTakesLabel">${WT_KINDS.map(([kind, title, sub]) => {
      const no = kind === "scorm12" && stop;
      return `<label class="cs-who-option${no ? " off" : ""}"><input type="radio" name="courseTakes" value="${kind}"${wtPart.kind === kind ? " checked" : ""}${no ? " disabled" : ""}>
        <span><b>${title}</b><small>${no || sub}</small></span></label>`;
    }).join("")}</div>`}
    ${wtBodyHtml(c)}
    <div class="oc-progress" id="ocProgress" role="status"${ocBusy ? "" : " hidden"}>${esc(ocBusy || "")}</div>`;
  const el = focus && box.querySelector(focus);
  if (el) el.focus();
}

// One that's saved already: what it is, and how it's going.
function wtKeptHtml(c) {
  const v = ocVersion(c), done = ocAttempts.some(a => a.course_id === c.id && a.completed_at);
  return `<div class="wt-kept">
      <div><b>${esc(wtKindName(c.kind))}</b>
        <span>${esc(wtFacts(c))} · saved ${esc(newsDate(v ? v.uploaded_at : c.updated_at))}${v && v.uploaded_by_name ? ` by ${esc(v.uploaded_by_name)}` : ""}</span>
        <span>${wtTaken(c)}</span></div>
      <a class="pdf" href="${ocLink(c)}" target="_blank" rel="noopener">Open it</a>
    </div>
    ${done && c.credit_course_id !== editingCourseId ? `<p class="note">People finished it before it was in the catalog. It goes on training records from the
      next person to finish; for the ones who already have, use <b>Give Credit</b>.</p>` : ""}`;
}

function wtBodyHtml(c) {
  if (wtPart.kind === "curriculum" && c) {
    return cuDrafts[c.id] ? `<div class="cu-plan">${cuPlanInner(c.id)}</div>`
      : `${cuPlanHtml(c)}<button type="button" class="pdf" data-wt-act="change">Change the modules</button>`;
  }
  if (wtPart.kind === "built" && c) {
    return ocEdits[c.id] ? ocBuildHtml(c.id) : `<button type="button" class="pdf" data-wt-act="change">Change what's in it</button>`;
  }
  if (wtPart.kind === "scorm12") {
    const v = c && ocVersion(c), stop = ocScormStop(!!c);
    return `<div class="cab-drop${v ? " picked" : ""}">
        <div class="cab-drop-text"><b>${v ? esc(v.title || c.title) : "Choose the zip"}</b>
          <small>${v ? `Version ${v.version} · ${ocBytes(v.total_bytes)}${v.mastery_score != null ? ` · passing score ${esc(v.mastery_score)}` : ""}. A newer zip is
              what people get as soon as it's uploaded; anyone partway through finishes the one they started.`
            : `Published for <b class="wt-in">SCORM 1.2</b> (in Captivate: Publish, SCORM 1.2, zipped). Up to ${SCORM_MAX_MB} MB
              unzipped, and ${PLAN_FILE_MB} MB for any one file inside. ${ocScormUsed()}`}</small></div>
        ${stop ? "" : `<div class="cab-drop-do"><label class="pdf oc-upload">${v ? "Upload a newer zip" : "Choose the zip"}<input type="file" accept=".zip,application/zip" data-wt-act="zip" hidden></label></div>`}
      </div>
      ${stop && c ? `<p class="note">${stop} This one stays, and people can still take it.</p>` : ""}
      ${c ? ocOldVersions(c) : ""}`;
  }
  return "";
}

// ---- changing it ---------------------------------------------------------------------------

function wtPick(kind) {
  if (kind === wtPart.kind) return;
  if (!wtMayLeave()) return wtDraw();
  wtDrop();
  wtPart.kind = kind;
  if (kind === "curriculum") cuDrafts[wtPart.id = ocStart(kind).id] = cuBlankDraft();
  if (kind === "built") ocEdits[wtPart.id = ocStart(kind).id] = ocBlankDraft();
  wtShow(`[name="courseTakes"][value="${kind}"]`);
}

// A newer zip for a course that's here already, by itself or as a module.
async function wtNewer(c, file) {
  const sent = await ocUpload(file, c);
  wtDraw();
  if (sent) speak($("courseEditor"), `Version ${sent.version} of ${c.title} is up. Anyone partway through finishes the version they started.`, false);
}

async function wtZip(file) {
  const c = wtCourse(), title = $("courseTitle");
  if (c) return wtNewer(c, file);
  const sent = await ocUpload(file, null);
  if (!sent) return wtDraw();
  wtPart = { kind: "scorm12", id: sent.id, fresh: true };
  if (!title.value.trim()) title.value = wtCourse().title;
  wtDraw();
  speak($("courseEditor"), "Uploaded. Nobody can see it until you save the course and set Who can see it to Everyone.", false);
}

$("admin").addEventListener("change", (event) => {
  const el = event.target;
  if (el.name === "courseTaken") {
    // An in-person course that an online one already counts as takes it on.
    const o = wtIsOnline() && !wtPart.kind && wtOf(allCourses.find(k => k.id === editingCourseId));
    if (o) wtPart = { kind: o.kind, id: o.id, fresh: false };
    return wtShow();
  }
  if (el.name === "courseTakes") return wtPick(el.value);
  if (el.dataset.wtAct === "zip" && el.files[0]) {
    const file = el.files[0];
    el.value = "";
    wtZip(file);
  }
});

$("admin").addEventListener("click", async (event) => {
  const b = event.target.closest("[data-wt-act]");
  if (!b || b.tagName === "INPUT") return;
  const act = b.dataset.wtAct;
  if (act === "change") {
    const c = wtCourse();
    if (c.kind === "curriculum") cuDrafts[c.id] = cuDraftOf(c);
    else if (!await ocFillEditor(c, $("courseEditor"))) return;
    return wtDraw(c.kind === "curriculum" ? '.cu-mods [data-cu="title"]' : '.oc-build input');
  }
  const row = b.closest("[data-oc-course]"), c = row && ocCourses.find(x => x.id === row.dataset.ocCourse);
  if (!c) return;
  if (act === "put-in") return caOpenForm(null, { attach: c });
  if (act === "make-online") return caOpenForm(allCourses.find(k => k.id === c.credit_course_id), { online: true });
  if (act === "delete") {
    const said = await ocDeleteCourse(c, row);
    if (said === null) return;
    caSaid = said;
    renderCoursesAdmin();
  }
});

$("admin").addEventListener("toggle", (event) => {
  if (event.target.id === "courseLooseDrop") wtLooseOpen = event.target.open;
}, true);

// ---- saving it -----------------------------------------------------------------------------

// What stops the form being saved, or null.
function wtProblem(title, description) {
  if (ocBusy) return "Files are still uploading. Wait for them to finish, then save.";
  if (!wtIsOnline() || wtPart.kind === "elsewhere") return null;
  if (!wtPart.kind) return "Pick what people take. If it isn't taken here, pick It's on another website.";
  if (title.length > 160) return "An online course's title can be up to 160 letters.";
  if (description.length > 2000) return "An online course's description can be up to 2,000 letters.";
  if (!wtCourse()) return "Choose the SCORM zip first.";
  return null;
}

// Its modules, or its videos, documents and test, ahead of the catalog's own row, so the
// catalog never lists one with nothing in it. What to add to what's said, or
// null when it wasn't saved, having said why.
async function wtSavePart(editor, title) {
  const c = wtCourse(), d = cuDrafts[c.id], e = ocEdits[c.id];
  let says = "";
  if (c.local) c.title = title;
  if (d && (c.local || cuKey(d) !== d.was || d.modules.some(m => ocEdits[m.id]))) {
    const finished = await cuSave(c, editor);
    if (finished === null) return null;
    if (finished) says = ` That finished it for ${finished} ${finished === 1 ? "person" : "people"} who had done enough.`;
  } else if (e && (c.local || ocKey(e) !== e.was)) {
    const made = await ocSaveBuild(c, editor);
    if (made === null) return null;
    if (made.fresh) says = ` It's version ${made.version}: anyone partway through finishes the one they started, and passes so far stay.`;
  }
  delete cuDrafts[c.id];
  delete ocEdits[c.id];
  await loadOnlineCourses();
  wtDraw();
  return says;
}

// Puts the online course with its catalog course, and people can see it or not.
// What went wrong, or null.
async function wtLink(courseId, { title, description, open, forklift }) {
  const c = wtCourse();
  // Only one course opens the forklift driving test.
  if (forklift && c.purpose !== "forklift") {
    const off = await db.from("online_courses").update({ purpose: null }).eq("purpose", "forklift").neq("id", c.id);
    if (off.error) return off.error.message;
  }
  const { error } = await db.from("online_courses").update({ title, description, is_published: open,
    purpose: forklift ? "forklift" : null, credit_course_id: courseId }).eq("id", c.id);
  return error ? error.message : null;
}

// A course that had an online part and is being saved without one. False when
// it shouldn't be.
function wtMayUnlink(o, editor) {
  if (o.purpose === "forklift") {
    speak(editor, "This is the online course that opens the forklift driving test. Untick that and save first.", true);
    return false;
  }
  return confirm(`People take "${o.title}" online now. Saving this takes it off Online Courses. It isn't deleted: it's kept under `
    + "Online courses not in the catalog, with everyone's results on it. Save anyway?");
}
async function wtUnlink(o) {
  const { error } = await db.from("online_courses").update({ credit_course_id: null, is_published: false }).eq("id", o.id);
  return error ? error.message : null;
}

// ---- over the catalog ----------------------------------------------------------------------

// Online courses that aren't an Online catalog course's, leaving out modules
// people only reach through their curriculum.
function wtLoose() {
  const listed = new Set(allCourses.filter(takenOnline).map(wtOf).filter(Boolean).map(o => o.id)), held = cuHeld();
  return ocCourses.filter(c => !c.local && !listed.has(c.id) && !held.has(c.id) && c.id !== wtPart.id
    && (c.is_published || !cuPlansOf(c.id).length))
    .sort((a, b) => b.is_published - a.is_published || a.title.localeCompare(b.title, undefined, { numeric: true }));
}

function wtLooseHtml() {
  const list = wtLoose();
  if (!list.length) return "";
  return `<section class="sx-panel wt-loose" style="--accent:var(--lit-amber)">
      <details id="courseLooseDrop"${wtLooseOpen ? " open" : ""}>
        <summary><h3>Online courses not in the catalog</h3><span>${list.length}</span></summary>
        <p class="note">Put one in the catalog to change it, or to have it go on training records when someone finishes it. The ones
          marked Published are in everyone's Online Courses now, and stay there.</p>
        <div class="ca-courses">${list.map(wtLooseRow).join("")}</div>
      </details>
    </section>`;
}

function wtLooseRow(c) {
  const k = allCourses.find(x => x.id === c.credit_course_id), inside = cuPlansOf(c.id);
  return `<article class="ca-course" data-oc-course="${esc(c.id)}">
    <div class="ca-main">
      <div class="ca-head"><b>${esc(c.title)}</b>${c.is_published ? `<span class="ca-tag agco">Published</span>` : `<span class="ca-tag off">Not published</span>`}
        ${c.purpose === "forklift" ? `<span class="ca-tag fk">Forklift driving test</span>` : ""}</div>
      <div class="ca-meta"><span>${icon("monitor", 14)}${esc(wtKindName(c.kind))}</span><span>${esc(wtFacts(c))}</span><span>${wtTaken(c)}</span></div>
      ${k ? `<p class="note">Finishing it counts as <b>${esc(k.title)}</b>, which the catalog has as In person. If they're the same course, make that one
        Online. If that one is a class, put this one in the catalog by itself.</p>` : ""}
      ${inside.length ? `<p class="note">Also a module of ${inside.map(p => `<b>${esc(p.title)}</b>`).join(" and ")}.</p>` : ""}
    </div>
    <div class="ca-do">
      ${k ? `<button type="button" class="pdf" data-wt-act="make-online">Make that one Online</button>` : ""}
      ${c.current_version ? `<button type="button" class="pdf" data-wt-act="put-in">Put it in the catalog</button>
        <a class="pdf" href="${ocLink(c)}" target="_blank" rel="noopener">Open it</a>` : ""}
      <button type="button" class="pdf" data-wt-act="delete">Delete</button>
    </div>
    <span class="msg"></span>
  </article>`;
}

// Nothing opens the forklift driving test, so nobody can be given one.
const wtForkliftHtml = () => ocCourses.length && !ocCourses.some(c => c.purpose === "forklift" && c.is_published)
  && !allCourses.some(c => c.counts_for_forklift) && companyHas("forklift_certification")
  ? `<section class="sx-panel" style="--accent:var(--lit-amber)"><header><h3>Nobody can take the forklift driving test yet</h3></header>
      <p class="note">Passing a course is what lets someone take it. Edit the forklift course, online or in person, and tick the
        <b>Forklift</b> box under Credit.</p></section>` : "";
