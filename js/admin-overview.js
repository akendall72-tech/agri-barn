// Admin's front page
//
// Where Admin opens: every tab as a card saying what's done there and how it
// stands now, in the menu's own groups and order, with whatever needs doing
// listed above them. A card's name, icon and group are read from the menu, so
// the two can't disagree; a new Admin tab needs only its line in AO_CARDS, and
// the smoke test fails one without it.

const AO_GROUPS = {
  "People": { colour: "teal", note: "Who works here, and who can sign in" },
  "Records": { colour: "violet", note: "What gets filled in, and what it adds up to" },
  "App content": { colour: "slate", note: "What everyone reads and uses, in the app and on this page" },
  "Imports": { colour: "ember", note: "Kept in a spreadsheet, and uploaded here" },
  "Setup": { colour: "green", note: "How Agri-Barn is set up for your company" }
};

// What each tab is for, and `now`: how it stands, then what needs doing there if
// anything does, in full for the list and in short for the card. Counted the way
// the tab's own tiles count it.
const AO_CARDS = {
  peoplelist: {
    what: () => plFromMicrosoft()
      ? "Everyone who works here, kept up to date by Microsoft 365. Add someone it doesn't have, and hand out join slips and password slips."
      : "Everyone who works here. Add people one at a time or all at once, remove someone who's left, and hand out join slips and password slips.",
    now: () => {
      const here = plRows.filter(wdWorking), slips = plNeedsSlip(here).length, left = plStillIn().length;
      const needs = [left && `${aoMany(left, "person", "people")} who ${left === 1 ? "has" : "have"} left can still sign in`,
        slips && `${aoMany(slips, "person", "people")} ${slips === 1 ? "needs" : "need"} a join slip`].filter(Boolean);
      return [`${sxNum(here.length)} here now`, needs.join(", and "), left ? `${sxNum(left)} who left can still sign in` : `${sxNum(slips)} ${slips === 1 ? "needs" : "need"} a join slip`];
    } },
  people: {
    what: () => "Who can sign in. Make someone a location admin or an owner, set their location, choose the Safety and Training Managers, or deactivate an account.",
    now: () => {
      const on = people.filter(PP_FILTERS.all), unplaced = on.filter(PP_FILTERS.nolocation).length;
      return [aoMany(on.length, "account"), unplaced && `${aoMany(unplaced, "account")} with no location`, `${sxNum(unplaced)} with no location`];
    } },
  jobs: {
    what: () => "What each job title counts as: technician, parts, sales or everyone else. It decides who's counted as a technician everywhere.",
    now: () => {
      const all = jobsTitles(), guessed = all.filter(t => !t.set).length;
      return [aoMany(all.length, "job title"), guessed && `${aoMany(guessed, "job title")} nobody has set, so ${guessed === 1 ? "it's" : "they're"} guessed`, `${sxNum(guessed)} not set yet`];
    } },
  onboarding: {
    what: () => "Checklists for new hires. Make a track, give it items with a day each is due and who to ask, then put people on it.",
    now: () => {
      const going = obAssigned.map(obOn).filter(x => x.t && obWorking(x.e) && !x.s.finished);
      const late = going.reduce((n, x) => n + x.s.late.length, 0);
      return [going.length ? `${aoMany(going.length, "person", "people")} on-boarding` : "Nobody on-boarding", late && `${aoMany(late, "on-boarding item")} overdue`, `${sxNum(late)} overdue`];
    } },

  inspections: {
    what: () => "The Inspection Center's forms and the questions on them, and every inspection done with one: open it, correct an answer or get its PDFs.",
    now: () => {
      const month = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
      const todo = inspections.filter(inspToDo).length;
      return [`${sxNum(inspections.filter(r => (r.submitted_at || "") >= month).length)} this month`,
        todo && `${aoMany(todo, "inspection")} with the after-class part to do`, `${sxNum(todo)} to finish`];
    } },
  programs: {
    what: () => "What the company is working toward. Count anything Agri-Barn records, or a number you type in, against a goal, each with a dashboard.",
    // Read when Admin opens, a moment after this page is drawn.
    now: () => [progLoaded && progList ? aoMany(progList.filter(p => !p.archived_at).length, "program") : ""] },

  news: {
    what: () => "Share an article by pasting its link, or write a post with a picture. Edit, hide or delete any story.",
    now: () => {
      const showing = newsPosts.filter(p => p.is_published), newest = showing.slice().sort(newsNewestFirst)[0];
      return [newest ? `Newest ${aoDay(dateOnly(newest.published_on))}` : "No stories yet"];
    } },
  events: {
    what: () => "Put something on everyone's calendar in the Event Center, take sign-ups for it, and see who's going.",
    now: () => {
      const coming = companyEvents.filter(e => e.is_published && !eventIsPast(e));
      return [coming.length ? `${sxNum(coming.length)} coming up` : "Nothing coming up"];
    } },
  fitness: {
    what: () => "The month's competition from Apple Health: its rules, what each is worth, and a prize if there is one.",
    now: () => [fxBoardMonth === fxThisMonth() ? `${sxNum(fxBoard.length)} joined this month` : ""] },
  trivia: {
    what: () => "Games with a leaderboard, the questions they draw from and the categories those are in. Pick the dates, the rules and a prize.",
    now: () => {
      const on = tvGames.filter(g => tvState(g) === "on").length;
      return [on ? `${aoMany(on, "game")} on now` : "No game on now"];
    } },
  handbook: {
    what: () => "The one PDF everyone reads under HR. Drop in a new one to replace it.",
    now: () => {
      const book = companyDocs.find(d => d.id === "handbook");
      return [book ? book.updated_at ? `Uploaded ${aoDay(new Date(book.updated_at))}` : "Uploaded" : "Not uploaded yet"];
    } },
  manuals: {
    what: () => "The machines' operator's manuals, as PDFs in the Support Center, for every location or the ones you pick.",
    now: () => [omManuals.length ? aoMany(omManuals.length, "manual") : "No manuals yet"] },
  reminders: {
    what: () => "The checklist everyone ticks off each day, week or month. Add to it, change it, or hide one for a while.",
    now: () => [`${sxNum(allSharedTasks.filter(RM_FILTERS.showing).length)} showing`] },
  fleetcheck: {
    what: () => "What drivers check on their vehicles every week, after the mileage and the tires: the items, their order and which vehicles each is for.",
    now: () => [aoMany(fvItems.filter(i => i.is_active).length, "item")] },
  vehiclemap: {
    what: () => "Every Motive vehicle on a map. Match them to the Fleet Center's, set the location each works from, and place your locations.",
    now: () => {
      if (!company.motive_company) return ["Motive isn't connected"];
      if (!fmaLoaded) return [""];
      const rows = fmRows.filter(r => r.active !== false), waiting = rows.filter(r => !r.fleet_vehicle_id && !r.ignored).length;
      return [`${sxNum(rows.filter(r => r.fleet_vehicle_id).length)} matched`, waiting && `${aoMany(waiting, "Motive vehicle")} to match, add or ignore`, `${sxNum(waiting)} waiting`];
    } },
  support: {
    what: () => "The Who to call cards on the Support Center: a kind of help, and the people to call or text about it.",
    now: () => {
      const empty = supportRoles.filter(r => !(r.support_people || []).length).length;
      return [supportRoles.length ? aoMany(supportRoles.length, "card") : "No cards yet", empty && `${aoMany(empty, "Who to call card")} with nobody on ${empty === 1 ? "it" : "them"}`, `${sxNum(empty)} with nobody on ${empty === 1 ? "it" : "them"}`];
    } },
  directory: {
    what: () => "What people ask about, and who to call or email about it. Everyone can search it, under HR in the app.",
    now: () => {
      const leavers = wdLeavers(), left = directory.filter(d => wdLeft(d, leavers).length).length;
      return [directory.length ? aoMany(directory.length, "topic") : "Nothing on it yet", left && `${aoMany(left, "Who Does What topic")} ${left === 1 ? "names" : "name"} someone who has left`, `${sxNum(left)} to give to someone else`];
    } },
  logins: {
    what: () => "The address and password of the store behind the app's Apparel tab, which opens already signed in.",
    now: () => {
      const missing = SHARED_LOGINS_KNOWN.some(k => !sharedLogins.some(l => l.id === k.id));
      if (!companyHas("apparel")) return ["The Apparel tab is off"];
      return [missing ? "" : "Set up", missing && "The Apparel tab is on with no store set up", "Not set up yet"];
    } },

  payroll: {
    what: () => "The payroll calendar everyone sees under HR: pay periods, paydays and paid holidays. Upload the new year's when it's ready.",
    now: () => {
      const left = payroll.filter(p => p.payday && p.payday >= todayISO());
      return [left.length ? `Next payday ${aoDay(dateOnly(left.map(p => p.payday).sort()[0]))}` : payroll.length ? "Run out" : "Not uploaded yet",
        payroll.length > 0 && left.length <= 4 && (left.length ? `${aoMany(left.length, "pay period")} left on the payroll calendar` : "The payroll calendar has run out"),
        left.length ? `${aoMany(left.length, "pay period")} left` : "Upload the next one"];
    } },
  tools: {
    what: () => "The special tools list, all at once from a spreadsheet, and the fields on the form people fill in to add one.",
    now: () => [tools.length ? aoMany(tools.length, "tool") : "No tools yet"] },

  org: {
    what: () => "Your locations, with their time zones and the other names they go by, and the groups support requests are sent to.",
    now: () => {
      const on = (rows) => rows.filter(r => r.is_active !== false).length;
      const nowhere = tsPeople.filter(t => !storeLocation(t.store)).length;
      return [`${aoMany(on(allLocations), "location")}, ${aoMany(on(workGroups), "group")}`,
        nowhere && `${aoMany(nowhere, "person", "people")} at a location that isn't on Groups &amp; Locations`, `${aoMany(nowhere, "person", "people")} not matched`];
    } },
  company: {
    what: () => `Your company's name, logos and home photo, where IT tickets go, the fiscal year, and connecting Microsoft 365${"motive_company" in company ? " and Motive" : ""}.`,
    now: () => [`Microsoft 365 ${company.microsoft_tenant ? "connected" : "not connected"}`] },
  features: {
    what: () => "Switch off anything your company doesn't use, and it comes off the app and this page for everyone. Extras are switched on here too.",
    now: () => [`${COMPANY_SWITCHABLE.length - (company.features_off || []).length} of ${COMPANY_SWITCHABLE.length} on`] }
};

