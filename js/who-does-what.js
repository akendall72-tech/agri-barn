// Who Does What
//
// What people ask about and who to ask: the page everyone searches, and
// Admin → Who Does What, where an owner keeps it. A topic has one or two people
// or shared mailboxes, which is what the app shows. There, in the cab look, the
// list is in the order everyone sees it, with a search and arrows to move one;
// a topic opens on its own beside how the app shows it. People are picked from
// the People list, and a mailbox or anyone outside the company is typed. The
// list was once only ever a spreadsheet: a whole sheet can still replace it, at
// the foot of the page, after asking.

// ---- the page everyone searches --------------------------------------------------------

function directoryView() {
  const head = hero("Who Does What", "Who to call for what, company-wide.");
  if (!directory.length) return head + comingSoon("Nobody's on the list yet.");

  const contact = (name, phone) => {
    const n = (name || "").trim(), p = (phone || "").trim();
    if (!n && !p) return `<span class="note">—</span>`;
    const email = n.includes("@") ? n : (p.includes("@") ? p : "");
    const digits = p.replace(/\D/g, "");
    return `<b>${esc(n)}</b>${email ? `<br><a href="mailto:${esc(email)}">Email</a>`
      : digits ? `<br><a href="tel:${esc(digits)}">${esc(p)}</a>` : ""}`;
  };

  return head + `<div class="card">
    <div class="row" style="margin-bottom:14px">
      <input class="search" id="dirSearch" placeholder="Search a topic or name…">
      <span class="note" id="dirCount">${directory.length} topics</span>
    </div>
    <div style="overflow-x:auto"><table id="dirTable">
      <thead><tr><th>Topic</th><th>Contact</th><th>Also</th></tr></thead>
      <tbody>${directory.map(d => `<tr data-dir="${esc(`${d.topic} ${d.contact1 || ""} ${d.contact2 || ""}`.toLowerCase())}">
        <td><b>${esc(d.topic)}</b></td>
        <td>${contact(d.contact1, d.phone1)}</td>
        <td>${contact(d.contact2, d.phone2)}</td></tr>`).join("")}</tbody>
    </table></div></div>`;
}

$("view").addEventListener("input", (event) => {
  if (event.target.id !== "dirSearch") return;
  const q = event.target.value.trim().toLowerCase();
  let shown = 0;
  document.querySelectorAll("#dirTable tbody tr").forEach(tr => {
    const show = !q || tr.dataset.dir.includes(q);
    tr.hidden = !show;
    if (show) shown++;
  });
  $("dirCount").textContent = `${shown} of ${directory.length} topics`;
});

// ---- the admin page --------------------------------------------------------------------

let wdOpen = null, wdDraft = null, wdStart = "", wdJust = null, wdSaid = null, wdScroll = 0;
let wdQuery = "", wdFilter = "all", wdBusy = false;

// The one or two a topic has. A mailbox is a contact whose name is an address,
// and ten digits are a number the app can ring: its own rules.
const wdContacts = (d) => [[d.contact1, d.phone1], [d.contact2, d.phone2]]
  .map(([name, phone]) => ({ name: (name || "").trim(), phone: (phone || "").trim() })).filter(c => c.name || c.phone);
const wdMailbox = (c) => c.name.includes("@");
const wdTen = (phone) => { const d = normalisePhone(phone); return d.length === 10 ? d : ""; };
const wdReached = (c) => wdMailbox(c) || !!wdTen(c.phone);
// However it's typed, ten digits are kept one way. An extension is kept as it is.
const wdPhone = (phone) => { const d = wdTen(phone); return d ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : String(phone || "").trim(); };
const wdNameKey = (name) => tsNameKey(name, "");
const wdWorking = (e) => e.here && !e.left_off_at;

