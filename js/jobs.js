// Jobs (migration 0150)
//
// Admin → People → Jobs: what each job title counts as. Technician, parts,
// sales, or everyone else. Technicians are who the dealer metric, Training
// Status, the Location Dashboard, the development maps, the Mock Schedule and the
// reports count, so every technician's title has to count as one; parts and
// sales are picked out by the reports' ticks, the Safety Manager's Required by
// job boxes and In-Person Training's averages (0180 marks each record).
//
// A title nobody has set is guessed from its words. The database decides who's
// marked a technician (job_kind_for() in 0150, on every save of someone's job,
// and again for everyone with a title when its mapping changes); jobKey() and
// jobKindGuess() here must say exactly what job_key() and job_kind_guess() say
// there, so the upload's preview matches what's published.

let jobKinds = [], jobKindsError = null, jobsQuery = "", jobsFilter = "all", jobsBusy = "", jobsSaid = "";

const JOB_KINDS = [
  { id: "technician", label: "Technician", plural: "Technicians", colour: "teal", what: "Counted by the dealer metric and Training Status" },
  { id: "parts", label: "Parts", plural: "Parts", colour: "amber", what: "Picked out on the reports and the Safety Manager's lists" },
  { id: "sales", label: "Sales", plural: "Sales", colour: "violet", what: "Picked out on the reports and the Safety Manager's lists" },
  { id: "other", label: "Everyone else", plural: "Everyone else", colour: "steel", what: "Not counted as any of these" },
];

// "4070 - Technician  Master" → "technician master": lower case, single
// spaces, a leading code left off. The same as job_key() in the database.
const jobKey = (job) => String(job || "").trim().toLowerCase().replace(/^[0-9]+\s*-\s*/, "").replace(/\s+/g, " ").trim();

// A title nobody has set, from its words: the same as job_kind_guess().
function jobKindGuess(job) {
  const key = jobKey(job);
  if (/\btechnician\b/.test(key)) return "technician";
  if (/\bparts\b/.test(key)) return "parts";
  if (/\bsales\b/.test(key)) return "sales";
  return "other";
}

// What a title counts as: the company's mapping, else the guess.
function jobKind(job) {
  const set = jobKinds.find(k => k.job_key === jobKey(job));
  return set ? set.kind : jobKindGuess(job);
}

// ---- Who a report counts, by kind of job --------------------------------------------------
//
// Where a report had a "Technicians only" box, it now ticks any of
// technicians, parts and sales; none ticked is everyone. Each training record
// says what its job counts as (job_kind, 0180, marked by the database as
// is_technician is). Before 0180 was run, the map here stands in.
const JOB_PICKS = ["technician", "parts", "sales"];
const JOB_PICK_NOUN = { technician: "technicians", parts: "parts people", sales: "salespeople" };

// A Training Status record, as it comes from the database or from tsModel().
function jobKindOf(p) {
  const marked = p.jobKind || p.job_kind;
  if (marked) return marked;
  if (p.isTech ?? p.is_technician) return "technician";
  const kind = jobKind(p.job);
  return kind === "technician" ? "other" : kind;
}
const jobPicked = (p, picks) => !picks.length || picks.includes(jobKindOf(p));

