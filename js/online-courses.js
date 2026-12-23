// Online Courses
//
// Courses taken right on the page, and adding and updating them.

// ---- Online courses (migration 0091) -------------------------------------------------------
//
// SCORM 1.2 courses, taken in the app or here: Online Courses in the Training
// Center lists them with where each person stands, and opens course.html to
// play one. Training Managers add and update them on the Training dashboard
// by uploading the zip the authoring tool publishes: the page unzips it right
// here, reads the manifest for the title and the page it starts on, and puts
// every file in the private online-courses bucket under <course>/<version>/. A new
// upload is a new version; anyone partway through finishes the old one.
//
// Or made right here (0181): a YouTube video and a test of multiple choice,
// select all that apply, and true or false questions, with a pass mark (80%
// unless set). The right answers stay on the database: course.html asks
// online_course_test() for the questions without them, and
// finish_online_course_test() marks the answers and records the result. Saving
// a course nobody has opened changes it; once someone has, it's the next
// version, as an upload is.
//
// Or a curriculum (0197): a list of the others, its modules, in curriculums.js.
// A module that isn't published by itself is reached only through its
// curriculum, so it isn't listed here for everyone.

let ocCourses = [], ocVersions = [], ocAttempts = [], ocError = null, ocNotSetUp = false;
let ocBusy = null;               // { courseId, text } while an upload runs
// Courses made here can be (0181 run), and the drafts being edited, by course id.
let ocBuiltReady = true, ocEdits = {};
// A title, description or tick changed but not saved yet, by course id, so
// drawing the page again while its editor is open doesn't lose it.
let ocTyped = {};
const OC_PASS_DEFAULT = 80;
// The Supabase plan's limit on one file (core.js). A bigger one is refused before anything uploads.
const OC_FILE_LIMIT = PLAN_FILE_MB * 1024 * 1024;

async function loadOnlineCourses() {
  const columns = "course_id, version, title, launch_path, mastery_score, total_bytes, uploaded_at, uploaded_by_name";
  // Before 0181 there's no video or question count to ask for.
  const readVersions = async () => {
    const both = await db.from("online_course_versions").select(`${columns}, youtube_id, question_count`);
    ocBuiltReady = !(both.error && /youtube_id|question_count/.test(both.error.message));
    return ocBuiltReady ? both : db.from("online_course_versions").select(columns);
  };
  const [courses, versions, attempts] = await Promise.all([
    db.from("online_courses").select("*").order("sort_order").order("title"),
    readVersions(),
    allRows(() => db.from("online_course_attempts").select("id, course_id, version, user_id, status, score_raw, score_max, started_at, updated_at, completed_at, total_seconds")
      .order("started_at", { ascending: false }).order("id")),
    loadCurriculums()
  ]);
  const err = courses.error || versions.error || attempts.error;
  if (err) {
    ocError = err.message || "unknown";
    ocNotSetUp = /does not exist|schema cache/i.test(ocError);
    return;
  }
  ocError = null; ocNotSetUp = false;
  ocCourses = courses.data || [];
  ocVersions = versions.data || [];
  ocAttempts = attempts.data || [];
}

const ocVersion = (c, v = c.current_version) => ocVersions.find(x => x.course_id === c.id && x.version === v);
const ocMine = (c) => ocAttempts.filter(a => a.course_id === c.id && a.user_id === me.id);
const ocBytes = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const ocLink = (c) => `course.html?c=${encodeURIComponent(c.id)}`;

// Where this person stands: passed (and when), partway, didn't pass, or not started.
function ocStanding(c) {
  const mine = ocMine(c);
  const done = mine.filter(a => a.completed_at).sort((a, b) => b.completed_at.localeCompare(a.completed_at))[0];
  const last = mine[0];
  if (last && !["passed", "completed", "failed"].includes(last.status) && last.status !== "not attempted") {
    return { kind: "going", label: `In progress · last opened ${newsDate(last.updated_at)}`, action: "Resume", done };
  }
  if (done) return { kind: "done", label: `${done.status === "completed" ? "Completed" : "Passed"} ${newsDate(done.completed_at)}${
    done.score_raw != null && done.score_max ? ` · ${Math.round(done.score_raw / done.score_max * 100)}%` : ""}`, action: "Take it again", done };
  if (last && last.status === "failed") {
    // A test with a limit on tries (0197).
    const left = (cuTries[c.id] || {}).tries_left;
    if (left === 0) return { kind: "failed", label: "No tries left · the Training Manager can give you more", action: null };
    return { kind: "failed", label: left == null ? "Not passed yet · take it again" : `Not passed yet · ${cuTriesText(left)} left`, action: "Take it again" };
  }
  if (last) return { kind: "going", label: "Started", action: "Resume" };
  return { kind: "new", label: "Not started", action: "Start" };
}

// ---- Online Courses, in the Training Center ------------------------------------------------

function onlineCoursesView() {
  setTimeout(async () => { await loadOnlineCourses(); const box = $("ocList"); if (box) box.innerHTML = ocListHtml(); });
  return hero("Online Courses", "Courses you take right here or in the app. Your place is saved as you go, so you can stop and pick up again on any device.")
    + `<div class="oc" id="ocList">${ocListHtml()}</div>`;
}

function ocListHtml() {
  if (ocNotSetUp) return `<div class="ev-card ev-note" style="${lit("teal")}"><b>Not switched on yet</b><p>Online courses open once the database is ready for them.</p></div>`;
  if (ocError) return `<div class="ev-card ev-note" style="${lit("red")}"><b>Couldn't load the courses</b><p>Try again in a minute.</p></div>`;
  const list = ocCourses.filter(c => c.is_published && c.current_version);
  if (!list.length) return `<div class="ev-card ev-note" style="${lit("teal")}"><b>No courses yet</b><p>New courses show up here as soon as they're added.</p></div>`;
  return list.map(c => {
    if (c.kind === "curriculum") return cuCardHtml(c);
    const s = ocStanding(c);
    return `<div class="cab-card oc-card${s.kind === "done" ? " done" : ""}" style="${lit(s.kind === "done" ? "green" : c.purpose === "forklift" ? "amber" : "teal")}">
      <div class="oc-main">
        ${c.purpose === "forklift" ? `<span class="cab-tag">Forklift certification</span>` : ""}
        <b>${esc(c.title)}</b>
        ${c.description ? `<p>${esc(c.description)}</p>` : ""}
        ${c.kind === "built" ? `<span class="oc-meta">${esc(ocBuiltSummary(ocVersion(c), c))}</span>` : ""}
        <span class="oc-state ${s.kind}">${esc(s.label)}</span>
      </div>
      ${s.action ? `<a class="oc-go" href="${ocLink(c)}">${esc(s.action)} &rarr;</a>` : ""}
    </div>`;
  }).join("");
}