// Names of people who've left. A name is all a contact is, so it's only said
// of one nobody here now has.
function wdLeavers() {
  const keys = (rows) => rows.map(e => wdNameKey(plName(e))).filter(Boolean);
  const here = new Set(keys(plRows.filter(wdWorking)));
  return new Set(keys(plRows.filter(e => !e.here && !e.left_off_at)).filter(k => !here.has(k)));
}
const wdLeft = (d, leavers) => wdContacts(d).filter(c => !wdMailbox(c) && leavers.has(wdNameKey(c.name)));

const wdSaidHtml = () => wdSaid ? `<p class="msg ${wdSaid.bad ? "error" : "ok"}" role="status">${esc(wdSaid.text)}</p>` : `<p class="msg" role="status"></p>`;

function renderDirectory() {
  const box = $("directoryAdmin");
  if (!box) return;
  box.innerHTML = `<div class="sx cab-admin scx wdx" style="${lit("teal")}">${wdOpen ? wdEditorHtml() : wdHomeHtml()}</div>`;
  wdSaid = null;
}

function wdShown() {
  const q = wdQuery.trim().toLowerCase(), leavers = wdLeavers();
  return directory.filter(d => {
    if (wdFilter === "left" && !wdLeft(d, leavers).length) return false;
    if (wdFilter === "name" && wdContacts(d).some(wdReached)) return false;
    return !q || `${d.topic} ${wdContacts(d).map(c => `${c.name} ${c.phone}`).join(" ")}`.toLowerCase().includes(q);
  });
}

function wdHomeHtml() {
  const leavers = wdLeavers();
  const left = directory.filter(d => wdLeft(d, leavers).length).length;
  const nameOnly = directory.filter(d => !wdContacts(d).some(wdReached)).length;
  const tile = (id, label, n, sub, colour, hot) =>
    cabTile(label, sxNum(n), sub, { colour, data: `data-wd-filter="${id}"`, on: wdFilter === id, hot });
  return `
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">App content · Who Does What</span>
        <h2>Who to ask</h2>
        <p>What people ask about, and who to call or email about it. Everyone at ${esc(companyName())} can search it, in the app
          and on this page. A change reaches phones the next time someone opens it.</p>
      </div>
      <button type="button" class="pg-new" data-wd-act="new">${icon("plus", 17)}Add to the list</button>
    </section>
    ${directory.length ? `<div class="sx-tiles" style="--n:3">
      ${tile("all", "Topics", directory.length, "Everything on the list", "teal")}
      ${tile("name", "Just a name", nameOnly, nameOnly ? "No number or email to tap" : "Every one can be called or emailed", "slate")}
      ${tile("left", "Has left", left, left ? "Pick someone else for these" : "Nobody on it has left", left ? "amber" : "green", left > 0)}
    </div>` : ""}
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>${wdFilter === "left" ? "Someone who's left" : wdFilter === "name" ? "Just a name" : "The list"}</h3><span id="wdCount">${wdCountText(wdShown().length)}</span>
        <input type="search" id="wdSearch" class="cab-search" placeholder="Search a topic, name or number" aria-label="Search Who Does What" value="${esc(wdQuery)}"></header>
      <div class="cs-flash cab-said" id="wdListMsg">${wdSaidHtml()}</div>
      <div id="wdRows">${wdRowsHtml()}</div>
    </section>
    ${wdSheetHtml()}`;
}

function wdRowsHtml() {
  const rows = wdShown(), leavers = wdLeavers();
  // Moving past one that isn't shown would look like nothing happened.
  const whole = rows.length === directory.length;
  if (!directory.length) return `<p class="sx-empty">Nobody yet. <b>Add to the list</b> puts the first topic on it. To start with a lot at once, use a spreadsheet, below.</p>`;
  if (!rows.length) return `<p class="sx-empty">${wdQuery.trim() ? `Nothing matches “${esc(wdQuery.trim())}”.` : "None."}</p>`;
  return `<div class="cs-list">${rows.map((d, i) => wdRowHtml(d, whole ? i : -1, rows.length, leavers)).join("")}</div>`;
}