// "technicians", "parts people and salespeople", or "people" with none ticked.
function jobPickNoun(picks) {
  const words = JOB_PICKS.filter(k => picks.includes(k)).map(k => JOB_PICK_NOUN[k]);
  return !words.length ? "people" : words.length === 1 ? words[0]
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

// The ticks, for a report's controls. `name` says whose they are, for the
// report's own change handler: data-job-pick="<name>", value the kind.
function jobPicksHtml(name, picks) {
  return `<span class="job-picks" role="group" aria-label="Only these jobs"><span>Only</span>${JOB_PICKS.map(k =>
    `<label class="check"><input type="checkbox" data-job-pick="${esc(name)}" value="${k}"${picks.includes(k) ? " checked" : ""}>
      ${esc(JOB_KINDS.find(x => x.id === k).plural)}</label>`).join("")}</span>`;
}
// A tick put in or taken out: the new list, in the usual order.
const jobPickToggle = (picks, kind, on) => JOB_PICKS.filter(k => k === kind ? on : picks.includes(k));

// Owners keep it; admins read it too, so a program's job kinds are the company's own on the Location Dashboard.
async function loadJobKinds() {
  if (!me || !isAdmin()) return;
  const { data, error } = await db.from("job_kinds").select("*").order("job_key");
  jobKindsError = error ? error.message : null;
  jobKinds = error ? [] : data || [];
}

// Every title someone here has: on the People list (here now), or on Training
// Status, with how many on each.
function jobsTitles() {
  const titles = new Map();
  const add = (job, field) => {
    const key = jobKey(job);
    if (!key) return;
    const t = titles.get(key) || { key, job: String(job).trim().replace(/^[0-9]+\s*-\s*/, ""), list: 0, status: 0 };
    t[field]++;
    titles.set(key, t);
  };
  plRows.filter(e => e.here && !e.left_off_at).forEach(e => add(e.job, "list"));
  tsRows().forEach(r => add(r.job, "status"));
  jobKinds.forEach(k => { if (!titles.has(k.job_key)) titles.set(k.job_key, { key: k.job_key, job: k.job || k.job_key, list: 0, status: 0 }); });
  return [...titles.values()].map(t => {
    const set = jobKinds.find(k => k.job_key === t.key);
    return { ...t, kind: set ? set.kind : jobKindGuess(t.job), set, people: Math.max(t.list, t.status) };
  }).sort((a, b) => b.people - a.people || a.job.localeCompare(b.job));
}

// The ones on the list: a tile's, and what's searched for.
function jobsShown(all) {
  const q = jobsQuery.trim().toLowerCase();
  return all.filter(t => jobsFilter === "all" ? true : jobsFilter === "guessed" ? !t.set : t.kind === jobsFilter)
    .filter(t => !q || t.job.toLowerCase().includes(q));
}

// Training Status's people, as published (training-status.js keeps them).
const tsRows = () => (Array.isArray(tsPeople) ? tsPeople : []);

function renderJobs() {
  const box = $("jobsAdmin");
  if (!box) return;
  if (jobKindsError && /job_kinds|does not exist|schema cache/i.test(jobKindsError)) {
    box.innerHTML = `<div class="card"><p class="error">Run migration 0150_job_kinds.sql in the SQL editor, then reload this page.</p></div>`;
    return;
  }
  const all = jobsTitles();
  const guessed = all.filter(t => !t.set);
  const shown = jobsShown(all);
  const unset = shown.filter(t => !t.set);
  const peopleOf = (kind) => all.filter(t => t.kind === kind).reduce((n, t) => n + t.people, 0);
  const tile = (id, label, n, sub, colour, hot) =>
    cabTile(label, sxNum(n), sub, { colour, data: `data-jobs-filter="${id}"`, on: jobsFilter === id, hot });
  const labels = { all: "Every title", guessed: "Not set yet" };
  JOB_KINDS.forEach(k => { labels[k.id] = k.plural; });

  const place = listPlace(box, `${jobsFilter} ${jobsQuery}`);
  box.innerHTML = `<div class="sx cab-admin jobs" style="${lit("teal")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">People · Jobs</span>
        <h2>Who counts as what</h2>
        <p>Every job title on the People list and Training Status counts as a technician, parts, sales or everyone else.
          <b>Technicians are who the dealer metric counts</b>, and Training Status, the Location Dashboard${companyHas("agco")
          ? ", the Technician Development Map and the Mock Schedule" : ""} with it, so every technician's title has to count as one. A title
          nobody has set is guessed from its words: Technician, Parts or Sales. Set it to be sure; a change counts at once,
          with no new upload.</p>
      </div>
      ${unset.length ? `<button type="button" class="pg-new" data-job-keep-all ${jobsBusy ? "disabled" : ""}>${icon("check", 17)}${
        unset.length === 1 ? "Set 1 guess" : `Set ${unset.length === guessed.length ? "all" : "these"} ${unset.length} guesses`}</button>` : ""}
    </section>
    ${jobKindsError ? `<p class="error">${esc(jobKindsError)}</p>` : ""}
    <div class="sx-tiles six">
      ${tile("all", "Titles", all.length, `${sxNum(all.reduce((n, t) => n + t.people, 0))} people`, "slate")}
      ${JOB_KINDS.map(k => { const n = all.filter(t => t.kind === k.id).length;
        return tile(k.id, k.plural, peopleOf(k.id), `${n} ${n === 1 ? "title" : "titles"}`, k.colour); }).join("")}
      ${tile("guessed", "Not set yet", guessed.length, guessed.length ? "Guessed from their words" : "Every title is set", guessed.length ? "amber" : "green", guessed.length > 0)}
    </div>
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>${esc(labels[jobsFilter] || labels.all)}</h3><span>${sxNum(shown.length)} ${shown.length === 1 ? "title" : "titles"}</span>
        <input type="search" id="jobsSearch" class="cab-search" placeholder="Search a title" aria-label="Search job titles" value="${esc(jobsQuery)}"></header>
      <p class="note jobs-said" role="status">${esc(jobsSaid || (unset.length ? "If a guess is right, press That's right. If it isn't, pick what it counts as."
        : "Pick what a title counts as, and it's saved at once."))}</p>
      ${!shown.length ? `<p class="sx-empty">${all.length ? "No title matches." : "No job titles yet: they come from the People list and Training Status."}</p>` : `
      <div class="lc-scroll"><table class="lc-table jobs-table">
        <thead><tr><th>Job title</th><th>People</th><th>Counts as</th><th></th></tr></thead>
        <tbody>${shown.map(t => `<tr>
          <td><b>${esc(t.job)}</b>${t.set ? `<small>Set${t.set.updated_by_name ? ` by ${esc(t.set.updated_by_name)}` : ""}, ${esc(new Date(t.set.updated_at).toLocaleDateString())}</small>`
            : `<small>Guessed from its words</small>`}</td>
          <td>${sxNum(t.people)}</td>
          <td><select data-job-kind="${esc(t.key)}" data-job-title="${esc(t.job)}" aria-label="What ${esc(t.job)} counts as" ${jobsBusy ? "disabled" : ""}>
            ${JOB_KINDS.map(k => `<option value="${k.id}"${t.kind === k.id ? " selected" : ""}>${esc(k.label)}</option>`).join("")}</select></td>
          <td class="pl-do">${t.set ? `<button type="button" class="pdf" data-job-guess="${esc(t.key)}" ${jobsBusy ? "disabled" : ""}>Use the guess (${esc(JOB_KINDS.find(k => k.id === jobKindGuess(t.job)).label)})</button>`
            : `<button type="button" class="pdf" data-job-keep="${esc(t.key)}" aria-label="Set ${esc(t.job)} as ${esc(JOB_KINDS.find(k => k.id === t.kind).label)}" ${
              jobsBusy ? "disabled" : ""}>${icon("check", 14)} That's right</button>`}</td>
        </tr>`).join("")}</tbody>
      </table></div>`}
    </section>
  </div>`;
  place();
}

// Saved as soon as it's picked, and everyone with the title is marked again
// by the database; then the page reads Training Status again to show it.
async function jobsSaved(message) {
  await Promise.all([loadJobKinds(), loadTrainingStatus()]);
  if (companyHas("agco") && typeof agcoRebuild === "function") { try { await agcoRebuild(); } catch { /* maps catch up at the next upload */ } }
  jobsBusy = ""; jobsSaid = message;
  renderJobs();
}

document.addEventListener("change", async (e) => {
  const pick = e.target.closest("[data-job-kind]");
  if (!pick) return;
  const key = pick.dataset.jobKind, kind = pick.value, title = pick.dataset.jobTitle;
  jobsBusy = key; renderJobs();
  const { error } = await db.from("job_kinds").upsert({ job_key: key, job: title, kind }, { onConflict: "company_id,job_key" });
  if (error) { jobsBusy = ""; jobKindsError = error.message; return renderJobs(); }
  jobsSaved(`${title} counts as ${JOB_KINDS.find(k => k.id === kind).label.toLowerCase()} now.`);
});

// Guesses that are right, set as they are: picking what a drop-down already says
// saves nothing. Nobody's counted any differently, so only the map is read again.
// A few at a time, as the database marks each title's people again.
async function jobsKeep(titles) {
  jobsBusy = "all"; renderJobs();
  let error = null;
  for (let i = 0; i < titles.length && !error; i += 20) {
    ({ error } = await db.from("job_kinds").upsert(titles.slice(i, i + 20).map(t => ({ job_key: t.key, job: t.job, kind: t.kind })),
      { onConflict: "company_id,job_key" }));
  }
  await loadJobKinds();
  if (error) jobKindsError = error.message;
  jobsBusy = "";
  jobsSaid = error ? "" : titles.length === 1
    ? `${titles[0].job} is set as ${JOB_KINDS.find(k => k.id === titles[0].kind).label.toLowerCase()}.` : `${titles.length} titles are set.`;
  // The last of them set, there's nothing under Not set yet to look at.
  if (jobsFilter === "guessed" && jobsTitles().every(t => t.set)) jobsFilter = "all";
  renderJobs();
}

document.addEventListener("click", async (e) => {
  const keep = e.target.closest("[data-job-keep]");
  if (keep) return jobsKeep(jobsTitles().filter(t => t.key === keep.dataset.jobKeep));
  if (e.target.closest("[data-job-keep-all]")) {
    const titles = jobsShown(jobsTitles()).filter(t => !t.set);
    const counts = JOB_KINDS.map(k => [k.label, titles.filter(t => t.kind === k.id).length]).filter(([, n]) => n).map(([label, n]) => `${label}: ${n}`);
    if (confirm(`Set ${titles.length === 1 ? "this title as it's" : `these ${titles.length} titles as they're`} guessed?\n\n${counts.join("\n")}\n\nYou can change any of them afterward.`)) return jobsKeep(titles);
    return;
  }
  const tile = e.target.closest("[data-jobs-filter]");
  if (tile) {
    jobsFilter = jobsFilter === tile.dataset.jobsFilter && tile.dataset.jobsFilter !== "all" ? "all" : tile.dataset.jobsFilter;
    jobsSaid = "";
    return renderJobs();
  }
  const back = e.target.closest("[data-job-guess]");
  if (back) {
    const key = back.dataset.jobGuess;
    jobsBusy = key; renderJobs();
    const { error } = await db.from("job_kinds").delete().eq("job_key", key);
    if (error) { jobsBusy = ""; jobKindsError = error.message; return renderJobs(); }
    jobsSaved("Back to the guess from its words.");
  }
});

document.addEventListener("input", (e) => {
  if (e.target.id !== "jobsSearch") return;
  jobsQuery = e.target.value; jobsSaid = "";
  const at = e.target.selectionStart;
  renderJobs();
  const box = $("jobsSearch");
  if (box) { box.focus(); box.setSelectionRange(at, at); }
});

HOW_IT_WORKS.jobs = () => [
  ["What it decides", [
    `Who's a technician, who's in parts and who's in sales, for every page that asks.${companyHas("agco") ? " Technicians are who AGCO's dealer metric counts." : ""}`,
    "It goes by job title, so everyone with the same title counts the same."]],
  ["Setting one", [
    "Pick what a title counts as and it's saved at once. Everyone with that title is counted again straight away, in the app and on this page.",
    "When the guess is already right, press <b>That's right</b> beside it, or <b>Set all</b> at the top for every guess on the list. Nobody is counted any differently: it says someone has checked.",
    "A title set to <b>Technician</b> counts whatever its words are. One set to anything else doesn't, even with Technician in it."]],
  ["A new title", [
    "It arrives with someone new, and is guessed from its words: Technician first, then Parts, then Sales. Anything else is Everyone else.",
    "It waits under <b>Not set yet</b> until someone picks or says the guess is right. A guess counts in the meantime, so this is worth a look after a lot of new people.",
    "<b>Use the guess</b> takes your pick away and goes back to the words."]],
  ["Where it shows", [
    "Training Status, the Location Dashboard, the Training dashboard's reports, and Programs narrowed by job.",
    `The Safety Manager's <b>Required by job</b> boxes, for who has to be ${[companyHas("forklift_certification") && "forklift certified", companyHas("crane_qualification") && "crane qualified"].filter(Boolean).join(" or ") || "certified"}.`]],
  ["What it leaves alone", [
    `${cabGoto("skillsadmin", "Skills")} keeps its own list of who's on each Skill Stack. Changing a title here doesn't add anyone or take them off.`,
    "Titles themselves come from the People list. Fix a misspelled one there."]]
];
