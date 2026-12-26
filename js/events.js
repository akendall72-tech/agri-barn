// Events
//
// The Event Center for everyone (with Who's going), and the admin tab for
// adding and changing events.

// ---------------------------------------------------------------- events
//
// Every event records the moment it starts and the time zone of its venue,
// because the company straddles Mountain and Pacific — and not along state
// lines. The form is filled in as the venue's wall clock ("8:00 AM in Twin
// Falls"), and converted here to the instant the database stores, whatever
// zone this computer happens to be in. See migration 0028.

const EVENT_CATEGORIES = [
  ["company", "Company"],
  ["training", "Training"],
  ["customer", "Customer"],
  ["safety", "Safety"],
  ["holiday", "Holiday"]
];

const EVENT_ZONES = [
  ["America/Boise", "Mountain (Idaho, Ontario)"],
  ["America/Los_Angeles", "Pacific (Washington)"],
  ["America/Chicago", "Central"],
  ["America/New_York", "Eastern"]
];

// Which clock each location keeps, so picking the hosting location sets the zone.
// Ontario is in Oregon but runs on Mountain time. Locations now carry their own
// time zone (migration 0029); this is the fallback until that's been run.
const SHOP_ZONES = {
  "moses-lake": "America/Los_Angeles", "pasco": "America/Los_Angeles",
  "walla-walla": "America/Los_Angeles", "pullman": "America/Los_Angeles",
  "marsing": "America/Boise", "twin-falls": "America/Boise",
  "heyburn": "America/Boise", "blackfoot": "America/Boise",
  "sugar-city": "America/Boise", "ontario": "America/Boise"
};

// How far `zone` is ahead of UTC at a given instant, in minutes.
function zoneOffset(ms, zone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"
  }).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day,
                         +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUTC - ms) / 60000);
}

// "2026-09-15T08:00" on the venue's clock -> ISO instant. Two passes, so a
// time on the day the clocks change still lands on the right hour.
function wallToISO(wall, zone) {
  const [date, time = "00:00"] = wall.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let ms = guess - zoneOffset(guess, zone) * 60000;
  ms = guess - zoneOffset(ms, zone) * 60000;
  return new Date(ms).toISOString();
}

// ISO instant -> "2026-09-15T08:00" on the venue's clock.
function isoToWall(iso, zone) {
  const ms = new Date(iso).getTime();
  const t = new Date(ms + zoneOffset(ms, zone) * 60000);
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}` +
         `T${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`;
}

const eventEnd = (e) => e.ends_at ||
  (e.all_day ? e.starts_at : new Date(new Date(e.starts_at).getTime() + 3600000).toISOString());

// Over once the day it ends on is over, so this morning's meeting is still
// "upcoming" this afternoon — the same rule the app uses.
function eventIsPast(e) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (e.all_day) {
    const last = isoToWall(eventEnd(e), e.timezone).slice(0, 10);
    return last < `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
  }
  return new Date(eventEnd(e)) < today;
}

// "Tue, Sep 15 · 8:00 AM – 4:30 PM MDT", on the venue's clock.
function eventWhen(e) {
  const zone = e.timezone || "America/Boise";
  if (e.all_day) {
    const first = isoToWall(e.starts_at, zone).slice(0, 10);
    const last = isoToWall(eventEnd(e), zone).slice(0, 10);
    const fmt = (ymd) => dateOnly(ymd).toLocaleDateString("en-US",
      { weekday: "short", month: "short", day: "numeric" });
    return first === last ? `${fmt(first)} · All day` : `${fmt(first)} – ${fmt(last)} · All day`;
  }
  const day = new Date(e.starts_at).toLocaleDateString("en-US",
    { timeZone: zone, weekday: "short", month: "short", day: "numeric" });
  const time = (iso, withZone) => new Date(iso).toLocaleTimeString("en-US",
    { timeZone: zone, hour: "numeric", minute: "2-digit",
      ...(withZone ? { timeZoneName: "short" } : {}) });
  return `${day} · ${time(e.starts_at)} – ${time(eventEnd(e), true)}`;
}

let editingEventId = null;
let eventFilter = "upcoming";
// Whether the form is open (Add an event, Edit or Copy), and the event just saved, lit on the list.
let eventFormOpen = false, eventJust = null;

