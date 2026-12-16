import { randomUUID, createHash, timingSafeEqual } from "node:crypto";
const catalog = "eventWorkspaces";
const original = {
  id: "junction27",
  name: "Junction 27",
  state: "open",
  created: 0,
};
const groups = [
  "people",
  "rosterRows",
  "cards",
  "batches",
  "activities",
  "pickups",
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
        .sort((a, b) => b.created - a.created),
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
    });
    res.json(event);
  });
  app.post("/api/events/:id/delete", organizer, async (req, res) => {
    const id = req.params.id;
    const digest = createHash("sha256")
      .update(String(req.body.password || ""))
      .digest();
    if (
      !timingSafeEqual(
        digest,
        Buffer.from(
          "2375f006d1fc55224b883add70ad0ae4783d360774aad92022d6c182ad956bf5",
          "hex",
        ),
      )
    )
      throw failure(403, "Incorrect deletion password.");
    await req.db.transaction(async (tx) => {
      const e = await tx.get(catalog, id);
      if (!e || e.state === "deleted")
        throw failure(404, "Workspace already deleted.");
      if (req.body.name !== e.name)
        throw failure(400, "The workspace name does not match.");
      tx.set(catalog, id, { state: "deleting" });
    });
    for (const group of groups) await req.db.clear(bucket(id, group));
    await req.db.transaction((tx) =>
      tx.set(catalog, id, { state: "deleted", name: "" }),
    );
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
    req.eventName = event.name;
    req.db = {
      get: (g, key) => db.get(bucket(id, g), key),
      list: (g) => db.list(bucket(id, g)),
      transaction: (fn) =>
        db.transaction(async (tx) => {
          assertOpen(await tx.get(catalog, id));
          return fn({
            get: (g, key) => tx.get(bucket(id, g), key),
            set: (g, key, v) => tx.set(bucket(id, g), key, v),
            create: (g, key, v) => tx.create(bucket(id, g), key, v),
          });
        }),
    };
    next();
  });
}
