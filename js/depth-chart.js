// The Depth Chart
//
// Training dashboard → Development: which Level 4, 5 and 6 courses each location
// has someone trained in, who they are, and where it rests on one person.

// Read from the ticks behind the Technician Development Map (agco-map.js), and
// nothing here changes them. A technician is where the People list has them now.
//
// Every course is a line of its own, just as the catalog lists it. A machine's
// Level 4 and Level 6 courses are never put together, on purpose: the catalog
// names them differently and some have only one of the two, so it would be a guess.

const DC_LEVELS = [4, 5, 6];
// Told apart by someone color-blind too, and never amber: that's one person deep.
const DC_COLOUR = { 4: "teal", 5: "violet", 6: "green" };
// at: the location showing, or "all". show: every course, one level's (4, 5, 6),
// the ones resting on one person ("one") or on nobody ("none"). open: the square
// of the board that's open, as { course, at }.
const dcState = { at: "all", show: "all", open: null };

// "Round Balers" from "Level 4 Foundation Technician: Round Balers".
const dcName = (title) => String(title || "").replace(/^\s*level\s*\d+[^:]*:\s*/i, "").trim() || String(title || "");
const dcTechs = (n) => `${sxNum(n)} ${n === 1 ? "technician" : "technicians"}`;
// How deep: nobody, one, two, three or four, five or more.
const dcStep = (n) => n < 3 ? n : n < 5 ? 3 : 4;
const dcAt = (course, at) => at === "all" ? course.who : course.who.filter(p => p.at === at);
// Everything before this level is complete, so a course at it can be next.
const dcReady = (person, level) => person.reached >= level - 1;

function dcModel() {
  const levels = agcoWithRules((agcoCatalog && agcoCatalog.levels) || []);
  const ticks = new Map();
  agcoMarks.forEach(m => {
    if (!ticks.has(m.person_key)) ticks.set(m.person_key, new Set());
    ticks.get(m.person_key).add(m.course_key);
  });
  const places = new Map();
  const people = agcoTechs().map(t => {
    const id = storeLocation(t.store), at = id || `store ${storeKey(t.store)}`;
    const has = ticks.get(t.person_key) || new Set();
    const person = { key: t.person_key, name: agcoName(t), at, has, reached: agcoLevels(has, levels).reached };
    if (!places.has(at)) {
      const place = allLocations.find(l => l.id === id);
      places.set(at, { at, name: id ? locations[id] || id : t.store || "No location", order: place ? place.sort_order || 0 : 1e6, people: [] });
    }
    places.get(at).people.push(person);
    return person;
  });
  const courses = levels.filter(l => DC_LEVELS.includes(l.level)).flatMap(l => l.courses.map(c => {
    const key = agcoCourseKey(c);
    return { key, level: l.level, title: c.title, name: dcName(c.title), added: !!c.added, who: people.filter(p => p.has.has(key)) };
  }));
  return { levels: levels.filter(l => DC_LEVELS.includes(l.level)), courses, people,
    places: [...places.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)) };
}

// The courses showing, of one location's or everyone's.
function dcShown(m) {
  const { at, show } = dcState;
  if (show === "one") return m.courses.filter(c => at === "all" ? m.places.some(p => dcAt(c, p.at).length === 1) : dcAt(c, at).length === 1);
  if (show === "none") return m.courses.filter(c => !dcAt(c, at).length);
  return show === "all" ? m.courses : m.courses.filter(c => c.level === show);
}

// ---- the pieces

// Someone, by name: their ticks open on Technician Development.
const dcMan = (p) => `<button type="button" class="dc-man" data-dc-person="${esc(p.key)}" title="${esc(p.name)}: see their courses">
  <i aria-hidden="true">${esc(initials(p.name))}</i>${esc(p.name)}</button>`;
const dcSign = (level) => `<i class="dc-sign" style="${lit(DC_COLOUR[level])}">${level}</i>`;

