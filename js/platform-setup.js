// Setting up a company, from the Platform page (migration 0210)
//
// The form a platform owner fills in on the phone with a new owner, and one
// button that makes everything it says: the company, its locations and groups,
// what it uses, and its first owner on the People list with a join slip that
// makes them the owner. Each company's barn is on its card, with what it's
// waiting on and for how long. A practice company needs only a name: no barn,
// and it can be deleted for good. The barn itself is barn.js; the sheets to
// send are setup-sheets.js.

let psSetups = null;      // each company's barn, by id; null when it can't be asked
let psNote = "";          // why not
let psForm = null, psWrong = "", psBusy = false;
let psMade = null;        // what the last Build it answered, until it's put away
let psSlip = {};          // a new slip made on a company's card, by company

// Addresses anyone can have, so never a company's own domain. 0210 refuses the same ones.
const PS_ANYONES = ["gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "mac.com",
  "aol.com", "comcast.net", "proton.me", "protonmail.com"];
const PS_GROUPS = ["Service", "Parts", "Sales", "Office"];
// The questions about Admin → Features' switches; the rest start on.
const PS_ASKED = { communities: "Social", trivia: "Trivia", fitness: "The Fitness Challenge", support_requests: "Support requests", special_tools: "Special tools" };

const psBlank = () => ({ kind: "", name: "", legal: "", short: "", domains: "", typed: {}, first: "", last: "", email: "", job: "", place: "",
  places: "", zone: "America/Boise", mixed: false, zones: {}, forklifts: "", cranes: "", microsoft: "", agco: "no", motive: "no",
  uses: Object.keys(PS_ASKED), groups: PS_GROUPS, more: "", barn: true, fill: true, signin: false });

async function psLoad() {
  const { data, error } = await db.rpc("platform_setups");
  psSetups = error ? null : Object.fromEntries((data || []).map(s => [s.id, s]));
  psNote = !error ? "" : /platform_setups|schema cache|does not exist/i.test(error.message)
    ? "Run migrations 0209_starter_lists.sql and 0210_raising_a_barn.sql in the SQL editor, then reload this page." : error.message;
}

// ---- the form ---------------------------------------------------------------------------------

const psPlaces = () => psForm.places.split("\n").map(p => p.trim()).filter(Boolean);
const psDomainOf = (email) => { const d = (email.split("@")[1] || "").trim().toLowerCase(); return /\.[a-z]{2,}$/.test(d) && !PS_ANYONES.includes(d) ? d : ""; };
const psZoneName = (label) => label.split(" (")[0];

const psAsk = (field, question, hint, choices = [["yes", "Yes"], ["no", "No"]]) => `<div class="ps-ask" role="group" aria-label="${esc(question)}">
    <span><b>${question}</b>${hint ? `<small>${hint}</small>` : ""}</span>
    <span class="ps-choice">${choices.map(([value, label]) =>
      `<button type="button" data-ps-set="${field}" value="${value}" aria-pressed="${psForm[field] === value}">${label}</button>`).join("")}</span></div>`;
const psText = (field, label, more = "", note = "") => `<div><label for="ps-${field}">${label}</label>
    <input type="text" id="ps-${field}" data-ps="${field}" value="${esc(psForm[field])}" autocomplete="off" ${more}>${note ? `<p class="note">${note}</p>` : ""}</div>`;
const psTick = (field, label, note = "") => `<label class="ps-tick"><input type="checkbox" id="ps-${field}" data-ps-tick="${field}"${psForm[field] ? " checked" : ""}>
    <span><b>${label}</b>${note ? `<small>${note}</small>` : ""}</span></label>`;

function psFormCard() {
  if (psNote) return `<section class="sx-panel" style="${lit("green")}"><header><h3>Build a company</h3></header><p class="note">${esc(psNote)}</p></section>`;
  if (!psForm) psForm = psBlank();
  return `<section class="sx-panel ps" id="psCard" style="${lit("green")}">
      <header><h3>Build a company</h3><button type="button" class="sx-link" data-ps-do="gather">Gather sheet (PDF)</button></header>
      ${psMade ? psMadeHtml() : `<div id="psForm">${psFormHtml()}</div>`}
    </section>`;
}