// ---- the Training dashboard: adding and updating courses -----------------------------------

function renderOltAdmin() {
  const host = $("oltAdmin");
  if (!host) return;
  if (ocNotSetUp || ocError) {
    host.innerHTML = `<div class="card"><p class="error">${ocNotSetUp
      ? "Run migration 0091_online_courses.sql in the SQL editor, then reload this page." : esc(ocError || "")}</p></div>`;
    return;
  }
  host.innerHTML = `<div class="card oc-admin">
      <h2>Add a course</h2>
      <div class="oc-ways">
        <div class="oc-way">
          <h3>Build a curriculum</h3>
          <p class="note">One course made of modules: SCORM uploads, courses made here and tests, each required or optional, with a
            final exam if you want one. You say what finishing it takes.</p>
          ${cuReady ? `<button type="button" data-oc-act="plan">${icon("plus", 15)}Build a curriculum</button>`
            : `<p class="note"><b>Run migration 0197_curriculums.sql in the SQL editor first.</b></p>`}
        </div>
        <div class="oc-way">
          <h3>Make one here</h3>
          <p class="note">A YouTube video and a test, made right on this page: multiple choice, select all that apply, and true or
            false. The test is marked on the database, never on the person's phone or computer, and they pass with
            ${OC_PASS_DEFAULT}% unless you set another mark.</p>
          ${ocBuiltReady ? `<button type="button" data-oc-act="make">${icon("plus", 15)}Make a course</button>`
            : `<p class="note"><b>Run migration 0181_course_made_here.sql in the SQL editor first.</b></p>`}
        </div>
        <div class="oc-way wide">
          <h3>Upload a SCORM course</h3>
          <p class="note">The zip your authoring tool publishes for <b>SCORM 1.2</b> (Captivate: Publish → SCORM 1.2, zipped).
            The page reads the course's title and the page it starts on. Each file in it can be up to ${PLAN_FILE_MB} MB on the
            current Supabase plan; a bigger video needs a lower quality setting when it's published. Modules of a curriculum can
            be uploaded from inside it, several at once.</p>
          <div class="row">
            <input type="file" id="ocNewZip" accept=".zip,application/zip" style="max-width:420px;margin:0">
            <button type="button" data-oc-act="add">Upload the course</button>
          </div>
          <div class="oc-progress" id="ocProgress-new"${ocBusy && ocBusy.courseId === "new" ? "" : " hidden"}>${ocBusy && ocBusy.courseId === "new" ? esc(ocBusy.text) : ""}</div>
        </div>
      </div>
      <p class="note" style="margin:10px 0 0">Either way it's added unpublished, so you can open it and check it first.</p>
      <p class="msg" style="margin:8px 0 0"></p>
    </div>
    ${ocCourses.length && !ocCourses.some(c => c.purpose === "forklift" && c.is_published)
        && !(typeof allCourses !== "undefined" && allCourses.some(c => c.counts_for_forklift))
      ? `<div class="card" style="background:#FFF7E6"><b>No course is ticked as the forklift certification course</b>
          <p class="note" style="margin:6px 0 0">Until one is, published, nobody can be given a forklift driving test: passing that
          course is what puts someone on the list (migration 0092). Tick <b>The forklift certification course</b> on it below,
          then Save. If forklift is taught in a class instead, tick <b>Counts for the forklift driving test</b> on that course in
          the Course Catalog.</p></div>` : ""}
    ${cuLockoutsHtml()}
    ${ocAdminListHtml()}`;
}

// Curriculums, then the courses people can take by themselves, then the ones
// that are only modules of a curriculum, shut away until they're wanted. A
// module whose curriculum is being edited is drawn there, not twice.
function ocAdminListHtml() {
  if (!ocCourses.length) return `<div class="card"><p class="note" style="margin:0">No courses yet.</p></div>`;
  const held = cuHeld();
  const plans = ocCourses.filter(c => c.kind === "curriculum");
  const rest = ocCourses.filter(c => c.kind !== "curriculum" && !held.has(c.id));
  const modules = rest.filter(c => !c.is_published && cuPlansOf(c.id).length);
  const alone = rest.filter(c => !modules.includes(c));
  const head = (title, note) => `<div class="oc-group"><h2>${title}</h2>${note ? `<p class="note">${note}</p>` : ""}</div>`;
  return `${plans.length ? head("Curriculums") + plans.map(ocAdminCard).join("") : ""}
    ${alone.length ? (plans.length ? head("Courses") : "") + alone.map(ocAdminCard).join("") : ""}
    ${modules.length ? `<details class="oc-modules"${ocModulesOpen ? " open" : ""}>
        <summary><b>Modules</b><span>${modules.length} that people take only inside a curriculum</span></summary>
        <div>${modules.map(ocAdminCard).join("")}</div>
      </details>` : ""}`;
}
let ocModulesOpen = false;
$("admin").addEventListener("toggle", (event) => {
  if (event.target.classList && event.target.classList.contains("oc-modules")) ocModulesOpen = event.target.open;
}, true);

