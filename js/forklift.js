// The Forklift Center
//
// Certification cards and their status, the Certification Report, your own card, the online course and the 30 days after
// it, Driving Tests Due, the forklift cards admin table, and importing
// certifications. The driving test itself, its questions and its PDF are in
// driving-test.js.

// The forklift certification course, as named on the printed record. A
// setting because course names change. Since 0059 it is no longer required
// before a driving test. It only names the course whose date goes on the card.
const FORKLIFT_COURSE_FALLBACK = "Forklift Certification";
const forkliftCourse = () => {
  const named = tsText(tsSources && tsSources.forklift_course).trim();
  return named || FORKLIFT_COURSE_FALLBACK;
};

const isTrainingManager = () => isOwner() && (!!visit || personDesignations.some(pd =>
  pd.person_id === me.id && pd.designation_id === "training_manager"));

// A driving test counts as soon as it's recorded (0202): passed, it's a card. Before that the Training
// Manager approved each one, and those turned down stay on record without counting.
const countedCerts = () => certs.filter(c => c.approval !== "rejected");

// ---- certification report ------------------------------------------------
//
// Who is certified to drive a forklift, the same as the app's report: one row
// per person, their newest record; certified, expiring or not valid; each
// person's driving test as a PDF. Owners remove a certification, with a reason,
// and restore it (migration 0067). Everyone sees that it was removed; owners
// also see who removed it and why.

let certReportFilter = "all", certReportQuery = "";

// Of one person's records, the one that counts: the newest by expiry, then by
// the day of the test, as the app's newest(of:). Someone re-tested has last
// year's row as well; a failed re-test is newer than the card.
const newestCert = (rows) => rows.reduce((best, r) => !best
  || [r.expiration_date || "", r.evaluation_date || ""].join("|")
     > [best.expiration_date || "", best.evaluation_date || ""].join("|") ? r : best, null);

// The row that counts for each person: the newest by expiry, then evaluation.
// Grouped on the work email, or the name when there isn't one, as the app does.
function certsPerPerson() {
  const byPerson = {};
  countedCerts().forEach(r => {
    const email = (r.email || "").trim().toLowerCase();
    const key = email || "name:" + tsNameKey(r.operator_name || "", "");
    byPerson[key] = newestCert([byPerson[key], r].filter(Boolean));
  });
  return Object.values(byPerson).sort((a, b) =>
    (a.operator_name || "").localeCompare(b.operator_name || "", undefined, { sensitivity: "base" }));
}

function certReportView() {
  const filters = [["all", "All"], ["certified", "Certified"], ["expiring", "Expiring"], ["lapsed", "Not valid"]];
  return hero("Certification Report", isOwner() ? "Who is certified to drive a forklift at every location, and when each card runs out."
      : "Who at your location is certified to drive a forklift, and when each card runs out.")
    + `<div class="card">
        <div class="stats" id="certReportStats"></div>
        <div class="chips">${filters.map(([value, label]) => `<button type="button"
          class="chip${certReportFilter === value ? " on" : ""}" data-cert-filter="${value}">${label}</button>`).join("")}</div>
        <input class="search" id="certReportSearch" placeholder="Name or email"
          value="${esc(certReportQuery)}" style="margin-bottom:10px">
        <div id="certReportList">${certReportList()}</div>
        ${isOwner() ? `<p class="note" style="margin-top:12px">As an owner you can remove a certification, with
          a reason, and restore it. It shows as not valid until it's restored or they pass a new
          driving test, and they see who removed it and why. Never your own.</p>` : ""}
      </div>`;
}

function certReportList() {
  const everyone = certsPerPerson();
  const kind = (r) => {
    const [, cls] = certStatusNow(r);
    return cls === "b-current" ? "certified" : cls === "b-expiring" ? "expiring" : "lapsed";
  };
  const tally = { certified: 0, expiring: 0, lapsed: 0 };
  everyone.forEach(r => tally[kind(r)]++);
  setTimeout(() => {
    const stats = $("certReportStats");
    if (stats) stats.innerHTML =
      `<span class="stat"><b style="color:#178A2A">${tally.certified}</b>certified</span>` +
      `<span class="stat"><b style="color:#8a5e00">${tally.expiring}</b>expiring</span>` +
      `<span class="stat"><b style="color:var(--red-dark)">${tally.lapsed}</b>not valid</span>`;
  });

  const q = certReportQuery.trim().toLowerCase();
  const shown = everyone.filter(r => (certReportFilter === "all" || kind(r) === certReportFilter)
    && (!q || (r.operator_name || "").toLowerCase().includes(q) || (r.email || "").toLowerCase().includes(q)));
  if (!shown.length) return `<p class="note">${certs.length ? "Nobody matches." : "No certifications yet."}</p>`;

  const myEmail = ((me && me.email) || "").toLowerCase();
  return shown.map(r => {
    const [label, cls] = certStatusNow(r);
    const removal = certRemoval(r);
    const valid = cls === "b-current" || cls === "b-expiring";
    const expiry = valid ? `Expires ${fmtDate(r.expiration_date)}`
      : removal ? `Expires ${fmtDate(r.expiration_date)} if restored`
      : cls === "b-expired" ? `Expired ${fmtDate(r.expiration_date)}` : "No valid evaluation";
    const mayChange = isOwner() && r.match_key && r.match_key !== myEmail;
    return `<div class="ticket" style="padding:12px 14px">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline">
          <b>${esc(r.operator_name)}</b><span class="badge ${cls}">${esc(label)}</span></div>
        ${(r.truck_classes || []).length ? `<div class="note">${esc(r.truck_classes.join(", "))}</div>` : ""}
        ${removal && removal.changed_by_name ? `<div style="color:var(--red-dark);font-size:13px;margin-top:4px">${esc(removalLine(removal))}</div>` : ""}
        <div class="note">${esc(expiry)}${r.evaluation_date ? ` · evaluated ${fmtDate(r.evaluation_date)}` : ""}</div>
        <div class="row" style="margin-top:8px">
          <button class="pdf" data-eval-pdf="${esc(r.id)}">Driving test PDF</button>
          ${mayChange && removal ? `<button class="pdf" data-cert-restore="${esc(r.match_key)}">Restore</button>` : ""}
          ${mayChange && !removal && valid ? `<button class="ghost" data-cert-remove="${esc(r.match_key)}">Remove</button>` : ""}
        </div>
      </div>`;
  }).join("");
}