function renderEvents() {
  const editor = $("eventEditor");
  if (!editor) return;

  // Fill the fixed choices once; the form keeps its values between renders.
  const cat = editor.querySelector('[data-e="category"]');
  if (!cat.options.length) {
    cat.innerHTML = EVENT_CATEGORIES.map(([v, l]) =>
      `<option value="${v}">${l}</option>`).join("");
    editor.querySelector('[data-e="timezone"]').innerHTML = EVENT_ZONES.map(([v, l]) =>
      `<option value="${v}">${l}</option>`).join("");
  }

  // Refilled every time, so a location added on the Groups & Locations tab is here
  // without a reload. Switched-off locations are left out unless already chosen.
  const shopSelect = editor.querySelector('[data-e="location_id"]');
  const chosenShop = shopSelect.value;
  shopSelect.innerHTML = `<option value="">Not at a location</option>` +
    allLocations.filter(l => l.is_active !== false || l.id === chosenShop)
      .map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join("");
  shopSelect.value = chosenShop;

  // The form, on its own, or the events.
  const box = $("eventList");
  editor.classList.toggle("hidden", !eventFormOpen);
  $("eventBack").classList.toggle("hidden", !eventFormOpen);
  box.classList.toggle("hidden", eventFormOpen);
  if (eventFormOpen) return;

  if (eventsError) {
    box.innerHTML = `<section class="sx-panel"><p class="error">Events couldn't be loaded (${esc(eventsError)}).
      If that says the table doesn't exist, run migration 0028_events.sql in the
      SQL editor, then reload this page.</p></section>`;
    return;
  }

  const coming = companyEvents.filter(e => !eventIsPast(e));
  const shown = companyEvents
    .filter(e => (eventFilter === "past") === eventIsPast(e))
    .sort((a, b) => (eventFilter === "past" ? -1 : 1) * (new Date(a.starts_at) - new Date(b.starts_at)));
  const next = coming.filter(e => e.is_published).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))[0];
  const monthOut = Date.now() + 30 * 864e5;
  const soon = coming.filter(e => e.is_published && new Date(e.starts_at) <= monthOut).length;
  const drafts = coming.filter(e => !e.is_published).length;
  const signing = coming.filter(eventTakesSignups);
  const going = signing.reduce((n, e) => n + eventGoing(e).length, 0);
  const older = eventFilter === "past" && !eventsAll
    ? showOlderHtml("events", "Show older events", "Events from the last 12 months are shown.") : "";

  box.innerHTML = `
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">App content · Events</span>
        <h2>What's on at ${esc(companyName())}</h2>
        <p>Everything here is in the Event Center on every phone and on this page, where people add it to their own
          calendar. Classes on the Class Schedule come here by themselves. <b>Copy</b> starts a new event with the same
          details, for something that runs every quarter.</p>
      </div>
      <button type="button" class="pg-new" data-act="new-event">${icon("plus", 17)}Add an event</button>
    </section>
    <div class="sx-tiles" style="--n:4">
      ${cabTile("Coming up", sxNum(coming.filter(e => e.is_published).length), next ? `Next: ${esc(eventDay(next).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}` : "Nothing coming up", { colour: "red" })}
      ${cabTile("Next 30 days", sxNum(soon), soon === 1 ? "Event" : "Events", { colour: "slate" })}
      ${cabTile("Signed up", sxNum(going), signing.length ? `For ${plural(signing.length, "event")} taking sign-ups` : "No sign-ups open", { colour: "green" })}
      ${cabTile("Drafts", sxNum(drafts), "Only admins see them", { colour: "amber" })}
    </div>
    <section class="sx-panel" style="${lit(eventFilter === "past" ? "steel" : "red")}">
      <header><h3>${eventFilter === "past" ? "Past" : "Coming up"}</h3><span>${shown.length}</span>
        <span class="chips ev-filter">
          <button type="button" class="chip${eventFilter === "upcoming" ? " on" : ""}" data-event-filter="upcoming">Coming up</button>
          <button type="button" class="chip${eventFilter === "past" ? " on" : ""}" data-event-filter="past">Past</button>
        </span></header>
      <div class="row cs-flash"><span class="msg" id="eventListMsg" role="status"></span></div>
      ${shown.length ? eventMonthsHtml(shown) : `<p class="sx-empty">${eventFilter === "past"
        ? (eventsAll ? "Nothing in the past yet." : "Nothing in the last 12 months.")
        : "Nothing coming up. <b>Add an event</b> puts the first one on."}</p>`}
      ${older}
    </section>`;
}

// The events under each month, as the calendar has them.
function eventMonthsHtml(list) {
  const months = [];
  list.forEach(e => {
    const label = eventDay(e).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    if (!months.length || months[months.length - 1].label !== label) months.push({ label, events: [] });
    months[months.length - 1].events.push(e);
  });
  return months.map(m => `<h4 class="cs-month">${esc(m.label)}</h4>
    <div class="cs-list">${m.events.map(eventAdminRowHtml).join("")}</div>`).join("");
}

