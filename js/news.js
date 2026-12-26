// News
//
// Posts and links, pins, what's new since last read, and writing posts.

// ---------------------------------------------------------------- news
//
// The News page and the admin News tab (migration 0041). Owners post two kinds
// of story: a link to an article somewhere else, filled in by the link-preview
// function from the details the site publishes for sharing, or a post written
// here. Everyone signed in reads what's showing, and can pin stories to read
// later — the same pins the app shows.

let newsPosts = [], newsError = null;
let newsPins = new Map();          // post id -> when it was pinned
let newsImageUrls = {};            // uploaded picture path -> signed URL
let openNewsId = null;
let newsSeenThrough = undefined;   // ms; undefined until known (migration 0042)
let newsFresh = new Set();         // new when News was opened, marked NEW
let newsDraft = null;              // the story in the editor
let newsDirty = false;

// Stories from the last 12 months, every hidden one (they're still being
// written), and any you've pinned to read later, however old. Older stories
// are one button away.
const NEWS_RECENT_DAYS = 365;
let newsAll = false;
const newsNewestFirst = (a, b) => String(b.published_on).localeCompare(String(a.published_on))
  || String(b.created_at).localeCompare(String(a.created_at));

async function loadNews() {
  const [posts, pins, reader] = await Promise.all([
    allRows(() => {
      const read = db.from("news_posts").select("*");
      return (newsAll ? read : read.or(`is_published.eq.false,published_on.gte.${sinceDay(NEWS_RECENT_DAYS)}`))
        .order("published_on", { ascending: false }).order("created_at", { ascending: false }).order("id");
    }),
    db.from("news_pins").select("post_id, pinned_at"),
    db.from("news_readers").select("seen_through")
  ]);
  newsError = posts.error ? posts.error.message : null;
  newsPosts = posts.data || [];
  newsPins = new Map((pins.data || []).map(p => [p.post_id, p.pinned_at]));
  const pinnedOlder = [...newsPins.keys()].filter(id => !newsPosts.some(p => p.id === id));
  if (pinnedOlder.length && !posts.error) {
    const { data } = await db.from("news_posts").select("*").in("id", pinnedOlder);
    newsPosts = newsPosts.concat(data || []).sort(newsNewestFirst);
  }
  if (!reader.error) {
    const row = (reader.data || [])[0];
    if (row) {
      newsSeenThrough = Date.parse(row.seen_through);
    } else {
      // Nothing recorded yet: what's showing now is the starting point, so a
      // first look doesn't count every story as new.
      const newest = newestListed(newsLive());
      newsSeenThrough = newest ? Date.parse(newest) : Date.now();
      // A query builder only runs once it's awaited or then-ed.
      db.rpc("mark_news_seen", { through: newest || new Date().toISOString() }).then(() => {}, () => {});
    }
  }
  await signNewsImages();
}

// ---- new since last read ------------------------------------------------------------
//
// The same marker as the app's count on its News tab: opening News here clears
// it there too, and the other way round.

const newsIsNew = (p) => newsSeenThrough !== undefined && !!p.listed_at
  && Date.parse(p.listed_at) > newsSeenThrough;

const newsUnseenCount = () => newsLive().filter(newsIsNew).length;

function newestListed(list) {
  return list.map(p => p.listed_at).filter(Boolean)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null;
}

// News is on screen: new stories are marked NEW for this visit, and stop counting.
function markNewsSeen() {
  const fresh = newsLive().filter(newsIsNew);
  newsFresh = new Set(fresh.map(p => p.id));
  const newest = newestListed(fresh);
  if (!newest) return;
  newsSeenThrough = Date.parse(newest);
  // Sent exactly as the database wrote it, so nothing is lost to rounding.
  db.rpc("mark_news_seen", { through: newest }).then(() => {}, () => {});
  setTimeout(() => renderAppNav("news"));
}

// Uploaded pictures are in a private bucket, so an <img> needs a signed URL.
async function signNewsImages() {
  const paths = [...new Set(newsPosts.map(p => p.image_path).filter(p => p && !newsImageUrls[p]))];
  if (!paths.length) return;
  const { data } = await db.storage.from("news-images").createSignedUrls(paths, 3600);
  (data || []).forEach(item => { if (item.signedUrl) newsImageUrls[item.path] = item.signedUrl; });
}

const newsLive = () => newsPosts.filter(p => p.is_published);

function newsHost(url) {
  try { return new URL(url).hostname.replace(/^www\d?\./i, ""); } catch { return ""; }
}