function wdRowHtml(d, at, count, leavers) {
  const who = wdContacts(d), gone = wdLeft(d, leavers);
  return `<div class="cs-class cab-item${wdJust === d.id ? " cs-just" : ""}" data-wd="${esc(d.id)}">
    <span class="cab-well" aria-hidden="true">${icon(who.some(c => wdTen(c.phone)) ? "phone" : who.some(wdMailbox) ? "mail" : "people", 20)}</span>
    <div class="cs-main">
      <div class="cs-head"><b class="cs-title">${esc(d.topic)}</b>${gone.length ? `<span class="cab-tag cs-tag-draft">Has left</span>` : ""}</div>
      ${who.length ? `<div class="sc-people">${who.map(c => `<span><b>${esc(c.name || "No name")}</b>${
          c.phone ? ` · <span class="sc-num">${esc(wdTen(c.phone) ? displayPhone(wdTen(c.phone)) : c.phone)}</span>` : ""}${who.length > 1 && gone.some(g => g.name === c.name) ? " · has left" : ""}</span>`).join("")}</div>`
        : `<div class="cs-facts">Nobody to ask yet.</div>`}
    </div>
    <div class="cs-actions">
      ${at < 0 ? "" : `<span class="cab-move">
        <button type="button" class="pdf cab-arrow" data-wd-move="up"${at === 0 ? " disabled" : ""} aria-label="Move ${esc(d.topic)} up">&uarr;</button>
        <button type="button" class="pdf cab-arrow" data-wd-move="down"${at === count - 1 ? " disabled" : ""} aria-label="Move ${esc(d.topic)} down">&darr;</button>
      </span>`}
      <button type="button" class="pdf" data-wd-act="edit">Edit</button>
      <button type="button" class="pdf danger" data-wd-act="remove">Remove</button>
    </div>
  </div>`;
}

function wdRedrawRows() {
  const shown = wdShown().length;
  $("wdRows").innerHTML = wdRowsHtml();
  $("wdCount").textContent = wdCountText(shown);
}
const wdCountText = (shown) => shown === directory.length ? String(directory.length) : `${shown} of ${directory.length}`;

// ---- one topic, on its own ---------------------------------------------------------------

function wdEditorHtml() {
  const row = wdOpen === "new" ? null : directory.find(d => d.id === wdOpen);
  const others = directory.filter(d => d.id !== wdOpen);
  return `<button type="button" class="cab-back" data-wd-act="cancel">${icon("chevronLeft", 16)}The whole list</button>
    <section class="sx-panel cs-form" id="wdEditor" style="${lit(row ? "amber" : "green")}">
      <header><h3>${row ? "Change it" : "Add to the list"}</h3><span>Who Does What</span></header>
      <div class="cab-said">${wdSaidHtml()}</div>
      <div class="cab-split">
        <div>
          <h4>What people ask about</h4>
          <label for="wdTopic">Topic</label>
          <input id="wdTopic" type="text" maxlength="120" value="${esc(wdDraft.topic)}" placeholder="Gas cards and PINs" autocomplete="off">
          <h4>Who to ask</h4>
          <div class="sc-crew" id="wdCrew">${wdCrewHtml()}</div>
          <button type="button" class="pdf" id="wdMore" data-wd-act="add-person" ${wdDraft.crew.length > 1 ? "hidden" : ""}>${icon("plus", 15)} Add a second person</button>
          <p class="note">Pick someone from the People list. For a shared mailbox, or someone outside the company, type it and leave it typed.</p>
          <h4>Where it goes</h4>
          <label for="wdAfter">On the list</label>
          <select id="wdAfter"><option value="top"${wdDraft.after === "top" ? " selected" : ""}>At the top</option>
            ${others.map((d, i) => `<option value="${esc(d.id)}"${wdDraft.after === d.id ? " selected" : ""}>${
              i === others.length - 1 ? "At the end, after" : "After"} ${esc(d.topic)}</option>`).join("")}</select>
        </div>
        <aside class="cab-preview"><h4>In the app</h4><div id="wdPreview">${wdPreviewHtml()}</div></aside>
      </div>
      <div class="row cs-save" id="wdSaveRow">
        <button type="button" data-wd-act="save">${row ? "Save" : "Add it"}</button>
        ${row ? "" : `<button type="button" class="ghost" data-wd-act="save-more">Add it, then another</button>`}
        <button type="button" class="ghost" data-wd-act="cancel">Cancel</button>
        ${row ? `<button type="button" class="ghost danger" data-wd-act="remove">Remove it</button>` : ""}
        <span class="msg" role="status"></span>
      </div>
    </section>`;
}

