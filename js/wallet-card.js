// My certifications in Apple Wallet and Google Wallet (0208)
//
// One card with the three the company keeps itself: the forklift card, the crane
// and rigging qualification and EPA 609, whichever they hold. Nobody picks what
// goes on it. The wallet function makes it from the database's own answer
// (wallet_facts), signs it as Apple asks, and keeps it up to date in Wallet.
// Here: whether there's anything to put on one, the small picture for its
// corner, and the link Wallet opens. WalletCard.swift is the iPhone's and
// WalletCard.kt Android's. Google Wallet's is the same card, with no photo.

// iPhones and iPads (an iPad says it's a Mac, with a touch screen), and Safari
// on a Mac, whose Wallet card goes to the iPhone with the same Apple account.
const awcOpensWallet = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent)
      && (navigator.maxTouchPoints > 1 || (/Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Firefox/.test(navigator.userAgent))));

// Everything else, an Android phone or a computer, gets Google's, if the wallet
// function says it's open to them: null until it has answered.
let awcGoogle = null;

async function awcAskGoogle() {
  awcGoogle = false;
  const { data } = await db.functions.invoke("wallet", { body: { action: "offers" } }).catch(() => ({}));
  // No answer (no signal, say): asked again the next time the page is drawn.
  if (!data) { awcGoogle = null; return; }
  if (data.google !== true) return;
  awcGoogle = true;
  const row = document.querySelector(".awc-row");
  if (row) row.outerHTML = awcRowHtml();
}

// The ones good today, said as the card says them. Anything that ran out or
// was removed doesn't make a card; wallet_facts() has the last word.
function awcHolds() {
  const holds = [];
  if (companyHas("forklift_certification")) {
    const card = myCertification();
    const [, cls] = card ? certStatusNow(card) : ["", ""];
    if (["b-current", "b-expiring"].includes(cls)) holds.push("forklift");
  }
  if (companyHas("crane_qualification")) {
    const mine = tsMine();
    if (mine && craneStatus(mine).kind === "qualified") holds.push("crane & rigging");
  }
  if (mycEpa) holds.push("EPA 609");
  return holds;
}

// Apple's own badge, unchanged, as its rules ask: never redrawn, dimmed or crowded.
const AWC_BADGE = `<img src="images/add-to-apple-wallet.svg" width="152" height="48" alt="Add to Apple Wallet">`;
const AWC_GOOGLE_BADGE = `<img src="images/add-to-google-wallet.svg" width="199" height="55" alt="Add to Google Wallet">`;

function awcRowHtml() {
  const holds = awcHolds();
  if (!holds.length) return "";
  const what = holds.length > 1 ? `${holds.slice(0, -1).join(", ")} and ${holds[holds.length - 1]}` : holds[0];
  if (!awcOpensWallet() && awcGoogle === null) awcAskGoogle();
  if (!awcOpensWallet() && awcGoogle) {
    return `<div class="inv-row awc-row" style="${lit("steel")}">
      <span class="myc-glyph">${icon("checkCircle", 20)}</span>
      <span class="inv-main"><b>Google Wallet</b><span>${esc(`Your ${what} on a card in Google Wallet. It updates by itself, and has a code anyone can scan to check it's current.`)}</span>
        <span>For Apple Wallet, open this page or the app on your iPhone.</span><span class="msg" data-awc-said></span></span>
      <button type="button" class="awc-add awc-google" data-awc-add="google">${AWC_GOOGLE_BADGE}</button>
    </div>`;
  }
  const said = `Your ${what} on a card in Apple Wallet. It opens with no signal, updates by itself, and has a code anyone can scan to check it's current.`;
  return `<div class="inv-row awc-row" style="${lit("steel")}">
      <span class="myc-glyph">${icon("checkCircle", 20)}</span>
      <span class="inv-main"><b>Apple Wallet</b><span>${esc(said)}</span>${awcOpensWallet() ? ""
        : `<span>To add it, open this page or the app on your iPhone.</span>`}<span class="msg" data-awc-said></span></span>
      ${awcOpensWallet() ? `<button type="button" class="awc-add" data-awc-add>${AWC_BADGE}</button>` : ""}
    </div>`;
}

// The card's corner picture: their photo, or their initials, 270 across (90
// points at three times the size). A PNG, which is all Wallet takes; WalletCard.swift
// draws the same.
async function awcPicture() {
  const side = 270;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const draw = canvas.getContext("2d");
  draw.beginPath();
  draw.roundRect(0, 0, side, side, 36);
  draw.clip();
  const { data: mine } = await db.from("profiles").select("photo_path").eq("id", me.id).maybeSingle();
  const { data: photo } = mine && mine.photo_path ? await db.storage.from("operator-photos").download(mine.photo_path) : {};
  const image = photo ? await createImageBitmap(photo).catch(() => null) : null;
  if (image) {
    const across = Math.min(image.width, image.height);
    draw.drawImage(image, (image.width - across) / 2, (image.height - across) / 2, across, across, 0, 0, side, side);
  } else {
    const words = String((profile && profile.full_name) || me.email || "").split(/\s+/).filter(Boolean);
    draw.fillStyle = "#3A454E";
    draw.fillRect(0, 0, side, side);
    draw.fillStyle = "#FFFFFF";
    draw.font = "600 110px -apple-system, system-ui, sans-serif";
    draw.textAlign = "center";
    draw.textBaseline = "middle";
    draw.fillText([words[0], words.length > 1 ? words[words.length - 1] : ""].map(w => (w || "").charAt(0).toUpperCase()).join(""), side / 2, side / 2 + 6);
  }
  return new Promise(done => canvas.toBlob(done, "image/png"));
}

async function awcAdd(button) {
  const row = button.closest(".awc-row");
  const say = (words) => { const box = row.querySelector("[data-awc-said]"); if (box) box.textContent = words; };
  const google = button.dataset.awcAdd === "google";
  button.disabled = true;
  say("Making your card…");
  // Without a picture the card is still good, so one that fails doesn't stop it. Google's has none.
  if (!google) {
    try {
      await db.storage.from("operator-photos").upload(`${me.id}/wallet.png`, await awcPicture(), { contentType: "image/png", upsert: true });
    } catch (error) { console.warn(error); }
  }
  const { data, error } = await db.functions.invoke("wallet", { body: google ? { action: "add", to: "google" } : { action: "add" } });
  button.disabled = false;
  if (error || !data || !data.link) {
    const why = data && data.none ? "There's nothing current to put on a card right now."
      : error && error.context && error.context.json ? ((await error.context.json().catch(() => ({}))) || {}).error : "";
    return say(why || "The card couldn't be made. Try again.");
  }
  say(google ? "Google has it now: press Add on Google's screen." : "Wallet has it now: press Add on Apple's screen.");
  awcOpen(data.link);
}
// The test copy takes this over, so nothing leaves the page there.
let awcOpen = (link) => { location.href = link; };

document.addEventListener("click", (event) => {
  const add = event.target.closest("[data-awc-add]");
  if (add) awcAdd(add);
});
