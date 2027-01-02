// Inspections
//
// The forms, their questions, filling one in (and its after-class part),
// the records, and the PDFs.

// ---------------------------------------------------------------- inspections
//
// Inspection forms are data (migration 0031): an owner changes the questions
// here and phones pick them up without a new build. Every inspection keeps a
// copy of the questions it was answered with, so editing or deleting one never
// changes what an old inspection says. Answers are keyed by question id.

let inspForms = [], inspections = [], inspError = null;
let inspFormId = null, inspFilter = "all";
const inspPhotoUrls = {};

const INSP_TYPES = [
  ["text", "Short text"], ["long_text", "Long text"], ["number", "Number"],
  ["date", "Date"], ["choice", "Choice (pick one)"], ["yes_no", "Yes / No"], ["photos", "Photos"]
];

const inspKey = (id) => String(id).toLowerCase();

function inspDisplay(value, type) {
  if (value === undefined || value === null || value === "") return "";
  if (Array.isArray(value)) return `${value.length} photo${value.length === 1 ? "" : "s"}`;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return dateOnly(value).toLocaleDateString("en-US",
    { month: "short", day: "numeric", year: "numeric" });
  if (typeof value === "number") return value.toLocaleString("en-US");
  return String(value);
}

// "Fendt · 724 Vario": the first two short answers, as the app titles them.
function inspTitle(record) {
  const parts = (record.fields_snapshot || [])
    .filter(f => f.type === "text" || f.type === "choice")
    .map(f => record.answers && record.answers[inspKey(f.id)])
    .filter(v => typeof v === "string" && v.trim())
    .slice(0, 2);
  return parts.length ? parts.join(" · ") : "Inspection";
}

function inspPhotoPaths(record) {
  const from = (snapshot, answers) => (snapshot || []).filter(f => f.type === "photos")
    .flatMap(f => (answers && Array.isArray(answers[inspKey(f.id)])) ? answers[inspKey(f.id)] : []);
  return [...from(record.fields_snapshot, record.answers), ...from(record.post_fields_snapshot, record.post_answers)];
}

