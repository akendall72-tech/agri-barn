// Safety Records
//
// The Safety dashboard's report on one person, or on everyone at a location:
// everything kept about them that's about safety, on screen and as a PDF. Here:
// whose records, the Safety Briefs they've passed and any they haven't, and the
// Safety Reports they sent that were approved. safety-record-details.js has the
// rest: forklift, crane, courses, lift plans, inspections and certificates.
//
// Who's who is the People list's: an account is found by employee number, then
// work email (plAccount), and an account at a location with nobody on the list
// behind it is shown too, so no record goes missing. An account its owner
// deleted keeps its briefs and reports but not its number or email: see
// srecOldAccounts(). A report belongs to whoever sent it. The people named in one are names only, which can't say for
// certain who they are, so they don't count here.

// by: "person" or "location". year: "all", or a calendar year. left: a
// location's people who've left as well.
let srec = { by: "person", person: "", location: "", year: "all", left: false };
// Every approved report, whenever it was sent: the dashboard's own list stops
// at the newest thousand. Read when it's first needed, and again after one is
// approved, edited or removed.
let srecReports = null, srecError = "", srecLoading = false;
let srecAllOpen = false;

// Every certification kept for a person. These are said even when there's
// none; the rest only for someone who holds one.
const SREC_ALWAYS = ["forklift", "crane", "cpr", "first_aid"];

function srecForget() {
  srecReports = null;
  if (document.body.classList.contains("safety-mode") && safetyTab === "safetyrecords") srecDraw();
}

async function srecLoad() {
  if (srecLoading) return;
  srecLoading = true;
  const reports = companyHas("safety_reports") ? await allRows(() => db.from("safety_reports")
    .select("id,created_by,reporter_email,created_at,approved_at,approved_by_name,answers,status")
    .eq("status", "approved").order("created_at", { ascending: false }).order("id")) : { data: [] };
  srecLoading = false;
  srecError = reports.error ? reports.error.message : "";
  srecReports = reports.data || [];
  srecDraw();
}

// ---- who ------------------------------------------------------------------------------------

const srecMail = (v) => String(v || "").trim().toLowerCase();

// Deleting your own account (forget_account) takes its number and gives it an
// address nobody has.
const srecDeleted = (p) => /^deleted-.*@deleted\.agri-barn\.com$/.test(srecMail(p.email));

// Whose each deleted account was: the person whose work email is on the
// reports it sent, then the one person on the list with its name, since there's
// nothing else left to go by. Never someone who came after it was deleted, and
// left on its own when more than one person fits.
function srecOldAccounts(list) {
  const whose = new Map();
  people.filter(srecDeleted).forEach(p => {
    const could = list.filter(e => !e.first_seen || !p.deactivated_at || new Date(e.first_seen) <= new Date(p.deactivated_at));
    const sent = new Set((srecReports || []).filter(r => r.created_by === p.id).map(r => srecMail(r.reporter_email)).filter(Boolean));
    const byEmail = could.filter(e => sent.has(srecMail(e.email))), name = tsNameKey(p.full_name || "", "");
    const byName = byEmail.length || !name ? [] : could.filter(e => tsNameKey(e.first_name, e.last_name) === name);
    const [e, more] = byEmail.length ? byEmail : byName;
    if (e && !more) whose.set(p.id, { person: e.id, byName: !byEmail.length });
  });
  return whose;
}

// Everyone to pick from, each with their accounts: the People list, those
// who've left included, then any account with nobody on the list behind it.
function srecRows() {
  const list = plRows.filter(e => !e.left_off_at), known = new Set(), old = srecOldAccounts(list);
  const rows = plRows.map(e => {
    const p = plAccount(e);
    // An address can be given to someone new: two numbers that differ are two people.
    const theirs = p && !(p.employee_number && e.employee_number && p.employee_number !== e.employee_number) ? [p] : [];
    const gone = people.filter(x => (old.get(x.id) || {}).person === e.id);
    [...theirs, ...gone].forEach(x => known.add(x.id));
    return { ...e, accounts: [...theirs, ...gone], byName: gone.some(x => old.get(x.id).byName) };
  }).filter(e => !e.left_off_at);
  return rows.concat(people.filter(p => !known.has(p.id)).map(p => {
    const words = String(p.full_name || "").trim().split(/\s+/);
    return { id: `account:${p.id}`, first_name: words.slice(0, -1).join(" "), last_name: words[words.length - 1] || "", job: "",
      email: srecDeleted(p) ? "" : srecMail(p.email), employee_number: p.employee_number, location_id: p.location_id,
      here: !p.deactivated_at, left_at: p.deactivated_at, accounts: [p] };
  }));
}
const srecPlaceOf = (e) => e.location_id || storeLocation(e.store) || "";
// An account picked before it was known whose it was is that person now.
const srecFind = (id, rows = srecRows()) => rows.find(e => e.id === id) || rows.find(e => e.accounts.some(p => `account:${p.id}` === id));

