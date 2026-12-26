// Shared Logins
//
// The shared accounts card and its admin tab.

// ---------------------------------------------------------------- shared logins

function renderLogins() {
  const box = $("loginList");
  if (!box) return;

  // The logins the app looks for by name that this company hasn't set up yet
  // (0013's were made for Agri-Service alone).
  const missing = SHARED_LOGINS_KNOWN.filter(k => !sharedLogins.some(l => l.id === k.id));
  const on = companyHas("apparel"), last = sharedLogins.map(l => l.updated_at).filter(Boolean).sort().pop();
  const fields = (l) => `
      <div class="fields">
        <div class="wide"><label>Site</label>
          <input type="text" data-l="site_url" value="${esc(l.site_url || "")}" placeholder="https://"></div>
        <div><label>Username</label>
          <input type="text" data-l="username" value="${esc(l.username ?? "")}" placeholder="Leave empty if the site doesn't use one"></div>
        <div><label>Password</label>
          <input type="text" data-l="password" autocomplete="off" value="${esc(l.password || "")}"></div>
        <div class="wide"><label>Note (optional)</label>
          <textarea data-l="note" rows="2">${esc(l.note || "")}</textarea></div>
      </div>`;

  box.innerHTML = `<div class="sx cab-admin lgx" style="${lit("steel")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">App content · Shared Logins</span>
        <h2>The logins the app types for everyone</h2>
        <p>The store behind the app's Apparel tab, which opens already signed in. Change its address or password here and every
          phone picks it up the next time the tab is opened, with no app update.</p>
      </div>
    </section>
    <div class="sx-tiles" style="--n:3">
      ${cabTile("Apparel store", missing.length ? "Not yet" : "Set up", missing.length ? "Fill it in below" : "Its address and password are here",
        { colour: missing.length ? "amber" : "green", hot: missing.length > 0 })}
      ${cabTile("Apparel tab", on ? "On" : "Off", on ? "Everyone has it in the app" : "Nobody sees it until it's switched on",
        { colour: on ? "green" : "steel", data: `data-goto-tab="features"` })}
      ${cabTile("Last changed", last ? esc(fmtDate(last.slice(0, 10)).replace(/, \d+$/, "")) : "Never", last ? esc(fmtDate(last.slice(0, 10))) : "Nothing set up yet", { colour: "slate" })}
    </div>
    ${sharedLogins.map(l => `<section class="sx-panel" style="${lit("teal")}" data-login="${esc(l.id)}">
      <header><h3>${esc(l.name)}</h3><span>${l.updated_at ? `Changed ${esc(new Date(l.updated_at).toLocaleDateString())}` : ""}</span></header>
      ${fields(l)}
      <div class="row"><button data-act="save-login">Save</button><span class="msg"></span></div>
    </section>`).join("")}${missing.map(k => `<section class="sx-panel" style="${lit("amber")}" data-new-login="${esc(k.id)}">
      <header><h3>${esc(k.name)}</h3><span>Not set up yet</span></header>
      <p class="note" style="margin:0 0 10px">${esc(k.what)}</p>
      ${fields({})}
      <div class="row"><button data-act="add-login">Set it up</button><span class="msg"></span></div>
    </section>`).join("")}
  </div>`;
}

HOW_IT_WORKS.logins = () => [
  ["What it's for", [
    "The app's <b>Apparel</b> tab opens your company's store and types the username and password in, so nobody has to be told them.",
    `The store has to be set up here, and the tab switched on under ${cabGoto("features", "Features")}. With the tab off, nothing here is used.`,
    "The web page has no Apparel tab: it's in the phone apps only."]],
  ["Who can see the password", [
    "<b>Everyone at the company can.</b> The app has to read a password to type it, so anyone who works here could too.",
    "Use one that opens the store and nothing else, never one that's used anywhere else.",
    "Change it now and then, and when someone leaves on bad terms. Nobody at another company can read it."]],
  ["Changing it", [
    "Change it at the store first, then here, and press <b>Save</b>. Between the two, the tab opens but doesn't sign in.",
    "Phones use the new one the next time the tab is opened.",
    "The site has to start with https://. Leave the username empty if the store asks for a password alone.",
    "The note is for owners, such as who to call about the store. The app doesn't show it."]]
];

// The logins the app looks for by name (SharedLogin.swift).
const SHARED_LOGINS_KNOWN = [
  { id: "apparel", name: "Apparel store", what: "The app's Apparel tab opens this store and signs in with this password." },
];

$("admin").addEventListener("click", async (event) => {
  const button = event.target.closest('button[data-act="add-login"]');
  if (!button) return;
  const box = button.closest("[data-new-login]");
  const get = (f) => box.querySelector(`[data-l="${f}"]`).value.trim();
  const known = SHARED_LOGINS_KNOWN.find(k => k.id === box.dataset.newLogin);
  if (!/^https?:\/\//i.test(get("site_url"))) return speak(box, "The site has to start with https://", true);
  if (!get("password")) return speak(box, "A password is needed.", true);
  speak(box, "Saving…", false);
  const { data, error } = await db.from("shared_logins").insert({ id: known.id, name: known.name, site_url: get("site_url"),
    username: get("username") || null, password: get("password"), note: get("note") || null }).select();
  if (error) return speak(box, error.message, true);
  if (!data || !data.length) return speak(box, "Nothing was saved: only an owner can set these up.", true);
  sharedLogins.push(data[0]);
  renderLogins();
});

$("admin").addEventListener("click", async (event) => {
  const button = event.target.closest('button[data-act="save-login"]');
  if (!button) return;

  const box = button.closest("[data-login]");
  const get = (f) => box.querySelector(`[data-l="${f}"]`).value.trim();

  // The app refuses anything that isn't a web address rather than handing it to
  // Safari, so a bad one here would silently stop that screen working.
  const site = get("site_url");
  if (!/^https?:\/\//i.test(site)) {
    return speak(box, "The site has to start with https://", true);
  }
  if (!get("password")) return speak(box, "A password is needed.", true);

  speak(box, "Saving…", false);
  const { data, error } = await db.from("shared_logins").update({
    site_url: site,
    username: get("username") || null,
    password: get("password"),
    note: get("note") || null
  }).eq("id", box.dataset.login).select();

  if (error) return speak(box, error.message, true);
  if (!data || !data.length) {
    return speak(box, "Nothing changed: only an owner can edit these.", true);
  }

  Object.assign(sharedLogins.find(l => l.id === box.dataset.login), data[0]);
  const id = box.dataset.login;
  renderLogins();
  speak($("loginList").querySelector(`[data-login="${CSS.escape(id)}"]`), "Saved. Phones pick it up the next time that tab is opened.", false);
});
