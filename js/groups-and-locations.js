// Groups & Locations
//
// The admin tab for locations and the groups people belong to.

// ---------------------------------------------------------------- groups & locations
//
// Both lists are company-wide, so only an owner can change them (migration
// 0029). A group or location can be switched off, which takes it out of the lists
// people pick from without touching anything already recorded against it, or
// deleted, which is for mistakes and things that are truly gone.

// "Service Writers" -> "service_writers" for a group, "Walla Walla" ->
// "walla-walla" for a location, matching the ids already in use. The id never
// changes after it's made, so renaming later is safe.
function slugify(text, separator) {
  return text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, separator)
    .split(separator).filter(Boolean).join(separator);
}

const nextSortOrder = (rows) =>
  rows.reduce((max, r) => Math.max(max, r.sort_order || 0), 0) + 10;

const needsMigration = (error) =>
  /is_active|timezone|delete_group|schema cache|does not exist/i.test(error.message)
    ? "Run migration 0029_manage_groups_locations.sql in the SQL editor first, then reload this page."
    : error.message.includes("row-level") ? "Only an owner can change these." : error.message;

const showingSelect = (on) => `
  <select data-o="is_active">
    <option value="yes"${on ? " selected" : ""}>Showing</option>
    <option value="no"${on ? "" : " selected"}>Switched off</option>
  </select>`;

// The one line whose editor is open: "group:sales" or "shop:pasco".
let ogOpen = null;

function ogRow(kind, r, n, all, cells, editor) {
  const on = r.is_active !== false, key = `${kind}:${r.id}`, open = ogOpen === key;
  return `<tr class="${on ? "" : "off"}${open ? " open" : ""}">
      ${cells}
      <td>${on ? `<span class="badge b-current">Showing</span>` : `<span class="badge">Switched off</span>`}</td>
      <td class="pl-do"><span class="cab-actions" data-og-row="${esc(key)}">
        ${cabArrows("data-og-move", r.name, n === 0, n === all.length - 1)}${cabEdit(`data-og-edit="${esc(key)}"`, open)}</span></td>
    </tr>
    ${open ? `<tr class="editor"><td colspan="5"><div data-${kind}="${esc(r.id)}">${editor()}</div></td></tr>` : ""}`;
}

function renderOrg() {
  const groupBox = $("groupList");
  const shopBox = $("shopList");
  if (!groupBox || !shopBox) return;
  const showing = (rows) => rows.filter(r => r.is_active !== false).length;
  const counted = (rows) => `${showing(rows)} showing${rows.length > showing(rows) ? `, ${rows.length - showing(rows)} switched off` : ""}`;

  // Locations people are listed at that none here answers to (0132): their people are on no
  // location's lists until one does.
  const nowhere = tsPeople.filter(t => !storeLocation(t.store));
  const unmatched = [...new Set(nowhere.map(t => t.store || "(blank)"))].sort();
  const unplaced = people.filter(p => !p.location_id && !p.deactivated_at).length;
  $("orgTiles").innerHTML = `<div class="sx-tiles" style="--n:4">
    ${cabTile("Locations", sxNum(showing(allLocations)), "to pick from", { colour: "slate" })}
    ${cabTile("Groups", sxNum(showing(workGroups)), "departments to pick from", { colour: "teal" })}
    ${cabTile("No location", sxNum(unplaced), unplaced === 1 ? "account without one" : "accounts without one", { colour: unplaced ? "amber" : "green" })}
    ${cabTile("Not matched", sxNum(nowhere.length), nowhere.length ? "on the People list, at a location not here" : "Everyone's location is one of these",
      { colour: nowhere.length ? "red" : "green", hot: nowhere.length > 0 })}
  </div>`;

  $("groupCount").textContent = counted(workGroups);
  groupBox.innerHTML = workGroups.length ? `<div class="lc-scroll grows"><table class="lc-table cab-list">
    <thead><tr><th>#</th><th>Group</th><th>People in it</th><th>Showing</th><th></th></tr></thead>
    <tbody>${workGroups.map((g, n) => ogRow("group", g, n, workGroups,
      `<td>${n + 1}</td><td><b>${esc(g.name)}</b></td><td>${people.filter(p => (p.groups || []).includes(g.id)).length}</td>`, () => `
        <div class="fields">
          <div><label>Name</label><input type="text" data-o="name" value="${esc(g.name)}"></div>
          <div><label>In the lists people pick from</label>${showingSelect(g.is_active !== false)}</div>
        </div>
        <div class="row">
          <button data-act="save-group">Save the group</button>
          <button class="ghost" data-act="delete-group">Delete it</button>
          <span class="msg"></span>
        </div>`)).join("")}</tbody></table></div>` : `<p class="sx-empty">No groups yet.</p>`;

  $("shopCount").textContent = counted(allLocations);
  shopBox.innerHTML = (unmatched.length ? `<p class="cq-unmatched">${icon("warning", 15)}<span>The People list has ${unmatched.map(st =>
      `<b>${esc(st)}</b> (${nowhere.filter(t => (t.store || "(blank)") === st).length})`).join(", ")}, and no
      location here answers to ${unmatched.length === 1 ? "it" : "them"}, so those people are on no location's lists. Add the name under
      <b>Other names</b> on the location it means, or give them a location on the People list.</span></p>` : "")
    + (allLocations.length ? `<div class="lc-scroll grows"><table class="lc-table cab-list">
    <thead><tr><th>#</th><th>Location</th><th>People</th><th>Showing</th><th></th></tr></thead>
    <tbody>${allLocations.map((l, n) => {
      const kept = Array.isArray(l.ukg_names), zone = l.timezone || SHOP_ZONES[l.id] || "America/Boise";
      const zoneName = (EVENT_ZONES.find(z => z[0] === zone) || [zone, zone])[1];
      return ogRow("shop", l, n, allLocations,
        `<td>${n + 1}</td><td><b>${esc(l.name)}</b><small>${esc(zoneName)}${kept && l.ukg_names.length ? ` · also called ${esc(l.ukg_names.join(", "))}` : ""}</small></td>
         <td>${tsPeople.filter(t => storeLocation(t.store) === l.id).length} on the People list<small>${
           people.filter(p => p.location_id === l.id).length} with an account</small></td>`, () => `
        <div class="fields">
          <div><label>Name</label><input type="text" data-o="name" value="${esc(l.name)}"></div>
          <div><label>Time zone</label>
            <select data-o="timezone">${EVENT_ZONES.map(([v, label]) =>
              `<option value="${v}"${v === zone ? " selected" : ""}>${label}</option>`).join("")}</select></div>
          <div><label>In the lists people pick from</label>${showingSelect(l.is_active !== false)}</div>
          ${kept ? `<div class="wide"><label>Other names</label>
            <input type="text" data-o="ukg_names" value="${esc(l.ukg_names.join(", "))}" placeholder="Separated by commas">
            <p class="note" style="margin:6px 0 0">What the People list's upload or Microsoft 365 calls this location, when it isn't the
              name above. Renaming it adds the old name here by itself.</p></div>` : ""}
        </div>
        <div class="row">
          <button data-act="save-shop">Save the location</button>
          <button class="ghost" data-act="delete-shop">Delete it</button>
          <span class="msg"></span>
        </div>`);
    }).join("")}</tbody></table></div>` : `<p class="sx-empty">No locations yet.</p>`);

  const newZone = $("newShopZone");
  if (!newZone.options.length) {
    newZone.innerHTML = EVENT_ZONES.map(([v, label]) =>
      `<option value="${v}">${label}</option>`).join("");
  }
}

