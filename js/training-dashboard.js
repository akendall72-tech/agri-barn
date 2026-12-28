// The Training dashboard's front page
//
// The Training Manager's front page: the metric, what's out of date, and
// the people behind each tile.

// ---- the Training dashboard's front page -----------------------------------------
//
// The dealer metric first: the share of technicians with 24+ AGCO hours
// against AGCO's 65%, how many more it takes, and each location's share. Then who
// has it and who doesn't, where ticking someone plans them to get there (the
// same plan as Training Status's Planning tab, saved to this account). Then
// the Mock Schedule's year, Technician Development by level, and how fresh each
// upload is. Every number opens the tab behind it. The Cab look, in teal.

let txStore = "all";
// The overview tile that's open, showing the people behind its number.
let txDrill = null;

// When each upload was made, as far as the files say. Older than a month and
// it's worth a fresh one.
function txUploads() {
  const src = tsSources || {};
  const when = (text) => { const d = text ? new Date(text) : null; return d && !isNaN(d) ? d : null; };
  const block = (label, b, tab) => {
    const date = b && (when(b.exported) || when(b.uploaded_at));
    return { label, tab, file: b && b.file, date, text: b && b.exported ? `Exported ${b.exported}` : b && b.file ? "Uploaded" : "Not uploaded yet",
      missing: !(b && (b.file || b.exported)) };
  };
  // AGCO's Technical Training Catalog is one upload for both its parts: dated by
  // its sessions, whose seats change week to week, when they've been published.
  const sessions = trainingReports.agco;
  const catalog = ((agcoCatalog && agcoCatalog.source) || {}).catalog || {};
  const catalogDate = sessions ? new Date(sessions.updated_at) : agcoCatalog && agcoCatalog.updated_at ? new Date(agcoCatalog.updated_at) : null;
  // The People list (0193, 0194): dated by Microsoft's last sync, or kept by
  // hand, which doesn't go out of date.
  const peopleRow = plFromMicrosoft() ? { ...block("People list", src.employees, "peoplelist"),
    text: src.employees && src.employees.exported ? `Microsoft 365, ${src.employees.exported}` : "Microsoft 365" }
    : { label: "People list", tab: "peoplelist", date: null, missing: !tsPeople.length,
      text: tsPeople.length ? `${sxNum(tsPeople.length)} ${tsPeople.length === 1 ? "person" : "people"}` : "Nobody yet" };
  const rows = [
    peopleRow,
    block(src.credits && src.credits.format === "rules" ? "Credit Rules" : "Credits All Time", src.credits, "peoplelist"),
    block("OLT and ILT", src.history, "peoplelist"),
    { label: "AGCO Training Catalog", tab: "agcocatalog", date: catalogDate,
      text: catalog.file ? `${catalog.file}${catalog.dated ? `, ${catalog.dated}` : ""}`
        : sessions ? `Published ${catalogDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "Not uploaded yet",
      missing: !sessions && !catalog.file }
  ];
  rows.forEach(r => { r.days = r.date ? Math.floor((Date.now() - r.date) / SX_DAY) : null;
    r.stale = r.missing || (r.days !== null && r.days > 30); });
  // AGCO's catalog is an AGCO dealer's only (0149).
  const theirs = companyHas("agco") ? rows : rows.filter(r => !/^AGCO/.test(r.label));
  // All internal (0127): records are kept here, so the UKG reports they came
  // from aren't uploaded any more.
  if (tsBuiltHere()) return theirs.filter(r => !(r.label === "OLT and ILT" || /^Credit/.test(r.label)));
  return theirs;
}

function renderTrainingNavCounts(uploads) {
  ["agcocatalog"].forEach(tab => {
    const el = document.querySelector(`#trainingNav [data-tx-count="${tab}"]`);
    if (el) el.textContent = uploads.some(u => u.tab === tab && u.stale) ? "!" : "";
  });
}

