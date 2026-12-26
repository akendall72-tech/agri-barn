// The Crane Center
//
// The Crane & Rigging Qualification (from the course on Training Status) and
// the Crane Center page. The lift plans it lists, their form, their own page
// and their PDF are lift-plans.js.

// ---- crane and rigging ---------------------------------------------------

// ---- crane & rigging qualification (migration 0045) ------------------------------------
//
// Qualified means having passed a course ticked "Counts for the crane &
// rigging qualification" in the Course Catalog (migration 0157): a class
// graded on the Class Schedule, or Give Credit for that course. Since 0183
// the entry it puts on someone's training record carries the course's id,
// and only that counts; a name on a record, from UKG history or typed, never
// does. It lasts as many months as that course says, from the day it was
// completed, or for good while that's empty. A location admin or owner can
// remove it with a reason and restore it, only for someone who has taken the
// course; the database enforces that.

// The ticked courses, from the settings: each one's id, its title and how
// many months it lasts.
const craneMonthsOk = (n) => { const m = Number(n); return m > 0 && m <= 240 ? m : null; };
function craneCourses() {
  return (tsSources && Array.isArray(tsSources.crane_courses) ? tsSources.crane_courses : [])
    .map(c => ({ id: c.id ? String(c.id) : "", title: tsText(c.title), months: craneMonthsOk(c.months) }));
}
// The qualifying courses by name, for wording: "Lifting and Rigging", or
// "A or B", or a plain description when none is ticked.
const craneCourse = () => {
  const titles = uniqueText(craneCourses().map(c => c.title).filter(Boolean));
  return titles.length ? titles.join(" or ") : "a crane & rigging course";
};
// Course names are typed by people: "Lifting and Rigging ILT" and
// "lifting and  rigging ilt" are the same course. Must match course_key() in
// the database and CranePerson.courseKey in the app.
const craneCourseKey = (name) => tsText(name).toLowerCase().replace(/\s+/g, " ").trim();

let craneOverrides = new Map(), craneError = null, craneFilter = "all";

async function loadCrane() {
  const { data, error } = await db.from("crane_qualification_overrides")
    .select("person_key, revoked, reason, changed_by_name, changed_at");
  craneError = error ? error.message : null;
  craneOverrides = new Map((data || []).map(o => [o.person_key, o]));
}

// The latest time someone passed one of `courses`, by the course id on the
// entry, with the course it was (crane: its id, title and months).
function craneCompletionIn(row, courses) {
  const byId = new Map(courses.filter(c => c.id).map(c => [c.id, c]));
  const done = (row.classes || []).filter(c => c.course_id && byId.has(String(c.course_id)))
    .sort((a, b) => String(b.completed || "").localeCompare(String(a.completed || "")))[0];
  return done ? { ...done, crane: byId.get(String(done.course_id)) } : null;
}
const craneCompletion = (row) => craneCompletionIn(row, craneCourses());

// How many months a qualification lasts when every ticked course says the
// same, for wording; null when they differ or it doesn't run out.
const craneValidMonths = () => {
  const months = [...new Set(craneCourses().map(c => c.months))];
  return months.length === 1 ? months[0] : null;
};
// The day it runs out: as many months after the course was completed as that
// course says.
function craneExpiry(completion, months = completion && completion.crane ? completion.crane.months : null) {
  if (!months || !completion || !completion.completed) return null;
  const d = dateOnly(completion.completed);
  const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d;
}
// ", completed in the last 24 months", or how each course differs, or nothing.
function craneMonthsWords() {
  const months = craneValidMonths();
  if (months) return `, completed in the last ${months} months`;
  return craneCourses().some(c => c.months) ? ", for as long as that course's qualification lasts" : "";
}
const craneDay = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function craneStatus(row) {
  const completion = craneCompletion(row);
  if (!completion) return { kind: "none" };
  const change = craneOverrides.get(row.person_key);
  if (change && change.revoked) return { kind: "removed", change, completion };
  const expires = craneExpiry(completion);
  if (expires && expires < new Date(new Date().toDateString())) return { kind: "expired", completion, expires };
  return { kind: "qualified", completion, expires };
}

