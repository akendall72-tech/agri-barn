// The 609 Program page (migration 0205), for platform owners
//
// Prime Theory Labs' side of Section 609 certification: the photo IDs waiting
// to be checked, everyone registered in every company with their tests and
// certificates, the slides and question bank with every version kept, the wait
// between tries, the day EPA approved the program, and the log. Every question
// here is a platform_609*() function that refuses anyone else. A company gets
// the program with the switch on the Platform page (pf609Section, platform.js).
//
// An ID photo is shown only when it's asked for, and deleted as soon as it's
// been answered: s6pClearPhotos().

let s6p = null, s6pPeople = [], s6pLog = [], s6pError = null, s6pBusy = false, s6pMessage = "", s6pProblem = "";
let s6pFilter = "all", s6pFind = "", s6pOpenId = null, s6pPhotos = {}, s6pShow = null, s6pQuestions = null;

const s6pWaiting = () => s6pPeople.filter(r => r.id_status === "waiting");
const s6pCertificate = (r) => r.certificates.filter(c => !c.canceled_at).sort((a, b) => a.trial - b.trial)[0] || null;
const s6pCertified = (r) => { const c = s6pCertificate(r); return !!c && (!c.trial || !s6p.settings.epa_approved_on); };

async function loadProgram609() {
  if (!platformOwner) return;
  const [info, people, log] = await Promise.all([db.rpc("platform_609"), db.rpc("platform_609_people"), db.rpc("platform_609_log", { how_many: 60 })]);
  const failed = info.error || people.error || log.error;
  s6pError = !failed ? null : /platform_609|does not exist|schema cache/i.test(failed.message)
    ? "Run migration 0205_section_609_program.sql in the SQL editor, then reload this page." : failed.message;
  s6p = info.data || null;
  s6pPeople = people.data || [];
  s6pLog = log.data || [];
}

function program609View() {
  setTimeout(async () => { await loadProgram609(); s6pDraw(); s6pClearPhotos(true); });
  return hero("609 Program", "Prime Theory Labs' Section 609 certification: the IDs to check, everyone in it, the course and the test.")
    + `<div id="s6pBody">${s6pHtml()}</div>`;
}

function s6pDraw() {
  const box = $("s6pBody");
  if (!box) return;
  // What's being typed stays while the rest is drawn again. Once something has gone in, only the reasons do.
  const typed = [...box.querySelectorAll('input[type="text"], input[type="number"], input[type="date"]')]
    .filter(i => i.id && (i.id.startsWith("s6pWhy-") || !s6pMessage)).map(i => [i.id, i.value]);
  box.innerHTML = s6pHtml();
  typed.forEach(([id, value]) => { if ($(id)) $(id).value = value; });
  if (s6pShow === "slides") s6ShowSlide();
  if (noCompany()) renderAppNav(viewShown);
}

function s6pHtml() {
  if (!platformOwner) return `<div class="card"><p class="note">Only Prime Theory Labs opens this page.</p></div>`;
  if (s6pError) return `<div class="card"><p class="error">${esc(s6pError)}</p></div>`;
  if (!s6p) return `<p class="note">Loading…</p>`;
  const waiting = s6pWaiting(), certified = s6pPeople.filter(s6pCertified), official = !!s6p.settings.epa_approved_on;
  return `<div class="sx cab-admin" style="${lit("slate")}">
    <div class="sx-tiles" style="--n:4">
      ${cabTile("IDs to check", sxNum(waiting.length), waiting.length ? "their tests wait for this" : "none waiting",
        { colour: "amber", hot: waiting.length > 0, data: `data-s6p-filter="waiting"`, on: s6pFilter === "waiting" })}
      ${cabTile("Registered", sxNum(s6pPeople.length), "in every company", { colour: "slate", data: `data-s6p-filter="all"`, on: s6pFilter === "all" })}
      ${cabTile(official ? "Certified" : "Passed the trial", sxNum(certified.length), official ? "for real" : "samples, until EPA approves",
        { colour: "green", data: `data-s6p-filter="certified"`, on: s6pFilter === "certified" })}
      ${cabTile("EPA approval", official ? "Yes" : "Trial", official ? `since ${esc(newsDate(s6p.settings.epa_approved_on))}` : "certificates are samples", { colour: official ? "green" : "steel" })}
    </div>
    ${s6pMessage ? `<p class="pf-ok" role="status">${esc(s6pMessage)}</p>` : ""}
    ${s6pProblem ? `<p class="error" role="alert">${esc(s6pProblem)}</p>` : ""}
    ${waiting.length ? s6pChecksHtml(waiting) : ""}
    <div id="s6pPeople">${s6pPeopleHtml()}</div>
    ${s6pContentHtml()}
    ${s6pSettingsHtml()}
    ${s6pLogHtml()}
  </div>
  <div class="sx cab-admin how">${howPanel(S6P_HOW, HELP_PAGES.program609)}</div>`;
}

