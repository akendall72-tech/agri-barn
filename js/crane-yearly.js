// Yearly crane and rigging inspections (migration 0204)
//
// Beside the daily inspection anyone does, an outside company inspects each
// crane once a year, and the location's rigging hardware: its slings, shackles,
// hooks and chains. A location's admins and owners see when each is next due,
// as a ring that runs down over the year, on the crane's card and page in the
// Crane Center and on the Location Dashboard. They add the inspection with its
// document, which starts the year again. A location with no crane in service
// has no rigging hardware box. The database counts the year (due_on) and lets
// nobody else read any of it.
//
// One report can cover several cranes and the rigging hardware, or a company
// keeps one for each: an owner's choice, on Admin -> Company (crane_reports).
//
// What's inspected is named by a key: "c:<crane>" or "r:<location>", for that
// location's rigging hardware.

let cyReports = [], cyLoaded = false, cyError = null, cyNotSetUp = false;
// The location whose rigging hardware page is open; the report being added
// ({ loc, keys, from }); and what to say on the page after saving one.
let cyPlace = null, cyDraft = null, cySaid = "";

const CY_SOON_DAYS = 60, CY_FILE_MB = 25, CY_RIGGING = "Rigging hardware";
const CY_LEVEL = { ok: ["In date", "green"], soon: ["Due soon", "amber"], overdue: ["Overdue", "red"], none: ["Nothing on record", "amber"] };

async function loadCraneYearly() {
  if (!isAdmin()) return;
  const { data, error } = await allRows(() => db.from("crane_yearly_inspections").select("*")
    .order("inspected_on", { ascending: false }).order("id"));
  cyError = error ? error.message || "unknown" : null;
  cyNotSetUp = !!error && /does not exist|schema cache/i.test(cyError);
  if (error) return;
  cyReports = data || [];
  cyLoaded = true;
}

// Whether a report covers several things or one: the company's choice.
const cyOneEach = () => company.crane_reports === "each";

// ---- what's due ------------------------------------------------------------------------

const cyDate = (ymd) => dateOnly(ymd).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const cyDays = (n) => `${n} day${n === 1 ? "" : "s"}`;

// { key, name, loc, crane }: a crane, or a location's rigging hardware.
function cySubject(key) {
  const [kind, id] = [String(key).slice(0, 1), String(key).slice(2)];
  if (kind === "r") return locations[id] ? { key, name: CY_RIGGING, loc: id, crane: null } : null;
  const crane = ciCrane(id);
  return crane ? { key, name: crane.name, loc: crane.location_id, crane } : null;
}

// Its reports, newest first. A crane's come with it when it moves.
const cyOf = (s) => cyReports.filter(r => s.crane ? (r.crane_ids || []).includes(s.crane.id) : r.covers_rigging && r.location_id === s.loc)
  .sort((a, b) => b.inspected_on.localeCompare(a.inspected_on) || String(b.created_at).localeCompare(String(a.created_at)));

// Where it stands: the last report, the days left and how pressing that is.
function cyStanding(s) {
  const last = cyOf(s)[0];
  if (!last) return { level: "none", days: null, last: null };
  const days = Math.round((dateOnly(last.due_on) - dateOnly(ciToday(s.loc))) / 86400000);
  return { level: days < 0 ? "overdue" : days <= CY_SOON_DAYS ? "soon" : "ok", days, last };
}

// "Due Mar 14, 2027", "Due Feb 2, 2027, in 38 days", "Overdue since Nov 3, 2026".
function cyDueText(st) {
  return st.level === "none" ? "No yearly inspection on record yet"
    : st.level === "overdue" ? `Overdue since ${cyDate(st.last.due_on)}`
    : st.days === 0 ? "Due today" : st.level === "soon" ? `Due ${cyDate(st.last.due_on)}, in ${cyDays(st.days)}` : `Due ${cyDate(st.last.due_on)}`;
}

