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
// Building one keeps a draft (cuDrafts) until Save: the modules in order, with
// a test's own editor open in its row. Modules uploaded, and tests started,
// are courses in their own right straight away, so nothing is lost if the page
// closes halfway: they wait, unpublished, under Courses.

let cuReady = true;       // 0197 has been run
let cuMine = {};          // where you are in each published one, by its id
let cuTries = {};         // tries left at each test with a limit, by its id
let cuModules = [];       // every curriculum's modules, for the people who build them
let cuLockouts = [];      // who's out of tries
let cuAsked = [];         // which catalog courses ask for which online ones first
let cuDrafts = {};        // the ones being edited: { inOrder, optionalNeeded, modules: [{ id, title, part }], made: [id] }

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
  cuReady = !(mine.error && /does not exist|schema cache|could not find/i.test(mine.error.message || ""));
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
  return `<div class="card cu-locked">
      <h2>Out of tries</h2>
      <p class="note">These people used every try at a test without passing. It stays locked for them until you give them more;
        they're told when you do.</p>
      <div>${cuLockouts.map(l => `<div class="cu-lock">
        <span><b>${esc(l.name)}</b>${l.location ? ` · ${esc(l.location)}` : ""}<small>${esc(l.title)} · used ${l.tries_allowed === 1
          ? "their one try" : `all ${l.tries_allowed} tries`}, last ${esc(newsDate(l.last_try))}</small></span>
        <button type="button" class="pdf" data-oc-act="moretries" data-cu-course="${esc(l.course_id)}" data-cu-person="${esc(l.user_id)}"
          aria-label="Give ${esc(l.name)} ${cuTriesText(l.tries_allowed)} more">Give ${l.tries_allowed === 1 ? "one more try" : `${l.tries_allowed} more tries`}</button>
      </div>`).join("")}</div>
      <p class="msg" style="margin:8px 0 0"></p>
    </div>`;
}

async function cuMoreTries(card, button) {
  const l = cuLockouts.find(x => x.course_id === button.dataset.cuCourse && x.user_id === button.dataset.cuPerson);
  if (!l) return;
  button.disabled = true;
  const { error } = await db.rpc("give_more_tries", { course: l.course_id, person: l.user_id });
  if (error) { button.disabled = false; return speak(card, error.message, true); }
  notify("class_notices", l.course_id);
  await loadOnlineCourses();
  renderOltAdmin();
  speak(document.querySelector("#oltAdmin .cu-locked") || document.querySelector("#oltAdmin .card"),
    `${l.name} can take ${l.title} again, and has been told.`, false);
}

// ---- a curriculum's card, on the Training dashboard ----------------------------------------

const cuVersionNote = (c, v) => v
  ? `${cuCount(cuModulesOf(c.id).length, "module")} · saved ${newsDate(v.uploaded_at)}${v.uploaded_by_name ? ` by ${esc(v.uploaded_by_name)}` : ""}`
  : "Nothing saved yet: add the modules, then Save.";

// The Course Catalog course that finishing an online one goes on training
// records as. On every course's card, not only a curriculum's.
function cuCreditHtml(c, value) {
  if (!cuReady) return "";
  const manager = isTrainingManager();
  const list = allCourses.filter(k => k.is_active || k.id === value).sort((a, b) => a.title.localeCompare(b.title));
  const pick = (list) => list.map(k => `<option value="${esc(k.id)}"${k.id === value ? " selected" : ""}>${esc(k.title)} (${esc(facts(k))})</option>`).join("");
  // The catalog's online courses first, when it has any (0198).
  const online = list.filter(takenOnline), taught = list.filter(k => !takenOnline(k));
  const facts = (k) => [Number(k.training_hours) ? `${Number(k.training_hours)} hrs` : "no hours set",
    k.counts_for_agco && companyHas("agco") ? "AGCO" : ""].filter(Boolean).join(", ");
  return `<div class="oc-credit">
      <label for="oc-credit-${esc(c.id)}">Goes on training records as</label>
      <select id="oc-credit-${esc(c.id)}" data-oc-field="credit_course_id"${manager ? "" : " disabled"}>
        <option value="">Nothing: it stays in Online Courses</option>
        ${online.length ? `<optgroup label="Online">${pick(online)}</optgroup>
        <optgroup label="In person">${pick(taught)}</optgroup>` : pick(taught)}
      </select>
      <p class="note">Finishing it then adds that Course Catalog course to their training record, with its hours and everything it
        counts for, once a year. It starts with the next person to finish; for anyone who already has, use Give Credit.${
        manager ? "" : " Only the Training Manager changes this."}</p>
    </div>`;
}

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