const S6P_HOW = [
  ["Switching it on", [
    "Each company has its own switch: Platform, open the company, <b>Section 609 program</b>. It's off until you turn it on.",
    "On, its people find it at the top of Online Courses on the web page. Nothing shows in the phone apps.",
    "Off again, nothing is deleted. Anyone who passed can still get their certificate."]],
  ["What a technician does", [
    "Registers with a photo of their ID, and gets an 8-digit Prime Theory Labs number that's never given to anyone else.",
    "Studies the slides, and says when they've finished. Nothing makes them open every slide.",
    "Takes the test once they've finished and you've approved their ID, in either order. They sign a statement first."]],
  ["Checking an ID", [
    "<b>Show the ID</b> opens the photo. Check the name against the one they registered, the face, and that it hasn't expired.",
    "Not approved, they read your reason and send a new photo. Either way the photo is deleted, and only who checked it and when is kept.",
    "Once it's approved their name can't change. If it has to, open them and ask for their ID again."]],
  ["The test", [
    "The database draws the questions, so many from each part, mixes up the choices, and marks it. The technician's page is never sent the right answers.",
    "Nobody can change a score or delete a test, you included. After one that wasn't passed, the next opens when the wait is over (Rules and EPA approval).",
    "Changing the wait counts for everyone at once. A new question bank is used for tests started after it's added."]],
  ["Trial, then real", [
    "Until you enter the day EPA approved the program, every certificate is a sample and goes on nobody's training record.",
    "From then on, a pass is a real certification and puts EPA 609 on their training record, unless there's one there already. Whoever only passed the trial takes the test again."]],
  ["Records", [
    "They're Prime Theory Labs', not a company's. Its owners and admins can't see an ID, an answer or a score.",
    "Tests and certificates stay when a company leaves or somebody deletes their account.",
    "<b>Download the records</b> makes a spreadsheet of every person and test, for EPA or your own files.",
    "Every version of the slides and questions is kept, with your note on what changed: that's what the review for EPA every two years needs."]]
];

// ---- the IDs waiting ------------------------------------------------------------------------

function s6pChecksHtml(waiting) {
  return `<section class="sx-panel" style="${lit("amber")}">
      <header><h3>IDs to check</h3><span>${waiting.length}</span></header>
      <div class="s6p-checks">${waiting.map(r => {
        const photo = s6pPhotos[r.id], off = s6pBusy ? " disabled" : "";
        return `<article class="s6p-check">
          <div class="s6p-who"><b>${esc(r.legal_name)} <span class="s6p-num s6p-soft">${esc(r.number)}</span></b>
            <span>${esc(S6_IDS[r.id_kind] || "Photo ID")}, sent ${esc(s6Time(r.id_sent_at))}</span>
            <span>${esc([r.employer, r.city, r.state].filter(Boolean).join(", "))}${r.company_name && r.company_name !== r.employer ? ` (${esc(r.company_name)})` : ""}</span>
            ${r.contact ? `<span>${esc(r.contact)}</span>` : ""}
            ${Number(r.same_name) ? `<span class="s6p-warn">${s6Count(Number(r.same_name), "other person is", "other people are")} registered under this name. Make sure it isn't the same person twice.</span>` : ""}</div>
          <div class="s6p-photo">${photo ? `<img src="${esc(photo)}" alt="The ID ${esc(r.legal_name)} sent">`
            : r.id_photo_path ? `<button type="button" class="ghost" data-s6p-photo="${esc(r.id)}"${off}>Show the ID</button>` : `<span class="note">No photo.</span>`}</div>
          <div class="s6p-answer">
            <button type="button" class="green" data-s6p-yes="${esc(r.id)}"${off || (photo ? "" : " disabled")}>Approve</button>
            ${photo ? "" : `<p class="note">Look at the ID first.</p>`}
            <label for="s6pWhy-${esc(r.id)}">Or say what's wrong with it</label>
            <input type="text" id="s6pWhy-${esc(r.id)}" maxlength="500" placeholder="The name is too blurry to read">
            <button type="button" class="pf-danger" data-s6p-no="${esc(r.id)}"${off}>Don't approve</button></div>
        </article>`; }).join("")}</div>
    </section>`;
}