// The line beside a list's Add button, which outlives a redraw of the list.
const ogSay = (isGroup, text, bad) => speak($(isGroup ? "newGroupName" : "newShopName").closest(".row"), text, bad);

$("admin").addEventListener("click", async (event) => {
  const edit = event.target.closest("[data-og-edit]");
  if (edit) { ogOpen = ogOpen === edit.dataset.ogEdit ? null : edit.dataset.ogEdit; return renderOrg(); }
  const move = event.target.closest("[data-og-move]");
  if (!move) return;
  const [kind, ...rest] = move.closest("[data-og-row]").dataset.ogRow.split(":"), isGroup = kind === "group";
  const error = await moveInOrder(isGroup ? "groups" : "locations", isGroup ? workGroups : allLocations, rest.join(":"), move.dataset.ogMove);
  if (error) return ogSay(isGroup, needsMigration(error), true);
  await loadAll();
  renderOrg();
});

$("admin").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-act]");
  if (!button) return;
  const act = button.dataset.act;
  if (!["add-group", "save-group", "delete-group",
        "add-shop", "save-shop", "delete-shop"].includes(act)) return;

  // ---- adding
  if (act === "add-group" || act === "add-shop") {
    const isGroup = act === "add-group";
    const box = button.closest(".row");
    const nameInput = $(isGroup ? "newGroupName" : "newShopName");
    const name = nameInput.value.trim();
    if (!name) return speak(box, `Type the ${isGroup ? "group" : "location"}'s name first.`, true);

    const id = slugify(name, isGroup ? "_" : "-");
    const existing = isGroup ? workGroups : allLocations;
    if (!id) return speak(box, "That name needs some letters or numbers in it.", true);
    if (existing.some(r => r.id === id)) {
      return speak(box, `There's already one called that (id ${id}).`, true);
    }

    const row = { id, name, sort_order: nextSortOrder(existing), is_active: true };
    if (!isGroup) row.timezone = $("newShopZone").value;

    speak(box, "Adding…", false);
    const { data, error } = await db.from(isGroup ? "groups" : "locations").insert(row).select();
    if (error) return speak(box, needsMigration(error), true);
    if (!data || !data.length) return speak(box, "Nothing added: only an owner can add these.", true);

    nameInput.value = "";
    await loadAll();
    renderOrg();
    return speak(box, isGroup
      ? `Added ${name}. It's in the app's group lists the next time they're opened.`
      : `Added ${name}. People can pick it when they first sign in.`, false);
  }

  const isGroup = act.endsWith("-group");
  const box = button.closest(isGroup ? "[data-group]" : "[data-shop]");
  const id = isGroup ? box.dataset.group : box.dataset.shop;
  const table = isGroup ? "groups" : "locations";
  const record = (isGroup ? workGroups : allLocations).find(r => r.id === id);
  const get = (f) => box.querySelector(`[data-o="${f}"]`).value.trim();
  const count = isGroup
    ? people.filter(p => (p.groups || []).includes(id)).length
    : people.filter(p => p.location_id === id).length;

  // ---- deleting
  if (act === "delete-group") {
    if (!confirm(`Delete the ${record.name} group?\n\n` +
        `${count} ${count === 1 ? "person is" : "people are"} taken out of it. ` +
        `Requests already aimed at it stay as they are, and can still be seen ` +
        `by whoever asked and by admins.\n\n` +
        `To just stop people choosing it, switch it off instead.`)) return;
    speak(box, "Deleting…", false);
    const { error } = await db.rpc("delete_group", { target: id });
    if (error) return speak(box, needsMigration(error), true);
    await loadAll();
    return renderOrg();
  }

  if (act === "delete-shop") {
    if (!confirm(`Delete ${record.name}?\n\nThis only works for a location nothing ` +
        `belongs to yet, like one added by mistake. For a location that's closed, ` +
        `switch it off instead.`)) return;
    speak(box, "Deleting…", false);
    const { data, error } = await db.from("locations").delete().eq("id", id).select();
    if (error) {
      return speak(box, error.code === "23503"
        ? "People, lift plans or events belong to this location, so it can't be deleted. Switch it off instead."
        : needsMigration(error), true);
    }
    if (!data || !data.length) return speak(box, "Nothing deleted: only an owner can remove locations.", true);
    await loadAll();
    return renderOrg();
  }

  // ---- saving
  if (!get("name")) return speak(box, "It needs a name.", true);

  const update = {
    name: get("name"),
    is_active: get("is_active") === "yes"
  };
  if (!isGroup) update.timezone = get("timezone");
  // Before 0132 there's no such column, and no box.
  if (!isGroup && box.querySelector('[data-o="ukg_names"]')) {
    update.ukg_names = get("ukg_names").split(",").map(n => n.trim()).filter(Boolean);
  }

  speak(box, "Saving…", false);
  const { data, error } = await db.from(table).update(update).eq("id", id).select();
  if (error) return speak(box, needsMigration(error), true);
  if (!data || !data.length) return speak(box, "Nothing changed: only an owner can edit these.", true);

  ogOpen = null;
  await loadAll();
  renderOrg();
  ogSay(isGroup, `Saved ${update.name}. Phones pick it up the next time the app is opened.`, false);
});

