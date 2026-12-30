// Raising the barn (migration 0210)
//
// A new company's setup, at the top of its owners' Admin page: a barn that goes
// up as they finish what the call with the platform left for them. How each step
// stands is the database's answer (my_setup), read from the real thing, so a step
// ticks itself; the buttons here do the step, or open the page that does. Someone
// can also say one looks right, or isn't for them. Nothing outside the barn waits
// on it. A company from before it, and a practice one, has no barn, and nothing
// here shows. The Platform page draws every company's with the same code
// (platform-setup.js).

let bnBarn = null, bnMonth = null, bnBusy = false, bnSaid = null, bnError = "";
let bnStage = null;      // the stage opened, or null for the one with the next step in it
let bnPick = null;       // who's being picked: { step, job, location }
let bnRead = 0;          // when it was last asked for
let bnShut = true;       // once the doors are open, the steps are folded away

const BN_STAGES = [
  { n: 1, part: "Foundation", name: "The company", say: "Who you are and what you use. Most of this was done on the call." },
  { n: 2, part: "Frame", name: "The people", say: "Who works here, and who looks after what. The rest hangs on this." },
  { n: 3, part: "Roof", name: "What keeps you covered", say: "The cards, checklists and machines an inspector would ask about." },
  { n: 4, part: "Fit-out", name: "What people look for", say: "What everyone opens the app for: vehicles, payday, who to call." },
  { n: 5, part: "Doors open", name: "Everyone in", say: "One location first, then everyone else." }
];

// ---- the drawing ---------------------------------------------------------------------------

// built: the stages that are up. now: the one being worked on, drawn in amber.
function barnSvg(built, label, now = 0) {
  const part = (n, fill, line, shapes) => `<g class="bn-part${built.includes(n) ? " on" : n === now ? " now" : ""}" style="--f:${fill};--s:${line}">${shapes}</g>`;
  const post = (x) => `<rect x="${x}" y="110" width="10" height="80"/>`, pane = (x, y) => `<rect x="${x}" y="${y}" width="30" height="27" style="--f:#FFE2A8;--s:#fff"/>`;
  return `<svg class="bn-svg" viewBox="0 0 300 216" role="img" aria-label="${esc(label)}"><line x1="8" y1="208" x2="292" y2="208" stroke="#6B7A85" stroke-width="2.5"/>${
    part(1, "#9AA6AE", "#E4E9EC", `<rect x="44" y="190" width="212" height="17"/><line x1="97" y1="190" x2="97" y2="207"/><line x1="150" y1="190" x2="150" y2="207"/><line x1="203" y1="190" x2="203" y2="207"/>`)
  }${part(2, "#C2925A", "#F0CD9C", `${[54, 103, 187, 236].map(post).join("")}<rect x="50" y="101" width="200" height="10"/><polygon points="50,101 82,57 150,29 218,57 250,101 240,101 212,65 150,40 88,65 60,101"/>`)
  }${part(4, "#B31237", "#F0668A", `<polygon points="54,190 54,106 86,62 150,36 214,62 246,106 246,190"/>${pane(135, 66)}${pane(66, 128)}${pane(204, 128)}`)
  }${part(3, "#D5DBDF", "#fff", `<polygon points="35,113 74,52 150,17 226,52 265,113 251,113 217,63 150,31 83,63 49,113"/>`)
  }${part(5, "#FFBE55", "#fff", `<rect x="121" y="126" width="58" height="64"/><polygon points="121,126 101,135 101,200 121,190" style="--f:#7E0C24;--s:#fff"/><polygon points="179,126 199,135 199,200 179,190" style="--f:#7E0C24;--s:#fff"/>`)
  }</svg>`;
}

// ---- how it stands ---------------------------------------------------------------------------

const bnFinished = (s) => s.state === "done" || s.state === "skipped";
const bnOf = (barn, n) => barn.steps.filter(s => s.stage === n);
// The foundation is down once there's somewhere to work, though a logo or their IT
// may still be to come; the doors are open once people are in, whatever the look
// back still has to say.
const bnUp = (barn, step) => bnFinished(barn.steps.find(s => s.step === step) || {});
const bnBuilt = (barn) => BN_STAGES.map(s => s.n).filter(n => n === 5 ? !!barn.opened : n === 1 ? bnUp(barn, "use") && bnUp(barn, "locations") : bnOf(barn, n).every(bnFinished));
const bnHand = (barn, n) => (barn.hands || {})[n] || null;
// The one step to do next: the People list, which the most waits on, then the first
// that can be done, leaving a stage somebody else has been handed until there's
// nothing else.
function bnNext(barn) {
  const todo = barn.steps.filter(s => s.state === "todo").sort((a, b) => (b.step === "people") - (a.step === "people"));
  return todo.find(s => { const hand = bnHand(barn, s.stage); return !hand || (me && hand.id === me.id); }) || todo[0] || null;
}
const bnDaysSince = (at) => at ? Math.max(0, Math.floor((Date.now() - new Date(at)) / 864e5)) : 0;
const bnAgo = (at) => { const d = bnDaysSince(at); return d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };
const bnMany = (n, one, many) => aoMany(Number(n) || 0, one, many);
const bnList = (names) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

// ---- the steps --------------------------------------------------------------------------------