function eventAdminRowHtml(e) {
  const d = eventDay(e);
  const kind = (EVENT_CATEGORIES.find(([v]) => v === e.category) || [e.category, e.category])[1];
  const online = eventOnlineLabel(e);
  const place = online ? `${online}${e.meeting_url ? "" : " — link not added yet"}`
    : [e.location_name, e.address].filter(Boolean).join(" · ");
  return `<div class="cs-class${e.is_published ? "" : " cs-draft"}${e.id === eventJust ? " cs-just" : ""}" data-event="${esc(e.id)}" style="${eventAccent(e)}">
      <div class="cs-date" aria-hidden="true"><small>${esc(d.toLocaleDateString("en-US", { month: "short" }))}</small><b>${d.getDate()}</b>
        <i>${esc(d.toLocaleDateString("en-US", { weekday: "short" }))}</i></div>
      <div class="cs-main">
        <div class="cs-head"><b class="cs-title">${esc(e.title)}</b>
          <span class="cab-tag">${esc(kind)}</span>
          ${e.is_published ? "" : `<span class="cab-tag cs-tag-draft">Draft · not showing</span>`}
          ${e.scheduled_class_id ? `<span class="cab-tag ev-tag-class">Class</span>` : ""}</div>
        <div class="cs-when">${esc(eventWhen(e))}</div>
        ${place ? `<div class="cs-where-line${online ? " ev-online-line" : ""}">${esc(place)}</div>` : ""}
        ${eventTakesSignups(e) ? `<div class="cs-seats"><b>${plural(eventGoing(e).length, "person", "people")} going</b>
          · ${e.enrollment === "open" ? "Open enrollment" : "Private enrollment"}
          <button type="button" class="linkish" data-view="event" data-event="${esc(e.id)}">Who's going &rsaquo;</button></div>` : ""}
        ${e.scheduled_class_id ? `<div class="cs-facts">A scheduled class: it changes with the class.</div>` : ""}
        <span class="msg"></span>
      </div>
      <div class="cs-actions">${e.scheduled_class_id
        ? (isTrainingManager() ? `<button type="button" class="pdf" data-cs-open="${esc(e.scheduled_class_id)}">Change on the Class Schedule</button>` : "")
        : `<button type="button" class="pdf" data-act="edit-event">Edit</button>
          <button type="button" class="pdf" data-act="copy-event" title="Start a new event with these details">Copy</button>
          <button type="button" class="pdf" data-act="delete-event">Delete</button>`}</div>
    </div>`;
}

// Opens the form for a new event, or one to edit or copy; or shuts it.
function openEventForm(e, { copy = false } = {}) {
  eventFormOpen = true;
  fillEventForm(e, { copy });
  renderEvents();
  window.scrollTo(0, 0);
  $("eventEditor").querySelector('[data-e="title"]').focus();
}
function closeEventForm() {
  eventFormOpen = false;
  fillEventForm(null);
  renderEvents();
  window.scrollTo(0, 0);
}

// Timed events edit as date and time; all-day ones as dates only. Switching
// carries the date across rather than letting the browser blank the field.
// The joining link only means anything for an online meeting, so it only
// appears for one.
function setOnline(online) {
  const editor = $("eventEditor");
  editor.querySelectorAll("[data-online-only]").forEach(el =>
    el.classList.toggle("hidden", !online));
}

function setAllDay(allDay) {
  const editor = $("eventEditor");
  editor.querySelector('[data-e="all_day"]').checked = allDay;
  ["start", "end"].forEach(f => {
    const input = editor.querySelector(`[data-e="${f}"]`);
    const was = input.value;
    const type = allDay ? "date" : "datetime-local";
    if (input.type === type) return;
    input.type = type;
    if (!was) return;
    input.value = allDay ? was.slice(0, 10)
                         : `${was}T${f === "start" ? "08:00" : "17:00"}`;
  });
}

function fillEventForm(e, { copy = false } = {}) {
  const editor = $("eventEditor");
  const set = (f, v) => { editor.querySelector(`[data-e="${f}"]`).value = v ?? ""; };

  editingEventId = e && !copy ? e.id : null;
  const zone = (e && e.timezone) || "America/Boise";

  set("title", e ? e.title + (copy ? " (copy)" : "") : "");
  set("category", (e && e.category) || "company");
  set("location_id", (e && e.location_id) || "");
  set("timezone", zone);
  set("location_name", e && e.location_name);
  set("address", e && e.address);
  set("details", e && e.details);
  set("contact", e && e.contact);
  set("link_url", e && e.link_url);
  set("meeting_url", e && e.meeting_url);
  set("is_published", !e || e.is_published ? "yes" : "no");
  set("enrollment", (e && e.enrollment) || "none");
  editor.querySelector('[data-e="is_online"]').checked = !!(e && e.is_online);
  setOnline(!!(e && e.is_online));

  setAllDay(!!(e && e.all_day));
  const cut = (iso) => {
    const wall = isoToWall(iso, zone);
    return e.all_day ? wall.slice(0, 10) : wall;
  };
  set("start", e ? cut(e.starts_at) : "");
  set("end", e && e.ends_at ? cut(e.ends_at) : "");

  $("eventEditorTitle").textContent = editingEventId ? `Edit ${e.title}` : copy ? "Copy an event" : "Add an event";
  $("eventEditorSub").textContent = editingEventId ? (e.is_published ? "Showing in the app" : "Draft")
    : copy ? `From ${e.title}` : "On every phone's Event Center";
  $("eventEditor").style.setProperty("--accent", `var(--lit-${editingEventId ? "amber" : "red"})`);
  editor.querySelector('[data-act="save-event"]').textContent =
    editingEventId ? "Save changes" : "Add event";
  speak(editor, "", false);
}

$("admin").addEventListener("change", (event) => {
  const editor = $("eventEditor");
  if (!editor || !editor.contains(event.target)) return;
  const field = event.target.dataset.e;
  const get = (f) => editor.querySelector(`[data-e="${f}"]`);

  if (field === "all_day") return setAllDay(event.target.checked);
  if (field === "is_online") return setOnline(event.target.checked);

  // Picking the location sets its clock; it can still be changed afterwards.
  const shop = allLocations.find(l => l.id === event.target.value);
  const shopZone = shop && (shop.timezone || SHOP_ZONES[shop.id]);
  if (field === "location_id" && shopZone) {
    get("timezone").value = shopZone;
    if (!get("location_name").value.trim()) {
      get("location_name").value = `${locations[event.target.value]}`;
    }
  }

  // A start after the end is always a slip, so the end follows it: an hour
  // later for a meeting, the same day for an all-day event.
  if (field === "start" && event.target.value) {
    const end = get("end");
    if (!end.value || end.value < event.target.value) {
      if (get("all_day").checked) {
        end.value = event.target.value;
      } else {
        const t = new Date(`${event.target.value}:00Z`).getTime() + 3600000;
        end.value = new Date(t).toISOString().slice(0, 16);
      }
    }
  }
});

$("admin").addEventListener("click", async (event) => {
  const filter = event.target.closest("[data-event-filter]");
  if (filter) {
    eventFilter = filter.dataset.eventFilter;
    return renderEvents();
  }

  const button = event.target.closest("button[data-act]");
  if (!button) return;
  const act = button.dataset.act;
  if (!["save-event", "cancel-event", "new-event", "edit-event", "copy-event",
        "delete-event"].includes(act)) return;

  if (act === "cancel-event") return closeEventForm();
  if (act === "new-event") return openEventForm(null);

  if (act === "edit-event" || act === "copy-event") {
    const e = companyEvents.find(x => x.id === button.closest("[data-event]").dataset.event);
    return openEventForm(e, { copy: act === "copy-event" });
  }

  if (act === "delete-event") {
    const row = button.closest("[data-event]");
    const e = companyEvents.find(x => x.id === row.dataset.event);
    if (!confirm(`Delete "${e.title}"? It comes off everyone's Event Center. ` +
                 `Anyone who already added it to their own calendar keeps their copy.`)) return;
    const { data, error } = await db.from("events").delete().eq("id", e.id).select();
    if (error) return speak(row, error.message, true);
    // A delete the policy refused matches no rows and reports no error.
    if (!data || !data.length) {
      return speak(row, "Nothing deleted — only an admin can remove events.", true);
    }
    if (editingEventId === e.id) fillEventForm(null);
    await loadEvents();
    renderEvents();
    if ($("eventListMsg")) speak($("eventListMsg").parentElement, `${e.title} is deleted.`, false);
    return;
  }

  // save-event
  const editor = $("eventEditor");
  const get = (f) => editor.querySelector(`[data-e="${f}"]`).value.trim();
  const allDay = editor.querySelector('[data-e="all_day"]').checked;
  const zone = get("timezone");

  if (!get("title")) return speak(editor, "The event needs a name.", true);
  if (!get("start")) return speak(editor, "When does it start?", true);

  const startsAt = wallToISO(get("start"), zone);
  const endsAt = get("end") ? wallToISO(get("end"), zone) : null;
  if (endsAt && endsAt < startsAt) {
    return speak(editor, "It ends before it starts — check the dates.", true);
  }

  // The app only opens web addresses, and the database refuses anything else.
  let link = get("link_url");
  if (link && !/^https?:\/\//i.test(link)) {
    if (/^[\w-]+(\.[\w-]+)+/.test(link)) link = "https://" + link;
    else return speak(editor, "The link has to be a web address, starting https://", true);
  }

  const isOnline = editor.querySelector('[data-e="is_online"]').checked;
  const meetingURL = get("meeting_url").trim();
  if (meetingURL && !/^https?:\/\/.+/i.test(meetingURL)) {
    return speak(editor, "The joining link has to start with https://", true);
  }

  const row = {
    title: get("title"),
    category: get("category"),
    starts_at: startsAt,
    ends_at: endsAt,
    all_day: allDay,
    timezone: zone,
    location_id: get("location_id") || null,
    location_name: get("location_name") || null,
    address: get("address") || null,
    details: get("details") || null,
    contact: get("contact") || null,
    link_url: link || null,
    is_online: isOnline,
    // The database refuses a joining link on an event not marked online, so
    // don't send one: unticking the box clears the link rather than failing.
    meeting_url: isOnline ? (meetingURL || null) : null,
    enrollment: get("enrollment") || "none",
    is_published: get("is_published") === "yes"
  };

  speak(editor, "Saving…", false);
  const query = editingEventId
    ? db.from("events").update(row).eq("id", editingEventId).select()
    : db.from("events").insert(row).select();
  const { data, error } = await query;

  if (error) {
    return speak(editor, error.message.includes("row-level")
      ? "Only an admin can add or change events." : error.message, true);
  }
  if (!data || !data.length) {
    return speak(editor, "Nothing changed — only an admin can edit events.", true);
  }

  const added = !editingEventId;
  await loadEvents();
  eventFilter = eventIsPast(data[0]) ? "past" : "upcoming";
  eventJust = data[0].id;
  closeEventForm();
  eventJust = null;
  if ($("eventListMsg")) speak($("eventListMsg").parentElement, row.is_published
    ? `${row.title} is ${added ? "added" : "saved"}. Phones show it next time the Event Center is opened.`
    : `${row.title} is ${added ? "added" : "saved"} as a draft — nobody sees it until Showing in the app is Yes.`, false);
  const saved = document.querySelector(`#eventList [data-event="${data[0].id}"]`);
  if (saved) saved.scrollIntoView({ block: "center" });
});