const redrawCertReport = () => {
  const list = $("certReportList");
  if (list) list.innerHTML = certReportList();
};

document.addEventListener("input", (event) => {
  if (event.target.id !== "certReportSearch") return;
  certReportQuery = event.target.value;
  redrawCertReport();
});

document.addEventListener("click", async (event) => {
  const chip = event.target.closest("[data-cert-filter]");
  if (chip) {
    certReportFilter = chip.dataset.certFilter;
    document.querySelectorAll("[data-cert-filter]").forEach(b =>
      b.classList.toggle("on", b === chip));
    return redrawCertReport();
  }

  const button = event.target.closest("[data-cert-remove], [data-cert-restore]");
  if (!button) return;
  const removing = "certRemove" in button.dataset;
  const key = removing ? button.dataset.certRemove : button.dataset.certRestore;
  const row = certsPerPerson().find(r => r.match_key === key);
  const who = (row && row.operator_name) || "this person";

  let reason = "";
  if (removing) {
    reason = (prompt(`Why is ${who}'s forklift certification being removed? They'll see this.`) || "").trim();
    if (!reason) return;
  } else if (!confirm(`Restore ${who}'s forklift certification?`)) {
    return;
  }

  button.disabled = true;
  const { data, error } = await db.from("forklift_certification_removals")
    .upsert({ person_key: key, revoked: removing, reason }, { onConflict: "company_id,person_key" })
    .select();
  button.disabled = false;
  if (error || !data || !data.length) {
    return alert(error ? error.message
      : "That wasn't saved: only an owner can change it, and never their own.");
  }
  const saved = data[0];
  forkliftRemovals[key] = saved;
  if (saved.revoked) forkliftRemovedAt[key] = saved.changed_at;
  else delete forkliftRemovedAt[key];
  redrawCertReport();
});

// ---- my certification ----------------------------------------------------

// Email first, because it's an identity rather than a spelling. Falls back to
// the name, as the app does: an account set up by hand may not use the address
// the CSV carries.
const myCertification = () => certificationOf(me.email, (profile && profile.full_name) || "");

// Anyone's, by the same rule: the Driving Testers tab asks it about each
// account. holds_forklift_card() in the database (0191) is the same again.
function certificationOf(workEmail, myName, list = countedCerts()) {
  // The newest of them, not whichever loaded first.
  const email = (workEmail || "").trim().toLowerCase();
  const byEmail = email && newestCert(list.filter(c => (c.email || "").trim().toLowerCase() === email));
  if (byEmail) return byEmail;

  // A name only for a record with no email (an old spreadsheet row), and only
  // when it's one person's: an owner gets everyone's records, and a
  // namesake's card must never show as theirs.
  if (!tokens(myName).size) return null;
  const byName = list.filter(c => !(c.email || "").trim() && sameName(c.operator_name || "", myName));
  // Every one has to be the same person written differently (a middle initial
  // on one test, not on another); two people means no answer.
  if (!byName.length || !byName.every(c => sameName(c.operator_name || "", byName[0].operator_name || ""))) return null;
  return newestCert(byName);
}

// The same person written differently: every word of one name is in the other.
function sameName(a, b) {
  const x = tokens(a), y = tokens(b);
  return x.size > 0 && y.size > 0 && ([...x].every(w => y.has(w)) || [...y].every(w => x.has(w)));
}

const tokens = (name) =>
  new Set(name.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 1));

// ---- the online course and the 30 days after it (migration 0092) ----------------
//
// Nobody can be given a driving test until they've passed the online forklift
// course, or completed a class ticked "Finishing it opens the forklift driving test"
// in the Course Catalog (0151), and then they have 30 days, to the end of the
// 30th day. Past that, the course again. my_forklift_course() is the
// database's own answer, the same one the app shows and the insert policy
// applies.

let fkCourse = null;

async function loadForkliftCourse() {
  const { data, error } = await db.rpc("my_forklift_course");
  fkCourse = error ? null : (data || [])[0] || null;
}

// "2026-11-08" as a day on this computer's calendar.
const fkDay = (text) => { const [y, m, d] = String(text).split("-").map(Number); return new Date(y, m - 1, d); };

function fkStage(status) {
  if (!status || !status.passed_at || !status.last_day) return { kind: "notPassed" };
  if (status.tested) return { kind: "tested" };
  const last = fkDay(status.last_day);
  if (new Date(status.deadline) > new Date()) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return { kind: "due", last, daysLeft: Math.max(0, Math.round((last - today) / 86400000)) };
  }
  return { kind: "expired", last };
}

const fkCourseLink = () => fkCourse && fkCourse.course_ready && fkCourse.course_id
  ? `course.html?c=${encodeURIComponent(fkCourse.course_id)}` : null;

