// Lift Plans
//
// Crane lift and rigging plans, as the app has them: writing one, fixing one
// that came back, reading one, approving it or sending it back, its PDF, and
// the table on the Safety dashboard. The Crane Center lists them (riggingView,
// in crane.js).
//
// The database is the rule, not this page (0003, 0009, 0024, 0034, 0037,
// 0099). You see your own plans, a location admin the plans of the locations
// they look after, an owner all of them. Nobody approves their own; a reviewer
// approves or sends back but can't edit; an approved plan can't be changed.
// Who wrote a plan, its location and its review are stamped by the database,
// so this page never sends them.

// ---- the form's words, as the app has them (LiftPlan.swift) -----------------
//
// The database keeps raw values on purpose, so the wording can be corrected
// without rewriting old records. The PDF takes the same words, made plain.

const CRANE_TYPES = {
  bridge: "Bridge crane — single trolley",
  truck: "Service truck crane"
};

const WEIGHT_METHODS = {
  nameplate: "Equipment / nameplate data",
  specSheet: "Manufacturer spec sheet",
  calculation: "Engineering calculation",
  scale: "Certified scale weight",
  billOfLading: "Bill of lading / shipping docs",
  estimated: "Estimated by rigger"
};

// Split as the paper form splits them: the first four are the rigging, the
// rest the crane and the site.
const INSPECTION_ITEMS = [
  ["slings", "Slings/chains free of cuts, fraying, kinks or corrosion"],
  ["hooks", "Hooks free of cracks or deformation; safety latches work"],
  ["shackles", "Shackles — correct pin, no wear, hand-tight plus a turn"],
  ["hardwareMarked", "Rigging hardware rated capacity marked and legible"],
  ["wireRope", "Wire rope free of broken wires, birdcaging, corrosion"],
  ["belowHookTagged", "Below-the-hook device inspected and tagged current"],
  ["limitSwitches", "Crane hoist limit switches / brakes tested"],
  ["outriggers", "Outriggers fully deployed and cribbed (truck crane)"]
];
const LP_RIGGING_CHECKS = ["slings", "hooks", "shackles", "hardwareMarked"];

const STATUS_LABELS = {
  submitted: "Awaiting approval",
  changes_requested: "Changes requested",
  approved: "Approved"
};
const planLabel = (plan) => STATUS_LABELS[plan.status] || "—";

// The form as it is now (LiftPlan.currentFormVersion). Version 2 dropped the
// below-the-hook device and hitch type fields and added the picture of the
// lift; version 3 took the crane's capacity at this configuration in pounds;
// version 4 keeps a weight unit (0182), takes the rated capacity and each
// rigging item's rated WLL and weight as numbers, works out the total weight
// (the load and the rigging), and takes a bridge crane's nameplate as its
// capacity.
const LP_FORM_VERSION = 4;
// LiftPlan.maxPhotos, and what the database allows.
const LP_MAX_PHOTOS = 4;

// ---- weights -------------------------------------------------------------------
//
// A plan is written in one unit, picked under Job information, and every
// weight box on it is in that unit. What's kept is always pounds (0182), so a
// build from before reads every plan right; the unit is what it's shown in.
// LiftPlan.WeightUnit in the app is the same four. Change both or neither.
const LP_UNITS = {
  lbs: { label: "LBS", short: "lbs", pounds: 1, places: 1 },
  tons: { label: "Tons (2,000 lbs)", short: "tons", pounds: 2000, places: 3 },
  kg: { label: "Kg", short: "kg", pounds: 2.20462262185, places: 1 },
  t: { label: "Metric tons (1,000 kg)", short: "t", pounds: 2204.62262185, places: 3 }
};
const lpUnit = (key) => LP_UNITS[key] || LP_UNITS.lbs;

// A number of pounds as someone wrote it: "4000", "4,000" or "4,000 lbs".
// One number, and no words but lb, lbs or pounds: "5 ton", "about 3,000",
// "2,000 lbs at 10 ft" and "5 ton (10,000 lbs)" are null rather than a guess.
// Until form version 3 every digit was read as one figure, so the last of
// those was 510,000 and a lift looked like 1% of capacity.
//
// LiftPlan.pounds(in:) in the app reads exactly the same way. Change both or
// neither.
function lpPounds(text) {
  // A comma between thousands is part of the number: "10,000" is one.
  const plain = String(text ?? "").replace(/(?<=[0-9]),(?=[0-9]{3}(?![0-9]))/g, "");
  const numbers = plain.match(/[0-9]+(?:\.[0-9]+)?/g) || [];
  if (numbers.length !== 1) return null;
  const words = plain.replace(numbers[0], "").toLowerCase().replace(/[^a-z]/g, "");
  return ["", "lb", "lbs", "pound", "pounds"].includes(words) ? Number(numbers[0]) : null;
}

// A number as it's typed in a weight box: "4000", "4,000" or "2.5". The unit
// is beside the box, so nothing else. LiftPlan.number(in:) in the app.
function lpNumber(text) {
  const plain = String(text ?? "").trim().replace(/(?<=[0-9]),(?=[0-9]{3}(?![0-9]))/g, "");
  return /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(plain) ? Number(plain) : null;
}

// How many of a rigging item: the one number in its Qty box, else one.
// LiftPlan.count(in:) in the app.
function lpQty(text) {
  const numbers = String(text ?? "").match(/[0-9]+(?:\.[0-9]+)?/g) || [];
  return numbers.length === 1 ? Number(numbers[0]) : 1;
}

// How a weight is kept in words on the plan, as the app keeps it: "4,000 lbs".
const lpPoundsText = (n) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} lbs`;

// A figure with no more decimals than it needs, US style: 4,000 and 2.5.
const lpFigure = (n, places) => Number(n).toLocaleString("en-US", { maximumFractionDigits: places });
const lpNum = (n) => n == null || n === "" || !Number.isFinite(Number(n)) ? null : Number(n);

// A weight kept in pounds, shown in a plan's unit: "2.5 tons", "1,134 kg".
function lpWeight(pounds, unit) {
  if (lpNum(pounds) == null) return "";
  const u = lpUnit(unit);
  return `${lpFigure(lpNum(pounds) / u.pounds, u.places)} ${u.short}`;
}
// A weight kept in words, in a plan's unit when it's a number of pounds, and
// as written when it isn't ("5 ton", from before form version 4).
function lpWeightText(text, unit) {
  const pounds = lpPounds(text);
  return pounds == null ? String(text ?? "").trim() : lpWeight(pounds, unit);
}
// A weight kept in pounds as it goes back into a box, in the plan's unit.
const lpBoxValue = (pounds, unit) => lpNum(pounds) == null ? ""
  : lpFigure(lpNum(pounds) / lpUnit(unit).pounds, lpUnit(unit).places + 1);
// What's in a weight box, in pounds, or null when it isn't a number.
const lpToPounds = (text, unit) => { const n = lpNumber(text); return n == null ? null : n * lpUnit(unit).pounds; };
// A box as it was filled in from the plan (text, unit, pounds, and the words
// saved), so one nobody has touched keeps the plan's own figure: a 2.5 lb
// shackle shown as 0.0013 tons would otherwise come back as 2.6 lbs.
const lpShown = (text, unit, pounds, saved = "") => ({ text: String(text), unit, pounds: lpNum(pounds), saved: String(saved ?? "").trim() });
const lpUntouched = (text, unit, shown) => !!shown && shown.unit === unit && String(text).trim() === shown.text.trim();
const lpBoxPounds = (text, unit, shown) => lpUntouched(text, unit, shown) ? shown.pounds : lpToPounds(text, unit);

// The share of the crane's capacity a lift uses, worked out rather than typed:
// the one figure on the form where a slip is most likely to hurt someone. As
// the app works it out (computedPercentCapacity), and nothing rather than a
// guess when the capacity isn't one number of pounds.
function lpPercent(total, capacityText) {
  const capacity = lpPounds(capacityText);
  if (total == null || !Number.isFinite(Number(total)) || capacity == null || capacity <= 0) return null;
  return Number(total) / capacity * 100;
}
// A saved plan's, worked out from what's on it, as the app shows it.
const lpPlanPercent = (plan) => lpPercent(plan.total_weight, plan.capacity_at_config);
// A total weight and a capacity in words, from before form version 3.
const lpPercentUnknown = (plan) => lpPlanPercent(plan) == null && plan.total_weight != null
  && !!String(plan.capacity_at_config || "").trim();

// Caution from 80%, not only over 100: by the time a plan reads 100% it's
// already wrong, and there's still time to change the set-up at 80.
const lpLevel = (percent) => percent == null || percent < 80 ? "normal" : percent <= 100 ? "caution" : "over";

const lpWhen = (iso) => iso ? new Date(iso).toLocaleString("en-US",
  { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
const lpSummary = (plan) => String(plan.job_description || "").trim() || String(plan.location || "").trim() || "Untitled lift";
const lpTint = { submitted: "amber", changes_requested: "red", approved: "deep" };
const lpLevelTint = { normal: "green", caution: "amber", over: "red" };

// ---- the Summary -----------------------------------------------------------------
//
// The weights, the crane's capacity and the rigging's, and how much of each
// the lift uses: from the form as it's filled in, or a plan as it was saved.
// The total weight is the load and the rigging (each item's weight times its
// Qty). The rigging's capacity is its weakest item, the lowest rated WLL, as
// chosen on 8 Dec 2026: on the safe side, though a two-leg bridle reads
// as if one sling held it all. Only plans from form version 4 check the
// rigging; older ones were written without it. LiftPlan works it out the same.
function lpFigures({ unit, load, rows, total, crane, craneWhat, rigging }) {
  const riggingWeight = rows.reduce((sum, r) => sum + (r.weight == null ? 0 : r.weight * r.qty), 0);
  const weight = total !== undefined ? total : load == null ? null : load + riggingWeight;
  const weakest = rigging
    ? rows.filter(r => r.wll != null && r.wll > 0).reduce((low, r) => !low || r.wll < low.wll ? r : low, null) : null;
  const share = (capacity) => weight == null || capacity == null || capacity <= 0 ? null : weight / capacity * 100;
  return { unit, load, riggingWeight, weighed: rows.some(r => r.weight != null), total: weight, crane, craneWhat,
    cranePct: share(crane), weakest, rigPct: weakest ? share(weakest.wll) : null, rigging };
}

const lpRigName = (r, i) => String(r.item || "").trim() || `item ${i + 1}`;

// From the form, as it's being filled in.
function lpDraftFigures(d) {
  const v = d.values, unit = v.weight_unit;
  const rows = d.rigging.map((r, i) => ({ name: lpRigName(r, i), wll: lpBoxPounds(r.wll, unit, r.shown.wll),
    weight: lpBoxPounds(r.weight, unit, r.shown.weight), qty: lpQty(r.qty) }));
  const crane = v.crane_type === "bridge" ? lpBoxPounds(v.rated_capacity, unit, d.shown.rated_capacity)
    : v.crane_type === "truck" ? lpBoxPounds(v.capacity_at_config, unit, d.shown.capacity_at_config) : null;
  return lpFigures({ unit, load: lpBoxPounds(v.load_weight, unit, d.shown.load_weight), rows, crane,
    craneWhat: v.crane_type === "bridge" ? "rated" : "radius", rigging: true });
}

// From a plan as it was saved. A bridge crane's capacity at this radius is its
// nameplate from form version 4, so the one column serves every plan.
function lpPlanFigures(plan) {
  const v4 = (plan.form_version || 0) >= 4;
  const rows = (plan.rigging || []).map((r, i) => ({ name: lpRigName(r, i), wll: lpPounds(r.wll),
    weight: lpNum(r.weight), qty: lpQty(r.qty) }));
  return lpFigures({ unit: plan.weight_unit, load: lpNum(plan.load_weight), rows, total: lpNum(plan.total_weight),
    crane: lpPounds(plan.capacity_at_config),
    craneWhat: !v4 ? "config" : plan.crane_type === "bridge" ? "rated" : "radius", rigging: v4 });
}

const LP_CRANE_WHAT = {
  rated: ["The nameplate: a bridge crane's capacity.", "the crane's rated capacity"],
  radius: ["At this radius, from the load chart.", "the crane's capacity at this radius"],
  config: ["At this radius / configuration.", "the crane capacity given for this configuration"]
};

function lpMeterHtml(title, capacity, pct, about, empty) {
  if (pct == null) {
    return `<div class="lp-meter empty"><div class="lp-meter-top"><span>${esc(title)}</span><b>${esc(capacity || "—")}</b></div>
      <p class="lp-hint">${esc(empty)}</p></div>`;
  }
  return `<div class="lp-meter" style="${lit(lpLevelTint[lpLevel(pct)])}">
    <div class="lp-meter-top"><span>${esc(title)}</span><b>${esc(capacity)}</b></div>
    <div class="lp-gauge-bar" aria-hidden="true"><i style="width:${Math.min(100, Math.max(0, pct)).toFixed(1)}%"></i><s></s></div>
    <div class="lp-meter-foot"><span class="lp-hint">${esc(about)}</span><em>${Math.round(pct)}%</em></div>
  </div>`;
}

// The Summary card's insides. `forming`: on the form, where what's missing is
// said as what to fill in.
function lpSummaryHtml(f, forming, craneType) {
  const w = (pounds) => lpWeight(pounds, f.unit) || "—";
  const tiles = f.rigging
    ? `<div class="lp-sum-tiles"><div><span>Load</span><b>${w(f.load)}</b></div>
        <div><span>Rigging</span><b>${f.weighed ? w(f.riggingWeight) : "—"}</b></div>
        <div class="total"><span>Total weight</span><b>${w(f.total)}</b></div></div>`
    : `<div class="lp-sum-tiles two"><div><span>Load</span><b>${w(f.load)}</b></div>
        <div class="total"><span>Total weight</span><b>${w(f.total)}</b></div></div>`;
  const craneEmpty = !forming
    ? (f.crane == null ? "No crane capacity was given as a number of pounds, so this wasn't worked out." : "No total weight.")
    : !craneType ? "Pick the crane type above, then put in its capacity."
    : f.crane == null ? (craneType === "bridge" ? "Put in the crane's rated capacity, above, to see how much of it this lift uses."
      : "Put in the crane's capacity at this radius, above, to see how much of it this lift uses.")
    : "Put in the load weight to see how much of the crane's capacity this lift uses.";
  const crane = lpMeterHtml("Crane capacity", f.crane == null ? "" : w(f.crane), f.cranePct,
    (LP_CRANE_WHAT[f.craneWhat] || LP_CRANE_WHAT.config)[0], craneEmpty);
  const rigEmpty = !f.weakest ? (forming ? "Put in each rigging item's rated WLL to check the rigging's capacity."
    : "No rated WLL was given as a number, so this wasn't worked out.") : "Put in the load weight to check the rigging's capacity.";
  const rig = f.rigging ? lpMeterHtml("Rigging capacity", f.weakest ? w(f.weakest.wll) : "", f.rigPct,
    f.weakest ? `The weakest item: ${f.weakest.name}.` : "", rigEmpty) : "";
  return tiles + `<div class="lp-meters${f.rigging ? "" : " one"}">${crane}${rig}</div>`
    + `<p class="lp-hint lp-sum-note">Caution from 80% of either capacity.${f.rigging
      ? " The total is the load and the rigging; the rigging's capacity is its lowest rated WLL." : ""}</p>`;
}

// Warns from 80% of the crane's capacity or the rigging's: a calculated
// figure, not an engineering control, but the number on a plan where a
// mistake is most likely to hurt someone.
function lpWarningsHtml(f, reading) {
  const alert = (level, title, words) => `<div class="crane-alert lp-warn ${level === "over" ? "removed" : "caution"}">${warnIcon}<div>
    <b>${esc(title)}</b><p>${esc(words)}</p></div></div>`;
  const after = (level) => reading ? "" : level === "over" ? " Check the figures before submitting."
    : " Re-check the weight and the set-up before going ahead.";
  const out = [];
  const crane = lpLevel(f.cranePct), rig = lpLevel(f.rigPct);
  const what = (LP_CRANE_WHAT[f.craneWhat] || LP_CRANE_WHAT.config)[1];
  if (crane !== "normal") {
    out.push(alert(crane, crane === "over" ? "Over the crane's capacity" : "Over 80% of the crane's capacity",
      (crane === "over" ? `The total weight is more than ${what}.` : `This lift uses ${Math.round(f.cranePct)}% of ${what}.`) + after(crane)));
  }
  if (rig !== "normal" && f.weakest) {
    const which = `the rated WLL of the ${f.weakest.name} (${lpWeight(f.weakest.wll, f.unit)}), the weakest item in the rigging`;
    out.push(alert(rig, rig === "over" ? "Over the rigging's capacity" : "Over 80% of the rigging's capacity",
      (rig === "over" ? `The total weight is more than ${which}.` : `This lift uses ${Math.round(f.rigPct)}% of ${which}.`) + after(rig)));
  }
  return out.join("");
}

// The database says no in plain words for the rules that matter; say them as
// the app does (LiftPlanStore.message).
function lpRefusal(error) {
  const text = String((error && error.message) || error || "");
  if (/approved and can no longer be changed/.test(text)) return "This plan has been approved, so it can't be changed.";
  if (/Only an administrator/.test(text)) return "Only an administrator can approve or return a lift plan.";
  if (/cannot approve your own/.test(text)) return "You can't approve your own lift plan — someone else has to review it.";
  if (/cannot edit it/.test(text)) return "A reviewer can approve this plan or ask for changes, but can't edit it.";
  if (/row-level security/i.test(text)) return "Your account isn't allowed to do that with this plan.";
  if (/failed to fetch|network|offline/i.test(text)) return "No connection. Check you're online and try again.";
  return `That didn't save. ${text}`;
}

