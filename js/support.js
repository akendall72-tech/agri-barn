// The Support Center
//
// Who to call, support requests (internal tickets), and the support roles
// the admin page edits.

// ---- support -------------------------------------------------------------
//
// The Support Center, laid out like the app's (SupportCenterView.swift): ask
// the company, IT help, special tools, and who to call. Requests and special
// tools are each a card to click into, so this page stays the same length
// however many of either there are.

// A page redrawn where it was, rather than back at the top.
function redraw(view) {
  const y = window.scrollY;
  showView(view);
  window.scrollTo(0, y);
}

function supportView() {
  const open = tickets.filter(t => t.status !== "closed").length;
  const out = tools.filter(t => toolOutCount(t) > 0).length;
  const body = "Describe the problem here:\n\n\n\n-\n"
    + ((profile && profile.full_name) ? "From: " + profile.full_name + "\n" : "")
    + ((profile && locations[profile.location_id])
       ? "Location: " + locations[profile.location_id] + "\n" : "")
    + `Sent from the ${companyName()} web page`;

  return hero("Support Center", "Something not working? Get it in front of the right people here.")
    + `<div class="sc-groups">
      ${companyHas("support_requests") ? `<section>
        <div class="group-title">Ask the company</div>
        <button type="button" class="link-card" data-view="requests" style="${lit("slate")}">
          <span class="well">${icon("chat")}</span>
          <span><b>Internal Support Requests</b>
            <span>Ask the company a question about a machine, or answer someone else's.</span>
            <span class="sc-foot">${icon("tray", 14)}${open
              ? `${open} open ${open === 1 ? "request" : "requests"}` : "Nothing open right now"}</span>
            <span class="go">Open requests &rarr;</span></span>
        </button>
      </section>` : ""}
      ${itTicketEmail() ? `<section>
        <div class="group-title">IT help</div>
        <a class="link-card" href="mailto:${encodeURIComponent(itTicketEmail()).replace(/%40/g, "@")}?body=${encodeURIComponent(body)}"
           style="${lit("steel")}">
          <span class="well">${icon("monitor")}</span>
          <span><b>Submit an IT Ticket</b>
            <span>Computer, phone, printer, or account trouble — email the IT team.</span>
            <span class="sc-foot">${icon("mail", 14)}Opens a message to ${esc(itTicketEmail())}</span>
            <span class="go">Start a ticket &nearr;</span></span>
        </a>
      </section>` : ""}
      ${toolsError || !companyHas("special_tools") ? "" : `<section>
        <div class="group-title">Special tools</div>
        <button type="button" class="link-card" data-view="tools" style="${lit("amber")}">
          <span class="well">${icon("wrench")}</span>
          <span><b>Special Tools</b>
            <span>Where every special tool lives, and where it is right now.</span>
            <span class="sc-foot">${icon("box", 14)}${tools.length
              ? `${tools.length} ${tools.length === 1 ? "tool" : "tools"}` : "None added yet"}${
              out ? `<em>· ${out} checked out</em>` : ""}</span>
            <span class="go">Open the list &rarr;</span></span>
        </button>
      </section>`}
      ${omNotSetUp ? "" : (n => `<section>
        <div class="group-title">Operator's manuals</div>
        <button type="button" class="link-card" data-view="manuals" style="${lit("teal")}">
          <span class="well">${icon("book")}</span>
          <span><b>Operator's Manuals</b>
            <span>The operator's manuals for the machines at your location.</span>
            <span class="sc-foot">${icon("doc", 14)}${n ? `${n} ${n === 1 ? "manual" : "manuals"}` : "None added yet"}</span>
            <span class="go">Open the manuals &rarr;</span></span>
        </button>
      </section>`)(omFor(omCurrentPlace()).length)}
    </div>
    <div id="whoToCall">${whoToCallHtml()}</div>`;
}

// Who to call is most of the page's length, a card per role with a row per
// person, so it folds. Folded, it still names the roles inside. Opened once,
// it stays open in this browser, as the app remembers it on the phone.
const WHO_TO_CALL = "support.whoToCall.open";
let whoToCallOpen = (() => {
  try { return localStorage.getItem(WHO_TO_CALL) === "1"; } catch { return false; }
})();

function whoToCallHtml() {
  // A company with no cards (0013 only made Agri-Service's) has no Who to call.
  if (!supportRoles.length) return "";
  const names = supportRoles.map(r => esc(r.title)).join(" · ");
  return `<button type="button" class="group-title sc-fold" data-who-to-call
      aria-expanded="${whoToCallOpen}">Who to call<span class="sc-fold-go">${
      whoToCallOpen ? "Hide" : "Show"}${icon("chevronDown", 14)}</span></button>
    ${whoToCallOpen
      ? `<div class="sc-roles">${supportRoles.map(roleCardHtml).join("")}</div>`
      : names ? `<p class="sc-role-names">${names}</p>` : ""}`;
}

// Not one link like the other cards: each person has two, so the card is a
// surface and Call and Text are the targets.
function roleCardHtml(role) {
  const crew = (role.support_people || []).slice()
    .sort((a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name));
  // A role can be covered by more than one person, and one nobody covers yet
  // is shown rather than hidden, so people know the route is coming.
  const rows = crew.length ? crew.map(person => `
    <div class="sc-person">
      <div class="sc-who">
        <span class="sc-avatar">${esc(initials(person.name))}</span>
        <span><b>${esc(person.name)}</b>
          ${person.title ? `<span>${esc(person.title)}</span>` : ""}
          <span class="sc-phone">${esc(displayPhone(person.phone))}</span></span>
      </div>
      <div class="sc-reach">
        <a class="sc-call" href="tel:+1${esc(person.phone)}">${icon("phone", 15)}Call</a>
        <a class="sc-text" href="sms:+1${esc(person.phone)}">${icon("chat", 15)}Text</a>
      </div>
    </div>`).join("") : `
    <div class="sc-person">
      <div class="sc-who">
        <span class="sc-avatar empty">${icon("person", 18)}</span>
        <span><b>No one assigned yet</b>
          <span>The training department will add a name here.</span></span>
      </div>
    </div>`;

  return `<div class="sc-role">
    <div class="sc-role-head">${icon(wcWebIcon(role.symbol), 19)}
      <span><b>${esc(role.title)}</b>${role.subtitle ? `<span>${esc(role.subtitle)}</span>` : ""}</span>
    </div>
    ${rows}
  </div>`;
}