// Everything coming up, and events from the last 12 months, with their lists
// of who's going. Older ones are one button away, on the owners' Past tab.
const EVENTS_RECENT_DAYS = 365;
let eventsAll = false;

async function loadEvents() {
  const [ev, att] = await Promise.all([
    allRows(() => {
      const read = db.from("events").select("*");
      return (eventsAll ? read : read.gte("starts_at", sinceDay(EVENTS_RECENT_DAYS))).order("starts_at").order("id");
    }),
    loadAttendeesQuery()
  ]);
  eventsError = ev.error ? ev.error.message : null;
  companyEvents = ev.data || [];
  eventAttendees = att.data || [];
}

// Only the lists of events this person can see come back, and none for an
// event that takes no sign-ups — the database's rule, not the page's. The
// event comes along only to say when it starts; it's dropped once read.
const loadAttendeesQuery = async () => {
  const columns = "event_id,person_id,person_name,added_by,added_by_name,added_at";
  const read = await allRows(() => (eventsAll ? db.from("event_attendees").select(columns)
    : db.from("event_attendees").select(columns + ",events!inner(starts_at)").gte("events.starts_at", sinceDay(EVENTS_RECENT_DAYS)))
    .order("event_id").order("person_id"));
  if (read.error) return read;
  read.data.forEach(going => delete going.events);
  return read;
};

async function loadAttendees() {
  const { data, error } = await loadAttendeesQuery();
  if (!error) eventAttendees = data || [];
  return error;
}

olderLoaders.events = async () => {
  eventsAll = true;
  await loadEvents();
  renderEvents();
};

// ---- the Event Center, for everyone ----------------------------------------
//
// In the Cab look, as the app's Events tab: a slate card per event, lit in its
// kind's colour, that opens the event's own page. An event that takes sign-ups
// (0077) shows who's going there, with Sign me up on an open one; owners add
// and take off people from the same place.

// Each kind's colour, lit for the slate, as Cab.lit(category.color) in the app.
const EVENT_ACCENT = { company: "red", training: "deep", customer: "slate", safety: "amber", holiday: "violet" };
const eventAccent = (e) => lit(EVENT_ACCENT[e.category] || "red");

const eventGoing = (e) => eventAttendees.filter(a => a.event_id === e.id)
  .sort((a, b) => (a.person_name || "").localeCompare(b.person_name || ""));
const eventIsMine = (e) => eventAttendees.some(a => a.event_id === e.id && a.person_id === me.id);
const eventTakesSignups = (e) => e.enrollment === "open" || e.enrollment === "private";

// The venue's date of an event, for the calendar-page block.
const eventDay = (e) => dateOnly(isoToWall(e.starts_at, e.timezone || "America/Boise").slice(0, 10));

// The Event Center: a month's calendar, as the app has it, or the list of
// what's coming up, month by month. Which one is remembered in this browser.
let evMode = (() => { try { return localStorage.getItem("agribarn.eventsMode") || "calendar"; } catch { return "calendar"; } })();
// The month shown (YYYY-MM) and the day picked (YYYY-MM-DD); this month and
// today while they're null.
let evMonth = null, evPicked = null;
const evYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const evAddDays = (ymd, n) => { const d = dateOnly(ymd); d.setDate(d.getDate() + n); return evYmd(d); };
// Weeks start on Monday, as the company's reminders and the app's calendar do.
const evMondayOf = (ymd) => evAddDays(ymd, -((dateOnly(ymd).getDay() + 6) % 7));
// "2026-12" moved by n months, and a month's last day.
const evAddMonths = (ym, n) => { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return evYmd(d).slice(0, 7); };
const evMonthEnd = (ym) => evAddDays(`${evAddMonths(ym, 1)}-01`, -1);

// The days an event is on, by the venue's clock as everything here is: its day,
// or each day of an all-day run (a couple of months at most, against a typo).
function eventDayKeys(e) {
  const zone = e.timezone || "America/Boise";
  const first = isoToWall(e.starts_at, zone).slice(0, 10);
  if (!e.all_day) return [first];
  const last = isoToWall(eventEnd(e), zone).slice(0, 10);
  const keys = [];
  for (let d = first; d <= last && keys.length < 62; d = evAddDays(d, 1)) keys.push(d);
  return keys;
}

