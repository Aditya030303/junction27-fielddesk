// Scan-desk flow: assign/unassign/reassign, void cards, pickup rules
// (duplicate, eligibility, closed activity, undo), walk-ins and edits.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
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
  DELETION_CODE,
} from "./helpers.mjs";

let server;
let organizer;

before(async () => {
  server = await startServer({ DELETION_CODE });
  organizer = await loggedIn(server.base, ORGANIZER_CODE);
});

after(async () => {
  await server?.stop();
});

async function freshWorkspace(name) {
  const id = await makeWorkspace(organizer, name);
  return organizer.with({ workspace: id });
}

// Import approved people: [{ name, email, track, status? }]
async function importPeople(client, rows) {
  const csv = toCsv(
    ["Participant ID", "Name", "Email", "Team", "Track", "Registration status"],
    rows.map((r, i) => [
      r.regId ?? `J27-9${String(i).padStart(2, "0")}`,
      r.name,
      r.email,
      r.team ?? "Alpha",
      r.track ?? "AI",
      r.status ?? "Approved",
    ]),
  );
  const map = mapping({ regId: 0, name: 1, email: 2, team: 3, track: 4, status: 5 });
  const res = await client.post("/api/import", { csv, mapping: map });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.saved, rows.length, res.text);
  const { people } = await workspacePeople(client);
  return Object.fromEntries(rows.map((r) => [r.name, personByName(people, r.name)]));
}

async function makeCards(client, count) {
  const res = await client.post("/api/batches", { count, format: "qr" });
  assert.ok([200, 201].includes(res.status), res.text);
  const codes = res.json.codes ?? res.json.batch?.codes;
  assert.ok(
    Array.isArray(codes) && codes.length === count,
    "batch creation should return its card codes: " + res.text,
  );
  return codes;
}

async function makeActivity(client, body) {
  const res = await client.post("/api/activities", body);
  assert.ok([200, 201].includes(res.status), res.text);
  const activity = unwrapActivity(res.json);
  assert.ok(activity?.id, "activity should have an id: " + res.text);
  return activity;
}

async function activityCount(client, activityId) {
  const { activities } = await workspacePeople(client);
  const activity = activities.find((a) => a.id === activityId);
  assert.ok(activity, "activity should be listed in the workspace");
  return activity.count;
}

test("assign, unassign and reassign a card", async () => {
  const client = await freshWorkspace("Assign Flow");
  const people = await importPeople(client, [
    { name: "Ira Bose", email: "ira@example.com" },
    { name: "Jay Lal", email: "jay@example.com" },
  ]);
  const [card] = await makeCards(client, 2);

  let res = await client.post("/api/assign", { card, person: people["Ira Bose"].id });
  assert.equal(res.status, 200, res.text);
  let scan = await client.get(`/api/cards/${card}`);
  assert.equal(scan.json.person?.id, people["Ira Bose"].id);

  res = await client.post("/api/unassign", { card });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json?.ok, true);
  scan = await client.get(`/api/cards/${card}`);
  assert.equal(scan.json.person ?? null, null, "unassigned card scans as unassigned");
  const { people: afterUnassign } = await workspacePeople(client);
  assert.ok(!personByName(afterUnassign, "Ira Bose").card, "person's card is cleared");

  res = await client.post("/api/assign", { card, person: people["Jay Lal"].id });
  assert.equal(res.status, 200, res.text);
  scan = await client.get(`/api/cards/${card}`);
  assert.equal(scan.json.person?.id, people["Jay Lal"].id, "card can be reassigned");
});

test("void card scans as void and cannot be assigned or used for pickup", async () => {
  const client = await freshWorkspace("Void Card");
  const people = await importPeople(client, [
    { name: "Kavya Sen", email: "kavya@example.com" },
  ]);
  const [card] = await makeCards(client, 2);
  const activity = await makeActivity(client, { name: "Lunch", eligibilityType: "all" });

  const res = await client.post("/api/void", { card });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json?.ok, true);

  const scan = await client.get(`/api/cards/${card}`);
  assert.equal(scan.status, 200, scan.text);
  assert.equal(scan.json.card?.void, true, "scan must show the card as void");

  const assign = await client.post("/api/assign", {
    card,
    person: people["Kavya Sen"].id,
  });
  assert.equal(assign.status, 409, assign.text);

  const pickup = await client.post("/api/pickup", { card, activity: activity.id });
  assert.equal(pickup.status, 409, pickup.text);
});

