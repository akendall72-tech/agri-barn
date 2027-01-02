// HR
//
// The HR page, the payroll calendar and its upload, and the employee handbook.

// ---- HR: the payroll calendar and the employee handbook -------------------------------
//
// The handbook is a PDF an owner uploads on the admin page (migration 0046).
// Opening it here hands the browser the PDF, which brings its own search.

let companyDocs = [], companyDocsError = null, handbookURL = null;

async function loadCompanyDocs() {
  const { data, error } = await db.from("company_documents")
    .select("id, title, summary, file_path, file_size, updated_at");
  companyDocsError = error ? error.message : null;
  companyDocs = data || [];
  handbookURL = null;
  const handbook = companyDocs.find(d => d.id === "handbook");
  if (handbook) {
    const { data: signed } = await db.storage.from("company-docs")
      .createSignedUrl(handbook.file_path, 3600);
    handbookURL = signed ? signed.signedUrl : null;
  }
}

function hrView() {
  const handbook = companyDocs.find(d => d.id === "handbook");
  const updated = handbook && handbook.updated_at
    ? `Updated ${new Date(handbook.updated_at).toLocaleDateString()}` : "";
  const attention = mycNeedingAttention();
  // A company that hasn't uploaded a payroll calendar has none to show: its
  // people don't see the card at all, and its owners see where it's set up.
  const payrollCard = payroll.length
    ? `<button type="button" class="link-card" data-view="payroll"
        style="width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer">
        <span class="well red">${icon("calendar")}</span>
        <span><b>Payroll Calendar</b><span>Days until payday, every pay period, and the paid holidays.</span>
          <span class="go">Open the calendar &rarr;</span></span></button>`
    : isOwner() ? `<div class="card"><b>Payroll Calendar</b><p class="note" style="margin-bottom:0">Not set up, so nobody else
        sees it. Upload your payroll calendar on Admin → Payroll and it shows here for everyone.</p></div>` : "";
  return hero("HR", payroll.length ? "Your pay calendar, your certifications and the employee handbook."
    : "Your certifications, your inventory and the employee handbook.") + linkGrid(
      // On-boarding (0190), first, for everyone once the company has a track.
      obHrCard()
    + payrollCard
    + (handbook && handbookURL
      ? `<a class="link-card" href="${esc(handbookURL)}" target="_blank" rel="noopener">
          <span class="well green">${icon("doc")}</span>
          <span><b>${esc(handbook.title || "Employee Handbook")}</b>
            <span>${esc([handbook.summary, updated, fileSize(handbook.file_size)].filter(Boolean).join(" · "))}</span>
            <span class="go">Open the handbook &nearr;</span></span></a>`
      : `<div class="card"><b>Employee Handbook</b><p class="note" style="margin-bottom:0">${
          companyDocsError && /does not exist|schema cache/i.test(companyDocsError)
            ? "Not switched on yet."
            : "Not uploaded yet. An owner adds it on the admin page."}</p></div>`)
    + `<button type="button" class="link-card" data-view="mycerts"
        style="width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer;${lit("slate")}">
        <span class="well">${icon("checkCircle")}</span>
        <span><b>My Certifications</b><span>Your forklift card, crane and rigging, EPA 609, and any others you hold, with when each runs out.</span>
          <span class="go">${attention ? `${attention} need${attention === 1 ? "s" : ""} attention &rarr;` : "Open your certifications &rarr;"}</span></span></button>`
    + `<button type="button" class="link-card" data-inv-open=""
        style="width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer;${lit("teal")}">
        <span class="well">${icon("box")}</span>
        <span><b>Personal Inventory</b><span>${isAdmin()
          ? "Your tools and equipment and what they're worth, and the lists of the people you look after."
          : "Your tools and equipment, on the truck or in the shop, and what they're worth."}</span>
          <span class="go">Open the inventory &rarr;</span></span></button>`);
}

