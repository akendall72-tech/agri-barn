// Skills
//
// Skill Stacks (migration 0175; before it, two lists built in: 0040, 0064,
// 0096). Each company makes its own stacks on the Training dashboard: a name,
// who it's for, and 1 to 6 levels of skills. Location admins add people to a
// stack at the level they're working on, and sign them off skill by skill in
// the Training Center; finishing every skill in a level moves someone up.
//
// The database decides who may see and sign off whom — these screens only
// decide what to show, and never offer a button the database would refuse.

let competencies = [], compSignoffs = [], levelsDone = [], techPeople = [], levelChanges = [];
let skillStacks = [], stackPeople = [];
let skillsError = null;
let skillsState = { personId: null, level: null, stack: null };
const SKILL_LEVELS_MOST = 6;

// A stack's levels, 1 to its number; the stacks still in use; who's on which.
const stackById = (id) => skillStacks.find(s => s.id === id) || null;
const stackLevels = (stack) => Array.from({ length: (stack && stack.levels) || 4 }, (_, i) => i + 1);
const activeStacks = () => skillStacks.filter(s => s.is_active);
const onStack = (personId, stackId) => stackPeople.some(m => m.person_id === personId && m.stack_id === stackId);
const stackSkills = (stackId) => competencies.filter(c => c.is_active && c.stack_id === stackId);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;

async function loadSkills() {
  const [c, p, s, d, h, k, m] = await Promise.all([
    db.from("competencies").select("*").order("sort_order"),
    // Someone who has left drops off the lists; their sign-offs stay.
    allRows(() => db.from("profiles").select("id,full_name,location_id").is("deactivated_at", null).order("id")),
    allRows(() => db.from("competency_signoffs").select("*").order("id")),
    allRows(() => db.from("skill_level_completions").select("*").order("technician_id").order("stack_id").order("level")),
    allRows(() => db.from("skill_level_changes").select("*").order("changed_at", { ascending: false }).order("id")),
    db.from("skill_stacks").select("*").order("sort_order").order("name"),
    allRows(() => db.from("skill_stack_people").select("stack_id,person_id,added_at").order("stack_id").order("person_id"))
  ]);
  const failed = [c, p, s, d, h, k, m].find(r => r.error);
  skillsError = failed ? failed.error.message : null;
  competencies = c.data || [];
  techPeople = p.data || [];
  compSignoffs = s.data || [];
  levelsDone = d.data || [];
  levelChanges = h.data || [];
  skillStacks = k.data || [];
  stackPeople = m.data || [];
}

// Where one person is on one stack: the level they're on and what's signed off.
function techProgress(personId, stackId) {
  const stack = stackById(stackId);
  const levels = stackLevels(stack), top = levels.length;
  const items = stackSkills(stackId);
  const signed = new Map(compSignoffs.filter(x => x.technician_id === personId).map(x => [x.competency_id, x]));
  const done = new Map(levelsDone.filter(x => x.technician_id === personId && x.stack_id === stackId)
    .map(x => [x.level, x]));
  const at = (level) => items.filter(c => c.level === level);
  const current = Math.min(Math.max(0, ...done.keys()) + 1, top);
  return {
    stack, levels, top, items, signed, done, at, current,
    finished: [...done.keys()].some(l => l >= top),
    count: (level) => at(level).filter(c => signed.has(c.id)).length
  };
}

function techSummary(pr) {
  if (pr.finished) return pr.top === 1 ? "Complete" : `All ${pr.top} levels complete`;
  if (!pr.items.length) return "No skills on it yet";
  if (!pr.at(pr.current).length) return `Level ${pr.current} · no skills on it yet`;
  return `Level ${pr.current} · ${pr.count(pr.current)} of ${pr.at(pr.current).length} signed off`;
}

// An owner looks after everyone; an admin, the people at the locations they
// look after (their own, and any they're covering).
const techManages = (person) => isOwner() || adminAt(person.location_id);

const techName = (person) => (person.full_name || "").trim() || "No name yet";

// Redraws the view without jumping to the top.
function refreshTechView() {
  const y = window.scrollY;
  showView("skills");
  window.scrollTo(0, y);
}

function techPersonCard(person, label, stackId, sub = "") {
  const pr = techProgress(person.id, stackId);
  const total = pr.at(pr.current).length;
  const pct = pr.finished ? 100 : (total ? Math.round(pr.count(pr.current) / total * 100) : 0);
  return `<button type="button" class="skill-person skill-level-${pr.finished ? pr.top : pr.current}" data-skill-open="${esc(person.id)}" data-skill-stack="${esc(stackId)}">
    <span class="skill-ring" style="--p:${pct}"><span>${pr.finished ? "✓" : pr.current}</span></span>
    <span style="flex:1;min-width:0"><b>${esc(label || techName(person))}</b>
      <span class="note" style="display:block">${esc(techSummary(pr))}${sub ? " · " + esc(sub) : ""}</span></span>
    <span class="note">&rsaquo;</span>
  </button>`;
}

