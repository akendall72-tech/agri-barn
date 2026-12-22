// Safety Records
//
// The Safety dashboard's report on one person, or on everyone at a location:
// the Safety Briefs they've passed and any they haven't, the Safety Reports
// they sent that were approved, and the safety certifications they hold today.
// On screen and as a PDF.
//
// Who's who is the People list's: an account is found by employee number, then
// work email (plAccount), and an account at a location with nobody on the list
// behind it is shown too, so no record goes missing. A report belongs to
// whoever sent it. The people named in one are names only, which can't say for
// certain who they are, so they don't count here.

// by: "person" or "location". year: "all", or a calendar year.
let srec = { by: "person", person: "", location: "", year: "all" };
// Every approved report, whenever it was sent: the dashboard's own list stops
// at the newest thousand. Read when it's first needed, and again after one is
// approved, edited or removed.
let srecReports = null, srecError = "", srecLoading = false;
let srecAllOpen = false;

// The certifications that are about safety, of those kept for each person.
const SREC_CERTS = ["forklift", "crane", "cpr", "first_aid"];
const srecColumns = () => lcColumns().filter(c => SREC_CERTS.includes(c.id));

function srecForget() {
  srecReports = null;
  if (document.body.classList.contains("safety-mode") && safetyTab === "safetyrecords") srecDraw();
}

async function srecLoad() {
  if (srecLoading) return;
  srecLoading = true;
  const { data, error } = await allRows(() => db.from("safety_reports")
    .select("id,created_by,reporter_email,created_at,approved_at,approved_by_name,answers,status")
    .eq("status", "approved").order("created_at", { ascending: false }).order("id"));
  srecLoading = false;
  srecError = error ? error.message : "";
  srecReports = error ? [] : data || [];
  srecDraw();
}

// ---- who ------------------------------------------------------------------------------------

const srecMail = (v) => String(v || "").trim().toLowerCase();

// Everyone to pick from: the People list, those who've left included, then any
// account with nobody on the list behind it.
function srecRows() {
  const known = new Set(plRows.map(plAccount).filter(Boolean).map(p => p.id));
  const extra = people.filter(p => !known.has(p.id)).map(p => {
    const words = String(p.full_name || "").trim().split(/\s+/);
    return { id: `account:${p.id}`, first_name: words.slice(0, -1).join(" "), last_name: words[words.length - 1] || "", job: "",
      email: srecMail(p.email), employee_number: p.employee_number, location_id: p.location_id, here: !p.deactivated_at, left_at: p.deactivated_at, account: p };
  });
  return plRows.filter(e => !e.left_off_at).concat(extra);
}
const srecPlaceOf = (e) => e.location_id || storeLocation(e.store) || "";

// One person with everything kept for them, for the year picked.
function srecPerson(e, book) {
  const account = e.account || plAccount(e), number = e.employee_number ? tsEmployeeNumber(e.employee_number) : "", email = srecMail(e.email);
  const roster = tsPeople.find(t => (e.person_key && t.person_key === e.person_key) || (number && tsEmployeeNumber(t.employee_number || "") === number)
    || (email && srecMail(t.email) === email)) || null;
  // Left, with no day kept: nothing is held against them as missing.
  const left = e.here === false, leftOn = left ? new Date(e.left_at || 0) : null;
  const x = { id: e.id, name: plName(e), job: rpJob(e), place: plPlace(e), last: e.last_name || "", number, email, roster, account, left, leftOn: e.left_at ? leftOn : null };

  // Briefs count toward their own month, whenever they were passed. One that
  // was never theirs to take (before their account, after they left) isn't missing.
  const stopped = leftOn || (account && account.deactivated_at ? new Date(account.deactivated_at) : null);
  x.passed = []; x.missing = [];
  if (account && companyHas("safety_desk")) for (const b of book.briefs) {
    const r = book.results.get(`${b.id}|${account.id}`);
    if (r && r.passed_at) { x.passed.push({ b, r }); continue; }
    if (!b.is_published) continue;
    const start = dateOnly(b.month), end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    if ((account.created_at && new Date(account.created_at) >= end) || (stopped && stopped < end)) continue;
    x.missing.push({ b, r });
  }

  x.reports = companyHas("safety_reports") ? book.reports.filter(r => account && r.created_by ? r.created_by === account.id
    : !r.created_by && srecMail(r.reporter_email) && [email, srecMail(account && account.email)].includes(srecMail(r.reporter_email))) : [];

  // The crane course is on their training record, which goes when they leave.
  const cells = lcCells(x, book.cards);
  x.certs = srecColumns().map(c => ({ ...c, cell: c.id === "crane" && left && !roster ? { tone: "none", text: "Not kept once they've left" } : cells[c.id] }));
  x.flags = left ? [] : x.certs.filter(c => ["bad", "warn"].includes(c.cell.tone));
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
    cards: lcCardBook()
  };
}