const bnGoTo = (tab, words) => `<button type="button" class="bn-btn" data-goto-tab="${tab}">${words}</button>`;
const bnPage = (view, words) => `<button type="button" class="bn-btn" data-view="${view}">${words}</button>`;
const bnDo = (what, words, quiet = false, more = "") => `<button type="button" class="bn-btn${quiet ? " quiet" : ""}" data-bn-do="${what}" ${more}${bnBusy ? " disabled" : ""}>${words}</button>`;
// A tab of another dashboard: a button for whoever can open it, and whose it is for everyone else.
function bnTheirs(tab, words, who, job) {
  const nav = cabTab(tab) && cabTab(tab).closest(".tabs");
  if (nav && DASHBOARDS[nav.id].may()) return bnGoTo(tab, words);
  return `<span class="bn-whose">${who ? `For ${esc(who)}, your ${job}` : `For your ${job}, once there is one`}</span>`;
}

const BN_LISTS = {
  list_fleet: { name: "The weekly fleet check", tab: "fleetcheck", unit: "item" },
  list_forklift: { name: "The daily forklift inspection", tab: "forkliftinspection", unit: "item" },
  list_test: { name: "The forklift driving test", tab: "drivingtest", unit: "question" },
  list_crane: { name: "The daily crane inspection", tab: "craneinspection", unit: "item" },
  list_report: { name: "The Safety Report form", tab: "safetyreportform", unit: "question" }
};

