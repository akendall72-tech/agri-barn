// Curriculums
//
// One online course made of others: its modules, a final exam, and what
// finishing it takes. And who's out of tries at a test.

// ---- Curriculums (migration 0197) ----------------------------------------------------------
//
// A curriculum is an online course like the rest (online-courses.js lists it,
// publishes it and deletes it), made of modules: SCORM uploads, and courses
// and tests made here. Each is required or optional, and a final exam goes
// last. The database keeps the order, says what's open to someone and when
// they've finished, and course.html draws the list people take it from.
//
// It's built in its catalog course's form (catalog-online.js), which keeps a
// draft (cuDrafts) until that's saved: the modules in order, with a test's own
// editor open in its row. SCORM files are uploaded as they're picked, so if
// the page closes halfway they wait under Online courses not in the catalog;
// a test is only here until it's saved.

let cuMine = {};          // where you are in each published one, by its id
let cuTries = {};         // tries left at each test with a limit, by its id
let cuModules = [];       // every curriculum's modules, for the people who build them
let cuLockouts = [];      // who's out of tries
let cuAsked = [];         // which catalog courses ask for which online ones first
let cuDrafts = {};        // the one being edited: { inOrder, optionalNeeded, modules: [{ id, title, part }], was }

const CU_PARTS = [["required", "Required"], ["optional", "Optional"], ["exam", "Final exam"]];

const cuTriesText = (n) => n === 1 ? "one try" : `${n} tries`;
const cuCount = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const cuCourse = (id) => ocCourses.find(c => c.id === id);
const cuModulesOf = (id) => cuModules.filter(m => m.curriculum_id === id);
const cuPlansOf = (id) => cuModules.filter(m => m.course_id === id).map(m => cuCourse(m.curriculum_id)).filter(Boolean);
// Modules of the curriculums being edited, which are drawn inside them.
const cuHeld = () => new Set(Object.values(cuDrafts).flatMap(d => d.modules.map(m => m.id)));
const cuAskedBy = (id) => cuAsked.filter(p => p.online_course_id === id)
  .map(p => (allCourses.find(k => k.id === p.course_id) || {}).title).filter(Boolean);

async function loadCurriculums() {
  const builds = isOwner(), none = { data: [] };
  const [mine, tries, modules, locked, asked] = await Promise.all([
    db.rpc("my_curricula"),
    db.rpc("my_course_tries"),
    builds ? allRows(() => db.from("online_course_modules").select("curriculum_id, course_id, position, is_required, is_exam")
      .order("curriculum_id").order("position").order("course_id")) : none,
    builds ? db.rpc("online_course_lockouts") : none,
    builds ? db.from("course_online_prerequisites").select("course_id, online_course_id") : none
  ]);
  cuMine = Object.fromEntries((mine.data || []).map(p => [p.curriculum_id, p]));
  cuTries = Object.fromEntries((tries.data || []).map(t => [t.course_id, t]));
  cuModules = [...(modules.data || [])].sort((a, b) => a.position - b.position);
  cuLockouts = locked.data || [];
  cuAsked = asked.data || [];
}

// ---- Online Courses, for everyone ----------------------------------------------------------