// The years with anything in them, this one always.
function srecYears() {
  const years = new Set([new Date().getFullYear()]);
  safetyBriefs.filter(b => b.month <= briefThisMonth()).forEach(b => years.add(dateOnly(b.month).getFullYear()));
  (srecReports || []).forEach(r => years.add(new Date(r.created_at).getFullYear()));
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
const srecStripeBriefs = (x) => x.missing.length ? "amber" : x.passed.length ? "green" : "slate";
const srecBriefWord = (x) => x.missing.length ? `${x.missing.length} not passed` : x.passed.length ? "All passed" : x.account ? "None to take" : "No account yet";
const srecCertWord = (cell) => ({ ok: "Current", warn: "Expiring", wait: "Waiting", none: "None" })[cell.tone] || (/^Removed/.test(cell.text) ? "Removed" : "Expired");
const srecCertText = (cell) => cell.text ? [cell.text, cell.sub].filter(Boolean).join(" · ") : "None";

// ---- on screen ------------------------------------------------------------------------------

function renderSafetyRecords() {
  const box = $("srecPage");
  if (!box) return;
  if (srecError) { srecError = ""; srecReports = null; }
  const at = allLocations.filter(l => l.is_active !== false || l.id === srec.location);
  if (srec.person && !srecRows().some(e => e.id === srec.person)) srec.person = "";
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
              `<option value="${esc(l.id)}"${l.id === srec.location ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select>`}</div>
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
  if (!picked) {
    out.innerHTML = `<p class="srec-start">${icon(srec.by === "person" ? "person" : "building", 20)} ${srec.by === "person"
      ? "Pick a person to see their safety records." : "Pick a location to see the safety records of everyone there."}</p>`;
    return;
  }
  if (srecReports === null && companyHas("safety_reports")) { out.innerHTML = `<p class="srec-start">Loading the records…</p>`; return void srecLoad(); }
  out.innerHTML = (srecError ? `<p class="error srec-problem">The Safety Reports couldn't be read: ${esc(srecError)}</p>` : "")
    + (srec.by === "person" ? srecPersonHtml() : srecLocationHtml());
}

