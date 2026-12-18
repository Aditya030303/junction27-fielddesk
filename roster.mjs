import { parse } from "csv-parse/sync";
import { createHash } from "node:crypto";

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
export const regIdPersonId = (regId) =>
  sha256("reg:" + String(regId).trim().toLowerCase());
export const emailPersonId = (email) =>
  sha256(String(email).trim().toLowerCase());

const ELIGIBLE = new Set(["approved", "accepted", "confirmed", "selected"]);

const HEADER_ALIASES = {
  name: ["name", "full name", "participant name"],
  email: ["email", "email address", "e-mail"],
  team: ["team", "team name"],
  role: ["team role", "role"],
  track: ["track"],
  status: ["registration status", "status"],
  regId: [
    "participant id",
    "registration id",
    "reg id",
    "regid",
    "registration number",
    "reg number",
  ],
};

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
  const lowered = headers.map((h) => String(h).trim().toLowerCase());
  const defaults = Object.fromEntries(
    Object.entries(HEADER_ALIASES).map(([key, titles]) => [
      key,
      lowered.findIndex((h) => titles.includes(h)),
    ]),
  );
  return { headers, rows, defaults };
}

const MAPPING_KEYS = ["name", "email", "team", "role", "track", "status", "regId"];

// Normalize a client mapping: integer column indexes inside the header row,
// everything else (including -1) means unmapped.
function normalizeMapping(csv, mapping) {
  const source = mapping && typeof mapping === "object" ? mapping : csv.defaults;
  const map = {};
  for (const key of MAPPING_KEYS) {
    const raw = source[key];
    const value =
      typeof raw === "string" && /^-?\d+$/.test(raw.trim())
        ? Number(raw)
        : raw;
    map[key] =
      Number.isInteger(value) && value >= 0 && value < csv.headers.length
        ? value
        : -1;
  }
  return map;
}

function mappingProblem(map) {
  if (map.name < 0) return "Choose a name column.";
  if (map.email < 0 && map.regId < 0)
    return "Choose an email or registration ID column to identify participants.";
  return null;
}