// A number this person already has here: on another topic, a Who to call card or an on-boarding item.
function wdKnownPhone(e) {
  const key = wdNameKey(plName(e));
  const found = [...directory.flatMap(wdContacts), ...supportRoles.flatMap(r => r.support_people || [])]
    .find(c => wdNameKey(c.name) === key && wdTen(c.phone))
    || obItems.filter(x => x.contact_id === e.id).map(x => ({ phone: x.contact_phone })).find(c => wdTen(c.phone));
  return found ? wdPhone(found.phone) : "";
}

function wdCrewHtml() {
  const crew = wdDraft.crew;
  return crew.map((c, i) => `<div class="sc-crew-row wd-who" data-wd-i="${i}">
    <div><label for="wdWho${i}Find">Name or shared mailbox</label>${peoplePickerHtml(`wdWho${i}`, {
      value: c.person, typed: c.person ? "" : c.name, free: "It's kept as you typed it.", placeholder: "Search the People list, or type a mailbox",
      people: () => plRows.filter(wdWorking),
      top: () => { const uses = (e) => directory.filter(d => wdContacts(d).some(x => wdNameKey(x.name) === wdNameKey(plName(e)))).length;
        return { label: "On the list already", rows: plRows.filter(e => uses(e)).sort((x, y) => uses(y) - uses(x)), note: (e) => plural(uses(e), "topic") }; },
      // Their number, if it's here already. One person's never stays with the next.
      onPick: (e, before) => { const box = $(`wdPhone${i}`); if (before || !box.value.trim()) box.value = e ? wdKnownPhone(e) : ""; wdSync(); }
    })}</div>
    <div><label for="wdPhone${i}">Phone (optional)</label>
      <input id="wdPhone${i}" type="tel" maxlength="40" value="${esc(c.phone)}" placeholder="208 555 0100" autocomplete="off"></div>
    ${crew.length < 2 ? "" : `<span class="cab-move">
      <button type="button" class="pdf cab-arrow" data-wd-act="swap" aria-label="Swap the two">&#8645;</button>
      <button type="button" class="pdf danger cab-arrow" data-wd-act="drop-person" aria-label="Take ${esc(c.name || "this person")} off">&times;</button>
    </span>`}
  </div>`).join("");
}

// What's in the form now, into the draft. A name is whoever's picked, or what's typed.
function wdSync() {
  if (!wdDraft || !$("wdEditor")) return;
  wdDraft.topic = $("wdTopic").value;
  wdDraft.after = $("wdAfter").value;
  wdDraft.crew = wdDraft.crew.map((_, i) => {
    const p = pkPickers[`wdWho${i}`], typed = p.typed.trim(), who = !typed && p.value ? pkPerson(p) : null;
    return { person: who ? who.id : "", name: who ? plName(who) : typed, phone: $(`wdPhone${i}`).value };
  });
  $("wdPreview").innerHTML = wdPreviewHtml();
}