// What's set up for getting certified (0151): the online course, classes from
// the Course Catalog, or either, and the words for each. With only the online
// course they read as they always have. ForkliftCourse.swift words the app's
// the same way.
const fkOr = (list) => list.length <= 1 ? (list[0] || "") : `${list.slice(0, -1).join(", ")} or ${list[list.length - 1]}`;
function fkRoute() {
  const classes = (fkCourse && fkCourse.classes) || [];
  const online = !!fkCourseLink();
  const kind = !classes.length ? "online" : online ? "both" : "class";
  const names = esc(fkOr(classes)), one = classes.length === 1;
  return {
    kind,
    step1: kind === "online" ? ["Take the online course", online
        ? "Click below to start, or find it any time in Training Center → Online Courses, here or in the app. Pass the quiz at the end; if you don't, take it again. You can stop partway and pick up where you left off."
        : "It isn't up yet. When the training department adds it, it'll be in Training Center → Online Courses."]
      : kind === "class" ? [one ? `Take ${names}` : "Take a forklift class",
        `${one ? "A class" : `${names}: classes`} with the training department. Find the next one on the Open Seat Report in the `
          + "Training Center, or ask your location admin. It counts once it's on your training record."]
      : ["Take the online course or a class",
        "The online course: click below to start, or find it any time in Training Center → Online Courses, here or in the app, "
          + `and pass the quiz at the end. Or ${one ? `${names}, a class with the training department` : `a class with the training department, ${names}`}: `
          + "find the next one on the Open Seat Report, or ask your location admin."],
    startsIt: kind === "online" ? "the online course" : kind === "class" ? "the class" : "the course or class",
    afterPass: kind === "online" ? "Once you pass" : kind === "class" ? "Once you've completed it" : "Once you've passed either",
    again: kind === "online" ? "take the course again" : kind === "class" ? "take the class again" : "take the course or the class again",
    redo: kind === "online" ? "Pass the online course again" : kind === "class" ? `Take ${names} again` : `Pass the online course or take ${names} again`
  };
}

// The spot for the card while there's no valid one: how to get certified, the
// days left for the driving test, or the course again. A test that's due shows
// even beside a valid card, for someone renewing.
function forkliftCourseCard() {
  if (!fkCourse) return "";
  const stage = fkStage(fkCourse);
  const cert = myCertification();
  const valid = cert && ["b-current", "b-expiring"].includes(certStatusNow(cert)[1]);
  const link = fkCourseLink();
  const longDay = (d) => d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

  if (stage.kind === "due") {
    const accent = stage.daysLeft <= 3 ? "red" : "amber";
    const count = stage.daysLeft === 0 ? "Last day" : stage.daysLeft === 1 ? "1 day left" : `${stage.daysLeft} days left`;
    const passed = new Date(fkCourse.passed_at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const route = fkRoute();
    return `<div class="cab-card fk-card" style="${lit(accent)}">
      <span class="fk-eyebrow">Driving test due</span>
      <b class="fk-count">${count}</b>
      <p>Get it done by ${longDay(stage.last)}. Ask your location admin to set it up.</p>
      <p class="fk-small">${fkCourse.passed_class ? `You completed ${esc(fkCourse.passed_class)}` : "You passed the online course"} on ${passed}.
        If the test isn't done by then, you'll ${route.again}.</p>
    </div>`;
  }
  if (valid) return "";
  const route = fkRoute();
  if (stage.kind === "expired") {
    return `<div class="cab-card fk-card" style="${lit("amber")}">
      <b>Take the ${route.kind === "class" ? "class" : "course"} again</b>
      <p>Your 30 days for the driving test ran out on ${stage.last.toLocaleDateString(undefined, { month: "long", day: "numeric" })}.
        ${route.redo} and you'll have another 30 days.</p>
      ${link ? `<a class="oc-go" href="${link}">Take the online course &rarr;</a>` : ""}
    </div>`;
  }
  return `<div class="cab-card fk-card" style="${lit("green")}">
    <b>Get certified</b>
    <p>You need a forklift card before you can drive a forklift. Three steps:</p>
    <ol class="fk-steps">
      <li><b>${route.step1[0]}</b><span>${route.step1[1]}</span></li>
      <li><b>Get your driving test within 30 days</b><span>${route.afterPass}, ask your location admin to set up the driving test. Whoever gives it
        watches you inspect and drive the truck, and records it in the app or here. Miss the 30 days and you'll ${route.again}.</span></li>
      <li><b>Your card shows up here</b><span>As soon as a test you've passed is recorded, your card appears in this spot.
        It's good for three years.</span></li>
    </ol>
    ${link ? `<a class="oc-go" href="${link}">Take the online course &rarr;</a>` : ""}
  </div>`;
}

function certificationCard() {
  const cert = myCertification();
  if (!cert && fkCourse) return "";
  if (!cert) {
    return `<div class="card"><b>Not on the certification list</b>
      <p class="note">You're matched on your work email first, then your name.
      Check the training department has you under the address you sign in with.</p></div>`;
  }

  const [label, cls] = certStatusNow(cert);
  const removal = certRemoval(cert);
  const classes = (cert.truck_classes || []).join(", ");

  return `<div class="cert">
    <div class="band">CERTIFIED FORKLIFT OPERATOR</div>
    <div class="body">
      <div class="name">${esc(cert.operator_name)}</div>
      <span class="badge ${cls}">${label}</span>
      <dl>
        ${classes ? `<div><dt>Truck classes authorised</dt>
          <dd>${esc(classes)}</dd></div>` : ""}
        <div><dt>Location</dt>
          <dd>${esc((profile && locations[profile.location_id]) || "-")}</dd></div>
        <div><dt>Valid through</dt><dd>${fmtDate(cert.expiration_date)}</dd></div>
        ${cert.evaluation_date ? `<div><dt>Evaluated</dt>
          <dd>${fmtDate(cert.evaluation_date)}${cert.evaluator_name
            ? " by " + esc(cert.evaluator_name) : ""}</dd></div>` : ""}
      </dl>
      ${removal ? `<p style="color:var(--red-dark);margin:14px 0 0">${esc(removalLine(removal))}
        You can't operate a forklift until it's restored or you pass a new driving test.</p>` : ""}
      <p class="note" style="margin-top:16px">
        Issued by the ${esc(companyName())} Training Department</p>
    </div>
  </div>${fkRenewHtml(cert)}`;
}

// Renewing, whenever they like: their card running out, or a new truck and
// everyone through again. Offered while they hold a card and haven't already
// started: not during their 30 days. The app's ForkliftRenewButton says the
// same.
function fkRenewHtml(cert) {
  if (!cert || !fkCourse || fkStage(fkCourse).kind === "due") return "";
  return `<div class="cab-card fk-card fk-renew" style="${lit("amber")}">
    <b>Renew my certification</b>
    <p>Take the course and a driving test again, for a new card: when yours is running out, or when the company asks
      everyone to, for a new truck. Yours stays valid until your new test is recorded.</p>
    <button type="button" class="oc-go" data-fk-renew>Renew &rarr;</button>
  </div>`;
}

// What renewing takes, asked first; then the online course opens, or, for a
// class, where to find one.
document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-fk-renew]")) return;
  const route = fkRoute(), link = fkCourseLink();
  const what = route.kind === "online" ? "You take the online course again"
    : route.kind === "class" ? `You take ${fkOr((fkCourse && fkCourse.classes) || [])} again (find the next one on the Open Seat Report, or ask your location admin)`
    : `You take the online course, or ${fkOr((fkCourse && fkCourse.classes) || [])}, again`;
  const text = `${what}, then your driving test within 30 days of it: ask your location admin to set it up. Your card stays valid until `
    + "your new test is recorded, and the new card runs three years from the day of it.";
  if (!link) return alert(text);
  if (confirm(`Renew your forklift certification?\n\n${text}\n\nStart the online course now?`)) window.location.href = link;
});