function payrollView() {
  const head = hero("Payroll Calendar", "Paydays, the periods they cover, and paid holidays.");
  if (!payroll.length) return head + comingSoon("The payroll calendar hasn't been uploaded yet.");

  const today = todayISO();
  const upcoming = payroll.filter(p => p.payday && p.payday >= today);
  const past = payroll.filter(p => !p.payday || p.payday < today);
  const next = upcoming[0];
  const days = next ? Math.round((new Date(next.payday + "T00:00:00") - new Date(today + "T00:00:00")) / 86400000) : 0;
  const row = (p) => `<tr><td>${esc(p.number)}</td><td><b>${fmtDate(p.payday)}</b></td>
    <td>${fmtDate(p.period_start)} – ${fmtDate(p.period_end)}</td><td>${esc(p.holiday || "")}</td></tr>`;
  const table = (rows) => `<div style="overflow-x:auto"><table>
    <thead><tr><th>#</th><th>Payday</th><th>Pay period</th><th>Paid holiday</th></tr></thead>
    <tbody>${rows.map(row).join("")}</tbody></table></div>`;

  return head
    + (next ? `<div class="payday-card"><small>Next payday</small>
        <strong>${new Date(next.payday + "T00:00:00").toLocaleDateString(undefined,
          { weekday: "long", month: "long", day: "numeric" })}</strong>
        <span>${days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`} · covers
          ${fmtDate(next.period_start)} – ${fmtDate(next.period_end)}</span></div>` : "")
    + `<div class="card"><h2>Upcoming paydays</h2>${upcoming.length ? table(upcoming)
        : `<p class="note">No more paydays on this calendar.</p>`}</div>`
    + (holidays.length ? `<div class="card"><h2>Paid holidays</h2><div style="overflow-x:auto"><table>
        <tbody>${holidays.map(h => `<tr><td>${esc(h.name)}</td>
          <td style="text-align:right;color:var(--muted)">${esc(h.hours || "")}</td></tr>`).join("")}</tbody>
        </table></div></div>` : "")
    + (past.length ? `<details class="ticket"><summary><b>Past paydays</b>
        <span class="note"> · ${past.length}</span></summary><div class="inner">${table(past.reverse())}</div></details>` : "");
}

// ---------------------------------------------------------------- payroll

// Both files arrive as a spreadsheet. Reading them into rows-of-cells here
// means the importers (the one below, and Who Does What's) don't care which format was dropped.
async function rowsFromFile(file) {
  if (/\.csv$/i.test(file.name) || file.type === "text/csv") {
    return sheetWords(parseCSV(await file.text()));
  }
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  // raw:true keeps dates as Excel serial numbers, which excelDate below turns
  // into real dates. Letting SheetJS format them gives locale-dependent text.
  return sheetWords(XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" }));
}

// Excel counts days from 1899-12-30 — the offset that absorbs its 1900
// leap-year bug. Anything outside a sane range isn't a date.
function excelDate(value) {
  const serial = typeof value === "number" ? value : parseFloat(value);
  if (!isFinite(serial) || serial < 30000 || serial > 60000) return null;
  const ms = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

const cell = (row, index) => String((row && row[index]) ?? "").trim();

async function importPayroll(file) {
  const result = $("payrollResult");
  const say = (html, cls) => { result.innerHTML = `<p class="${cls}">${html}</p>`; };

  let rows;
  try { rows = await rowsFromFile(file); }
  catch (e) { return say(`Couldn't read that file: ${esc(e.message)}`, "error"); }

  const headerIndex = rows.findIndex(r =>
    (r || []).some(c => String(c).trim().toLowerCase() === "payroll #"));
  if (headerIndex === -1) {
    return say("No <b>Payroll #</b> header found in that sheet.", "error");
  }

  const header = rows[headerIndex].map(c => String(c).trim().toLowerCase());
  const at = (name) => header.indexOf(name);
  const columns = {
    number: at("payroll #"),
    start: at("pay period start"),
    end: at("pay period end"),
    holiday: at("paid holiday"),
    payday: at("payday")
  };

  const periods = [];
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const number = parseInt(cell(row, columns.number), 10);
    if (!Number.isFinite(number)) break;   // the calendar has run out

    const start = excelDate(row[columns.start]) || toISODate(cell(row, columns.start));
    const end = excelDate(row[columns.end]) || toISODate(cell(row, columns.end));

    let holidayCell = row[columns.holiday];
    let payday = excelDate(row[columns.payday]) || toISODate(cell(row, columns.payday));
    let holiday = String(holidayCell ?? "").trim();

    // In the real workbook the Payday sometimes sits one column left, where
    // Paid Holiday would be, because that cell was left empty. A date in the
    // holiday column and nothing in the payday column means exactly that.
    const holidayAsDate = excelDate(holidayCell);
    if (!payday && holidayAsDate) { payday = holidayAsDate; holiday = ""; }
    if (holidayAsDate) holiday = "";

    periods.push({
      year: parseInt((payday || end || start || "").slice(0, 4), 10) || new Date().getFullYear(),
      number, period_start: start, period_end: end, payday,
      holiday: holiday || null
    });
  }

  if (!periods.length) return say("No pay periods found under that header.", "error");

  // The paid-holidays block sits below the calendar on the same sheet.
  const blockStart = rows.findIndex(r =>
    (r || []).some(c => String(c).trim().toLowerCase() === "paid holidays"));
  const list = [];
  if (blockStart !== -1) {
    for (let i = blockStart + 1; i < rows.length; i++) {
      const row = rows[i] || [];
      const name = row.map(c => String(c ?? "").trim()).find(v => /\d{1,2}\/\d{1,2}\/\d{4}/.test(v));
      if (!name) {
        // "*Observed" and the quarterly block mark the end of the holidays.
        if (row.some(c => /observed|quarterly/i.test(String(c)))) break;
        continue;
      }
      const hours = row.map(c => String(c ?? "").trim())
        .find(v => /hrs$/i.test(v) || /^\d{1,2}$/.test(v)) || null;
      list.push({ year: periods[0].year, name, hours, sort_order: (list.length + 1) * 10 });
    }
  }

  // A payday normally lands within a few days of the period it pays for. One
  // that doesn't is a typo in the workbook — the 2026 sheet has two — and
  // showing a wrong date to the whole company is worse than saying so here.
  const suspect = periods.filter(p => {
    if (!p.payday || !p.period_end) return false;
    const gap = (new Date(p.payday) - new Date(p.period_end)) / 86400000;
    return gap < 0 || gap > 30;
  });

  say(`Importing ${periods.length} pay periods…`, "note");

  // Both tables move inside one database transaction, so a bad row leaves the
  // old calendar standing rather than emptying it.
  const { error } = await db.rpc("replace_payroll", { periods, holidays: list });
  if (error) return say(esc(error.message), "error");

  await loadAll();
  renderPayroll();

  say(`Imported ${periods.length} pay periods and ${list.length} paid holidays.`
    + (suspect.length ? `</p><p class="error">Check these in the spreadsheet — the
       payday doesn't line up with the period, which usually means the year is
       wrong in that cell: ` + suspect.map(p =>
         `#${p.number} pays ${p.payday}`).join(", ") : ""), "ok");
}