function ocAdminCard(c) {
  const v = ocVersion(c), built = c.kind === "built", plan = c.kind === "curriculum";
  const editing = built ? ocEdits[c.id] : plan ? cuDrafts[c.id] : null;
  // What's typed and not saved yet stays while its editor is open.
  const now = { ...c, purpose: c.purpose === "forklift", credit_course_id: c.credit_course_id || "", ...(editing ? ocTyped[c.id] : {}) };
  const inside = cuPlansOf(c.id);
  const all = ocAttempts.filter(a => a.course_id === c.id);
  const people = (pred) => new Set(all.filter(pred).map(a => a.user_id)).size;
  const passed = people(a => a.completed_at);
  const going = people(a => !a.completed_at && !["failed", "not attempted"].includes(a.status));
  return `<div class="card oc-admin" data-oc-course="${esc(c.id)}">
    <div class="oc-admin-head">
      <div style="flex:1;min-width:240px">
        <label for="oc-title-${esc(c.id)}">Title</label>
        <input type="text" id="oc-title-${esc(c.id)}" data-oc-field="title" maxlength="160" value="${esc(now.title)}">
      </div>
      <div class="oc-admin-tags">
        ${c.is_published ? `<span class="badge b-current">Published</span>` : `<span class="badge b-none">Not published</span>`}
        ${built ? `<span class="badge b-none">Made here</span>` : plan ? `<span class="badge b-none">Curriculum</span>` : ""}
        ${c.purpose === "forklift" ? `<span class="badge b-expiring">Forklift course</span>` : ""}
      </div>
    </div>
    <label for="oc-desc-${esc(c.id)}">What it covers (optional)</label>
    <textarea id="oc-desc-${esc(c.id)}" data-oc-field="description" rows="2" maxlength="2000"
      placeholder="Shown under the title in Online Courses">${esc(now.description)}</textarea>
    <div class="row" style="gap:6px 22px">
      <label class="check"><input type="checkbox" data-oc-field="is_published"${now.is_published ? " checked" : ""}${c.current_version || editing ? "" : " disabled"}> ${inside.length
        ? "Published: also listed by itself, outside its curriculum" : "Published: people can see and take it"}</label>
      <label class="check"><input type="checkbox" data-oc-field="purpose"${now.purpose ? " checked" : ""}> The forklift certification course</label>
    </div>
    ${cuCreditHtml(c, now.credit_course_id)}
    ${inside.length ? `<p class="note oc-inside">A module of ${inside.map(k => `<b>${esc(k.title)}</b>`).join(", ")}.</p>` : ""}
    <p class="note oc-version">${plan ? cuVersionNote(c, v) : built ? `${v ? `Version ${v.version} · ${esc(ocBuiltSummary(v, c))} · saved ${newsDate(v.uploaded_at)}${
        v.uploaded_by_name ? ` by ${esc(v.uploaded_by_name)}` : ""}` : "Nothing saved yet: add the video, the questions or both, then Save."}`
      : v ? `Version ${v.version} · ${esc(v.title || "untitled package")} · starts at ${esc(v.launch_path)} · ${ocBytes(v.total_bytes)}${
        v.mastery_score != null ? ` · passing score ${esc(v.mastery_score)}` : ""} · uploaded ${newsDate(v.uploaded_at)}${v.uploaded_by_name ? ` by ${esc(v.uploaded_by_name)}` : ""}`
      : "Not uploaded yet."}<br>${passed} ${plan ? "finished" : "passed"} · ${going} in progress</p>
    ${plan ? cuPlanHtml(c) : built ? (editing ? `<div class="oc-build" id="ocBuild-${esc(c.id)}">${ocEditorInner(c.id)}</div>` : "") : ocOldVersions(c)}
    <div class="row">
      <button type="button" data-oc-act="save">Save</button>
      ${v ? `<a class="pdf" href="${ocLink(c)}" target="_blank" rel="noopener" style="text-decoration:none">Open it</a>` : ""}
      ${built || plan ? (editing ? `<button type="button" class="ghost" data-oc-act="cancel">Cancel the changes</button>`
          : `<button type="button" class="pdf" data-oc-act="edit">Edit the ${plan ? "modules" : "video and test"}</button>`)
        : `<label class="pdf oc-upload">Upload a new version<input type="file" accept=".zip,application/zip" data-oc-act="version" hidden></label>`}
      <button type="button" class="ghost danger" data-oc-act="delete" style="margin-left:auto">${icon("trash", 15)}Delete ${plan ? "curriculum" : "course"}</button>
    </div>
    <div class="oc-progress" id="ocProgress-${esc(c.id)}"${ocBusy && ocBusy.courseId === c.id ? "" : " hidden"}>${ocBusy && ocBusy.courseId === c.id ? esc(ocBusy.text) : ""}</div>
    <p class="msg" style="margin:8px 0 0"></p>
  </div>`;
}

// Each upload keeps its files, so anyone partway through a version can finish
// it. Once nobody is, an older version's files only take up room (the free
// plan has 1 GB), so they can be removed. The version's record, and everyone's
// results on it, stay.
const ocUnfinished = (c, version) => ocAttempts.filter(a => a.course_id === c.id && a.version === version
  && !a.completed_at && !["failed", "passed", "completed"].includes(a.status));
function ocOldVersions(c) {
  const old = ocVersions.filter(v => v.course_id === c.id && v.version !== c.current_version)
    .sort((a, b) => b.version - a.version);
  if (!old.length) return "";
  return `<div class="oc-old"><b>Earlier versions</b>${old.map(v => {
    const going = new Set(ocUnfinished(c, v.version).map(a => a.user_id)).size;
    const state = !v.total_bytes ? "files removed"
      : going ? `${going} ${going === 1 ? "person is" : "people are"} partway through it, so its files stay until they finish`
      : `${ocBytes(v.total_bytes)}, nobody partway through`;
    return `<div class="oc-old-row"><span>Version ${v.version} · uploaded ${newsDate(v.uploaded_at)} · ${state}</span>${
      v.total_bytes && !going ? `<button type="button" class="ghost" data-oc-act="removeold" data-oc-version="${v.version}">Remove its files</button>` : ""}</div>`;
  }).join("")}</div>`;
}

