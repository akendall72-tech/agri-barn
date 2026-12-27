// Section 609 (migration 0205): Prime Theory Labs' own certification, in
// Online Courses
//
// Only where the platform has switched it on for the company (platform.js).
// Somebody registers with a photo of their ID and gets their own 8-digit
// Prime Theory Labs number, studies the slides, says when they've finished,
// and takes the test once their ID is approved. The database decides every
// step and marks the test: my_609() says where somebody stands, and nothing
// this page is sent says which answers are right. Until EPA approves the
// program it's all a trial, and says so everywhere.
//
// The certificate and wallet card are drawn in course-609-certificate.js; the
// platform's side of it is course-609-platform.js.

let s6 = { on: false }, s6Screen = "home", s6Said = "", s6Bad = "", s6Busy = false;
// The course: its slides once they're asked for, and which one is showing.
let s6Deck = null, s6At = 0;
// The test being taken: its questions, and each one's answer so far.
let s6Test = null, s6Picked = {};

const S6_IDS = { drivers_license: "Driver's license", state_id: "State ID card", passport: "Passport",
  military_id: "Military ID", other: "Another photo ID" };
const S6_PHOTO_MB = 10;   // the course-609-ids bucket's own limit
const S6_FINISHED = "I have gone through the whole course and reviewed the course documents.";   // finish_609_course()'s words
const S6_TRIAL = "This program is a trial. EPA hasn't approved it yet, so a certificate from it is a sample and certifies no one.";

const s6Day = (at) => at ? new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
const s6Time = (at) => at ? new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
const s6Count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

async function loadCourse609() {
  if (!me || noCompany()) { s6 = { on: false }; return; }
  // Before 0205 there's no such function, and no such course.
  const { data, error } = await db.rpc("my_609");
  s6 = error || !data ? { on: false } : data;
}

// Its card, first in Online Courses. Nothing, for a company without it.
function s6CourseCard() {
  if (!s6.on && !s6.certificate) return "";
  const done = !!s6.certificate && !s6.certificate.canceled_at, state = s6Standing();
  return `<div class="cab-card oc-card${done ? " done" : ""}" style="${lit(done ? "green" : "slate")}">
      <div class="oc-main">
        <span class="cab-tag">${s6.official ? "EPA certification" : "Trial"}</span>
        <b>Section 609 Technician Certification</b>
        <p>For anyone who services the air conditioning on cars, trucks and farm machinery. Prime Theory Labs' course and test: register,
          study at your own pace, and get certified.</p>
        <span class="oc-state ${done ? "done" : s6.me ? "going" : ""}">${esc(state)}</span>
      </div>
      <button type="button" class="oc-go" data-view="course609">${s6.me ? "Open" : "Register"} &rarr;</button>
    </div>`;
}

// Where somebody stands, in a line.
function s6Standing() {
  const cert = s6.certificate, why = (s6.test || {}).why;
  return cert && cert.canceled_at ? "Your certification was canceled"
    : cert ? cert.trial ? `Passed the trial ${newsDate(cert.certified_on)}` : `Certified ${newsDate(cert.certified_on)}`
    : !s6.me ? "Not registered yet"
    : s6.me.id_status === "declined" ? "Send a new photo of your ID"
    : why === "course" ? "Registered. Go through the course next"
    : why === "id" ? "Course finished. Your ID is being checked"
    : why === "wait" ? `The test opens again ${s6Time(s6.test.opens_at)}`
    : why === "going" ? "You have a test started"
    : why === "ready" ? "Your test is open" : "Registered";
}

function course609View() {
  // What's happened since the page loaded: an ID approved, a wait over.
  setTimeout(async () => { await loadCourse609(); if (!screenTouched) s6Draw(); });
  if (s6Screen !== "test") s6Screen = "home";
  return hero("Section 609 Certification", "Prime Theory Labs' course and test for servicing motor vehicle and farm machinery air conditioners.")
    + `<div class="s6" id="s6Body">${s6Html()}</div>`;
}

function s6Draw(top) {
  const box = $("s6Body");
  if (!box) return;
  box.innerHTML = s6Html();
  s6ShowSlide();
  if (top) window.scrollTo(0, 0);
}