// One person with everything kept for them, for the year picked.
function srecPerson(e, book) {
  const accounts = e.accounts, account = accounts.find(p => !srecDeleted(p)) || accounts[0] || null;
  const number = e.employee_number ? tsEmployeeNumber(e.employee_number) : "", email = srecMail(e.email), left = e.here === false;
  const same = (t) => number && t.employee_number ? tsEmployeeNumber(t.employee_number) === number : !!email && srecMail(t.email) === email;
  // Someone who has left has no training record: what it was made from is read instead.
  const roster = !left ? tsPeople.find(t => e.person_key && t.person_key === e.person_key) || tsPeople.find(same) || null
    : { person_key: e.person_key, employee_number: number || null, email, classes: srecLeftClasses.get(e.id) || [] };
  const x = { id: e.id, name: plName(e), job: rpJob(e), place: plPlace(e), last: e.last_name || "", number, email, roster, account, left,
    leftOn: left && e.left_at ? new Date(e.left_at) : null, old: accounts.find(srecDeleted) || null, byName: !!e.byName };

  // Briefs count toward their own month, whenever they were passed. One that
  // was never theirs to take (no account that month, or they'd left) isn't
  // missing; nor is any for someone who left with no day kept.
  const until = left ? x.leftOn || new Date(0) : null;
  const theirs = (end) => !(until && until < end) && accounts.some(p =>
    !(p.created_at && new Date(p.created_at) >= end) && !(p.deactivated_at && new Date(p.deactivated_at) < end));
  x.passed = []; x.missing = [];
  if (companyHas("safety_desk")) for (const b of book.briefs) {
    const taken = accounts.map(p => book.results.get(`${b.id}|${p.id}`)).filter(Boolean), r = taken.find(t => t.passed_at) || taken[0];
    if (r && r.passed_at) { x.passed.push({ b, r }); continue; }
    const start = dateOnly(b.month);
    if (b.is_published && theirs(new Date(start.getFullYear(), start.getMonth() + 1, 1))) x.missing.push({ b, r });
  }

  const mails = [email, ...accounts.map(p => srecMail(p.email))].filter(Boolean);
  x.reports = !companyHas("safety_reports") ? [] : book.reports.filter(r => r.created_by ? accounts.some(p => p.id === r.created_by)
    : mails.includes(srecMail(r.reporter_email)));

  const cells = lcCells(x, book.cards);
  x.certs = lcColumns().map(c => ({ ...c, cell: cells[c.id] }));
  x.flags = left ? [] : x.certs.filter(c => ["bad", "warn"].includes(c.cell.tone));
  x.more = srecMore(x, accounts, mails, book);
  return x;
}

// What a draw needs, read once however many people there are.
function srecBook() {
  const inYear = (date) => srec.year === "all" || String(date.getFullYear()) === srec.year;
  const month = briefThisMonth();
  return {
    briefs: safetyBriefs.filter(b => b.month <= month && inYear(dateOnly(b.month))).sort((a, b) => b.month.localeCompare(a.month)),
    results: new Map(safetyResults.map(r => [`${r.brief_id}|${r.person_id}`, r])),
    reports: (srecReports || []).filter(r => inYear(new Date(r.created_at))),
    cards: lcCardBook(),
    more: srecMoreBook()
  };
}

// The years with anything in them, this one always.
function srecYears() {
  const years = new Set([new Date().getFullYear()]);
  safetyBriefs.filter(b => b.month <= briefThisMonth()).forEach(b => years.add(dateOnly(b.month).getFullYear()));
  (srecReports || []).forEach(r => years.add(new Date(r.created_at).getFullYear()));
  // Cards, online courses and, once they've been read, inspections and lift plans.
  const day = (ymd) => { if (/^\d{4}-/.test(ymd || "")) years.add(Number(String(ymd).slice(0, 4))); };
  certs.forEach(c => day(c.evaluation_date));
  ocAttempts.forEach(a => day(a.completed_at));
  srecByAccount.forEach(t => { t.plans.forEach(r => day(r.submitted_at)); [...t.crane, ...t.forklift].forEach(r => day(r.inspected_on)); t.checks.forEach(r => day(r.checked_on)); });
  return [...years].sort((a, b) => b - a).map(String);
}

const srecWhen = () => srec.year === "all" ? "All time" : srec.year;
const srecDay = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const srecCount = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const srecScore = ({ b, r }) => { const n = (b.questions || []).length; return r.score === null || r.score === undefined ? "—" : n ? `${r.score} of ${n}` : String(r.score); };
const srecTries = ({ r }) => r && r.tries ? `${srecCount(r.tries, "try", "tries")}, not passed` : r ? "Opened, not answered" : "Not taken";
function srecAbout(r) {
  const w = (r.answers || {}).where;
  return [srShortKind(sxKind(r)), w === "N/A" ? "Not at a location" : locations[w] || w].filter(Boolean).join(" · ");
}
const srecApproved = (r) => [r.approved_at ? srecDay(r.approved_at) : "", r.approved_by_name].filter(Boolean).join(" · ");
const srecStripe = (x) => x.missing.length || x.flags.length ? "amber" : x.account ? "green" : "slate";
const srecNoAccount = (x) => x.left ? "No account on file" : "No account yet";
const srecStripeBriefs = (x) => x.missing.length ? "amber" : x.passed.length ? "green" : "slate";
const srecBriefWord = (x) => x.missing.length ? `${x.missing.length} not passed` : x.passed.length ? "All passed" : x.account ? "None to take" : srecNoAccount(x);
const srecCertWord = (cell) => ({ ok: "Current", warn: "Expiring", wait: "Not certified", none: "None" })[cell.tone] || (/^Removed/.test(cell.text) ? "Removed" : "Expired");
const srecCertText = (cell) => cell.text ? [cell.text, cell.sub].filter(Boolean).join(" · ") : "None";
// The small line under a tile's word, which doesn't say the word again.
const srecCertUnder = (cell) => srecCertText(cell) === srecCertWord(cell) ? "As of today" : srecCertText(cell);

// ---- on screen ------------------------------------------------------------------------------

