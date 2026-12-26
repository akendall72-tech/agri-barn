// Training reports
//
// The Training dashboard's Reports: AGCO Training Hours, the Class Report,
// In-Person Training and the Year-End Outlook, with their PDFs and workbooks.

// ---- Reports, on the Training dashboard --------------------------------------------------
//
// Four reports for Training Managers, on screen and as a PDF or an Excel
// workbook, from the same training records as the rest of the page:
//
//   AGCO Training Hours  the dealer metric for the credits report's calendar
//                        year: each technician's AGCO hours against what's
//                        needed, for the whole company and each location.
//   Class Report         the classes picked, in a calendar year or a fiscal
//                        year (April 1 to March 31): who took them, and what
//                        share of the people did, class by class and location
//                        by location.
//   In-Person Training   every class completed here in a calendar year, to
//                        today in this one: the hours, the averages for
//                        everyone and each kind of job, by month, location
//                        and class.
//   Year-End Outlook     a year's hours completed and the hours people are
//                        registered for in classes still to come: where each
//                        kind of job's average ends the year if they're all
//                        completed.
//
// A class counts when it was completed inside the year picked. The AGCO hours
// are the credits report's own year: that report only carries the current one.

let rpAgcoStore = "all";
// jobs: the kinds of job ticked (jobPicksHtml); none is everyone.
let rpClass = { picked: [], search: "", kind: "calendar", year: null, jobs: ["technician"], store: "all", show: "any" };

const rpJob = (p) => (p.job || "").replace(/^\d+\s*-\s*/, "");
const rpPct = (n, d) => d ? Math.round(n / d * 1000) / 10 : 0;
const rpPctText = (n, d) => `${rpPct(n, d)}%`;
const rpByPlace = (a, b) => a.store.localeCompare(b.store) || a.last.localeCompare(b.last) || a.first.localeCompare(b.first);
// "Field Support" last, as the rest of the page orders locations.
const rpStoreOrder = (a, b) => tsStoreLast(a) - tsStoreLast(b) || a.localeCompare(b);
const rpStamp = () => `Prepared ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}${
  profile && profile.full_name ? ` by ${profile.full_name}` : ""}`;

// A report with nothing to show yet, or that couldn't be read.
const rpSay = (html) => `<div class="sx cab-admin"><section class="sx-panel">${html}</section></div>`;

function renderReports() {
  renderRpAgco();
  renderRpClass();
  renderRpYtd();
  renderRpOut();
}

// ---- AGCO Training Hours -----------------------------------------------------------------

function rpAgcoModel() {
  const m = tsModel(), need = tsRequiredHours(), goal = tsGoal();
  const stores = [...new Set(m.techs.map(t => t.store))].sort(rpStoreOrder);
  if (rpAgcoStore !== "all" && !stores.includes(rpAgcoStore)) rpAgcoStore = "all";
  const techs = m.techs.filter(t => rpAgcoStore === "all" || t.store === rpAgcoStore).sort(rpByPlace);
  const sum = (list) => list.reduce((a, t) => a + (t.hours || 0), 0);
  const line = (store, list) => {
    const met = list.filter(t => t.met).length, hours = sum(list);
    return { store, techs: list.length, met, pct: rpPct(met, list.length), hours, avg: list.length ? hours / list.length : 0,
      goalCount: Math.ceil(list.length * goal - 1e-9) };
  };
  const byStore = stores.filter(s => rpAgcoStore === "all" || s === rpAgcoStore).map(s => line(s, m.techs.filter(t => t.store === s)));
  const all = line(rpAgcoStore === "all" ? "Whole company" : rpAgcoStore, techs);
  return { m, need, goal, goalPct: tsGoalPercent(), stores, techs, byStore, all,
    short: Math.max(0, all.goalCount - all.met), period: tsPeriod() || String(new Date().getFullYear()) };
}

const rpStatus = (t, need) => t.hours === null ? "Not on the credits report"
  : t.met ? "Met" : `${fmtHours(need - t.hours)} short`;
function fmtHours(n) { return String(Math.round((Number(n) || 0) * 10) / 10); }
const rpCredits = (t) => (t.entries || []).map(e => `${fmtHours(e.hours)} hrs${e.title ? ` ${e.title}` : ""}${
  e.earned ? ` (${newsDate(e.earned).replace(/, \d{4}$/, "")})` : ""}`);

function renderRpAgco() {
  const host = $("rpAgco");
  if (!host) return;
  if (trainingStatusError) { host.innerHTML = rpSay(`<p class="error">${esc(trainingStatusError)}</p>`); return; }
  const r = rpAgcoModel();
  if (!r.m.techs.length) {
    host.innerHTML = rpSay(`<p class="sx-empty">No technicians yet. Put everyone on the ${cabGoto("peoplelist", "People list")}, and this fills in.</p>`);
    return;
  }
  const a = r.all, metGoal = a.pct >= r.goalPct, one = rpAgcoStore !== "all";
  const share = (pct) => `<td class="num ${pct >= r.goalPct ? "rp-ok" : "rp-short"}">${pct}%</td>`;
  host.innerHTML = `<div class="sx cab-admin ytd" style="${lit("teal")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Reports · ${esc(r.period)}</span>
        <h2>AGCO training hours ${esc(r.period)}</h2>
        <p>AGCO's dealer metric${one ? ` at ${esc(rpAgcoStore)}` : ""}: the share of technicians with ${fmtHours(r.need)} or more AGCO
          training hours, against a goal of ${r.goalPct}%.${tsBuiltHere() || !tsSources || !tsSources.credits || !tsSources.credits.exported ? ""
            : ` From the credits report exported ${esc(String(tsSources.credits.exported).replace(" MDT", ""))}.`}</p>
      </div>
      <div class="ytd-tools">
        <select id="rpAgcoStore" aria-label="Location"><option value="all">Whole company</option>${r.stores.map(s =>
          `<option${s === rpAgcoStore ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>
        <button type="button" class="pdf" data-rp="agco-pdf">${icon("doc", 15)}PDF</button>
        <button type="button" class="pdf" data-rp="agco-xlsx">${icon("doc", 15)}Excel</button>
      </div>
    </section>
    <div class="sx-tiles" style="--n:4">
      ${cabTile("Technicians", a.techs, one ? `at ${esc(rpAgcoStore)}` : "across the company", { colour: "slate" })}
      ${cabTile(`${fmtHours(r.need)}+ hours`, `${a.pct}<small>%</small>`, `${a.met} of ${a.techs}`, { colour: metGoal ? "green" : "red" })}
      ${cabTile("Goal", `${r.goalPct}<small>%</small>`, metGoal ? "Met" : `${r.short} more ${r.short === 1 ? "technician" : "technicians"} needed`, { colour: metGoal ? "green" : "amber" })}
      ${cabTile("Average", `${fmtHours(a.avg)}<small>hrs</small>`, `${fmtHours(a.hours)} hours in all`, { colour: "teal" })}
    </div>
    ${one ? "" : `<section class="sx-panel" style="${lit("slate")}">
      <header><h3>By location</h3><span>${r.byStore.length} ${r.byStore.length === 1 ? "location" : "locations"}</span></header>
      <div class="lc-scroll"><table class="lc-table ytd-table">
        <thead><tr><th>Location</th><th class="num">Technicians</th><th class="num">${fmtHours(r.need)}+ hours</th><th class="num">Percent</th>
          <th class="num">Still needed</th><th class="num">Average hrs</th><th class="num">Total hrs</th></tr></thead>
        <tbody>${r.byStore.map(s => `<tr><td class="lc-who"><b>${esc(s.store)}</b></td><td class="num">${s.techs}</td><td class="num">${s.met}</td>
          ${share(s.pct)}<td class="num">${Math.max(0, s.goalCount - s.met)}</td>
          <td class="num">${fmtHours(s.avg)}</td><td class="num">${fmtHours(s.hours)}</td></tr>`).join("")}</tbody>
        <tfoot><tr><td>Whole company</td><td class="num">${a.techs}</td><td class="num">${a.met}</td>
          ${share(a.pct)}<td class="num">${r.short}</td><td class="num">${fmtHours(a.avg)}</td>
          <td class="num">${fmtHours(a.hours)}</td></tr></tfoot>
      </table></div>
    </section>`}
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>Technicians</h3><span>${a.techs}, by location</span></header>
      <div class="lc-scroll"><table class="lc-table ytd-table">
        <thead><tr><th>Name</th><th>Location</th><th class="num">AGCO hrs</th><th>Status</th><th>Credits</th></tr></thead>
        <tbody>${r.techs.map(t => `<tr><td class="lc-who"><b>${esc(t.name)}</b><small>${esc(rpJob(t))}</small></td><td>${esc(t.store)}</td>
          <td class="num">${t.hours === null ? "—" : fmtHours(t.hours)}</td>
          <td class="${t.met ? "rp-ok" : "rp-short"}">${esc(rpStatus(t, r.need))}</td>
          <td class="rp-credits">${rpCredits(t).map(c => `<span>${esc(c)}</span>`).join("") || `<span class="lc-none">—</span>`}</td></tr>`).join("")}</tbody>
      </table></div>
    </section>
  </div>`;
}

function rpAgcoPdf() {
  const r = rpAgcoModel(), a = r.all, where = rpAgcoStore === "all" ? "Whole company" : rpAgcoStore;
  const pdf = rpPdf({ title: "AGCO Training Hours", period: r.period });
  pdf.note(`${where}. The dealer metric: technicians with ${fmtHours(r.need)}+ AGCO hours in ${r.period}, against a goal of ${r.goalPct}%.`);
  pdf.boxes([
    ["TECHNICIANS", String(a.techs), where],
    [`${fmtHours(r.need)}+ HOURS`, `${a.pct}%`, `${a.met} of ${a.techs}`, a.pct >= r.goalPct ? "ok" : "short"],
    ["GOAL", `${r.goalPct}%`, a.pct >= r.goalPct ? "Met" : `${r.short} more needed`],
    ["AVERAGE", `${fmtHours(a.avg)} hrs`, `${fmtHours(a.hours)} hours in all`]
  ]);
  if (rpAgcoStore === "all") {
    pdf.section("By location");
    pdf.table([["Location", 150], ["Techs", 55, "r"], [`${fmtHours(r.need)}+ hrs`, 60, "r"], ["Percent", 60, "r"],
      ["Still needed", 70, "r"], ["Avg hrs", 60, "r"], ["Total hrs", pdf.width - 455, "r"]],
      r.byStore.map(s => [s.store, String(s.techs), String(s.met), `${s.pct}%`, String(Math.max(0, s.goalCount - s.met)),
        fmtHours(s.avg), fmtHours(s.hours)])
        .concat([["Whole company", String(a.techs), String(a.met), `${a.pct}%`, String(r.short), fmtHours(a.avg), fmtHours(a.hours)]]),
      { bold: 0, total: true, color: (row, i) => i === 3 ? (parseFloat(row[3]) >= r.goalPct ? "ok" : "short") : null });
  }
  pdf.section("Technicians", `${a.techs} technicians, by location. Credits are the AGCO hours on the credits report, with the day each was earned.`);
  pdf.table([["Name", 118], ["Location", 78], ["Job", 100], ["Hours", 42, "r"], ["Status", 72], ["Credits", pdf.width - 410]],
    r.techs.map(t => [t.name, t.store, rpJob(t), t.hours === null ? "-" : fmtHours(t.hours), rpStatus(t, r.need), rpCredits(t).join("\n") || "-"]),
    { bold: 0, color: (row, i) => i === 4 ? (row[4] === "Met" ? "ok" : "short") : null });
  pdf.save(`AGCO Training Hours ${r.period}${rpAgcoStore === "all" ? "" : ` ${rpAgcoStore}`}.pdf`);
}

function rpAgcoXlsx() {
  const r = rpAgcoModel(), a = r.all, where = rpAgcoStore === "all" ? "Whole company" : rpAgcoStore;
  const head = [[`AGCO Training Hours ${r.period}`], [`${companyLegal()} · ${where} · ${rpStamp()}`],
    [`Technicians with ${fmtHours(r.need)}+ AGCO hours in ${r.period}; goal ${r.goalPct}%.`], []];
  const sheets = [];
  if (rpAgcoStore === "all") {
    sheets.push({ name: "By location", widths: [22, 12, 12, 10, 13, 12, 11], rows: head.concat([
      ["Location", "Technicians", `${fmtHours(r.need)}+ hours`, "Percent", "Still needed", "Average hrs", "Total hrs"],
      ...r.byStore.map(s => [s.store, s.techs, s.met, s.pct, Math.max(0, s.goalCount - s.met), Number(fmtHours(s.avg)), Number(fmtHours(s.hours))]),
      ["Whole company", a.techs, a.met, a.pct, r.short, Number(fmtHours(a.avg)), Number(fmtHours(a.hours))]]) });
  }
  sheets.push({ name: "Technicians", widths: [24, 16, 28, 10, 24, 60], rows: head.concat([
    ["Name", "Location", "Job", "AGCO hours", "Status", "Credits"],
    ...r.techs.map(t => [t.name, t.store, rpJob(t), t.hours === null ? "" : Number(fmtHours(t.hours)), rpStatus(t, r.need), rpCredits(t).join("; ")])]) });
  sheets.push({ name: "Credits", widths: [24, 16, 10, 12, 50], rows: head.concat([
    ["Name", "Location", "Hours", "Earned", "Credit"],
    ...r.techs.flatMap(t => (t.entries || []).map(e => [t.name, t.store, Number(e.hours) || 0, e.earned ? dateOnly(e.earned) : "", e.title || ""]))]) });
  rpXlsx(`AGCO Training Hours ${r.period}${rpAgcoStore === "all" ? "" : ` ${rpAgcoStore}`}.xlsx`, sheets);
}

// ---- Class Report ------------------------------------------------------------------------

// The calendar year, or the fiscal year starting April 1 of `year`.
function rpPeriod() {
  const now = new Date();
  const thisFy = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const y = Number(rpClass.year) || (rpClass.kind === "fiscal" ? thisFy : now.getFullYear());
  return rpClass.kind === "fiscal"
    ? { year: y, start: `${y}-04-01`, end: `${y + 1}-04-01`, label: `Fiscal year ${y}–${String(y + 1).slice(2)}`,
        range: `Apr 1, ${y} – Mar 31, ${y + 1}` }
    : { year: y, start: `${y}-01-01`, end: `${y + 1}-01-01`, label: `Calendar year ${y}`, range: `Jan 1 – Dec 31, ${y}` };
}

function rpYears(m) {
  const now = new Date(), years = new Set(m.years.map(Number).filter(Boolean));
  years.add(now.getFullYear());
  if (rpClass.kind === "fiscal") {
    years.add(now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1);
    // A fiscal year starting the year before the earliest class still holds its spring.
    if (years.size) years.add(Math.min(...years) - 1);
  }
  // Every year from the earliest to now, none skipped.
  const out = [];
  for (let y = Math.max(...years); y >= Math.min(...years); y--) out.push(y);
  return out;
}

// The latest completion of a class inside the period.
function rpDone(p, course, per) {
  return p.classes.filter(c => c.course === course && c.completed >= per.start && c.completed < per.end)
    .reduce((best, c) => !best || c.completed > best.completed ? c : best, null);
}

// Their latest completion outside the period, for someone who didn't take it
// inside: shown, so a blank isn't mistaken for "never", but not counted.
function rpOutside(p, course, per) {
  const c = p.classes.filter(x => x.course === course && (x.completed < per.start || x.completed >= per.end))
    .reduce((best, x) => !best || x.completed > best.completed ? x : best, null);
  return c ? { completed: c.completed, when: c.completed < per.start ? "Earlier" : "Later" } : null;
}
const rpOutsideText = (o) => `${o.when} · ${newsDate(o.completed)}`;

function rpClassModel() {
  const m = tsModel(), per = rpPeriod(), picked = rpClass.picked;
  const theJobs = m.people.filter(p => jobPicked(p, rpClass.jobs));
  const stores = [...new Set(theJobs.map(p => p.store))].sort(rpStoreOrder);
  if (rpClass.store !== "all" && !stores.includes(rpClass.store)) rpClass.store = "all";
  const pool = theJobs.filter(p => rpClass.store === "all" || p.store === rpClass.store);
  const rows = pool.map(p => {
    const done = picked.map(c => rpDone(p, c, per));
    const outside = picked.map((c, i) => done[i] ? null : rpOutside(p, c, per));
    return { p, done, outside, n: done.filter(Boolean).length };
  }).sort((x, y) => rpByPlace(x.p, y.p));
  const perClass = picked.map((name, i) => {
    const n = rows.filter(r => r.done[i]).length;
    return { name, n, pct: rpPct(n, pool.length), outside: rows.filter(r => r.outside[i]).length };
  });
  const allN = rows.filter(r => picked.length && r.n === picked.length).length;
  const anyN = rows.filter(r => r.n > 0).length;
  const byStore = [...new Set(rows.map(r => r.p.store))].sort(rpStoreOrder).map(store => {
    const here = rows.filter(r => r.p.store === store);
    return { store, people: here.length, all: here.filter(r => picked.length && r.n === picked.length).length,
      any: here.filter(r => r.n > 0).length, perClass: picked.map((_, i) => here.filter(r => r.done[i]).length) };
  });
  const noneN = rows.filter(r => r.n === 0).length;
  byStore.forEach(s => { s.none = s.people - s.any; });
  // Who the list shows: the buttons under it pick (rpShows).
  const show = rpShowNow(picked.length), k = picked.length;
  const shown = rows.filter(r => ({ any: r.n > 0, all: r.n === k, short: r.n < k, none: r.n === 0, everyone: true })[show]);
  return { m, per, picked, pool, rows, perClass, allN, anyN, noneN, byStore, shown, show, stores,
    noun: jobPickNoun(rpClass.jobs) };
}

// Who the list shows, and what each choice is called. With one class, at
// least one and all are the same, as are not all and none, so it has three.
function rpShows(k) {
  return k === 1
    ? [["all", "Took it"], ["none", "Hasn't taken it"], ["everyone", "Everyone"]]
    : [["any", "Took at least one"], ["all", "Took all"], ["short", "Hasn't taken them all"], ["none", "Took none"], ["everyone", "Everyone"]];
}
function rpShowNow(k) {
  const show = k === 1 ? ({ any: "all", short: "none" })[rpClass.show] || rpClass.show : rpClass.show;
  return rpShows(k).some(([id]) => id === show) ? show : rpShows(k)[0][0];
}
const rpShowLabel = (k, show) => (rpShows(k).find(([id]) => id === show) || ["", ""])[1];
// "took none of the classes": the PDF's words for who it lists.
function rpShowSentence(r) {
  const k = r.picked.length, them = k === 1 ? "the class" : "the classes";
  return ({ any: `took at least one of ${them}`, all: k === 1 ? "took the class" : "took all of the classes",
    short: `haven't taken all of ${them}`, none: k === 1 ? "haven't taken the class" : `took none of ${them}`,
    everyone: "are counted" })[r.show];
}

