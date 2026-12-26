// Crane Qualifications, on the Safety dashboard
//
// Everyone on the People list and where they stand on the Crane & Rigging
// Qualification: qualified (and until when), running out in the next 60 days,
// expired, removed, or not taken. One table, every column sortable, with a
// search, a location to narrow to, and a spreadsheet of what's showing. The
// qualification is worked out exactly as everywhere else (craneStatus, in
// crane.js); Remove and Restore are the Crane Center's own.
//
// A person's location is the one their store answers to (storeLocation,
// in core.js): its name, its id, or one of its other names on Groups & Locations, so
// Field Support's people sit under Admin, the name it has now. A store no
// location answers to is named at the top, to be added there.

const CQ_SOON_DAYS = 60;
// cqJobs: the kinds of job ticked (jobPicksHtml); none is everyone.
let cqQuery = "", cqFilter = "taken", cqPlace = "all", cqJobs = [];
let cqSort = { key: "status", dir: 1 };

// What each row needs, worked out once a draw.
function cqRows() {
  const today = new Date(new Date().toDateString());
  const required = reqKinds.crane.rows;
  return tsPeople.map(r => {
    const st = craneStatus(r);
    const loc = storeLocation(r.store);
    const days = st.expires ? Math.round((st.expires - today) / 86400000) : null;
    const state = st.kind === "qualified" ? (days !== null && days <= CQ_SOON_DAYS ? "expiring" : "qualified") : st.kind;
    return {
      r, st, loc, state, days,
      name: `${r.first_name || ""} ${r.last_name || ""}`.trim() || r.email || "Someone",
      last: `${r.last_name || ""} ${r.first_name || ""}`.trim().toLowerCase(),
      place: loc ? locations[loc] || loc : r.store || "No location",
      job: (r.job || "").replace(/^\d+\s*-\s*/, ""),
      completed: st.completion ? st.completion.completed : "",
      required: required.some(q => q.person_key === r.person_key
        || (q.employee_number && q.employee_number === r.employee_number)
        || (q.email && r.email && q.email.toLowerCase() === r.email.toLowerCase()))
    };
  });
}

const CQ_STATES = {
  qualified: ["Qualified", "b-current", 0],
  expiring: ["Expiring", "b-expiring", 1],
  expired: ["Expired", "b-expired", 2],
  removed: ["Removed", "b-expired", 3],
  none: ["Not taken", "b-none", 4]
};
const CQ_FILTERS = [
  ["taken", "Has taken it", x => x.state !== "none"],
  ["qualified", "Qualified", x => x.state === "qualified" || x.state === "expiring"],
  ["expiring", `Expiring in ${CQ_SOON_DAYS} days`, x => x.state === "expiring"],
  ["expired", "Expired", x => x.state === "expired"],
  ["removed", "Removed", x => x.state === "removed"],
  ["none", "Not taken", x => x.state === "none"],
  ["requirednot", "Required, not qualified", x => x.required && x.state !== "qualified" && x.state !== "expiring"],
  ["all", "Everyone", () => true]
];
// The ones that are tiles, with what's said under each and its color.
const CQ_TILES = { qualified: ["can do the work today", "green"], expiring: ["still qualified, for now", "amber"], expired: ["need the course again", "red"],
  removed: ["taken away, with a reason", "steel"], none: ["on the People list", "slate"], requirednot: ["do the work without it", "red"] };

function cqSorted(rows) {
  const by = {
    name: (a, b) => a.last.localeCompare(b.last),
    place: (a, b) => a.place.localeCompare(b.place) || a.last.localeCompare(b.last),
    job: (a, b) => a.job.localeCompare(b.job) || a.last.localeCompare(b.last),
    status: (a, b) => CQ_STATES[a.state][2] - CQ_STATES[b.state][2] || (a.st.expires || 0) - (b.st.expires || 0) || a.last.localeCompare(b.last),
    completed: (a, b) => String(a.completed || "0").localeCompare(String(b.completed || "0")) || a.last.localeCompare(b.last),
    expires: (a, b) => (a.st.expires ? a.st.expires.getTime() : Infinity) - (b.st.expires ? b.st.expires.getTime() : Infinity) || a.last.localeCompare(b.last),
    required: (a, b) => (b.required - a.required) || a.last.localeCompare(b.last)
  }[cqSort.key];
  return rows.sort((a, b) => by(a, b) * cqSort.dir);
}

// What the search, the location and the job ticks leave, before the
// status filter: what the filters count.
function cqNarrowed(rows) {
  const words = cqQuery.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(x => (cqPlace === "all" || (cqPlace === "none" ? !x.loc : x.loc === cqPlace))
    && jobPicked(x.r, cqJobs)
    && words.every(w => `${x.name} ${x.place} ${x.r.store || ""} ${x.job} ${x.r.email || ""}`.toLowerCase().includes(w)));
}