function psFormHtml() {
  const f = psForm;
  const kinds = psAsk("kind", "Who is it for?", "", [["real", "A real company"], ["practice", "A practice company"]]);
  const foot = `${psWrong ? `<p class="error" role="alert" id="psWrong">${esc(psWrong)}</p>` : ""}
    <div class="pf-actions"><button type="button" class="bn-btn" data-ps-do="build"${psBusy ? " disabled" : ""}>${psBusy ? "Building…" : "Build it"}</button>
      <button type="button" class="ghost" data-ps-do="clear"${psBusy ? " disabled" : ""}>Start over</button></div>`;
  if (!f.kind) return `<p class="note">Send the gather sheet before the call. Then fill this in while you talk, and press one button.</p>${kinds}`;
  if (f.kind === "practice") {
    return `${kinds}
      <div class="pf-fields">${psText("name", "Name", `maxlength="40" placeholder="Practice Barn"`)}${psText("short", "Short name", `maxlength="40"`, "Lower case and dashes. It can't change later.")}</div>
      ${psTick("fill", "Fill it with made-up people", "Two locations, ten people, a class, cranes, forklifts, vehicles, tools and posts. Without it, it has only the starter checklists.")}
      ${psTick("signin", "Make an owner I can sign in as", "For trying it on a phone. Without one, open it from its card here, on this page.")}
      <p class="note">No barn, no setup reminders and no 30-day look back. It can be deleted for good.</p>${foot}`;
  }
  return `${kinds}
    <h4 class="sub">The company</h4>
    <div class="pf-fields">
      ${psText("name", "Name", `maxlength="40" placeholder="Ridgeline Ag"`)}
      ${psText("legal", "Legal name", `maxlength="80" placeholder="The same, unless you're told otherwise"`)}
      ${psText("first", "Owner's first name", `maxlength="60"`)}${psText("last", "Owner's last name", `maxlength="60"`)}
      ${psText("email", "Owner's work email", `inputmode="email" autocapitalize="off" spellcheck="false" maxlength="120"`)}
      ${psText("job", "Owner's job title", `maxlength="80" placeholder="General Manager"`)}
      ${psText("domains", "Email domain", `autocapitalize="off" spellcheck="false"`, "Everyone's work email ends with it. Leave it empty if they use Gmail or the like.")}
      ${psText("short", "Short name", `autocapitalize="off" spellcheck="false" maxlength="40"`, "Lower case and dashes. It can't change later.")}
    </div>
    <h4 class="sub">Where</h4>
    <div class="pf-fields">
      <div><label for="ps-places">Locations, one to a line</label>
        <textarea id="ps-places" data-ps="places" rows="5" placeholder="Twin Falls&#10;Burley">${esc(f.places)}</textarea></div>
      <div><label for="ps-zone">Their time zone</label>
        <select id="ps-zone" data-ps="zone">${EVENT_ZONES.map(([v, l]) => `<option value="${v}"${v === f.zone ? " selected" : ""}>${esc(psZoneName(l))}</option>`).join("")}</select>
        <label class="ps-tick small"><input type="checkbox" id="ps-mixed" data-ps-tick="mixed"${f.mixed ? " checked" : ""}><span>Some keep a different one</span></label>
        <label for="ps-place">Where the owner works</label>
        <select id="ps-place" data-ps="place">${psPlaceOptions()}</select></div>
      <div class="pf-wide" id="psZones">${psZonesHtml()}</div>
    </div>
    <h4 class="sub">What they use</h4>
    ${psAsk("forklifts", "Do they have forklifts?", "Yes puts in the course, the daily inspection and the driving test.")}
    ${psAsk("cranes", "Do they have cranes?", "Yes puts in the course and the daily inspection.")}
    ${psAsk("microsoft", "Is their work email Microsoft 365?", "Yes makes the link for their IT now. No puts the People list sheet on their list.")}
    ${psAsk("agco", "Are they an AGCO dealer?", "Yes switches on the pages about AGCO's training.")}
    ${psAsk("motive", "Do their trucks use Motive?", "Yes adds connecting it to their list.")}
    <div class="pf-fields">
      <fieldset class="ps-ticks"><legend>They want</legend>${Object.entries(PS_ASKED).map(([id, name]) =>
        `<label><input type="checkbox" data-ps-in="uses" value="${id}"${f.uses.includes(id) ? " checked" : ""}> ${name}</label>`).join("")}</fieldset>
      <fieldset class="ps-ticks"><legend>Their departments</legend>${PS_GROUPS.map(g =>
        `<label><input type="checkbox" data-ps-in="groups" value="${g}"${f.groups.includes(g) ? " checked" : ""}> ${g}</label>`).join("")}
        <label class="ps-more">Others <input type="text" id="ps-more" data-ps="more" value="${esc(f.more)}" placeholder="Precision Ag, Transport"></label></fieldset>
    </div>
    ${psTick("barn", "Put up the barn for them", "What's left to do, at the top of their Admin page. You can put it away, or up, any time.")}
    ${foot}`;
}