// ---------------------------------------------------------------- status

// Mirrors the app: a failed driving evaluation is not a certification, and the
// expiry date decides the rest. Sixty days is enough notice to re-evaluate.
function certStatus(row) {
  // Turned down while the Training Manager still approved tests (before 0202).
  if (row.approval === "rejected") return ["Not approved", "b-none"];
  if (row.passed_driving === false) return ["Not certified", "b-none"];
  if (!row.expiration_date) return ["Not certified", "b-none"];
  const days = Math.round((new Date(row.expiration_date) - new Date()) / 86400000);
  if (days < 0) return ["Expired", "b-expired"];
  if (days < 60) return [`Expiring · ${days}d`, "b-expiring"];
  return ["Certified", "b-current"];
}

// The removal covering this certification, if an owner has removed it
// (migration 0067): one made on or after the day it was issued. A driving
// test passed after a removal is a new certification and counts again. The
// app's ForkliftCertification.isCovered(byRemovalAt:) is the same rule.
function certRemoval(row) {
  const at = row && row.match_key && forkliftRemovedAt[row.match_key];
  if (!at) return null;
  const issued = row.submitted_at ? new Date(row.submitted_at)
    : row.evaluation_date ? new Date(row.evaluation_date + "T00:00:00") : null;
  if (issued && issued > new Date(at)) return null;
  return forkliftRemovals[row.match_key] || { removed_at: at };
}

// Whether they can drive today: the record's own status, unless it's been
// removed since. The driving test PDF keeps certStatus(), because a removal
// later doesn't change what happened at the test.
const certStatusNow = (row) => certRemoval(row) ? ["Removed", "b-expired"] : certStatus(row);

// "Removed by Andrew Kendall, Sep 29, 2026: reason", where the reason can be read.
function removalLine(removal) {
  if (!removal.changed_by_name) return "Removed.";
  const when = new Date(removal.changed_at).toLocaleDateString(undefined,
    { year: "numeric", month: "short", day: "numeric" });
  return `Removed by ${removal.changed_by_name}, ${when}: “${removal.reason}”`;
}

// What the tiles narrow the list to: a standing, or every card on file.
let certShow = "all";
const CERT_SHOWS = { all: "Every card", current: "Certified", expiring: "Expiring in 60 days", expired: "Expired", removed: "Removed", none: "Not certified" };

function renderCerts() {
  // Which card the app would show for each person, so an older one is
  // obviously older rather than looking like a second live certification.
  // One turned down before 0202 supersedes nothing.
  const byPerson = {};
  countedCerts().forEach(r => {
    const key = (r.email || r.operator_name || "").trim().toLowerCase();
    byPerson[key] = newestCert([byPerson[key], r].filter(Boolean));
  });
  const current = new Set(Object.values(byPerson));
  const superseded = (r) => r.approval !== "rejected" && !current.has(r);
  const standing = (r) => {
    const [label, cls] = certStatusNow(r);
    return label === "Removed" ? "removed" : cls === "b-current" ? "current" : cls === "b-expiring" ? "expiring"
      : cls === "b-expired" ? "expired" : "none";
  };
  // The tiles count people, by their newest card.
  const counts = { current: 0, expiring: 0, expired: 0, none: 0, removed: 0 };
  current.forEach(r => { counts[standing(r)]++; });
  if (["removed", "none"].includes(certShow) && !counts[certShow]) certShow = "all";
  const tile = (show, sub, colour) => cabTile(CERT_SHOWS[show], sxNum(counts[show]), sub, { colour, data: `data-cert-show="${show}"`, on: certShow === show });
  $("certStats").style.setProperty("--n", 3 + !!counts.removed + !!counts.none);
  $("certStats").innerHTML = tile("current", "with a card that's good", "green") + tile("expiring", "time for the course again", "amber")
    + tile("expired", "can't drive one until they renew", "red") + (counts.none ? tile("none", "last test wasn't passed", "steel") : "")
    + (counts.removed ? tile("removed", "taken away by an owner", "steel") : "");

  const q = $("certSearch").value.trim().toLowerCase();
  const rows = certs.filter(r => (certShow === "all" || (current.has(r) && standing(r) === certShow))
    && (!q || (r.operator_name || "").toLowerCase().includes(q) || (r.email || "").toLowerCase().includes(q)));
  $("certTitle").textContent = CERT_SHOWS[certShow];
  $("certCount").textContent = `${rows.length} ${rows.length === 1 ? "card" : "cards"}`;
  $("certTable").querySelector("tbody").innerHTML = rows.map(r => {
    const [label, cls] = certStatusNow(r);
    return `<tr${superseded(r) ? ` class="cc-off"` : ""}>
      <td><b>${esc(r.operator_name)}</b><small>${superseded(r) ? "An older card, replaced by a newer one" : esc(r.email || "No email")}</small></td>
      <td>${esc((r.truck_classes || []).join(", ").replace(/, Class /g, ", ") || "—")}</td>
      <td>${fmtDate(r.evaluation_date)}</td>
      <td>${esc(r.evaluator_name || "—")}</td>
      <td>${fmtDate(r.expiration_date)}</td>
      <td><span class="badge ${cls}">${label}</span></td>
      <td><button type="button" class="pdf" data-eval-pdf="${esc(r.id)}">PDF</button></td>
    </tr>`;
  }).join("") || `<tr><td colspan="7">${certs.length ? "Nobody here." : `No cards yet. A company new to Agri-Barn uploads its starting
    list below; after that, every card comes from a driving test.`}</td></tr>`;
  renderCertStart();
}

