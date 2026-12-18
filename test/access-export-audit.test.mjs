// Volunteer data minimisation, organizer-only enforcement, CSV export
// safety, and the audit trail (timestamp, role, action, details).
import { test, before, after } from "node:test";
import { connect } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
  VOLUNTEER_CODE,
  DELETION_CODE,
} from "./helpers.mjs";

let server;
let organizer;
let volunteer;

before(async () => {
  server = await startServer({ DELETION_CODE });
  organizer = await loggedIn(server.base, ORGANIZER_CODE);
  volunteer = await loggedIn(server.base, VOLUNTEER_CODE);
});

after(async () => {
  await server?.stop();
});

async function freshWorkspace(name, org = organizer) {
  const id = await makeWorkspace(org, name);
  return { id, client: org.with({ workspace: id }) };
}

async function importOne(client, { name, email, track = "AI" }) {
  const csv = toCsv(
    ["Participant ID", "Name", "Email", "Team", "Track", "Registration status"],
    [["J27-301", name, email, "Alpha", track, "Approved"]],
  );
  const map = mapping({ regId: 0, name: 1, email: 2, team: 3, track: 4, status: 5 });
  const res = await client.post("/api/import", { csv, mapping: map });
  assert.equal(res.status, 200, res.text);
  const { people } = await workspacePeople(client);
  return personByName(people, name);
}

test("volunteer workspace has no people list and search masks email", async () => {
  const { id, client } = await freshWorkspace("Volunteer View");
  await importOne(client, { name: "Omar Sheikh", email: "omar.sheikh@example.com" });

  const vol = volunteer.with({ workspace: id });
  const ws = await vol.get("/api/workspace");
  assert.equal(ws.status, 200, ws.text);
  assert.equal(ws.json.people, null, "volunteers must not receive the full roster");
  assert.deepEqual(ws.json.batches, []);
  assert.equal(ws.json.role, "volunteer");
  assert.ok(Array.isArray(ws.json.activities));

  const search = await vol.get("/api/search?q=" + encodeURIComponent("Omar"));
  assert.equal(search.status, 200, search.text);
  assert.equal(search.json.results.length, 1, search.text);
  const hit = search.json.results[0];
  assert.equal(hit.name, "Omar Sheikh");
  assert.notEqual(hit.email, "omar.sheikh@example.com", "email must be masked");
  assert.ok(
    !String(hit.email).includes("omar.sheikh"),
    "masked email must not reveal the full local part: " + hit.email,
  );

  // The organizer still sees the real email in search.
  const orgSearch = await client.get("/api/search?q=" + encodeURIComponent("Omar"));
  assert.equal(orgSearch.status, 200, orgSearch.text);
  assert.equal(orgSearch.json.results[0].email, "omar.sheikh@example.com");
});

test("organizer-only endpoints reject volunteers with 403", async () => {
  const { id, client } = await freshWorkspace("Organizer Only");
  const person = await importOne(client, {
    name: "Priya Nair",
    email: "priya@example.com",
  });
  const batch = await client.post("/api/batches", { count: 1, format: "qr" });
  const card = (batch.json.codes ?? batch.json.batch?.codes)?.[0];
  assert.ok(card, "need a card code: " + batch.text);

  const vol = volunteer.with({ workspace: id });
  const attempts = [
    ["import", () => vol.post("/api/import", { csv: "Name,Email\nX,x@example.com", mapping: mapping({ name: 0, email: 1 }) })],
    ["batches", () => vol.post("/api/batches", { count: 1, format: "qr" })],
    ["people add", () => vol.post("/api/people", { name: "Nope", approved: true })],
    ["people edit", () => vol.post(`/api/people/${person.id}`, { name: "Nope" })],
    ["unassign", () => vol.post("/api/unassign", { card })],
    ["void", () => vol.post("/api/void", { card })],
    ["audit", () => vol.get("/api/audit")],
    ["activities create", () => vol.post("/api/activities", { name: "Nope", eligibilityType: "all" })],
    ["export", () => vol.get("/api/export.csv")],
  ];
  for (const [label, attempt] of attempts) {
    const res = await attempt();
    assert.equal(res.status, 403, `${label} should reject volunteers, got ${res.status}: ${res.text}`);
  }
});

