// Auth hardening: login rate limiting, hosted config rejection,
// deletion-code gating, health endpoint and JSON 404s.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  startServer,
  Client,
  loggedIn,
  makeWorkspace,
  ORGANIZER_CODE,
  VOLUNTEER_CODE,
  DELETION_CODE,
} from "./helpers.mjs";

let normal; // distinct codes + DELETION_CODE set
let rateLimited; // LOGIN_RATE_LIMIT=3
let sameCodeHosted; // NODE_ENV=production, organizer === volunteer
let shortCodeHosted; // NODE_ENV=production, organizer code too short
let sameCodeLocal; // both env codes set and equal, not hosted
let noDeletion; // no DELETION_CODE

before(async () => {
  normal = await startServer({ DELETION_CODE });
  rateLimited = await startServer({ LOGIN_RATE_LIMIT: 3 });
  sameCodeHosted = await startServer({
    NODE_ENV: "production",
    ORGANIZER_CODE: "shared-hosted-code",
    VOLUNTEER_CODE: "shared-hosted-code",
  });
  shortCodeHosted = await startServer({
    NODE_ENV: "production",
    ORGANIZER_CODE: "short",
    VOLUNTEER_CODE,
  });
  sameCodeLocal = await startServer({
    ORGANIZER_CODE: "identical-local-code",
    VOLUNTEER_CODE: "identical-local-code",
  });
  noDeletion = await startServer({ DELETION_CODE: undefined });
});

after(async () => {
  await Promise.all(
    [normal, rateLimited, sameCodeHosted, shortCodeHosted, sameCodeLocal, noDeletion]
      .filter(Boolean)
      .map((s) => s.stop()),
  );
});

test("health reports ok on a correctly configured server", async () => {
  const res = await new Client(normal.base).get("/api/health");
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json?.ok, true);
  assert.equal(res.json?.config, "ok");
});

test("unknown /api/* route returns a JSON 404", async () => {
  const organizer = await loggedIn(normal.base, ORGANIZER_CODE);
  const res = await organizer.get("/api/definitely-not-a-route");
  assert.equal(res.status, 404, res.text);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  assert.equal(typeof res.json?.error, "string");
  assert.ok(res.json.error.length > 0);
});

test("login failures are rate limited (LOGIN_RATE_LIMIT=3)", async () => {
  const client = new Client(rateLimited.base);
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    const res = await client.login("wrong-code-" + i);
    statuses.push(res.status);
    if (res.status === 429) break;
  }
  assert.equal(statuses[0], 401, `first wrong code should be 401, got ${statuses}`);
  assert.ok(
    statuses.includes(429),
    `expected a 429 within 6 wrong attempts, got ${statuses}`,
  );
  assert.ok(!statuses.includes(200));
});

test("hosted login is rejected with 503 when organizer and volunteer codes match", async () => {
  const res = await new Client(sameCodeHosted.base).login("shared-hosted-code");
  assert.equal(res.status, 503, res.text);
  assert.equal(typeof res.json?.error, "string");
});

test("hosted health reports the config error when codes match", async () => {
  const res = await new Client(sameCodeHosted.base).get("/api/health");
  const configBad = res.json?.config !== undefined && res.json.config !== "ok";
  assert.ok(
    res.status === 503 || configBad,
    `expected health 503 or config error, got ${res.status} ${res.text}`,
  );
  if (res.json?.config !== undefined) assert.notEqual(res.json.config, "ok");
});

test("hosted login is rejected with 503 when a code is shorter than 8 characters", async () => {
  const short = await new Client(shortCodeHosted.base).login("short");
  assert.equal(short.status, 503, short.text);
  // A broken config blocks login entirely, even with the valid code.
  const volunteer = await new Client(shortCodeHosted.base).login(VOLUNTEER_CODE);
  assert.equal(volunteer.status, 503, volunteer.text);
});

test("identical organizer/volunteer codes are rejected even outside hosted mode", async () => {
  const res = await new Client(sameCodeLocal.base).login("identical-local-code");
  assert.equal(res.status, 503, res.text);
});

test("workspace deletion is disabled without DELETION_CODE", async () => {
  const organizer = await loggedIn(noDeletion.base, ORGANIZER_CODE);
  const id = await makeWorkspace(organizer, "No Deletion Event");
  const res = await organizer.post(`/api/events/${id}/delete`, {
    password: "anything-at-all",
    name: "No Deletion Event",
  });
  assert.ok(res.status >= 400, `expected an error, got ${res.status} ${res.text}`);
  assert.match(
    res.json?.error ?? "",
    /delet|disabled|not configured|DELETION_CODE/i,
    "error should clearly say deletion is disabled",
  );
  const events = await organizer.get("/api/events");
  assert.ok(
    events.json.some((e) => e.id === id),
    "workspace must still exist after a disabled deletion attempt",
  );
});

test("workspace deletion works with the correct DELETION_CODE and rejects a wrong one", async () => {
  const organizer = await loggedIn(normal.base, ORGANIZER_CODE);
  const id = await makeWorkspace(organizer, "Disposable Event");

  const wrong = await organizer.post(`/api/events/${id}/delete`, {
    password: "not-the-deletion-code",
    name: "Disposable Event",
  });
  assert.ok(wrong.status >= 400, `wrong code: got ${wrong.status} ${wrong.text}`);
  let events = await organizer.get("/api/events");
  assert.ok(events.json.some((e) => e.id === id), "wrong code must not delete");

  const right = await organizer.post(`/api/events/${id}/delete`, {
    password: DELETION_CODE,
    name: "Disposable Event",
  });
  assert.equal(right.status, 200, right.text);
  assert.equal(right.json?.ok, true);
  events = await organizer.get("/api/events");
  assert.ok(
    !events.json.some((e) => e.id === id && e.state === "open"),
    "deleted workspace must no longer be listed as open",
  );
});