// What there is to inspect at a location, the most pressing first: nothing
// without a crane in service, rigging hardware included.
function cyAt(loc) {
  const cranes = ciActive().filter(c => c.location_id === loc);
  if (!cranes.length || !cyLoaded || !ciCanKeep(loc)) return [];
  const rank = { overdue: 0, soon: 1, none: 2, ok: 3 };
  return [...cranes.map(c => `c:${c.id}`), `r:${loc}`].map(cySubject).map(s => ({ s, st: cyStanding(s) }))
    .sort((a, b) => rank[a.st.level] - rank[b.st.level] || (a.st.days || 0) - (b.st.days || 0) || a.s.name.localeCompare(b.s.name));
}

// The year as a ring: full when it's just been inspected, running down to the
// day it's due, then red all the way round. The days are in the middle, said
// in words where there's room for them.
function cyRing(st, size = 58) {
  const r = 20, c = 2 * Math.PI * r, big = size >= 80;
  const left = st.level === "none" ? 0 : st.level === "overdue" ? 1 : Math.min(1, Math.max(0.02, st.days / 365));
  const words = st.level === "none" ? ["–", ""] : st.level === "overdue" ? [-st.days, -st.days === 1 ? "day late" : "days late"]
    : [st.days, st.days === 1 ? "day left" : "days left"];
  return `<svg class="fv-ring cy-ring ${st.level}" width="${size}" height="${size}" viewBox="0 0 48 48" style="${lit(CY_LEVEL[st.level][1])}"
      role="img" aria-label="${esc(cyDueText(st))}">
    <circle cx="24" cy="24" r="${r}" class="fv-ring-track"/>
    ${left ? `<circle cx="24" cy="24" r="${r}" class="fv-ring-fill" stroke-dasharray="${(left * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 24 24)"/>` : ""}
    <text x="24" y="${words[1] && big ? 25.5 : 29}" text-anchor="middle" class="cy-ring-n">${words[0]}</text>
    ${words[1] && big ? `<text x="24" y="31.5" text-anchor="middle" class="cy-ring-unit">${words[1]}</text>` : ""}</svg>`;
}

// ---- the Crane Center: on a crane's card, and the rigging hardware's own -------------

function cyStripHtml(s) {
  if (!cyLoaded || !ciCanKeep(s.loc) || (s.crane && s.crane.retired_at)) return "";
  const st = cyStanding(s);
  return `<button type="button" class="cy-strip" data-cy-see="${esc(s.key)}" style="${lit(CY_LEVEL[st.level][1])}">
    ${cyRing(st)}
    <span class="cy-strip-main"><em>Yearly inspection</em><b>${esc(cyDueText(st))}</b>
      <small>${st.last ? `Inspected ${esc(cyDate(st.last.inspected_on))} by ${esc(st.last.inspected_by)}` : "Add the last one with its report to start the year."}</small></span>
    <span class="cy-go" aria-hidden="true">&rsaquo;</span></button>`;
}

// Under a location's cranes, for its admins and owners.
function cyRiggingCardHtml(loc) {
  if (!cyLoaded || !ciCanKeep(loc)) return "";
  const s = cySubject(`r:${loc}`);
  if (!s) return "";
  return `<div class="cm-card ci-card cy-rigging${cyStanding(s).level === "overdue" ? " alert" : ""}">
    <span class="fv-card-top">
      <span class="fv-glyph">${icon("link", 22)}</span>
      <span class="fv-who"><b>${CY_RIGGING} <span class="cab-tag">Admins and owners</span></b>
        <span>The slings, shackles, hooks and chains at ${esc(locations[loc] || loc)}</span></span>
    </span>
    ${cyStripHtml(s)}
  </div>`;
}

// "Saved. …", once, on the page it comes back to.
function cyTakeSaid() {
  const said = cySaid;
  cySaid = "";
  return said ? `<p class="cy-said" role="status">${icon("checkCircle", 17)}${esc(said)}</p>` : "";
}

