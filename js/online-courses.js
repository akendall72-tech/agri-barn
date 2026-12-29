// Online Courses
//
// Courses taken right on the page, and adding and updating them.

// ---- Online courses (migration 0091) -------------------------------------------------------
//
// SCORM 1.2 courses, taken in the app or here: Online Courses in the Training
// Center lists them with where each person stands, and opens course.html to
// play one. Training Managers add and change them on the Training dashboard's
// Course Catalog, where each is the online half of a catalog course
// (catalog-online.js), by uploading the zip the authoring tool publishes: the page unzips it right
// here, reads the manifest for the title and the page it starts on, and puts
// every file in the private online-courses bucket under <course>/<version>/. A new
// upload is a new version; anyone partway through finishes the old one.
//
// Which companies can upload SCORM, and how many courses, is the platform's to
// say (0206): ocScormStop() says why one more can't go up.
//
// Or made right here (0181): YouTube videos and documents (PDFs, 0206) in any
// order, then a test of multiple choice, select all that apply, and true or
// false questions, with a pass mark (80% unless set). The test opens once I've
// read it has been pressed for each document. A document is kept at
// <course>/docs/<its own id>.pdf, so a new version doesn't copy it. The right
// answers stay on the database: course.html asks
// online_course_test() for the questions without them, and
// finish_online_course_test() marks the answers and records the result. Saving
// a course nobody has opened changes it; once someone has, it's the next
// version, as an upload is.
//
// Or a curriculum (0197): a list of the others, its modules, in curriculums.js.
// A module that isn't published by itself is reached only through its
// curriculum, so it isn't listed here for everyone.

let ocCourses = [], ocVersions = [], ocAttempts = [], ocError = null, ocNotSetUp = false;
let ocBusy = null;               // what to say while an upload runs
// The videos and tests being edited, by course id. `was` is how each started,
// so one nobody changed isn't saved as a new version.
let ocEdits = {};
// Courses started in the catalog's form and not saved yet: here only, with
// `local` on them, until ocPutThere() adds the row.
let ocLocal = [];
const OC_PASS_DEFAULT = 80;
// The Supabase plan's limit on one file (core.js). A bigger one is refused before anything uploads.
const OC_FILE_LIMIT = PLAN_FILE_MB * 1024 * 1024;