function s6Html() {
  if (!s6.on && !s6.certificate) {
    return `<div class="ev-card ev-note" style="${lit("slate")}"><b>Not open for your company</b>
      <p>Prime Theory Labs opens Section 609 certification a company at a time.</p></div>`;
  }
  const screen = !s6.me ? "register" : s6Screen;
  return `${s6.official ? "" : `<p class="s6-trial">${icon("info", 18)}<span>${esc(S6_TRIAL)}</span></p>`}
    ${s6Said ? `<p class="s6-said" role="status">${icon("checkCircle", 18)}<span>${esc(s6Said)}</span></p>` : ""}
    ${s6Bad ? `<p class="s6-why" role="alert">${esc(s6Bad)}</p>` : ""}
    ${screen === "register" ? s6RegisterHtml() : screen === "course" ? s6CourseHtml()
      : screen === "sign" ? s6SignHtml() : screen === "test" && s6Test ? s6TestHtml() : s6HomeHtml()}`;
}

const s6Back = (words = "Back to my certification") =>
  `<button type="button" class="s6-back" data-s6="home">${icon("chevronLeft", 16)}${esc(words)}</button>`;

// ---- where they are: their number, the four steps, their tests ----------------------------

function s6HomeHtml() {
  const my = s6.me, test = s6.test || {}, cert = s6.certificate;
  const certified = cert && !cert.canceled_at;
  // Certified already, and the program is off here now: only the certificate.
  const steps = !s6.on ? [] : [
    { title: "Register", done: true, says: `Registered ${s6Day(my.registered_at)}, as ${my.legal_name}`,
      go: my.id_status === "waiting" ? ["register", "Change my details"] : null },
    { title: "Study the course", done: !!my.course_done_at,
      says: my.course_done_at ? `You finished it ${s6Day(my.course_done_at)}. It stays open to look things up.`
        : s6.slides ? `${s6.slides} slides with notes. Take as long as you like.` : "The course isn't here yet.",
      go: s6.slides ? ["course", my.course_done_at ? "Open the course" : my.place ? "Carry on" : "Start the course"] : null },
    { title: "ID check", done: my.id_status === "approved", bad: my.id_status === "declined",
      says: my.id_status === "approved" ? `Approved ${s6Day(my.id_decided_at)}.${my.photo_deleted_at ? " The photo has been deleted." : ""}`
        : my.id_status === "declined" ? `${my.id_reason || "It wasn't approved."} Send a new photo.`
        : `Sent ${s6Day(my.id_sent_at)}. Prime Theory Labs checks it by hand, so look back here.`,
      go: my.id_status === "declined" ? ["register", "Send a new photo"] : null },
    { title: "Take the test", done: test.why === "passed", says: s6TestSays(test),
      go: test.why === "going" ? ["test", "Go on with the test"] : test.why === "ready" ? ["sign", "Take the test"] : null }];
  const now = steps.findIndex(s => !s.done);
  return `<section class="s6-panel s6-id" style="${lit("slate")}">
      <div><span class="s6-eyebrow">Your Prime Theory Labs ID number</span><b class="s6-number">${esc(my.number)}</b></div>
      <p>${esc(my.legal_name)}<small>${esc([my.employer, my.city, my.state].filter(Boolean).join(", "))}</small></p>
    </section>
    ${cert ? s6CertificateHtml(cert, certified) : ""}
    ${steps.length ? `<ol class="s6-steps">${steps.map((s, n) => `<li class="${s.done ? "done" : s.bad ? "bad" : n === now ? "now" : ""}">
        <span class="s6-mark" aria-hidden="true">${s.done ? icon("checkCircle", 26) : n + 1}</span>
        <span class="s6-step"><b>${esc(s.title)}${s.done ? `<span class="s6-hidden">, done</span>` : ""}</b><span>${esc(s.says)}</span></span>
        ${s.go ? `<button type="button" class="${s.done ? "s6-quiet" : "oc-go"}" data-s6="${s.go[0]}"${s6Busy ? " disabled" : ""}>${esc(s.go[1])}</button>` : ""}
      </li>`).join("")}</ol>` : ""}
    ${s6TriesHtml()}`;
}

function s6TestSays(test) {
  const rules = `${s6.total || 20} questions, and ${s6.pass_mark || 16} right passes. You can use the course while you take it.`;
  return test.why === "passed" ? "Passed."
    : test.why === "ready" ? rules
    : test.why === "going" ? `Started ${s6Time(test.started_at)}. Your answers so far are saved.`
    : test.why === "wait" ? `It opens again ${s6Time(test.opens_at)}. Go over the course before then.`
    : test.why === "notready" ? "The test isn't here yet."
    : "It opens once you've finished the course and your ID is approved.";
}

