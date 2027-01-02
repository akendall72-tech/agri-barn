// Uploads and downloads
//
// The importer several admin tabs share (CSV and spreadsheets), the blank
// templates and the downloads, and the drop zones for the certification,
// payroll and special tools uploads.

// ---------------------------------------------------------------- CSV import

// A small RFC-4180 parser: fields may be quoted, quotes are doubled to escape,
// and quoted fields may contain commas and newlines. The Truck Type column is
// a quoted JSON array, so none of that is optional.
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (ch !== "\r") field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ""));
}

// The export writes dates as M/D/YY, which Date() reads inconsistently across
// browsers, so it's converted explicitly.
function toISODate(value) {
  const v = String(value ?? "").trim();
  if (!v) return null;
  // Already the way the database wants it — how a spreadsheet often saves a date.
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return null;
  let [, mm, dd, yy] = m;
  yy = yy.length === 2 ? String(2000 + Number(yy)) : yy;
  return `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

function toBool(v) {
  const s = (v || "").trim().toLowerCase();
  if (["true", "yes", "y", "1"].includes(s)) return true;
  if (["false", "no", "n", "0"].includes(s)) return false;
  return null;
}

// ---------------------------------------------------------------- templates
//
// Every importer replaces a whole table, which means the file has to be
// the complete list — so the two things worth downloading are a blank sheet
// with the right columns, and what's in there now to edit and send back.
//
// Written as CSV because a spreadsheet opens it, saves it, and the importers
// read either. The byte order mark is what makes Excel treat it as UTF-8, so
// names with accents survive the round trip.

// A spreadsheet runs a cell that starts with = or @, or with + or - and words, as a
// formula, whoever typed it. An apostrophe in front makes it text, and
// sheetWords() takes it off again when the sheet comes back.
const RUNS_AS_FORMULA = /^(?:[=@\t\r]|[+-](?![\d\s().,%/+-]*$))/;
const asSheetText = (value) => RUNS_AS_FORMULA.test(value) ? `'${value}` : value;
const sheetWords = (rows) => rows.map(row => row.map(cell =>
  typeof cell === "string" && cell[0] === "'" && RUNS_AS_FORMULA.test(cell.slice(1)) ? cell.slice(1) : cell));

function csvText(rows) {
  return "﻿" + rows.map(row => row.map(cell => {
    const value = asSheetText(String(cell ?? ""));
    return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  }).join(",")).join("\r\n") + "\r\n";
}

function downloadCSV(filename, rows) {
  const blob = new Blob([csvText(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Dates go out the way the importers read them back: M/D/YYYY.
const usDate = (iso) => {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : "";
};

// The starting list of forklift certifications (0174): one row per card someone
// holds when their company comes onto Agri-Barn. forklift.js reads it back,
// and accepts the old export's headings too.
const CERT_COLUMNS = ["Name", "Employee Number", "Work Email", "Truck Classes", "Evaluated On", "Expires", "Evaluator"];

const DIRECTORY_COLUMNS = ["Topic", "Contact 1", "Phone #", "Contact 2", "Phone #"];

const PAYROLL_COLUMNS = ["Payroll #", "Pay Period Start", "Pay Period End",
  "Paid Holiday", "Payday"];

const TEMPLATES = {
  people: () => puTemplate(),
  tools: () => toolTemplate(),
  certs: () => [
    CERT_COLUMNS,
    ["Jordan Miller", "004217", "jordan.miller@example.com", "4, 5", "3/4/2025", "", "Casey Trainer"],
    ["Sam Ruiz", "004388", "", "5", "8/19/2024", "8/19/2027", "Casey Trainer"]
  ],
  directory: () => [
    DIRECTORY_COLUMNS,
    ["Warranty claims", "Casey Trainer", "2085551234", "Parts desk", "2085555678"],
    ["IT help", "helpdesk@example.com", "", "", ""]
  ],
  payroll: () => [
    PAYROLL_COLUMNS,
    [1, "12/21/2025", "1/3/2026", "", "1/9/2026"],
    [2, "1/4/2026", "1/17/2026", "", "1/23/2026"],
    [3, "1/18/2026", "1/31/2026", "", "2/6/2026"],
    [],
    ["Paid Holidays"],
    ["New Year's Day 1/1/2026", "8 hrs"],
    ["Memorial Day 5/25/2026", "8 hrs"]
  ]
};

// What's in the database now, in the same columns as the blank sheet.
const EXPORTS = {
  people: () => puExport(),
  tools: () => toolExport(),
  // The starting list as it was uploaded, to correct and upload again. Cards from driving
  // tests recorded in Agri-Barn aren't on it: an upload never touches those.
  certs: () => [CERT_COLUMNS, ...certs.filter(c => c.source === "upload").map(c => [
    // The classes as numbers, as the sheet is filled in: "Class IV" is 4.
    c.operator_name, "", c.email || "", (c.truck_classes || []).map(k => CERT_ROMAN.indexOf(String(k).replace(/^\s*class\s+/i, "").trim().toUpperCase()) + 1)
      .filter(n => n > 0).join(", "),
    usDate(c.evaluation_date), usDate(c.expiration_date), c.evaluator_name || ""
  ])],
  directory: () => [DIRECTORY_COLUMNS, ...directory.map(d =>
    [d.topic, d.contact1 || "", d.phone1 || "", d.contact2 || "", d.phone2 || ""])],
  payroll: () => [
    PAYROLL_COLUMNS,
    ...payroll.map(p => [p.number, usDate(p.period_start), usDate(p.period_end),
                         p.holiday || "", usDate(p.payday)]),
    [],
    ["Paid Holidays"],
    ...holidays.map(h => [h.name, h.hours || ""])
  ]
};

const TEMPLATE_NAMES = {
  people: "People list",
  tools: "Special Tools",
  certs: "Forklift Certifications starting list",
  directory: "Who Does What",
  payroll: "Payroll Calendar"
};

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-template], [data-export]");
  if (!button) return;
  const blank = button.dataset.template;
  const kind = blank || button.dataset.export;
  const rows = (blank ? TEMPLATES : EXPORTS)[kind]();
  if (!blank && rows.length < 2) {
    return alert("There's nothing imported yet to download.");
  }
  downloadCSV(`${companyName()} ${TEMPLATE_NAMES[kind]}${blank ? " template" : ""}.csv`, rows);
});

const drop = $("drop");
["dragenter", "dragover"].forEach(e =>
  drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach(e =>
  drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", ev => {
  const file = ev.dataTransfer.files[0];
  if (file) importCertifications(file);
});
$("file").addEventListener("change", ev => {
  const file = ev.target.files[0];
  if (file) importCertifications(file);
});

// Drop zones, same behaviour as the certification import above.
[["payrollDrop", "payrollFile", importPayroll],
 ["toolsDrop", "toolsFile", importTools]].forEach(([zone, input, run]) => {
  $(input).addEventListener("change", (e) => {
    if (e.target.files[0]) run(e.target.files[0]);
  });

  ["dragenter", "dragover"].forEach(type =>
    $(zone).addEventListener(type, (e) => {
      e.preventDefault(); $(zone).classList.add("over");
    }));

  ["dragleave", "drop"].forEach(type =>
    $(zone).addEventListener(type, () => $(zone).classList.remove("over")));

  $(zone).addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer.files[0]) run(e.dataTransfer.files[0]);
  });
});