function cuPlanHtml(c) {
  if (cuDrafts[c.id]) return `<div class="cu-plan" id="cuPlan-${esc(c.id)}">${cuPlanInner(c.id)}</div>`;
  const modules = cuModulesOf(c.id).map(m => ({ ...m, part: cuPart(m), course: cuCourse(m.course_id) }));
  if (!modules.length) return "";
  return `<ol class="cu-list">${modules.map(m => `<li><b>${esc(m.course ? m.course.title : "A course that's gone")}</b>
      ${m.part === "required" ? "" : `<span class="badge ${m.part === "exam" ? "b-expiring" : "b-none"}">${m.part === "exam" ? "Final exam" : "Optional"}</span>`}
      <small>${esc(cuFacts(m.course))}</small></li>`).join("")}</ol>
    <p class="note cu-rule">${esc(cuRule(modules, c.in_order, c.optional_needed))}</p>`;
}

function cuPlanInner(id) {
  const d = cuDrafts[id];
  const optional = d.modules.filter(m => m.part === "optional").length;
  const have = ocCourses.filter(c => c.kind !== "curriculum" && c.current_version && !d.modules.some(m => m.id === c.id));
  return `<fieldset class="oc-b-part">
      <legend>The modules</legend>
      ${d.modules.length ? `<ol class="cu-mods">${d.modules.map((m, i) => cuRowHtml(d, m, i)).join("")}</ol>`
        : `<p class="note">No modules yet. Upload the SCORM zips, several at once if you like, add courses you already have, or make one here.</p>`}
      <div class="cu-add">
        <label class="pdf oc-upload">Upload SCORM modules<input type="file" accept=".zip,application/zip" multiple data-cu-act="upload" hidden></label>
        <button type="button" class="pdf" data-cu-act="make">Make a module or test</button>
        <button type="button" class="pdf" data-cu-act="exam">Add a final exam</button>
      </div>
      ${have.length ? `<div class="cu-have">
        <label for="cuHave-${esc(id)}">Add a course you already have</label>
        <select id="cuHave-${esc(id)}">${have.map(c => `<option value="${esc(c.id)}">${esc(c.title)}${c.is_published ? "" : " (not published)"}</option>`).join("")}</select>
        <button type="button" class="pdf" data-cu-act="have">Add it</button>
      </div>` : ""}
      <p class="note">Uploads go in by file name, so Module 2 comes before Module 10. A module needn't be published: people reach it
        through the curriculum.</p>
    </fieldset>
    <fieldset class="oc-b-part">
      <legend>What finishes it</legend>
      <label class="check"><input type="checkbox" data-cu="inOrder"${d.inOrder ? " checked" : ""}> In order: a module opens once the required ones before it are done</label>
      ${optional ? `<div class="oc-b-pass">
        <label for="cuSome-${esc(id)}">Optional modules needed</label>
        <input type="number" id="cuSome-${esc(id)}" data-cu="optionalNeeded" min="0" max="${optional}" step="1" value="${esc(d.optionalNeeded)}">
        <span>of the ${optional}. 0 means they're extra.</span>
      </div>` : ""}
      <p class="cu-rule" data-cu-rule>${esc(cuRule(d.modules, d.inOrder, Number(d.optionalNeeded) || 0))}</p>
      <p class="note">A final exam always goes last, and opens when everything else is done. Its pass mark and how many tries people
        get are set in the test.</p>
    </fieldset>`;
}

