// Shared harness for Fielddesk contract tests.
//
// Spawns `node server.mjs` on a random 32xx port with a throwaway
// LOCAL_DATA_DIR (SQLite), polls until it answers, and always kills the
// child and removes the temp dir on stop(). No new dependencies: the
// tests use node:test, node:assert and the global fetch.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ORGANIZER_CODE = "organizer-test-code-1";
export const VOLUNTEER_CODE = "volunteer-test-code-1";
export const DELETION_CODE = "deletion-test-code-1";

const root = fileURLToPath(new URL("..", import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Env vars that must never leak from the developer/CI shell into a test
// server. Overrides passed to startServer() are applied after this clean.
const STRIPPED = [
  "VERCEL",
  "NODE_ENV",
  "FIREBASE_PROJECT_ID",
  "GCP_AUDIENCE",
  "ORGANIZER_CODE",
  "VOLUNTEER_CODE",
  "DELETION_CODE",
  "LOGIN_RATE_LIMIT",
  "DELETION_RATE_LIMIT",
  "LOCAL_DATA_DIR",
  "PORT",
  "HOST",
];

async function waitForServer(child, base, getLog) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return false;
    try {
      // Any HTTP response means the server is up, even a 401/404/503
      // (config-rejection instances must still boot and answer).
      await fetch(base + "/api/session", {
        signal: AbortSignal.timeout(1000),
      });
      return child.exitCode === null;
    } catch {
      await sleep(100);
    }
  }
  throw new Error("Server did not start in time.\n" + getLog());
}

export async function startServer(overrides = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "fielddesk-test-"));
  const env = { ...process.env };
  for (const key of STRIPPED) delete env[key];
  Object.assign(env, {
    HOST: "127.0.0.1",
    LOCAL_DATA_DIR: dataDir,
    ORGANIZER_CODE,
    VOLUNTEER_CODE,
  });
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
    else env[key] = String(value);
  }

  let lastLog = "";
  for (let attempt = 0; attempt < 10; attempt++) {
    const port = 3200 + Math.floor(Math.random() * 100);
    const base = `http://127.0.0.1:${port}`;
    let log = "";
    const child = spawn(process.execPath, ["server.mjs"], {
      cwd: root,
      env: { ...env, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    const up = await waitForServer(child, base, () => log);
    if (up) {
      let stopped = false;
      return {
        base,
        port,
        dataDir,
        log: () => log,
        async stop() {
          if (stopped) return;
          stopped = true;
          if (child.exitCode === null) {
            child.kill("SIGTERM");
            const exited = new Promise((resolve) =>
              child.once("exit", resolve),
            );
            await Promise.race([exited, sleep(3000)]);
            if (child.exitCode === null) {
              child.kill("SIGKILL");
              await Promise.race([exited, sleep(2000)]);
            }
          }
          await rm(dataDir, { recursive: true, force: true });
        },
      };
    }
    lastLog = log;
    // Port collision (or early crash): retry on a fresh port. A genuine
    // crash will fail every attempt and surface with its log below.
    await sleep(150);
  }
  await rm(dataDir, { recursive: true, force: true });
  throw new Error("Server failed to start after retries.\n" + lastLog);
}

// Minimal cookie-aware API client. One client = one staff session and an
// optional workspace (X-Workspace). `headers` carries any extra raw headers
// a test wants to send (for example a legacy header the API must ignore).
export class Client {
  constructor(base, { cookie = "", workspace = null, headers = {} } = {}) {
    this.base = base;
    this.cookie = cookie;
    this.workspace = workspace;
    this.headers = headers;
  }

  with({ workspace = this.workspace, headers = this.headers } = {}) {
    return new Client(this.base, { cookie: this.cookie, workspace, headers });
  }

  async request(method, path, body) {
    const headers = { ...this.headers };
    if (this.cookie) headers.cookie = this.cookie;
    if (this.workspace) headers["x-workspace"] = this.workspace;
    const init = { method, headers, redirect: "manual" };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const res = await fetch(this.base + path, init);
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const pair = line.split(";")[0];
      if (pair.startsWith("desk=") && pair.length > 5) this.cookie = pair;
      if (pair === "desk=") this.cookie = "";
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Non-JSON (CSV export, HTML) is returned via .text.
    }
    return { status: res.status, json, text, headers: res.headers };
  }

  get(path) {
    return this.request("GET", path);
  }

  post(path, body = {}) {
    return this.request("POST", path, body);
  }

  async login(code) {
    const res = await this.post("/api/login", { code });
    return res;
  }
}

export async function loggedIn(base, code, options) {
  const client = new Client(base, options);
  const res = await client.login(code);
  if (res.status !== 200)
    throw new Error(
      `Login failed (${res.status}): ${res.text} [code role setup broken?]`,
    );
  return client;
}

// Create an isolated workspace so tests sharing one server instance do
// not see each other's people/cards/activities.
export async function makeWorkspace(organizer, name) {
  const res = await organizer.post("/api/events", { name });
  if (![200, 201].includes(res.status) || !res.json?.id)
    throw new Error(
      `Workspace create failed (${res.status}): ${res.text}`,
    );
  return res.json.id;
}

export function toCsv(headers, rows) {
  const cell = (value) => {
    const text = String(value ?? "");
    return /[",\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  return [headers, ...rows].map((row) => row.map(cell).join(",")).join("\n");
}

// Full mapping object with every contract key; -1 means unmapped.
export function mapping(partial) {
  return {
    name: -1,
    email: -1,
    team: -1,
    role: -1,
    track: -1,
    status: -1,
    regId: -1,
    ...partial,
  };
}

export async function workspacePeople(client) {
  const res = await client.get("/api/workspace");
  if (res.status !== 200)
    throw new Error(`GET /api/workspace failed (${res.status}): ${res.text}`);
  return res.json;
}

export function personByName(people, name) {
  const person = (people ?? []).find((p) => p.name === name);
  if (!person)
    throw new Error(
      `Person "${name}" not in workspace people: ${JSON.stringify(
        (people ?? []).map((p) => p.name),
      )}`,
    );
  return person;
}

// POST /api/people and the edit endpoint return the person, possibly
// wrapped as { person }. Accept either shape.
export function unwrapPerson(json) {
  return json?.person ?? json;
}
export function unwrapActivity(json) {
  return json?.activity ?? json;
}