async function s6pShowPhoto(id) {
  const r = s6pPeople.find(x => x.id === id);
  if (!r) return;
  s6pProblem = "";
  const { data, error } = await db.storage.from("course-609-ids").download(r.id_photo_path);
  if (error || !data) s6pProblem = "The photo couldn't be opened. If it's gone, say so below and they'll send it again.";
  else s6pPhotos[id] = URL.createObjectURL(data);
  s6pDraw();
}

function s6pForgetPhotos() {
  Object.values(s6pPhotos).forEach(url => URL.revokeObjectURL(url));
  s6pPhotos = {};
}

// Deletes every photo that's been answered, or was never sent in, then has the
// database see that they're gone and write down when. Quiet about it, unless
// some won't go.
async function s6pClearPhotos(quiet) {
  if (s6pError || !platformOwner) return;
  const { data, error } = await db.rpc("platform_609_old_photos");
  const old = (data || []).map(x => typeof x === "string" ? x : Object.values(x)[0]);
  if (error || (!old.length && quiet)) return;
  if (old.length) await db.storage.from("course-609-ids").remove(old);
  const { data: left, error: failed } = await db.rpc("platform_609_photos_gone");
  if (failed || left > 0) s6pProblem = "An ID photo that's been checked couldn't be deleted. Reload this page to try again.";
  await loadProgram609();
  s6pDraw();
}

// ---- everyone -------------------------------------------------------------------------------

function s6pStanding(r) {
  const cert = s6pCertificate(r), why = r.test.why;
  return cert && s6pCertified(r) ? { tag: "cab-tag-green", says: cert.trial ? "Passed the trial" : "Certified" }
    : r.certificates.some(c => c.canceled_at) && r.id_status === "declined" ? { tag: "cab-tag-off", says: "Canceled" }
    : r.id_status === "waiting" ? { tag: "", says: r.course_done_at ? "ID to check, course finished" : "ID to check" }
    : r.id_status === "declined" ? { tag: "cab-tag-off", says: "Asked for a new ID" }
    : why === "course" ? { tag: "cab-tag-quiet", says: "Studying" }
    : why === "going" ? { tag: "cab-tag-teal", says: "Taking the test" }
    : why === "wait" ? { tag: "cab-tag-quiet", says: `Next test ${s6Time(r.test.opens_at)}` }
    : { tag: "cab-tag-teal", says: "Test open" };
}

function s6pPeopleHtml() {
  const words = s6pFind.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = s6pPeople.filter(r => s6pFilter === "waiting" ? r.id_status === "waiting" : s6pFilter !== "certified" || s6pCertified(r))
    .filter(r => { const all = [r.legal_name, r.number, r.employer, r.company_name, r.city, r.state].join(" ").toLowerCase(); return words.every(w => all.includes(w)); });
  return `<section class="sx-panel" style="${lit("slate")}">
      <header><h3>${s6pFilter === "waiting" ? "Waiting on an ID" : s6pFilter === "certified" ? "Passed" : "Everyone registered"}</h3><span>${rows.length}</span></header>
      <div class="cab-filters"><input type="search" id="s6pFind" placeholder="Name, number or company" aria-label="Find somebody" value="${esc(s6pFind)}">
        <button type="button" class="ghost" data-s6p-csv${s6pPeople.length ? "" : " disabled"}>Download the records</button></div>
      ${!rows.length ? `<p class="sx-empty">${s6pPeople.length ? "Nobody here matches." : "Nobody has registered yet. Switch the program on for a company on the Platform page."}</p>`
        : `<div class="lc-scroll grows"><table class="lc-table cab-list"><thead><tr><th>Name</th><th>Company</th><th>Stands at</th><th></th></tr></thead>
        <tbody>${rows.map(r => { const s = s6pStanding(r), open = s6pOpenId === r.id;
          return `<tr class="${open ? "open" : ""}"><td><b>${esc(r.legal_name)}</b><span class="s6p-num s6p-under">${esc(r.number)}</span></td><td>${esc(r.company_name || r.employer)}</td>
            <td><span class="cab-tag ${s.tag}">${esc(s.says)}</span></td><td class="pl-do">${cabEdit(`data-s6p-open="${esc(r.id)}"`, open).replace(">Edit<", ">Open<")}</td></tr>
            ${open ? `<tr class="editor"><td colspan="4">${s6pPersonHtml(r)}</td></tr>` : ""}`; }).join("")}</tbody></table></div>`}
    </section>`;
}

