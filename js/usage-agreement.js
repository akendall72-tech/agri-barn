// Usage agreement (0184), for the Platform page
//
// uaDownload() builds the agreement a company signs to use Agri-Barn, as a
// PDF, with its legal name and the dates filled in: a page of agreement and
// signatures, then the Terms of Service in full, read from terms.html as it
// stands that moment, so the two never drift apart. No prices: fees are
// agreed separately, as the terms say.
//
// The PDF is written here by hand. The page runs only its own files, and a
// letter-size document in Helvetica (one of the fonts every PDF reader has,
// so nothing is embedded) is a few hundred lines, not a library. It has no
// form fields: it's signed the way PDFs are, in Preview, Acrobat, DocuSign or
// on paper, on the lines drawn for it.

// Helvetica's and Helvetica Bold's widths, in thousandths of the type size,
// for the characters from space (32) to ~ (126). Wrapping lines needs them.
const UA_WIDTHS = {
  F1: ("278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 "
    + "278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 "
    + "611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 "
    + "556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584").split(" ").map(Number),
  F2: ("278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 "
    + "333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 "
    + "611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 "
    + "611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584").split(" ").map(Number)
};
// The few characters past ~ the terms use, as Windows' encoding numbers them,
// with their widths in Helvetica and Helvetica Bold.
const UA_EXTRA = {
  "‘": [0x91, 222, 278], "’": [0x92, 222, 278], "“": [0x93, 333, 500], "”": [0x94, 333, 500],
  "•": [0x95, 350, 350], "–": [0x96, 556, 556], "—": [0x97, 1000, 1000], "…": [0x85, 1000, 1000],
  "·": [0xB7, 278, 278]
};

// One character as the byte the PDF stores, and its width.
function uaChar(ch) {
  if (ch === " ") ch = " ";
  const code = ch.charCodeAt(0);
  if (code >= 32 && code <= 126) return { byte: code, w: [UA_WIDTHS.F1[code - 32], UA_WIDTHS.F2[code - 32]] };
  if (UA_EXTRA[ch]) return { byte: UA_EXTRA[ch][0], w: [UA_EXTRA[ch][1], UA_EXTRA[ch][2]] };
  if (code >= 0xA1 && code <= 0xFF) return { byte: code, w: [556, 556] };
  return { byte: 63, w: [556, 611] };
}

// Oblique (F3) is as wide as regular.
const uaWidth = (text, font, size) =>
  [...text].reduce((sum, ch) => sum + uaChar(ch).w[font === "F2" ? 1 : 0], 0) * size / 1000;

// A string for a PDF: brackets and backslashes escaped, anything past ASCII
// as an octal byte, so the file stays plain text.
const uaString = (text) => "(" + [...text].map(ch => {
  const b = uaChar(ch).byte;
  return b === 40 || b === 41 || b === 92 ? "\\" + String.fromCharCode(b)
    : b > 126 ? "\\" + b.toString(8).padStart(3, "0") : String.fromCharCode(b);
}).join("") + ")";