HOW_IT_WORKS.org = () => [
  ["What a location decides", [
    "<b>Whose records an admin sees.</b> A location admin looks after the people at their location: their training, lift plans, inspections, tools, vehicles and join slips. Owners see every location.",
    "<b>Its day.</b> The time zone says when its day starts, which the daily inspections go by, and it's the clock an event or a class held there is written in.",
    `Nobody picks their own location. It comes from the ${cabGoto("peoplelist", "People list")}, and an owner sets it on ${cabGoto("people", "Accounts")} for anyone the list has none for.`]],
  ["Names, and other names", [
    "Renaming a location is safe. Everything recorded against it stays with it, and everyone there sees the new name.",
    "The People list finds a location by its <b>name</b> or any of its <b>other names</b>. Add one when Microsoft 365 or your upload calls it something else, such as a store number. Capitals and punctuation don't matter.",
    "Renaming a location adds its old name to its other names by itself, so nobody falls off its lists.",
    "<b>Not matched</b> counts people whose location on the People list isn't any of these. They're on no location's lists until you add that name to the right one, or change theirs on the People list."]],
  ["Groups", [
    `Groups are the departments people put themselves in, in the app's settings.${companyHas("support_requests")
      ? " Someone sending a support request picks the groups it goes to." : ""}`,
    "Someone can be in more than one, or none. Renaming a group keeps everyone in it."]],
  ["Switching off, or deleting", [
    "<b>Switched off</b> takes a location or a group out of the lists people pick from. Anyone already in it stays, and so does everything recorded against it. Use it for a location that has closed.",
    `<b>Deleting a group</b> takes everyone out of it for good.${companyHas("support_requests") ? " Requests already sent to it stay, for whoever asked and for admins." : ""}`,
    "<b>Deleting a location</b> only works when nothing belongs to it, such as one added by mistake. If people, lift plans or events do, it's refused and says so."]],
  ["The order, and who can change it", [
    "The arrows set the order these are listed in wherever people pick one.",
    "Only owners can open this page. A change reaches phones the next time the app is opened."]]
];