function renderSafetyRecords() {
  const box = $("srecPage");
  if (!box) return;
  if (srecError) { srecError = ""; srecReports = null; srecByAccount.clear(); srecLeftClasses.clear(); }
  const at = allLocations.filter(l => l.is_active !== false || l.id === srec.location);
  srec.person = (srec.person && srecFind(srec.person) || { id: "" }).id;
  box.innerHTML = `<div class="sx cab-admin srec">
    <section class="sx-panel srec-choose" style="${lit("ember")}">
      <header><h3>Whose records</h3></header>
      <div class="chips" role="group" aria-label="One person or a location">
        ${[["person", "One person"], ["location", "Everyone at a location"]].map(([id, label]) =>
          `<button type="button" class="chip${srec.by === id ? " on" : ""}" aria-pressed="${srec.by === id}" data-srec-by="${id}">${label}</button>`).join("")}</div>
      <div class="srec-pick">
        <div>${srec.by === "person" ? `<label for="srecPersonFind">Person</label>${peoplePickerHtml("srecPerson", { people: srecRows, value: srec.person, optional: true,
              warn: (e) => e.here === false ? `Left${e.left_at ? ` ${srecDay(e.left_at)}` : ""}` : "",
              onPick: (e) => { srec.person = e ? e.id : ""; srecDraw(); } })}`
          : `<label for="srecLocation">Location</label><select id="srecLocation"><option value="">Pick a location</option>${at.map(l =>
              `<option value="${esc(l.id)}"${l.id === srec.location ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select>
            <label class="check"><input type="checkbox" id="srecLeft"${srec.left ? " checked" : ""}> <span id="srecLeftSay"></span></label>`}</div>
        <div><label for="srecYear">When</label><select id="srecYear"></select></div>
      </div>
    </section>
    <div class="srec-out" id="srecOut"></div>
  </div>`;
  srecDraw();
}

// The records under the boxes, which stay as they are.
function srecDraw() {
  const out = $("srecOut"), years = $("srecYear");
  if (!out) return;
  years.innerHTML = `<option value="all">All time</option>` + srecYears().map(y => `<option${y === srec.year ? " selected" : ""}>${y}</option>`).join("");
  const picked = srec.by === "person" ? srec.person : srec.location;
  if ($("srecLeftSay")) {
    const n = picked ? srecRows().filter(e => e.here === false && srecPlaceOf(e) === picked).length : 0;
    $("srecLeftSay").textContent = `Include people who've left${picked ? ` (${n})` : ""}`;
  }
  // Read as the page opens: it settles whose a deleted account was.
  if (srecReports === null) srecLoad();
  if (!picked) {
    out.innerHTML = `<p class="srec-start">${icon(srec.by === "person" ? "person" : "building", 20)} ${srec.by === "person"
      ? "Pick a person to see their safety records." : "Pick a location to see the safety records of everyone there."}</p>`;
    return;
  }
  const reading = `<p class="srec-start">Loading the records…</p>`;
  if (srecReports === null) { out.innerHTML = reading; return; }
  // The rest is read for whoever's picked: srecReadMore() draws again when it's here.
  const whose = srec.by === "person" ? [srecFind(srec.person)].filter(Boolean) : srecHere();
  if (!whose.every(srecRead)) { out.innerHTML = reading; srecReadMore(whose); return; }
  out.innerHTML = (srecError ? `<p class="error srec-problem">Some records couldn't be read: ${esc(srecError)}</p>` : "")
    + (srec.by === "person" ? srecPersonHtml() : srecLocationHtml());
}

const srecTables = {
  briefs(x) {
    if (!companyHas("safety_desk")) return "";
    if (!x.account) return `<p class="sx-empty">${srecNoAccount(x)}, so no Safety Briefs.</p>`;
    if (!x.passed.length && !x.missing.length) return `<p class="sx-empty">No Safety Briefs ${srec.year === "all" ? "yet" : `in ${srec.year}`}.</p>`;
    const rows = [...x.passed.map(p => ({ ...p, done: true })), ...x.missing].sort((a, b) => b.b.month.localeCompare(a.b.month));
    return `<table class="lc-table"><thead><tr><th>Month</th><th>Safety Brief</th><th>Completed</th><th>Score</th></tr></thead>
      <tbody>${rows.map(p => `<tr><td class="srec-small">${esc(briefMonthTitle(p.b))}</td><td><b>${esc(p.b.title)}</b></td>
        <td class="${p.done ? "srec-ok" : "srec-no"}">${esc(p.done ? srecDay(p.r.passed_at) : srecTries(p))}</td>
        <td class="${p.done ? "" : "srec-bare"}">${p.done ? esc(srecScore(p)) : "—"}</td></tr>`).join("")}</tbody></table>`;
  },
  reports(x) {
    if (!companyHas("safety_reports")) return "";
    if (!x.reports.length) return `<p class="sx-empty">${x.account ? `No approved Safety Reports ${srec.year === "all" ? "yet" : `sent in ${srec.year}`}.` : `${srecNoAccount(x)}, so no Safety Reports.`}</p>`;
    return `<table class="lc-table"><thead><tr><th>Sent</th><th>Safety Report</th><th>Approved</th><th></th></tr></thead>
      <tbody>${x.reports.map(r => `<tr><td class="srec-small">${esc(srecDay(r.created_at))}</td><td><b>${esc(srTitle(r))}</b><small>${esc(srecAbout(r))}</small></td>
        <td>${esc(srecApproved(r) || "Approved")}</td>
        <td class="srec-do">${srReports.some(s => s.id === r.id) ? `<button type="button" class="ghost" data-sx-review="${esc(r.id)}">Open</button>` : ""}</td></tr>`).join("")}</tbody></table>`;
  }
};

