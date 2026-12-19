// People picker
//
// A search box for picking one person from the People list, where a dropdown
// would mean scrolling the whole company. Type any part of a name, job,
// location, work email or employee number, in any order: "pasco tech" finds the
// technicians at Pasco. Names come first, accents and apostrophes don't
// matter, and a name spelled a little differently (Jon, John) is offered under
// the ones that match. Opened with nothing typed, it lists everyone, the
// likely ones first. Arrow keys, Enter and Esc work as well as the mouse.
//
// To use it, put peoplePickerHtml("someId", options) in a form, with
// <label for="someIdFind">. The person's People list id is $("someId").value,
// "" with nobody picked, as a dropdown's would be. The options:
//
//   people()     the rows to pick from (plRows, narrowed)
//   value        the id picked already
//   top()        { label, rows, note(e) }: who to list first, and why
//   off(e)       why someone can't be picked ("On it already"), or ""
//   warn(e)      something wrong with who's picked ("Has left"), or ""
//   optional     they can be taken off again, leaving nobody
//   free         what's typed may stay as it is, when it isn't someone on the
//                list (a shared mailbox): these words say so, with nobody
//                found. typed is what it starts with; pkPickers[id].typed what it has
//   onPick(e, before)   after a pick; e is null when they're taken off

const pkPickers = {};
// More than anyone will scroll; past it, typing narrows the list.
const PK_SHOWN = 200;

const pkFold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ'’]/g, "").toLowerCase();
const pkTyped = (text) => pkFold(text).split(/[\s,]+/).filter(Boolean);

function peoplePickerHtml(id, options) {
  pkPickers[id] = { ...options, id, value: options.value || "", typed: options.typed || "", open: false, changing: false, at: -1, shown: [] };
  return `<div class="pk" data-pk="${esc(id)}">${pkInside(pkPickers[id])}</div>`;
}

// Typed into, with nobody picked from it: a form shouldn't save over that.
const pkUnfinished = (id) => !!pkPickers[id] && !!pkPickers[id].typed.trim();

const pkPerson = (p) => p.people().find(e => e.id === p.value) || plRows.find(e => e.id === p.value) || null;
const pkAbout = (e) => [rpJob(e), plPlace(e)].filter(Boolean).join(" · ");

function pkInside(p) {
  const e = p.value && pkPerson(p), id = esc(p.id);
  const answer = `<input type="hidden" id="${id}" value="${esc(p.value)}">`;
  if (e && !p.changing) {
    const warn = p.warn && p.warn(e);
    return `${answer}<div class="pk-chosen">${cmAvatar(plName(e), 34)}
      <span><b>${esc(plName(e))}</b><small>${esc([pkAbout(e), e.email].filter(Boolean).join(" · "))}</small>${warn ? `<small class="ob-warn">${esc(warn)}</small>` : ""}</span>
      <button type="button" class="ghost" data-pk-change>Change</button>${p.optional
        ? `<button type="button" class="ghost" data-pk-clear aria-label="Take ${esc(plName(e))} off">Remove</button>` : ""}</div>`;
  }
  return `${answer}<div class="reqsearch">${icon("search", 17)}
      <input type="search" id="${id}Find" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}List"
        autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"
        placeholder="${esc(p.placeholder || "Name, job, location or number")}" value="${esc(p.typed)}"></div>
    <div class="pk-list" id="${id}List" role="listbox" aria-label="People" hidden></div>
    <p class="pk-foot" role="status" hidden></p>`;
}

const pkRoot = (p) => document.querySelector(`[data-pk="${CSS.escape(p.id)}"]`);
function pkDraw(p) { const root = pkRoot(p); if (root) root.innerHTML = pkInside(p); }

// ---- finding -------------------------------------------------------------------------------

// What's searched for one person, folded once a search.
function pkCard(e) {
  const name = pkFold(plName(e)), email = pkFold(e.email);
  return { e, name, names: name.split(/[\s-]+/).filter(Boolean), about: pkFold([rpJob(e), plPlace(e), e.department].filter(Boolean).join(" ")),
    number: pkFold(e.employee_number), email, mailbox: email.split("@")[0] };
}

// How well one typed word fits them: 0 is best, null not at all.
function pkFit(card, word) {
  if (card.names.includes(word)) return 0;
  if (card.names.some(n => n.startsWith(word))) return 1;
  if (card.name.includes(word)) return 3;
  if (card.about.split(/[^\p{L}\p{N}]+/u).some(w => w.startsWith(word))) return 4;
  if (/^\d+$/.test(word) && card.number.includes(word.replace(/^0+(?=\d)/, ""))) return 4;
  if (word.includes("@") ? card.email.startsWith(word) : card.mailbox.startsWith(word)) return 5;
  return card.about.includes(word) ? 6 : null;
}