const inspWhen = (iso) => iso ? new Date(iso).toLocaleString("en-US",
  { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

// What the summary PDF reads off an inspection: the hours the class put on the
// machine, and its condition after class. The form is edited on this page, so
// the questions are found by name: hours is the number question with "hour" in
// its name, condition any question with "condition" in its name. The app's
// summary (Inspection.swift) uses the same rule, so both PDFs agree.
function inspSummary(record) {
  const key = (f) => inspKey(f.id);
  const questions = [...(record.fields_snapshot || [])];
  (record.post_fields_snapshot || []).forEach(f => {
    if (!questions.some(q => key(q) === key(f))) questions.push(f);
  });
  // A number, or one typed as text with a comma in it.
  const num = (v) => {
    if (typeof v === "number") return v;
    if (typeof v !== "string" || !v.trim()) return null;
    const n = Number(v.replace(/,/g, "").trim());
    return Number.isFinite(n) ? n : null;
  };
  const hoursQuestion = questions.find(f => f.type === "number" && /hour/i.test(f.label || "")) || null;
  const before = hoursQuestion ? num((record.answers || {})[key(hoursQuestion)]) : null;
  const after = hoursQuestion ? num((record.post_answers || {})[key(hoursQuestion)]) : null;
  return {
    questions, hoursQuestion, before, after,
    used: before !== null && after !== null ? after - before : null,
    conditions: questions.filter(f => /condition/i.test(f.label || "")
      && !["photos", "number", "date"].includes(f.type))
  };
}

const inspHours = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const inspHoursPhrase = (n) => `${inspHours(n)} ${n === 1 ? "hour" : "hours"}`;

async function loadInspections() {
  const [forms, records] = await Promise.all([
    db.from("inspection_forms").select("*, inspection_fields(*)").order("sort_order"),
    db.from("inspections").select("*").order("submitted_at", { ascending: false }).limit(500)
  ]);
  inspError = forms.error ? forms.error.message : records.error ? records.error.message : null;
  inspForms = (forms.data || []).map(f => ({
    ...f, inspection_fields: (f.inspection_fields || []).sort((a, b) => a.sort_order - b.sort_order)
  }));
  inspections = records.data || [];
  if (!inspForms.some(f => f.id === inspFormId)) inspFormId = inspForms.length ? inspForms[0].id : null;
}

// One part of an inspection, before or after class, to correct on Admin → Inspections.
function inspPartHtml(record, stage) {
  const snapshot = stage === "before" ? record.fields_snapshot : record.post_fields_snapshot;
  const answers = (stage === "before" ? record.answers : record.post_answers) || {};
  const form = inspForms.find(f => f.id === record.form_id);
  if (!snapshot) return "";

  const rows = snapshot.map(field => {
    const id = inspKey(field.id);
    const value = answers[id];
    const name = `${stage}|${id}`;
    let cell;

    if (field.type === "photos") {
      const paths = Array.isArray(value) ? value : [];
      cell = paths.length ? `<div class="insp-photos">${paths.map(path => `
        <label class="insp-photo">
          <a data-photo-link="${esc(path)}" target="_blank" rel="noopener"><img data-photo="${esc(path)}" alt=""></a>
          <span><input type="checkbox" data-keep="${esc(name)}" value="${esc(path)}" checked> Keep</span>
        </label>`).join("")}</div>` : `<span class="note">No photos</span>`;
    } else {
      const current = value === undefined || value === null ? "" : value;
      const attrs = `data-ans="${esc(name)}" data-type="${esc(field.type)}" style="margin:0"`;
      const live = form && (form.inspection_fields || []).find(q => inspKey(q.id) === id);
      if (field.type === "long_text") {
        cell = `<textarea rows="3" ${attrs}>${esc(current)}</textarea>`;
      } else if (field.type === "date") {
        cell = `<input type="date" value="${esc(current)}" ${attrs}>`;
      } else if (field.type === "yes_no") {
        cell = `<select ${attrs}><option value="">—</option>
          <option value="yes"${current === true ? " selected" : ""}>Yes</option>
          <option value="no"${current === false ? " selected" : ""}>No</option></select>`;
      } else if (field.type === "choice" && live && live.options && live.options.length) {
        const options = live.options.includes(current) || current === "" ? live.options : [...live.options, current];
        cell = `<select ${attrs}><option value="">—</option>${options.map(o =>
          `<option${o === current ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
      } else {
        cell = `<input type="text" value="${esc(current)}" ${attrs}>`;
      }
    }
    return `<tr><td style="width:34%"><b>${esc(field.label)}</b></td><td>${cell}</td></tr>`;
  }).join("");

  return `<table style="margin-bottom:10px"><tbody>${rows}</tbody></table>`;
}

// An answer read back: short ones beside their question, written ones and
// photos under it.
function inspAnswersHtml(snapshot, answers) {
  return `<dl class="insp-answers">${(snapshot || []).map(field => {
    const value = (answers || {})[inspKey(field.id)];
    if (field.type === "photos") {
      const paths = Array.isArray(value) ? value : [];
      return `<div class="long"><dt>${esc(field.label)}</dt><dd>${paths.length
        ? `<div class="insp-photos">${paths.map(path => `<a class="insp-photo" data-photo-link="${esc(path)}" target="_blank" rel="noopener"
            aria-label="Open the photo"><img data-photo="${esc(path)}" alt=""></a>`).join("")}</div>`
        : `<span class="none">No photos</span>`}</dd></div>`;
    }
    const shown = inspDisplay(value, field.type);
    return `<div${field.type === "long_text" ? ` class="long"` : ""}><dt>${esc(field.label)}</dt>
      <dd>${shown ? esc(shown) : `<span class="none">—</span>`}</dd></div>`;
  }).join("")}</dl>`;
}

// One inspection as a slate card that opens: what and whose on it, the
// answers and its PDFs inside. Amber while its after-class part is to do.
function inspRecordHtml(record) {
  const form = inspForms.find(f => f.id === record.form_id);
  const twoPart = form ? form.has_after_class : !!record.post_fields_snapshot;
  const done = !!record.post_submitted_at;
  const photos = inspPhotoPaths(record).length;
  const used = inspSummary(record).used;
  return `
    <details class="cab-rec" data-insp="${esc(record.id)}" style="${lit(twoPart && !done ? "amber" : "green")}">
      <summary>
        <span class="cab-rec-main"><b>${esc(inspTitle(record))}</b>
          <small>${esc([inspWhen(record.submitted_at), record.created_by_name, locations[record.location_id],
            photos ? `${photos} photo${photos === 1 ? "" : "s"}` : "",
            record.edited_by_name ? `edited by ${record.edited_by_name}` : ""].filter(Boolean).join(" · "))}</small></span>
        ${twoPart ? `<span class="cab-tag">${done ? "Complete" : "After class to do"}</span>` : ""}
      </summary>
      <div class="cab-rec-in cab-admin">
        <h3>${twoPart ? "Before class" : "Answers"}</h3>
        ${inspAnswersHtml(record.fields_snapshot, record.answers)}
        ${twoPart ? `<h3>After class</h3>
          ${done ? `<p class="note">${esc([inspWhen(record.post_submitted_at), record.post_by_name,
                   used !== null ? `${inspHoursPhrase(used)} used` : ""].filter(Boolean).join(" · "))}</p>
                   ${inspAnswersHtml(record.post_fields_snapshot, record.post_answers)}`
                 : `<p class="note">Not done yet. ${esc(record.created_by_name || "Whoever started it")} finishes it here or in the app,
                     under "After class to do". Only the person who started an inspection can finish it.</p>`}` : ""}
        <div class="row">
          ${done ? `<button type="button" class="pdf" data-insp-summary="${esc(record.id)}">Summary PDF</button>` : ""}
          <button type="button" class="pdf" data-insp-pdf="${esc(record.id)}">Full PDF, with photos</button></div>
      </div>
    </details>`;
}

// Private photos need signed links, fetched when an inspection is opened.
async function inspLoadPhotos(scope) {
  const images = [...scope.querySelectorAll("img[data-photo]")].filter(img => !img.src);
  const whose = scope.dataset.insp || (scope.querySelector("[data-insp]") || { dataset: {} }).dataset.insp;
  if (images.length && whose) sentPhotosChanged("inspection", whose).then(changed => images.forEach(img => {
    if (changed.has(img.dataset.photo)) img.closest(".insp-photo").insertAdjacentHTML("beforeend", `<em class="photo-changed">${PHOTO_CHANGED}</em>`);
  }));
  const missing = [...new Set(images.map(img => img.dataset.photo).filter(p => !inspPhotoUrls[p]))];
  if (missing.length) {
    const { data } = await db.storage.from("inspection-photos").createSignedUrls(missing, 3600);
    (data || []).forEach(d => { if (d.signedUrl) inspPhotoUrls[d.path] = d.signedUrl; });
  }
  images.forEach(img => {
    const url = inspPhotoUrls[img.dataset.photo];
    if (!url) return;
    img.src = url;
    const link = img.closest("a");
    if (link) link.href = url;
  });
}

document.addEventListener("toggle", (event) => {
  const box = event.target;
  if (box.matches && box.matches("details[data-insp]") && box.open) inspLoadPhotos(box);
}, true);

// ---- Admin → Inspections ---------------------------------------------------
//
// In the Cab look, three views on one tab. The list: the forms, each with
// Edit, and every inspection, each with Open, filtered and searched. A form:
// its settings, and its questions one line each, with the one being edited
// opened under its line and arrows to reorder. An inspection: its answers,
// to correct, its photos, to take out, and its PDFs.

// Which view is showing, the inspection open, the question being edited, and
// the list's filters (inspFilter, above, is All, After class to do or Complete).
let inspAdminView = "list", inspOpenRecord = null, inspOpenQuestion = null;
let inspListForm = "", inspQuery = "", inspShown = 50;

const inspTwoPart = (record) => {
  const form = inspForms.find(f => f.id === record.form_id);
  return form ? !!form.has_after_class : !!record.post_fields_snapshot;
};
const inspToDo = (record) => inspTwoPart(record) && !record.post_submitted_at;
const inspFormTitle = (id) => (inspForms.find(f => f.id === id) || {}).title || "A form since deleted";

function renderInspectionsAdmin() {
  const box = $("inspAdmin");
  if (!box) return;
  if (inspError) {
    box.innerHTML = `<div class="card"><p class="error">${/does not exist|schema cache/i.test(inspError)
      ? "Run migration 0031_inspections.sql in the SQL editor, then reload this page."
      : esc(inspError)}</p></div>`;
    return;
  }
  const form = inspForms.find(f => f.id === inspFormId);
  const record = inspections.find(r => r.id === inspOpenRecord);
  if (inspAdminView === "form" && !form) inspAdminView = "list";
  if (inspAdminView === "record" && !record) inspAdminView = "list";
  box.innerHTML = `<div class="sx cab-admin insp-admin" style="${lit("green")}">${
    inspAdminView === "form" ? inspFormEditorHtml(form)
    : inspAdminView === "record" ? inspRecordEditorHtml(record)
    : inspListHtml()}</div>`;
  if (inspAdminView === "record") inspLoadPhotos(box);
}

// ---- the list

function inspListHtml() {
  const showing = inspForms.filter(f => f.is_active).length;
  const todo = inspections.filter(inspToDo).length;
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const thisMonth = inspections.filter(r => (r.submitted_at || "") >= monthStart).length;
  const twoPartForms = inspForms.some(f => f.has_after_class);
  return `
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Records · Inspections</span>
        <h2>Inspection forms and records</h2>
        <p>The forms people fill in from the Inspection Center, in the app and here, and every inspection done with them.
          <b>Edit</b> a form to change its questions: phones pick it up straight away, and past inspections keep the questions
          they were answered with. <b>Open</b> an inspection to see it, correct an answer, take out a photo, or get its PDFs.</p>
      </div>
    </section>
    <div class="sx-tiles" style="--n:3">
      ${cabTile("Forms", sxNum(inspForms.length), `${showing} showing in the app`, { colour: "green" })}
      ${cabTile("Inspections", sxNum(inspections.length), `${sxNum(thisMonth)} this month`, { colour: "slate" })}
      ${twoPartForms ? cabTile("After class to do", sxNum(todo), todo ? "Started, not finished" : "Every one finished",
        { colour: todo ? "amber" : "green", data: `data-insp-filter="todo"`, on: inspFilter === "todo", hot: todo > 0 }) : ""}
    </div>

    <section class="sx-panel" style="${lit("green")}">
      <header><h3>Forms</h3><span>${inspForms.length}</span></header>
      ${inspForms.length ? `<div class="lc-scroll"><table class="lc-table cab-list">
        <thead><tr><th>Form</th><th>Questions</th><th>Parts</th><th>In the app</th><th>Inspections</th><th></th></tr></thead>
        <tbody>${inspForms.map(f => {
          const questions = f.inspection_fields || [];
          const used = inspections.filter(r => r.form_id === f.id).length;
          return `<tr>
            <td><b>${esc(f.title)}</b>${f.description ? `<small>${esc(f.description)}</small>` : ""}</td>
            <td>${questions.filter(q => q.is_active).length}${questions.some(q => !q.is_active)
              ? `<small>${questions.filter(q => !q.is_active).length} hidden</small>` : ""}</td>
            <td>${f.has_after_class ? "Before and after class" : "One part"}</td>
            <td>${f.is_active ? `<span class="badge b-current">Showing</span>` : `<span class="badge">Hidden</span>`}</td>
            <td>${sxNum(used)}</td>
            <td class="pl-do"><button type="button" class="pdf" data-insp-edit-form="${esc(f.id)}">Edit</button></td>
          </tr>`; }).join("")}</tbody>
      </table></div>` : `<p class="sx-empty">No forms yet. Add the first one below.</p>`}
      <div class="row cab-add">
        <input type="text" id="inspNewForm" placeholder="New form's name" maxlength="120" aria-label="New form's name">
        <button type="button" data-act="insp-add-form">Add a form</button>
        <span class="msg"></span>
      </div>
    </section>

    <section class="sx-panel" style="${lit("slate")}">
      <header><h3>Inspections</h3><span id="inspCount">${sxNum(inspFiltered().length)}</span>
        <input type="search" id="inspSearch" class="cab-search" placeholder="Search a machine, person or location"
          aria-label="Search inspections" value="${esc(inspQuery)}"></header>
      <div class="insp-filters">
        ${twoPartForms ? `<div class="chips">
          <button type="button" class="chip${inspFilter === "all" ? " on" : ""}" data-insp-filter="all">All</button>
          <button type="button" class="chip${inspFilter === "todo" ? " on" : ""}" data-insp-filter="todo">After class to do · ${todo}</button>
          <button type="button" class="chip${inspFilter === "done" ? " on" : ""}" data-insp-filter="done">Complete</button>
        </div>` : ""}
        ${inspForms.length > 1 ? `<select id="inspListForm" aria-label="Which form">
          <option value="">Every form</option>
          ${inspForms.map(f => `<option value="${esc(f.id)}"${inspListForm === f.id ? " selected" : ""}>${esc(f.title)}</option>`).join("")}
        </select>` : ""}
      </div>
      <div id="inspRows">${inspRowsHtml()}</div>
    </section>`;
}

// The inspections the filters and search leave, newest first, so many at a time.
function inspFiltered() {
  const words = inspQuery.toLowerCase().split(/\s+/).filter(Boolean);
  return inspections
    .filter(r => !inspListForm || r.form_id === inspListForm)
    .filter(r => inspFilter === "all" || (inspFilter === "todo" ? inspToDo(r) : inspTwoPart(r) && !inspToDo(r)))
    .filter(r => !words.length || words.every(w => [inspTitle(r), inspFormTitle(r.form_id), r.created_by_name,
      locations[r.location_id]].join(" ").toLowerCase().includes(w)));
}

function inspRowsHtml() {
  const all = inspFiltered(), shown = all.slice(0, inspShown);
  const count = $("inspCount");
  if (count) count.textContent = sxNum(all.length);
  if (!all.length) {
    return `<p class="sx-empty">${inspections.length ? "None match." : "No inspections yet: they're done from the Inspection Center."}</p>`;
  }
  return `<div class="lc-scroll"><table class="lc-table cab-list">
    <thead><tr><th>Machine</th><th>Form</th><th>By</th><th>Started</th><th>Status</th><th></th></tr></thead>
    <tbody>${shown.map(r => {
      const photos = inspPhotoPaths(r).length;
      return `<tr>
        <td><b>${esc(inspTitle(r))}</b>${photos ? `<small>${photos} photo${photos === 1 ? "" : "s"}</small>` : ""}</td>
        <td>${esc(inspFormTitle(r.form_id))}</td>
        <td>${esc(r.created_by_name || "")}<small>${esc(locations[r.location_id] || "")}</small></td>
        <td class="when">${esc(r.submitted_at ? new Date(r.submitted_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "")}</td>
        <td>${!inspTwoPart(r) ? `<span class="badge">Done</span>` : inspToDo(r)
          ? `<span class="badge b-todo">After class to do</span>` : `<span class="badge b-current">Complete</span>`}</td>
        <td class="pl-do"><button type="button" class="pdf" data-insp-open="${esc(r.id)}">Open</button></td>
      </tr>`; }).join("")}</tbody>
  </table></div>
  ${all.length > shown.length ? `<div class="row"><button type="button" class="pdf" data-insp-more>Show ${Math.min(50, all.length - shown.length)} more</button>
    <span class="note">${sxNum(shown.length)} of ${sxNum(all.length)}</span></div>` : ""}`;
}

// ---- a form

function inspFormEditorHtml(form) {
  const questions = form.inspection_fields || [];
  const typeName = (t) => (INSP_TYPES.find(([v]) => v === t) || [t, t])[1];
  return `
    <button type="button" class="cab-back" data-insp-back>${icon("chevronLeft", 16)}All forms and inspections</button>
    <section class="sx-panel" style="${lit("green")}" data-form="${esc(form.id)}">
      <header><h3>${esc(form.title)}</h3><span>${form.is_active ? "Showing in the app" : "Hidden from the app"}</span></header>
      <div class="fields">
        <div class="wide"><label for="inspFTitle">Title</label>
          <input type="text" id="inspFTitle" data-f="title" maxlength="120" value="${esc(form.title)}"></div>
        <div class="wide"><label for="inspFDescription">Description, under its name in the Inspection Center</label>
          <input type="text" id="inspFDescription" data-f="description" maxlength="300" value="${esc(form.description || "")}"></div>
        <div><label for="inspFParts">Parts</label>
          <select id="inspFParts" data-f="has_after_class">
            <option value="no"${form.has_after_class ? "" : " selected"}>One part</option>
            <option value="yes"${form.has_after_class ? " selected" : ""}>Before class and after class</option></select></div>
        <div><label for="inspFShowing">In the app</label>
          <select id="inspFShowing" data-f="is_active">
            <option value="yes"${form.is_active ? " selected" : ""}>Showing</option>
            <option value="no"${form.is_active ? "" : " selected"}>Hidden</option></select></div>
      </div>
      <div class="row">
        <button type="button" data-act="insp-save-form">Save the form</button>
        <button type="button" class="ghost" data-act="insp-delete-form">Delete the form</button>
        <span class="msg"></span>
      </div>
    </section>

    <section class="sx-panel" style="${lit("slate")}">
      <header><h3>Questions</h3><span>${questions.filter(q => q.is_active).length} asked${questions.some(q => !q.is_active)
        ? `, ${questions.filter(q => !q.is_active).length} hidden` : ""}</span></header>
      ${questions.length ? `<div class="lc-scroll grows"><table class="lc-table cab-list">
        <thead><tr><th>#</th><th>Question</th><th>Answer</th><th>Required</th>${form.has_after_class ? "<th>After class</th>" : ""}<th>In the app</th><th></th></tr></thead>
        <tbody>${questions.map((q, n) => `<tr class="${q.is_active ? "" : "off"}${inspOpenQuestion === q.id ? " open" : ""}">
            <td>${n + 1}</td>
            <td><b>${esc(q.label)}</b>${q.help_text ? `<small>${esc(q.help_text)}</small>` : ""}${q.field_type === "choice" && (q.options || []).length
              ? `<small>${esc((q.options || []).join(" · "))}</small>` : ""}</td>
            <td>${esc(typeName(q.field_type))}</td>
            <td>${q.is_required ? "Yes" : "No"}</td>
            ${form.has_after_class ? `<td>${q.field_type === "photos" ? "Taken again" : q.after_class === "carry" ? "Carried over" : "Asked again"}</td>` : ""}
            <td>${q.is_active ? `<span class="badge b-current">Asked</span>` : `<span class="badge">Hidden</span>`}</td>
            <td class="pl-do"><span class="cab-actions">
              <button type="button" class="ghost cab-arrow" data-insp-move="${esc(q.id)}:up" aria-label="Move ${esc(q.label)} up"${n === 0 ? " disabled" : ""}>&uarr;</button>
              <button type="button" class="ghost cab-arrow" data-insp-move="${esc(q.id)}:down" aria-label="Move ${esc(q.label)} down"${n === questions.length - 1 ? " disabled" : ""}>&darr;</button>
              <button type="button" class="pdf" data-insp-q-edit="${esc(q.id)}" aria-expanded="${inspOpenQuestion === q.id}">${inspOpenQuestion === q.id ? "Close" : "Edit"}</button></span></td>
          </tr>
          ${inspOpenQuestion === q.id ? `<tr class="editor"><td colspan="${form.has_after_class ? 7 : 6}">${inspQuestionEditorHtml(form, q)}</td></tr>` : ""}`).join("")}
        </tbody>
      </table></div>` : `<p class="sx-empty">No questions yet.</p>`}
      <div class="row cab-add">
        <button type="button" data-act="insp-add-question">Add a question</button>
        <span class="msg" id="inspQuestionMsg"></span>
      </div>
    </section>`;
}

function inspQuestionEditorHtml(form, q) {
  return `<div class="insp-q" data-question="${esc(q.id)}">
    <div class="fields">
      <div class="wide"><label for="inspQLabel">Question</label>
        <input type="text" id="inspQLabel" data-q="label" maxlength="200" value="${esc(q.label)}"></div>
      <div><label for="inspQType">Answer</label>
        <select id="inspQType" data-q="field_type">${INSP_TYPES.map(([v, l]) =>
          `<option value="${v}"${q.field_type === v ? " selected" : ""}>${l}</option>`).join("")}</select></div>
      <div><label for="inspQRequired">Required</label>
        <select id="inspQRequired" data-q="is_required">
          <option value="yes"${q.is_required ? " selected" : ""}>Yes</option>
          <option value="no"${q.is_required ? "" : " selected"}>No</option></select></div>
      ${form.has_after_class ? `<div><label for="inspQAfter">After class</label>
        <select id="inspQAfter" data-q="after_class">
          <option value="ask"${q.after_class !== "carry" ? " selected" : ""}>Ask again</option>
          <option value="carry"${q.after_class === "carry" ? " selected" : ""}>Carry over the before-class answer</option></select></div>` : ""}
      <div><label for="inspQShowing">In the app</label>
        <select id="inspQShowing" data-q="is_active">
          <option value="yes"${q.is_active ? " selected" : ""}>Asked</option>
          <option value="no"${q.is_active ? "" : " selected"}>Hidden</option></select></div>
      <div class="wide"><label for="inspQHelp">Hint under the question (optional)</label>
        <input type="text" id="inspQHelp" data-q="help_text" maxlength="300" value="${esc(q.help_text || "")}"></div>
      <div class="wide"${q.field_type === "choice" ? "" : " hidden"} data-q-options><label for="inspQOptions">Choices, one per line</label>
        <textarea id="inspQOptions" rows="4" data-q="options">${esc((q.options || []).join("\n"))}</textarea></div>
    </div>
    <div class="row">
      <button type="button" data-act="insp-save-question">Save the question</button>
      <button type="button" class="ghost" data-act="insp-delete-question">Delete it</button>
      <span class="msg"></span>
    </div>
  </div>`;
}

// ---- an inspection

function inspRecordEditorHtml(record) {
  const twoPart = inspTwoPart(record), done = !!record.post_submitted_at;
  const photos = inspPhotoPaths(record).length;
  const used = inspSummary(record).used;
  return `
    <button type="button" class="cab-back" data-insp-back>${icon("chevronLeft", 16)}All forms and inspections</button>
    <section class="sx-panel" style="${lit(inspToDo(record) ? "amber" : "green")}" data-insp="${esc(record.id)}">
      <header><h3>${esc(inspTitle(record))}</h3><span>${esc(inspFormTitle(record.form_id))}</span></header>
      <p class="insp-meta">${esc([inspWhen(record.submitted_at), record.created_by_name, locations[record.location_id]].filter(Boolean).join(" · "))}
        ${photos ? ` · ${photos} photo${photos === 1 ? "" : "s"}` : ""}
        ${record.edited_by_name ? ` · edited by ${esc(record.edited_by_name)}` : ""}
        ${twoPart ? (done ? ` <span class="badge b-current">Complete</span>` : ` <span class="badge b-todo">After class to do</span>`) : ""}</p>
      <div class="inner">
        <h4>${twoPart ? "Before class" : "Answers"}</h4>
        <div class="insp-part">${inspPartHtml(record, "before")}</div>
        ${twoPart ? `<h4>After class</h4>
          ${done ? `<p class="insp-meta">${esc([inspWhen(record.post_submitted_at), record.post_by_name,
                     used !== null ? `${inspHoursPhrase(used)} used` : ""].filter(Boolean).join(" · "))}</p>
                   <div class="insp-part">${inspPartHtml(record, "after")}</div>`
                 : `<p class="note">Not done yet. ${esc(record.created_by_name || "Whoever started it")} finishes it in the app or on this
                     page, under "After class to do": only the person who started an inspection can finish it.</p>`}` : ""}
        <p class="note">Correct an answer, or untick <b>Keep</b> under a photo to take it out, then save. Photos are added from the app.</p>
        <div class="row">
          <button type="button" data-act="insp-save">Save changes</button>
          ${done ? `<button type="button" class="pdf" data-insp-summary="${esc(record.id)}">Summary PDF</button>` : ""}
          <button type="button" class="pdf" data-insp-pdf="${esc(record.id)}">Full PDF, with photos</button>
          <button type="button" class="ghost" data-act="insp-delete" style="margin-left:auto">Delete the inspection</button>
          <span class="msg"></span>
        </div>
      </div>
    </section>`;
}

// ---- what's clicked and changed

$("admin").addEventListener("input", (event) => {
  if (event.target.id !== "inspSearch") return;
  inspQuery = event.target.value;
  inspShown = 50;
  $("inspRows").innerHTML = inspRowsHtml();
});

$("admin").addEventListener("change", (event) => {
  if (event.target.id === "inspListForm") {
    inspListForm = event.target.value;
    inspShown = 50;
    $("inspRows").innerHTML = inspRowsHtml();
    return;
  }
  if (event.target.matches('[data-q="field_type"]')) {
    const box = event.target.closest("[data-question]");
    box.querySelector("[data-q-options]").hidden = event.target.value !== "choice";
  }
});

// A new view, from the top of the tab.
function inspShow(view) {
  inspAdminView = view;
  renderInspectionsAdmin();
  const tab = $("tab-inspections");
  if (tab) tab.scrollIntoView({ block: "start" });
}

$("admin").addEventListener("click", async (event) => {
  const nav = event.target.closest("[data-insp-filter], [data-insp-edit-form], [data-insp-open], [data-insp-back], [data-insp-more], "
    + "[data-insp-q-edit], [data-insp-move]");
  if (nav) {
    const d = nav.dataset;
    if (d.inspFilter) {
      inspFilter = inspFilter === d.inspFilter && d.inspFilter !== "all" ? "all" : d.inspFilter;
      inspShown = 50;
      return renderInspectionsAdmin();
    }
    if (d.inspEditForm) { inspFormId = d.inspEditForm; inspOpenQuestion = null; return inspShow("form"); }
    if (d.inspOpen) { inspOpenRecord = d.inspOpen; return inspShow("record"); }
    if (d.inspBack !== undefined) return inspShow("list");
    if (d.inspMore !== undefined) { inspShown += 50; $("inspRows").innerHTML = inspRowsHtml(); return; }
    if (d.inspQEdit) { inspOpenQuestion = inspOpenQuestion === d.inspQEdit ? null : d.inspQEdit; return renderInspectionsAdmin(); }
    if (d.inspMove) return inspMoveQuestion(nav, ...d.inspMove.split(":"));
  }

  const button = event.target.closest("button[data-act]");
  if (!button || !button.dataset.act.startsWith("insp-")) return;
  const act = button.dataset.act;
  const refusal = (error) => /row-level/i.test(error.message)
    ? (act.includes("question") || act.includes("form") ? "Only an owner can change the forms." : "Only an admin can change inspections.")
    : error.message;
  const redraw = async () => { await loadInspections(); renderInspectionsAdmin(); };

  // ---- forms
  if (act === "insp-add-form") {
    const row = button.closest(".row");
    const title = $("inspNewForm").value.trim();
    if (!title) return speak(row, "Type the form's name first.", true);
    const id = slugify(title, "_");
    if (!id) return speak(row, "That name needs some letters or numbers.", true);
    if (inspForms.some(f => f.id === id)) return speak(row, "There's already a form with that name.", true);
    const { data, error } = await db.from("inspection_forms").insert({
      id, title, has_after_class: false, is_active: false, sort_order: nextSortOrder(inspForms)
    }).select();
    if (error) return speak(row, refusal(error), true);
    if (!data || !data.length) return speak(row, "Nothing added: only an owner can add forms.", true);
    inspFormId = id;
    inspOpenQuestion = null;
    await loadInspections();
    return inspShow("form");
  }

  const formBox = button.closest("[data-form]");
  if (act === "insp-save-form") {
    const get = (f) => formBox.querySelector(`[data-f="${f}"]`).value.trim();
    if (!get("title")) return speak(formBox, "The form needs a title.", true);
    speak(formBox, "Saving…", false);
    const { data, error } = await db.from("inspection_forms").update({
      title: get("title"), description: get("description") || null,
      has_after_class: get("has_after_class") === "yes", is_active: get("is_active") === "yes"
    }).eq("id", formBox.dataset.form).select();
    if (error) return speak(formBox, refusal(error), true);
    if (!data || !data.length) return speak(formBox, "Nothing changed: only an owner can edit forms.", true);
    await redraw();
    return speak(document.querySelector("#inspAdmin [data-form]"), "Saved.", false);
  }

  if (act === "insp-delete-form") {
    const id = formBox.dataset.form;
    const count = inspections.filter(r => r.form_id === id).length;
    if (count) {
      return speak(formBox, `${count} inspection${count === 1 ? " uses" : "s use"} this form, so it can't be deleted. Hide it instead.`, true);
    }
    if (!confirm("Delete this form and all its questions?")) return;
    const { data, error } = await db.from("inspection_forms").delete().eq("id", id).select();
    if (error) return speak(formBox, refusal(error), true);
    if (!data || !data.length) return speak(formBox, "Nothing deleted: only an owner can delete forms.", true);
    inspFormId = null;
    await loadInspections();
    return inspShow("list");
  }

  // ---- questions
  if (act === "insp-add-question") {
    const form = inspForms.find(f => f.id === inspFormId);
    const { data, error } = await db.from("inspection_fields").insert({
      form_id: inspFormId, label: "New question", field_type: "text",
      is_active: false, sort_order: nextSortOrder(form.inspection_fields || [])
    }).select();
    if (error) { $("inspQuestionMsg").textContent = refusal(error); $("inspQuestionMsg").className = "msg error"; return; }
    inspOpenQuestion = data && data[0] ? data[0].id : null;
    await redraw();
    const editor = document.querySelector("#inspAdmin .insp-q");
    if (editor) { speak(editor, "Added at the bottom, hidden for now. Word it, set In the app to Asked, and save.", false); editor.scrollIntoView({ block: "center" }); }
    return;
  }

  const questionBox = button.closest("[data-question]");
  if (act === "insp-save-question") {
    const get = (f) => { const el = questionBox.querySelector(`[data-q="${f}"]`); return el ? el.value.trim() : null; };
    if (!get("label")) return speak(questionBox, "The question needs some words.", true);
    const options = uniqueText(get("options").split("\n").map(o => o.trim()).filter(Boolean));
    if (get("field_type") === "choice" && options.length < 2) {
      return speak(questionBox, "A choice question needs at least two choices, one per line.", true);
    }
    const update = {
      label: get("label"), field_type: get("field_type"), options,
      help_text: get("help_text") || null, is_required: get("is_required") === "yes",
      is_active: get("is_active") === "yes"
    };
    if (get("after_class") !== null) update.after_class = get("after_class");
    speak(questionBox, "Saving…", false);
    const { data, error } = await db.from("inspection_fields").update(update)
      .eq("id", questionBox.dataset.question).select();
    if (error) return speak(questionBox, refusal(error), true);
    if (!data || !data.length) return speak(questionBox, "Nothing changed: only an owner can edit questions.", true);
    inspOpenQuestion = null;
    await redraw();
    return speak($("inspQuestionMsg").closest(".row"), `Saved "${update.label}".`, false);
  }

  if (act === "insp-delete-question") {
    if (!confirm("Delete this question? Past inspections keep their answers to it. Hiding it instead can be undone.")) return;
    const { data, error } = await db.from("inspection_fields").delete()
      .eq("id", questionBox.dataset.question).select();
    if (error) return speak(questionBox, refusal(error), true);
    if (!data || !data.length) return speak(questionBox, "Nothing deleted: only an owner can delete questions.", true);
    inspOpenQuestion = null;
    await redraw();
    return;
  }

  // ---- an inspection
  const recordBox = button.closest("[data-insp]");
  if (!recordBox) return;
  const inner = recordBox.querySelector(".inner");
  const record = inspections.find(r => r.id === recordBox.dataset.insp);

  if (act === "insp-delete") {
    if (!confirm(`Delete this inspection of ${inspTitle(record)}, photos and all? This can't be undone.`)) return;
    const { data, error } = await db.from("inspections").delete().eq("id", record.id).select();
    if (error) return speak(inner, refusal(error), true);
    if (!data || !data.length) return speak(inner, "Nothing deleted: only an admin can delete inspections.", true);
    const paths = inspPhotoPaths(record);
    if (paths.length) await db.storage.from("inspection-photos").remove(paths);
    await loadInspections();
    return inspShow("list");
  }

  if (act === "insp-save") {
    const removed = [];
    const collect = (stage, snapshot, base) => {
      const out = { ...(base || {}) };
      inner.querySelectorAll(`[data-ans^="${stage}|"]`).forEach(el => {
        const id = el.dataset.ans.split("|")[1];
        const raw = el.value.trim();
        if (raw === "") { delete out[id]; return; }
        if (el.dataset.type === "number") {
          const n = Number(raw.replace(/,/g, ""));
          if (!Number.isFinite(n)) throw new Error(`"${raw}" isn't a number.`);
          out[id] = n;
        } else if (el.dataset.type === "yes_no") {
          out[id] = raw === "yes";
        } else {
          out[id] = raw;
        }
      });
      (snapshot || []).filter(f => f.type === "photos").forEach(f => {
        const id = inspKey(f.id);
        const before = Array.isArray(out[id]) ? out[id] : [];
        const kept = [...inner.querySelectorAll(`[data-keep="${stage}|${id}"]`)].filter(c => c.checked).map(c => c.value);
        before.filter(p => !kept.includes(p)).forEach(p => removed.push(p));
        out[id] = kept;
      });
      return out;
    };

    let update;
    try {
      update = { answers: collect("before", record.fields_snapshot, record.answers) };
      if (record.post_fields_snapshot) {
        update.post_answers = collect("after", record.post_fields_snapshot, record.post_answers);
      }
    } catch (e) {
      return speak(inner, e.message, true);
    }

    speak(inner, "Saving…", false);
    const { data, error } = await db.from("inspections").update(update).eq("id", record.id).select();
    if (error) return speak(inner, refusal(error), true);
    if (!data || !data.length) return speak(inner, "Nothing changed: only an admin can edit inspections.", true);
    if (removed.length) await db.storage.from("inspection-photos").remove(removed);
    await redraw();
    const again = document.querySelector("#inspAdmin [data-insp] .inner");
    if (again) speak(again, "Saved.", false);
  }
});

// Up or down one place: every question spaced out first, so no two share a place.
async function inspMoveQuestion(button, id, way) {
  const form = inspForms.find(f => f.id === inspFormId);
  const questions = form ? form.inspection_fields || [] : [];
  const at = questions.findIndex(q => q.id === id), other = at + (way === "up" ? -1 : 1);
  if (at < 0 || other < 0 || other >= questions.length) return;
  const order = questions.map((q, n) => ({ id: q.id, sort_order: (n + 1) * 10 }));
  [order[at].sort_order, order[other].sort_order] = [order[other].sort_order, order[at].sort_order];
  for (const row of order) {
    if (questions.find(q => q.id === row.id).sort_order === row.sort_order) continue;
    const { error } = await db.from("inspection_fields").update({ sort_order: row.sort_order }).eq("id", row.id);
    if (error) return speak(button.closest("td"), /row-level/i.test(error.message) ? "Only an owner can change the forms." : error.message, true);
  }
  await loadInspections();
  renderInspectionsAdmin();
}

// ---- the Inspection Center, for everyone ----------------------------------

function inspectionView() {
  const head = hero("Inspection Center",
    "Walk-arounds, equipment checks and the records that go with them.", true);
  if (inspError) return head + inspectAppCard() + `<div class="card"><p class="error">Inspections couldn't be loaded.</p></div>`;
  const forms = inspForms.filter(f => f.is_active);
  if (!forms.length) return head + inspectAppCard() + comingSoon("No inspections have been set up yet.");

  const notice = inspNotice
    ? `<p class="lp-notice insp-notice" role="status">${icon("checkCircle", 17)} ${esc(inspNotice)}</p>` : "";
  inspNotice = "";
  return head + notice + inspectAppCard() + forms.map(form => {
    const records = inspections.filter(r => r.form_id === form.id);
    // Only whoever started an inspection can finish it (0065), so only theirs.
    const toDo = form.has_after_class
      ? records.filter(r => r.created_by === me.id && !r.post_submitted_at) : [];
    const draftHere = inspDraft && inspDraft.formId === form.id;
    return `
      <div class="group-title">${esc(form.title)}</div>
      <section class="lp-sec cab-admin insp-start" style="${lit("green")}">
        ${form.description ? `<p>${esc(form.description)}</p>` : ""}
        <div class="row">
          <button type="button" data-insp-start="${esc(form.id)}">${icon("plus", 16)}${form.has_after_class
            ? "Start a before-class inspection" : "Start an inspection"}</button>
          ${draftHere ? `<button type="button" class="ghost" data-view="inspform">Carry on with the one you started</button>` : ""}
        </div>
      </section>
      ${toDo.length ? `<p class="insp-sub">After class to do</p>
        <div class="insp-list">${toDo.map(r => `
          <button type="button" class="cab-card insp-finish" data-insp-after="${esc(r.id)}" style="${lit("amber")}">
            <b>${esc(inspTitle(r))}</b>
            <small>${esc(["Before class", inspWhen(r.submitted_at)].filter(Boolean).join(" · "))}</small>
            <span class="go">Finish after class &rsaquo;</span>
          </button>`).join("")}</div>` : ""}
      <p class="insp-sub">Recent inspections</p>
      <div class="insp-list">${records.map(inspRecordHtml).join("") || `<p class="note" style="margin-left:4px">None yet.</p>`}</div>`;
  }).join("");
}

// ---- Field Status (0162) ---------------------------------------------------------
//
// For someone with the tick at a company linked to it: Open Field Status asks
// the inspect-link function for a one-time sign-in link, and opens it in a new
// tab, where Field Status's website signs them in. The tab is opened inside the
// click, so the browser doesn't block it, and pointed at the link once it's
// back. Their tick is read on its own, so this works before 0162 has run.
//
// The other way round: Sign In with Agri-Barn on Field Status's website comes
// here as ?open=inspect-app. It's kept for this tab through signing in
// (Microsoft's round trip included) and taken off the address; once they're
// in, start() calls openInspectAppWhenAsked(), which asks for the link and
// goes there in this same tab, or shows the Inspection Center saying why not.

let myInspectAccess = null, myInspectLoading = false, inspectAppProblem = "", inspectAppOpening = false;
const INSPECT_ASKED_KEY = "agri.openInspectApp";

(function inspectAppAsked() {
  if (new URLSearchParams(location.search).get("open") !== "inspect-app") return;
  try { sessionStorage.setItem(INSPECT_ASKED_KEY, "1"); } catch { window.inspectAppAsked = true; }
  history.replaceState(null, "", location.pathname);
  if (!$("authError").textContent) {
    $("authError").textContent = `Sign in, and ${INSPECT_APP_NAME} opens signed in as you.`;
    $("authError").className = "co-ok";
  }
})();

async function loadMyInspectAccess() {
  myInspectLoading = true;
  const { data } = await db.from("profiles").select("inspect_access").eq("id", me.id).maybeSingle();
  myInspectLoading = false;
  myInspectAccess = !!(data && data.inspect_access);
  if (myInspectAccess && viewShown === "inspection") showView("inspection");
}

// The one-time link, or the function's own words on why not.
async function askInspectLink() {
  const { data, error } = await db.functions.invoke("inspect-link", { body: { action: "open" } });
  if (!error) return data;
  return error.context && error.context.json ? error.context.json().catch(() => null) : null;
}

async function openInspectAppWhenAsked() {
  let asked = !!window.inspectAppAsked;
  try {
    asked = asked || sessionStorage.getItem(INSPECT_ASKED_KEY) === "1";
    sessionStorage.removeItem(INSPECT_ASKED_KEY);
  } catch { /* private window: the flag above */ }
  window.inspectAppAsked = false;
  if (!asked) return;
  inspectAppProblem = "";
  inspectAppOpening = true;
  showView("inspection");
  const said = await askInspectLink();
  if (said && said.url) {
    location.replace(said.url);
    return;
  }
  inspectAppOpening = false;
  inspectAppProblem = (said && said.error) || `${INSPECT_APP_NAME} didn't open. Try again in a moment.`;
  showView("inspection");
}

function inspectAppCard() {
  // Said whether or not the card shows: someone sent here from Field Status
  // without the tick is told why.
  const said = inspectAppOpening
    ? `<p class="note" role="status" style="margin:0 4px 14px">Opening ${esc(INSPECT_APP_NAME)}…</p>`
    : inspectAppProblem ? `<p class="error" role="alert" style="margin:-4px 4px 14px">${esc(inspectAppProblem)}</p>` : "";
  if (!companyLinkedToInspect() || !me) return said;
  if (myInspectAccess === null) {
    if (!myInspectLoading) loadMyInspectAccess();
    return said;
  }
  if (!myInspectAccess) return said;
  return `<div class="link-grid" style="margin-bottom:14px">
      <button type="button" class="link-card" data-inspect-open style="width:100%;text-align:left;${lit("green")}">
        <span class="well">${icon("inspection")}</span>
        <span><b>Open ${esc(INSPECT_APP_NAME)}</b>
          <span>Preseason inspections of your customers' guidance and planter technology, in ${esc(INSPECT_APP_NAME)},
            signed in as you.</span>
          <span class="go">Open ${esc(INSPECT_APP_NAME)} &nearr;</span></span>
      </button></div>
    ${said}`;
}

document.addEventListener("click", async (event) => {
  if (!event.target.closest("[data-inspect-open]")) return;
  inspectAppProblem = "";
  const tab = window.open("", "_blank");
  const said = await askInspectLink();
  if (said && said.url && tab) {
    tab.opener = null;
    tab.location = said.url;
    return;
  }
  if (tab) tab.close();
  inspectAppProblem = (said && said.error) || `${INSPECT_APP_NAME} didn't open. Try again in a moment.`;
  if (viewShown === "inspection") showView("inspection");
});

// ---- filling one in --------------------------------------------------------------
//
// The same inspection as the app's InspectionFormView, from the same form
// definition, saved the same way: photos to inspection-photos under
// <you>/<inspection>/<photo>.jpg, then the row (before class, or the only
// part), or complete_inspection() for the after-class part, which checks it's
// yours to finish (0065). An inspection started here can be finished in the
// app, and the other way round.
//
// What's filled in is kept in inspDraft until it's sent or cancelled, so going
// to another page and coming back finds it as it was.

let inspDraft = null;
let inspNotice = "";

const inspActiveFields = (form) => (form.inspection_fields || []).filter(f => f.is_active);
// Asked once, before class, and shown after class as it was: as InspectionField.carriesOver.
const inspCarries = (f) => f.after_class === "carry" && f.field_type !== "photos";

function inspNumber(value) {
  const text = String(value ?? "").replace(/,/g, "").trim();
  return text !== "" && isFinite(Number(text)) ? Number(text) : null;
}

function inspAnswered(field, draft) {
  const v = draft.values[inspKey(field.id)];
  switch (field.field_type) {
    case "number": return inspNumber(v) !== null;
    case "date": return !!v;
    case "yes_no": return typeof v === "boolean";
    case "photos": return (draft.photos[inspKey(field.id)] || []).length > 0;
    default: return !!String(v ?? "").trim();
  }
}

function inspStartDraft(form, stage, recordId) {
  const values = {};
  // A date starts as today, as in the app.
  inspActiveFields(form).filter(f => f.field_type === "date").forEach(f => { values[inspKey(f.id)] = todayISO(); });
  inspDraft = { formId: form.id, stage, recordId: recordId || null, values, photos: {}, showMissing: false };
}

function inspDiscardDraft() {
  if (!inspDraft) return;
  Object.values(inspDraft.photos).flat().forEach(p => URL.revokeObjectURL(p.url));
  inspDraft = null;
}

function inspDraftParts() {
  const form = inspForms.find(f => f.id === inspDraft.formId);
  const record = inspDraft.recordId ? inspections.find(r => r.id === inspDraft.recordId) : null;
  const fields = form ? inspActiveFields(form) : [];
  const after = inspDraft.stage === "after";
  return { form, record, fields,
           asked: after ? fields.filter(f => !inspCarries(f)) : fields,
           carried: after ? fields.filter(inspCarries) : [] };
}

function inspFieldHtml(field, record) {
  const key = inspKey(field.id);
  const v = inspDraft.values[key];
  const flagged = inspDraft.showMissing && field.is_required && !inspAnswered(field, inspDraft);
  const earlier = inspDraft.stage === "after" && record && field.field_type !== "photos"
    ? inspDisplay((record.answers || {})[key], field.field_type) : "";
  const chip = (label, on, attrs) =>
    `<button type="button" class="chip${on ? " on" : ""}" aria-pressed="${on}" ${attrs}>${esc(label)}</button>`;

  let input;
  switch (field.field_type) {
    case "long_text":
      input = `<textarea rows="3" data-insp-field="${key}" id="insp-in-${key}">${esc(v || "")}</textarea>`; break;
    case "number":
      input = `<input type="text" inputmode="decimal" placeholder="0" data-insp-field="${key}" id="insp-in-${key}" value="${esc(v ?? "")}">`; break;
    case "date":
      input = `<input type="date" data-insp-field="${key}" id="insp-in-${key}" value="${esc(v || "")}">`; break;
    case "choice":
      input = `<div class="chips">${(field.options || []).map(o =>
        chip(o, v === o, `data-insp-choice="${key}" data-value="${esc(o)}"`)).join("")}</div>`; break;
    case "yes_no":
      input = `<div class="chips">${chip("Yes", v === true, `data-insp-yesno="${key}" data-value="true"`)}${
        chip("No", v === false, `data-insp-yesno="${key}" data-value="false"`)}</div>`; break;
    case "photos": {
      const list = inspDraft.photos[key] || [];
      input = `${list.length ? `<div class="insp-thumbs">${list.map(p => `<span class="insp-thumb">
          <img src="${esc(p.url)}" alt="">
          <button type="button" data-insp-unphoto="${key}" data-photo-id="${esc(p.id)}" aria-label="Remove photo">×</button>
        </span>`).join("")}</div>` : ""}
        <p class="note insp-photo-count">${esc(photoCountText(list.length))}</p>
        ${list.length < PHOTOS_PER_QUESTION ? `<label class="pdf insp-add-photo" for="insp-in-${key}">${icon("camera", 15)} ${list.length ? "Add more photos" : "Add photos"}</label>
        <input type="file" id="insp-in-${key}" accept="image/*" multiple data-insp-photos="${key}" class="hidden">` : ""}`;
      break;
    }
    default:
      // Autocorrect turns "Fendt" into "Fender".
      input = `<input type="text" autocomplete="off" autocorrect="off" spellcheck="false" data-insp-field="${key}" id="insp-in-${key}" value="${esc(v || "")}">`;
  }

  // Buttons aren't one box a label can point at, so they're a named group.
  const picks = ["choice", "yes_no"].includes(field.field_type);
  const name = `${esc(field.label)}${field.is_required ? `<span class="req" aria-hidden="true">*</span>` : ""}`;
  return `<div class="insp-q${flagged ? " missing" : ""}${inspAnswered(field, inspDraft) ? " done" : ""}" id="insp-card-${key}"${
      picks ? ` role="group" aria-labelledby="insp-name-${key}"` : ""}>
    <div class="insp-ask">
      ${picks ? `<span class="insp-name" id="insp-name-${key}">${name}</span>` : `<label class="insp-name" for="insp-in-${key}">${name}</label>`}
      ${field.help_text ? `<p>${esc(field.help_text)}</p>` : ""}
      ${earlier ? `<p class="insp-earlier">${icon("clock", 14)} Before class: ${esc(earlier)}</p>` : ""}
    </div>
    <div class="insp-answer">${input}</div>
    <span class="insp-tick">${icon("checkCircle", 18)}</span>
  </div>`;
}

// How much is answered, and what's still needed once someone's tried to send.
function inspProgress() {
  const { asked } = inspDraftParts();
  const done = asked.filter(f => inspAnswered(f, inspDraft)).length;
  return { done, total: asked.length, share: asked.length ? Math.round(done / asked.length * 100) : 0,
    missing: inspDraft.showMissing ? asked.filter(f => f.is_required && !inspAnswered(f, inspDraft)) : [] };
}
const inspNeeded = (missing) => missing.length ? `Still needed: ${missing.map(f => f.label).join(", ")}.` : "";

function inspShowProgress() {
  const now = inspProgress(), bar = $("inspBar");
  if (!bar) return;
  bar.style.width = `${now.share}%`;
  $("inspCount").textContent = `${now.done} of ${now.total} answered`;
  $("inspMissing").textContent = inspNeeded(now.missing);
}

function inspFormView() {
  if (!inspDraft) {
    return hero("Inspection") + `<div class="card"><p class="note" style="margin:0">Nothing's being filled in.
      Start one from the <button type="button" class="linkish" data-view="inspection">Inspection Center</button>.</p></div>`;
  }
  const { form, record, asked, carried } = inspDraftParts();
  if (!form || (inspDraft.stage === "after" && !record)) {
    inspDiscardDraft();
    return hero("Inspection") + `<div class="card"><p class="note" style="margin:0">That inspection isn't available any more.</p></div>`;
  }
  const twoPart = form.has_after_class;
  const before = inspDraft.stage === "before";
  const now = inspProgress();

  return hero(form.title, twoPart ? (before ? "Before class" : "After class") : "New inspection")
    + `<div class="insp-form">
      <section class="lp-status insp-intro" style="${lit("green")}">
        ${twoPart ? `<span class="cab-tag">${before ? "Part 1 of 2 · Before class" : "Part 2 of 2 · After class"}</span>` : ""}
        ${before ? "" : `<b>${esc(inspTitle(record))}</b>`}
        ${twoPart ? `<p>${before
            ? "Save this before the class starts. The after-class part will be waiting under “After class to do”, here or in the app."
            : "Answer the same questions now the class is over."}</p>`
          : form.description ? `<p>${esc(form.description)}</p>` : ""}
        <span class="insp-meter" aria-hidden="true"><i id="inspBar" style="width:${now.share}%"></i></span>
        <small id="inspCount" aria-live="polite">${now.done} of ${now.total} answered</small>
      </section>
      ${carried.length ? `<section class="lp-sec insp-carried" style="${lit("slate")}"><h3>From before class</h3>
          <dl class="insp-answers">${carried.map(f => `<div><dt>${esc(f.label)}</dt>
            <dd>${esc(inspDisplay((record.answers || {})[inspKey(f.id)], f.field_type) || "—")}</dd></div>`).join("")}</dl></section>` : ""}
      <section class="lp-sec cab-admin insp-questions" style="${lit("green")}">${asked.map(f => inspFieldHtml(f, record)).join("")}</section>
      <p class="error" id="inspMissing">${esc(inspNeeded(now.missing))}</p>
      <div class="row insp-actions">
        <button type="button" data-insp-submit>${!twoPart ? "Submit inspection"
          : before ? "Save before-class inspection" : "Finish after-class inspection"}</button>
        <button type="button" class="ghost" data-insp-cancel>Cancel</button>
        <span class="msg" id="inspFormMsg"></span>
      </div>
    </div>`;
}

// One question's card drawn again, after a pick or a photo, without redrawing
// the rest of the page and losing what's being typed.
function inspRedrawField(key) {
  const { record, asked } = inspDraftParts();
  const field = asked.find(f => inspKey(f.id) === key);
  const card = $(`insp-card-${key}`);
  if (field && card) card.outerHTML = inspFieldHtml(field, record);
  inspShowProgress();
}

// A phone photo is several megabytes; 1600 pixels on the long side, as the
// app sends, is plenty to see a scratch.
async function inspShrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return await new Promise((resolve, reject) =>
    canvas.toBlob(b => b ? resolve(b) : reject(new Error("unreadable")), "image/jpeg", 0.8));
}

async function inspSubmit(button) {
  const { form, record, fields, asked, carried } = inspDraftParts();
  inspDraft.showMissing = true;
  const missing = asked.filter(f => f.is_required && !inspAnswered(f, inspDraft));
  if (missing.length) {
    missing.forEach(f => inspRedrawField(inspKey(f.id)));
    const first = $(`insp-card-${inspKey(missing[0].id)}`);
    if (first) first.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  $("inspMissing").textContent = "";

  const msg = $("inspFormMsg");
  button.disabled = true;
  msg.className = "msg";
  msg.textContent = "Sending…";

  const before = inspDraft.stage === "before";
  const id = inspDraft.recordId || crypto.randomUUID();
  const folder = `${me.id}/${id}`;
  const answers = {};
  // Carried answers go into the after-class part too, so it reads complete on its own.
  carried.forEach(f => {
    const k = inspKey(f.id);
    if (record && record.answers && record.answers[k] !== undefined) answers[k] = record.answers[k];
  });

  try {
    for (const f of asked) {
      const k = inspKey(f.id);
      const v = inspDraft.values[k];
      if (["text", "long_text", "choice"].includes(f.field_type)) {
        if (String(v ?? "").trim()) answers[k] = String(v).trim();
      } else if (f.field_type === "number") {
        if (inspNumber(v) !== null) answers[k] = inspNumber(v);
      } else if (f.field_type === "date") {
        if (v) answers[k] = v;
      } else if (f.field_type === "yes_no") {
        if (typeof v === "boolean") answers[k] = v;
      } else if (f.field_type === "photos") {
        const paths = [];
        for (const photo of inspDraft.photos[k] || []) {
          const path = `${folder}/${photo.id}.jpg`;
          const { error } = await db.storage.from("inspection-photos")
            .upload(path, photo.blob, { contentType: "image/jpeg", upsert: true });
          if (error) throw new Error(`A photo didn't upload: ${error.message}`);
          paths.push(path);
        }
        if (paths.length) answers[k] = paths;
      }
    }

    const snapshot = fields.map(f => ({ id: f.id, label: f.label, type: f.field_type }));
    const { error } = before
      ? await db.from("inspections").insert({ id, form_id: form.id, answers, fields_snapshot: snapshot })
      : await db.rpc("complete_inspection", { target: id, after_answers: answers, after_snapshot: snapshot });
    if (error) throw new Error(error.message);
  } catch (e) {
    button.disabled = false;
    msg.className = "msg error";
    msg.textContent = `It wasn't saved. ${e.message}`;
    return;
  }

  inspDiscardDraft();
  await loadInspections();
  inspNotice = !form.has_after_class ? "Inspection submitted."
    : before ? "Before-class inspection saved. After class, finish it under “After class to do”, here or in the app."
    : "After-class inspection saved. The inspection is complete.";
  showView("inspection");
}

document.addEventListener("click", (event) => {
  const start = event.target.closest("[data-insp-start]");
  if (start) {
    const form = inspForms.find(f => f.id === start.dataset.inspStart);
    if (!form) return;
    if (inspDraft && !confirm("Discard the inspection you started and begin a new one?")) return;
    inspDiscardDraft();
    inspStartDraft(form, "before");
    return showView("inspform");
  }
  const after = event.target.closest("[data-insp-after]");
  if (after) {
    const record = inspections.find(r => r.id === after.dataset.inspAfter);
    const form = record && inspForms.find(f => f.id === record.form_id);
    if (!form) return;
    const same = inspDraft && inspDraft.recordId === record.id;
    if (!same && inspDraft && !confirm("Discard the inspection you started and finish this one instead?")) return;
    if (!same) { inspDiscardDraft(); inspStartDraft(form, "after", record.id); }
    return showView("inspform");
  }
  if (!inspDraft) return;
  const choice = event.target.closest("[data-insp-choice]");
  if (choice) {
    const key = choice.dataset.inspChoice;
    inspDraft.values[key] = inspDraft.values[key] === choice.dataset.value ? undefined : choice.dataset.value;
    return inspRedrawField(key);
  }
  const yesNo = event.target.closest("[data-insp-yesno]");
  if (yesNo) {
    const key = yesNo.dataset.inspYesno, value = yesNo.dataset.value === "true";
    inspDraft.values[key] = inspDraft.values[key] === value ? undefined : value;
    return inspRedrawField(key);
  }
  const unphoto = event.target.closest("[data-insp-unphoto]");
  if (unphoto) {
    const key = unphoto.dataset.inspUnphoto;
    const list = inspDraft.photos[key] || [];
    const gone = list.find(p => p.id === unphoto.dataset.photoId);
    if (gone) URL.revokeObjectURL(gone.url);
    inspDraft.photos[key] = list.filter(p => p !== gone);
    return inspRedrawField(key);
  }
  const submit = event.target.closest("[data-insp-submit]");
  if (submit) return inspSubmit(submit);
  if (event.target.closest("[data-insp-cancel]")) {
    if (!confirm("Discard this inspection? Nothing has been saved.")) return;
    inspDiscardDraft();
    return showView("inspection");
  }
});

// Typing is kept as it happens; nothing is redrawn, so the cursor stays put.
document.addEventListener("input", (event) => {
  const key = event.target.dataset && event.target.dataset.inspField;
  if (!key || !inspDraft) return;
  inspDraft.values[key] = event.target.value;
  const field = inspDraftParts().asked.find(f => inspKey(f.id) === key), row = $(`insp-card-${key}`);
  if (!field || !row) return;
  const answered = inspAnswered(field, inspDraft);
  row.classList.toggle("done", answered);
  row.classList.toggle("missing", inspDraft.showMissing && field.is_required && !answered);
  inspShowProgress();
});

document.addEventListener("change", async (event) => {
  const key = event.target.dataset && event.target.dataset.inspPhotos;
  if (!key || !inspDraft) return;
  const picked = [...event.target.files];
  const files = picked.slice(0, Math.max(0, PHOTOS_PER_QUESTION - (inspDraft.photos[key] || []).length));
  event.target.value = "";
  const unread = [];
  for (const file of files) {
    try {
      const blob = await inspShrink(file);
      if ((inspDraft.photos[key] ||= []).length >= PHOTOS_PER_QUESTION) break;
      inspDraft.photos[key].push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) });
    } catch { unread.push(file.name); }
  }
  inspRedrawField(key);
  if (picked.length > files.length) alert(photoTrimText(files.length));
  if (unread.length) alert(`These couldn't be read as photos here: ${unread.join(", ")}. A JPEG or PNG works in any browser.`);
});

// ---- inspection PDF -----------------------------------------------------------
//
// The same layout as the app's export: before and after class side by side with
// a changed condition in red, then the photos from each part.

const pdfSafe = (s) => String(s ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/[–—]/g, "-").replace(/…/g, "...").replace(/→/g, "->");

async function inspPhotoData(path) {
  return storagePhotoData("inspection-photos", path, inspPhotoUrls);
}

// A stored photo shrunk to 1200 pixels, as a JPEG data URL a PDF can take.
// `urls` remembers signed links so the same photo isn't signed twice.
async function storagePhotoData(bucket, path, urls = {}) {
  if (!urls[path]) {
    const { data } = await db.storage.from(bucket).createSignedUrl(path, 3600);
    if (data && data.signedUrl) urls[path] = data.signedUrl;
  }
  if (!urls[path]) return null;
  try {
    const blob = await (await fetch(urls[path])).blob();
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { url: canvas.toDataURL("image/jpeg", 0.8), width: canvas.width, height: canvas.height };
  } catch {
    return null;
  }
}

async function downloadInspectionPDF(record, button) {
  const original = button ? button.textContent : "";
  if (button) { button.disabled = true; button.textContent = "Preparing…"; }

  try {
    const form = inspForms.find(f => f.id === record.form_id);
    const twoPart = (form && form.has_after_class) || !!record.post_fields_snapshot;
    const done = !!record.post_submitted_at;
    const key = (f) => inspKey(f.id);

    const questions = [...(record.fields_snapshot || [])];
    (record.post_fields_snapshot || []).forEach(f => {
      if (!questions.some(q => key(q) === key(f))) questions.push(f);
    });

    const photoPaths = (snapshot, answers) => (snapshot || []).filter(f => f.type === "photos")
      .flatMap(f => (answers && Array.isArray(answers[key(f)])) ? answers[key(f)] : []);
    const changed = await sentPhotosChanged("inspection", record.id);
    let gone = 0;
    const load = async (paths) => (await Promise.all(paths.map(async (path) => {
      const photo = await inspPhotoData(path);
      if (!photo && changed.has(path)) gone++;
      return photo && { ...photo, changed: changed.has(path) };
    }))).filter(Boolean);
    const beforePhotos = await load(photoPaths(record.fields_snapshot, record.answers));
    const afterPhotos = await load(photoPaths(record.post_fields_snapshot, record.post_answers));

    const PAGE_W = 612, PAGE_H = 792, MARGIN = 44, WIDTH = PAGE_W - MARGIN * 2;
    const doc = new jspdf.jsPDF({ unit: "pt", format: "letter" });
    let y = MARGIN;
    const ensure = (needed) => { if (y + needed > PAGE_H - MARGIN - 20) { doc.addPage(); y = MARGIN; } };
    const write = (str, x, top, { size = 10.5, style = "normal", color = [0, 0, 0], width } = {}) => {
      doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...color);
      const lines = width ? doc.splitTextToSize(pdfSafe(str), width) : [pdfSafe(str)];
      doc.text(lines, x, top + size * 0.85);
      return lines.length * size * 1.25;
    };
    const measure = (str, width, size = 10.5, style = "normal") => {
      doc.setFont("helvetica", style); doc.setFontSize(size);
      return doc.splitTextToSize(pdfSafe(str), width).length * size * 1.25;
    };
    const when = (iso) => iso ? new Date(iso).toLocaleString("en-US",
      { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

    // Title band
    doc.setFillColor(204, 0, 51); doc.rect(MARGIN, y, WIDTH, 24, "F");
    write(((form && form.title) || "Inspection").toUpperCase(), MARGIN + 6, y + 5, { size: 14, style: "bold", color: [255, 255, 255] });
    y += 30;
    y += write(inspTitle(record), MARGIN, y, { size: 15, style: "bold", width: WIDTH }) + 2;
    const caption = (s) => { if (!s) return; ensure(14); write(s, MARGIN, y, { size: 9, color: [90, 90, 90] }); y += 13; };
    caption([locations[record.location_id], record.created_by_name && `Started by ${record.created_by_name}`]
      .filter(Boolean).join("    ·    "));
    if (twoPart) {
      caption(`Before class: ${when(record.submitted_at)}${record.created_by_name ? " by " + record.created_by_name : ""}`);
      caption(done ? `After class: ${when(record.post_submitted_at)}${record.post_by_name ? " by " + record.post_by_name : ""}`
                   : "After class: not done yet");
    } else {
      caption(`Submitted: ${when(record.submitted_at)}`);
    }
    if (record.edited_by_name) caption(`Corrected on the admin page by ${record.edited_by_name}`);

    const section = (title) => {
      ensure(40); y += 8;
      doc.setFillColor(237, 237, 237); doc.rect(MARGIN, y, WIDTH, 16, "F");
      write(title.toUpperCase(), MARGIN + 5, y + 3, { size: 10.5, style: "bold" });
      y += 21;
    };

    section("Answers");
    const cols = twoPart ? [150, (WIDTH - 150) / 2, (WIDTH - 150) / 2] : [150, WIDTH - 150];
    ensure(14);
    (twoPart ? ["QUESTION", "BEFORE CLASS", "AFTER CLASS"] : ["QUESTION", "ANSWER"]).reduce((x, t, i) => {
      write(t, x, y, { size: 7.5, style: "bold", color: [130, 130, 130] }); return x + cols[i];
    }, MARGIN);
    y += 12;

    questions.forEach(field => {
      const before = inspDisplay((record.answers || {})[key(field)], field.type) || "-";
      const afterRaw = done ? inspDisplay((record.post_answers || {})[key(field)], field.type) : "";
      const cells = twoPart ? [field.label, before, afterRaw || "-"] : [field.label, before];
      const height = Math.max(13, ...cells.map((c, i) => measure(c, cols[i] - 8, i === 0 ? 9.5 : 10.5, i === 0 ? "bold" : "normal")));
      ensure(height + 8);
      doc.setDrawColor(225, 225, 225); doc.line(MARGIN, y, MARGIN + WIDTH, y);
      y += 4;
      const highlight = twoPart && done && !["date", "number", "photos"].includes(field.type)
        && afterRaw && afterRaw !== before;
      let x = MARGIN;
      cells.forEach((c, i) => {
        write(c, x, y, { size: i === 0 ? 9.5 : 10.5, style: i === 0 ? "bold" : "normal", width: cols[i] - 8,
          color: i === 0 ? [80, 80, 80] : (i === 2 && highlight ? [204, 0, 51] : [0, 0, 0]) });
        x += cols[i];
      });
      y += height + 4;
    });

    const grid = (photos) => {
      const per = 3, gap = 10, cw = (WIDTH - gap * (per - 1)) / per, ch = cw * 0.75;
      photos.forEach((p, i) => {
        const col = i % per;
        if (col === 0) { if (i > 0) y += ch + gap; ensure(ch + 4); }
        const cx = MARGIN + col * (cw + gap);
        doc.setFillColor(242, 242, 242); doc.rect(cx, y, cw, ch, "F");
        const s = Math.min(cw / p.width, ch / p.height);
        const w = p.width * s, h = p.height * s;
        doc.addImage(p.url, "JPEG", cx + (cw - w) / 2, y + (ch - h) / 2, w, h);
        if (p.changed) {
          doc.setFillColor(204, 0, 51); doc.rect(cx, y + ch - 13, cw, 13, "F");
          write(PHOTO_CHANGED, cx + 5, y + ch - 11, { size: 8, style: "bold", color: [255, 255, 255] });
        }
      });
      if (photos.length) y += ch + gap;
    };
    const photoRowHeight = ((WIDTH - 20) / 3) * 0.75;
    if (beforePhotos.length) { ensure(photoRowHeight + 40); section(twoPart ? "Photos - Before Class" : "Photos"); grid(beforePhotos); }
    if (afterPhotos.length) { ensure(photoRowHeight + 40); section("Photos - After Class"); grid(afterPhotos); }
    if (gone) { y += 4; caption(`${gone === 1 ? "1 photo" : `${gone} photos`} sent with this inspection can't be found any more.`); }

    write(`Generated from the ${companyName()} web page · ${new Date().toLocaleDateString("en-US",
      { month: "short", day: "numeric", year: "numeric" })}`, MARGIN, PAGE_H - MARGIN, { size: 8, color: [130, 130, 130] });

    const date = (record.submitted_at || "").slice(0, 10);
    doc.save(pdfSafe(`${(form && form.title) || "Inspection"} ${inspTitle(record)} ${date}.pdf`)
      .replace(/[\\/:*?"<>|]/g, "-"));
  } finally {
    if (button) { button.disabled = false; button.textContent = original; }
  }
}

// One page: the hours used, and the condition after class beside what it was
// before, the same as the app's summary.
function downloadInspectionSummaryPDF(record) {
  const form = inspForms.find(f => f.id === record.form_id);
  const s = inspSummary(record);
  const key = (f) => inspKey(f.id);
  const RED = [204, 0, 51];

  const PAGE_W = 612, PAGE_H = 792, MARGIN = 44, WIDTH = PAGE_W - MARGIN * 2;
  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter" });
  let y = MARGIN;
  const ensure = (needed) => { if (y + needed > PAGE_H - MARGIN - 20) { doc.addPage(); y = MARGIN; } };
  const write = (str, x, top, { size = 10.5, style = "normal", color = [0, 0, 0], width } = {}) => {
    doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...color);
    const lines = width ? doc.splitTextToSize(pdfSafe(str), width) : [pdfSafe(str)];
    doc.text(lines, x, top + size * 0.85);
    return lines.length * size * 1.25;
  };
  const measure = (str, width, size = 10.5, style = "normal") => {
    doc.setFont("helvetica", style); doc.setFontSize(size);
    return doc.splitTextToSize(pdfSafe(str), width).length * size * 1.25;
  };
  const caption = (str) => { if (!str) return; ensure(14); write(str, MARGIN, y, { size: 9, color: [90, 90, 90] }); y += 13; };
  const title = (form && form.title) || "Inspection";

  doc.setFillColor(...RED); doc.rect(MARGIN, y, WIDTH, 24, "F");
  write(`${title.toUpperCase()} · SUMMARY`, MARGIN + 6, y + 5, { size: 14, style: "bold", color: [255, 255, 255] });
  y += 30;
  y += write(inspTitle(record), MARGIN, y, { size: 15, style: "bold", width: WIDTH }) + 2;

  // "Class: Fendt Level 4", when the form asks which class.
  const classQuestion = s.questions.find(f => f.type === "text" && /class/i.test(f.label || ""));
  const classAnswer = classQuestion ? inspDisplay((record.answers || {})[key(classQuestion)], "text") : "";
  caption([classAnswer && `${classQuestion.label}: ${classAnswer}`, locations[record.location_id]]
    .filter(Boolean).join("    ·    "));
  caption(`Before class: ${inspWhen(record.submitted_at)}${record.created_by_name ? " by " + record.created_by_name : ""}`);
  caption(record.post_submitted_at
    ? `After class: ${inspWhen(record.post_submitted_at)}${record.post_by_name ? " by " + record.post_by_name : ""}`
    : "After class: not done yet");
  y += 10;

  // The hours box: the figure, and how it was worked out or why it's missing.
  let value = "Not recorded", note, warn = false;
  if (!s.hoursQuestion) note = "This form has no hours question.";
  else if (s.used !== null) {
    value = inspHoursPhrase(s.used);
    note = `${inspHours(s.before)} before class → ${inspHours(s.after)} after class`;
    if (s.used < 0) { warn = true; note += ". The after-class reading is lower: check the readings."; }
  }
  else if (s.before === null && s.after !== null) note = "No hours reading was taken before class.";
  else if (s.before !== null) note = "No hours reading was taken after class.";
  else note = "No hours readings were taken.";

  const noteHeight = measure(note, WIDTH - 28, 9);
  const boxHeight = 50 + noteHeight;
  doc.setFillColor(245, 245, 245); doc.rect(MARGIN, y, WIDTH, boxHeight, "F");
  doc.setFillColor(...RED); doc.rect(MARGIN, y, 4, boxHeight, "F");
  write("HOURS USED", MARGIN + 14, y + 8, { size: 7.5, style: "bold", color: [130, 130, 130] });
  write(value, MARGIN + 14, y + 17, { size: 24, style: "bold", color: warn ? RED : [0, 0, 0] });
  write(note, MARGIN + 14, y + 46, { size: 9, color: [90, 90, 90], width: WIDTH - 28 });
  y += boxHeight + 8;

  if (s.conditions.length) {
    ensure(40); y += 8;
    doc.setFillColor(237, 237, 237); doc.rect(MARGIN, y, WIDTH, 16, "F");
    write("CONDITION AFTER CLASS", MARGIN + 5, y + 3, { size: 10.5, style: "bold" });
    y += 21;
    const cols = [150, (WIDTH - 150) / 2, (WIDTH - 150) / 2];
    ["QUESTION", "BEFORE CLASS", "AFTER CLASS"].reduce((x, t, i) => {
      write(t, x, y, { size: 7.5, style: "bold", color: [130, 130, 130] }); return x + cols[i];
    }, MARGIN);
    y += 12;
    s.conditions.forEach(field => {
      const before = inspDisplay((record.answers || {})[key(field)], field.type) || "-";
      const after = inspDisplay((record.post_answers || {})[key(field)], field.type) || "-";
      const cells = [field.label, before, after];
      const height = Math.max(13, ...cells.map((c, i) => measure(c, cols[i] - 8, i === 0 ? 9.5 : 10.5, i === 0 ? "bold" : "normal")));
      ensure(height + 8);
      doc.setDrawColor(225, 225, 225); doc.line(MARGIN, y, MARGIN + WIDTH, y);
      y += 4;
      // A changed condition after class is in red, so it stands out.
      const changed = after !== "-" && after !== before;
      let x = MARGIN;
      cells.forEach((c, i) => {
        write(c, x, y, { size: i === 0 ? 9.5 : 10.5, style: i === 0 ? "bold" : "normal", width: cols[i] - 8,
          color: i === 0 ? [80, 80, 80] : (i === 2 && changed ? RED : [0, 0, 0]) });
        x += cols[i];
      });
      y += height + 4;
    });
  }

  write(`Generated from the ${companyName()} web page · ${new Date().toLocaleDateString("en-US",
    { month: "short", day: "numeric", year: "numeric" })}`, MARGIN, PAGE_H - MARGIN, { size: 8, color: [130, 130, 130] });

  const date = (record.submitted_at || "").slice(0, 10);
  doc.save(pdfSafe(`${title} summary ${inspTitle(record)} ${date}.pdf`).replace(/[\\/:*?"<>|]/g, "-"));
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-insp-pdf], [data-insp-summary]");
  if (!button) return;
  event.preventDefault();
  if (button.dataset.inspSummary) {
    const record = inspections.find(r => r.id === button.dataset.inspSummary);
    if (record) downloadInspectionSummaryPDF(record);
    return;
  }
  const record = inspections.find(r => r.id === button.dataset.inspPdf);
  if (record) downloadInspectionPDF(record, button);
});

HOW_IT_WORKS.inspections = () => [
  ["Forms", [
    "A form is one kind of machine inspection. Add as many as you need: each shows in the Inspection Center, in the app and on this page.",
    "With a <b>before-class and after-class part</b>, someone starts it before a class and finishes it after. Until then it's counted as After class to do.",
    "A hidden form leaves the Inspection Center. The inspections made with it stay here."]],
  ["Questions", [
    "Edit one to change its wording, the kind of answer, whether it's required, or the hint under it. The arrows set the order.",
    "<b>Asked again</b> repeats it after class, with the answer from before beside it. <b>Carried over</b> copies that answer, for things a class doesn't change, like the make and model. Photos are always taken again.",
    "An inspection is named by its first two short answers, like \"Fendt · 724 Vario\", so put those two first."]],
  ["What a change reaches", [
    "Phones pick it up the next time the Inspection Center opens.",
    "Inspections already made keep the questions they were answered with. Rewording, hiding or deleting one never changes an old record."]],
  ["The inspections themselves", [
    "Every one, at every location. Filter by what's left to do or by form, or search for a machine, a person or a location.",
    "Open one to correct an answer, take out a photo, download its PDFs or delete it. Deleting is for good."]],
  ["Not these", [
    [companyHas("agco"), true].length && `Cranes, forklifts and vehicles have checks of their own: ${cabGoto("craneinspection", "Crane Inspection")} and ${cabGoto("forkliftinspection", "Forklift Inspection")} on the Safety dashboard, and ${cabGoto("fleetcheck", "Fleet Check")} here.`]]
];