const newsLink = (p) => p.kind === "link" && /^https?:\/\/\S+/i.test(p.url || "") ? p.url : null;

const newsSource = (p) => (p.source_name || "").trim()
  || (p.kind === "post" ? companyName() : newsHost(p.url) || "News");

// The uploaded picture, the article's own, or a plain tile with an icon. A
// picture that fails to load (a site that moved it) falls back to the tile.
function newsPicture(p, extra = "", override = null) {
  const src = override
    || (p.image_path ? newsImageUrls[p.image_path] : null)
    || (!p.image_path && /^https:\/\//i.test(p.image_url || "") ? p.image_url : null);
  const kind = p.kind === "post" ? "post" : "link";
  return `<span class="news-pic ${kind}${src ? "" : " stand-in"} ${extra}">${src
    ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer"
         data-stand-in>` : ""}${
    icon(kind === "post" ? "megaphone" : "news")}</span>`;
}

// The fallback, as a listener: the page's policy doesn't run onerror="" attributes.
// Errors from an image don't bubble, so it listens on the way down.
document.addEventListener("error", (event) => {
  const picture = event.target;
  if (picture instanceof HTMLImageElement && picture.hasAttribute("data-stand-in")) {
    picture.parentNode.classList.add("stand-in");
    picture.remove();
  }
}, true);

// A link opens the original in a new tab; a post opens here.
function newsOpen(p, inner, preview) {
  if (preview) return `<span class="news-open">${inner}</span>`;
  const link = newsLink(p);
  return link
    ? `<a class="news-open" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
    : `<button type="button" class="news-open" data-view="newspost" data-news="${esc(p.id)}">${inner}</button>`;
}

function newsPinButton(p, preview) {
  const on = !preview && newsPins.has(p.id);
  const label = on ? "Unpin" : "Pin to read later";
  return `<button type="button" class="news-pin${on ? " on" : ""}" title="${label}" aria-label="${label}"
    aria-pressed="${on}" ${preview ? "disabled" : `data-news-pin="${esc(p.id)}"`}>${icon(on ? "pinFilled" : "pin", 18)}</button>`;
}

function newsTag(p) {
  return `<span class="news-tag${p.kind === "post" ? " post" : ""}">${esc(newsSource(p))}</span>`;
}

function newsCard(p, { preview = false, pictureOverride = null } = {}) {
  const site = newsLink(p) ? newsHost(p.url) : "";
  return `<article class="news-card">
    ${newsOpen(p, `${newsPicture(p, "", pictureOverride)}
      <div class="news-text"><b>${esc(p.title || "Title")}</b>${p.summary ? `<span>${esc(p.summary)}</span>` : ""}</div>`,
      preview)}
    <div class="news-meta">${newsTag(p)}<span>${esc(newsDate(p.published_on))}</span>
      ${!preview && newsFresh.has(p.id) ? `<span class="news-new">New</span>` : ""}
      ${site ? `<span class="site">${esc(site)} &nearr;</span>` : ""}${newsPinButton(p, preview)}</div>
  </article>`;
}

function newsRow(p) {
  return `<div class="news-row">${newsOpen(p, `${newsPicture(p)}
    <span style="min-width:0"><b>${esc(p.title)}</b>
      <small>${esc(newsSource(p))} · ${esc(newsDate(p.published_on))}${newsLink(p) ? " &nearr;" : ""}</small></span>`,
    false)}${newsPinButton(p, false)}</div>`;
}