// Each step: its title; `line`, what to know about it as it stands; `acts`, the
// buttons while it's still to do; `skip`, the words that say it isn't for them;
// `more`, anything it needs to show under itself.
const BN_STEPS = {
  use: { title: "What you use",
    line: (f) => `Forklifts ${f.forklifts ? "on" : "off"}, cranes ${f.cranes ? "on" : "off"}${f.agco ? ", AGCO dealer pages on" : ""}. Features changes any of it.`,
    acts: () => bnGoTo("features", "Open Features"), always: true },
  locations: { title: "Your locations", line: (f) => f.n ? `${bnMany(f.n, "location")}, each on its own clock.` : "Everything in Agri-Barn belongs to a location.",
    acts: () => bnGoTo("org", "Open Groups &amp; Locations"), always: true },
  groups: { title: "Your groups", skip: "We don't need any",
    line: (f) => (f.names || []).length ? `${esc(bnList(f.names))}. Support requests are sent to them.` : "Service, Parts and the rest: who support requests are sent to.",
    acts: () => bnGoTo("org", "Open Groups &amp; Locations") },
  logo: { title: "Your logo and home photo", skip: "Not now",
    line: (f, s) => s.state === "done" ? `Your logo is in.${f.photo ? "" : " A home photo would finish it."}` : "They take the place of Agri-Barn's, in the app and on this page. It can look for your logo on your website.",
    acts: () => bnGoTo("company", "Add them on Company") },
  microsoft: { title: "Microsoft 365", skip: "We don't use it",
    line: (f, s) => s.state === "done" ? "Connected. People sign in the way they do for work."
      : s.state === "waiting" ? `Your IT was sent the link ${bnAgo(s.since)}. This ticks itself when they approve it.`
      : f.ran_out ? "The link for your IT ran out before they used it. Make them a new one." : "Your IT approves it once, then the People list keeps itself and nobody needs a new password.",
    acts: () => bnGoTo("company", "Make the link") },

  people: { title: "The People list",
    line: (f, s) => s.state === "done" ? `${bnMany(f.people, "person", "people")}.${Number(f.unplaced) ? ` ${bnMany(f.unplaced, "has", "have")} no location yet.` : ""}`
      : f.microsoft_on ? "Microsoft 365 is connected. Check what's in it, then bring everyone in."
      : s.state === "waiting" ? "It comes in from Microsoft 365 once your IT approves it. Can't wait? Fill in the sheet instead."
      : "Download the sheet, give everyone a row, and drop it back in. Locations that aren't here yet can be made from it.",
    acts: (f) => bnGoTo("peoplelist", "Open the People list") + (Number(f.people) >= 2 ? bnDo("mark", "That's everyone", true, `data-step="people" data-mark="done"`) : "") , evenWaiting: true },
  jobs: { title: "What each job title counts as", skip: "Leave them guessed",
    line: (f, s) => s.state === "done" ? `${bnMany(f.titles, "job title")}, all set.`
      : `${bnMany(f.unset, "title")} ${Number(f.unset) === 1 ? "has" : "have"} been guessed from ${Number(f.unset) === 1 ? "its" : "their"} words${bnGuesses(f.guess)}. It decides who counts as a technician everywhere.`,
    acts: () => bnDo("jobs", "They're right") + `<button type="button" class="bn-btn quiet" data-goto-tab="jobs">Look through them</button>` },
  owner2: { title: "A second owner", skip: "Just me",
    line: (f, s) => s.state === "done" ? `${esc(bnList((f.owners || []).map(o => o.name)))}.` : s.state === "waiting" ? bnPicked(p => p.role === "owner", "an owner")
      : "Someone who can step in when you're away. An owner can do everything on Admin.",
    acts: () => bnDo("pick", "Pick them", false, `data-step="owner2"`), more: () => bnPick && bnPick.step === "owner2" ? bnPicker("Make them an owner") : "" },
  managers: { title: "Your Safety Manager and Training Manager", skip: "Neither",
    line: (f, s) => s.state === "done" ? `${esc(f.safety)} looks after safety and ${esc(f.training)} looks after training.`
      : "They open the Safety and Training dashboards. Both are owners, and one person can be both.",
    more: (f, s) => s.state === "done" || s.state === "skipped" ? "" : bnManagers(f) },
  admins: { title: "An admin for each location", skip: "The owners do it",
    line: (_f, s) => s.state === "done" ? `Every location has one.` : s.state === "waiting" ? "All chosen. Each becomes it when they first sign in."
      : "They look after their own people: join slips, lift plans, vehicles and what's overdue.",
    more: (f, s) => s.state === "locked" || s.state === "skipped" || s.state === "done" ? "" : bnAdmins(f) },

  cards: { title: "Forklift cards people already hold", skip: "Nobody has one yet",
    line: (f, s) => s.state === "done" ? `${bnMany(f.n, "card")} on record.` : "Put them in once from a sheet, with the day each was evaluated, so nobody takes a test they've passed.",
    acts: () => bnTheirs("certs", "Open Forklift Certifications", bnJob("safety"), "Safety Manager") },
  lists: { title: "Read your checklists",
    line: (_f, s) => s.state === "done" ? "All read." : "They're filled in to start you off. Change what doesn't fit, then say each looks right.",
    more: (f, s) => bnLists(f, s) },
  testers: { title: "Who can give a forklift driving test",
    line: (f, s) => s.state === "done" && Number(f.n) ? "Chosen on Driving Testers." : s.state === "done" ? "Anyone can, for now." : "Anyone can until your Safety Manager says who.",
    acts: () => bnTheirs("drivingtesters", "Choose them", bnJob("safety"), "Safety Manager") + (isSafetyManager() ? bnDo("mark", "Anyone is fine", true, `data-step="testers" data-mark="done"`) : "") },
  machines: { title: "Your forklifts and cranes", skip: "Later",
    line: (f, s) => { const has = [f.forklifts !== null && f.forklifts !== undefined && bnMany(f.forklifts, "forklift"), f.cranes !== null && f.cranes !== undefined && bnMany(f.cranes, "crane")].filter(Boolean);
      return s.state === "done" ? `${has.join(" and ")} on the list.` : `${has.join(" and ")} so far. Each is inspected once a day before it's used. A location's admin can add their own.`; },
    acts: (f) => (companyHas("forklift_certification") ? bnPage("forklift", "Add forklifts") : "") + (companyHas("crane_qualification") ? bnPage("rigging", "Add cranes") : "")
      + (Number(f.forklifts) + Number(f.cranes) ? bnDo("mark", "That's all of them", true, `data-step="machines" data-mark="done"`) : "") },

  vehicles: { title: "Your vehicles", skip: "We have none",
    line: (f, s) => s.state === "done" ? `${bnMany(f.n, "vehicle")} in the Fleet Center.` : "Pickups and service trucks, each with a driver who checks it every week.",
    acts: () => bnPage("fleet", "Open the Fleet Center") },
  motive: { title: "Motive", skip: "Not yet",
    line: (_f, s) => s.state === "done" ? "Connected. Miles and locations come in by themselves." : s.state === "waiting" ? "The link is with whoever manages your Motive account." : "Connect it, and your vehicles' miles and whereabouts come in by themselves.",
    acts: () => bnGoTo("company", "Connect it on Company") },
  handbook: { title: "The employee handbook", skip: "We don't have one", line: (_f, s) => s.state === "done" ? "Everyone can read it under HR." : "One PDF. Everyone reads it under HR.",
    acts: () => bnGoTo("handbook", "Upload it") },
  payroll: { title: "The payroll calendar", skip: "We won't use it", line: (_f, s) => s.state === "done" ? "Paydays show on everyone's home page." : "The year's pay periods and paydays, from one sheet. The next payday shows on everyone's home page.",
    acts: () => bnGoTo("payroll", "Upload it") },
  call: { title: "Who to call", skip: "We won't use it", line: (f, s) => s.state === "done" ? `${bnMany(f.n, "person", "people")} on the Support Center.` : "The people to call for parts, service or IT help, with their numbers, on the Support Center.",
    acts: () => bnGoTo("support", "Add them") },
  agco: { title: "AGCO's training catalog", skip: "Not now", line: (_f, s) => s.state === "done" ? "Published. Technician Development goes by it." : "Upload it from Tech Connect, and the Technician Development Map has something to go by.",
    acts: () => bnTheirs("agcocatalog", "Upload it", bnJob("training"), "Training Manager") },
  class: { title: "Your first class", skip: "Not now", line: (_f, s) => s.state === "done" ? "On the schedule." : "Pick a course and a day. People register themselves, and it goes on their calendars.",
    acts: () => bnTheirs("classschedule", "Schedule it", bnJob("training"), "Training Manager") },

  pilot: { title: "One location first", skip: "Everyone at once",
    line: (f, s) => s.state === "done" ? `${esc((f.pilot || {}).name || "One location")} is in: ${sxNum(Number((f.pilot || {}).joined) || 0)} of ${sxNum(Number((f.pilot || {}).people) || 0)} have signed in.`
      : `Get three people at one location in and see how it goes.${f.pilot && Number(f.pilot.joined) ? ` ${esc(f.pilot.name)} has ${sxNum(Number(f.pilot.joined))} so far.` : ""}`,
    acts: () => bnPilots() },
  slips: { title: "A way in for everyone else",
    line: (f, s) => s.state === "done" ? `Everyone has an account or a way in. ${sxNum(Number(f.accounts) || 0)} of ${sxNum(Number(f.people) || 0)} have signed in.`
      : `${bnMany(f.need, "person needs", "people need")} a join slip.${Number(f.microsoft) ? ` ${bnMany(f.microsoft, "more only needs", "more only need")} telling: they use Microsoft.` : ""}`,
    acts: (f) => bnDo("slips", `Make ${Number(f.need) === 1 ? "the slip" : `all ${sxNum(Number(f.need) || 0)} slips`}`) + `<button type="button" class="bn-btn quiet" data-goto-tab="peoplelist">Open the People list</button>`
      + bnDo("welcome", "Welcome sheet (PDF)", true) },
  news: { title: "Say hello", skip: "Not now", line: (_f, s) => s.state === "done" ? "There's something on News." : "A first post on News, so there's something to read. One is written for you to change.",
    acts: () => bnDo("news", "Look at it") },
  month: { title: "A look back after 30 days", line: (f, s) => s.state === "done" ? "Read." : f.due ? `On ${esc(aoDay(new Date(f.due)))}: who hasn't signed in, and what nobody has used.` : "Who hasn't signed in, and what nobody has used.", acts: () => "" }
};