function s6CertificateHtml(cert, good) {
  if (!good) {
    return `<section class="s6-panel" style="${lit("red")}"><h2>Certification canceled</h2>
      <p>${esc(cert.canceled_why)}</p><p class="s6-small">Canceled ${esc(s6Day(cert.canceled_at))}. You can't use its certificate or wallet card.</p></section>`;
  }
  return `<section class="s6-panel s6-cert" style="${lit("green")}">
      <div><h2>${cert.trial ? "You passed the trial" : "You're certified"}</h2>
        <p>${cert.trial ? "These are samples, to see how it will look. Once EPA approves the program you take the test again for the real one."
          : `Certified under Section 609 of the Clean Air Act on ${esc(newsDate(cert.certified_on))}. It doesn't expire. Keep a copy where you work.`}</p></div>
      <div class="s6-cert-go"><button type="button" class="oc-go" data-s6-pdf="certificate">${cert.trial ? "Sample certificate" : "Certificate"}</button>
        <button type="button" class="s6-quiet" data-s6-pdf="card">Wallet card</button></div>
    </section>`;
}

function s6TriesHtml() {
  const tries = s6.tries || [];
  if (!tries.length) return "";
  return `<section class="s6-panel" style="${lit("steel")}"><h2>Your tests</h2>
      <ul class="s6-tries">${tries.map(t => `<li>
        <span class="s6-try"><b class="${t.passed ? "good" : "short"}">${t.score} of ${t.total}</b>
          <span>${t.trial ? "Trial: " : ""}${t.passed ? "passed" : `not passed. It takes ${t.pass_mark}`}<small>${esc(s6Time(t.finished_at))}</small></span></span>
        <span class="s6-topics">${(t.topics || []).map(x => `<span>${esc(x.name)}<b>${x.right} of ${x.of}</b></span>`).join("")}</span></li>`).join("")}</ul>
      <p class="s6-small">You see how you did in each part, not which questions you missed: they're used again.</p>
    </section>`;
}

// ---- registering, and sending it again -----------------------------------------------------

function s6RegisterHtml() {
  const my = s6.me, d = my || { legal_name: (profile && profile.full_name) || "", employer: companyLegal(), contact: (profile && profile.email) || "" };
  const kept = my && my.id_status === "waiting";
  return `${my ? s6Back() : `<section class="s6-panel" style="${lit("slate")}"><h2>How it works</h2>
      <p>Federal law asks for this before any work that could let refrigerant out: on cars and trucks when it's done for pay, and on tractors, combines
        and sprayers whether it's paid or not. (On farm machines, Section 608 Type II counts too.)</p>
      <ol class="s6-how"><li>Register here with a photo of your ID. You get an ID number that's yours for good.</li>
        <li>Study the course at your own pace${s6.slides ? `: ${s6.slides} slides with notes` : ""}. Say so when you've finished.</li>
        <li>Prime Theory Labs checks your ID and your test opens.</li>
        <li>Pass the test: ${s6.pass_mark || 16} of ${s6.total || 20} questions, with the course open beside you. Your certificate and wallet card are made
          right away. If you don't pass, you can take another test${s6.retry_hours ? ` after ${s6Count(s6.retry_hours, "hour", "hours")}` : ""}, as often as you need. It's free.</li></ol></section>`}
    <form class="card s6-form" id="s6Form" novalidate>
      <h2>${my ? my.id_status === "declined" ? "Send your ID again" : "Change your details" : "Register"}</h2>
      ${my && my.id_status === "declined" && my.id_reason ? `<p class="s6-why">${esc(my.id_reason)}</p>` : ""}
      <div class="fields">
        <div class="wide"><label for="s6Name">Full legal name</label><input id="s6Name" maxlength="100" autocomplete="name" value="${esc(d.legal_name)}">
          <p class="note">As your ID has it. It goes on your certificate, and can't change once your ID is approved.</p></div>
        <div class="wide"><label for="s6Employer">Employer</label><input id="s6Employer" maxlength="100" autocomplete="organization" value="${esc(d.employer || "")}"></div>
        <div><label for="s6City">City</label><input id="s6City" maxlength="80" value="${esc(d.city || "")}"></div>
        <div><label for="s6State">State</label><input id="s6State" maxlength="40" value="${esc(d.state || "")}"></div>
        <div class="wide"><label for="s6Contact">Email or phone</label><input id="s6Contact" maxlength="120" value="${esc(d.contact || "")}">
          <p class="note">For Prime Theory Labs to reach you about your certification.</p></div>
        <div class="wide"><label class="s6-check"><input type="checkbox" id="s6Translator"${d.translator ? " checked" : ""}>
          <span>A translator is helping me. This will be noted on my certificate.</span></label></div>
        <div><label for="s6Kind">Your photo ID</label><select id="s6Kind"><option value="">Pick one</option>${Object.entries(S6_IDS).map(([id, name]) =>
          `<option value="${id}"${d.id_kind === id ? " selected" : ""}>${esc(name)}</option>`).join("")}</select></div>
        <div class="wide cy-file"><label for="s6Photo">${kept ? "A new photo of it, only if the one you sent was wrong" : "A photo of it"}</label>
          <input type="file" id="s6Photo" accept="image/*">
          <p class="note">The side with your picture, sharp enough to read your name and the expiration date. You can cover its number and your address.</p></div>
      </div>
      <p class="s6-private">${icon("lock", 17)}<span>Only Prime Theory Labs sees your ID, to check it's you, and deletes the photo once it's checked. Your
        company can't see it, or your answers or scores.</span></p>
      <div class="row"><button type="submit">${my ? my.id_status === "declined" ? "Send it again" : "Save" : "Register"}</button></div>
      <p class="msg" role="status"></p>
    </form>`;
}

async function s6Register(form) {
  const details = { legal_name: $("s6Name").value.trim(), employer: $("s6Employer").value.trim(), city: $("s6City").value.trim(),
    state: $("s6State").value.trim(), contact: $("s6Contact").value.trim(), translator: String($("s6Translator").checked), id_kind: $("s6Kind").value };
  const file = $("s6Photo").files[0], kept = s6.me && s6.me.id_status === "waiting", button = form.querySelector('button[type="submit"]');
  if (!/^\S+\s+\S/.test(details.legal_name)) return speak(form, "Give your full legal name, first and last, as your ID has it.", true);
  if (!details.employer || !details.city || !details.state || !details.contact) return speak(form, "Fill in your employer, city, state, and an email or phone number.", true);
  if (!details.id_kind) return speak(form, "Say what kind of ID it is.", true);
  if (!file && !kept) return speak(form, "Add a photo of your ID.", true);
  button.disabled = true;
  let path = null;
  if (file) {
    speak(form, "Sending your ID…", false);
    const photo = await certificatePicture(file);
    const stop = !["image/jpeg", "image/png"].includes(photo.type) ? "This browser can't read that picture. Take a new photo, or save it as a JPEG first."
      : photo.blob.size > S6_PHOTO_MB * 1048576 ? `That photo is over ${S6_PHOTO_MB} MB. Choose a smaller one.` : "";
    if (stop) { button.disabled = false; return speak(form, stop, true); }
    path = `${me.id}/${crypto.randomUUID()}.${photo.type === "image/png" ? "png" : "jpg"}`;
    const { error } = await db.storage.from("course-609-ids").upload(path, photo.blob, { contentType: photo.type });
    if (error) { button.disabled = false; return speak(form, `The photo didn't send (${error.message}). Try again.`, true); }
  }
  const first = !s6.me;
  const { data, error } = await db.rpc("register_609", { details, photo: path });
  if (error) {
    if (path) await db.storage.from("course-609-ids").remove([path]);
    button.disabled = false;
    return speak(form, error.message, true);
  }
  if (data.remove) await db.storage.from("course-609-ids").remove([data.remove]);
  s6 = data.mine;
  s6Bad = "";
  s6Said = first ? `You're registered. Your Prime Theory Labs ID number is ${s6.me.number}.` : file ? "Your ID is sent." : "Saved.";
  s6Screen = "home";
  s6Draw(true);
}