const craneMine = tsMine;

const warnIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17.5v.01"/></svg>';

function craneCard() {
  if (trainingStatusError || craneError) return "";
  const mine = craneMine();
  const status = mine ? craneStatus(mine) : { kind: "none" };
  if (status.kind === "qualified") {
    return `<div class="cert">
      <div class="band">QUALIFIED CRANE &amp; RIGGING</div>
      <div class="body">
        <div class="name">${esc((profile && profile.full_name) || `${mine.first_name} ${mine.last_name}`)}</div>
        <span class="badge b-current">Qualified</span>
        <dl>
          <div><dt>Course</dt><dd>${esc(status.completion.crane ? status.completion.crane.title : craneCourse())}</dd></div>
          <div><dt>Completed</dt><dd>${esc(newsDate(status.completion.completed))}</dd></div>
          <div><dt>Location</dt><dd>${esc(mine.store || "-")}</dd></div>
          <div><dt>Expires</dt><dd>${status.expires ? esc(craneDay(status.expires)) : "No expiration"}</dd></div>
        </dl>
        <p class="note" style="margin-top:16px">Issued by the ${esc(companyName())} Training Department</p>
      </div>
    </div>`;
  }
  if (status.kind === "removed") {
    return `<div class="crane-alert removed">${warnIcon}<div>
      <b>Qualification removed</b>
      <p>${esc(status.change.changed_by_name)} removed it on ${esc(new Date(status.change.changed_at).toLocaleDateString())}.
        Speak to your location admin.</p>
      ${status.change.reason ? `<q>${esc(status.change.reason)}</q>` : ""}</div></div>`;
  }
  if (status.kind === "expired") {
    return `<div class="crane-alert removed">${warnIcon}<div>
      <b>Qualification expired</b>
      <p>Your Crane &amp; Rigging Qualification ran out on ${esc(craneDay(status.expires))}, ${status.completion.crane.months} months after you
        completed ${esc(status.completion.crane.title)} on ${esc(newsDate(status.completion.completed))}. Take the course again to be qualified;
        ask the training department when the next class is.</p></div></div>`;
  }
  return `<div class="crane-alert caution">${warnIcon}<div>
    <b>Not qualified yet</b>
    <p>You're qualified for crane and rigging work once you've passed ${esc(craneCourse())} with the training
      department: a class they grade, or credit they give for it${mine ? "" : " — and your training record wasn't found"}.
      Ask the training department when the next class is.</p></div></div>`;
}