// The card as the app draws it, with what's typed now, and what each can be tapped for.
function wdPreviewHtml() {
  const crew = wdDraft.crew.map(c => ({ name: c.name.trim(), phone: c.phone.trim(), typed: !c.person })).filter(c => c.name || c.phone);
  const does = (c) => [wdTen(c.phone) && "a call button", wdMailbox(c) && "an email button"].filter(Boolean).join(" and ");
  return `<div class="wd-card"><b>${esc(wdDraft.topic.trim() || "What people ask about")}</b>
      ${(crew.length ? crew : [{ name: "Who to ask", phone: "" }]).map(c => `<div><span>${esc(c.name || "Who to ask")}${
        c.phone ? `<small>${esc(wdTen(c.phone) ? displayPhone(wdTen(c.phone)) : c.phone)}</small>` : ""}</span>
        ${wdTen(c.phone) ? `<i>${icon("phone", 16)}</i>` : ""}${wdMailbox(c) ? `<i>${icon("mail", 16)}</i>` : ""}</div>`).join("")}</div>
    ${crew.filter(c => c.name).map(c => `<p class="note"><b>${esc(c.name)}</b> ${does(c) ? `gets ${does(c)}.`
      : c.phone ? "is shown with that to read, and nothing to tap: a call button needs ten digits." : "is just a name, with nothing to tap. Add a number to make them easy to reach."}${
      c.typed && !wdMailbox(c) ? " Typed, not picked from the People list." : ""}</p>`).join("")}`;
}

function wdOpenEditor(id, after) {
  const row = id === "new" ? null : directory.find(d => d.id === id), at = directory.indexOf(row);
  if (!wdOpen) wdScroll = window.scrollY;
  wdOpen = id;
  // Someone typed as they're named on the People list shows as them, if only one person is.
  const person = (name) => { const same = name && !name.includes("@") ? plRows.filter(e => wdWorking(e) && wdNameKey(plName(e)) === wdNameKey(name)) : []; return same.length === 1 ? same[0].id : ""; };
  const crew = row ? wdContacts(row).map(c => ({ person: person(c.name), name: c.name, phone: wdPhone(c.phone) })) : [];
  wdDraft = { topic: row ? row.topic : "", crew: crew.length ? crew : [{ person: "", name: "", phone: "" }],
    after: after || (row ? (at > 0 ? directory[at - 1].id : "top") : directory.length ? directory[directory.length - 1].id : "top") };
  renderDirectory();
  wdSync();
  wdStart = JSON.stringify(wdDraft);
  window.scrollTo(0, 0);
  if (!row) $("wdTopic").focus();
}

// Back to the list, the topic lit and what happened said above it.
function wdBack(id, text, bad) {
  wdOpen = null; wdDraft = null;
  wdJust = id || null;
  wdSaid = text ? { text, bad: !!bad } : null;
  renderDirectory();
  const row = id && document.querySelector(`#directoryAdmin [data-wd="${CSS.escape(id)}"]`);
  if (row) row.scrollIntoView({ block: "center" }); else window.scrollTo(0, wdScroll);
  setTimeout(() => { wdJust = null; }, 2500);
}

async function wdReload() {
  const { data, error } = await db.from("directory_entries").select("*").order("sort_order").order("id");
  if (!error) directory = data || [];
}

const wdRefused = (error, what) => error ? error.message : `${what}: only an owner can change Who Does What.`;

// The number that puts a topic after another, or at the top; and, with no
// number free between two, every one that has to make room.
function wdPlace(id, after) {
  const rest = directory.filter(d => d.id !== id);
  const found = rest.findIndex(d => d.id === after), at = after === "top" ? 0 : found < 0 ? rest.length : found + 1;
  const before = rest[at - 1], next = rest[at];
  if (!before && !next) return { n: 10, moves: [] };
  if (!before) return { n: next.sort_order - 10, moves: [] };
  if (!next) return { n: before.sort_order + 10, moves: [] };
  if (next.sort_order - before.sort_order > 1) return { n: Math.floor((before.sort_order + next.sort_order) / 2), moves: [] };
  return { n: (at + 1) * 10, moves: rest.map((d, i) => ({ d, n: (i < at ? i + 1 : i + 2) * 10 })).filter(({ d, n }) => d.sort_order !== n) };
}
const wdMakeRoom = async (moves) => (await Promise.all(moves.map(({ d, n }) => db.from("directory_entries").update({ sort_order: n }).eq("id", d.id).select("id"))))
  .find(r => r.error || !(r.data || []).length);

