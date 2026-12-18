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
import {
  parseCsv,
  analyzeImport,
  savePeople,
  regIdPersonId,
  emailPersonId,
} from "./roster.mjs";
import { exportRoster } from "./export.mjs";
import { printCards } from "./badges.mjs";
import { installWorkspaces } from "./workspaces.mjs";
import { auditInTx, recordAudit, sortAudit } from "./audit.mjs";
import { createRateLimiter, envLimit, clientKey } from "./ratelimit.mjs";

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
// Hosted deployments fail closed unless both staff codes are present, at
// least 8 characters, and distinct. Distinctness is enforced whenever both
// codes are set, hosted or not, so one code can never unlock both roles.
let configError = null;
if (
  hosted &&
  (!process.env.ORGANIZER_CODE ||
    !process.env.VOLUNTEER_CODE ||
    process.env.ORGANIZER_CODE.length < 8 ||
    process.env.VOLUNTEER_CODE.length < 8)
)
  configError =
    "Staff codes are not configured correctly. Set ORGANIZER_CODE and VOLUNTEER_CODE to distinct codes of at least 8 characters.";
else if (creds.organizer && creds.organizer === creds.volunteer)
  configError =
    "Staff codes are not configured correctly. ORGANIZER_CODE and VOLUNTEER_CODE must be different.";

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
  if (configError) return undefined;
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
// Login failures: default 20 per IP per 5 minutes, then 429.
const loginLimiter = createRateLimiter(5 * 60 * 1000);

app.disable("x-powered-by");
if (hosted) app.set("trust proxy", 1);