// Plans again after a change, so what's shown is what the database made of
// it: the stamped name and location, the review, the new submitted time.
// Every plan still waiting or sent back, and any submitted or reviewed in the
// last 12 months. Older approved plans are one button away.
const PLANS_RECENT_DAYS = 365;
let plansAll = false;
function readPlans() {
  return allRows(() => {
    const read = db.from("lift_plans").select("*"), since = sinceDay(PLANS_RECENT_DAYS);
    return (plansAll ? read : read.or(`status.neq.approved,submitted_at.gte.${since},reviewed_at.gte.${since}`))
      .order("submitted_at", { ascending: false }).order("id");
  });
}

async function loadPlans() {
  const { data, error } = await readPlans();
  if (!error) plans = data || [];
}

const plansOlderHtml = () => plansAll ? ""
  : showOlderHtml("plans", "Show older lift plans", "Plans from the last 12 months are shown, and every one still waiting.");

olderLoaders.plans = async () => {
  plansAll = true;
  await loadPlans();
  const y = window.scrollY;
  if (document.body.dataset.page === "safety") showSafety(safetyTab); else showView("rigging");
  window.scrollTo(0, y);
};

// ---- where things are --------------------------------------------------------

let lpOpenId = null;       // the plan on the plan page
let lpDraft = null;        // the plan being written, or fixed after it came back
let lpReturning = false;   // a reviewer's "what needs to change?" box is open
let lpNotice = "";         // said once at the top of the plan page, after a change
const lpPhotoUrls = {};    // signed links to plan photos, so each is signed once

function lpOpen(id) {
  lpOpenId = id;
  lpReturning = false;
  lpNotice = "";
  showView("liftplan");
}

// Signed links for the photos, then into whichever pictures on the page are
// waiting for them.
async function lpSignPhotos(paths) {
  const missing = [...new Set(paths)].filter(p => !lpPhotoUrls[p]);
  try {
    if (missing.length) {
      const { data } = await db.storage.from("lift-plan-photos").createSignedUrls(missing, 3600);
      (data || []).forEach(r => { if (r.signedUrl) lpPhotoUrls[r.path] = r.signedUrl; });
    }
  } catch (error) {
    console.log("lift plan photos not signed", error);
  }
  document.querySelectorAll("img[data-lp-photo]").forEach(img => {
    const url = lpPhotoUrls[img.dataset.lpPhoto];
    if (url) { img.src = url; img.removeAttribute("data-lp-photo"); }
  });
}

// A picture as it waits for its link: signed already, or filled in once it is.
const lpImg = (path) => lpPhotoUrls[path]
  ? `<img src="${esc(lpPhotoUrls[path])}" alt="Picture of lift">`
  : `<img data-lp-photo="${esc(path)}" alt="Picture of lift">`;

// ---- the list, on the Crane Center ---------------------------------------------

function planRow(plan) {
  const own = plan.created_by === me.id;
  const photos = (plan.photo_paths || []).length;
  const f = lpPlanFigures(plan), pct = f.cranePct, rig = lpLevel(f.rigPct);

  return `<div class="plan-card ${esc(plan.status || "")}">
    <button type="button" class="plan-main" data-lp-open="${esc(plan.id)}">
      <span class="cab-tag">${planLabel(plan)}</span>
      <span class="plan-title">${esc(lpSummary(plan))}</span>
      <span class="plan-meta">
        <span>${icon("calendar", 13)}${fmtDate((plan.lift_date || "").slice(0, 10))}</span>
        <span>${icon("pin", 13)}${esc(plan.location || "No site")}</span>
        ${own ? "" : `<span>${icon("person", 13)}${esc(plan.created_by_name || "Unknown")}</span>`}
        ${pct == null ? "" : `<span class="lp-pct ${lpLevel(pct)}">${Math.round(pct)}% of the crane</span>`}
        ${rig === "normal" ? "" : `<span class="lp-pct ${rig}">${Math.round(f.rigPct)}% of the rigging</span>`}
        ${photos ? `<span>${icon("camera", 13)}${photos} photo${photos === 1 ? "" : "s"}</span>` : ""}
      </span>
      ${plan.review_note ? `<span class="plan-note"><b>Note</b>${esc(plan.review_note)}</span>` : ""}
    </button>
    <div class="plan-actions">
      ${isAdmin() && plan.status === "submitted" && !own
        ? `<button type="button" class="approve" data-lp-open="${esc(plan.id)}">Review</button>` : ""}
      ${own && plan.status === "changes_requested"
        ? `<button type="button" class="approve" data-lp-edit="${esc(plan.id)}">${icon("pencil", 14)}Edit &amp; resubmit</button>` : ""}
      <button type="button" class="quiet pdf" data-plan="${esc(plan.id)}">${icon("doc", 14)}PDF</button>
    </div>
  </div>`;
}

// The way into the form, at the top of the Crane Center: a new plan, or the
// one already started.
function lpNewCard() {
  const d = lpDraft;
  const started = d && lpSummary(d.values) !== "Untitled lift" ? lpSummary(d.values) : "";
  return `<button type="button" class="cab-card lp-new" data-lp-new style="${lit("green")}">
    <span class="cab-glyph">${icon(d ? "pencil" : "plus", 22)}</span>
    <span class="lp-new-main"><b>${d ? (d.editing ? "Continue fixing your plan" : "Continue your lift plan") : "New Lift Plan"}</b>
      <span>${d ? esc(started || "Started, not sent yet.") : lpLiveStandards().length
        ? "Start a blank plan, or from a standard plan." : "Fill out a crane lift and rigging plan."}</span></span>
    <span class="cab-chev" aria-hidden="true">&rsaquo;</span>
  </button>`;
}

// ---- one plan ---------------------------------------------------------------