function renderRpClass() {
  const host = $("rpClass");
  if (!host) return;
  if (trainingStatusError) { host.innerHTML = rpSay(`<p class="error">${esc(trainingStatusError)}</p>`); return; }
  const m = tsModel(), courses = crCourses(m);
  if (!courses.length) {
    host.innerHTML = rpSay(`<p class="sx-empty">No classes on anyone's record yet.</p>`);
    return;
  }
  rpClass.picked = rpClass.picked.filter(c => courses.some(x => x.name === c));
  if (!host.querySelector(".rp-class-layout")) {
    host.innerHTML = `<div class="sx cab-admin ytd" style="${lit("teal")}">
      <section class="sx-hero" id="rpClassHero"></section>
      <div class="rp-class-layout">
        <section class="sx-panel rp-picker" style="${lit("slate")}">
          <header><h3>Classes</h3><span id="rpClassCount"></span></header>
          <input type="search" id="rpClassSearch" placeholder="Search classes" aria-label="Search classes" autocomplete="off">
          <div id="rpClassList" class="rp-class-list"></div>
        </section>
        <div id="rpClassReport" class="rp-class-report"></div>
      </div>
    </div>`;
  }
  $("rpClassSearch").value = rpClass.search;
  rpDrawClassList(courses);
  rpDrawClassReport();
}

function rpDrawClassList(courses = crCourses(tsModel())) {
  const list = $("rpClassList");
  if (!list) return;
  const text = rpClass.search.trim().toLowerCase();
  const found = courses.filter(c => !text || c.name.toLowerCase().includes(text));
  $("rpClassCount").textContent = `${rpClass.picked.length} of ${courses.length} picked`;
  list.innerHTML = found.map(c => `<label class="rp-class${rpClass.picked.includes(c.name) ? " on" : ""}">
      <input type="checkbox" data-rp-class="${esc(c.name)}"${rpClass.picked.includes(c.name) ? " checked" : ""}>
      <span>${esc(c.name)}</span><small title="Have ever taken it">${c.count}</small></label>`).join("")
    || `<p class="note" style="margin:8px 4px">No class matches that.</p>`;
}