function eventsView() {
  const published = companyEvents.filter(e => e.is_published);
  const upcoming = published
    .filter(e => !eventIsPast(e))
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));

  const head = hero("Event Center",
    "What's coming up across the company, and how to take part.");

  if (eventsError) {
    return head + `<div class="ev"><div class="ev-card ev-note" style="${lit("red")}"><b>Events couldn't be loaded</b>
      <p>Try again in a minute.</p></div></div>`;
  }
  const modes = `<div class="ev-modes" role="tablist" aria-label="How to show the events">${[["calendar", "Calendar", "calendar"], ["list", "List", "list"]]
    .map(([m, label, glyph]) => `<button type="button" role="tab" class="ev-mode${evMode === m ? " on" : ""}" data-ev-mode="${m}"
      aria-selected="${evMode === m}">${icon(glyph, 15)}${label}</button>`).join("")}</div>`;
  if (evMode === "calendar") return head + `<div class="ev">${modes}${evCalendarHtml(published, upcoming)}</div>`;
  if (!upcoming.length) {
    return head + `<div class="ev">${modes}<div class="ev-card ev-note" style="${lit("red")}"><b>Nothing coming up</b>
      <p>New events show up here as soon as they're posted.</p></div></div>`;
  }

  // A heading per month, with how many are in it.
  const months = [];
  upcoming.forEach(e => {
    const label = eventDay(e).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    if (!months.length || months[months.length - 1].label !== label) months.push({ label, events: [] });
    months[months.length - 1].events.push(e);
  });

  return head + `<div class="ev">${modes}` + months.map(m => `
    <div class="group-title">${esc(m.label)}<span class="ev-count">${m.events.length} ${m.events.length === 1 ? "event" : "events"}</span></div>
    <div class="ev-list">${m.events.map(eventRowHtml).join("")}</div>`).join("") + `</div>`;
}

// A month, in its weeks from Monday (the days either side faded), each day with
// its events in their kind's colour; the day picked lists its events
// underneath, or the next thing coming up.
function evCalendarHtml(published, upcoming) {
  const today = evYmd(new Date()), thisMonth = today.slice(0, 7);
  const month = evMonth || thisMonth, monthStart = `${month}-01`, monthEnd = evMonthEnd(month);
  const first = evMondayOf(monthStart), last = evAddDays(evMondayOf(monthEnd), 6);
  const days = [];
  for (let d = first; d <= last; d = evAddDays(d, 1)) days.push(d);
  const inMonth = (d) => d.slice(0, 7) === month;
  const picked = evPicked && inMonth(evPicked) ? evPicked : inMonth(today) ? today : monthStart;
  const byDay = new Map();
  published.forEach(e => eventDayKeys(e).forEach(k => {
    if (k < first || k > last) return;
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(e);
  }));
  // All-day ones first, then by when they start.
  byDay.forEach(list => list.sort((a, b) => (b.all_day - a.all_day) || (new Date(a.starts_at) - new Date(b.starts_at))));
  const say = (ymd, options) => dateOnly(ymd).toLocaleDateString("en-US", options);
  const range = say(monthStart, { month: "long", year: "numeric" });

  const cell = (d) => {
    const list = byDay.get(d) || [];
    const n = Number(d.slice(8, 10));
    const classes = ["ev-cal-day", d < today && "past", d === today && "today", d === picked && "on",
      [5, 6].includes((dateOnly(d).getDay() + 6) % 7) && "weekend", !inMonth(d) && "other"].filter(Boolean).join(" ");
    return `<button type="button" class="${classes}" data-ev-day="${d}" aria-pressed="${d === picked}"
        aria-label="${esc(say(d, { weekday: "long", month: "long", day: "numeric" }))}${list.length ? `, ${list.length} ${list.length === 1 ? "event" : "events"}` : ""}">
      <span class="ev-cal-num">${n === 1 && !inMonth(d) ? esc(say(d, { month: "short" })) + " 1" : n}</span>
      <span class="ev-cal-chips">${list.slice(0, 3).map(e => `<i style="${eventAccent(e)}">${esc(e.title)}</i>`).join("")}${
        list.length > 3 ? `<i class="more">+${list.length - 3} more</i>` : ""}</span>
    </button>`;
  };

  const dayEvents = byDay.get(picked) || [];
  // The next event after the day picked, for a day with nothing on.
  const next = upcoming.find(e => eventDayKeys(e).some(k => k > picked)) || null;
  // What's coming after this month, so nothing coming up is out of sight: the
  // next three, each to jump to, and how many more.
  const later = upcoming.filter(e => eventDayKeys(e)[0] > monthEnd);
  const LATER_SHOWN = 3;
  return `<div class="ev-cal" style="${lit("red")}">
      <div class="ev-cal-head">
        <button type="button" class="ev-cal-nav" data-ev-shift="-1" aria-label="The month before">${icon("chevronLeft", 18)}</button>
        <div class="ev-cal-range"><b>${esc(range)}</b>${month !== thisMonth
          ? `<button type="button" class="ev-cal-back" data-ev-thismonth>Back to this month</button>` : ""}</div>
        <button type="button" class="ev-cal-nav" data-ev-shift="1" aria-label="The month after">${icon("chevronRight", 18)}</button>
      </div>
      <div class="ev-cal-grid">
        ${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w, i) => `<span class="ev-cal-wd${i > 4 ? " weekend" : ""}" aria-hidden="true">${w}</span>`).join("")}
        ${days.map(cell).join("")}
      </div>
      ${later.length ? `<div class="ev-cal-later">
        <span class="ev-cal-later-head">Coming up after ${esc(say(monthStart, { month: "long" }))}</span>
        ${later.slice(0, LATER_SHOWN).map(e => { const day = eventDayKeys(e)[0];
          return `<button type="button" class="ev-cal-later-row" data-ev-jump="${day}" style="${eventAccent(e)}">
            <i aria-hidden="true"></i><b>${esc(e.title)}</b><small>${esc(say(day, { weekday: "short", month: "short", day: "numeric" }))}</small>
            <em aria-hidden="true">&rsaquo;</em></button>`; }).join("")}
        ${later.length > LATER_SHOWN ? `<span class="ev-cal-later-more">and ${later.length - LATER_SHOWN} more after that</span>` : ""}
      </div>` : ""}
    </div>
    <div class="group-title">${esc(say(picked, { weekday: "long", month: "long", day: "numeric" }))}${
      dayEvents.length > 1 ? `<span class="ev-count">${dayEvents.length} events</span>` : ""}</div>
    ${dayEvents.length ? `<div class="ev-list">${dayEvents.map(eventRowHtml).join("")}</div>`
      : `<div class="ev-card ev-note" style="${next ? eventAccent(next) : lit("red")}"><b>Nothing on this day</b>
        ${next ? `<p><button type="button" class="ev-link" data-view="event" data-event="${esc(next.id)}">Next up: ${esc(next.title)},
          ${esc(eventDay(next).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }))} &rsaquo;</button></p>`
          : `<p>New events show up here as soon as they're posted.</p>`}</div>`}`;
}