const srecTables = {
  briefs(x) {
    if (!companyHas("safety_desk")) return "";
    if (!x.account) return `<p class="sx-empty">No account yet, so no Safety Briefs.</p>`;
    if (!x.passed.length && !x.missing.length) return `<p class="sx-empty">No Safety Briefs ${srec.year === "all" ? "yet" : `in ${srec.year}`}.</p>`;
    const rows = [...x.passed.map(p => ({ ...p, done: true })), ...x.missing].sort((a, b) => b.b.month.localeCompare(a.b.month));
    return `<table class="lc-table"><thead><tr><th>Month</th><th>Safety Brief</th><th>Completed</th><th>Score</th></tr></thead>
      <tbody>${rows.map(p => `<tr><td class="srec-small">${esc(briefMonthTitle(p.b))}</td><td><b>${esc(p.b.title)}</b></td>
        <td class="${p.done ? "srec-ok" : "srec-no"}">${esc(p.done ? srecDay(p.r.passed_at) : srecTries(p))}</td>
        <td class="${p.done ? "" : "srec-bare"}">${p.done ? esc(srecScore(p)) : "—"}</td></tr>`).join("")}</tbody></table>`;
  },
  reports(x) {
    if (!companyHas("safety_reports")) return "";
    if (!x.reports.length) return `<p class="sx-empty">${x.account ? `No approved Safety Reports ${srec.year === "all" ? "yet" : `sent in ${srec.year}`}.` : "No account yet, so no Safety Reports."}</p>`;
    return `<table class="lc-table"><thead><tr><th>Sent</th><th>Safety Report</th><th>Approved</th><th></th></tr></thead>
      <tbody>${x.reports.map(r => `<tr><td class="srec-small">${esc(srecDay(r.created_at))}</td><td><b>${esc(srTitle(r))}</b><small>${esc(srecAbout(r))}</small></td>
        <td>${esc(srecApproved(r) || "Approved")}</td>
        <td class="srec-do">${srReports.some(s => s.id === r.id) ? `<button type="button" class="ghost" data-sx-review="${esc(r.id)}">Open</button>` : ""}</td></tr>`).join("")}</tbody></table>`;
  },
  certs: (x) => !x.certs.length ? "" : `<table class="lc-table"><thead><tr><th>Certification</th><th>Today</th></tr></thead>
      <tbody>${x.certs.map(c => `<tr><td><b>${esc(c.name)}</b></td><td class="${{ ok: "srec-ok", warn: "srec-no", wait: "srec-no", bad: "srec-bad" }[c.cell.tone] || "srec-none"}">${
        esc(srecCertText(c.cell))}</td></tr>`).join("")}</tbody></table>`
};

function srecHeadHtml(title, about) {
  return `<section class="sx-hero">
    <div class="sx-hero-text"><span class="sx-kicker">Safety records · ${esc(srecWhen())}</span><h2>${esc(title)}</h2><p>${esc(about)}</p></div>
    <button type="button" data-srec-pdf>${icon("doc", 16)}Download PDF</button></section>`;
}
const srecTile = (label, value, sub, colour, good) => `<div class="sx-tile srec-tile" style="${lit(colour)}"><span class="sx-tile-label">${esc(label)}</span>
  <b class="sx-tile-value"${good ? ` style="color:var(--accent)"` : ""}>${value}</b><span class="sx-tile-sub">${esc(sub)}</span></div>`;

const srecPicked = () => {
  const e = srecRows().find(row => row.id === srec.person);
  return e ? srecPerson(e, srecBook()) : null;
};
const srecLine = (x) => [x.job, x.place, x.number && `#${x.number}`, x.left && (x.leftOn ? `left ${srecDay(x.leftOn)}` : "has left")].filter(Boolean).join(" · ") || "No job or location on the People list";

function srecPersonHtml() {
  const x = srecPicked();
  if (!x) return "";
  const due = x.passed.length + x.missing.length;
  const certTile = (id, label) => { const c = x.certs.find(col => col.id === id);
    return c ? srecTile(label, srecCertWord(c.cell), srecCertText(c.cell), { ok: "green", warn: "amber", wait: "amber", bad: "red" }[c.cell.tone] || "slate", c.cell.tone === "ok") : ""; };
  const panel = (title, count, colour, body) => body ? `<section class="sx-panel" style="${lit(colour)}"><header><h3>${title}</h3><span>${esc(count)}</span></header>${body}</section>` : "";
  return srecHeadHtml(x.name, srecLine(x))
    + `<div class="sx-tiles">
      ${companyHas("safety_desk") ? srecTile("Safety Briefs", `${x.passed.length}<small> of ${due}</small>`, srecBriefWord(x), srecStripeBriefs(x), due && !x.missing.length) : ""}
      ${companyHas("safety_reports") ? srecTile("Approved reports", x.reports.length, x.reports.length ? `Last sent ${srecDay(x.reports[0].created_at)}` : "None", "ember") : ""}
      ${certTile("forklift", "Forklift")}${certTile("crane", "Crane & rigging")}</div>`
    + panel("Safety Briefs", srecCount(x.passed.length, "completed", "completed"), srecStripeBriefs(x), srecTables.briefs(x))
    + panel("Approved Safety Reports", srecCount(x.reports.length, "report"), "ember", srecTables.reports(x))
    + panel("Certifications", "As of today", "teal", srecTables.certs(x));
}