// ---- the course: a slide at a time, with its notes under it ---------------------------------

async function s6LoadDeck() {
  if (s6Deck) return "";
  const { data, error } = await db.rpc("my_609_slides");
  if (error || !data || !(data.slides || []).length) return error ? error.message : "The course isn't here yet.";
  s6Deck = data;
  return "";
}

async function s6OpenCourse() {
  s6Busy = true; s6Bad = s6Said = ""; s6Draw();
  s6Bad = await s6LoadDeck();
  s6Busy = false;
  if (!s6Bad) {
    s6At = Math.max(0, s6Deck.slides.findIndex(s => s.id === (s6.me || {}).place));
    s6Screen = "course";
  }
  s6Draw(true);
}

function s6CourseHtml() {
  const my = s6.me;
  return `${s6Test && (s6.test || {}).why === "going" ? `<button type="button" class="s6-back" data-s6="test">${icon("chevronLeft", 16)}Back to the test</button>` : s6Back()}
    <div id="s6Deck">${s6DeckHtml()}</div>
    ${my.course_done_at ? "" : `<section class="card s6-form" id="s6Finish"><h2>Finished?</h2>
      <label class="s6-check"><input type="checkbox" id="s6Agree"><span>${esc(S6_FINISHED)}</span></label>
      <div class="row"><button type="button" data-s6-finish>I've finished the course</button></div>
      <p class="msg" role="status"></p></section>`}`;
}