function dcTilesHtml(m, here) {
  const people = here ? here.people : m.people;
  const singles = here ? m.courses.filter(c => dcAt(c, here.at).length === 1).length
    : m.places.reduce((n, p) => n + m.courses.filter(c => dcAt(c, p.at).length === 1).length, 0);
  const nobody = m.courses.filter(c => !dcAt(c, dcState.at).length).length;
  const tile = (show, label, value, sub, colour) => cabTile(label, value, sub, { colour, data: `data-dc-show="${show}"`, on: dcState.show === show });
  return `<div class="sx-tiles" style="--n:5">
    ${m.levels.map(l => {
      const courses = m.courses.filter(c => c.level === l.level);
      const n = people.filter(p => courses.some(c => p.has.has(c.key))).length;
      const covered = courses.filter(c => dcAt(c, dcState.at).length).length;
      return tile(l.level, `Level ${l.level}`, `${sxNum(n)}<small> of ${sxNum(people.length)}</small>`,
        `${covered} of ${courses.length} courses covered`, DC_COLOUR[l.level]);
    }).join("")}
    ${tile("one", "One person deep", sxNum(singles), here ? "courses only one technician here has" : "courses down to one person at a location", "amber")}
    ${tile("none", "Nobody yet", sxNum(nobody), here ? "courses nobody here has" : "courses nobody has, anywhere", "red")}
  </div>`;
}