// Redraws the Event Center where it is, rather than back at the top.
function evRedraw() {
  const y = window.scrollY;
  showView("events");
  window.scrollTo(0, y);
}

document.addEventListener("click", (event) => {
  const t = event.target;
  const mode = t.closest("[data-ev-mode]");
  if (mode) {
    evMode = mode.dataset.evMode;
    try { localStorage.setItem("agribarn.eventsMode", evMode); } catch { /* private window: this visit only */ }
    return evRedraw();
  }
  const shift = t.closest("[data-ev-shift]");
  if (shift) {
    // Today in this month; the 1st in any other.
    const today = evYmd(new Date());
    evMonth = evAddMonths(evMonth || today.slice(0, 7), Number(shift.dataset.evShift));
    evPicked = evMonth === today.slice(0, 7) ? today : `${evMonth}-01`;
    return evRedraw();
  }
  if (t.closest("[data-ev-thismonth]")) { evMonth = null; evPicked = null; return evRedraw(); }
  // To the month with a later event in it, that day picked.
  const jump = t.closest("[data-ev-jump]");
  if (jump) { evMonth = jump.dataset.evJump.slice(0, 7); evPicked = jump.dataset.evJump; return evRedraw(); }
  // A faded day from the month either side opens that month.
  const day = t.closest("[data-ev-day]");
  if (day) { evPicked = day.dataset.evDay; evMonth = evPicked.slice(0, 7); return evRedraw(); }
});

function eventRowHtml(e) {
  const d = eventDay(e);
  const tag = eventIsMine(e) && eventTakesSignups(e) ? `<span class="cab-tag ev-going">Going</span>`
    : e.enrollment === "open" ? `<span class="cab-tag">Open sign-up</span>` : "";
  const online = eventOnlineLabel(e);
  return `<button type="button" class="cab-card ev-row" data-view="event" data-event="${esc(e.id)}"
      style="${eventAccent(e)}">
    <span class="ev-date"><small>${esc(d.toLocaleDateString("en-US", { weekday: "short" }))}</small><b>${d.getDate()}</b></span>
    <span class="ev-main">
      ${tag}
      <b>${esc(e.title)}</b>
      <span class="ev-meta">${icon("clock", 13)}${esc(eventWhen(e))}</span>
      ${online ? `<span class="ev-meta ev-online">${icon("video", 13)}${esc(online)}</span>`
        : e.location_name ? `<span class="ev-meta">${icon("pin", 13)}${esc(e.location_name)}</span>` : ""}
    </span>
    <span class="ev-chev" aria-hidden="true">&rsaquo;</span>
  </button>`;
}

// One event: when and where, Who's going if it takes sign-ups, then what it is.
function eventView() {
  const e = companyEvents.find(x => x.id === openEventId);
  if (!e) {
    return hero("Event") + `<div class="ev"><div class="ev-card ev-note" style="${lit("red")}"><b>This event isn't on the calendar any more</b>
      <p><button type="button" class="ghost" data-view="events">Back to the Event Center</button></p></div></div>`;
  }
  const online = eventOnlineLabel(e);
  const join = e.meeting_url && /^https?:\/\//i.test(e.meeting_url) ? e.meeting_url : null;
  const maps = e.address || e.location_name;
  const kind = (EVENT_CATEGORIES.find(c => c[0] === e.category) || ["", "Company"])[1];
  const past = eventIsPast(e);

  return hero(e.title, eventWhen(e)) + `<div class="ev ev-detail" style="${eventAccent(e)}">
    <div class="ev-card">
      <div class="ev-tags"><span class="cab-tag">${esc(kind)}</span>
        ${eventTakesSignups(e) ? `<span class="cab-tag ev-quiet">${e.enrollment === "open" ? "Open sign-up" : "Private list"}</span>` : ""}
        ${e.is_published ? "" : `<span class="cab-tag ev-quiet">Draft — only admins see it</span>`}</div>
      <div class="ev-lines">
        <span class="ev-line strong">${icon("calendar", 15)}${esc(eventWhen(e))}</span>
        ${online ? `<span class="ev-line strong ev-online">${icon("video", 15)}${esc(online)}${
          join ? " — attend from anywhere" : " — the joining link hasn't been added yet"}</span>` : ""}
        ${e.location_name ? `<span class="ev-line">${icon("pin", 15)}${esc(e.location_name)}</span>` : ""}
        ${e.address ? `<span class="ev-line">${icon("map", 15)}${esc(e.address)}</span>` : ""}
      </div>
      ${join && !past ? `<a class="join ev-join" href="${esc(join)}" target="_blank" rel="noopener">${icon("video", 16)}Join the meeting</a>` : ""}
      <div class="ev-actions">
        ${past ? "" : `<button type="button" class="ev-link" data-ics="${esc(e.id)}">Add to my calendar &rsaquo;</button>`}
        ${maps ? `<a class="ev-link" href="https://maps.google.com/?q=${encodeURIComponent(maps)}" target="_blank" rel="noopener">Directions &nearr;</a>` : ""}
        ${e.link_url && /^https?:\/\//i.test(e.link_url)
          ? `<a class="ev-link" href="${esc(e.link_url)}" target="_blank" rel="noopener">More information &nearr;</a>` : ""}
      </div>
    </div>

    ${eventTakesSignups(e) ? eventGoingHtml(e) : ""}

    ${e.details || e.contact ? `<div class="group-title">About it</div>
      <div class="ev-card ev-about">
        ${e.details ? `<p>${esc(e.details).replace(/\n/g, "<br>")}</p>` : ""}
        ${e.contact ? `<span class="ev-line">${icon("person", 15)}Questions? ${esc(e.contact)}</span>` : ""}
      </div>` : ""}

    <p class="ev-foot">${past ? "This event has already happened."
      : "Add to my calendar downloads a calendar file. Open it and Outlook adds the event to your calendar."}</p>
  </div>`;
}

