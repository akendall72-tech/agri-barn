// The two sheets for setting up a company (0210), as PDFs
//
// The gather sheet goes to a new owner before the call, so what's needed is to
// hand. The welcome sheet goes with their join slip once the company is built;
// with no slip in it, it's the one to pin up for everyone else. Both are drawn
// with the usage agreement's PDF writer (usage-agreement.js).

// The barn, small, in a PDF's own drawing: the numbers are barnSvg's, whose
// y goes down where a PDF's goes up. `built` is the stages that are up.
function sheetBarn(doc, x, y, size, built) {
  const at = (px, py) => `${(x + px * size / 300).toFixed(1)} ${(y + (208 - py) * size / 300).toFixed(1)}`;
  const shape = (points) => { const p = points.split(" ").map(q => q.split(",").map(Number)); return `${at(...p[0])} m ${p.slice(1).map(q => `${at(...q)} l`).join(" ")} h`; };
  const box = (px, py, w, h) => shape(`${px},${py} ${px + w},${py} ${px + w},${py + h} ${px},${py + h}`);
  const part = (n, fill, line, shapes) => doc.draw(`q 0.9 w ${built.includes(n) ? `[] 0 d ${fill} rg ${line} RG ${shapes.map(s => `${s} B`).join(" ")}`
    : `[3 2.5] 0 d 0.45 0.55 0.62 RG ${shapes.map(s => `${s} S`).join(" ")}`} Q`);
  part(1, "0.6 0.65 0.68", "0.35 0.4 0.43", [box(44, 190, 212, 17)]);
  part(2, "0.76 0.57 0.35", "0.5 0.36 0.2", [...[54, 103, 187, 236].map(px => box(px, 110, 10, 80)), box(50, 101, 200, 10), shape("50,101 82,57 150,29 218,57 250,101 240,101 212,65 150,40 88,65 60,101")]);
  part(4, "0.7 0.07 0.22", "0.4 0.03 0.12", [shape("54,190 54,106 86,62 150,36 214,62 246,106 246,190")]);
  if (built.includes(4)) doc.draw(`q 1 0.89 0.66 rg 0.4 0.03 0.12 RG ${[box(135, 66, 30, 27), box(66, 128, 30, 27), box(204, 128, 30, 27)].map(s => `${s} B`).join(" ")} Q`);
  part(3, "0.84 0.86 0.87", "0.45 0.5 0.53", [shape("35,113 74,52 150,17 226,52 265,113 251,113 217,63 150,31 83,63 49,113")]);
  part(5, "1 0.75 0.33", "0.4 0.03 0.12", [box(121, 126, 58, 64)]);
  if (built.includes(5)) doc.draw(`q 0.49 0.05 0.14 rg 0.3 0.02 0.08 RG ${[shape("121,126 101,135 101,200 121,190"), shape("179,126 199,135 199,200 179,190")].map(s => `${s} B`).join(" ")} Q`);
  doc.draw(`q 1 w 0.42 0.48 0.52 RG ${at(8, 208)} m ${at(292, 208)} l S Q`);
}

// The top of either: a dark band with its title, and the barn on it.
function sheetTop(doc, kicker, title, under, built) {
  const { L, R } = doc;
  doc.page();
  doc.draw("q 0.125 0.153 0.173 rg 0 652 612 140 re f 0.8 0 0.2 rg 0 648 612 4 re f Q");
  doc.text(kicker.toUpperCase(), L, 748, "F2", 10, 0.85);
  doc.text(title, L, 712, "F2", uaWidth(title, "F2", 27) > R - L - 150 ? 21 : 27, 1);
  doc.text(under, L, 688, "F1", 12, 0.92);
  sheetBarn(doc, R - 120, 672, 120, built);
  doc.down(doc.y - 632);
}