function skillsView() {
  if (skillsError) {
    return hero("Skills", "") + `<div class="card"><p class="note">${
      /does not exist|schema cache/i.test(skillsError)
        ? "Skills isn't switched on yet — the training department is setting it up."
        : "Skills couldn't be loaded. " + esc(skillsError)}</p></div>`;
  }

  const open = skillsState.personId && techPeople.find(p => p.id === skillsState.personId);
  if (open && stackById(skillsState.stack)) return techChecklist(open, skillsState.stack);

  const stacks = activeStacks();
  const mine = stacks.filter(s => onStack(me.id, s.id));
  let html = hero("Skills",
    "Your company's Skill Stacks: levels of skills, each signed off by your location admin once they've seen you do it. Finish every skill in a level to move up to the next.");

  if (!stacks.length) {
    return html + `<div class="card"><b>No Skill Stacks yet.</b>
      <p class="note" style="margin:6px 0 0">${isOwner()
        ? "Make your company's first on the Training dashboard → Skills: a name, who it's for, its levels and their skills. Then location admins can add people to it."
        : "Your company hasn't set up any Skill Stacks yet."}</p></div>`;
  }

  if (mine.length) {
    html += `<div class="section-title">Your progress</div>
      <div class="skill-people" style="margin-bottom:22px">${mine.map(s => techPersonCard(me, s.name, s.id)).join("")}</div>`;
  }

  if (isAdmin()) {
    stacks.forEach(s => {
      const levels = stackLevels(s);
      const onIt = techPeople.filter(p => onStack(p.id, s.id) && techManages(p))
        .sort((a, b) => (locations[a.location_id] || "").localeCompare(locations[b.location_id] || "")
          || techName(a).localeCompare(techName(b)));
      const candidates = techPeople.filter(p => !onStack(p.id, s.id) && p.location_id && p.id !== me.id && techManages(p))
        .sort((a, b) => techName(a).localeCompare(techName(b)));
      html += `<div class="section-title" style="margin-top:8px">${esc(s.name)}${isOwner() ? "" : " at your location"}</div>
        ${s.about ? `<p class="note" style="margin:-4px 0 10px">${esc(s.about)}</p>` : ""}
        ${onIt.length ? `<div class="skill-people">${onIt.map(p => techPersonCard(p, "", s.id,
            isOwner() ? locations[p.location_id] || "No location" : "")).join("")}</div>`
          : `<p class="note">Nobody's on ${esc(s.name)} yet. Add people at your location below.</p>`}
        ${candidates.length ? `<div class="card" data-enroll-box="${esc(s.id)}" style="margin:18px 0 24px">
          <h2>Add someone to ${esc(s.name)}</h2>
          <div class="row" style="align-items:flex-end">
            <div style="flex:1;min-width:200px"><label>Person</label>
              <select data-enroll="person">${candidates.map(p =>
                `<option value="${esc(p.id)}">${esc(techName(p))}${isOwner() ? " — " + esc(locations[p.location_id] || "") : ""}</option>`).join("")}</select></div>
            ${levels.length > 1 ? `<div><label>Working on</label>
              <select data-enroll="level">${levels.map(l => `<option value="${l}">Level ${l}</option>`).join("")}</select></div>` : ""}
            <button data-skill-enroll="${esc(s.id)}">Add</button>
          </div>
          ${levels.length > 1 ? `<p class="note" style="margin:8px 0 0">Anyone already working above Level 1: pick their level, and the
            levels below are recorded as placed rather than signed off.</p>` : ""}
          <span class="msg"></span>
        </div>` : ""}`;
    });
  }

  if (!mine.length && !isAdmin()) {
    html += `<div class="card"><b>You're not on a Skill Stack yet.</b>
      <p class="note" style="margin:6px 0 0">Your location admin adds you to the one for your job. Your company's:</p>
      <ul class="skill-stack-list">${stacks.map(s => `<li><b>${esc(s.name)}</b>${s.about ? ` — ${esc(s.about)}` : ""}</li>`).join("")}</ul></div>`;
  }
  return html;
}

function techChecklist(person, stackId) {
  const pr = techProgress(person.id, stackId);
  const stack = pr.stack;
  const level = pr.levels.includes(skillsState.level) ? skillsState.level : pr.current;
  const canSign = techManages(person) && person.id !== me.id;
  const own = person.id === me.id;
  const onIt = onStack(person.id, stackId);
  const total = pr.at(pr.current).length, doneCount = pr.count(pr.current);
  const finishedThis = pr.done.get(level);
  const day = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
  const fromWords = (from) => from > pr.top ? (pr.top === 1 ? "finished" : `all ${pr.top} finished`) : "Level " + from;

  // Categories in list order.
  const groups = [];
  pr.at(level).forEach(c => {
    let g = groups.find(x => x.category === c.category);
    if (!g) groups.push(g = { category: c.category, items: [] });
    g.items.push(c);
  });

  return `
  ${isAdmin() ? `<button type="button" class="ghost" data-skill-back style="margin-bottom:12px">&larr; Everyone in Skills</button>` : ""}
  <div class="card skill-level-${pr.finished ? pr.top : pr.current}">
    <div class="note" style="text-transform:uppercase;letter-spacing:.08em;font-weight:600">${esc(own ? "Your progress" : techName(person))} · ${esc(stack.name)}</div>
    <h2 style="font-size:24px;margin:4px 0 10px">${pr.finished ? (pr.top === 1 ? `${esc(stack.name)} complete` : `All ${pr.top} levels complete`)
      : `Level ${pr.current}${pr.top > 1 ? ` of ${pr.top}` : ""}`}</h2>
    ${!onIt ? `<p class="note" style="margin:0 0 8px;color:#8a5e00">Not on ${esc(stack.name)} now. Their record is kept, and comes back if they're added again.</p>` : ""}
    ${pr.finished ? "" : total ? `<div class="skill-bar"><i style="width:${doneCount / total * 100}%"></i></div>
      <p class="note" style="margin:6px 0 0">${doneCount} of ${plural(total, `Level ${pr.current} skill`)} signed off · ${total - doneCount} to go</p>`
      : `<p class="note" style="margin:0">Level ${pr.current} has no skills on it yet, so it can't be finished until an owner adds some.</p>`}
    <div class="skill-chips">${pr.levels.map(l => `<span class="skill-chip skill-level-${l}${
      pr.done.has(l) || l === pr.current ? " on" : ""}">${pr.done.has(l) ? "✓ " : ""}L${l}</span>`).join("")}</div>
    ${isOwner() && !own && onIt ? `<details class="skill-change" id="skillChange" style="margin-top:14px">
      <summary>Change level</summary>
      <div class="row" style="align-items:flex-end;margin-top:10px">
        <div><label>Move to</label>
          <select data-skill-change="level">${pr.levels.map(l => `<option value="${l}"${
            l === Math.max(1, pr.current - (pr.finished ? 0 : 1)) ? " selected" : ""}>Level ${l}</option>`).join("")}</select></div>
        <div style="flex:1;min-width:220px"><label>Why — needed to move someone down</label>
          <input type="text" data-skill-change="reason" maxlength="500" placeholder="e.g. Placed too high; needs more time on hydraulics"></div>
        <button data-skill-setlevel>Change level</button>
      </div>
      <p class="note" style="margin:8px 0 0">Moving down takes the finished levels off their record; sign-offs stay.
        If the level you move them to is still fully signed off, undo the sign-offs that shouldn't count first —
        otherwise it would finish again at the next sign-off. Logged with your name, the date and the reason.</p>
      <span class="msg"></span>
    </details>` : ""}
    ${canSign && onIt ? `<div class="row" style="margin-top:14px"><button type="button" class="ghost" data-skill-takeoff>Take off ${esc(stack.name)}</button><span class="msg"></span></div>` : ""}
  </div>

  ${levelChanges.filter(x => x.technician_id === person.id && x.stack_id === stackId).slice(0, 3).map(x => `
    <div class="card skill-level-${x.to_level}" style="padding:12px 16px">
      <b style="color:var(--tl)">${x.to_level < x.from_level ? "↓ Moved down" : "↑ Moved up"} from ${
        fromWords(x.from_level)} to Level ${x.to_level}</b>
      <div class="note">${x.changed_by_name ? "by " + esc(x.changed_by_name) + " · " : ""}${day(x.changed_at)}</div>
      ${x.reason ? `<div class="note"><i>“${esc(x.reason)}”</i></div>` : ""}
    </div>`).join("")}

  ${pr.top > 1 ? `<div class="skill-tabs" style="grid-template-columns:repeat(${pr.top},1fr)">${pr.levels.map(l => `<button type="button" class="skill-tab skill-level-${l}${l === level ? " on" : ""}"
    data-skill-level="${l}">Level ${l}<small>${pr.count(l)}/${pr.at(l).length}</small></button>`).join("")}</div>` : ""}

  ${finishedThis ? `<p class="skill-level-${level}" style="color:var(--tl);margin:0 0 6px">✓ ${
      finishedThis.placed ? `Placed past Level ${level} when added` : `Level ${level} finished`}${
      finishedThis.completed_at ? " on " + day(finishedThis.completed_at) : ""}.</p>`
    : level > pr.current ? `<p class="note" style="margin:0 0 6px">Skills here can be signed off early. They count once
      Level ${pr.current} is finished.</p>` : ""}

  ${groups.length ? "" : `<p class="note">No skills on Level ${level} yet.</p>`}
  ${groups.map(g => `
    <div class="skill-cat">${esc(g.category)}</div>
    <div class="skill-list skill-level-${level}">${g.items.map(c => {
      const s = pr.signed.get(c.id);
      return `<div class="skill-item${s ? " done" : ""}">
        <span class="skill-check"></span>
        <span class="skill-name">${esc(c.name)}
          ${s ? `<span class="note">Signed off by ${esc(s.signed_by_name || "an admin")} · ${day(s.signed_at)}</span>
                 ${s.note ? `<span class="note"><i>“${esc(s.note)}”</i></span>` : ""}`
              : finishedThis ? `<span class="note" style="color:#8a5e00">Added after this level was finished — doesn't affect the level</span>` : ""}
        </span>
        ${canSign && onIt && !s ? `<button type="button" class="pdf" data-skill-signoff="${esc(c.id)}">Sign off</button>` : ""}
        ${canSign && s ? `<button type="button" class="ghost" data-skill-remove="${esc(s.id)}" title="Remove this sign-off">Undo</button>` : ""}
      </div>`;
    }).join("")}</div>`).join("")}`;
}

document.addEventListener("click", async (event) => {
  const openBtn = event.target.closest("[data-skill-open]");
  if (openBtn) {
    skillsState = { personId: openBtn.dataset.skillOpen, level: null, stack: openBtn.dataset.skillStack };
    return showView("skills");
  }
  if (event.target.closest("[data-skill-back]")) {
    skillsState = { personId: null, level: null, stack: null };
    return showView("skills");
  }
  const levelBtn = event.target.closest("[data-skill-level]");
  if (levelBtn) {
    skillsState.level = Number(levelBtn.dataset.skillLevel);
    return refreshTechView();
  }

  const signBtn = event.target.closest("[data-skill-signoff]");
  if (signBtn) {
    const person = techPeople.find(p => p.id === skillsState.personId);
    const item = competencies.find(c => c.id === signBtn.dataset.skillSignoff);
    if (!person || !item) return;
    const note = window.prompt(`Sign off for ${techName(person)}:\n\n${item.name}\n\n` +
      `You're confirming you've seen them do this. Add a note if you like (the machine, the job):`, "");
    if (note === null) return;
    signBtn.disabled = true;
    const { error } = await db.from("competency_signoffs")
      .insert({ technician_id: person.id, competency_id: item.id, note: note.trim() || null });
    if (error) { signBtn.disabled = false; return alert(error.message); }
    // If that finished a level, they (and the owners) get a notification.
    // The server checks, and announces each finished level once.
    notify("skill_level", person.id);
    await loadSkills();
    return refreshTechView();
  }

  const undoBtn = event.target.closest("[data-skill-remove]");
  if (undoBtn) {
    if (!confirm("Remove this sign-off? Use this for one signed off by mistake. A level already finished stays finished.")) return;
    const { data, error } = await db.from("competency_signoffs").delete().eq("id", undoBtn.dataset.skillRemove).select();
    if (error) return alert(error.message);
    if (!data || !data.length) return alert("That sign-off wasn't removed — it isn't yours to change.");
    await loadSkills();
    return refreshTechView();
  }

  const setBtn = event.target.closest("[data-skill-setlevel]");
  if (setBtn) {
    const box = $("skillChange");
    const person = techPeople.find(p => p.id === skillsState.personId);
    const level = Number(box.querySelector('[data-skill-change="level"]').value);
    const reason = box.querySelector('[data-skill-change="reason"]').value.trim();
    setBtn.disabled = true;
    const { error } = await db.rpc("set_stack_level", { target: person.id, stack: skillsState.stack,
      new_level: level, reason: reason || null });
    setBtn.disabled = false;
    // The database says exactly why a change isn't allowed; show that.
    if (error) return speak(box, error.message, true);
    skillsState.level = null;
    await loadSkills();
    return refreshTechView();
  }

  const offBtn = event.target.closest("[data-skill-takeoff]");
  if (offBtn) {
    const person = techPeople.find(p => p.id === skillsState.personId);
    const stack = stackById(skillsState.stack);
    if (!person || !stack) return;
    if (!confirm(`Take ${techName(person)} off ${stack.name}?\n\nTheir sign-offs and finished levels are kept, and come back if they're added again.`)) return;
    offBtn.disabled = true;
    const { error } = await db.rpc("set_skill_stack", { target: person.id, stack: stack.id, enrolled: false, starting_level: 1 });
    offBtn.disabled = false;
    if (error) return speak(offBtn.parentElement, error.message, true);
    await loadSkills();
    skillsState = { personId: null, level: null, stack: null };
    return showView("skills");
  }

  const enrollBtn = event.target.closest("[data-skill-enroll]");
  if (enrollBtn) {
    const box = enrollBtn.closest("[data-enroll-box]");
    const target = box.querySelector('[data-enroll="person"]').value;
    const levelBox = box.querySelector('[data-enroll="level"]');
    enrollBtn.disabled = true;
    const { error } = await db.rpc("set_skill_stack", { target, stack: enrollBtn.dataset.skillEnroll,
      enrolled: true, starting_level: levelBox ? Number(levelBox.value) : 1 });
    enrollBtn.disabled = false;
    if (error) return speak(box, error.message, true);
    await loadSkills();
    return refreshTechView();
  }
});

// For the Training dashboard: how many are on each stack.
function skillsPanelHtml() {
  if (skillsError) return `<p class="sx-empty">${esc(skillsError)}</p>`;
  const stacks = activeStacks();
  if (!stacks.length) return `<p class="sx-empty">No Skill Stacks yet. Make your company's first here.</p>`;
  return sxRankHtml(stacks.map(s => [`${s.name} · ${plural(stackSkills(s.id).length, "skill")}`,
    stackPeople.filter(m => m.stack_id === s.id && techPeople.some(p => p.id === m.person_id)).length]), "")
    + `<p class="sx-sub">People on each Skill Stack. Sign-offs are in the Training Center; the stacks and their skills are kept here.</p>`;
}

// ---- admin: the stacks and their skills (owners) ----------------------------------
//
// Training dashboard → Skills, in the cab look. Every stack is a card; open one
// to see its levels and their skills, add and change skills, or change the stack
// itself under Edit details. A new stack is a name, who it's for and its levels.

let skAdminView = "list", skAdminStack = null, skAdminLevel = 1, skOpenSkill = null;
let skShowRetired = false, skDetailsOpen = false;
// Each level's colour, as the Training Center shows it, lit for the cab.
const SK_LEVEL_LIT = ["green", "slate", "amber", "red", "violet", "teal"];
const skLit = (level) => lit(SK_LEVEL_LIT[(level - 1) % SK_LEVEL_LIT.length]);
const skBySortOrder = (a, b) => (a.sort_order || 0) - (b.sort_order || 0) || a.name.localeCompare(b.name);

// Someone on a stack, of the people still here.
const skPeopleOn = (stackId) => stackPeople.filter(m => m.stack_id === stackId && techPeople.some(p => p.id === m.person_id));

function skFacts(s) {
  const all = competencies.filter(c => c.stack_id === s.id);
  const people = skPeopleOn(s.id);
  return {
    all, skills: all.filter(c => c.is_active), retired: all.filter(c => !c.is_active), people,
    locations: new Set(people.map(m => (techPeople.find(p => p.id === m.person_id) || {}).location_id).filter(Boolean)).size,
    finished: new Set(levelsDone.filter(x => x.stack_id === s.id && x.level >= s.levels
      && people.some(m => m.person_id === x.technician_id)).map(x => x.technician_id)).size,
    // Anything on it at all: a stack with nothing can be deleted.
    anything: all.length > 0 || stackPeople.some(m => m.stack_id === s.id)
      || levelsDone.some(x => x.stack_id === s.id) || levelChanges.some(x => x.stack_id === s.id),
    // The highest level with a skill or a finished level on it: it can't have fewer.
    levelsUsed: Math.max(0, ...all.map(c => c.level), ...levelsDone.filter(x => x.stack_id === s.id).map(x => x.level))
  };
}

function renderSkillsAdmin() {
  const box = $("skillsAdmin");
  if (!box) return;
  if (skillsError) {
    box.innerHTML = `<div class="card"><p class="error">${/does not exist|schema cache/i.test(skillsError)
      ? "Run migration 0175 in the SQL editor, then reload this page." : esc(skillsError)}</p></div>`;
    return;
  }
  const stack = stackById(skAdminStack);
  if (skAdminView === "stack" && !stack) skAdminView = "list";
  box.innerHTML = `<div class="sx cab-admin sk" style="${lit("amber")}">${
    skAdminView === "new" ? skNewHtml() : skAdminView === "stack" ? skStackHtml(stack) : skListHtml()}</div>`;
}

// ---- every stack

function skListHtml() {
  const current = activeStacks(), retired = skillStacks.filter(s => !s.is_active);
  const shown = skShowRetired ? retired : current;
  const onOne = new Set(current.flatMap(s => skPeopleOn(s.id).map(m => m.person_id))).size;
  const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString();
  const finishedYear = levelsDone.filter(x => !x.placed && (x.completed_at || "") >= yearAgo
    && current.some(s => s.id === x.stack_id)).length;
  return `
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Training · Skills</span>
        <h2>${esc(companyName())}'s Skill Stacks</h2>
        <p>Paths for growing in a job, each with up to six levels of skills. Location admins add people to a stack and sign
          them off in the Training Center once they've seen each skill done. <b>Open</b> a stack to change its skills, its
          levels or its name.</p>
      </div>
      <button type="button" class="pg-new" data-sk-new>${icon("plus", 17)}New Skill Stack</button>
    </section>
    <div class="sx-tiles" style="--n:3">
      ${cabTile("Skill Stacks", sxNum(current.length), retired.length ? `${retired.length} retired` : "In use", { colour: "amber" })}
      ${cabTile("People on one", sxNum(onOne), "Across every stack", { colour: "slate" })}
      ${cabTile("Levels finished", sxNum(finishedYear), "In the last 12 months", { colour: "green" })}
    </div>
    <section class="sx-panel" style="${lit("amber")}">
      <header><h3>${skShowRetired ? "Retired" : "Skill Stacks"}</h3><span>${shown.length}</span>
        ${retired.length || skShowRetired ? `<button type="button" class="pdf pg-archived" data-sk-retired>${skShowRetired
          ? "Skill Stacks in use" : `Retired · ${retired.length}`}</button>` : ""}</header>
      ${shown.length ? `<div class="sk-stacks">${shown.map(skCardHtml).join("")}</div>`
        : `<p class="sx-empty">${skShowRetired ? "Nothing retired."
          : "No Skill Stacks yet. <b>New Skill Stack</b> makes the first: Service Technicians, Parts Counter, Sales."}</p>`}
    </section>`;
}

function skCardHtml(s) {
  const f = skFacts(s);
  return `<button type="button" class="cab-card sk-stack${s.is_active ? "" : " off"}" data-sk-open="${esc(s.id)}" style="${lit("amber")}">
    <span class="sk-stack-head"><b>${esc(s.name)}</b>${s.is_active ? "" : `<span class="cab-tag">Retired</span>`}</span>
    ${s.about ? `<span class="sk-about">${esc(s.about)}</span>` : ""}
    <span class="sk-rungs" aria-label="Skills on each level">${stackLevels(s).map(l =>
      `<span class="sk-rung" style="${skLit(l)}"><i>L${l}</i>${f.skills.filter(c => c.level === l).length}</span>`).join("")}</span>
    <span class="sk-facts">${plural(f.skills.length, "skill")} · ${plural(f.people.length, "person", "people")}${
      f.finished ? ` · ${f.finished} finished` : ""}</span>
    <span class="cab-chev" aria-hidden="true">&rsaquo;</span>
  </button>`;
}

// ---- a new stack

function skNewHtml() {
  return `
    <button type="button" class="cab-back" data-sk-back>${icon("chevronLeft", 16)}All Skill Stacks</button>
    <section class="sx-panel" style="${lit("amber")}" data-sk-form="new">
      <header><h3>New Skill Stack</h3></header>
      <p class="note">A path for growing in a job. Name it, say who it's for, and choose how many levels it has. Its skills
        come next, then location admins can add people to it.</p>
      ${skFieldsHtml(null)}
      <div class="row">
        <button type="button" data-sk-stack="create">Make the Skill Stack</button>
        <span class="msg" id="skStackMsg"></span>
      </div>
    </section>`;
}

function skFieldsHtml(s, f) {
  const used = f ? f.levelsUsed : 0;
  return `<div class="fields">
      <div><label for="skName">Name</label>
        <input type="text" id="skName" data-sf="name" maxlength="60" value="${esc(s ? s.name : "")}" placeholder="e.g. Service Technicians"></div>
      <div class="wide"><label for="skAbout">Who it's for</label>
        <input type="text" id="skAbout" data-sf="about" maxlength="300" value="${esc(s ? s.about || "" : "")}"
          placeholder="e.g. Technicians in the shop and the field, from their first day to diagnostics"></div>
      <div><label for="skLevels">Levels</label>
        <select id="skLevels" data-sf="levels">${Array.from({ length: SKILL_LEVELS_MOST }, (_, i) => i + 1).map(n =>
          `<option value="${n}"${n === (s ? s.levels : 4) ? " selected" : ""}${n < used ? " disabled" : ""}>${n}</option>`).join("")}</select></div>
    </div>
    ${used > 1 ? `<p class="note">It keeps at least ${used} levels while Level ${used} has skills or finished levels on it.</p>` : ""}`;
}

// ---- one stack

function skStackHtml(s) {
  const f = skFacts(s);
  const levels = stackLevels(s);
  if (!levels.includes(skAdminLevel)) skAdminLevel = 1;
  const level = skAdminLevel;
  const rows = f.all.filter(c => c.level === level).sort((a, b) => (b.is_active - a.is_active) || skBySortOrder(a, b));
  const active = rows.filter(c => c.is_active);
  const signed = (id) => new Set(compSignoffs.filter(x => x.competency_id === id).map(x => x.technician_id)).size;
  return `
    <button type="button" class="cab-back" data-sk-back>${icon("chevronLeft", 16)}All Skill Stacks</button>
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">Skill Stack${s.is_active ? "" : " · retired"}</span>
        <h2>${esc(s.name)}</h2>
        <p>${s.about ? esc(s.about) : "No line yet about who it's for. <b>Edit details</b> adds one."}</p>
      </div>
      <button type="button" class="pg-new" data-sk-details aria-expanded="${skDetailsOpen}">${icon(skDetailsOpen ? "close" : "pencil", 16)}${
        skDetailsOpen ? "Close details" : "Edit details"}</button>
    </section>
    ${skDetailsOpen ? `<section class="sx-panel" style="${lit("amber")}" data-sk-form="${esc(s.id)}">
      <header><h3>Details</h3><span>${s.is_active ? "In use" : "Retired"}</span></header>
      ${skFieldsHtml(s, f)}
      <div class="row">
        <button type="button" data-sk-stack="save">Save</button>
        <button type="button" class="ghost" data-sk-stack="${s.is_active ? "retire" : "restore"}">${s.is_active ? "Retire the stack" : "Restore the stack"}</button>
        ${f.anything ? "" : `<button type="button" class="ghost" data-sk-stack="delete">Delete it</button>`}
        <span class="msg" id="skStackMsg"></span>
      </div>
    </section>` : ""}
    <div class="sx-tiles" style="--n:4">
      ${cabTile("Levels", levels.length, levels.length === 1 ? "One list of skills" : `Level 1 to ${levels.length}`, { colour: "violet" })}
      ${cabTile("Skills", sxNum(f.skills.length), f.retired.length ? `${f.retired.length} retired` : levels.length > 1 ? "Across its levels" : "On it", { colour: "amber" })}
      ${cabTile("People on it", sxNum(f.people.length), f.locations ? `At ${plural(f.locations, "location")}` : "Added in the Training Center", { colour: "slate" })}
      ${cabTile("Finished it", sxNum(f.finished), "Every level signed off", { colour: "green" })}
    </div>
    <section class="sx-panel" style="${skLit(level)}">
      <header><h3>${levels.length > 1 ? `Level ${level}` : "Skills"}</h3><span>${plural(active.length, "skill")}${
        rows.length > active.length ? `, ${rows.length - active.length} retired` : ""}</span></header>
      ${levels.length > 1 ? `<div class="sk-levels" role="tablist" aria-label="Levels">${levels.map(l =>
        `<button type="button" role="tab" class="sk-level${l === level ? " on" : ""}" style="${skLit(l)}" data-sk-level="${l}"
          aria-selected="${l === level}">Level ${l}<span>${f.skills.filter(c => c.level === l).length}</span></button>`).join("")}</div>` : ""}
      ${rows.length ? `<div class="lc-scroll grows"><table class="lc-table cab-list sk-skills">
        <thead><tr><th>#</th><th>Skill</th><th>Category</th><th>Signed off</th><th></th></tr></thead>
        <tbody>${rows.map(c => {
          const n = active.indexOf(c), open = skOpenSkill === c.id;
          return `<tr class="${c.is_active ? "" : "off"}${open ? " open" : ""}">
            <td>${c.is_active ? n + 1 : ""}</td>
            <td><b>${esc(c.name)}</b>${c.is_active ? "" : `<small>Retired</small>`}</td>
            <td>${esc(c.category)}</td>
            <td>${plural(signed(c.id), "person", "people")}</td>
            <td><span class="sk-do">
              ${c.is_active ? `<button type="button" class="ghost cab-arrow" data-sk-move="${esc(c.id)}:up" aria-label="Move ${esc(c.name)} up"${n === 0 ? " disabled" : ""}>&uarr;</button>
              <button type="button" class="ghost cab-arrow" data-sk-move="${esc(c.id)}:down" aria-label="Move ${esc(c.name)} down"${n === active.length - 1 ? " disabled" : ""}>&darr;</button>` : ""}
              <button type="button" class="pdf" data-sk-edit="${esc(c.id)}" aria-expanded="${open}">${open ? "Close" : "Edit"}</button></span></td>
          </tr>
          ${open ? `<tr class="editor"><td colspan="5">${skSkillEditorHtml(s, c)}</td></tr>` : ""}`;
        }).join("")}</tbody>
      </table></div>` : `<p class="sx-empty">No skills on ${levels.length > 1 ? `Level ${level}` : "it"} yet. Add the first below.</p>`}
      <div class="row cab-add sk-add">
        <input type="text" id="skNewName" maxlength="300" placeholder="New skill, e.g. Perform a hydraulic flow test" aria-label="New skill">
        <input type="text" id="skNewCategory" list="skCategories" maxlength="80" placeholder="Category" aria-label="Category">
        <button type="button" data-sk-add>${levels.length > 1 ? `Add to Level ${level}` : "Add the skill"}</button>
        <span class="msg" id="skAddMsg"></span>
      </div>
      <datalist id="skCategories">${[...new Set(f.all.map(c => c.category))].sort().map(c => `<option value="${esc(c)}">`).join("")}</datalist>
    </section>`;
}

function skSkillEditorHtml(s, c) {
  const levels = stackLevels(s);
  return `<div class="sk-edit" data-sk-skill="${esc(c.id)}">
    <div class="fields">
      <div class="wide"><label for="skEditName">Skill</label>
        <input type="text" id="skEditName" data-cf="name" maxlength="300" value="${esc(c.name)}"></div>
      <div><label for="skEditCategory">Category</label>
        <input type="text" id="skEditCategory" data-cf="category" list="skCategories" maxlength="80" value="${esc(c.category)}"></div>
      ${levels.length > 1 ? `<div><label for="skEditLevel">Level</label>
        <select id="skEditLevel" data-cf="level">${levels.map(l =>
          `<option value="${l}"${l === c.level ? " selected" : ""}>Level ${l}</option>`).join("")}</select></div>` : ""}
    </div>
    <div class="row">
      <button type="button" data-sk-skill-act="save">Save</button>
      <button type="button" class="ghost" data-sk-skill-act="${c.is_active ? "retire" : "restore"}">${c.is_active ? "Retire" : "Restore"}</button>
      <span class="msg" id="skSkillMsg"></span>
    </div>
  </div>`;
}

// Redraws, keeping the scroll, then says how it went in the message by that id.
async function skRedraw(msgId, text, bad) {
  const y = window.scrollY;
  await loadSkills();
  renderSkillsAdmin();
  window.scrollTo(0, y);
  if (msgId && $(msgId)) speak($(msgId).parentElement, text, bad);
}

$("admin").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.matches("#skNewName, #skNewCategory")) {
    event.preventDefault();
    const add = document.querySelector("[data-sk-add]");
    if (add) add.click();
  }
});