async function wdSave(more) {
  wdSync();
  const say = (text, bad) => speak($("wdSaveRow"), text, bad);
  const row = wdOpen === "new" ? null : directory.find(d => d.id === wdOpen);
  const topic = wdDraft.topic.trim().replace(/\s+/g, " ");
  document.querySelectorAll("#wdCrew .bad").forEach(x => x.classList.remove("bad"));
  if (!topic) { $("wdTopic").focus(); return say("Say what people ask about.", true); }
  const same = directory.find(d => d !== row && d.topic.trim().toLowerCase() === topic.toLowerCase());
  if (same) { $("wdTopic").focus(); return say(`${same.topic} is on the list already. Edit that one, or word this one differently.`, true); }
  const crew = [];
  for (const [i, c] of wdDraft.crew.entries()) {
    const name = c.name.trim(), phone = wdPhone(c.phone), digits = normalisePhone(phone);
    if (!name && !phone) continue;
    const bad = (box, text) => { document.querySelector(`#wdCrew [data-wd-i="${i}"]`).classList.add("bad"); if ($(box)) $(box).focus(); say(text, true); };
    if (!name) return bad(`wdWho${i}Find`, `Say whose number ${phone} is.`);
    if (name.includes("@") && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(name)) return bad(`wdWho${i}Find`, `“${name}” isn't an email address.`);
    // "Ext. 214" is fine to read. Six to nine digits, or too many, is a number typed wrong.
    if (phone && digits.length !== 10 && digits.length > 5 && !/x|ext/i.test(phone)) return bad(`wdPhone${i}`, `${name}'s number needs ten digits. It has ${digits.length}.`);
    const who = (x) => x.includes("@") ? x.toLowerCase() : wdNameKey(x);
    if (crew.some(x => who(x.name) === who(name))) return bad(`wdWho${i}Find`, `${name} is on this one twice.`);
    crew.push({ name, phone });
  }
  if (!crew.length) { if ($("wdWho0Find")) $("wdWho0Find").focus(); return say("Say who to ask: pick someone, or type a shared mailbox.", true); }

  const buttons = [...document.querySelectorAll("#wdSaveRow button")];
  buttons.forEach(b => { b.disabled = true; });
  say("Saving…", false);
  const [a, b] = crew, at = row ? directory.indexOf(row) : -1;
  const values = { topic, contact1: a.name, phone1: a.phone || null, contact2: b ? b.name : null, phone2: b && b.phone || null };
  const stays = row && wdDraft.after === (at > 0 ? directory[at - 1].id : "top");
  const place = stays ? { moves: [] } : wdPlace(row && row.id, wdDraft.after);
  if (!stays) values.sort_order = place.n;
  const { data, error } = row
    ? await db.from("directory_entries").update(values).eq("id", row.id).select("id")
    : await db.from("directory_entries").insert(values).select("id");
  if (error || !(data || []).length) { buttons.forEach(x => { x.disabled = false; }); return say(wdRefused(error, "Not saved"), true); }
  const id = data[0].id, stuck = await wdMakeRoom(place.moves);
  await wdReload();
  const did = `${topic} is ${row ? "saved" : "on the list"}.${stuck ? " It may not be in the right place: move it with the arrows." : ""}`;
  // It may not match what was being looked at, and it's the one to show.
  wdQuery = ""; wdFilter = "all";
  if (!more) return wdBack(id, did, !!stuck);
  wdSaid = { text: did, bad: !!stuck };
  wdOpenEditor("new", id);
}

