// Regression tests for the backend fix PR: mark-missing protection,
// volunteer card-code/email minimisation, undo pickup after void/unassign,
// export reflecting corrections, stale-workspace race guard, and
// case-insensitive track eligibility.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  startServer,
  loggedIn,
  makeWorkspace,
  toCsv,
  mapping,
  workspacePeople,
  personByName,
  unwrapPerson,
  unwrapActivity,
  ORGANIZER_CODE,
  VOLUNTEER_CODE,
} from "./helpers.mjs";

let server;
let organizer;
let volunteer;

before(async () => {
  server = await startServer();
  organizer = await loggedIn(server.base, ORGANIZER_CODE);
  volunteer = await loggedIn(server.base, VOLUNTEER_CODE);
});

after(async () => {
  await server?.stop();
});

async function freshWorkspace(name) {
  const id = await makeWorkspace(organizer, name);
  return { id, client: organizer.with({ workspace: id }) };
}

const HEADERS = ["Participant ID", "Name", "Email", "Team", "Track", "Registration status"];
const MAP = mapping({ regId: 0, name: 1, email: 2, team: 3, track: 4, status: 5 });

async function importRows(client, rows, extra = {}) {
  const res = await client.post("/api/import", {
    csv: toCsv(HEADERS, rows),
    mapping: MAP,
    ...extra,
  });
  assert.equal(res.status, 200, res.text);
  return res;
}

async function makeCard(client) {
  const batch = await client.post("/api/batches", { count: 1, format: "qr" });
  assert.equal(batch.status, 200, batch.text);
  const code = (batch.json.codes ?? batch.json.batch?.codes)?.[0];
  assert.ok(code, "need a card code: " + batch.text);
  return code;
}

test("markMissing never marks walk-ins or skipped rows, preview lists names", async () => {
  const { client } = await freshWorkspace("Mark Missing Guard");
  await importRows(client, [
    ["J27-401", "Asha Rao", "shared@example.com", "Alpha", "AI", "Approved"],
    ["J27-402", "Bala Rao", "shared@example.com", "Alpha", "AI", "Approved"],
    ["J27-403", "Chetan Das", "chetan@example.com", "Beta", "Web", "Approved"],
    ["J27-404", "Divya Nair", "divya@example.com", "Gamma", "AI", "Approved"],
  ]);
  const walk = await client.post("/api/people", {
    name: "Walk In Guest",
    team: "Guest",
    approved: true,
  });
  assert.equal(walk.status, 200, walk.text);

  // Second file: shared-email row is skipped (protects Asha+Bala), Chetan
  // is present, Divya is genuinely missing, walk-in is not in any file.
  const thinHeaders = ["Name", "Email"];
  const thinMap = mapping({ name: 0, email: 1 });
  const csv = toCsv(thinHeaders, [
    ["Asha Rao", "shared@example.com"],
    ["Chetan Das", "chetan@example.com"],
  ]);
  const preview = await client.post("/api/import/preview", { csv, mapping: thinMap });
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.json.diff.missing, 1, preview.text);
  assert.deepEqual(
    (preview.json.missingPeople || []).map((p) => p.name),
    ["Divya Nair"],
    "preview must list exactly who would be marked missing",
  );
  assert.equal(preview.json.missingPeople[0].regId, "J27-404");

  const res = await client.post("/api/import", {
    csv,
    mapping: thinMap,
    markMissing: true,
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.markedMissing, 1, res.text);

  const { people } = await workspacePeople(client);
  assert.equal(personByName(people, "Divya Nair").approved, false);
  assert.equal(personByName(people, "Walk In Guest").approved, true, "walk-in must stay eligible");
  assert.equal(personByName(people, "Asha Rao").approved, true, "skipped row must stay eligible");
  assert.equal(personByName(people, "Bala Rao").approved, true, "skipped shared-email member must stay eligible");
  assert.equal(personByName(people, "Chetan Das").approved, true);
});

test("volunteer search and card lookup expose no card code or full email", async () => {
  const { id, client } = await freshWorkspace("Volunteer Minimisation");
  await importRows(client, [
    ["J27-411", "Omar Sheikh", "omar.sheikh@example.com", "Alpha", "AI", "Approved"],
  ]);
  const { people } = await workspacePeople(client);
  const omar = personByName(people, "Omar Sheikh");
  const card = await makeCard(client);
  let res = await client.post("/api/assign", { card, person: omar.id, entered: true });
  assert.equal(res.status, 200, res.text);

  const vol = volunteer.with({ workspace: id });
  const search = await vol.get("/api/search?q=Omar");
  assert.equal(search.status, 200, search.text);
  assert.equal(search.json.results[0].card, null, "volunteer search must not return the card code");
  assert.ok(!search.text.includes(card), "card code must not appear anywhere in volunteer search");
  assert.ok(!search.text.includes("omar.sheikh@example.com"), "full email must not appear");

  const lookup = await vol.get("/api/cards/" + card);
  assert.equal(lookup.status, 200, lookup.text);
  assert.equal(lookup.json.person.name, "Omar Sheikh");
  assert.equal(lookup.json.person.card, null);
  assert.ok(!lookup.text.includes("omar.sheikh@example.com"), "card lookup must mask email for volunteers");
  assert.ok(!("lastPerson" in lookup.json.card), "volunteers must not see last holder");

  // Organizer views are unchanged.
  const orgSearch = await client.get("/api/search?q=Omar");
  assert.equal(orgSearch.json.results[0].card, card);
  assert.equal(orgSearch.json.results[0].email, "omar.sheikh@example.com");
  const orgLookup = await client.get("/api/cards/" + card);
  assert.equal(orgLookup.json.person.email, "omar.sheikh@example.com");
  assert.equal(orgLookup.json.person.card, card);
});