// Paragraphs at blank lines; web and email addresses as links. Escaped first,
// so nothing typed can become markup.
function newsParagraphs(text) {
  return String(text || "").replace(/\r\n/g, "\n").split(/\n[ \t]*\n/)
    .map(part => part.trim()).filter(Boolean)
    .map(part => `<p>${esc(part)
      .replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/gi,
        url => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`)
      .replace(/(^|[\s(])([\w.+-]+@[\w-]+(\.[\w-]+)+)/g,
        (_m, before, mail) => `${before}<a href="mailto:${mail}">${mail}</a>`)
      .replace(/\n/g, "<br>")}</p>`).join("");
}

// ---- reading ----------------------------------------------------------------------

function newsView() {
  markNewsSeen();
  return hero("News", "Stories picked by the training department. Pin one to read later — your pins are the same here and in the app.")
    + `<div id="newsPage">${newsPageInner()}</div>`;
}

function newsPageInner() {
  if (newsError) {
    return `<p class="error">${/does not exist|schema cache/i.test(newsError)
      ? "News isn't set up yet." : esc(newsError)}</p>`;
  }
  const live = newsLive();
  if (!live.length) {
    return `<div class="card" style="text-align:center;padding:34px 24px">
      <b style="font-size:18px;display:block;margin-bottom:4px">${newsAll ? "No news yet" : "No news lately"}</b>
      <span class="note">Stories the training department posts will show up here.</span></div>` + newsOlderHtml();
  }
  const pinned = live.filter(p => newsPins.has(p.id))
    .sort((a, b) => Date.parse(newsPins.get(b.id)) - Date.parse(newsPins.get(a.id)));
  const latest = live.filter(p => !newsPins.has(p.id));
  return (pinned.length
      ? `<div class="news-section">${icon("pinFilled", 14)} Pinned to read later</div>
         <div class="news-pinned">${pinned.map(newsRow).join("")}</div>`
      : "")
    + (latest.length
      ? (pinned.length ? `<div class="news-section">Latest</div>` : "")
        + `<div class="news-grid">${latest.map(p => newsCard(p)).join("")}</div>`
      : "")
    + newsOlderHtml();
}

function newsPostView() {
  const p = newsPosts.find(x => x.id === openNewsId && (x.is_published || isOwner()));
  if (!p) return `<p class="note">That story isn't available.</p>`;
  const link = newsLink(p);
  return `<article class="news-read" id="newsRead">
    ${p.image_path || p.image_url ? newsPicture(p) : ""}
    <div class="body">
      <div class="news-meta">${newsTag(p)}<span>${esc(newsDate(p.published_on))}</span>${newsPinButton(p, false)}</div>
      <h1>${esc(p.title)}</h1>
      ${p.summary ? `<p class="lede">${esc(p.summary)}</p>` : ""}
      ${newsParagraphs(p.body)}
      ${link ? `<p><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Read the full article &nearr;</a></p>` : ""}
    </div>
  </article>`;
}

const newsOlderHtml = () => newsAll ? ""
  : showOlderHtml("news", "Show older stories", "Stories from the last 12 months are shown.");

olderLoaders.news = async () => {
  newsAll = true;
  await loadNews();
  redrawNews();
  renderNewsAdmin();
};

// Whatever news is on screen, drawn again after a pin changes.
function redrawNews() {
  if ($("newsPage")) $("newsPage").innerHTML = newsPageInner();
  const read = $("newsRead");
  if (read) {
    const p = newsPosts.find(x => x.id === openNewsId);
    const old = read.querySelector("[data-news-pin]");
    if (p && old) old.outerHTML = newsPinButton(p, false);
  }
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-news-pin]");
  if (!button) return;
  event.preventDefault();
  const id = button.dataset.newsPin;
  const was = newsPins.get(id);
  if (was) newsPins.delete(id); else newsPins.set(id, new Date().toISOString());
  redrawNews();

  const { error } = was
    ? await db.from("news_pins").delete().eq("post_id", id)
    : await db.from("news_pins").upsert({ post_id: id }, { onConflict: "user_id,post_id", ignoreDuplicates: true });
  if (error) {
    if (was) newsPins.set(id, was); else newsPins.delete(id);
    redrawNews();
    alert(`That story couldn't be ${was ? "unpinned" : "pinned"}. ${error.message}`);
  }
});

// ---- admin ------------------------------------------------------------------------
//
// Admin → News in the cab look: the stories under their months, with a box at
// the top to share an article or write a post; a story opens on its own, the
// form beside a preview of its card.

// Whether the form is open; the story just saved, lit on the list; which
// stories are listed (a tile picks), and what's typed in Find.
let newsFormOpen = false, newsJust = null, newsFilter = "all", newsFind = "";

const NEWS_FILTERS = {
  all: () => true,
  showing: (p) => p.is_published,
  hidden: (p) => !p.is_published,
  recent: (p) => String(p.published_on) >= sinceDay(30)
};