const psPlaceOptions = () => `<option value="">${psPlaces().length ? "Not at one of them" : "Type the locations first"}</option>` + psPlaces().map(p =>
  `<option${p === psForm.place || (!psForm.typed.place && p === psPlaces()[0]) ? " selected" : ""}>${esc(p)}</option>`).join("");
const psZonesHtml = () => !psForm.mixed ? "" : `<div class="ps-zones">${psPlaces().map((p, i) => `<label for="psZone${i}">${esc(p)}
    <select id="psZone${i}" data-ps-zone="${esc(p)}">${EVENT_ZONES.map(([v, l]) =>
      `<option value="${v}"${v === (psForm.zones[p] || psForm.zone) ? " selected" : ""}>${esc(psZoneName(l))}</option>`).join("")}</select></label>`).join("")
  || `<p class="note">Type the locations first.</p>`}</div>`;

function psDraw() {
  const box = $("psForm");
  if (!box) return;
  const at = document.activeElement && document.activeElement.id;
  box.innerHTML = psFormHtml();
  if (at && $(at)) $(at).focus({ preventScroll: true });
}

// What's wrong with it, and the field to go to: [words, field], or null.
function psProblem() {
  const f = psForm, places = psPlaces(), twice = places.find((p, i) => places.findIndex(q => pfSlug(q) === pfSlug(p)) !== i);
  if (!f.name.trim()) return ["The company needs a name.", "name"];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.short.trim())) return ["The short name is lower case letters, numbers and dashes.", "short"];
  if (pfCompanies.some(c => c.id === f.short.trim())) return [`There's a company called ${f.short.trim()} already.`, "short"];
  if (f.kind === "practice") return null;
  if (!f.first.trim() || !f.last.trim()) return ["Type the owner's first and last name.", f.first.trim() ? "last" : "first"];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) return ["Type the owner's work email. It's what they sign in with.", "email"];
  if (pfDomains(f.domains).some(d => PS_ANYONES.includes(d))) return ["Anyone can have an address there, so it can't be the company's domain. Leave it empty.", "domains"];
  if (!places.length) return ["Type at least one location.", "places"];
  if (twice) return [`${twice} is there twice.`, "places"];
  const unsaid = [["forklifts", "forklifts"], ["cranes", "cranes"], ["microsoft", "Microsoft 365"]].find(([k]) => !f[k]);
  if (unsaid) return [`Say whether they use ${unsaid[1]}.`, ""];
  return null;
}

function psPlan() {
  const f = psForm, practice = f.kind === "practice";
  if (practice) {
    return { practice, fill: f.fill, name: f.name.trim(), short: f.short.trim(), domains: [], locations: [], groups: [],
      owner: f.signin ? { first: "Practice", last: "Owner", job: "Owner" } : null };
  }
  return { practice, barn: f.barn, name: f.name.trim(), legal_name: f.legal.trim(), short: f.short.trim(), domains: pfDomains(f.domains),
    owner: { first: f.first.trim(), last: f.last.trim(), email: f.email.trim(), job: f.job.trim(), location: $("ps-place") ? $("ps-place").value : f.place },
    locations: psPlaces().map(name => ({ name, timezone: (f.mixed && f.zones[name]) || f.zone })),
    groups: [...f.groups, ...f.more.split(",").map(g => g.trim()).filter(Boolean)],
    forklifts: f.forklifts === "yes", cranes: f.cranes === "yes", agco: f.agco === "yes", microsoft: f.microsoft === "yes", motive: f.motive === "yes",
    off: Object.keys(PS_ASKED).filter(id => !f.uses.includes(id)) };
}

async function psBuild() {
  const wrong = psProblem();
  psWrong = wrong ? wrong[0] : "";
  if (wrong) {
    psDraw();
    const field = wrong[1] && $(`ps-${wrong[1]}`);
    if (field) field.focus(); else $("psWrong").scrollIntoView({ block: "center" });
    return;
  }
  const plan = psPlan();
  psBusy = true; psDraw();
  const { data, error } = await db.rpc("platform_build_company", { plan });
  psBusy = false;
  if (error) { psWrong = error.message; psDraw(); $("psWrong").scrollIntoView({ block: "center" }); return; }
  psMade = { ...data, name: plan.name, practice: plan.practice, barn: plan.barn, email: plan.owner && plan.owner.email || "" };
  psForm = null; pfOpen = data.id; delete pfPeople[data.id];
  await loadPlatform();
  renderPlatformBody();
  pfLoadPeople(data.id).then(renderPlatformBody);
  $("psCard").scrollIntoView({ block: "start" });
}