function cuCardHtml(c) {
  const p = cuMine[c.id], s = ocStanding(c), done = s.kind === "done";
  const modules = p ? p.modules : [];
  const ready = modules.filter(m => ["going", "failed", "new"].includes(m.state));
  // Out of tries at something it needs is said before an optional module left to do.
  const must = ready.find(m => m.is_required);
  const stuck = !must && modules.find(m => m.state === "out" && m.is_required);
  const next = must || (stuck ? null : ready[0]);
  const exams = modules.filter(m => m.is_exam).length, plain = modules.length - exams;
  const share = p && p.needed ? Math.min(100, Math.round(p.done * 100 / p.needed)) : 0;
  const says = done ? s.label.replace(/^(Completed|Passed)/, "Finished")
    : stuck ? `No tries left at ${stuck.title} · the Training Manager can give you more`
    : next ? `Next: ${next.title}` : "";
  return `<div class="cab-card oc-card${done ? " done" : ""}" style="${lit(done ? "green" : c.purpose === "forklift" ? "amber" : "teal")}">
      <div class="oc-main">
        <span class="cab-tag">${c.purpose === "forklift" ? "Forklift certification" : "Curriculum"}</span>
        <b>${esc(c.title)}</b>
        ${c.description ? `<p>${esc(c.description)}</p>` : ""}
        ${modules.length ? `<span class="oc-meta">${[plain && cuCount(plain, "module"), exams && (exams === 1 ? "a final exam" : `${exams} final exams`)]
          .filter(Boolean).join(" and ")}</span>` : ""}
        ${p && !done ? `<span class="cu-far"><span class="cu-track" role="img" aria-label="${p.done} of ${p.needed} done"><i style="width:${share}%"></i></span>
          <span>${p.done} of ${p.needed} done</span></span>` : ""}
        ${says ? `<span class="oc-state ${done ? "done" : stuck ? "failed" : p && p.done ? "going" : "new"}">${esc(says)}</span>` : ""}
      </div>
      <a class="oc-go" href="${ocLink(c)}">${done ? "Open" : s.kind === "new" && !(p && p.done) ? "Start" : "Carry on"} &rarr;</a>
    </div>`;
}

// ---- out of tries, on the Training dashboard -----------------------------------------------

function cuLockoutsHtml() {
  if (!cuLockouts.length) return "";
  return `<section class="sx-panel cu-locked" style="--accent:var(--lit-amber)">
      <header><h3>Out of tries</h3><span>${cuCount(cuLockouts.length, "test")} locked</span></header>
      <p class="note">These people used every try at a test without passing, so it's locked for them until you give them more.
        They're told when you do.</p>
      ${cuLockouts.map(l => `<div class="cu-lock">
        <span><b>${esc(l.name)}</b>${l.location ? ` · ${esc(l.location)}` : ""}<small>${esc(l.title)} · used ${l.tries_allowed === 1
          ? "their one try" : `all ${l.tries_allowed} tries`}, last ${esc(newsDate(l.last_try))}</small></span>
        <button type="button" class="pdf" data-oc-act="moretries" data-cu-course="${esc(l.course_id)}" data-cu-person="${esc(l.user_id)}"
          aria-label="Give ${esc(l.name)} ${cuTriesText(l.tries_allowed)} more">Give ${l.tries_allowed === 1 ? "one more try" : `${l.tries_allowed} more tries`}</button>
      </div>`).join("")}
      <p class="msg"></p>
    </section>`;
}

async function cuMoreTries(card, button) {
  const l = cuLockouts.find(x => x.course_id === button.dataset.cuCourse && x.user_id === button.dataset.cuPerson);
  if (!l) return;
  button.disabled = true;
  const { error } = await db.rpc("give_more_tries", { course: l.course_id, person: l.user_id });
  if (error) { button.disabled = false; return speak(card, error.message, true); }
  notify("class_notices", l.course_id);
  await loadOnlineCourses();
  const done = `${l.name} can take ${l.title} again, and has been told.`;
  if (!cuLockouts.length) caSaid = done;
  renderCoursesAdmin();
  const left = document.querySelector("#courseLocked .cu-locked");
  if (left) speak(left, done, false);
}

// ---- its modules, in the catalog's form ----------------------------------------------------

// "Finished when the 4 required modules are done in order, any 2 of the 3
// optional ones are done, and the final exam is passed."
function cuRule(modules, inOrder, optionalNeeded) {
  const of = (part) => modules.filter(m => m.part === part).length;
  const required = of("required"), optional = of("optional"), exams = of("exam"), some = Math.min(optionalNeeded, optional);
  const parts = [
    required && `the ${required === 1 ? "" : `${required} `}${optional ? "required " : ""}module${required === 1 ? " is" : "s are"} done${inOrder && required > 1 ? " in order" : ""}`,
    some && (some === optional ? `the ${optional === 1 ? "optional module is" : `${optional} optional modules are`} done`
      : `any ${some} of the ${optional} optional ones ${some === 1 ? "is" : "are"} done`),
    exams && `the final exam${exams === 1 ? " is" : "s are"} passed`
  ].filter(Boolean);
  if (!parts.length) return modules.length ? "Nothing is required yet, so nothing would finish it." : "";
  const said = parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
  return `Finished when ${said}.`;
}