function renderNewsAdmin() {
  const editor = $("newsEditor");
  if (!editor) return;
  const box = $("newsList");
  editor.classList.toggle("hidden", !newsFormOpen);
  $("newsBack").classList.toggle("hidden", !newsFormOpen);
  box.classList.toggle("hidden", newsFormOpen);
  if (newsFormOpen) return;

  if (newsError) {
    box.innerHTML = `<section class="sx-panel"><p class="error">${/does not exist|schema cache/i.test(newsError)
      ? "Run migration 0041_news.sql in the SQL editor, then reload this page." : esc(newsError)}</p></section>`;
    return;
  }

  // What's been typed survives a redraw.
  const typed = $("newsUrl") ? $("newsUrl").value : "";
  const showing = newsPosts.filter(p => p.is_published);
  const hidden = newsPosts.filter(p => !p.is_published);
  const recent = newsPosts.filter(NEWS_FILTERS.recent);
  const newest = showing.slice().sort(newsNewestFirst)[0];
  const day = (iso) => esc(new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }));

  box.innerHTML = `
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">App content · News</span>
        <h2>News at ${esc(companyName())}</h2>
        <p>The stories everyone at ${esc(companyName())} reads on News, in the app and on this page. Share an article from
          anywhere and its title, summary and picture fill themselves in, or write a post of your own.</p>
      </div>
    </section>
    <section class="sx-panel nw-start" style="${lit("slate")}">
      <header><h3>Add a story</h3></header>
      <div class="nw-ways">
        <div class="nw-way">
          <b>Share an article</b>
          <span class="note">Fendt, PTx, AGCO, a farm magazine, a video: paste its link.</span>
          <div class="row nw-paste">
            <input type="text" inputmode="url" id="newsUrl" autocomplete="off" aria-label="The article's link"
                   placeholder="https://…" value="${esc(typed)}">
            <button type="button" data-act="news-fetch">Fill in from the link</button>
          </div>
          <p class="msg" role="status"></p>
        </div>
        <div class="nw-way">
          <b>Write a post</b>
          <span class="note">Your own news, read on News in the app and on this page.</span>
          <button type="button" class="ghost" data-act="news-write">${icon("plus", 16)}Start writing</button>
        </div>
      </div>
    </section>
    <div class="sx-tiles" style="--n:4">
      ${cabTile("Showing", sxNum(showing.length), newest ? `Newest ${day(newest.published_on)}` : "Nothing showing",
        { colour: "green", data: `data-news-filter="showing"`, on: newsFilter === "showing" })}
      ${cabTile("Hidden", sxNum(hidden.length), "Only owners see them",
        { colour: "amber", data: `data-news-filter="hidden"`, on: newsFilter === "hidden", hot: hidden.length > 0 })}
      ${cabTile("Last 30 days", sxNum(recent.length), recent.length === 1 ? "Story" : "Stories",
        { colour: "slate", data: `data-news-filter="recent"`, on: newsFilter === "recent" })}
      ${cabTile("Every story", sxNum(newsPosts.length), newsAll ? "Ever posted" : "In the last 12 months",
        { colour: "steel", data: `data-news-filter="all"`, on: newsFilter === "all" })}
    </div>
    <section class="sx-panel" style="${lit(newsFilter === "hidden" ? "amber" : newsFilter === "showing" ? "green" : "slate")}">
      <header><h3>${{ all: "Stories", showing: "Showing", hidden: "Hidden", recent: "Last 30 days" }[newsFilter]}</h3>
        <span id="newsShownCount"></span>
        <input type="search" class="cab-search" id="newsFind" placeholder="Find a story" aria-label="Find a story"
               value="${esc(newsFind)}" autocomplete="off"></header>
      <div class="row cs-flash"><span class="msg" id="newsListMsg" role="status"></span></div>
      <div id="newsStories"></div>
      ${newsOlderHtml()}
    </section>`;
  drawNewsStories();
}

// The stories under their months, narrowed by the tile picked and what's typed.
function drawNewsStories() {
  const box = $("newsStories");
  if (!box) return;
  const words = newsFind.toLowerCase().split(/\s+/).filter(Boolean);
  const list = newsPosts.filter(NEWS_FILTERS[newsFilter])
    .filter(p => words.every(w => [p.title, p.summary, newsSource(p), p.url].join(" ").toLowerCase().includes(w)))
    .sort(newsNewestFirst);
  $("newsShownCount").textContent = list.length;
  if (!list.length) {
    box.innerHTML = `<p class="sx-empty">${words.length ? "No story matches that."
      : newsFilter === "hidden" ? "Nothing hidden: every story is showing."
      : newsFilter === "showing" ? "Nothing is showing yet."
      : newsFilter === "recent" ? "Nothing added in the last 30 days."
      : "No stories yet. Paste a link above to share the first one."}</p>`;
    return;
  }
  const months = [];
  list.forEach(p => {
    const label = new Date(p.published_on + "T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" });
    if (!months.length || months[months.length - 1].label !== label) months.push({ label, stories: [] });
    months[months.length - 1].stories.push(p);
  });
  box.innerHTML = months.map(m => `<h4 class="cs-month">${esc(m.label)}</h4>
    <div class="cs-list">${m.stories.map(newsAdminRowHtml).join("")}</div>`).join("");
}