// Every location at a glance: a block for each course, in the board's order on
// every card, so the same gap is in the same spot.
function dcPlacesHtml(m) {
  const widest = Math.max(...m.levels.map(l => m.courses.filter(c => c.level === l.level).length));
  return `<section class="sx-panel" style="${lit("slate")}">
    <header><h3>By location</h3><span>A block for every course · click a location to open it</span></header>
    <div class="dc-locs" style="--n:${widest}">${m.places.map(p => {
      const levels = m.levels.map(l => {
        const counts = m.courses.filter(c => c.level === l.level).map(c => dcAt(c, p.at).length);
        return { level: l.level, counts, covered: counts.filter(Boolean).length };
      });
      return `<button type="button" class="dc-loc" data-dc-store="${esc(p.at)}" aria-label="${esc(`${p.name}, ${dcTechs(p.people.length)}. ${
          levels.map(l => `Level ${l.level}: ${l.covered} of ${l.counts.length} courses covered`).join(". ")}.`)}">
        <span class="dc-loc-top"><b>${esc(p.name)}</b><em>${dcTechs(p.people.length)}</em></span>
        ${levels.map(l => `<span class="dc-strip" style="${lit(DC_COLOUR[l.level])}">${dcSign(l.level)}
          <span class="dc-blocks">${l.counts.map(n => `<i class="s${dcStep(n)}"></i>`).join("")}</span>
          <b>${l.covered}<small> of ${l.counts.length}</small></b></span>`).join("")}
      </button>`;
    }).join("")}</div>
  </section>`;
}

const dcKey = () => `<div class="dc-key"><span>Technicians trained</span>
  ${[["s0", "Nobody"], ["s1", "1"], ["s2", "2"], ["s3", "3 or 4"], ["s4", "5 or more"]].map(([step, words]) =>
    `<span><i class="${step}" style="${lit("teal")}"></i>${words}</span>`).join("")}</div>`;

// Every course against every location, each square the number trained.
function dcBoardHtml(m) {
  const shown = dcShown(m), most = Math.max(1, ...m.courses.map(c => c.who.length));
  const words = { all: "Every course", one: "Courses down to one person somewhere", none: "Courses nobody has" }[dcState.show] || `Level ${dcState.show}`;
  const square = (c, at, name, n, extra) => {
    const open = dcState.open && dcState.open.course === c.key && dcState.open.at === at;
    const who = dcAt(c, at).map(p => p.name).join(", ") || "Nobody yet";
    return `<button type="button" class="${extra}${open ? " open" : ""}" data-dc-course="${esc(c.key)}" data-dc-at="${esc(at)}" aria-expanded="${!!open}"
      title="${esc(`${c.name}, ${name}: ${who}`)}" aria-label="${esc(`${c.name}, ${name}: ${n ? dcTechs(n) : "nobody"}`)}">`;
  };
  return `<section class="sx-panel" style="${lit("teal")}">
    <header><h3>The board</h3><span>${esc(words)} · click a square to see who</span></header>
    ${dcKey()}
    ${!shown.length ? `<p class="sx-empty sx-clear">${icon("checkCircle", 18)} ${dcState.show === "none" ? "Somebody has every one of them." : "None rest on one person."}</p>` : `
    <div class="lc-scroll dc-scroll"><table class="lc-table dc-board${dcState.show === "one" ? " singles" : ""}" style="--places:${m.places.length}">
      <thead><tr><th scope="col">Course</th>${m.places.map(p =>
        `<th scope="col"><button type="button" data-dc-store="${esc(p.at)}" title="Open ${esc(p.name)}">${esc(p.name)}</button></th>`).join("")}<th scope="col">All</th></tr></thead>
      ${m.levels.filter(l => shown.some(c => c.level === l.level)).map(l => `<tbody style="${lit(DC_COLOUR[l.level])}">
        <tr class="dc-group"><th colspan="${m.places.length + 2}" scope="rowgroup"><span>${dcSign(l.level)}Level ${l.level}<small>${esc(l.name)}</small></span></th></tr>
        ${shown.filter(c => c.level === l.level).map(c => `<tr>
          <th scope="row" class="lc-who">${esc(c.name)}${c.added ? `<small>Added here</small>` : ""}</th>
          ${m.places.map(p => { const n = dcAt(c, p.at).length;
            return `<td>${square(c, p.at, p.name, n, `dc-square s${dcStep(n)}`)}${n || ""}</button></td>`; }).join("")}
          <td>${square(c, "all", "every location", c.who.length, "dc-all")}<b>${c.who.length}</b><span><i style="width:${Math.round(100 * c.who.length / most)}%"></i></span></button></td>
        </tr>${dcState.open && dcState.open.course === c.key ? `<tr class="dc-open"><td colspan="${m.places.length + 2}">${dcWhoHtml(m, c)}</td></tr>` : ""}`).join("")}
      </tbody>`).join("")}
    </table></div>`}
  </section>`;
}

// What opens under a square: who has the course there, and who could be next.
function dcWhoHtml(m, c) {
  const at = dcState.open.at, place = m.places.find(p => p.at === at);
  const has = dcAt(c, at), ready = (place ? place.people : m.people).filter(p => !p.has.has(c.key) && dcReady(p, c.level));
  const men = (list) => `<div class="dc-men">${list.map(dcMan).join("")}</div>`;
  const byPlace = (list) => m.places.map(p => [p, list.filter(x => x.at === p.at)]).filter(([, x]) => x.length)
    .map(([p, x]) => `<div class="dc-by"><span>${esc(p.name)}</span>${men(x)}</div>`).join("");
  const without = m.places.filter(p => !dcAt(c, p.at).length).map(p => p.name);
  return `<div class="dc-who">
    <header><b>${dcSign(c.level)}${esc(c.name)}</b><span>${place ? esc(place.name) : "Every location"}</span>
      <button type="button" class="sx-link" data-dc-close>Close &times;</button></header>
    ${place && has.length === 1 ? `<p class="dc-warn">${esc(has[0].name)} is the only one at ${esc(place.name)} with it.</p>` : ""}
    <div class="dc-two">
      <div><h4>Trained · ${has.length}</h4>${!has.length ? `<p class="sx-empty">Nobody${place ? ` at ${esc(place.name)}` : ""} yet.</p>` : place ? men(has) : byPlace(has)}
        ${!place && has.length && without.length ? `<p class="sx-sub">Nobody at ${esc(without.join(", "))}.</p>` : ""}</div>
      <div><h4>Ready for it · ${ready.length}</h4>${!ready.length ? `<p class="sx-empty">Nobody${place ? " here" : ""} without it has every level before Level ${c.level} complete.</p>`
        : place ? men(ready) : byPlace(ready)}
        ${ready.length ? `<p class="sx-sub">Every level before Level ${c.level} complete, and not this course yet.</p>` : ""}</div>
    </div>
  </div>`;
}

// One location: a card for every course with the names on it, then everyone there.
function dcPlaceHtml(m, here) {
  const shown = dcShown(m);
  const panels = m.levels.filter(l => shown.some(c => c.level === l.level)).map(l => {
    const all = m.courses.filter(c => c.level === l.level), next = here.people.filter(p => p.reached === l.level - 1);
    return `<section class="sx-panel" style="${lit(DC_COLOUR[l.level])}">
      <header><h3>Level ${l.level}</h3><span>${esc(l.name)} · ${all.filter(c => dcAt(c, here.at).length).length} of ${all.length} courses covered</span></header>
      <div class="dc-cards">${shown.filter(c => c.level === l.level).map(c => {
        const who = dcAt(c, here.at);
        return `<div class="dc-card${who.length ? "" : " empty"}">
          <div class="dc-card-top"><b>${esc(c.name)}</b><em class="s${dcStep(who.length)}">${who.length}</em></div>
          ${who.length ? `<div class="dc-men">${who.map(dcMan).join("")}</div>` : `<p>Nobody yet</p>`}
          ${who.length === 1 ? `<p class="dc-warn">One person deep</p>` : ""}
        </div>`; }).join("")}</div>
      ${next.length ? `<div class="dc-next"><span>Next up for Level ${l.level}</span><div class="dc-men">${next.map(dcMan).join("")}</div></div>` : ""}
    </section>`;
  });
  const depth = (p) => m.courses.filter(c => p.has.has(c.key));
  const lineup = here.people.map(p => ({ p, has: depth(p) }))
    .sort((a, b) => b.p.reached - a.p.reached || b.has.length - a.has.length || a.p.name.localeCompare(b.p.name));
  return `${panels.join("") || `<section class="sx-panel" style="${lit("green")}"><p class="sx-empty sx-clear">${icon("checkCircle", 18)} ${
      dcState.show === "none" ? `Somebody at ${esc(here.name)} has every one of them.` : `No course at ${esc(here.name)} rests on one person.`}</p></section>`}
    <section class="sx-panel" style="${lit("slate")}">
      <header><h3>The lineup</h3><span>${dcTechs(here.people.length)}, furthest along first</span></header>
      <div class="dc-lineup">${lineup.map(({ p, has }) => `<div class="dc-line">
        <div>${dcMan(p)}<small>${p.reached >= 6 ? "Every level complete" : p.reached ? `Level ${p.reached} reached` : "Level 1 not complete yet"}</small></div>
        <div class="dc-tags">${has.map(c => `<span style="${lit(DC_COLOUR[c.level])}">${dcSign(c.level)}${esc(c.name)}</span>`).join("")
          || `<em>No Level 4, 5 or 6 course yet</em>`}</div>
      </div>`).join("")}</div>
    </section>`;
}

// ---- the page

function renderDepthChart() {
  const box = $("depthChart");
  if (!box) return;
  const m = dcModel();
  const hero = (title, words, more = "") => `<section class="sx-hero dc-hero"><div class="sx-hero-text">
      <span class="sx-kicker">Development · Depth Chart</span><h2>${title}</h2><p>${words}</p></div>
      <button type="button" class="dc-tick" data-dc-ticks>${isTrainingManager() ? "Tick courses" : "See courses"}</button>${more}</section>`;
  if (agcoError || !m.courses.length || !m.people.length) {
    box.innerHTML = `<div class="sx cab-admin dc" style="${lit("teal")}">${hero("Nothing to chart yet", agcoError ? esc(agcoError)
      : !m.courses.length ? `Upload AGCO's catalog first, on ${cabGoto("agcocatalog", "AGCO Training Catalog")}.`
      : `Nobody on the People list counts as a technician yet: ${cabGoto("jobs", "Jobs")} says which titles do.`)}</div>`;
    return;
  }
  const here = m.places.find(p => p.at === dcState.at) || null;
  if (!here) dcState.at = "all";
  const people = here ? here.people : m.people;
  const trained = people.filter(p => m.courses.some(c => p.has.has(c.key))).length;
  const pill = (at, name) => `<button type="button" class="sx-who-pill${dcState.at === at ? " on" : ""}" data-dc-store="${esc(at)}" aria-pressed="${dcState.at === at}">${esc(name)}</button>`;
  const place = listPlace(box, `${dcState.at} ${dcState.show}`);
  box.innerHTML = `<div class="sx cab-admin dc" style="${lit("teal")}">
    ${hero(here ? `How deep is ${esc(here.name)}?` : "How deep is every location?",
      `<b>${trained} of ${dcTechs(people.length)}</b>${here ? ` at ${esc(here.name)}` : ""} ${trained === 1 ? "has" : "have"} a Level 4, 5 or 6 course.
        ${here ? "Every course and who has it, then everyone here." : "See which courses each location has covered, who has them, and where it's down to one person."}`,
      `<div class="sx-who-pills dc-pills" role="group" aria-label="Location">${pill("all", "Every location")}${m.places.map(p => pill(p.at, p.name)).join("")}</div>`)}
    ${dcTilesHtml(m, here)}
    ${here ? dcPlaceHtml(m, here) : dcPlacesHtml(m) + dcBoardHtml(m)}
  </div>`;
  place();
}

// Someone's ticks, or everyone's, on Technician Development.
function dcOpenTicks(person) {
  agcoEdit.mode = "people";
  agcoEdit.person = person || null;
  renderAgcoTechs();
  document.querySelector('#trainingNav [data-tab="agco"]').click();
  if (person) $("agcoTechCard").scrollIntoView({ block: "start" });
}

document.addEventListener("click", (event) => {
  const b = event.target.closest("[data-dc-store], [data-dc-show], [data-dc-course], [data-dc-close], [data-dc-person], [data-dc-ticks]");
  if (!b) return;
  const d = b.dataset;
  if (d.dcPerson || "dcTicks" in d) return dcOpenTicks(d.dcPerson);
  // Drawn again, with the keyboard still on what was pressed.
  const draw = (find) => {
    renderDepthChart();
    const again = [...$("depthChart").querySelectorAll("button")].find(find);
    if (again) again.focus({ preventScroll: true });
  };
  if (d.dcStore) {
    const pill = b.classList.contains("sx-who-pill");
    dcState.at = d.dcStore; dcState.open = null;
    draw(x => x.classList.contains("sx-who-pill") && x.dataset.dcStore === d.dcStore);
    if (!pill) window.scrollTo(0, 0);
    return;
  }
  if (d.dcShow) {
    const show = Number(d.dcShow) || d.dcShow;
    dcState.show = dcState.show === show ? "all" : show; dcState.open = null;
    return draw(x => x.dataset.dcShow === d.dcShow);
  }
  const was = dcState.open || {}, course = d.dcCourse || was.course, at = d.dcAt || was.at;
  dcState.open = "dcClose" in d || (was.course === course && was.at === at) ? null : { course, at };
  draw(x => x.dataset.dcCourse === course && x.dataset.dcAt === at);
});

HOW_IT_WORKS.depthchart = () => [
  ["What it shows", [
    "Every Level 4, 5 and 6 course, and how many technicians at each location have it. Levels 1 to 3 are on the development map, and not here.",
    "Each course is a line of its own, just as AGCO's catalog lists it. A machine's Level 4 and Level 6 courses aren't added together.",
    `Courses you added yourself on ${cabGoto("agco", "Technician Development")} are here too, marked <b>Added here</b>.`]],
  ["Finding your way", [
    "Pick a location at the top, or click one anywhere on the page. It opens with a card for every course and the names on it, then everyone there.",
    "The tiles narrow the page: one level, the courses down to one person, or the ones nobody has. Click it again for everything.",
    "On the board, click a square to see who's trained there and who's ready for it. The number under <b>All</b> does the same for every location."]],
  ["What the colors mean", [
    "Each level has its own color, and a square is brighter the more people have the course. An empty one is nobody.",
    "On a location's card, each block is a course, in the same order as the board. The same gap is in the same spot on every card."]],
  ["Ready, and next up", [
    "<b>Ready for it</b> is anyone without the course who has every level before it complete.",
    "<b>Next up</b> on a location's page is whoever has reached the level just before, so this one is next for them.",
    "It goes by levels only. It doesn't check what AGCO asks for before one particular course."]],
  ["Where it comes from", [
    `The ticks behind everyone's development map. Click a name, or <b>${isTrainingManager() ? "Tick courses" : "See courses"}</b>, to open them on ${cabGoto("agco", "Technician Development")}. A tick there shows here as soon as you come back.`,
    "Nothing on this page changes anything.",
    `Someone counts at the location the People list has them at now. When they move, their training moves with them, and when they leave, it stops counting.`]],
  ["If someone's missing", [
    `They aren't on the People list, or their job title doesn't count as a technician: ${cabGoto("jobs", "Jobs")} says which do.`,
    "A class they took doesn't tick itself. If a course is missing, it hasn't been ticked for them yet.",
    "A location with no technicians isn't on the chart."]]
];
