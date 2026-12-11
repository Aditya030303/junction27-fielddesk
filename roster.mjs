import { parse } from "csv-parse/sync";
import { createHash } from "node:crypto";

export function parseCsv(text) {
  if (typeof text !== "string") throw new Error("Select a CSV file.");
  const [headers, ...rows] = parse(text, {
    bom: true,
    skip_empty_lines: true,
    trim: true,
  });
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
      headers.findIndex((h) => h.toLowerCase() === title.toLowerCase()),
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
  for (const row of csv.rows) {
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
      for (const p of people.slice(i, i + 200)) tx.set("people", p.id, p);
    });
}