function renderPayroll() {
  const box = $("payrollSummary"), tiles = $("payrollTiles");
  if (!box || !tiles) return;
  const next = payroll.find(p => p.payday && p.payday >= todayISO());
  const last = payroll.filter(p => p.payday).map(p => p.payday).sort().pop();
  const left = payroll.filter(p => p.payday && p.payday >= todayISO()).length;
  tiles.innerHTML = `<div class="sx-tiles" style="--n:3">
    ${cabTile("Next payday", next ? esc(fmtDate(next.payday).replace(/, \d+$/, "")) : "None",
      next ? `for ${esc(fmtDate(next.period_start))} – ${esc(fmtDate(next.period_end))}` : payroll.length ? "This calendar has run out" : "Nothing uploaded yet",
      { colour: next ? "ember" : "amber", hot: !next })}
    ${cabTile("Pay periods", sxNum(payroll.length), left && left <= 4 ? `${left} left, the last on ${esc(fmtDate(last))}` : last ? `to ${esc(fmtDate(last))}` : "on the calendar",
      { colour: left && left <= 4 ? "amber" : "teal" })}
    ${cabTile("Paid holidays", sxNum(holidays.length), "listed under the calendar", { colour: "green" })}
  </div>`;
  box.style.cssText = lit("ember");
  box.innerHTML = `<header><h3>In the app now</h3><span>${payroll.length ? `${payroll.length} pay periods` : "Nothing yet"}</span></header>
    ${!payroll.length ? `<p class="sx-empty">Nothing uploaded yet. HR's Payroll Calendar fills in as soon as you drop one above.</p>` : `
    <div class="lc-scroll"><table class="lc-table">
      <thead><tr><th>#</th><th>Period</th><th>Payday</th><th>Holiday</th></tr></thead>
      <tbody>${payroll.map(p => `<tr${p === next ? ` class="pyx-next"` : ""}>
        <td>${p.number}</td>
        <td>${fmtDate(p.period_start)} – ${fmtDate(p.period_end)}</td>
        <td><b>${fmtDate(p.payday)}</b>${p === next ? ` <span class="badge b-current">Next</span>` : ""}</td>
        <td>${esc(p.holiday || "—")}</td>
      </tr>`).join("")}</tbody></table></div>
    ${holidays.length ? `<h4>Paid holidays</h4><p class="pyx-days">${holidays.map(h =>
      `<span><b>${esc(h.name)}</b>${h.hours ? ` ${esc(h.hours)}` : ""}</span>`).join("")}</p>` : ""}`}`;
}