// Every part of a person's record, in order: what they hold and their
// training, the briefs and reports, then what they've done.
function srecParts(x, open) {
  const [held, ...more] = srecMoreParts(x, open), at = more.findIndex(p => p.title === "Lift plans");
  const own = [
    companyHas("safety_desk") && { title: "Safety Briefs", count: srecCount(x.passed.length, "completed", "completed"), colour: srecStripeBriefs(x),
      html: x.passed.length || x.missing.length ? srecTables.briefs(x) : "", none: srecTables.briefs(x) },
    companyHas("safety_reports") && { title: "Approved Safety Reports", count: srecCount(x.reports.length, "report"), colour: "ember",
      html: x.reports.length ? srecTables.reports(x) : "", none: srecTables.reports(x) }].filter(Boolean);
  return [held, ...more.slice(0, at), ...own, ...more.slice(at)];
}

function srecHeadHtml(title, about) {
  return `<section class="sx-hero">
    <div class="sx-hero-text"><span class="sx-kicker">Safety records · ${esc(srecWhen())}</span><h2>${esc(title)}</h2><p>${esc(about)}</p></div>
    <button type="button" data-srec-pdf>${icon("doc", 16)}Download PDF</button></section>`;
}
const srecTile = (label, value, sub, colour, good) => `<div class="sx-tile srec-tile" style="${lit(colour)}"><span class="sx-tile-label">${esc(label)}</span>
  <b class="sx-tile-value"${good ? ` style="color:var(--accent)"` : ""}>${value}</b><span class="sx-tile-sub">${esc(sub)}</span></div>`;

const srecPicked = () => {
  const e = srecFind(srec.person);
  return e ? srecPerson(e, srecBook()) : null;
};
const srecLeft = (x) => !x.left ? "" : x.leftOn ? `left ${srecDay(x.leftOn)}` : "has left";
// Said, so nobody wonders why there's no way to sign in, or how it was matched.
const srecOld = (x) => !x.old ? "" : `${x.account === x.old ? "account" : "an earlier account"} deleted${x.old.deactivated_at ? ` ${srecDay(x.old.deactivated_at)}` : ""}${x.byName ? ", matched by name" : ""}`;
const srecLine = (x) => [x.job, x.place, x.number && `#${x.number}`, srecLeft(x), srecOld(x)].filter(Boolean).join(" · ") || "No job or location on the People list";

function srecPersonHtml() {
  const x = srecPicked();
  if (!x) return "";
  const due = x.passed.length + x.missing.length;
  const certTile = (id, label) => { const c = x.certs.find(col => col.id === id);
    return c ? srecTile(label, srecCertWord(c.cell), srecCertUnder(c.cell), { ok: "green", warn: "amber", wait: "amber", bad: "red" }[c.cell.tone] || "slate", c.cell.tone === "ok") : ""; };
  const panel = (p) => `<section class="sx-panel" style="${lit(p.colour)}"><header><h3>${esc(p.title)}</h3><span>${esc(p.html ? p.count : "")}</span></header>${
    p.html || (p.none.startsWith("<") ? p.none : `<p class="sx-empty">${esc(p.none)}</p>`)}</section>`;
  const { courses, last } = srecTrained(x), i = x.more.inspected;
  return srecHeadHtml(x.name, srecLine(x))
    + `<div class="sx-tiles six">
      ${companyHas("safety_desk") ? srecTile("Safety Briefs", `${x.passed.length}<small> of ${due}</small>`, srecBriefWord(x), srecStripeBriefs(x), due && !x.missing.length) : ""}
      ${companyHas("safety_reports") ? srecTile("Approved reports", x.reports.length, x.reports.length ? `Last sent ${srecDay(x.reports[0].created_at)}` : "None", "ember") : ""}
      ${certTile("forklift", "Forklift")}${certTile("crane", "Crane & rigging")}
      ${srecTile("Safety courses", courses, last ? `Last ${srecDate(last)}` : "None completed", "violet")}
      ${srecTile("Inspections", sxNum(i.n), i.n ? `${srecCount(i.problems.length, "problem")} found` : "None done", "teal")}</div>`
    + srecParts(x, true).map(panel).join("");
}

// The courses finished, forklift and crane included, and the newest one's day.
function srecTrained(x) {
  const m = x.more, done = [...(m.forklift ? m.forklift.courses : []), ...(m.crane ? m.crane.courses : []), ...m.courses].filter(r => r.done);
  return { courses: done.length, last: done.map(r => r.at).sort().pop() || "" };
}

// Everyone at the location today by last name, then, when they're asked for,
// whoever has left it.
const srecHere = () => srecRows().filter(e => (e.here !== false || srec.left) && srecPlaceOf(e) === srec.location);
function srecAtLocation() {
  const book = srecBook();
  return srecHere().map(e => srecPerson(e, book))
    .sort((a, b) => a.left - b.left || a.last.localeCompare(b.last) || a.name.localeCompare(b.name));
}
function srecTotals(rows) {
  const sum = (f) => rows.reduce((n, x) => n + f(x), 0);
  const holds = (id) => rows.filter(x => !x.left && x.certs.some(c => c.id === id && ["ok", "warn"].includes(c.cell.tone))).length;
  const passed = sum(x => x.passed.length), due = passed + sum(x => x.missing.length);
  return { passed, due, pct: due ? Math.round(passed / due * 100) : 0, reports: sum(x => x.reports.length), senders: rows.filter(x => x.reports.length).length,
    forklift: holds("forklift"), crane: holds("crane"), courses: sum(x => srecTrained(x).courses), inspections: sum(x => x.more.inspected.n), problems: sum(x => x.more.inspected.problems.length) };
}