// ---- a crane's page, and the rigging hardware's ----------------------------------------

function cyPanelHtml(s) {
  if (!ciCanKeep(s.loc) || cyNotSetUp) return "";
  if (!cyLoaded) return cyError ? `<h2 class="group-title">Yearly inspection</h2>
    <p class="cm-none">The yearly inspections couldn't be loaded. Reload to try again.</p>` : "";
  const st = cyStanding(s), reports = cyOf(s), retired = s.crane && s.crane.retired_at, said = cyTakeSaid();
  if (retired && !reports.length) return "";
  return `<h2 class="group-title" id="cyPanel">Yearly inspection <span class="cm-n">Admins and owners</span></h2>
    ${said}
    ${retired ? "" : `<div class="cm-card cy-head" style="${lit(CY_LEVEL[st.level][1])}">
      ${cyRing(st, 132)}
      <div class="cy-head-main"><em>${esc(CY_LEVEL[st.level][0])}</em><b>${esc(cyDueText(st))}</b>
        <p>${st.last ? `Last inspected ${esc(cyDate(st.last.inspected_on))} by ${esc(st.last.inspected_by)}.`
          : `An outside company inspects ${s.crane ? "each crane" : "the rigging hardware"} once a year. Add the last one with its report, and this counts down to the next.`}</p>
        <div class="fv-actions">
          <button type="button" class="fv-go${st.level === "ok" ? " quiet" : ""}" data-cy-add="${esc(s.key)}">${icon("plus", 17)}Add an inspection</button>
          ${st.last ? `<button type="button" class="fv-go quiet" data-cy-open="${esc(st.last.id)}">${icon("doc", 17)}Open the report</button>` : ""}
        </div></div>
    </div>`}
    ${reports.length ? `<div class="cm-card ci-log">${reports.map(r => cyRowHtml(r, s)).join("")}</div>` : ""}
    <p class="fv-msg cy-msg" role="alert"></p>`;
}

// A report: when, who by, what else it covers, and its document.
function cyRowHtml(r, s) {
  const others = (r.covered || []).filter(name => !s || name !== s.name);
  return `<div class="ci-log-row">
    <span class="ci-log-mark">${icon("doc", 16)}</span>
    <span class="ci-log-main"><b>${esc(cyDate(r.inspected_on))} · ${esc(r.inspected_by)}</b>
      <small>Next due ${esc(cyDate(r.due_on))}${r.created_by_name ? ` · added by ${esc(r.created_by_name)}` : ""}</small>
      ${others.length ? `<small>${s ? "Also covers" : "Covers"} ${esc(others.join(", "))}</small>` : ""}</span>
    <button type="button" class="fv-quiet ci-del" data-cy-open="${esc(r.id)}">Open</button>
    ${s && ciCanKeep(r.location_id) ? `<button type="button" class="fv-quiet danger ci-del" data-cy-del="${esc(r.id)}" title="Delete a report added by mistake">Delete</button>` : ""}
  </div>`;
}

function craneRiggingView() {
  const s = cyPlace && ciCanKeep(cyPlace) ? cySubject(`r:${cyPlace}`) : null;
  if (!s) return hero(CY_RIGGING) + `<div class="cm"><div class="cm-card cm-empty"><b>Nothing to show here</b>
    <p>Open a location's rigging hardware from the Crane Center.</p></div></div>`;
  return hero(CY_RIGGING, `The slings, shackles, hooks and chains at ${locations[s.loc]}.`)
    + `<div class="cm fv ci" id="cyRigging">${cyPanelHtml(s)}</div>`;
}

// ---- adding one ----------------------------------------------------------------------------