document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-who-to-call]")) return;
  whoToCallOpen = !whoToCallOpen;
  try { localStorage.setItem(WHO_TO_CALL, whoToCallOpen ? "1" : "0"); } catch { /* this visit only */ }
  $("whoToCall").innerHTML = whoToCallHtml();
});

const initials = (name) =>
  name.split(" ").filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();

const displayPhone = (p) => (p || "").length === 10
  ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : (p || "");

// ---- internal support requests -------------------------------------------
//
// The list, one request, and the form for a new one, as three pages like the
// app's (SupportTicketsView, SupportTicketDetailView, NewSupportTicketView).

// Groups are the person's own to change, so the same chips appear on the
// request form and under the list.
const chips = (selected, attr) => `<div class="chips">` +
  workGroups.filter(g => g.is_active !== false || selected.includes(g.id))
    .map(g => `<button type="button" class="chip${
    selected.includes(g.id) ? " on" : ""}" data-chip="${esc(attr)}"
    data-id="${esc(g.id)}">${esc(g.name)}</button>`).join("") + `</div>`;

const groupNames = (ids) => (ids || [])
  .map(id => (workGroups.find(g => g.id === id) || {}).name || id)
  .join(", ");

// Chips toggle in place; nothing is saved until the surrounding button is used,
// except for your own groups, which save as you tap.
$("view").addEventListener("click", async (event) => {
  const chip = event.target.closest("button[data-chip]");
  if (!chip) return;
  chip.classList.toggle("on");

  if (chip.dataset.chip === "mine") {
    const picked = [...chip.parentElement.querySelectorAll(".chip.on")]
      .map(c => c.dataset.id);
    const { error } = await db.from("profiles")
      .update({ groups: picked }).eq("id", me.id);
    if (error) return alert(error.message);
    profile.groups = picked;
    // Which requests reach you follows your groups.
    await loadTickets();
    redraw("requests");
  }
});

// Every request still open, and closed ones with something said in the last
// 90 days (a reply moves last_activity_at along). Older closed ones are the
// record of what fixed what, so they're one button away, not gone.
const TICKETS_RECENT_DAYS = 90;
let ticketsAll = false;
function readTickets() {
  return allRows(() => {
    const read = db.from("support_tickets").select("*, support_ticket_comments(*)");
    return (ticketsAll ? read : read.or(`status.neq.closed,last_activity_at.gte.${sinceDay(TICKETS_RECENT_DAYS)}`))
      .order("last_activity_at", { ascending: false }).order("id");
  });
}

async function loadTickets() {
  const { data, error } = await readTickets();
  if (!error) tickets = data || [];
}

olderLoaders.tickets = async () => {
  ticketsAll = true;
  await loadTickets();
  redraw("requests");
};

const TICKET_STATUS = {
  open: { label: "Open", tint: "red", badge: "b-open" },
  answered: { label: "Answered", tint: "amber", badge: "b-answered" },
  closed: { label: "Closed", tint: "green", badge: "b-closed" }
};
const ticketStatus = (t) => TICKET_STATUS[t.status] || TICKET_STATUS.open;

// Which requests the list shows: open ones first, as in the app. Closed ones
// are the record of what fixed what.
let ticketFilter = "open", openTicketId = null;

const TICKET_FILTERS = [
  ["open", "Open", t => t.status !== "closed"],
  ["closed", "Closed", t => t.status === "closed"],
  ["all", "All", () => true],
  ["mine", "Mine", t => t.created_by === me.id]
];

const firstLine = (text) => {
  const line = String(text || "").trim().split("\n")[0];
  return line.length > 90 ? line.slice(0, 90) + "…" : line;
};

// "Fendt · 1050 · Tractor": what the request is about, in the fewest words.
const machineLine = (t) => [t.brand, t.model, t.machine_type]
  .map(v => (v || "").trim()).filter(Boolean).join(" · ");

const solutionOf = (t) => t.status === "closed" ? (t.solution || "").trim() : "";