// The other dashboards, for whoever can open them.
const AO_DASHBOARDS = [
  { open: "training", icon: "training", colour: "teal", title: "Training", may: () => isTrainingManager(),
    what: "The course catalog, class schedule, grades, credit and Skills, and the training reports." },
  { open: "safety", icon: "safety", colour: "ember", title: "Safety", may: () => isSafetyManager(),
    what: "Lift plans to approve, crane and forklift checklists, who has to be certified, and safety data sheets." },
  { open: "location", icon: "building", colour: "slate", title: "Location Dashboard", may: () => isLocationAdmin(),
    what: "One location at a time: what needs doing there, its people, vehicles, certifications and classes." }
];

const aoDay = (date) => esc(date.toLocaleDateString("en-US", { month: "short", day: "numeric" }));
const aoMany = (n, one, many) => `${sxNum(n)} ${n === 1 ? one : many || `${one}s`}`;

// The menu's groups and the tabs in each, without this one or any that's switched off.
function aoMenu() {
  const groups = [];
  document.querySelectorAll("#adminNav .nav-group, #adminNav [data-tab]").forEach(el => {
    if (el.matches(".nav-group")) groups.push({ title: el.textContent.trim(), tabs: [] });
    else if (el.dataset.tab !== "adminoverview" && (!el.dataset.feature || companyHas(el.dataset.feature))) groups[groups.length - 1].tabs.push(el);
  });
  return groups.filter(g => g.tabs.length);
}