function craneYearlyFormView() {
  const d = cyDraft;
  if (!d || !ciCanKeep(d.loc)) return hero("Yearly Inspection") + `<div class="cm"><div class="cm-card cm-empty"><b>Nothing to add here</b>
    <p>Open a crane, or a location's rigging hardware, from the Crane Center.</p></div></div>`;
  const one = cyOneEach(), subjects = cyFormSubjects(d.loc), today = ciToday(d.loc);
  const companies = [...new Set(cyReports.map(r => r.inspected_by))];
  return hero("Add a Yearly Inspection", locations[d.loc] || "")
    + `<div class="card fv-form ci-form cy-form" id="cyForm">
      <div class="fields">
        <div><label for="cyOn">Date it was inspected (required)</label><input type="date" id="cyOn" max="${esc(today)}">
          <p class="note cy-next" id="cyNext">The next one is due a year after.</p></div>
        <div><label for="cyBy">Inspected by (required)</label><input id="cyBy" maxlength="120" list="cyCompanies" placeholder="The inspection company" autocomplete="off">
          <datalist id="cyCompanies">${companies.map(c => `<option value="${esc(c)}"></option>`).join("")}</datalist></div>
        <div class="wide cy-file"><label for="cyFile">The report (required)</label><input type="file" id="cyFile" accept="application/pdf,.pdf,image/*">
          <p class="note">A PDF, or a photo of it, up to ${CY_FILE_MB} MB.</p></div>
      </div>
      <fieldset class="cy-covers"><legend>What does this report cover?</legend>
        ${subjects.map(s => `<label class="cy-cover"><input type="${one ? "radio" : "checkbox"}" name="cyCovers" value="${esc(s.key)}"${d.keys.includes(s.key) ? " checked" : ""}>
          <span><b>${esc(s.name)}</b><small>${esc(s.crane ? [CI_KINDS[s.crane.kind], s.crane.capacity].filter(Boolean).join(" · ")
            : "Slings, shackles, hooks and chains")}</small></span></label>`).join("")}
        ${one || subjects.length < 3 ? "" : `<button type="button" class="ghost" data-cy-all>Tick all of them</button>`}
      </fieldset>
      <p class="note cy-tip">${one ? "Your company keeps a separate report for each crane and for the rigging hardware."
        : "Tick everything that's in the report: each one's year starts again from the date above."}</p>
      <div class="row"><button type="button" data-cy-save>Save the inspection</button>
        <button type="button" class="ghost" data-cy-cancel>Cancel</button></div>
      <p class="msg"></p>
    </div>`;
}

const cyFormSubjects = (loc) => [...ciActive().filter(c => c.location_id === loc).map(c => `c:${c.id}`), `r:${loc}`].map(cySubject).filter(Boolean);

