// Features
//
// Admin → Features (0176): what the company uses. Every company has the
// features below unless an owner switches one off (companies.features_off),
// and has the extras only when one's switched on (companies.features, 0147).
// Either way it's for everyone at the company, in the app and on this page;
// nothing is deleted, and switching one back brings it all back. Every Center
// stays. companyHas() in core.js answers for every screen.

// Where each one lives, and what goes when it's off.
const FEATURE_GROUPS = [
  { center: "Crane Center", icon: "rigging", items: [
    { id: "crane_qualification", name: "Crane qualification",
      what: "The crane and rigging qualification: the card in the Crane Center and My Certifications, the list of who's qualified, Required Crane Operators and Crane Qualifications on the Safety dashboard, and qualifications on the Location Dashboard. Lift plans and crane inspections stay." },
    { id: "rigging_calculators", name: "Rigging calculators",
      what: "The Rigging Calculators in the Crane Center: sling tension, the weight on each of two cranes, and a load's weight from its size. Nothing is saved by them." }] },
  { center: "Forklift Center", icon: "forklift", items: [
    { id: "forklift_certification", name: "Forklift certification",
      what: "Forklift cards: the card, the course and the driving test in the Forklift Center, the Certification Report, the forklift card in My Certifications, and Forklift Certifications, Driving Tests Due, Required Forklift Operators, the Driving Test and Driving Testers on the Safety dashboard. The daily forklift inspections stay." }] },
  { center: "Safety Center", icon: "safety", items: [
    { id: "safety_desk", name: "Safety Desk",
      what: "The monthly Safety Brief everyone reads and passes, its reminder, and the brief on the Safety and Location dashboards." },
    { id: "safety_reports", name: "Safety Reports",
      what: "Sending and reading Safety Reports (incidents, near misses, hazards and ideas), their reminder, and the reports on the Safety and Location dashboards. Safety data sheets stay." }] },
  { center: "Support Center", icon: "support", items: [
    { id: "support_requests", name: "Support requests",
      what: "Requests sent to your company's groups from the Support Center, and the count of open ones on the home page. Submit an IT Ticket and the Operator's Manuals stay." },
    { id: "special_tools", name: "Special tools",
      what: "The special tools list in the Support Center: where each tool is, and checking one out to another location." }] },
  { center: "Social", icon: "people", items: [
    { id: "communities", name: "Communities",
      what: "The company feed: posts, photos, shout-outs and articles, and the count of new posts on the home page. Events stay." },
    { id: "fitness", name: "Fitness Challenge", what: "The Fitness Challenge and its leaderboard." },
    { id: "trivia", name: "Trivia", what: "Trivia games, practice and their leaderboards." }] }
];

// Some companies' and not others', off until switched on (0147, 0149).
const FEATURE_EXTRAS = [
  { id: "agco", name: "AGCO dealer", what: "Everything about AGCO's training: the Technician Development Map, AGCO's catalog, the training-hours requirement it sets its dealers (the dealer metric on Training Status, the Training dashboard and the Location Dashboard, the Mock Schedule, the AGCO Training Hours report), AGCO Academy's sessions on the Open Seat Report, and AGCO credit on courses." },
  { id: "apparel", name: "Apparel tab", what: "The app's Apparel tab, which opens your company's apparel store signed in. Set up the store's address and password under Shared Logins." }
];

let featBusy = null, featSaid = null;