// Each location's share against the goal: columns, with the goal drawn across.
function txShopChart(m) {
  const goal = tsGoalPercent();
  const shops = m.stores.map(store => {
    const techs = m.techs.filter(t => t.store === store);
    return { store, total: techs.length, met: techs.filter(t => t.met).length };
  }).filter(s => s.total);
  const on = (s) => txStore === s.store ? " on" : "";
  return `<div class="tx-chart" role="img" aria-label="Share of technicians with ${tsRequiredHours()}+ hours at each location, goal ${goal}%">
    <div class="tx-plot">
      <i class="tx-goal" style="bottom:${goal}%"><span>Goal ${goal}%</span></i>
      ${shops.map(s => { const pct = s.met / s.total * 100;
        return `<button type="button" class="tx-col${on(s)}" data-tx-store="${esc(s.store)}" title="${esc(s.store)}: ${s.met} of ${s.total} (${Math.round(pct)}%)">
          <i class="${pct >= goal ? "ok" : ""}" style="height:${Math.max(1.5, pct)}%"></i>
          <span class="tx-val" style="bottom:calc(${Math.max(1.5, pct)}% + 4px)">${Math.round(pct)}%</span></button>`; }).join("")}
    </div>
    <div class="tx-labels">${shops.map(s => `<button type="button" class="${on(s).trim()}" data-tx-store="${esc(s.store)}">${esc(s.store)}<em>${s.met} of ${s.total}</em></button>`).join("")}</div>
  </div>`;
}

function txWhoRow(t, planning) {
  const pct = t.hours === null ? 0 : Math.min(100, t.hours / t.required * 100);
  // Registered for classes that get them there (0152): ticked, and only
  // cancelling the seat takes it off.
  const note = tsPlanNote(t), auto = note.kind === "registered";
  const reg = !t.met ? tsRegisteredHours(t) : 0;
  return `<div class="tx-who-row${planning && tsPlanned(t) ? " planned" : ""}${planning && auto ? " registered" : ""}">
    ${planning ? `<label class="tx-plan" title="${auto || !isTrainingManager() ? esc(note.title || "Only the Training Manager ticks the plan")
      : `Plan to get ${esc(t.first)} to ${t.required} hours`}"><input type="checkbox" data-ts-plan="${esc(t.key)}"${
      tsPlanned(t) ? " checked" : ""}${auto || !isTrainingManager() ? " disabled" : ""}><span>Plan</span></label>` : ""}
    <span class="tx-who-name"><b>${esc(t.name)}</b><small>${esc(t.store)}${t.epa609 ? "" : " · no EPA 609"}${
      reg ? ` · <span title="${esc(tsRegisteredClasses(t))}">${reg} hrs registered</span>` : ""}</small></span>
    <span class="tx-bar"><i class="${t.met ? "ok" : ""}" style="width:${pct}%"></i>${reg && !t.met
      ? `<i class="tx-bar-reg" style="left:${pct}%;width:${Math.min(100 - pct, reg / t.required * 100)}%"></i>` : ""}</span>
    <span class="tx-hrs">${t.hours === null ? "—" : `${t.hours}<small> hrs</small>`}</span>
    ${planning ? `<span class="tx-need${auto ? " ok" : ""}" title="${esc(note.title)}">${note.text}</span>` : ""}
  </div>`;
}

