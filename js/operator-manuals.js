// Operator's Manuals (migration 0131)
//
// PDFs of machines' operator's manuals, each for one or more locations or for
// every location. Everyone finds them in the Support Center, under Special
// Tools: it opens on their own location's, and anyone can pick another, or
// every location, for a day working somewhere else (0166; before then each
// person saw only their own locations'). Owners add, change and remove them on
// the admin page's Operator's Manuals tab. The database decides who sees what;
// this only draws it.

// The most a PDF can be, and all storage together: the Supabase plan's, kept
// in core.js (PLAN_FILE_MB, PLAN_STORAGE_BYTES).
const MANUAL_MAX_MB = PLAN_FILE_MB;
const STORAGE_PLAN_BYTES = PLAN_STORAGE_BYTES;

let omManuals = [], omError = null, omNotSetUp = false, omStorage = null;
let omQuery = "", omPlace = null;
// The admin form: null, "new", or the id of the manual being changed.
let omEditing = null;

async function loadManuals() {
  if (!me) return;
  const { data, error } = await allRows(() => db.from("operator_manuals").select("*")
    .order("make").order("title").order("id"));
  omError = error ? error.message : null;
  omNotSetUp = !!error && /does not exist|schema cache/i.test(error.message);
  omManuals = error ? [] : data || [];
  if (isOwner() && !error) {
    const usage = await db.rpc("storage_in_use");
    omStorage = usage.error ? null : usage.data || [];
  }
}

// The locations to pick between: every active one, for everyone (0166).
function omPlaces() {
  return allLocations.filter(l => l.is_active !== false).map(l => l.id);
}
function omCurrentPlace() {
  const places = omPlaces();
  if (omPlace === "all" && places.length > 1) return "all";
  if (places.includes(omPlace)) return omPlace;
  return places.includes(profile && profile.location_id) ? profile.location_id : places.length > 1 ? "all" : places[0] || "all";
}
const omFor = (place) => omManuals.filter(m => place === "all" || m.everywhere || (m.location_ids || []).includes(place));
const omWhere = (m) => m.everywhere ? "Every location" : (m.location_ids || []).map(id => locations[id] || id).join(", ");

// ---- the Support Center's list -----------------------------------------------------

function manualsView() {
  const head = hero("Operator's Manuals", "The operator's manuals for the machines at your location, or pick another: open one to read, search or print it.");
  if (omNotSetUp) return head + `<div class="card"><p class="note" style="margin:0">Operator's manuals aren't switched on yet.</p></div>`;
  if (omError) return head + `<div class="card"><p class="error" style="margin:0">${esc(omError)}</p></div>`;
  const places = omPlaces(), place = omCurrentPlace();
  return head + `<div class="inv om">
    <div class="inv-bar">
      <input id="omSearch" class="search" type="search" placeholder="Search by machine, make or model" value="${esc(omQuery)}"
        aria-label="Search the manuals">
      ${places.length > 1 ? `<select id="omPlace" aria-label="Location">
        <option value="all"${place === "all" ? " selected" : ""}>Every location</option>
        ${places.map(id => `<option value="${esc(id)}"${place === id ? " selected" : ""}>${esc(locations[id] || id)}</option>`).join("")}
      </select>` : ""}
    </div>
    <div id="omList">${omListHtml()}</div>
  </div>`;
}