HOW_IT_WORKS.payroll = () => [
  ["Where it shows", [
    "Under HR, as the <b>Payroll Calendar</b>: every pay period with its payday, and the year's paid holidays. The home page counts down to the next payday.",
    "Everyone at the company sees the same calendar. Nothing about what anyone earns is in Agri-Barn."]],
  ["The spreadsheet", [
    `Excel or CSV, with one row of headings: <b>${PAYROLL_COLUMNS.join("</b>, <b>")}</b>. Anything above that row is skipped.`,
    "A pay period a row, until the first row whose payroll number is empty.",
    "Paid holidays go under the calendar, on the same sheet, below a line that says <b>Paid Holidays</b>: each one's name with its date, like Memorial Day 5/25/2026, and its hours beside it.",
    "<b>Download a blank sheet</b> has all of that set out with a few rows to copy."]],
  ["Uploading", [
    "<b>It's saved as soon as you drop it</b>, and it replaces the whole calendar, so upload the full year each time.",
    "A file it can't read, or one with no pay periods, changes nothing: the calendar that's there stays.",
    "Afterward it lists any payday that comes before its pay period ends, or more than 30 days after. That's nearly always the wrong year typed in that cell. Correct it in the spreadsheet and drop it again."]],
  ["Correcting one date", [
    "<b>Download what's in the app now</b> gives you the calendar in the same columns. Change the cell, save it, and drop it back.",
    "Phones pick up the new calendar the next time the app is opened."]],
  ["Next year", [
    "The tiles turn amber when four paydays or fewer are left. Upload the new year's then: include the last few pay periods of this one if you still want them shown."]]
];

// ---------------------------------------------------------------- employee handbook
//
// One PDF in the company-docs bucket, and one row in company_documents
// (migration 0046). A new upload is stored under a new name so phones can tell
// it apart from the copy they already saved; the old file is then removed.
// The admin tab, in the cab look: the PDF people read now and a box to drop a
// new one on, its wording, and how its card looks in HR.

const HANDBOOK_MAX_MB = 40;
let hbSaid = null;