// The people behind one of the overview tiles. Every number on the tiles is
// dealer-wide, so these are too, whatever location the list below is showing.
function txDrillPanel(m, { goal, need, plan, close }) {
  if (!txDrill) return "";
  const shortBy = (t) => Math.max(0, t.required - (t.hours || 0));
  const closest = (a, b) => shortBy(a) - shortBy(b) || a.name.localeCompare(b.name);
  const most = (a, b) => (b.hours || 0) - (a.hours || 0) || a.name.localeCompare(b.name);
  const notMet = m.techs.filter(t => !t.met).sort(closest);
  const met = m.techs.filter(t => t.met).sort(most);
  const list = (people, planning = false) => people.length
    ? `<div class="tx-who-list">${people.map(t => txWhoRow(t, planning)).join("")}</div>`
    : `<p class="sx-empty">Nobody.</p>`;
  const line = (t, note) => `<div class="tx-who-row tx-line"><span class="tx-who-name"><b>${esc(t.name)}</b>
      <small>${esc([t.store, (t.job || "").replace(/^\d+\s*-\s*/, "")].filter(Boolean).join(" · "))}</small></span>
      <span class="tx-note">${note}</span></div>`;
  const byLocation = (people, row) => m.stores.map(store => {
    const here = people.filter(t => t.store === store);
    return here.length ? `<h4>${esc(store)} · ${here.length}</h4><div class="tx-who-list">${here.map(row).join("")}</div>` : "";
  }).join("");

  let color, title, sub, body, link = "";
  if (txDrill === "techs") {
    color = "steel"; title = `Technicians · ${m.techs.length}`;
    sub = "Jobs that count as a technician, on the People list";
    link = `<button type="button" class="sx-link" data-tx-go="peoplelist">Training Status &rsaquo;</button>`;
    body = byLocation([...m.techs].sort(most), t => txWhoRow(t, false));
  } else if (txDrill === "met") {
    color = "green"; title = `Have ${need}+ hours · ${met.length}`;
    sub = `${tsPct(m.pct)} of ${m.techs.length} technicians, most hours first`;
    body = list(met);
  } else if (txDrill === "short") {
    color = "amber"; title = `Still need hours · ${notMet.length}`;
    sub = close ? `Closest first · ${close} within 8 hours` : "Closest first";
    const near = notMet.filter(t => t.hours !== null && shortBy(t) <= 8), far = notMet.filter(t => !near.includes(t));
    body = near.length && far.length
      ? `<h4>Within 8 hours · ${near.length}</h4>${list(near, true)}<h4>More than 8 to go · ${far.length}</h4>${list(far, true)}`
      : list(notMet, true);
  } else if (txDrill === "goal") {
    color = m.pct >= tsGoal() ? "green" : "red";
    title = m.pct >= tsGoal() ? `${goal}% goal met` : `${m.neededForGoal} more for ${goal}%`;
    sub = `${m.goalCount} of ${m.techs.length} technicians is ${goal}% · ${m.metCount} have ${need}+ hours`;
    const want = m.pct >= tsGoal() ? 0 : m.neededForGoal;
    body = want
      ? `<p class="sx-sub">Any ${want} of these reaching ${need} hours meets the goal. The ${want} closest are first.</p>
         <h4>Closest ${want}</h4>${list(notMet.slice(0, want), true)}
         ${notMet.length > want ? `<h4>Everyone else still short · ${notMet.length - want}</h4>${list(notMet.slice(want), true)}` : ""}`
      : `<p class="sx-empty sx-clear">${icon("checkCircle", 18)} ${m.metCount} of ${m.techs.length} have ${need}+ hours, which is at least ${goal}%.</p>`;
  } else if (txDrill === "plan") {
    color = plan.projected >= tsGoal() ? "green" : "teal";
    title = `With your plan · ${tsPct(plan.projected)}`;
    sub = `${m.metCount} have ${need}+ hours, plus ${plan.planned} planned${plan.stillNeeded ? ` · ${plan.stillNeeded} more to reach ${goal}%` : ` · reaches ${goal}%`}`;
    const planned = notMet.filter(tsPlanned), rest = notMet.filter(t => !tsPlanned(t));
    body = `<p class="sx-sub">Anyone registered for AGCO classes this year that get them to ${need} hours is planned by themselves.
      ${tsPlanHandNote()}</p>
      <h4>Planned · ${planned.length}</h4>${planned.length ? list(planned, true) : `<p class="sx-empty">Nobody yet.</p>`}
      ${rest.length ? `<h4>Not planned, closest first · ${rest.length}</h4>${list(rest, true)}` : ""}`;
  } else if (txDrill === "epa") {
    color = "violet";
    const without = m.techs.filter(t => !t.epa609), with609 = m.techs.filter(t => t.epa609);
    title = `EPA 609 · ${without.length} still need one`;
    sub = `${with609.length} of ${m.techs.length} technicians have it`;
    const byPlace = (a, b) => a.store.localeCompare(b.store) || a.name.localeCompare(b.name);
    body = `<div class="tx-who">
      <div><h4>Still need EPA 609 · ${without.length}</h4>${without.length
        ? `<div class="tx-who-list">${without.sort(byPlace).map(t => line(t, `<span class="tx-need">needs it</span>`)).join("")}</div>`
        : `<p class="sx-empty sx-clear">${icon("checkCircle", 18)} Every technician has it.</p>`}</div>
      <div><h4>Have it · ${with609.length}</h4>${with609.length
        ? `<div class="tx-who-list">${with609.sort(byPlace).map(t => line(t, `<span class="tx-have">${icon("checkCircle", 15)}</span>`)).join("")}</div>`
        : `<p class="sx-empty">Nobody yet.</p>`}</div></div>`;
  } else {
    return "";
  }
  return `<section class="sx-panel tx-drill" id="txDrill" style="${lit(color)}" aria-label="${esc(title)}">
    <header><h3>${esc(title)}</h3><span>${esc(sub)}</span>${link}
      <button type="button" class="sx-link tx-drill-close" data-tx-drill="${txDrill}" aria-label="Close">Close &times;</button></header>
    ${body}
  </section>`;
}