function newsAdminRowHtml(p) {
  const link = newsLink(p);
  return `<div class="cs-class nw-story${p.is_published ? "" : " cs-draft"}${p.id === newsJust ? " cs-just" : ""}" data-news-row="${esc(p.id)}">
      ${newsPicture(p, "nw-thumb")}
      <div class="cs-main">
        <div class="cs-head"><b class="cs-title">${esc(p.title)}</b>
          <span class="cab-tag${p.kind === "post" ? " nw-tag-post" : ""}">${p.kind === "post" ? "Post" : "Article"}</span>
          ${p.is_published ? "" : `<span class="cab-tag cs-tag-draft">Hidden</span>`}</div>
        <div class="cs-when">${esc(newsSource(p))} · ${esc(newsDate(p.published_on))}${link
          ? ` · <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(newsHost(link))} &nearr;</a>` : ""}</div>
        ${p.summary ? `<div class="cs-where-line nw-summary">${esc(p.summary)}</div>` : ""}
      </div>
      <div class="cs-actions">
        <button type="button" class="pdf" data-act="news-edit">Edit</button>
        <button type="button" class="pdf" data-act="news-toggle">${p.is_published ? "Hide" : "Show"}</button>
        <button type="button" class="pdf" data-act="news-delete">Delete</button>
      </div>
    </div>`;
}

function newsUuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c =>
    (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
}

// Says something at the top of the form, or beside its buttons.
const newsSayTop = (text, bad) => speak($("newsFormTop"), text, bad);
const newsSay = (text, bad) => speak($("newsSaveRow"), text, bad);

function openNewsEditor(story) {
  const editor = $("newsEditor");
  if (newsDraft && newsDraft.fileUrl) URL.revokeObjectURL(newsDraft.fileUrl);
  newsDraft = {
    id: story.id || null, kind: story.kind,
    url: story.url || "", title: story.title || "", summary: story.summary || "", body: story.body || "",
    source_name: story.source_name ?? "", published_on: story.published_on || todayISO(),
    is_published: story.is_published !== false,
    image_url: story.image_url || null, image_path: story.image_path || null,
    savedImagePath: story.id ? story.image_path || null : null,
    file: null, fileUrl: null
  };
  const set = (f, v) => { editor.querySelector(`[data-n="${f}"]`).value = v ?? ""; };
  ["url", "title", "summary", "body", "source_name", "published_on"].forEach(f => set(f, newsDraft[f]));
  editor.querySelectorAll('[data-n="is_published"]').forEach(r => {
    r.checked = r.value === (newsDraft.is_published ? "yes" : "no");
  });
  editor.querySelectorAll("[data-news-kind]").forEach(el =>
    el.classList.toggle("hidden", el.dataset.newsKind !== newsDraft.kind));
  const post = story.kind === "post";
  $("newsEditorTitle").textContent = story.id ? (post ? "Edit the post" : "Edit the article")
    : (post ? "Write a post" : "Share an article");
  $("newsEditorSub").textContent = story.id
    ? `${story.is_published ? "Showing" : "Hidden"} · ${newsDate(story.published_on)}`
    : "On News, in the app and on this page";
  editor.querySelector('[data-act="news-delete"]').classList.toggle("hidden", !story.id);
  $("newsPictureFile").value = "";
  newsDirty = false;
  newsSayTop("", false);
  newsSay("", false);
  drawNewsPreview();
  newsFormOpen = true;
  renderNewsAdmin();
  window.scrollTo(0, 0);
}

function closeNewsEditor() {
  if (newsDraft && newsDraft.fileUrl) URL.revokeObjectURL(newsDraft.fileUrl);
  newsDraft = null;
  newsDirty = false;
  newsFormOpen = false;
  renderNewsAdmin();
  window.scrollTo(0, 0);
}

// The fields typed so far, over what the editor opened with.
function readNewsEditor() {
  const editor = $("newsEditor");
  const get = (f) => editor.querySelector(`[data-n="${f}"]`).value;
  const shown = editor.querySelector('[data-n="is_published"]:checked');
  Object.assign(newsDraft, {
    url: get("url").trim(), title: get("title").trim(), summary: get("summary").trim(),
    body: get("body").replace(/\s+$/, ""), source_name: get("source_name").trim(),
    published_on: get("published_on") || todayISO(), is_published: !shown || shown.value === "yes"
  });
  return newsDraft;
}