function liftPlanView() {
  const plan = plans.find(p => p.id === lpOpenId);
  if (!plan) {
    return hero("Lift Plan") + `<div class="sr-empty"><b>That lift plan isn't in your list.</b>
      <p>It may have been deleted, or it belongs to a location you don't look after.</p>
      <p><button type="button" class="ghost" data-view="rigging">Back to the Crane Center</button></p></div>`;
  }
  const own = plan.created_by === me.id;
  const approved = plan.status === "approved";
  // As the app: an admin acts on a plan until it's approved, never their own.
  const canReview = isAdmin() && !approved && !own;
  const canEdit = own && plan.status === "changes_requested";
  const v4 = (plan.form_version || 0) >= 4;
  const unit = plan.weight_unit;
  const f = lpPlanFigures(plan);
  const reviewer = plan.reviewed_by && people.find(p => p.id === plan.reviewed_by);
  const rigging = (plan.rigging || []).filter(r => ["item", "type", "size", "wll", "qty", "angle"].some(k => String(r[k] || "").trim())
    || lpNum(r.weight) != null);
  const weighed = rigging.some(r => lpNum(r.weight) != null);
  const inspection = plan.inspection || {};
  const photos = plan.photo_paths || [];
  const notice = lpNotice;
  lpNotice = "";
  if (photos.length) Promise.resolve().then(() => lpSignPhotos(photos));

  const row = (label, value) => String(value ?? "").trim()
    ? `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>` : "";
  const check = (label, on) => `<li class="${on ? "on" : ""}"><span class="lp-tick" role="img" aria-label="${on ? "Done" : "Not done"}">${
    on ? icon("checkCircle", 17) : ""}</span><span>${esc(label)}</span></li>`;
  const section = (iconName, title, body, extra = "") => `<section class="lp-sec${extra}" style="${lit("steel")}"><h2>${icon(iconName, 17)}${title}</h2>${
    body.replace(/<dl>\s*<\/dl>/g, "").trim() || `<p class="lp-hint">Nothing filled in.</p>`}</section>`;
  const pctTile = (pct) => pct == null ? "—" : `${Math.round(pct)}%`;
  const methods = (plan.weight_methods || []).map(m => WEIGHT_METHODS[m] || m)
    .concat(v4 && String(plan.weight_source || "").trim() ? ["Other"] : []);

  return hero(lpSummary(plan), ["Lift plan", fmtDate((plan.lift_date || "").slice(0, 10)), plan.location].filter(Boolean).join(" · "))
    + `<div class="lp-detail">
      ${notice ? `<p class="lp-notice">${icon(/^Nothing/.test(notice) ? "info" : "checkCircle", 18)}<span>${esc(notice)}</span></p>` : ""}

      <div class="lp-status" style="${lit(lpTint[plan.status] || "slate")}">
        <span class="cab-tag">${planLabel(plan)}</span>
        <p>Submitted ${esc(lpWhen(plan.submitted_at))}${plan.created_by_name ? ` by ${esc(plan.created_by_name)}` : ""}${
          plan.location_id ? ` · ${esc(shopName(plan.location_id))}` : ""}</p>
        ${plan.reviewed_at ? `<p>Reviewed ${esc(lpWhen(plan.reviewed_at))}${reviewer && reviewer.full_name ? ` by ${esc(reviewer.full_name)}` : ""}</p>` : ""}
        ${plan.review_note ? `<q>${esc(plan.review_note)}</q>` : ""}
      </div>
      ${lpFromStandardHtml(plan)}

      <div class="st-facts lp-facts">
        <div style="${lit("slate")}"><b>${esc(plan.crane_type === "truck" ? "Truck crane" : plan.crane_type === "bridge" ? "Bridge crane" : "—")}</b><span>Crane</span></div>
        <div style="${lit("steel")}"><b>${esc(lpWeight(f.total, unit) || "—")}</b><span>Total weight</span></div>
        <div style="${lit(f.cranePct == null ? "steel" : lpLevelTint[lpLevel(f.cranePct)])}"><b>${pctTile(f.cranePct)}</b><span>Of crane capacity</span></div>
        ${v4 ? `<div style="${lit(f.rigPct == null ? "steel" : lpLevelTint[lpLevel(f.rigPct)])}"><b>${pctTile(f.rigPct)}</b><span>Of rigging capacity</span></div>`
          : `<div style="${lit("steel")}"><b>${esc(lpWeightText(plan.capacity_at_config, unit) || "—")}</b><span>Capacity at config</span></div>`}
      </div>
      ${lpWarningsHtml(f, true)}

      <div class="lp-sections">
        ${section("doc", "Job information", `<dl>
          ${row("Date", fmtDate((plan.lift_date || "").slice(0, 10)))}
          ${row("Location / facility", plan.location)}
          ${row("Job / task", plan.job_description)}
          ${row("Rigger-in-charge", plan.rigger_in_charge)}
          ${row("Signal person", plan.signal_person)}
          ${v4 ? row("Weights in", lpUnit(unit).label) : ""}</dl>`)}

        ${section("rigging", "Crane type &amp; capacity", `<dl>
          ${row("Crane type", CRANE_TYPES[plan.crane_type] || "")}
          ${row("Rated capacity", lpWeightText(plan.rated_capacity, unit))}
          ${row("Truck details", plan.truck_details)}
          ${row("Working radius", plan.working_radius)}
          ${v4 && plan.crane_type === "bridge" ? ""
            : row(v4 ? "Capacity at this radius" : "Capacity at this radius / config", lpWeightText(plan.capacity_at_config, unit))}</dl>
          <ul class="lp-checks">
          ${check("Centre of gravity confirmed", plan.center_of_gravity_confirmed)}
          ${check("Within rated capacity", plan.within_rated_capacity)}
          ${check("Load chart consulted", plan.load_chart_consulted)}</ul>`)}

        ${section("box", "Load weight", `<dl>
          ${row("Load description", plan.load_description)}
          ${row("Load weight", lpWeight(plan.load_weight, unit))}
          ${row("Weight determined by", methods.join(", "))}
          ${row(v4 ? "Other" : "Source / reference", plan.weight_source)}</dl>`)}

        ${rigging.length || plan.below_hook_device || plan.hitch_type ? section("link", "Rigging", `
          ${rigging.length ? `<div class="lp-rig-scroll"><table class="lp-rig-table">
            <thead><tr><th>Component</th><th>Type</th><th>Size</th><th>Rated WLL</th>${weighed ? "<th>Weight (each)</th>" : ""}<th>Qty</th><th>Angle</th></tr></thead>
            <tbody>${rigging.map(r => `<tr>${[r.item, r.type, r.size, lpWeightText(r.wll, unit)].concat(weighed ? [lpWeight(r.weight, unit)] : [], [r.qty, r.angle])
              .map(v => `<td>${esc(String(v ?? "").trim() || "—")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : ""}
          <dl>${row("Below-the-hook device", plan.below_hook_device)}${row("Hitch type & sling angle", plan.hitch_type)}</dl>`) : ""}

        ${section("level", "Summary", lpSummaryHtml(f, false, plan.crane_type)
          + (lpPercentUnknown(plan) ? `<p class="lp-hint lp-odd">The % of the crane's capacity isn't worked out: the capacity isn't written as one number of pounds.</p>` : ""),
          " lp-sum-sec")}

        ${section("inspection", "Pre-lift inspection", `
          <h3>Rigging inspection</h3>
          <ul class="lp-checks">${INSPECTION_ITEMS.filter(([k]) => LP_RIGGING_CHECKS.includes(k)).map(([k, label]) => check(label, inspection[k] === true)).join("")}</ul>
          <h3>Crane / site inspection</h3>
          <ul class="lp-checks">${INSPECTION_ITEMS.filter(([k]) => !LP_RIGGING_CHECKS.includes(k)).map(([k, label]) => check(label, inspection[k] === true)).join("")}</ul>`)}

        ${section("warning", "Hazards &amp; lift path", `<dl>
          ${row("Hazards identified", plan.hazards)}
          ${row("Lift path / sketch notes", plan.lift_path)}</dl>`)}

        ${photos.length ? section("camera", "Picture of lift", `<div class="lp-thumbs">${photos.map(p =>
          `<button type="button" class="lp-thumb" data-lp-view="${esc(p)}" aria-label="See the picture larger">${lpImg(p)}</button>`).join("")}</div>`) : ""}
      </div>

      ${canReview && lpReturning ? `<section class="lp-sec lp-return cab-admin" style="${lit("red")}">
        <h2>What needs to change?</h2>
        <p class="lp-hint">This note goes back to ${esc(plan.created_by_name || "the technician")} and stays on the record.</p>
        <textarea id="lpReturnNote" rows="4" aria-label="What needs to change"></textarea>
        <div class="row">
          <button type="button" data-lp-send-back="${esc(plan.id)}" data-lp-read="${esc(plan.submitted_at)}" disabled>Send back to ${esc((plan.created_by_name || "").split(" ")[0] || "the technician")}</button>
          <button type="button" class="ghost" data-lp-return-cancel>Cancel</button>
          <span class="msg"></span>
        </div>
      </section>` : ""}

      <div class="row lp-actions">
        ${canReview && !lpReturning ? `<button type="button" class="green" data-lp-approve="${esc(plan.id)}" data-lp-read="${esc(plan.submitted_at)}">${icon("checkCircle", 16)}Approve plan</button>
          <button type="button" class="ghost" data-lp-return>Request changes</button>` : ""}
        ${canEdit ? `<button type="button" data-lp-edit="${esc(plan.id)}">${icon("pencil", 15)}Edit &amp; resubmit</button>` : ""}
        ${lpStandardButtonHtml(plan)}
        <button type="button" class="ghost pdf" data-plan="${esc(plan.id)}">${icon("doc", 15)}Export PDF</button>
        <span class="msg"></span>
      </div>
      ${lpStandardBelowHtml(plan)}
      ${isAdmin() && own && plan.status === "submitted" ? `<p class="note lp-own">${icon("info", 15)}This is your own plan, so someone else has to approve it.</p>` : ""}
    </div>`;
}

// A picture, large, over the page. A click anywhere or Escape puts it away.
function lpViewPhoto(path) {
  const url = lpPhotoUrls[path];
  if (!url) return;
  const box = document.createElement("div");
  box.className = "lp-viewer";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Picture of lift");
  box.innerHTML = `<img src="${esc(url)}" alt="Picture of lift"><button type="button" aria-label="Close">×</button>`;
  const close = () => { box.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (event) => { if (event.key === "Escape") close(); };
  box.addEventListener("click", close);
  document.addEventListener("keydown", onKey);
  document.body.appendChild(box);
  box.querySelector("button").focus();
}

// ---- the form -----------------------------------------------------------------
//
// Kept while you move around the page, as an inspection is, so going to look
// something up and coming back finds it as it was. All of it on one page, as
// a computer has the room for, in the app's order and the app's words, in the
// Cab look: a slate card for each part, the Summary after the rigging.

const LP_TEXT_KEYS = ["location", "job_description", "rigger_in_charge", "signal_person",
  "truck_details", "working_radius", "load_description", "weight_source", "hazards",
  "lift_path", "below_hook_device", "hitch_type"];
// The two capacities, typed as numbers in the plan's unit.
const LP_CAPACITIES = ["rated_capacity", "capacity_at_config"];
const LP_SWITCHES = [["center_of_gravity_confirmed", "Centre of gravity confirmed"],
  ["within_rated_capacity", "Lift is within the crane's rated capacity"],
  ["load_chart_consulted", "Load chart consulted / capacity plate verified"]];
// The rigging's boxes: [key, label, placeholder, kind].
const LP_RIG_FIELDS = [["item", "Component", "Sling, shackle…"], ["type", "Type", ""], ["size", "Size", ""],
  ["wll", "Rated WLL", "", "weight"], ["weight", "Weight (each)", "", "weight"], ["qty", "Qty", "", "count"],
  ["angle", "Angle", ""]];

// From a plan sent back (fixing it), from a draft (carrying on), or blank.
function lpStartDraft(plan, draft) {
  const v = plan || (draft && draft.plan) || {};
  const unit = LP_UNITS[v.weight_unit] ? v.weight_unit : "lbs";
  const values = { lift_date: String(v.lift_date || todayISO()).slice(0, 10), crane_type: v.crane_type || "",
    weight_unit: unit, load_weight: lpBoxValue(v.load_weight, unit),
    weight_methods: (v.weight_methods || []).filter(m => WEIGHT_METHODS[m]),
    weight_other: !!String(v.weight_source || "").trim() };
  LP_TEXT_KEYS.forEach(k => { values[k] = String(v[k] ?? ""); });
  LP_SWITCHES.forEach(([k]) => { values[k] = v[k] === true; });
  // The capacities are edited as numbers in the plan's unit. Words from before
  // ("5 ton") stay on the plan, said under the box, until a number replaces them.
  const before = {}, edited = {};
  LP_CAPACITIES.forEach(k => {
    const text = String(v[k] ?? "").trim(), pounds = lpPounds(text);
    values[k] = lpBoxValue(pounds, unit);
    before[k] = pounds == null ? text : "";
    edited[k] = false;
  });
  // A bridge crane's capacity at this radius is its nameplate again (form
  // version 4), not a figure of its own to carry over to a truck crane.
  if ((v.form_version || 0) >= 4 && v.crane_type === "bridge") { values.capacity_at_config = ""; before.capacity_at_config = ""; }
  const shown = { load_weight: lpShown(values.load_weight, unit, v.load_weight) };
  LP_CAPACITIES.forEach(k => { shown[k] = lpShown(values[k], unit, lpPounds(v[k]), v[k]); });
  lpDraft = {
    // Made here, so the photos have a folder before the plan is sent, and a
    // second try after a lost answer finds the same plan instead of a new one.
    id: plan ? plan.id : draft ? draft.id : crypto.randomUUID(),
    editing: !!plan,
    reviewNote: plan ? String(plan.review_note || "") : "",
    // The standard plan it started from (0187), kept through drafts and fixes.
    standardId: v.standard_id || null,
    values, before, edited, shown,
    rigging: (v.rigging && v.rigging.length ? v.rigging : [{}]).map(r => lpRigDraft(r, unit)),
    inspection: Object.fromEntries(INSPECTION_ITEMS.map(([k]) => [k, (v.inspection || {})[k] === true])),
    kept: [...(v.photo_paths || [])],      // on the plan already, when fixing one
    photos: [],                            // new: { id, blob, url }
    photoProblem: "", preparing: false, showMissing: false, touched: false,
    // As a draft (0185): when it last saved, whether it's changed since, and
    // the photos the saved one has (one taken off is deleted once it's saved
    // without it). Sending or deleting it stops any more saves.
    savedAt: draft ? draft.updated_at : null, dirty: false, saving: false, draftProblem: "",
    savedPhotos: draft ? [...(v.photo_paths || [])] : [], sending: false, gone: false,
    // A plan from before form version 4 had its total typed in, often with the
    // rigging in it; the Summary says so when the worked-out one differs.
    totalBefore: (v.form_version || 0) < 4 ? lpNum(v.total_weight) : null
  };
}

// Under the Summary, fixing a plan from before: the total that was typed then.
function lpTotalBeforeText(d, f) {
  if (d.totalBefore == null || f.total == null || Math.abs(d.totalBefore - f.total) < 0.5) return "";
  return `The total weight was put in as ${lpWeight(d.totalBefore, d.values.weight_unit)} before. It's worked out now, `
    + "from the load and each rigging item's weight × its Qty: add the rigging weights above if that was the difference.";
}

// A rigging row as the form edits it: the WLL and weight in the plan's unit,
// and a WLL written in words before kept until a number replaces it.
function lpRigDraft(r, unit) {
  const wll = lpPounds(r.wll);
  const row = { id: r.id || crypto.randomUUID(), item: String(r.item ?? ""), type: String(r.type ?? ""),
    size: String(r.size ?? ""), wll: lpBoxValue(wll, unit), weight: lpBoxValue(r.weight, unit),
    qty: String(r.qty ?? ""), angle: String(r.angle ?? ""),
    wllBefore: wll == null ? String(r.wll ?? "").trim() : "", wllEdited: false };
  row.shown = { wll: lpShown(row.wll, unit, wll, r.wll), weight: lpShown(row.weight, unit, r.weight) };
  return row;
}

function lpDiscardDraft() {
  clearTimeout(lpDraftTimer);
  if (lpDraft) lpDraft.photos.forEach(p => URL.revokeObjectURL(p.url));
  lpDraft = null;
}

// ---- drafts (0185) -------------------------------------------------------------
//
// A new plan saves itself as a draft once something's put in: a moment after
// each change, and when the page is hidden. Only its writer sees it (the
// database says so), and finishes or deletes it here or in the app, which
// keeps the same drafts (LiftPlanDraft.swift). Its id is the plan's once
// sent, so its photos go up to where the plan's go, and sending it clears it.
// A plan sent back for changes is already on the record and isn't drafted.

let lpDrafts = [];              // this person's, the last saved first
let lpDraftsReady = false;      // the table is there (0185 has been run)
let lpDraftTimer = null, lpDraftSaving = null, lpDraftAgain = false;

function readDrafts() {
  return db.from("lift_plan_drafts").select("id, plan, updated_at")
    .order("updated_at", { ascending: false }).order("id").limit(500);
}

// Before 0185 there's no such table: no drafts, and the form works as it did.
function lpTakeDrafts(result) {
  lpDraftsReady = !result.error;
  lpDrafts = !result.error && result.data || [];
}

async function loadDrafts() {
  lpTakeDrafts(await readDrafts());
}

const lpDraftOf = (id) => lpDrafts.find(x => x.id === id);

// Something on the form changed: a draft saves itself a moment later.
function lpChanged() {
  const d = lpDraft;
  d.touched = true;
  d.dirty = true;
  if (d.editing || !lpDraftsReady) return;
  clearTimeout(lpDraftTimer);
  lpDraftTimer = setTimeout(() => lpSaveDraft(d), 1500);
  lpRedrawDraftNote();
}

// New photos up first, to where the plan's go, then the row pointing at them.
// One save at a time; a change while one is going up saves again after.
async function lpSaveDraft(d) {
  clearTimeout(lpDraftTimer);
  if (!d || d.editing || !d.touched || !d.dirty || d.sending || d.gone || !lpDraftsReady) return;
  if (lpDraftSaving) { lpDraftAgain = true; return lpDraftSaving; }
  lpDraftSaving = (async () => {
    d.saving = true;
    d.dirty = false;
    lpRedrawDraftNote();
    try {
      let moved = false;
      for (const photo of [...d.photos]) {
        if (d.sending || d.gone) return;
        const path = `${me.id}/${d.id}/${photo.id}.jpg`;
        const { error } = await db.storage.from("lift-plan-photos")
          .upload(path, photo.blob, { contentType: "image/jpeg", upsert: true });
        if (error) throw error;
        // Up: one of the plan's now, shown from the picture already here.
        lpPhotoUrls[path] = photo.url;
        d.photos = d.photos.filter(p => p !== photo);
        if (!d.kept.includes(path)) d.kept.push(path);
        moved = true;
      }
      if (moved && lpDraft === d && $("lpPhotos")) $("lpPhotos").innerHTML = lpPhotosHtml();
      if (d.sending || d.gone) return;
      const kept = [...new Set(d.kept)].slice(0, LP_MAX_PHOTOS);
      const plan = lpBody(d, kept);
      // Empty is nothing yet, as the app reads a draft.
      plan.crane_type = plan.crane_type || null;
      plan.lift_date = plan.lift_date || null;
      const { data, error } = await db.from("lift_plan_drafts").upsert({ id: d.id, plan }).select("id, plan, updated_at");
      if (error) throw error;
      const row = data && data[0];
      if (row) lpDrafts = [row, ...lpDrafts.filter(x => x.id !== row.id)];
      d.savedAt = row ? row.updated_at : new Date().toISOString();
      d.draftProblem = "";
      // A photo taken off it, now it's saved without it. Only the draft's own.
      const gone = d.savedPhotos.filter(p => !kept.includes(p) && p.startsWith(`${me.id}/${d.id}/`));
      if (gone.length) db.storage.from("lift-plan-photos").remove(gone).then(() => {}, () => {});
      d.savedPhotos = kept;
    } catch (error) {
      d.dirty = true;
      const text = String((error && error.message) || error || "");
      if (/already been sent/.test(text)) { d.gone = true; d.draftProblem = "This plan has been sent already, from here or the app."; }
      else d.draftProblem = lpRefusal(error).replace(/^That didn't save\. /, "");
    } finally {
      d.saving = false;
    }
  })();
  try { await lpDraftSaving; } finally { lpDraftSaving = null; }
  lpRedrawDraftNote();
  if (lpDraftAgain) { lpDraftAgain = false; return lpSaveDraft(d); }
}

// Under the buttons: that it saves itself, and where it's got to.
function lpDraftNoteText(d) {
  const at = d.savedAt && new Date(d.savedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (d.draftProblem) return `Not saved as a draft: ${d.draftProblem} It tries again at your next change.`;
  if (d.saving) return "Saving the draft…";
  if (at && d.dirty) return `Draft saved at ${at}. Saving your latest changes in a moment…`;
  if (at) return `Draft saved at ${at}. Only you can see it until it's sent.`;
  if (d.dirty) return "Saving the draft in a moment…";
  return "Saves as a draft as you go, for you to finish later, here or in the app. Only you can see it until it's sent.";
}

function lpRedrawDraftNote() {
  const d = lpDraft;
  if (!d || d.editing) return;
  const note = $("lpDraftNote");
  if (note) {
    note.textContent = lpDraftNoteText(d);
    note.classList.toggle("error", !!d.draftProblem);
  }
  const del = document.querySelector("[data-lp-form] [data-lp-draft-delete]");
  if (del) del.hidden = !(d.touched || lpDraftOf(d.id));
}

// Deletes one, with its photos: everything in its folder, whichever app put
// them there. Empty when it's gone; otherwise what stopped it.
async function lpDeleteDraft(id) {
  const { error } = await db.from("lift_plan_drafts").delete().eq("id", id);
  if (error) return lpRefusal(error);
  const folder = `${me.id}/${id}`, bucket = db.storage.from("lift-plan-photos");
  try {
    const { data: files } = await bucket.list(folder);
    if (files && files.length) await bucket.remove(files.map(f => `${folder}/${f.name}`));
  } catch (error) {
    console.log("lift plan draft photos not removed", error);
  }
  lpDrafts = lpDrafts.filter(x => x.id !== id);
  return "";
}

// Before another plan takes the form's place: the one there kept as a draft,
// or let go of only if they say so.
async function lpLetGo() {
  const d = lpDraft;
  if (!d || !d.touched) { lpDiscardDraft(); return true; }
  if (d.editing) {
    if (!confirm("Discard your changes to the plan you were fixing?")) return false;
  } else {
    if (d.dirty) await lpSaveDraft(d);
    if ((d.dirty || !lpDraftsReady) && !confirm("The plan you started hasn't saved as a draft. Leave it, and lose what's in it?")) return false;
  }
  lpDiscardDraft();
  return true;
}

async function lpContinueDraft(id) {
  const row = lpDraftOf(id);
  if (!row) return;
  if (!lpDraft || lpDraft.id !== id) {
    if (!(await lpLetGo())) return;
    lpStartDraft(null, row);
  }
  showView("liftplanform");
}

async function lpDeleteDraftClicked(id, button) {
  const open = lpDraft && lpDraft.id === id ? lpDraft : null;
  const row = lpDraftOf(id);
  const name = open ? lpSummary(open.values) : lpSummary(row ? row.plan || {} : {});
  if (!confirm(`Delete the draft “${name}”? It's gone for good, with its photos.`)) return;
  button.disabled = true;
  if (open) {
    clearTimeout(lpDraftTimer);
    open.gone = true;
    if (lpDraftSaving) await lpDraftSaving;
  }
  const problem = await lpDeleteDraft(id);
  if (problem) {
    button.disabled = false;
    if (open) open.gone = false;
    return alert(`It wasn't deleted. ${problem.replace(/^That didn't save\. /, "")}`);
  }
  if (open) { lpDiscardDraft(); return showView("rigging"); }
  lpRedrawDrafts();
}

// On the Crane Center: each draft, to carry on with or delete. The one open
// on the form is the card at the top.
function lpDraftsHtml() {
  const rows = lpDrafts.filter(x => !(lpDraft && lpDraft.id === x.id));
  if (!rows.length) return "";
  return `<div class="group-title">Your drafts <span style="margin-left:auto;order:2">${rows.length}</span></div>
    <p class="crane-empty lp-drafts-hint">Plans you've started and not sent. Only you can see them.</p>
    <div class="crane-list">${rows.map(lpDraftRow).join("")}</div>`;
}

function lpDraftRow(row) {
  const p = row.plan || {}, photos = (p.photo_paths || []).length;
  const saved = new Date(row.updated_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `<div class="plan-card draft">
    <button type="button" class="plan-main" data-lp-draft-open="${esc(row.id)}">
      <span class="cab-tag">Draft</span>
      <span class="plan-title">${esc(lpSummary(p))}</span>
      <span class="plan-meta">
        <span>${icon("clock", 13)}Saved ${esc(saved)}</span>
        ${p.lift_date ? `<span>${icon("calendar", 13)}${fmtDate(String(p.lift_date).slice(0, 10))}</span>` : ""}
        ${String(p.location || "").trim() ? `<span>${icon("pin", 13)}${esc(p.location)}</span>` : ""}
        ${photos ? `<span>${icon("camera", 13)}${photos} photo${photos === 1 ? "" : "s"}</span>` : ""}
      </span>
    </button>
    <div class="plan-actions">
      <button type="button" class="approve" data-lp-draft-open="${esc(row.id)}">${icon("pencil", 14)}Continue</button>
      <button type="button" class="quiet" data-lp-draft-delete="${esc(row.id)}">${icon("trash", 14)}Delete</button>
    </div>
  </div>`;
}

function lpRedrawDrafts() {
  if ($("lpDraftList")) $("lpDraftList").innerHTML = lpDraftsHtml();
}

// Deliberately few, as in the app: the things without which a plan means
// nothing. Asking for more on a safety form makes people invent answers.
// The total weight is worked out now (form version 4), so it isn't asked.
// A rigging weight that isn't a number is, since the total would be short.
const LP_REQUIRED = [["lift_date", "the date"], ["job_description", "the job description"],
  ["crane_type", "the crane type"], ["load_weight", "the load weight"]];
const lpBadRigWeight = (d) => d.rigging.some(r => r.weight.trim() && lpNumber(r.weight) == null);
const lpMissing = (d) => LP_REQUIRED.filter(([k]) => k === "load_weight"
  ? lpNumber(d.values[k]) === null : !String(d.values[k] || "").trim())
  .concat(lpBadRigWeight(d) ? [["rigging_weight", "the rigging weights"]] : []);

function lpMissingText(d) {
  const missing = lpMissing(d).map(([k, words]) => k === "rigging_weight" ? `${words} (as numbers)`
    : k === "load_weight" && String(d.values[k] || "").trim() ? `${words} (as a number)` : words);
  if (!missing.length) return "";
  const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
  return `Fill in ${list} before submitting.`;
}

function liftPlanFormView() {
  // Opened with nothing started (from an old link, or a reload): a new plan.
  if (!lpDraft) lpStartDraft();
  const d = lpDraft;
  const plan = d.editing ? plans.find(p => p.id === d.id) : null;
  if (d.editing && (!plan || plan.status !== "changes_requested")) {
    lpDiscardDraft();
    return hero("Edit Lift Plan") + `<div class="sr-empty"><b>That plan can't be changed now.</b>
      <p>It may have been approved, or isn't waiting on changes any more.</p>
      <p><button type="button" class="ghost" data-view="rigging">Back to the Crane Center</button></p></div>`;
  }
  const f = lpDraftFigures(d);
  const sec = (key, iconName, title, body) => `<section class="lp-sec cab-admin" id="lp-sec-${key}" style="${lit("steel")}">
    <h2>${icon(iconName, 17)}${title}</h2>${body}</section>`;

  return hero(d.editing ? "Edit Lift Plan" : "New Lift Plan", d.editing ? lpSummary(plan)
      : "Plan the lift, get it approved, and keep the record. Every plan is reviewed before the lift goes ahead.")
    + `<div class="lp-form" data-lp-form>
      ${d.reviewNote ? `<div class="lp-status" style="${lit("red")}"><span class="cab-tag">Changes requested</span>
        <q>${esc(d.reviewNote)}</q></div>` : ""}
      ${lpStandardBannerHtml(d)}

      ${sec("job", "doc", "Job information", `<div class="fields">
        ${lpField("lift_date", "Date", { date: true, required: true })}
        ${lpField("location", "Location / facility")}
        ${lpField("job_description", "Job / task description", { multi: true, wide: true, required: true })}
        ${lpField("rigger_in_charge", "Rigger-in-charge (qualified rigger)")}
        ${lpField("signal_person", "Signal person (if used)")}
        <div class="lp-field" data-lp-field="weight_unit">
          <label for="lp-weight_unit">Weights in</label>
          <select id="lp-weight_unit" data-lp="weight_unit">${Object.entries(LP_UNITS).map(([k, u]) =>
            `<option value="${k}"${d.values.weight_unit === k ? " selected" : ""}>${esc(u.label)}</option>`).join("")}</select>
          <span class="lp-hint">Every weight on the plan is in this.</span>
        </div>
      </div>`)}

      ${sec("crane", "rigging", "Crane type &amp; capacity", `<div class="fields">
        <div class="lp-field wide${lpFlagged("crane_type") ? " missing" : ""}" data-lp-field="crane_type">
          <span class="lp-label" id="lpCraneLabel">Crane type<span class="req" aria-hidden="true">*</span></span>
          <div class="lp-seg" role="radiogroup" aria-labelledby="lpCraneLabel">${Object.entries(CRANE_TYPES).map(([k, label]) =>
            `<label class="lp-seg-opt"><input type="radio" name="lpCrane" value="${k}" data-lp-crane${d.values.crane_type === k ? " checked" : ""}>
              <span>${esc(label)}</span></label>`).join("")}</div>
        </div>
        ${lpField("rated_capacity", "Rated capacity (nameplate)", { weight: true, note: true })}
        <div class="lp-truck wide" data-lp-truck${d.values.crane_type === "truck" ? "" : " hidden"}><div class="fields">
          ${lpField("truck_details", "Truck crane details — boom length, outrigger spread, ground conditions", { multi: true, wide: true })}
          ${lpField("working_radius", "Working radius / boom angle")}
          ${lpField("capacity_at_config", "Capacity at this radius (load chart)", { weight: true, note: true })}
        </div></div>
        <div class="wide lp-switches">${LP_SWITCHES.map(([k, label]) => `<label class="lp-switch">
          <input type="checkbox" role="switch" data-lp-check="${k}"${d.values[k] ? " checked" : ""}>
          <span class="lp-knob" aria-hidden="true"></span><span>${esc(label)}</span></label>`).join("")}</div>
      </div>`)}

      ${sec("load", "box", "Load weight", `<div class="fields">
        ${lpField("load_description", "Load description", { multi: true, wide: true })}
        ${lpField("load_weight", "Load weight", { weight: true, required: true })}
        <div class="lp-field wide"><span class="lp-label">How was the weight determined?</span>
          <div class="lp-boxes">${Object.entries(WEIGHT_METHODS).map(([k, label]) => `<label class="lp-box">
            <input type="checkbox" data-lp-method="${k}"${d.values.weight_methods.includes(k) ? " checked" : ""}><span>${esc(label)}</span></label>`).join("")}
            <label class="lp-box"><input type="checkbox" data-lp-other${d.values.weight_other ? " checked" : ""}><span>Other</span></label></div>
        </div>
        <div class="wide" data-lp-other-box${d.values.weight_other ? "" : " hidden"}>
          ${lpField("weight_source", "Other: where the weight came from", { wide: true })}</div>
      </div>`)}

      ${sec("rigging", "link", "Rigging", `<div id="lpRigging" data-lp-field="rigging_weight">${lpRiggingHtml()}</div>`)}

      ${sec("summary", "level", "Summary", `<div id="lpSummary">${lpSummaryHtml(f, true, d.values.crane_type)}</div>
        <p class="lp-hint lp-odd lp-sum-note" id="lpTotalBefore">${esc(lpTotalBeforeText(d, f))}</p>`)}

      ${sec("inspection", "inspection", "Pre-lift inspection", `
        <h3>Rigging inspection</h3>
        <div class="lp-boxes">${INSPECTION_ITEMS.filter(([k]) => LP_RIGGING_CHECKS.includes(k)).map(([k, label]) => lpInspBox(k, label)).join("")}</div>
        <h3>Crane / site inspection</h3>
        <div class="lp-boxes">${INSPECTION_ITEMS.filter(([k]) => !LP_RIGGING_CHECKS.includes(k)).map(([k, label]) => lpInspBox(k, label)).join("")}</div>`)}

      ${sec("hazards", "warning", "Hazards &amp; lift path", `<div class="fields">
        ${lpField("hazards", "Hazards identified", { multi: true, wide: true })}
        ${lpField("lift_path", "Lift path / sketch notes", { multi: true, wide: true })}
      </div>`)}

      ${sec("photos", "camera", "Picture of lift", `<div id="lpPhotos">${lpPhotosHtml()}</div>`)}

      <div id="lpWarn">${lpWarningsHtml(f)}</div>
      <p class="error" id="lpMissing">${d.showMissing ? esc(lpMissingText(d)) : ""}</p>
      <div class="row lp-submit">
        <button type="button" data-lp-submit>${d.editing ? "Resubmit for approval" : "Submit for approval"}</button>
        ${d.editing || !lpDraftsReady ? `<button type="button" class="ghost" data-lp-cancel>Cancel</button>`
          : `<button type="button" class="ghost" data-lp-close>Save &amp; close</button>
            <button type="button" class="ghost lp-delete-draft" data-lp-draft-delete="${esc(d.id)}"${d.touched || lpDraftOf(d.id) ? "" : " hidden"}>${icon("trash", 14)}Delete draft</button>`}
        <span class="msg" id="lpFormMsg"></span>
      </div>
      ${d.editing || !lpDraftsReady ? "" : `<p class="lp-hint lp-draft-note${d.draftProblem ? " error" : ""}" id="lpDraftNote">${esc(lpDraftNoteText(d))}</p>`}
    </div>`;
}

const lpFlagged = (key) => lpDraft.showMissing && lpMissing(lpDraft).some(([k]) => k === key);
const lpUnitShort = () => lpUnit(lpDraft.values.weight_unit).short;

// A weight box: the number, with the plan's unit right after it.
const lpWeightInput = (id, attrs, value, placeholder = "0") => `<span class="lp-unit-box">
  <input id="${id}" type="text" inputmode="decimal" placeholder="${placeholder}" autocomplete="off" ${attrs} value="${value}"
    aria-describedby="${id}-unit"><span class="lp-unit" id="${id}-unit">${esc(lpUnitShort())}</span></span>`;

function lpField(key, label, { multi, wide, required, weight, date, note } = {}) {
  const id = `lp-${key}`, value = esc(lpDraft.values[key]);
  const input = multi ? `<textarea id="${id}" rows="3" data-lp="${key}">${value}</textarea>`
    : date ? `<input id="${id}" type="date" data-lp="${key}" value="${value}">`
    : weight ? lpWeightInput(id, `data-lp="${key}"`, value)
    // Autocorrect turns "Fendt" into "Fender".
    : `<input id="${id}" type="text" autocomplete="off" autocorrect="off" spellcheck="false" data-lp="${key}" value="${value}">`;
  const said = note ? lpCapacityNote(lpDraft, key) : null;
  return `<div class="lp-field${wide ? " wide" : ""}${lpFlagged(key) ? " missing" : ""}" data-lp-field="${key}">
    <label for="${id}">${esc(label)}${required ? `<span class="req" aria-hidden="true">*</span>` : ""}</label>
    ${input}${said ? `<span class="lp-hint${said.odd ? " lp-odd" : ""}" id="lpNote-${key}">${esc(said.text)}</span>` : ""}</div>`;
}

const lpInspBox = (key, label) => `<label class="lp-box">
  <input type="checkbox" data-lp-insp="${key}"${lpDraft.inspection[key] ? " checked" : ""}><span>${esc(label)}</span></label>`;

// A capacity as it'll be kept: a number turned into pounds ("4,000 lbs"),
// words as they were typed, or, left empty, the words from before until the
// box has been touched, as the app's form leaves them.
function lpCapacityText(d, key) {
  const typed = String(d.values[key] || "").trim();
  if (typed && lpUntouched(typed, d.values.weight_unit, d.shown[key])) return d.shown[key].saved;
  if (!typed) return d.edited[key] ? "" : d.before[key];
  const pounds = lpToPounds(typed, d.values.weight_unit);
  return pounds == null ? typed : lpPoundsText(pounds);
}

// Under a capacity box: what the Summary does with it, or why it can't.
function lpCapacityNote(d, key) {
  const typed = String(d.values[key] || "").trim();
  if (typed && lpNumber(typed) == null) return { odd: true, text: "Put it in as one number, like 4,000, so the Summary can use it." };
  if (!typed && !d.edited[key] && d.before[key]) {
    return { odd: true, text: `Written before as “${d.before[key]}”. Put it in as a number so the Summary can use it.` };
  }
  if (key === "capacity_at_config") return { text: "At this radius and boom, from the load chart. The Summary checks the lift against this." };
  return { text: d.values.crane_type === "bridge" ? "A bridge crane's capacity is its nameplate: the Summary checks the lift against this."
    : d.values.crane_type === "truck" ? "From the crane's plate." : "From the crane's plate. For a bridge crane, it's the crane's capacity." };
}

// A rigging WLL as it'll be kept, as a capacity is.
function lpRigWll(r, unit) {
  const typed = r.wll.trim();
  if (typed && lpUntouched(typed, unit, r.shown.wll)) return r.shown.wll.saved;
  if (!typed) return r.wllEdited ? "" : r.wllBefore;
  const pounds = lpToPounds(typed, unit);
  return pounds == null ? typed : lpPoundsText(pounds);
}

function lpRiggingHtml() {
  const rows = lpDraft.rigging;
  return rows.map((r, i) => `<div class="lp-rig">
      <div class="lp-rig-head"><span>Item ${i + 1}</span>${rows.length > 1
        ? `<button type="button" class="icon-btn" data-lp-rig-remove="${i}" aria-label="Remove item ${i + 1}">${icon("trash", 15)}</button>` : ""}</div>
      <div class="lp-rig-grid">${LP_RIG_FIELDS.map(([k, label, placeholder, kind]) => {
        const id = `lp-rig-${i}-${k}`, attrs = `data-lp-rig="${i}" data-key="${k}"`;
        return `<label class="lp-rig-${k}" for="${id}"><span>${label}</span>${kind === "weight" ? lpWeightInput(id, attrs, esc(r[k]), "")
          : `<input id="${id}" type="text" ${attrs} value="${esc(r[k])}"${kind === "count" ? ` inputmode="numeric"` : ""}${
            placeholder ? ` placeholder="${esc(placeholder)}"` : ""} autocomplete="off" autocorrect="off" spellcheck="false">`}</label>`;
      }).join("")}</div>
      ${r.wllBefore && !r.wll.trim() && !r.wllEdited
        ? `<p class="lp-hint lp-odd">Rated WLL written before as “${esc(r.wllBefore)}”. Put it in as a number so the Summary can use it.</p>` : ""}
    </div>`).join("")
    + `<p class="lp-hint">Weight is for one item; the Summary multiplies it by the Qty and adds the rigging to the load.</p>`
    + `<button type="button" class="ghost lp-add" data-lp-rig-add>${icon("plus", 15)}Add rigging component</button>`;
}

function lpPhotosHtml() {
  const d = lpDraft, count = d.kept.length + d.photos.length;
  if (d.kept.some(p => !lpPhotoUrls[p])) Promise.resolve().then(() => lpSignPhotos(d.kept));
  const tile = (img, attr) => `<span class="lp-thumb">${img}<button type="button" ${attr} aria-label="Remove photo">×</button></span>`;
  return `<p class="lp-hint">A photo of the load and rigging as it's set up. Up to ${LP_MAX_PHOTOS}, each one shrunk to keep it small.</p>
    ${count ? `<div class="lp-thumbs">${d.kept.map(p => tile(lpImg(p), `data-lp-unkeep="${esc(p)}"`)).join("")}${
      d.photos.map(p => tile(`<img src="${esc(p.url)}" alt="Picture of lift">`, `data-lp-unphoto="${esc(p.id)}"`)).join("")}</div>` : ""}
    ${d.photoProblem ? `<p class="error">${esc(d.photoProblem)}</p>` : ""}
    ${count < LP_MAX_PHOTOS
      ? `<label class="pdf insp-add-photo" for="lpPhotoInput">${icon("camera", 15)} ${count ? "Add another photo" : "Add photos"}</label>
        <input type="file" id="lpPhotoInput" accept="image/*" multiple class="hidden" data-lp-photos>
        ${d.preparing ? `<span class="msg">Shrinking…</span>` : ""}`
      : `<p class="lp-hint">That's the most a plan can have. Remove one to add another.</p>`}`;
}

// The parts that change as you type, drawn again on their own so the field
// you're in keeps its place.
function lpRedrawFigures() {
  const d = lpDraft, f = lpDraftFigures(d);
  if ($("lpSummary")) $("lpSummary").innerHTML = lpSummaryHtml(f, true, d.values.crane_type);
  if ($("lpWarn")) $("lpWarn").innerHTML = lpWarningsHtml(f);
  if ($("lpTotalBefore")) $("lpTotalBefore").textContent = lpTotalBeforeText(d, f);
  LP_CAPACITIES.forEach(key => {
    const el = $(`lpNote-${key}`);
    if (!el) return;
    const said = lpCapacityNote(d, key);
    el.textContent = said.text;
    el.classList.toggle("lp-odd", !!said.odd);
  });
}

function lpRedrawFlags() {
  document.querySelectorAll("[data-lp-field]").forEach(el => el.classList.toggle("missing", lpFlagged(el.dataset.lpField)));
  if ($("lpMissing")) $("lpMissing").textContent = lpDraft.showMissing ? lpMissingText(lpDraft) : "";
}

// Shrunk as the app shrinks them (LiftPlanPhotos): 1600 pixels on the long
// side, then the quality stepped down until it's under 600 KB, so a plan goes
// up quickly on a weak signal and the bucket's 5 MB limit is nowhere near.
async function lpShrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();
  for (const quality of [0.8, 0.6, 0.45, 0.3]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= 600000) return blob;
  }
  return null;
}

async function lpAddPhotos(files) {
  const d = lpDraft;
  const room = LP_MAX_PHOTOS - d.kept.length - d.photos.length;
  const chosen = [...files].slice(0, Math.max(0, room));
  if (!chosen.length) return;
  d.preparing = true;
  d.photoProblem = "";
  $("lpPhotos").innerHTML = lpPhotosHtml();
  let failed = 0;
  for (const file of chosen) {
    let blob = null;
    try { blob = await lpShrink(file); } catch { blob = null; }
    // Still the same draft, and still room: the form may have been left meanwhile.
    if (lpDraft !== d) return;
    if (!blob) { failed++; continue; }
    if (d.kept.length + d.photos.length < LP_MAX_PHOTOS) d.photos.push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) });
  }
  d.preparing = false;
  if (lpDraft === d) lpChanged();
  if (failed) d.photoProblem = failed === chosen.length && chosen.length === 1
    ? "That photo couldn't be read. Try a JPEG or PNG." : "A photo couldn't be read. Try a JPEG or PNG.";
  else if (files.length > chosen.length) d.photoProblem = `A plan has room for ${LP_MAX_PHOTOS} photos, so only the first ${chosen.length} were added.`;
  if ($("lpPhotos")) $("lpPhotos").innerHTML = lpPhotosHtml();
}