const BN_LOCKED = { people: "Waits for the People list", courses: "Waits for a course in the catalog", open: "After the doors open" };

const bnJob = (which) => { const s = bnBarn && bnBarn.steps.find(x => x.step === "managers"); return s && s.facts[which] || ""; };
const bnGuesses = (guess) => {
  const some = [["technician", "as technicians"], ["parts", "as parts"], ["sales", "as sales"], ["other", "as something else"]].filter(([k]) => Number((guess || {})[k])).map(([k, words]) => `${guess[k]} ${words}`);
  return some.length ? ` (${some.join(", ")})` : "";
};

// Who's been chosen and hasn't signed in, and whether they have a way to.
function bnPicked(which, becomes) {
  const who = (bnBarn.picked || []).filter(which);
  return who.map(p => {
    const e = plRows.find(x => x.id === p.id), microsoft = e && plCanUseMicrosoft(e);
    return `${esc(p.name)} becomes ${becomes} when they first sign in${microsoft ? " with Microsoft"
      : p.slip ? `. Their join slip is good until ${esc(aoDay(new Date(p.slip)))}` : ", and needs a join slip"}.`;
  }).join(" ");
}
const bnNoWayIn = (p) => { const e = plRows.find(x => x.id === p.id); return !p.slip && !(e && plCanUseMicrosoft(e)); };

function bnPicker(words) {
  const job = bnPick.step, taken = new Set((bnBarn.picked || []).filter(p => job === "owner2" && p.role === "owner").map(p => p.id));
  return `<div class="bn-pick">
    <label for="bnWhoFind">Who?</label>
    ${peoplePickerHtml("bnWho", { people: () => plRows.filter(wdWorking),
      top: () => bnPick.step === "admins" ? { label: `At ${locations[bnPick.location] || "this location"}`, rows: plRows.filter(e => wdWorking(e) && e.location_id === bnPick.location) }
        : { label: "Owners and admins now", rows: plRows.filter(e => { const a = plAccount(e); return wdWorking(e) && a && ["owner", "admin"].includes(a.role); }) },
      off: (e) => { const a = plAccount(e); return taken.has(e.id) ? "Chosen already" : bnPick.step === "owner2" && a && a.role === "owner" ? "An owner already" : ""; } })}
    <div class="bn-acts">${bnDo("choose", words)}${bnDo("unpick", "Cancel", true)}</div>
  </div>`;
}

function bnManagers(f) {
  const line = (job, name, title) => {
    const chosen = (bnBarn.picked || []).find(p => (p.jobs || []).includes(job));
    return `<li><span class="bn-part-name"><b>${title}</b><span>${name ? esc(name) : chosen ? `${esc(chosen.name)}, when they first sign in` : "Nobody yet"}</span></span>
      ${name || chosen ? (chosen && bnNoWayIn(chosen) ? bnDo("slip", "Make their slip", false, `data-person="${esc(chosen.id)}"`) : "")
        : `<span class="bn-acts">${bnMyRow() ? bnDo("me", "I'll do it", false, `data-job="${job}"`) : ""}${bnDo("pick", "Pick someone", true, `data-step="managers" data-job="${job}"`)}</span>`}
      ${bnPick && bnPick.step === "managers" && bnPick.job === job ? bnPicker(`Make them the ${title}`) : ""}</li>`;
  };
  return `<ul class="bn-parts">${line("safety_manager", f.safety, "Safety Manager")}${line("training_manager", f.training, "Training Manager")}</ul>`;
}
// The People list row of whoever is signed in: the managers are chosen from it.
const bnMyRow = () => { const mine = people.find(p => me && p.id === me.id); return mine && plRows.find(e => wdWorking(e) && plAccount(e) && plAccount(e).id === mine.id) || null; };

function bnAdmins(f) {
  return `<ul class="bn-parts">${(f.locations || []).map(l => {
    const chosen = l.picked && (bnBarn.picked || []).find(p => p.name === l.picked);
    const s = l.suggest;
    return `<li><span class="bn-part-name"><b>${esc(l.name)}</b><span>${l.admin ? esc(l.admin) : l.picked ? `${esc(l.picked)}, when they first sign in` : s ? `${esc(s.name)} is a ${esc(s.job)} there` : "Nobody yet"}</span></span>
      ${l.admin ? "" : l.picked ? (chosen && bnNoWayIn(chosen) ? bnDo("slip", "Make their slip", false, `data-person="${esc(chosen.id)}"`) : "")
        : `<span class="bn-acts">${s ? bnDo("admin", `Make ${esc(s.name.split(" ")[0])} the admin`, false, `data-person="${esc(s.id)}" data-location="${esc(l.id)}"`) : ""}${
          bnDo("pick", s ? "Someone else" : "Pick someone", !!s, `data-step="admins" data-location="${esc(l.id)}"`)}</span>`}
      ${bnPick && bnPick.step === "admins" && bnPick.location === l.id ? bnPicker(`Make them the admin`) : ""}</li>`;
  }).join("")}</ul>`;
}

