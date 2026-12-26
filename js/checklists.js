// The checklists kept on the dashboards: the weekly fleet check (Admin), the
// daily crane and forklift inspections and the driving test (Safety). Each is a
// table of its own, kept the same way: a line an item, in the order it's asked,
// with one open at a time to change. A page describes its list in CHECKLISTS, in
// its feature's file, and draws it with checklistPanel().
//
//   table, items(), keep(rows)   where the items are, the ones loaded, and
//                                keeping the ones just read
//   draw                         draws the page again
//   forKey, options, everyone    the column saying what an item is for, its
//                                choices as [id, name, more], and what none means
//   item, fresh, detail, room    what one is called, a new one's words, the
//                                label over its help and how long that can be
//   none, refused, kept          said with an empty list, to someone who can't
//                                change it, and before deleting one
//   parts                        true when items sit under a part (the driving test)
const CHECKLISTS = {};
let checklistOpen = "";

const checklistFor = (c, i) => (i[c.forKey] || []).length
  ? c.options.filter(([k]) => i[c.forKey].includes(k)).map(([, name]) => name).join(", ").replace(/, Class /g, ", ") : c.everyone;
// How many items one kind is asked.
const checklistAsked = (key, option) => CHECKLISTS[key].items().filter(i => i.is_active
  && (!(i[CHECKLISTS[key].forKey] || []).length || i[CHECKLISTS[key].forKey].includes(option))).length;

function checklistPanel(key) {
  const c = CHECKLISTS[key], items = c.items();
  const asked = items.filter(i => i.is_active).length, hidden = items.length - asked;
  return `<section class="sx-panel" data-checklist="${key}" style="${lit("teal")}">
    <header><h3>${c.parts ? "The questions" : "The checklist"}</h3><span>${asked} asked${hidden ? `, ${hidden} hidden` : ""}</span></header>
    ${items.length ? `<div class="lc-scroll grows"><table class="lc-table cab-list">
      <thead><tr><th>#</th><th>${c.item === "question" ? "Question" : "Item"}</th><th>For</th><th>Asked</th><th></th></tr></thead>
      <tbody>${items.map((i, n) => {
        const open = checklistOpen === i.id;
        return `${c.parts && (n === 0 || items[n - 1].section !== i.section)
          ? `<tr class="cab-group"><td colspan="5">${esc(i.section)}</td></tr>` : ""}
        <tr class="${i.is_active ? "" : "off"}${open ? " open" : ""}" data-check-item="${esc(i.id)}">
          <td>${n + 1}</td>
          <td class="ck-item"><b>${esc(i.label)}</b>${i.detail ? `<small>${esc(i.detail)}</small>` : ""}</td>
          <td>${esc(checklistFor(c, i))}</td>
          <td>${i.is_active ? `<span class="badge b-current">Asked</span>` : `<span class="badge">Hidden</span>`}</td>
          <td class="pl-do"><span class="cab-actions">${cabArrows("data-check-act", i.label, n === 0, n === items.length - 1)}
            ${cabEdit(`data-check-act="edit"`, open)}</span></td>
        </tr>${open ? `<tr class="editor"><td colspan="5">${checklistEditor(c, i)}</td></tr>` : ""}`; }).join("")}</tbody>
    </table></div>` : `<p class="sx-empty">${c.none}</p>`}
    <div class="row cab-add"><button type="button" data-check-act="add">Add ${c.item === "item" ? "an item" : `a ${c.item}`}</button><span class="msg" role="status"></span></div>
    ${c.parts ? `<datalist id="checkParts">${[...new Set(items.map(i => i.section))].map(p => `<option value="${esc(p)}"></option>`).join("")}</datalist>` : ""}
  </section>`;
}

