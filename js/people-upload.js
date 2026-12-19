// The People list's bulk upload
//
// For a company that isn't on Microsoft 365: a sheet to put everyone on the
// People list at once (0194). Download the sheet, fill in a row for each
// person, upload it. The page checks each row, the database says what it would
// do (plCheck, people-list.js), and nothing is saved until an owner presses the
// button. An upload only adds and updates: people leave the list by Remove, one
// at a time, and new ones are added by hand. With Microsoft keeping the list
// there's no upload, and the database refuses one.

// The sheet's columns, in order, and other headings read as the same thing: an
// HR system's export works as it comes.
const PU_COLUMNS = ["First name", "Last name", "Work email", "Employee number", "Job", "Location", "Department"];
const PU_HEADINGS = {
  first: ["first name", "firstname", "first"], last: ["last name", "lastname", "last", "surname"],
  email: ["work email", "email", "email address", "e-mail"],
  number: ["employee number", "employee #", "employee no", "employee id", "number"],
  job: ["job", "job title", "jobs", "title"], place: ["location", "store", "branch"], department: ["department"]
};
// The blank sheet's two made-up people, left in by mistake: never added.
const puExample = (email) => /@example\.com$/i.test(email);

const puPlaces = () => allLocations.filter(l => l.is_active !== false).map(l => l.name);
const puTemplate = () => {
  const place = puPlaces();
  return [PU_COLUMNS,
    ["Jordan", "Miller", "jordan.miller@example.com", "004217", "Service Technician", place[0] || "Main Street", "Service"],
    ["Sam", "Ruiz", "sam.ruiz@example.com", "004388", "Parts Counter", place[1] || place[0] || "Main Street", "Parts"]];
};
// Everyone on the list now, to change many at once and upload again.
const puExport = () => [PU_COLUMNS, ...plRows.filter(e => e.here && !e.left_off_at).map(e =>
  [e.first_name, e.last_name, e.email || "", e.employee_number || "", e.job || "", plPlace(e) === "No location" ? "" : plPlace(e), e.department || ""])];

// The sheet just read: its people, the rows left out and why, and what the
// database says it would do. Null with none.
let puSheet = null, puBusy = "", puProblem = "";

// The people in a sheet, and what's wrong with any of its rows. Null when it
// has no headings for a name and for an email or a number.
function puRead(rows) {
  let head = -1, col = null;
  for (let i = 0; i < Math.min(rows.length, 40) && head < 0; i++) {
    const names = (rows[i] || []).map(c => tsText(c).toLowerCase());
    const at = Object.fromEntries(Object.entries(PU_HEADINGS).map(([k, words]) => [k, names.findIndex(n => words.includes(n))]));
    if (at.first >= 0 && at.last >= 0 && (at.email >= 0 || at.number >= 0)) { head = i; col = at; }
  }
  if (head < 0) return null;
  const people = [], left = [], seen = new Set();
  let examples = 0;
  rows.slice(head + 1).forEach((r, i) => {
    const get = (k) => col[k] < 0 ? "" : tsText((r || [])[col[k]]);
    if (!(r || []).some(c => tsText(c))) return;
    const first = get("first"), last = get("last"), email = get("email").toLowerCase(), number = tsEmployeeNumber(get("number"));
    const name = `${first} ${last}`.trim(), row = `Row ${head + i + 2}`;
    if (puExample(email)) { examples++; return; }
    if (!name) return left.push(`${row}: no name.`);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return left.push(`${row}, ${name}: “${email}” isn't an email address.`);
    if (!number && !email) return left.push(`${row}, ${name}: needs an employee number or a work email.`);
    const key = number || email;
    if (seen.has(key)) return left.push(`${row}, ${name}: ${number ? `employee number ${number}` : email} is in the sheet already.`);
    seen.add(key);
    people.push({ person_key: key, employee_number: number || null, email: email || null, first_name: first, last_name: last, job: get("job"),
      // An HR system's "Store - 12 - Pasco" and "Department - 3 - Service" are Pasco and Service.
      store: get("place").replace(/^store\s*-\s*\d+\s*-\s*/i, ""), department: get("department").replace(/^department\s*-\s*\d+\s*-\s*/i, "") });
  });
  return { people, left, examples };
}

async function puFile(file) {
  if (!file || puBusy) return;
  puSheet = null; puProblem = ""; puBusy = "read"; renderPeopleList();
  try {
    const read = puRead(await rowsFromFile(file));
    if (!read) puProblem = `${file.name} isn't the sheet: its first row needs First name, Last name, and Work email or Employee number. Download the blank sheet and fill that in.`;
    else if (!read.people.length) puProblem = `Nobody to add in ${file.name}.${read.left.length ? ` ${read.left.slice(0, 5).join(" ")}`
      : read.examples ? " It only has the made-up examples: type your own people over them." : ""}`;
    else puSheet = { file: file.name, ...read, plan: await plCheck(read.people, "upload") };
  } catch (err) { puProblem = `${file.name} couldn't be read: ${err.message}`; }
  puBusy = ""; renderPeopleList();
}