function omListHtml() {
  const place = omCurrentPlace();
  const words = omQuery.toLowerCase().split(/\s+/).filter(Boolean);
  const all = omFor(place);
  const shown = all.filter(m => words.every(w => [m.title, m.make, m.model, m.note].join(" ").toLowerCase().includes(w)));
  if (!all.length) {
    return `<p class="st-empty">No operator's manuals for ${esc(place === "all" ? "any location" : locations[place] || "your location")} yet.
      ${isOwner() ? "Add them on the admin page, under Operator's Manuals." : "The owners add them; ask your location admin if one's missing."}</p>`;
  }
  if (!shown.length) return `<p class="st-empty">Nothing matches “${esc(omQuery)}”.</p>`;
  const makes = [...new Set(shown.map(m => m.make || ""))].sort((a, b) => (a === "") - (b === "") || a.localeCompare(b));
  const showWhere = place === "all";
  return makes.map(make => {
    const here = shown.filter(m => (m.make || "") === make);
    return `<div class="cab-heading">${esc(make || "Other")}<span class="trail">${here.length} manual${here.length === 1 ? "" : "s"}</span></div>
      <div class="inv-list">${here.map(m => `<button type="button" class="cab-card inv-row om-row" data-om-open="${esc(m.id)}" style="${lit("teal")}">
          <span class="om-glyph">${icon("book", 20)}</span>
          <span class="inv-main"><b>${esc(m.title)}</b>
            <span>${esc([m.model, fileSize(m.file_size), showWhere || m.everywhere ? omWhere(m) : ""].filter(Boolean).join(" · "))}</span>
            ${m.note ? `<span>${esc(m.note)}</span>` : ""}</span>
          <span class="cab-tag">PDF</span><span class="cab-chev" aria-hidden="true">&nearr;</span>
        </button>`).join("")}</div>`;
  }).join("") + `<p class="st-empty om-foot">Each opens in a new tab, where you can search it, print it or save it.</p>`;
}

// Opened straight away so the browser doesn't take it for a pop-up, then pointed at the PDF.
async function omOpen(id) {
  const m = omManuals.find(x => x.id === id);
  if (!m) return;
  const tab = window.open("", "_blank");
  const { data, error } = await db.storage.from("operator-manuals").createSignedUrl(m.file_path, 3600);
  if (error || !data) { if (tab) tab.close(); return alert(error ? error.message : "The manual couldn't be opened."); }
  if (tab) tab.location = data.signedUrl; else window.location.href = data.signedUrl;
}

// ---- the admin page's tab ------------------------------------------------------------
//
// In the cab look: the manuals under their makes as cards, with Open, Edit and
// Remove on each, a location to narrow them to and a Find box. A manual opens
// on its own: its PDF dropped on a box, what it is, and where it shows, beside
// how it looks in the Support Center.

let omAdminPlace = "all", omAdminFind = "", omJust = null, omSaid = null, omScroll = 0;
// The PDF picked or dropped on the open manual, not uploaded until it's saved.
let omFile = null;

function renderManualsAdmin() {
  const box = $("manualsAdmin");
  if (!box) return;
  if (omNotSetUp) {
    box.innerHTML = `<div class="card"><p class="error">Run migration 0131_operator_manuals.sql in the SQL editor, then reload this page.</p></div>`;
    return;
  }
  box.innerHTML = `<div class="sx cab-admin omx" style="${lit("teal")}">${omEditing ? omFormHtml() : omHomeHtml()}</div>`;
  omSaid = null;
}

const omSaidHtml = () => omSaid ? `<p class="msg ${omSaid.bad ? "error" : "ok"}" role="status">${esc(omSaid.text)}</p>` : `<p class="msg" role="status"></p>`;