// The pages, as drawing instructions, top to bottom.
function uaLayout(footer) {
  const W = 612, H = 792, L = 64, R = W - 64, TOP = H - 60, BOTTOM = 76;
  const pages = [];
  let ops = null, y = 0;
  const page = () => { ops = []; pages.push(ops); y = TOP; };
  const room = (h) => { if (!ops || y - h < BOTTOM) page(); };
  const text = (s, x, at, font, size, grey = 0.12) =>
    ops.push(`${grey} g BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${at.toFixed(2)} Tm ${uaString(s)} Tj ET`);
  const rule = (x1, x2, at, width = 0.6, colour = "0.55 G") =>
    ops.push(`${colour} ${width} w ${x1.toFixed(2)} ${at.toFixed(2)} m ${x2.toFixed(2)} ${at.toFixed(2)} l S`);

  // Runs ({t, b}) into lines that fit `width`. A word is pieces, one per
  // font: "policy" and the full stop after its link are one word. Helvetica's
  // space is as wide in bold, so a line is pieces placed from x.
  const SPACE = 278 / 1000;
  const wrap = (runs, size, width) => {
    const words = [];
    let word = null;
    runs.forEach(r => {
      const font = r.b ? "F2" : r.i ? "F3" : "F1";
      String(r.t).split(/(\s+)/).forEach(part => {
        if (!part) return;
        if (/^\s+$/.test(part)) { word = null; return; }
        if (word) word.pieces.push({ t: part, font });
        else { word = { pieces: [{ t: part, font }] }; words.push(word); }
      });
    });
    const lines = [];
    let line = [], used = 0;
    words.forEach(w => {
      const wide = w.pieces.reduce((sum, p) => sum + uaWidth(p.t, p.font, size), 0);
      if (line.length && used + SPACE * size + wide > width) { lines.push(line); line = []; used = 0; }
      let at = used + (line.length ? SPACE * size : 0);
      w.pieces.forEach((p, n) => {
        line.push({ ...p, at, joins: n > 0 });
        at += uaWidth(p.t, p.font, size);
      });
      used = at;
    });
    if (line.length) lines.push(line);
    return lines;
  };
  const drawLines = (lines, x, size, leading, grey) => lines.forEach(line => {
    room(leading);
    y -= leading;
    // Neighbouring pieces in one font go out as one string, with their spaces.
    let i = 0;
    while (i < line.length) {
      let j = i, s = line[i].t;
      while (j + 1 < line.length && line[j + 1].font === line[i].font) { j += 1; s += (line[j].joins ? "" : " ") + line[j].t; }
      text(s, x + line[i].at, y, line[i].font, size, grey);
      i = j + 1;
    }
  });

  return {
    W, L, R, pages,
    get y() { return y; },
    page, room, text, rule,
    gap(h) { if (ops && y - h >= BOTTOM) y -= h; },
    para(runs, { size = 10, leading = 14, indent = 0, grey = 0.12, after = 6 } = {}) {
      const lines = wrap(runs, size, R - L - indent);
      drawLines(lines, L + indent, size, leading, grey);
      this.gap(after);
    },
    bullet(runs, { size = 10, leading = 14 } = {}) {
      const lines = wrap(runs, size, R - L - 14);
      room(leading);
      text("•", L + 3, y - leading, "F1", size);
      drawLines(lines, L + 14, size, leading, 0.12);
      this.gap(3);
    },
    heading(s, { size = 12, before = 12 } = {}) {
      room(before + size + 40);   // never alone at the foot of a page
      this.gap(before);
      y -= size + 2;
      text(s, L, y, "F2", size, 0.08);
      y -= 5;
    },
    // Signature lines: label under each.
    signLine(label, x, width, value = "") {
      if (value) text(value, x + 2, y + 4, "F1", 10.5, 0.08);
      rule(x, x + width, y);
      text(label, x, y - 10, "F1", 7.5, 0.45);
    },
    down(h) { y -= h; },
    // Lines and shapes, as a PDF draws them, for a sheet's own picture (setup-sheets.js).
    draw(op) { ops.push(op); },
    // "Page n of N" and what this is, at the foot of every page.
    finish() {
      pages.forEach((p, n) => {
        ops = p;
        text(footer, L, 40, "F1", 7.5, 0.5);
        const right = `Page ${n + 1} of ${pages.length}`;
        text(right, R - uaWidth(right, "F1", 7.5), 40, "F1", 7.5, 0.5);
        rule(L, R, 52, 0.4, "0.8 G");
      });
      return pages;
    }
  };
}