function cuRowHtml(d, m, i) {
  const k = cuCourse(m.id), n = i + 1, open = !!ocEdits[m.id];
  // Exams stay after the rest, so each moves among its own.
  const same = (j) => d.modules[j] && (d.modules[j].part === "exam") === (m.part === "exam");
  return `<li class="cu-m${m.part === "exam" ? " exam" : ""}" data-cu-m="${esc(m.id)}">
      <span class="cu-n" aria-hidden="true">${m.part === "exam" ? "★" : n}</span>
      <div class="cu-what">
        <input type="text" data-cu="title" maxlength="160" value="${esc(m.title)}" aria-label="Title of module ${n}">
        <small>${esc(k && !k.current_version ? "Not saved yet" : cuFacts(k))}${k && k.current_version
          ? ` · <a href="${ocLink(k)}" target="_blank" rel="noopener">Open it</a>` : ""}</small>
      </div>
      <div class="cu-tools">
        <select data-cu="part" aria-label="Module ${n}: required, optional or the final exam">${CU_PARTS.map(([v, label]) =>
          `<option value="${v}"${m.part === v ? " selected" : ""}>${label}</option>`).join("")}</select>
        <span class="oc-q-tools">
          <button type="button" class="ghost" data-cu-act="up"${same(i - 1) ? "" : " disabled"} aria-label="Move module ${n} up">↑</button>
          <button type="button" class="ghost" data-cu-act="down"${same(i + 1) ? "" : " disabled"} aria-label="Move module ${n} down">↓</button>
          <button type="button" class="ghost" data-cu-act="remove" aria-label="Take module ${n} out">Remove</button>
        </span>
        ${k && k.kind === "built" && !open ? `<button type="button" class="linkish" data-cu-act="test">Edit the video and test</button>` : ""}
      </div>
      ${k && k.kind === "built" && open ? `<div class="oc-build cu-test" id="ocBuild-${esc(m.id)}" data-oc-course="${esc(m.id)}">${ocEditorInner(m.id)}</div>` : ""}
    </li>`;
}

function cuRedraw(id, focus) {
  const box = $(`cuPlan-${id}`);
  if (!box) return;
  box.innerHTML = cuPlanInner(id);
  const el = focus && box.querySelector(focus);
  if (el) el.focus();
}

// ---- building one --------------------------------------------------------------------------

async function cuMake(card, button) {
  button.disabled = true;
  const { data, error } = await db.from("online_courses").insert({ title: "New curriculum", kind: "curriculum", is_published: false })
    .select("id").single();
  button.disabled = false;
  if (error) return speak(card, error.message, true);
  cuDrafts[data.id] = { inOrder: true, optionalNeeded: 0, modules: [], made: [] };
  await loadOnlineCourses();
  renderOltAdmin();
  const made = document.querySelector(`[data-oc-course="${CSS.escape(data.id)}"]`);
  if (!made) return;
  made.scrollIntoView({ block: "start", behavior: "smooth" });
  const title = made.querySelector('[data-oc-field="title"]');
  if (title) { title.focus(); title.select(); }
  speak(made, "Give it a title, add the modules, then Save.", false);
}

// Edit the modules, and Cancel the changes.
async function cuClick(c, card, button) {
  if (button.dataset.ocAct === "edit") {
    cuDrafts[c.id] = { inOrder: c.in_order !== false, optionalNeeded: c.optional_needed || 0, made: [],
      modules: cuModulesOf(c.id).map(m => ({ id: m.course_id, title: (cuCourse(m.course_id) || {}).title || "", part: cuPart(m) })) };
    return renderOltAdmin();
  }
  const d = cuDrafts[c.id];
  if (!d || button.dataset.ocAct !== "cancel") return;
  if (ocBusy && ocBusy.courseId === c.id) return speak(card, "Modules are still uploading. Wait for them to finish.", true);
  // Tests started here and never saved have nothing in them: they go too.
  const empty = d.made.filter(id => { const k = cuCourse(id); return k && !k.current_version; });
  if (!confirm(`Throw away the changes to "${c.title}"?${empty.length ? ` ${empty.length === 1 ? "The test" : `The ${empty.length} tests`} started in it and not saved ${empty.length === 1 ? "goes" : "go"} too.` : ""}`
    + " Modules you uploaded stay, under Courses.")) return;
  d.modules.forEach(m => delete ocEdits[m.id]);
  delete cuDrafts[c.id];
  delete ocTyped[c.id];
  if (empty.length) await db.from("online_courses").delete().in("id", empty).is("current_version", null);
  await loadOnlineCourses();
  renderOltAdmin();
}