// Deleting a course takes its versions with it, and with them every attempt
// on it: people's places and passes. So the forklift course can't go while
// it's the forklift course, and a course anyone has taken asks for its title
// to be typed, with the count of what goes. The record comes out of the
// database first and the files after, so a file that won't go leaves only
// unused storage, never a course that can't open.
async function ocDeleteCourse(c, card, button) {
  if (c.purpose === "forklift") {
    return speak(card, "This is the forklift certification course, which decides who can be given a driving test. "
      + "Untick The forklift certification course and Save first.", true);
  }
  // A curriculum's module stays while it's one (0197).
  const inside = cuPlansOf(c.id);
  if (inside.length) {
    return speak(card, `It's a module of ${inside.map(k => k.title).join(" and ")}. Take it out of there first.`, true);
  }
  const asked = cuAskedBy(c.id);
  const also = (c.kind === "curriculum" ? " Its modules stay, with everyone's results on them." : "")
    + (asked.length ? ` ${asked.join(" and ")} ${asked.length === 1 ? "asks" : "ask"} for it before registering, and won't any more.` : "");
  const attempts = ocAttempts.filter(a => a.course_id === c.id);
  const people = new Set(attempts.map(a => a.user_id)).size;
  const passed = new Set(attempts.filter(a => a.completed_at).map(a => a.user_id)).size;
  if (!people) {
    if (!confirm(`Delete "${c.title}"? It comes off Online Courses${c.kind === "scorm12" ? " and its files are removed" : ""}.${also} This can't be undone.`)) return;
  } else {
    const typed = prompt(`${people} ${people === 1 ? "person has" : "people have"} taken "${c.title}"`
      + (passed ? `, and ${passed} ${c.kind === "curriculum" ? "finished" : "passed"} it` : "") + `. Deleting it deletes their results on it too, for good.${also}\n\n`
      + `To delete it, type its title:`);
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== c.title.trim().toLowerCase()) {
      return speak(card, "That didn't match the course's title, so nothing was deleted.", true);
    }
  }
  button.disabled = true;
  speak(card, "Deleting…", false);
  // Every version's files, read before the versions go with the course.
  const { data: versions, error: listError } = await db.from("online_course_versions").select("version, files").eq("course_id", c.id);
  if (listError) { button.disabled = false; return speak(card, listError.message, true); }
  const paths = (versions || []).flatMap(v => Object.keys(v.files || {}).map(f => `${c.id}/${v.version}/${f}`));
  const gone = await db.from("online_courses").delete().eq("id", c.id).select("id");
  if (gone.error || !(gone.data || []).length) {
    button.disabled = false;
    return speak(card, gone.error ? gone.error.message : "It wasn't deleted: only owners and the Training Manager can.", true);
  }
  let stuck = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const removed = await db.storage.from("online-courses").remove(paths.slice(i, i + 100));
    if (removed.error) stuck += paths.slice(i, i + 100).length;
  }
  await loadOnlineCourses();
  renderOltAdmin();
  speak(document.querySelector("#oltAdmin .oc-admin"), stuck
    ? `"${c.title}" is deleted. ${stuck} of its files couldn't be removed; they take up room but nothing uses them.`
    : `"${c.title}" is deleted.`, !!stuck);
}

async function ocRemoveOld(c, version, card, button) {
  if (ocUnfinished(c, version).length) return speak(card, "Someone has started that version since. Its files stay until they finish.", true);
  if (!confirm(`Remove the files of version ${version} of "${c.title}"? Everyone's results on it stay; nobody can open that version again.`)) return;
  button.disabled = true;
  const { data: v, error } = await db.from("online_course_versions").select("files")
    .eq("course_id", c.id).eq("version", version).maybeSingle();
  if (error || !v) { button.disabled = false; return speak(card, error ? error.message : "That version couldn't be found.", true); }
  const paths = Object.keys(v.files || {}).map(f => `${c.id}/${version}/${f}`);
  for (let i = 0; i < paths.length; i += 100) {
    const gone = await db.storage.from("online-courses").remove(paths.slice(i, i + 100));
    if (gone.error) { button.disabled = false; return speak(card, `Some files couldn't be removed: ${gone.error.message}`, true); }
  }
  const marked = await db.from("online_course_versions").update({ files: {}, total_bytes: 0 })
    .eq("course_id", c.id).eq("version", version);
  if (marked.error) { button.disabled = false; return speak(card, marked.error.message, true); }
  await loadOnlineCourses();
  renderOltAdmin();
  const again = document.querySelector(`[data-oc-course="${CSS.escape(c.id)}"]`);
  if (again) speak(again, `Version ${version}'s files are removed.`, false);
}

$("admin").addEventListener("click", async (event) => {
  const b = event.target.closest("[data-oc-act]");
  if (!b || b.tagName === "INPUT") return;
  const card = b.closest(".card");
  if (b.dataset.ocAct === "delete") {
    const c = ocCourses.find(x => x.id === card.dataset.ocCourse);
    return ocDeleteCourse(c, card, b);
  }
  if (b.dataset.ocAct === "removeold") {
    const c = ocCourses.find(x => x.id === card.dataset.ocCourse);
    return ocRemoveOld(c, Number(b.dataset.ocVersion), card, b);
  }
  if (b.dataset.ocAct === "make") return ocMakeCourse(card, b);
  if (b.dataset.ocAct === "plan") return cuMake(card, b);
  if (b.dataset.ocAct === "moretries") return cuMoreTries(card, b);
  if (b.closest(".oc-build") || ["edit", "cancel"].includes(b.dataset.ocAct)) {
    // A test open inside a curriculum answers for itself, not for the curriculum.
    const c = ocCourses.find(x => x.id === b.closest("[data-oc-course]").dataset.ocCourse);
    if (c) return c.kind === "curriculum" ? cuClick(c, card, b) : ocBuildClick(c, card, b);
  }
  if (b.dataset.ocAct === "add") {
    const file = $("ocNewZip").files[0];
    if (!file) return speak(card, "Pick the course's zip file first.", true);
    return ocUpload(file, null, card, b);
  }
  if (b.dataset.ocAct === "save") {
    const id = card.dataset.ocCourse, c = ocCourses.find(x => x.id === id);
    const title = card.querySelector('[data-oc-field="title"]').value.trim();
    if (!title) return speak(card, "Give it a title.", true);
    const forklift = card.querySelector('[data-oc-field="purpose"]').checked;
    const credit = card.querySelector('[data-oc-field="credit_course_id"]');
    b.disabled = true;
    // A course made here: its video and test first, so there's a version to
    // publish. A curriculum the same: its modules, and any test open in it.
    let made = null, finished = 0;
    if (c.kind === "built" && ocEdits[id]) {
      made = await ocSaveBuild(c, card);
      if (made === null) { b.disabled = false; return; }
      delete ocEdits[id];
    }
    if (c.kind === "curriculum" && cuDrafts[id]) {
      finished = await cuSave(c, card);
      if (finished === null) { b.disabled = false; return; }
    }
    // Only one course is the forklift course.
    if (forklift && c.purpose !== "forklift") {
      const off = await db.from("online_courses").update({ purpose: null }).eq("purpose", "forklift").neq("id", id);
      if (off.error) { b.disabled = false; return speak(card, off.error.message, true); }
    }
    const { error } = await db.from("online_courses").update({ title,
      description: card.querySelector('[data-oc-field="description"]').value.trim(),
      is_published: card.querySelector('[data-oc-field="is_published"]').checked,
      // Sent only by the Training Manager: the database refuses anyone else's change.
      ...(credit && !credit.disabled ? { credit_course_id: credit.value || null } : {}),
      purpose: forklift ? "forklift" : null }).eq("id", id);
    b.disabled = false;
    if (error) return speak(card, error.message, true);
    delete ocTyped[id];
    await loadOnlineCourses();
    renderOltAdmin();
    const again = document.querySelector(`[data-oc-course="${CSS.escape(id)}"]`);
    if (again) speak(again, made === null ? `Saved.${finished ? ` That finished it for ${finished} ${finished === 1 ? "person" : "people"} who had done enough.` : ""}` : made.fresh
      ? `Saved as version ${made.version}. Anyone partway through finishes the version they started; passes so far stay.`
      : "Saved.", false);
  }
});