// A line to tick, its name in bold and what it's for under it.
function sheetTick(doc, name, what, room = 0) {
  doc.room(34 + room);
  const y = doc.y - 12;
  doc.draw(`q 0.9 w 0.3 0.34 0.37 RG ${doc.L} ${y - 3.5} 10.5 10.5 re S Q`);
  doc.para([{ t: name, b: true }], { size: 11.5, leading: 14, indent: 20, grey: 0.08, after: 0 });
  doc.para([{ t: what }], { size: 10.5, leading: 13.5, indent: 20, grey: 0.25, after: room ? 0 : 6 });
  for (let used = 0; used < room; used += 21) { doc.down(21); doc.rule(doc.L + 20, doc.R, doc.y, 0.5, "0.72 G"); }
  if (room) doc.gap(10);
}

function gatherSheet() {
  const doc = uaLayout("Agri-Barn · What to have ready · agri-barn.com");
  sheetTop(doc, "Agri-Barn", "What to have ready", "For our call to set your company up, about half an hour.", [1]);
  doc.para([{ t: "Have these to hand when we talk, or as many as you can. Anything missing can wait: it goes on a short list for you to finish later." }], { size: 11.5, leading: 15.5, after: 4 });
  doc.heading("To tell us on the call", { size: 13, before: 8 });
  sheetTick(doc, "Your company", "Its everyday name and its legal name, and the ending of your work emails.");
  sheetTick(doc, "Your locations", "What you call each one, and any in a different time zone.", 21);
  sheetTick(doc, "Who's in charge of it", "The owner's name, work email and job title. A second owner is a good idea, for when you're away.", 21);
  sheetTick(doc, "Who looks after safety, and who looks after training", "They keep the checklists and the class schedule. One person can do both.", 21);
  sheetTick(doc, "What you have", "Forklifts, cranes, an AGCO dealership, Motive in your trucks. We leave out what you don't use.");
  sheetTick(doc, "Your departments", "Service, Parts, Sales and Office, and any others. Requests for help are sent to them.");
  sheetTick(doc, "Who runs your computers", "If your work email is Microsoft 365, whoever manages it approves a link once, and nobody needs a new password.", 21);
  doc.heading("Files to find", { size: 13, before: 10 });
  sheetTick(doc, "Your logo", "A PNG with a clear background is best. A photo of your place for the home page, too, if you have one you like.");
  sheetTick(doc, "A list of who works for you", "Names, job titles, locations, and employee numbers or work emails. If you're on Microsoft 365 it comes from there.");
  sheetTick(doc, "Forklift cards people hold now", "Who has one, and the day each was evaluated. A picture of the cards will do.");
  sheetTick(doc, "Your forklifts, cranes and vehicles", "What you call each one, where it is, and who drives it.");
  sheetTick(doc, "Your employee handbook", "As one PDF.");
  sheetTick(doc, "Your payroll calendar", "This year's pay periods and paydays, from your payroll company.");
  doc.gap(4);
  doc.para([{ t: "Please don't send passwords, Social Security numbers or bank details. ", b: true }, { t: "Agri-Barn never needs them." }], { size: 11.5, leading: 15 });
  return uaSave(uaPdf(doc.finish(), "Agri-Barn: what to have ready"), "Agri-Barn - What to have ready.pdf");
}