function puCardHtml() {
  const any = plRows.some(e => e.here && !e.left_off_at);
  return `<section class="sx-panel" id="plUpload" style="--accent:var(--lit-amber)">
      <header><h3>Bulk upload</h3><span>Everyone at once, from a sheet</span></header>
      <p class="note">${any ? "To add a lot of people together. For one or two, <b>Add someone by hand</b> is quicker."
        : "The quickest way to start: put everyone who works here on the list together."} It adds new people and updates the ones already
        here. It never takes anyone off: press <b>Remove</b> beside someone who leaves.</p>
      <ol class="cs-steps">
        <li><b>Download the sheet</b>${any ? ", or everyone on the list now, to change many at once" : ""}. It opens in Excel, Numbers or Google Sheets.
          <span class="row" style="margin-top:6px">
            <button type="button" class="pdf" data-template="people">Download the blank sheet</button>
            ${any ? `<button type="button" class="pdf" data-export="people">Download the list now</button>` : ""}
          </span></li>
        <li><b>Fill in a row for each person.</b> Each needs a name, and an employee number or a work email. Write the location as it's named
          here${puPlaces().length ? ` (${esc(puPlaces().slice(0, 3).join(", "))}${puPlaces().length > 3 ? "…" : ""})` : ""}. A job with Technician
          in it counts as a technician; <button type="button" class="cab-goto" data-goto-tab="jobs">Jobs</button> changes that. A blank leaves what's
          already here.</li>
        <li><b>Upload it.</b> You see what it would change first, and nothing is saved until you press the button.
          <div class="drop" id="puDrop">${puBusy === "read" ? "Reading the sheet…" : `Drop the sheet here, or
            <label for="puFile" class="drop-pick">choose the file</label>
            <input id="puFile" type="file" class="hidden" accept=".csv,.xlsx,.xls,text/csv">`}</div></li>
      </ol>
      ${puProblem ? `<p class="error">${esc(puProblem)}</p>` : ""}
      ${puSheet ? puPreviewHtml() : ""}
    </section>`;
}

function puPreviewHtml() {
  const { plan: pv, left, file, people } = puSheet;
  const alike = pv.joined.filter(p => p.like && plRow(p.like));
  const changed = pv.changed + pv.back.length, already = pv.matched - pv.back.length;
  const tail = (p) => [p.number && `#${p.number}`, p.job, locations[p.location_id]].filter(Boolean).map(esc).join(" · ");
  return `<div class="pl-ms-preview">
      <p><b>${plCount(people.length, "person", "people")} in ${esc(file)}.</b> ${[
        pv.joined.length && `${pv.joined.length} new`, already && `${already} already on the list${pv.changed ? `, ${pv.changed} to update` : ", with nothing to change"}`,
        pv.back.length && `${pv.back.length} who had left, coming back`,
        pv.skipped && `${pv.skipped} left off the list, so skipped`].filter(Boolean).join("; ")}.</p>
      ${left.length ? `<p class="error">${plCount(left.length, "row")} left out:</p><ul class="pu-left">${left.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${alike.length ? `<p class="error">${alike.length === 1 ? "Someone new has" : `${alike.length} new people have`} the same name as someone already here:
        <b>${esc(alike.map(p => p.name).join(", "))}</b>. If ${alike.length === 1 ? "it's" : "they're"} the same person, use the employee number or email
        they have on the list, or they'll be on it twice.</p>` : ""}
      ${plMore(`${plCount(pv.joined.length, "new person", "new people")}`, pv.joined.map(p => `<b>${esc(p.name)}</b> ${tail(p)}`))}
      ${plChangesHtml(pv, "in the sheet")}
      ${pv.unplaced.length ? `<p class="error">No location here is called ${esc(pv.unplaced.map(u => `${u.store} (${u.people})`).join(", "))}. Anyone new there
        would have no location. Fix the name in the sheet, or add it to a location's other names on
        <button type="button" class="cab-goto" data-goto-tab="org">Groups &amp; Locations</button>.</p>` : ""}
      <div class="pl-actions">
        <button type="button" id="puApply" ${puBusy || !(pv.joined.length || changed) ? "disabled" : ""}>${puBusy === "apply" ? "Saving…"
          : pv.joined.length ? `Add ${plCount(pv.joined.length, "person", "people")}${changed ? ` and update ${changed}` : ""}`
          : changed ? `Update ${plCount(changed, "person", "people")}` : "Nothing to change"}</button>
        <button type="button" class="btn-secondary" id="puDiscard" ${puBusy ? "disabled" : ""}>Not this sheet</button>
        <span class="note"><b>Undo it</b>, at the top, takes it back.</span></div>
    </div>`;
}

async function puApply() {
  puBusy = "apply"; puProblem = ""; renderPeopleList();
  const { data, error } = await db.rpc("sync_employees", { people: puSheet.people, feed: "upload", file: puSheet.file, everyone_confirmed: false });
  puBusy = "";
  if (error) { puProblem = error.message; return renderPeopleList(); }
  puSheet = null;
  await plReload(`From the sheet: ${data.joined} added, ${data.changed} updated${data.back ? `, ${data.back} back on the list` : ""}${
    data.accounts ? `; ${plCount(data.accounts, "account")} switched back on` : ""}.`);
  window.scrollTo(0, 0);
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#puApply")) return puApply();
  if (e.target.closest("#puDiscard")) { puSheet = null; renderPeopleList(); }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "puFile") puFile(e.target.files[0]);
});
["dragenter", "dragover", "dragleave", "drop"].forEach(type => document.addEventListener(type, (e) => {
  const zone = e.target.closest && e.target.closest("#puDrop");
  if (!zone) return;
  e.preventDefault();
  zone.classList.toggle("over", type === "dragenter" || type === "dragover");
  if (type === "drop") puFile(e.dataTransfer.files[0]);
}));
