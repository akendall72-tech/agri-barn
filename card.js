// The page a Wallet card's code opens (card.html): asks the wallet function what
// the card says this minute, and draws it. Everything shown is put in as text.
const WALLET = "https://gzmtxsgaulzkghaqyibt.supabase.co/functions/v1/wallet";
const box = document.getElementById("card");

const make = (tag, words, cls) => {
  const el = document.createElement(tag);
  if (words) el.textContent = words;
  if (cls) el.className = cls;
  return el;
};
const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function show(cls, ...parts) {
  box.className = cls;
  box.replaceChildren(...parts);
}

function again(words) {
  const button = make("button", words);
  button.type = "button";
  button.addEventListener("click", check);
  return button;
}

function line(name, detail, standing, out) {
  const item = make("li", "", out ? "out" : "");
  const words = make("div");
  words.append(make("b", name), make("span", detail));
  item.append(words, make("span", standing, "tag"));
  return item;
}

function person(card) {
  const who = make("div", "", "who");
  if (/^data:image\/(png|jpeg);base64,/.test(card.photo || "")) {
    const photo = make("img");
    photo.src = card.photo;
    photo.alt = `Photo of ${card.name}`;
    who.append(photo);
  } else {
    const words = String(card.name).split(/\s+/).filter(Boolean);
    who.append(make("div", (words[0] || "").charAt(0) + (words.length > 1 ? words[words.length - 1].charAt(0) : ""), "initials"));
  }
  const about = make("div");
  about.append(make("h1", card.name), make("p", [card.company, card.location].filter(Boolean).join(" · ")));
  who.append(about);

  const list = make("ul");
  if (card.forklift) {
    const f = card.forklift;
    list.append(line("Forklift", [f.classes && `${/,/.test(f.classes) ? "Classes" : "Class"} ${f.classes}`,
      `${f.expired ? "expired" : "good to"} ${day(f.expires)}`].filter(Boolean).join(", "), f.expired ? "Expired" : "Current", f.expired));
  }
  if (card.crane) {
    const c = card.crane;
    list.append(line("Crane & rigging", !c.expires ? "No expiration" : `${c.expired ? "Expired" : "Good to"} ${day(c.expires)}`,
      c.expired ? "Expired" : "Qualified", c.expired));
  }
  if (card.epa) list.append(line("EPA 609", "No expiration", "Certified", false));

  const now = new Date();
  show("", who, list, make("p", `Checked ${now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} at ${
    now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} against ${card.company}'s own records. Make sure the photo is the person in front of you.`, "when"),
    again("Check again"));
}

async function check() {
  const code = location.hash.slice(1);
  if (!/^[0-9a-f]{32}$/.test(code)) {
    return show("", make("h1", "Scan someone's card"),
      make("p", "Point a phone's camera at the code on an Agri-Barn card in Apple Wallet, and this page says what's current on it.", "when"));
  }
  show("", make("p", "Checking…", "wait"));
  let card;
  try {
    const answer = await fetch(WALLET, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "check", code }) });
    if (!answer.ok) throw new Error(String(answer.status));
    card = await answer.json();
  } catch {
    return show("bad", make("h1", "Not checked"),
      make("p", "This needs signal, and couldn't reach Agri-Barn. The dates on the card itself still say when each one runs out."), again("Try again"));
  }
  if (card.current !== true) {
    return show("bad", make("h1", "Not a current card"),
      make("p", "Don't go by this card. Whoever it was made for has nothing on it any more, or has left the company, or the code isn't one of ours. Ask their company."), again("Check again"));
  }
  person(card);
}

addEventListener("hashchange", check);
check();