test("undo pickup works after void and after unassign, then pickup again", async () => {
  const { client } = await freshWorkspace("Undo After Void");
  await importRows(client, [
    ["J27-421", "Meera Joshi", "meera@example.com", "Alpha", "AI", "Approved"],
  ]);
  const { people } = await workspacePeople(client);
  const meera = personByName(people, "Meera Joshi");
  const actRes = await client.post("/api/activities", {
    name: "Lunch",
    eligibilityType: "all",
  });
  const lunch = unwrapActivity(actRes.json);

  const card1 = await makeCard(client);
  let res = await client.post("/api/assign", { card: card1, person: meera.id, entered: true });
  assert.equal(res.status, 200, res.text);
  res = await client.post("/api/pickup", { card: card1, activity: lunch.id });
  assert.equal(res.status, 200, res.text);

  // Void the card, then undo the pickup through the void card.
  res = await client.post("/api/void", { card: card1 });
  assert.equal(res.status, 200, res.text);
  const lookup = await client.get(`/api/cards/${card1}?activity=${lunch.id}`);
  assert.equal(lookup.status, 200, lookup.text);
  assert.equal(lookup.json.card.void, true);
  assert.equal(lookup.json.person?.name, "Meera Joshi", "organizer sees last holder of void card");
  assert.ok(lookup.json.pickup, "pickup still recorded before undo");

  res = await client.post("/api/undo-pickup", { card: card1, activity: lunch.id });
  assert.equal(res.status, 200, res.text);

  // Fresh card: pickup again must succeed (not stuck on already collected).
  const card2 = await makeCard(client);
  res = await client.post("/api/assign", { card: card2, person: meera.id });
  assert.equal(res.status, 200, res.text);
  res = await client.post("/api/pickup", { card: card2, activity: lunch.id });
  assert.equal(res.status, 200, res.text);
  assert.ok(!res.json.already, "pickup after undo must be a fresh pickup");

  // Unassign, then undo by person id directly.
  res = await client.post("/api/unassign", { card: card2 });
  assert.equal(res.status, 200, res.text);
  res = await client.post("/api/undo-pickup", { person: meera.id, activity: lunch.id });
  assert.equal(res.status, 200, res.text);

  const audit = await client.get("/api/audit?type=undo-pickup");
  assert.equal(audit.status, 200, audit.text);
  assert.ok(
    audit.json.entries.some((e) => /since voided/.test(e.detail)),
    "audit must note the undo happened after void: " + audit.text,
  );
});

test("export reflects participant corrections, keeps extra original columns", async () => {
  const { client } = await freshWorkspace("Export Corrections");
  const headers = [...HEADERS, "College"];
  const res = await client.post("/api/import", {
    csv: toCsv(headers, [
      ["J27-431", "Old Name", "old@example.com", "OldTeam", "AI", "Approved", "PCE Nagpur"],
    ]),
    mapping: MAP,
  });
  assert.equal(res.status, 200, res.text);
  const { people } = await workspacePeople(client);
  const person = personByName(people, "Old Name");

  const edit = await client.post(`/api/people/${person.id}`, {
    name: "Corrected Name",
    email: "corrected@example.com",
    team: "NewTeam",
    track: "Robotics",
    approved: false,
  });
  assert.equal(edit.status, 200, edit.text);
  assert.equal(unwrapPerson(edit.json).name, "Corrected Name");

  const exported = await client.get("/api/export.csv");
  assert.equal(exported.status, 200, exported.text);
  for (const expected of ["Corrected Name", "corrected@example.com", "NewTeam", "Robotics", "Ineligible", "PCE Nagpur"])
    assert.ok(exported.text.includes(expected), `export should include ${expected}:\n` + exported.text);
  for (const stale of ["Old Name", "old@example.com", "OldTeam"])
    assert.ok(!exported.text.includes(stale), `export must not keep stale ${stale}:\n` + exported.text);
});

test("track eligibility matching is case-insensitive", async () => {
  const { client } = await freshWorkspace("Track Case");
  await importRows(client, [
    ["J27-441", "Nina Patil", "nina@example.com", "Alpha", "AI", "Approved"],
  ]);
  const { people } = await workspacePeople(client);
  const nina = personByName(people, "Nina Patil");
  const actRes = await client.post("/api/activities", {
    name: "AI Kit",
    eligibilityType: "track",
    track: "ai",
  });
  const kit = unwrapActivity(actRes.json);
  const card = await makeCard(client);
  let res = await client.post("/api/assign", { card, person: nina.id, entered: true });
  assert.equal(res.status, 200, res.text);
  res = await client.post("/api/pickup", { card, activity: kit.id });
  assert.equal(res.status, 200, res.text);
});

test("workspace refresh ignores stale responses after switching events", async () => {
  const desk = await readFile(new URL("../public/desk.js", import.meta.url), "utf8");
  assert.match(desk, /refreshTicket\+\+/, "selectEvent must invalidate in-flight refreshes");
  assert.match(
    desk,
    /if \(ticket !== refreshTicket \|\| event !== currentEvent\) return;/,
    "refresh must drop responses for a previous workspace",
  );
});