// One slide and its notes. The platform's page shows the course the same way.
function s6DeckHtml() {
  const slides = s6Deck.slides, slide = slides[s6At], sections = [...new Set(slides.map(s => s.section))];
  return `<div class="s6-deck">
      <div class="s6-bar">
        <label class="s6-hidden" for="s6Jump">Go to a slide</label>
        <select id="s6Jump">${sections.map(name => `<optgroup label="${esc(name)}">${slides.map((s, n) => s.section !== name ? ""
          : `<option value="${n}"${n === s6At ? " selected" : ""}>${n + 1}. ${esc(s.title)}</option>`).join("")}</optgroup>`).join("")}</select>
        <span class="s6-of" aria-live="polite">${s6At + 1} of ${slides.length}</span>
        <button type="button" class="ghost" data-s6-turn="-1" aria-label="Previous slide"${s6At ? "" : " disabled"}>${icon("chevronLeft", 18)}</button>
        <button type="button" class="ghost" data-s6-turn="1" aria-label="Next slide"${s6At < slides.length - 1 ? "" : " disabled"}>${icon("chevronRight", 18)}</button>
      </div>
      <div class="s6-scroll" tabindex="0" role="group" aria-label="The slide"><div class="s6-stage">
        <iframe id="s6Slide" title="${esc(`Slide ${s6At + 1}: ${slide.title}`)}" sandbox="allow-popups allow-popups-to-escape-sandbox" tabindex="-1"></iframe></div></div>
      ${(slide.notes || []).length ? `<div class="s6-notes"><h3>Notes</h3>${slide.notes.map(p => `<p>${esc(p)}</p>`).join("")}</div>` : ""}
      <div class="s6-turn"><button type="button" class="ghost" data-s6-turn="-1"${s6At ? "" : " disabled"}>Previous</button>
        <button type="button" data-s6-turn="1"${s6At < slides.length - 1 ? "" : " disabled"}>Next slide</button></div>
    </div>`;
}

// The slide is drawn 1920 across in a page of its own, where nothing runs, and
// shrunk to the room there is.
const s6Fit = new ResizeObserver(entries => entries.forEach(e => {
  const frame = e.target.querySelector("iframe");
  if (frame) frame.style.transform = `scale(${e.contentRect.width / 1920})`;
}));
function s6ShowSlide() {
  const frame = $("s6Slide");
  s6Fit.disconnect();
  if (!frame || !s6Deck) return;
  frame.srcdoc = `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700&display=swap">
    <style>html,body{margin:0;overflow:hidden}section{position:relative;width:1920px;height:1080px;box-sizing:border-box;overflow:hidden}
      table{border-collapse:collapse}.arrow{position:absolute;inset:0;width:1920px;height:1080px}
      ${s6Deck.css || ""}</style></head><body>${s6Deck.slides[s6At].html}</body></html>`;
  s6Fit.observe(frame.parentElement);
}

function s6Turn(to) {
  if (!s6Deck || to < 0 || to >= s6Deck.slides.length || to === s6At) return;
  s6At = to;
  const box = $("s6Deck");
  if (!box) return;
  const focused = document.activeElement && document.activeElement.closest(".s6-turn") ? ".s6-turn" : ".s6-bar";
  const way = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.s6Turn : null;
  box.innerHTML = s6DeckHtml();
  s6ShowSlide();
  if (way) { const again = box.querySelector(`${focused} [data-s6-turn="${way}"]`); if (again) again.focus({ preventScroll: true }); }
  const bar = box.querySelector(".s6-bar");
  if (bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: "start" });
  // Where to pick up from, a moment after they stop turning.
  if (viewShown !== "course609" || !s6.me) return;
  clearTimeout(s6Turn.timer);
  const slide = s6.me.place = s6Deck.slides[s6At].id;
  s6Turn.timer = setTimeout(() => db.rpc("save_609_place", { slide }).then(() => {}, () => {}), 1200);
}