// "SCORM · 12.4 MB", or what a course made here has in it.
function cuFacts(k) {
  const v = k && ocVersion(k);
  if (!k) return "";
  return k.kind === "built" ? ocBuiltSummary(v, k) : v ? `SCORM · ${ocBytes(v.total_bytes)}` : "Not uploaded yet";
}

const cuPart = (m) => m.is_exam ? "exam" : m.is_required ? "required" : "optional";

// The draft as it was when opened (`was`), to tell whether it's changed.
const cuKey = (d) => JSON.stringify([d.inOrder, Number(d.optionalNeeded) || 0, d.modules]);
const cuDraft = (d) => ({ ...d, was: cuKey(d) });
const cuBlankDraft = () => cuDraft({ inOrder: true, optionalNeeded: 0, modules: [] });
const cuDraftOf = (c) => cuDraft({ inOrder: c.in_order !== false, optionalNeeded: c.optional_needed || 0,
  modules: cuModulesOf(c.id).map(m => ({ id: m.course_id, title: (cuCourse(m.course_id) || {}).title || "", part: cuPart(m) })) });

// As it's saved, until Change the modules opens the draft.
function cuPlanHtml(c) {
  const modules = cuModulesOf(c.id).map(m => ({ ...m, part: cuPart(m), course: cuCourse(m.course_id) }));
  if (!modules.length) return "";
  return `<ol class="cu-list">${modules.map(m => `<li><b>${esc(m.course ? m.course.title : "A course that's gone")}</b>
      ${m.part === "required" ? "" : `<span class="badge ${m.part === "exam" ? "b-todo" : ""}">${m.part === "exam" ? "Final exam" : "Optional"}</span>`}
      <small>${esc(cuFacts(m.course))}</small></li>`).join("")}</ol>
    <p class="cu-rule">${esc(cuRule(modules, c.in_order, c.optional_needed))}</p>`;
}