// Into the list: an exam at the end, anything else before the exams.
function cuPut(d, module) {
  const at = d.modules.findIndex(m => m.part === "exam");
  if (module.part === "exam" || at < 0) d.modules.push(module);
  else d.modules.splice(at, 0, module);
}

async function cuMakeModule(c, d, card, button, part) {
  button.disabled = true;
  const title = part === "exam" ? "Final exam" : "New module";
  const { data, error } = await db.from("online_courses").insert({ title, kind: "built", is_published: false }).select("id").single();
  button.disabled = false;
  if (error) return speak(card, error.message, true);
  ocEdits[data.id] = { youtube: "", passMark: OC_PASS_DEFAULT, tries: part === "exam" ? 3 : "", questions: [ocBlankQuestion()] };
  d.made.push(data.id);
  cuPut(d, { id: data.id, title, part });
  await loadOnlineCourses();
  cuRedraw(c.id, `[data-cu-m="${CSS.escape(data.id)}"] [data-cu="title"]`);
}

// Several zips, in the order of their names, one after another. One that
// can't be read doesn't stop the rest.
async function cuUpload(c, d, files, card) {
  if (ocBusy) return speak(card, "Another upload is still going. Wait for it to finish.", true);
  const list = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  const failed = [];
  let added = 0;
  speak(card, "", false);
  for (const [i, file] of list.entries()) {
    const say = (text) => {
      const whole = `${file.name}${list.length > 1 ? ` (${i + 1} of ${list.length})` : ""}: ${text}`;
      ocBusy = { courseId: c.id, text: whole };
      const progress = $(`ocProgress-${c.id}`);
      if (progress) { progress.hidden = false; progress.textContent = whole; }
    };
    try {
      const { id } = await ocSendPackage(file, null, say);
      await loadOnlineCourses();
      cuPut(d, { id, title: (cuCourse(id) || {}).title || file.name.replace(/\.zip$/i, ""), part: "required" });
      added++;
      cuRedraw(c.id);
    } catch (e) {
      failed.push(`${file.name}: ${e.message || e}`);
    }
  }
  ocBusy = null;
  const progress = $(`ocProgress-${c.id}`), now = document.querySelector(`#oltAdmin .card[data-oc-course="${CSS.escape(c.id)}"]`);
  if (progress) progress.hidden = true;
  const good = added ? `${cuCount(added, "module")} added. Check the order and titles, then Save.` : "";
  if (now) speak(now, [failed.length ? `Not added: ${failed.join(" ")}` : "", good].filter(Boolean).join(" "), !!failed.length);
}

// The modules, with any test open in them, to the database. How many people
// partway through that finished it for, or null when it wasn't saved.
async function cuSave(c, card) {
  const d = cuDrafts[c.id];
  const refuse = (text) => { if (text) speak(card, text, true); return null; };
  if (ocBusy && ocBusy.courseId === c.id) return refuse("Modules are still uploading. Wait for them to finish, then Save.");
  if (!d.modules.length) return refuse("Add a module first.");
  const untitled = d.modules.findIndex(m => !m.title.trim());
  if (untitled >= 0) return refuse(`Give module ${untitled + 1} a title.`);
  // Some may be saved when a later one is refused: show how things stand.
  const stop = async (text) => { refuse(text); await loadOnlineCourses(); cuRedraw(c.id); return null; };
  for (const m of d.modules) {
    const k = cuCourse(m.id), title = m.title.trim();
    if (!k) continue;
    if (title !== k.title) {
      const { error } = await db.from("online_courses").update({ title }).eq("id", m.id);
      if (error) return stop(error.message);
    }
    if (ocEdits[m.id]) {
      if (await ocSaveBuild(k, card, title) === null) return stop();
      delete ocEdits[m.id];
    }
  }
  const { data, error } = await db.rpc("save_online_curriculum", { curriculum: c.id, keep_order: d.inOrder,
    optional_count: d.modules.some(m => m.part === "optional") ? Math.trunc(Number(d.optionalNeeded) || 0) : 0,
    modules: d.modules.map(m => ({ course_id: m.id, is_required: m.part !== "optional", is_exam: m.part === "exam" })) });
  if (error) return stop(error.message);
  delete cuDrafts[c.id];
  return data || 0;
}

// ---- the draft's buttons and boxes ---------------------------------------------------------