// Every column the app writes, every time, as the app writes them: the app
// reads a plan only when each is there (LiftPlan's Codable), and skips one it
// can't read, so a plan written here must look exactly like one from a phone.
// Every weight goes in pounds whatever the unit (0182), so a build from
// before reads it right; weight_unit says what it was written in.
function lpBody(d, photoPaths) {
  const v = d.values, unit = v.weight_unit, f = lpDraftFigures(d);
  const bridge = v.crane_type === "bridge";
  const body = {
    status: "submitted",
    form_version: LP_FORM_VERSION,
    weight_unit: unit,
    lift_date: v.lift_date,
    crane_type: v.crane_type,
    center_of_gravity_confirmed: v.center_of_gravity_confirmed,
    within_rated_capacity: v.within_rated_capacity,
    load_chart_consulted: v.load_chart_consulted,
    load_weight: f.load,
    weight_methods: Object.keys(WEIGHT_METHODS).filter(m => v.weight_methods.includes(m)),
    total_weight: f.total,
    percent_capacity: f.cranePct,
    rigging: d.rigging.map(r => ({ id: r.id, item: r.item.trim(), type: r.type.trim(), size: r.size.trim(),
      wll: lpRigWll(r, unit), weight: lpBoxPounds(r.weight, unit, r.shown.weight), qty: r.qty.trim(), angle: r.angle.trim() })),
    inspection: { ...d.inspection },
    photo_paths: photoPaths
  };
  LP_TEXT_KEYS.forEach(k => { body[k] = v[k].trim(); });
  // "Other" is the words; ticking it off takes them off.
  if (!v.weight_other) body.weight_source = "";
  body.rated_capacity = lpCapacityText(d, "rated_capacity");
  // A bridge crane's capacity is its nameplate, kept in both, so a build from
  // before works out the % from it as it always has. The truck's own boxes go.
  body.capacity_at_config = bridge ? body.rated_capacity : lpCapacityText(d, "capacity_at_config");
  if (bridge) { body.truck_details = ""; body.working_radius = ""; }
  // From a standard plan (0187): which, and what was changed from it.
  lpStandardFields(d, body);
  return body;
}