function renderTrainingOverview() {
  const box = $("txOverview");
  if (!box) return;
  const uploads = txUploads();
  renderTrainingNavCounts(uploads);
  if (trainingStatusError) {
    box.innerHTML = `<div class="card"><p class="error">${esc(trainingStatusError)}</p></div>`;
    return;
  }
  if (!companyHas("agco")) return txPlainOverview(box, uploads);
  const m = tsModel();
  if (!m.techs.length) {
    box.innerHTML = `<div class="sx"><section class="sx-hero"><div class="sx-hero-text"><span class="sx-kicker">Training dashboard</span>
      <h2>No technicians yet</h2><p>Bring everyone in on Admin → People → People list, and this fills in.</p></div>
      <button type="button" class="sx-link" data-tx-go="peoplelist">People list &rsaquo;</button></section></div>`;
    return;
  }
  const goal = tsGoalPercent(), need = tsRequiredHours(), plan = tsPlanNumbers(m);
  const pctNow = m.pct * 100, metGoal = m.pct >= tsGoal();
  const shown = (list) => txStore === "all" ? list : list.filter(t => t.store === txStore);
  const notYet = shown(m.techs.filter(t => !t.met)).sort((a, b) => (b.hours || 0) - (a.hours || 0) || a.name.localeCompare(b.name));
  const have = shown(m.techs.filter(t => t.met)).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
  const close = m.techs.filter(t => !t.met && t.hours !== null && t.required - t.hours <= 8).length;
  const period = tsPeriod();
  const credits = (tsSources && tsSources.credits && tsSources.credits.exported) || "";

  // The Mock Schedule's year.
  let mock = null;
  try { if (!mockError) { const st = mockStats(); mock = { st, year: mockYear, courses: mockCourses().filter(mockInYear).length }; } } catch { mock = null; }
  // Technician Development, by the level each technician has reached.
  const tally = agcoError ? null : agcoTally(agcoPeople);
  const stale = uploads.filter(u => u.stale);

  box.innerHTML = `<div class="sx tx" style="${lit("teal")}">
    <section class="sx-hero tx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">AGCO dealer metric${period ? ` · ${esc(period)}` : ""}${credits ? ` · credits exported ${esc(credits)}` : ""}</span>
        <h2>${tsPct(m.pct)} have ${need}+ hours</h2>
        <p>${m.metCount} of ${m.techs.length} technicians. ${metGoal ? `<b class="ok">The ${goal}% goal is met.</b>`
          : `<b>${m.neededForGoal} more</b> to reach ${goal}% (${m.goalCount} technicians).`}${close ? ` ${close} ${close === 1 ? "is" : "are"} within 8 hours.` : ""}</p>
      </div>
      <div class="tx-gauge${metGoal ? " ok" : ""}" style="--p:${Math.min(100, pctNow)}%;--g:${goal}" role="img"
        aria-label="${tsPct(m.pct)} of technicians, goal ${goal}%">
        <i class="tx-gauge-goal"></i>
        <b>${Math.round(pctNow)}<small>%</small></b>
        <span>Goal ${goal}%</span>
      </div>
    </section>

    <div class="sx-tiles">
      ${sxTile("Technicians", sxNum(m.techs.length), "on the People list", { lit: "steel", drill: "techs" })}
      ${sxTile(`Have ${need}+ hours`, sxNum(m.metCount), `${tsPct(m.pct)} of technicians`, { lit: "green", good: metGoal, drill: "met" })}
      ${sxTile(`Still need hours`, sxNum(m.techs.length - m.metCount), close ? `${close} within 8 hours` : "Below the line", { lit: "amber", drill: "short" })}
      ${sxTile(`More for ${goal}%`, metGoal ? "0" : sxNum(m.neededForGoal), metGoal ? "The goal is met" : `${m.goalCount} technicians is ${goal}%`, { lit: metGoal ? "green" : "red", hot: !metGoal, drill: "goal" })}
      ${sxTile("With your plan", tsPct(plan.projected).replace("%", "<small>%</small>"), plan.planned ? `${plan.planned} planned · ${plan.stillNeeded ? `${plan.stillNeeded} more to go` : `reaches ${goal}%`}` : "Tick people below to plan", { lit: plan.projected >= tsGoal() ? "green" : "teal", good: plan.projected >= tsGoal(), drill: "plan" })}
      ${sxTile("EPA 609", tsPct(m.techs.length ? m.epaCount / m.techs.length : 0).replace("%", "<small>%</small>"), `${m.techs.length - m.epaCount} still need one`, { lit: "violet", drill: "epa" })}
    </div>
    ${txDrillPanel(m, { goal, need, plan, close })}

    <div class="sx-grid">
      <section class="sx-panel sx-wide">
        <header><h3>By location</h3><span>Share with ${need}+ hours · tap a location to filter</span>
          ${txStore !== "all" ? `<button type="button" class="sx-link" data-tx-store="all">All locations &rsaquo;</button>` : ""}</header>
        ${txShopChart(m)}
      </section>

      <section class="sx-panel" style="${lit(stale.length ? "amber" : "green")}">
        <header><h3>Uploads</h3><span>${stale.length ? `${stale.length} need${stale.length === 1 ? "s" : ""} a fresh one` : "All current"}</span></header>
        <div class="tx-uploads">${uploads.map(u => `<button type="button" class="tx-upload${u.stale ? " stale" : ""}" data-tx-go="${u.tab}">
          <span><b>${esc(u.label)}</b><small>${esc(u.text)}</small></span>
          <em>${u.missing ? (u.tab === "peoplelist" ? "Add" : "Upload") : u.days === null ? "" : u.days === 0 ? "Today" : `${u.days}d`}</em></button>`).join("")}</div>
      </section>

      <section class="sx-panel sx-full">
        <header><h3>Who has it, and who doesn't</h3><span>${txStore === "all" ? "Every location" : esc(txStore)}</span>
          <select id="txStore" class="tx-store">${["all", ...m.stores.filter(s => m.techs.some(t => t.store === s))].map(s =>
            `<option value="${esc(s)}"${s === txStore ? " selected" : ""}>${s === "all" ? "Every location" : esc(s)}</option>`).join("")}</select></header>
        <div class="tx-who">
          <div>
            <h4>Not there yet · ${notYet.length}</h4>
            <p class="sx-sub">Anyone registered for AGCO classes this year that get them to ${need} hours is planned by themselves${
              plan.registered ? ` (${plan.registered} now)` : ""}. ${tsPlanHandNote()} <b>${tsPct(plan.projected)}</b> with the plan${
              plan.stillNeeded ? `, <b>${plan.stillNeeded} more</b> to reach ${goal}%` : `, which reaches ${goal}%`}.</p>
            <div class="tx-who-list">${notYet.map(t => txWhoRow(t, true)).join("") || `<p class="sx-empty sx-clear">${icon("checkCircle", 18)} Everyone here has ${need} hours.</p>`}</div>
          </div>
          <div>
            <h4>Have ${need}+ hours · ${have.length}</h4>
            <div class="tx-who-list">${have.map(t => txWhoRow(t, false)).join("") || `<p class="sx-empty">Nobody here yet.</p>`}</div>
          </div>
        </div>
        ${m.missingCredits.length ? `<p class="sx-sub">Not on the credits report, so counted as not met: ${m.missingCredits.map(t => esc(t.name)).join(", ")}.</p>` : ""}
      </section>

      <section class="sx-panel" style="${lit("violet")}">
        <header><h3>Mock Schedule</h3><span>${mock ? mock.year : ""}</span><button type="button" class="sx-link" data-tx-go="mock">Open &rsaquo;</button></header>
        ${mock ? `<div class="tx-mock"><b class="${mock.st.pct >= mock.st.goal ? "ok" : ""}">${tsPct(mock.st.pct)}</b>
            <span>${mock.st.met} of ${mock.st.total} reach ${mock.st.need} hours with the ${mock.courses} class${mock.courses === 1 ? "" : "es"} planned for ${mock.year}.</span></div>
          <p class="sx-sub">${mock.st.short ? `${mock.st.short} more to reach ${Math.round(mock.st.goal * 100)}% in ${mock.year}.` : `That reaches ${Math.round(mock.st.goal * 100)}% in ${mock.year}.`}</p>`
          : `<p class="sx-empty">The Mock Schedule isn't set up yet.</p>`}
      </section>

      <section class="sx-panel" style="${lit("deep")}">
        <header><h3>Technician Development</h3><button type="button" class="sx-link" data-tx-go="agco">Open &rsaquo;</button></header>
        ${tally && agcoPeople.length ? sxRankHtml([6, 5, 4, 3, 2, 1, 0].map(n => [n ? `Level ${n}` : "Not started", tally[n]]), "")
          + `<p class="sx-sub">The highest level each technician has completed in order.</p>`
          : `<p class="sx-empty">No development maps yet. Upload the AGCO Training Catalog, then tick courses on Technician Development.</p>`}
      </section>

      <section class="sx-panel" style="${lit("slate")}">
        <header><h3>Skills</h3><button type="button" class="sx-link" data-tx-go="skillsadmin">Open &rsaquo;</button></header>
        ${skillsPanelHtml()}
      </section>
    </div>
  </div>`;
}

// A company that isn't an AGCO dealer (0149): no dealer metric, Mock Schedule
// or development maps. Who's on Training Status, EPA 609, Skills and uploads.
function txPlainOverview(box, uploads) {
  const m = tsModel();
  const stale = uploads.filter(u => u.stale);
  box.innerHTML = `<div class="sx tx" style="${lit("teal")}">
    <section class="sx-hero"><div class="sx-hero-text"><span class="sx-kicker">Training dashboard</span>
      <h2>${m.people.length ? `${sxNum(m.people.length)} on Training Status` : "Nobody on Training Status yet"}</h2>
      <p>${m.people.length ? `${m.techs.length} technician${m.techs.length === 1 ? "" : "s"}, ${m.epaCount} with EPA 609.`
        : "Bring everyone in on Admin → People → People list, and this fills in."}</p></div></section>
    <div class="sx-grid">
      <section class="sx-panel" style="${lit(stale.length ? "amber" : "green")}">
        <header><h3>Uploads</h3><span>${stale.length ? `${stale.length} need${stale.length === 1 ? "s" : ""} a fresh one` : "All current"}</span></header>
        <div class="tx-uploads">${uploads.map(u => `<button type="button" class="tx-upload${u.stale ? " stale" : ""}" data-tx-go="${u.tab}">
          <span><b>${esc(u.label)}</b><small>${esc(u.text)}</small></span>
          <em>${u.missing ? (u.tab === "peoplelist" ? "Add" : "Upload") : u.days === null ? "" : u.days === 0 ? "Today" : `${u.days}d`}</em></button>`).join("")}</div>
      </section>
      <section class="sx-panel" style="${lit("slate")}">
        <header><h3>Skills</h3><button type="button" class="sx-link" data-tx-go="skillsadmin">Open &rsaquo;</button></header>
        ${skillsPanelHtml()}
      </section>
    </div>
  </div>`;
}

$("admin").addEventListener("click", (event) => {
  const drill = event.target.closest("[data-tx-drill]");
  if (drill) {
    const key = drill.dataset.txDrill;
    txDrill = txDrill === key ? null : key;
    renderTrainingOverview();
    const tile = document.querySelector(`.sx-tile[data-tx-drill="${key}"]`);
    if (tile) tile.focus({ preventScroll: true });
    if (txDrill) $("txDrill").scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    return;
  }
  const store = event.target.closest("[data-tx-store]");
  if (store) { txStore = store.dataset.txStore === txStore ? "all" : store.dataset.txStore; return renderTrainingOverview(); }
  const go = event.target.closest("[data-tx-go]");
  if (go) {
    // The People list is on Admin, the other side of the page.
    const here = document.querySelector(`#trainingNav [data-tab="${go.dataset.txGo}"]`);
    if (here) here.click();
    else { showAdmin(); const there = document.querySelector(`#adminNav [data-tab="${go.dataset.txGo}"]`); if (there) there.click(); }
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !txDrill || !$("txDrill")) return;
  const key = txDrill;
  txDrill = null;
  renderTrainingOverview();
  const tile = document.querySelector(`.sx-tile[data-tx-drill="${key}"]`);
  if (tile) tile.focus();
});
$("admin").addEventListener("change", (event) => {
  if (event.target.id === "txStore") { txStore = event.target.value; renderTrainingOverview(); }
});