// Everyone at the location today, by last name.
function srecAtLocation() {
  const book = srecBook();
  return srecRows().filter(e => e.here !== false && srecPlaceOf(e) === srec.location).map(e => srecPerson(e, book))
    .sort((a, b) => a.last.localeCompare(b.last) || a.name.localeCompare(b.name));
}
function srecTotals(rows) {
  const sum = (f) => rows.reduce((n, x) => n + f(x), 0);
  const holds = (id) => rows.filter(x => x.certs.some(c => c.id === id && ["ok", "warn"].includes(c.cell.tone))).length;
  const passed = sum(x => x.passed.length), due = passed + sum(x => x.missing.length);
  return { passed, due, pct: due ? Math.round(passed / due * 100) : 0, reports: sum(x => x.reports.length), senders: rows.filter(x => x.reports.length).length,
    forklift: holds("forklift"), crane: holds("crane") };
}

function srecLocationHtml() {
  const rows = srecAtLocation(), t = srecTotals(rows), name = locations[srec.location] || "Location";
  if (!rows.length) return `<p class="srec-start">Nobody on the People list is at ${esc(name)}.</p>`;
  const tag = (text, colour) => `<span class="cab-tag" style="${lit(colour)}">${esc(text)}</span>`;
  return srecHeadHtml(name, `${srecCount(rows.length, "person", "people")} here today, each with their own records.`)
    + `<div class="sx-tiles">
      ${companyHas("safety_desk") ? srecTile("Safety Briefs", `${t.pct}<small>%</small>`, `${sxNum(t.passed)} of ${sxNum(t.due)} passed`, t.passed < t.due ? "amber" : "green", t.due && t.passed === t.due) : ""}
      ${companyHas("safety_reports") ? srecTile("Approved reports", sxNum(t.reports), `From ${srecCount(t.senders, "person", "people")}`, "ember") : ""}
      ${companyHas("forklift_certification") ? srecTile("Forklift", t.forklift, "certified today", "amber") : ""}
      ${companyHas("crane_qualification") ? srecTile("Crane & rigging", t.crane, "qualified today", "steel") : ""}</div>
    <div class="srec-listhead"><span>${srecCount(rows.length, "person", "people")}</span>
      <button type="button" class="pdf" data-srec-open>${srecAllOpen ? "Close everyone" : "Open everyone"}</button></div>
    <div class="srec-people">${rows.map(x => `<details class="cab-rec"${srecAllOpen ? " open" : ""} style="${lit(srecStripe(x))}">
      <summary><span class="cab-rec-main"><b>${esc(x.name)}</b><small>${esc([x.job, x.account ? "" : "no account yet"].filter(Boolean).join(" · "))}</small></span>
        <span class="srec-tags">${companyHas("safety_desk") && x.account ? tag(`${x.passed.length} of ${x.passed.length + x.missing.length} briefs`, x.missing.length ? "amber" : "green") : ""}
          ${x.reports.length ? tag(srecCount(x.reports.length, "report"), "slate") : ""}
          ${x.flags.map(c => tag(`${c.short || c.name} ${srecCertWord(c.cell)}`, c.cell.tone === "bad" ? "red" : "amber")).join("")}</span></summary>
      <div class="cab-rec-in">${[["Safety Briefs", srecTables.briefs(x)], ["Approved Safety Reports", srecTables.reports(x)], ["Certifications", srecTables.certs(x)]]
        .filter(([, body]) => body).map(([title, body]) => `<h3>${title}</h3>${body}`).join("")}</div></details>`).join("")}</div>`;
}