async function lpSubmit(button) {
  const d = lpDraft;
  d.showMissing = true;
  lpRedrawFlags();
  const missing = lpMissing(d);
  if (missing.length) {
    const first = document.querySelector(`[data-lp-field="${missing[0][0]}"]`);
    if (first) {
      first.scrollIntoView({ behavior: "smooth", block: "center" });
      const input = first.querySelector("input, textarea");
      if (input) input.focus({ preventScroll: true });
    }
    return;
  }

  const msg = $("lpFormMsg");
  button.disabled = true;
  msg.className = "msg";
  // A draft's save still on its way finishes first, so a photo isn't sent twice.
  clearTimeout(lpDraftTimer);
  d.sending = true;
  if (lpDraftSaving) await lpDraftSaving;
  msg.textContent = d.photos.length ? "Sending the photos…" : "Sending…";
  try {
    // The photos first, each to a path made from the plan and the photo, so a
    // second try overwrites rather than duplicates. Then the plan, pointing at them.
    const paths = [...d.kept];
    for (const photo of d.photos) {
      const path = `${me.id}/${d.id}/${photo.id}.jpg`;
      const { error } = await db.storage.from("lift-plan-photos")
        .upload(path, photo.blob, { contentType: "image/jpeg", upsert: true });
      if (error) throw new Error(`A photo didn't upload: ${error.message}`);
      paths.push(path);
    }
    msg.textContent = "Sending…";
    const body = lpBody(d, [...new Set(paths)].slice(0, LP_MAX_PHOTOS));
    if (d.editing) {
      const { data, error } = await db.from("lift_plans").update(body).eq("id", d.id).select("id");
      if (error) throw new Error(lpRefusal(error));
      if (!data || !data.length) throw new Error("This plan isn't yours to change, or it's gone.");
    } else {
      const { error } = await db.from("lift_plans").insert({ id: d.id, ...body });
      // Already there: an earlier try got through and only the answer was lost.
      if (error && error.code !== "23505") throw new Error(lpRefusal(error));
    }
  } catch (error) {
    button.disabled = false;
    d.sending = false;
    msg.className = "msg error";
    msg.textContent = `It wasn't sent. ${error.message.replace(/^That didn't save\. /, "")}`;
    return;
  }

  // Their location's administrators have a plan to review.
  notify("lift_plan", d.id);
  const editing = d.editing, id = d.id;
  lpDiscardDraft();
  // Sent, so not a draft: the plan's insert cleared it (0185).
  lpDrafts = lpDrafts.filter(x => x.id !== id);
  await loadPlans();
  lpOpenId = id;
  lpReturning = false;
  lpNotice = editing ? "Resubmitted. It's back with your location admin for approval."
    : "Submitted for approval. It's with your location admin now, and the lift waits until it's approved.";
  showView("liftplan");
}