function renderFeaturesAdmin() {
  const box = $("featuresAdmin");
  if (!box) return;
  const off = (company.features_off || []).length;
  const on = (f) => companyHas(f.id);
  const row = (f, extra) => `<label class="ft-row${on(f) ? " on" : ""}" for="ft-${f.id}">
      <span class="ft-main"><b>${esc(f.name)}</b><span id="ft-${f.id}-what">${esc(f.what)}</span>
        ${featSaid && featSaid.id === f.id ? `<em class="${featSaid.bad ? "bad" : ""}" role="status">${esc(featSaid.text)}</em>` : ""}</span>
      <span class="ft-state">${on(f) ? "On" : "Off"}</span>
      <span class="ft-switch"><input type="checkbox" role="switch" id="ft-${f.id}" data-ft="${f.id}" data-ft-extra="${extra ? "1" : ""}"
        ${on(f) ? "checked" : ""}${featBusy ? " disabled" : ""} aria-describedby="ft-${f.id}-what"><i aria-hidden="true"></i></span>
    </label>`;
  box.innerHTML = `<div class="sx cab-admin ft" style="${lit("green")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Setup · Features</span>
        <h2>What ${esc(companyName())} uses</h2>
        <p>Switch off anything ${esc(companyName())} doesn't use, and it comes off the app and this page for everyone. Every
          Center stays. Nothing is deleted: switch it back on and it's all there. Phones pick up a change the next time the
          app's home page opens.</p>
      </div>
      <span class="ft-count"><b>${COMPANY_SWITCHABLE.length - off}</b> of ${COMPANY_SWITCHABLE.length} on</span>
    </section>
    ${FEATURE_GROUPS.map(g => `<section class="sx-panel" style="${lit(g.items.every(on) ? "green" : g.items.some(on) ? "amber" : "steel")}">
      <header><h3>${icon(g.icon, 17)} ${esc(g.center)}</h3><span>${g.items.filter(on).length} of ${g.items.length} on</span></header>
      <div class="ft-list">${g.items.map(f => row(f, false)).join("")}</div>
    </section>`).join("")}
    <section class="sx-panel" style="${lit("violet")}">
      <header><h3>Extras</h3><span>Off until you switch them on</span></header>
      <div class="ft-list">${FEATURE_EXTRAS.map(f => row(f, true)).join("")}</div>
    </section>
  </div>`;
}

$("admin").addEventListener("change", async (event) => {
  const box = event.target.closest("[data-ft]");
  if (!box) return;
  const id = box.dataset.ft, extra = !!box.dataset.ftExtra, turnOn = box.checked;
  const f = [...FEATURE_GROUPS.flatMap(g => g.items), ...FEATURE_EXTRAS].find(x => x.id === id);
  const patch = extra
    ? { features: turnOn ? [...new Set([...(company.features || []), id])] : (company.features || []).filter(x => x !== id) }
    : { features_off: turnOn ? (company.features_off || []).filter(x => x !== id) : [...new Set([...(company.features_off || []), id])] };
  featBusy = id; featSaid = null;
  renderFeaturesAdmin();
  const { data, error } = await db.from("companies").update(patch).eq("id", company.id).select("id");
  featBusy = null;
  if (error || !(data || []).length) {
    featSaid = { id, bad: true, text: error ? (/features_off/.test(error.message) ? "Run migration 0176 first." : error.message)
      : "Not saved: only an owner changes what the company uses." };
    return renderFeaturesAdmin();
  }
  await coReload();
  featSaid = { id, text: turnOn ? `${f.name} is on for everyone.` : `${f.name} is off. Nobody at ${companyName()} sees it now; nothing was deleted.` };
  renderFeaturesAdmin();
});

HOW_IT_WORKS.features = () => [
  ["On or off, for everyone", [
    `A switch is for everyone at ${esc(companyName())}, in the apps and on this page. It can't be on for one location and off for another.`,
    "It's saved as you flip it. This page changes at once, and phones the next time the app's home page opens."]],
  ["What goes when it's off", [
    "Everything about it: its cards and pages, its tabs on the dashboards, its counts on the home page, its reminders and its phone notifications.",
    "An old link to one of its pages opens the Center it was in.",
    "A new program can't be made from it on Programs."]],
  ["What stays", [
    "<b>Nothing is deleted.</b> Every record, card, report and score is kept, and it's all there when you switch it back on.",
    "Every Center stays, with whatever else is in it. Each switch says what's left when it's off.",
    "What was due while it was off isn't made up. If the Safety Desk is off for a month, nobody was asked for that month's brief."]],
  ["Extras", [
    "These two are for some companies and not others, so they start off.",
    "<b>AGCO dealer</b> brings the training-hours requirement AGCO sets its dealers, the Technician Development Map and AGCO's catalog. Leave it off if you don't sell AGCO's brands.",
    `The <b>Apparel tab</b> needs your store's address and password first, on ${cabGoto("logins", "Shared Logins")}.`]],
  ["Who can change it", [
    "Owners only. If something has gone missing from the app, look here first: another owner may have switched it off."]]
];