// ---- what it made -------------------------------------------------------------------------------

const psInvite = (made) => `Your Agri-Barn account for ${made.name} is ready, and you're its owner.\n\n`
  + `1. Go to agri-barn.com on a computer, or open the Agri-Barn app on your phone.\n2. Choose Have a join slip? and type ${made.slip.code}\n`
  + `3. Check it's your name, then pick your own password.\n\nAfter that you sign in as ${made.slip.sign_in}. The code works once, and is good until ${pfWhen(made.slip.expires_at)}. `
  + `Keep it to yourself: whoever uses it runs the company.${made.barn ? `\n\nThen open Admin at agri-barn.com. What's left to set up is at the top of the page.` : ""}`;

function psSlipHtml(made) {
  return `<div class="pl-print">${plSlipCard({ ...made.slip, full_name: made.slip.name, kind: "join" }, made.name)}</div>
    <div class="row ps-after"><button type="button" class="pdf" data-pl-copy="${esc(psInvite(made))}" data-said="Copied. Paste it into an email or a text to them.">Copy what to send them</button>
      ${made.practice ? "" : `<button type="button" class="pdf" data-ps-do="welcome" data-company="${esc(made.id)}">Welcome sheet (PDF)</button>`}
      <button type="button" class="pdf" data-pl-print>Print the slip</button><span class="msg" role="status"></span></div>`;
}

function psMadeHtml() {
  const m = psMade;
  return `<div class="ps-made" role="status">
      ${m.practice ? "" : barnSvg([1], "A barn's foundation", 2)}
      <div><h4>${esc(m.name)} is built</h4>
        <p>${m.practice ? `It's on the list above, marked Practice. ${m.slip ? "Its owner's slip is below." : "Open it as its owner from there."}`
          : m.barn ? "Its foundation is down. Send its owner their slip, and what's left is waiting on their Admin page." : "Send its owner their slip. The barn is put away, and its card can put it up."}</p></div>
    </div>
    ${m.slip ? `<p class="note">The code is shown only now. Lost, it's replaced from the company's card with a new one, which stops this one.</p>${psSlipHtml(m)}` : ""}
    ${m.microsoft ? `<div class="ps-it"><b>For their IT</b><p class="note">An administrator of their Microsoft 365 opens this once and approves it. It's good for seven days. The owner can make another on Admin, Company.</p>
      <div class="row ps-after"><button type="button" class="pdf" data-pl-copy="${esc(psItWords(m))}" data-said="Copied. Paste it into an email to their IT.">Copy what to send IT</button><span class="msg" role="status"></span></div></div>` : ""}
    <div class="pf-actions"><button type="button" data-ps-do="done">Done</button></div>`;
}
const psItWords = (m) => `${m.name} is starting to use Agri-Barn (agri-barn.com), and its owners want people to sign in the way they do for work.\n\n`
  + `An administrator of your Microsoft 365 needs to open this link once and approve it. It works for seven days:\n${coConsentLink(m.microsoft)}\n\n`
  + `It lets Agri-Barn sign your people in and read the names, emails, job titles and locations in your directory. It can't change anything there.`;

// ---- each company's barn --------------------------------------------------------------------------------

const psOf = (c) => psSetups && psSetups[c.id] || {};
const psStanding = (c) => { const b = psOf(c).barn; return b && !b.put_away && !b.checked && Array.isArray(b.steps) ? b : null; };