async function loadOnlineCourses() {
  const columns = "course_id, version, title, launch_path, mastery_score, total_bytes, uploaded_at, uploaded_by_name, youtube_id, question_count, steps";
  const [courses, versions, attempts] = await Promise.all([
    db.from("online_courses").select("*").order("sort_order").order("title"),
    db.from("online_course_versions").select(columns),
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
  ocCourses = [...(courses.data || []), ...ocLocal];
  ocVersions = versions.data || [];
  ocAttempts = attempts.data || [];
}

const ocVersion = (c, v = c.current_version) => ocVersions.find(x => x.course_id === c.id && x.version === v);
const ocMine = (c) => ocAttempts.filter(a => a.course_id === c.id && a.user_id === me.id);
const ocBytes = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const ocLink = (c) => `course.html?c=${encodeURIComponent(c.id)}`;
// A made course's videos and documents, in order. One saved before 0206 has a video alone.
const ocSteps = (v) => !v ? [] : (v.steps || []).length ? v.steps : v.youtube_id ? [{ id: "video", kind: "video", title: "", youtube: v.youtube_id }] : [];

// ---- SCORM, for the companies that have it (0206) --------------------------------------------

const ocScormCount = () => ocCourses.filter(c => c.kind === "scorm12").length;
const ocScormMost = () => company.scorm_limit || Infinity;
// Why a SCORM file can't go up, or "". `newer` is one for a course that's here already.
function ocScormStop(newer) {
  const ask = `Write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`;
  if (company.scorm === false) return `SCORM isn't switched on for ${esc(companyName())}. ${ask} to add it.`;
  if (!newer && ocScormCount() >= ocScormMost()) {
    return `${esc(companyName())} has ${ocScormCount()} of the ${ocScormMost()} SCORM courses it can have. Delete one you don't use, or ${ask[0].toLowerCase()}${ask.slice(1)} for more.`;
  }
  return "";
}
// "2 of 3 SCORM courses used."
const ocScormUsed = () => ocScormMost() === Infinity ? "" : `${ocScormCount()} of ${ocScormMost()} SCORM courses used.`;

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
  setTimeout(async () => { await Promise.all([loadOnlineCourses(), loadCourse609()]); const box = $("ocList"); if (box) box.innerHTML = ocListHtml(); });
  return hero("Online Courses", "Courses you take right here or in the app. Your place is saved as you go, so you can stop and pick up again on any device.")
    + `<div class="oc" id="ocList">${ocListHtml()}</div>`;
}

// Section 609, for a company that has it (course-609.js), then its own courses.
const ocListHtml = () => { const s609 = s6CourseCard(); return s609 + ocOwnListHtml(!!s609); };
function ocOwnListHtml(quiet) {
  if (ocNotSetUp) return `<div class="ev-card ev-note" style="${lit("teal")}"><b>Not switched on yet</b><p>Online courses open once the database is ready for them.</p></div>`;
  if (ocError) return `<div class="ev-card ev-note" style="${lit("red")}"><b>Couldn't load the courses</b><p>Try again in a minute.</p></div>`;
  const list = ocCourses.filter(c => c.is_published && c.current_version);
  if (!list.length) return quiet ? "" : `<div class="ev-card ev-note" style="${lit("teal")}"><b>No courses yet</b><p>New courses show up here as soon as they're added.</p></div>`;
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

// ---- the Training dashboard: a course's versions, and deleting one --------------------------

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
  return `<div class="oc-old" data-oc-course="${esc(c.id)}"><b>Earlier versions</b>${old.map(v => {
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
// unused storage, never a course that can't open. What to say once it's gone;
// null when it isn't. `listed` is when its catalog course goes with it.
async function ocDeleteCourse(c, card, listed) {
  const refuse = (text) => { speak(card, text, true); return null; };
  if (ocBusy) return refuse("An upload is still going. Wait for it to finish.");
  if (c.purpose === "forklift") {
    return refuse("Passing this one opens the forklift driving test, so deleting it would leave nobody able to take the test. "
      + "Untick that on it and save first.");
  }
  // A curriculum's module stays while it's one (0197).
  const inside = cuPlansOf(c.id);
  if (inside.length) {
    return refuse(`It's a module of ${inside.map(k => k.title).join(" and ")}. Take it out of there first.`);
  }
  const asked = cuAskedBy(c.id);
  const also = (c.kind === "curriculum" ? " Its modules stay, with everyone's results on them." : "")
    + (asked.length ? ` ${asked.join(" and ")} ${asked.length === 1 ? "asks" : "ask"} for it before registering, and won't any more.` : "");
  const attempts = ocAttempts.filter(a => a.course_id === c.id);
  const people = new Set(attempts.map(a => a.user_id)).size;
  const passed = new Set(attempts.filter(a => a.completed_at).map(a => a.user_id)).size;
  if (!people) {
    if (!confirm(`Delete "${c.title}"? It comes ${listed ? "out of the catalog and off Online Courses" : "off Online Courses"}${c.kind === "scorm12" ? " and its files are removed" : ""}.${also} This can't be undone.`)) return null;
  } else {
    const typed = prompt(`${people} ${people === 1 ? "person has" : "people have"} taken "${c.title}"`
      + (passed ? `, and ${passed} ${c.kind === "curriculum" ? "finished" : "passed"} it` : "") + `. Deleting it deletes their results on it too, for good.${also}\n\n`
      + `To delete it, type its title:`);
    if (typed === null) return null;
    if (typed.trim().toLowerCase() !== c.title.trim().toLowerCase()) {
      return refuse("That didn't match the course's title, so nothing was deleted.");
    }
  }
  speak(card, "Deleting…", false);
  // Every version's files and every document, read before the versions go with the course.
  const { data: versions, error: listError } = await db.from("online_course_versions").select("version, files").eq("course_id", c.id);
  if (listError) return refuse(listError.message);
  const paths = (versions || []).flatMap(v => Object.keys(v.files || {}).map(f => `${c.id}/${v.version}/${f}`));
  if (c.kind === "built") {
    const { data: docs } = await db.storage.from("online-courses").list(`${c.id}/docs`, { limit: 1000 });
    paths.push(...(docs || []).map(f => `${c.id}/docs/${f.name}`));
  }
  const gone = await db.from("online_courses").delete().eq("id", c.id).select("id");
  if (gone.error || !(gone.data || []).length) {
    return refuse(gone.error ? gone.error.message : "It wasn't deleted: only the Training Manager can.");
  }
  const stuck = await ocRemoveFiles(paths);
  await loadOnlineCourses();
  return `Deleted ${c.title}.${stuck ? ` ${stuck} of its files couldn't be removed; they take up room but nothing uses them.` : ""}`;
}

