// Help: the "?" at the foot of every page
//
// A small round question mark in the bottom corner that opens the Field Guide
// (docs/field-guide.html, published as field-guide.html) in a new tab, at the
// part about what's on screen. Each page and tab names its part here, by the
// id of a heading in the guide; the two apps use the same ids (GuideHelp.swift,
// GuideHelp.kt).
//
// A new page or dashboard tab gets a line here and a heading in the guide:
// test/check.py fails one without, and an id the guide hasn't got.

// Each page in VIEWS. A function, where what's on it depends on what's open.
const HELP_PAGES = {
  training: "training-center", article: "training-articles", catalog: "course-catalog", olt: "online-courses", course609: "online-courses",
  openseat: "open-seat", myclasses: "my-classes", agcomap: "agco-map",
  skills: () => skillsState.personId ? "skills-sign-off" : "techlevels",
  trainingstatus: () => isAdmin() ? "training-status-tabs" : "my-training",
  coursereport: "training-status-tabs",

  forklift: "forklift-center", certreport: "certification-report", evaltest: "driving-test", loadcenter: "load-center",
  fktruck: "forklift-page", fkinspect: "forklift-inspect", fkform: "forklift-add",

  rigging: "crane-center", liftplan: "lift-plan-page", liftplanform: "lift-plan-form", liftplanstart: "standard-plans",
  liftplanstandards: "standard-plans", rigcalcs: "rigging-calculators", rigcalc: "rigging-calculators",
  crane: "crane-page", craneinspect: "crane-inspect", craneform: "crane-add",
  cranerigging: "crane-yearly", craneyearlyform: "crane-yearly-add",

  safety: "safety-center", safetydesk: "safety-desk", safetybrief: "safety-brief", safetyreport: "safety-brief-report",
  safetyform: "safety-report", safetyreportlist: "safety-reports", safetyreportone: "safety-reports",

  support: "support-center", requests: "support-requests", request: "support-request", newrequest: "new-request",
  tools: "special-tools", tool: "borrowing-a-tool", toolform: "tool-form", manuals: "operators-manuals",

  inspection: "inspection-center", inspform: "doing-an-inspection",

  fleet: "fleet", fleetvehicle: "fleet-vehicle", fleethistory: "fleet-history", fleetform: "fleet-form",

  social: "social", community: "posting", fitness: "fitness", trivia: "trivia", triviagame: "trivia", triviaplay: "trivia",
  communitypost: () => cmIsArticle(cmPosts.find(p => p.id === openCommunityPostId) || {}) ? "articles" : "posting",
  events: "events", event: "event",

  hr: "hr", payroll: "payroll", mycerts: "my-certifications", myonboarding: "onboarding", inventory: "inventory",
  directory: "experts", news: "news", newspost: "news", reminders: "reminders",

  account: "your-account", platform: "platform-page", program609: "platform-page", nocompany: "no-company"
};

// Each tab of the Admin, Training, Safety and Location dashboards.
const HELP_TABS = {
  adminoverview: () => bnBarn && bnBarn.steps && !bnBarn.checked ? "the-barn" : "admin-overview",
  peoplelist: "admin-people-list", people: "admin-accounts", jobs: "admin-jobs", onboarding: "admin-onboarding",
  inspections: "admin-inspections", programs: "admin-programs",
  news: "admin-news", events: "admin-events", fitness: "admin-fitness", trivia: "admin-trivia", handbook: "admin-handbook",
  manuals: "admin-manuals", reminders: "admin-reminders", fleetcheck: "admin-fleet-check", vehiclemap: "admin-vehicle-map",
  support: "admin-support", directory: "admin-who-does-what", logins: "shared-logins",
  payroll: "admin-payroll", tools: "admin-tools",
  org: "admin-locations", company: "admin-company", features: "admin-features",

  trainingoverview: "training-overview", classschedule: "class-schedule", mock: "mock-schedule",
  agco: "agco-development", depthchart: "depth-chart", skillsadmin: "skills-admin",
  courses: "course-catalog-admin", coursecredits: "course-credits", articles: "training-articles-admin",
  grades: "grade-classes", givecredit: "give-credit", epa609: "epa-609-admin",
  rpagco: "report-agco-hours", rpclass: "report-class", rpytd: "report-in-person", rpout: "report-year-end",
  trainingsettings: "training-settings", agcocatalog: "agco-catalog",

  safetyoverview: "safety-overview", safetyrecords: "safety-records",
  safetyreports: "safety-reports-admin", safetyreportform: "safety-report-form-admin", safetydesk: "safety-desk-admin",
  certs: "forklift-certifications", fkwaiting: "driving-tests-due", fkrequired: "required-forklift",
  plans: "lift-plans-admin", crrequired: "required-crane", cranequals: "crane-qualifications-admin",
  craneinspection: "crane-inspection-admin", forkliftinspection: "forklift-inspection-admin",
  drivingtest: "driving-test-admin", drivingtesters: "driving-testers-admin", sds: "safety-data-sheets-admin",

  locationoverview: "location-dashboard", locationcerts: "location-certifications", locationprograms: "location-programs",
  locationonboarding: "location-onboarding", locationslips: "location-slips"
};

// The part of the guide about what's on screen now; "" for the guide's top.
function helpTopic() {
  if (!document.body.classList.contains("signed-in")) {
    return !$("secondStep").classList.contains("hidden") ? "platform-page"
      : !$("joinForm").classList.contains("hidden") ? "join-slip" : "signing-in";
  }
  if (viewShown) {
    const topic = HELP_PAGES[viewShown];
    return (typeof topic === "function" ? topic() : topic) || "";
  }
  if (document.body.dataset.page === "home") return "home-web";
  const tab = document.querySelector(".tabs button[data-tab].active");
  const part = tab && HELP_TABS[tab.dataset.tab];
  return (typeof part === "function" ? part() : part) || "";
}

// Pointed at its part as it's reached for, by a mouse, a finger or the
// keyboard, so nothing has to tell it when the page changes.
function aimHelp() {
  let topic = "";
  try { topic = helpTopic(); } catch (error) { console.error("Agri-Barn: help couldn't tell what's on screen.", error); }
  $("helpDot").href = `field-guide.html${topic ? `#${topic}` : ""}`;
}
["pointerenter", "pointerdown", "focus", "click"].forEach(on => $("helpDot").addEventListener(on, aimHelp));