function s6pPersonHtml(r) {
  const cert = s6pCertificate(r), off = s6pBusy ? " disabled" : "", id = esc(r.id);
  const facts = [["Employer", r.employer], ["Where", `${r.city}, ${r.state}`], ["Email or phone", r.contact || "Removed with their account"],
    ["Registered", s6Time(r.registered_at)], ["Translator", r.translator ? "Yes" : "No"],
    ["Course", r.course_done_at ? `Said they'd finished ${s6Time(r.course_done_at)}` : "Not finished"],
    ["ID", r.id_status === "waiting" ? `${S6_IDS[r.id_kind] || "Photo ID"}, waiting`
      : `${r.id_status === "approved" ? "Approved" : "Not approved"} ${s6Time(r.id_decided_at)}${r.id_decided_by_name ? ` by ${r.id_decided_by_name}` : ""}`],
    r.id_status === "declined" && ["Why", r.id_reason],
    ["ID photo", r.photo_deleted_at ? `Deleted ${s6Time(r.photo_deleted_at)}` : r.id_status === "waiting" ? "Kept until it's checked" : "To be deleted"]].filter(Boolean);
  return `<dl class="s6-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
    ${r.tests.length ? `<h4 class="sub">Tests</h4><ul class="s6p-tests">${r.tests.map(t => `<li><b>${t.finished_at ? `${t.score} of ${t.total}, ${t.passed ? "passed" : "not passed"}` : "Not handed in yet"}</b>
        <span>${esc(s6Time(t.finished_at || t.signed_at))}${t.trial ? ", trial" : ""}${t.translator ? ", with a translator" : ""}. Signed ${esc(t.signed_name)}. Questions version ${t.question_version}.</span>
        ${(t.topics || []).length ? `<small>${t.topics.map(x => `${esc(x.name)} ${x.right} of ${x.of}`).join(" · ")}</small>` : ""}</li>`).join("")}</ul>` : ""}
    ${r.certificates.length ? `<h4 class="sub">Certificates</h4><ul class="s6p-tests">${r.certificates.map(c => `<li><b>${c.trial ? "Sample" : "Certified"} ${esc(newsDate(c.certified_on))}</b>
        ${c.canceled_at ? `<span>Canceled ${esc(s6Day(c.canceled_at))} by ${esc(c.canceled_by_name)}: ${esc(c.canceled_why)}</span>` : ""}</li>`).join("")}</ul>` : ""}
    ${cert ? `<div class="row"><button type="button" class="ghost" data-s6p-pdf="certificate" data-s6p-of="${id}">Certificate</button>
      <button type="button" class="ghost" data-s6p-pdf="card" data-s6p-of="${id}">Wallet card</button></div>` : ""}
    ${r.id_status === "approved" || cert ? `<div class="pf-switch"><div><label for="s6pAct-${id}">Why</label>
        <input type="text" id="s6pAct-${id}" maxlength="500" placeholder="${cert ? "Their statement wasn't true" : "Their name changed"}">
        <p class="note">They read this. ${cert ? "Canceling can't be undone: they'd send their ID and pass again. A real one also comes off their training record."
          : "Asking again closes their test until you've approved the new photo."}</p></div>
        ${cert ? `<button type="button" class="pf-danger" data-s6p-cancel="${id}"${off}>Cancel certificate</button>`
          : `<button type="button" class="ghost" data-s6p-again="${id}"${off}>Ask for their ID again</button>`}</div>` : ""}`;
}

