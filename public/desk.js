// Junction 2027 Fielddesk — vanilla JS event desk.
// All user data is escaped with esc(); events are delegated via data-act.
const $ = (s) => document.querySelector(s);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const store = {
  get(k) {
    try {
      return localStorage.getItem(k) || "";
    } catch {
      return "";
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
  remove(k) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};

// ---------- icons (inline SVG only, CSP self-only) ----------
const paths = {
  desk: "M3 7h6l6 10h6M3 17h6l6-10h6",
  home: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  people:
    "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4a4 4 0 0 1 0 7m1 4a4 4 0 0 1 3 4v2",
  cards: "M3 5h18v14H3zM6 10h5m-5 4h3m5-5h4v5h-4z",
  scan: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M5 12h14",
  station: "M3 8l2-5h14l2 5v3H3zm2 3v10h14V11m-10 10v-6h5v6",
  exit: "M9 3H4v18h5m-1-9h12m-4-4 4 4-4 4",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  upload: "M12 16V3m-5 5 5-5 5 5M3 16v5h18v-5",
  check: "M4 12.5 9.5 18 20 6.5",
  x: "M6 6l12 12M18 6L6 18",
  alert: "M12 3 2.5 20h19zM12 10v4m0 3v.5",
  ban: "M5 5a10 10 0 1 0 14 14A10 10 0 0 0 5 5zm0 0 14 14",
  clock: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zm0-13v5l3.5 2",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff:
    "M4 4l16 16M9.9 6.2A9.6 9.6 0 0 1 12 6c6 0 9.5 6 9.5 6a17.6 17.6 0 0 1-3.3 3.7M6 8.2A16.9 16.9 0 0 0 2.5 12S6 18 12 18c1.2 0 2.3-.3 3.3-.7",
  download: "M12 3v11m-5-4 5 5 5-5M4 20h16",
  plus: "M12 5v14M5 12h14",
  edit: "M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17zM13.5 6.5l3 3",
  trash: "M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13",
  undo: "M8 5 4 9l4 4M4 9h9a7 7 0 0 1 0 14h-3",
  lock: "M6 11h12v10H6zM9 11V8a3 3 0 0 1 6 0v3",
  unlock: "M6 11h12v10H6zM9 11V8a3 3 0 0 1 5.8-1.2",
  search: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm4.5 10.5L21 21",
  audit: "M6 3h9l4 4v14H6zM15 3v4h4M9 12h6M9 16h6",
  refresh: "M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5",
  train:
    "M6 3h12a2 2 0 0 1 2 2v9a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V5a2 2 0 0 1 2-2zm-2 8h16M8 21l2-3m6 3-2-3M8.5 14.5h.5m6.5 0h.5",
  gift: "M4 11h16v10H4zM12 11v10M4 7h16v4H4zM12 7a3 3 0 1 1 3-3c0 2-3 3-3 3zm0 0a3 3 0 1 0-3-3c0 2 3 3 3 3z",
  flag: "M5 21V4m0 1h12l-2.5 3.5L17 12H5",
};
const icon = (k, cls = "icon") =>
  '<svg aria-hidden="true" class="' +
  cls +
  '" viewBox="0 0 24 24"><path d="' +
  paths[k] +
  '"/></svg>';
const brand =
  '<div class="brand"><i>' +
  icon("desk") +
  "</i><span>Fielddesk<small>Junction 2027</small></span></div>";

// Metro / track-line motif: three coloured lines with station dots.
function metroSvg(cls = "metro") {
  return (
    '<svg class="' +
    cls +
    '" viewBox="0 0 640 220" preserveAspectRatio="none" aria-hidden="true">' +
    '<path class="line line-purple" d="M-10 170 C140 170 190 60 330 60 S 560 150 660 130"/>' +
    '<path class="line line-teal" d="M-10 90 C150 90 240 190 390 180 S 570 70 660 80"/>' +
    '<path class="line line-orange" d="M-10 200 C180 200 300 110 450 120 S 600 40 660 30"/>' +
    '<g class="stations">' +
    '<circle cx="120" cy="140" r="7"/><circle cx="330" cy="60" r="7"/><circle cx="520" cy="140" r="7"/>' +
    '<circle cx="210" cy="140" r="7"/><circle cx="470" cy="150" r="7"/><circle cx="300" cy="150" r="7"/>' +
    "</g></svg>"
  );
}
function emptyState(title, detail, action = "") {
  return (
    '<div class="empty-state"><svg viewBox="0 0 120 80" aria-hidden="true" class="empty-art">' +
    '<path class="line line-purple" d="M4 62 C34 62 44 26 72 26 S 108 48 118 44"/>' +
    '<path class="line line-teal" d="M4 36 C36 36 52 66 84 60 S 110 34 118 36"/>' +
    '<circle cx="44" cy="44" r="5" class="station-dot"/><circle cx="84" cy="46" r="5" class="station-dot"/>' +
    "</svg><h3>" +
    esc(title) +
    "</h3><p>" +
    esc(detail) +
    "</p>" +
    action +
    "</div>"
  );
}
const skeleton = (rows = 4) =>
  '<div class="skeleton-wrap" aria-busy="true" aria-label="Loading">' +
  '<div class="skel skel-hero"></div>' +
  Array.from({ length: rows }, () => '<div class="skel skel-row"></div>').join("") +
  "</div>";

// ---------- state ----------
const nav = {
  overview: ["Overview", "home", "Home"],
  scan: ["Scan desk", "scan", "Scan"],
  people: ["Participants", "people", "People"],
  stations: ["Activities", "station", "Activity"],
  cards: ["ID cards", "cards", "Cards"],
  audit: ["Audit", "audit", "Audit"],
  events: ["Workspaces", "desk", "Events"],
};
let role = null,
  data = { people: null, batches: [], activities: [], summary: null, eventName: "" },
  events = [],
  currentEvent = sessionStorage.getItem("event") || "junction27",
  deskLabel = store.get("fielddesk-desk"),
  view = "overview",
  mode = "assign",
  activity = "",
  card = null,
  candidate = null,
  candQuery = "",
  candResults = null,
  team = "",
  teamInfo = null,
  success = null,
  confirmRecovery = "",
  query = "",
  peopleFilter = "all",
  pg = 0,
  volQuery = "",
  volResults = null,
  csvText = "",
  preview = null,
  mapping = null,
  markMissing = false,
  importResult = null,
  editingId = "",
  showWalkin = false,
  editingActivity = "",
  deleteActivityId = "",
  auditEntries = null,
  auditType = "",
  deleting = "",
  deleteError = "",
  reprintId = "",
  printFormat = "badge",
  stream = null,
  run = 0,
  scanVersion = 0,
  navTicket = 0,
  searchTicket = 0,
  auditTicket = 0,
  loadedOnce = false,
  toastTimer;
const downloadedBatches = new Set();
const batchFormats = new Map();
const fmt = (n) => Number(n || 0).toLocaleString("en-IN");
const date = (n) =>
  n
    ? new Date(n).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
const pct = (n, d) => (d > 0 ? Math.min(100, Math.round((n / d) * 100)) : 0);
// Existing workspace keeps its id/record; only the display name changes.
const displayName = (name) =>
  name === "Junction 27" ? "Junction 2027" : name || "Junction 2027";
function eventName() {
  return displayName(
    data.eventName || events.find((e) => e.id === currentEvent)?.name,
  );
}
function notify(s) {
  const t = $("#toast");
  t.textContent = s;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.textContent = "";
    t.classList.remove("show");
  }, 6500);
}