// "12 people here today", and how many who've left are with them.
function srecCrowd(rows) {
  const gone = rows.filter(x => x.left).length;
  return `${srecCount(rows.length - gone, "person", "people")} here today${gone ? ` and ${gone} who ${gone === 1 ? "has" : "have"} left` : ""}`;
}

function srecLocationHtml() {
  const rows = srecAtLocation(), t = srecTotals(rows), name = locations[srec.location] || "Location";
  if (!rows.length) return `<p class="srec-start">Nobody on the People list is at ${esc(name)}.</p>`;
  const here = rows.filter(x => !x.left), gone = rows.filter(x => x.left);
  const tag = (text, colour) => `<span class="cab-tag" style="${lit(colour)}">${esc(text)}</span>`;
  const one = (x) => { const parts = srecParts(x, false), none = parts.filter(p => !p.html).map(p => p.title); return `<details class="cab-rec"${srecAllOpen ? " open" : ""} style="${lit(srecStripe(x))}">
      <summary><span class="cab-rec-main"><b>${esc(x.name)}</b><small>${esc([x.job, srecLeft(x), srecOld(x), x.account ? "" : srecNoAccount(x).toLowerCase()].filter(Boolean).join(" · "))}</small></span>
        <span class="srec-tags">${companyHas("safety_desk") && x.account ? tag(`${x.passed.length} of ${x.passed.length + x.missing.length} briefs`, srecStripeBriefs(x)) : ""}
          ${x.reports.length ? tag(srecCount(x.reports.length, "report"), "slate") : ""}
          ${x.flags.map(c => tag(`${c.short || c.name} ${srecCertWord(c.cell)}`, c.cell.tone === "bad" ? "red" : "amber")).join("")}</span></summary>
      <div class="cab-rec-in">${parts.filter(p => p.html).map(p => `<h3>${esc(p.title)}</h3>${p.html}`).join("")}
        ${none.length ? `<h3>Nothing ${srec.year === "all" ? "on file" : `in ${esc(srec.year)}`}</h3><p class="sx-empty">${esc(none.join(", "))}.</p>` : ""}</div></details>`; };
  return srecHeadHtml(name, `${srecCrowd(rows)}, each with their own records.`)
    + `<div class="sx-tiles six">
      ${companyHas("safety_desk") ? srecTile("Safety Briefs", `${t.pct}<small>%</small>`, `${sxNum(t.passed)} of ${sxNum(t.due)} passed`, t.passed < t.due ? "amber" : "green", t.due && t.passed === t.due) : ""}
      ${companyHas("safety_reports") ? srecTile("Approved reports", sxNum(t.reports), `From ${srecCount(t.senders, "person", "people")}`, "ember") : ""}
      ${companyHas("forklift_certification") ? srecTile("Forklift", t.forklift, "certified today", "amber") : ""}
      ${companyHas("crane_qualification") ? srecTile("Crane & rigging", t.crane, "qualified today", "steel") : ""}
      ${srecTile("Safety courses", sxNum(t.courses), "completed", "violet")}
      ${srecTile("Inspections", sxNum(t.inspections), t.inspections ? `${srecCount(t.problems, "problem")} found` : "None done", "teal")}</div>
    <div class="srec-listhead"><span>${srecCount(here.length, "person", "people")} here today</span>
      <button type="button" class="pdf" data-srec-open>${srecAllOpen ? "Close everyone" : "Open everyone"}</button></div>
    <div class="srec-people">${here.map(one).join("")}</div>
    ${gone.length ? `<div class="srec-listhead"><span>${srecCount(gone.length, "person", "people")} who've left</span></div><div class="srec-people">${gone.map(one).join("")}</div>` : ""}`;
}

// ---- how it works, at the foot of the page ----------------------------------------------------
//
// Each line says what the code above does (or lcCells, for the certifications):
// change one, change the other. What a company has switched off isn't explained.

