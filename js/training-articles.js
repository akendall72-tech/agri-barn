// Training articles
//
// The Training Center's written pages, and writing them.

// ---------------------------------------------------------------- training articles
//
// The Training Center's articles (migration 0036). Each is stored as HTML and
// laid out by articles/article-styles.css — the same stylesheet the app ships —
// so what's edited here looks the way phones show it.
//
// An article is always shown inside a sandboxed frame that can't run scripts,
// and what's saved is cleaned to a list of allowed tags first, so a page can
// only ever be text and layout, wherever it's shown.

let trainingArticles = [];
let articlesError = null;
let openArticleId = null;
let editingArticleId = null;      // null while writing a new one
let articleHtmlMode = false;
let articleDirty = false;

async function loadArticles() {
  const [{ data, error }] = await Promise.all([
    db.from("training_articles").select("*").order("sort_order"),
    loadArticleStyles()
  ]);
  articlesError = error ? error.message : null;
  trainingArticles = data || [];
}

// The article stylesheet's text, put inside each article page the way the app
// does it, rather than linked. Linked, the frame had to load it itself, and on
// some browsers it never arrived: the article showed as bare text with its
// icons blown up to fill the page. Read here, by the page, the frame needs
// nothing from the network at all. If this read fails, the link is the
// fallback.
let articleCss = "";
async function loadArticleStyles() {
  if (articleCss) return;
  try {
    const response = await fetch("articles/article-styles.css");
    if (response.ok) articleCss = (await response.text()).replace(/<\/style/gi, "<\\/style");
  } catch { /* the link below stands in */ }
}

const ARTICLE_TAGS = new Set(["p", "h2", "h3", "h4", "ul", "ol", "li", "strong", "b", "em", "i",
  "u", "a", "br", "hr", "div", "span", "section", "article", "blockquote", "small", "sup", "sub",
  "table", "thead", "tbody", "tr", "th", "td", "details", "summary", "img",
  "svg", "path", "circle", "rect", "line", "polyline", "polygon", "g"]);
// Removed with everything inside them, rather than just unwrapped.
const ARTICLE_DROP = new Set(["script", "style", "iframe", "object", "embed", "link", "meta",
  "base", "form", "input", "button", "textarea", "select", "template", "noscript", "frame",
  "frameset", "audio", "video", "canvas", "math", "foreignobject"]);
const ARTICLE_ATTRS = new Set(["class", "href", "title", "aria-label", "colspan", "rowspan",
  "style", "open", "src", "alt", "width", "height", "viewbox", "fill", "stroke", "stroke-width",
  "stroke-linecap", "stroke-linejoin", "d", "cx", "cy", "r", "x", "y", "x1", "y1", "x2", "y2",
  "rx", "ry", "points", "transform"]);