// ---- Driving Tests Due (migration 0093) --------------------------------------------
//
// People who passed the online forklift course and haven't had their driving
// test: still inside their 30 days, or ran out and due to take the course
// again; and people whose card expires in the next 60 days who haven't
// started renewing. Like Who's taken it on the Safety Desk: pick a group (and
// a location), and one click opens an email to all of them in BCC.
let fkWaiting = [], fkWaitingError = null, fkWaitingView = "waiting", fkWaitingStore = "all";

async function loadFkWaiting() {
  const { data, error } = await db.rpc("forklift_waiting_report");
  fkWaitingError = error ? error.message : null;
  fkWaiting = data || [];
}

function renderFkWaiting() {
  const box = $("fkWaiting");
  if (!box) return;
  if (fkWaitingError) {
    box.innerHTML = `<div class="card"><p class="error">${/Could not find|does not exist|schema cache/i.test(fkWaitingError)
      ? "Run migration 0093_forklift_waiting_report.sql in the SQL editor, then reload this page." : esc(fkWaitingError)}</p></div>`;
    return;
  }
  const lower = (e) => (e || "").trim().toLowerCase();
  // Cards running out in the next 60 days ("Expiring soon"), for anyone who
  // hasn't started renewing: not already waiting for a test after passing the
  // course.
  const waitingNow = new Set(fkWaiting.filter(r => !r.ran_out).map(r => lower(r.email)));
  const byEmail = Object.fromEntries(people.filter(p => p.email).map(p => [lower(p.email), p]));
  const expiringAll = certsPerPerson()
    .filter(c => certStatusNow(c)[1] === "b-expiring" && !waitingNow.has(lower(c.email)))
    .map(c => ({ c, p: byEmail[lower(c.email)] }))
    .filter(({ p }) => !(p && p.deactivated_at))
    .map(({ c, p }) => ({ name: (p && p.full_name) || c.operator_name, email: c.email || (p && p.email) || "",
      location: p ? locations[p.location_id] : null, expires: c.expiration_date }))
    .sort((a, b) => String(a.expires).localeCompare(String(b.expires)));

  const where = (r) => r.location || "No location set";
  const stores = [...new Set([...fkWaiting, ...expiringAll].map(where))].sort();
  if (fkWaitingStore !== "all" && !stores.includes(fkWaitingStore)) fkWaitingStore = "all";
  const atStore = (r) => fkWaitingStore === "all" || where(r) === fkWaitingStore;
  const here = fkWaiting.filter(atStore);
  const waiting = here.filter(r => !r.ran_out);
  const ranOut = here.filter(r => r.ran_out).reverse();   // most recent first
  const expiring = expiringAll.filter(atStore);
  const view = fkWaitingView;
  const shown = view === "ranout" ? ranOut : view === "expiring" ? expiring : waiting;
  const emails = [...new Set(shown.map(r => (r.email || "").trim()).filter(e => /@/.test(e)))];
  const noEmail = shown.filter(r => !/@/.test(r.email || "")).length;
  const { html: buttons, split } = bccButtons(emails);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const until = (text) => Math.round((fkDay(text) - today) / 86400000);
  const day = (text) => fkDay(text).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const passed = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const left = (d) => d <= 0 ? "Last day" : d === 1 ? "1 day" : `${d} days`;
  const leftCell = (d, hot) => `<td><span class="badge ${d <= hot ? "b-expired" : ""}">${esc(left(d))}</span></td>`;
  const n = (k, one, many) => `<b>${k}</b> ${k === 1 ? one : many}`;

  const sum = view === "ranout"
    ? (ranOut.length ? `${n(ranOut.length, "person's", "people's")} 30 days ran out without a driving test. They need to take the forklift course again.`
                     : "Nobody's 30 days have run out.")
    : view === "expiring"
    ? (expiring.length ? `${n(expiring.length, "person's card expires", "people's cards expire")} in the next 60 days, and they haven't started renewing.
        To renew, they take the forklift course again, then the driving test within 30 days.`
                       : "No cards expire in the next 60 days without a renewal under way.")
    : (waiting.length ? `${n(waiting.length, "person is", "people are")} waiting for a driving test, soonest deadline first.`
                      : "Nobody is waiting for a driving test right now.");
  const head = view === "expiring" ? "<th>Card expires</th><th>Left</th>"
    : `<th>Passed the course</th>${view === "ranout" ? "<th>Ran out after</th>" : "<th>Last day for the test</th><th>Left</th>"}`;
  const cells = (r) => view === "expiring" ? `<td>${esc(day(r.expires))}</td>${leftCell(until(r.expires), 7)}`
    : `<td>${esc(passed(r.passed_at))}</td><td>${esc(day(r.last_day))}</td>${view === "ranout" ? "" : leftCell(until(r.last_day), 3)}`;

  const tile = (id, label, list, sub, colour) => cabTile(label, sxNum(list.length), sub,
    { colour, data: `data-fk-view="${id}"`, on: view === id, hot: id === "waiting" && list.length > 0 });
  box.innerHTML = `<div class="sx cab-admin" style="${lit("amber")}">
    <section class="sx-hero"><div class="sx-hero-text">
      <span class="sx-kicker">Forklift certification · Driving Tests Due</span>
      <h2>Who's part-way to a forklift card</h2>
      <p>Getting certified, or renewing, is the forklift course and then a driving test within 30 days of it. These are the people in
        between, and the ones who are due to start again.</p>
    </div></section>
    <div class="sx-tiles" style="--n:3">
      ${tile("waiting", "Waiting for a test", waiting, "passed the course", "amber")}
      ${tile("ranout", "30 days ran out", ranOut, "need the course again", "red")}
      ${tile("expiring", "Card expiring", expiring, "in 60 days, not renewing yet", "steel")}
    </div>
    <section class="sx-panel" style="${lit(view === "ranout" ? "red" : view === "expiring" ? "steel" : "amber")}">
      <header><h3>${view === "ranout" ? "30 days ran out" : view === "expiring" ? "Card expiring" : "Waiting for a test"}</h3><span>${shown.length}</span></header>
      <div class="cab-filters">
        <select id="fkWaitingStore" aria-label="Location">
          <option value="all">All locations</option>${stores.map(x => `<option${x === fkWaitingStore ? " selected" : ""}>${esc(x)}</option>`).join("")}
        </select>
        ${shown.length ? `<span class="row sd-mail-row">${buttons}
          ${emails.length ? `<button type="button" class="ghost" data-sd-copy="${esc(emails.join("; "))}">Copy the addresses</button>` : ""}
          <span class="msg" role="status"></span></span>` : ""}
      </div>
      <p class="note">${sum}</p>
      ${shown.length ? `<div class="lc-scroll grows"><table class="lc-table">
        <thead><tr><th>Name</th><th>Location</th>${head}</tr></thead>
        <tbody>${shown.map(r => `<tr><td><b>${esc(r.name || "No name yet")}</b><small>${esc(r.email || "No email")}</small></td>
          <td>${esc(where(r))}</td>${cells(r)}</tr>`).join("")}</tbody>
      </table></div>
      <p class="note">Email opens your mail app with everyone here in <b>BCC</b>, so nobody sees the others. Write the subject and
        message yourself.${split ? " The list is long, so it's split into a few emails." : ""}${
        noEmail ? ` ${noEmail} ${noEmail === 1 ? "person has" : "people have"} no email on file and ${noEmail === 1 ? "isn't" : "aren't"} included.` : ""}</p>` : ""}
    </section>
  </div>`;
}