function checklistEditor(c, i) {
  const what = c.item === "question" ? "Question" : "Item";
  return `<div data-check-item="${esc(i.id)}">
    <div class="fields">
      ${c.parts ? `<div><label for="checkPart">Part of the test</label>
        <input type="text" id="checkPart" data-check="section" maxlength="40" list="checkParts" value="${esc(i.section)}"></div>` : ""}
      <div${c.parts ? "" : ` class="wide"`}><label for="checkLabel">${what}</label>
        <input type="text" id="checkLabel" data-check="label" maxlength="80" value="${esc(i.label)}"></div>
      <div class="wide"><label for="checkDetail">${esc(c.detail)}, shown under it (optional)</label>
        <input type="text" id="checkDetail" data-check="detail" maxlength="${c.room}" value="${esc(i.detail || "")}"></div>
      <div class="wide"><label>For (none ticked: ${esc(c.everyone.toLowerCase())})</label>
        <div class="fva-kinds">${c.options.map(([k, name, more]) => `<label class="fva-kind"${more ? ` title="${esc(more)}"` : ""}><input type="checkbox" data-check-for="${k}"${
          (i[c.forKey] || []).includes(k) ? " checked" : ""}> ${esc(name)}</label>`).join("")}</div></div>
      <div><label for="checkShowing">Asked?</label>
        <select id="checkShowing" data-check="is_active">
          <option value="yes"${i.is_active ? " selected" : ""}>Asked</option>
          <option value="no"${i.is_active ? "" : " selected"}>Hidden</option></select></div>
    </div>
    <div class="row">
      <button type="button" data-check-act="save">Save the ${c.item}</button>
      <button type="button" class="ghost" data-check-act="delete">Delete it</button>
      <span class="msg" role="status"></span>
    </div>
  </div>`;
}

$("admin").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-check-act]");
  if (!button) return;
  const key = button.closest("[data-checklist]").dataset.checklist, c = CHECKLISTS[key], act = button.dataset.checkAct;
  const say = (text, bad) => speak(document.querySelector(`[data-checklist="${key}"] .cab-add`), text, bad);
  const why = (error) => !error || /row-level/i.test(error.message) ? c.refused : error.message;
  const reload = async () => {
    const { data, error } = await db.from(c.table).select("*").order("sort_order").order("label");
    if (!error) c.keep(data || []);
    c.draw();
  };
  if (act === "add") {
    const items = c.items(), last = items[items.length - 1];
    const { data, error } = await db.from(c.table).insert({ label: c.fresh, is_active: false,
      sort_order: Math.max(0, ...items.map(i => i.sort_order || 0)) + 10,
      ...(c.parts ? { section: last ? last.section : "The driving test" } : {}) }).select("id");
    if (error || !(data || []).length) return say(why(error), true);
    checklistOpen = data[0].id;
    await reload();
    const editor = document.querySelector(`[data-checklist="${key}"] tr.editor [data-check-item]`);
    if (editor) {
      speak(editor, "Added at the bottom, hidden for now. Word it, set it to Asked, and save.", false);
      editor.scrollIntoView({ block: "center" });
    }
    return;
  }
  const box = button.closest("[data-check-item]"), id = box.dataset.checkItem, item = c.items().find(i => i.id === id);
  if (act === "edit") { checklistOpen = checklistOpen === id ? "" : id; return c.draw(); }
  if (act === "up" || act === "down") {
    const error = await moveInOrder(c.table, c.items(), id, act);
    await reload();
    return error ? say(why(error), true) : undefined;
  }
  if (act === "delete") {
    if (!confirm(`Delete "${item.label}"? ${c.kept} Hiding it can be undone; this can't.`)) return;
    const { data, error } = await db.from(c.table).delete().eq("id", id).select("id");
    if (error || !(data || []).length) return speak(box, `Not deleted. ${why(error)}`, true);
    checklistOpen = "";
    await reload();
    return say(`Deleted "${item.label}".`, false);
  }
  const value = (field) => box.querySelector(`[data-check="${field}"]`).value.trim();
  const label = value("label");
  if (!label) return speak(box, `${c.item === "question" ? "A question" : "An item"} needs some words.`, true);
  speak(box, "Saving…", false);
  const { data, error } = await db.from(c.table).update({
    ...(c.parts ? { section: value("section") || "The driving test" } : {}),
    label, detail: value("detail"),
    [c.forKey]: [...box.querySelectorAll("[data-check-for]:checked")].map(t => t.dataset.checkFor),
    is_active: value("is_active") === "yes"
  }).eq("id", id).select("id");
  if (error || !(data || []).length) return speak(box, `Not saved. ${why(error)}`, true);
  checklistOpen = "";
  await reload();
  say(`Saved "${label}".`, false);
});