// "3 days ago", as the app words it.
function ago(ts) {
  if (!ts) return "just now";
  const seconds = (new Date(ts) - Date.now()) / 1000;
  const say = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [size, unit] of [[31536000, "year"], [2592000, "month"], [604800, "week"],
                              [86400, "day"], [3600, "hour"], [60, "minute"]]) {
    if (Math.abs(seconds) >= size) return say.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

function requestsView() {
  const [, , test] = TICKET_FILTERS.find(f => f[0] === ticketFilter) || TICKET_FILTERS[0];
  const shown = tickets.filter(test);
  const [heading, words] = ticketFilter === "closed"
    ? [ticketsAll ? "Nothing closed yet" : `Nothing closed in the last ${TICKETS_RECENT_DAYS} days`,
       "Closed requests appear here with what fixed them, for the next person with the same problem."]
    : [ticketFilter === "mine" ? "You haven't asked anything yet" : "No open requests",
       "Raise one with New request. Everyone in the groups you pick can see it, so the next person with the same problem finds the answer."];

  return hero("Support Requests",
      "Ask the company a question about a machine, or answer someone else's. A closed request shows what fixed it.")
    + `<div class="sr">
      <div class="sr-bar">
        <div class="cab-pills">${TICKET_FILTERS.map(([id, label, f]) => `
          <button type="button" class="cab-pill${ticketFilter === id ? " on" : ""}"
            data-ticket-filter="${id}">${label}<span>${tickets.filter(f).length}</span></button>`).join("")}</div>
        <button type="button" class="sr-new" data-view="newrequest">${icon("pencil", 16)}New request</button>
      </div>
      ${shown.length ? `<div class="sr-list">${shown.map(ticketRowHtml).join("")}</div>`
        : `<div class="sr-empty">${icon("tray", 34)}<b>${heading}</b><p>${words}</p></div>`}
      ${ticketsAll || ticketFilter === "open" ? ""
        : showOlderHtml("tickets", `Show closed requests from before ${fmtDate(sinceDay(TICKETS_RECENT_DAYS))}`,
            `Closed requests with something in the last ${TICKETS_RECENT_DAYS} days are shown.`)}
      <div class="card sr-mine">
        <h2>Your groups</h2>
        ${chips((profile && profile.groups) || [], "mine")}
        <p class="note">Requests aimed at these reach you. Tap to change — this saves straight away.</p>
      </div>
    </div>`;
}

function ticketRowHtml(t) {
  const status = ticketStatus(t), replies = (t.support_ticket_comments || []).length;
  const machine = machineLine(t), fix = solutionOf(t);
  return `<button type="button" class="sr-row cab-card" data-view="request" data-ticket="${esc(t.id)}"
      style="${lit(status.tint)}">
    <span class="sr-top"><span class="cab-tag">${status.label}</span>
      ${replies ? `<span class="sr-count">${icon("chat", 13)}${replies}</span>` : ""}</span>
    <b>${esc(firstLine(t.description))}</b>
    ${machine ? `<span class="sr-machine">${esc(machine)}</span>` : ""}
    ${(t.groups || []).length ? `<span class="sr-for">${esc(groupNames(t.groups))}</span>` : ""}
    ${fix ? `<span class="sr-fix">${icon("checkCircle", 15)}<span>${esc(fix)}</span></span>` : ""}
    <span class="sr-by">${esc(t.created_by_name || "Someone")} · ${esc(ago(t.last_activity_at || t.created_at))}</span>
  </button>`;
}

function requestView() {
  const t = tickets.find(x => x.id === openTicketId);
  if (!t) {
    return hero("Request") + `<div class="sr-empty"><b>This request isn't in the list any more.</b>
      <p><button type="button" class="ghost" data-view="requests">Back to requests</button></p></div>`;
  }
  const status = ticketStatus(t), fix = solutionOf(t);
  const replies = (t.support_ticket_comments || []).slice()
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const canClose = t.created_by === me.id || isAdmin();
  const fact = (label, value) => (value || "").trim()
    ? `<div><dt>${label}</dt><dd>${esc(value.trim())}</dd></div>` : "";
  const facts = fact("Machine or system", t.machine_type) + fact("Brand", t.brand)
    + fact("Model", t.model) + fact("Error codes", t.error_codes);

  return hero(firstLine(t.description) || "Request",
      `${t.created_by_name || "Someone"} · ${ago(t.created_at)}`
      + ((t.groups || []).length ? ` · For ${groupNames(t.groups)}` : ""))
    + `<div class="sr-detail" data-ticket-box="${esc(t.id)}">
      <div class="row sr-status-row">
        <span class="badge ${status.badge}">${status.label}</span>
        <span class="sr-when">Last activity ${esc(ago(t.last_activity_at || t.created_at))}</span>
        ${canClose ? `<span class="sr-acts">${t.status === "closed"
          ? `<button type="button" class="ghost" data-act="edit-solution">${icon("pencil", 15)}Edit solution</button>
             <button type="button" class="ghost" data-act="reopen">Reopen</button>`
          : `<button type="button" class="ghost" data-act="close">${icon("checkCircle", 15)}Mark as closed</button>`}
          </span><span class="msg"></span>` : ""}
      </div>

      ${fix ? `<div class="sr-solution">
        <span class="sr-label">${icon("checkCircle", 15)}Solution</span>
        <p>${esc(fix).replace(/\n/g, "<br>")}</p>
        ${t.closed_by_name ? `<small>Closed by ${esc(t.closed_by_name)}${
          t.closed_at ? ` · ${esc(ago(t.closed_at))}` : ""}</small>` : ""}
      </div>` : ""}

      <div class="card sr-facts">
        ${facts ? `<dl>${facts}</dl>` : ""}
        <dl class="sr-desc"><div><dt>Description</dt>
          <dd>${esc(t.description || "").replace(/\n/g, "<br>")}</dd></div></dl>
      </div>

      <div class="card sr-thread">
        <h2>${replies.length ? `${replies.length} ${replies.length === 1 ? "reply" : "replies"}` : "No replies yet"}</h2>
        ${replies.map(c => `<div class="sr-comment">
          <div class="sr-comment-head"><b>${esc(c.created_by_name || "Someone")}</b>
            <span title="${esc(new Date(c.created_at).toLocaleString())}">${esc(ago(c.created_at))}</span></div>
          <p>${esc(c.body).replace(/\n/g, "<br>")}</p>
        </div>`).join("")}
      </div>

      <div class="card sr-reply">
        <label for="replyText">Add a reply</label>
        <textarea id="replyText" data-reply rows="4"></textarea>
        <div class="row"><button type="button" data-act="reply">Post reply</button><span class="msg"></span></div>
      </div>
    </div>`;
}

function newRequestView() {
  return hero("New Request",
      "Ask about a machine or a system. Only the groups you pick see it, and anyone in them can answer.")
    + `<div class="sr-form" data-new-request>
      <div class="card">
        <label>Who should see this</label>
        ${chips([], "new")}
        <div class="fields">
          <div><label for="nrMachine">Machine or system</label>
            <input id="nrMachine" type="text" data-new="machine_type" placeholder="Tractor, combine, display…"></div>
          <div><label for="nrBrand">Brand</label>
            <input id="nrBrand" type="text" data-new="brand" placeholder="Fendt, Massey…"></div>
          <div><label for="nrModel">Model</label>
            <input id="nrModel" type="text" data-new="model" placeholder="1050 Vario"></div>
          <div><label for="nrCodes">Error codes</label>
            <input id="nrCodes" type="text" data-new="error_codes" placeholder="SPN 3216, FMI 4"></div>
          <div class="wide"><label for="nrDescription">Description</label>
            <textarea id="nrDescription" data-new="description" rows="6"
              placeholder="What's happening, what have you tried, and what did it do?"></textarea></div>
        </div>
        <div class="row">
          <button type="button" data-act="new-ticket">Send request</button>
          <button type="button" class="ghost" data-view="requests">Cancel</button>
          <span class="msg"></span>
        </div>
      </div>
    </div>`;
}

$("view").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-act]");
  if (!button) return;

  const act = button.dataset.act;
  if (!["new-ticket", "reply", "close", "edit-solution", "close-confirm", "close-cancel",
        "reopen"].includes(act)) return;

  const say = (text, bad) => speak(button.closest(".row"), text, bad);
  const box = button.closest("[data-ticket-box]");
  const id = box && box.dataset.ticketBox;

  // Closing asks what fixed it first, and so does correcting the answer.
  if (act === "close" || act === "edit-solution") {
    const open = box.querySelector(".solution-form");
    if (open) return open.querySelector("textarea").focus();
    const ticket = tickets.find(t => t.id === id) || {};
    const editing = act === "edit-solution";
    button.closest(".row").insertAdjacentHTML("afterend", `<div class="card solution-form">
      <label for="solutionText">What fixed it?</label>
      <textarea id="solutionText" data-solution rows="4" maxlength="4000"
        placeholder="The fault, and what fixed it: the part, the setting, the step.">${
        editing ? esc(ticket.solution || "") : ""}</textarea>
      <p class="note">It stays on the closed request for the next person with the same problem.</p>
      <div class="row">
        <button type="button" data-act="close-confirm">${editing ? "Save solution" : "Close request"}</button>
        <button type="button" class="ghost" data-act="close-cancel">Cancel</button>
        <span class="msg"></span>
      </div>
    </div>`);
    box.querySelector("[data-solution]").focus();
    return;
  }
  if (act === "close-cancel") {
    button.closest(".solution-form").remove();
    return;
  }
  if (act === "reopen" && !confirm("Reopen this request?\n\nIt goes back on the open list, and "
      + "its solution is cleared, since it didn't fix it. The replies stay.")) return;

  if (act === "new-ticket") {
    const form = button.closest("[data-new-request]");
    const get = (f) => form.querySelector(`[data-new="${f}"]`).value.trim();
    const picked = [...form.querySelectorAll('[data-chip="new"].on')].map(c => c.dataset.id);

    if (!get("description")) return say("Say what's happening first.", true);
    // A request with no group would go to everybody, which is the thing groups
    // are meant to stop.
    if (!picked.length) return say("Pick at least one group.", true);

    say("Sending…", false);
    // created_by, the name and the location are all filled in by the database.
    const { data, error } = await db.from("support_tickets").insert({
      machine_type: get("machine_type"), brand: get("brand"), model: get("model"),
      error_codes: get("error_codes"), description: get("description"),
      groups: picked
    }).select("id");
    if (error) return say(error.message, true);
    await loadTickets();
    if (data && data[0]) { openTicketId = data[0].id; return showView("request"); }
    ticketFilter = "mine";
    return showView("requests");
  }

  if (act === "reply") {
    const field = box.querySelector("[data-reply]");
    if (!field.value.trim()) return say("Nothing to post.", true);

    say("Posting…", false);
    const { data, error } = await db.from("support_ticket_comments")
      .insert({ ticket_id: id, body: field.value.trim() })
      .select("id");
    if (error) return say(error.message, true);
    // Whoever asked is waiting on an answer.
    if (data && data[0]) notify("support_comment", data[0].id);

  } else if (act === "close-confirm") {
    const answer = (box.querySelector("[data-solution]").value || "").trim();
    if (!answer) return say("Say what fixed it before closing the request.", true);
    say("Saving…", false);
    // The database stamps who closed it, and refuses a blank solution.
    const { data, error } = await db.from("support_tickets")
      .update({ status: "closed", solution: answer })
      .eq("id", id).select();
    if (error) return say(error.message, true);
    if (!data || !data.length) return say("That isn't yours to change.", true);

  } else {
    // Reopening. The database clears the solution.
    const { data, error } = await db.from("support_tickets")
      .update({ status: "open" })
      .eq("id", id).select();
    if (error) return say(error.message, true);
    if (!data || !data.length) return say("That isn't yours to change.", true);
  }

  await loadTickets();
  redraw("request");
});