["input", "change"].forEach(type => $("admin").addEventListener(type, (event) => {
  const el = event.target.closest("[data-oc-field]"), card = el && el.closest("[data-oc-course]");
  if (card) (ocTyped[card.dataset.ocCourse] ||= {})[el.dataset.ocField] = el.type === "checkbox" ? el.checked : el.value;
}));

$("admin").addEventListener("change", (event) => {
  const input = event.target.closest('input[data-oc-act="version"]');
  if (!input || !input.files[0]) return;
  const card = input.closest(".card");
  const c = ocCourses.find(x => x.id === card.dataset.ocCourse);
  ocUpload(input.files[0], c, card, null);
  input.value = "";
});

// ---- the upload -------------------------------------------------------------------------

async function ocUpload(file, course, card, button) {
  if (ocBusy) return speak(card, "Another upload is still going. Wait for it to finish.", true);
  const progress = card.querySelector(".oc-progress");
  const say = (text) => { ocBusy = { courseId: course ? course.id : "new", text }; progress.hidden = false; progress.textContent = text; };
  if (button) button.disabled = true;
  try {
    const { id, version } = await ocSendPackage(file, course, say);
    ocBusy = null;
    await loadOnlineCourses();
    renderOltAdmin();
    const again = document.querySelector(`[data-oc-course="${CSS.escape(id)}"]`);
    if (again) speak(again, course ? `Version ${version} is up. Anyone partway through finishes the version they started.`
      : "Added, not published yet. Open it to check it, then tick Published and Save.", false);
  } catch (e) {
    ocBusy = null;
    progress.hidden = true;
    if (button) button.disabled = false;
    speak(card, e.message || String(e), true);
  }
}

// One zip, read, sent and recorded: as a new course, not published, or as the
// next version of `course`. Throws with what to say when it can't be.
async function ocSendPackage(file, course, say) {
  say("Reading the zip…");
  const zip = await ocReadZip(file);
  const pkg = await ocReadPackage(zip);
  const big = pkg.files.filter(f => f.size > OC_FILE_LIMIT);
  if (big.length) {
    throw new Error(`${big.map(f => `${f.path} (${ocBytes(f.size)})`).join(", ")} ${big.length === 1 ? "is" : "are"} over the ${PLAN_FILE_MB} MB a file the ` +
      `current Supabase plan allows. Publish the course again with a lower video quality, then upload that.`);
  }
  const id = course ? course.id : crypto.randomUUID();
  const version = course ? Math.max(0, ...ocVersions.filter(v => v.course_id === id).map(v => v.version)) + 1 : 1;
  if (!course) {
    const made = await db.from("online_courses").insert({ id, title: pkg.title || file.name.replace(/\.zip$/i, ""), is_published: false });
    if (made.error) throw new Error(made.error.message);
  }
  // Every file, four at a time.
  const total = pkg.files.reduce((t, f) => t + f.size, 0);
  let sent = 0, sentBytes = 0, next = 0;
  const worker = async () => {
    while (next < pkg.files.length) {
      const f = pkg.files[next++];
      const blob = await f.read();
      let tries = 0, result;
      do {
        result = await db.storage.from("online-courses").upload(`${id}/${version}/${f.path}`, blob,
          { contentType: ocType(f.path), upsert: true, cacheControl: "31536000" });
      } while (result.error && ++tries < 3);
      if (result.error) throw new Error(`${f.path} didn't upload: ${result.error.message}`);
      sent++; sentBytes += f.size;
      say(`Uploading ${sent} of ${pkg.files.length} files · ${ocBytes(sentBytes)} of ${ocBytes(total)}…`);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const saved = await db.from("online_course_versions").insert({ course_id: id, version, launch_path: pkg.launch, title: pkg.title,
    mastery_score: pkg.mastery, files: Object.fromEntries(pkg.files.map(f => [f.path, f.size])), total_bytes: total });
  if (saved.error) throw new Error(saved.error.message);
  const current = await db.from("online_courses").update({ current_version: version }).eq("id", id);
  if (current.error) throw new Error(current.error.message);
  return { id, version };
}

// The zip, read here with the browser's own unzip (DecompressionStream).
async function ocReadZip(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(buf.buffer);
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("That isn't a zip file.");
  const count = view.getUint16(end + 10, true), offset = view.getUint32(end + 16, true);
  if (count === 0xffff || offset === 0xffffffff) throw new Error("That zip is too big to read here (over 4 GB).");
  const entries = [];
  let p = offset;
  const text = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error("That zip looks damaged.");
    const method = view.getUint16(p + 10, true), csize = view.getUint32(p + 20, true), size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true), extraLen = view.getUint16(p + 30, true), noteLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = text.decode(buf.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, "/");
    entries.push({ name, method, csize, size, local });
    p += 46 + nameLen + extraLen + noteLen;
  }
  return entries.map(e => ({ ...e, read: async () => {
    const start = e.local + 30 + view.getUint16(e.local + 26, true) + view.getUint16(e.local + 28, true);
    const raw = buf.subarray(start, start + e.csize);
    if (e.method === 0) return new Blob([raw]);
    if (e.method === 8) return await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
    throw new Error(`${e.name} is packed in a way this page can't read. Zip it again with the Mac's or Windows' own Compress.`);
  } }));
}