// Admins and owners: everyone they look after, with Remove and Restore.
function craneAdminSection() {
  if (!isAdmin() || trainingStatusError || craneError || !tsPeople.length) return "";
  const myKey = (tsMine() || {}).person_key;
  const rows = tsPeople.map(r => ({ r, st: craneStatus(r) }))
    .filter(x => craneFilter === "all" || x.st.kind === craneFilter)
    .sort((a, b) => (a.r.store || "").localeCompare(b.r.store || "") || a.r.last_name.localeCompare(b.r.last_name));
  const counts = { qualified: 0, expired: 0, removed: 0, none: 0 };
  tsPeople.forEach(r => { counts[craneStatus(r).kind]++; });
  const filters = [["all", "All", tsPeople.length], ["qualified", "Qualified", counts.qualified],
    ...(craneCourses().some(c => c.months) || counts.expired ? [["expired", "Expired", counts.expired]] : []),
    ["removed", "Removed", counts.removed], ["none", "Not taken", counts.none]];
  return `<section id="craneAdmin">
    <div class="group-title">Crane qualifications</div>
    <p class="osr-desc">${isOwner() ? "Everyone" : "Everyone at your location"}. Qualified means they've passed
      ${esc(craneCourse())}: graded in a class, finished online, or given as credit${craneMonthsWords()}. You can remove a
      qualification, with a reason, and restore it — only for someone who has taken the course, and never your own.</p>
    <div class="cab-pills">${filters.map(([id, label, n]) =>
      `<button type="button" class="cab-pill${craneFilter === id ? " on" : ""}" data-crane-filter="${id}">${label}<span>${n}</span></button>`).join("")}</div>
    <div class="crane-scroll"><table class="crane-table">
      <thead><tr><th>Name</th>${isOwner() ? `<th class="loc">Location</th>` : ""}<th>Status</th><th></th></tr></thead>
      <tbody>${rows.map(({ r, st }) => `<tr>
        <td><span class="who">${esc(r.first_name)} ${esc(r.last_name)}</span>
          <span class="why">${esc((r.job || "").replace(/^\d+\s*-\s*/, ""))}</span>
          ${isOwner() ? `<span class="why where">${esc(r.store || "-")}</span>` : ""}</td>
        ${isOwner() ? `<td class="loc">${esc(r.store || "-")}</td>` : ""}
        <td>${st.kind === "qualified" ? `<span class="cab-tag ok">Qualified</span>
              <span class="why">${esc(newsDate(st.completion.completed))}${st.expires ? ` · expires ${esc(craneDay(st.expires))}` : ""}</span>`
          : st.kind === "expired" ? `<span class="cab-tag exp">Expired</span>
              <span class="why">${esc(craneDay(st.expires))} · completed ${esc(newsDate(st.completion.completed))}</span>`
          : st.kind === "removed" ? `<span class="cab-tag off">Removed</span>
              <span class="why">by ${esc(st.change.changed_by_name)}, ${esc(new Date(st.change.changed_at).toLocaleDateString())}:
              ${esc(st.change.reason)}</span>`
          : `<span class="cab-tag none">Not taken</span>`}</td>
        <td style="white-space:nowrap;text-align:right">${r.person_key === myKey || st.kind === "none" || st.kind === "expired" ? ""
          : st.kind === "qualified" ? `<button type="button" class="quiet" data-crane="remove" data-key="${esc(r.person_key)}">Remove</button>`
          : `<button type="button" class="quiet" data-crane="restore" data-key="${esc(r.person_key)}">Restore</button>`}</td>
      </tr>`).join("") || `<tr><td colspan="4">Nobody here.</td></tr>`}</tbody>
    </table></div>
  </section>`;
}

function redrawCrane() {
  const host = $("craneAdmin");
  if (host) host.outerHTML = craneAdminSection();
}

document.addEventListener("click", async (event) => {
  const filter = event.target.closest("[data-crane-filter]");
  if (filter) { craneFilter = filter.dataset.craneFilter; return redrawCrane(); }
  const button = event.target.closest("[data-crane]");
  if (!button) return;
  const row = tsPeople.find(r => r.person_key === button.dataset.key);
  if (!row) return;
  const name = `${row.first_name} ${row.last_name}`;
  const removing = button.dataset.crane === "remove";
  let reason = "";
  if (removing) {
    reason = (prompt(`Why is ${name}'s Crane & Rigging Qualification being removed? They'll see this.`) || "").trim();
    if (!reason) return;
  } else if (!confirm(`Restore ${name}'s Crane & Rigging Qualification?`)) {
    return;
  }
  button.disabled = true;
  const { data, error } = await db.from("crane_qualification_overrides")
    .upsert({ person_key: row.person_key, revoked: removing, reason }, { onConflict: "company_id,person_key" })
    .select("person_key, revoked, reason, changed_by_name, changed_at");
  button.disabled = false;
  if (error || !data || !data.length) {
    return alert(error && !/row-level/i.test(error.message) ? error.message
      : "That wasn't saved — only their location admin or an owner can change it, and only for someone who has taken the course.");
  }
  craneOverrides.set(row.person_key, data[0]);
  redrawCrane();
  // The Safety dashboard's list has the same buttons.
  safely(renderCraneQuals);
});