// ---------- api ----------
async function api(path, body) {
  const headers = { "X-Workspace": currentEvent };
  if (deskLabel) headers["X-Desk"] = deskLabel;
  let r;
  try {
    r = await fetch(
      "/api/" + path,
      body === undefined
        ? { headers }
        : {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
    );
  } catch {
    throw Object.assign(
      new Error(
        "No connection to the desk server. Check the venue Wi-Fi or mobile data and try again.",
      ),
      { status: 0 },
    );
  }
  const text = await r.text().catch(() => "");
  let result = null;
  try {
    result = text ? JSON.parse(text) : null;
  } catch {
    result = null;
  }
  if (!r.ok) {
    if (r.status === 401 && role) {
      role = null;
      stopCamera();
      login();
      notify("Your session ended. Sign in again to continue.");
    }
    const human =
      result?.error ||
      (r.status === 429
        ? "Too many attempts. Wait a few minutes and try again."
        : r.status === 503
          ? "The desk service is unavailable right now. Try again in a moment."
          : r.status === 404
            ? "That record was not found. Refresh and try again."
            : "Something went wrong (error " +
              r.status +
              "). Try again; if it keeps happening, tell an organizer.");
    throw Object.assign(new Error(human), { status: r.status });
  }
  if (result === null)
    throw Object.assign(
      new Error("The server sent an unexpected reply. Try again."),
      { status: r.status },
    );
  return result;
}

// ---------- workspace / data loading ----------
function selectEvent(id) {
  currentEvent = id;
  sessionStorage.setItem("event", id);
  scanVersion++;
  stopCamera();
  team = activity = query = volQuery = csvText = deleting = deleteError = "";
  preview = mapping = card = candidate = candResults = volResults = null;
  importResult = null;
  editingId = editingActivity = deleteActivityId = confirmRecovery = "";
  showWalkin = false;
  markMissing = false;
  peopleFilter = "all";
  pg = 0;
  mode = "assign";
  success = null;
  teamInfo = null;
  auditEntries = null;
  loadedOnce = false;
  data = { people: null, batches: [], activities: [], summary: null, eventName: "" };
}
async function loadEvents() {
  events = await api("events");
  if (!events.some((e) => e.id === currentEvent && e.state === "open")) {
    selectEvent(events.find((e) => e.state === "open")?.id || "");
  }
}
function summary() {
  if (data.summary) return data.summary;
  const people = data.people || [];
  return {
    total: people.length,
    eligible: people.filter((p) => p.approved).length,
    assigned: people.filter((p) => p.card).length,
    entered: people.filter((p) => p.entered).length,
    pickups: data.activities.reduce((s, a) => s + (a.count || 0), 0),
  };
}
let rosterRead = 0;
async function refresh(force = false) {
  if (!currentEvent) return;
  const cached = !force && Date.now() - rosterRead < 120000 && data.people;
  const fresh = await api("workspace" + (cached ? "?roster=cached" : ""));
  if (fresh.people) rosterRead = Date.now();
  data = {
    people: fresh.people ?? (cached ? data.people : null),
    batches: fresh.batches || [],
    activities: fresh.activities || [],
    summary: fresh.summary || null,
    eventName: fresh.eventName || data.eventName || "",
  };
  data.activities.sort((a, b) => (b.created || 0) - (a.created || 0));
  data.batches.sort((a, b) => (b.created || 0) - (a.created || 0));
  if (data.people) data.people.sort((a, b) => a.name.localeCompare(b.name));
  loadedOnce = true;
}
// Refresh counts in the background without wiping what the desk is doing.
function syncSummary() {
  refresh(true)
    .then(() => {
      if (view === "overview") render();
    })
    .catch(() => {});
}
function updateLocalPerson(id, patch) {
  const p = data.people?.find((x) => x.id === id);
  if (p) Object.assign(p, patch);
}
function bumpSummary(patch) {
  if (!data.summary) return;
  for (const [k, v] of Object.entries(patch))
    data.summary[k] = Math.max(0, (data.summary[k] || 0) + v);
}
async function enterDesk() {
  loadingScreen();
  await loadEvents();
  if (currentEvent) await refresh(true);
  go(currentEvent ? "overview" : "events");
}
function loadingScreen() {
  $("#app").innerHTML =
    '<main class="auth"><div class="mesh" aria-hidden="true"></div>' +
    metroSvg("metro metro-auth") +
    '<div class="glass loading-card">' +
    brand +
    '<p class="muted">Opening your desk…</p>' +
    skeleton(2) +
    "</div></main>";
}

// ---------- auth screens ----------
function login() {
  stopCamera();
  $("#app").innerHTML =
    '<main class="auth"><div class="mesh" aria-hidden="true"></div>' +
    metroSvg("metro metro-auth") +
    '<section class="glass auth-card">' +
    brand +
    '<p class="eyebrow">Junction 2027 · Event operations</p>' +
    "<h1>Get on board.</h1>" +
    '<p class="lede">Sign in with your staff code to assign ID cards, confirm entry and record pickups at your desk.</p>' +
    '<form id="login">' +
    '<label for="code">Staff access code</label>' +
    '<div class="code-field"><input type="password" id="code" autocomplete="current-password" required placeholder="Enter your code">' +
    '<button type="button" class="ghost icon-btn" data-act="toggle-code" aria-label="Show access code" aria-pressed="false">' +
    icon("eye") +
    "</button></div>" +
    '<p class="error" id="loginerror" role="alert"></p>' +
    '<button class="primary big">Open workspace ' +
    icon("arrow") +
    "</button></form>" +
    '<p class="fineprint">Organizers and volunteers use different codes. Ask the Junction 2027 core team if you do not have one.</p>' +
    "</section></main>";
  $("#code")?.focus();
}
function deskSetup() {
  $("#app").innerHTML =
    '<main class="auth"><div class="mesh" aria-hidden="true"></div>' +
    metroSvg("metro metro-auth") +
    '<section class="glass auth-card">' +
    brand +
    '<p class="eyebrow">One quick step</p>' +
    "<h1>Which desk is this?</h1>" +
    '<p class="lede">Name this desk so the audit log shows where each card was assigned or collected. You can change it later in Workspaces.</p>' +
    '<form id="desk-setup">' +
    '<label for="setup-desk">Desk name or number</label>' +
    '<input id="setup-desk" maxlength="40" autocomplete="off" placeholder="e.g. Desk 2 · Main gate">' +
    '<button class="primary big">Start this desk ' +
    icon("arrow") +
    "</button>" +
    '<button type="button" class="ghost big" data-act="skip-desk">Skip — use “Main desk”</button>' +
    "</form></section></main>";
  $("#setup-desk")?.focus();
}
function setDesk(value) {
  deskLabel = String(value || "").trim().slice(0, 40) || "Main desk";
  store.set("fielddesk-desk", deskLabel);
}

// ---------- shell ----------
const btn = (label, act, cls = "", extra = "") =>
  '<button type="button" data-act="' +
  esc(act) +
  '" class="' +
  cls +
  '" ' +
  extra +
  ">" +
  label +
  "</button>";
const pill = (s, cls = "") =>
  '<span class="pill ' + cls + '">' + esc(s) + "</span>";
function head(title, detail, action = "") {
  return (
    '<div class="pagehead"><div><h1>' +
    esc(title) +
    "</h1><p>" +
    esc(detail) +
    "</p></div>" +
    action +
    "</div>"
  );
}
function navButtons(cls, short = false) {
  return Object.entries(nav)
    .filter(
      ([k]) =>
        (currentEvent || k === "events") &&
        (role === "organizer" || (k !== "cards" && k !== "audit")),
    )
    .map(([k, [name, ic, shortName]]) =>
      btn(
        icon(ic) + "<span>" + (short ? shortName : name) + "</span>",
        "go-" + k,
        (view === k ? "active " : "") + cls,
        'aria-current="' + (view === k ? "page" : "false") + '"',
      ),
    )
    .join("");
}
function shell(body) {
  $("#app").innerHTML =
    '<div class="frame"><aside class="sidebar">' +
    brand +
    '<div class="side-event"><small>Event workspace</small><strong>' +
    esc(eventName()) +
    '</strong><span class="desk-chip">' +
    icon("desk") +
    esc(deskLabel || "Main desk") +
    '</span></div><nav class="nav" aria-label="Main">' +
    navButtons("") +
    "</nav><footer>" +
    '<span class="role"><i class="dot"></i>' +
    esc(role === "organizer" ? "Organizer" : "Volunteer") +
    "</span>" +
    btn(icon("exit") + "Sign out", "logout", "signout") +
    '</footer></aside><main class="main"><header class="top">' +
    '<div class="top-title"><strong>' +
    esc(eventName()) +
    "</strong><span>" +
    esc(nav[view][0]) +
    '</span></div><div class="top-actions"><span class="desk-chip">' +
    icon("desk") +
    esc(deskLabel || "Main desk") +
    '</span><span class="role"><i class="dot"></i>' +
    esc(role === "organizer" ? "Organizer" : "Volunteer") +
    "</span>" +
    btn(icon("exit"), "logout", "ghost icon-btn", 'aria-label="Sign out"') +
    '</div></header><div class="wrap">' +
    body +
    '</div></main><nav class="bottomnav" aria-label="Main">' +
    navButtons("bottom-btn", true) +
    "</nav></div>";
}
function progressBar(value, total, cls = "") {
  const p = pct(value, total);
  return (
    '<div class="bar ' +
    cls +
    '" role="progressbar" aria-valuenow="' +
    p +
    '" aria-valuemin="0" aria-valuemax="100" aria-label="' +
    p +
    '%"><i style="width:' +
    p +
    '%"></i></div>'
  );
}
function ring(value, total, label) {
  const p = pct(value, total);
  const c = 2 * Math.PI * 52;
  return (
    '<div class="ring-wrap"><svg class="ring" viewBox="0 0 120 120" role="img" aria-label="' +
    esc(label) +
    ": " +
    p +
    '%">' +
    '<circle class="ring-track" cx="60" cy="60" r="52"/>' +
    '<circle class="ring-value" cx="60" cy="60" r="52" stroke-dasharray="' +
    c.toFixed(1) +
    '" stroke-dashoffset="' +
    (c * (1 - p / 100)).toFixed(1) +
    '"/></svg><div class="ring-center"><strong>' +
    p +
    "%</strong><span>" +
    esc(label) +
    "</span></div></div>"
  );
}
const isOpen = (a) => a.open !== false;
function eligibilityLabel(a) {
  const e = a.eligibility || { type: "all" };
  if (e.type === "entered") return "Entered participants only";
  if (e.type === "track") return "Track: " + (e.track || "—");
  return "All eligible participants";
}
function activityDenominator(a) {
  const s = summary();
  const e = a.eligibility || { type: "all" };
  if (e.type === "entered") return s.entered;
  if (e.type === "track" && data.people)
    return data.people.filter((p) => p.approved && p.track === e.track).length;
  return s.eligible;
}

// ---------- overview ----------
function overview() {
  const s = summary();
  const metrics = [
    ["Eligible participants", s.eligible, "people", "teal"],
    ["Cards assigned", s.assigned, "cards", "purple"],
    ["Entered", s.entered, "flag", "orange"],
    ["Pickups confirmed", s.pickups, "gift", "teal"],
  ];
  const actions = [
    ["Assign an ID card", "Scan a fresh card and find its participant.", "scan", "qa-assign"],
    ["Confirm a pickup", "Choose an activity and scan a card.", "gift", "qa-pickup"],
    role === "organizer"
      ? ["Print ID cards", "Generate a batch of printable QR cards.", "cards", "go-cards"]
      : ["Find a participant", "Search by name, team, track or ID.", "search", "go-people"],
  ];
  return (
    head(
      "Event overview",
      "Check-in and pickup activity across every desk at " + eventName() + ".",
      btn(icon("scan") + "Open scan desk", "go-scan", "primary"),
    ) +
    '<section class="hero"><div class="mesh mesh-soft" aria-hidden="true"></div>' +
    metroSvg("metro metro-hero") +
    '<div class="hero-copy"><small>Event workspace</small><h2>' +
    esc(eventName()) +
    "</h2><p>" +
    esc(deskLabel || "Main desk") +
    " · signed in as " +
    esc(role === "organizer" ? "organizer" : "volunteer") +
    "</p></div>" +
    ring(s.assigned, s.eligible, "cards assigned") +
    "</section>" +
    '<div class="metrics">' +
    metrics
      .map(
        ([label, n, ic, tone]) =>
          '<div class="metric tone-' +
          tone +
          '"><div class="spread"><span>' +
          label +
          '</span><span class="iconbox">' +
          icon(ic) +
          "</span></div><strong>" +
          fmt(n) +
          "</strong>" +
          (label === "Eligible participants" && s.total
            ? "<p>of " + fmt(s.total) + " registered</p>"
            : "") +
          "</div>",
      )
      .join("") +
    "</div>" +
    '<section class="panel progress-panel"><h2>Check-in progress</h2>' +
    '<div class="progress-row"><div class="spread"><span>Cards assigned</span><strong>' +
    fmt(s.assigned) +
    " / " +
    fmt(s.eligible) +
    " eligible</strong></div>" +
    progressBar(s.assigned, s.eligible, "bar-purple") +
    '</div><div class="progress-row"><div class="spread"><span>Entered the venue</span><strong>' +
    fmt(s.entered) +
    " / " +
    fmt(s.eligible) +
    " eligible</strong></div>" +
    progressBar(s.entered, s.eligible, "bar-orange") +
    "</div>" +
    (s.eligible === 0
      ? '<p class="hint">' +
        (role === "organizer"
          ? "No eligible participants yet. Import the registration CSV from Participants to get started."
          : "No eligible participants yet. An organizer needs to import the roster first.") +
        "</p>"
      : "") +
    "</section>" +
    "<h2 class=\"section-title\">Desk actions</h2>" +
    '<div class="actions">' +
    actions
      .map(
        ([name, desc, ic, act]) =>
          '<button type="button" class="action" data-act="' +
          act +
          '"><span class="iconbox">' +
          icon(ic) +
          '</span><span class="action-title">' +
          name +
          icon("arrow") +
          "</span><p>" +
          desc +
          "</p></button>",
      )
      .join("") +
    "</div>" +
    '<section class="panel"><div class="spread"><h2>Pickup activities</h2>' +
    btn("View activities", "go-stations", "ghost") +
    "</div>" +
    activityBars(4) +
    "</section>"
  );
}
function activityBars(limit = Infinity) {
  if (!data.activities.length)
    return emptyState(
      "No pickup activities yet",
      role === "organizer"
        ? "Create one for lunch, swag or kits from the Activities view."
        : "An organizer will add activities here when pickups open.",
      role === "organizer"
        ? btn(icon("plus") + "Create an activity", "go-stations", "primary")
        : "",
    );
  return data.activities
    .slice(0, limit)
    .map((a) => {
      const denom = activityDenominator(a);
      return (
        '<div class="activity-row"><div class="spread"><div><strong>' +
        esc(a.name) +
        "</strong> " +
        (isOpen(a) ? pill("Open", "ok") : pill("Closed", "warn")) +
        "<p>" +
        fmt(a.count || 0) +
        " collected" +
        (denom ? " of " + fmt(denom) : "") +
        " · " +
        esc(eligibilityLabel(a)) +
        "</p></div>" +
        btn("Open station", "station-" + a.id, isOpen(a) ? "" : "ghost") +
        "</div>" +
        progressBar(a.count || 0, denom, "bar-teal") +
        "</div>"
      );
    })
    .join("");
}

// ---------- scan desk ----------
function personLine(p) {
  const bits = [p.team, p.track, p.regId ? "ID " + p.regId : "", p.email].filter(
    Boolean,
  );
  return (
    "<strong>" +
    esc(p.name) +
    "</strong>" +
    (bits.length ? "<p>" + esc(bits.join(" · ")) + "</p>" : "")
  );
}
function statusOf(p) {
  if (!p.approved) return ["Ineligible", "bad"];
  if (p.entered) return ["Entered", "ok"];
  if (p.card) return ["Assigned", "info"];
  return ["Unassigned", "warn"];
}
function activityOptions() {
  return (
    '<label for="activityselect">Pickup activity</label><select id="activityselect">' +
    '<option value="">Choose an activity</option>' +
    data.activities
      .map(
        (a) =>
          '<option value="' +
          esc(a.id) +
          '" ' +
          (a.id === activity ? "selected" : "") +
          ">" +
          esc(a.name) +
          (isOpen(a) ? "" : " (closed)") +
          " · " +
          fmt(a.count || 0) +
          " collected</option>",
      )
      .join("") +
    "</select>" +
    (data.activities.length
      ? ""
      : '<p class="hint">No activities yet.' +
        (role === "organizer" ? " Create one in Activities first." : "") +
        "</p>")
  );
}
function scanner() {
  const a = data.activities.find((x) => x.id === activity);
  return (
    '<div class="scan-head"><div><p class="eyebrow">' +
    esc(eventName()) +
    " · " +
    esc(deskLabel || "Main desk") +
    "</p><h1>Scan desk</h1><p>Scan the printed QR, or type the eight-character card ID.</p></div></div>" +
    '<div class="scanbox">' +
    '<div class="segmented" role="group" aria-label="Scan mode">' +
    btn(
      icon("cards") + "Assign cards",
      "mode-assign",
      mode === "assign" ? "active" : "",
      'aria-pressed="' + (mode === "assign") + '"',
    ) +
    btn(
      icon("gift") + "Record pickups",
      "mode-pickup",
      mode === "pickup" ? "active" : "",
      'aria-pressed="' + (mode === "pickup") + '"',
    ) +
    "</div>" +
    (mode === "pickup"
      ? '<section class="panel compact">' +
        activityOptions() +
        (a
          ? '<p class="hint">' +
            esc(eligibilityLabel(a)) +
            (isOpen(a)
              ? ""
              : " · This activity is closed; pickups are paused.") +
            "</p>"
          : "") +
        "</section>"
      : "") +
    (mode === "assign" && team ? teamBanner() : "") +
    '<form id="lookup" class="panel scanner-panel">' +
    '<div class="camera-stage" id="camera" hidden>' +
    '<video id="cam-video" autoplay playsinline muted aria-label="Camera preview"></video>' +
    '<div class="corners" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
    '<p class="camera-hint">Point the camera at the card QR</p>' +
    btn("Stop camera", "stop", "camera-stop") +
    "</div>" +
    '<div class="spread"><h2>Read a card</h2>' +
    btn(icon("scan") + "Start camera", "camera", "primary") +
    "</div>" +
    '<label for="manual">Card ID</label>' +
    '<div class="row"><input id="manual" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX XXXX" class="card-input">' +
    '<button class="dark big">Find card</button></div>' +
    '<p class="hint">Tip: the ID is printed under the QR on every ' +
    esc(eventName()) +
    " card.</p></form>" +
    scanResult() +
    "</div>"
  );
}
function teamBanner() {
  const info = teamInfo;
  return (
    '<div class="notice team-banner"><div class="spread"><span><strong>' +
    esc(team) +
    "</strong>" +
    (info
      ? " · " +
        fmt(info.assigned) +
        " of " +
        fmt(info.total) +
        (info.capped ? "+" : "") +
        " teammates assigned"
      : " · assigning teammates next") +
    "</span>" +
    btn("Clear team", "clear-team", "ghost") +
    "</div>" +
    (info ? progressBar(info.assigned, info.total, "bar-purple") : "") +
    "</div>"
  );
}
async function fetchTeamProgress() {
  if (!team) {
    teamInfo = null;
    return;
  }
  if (data.people) {
    const members = data.people.filter((p) => p.team === team && p.approved);
    teamInfo = {
      assigned: members.filter((p) => p.card).length,
      total: members.length,
      capped: false,
    };
    return;
  }
  try {
    const r = await api(
      "search?q=" + encodeURIComponent(team) + "&limit=20",
    );
    const members = (r.results || []).filter(
      (p) => (p.team || "").toLowerCase() === team.toLowerCase() && p.approved,
    );
    teamInfo = {
      assigned: members.filter((p) => p.card).length,
      total: members.length,
      capped: (r.results || []).length >= 20,
    };
  } catch {
    teamInfo = null;
  }
}
function stateBanner(kind, ic, title, detail) {
  return (
    '<div class="state state-' +
    kind +
    '" role="status">' +
    icon(ic, "icon state-icon") +
    "<div><strong>" +
    esc(title) +
    "</strong>" +
    (detail ? "<p>" + esc(detail) + "</p>" : "") +
    "</div></div>"
  );
}
function recoveryPanel() {
  if (role !== "organizer" || !card) return "";
  const p = card.person;
  const actions = [];
  if (p && !card.card.void)
    actions.push(["unassign", "Unassign card", "undo"]);
  if (!card.card.void) actions.push(["void", "Void card", "ban"]);
  if (p?.entered) actions.push(["undo-entry", "Undo entry", "undo"]);
  if (mode === "pickup" && card.pickup)
    actions.push(["undo-pickup", "Undo pickup", "undo"]);
  if (!actions.length) return "";
  const warnings = {
    unassign:
      "This frees the card and removes it from the participant. They will need a card assigned again at check-in.",
    void: "A void card can never be assigned, entered or used for pickups. Use this for lost or damaged cards, then issue a fresh card.",
    "undo-entry":
      "This removes the participant's entered mark. They will show as assigned but not entered.",
    "undo-pickup":
      "This removes the recorded pickup for this activity, so it can be collected again.",
  };
  if (confirmRecovery && warnings[confirmRecovery]) {
    const label = actions.find(([k]) => k === confirmRecovery)?.[1] || "Confirm";
    return (
      '<div class="recovery confirm-box" role="alertdialog" aria-label="Confirm recovery action">' +
      "<h3>" +
      esc(label) +
      "?</h3><p>" +
      esc(warnings[confirmRecovery]) +
      '</p><div class="row">' +
      btn(icon("check") + "Yes, " + label.toLowerCase(), "recover-confirm", "danger") +
      btn("Cancel", "recover-cancel", "ghost") +
      "</div></div>"
    );
  }
  return (
    '<div class="recovery"><h3>Organizer recovery</h3><div class="row">' +
    actions
      .map(([k, label, ic]) => btn(icon(ic) + label, "recover-" + k, "ghost danger-ghost"))
      .join("") +
    "</div></div>"
  );
}
function scanResult() {
  if (!card) return "";
  const p = card.person;
  const a = data.activities.find((x) => x.id === activity);
  let html = '<section class="panel result" aria-live="polite">';
  if (success && success.cardId === card.card.id)
    html +=
      '<div class="success" role="status"><svg class="success-check" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l8 8 15-16"/></svg><div><strong>' +
      esc(success.title) +
      "</strong><p>" +
      esc(success.detail) +
      "</p></div></div>";
  html +=
    '<div class="spread result-head"><h2>Card <span class="mono">' +
    esc(card.card.id) +
    "</span></h2>" +
    (card.card.void
      ? pill("VOID", "bad")
      : p
        ? pill(statusOf(p)[0], statusOf(p)[1])
        : pill("Unassigned", "warn")) +
    "</div>";

  if (card.card.void) {
    html += stateBanner(
      "bad",
      "ban",
      "This card is VOID",
      "It cannot be assigned, entered or used for pickups." +
        (card.card.voidedAt ? " Voided " + date(card.card.voidedAt) + "." : "") +
        " Issue the participant a fresh card.",
    );
    if (p) html += '<div class="person-card">' + personLine(p) + "</div>";
  } else if (mode === "pickup") {
    if (!a) {
      html += stateBanner(
        "warn",
        "alert",
        "Choose a pickup activity first",
        "Pick the activity above, then this card can be checked for it.",
      );
      if (p) html += '<div class="person-card">' + personLine(p) + "</div>";
    } else if (!p) {
      html += stateBanner(
        "warn",
        "alert",
        "Card not assigned yet",
        "Assign this card at check-in before recording a pickup.",
      );
    } else {
      html += '<div class="person-card">' + personLine(p) + "</div>";
      if (!p.approved)
        html += stateBanner(
          "bad",
          "x",
          "Registration ineligible",
          "This participant is not eligible for " + eventName() + " pickups.",
        );
      else if (card.pickup)
        html += stateBanner(
          "info",
          "check",
          "Already collected",
          a.name + " was collected " + date(card.pickup.time) + ".",
        );
      else if (!isOpen(a))
        html += stateBanner(
          "warn",
          "lock",
          "Activity closed",
          a.name + " is closed, so pickups are paused. An organizer can reopen it in Activities.",
        );
      else {
        const e = a.eligibility || { type: "all" };
        const mismatch =
          (e.type === "entered" && !p.entered) ||
          (e.type === "track" && p.track && e.track && p.track !== e.track);
        if (mismatch)
          html += stateBanner(
            "warn",
            "alert",
            "Not eligible for this activity",
            e.type === "entered"
              ? a.name + " is for entered participants only, and this participant has not entered yet."
              : a.name + " is for the " + e.track + " track.",
          );
        else
          html +=
            '<p class="confirm-line">Confirm <strong>' +
            esc(a.name) +
            "</strong> pickup for <strong>" +
            esc(p.name) +
            "</strong> at " +
            esc(eventName()) +
            '?</p><div class="row">' +
            btn(
              icon("check") + "Confirm pickup · " + esc(a.name),
              "confirm-pickup",
              "primary big",
            ) +
            "</div>";
      }
    }
  } else if (p) {
    html += '<div class="person-card">' + personLine(p) + "</div>";
    if (!p.approved)
      html += stateBanner(
        "bad",
        "x",
        "Registration ineligible",
        "This participant is not eligible to enter " + eventName() + ".",
      );
    else if (p.entered)
      html += stateBanner(
        "ok",
        "check",
        "Already entered",
        p.name + " entered " + eventName() + " · " + date(p.entered) + ".",
      );
    else
      html +=
        '<p class="confirm-line">Mark <strong>' +
        esc(p.name) +
        "</strong> as entered at " +
        esc(eventName()) +
        '?</p><div class="row">' +
        btn(icon("flag") + "Confirm entry · " + esc(eventName()), "confirm-entry", "primary big") +
        "</div>";
  } else if (candidate) {
    html +=
      '<div class="person-card selected">' +
      personLine(candidate) +
      (candidate.track ? pill(candidate.track, "info") : "") +
      "</div>" +
      '<label class="check-row"><input id="entered" type="checkbox" checked> Mark as entered at ' +
      esc(eventName()) +
      '</label><p class="confirm-line">Assign card <span class="mono">' +
      esc(card.card.id) +
      "</span> to <strong>" +
      esc(candidate.name) +
      "</strong>?</p>" +
      '<div class="row">' +
      btn(icon("check") + "Confirm assignment · " + esc(eventName()), "confirm-assign", "primary big") +
      btn("Choose another person", "deselect", "ghost") +
      "</div>";
  } else {
    html +=
      stateBanner(
        "info",
        "search",
        "Fresh card — who is it for?",
        "Search unassigned participants by name, team, track, email or participant ID.",
      ) +
      '<label for="find">Find participant</label>' +
      '<div class="code-field">' +
      icon("search", "icon field-icon") +
      '<input id="find" autocomplete="off" placeholder="Name, team, track or ID" value="' +
      esc(candQuery) +
      '"></div>' +
      '<div id="candidates" aria-live="polite">' +
      candidateList() +
      "</div>";
  }
  html +=
    '<div class="row result-foot">' +
    btn(icon("scan") + "Scan next card", "scan-next", "ghost") +
    "</div>" +
    recoveryPanel() +
    "</section>";
  return html;
}
function candidateList() {
  if (candResults === null) return skeleton(3);
  if (!candResults.length)
    return emptyState(
      "No unassigned match",
      candQuery
        ? "Nobody unassigned matches “" + candQuery + "”. Check the spelling, or clear the search."
        : "Everyone eligible already has a card, or the roster is empty.",
    );
  return candResults
    .map(
      (p) =>
        '<button type="button" data-act="person-' +
        esc(p.id) +
        '" class="cardsel"><span>' +
        personLine(p) +
        "</span><span class=\"cardsel-side\">" +
        (p.track ? pill(p.track, "info") : "") +
        icon("arrow") +
        "</span></button>",
    )
    .join("");
}
let candTimer;
async function loadCandidates() {
  const ticket = ++searchTicket;
  const q = candQuery;
  try {
    const r = await api(
      "search?unassigned=1&limit=20&q=" + encodeURIComponent(q),
    );
    if (ticket !== searchTicket || view !== "scan") return;
    candResults = (r.results || []).filter(
      (p) =>
        p.approved &&
        !p.card &&
        !(team && q === team && p.team !== team),
    );
  } catch (e) {
    if (ticket !== searchTicket) return;
    candResults = [];
    notify(e.message);
  }
  const el = $("#candidates");
  if (el) el.innerHTML = candidateList();
}
async function lookup(id, opts = {}) {
  const clean = String(id || "").trim();
  if (!clean) throw Error("Enter the eight characters printed on the card.");
  if (mode === "pickup" && !activity && !opts.allowNoActivity)
    throw Error("Choose a pickup activity first, then scan the card.");
  const ticket = ++scanVersion;
  card = null;
  candidate = null;
  confirmRecovery = "";
  success = null;
  candResults = null;
  render();
  const result = await api(
    "cards/" +
      encodeURIComponent(clean) +
      (mode === "pickup" && activity
        ? "?activity=" + encodeURIComponent(activity)
        : ""),
  );
  if (ticket !== scanVersion) return;
  card = result;
  if (opts.success) success = { ...opts.success, cardId: card.card.id };
  candQuery = mode === "assign" && !card.person && team ? team : "";
  render();
  if (mode === "assign" && !card.person && !card.card.void) loadCandidates();
  $(".result")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function stopCamera() {
  run++;
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  const stage = $("#camera");
  if (stage) stage.hidden = true;
}
async function camera() {
  if (mode === "pickup" && !activity)
    throw Error("Choose a pickup activity first, then start the camera.");
  if (!navigator.mediaDevices?.getUserMedia)
    throw Error(
      "Camera access needs HTTPS or localhost. You can type the printed card ID instead.",
    );
  if (typeof window.jsQR !== "function")
    throw Error("The QR decoder did not load. Type the printed card ID instead.");
  stopCamera();
  const session = run;
  let acquired;
  try {
    acquired = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 720 } },
      audio: false,
    });
  } catch {
    throw Error(
      "Camera permission was blocked. Allow camera access, or type the printed card ID.",
    );
  }
  if (run !== session) {
    acquired.getTracks().forEach((t) => t.stop());
    return;
  }
  stream = acquired;
  const video = $("#cam-video");
  const stage = $("#camera");
  if (!video || !stage) {
    stopCamera();
    return;
  }
  stage.hidden = false;
  video.srcObject = stream;
  await video.play().catch(() => {});
  stage.scrollIntoView({ block: "nearest", behavior: "smooth" });
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const frame = () => {
    if (run !== session) return;
    if (video.readyState >= 2 && video.videoWidth) {
      canvas.width = 480;
      canvas.height = Math.round((480 * video.videoHeight) / video.videoWidth);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const qr = window.jsQR(pixels.data, pixels.width, pixels.height);
      if (qr) {
        stopCamera();
        const raw = String(qr.data || "").trim();
        const match = raw.match(/[A-Za-z0-9]{4}[- ]?[A-Za-z0-9]{4}/);
        lookup(match ? match[0] : raw).catch((e) => notify(e.message));
        return;
      }
    }
    setTimeout(frame, 140);
  };
  frame();
}