function omHomeHtml() {
  const used = (omStorage || []).reduce((t, b) => t + Number(b.bytes || 0), 0);
  const mine = (omStorage || []).find(b => b.bucket === "operator-manuals");
  const share = used / STORAGE_PLAN_BYTES;
  const places = allLocations.filter(l => l.is_active !== false);
  const has = (l) => omManuals.some(m => m.everywhere || (m.location_ids || []).includes(l.id));
  const missing = places.filter(l => !has(l));
  const makes = new Set(omManuals.map(m => m.make).filter(Boolean));
  const everywhere = omManuals.filter(m => m.everywhere).length;
  const pick = omAdminPlace !== "all" && omAdminPlace !== "everywhere" && !places.some(l => l.id === omAdminPlace) ? "all" : omAdminPlace;
  omAdminPlace = pick;
  return `
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">App content · Operator's Manuals</span>
        <h2>Operator's manuals</h2>
        <p>The machines' operator's manuals, as PDFs. Everyone finds them in the Support Center, in the app and on this page:
          it opens on their own location's, and anyone can pick another. Up to ${MANUAL_MAX_MB} MB each on the current Supabase plan.</p>
      </div>
      <button type="button" class="pg-new" data-om-act="new">${icon("plus", 17)}Add a manual</button>
    </section>
    <div class="sx-tiles" style="--n:${omStorage ? 4 : 3}">
      ${cabTile("Manuals", sxNum(omManuals.length), makes.size ? plural(makes.size, "make") : "None yet", { colour: "teal" })}
      ${cabTile("Every location", sxNum(everywhere), "Shown wherever someone works", { colour: "green" })}
      ${cabTile("Locations with one", `${places.length - missing.length}<small> of ${places.length}</small>`,
        missing.length ? esc(`${cmNames(missing.map(l => l.name))} ${missing.length === 1 ? "has" : "have"} none of their own`) : "Every location has a manual",
        { colour: missing.length ? "amber" : "slate", hot: missing.length > 0 && omManuals.length > 0 })}
      ${omStorage ? cabTile("Storage", `${Math.round(share * 100)}<small>%</small>`,
        esc(`${fileSize(used) || "0 KB"} of 1 GB in use, ${fileSize(mine ? Number(mine.bytes) : 0) || "none"} of it manuals`),
        { colour: share > 0.85 ? "red" : "steel", hot: share > 0.85 }) : ""}
    </div>
    ${share > 0.85 ? `<section class="sx-panel" style="${lit("red")}"><header><h3>Storage nearly full</h3></header>
      <p class="note">Remove old course versions or manuals, or move to Supabase's Pro plan, before the next big upload.</p></section>` : ""}
    ${omError ? `<section class="sx-panel" style="${lit("red")}"><p class="error">${esc(omError)}</p></section>` : ""}

    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>Manuals</h3><span id="omAdminCount">${omCountText()}</span>
        <span class="cab-bar">
          <select id="omAdminPlace" aria-label="Which location's manuals">
            <option value="all"${pick === "all" ? " selected" : ""}>Every manual</option>
            <option value="everywhere"${pick === "everywhere" ? " selected" : ""}>Those for every location</option>
            ${places.map(l => `<option value="${esc(l.id)}"${pick === l.id ? " selected" : ""}>What ${esc(l.name)} sees</option>`).join("")}
          </select>
          <input id="omAdminFind" class="cab-search" type="search" placeholder="Find a manual" value="${esc(omAdminFind)}" aria-label="Find a manual">
        </span></header>
      <div class="cs-flash cab-said" id="omListMsg">${omSaidHtml()}</div>
      <div id="omAdminList">${omAdminListHtml()}</div>
    </section>`;
}

function omAdminShown() {
  const words = omAdminFind.toLowerCase().split(/\s+/).filter(Boolean);
  const place = omAdminPlace;
  return omManuals.filter(m => (place === "all" || (place === "everywhere" ? m.everywhere : m.everywhere || (m.location_ids || []).includes(place)))
    && words.every(w => [m.title, m.make, m.model, m.note, omWhere(m)].join(" ").toLowerCase().includes(w)));
}

function omAdminListHtml() {
  if (!omManuals.length) return `<p class="sx-empty">None yet. <b>Add a manual</b> uploads the first PDF.</p>`;
  const shown = omAdminShown();
  if (!shown.length) return `<p class="sx-empty">No manual matches that.</p>`;
  const makes = [...new Set(shown.map(m => m.make || ""))].sort((a, b) => (a === "") - (b === "") || a.localeCompare(b));
  return makes.map(make => {
    const here = shown.filter(m => (m.make || "") === make);
    return `<h4 class="cs-month">${esc(make || "No make")} · ${plural(here.length, "manual")}</h4>
      <div class="cs-list">${here.map(omRowHtml).join("")}</div>`;
  }).join("");
}

function omRowHtml(m) {
  const added = String(m.created_at || "").slice(0, 10);
  return `<div class="cs-class cab-item${omJust === m.id ? " cs-just" : ""}" data-om="${esc(m.id)}">
    <span class="cab-well" aria-hidden="true">${icon("book", 20)}</span>
    <div class="cs-main">
      <div class="cs-head"><b class="cs-title">${esc(m.title)}</b>${m.everywhere ? `<span class="cab-tag cab-tag-green">Every location</span>` : ""}</div>
      ${m.model ? `<div class="cs-when">Model ${esc(m.model)}</div>` : ""}
      ${m.everywhere ? "" : `<div class="cs-where-line">${esc(omWhere(m) || "No location picked")}</div>`}
      ${m.note ? `<div class="cs-where-line">${esc(m.note)}</div>` : ""}
      <div class="cs-facts">PDF · ${esc(fileSize(m.file_size) || "size unknown")}${added ? ` · added ${esc(fmtDate(added))}` : ""}${m.added_by_name ? ` by ${esc(m.added_by_name)}` : ""}</div>
    </div>
    <div class="cs-actions">
      <button type="button" class="pdf" data-om-open="${esc(m.id)}">Open &nearr;</button>
      <button type="button" class="pdf" data-om-act="edit">Edit</button>
      <button type="button" class="pdf danger" data-om-act="remove">Remove</button>
    </div>
  </div>`;
}

function omCountText() {
  const shown = omAdminShown().length;
  return shown === omManuals.length ? String(omManuals.length) : `${shown} of ${omManuals.length}`;
}

function omDrawList() {
  const list = $("omAdminList");
  if (!list) return;
  list.innerHTML = omAdminListHtml();
  $("omAdminCount").textContent = omCountText();
}

function omFormHtml() {
  const m = omEditing === "new" ? null : omManuals.find(x => x.id === omEditing);
  const places = allLocations.filter(l => l.is_active !== false || (m && (m.location_ids || []).includes(l.id)));
  const picked = new Set(m ? m.location_ids || [] : []);
  const every = !!(m && m.everywhere);
  const makes = [...new Set(omManuals.map(x => x.make).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const option = (value, on, title, sub) => `<label class="cs-who-option"><input type="radio" name="omEvery" value="${value}"${on ? " checked" : ""}>
    <span><b>${title}</b><small>${sub}</small></span></label>`;
  return `<button type="button" class="cab-back" data-om-act="cancel">${icon("chevronLeft", 16)}All manuals</button>
    <section class="sx-panel cs-form" id="omEditor" style="${lit(m ? "amber" : "teal")}">
      <header><h3>${m ? "Change the manual" : "Add a manual"}</h3><span>${m ? esc(m.title) : `A PDF, up to ${MANUAL_MAX_MB} MB`}</span></header>
      <div class="cab-split">
        <div>
          <h4>The PDF</h4>
          <div class="cab-drop" id="omDrop">${omDropHtml(m)}</div>
          <input id="omFile" type="file" class="hidden" accept="application/pdf,.pdf">
          <h4>The machine</h4>
          <div class="fields">
            <div class="wide"><label for="omTitle">What it is</label>
              <input id="omTitle" type="text" maxlength="160" placeholder="Fendt 700 Vario Gen7 Operator's Manual" value="${esc(m ? m.title : "")}"></div>
            <div><label for="omMake">Make (optional)</label>
              <input id="omMake" type="text" maxlength="80" list="omMakes" placeholder="Fendt" value="${esc(m ? m.make : "")}">
              <datalist id="omMakes">${makes.map(x => `<option value="${esc(x)}"></option>`).join("")}</datalist></div>
            <div><label for="omModel">Model (optional)</label>
              <input id="omModel" type="text" maxlength="120" placeholder="724 Vario" value="${esc(m ? m.model : "")}"></div>
            <div class="wide"><label for="omNote">Note (optional)</label>
              <input id="omNote" type="text" maxlength="500" placeholder="Serial numbers from …" value="${esc(m ? m.note : "")}"></div>
          </div>
          <h4>Where it shows</h4>
          <div class="cab-choices">
            ${option("yes", every, "Every location", "Everyone sees it, wherever they work")}
            ${option("no", !every, "Some locations", "Only at those you pick. Anyone can still pick another location")}
          </div>
          <div class="om-where${every ? " hidden" : ""}" id="omWhere">
            <div class="cs-where" role="group" aria-label="Locations">${places.map(l => `<label><input type="checkbox" data-om-place="${esc(l.id)}"${
              picked.has(l.id) ? " checked" : ""}> ${esc(l.name)}</label>`).join("") || `<span class="note">No locations yet.</span>`}</div>
          </div>
        </div>
        <aside class="cab-preview"><h4>How it looks</h4><div id="omPreview">${omPreviewHtml(m)}</div>
          <p class="note">In the Support Center's Operator's Manuals, under its make.</p></aside>
      </div>
      <div class="row cs-save" id="omSaveRow">
        <button type="button" data-om-act="save" id="omSaveBtn">${m ? "Save changes" : "Upload it"}</button>
        <button type="button" class="ghost" data-om-act="cancel">Cancel</button>
        ${m ? `<button type="button" class="ghost danger" data-om-act="remove">Remove</button>` : ""}
        <span class="msg" role="status"></span>
      </div>
    </section>`;
}

function omDropHtml(m) {
  const glyph = (name) => `<span class="cab-well" aria-hidden="true">${icon(name, 20)}</span>`;
  if (omFile) {
    return `${glyph("doc")}<span class="cab-drop-text"><b>${esc(omFile.name)}</b>
        <small>${esc(fileSize(omFile.size))} · ${m ? "replaces the PDF people open now, once you save" : "uploaded when you press Upload it"}</small></span>
      <span class="cab-drop-do"><button type="button" class="pdf" data-om-act="pick">Choose another</button>
        <button type="button" class="pdf" data-om-act="unpick">${m ? "Keep the old one" : "Clear"}</button></span>`;
  }
  if (m) {
    return `${glyph("doc")}<span class="cab-drop-text"><b>${esc(m.file_name || "manual.pdf")}</b>
        <small>${esc(fileSize(m.file_size))} · drop a new PDF here to replace it</small></span>
      <span class="cab-drop-do"><button type="button" class="pdf" data-om-open="${esc(m.id)}">Open &nearr;</button>
        <button type="button" class="pdf" data-om-act="pick">Replace it</button></span>`;
  }
  return `${glyph("plus")}<span class="cab-drop-text"><b>Drop the PDF here</b>
      <small>Up to ${MANUAL_MAX_MB} MB. A big one takes a minute to upload: keep this tab open until it says it's saved.</small></span>
    <span class="cab-drop-do"><button type="button" class="pdf" data-om-act="pick">Choose a PDF</button></span>`;
}

function omPreviewHtml(m) {
  const v = (id, was) => $(id) ? $(id).value.trim() : was || "";
  const title = v("omTitle", m && m.title), make = v("omMake", m && m.make), model = v("omModel", m && m.model), note = v("omNote", m && m.note);
  const size = omFile ? omFile.size : m ? m.file_size : null;
  return `<h4 class="cs-month">${esc(make || "No make")}</h4>
    <div class="om-sheet">${icon("book", 20)}<span><b>${esc(title || "What it is")}</b>
      ${model || size ? `<span>${esc([model, fileSize(size)].filter(Boolean).join(" · "))}</span>` : ""}
      ${note ? `<span>${esc(note)}</span>` : ""}</span><span class="cab-tag">PDF</span></div>`;
}

// A file picked or dropped: checked straight away, and what it is filled in
// from its name when that's still empty.
function omTake(file) {
  const say = (text, bad) => speak($("omSaveRow"), text, bad);
  if (!file) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return say(`${file.name} isn't a PDF.`, true);
  if (file.size > MANUAL_MAX_MB * 1024 * 1024) {
    return say(`That PDF is ${fileSize(file.size)}; the most the current plan takes is ${MANUAL_MAX_MB} MB.`, true);
  }
  omFile = file;
  const m = omEditing === "new" ? null : omManuals.find(x => x.id === omEditing);
  const drop = $("omDrop");
  drop.innerHTML = omDropHtml(m);
  drop.classList.add("picked");
  const title = $("omTitle");
  if (title && !title.value.trim()) title.value = file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  $("omPreview").innerHTML = omPreviewHtml(m);
  say("", false);
}