async function wdRemove(row) {
  if (!row || !confirm(`Remove ${row.topic} from Who Does What? This can't be undone.`)) return;
  const { data, error } = await db.from("directory_entries").delete().eq("id", row.id).select("id");
  if (error || !(data || []).length) {
    const text = wdRefused(error, "Not removed");
    return wdOpen ? speak($("wdSaveRow"), text, true) : wdBack(row.id, text, true);
  }
  await wdReload();
  wdBack(null, `${row.topic} is off the list.`);
}

async function wdMove(row, way) {
  const i = directory.indexOf(row), j = i + (way === "up" ? -1 : 1);
  if (!directory[j]) return;
  const place = wdPlace(row.id, way === "down" ? directory[j].id : j > 0 ? directory[j - 1].id : "top");
  const failed = await wdMakeRoom([{ d: row, n: place.n }, ...place.moves]);
  await wdReload();
  wdBack(row.id, failed ? wdRefused(failed.error, "Not moved") : null, !!failed);
}

$("admin").addEventListener("click", async (event) => {
  const t = event.target;
  if (!t.closest || !t.closest("#directoryAdmin") || wdBusy) return;
  const filter = t.closest("[data-wd-filter]");
  if (filter) { wdFilter = filter.dataset.wdFilter; return renderDirectory(); }
  const move = t.closest("[data-wd-move]"), button = move || t.closest("[data-wd-act]");
  if (!button || button.disabled) return;
  const card = button.closest("[data-wd]"), row = directory.find(d => d.id === (card ? card.dataset.wd : wdOpen));
  const act = button.dataset.wdAct;
  if (move || act === "save" || act === "save-more" || act === "remove") {
    wdBusy = true;
    try { await (move ? wdMove(row, move.dataset.wdMove) : act === "remove" ? wdRemove(row) : wdSave(act === "save-more")); }
    finally { wdBusy = false; }
    return;
  }
  const redraw = (focus) => { $("wdCrew").innerHTML = wdCrewHtml(); $("wdMore").hidden = wdDraft.crew.length > 1; wdSync(); if ($(focus)) $(focus).focus(); };
  switch (act) {
    case "new": return wdOpenEditor("new");
    case "edit": return wdOpenEditor(row.id);
    case "add-person": wdSync(); wdDraft.crew.push({ person: "", name: "", phone: "" }); return redraw("wdWho1Find");
    case "drop-person": wdSync(); wdDraft.crew.splice(Number(button.closest("[data-wd-i]").dataset.wdI), 1); return redraw("wdMore");
    case "swap": wdSync(); wdDraft.crew.reverse(); return redraw();
    case "sheet-pick": return $("directoryFile").click();
    case "cancel":
      wdSync();
      if (JSON.stringify(wdDraft) !== wdStart && !confirm("Leave without saving? What you've changed here will be lost.")) return;
      return wdBack(wdOpen === "new" ? null : wdOpen, null);
  }
});

// After the picker's own listeners, so what it has is what's read.
document.addEventListener("input", (event) => {
  if (event.target.id === "wdSearch") { wdQuery = event.target.value; return wdRedrawRows(); }
  if (event.target.closest && event.target.closest("#wdEditor")) wdSync();
});
document.addEventListener("click", () => { if (wdDraft && !wdBusy) wdSync(); });

// ---- a whole sheet at once ------------------------------------------------------------------