// "Signed up Sep 28", or "Added by Andrew Kendall, Sep 28".
function attendeeHow(a) {
  const day = new Date(a.added_at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (a.added_by && a.added_by === a.person_id) return `Signed up ${day}`;
  return a.added_by_name ? `Added by ${a.added_by_name}, ${day}` : `Added ${day}`;
}

// Who's going: your place on the list, the button, the list itself, and for
// an owner, adding people. Redrawn on its own after every change.
function eventGoingHtml(e) {
  const going = eventGoing(e);
  const mine = going.find(a => a.person_id === me.id);
  const past = eventIsPast(e);
  const open = e.enrollment === "open";
  const [title, line] = mine
    ? [past ? "You went" : "You're going",
       attendeeHow(mine) + (open && !past && mine.added_by === mine.person_id
         ? ". You can take yourself off until it's over." : ".")]
    : open
      ? [past ? "Sign-ups closed" : "Open enrollment",
         past ? "This event is over, so the list can't change." : "Anyone can sign up. You're not on the list yet."]
      : ["Private enrollment", "An owner puts people on this list. Ask the training department if you should be on it."];

  return `<section id="evGoing" data-event-box="${esc(e.id)}">
    <div class="group-title">Who's going<span class="ev-count">${going.length} ${going.length === 1 ? "person" : "people"}</span></div>
    <div class="ev-card ev-going-card">
      <div class="ev-status${mine ? " in" : ""}">${icon(mine ? "checkCircle" : open ? "userPlus" : "lock", 20)}
        <span><b>${title}</b><span>${esc(line)}</span></span></div>
      ${open && !past ? (mine
        ? `<button type="button" class="ev-quiet-btn" data-ev-act="leave">Take me off the list</button>`
        : `<button type="button" class="ev-signup" data-ev-act="signup">Sign me up</button>`) : ""}
      <span class="msg"></span>
      ${going.length ? `<ul class="ev-people">${going.map(a => `<li>
          <span class="ev-initials">${esc(initials(a.person_name || "?"))}</span>
          <span class="ev-who"><b>${esc(a.person_name || "Someone")}</b>${a.person_id === me.id ? `<span class="cab-tag ev-going">You</span>` : ""}
            <small>${esc(attendeeHow(a))}</small></span>
          ${isOwner() ? `<button type="button" class="ev-remove" data-ev-act="remove" data-person="${esc(a.person_id)}"
              title="Take ${esc(a.person_name || "them")} off the list">Take off</button>` : ""}
        </li>`).join("")}</ul>`
        : `<p class="ev-empty">${isOwner() ? "Nobody yet. Add people below."
            : open ? "Nobody yet. Be the first." : "Nobody yet."}</p>`}
      ${isOwner() ? `<div class="ev-add">
          <label for="evAddSearch">Add people</label>
          <input id="evAddSearch" type="search" class="search" data-ev-search placeholder="Search by name or location" autocomplete="off">
          <div class="ev-results" id="evAddResults">${eventCandidatesHtml(e, "")}</div>
        </div>` : ""}
    </div>
    <p class="ev-foot">${open
      ? "Open enrollment: anyone can sign themselves up, or take themselves off, until it's over." + (isOwner() ? " Owners can add or take off anyone." : "")
      : "Private enrollment: only owners put people on this list or take them off."}</p>
  </section>`;
}

// Everyone with an account who hasn't left and isn't on the list yet, for an
// owner to add. Owners read every profile (0021), so `people` is everyone.
function eventCandidatesHtml(e, query) {
  const on = new Set(eventGoing(e).map(a => a.person_id));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = people
    .filter(p => !p.deactivated_at && !on.has(p.id))
    .filter(p => {
      const hay = `${p.full_name || ""} ${p.email || ""} ${locations[p.location_id] || ""}`.toLowerCase();
      return words.every(w => hay.includes(w));
    })
    .sort((a, b) => (a.full_name || a.email || "").localeCompare(b.full_name || b.email || ""));
  if (!words.length) return `<p class="ev-hint">Type a name or a location to find people.</p>`;
  if (!matches.length) return `<p class="ev-hint">Nobody matches${on.size ? " who isn't already on the list" : ""}.</p>`;
  return matches.slice(0, 8).map(p => `<div class="ev-result">
      <span><b>${esc(p.full_name || p.email)}</b><small>${esc(locations[p.location_id] || "")}</small></span>
      <button type="button" data-ev-act="add" data-person="${esc(p.id)}">Add</button>
    </div>`).join("") + (matches.length > 8 ? `<p class="ev-hint">${matches.length - 8} more — keep typing.</p>` : "");
}

function redrawGoing(message, isError) {
  const box = $("evGoing");
  const e = companyEvents.find(x => x.id === openEventId);
  if (!box || !e) return;
  const query = ($("evAddSearch") || {}).value || "";
  box.outerHTML = eventGoingHtml(e);
  if (query && $("evAddSearch")) {
    $("evAddSearch").value = query;
    $("evAddResults").innerHTML = eventCandidatesHtml(e, query);
  }
  // The row lists count too.
  if (message) speak($("evGoing"), message, isError);
}

$("view").addEventListener("input", (event) => {
  if (!event.target.matches("[data-ev-search]")) return;
  const e = companyEvents.find(x => x.id === openEventId);
  if (e) $("evAddResults").innerHTML = eventCandidatesHtml(e, event.target.value);
});

$("view").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-ev-act]");
  if (!button) return;
  const e = companyEvents.find(x => x.id === openEventId);
  if (!e) return;
  const act = button.dataset.evAct;
  const person = act === "signup" || act === "leave" ? me.id : button.dataset.person;
  const who = act === "add" ? (people.find(p => p.id === person) || {}).full_name
    : (eventGoing(e).find(a => a.person_id === person) || {}).person_name;

  if (act === "leave" && !confirm("Take yourself off the list? You can sign up again until the event is over.")) return;
  if (act === "remove" && !confirm(`Take ${who || "them"} off the list?`)) return;

  button.disabled = true;
  let error = null, refused = false;
  if (act === "signup" || act === "add") {
    ({ error } = await db.from("event_attendees").insert({ event_id: e.id, person_id: person }));
    // Already on it, from another tab: nothing went wrong.
    if (error && error.code === "23505") error = null;
  } else {
    const res = await db.from("event_attendees").delete()
      .eq("event_id", e.id).eq("person_id", person).select("event_id");
    error = res.error;
    refused = !error && !(res.data || []).length;
  }
  const loadError = await loadAttendees();
  button.disabled = false;

  if (error || refused) {
    const rule = act === "signup" ? "Sign-ups for this event have closed."
      : act === "leave" ? "Sign-ups for this event have closed, so the list can't change. Ask an owner."
      : "Only an owner can change this list.";
    return redrawGoing(error && !/row-level/i.test(error.message) ? error.message : rule, true);
  }
  redrawGoing(loadError ? "Saved, but the list couldn't be reloaded. Refresh the page to see it." : {
    signup: "You're on the list.", leave: "You're off the list.",
    add: `${who || "They"} ${who ? "is" : "are"} on the list.`, remove: `${who || "They"} ${who ? "is" : "are"} off the list.`
  }[act], !!loadError);
  if (act === "add" && $("evAddSearch")) $("evAddSearch").focus();
});