$("view").addEventListener("click", (event) => {
  const pill = event.target.closest("button[data-ticket-filter]");
  if (!pill) return;
  ticketFilter = pill.dataset.ticketFilter;
  redraw("requests");
});

// ---------------------------------------------------------------- Who to call, on the admin page
//
// Admin → Support Center, in the cab look: the Who to call cards, each with the
// people on it, in the order the Support Center shows them, with arrows to move
// one. A card opens on its own: what it's for, the icon the app shows, and the
// people to call, beside how it looks. One Save writes the card and everyone on it.

// The icons to pick between: the SF Symbol the app shows, a name, and this page's nearest icon.
const WC_ICONS = [
  ["wrench.and.screwdriver.fill", "Tools", "wrench"], ["wrench.fill", "Wrench", "wrench"],
  ["shippingbox.fill", "Parts box", "box"], ["briefcase.fill", "Briefcase", "briefcase"],
  ["lifepreserver.fill", "Life ring", "support"], ["phone.fill", "Phone", "phone"],
  ["headphones", "Headset", "headphones"], ["desktopcomputer", "Computer", "monitor"],
  ["gearshape.fill", "Gear", "settings"], ["person.2.fill", "People", "people"],
  ["bubble.left.and.bubble.right.fill", "Chat", "chat"], ["calendar", "Calendar", "calendar"],
  ["doc.text.fill", "Paperwork", "doc"], ["shield.fill", "Safety", "safety"],
  ["truck.box.fill", "Truck", "fleet"], ["dollarsign.circle.fill", "Money", "tag"],
  ["graduationcap.fill", "Training", "training"]
];
const wcWebIcon = (symbol) => (WC_ICONS.find(([s]) => s === symbol) || [])[2] || "phone";