function renderHandbook() {
  const box = $("handbookAdmin");
  if (!box) return;
  const handbook = companyDocs.find(d => d.id === "handbook");
  const said = hbSaid;
  hbSaid = null;
  if (companyDocsError) {
    box.innerHTML = `<div class="card"><p class="error">${/does not exist|schema cache/i.test(companyDocsError)
      ? "Run migration 0046_company_documents.sql in the SQL editor, then reload this page." : esc(companyDocsError)}</p></div>`;
    return;
  }
  const when = handbook && handbook.updated_at ? new Date(handbook.updated_at) : null;
  const days = when ? Math.floor((Date.now() - when) / 864e5) : null;
  box.innerHTML = `<div class="sx cab-admin hbx" style="${lit("green")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">App content · Employee Handbook</span>
        <h2>The employee handbook</h2>
        <p>One PDF everyone at ${esc(companyName())} reads in the app's HR tab and on this page. Phones keep a copy to read
          offline, and fetch the new one the next time the handbook opens with signal.</p>
      </div>
    </section>
    <div class="sx-tiles" style="--n:3">
      ${cabTile("The handbook", handbook ? "Up" : "Not yet", handbook ? esc(handbook.title || "Employee Handbook") : "Nobody can read it until it's uploaded",
        { colour: handbook ? "green" : "amber", hot: !handbook })}
      ${cabTile("Uploaded", when ? esc(when.toLocaleDateString("en-US", { month: "short", day: "numeric" })) : "—",
        when ? esc(`${when.getFullYear()} · ${days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`}`) : "Nothing yet", { colour: "slate" })}
      ${cabTile("Size", handbook ? esc(fileSize(handbook.file_size) || "—") : "—", `Up to ${HANDBOOK_MAX_MB} MB`, { colour: "steel" })}
    </div>

    <section class="sx-panel cs-form" id="hbEditor" style="${lit("green")}">
      <header><h3>${handbook ? "The handbook people read" : "Upload the handbook"}</h3>
        <span>${handbook ? esc([fileSize(handbook.file_size), when ? `uploaded ${when.toLocaleString()}` : ""].filter(Boolean).join(" · ")) : "A PDF"}</span></header>
      <div class="cab-said" id="hbSaid">${said ? `<p class="msg ${said.bad ? "error" : "ok"}" role="status">${esc(said.text)}</p>` : `<p class="msg" role="status"></p>`}</div>
      <div class="cab-split">
        <div>
          <h4>The PDF</h4>
          <div class="cab-drop" id="handbookDrop">
            <span class="cab-well" aria-hidden="true">${icon(handbook ? "doc" : "plus", 20)}</span>
            <span class="cab-drop-text"><b>${handbook ? "Drop a new handbook here to replace it" : "Drop the handbook PDF here"}</b>
              <small>Up to ${HANDBOOK_MAX_MB} MB. It goes up as soon as it's dropped${handbook ? ", and replaces the one people read now, everywhere" : ""}.</small></span>
            <span class="cab-drop-do">
              ${handbook && handbookURL ? `<a class="pdf" href="${esc(handbookURL)}" target="_blank" rel="noopener">Open the one people read &nearr;</a>` : ""}
              <button type="button" class="pdf" data-act="handbook-pick">${handbook ? "Replace it" : "Choose a PDF"}</button></span>
          </div>
          <input id="handbookFile" type="file" class="hidden" accept="application/pdf,.pdf">
          <h4>The wording</h4>
          <div class="fields">
            <div class="wide"><label for="handbookTitle">Title</label>
              <input type="text" id="handbookTitle" maxlength="120" placeholder="Employee Handbook" value="${esc(handbook ? handbook.title : "")}"></div>
            <div class="wide"><label for="handbookSummary">A line under it</label>
              <input type="text" id="handbookSummary" maxlength="300" placeholder="Pay, time off, conduct and benefits." value="${esc(handbook ? handbook.summary : "")}"></div>
          </div>
          ${handbook ? "" : `<p class="note">Saved with the PDF when it's uploaded.</p>`}
        </div>
        <aside class="cab-preview"><h4>How it looks</h4><div id="hbPreview">${hbPreviewHtml(true)}</div>
          <p class="note">The card in HR, in the app and on this page.</p></aside>
      </div>
      <div class="row cs-save" id="hbSaveRow">
        ${handbook ? `<button type="button" data-act="handbook-save-text" id="hbSaveBtn" disabled>Save the wording</button>` : ""}
        <span class="msg" id="handbookMsg" role="status"></span>
      </div>
    </section>
  </div>`;
}

// The card in HR, as it reads with what's typed now.
function hbPreviewHtml(saved) {
  const handbook = companyDocs.find(d => d.id === "handbook");
  const typed = !saved && $("handbookTitle");
  const title = (typed ? $("handbookTitle").value.trim() : handbook && handbook.title) || "Employee Handbook";
  const summary = typed ? $("handbookSummary").value.trim() : handbook ? handbook.summary || "" : "";
  const updated = handbook && handbook.updated_at ? `Updated ${new Date(handbook.updated_at).toLocaleDateString()}` : "";
  return `<div class="hb-card${handbook ? "" : " none"}">${icon("doc", 22)}<span><b>${esc(title)}</b>
    <span>${esc([summary, updated, handbook ? fileSize(handbook.file_size) : ""].filter(Boolean).join(" · ") || "Not uploaded yet")}</span>
    <span class="go">Open the handbook &nearr;</span></span></div>`;
}

async function uploadHandbook(file) {
  const say = (text, bad) => speak($("hbSaveRow"), text, bad);
  if (!/pdf$/i.test(file.name) && file.type !== "application/pdf") {
    return say(`${file.name} isn't a PDF. The handbook needs to be one.`, true);
  }
  if (file.size > HANDBOOK_MAX_MB * 1024 * 1024) return say(`That file is ${fileSize(file.size)}; the most is ${HANDBOOK_MAX_MB} MB.`, true);

  const previous = companyDocs.find(d => d.id === "handbook");
  const path = `handbook/${Date.now()}.pdf`;
  $("handbookDrop").classList.add("picked");
  say(`Uploading ${file.name} (${fileSize(file.size)})…`, false);
  const { error: uploadError } = await db.storage.from("company-docs")
    .upload(path, file, { contentType: "application/pdf", upsert: false });
  if (uploadError) return say(uploadError.message, true);

  const row = {
    id: "handbook",
    title: ($("handbookTitle").value || "").trim() || (previous && previous.title) || "Employee Handbook",
    summary: ($("handbookSummary").value || "").trim() || (previous && previous.summary) || "",
    file_path: path,
    file_size: file.size
  };
  const { data, error } = await db.from("company_documents").upsert(row, { onConflict: "company_id,id" }).select();
  if (error || !data || !data.length) {
    await db.storage.from("company-docs").remove([path]);
    return say(error ? error.message : "Not saved: only an owner can upload the handbook.", true);
  }
  if (previous && previous.file_path && previous.file_path !== path) {
    await db.storage.from("company-docs").remove([previous.file_path]);
  }
  await loadCompanyDocs();
  hbSaid = { text: previous ? `Uploaded ${file.name}. It's the handbook everyone reads now; phones pick it up the next time it opens.`
    : `Uploaded ${file.name}. Everyone can read it in HR now.` };
  renderHandbook();
}

