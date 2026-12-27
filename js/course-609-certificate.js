// The Section 609 certificate and wallet card (migration 0205), as PDFs
//
// Prime Theory Labs' own, in its colors and with its mark, not Agri-Barn's or
// the company's. Everything on one comes from the certificate the database
// issued. One from a trial has SAMPLE across it and says it certifies no one;
// those marks come off by themselves with the first real one.

const S6_INK = [18, 26, 58], S6_COBALT = [42, 69, 201], S6_GOLD = [242, 179, 61], S6_SOFT = [76, 87, 119], S6_LINE = [201, 211, 234];

// jsPDF's own fonts are Latin-1, which is enough for everything here but a
// person's name (s6PersonLine).
const s6Latin = (text) => [...String(text ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-")]
  .map(ch => ch.charCodeAt(0) <= 255 ? ch : ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\xff]/g, "?")).join("");
// "2026-12-27" as 12/27/2026.
const s6Slashes = (ymd) => String(ymd || "").replace(/^(\d{4})-(\d{2})-(\d{2}).*$/, "$2/$3/$1");

// The Prime Theory Labs mark, `size` across.
function s6Mark(doc, x, y, size) {
  const k = size / 160, at = (px, py) => [x + px * k, y + py * k];
  doc.setFillColor(...S6_COBALT).roundedRect(x, y, size, size, 36 * k, 36 * k, "F");
  doc.setFillColor(255, 255, 255).rect(...at(36.8, 32), 19.2 * k, 96 * k, "F")
    .rect(...at(55, 32), 20.2 * k, 57.6 * k, "F").circle(...at(75.2, 60.8), 28.8 * k, "F");
  doc.setFillColor(...S6_COBALT).rect(...at(56, 51.2), 19.2 * k, 19.2 * k, "F").circle(...at(75.2, 60.8), 9.6 * k, "F");
  doc.setFillColor(...S6_GOLD).lines([[16 * k, 0], [-13.6 * k, 32 * k], [-8.8 * k, 0]], ...at(112, 28.8), [1, 1], "F", true);
}

// A line of type, made smaller until it fits.
function s6Line(doc, text, x, y, { size, bold, color = S6_INK, align = "left", room = 0, least = 6 }) {
  text = s6Latin(text);
  doc.setFont("helvetica", bold ? "bold" : "normal").setTextColor(...color).setFontSize(size);
  while (room && size > least && doc.getTextWidth(text) > room) doc.setFontSize(size -= .5);
  doc.text(text, x, y, { align });
}