// ---------- participants ----------
const MAP_KEYS = [
  ["name", "Name"],
  ["email", "Email"],
  ["team", "Team"],
  ["role", "Team role"],
  ["track", "Track"],
  ["status", "Registration status"],
  ["regId", "Participant ID"],
];
function importForm() {
  if (!preview)
    return (
      '<section class="panel"><h2>' +
      icon("upload") +
      ' Import participants</h2><p>Upload the registration CSV. You will review column mapping and a change preview before anything is saved.</p>' +
      '<label class="file-drop">Registration CSV<input id="file" type="file" accept=".csv,text/csv"></label></section>'
    );
  const selectors = MAP_KEYS.map(([k, label]) => {
    const v = mapping?.[k] ?? preview.defaults?.[k] ?? -1;
    return (
      '<label>' +
      label +
      '<select id="map-' +
      k +
      '" class="map-select" data-key="' +
      k +
      '">' +
      '<option value="-1"' + (v === -1 ? " selected" : "") + ">None</option>" +
      preview.headers
        .map(
          (h, i) =>
            '<option value="' +
            i +
            '"' +
            (i === v ? " selected" : "") +
            ">" +
            esc(h) +
            " · column " +
            (i + 1) +
            "</option>",
        )
        .join("") +
      "</select></label>"
    );
  }).join("");
  const d = preview.diff;
  const diffHtml = d
    ? '<div class="diff-grid" aria-label="Import preview">' +
      [
        ["New", d.new, "ok"],
        ["Updated", d.updated, "info"],
        ["Becoming ineligible", d.becomingIneligible, "warn"],
        ["Missing from file", d.missing, "warn"],
        ["Skipped rows", d.skipped, "bad"],
      ]
        .map(
          ([label, n, tone]) =>
            '<div class="diff-cell tone-' +
            tone +
            '"><strong>' +
            fmt(n) +
            "</strong><span>" +
            label +
            "</span></div>",
        )
        .join("") +
      "</div>"
    : '<p class="notice">Choose a Name column plus an Email or Participant ID column to see the change preview.</p>';
  const skipped = preview.skippedRows || [];
  return (
    '<form class="panel" id="import"><h2>Review ' +
    fmt(preview.count) +
    ' rows</h2><p>Match the columns below. Participant ID (or email) identifies each person, so re-importing updates people instead of duplicating them. Unmapped columns keep their existing values.</p>' +
    '<div class="map">' +
    selectors +
    "</div>" +
    '<div id="import-diff">' +
    diffHtml +
    skippedTable(skipped) +
    "</div>" +
    '<div class="sample"><table><caption class="sr-only">First rows of the CSV</caption><tr>' +
    preview.headers.map((h, i) => "<th>" + esc(h) + " #" + (i + 1) + "</th>").join("") +
    "</tr>" +
    (preview.rows || [])
      .map((row) => "<tr>" + row.map((s) => "<td>" + esc(s) + "</td>").join("") + "</tr>")
      .join("") +
    "</table></div>" +
    '<label class="check-row"><input id="mark-missing" type="checkbox" ' +
    (markMissing ? "checked" : "") +
    "> Mark people missing from this file as ineligible</label>" +
    '<p class="hint">Leave this off for a partial file. Turn it on only when this CSV is the complete, final roster.</p>' +
    '<div class="row"><button class="primary big">' +
    icon("check") +
    "Import roster</button>" +
    btn("Cancel", "cancel-import", "ghost") +
    "</div></form>"
  );
}

