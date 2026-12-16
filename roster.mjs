import { parse } from "csv-parse/sync";
import { createHash } from "node:crypto";

export function parseCsv(text) {
  if (typeof text !== "string") throw new Error("Select a CSV file.");
  const options = { bom: true, skip_empty_lines: true };
  let records;
  try {
    records = parse(text, options);
  } catch (error) {
    // Older uploads may have spaces outside quoted fields.
    if (
      !["INVALID_OPENING_QUOTE", "CSV_INVALID_CLOSING_QUOTE"].includes(
        error.code,
      )
    )
      throw error;
    records = parse(text, { ...options, trim: true });
  }
  const [headers, ...rows] = records;
  if (!headers?.length || !rows.length)
    throw new Error("The CSV needs a header and at least one participant.");
  if (rows.length > 10000)
    throw new Error("Import up to 10,000 rows at a time.");
  const defaults = Object.fromEntries(
    Object.entries({
      name: "Name",
      email: "Email",
      team: "Team",
      role: "Team role",
      status: "Registration status",
    }).map(([key, title]) => [
      key,
      headers.findIndex((h) => h.trim().toLowerCase() === title.toLowerCase()),
    ]),
  );
  return { headers, rows, defaults };
}
export function peopleFromCsv(csv, map) {
  for (const key of ["name", "email"])
    if (!Number.isInteger(map[key]) || !csv.headers[map[key]])
      throw new Error("Choose both a name and an email column.");
  const people = new Map();
  let skipped = 0;
  const imported = Date.now();
  for (const [position, row] of csv.rows.entries()) {
    const field = (key) => (row[map[key]] || "").trim();
    const email = field("email").toLowerCase();
    if (!email.includes("@")) {
      skipped++;
      continue;
    }
    const id = createHash("sha256").update(email).digest("hex");
    if (people.has(id)) {
      skipped++;
      continue;
    }
    people.set(id, {
      id,
      source: { id, headers: csv.headers, row, position, imported },
      name: field("name") || email,
      email,
      team: field("team"),
      role: field("role"),
      approved: map.status < 0 || field("status").toLowerCase() === "approved",
    });
  }
  return { people: [...people.values()], skipped };
}
export async function savePeople(store, people) {
  for (let i = 0; i < people.length; i += 200)
    await store.transaction((tx) => {
      for (const { source, ...person } of people.slice(i, i + 200)) {
        tx.set("people", person.id, person);
        tx.set("rosterRows", person.id, source);
      }
    });
}