async function lpReview(id, status, note, button) {
  const say = (text) => speak(button.closest(".row"), text, true);
  button.disabled = true;
  // reviewed_by and reviewed_at are stamped by a database trigger, so the
  // record can't claim someone else did the review. Only the plan as it was
  // read here: one sent back and sent in again since has a later time.
  const { data, error } = await db.from("lift_plans").update({ status, review_note: note })
    .eq("id", id).eq("submitted_at", button.dataset.lpRead).select("id");
  if (error || !data || !data.length) {
    button.disabled = false;
    if (error) return say(lpRefusal(error));
    await loadPlans();
    const now = plans.find(p => p.id === id);
    if (!now || now.submitted_at === button.dataset.lpRead) return say("Nothing changed. This plan isn't yours to review.");
    lpReturning = false;
    lpNotice = "Nothing was sent: this plan was changed and sent in again while you had it open. This is how it is now, so read it before you decide.";
    return showView("liftplan");
  }
  // Whoever wrote it is waiting to hear either way.
  notify("lift_plan", id);
  lpReturning = false;
  await loadPlans();
  lpNotice = status === "approved" ? "Approved. It's on the record now, and can't be changed."
    : "Sent back with your note. It comes back for approval once it's fixed and resubmitted.";
  showView("liftplan");
}