// "Online · Teams", or "Online" before the link exists. Matches
// CompanyEvent.onlineLabel in the app so both call it the same thing.
function eventOnlineLabel(e) {
  if (!e.is_online) return null;
  const host = (() => {
    try { return new URL(e.meeting_url).host.toLowerCase(); } catch { return ""; }
  })();
  if (host.includes("teams.microsoft") || host.includes("teams.live")) return "Online · Teams";
  if (host.includes("zoom.")) return "Online · Zoom";
  if (host.includes("meet.google")) return "Online · Google Meet";
  if (host.includes("webex")) return "Online · Webex";
  return "Online";
}

// iCalendar text: backslashes, commas, semicolons and newlines are escaped,
// and long lines are folded, as the format requires.
function icsText(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/;/g, "\\;")
    .replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsFold(line) {
  const out = [];
  while (line.length > 72) { out.push(line.slice(0, 72)); line = " " + line.slice(72); }
  out.push(line);
  return out.join("\r\n");
}

function downloadICS(e) {
  const zone = e.timezone || "America/Boise";
  const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${companyName()}//Event Center//EN`,
    "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:${e.id}@agri-service-app`,
    `DTSTAMP:${stamp(new Date().toISOString())}`
  ];

  if (e.all_day) {
    // All-day ends are exclusive in iCalendar: the day after the last day.
    const first = isoToWall(e.starts_at, zone).slice(0, 10);
    const last = dateOnly(isoToWall(eventEnd(e), zone).slice(0, 10));
    last.setDate(last.getDate() + 1);
    const after = `${last.getFullYear()}${pad2(last.getMonth() + 1)}${pad2(last.getDate())}`;
    lines.push(`DTSTART;VALUE=DATE:${first.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${after}`);
  } else {
    lines.push(`DTSTART:${stamp(e.starts_at)}`, `DTEND:${stamp(eventEnd(e))}`);
  }

  lines.push(`SUMMARY:${icsText(e.title)}`);
  // An online meeting's "where" is the platform, which is what a calendar
  // shows in its one-line preview. Same rule as AddToCalendar.swift.
  const join = e.meeting_url && /^https?:\/\//i.test(e.meeting_url) ? e.meeting_url : null;
  const where = e.is_online
    ? (eventOnlineLabel(e) || "Online").replace(/^Online · /, "") || "Online"
    : [e.location_name, e.address].filter(Boolean).join(", ");
  if (where) lines.push(`LOCATION:${icsText(where)}`);
  const notes = [join && `Join the meeting: ${join}`, e.details,
                 e.contact && `Contact: ${e.contact}`, e.link_url,
                 `From the ${companyName()} app`].filter(Boolean).join("\n\n");
  lines.push(`DESCRIPTION:${icsText(notes)}`);
  // The join link wins the URL slot: tapping the entry should open the
  // meeting, not a page about it.
  const url = join || (e.link_url && /^https?:\/\//i.test(e.link_url) ? e.link_url : null);
  if (url) lines.push(`URL:${url}`);
  lines.push("END:VEVENT", "END:VCALENDAR");

  const blob = new Blob([lines.map(icsFold).join("\r\n") + "\r\n"],
                        { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = (e.title.replace(/[^\w -]+/g, "").trim() || "event") + ".ics";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

$("view").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-ics]");
  if (!button) return;
  const e = companyEvents.find(x => x.id === button.dataset.ics);
  if (e) downloadICS(e);
});

HOW_IT_WORKS.events = () => [
  ["Adding one", [
    "Give it a name, a kind, a start and an end, and the location hosting it. Enter times as the clock reads where it's held: each phone shows them in its own time zone.",
    "<b>Showing in the app</b> set to No keeps it as a draft, faded here and seen only by admins. Yes puts it on everyone's calendar.",
    "Copy starts a new event from an old one, for something that comes around."]],
  ["Signing up", [
    "<b>Open</b> lets anyone sign themselves up. <b>Private</b> means owners add people. <b>None</b> is just a date on the calendar.",
    "<b>Who's going</b> opens the event's own list."]],
  ["Classes", [
    `A class on the ${cabGoto("classschedule", "Class Schedule")} shows here as an event too, marked as one. It's changed on the Class Schedule, and this follows.`]],
  ["Changing and deleting", [
    "A change shows the next time someone opens the Event Center.",
    "Delete takes it off everyone's Event Center, sign-ups and all. Anyone who added it to their own phone's calendar keeps their copy."]]
];