// What a company is waiting on, in a line: [words, colour].
function psWords(c) {
  const setup = psOf(c), barn = psStanding(c);
  if (!barn) return null;
  const owner = (setup.owners_waiting || [])[0];
  const since = (at) => { const d = bnDaysSince(at); return d ? `, ${aoMany(d, "day")}` : ""; };
  if (!(barn.owners || []).length) {
    return owner ? [`Waiting on ${owner.name} to sign in${since(owner.since)}${owner.slip ? "" : ". Their slip has run out"}`, owner.slip ? "wait" : "late"] : ["Nobody owns it yet", "late"];
  }
  const next = bnNext(barn), title = (s) => BN_STEPS[s.step].title.toLowerCase().replace(/&amp;/g, "&").replace(/^your /, "their ").replace(/microsoft/, "Microsoft").replace(/motive/, "Motive").replace(/agco/, "AGCO");
  if (barn.opened) {
    const days = bnDaysSince(barn.opened);
    return [`Doors open ${days ? aoMany(days, "day") : "today"}. ${sxNum(Number(barn.people.accounts))} of ${sxNum(Number(barn.people.people))} people have signed in${next && next.step !== "month" ? `. Next: ${title(next)}` : ""}`, "done"];
  }
  const waiting = barn.steps.filter(s => s.state === "waiting").sort((a, b) => String(a.since).localeCompare(String(b.since)))[0];
  const quiet = bnDaysSince(barn.moved || barn.started);
  if (next) return [`Next: ${title(next)}${quiet >= 3 ? `. Nothing has moved for ${aoMany(quiet, "day")}` : ""}`, quiet >= 7 ? "late" : "next"];
  return waiting ? [`Waiting on ${title(waiting)}${since(waiting.since)}`, "wait"] : ["Nothing left to do", "done"];
}

// On the company's line: its barn, and what it's waiting on.
function psHeadHtml(c) {
  const barn = psStanding(c), words = psWords(c);
  return !barn ? "" : `<span class="ps-head">${barnSvg(bnBuilt(barn), `${bnBuilt(barn).length} of 5 stages built`, (bnNext(barn) || {}).stage)}<span class="ps-words ${words[1]}">${esc(words[0])}</span></span>`;
}

function psSection(c) {
  const setup = psOf(c), barn = setup.barn, id = esc(c.id);
  if (psNote || setup.practice) return "";
  const waiting = (setup.owners_waiting || []).map(o => `<li><span><b>${esc(o.name)}</b> <small>${o.slip ? `Their slip is good until ${esc(pfWhen(o.slip))}` : "Their slip has run out"}</small></span>
      <button type="button" class="ghost" data-ps-slip="${esc(o.id)}" data-company="${id}"${pfBusy ? " disabled" : ""}>New slip</button></li>`).join("");
  const owners = `${waiting ? `<h4 class="sub">Becoming an owner</h4><ul class="ps-owners">${waiting}</ul>` : ""}${psSlip[c.id] ? psSlipHtml({ slip: psSlip[c.id], name: c.name, id: c.id, barn: !!psStanding(c) }) : ""}`;
  if (!barn) return owners;
  if (barn.put_away) {
    return `${owners}<div class="pf-switch"><div><b>The barn is put away</b><p class="note">${barn.by ? `By ${esc(barn.by)}, ${esc(pfWhen(barn.put_away))}. ` : ""}Its owners see no list on Admin.</p></div>
      <button type="button" class="ghost" data-ps-barn="${id}" value="up"${pfBusy ? " disabled" : ""}>Put it up</button></div>`;
  }
  if (barn.checked) return `${owners}<div class="pf-switch"><div><b>The barn is finished</b><p class="note">Its owners looked back on their first month ${esc(pfWhen(barn.checked))}.</p></div></div>`;
  return `${owners}<h4 class="sub">The barn</h4>
      <ul class="ps-stages">${BN_STAGES.map(s => {
        const mine = bnOf(barn, s.n), left = mine.filter(x => !bnFinished(x)), hand = bnHand(barn, s.n);
        return `<li><b>${s.name}</b><span>${mine.length - left.length} of ${mine.length}${hand ? `, with ${esc(hand.name)}` : ""}</span>
          <small>${left.length ? left.map(x => `${BN_STEPS[x.step] ? BN_STEPS[x.step].title : x.step}${x.state === "waiting" ? " (waiting)" : ""}`).join(", ") : "All done"}</small></li>`;
      }).join("")}</ul>
      <div class="pf-switch"><div><b>Put the barn away</b><p class="note">For an owner who doesn't want it. Nothing they've done changes, and it can go back up.</p></div>
        <button type="button" class="ghost" data-ps-barn="${id}" value="away"${pfBusy ? " disabled" : ""}>Put it away</button></div>`;
}