// Keeps only the tags and attributes an article needs. Parsed with DOMParser,
// which never runs scripts or loads images, so nothing in the text can act
// while it's being checked.
function cleanArticleHtml(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const walk = (node) => {
    [...node.childNodes].forEach(child => {
      if (child.nodeType === Node.COMMENT_NODE) return child.remove();
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const tag = child.localName.toLowerCase();
      if (ARTICLE_DROP.has(tag)) return child.remove();
      walk(child);
      if (!ARTICLE_TAGS.has(tag)) return child.replaceWith(...child.childNodes);
      [...child.attributes].forEach(attr => {
        const name = attr.name.toLowerCase();
        const value = attr.value.trim();
        const ok = ARTICLE_ATTRS.has(name)
          && !(name === "href" && !/^(https?:|mailto:|tel:|#)/i.test(value))
          && !(name === "src" && !/^(https:|data:image\/(png|jpe?g|gif|webp);base64,)/i.test(value))
          && !(name === "style" && /url\s*\(|expression|javascript:|@import|behavior/i.test(value));
        if (!ok) child.removeAttribute(attr.name);
      });
      if (tag === "img" && !child.hasAttribute("src")) return child.remove();
      if (tag === "a" && child.hasAttribute("href")) {
        child.setAttribute("target", "_blank");
        child.setAttribute("rel", "noopener noreferrer");
      }
    });
  };
  walk(doc.body);
  return doc.body.innerHTML.trim();
}

// The page shown in a frame: the stylesheet, the title block and the article.
// editable puts the article (not the title block) into editing mode.
function articleDocument(article, { editable = false } = {}) {
  const green = article.accent === "green";
  const heroBlock = `<article class="article-hero">
  <span class="kicker${green ? " green" : ""}">${esc(article.kicker)}</span>
  <h1>${esc(article.title)}</h1>
  <div class="byline"><span class="avatar"${green ? ' style="background:var(--green-dark)"' : ""}>AS</span>
    <span>${esc(companyName())} Training Department</span></div>
</article>`;
  const body = cleanArticleHtml(article.body || "");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self' 'unsafe-inline'; img-src https: data:">
${articleCss ? `<style>${articleCss}</style>` : `<link rel="stylesheet" href="articles/article-styles.css">`}
<style>body{padding-bottom:28px} :where(svg:not([width])){width:24px;height:24px}
main[contenteditable]{outline:none;min-height:240px}
main[contenteditable]:empty::before{content:"Start typing the article…";color:#aaa}</style>
</head><body>
${editable ? `<div class="container">${heroBlock}</div>
<main class="container" contenteditable="true">${body}</main>`
  : `<main class="container">${heroBlock}
${body}</main>`}
</body></html>`;
}

// ---- reading (the Training Center on this page) -----------------------------------

function articleCards() {
  const live = trainingArticles.filter(a => a.is_active);
  if (!live.length) return "";
  return `<div class="section-title" style="margin-top:22px">Read up</div>` + linkGrid(live.map(a => `
    <button type="button" class="link-card article-card" data-view="article" data-article="${esc(a.id)}"
            style="width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer">
      <span class="well ${a.accent === "green" ? "green" : "red"}">${icon("doc")}</span>
      <span><span class="kick${a.accent === "green" ? " green" : ""}">${esc(a.kicker)}</span>
        <b>${esc(a.title)}</b>
        ${a.summary ? `<span>${esc(a.summary)}</span>` : ""}
        <span class="go">Read the article &rarr;</span></span>
    </button>`).join(""));
}

function articleView() {
  const article = trainingArticles.find(a => a.id === openArticleId);
  if (!article) return `<p class="note">That article isn't available.</p>`;
  setTimeout(() => {
    const frame = $("articleReadFrame");
    if (!frame) return;
    frame.onload = () => fitArticleFrame(frame);
    frame.srcdoc = articleDocument(article);
  });
  return hero(pageTitle("article"))
    + `<iframe id="articleReadFrame" class="article-frame" title="${esc(article.title)}"
    sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>`;
}

// A reading frame is as tall as its page, so the page scrolls rather than the
// frame. Measured from the body: a decorative shape in the stylesheet is sized
// from the frame's height, so the whole document grows as the frame does.
//
// Measured again whenever the article changes size, not once: opening one of
// the Syllabus's sections, or a picture arriving late, made the article taller
// than its frame, and with the frame's own scrolling off, the bottom of it was
// cut off with no way to reach it.
function fitArticleFrame(frame) {
  const doc = frame.contentDocument;
  if (!doc || !doc.body) return;
  const fit = () => {
    doc.documentElement.style.overflow = "hidden";
    frame.style.height = doc.body.scrollHeight + 2 + "px";
  };
  fit();
  if (frame.articleWatch) frame.articleWatch.disconnect();
  frame.articleWatch = new ResizeObserver(fit);
  frame.articleWatch.observe(doc.body);
  // A section opening is also caught straight away, without waiting for the
  // next redraw. The page is the same one each time, so this is added once.
  if (!doc.articleToggleWatched) {
    doc.articleToggleWatched = true;
    doc.addEventListener("toggle", fit, true);
  }
}

window.addEventListener("resize", () => {
  const frame = $("articleReadFrame");
  if (frame) fitArticleFrame(frame);
});

// ---- admin ------------------------------------------------------------------------

function renderArticlesAdmin() {
  // The mission, unless it's being typed in.
  const mission = $("tcMission");
  if (mission && document.activeElement !== mission && !mission.dataset.dirty) mission.value = company.training_mission || "";
  const list = $("articleList");
  if (!list) return;
  if (articlesError) {
    list.innerHTML = `<p class="error">${/does not exist|schema cache/i.test(articlesError)
      ? "Run migration 0036_training_articles.sql in the SQL editor, then reload this page."
      : esc(articlesError)}</p>`;
    return;
  }
  const showing = trainingArticles.filter(a => a.is_active).length;
  $("articleCount").textContent = trainingArticles.length ? `${showing} showing${trainingArticles.length > showing ? `, ${trainingArticles.length - showing} hidden` : ""}` : "";
  list.innerHTML = trainingArticles.length ? `<div class="lc-scroll grows"><table class="lc-table cab-list">
    <thead><tr><th>#</th><th>Article</th><th>Showing</th><th>Changed</th><th></th></tr></thead>
    <tbody>${trainingArticles.map((a, n) => `<tr class="${a.is_active ? "" : "off"}" data-article-row="${esc(a.id)}">
      <td>${n + 1}</td>
      <td><b>${esc(a.title)}</b><small>${esc([a.kicker, a.summary].filter(Boolean).join(" · "))}</small></td>
      <td>${a.is_active ? `<span class="badge b-current">Showing</span>` : `<span class="badge">Hidden</span>`}</td>
      <td class="when">${a.updated_at ? esc(new Date(a.updated_at).toLocaleDateString()) : ""}</td>
      <td class="pl-do"><span class="cab-actions">${cabArrows("data-ar-move", a.title, n === 0, n === trainingArticles.length - 1)}
        <button type="button" class="pdf" data-act="edit-article">Edit</button></span></td>
    </tr>`).join("")}</tbody></table></div><p class="msg" id="articleMsg" role="status"></p>` : `<p class="sx-empty">No articles yet.</p>`;
}

$("admin").addEventListener("click", async (event) => {
  const move = event.target.closest("[data-ar-move]");
  if (!move) return;
  const error = await moveInOrder("training_articles", trainingArticles, move.closest("[data-article-row]").dataset.articleRow, move.dataset.arMove);
  if (!error) await loadArticles();
  renderArticlesAdmin();
  if (error) speak($("articleList"), error.message, true);
});

function articleEditorFields() {
  const editor = $("articleEditor");
  const get = (f) => editor.querySelector(`[data-a="${f}"]`).value.trim();
  return {
    kicker: get("kicker"), title: get("title"), summary: get("summary"),
    accent: get("accent") === "green" ? "green" : "red",
    is_active: get("is_active") === "yes"
  };
}

function articleEditorBody() {
  if (articleHtmlMode) return $("articleHtml").value;
  const doc = $("articleEditorFrame").contentDocument;
  const main = doc && doc.querySelector("main");
  return main ? main.innerHTML : "";
}

// Draws the frame again from the fields and the body, keeping edits.
function loadArticleEditorFrame(body) {
  const frame = $("articleEditorFrame");
  frame.onload = () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    try { doc.execCommand("defaultParagraphSeparator", false, "p"); } catch { /* older browsers */ }
    doc.addEventListener("input", () => { articleDirty = true; });
    // Links in the editor are for editing, not following.
    doc.addEventListener("click", (e) => { if (e.target.closest("a")) e.preventDefault(); });
  };
  frame.srcdoc = articleDocument({ ...articleEditorFields(), body }, { editable: true });
}

function openArticleEditor(article) {
  const editor = $("articleEditor");
  const set = (f, v) => { editor.querySelector(`[data-a="${f}"]`).value = v ?? ""; };
  editingArticleId = article ? article.id : null;
  set("kicker", article ? article.kicker : "");
  set("title", article ? article.title : "");
  set("summary", article ? article.summary : "");
  set("accent", article ? article.accent : "red");
  set("is_active", !article || article.is_active ? "yes" : "no");

  setArticleHtmlMode(false);
  loadArticleEditorFrame(article ? article.body : "<div class=\"prose\">\n  <p></p>\n</div>");
  articleDirty = false;

  $("articleEditorTitle").textContent = article ? "Edit article" : "New article";
  editor.querySelector('[data-act="delete-article"]').classList.toggle("hidden", !article);
  editor.classList.remove("hidden");
  speak(editor, "", false);
  editor.scrollIntoView({ behavior: "smooth", block: "start" });
}

function setArticleHtmlMode(on) {
  const frame = $("articleEditorFrame");
  const area = $("articleHtml");
  if (on && !articleHtmlMode) {
    area.value = prettyArticleHtml(cleanArticleHtml(articleEditorBody()));
  } else if (!on && articleHtmlMode) {
    loadArticleEditorFrame(area.value);
  }
  articleHtmlMode = on;
  frame.classList.toggle("hidden", on);
  area.classList.toggle("hidden", !on);
  $("articleHtmlToggle").textContent = on ? "Back to the page" : "HTML";
  document.querySelectorAll("#articleTools [data-fmt]").forEach(b => {
    if (b.dataset.fmt !== "html") b.disabled = on;
  });
}

// Puts block tags on their own lines so the code is readable to edit.
function prettyArticleHtml(html) {
  return html.replace(/\s*(<\/?(div|section|article|ul|ol|li|h2|h3|h4|p|details|summary|table|tr|thead|tbody)\b[^>]*>)/gi, "\n$1")
    .replace(/\n{2,}/g, "\n").trim();
}

function articleSlug(title) {
  const base = slugify(title, "-") || "article";
  let id = /^[a-z0-9]/.test(base) ? base : "a-" + base;
  for (let n = 2; trainingArticles.some(a => a.id === id); n++) id = `${base}-${n}`;
  return id;
}

$("articleTools").addEventListener("click", (event) => {
  const button = event.target.closest("[data-fmt]");
  if (!button) return;
  const fmt = button.dataset.fmt;
  if (fmt === "html") return setArticleHtmlMode(!articleHtmlMode);

  const frame = $("articleEditorFrame");
  const doc = frame.contentDocument;
  if (!doc) return;
  frame.contentWindow.focus();

  if (["h2", "h3", "p"].includes(fmt)) {
    doc.execCommand("formatBlock", false, `<${fmt}>`);
  } else if (fmt === "link") {
    const url = window.prompt("Link to (a web address, email or phone number):", "https://");
    if (!url) return;
    const href = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(url.trim()) ? "mailto:" + url.trim()
      : /^\+?[\d\s().-]{7,}$/.test(url.trim()) ? "tel:" + url.replace(/[^\d+]/g, "") : url.trim();
    if (!/^(https?:\/\/|mailto:|tel:)/i.test(href)) return alert("That link needs to start with https://");
    doc.execCommand("createLink", false, href);
  } else {
    doc.execCommand(fmt, false, null);
  }
  articleDirty = true;
});

// The title block in the editor follows the fields as they're typed.
$("articleEditor").addEventListener("input", (event) => {
  if (!event.target.matches("[data-a]")) return;
  articleDirty = true;
  if (articleHtmlMode) return;
  const doc = $("articleEditorFrame").contentDocument;
  const hero = doc && doc.querySelector(".article-hero");
  if (!hero) return;
  const f = articleEditorFields();
  hero.querySelector(".kicker").textContent = f.kicker;
  hero.querySelector(".kicker").classList.toggle("green", f.accent === "green");
  hero.querySelector("h1").textContent = f.title;
  hero.querySelector(".avatar").style.background = f.accent === "green" ? "var(--green-dark)" : "";
});
$("articleEditor").addEventListener("change", (event) => {
  if (event.target.matches('[data-a="accent"]')) event.target.dispatchEvent(new Event("input", { bubbles: true }));
});

$("admin").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-act]");
  if (!button) return;
  const act = button.dataset.act;
  if (!["new-article", "edit-article", "cancel-article", "save-article", "delete-article"].includes(act)) return;
  const editor = $("articleEditor");

  if (act === "new-article" || act === "edit-article") {
    if (articleDirty && !editor.classList.contains("hidden")
        && !confirm("Leave the article you're editing? Changes you haven't saved will be lost.")) return;
    const row = button.closest("[data-article-row]");
    return openArticleEditor(row ? trainingArticles.find(a => a.id === row.dataset.articleRow) : null);
  }

  if (act === "cancel-article") {
    if (articleDirty && !confirm("Throw away the changes to this article?")) return;
    articleDirty = false;
    editor.classList.add("hidden");
    return;
  }

  if (act === "delete-article") {
    const article = trainingArticles.find(a => a.id === editingArticleId);
    if (!article || !confirm(`Delete "${article.title}"? It comes off the Training Center everywhere.`)) return;
    const { data, error } = await db.from("training_articles").delete().eq("id", article.id).select();
    if (error) return speak(editor, error.message, true);
    if (!data || !data.length) return speak(editor, "Nothing deleted: only an owner can remove articles.", true);
    articleDirty = false;
    editor.classList.add("hidden");
    await loadArticles();
    return renderArticlesAdmin();
  }

  // save-article
  const fields = articleEditorFields();
  if (!fields.title) return speak(editor, "The article needs a title.", true);
  const body = cleanArticleHtml(articleEditorBody());
  if (!body.replace(/<[^>]*>/g, "").trim()) return speak(editor, "The article is empty.", true);
  if (body.length > 200000) return speak(editor, "That article is too long to save.", true);

  const row = { ...fields, body };
  speak(editor, "Saving…", false);
  const query = editingArticleId
    ? db.from("training_articles").update(row).eq("id", editingArticleId).select()
    : db.from("training_articles").insert({ id: articleSlug(fields.title), sort_order: trainingArticles.reduce((m, a) => Math.max(m, a.sort_order || 0), 0) + 10, ...row }).select();
  const { data, error } = await query;
  if (error) return speak(editor, error.message, true);
  if (!data || !data.length) return speak(editor, "Nothing saved: only an owner can change articles.", true);

  editingArticleId = data[0].id;
  articleDirty = false;
  await loadArticles();
  renderArticlesAdmin();
  $("articleEditorTitle").textContent = "Edit article";
  editor.querySelector('[data-act="delete-article"]').classList.remove("hidden");
  // Show what was actually saved, after cleaning.
  if (articleHtmlMode) $("articleHtml").value = prettyArticleHtml(body);
  else loadArticleEditorFrame(body);
  speak(editor, fields.is_active
    ? "Saved. Phones show it the next time the Training Center is opened."
    : "Saved, and hidden, so it isn't showing anywhere.", false);
});