$("admin").addEventListener("click", (event) => {
  const view = event.target.closest("[data-fk-view]");
  if (view) { fkWaitingView = view.dataset.fkView; renderFkWaiting(); }
});
$("admin").addEventListener("change", (event) => {
  if (event.target.id === "fkWaitingStore") { fkWaitingStore = event.target.value; renderFkWaiting(); }
});

// ---- the starting list (0174) ------------------------------------------------------------
//
// When a dealer comes onto Agri-Barn, the forklift cards its people already hold
// come in once, from a sheet: Download the sheet, fill in a row per card, upload
// it. The page checks each row first (who it is on the People list, by employee
// number, work email, then name; the classes; the dates) and shows what it found
// before anything is saved. From then on everything is done here, new cards and
// renewals alike, through the driving test. Uploading again replaces the starting
// list and nothing else: tests recorded in Agri-Barn are never touched. Owners only.

let certStart = null;

// The sheet's headings, and the old export's for the same thing.
const CERT_HEADINGS = {
  name: ["name", "operator name", "operator"],
  number: ["employee number", "employee #", "employee no", "employee no.", "number"],
  email: ["work email", "email"],
  classes: ["truck classes", "truck type authorized", "truck types", "classes"],
  evaluated: ["evaluated on", "evaluation date", "evaluated"],
  expires: ["expires", "expiration date", "expires on"],
  evaluator: ["evaluator", "evaluator name"],
  passed: ["successful completion of driving evaluation", "passed"]
};
const CERT_ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"];

// "IV, V", "Class IV; Class V" or "4/5": Class IV and Class V. Anything else is named.
// The sheet's classes are numbers, 1 to 7, which are easier to type than I to VII; either is read,
// with or without "Class", between commas, spaces, slashes or "and".
function certStartClasses(text) {
  const found = new Set(), bad = [];
  String(text || "").replace(/class(es)?/gi, " ").split(/[;,/&+\s]+|\band\b/i).map(t => t.trim().toUpperCase()).filter(Boolean).forEach(t => {
    const k = /^[1-7]$/.test(t) ? CERT_ROMAN[Number(t) - 1] : t;
    if (CERT_ROMAN.includes(k)) found.add(k); else bad.push(t);
  });
  return { classes: CERT_ROMAN.filter(k => found.has(k)).map(k => `Class ${k}`), bad };
}