// Analyze a CSV against the existing roster without writing anything.
// Identity: a row with a registration ID is keyed by sha256('reg:'+lower(regId));
// otherwise by the legacy sha256(email). An existing record is reused (merged,
// keeping card/entered) when the registration ID or email matches it uniquely,
// so shared emails with distinct registration IDs all import: the first such
// row may reuse the legacy email-keyed record, later rows create their own.
// Safe reimport: unmapped team/role/track/status preserve existing values.
export function analyzeImport(csv, mapping, existing = [], options = {}) {
  // Ids known to have come from a previous import (rosterRows). Legacy
  // records have no origin field; new records carry origin import/manual.
  const importedIds = options.importedIds ? new Set(options.importedIds) : null;
  const map = normalizeMapping(csv, mapping);
  const problem = mappingProblem(map);
  if (problem)
    return { problem, map, people: [], skipped: 0, skippedRows: [], missingIds: [], missingPeople: [], diff: null };

  const byId = new Map(existing.map((p) => [p.id, p]));
  const byRegId = new Map();
  const byEmail = new Map();
  for (const person of existing) {
    const reg = String(person.regId || "").trim().toLowerCase();
    if (reg) byRegId.set(reg, [...(byRegId.get(reg) || []), person]);
    const mail = String(person.email || "").trim().toLowerCase();
    if (mail) byEmail.set(mail, [...(byEmail.get(mail) || []), person]);
  }

  const people = [];
  const skippedRows = [];
  const claimed = new Set(); // ids already taken by an earlier row
  const matchedIds = new Set();
  // Existing people a skipped row in THIS file refers to: never mark them
  // missing just because their row could not be imported.
  const protectedIds = new Set();
  let created = 0;
  let updated = 0;
  let becomingIneligible = 0;
  const imported = Date.now();

  csv.rows.forEach((row, position) => {
    const field = (key) =>
      map[key] >= 0 ? String(row[map[key]] ?? "").trim() : "";
    const name = field("name");
    const email = field("email").toLowerCase();
    const regId = field("regId");
    const skip = (reason, protect = []) => {
      for (const person of protect) protectedIds.add(person.id ?? person);
      skippedRows.push({ row: position + 2, reason, name, email });
    };

    const candidateId = regId ? regIdPersonId(regId) : emailPersonId(email);
    const emailMatches = email ? byEmail.get(email) || [] : [];
    const regMatches = regId
      ? byRegId.get(regId.toLowerCase()) || []
      : [];
    if (!regId && !email.includes("@"))
      return skip(
        email
          ? "Invalid email and no registration ID."
          : "Missing registration ID and email.",
        [...emailMatches, ...regMatches],
      );
    // An email-only row cannot be told apart when several participants share
    // that email; require the registration ID instead of merging wrongly.
    if (!regId && emailMatches.length > 1)
      return skip(
        "Email is shared by multiple participants; import with a registration ID column.",
        emailMatches,
      );

    let prior = null;
    const candidate = byId.get(candidateId);
    if (candidate && !claimed.has(candidate.id)) {
      // The email-keyed legacy record may now belong to a registration that
      // reused it; an email-only row for a different person must not merge.
      const priorReg = String(candidate.regId || "").trim().toLowerCase();
      if (regId || !priorReg || emailMatches.length <= 1) prior = candidate;
    }
    if (!prior && regId) {
      const matches = (byRegId.get(regId.toLowerCase()) || []).filter(
        (p) => !claimed.has(p.id),
      );
      if (matches.length === 1) prior = matches[0];
    }
    if (!prior && email && emailMatches.length === 1) {
      const match = emailMatches[0];
      const priorReg = String(match.regId || "").trim().toLowerCase();
      // Never merge into a different registration that shares the email.
      if (
        !claimed.has(match.id) &&
        (!priorReg || !regId || priorReg === regId.toLowerCase())
      )
        prior = match;
    }

    const id = prior ? prior.id : candidateId;
    if (claimed.has(id))
      return skip(
        regId
          ? "Duplicate registration ID in this CSV."
          : "Duplicate email in this CSV.",
        [id],
      );
    // A fresh candidate id that already exists but was not reusable (claimed
    // by an earlier row, or a different registration) must not overwrite it.
    if (!prior && byId.has(id))
      return skip(
        "This row matches an existing participant who was already matched by another row.",
        [id, ...emailMatches, ...regMatches],
      );
    claimed.add(id);
    if (prior) matchedIds.add(prior.id);

    const mappedOr = (key, priorValue) =>
      map[key] >= 0 ? field(key) : priorValue || "";
    const approved =
      map.status >= 0
        ? ELIGIBLE.has(field("status").toLowerCase())
        : prior
          ? !!prior.approved
          : true;
    if (prior) {
      updated++;
      if (prior.approved && !approved) becomingIneligible++;
    } else created++;

    people.push({
      id,
      origin: "import",
      source: { id, headers: csv.headers, row, position, imported },
      name: name || prior?.name || email || regId,
      email: email || prior?.email || "",
      team: mappedOr("team", prior?.team),
      role: mappedOr("role", prior?.role),
      track: mappedOr("track", prior?.track),
      regId: regId || prior?.regId || "",
      approved,
    });
  });

  // Only people who came from a previous import can be "missing" from this
  // file. Walk-ins/manual adds are never marked, and neither is anyone a
  // skipped row in this file refers to.
  const cameFromImport = (p) =>
    p.origin === "import" ||
    (p.origin !== "manual" && !!importedIds?.has(p.id));
  const missingPeople = existing
    .filter(
      (p) =>
        p.approved &&
        !matchedIds.has(p.id) &&
        !protectedIds.has(p.id) &&
        cameFromImport(p),
    )
    .map((p) => ({
      id: p.id,
      name: String(p.name || ""),
      email: String(p.email || ""),
      team: String(p.team || ""),
      regId: String(p.regId || ""),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const missingIds = missingPeople.map((p) => p.id);
  return {
    problem: null,
    map,
    people,
    skipped: skippedRows.length,
    skippedRows,
    missingIds,
    missingPeople,
    diff: {
      new: created,
      updated,
      becomingIneligible,
      missing: missingIds.length,
      skipped: skippedRows.length,
    },
  };
}

// Back-compatible wrapper: throws on an unusable mapping.
export function peopleFromCsv(csv, mapping, existing = []) {
  const result = analyzeImport(csv, mapping, existing);
  if (result.problem) throw new Error(result.problem);
  return result;
}

export async function savePeople(store, people, markMissingIds = []) {
  for (let i = 0; i < people.length; i += 200)
    await store.transaction((tx) => {
      for (const { source, ...person } of people.slice(i, i + 200)) {
        // Merge-set: card/assigned/entered on an existing record survive.
        tx.set("people", person.id, person);
        tx.set("rosterRows", person.id, source);
      }
    });
  for (let i = 0; i < markMissingIds.length; i += 200)
    await store.transaction((tx) => {
      for (const id of markMissingIds.slice(i, i + 200))
        tx.set("people", id, { approved: false });
    });
}