// The manifest: SCORM 1.2, its title, the page it starts on, the passing score.
async function ocReadPackage(entries) {
  const files = entries.filter(e => !e.name.endsWith("/") && !/(^|\/)(__MACOSX|\.DS_Store)/.test(e.name));
  const manifests = files.filter(e => /(^|\/)imsmanifest\.xml$/i.test(e.name)).sort((a, b) => a.name.length - b.name.length);
  if (!manifests.length) throw new Error("There's no imsmanifest.xml in that zip, so it isn't a SCORM package. Publish it as SCORM 1.2.");
  const base = manifests[0].name.slice(0, manifests[0].name.length - "imsmanifest.xml".length);
  const xml = new DOMParser().parseFromString(await (await manifests[0].read()).text(), "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("The course's imsmanifest.xml couldn't be read.");
  const byLocal = (root, local) => [...root.getElementsByTagName("*")].filter(n => n.localName === local);
  const schema = (byLocal(xml, "schemaversion")[0] || {}).textContent || "";
  if (/2004|CAM/i.test(schema)) throw new Error("That's a SCORM 2004 course. Only SCORM 1.2 plays here for now: publish it as SCORM 1.2.");
  const attr = (node, local) => node && [...node.attributes].find(a => a.localName === local);
  const orgs = byLocal(xml, "organizations")[0];
  const org = orgs && (byLocal(orgs, "organization").find(o => o.getAttribute("identifier") === orgs.getAttribute("default"))
    || byLocal(orgs, "organization")[0]);
  const item = org && byLocal(org, "item").find(i => i.getAttribute("identifierref"));
  const resources = byLocal(xml, "resource");
  const resource = (item && resources.find(r => r.getAttribute("identifier") === item.getAttribute("identifierref")))
    || resources.find(r => /^sco$/i.test((attr(r, "scormtype") || {}).value || "")) || resources.find(r => r.getAttribute("href"));
  const launch = resource && resource.getAttribute("href");
  if (!launch) throw new Error("The manifest doesn't say which page the course starts on.");
  const title = (org && [...org.children].find(n => n.localName === "title") || {}).textContent || "";
  const masteryNode = item && byLocal(item, "masteryscore")[0];
  const mastery = masteryNode && masteryNode.textContent.trim() !== "" ? Number(masteryNode.textContent) : null;
  const inside = files.filter(e => e.name.startsWith(base)).map(e => ({ path: e.name.slice(base.length), size: e.size, read: e.read }));
  if (!inside.some(f => f.path === launch.split(/[?#]/)[0])) throw new Error(`The course starts at ${launch}, but that file isn't in the zip.`);
  return { title: title.trim(), launch: launch.split(/[?#]/)[0], mastery: Number.isFinite(mastery) ? mastery : null, files: inside };
}

const OC_TYPES = { html: "text/html", htm: "text/html", js: "text/javascript", css: "text/css", json: "application/json",
  xml: "application/xml", xsd: "application/xml", txt: "text/plain", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg",
  jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon", mp3: "audio/mpeg", m4a: "audio/mp4",
  wav: "audio/wav", mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", woff: "font/woff", woff2: "font/woff2",
  ttf: "font/ttf", otf: "font/otf", vtt: "text/vtt", pdf: "application/pdf" };
const ocType = (path) => OC_TYPES[((/\.([a-z0-9]+)$/i.exec(path) || [])[1] || "").toLowerCase()] || "application/octet-stream";

// ---- courses made here (0181) ---------------------------------------------------------------

const OC_Q_KINDS = [["one", "Multiple choice"], ["many", "Select all that apply"], ["truefalse", "True or false"]];

// "Video · 10 questions · 80% to pass", from a version of a course made here.
function ocBuiltSummary(v, c) {
  if (!v) return "Not saved yet";
  const n = v.question_count || 0;
  return [v.youtube_id ? "Video" : "No video",
    n ? `${n} question${n === 1 ? "" : "s"} · ${Number(v.mastery_score ?? OC_PASS_DEFAULT)}% to pass` : "No test: done once watched",
    n && c && c.tries_allowed ? cuTriesText(c.tries_allowed) : ""].filter(Boolean).join(" · ");
}

// The video's ID from whatever was pasted: a watch, youtu.be, shorts, live or
// embed link, or the ID itself. Null when it isn't one.
function ocYouTubeId(text) {
  const t = String(text || "").trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(t)) return t;
  let url;
  try { url = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1];
  else if (["youtube.com", "youtube-nocookie.com"].includes(host)) {
    id = url.searchParams.get("v") || (/^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(url.pathname) || [])[1];
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

function ocVideoPreview(text) {
  if (!String(text || "").trim()) return "";
  const id = ocYouTubeId(text);
  return id ? `<img src="https://i.ytimg.com/vi/${id}/mqdefault.jpg" alt="" width="160" height="90">
      <span>Video found. <a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">Watch it on YouTube</a> to check it's the right one.</span>`
    : `<span class="oc-b-bad">That isn't a YouTube link this page can read. Copy it from the video's Share button.</span>`;
}

const ocBlankQuestion = (kind = "one") => ({ kind, prompt: "",
  choices: kind === "truefalse" ? [{ text: "True", correct: false }, { text: "False", correct: false }]
    : [0, 1, 2, 3].map(() => ({ text: "", correct: false })) });

function ocEditorInner(id) {
  const d = ocEdits[id];
  return `<fieldset class="oc-b-part">
      <legend>The video</legend>
      <label for="ocYt-${esc(id)}">YouTube link</label>
      <input type="url" id="ocYt-${esc(id)}" data-ocb="youtube" value="${esc(d.youtube)}" placeholder="https://www.youtube.com/watch?v=…" autocomplete="off">
      <div class="oc-b-vid" data-ocb-preview>${ocVideoPreview(d.youtube)}</div>
      <p class="note">It plays at the top of the course. Public and unlisted videos play; private ones don't. Leave it empty for a test alone.</p>
    </fieldset>
    <fieldset class="oc-b-part">
      <legend>The test</legend>
      <div class="oc-b-pass">
        <label for="ocPass-${esc(id)}">To pass</label>
        <input type="number" id="ocPass-${esc(id)}" data-ocb="pass" min="1" max="100" step="1" value="${esc(d.passMark)}">
        <span>% of the questions right, or better</span>
      </div>
      ${cuReady ? `<div class="oc-b-pass">
        <label for="ocTries-${esc(id)}">Tries</label>
        <input type="number" id="ocTries-${esc(id)}" data-ocb="tries" min="1" max="20" step="1" value="${esc(d.tries)}" placeholder="Any">
        <span>to pass it before it locks. Leave it empty for any number.</span>
      </div>` : ""}
      ${d.questions.map((q, i) => ocQuestionHtml(id, q, i, d.questions.length)).join("")}
      ${d.questions.length ? "" : `<p class="note">No questions yet. A course with none is done once someone has watched the video and pressed Done.</p>`}
      <button type="button" class="ghost" data-oc-act="addq"${d.questions.length >= 100 ? " disabled" : ""}>${icon("plus", 15)}Add a question</button>
    </fieldset>`;
}

function ocQuestionHtml(id, q, i, n) {
  const group = `ocq-${id}-${i}`, type = q.kind === "many" ? "checkbox" : "radio";
  return `<div class="oc-q" data-q="${i}">
    <div class="oc-q-head">
      <b>Question ${i + 1}</b>
      <select data-ocb="kind" aria-label="Question ${i + 1}: what kind">${OC_Q_KINDS.map(([k, label]) =>
        `<option value="${k}"${q.kind === k ? " selected" : ""}>${label}</option>`).join("")}</select>
      <span class="oc-q-tools">
        <button type="button" class="ghost" data-oc-act="qup"${i ? "" : " disabled"} aria-label="Move question ${i + 1} up">↑</button>
        <button type="button" class="ghost" data-oc-act="qdown"${i < n - 1 ? "" : " disabled"} aria-label="Move question ${i + 1} down">↓</button>
        <button type="button" class="ghost" data-oc-act="qremove">Remove</button>
      </span>
    </div>
    <textarea data-ocb="prompt" rows="2" maxlength="1000" placeholder="The question" aria-label="Question ${i + 1}">${esc(q.prompt)}</textarea>
    <p class="note oc-q-hint">${q.kind === "many" ? "Tick every right answer." : "Pick the right answer."}</p>
    <div class="oc-q-choices">${q.choices.map((ch, j) => `<div class="oc-choice${ch.correct ? " right" : ""}">
        <input type="${type}" name="${esc(group)}" data-ocb="correct" data-c="${j}"${ch.correct ? " checked" : ""}
          aria-label="${q.kind === "truefalse" ? esc(ch.text) : `Answer ${j + 1}`} is right">
        ${q.kind === "truefalse" ? `<span>${esc(ch.text)}</span>`
          : `<input type="text" data-ocb="choice" data-c="${j}" maxlength="300" value="${esc(ch.text)}" placeholder="Answer ${j + 1}"
              aria-label="Question ${i + 1}, answer ${j + 1}">
            <button type="button" class="ghost" data-oc-act="cremove" data-c="${j}"${q.choices.length > 2 ? "" : " disabled"}
              aria-label="Remove answer ${j + 1}">×</button>`}
      </div>`).join("")}</div>
    ${q.kind !== "truefalse" && q.choices.length < 8 ? `<button type="button" class="linkish" data-oc-act="cadd">Add an answer</button>` : ""}
  </div>`;
}

function ocRedrawEditor(id, focus) {
  const box = $(`ocBuild-${id}`);
  if (!box) return;
  box.innerHTML = ocEditorInner(id);
  if (focus) { const el = box.querySelector(focus); if (el) el.focus(); }
}

// A new course: added unpublished, with its editor open.
async function ocMakeCourse(card, button) {
  button.disabled = true;
  const { data, error } = await db.from("online_courses").insert({ title: "New course", kind: "built", is_published: false })
    .select("id").single();
  button.disabled = false;
  if (error) return speak(card, error.message, true);
  ocEdits[data.id] = { youtube: "", passMark: OC_PASS_DEFAULT, tries: "", questions: [ocBlankQuestion()] };
  await loadOnlineCourses();
  renderOltAdmin();
  const made = document.querySelector(`[data-oc-course="${CSS.escape(data.id)}"]`);
  if (made) {
    made.scrollIntoView({ block: "start", behavior: "smooth" });
    const title = made.querySelector('[data-oc-field="title"]');
    if (title) { title.focus(); title.select(); }
    speak(made, "Give it a title, add the video and the questions, then Save.", false);
  }
}

// The editor, filled in from the version people take now. True once it's open.
async function ocFillEditor(c, card) {
  const v = ocVersion(c);
  let questions = [];
  if (v && v.question_count) {
    const { data, error } = await db.from("online_course_questions").select("position, kind, prompt, choices, correct")
      .eq("course_id", c.id).eq("version", v.version).order("position");
    if (error) { speak(card, error.message, true); return false; }
    questions = (data || []).map(q => ({ kind: q.kind, prompt: q.prompt,
      choices: (q.choices || []).map(ch => ({ text: ch.text, correct: (q.correct || []).includes(ch.id) })) }));
  }
  ocEdits[c.id] = { youtube: v && v.youtube_id ? `https://youtu.be/${v.youtube_id}` : "",
    passMark: v && v.mastery_score != null ? Number(v.mastery_score) : OC_PASS_DEFAULT,
    tries: c.tries_allowed || "",
    questions: questions.length || (v && v.youtube_id) ? questions : [ocBlankQuestion()] };
  return true;
}

function ocBuildClick(c, card, b) {
  const act = b.dataset.ocAct, d = ocEdits[c.id];
  if (act === "edit") return ocFillEditor(c, card).then(open => open && renderOltAdmin());
  if (act === "cancel") {
    if (!confirm("Throw away the changes to the video and test?")) return;
    delete ocEdits[c.id];
    delete ocTyped[c.id];
    return renderOltAdmin();
  }
  if (!d) return;
  const i = Number((b.closest("[data-q]") || {}).dataset?.q);
  const q = d.questions[i];
  if (act === "addq") {
    d.questions.push(ocBlankQuestion((d.questions[d.questions.length - 1] || {}).kind || "one"));
    return ocRedrawEditor(c.id, `[data-q="${d.questions.length - 1}"] textarea`);
  }
  if (!q) return;
  if (act === "qup" || act === "qdown") {
    const to = act === "qup" ? i - 1 : i + 1;
    [d.questions[i], d.questions[to]] = [d.questions[to], d.questions[i]];
    return ocRedrawEditor(c.id, `[data-q="${to}"] [data-oc-act="${act}"]:not([disabled])`);
  }
  if (act === "qremove") {
    if ((q.prompt.trim() || q.choices.some(ch => ch.text.trim() && q.kind !== "truefalse")) && !confirm(`Remove question ${i + 1}?`)) return;
    d.questions.splice(i, 1);
    return ocRedrawEditor(c.id);
  }
  if (act === "cadd" && q.choices.length < 8) {
    q.choices.push({ text: "", correct: false });
    return ocRedrawEditor(c.id, `[data-q="${i}"] [data-c="${q.choices.length - 1}"][data-ocb="choice"]`);
  }
  if (act === "cremove" && q.choices.length > 2) {
    q.choices.splice(Number(b.dataset.c), 1);
    return ocRedrawEditor(c.id);
  }
}

// Typing changes the draft without drawing it again, so the cursor stays put.
$("admin").addEventListener("input", (event) => {
  const el = event.target.closest(".oc-build [data-ocb]");
  if (!el) return;
  const card = el.closest("[data-oc-course]"), d = card && ocEdits[card.dataset.ocCourse];
  if (!d) return;
  const q = d.questions[Number((el.closest("[data-q]") || {}).dataset?.q)];
  if (el.dataset.ocb === "youtube") {
    d.youtube = el.value;
    card.querySelector("[data-ocb-preview]").innerHTML = ocVideoPreview(el.value);
  } else if (el.dataset.ocb === "pass") d.passMark = el.value;
  else if (el.dataset.ocb === "tries") d.tries = el.value;
  else if (el.dataset.ocb === "title") d.title = el.value;
  else if (el.dataset.ocb === "prompt" && q) q.prompt = el.value;
  else if (el.dataset.ocb === "choice" && q) q.choices[Number(el.dataset.c)].text = el.value;
});

$("admin").addEventListener("change", (event) => {
  const el = event.target.closest(".oc-build [data-ocb]");
  if (!el) return;
  const card = el.closest("[data-oc-course]"), id = card && card.dataset.ocCourse, d = id && ocEdits[id];
  const q = d && d.questions[Number((el.closest("[data-q]") || {}).dataset?.q)];
  if (!q) return;
  if (el.dataset.ocb === "correct") {
    const j = Number(el.dataset.c);
    q.choices.forEach((ch, k) => { ch.correct = q.kind === "many" ? (k === j ? el.checked : ch.correct) : k === j; });
    el.closest(".oc-q").querySelectorAll(".oc-choice").forEach((row, k) => row.classList.toggle("right", q.choices[k].correct));
  }
  if (el.dataset.ocb === "kind") {
    const was = q.kind;
    q.kind = el.value;
    // True or false has its own two answers; the others start from four blanks.
    if (q.kind === "truefalse") q.choices = ocBlankQuestion("truefalse").choices;
    else if (was === "truefalse") q.choices = ocBlankQuestion().choices;
    else if (q.kind === "one") { let seen = false; q.choices.forEach(ch => { ch.correct = ch.correct && !seen; seen = seen || ch.correct; }); }
    ocRedrawEditor(id, `[data-q="${d.questions.indexOf(q)}"] [data-ocb="kind"]`);
  }
});

// The video and test, to the database: the current version if nobody has
// opened it, otherwise the next. { version, fresh } when saved; null when not.
// `named` puts the course's name in front of what's wrong, for a test open
// inside a curriculum.
async function ocSaveBuild(c, card, named = "") {
  const d = ocEdits[c.id];
  const refuse = (text) => { speak(card, named ? `${named}: ${text}` : text, true); return null; };
  const youtube = d.youtube.trim() ? ocYouTubeId(d.youtube) : null;
  if (d.youtube.trim() && !youtube) return refuse("That YouTube link isn't one this page can read. Copy it from the video's Share button.");
  const mark = Number(d.passMark);
  if (!Number.isFinite(mark) || mark < 1 || mark > 100) return refuse("The pass mark is a percentage, from 1 to 100.");
  const tries = String(d.tries ?? "").trim() === "" ? null : Number(d.tries);
  if (tries !== null && !(Number.isInteger(tries) && tries >= 1 && tries <= 20)) return refuse("Tries are a whole number from 1 to 20, or empty for any number.");
  // Blank answers are left out; a question needs two.
  const questions = d.questions.map(q => ({ kind: q.kind, prompt: q.prompt.trim(),
    choices: (q.kind === "truefalse" ? q.choices : q.choices.filter(ch => ch.text.trim()))
      .map(ch => ({ text: ch.text.trim(), correct: !!ch.correct })) }));
  const before = c.current_version;
  const { data, error } = await db.rpc("save_online_course_build", { course: c.id, youtube, pass_mark: mark, questions });
  if (error) return refuse(error.message);
  if (cuReady && tries !== (c.tries_allowed ?? null)) {
    const kept = await db.from("online_courses").update({ tries_allowed: tries }).eq("id", c.id);
    if (kept.error) return refuse(kept.error.message);
  }
  return { version: data, fresh: before != null && data !== before };
}