$("admin").addEventListener("click", async (event) => {
  const t = event.target;
  if (t.closest("[data-sk-new]")) { skAdminView = "new"; renderSkillsAdmin(); window.scrollTo(0, 0); return $("skName").focus(); }
  if (t.closest("[data-sk-back]")) {
    skAdminView = "list"; skOpenSkill = null; skDetailsOpen = false;
    renderSkillsAdmin(); return window.scrollTo(0, 0);
  }
  const openBtn = t.closest("[data-sk-open]");
  if (openBtn) {
    skAdminView = "stack"; skAdminStack = openBtn.dataset.skOpen; skAdminLevel = 1; skOpenSkill = null; skDetailsOpen = false;
    renderSkillsAdmin(); return window.scrollTo(0, 0);
  }
  if (t.closest("[data-sk-retired]")) { skShowRetired = !skShowRetired; return renderSkillsAdmin(); }
  if (t.closest("[data-sk-details]")) { skDetailsOpen = !skDetailsOpen; return renderSkillsAdmin(); }
  const levelBtn = t.closest("[data-sk-level]");
  if (levelBtn) { skAdminLevel = Number(levelBtn.dataset.skLevel); skOpenSkill = null; return renderSkillsAdmin(); }
  const editBtn = t.closest("[data-sk-edit]");
  if (editBtn) {
    skOpenSkill = skOpenSkill === editBtn.dataset.skEdit ? null : editBtn.dataset.skEdit;
    renderSkillsAdmin();
    if (skOpenSkill && $("skEditName")) $("skEditName").focus();
    return;
  }

  // The stack itself: make, save, retire, restore, delete.
  const stackBtn = t.closest("[data-sk-stack]");
  if (stackBtn) {
    const form = stackBtn.closest("[data-sk-form]");
    const act = stackBtn.dataset.skStack;
    const stack = stackById(form.dataset.skForm);
    const get = (f) => form.querySelector(`[data-sf="${f}"]`).value.trim();
    const fields = { name: get("name"), about: get("about") || null, levels: Number(get("levels")) };
    const say = (text, bad) => speak($("skStackMsg").parentElement, text, bad);
    if ((act === "create" || act === "save") && !fields.name) return say("A Skill Stack needs a name.", true);
    if (act === "delete" && !confirm(`Delete ${stack.name}? There's nothing on it yet, so nothing else goes with it.`)) return;
    if (act === "retire" && !confirm(`Retire ${stack.name}?\n\nIt comes off everyone's Skills screen and nobody new can be added. Its people, skills and sign-offs are kept, and Restore brings it all back.`)) return;
    stackBtn.disabled = true;
    const result = act === "create"
      ? await db.from("skill_stacks").insert({ ...fields, is_active: true,
          sort_order: skillStacks.reduce((m, x) => Math.max(m, x.sort_order || 0), 0) + 10 }).select()
      : act === "delete" ? await db.from("skill_stacks").delete().eq("id", stack.id).select()
      : await db.from("skill_stacks").update(act === "save" ? fields : { is_active: act === "restore" }).eq("id", stack.id).select();
    stackBtn.disabled = false;
    if (result.error) {
      return say(/skill_stacks_name_once|duplicate key/.test(result.error.message)
        ? "There's already a Skill Stack with that name." : result.error.message, true);
    }
    if (!result.data || !result.data.length) return say("Nothing changed — only an owner keeps the Skill Stacks.", true);
    if (act === "create") {
      skAdminView = "stack"; skAdminStack = result.data[0].id; skAdminLevel = 1; skDetailsOpen = false;
      await skRedraw("skAddMsg", "Made. Add its first skills here.", false);
      return $("skNewName") && $("skNewName").focus();
    }
    if (act === "delete") { skAdminView = "list"; skDetailsOpen = false; skShowRetired = false; return skRedraw(null); }
    if (act === "retire" || act === "restore") skDetailsOpen = false;
    return skRedraw(act === "save" ? "skStackMsg" : null, "Saved.", false);
  }

  const stack = stackById(skAdminStack);
  if (!stack) return;

  // A new skill on the level showing.
  if (t.closest("[data-sk-add]")) {
    const name = $("skNewName").value.trim(), category = $("skNewCategory").value.trim();
    const say = (text, bad) => speak($("skAddMsg").parentElement, text, bad);
    if (!name || !category) return say("A skill needs a name and a category.", true);
    const level = skAdminLevel;
    const order = competencies.filter(c => c.stack_id === stack.id && c.level === level)
      .reduce((m, c) => Math.max(m, c.sort_order || 0), 0) + 10;
    const { data, error } = await db.from("competencies")
      .insert({ name, category, level, sort_order: order, stack_id: stack.id, is_active: true }).select();
    if (error) return say(error.message, true);
    if (!data || !data.length) return say("Nothing added — only an owner can change the skills.", true);
    await skRedraw("skAddMsg", `Added${stack.levels > 1 ? ` to Level ${level}` : ""}.`, false);
    // Keep the category for the next one, as skills usually come a few at a time.
    $("skNewCategory").value = category;
    return $("skNewName").focus();
  }

  // Up or down within its level.
  const moveBtn = t.closest("[data-sk-move]");
  if (moveBtn) {
    const [id, way] = moveBtn.dataset.skMove.split(":");
    const item = competencies.find(c => c.id === id);
    const list = competencies.filter(c => c.stack_id === stack.id && c.level === item.level && c.is_active).sort(skBySortOrder);
    const at = list.indexOf(item), to = way === "up" ? at - 1 : at + 1;
    if (to < 0 || to >= list.length) return;
    const other = list[to];
    // Two different numbers trade places; otherwise the level is numbered afresh in its new order.
    let changes;
    if ((item.sort_order || 0) !== (other.sort_order || 0)) {
      changes = [[item.id, other.sort_order], [other.id, item.sort_order]];
    } else {
      [list[at], list[to]] = [list[to], list[at]];
      changes = list.map((c, i) => [c.id, (i + 1) * 10]).filter(([cid, n]) => competencies.find(c => c.id === cid).sort_order !== n);
    }
    moveBtn.disabled = true;
    const results = await Promise.all(changes.map(([cid, n]) => db.from("competencies").update({ sort_order: n }).eq("id", cid)));
    const failed = results.find(r => r.error);
    return skRedraw(failed ? "skAddMsg" : null, failed ? failed.error.message : "", true);
  }

  // Save, retire or restore the skill being edited.
  const skillBtn = t.closest("[data-sk-skill-act]");
  if (skillBtn) {
    const box = skillBtn.closest("[data-sk-skill]");
    const item = competencies.find(c => c.id === box.dataset.skSkill);
    const act = skillBtn.dataset.skSkillAct;
    const say = (text, bad) => speak($("skSkillMsg").parentElement, text, bad);
    let patch = { is_active: act === "restore" };
    if (act === "save") {
      const levelBox = box.querySelector('[data-cf="level"]');
      patch = { name: box.querySelector('[data-cf="name"]').value.trim(),
        category: box.querySelector('[data-cf="category"]').value.trim(),
        level: levelBox ? Number(levelBox.value) : item.level };
      if (!patch.name || !patch.category) return say("A skill needs a name and a category.", true);
      // Moved to another level: it goes to the end of that level's list.
      if (patch.level !== item.level) {
        patch.sort_order = competencies.filter(c => c.stack_id === stack.id && c.level === patch.level)
          .reduce((m, c) => Math.max(m, c.sort_order || 0), 0) + 10;
      }
    }
    skillBtn.disabled = true;
    const { data, error } = await db.from("competencies").update(patch).eq("id", item.id).select();
    skillBtn.disabled = false;
    if (error) return say(error.message, true);
    if (!data || !data.length) return say("Nothing changed — only an owner can change the skills.", true);
    if (act === "save" && patch.level !== item.level) {
      skOpenSkill = null;
      return skRedraw("skAddMsg", `Moved to Level ${patch.level}.`, false);
    }
    if (act !== "save") skOpenSkill = null;
    return skRedraw(act === "save" ? "skSkillMsg" : "skAddMsg", act === "retire"
      ? "Retired. It's off everyone's list; who signed it off is kept." : act === "restore" ? "Restored." : "Saved.", false);
  }
});