function guessMapping(pv) {
  const aliases = {
    name: /^(full\s*)?name$/i,
    email: /e-?mail/i,
    team: /^team(\s*name)?$/i,
    role: /role/i,
    track: /track/i,
    status: /status/i,
    regId: /participant\s*id|registration\s*id|reg\.?\s*id|attendee\s*id/i,
  };
  const result = Object.fromEntries(
    MAP_KEYS.map(([k]) => [k, pv.defaults?.[k] ?? -1]),
  );
  const used = new Set(Object.values(result).filter((v) => v >= 0));
  let changed = false;
  for (const [k] of MAP_KEYS) {
    if (result[k] >= 0) continue;
    const idx = (pv.headers || []).findIndex(
      (h, i) => !used.has(i) && aliases[k].test(String(h).trim()),
    );
    if (idx >= 0) {
      result[k] = idx;
      used.add(idx);
      changed = true;
    }
  }
  return { mapping: result, changed };
}
function skippedTable(rows) {
  if (!rows?.length) return "";
  const shown = rows.slice(0, 50);
  return (
    '<h3 class="sub-title">Skipped rows (' +
    fmt(rows.length) +
    ')</h3><div class="sample"><table><tr><th>Row</th><th>Name</th><th>Email</th><th>Reason</th></tr>' +
    shown
      .map(
        (r) =>
          "<tr><td>" +
          esc(r.row) +
          "</td><td>" +
          esc(r.name || "—") +
          "</td><td>" +
          esc(r.email || "—") +
          "</td><td>" +
          esc(r.reason || "") +
          "</td></tr>",
      )
      .join("") +
    "</table></div>" +
    (rows.length > shown.length
      ? '<p class="hint">Showing the first 50 skipped rows.</p>'
      : "")
  );
}
function matchesPerson(p, q) {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [p.name, p.email, p.team, p.track, p.regId, p.role].some((x) =>
    String(x || "").toLowerCase().includes(needle),
  );
}
function personRow(p, editable) {
  const [label, tone] = statusOf(p);
  return (
    '<div class="item person-item"><div class="person-main">' +
    personLine(p) +
    '<div class="pill-row">' +
    pill(label, tone) +
    (p.track ? pill(p.track, "info") : "") +
    (p.role ? pill(p.role) : "") +
    (p.card ? pill("Card " + p.card) : "") +
    "</div></div>" +
    (editable ? btn(icon("edit") + "Edit", "edit-" + p.id, "ghost") : "") +
    "</div>"
  );
}
function rosterList() {
  const all = data.people || [];
  const filtered = all.filter((p) => {
    if (!matchesPerson(p, query)) return false;
    if (peopleFilter === "eligible") return p.approved;
    if (peopleFilter === "assigned") return !!p.card;
    if (peopleFilter === "entered") return !!p.entered;
    if (peopleFilter === "ineligible") return !p.approved;
    return true;
  });
  const list = filtered
    .slice(pg * 20, pg * 20 + 20)
    .map((p) => personRow(p, true))
    .join("");
  return (
    (list ||
      emptyState(
        "No participants found",
        all.length
          ? "Try a different search or filter."
          : "Import the registration CSV above to build the roster.",
      )) +
    '<div class="pager">' +
    (pg ? btn("Previous", "prev", "ghost") : "") +
    "<small>" +
    fmt(filtered.length) +
    " results" +
    (filtered.length ? " · page " + (pg + 1) + " of " + Math.ceil(filtered.length / 20) : "") +
    "</small>" +
    (filtered.length > (pg + 1) * 20 ? btn("Next", "next", "ghost") : "") +
    "</div>"
  );
}
function personFormFields(prefix, p = {}) {
  const field = (id, label, value, attrs = "") =>
    '<label>' +
    label +
    '<input id="' +
    prefix +
    "-" +
    id +
    '" value="' +
    esc(value || "") +
    '" ' +
    attrs +
    "></label>";
  return (
    '<div class="form-grid">' +
    field("name", "Full name", p.name, 'required maxlength="120"') +
    field("email", "Email (optional for walk-ins)", p.email, 'type="email" maxlength="160"') +
    field("team", "Team", p.team, 'maxlength="120"') +
    field("role", "Team role", p.role, 'maxlength="80"') +
    field("track", "Track", p.track, 'maxlength="80" placeholder="e.g. Mobility"') +
    field("regid", "Participant ID (optional)", p.regId, 'maxlength="80"') +
    "</div>" +
    '<label class="check-row"><input id="' +
    prefix +
    '-approved" type="checkbox" ' +
    (p.approved === false ? "" : "checked") +
    "> Eligible for " +
    esc(eventName()) +
    "</label>"
  );
}
function readPersonForm(prefix) {
  const v = (id) => $("#" + prefix + "-" + id)?.value.trim() || "";
  return {
    name: v("name"),
    email: v("email"),
    team: v("team"),
    role: v("role"),
    track: v("track"),
    regId: v("regid"),
    approved: $("#" + prefix + "-approved")?.checked === true,
  };
}
function peopleView() {
  if (role !== "organizer") {
    return (
      head(
        "Participants",
        "Search the " + eventName() + " roster. Emails are masked for volunteers.",
      ) +
      '<section class="panel"><label for="vol-search">Search participants</label>' +
      '<div class="code-field">' +
      icon("search", "icon field-icon") +
      '<input id="vol-search" autocomplete="off" placeholder="Name, team, track or participant ID" value="' +
      esc(volQuery) +
      '"></div><div id="roster" aria-live="polite">' +
      volList() +
      "</div></section>"
    );
  }
  const all = data.people || [];
  const counts = {
    all: all.length,
    eligible: all.filter((p) => p.approved).length,
    assigned: all.filter((p) => p.card).length,
    entered: all.filter((p) => p.entered).length,
    ineligible: all.filter((p) => !p.approved).length,
  };
  const editing = all.find((p) => p.id === editingId);
  return (
    head(
      "Participants",
      "Search the roster, check assignments, add walk-ins and import registrations.",
      '<a class="btn primary" href="/api/export.csv?event=' +
        encodeURIComponent(currentEvent) +
        '">' +
        icon("download") +
        "Export CSV</a>",
    ) +
    (importResult
      ? '<section class="panel result-note" role="status"><div class="spread"><h2>Import finished</h2>' +
        btn("Dismiss", "dismiss-import", "ghost") +
        "</div><p>" +
        fmt(importResult.saved) +
        " participants saved · " +
        fmt(importResult.skipped) +
        " rows skipped" +
        (importResult.markedMissing
          ? " · " + fmt(importResult.markedMissing) + " missing marked ineligible"
          : "") +
        ".</p>" +
        skippedTable(importResult.skippedRows || []) +
        "</section>"
      : "") +
    importForm() +
    '<section class="panel"><div class="spread"><h2>Walk-in participant</h2>' +
    btn(
      showWalkin ? "Close" : icon("plus") + "Add walk-in",
      "toggle-walkin",
      showWalkin ? "ghost" : "",
    ) +
    "</div>" +
    (showWalkin
      ? '<form id="walkin"><p>For someone registering at the desk. Email and participant ID are optional.</p>' +
        personFormFields("wi") +
        '<div class="row"><button class="primary big">' +
        icon("plus") +
        "Add participant</button></div></form>"
      : "<p>Add someone who is not on the imported roster.</p>") +
    "</section>" +
    (editing
      ? '<form class="panel edit-panel" id="edit-person"><h2>Edit participant</h2>' +
        personFormFields("ep", editing) +
        '<div class="row"><button class="primary big">' +
        icon("check") +
        "Save changes</button>" +
        btn("Cancel", "cancel-edit", "ghost") +
        "</div></form>"
      : "") +
    '<section class="panel"><label for="search">Search the roster</label>' +
    '<div class="code-field">' +
    icon("search", "icon field-icon") +
    '<input id="search" autocomplete="off" placeholder="Name, email, team, track or ID" value="' +
    esc(query) +
    '"></div>' +
    '<div class="chips" role="group" aria-label="Filter participants">' +
    Object.entries(counts)
      .map(([k, n]) =>
        btn(
          k[0].toUpperCase() + k.slice(1) + " · " + fmt(n),
          "filter-" + k,
          "chip" + (peopleFilter === k ? " active" : ""),
          'aria-pressed="' + (peopleFilter === k) + '"',
        ),
      )
      .join("") +
    '</div><div id="roster">' +
    rosterList() +
    "</div></section>"
  );
}
function volList() {
  if (volResults === null) return skeleton(4);
  if (!volResults.length)
    return emptyState(
      "No participants found",
      volQuery
        ? "Nobody matches “" + volQuery + "”. Try a team or track name."
        : "The roster looks empty. An organizer may still need to import it.",
    );
  return (
    volResults.map((p) => personRow(p, false)).join("") +
    '<p class="hint">Showing up to 20 matches. Keep typing to narrow the search.</p>'
  );
}
let volTimer;
async function loadVolSearch() {
  const ticket = ++searchTicket;
  try {
    const r = await api("search?limit=20&q=" + encodeURIComponent(volQuery));
    if (ticket !== searchTicket || view !== "people") return;
    volResults = r.results || [];
  } catch (e) {
    if (ticket !== searchTicket) return;
    volResults = [];
    notify(e.message);
  }
  const el = $("#roster");
  if (el && role !== "organizer") el.innerHTML = volList();
}