function bnLists(f, s) {
  if (s.state === "skipped") return "";
  return `<ul class="bn-parts">${(f.parts || []).map(p => {
    const list = BN_LISTS[p.id];
    if (!list) return "";
    const mine = p.id === "list_fleet" || isSafetyManager();
    return `<li><span class="bn-part-name"><b>${list.name}</b><span>${bnMany(p.n, list.unit)}${p.marked ? `. Read by ${esc(p.marked.by || "an owner")}` : ""}</span></span>
      ${p.marked ? `<span class="bn-chip done">Looks right</span>` : mine ? `<span class="bn-acts">${bnGoTo(list.tab, "Read it")}${bnDo("mark", "Looks right", true, `data-step="${p.id}" data-mark="done"`)}</span>`
        : `<span class="bn-whose">For ${f.safety ? esc(f.safety) : "your Safety Manager"}</span>`}</li>`;
  }).join("")}</ul>`;
}

// The locations to start with: each with how many still need a slip there.
function bnPilots() {
  const waiting = plNeedsSlip(plRows.filter(wdWorking));
  const some = allLocations.filter(l => l.is_active !== false).map(l => ({ l, n: waiting.filter(e => e.location_id === l.id).length })).filter(x => x.n);
  if (!some.length) return `<button type="button" class="bn-btn" data-goto-tab="peoplelist">Open the People list</button>`;
  return some.length === 1 ? bnDo("pilot", `Make ${bnMany(some[0].n, "slip")} for ${esc(some[0].l.name)}`, false, `data-location="${esc(some[0].l.id)}"`)
    : `<label class="bn-start"><span>Start with</span><select id="bnPilot">${some.map(x => `<option value="${esc(x.l.id)}">${esc(x.l.name)} (${bnMany(x.n, "slip")})</option>`).join("")}</select></label>${bnDo("pilot", "Make their slips")}`;
}

// ---- drawing it ---------------------------------------------------------------------------------

const BN_CHIP = { done: "Done", skipped: "Not us", waiting: "Waiting", locked: "Later", todo: "To do" };

function bnStepHtml(barn, s, next) {
  const step = BN_STEPS[s.step];
  if (!step) return "";
  const f = s.facts || {}, isNext = next && s.step === next.step, open = s.state === "todo" || (s.state === "waiting" && step.evenWaiting);
  const acts = open || step.always ? (step.acts ? step.acts(f, s) : "") : s.state === "waiting" && s.step === "owner2"
    ? (barn.picked || []).filter(p => p.role === "owner" && bnNoWayIn(p)).map(p => bnDo("slip", `Make ${esc(p.name.split(" ")[0])}'s slip`, false, `data-person="${esc(p.id)}"`)).join("") : "";
  const skip = step.skip && (s.state === "todo" || s.state === "waiting" || s.state === "locked") ? bnDo("mark", step.skip, true, `data-step="${s.step}" data-mark="skipped"`) : "";
  // Only what somebody said can be taken back; what's really done is done.
  const said = s.marked && (s.state === "skipped" || (s.state === "done" && s.step !== "lists")) ? `<button type="button" class="bn-undo" data-bn-do="mark" data-step="${s.step}" data-mark=""${bnBusy ? " disabled" : ""}>Change that</button>` : "";
  return `<li class="bn-step ${s.state}${isNext ? " next" : ""}" id="bn-${s.step}">
    <div class="bn-step-text"><b>${step.title}</b><span>${step.line(f, s)}</span>
      ${s.state === "skipped" && s.marked && s.marked.by ? `<span class="bn-by">${esc(s.marked.by)} said so, ${bnAgo(s.marked.at)}</span>` : ""}</div>
    <span class="bn-chip ${isNext ? "next" : s.state}">${isNext ? "Do this next" : s.state === "locked" ? BN_LOCKED[s.locked] || "Later" : BN_CHIP[s.state]}</span>
    ${step.more ? step.more(f, s) : ""}
    ${acts || skip || said ? `<div class="bn-acts">${acts}${skip}${said}</div>` : ""}
  </li>`;
}

function bnHandHtml(barn, n) {
  const others = (barn.owners || []).filter(o => !me || o.id !== me.id), hand = bnHand(barn, n);
  if (bnOf(barn, n).every(bnFinished)) return "";
  if (hand) {
    return `<p class="bn-hand">${me && hand.id === me.id ? "This stage is yours." : `<b>${esc(hand.name)}</b> has this stage.`}
      ${bnDo("hand", me && hand.id === me.id ? "Give it back" : "Take it back", true, `data-stage="${n}" data-person=""`)}</p>`;
  }
  return !others.length ? "" : `<p class="bn-hand"><label for="bnHand">Hand this stage to</label>
    <select id="bnHand">${others.map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select>${bnDo("hand", "Hand it over", true, `data-stage="${n}"`)}</p>`;
}