function drawNewsPreview() {
  const d = readNewsEditor();
  $("newsSaveBtn").textContent = d.is_published ? (d.id ? "Save" : "Publish") : "Save hidden";
  $("newsPictureNote").textContent = d.file ? "A new picture, uploaded when you save."
    : d.image_path ? "Uploaded. Drop or choose another to change it."
    : d.image_url ? "From the article's page. Drop or choose one to use a different picture."
    : `None: a plain ${d.kind === "post" ? "red" : "blue"} tile shows instead. Wide pictures work best.`;
  $("newsDrop").querySelector('[data-act="news-no-picture"]').disabled = !(d.file || d.image_path || d.image_url);
  $("newsPreview").innerHTML = newsCard(d, { preview: true, pictureOverride: d.fileUrl });
}

$("newsEditor").addEventListener("input", (event) => {
  if (!event.target.matches("[data-n]")) return;
  newsDirty = true;
  drawNewsPreview();
});

// Enter in the link box fills in, as the button does; typing in Find narrows
// the list as it goes.
$("admin").addEventListener("keydown", (event) => {
  if (event.target.id === "newsUrl" && event.key === "Enter") { event.preventDefault(); fetchNewsLink(); }
  if (event.target.id === "newsFieldUrl" && event.key === "Enter") { event.preventDefault(); refetchNewsLink(); }
});
$("admin").addEventListener("input", (event) => {
  if (event.target.id !== "newsFind") return;
  newsFind = event.target.value;
  drawNewsStories();
});

// Shrunk in the browser to 1600 pixels on the long side, so a phone photo
// uploads quickly and loads quickly on a phone.
async function shrinkNewsPicture(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
}