function s6pRecords() {
  const at = (iso) => iso ? new Date(iso).toLocaleString("sv-SE").slice(0, 16) : "";
  const rows = [["ID number", "Legal name", "Employer", "City", "State", "Email or phone", "Company", "Registered", "Course taken", "Course finished",
    "ID status", "ID checked", "ID checked by", "ID photo deleted", "Test signed", "Signed name", "Test finished", "Score", "Questions", "Passed", "Trial", "Translator",
    "Questions version", "Certified", "Certificate canceled", "Why canceled"]];
  s6pPeople.forEach(r => (r.tests.length ? r.tests : [null]).forEach(t => {
    const cert = t && t.passed ? r.certificates.find(c => c.trial === t.trial && Math.abs(new Date(c.issued_at) - new Date(t.finished_at)) < 60000) : null;
    rows.push([r.number, r.legal_name, r.employer, r.city, r.state, r.contact, r.company_name, at(r.registered_at), r.taken === "in_person" ? "In person" : "Online",
      at(r.course_done_at), r.id_status, r.id_status === "waiting" ? "" : at(r.id_decided_at), r.id_decided_by_name, at(r.photo_deleted_at),
      ...(t ? [at(t.signed_at), t.signed_name, at(t.finished_at), t.score ?? "", t.total, t.finished_at ? t.passed ? "Yes" : "No" : "", t.trial ? "Yes" : "No",
        t.translator ? "Yes" : "No", t.question_version, cert ? cert.certified_on : "", cert ? at(cert.canceled_at) : "", cert ? cert.canceled_why : ""] : [])]);
  }));
  // Typed by whoever registered, and opened in a spreadsheet: a formula stays words.
  return rows.map(row => row.map(cell => /^[=+\-@\t\r]/.test(String(cell ?? "")) ? `'${cell}` : cell));
}

// ---- the course and the test ----------------------------------------------------------------

function s6pContentHtml() {
  const t = s6p.test, off = s6pBusy ? " disabled" : "";
  return `<section class="sx-panel" style="${lit("teal")}">
      <header><h3>Course and test</h3></header>
      <div class="s6p-two">
        <div><h4>Course</h4><p>${s6p.slides ? s6Count(s6p.slides, "slide", "slides") : "No slides yet. Add slides.json below."}</p>
          ${s6p.slides ? `<button type="button" class="ghost" data-s6p-show="slides" aria-expanded="${s6pShow === "slides"}">${s6pShow === "slides" ? "Close the course" : "Look through it"}</button>` : ""}</div>
        <div><h4>Test</h4>${t ? `<p>${t.topics.reduce((n, x) => n + x.draw, 0)} questions from a bank of ${t.bank}, and ${t.pass} right passes</p>
          <ul class="s6p-topics">${t.topics.map(x => `<li>${esc(x.name)}<b>${x.draw} of ${x.bank}</b></li>`).join("")}</ul>
          <button type="button" class="ghost" data-s6p-show="questions" aria-expanded="${s6pShow === "questions"}">${s6pShow === "questions" ? "Close the questions" : "Read the questions and answers"}</button>`
          : `<p>No questions yet. Add questions.json below.</p>`}</div>
      </div>
      ${s6pShow === "slides" && s6Deck ? `<div id="s6Deck" class="s6p-open">${s6DeckHtml()}</div>` : ""}
      ${s6pShow === "questions" && s6pQuestions ? `<ol class="s6p-bank s6p-open">${s6pQuestions.questions.map(q => `<li><b>${esc(q.q)}</b>
          <ul>${q.options.map((o, i) => `<li${i === q.answer ? ` class="right"` : ""}>${esc(o)}${i === q.answer ? `<span class="s6-hidden"> (right)</span>` : ""}</li>`).join("")}</ul>
          <small>${esc([q.id, (s6pQuestions.topics.find(x => x.id === q.topic) || {}).name, q.why, q.source].filter(Boolean).join(" · "))}</small></li>`).join("")}</ol>` : ""}
      <h4>Add a new version</h4>
      <div class="pf-fields">
        <div><label for="s6pFile">slides.json or questions.json</label><input type="file" id="s6pFile" accept="application/json,.json"></div>
        <div><label for="s6pNote">What changed</label><input type="text" id="s6pNote" maxlength="500" placeholder="Recovery steps put right after the expert's review"></div>
      </div>
      <div class="pf-actions"><button type="button" data-s6p-add${off}>Add it</button>
        <span class="note">People see it at once. A test already started keeps its questions.</span></div>
      ${s6p.versions.length ? `<ul class="pf-log s6p-versions">${s6p.versions.map(v => `<li><span>${v.kind === "slides" ? "Slides" : "Questions"}, version ${v.version}${v.note ? `: ${esc(v.note)}` : ""}</span>
        <small>${esc(s6Time(v.added_at))}${v.added_by_name ? ` · ${esc(v.added_by_name)}` : ""}</small></li>`).join("")}</ul>` : ""}
    </section>`;
}