document.addEventListener("click", async (event) => {
  const open = event.target.closest("[data-lp-open]");
  if (open) return lpOpen(open.dataset.lpOpen);

  if (event.target.closest("[data-lp-new]")) {
    // The plan open here carries on; else new, or from a standard plan (0187).
    if (!lpDraft && lpShowsChooser()) return showView("liftplanstart");
    if (!lpDraft) lpStartDraft();
    return showView("liftplanform");
  }

  const edit = event.target.closest("[data-lp-edit]");
  if (edit) {
    const plan = plans.find(p => p.id === edit.dataset.lpEdit);
    if (!plan) return;
    if (!lpDraft || lpDraft.id !== plan.id) {
      if (!(await lpLetGo())) return;
      lpStartDraft(plan);
    }
    return showView("liftplanform");
  }

  const draftOpen = event.target.closest("[data-lp-draft-open]");
  if (draftOpen) return lpContinueDraft(draftOpen.dataset.lpDraftOpen);
  const draftDelete = event.target.closest("[data-lp-draft-delete]");
  if (draftDelete) return lpDeleteDraftClicked(draftDelete.dataset.lpDraftDelete, draftDelete);

  const view = event.target.closest("[data-lp-view]");
  if (view) return lpViewPhoto(view.dataset.lpView);

  if (event.target.closest("[data-lp-return]")) {
    lpReturning = true;
    showView("liftplan");
    return $("lpReturnNote") && $("lpReturnNote").focus();
  }
  if (event.target.closest("[data-lp-return-cancel]")) { lpReturning = false; return showView("liftplan"); }

  const approve = event.target.closest("[data-lp-approve]");
  if (approve) {
    if (!confirm("Approve this lift plan? Once it's approved it's on the record and can't be changed.")) return;
    return lpReview(approve.dataset.lpApprove, "approved", null, approve);
  }
  const back = event.target.closest("[data-lp-send-back]");
  if (back) {
    const note = $("lpReturnNote").value.trim();
    if (!note) return;
    return lpReview(back.dataset.lpSendBack, "changes_requested", note, back);
  }

  if (!lpDraft) return;
  if (event.target.closest("[data-lp-rig-add]")) {
    lpDraft.rigging.push(lpRigDraft({}, lpDraft.values.weight_unit));
    $("lpRigging").innerHTML = lpRiggingHtml();
    const inputs = $("lpRigging").querySelectorAll(`[data-lp-rig="${lpDraft.rigging.length - 1}"]`);
    return inputs[0] && inputs[0].focus();
  }
  const remove = event.target.closest("[data-lp-rig-remove]");
  if (remove) {
    lpDraft.rigging.splice(Number(remove.dataset.lpRigRemove), 1);
    lpChanged();
    $("lpRigging").innerHTML = lpRiggingHtml();
    return lpRedrawFigures();
  }
  const unkeep = event.target.closest("[data-lp-unkeep]");
  const unphoto = event.target.closest("[data-lp-unphoto]");
  if (unkeep || unphoto) {
    if (unkeep) lpDraft.kept = lpDraft.kept.filter(p => p !== unkeep.dataset.lpUnkeep);
    else {
      const gone = lpDraft.photos.find(p => p.id === unphoto.dataset.lpUnphoto);
      if (gone) URL.revokeObjectURL(gone.url);
      lpDraft.photos = lpDraft.photos.filter(p => p !== gone);
    }
    lpDraft.photoProblem = "";
    lpChanged();
    return ($("lpPhotos").innerHTML = lpPhotosHtml());
  }
  const submit = event.target.closest("[data-lp-submit]");
  if (submit) return lpSubmit(submit);
  // A draft stays a draft: saved, then off the form.
  if (event.target.closest("[data-lp-close]")) {
    const d = lpDraft;
    if (d.touched && d.dirty) await lpSaveDraft(d);
    if (lpDraft !== d) return;
    if (d.touched && d.dirty && !confirm("It hasn't saved as a draft. Close it, and lose what's in it?")) return;
    lpDiscardDraft();
    return showView("rigging");
  }
  if (event.target.closest("[data-lp-cancel]")) {
    if (lpDraft.touched && !confirm(lpDraft.editing ? "Discard your changes to this plan?" : "Discard this lift plan?")) return;
    const editing = lpDraft.editing, id = lpDraft.id;
    lpDiscardDraft();
    if (editing) return lpOpen(id);
    return showView("rigging");
  }
});

document.addEventListener("input", (event) => {
  const t = event.target;
  // The reviewer's note: Send back once there's something in it.
  if (t.id === "lpReturnNote") {
    const send = document.querySelector("[data-lp-send-back]");
    if (send) send.disabled = !t.value.trim();
    return;
  }
  if (!lpDraft) return;
  if (t.dataset.lp) {
    const key = t.dataset.lp;
    lpDraft.values[key] = t.value;
    lpChanged();
    if (LP_CAPACITIES.includes(key)) lpDraft.edited[key] = true;
    // A new unit: every weight box says it, and the figures are read in it.
    if (key === "weight_unit") document.querySelectorAll("[data-lp-form] .lp-unit").forEach(el => { el.textContent = lpUnitShort(); });
    if (["weight_unit", "load_weight", ...LP_CAPACITIES].includes(key)) lpRedrawFigures();
    if (lpDraft.showMissing) lpRedrawFlags();
  } else if (t.dataset.lpRig !== undefined) {
    const row = lpDraft.rigging[Number(t.dataset.lpRig)];
    if (!row) return;
    row[t.dataset.key] = t.value;
    if (t.dataset.key === "wll") row.wllEdited = true;
    lpChanged();
    if (["item", "wll", "weight", "qty"].includes(t.dataset.key)) lpRedrawFigures();
    if (lpDraft.showMissing) lpRedrawFlags();
  }
});

document.addEventListener("change", (event) => {
  if (!lpDraft) return;
  const t = event.target;
  if (t.hasAttribute("data-lp-crane")) {
    lpDraft.values.crane_type = t.value;
    const truck = document.querySelector("[data-lp-truck]");
    if (truck) truck.hidden = t.value !== "truck";
    lpRedrawFigures();
  } else if (t.hasAttribute("data-lp-other")) {
    lpDraft.values.weight_other = t.checked;
    const box = document.querySelector("[data-lp-other-box]");
    if (box) box.hidden = !t.checked;
    if (t.checked && $("lp-weight_source")) $("lp-weight_source").focus();
  } else if (t.dataset.lpCheck) {
    lpDraft.values[t.dataset.lpCheck] = t.checked;
  } else if (t.dataset.lpMethod) {
    const methods = lpDraft.values.weight_methods.filter(m => m !== t.dataset.lpMethod);
    lpDraft.values.weight_methods = t.checked ? methods.concat(t.dataset.lpMethod) : methods;
  } else if (t.dataset.lpInsp) {
    lpDraft.inspection[t.dataset.lpInsp] = t.checked;
  } else if (t.hasAttribute("data-lp-photos")) {
    const files = [...t.files];
    t.value = "";
    return lpAddPhotos(files);
  } else return;
  lpChanged();
  if (lpDraft.showMissing) lpRedrawFlags();
});

// A plan half written is a lot to lose to a stray reload: a draft's changes
// not saved yet, or a sent-back plan's.
window.addEventListener("beforeunload", (event) => {
  const d = lpDraft;
  if (d && d.touched && (d.editing || d.dirty || d.saving || !lpDraftsReady)) event.preventDefault();
});

// Hidden (another tab, the phone locked): a draft saves now rather than later.
document.addEventListener("visibilitychange", () => {
  if (document.hidden && lpDraft && lpDraft.dirty) lpSaveDraft(lpDraft);
});

// ---- the Safety dashboard's table ---------------------------------------------

// What the tiles narrow the list to: a status, or "all".
let planShow = "all";
const PLAN_STATES = { submitted: ["Waiting for approval", "b-expiring", "read and approve these", "amber"],
  changes_requested: ["Sent back", "b-expired", "waiting on whoever wrote it", "red"], approved: ["Approved", "b-current", "good to lift", "green"] };

function renderPlans() {
  const q = $("planSearch").value.trim().toLowerCase();
  const rows = plans.filter(r => (planShow === "all" || r.status === planShow) && (!q ||
    (r.job_description || "").toLowerCase().includes(q) ||
    (r.location || "").toLowerCase().includes(q) ||
    (r.created_by_name || "").toLowerCase().includes(q)));

  $("planStats").innerHTML = Object.entries(PLAN_STATES).map(([id, [label, , sub, colour]]) => {
    const n = plans.filter(p => p.status === id).length;
    return cabTile(label, sxNum(n), sub, { colour, data: `data-plan-show="${id}"`, on: planShow === id, hot: id === "submitted" && n > 0 });
  }).join("");
  $("planTitle").textContent = planShow === "all" ? "Every plan" : PLAN_STATES[planShow][0];
  $("planCount").textContent = rows.length;

  $("planTable").querySelector("tbody").innerHTML = rows.map(r => {
    const [label, cls] = PLAN_STATES[r.status] || ["—", "b-none"];
    const pct = lpPlanPercent(r) == null ? "—" : Math.round(lpPlanPercent(r)) + "%";
    return `<tr>
      <td>${r.submitted_at ? new Date(r.submitted_at).toLocaleDateString() : "—"}</td>
      <td><b>${esc(r.job_description || "Untitled lift")}</b><small>${esc(r.created_by_name || "—")}</small></td>
      <td>${esc(r.location || "—")}</td>
      <td>${esc(locations[r.location_id] || "—")}</td>
      <td>${esc(lpWeight(r.total_weight, r.weight_unit) || "—")}</td>
      <td>${pct}</td>
      <td><span class="badge ${cls}">${label}</span></td>
      <td><span class="cab-actions"><button type="button" class="pdf" data-lp-open="${esc(r.id)}">Open</button>
        <button type="button" class="pdf" data-plan="${esc(r.id)}">PDF</button></span></td>
    </tr>`;
  }).join("") || `<tr><td colspan="8">${plans.length ? "None here." : "No lift plans yet."}</td></tr>`;
  $("planOlder").innerHTML = plansOlderHtml();
}

$("planStats").addEventListener("click", (event) => {
  const tile = event.target.closest("[data-plan-show]");
  if (tile) { planShow = planShow === tile.dataset.planShow ? "all" : tile.dataset.planShow; renderPlans(); }
});
$("planSearch").addEventListener("input", renderPlans);

