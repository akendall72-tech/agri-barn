// Reminders
//
// The daily, weekly and monthly checklist everyone ticks, and the shared
// reminders an owner sets.

// ---- reminders -----------------------------------------------------------
//
// Period keys mirror ReminderStore.swift: the column is called week_start, but
// it means "the start of the period this tick belongs to", so a daily task
// keys off today and a monthly one off the 1st.

function dayKey(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function periodKey(cadence) {
  const now = new Date();
  if (cadence === "daily") return dayKey(now);
  if (cadence === "monthly") return dayKey(new Date(now.getFullYear(), now.getMonth(), 1));
  // Weeks start on Monday, as they do in the app.
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  return dayKey(monday);
}

function visibleTasks() {
  const done = (id, cadence) =>
    completions.some(c => c.task_id === id && c.week_start === periodKey(cadence));

  const shared = sharedTasks
    .filter(t => !hiddenTasks.includes(t.id))
    // Fleet check is only for the people who drive a vehicle (0111).
    .filter(t => t.ticked_by !== "fleet_check" || fvDrives())
    // The Safety Brief's and Safety Reports' only while the company has them (0176).
    .filter(t => (t.ticked_by !== "safety_brief" || companyHas("safety_desk")) && (t.ticked_by !== "safety_report" || companyHas("safety_reports")))
    .map(t => ({ id: t.id, kind: "weekly", title: t.title, detail: t.detail,
                 cadence: t.cadence || "weekly", ticksItself: ["safety_brief", "safety_report", "fleet_check"].includes(t.ticked_by),
                 ticker: t.ticked_by,
                 done: done(t.id, t.cadence || "weekly") }));

  const personal = personalTasks
    .map(t => ({ id: t.id, kind: "personal", title: t.title, detail: null,
                 cadence: t.cadence || "weekly",
                 done: done(t.id, t.cadence || "weekly") }));

  return shared.concat(personal);
}

function remindersView() {
  const items = visibleTasks();
  const outstanding = items.filter(t => !t.done).length;

  // Passing the month's Safety Brief, or sending a Safety Report, ticks that
  // reminder; it can't be ticked by hand (0080, 0082), so it links to the
  // brief or the form instead of a box.
  const list = items.map(t => t.ticksItself ? `
    <div class="task">
      <span class="sd-tick${t.done ? " on" : ""}" aria-label="${t.done ? "Done" : "Not done yet"}">${t.done ? "✓" : ""}</span>
      <span>
        <b class="${t.done ? "done" : ""}">${esc(t.title)}</b>
        ${t.detail ? `<br><span class="note">${esc(t.detail)}</span>` : ""}
        <br>${t.ticker === "fleet_check" ? `<button type="button" class="linkish" data-view="fleet">${t.done
            ? "Done: your vehicles are checked this week" : "Open the Fleet Center. It ticks itself when you check your vehicles"} &rsaquo;</button>`
          : t.ticker === "safety_report" ? `<button type="button" class="linkish" data-view="safetyform">${t.done
            ? `Done: you sent a Safety Report this ${t.cadence === "daily" ? "day" : t.cadence === "monthly" ? "month" : "week"}`
            : "Open the Safety Report form. It ticks itself when you send one"} &rsaquo;</button>` : (() => {
          // Straight to this month's brief, or the Safety Desk if it isn't up yet.
          const current = deskBriefs().find(x => x.month === briefThisMonth());
          return `<button type="button" class="linkish" ${current ? `data-view="safetybrief" data-brief="${esc(current.id)}"`
            : `data-view="safetydesk"`}>${t.done ? "Done: you passed this month's Safety Brief"
            : current ? "Open this month's Safety Brief. It ticks itself when you pass" : "Open the Safety Desk. It ticks itself when you pass this month's brief"} &rsaquo;</button>`;
        })()}
      </span>
    </div>` : `
    <div class="task">
      <input type="checkbox" data-task="${esc(t.id)}" data-kind="${t.kind}"
             data-cadence="${t.cadence}" ${t.done ? "checked" : ""}>
      <span>
        <b class="${t.done ? "done" : ""}">${esc(t.title)}</b>
        ${t.detail ? `<br><span class="note">${esc(t.detail)}</span>` : ""}
        <br><span class="cadence">${esc(t.cadence)}${
          t.kind === "personal" ? " · yours" : ""}</span>
      </span>
    </div>`).join("") || `<p class="note">Nothing on the list.</p>`;

  const hidden = sharedTasks.filter(t => hiddenTasks.includes(t.id));

  return hero("Reminders",
      outstanding ? `${outstanding} still to do.` : "All caught up.")
    + `<div class="card">${list}</div>`
    + (hidden.length ? `<div class="card">
        <h2>Hidden shared reminders</h2>
        ${hidden.map(t => `<div class="task">
          <span><b>${esc(t.title)}</b></span>
          <button class="ghost" style="margin-left:auto"
                  data-unhide="${esc(t.id)}">Show again</button>
        </div>`).join("")}
      </div>` : "");
}

$("view").addEventListener("change", async (event) => {
  const box = event.target.closest("input[type=checkbox][data-task]");
  if (!box) return;

  const { task, kind, cadence } = box.dataset;
  const key = periodKey(cadence);
  box.disabled = true;

  if (box.checked) {
    const { error } = await db.from("task_completions")
      .insert({ task_id: task, task_kind: kind, week_start: key });
    if (error) { alert(error.message); box.checked = false; box.disabled = false; return; }
    completions.push({ task_id: task, week_start: key });
  } else {
    const { error } = await db.from("task_completions")
      .delete().eq("task_id", task).eq("week_start", key);
    if (error) { alert(error.message); box.checked = true; box.disabled = false; return; }
    completions = completions.filter(c =>
      !(c.task_id === task && c.week_start === key));
  }

  showView("reminders");
});

$("view").addEventListener("click", async (event) => {
  const unhide = event.target.closest("[data-unhide]");
  if (!unhide) return;
  const { error } = await db.from("hidden_shared_tasks")
    .delete().eq("task_id", unhide.dataset.unhide);
  if (error) return alert(error.message);
  hiddenTasks = hiddenTasks.filter(id => id !== unhide.dataset.unhide);
  showView("reminders");
});

// ---------------------------------------------------------------- shared reminders
//
// Admin → Reminders, in the cab look: the reminders everyone gets, under
// Daily, Weekly and Monthly as the app lists them, each a card with Edit, Hide
// or Show and Delete, and arrows to move it up or down its list. A reminder
// opens on its own, beside how a phone shows it. Only owners change them; the
// database decides (a refused change comes back with no rows).

const CADENCES = [
  ["daily", "Daily", "Starts unticked every morning"],
  ["weekly", "Weekly", "Starts unticked every Monday"],
  ["monthly", "Monthly", "Starts unticked on the 1st"]
];

// The reminders that tick themselves (0080, 0082, 0111), and the feature each belongs to.
const RM_TICKERS = {
  safety_brief: { says: "Ticks itself when someone passes the month's Safety Brief", feature: "safety_desk", name: "the Safety Desk" },
  safety_report: { says: "Ticks itself when someone sends a Safety Report", feature: "safety_reports", name: "Safety Reports" },
  fleet_check: { says: "Ticks itself when someone checks their vehicles. Only people who drive a fleet vehicle see it", feature: null }
};

let rmOpen = null, rmFilter = "all", rmJust = null, rmSaid = null, rmScroll = 0;

const RM_FILTERS = {
  all: () => true,
  showing: (r) => r.is_active,
  hidden: (r) => !r.is_active,
  ticks: (r) => !!r.ticked_by
};
const rmCadence = (r) => r.cadence || "weekly";
const rmShown = () => allSharedTasks.filter(RM_FILTERS[rmFilter] || RM_FILTERS.all);
const rmFind = (id) => allSharedTasks.find(r => r.id === id);
const rmSaidHtml = () => rmSaid ? `<p class="msg ${rmSaid.bad ? "error" : "ok"}" role="status">${esc(rmSaid.text)}</p>` : `<p class="msg" role="status"></p>`;

function renderSharedReminders() {
  const box = $("remindersAdmin");
  if (!box) return;
  box.innerHTML = `<div class="sx cab-admin rmx" style="${lit("amber")}">${rmOpen ? rmEditorHtml() : rmHomeHtml()}</div>`;
  rmSaid = null;
}

function rmHomeHtml() {
  const all = allSharedTasks, showing = all.filter(r => r.is_active).length;
  const hidden = all.length - showing, ticks = all.filter(r => r.ticked_by).length;
  const tile = (key, label, value, sub, colour, hot) => cabTile(label, value, sub,
    { colour, data: `data-rm-filter="${key}"`, on: rmFilter === key, hot });
  const shown = rmShown();
  return `
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">App content · Reminders</span>
        <h2>Reminders at ${esc(companyName())}</h2>
        <p>The checklist everyone at ${esc(companyName())} ticks off in Reminders, in the app and on this page, each day,
          week or month. A change reaches phones the next time Reminders opens. People's own reminders are theirs and
          aren't listed here.</p>
      </div>
      <button type="button" class="pg-new" data-rm-act="new">${icon("plus", 17)}Add a reminder</button>
    </section>
    <div class="sx-tiles" style="--n:4">
      ${tile("showing", "Showing", showing, "On everyone's list", "green")}
      ${tile("hidden", "Not showing", hidden, hidden ? "Off every phone, kept here" : "None switched off", "amber", hidden > 0)}
      ${tile("ticks", "Tick themselves", ticks, "Done by doing the thing", "teal")}
      ${tile("all", "Every reminder", all.length, "Showing or not", "steel")}
    </div>

    <section class="sx-panel" style="${lit("amber")}">
      <header><h3>The list</h3><span>${shown.length === all.length ? all.length : `${shown.length} of ${all.length}`}</span></header>
      <div class="cs-flash cab-said" id="rmListMsg">${rmSaidHtml()}</div>
      ${CADENCES.map(([c, name, resets]) => {
        const here = shown.filter(r => rmCadence(r) === c);
        return here.length ? `<h4 class="cs-month">${name} · ${resets.toLowerCase()}</h4>
          <div class="cs-list">${here.map((r, i) => rmRowHtml(r, i, here.length)).join("")}</div>` : "";
      }).join("") || `<p class="sx-empty">${all.length ? "None of them. Every reminder shows the lot."
        : "No shared reminders yet. <b>Add a reminder</b> starts the list."}</p>`}
    </section>`;
}

function rmRowHtml(r, at, count) {
  const t = RM_TICKERS[r.ticked_by], off = t && t.feature && !companyHas(t.feature);
  return `<div class="cs-class cab-item${r.is_active ? "" : " cs-draft"}${rmJust === r.id ? " cs-just" : ""}" data-rm="${esc(r.id)}">
    <span class="cab-well" aria-hidden="true">${icon(t ? "checkCircle" : "reminders", 20)}</span>
    <div class="cs-main">
      <div class="cs-head"><b class="cs-title">${esc(r.title)}</b>
        ${r.is_active ? "" : `<span class="cab-tag cs-tag-draft">Not showing</span>`}
        ${t ? `<span class="cab-tag cab-tag-teal">Ticks itself</span>` : ""}
        ${off ? `<span class="cab-tag cab-tag-off">${esc(t.name)} is off</span>` : ""}</div>
      ${r.detail ? `<div class="cs-where-line">${esc(r.detail)}</div>` : ""}
      ${t ? `<div class="cs-facts">${esc(t.says)}.${off ? ` ${esc(t.name[0].toUpperCase() + t.name.slice(1))} is switched off on Admin → Features, so nobody sees this.` : ""}</div>` : ""}
    </div>
    <div class="cs-actions">
      <span class="cab-move">
        <button type="button" class="pdf cab-arrow" data-rm-move="up"${at === 0 ? " disabled" : ""} aria-label="Move ${esc(r.title)} up">&uarr;</button>
        <button type="button" class="pdf cab-arrow" data-rm-move="down"${at === count - 1 ? " disabled" : ""} aria-label="Move ${esc(r.title)} down">&darr;</button>
      </span>
      <button type="button" class="pdf" data-rm-act="edit">Edit</button>
      <button type="button" class="pdf" data-rm-act="toggle">${r.is_active ? "Hide" : "Show"}</button>
      <button type="button" class="pdf danger" data-rm-act="delete">Delete</button>
    </div>
  </div>`;
}

function rmEditorHtml() {
  const r = rmOpen === "new" ? null : rmFind(rmOpen);
  const d = r || { title: "", detail: "", cadence: "weekly", is_active: true };
  const t = r && RM_TICKERS[r.ticked_by];
  const option = (name, value, on, title, sub) => `<label class="cs-who-option"><input type="radio" name="${name}" value="${value}"${on ? " checked" : ""}>
    <span><b>${title}</b><small>${sub}</small></span></label>`;
  return `<button type="button" class="cab-back" data-rm-act="cancel">${icon("chevronLeft", 16)}All reminders</button>
    <section class="sx-panel cs-form" id="rmEditor" style="${lit(r ? "amber" : "green")}">
      <header><h3>${r ? "Change the reminder" : "Add a reminder"}</h3>
        <span>${r ? (r.is_active ? "Showing" : "Not showing") : `For everyone at ${esc(companyName())}`}</span></header>
      <div class="cab-split">
        <div>
          <h4>The reminder</h4>
          <div class="fields">
            <div class="wide"><label for="rmTitle">What to do</label>
              <input id="rmTitle" type="text" maxlength="120" value="${esc(d.title)}" placeholder="Walk the shop floor"></div>
            <div class="wide"><label for="rmDetail">A line under it (optional)</label>
              <input id="rmDetail" type="text" maxlength="300" value="${esc(d.detail || "")}" placeholder="Look for leaks, trip hazards and blocked exits."></div>
          </div>
          ${t ? `<p class="note">${esc(t.says)}, so it can't be ticked by hand.</p>` : ""}
          <h4>How often</h4>
          <div class="cab-choices">${CADENCES.map(([c, name, resets]) => option("rmCadence", c, rmCadence(d) === c, name, resets)).join("")}</div>
          <h4>Who sees it</h4>
          <div class="cab-choices">
            ${option("rmShowing", "yes", d.is_active, "Everyone", r && r.ticked_by === "fleet_check" ? "Everyone who drives a fleet vehicle" : "On every phone's list")}
            ${option("rmShowing", "no", !d.is_active, "Nobody yet", "Kept here, off every phone, until you show it")}
          </div>
        </div>
        <aside class="cab-preview"><h4>How it looks</h4><div id="rmPreview">${rmPreviewHtml(d)}</div>
          <p class="note">On the list in Reminders, in the app and on this page.</p></aside>
      </div>
      <div class="row cs-save" id="rmSaveRow">
        <button type="button" data-rm-act="save" id="rmSaveBtn">${r ? "Save" : "Add the reminder"}</button>
        <button type="button" class="ghost" data-rm-act="cancel">Cancel</button>
        ${r ? `<button type="button" class="ghost danger" data-rm-act="delete">Delete</button>` : ""}
        <span class="msg" role="status"></span>
      </div>
    </section>`;
}

// What the open reminder's boxes say now, or null before they're drawn.
function rmRead() {
  const title = $("rmTitle");
  if (!title) return null;
  const pick = (name) => (document.querySelector(`#rmEditor input[name="${name}"]:checked`) || {}).value;
  return { title: title.value.trim(), detail: $("rmDetail").value.trim() || null,
    cadence: pick("rmCadence") || "weekly", is_active: pick("rmShowing") !== "no" };
}

function rmPreviewHtml(d) {
  const r = rmOpen === "new" ? null : rmFind(rmOpen), t = r && RM_TICKERS[r.ticked_by];
  const name = (CADENCES.find(([c]) => c === rmCadence(d)) || CADENCES[1])[1];
  return `<div class="rm-phone${d.is_active ? "" : " off"}"><small>${name}</small>
    <div class="rm-phone-row"><i></i><span><b>${esc(d.title || "What to do")}</b>${d.detail ? `<span>${esc(d.detail)}</span>` : ""}
      ${t ? `<em>${esc(t.says.split(".")[0])}</em>` : ""}</span></div></div>
    ${d.is_active ? "" : `<p class="note">Not showing: nobody sees it yet.</p>`}`;
}

// Anything typed or picked since the reminder opened.
function rmChanged() {
  const now = rmRead();
  if (!now) return false;
  const r = rmOpen === "new" ? null : rmFind(rmOpen);
  const was = r ? { title: r.title, detail: r.detail || null, cadence: rmCadence(r), is_active: r.is_active }
    : { title: "", detail: null, cadence: "weekly", is_active: true };
  return JSON.stringify(now) !== JSON.stringify(was);
}

function rmOpenEditor(id) {
  rmScroll = window.scrollY;
  rmOpen = id;
  renderSharedReminders();
  window.scrollTo(0, 0);
  const title = $("rmTitle");
  if (title && id === "new") title.focus();
}

// Back to the list, the reminder lit and what happened said above it.
function rmBack(id, text, bad) {
  rmOpen = null;
  rmJust = id || null;
  rmSaid = text ? { text, bad: !!bad } : null;
  const r = id && rmFind(id);
  if (r && !(RM_FILTERS[rmFilter] || RM_FILTERS.all)(r)) rmFilter = "all";
  renderSharedReminders();
  const row = id && document.querySelector(`#remindersAdmin [data-rm="${CSS.escape(id)}"]`);
  if (row) row.scrollIntoView({ block: "center" }); else window.scrollTo(0, rmScroll);
  setTimeout(() => { rmJust = null; }, 2500);
}

// A refused change comes back with no rows and no error.
const rmRefused = (error) => error
  ? (/row-level|permission/i.test(error.message) ? "Only an owner changes the shared reminders." : error.message)
  : "Not saved: only an owner changes the shared reminders.";

async function rmSave(button) {
  const row = $("rmSaveRow"), say = (text, bad) => speak(row, text, bad);
  const r = rmOpen === "new" ? null : rmFind(rmOpen);
  const fields = rmRead();
  if (!fields.title) { $("rmTitle").focus(); return say("Say what to do.", true); }
  button.disabled = true;
  say("Saving…", false);
  const next = Math.max(0, ...allSharedTasks.map(x => Number(x.sort_order) || 0)) + 10;
  const { data, error } = r
    ? await db.from("weekly_tasks").update(fields).eq("id", r.id).select()
    : await db.from("weekly_tasks").insert({ ...fields, sort_order: next }).select();
  button.disabled = false;
  if (error || !(data || []).length) return say(rmRefused(error), true);
  await loadAll();
  rmBack(data[0].id, r
    ? `Saved “${fields.title}”. ${fields.is_active ? "Phones show the change the next time Reminders opens." : "It isn't on anyone's list."}`
    : fields.is_active ? `Added “${fields.title}” to everyone's list.` : `Added “${fields.title}”. It isn't showing yet: Show puts it on everyone's list.`);
}

async function rmToggle(r) {
  const { data, error } = await db.from("weekly_tasks").update({ is_active: !r.is_active }).eq("id", r.id).select();
  if (error || !(data || []).length) return rmBack(r.id, rmRefused(error), true);
  await loadAll();
  rmBack(r.id, r.is_active ? `“${r.title}” is off every phone. Show puts it back.` : `“${r.title}” is on everyone's list again.`);
}

async function rmDelete(r) {
  const t = RM_TICKERS[r.ticked_by];
  if (!confirm(`Delete “${r.title}” from every phone?${t ? ` ${t.says}; once it's gone, nobody gets this reminder.` : ""}\n\nThis can't be undone. Hide can be.`)) return;
  const { data, error } = await db.from("weekly_tasks").delete().eq("id", r.id).select();
  if (error || !(data || []).length) {
    if (rmOpen) return speak($("rmSaveRow"), rmRefused(error).replace("Not saved", "Not deleted"), true);
    return rmBack(r.id, rmRefused(error).replace("Not saved", "Not deleted"), true);
  }
  await loadAll();
  rmBack(null, `Deleted “${r.title}”.`);
}

// Moves a reminder past the one above or below it in its list as shown,
// numbering the whole list again so two that share a number still move.
async function rmMove(r, way) {
  const here = rmShown().filter(x => rmCadence(x) === rmCadence(r));
  const other = here[here.indexOf(r) + (way === "up" ? -1 : 1)];
  if (!other) return;
  const order = allSharedTasks.slice();
  const a = order.indexOf(r), b = order.indexOf(other);
  order[a] = other; order[b] = r;
  const moves = order.map((x, i) => ({ x, n: (i + 1) * 10 })).filter(({ x, n }) => Number(x.sort_order) !== n);
  const results = await Promise.all(moves.map(({ x, n }) => db.from("weekly_tasks").update({ sort_order: n }).eq("id", x.id).select("id")));
  const failed = results.find(res => res.error || !(res.data || []).length);
  await loadAll();
  if (failed) return rmBack(r.id, rmRefused(failed.error).replace("Not saved", "Not moved"), true);
  rmBack(r.id, null);
}

$("admin").addEventListener("click", async (event) => {
  const t = event.target;
  if (!t.closest || !t.closest("#remindersAdmin")) return;
  const tile = t.closest("[data-rm-filter]");
  if (tile) {
    const key = tile.dataset.rmFilter;
    rmFilter = rmFilter === key && key !== "all" ? "all" : key;
    return renderSharedReminders();
  }
  const move = t.closest("[data-rm-move]");
  const button = move || t.closest("[data-rm-act]");
  if (!button || button.disabled) return;
  const card = button.closest("[data-rm]");
  const r = card ? rmFind(card.dataset.rm) : rmOpen && rmOpen !== "new" ? rmFind(rmOpen) : null;
  if (move) { button.disabled = true; return rmMove(r, move.dataset.rmMove); }
  switch (button.dataset.rmAct) {
    case "new": return rmOpenEditor("new");
    case "edit": return rmOpenEditor(r.id);
    case "toggle": button.disabled = true; return rmToggle(r);
    case "delete": return r && rmDelete(r);
    case "save": return rmSave(button);
    case "cancel":
      if (rmChanged() && !confirm("Leave without saving? What you've changed here will be lost.")) return;
      return rmBack(rmOpen === "new" ? null : rmOpen, null);
  }
});

// The phone's list follows what's typed and picked.
["input", "change"].forEach(type => $("admin").addEventListener(type, (event) => {
  if (!event.target.closest || !event.target.closest("#rmEditor")) return;
  const d = rmRead(), box = $("rmPreview");
  if (d && box) box.innerHTML = rmPreviewHtml(d);
  const save = $("rmSaveBtn");
  if (save && rmOpen === "new") save.textContent = d.is_active ? "Add the reminder" : "Add it, not showing";
}));

HOW_IT_WORKS.reminders = () => [
  ["What they are", [
    "The reminders everyone at the company shares, on their list in the app. Each person ticks their own.",
    "Anyone can add reminders of their own too. Those are private, so they aren't listed here."]],
  ["Daily, weekly, monthly", [
    "A daily one starts unticked every morning, a weekly one every Monday, and a monthly one on the 1st.",
    "The app lists them under those three, in the order here. The arrows move one up or down its list."]],
  ["Some tick themselves", [
    `Doing the thing ticks it: ${[companyHas("safety_desk") && "the Safety Brief", companyHas("safety_reports") && "sending a Safety Report", "the weekly fleet check"].filter(Boolean).join(", ")}. Those can't be ticked by hand.`,
    `One whose feature is switched off on ${cabGoto("features", "Features")} shows to nobody.`]],
  ["Hide or delete", [
    "<b>Hide</b> takes one off every phone and keeps it here, for something seasonal. <b>Show</b> puts it back.",
    "<b>Delete</b> is for good. Anyone who had hidden it on their own list loses that too."]],
  ["When it reaches people", [
    "The next time they open the app with signal. A reminder made here isn't a notification by itself."]]
];