async function s6pAddContent() {
  const file = $("s6pFile").files[0], note = $("s6pNote").value.trim();
  s6pMessage = "";
  let content = null;
  try { content = file ? JSON.parse(await file.text()) : null; } catch { content = null; }
  const what = content && { "609-slides": "slides", "609-questions": "questions" }[content.kind];
  s6pProblem = !file ? "Choose the file first." : !what ? "That isn't the course's slides.json or questions.json." : "";
  if (s6pProblem) return s6pDraw();
  s6pRun(async () => {
    const saved = await db.rpc("platform_609_save_content", { what, content, why: note });
    if (!saved.error) { if (what === "slides") s6Deck = null; else s6pQuestions = null; s6pShow = null; }
    return saved;
  }, `The ${what} are in.`);
}

async function s6pShowContent(what) {
  s6pProblem = s6pMessage = "";
  if (s6pShow === what) { s6pShow = null; return s6pDraw(); }
  if (what === "slides") { s6At = 0; s6pProblem = await s6LoadDeck(); }
  else if (!s6pQuestions) {
    const { data, error } = await db.rpc("platform_609_questions");
    s6pProblem = error ? error.message : "";
    s6pQuestions = data || null;
  }
  s6pShow = s6pProblem ? null : what;
  s6pDraw();
}

function s6pSettingsHtml() {
  const s = s6p.settings;
  return `<section class="sx-panel" style="${lit(s.epa_approved_on ? "green" : "steel")}">
      <header><h3>Rules and EPA approval</h3></header>
      <div class="pf-fields">
        <div><label for="s6pHours">Hours to wait after a test that wasn't passed</label><input type="number" id="s6pHours" min="0" max="720" step="1" value="${Number(s.retry_hours)}">
          <p class="note">0 is no wait. Up to 720, which is 30 days.</p></div>
        <div><label for="s6pApproved">EPA approved the program on</label><input type="date" id="s6pApproved" max="${esc(todayISO())}" value="${esc(s.epa_approved_on || "")}">
          <p class="note">Leave it empty until EPA has approved it in writing. From then on, passing certifies people for real.</p></div>
        <div class="pf-wide"><label for="s6pEpaNote">Note on the approval</label><input type="text" id="s6pEpaNote" maxlength="300" value="${esc(s.epa_note || "")}" placeholder="The letter's date and number"></div>
      </div>
      <div class="pf-actions"><button type="button" data-s6p-save${s6pBusy ? " disabled" : ""}>Save</button></div>
    </section>`;
}

function s6pSave() {
  const hours = $("s6pHours").value.trim(), on = $("s6pApproved").value || null, was = s6p.settings.epa_approved_on;
  s6pMessage = "";
  s6pProblem = !/^\d+$/.test(hours) || Number(hours) > 720 ? "The wait is 0 to 720 hours." : "";
  if (s6pProblem) return s6pDraw();
  if (on && !was && !confirm(`Has EPA approved the program, on ${newsDate(on)}? From now on, passing the test certifies people for real and goes on their training record.`)) return;
  if (!on && was && !confirm("Go back to a trial? Tests started from now on give only samples. Certificates already issued stay as they are.")) return;
  const approval_note = $("s6pEpaNote").value.trim();
  s6pRun(() => db.rpc("platform_609_save_settings", { hours: Number(hours), approved_on: on, approval_note }), "Saved.");
}