function cuPlanInner(id) {
  const d = cuDrafts[id];
  const optional = d.modules.filter(m => m.part === "optional").length;
  const exam = d.modules.some(m => m.part === "exam");
  const have = ocCourses.filter(c => c.kind !== "curriculum" && c.current_version && !d.modules.some(m => m.id === c.id));
  const way = (title, sub, control) => `<div class="cu-way"><b>${title}</b><small>${sub}</small>${control}</div>`, stop = ocScormStop();
  const order = (value, title, sub) => `<label class="cs-who-option"><input type="radio" name="cuOrder" data-cu="inOrder" value="${value}"${
    d.inOrder === (value === "yes") ? " checked" : ""}><span><b>${title}</b><small>${sub}</small></span></label>`;
  return `<fieldset class="oc-b-part">
      <legend>1. Add the modules</legend>
      <div class="cu-ways">
        ${way("SCORM files", stop || `One zip or several at once, each up to ${SCORM_MAX_MB} MB unzipped. They line up by file name, so Module 2 comes before Module 10. ${ocScormUsed()}`,
          stop ? "" : `<label class="pdf oc-upload">Choose the zips<input type="file" accept=".zip,application/zip" multiple data-cu-act="upload" hidden></label>`)}
        ${way("Videos, documents or a test", "YouTube videos, PDFs, questions you write here, or any mix.",
          `<button type="button" class="pdf" data-cu-act="make">Make one</button>`)}
        ${way("A final exam", "A test that comes last and opens once everything else is done.",
          `<button type="button" class="pdf" data-cu-act="exam">${exam ? "Add another" : "Add one"}</button>`)}
        ${have.length ? way("One you already have", "An online course that's here already, used again as a module.",
          `<span class="cu-have"><select id="cuHave" aria-label="An online course you already have">${have.map(c => `<option value="${esc(c.id)}">${esc(c.title)}</option>`).join("")}</select>
          <button type="button" class="pdf" data-cu-act="have">Add it</button></span>`) : ""}
      </div>
    </fieldset>
    <fieldset class="oc-b-part">
      <legend>2. Say which ones they have to do</legend>
      ${d.modules.length ? `<ol class="cu-mods">${d.modules.map((m, i) => cuRowHtml(d, m, i)).join("")}</ol>`
        : `<p class="note">The modules you add are listed here, in the order people take them.</p>`}
    </fieldset>
    <fieldset class="oc-b-part">
      <legend>3. What finishes the course</legend>
      <div class="cu-order" role="radiogroup" aria-label="The order they're taken in">
        ${order("yes", "In order", "Each module opens once the required ones before it are done")}
        ${order("no", "Any order", "Every module is open from the start, except the final exam")}
      </div>
      ${optional ? `<div class="oc-b-pass">
        <label for="cuSome">Optional modules they have to do</label>
        <input type="number" id="cuSome" data-cu="optionalNeeded" min="0" max="${optional}" step="1" value="${esc(d.optionalNeeded)}">
        <span>of ${optional}. 0 means ${optional === 1 ? "it's" : "they're"} extra.</span>
      </div>` : ""}
      ${d.modules.length ? `<p class="cu-rule" data-cu-rule>${esc(cuRule(d.modules, d.inOrder, Number(d.optionalNeeded) || 0))}</p>` : ""}
    </fieldset>`;
}