// ---- the test ------------------------------------------------------------------------------

function s6SignHtml() {
  const my = s6.me;
  return `${s6Back()}
    <form class="card s6-form" id="s6Sign" novalidate>
      <h2>Before you start</h2>
      <p>${s6.total || 20} questions, one answer each, and ${s6.pass_mark || 16} right passes. Take as long as you need: your answers are saved as you go.
        If you don't pass, you get a different test${s6.retry_hours ? ` after ${s6Count(s6.retry_hours, "hour", "hours")}` : ""}.</p>
      <dl class="s6-facts"><div><dt>Name</dt><dd>${esc(my.legal_name)}</dd></div><div><dt>Prime Theory Labs ID number</dt><dd>${esc(my.number)}</dd></div>
        <div><dt>Employer</dt><dd>${esc(my.employer)}</dd></div></dl>
      <h3>My statement</h3>
      <ul class="s6-statement">${(s6.statement || []).map(line => `<li>${esc(line)}</li>`).join("")}</ul>
      <label class="s6-check"><input type="checkbox" id="s6Helped"${my.translator ? " checked" : ""}>
        <span>A translator is helping me with this test. This will be noted on my certificate.</span></label>
      <label class="s6-check"><input type="checkbox" id="s6Swear"><span>I agree to this statement and to sign it electronically.</span></label>
      <div class="fields"><div class="wide"><label for="s6Signed">Type your full legal name to sign</label>
        <input id="s6Signed" maxlength="100" autocomplete="off" placeholder="${esc(my.legal_name)}"></div></div>
      <div class="row"><button type="submit">Sign and start the test</button></div>
      <p class="msg" role="status"></p>
    </form>`;
}

async function s6Start(form) {
  const button = form.querySelector('button[type="submit"]');
  if (!$("s6Swear").checked) return speak(form, "Read the statement and tick that you agree to it.", true);
  if (!$("s6Signed").value.trim()) return speak(form, "Type your full legal name to sign.", true);
  button.disabled = true;
  const { data, error } = await db.rpc("start_609_test", { signed: $("s6Signed").value, agreed: true, translator: $("s6Helped").checked });
  if (error) { button.disabled = false; return speak(form, error.message, true); }
  s6TakeTest(data);
  s6.test = { open: true, why: "going", started_at: data.started_at };
  s6Said = s6Bad = "";
  s6Screen = "test";
  s6Draw(true);
}

function s6TakeTest(data) {
  s6Test = data;
  s6Picked = { ...(data.answers || {}) };
}

async function s6OpenTest() {
  s6Said = s6Bad = "";
  if (!s6Test) {
    const { data, error } = await db.rpc("my_609_test");
    if (error || !data) { s6Bad = error ? error.message : "You don't have a test started."; await loadCourse609(); return s6Draw(true); }
    s6TakeTest(data);
  }
  s6Screen = "test";
  s6Draw(true);
}

function s6TestHtml() {
  const asked = s6Test.questions;
  return `<div class="s6-testbar"><span><b id="s6Answered">${s6Answered()}</b> of ${asked.length} answered</span>
      <button type="button" class="ghost" data-s6="course">Look at the course</button></div>
    <form class="s6-test" id="s6TestForm" novalidate>
      ${asked.map((q, n) => `<fieldset class="card s6-q" id="s6Q-${esc(q.id)}"><legend><span class="s6-qn">${n + 1}</span><span>${esc(q.q)}</span></legend>
        ${q.options.map((o, i) => `<label class="s6-option"><input type="radio" name="q-${esc(q.id)}" data-s6-q="${esc(q.id)}" value="${i}"${
          String(s6Picked[q.id]) === String(i) ? " checked" : ""}><span>${esc(o)}</span></label>`).join("")}</fieldset>`).join("")}
      <div class="card s6-form"><p>Once you hand it in, your answers can't be changed.</p>
        <div class="row"><button type="submit">Hand in the test</button></div><p class="msg" role="status"></p></div>
    </form>`;
}