HOW_IT_WORKS.safetyrecords = () => {
  const has = { desk: companyHas("safety_desk"), reports: companyHas("safety_reports"), forklift: companyHas("forklift_certification"), crane: companyHas("crane_qualification") };
  const both = [has.forklift && "forklift", has.crane && "crane"].filter(Boolean).join(" and ");
  const and = (list) => list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
  const stays = and([has.desk && "briefs", has.reports && "approved reports", has.forklift && "forklift cards", has.crane && "crane qualification", "courses", "lift plans", "inspections"].filter(Boolean));
  const sections = [
    ["Who can open it", [
      "This page is for <b>Safety Managers</b>: owners who hold the Safety Manager designation. Employees, location admins and other owners can't open it.",
      has.reports && "It shows who sent each Safety Report, which the Safety Center never does. Take care who you share the page or its PDF with."]],
    ["Choosing whose records", [
      "<b>One person:</b> type any part of a name, a job, a location, a work email or an employee number. Everyone on the People list is there, people who've left too, marked with the day they left.",
      "<b>Everyone at a location:</b> everyone whose location on the People list is that one today. Someone who moved here brought their whole history with them, so it can include things from before they came.",
      `<b>When:</b> all time, or one year.${has.desk ? " Safety Briefs go by the month the brief was for." : ""}${has.reports ? " Safety Reports go by the day they were sent." : ""} Everything else goes by the day it was done. Certifications, and anything still to do for one, are always as of today, whichever year you pick.`]],
    has.forklift && ["Forklift certification", [
      "<b>The course</b> is every time they took it: the day they passed online, their score and the time it took, and any time they didn't pass. A class the Course Catalog ticks as opening the driving test is here too.",
      "<b>Driving tests and cards</b> has every one, not only the newest. Open one for the truck types, who gave it, when the card runs out, the tester's notes, and each question marked Met or Not met, worded as it was that day.",
      "Tests from before the Safety Manager's own questions have the four parts asked then: inspection, controls, maneuvering and driving with a load. A card added from your starting list has no questions, and says so.",
      "In amber is what's still to do: how long they have for the driving test after passing the course, or that the 30 days ran out. In red is a card that was removed, with who removed it, when and why.",
      "<b>Driving tests they gave</b>, near the foot, is the tests they recorded for other people."]],
    ["Crane &amp; rigging, and other safety training", [
      has.crane && "<b>Crane &amp; rigging</b> is each time they completed a course that counts toward the qualification, and when that runs out.",
      "<b>Other safety training</b> is every other course about safety, online or in person, with the date, and the score if it was online.",
      `A course counts as safety when its category in the Course Catalog has the word "safety" in it, or its name mentions safety, OSHA, lockout or tagout, hazards, PPE, respirators, confined spaces, fall protection, fire extinguishers, first aid, CPR, AEDs, bloodborne pathogens, forklifts, cranes or rigging. If one is missing, put it in your safety category in the Course Catalog.`,
      "An online course that's part of a curriculum is listed by itself too, saying which curriculum. One they started and haven't finished says so."]],
    ["Lift plans and inspections", [
      "<b>Lift plans</b> are the ones they sent in, with the review: approved, sent back or waiting, by whom and when. A draft isn't here, because only its writer sees it.",
      "<b>Inspections they did</b> has a line for each crane, forklift and vehicle: how many they signed off, the first and last day, and how many found a problem. They're the daily crane and forklift inspections and the weekly fleet checks.",
      "<b>What they found</b> is every problem, with their note. For a vehicle it says whether it's been fixed, by whom and what was done.",
      "Only inspections <b>they</b> did are here. To see whether a machine was inspected every day, open it in its own Center."]],
    has.desk && ["Safety Briefs", [
      "<b>Completed</b> means they passed its questions. You see the day they passed and their score.",
      "A brief counts for its own month, however late it was passed. August's brief passed in October still counts for August.",
      "<b>4 of 5</b> means they passed four of the five that were theirs to take. A brief is theirs once it's published and its month has begun, if they had an account by the end of that month.",
      "Months before their account was made don't count against them. Neither does the month they left or their account was switched off, or any month after.",
      "Not passed yet reads one of three ways: <b>Not taken</b> (never opened), <b>Opened, not answered</b>, or how many tries they've had, such as <b>2 tries, not passed</b>.",
      "Someone with no account can't take a brief, so they have none here and aren't part of a location's percentage.",
      "Deleting a brief on the Safety Desk deletes everyone's results for it, and it goes from here too. Reusing one for a new month keeps the old month's results."]],
    has.reports && ["Approved Safety Reports", [
      "Only <b>approved</b> reports are here. One still waiting isn't, one moved back to waiting drops off until it's approved again, and a deleted one is gone.",
      "Approved reports count whether or not they were published in the Safety Center.",
      "Each shows the day it was sent, its title, type and place, and who approved it and when. The wording is the approved version, with any changes a Safety Manager made.",
      "A report belongs to <b>whoever sent it</b>. The people named in one aren't counted, because a report keeps only their names, and a name can't say for certain who someone is. To find reports about someone, look through Reports.",
      "<b>Open</b> goes to the full report. It's offered for the newest 1,000; older ones are still listed and counted."]],
    ["Certifications", [
      has.forklift && "<b>Forklift</b> is their newest card: good until its date, the days left once it's within 60, expired, or removed. Someone whose newest driving test wasn't passed shows as not certified.",
      has.crane && "<b>Crane &amp; rigging</b> comes from credit for a course the Course Catalog counts toward the qualification, and lasts as many months as that course says. The days left show once it's within 60.",
      "<b>CPR</b>, <b>First Aid</b>, the <b>DOT medical card</b> and <b>welding</b> are what people add themselves under My Certifications, with who issued it, its number, and the days left once it's within 30. <b>Card</b> opens the picture, if they added one.",
      "<b>None</b> means they haven't added one, which isn't proof they don't hold it. A DOT card, welding or EPA 609 is listed only for someone who has one."]],
    ["A location's totals and colors", [
      has.desk && "<b>Safety Briefs</b> is every brief passed out of every brief that was theirs to take, for everyone listed together.",
      has.reports && "<b>Approved reports</b> is how many were sent, and by how many people.",
      "<b>Safety courses</b> is every one completed, forklift and crane included. <b>Inspections</b> is how many they did, and how many problems they found.",
      both && `The ${both} ${has.forklift && has.crane ? "counts are" : "count is"} the people here today who are good today, counting anyone about to run out.`,
      `The stripe beside a name is <b>amber</b> when ${has.desk ? "a brief isn't passed, or " : ""}a certification has expired or is running out, <b>green</b> when nothing is, and <b>blue</b> when they have no account and nothing is running out.`]],
    ["When someone leaves", [
      `Nothing is deleted. Once the People list marks them as left, by a Microsoft 365 update or by an owner, they come off the location's list, and you'll still find them under One person.`,
      `<b>Include people who've left</b> adds them back under the last location they worked at, in their own section, on the page and in the PDF.${has.desk || has.reports ? " What they did then counts in the location's totals." : ""}${both ? ` The ${both} ${has.forklift && has.crane ? "counts stay" : "count stays"} on who's here today.` : ""}`,
      "If they come back with the same employee number or work email, the same records are theirs again.",
      "Test accounts and shared mailboxes an owner has left off the People list aren't shown at all."]],
    ["When someone deletes their own account", [
      `The company's records stay${stays ? `: their ${stays}` : ""}. The certifications they added themselves, such as CPR and First Aid, are deleted with the account.`,
      `A deleted account no longer has a number or an email, so it's matched back to them ${has.reports ? "by the work email on the approved reports it sent. If there are none, it's matched " : ""}by name, only when one person on the People list has that name. The line under their name says the account was deleted, and says when it was matched by name.`,
      "If more than one person could fit, it isn't guessed: the old account is listed on its own under One person."]],
    ["How a record finds its person", [
      "By <b>employee number</b> first, then <b>work email</b>. A name is used only where a record has neither, such as an old forklift card or a deleted account.",
      "If someone comes up twice in the search, their account and their place on the People list don't share a number or an email. Adding their employee number to their account, under Admin → Accounts, joins the two."]],
    ["The PDF", [
      "<b>Download PDF</b> saves what you've picked: the same person or location, the same year, and people who've left if they're ticked.",
      `One person's has the totals, then every record in full${has.forklift ? ", with every question of each driving test" : ""}. A location's has the totals, a table of everyone, each person's own records, and last, anyone with nothing on file.${has.forklift ? " In a location's, a driving test says how many questions were met and names any that weren't." : ""}`,
      "It carries the day it was made and who made it, and it's marked confidential. Agri-Barn doesn't keep a copy, so download a new one when you need it up to date."]],
    ["Keeping it right", [
      "This page keeps nothing of its own. It reads what the rest of Agri-Barn already has, so to correct something, correct it where it's kept, and this page follows.",
      "It shows what was on file when you opened Agri-Barn in this tab. If someone has just passed a brief, been certified or done an inspection, reload the page to see it."]]
  ].filter(Boolean);
  return sections;
};