// Files out of the bucket, a hundred at a time. How many wouldn't go.
async function ocRemoveFiles(paths) {
  let stuck = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const gone = await db.storage.from("online-courses").remove(paths.slice(i, i + 100));
    if (gone.error) stuck += paths.slice(i, i + 100).length;
  }
  return stuck;
}

// Documents a course no longer has and nobody's partway through, and files of
// an upload that never finished, which the database names. Nobody has to hear about it.
async function ocTidy(id) {
  const { data } = await db.rpc("online_course_spare_files", { course: id });
  if ((data || []).length) await ocRemoveFiles(data);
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
  wtDraw();
  speak(card, `Version ${version}'s files are removed.`, false);
}

$("admin").addEventListener("click", (event) => {
  const b = event.target.closest("[data-oc-act]");
  if (!b) return;
  if (b.dataset.ocAct === "moretries") return cuMoreTries(b.closest(".sx-panel"), b);
  const box = b.closest("[data-oc-course]"), c = box && ocCourses.find(x => x.id === box.dataset.ocCourse);
  if (!c) return;
  if (b.dataset.ocAct === "removeold") return ocRemoveOld(c, Number(b.dataset.ocVersion), $("courseEditor"), b);
  ocBuildClick(c, b);
});

// ---- the upload -------------------------------------------------------------------------

// Said in the form while files go up, and gone when they're done (null).
function ocSay(text) {
  ocBusy = text;
  const progress = $("ocProgress");
  if (!progress) return;
  progress.hidden = !text;
  progress.textContent = text || "";
}

// One zip, as a new course or the next version of `course`. { id, version }, or
// null when it didn't go, having said why.
async function ocUpload(file, course) {
  const editor = $("courseEditor");
  if (ocBusy) { speak(editor, "Another upload is still going. Wait for it to finish.", true); return null; }
  speak(editor, "", false);
  try {
    const sent = await ocSendPackage(file, course, ocSay);
    await loadOnlineCourses();
    return sent;
  } catch (e) {
    speak(editor, e.message || String(e), true);
    return null;
  } finally {
    ocSay(null);
  }
}

// One zip, read, sent and recorded: as a new course, not published, or as the
// next version of `course`. Throws with what to say when it can't be.
async function ocSendPackage(file, course, say) {
  const stop = ocScormStop(!!course);
  if (stop) throw new Error(stop.replace(/<[^>]+>/g, ""));
  say("Reading the zip…");
  const zip = await ocReadZip(file);
  const pkg = await ocReadPackage(zip);
  const total = pkg.files.reduce((t, f) => t + f.size, 0);
  if (total > SCORM_MAX_MB * 1024 * 1024) {
    const biggest = [...pkg.files].sort((a, b) => b.size - a.size).slice(0, 3).map(f => `${f.path} (${ocBytes(f.size)})`).join(", ");
    throw new Error(`It comes to ${ocBytes(total)} unzipped, and a SCORM course can be up to ${SCORM_MAX_MB} MB. The biggest in it: ${biggest}. `
      + "Publish it again with a lower video quality or smaller pictures, or make it here with its videos on YouTube.");
  }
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
  try {
    await ocSendFiles(id, version, pkg, total, say);
  } catch (e) {
    // Nothing half uploaded is left taking up room, or one of the company's courses.
    await ocRemoveFiles(pkg.files.map(f => `${id}/${version}/${f.path}`));
    if (!course) await db.from("online_courses").delete().eq("id", id).is("current_version", null);
    throw e;
  }
  const current = await db.from("online_courses").update({ current_version: version }).eq("id", id);
  if (current.error) throw new Error(current.error.message);
  await ocTidy(id);
  return { id, version };
}