HOW_IT_WORKS.skillsadmin = () => [
  ["Skill Stacks", [
    "A stack is a set of skills for one kind of job, like Service Technicians, on one to six levels. Make as many as you need.",
    "Someone works on one level at a time. Finishing every skill on it moves them up."]],
  ["Skills", [
    "Open a stack to add skills to its levels. The category is the heading a skill is listed under, and the arrows set the order.",
    "Word each one as something you can watch someone do. That's what an admin signs off."]],
  ["People, and signing off", [
    "Neither is done here. They're in the Training Center, under <b>Skills</b>: a location's admins add their own people and sign them off, and owners can do it for anyone.",
    "Nobody signs off their own."]],
  ["Adding to a level later", [
    "A finished level stays finished. A skill added since shows on their list as added since, and doesn't move anyone back down."]],
  ["Retire or restore", [
    "<b>Retire</b> takes a skill, or a whole stack, off everyone's screen and keeps every sign-off. <b>Restore</b> brings it back.",
    "Changes reach phones the next time Skills opens."]],
  ["What it doesn't touch", [
    `Skills aren't training hours, and don't change anyone's job. ${companyHas("agco") ? `AGCO's levels are separate, on ${cabGoto("agco", "Technician Development")}.` : "Classes and credit go on training records by themselves."}`]]
];
