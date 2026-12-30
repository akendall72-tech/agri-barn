// A company's logo, looked for on its own website (Admin → Company)
//
// The link-preview function reads the site and answers with up to six pictures
// that look like a logo. They're only shown: an owner picks one, it's turned
// into a PNG here, and it's saved the way one from a file is (coSetLogo).

let lfSite = null, lfBusy = false, lfProblem = "", lfFound = null;
const LF_LONGEST = 1200;

function lfHtml() {
  if (lfSite === null) lfSite = (company.email_domains || [])[0] || "";
  return `<div class="lf">
      <label for="lfSite">Or look for your logo on your website</label>
      <div class="lf-ask"><input type="text" id="lfSite" value="${esc(lfSite)}" placeholder="yourcompany.com" autocomplete="off" autocapitalize="none" spellcheck="false">
        <button type="button" class="btn-secondary" id="lfLook"${lfBusy || coBusy ? " disabled" : ""}>${lfBusy ? "Looking…" : "Look"}</button></div>
      ${lfProblem ? `<p class="error" role="alert">${esc(lfProblem)}</p>` : ""}
      ${!lfFound ? `<p class="note">Nothing changes until you pick one.</p>` : `<p class="lf-said" role="status">${lfFound.length ? `${lfFound.length === 1 ? "One picture" : `${lfFound.length} pictures`} there might be it. Your brands' logos can be among them.`
        : "Nothing there looks like a logo. Add a file instead."}</p>
      <ul class="lf-found">${lfFound.map((f, i) => `<li><span class="lf-pic${f.light ? " dark" : ""}"><img src="${f.src}" alt="Picture ${i + 1}"></span>
        <small>${f.light ? "White, so it's only for the one-color logo." : f.small ? "Small, so it may look rough." : f.clear ? "Clear background." : "Its background isn't clear, so it's only for the color logo."}</small>
        ${f.light ? "" : `<button type="button" class="btn-secondary" data-lf="logo_path" data-i="${i}"${coBusy ? " disabled" : ""}>Use in color</button>`}
        ${f.clear ? `<button type="button" class="btn-secondary" data-lf="logo_mono_path" data-i="${i}"${coBusy ? " disabled" : ""}>Use in one color</button>` : ""}</li>`).join("")}</ul>`}
    </div>`;
}

const lfImage = (src) => new Promise((yes) => { const i = new Image(); i.onload = () => yes(i); i.onerror = () => yes(null); i.src = src; });

// The picture on a canvas, its longest side no more than `longest`. An SVG has
// no size of its own, so it's drawn as large as it's allowed.
function lfDraw(image, src, longest) {
  const w = image.naturalWidth || 300, h = image.naturalHeight || 150;
  const scale = longest / Math.max(w, h), by = src.startsWith("data:image/svg") ? scale : Math.min(1, scale);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * by)); canvas.height = Math.max(1, Math.round(h * by));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// What it's good for: its background clear or not, white or not, and its size.
async function lfLookAt(src) {
  const image = await lfImage(src);
  if (!image) return null;
  try {
    const canvas = lfDraw(image, src, 160), { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    let clear = 0, inked = 0, light = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 40) clear++;
      else if (data[i + 3] > 200) { inked++; if (Math.min(data[i], data[i + 1], data[i + 2]) > 225) light++; }
    }
    const all = data.length / 4;
    if (!inked) return null;
    return { src, image, clear: clear / all > 0.08, light: clear / all > 0.08 && light / inked > 0.9,
      small: !src.startsWith("data:image/svg") && Math.max(image.naturalWidth, image.naturalHeight) < 150 };
  } catch { return null; }
}

async function lfLook() {
  const typed = $("lfSite").value.trim();
  lfSite = typed; lfProblem = ""; lfFound = null;
  if (!/^(https?:\/\/)?[^\s/]+\.[a-z]{2,}/i.test(typed)) { lfProblem = "Type your website's address, like yourcompany.com."; return renderCompanyAdmin(); }
  lfBusy = true; renderCompanyAdmin();
  const ask = async (address) => {
    const { data, error } = await db.functions.invoke("link-preview", { body: { logos: true, url: address } });
    return error ? { error: "That couldn't be looked up just now." } : data || {};
  };
  const address = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
  let answer = await ask(address);
  // Plenty of sites answer only at www.
  if (answer.error && !/^(https?:\/\/)?www\./i.test(typed)) { const again = await ask(address.replace("://", "://www.")); if (!again.error) answer = again; }
  // A function from before this answers as it does for news.
  if (!answer.error && !Array.isArray(answer.logos)) answer = { error: "Deploy the link-preview function first." };
  lfFound = answer.error ? null : (await Promise.all(answer.logos.filter(l => /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,/.test(l)).map(lfLookAt))).filter(Boolean);
  lfProblem = answer.error || "";
  lfBusy = false;
  renderCompanyAdmin();
}

async function lfUse(field, found) {
  let longest = LF_LONGEST, blob = null;
  do {
    const canvas = lfDraw(found.image, found.src, longest);
    blob = await new Promise(yes => canvas.toBlob(yes, "image/png"));
    longest = Math.round(longest * 0.7);
  } while (blob && blob.size > LOGO_MAX_BYTES && longest > 200);
  if (!blob) { lfProblem = "That picture couldn't be used. Save it from your website and add the file."; return renderCompanyAdmin(); }
  await coSetLogo(field, new File([blob], "logo.png", { type: "image/png" }));
}

document.addEventListener("click", (event) => {
  if (event.target.closest("#lfLook")) return lfLook();
  const use = event.target.closest("[data-lf]");
  if (use) lfUse(use.dataset.lf, lfFound[Number(use.dataset.i)]);
});
document.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target.id === "lfSite") { event.preventDefault(); lfLook(); } });