// The pages and a few facts, as a PDF file's bytes.
function uaPdf(pages, title) {
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("");   // the page list, once the pages are numbered
  const font = (name) => add(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`);
  const fonts = `<< /F1 ${font("Helvetica")} 0 R /F2 ${font("Helvetica-Bold")} 0 R /F3 ${font("Helvetica-Oblique")} 0 R >>`;
  const now = new Date(), pad = (n) => String(n).padStart(2, "0");
  const stamp = `D:${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const info = add(`<< /Title ${uaString(title)} /Author (Prime Theory Labs LLC) /Creator (Agri-Barn) /CreationDate (${stamp}) >>`);
  const kids = pages.map(ops => {
    const stream = ops.join("\n");
    const contents = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font ${fonts} >> /Contents ${contents} 0 R >>`);
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

  let out = "%PDF-1.4\n%âãÏÓ\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    + offsets.map(at => `${String(at).padStart(10, "0")} 00000 n \n`).join("")
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, ch => ch.charCodeAt(0) & 255);
}

// terms.html as headings and paragraphs: [{h}] / [{p: runs}] / [{li: runs}],
// with its "Last updated" line. Bold stays bold; links keep their words.
async function uaTerms() {
  const response = await fetch("terms.html", { cache: "no-store" });
  if (!response.ok) throw new Error("The Terms of Service couldn't be read. Reload the page and try again.");
  const doc = new DOMParser().parseFromString(await response.text(), "text/html");
  const runs = (node, bold = false) => [...node.childNodes].flatMap(child =>
    child.nodeType === 3 ? [{ t: child.textContent.replace(/\s+/g, " "), b: bold }]
      : child.nodeType === 1 ? runs(child, bold || /^(STRONG|B)$/.test(child.tagName)) : []);
  const blocks = [];
  doc.querySelectorAll("main .card").forEach(card => {
    card.querySelectorAll(":scope > h2, :scope > p, :scope > ul > li").forEach(el => {
      if (el.tagName === "H2") blocks.push({ h: el.textContent.replace(/\s+/g, " ").trim() });
      else if (el.tagName === "LI") blocks.push({ li: runs(el) });
      else blocks.push({ p: runs(el) });
    });
  });
  const updated = ((doc.querySelector(".updated") || {}).textContent || "").replace(/^\s*Last updated\s*/i, "").trim();
  if (!blocks.length || !updated) throw new Error("The Terms of Service page didn't read as expected, so no agreement was made.");
  return { blocks, updated };
}

// "2027-12-10" -> "December 10, 2027"
function uaLongDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
}

// The agreement for one company, as a PDF's bytes and a file name.
async function uaBuild(company, starts, ends) {
  const legal = String(company.legal_name || company.name || "").trim();
  const { blocks, updated } = await uaTerms();
  const doc = uaLayout(`Agri-Barn Usage Agreement · ${legal} · Terms of Service of ${updated}`);
  const { L, R } = doc;

  doc.page();
  doc.text("AGRI-BARN", L, doc.y, "F2", 9, 0.2);
  doc.rule(L, R, doc.y - 8, 2, "0.8 0 0.2 RG");
  doc.down(36);
  doc.text("Usage Agreement", L, doc.y, "F2", 22, 0.08);
  doc.down(8);
  doc.para([{ t: `Between Prime Theory Labs LLC and ${legal}` }], { size: 11, grey: 0.35, after: 14 });

  doc.para([{ t: "This agreement is between Prime Theory Labs LLC, an Idaho limited liability company (“Prime Theory Labs”), and " },
    { t: legal, b: true }, { t: " (the “Company”)." }]);
  doc.heading("1. Using Agri-Barn", { size: 11, before: 6 });
  doc.para([{ t: "Prime Theory Labs provides Agri-Barn, its work app and web page at agri-barn.com, for the Company’s own people. "
    + "The Company agrees to use Agri-Barn under the Agri-Barn Terms of Service, last updated " }, { t: updated, b: true },
  { t: ", which are attached as Attachment A and are part of this agreement, and the Privacy Policy at agri-barn.com/privacy.html. "
    + "This is the separate written agreement that section 1 of the Terms of Service refers to." }]);
  doc.heading("2. How long it lasts", { size: 11, before: 6 });
  doc.para([{ t: "This agreement starts on the Effective Date and ends on the Expiration Date below, unless it ends sooner under "
    + "section 8 of the Terms of Service. The parties can renew it by signing a new agreement before it ends." }]);
  doc.heading("3. Fees", { size: 11, before: 6 });
  doc.para([{ t: "This agreement covers the use of Agri-Barn only. It sets no fees; any fees are agreed separately, in writing." }]);
  doc.heading("4. Authority", { size: 11, before: 6 });
  doc.para([{ t: "Each person signing below confirms they are authorized to sign for the party they sign for, and that party agrees "
    + "to this agreement and to every term of the Terms of Service." }]);

  // The dates, then a column for each party.
  doc.room(250);
  doc.down(26);
  const half = (R - L - 28) / 2, right = L + half + 28;
  doc.signLine("Effective Date", L, half, uaLongDate(starts));
  doc.signLine("Expiration Date", right, half, uaLongDate(ends));
  doc.down(38);
  doc.text("THE COMPANY", L, doc.y, "F2", 9, 0.2);
  doc.text("PRIME THEORY LABS LLC", right, doc.y, "F2", 9, 0.2);
  doc.down(26);
  doc.signLine("Company legal name", L, half, legal);
  doc.signLine("Company", right, half, "Prime Theory Labs LLC");
  ["Signature", "Printed name", "Title", "Date"].forEach(label => {
    doc.down(34);
    doc.signLine(label, L, half);
    doc.signLine(label, right, half);
  });

  doc.page();
  doc.text("ATTACHMENT A", L, doc.y, "F2", 9, 0.2);
  doc.rule(L, R, doc.y - 8, 2, "0.8 0 0.2 RG");
  doc.down(36);
  doc.text("Agri-Barn Terms of Service", L, doc.y, "F2", 18, 0.08);
  doc.down(6);
  doc.para([{ t: `Last updated ${updated}` }], { size: 10, grey: 0.4, after: 4 });
  blocks.forEach(b => b.h ? doc.heading(b.h) : b.li ? doc.bullet(b.li) : doc.para(b.p));

  const pages = doc.finish();
  const file = `Agri-Barn Usage Agreement - ${legal.replace(/[\\/:*?"<>|]+/g, "").replace(/[.\s]+$/, "") || "Company"}.pdf`;
  return { bytes: uaPdf(pages, `Agri-Barn Usage Agreement: ${legal}`), file };
}

async function uaDownload(company, starts, ends) {
  const { bytes, file } = await uaBuild(company, starts, ends);
  return uaSave(bytes, file);
}

// Hands a PDF's bytes to the browser to save; answers with its name.
function uaSave(bytes, file) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return file;
}