// Whose it is, spelled as they spell it: a name with a letter the PDF's fonts
// haven't got (Łukasz) is drawn by the browser, which has them all, and put in as a picture.
function s6PersonLine(doc, name, x, y, how) {
  if (s6Latin(name).replace(/['"-]/g, "") === String(name || "").replace(/['"‘’“”–—-]/g, "")) return s6Line(doc, name, x, y, how);
  const pen = document.createElement("canvas").getContext("2d"), sharp = 6;
  const font = (size) => `bold ${size}px Helvetica, Arial, sans-serif`;
  let size = how.size;
  pen.font = font(size);
  while (size > 6 && pen.measureText(name).width > how.room) pen.font = font(size -= .5);
  const w = pen.measureText(name).width + 2, h = size * 1.5;
  Object.assign(pen.canvas, { width: Math.ceil(w * sharp), height: Math.ceil(h * sharp) });
  pen.scale(sharp, sharp);
  pen.font = font(size);
  pen.fillStyle = `rgb(${how.color.join()})`;
  pen.fillText(name, 1, size * 1.1);
  doc.addImage(pen.canvas.toDataURL("image/png"), "PNG", how.align === "center" ? x - w / 2 : x - 1, y - size * 1.1, w, h);
}

// SAMPLE, faint and slanted, its middle at x, y.
function s6Sample(doc, x, y, size, angle, color) {
  doc.setFont("helvetica", "bold").setFontSize(size).setTextColor(...color);
  const along = doc.getTextWidth("SAMPLE") / 2, up = size * .36, turn = angle * Math.PI / 180;
  doc.text("SAMPLE", x - along * Math.cos(turn) + up * Math.sin(turn), y + along * Math.sin(turn) + up * Math.cos(turn), { angle });
}

function s6CertificatePdf(cert) {
  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter", orientation: "landscape", compress: true });
  const W = 792, H = 612, mid = W / 2;
  doc.setDrawColor(...S6_INK).setLineWidth(12).rect(24, 24, W - 48, H - 48, "S");
  doc.setDrawColor(...S6_COBALT).setLineWidth(1.5).rect(39, 39, W - 78, H - 78, "S");
  if (cert.trial) s6Sample(doc, mid, H / 2, 148, 20, [236, 239, 250]);
  // Without the sample's bar at the foot, what's there sits a little lower.
  const low = cert.trial ? 0 : 24;
  doc.setFont("helvetica", "bold").setFontSize(16);
  const brand = 34 + 10 + doc.getTextWidth("Prime Theory Labs LLC");
  s6Mark(doc, mid - brand / 2, 72, 34);
  s6Line(doc, "Prime Theory Labs LLC", mid - brand / 2 + 44, 94.5, { size: 16, bold: true });
  s6Line(doc, "Section 609 Technician Certification", mid, 156, { size: 34, bold: true, align: "center" });
  s6Line(doc, "This certifies that", mid, 190, { size: 13, align: "center" });
  s6PersonLine(doc, cert.legal_name, mid, 228, { size: 30, bold: true, color: S6_COBALT, align: "center", room: 600 });
  doc.setDrawColor(...S6_LINE).setLineWidth(1.5).line(mid - 220, 240, mid + 220, 240);
  doc.setFont("helvetica", "normal").setFontSize(13).setTextColor(...S6_INK);
  doc.text(doc.splitTextToSize("completed training and passed the certification test in refrigerant recovery, recycling and service procedures for motor "
    + "vehicle and similar farm machinery air conditioners, under Section 609 of the Clean Air Act.", 520), mid, 266, { align: "center", lineHeightFactor: 1.4 });
  doc.setLineWidth(.8).line(84, 336 + low, W - 84, 336 + low).line(84, 392 + low, W - 84, 392 + low);
  [["Prime Theory Labs ID number", cert.number], ["Date certified", s6Slashes(cert.certified_on)],
    ["Translator assistance", cert.translator ? "Yes" : "No"]].forEach(([label, value], i) => {
    const x = 84 + (W - 168) * (i + .5) / 3;
    s6Line(doc, label, x, 358 + low, { size: 10.5, color: S6_SOFT, align: "center" });
    s6Line(doc, value, x, 378 + low, { size: 15, bold: true, align: "center" });
  });
  s6Line(doc, "Prime Theory Labs LLC", mid, 446 + low * 1.5, { size: 18, bold: true, align: "center" });
  doc.setDrawColor(...S6_INK).setLineWidth(1).line(mid - 140, 456 + low * 1.5, mid + 140, 456 + low * 1.5);
  s6Line(doc, "Issued and signed by the company", mid, 471 + low * 1.5, { size: 10.5, color: S6_SOFT, align: "center" });
  if (cert.trial) {
    doc.setFillColor(...S6_GOLD).rect(84, 500, W - 168, 32, "F");
    s6Line(doc, "Sample only. This program has not been approved by EPA, and this document does not certify anyone.", mid, 520,
      { size: 11.5, bold: true, align: "center", room: W - 190 });
  }
  return doc;
}

// The card at its real size, on a letter page with lines to cut along.
function s6CardPdf(cert) {
  const doc = new jspdf.jsPDF({ unit: "pt", format: "letter", compress: true });
  const w = 243, h = 153, x = (612 - w) / 2, y = 96, r = 9;
  s6Line(doc, "Print at 100%, then cut along the edge.", 306, 72, { size: 10, color: S6_SOFT, align: "center" });
  doc.setFillColor(...S6_INK).roundedRect(x, y, w, h, r, r, "F");
  doc.setFillColor(255, 255, 255).rect(x + 1, y + 32, w - 2, h - 32 - r, "F").roundedRect(x + 1, y + h - 2 * r - 1, w - 2, 2 * r, r - 1, r - 1, "F");
  if (cert.trial) s6Sample(doc, x + w / 2, y + 77, 46, 14, [234, 238, 250]);
  s6Mark(doc, x + 10, y + 7, 18);
  s6Line(doc, "Prime Theory Labs LLC", x + 34, y + 19.5, { size: 10, bold: true, color: [255, 255, 255] });
  s6PersonLine(doc, cert.legal_name, x + 12, y + 53, { size: 14, bold: true, color: S6_COBALT, room: w - 24 });
  s6Line(doc, "Section 609 Technician Certification", x + 12, y + 66, { size: 8.5 });
  doc.setDrawColor(...S6_LINE).setLineWidth(.6).line(x + 12, y + 76, x + w - 12, y + 76);
  [["ID number", cert.number, 12], ["Certified", s6Slashes(cert.certified_on), 92], ["Translator", cert.translator ? "Yes" : "No", 172]].forEach(([label, value, dx]) => {
    s6Line(doc, label, x + dx, y + 90, { size: 7.5, color: S6_SOFT });
    s6Line(doc, value, x + dx, y + 102, { size: 10, bold: true });
  });
  if (cert.trial) {
    doc.setFillColor(...S6_GOLD).rect(x + 1, y + 114, w - 2, 18, "F");
    s6Line(doc, "Sample only. Not approved by EPA. Certifies no one.", x + 12, y + 126, { size: 8, bold: true, room: w - 24 });
  }
  doc.setDrawColor(...S6_INK).setLineWidth(1).roundedRect(x, y, w, h, r, r, "S");
  return doc;
}

function s6SavePdf(which, cert) {
  if (!cert) return;
  const doc = which === "card" ? s6CardPdf(cert) : s6CertificatePdf(cert);
  const name = cert.legal_name.replace(/[\\/:*?"<>|]/g, " ").trim();
  doc.save(`${cert.trial ? "Sample " : ""}Section 609 ${which === "card" ? "Wallet Card" : "Certificate"} ${name}.pdf`);
}
