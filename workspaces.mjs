import { randomUUID, createHash, timingSafeEqual } from "node:crypto";
import { auditInTx } from "./audit.mjs";
import { createRateLimiter, envLimit, clientKey } from "./ratelimit.mjs";

const catalog = "eventWorkspaces";
// The original workspace keeps its production id; new installs create it as
// "Junction 2027". Existing records still named "Junction 27" are displayed
// as "Junction 2027" without rewriting the stored record.
const original = {
  id: "junction27",
  name: "Junction 2027",
  state: "open",
  created: 0,
};
export const displayName = (name) =>
  name === "Junction 27" ? "Junction 2027" : name;
const groups = [
  "people",
  "rosterRows",
  "cards",
  "batches",
  "activities",
  "pickups",
  "audit",
];
const bucket = (id, g) => (id === original.id ? g : "event_" + id + "_" + g);
const failure = (status, message) =>
  Object.assign(new Error(message), { status });
const assertOpen = (e) => {
  if (e?.state !== "open")
    throw failure(
      409,
      "This workspace is closed. Open Workspaces to choose an event.",
    );
};
const shown = (event) => ({ ...event, name: displayName(event.name) });

// Deletion attempts are rate limited per IP (default 5 per 15 minutes).
const deletionLimiter = createRateLimiter(15 * 60 * 1000);

export function installWorkspaces(app, organizer) {
  app.get("/api/events", async (req, res) => {
    let events = await req.db.list(catalog);
    if (!events.length) {
      await req.db.transaction(async (tx) => {
        if (!(await tx.get(catalog, original.id)))
          tx.create(catalog, original.id, original);
      });
      events = await req.db.list(catalog);
    }
    res.json(
      events
        .filter(
          (e) =>
            e.state === "open" ||
            (req.role === "organizer" && e.state === "deleting"),
        )
        .sort((a, b) => b.created - a.created)
        .map(shown),
    );
  });
  app.post("/api/events", organizer, async (req, res) => {
    const name = String(req.body.name || "").trim();
    if (!name || name.length > 80)
      throw failure(400, "Enter an event name of 1 to 80 characters.");
    const event = {
      id: randomUUID(),
      name,
      created: Date.now(),
      state: "open",
    };
    await req.db.transaction(async (tx) => {
      if (!(await tx.get(catalog, original.id)))
        tx.create(catalog, original.id, original);
      tx.create(catalog, event.id, event);
      auditInTx(
        tx,
        "workspace-create",
        req,
        { detail: 'Created workspace "' + displayName(name) + '".' },
        "eventAudit",
      );
    });
    res.json(shown(event));
  });
  app.post("/api/events/:id/delete", organizer, async (req, res) => {
    const id = req.params.id;
    const key = clientKey(req);
    if (deletionLimiter.limited(key, envLimit("DELETION_RATE_LIMIT", 5)))
      throw failure(
        429,
        "Too many deletion attempts. Wait 15 minutes and try again.",
      );
    deletionLimiter.record(key);
    const deletionCode = process.env.DELETION_CODE;
    if (!deletionCode)
      throw failure(
        503,
        "Workspace deletion is disabled: DELETION_CODE is not configured on the server.",
      );
    const supplied = String(
      req.body.password ?? req.body.code ?? req.body.deletionCode ?? "",
    );
    const digest = (s) => createHash("sha256").update(s).digest();
    if (!timingSafeEqual(digest(supplied), digest(deletionCode)))
      throw failure(403, "Incorrect deletion password.");
    let deletedName = "";
    await req.db.transaction(async (tx) => {
      const e = await tx.get(catalog, id);
      if (!e || e.state === "deleted")
        throw failure(404, "Workspace already deleted.");
      // Accept the stored name or the displayed name ("Junction 2027" for a
      // legacy "Junction 27" record), since the UI shows the display name.
      if (req.body.name !== e.name && req.body.name !== displayName(e.name))
        throw failure(400, "The workspace name does not match.");
      deletedName = displayName(e.name);
      tx.set(catalog, id, { state: "deleting" });
    });
    for (const group of groups) await req.db.clear(bucket(id, group));
    await req.db.transaction((tx) => {
      tx.set(catalog, id, { state: "deleted", name: "" });
      // Global audit survives the workspace (its own audit group was cleared).
      auditInTx(
        tx,
        "workspace-delete",
        req,
        { detail: 'Deleted workspace "' + deletedName + '".' },
        "eventAudit",
      );
    });
    res.json({ ok: true });
  });
  app.use("/api", async (req, res, next) => {
    const db = req.db,
      id = req.get("X-Workspace") || req.query.event || original.id;
    if (typeof id !== "string" || !/^([a-f0-9-]{36}|junction27)$/.test(id))
      throw failure(400, "Choose a workspace.");
    let event = await db.get(catalog, id);
    if (!event && id === original.id) {
      await db.transaction(async (tx) => {
        if (!(await tx.get(catalog, id))) tx.create(catalog, id, original);
      });
      event = await db.get(catalog, id);
    }
    assertOpen(event);
    req.eventName = displayName(event.name);
    req.workspaceId = id;
    req.rawDb = db;
    req.db = {
      get: (g, key) => db.get(bucket(id, g), key),
      list: (g) => db.list(bucket(id, g)),
      delete: (g, key) => db.delete(bucket(id, g), key),
      transaction: (fn) =>
        db.transaction(async (tx) => {
          assertOpen(await tx.get(catalog, id));
          return fn({
            get: (g, key) => tx.get(bucket(id, g), key),
            set: (g, key, v) => tx.set(bucket(id, g), key, v),
            create: (g, key, v) => tx.create(bucket(id, g), key, v),
            delete: (g, key) => tx.delete(bucket(id, g), key),
          });
        }),
    };
    next();
  });
}