// The Training Center's mission (0147), kept on the company: here beside the
// articles, since it's the Training Manager's words for the same page.
document.addEventListener("input", (event) => {
  if (event.target.id === "tcMission") event.target.dataset.dirty = "1";
});
document.addEventListener("click", async (event) => {
  const button = event.target.closest('[data-act="save-mission"]');
  if (!button) return;
  const card = $("missionCard"), box = $("tcMission");
  const mission = box.value.trim();
  if (mission.length > 600) return speak(card, "The mission is up to 600 characters.", true);
  button.disabled = true;
  speak(card, "Saving…", false);
  const { data, error } = await db.from("companies").update({ training_mission: mission || null }).eq("id", company.id).select("id");
  button.disabled = false;
  if (error) return speak(card, /training_mission/.test(error.message) ? "Run migration 0147 first." : error.message, true);
  if (!data || !data.length) return speak(card, "Nothing was saved: only an owner can change the mission.", true);
  setCompany(await db.rpc("my_company"));
  delete box.dataset.dirty;
  box.value = company.training_mission || "";
  speak(card, mission ? "Saved. Phones show it the next time their home page opens." : "Saved: no mission card.", false);
});

HOW_IT_WORKS.articles = () => [
  ["The mission", [
    "The first card in the app's Training Center, in your company's own words: what your training is for, in a sentence or two, up to 600 characters.",
    "Leave it empty and there's no card. Phones pick up a change the next time their home page opens."]],
  ["Articles", [
    "They're listed under <b>Read up</b> in the Training Center, in the app and on this page, in the order here. The arrows move one.",
    "Each has a card with a small line above the title, the title and a summary, in red or green. The rest is the page people read.",
    "<b>Hidden</b> takes one off the Training Center and keeps it here, for something seasonal or not finished. Delete is for good."]],
  ["Writing one", [
    "Type in the page itself: it looks as it will on a phone. The buttons over it make headings, bold, lists and links.",
    "A link can be a web address, an email address or a phone number.",
    "<b>HTML</b> shows the code behind it, for pasting in a layout of your own. Scripts, forms and embedded pages are taken out when it's saved, so an article is only ever words and pictures.",
    "Nothing is saved until you press <b>Save article</b>. Leaving one with changes asks first."]],
  ["Who sees them", [
    "Everyone at the company, once they're showing. Phones pick up a change the next time the Training Center opens with signal, and keep the last copy to read without."]]
];