// A year on, as the database counts it: Feb 29 is next due Feb 28.
function cyYearOn(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${y + 1}-${pad2(m)}-${pad2(m === 2 && d === 29 ? 28 : d)}`;
}

function cyShowNext() {
  const on = $("cyOn").value;
  $("cyNext").textContent = !/^2\d{3}-/.test(on) ? "The next one is due a year after."
    : cyYearOn(on) < ciToday(cyDraft.loc) ? `The next one was due ${cyDate(cyYearOn(on))}.` : `The next one is due ${cyDate(cyYearOn(on))}.`;
}

async function cySave(button) {
  const box = $("cyForm"), d = cyDraft, file = $("cyFile").files[0];
  const keys = [...box.querySelectorAll('input[name="cyCovers"]:checked')].map(i => i.value);
  const on = $("cyOn").value, by = $("cyBy").value.trim();
  if (!on) return speak(box, "Enter the date it was inspected.", true);
  if (on > ciToday(d.loc)) return speak(box, "The inspection can't be dated in the future.", true);
  if (!by) return speak(box, "Say which company did the inspection.", true);
  if (!file) return speak(box, "Choose the report: a PDF, or a photo of it.", true);
  if (file.type !== "application/pdf" && !/^image\//.test(file.type) && !/\.(pdf|heic)$/i.test(file.name)) return speak(box, "The report needs to be a PDF or a photo.", true);
  if (file.size > CY_FILE_MB * 1024 * 1024) return speak(box, `That file is over ${CY_FILE_MB} MB. Choose a smaller one.`, true);
  if (!keys.length) return speak(box, "Tick what the report covers.", true);
  button.disabled = true;
  speak(box, "Uploading…", false);
  const document_ = await certificatePicture(file);
  const path = `${d.loc}/${crypto.randomUUID()}.${document_.ext}`;
  const { error: upload } = await db.storage.from("crane-documents").upload(path, document_.blob, { contentType: document_.type });
  if (upload) { button.disabled = false; return speak(box, `The report didn't upload (${upload.message}). Try again.`, true); }
  const { data, error } = await db.from("crane_yearly_inspections").insert({ location_id: d.loc, inspected_on: on, inspected_by: by,
    crane_ids: keys.filter(k => k.startsWith("c:")).map(k => k.slice(2)), covers_rigging: keys.some(k => k.startsWith("r:")),
    file_path: path, file_name: file.name.slice(0, 200) }).select("*").single();
  if (error) {
    await db.storage.from("crane-documents").remove([path]);
    button.disabled = false;
    return speak(box, error.message.includes("row-level") ? "Only the location's admins and owners can add its inspections." : error.message, true);
  }
  await loadCraneYearly();
  cySaid = `Saved. ${(data.covered || []).join(", ")}: next due ${cyDate(data.due_on)}.`;
  cyDraft = null;
  cyBack(d);
}

// Back to where it was started, or to what it covers.
function cyBack(d) {
  if (d.from === "location") {
    showLocation();
    const panel = document.querySelector(".lx-yearly");
    return panel && panel.scrollIntoView({ block: "center" });
  }
  showView(["crane", "cranerigging"].includes(d.from) ? d.from : "rigging");
  if ($("cyPanel")) $("cyPanel").scrollIntoView({ block: "start" });
}

function cySee(key) {
  const s = cySubject(key);
  if (!s) return;
  if (s.crane) openCraneId = s.crane.id; else cyPlace = s.loc;
  showView(s.crane ? "crane" : "cranerigging");
  // The crane's page starts with today's inspection; this is further down.
  if (s.crane && $("cyPanel")) $("cyPanel").scrollIntoView({ block: "start" });
}

async function cyDelete(id) {
  const r = cyReports.find(x => x.id === id);
  if (!r) return;
  const covers = r.covered || [];
  if (!confirm(`Delete the ${cyDate(r.inspected_on)} report and its document?${covers.length > 1 ? ` It covers ${covers.join(", ")}, and comes off all of them.` : ""} Only for one added by mistake: it can't be undone.`)) return;
  const { data, error } = await db.from("crane_yearly_inspections").delete().eq("id", id).select("id");
  if (error || !(data || []).length) {
    const msg = document.querySelector(".cy-msg");
    if (msg) { msg.textContent = error ? error.message : "Not deleted: only the location's admins and owners can."; msg.classList.add("error"); }
    return;
  }
  await db.storage.from("crane-documents").remove([r.file_path]);
  cyReports = cyReports.filter(x => x.id !== id);
  ciRedraw();
}

document.addEventListener("change", (event) => {
  if (event.target.id === "cyOn") cyShowNext();
});
document.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.cySee) return cySee(button.dataset.cySee);
  if (button.dataset.cyAdd) {
    const key = button.dataset.cyAdd, s = key.startsWith("l:") ? { loc: key.slice(2) } : cySubject(key);
    if (!s) return;
    // From the dashboard's own button nothing is ticked: it's for whatever's in the report.
    cyDraft = { loc: s.loc, keys: s.key ? [s.key] : [], from: document.body.dataset.page === "location" ? "location" : viewShown };
    return showView("craneyearlyform");
  }
  if (button.dataset.cyOpen) {
    const r = cyReports.find(x => x.id === button.dataset.cyOpen);
    return r && mycOpenPicture("crane-documents", r.file_path);
  }
  if (button.dataset.cyDel) return cyDelete(button.dataset.cyDel);
  if (button.hasAttribute("data-cy-all")) {
    document.querySelectorAll('#cyForm input[name="cyCovers"]').forEach(i => { i.checked = true; });
    return;
  }
  if (button.hasAttribute("data-cy-save")) return cySave(button);
  if (button.hasAttribute("data-cy-cancel")) { const d = cyDraft; cyDraft = null; return d ? cyBack(d) : showView("rigging"); }
});