// Everything at the top of Admin's Overview; "" with no barn, or one that's finished with.
function bnHtml() {
  const barn = bnBarn;
  if (!barn || barn.checked) return bnError ? `<p class="error" role="alert">${esc(bnError)}</p>` : "";
  if (barn.put_away) return "";
  const look = barn.steps.find(s => s.step === "month"), next = bnNext(barn);
  const built = bnBuilt(barn), left = barn.steps.filter(s => !bnFinished(s) && s.step !== "month").length;
  if (barn.opened && look && look.state === "todo") return bnMonthHtml(barn);
  const finished = barn.steps.filter(bnFinished).length, all = barn.steps.length - 1;
  const stage = bnStage || (next ? next.stage : (BN_STAGES.find(s => !built.includes(s.n)) || BN_STAGES[4]).n), s = BN_STAGES[stage - 1];
  const folded = barn.opened && bnShut;
  const where = barn.opened ? `The doors have been open ${bnDaysSince(barn.opened) ? bnMany(bnDaysSince(barn.opened), "day") : "since today"}. ${sxNum(Number(barn.people.accounts) || 0)} of ${sxNum(Number(barn.people.people) || 0)} people have signed in.`
    : `${sxNum(finished)} of ${sxNum(all)} steps done. Do them in any order you like: only a few have to wait for another, and nothing else in Agri-Barn waits for these.`;
  return `<section class="bn" style="${lit("amber")}" aria-label="Setting up ${esc(companyName())}">
    <div class="bn-top">
      ${barnSvg(built, `The barn, with ${built.length} of 5 stages built`, next ? next.stage : 0)}
      <div class="bn-say">
        <span class="bn-kicker">${barn.opened ? "Doors open" : "Raising the barn"}</span>
        <h2>${barn.opened ? `${esc(companyName())} is open` : `Setting up ${esc(companyName())}`}</h2>
        <p>${where}</p>
        ${next ? `<div class="bn-next"><span>${barn.opened ? "Still to do" : "Do this next"}</span><b>${BN_STEPS[next.step] ? BN_STEPS[next.step].title : ""}</b>
          <button type="button" class="bn-btn" data-bn-do="show" data-step="${next.step}">Show me</button></div>`
          : left ? `<p class="bn-quiet">Nothing for you right now. What's left is waiting on somebody else.</p>`
          : `<p class="bn-quiet">All done. A month after the doors opened, it shows who hasn't signed in and what nobody has used.</p>`}
        ${bnSaid ? `<p class="bn-said${bnSaid.bad ? " bad" : ""}" role="status">${esc(bnSaid.text)}</p>` : ""}
      </div>
    </div>
    ${folded ? "" : `<div class="bn-stages" role="group" aria-label="The stages">${BN_STAGES.map(x => {
      const mine = bnOf(barn, x.n), done = mine.filter(bnFinished).length;
      return `<button type="button" data-bn-stage="${x.n}" aria-pressed="${x.n === stage}"${built.includes(x.n) ? ` class="built"` : ""}>${x.part}<span>${x.name}</span><i>${
        built.includes(x.n) && done === mine.length ? "Done" : `${done} of ${mine.length}`}</i></button>`;
    }).join("")}</div>
    <div class="bn-stage">
      <h3>${s.name}</h3><p>${s.say}</p>
      ${bnHandHtml(barn, stage)}
      <ol class="bn-steps">${bnOf(barn, stage).map(x => bnStepHtml(barn, x, next)).join("")}</ol>
    </div>`}
    <div class="bn-foot">${barn.opened ? `<button type="button" class="bn-undo" data-bn-do="fold">${folded ? "Show the steps" : "Fold the steps away"}</button>` : ""}
      <button type="button" class="bn-undo" data-bn-do="away">Put the barn away</button></div>
  </section>`;
}

// ---- the look back ------------------------------------------------------------------------------

const BN_USED = {
  fleet_checks: ["Weekly fleet checks"], forklift_inspections: ["Daily forklift inspections", "forklift_certification"], crane_inspections: ["Daily crane inspections", "crane_qualification"],
  lift_plans: ["Lift plans", "crane_qualification"], inspections: ["The Inspection Center"], classes: ["The class schedule"], news: ["News"],
  safety_desk: ["The Safety Desk", "safety_desk"], safety_reports: ["Safety Reports", "safety_reports"], support_requests: ["Support requests", "support_requests"],
  special_tools: ["Special tools", "special_tools"], communities: ["Social", "communities"], fitness: ["The Fitness Challenge", "fitness"], trivia: ["Trivia", "trivia"]
};

function bnMonthHtml(barn) {
  if (!bnMonth) {
    db.rpc("setup_month").then(({ data, error }) => { bnMonth = error ? { error: error.message } : data || { error: "It couldn't be read." }; renderBarn(); });
    return `<section class="bn" style="${lit("amber")}"><p>Looking back over the month…</p></section>`;
  }
  const out = bnMonth.people || [], unused = Object.entries(BN_USED).filter(([k, [, feature]]) => bnMonth.used && bnMonth.used[k] === false && (!feature || companyHas(feature)));
  return `<section class="bn" style="${lit("amber")}" aria-label="A month since the doors opened">
    <div class="bn-top">
      ${barnSvg([1, 2, 3, 4, 5], "The finished barn")}
      <div class="bn-say"><span class="bn-kicker">A month on</span><h2>How ${esc(companyName())} is doing</h2>
        <p>${bnMonth.error ? esc(bnMonth.error) : `The doors opened ${esc(aoDay(new Date(barn.opened)))}. ${sxNum(Number(barn.people.accounts) || 0)} of ${sxNum(Number(barn.people.people) || 0)} people have signed in.`}</p>
        ${bnSaid ? `<p class="bn-said${bnSaid.bad ? " bad" : ""}" role="status">${esc(bnSaid.text)}</p>` : ""}</div>
    </div>
    ${bnMonth.error ? "" : `<div class="bn-back">
      <div><h3>${out.length ? `${bnMany(out.length, "person hasn't", "people haven't")} signed in` : "Everyone has signed in"}</h3>
        ${out.length ? `<ul class="bn-names">${out.slice(0, 60).map(p => `<li><b>${esc(p.name)}</b><span>${esc([p.job, locations[p.location]].filter(Boolean).join(" · "))}</span></li>`).join("")}</ul>
          ${out.length > 60 ? `<p>And ${out.length - 60} more on the People list.</p>` : ""}<div class="bn-acts">${bnDo("slips", "Make them slips")}</div>` : ""}</div>
      <div><h3>${unused.length ? "Nobody has used these yet" : "Everything has been used"}</h3>
        ${unused.length ? `<ul class="bn-names">${unused.map(([, [name]]) => `<li><b>${name}</b></li>`).join("")}</ul>
          <p>Show people what they're for, or switch off what you don't need.</p><div class="bn-acts">${bnGoTo("features", "Open Features")}</div>` : ""}</div>
    </div>`}
    <div class="bn-foot">${bnDo("checked", "Done with the barn")}</div>
  </section>`;
}

// ---- reading and drawing ----------------------------------------------------------------------------

async function loadBarn() {
  if (!me || !isOwner()) { bnBarn = null; return; }
  const { data, error } = await db.rpc("my_setup");
  bnRead = Date.now();
  // Before 0210 there's no barn to ask about.
  if (error) { bnError = /my_setup|schema cache|does not exist/i.test(error.message) ? "" : `The setup couldn't be read: ${error.message}`; bnBarn = null; return; }
  bnError = "";
  bnBarn = data && (Array.isArray(data.steps) || data.put_away) ? data : null;
}