function rpDrawClassReport() {
  const host = $("rpClassReport");
  if (!host) return;
  const r = rpClassModel(), k = r.picked.length;
  const years = rpYears(r.m);
  if (!years.includes(r.per.year)) years.unshift(r.per.year);
  $("rpClassHero").innerHTML = `<div class="sx-hero-text">
        <span class="sx-kicker">Reports · ${esc(r.per.label)}</span>
        <h2>Who has taken what</h2>
        <p>${k ? `${esc(r.per.range)}: ${r.pool.length} ${r.noun}${rpClass.store === "all" ? " across the company" : ` at ${esc(rpClass.store)}`}.`
          : `Tick one or more classes. You'll see who took them in ${esc(r.per.label.toLowerCase())} (${esc(r.per.range)}), and the share of ${r.noun} who did.`}</p>
      </div>
      <div class="ytd-tools">
        <button type="button" class="pdf" data-rp="class-pdf"${k ? "" : " disabled"}>${icon("doc", 15)}PDF</button>
        <button type="button" class="pdf" data-rp="class-xlsx"${k ? "" : " disabled"}>${icon("doc", 15)}Excel</button>
      </div>`;
  const controls = `<div class="cab-filters">
      <div class="chips">${[["calendar", "Calendar year"], ["fiscal", "Fiscal year"]].map(([id, label]) =>
        `<button type="button" class="chip${rpClass.kind === id ? " on" : ""}" data-rp-kind="${id}">${label}</button>`).join("")}</div>
      <select id="rpClassYear" aria-label="Year">${years.map(y => `<option value="${y}"${y === r.per.year ? " selected" : ""}>${
        rpClass.kind === "fiscal" ? `Apr ${y} – Mar ${y + 1}` : y}</option>`).join("")}</select>
      <select id="rpClassStore" aria-label="Location"><option value="all">Every location</option>${r.stores.map(s =>
        `<option${s === rpClass.store ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>
      ${jobPicksHtml("rpClass", rpClass.jobs)}
    </div>`;
  if (!k) {
    host.innerHTML = `<section class="sx-panel" style="${lit("teal")}"><header><h3>The year, and who's counted</h3></header>${controls}
      <p class="sx-empty">No class ticked yet.</p></section>`;
    return;
  }
  const people = r.noun[0].toUpperCase() + r.noun.slice(1);
  const dateCell = (d, o) => d ? `<td class="rp-ok">${esc(newsDate(d.completed))}</td>`
    : o ? `<td class="rp-outside" title="Outside ${esc(r.per.range)}, so it isn't counted">${esc(rpOutsideText(o))}</td>`
    : `<td class="lc-none">—</td>`;
  host.innerHTML = `<section class="sx-panel" style="${lit("teal")}"><header><h3>The year, and who's counted</h3></header>${controls}
      <div class="rp-picked">${r.picked.map(c => `<span class="rp-chip">${esc(c)}<button type="button" data-rp-unpick="${esc(c)}"
        aria-label="Take ${esc(c)} off the report">&times;</button></span>`).join("")}</div>
    </section>
    <div class="sx-tiles" style="--n:${k > 1 ? 4 : 3}">
      ${cabTile(people, r.pool.length, rpClass.store === "all" ? "across the company" : `at ${esc(rpClass.store)}`, { colour: "slate" })}
      ${cabTile(k > 1 ? "Took all" : "Took it", `${rpPct(r.allN, r.pool.length)}<small>%</small>`, `${r.allN} of ${r.pool.length}`, { colour: "green" })}
      ${k > 1 ? cabTile("At least one", `${rpPct(r.anyN, r.pool.length)}<small>%</small>`, `${r.anyN} of ${r.pool.length}`, { colour: "teal" }) : ""}
      ${cabTile(k > 1 ? "Took none" : "Hasn't taken it", `${rpPct(r.noneN, r.pool.length)}<small>%</small>`, `${r.noneN} of ${r.pool.length}`, { colour: "amber" })}
    </div>
    <section class="sx-panel" style="${lit("green")}">
      <header><h3>By class</h3><span>${esc(r.per.range)}</span></header>
      <div class="lc-scroll"><table class="lc-table ytd-table">
        <thead><tr><th>Class</th><th class="num">Completed</th><th class="num">Percent</th><th style="width:30%"></th>
          <th class="num" title="Completed it, but not between ${esc(r.per.range)}">Outside the year</th></tr></thead>
        <tbody>${r.perClass.map(c => `<tr><td class="lc-who"><b>${esc(c.name)}</b></td><td class="num">${c.n} of ${r.pool.length}</td>
          <td class="num">${c.pct}%</td><td><span class="rp-bar"><i style="width:${Math.min(100, c.pct)}%"></i></span></td>
          <td class="num">${c.outside || `<span class="lc-none">—</span>`}</td></tr>`).join("")}</tbody>
      </table></div>
    </section>
    <section class="sx-panel" style="${lit("slate")}">
      <header><h3>By location</h3><span>${r.byStore.length} ${r.byStore.length === 1 ? "location" : "locations"}</span></header>
      <div class="lc-scroll"><table class="lc-table ytd-table">
        <thead><tr><th>Location</th><th class="num">${esc(people)}</th>${k > 1
          ? `<th class="num">Took all</th><th class="num">Percent</th><th class="num">At least one</th><th class="num">Took none</th>`
          : `<th class="num">Took it</th><th class="num">Percent</th><th class="num">Hasn't taken it</th>`}</tr></thead>
        <tbody>${r.byStore.map(s => `<tr><td class="lc-who"><b>${esc(s.store)}</b></td><td class="num">${s.people}</td><td class="num">${s.all}</td>
          <td class="num">${rpPctText(s.all, s.people)}</td>${k > 1 ? `<td class="num">${s.any}</td>` : ""}<td class="num">${s.none}</td></tr>`).join("")}</tbody>
        <tfoot><tr><td>${rpClass.store === "all" ? "Whole company" : esc(rpClass.store)}</td><td class="num">${r.pool.length}</td>
          <td class="num">${r.allN}</td><td class="num">${rpPctText(r.allN, r.pool.length)}</td>${k > 1 ? `<td class="num">${r.anyN}</td>` : ""}<td class="num">${r.noneN}</td></tr></tfoot>
      </table></div>
    </section>
    <section class="sx-panel" style="${lit("teal")}">
    <header><h3>${esc(rpShowLabel(k, r.show))}</h3><span>${r.shown.length} of ${r.pool.length}</span></header>
    <div class="cab-filters"><div class="chips">${rpShows(k).map(([id, label]) =>
      `<button type="button" class="chip${r.show === id ? " on" : ""}" data-rp-show="${id}">${esc(label)}</button>`).join("")}</div></div>
    ${r.shown.length ? `<div class="lc-scroll"><table class="lc-table ytd-table">
      <thead><tr><th>Name</th><th>Location</th>${r.picked.map(c => `<th class="rp-classcol">${esc(c)}</th>`).join("")}${
        k > 1 ? `<th class="num">Done</th>` : ""}</tr></thead>
      <tbody>${r.shown.map(row => `<tr><td class="lc-who"><b>${esc(row.p.name)}</b><small>${esc(rpJob(row.p))}</small></td><td>${esc(row.p.store)}</td>
        ${row.done.map((d, i) => dateCell(d, row.outside[i])).join("")}${k > 1 ? `<td class="num ${row.n === k ? "rp-ok" : ""}">${row.n} of ${k}</td>` : ""}</tr>`).join("")}</tbody>
    </table></div>` : `<p class="sx-empty">${!r.pool.length ? `No ${r.noun} here.`
      : r.show === "none" ? `Every one of the ${r.pool.length} ${r.noun} took ${k === 1 ? "it" : "at least one"}.`
      : r.show === "short" ? `Every one of the ${r.pool.length} ${r.noun} took them all.`
      : r.anyN ? `Nobody took all ${k} of them.`
      : `Nobody completed ${k === 1 ? "this class" : "these classes"}
      in ${esc(r.per.label.toLowerCase())} (${esc(r.per.range)}).${(n => n ? ` ${n} ${n === 1 ? "person" : "people"} took ${k === 1 ? "it" : "them"}
      outside those dates; the By class table counts them. Try another year.` : "")(r.rows.filter(x => x.outside.some(Boolean)).length)}`}</p>`}
    </section>`;
}

function rpClassPdf() {
  const r = rpClassModel(), k = r.picked.length;
  if (!k) return;
  const wide = k > 2;
  const pdf = rpPdf({ title: "Class Report", period: r.per.label, orientation: wide ? "landscape" : "portrait" });
  const Noun = r.noun[0].toUpperCase() + r.noun.slice(1);
  pdf.note(`${r.per.range}. ${r.pool.length} ${r.noun}${rpClass.store === "all" ? " across the company" : ` at ${rpClass.store}`}. ` +
    `A class counts when it was completed inside these dates.`);
  pdf.boxes([
    [Noun.toUpperCase(), String(r.pool.length), rpClass.store === "all" ? "Whole company" : rpClass.store],
    [k > 1 ? "TOOK ALL" : "TOOK IT", rpPctText(r.allN, r.pool.length), `${r.allN} of ${r.pool.length}`],
    ...(k > 1 ? [["AT LEAST ONE", rpPctText(r.anyN, r.pool.length), `${r.anyN} of ${r.pool.length}`]] : []),
    [k > 1 ? "TOOK NONE" : "HASN'T TAKEN IT", rpPctText(r.noneN, r.pool.length), `${r.noneN} of ${r.pool.length}`]
  ]);
  pdf.section("By class");
  pdf.table([["Class", pdf.width - 270], ["Completed", 90, "r"], ["Percent", 80, "r"], ["Outside the year", 100, "r"]],
    r.perClass.map(c => [c.name, `${c.n} of ${r.pool.length}`, `${c.pct}%`, c.outside ? String(c.outside) : "-"]), { bold: 0 });
  pdf.section("By location");
  pdf.table(k > 1
      ? [["Location", pdf.width - 400], [Noun, 80, "r"], ["Took all", 80, "r"], ["Percent", 80, "r"], ["At least one", 80, "r"], ["Took none", 80, "r"]]
      : [["Location", pdf.width - 340], [Noun, 80, "r"], ["Took it", 80, "r"], ["Percent", 80, "r"], ["Hasn't taken it", 100, "r"]],
    r.byStore.map(s => [s.store, String(s.people), String(s.all), rpPctText(s.all, s.people), ...(k > 1 ? [String(s.any)] : []), String(s.none)])
      .concat([[rpClass.store === "all" ? "Whole company" : rpClass.store, String(r.pool.length), String(r.allN),
        rpPctText(r.allN, r.pool.length), ...(k > 1 ? [String(r.anyN)] : []), String(r.noneN)]]),
    { bold: 0, total: true });
  pdf.section(rpShowLabel(k, r.show), r.show === "everyone"
    ? `All ${r.pool.length} ${r.noun}, by location, with the date of each class they took in ${r.per.label.toLowerCase()}. `
    : `${r.shown.length} ${r.shown.length === 1 ? "person" : "people"} who ${rpShowSentence(r)} in ${r.per.label.toLowerCase()}, by location. ` +
    `"Earlier" or "Later" is a class they took outside the year, which isn't counted.`);
  // A column a class while they fit; past that, one column listing them.
  const fixed = [["Name", 120], ["Location", 80], ["Job", wide ? 110 : 90]];
  const left = pdf.width - fixed.reduce((t, c) => t + c[1], 0) - (k > 1 ? 44 : 0);
  const perCol = left / k;
  const listed = r.shown;
  const rowsOut = listed.map(row => [row.p.name, row.p.store, rpJob(row.p)]);
  let cols;
  if (perCol >= 74) {
    cols = fixed.concat(r.picked.map(c => [c, perCol])).concat(k > 1 ? [["Done", 44, "r"]] : []);
    listed.forEach((row, i) => rowsOut[i].push(...row.done.map((d, j) => d ? newsDate(d.completed)
      : row.outside[j] ? rpOutsideText(row.outside[j]) : "-"), ...(k > 1 ? [`${row.n}/${k}`] : [])));
  } else {
    cols = fixed.concat([["Classes", left], ["Done", 44, "r"]]);
    // What they took, with the dates, then one line of what they didn't.
    listed.forEach((row, i) => {
      const took = r.picked.map((c, j) => row.done[j] ? `${c} (${newsDate(row.done[j].completed)})` : null).filter(Boolean);
      const not = r.picked.map((c, j) => row.done[j] ? null
        : row.outside[j] ? `${c} (${row.outside[j].when.toLowerCase()}, ${newsDate(row.outside[j].completed)})` : c).filter(Boolean);
      rowsOut[i].push([...took, ...(not.length ? [`Not taken: ${not.join(", ")}`] : [])].join("\n"), `${row.n}/${k}`);
    });
  }
  // A date is green; "Done" only when every class is.
  pdf.table(cols, rowsOut, { bold: 0, headSize: 7, color: (row, i) => i < 3 ? null
    : i === cols.length - 1 && k > 1 ? (row[i] === `${k}/${k}` ? "ok" : null)
    : /^(Earlier|Later) /.test(row[i]) ? "muted"
    : row[i] !== "-" && !/Not taken/.test(row[i]) ? "ok" : null });
  pdf.save(`Class Report ${r.per.label}${rpClass.store === "all" ? "" : ` ${rpClass.store}`}.pdf`);
}

function rpClassXlsx() {
  const r = rpClassModel(), k = r.picked.length;
  if (!k) return;
  const Noun = r.noun[0].toUpperCase() + r.noun.slice(1);
  const head = [[`Class Report · ${r.per.label}`], [`${companyLegal()} · ${r.per.range} · ${rpClass.store === "all" ? "Whole company" : rpClass.store} · ${rpStamp()}`],
    [`${r.pool.length} ${r.noun}. A class counts when it was completed inside these dates.`], []];
  rpXlsx(`Class Report ${r.per.label}${rpClass.store === "all" ? "" : ` ${rpClass.store}`}.xlsx`, [
    { name: "By class", widths: [44, 12, 10, 10, 16], rows: head.concat([["Class", "Completed", Noun, "Percent", "Outside the year"],
      ...r.perClass.map(c => [c.name, c.n, r.pool.length, c.pct, c.outside]),
      [], [k > 1 ? "Took all" : "Took it", r.allN, r.pool.length, rpPct(r.allN, r.pool.length)],
      ...(k > 1 ? [["Took at least one", r.anyN, r.pool.length, rpPct(r.anyN, r.pool.length)]] : []),
      [k > 1 ? "Took none" : "Hasn't taken it", r.noneN, r.pool.length, rpPct(r.noneN, r.pool.length)]]) },
    { name: "By location", widths: [22, 12, 10, 10, ...(k > 1 ? [13] : []), 14, ...r.picked.map(() => 14)],
      rows: head.concat([["Location", Noun, k > 1 ? "Took all" : "Took it", "Percent", ...(k > 1 ? ["At least one"] : []),
        k > 1 ? "Took none" : "Hasn't taken it", ...r.picked],
        ...r.byStore.map(s => [s.store, s.people, s.all, rpPct(s.all, s.people), ...(k > 1 ? [s.any] : []), s.none, ...s.perClass]),
        [rpClass.store === "all" ? "Whole company" : rpClass.store, r.pool.length, r.allN, rpPct(r.allN, r.pool.length),
          ...(k > 1 ? [r.anyN] : []), r.noneN, ...r.perClass.map(c => c.n)]]) },
    // Everyone, whichever list is showing, so it can be sorted and filtered there.
    { name: "People", widths: [24, 16, 28, 20, ...r.picked.map(() => 16), ...(k > 1 ? [8] : [])],
      rows: head.concat([["Name", "Location", "Job", k === 1 ? "Took it" : "Took", ...r.picked, ...(k > 1 ? ["Done"] : [])],
        ...r.rows.map(row => [row.p.name, row.p.store, rpJob(row.p),
          k === 1 ? (row.n ? "Yes" : "No") : row.n === k ? "All" : row.n ? "Some" : "None",
          ...row.done.map((d, j) => d ? dateOnly(d.completed) : row.outside[j] ? rpOutsideText(row.outside[j]) : ""),
          ...(k > 1 ? [row.n] : [])])]) }
  ]);
}

// ---- In-Person Training ------------------------------------------------------------------
//
// Every class completed here in a calendar year, to today in this one, for the
// whole company or one location: the hours, the share of people who took one,
// the average for everyone and for each kind of job (Admin → People → Jobs),
// month by month, location by location and class by class. Nothing to set up.
// Since training moved here every class is completed here, so a class on
// someone's record counts when it was graded on the Class Schedule (0124) or
// given by hand (0121); the classes UKG used to report aren't counted, nor is
// an online course's credit (0197), which nobody sat in a room for. Its
// hours are the credit's own, else its catalog course's, else none, which the
// report says. The averages count everyone, someone with no class as 0 hours.

let rpYtd = { year: null, store: "all" };
const RP_YTD_FROM = { class: "Class Schedule", hand: "Given by hand" };
const RP_YTD_KINDS = ["technician", "parts", "sales"];
const rpYtdKind = (id) => JOB_KINDS.find(k => k.id === id) || JOB_KINDS[JOB_KINDS.length - 1];
const rpYtdMonth = (i) => new Date(2000, i, 1).toLocaleDateString("en-US", { month: "short" });
const rpYtdAvg = (x) => x === null ? "—" : fmtHours(x);

// January 1 to today this year; the whole of any year before.
function rpYtdPeriod() {
  const thisYear = new Date().getFullYear(), year = Number(rpYtd.year) || thisYear;
  const toDate = year === thisYear, end = toDate ? todayISO() : `${year}-12-31`;
  const through = newsDate(end).replace(/,? \d{4}$/, "");
  return { year, start: `${year}-01-01`, end, toDate, through, kicker: toDate ? "Year to date" : "Full year",
    range: `Jan 1 – ${through}, ${year}` };
}

// Every year a class was completed here in, to this one, none skipped.
function rpYtdYears(m) {
  const now = new Date().getFullYear();
  const here = m.people.flatMap(p => (p.classes || []).filter(c => c.source === "manual").map(c => Number(String(c.completed).slice(0, 4))));
  const first = Math.min(now, ...here.filter(y => y > 1990 && y <= now));
  const out = [];
  for (let y = now; y >= first; y--) out.push(y);
  return out;
}

// The Course Catalog's courses by their titles, which is what a record
// carries them under.
function rpYtdCatalog() {
  const by = new Map();
  (allCourses || []).forEach(c => {
    const k = craneCourseKey(c.title);
    if (k && !by.has(k)) by.set(k, c);
  });
  return by;
}

// One class on a record: completed here or not, how, and its hours.
function rpYtdClass(c, by) {
  const name = tsText(c.course);
  const course = by.get(craneCourseKey(name)) || null;
  const from = c.source === "manual" && c.kind !== "online" ? (c.kind === "class" ? "class" : "hand") : null;
  const own = Number(c.hours) || 0, listed = course ? Number(course.training_hours) || 0 : 0;
  return { name, course, from, hours: own > 0 ? own : listed,
    hoursFrom: own > 0 ? "The record" : listed > 0 ? "Course Catalog" : "None",
    group: course ? `c:${course.id}` : `n:${craneCourseKey(name)}`, label: course ? course.title : name };
}

// The classes each of `pool` completed here from `start` to `end`, a class
// once a day (given twice the same day, it counts once, with the hours of
// whichever has them).
function rpYtdTake(pool, start, end, by) {
  const taken = [];
  pool.forEach(p => {
    const seen = new Map();
    (p.classes || []).forEach(c => {
      const day = String(c.completed || "").slice(0, 10);
      if (!day || day < start || day > end) return;
      const x = rpYtdClass(c, by);
      if (!x.from) return;
      const key = `${x.group}|${day}`, was = seen.get(key);
      if (was && was.hours >= x.hours) return;
      const row = { p, day, ...x };
      if (was) taken[taken.indexOf(was)] = row; else taken.push(row);
      seen.set(key, row);
    });
  });
  return { taken };
}

function rpYtdModel() {
  const m = tsModel(), per = rpYtdPeriod(), by = rpYtdCatalog();
  const stores = [...new Set(m.people.map(p => p.store))].sort(rpStoreOrder);
  if (rpYtd.store !== "all" && !stores.includes(rpYtd.store)) rpYtd.store = "all";
  const one = rpYtd.store !== "all", here = one ? rpYtd.store : "Whole company";
  const pool = m.people.filter(p => !one || p.store === rpYtd.store).sort(rpByPlace);
  const { taken } = rpYtdTake(pool, per.start, per.end, by);
  // The same dates a year before, for the hours tile.
  const before = rpYtdTake(pool, `${per.year - 1}-01-01`, `${per.year - 1}${per.end.slice(4)}`, by).taken;
  // Each record's kind of job, as the database marked it (0180).
  const kindOf = jobKindOf;
  const mine = new Map();
  taken.forEach(t => { if (!mine.has(t.p.key)) mine.set(t.p.key, []); mine.get(t.p.key).push(t); });
  const hoursOf = (p) => (mine.get(p.key) || []).reduce((s, t) => s + t.hours, 0);
  const sum = (list) => list.reduce((s, p) => s + hoursOf(p), 0);
  const avg = (list) => list.length ? sum(list) / list.length : null;
  const line = (store, list) => {
    const trained = list.filter(p => mine.has(p.key)).length;
    const kinds = Object.fromEntries(RP_YTD_KINDS.map(k => {
      const of = list.filter(p => kindOf(p) === k);
      return [k, { n: of.length, hours: sum(of), avg: avg(of), trained: of.filter(p => mine.has(p.key)).length }];
    }));
    return { store, people: list.length, trained, pct: rpPct(trained, list.length), hours: sum(list), avg: avg(list), kinds,
      classes: list.reduce((s, p) => s + (mine.get(p.key) || []).length, 0) };
  };
  const byStore = stores.filter(s => !one || s === rpYtd.store).map(s => line(s, pool.filter(p => p.store === s)));
  const all = line(here, pool);
  const lastMonth = per.toDate ? Number(per.end.slice(5, 7)) - 1 : 11;
  const months = Array.from({ length: 12 }, (_, i) => ({ i, label: rpYtdMonth(i), hours: 0, classes: 0, later: i > lastMonth }));
  taken.forEach(t => { const mo = months[Number(t.day.slice(5, 7)) - 1]; mo.hours += t.hours; mo.classes += 1; });
  const courses = [...taken.reduce((map, t) => {
    const c = map.get(t.group) || { label: t.label, from: new Set(), done: 0, people: new Set(), each: new Set(), hours: 0, last: "", none: 0 };
    c.from.add(t.from); c.done += 1; c.people.add(t.p.key); c.each.add(t.hours); c.hours += t.hours;
    if (t.day > c.last) c.last = t.day;
    if (!t.hours) c.none += 1;
    return map.set(t.group, c);
  }, new Map()).values()].sort((a, b) => b.hours - a.hours || b.done - a.done || a.label.localeCompare(b.label));
  const people = pool.map(p => ({ p, kind: kindOf(p), list: (mine.get(p.key) || []).sort((a, b) => a.day.localeCompare(b.day)), hours: hoursOf(p) }));
  return { m, per, one, here, stores, pool, taken, all, byStore, months, courses, people,
    noHours: taken.filter(t => !t.hours).length, before: before.reduce((s, t) => s + t.hours, 0) };
}

// "4", "4–8", or "None" for a class with no hours on the record or in the catalog.
function rpYtdEach(c) {
  const each = [...c.each].sort((a, b) => a - b);
  return each.length === 1 ? (each[0] ? fmtHours(each[0]) : "None") : `${fmtHours(each[0])}–${fmtHours(each[each.length - 1])}`;
}
const rpYtdFromText = (c) => [...c.from].map(f => RP_YTD_FROM[f]).join(", ");
// "Average per technician" tile's words, or that nobody's job counts as one.
const rpYtdKindSub = (k, g) => !g.n ? `Nobody's job counts as ${k === "technician" ? "a technician" : k}`
  : `${k === "technician" ? `${g.n} ${g.n === 1 ? "technician" : "technicians"}` : `${g.n} in ${k}`} · ${g.trained} took a class`;
const RP_YTD_TILE = { technician: "Per technician", parts: "Per parts person", sales: "Per salesperson" };

// The year's tiles, for the page and the PDF alike.
function rpYtdTiles(r) {
  const a = r.all, per = r.per;
  const last = `${per.year - 1}: ${fmtHours(r.before)}${per.toDate ? ` by ${per.through}` : ""}`;
  return [
    { label: "In-person hours", value: fmtHours(a.hours), unit: "hrs", sub: `${a.classes} ${a.classes === 1 ? "class" : "classes"} · ${last}`, colour: "ember" },
    { label: "People trained", value: `${a.pct}`, unit: "%", sub: `${a.trained} of ${a.people} took a class`, colour: "green" },
    { label: "Per person", value: rpYtdAvg(a.avg), unit: a.avg === null ? "" : "hrs", sub: `Everyone, ${a.people} ${a.people === 1 ? "person" : "people"}`, colour: "slate" },
    ...RP_YTD_KINDS.map(k => ({ label: RP_YTD_TILE[k], value: rpYtdAvg(a.kinds[k].avg), unit: a.kinds[k].avg === null ? "" : "hrs",
      sub: rpYtdKindSub(k, a.kinds[k]), colour: rpYtdKind(k).colour }))
  ];
}

function renderRpYtd() {
  const host = $("rpYtd");
  if (!host) return;
  if (trainingStatusError) { host.innerHTML = rpSay(`<p class="error">${esc(trainingStatusError)}</p>`); return; }
  const r = rpYtdModel(), a = r.all, per = r.per;
  const years = rpYtdYears(r.m);
  const top = Math.max(1, ...r.months.map(x => x.hours));
  const cell = (x) => x === null ? `<td class="num lc-none">—</td>` : `<td class="num">${fmtHours(x)}</td>`;
  const storeRow = (s, tag = "td") => `<tr><${tag} class="lc-who"><b>${esc(s.store)}</b></${tag}><td class="num">${s.people}</td>
    <td class="num">${s.trained}</td><td class="num">${s.pct}%</td><td class="num">${s.classes}</td><td class="num"><b>${fmtHours(s.hours)}</b></td>
    ${cell(s.avg)}${RP_YTD_KINDS.map(k => cell(s.kinds[k].avg)).join("")}</tr>`;
  host.innerHTML = `<div class="sx cab-admin ytd" style="${lit("teal")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">${esc(per.kicker)} · ${esc(per.range)}</span>
        <h2>In-person training ${per.year}</h2>
        <p>Every class completed ${per.toDate ? "so far this year" : `in ${per.year}`}${r.one ? ` at ${esc(r.here)}` : ""}:
          classes graded on the Class Schedule and credit given by hand. Hours are the record's, else the Course Catalog's.</p>
      </div>
      <div class="ytd-tools">
        <select id="rpYtdYear" aria-label="Year">${years.map(y => `<option value="${y}"${y === per.year ? " selected" : ""}>${
          y === years[0] ? `${y} to date` : y}</option>`).join("")}</select>
        <select id="rpYtdStore" aria-label="Location"><option value="all">Whole company</option>${r.stores.map(s =>
          `<option${s === rpYtd.store ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>
        <button type="button" class="pdf" data-rp="ytd-pdf">${icon("doc", 15)}PDF</button>
        <button type="button" class="pdf" data-rp="ytd-xlsx">${icon("doc", 15)}Excel</button>
      </div>
    </section>
    <div class="sx-tiles six">${rpYtdTiles(r).map(t => cabTile(t.label,
      `${esc(t.value)}${t.unit ? `<small>${esc(t.unit)}</small>` : ""}`, esc(t.sub), { colour: t.colour, data: 'data-sx-go=""' })).join("")}</div>
    <section class="sx-panel" style="${lit("ember")}">
      <header><h3>Hours by month</h3><span>${esc(per.range)}</span></header>
      <div class="sx-chart ytd-chart" role="img" aria-label="In-person hours by month">${r.months.map(x =>
        `<div class="sx-col${x.later ? " later" : ""}" title="${esc(rpYtdMonth(x.i))} ${per.year}: ${x.later ? "still to come"
          : `${fmtHours(x.hours)} hours, ${x.classes} ${x.classes === 1 ? "class" : "classes"}`}">
          <span class="sx-val">${x.hours ? fmtHours(x.hours) : ""}</span>
          <span class="sx-stack" style="height:${x.hours ? Math.max(2, Math.round(x.hours / top * 78)) : 0}%"><i style="flex:1"></i></span>
          <small>${esc(x.label)}</small></div>`).join("")}</div>
    </section>
    ${r.one ? rpYtdPeopleHtml(r) : `<section class="sx-panel" style="${lit("slate")}">
      <header><h3>By location</h3><span>${r.byStore.length} locations · averages count everyone, 0 for no class</span></header>
      <div class="lc-scroll"><table class="lc-table ytd-table">
        <thead><tr><th>Location</th><th class="num">People</th><th class="num">Trained</th><th class="num">Percent</th>
          <th class="num">Classes</th><th class="num">Hours</th><th class="num">Per person</th><th class="num">Per tech</th>
          <th class="num">Per parts</th><th class="num">Per sales</th></tr></thead>
        <tbody>${r.byStore.map(s => storeRow(s)).join("")}</tbody>
        <tfoot>${storeRow(a)}</tfoot>
      </table></div>
    </section>`}
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>In-person classes</h3><span>${r.courses.length} ${r.courses.length === 1 ? "class" : "classes"} · ${a.classes} completed</span></header>
      ${r.courses.length ? `<div class="lc-scroll"><table class="lc-table ytd-table">
        <thead><tr><th>Class</th><th>From</th><th class="num">Completed</th><th class="num">People</th><th class="num">Hours each</th>
          <th class="num">Total hours</th><th>Last</th></tr></thead>
        <tbody>${r.courses.map(c => `<tr><td class="lc-who"><b>${esc(c.label)}</b></td><td><small>${esc(rpYtdFromText(c))}</small></td>
          <td class="num">${c.done}</td><td class="num">${c.people.size}</td>
          <td class="num${c.none ? " lc-warn" : ""}"${c.none ? ` title="No hours on the record or in the Course Catalog"` : ""}>${esc(rpYtdEach(c))}</td>
          <td class="num"><b>${fmtHours(c.hours)}</b></td><td>${esc(newsDate(c.last))}</td></tr>`).join("")}</tbody>
      </table></div>` : `<p class="sx-empty">No in-person class completed ${r.one ? `at ${esc(r.here)} ` : ""}between ${esc(per.range)}.</p>`}
      ${r.noHours ? `<p class="sx-sub ytd-warn">${r.noHours} ${r.noHours === 1 ? "completion has" : "completions have"} no hours, on the record
        or in the Course Catalog, and ${r.noHours === 1 ? "counts" : "count"} as 0. Give the course its hours in the Course Catalog and they count.</p>` : ""}
    </section>
  </div>`;
}

// A location's people, in place of the locations, with what they took.
function rpYtdPeopleHtml(r) {
  return `<section class="sx-panel" style="${lit("slate")}">
    <header><h3>People at ${esc(r.here)}</h3><span>${r.all.trained} of ${r.all.people} took a class</span></header>
    <div class="lc-scroll"><table class="lc-table ytd-table">
      <thead><tr><th>Name</th><th>Counts as</th><th>In-person classes</th><th class="num">Hours</th></tr></thead>
      <tbody>${r.people.map(x => `<tr><td class="lc-who"><b>${esc(x.p.name)}</b><small>${esc(rpJob(x.p) || "No job")}</small></td>
        <td><small>${esc(rpYtdKind(x.kind).label)}</small></td>
        <td class="ytd-took">${x.list.map(t => `<span>${esc(t.label)} <small>${esc(newsDate(t.day).replace(/,? \d{4}$/, ""))}</small></span>`).join("")
          || `<span class="lc-none">—</span>`}</td>
        <td class="num"><b>${fmtHours(x.hours)}</b></td></tr>`).join("")}</tbody>
      <tfoot><tr><td class="lc-who"><b>${esc(r.here)}</b></td><td></td><td>${r.all.classes} ${r.all.classes === 1 ? "class" : "classes"}</td>
        <td class="num"><b>${fmtHours(r.all.hours)}</b></td></tr></tfoot>
    </table></div>
  </section>`;
}

function rpYtdPdf() {
  const r = rpYtdModel(), a = r.all, per = r.per;
  const pdf = rpCabPdf({ title: "In-Person Training", period: String(per.year), range: `${per.kicker} · ${per.range} · ${r.here}` });
  pdf.tiles(rpYtdTiles(r));
  pdf.chart("Hours by month", r.months.map(x => ({ label: x.label, value: x.hours, text: x.hours ? fmtHours(x.hours) : "", dim: x.later })));
  const avg = (x) => x === null ? "-" : fmtHours(x);
  if (r.one) {
    pdf.section(`People at ${r.here}`, `${a.trained} of ${a.people} took an in-person class. Each class with the day it was completed.`, "slate");
    pdf.table([["Name", 120], ["Job", 118], ["Counts as", 62], ["In-person classes", pdf.width - 346], ["Hours", 46, "r"]],
      r.people.map(x => [x.p.name, rpJob(x.p), rpYtdKind(x.kind).label,
        x.list.map(t => `${t.label} (${newsDate(t.day).replace(/,? \d{4}$/, "")})`).join("\n") || "-", fmtHours(x.hours)])
        .concat([[r.here, "", "", `${a.classes} ${a.classes === 1 ? "class" : "classes"}`, fmtHours(a.hours)]]),
      { bold: 0, total: true, color: (row, i) => i === 3 && row[3] === "-" ? "muted" : null });
  } else {
    pdf.section("By location", "Averages count everyone at the location, someone with no in-person class as 0 hours.", "slate");
    pdf.table([["Location", pdf.width - 420], ["People", 42, "r"], ["Trained", 44, "r"], ["Percent", 46, "r"], ["Classes", 44, "r"],
      ["Hours", 48, "r"], ["Per person", 49, "r"], ["Per tech", 49, "r"], ["Per parts", 49, "r"], ["Per sales", 49, "r"]],
      r.byStore.concat([a]).map(s => [s.store, String(s.people), String(s.trained), `${s.pct}%`, String(s.classes), fmtHours(s.hours),
        avg(s.avg), ...RP_YTD_KINDS.map(k => avg(s.kinds[k].avg))]),
      { bold: 0, total: true, color: (row, i) => i > 5 && row[i] === "-" ? "muted" : null });
  }
  pdf.section("In-person classes", `${r.courses.length} ${r.courses.length === 1 ? "class" : "classes"}, ${a.classes} completed, the most hours first.` +
    (r.noHours ? ` ${r.noHours} ${r.noHours === 1 ? "completion has" : "completions have"} no hours on the record or in the Course Catalog and count as 0.` : ""), "teal");
  pdf.table([["Class", pdf.width - 330], ["From", 84], ["Completed", 60, "r"], ["People", 42, "r"], ["Hours each", 46, "r"],
    ["Total hours", 46, "r"], ["Last", 52]],
    r.courses.map(c => [c.label, rpYtdFromText(c), String(c.done), String(c.people.size), rpYtdEach(c), fmtHours(c.hours),
      newsDate(c.last).replace(/,? \d{4}$/, "")]),
    { bold: 0, empty: `No in-person class was completed ${per.range}.`, color: (row, i) => i === 4 && row[4] === "None" ? "warn" : null });
  pdf.note("Counted: a class graded on the Class Schedule, or credit given by hand. Hours are the record's, else the Course Catalog's.");
  pdf.save(`In-Person Training ${per.year}${r.one ? ` ${r.here}` : ""}.pdf`);
}

function rpYtdXlsx() {
  const r = rpYtdModel(), a = r.all, per = r.per;
  const num = (x) => x === null ? "" : Number(fmtHours(x));
  const head = [[`In-Person Training ${per.year}`], [`${companyLegal()} · ${per.kicker} · ${per.range} · ${r.here} · ${rpStamp()}`],
    ["Classes completed here in these dates: graded on the Class Schedule or given by hand. The averages count everyone, someone with no class as 0 hours."], []];
  const store = (s) => [s.store, s.people, s.trained, s.pct, s.classes, num(s.hours), num(s.avg), ...RP_YTD_KINDS.map(k => num(s.kinds[k].avg))];
  rpXlsx(`In-Person Training ${per.year}${r.one ? ` ${r.here}` : ""}.xlsx`, [
    { name: "By location", widths: [22, 9, 9, 9, 9, 10, 11, 14, 16, 15], rows: head.concat([
      ["Location", "People", "Trained", "Percent", "Classes", "Hours", "Per person", "Per technician", "Per parts person", "Per salesperson"],
      ...r.byStore.map(store), ...(r.one ? [] : [store(a)])]) },
    { name: "Classes", widths: [44, 30, 11, 9, 11, 12, 14], rows: head.concat([
      ["Class", "From", "Completed", "People", "Hours each", "Total hours", "Last completed"],
      ...r.courses.map(c => [c.label, rpYtdFromText(c), c.done, c.people.size, c.each.size === 1 ? num([...c.each][0]) : rpYtdEach(c),
        num(c.hours), dateOnly(c.last)])]) },
    { name: "People", widths: [24, 16, 28, 14, 9, 9], rows: head.concat([
      ["Name", "Location", "Job", "Counts as", "Classes", "Hours"],
      ...r.people.map(x => [x.p.name, x.p.store, rpJob(x.p), rpYtdKind(x.kind).label, x.list.length, num(x.hours)])]) },
    { name: "Completions", widths: [24, 16, 40, 14, 8, 16, 16], rows: head.concat([
      ["Name", "Location", "Class", "Completed", "Hours", "Hours from", "From"],
      ...r.taken.slice().sort((x, y) => rpByPlace(x.p, y.p) || x.day.localeCompare(y.day))
        .map(t => [t.p.name, t.p.store, t.label, dateOnly(t.day), num(t.hours), t.hoursFrom, RP_YTD_FROM[t.from]])]) }
  ]);
}

// ---- Year-End Outlook --------------------------------------------------------------------
//
// A year's training hours for the whole company or one location: what's been
// completed here (counted as In-Person Training counts it), what people are
// registered for in classes still to come, and where each kind of job's
// average ends the year if everyone completes what they're registered for.
// A registration counts while its class is on the schedule (not a draft or
// cancelled), not completed yet and ending in the year, for a seat (not the
// waitlist), and not marked a no-show or not passed. Its hours are the
// class's, else its catalog course's, as completing the class gives. The
// averages count everyone, someone with nothing as 0 hours. The registrations
// are those loaded with the Class Schedule (class-registration.js).

let rpOut = { year: null, store: "all" };
const RP_OUT_KINDS = [...RP_YTD_KINDS, "everyone"];
const rpOutKind = (k) => k === "everyone" ? { id: k, label: "Everyone", plural: "Everyone", colour: "slate" } : rpYtdKind(k);
const RP_OUT_TILE = { ...RP_YTD_TILE, everyone: "Per person" };
const rpOutShort = (ymd) => newsDate(ymd).replace(/,? \d{4}$/, "");
// "Jan 14" or "Jan 14 – 16".
const rpOutDays = (c) => c.ends_on && c.ends_on !== c.starts_on ? `${rpOutShort(c.starts_on)} – ${rpOutShort(c.ends_on)}` : rpOutShort(c.starts_on);

// Next year (or the last year a class is on the schedule for), this one, and
// every year back to the first a class was completed here.
function rpOutYears(m) {
  const now = new Date().getFullYear();
  const later = scClasses.filter(c => c.status === "scheduled" && !c.completed_at)
    .map(c => Number(String(c.ends_on || "").slice(0, 4))).filter(y => y > now && y <= now + 3);
  const last = Math.max(now + 1, ...later), first = rpYtdYears(m).slice(-1)[0];
  const out = [];
  for (let y = last; y >= first; y--) out.push(y);
  return out;
}

// Every seat still to come in the year, with its hours.
function rpOutSeats(year) {
  const catalog = new Map((allCourses || []).map(c => [c.id, c]));
  const classes = new Map(scClasses.filter(c => c.status === "scheduled" && !c.completed_at
    && String(c.ends_on || "").slice(0, 4) === String(year)).map(c => [c.id, c]));
  return crRegs.filter(r => r.status === "registered" && classes.has(r.class_id) && r.attendance !== "no_show" && r.result !== "not_passed")
    .map(r => {
      const c = classes.get(r.class_id), course = c.course_id ? catalog.get(c.course_id) : null;
      const own = Number(c.training_hours) || 0, listed = course ? Number(course.training_hours) || 0 : 0;
      return { key: r.person_key, c, label: c.title, hours: own > 0 ? own : listed };
    });
}

function rpOutModel() {
  const m = tsModel(), now = new Date().getFullYear(), year = Number(rpOut.year) || now, by = rpYtdCatalog();
  const stores = [...new Set(m.people.map(p => p.store))].sort(rpStoreOrder);
  if (rpOut.store !== "all" && !stores.includes(rpOut.store)) rpOut.store = "all";
  const one = rpOut.store !== "all", here = one ? rpOut.store : "Whole company";
  const pool = m.people.filter(p => !one || p.store === rpOut.store).sort(rpByPlace);
  const keys = new Set(pool.map(p => p.key)), known = new Set(m.people.map(p => p.key));
  const { taken } = rpYtdTake(pool, `${year}-01-01`, `${year}-12-31`, by);
  const all = rpOutSeats(year), seats = all.filter(x => keys.has(x.key));
  const listOf = (rows, key) => rows.reduce((map, x) => map.set(key(x), (map.get(key(x)) || []).concat([x])), new Map());
  const doneOf = listOf(taken, t => t.p.key), seatsOf = listOf(seats, x => x.key);
  const add = (list) => (list || []).reduce((s, x) => s + x.hours, 0);
  const people = pool.map(p => {
    const done = add(doneOf.get(p.key)), coming = add(seatsOf.get(p.key));
    return { p, kind: jobKindOf(p), done, coming, end: done + coming,
      took: (doneOf.get(p.key) || []).slice().sort((a, b) => a.day.localeCompare(b.day)),
      seats: (seatsOf.get(p.key) || []).slice().sort((a, b) => a.c.starts_on.localeCompare(b.c.starts_on) || a.label.localeCompare(b.label)) };
  });
  const group = (list) => {
    const n = list.length, sum = (f) => list.reduce((s, x) => s + x[f], 0);
    return { n, done: sum("done"), coming: sum("coming"), end: sum("end"),
      avgDone: n ? sum("done") / n : null, avgComing: n ? sum("coming") / n : null, avgEnd: n ? sum("end") / n : null,
      trained: list.filter(x => x.took.length).length, registered: list.filter(x => x.seats.length).length };
  };
  const line = (store, list) => ({ store, ...group(list),
    kinds: Object.fromEntries(RP_OUT_KINDS.map(k => [k, group(k === "everyone" ? list : list.filter(x => x.kind === k))])) });
  const months = Array.from({ length: 12 }, (_, i) => ({ i, label: rpYtdMonth(i), done: 0, coming: 0 }));
  taken.forEach(t => { months[Number(t.day.slice(5, 7)) - 1].done += t.hours; });
  // A class's credit is completed on its last day.
  seats.forEach(x => { months[Number(x.c.ends_on.slice(5, 7)) - 1].coming += x.hours; });
  const classes = [...seats.reduce((map, x) => {
    const c = map.get(x.c.id) || { c: x.c, label: x.label, each: x.hours, seats: 0, hours: 0 };
    c.seats += 1; c.hours += x.hours;
    return map.set(x.c.id, c);
  }, new Map()).values()].sort((a, b) => a.c.starts_on.localeCompare(b.c.starts_on) || a.label.localeCompare(b.label));
  return { m, year, when: year < now ? "past" : year > now ? "next" : "now", one, here, stores, people, taken, seats, classes, months,
    all: line(here, people), byStore: stores.filter(s => !one || s === rpOut.store).map(s => line(s, people.filter(x => x.p.store === s))),
    // Seats for someone not on Training Status, who has no job to count under.
    unknown: one ? 0 : all.filter(x => !known.has(x.key)).length,
    noHours: classes.filter(c => !c.each).length };
}

const rpOutRange = (r) => `Jan 1 – Dec 31, ${r.year}`;
const rpOutKicker = (r) => r.when === "now" ? `As of ${rpOutShort(todayISO())}` : r.when === "next" ? "Next year" : "Full year";
// The hero's words, for the page and the PDF's note alike.
function rpOutAbout(r) {
  const at = r.one ? ` at ${r.here}` : "";
  return r.when === "next"
    ? `${r.year} hasn't begun: the hours people${at} are registered for in its classes so far, and where each job's average ends the year if they're all completed.`
    : r.when === "past"
      ? `How ${r.year} ended${at}: the hours completed here, and any class that's still to be completed. Averages count everyone, someone with no training as 0 hours.`
      : `The hours completed here in ${r.year}${at}, and the hours people are registered for in classes still to come: if everyone completes what they're registered for, each job's average ends the year where it says. Averages count everyone, someone with no training as 0 hours.`;
}

// The six tiles: the hours done and to come, then each job's average at year end.
function rpOutTiles(r) {
  const a = r.all, n = (x, one, many) => `${x} ${x === 1 ? one : many}`;
  return [
    { label: "Completed", value: fmtHours(a.done), unit: "hrs", colour: "green",
      sub: `${n(r.taken.length, "class", "classes")} · ${a.trained} of ${n(a.n, "person", "people")}` },
    { label: "Registered", value: fmtHours(a.coming), unit: "hrs", colour: "amber",
      sub: `${n(r.seats.length, "seat", "seats")} in ${n(r.classes.length, "class", "classes")}` },
    ...RP_OUT_KINDS.map(k => {
      const g = a.kinds[k];
      return { label: `${RP_OUT_TILE[k]}, year end`, value: rpYtdAvg(g.avgEnd), unit: g.avgEnd === null ? "" : "hrs", colour: rpOutKind(k).colour,
        sub: !g.n ? (k === "everyone" ? "Nobody here" : `Nobody's job counts as ${k === "technician" ? "a technician" : k}`)
          : `${fmtHours(g.avgDone)} now + ${fmtHours(g.avgComing)} registered` };
    })
  ];
}

function renderRpOut() {
  const host = $("rpOut");
  if (!host) return;
  if (trainingStatusError) { host.innerHTML = rpSay(`<p class="error">${esc(trainingStatusError)}</p>`); return; }
  const r = rpOutModel(), a = r.all, years = rpOutYears(r.m), now = new Date().getFullYear();
  const top = Math.max(1, ...RP_OUT_KINDS.map(k => a.kinds[k].avgEnd || 0));
  const width = (x) => `${Math.max(0, Math.min(100, x / top * 100)).toFixed(2)}%`;
  const monthTop = Math.max(1, ...r.months.map(x => x.done + x.coming));
  const pair = (g) => `<td class="num">${rpYtdAvg(g.avgDone)}</td><td class="num"><b>${rpYtdAvg(g.avgEnd)}</b></td>`;
  const storeRow = (s, tag = "td") => `<tr><${tag} class="lc-who"><b>${esc(s.store)}</b></${tag}><td class="num">${s.n}</td>
    ${RP_OUT_KINDS.map(k => pair(s.kinds[k])).join("")}</tr>`;
  host.innerHTML = `<div class="sx cab-admin ytd out" style="${lit("amber")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">${esc(rpOutKicker(r))} · ${esc(rpOutRange(r))}</span>
        <h2>Year-end outlook ${r.year}</h2>
        <p>${esc(rpOutAbout(r))}</p>
      </div>
      <div class="ytd-tools">
        <select id="rpOutYear" aria-label="Year">${years.map(y => `<option value="${y}"${y === r.year ? " selected" : ""}>${
          y === now ? `${y}, this year` : y}</option>`).join("")}</select>
        <select id="rpOutStore" aria-label="Location"><option value="all">Whole company</option>${r.stores.map(s =>
          `<option${s === rpOut.store ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>
        <button type="button" class="pdf" data-rp="out-pdf">${icon("doc", 15)}PDF</button>
        <button type="button" class="pdf" data-rp="out-xlsx">${icon("doc", 15)}Excel</button>
      </div>
    </section>
    <div class="sx-tiles six">${rpOutTiles(r).map(t => cabTile(t.label,
      `${esc(t.value)}${t.unit ? `<small>${esc(t.unit)}</small>` : ""}`, esc(t.sub), { colour: t.colour, data: 'data-sx-go=""' })).join("")}</div>
    <section class="sx-panel" style="${lit("slate")}">
      <header><h3>Average hours by job</h3><span>Completed now, then registered: where the year ends</span></header>
      <div class="out-rows">${RP_OUT_KINDS.map(k => {
        const g = a.kinds[k], kind = rpOutKind(k);
        return `<div class="out-row" style="${lit(kind.colour)}">
          <span class="out-who"><b>${esc(kind.plural)}</b><small>${g.n} ${g.n === 1 ? "person" : "people"} · ${g.registered} registered</small></span>
          <span class="out-bar" role="img" aria-label="${esc(kind.plural)}: ${rpYtdAvg(g.avgDone)} hours now, ${rpYtdAvg(g.avgEnd)} at year end">
            <i class="out-done" style="width:${width(g.avgDone || 0)}"></i><i class="out-coming" style="width:${width(g.avgComing || 0)}"></i></span>
          <span class="out-nums"><b>${rpYtdAvg(g.avgEnd)}</b>${g.avgEnd === null ? "" : "<small>hrs</small>"}
            <small class="out-split">${g.avgEnd === null ? "Nobody" : `${fmtHours(g.avgDone)} + ${fmtHours(g.avgComing)}`}</small></span>
        </div>`;
      }).join("")}</div>
      <div class="sx-legend"><span><i class="out-done"></i>Completed</span><span><i class="out-coming"></i>Registered</span></div>
    </section>
    <section class="sx-panel" style="${lit("green")}">
      <header><h3>Hours by month</h3><span>${esc(rpOutRange(r))} · a class counts in the month it ends</span></header>
      <div class="sx-chart ytd-chart" role="img" aria-label="Hours by month, completed and registered">${r.months.map(x =>
        `<div class="sx-col" title="${esc(rpYtdMonth(x.i))} ${r.year}: ${fmtHours(x.done)} hours completed${x.coming ? `, ${fmtHours(x.coming)} registered` : ""}">
          <span class="sx-val">${x.done + x.coming ? fmtHours(x.done + x.coming) : ""}</span>
          <span class="sx-stack" style="height:${x.done + x.coming ? Math.max(2, Math.round((x.done + x.coming) / monthTop * 78)) : 0}%">${
            x.coming ? `<i class="out-coming" style="flex:${x.coming}"></i>` : ""}${x.done ? `<i class="out-done" style="flex:${x.done}"></i>` : ""}</span>
          <small>${esc(x.label)}</small></div>`).join("")}</div>
      <div class="sx-legend"><span><i class="out-done"></i>Completed</span><span><i class="out-coming"></i>Registered</span></div>
    </section>
    ${r.one ? rpOutPeopleHtml(r) : `<section class="sx-panel" style="${lit("slate")}">
      <header><h3>By location</h3><span>${r.byStore.length} locations · average hours now and at year end</span></header>
      <div class="lc-scroll"><table class="lc-table ytd-table out-table">
        <thead><tr><th rowspan="2">Location</th><th rowspan="2" class="num">People</th>${RP_OUT_KINDS.map(k =>
          `<th colspan="2" class="out-group">${esc(rpOutKind(k).plural)}</th>`).join("")}</tr>
          <tr>${RP_OUT_KINDS.map(() => `<th class="num">Now</th><th class="num">Year end</th>`).join("")}</tr></thead>
        <tbody>${r.byStore.map(s => storeRow(s)).join("")}</tbody>
        <tfoot>${storeRow(a)}</tfoot>
      </table></div>
    </section>`}
    <section class="sx-panel" style="${lit("amber")}">
      <header><h3>Classes still to come</h3><span>${r.classes.length} ${r.classes.length === 1 ? "class" : "classes"} · ${r.seats.length} registered${r.one ? ` from ${esc(r.here)}` : ""}</span></header>
      ${r.classes.length ? `<div class="lc-scroll"><table class="lc-table ytd-table">
        <thead><tr><th>Class</th><th>When</th><th>Where</th><th class="num">Hours each</th><th class="num">Registered</th><th class="num">Hours</th></tr></thead>
        <tbody>${r.classes.map(c => `<tr><td class="lc-who"><b>${esc(c.label)}</b></td><td>${esc(rpOutDays(c.c))}</td>
          <td><small>${esc(scPlace(c.c) || "—")}</small></td>
          <td class="num${c.each ? "" : " lc-warn"}"${c.each ? "" : ` title="No hours on the class or in the Course Catalog"`}>${c.each ? fmtHours(c.each) : "None"}</td>
          <td class="num">${c.seats}</td><td class="num"><b>${fmtHours(c.hours)}</b></td></tr>`).join("")}</tbody>
      </table></div>` : `<p class="sx-empty">Nobody${r.one ? ` at ${esc(r.here)}` : ""} is registered for a class still to come in ${r.year}.</p>`}
      ${r.noHours ? `<p class="sx-sub ytd-warn">${r.noHours} ${r.noHours === 1 ? "class has" : "classes have"} no hours, on the class or in the
        Course Catalog, and ${r.noHours === 1 ? "counts" : "count"} as 0. Give the class its hours on the Class Schedule and they count.</p>` : ""}
      ${r.unknown ? `<p class="sx-sub">${r.unknown} ${r.unknown === 1 ? "seat is" : "seats are"} for someone not on Training Status, with no job to
        count under, and ${r.unknown === 1 ? "isn't" : "aren't"} in the averages.</p>` : ""}
    </section>
  </div>`;
}

// A location's people, in place of the locations: what each completed, what
// they're registered for, and where they end the year.
function rpOutPeopleHtml(r) {
  const a = r.all;
  return `<section class="sx-panel" style="${lit("slate")}">
    <header><h3>People at ${esc(r.here)}</h3><span>${a.trained} completed a class · ${a.registered} registered</span></header>
    <div class="lc-scroll"><table class="lc-table ytd-table">
      <thead><tr><th>Name</th><th>Counts as</th><th class="num">Completed</th><th>Registered for</th><th class="num">Registered</th>
        <th class="num">Year end</th></tr></thead>
      <tbody>${r.people.map(x => `<tr><td class="lc-who"><b>${esc(x.p.name)}</b><small>${esc(rpJob(x.p) || "No job")}</small></td>
        <td><small>${esc(rpYtdKind(x.kind).label)}</small></td>
        <td class="num">${fmtHours(x.done)}</td>
        <td class="ytd-took">${x.seats.map(s => `<span>${esc(s.label)} <small>${esc(rpOutDays(s.c))}</small></span>`).join("")
          || `<span class="lc-none">—</span>`}</td>
        <td class="num">${fmtHours(x.coming)}</td><td class="num"><b>${fmtHours(x.end)}</b></td></tr>`).join("")}</tbody>
      <tfoot><tr><td class="lc-who"><b>${esc(r.here)}</b></td><td></td><td class="num">${fmtHours(a.done)}</td>
        <td>${r.seats.length} ${r.seats.length === 1 ? "seat" : "seats"}</td><td class="num">${fmtHours(a.coming)}</td>
        <td class="num"><b>${fmtHours(a.end)}</b></td></tr></tfoot>
    </table></div>
  </section>`;
}

function rpOutPdf() {
  const r = rpOutModel(), a = r.all;
  const pdf = rpCabPdf({ title: "Year-End Outlook", period: String(r.year), range: `${rpOutKicker(r)} · ${rpOutRange(r)} · ${r.here}` });
  pdf.tiles(rpOutTiles(r));
  pdf.chart("Hours by month", r.months.map(x => ({ label: x.label, value: x.done, rest: x.coming,
    text: x.done + x.coming ? fmtHours(x.done + x.coming) : "" })), "green");
  const avg = (x) => x === null ? "-" : fmtHours(x);
  pdf.section("Average hours by job", "Completed now, the registered hours still to come, and the average at year end if they're all completed. " +
    "Averages count everyone, someone with no training as 0 hours.", "teal");
  pdf.table([["Job", pdf.width - 352], ["People", 50, "r"], ["Completed a class", 66, "r"], ["Registered", 60, "r"], ["Now", 56, "r"],
    ["Registered hours", 60, "r"], ["Year end", 60, "r"]],
    RP_OUT_KINDS.map(k => { const g = a.kinds[k];
      return [rpOutKind(k).plural, String(g.n), String(g.trained), String(g.registered), avg(g.avgDone), avg(g.avgComing), avg(g.avgEnd)]; }),
    { bold: 0, total: true, color: (row, i) => i > 3 && row[i] === "-" ? "muted" : null });
  if (r.one) {
    pdf.keep(Math.min(240, 110 + r.people.length * 22));
    pdf.section(`People at ${r.here}`, `${a.trained} of ${a.n} completed a class; ${a.registered} registered for one still to come.`, "slate");
    pdf.table([["Name", 118], ["Counts as", 62], ["Completed", 56, "r"], ["Registered for", pdf.width - 348], ["Registered", 60, "r"], ["Year end", 52, "r"]],
      r.people.map(x => [`${x.p.name}\n${rpJob(x.p)}`, rpYtdKind(x.kind).label, fmtHours(x.done),
        x.seats.map(s => `${s.label} (${rpOutDays(s.c)})`).join("\n") || "-", fmtHours(x.coming), fmtHours(x.end)])
        .concat([[r.here, "", fmtHours(a.done), `${r.seats.length} ${r.seats.length === 1 ? "seat" : "seats"}`, fmtHours(a.coming), fmtHours(a.end)]]),
      { bold: 0, total: true, color: (row, i) => i === 3 && row[3] === "-" ? "muted" : null });
  } else {
    // The heading and the table together, when they'd fit on a page.
    pdf.keep(Math.min(560, 96 + (r.byStore.length + 1) * 19));
    pdf.section("By location", "Each kind of job's average hours now, and at year end if everyone completes what they're registered for.", "slate");
    pdf.table([["Location", pdf.width - 412], ["People", 40, "r"], ...RP_OUT_KINDS.flatMap(k => {
      const short = { technician: "Tech", parts: "Parts", sales: "Sales", everyone: "All" }[k];
      return [[`${short} now`, 45, "r"], [`${short} year end`, 48, "r"]]; })],
      r.byStore.concat([a]).map(s => [s.store, String(s.n), ...RP_OUT_KINDS.flatMap(k => [avg(s.kinds[k].avgDone), avg(s.kinds[k].avgEnd)])]),
      { bold: 0, total: true, color: (row, i) => i > 1 && row[i] === "-" ? "muted" : null });
  }
  pdf.section("Classes still to come", `${r.classes.length} ${r.classes.length === 1 ? "class" : "classes"}, ${r.seats.length} registered, by date.` +
    (r.noHours ? ` ${r.noHours} ${r.noHours === 1 ? "class has" : "classes have"} no hours on the class or in the Course Catalog and count as 0.` : ""), "ember");
  pdf.table([["Class", pdf.width - 346], ["When", 76], ["Where", 104], ["Hours each", 50, "r"], ["Registered", 64, "r"], ["Hours", 52, "r"]],
    r.classes.map(c => [c.label, rpOutDays(c.c), scPlace(c.c) || "-", c.each ? fmtHours(c.each) : "None", String(c.seats), fmtHours(c.hours)]),
    { bold: 0, empty: `Nobody is registered for a class still to come in ${r.year}.`, color: (row, i) => i === 3 && row[3] === "None" ? "warn" : null });
  pdf.note("Completed: a class graded on the Class Schedule, or credit given by hand. Registered: a seat (not the waitlist) on a class " +
    "on the schedule that ends in the year and isn't completed yet, not marked a no-show or not passed. Hours are the class's or record's, " +
    "else the Course Catalog's.");
  pdf.save(`Year-End Outlook ${r.year}${r.one ? ` ${r.here}` : ""}.pdf`);
}

function rpOutXlsx() {
  const r = rpOutModel(), a = r.all;
  const num = (x) => x === null ? "" : Number(fmtHours(x));
  const head = [[`Year-End Outlook ${r.year}`], [`${companyLegal()} · ${rpOutKicker(r)} · ${rpOutRange(r)} · ${r.here} · ${rpStamp()}`],
    [rpOutAbout(r)], []];
  const kinds = (s) => RP_OUT_KINDS.flatMap(k => [num(s.kinds[k].avgDone), num(s.kinds[k].avgComing), num(s.kinds[k].avgEnd)]);
  const kindHead = RP_OUT_KINDS.flatMap(k => { const p = rpOutKind(k).plural; return [`${p} now`, `${p} registered`, `${p} year end`]; });
  rpXlsx(`Year-End Outlook ${r.year}${r.one ? ` ${r.here}` : ""}.xlsx`, [
    { name: "By job", widths: [18, 9, 18, 12, 11, 17, 11], rows: head.concat([
      ["Job", "People", "Completed a class", "Registered", "Hours now", "Registered hours", "Year end"],
      ...RP_OUT_KINDS.map(k => { const g = a.kinds[k];
        return [rpOutKind(k).plural, g.n, g.trained, g.registered, num(g.avgDone), num(g.avgComing), num(g.avgEnd)]; })]) },
    { name: "By location", widths: [22, 9, ...kindHead.map(() => 14)], rows: head.concat([
      ["Location", "People", ...kindHead], ...r.byStore.map(s => [s.store, s.n, ...kinds(s)]), ...(r.one ? [] : [[a.store, a.n, ...kinds(a)]])]) },
    { name: "People", widths: [24, 16, 28, 14, 11, 11, 10, 60], rows: head.concat([
      ["Name", "Location", "Job", "Counts as", "Completed", "Registered", "Year end", "Registered for"],
      ...r.people.map(x => [x.p.name, x.p.store, rpJob(x.p), rpYtdKind(x.kind).label, num(x.done), num(x.coming), num(x.end),
        x.seats.map(s => `${s.label} (${rpOutDays(s.c)})`).join("; ")])]) },
    { name: "Classes to come", widths: [44, 13, 13, 30, 11, 11, 10], rows: head.concat([
      ["Class", "Starts", "Ends", "Where", "Hours each", "Registered", "Hours"],
      ...r.classes.map(c => [c.label, dateOnly(c.c.starts_on), dateOnly(c.c.ends_on), scPlace(c.c) || "", num(c.each), c.seats, num(c.hours)])]) },
    { name: "Registrations", widths: [24, 16, 14, 44, 13, 8], rows: head.concat([
      ["Name", "Location", "Counts as", "Class", "Starts", "Hours"],
      ...r.people.flatMap(x => x.seats.map(s => [x.p.name, x.p.store, rpYtdKind(x.kind).label, s.label, dateOnly(s.c.starts_on), num(s.hours)]))]) }
  ]);
}

// ---- the PDF and the workbook --------------------------------------------------------------

// The look of the Monthly Safety Report: the red band, boxes for the headline
// numbers, and tables that carry their header onto every page they run onto.
// jsPDF's fonts are Latin-1, so dashes and quotes become plain ones.
function rpPdf({ title, period, orientation = "portrait" }) {
  const latin = (t) => String(t ?? "").replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/…/g, "...").replace(/·/g, "-").replace(/[^\x00-\xFF]/g, "").trim();
  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter", orientation });
  const W = orientation === "landscape" ? 792 : 612, H = orientation === "landscape" ? 612 : 792;
  const M = 40, CW = W - M * 2, BOTTOM = H - M - 20;
  const red = [204, 0, 51], ink = [30, 30, 30], grey = [110, 110, 110], light = [246, 245, 243], rule = [226, 224, 222];
  const tones = { ok: [23, 112, 47], short: [168, 0, 42], muted: [125, 125, 125] };
  let y = 0;
  const smallHead = () => {
    doc.setFillColor(...red); doc.rect(0, 0, W, 6, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...grey);
    doc.text(latin(`${companyCaps()}  -  ${title.toUpperCase()}  -  ${period.toUpperCase()}`), M, 24);
    y = 42;
  };
  const ensure = (h, then) => { if (y + h > BOTTOM) { doc.addPage(); smallHead(); if (then) then(); } };

  doc.setFillColor(...red); doc.rect(0, 0, W, 78, "F");
  doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(21); doc.text(latin(companyCaps()), M, 36);
  doc.setFontSize(10); doc.text(latin(title.toUpperCase()), M, 54);
  doc.setFontSize(17); doc.text(latin(period), W - M, 38, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(latin(rpStamp()), W - M, 55, { align: "right" });
  y = 100;

  return {
    width: CW,
    note(text) {
      doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...grey);
      doc.splitTextToSize(latin(text), CW).forEach(l => { ensure(14); doc.text(l, M, y); y += 13; });
      y += 8;
    },
    boxes(list) {
      const n = list.length, gap = 10, bw = (CW - gap * (n - 1)) / n, bh = 58;
      ensure(bh + 10);
      list.forEach(([label, value, sub, tone], i) => {
        const bx = M + i * (bw + gap);
        doc.setFillColor(...light); doc.roundedRect(bx, y, bw, bh, 4, 4, "F");
        doc.setFillColor(...red); doc.rect(bx, y, 3, bh, "F");
        doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(...grey); doc.text(latin(label), bx + 11, y + 14);
        doc.setFontSize(19); doc.setTextColor(...(tones[tone] || ink)); doc.text(latin(value), bx + 11, y + 37);
        doc.setFont("helvetica", "normal"); doc.setFontSize(8.3); doc.setTextColor(...grey);
        doc.text(doc.splitTextToSize(latin(sub || ""), bw - 18)[0] || "", bx + 11, y + 50);
      });
      y += bh + 14;
    },
    section(name, sub) {
      ensure(70); y += 22;
      doc.setFont("helvetica", "bold"); doc.setFontSize(12.5); doc.setTextColor(...ink); doc.text(latin(name.toUpperCase()), M, y);
      doc.setFillColor(...red); doc.rect(M, y + 6, 36, 2.5, "F"); y += 20;
      if (sub) {
        doc.setFont("helvetica", "normal"); doc.setFontSize(9.3); doc.setTextColor(...grey);
        doc.splitTextToSize(latin(sub), CW).forEach(l => { doc.text(l, M, y); y += 12; }); y += 4;
      }
    },
    // cols: [label, width, "r" to right-align]; rows of strings. opts.total
    // makes the last row bold and shaded; opts.color(row, i) gives "ok" or "short".
    table(cols, rows, opts = {}) {
      const xs = []; cols.reduce((x, c) => (xs.push(x), x + c[1]), M);
      const head = () => {
        doc.setFont("helvetica", "bold"); doc.setFontSize(opts.headSize || 7.5);
        const labels = cols.map(([label, w]) => doc.splitTextToSize(latin(label.toUpperCase()), w - 10));
        const hh = Math.max(...labels.map(l => l.length)) * 9 + 8;
        doc.setFillColor(238, 236, 233); doc.rect(M, y, CW, hh, "F");
        doc.setTextColor(...grey);
        labels.forEach((lines, i) => lines.forEach((l, j) => doc.text(l, cols[i][2] ? xs[i] + cols[i][1] - 5 : xs[i] + 5,
          y + 11 + j * 9, cols[i][2] ? { align: "right" } : {})));
        y += hh;
      };
      ensure(40); head();
      rows.forEach((row, n) => {
        doc.setFontSize(8.8);
        const cells = row.map((v, i) => latin(v).split("\n").flatMap(part => doc.splitTextToSize(part || " ", cols[i][1] - 10)));
        const h = Math.max(...cells.map(c => c.length)) * 11 + 8;
        ensure(h, head);
        doc.setFontSize(8.8);
        const total = opts.total && n === rows.length - 1;
        if (total) { doc.setFillColor(232, 230, 227); doc.rect(M, y, CW, h, "F"); }
        else if (n % 2) { doc.setFillColor(...light); doc.rect(M, y, CW, h, "F"); }
        cells.forEach((lines, i) => {
          const tone = opts.color ? opts.color(row, i) : null;
          doc.setFont("helvetica", total || opts.bold === i ? "bold" : "normal");
          doc.setTextColor(...(tones[tone] || ink));
          lines.forEach((l, j) => doc.text(l, cols[i][2] ? xs[i] + cols[i][1] - 5 : xs[i] + 5, y + 12 + j * 11,
            cols[i][2] ? { align: "right" } : {}));
        });
        doc.setDrawColor(...rule); doc.line(M, y + h, M + CW, y + h);
        y += h;
      });
      if (!rows.length) { doc.setFont("helvetica", "italic"); doc.setFontSize(9); doc.setTextColor(...grey); doc.text("Nobody.", M + 5, y + 13); y += 20; }
    },
    save(name) {
      const pages = doc.getNumberOfPages();
      for (let p = 1; p <= pages; p++) {
        doc.setPage(p); doc.setDrawColor(220); doc.line(M, H - M + 2, M + CW, H - M + 2);
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...grey);
        doc.text(latin(`${companyLegal()}  -  ${title}  -  ${period}  -  From Training Status`), M, H - M + 14);
        doc.setFont("helvetica", "bold"); doc.text(`Page ${p} of ${pages}`, W - M, H - M + 14, { align: "right" });
      }
      doc.save(name);
    }
  };
}

// A report on paper in the Cab look: the slate band with its lit red stripe,
// the headline numbers as slate tiles, the months as lit bars on a slate
// panel, then light tables (cheaper on ink than slate) whose dark header comes
// again on every page they run onto. Letter, portrait. jsPDF's fonts are
// Latin-1, so dashes and quotes become plain ones.
function rpCabPdf({ title, period, range, kicker = "TRAINING REPORT" }) {
  const latin = (t) => String(t ?? "").replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/…/g, "...").replace(/→/g, "->").replace(/[^\x00-\xFF]/g, "").trim();
  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter", compress: true });
  const W = 612, H = 792, M = 40, CW = W - M * 2, BOTTOM = H - M - 24;
  const C = {
    top: [43, 52, 58], bottom: [27, 34, 39], tile: [43, 52, 58], edge: [64, 76, 85], white: [255, 255, 255],
    sub: [163, 174, 181], detail: [134, 146, 154], ink: [35, 42, 48], grey: [96, 106, 113],
    zebra: [244, 246, 247], rule: [222, 227, 230], total: [228, 233, 236],
    ok: [23, 122, 52], warn: [170, 98, 0], muted: [128, 137, 143],
    lit: { red: [255, 26, 83], ember: [255, 103, 40], amber: [255, 172, 42], green: [69, 255, 98], slate: [90, 176, 255],
      teal: [62, 211, 198], violet: [156, 143, 224], steel: [165, 185, 201] }
  };
  let y = 0;
  const say = (str, x, top, { size = 9, style = "normal", color = C.ink, align, space } = {}) => {
    doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...color);
    doc.text(latin(str), x, top, align ? { align } : space ? { charSpace: space } : {});
  };
  // Cut to a width with "...".
  const fit = (str, width, size, style = "normal") => {
    doc.setFont("helvetica", style); doc.setFontSize(size);
    let t = latin(str);
    if (doc.getTextWidth(t) <= width) return t;
    while (t.length > 1 && doc.getTextWidth(`${t}...`) > width) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };
  // A lit stripe, with the glow the app gives it.
  const stripe = (colour, x, top, w, h) => {
    if (doc.GState) {
      [[5, .07], [3, .12], [1.5, .22]].forEach(([g, o]) => {
        doc.setGState(new doc.GState({ opacity: o })); doc.setFillColor(...colour);
        doc.roundedRect(x - g, top - g, w + g * 2, h + g * 2, w / 2 + g, w / 2 + g, "F");
      });
      doc.setGState(new doc.GState({ opacity: 1 }));
    }
    doc.setFillColor(...colour); doc.roundedRect(x, top, w, h, w / 2, w / 2, "F");
  };
  // The slate, darkening downwards.
  const band = (h) => {
    const n = 28;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      doc.setFillColor(...C.top.map((v, j) => Math.round(v + (C.bottom[j] - v) * t)));
      doc.rect(0, h * i / n, W, h / n + 0.8, "F");
    }
  };
  const smallHead = () => {
    band(30);
    stripe(C.lit.red, M, 9, 3, 12);
    say(`${companyCaps()}  ·  ${title.toUpperCase()}  ·  ${period}`, M + 11, 18.5, { size: 7.3, style: "bold", color: C.sub, space: 0.8 });
    y = 54;
  };
  const ensure = (h, then) => { if (y + h > BOTTOM) { doc.addPage(); smallHead(); if (then) then(); } };

  band(112);
  stripe(C.lit.red, M, 24, 4, 64);
  say(`${companyCaps()}  ·  ${kicker}`, M + 16, 34, { size: 7.5, style: "bold", color: C.sub, space: 1.2 });
  say(title.toUpperCase(), M + 16, 63, { size: 26, style: "bold", color: C.white, space: 0.3 });
  say(range, M + 16, 83, { size: 9.5, color: C.sub });
  say(period, W - M, 64, { size: 40, style: "bold", color: C.lit.teal, align: "right" });
  say(rpStamp(), W - M, 83, { size: 8, color: C.detail, align: "right" });
  y = 134;

  return {
    width: CW,
    // [{label, value, unit, sub, colour}], three to a row.
    tiles(list, per = 3) {
      const gap = 10, tw = (CW - gap * (per - 1)) / per, th = 64;
      for (let i = 0; i < list.length; i += per) {
        ensure(th + gap);
        list.slice(i, i + per).forEach(({ label, value, unit, sub, colour }, j) => {
          const x = M + j * (tw + gap);
          doc.setFillColor(...C.tile); doc.setDrawColor(...C.edge); doc.setLineWidth(0.8);
          doc.roundedRect(x, y, tw, th, 7, 7, "FD");
          stripe(C.lit[colour] || C.lit.slate, x + 10, y + 12, 3, th - 24);
          say(label.toUpperCase(), x + 21, y + 18, { size: 6.8, style: "bold", color: C.sub, space: 0.9 });
          say(value, x + 21, y + 42, { size: 22, style: "bold", color: C.white });
          if (unit) {
            doc.setFont("helvetica", "bold"); doc.setFontSize(22);
            say(unit, x + 21 + doc.getTextWidth(latin(value)) + (unit === "%" ? 1 : 3), y + 42, { size: 10, style: "bold", color: C.sub });
          }
          say(fit(sub, tw - 30, 7.6), x + 21, y + 55, { size: 7.6, color: C.detail });
        });
        y += th + gap;
      }
      y += 2;
    },
    // [{label, value, rest, text, dim}]: one bar each, on one scale from 0;
    // rest, if any, stacked on top in a paler shade.
    chart(name, cols, colour = "ember") {
      const ph = 172;
      ensure(ph + 10);
      doc.setFillColor(...C.tile); doc.setDrawColor(...C.edge); doc.setLineWidth(0.8);
      doc.roundedRect(M, y, CW, ph, 8, 8, "FD");
      stripe(C.lit[colour], M + 11, y + 15, 3, ph - 30);
      say(name.toUpperCase(), M + 24, y + 25, { size: 11, style: "bold", color: C.white, space: 0.6 });
      const top = Math.max(1, ...cols.map(c => c.value + (c.rest || 0)));
      const pale = C.lit[colour].map((v, i) => Math.round(v * 0.45 + C.tile[i] * 0.55));
      // A key, when there's a paler part: what the two shades are.
      if (cols.some(c => c.rest)) {
        [[C.lit[colour], "Completed"], [pale, "Registered"]].reduceRight((right, [shade, words]) => {
          doc.setFont("helvetica", "bold"); doc.setFontSize(7.5);
          const x = right - doc.getTextWidth(words);
          say(words, x, y + 24, { size: 7.5, style: "bold", color: C.sub });
          doc.setFillColor(...shade); doc.roundedRect(x - 13, y + 17.5, 8, 8, 1.5, 1.5, "F");
          return x - 26;
        }, M + CW - 16);
      }
      const x0 = M + 26, x1 = M + CW - 14, base = y + ph - 26, room = 96;
      const cw = (x1 - x0) / cols.length, bw = Math.min(24, cw * 0.56);
      doc.setDrawColor(...C.edge); doc.setLineWidth(0.6); doc.line(x0, base, x1, base);
      cols.forEach((c, i) => {
        const cx = x0 + cw * i + cw / 2, total = c.value + (c.rest || 0);
        const h = total ? Math.max(2, total / top * room) : 0, low = total ? h * c.value / total : 0;
        if (h) {
          const r = Math.min(3, h / 2);
          doc.setFillColor(...(c.rest ? pale : C.lit[colour]));
          doc.roundedRect(cx - bw / 2, base - h, bw, h, r, r, "F");
          doc.rect(cx - bw / 2, base - r, bw, r, "F");
          if (c.rest && low) {
            doc.setFillColor(...C.lit[colour]);
            doc.rect(cx - bw / 2, base - low, bw, low, "F");
          }
          say(c.text, cx, base - h - 5, { size: 7.5, style: "bold", color: C.sub, align: "center" });
        }
        say(c.label.toUpperCase(), cx, base + 14, { size: 7, style: "bold", color: c.dim ? C.edge : C.detail, align: "center" });
      });
      y += ph + 8;
    },
    // Room for h more points on this page, or a new page.
    keep(h) { ensure(h); },
    section(name, sub, colour = "teal") {
      ensure(96); y += 18;
      stripe(C.lit[colour] || C.lit.slate, M, y - 10, 3, 13);
      say(name.toUpperCase(), M + 10, y + 1, { size: 12, style: "bold", color: C.ink, space: 0.5 });
      y += 7;
      if (sub) {
        doc.setFont("helvetica", "normal"); doc.setFontSize(8.6); doc.setTextColor(...C.grey);
        doc.splitTextToSize(latin(sub), CW).forEach(l => { y += 11; doc.text(l, M, y); });
      }
      y += 9;
    },
    // cols: [label, width, "r" to right-align]; rows of strings, "\n" for a
    // new line. opts.total: the last row is the total; opts.color(row, i):
    // "ok", "warn" or "muted"; opts.bold: a column in bold.
    table(cols, rows, opts = {}) {
      const xs = [], pad = 6;
      cols.reduce((x, c) => (xs.push(x), x + c[1]), M);
      const at = (i) => cols[i][2] ? xs[i] + cols[i][1] - pad : xs[i] + pad;
      const head = () => {
        doc.setFont("helvetica", "bold"); doc.setFontSize(6.8);
        const labels = cols.map(([label, w]) => doc.splitTextToSize(latin(label.toUpperCase()), w - pad * 2));
        const hh = Math.max(...labels.map(l => l.length)) * 8.5 + 10;
        doc.setFillColor(...C.ink); doc.roundedRect(M, y, CW, hh, 4, 4, "F"); doc.rect(M, y + hh - 4, CW, 4, "F");
        doc.setTextColor(...C.sub);
        labels.forEach((lines, i) => lines.forEach((l, j) => doc.text(l, at(i), y + 12.5 + j * 8.5, cols[i][2] ? { align: "right" } : {})));
        y += hh;
      };
      // Whose table it is, again, when it runs onto another page (opts.more).
      const again = opts.more ? () => { say(`${opts.more}, continued`, M, y + 8, { size: 9.5, style: "bold", color: C.ink }); y += 17; head(); } : head;
      ensure(48); head();
      rows.forEach((row, n) => {
        const total = opts.total && n === rows.length - 1;
        const style = (i) => total || opts.bold === i ? "bold" : "normal";
        doc.setFontSize(8.4);
        const cells = row.map((v, i) => {
          doc.setFont("helvetica", style(i));
          return latin(v).split("\n").flatMap(part => doc.splitTextToSize(part || " ", cols[i][1] - pad * 2));
        });
        const h = Math.max(...cells.map(c => c.length)) * 10.5 + 8;
        ensure(h, again);
        if (total) { doc.setFillColor(...C.total); doc.rect(M, y, CW, h, "F"); }
        else if (n % 2) { doc.setFillColor(...C.zebra); doc.rect(M, y, CW, h, "F"); }
        cells.forEach((lines, i) => {
          const tone = opts.color ? opts.color(row, i) : null;
          doc.setFont("helvetica", style(i)); doc.setFontSize(8.4); doc.setTextColor(...(C[tone] || C.ink));
          lines.forEach((l, j) => doc.text(l, at(i), y + 12.5 + j * 10.5, cols[i][2] ? { align: "right" } : {}));
        });
        doc.setDrawColor(...C.rule); doc.setLineWidth(0.5); doc.line(M, y + h, M + CW, y + h);
        y += h;
      });
      if (!rows.length) { say(opts.empty || "None.", M + pad, y + 14, { size: 8.6, style: "italic", color: C.grey }); y += 22; }
      y += 4;
    },
    note(text) {
      y += 10;
      doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...C.grey);
      doc.splitTextToSize(latin(text), CW).forEach(l => { ensure(12); doc.setFont("helvetica", "normal"); doc.setFontSize(8);
        doc.setTextColor(...C.grey); doc.text(l, M, y); y += 10.5; });
    },
    save(name) {
      const pages = doc.getNumberOfPages();
      for (let p = 1; p <= pages; p++) {
        doc.setPage(p);
        doc.setDrawColor(...C.rule); doc.setLineWidth(0.6); doc.line(M, H - M + 4, W - M, H - M + 4);
        say(fit(`${companyLegal()}  ·  ${title} ${period}  ·  ${range}`, CW - 70, 7.2), M, H - M + 16, { size: 7.2, color: C.grey });
        say(`Page ${p} of ${pages}`, W - M, H - M + 16, { size: 7.2, style: "bold", color: C.ink, align: "right" });
      }
      doc.save(name);
    }
  };
}

// An Excel workbook, one sheet per table. Dates go in as real dates.
function rpXlsx(name, sheets) {
  const book = XLSX.utils.book_new();
  sheets.forEach(s => {
    const sheet = XLSX.utils.aoa_to_sheet(s.rows, { cellDates: true, dateNF: "mmm d, yyyy" });
    if (s.widths) sheet["!cols"] = s.widths.map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(book, sheet, s.name.slice(0, 31));
  });
  XLSX.writeFile(book, name);
}

// ---- what the controls do ------------------------------------------------------------------

$("admin").addEventListener("change", (event) => {
  const t = event.target;
  if (t.id === "rpAgcoStore") { rpAgcoStore = t.value; return renderRpAgco(); }
  if (t.id === "rpYtdYear") { rpYtd.year = Number(t.value); return renderRpYtd(); }
  if (t.id === "rpYtdStore") { rpYtd.store = t.value; return renderRpYtd(); }
  if (t.id === "rpOutYear") { rpOut.year = Number(t.value); return renderRpOut(); }
  if (t.id === "rpOutStore") { rpOut.store = t.value; return renderRpOut(); }
  if (t.id === "rpClassYear") { rpClass.year = Number(t.value); return rpDrawClassReport(); }
  if (t.id === "rpClassStore") { rpClass.store = t.value; return rpDrawClassReport(); }
  if (t.dataset && t.dataset.jobPick === "rpClass") { rpClass.jobs = jobPickToggle(rpClass.jobs, t.value, t.checked); return rpDrawClassReport(); }
  if (t.dataset && t.dataset.rpClass !== undefined) {
    const name = t.dataset.rpClass;
    rpClass.picked = t.checked ? rpClass.picked.concat(rpClass.picked.includes(name) ? [] : [name]) : rpClass.picked.filter(c => c !== name);
    t.closest(".rp-class").classList.toggle("on", t.checked);
    $("rpClassCount").textContent = $("rpClassCount").textContent.replace(/^\d+/, rpClass.picked.length);
    rpDrawClassReport();
  }
});

$("admin").addEventListener("input", (event) => {
  if (event.target.id !== "rpClassSearch") return;
  rpClass.search = event.target.value;
  rpDrawClassList();
});

$("admin").addEventListener("click", (event) => {
  const kind = event.target.closest("[data-rp-kind]");
  if (kind) { rpClass.kind = kind.dataset.rpKind; rpClass.year = null; return rpDrawClassReport(); }
  const show = event.target.closest("[data-rp-show]");
  if (show) { rpClass.show = show.dataset.rpShow; return rpDrawClassReport(); }
  const unpick = event.target.closest("[data-rp-unpick]");
  if (unpick) {
    rpClass.picked = rpClass.picked.filter(c => c !== unpick.dataset.rpUnpick);
    rpDrawClassList();
    return rpDrawClassReport();
  }
  const b = event.target.closest("[data-rp]");
  if (!b) return;
  try {
    ({ "agco-pdf": rpAgcoPdf, "agco-xlsx": rpAgcoXlsx, "class-pdf": rpClassPdf, "class-xlsx": rpClassXlsx,
       "ytd-pdf": rpYtdPdf, "ytd-xlsx": rpYtdXlsx, "out-pdf": rpOutPdf, "out-xlsx": rpOutXlsx })[b.dataset.rp]();
  } catch (e) {
    alert(`That report couldn't be made: ${e.message}`);
  }
});

function crPageInner() {
  const model = tsModel();
  const courses = crCourses(model);
  if (!courses.length) {
    return `<div class="card"><p class="note" style="margin:0">No classes on anyone's record yet.</p></div>`;
  }
  // A class that went away with a new upload.
  if (crState.course && !courses.some(c => c.name === crState.course)) crState.course = null;
  return `<div class="cr-layout${crState.course ? " picked" : ""}">
      <div class="card cr-picker">
        <input type="text" class="search" id="crSearch" placeholder="Search classes…"
               value="${esc(crState.search)}" aria-label="Search classes">
        <p class="note cr-count">${courses.length} classes · the number is how many have taken it</p>
        <div id="crCourses">${crCourseList(courses)}</div>
      </div>
      <div class="cr-report">${crState.course ? crReport(model)
        : `<div class="card"><p class="note" style="margin:0">Pick a class to see who has taken it and who hasn't.</p></div>`}</div>
    </div>`;
}

function crCourseList(courses) {
  const text = crState.search.trim().toLowerCase();
  const found = courses.filter(c => !text || c.name.toLowerCase().includes(text));
  if (!found.length) return `<p class="note" style="margin:8px 4px">No class matches that.</p>`;
  return found.map(c => `<button type="button" class="cr-course${c.name === crState.course ? " on" : ""}"
      data-cr-course="${esc(c.name)}"><span>${esc(c.name)}</span><span class="n">${c.count}</span></button>`).join("");
}

function crReport(model) {
  const { pool, taken, shown } = crList(model);
  const noun = jobPickNoun(crState.jobs);
  const share = pool.length ? taken / pool.length : 0;
  const filterLabel = CR_FILTERS.find(f => f[0] === crState.filter)[1];
  const exported = tsSources && tsSources.history && tsSources.history.exported;
  return `<div class="card">
    <div class="cr-head">
      <div style="min-width:0"><h2 class="cr-title">${esc(crState.course)}</h2>
        <p class="note" style="margin:0">${taken} of ${pool.length} ${noun} have taken it · ${
          isOwner() ? "all locations" : "your location"}</p></div>
      <button type="button" class="ghost cr-change" data-cr-change>Change class</button>
    </div>
    <div class="cr-meter" role="img" aria-label="${Math.round(share * 100)}% have taken it">
      <span><i style="width:${(share * 100).toFixed(1)}%"></i></span><b>${Math.round(share * 100)}%</b></div>
    <div class="row cr-controls">
      <div class="chips" style="margin:0">${CR_FILTERS.map(([id, label]) =>
        `<button type="button" class="chip${crState.filter === id ? " on" : ""}" data-cr-filter="${id}">${label}</button>`).join("")}</div>
      ${jobPicksHtml("cr", crState.jobs)}
      <button type="button" class="pdf" data-cr-pdf style="margin-left:auto">Download this list as a PDF</button>
    </div>
    <p class="section-title" style="margin:16px 2px 8px">${shown.length} ${shown.length === 1 ? "person" : "people"} · ${filterLabel.toLowerCase()}</p>
    ${shown.length ? `<div style="overflow-x:auto"><table class="cr-table">
      <thead><tr><th>Name</th><th>Location · job</th><th>Completed</th></tr></thead>
      <tbody>${shown.map(p => {
        const done = crCompletion(p, crState.course);
        return `<tr><td><b>${esc(p.name)}</b></td><td class="note">${esc(crShopJob(p))}</td>
          <td class="${done ? "cr-done" : "note"}">${done ? esc(newsDate(done.completed)) : "—"}</td></tr>`;
      }).join("")}</tbody></table></div>`
      : `<p class="note">${crState.filter === "notTaken" ? "Everyone has taken it." : "Nobody here."}</p>`}
    <p class="note" style="margin:14px 0 0">The PDF is what you're looking at now: ${filterLabel.toLowerCase()}${
      crState.jobs.length ? `, ${jobPickNoun(crState.jobs)} only` : ""}.${exported ? ` From the course history exported ${esc(exported.replace(" MDT", ""))}.` : ""}</p>
  </div>`;
}

function crRedraw() {
  const page = $("crPage");
  if (page) page.innerHTML = crPageInner();
}

document.addEventListener("click", (event) => {
  const course = event.target.closest("[data-cr-course]");
  if (course) {
    crState.course = course.dataset.crCourse;
    crRedraw();
    // On a phone the list gives way to the report, so start at its top.
    if (!document.querySelector(".cr-picker") || getComputedStyle(document.querySelector(".cr-picker")).display === "none") {
      const report = document.querySelector(".cr-report");
      if (report) report.scrollIntoView({ block: "start" });
    }
    return;
  }
  if (event.target.closest("[data-cr-change]")) { crState.course = null; crRedraw(); return; }
  const filter = event.target.closest("[data-cr-filter]");
  if (filter) { crState.filter = filter.dataset.crFilter; crRedraw(); return; }
  if (event.target.closest("[data-cr-pdf]")) downloadCourseReportPDF();
});

document.addEventListener("change", (event) => {
  if (event.target.dataset && event.target.dataset.jobPick === "cr") {
    crState.jobs = jobPickToggle(crState.jobs, event.target.value, event.target.checked);
    crRedraw();
  }
  if (event.target.id === "evalAccept") {
    const agree = document.querySelector("[data-eval-agree]");
    if (agree) agree.disabled = !event.target.checked;
    event.target.closest(".terms-accept").classList.toggle("on", event.target.checked);
  }
});

// Only the list changes as you type, so the box keeps its place and focus.
document.addEventListener("input", (event) => {
  if (event.target.id !== "crSearch") return;
  crState.search = event.target.value;
  $("crCourses").innerHTML = crCourseList(crCourses(tsModel()));
});

// The report as a sheet of paper, as CourseReportPDF.swift draws it: what the
// screen is showing, filter and all, with the column headings repeated on
// every page and "page 2 of 4" at the foot, for handing round a meeting.
function downloadCourseReportPDF() {
  const model = tsModel();
  const course = crState.course;
  if (!course) return;
  const { pool, taken, shown } = crList(model);
  const noun = jobPickNoun(crState.jobs);
  const filterLabel = CR_FILTERS.find(f => f[0] === crState.filter)[1];
  const scope = isOwner() ? "All locations"
    : (myLocationNames().join(", ") || (model.stores[0]) || "Your location");
  const exported = tsSources && tsSources.history && tsSources.history.exported;
  const RED = [204, 0, 51], GREEN = [33, 112, 48], GREY = [90, 90, 90];

  const PAGE_W = 612, PAGE_H = 792, MARGIN = 50, WIDTH = PAGE_W - MARGIN * 2;
  const dateCol = PAGE_W - MARGIN - 96, shopCol = PAGE_W - MARGIN - 250;
  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter" });
  let y = MARGIN;
  const write = (str, x, top, { size = 10.5, style = "normal", color = [0, 0, 0], width } = {}) => {
    doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...color);
    const lines = width ? doc.splitTextToSize(pdfSafe(str), width) : [pdfSafe(str)];
    doc.text(lines, x, top + size * 0.85);
    return lines.length * size * 1.25;
  };
  // Cut to a column's width with "...", as the app truncates.
  const fit = (str, width, size, style = "normal") => {
    doc.setFont("helvetica", style); doc.setFontSize(size);
    let text = pdfSafe(str);
    if (doc.getTextWidth(text) <= width) return text;
    while (text.length > 1 && doc.getTextWidth(text + "...") > width) text = text.slice(0, -1);
    return text.trimEnd() + "...";
  };
  const columnHeader = () => {
    write("NAME", MARGIN, y, { size: 8, style: "bold", color: [130, 130, 130] });
    write("LOCATION · JOB", shopCol, y, { size: 8, style: "bold", color: [130, 130, 130] });
    write("COMPLETED", dateCol, y, { size: 8, style: "bold", color: [130, 130, 130] });
    y += 12;
    doc.setDrawColor(190, 190, 190); doc.setLineWidth(0.5); doc.line(MARGIN, y, MARGIN + WIDTH, y);
    y += 6;
  };
  const ensure = (needed, header) => {
    if (y + needed <= PAGE_H - MARGIN - 26) return;
    doc.addPage(); y = MARGIN;
    if (header) columnHeader();
  };
  const note = (str) => { ensure(30); y += write(str, MARGIN, y, { size: 9, color: GREY, width: WIDTH }) + 4; };

  doc.setFillColor(...RED); doc.rect(MARGIN, y, WIDTH, 24, "F");
  write("COURSE REPORT", MARGIN + 8, y + 5, { size: 14, style: "bold", color: [255, 255, 255] });
  y += 30;
  y += write(course, MARGIN, y, { size: 13, style: "bold", width: WIDTH }) + 4;
  write([filterLabel, crState.jobs.length ? `${jobPickNoun(crState.jobs)} only` : "everyone", scope].join(" · "), MARGIN, y,
    { size: 9, color: GREY });
  y += 23;

  // A bar, because "48 of 135" lands slower than seeing it.
  const share = pool.length ? taken / pool.length : 0;
  const barWidth = WIDTH - 200;
  doc.setFillColor(245, 245, 245); doc.roundedRect(MARGIN, y, WIDTH, 34, 5, 5, "F");
  doc.setFillColor(219, 219, 219); doc.roundedRect(MARGIN + 12, y + 21, barWidth, 5, 2.5, 2.5, "F");
  doc.setFillColor(...GREEN); doc.roundedRect(MARGIN + 12, y + 21, Math.max(2, barWidth * share), 5, 2.5, 2.5, "F");
  write(`${taken} of ${pool.length} ${noun} have taken it`, MARGIN + 12, y + 6);
  write(`${Math.round(share * 100)}%`, PAGE_W - MARGIN - 60, y + 9, { size: 13, style: "bold", color: GREEN });
  y += 50;

  columnHeader();
  shown.forEach(p => {
    ensure(18, true);
    const done = crCompletion(p, course);
    write(fit(p.name, shopCol - MARGIN - 8, 10.5), MARGIN, y);
    write(fit(crShopJob(p), dateCol - shopCol - 8, 9), shopCol, y + 1, { size: 9, color: GREY });
    write(done ? newsDate(done.completed) : "-", dateCol, y, { color: done ? GREEN : GREY });
    y += 15;
  });
  if (!shown.length) note(crState.filter === "notTaken" ? "Everyone has taken it." : "Nobody on this list.");

  y += 14;
  note(`From the course history${exported ? ` exported ${exported.replace(" MDT", "")}` : ""}. `
    + "Somebody who took the class after that is not on it yet.");

  // The foot of every page, now the number of pages is known.
  const printed = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    write(`${companyLegal()} · printed ${printed} · page ${i} of ${pages}`, MARGIN, PAGE_H - MARGIN + 8,
      { size: 9, color: [140, 140, 140] });
  }
  doc.save(`Course Report - ${course.replace(/[\\/:*?"<>|]/g, "-")}.pdf`);
}

HOW_IT_WORKS.rpagco = () => [
  ["What it answers", [
    `Is the company where AGCO wants it: ${tsGoalPercent()}% of technicians with ${fmtHours(tsRequiredHours())} or more AGCO training hours this year. Both numbers are set on ${cabGoto("trainingsettings", "Settings")}.`,
    "<b>Still needed</b> is how many more technicians have to reach the hours for the goal to be met: at a location in its row, and for the company at the foot."]],
  ["What counts", [
    `Hours from courses that count as AGCO credit, on someone's training record this calendar year. ${cabGoto("coursecredits", "Course Credits")} says which courses do.`,
    `Only technicians are counted: ${cabGoto("jobs", "Jobs")} says which job titles are one.`,
    "It's always this year's. For an earlier one, pick the year on Training Status in the Training Center."]],
  ["Reading the list", [
    "<b>Met</b>, or how many hours short. Credits are the courses that make up the hours, with the day each was earned.",
    `If someone's hours look wrong, start with the course. A class nobody has graded yet, on ${cabGoto("grades", "Grade Classes")}, hasn't given anyone hours.`]],
  ["Taking it with you", [
    "Pick a location first and the PDF and the Excel file are that location's.",
    "The PDF is the report as it's drawn here. The Excel file has a sheet by location, one of technicians, and one of every credit, to sort and filter."]]
];

HOW_IT_WORKS.rpclass = () => [
  ["Picking what to look at", [
    "Tick one class, or several to see who has the whole set. The number beside a class is how many people have ever taken it.",
    "<b>Fiscal year</b> runs from April 1 to March 31. <b>Calendar year</b> is January to December.",
    "The ticks for technicians, parts and sales, and the location, decide who's counted. None of the three ticked is everyone."]],
  ["What counts", [
    "A class counts when it was completed inside the year you've picked, however it got on the record: graded, given as credit, or passed online.",
    "One taken outside the year isn't counted, but isn't hidden either: it shows in gray beside the person, marked Earlier or Later, and By class says how many there are."]],
  ["The list at the bottom", [
    "The buttons pick who's in it: who took the class, who hasn't, or everyone. With several classes there's also who took all of them, and who took none.",
    "The percentages always count everyone picked above, whoever the list is showing."]],
  ["Taking it with you", [
    "The PDF lists who's showing, so pick <b>Hasn't taken it</b> first for a list to chase.",
    "The Excel file always lists everyone, with whether they took each class and when."]]
];

HOW_IT_WORKS.rpytd = () => [
  ["What counts as in person", [
    `Every class someone completed that was graded on ${cabGoto("grades", "Grade Classes")}, or given by hand on ${cabGoto("givecredit", "Give Credit")}. Online courses aren't here.`,
    "It counts on the day it was completed. A class nobody has graded yet isn't here."]],
  ["The hours", [
    `They're the hours on the person's record, or the Course Catalog's when the record has none.`,
    `A class with neither shows <b>None</b> and counts as 0. Give the course its hours on ${cabGoto("coursecredits", "Course Credits")} and it counts.`]],
  ["The averages", [
    "They count everyone in the group, with someone who took nothing as 0. So a location where half the people took a class shows half the hours each.",
    `Technicians, parts and sales go by job title, as ${cabGoto("jobs", "Jobs")} sorts them.`,
    "This year is compared with the same dates last year, not all of it."]],
  ["Narrowing it", [
    "Pick a year, and the whole company or one location. With one location picked you get its people, with what each of them took.",
    "The PDF is this report on paper. The Excel file has it by location, by class and by person, and every completion on a line of its own."]]
];

HOW_IT_WORKS.rpout = () => [
  ["What it answers", [
    "Where the year will end if everyone completes what they're registered for: the hours done so far, the hours still to come, and the average each kind of job ends on.",
    "It's a forecast. Someone who cancels, doesn't show or doesn't pass takes their hours out of it."]],
  ["What's completed, and what's registered", [
    "<b>Completed</b> is the same as on In-Person Training: classes graded here, and credit given by hand.",
    `<b>Registered</b> is a seat on a class that's on the ${cabGoto("classschedule", "Class Schedule")} and ends in the year. The waitlist isn't counted, and neither is someone already graded a no-show or not passed.`,
    "A class counts in the month it ends."]],
  ["The hours", [
    "A class still to come uses the hours on the class, or the course's in the catalog. One with neither counts as 0, and the page says how many there are.",
    "The averages count everyone in the group, with someone who has nothing as 0."]],
  ["Planning with it", [
    "Look at next year too: it shows what's registered for its classes so far.",
    companyHas("agco") && `For AGCO's metric, and for classes you haven't scheduled yet, use the ${cabGoto("mock", "Mock Schedule")}: it plans before anyone is registered.`,
    "Pick one location and the list is its people: done, registered for, and where each ends the year.",
    "The PDF is this report on paper. The Excel file has it by job, location and person, the classes still to come, and every registration."]]
];