// ---------- ID cards ----------
function cardsView() {
  const formatCard = (value, title, detail, art) =>
    '<label class="format-card"><input type="radio" name="print-format" value="' +
    value +
    '"' +
    (printFormat === value ? " checked" : "") +
    ">" +
    art +
    "<strong>" +
    title +
    "</strong><span>" +
    detail +
    "</span></label>";
  const badgeArt =
    '<svg viewBox="0 0 90 64" class="format-art" aria-hidden="true"><rect x="6" y="6" width="78" height="52" rx="7" class="art-card"/><path class="line line-purple" d="M12 46 C30 46 36 22 54 22 S 76 36 80 34"/><rect x="58" y="12" width="18" height="18" rx="3" class="art-qr"/><path d="M62 16h4v4h-4zm7 0h4v4h-4zm-7 7h4v4h-4zm8 2 3-3" class="art-qr-lines"/></svg>';
  const qrArt =
    '<svg viewBox="0 0 90 64" class="format-art" aria-hidden="true">' +
    [8, 36, 64]
      .map(
        (x) =>
          '<rect x="' + x + '" y="10" width="20" height="20" rx="3" class="art-qr"/><path d="M' +
          (x + 4) + ' 14h4v4h-4zm8 0h4v4h-4zm-8 8h4v4h-4z" class="art-qr-lines"/><rect x="' +
          x + '" y="38" width="20" height="20" rx="3" class="art-qr"/><path d="M' +
          (x + 4) + ' 42h4v4h-4zm8 8h4v4h-4z" class="art-qr-lines"/>',
      )
      .join("") +
    "</svg>";
  return (
    head(
      "ID cards",
      "Print a batch now, then assign each card when its participant arrives at " +
        eventName() +
        ".",
    ) +
    '<form class="panel" id="batch"><h2>Generate a batch</h2>' +
    '<div class="format-grid" role="radiogroup" aria-label="Print format">' +
    formatCard("badge", "Badge", "10 per A4 sheet · name-ready Junction 2027 badge", badgeArt) +
    formatCard("qr", "QR only", "35 per A4 sheet · compact codes with cut guides", qrArt) +
    "</div>" +
    '<label for="quantity">Quantity</label>' +
    '<div class="row"><input type="number" id="quantity" min="1" max="400" value="40" required inputmode="numeric">' +
    '<button class="primary big">Generate batch</button></div>' +
    '<p class="hint">Print the PDF at actual size (100%), not “fit to page”.</p></form>' +
    '<section class="panel"><h2>Print batches</h2>' +
    (data.batches.length
      ? '<div class="batch-grid">' +
        data.batches.map(batchCard).join("") +
        "</div>"
      : emptyState(
          "No batches yet",
          "Generated batches will appear here with assigned and void progress.",
        )) +
    "</section>"
  );
}
function batchCard(b) {
  const format = b.format || batchFormats.get(b.id) || "badge";
  const assigned = b.assignedCount ?? 0;
  const voided = b.voidCount ?? 0;
  const downloaded = downloadedBatches.has(b.id);
  return (
    '<article class="batch-card"><div class="spread"><strong>' +
    fmt(b.count) +
    (format === "qr" ? " QR codes" : " badges") +
    "</strong>" +
    pill(format === "qr" ? "QR only" : "Badge", "info") +
    "</div><p>" +
    esc(date(b.created)) +
    ' · batch <span class="mono">' +
    esc(String(b.id).slice(0, 8)) +
    "</span></p>" +
    '<div class="progress-row"><div class="spread"><span>Assigned</span><strong>' +
    fmt(assigned) +
    " / " +
    fmt(b.count) +
    "</strong></div>" +
    progressBar(assigned, b.count, "bar-purple") +
    "</div>" +
    (voided ? '<p>' + pill(fmt(voided) + " void", "bad") + "</p>" : "") +
    (reprintId === b.id
      ? '<div class="confirm-box" role="alertdialog" aria-label="Confirm reprint"><h3>Reprint this batch?</h3><p>You already downloaded this batch in this session. Printing it again creates duplicate physical cards with the same codes. Only reprint if the first print was lost or damaged, and destroy any extra copies.</p><div class="row">' +
        btn(icon("download") + "Yes, download again", "reprint-" + b.id, "danger") +
        btn("Cancel", "cancel-reprint", "ghost") +
        "</div></div>"
      : btn(
          icon("download") + (downloaded ? "Download PDF again" : "Download PDF"),
          "download-" + b.id,
          downloaded ? "" : "primary",
        )) +
    "</article>"
  );
}
function downloadBatch(id) {
  downloadedBatches.add(id);
  const a = document.createElement("a");
  a.href =
    "/api/batches/" + encodeURIComponent(id) + "/print?event=" + encodeURIComponent(currentEvent);
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// ---------- activities ----------
function eligibilityFields(prefix, a = {}) {
  const e = a.eligibility || { type: "all", track: "" };
  const opt = (v, label) =>
    '<option value="' + v + '"' + (e.type === v ? " selected" : "") + ">" + label + "</option>";
  return (
    '<label>Who can collect?<select id="' +
    prefix +
    '-elig" class="elig-select" data-prefix="' +
    prefix +
    '">' +
    opt("all", "All eligible participants") +
    opt("entered", "Entered participants only") +
    opt("track", "One track only") +
    '</select></label><label id="' +
    prefix +
    '-track-wrap"' +
    (e.type === "track" ? "" : " hidden") +
    '>Track name<input id="' +
    prefix +
    '-track" maxlength="80" placeholder="e.g. Mobility" value="' +
    esc(e.track || "") +
    '"></label>'
  );
}
function stationsView() {
  return (
    head(
      "Activities",
      "Track each meal, swag item or kit pickup separately, with its own eligibility.",
    ) +
    (role === "organizer"
      ? '<form id="activity" class="panel"><h2>' +
        icon("plus") +
        ' Create an activity</h2><label for="activityname">Activity name</label>' +
        '<input id="activityname" required maxlength="80" placeholder="e.g. Saturday lunch">' +
        '<div class="form-grid">' +
        eligibilityFields("new-act") +
        '</div><button class="primary big">Create activity</button></form>'
      : "") +
    '<section class="panel"><h2>Pickup stations</h2>' +
    (data.activities.length
      ? '<div class="activity-grid">' + data.activities.map(activityCard).join("") + "</div>"
      : emptyState(
          "No pickup activities yet",
          role === "organizer"
            ? "Create the first activity above — lunch, swag, kits, anything collected by card scan."
            : "An organizer will add activities here when pickups open.",
        )) +
    "</section>"
  );
}
function activityCard(a) {
  const denom = activityDenominator(a);
  let manage = "";
  if (role === "organizer") {
    if (editingActivity === a.id) {
      manage =
        '<form id="edit-activity" class="activity-edit"><label>Activity name<input id="ea-name" required maxlength="80" value="' +
        esc(a.name) +
        '"></label><div class="form-grid">' +
        eligibilityFields("ea", a) +
        '</div><div class="row"><button class="primary">' +
        icon("check") +
        "Save</button>" +
        btn("Cancel", "cancel-act-edit", "ghost") +
        "</div></form>";
    } else if (deleteActivityId === a.id) {
      manage =
        '<div class="confirm-box" role="alertdialog" aria-label="Confirm activity deletion"><h3>Delete “' +
        esc(a.name) +
        '”?</h3><p>This permanently deletes the activity and all ' +
        fmt(a.count || 0) +
        ' recorded pickups for it. This cannot be undone.</p><div class="row">' +
        btn(icon("trash") + "Yes, delete activity", "act-delete-confirm", "danger") +
        btn("Cancel", "act-delete-cancel", "ghost") +
        "</div></div>";
    } else {
      manage =
        '<div class="row manage-row">' +
        btn(icon("edit") + "Edit", "act-edit-" + a.id, "ghost") +
        btn(
          isOpen(a) ? icon("lock") + "Close" : icon("unlock") + "Reopen",
          "act-toggle-" + a.id,
          "ghost",
        ) +
        btn(icon("trash") + "Delete", "act-delete-" + a.id, "ghost danger-ghost") +
        "</div>";
    }
  }
  return (
    '<article class="activity-card"><div class="spread"><h3>' +
    esc(a.name) +
    "</h3>" +
    (isOpen(a) ? pill("Open", "ok") : pill("Closed", "warn")) +
    "</div><p>" +
    esc(eligibilityLabel(a)) +
    '</p><div class="progress-row"><div class="spread"><span>Collected</span><strong>' +
    fmt(a.count || 0) +
    (denom ? " / " + fmt(denom) : "") +
    "</strong></div>" +
    progressBar(a.count || 0, denom, "bar-teal") +
    "</div>" +
    btn(
      icon("scan") + (isOpen(a) ? "Open station" : "Station closed"),
      "station-" + a.id,
      isOpen(a) ? "primary" : "ghost",
      isOpen(a) ? "" : 'aria-disabled="true"',
    ) +
    manage +
    "</article>"
  );
}

// ---------- audit ----------
const AUDIT_LABELS = {
  assign: "Card assigned",
  entry: "Entry confirmed",
  pickup: "Pickup confirmed",
  unassign: "Card unassigned",
  void: "Card voided",
  "undo-pickup": "Pickup undone",
  "undo-entry": "Entry undone",
  import: "Roster imported",
  "person-add": "Participant added",
  "person-edit": "Participant edited",
  "activity-create": "Activity created",
  "activity-update": "Activity updated",
  "activity-delete": "Activity deleted",
  "batch-create": "Card batch created",
  "workspace-create": "Workspace created",
  "workspace-delete": "Workspace deleted",
};
function auditView() {
  return (
    head(
      "Audit log",
      "Every assign, pickup, undo and change at " + eventName() + ", newest first.",
      btn(icon("refresh") + "Refresh", "audit-refresh", ""),
    ) +
    '<section class="panel"><label for="audit-type">Filter by type</label>' +
    '<select id="audit-type"><option value="">All types</option>' +
    Object.entries(AUDIT_LABELS)
      .map(
        ([k, label]) =>
          '<option value="' + k + '"' + (auditType === k ? " selected" : "") + ">" + label + "</option>",
      )
      .join("") +
    '</select><div id="audit-list" aria-live="polite">' +
    auditList() +
    "</div></section>"
  );
}
function auditList() {
  if (auditEntries === null) return skeleton(5);
  if (!auditEntries.length)
    return emptyState(
      "Nothing here yet",
      auditType
        ? "No “" + (AUDIT_LABELS[auditType] || auditType) + "” entries yet."
        : "Desk activity will appear here as cards are assigned and pickups recorded.",
    );
  return auditEntries
    .map((e) => {
      const tone = e.type.startsWith("undo") || e.type === "void" || e.type.endsWith("delete")
        ? "bad"
        : e.type === "assign" || e.type === "pickup" || e.type === "entry"
          ? "ok"
          : "info";
      return (
        '<div class="item audit-item"><div><div class="pill-row">' +
        pill(AUDIT_LABELS[e.type] || e.type, tone) +
        (e.role ? pill(e.role) : "") +
        (e.desk ? pill(e.desk) : "") +
        "</div>" +
        (e.detail ? "<p class=\"audit-detail\">" + esc(e.detail) + "</p>" : "") +
        ((e.personName || e.activityName || e.card)
          ? "<p>" +
            esc(
              [e.personName, e.activityName, e.card ? "Card " + e.card : ""]
                .filter(Boolean)
                .join(" · "),
            ) +
            "</p>"
          : "") +
        '</div><time class="audit-time">' +
        esc(date(e.time)) +
        "</time></div>"
      );
    })
    .join("");
}
async function loadAudit() {
  const ticket = ++auditTicket;
  auditEntries = null;
  const el = $("#audit-list");
  if (el) el.innerHTML = auditList();
  try {
    const r = await api(
      "audit?limit=200" + (auditType ? "&type=" + encodeURIComponent(auditType) : ""),
    );
    if (ticket !== auditTicket || view !== "audit") return;
    auditEntries = r.entries || [];
  } catch (e) {
    if (ticket !== auditTicket) return;
    auditEntries = [];
    notify(e.message);
  }
  const list = $("#audit-list");
  if (list) list.innerHTML = auditList();
}

// ---------- workspaces ----------
function eventPage() {
  const target = events.find((e) => e.id === deleting);
  return (
    head("Workspaces", "Choose the event for this desk, and name the desk itself.") +
    '<section class="panel"><h2>' +
    icon("desk") +
    ' This desk</h2><p>Shown in the top bar and stamped on every audit entry from this device. It is cleared when you sign out.</p>' +
    '<form id="desk-form"><label for="desk-input">Desk name or number</label>' +
    '<div class="row"><input id="desk-input" maxlength="40" autocomplete="off" value="' +
    esc(deskLabel || "Main desk") +
    '"><button class="primary">Save desk name</button></div></form></section>' +
    (role === "organizer"
      ? '<form id="new-event" class="panel"><h2>Create a workspace</h2><label>Event name<input id="event-name" maxlength="80" required placeholder="e.g. Junction 2027 — Grand Finale"></label><button class="primary">' +
        icon("plus") +
        "Create workspace</button></form>"
      : "") +
    '<section class="panel"><h2>Event workspaces</h2>' +
    (events.length
      ? events
          .map(
            (e) =>
              '<div class="item workspace-item"><div><strong>' +
              esc(displayName(e.name)) +
              "</strong><p>" +
              (e.state === "deleting"
                ? "Deletion pending — retry to finish removing it."
                : e.id === currentEvent
                  ? "Selected on this desk"
                  : "Not selected") +
              '</p></div><div class="row">' +
              (e.id === currentEvent ? pill("Current", "ok") : "") +
              (e.state === "open" && e.id !== currentEvent
                ? btn("Open", "open-event-" + e.id, "primary")
                : "") +
              (role === "organizer"
                ? btn(
                    icon("trash") + (e.state === "deleting" ? "Retry deletion" : "Delete"),
                    "delete-event-" + e.id,
                    "ghost danger-ghost",
                  )
                : "") +
              "</div></div>",
          )
          .join("")
      : emptyState("No workspaces available", "Ask an organizer to create an event workspace.")) +
    "</section>" +
    (target
      ? '<form class="panel danger-panel" id="remove-event"><h2>Delete ' +
        esc(displayName(target.name)) +
        '?</h2><p>This permanently removes its roster, cards, activities, pickup history and audit log. There is no undo.</p>' +
        (deleteError
          ? '<p class="error" role="alert">' + esc(deleteError) + "</p>"
          : "") +
        '<label>Deletion password<input id="deletion-code" type="password" required autocomplete="off"></label>' +
        '<div class="row"><button class="danger big">' +
        icon("trash") +
        "Permanently delete workspace</button>" +
        btn("Cancel", "cancel-delete", "ghost") +
        "</div></form>"
      : "")
  );
}

// ---------- render / navigation ----------
const VIEWS = {
  events: eventPage,
  overview,
  people: peopleView,
  cards: cardsView,
  stations: stationsView,
  scan: scanner,
  audit: auditView,
};
function render() {
  stopCamera();
  shell(VIEWS[view]());
}
function go(key) {
  const ticket = ++navTicket;
  scanVersion++;
  view = key;
  card = null;
  candidate = null;
  confirmRecovery = "";
  success = null;
  render();
  window.scrollTo(0, 0);
  if (key === "audit") loadAudit();
  if (key === "people" && role !== "organizer" && volResults === null)
    loadVolSearch();
  if (key !== "events" && currentEvent) {
    refresh()
      .then(() => {
        if (ticket !== navTicket || view !== key || card || stream) return;
        const active = document.activeElement;
        if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName))
          return;
        if (editingId || editingActivity || preview || showWalkin) return;
        render();
        if (key === "people" && role !== "organizer" && volResults === null)
          loadVolSearch();
      })
      .catch((e) => notify(e.message));
  }
}
function setMode(next) {
  if (mode === next) return;
  mode = next;
  confirmRecovery = "";
  success = null;
  if (card) {
    const id = card.card.id;
    lookup(id, { allowNoActivity: true }).catch((e) => notify(e.message));
  } else render();
}