function renderCraneQuals() {
  const box = $("craneQuals");
  if (!box) return;
  if (trainingStatusError || craneError) {
    box.innerHTML = `<div class="card"><p class="error">${esc(trainingStatusError || craneError)}</p></div>`;
    return;
  }
  const all = cqRows();
  const narrowed = cqNarrowed(all);
  const filter = CQ_FILTERS.find(f => f[0] === cqFilter) || CQ_FILTERS[0];
  const shown = cqSorted(narrowed.filter(filter[2]));
  const placesHere = [...new Set(all.filter(x => x.loc).map(x => x.loc))]
    .sort((a, b) => (locations[a] || a).localeCompare(locations[b] || b));
  const unmatched = [...new Set(all.filter(x => !x.loc).map(x => x.r.store || "(blank)"))].sort();
  const canChange = isAdmin();
  const myKey = (tsMine() || {}).person_key;
  const arrow = (key) => cqSort.key === key ? (cqSort.dir > 0 ? " ▲" : " ▼") : "";
  const head = (key, label) => `<th scope="col" aria-sort="${cqSort.key === key ? (cqSort.dir > 0 ? "ascending" : "descending") : "none"}">
    <button type="button" class="cab-sort${cqSort.key === key ? " on" : ""}" data-cq-sort="${key}">${label}<span aria-hidden="true">${arrow(key)}</span></button></th>`;
  const count = (id) => narrowed.filter(CQ_FILTERS.find(f => f[0] === id)[2]).length;
  const technicians = narrowed.filter(x => x.state === "none" && jobPicked(x.r, ["technician"])).length;

  box.innerHTML = `<div class="sx cab-admin" style="${lit("amber")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Cranes and rigging · Qualifications</span>
        <h2>Who's qualified for crane and rigging work</h2>
        <p>Everyone on the People list. Qualified means they've passed ${esc(craneCourse())}: graded in a class, finished online, or
          given as credit${craneMonthsWords() || ", with no expiry"}.</p>
      </div>
      <button type="button" class="pg-new" data-cq-csv>${icon("doc", 16)} Download spreadsheet</button>
    </section>
    ${unmatched.length ? `<p class="cq-unmatched">${icon("warning", 15)}<span>The People list has ${unmatched.map(s =>
      `<b>${esc(s)}</b> (${all.filter(x => !x.loc && (x.r.store || "(blank)") === s).length})`).join(", ")} as a location, and no location here
      answers to ${unmatched.length === 1 ? "it" : "them"}. Add it to the other names of the location it means, on ${cabGoto("org", "Groups &amp; Locations")},
      and they'll show there.</span></p>` : ""}
    <div class="sx-tiles six">${CQ_FILTERS.filter(([id]) => CQ_TILES[id]).map(([id, label]) => cabTile(label, sxNum(count(id)),
      id === "none" && technicians ? `${technicians} ${technicians === 1 ? "is a technician" : "are technicians"}` : CQ_TILES[id][0],
      { colour: CQ_TILES[id][1], data: `data-cq-filter="${id}"`, on: cqFilter === id, hot: id === "requirednot" && count(id) > 0 })).join("")}</div>
    <section class="sx-panel" style="${lit("amber")}">
      <header><h3>${filter[1]}</h3><span>${shown.length}</span><span class="msg" role="status"></span></header>
      <div class="cab-filters">
        <div class="chips">${CQ_FILTERS.filter(([id]) => !CQ_TILES[id]).map(([id, label]) =>
          `<button type="button" class="chip${cqFilter === id ? " on" : ""}" data-cq-filter="${id}">${label} · ${count(id)}</button>`).join("")}</div>
        <select id="cqPlace" aria-label="Location">
          <option value="all">All locations</option>
          ${placesHere.map(id => `<option value="${esc(id)}"${cqPlace === id ? " selected" : ""}>${esc(locations[id] || id)}</option>`).join("")}
          ${unmatched.length ? `<option value="none"${cqPlace === "none" ? " selected" : ""}>No matching location</option>` : ""}
        </select>
        ${jobPicksHtml("cq", cqJobs)}
        <input id="cqSearch" type="search" placeholder="Find a name, location or job" value="${esc(cqQuery)}" aria-label="Search">
      </div>
      ${shown.length ? `<div class="lc-scroll grows"><table class="lc-table">
        <thead><tr>${head("name", "Name")}${head("place", "Location")}${head("status", "Status")}${head("completed", "Completed")}${
          head("expires", "Expires")}${head("required", "Required")}${canChange ? "<th></th>" : ""}</tr></thead>
        <tbody>${shown.map(x => `<tr>
          <td><b>${esc(x.name)}</b>${x.job ? `<small>${esc(x.job)}</small>` : ""}</td>
          <td>${esc(x.place)}${x.loc && x.r.store && storeKey(x.r.store) !== storeKey(locations[x.loc] || "")
            ? `<small>Listed as ${esc(x.r.store)}</small>` : !x.loc ? `<small class="epa-missing">No matching location</small>` : ""}</td>
          <td><span class="badge ${CQ_STATES[x.state][1]}">${CQ_STATES[x.state][0]}</span>${
            x.state === "expiring" ? `<small>${x.days === 0 ? "Runs out today" : `${x.days} day${x.days === 1 ? "" : "s"} left`}</small>`
            : x.state === "removed" && x.st.change ? `<small>${esc(x.st.change.changed_by_name || "")}: ${esc(x.st.change.reason || "")}</small>` : ""}</td>
          <td>${x.completed ? esc(fmtDate(String(x.completed).slice(0, 10))) : "—"}</td>
          <td>${x.st.expires ? esc(craneDay(x.st.expires)) : x.state === "none" ? "—" : "No expiry"}</td>
          <td>${x.required ? `<span class="badge ${x.state === "qualified" || x.state === "expiring" ? "b-current" : "b-expired"}">Required</span>` : ""}</td>
          ${canChange ? `<td>${x.r.person_key === myKey || x.state === "none" || x.state === "expired" ? ""
            : x.state === "removed" ? `<button type="button" class="pdf" data-crane="restore" data-key="${esc(x.r.person_key)}">Restore</button>`
            : `<button type="button" class="pdf" data-crane="remove" data-key="${esc(x.r.person_key)}">Remove</button>`}</td>` : ""}
        </tr>`).join("")}</tbody></table></div>`
        : `<p class="sx-empty">${tsPeople.length ? "Nobody here." : "Nobody's on the People list yet."}</p>`}
    </section>
  </div>`;
}

function cqSpreadsheet() {
  const narrowed = cqNarrowed(cqRows());
  const filter = CQ_FILTERS.find(f => f[0] === cqFilter) || CQ_FILTERS[0];
  const rows = cqSorted(narrowed.filter(filter[2]));
  const iso = (d) => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "";
  downloadCSV(`Crane Qualifications ${fvToday()}.csv`, [["Name", "Job", "Location", "Listed as", "Status", "Completed", "Expires", "Required", "Work email"],
    ...rows.map(x => [x.name, x.job, x.place, x.r.store || "", CQ_STATES[x.state][0], x.completed ? String(x.completed).slice(0, 10) : "",
      iso(x.st.expires), x.required ? "Yes" : "", x.r.email || ""])]);
  return rows.length;
}

// Typing keeps the cursor where it was: the table is drawn again under it.
$("admin").addEventListener("input", (event) => {
  if (event.target.id !== "cqSearch") return;
  cqQuery = event.target.value;
  const at = event.target.selectionStart;
  renderCraneQuals();
  const again = $("cqSearch");
  if (again) { again.focus(); again.setSelectionRange(at, at); }
});
$("admin").addEventListener("change", (event) => {
  if (event.target.id === "cqPlace") { cqPlace = event.target.value; renderCraneQuals(); }
  if (event.target.dataset && event.target.dataset.jobPick === "cq") {
    cqJobs = jobPickToggle(cqJobs, event.target.value, event.target.checked);
    renderCraneQuals();
  }
});
$("admin").addEventListener("click", (event) => {
  const sort = event.target.closest("[data-cq-sort]");
  if (sort) {
    const key = sort.dataset.cqSort;
    cqSort = cqSort.key === key ? { key, dir: -cqSort.dir } : { key, dir: key === "required" || key === "completed" ? -1 : 1 };
    return renderCraneQuals();
  }
  const filter = event.target.closest("[data-cq-filter]");
  // A tile picked again goes back to everyone who's taken it.
  if (filter) { cqFilter = cqFilter === filter.dataset.cqFilter ? "taken" : filter.dataset.cqFilter; return renderCraneQuals(); }
  const csv = event.target.closest("[data-cq-csv]");
  if (csv) {
    const row = document.querySelector("#craneQuals .sx-panel header");
    try { const n = cqSpreadsheet(); speak(row, `Downloaded ${n} ${n === 1 ? "person" : "people"}.`, false); }
    catch (e) { speak(row, `Couldn't make it: ${e.message}`, true); }
  }
});

HOW_IT_WORKS.cranequals = () => [
  ["What makes someone qualified", [
    `Passing the course ticked for it in the ${cabGoto("courses", "Course Catalog")}, however they took it: a class that was graded, online, or credit given by hand.`,
    "How long it lasts is set on the course too. With nothing set, it doesn't run out.",
    "It's worked out from everyone's training records each time, so there's nothing to add here."]],
  ["Finding people", [
    "The tiles pick a standing: click one, and again to go back. Then narrow by location, by job, or by typing.",
    "Click a heading to sort by it, and again to turn it round. <b>Download spreadsheet</b> saves exactly what's showing."]],
  ["Expiring", [
    "The last 60 days. They're still qualified. Passing the course again starts the time over."]],
  ["Remove and Restore", [
    "<b>Remove</b> takes someone's qualification away, for a reason you give: an incident, say. They see the reason, and who gave it.",
    "Their training record isn't changed. <b>Restore</b> gives it back, and so does passing the course again.",
    "You can't do either to yourself."]],
  ["Required", [
    `Marks the people on ${cabGoto("crrequired", "Required Crane Operators")}. <b>Required, not qualified</b> is who's doing the work without it.`]]
];