// Every file, four at a time, and then the version they make.
async function ocSendFiles(id, version, pkg, total, say) {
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

// A course started here: nothing is on the database until it's saved.
function ocStart(kind) {
  const c = { id: crypto.randomUUID(), title: "", description: "", kind, purpose: null, is_published: false, current_version: null,
    credit_course_id: null, tries_allowed: null, in_order: true, optional_needed: 0, local: true };
  ocLocal.push(c);
  ocCourses.push(c);
  return c;
}
// Its row, once what's in it is ready to go. What went wrong, or null.
async function ocPutThere(c) {
  if (!c.local) return null;
  const { error } = await db.from("online_courses").insert({ id: c.id, title: c.title, kind: c.kind, is_published: false });
  if (error) return error.message;
  c.local = false;
  ocLocal = ocLocal.filter(x => x !== c);
  return null;
}
// And out again when what goes in it was refused, so no empty course is left behind.
async function ocTakeBack(c) {
  await db.from("online_courses").delete().eq("id", c.id).is("current_version", null);
  c.local = true;
  ocLocal.push(c);
}

const OC_Q_KINDS = [["one", "Multiple choice"], ["many", "Select all that apply"], ["truefalse", "True or false"]];

// "Video · 2 documents · 10 questions · 80% to pass", from a version of a course made here.
function ocBuiltSummary(v, c) {
  if (!v) return "Not saved yet";
  const n = v.question_count || 0, steps = ocSteps(v);
  const videos = steps.filter(s => s.kind === "video").length, docs = steps.length - videos;
  return [videos && (videos === 1 ? "Video" : `${videos} videos`), docs && cuCount(docs, "document"),
    n ? `${cuCount(n, "question")} · ${Number(v.mastery_score ?? OC_PASS_DEFAULT)}% to pass`
      : `No test: finished once ${!docs ? "watched" : !videos ? "read" : "watched and read"}`,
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

// A draft's videos and documents: a video has the link as it was typed, a
// document its file's name there, or the PDF picked and not uploaded yet (`pick`).
const ocBlankVideo = () => ({ id: crypto.randomUUID(), kind: "video", title: "", youtube: "" });

// A course's draft, as it was when opened (`was`), to tell whether it's changed.
const ocKey = (d) => JSON.stringify([d.steps.map(s => [s.id, s.title, s.youtube || "", s.file || "", s.pick ? s.pick.name : ""]),
  String(d.passMark), String(d.tries ?? ""), d.questions]);
const ocDraft = (d) => ({ ...d, was: ocKey(d) });
const ocBlankDraft = (tries = "") => ocDraft({ steps: tries ? [] : [ocBlankVideo()], passMark: OC_PASS_DEFAULT, tries, questions: [ocBlankQuestion()] });

const ocBuildHtml = (id, more = "") =>
  `<div class="oc-build${more}" id="ocBuild-${esc(id)}" data-oc-course="${esc(id)}">${ocEditorInner(id)}</div>`;

function ocEditorInner(id) {
  const d = ocEdits[id], full = d.steps.length >= 20;
  return `<fieldset class="oc-b-part">
      <legend>What they watch and read</legend>
      ${d.steps.map((s, i) => ocStepHtml(id, s, i, d.steps.length)).join("")
        || `<p class="note">Nothing yet, so it's a test alone.</p>`}
      <div class="oc-b-add">
        <button type="button" class="ghost" data-oc-act="addvideo"${full ? " disabled" : ""}>${icon("plus", 15)}Add a video</button>
        <label class="pdf oc-upload${full ? " off" : ""}">${icon("plus", 15)}Add a document<input type="file" accept=".pdf,application/pdf" multiple data-ocb="adddocs"${full ? " disabled" : ""} hidden></label>
      </div>
      <p class="note">They take these in this order, then the test. A document is a PDF, up to ${COURSE_DOC_MB} MB, read right in the course: in Word or
        PowerPoint, save it as a PDF first. The test opens once they've pressed <b>I've read it</b> on each one.</p>
    </fieldset>
    <fieldset class="oc-b-part">
      <legend>The test</legend>
      <div class="oc-b-rules">
        <div><label for="ocPass-${esc(id)}">Passing score</label>
          <span class="oc-b-pass"><input type="number" id="ocPass-${esc(id)}" data-ocb="pass" min="1" max="100" step="1" value="${esc(d.passMark)}"> % right</span>
          <p class="note">A question counts only when it's exactly right.</p></div>
        <div><label for="ocTries-${esc(id)}">Tries allowed</label>
          <span class="oc-b-pass"><input type="number" id="ocTries-${esc(id)}" data-ocb="tries" min="1" max="20" step="1" value="${esc(d.tries)}" placeholder="Any"></span>
          <p class="note">Empty means no limit. Out of tries, it locks for them until you give more.</p></div>
      </div>
      ${d.questions.map((q, i) => ocQuestionHtml(id, q, i, d.questions.length)).join("")}
      ${d.questions.length ? "" : `<p class="note">No questions, so there's no test: it's finished once someone has been through what's above and pressed Done.</p>`}
      <button type="button" class="ghost" data-oc-act="addq"${d.questions.length >= 100 ? " disabled" : ""}>${icon("plus", 15)}Add a question</button>
    </fieldset>`;
}

function ocStepHtml(id, s, i, n) {
  const video = s.kind === "video", at = `${esc(id)}-${esc(s.id)}`, what = `${video ? "video" : "document"}, number ${i + 1}`;
  const title = `<label for="ocT-${at}">${video ? "What it's called, if you like" : "What it's called"}</label>
      <input type="text" id="ocT-${at}" data-ocb="steptitle" maxlength="160" value="${esc(s.title)}">`;
  return `<div class="oc-q" data-s="${i}">
    <div class="oc-q-head">
      <b>${i + 1}. ${video ? "Video" : "Document"}</b>
      <span class="oc-q-tools">
        <button type="button" class="ghost" data-oc-act="sup"${i ? "" : " disabled"} aria-label="Move the ${what}, up">↑</button>
        <button type="button" class="ghost" data-oc-act="sdown"${i < n - 1 ? "" : " disabled"} aria-label="Move the ${what}, down">↓</button>
        <button type="button" class="ghost" data-oc-act="sremove" aria-label="Remove the ${what}">Remove</button>
      </span>
    </div>
    ${video ? `<label for="ocYt-${at}">YouTube link</label>
      <input type="url" id="ocYt-${at}" data-ocb="youtube" value="${esc(s.youtube)}" placeholder="https://www.youtube.com/watch?v=…" autocomplete="off">
      <div class="oc-b-vid" data-ocb-preview>${ocVideoPreview(s.youtube)}</div>
      ${n > 1 ? title : ""}
      <p class="note">Public and unlisted videos play; private ones don't.</p>`
    : `${title}
      <div class="oc-b-doc"><span>PDF · ${ocBytes(s.bytes || 0)}${s.pick ? ` · ${esc(s.pick.name)}, uploaded when you save` : ""}</span>
        <label class="pdf oc-upload">Choose another PDF<input type="file" accept=".pdf,application/pdf" data-ocb="doc" hidden></label></div>`}
  </div>`;
}

// PDFs picked for a course: as new documents, or in place of number `at`. They
// upload when the course is saved, so one that's never saved leaves nothing behind.
async function ocPickDocs(id, files, at = null) {
  const d = ocEdits[id], editor = $("courseEditor"), refused = [];
  speak(editor, "", false);
  for (const file of files) {
    const head = await file.slice(0, 1024).text().catch(() => "");
    if (!head.includes("%PDF-")) { refused.push(`${file.name} isn't a PDF. In Word or PowerPoint, save it as a PDF and add that.`); continue; }
    if (file.size > COURSE_DOC_MB * 1024 * 1024) { refused.push(`${file.name} is ${ocBytes(file.size)}, and a document can be up to ${COURSE_DOC_MB} MB.`); continue; }
    const named = file.name.replace(/\.pdf$/i, "").replace(/[_]+/g, " ").trim().slice(0, 160);
    const step = { id: crypto.randomUUID(), kind: "document", title: named, file: null, bytes: file.size, pick: file };
    if (at !== null) d.steps[at] = { ...step, title: d.steps[at].title || named };
    else if (d.steps.length < 20) {
      // The blank video a new course starts with makes way.
      if (d.steps.length === 1 && d.steps[0].kind === "video" && !d.steps[0].youtube.trim() && !d.steps[0].title) d.steps.pop();
      d.steps.push(step);
    } else refused.push(`${file.name}: a course can have up to 20 videos and documents.`);
  }
  ocRedrawEditor(id, `[data-s="${at ?? d.steps.length - 1}"] [data-ocb="steptitle"]`);
  if (refused.length) speak(editor, refused.join(" "), true);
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
  const steps = ocSteps(v).map(s => s.kind === "video" ? { ...s, youtube: `https://youtu.be/${s.youtube}` } : { ...s });
  ocEdits[c.id] = ocDraft({ steps,
    passMark: v && v.mastery_score != null ? Number(v.mastery_score) : OC_PASS_DEFAULT,
    tries: c.tries_allowed || "",
    questions: questions.length || steps.length ? questions : [ocBlankQuestion()] });
  return true;
}

function ocBuildClick(c, b) {
  const act = b.dataset.ocAct, d = ocEdits[c.id];
  if (!d) return;
  if (act === "addvideo") {
    d.steps.push(ocBlankVideo());
    return ocRedrawEditor(c.id, `[data-s="${d.steps.length - 1}"] [data-ocb="youtube"]`);
  }
  const at = Number((b.closest("[data-s]") || {}).dataset?.s), s = d.steps[at];
  if (s && (act === "sup" || act === "sdown")) {
    const to = act === "sup" ? at - 1 : at + 1;
    [d.steps[at], d.steps[to]] = [d.steps[to], d.steps[at]];
    return ocRedrawEditor(c.id, `[data-s="${to}"] [data-oc-act="${act}"]:not([disabled]), [data-s="${to}"] [data-oc-act="sremove"]`);
  }
  if (s && act === "sremove") {
    if ((s.kind === "document" || s.youtube.trim()) && !confirm(`Take ${s.title ? `"${s.title}"` : "this video"} out of the course?`)) return;
    d.steps.splice(at, 1);
    return ocRedrawEditor(c.id, '[data-oc-act="addvideo"]');
  }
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
  const step = el.closest("[data-s]"), s = step && d.steps[Number(step.dataset.s)];
  if (s && el.dataset.ocb === "youtube") {
    s.youtube = el.value;
    step.querySelector("[data-ocb-preview]").innerHTML = ocVideoPreview(el.value);
  } else if (s && el.dataset.ocb === "steptitle") s.title = el.value;
  else if (el.dataset.ocb === "pass") d.passMark = el.value;
  else if (el.dataset.ocb === "tries") d.tries = el.value;
  else if (el.dataset.ocb === "prompt" && q) q.prompt = el.value;
  else if (el.dataset.ocb === "choice" && q) q.choices[Number(el.dataset.c)].text = el.value;
});

$("admin").addEventListener("change", (event) => {
  const el = event.target.closest(".oc-build [data-ocb]");
  if (!el) return;
  const card = el.closest("[data-oc-course]"), id = card && card.dataset.ocCourse, d = id && ocEdits[id];
  if (d && ["adddocs", "doc"].includes(el.dataset.ocb)) {
    const files = [...el.files];
    el.value = "";
    if (files.length) ocPickDocs(id, files, el.dataset.ocb === "doc" ? Number(el.closest("[data-s]").dataset.s) : null);
    return;
  }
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

// The videos, documents and test, to the database: the current version if nobody has
// opened it, otherwise the next. { version, fresh } when saved; null when not.
// One started here gets its row first, and loses it again if this is refused.
// `named` puts the course's name in front of what's wrong, for a test open
// inside a curriculum.
async function ocSaveBuild(c, card, named = "") {
  const d = ocEdits[c.id];
  const refuse = (text) => { speak(card, named ? `${named}: ${text}` : text, true); return null; };
  // A video with no link is left out.
  const kept = d.steps.filter(s => s.kind === "document" || s.youtube.trim());
  for (const s of kept) {
    const n = d.steps.indexOf(s) + 1;
    if (s.kind === "video" && !ocYouTubeId(s.youtube)) return refuse(`Number ${n}: that YouTube link isn't one this page can read. Copy it from the video's Share button.`);
    if (s.kind === "document" && !s.title.trim()) return refuse(`Number ${n}: give the document a title.`);
  }
  const docBytes = kept.reduce((t, s) => t + (s.kind === "document" ? s.bytes || 0 : 0), 0);
  if (docBytes > COURSE_DOCS_MB * 1024 * 1024) {
    return refuse(`The documents come to ${ocBytes(docBytes)}, and a course can hold ${COURSE_DOCS_MB} MB of them. Take one out or make them smaller.`);
  }
  const mark = Number(d.passMark);
  if (!Number.isFinite(mark) || mark < 1 || mark > 100) return refuse("The pass mark is a percentage, from 1 to 100.");
  const tries = String(d.tries ?? "").trim() === "" ? null : Number(d.tries);
  if (tries !== null && !(Number.isInteger(tries) && tries >= 1 && tries <= 20)) return refuse("Tries are a whole number from 1 to 20, or empty for any number.");
  // Blank answers are left out; a question needs two.
  const questions = d.questions.map(q => ({ kind: q.kind, prompt: q.prompt.trim(),
    choices: (q.kind === "truefalse" ? q.choices : q.choices.filter(ch => ch.text.trim()))
      .map(ch => ({ text: ch.text.trim(), correct: !!ch.correct })) }));
  if (!kept.length && !questions.length) return refuse("Add a video, a document or a question.");
  const before = c.current_version, started = !!c.local;
  const stopped = await ocPutThere(c);
  if (stopped) return refuse(stopped);
  const sent = [];
  const back = async (text) => {
    // The documents go with a course that isn't kept, to be sent again next time.
    if (started) {
      await ocRemoveFiles(sent.map(x => `${c.id}/docs/${x.s.file}`));
      sent.forEach(x => { x.s.file = null; x.s.pick = x.pick; });
      await ocTakeBack(c);
    }
    return refuse(text);
  };
  for (const s of kept.filter(x => x.pick)) {
    ocSay(`Uploading ${s.title.trim()} (${ocBytes(s.pick.size)})…`);
    const file = `${crypto.randomUUID()}.pdf`;
    const up = await db.storage.from("online-courses").upload(`${c.id}/docs/${file}`, s.pick, { contentType: "application/pdf", cacheControl: "31536000" });
    ocSay(null);
    if (up.error) return back(`${s.title.trim()} didn't upload: ${up.error.message}`);
    sent.push({ s, pick: s.pick });
    s.file = file;
    s.pick = null;
  }
  const { data, error } = await db.rpc("save_online_course_build", { course: c.id, youtube: null, pass_mark: mark, questions,
    steps: kept.map(s => s.kind === "video" ? { id: s.id, kind: "video", title: s.title.trim(), youtube: ocYouTubeId(s.youtube) }
      : { id: s.id, kind: "document", title: s.title.trim(), file: s.file }) });
  if (error) return back(error.message);
  await ocTidy(c.id);
  if (tries !== (c.tries_allowed ?? null)) {
    const kept = await db.from("online_courses").update({ tries_allowed: tries }).eq("id", c.id);
    if (kept.error) return refuse(kept.error.message);
  }
  return { version: data, fresh: before != null && data !== before };
}