const s6Answered = () => s6Test ? s6Test.questions.filter(q => q.id in s6Picked).length : 0;

function s6Pick(input) {
  s6Picked[input.dataset.s6Q] = Number(input.value);
  input.closest(".s6-q").classList.remove("missed");
  if ($("s6Answered")) $("s6Answered").textContent = s6Answered();
  clearTimeout(s6Pick.timer);
  const test = s6Test.id, picked = { ...s6Picked };
  s6Pick.timer = setTimeout(() => db.rpc("save_609_answers", { test, picked }).then(() => {}, () => {}), 700);
}

async function s6HandIn(form) {
  const last = form.querySelector(".s6-form"), button = form.querySelector('button[type="submit"]');
  const missed = s6Test.questions.map((q, n) => ({ q, n: n + 1 })).filter(x => !(x.q.id in s6Picked));
  form.querySelectorAll(".s6-q").forEach(f => f.classList.toggle("missed", missed.some(x => f.id === `s6Q-${x.q.id}`)));
  if (missed.length) {
    $(`s6Q-${missed[0].q.id}`).scrollIntoView({ block: "center" });
    return speak(last, `${missed.length === 1 ? "Question" : "Questions"} ${missed.map(x => x.n).join(", ")} ${missed.length === 1 ? "has" : "have"} no answer yet.`, true);
  }
  if (!confirm("Hand in your test? Your answers can't be changed after.")) return;
  clearTimeout(s6Pick.timer);
  button.disabled = true;
  speak(last, "Marking it…", false);
  const { data, error } = await db.rpc("finish_609_test", { test: s6Test.id, picked: s6Picked });
  if (error) { button.disabled = false; return speak(last, error.message, true); }
  s6 = data;
  s6Test = null; s6Picked = {};
  const got = s6.tries[0];
  s6Said = got.passed ? `You passed, with ${got.score} of ${got.total}.` : "";
  s6Bad = got.passed ? "" : `You got ${got.score} of ${got.total}, and it takes ${got.pass_mark} to pass.${
    s6.test.why === "wait" ? ` You can take another test ${s6Time(s6.test.opens_at)}.` : " You can take another test."}`;
  s6Screen = "home";
  s6Draw(true);
}

async function s6FinishCourse(button) {
  const box = $("s6Finish");
  if (!$("s6Agree").checked) return speak(box, "Tick the box to say you've gone through it all.", true);
  button.disabled = true;
  const { data, error } = await db.rpc("finish_609_course");
  if (error) { button.disabled = false; return speak(box, error.message, true); }
  s6 = data;
  s6Bad = "";
  s6Said = s6.test.why === "ready" ? "Course finished. Your test is open." : "Course finished. Your test opens once your ID is approved.";
  s6Screen = "home";
  s6Draw(true);
}

document.addEventListener("click", (event) => {
  const go = event.target.closest("[data-s6]");
  if (go) {
    const to = go.dataset.s6;
    if (to === "course") return void s6OpenCourse();
    if (to === "test") return void s6OpenTest();
    s6Said = s6Bad = "";
    s6Screen = to;
    return s6Draw(true);
  }
  const turn = event.target.closest("[data-s6-turn]");
  if (turn) return s6Turn(s6At + Number(turn.dataset.s6Turn));
  const finish = event.target.closest("[data-s6-finish]");
  if (finish) return void s6FinishCourse(finish);
  const pdf = event.target.closest("[data-s6-pdf]");
  if (pdf) s6SavePdf(pdf.dataset.s6Pdf, s6.certificate);
});

document.addEventListener("submit", (event) => {
  const act = { s6Form: s6Register, s6Sign: s6Start, s6TestForm: s6HandIn }[event.target.id];
  if (!act) return;
  event.preventDefault();
  act(event.target);
});

document.addEventListener("change", (event) => {
  if (event.target.id === "s6Jump") s6Turn(Number(event.target.value));
  if (event.target.dataset && event.target.dataset.s6Q) s6Pick(event.target);
});

// The arrow keys turn the slides, unless they're for something else.
document.addEventListener("keydown", (event) => {
  if (!$("s6Deck") || !["ArrowLeft", "ArrowRight"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.target.closest("input, select, textarea, .s6-scroll")) return;
  event.preventDefault();
  s6Turn(s6At + (event.key === "ArrowRight" ? 1 : -1));
});
