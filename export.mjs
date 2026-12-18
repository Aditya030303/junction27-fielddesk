const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata",
  dateStyle: "short",
  timeStyle: "medium",
});
const timestamp = (time) => (time ? clock.format(time) : "");

function csvCell(value) {
  let text = String(value ?? "");
  // Prevent spreadsheet formulas while retaining signed numbers and phone numbers.
  if (/^\s*[=+@-]/u.test(text) && !/^[+-][\d .]+$/.test(text))
    text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

// Columns that mirror the live participant record. Later corrections
// (edit participant, mark ineligible) must win over the original CSV cell;
// every other original column is exported as imported.
const LIVE_COLUMNS = new Map([
  ["name", (p) => p.name],
  ["full name", (p) => p.name],
  ["participant name", (p) => p.name],
  ["email", (p) => p.email],
  ["email address", (p) => p.email],
  ["e-mail", (p) => p.email],
  ["team", (p) => p.team],
  ["team name", (p) => p.team],
  ["team role", (p) => p.role],
  ["role", (p) => p.role],
  ["track", (p) => p.track || null], // null: legacy record, keep imported cell
  ["participant id", (p) => p.regId],
  ["registration id", (p) => p.regId],
  ["reg id", (p) => p.regId],
  ["regid", (p) => p.regId],
  ["registration number", (p) => p.regId],
  ["reg number", (p) => p.regId],
  ["registration status", (p) => (p.approved ? "Approved" : "Ineligible")],
  ["status", (p) => (p.approved ? "Approved" : "Ineligible")],
  ["eligible", (p) => (p.approved ? "Yes" : "No")],
]);

function fallback(person) {
  return {
    headers: ["Name", "Email", "Team", "Team role", "Eligible"],
    row: [
      person.name,
      person.email,
      person.team,
      person.role,
      person.approved ? "Yes" : "No",
    ],
    imported: 0,
    position: 0,
  };
}

export async function exportRoster(req, res) {
  const [people, rows, activities, pickups] = await Promise.all(
    ["people", "rosterRows", "activities", "pickups"].map((group) =>
      req.db.list(group),
    ),
  );
  const sources = new Map(rows.map((row) => [row.id, row]));
  const records = people.map((person) => ({
    person,
    source: sources.get(person.id) ?? fallback(person),
  }));
  records.sort(
    (a, b) =>
      b.source.imported - a.source.imported ||
      a.source.position - b.source.position,
  );
  const headers = [],
    columns = new Map();
  // Match repeated headings by occurrence, even across imports with different layouts.
  for (const { source } of records) {
    const seen = new Map();
    const liveSeen = new Set();
    source.live = source.headers.map((label) => {
      const key = String(label).trim().toLowerCase();
      if (!LIVE_COLUMNS.has(key) || liveSeen.has(key)) return null;
      liveSeen.add(key);
      return LIVE_COLUMNS.get(key);
    });
    source.indices = source.headers.map((label) => {
      const ordinal = seen.get(label) ?? 0;
      seen.set(label, ordinal + 1);
      const key = JSON.stringify([label, ordinal]);
      if (!columns.has(key)) {
        columns.set(key, headers.length);
        headers.push(label);
      }
      return columns.get(key);
    });
  }
  const width = headers.length;
  // Track is always exported: reuse an existing Track column from the
  // original CSV when there is one, otherwise append one after the
  // original columns.
  const trackColumn = headers.findIndex(
    (label) => String(label).trim().toLowerCase() === "track",
  );
  if (trackColumn < 0) headers.push("Track");
  headers.push(
    "QR linked",
    "QR code",
    "QR linked at (IST)",
    "Entered",
    "Entry time (IST)",
  );
  const collected = new Map(
    pickups.map((p) => [p.person + "_" + p.activity, p.time]),
  );
  activities.sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  const used = new Set(headers);
  for (const activity of activities) {
    let label = activity.name,
      suffix = 2;
    while (used.has(label) || used.has(label + " time (IST)"))
      label = activity.name + " (" + suffix++ + ")";
    used.add(label);
    used.add(label + " time (IST)");
    headers.push(label, label + " time (IST)");
  }
  const filename = req.eventName.replace(/[^a-z0-9_-]+/gi, "-") || "event";
  res.attachment(filename + "-attendance.csv").type("text/csv; charset=utf-8");
  const write = (cells) => res.write(cells.map(csvCell).join(",") + "\r\n");
  res.write("\uFEFF");
  write(headers);
  for (const { person, source } of records) {
    const cells = Array(width).fill("");
    source.indices.forEach((index, i) => {
      const live = source.live?.[i];
      // Current record wins for mirrored columns; keep the imported cell
      // only when the live value is empty (legacy records).
      const liveValue = live ? live(person) : null;
      cells[index] = live && liveValue != null ? liveValue : source.row[i];
    });
    if (trackColumn >= 0)
      // Current track wins; keep the imported cell for legacy records whose
      // track was never stored on the person.
      cells[trackColumn] = person.track || cells[trackColumn] || "";
    else cells.push(person.track || "");
    cells.push(
      person.card ? "Yes" : "No",
      person.card,
      timestamp(person.assigned),
      person.entered ? "Yes" : "Unconfirmed",
      timestamp(person.entered),
    );
    for (const activity of activities) {
      const time = collected.get(person.id + "_" + activity.id);
      cells.push(time ? "Yes" : "No", timestamp(time));
    }
    write(cells);
  }
  res.end();
}