// How a tab stands. One that can't be counted leaves its line out, not the page.
function aoNow(tab) {
  try { return (AO_CARDS[tab] || { now: () => [] }).now(); }
  catch (error) { console.error(`Admin's front page: ${tab}`, error); return []; }
}

const aoCard = (attr, glyph, title, what, now, todo) => `<button type="button" class="ao-card" ${attr}>
    <span class="ao-top"><span class="cab-glyph">${glyph}</span><b>${esc(title)}</b><span class="cab-chev" aria-hidden="true">&rsaquo;</span></span>
    <span class="ao-what">${esc(what)}</span>
    ${now || todo ? `<span class="ao-now">${now ? `<span>${now}</span>` : ""}${todo ? `<span class="todo">${todo}</span>` : ""}</span>` : ""}
  </button>`;

function renderAdminOverview() {
  const box = $("adminOverview");
  if (!box || !isOwner()) return;
  const menu = aoMenu(), stands = {};
  menu.forEach(g => g.tabs.forEach(b => { stands[b.dataset.tab] = aoNow(b.dataset.tab); }));
  const glyph = (b) => b.querySelector("svg").outerHTML;
  const name = (b) => b.querySelector("span").textContent.trim();
  const todo = menu.flatMap(g => g.tabs).filter(b => stands[b.dataset.tab][1]);
  const others = AO_DASHBOARDS.filter(d => d.may());
  const section = (title, note, colour, cards) => `<section class="ao-group" style="${lit(colour)};--n:${Math.min(4, cards.length)}">
      <h2 class="ao-heading"><b>${esc(title)}</b><span>${esc(note)}</span></h2>
      <div class="ao-cards">${cards.join("")}</div>
    </section>`;

  box.innerHTML = `<div class="sx cab-admin ao" style="${lit("amber")}">
    <div id="barnBox">${bnHtml()}</div>
    <section class="sx-hero ao-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Admin · ${esc(companyName())}</span>
        <h2>What would you like to do?</h2>
        <p>Admin is where owners look after who's on Agri-Barn, what everyone sees in the app and on this page, and what's
          switched on. Pick a card to open it. <b>Overview</b>, at the top of the menu, brings you back here.</p>
      </div>
    </section>
    ${todo.length ? `<section class="sx-panel" style="${lit("amber")}">
      <header><h3>Needs attention</h3><span>${todo.length}</span></header>
      <div class="sx-attn ao-attn" style="--n:${Math.min(2, todo.length)}">${todo.map(b => `<button type="button" class="sx-attn-row" data-goto-tab="${b.dataset.tab}">
        ${glyph(b)}<span>${stands[b.dataset.tab][1]}</span><span class="sx-go">${esc(name(b))} &rsaquo;</span></button>`).join("")}</div>
    </section>` : ""}
    ${menu.map(g => {
      const { colour, note } = AO_GROUPS[g.title] || { colour: "steel", note: "" };
      return section(g.title, note, colour, g.tabs.map(b => {
        const card = AO_CARDS[b.dataset.tab], [now, needs, short] = stands[b.dataset.tab];
        return aoCard(`data-goto-tab="${b.dataset.tab}"`, glyph(b), name(b), card ? card.what() : "", now, needs && short);
      }));
    }).join("")}
    ${others.length ? section("Other dashboards", "With menus of their own, and buttons in the bar across the top", "steel",
      others.map(d => aoCard(`data-open-${d.open} style="${lit(d.colour)}"`, icon(d.icon, 23), d.title, d.what))) : ""}
    <div id="barnBack">${bnBackHtml()}</div>
  </div>`;
  // A new company's setup, at the top (barn.js): a step may have been done since.
  bnFresh();
}

