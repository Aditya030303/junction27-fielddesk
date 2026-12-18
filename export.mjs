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
      cells[index] = source.row[i];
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