// Only its own box, so the rest of the page stays put.
function renderBarn() {
  const box = $("barnBox");
  if (box) box.innerHTML = bnHtml();
  const back = $("barnBack");
  if (back) back.innerHTML = bnBackHtml();
}

// Put away: a line at the foot of the page to bring it back.
const bnBackHtml = () => bnBarn && bnBarn.put_away ? `<p class="bn-away">The setup barn was put away${bnBarn.by ? ` by ${esc(bnBarn.by)}` : ""}.
  <button type="button" class="cab-goto" data-bn-do="back">Bring it back</button></p>` : "";

// Asked again as Overview opens, since a step may have been done since: not over
// something being picked, nor twice in a few seconds.
async function bnFresh() {
  if (!bnBarn || bnBarn.checked || bnBusy || bnPick || Date.now() - bnRead < 4000) return;
  await loadBarn();
  if (!bnPick) renderBarn();
}

// The owner's own line on the home page, while there's something to do.
function bnHomeHtml() {
  if (!isOwner() || visit || !bnBarn || bnBarn.put_away || bnBarn.checked) return "";
  const look = bnBarn.steps.find(s => s.step === "month"), next = bnNext(bnBarn);
  const words = bnBarn.opened && look && look.state === "todo" && next && next.step === "month" ? ["A month since the doors opened", "See who hasn't signed in, and what nobody has used"]
    : next ? [bnBarn.opened ? "Still to set up" : `Setting up ${companyName()}`, `Next: ${BN_STEPS[next.step].title.replace(/&amp;/g, "&")}`] : null;
  return !words ? "" : `<button type="button" class="cab-row cab-glass cab-stripe bn-home" data-bn-do="open" style="${lit("amber")}">
    ${barnSvg(bnBuilt(bnBarn), "")}<span><b>${esc(words[0])}</b><span>${esc(words[1])}</span></span><span class="cab-chev" aria-hidden="true">&rsaquo;</span></button>`;
}

// ---- doing it ------------------------------------------------------------------------------------------

async function bnRun(work, said) {
  bnBusy = true; bnSaid = null; renderBarn();
  let error = null, answer = null;
  try { const r = await work(); error = r && r.error; answer = r && r.data; } catch (e) { error = e; }
  await loadBarn();
  bnBusy = false;
  const words = error ? error.message : typeof said === "function" ? said(answer) : said;
  bnSaid = words ? { text: words, bad: !!error } : null;
  renderBarn();
  return error ? null : answer || true;
}

// Chooses someone, and says how they get in. Someone with an account has the role
// there and then, so the page reads the accounts again.
async function bnChoose(id, role, jobs = [], covering = []) {
  const e = plRows.find(x => x.id === id);
  if (!e) return;
  const what = jobs.includes("safety_manager") && jobs.includes("training_manager") ? "both managers" : jobs.includes("safety_manager") ? "the Safety Manager"
    : jobs.includes("training_manager") ? "the Training Manager" : role === "owner" ? "an owner" : "a location admin";
  const done = await bnRun(async () => {
    const r = await db.rpc("choose_role", { person: id, new_role: role, jobs, covering });
    if (!r.error && r.data && r.data.now) await loadAll();
    return r;
  }, (r) => r.now ? `${r.name} is ${what} now.` : `${r.name} becomes ${what} when they first sign in${plCanUseMicrosoft(e) ? ". They only need telling: they use Microsoft" : ""}.${
    r.stopped ? " A join slip they had from an admin has stopped working, so make them a new one." : ""}`);
  bnPick = null;
  if (done) {
    ["safetyBtn", "trainingBtn"].forEach((b, i) => $(b).classList.toggle("hidden", !(i ? isTrainingManager() : isSafetyManager())));
    renderPeople(); renderPeopleList();
  }
  renderBarn();
}