// Which curriculum, its draft, and the module a control belongs to.
function cuAt(el) {
  const card = el.closest(".cu-plan") && el.closest(".card"), id = card && card.dataset.ocCourse, d = id && cuDrafts[id];
  if (!d) return null;
  const row = el.closest("[data-cu-m]"), i = row ? d.modules.findIndex(m => m.id === row.dataset.cuM) : -1;
  return { card, id, d, i, m: d.modules[i], c: cuCourse(id) };
}

$("admin").addEventListener("click", async (event) => {
  const b = event.target.closest("[data-cu-act]");
  if (!b || b.tagName === "INPUT") return;
  const at = cuAt(b), act = b.dataset.cuAct;
  if (!at) return;
  const { card, id, d, i, m, c } = at;
  if (act === "make" || act === "exam") return cuMakeModule(c, d, card, b, act === "exam" ? "exam" : "required");
  if (act === "have") {
    const k = cuCourse($(`cuHave-${id}`).value);
    if (!k) return;
    cuPut(d, { id: k.id, title: k.title, part: "required" });
    // Drawn again whole: the course leaves the list below for this one.
    return renderOltAdmin();
  }
  if (!m) return;
  if (act === "up" || act === "down") {
    const to = act === "up" ? i - 1 : i + 1;
    [d.modules[i], d.modules[to]] = [d.modules[to], d.modules[i]];
    const row = `[data-cu-m="${CSS.escape(m.id)}"]`;
    cuRedraw(id, `${row} [data-cu-act="${act}"]:not([disabled]), ${row} [data-cu="part"]`);
    return;
  }
  if (act === "test") {
    const k = cuCourse(m.id);
    if (k && await ocFillEditor(k, card)) cuRedraw(id, `#ocBuild-${CSS.escape(m.id)} input`);
    return;
  }
  if (act === "remove") {
    const k = cuCourse(m.id), empty = k && !k.current_version && d.made.includes(m.id);
    if (!confirm(empty ? `Take out "${m.title}"? Nothing in it has been saved, so it's deleted.`
      : `Take "${m.title}" out of this curriculum? The course itself stays, under Courses, with everyone's results on it.`)) return;
    d.modules.splice(i, 1);
    d.optionalNeeded = Math.min(Number(d.optionalNeeded) || 0, d.modules.filter(x => x.part === "optional").length);
    delete ocEdits[m.id];
    if (empty) {
      d.made = d.made.filter(x => x !== m.id);
      await db.from("online_courses").delete().eq("id", m.id).is("current_version", null);
      await loadOnlineCourses();
    }
    return renderOltAdmin();
  }
});

$("admin").addEventListener("input", (event) => {
  const el = event.target.closest("[data-cu]"), at = el && cuAt(el);
  if (!at) return;
  if (el.dataset.cu === "title" && at.m) at.m.title = el.value;
  if (el.dataset.cu === "optionalNeeded") at.d.optionalNeeded = el.value;
  const rule = at.card.querySelector("[data-cu-rule]");
  if (rule) rule.textContent = cuRule(at.d.modules, at.d.inOrder, Number(at.d.optionalNeeded) || 0);
});

$("admin").addEventListener("change", (event) => {
  const upload = event.target.closest('input[data-cu-act="upload"]');
  if (upload) {
    const at = cuAt(upload), files = [...upload.files];
    upload.value = "";
    if (at && files.length) cuUpload(at.c, at.d, files, at.card);
    return;
  }
  const el = event.target.closest("[data-cu]"), at = el && cuAt(el);
  if (!at) return;
  const { d, m, i, id } = at;
  if (el.dataset.cu === "inOrder") { d.inOrder = el.checked; return cuRedraw(id, '[data-cu="inOrder"]'); }
  if (el.dataset.cu === "part" && m) {
    const was = m.part;
    m.part = el.value;
    if ((was === "exam") !== (m.part === "exam")) { d.modules.splice(i, 1); cuPut(d, m); }
    d.optionalNeeded = Math.min(Number(d.optionalNeeded) || 0, d.modules.filter(x => x.part === "optional").length);
    cuRedraw(id, `[data-cu-m="${CSS.escape(m.id)}"] [data-cu="part"]`);
  }
});