// ---- the Location Dashboard ------------------------------------------------------------------

// Its To do lines: overdue, coming due, and nothing on record to count from.
function cyTodo(yearly) {
  const go = ["rigging", "Crane Center"], item = (x, text) => ({ yearly: x.s.key, text: `${x.s.name} · ${text}` });
  const is = (level) => yearly.filter(x => x.st.level === level);
  const late = is("overdue"), soon = is("soon"), none = is("none");
  return [
    late.length && { n: late.length, tone: "red", text: `yearly crane or rigging ${late.length === 1 ? "inspection is" : "inspections are"} overdue`,
      items: late.map(x => item(x, `was due ${cyDate(x.st.last.due_on)}, ${cyDays(-x.st.days)} ago`)), go },
    soon.length && { n: soon.length, tone: "amber", text: `yearly crane or rigging ${soon.length === 1 ? "inspection is" : "inspections are"} due in the next ${CY_SOON_DAYS} days`,
      items: soon.map(x => item(x, x.st.days ? `${cyDate(x.st.last.due_on)}, in ${cyDays(x.st.days)}` : "today")), go },
    none.length && { n: none.length, tone: "amber", text: `yearly crane or rigging ${none.length === 1 ? "inspection isn't" : "inspections aren't"} on record yet`,
      items: none.map(x => item(x, "add the last report")), go }];
}

// The reports for what's here, newest first.
const cyReportsFor = (yearly) => [...new Set(yearly.flatMap(x => cyOf(x.s)))].sort((a, b) => b.inspected_on.localeCompare(a.inspected_on));

function lxYearlyHtml({ yearly, name }, loc) {
  if (!yearly.length) return "";
  const worst = yearly[0].st.level, reports = cyReportsFor(yearly);
  const ok = yearly.filter(x => ["ok", "soon"].includes(x.st.level)).length, said = cyTakeSaid();
  return `<section class="sx-panel sx-full lx-yearly" style="${lit(CY_LEVEL[worst][1])}">
    <header><h3>Yearly crane &amp; rigging inspections</h3><span>${ok} of ${yearly.length} in date</span>
      <button type="button" class="sx-link" data-cy-add="l:${esc(loc)}">Add an inspection &rsaquo;</button></header>
    ${said}
    <div class="cy-tiles">${yearly.map(({ s, st }) => `<button type="button" class="cy-tile" data-cy-see="${esc(s.key)}" style="${lit(CY_LEVEL[st.level][1])}">
      ${cyRing(st, 96)}<b>${esc(s.name)}</b><span>${esc(st.level === "none" ? "Nothing on record yet" : st.level === "overdue" ? `Was due ${cyDate(st.last.due_on)}` : `Due ${cyDate(st.last.due_on)}`)}</span></button>`).join("")}</div>
    ${reports.length ? lxDrops(lxDrop("yearly-reports", "slate", reports.length, reports.length === 1 ? "report on file" : "reports on file",
      `<div class="ci cy-reports">${reports.map(r => cyRowHtml(r, null)).join("")}</div>`)) : ""}
    <p class="sx-sub">An outside company inspects each crane, and ${esc(name)}'s rigging hardware, once a year. The ring runs down to the day the next one is due.</p>
  </section>`;
}