// ---- the PDF --------------------------------------------------------------------------------

const SREC_PRIVATE = "Confidential: this names who sent each Safety Report. Certifications are as of the day it was prepared.";

// Every record of one person's as rows, for a location's PDF: the newest first,
// then what they hold.
function srecLines(x) {
  const lines = [...srecMoreLines(x), ...x.passed.map(p => ({ at: p.b.month, row: ["Safety Brief", `${briefMonthTitle(p.b)}: ${p.b.title}`, `Completed ${srecDay(p.r.passed_at)}, ${srecScore(p)}`] })),
    ...x.missing.map(p => ({ at: p.b.month, row: ["Safety Brief", `${briefMonthTitle(p.b)}: ${p.b.title}`, srecTries(p)] })),
    ...x.reports.map(r => ({ at: String(r.created_at).slice(0, 10), row: ["Safety Report", `${srTitle(r)}\n${srecAbout(r)}`, `Sent ${srecDay(r.created_at)}\nApproved${srecApproved(r) ? ` ${srecApproved(r)}` : ""}`] }))]
    .sort((a, b) => b.at.localeCompare(a.at)).map(l => l.row);
  return lines.concat(x.more.held.filter(h => h.cell.tone !== "none").map(h => ["Certification", srecLinesOf(h.name, h.detail, [h.issued && `Issued ${h.issued}`, h.by].filter(Boolean).join(" · ")), srecCertText(h.cell)]));
}
const srecTone = (text) => /^(Expired|Removed)/.test(text) || /not passed|^Not taken|^Opened|left|with a problem/.test(text) ? "warn" : srecPdfTone(text);