async function takeNewsPicture(file) {
  if (!file || !newsDraft) return;
  if (!/^image\//.test(file.type)) return newsSay("That isn't a picture. Use a JPEG or PNG.", true);
  try {
    const blob = await shrinkNewsPicture(file);
    if (!blob) throw new Error("no picture");
    if (newsDraft.fileUrl) URL.revokeObjectURL(newsDraft.fileUrl);
    newsDraft.file = blob;
    newsDraft.fileUrl = URL.createObjectURL(blob);
    newsDirty = true;
    newsSay("", false);
    drawNewsPreview();
  } catch {
    newsSay("That picture couldn't be opened. Use a JPEG or PNG.", true);
  }
}

$("newsPictureFile").addEventListener("change", (event) => takeNewsPicture(event.target.files[0]));

// A picture dragged onto the box.
const newsDrop = $("newsDrop");
["dragenter", "dragover"].forEach(type => newsDrop.addEventListener(type, (event) => {
  event.preventDefault();
  newsDrop.classList.add("over");
}));
["dragleave", "drop"].forEach(type => newsDrop.addEventListener(type, (event) => {
  if (type === "dragleave" && newsDrop.contains(event.relatedTarget)) return;
  newsDrop.classList.remove("over");
}));
newsDrop.addEventListener("drop", (event) => {
  event.preventDefault();
  takeNewsPicture(event.dataTransfer && event.dataTransfer.files[0]);
});

const NEWS_ADDRESS = /^https?:\/\/[^\s/]+\.[^\s]+/i;

// What the link-preview function reads from an article's page.
async function readNewsLink(url) {
  try {
    const { data, error } = await db.functions.invoke("link-preview", { body: { url } });
    if (error) {
      let message = error.message || "";
      try {
        const body = await error.context.json();
        if (body && body.error) message = body.error;
      } catch { /* no body to read */ }
      return { preview: {}, problem: /failed to send|fetch|404|not found/i.test(message)
        ? "The link reader isn't switched on yet." : message };
    }
    if (data && data.error) return { preview: {}, problem: data.error };
    return { preview: data || {}, problem: null };
  } catch {
    return { preview: {}, problem: "The page couldn't be read." };
  }
}

async function fetchNewsLink() {
  const box = document.querySelector("#newsList .nw-start");
  const url = ($("newsUrl") ? $("newsUrl").value : "").trim();
  if (!NEWS_ADDRESS.test(url)) {
    return speak(box, "Paste the article's full web address: it starts with https://", true);
  }
  const same = newsPosts.find(p => p.url && p.url.replace(/[#?].*$/, "").replace(/\/$/, "")
    === url.replace(/[#?].*$/, "").replace(/\/$/, ""));

  const fetchButton = box.querySelector('[data-act="news-fetch"]');
  fetchButton.disabled = true;
  speak(box, "Reading the page…", false);
  const { preview, problem } = await readNewsLink(url);
  fetchButton.disabled = false;
  speak(box, "", false);

  // A site posted from before keeps the name it was given then.
  const host = newsHost(preview.url || url);
  const earlier = newsPosts.find(p => p.kind === "link" && p.source_name && newsHost(p.url) === host);

  $("newsUrl").value = "";
  openNewsEditor({
    kind: "link", url: preview.url || url,
    title: preview.title || "", summary: preview.summary || "",
    source_name: earlier ? earlier.source_name : preview.source_name || host,
    published_on: preview.published_on || todayISO(),
    image_url: preview.image_url || null
  });
  newsDirty = true;

  if (problem) newsSayTop(`${problem} Fill in the title and summary by hand.`, true);
  else if (same) newsSayTop(`Heads up: this link was already posted on ${newsDate(same.published_on)} as "${same.title}".`, true);
  else newsSayTop(`Filled in from ${host}. Check it over, change anything you like, then publish.`, false);
  $("newsFieldTitle").focus();
}

// The link changed, or the page did: read it again into the story.
async function refetchNewsLink() {
  const d = readNewsEditor();
  if (!NEWS_ADDRESS.test(d.url)) return newsSayTop("The link needs to be a full web address, starting with https://", true);
  const button = $("newsEditor").querySelector('[data-act="news-refetch"]');
  button.disabled = true;
  newsSayTop("Reading the page…", false);
  const { preview, problem } = await readNewsLink(d.url);
  button.disabled = false;
  if (problem) return newsSayTop(`${problem} The story is as it was.`, true);
  const editor = $("newsEditor");
  const set = (f, v) => { if (v) editor.querySelector(`[data-n="${f}"]`).value = v; };
  set("url", preview.url);
  set("title", preview.title);
  set("summary", preview.summary);
  if (preview.image_url && !newsDraft.file) Object.assign(newsDraft, { image_url: preview.image_url, image_path: null });
  newsDirty = true;
  drawNewsPreview();
  newsSayTop(`Filled in again from ${newsHost(preview.url || d.url)}.`, false);
}

// Back on the list, the story lit and a line about what happened.
async function backToNewsList(id, said) {
  await loadNews();
  newsJust = id;
  if (newsFormOpen) closeNewsEditor(); else renderNewsAdmin();
  newsJust = null;
  if (said && $("newsListMsg")) speak($("newsListMsg").parentElement, said, false);
  const row = id && document.querySelector(`#newsList [data-news-row="${id}"]`);
  if (row) row.scrollIntoView({ block: "center" });
}

async function saveNews() {
  const d = readNewsEditor();
  if (d.kind === "link" && !NEWS_ADDRESS.test(d.url)) {
    return newsSay("The link needs to be a full web address, starting with https://", true);
  }
  if (!d.title) { $("newsFieldTitle").focus(); return newsSay("The story needs a title.", true); }
  if (d.kind === "post" && !d.body.trim()) { $("newsFieldBody").focus(); return newsSay("Write the post before publishing it.", true); }

  const button = $("newsSaveBtn");
  button.disabled = true;
  newsSay("Saving…", false);
  const id = d.id || newsUuid();

  let uploaded = null;
  if (d.file) {
    uploaded = `${id}/${Date.now()}.jpg`;
    const { error } = await db.storage.from("news-images")
      .upload(uploaded, d.file, { contentType: "image/jpeg", upsert: false });
    if (error) {
      button.disabled = false;
      return newsSay(`The picture didn't upload. ${error.message}`, true);
    }
  }

  const row = {
    kind: d.kind, title: d.title, summary: d.summary,
    body: d.kind === "post" ? d.body : "",
    url: d.kind === "link" ? d.url : null,
    source_name: d.source_name || (d.kind === "post" ? companyName() : newsHost(d.url)),
    published_on: d.published_on, is_published: d.is_published,
    image_url: uploaded ? null : d.image_url,
    image_path: uploaded || d.image_path
  };
  const { data, error } = d.id
    ? await db.from("news_posts").update(row).eq("id", id).select()
    : await db.from("news_posts").insert({ id, ...row }).select();
  button.disabled = false;

  if (error || !data || !data.length) {
    if (uploaded) await db.storage.from("news-images").remove([uploaded]);
    return newsSay(error ? error.message : "Nothing saved: only an owner can post news.", true);
  }

  // The picture this one replaced or took away.
  if (d.savedImagePath && d.savedImagePath !== row.image_path) {
    await db.storage.from("news-images").remove([d.savedImagePath]);
  }

  // Listed where it can be seen.
  if (!NEWS_FILTERS[newsFilter](row)) newsFilter = "all";
  newsFind = "";
  await backToNewsList(id, row.is_published
    ? `${d.id ? "Saved" : "Published"}: "${row.title}". Phones show it the next time News is opened.`
    : `Saved "${row.title}", hidden: it isn't showing anywhere yet.`);
}

async function deleteNews(story) {
  if (!story || !confirm(`Delete "${story.title}"? It comes off the app and this page, and out of everyone's pins.`)) return;
  const say = (text) => newsFormOpen ? newsSay(text, true) : alert(text);
  const { data, error } = await db.from("news_posts").delete().eq("id", story.id).select();
  if (error) return say(error.message);
  if (!data || !data.length) return say("Nothing deleted: only an owner can remove news.");
  if (story.image_path) await db.storage.from("news-images").remove([story.image_path]);
  await backToNewsList(null, `Deleted "${story.title}".`);
}

// Show or Hide, straight from the list.
async function toggleNews(story) {
  const { data, error } = await db.from("news_posts").update({ is_published: !story.is_published }).eq("id", story.id).select();
  if (error || !data || !data.length) {
    return alert(error ? error.message : "Nothing changed: only an owner can show or hide news.");
  }
  if (!NEWS_FILTERS[newsFilter](data[0])) newsFilter = "all";
  await backToNewsList(story.id, story.is_published
    ? `"${story.title}" is hidden. Nobody else sees it now; nothing was deleted.`
    : `"${story.title}" is showing, on News in the app and on this page.`);
}

$("admin").addEventListener("click", async (event) => {
  const tile = event.target.closest("[data-news-filter]");
  if (tile) {
    newsFilter = newsFilter === tile.dataset.newsFilter ? "all" : tile.dataset.newsFilter;
    return renderNewsAdmin();
  }
  const button = event.target.closest("button[data-act]");
  if (!button || !button.dataset.act.startsWith("news-")) return;
  const act = button.dataset.act;
  const row = button.closest("[data-news-row]");
  const story = row ? newsPosts.find(p => p.id === row.dataset.newsRow) : null;

  if (act === "news-fetch") return fetchNewsLink();
  if (act === "news-refetch") return refetchNewsLink();
  if (act === "news-write") return openNewsEditor({ kind: "post", source_name: companyName() });
  if (act === "news-edit") return story && openNewsEditor(story);
  if (act === "news-toggle") return story && toggleNews(story);
  if (act === "news-pick") return $("newsPictureFile").click();

  if (act === "news-no-picture") {
    if (!newsDraft) return;
    if (newsDraft.fileUrl) URL.revokeObjectURL(newsDraft.fileUrl);
    Object.assign(newsDraft, { file: null, fileUrl: null, image_url: null, image_path: null });
    $("newsPictureFile").value = "";
    newsDirty = true;
    return drawNewsPreview();
  }

  if (act === "news-cancel") {
    if (newsDirty && !confirm("Throw away the changes to this story?")) return;
    return closeNewsEditor();
  }

  if (act === "news-delete") {
    return deleteNews(story || (newsDraft && newsPosts.find(p => p.id === newsDraft.id)));
  }

  if (act === "news-save") return saveNews();
});

HOW_IT_WORKS.news = () => [
  ["Two kinds of story", [
    "<b>An article</b>: paste its link and the title, summary and picture are read from the page. Change any of them first. Clicking the story opens the article on its own site.",
    "<b>A post</b>: written here and read here and in the app. Leave a blank line between paragraphs, and web addresses turn into links by themselves."]],
  ["Hidden stories", [
    "They're faded here and nobody else sees them. <b>Show</b> puts one on News, marked new. <b>Hide</b> takes one off and keeps it.",
    "Make one hidden first if you want someone to read it over before everyone does."]],
  ["On phones", [
    "A new story shows the next time News is opened, with a count on News until it's read.",
    "Anyone can pin a story to read later. Pins are their own, and nobody sees anyone else's."]],
  ["Changing and deleting", [
    "Edit one at any time, and everyone sees the change the next time they open News.",
    "Delete is for good, and takes the story out of everyone's pins too. Hide is usually enough."]],
  ["The list", [
    "Stories from the last 12 months, and every hidden one, are under their months. <b>Show older stories</b> brings back the rest."]]
];