function cuRowHtml(d, m, i) {
  const k = cuCourse(m.id), n = i + 1, open = !!ocEdits[m.id];
  // Exams stay after the rest, so each moves among its own.
  const same = (j) => d.modules[j] && (d.modules[j].part === "exam") === (m.part === "exam");
  return `<li class="cu-m${m.part === "exam" ? " exam" : ""}" data-cu-m="${esc(m.id)}">
      <span class="cu-n" aria-hidden="true">${m.part === "exam" ? "★" : n}</span>
      <div class="cu-what">
        <input type="text" data-cu="title" maxlength="160" value="${esc(m.title)}" placeholder="What it's called" aria-label="Title of module ${n}">
        <small>${esc(k && !k.current_version ? "Not saved yet" : cuFacts(k))}${k && k.current_version
          ? ` · <a href="${ocLink(k)}" target="_blank" rel="noopener">Open it</a>` : ""}</small>
      </div>
      <div class="cu-tools">
        <select data-cu="part" aria-label="Module ${n}: required, optional or the final exam">${CU_PARTS.map(([v, label]) =>
          `<option value="${v}"${m.part === v ? " selected" : ""}>${label}</option>`).join("")}</select>
        <span class="oc-q-tools">
          <button type="button" class="ghost" data-cu-act="up"${same(i - 1) ? "" : " disabled"} aria-label="Move module ${n} up">↑</button>
          <button type="button" class="ghost" data-cu-act="down"${same(i + 1) ? "" : " disabled"} aria-label="Move module ${n} down">↓</button>
          <button type="button" class="ghost" data-cu-act="remove" aria-label="Take module ${n} out">Take out</button>
        </span>
        ${k && k.kind === "built" && !open ? `<button type="button" class="pdf" data-cu-act="test">Change what's in it</button>` : ""}
        ${k && k.kind === "scorm12" && !ocScormStop(true) ? `<label class="pdf oc-upload">Upload a newer zip<input type="file" accept=".zip,application/zip" data-cu-act="version" hidden></label>` : ""}
      </div>
      ${k && k.kind === "built" && open ? ocBuildHtml(m.id, " cu-test") : k && k.kind === "scorm12" ? ocOldVersions(k) : ""}
    </li>`;
}

// ---- building one --------------------------------------------------------------------------

// Into the list: an exam at the end, anything else before the exams.
function cuPut(d, module) {
  const at = d.modules.findIndex(m => m.part === "exam");
  if (module.part === "exam" || at < 0) d.modules.push(module);
  else d.modules.splice(at, 0, module);
}

// Videos, documents and a test, or an exam, started in the list with its editor open.
function cuMakeModule(d, part) {
  const c = ocStart("built"), title = part === "exam" ? "Final exam" : "";
  ocEdits[c.id] = ocBlankDraft(part === "exam" ? 3 : "");
  cuPut(d, { id: c.id, title, part });
  wtDraw(`[data-cu-m="${CSS.escape(c.id)}"] [data-cu="title"]`);
}

// Several zips, in the order of their names, one after another. One that
// can't be read doesn't stop the rest.
async function cuUpload(d, files) {
  const editor = $("courseEditor");
  if (ocBusy) return speak(editor, "Another upload is still going. Wait for it to finish.", true);
  const list = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  const failed = [];
  let added = 0;
  speak(editor, "", false);
  for (const [i, file] of list.entries()) {
    const say = (text) => ocSay(`${file.name}${list.length > 1 ? ` (${i + 1} of ${list.length})` : ""}: ${text}`);
    try {
      const { id } = await ocSendPackage(file, null, say);
      await loadOnlineCourses();
      cuPut(d, { id, title: (cuCourse(id) || {}).title || file.name.replace(/\.zip$/i, ""), part: "required" });
      added++;
      wtDraw();
    } catch (e) {
      failed.push(`${file.name}: ${e.message || e}`);
    }
  }
  ocSay(null);
  const good = added ? `${cuCount(added, "module")} added. Check the order and titles, then save.` : "";
  speak(editor, [failed.length ? `Not added: ${failed.join(" ")}` : "", good].filter(Boolean).join(" "), !!failed.length);
}

// The modules, with any test open in them, to the database. How many people
// partway through that finished it for, or null when it wasn't saved.
async function cuSave(c, card) {
  const d = cuDrafts[c.id];
  const refuse = (text) => { if (text) speak(card, text, true); return null; };
  if (!d.modules.length) return refuse("Add the course's modules first.");
  const untitled = d.modules.findIndex(m => !m.title.trim());
  if (untitled >= 0) return refuse(`Give module ${untitled + 1} a title.`);
  // Some may be saved when a later one is refused: show how things stand.
  const stop = async (text) => { refuse(text); await loadOnlineCourses(); wtDraw(); return null; };
  for (const m of d.modules) {
    const k = cuCourse(m.id), title = m.title.trim(), e = ocEdits[m.id];
    if (!k) continue;
    if (k.local) k.title = title;
    else if (title !== k.title) {
      const { error } = await db.from("online_courses").update({ title }).eq("id", m.id);
      if (error) return stop(error.message);
    }
    if (e && (k.local || ocKey(e) !== e.was) && await ocSaveBuild(k, card, title) === null) return stop();
    delete ocEdits[m.id];
  }
  const started = !!c.local, stopped = await ocPutThere(c);
  if (stopped) return stop(stopped);
  const { data, error } = await db.rpc("save_online_curriculum", { curriculum: c.id, keep_order: d.inOrder,
    optional_count: d.modules.some(m => m.part === "optional") ? Math.trunc(Number(d.optionalNeeded) || 0) : 0,
    modules: d.modules.map(m => ({ course_id: m.id, is_required: m.part !== "optional", is_exam: m.part === "exam" })) });
  if (error) {
    if (started) await ocTakeBack(c);
    return stop(error.message);
  }
  delete cuDrafts[c.id];
  return data || 0;
}

// ---- the draft's buttons and boxes ---------------------------------------------------------

// The draft, and the module a control belongs to.
function cuAt(el) {
  const d = el.closest(".cu-plan") && cuDrafts[wtPart.id];
  if (!d) return null;
  const row = el.closest("[data-cu-m]"), i = row ? d.modules.findIndex(m => m.id === row.dataset.cuM) : -1;
  return { d, i, m: d.modules[i] };
}

$("admin").addEventListener("click", async (event) => {
  const b = event.target.closest("[data-cu-act]");
  if (!b || b.tagName === "INPUT") return;
  const at = cuAt(b), act = b.dataset.cuAct;
  if (!at) return;
  const { d, i, m } = at;
  if (act === "make" || act === "exam") return cuMakeModule(d, act === "exam" ? "exam" : "required");
  if (act === "have") {
    const k = cuCourse($("cuHave").value);
    if (!k) return;
    cuPut(d, { id: k.id, title: k.title, part: "required" });
    return wtDraw();
  }
  if (!m) return;
  if (act === "up" || act === "down") {
    const to = act === "up" ? i - 1 : i + 1;
    [d.modules[i], d.modules[to]] = [d.modules[to], d.modules[i]];
    const row = `[data-cu-m="${CSS.escape(m.id)}"]`;
    wtDraw(`${row} [data-cu-act="${act}"]:not([disabled]), ${row} [data-cu="part"]`);
    return;
  }
  if (act === "test") {
    const k = cuCourse(m.id);
    if (k && await ocFillEditor(k, $("courseEditor"))) wtDraw(`#ocBuild-${CSS.escape(m.id)} input`);
    return;
  }
  if (act === "remove") {
    const k = cuCourse(m.id), blank = k && k.local, e = ocEdits[m.id];
    if (blank ? ocKey(e) !== e.was && !confirm(`Take out "${m.title || "this one"}"? It hasn't been saved, so what you've written goes.`)
      : !confirm(`Take "${m.title}" out of this course? It isn't deleted: it stays under Online courses not in the catalog, with everyone's results on it.`)) return;
    d.modules.splice(i, 1);
    d.optionalNeeded = Math.min(Number(d.optionalNeeded) || 0, d.modules.filter(x => x.part === "optional").length);
    delete ocEdits[m.id];
    if (blank) {
      ocLocal = ocLocal.filter(x => x !== k);
      ocCourses = ocCourses.filter(x => x !== k);
    }
    return wtDraw();
  }
});