// ---- the PDF --------------------------------------------------------------------------------

const SREC_PRIVATE = "Confidential: this names who sent each Safety Report. Certifications are as of the day it was prepared.";

// Every record of one person's as rows, for a location's PDF: the newest first,
// then what they hold.
function srecLines(x) {
  const lines = [...x.passed.map(p => ({ at: p.b.month, row: ["Safety Brief", `${briefMonthTitle(p.b)}: ${p.b.title}`, `Completed ${srecDay(p.r.passed_at)}, ${srecScore(p)}`] })),
    ...x.missing.map(p => ({ at: p.b.month, row: ["Safety Brief", `${briefMonthTitle(p.b)}: ${p.b.title}`, srecTries(p)] })),
    ...x.reports.map(r => ({ at: String(r.created_at).slice(0, 10), row: ["Safety Report", `${srTitle(r)}\n${srecAbout(r)}`, `Sent ${srecDay(r.created_at)}\nApproved${srecApproved(r) ? ` ${srecApproved(r)}` : ""}`] }))]
    .sort((a, b) => b.at.localeCompare(a.at)).map(l => l.row);
  return lines.concat(x.certs.filter(c => c.cell.tone !== "none").map(c => ["Certification", c.name, srecCertText(c.cell)]));
}
const srecTone = (text) => /^(Expired|Removed)/.test(text) || /not passed|^Not taken|^Opened|left/.test(text) ? "warn" : /^(Completed|Until|Qualified|Certified|Holds)/.test(text) ? "ok" : null;