// Who a row is on the People list: by employee number, then work email, then a name only one person has.
function certStartPerson(name, number, email) {
  const here = plRows.filter(e => !e.left_off_at);
  const num = number ? tsEmployeeNumber(number) : "", mail = String(email || "").trim().toLowerCase();
  if (num) { const e = here.find(x => x.employee_number && tsEmployeeNumber(x.employee_number) === num); if (e) return { e, by: "number" }; }
  if (mail) { const e = here.find(x => (x.email || "").toLowerCase() === mail); if (e) return { e, by: "email" }; }
  const key = tsNameKey(name || "", "");
  const named = key ? here.filter(x => tsNameKey(`${x.first_name || ""} ${x.last_name || ""}`, "") === key) : [];
  return named.length === 1 ? { e: named[0], by: "name" } : null;
}

const certAddYears = (iso, n) => { const [y, m, d] = iso.split("-").map(Number); const t = new Date(Date.UTC(y + n, m - 1, d));
  if (t.getUTCMonth() !== m - 1) t.setUTCDate(0); return t.toISOString().slice(0, 10); };

// A saved sheet can come back as a spreadsheet as easily as a CSV, so both are read the same way.
async function importCertifications(file) {
  let rows;
  try { rows = await rowsFromFile(file); }
  catch (e) {
    $("importResult").innerHTML = `<p class="error">Couldn't read that file: ${esc(e.message)}</p>`;
    return;
  }
  return importCertRows(rows, file.name);
}

// Reads the sheet and shows what it found; nothing is saved until Upload is pressed.
function importCertRows(rows, fileName = "") {
  const header = (rows[0] || []).map(h => String(h ?? "").trim().toLowerCase());
  const col = Object.fromEntries(Object.entries(CERT_HEADINGS).map(([k, names]) => [k, header.findIndex(h => names.includes(h))]));
  if (col.name === -1 || col.evaluated === -1) {
    certStart = null;
    $("importResult").innerHTML = `<p class="error">That isn't the starting list sheet: it needs a Name column and an Evaluated On column.
      Download the sheet above and fill that in.</p>`;
    return;
  }
  const at = (r, k) => col[k] === -1 ? "" : cell(r, col[k]);
  const day = (r, k) => col[k] === -1 ? null : excelDate((r || [])[col[k]]) || toISODate(cell(r, col[k]));
  const today = todayISO();
  const list = rows.slice(1).filter(r => (r || []).some(v => String(v ?? "").trim())).map((r, i) => {
    const name = at(r, "name"), number = at(r, "number"), email = at(r, "email").toLowerCase();
    const evaluated = day(r, "evaluated"), expiresGiven = day(r, "expires");
    const { classes, bad } = certStartClasses(at(r, "classes"));
    const found = certStartPerson(name, number, email);
    const expires = expiresGiven || (evaluated ? certAddYears(evaluated, 3) : null);
    const problems = [], notes = [];
    if (!name) problems.push("no name");
    if (!evaluated) problems.push(at(r, "evaluated") ? `“${at(r, "evaluated")}” isn't a date` : "no evaluation date");
    if (at(r, "expires") && !expiresGiven) problems.push(`“${at(r, "expires")}” isn't a date`);
    if (evaluated && expires && expires < evaluated) problems.push("it expires before it was evaluated");
    if (bad.length) problems.push(`${bad.map(b => `“${b}”`).join(", ")} isn't a truck class (1 to 7)`);
    if (toBool(at(r, "passed")) === false) problems.push("the sheet says they didn't pass");
    if (evaluated && evaluated > today) problems.push("the evaluation is in the future");
    if (!classes.length && !bad.length) notes.push("no truck classes");
    if (!found) notes.push(number ? `employee number ${number} isn't on the People list` : "not on the People list");
    else if (!email && found.e.email) notes.push("work email from the People list");
    if (expires && expires < today) notes.push(`expired ${usDate(expires)}: they'll show as needing a new test`);
    if (!expiresGiven && evaluated) notes.push("expires three years after the evaluation");
    return { line: i + 2, name, found, problems, notes, record: {
      operator_name: name, email: email || (found && found.e.email ? found.e.email.toLowerCase() : "") || null,
      evaluation_date: evaluated, expiration_date: expires, evaluator_name: at(r, "evaluator") || null,
      truck_classes: classes, passed_driving: true, modified_by: "Starting list" } };
  });
  certStart = { list, fileName };
  renderCertStart();
}