test("export CSV escapes formula cells and includes Track, QR, entry and pickup columns", async () => {
  const { client } = await freshWorkspace("Export Safety");
  // Import without a Track column in the source CSV, with a name that
  // would be a spreadsheet formula if exported raw.
  const csv = toCsv(
    ["Participant ID", "Name", "Email", "Team", "Registration status"],
    [["J27-401", "=2+5+cmd", "formula@example.com", "Alpha", "Approved"]],
  );
  const map = mapping({ regId: 0, name: 1, email: 2, team: 3, status: 4 });
  let res = await client.post("/api/import", { csv, mapping: map });
  assert.equal(res.status, 200, res.text);

  const { people } = await workspacePeople(client);
  const person = personByName(people, "=2+5+cmd");
  // Give the person a track after import; the export must still carry it.
  res = await client.post(`/api/people/${person.id}`, {
    name: person.name,
    email: person.email,
    team: person.team,
    role: person.role ?? "",
    track: "Robotics",
    approved: true,
    regId: person.regId,
  });
  assert.equal(res.status, 200, res.text);

  const batch = await client.post("/api/batches", { count: 1, format: "qr" });
  const card = (batch.json.codes ?? batch.json.batch?.codes)?.[0];
  assert.ok(card, batch.text);
  res = await client.post("/api/assign", { card, person: person.id });
  assert.equal(res.status, 200, res.text);
  res = await client.post("/api/entry", { card });
  assert.equal(res.status, 200, res.text);
  const activityRes = await client.post("/api/activities", {
    name: "Export Lunch",
    eligibilityType: "all",
  });
  const activity = unwrapActivity(activityRes.json);
  res = await client.post("/api/pickup", { card, activity: activity.id });
  assert.equal(res.status, 200, res.text);

  const exported = await client.get("/api/export.csv");
  assert.equal(exported.status, 200, exported.text);
  const [headerLine] = exported.text.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const column of ["Track", "QR linked", "QR code", "Entered", "Export Lunch"]) {
    assert.ok(
      headerLine.includes(column),
      `export header should include "${column}": ${headerLine}`,
    );
  }
  assert.ok(exported.text.includes("Robotics"), "track value should be exported");
  assert.ok(
    exported.text.includes("\"'=2+5"),
    "formula cell must be escaped with a leading apostrophe:\n" + exported.text,
  );
  assert.ok(
    !exported.text.includes("\"=2+5"),
    "formula cell must not be exported raw:\n" + exported.text,
  );
});

test("audit records assign, pickup, import and person-add with role and timestamp", async () => {
  const { client } = await freshWorkspace("Audit Trail");

  const person = await importOne(client, {
    name: "Ravi Teja",
    email: "ravi@example.com",
  });
  let res = await client.post("/api/people", {
    name: "Sara Walkin",
    team: "Walk-ins",
    role: "Guest",
    track: "AI",
    approved: true,
  });
  assert.ok([200, 201].includes(res.status), res.text);
  assert.ok(unwrapPerson(res.json)?.id);

  const batch = await client.post("/api/batches", { count: 1, format: "qr" });
  const card = (batch.json.codes ?? batch.json.batch?.codes)?.[0];
  assert.ok(card, batch.text);
  res = await client.post("/api/assign", { card, person: person.id });
  assert.equal(res.status, 200, res.text);
  const activityRes = await client.post("/api/activities", {
    name: "Audit Lunch",
    eligibilityType: "all",
  });
  const activity = unwrapActivity(activityRes.json);
  res = await client.post("/api/pickup", { card, activity: activity.id });
  assert.equal(res.status, 200, res.text);

  const audit = await client.get("/api/audit");
  assert.equal(audit.status, 200, audit.text);
  assert.ok(Array.isArray(audit.json.entries), audit.text);
  const types = audit.json.entries.map((e) => e.type);
  for (const type of ["assign", "pickup", "import", "person-add"]) {
    assert.ok(types.includes(type), `audit should contain a ${type} entry, got ${types}`);
  }
  for (const type of ["assign", "pickup", "import", "person-add"]) {
    const entry = audit.json.entries.find((e) => e.type === type);
    assert.equal(entry.role, "organizer");
    assert.equal(typeof entry.time, "number", `${type} entry should carry a timestamp`);
    assert.equal(typeof entry.detail, "string");
  }
  for (const entry of audit.json.entries)
    assert.ok(!("desk" in entry), "audit entries must not carry a desk field: " + JSON.stringify(entry));
  // Newest first.
  const times = audit.json.entries.map((e) => e.time).filter((t) => typeof t === "number");
  const sorted = [...times].sort((a, b) => b - a);
  assert.deepEqual(times, sorted, "audit entries should be newest first");

  const filtered = await client.get("/api/audit?type=pickup");
  assert.equal(filtered.status, 200, filtered.text);
  assert.ok(filtered.json.entries.length >= 1);
  assert.ok(
    filtered.json.entries.every((e) => e.type === "pickup"),
    "type filter should return only pickup entries",
  );
});