function srecPdf() {
  const has = { desk: companyHas("safety_desk"), reports: companyHas("safety_reports") };
  if (srec.by === "person") {
    const x = srecPicked();
    if (!x) return;
    const pdf = rpCabPdf({ kicker: "SAFETY RECORDS", title: x.name, period: srecWhen(), range: srecLine(x) }), due = x.passed.length + x.missing.length, trained = srecTrained(x);
    const cert = (id) => { const c = x.certs.find(col => col.id === id);
      return c && { label: c.name, value: srecCertWord(c.cell), sub: srecCertUnder(c.cell), colour: { ok: "green", warn: "amber", wait: "amber", bad: "red" }[c.cell.tone] || "slate" }; };
    pdf.tiles([has.desk && { label: "Safety Briefs", value: String(x.passed.length), unit: `of ${due}`, sub: srecBriefWord(x), colour: srecStripeBriefs(x) },
      has.reports && { label: "Approved reports", value: String(x.reports.length), sub: x.reports.length ? `Last sent ${srecDay(x.reports[0].created_at)}` : "None", colour: "ember" },
      cert("forklift"), cert("crane"),
      { label: "Safety courses", value: String(trained.courses), sub: trained.last ? `Last ${srecDate(trained.last)}` : "None completed", colour: "violet" },
      { label: "Inspections", value: sxNum(x.more.inspected.n), sub: x.more.inspected.n ? `${srecCount(x.more.inspected.problems.length, "problem")} found` : "None done", colour: "teal" }].filter(Boolean), 3);
    srecPdfMore(pdf, x, () => {
      if (has.desk) {
        pdf.section("Safety Briefs", "", "green");
        pdf.table([["Month", 96], ["Safety Brief", pdf.width - 306], ["Completed", 140], ["Score", 70]],
          [...x.passed.map(p => ({ ...p, done: true })), ...x.missing].sort((a, b) => b.b.month.localeCompare(a.b.month))
            .map(p => [briefMonthTitle(p.b), p.b.title, p.done ? srecDay(p.r.passed_at) : srecTries(p), p.done ? srecScore(p) : "-"]),
          { bold: 1, empty: x.account ? "No Safety Briefs." : `${srecNoAccount(x)}, so no Safety Briefs.`, color: (row, i) => i === 2 ? (row[3] === "-" ? "warn" : "ok") : null });
      }
      if (has.reports) {
        pdf.section("Approved Safety Reports", "", "ember");
        pdf.table([["Sent", 80], ["Safety Report", pdf.width - 390], ["Type and place", 170], ["Approved", 140]],
          x.reports.map(r => [srecDay(r.created_at), srTitle(r), srecAbout(r), srecApproved(r) || "Approved"]), { bold: 1, empty: "No approved Safety Reports." });
      }
    });
    pdf.note(SREC_PRIVATE);
    return pdf.save(`Safety Records ${x.name}${srec.year === "all" ? "" : ` ${srec.year}`}.pdf`);
  }

  const rows = srecAtLocation(), t = srecTotals(rows), name = locations[srec.location] || "Location";
  if (!rows.length) return;
  const pdf = rpCabPdf({ kicker: "SAFETY RECORDS", title: name, period: srecWhen(), range: srecCrowd(rows) });
  const cols = lcColumns().filter(c => ["forklift", "crane"].includes(c.id));
  pdf.tiles([has.desk && { label: "Safety Briefs", value: String(t.pct), unit: "%", sub: `${t.passed} of ${t.due} passed`, colour: t.passed < t.due ? "amber" : "green" },
    has.reports && { label: "Approved reports", value: String(t.reports), sub: `From ${srecCount(t.senders, "person", "people")}`, colour: "ember" },
    cols.some(c => c.id === "forklift") && { label: "Forklift", value: String(t.forklift), sub: "certified today", colour: "amber" },
    cols.some(c => c.id === "crane") && { label: "Crane & rigging", value: String(t.crane), sub: "qualified today", colour: "steel" },
    { label: "Safety courses", value: sxNum(t.courses), sub: "completed", colour: "violet" },
    { label: "Inspections", value: sxNum(t.inspections), sub: t.inspections ? `${srecCount(t.problems, "problem")} found` : "None done", colour: "teal" }].filter(Boolean), 3);
  const small = [...(has.desk ? [["Briefs", 58, "r"]] : []), ...(has.reports ? [["Reports", 58, "r"]] : []), ...cols.map(c => [c.name, 98])];
  const rest = pdf.width - small.reduce((n, c) => n + c[1], 0), jobWide = Math.round(rest * 0.48);
  [["Everyone here", rows.filter(x => !x.left)], ["People who've left", rows.filter(x => x.left)]].filter(([, list]) => list.length).forEach(([title, list], n) => {
    pdf.section(title, n ? "" : "Each person's own records follow.", "slate");
    pdf.table([["Name", rest - jobWide], ["Job", jobWide], ...small],
    list.map(x => [x.name, [x.job || "-", x.left && (x.leftOn ? `Left ${srecDay(x.leftOn)}` : "Has left")].filter(Boolean).join("\n"), ...(has.desk ? [x.account ? `${x.passed.length} of ${x.passed.length + x.missing.length}` : "-"] : []),
      ...(has.reports ? [String(x.reports.length)] : []), ...cols.map(c => srecCertText(x.certs.find(m => m.id === c.id).cell))]),
    { bold: 0, color: (row, i) => i < row.length - cols.length ? null : row[i] === "None" ? "muted" : srecTone(row[i]) });
  });
  const lines = rows.map(x => [x, srecLines(x)]), none = lines.filter(([, l]) => !l.length).map(([x]) => x);
  lines.filter(([, l]) => l.length).forEach(([x, l]) => {
    pdf.section(x.name, [x.job, x.number && `#${x.number}`, srecLeft(x), srecOld(x), x.account ? "" : srecNoAccount(x), ...srecMoreNotes(x)].filter(Boolean).join(" · "), srecStripe(x));
    pdf.table([["Record", 84], ["What", pdf.width - 264], ["Status", 180]], l, { more: x.name, color: (row, i) => i === 2 ? srecTone(row[2]) : null });
  });
  if (none.length) {
    pdf.section("Nothing on file", srec.year === "all" ? "" : `For ${srec.year}, and no certifications today.`, "slate");
    pdf.table([["Name", 200], ["Job", pdf.width - 380], ["", 180]], none.map(x => [x.name, x.job || "-", srecLeft(x) ? srecLeft(x).replace(/^./, c => c.toUpperCase()) : x.account ? "Has an account" : "No account yet"]), { bold: 0 });
  }
  pdf.note(SREC_PRIVATE);
  pdf.save(`Safety Records ${name}${srec.year === "all" ? "" : ` ${srec.year}`}.pdf`);
}

// ---- what the controls do -------------------------------------------------------------------

$("admin").addEventListener("click", (event) => {
  const by = event.target.closest("[data-srec-by]");
  if (by && by.dataset.srecBy !== srec.by) { srec.by = by.dataset.srecBy; renderSafetyRecords(); return document.querySelector(`[data-srec-by="${srec.by}"]`).focus(); }
  if (event.target.closest("[data-srec-open]")) { srecAllOpen = !srecAllOpen; srecDraw(); return document.querySelector("[data-srec-open]").focus(); }
  if (event.target.closest("[data-srec-pdf]")) srecPdf();
});
$("admin").addEventListener("change", (event) => {
  if (event.target.id === "srecLocation") { srec.location = event.target.value; srecAllOpen = false; srecDraw(); }
  if (event.target.id === "srecLeft") { srec.left = event.target.checked; srecDraw(); }
  if (event.target.id === "srecYear") { srec.year = event.target.value; srecDraw(); }
});