function riggingView() {
  // Today's crane inspections may have moved on since the page loaded, and a
  // draft may have been carried on with in the app.
  setTimeout(async () => { await Promise.all([loadCraneInspections(), loadCraneYearly()]); ciRedraw(); await loadDrafts(); lpRedrawDrafts(); });
  const mine = plans.filter(p => p.created_by === me.id);
  const others = plans.filter(p => p.created_by !== me.id);

  // A heading, then a card per plan — as the app lays out its lift plans.
  const group = (title, rows, empty) => `<div class="group-title">${title}${rows.length
      ? ` <span style="margin-left:auto;order:2">${rows.length}</span>` : ""}</div>
    ${rows.length ? `<div class="crane-list">${rows.map(planRow).join("")}</div>` : `<p class="crane-empty">${empty}</p>`}`;

  const quals = companyHas("crane_qualification");
  return hero("Crane Center", quals
      ? "Today's crane inspections, your crane and rigging qualification, lift plans you've submitted, and the ones waiting on you."
      : "Today's crane inspections, lift plans you've submitted, and the ones waiting on you.")
    // First: the daily inspections are what someone comes here for most.
    + ciSectionHtml()
    + `<div class="crane">`
    + (quals ? craneCard() : "")
    // As the app's Crane Center: the way into a new plan, the Rigging Guide, and
    // the rigging calculators (0188) unless the company has switched them off.
    + `<div class="lp-start${companyHas("rigging_calculators") ? " three" : ""}">${lpNewCard()}${guideCard()}${
      companyHas("rigging_calculators") ? rcCenterCard() : ""}</div>${guideFooter()}`
    // Plans started and not sent (0185), for their writer alone.
    + `<div id="lpDraftList">${lpDraftsHtml()}</div>`
    + (isAdmin() ? group("Waiting on you", others.filter(p => p.status === "submitted"),
        "Nothing to approve right now.") : "")
    + group("Your plans", mine, "You haven't submitted a lift plan yet. Start one above, here or in the app.")
    + (isAdmin() ? group("Everything else at your location", others.filter(p => p.status !== "submitted"),
        "Nothing else here.") : "")
    + plansOlderHtml()
    + (quals ? craneAdminSection() : "")
    + `</div>`;
}

// ---- the Rigging Guide -------------------------------------------------------
//
// The company's own rigging reference, whoever publishes it: sling angles,
// working load limits and rigging hardware. A company document (0046), in the
// private company-docs bucket like the handbook, so only people signed in can
// open it and it stays off the public site. An owner uploads it on this card,
// and it's on the Crane Center here and in the app, which keeps a copy once
// it's opened, to read with no signal.
//
// Its id is "crosby": it was Crosby's guide, built into the app for everyone,
// until each company uploaded its own. The id stays so an uploaded guide stays
// put; what anyone reads is "Rigging Guide".

const RIGGING_GUIDE = { id: "crosby", title: "Rigging Guide",
  summary: "Sling angles, working load limits and rigging hardware reference." };
let guideNote = "", guideBusy = false;

function guideCard() {
  const guide = companyDocs.find(d => d.id === RIGGING_GUIDE.id);
  const inner = (sub) => `<span class="cab-glyph">${icon("book", 22)}</span>
    <span class="lp-new-main"><b>${RIGGING_GUIDE.title}</b><span>${sub}</span></span>`;
  if (guide) {
    return `<button type="button" class="cab-card lp-new" data-doc-open="${RIGGING_GUIDE.id}" style="${lit("amber")}">
      ${inner(esc(guide.summary || RIGGING_GUIDE.summary))}<span class="cab-chev" aria-hidden="true">&nearr;</span></button>`;
  }
  // Not uploaded yet: an owner's card is the way to put it here.
  if (isOwner()) {
    return `<label class="cab-card lp-new guide-up${guideBusy ? " busy" : ""}" for="guideFile" style="${lit("amber")}">
      ${inner(guideBusy ? "Uploading…" : "Upload your rigging guide's PDF to put it here and in the app, for everyone.")}
      <span class="cab-chev" aria-hidden="true">${icon("plus", 18)}</span></label>`;
  }
  return `<div class="cab-card lp-new off" style="${lit("amber")}">
    ${inner("Not uploaded yet. An owner puts your rigging guide here.")}</div>`;
}