// Unknown /api/* paths get a JSON 404 (before auth, so API clients never
// receive an HTML error page or a misleading 401 for a typo'd route).
const KNOWN_ROUTES = [
  ["GET", /^\/api\/health\/?$/],
  ["GET", /^\/api\/session\/?$/],
  ["POST", /^\/api\/login\/?$/],
  ["POST", /^\/api\/logout\/?$/],
  ["GET", /^\/api\/events\/?$/],
  ["POST", /^\/api\/events\/?$/],
  ["POST", /^\/api\/events\/[^/]+\/delete\/?$/],
  ["GET", /^\/api\/workspace\/?$/],
  ["GET", /^\/api\/search\/?$/],
  ["POST", /^\/api\/import\/preview\/?$/],
  ["POST", /^\/api\/import\/?$/],
  ["GET", /^\/api\/export\.csv\/?$/],
  ["POST", /^\/api\/batches\/?$/],
  ["GET", /^\/api\/batches\/[^/]+\/print\/?$/],
  ["POST", /^\/api\/activities\/?$/],
  ["POST", /^\/api\/activities\/[^/]+\/update\/?$/],
  ["POST", /^\/api\/activities\/[^/]+\/delete\/?$/],
  ["GET", /^\/api\/cards\/[^/]+\/?$/],
  ["POST", /^\/api\/assign\/?$/],
  ["POST", /^\/api\/entry\/?$/],
  ["POST", /^\/api\/pickup\/?$/],
  ["POST", /^\/api\/unassign\/?$/],
  ["POST", /^\/api\/void\/?$/],
  ["POST", /^\/api\/undo-entry\/?$/],
  ["POST", /^\/api\/undo-pickup\/?$/],
  ["POST", /^\/api\/people\/?$/],
  ["POST", /^\/api\/people\/[^/]+\/?$/],
  ["GET", /^\/api\/audit\/?$/],
];
app.use((req, res, next) => {
  res
    .set("X-Content-Type-Options", "nosniff")
    .set("Referrer-Policy", "no-referrer")
    .set("X-Frame-Options", "DENY")
    .set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; " +
        "font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; " +
        "frame-ancestors 'none'; worker-src 'self' blob:",
    )
    .set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  if (hosted)
    res.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  if (req.path === "/api" || req.path.startsWith("/api/")) {
    const method = req.method === "HEAD" ? "GET" : req.method;
    if (!KNOWN_ROUTES.some(([m, pattern]) => m === method && pattern.test(req.path)))
      return res.status(404).json({ error: "Not found." });
  }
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
app.get("/api/health", async (req, res) => {
  let storeOk = true;
  try {
    const db = await store();
    await db.get("eventWorkspaces", "junction27"); // actually query the store
  } catch {
    storeOk = false;
  }
  const ok = storeOk && !configError;
  res.status(ok ? 200 : 503).json({
    ok,
    config: configError || "ok",
    ...(storeOk ? {} : { error: "Workspace store unavailable." }),
  });
});
app.get("/api/session", (req, res) => res.json({ role: auth(req) || null }));
app.post("/api/login", async (req, res) => {
  if (configError) throw fail(503, configError);
  const key = clientKey(req);
  if (loginLimiter.limited(key, envLimit("LOGIN_RATE_LIMIT", 20)))
    throw fail(429, "Too many sign-in attempts. Wait 5 minutes and try again.");
  const role = ["organizer", "volunteer"].find((r) =>
    equal(req.body?.code, creds[r]),
  );
  if (!role) {
    loginLimiter.record(key);
    throw fail(401, "That staff code was not recognized.");
  }
  await store();
  loginLimiter.clear(key);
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

// --- Normalizers: legacy production records may lack track/regId/open/
// eligibility/void; treat missing fields as defaults everywhere.
const text = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
const personView = (p) => {
  if (!p) return p;
  const { origin, ...rest } = p; // internal import/manual marker
  return {
    ...rest,
    name: text(p.name),
    email: text(p.email),
    team: text(p.team),
    role: text(p.role),
    track: text(p.track),
    regId: text(p.regId),
    approved: !!p.approved,
    card: p.card || null,
    assigned: p.assigned || null,
    entered: p.entered || null,
  };
};
const activityView = (a) =>
  a && {
    ...a,
    count: a.count || 0,
    open: a.open !== false,
    eligibility: {
      type: ["all", "entered", "track"].includes(a.eligibility?.type)
        ? a.eligibility.type
        : "all",
      track: text(a.eligibility?.track),
    },
  };
// Volunteers confirm identity only: masked email, never the live card code.
const personViewForRole = (p, role) => {
  const view = personView(p);
  if (!view || role === "organizer") return view;
  return { ...view, email: maskEmail(view.email), card: null, assigned: null };
};
const maskEmail = (email) => {
  const value = text(email);
  const at = value.indexOf("@");
  if (at < 1) return value ? "***" : "";
  return value[0] + "***@" + value.slice(at + 1);
};

app.get("/api/workspace", async (req, res) => {
  const isOrganizer = req.role === "organizer";
  const [people, batches, activities, pickups, cards] = await Promise.all([
    req.db.list("people"),
    isOrganizer ? req.db.list("batches") : [],
    req.db.list("activities"),
    req.db.list("pickups"),
    isOrganizer ? req.db.list("cards") : [],
  ]);
  const counts = new Map();
  for (const card of cards) {
    const entry = counts.get(card.batch) || { assignedCount: 0, voidCount: 0 };
    if (card.person) entry.assignedCount++;
    if (card.void) entry.voidCount++;
    counts.set(card.batch, entry);
  }
  res.json({
    // Volunteers never receive the roster or batch codes; they search.
    people:
      isOrganizer && req.query.roster !== "cached"
        ? people.map(personView)
        : null,
    batches: isOrganizer
      ? batches.map(({ codes, ...summary }) => ({
          ...summary,
          assignedCount: counts.get(summary.id)?.assignedCount || 0,
          voidCount: counts.get(summary.id)?.voidCount || 0,
        }))
      : [],
    activities: activities
      .map(activityView)
      .sort((a, b) => (a.created || 0) - (b.created || 0)),
    role: req.role,
    summary: {
      total: people.length,
      eligible: people.filter((p) => p.approved).length,
      assigned: people.filter((p) => p.card).length,
      entered: people.filter((p) => p.entered).length,
      pickups: pickups.length,
    },
    eventName: req.eventName,
  });
});

app.get("/api/search", async (req, res) => {
  const q = text(req.query.q).trim().toLowerCase();
  const unassigned = ["1", "true"].includes(text(req.query.unassigned));
  const parsed = Number.parseInt(text(req.query.limit), 10);
  const limit = Number.isInteger(parsed)
    ? Math.min(20, Math.max(0, parsed))
    : 20;
  const people = await req.db.list("people");
  const results = people
    .filter((p) => !unassigned || !p.card)
    .filter(
      (p) =>
        !q ||
        [p.name, p.email, p.team, p.track, p.regId].some((value) =>
          text(value).toLowerCase().includes(q),
        ),
    )
    .sort(
      (a, b) =>
        text(a.name).localeCompare(text(b.name)) ||
        String(a.id).localeCompare(String(b.id)),
    )
    .slice(0, limit)
    .map((p) => ({
      id: p.id,
      name: text(p.name),
      email: req.role === "organizer" ? text(p.email) : maskEmail(p.email),
      team: text(p.team),
      role: text(p.role),
      track: text(p.track),
      approved: !!p.approved,
      card: req.role === "organizer" ? p.card || null : null,
      entered: p.entered || null,
      regId: text(p.regId),
    }));
  res.json({ results });
});

function csv(req) {
  try {
    return parseCsv(req.body?.csv);
  } catch (e) {
    throw fail(400, e.message);
  }
}
async function analyzeWithOrigin(req, parsed) {
  const [existing, rosterRows] = await Promise.all([
    req.db.list("people"),
    req.db.list("rosterRows"),
  ]);
  return analyzeImport(parsed, req.body?.mapping, existing, {
    importedIds: rosterRows.map((row) => row.id),
  });
}
app.post("/api/import/preview", organizer, async (req, res) => {
  const parsed = csv(req);
  const analysis = await analyzeWithOrigin(req, parsed);
  res.json({
    headers: parsed.headers,
    rows: parsed.rows.slice(0, 3),
    count: parsed.rows.length,
    defaults: parsed.defaults,
    diff: analysis.diff, // null when name/identity columns are unknown
    skippedRows: analysis.skippedRows,
    missingPeople: analysis.missingPeople || [],
  });
});
app.post("/api/import", organizer, async (req, res) => {
  const parsed = csv(req);
  const analysis = await analyzeWithOrigin(req, parsed);
  if (analysis.problem) throw fail(400, analysis.problem);
  const markMissing = req.body?.markMissing === true;
  const markedMissing = markMissing ? analysis.missingIds.length : 0;
  await savePeople(
    req.db,
    analysis.people,
    markMissing ? analysis.missingIds : [],
  );
  await recordAudit(req.db, "import", req, {
    detail:
      "Imported " +
      analysis.people.length +
      " participants (" +
      analysis.diff.new +
      " new, " +
      analysis.diff.updated +
      " updated, " +
      analysis.skipped +
      " skipped" +
      (markedMissing
        ? ", " + markedMissing + " missing marked ineligible"
        : "") +
      ").",
  });
  res.json({
    saved: analysis.people.length,
    skipped: analysis.skipped,
    skippedRows: analysis.skippedRows,
    diff: analysis.diff,
    markedMissing,
  });
});
app.get("/api/export.csv", organizer, exportRoster);

app.post("/api/batches", organizer, async (req, res) => {
  const count = req.body?.count;
  if (!Number.isInteger(count) || count < 1 || count > 400)
    throw fail(400, "Choose between 1 and 400 cards per batch.");
  const { format = "badge" } = req.body;
  if (!["badge", "qr"].includes(format))
    throw fail(400, "Choose Badge or QR only.");
  const batch = { id: randomUUID(), created: Date.now(), count, format };
  // Never reissue a code that already exists as a card in this workspace.
  const existing = new Set((await req.db.list("cards")).map((c) => c.id));
  const codes = new Set();
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  while (codes.size < count) {
    const code = Array.from(randomBytes(8), (n) => alphabet[n % 32]).join("");
    if (!existing.has(code)) codes.add(code);
  }
  batch.codes = [...codes];
  await req.db.transaction((tx) => {
    tx.create("batches", batch.id, batch);
    for (const id of codes) tx.create("cards", id, { id, batch: batch.id });
    auditInTx(tx, "batch-create", req, {
      detail:
        "Created a batch of " +
        count +
        " " +
        (format === "qr" ? "QR-only" : "badge") +
        " cards (batch " +
        batch.id.slice(0, 8) +
        ").",
    });
  });
  res.json({ ...batch, assignedCount: 0, voidCount: 0 });
});
app.get("/api/batches/:id/print", organizer, async (req, res) => {
  const batch = await req.db.get("batches", req.params.id);
  if (!batch) throw fail(404, "Batch not found.");
  printCards(res, batch);
});

function activityInput(body, current) {
  const name =
    body?.name === undefined
      ? current?.name
      : String(body.name || "").trim();
  if (!name || name.length > 80)
    throw fail(400, "Enter an activity name of 1 to 80 characters.");
  const type =
    body?.eligibilityType === undefined
      ? current?.eligibility?.type || "all"
      : body.eligibilityType;
  if (!["all", "entered", "track"].includes(type))
    throw fail(400, "Choose who is eligible for this activity.");
  let track =
    body?.track === undefined
      ? text(current?.eligibility?.track)
      : String(body.track || "").trim().slice(0, 80);
  if (type === "track" && !track)
    throw fail(400, "Enter the track eligible for this activity.");
  if (type !== "track") track = "";
  let open = current ? current.open !== false : true;
  if (body?.open !== undefined) {
    if (typeof body.open === "boolean") open = body.open;
    else if (body.open === "true" || body.open === "false")
      open = body.open === "true";
    else throw fail(400, "Choose whether the activity is open.");
  }
  return { name, open, eligibility: { type, track } };
}
app.post("/api/activities", organizer, async (req, res) => {
  const input = activityInput(req.body, null);
  const a = {
    id: randomUUID(),
    ...input,
    count: 0,
    created: Date.now(),
  };
  await req.db.transaction((tx) => {
    tx.create("activities", a.id, a);
    auditInTx(tx, "activity-create", req, {
      detail: 'Created activity "' + a.name + '".',
      activity: a.id,
      activityName: a.name,
    });
  });
  res.json(activityView(a));
});
const activityId = (id) => {
  if (!/^[a-f0-9-]{36}$/.test(id || "")) throw fail(400, "Select an activity.");
  return id;
};
app.post("/api/activities/:id/update", organizer, async (req, res) => {
  const aid = activityId(req.params.id);
  const updated = await req.db.transaction(async (tx) => {
    const current = await tx.get("activities", aid);
    if (!current) throw fail(404, "Activity not found.");
    const input = activityInput(req.body, activityView(current));
    const next = { ...current, ...input };
    tx.set("activities", aid, input);
    auditInTx(tx, "activity-update", req, {
      detail:
        'Updated activity "' +
        input.name +
        '"' +
        (input.open ? " (open)." : " (closed)."),
      activity: aid,
      activityName: input.name,
    });
    return next;
  });
  res.json(activityView(updated));
});
app.post("/api/activities/:id/delete", organizer, async (req, res) => {
  const aid = activityId(req.params.id);
  if (req.body?.confirm !== true && req.body?.confirm !== "true")
    throw fail(400, "Confirm deletion of this activity and its pickups.");
  const pickups = (await req.db.list("pickups")).filter(
    (p) => p.activity === aid,
  );
  await req.db.transaction(async (tx) => {
    const current = await tx.get("activities", aid);
    if (!current) throw fail(404, "Activity not found.");
    for (const pickup of pickups)
      tx.delete("pickups", aid + "_" + pickup.person);
    tx.delete("activities", aid);
    auditInTx(tx, "activity-delete", req, {
      detail:
        'Deleted activity "' +
        current.name +
        '" and ' +
        pickups.length +
        " pickup record(s).",
      activity: aid,
      activityName: current.name,
    });
  });
  res.json({ ok: true });
});

const cardId = (value) => {
  const id = String(value || "")
    .replace(/[ -]/g, "")
    .toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(id))
    throw fail(400, "Enter the eight characters printed on the card.");
  return id;
};
app.get("/api/cards/:id", async (req, res) => {
  const card = await req.db.get("cards", cardId(req.params.id));
  if (!card) throw fail(404, "Unknown card. Check the printed code.");
  // Organizers still see who held a void/unassigned card, so a pickup made
  // before the void can be undone. Volunteers never see the last holder.
  // Only in a pickup context (activity given): in assign mode an
  // unassigned card must still read as a fresh card.
  const holderId =
    card.person ||
    (req.role === "organizer" && req.query.activity
      ? card.lastPerson
      : null);
  const person = holderId ? await req.db.get("people", holderId) : null;
  const pickup =
    person && req.query.activity
      ? await req.db.get(
          "pickups",
          activityId(req.query.activity) + "_" + person.id,
        )
      : null;
  const { lastPerson, ...cardRest } = card;
  res.json({
    card: {
      ...cardRest,
      person: card.person || null,
      ...(req.role === "organizer"
        ? { lastPerson: lastPerson || null }
        : {}),
      void: !!card.void,
      voidedAt: card.voidedAt || null,
    },
    person: personViewForRole(person, req.role) || null,
    pickup: pickup || null,
  });
});
app.post("/api/assign", async (req, res) => {
  const id = cardId(req.body?.card),
    pid = req.body?.person;
  if (!/^[a-f0-9]{64}$/.test(pid || ""))
    throw fail(400, "Select a participant.");
  await req.db.transaction(async (tx) => {
    const [card, p] = await Promise.all([
      tx.get("cards", id),
      tx.get("people", pid),
    ]);
    if (card?.void)
      throw fail(409, "This card is void and cannot be assigned.");
    if (!card || !p?.approved)
      throw fail(400, "Select a valid card and an approved participant.");
    if (card.person === pid && p.card === id) return; // idempotent repeat
    if (card.person || p.card)
      throw fail(
        409,
        "This card or participant already has an assignment. Scan again.",
      );
    tx.set("cards", id, { person: pid, lastPerson: null });
    const assigned = Date.now();
    tx.set("people", pid, {
      card: id,
      assigned,
      ...(req.body.entered === true ? { entered: assigned } : {}),
    });
    auditInTx(tx, "assign", req, {
      detail:
        "Assigned card " +
        id +
        " to " +
        text(p.name) +
        (req.body.entered === true ? " and marked entered." : "."),
      person: pid,
      personName: text(p.name),
      card: id,
    });
  });
  res.json({ ok: true });
});
app.post("/api/entry", async (req, res) => {
  const id = cardId(req.body?.card);
  const entered = await req.db.transaction(async (tx) => {
    const card = await tx.get("cards", id);
    if (card?.void) throw fail(409, "This card is void.");
    if (!card?.person) throw fail(400, "Scan an assigned card.");
    const person = await tx.get("people", card.person);
    if (!person?.approved || person.card !== id)
      throw fail(400, "This participant is ineligible.");
    if (person.entered) return person.entered; // idempotent repeat
    const time = Date.now();
    tx.set("people", person.id, { entered: time });
    auditInTx(tx, "entry", req, {
      detail: "Marked " + text(person.name) + " entered (card " + id + ").",
      person: person.id,
      personName: text(person.name),
      card: id,
    });
    return time;
  });
  res.json({ entered });
});
app.post("/api/pickup", async (req, res) => {
  const id = cardId(req.body?.card),
    aid = activityId(req.body?.activity);
  const result = await req.db.transaction(async (tx) => {
    const [card, a] = await Promise.all([
      tx.get("cards", id),
      tx.get("activities", aid),
    ]);
    if (card?.void) throw fail(409, "This card is void.");
    if (!card?.person || !a)
      throw fail(400, "Use an assigned card and select an activity.");
    const key = aid + "_" + card.person;
    const [p, prior] = await Promise.all([
      tx.get("people", card.person),
      tx.get("pickups", key),
    ]);
    if (!p) throw fail(400, "Use an assigned card and select an activity.");
    if (prior) return { ...prior, already: true }; // idempotent repeat
    const activity = activityView(a);
    if (!activity.open)
      throw fail(409, 'Activity "' + a.name + '" is closed.');
    if (!p.approved) throw fail(403, "This registration is ineligible.");
    if (p.card !== id)
      throw fail(409, "This card is not assigned to this participant.");
    if (activity.eligibility.type === "entered" && !p.entered)
      throw fail(
        403,
        'Activity "' + a.name + '" is only for participants who have entered.',
      );
    if (
      activity.eligibility.type === "track" &&
      text(p.track).trim().toLowerCase() !==
        activity.eligibility.track.trim().toLowerCase()
    )
      throw fail(
        403,
        'Activity "' +
          a.name +
          '" is only for the ' +
          activity.eligibility.track +
          " track.",
      );
    const entry = { activity: aid, person: card.person, time: Date.now() };
    tx.create("pickups", key, entry);
    tx.set("activities", aid, { count: (a.count || 0) + 1 });
    auditInTx(tx, "pickup", req, {
      detail:
        text(p.name) + ' collected "' + a.name + '" (card ' + id + ").",
      person: p.id,
      personName: text(p.name),
      card: id,
      activity: aid,
      activityName: a.name,
    });
    return entry;
  });
  res.json(result);
});

// --- Mistake recovery (organizer only, all audited) ---
app.post("/api/unassign", organizer, async (req, res) => {
  const id = cardId(req.body?.card);
  await req.db.transaction(async (tx) => {
    const card = await tx.get("cards", id);
    if (!card) throw fail(404, "Unknown card. Check the printed code.");
    if (!card.person) throw fail(409, "This card is not assigned.");
    const person = await tx.get("people", card.person);
    tx.set("cards", id, { person: null, lastPerson: card.person });
    if (person?.card === id)
      tx.set("people", person.id, { card: null, assigned: null });
    auditInTx(tx, "unassign", req, {
      detail:
        "Unassigned card " +
        id +
        (person ? " from " + text(person.name) : "") +
        ".",
      person: person?.id || card.person,
      personName: person ? text(person.name) : null,
      card: id,
    });
  });
  res.json({ ok: true });
});
app.post("/api/void", organizer, async (req, res) => {
  const id = cardId(req.body?.card);
  await req.db.transaction(async (tx) => {
    const card = await tx.get("cards", id);
    if (!card) throw fail(404, "Unknown card. Check the printed code.");
    if (card.void) return; // idempotent repeat
    const person = card.person ? await tx.get("people", card.person) : null;
    tx.set("cards", id, {
      void: true,
      voidedAt: Date.now(),
      person: null,
      lastPerson: card.person || card.lastPerson || null,
    });
    if (person?.card === id)
      tx.set("people", person.id, { card: null, assigned: null });
    auditInTx(tx, "void", req, {
      detail:
        "Voided card " +
        id +
        (person ? " (was assigned to " + text(person.name) + ")" : "") +
        ".",
      person: person?.id || null,
      personName: person ? text(person.name) : null,
      card: id,
    });
  });
  res.json({ ok: true });
});
app.post("/api/undo-entry", organizer, async (req, res) => {
  const id = cardId(req.body?.card);
  await req.db.transaction(async (tx) => {
    const card = await tx.get("cards", id);
    if (!card) throw fail(404, "Unknown card. Check the printed code.");
    if (!card.person) throw fail(400, "Scan an assigned card.");
    const person = await tx.get("people", card.person);
    if (!person?.entered)
      throw fail(409, "Entry has not been recorded for this card.");
    tx.set("people", person.id, { entered: null });
    auditInTx(tx, "undo-entry", req, {
      detail: "Undid entry for " + text(person.name) + " (card " + id + ").",
      person: person.id,
      personName: text(person.name),
      card: id,
    });
  });
  res.json({ ok: true });
});
app.post("/api/undo-pickup", organizer, async (req, res) => {
  const aid = activityId(req.body?.activity);
  // Undo must stay possible after the card was voided/unassigned: resolve
  // the participant from the card's last holder, or directly by person id.
  const personId = /^[a-f0-9]{64}$/.test(req.body?.person || "")
    ? req.body.person
    : null;
  const id = personId && !req.body?.card ? null : cardId(req.body?.card);
  await req.db.transaction(async (tx) => {
    const card = id ? await tx.get("cards", id) : null;
    if (id && !card) throw fail(404, "Unknown card. Check the printed code.");
    const holder = personId || card?.person || card?.lastPerson;
    if (!holder)
      throw fail(
        400,
        "Scan the card that was used, or select the participant, to undo a pickup.",
      );
    const key = aid + "_" + holder;
    const [person, prior, activity] = await Promise.all([
      tx.get("people", holder),
      tx.get("pickups", key),
      tx.get("activities", aid),
    ]);
    if (!prior)
      throw fail(409, "No pickup is recorded for this participant and activity.");
    tx.delete("pickups", key);
    if (activity)
      tx.set("activities", aid, {
        count: Math.max(0, (activity.count || 0) - 1),
      });
    auditInTx(tx, "undo-pickup", req, {
      detail:
        "Undid pickup" +
        (activity ? ' "' + activity.name + '"' : "") +
        (person ? " for " + text(person.name) : "") +
        (id
          ? " (card " +
            id +
            (card?.void
              ? ", since voided"
              : !card?.person
                ? ", since unassigned"
                : "") +
            ")"
          : "") +
        ".",
      person: person?.id || holder,
      personName: person ? text(person.name) : null,
      card: id,
      activity: aid,
      activityName: activity?.name || null,
    });
  });
  res.json({ ok: true });
});

// --- Manual participant add/edit (organizer only, audited) ---
const cleanField = (value, max) => String(value ?? "").trim().slice(0, max);
function personInput(body, current) {
  const pick = (key, max) =>
    body?.[key] === undefined
      ? text(current?.[key])
      : cleanField(body[key], max);
  const name = pick("name", 120);
  if (!name) throw fail(400, "Enter the participant's name.");
  const email = pick("email", 160).toLowerCase();
  if (email && (!email.includes("@") || /\s/.test(email)))
    throw fail(400, "Enter a valid email, or leave it blank for a walk-in.");
  let approved = current ? !!current.approved : true;
  if (body?.approved !== undefined) {
    if (typeof body.approved === "boolean") approved = body.approved;
    else if (["true", "yes", "1"].includes(String(body.approved).toLowerCase()))
      approved = true;
    else if (["false", "no", "0"].includes(String(body.approved).toLowerCase()))
      approved = false;
    else approved = !!body.approved;
  }
  return {
    name,
    email,
    team: pick("team", 80),
    role: pick("role", 80),
    track: pick("track", 80),
    regId: pick("regId", 64),
    approved,
  };
}
function assertNoDuplicate(existing, input, current) {
  for (const other of existing) {
    if (current && other.id === current.id) continue;
    // Keeping a shared email/registration ID unchanged while editing other
    // fields is allowed; taking another participant's is not.
    if (
      input.email &&
      text(other.email).toLowerCase() === input.email &&
      (!current || text(current.email).toLowerCase() !== input.email)
    )
      throw fail(409, "Another participant already uses this email.");
    if (
      input.regId &&
      text(other.regId).toLowerCase() === input.regId.toLowerCase() &&
      (!current ||
        text(current.regId).toLowerCase() !== input.regId.toLowerCase())
    )
      throw fail(409, "Another participant already uses this registration ID.");
  }
}
app.post("/api/people", organizer, async (req, res) => {
  const input = personInput(req.body, null);
  const existing = await req.db.list("people");
  assertNoDuplicate(existing, input, null);
  let id = input.regId
    ? regIdPersonId(input.regId)
    : input.email
      ? emailPersonId(input.email)
      : randomBytes(32).toString("hex");
  // 64-hex ids only (assign validates this format); never overwrite a
  // different record that happens to hold the derived id.
  while (existing.some((p) => p.id === id))
    id = randomBytes(32).toString("hex");
  const person = { id, ...input, origin: "manual" };
  await req.db.transaction((tx) => {
    tx.set("people", id, person);
    auditInTx(tx, "person-add", req, {
      detail: "Added participant " + input.name + ".",
      person: id,
      personName: input.name,
    });
  });
  res.json(personView(person));
});
app.post("/api/people/:id", organizer, async (req, res) => {
  const id = req.params.id;
  if (!/^[a-f0-9]{64}$/.test(id)) throw fail(400, "Select a participant.");
  const existing = await req.db.list("people");
  const current = existing.find((p) => p.id === id);
  if (!current) throw fail(404, "Participant not found.");
  const input = personInput(req.body, current);
  assertNoDuplicate(existing, input, current);
  await req.db.transaction((tx) => {
    tx.set("people", id, input);
    auditInTx(tx, "person-edit", req, {
      detail: "Edited participant " + input.name + ".",
      person: id,
      personName: input.name,
    });
  });
  res.json(personView({ ...current, ...input }));
});

app.get("/api/audit", organizer, async (req, res) => {
  const [workspaceEntries, globalEntries] = await Promise.all([
    req.db.list("audit"),
    req.rawDb.list("eventAudit"),
  ]);
  const type = text(req.query.type).trim();
  const parsed = Number.parseInt(text(req.query.limit), 10);
  const limit = Number.isInteger(parsed)
    ? Math.min(200, Math.max(0, parsed))
    : 200;
  const entries = sortAudit([...workspaceEntries, ...globalEntries])
    .filter((entry) => !type || entry.type === type)
    .slice(0, limit)
    .map((entry) => ({
      id: entry.id,
      time: entry.time,
      type: entry.type,
      role: entry.role || null,
      detail: entry.detail || "",
      person: entry.person || null,
      personName: entry.personName || null,
      card: entry.card || null,
      activity: entry.activity || null,
      activityName: entry.activityName || null,
    }));
  res.json({ entries });
});

app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status =
    err.status ||
    (err.type === "entity.parse.failed"
      ? 400
      : err.type === "entity.too.large"
        ? 413
        : 503);
  // Log method, redacted path and message only: never codes, bodies or PII.
  const path = String(req.path || "").replace(/[A-Za-z0-9_-]{8,}/g, ":id");
  console.error("[fielddesk]", req.method, path, status, err.message);
  if (!err.status && status >= 500 && err.stack) console.error(err.stack);
  res.status(status).json({
    error: err.status
      ? err.message
      : status === 400
        ? "Request body is not valid JSON."
        : status === 413
          ? "Request body is too large."
          : "Workspace unavailable. Check the database connection and try again.",
  });
});
export default app;