// Letters to add, drop or change to get from one word to the other.
function pkDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// As pkFit, but near enough to one of their names will do.
function pkNear(card, word) {
  const fit = pkFit(card, word);
  if (fit !== null) return fit;
  if (word.length < 3 || /\d|@/.test(word)) return null;
  const least = Math.min(...card.names.map(n => Math.min(pkDistance(word, n), n.length > word.length ? pkDistance(word, n.slice(0, word.length)) : 99)
    + (n[0] === word[0] ? 0 : .5)));
  return least <= (word.length < 6 ? 1.5 : 2.5) ? 10 + least : null;
}

const pkByName = (a, b) => (a.last_name || "").localeCompare(b.last_name || "") || (a.first_name || "").localeCompare(b.first_name || "");

// Everyone every word fits, the best first; of two as good, one who can be
// picked before one who can't.
function pkSearch(cards, words, fit, off) {
  return cards.map(card => {
    let score = 0;
    for (const w of words) { const s = fit(card, w); if (s === null) return null; score += s; }
    return { e: card.e, score };
  }).filter(Boolean).sort((a, b) => a.score - b.score || !!off(a.e) - !!off(b.e) || pkByName(a.e, b.e)).map(x => x.e);
}

// The list as it stands: [{ label, rows }], for what's typed.
function pkSections(p) {
  const off = (e) => (p.off && p.off(e)) || "", words = pkTyped(p.typed);
  if (!words.length) {
    const can = p.people().filter(e => !off(e)), top = p.top && p.top();
    const first = top ? top.rows.filter(e => can.includes(e)) : [];
    return [{ label: first.length ? top.label : "", rows: first, note: top && top.note }, { label: first.length ? "Everyone" : "", rows: can.filter(e => !first.includes(e)).sort(pkByName) }];
  }
  const cards = p.people().map(pkCard), found = pkSearch(cards, words, pkFit, off);
  // A few more who are spelled much the same, when hardly anyone matched.
  const near = found.length < 5 ? pkSearch(cards.filter(c => !found.includes(c.e)), words, pkNear, off).slice(0, 8) : [];
  return [{ label: "", rows: found }, { label: found.length ? "Spelled much the same" : "Nobody matches exactly. Spelled much the same", rows: near }];
}