// A practice company's own part: what it is, and deleting it for good.
function psPracticeSection(c) {
  const id = esc(c.id), slip = psSlip[c.id];
  return `${(psOf(c).owners_waiting || []).length ? `<div class="pf-switch"><div><b>Its owner hasn't signed in</b><p class="note">Make them a new slip to sign in as on a phone.</p></div>
      <button type="button" class="ghost" data-ps-slip="${esc(psOf(c).owners_waiting[0].id)}" data-company="${id}"${pfBusy ? " disabled" : ""}>New slip</button></div>` : ""}
    ${slip ? psSlipHtml({ slip, name: c.name, id: c.id, practice: true }) : ""}
    <div class="pf-switch"><div><label for="psGone-${id}">Delete this practice company</label>
      <input type="text" id="psGone-${id}" autocomplete="off" spellcheck="false" placeholder="Type ${esc(c.name)}">
      <p class="note">Everything in it, its accounts and its files go for good, and there's no getting any of it back.</p></div>
      <button type="button" class="pf-danger" data-ps-gone="${id}"${pfBusy ? " disabled" : ""}>Delete it</button></div>`;
}

// ---- pressing things ----------------------------------------------------------------------------------------

document.addEventListener("click", async (event) => {
  const set = event.target.closest("[data-ps-set]");
  if (set) {
    const { psSet: field } = set.dataset;
    psForm[field] = set.value; psWrong = "";
    if (field === "kind") psDraw(); else set.parentElement.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b === set));
    return;
  }
  const button = event.target.closest("[data-ps-do]");
  if (button) {
    const what = button.dataset.psDo;
    if (what === "build") return psBuild();
    if (what === "clear") { psForm = psBlank(); psWrong = ""; return psDraw(); }
    if (what === "done") { psMade = null; return renderPlatformBody(); }
    if (what === "gather") return gatherSheet();
    if (what === "welcome") {
      const c = pfCompanies.find(x => x.id === button.dataset.company), slip = psMade && psMade.id === c.id ? psMade.slip : psSlip[c.id];
      return welcomeSheet({ company: c.name, slip, until: pfWhen(slip.expires_at) });
    }
    return;
  }
  const slip = event.target.closest("[data-ps-slip]");
  if (slip) {
    const id = slip.dataset.company;
    let made = null;
    await pfRun(async () => { const r = await db.rpc("platform_owner_slip", { target: id, person: slip.dataset.psSlip }); made = r.data; return r; }, "Their new slip is on the company's card. The one before it has stopped working.");
    if (made) { psSlip[id] = made; renderPlatformBody(); }
    return;
  }
  const barn = event.target.closest("[data-ps-barn]");
  if (barn) {
    const up = barn.value === "up", c = pfCompanies.find(x => x.id === barn.dataset.psBarn);
    return pfRun(() => db.rpc("platform_set_barn", { target: c.id, standing: up }), `${c.name}'s barn is ${up ? "up" : "put away"}.`);
  }
  const gone = event.target.closest("[data-ps-gone]");
  if (gone) {
    const c = pfCompanies.find(x => x.id === gone.dataset.psGone), typed = $(`psGone-${c.id}`).value.trim();
    if (typed !== c.name) { pfMessage = ""; pfProblem = `Type ${c.name} exactly as it is to delete it.`; return renderPlatformBody(); }
    if (!confirm(`Delete ${c.name} for good? Its people, records, accounts and files all go, and nothing brings them back.`)) return;
    pfOpen = null;
    return pfRun(async () => {
      const { problem } = await accountAction({ action: "deletePractice", company: c.id, typed });
      return { error: problem ? { message: problem } : null };
    }, `${c.name} is deleted.`);
  }
});

// Kept as it's typed, so drawing the page again loses nothing.
document.addEventListener("input", (event) => {
  const field = event.target.dataset && event.target.dataset.ps;
  if (!field || !psForm) return;
  const f = psForm, fill = (to, value) => { if (!f.typed[to]) { f[to] = value; if ($(`ps-${to}`)) $(`ps-${to}`).value = value; } };
  f[field] = event.target.value;
  f.typed[field] = true;
  if (field === "name") fill("short", pfSlug(f.name));
  if (field === "email") fill("domains", psDomainOf(f.email));
  if (field === "places") { $("ps-place").innerHTML = psPlaceOptions(); $("psZones").innerHTML = psZonesHtml(); }
  if (field === "zone") $("psZones").innerHTML = psZonesHtml();
});
document.addEventListener("change", (event) => {
  const d = event.target.dataset;
  if (!d || !psForm) return;
  if (d.psTick) { psForm[d.psTick] = event.target.checked; if (d.psTick === "mixed") $("psZones").innerHTML = psZonesHtml(); }
  if (d.psZone !== undefined) psForm.zones[d.psZone] = event.target.value;
  if (d.psIn) psForm[d.psIn] = event.target.checked ? [...psForm[d.psIn], event.target.value] : psForm[d.psIn].filter(v => v !== event.target.value);
});