// Older versions recorded a per-device desk label from an X-Desk header.
// The header is now ignored entirely: even a hostile or non-ASCII value
// must not break the request or leak into the audit trail, and entries
// written before the change (still carrying the old field) must list
// normally with the field stripped.
test("weird legacy X-Desk header is ignored and old audit entries list without a desk field", async () => {
  const { id, client } = await freshWorkspace("Legacy Header");

  // Seed a pre-redesign audit entry, desk field and all, straight into the
  // local store the way an upgraded production database would still hold it.
  const legacyId = Date.now() + "-legacy0001";
  const db = new DatabaseSync(join(server.dataDir, "desk.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.prepare("INSERT INTO docs VALUES (?, ?, ?)").run(
      "eventAudit",
      legacyId,
      JSON.stringify({
        id: legacyId,
        time: Date.now(),
        type: "assign",
        role: "organizer",
        desk: "Gate A",
        detail: "Legacy entry from before the redesign.",
        person: null,
        personName: null,
        card: null,
        activity: null,
        activityName: null,
      }),
    );
  } finally {
    db.close();
  }

  // Hostile ASCII value through the normal client.
  const hostile = client.with({
    headers: { "x-desk": 'Gate <script>alert(1)</script> "quoted"' },
  });
  let res = await hostile.post("/api/activities", {
    name: "Legacy Header Lunch",
    eligibilityType: "all",
  });
  assert.ok([200, 201].includes(res.status), res.text);

  // Emoji value: fetch/Headers reject non-Latin-1 header values, so send
  // the request over a raw socket with the header as UTF-8 bytes, the way
  // a stale browser tab or another client could put it on the wire.
  const body = JSON.stringify({
    name: "Emoji Header Snack",
    eligibilityType: "all",
  });
  const raw = await new Promise((resolve, reject) => {
    const socket = connect(server.port, "127.0.0.1");
    const chunks = [];
    socket.setTimeout(5000, () => socket.destroy(new Error("raw request timed out")));
    socket.on("error", reject);
    socket.on("data", (chunk) => chunks.push(chunk));
    socket.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    socket.on("connect", () => {
      socket.end(
        "POST /api/activities HTTP/1.1\r\n" +
          "Host: 127.0.0.1\r\n" +
          "Connection: close\r\n" +
          "Content-Type: application/json\r\n" +
          "Content-Length: " + Buffer.byteLength(body) + "\r\n" +
          "Cookie: " + client.cookie + "\r\n" +
          "X-Workspace: " + id + "\r\n" +
          "X-Desk: 🚀💥 Desk ١٢٣\r\n" +
          "\r\n" +
          body,
        "utf8",
      );
    });
  });
  const status = Number(raw.split(" ")[1]);
  assert.ok([200, 201].includes(status), "emoji X-Desk request failed:\n" + raw);

  res = await client.get("/api/audit?limit=200");
  assert.equal(res.status, 200, res.text);
  for (const entry of res.json.entries) {
    assert.ok(!("desk" in entry), "audit entry leaked a desk field: " + JSON.stringify(entry));
    assert.ok(
      !String(entry.detail).includes("🚀") && !String(entry.detail).includes("<script>"),
      "ignored header value leaked into audit detail: " + JSON.stringify(entry),
    );
  }
  const legacy = res.json.entries.find((e) => e.id === legacyId);
  assert.ok(legacy, "legacy audit entry should still list");
  assert.equal(legacy.detail, "Legacy entry from before the redesign.");
  assert.equal(legacy.role, "organizer");
  const created = res.json.entries.filter((e) => e.type === "activity-create");
  assert.ok(created.length >= 2, "both header-carrying requests should be audited");
});