// ---------- input / change ----------
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    query = e.target.value;
    pg = 0;
    const el = $("#roster");
    if (el) el.innerHTML = rosterList();
  }
  if (e.target.id === "vol-search") {
    volQuery = e.target.value;
    clearTimeout(volTimer);
    volTimer = setTimeout(loadVolSearch, 250);
  }
  if (e.target.id === "find") {
    candQuery = e.target.value;
    clearTimeout(candTimer);
    candTimer = setTimeout(loadCandidates, 250);
  }
});
document.addEventListener("change", async (e) => {
  try {
    if (e.target.id === "activityselect") {
      activity = e.target.value;
      confirmRecovery = "";
      success = null;
      if (card) await lookup(card.card.id, { allowNoActivity: true });
      else render();
    }
    if (e.target.classList?.contains("elig-select")) {
      const wrap = $("#" + e.target.dataset.prefix + "-track-wrap");
      if (wrap) wrap.hidden = e.target.value !== "track";
      if (e.target.value === "track") $("#" + e.target.dataset.prefix + "-track")?.focus();
    }
    if (e.target.name === "print-format") printFormat = e.target.value;
    if (e.target.id === "mark-missing") markMissing = e.target.checked;
    if (e.target.id === "audit-type") {
      auditType = e.target.value;
      loadAudit();
    }
    if (e.target.classList?.contains("map-select")) {
      mapping = { ...(mapping || {}), [e.target.dataset.key]: Number(e.target.value) };
      const diffEl = $("#import-diff");
      if (diffEl) diffEl.innerHTML = skeleton(2);
      const ticket = ++searchTicket;
      const fresh = await api("import/preview", { csv: csvText, mapping });
      if (ticket !== searchTicket || !preview) return;
      preview = { ...preview, ...fresh };
      render();
      $("#map-" + e.target.dataset.key)?.focus();
    }
    if (e.target.id === "file" && e.target.files[0]) {
      csvText = await e.target.files[0].text();
      preview = await api("import/preview", { csv: csvText });
      const guessed = guessMapping(preview);
      mapping = guessed.mapping;
      if (guessed.changed)
        preview = {
          ...preview,
          ...(await api("import/preview", { csv: csvText, mapping })),
        };
      markMissing = false;
      importResult = null;
      render();
      notify(
        "CSV loaded: " + fmt(preview.count) + " rows. Review the mapping and preview, then import.",
      );
    }
  } catch (err) {
    notify(err.message);
    if (preview && view === "people") render();
  }
});