document.addEventListener("click", async (event) => {
  const button = event.target.closest("button.pdf[data-plan]");
  if (!button) return;
  const plan = plans.find(p => p.id === button.dataset.plan);
  if (!plan || button.disabled) return;
  const original = button.innerHTML;
  button.disabled = true;
  button.textContent = "Preparing…";
  try {
    await downloadPlanPDF(plan);
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
});

// ---- the PDF -------------------------------------------------------------------

// Mirrors LiftPlanPDF.swift in the app, so a plan printed from a desk and one
// printed from a phone are the same document. US Letter at 72dpi, which is
// what jsPDF's "pt" unit measures in.
async function downloadPlanPDF(plan) {
  // The picture of the lift, fetched first. One that can't be fetched is left
  // out rather than holding up the export.
  const photos = (await Promise.all((plan.photo_paths || [])
    .map(path => storagePhotoData("lift-plan-photos", path)))).filter(Boolean);

  const PAGE_W = 612, PAGE_H = 792, MARGIN = 44;
  const WIDTH = PAGE_W - MARGIN * 2;

  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter" });
  let y = MARGIN;

  // Every writer below asks for room first, so nothing straddles a page break.
  const ensure = (needed) => {
    if (y + needed > PAGE_H - MARGIN - 20) { doc.addPage(); y = MARGIN; }
  };

  // jsPDF's built-in fonts are Latin-1: dashes and curly quotes go plain, and
  // anything else outside it is dropped rather than printed as rubbish.
  const plain = (s) => pdfSafe(s).replace(/[^\x00-\xFF]/g, "");

  const text = (str, x, top, { size = 11, style = "normal", grey, width } = {}) => {
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    doc.setTextColor(grey == null ? 0 : grey);
    const lines = width ? doc.splitTextToSize(plain(str), width) : [plain(str)];
    // jsPDF positions text on the baseline; everything here is measured from
    // the top of the line, so shift down by roughly the ascender.
    doc.text(lines, x, top + size * 0.85);
    return lines.length * size * 1.25;
  };

  const clean = (v) => String(v ?? "").trim();
  const or = (v) => clean(v) || "-";

  const title = (str) => {
    ensure(30);
    doc.setFillColor(204, 0, 51);
    doc.rect(MARGIN, y, WIDTH, 24, "F");
    text(str, MARGIN + 6, y + 4, { size: 15, style: "bold", grey: 255 });
    y += 28;
  };

  const caption = (str) => {
    ensure(14);
    text(str, MARGIN, y, { size: 9, grey: 90 });
    y += 14;
  };

  const section = (str) => {
    ensure(28);
    y += 8;
    doc.setFillColor(237, 237, 237);
    doc.rect(MARGIN, y, WIDTH, 16, "F");
    text(str.toUpperCase(), MARGIN + 5, y + 2, { size: 11, style: "bold" });
    y += 21;
  };

  // An empty field is left out rather than printed as a dash: a plan is easier
  // to read when what's on it was actually filled in.
  const field = (label, value) => {
    const body = clean(value);
    if (!body) return;
    doc.setFontSize(11);
    const lines = doc.splitTextToSize(plain(body), WIDTH);
    ensure(lines.length * 14 + 14);
    text(label, MARGIN, y, { size: 8, style: "bold", grey: 128 });
    y += 10;
    y += text(body, MARGIN, y, { width: WIDTH });
  };

  const pair = (l1, v1, l2, v2) => {
    const half = (WIDTH - 12) / 2;
    ensure(30);
    text(l1, MARGIN, y, { size: 8, style: "bold", grey: 128 });
    text(l2, MARGIN + half + 12, y, { size: 8, style: "bold", grey: 128 });
    y += 10;
    text(or(v1), MARGIN, y, { width: half });
    text(or(v2), MARGIN + half + 12, y, { width: half });
    y += 18;
  };

  const check = (label, on) => {
    ensure(15);
    // "[x]" rather than a ballot-box character, which the fonts don't have.
    text(on ? "[x]" : "[ ]", MARGIN, y, { style: "bold" });
    text(label, MARGIN + 22, y, { grey: on ? 0 : 90, width: WIDTH - 22 });
    y += 15;
  };

  // Component, type, size, rated WLL, qty and angle; from form version 4 the
  // weight of one item too, after the WLL.
  const COLUMNS = [130, 80, 70, 80, 40, 80];
  const COLUMNS_WEIGHED = [118, 70, 60, 78, 68, 40, 66];

  // A long entry wraps in its column, and the row is as tall as its tallest.
  const riggingRow = (values, header) => {
    const widths = values.length === 7 ? COLUMNS_WEIGHED : COLUMNS;
    ensure(16);
    let x = MARGIN, tall = 0;
    values.forEach((value, i) => {
      tall = Math.max(tall, text(or(value), x, y, header
        ? { size: 8, style: "bold", grey: 128, width: widths[i] - 4 }
        : { size: 10, width: widths[i] - 4 }));
      x += widths[i];
    });
    y += header ? Math.max(12, tall + 2) : Math.max(14, tall + 2);
  };

  const date = (value) => value
    ? new Date(String(value).length <= 10 ? value + "T00:00:00" : value)
        .toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
    : "-";

  // ---- the document -------------------------------------------------------

  title("CRANE LIFT / RIGGING PLAN");
  caption("Bridge Crane (Single Trolley) & Service Truck Crane Lifts");

  const status = [`Status: ${STATUS_LABELS[plan.status] || plan.status}`];
  if (plan.created_by_name) status.push(`Submitted by ${plan.created_by_name}`);
  if (plan.reviewed_at) status.push(`Reviewed ${date(plan.reviewed_at)}`);
  caption(status.join("    -    "));
  y += 8;

  const v4 = (plan.form_version || 0) >= 4, unit = plan.weight_unit;
  const f = lpPlanFigures(plan);
  const w = (pounds) => lpWeight(pounds, unit);

  section("Job Information");
  pair("Date", date(plan.lift_date), "Location / Facility", plan.location);
  field("Job / Task Description", plan.job_description);
  pair("Rigger-in-Charge", plan.rigger_in_charge, "Signal Person", plan.signal_person);
  if (v4) field("Weights In", lpUnit(unit).label);

  section("Crane Type, Configuration & Capacity");
  pair("Crane Type", CRANE_TYPES[plan.crane_type] || "-",
       "Rated Capacity", lpWeightText(plan.rated_capacity, unit));
  if (plan.crane_type === "truck") {
    field("Truck Crane Details", plan.truck_details);
    field("Working Radius / Boom Angle", plan.working_radius);
  }
  // A bridge crane's is its nameplate from form version 4: said once, above.
  if (!(v4 && plan.crane_type === "bridge")) {
    field(v4 ? "Crane Capacity at This Radius" : "Crane Capacity at This Radius / Config", lpWeightText(plan.capacity_at_config, unit));
  }
  check("Centre of gravity confirmed", plan.center_of_gravity_confirmed);
  check("Lift is within the crane's rated capacity", plan.within_rated_capacity);
  check("Load chart consulted / capacity plate verified", plan.load_chart_consulted);

  section("Load Weight");
  field("Load Description", plan.load_description);
  field("Load Weight", w(plan.load_weight));
  field("How Was Weight Determined?",
        (plan.weight_methods || []).map(m => WEIGHT_METHODS[m] || m)
          .concat(v4 && clean(plan.weight_source) ? ["Other"] : []).join(", "));
  field(v4 ? "Other" : "Source / Reference", plan.weight_source);

  const rigging = (plan.rigging || []).filter(r =>
    [r.item, r.type, r.size, r.wll, r.qty, r.angle].some(v => clean(v)) || lpNum(r.weight) != null);
  if (rigging.length) {
    section("Rigging - Size & Type");
    riggingRow(["Component", "Type", "Size", "Rated WLL"].concat(v4 ? ["Weight (each)"] : [], ["Qty", "Angle"]), true);
    rigging.forEach(r => riggingRow([r.item, r.type, r.size, lpWeightText(r.wll, unit)].concat(v4 ? [w(r.weight)] : [], [r.qty, r.angle])));
  }
  // Taken off the form in September 2026; older plans that filled them in still show them.
  field("Below-the-Hook Lifting Device", plan.below_hook_device);
  field("Hitch Type & Sling Angle", plan.hitch_type);

  // The figures the plan was approved on, worked out as the page shows them.
  section("Summary");
  if (v4) pair("Load Weight", w(f.load), "Rigging Weight", f.weighed ? w(f.riggingWeight) : "");
  field("Total Weight", w(f.total));
  const used = (pct) => `${Math.round(pct)}% used` + (pct > 100 ? "  - OVER CAPACITY" : pct >= 80 ? "  - over 80%" : "");
  if (f.crane != null) {
    field("Crane Capacity", `${w(f.crane)} (${(LP_CRANE_WHAT[f.craneWhat] || LP_CRANE_WHAT.config)[1].replace(/^the /, "")})`
      + (f.cranePct == null ? "" : `  -  ${used(f.cranePct)}`));
  }
  if (f.weakest) {
    field("Rigging Capacity", `${w(f.weakest.wll)} (the weakest item: ${f.weakest.name})`
      + (f.rigPct == null ? "" : `  -  ${used(f.rigPct)}`));
  }

  section("Pre-Lift Inspection Checklist");
  INSPECTION_ITEMS.forEach(([key, label]) =>
    check(label, (plan.inspection || {})[key] === true));

  section("Hazards & Lift Path");
  field("Hazards Identified", plan.hazards);
  field("Lift Path / Sketch", plan.lift_path);

  if (photos.length) {
    const cw = (WIDTH - 10) / 2, ch = cw * 0.75;
    ensure(ch + 34);                       // the heading stays with the first row
    section("Picture of Lift");
    photos.forEach((p, i) => {
      if (i % 2 === 0) { if (i > 0) y += ch + 10; ensure(ch + 4); }
      const cx = MARGIN + (i % 2) * (cw + 10);
      doc.setFillColor(242, 242, 242);
      doc.rect(cx, y, cw, ch, "F");
      const scale = Math.min(cw / p.width, ch / p.height);
      const w = p.width * scale, h = p.height * scale;
      doc.addImage(p.url, "JPEG", cx + (cw - w) / 2, y + (ch - h) / 2, w, h);
    });
    y += ch + 10;
  }

  text(`Generated from the ${companyName()} web page - ${new Date().toLocaleDateString()}`,
       MARGIN, PAGE_H - MARGIN, { size: 9, grey: 128 });

  // Named so a folder of these sorts by date and stays unambiguous when two
  // people lifted on the same day.
  const stamp = (plan.lift_date || plan.submitted_at || "").slice(0, 10);
  const who = clean(plan.created_by_name).replace(/[^\w -]/g, "");
  doc.save(["Lift Plan", stamp, who].filter(Boolean).join(" - ") + ".pdf");
}

HOW_IT_WORKS.plans = () => [
  ["Where they come from", [
    "Anyone can write one in the Crane Center, in the app or on this page. It isn't here until they send it: a draft is seen only by whoever is writing it.",
    "This page shows every location's."]],
  ["Approving", [
    "<b>Open</b> one, read it, and approve it or send it back with what needs changing. A location's admins can do it for their own location, and owners for anyone.",
    "Whoever wrote it is told either way. If they send it in again while you're reading, the approval stops until you've read the new one.",
    "An approved plan can't be changed after that, nor can its photos."]],
  ["Sent back", [
    "It's with whoever wrote it. When they've changed it and sent it again, it's back under <b>Waiting for approval</b>."]],
  ["Capacity", [
    "The load as a share of what the crane can lift the way it's set up. The closer to 100%, the closer the plan needs reading."]],
  ["Standard plans", [
    "For a lift that comes around again. Open an approved plan and press <b>Make a standard plan</b>: its crane, load, rigging and hazards are kept for anyone to start from.",
    "Someone starting from one still inspects the rigging and has their own plan approved. Their plan says which parts they changed."]],
  ["Finding one", [
    "Click a tile to narrow the list, a heading to sort, or type a job, a site or a name.",
    "The last 12 months are listed, and every one still waiting. <b>Show older lift plans</b> brings back the rest. <b>PDF</b> is the same page the app prints."]]
];