// `slip` is the new owner's; with none, it's for everyone, to pin up or email.
function welcomeSheet({ company = companyName(), slip = null, until = "" } = {}) {
  const doc = uaLayout(`${company} · Agri-Barn · agri-barn.com`), { L, R } = doc;
  sheetTop(doc, company, slip ? "Your barn has its foundation" : "Welcome to Agri-Barn", slip ? `Welcome, ${slip.name}.` : "Your training, vehicles and safety, all in one place.", slip ? [1] : [1, 2, 3, 4, 5]);
  const step = (n, words, more) => {
    doc.room(44);
    const y = doc.y - 15;
    doc.text(String(n), L + 2, y - 2, "F2", 17, 0.45);
    doc.para([{ t: words, b: true }], { size: 12.5, leading: 15.5, indent: 26, grey: 0.08, after: 0 });
    doc.para([{ t: more }], { size: 11, leading: 14.5, indent: 26, grey: 0.25, after: 8 });
  };
  if (slip) {
    doc.para([{ t: `${company} is on Agri-Barn, and you're its owner. Here's how to get in.` }], { size: 12.5, leading: 17, after: 10 });
    const top = doc.y;
    doc.draw(`q 1.2 w 0.8 0 0.2 RG 0.985 0.965 0.97 rg ${L} ${top - 84} ${R - L} 84 re B Q`);
    doc.text("YOUR CODE", L + 18, top - 22, "F2", 9, 0.4);
    doc.text(slip.code, L + 18, top - 54, "F2", 30, 0.08);
    doc.text(`Works once, until ${until}. Sign in after that as ${slip.sign_in}`, L + 18, top - 72, "F1", 10, 0.25);
    doc.down(100);
    step(1, "Go to agri-barn.com", "On a computer to begin with. The Agri-Barn app is in the App Store, and you can sign in on your phone too.");
    step(2, "Choose Have a join slip? and type the code", "Check it's your name, then pick your own password.");
    step(3, "Open Admin", "Your barn is at the top, with its foundation already down. One step is always marked to do next, and most of them tick themselves.");
    doc.para([{ t: "Keep the code to yourself. ", b: true }, { t: "Whoever uses it runs your company in Agri-Barn. Lost it? Ask us for a new one, and this one stops working." }], { size: 11, leading: 15, after: 8 });
    doc.heading("What's left to do", { size: 14, before: 10 });
    [["The people", "Who works for you, and who looks after what. Most of the rest waits on this, so start here."],
     ["What keeps you covered", "The forklift cards people hold, the checklists for your Safety Manager to read, and your machines."],
     ["What people look for", "Your vehicles, the handbook, the payroll calendar and who to call."],
     ["Everyone in", "One location first. Then a slip, or their work email, for everyone else."]].forEach(([name, what]) => doc.bullet([{ t: `${name}. `, b: true }, { t: what }], { size: 11.5, leading: 15.5 }));
    doc.gap(6);
    doc.para([{ t: "You don't have to do it all yourself, or all at once. Any part of it can be handed to another owner, and nothing else in Agri-Barn waits for it. The Field Guide at agri-barn.com/field-guide.html explains every page." }], { size: 11.5, leading: 15.5 });
  } else {
    const microsoft = plMicrosoftSignIn();
    doc.para([{ t: `${company} uses Agri-Barn for training, certifications, vehicles, safety and company news. It takes two minutes to get in.` }], { size: 12.5, leading: 17, after: 10 });
    step(1, "Get the app, or go to agri-barn.com", "Look for Agri-Barn in the App Store. On any other phone or a computer, use agri-barn.com.");
    if (microsoft) step(2, "Type your work email and tap Continue with Microsoft", "Sign in the way you do for work. That's all.");
    step(microsoft ? 3 : 2, microsoft ? "Been given a join slip? Tap Have a join slip? instead" : "Tap Have a join slip? and type your code", "Your location admin gives you the slip. Check it's your name, then pick your own password.");
    doc.heading("What's in it for you", { size: 14, before: 10 });
    ["Your training, your certifications, and when each one runs out", "Classes coming up, and signing up for them", companyHas("forklift_certification") || companyHas("crane_qualification") ? "Forklift and crane inspections, done on your phone" : "",
     "Your vehicle's weekly check", "The payroll calendar and the employee handbook", "Who to call when you need help"].filter(Boolean).forEach(line => doc.bullet([{ t: line }], { size: 12.5, leading: 18 }));
    doc.gap(8);
    doc.para([{ t: "Trouble getting in? ", b: true }, { t: "Ask your location admin for a new slip. They can make one in a minute." }], { size: 12, leading: 16 });
  }
  return uaSave(uaPdf(doc.finish(), `${company}: welcome to Agri-Barn`), `${company.replace(/[\\/:*?"<>|]+/g, "")} - Welcome to Agri-Barn.pdf`);
}