// ---------- submit ----------
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const b = f.querySelector("button:not([type=button])");
  if (!b || b.disabled) return;
  b.disabled = true;
  try {
    if (f.id === "login") {
      const s = await api("login", { code: $("#code").value });
      role = s.role;
      if (!deskLabel) deskSetup();
      else await enterDesk();
    }
    if (f.id === "desk-setup") {
      setDesk($("#setup-desk").value);
      await enterDesk();
      notify("This desk is “" + deskLabel + "”.");
    }
    if (f.id === "desk-form") {
      setDesk($("#desk-input").value);
      render();
      notify("Desk name saved: “" + deskLabel + "”.");
    }
    if (f.id === "new-event") {
      const ev = await api("events", { name: $("#event-name").value });
      selectEvent(ev.id);
      await enterDesk();
      notify("Workspace “" + displayName(ev.name) + "” created.");
    }
    if (f.id === "remove-event") {
      const target = events.find((x) => x.id === deleting);
      try {
        await api("events/" + target.id + "/delete", {
          name: target.name,
          password: $("#deletion-code").value,
        });
      } catch (err) {
        deleteError =
          err.status === 403 || /deletion|disabled|password/i.test(err.message)
            ? err.message +
              " If deletion is disabled on the server, an organizer with server access needs to enable it."
            : err.message;
        render();
        $("#deletion-code")?.focus();
        return;
      }
      deleting = "";
      deleteError = "";
      if (currentEvent === target.id) selectEvent("");
      await loadEvents();
      if (currentEvent) await refresh(true);
      go("events");
      notify("Workspace deleted.");
    }
    if (f.id === "lookup") await lookup($("#manual").value);
    if (f.id === "batch") {
      const n = Number($("#quantity").value);
      printFormat =
        f.querySelector('input[name="print-format"]:checked')?.value || "badge";
      const batch = await api("batches", { count: n, format: printFormat });
      batchFormats.set(batch.id, batch.format || printFormat);
      data.batches.unshift({ assignedCount: 0, voidCount: 0, ...batch });
      render();
      notify("Batch of " + fmt(n) + " ready. Download the PDF to print.");
    }
    if (f.id === "activity") {
      const eligibilityType = $("#new-act-elig").value;
      const track = $("#new-act-track").value.trim();
      if (eligibilityType === "track" && !track)
        throw Error("Enter the track name for track-only eligibility.");
      const a = await api("activities", {
        name: $("#activityname").value,
        eligibilityType,
        track: eligibilityType === "track" ? track : "",
      });
      data.activities.unshift({
        count: 0,
        open: true,
        eligibility: { type: eligibilityType, track },
        ...a,
      });
      render();
      notify("Activity “" + a.name + "” created.");
    }
    if (f.id === "edit-activity") {
      const eligibilityType = $("#ea-elig").value;
      const track = $("#ea-track").value.trim();
      if (eligibilityType === "track" && !track)
        throw Error("Enter the track name for track-only eligibility.");
      const a = await api("activities/" + editingActivity + "/update", {
        name: $("#ea-name").value,
        eligibilityType,
        track: eligibilityType === "track" ? track : "",
      });
      const local = data.activities.find((x) => x.id === editingActivity);
      if (local)
        Object.assign(local, a, {
          eligibility: a.eligibility || { type: eligibilityType, track },
        });
      editingActivity = "";
      render();
      notify("Activity updated.");
    }
    if (f.id === "walkin") {
      const person = await api("people", readPersonForm("wi"));
      if (data.people) {
        data.people.push(person);
        data.people.sort((x, y) => x.name.localeCompare(y.name));
      }
      bumpSummary({
        total: 1,
        eligible: person.approved ? 1 : 0,
      });
      showWalkin = false;
      render();
      notify(
        person.name +
          " added" +
          (person.approved ? ". Assign them a card at the scan desk." : " as ineligible."),
      );
      syncSummary();
    }
    if (f.id === "edit-person") {
      const person = await api("people/" + editingId, readPersonForm("ep"));
      updateLocalPerson(editingId, person);
      editingId = "";
      render();
      notify(person.name + " updated.");
      syncSummary();
    }
    if (f.id === "import") {
      const finalMapping = Object.fromEntries(
        MAP_KEYS.map(([k]) => [k, Number($("#map-" + k)?.value ?? -1)]),
      );
      const r = await api("import", {
        csv: csvText,
        mapping: finalMapping,
        markMissing,
      });
      csvText = "";
      preview = null;
      mapping = null;
      markMissing = false;
      importResult = r;
      await refresh(true);
      render();
      notify(
        fmt(r.saved) +
          " participants imported. " +
          fmt(r.skipped) +
          " rows skipped.",
      );
    }
  } catch (err) {
    if (f.id === "login") {
      const el = $("#loginerror");
      if (el)
        el.textContent =
          err.status === 401
            ? "That code was not recognized. Check it and try again — organizer and volunteer codes are different."
            : err.status === 429
              ? "Too many sign-in attempts. Wait a few minutes, then try again."
              : err.message;
      $("#code")?.select();
    } else notify(err.message);
  } finally {
    b.disabled = false;
  }
});

