import express from "express";
import {
  randomBytes,
  randomUUID,
  createHmac,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { openStore } from "./store.mjs";
import { parseCsv, peopleFromCsv, savePeople } from "./roster.mjs";
import { exportRoster } from "./export.mjs";
import { printCards } from "./badges.mjs";
import { installWorkspaces } from "./workspaces.mjs";
const app = express();
const root = fileURLToPath(new URL(".", import.meta.url));
const hosted = !!process.env.VERCEL || process.env.NODE_ENV === "production";
let creds = {
  organizer: process.env.ORGANIZER_CODE,
  volunteer: process.env.VOLUNTEER_CODE,
};
if (!hosted && !creds.organizer) {
  const dir = process.env.LOCAL_DATA_DIR || ".data";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!existsSync(dir + "/access.json"))
    writeFileSync(
      dir + "/access.json",
      JSON.stringify(
        {
          organizer: randomBytes(16).toString("hex"),
          volunteer: randomBytes(16).toString("hex"),
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  creds = JSON.parse(readFileSync(dir + "/access.json", "utf8"));
}
const fail = (status, message) => Object.assign(new Error(message), { status });
const hash = (s) => createHash("sha256").update(s).digest();
const equal = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  timingSafeEqual(hash(a), hash(b));
function sign(role, expiry) {
  return createHmac("sha256", creds[role])
    .update(role + "." + expiry)
    .digest("hex");
}
function auth(req) {
  const token =
    (req.headers.cookie || "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("desk="))
      ?.slice(5) || "";
  const [role, expiry, sig] = token.split(".");
  if (
    ["organizer", "volunteer"].includes(role) &&
    creds[role] &&
    Number(expiry) > Date.now() &&
    equal(sign(role, expiry), sig)
  )
    return role;
}
let ready;
function store() {
  if (!ready)
    ready = openStore().catch((error) => {
      ready = null;
      throw error;
    });
  return ready;
}
app.disable("x-powered-by");
app.use((req, res, next) => {
  res
    .set("X-Content-Type-Options", "nosniff")
    .set("Referrer-Policy", "no-referrer")
    .set("X-Frame-Options", "DENY");
  if (req.method === "POST" && !req.is("application/json"))
    return res.status(415).json({ error: "JSON required." });
  next();
});
app.use(express.json({ limit: "3mb" }));
app.get("/decoder.js", (req, res) =>
  res.sendFile(createRequire(import.meta.url).resolve("jsqr"), {
    dotfiles: "allow",
  }),
);
app.use(express.static(root + "public"));
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.get("/api/session", (req, res) => res.json({ role: auth(req) || null }));
app.post("/api/login", async (req, res) => {
  const role = ["organizer", "volunteer"].find((r) =>
    equal(req.body.code, creds[r]),
  );
  if (!role) throw fail(401, "That staff code was not recognized.");
  await store();
  const exp = Date.now() + 12 * 3600000;
  res
    .cookie("desk", role + "." + exp + "." + sign(role, exp), {
      httpOnly: true,
      sameSite: "strict",
      secure: hosted,
      maxAge: 12 * 3600000,
    })
    .json({ role });
});
app.post("/api/logout", (req, res) =>
  res.clearCookie("desk").json({ ok: true }),
);
app.use("/api", async (req, res, next) => {
  req.role = auth(req);
  if (!req.role) throw fail(401, "Sign in with your staff code.");
  req.db = await store();
  next();
});
function organizer(req, res, next) {
  if (req.role !== "organizer") throw fail(403, "Organizer access required.");
  next();
}
installWorkspaces(app, organizer);
app.get("/api/workspace", async (req, res) => {
  const [people, batches, activities] = await Promise.all([
    req.query.roster === "cached" ? null : req.db.list("people"),
    req.role === "organizer" ? req.db.list("batches") : [],
    req.db.list("activities"),
  ]);
  res.json({
    people,
    batches: batches.map(({ codes, ...summary }) => summary),
    activities,
    role: req.role,
  });
});
function csv(req) {
  try {
    return parseCsv(req.body.csv);
  } catch (e) {
    throw fail(400, e.message);
  }
}
app.post("/api/import/preview", organizer, (req, res) => {
  const { headers, rows, defaults } = csv(req);
  res.json({ headers, rows: rows.slice(0, 3), count: rows.length, defaults });
});
app.post("/api/import", organizer, async (req, res) => {
  let parsed = csv(req),
    data;
  try {
    data = peopleFromCsv(parsed, req.body.mapping);
  } catch (e) {
    throw fail(400, e.message);
  }
  await savePeople(req.db, data.people);
  res.json({ saved: data.people.length, skipped: data.skipped });
});
app.get("/api/export.csv", organizer, exportRoster);
app.post("/api/batches", organizer, async (req, res) => {
  const count = req.body.count;
  if (!Number.isInteger(count) || count < 1 || count > 400)
    throw fail(400, "Choose between 1 and 400 cards per batch.");
  const { format = "badge" } = req.body;
  if (!["badge", "qr"].includes(format))
    throw fail(400, "Choose Badge or QR only.");
  const batch = { id: randomUUID(), created: Date.now(), count, format };
  const codes = new Set();
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  while (codes.size < count)
    codes.add(Array.from(randomBytes(8), (n) => alphabet[n % 32]).join(""));
  batch.codes = [...codes];
  await req.db.transaction((tx) => {
    tx.create("batches", batch.id, batch);
    for (const id of codes) tx.create("cards", id, { id, batch: batch.id });
  });
  res.json(batch);
});
app.get("/api/batches/:id/print", organizer, async (req, res) => {
  const batch = await req.db.get("batches", req.params.id);
  if (!batch) throw fail(404, "Batch not found.");
  printCards(res, batch);
});
app.post("/api/activities", organizer, async (req, res) => {
  const name = String(req.body.name || "").trim();
  if (!name || name.length > 80)
    throw fail(400, "Enter an activity name of 1 to 80 characters.");
  const a = { id: randomUUID(), name, count: 0, created: Date.now() };
  await req.db.transaction((tx) => tx.create("activities", a.id, a));
  res.json(a);
});
const cardId = (value) => {
  const id = String(value || "")
    .replace(/[ -]/g, "")
    .toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(id))
    throw fail(400, "Enter the eight characters printed on the card.");
  return id;
};
const activityId = (id) => {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw fail(400, "Select an activity.");
  return id;
};
app.get("/api/cards/:id", async (req, res) => {
  const card = await req.db.get("cards", cardId(req.params.id));
  if (!card) throw fail(404, "Unknown card. Check the printed code.");
  const person = card.person ? await req.db.get("people", card.person) : null;
  const pickup =
    person && req.query.activity
      ? await req.db.get(
          "pickups",
          activityId(req.query.activity) + "_" + person.id,
        )
      : null;
  res.json({ card, person, pickup });
});
app.post("/api/assign", async (req, res) => {
  const id = cardId(req.body.card),
    pid = req.body.person;
  if (!/^[a-f0-9]{64}$/.test(pid)) throw fail(400, "Select a participant.");
  await req.db.transaction(async (tx) => {
    const [card, p] = await Promise.all([
      tx.get("cards", id),
      tx.get("people", pid),
    ]);
    if (!card || !p?.approved)
      throw fail(400, "Select a valid card and an approved participant.");
    if (card.person === pid && p.card === id) return;
    if (card.person || p.card)
      throw fail(
        409,
        "This card or participant already has an assignment. Scan again.",
      );
    tx.set("cards", id, { person: pid });
    const assigned = Date.now();
    tx.set("people", pid, {
      card: id,
      assigned,
      ...(req.body.entered === true ? { entered: assigned } : {}),
    });
  });
  res.json({ ok: true });
});
app.post("/api/entry", async (req, res) => {
  const id = cardId(req.body.card);
  const entered = await req.db.transaction(async (tx) => {
    const card = await tx.get("cards", id);
    if (!card?.person) throw fail(400, "Scan an assigned card.");
    const person = await tx.get("people", card.person);
    if (!person?.approved || person.card !== id)
      throw fail(400, "This participant is ineligible.");
    if (person.entered) return person.entered;
    const time = Date.now();
    tx.set("people", person.id, { entered: time });
    return time;
  });
  res.json({ entered });
});
app.post("/api/pickup", async (req, res) => {
  const id = cardId(req.body.card),
    aid = activityId(req.body.activity);
  const result = await req.db.transaction(async (tx) => {
    const [card, a] = await Promise.all([
      tx.get("cards", id),
      tx.get("activities", aid),
    ]);
    if (!card?.person || !a)
      throw fail(400, "Use an assigned card and select an activity.");
    const key = aid + "_" + card.person;
    const [p, prior] = await Promise.all([
      tx.get("people", card.person),
      tx.get("pickups", key),
    ]);
    if (!p?.approved) throw fail(400, "This registration is ineligible.");
    if (prior) return { ...prior, already: true };
    const entry = { activity: aid, person: card.person, time: Date.now() };
    tx.create("pickups", key, entry);
    tx.set("activities", aid, { count: (a.count || 0) + 1 });
    return entry;
  });
  res.json(result);
});
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  res.status(err.status || 503).json({
    error: err.status
      ? err.message
      : "Workspace unavailable. Check the database connection and try again.",
  });
});
export default app;
