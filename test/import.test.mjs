// Roster import: shared emails with Participant IDs, duplicate/skipped
// reporting, preview diff, safe reimport and markMissing.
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

test("shared email with distinct Participant IDs imports every member", async () => {
  const client = await freshWorkspace("Shared Email Import");
  const csv = toCsv(
    ["Participant ID", "Name", "Email", "Team", "Team role", "Track", "Registration status"],
    [
      ["J27-001", "Asha Verma", "team.shared@example.com", "Alpha", "Lead", "AI", "Approved"],
      ["J27-002", "Bala Rao", "team.shared@example.com", "Alpha", "Member", "AI", "Approved"],
      ["J27-003", "Chitra Nair", "chitra@example.com", "Alpha", "Member", "Web", "Pending"],
    ],
  );
  const map = mapping({ regId: 0, name: 1, email: 2, team: 3, role: 4, track: 5, status: 6 });

  const preview = await client.post("/api/import/preview", { csv, mapping: map });
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.json.count, 3);
  assert.ok(preview.json.diff, "preview should include a diff");
  assert.equal(preview.json.diff.new, 3);

  const res = await client.post("/api/import", { csv, mapping: map });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.saved, 3, res.text);
  assert.equal(res.json.skipped, 0, res.text);

  const { people } = await workspacePeople(client);
  assert.equal(people.length, 3);
  const asha = personByName(people, "Asha Verma");
  const bala = personByName(people, "Bala Rao");
  const chitra = personByName(people, "Chitra Nair");
  assert.notEqual(asha.id, bala.id, "shared-email members need distinct records");
  assert.equal(asha.email, "team.shared@example.com");
  assert.equal(bala.email, "team.shared@example.com");
  assert.equal(asha.regId, "J27-001");
  assert.equal(bala.regId, "J27-002");
  assert.equal(asha.track, "AI");
  assert.equal(asha.approved, true);
  assert.equal(chitra.approved, false, "Pending status is not eligible");
});

test("duplicate and invalid rows are skipped with reasons", async () => {
  const client = await freshWorkspace("Skipped Rows Import");
  const csv = toCsv(
    ["Name", "Email", "Participant ID"],
    [
      ["Dev Patel", "dev@example.com", "J27-101"],
      ["Dev Patel Again", "dev@example.com", "J27-101"], // duplicate Participant ID
      ["No Identity", "not-an-email", ""], // no usable email or Participant ID
      ["Esha Khan", "esha@example.com", ""],
      ["Esha Clone", "esha@example.com", ""], // duplicate email, no Participant ID
    ],
  );
  const map = mapping({ name: 0, email: 1, regId: 2 });

  const res = await client.post("/api/import", { csv, mapping: map });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.saved, 2, res.text);
  assert.equal(res.json.skipped, 3, res.text);
  assert.ok(Array.isArray(res.json.skippedRows), "skippedRows should be reported");
  assert.equal(res.json.skippedRows.length, 3, JSON.stringify(res.json.skippedRows));
  for (const skipped of res.json.skippedRows) {
    assert.equal(typeof skipped.reason, "string");
    assert.ok(skipped.reason.length > 0, "each skipped row needs a reason");
  }
  assert.ok(
    res.json.skippedRows.some((s) => /duplicat|already/i.test(s.reason)),
    "at least one reason should call out the duplicate: " +
      JSON.stringify(res.json.skippedRows),
  );

  const { people } = await workspacePeople(client);
  assert.equal(people.length, 2);
});

test("safe reimport preserves approved/team/track and markMissing makes missing people ineligible", async () => {
  const client = await freshWorkspace("Safe Reimport");
  const fullHeaders = ["Participant ID", "Name", "Email", "Team", "Track", "Registration status"];
  const fullMap = mapping({ regId: 0, name: 1, email: 2, team: 3, track: 4, status: 5 });
  const first = toCsv(fullHeaders, [
    ["J27-201", "Farah Ali", "farah@example.com", "Alpha", "AI", "Approved"],
    ["J27-202", "Gopal Menon", "gopal@example.com", "Beta", "Web", "Pending"],
    ["J27-203", "Hema Iyer", "hema@example.com", "Gamma", "AI", "Approved"],
  ]);
  let res = await client.post("/api/import", { csv: first, mapping: fullMap });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.saved, 3, res.text);

  // Reimport a thinner export: team/track/status unmapped. Existing
  // values must survive, and a Pending person must stay ineligible.
  const thinHeaders = ["Participant ID", "Name", "Email"];
  const thinMap = mapping({ regId: 0, name: 1, email: 2 });
  const thin = toCsv(thinHeaders, [
    ["J27-201", "Farah Ali", "farah@example.com"],
    ["J27-202", "Gopal Menon", "gopal@example.com"],
    ["J27-203", "Hema Iyer", "hema@example.com"],
  ]);

  const preview = await client.post("/api/import/preview", { csv: thin, mapping: thinMap });
  assert.equal(preview.status, 200, preview.text);
  assert.ok(preview.json.diff, "preview should include a diff");
  for (const key of ["new", "updated", "becomingIneligible", "missing", "skipped"]) {
    assert.equal(typeof preview.json.diff[key], "number", `diff.${key} should be a count`);
  }
  assert.equal(preview.json.diff.new, 0);
  assert.equal(preview.json.diff.missing, 0);

  res = await client.post("/api/import", { csv: thin, mapping: thinMap });
  assert.equal(res.status, 200, res.text);

  let { people } = await workspacePeople(client);
  assert.equal(people.length, 3, "reimport must not duplicate people");
  const farah = personByName(people, "Farah Ali");
  const gopal = personByName(people, "Gopal Menon");
  assert.equal(farah.approved, true, "unmapped status must preserve approval");
  assert.equal(farah.team, "Alpha", "unmapped team must not be blanked");
  assert.equal(farah.track, "AI", "unmapped track must not be blanked");
  assert.equal(gopal.approved, false, "Pending person stays ineligible on reimport");
  assert.equal(gopal.team, "Beta", "unmapped team must not be blanked");

  // Now Hema disappears from the export. Preview should flag her as
  // missing, and importing with markMissing makes her ineligible.
  const withoutHema = toCsv(thinHeaders, [
    ["J27-201", "Farah Ali", "farah@example.com"],
    ["J27-202", "Gopal Menon", "gopal@example.com"],
  ]);
  const missingPreview = await client.post("/api/import/preview", {
    csv: withoutHema,
    mapping: thinMap,
  });
  assert.equal(missingPreview.status, 200, missingPreview.text);
  assert.equal(missingPreview.json.diff.missing, 1, JSON.stringify(missingPreview.json.diff));

  res = await client.post("/api/import", {
    csv: withoutHema,
    mapping: thinMap,
    markMissing: true,
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.markedMissing, 1, res.text);

  ({ people } = await workspacePeople(client));
  const hema = personByName(people, "Hema Iyer");
  assert.equal(hema.approved, false, "missing approved person becomes ineligible");
  assert.equal(personByName(people, "Farah Ali").approved, true);
});