// ---------- click actions ----------
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  const act = b.dataset.act;
  b.disabled = true;
  try {
    if (act === "toggle-code") {
      const input = $("#code");
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      b.innerHTML = icon(show ? "eyeOff" : "eye");
      b.setAttribute("aria-label", show ? "Hide access code" : "Show access code");
      b.setAttribute("aria-pressed", String(show));
      input.focus();
    } else if (act === "skip-desk") {
      setDesk("Main desk");
      await enterDesk();
    } else if (act === "logout") {
      try {
        await api("logout", {});
      } catch {}
      store.remove("fielddesk-desk");
      deskLabel = "";
      location.reload();
      return;
    } else if (act.startsWith("open-event-")) {
      selectEvent(act.slice(11));
      await enterDesk();
    } else if (act.startsWith("delete-event-")) {
      deleting = act.slice(13);
      deleteError = "";
      render();
      $("#deletion-code")?.focus();
    } else if (act === "cancel-delete") {
      deleting = "";
      deleteError = "";
      render();
    } else if (act.startsWith("go-")) {
      const k = act.slice(3);
      if (k === "events") {
        await loadEvents();
        deleting = "";
        deleteError = "";
      }
      go(k);
    } else if (act === "qa-assign" || act === "qa-pickup") {
      mode = act === "qa-assign" ? "assign" : "pickup";
      go("scan");
    } else if (act === "mode-assign" || act === "mode-pickup") {
      setMode(act.slice(5));
    } else if (act.startsWith("station-")) {
      activity = act.slice(8);
      mode = "pickup";
      go("scan");
    } else if (act === "camera") {
      await camera();
    } else if (act === "stop") {
      stopCamera();
    } else if (act === "scan-next") {
      scanVersion++;
      card = null;
      candidate = null;
      confirmRecovery = "";
      success = null;
      render();
      $("#manual")?.focus();
    } else if (act === "clear-team") {
      team = "";
      teamInfo = null;
      candQuery = "";
      render();
      if (card && !card.person) loadCandidates();
    } else if (act.startsWith("person-")) {
      const id = act.slice(7);
      candidate =
        (candResults || []).find((p) => p.id === id) ||
        data.people?.find((p) => p.id === id) ||
        null;
      render();
    } else if (act === "deselect") {
      candidate = null;
      render();
      loadCandidates();
      $("#find")?.focus();
    } else if (act === "confirm-assign") {
      const ticket = ++scanVersion;
      const scanned = card;
      const person = candidate;
      const entered = $("#entered")?.checked === true;
      await api("assign", { card: scanned.card.id, person: person.id, entered });
      if (ticket !== scanVersion) return;
      updateLocalPerson(person.id, {
        card: scanned.card.id,
        entered: entered ? Date.now() : person.entered || null,
      });
      bumpSummary({ assigned: 1, entered: entered && !person.entered ? 1 : 0 });
      team = person.team || team;
      candidate = null;
      await fetchTeamProgress();
      if (ticket !== scanVersion) return;
      scanned.person = {
        ...person,
        card: scanned.card.id,
        entered: entered ? Date.now() : person.entered || null,
      };
      card = scanned;
      success = {
        cardId: scanned.card.id,
        title: "Card assigned to " + person.name,
        detail:
          (entered ? "Marked as entered at " + eventName() + ". " : "") +
          (team ? "Next: assign the rest of " + team + ", or scan any fresh card." : "Scan the next card when ready."),
      };
      render();
      notify("Card assigned to " + person.name + ".");
      syncSummary();
    } else if (act === "confirm-entry") {
      const ticket = ++scanVersion;
      const scanned = card;
      const wasEntered = !!scanned.person.entered;
      const result = await api("entry", { card: scanned.card.id });
      if (ticket !== scanVersion || card !== scanned) return;
      scanned.person.entered = result.entered;
      updateLocalPerson(scanned.person.id, { entered: result.entered });
      if (!wasEntered) bumpSummary({ entered: 1 });
      success = {
        cardId: scanned.card.id,
        title: "Welcome to " + eventName() + ", " + scanned.person.name,
        detail: "Entry confirmed · " + date(result.entered) + ".",
      };
      render();
      notify("Entry confirmed for " + scanned.person.name + ".");
      syncSummary();
    } else if (act === "confirm-pickup") {
      const ticket = ++scanVersion;
      const scanned = card;
      const a = data.activities.find((x) => x.id === activity);
      const result = await api("pickup", { card: scanned.card.id, activity });
      if (ticket !== scanVersion || card !== scanned) return;
      scanned.pickup = result;
      if (!result.already) {
        if (a) a.count = (a.count || 0) + 1;
        bumpSummary({ pickups: 1 });
      }
      success = {
        cardId: scanned.card.id,
        title: result.already
          ? "Already collected"
          : (a?.name || "Pickup") + " confirmed for " + scanned.person.name,
        detail: result.already
          ? "This pickup was recorded earlier · " + date(result.time) + "."
          : "Collected at " + (deskLabel || "Main desk") + " · " + date(result.time) + ".",
      };
      render();
      notify(success.title + ".");
      syncSummary();
    } else if (act === "recover-cancel") {
      confirmRecovery = "";
      render();
    } else if (act === "recover-confirm") {
      const kind = confirmRecovery;
      const ticket = ++scanVersion;
      const scanned = card;
      const endpoints = {
        unassign: ["unassign", { card: scanned.card.id }],
        void: ["void", { card: scanned.card.id }],
        "undo-entry": ["undo-entry", { card: scanned.card.id }],
        "undo-pickup": ["undo-pickup", { card: scanned.card.id, activity }],
      };
      const [path, body] = endpoints[kind];
      await api(path, body);
      if (ticket !== scanVersion) return;
      confirmRecovery = "";
      if (kind === "unassign" && scanned.person)
        updateLocalPerson(scanned.person.id, { card: null });
      if (kind === "undo-entry" && scanned.person)
        updateLocalPerson(scanned.person.id, { entered: null });
      if (kind === "undo-pickup") {
        const a = data.activities.find((x) => x.id === activity);
        if (a) a.count = Math.max(0, (a.count || 0) - 1);
        bumpSummary({ pickups: -1 });
      }
      const titles = {
        unassign: "Card unassigned",
        void: "Card voided",
        "undo-entry": "Entry undone",
        "undo-pickup": "Pickup undone",
      };
      await lookup(scanned.card.id, {
        allowNoActivity: true,
        success: {
          title: titles[kind],
          detail: "The change is recorded in the audit log under " + (deskLabel || "Main desk") + ".",
        },
      });
      notify(titles[kind] + ".");
      syncSummary();
    } else if (act.startsWith("recover-")) {
      confirmRecovery = act.slice(8);
      render();
    } else if (act === "cancel-import") {
      preview = null;
      mapping = null;
      csvText = "";
      markMissing = false;
      render();
    } else if (act === "dismiss-import") {
      importResult = null;
      render();
    } else if (act === "toggle-walkin") {
      showWalkin = !showWalkin;
      render();
      if (showWalkin) $("#wi-name")?.focus();
    } else if (act.startsWith("edit-")) {
      editingId = act.slice(5);
      render();
      $("#ep-name")?.focus();
      $(".edit-panel")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else if (act === "cancel-edit") {
      editingId = "";
      render();
    } else if (act.startsWith("filter-")) {
      peopleFilter = act.slice(7);
      pg = 0;
      render();
    } else if (act === "next" || act === "prev") {
      pg += act === "next" ? 1 : -1;
      const el = $("#roster");
      if (el) el.innerHTML = rosterList();
    } else if (act.startsWith("download-")) {
      const id = act.slice(9);
      if (downloadedBatches.has(id)) {
        reprintId = id;
        render();
      } else {
        downloadBatch(id);
        render();
        notify("Batch PDF downloading. Print at actual size.");
      }
    } else if (act === "cancel-reprint") {
      reprintId = "";
      render();
    } else if (act.startsWith("reprint-")) {
      const id = act.slice(8);
      reprintId = "";
      downloadBatch(id);
      render();
      notify("Batch PDF downloading again. Destroy any extra printed copies.");
    } else if (act.startsWith("act-edit-")) {
      editingActivity = act.slice(9);
      deleteActivityId = "";
      render();
      $("#ea-name")?.focus();
    } else if (act === "cancel-act-edit") {
      editingActivity = "";
      render();
    } else if (act.startsWith("act-toggle-")) {
      const id = act.slice(11);
      const a = data.activities.find((x) => x.id === id);
      const updated = await api("activities/" + id + "/update", {
        open: !isOpen(a),
      });
      if (a) Object.assign(a, updated, { open: updated.open ?? !isOpen(a) });
      render();
      notify(
        "“" + (a?.name || "Activity") + "” is now " + (isOpen(a) ? "open." : "closed."),
      );
    } else if (act === "act-delete-confirm") {
      const id = deleteActivityId;
      await api("activities/" + id + "/delete", { confirm: true });
      data.activities = data.activities.filter((x) => x.id !== id);
      if (activity === id) activity = "";
      deleteActivityId = "";
      render();
      notify("Activity deleted, with its pickup records.");
      syncSummary();
    } else if (act === "act-delete-cancel") {
      deleteActivityId = "";
      render();
    } else if (act.startsWith("act-delete-")) {
      deleteActivityId = act.slice(11);
      editingActivity = "";
      render();
    } else if (act === "audit-refresh") {
      loadAudit();
    }
  } catch (err) {
    notify(err.message);
  } finally {
    b.disabled = false;
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopCamera();
});

// ---------- init ----------
try {
  role = (await api("session")).role;
  if (role) {
    if (!deskLabel) deskSetup();
    else await enterDesk();
  } else login();
} catch (e) {
  login();
  notify(e.message);
}