// Under the cards: how the upload went, and for an owner, a way to replace it.
function guideFooter() {
  const guide = companyDocs.find(d => d.id === RIGGING_GUIDE.id);
  const replace = isOwner() && guide && !guideBusy
    ? `<label class="linkish guide-replace" for="guideFile">Replace the rigging guide's PDF</label>` : "";
  return `${isOwner() ? `<input type="file" id="guideFile" class="hidden" accept="application/pdf,.pdf">` : ""}
    ${guideNote || replace ? `<p class="lp-ref-note">${guideNote ? `<span>${esc(guideNote)}</span>` : ""}${replace}</p>` : ""}`;
}

async function uploadGuide(file) {
  const done = (note) => { guideBusy = false; guideNote = note; if (viewShown === "rigging") showView("rigging"); };
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return done("The guide needs to be a PDF.");
  if (file.size > 40 * 1024 * 1024) return done("That file is over 40 MB.");
  const previous = companyDocs.find(d => d.id === RIGGING_GUIDE.id);
  // A new name each time, as the handbook's, so nobody is handed a stale copy.
  const path = `crosby/${Date.now()}.pdf`;
  guideBusy = true;
  guideNote = "";
  if (viewShown === "rigging") showView("rigging");
  const { error: uploadError } = await db.storage.from("company-docs")
    .upload(path, file, { contentType: "application/pdf", upsert: false });
  if (uploadError) return done(`It didn't upload: ${uploadError.message}`);
  // Always called the Rigging Guide, whoever's it is; a summary written
  // before stays.
  const { data, error } = await db.from("company_documents").upsert({ id: RIGGING_GUIDE.id,
    title: RIGGING_GUIDE.title, summary: (previous && previous.summary) || RIGGING_GUIDE.summary,
    file_path: path, file_size: file.size }, { onConflict: "company_id,id" }).select();
  if (error || !data || !data.length) {
    await db.storage.from("company-docs").remove([path]);
    return done(error && !/row-level/i.test(error.message) ? `It wasn't saved: ${error.message}` : "Only an owner can put the guide here.");
  }
  if (previous && previous.file_path && previous.file_path !== path) {
    await db.storage.from("company-docs").remove([previous.file_path]);
  }
  await loadCompanyDocs();
  done(previous ? "Replaced. Everyone opening it now gets the new one." : "Uploaded. It's on everyone's Crane Center now, here and in the app.");
}

document.addEventListener("change", (event) => {
  if (event.target.id !== "guideFile") return;
  const file = event.target.files[0];
  event.target.value = "";
  if (file) uploadGuide(file);
});

// A fresh link each time it's opened, so a page left open all day still opens
// the guide. The tab is opened inside the click, so the browser doesn't block
// it, and pointed at the PDF once the link is signed.
document.addEventListener("click", async (event) => {
  const open = event.target.closest("[data-doc-open]");
  if (!open) return;
  const guide = companyDocs.find(d => d.id === open.dataset.docOpen);
  if (!guide) return;
  const tab = window.open("", "_blank");
  const { data } = await db.storage.from("company-docs").createSignedUrl(guide.file_path, 3600);
  if (tab && data && data.signedUrl) {
    tab.opener = null;
    tab.location.href = data.signedUrl;
  } else {
    if (tab) tab.close();
    alert("The guide didn't open. Check you're online and try again.");
  }
});