HOW_IT_WORKS.trainingoverview = () => companyHas("agco") ? [
  ["The number at the top", [
    `The share of technicians with ${fmtHours(tsRequiredHours())} or more AGCO training hours this year, against AGCO's goal of ${tsGoalPercent()}%. Both are set on ${cabGoto("trainingsettings", "Settings")}.`,
    "It works itself out from everyone's training records. There's nothing to upload."]],
  ["The tiles", [
    "Click one to see the people behind it, and again to put them away. Escape works too.",
    "By location shows each location's share with the goal drawn across. Click a location to see only its people."]],
  ["Planning", [
    "Anyone registered for enough AGCO classes to get there this year is counted as planned already, marked <b>Registered</b>.",
    "Tick <b>Plan</b> beside anyone who'll get there another way, such as a class at AGCO. The projection changes as you tick.",
    "It's one plan, shared: Training Status's Planning tab and the Location Dashboard show the same ticks."]],
  ["Below that", [
    `Next year's plan from the ${cabGoto("mock", "Mock Schedule")}, how far everyone has got on ${cabGoto("agco", "Technician Development")}, and each Skill Stack by level.`,
    `Then how fresh AGCO's catalog is. An old one is flagged: upload the next on ${cabGoto("agcocatalog", "AGCO Training Catalog")}.`]],
  ["If someone looks wrong", [
    `Missing hours are usually a class nobody has graded (${cabGoto("grades", "Grade Classes")}), or a course that doesn't count as AGCO credit (${cabGoto("coursecredits", "Course Credits")}).`,
    `Someone missing altogether isn't on the People list, or their job title doesn't count as a technician (${cabGoto("jobs", "Jobs")}).`]]
] : [
  ["What's here", [
    "How training stands across the company: who has a training record, how many technicians have EPA 609, and each Skill Stack by level.",
    "It reads what's already kept, so it's always current."]],
  ["Keeping it right", [
    `Finishing a class on ${cabGoto("grades", "Grade Classes")} puts it on everyone's record. Anything done elsewhere goes in on ${cabGoto("givecredit", "Give Credit")}.`,
    `Who's a technician comes from their job title, on ${cabGoto("jobs", "Jobs")}.`,
    "Someone missing altogether isn't on the People list."]],
  ["The rest of this dashboard", [
    "Planning has the Class Schedule. Content has the Course Catalog. Records is grading and credit. Reports are on screen, and to download."]]
];