function renderCertStart() {
  const box = $("importResult");
  if (!box) return;
  const uploaded = certs.filter(c => c.source === "upload");
  const last = uploaded.map(c => c.imported_at).filter(Boolean).sort().pop();
  const was = uploaded.length ? `<p class="note cs-was">${icon("checkCircle", 15)} The starting list has <b>${uploaded.length}</b>
      ${uploaded.length === 1 ? "card" : "cards"}${last ? `, uploaded ${esc(newsDate(String(last).slice(0, 10)))}` : ""}. Uploading again replaces it.</p>` : "";
  if (!certStart) { box.innerHTML = was; return; }
  const ok = certStart.list.filter(x => !x.problems.length), skip = certStart.list.filter(x => x.problems.length);
  const people = new Set(ok.map(x => x.found ? x.found.e.id : (x.record.email || x.name.toLowerCase()))).size;
  const noted = ok.filter(x => x.notes.some(n => !/^expires three|^work email from/.test(n))).length;
  box.innerHTML = `${was}<div class="tool-preview cs-preview">
    <h3>${esc(certStart.fileName || "The sheet")}</h3>
    <p class="cs-sum"><span class="badge b-current">${ok.length} ready</span>${noted ? ` <span class="badge b-expiring">${noted} with a note</span>` : ""}${
      skip.length ? ` <span class="badge b-expired">${skip.length} can't go in</span>` : ""}
      <span class="note">${ok.length} ${ok.length === 1 ? "card" : "cards"} for ${people} ${people === 1 ? "person" : "people"}. Nothing is saved until you upload.</span></p>
    <div class="lc-scroll grows"><table class="lc-table cs-table">
      <thead><tr><th>Row</th><th>Name</th><th>On the People list</th><th>Classes</th><th>Evaluated</th><th>Expires</th><th>Notes</th></tr></thead>
      <tbody>${certStart.list.map(x => `<tr class="${x.problems.length ? "bad" : ""}">
        <td class="num">${x.line}</td><td><b>${esc(x.name || "—")}</b>${x.record.email ? `<small>${esc(x.record.email)}</small>` : ""}</td>
        <td>${x.found ? `${esc(plName(x.found.e))}<small>${esc([plPlace(x.found.e), `by ${x.found.by}`].filter(Boolean).join(" · "))}</small>` : "—"}</td>
        <td>${esc(x.record.truck_classes.map(k => k.replace("Class ", "")).join(", ") || "—")}</td>
        <td>${x.record.evaluation_date ? esc(usDate(x.record.evaluation_date)) : "—"}</td>
        <td>${x.record.expiration_date ? esc(usDate(x.record.expiration_date)) : "—"}</td>
        <td>${x.problems.length ? `<span class="error">Can't go in: ${esc(x.problems.join("; "))}</span>` : esc(x.notes.join("; "))}</td></tr>`).join("")}</tbody>
    </table></div>
    <div class="row cab-add">
      <button type="button" data-cs-upload ${ok.length ? "" : "disabled"}>Upload ${ok.length} ${ok.length === 1 ? "card" : "cards"}</button>
      <button type="button" class="ghost" data-cs-cancel>Cancel</button>
      ${skip.length ? `<span class="note">Rows that can't go in are left out: fix them in the sheet and upload it again to add them.</span>` : ""}
    </div>
  </div>`;
}

async function certStartUpload(button) {
  const ok = certStart.list.filter(x => !x.problems.length).map(x => x.record);
  const before = certs.filter(c => c.source === "upload").length;
  if (before && !confirm(`Replace the starting list's ${before} ${before === 1 ? "card" : "cards"} with these ${ok.length}? Cards from driving tests recorded in Agri-Barn stay as they are.`)) return;
  button.disabled = true;
  const { error } = await db.rpc("replace_forklift_certifications", { records: ok });
  button.disabled = false;
  if (error) return speak(button.closest(".row"), /Only an owner/.test(error.message) ? "Only an owner uploads the starting list." : error.message, true);
  const fresh = await allRows(() => db.from("forklift_certifications").select("*").order("id"));
  if (fresh.data) certs = fresh.data;
  certStart = null;
  renderCerts();
  $("importResult").insertAdjacentHTML("afterbegin", `<p class="ok">Uploaded ${ok.length} ${ok.length === 1 ? "card" : "cards"}. From now on,
    new cards and renewals are recorded here: the online course or a forklift class, then a driving test in the Forklift Center.</p>`);
}

$("admin").addEventListener("click", (event) => {
  const up = event.target.closest("[data-cs-upload]");
  if (up && certStart) return certStartUpload(up);
  if (event.target.closest("[data-cs-cancel]")) { certStart = null; renderCertStart(); }
});

$("certSearch").addEventListener("input", renderCerts);
$("certStats").addEventListener("click", (event) => {
  const tile = event.target.closest("[data-cert-show]");
  if (tile) { certShow = certShow === tile.dataset.certShow ? "all" : tile.dataset.certShow; renderCerts(); }
});

HOW_IT_WORKS.certs = () => [
  ["Where a card comes from", [
    "A driving test. When someone passes one, their card is here at once, good for three years. There's nothing to approve.",
    `First they pass the forklift course, online or in a class. ${cabGoto("fkwaiting", "Driving Tests Due")} is who's done that and still needs the test.`]],
  ["Reading the list", [
    "The tiles count people, by their newest card. Click one to see only those, and again for every card on file.",
    "An older card stays here, faded, once a newer one replaces it.",
    "<b>PDF</b> is the driving test itself, with who gave it: what OSHA asks you to keep."]],
  ["Renewing", [
    "A card is <b>Expiring</b> for its last 60 days. The person takes the course again, then the driving test. The new card replaces the old one."]],
  ["Taking a card away", [
    "That's done in the Forklift Center's Certification Report, with a reason. It shows here as <b>Removed</b>, and a new driving test puts it right."]],
  ["Starting certifications", [
    "For a company's first day on Agri-Barn, so nobody has to be tested again just to be on the list.",
    "Uploading again replaces the starting list and nothing else. Cards from driving tests recorded here are never touched. Owners only."]],
  ["Who has to have one", [
    `This list is only people who hold a card, or have held one. Who's <i>supposed</i> to is ${cabGoto("fkrequired", "Required Forklift Operators")}.`]]
];

HOW_IT_WORKS.fkwaiting = () => [
  ["The 30 days", [
    "Passing the forklift course opens the driving test for 30 days, counting from the day they passed. After that they take the course again.",
    "The course is the online one, or a class that counts for the driving test in the Course Catalog."]],
  ["The three lists", [
    "<b>Waiting for a test</b>: the soonest deadline first. The last three days are in red.",
    "<b>30 days ran out</b>: who missed it, the most recent first.",
    "<b>Card expiring</b>: a card that runs out in the next 60 days, held by someone who hasn't started renewing."]],
  ["Getting it done", [
    "Pick a location, then email everyone on the list at once, or copy their addresses. Nobody sees who else it went to.",
    `The test is given in the Forklift Center by someone from ${cabGoto("drivingtesters", "Driving Testers")}. The person comes off this list as soon as they pass.`]],
  ["Not passing", [
    "Someone who doesn't pass stays on the list, and can be tested again within the same 30 days."]]
];