// Typing changes the card beside it, and the wording can be saved once it differs.
$("admin").addEventListener("input", (event) => {
  if (event.target.id !== "handbookTitle" && event.target.id !== "handbookSummary") return;
  $("hbPreview").innerHTML = hbPreviewHtml();
  const handbook = companyDocs.find(d => d.id === "handbook"), save = $("hbSaveBtn");
  if (handbook && save) {
    save.disabled = $("handbookTitle").value.trim() === (handbook.title || "") && $("handbookSummary").value.trim() === (handbook.summary || "");
  }
});

$("admin").addEventListener("change", (event) => {
  if (event.target.id !== "handbookFile") return;
  const file = event.target.files[0];
  event.target.value = "";
  if (file) uploadHandbook(file);
});
["dragenter", "dragover"].forEach(type => $("admin").addEventListener(type, (event) => {
  const drop = event.target.closest && event.target.closest("#handbookDrop");
  if (!drop) return;
  event.preventDefault();
  drop.classList.add("over");
}));
["dragleave", "drop"].forEach(type => $("admin").addEventListener(type, (event) => {
  const drop = event.target.closest && event.target.closest("#handbookDrop");
  if (!drop) return;
  if (type === "dragleave" && drop.contains(event.relatedTarget)) return;
  drop.classList.remove("over");
  if (type !== "drop") return;
  event.preventDefault();
  const file = event.dataTransfer.files[0];
  if (file) uploadHandbook(file);
}));

$("admin").addEventListener("click", async (event) => {
  if (event.target.closest('button[data-act="handbook-pick"]')) return $("handbookFile").click();
  const button = event.target.closest('button[data-act="handbook-save-text"]');
  if (!button) return;
  const say = (text, bad) => speak($("hbSaveRow"), text, bad);
  const handbook = companyDocs.find(d => d.id === "handbook");
  if (!handbook) return say("Upload the handbook first.", true);
  button.disabled = true;
  const { data, error } = await db.from("company_documents").update({
    title: ($("handbookTitle").value || "").trim() || "Employee Handbook",
    summary: ($("handbookSummary").value || "").trim()
  }).eq("id", "handbook").select();
  if (error || !data || !data.length) {
    button.disabled = false;
    return say(error ? error.message : "Not saved: only an owner can change this.", true);
  }
  await loadCompanyDocs();
  hbSaid = { text: "Saved the wording. The card in HR says it now." };
  renderHandbook();
});

HOW_IT_WORKS.handbook = () => [
  ["One handbook", [
    "There's one at a time, for the whole company. Dropping a new PDF on the box replaces it for everyone straight away, and the old one is deleted.",
    "Keep your own copy of each version, if you need to show what it said on a given day.",
    "A PDF, up to 40 MB."]],
  ["Where it shows", [
    "A card in HR, in the app and on this page. With no handbook uploaded, there's nothing to open.",
    "The title and the line under it are the card's words. <b>Save the wording</b> changes those and leaves the PDF alone. A line like \"Effective January 2027\" tells people it's the new one."]],
  ["Reading it", [
    "It opens as the PDF itself, so the phone's or the browser's own search finds a word in it.",
    "The app keeps a copy to read without signal, and fetches the new one the next time the handbook opens with signal."]],
  ["Who sees it", [
    "Everyone with an account at your company, and nobody else. Agri-Barn doesn't ask anyone to sign for it."]]
];