let wcOpen = null, wcDraft = null, wcStart = "", wcJust = null, wcSaid = null, wcScroll = 0;

// Anything typed — spaces, dashes, brackets, a leading 1 — becomes ten digits,
// so the app can build a tel: link straight from the column.
function normalisePhone(value) {
  return String(value || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
}

const wcCrewOf = (role) => (role.support_people || []).slice()
  .sort((a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name));
const wcSaidHtml = () => wcSaid ? `<p class="msg ${wcSaid.bad ? "error" : "ok"}" role="status">${esc(wcSaid.text)}</p>` : `<p class="msg" role="status"></p>`;

function renderSupport() {
  const box = $("supportAdmin");
  if (!box) return;
  box.innerHTML = `<div class="sx cab-admin scx" style="${lit("teal")}">${wcOpen ? wcEditorHtml() : wcHomeHtml()}</div>`;
  wcSaid = null;
}

function wcHomeHtml() {
  const people = supportRoles.reduce((n, r) => n + (r.support_people || []).length, 0);
  const empty = supportRoles.filter(r => !(r.support_people || []).length).length;
  return `
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">App content · Support Center</span>
        <h2>Who to call</h2>
        <p>The cards under Who to call in the Support Center, in the app and on this page: a kind of help, and the people
          to call or text about it. A change reaches phones the next time someone opens the Support Center.</p>
      </div>
      <button type="button" class="pg-new" data-wc-act="new">${icon("plus", 17)}Add a card</button>
    </section>
    <div class="sx-tiles" style="--n:3">
      ${cabTile("Cards", sxNum(supportRoles.length), "Kinds of help", { colour: "teal" })}
      ${cabTile("People", sxNum(people), "Named on them, to call or text", { colour: "green" })}
      ${cabTile("Nobody yet", sxNum(empty), empty ? `${empty === 1 ? "A card says" : "Cards say"} "No one assigned yet"` : "Every card has someone on it",
        { colour: "amber", hot: empty > 0 })}
    </div>
    ${supportRoles.length ? "" : `<section class="sx-panel" style="${lit("amber")}">
      <header><h3>Start here</h3></header>
      <div class="cab-start"><p class="note">${esc(companyName())} has no Who to call cards yet, so the Support Center leaves
        that part out. Start with the usual three, with nobody on them yet, or add your own.</p>
        <button type="button" data-wc-act="usual">Add Technical, Parts and Sales Support</button></div>
    </section>`}
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>The cards</h3><span>${supportRoles.length}</span></header>
      <div class="cs-flash cab-said" id="wcListMsg">${wcSaidHtml()}</div>
      ${supportRoles.length ? `<div class="cs-list">${supportRoles.map((r, i) => wcRowHtml(r, i, supportRoles.length)).join("")}</div>`
        : `<p class="sx-empty">None yet. <b>Add a card</b> makes one: what it's for, and who to call.</p>`}
    </section>`;
}

function wcRowHtml(r, at, count) {
  const crew = wcCrewOf(r);
  return `<div class="cs-class cab-item${wcJust === r.id ? " cs-just" : ""}" data-wc="${esc(r.id)}">
    <span class="cab-well" aria-hidden="true">${icon(wcWebIcon(r.symbol), 20)}</span>
    <div class="cs-main">
      <div class="cs-head"><b class="cs-title">${esc(r.title)}</b>${crew.length ? "" : `<span class="cab-tag cs-tag-draft">Nobody yet</span>`}</div>
      ${r.subtitle ? `<div class="cs-where-line">${esc(r.subtitle)}</div>` : ""}
      ${crew.length ? `<div class="sc-people">${crew.map(p => `<span><b>${esc(p.name)}</b>${p.title ? ` · ${esc(p.title)}` : ""}
          · <span class="sc-num">${esc(displayPhone(p.phone))}</span></span>`).join("")}</div>`
        : `<div class="cs-facts">The Support Center says "No one assigned yet" until someone's on it.</div>`}
    </div>
    <div class="cs-actions">
      <span class="cab-move">
        <button type="button" class="pdf cab-arrow" data-wc-move="up"${at === 0 ? " disabled" : ""} aria-label="Move ${esc(r.title)} up">&uarr;</button>
        <button type="button" class="pdf cab-arrow" data-wc-move="down"${at === count - 1 ? " disabled" : ""} aria-label="Move ${esc(r.title)} down">&darr;</button>
      </span>
      <button type="button" class="pdf" data-wc-act="edit">Edit</button>
      <button type="button" class="pdf danger" data-wc-act="remove">Remove</button>
    </div>
  </div>`;
}

function wcEditorHtml() {
  const role = wcOpen === "new" ? null : supportRoles.find(r => r.id === wcOpen);
  const d = wcDraft, known = WC_ICONS.some(([s]) => s === d.symbol);
  return `<button type="button" class="cab-back" data-wc-act="cancel">${icon("chevronLeft", 16)}All cards</button>
    <section class="sx-panel cs-form" id="wcEditor" style="${lit(role ? "amber" : "green")}">
      <header><h3>${role ? "Change the card" : "Add a card"}</h3><span>Who to call, in the Support Center</span></header>
      <div class="cab-split">
        <div>
          <h4>The card</h4>
          <div class="fields">
            <div class="wide"><label for="wcTitle">What it's for</label>
              <input id="wcTitle" type="text" data-wc="title" maxlength="60" value="${esc(d.title)}" placeholder="Technical Support"></div>
            <div class="wide"><label for="wcSubtitle">A line under it</label>
              <input id="wcSubtitle" type="text" data-wc="subtitle" maxlength="160" value="${esc(d.subtitle)}"
                placeholder="Stuck on a machine, a diagnostic, or a procedure? Reach out."></div>
          </div>
          <h4>Its icon in the app</h4>
          <div class="sc-icons" role="radiogroup" aria-label="Icon">${WC_ICONS.map(([sym, name, web]) => `<label class="sc-icon">
              <input type="radio" name="wcSymbol" value="${esc(sym)}"${d.symbol === sym ? " checked" : ""}>${icon(web, 18)}${esc(name)}</label>`).join("")}
            <label class="sc-icon"><input type="radio" name="wcSymbol" value=""${known ? "" : " checked"}>${icon("pencil", 18)}Another</label></div>
          <div class="sc-other${known ? " hidden" : ""}" id="wcOther"><label for="wcSymbolOther">An SF Symbol's name</label>
            <input id="wcSymbolOther" type="text" maxlength="80" value="${known ? "" : esc(d.symbol)}" placeholder="lifepreserver.fill">
            <p class="note">Any of Apple's SF Symbols. One a phone doesn't have shows as a life ring.</p></div>
          <h4>Who to call <span class="fx-count" id="wcCount">${esc(wcCountText())}</span></h4>
          <div class="sc-crew" id="wcCrew">${wcCrewHtml()}</div>
          <button type="button" class="pdf" data-wc-act="add-person">${icon("plus", 15)} Add someone</button>
          <p class="note">A mobile is ten digits, however it's typed: the app rings or texts it. The arrows set the order on the card.</p>
        </div>
        <aside class="cab-preview"><h4>How it looks</h4><div id="wcPreview">${wcPreviewHtml()}</div>
          <p class="note">Under Who to call in the Support Center. The app shows the icon you picked.</p></aside>
      </div>
      <div class="row cs-save" id="wcSaveRow">
        <button type="button" data-wc-act="save">${role ? "Save" : "Add the card"}</button>
        <button type="button" class="ghost" data-wc-act="cancel">Cancel</button>
        ${role ? `<button type="button" class="ghost danger" data-wc-act="remove">Remove the card</button>` : ""}
        <span class="msg" role="status"></span>
      </div>
    </section>`;
}

function wcCountText() {
  const n = wcDraft.crew.filter(p => p.name.trim()).length;
  return n ? plural(n, "person", "people") : "nobody yet";
}

function wcCrewHtml() {
  const crew = wcDraft.crew;
  if (!crew.length) return `<p class="sx-empty">Nobody yet. <b>Add someone</b> puts the first name on the card.</p>`;
  return crew.map((p, i) => `<div class="sc-crew-row" data-wc-i="${i}">
    <div><label for="wcName${i}">Name</label>
      <input id="wcName${i}" type="text" data-wc-p="name" maxlength="80" value="${esc(p.name)}" placeholder="Jordan Fields"></div>
    <div><label for="wcJob${i}">Job title (optional)</label>
      <input id="wcJob${i}" type="text" data-wc-p="title" maxlength="80" value="${esc(p.title)}" placeholder="Service Manager, Twin Falls"></div>
    <div><label for="wcPhone${i}">Mobile</label>
      <input id="wcPhone${i}" type="tel" data-wc-p="phone" maxlength="20" value="${esc(p.phone)}" placeholder="208 555 0100"></div>
    <span class="cab-move">
      <button type="button" class="pdf cab-arrow" data-wc-person-move="up"${i === 0 ? " disabled" : ""} aria-label="Move ${esc(p.name || "this person")} up">&uarr;</button>
      <button type="button" class="pdf cab-arrow" data-wc-person-move="down"${i === crew.length - 1 ? " disabled" : ""} aria-label="Move ${esc(p.name || "this person")} down">&darr;</button>
      <button type="button" class="pdf danger cab-arrow" data-wc-act="drop-person" aria-label="Take ${esc(p.name || "this person")} off the card">&times;</button>
    </span>
  </div>`).join("");
}

// The card as the Support Center will draw it, with what's typed now.
function wcPreviewHtml() {
  const d = wcDraft;
  return roleCardHtml({ title: d.title.trim() || "What it's for", subtitle: d.subtitle.trim(), symbol: d.symbol,
    support_people: d.crew.filter(p => p.name.trim()).map((p, i) => ({ name: p.name.trim(), title: p.title.trim(),
      phone: normalisePhone(p.phone), sort_order: i })) });
}

function wcRedrawPreview() {
  if ($("wcPreview")) $("wcPreview").innerHTML = wcPreviewHtml();
  if ($("wcCount")) $("wcCount").textContent = wcCountText();
}

function wcRedrawCrew(focus) {
  $("wcCrew").innerHTML = wcCrewHtml();
  wcRedrawPreview();
  if (focus) { const box = $(focus); if (box) box.focus(); }
}

function wcOpenEditor(id) {
  const role = id === "new" ? null : supportRoles.find(r => r.id === id);
  wcScroll = window.scrollY;
  wcOpen = id;
  wcDraft = { title: role ? role.title : "", subtitle: role ? role.subtitle || "" : "", symbol: role ? role.symbol || "" : "lifepreserver.fill",
    crew: role ? wcCrewOf(role).map(p => ({ id: p.id, name: p.name, title: p.title || "", phone: displayPhone(p.phone) })) : [] };
  wcStart = JSON.stringify(wcDraft);
  renderSupport();
  window.scrollTo(0, 0);
  if (!role) $("wcTitle").focus();
}

// Back to the list, the card lit and what happened said above it.
function wcBack(id, text, bad) {
  wcOpen = null;
  wcDraft = null;
  wcJust = id || null;
  wcSaid = text ? { text, bad: !!bad } : null;
  renderSupport();
  const row = id && document.querySelector(`#supportAdmin [data-wc="${CSS.escape(id)}"]`);
  if (row) row.scrollIntoView({ block: "center" }); else window.scrollTo(0, wcScroll);
  setTimeout(() => { wcJust = null; }, 2500);
}

const wcRefused = (error, what) => error ? error.message : `${what}: this account can't change the Support Center.`;

// One Save: the card, then everyone on it — taken off, changed or added.
async function wcSave(button) {
  const say = (text, bad) => speak($("wcSaveRow"), text, bad);
  const role = wcOpen === "new" ? null : supportRoles.find(r => r.id === wcOpen);
  const d = wcDraft, title = d.title.trim(), subtitle = d.subtitle.trim();
  const symbol = d.symbol.trim() || "lifepreserver.fill";
  document.querySelectorAll("#wcCrew .sc-crew-row.bad").forEach(row => row.classList.remove("bad"));
  if (!title) { $("wcTitle").focus(); return say("Say what the card is for.", true); }
  const crew = [];
  for (const [i, p] of d.crew.entries()) {
    const name = p.name.trim(), job = p.title.trim(), phone = normalisePhone(p.phone);
    if (!name && !job && !phone) continue;
    const bad = (field, text) => {
      const row = document.querySelector(`#wcCrew [data-wc-i="${i}"]`);
      if (row) { row.classList.add("bad"); row.querySelector(`[data-wc-p="${field}"]`).focus(); }
      say(text, true);
    };
    if (!name) return bad("name", "Everyone on the card needs a name.");
    if (phone.length !== 10) return bad("phone", `${name}'s mobile needs 10 digits.`);
    crew.push({ id: p.id || null, name, title: job || null, phone, sort_order: (crew.length + 1) * 10 });
  }
  button.disabled = true;
  say("Saving…", false);
  let id = role ? role.id : newRoleId(title);
  const card = role
    ? await db.from("support_roles").update({ title, subtitle, symbol }).eq("id", id).select("id")
    : await db.from("support_roles").insert({ id, title, subtitle, symbol, sort_order: nextRoleOrder() }).select("id");
  if (card.error || !(card.data || []).length) { button.disabled = false; return say(wcRefused(card.error, "Not saved"), true); }
  id = card.data[0].id;
  const before = role ? role.support_people || [] : [];
  const changed = (c) => { const was = before.find(p => p.id === c.id);
    return !was || was.name !== c.name || (was.title || null) !== c.title || was.phone !== c.phone || was.sort_order !== c.sort_order; };
  const results = await Promise.all([
    ...before.filter(p => !crew.some(c => c.id === p.id)).map(p => db.from("support_people").delete().eq("id", p.id).select("id")),
    ...crew.filter(c => c.id && changed(c)).map(c => db.from("support_people")
      .update({ name: c.name, title: c.title, phone: c.phone, sort_order: c.sort_order }).eq("id", c.id).select("id")),
    ...crew.filter(c => !c.id).map(c => db.from("support_people")
      .insert({ role_id: id, name: c.name, title: c.title, phone: c.phone, sort_order: c.sort_order }).select("id"))
  ]);
  const failed = results.find(r => r.error || !(r.data || []).length);
  await loadAll();
  if (failed) return wcBack(id, `${title} is saved, but not everyone on it: ${wcRefused(failed.error, "refused")}. Edit it to try again.`, true);
  wcBack(id, role ? `Saved ${title}. Phones show it the next time someone opens the Support Center.`
    : `Added ${title} to Who to call.${crew.length ? "" : " It says \"No one assigned yet\" until someone's on it."}`);
}

// A new card's id: its title as a slug, and a stamp, since ids were one list
// for every company until step 3's last part.
const newRoleId = (title) =>
  `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "card"}-${Date.now().toString(36)}`;
const nextRoleOrder = () => Math.max(0, ...supportRoles.map(r => r.sort_order || 0)) + 10;

// The three Agri-Service started with, with nobody in them yet.
async function addUsualRoles(button) {
  button.disabled = true;
  const start = nextRoleOrder();
  const rows = [
    ["Technical Support", "Stuck on a machine, a diagnostic, or a procedure? Reach out.", "wrench.and.screwdriver.fill"],
    ["Parts Support", "Part numbers, availability, and chasing an order.", "shippingbox.fill"],
    ["Sales Support", "Quotes, machine availability, and customer questions.", "briefcase.fill"],
  ].map(([title, subtitle, symbol], i) => ({ id: newRoleId(title), title, subtitle, symbol, sort_order: start + i * 10 }));
  const { data, error } = await db.from("support_roles").insert(rows).select("id");
  if (error || !(data || []).length) { button.disabled = false; return wcBack(null, wcRefused(error, "Nothing added"), true); }
  await loadAll();
  wcBack(null, "Added Technical, Parts and Sales Support, with nobody on them yet. Edit each to add the people to call.");
}

async function wcRemove(role) {
  if (!role || !confirm(`Remove the ${role.title} card, and everyone on it, from the Support Center? This can't be undone.`)) return;
  const { data, error } = await db.from("support_roles").delete().eq("id", role.id).select("id");
  if (error || !(data || []).length) {
    const text = wcRefused(error, "Not removed");
    return wcOpen ? speak($("wcSaveRow"), text, true) : wcBack(role.id, text, true);
  }
  await loadAll();
  wcBack(null, `Removed ${role.title} from the Support Center.`);
}

// Moves a card past its neighbour, numbering them all again so two that share a number still move.
async function wcMove(role, way) {
  const order = supportRoles.slice(), i = order.indexOf(role), j = i + (way === "up" ? -1 : 1);
  if (!order[j]) return;
  [order[i], order[j]] = [order[j], order[i]];
  const moves = order.map((r, k) => ({ r, n: (k + 1) * 10 })).filter(({ r, n }) => r.sort_order !== n);
  const results = await Promise.all(moves.map(({ r, n }) => db.from("support_roles").update({ sort_order: n }).eq("id", r.id).select("id")));
  const failed = results.find(res => res.error || !(res.data || []).length);
  await loadAll();
  wcBack(role.id, failed ? wcRefused(failed.error, "Not moved") : null, !!failed);
}

$("admin").addEventListener("click", (event) => {
  const t = event.target;
  if (!t.closest || !t.closest("#supportAdmin")) return;
  const move = t.closest("[data-wc-move]"), personMove = t.closest("[data-wc-person-move]");
  const button = move || personMove || t.closest("[data-wc-act]");
  if (!button || button.disabled) return;
  const card = button.closest("[data-wc]");
  const role = supportRoles.find(r => r.id === (card ? card.dataset.wc : wcOpen));
  const row = button.closest("[data-wc-i]"), i = row ? Number(row.dataset.wcI) : -1;
  if (move) { button.disabled = true; return wcMove(role, move.dataset.wcMove); }
  if (personMove) {
    const j = i + (personMove.dataset.wcPersonMove === "up" ? -1 : 1), crew = wcDraft.crew;
    [crew[i], crew[j]] = [crew[j], crew[i]];
    return wcRedrawCrew(`wcName${j}`);
  }
  switch (button.dataset.wcAct) {
    case "new": return wcOpenEditor("new");
    case "edit": return wcOpenEditor(role.id);
    case "remove": return wcRemove(role);
    case "usual": return addUsualRoles(button);
    case "add-person":
      wcDraft.crew.push({ id: null, name: "", title: "", phone: "" });
      return wcRedrawCrew(`wcName${wcDraft.crew.length - 1}`);
    case "drop-person":
      wcDraft.crew.splice(i, 1);
      return wcRedrawCrew();
    case "save": return wcSave(button);
    case "cancel":
      if (JSON.stringify(wcDraft) !== wcStart && !confirm("Leave without saving? What you've changed here will be lost.")) return;
      return wcBack(wcOpen === "new" ? null : wcOpen, null);
  }
});

$("admin").addEventListener("input", (event) => {
  const t = event.target;
  if (!wcDraft || !t.closest || !t.closest("#wcEditor")) return;
  if (t.dataset.wc) wcDraft[t.dataset.wc] = t.value;
  else if (t.dataset.wcP) wcDraft.crew[Number(t.closest("[data-wc-i]").dataset.wcI)][t.dataset.wcP] = t.value;
  else if (t.id === "wcSymbolOther") wcDraft.symbol = t.value.trim();
  wcRedrawPreview();
});

$("admin").addEventListener("change", (event) => {
  const t = event.target;
  if (!wcDraft || t.name !== "wcSymbol") return;
  $("wcOther").classList.toggle("hidden", t.value !== "");
  wcDraft.symbol = t.value || $("wcSymbolOther").value.trim();
  if (!t.value) $("wcSymbolOther").focus();
  wcRedrawPreview();
});

HOW_IT_WORKS.support = () => [
  ["A card", [
    "One kind of help, like Parts Support, and the people to call about it. They're under Who to call in the Support Center, in the order here. The arrows move one.",
    "A card with nobody on it still shows, saying \"No one assigned yet\"."]],
  ["The people", [
    "Each has a <b>Call</b> and a <b>Text</b> button, with their job title under their name. Type a mobile number any way you like, as long as it's ten digits.",
    "They're typed here, not taken from the People list, so a card doesn't change by itself when someone leaves. Look it over when people move."]],
  ["Icons", [
    "The app shows the icon you pick. This page shows the nearest it has."]],
  ["When it changes", [
    "Phones pick it up the next time someone opens the Support Center. There's no app update to wait for."]],
  ["The rest of the Support Center", [
    companyHas("support_requests") && `<b>Support requests</b> go to the groups on ${cabGoto("org", "Groups &amp; Locations")}.`,
    `<b>IT tickets</b> go to the address on ${cabGoto("company", "Company")}.`,
    `${companyHas("special_tools") ? `${cabGoto("tools", "Special Tools")} and ` : ""}${cabGoto("manuals", "Operator's Manuals")} ${companyHas("special_tools") ? "have pages" : "has a page"} of their own.`]]
];