// The text with what was typed marked in it: at the start of a word if it's there.
function pkMarked(text, words) {
  const letters = [...String(text || "")], folded = letters.map(pkFold), from = [];
  folded.forEach((f, i) => { for (let n = 0; n < f.length; n++) from.push(i); });
  const all = folded.join(""), on = new Set();
  for (const w of words) {
    let at = -1;
    for (let i = all.indexOf(w); i >= 0; i = all.indexOf(w, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(all[i - 1])) { at = i; break; }
    if (at < 0) at = all.indexOf(w);
    if (at >= 0) for (let n = 0; n < w.length; n++) on.add(from[at + n]);
  }
  return letters.map((c, i) => on.has(i) ? `<mark>${esc(c)}</mark>` : esc(c)).join("").replace(/<\/mark><mark>/g, "");
}

// ---- showing -------------------------------------------------------------------------------

function pkShow(p) {
  const root = pkRoot(p), list = root && root.querySelector(".pk-list"), find = root && root.querySelector("[role=combobox]");
  if (!list) return;
  const foot = root.querySelector(".pk-foot"), words = pkTyped(p.typed);
  const sections = pkSections(p), total = sections.reduce((n, s) => n + s.rows.length, 0);
  p.open = true;
  p.shown = [];
  let html = "";
  for (const s of sections) {
    const rows = s.rows.slice(0, PK_SHOWN - p.shown.length);
    if (!rows.length) continue;
    if (s.label) html += `<p class="pk-head" role="presentation">${esc(s.label)}</p>`;
    html += rows.map(e => {
      const off = (p.off && p.off(e)) || "", n = p.shown.push(off ? null : e) - 1;
      const number = words.find(w => /^\d+$/.test(w) && pkFold(e.employee_number).includes(w.replace(/^0+(?=\d)/, "")));
      const mail = !number && words.some(w => pkFit({ ...pkCard(e), email: "", mailbox: "" }, w) === null) && words.some(w => pkFold(e.email).startsWith(w));
      const note = off ? esc(off) : number ? `# ${pkMarked(e.employee_number, [number.replace(/^0+(?=\d)/, "")])}` : mail ? pkMarked(e.email, words) : esc((s.note && s.note(e)) || "");
      return `<button type="button" class="pk-one" role="option" tabindex="-1" id="${esc(p.id)}-${n}" data-pk-pick="${esc(e.id)}" aria-selected="false"${off ? " disabled" : ""}>
        ${cmAvatar(plName(e), 30)}<span><b>${pkMarked(plName(e), words)}</b><small>${pkMarked(pkAbout(e), words)}</small></span>${note ? `<i>${note}</i>` : ""}</button>`;
    }).join("");
  }
  list.innerHTML = html || `<p class="pk-none">${words.length ? `Nobody on the People list matches “${esc(p.typed.trim())}”.` : "Nobody to pick from."}</p>`;
  list.scrollTop = 0;
  list.hidden = foot.hidden = false;
  foot.textContent = !total ? p.free || "Try part of a name, a job or a location." : total > p.shown.length
    ? `Showing ${p.shown.length} of ${total}. Type to narrow it down.` : `${total} ${total === 1 ? "person" : "people"}`;
  find.setAttribute("aria-expanded", "true");
  // Typed something: Enter takes the first. Only browsing: nobody until an
  // arrow, nor when what's typed may stay and only looks like someone.
  pkAim(p, words.length && !(p.free && !sections[0].rows.length) ? p.shown.findIndex(Boolean) : -1);
}

function pkAim(p, at) {
  const root = pkRoot(p), find = root.querySelector("[role=combobox]");
  root.querySelectorAll(".pk-one.on").forEach(b => { b.classList.remove("on"); b.setAttribute("aria-selected", "false"); });
  p.at = at;
  const one = at < 0 ? null : $(`${p.id}-${at}`);
  if (!one) { p.at = -1; return find.removeAttribute("aria-activedescendant"); }
  one.classList.add("on");
  one.setAttribute("aria-selected", "true");
  find.setAttribute("aria-activedescendant", one.id);
  // Scrolls the list, never the page under it.
  const list = one.parentElement, above = one.offsetTop - list.scrollTop, below = above + one.offsetHeight - list.clientHeight;
  if (above < 0) list.scrollTop += above; else if (below > 0) list.scrollTop += below;
}

// Puts the list away. Whoever was picked shows again, unless something's
// typed: that stays, so it isn't lost by a click elsewhere.
function pkClose(p) {
  if (!p.open && !p.changing) return;
  p.open = false;
  if (p.changing && !p.typed.trim()) { p.changing = false; return pkDraw(p); }
  const root = pkRoot(p), list = root && root.querySelector(".pk-list");
  if (!list) return;
  list.hidden = root.querySelector(".pk-foot").hidden = true;
  const find = root.querySelector("[role=combobox]");
  find.setAttribute("aria-expanded", "false");
  find.removeAttribute("aria-activedescendant");
}

function pkPick(p, id) {
  const before = p.value, e = id ? p.people().find(x => x.id === id) : null;
  Object.assign(p, { value: e ? e.id : "", typed: "", open: false, changing: false });
  pkDraw(p);
  const next = pkRoot(p).querySelector(e ? "[data-pk-change]" : "[role=combobox]");
  if (next) next.focus({ preventScroll: true });
  if (p.onPick && p.value !== before) p.onPick(e, before);
}

// ---- the mouse and the keys ----------------------------------------------------------------

const pkOf = (el) => { const root = el.closest && el.closest("[data-pk]"); return root ? pkPickers[root.dataset.pk] : null; };

document.addEventListener("click", (event) => {
  const p = pkOf(event.target);
  Object.values(pkPickers).forEach(x => { if (x !== p) pkClose(x); });
  if (!p) return;
  const one = event.target.closest("[data-pk-pick]");
  if (one) return pkPick(p, one.dataset.pkPick);
  if (event.target.closest("[data-pk-clear]")) return pkPick(p, "");
  if (event.target.closest("[data-pk-change]")) { p.changing = true; pkDraw(p); $(`${p.id}Find`).focus(); return pkShow(p); }
  if (event.target.matches("[role=combobox]") && !p.open) pkShow(p);
});

document.addEventListener("input", (event) => {
  const p = event.target.matches("[role=combobox]") && pkOf(event.target);
  if (p) { p.typed = event.target.value; pkShow(p); }
});

document.addEventListener("keydown", (event) => {
  const p = event.target.matches && event.target.matches("[role=combobox]") && pkOf(event.target);
  if (!p) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!p.open) pkShow(p);
    const way = event.key === "ArrowDown" ? 1 : -1;
    for (let at = p.at + way; at >= 0 && at < p.shown.length; at += way) if (p.shown[at]) return pkAim(p, at);
  } else if (event.key === "Enter") {
    event.preventDefault();
    if (p.open && p.shown[p.at]) pkPick(p, p.shown[p.at].id);
    else if (p.free) pkClose(p);
  } else if (event.key === "Escape") {
    event.preventDefault();
    // Once for what's typed, again for the list.
    if (p.typed) { p.typed = event.target.value = ""; return pkShow(p); }
    const was = p.changing;
    pkClose(p);
    if (was) { const change = pkRoot(p).querySelector("[data-pk-change]"); if (change) change.focus(); }
  } else if (event.key === "Tab") pkClose(p);
});