$("admin").addEventListener("input", (event) => {
  const el = event.target.closest("[data-cu]"), at = el && cuAt(el);
  if (!at) return;
  if (el.dataset.cu === "title" && at.m) at.m.title = el.value;
  if (el.dataset.cu === "optionalNeeded") at.d.optionalNeeded = el.value;
  const rule = $("courseTakes").querySelector("[data-cu-rule]");
  if (rule) rule.textContent = cuRule(at.d.modules, at.d.inOrder, Number(at.d.optionalNeeded) || 0);
});

$("admin").addEventListener("change", (event) => {
  const upload = event.target.closest('input[data-cu-act="upload"], input[data-cu-act="version"]');
  if (upload) {
    const at = cuAt(upload), files = [...upload.files];
    upload.value = "";
    if (!at || !files.length) return;
    if (upload.dataset.cuAct === "version") wtNewer(cuCourse(at.m.id), files[0]);
    else cuUpload(at.d, files);
    return;
  }
  const el = event.target.closest("[data-cu]"), at = el && cuAt(el);
  if (!at) return;
  const { d, m, i } = at;
  if (el.dataset.cu === "inOrder") { d.inOrder = el.value === "yes"; return wtDraw('[data-cu="inOrder"]:checked'); }
  if (el.dataset.cu === "part" && m) {
    const was = m.part;
    m.part = el.value;
    if ((was === "exam") !== (m.part === "exam")) { d.modules.splice(i, 1); cuPut(d, m); }
    d.optionalNeeded = Math.min(Number(d.optionalNeeded) || 0, d.modules.filter(x => x.part === "optional").length);
    wtDraw(`[data-cu-m="${CSS.escape(m.id)}"] [data-cu="part"]`);
  }
});