function srecPdf() {
  const has = { desk: companyHas("safety_desk"), reports: companyHas("safety_reports") };
  if (srec.by === "person") {
    const x = srecPicked();
    if (!x) return;
    const pdf = rpCabPdf({ kicker: "SAFETY RECORDS", title: x.name, period: srecWhen(), range: srecLine(x) }), due = x.passed.length + x.missing.length;
    const cert = (id) => { const c = x.certs.find(col => col.id === id);
      return c && { label: c.name, value: srecCertWord(c.cell), sub: srecCertText(c.cell), colour: { ok: "green", warn: "amber", wait: "amber", bad: "red" }[c.cell.tone] || "slate" }; };
    pdf.tiles([has.desk && { label: "Safety Briefs", value: String(x.passed.length), unit: `of ${due}`, sub: srecBriefWord(x), colour: srecStripeBriefs(x) },
      has.reports && { label: "Approved reports", value: String(x.reports.length), sub: x.reports.length ? `Last sent ${srecDay(x.reports[0].created_at)}` : "None", colour: "ember" },
      cert("forklift"), cert("crane")].filter(Boolean), 4);
    if (has.desk) {
      pdf.section("Safety Briefs", "", "green");
      pdf.table([["Month", 96], ["Safety Brief", pdf.width - 306], ["Completed", 140], ["Score", 70]],
        [...x.passed.map(p => ({ ...p, done: true })), ...x.missing].sort((a, b) => b.b.month.localeCompare(a.b.month))
          .map(p => [briefMonthTitle(p.b), p.b.title, p.done ? srecDay(p.r.passed_at) : srecTries(p), p.done ? srecScore(p) : "-"]),
        { bold: 1, empty: x.account ? "No Safety Briefs." : "No account yet, so no Safety Briefs.", color: (row, i) => i === 2 ? (row[3] === "-" ? "warn" : "ok") : null });
    }
    if (has.reports) {
      pdf.section("Approved Safety Reports", "", "ember");
      pdf.table([["Sent", 80], ["Safety Report", pdf.width - 390], ["Type and place", 170], ["Approved", 140]],
        x.reports.map(r => [srecDay(r.created_at), srTitle(r), srecAbout(r), srecApproved(r) || "Approved"]), { bold: 1, empty: "No approved Safety Reports." });
    }
    if (x.certs.length) {
      pdf.section("Certifications", "", "teal");
      pdf.table([["Certification", 200], ["Status", pdf.width - 200]], x.certs.map(c => [c.name, srecCertText(c.cell)]),
        { bold: 0, color: (row, i) => i !== 1 ? null : row[1] === "None" || /^Not kept/.test(row[1]) ? "muted" : srecTone(row[1]) });
    }
    pdf.note(SREC_PRIVATE);
    return pdf.save(`Safety Records ${x.name}${srec.year === "all" ? "" : ` ${srec.year}`}.pdf`);
  }

  const rows = srecAtLocation(), t = srecTotals(rows), name = locations[srec.location] || "Location";
  if (!rows.length) return;
  const pdf = rpCabPdf({ kicker: "SAFETY RECORDS", title: name, period: srecWhen(), range: `${srecCount(rows.length, "person", "people")} here today` });
  const cols = srecColumns().filter(c => ["forklift", "crane"].includes(c.id));
  pdf.tiles([has.desk && { label: "Safety Briefs", value: String(t.pct), unit: "%", sub: `${t.passed} of ${t.due} passed`, colour: t.passed < t.due ? "amber" : "green" },
    has.reports && { label: "Approved reports", value: String(t.reports), sub: `From ${srecCount(t.senders, "person", "people")}`, colour: "ember" },
    cols.some(c => c.id === "forklift") && { label: "Forklift", value: String(t.forklift), sub: "certified today", colour: "amber" },
    cols.some(c => c.id === "crane") && { label: "Crane & rigging", value: String(t.crane), sub: "qualified today", colour: "steel" }].filter(Boolean), 4);
  pdf.section("Everyone here", "Each person's own records follow.", "slate");
  const small = [...(has.desk ? [["Briefs", 58, "r"]] : []), ...(has.reports ? [["Reports", 58, "r"]] : []), ...cols.map(c => [c.name, 98])];
  const rest = pdf.width - small.reduce((n, c) => n + c[1], 0), jobWide = Math.round(rest * 0.48);
  pdf.table([["Name", rest - jobWide], ["Job", jobWide], ...small],
    rows.map(x => [x.name, x.job || "-", ...(has.desk ? [x.account ? `${x.passed.length} of ${x.passed.length + x.missing.length}` : "-"] : []),
      ...(has.reports ? [String(x.reports.length)] : []), ...cols.map(c => srecCertText(x.certs.find(m => m.id === c.id).cell))]),
    { bold: 0, color: (row, i) => i < row.length - cols.length ? null : row[i] === "None" ? "muted" : srecTone(row[i]) });
  const lines = rows.map(x => [x, srecLines(x)]), none = lines.filter(([, l]) => !l.length).map(([x]) => x);
  lines.filter(([, l]) => l.length).forEach(([x, l]) => {
    pdf.section(x.name, [x.job, x.number && `#${x.number}`, x.account ? "" : "No account yet"].filter(Boolean).join(" · "), srecStripe(x));
    pdf.table([["Record", 84], ["What", pdf.width - 264], ["Status", 180]], l, { more: x.name, color: (row, i) => i === 2 ? srecTone(row[2]) : null });
  });
  if (none.length) {
    pdf.section("Nothing on file", srec.year === "all" ? "" : `For ${srec.year}, and no certifications today.`, "slate");
    pdf.table([["Name", 200], ["Job", pdf.width - 380], ["Account", 180]], none.map(x => [x.name, x.job || "-", x.account ? "Has an account" : "No account yet"]), { bold: 0 });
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
  if (event.target.id === "srecYear") { srec.year = event.target.value; srecDraw(); }
});