// A name for the stored file: the uploaded one's, made safe for a path.
function omFileName(file) {
  const base = String(file.name || "manual.pdf").replace(/\.pdf$/i, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return `${base || "manual"}.pdf`;
}

// Back to the list, the manual lit and what happened said above it.
function omBack(id, text, bad) {
  omEditing = null;
  omFile = null;
  omJust = id || null;
  omSaid = text ? { text, bad: !!bad } : null;
  renderManualsAdmin();
  const row = id && document.querySelector(`#manualsAdmin [data-om="${CSS.escape(id)}"]`);
  if (row) row.scrollIntoView({ block: "center" }); else window.scrollTo(0, omScroll);
  setTimeout(() => { omJust = null; }, 2500);
}

function omOpenEditor(id) {
  omScroll = window.scrollY;
  omEditing = id;
  omFile = null;
  renderManualsAdmin();
  window.scrollTo(0, 0);
}

function omChanged() {
  const m = omEditing === "new" ? null : omManuals.find(x => x.id === omEditing);
  if (!$("omTitle")) return false;
  if (omFile) return true;
  const same = (id, was) => $(id).value.trim() === String(was || "");
  return !(same("omTitle", m && m.title) && same("omMake", m && m.make) && same("omModel", m && m.model) && same("omNote", m && m.note));
}

async function omSave(button) {
  const form = $("omEditor");
  const say = (text, bad) => speak($("omSaveRow"), text, bad);
  const existing = omEditing === "new" ? null : omManuals.find(x => x.id === omEditing);
  const title = $("omTitle").value.trim();
  const everywhere = (form.querySelector('input[name="omEvery"]:checked') || {}).value === "yes";
  const places = [...form.querySelectorAll("[data-om-place]:checked")].map(b => b.dataset.omPlace);
  const file = omFile;
  if (!existing && !file) return say("Drop the PDF on the box, or choose it.", true);
  if (!title) { $("omTitle").focus(); return say("Say what it is.", true); }
  if (!everywhere && !places.length) return say("Pick at least one location, or Every location.", true);
  const fields = { title, make: $("omMake").value.trim(), model: $("omModel").value.trim(), note: $("omNote").value.trim(),
    everywhere, location_ids: everywhere ? [] : places };
  button.disabled = true;
  const id = existing ? existing.id : crypto.randomUUID();
  let uploaded = null;
  if (file) {
    say(`Uploading ${fileSize(file.size)}…`, false);
    uploaded = `${id}/${crypto.randomUUID().slice(0, 8)}-${omFileName(file)}`;
    const { error } = await db.storage.from("operator-manuals").upload(uploaded, file, { contentType: "application/pdf" });
    if (error) {
      button.disabled = false;
      return say(/exceed|too large|payload/i.test(error.message)
        ? `That PDF is bigger than the storage allows (${MANUAL_MAX_MB} MB on the current plan).` : `The PDF didn't upload: ${error.message}`, true);
    }
    Object.assign(fields, { file_path: uploaded, file_name: file.name, file_size: file.size });
  }
  say("Saving…", false);
  const { data, error } = existing
    ? await db.from("operator_manuals").update(fields).eq("id", id).select()
    : await db.from("operator_manuals").insert({ id, ...fields }).select();
  if (error || !(data || []).length) {
    if (uploaded) await db.storage.from("operator-manuals").remove([uploaded]);
    button.disabled = false;
    return say(error ? error.message : "Not saved: only owners add manuals.", true);
  }
  // The old PDF goes once the new one is in its place.
  if (uploaded && existing && existing.file_path) await db.storage.from("operator-manuals").remove([existing.file_path]);
  await loadManuals();
  const where = everywhere ? "everyone" : `everyone at ${cmNames(places.map(p => locations[p] || p))}`;
  omBack(id, existing ? `Saved ${title}.${file ? " The new PDF is the one people open now." : ""}`
    : `Added ${title}. It's in the Support Center for ${where} now.`);
}

async function omRemove(id) {
  const m = omManuals.find(x => x.id === id);
  if (!m || !confirm(`Remove ${m.title}? Nobody can open it any more, and the PDF is deleted. This can't be undone.`)) return;
  const { data, error } = await db.from("operator_manuals").delete().eq("id", id).select("id");
  if (error || !(data || []).length) {
    const text = error ? error.message : "Not removed: only owners remove manuals.";
    return omEditing ? speak($("omSaveRow"), text, true) : omBack(id, text, true);
  }
  if (m.file_path) await db.storage.from("operator-manuals").remove([m.file_path]);
  await loadManuals();
  omBack(null, `Removed ${m.title}.`);
}

// The Support Center's list (and Open anywhere).
document.addEventListener("input", (event) => {
  if (event.target.id !== "omSearch") return;
  omQuery = event.target.value;
  $("omList").innerHTML = omListHtml();
});
document.addEventListener("change", (event) => {
  if (event.target.id === "omPlace") { omPlace = event.target.value; $("omList").innerHTML = omListHtml(); }
});
document.addEventListener("click", (event) => {
  const open = event.target.closest("[data-om-open]");
  if (open) omOpen(open.dataset.omOpen);
});

// The admin page's tab.
$("admin").addEventListener("click", (event) => {
  const t = event.target;
  if (!t.closest || !t.closest("#manualsAdmin")) return;
  const button = t.closest("[data-om-act]");
  if (!button || button.disabled) return;
  const card = button.closest("[data-om]");
  const id = card ? card.dataset.om : omEditing;
  switch (button.dataset.omAct) {
    case "new": return omOpenEditor("new");
    case "edit": return omOpenEditor(id);
    case "remove": return omRemove(id);
    case "pick": return $("omFile").click();
    case "unpick": {
      omFile = null;
      const m = omEditing === "new" ? null : omManuals.find(x => x.id === omEditing);
      $("omDrop").innerHTML = omDropHtml(m);
      $("omDrop").classList.remove("picked");
      $("omPreview").innerHTML = omPreviewHtml(m);
      return;
    }
    case "save": return omSave(button);
    case "cancel":
      if (omChanged() && !confirm("Leave without saving? What you've changed here will be lost.")) return;
      return omBack(omEditing === "new" ? null : omEditing, null);
  }
});

$("admin").addEventListener("input", (event) => {
  const t = event.target;
  if (t.id === "omAdminFind") { omAdminFind = t.value; return omDrawList(); }
  if (t.closest && t.closest("#omEditor") && $("omPreview")) {
    $("omPreview").innerHTML = omPreviewHtml(omEditing === "new" ? null : omManuals.find(x => x.id === omEditing));
  }
});

$("admin").addEventListener("change", (event) => {
  const t = event.target;
  if (t.id === "omAdminPlace") { omAdminPlace = t.value; return omDrawList(); }
  if (t.id === "omFile") { const file = t.files[0]; t.value = ""; return omTake(file); }
  if (t.name === "omEvery") $("omWhere").classList.toggle("hidden", t.value === "yes");
});

["dragenter", "dragover"].forEach(type => $("admin").addEventListener(type, (event) => {
  const drop = event.target.closest && event.target.closest("#omDrop");
  if (!drop) return;
  event.preventDefault();
  drop.classList.add("over");
}));
["dragleave", "drop"].forEach(type => $("admin").addEventListener(type, (event) => {
  const drop = event.target.closest && event.target.closest("#omDrop");
  if (!drop) return;
  if (type === "dragleave" && drop.contains(event.relatedTarget)) return;
  drop.classList.remove("over");
  if (type === "drop") { event.preventDefault(); omTake(event.dataTransfer.files[0]); }
}));

HOW_IT_WORKS.manuals = () => [
  ["Adding one", [
    "Drop the PDF on the box, and what it is fills itself in from the file's name. Check it, then give the make and the model.",
    "Manuals are listed under their make, so spell it the same each time: the box offers the ones already used."]],
  ["Where it shows", [
    "In the Support Center, for <b>every location</b> or just the ones you pick.",
    "It opens on someone's own location's manuals, and they can pick another, for a day working somewhere else."]],
  ["Replacing and removing", [
    "To put in a newer one, <b>Edit</b> it and drop the new PDF on the box. The old one is deleted once the new one is saved.",
    "<b>Remove</b> deletes the manual and its PDF for good."]],
  ["Opening one", [
    "It opens in a new tab, where it can be searched, printed or saved. It needs signal: the app doesn't keep a copy."]],
  ["Room", [
    `Up to ${MANUAL_MAX_MB} MB each. All the company's files share 1 GB, with online courses and everyone's photos, and the tile says how much is used.`,
    "A manual that's too big is usually a scan. Saving it at a lower quality makes it much smaller."]]
];