// Programs and Motive's vehicles are read as Admin opens: their lines, once they're in.
function aoRefresh() {
  if (adminTab === "adminoverview" && document.body.dataset.page === "admin") renderAdminOverview();
}

HOW_IT_WORKS.adminoverview = () => [
  bnBarn && !bnBarn.put_away && !bnBarn.checked && ["The barn", [
    "What's left to set up, in five stages. A stage goes up on the drawing once every step in it is done, or isn't for you.",
    "Steps tick themselves from what's really there: add a vehicle, and Your vehicles is done. <b>Do this next</b> marks one, but any order is fine.",
    "<b>Later</b> means a step truly has to wait: job titles, choosing people and join slips wait for the People list, and the first class waits for a course. Nothing else in Agri-Barn waits for any of it.",
    "The buttons that say a step isn't for you, such as <b>We have none</b>, count it as finished. <b>Change that</b> takes it back.",
    "Someone you choose becomes an owner, a manager or an admin when they first sign in. Only an owner can make a join slip for them.",
    "Hand a stage to another owner and it's theirs to do. They're told on their phone, and so are all of you when something you were waiting on comes in.",
    "The doors are open once one location is in and everyone else has a way in. Thirty days later this shows who hasn't signed in and what nobody has used."]],
  ["This page", [
    "Everything on Admin has a card here, in the same groups and order as the menu on the left (☰ on a phone). Click one to open it.",
    "The line at the foot of a card is how it stands now. Amber means something there needs doing.",
    "<b>Admin</b>, in the bar across the top, always opens here. <b>Overview</b> brings you back from any tab.",
    "Nothing is changed on this page. What you save on the others reaches phones the next time someone opens that screen."]],
  ["Needs attention", [
    `People with no account who need a join slip, accounts with no location, job titles nobody has set on ${cabGoto("jobs", "Jobs")}, on-boarding items overdue and inspections with their after-class part to do.`,
    `Who to call cards with nobody on them, topics on ${cabGoto("directory", "Who Does What")} naming someone who has left, people at a location that isn't on ${cabGoto("org", "Groups &amp; Locations")}, and a payroll calendar with four pay periods or fewer left.`,
    company.motive_company && `Motive's vehicles waiting on ${cabGoto("vehiclemap", "Vehicles &amp; Locations")}.`,
    companyHas("apparel") && `The Apparel tab switched on with no store set up on ${cabGoto("logins", "Shared Logins")}.`,
    "Each line goes away by itself once it's done. With nothing to do, the list isn't here."]],
  ["Who sees what", [
    `Admin is for owners. A location's admins have the Location Dashboard instead. Change someone's role on ${cabGoto("people", "Accounts")}.`,
    `The Training and Safety dashboards are for owners who are the Training Manager or the Safety Manager, picked under Designation on ${cabGoto("people", "Accounts")}.`,
    `Something switched off on ${cabGoto("features", "Features")} has no card here and nothing in the menu.`]]
];