test("pickup: duplicate is idempotent, eligibility and closed activity block, undo allows pickup again", async () => {
  const client = await freshWorkspace("Pickup Rules");
  const people = await importPeople(client, [
    { name: "Lata Rao", email: "lata@example.com", track: "AI" },
    { name: "Manoj Das", email: "manoj@example.com", track: "Web" },
    { name: "Nina Pillai", email: "nina@example.com", track: "AI" },
  ]);
  const [cardLata, cardManoj, cardNina] = await makeCards(client, 3);
  for (const [card, name] of [
    [cardLata, "Lata Rao"],
    [cardManoj, "Manoj Das"],
    [cardNina, "Nina Pillai"],
  ]) {
    const res = await client.post("/api/assign", { card, person: people[name].id });
    assert.equal(res.status, 200, res.text);
  }
  // Lata and Manoj enter the venue; Nina does not.
  for (const card of [cardLata, cardManoj]) {
    const res = await client.post("/api/entry", { card });
    assert.equal(res.status, 200, res.text);
  }

  const lunch = await makeActivity(client, { name: "Lunch", eligibilityType: "all" });
  assert.equal(lunch.open, true, "new activities start open");
  assert.equal(lunch.eligibility?.type, "all");
  const enteredOnly = await makeActivity(client, {
    name: "Entered only kit",
    eligibilityType: "entered",
  });
  const aiOnly = await makeActivity(client, {
    name: "AI track kit",
    eligibilityType: "track",
    track: "AI",
  });
  const closed = await makeActivity(client, { name: "Closed kit", eligibilityType: "all" });
  const closeRes = await client.post(`/api/activities/${closed.id}/update`, {
    open: false,
  });
  assert.equal(closeRes.status, 200, closeRes.text);
  assert.equal(unwrapActivity(closeRes.json).open, false);

  // Duplicate pickup is idempotent and counted once.
  let res = await client.post("/api/pickup", { card: cardLata, activity: lunch.id });
  assert.equal(res.status, 200, res.text);
  res = await client.post("/api/pickup", { card: cardLata, activity: lunch.id });
  assert.equal(res.status, 200, "duplicate pickup should not error: " + res.text);
  assert.equal(await activityCount(client, lunch.id), 1, "duplicate must not double-count");

  // Entered-only eligibility blocks someone who has not entered.
  res = await client.post("/api/pickup", { card: cardNina, activity: enteredOnly.id });
  assert.ok([403, 409].includes(res.status), `entered-only block: ${res.status} ${res.text}`);
  res = await client.post("/api/pickup", { card: cardLata, activity: enteredOnly.id });
  assert.equal(res.status, 200, res.text);

  // Track eligibility blocks other tracks.
  res = await client.post("/api/pickup", { card: cardManoj, activity: aiOnly.id });
  assert.ok([403, 409].includes(res.status), `track block: ${res.status} ${res.text}`);
  res = await client.post("/api/pickup", { card: cardLata, activity: aiOnly.id });
  assert.equal(res.status, 200, res.text);

  // Closed activity blocks pickup.
  res = await client.post("/api/pickup", { card: cardLata, activity: closed.id });
  assert.ok([403, 409].includes(res.status), `closed block: ${res.status} ${res.text}`);
  assert.equal(await activityCount(client, closed.id), 0);

  // Undo the lunch pickup, then pick up again.
  res = await client.post("/api/undo-pickup", { card: cardLata, activity: lunch.id });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json?.ok, true);
  assert.equal(await activityCount(client, lunch.id), 0, "undo decrements the count");
  res = await client.post("/api/pickup", { card: cardLata, activity: lunch.id });
  assert.equal(res.status, 200, res.text);
  assert.equal(await activityCount(client, lunch.id), 1, "pickup after undo counts once");
});

test("manual walk-in without email can be added and edited; duplicate email is 409", async () => {
  const client = await freshWorkspace("Walk-ins");

  let res = await client.post("/api/people", {
    name: "Walk In Guest",
    team: "Walk-ins",
    role: "Guest",
    track: "AI",
    approved: true,
  });
  assert.ok([200, 201].includes(res.status), res.text);
  const walkIn = unwrapPerson(res.json);
  assert.ok(walkIn?.id, "walk-in should get an id: " + res.text);
  assert.equal(walkIn.name, "Walk In Guest");
  assert.ok(!walkIn.email, "walk-in has no email");

  res = await client.post(`/api/people/${walkIn.id}`, {
    name: "Walk In Guest Edited",
    email: "walkin@example.com",
    team: "Walk-ins",
    role: "Guest",
    track: "Web",
    approved: true,
  });
  assert.equal(res.status, 200, res.text);
  const edited = unwrapPerson(res.json);
  assert.equal(edited.name, "Walk In Guest Edited");
  assert.equal(edited.track, "Web");
  assert.equal(edited.email, "walkin@example.com");

  const { people } = await workspacePeople(client);
  assert.equal(personByName(people, "Walk In Guest Edited").track, "Web");

  res = await client.post("/api/people", {
    name: "Copy Cat",
    email: "walkin@example.com",
    team: "Walk-ins",
    role: "Guest",
    track: "AI",
    approved: true,
  });
  assert.equal(res.status, 409, "duplicate email add: " + res.text);
});