function s6pLogHtml() {
  const says = (l) => { const d = l.detail || {};
    return [l.what[0].toUpperCase() + l.what.slice(1), d.score != null && `${d.score} of ${d.total}`, d.trial === true && "trial", d.version && `version ${d.version}`,
      d.hours != null && s6Count(d.hours, "hour", "hours"), d.approved_on && newsDate(d.approved_on), d.why || d.note].filter(Boolean).join(", "); };
  return `<section class="sx-panel" style="${lit("steel")}">
      <header><h3>What's happened</h3></header>
      ${!s6pLog.length ? `<p class="sx-empty">Nothing yet.</p>` : `<ul class="pf-log s6p-log">${s6pLog.map(l => `<li><span>${esc(says(l))}${l.legal_name ? ` · <b>${esc(l.legal_name)}</b>` : ""}</span>
        <small>${esc(s6Time(l.at))}${l.by_name ? ` · ${esc(l.by_name)}` : ""}</small></li>`).join("")}</ul>`}
    </section>`;
}

async function s6pRun(work, done, photos) {
  s6pBusy = true; s6pMessage = s6pProblem = ""; s6pDraw();
  const { error } = await work();
  s6pBusy = false;
  if (error) s6pProblem = error.message; else s6pMessage = done;
  await loadProgram609();
  if (!error && photos) { s6pForgetPhotos(); await s6pClearPhotos(); } else s6pDraw();
}

document.addEventListener("click", (event) => {
  const on = (name) => { const el = event.target.closest(`[data-s6p-${name}]`); return el ? el.dataset[`s6p${name[0].toUpperCase()}${name.slice(1)}`] || true : null; };
  if (!event.target.closest("#s6pBody")) return;
  let id;
  if ((id = on("filter"))) { s6pFilter = id; return s6pDraw(); }
  if ((id = on("photo"))) return void s6pShowPhoto(id);
  if ((id = on("open"))) { s6pOpenId = s6pOpenId === id ? null : id; return s6pDraw(); }
  if ((id = on("show"))) return void s6pShowContent(id);
  if (on("add")) return void s6pAddContent();
  if (on("save")) return s6pSave();
  if (on("csv")) return downloadCSV(`Section 609 Records ${todayISO()}.csv`, s6pRecords());
  if ((id = on("of"))) return s6SavePdf(on("pdf"), s6pCertificate(s6pPeople.find(r => r.id === id)));
  const who = (person) => (s6pPeople.find(r => r.id === person) || {}).legal_name || "They";
  const need = (box) => {
    const why = $(box).value.trim();
    if (!why) { $(box).focus(); $(box).setAttribute("aria-invalid", "true"); alert("Say why first. They read it."); }
    return why;
  };
  if ((id = on("yes"))) {
    return void s6pRun(() => db.rpc("platform_609_decide", { person: id, approve: true, why: "" }), `${who(id)}'s ID is approved.`, true);
  }
  if ((id = on("no"))) {
    const why = need(`s6pWhy-${id}`);
    if (why) s6pRun(() => db.rpc("platform_609_decide", { person: id, approve: false, why }), `${who(id)} has been asked for a new photo.`, true);
    return;
  }
  if ((id = on("again"))) {
    const why = need(`s6pAct-${id}`);
    if (why) s6pRun(() => db.rpc("platform_609_decide", { person: id, approve: false, why }), `${who(id)} has been asked for their ID again.`, true);
    return;
  }
  if ((id = on("cancel"))) {
    const why = need(`s6pAct-${id}`);
    if (why && confirm(`Cancel ${who(id)}'s certificate? This can't be undone.`)) {
      s6pRun(() => db.rpc("platform_609_cancel", { person: id, why }), `${who(id)}'s certificate is canceled.`, true);
    }
  }
});

document.addEventListener("input", (event) => {
  if (event.target.id !== "s6pFind") return;
  s6pFind = event.target.value;
  const at = event.target.selectionStart;
  $("s6pPeople").innerHTML = s6pPeopleHtml();
  const box = $("s6pFind");
  box.focus();
  box.setSelectionRange(at, at);
});