function wdSheetHtml() {
  const n = directory.length;
  return `<section class="sx-panel" style="${lit("steel")}">
      <header><h3>From a spreadsheet</h3><span>${n ? "To change a lot at once" : "To start with a lot at once"}</span></header>
      <div class="cab-drop" id="directoryDrop">
        <span class="cab-well" aria-hidden="true">${icon("doc", 20)}</span>
        <span class="cab-drop-text"><b>Drop the sheet here</b>
          <small>${n ? `A sheet is the whole list: it replaces everything on it now, including what was added here. Download the list, change it,
            and bring it back.` : "Download the blank sheet, fill in a row for each topic, and bring it back."} CSV or Excel. Five columns, in this order:
            Topic, Contact 1, Phone, Contact 2, Phone.</small></span>
        <span class="cab-drop-do">
          <button type="button" class="pdf" data-wd-act="sheet-pick">Choose a file</button>
          ${n ? `<button type="button" class="pdf" data-export="directory">Download the list</button>` : ""}
          <button type="button" class="pdf" data-template="directory">Blank sheet</button>
        </span>
        <input id="directoryFile" type="file" class="hidden" accept=".csv,.xlsx,.xls,text/csv">
      </div>
    </section>`;
}

async function importDirectory(file) {
  let rows;
  try { rows = await rowsFromFile(file); }
  catch (e) { return wdBack(null, `Couldn't read ${file.name}: ${e.message}`, true); }

  // Columns are read by position, not by name: the sheet has two columns both
  // called "Phone #", so names can't tell them apart.
  const entries = rows
    .filter((row, index) => cell(row, 0) && !(index === 0 && cell(row, 0).toLowerCase() === "topic"))
    .map((row, index) => ({
      topic: cell(row, 0), contact1: cell(row, 1) || null, phone1: cell(row, 2) || null,
      contact2: cell(row, 3) || null, phone2: cell(row, 4) || null, sort_order: (index + 1) * 10
    }));
  if (!entries.length) return wdBack(null, `There are no topics in ${file.name}. The first column is the topic.`, true);
  const had = directory.length, all = plural(entries.length, "topic");
  if (had && !confirm(`Replace the whole list? ${file.name} has ${all}. They take the place of the ${had} on it now, including anything added here by hand.`)) return;

  // One transaction, so a bad row leaves the old list standing.
  const { error } = await db.rpc("replace_directory", { entries });
  if (error) return wdBack(null, error.message, true);
  await wdReload();
  wdQuery = ""; wdFilter = "all";
  wdBack(null, `The list is now the ${all} in ${file.name}.`);
}

$("admin").addEventListener("change", (event) => {
  if (event.target.id !== "directoryFile") return;
  const file = event.target.files[0];
  event.target.value = "";
  if (file) importDirectory(file);
});
["dragenter", "dragover", "dragleave", "drop"].forEach(type => $("admin").addEventListener(type, (event) => {
  const zone = event.target.closest && event.target.closest("#directoryDrop");
  if (!zone || (type === "dragleave" && zone.contains(event.relatedTarget))) return;
  event.preventDefault();
  zone.classList.toggle("over", type === "dragenter" || type === "dragover");
  if (type === "drop" && event.dataTransfer.files[0]) importDirectory(event.dataTransfer.files[0]);
}));

HOW_IT_WORKS.directory = () => [
  ["A topic", [
    "What someone would search for, in their words: Gas cards, Password reset, Warranty. Each has one or two people to ask.",
    "It's the list under Who Does What, in HR."]],
  ["The people", [
    "Pick them from the People list. Someone outside the company, or a shared mailbox, is typed instead.",
    "A ten-digit phone number gets a <b>call</b> button, however it's typed. A mailbox gets an <b>email</b> button. Anything else is just shown."]],
  ["When someone leaves", [
    "Their topics stay as they are, so nothing disappears, and are marked <b>Has left</b> here until you give them to someone else. The tile counts them.",
    "Someone whose name changes keeps their old one on a topic until you edit it."]],
  ["The order", [
    "The app and this page list topics in this order. The arrows move one, and opening it can put it anywhere."]],
  ["A whole list at once", [
    "The sheet at the foot of the page replaces everything here with what's in the file, and asks first. It's for starting out, not for one change."]]
];