// Slips are shown, and printed, on the People list.
function bnSlips(list) {
  if (!list.length) { bnSaid = { text: "Nobody there needs a slip." }; return renderBarn(); }
  if (list.length > 1 && !confirm(`Make ${list.length} join slips? Each works once, for 14 days, and the codes are shown only on the next page. Any slip these people have already stops working.`)) return;
  cabTab("peoplelist").click();
  plMakeSlips(list);
}

const BN_HELLO = () => ({ kind: "post", title: `Welcome to Agri-Barn`, source_name: companyName(),
  summary: "Your training, certifications, vehicles and safety, all in one place.",
  body: `${companyName()} is on Agri-Barn now, on your phone and at agri-barn.com.\n\nWhat's there for you:\n\n`
    + `- Your training and certifications, and when each one runs out\n- The classes coming up, and signing up for them\n`
    + `- Your vehicle's weekly check\n- The payroll calendar and the handbook, under HR\n- Who to call for help, in the Support Center\n\n`
    + `Have a look around. If something isn't right, tell your location admin.` });

document.addEventListener("click", async (event) => {
  const stage = event.target.closest("[data-bn-stage]");
  if (stage) { bnStage = Number(stage.dataset.bnStage); bnPick = null; bnSaid = null; return renderBarn(); }
  const button = event.target.closest("[data-bn-do]");
  if (!button || bnBusy) return;
  const { bnDo: what, step, mark, person, location: at, job } = button.dataset;
  if (what === "open") { bnStage = null; return showAdmin(); }
  if (what === "show") {
    const s = bnBarn.steps.find(x => x.step === step);
    bnShut = false; bnStage = s.stage; renderBarn();
    const line = $(`bn-${step}`);
    if (line) { line.scrollIntoView({ block: "center", behavior: "smooth" }); const go = line.querySelector("button"); if (go) go.focus({ preventScroll: true }); }
    return;
  }
  if (what === "fold") { bnShut = !bnShut; return renderBarn(); }
  if (what === "mark") return bnRun(() => db.rpc("setup_mark", { which: step, says: mark || null }));
  if (what === "jobs") {
    const titles = jobsTitles().filter(t => !t.set);
    return bnRun(async () => { await jobsKeep(titles); return { error: jobKindsError ? { message: jobKindsError } : null }; }, `${bnMany(titles.length, "job title")} set.`);
  }
  if (what === "pick") { bnPick = { step, job, location: at }; renderBarn(); const find = $("bnWhoFind"); if (find) find.focus(); return; }
  if (what === "unpick") { bnPick = null; return renderBarn(); }
  if (what === "choose") {
    const who = $("bnWho") && $("bnWho").value;
    if (!who) { bnSaid = { text: "Pick someone first.", bad: true }; renderBarn(); const find = $("bnWhoFind"); if (find) find.focus(); return; }
    return bnPick.step === "owner2" ? bnChoose(who, "owner") : bnPick.step === "managers" ? bnChoose(who, "owner", [bnPick.job]) : bnAdmin(who, bnPick.location);
  }
  if (what === "me") return bnChoose(bnMyRow().id, "owner", [job]);
  if (what === "admin") return bnAdmin(person, at);
  if (what === "slip") return bnSlips(plRows.filter(e => e.id === person));
  if (what === "slips") return bnSlips(plNeedsSlip(plRows.filter(wdWorking)));
  if (what === "pilot") { const loc = at || $("bnPilot").value; return bnSlips(plNeedsSlip(plRows.filter(e => wdWorking(e) && e.location_id === loc))); }
  if (what === "news") { cabTab("news").click(); return openNewsEditor(BN_HELLO()); }
  if (what === "welcome") return welcomeSheet();
  if (what === "hand") {
    const to = "person" in button.dataset ? null : $("bnHand").value, n = Number(button.dataset.stage);
    const name = to && (bnBarn.owners.find(o => o.id === to) || {}).name;
    const done = await bnRun(() => db.rpc("setup_hand", { which: n, person: to }), to ? `${name} has ${BN_STAGES[n - 1].name.toLowerCase()} now, and has been told.` : null);
    if (done && to) db.functions.invoke("notify", { body: { kind: "setup_news" } }).catch(() => {});
    return;
  }
  if (what === "away") {
    if (!confirm("Put the barn away? Nothing you've done changes, and a line at the foot of this page brings it back.")) return;
    return bnRun(() => db.rpc("setup_put_away", { away: true }));
  }
  if (what === "back") return bnRun(() => db.rpc("setup_put_away", { away: false }));
  if (what === "checked") return bnRun(() => db.rpc("setup_month", { done: true }));
});

// An admin of the location they work at, or covering this one from another.
const bnAdmin = (person, at) => { const e = plRows.find(x => x.id === person); return bnChoose(person, "admin", [], e && e.location_id === at ? [] : [at]); };
