const $ = (s) => document.querySelector(s);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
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
  menu: "M3 6h18M3 12h18M3 18h18",
  upload: "M12 16V3m-5 5 5-5 5 5M3 16v5h18v-5",
};
const icon = (k) =>
  '<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><path d="' +
  paths[k] +
  '"/></svg>';
const brand = '<div class="brand"><i>' + icon("desk") + "</i>Fielddesk</div>";
const nav = {
  events: ["Workspaces", "desk"],
  overview: ["Overview", "home"],
  people: ["Participants", "people"],
  cards: ["ID cards", "cards"],
  scan: ["Scan desk", "scan"],
  stations: ["Activities", "station"],
};
let role = null,
  data = { people: [], batches: [], activities: [] },
  view = "overview",
  mode = "assign",
  activity = "",
  card = null,
  team = "",
  candidate = "",
  csvText = "",
  preview = null,
  query = "",
  pg = 0,
  stream = null,
  run = 0,
  scanVersion = 0,
  toastTimer;
const fmt = (n) => n.toLocaleString("en-IN");
const date = (n) =>
  new Date(n).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
function notify(s) {
  $("#toast").textContent = s;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 6500);
}
async function api(path, body) {
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? { headers: { "X-Workspace": currentEvent } }
      : {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Workspace": currentEvent,
          },
          body: JSON.stringify(body),
        },
  );
  const result = await r.json();
  if (!r.ok) {
    if (r.status === 401 && role) {
      role = null;
      stopCamera();
      login();
    }
    throw Error(result.error || "Request failed.");
  }
  return result;
}
let rosterRead = 0,
  events = [],
  currentEvent = sessionStorage.getItem("event") || "junction27",
  deleting = "";
function selectEvent(id) {
  currentEvent = id;
  sessionStorage.setItem("event", id);
  rosterRead = 0;
  scanVersion++;
  stopCamera();
  team = activity = query = candidate = csvText = deleting = "";
  preview = card = null;
  pg = 0;
  mode = "assign";
  data = { people: [], activities: [], batches: [] };
}
async function loadEvents() {
  events = await api("events");
  if (!events.some((e) => e.id === currentEvent && e.state === "open")) {
    selectEvent(events.find((e) => e.state === "open")?.id || "");
  }
}
async function enterDesk() {
  await loadEvents();
  if (currentEvent) await refresh(true);
  go(currentEvent ? "overview" : "events");
}
function eventName() {
  return events.find((e) => e.id === currentEvent)?.name || "Fielddesk";
}
function eventPage() {
  const target = events.find((e) => e.id === deleting);
  return (
    head("Workspaces", "Choose the event for this desk.") +
    (role === "organizer"
      ? '<form id="new-event" class="panel"><h2>Create a workspace</h2><label>Event name<input id="event-name" maxlength="80" required></label><button class="primary">Create workspace</button></form>'
      : "") +
    '<section class="panel"><h2>Event workspaces</h2>' +
    (events
      .map(
        (e) =>
          '<div class="item"><div><strong>' +
          esc(e.name) +
          "</strong><p>" +
          (e.state === "deleting"
            ? "Deletion pending"
            : e.id === currentEvent
              ? "Selected on this desk"
              : "") +
          '</p></div><div class="row">' +
          (e.state === "open" ? btn("Open", "open-event-" + e.id) : "") +
          (role === "organizer"
            ? btn(
                e.state === "deleting" ? "Retry deletion" : "Delete",
                "delete-event-" + e.id,
              )
            : "") +
          "</div></div>",
      )
      .join("") || "<p>No event workspaces available.</p>") +
    "</section>" +
    (target
      ? '<form class="panel" id="remove-event"><h2>Delete ' +
        esc(target.name) +
        '?</h2><p>This permanently removes its roster, cards, activities, and pickup history.</p><label>Deletion password<input id="deletion-code" type="password" required autocomplete="off"></label><div class="row"><button class="dark">Permanently delete workspace</button>' +
        btn("Cancel", "cancel-delete") +
        "</div></form>"
      : "")
  );
}
async function refresh(force = false) {
  const cached = !force && Date.now() - rosterRead < 120000;
  const fresh = await api("workspace" + (cached ? "?roster=cached" : ""));
  if (fresh.people) rosterRead = Date.now();
  data = { ...fresh, people: fresh.people ?? data.people };
  data.activities.sort((a, b) => b.created - a.created);
  data.batches.sort((a, b) => b.created - a.created);
  data.people.sort((a, b) => a.name.localeCompare(b.name));
}
function login() {
  $("#app").innerHTML =
    '<main class="signin"><header class="spread">' +
    brand +
    '<small>Junction 27</small></header><div class="signinmain"><aside class="ticket"><div class="spread micro"><span>Junction 27</span><span>Event operations</span></div><img src="/logo-dark.png" alt="Junction 2027"><div class="ticketfoot spread"><strong>Get on board.</strong><small>J / 2027</small></div></aside><section class="loginform"><small>Staff workspace</small><h1>Event desk.</h1><p>Sign in to assign ID cards and confirm pickups.</p><form id="login"><label>Staff access code<input type="password" id="code" autocomplete="current-password" required></label><p class="error" id="loginerror" role="alert"></p><button class="primary">Open workspace ' +
    icon("arrow") +
    "</button></form></section></div></main>";
}
function head(title, detail, action = "") {
  return (
    '<div class="pagehead"><div><h1>' +
    title +
    "</h1><p>" +
    detail +
    "</p></div>" +
    action +
    "</div>"
  );
}
const btn = (label, act, cls = "") =>
  '<button type="button" data-act="' +
  act +
  '" class="' +
  cls +
  '">' +
  label +
  "</button>";
const pill = (s, ok = false) =>
  '<span class="pill ' + (ok ? "ok" : "") + '">' + esc(s) + "</span>";
function shell(body) {
  $("#app").innerHTML =
    '<div class="frame"><aside class="sidebar">' +
    brand +
    '<nav class="nav">' +
    Object.entries(nav)
      .filter(
        ([k]) =>
          (currentEvent || k === "events") &&
          (role === "organizer" || k !== "cards"),
      )
      .map(([k, [name, ic]]) =>
        btn(icon(ic) + name, "go-" + k, view === k ? "active" : ""),
      )
      .join("") +
    "</nav><footer>" +
    btn(icon("exit") + "Sign out", "logout", "signout") +
    '</footer></aside><main><header class="top"><div class="row">' +
    btn(icon("menu") + " Menu", "menu", "menu") +
    "<span>" +
    esc(eventName()) +
    " &nbsp; / &nbsp; " +
    nav[view][0] +
    '</span></div><span class="role"><i class="dot"></i>' +
    esc(role) +
    '</span></header><div class="wrap">' +
    body +
    "</div></main></div>";
}
function overview() {
  const assigned = data.people.filter((p) => p.card).length;
  const metrics = [
    [
      "Eligible participants",
      data.people.filter((p) => p.approved).length,
      "people",
    ],
    ["Assigned cards", assigned, "cards"],
    [
      "Confirmed pickups",
      data.activities.reduce((sum, a) => sum + a.count, 0),
      "station",
    ],
  ];
  const actions = [
    [
      "Assign an ID card",
      "Scan a card and find its participant.",
      "scan",
      "assign",
    ],
    [
      "Confirm a pickup",
      "Choose an activity and scan a card.",
      "station",
      "pickup",
    ],
    role === "organizer"
      ? [
          "Print ID cards",
          "Generate a batch of printable QR cards.",
          "cards",
          "go-cards",
        ]
      : [
          "Find a participant",
          "Search by name, email, or team.",
          "people",
          "go-people",
        ],
  ];
  return (
    head(
      "Event overview",
      "Check-in and pickup activity across your desks.",
      btn(icon("scan") + "Open scan desk", "go-scan", "primary"),
    ) +
    '<section class="hero"><div><small>Event workspace</small><h2>' +
    esc(eventName()) +
    '</h2></div><img src="/logo-dark.png" alt="Junction 2027"></section><div class="metrics">' +
    metrics
      .map(
        ([label, n, ic]) =>
          '<div class="metric"><div class="spread">' +
          label +
          icon(ic) +
          "</div><strong>" +
          fmt(n) +
          "</strong></div>",
      )
      .join("") +
    '</div><h2>Desk actions</h2><div class="actions">' +
    actions
      .map(
        ([name, desc, ic, act]) =>
          '<button class="action" data-act="' +
          act +
          '"><span class="iconbox">' +
          icon(ic) +
          '</span><span class="spread">' +
          name +
          icon("arrow") +
          "</span><p>" +
          desc +
          "</p></button>",
      )
      .join("") +
    '</div><div class="panel"><div class="spread"><h2>Pickup activities</h2>' +
    btn("View activities", "go-stations") +
    "</div>" +
    activityList(3) +
    "</div>"
  );
}
function activityList(limit = Infinity) {
  return (
    data.activities
      .slice(0, limit)
      .map(
        (a) =>
          '<div class="item"><div><strong>' +
          esc(a.name) +
          "</strong><p>" +
          fmt(a.count) +
          " collected</p></div>" +
          btn("Open station", "station-" + a.id) +
          "</div>",
      )
      .join("") || '<p class="empty">No pickup activities yet.</p>'
  );
}
function stations() {
  return (
    head(
      "Activities",
      "Track each meal, swag item, or other pickup separately.",
    ) +
    (role === "organizer"
      ? '<form id="activity" class="panel"><h2>Create an activity</h2><label for="activityname">Activity name</label><div class="row"><input id="activityname" required maxlength="80" placeholder="e.g. Saturday lunch"><button class="primary">Create activity</button></div></form>'
      : "") +
    '<section class="panel"><h2>Pickup stations</h2>' +
    activityList() +
    "</section>"
  );
}
let printFormat = "badge";
function cards() {
  return (
    head(
      "ID cards",
      "Print a batch now and assign each card when its participant arrives.",
    ) +
    `<form class="panel" id="batch">
      <h2>Generate a batch</h2>
      <label>Print format
        <select id="print-format">
          <option value="badge">Badge · 10 per A4 sheet</option>
          <option value="qr" ${printFormat === "qr" ? "selected" : ""}>QR only · 35 per A4 sheet</option>
        </select>
      </label>
      <label for="quantity">Quantity</label>
      <div class="row"><input type="number" id="quantity" min="1" max="400" value="40" required><button class="primary">Generate batch</button></div>
      <p>Print the PDF at actual size.</p>
    </form><section class="panel"><h2>Print batches</h2>` +
    (data.batches
      .map(
        (b) =>
          '<div class="item"><div><strong>' +
          b.count +
          (b.format === "qr"
            ? b.count === 1
              ? " QR code"
              : " QR codes"
            : b.count === 1
              ? " badge"
              : " badges") +
          "</strong><p>" +
          date(b.created) +
          " · " +
          esc(b.id.slice(0, 8)) +
          '</p></div><a class="btn" href="/api/batches/' +
          b.id +
          "/print?event=" +
          encodeURIComponent(currentEvent) +
          '">Download PDF</a></div>',
      )
      .join("") ||
      '<p class="empty">Generated batches will appear here for printing or reprinting.</p>') +
    "</section>"
  );
}
function importForm() {
  if (!preview)
    return '<section class="panel"><h2>Import participants</h2><label>Registration CSV<input id="file" type="file" accept=".csv,text/csv"></label></section>';
  const selectors = Object.entries(preview.defaults)
    .map(
      ([k, v]) =>
        "<label>" +
        esc(k) +
        '<select id="map-' +
        k +
        '">' +
        (k === "name" || k === "email"
          ? ""
          : '<option value="-1">None</option>') +
        preview.headers
          .map(
            (h, i) =>
              '<option value="' +
              i +
              '" ' +
              (i === v ? "selected" : "") +
              ">" +
              esc(h) +
              " · " +
              (i + 1) +
              "</option>",
          )
          .join("") +
        "</select></label>",
    )
    .join("");
  return (
    '<form class="panel" id="import"><h2>Review ' +
    fmt(preview.count) +
    ' rows</h2><p>Match the columns below. Matching emails update existing participants. With no status column, all imported participants are eligible.</p><div class="map">' +
    selectors +
    '</div><div class="sample"><table><tr>' +
    preview.headers
      .map((h, i) => "<th>" + esc(h) + " #" + (i + 1) + "</th>")
      .join("") +
    "</tr>" +
    preview.rows
      .map(
        (row) =>
          "<tr>" + row.map((s) => "<td>" + esc(s) + "</td>").join("") + "</tr>",
      )
      .join("") +
    '</table></div><div class="row"><button class="primary">Import roster</button>' +
    btn("Cancel", "cancel-import") +
    "</div></form>"
  );
}
function personDetails(p) {
  return (
    "<strong>" +
    esc(p.name) +
    "</strong><p>" +
    esc([p.team, p.email].filter(Boolean).join(" · ")) +
    "</p>"
  );
}
function matches(p, q) {
  return [p.name, p.email, p.team].some((x) =>
    x.toLowerCase().includes(q.trim().toLowerCase()),
  );
}
function rosterList() {
  const rows = data.people.filter((p) => matches(p, query));
  const list = rows
    .slice(pg * 20, pg * 20 + 20)
    .map(
      (p) =>
        '<div class="item"><div>' +
        personDetails(p) +
        "</div>" +
        pill(
          !p.approved
            ? "Ineligible"
            : p.entered
              ? "Entered"
              : p.card
                ? "Assigned"
                : "Unassigned",
          !!p.card,
        ) +
        "</div>",
    )
    .join("");
  return (
    (list || '<p class="empty">No participants found.</p>') +
    '<div class="pager">' +
    (pg ? btn("Previous", "prev") : "") +
    "<small>" +
    fmt(rows.length) +
    " results" +
    (rows.length ? " · page " + (pg + 1) : "") +
    "</small>" +
    (rows.length > (pg + 1) * 20 ? btn("Next", "next") : "") +
    "</div>"
  );
}
function people() {
  return (
    head(
      "Participants",
      "Search the roster and check card assignments.",
      role === "organizer"
        ? '<a class="btn primary" href="/api/export.csv?event=' +
            encodeURIComponent(currentEvent) +
            '">Export CSV</a>'
        : "",
    ) +
    (role === "organizer" ? importForm() : "") +
    '<section class="panel"><label>Search the roster<input id="search" placeholder="Name, email, or team" value="' +
    esc(query) +
    '"></label><div id="roster">' +
    rosterList() +
    "</div></section>"
  );
}
function activityOptions() {
  return (
    '<label>Pickup activity<select id="activityselect"><option value="">Choose an activity</option>' +
    data.activities
      .map(
        (a) =>
          '<option value="' +
          a.id +
          '" ' +
          (a.id === activity ? "selected" : "") +
          ">" +
          esc(a.name) +
          "</option>",
      )
      .join("") +
    "</select></label>"
  );
}
function candidates() {
  const q = $("#find")?.value || "";
  return (
    data.people
      .filter(
        (p) =>
          p.approved && !p.card && (!team || p.team === team) && matches(p, q),
      )
      .slice(0, 12)
      .map(
        (p) =>
          '<button type="button" data-act="person-' +
          p.id +
          '" class="cardsel"><span>' +
          personDetails(p) +
          "</span>" +
          icon("arrow") +
          "</button>",
      )
      .join("") || "<p>No matching unassigned participants.</p>"
  );
}
function scanResult() {
  if (!card) return "";
  const p = card.person;
  let html =
    '<section class="panel"><div class="spread"><h2>Card ' +
    esc(card.card.id) +
    "</h2>" +
    pill(p ? "Assigned" : "Unassigned", !!p) +
    "</div>";
  if (p) html += personDetails(p);
  if (mode === "pickup") {
    const a = data.activities.find((a) => a.id === activity);
    if (!p)
      html += "<p>Assign this card at check-in before recording a pickup.</p>";
    else if (!p.approved) html += "<p>This registration is ineligible.</p>";
    else if (card.pickup)
      html +=
        '<p class="notice">Already collected · ' +
        date(card.pickup.time) +
        "</p>";
    else if (a)
      html +=
        '<p class="notice">' +
        esc(a.name) +
        "</p>" +
        btn("Confirm pickup", "confirm-pickup", "primary");
  } else if (p) {
    if (p.entered)
      html += '<p class="notice">Entered · ' + date(p.entered) + "</p>";
    else if (p.approved)
      html += btn("Confirm entry", "confirm-entry", "primary");
    else html += "<p>This registration is ineligible.</p>";
  } else {
    const selected = data.people.find((p) => p.id === candidate);
    if (selected)
      html +=
        '<div class="notice">' +
        personDetails(selected) +
        '</div><label class="entry-option"><input id="entered" type="checkbox" checked> Mark as entered</label><div class="row">' +
        btn("Confirm assignment", "confirm-assign", "primary") +
        btn("Choose another person", "deselect") +
        "</div>";
    else
      html +=
        '<label>Find participant<input id="find" placeholder="Search by name, email, or team"></label><div id="candidates"></div>';
  }
  return html + "</section>";
}
function scanner() {
  return (
    head(
      "Scan desk",
      "Scan the printed QR or enter the eight-character card ID.",
    ) +
    '<div class="scanbox"><div class="scanmode">' +
    btn("Assign cards", "assign", mode === "assign" ? "active" : "") +
    btn("Record pickups", "pickup", mode === "pickup" ? "active" : "") +
    "</div>" +
    (mode === "pickup" ? activityOptions() : "") +
    (mode === "assign" && team
      ? '<div class="notice spread"><span>' +
        esc(team) +
        " · " +
        data.people.filter((p) => p.team === team && p.card).length +
        "/" +
        data.people.filter((p) => p.team === team && p.approved).length +
        " assigned</span>" +
        btn("Clear team", "clear-team") +
        "</div>"
      : "") +
    '<form id="lookup" class="panel"><div id="camera" hidden><video autoplay playsinline muted></video>' +
    btn("Stop camera", "stop") +
    '</div><div class="spread"><h2>Read a card</h2>' +
    btn(icon("scan") + " Camera", "camera") +
    '</div><label for="manual">Card ID</label><div class="row"><input id="manual" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX XXXX"><button class="dark">Find card</button></div></form>' +
    scanResult() +
    "</div>"
  );
}
function render() {
  stopCamera();
  shell(
    { events: eventPage, overview, people, cards, stations, scan: scanner }[
      view
    ](),
  );
  if ($("#candidates")) $("#candidates").innerHTML = candidates();
}
function go(key) {
  scanVersion++;
  view = key;
  card = null;
  candidate = "";
  render();
  window.scrollTo(0, 0);
}
function stopCamera() {
  run++;
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  if ($("#camera")) $("#camera").hidden = true;
}
async function lookup(id) {
  if (mode === "pickup" && !activity)
    throw Error("Choose a pickup activity first.");
  const ticket = ++scanVersion;
  card = null;
  candidate = "";
  render();
  const result = await api(
    "cards/" +
      encodeURIComponent(id.trim()) +
      (mode === "pickup" ? "?activity=" + activity : ""),
  );
  if (ticket !== scanVersion) return;
  card = result;
  render();
  $(".scanbox .panel:last-child")?.scrollIntoView({ block: "nearest" });
}
async function camera() {
  if (mode === "pickup" && !activity)
    throw Error("Choose a pickup activity first.");
  if (!navigator.mediaDevices?.getUserMedia)
    throw Error(
      "Camera access requires HTTPS or localhost. You can also enter the printed ID.",
    );
  stopCamera();
  const session = run;
  const acquired = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, width: { ideal: 720 } },
    audio: false,
  });
  if (run !== session) {
    acquired.getTracks().forEach((t) => t.stop());
    return;
  }
  stream = acquired;
  const video = $("video");
  $("#camera").hidden = false;
  video.srcObject = stream;
  await video.play();
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  const frame = () => {
    if (run !== session) return;
    if (video.readyState >= 2) {
      canvas.width = 480;
      canvas.height = Math.round((480 * video.videoHeight) / video.videoWidth);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height),
        qr = window.jsQR(pixels.data, pixels.width, pixels.height);
      if (qr) {
        stopCamera();
        lookup(qr.data).catch((e) => notify(e.message));
        return;
      }
    }
    setTimeout(frame, 140);
  };
  frame();
}
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    query = e.target.value;
    pg = 0;
    $("#roster").innerHTML = rosterList();
  }
  if (e.target.id === "find") $("#candidates").innerHTML = candidates();
});
document.addEventListener("change", async (e) => {
  try {
    if (e.target.id === "activityselect") {
      scanVersion++;
      activity = e.target.value;
      card = null;
      render();
    }
    if (e.target.id === "file" && e.target.files[0]) {
      csvText = await e.target.files[0].text();
      preview = await api("import/preview", { csv: csvText });
      render();
    }
  } catch (err) {
    notify(err.message);
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target,
    b = f.querySelector("button:not([type=button])");
  if (b.disabled) return;
  b.disabled = true;
  try {
    if (f.id === "login") {
      const s = await api("login", { code: $("#code").value });
      role = s.role;
      await enterDesk();
    }
    if (f.id === "new-event") {
      const ev = await api("events", { name: $("#event-name").value });
      selectEvent(ev.id);
      await enterDesk();
      notify("Workspace created.");
    }
    if (f.id === "remove-event") {
      const target = events.find((e) => e.id === deleting);
      await api("events/" + target.id + "/delete", {
        name: target.name,
        password: $("#deletion-code").value,
      });
      deleting = "";
      await loadEvents();
      go("events");
      notify("Workspace deleted.");
    }
    if (f.id === "lookup") await lookup($("#manual").value);
    if (f.id === "batch") {
      const n = Number($("#quantity").value);
      printFormat = $("#print-format").value;
      const batch = await api("batches", { count: n, format: printFormat });
      data.batches.unshift(batch);
      render();
      notify("Batch ready to print.");
    }
    if (f.id === "activity") {
      const a = await api("activities", { name: $("#activityname").value });
      data.activities.unshift({ ...a, count: 0 });
      render();
      notify("Activity created.");
    }
    if (f.id === "import") {
      const mapping = Object.fromEntries(
        Object.keys(preview.defaults).map((k) => [
          k,
          Number($("#map-" + k).value),
        ]),
      );
      const r = await api("import", { csv: csvText, mapping });
      csvText = "";
      preview = null;
      await refresh(true);
      render();
      notify(
        r.saved + " participants imported. " + r.skipped + " rows skipped.",
      );
    }
  } catch (err) {
    if ($("#loginerror")) $("#loginerror").textContent = err.message;
    else notify(err.message);
  } finally {
    b.disabled = false;
  }
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  b.disabled = true;
  try {
    if (act.startsWith("open-event-")) {
      selectEvent(act.slice(11));
      await enterDesk();
    }
    if (act.startsWith("delete-event-")) {
      deleting = act.slice(13);
      render();
      $("#deletion-code").focus();
    }
    if (act === "cancel-delete") {
      deleting = "";
      render();
    }
    if (act === "menu") $(".sidebar").classList.toggle("open");
    if (act === "logout") {
      await api("logout", {});
      location.reload();
      return;
    }
    if (act.startsWith("go-")) {
      const k = act.slice(3);
      if (k === "events") {
        await loadEvents();
        deleting = "";
      } else if (k !== "scan") await refresh();
      go(k);
    }
    if (act === "pickup" || act === "assign") {
      mode = act;
      go("scan");
    }
    if (act.startsWith("station-")) {
      activity = act.slice(8);
      mode = "pickup";
      go("scan");
    }
    if (act === "camera") await camera();
    if (act === "stop") stopCamera();
    if (act === "cancel-import") {
      preview = null;
      csvText = "";
      render();
    }
    if (act === "next" || act === "prev") {
      pg += act === "next" ? 1 : -1;
      $("#roster").innerHTML = rosterList();
    }
    if (act === "clear-team") {
      team = "";
      render();
    }
    if (act.startsWith("person-")) {
      candidate = act.slice(7);
      render();
    }
    if (act === "deselect") {
      candidate = "";
      render();
    }
    if (act === "confirm-assign") {
      const p = data.people.find((p) => p.id === candidate);
      const entered = $("#entered").checked;
      await api("assign", { card: card.card.id, person: p.id, entered });
      if (entered) p.entered = true;
      p.card = card.card.id;
      team = p.team;
      card = null;
      candidate = "";
      render();
      notify("Card assigned to " + p.name + ". Scan the next card.");
    }
    if (act === "confirm-entry") {
      const scanned = card;
      const result = await api("entry", { card: scanned.card.id });
      if (card !== scanned) return;
      scanned.person.entered = result.entered;
      const person = data.people.find((p) => p.id === scanned.person.id);
      if (person) person.entered = result.entered;
      render();
    }
    if (act === "confirm-pickup") {
      const p = await api("pickup", { card: card.card.id, activity });
      card.pickup = p;
      render();
      notify(
        p.already
          ? "Pickup was already recorded."
          : "Pickup confirmed for " + card.person.name + ".",
      );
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
try {
  role = (await api("session")).role;
  if (role) {
    await enterDesk();
  } else login();
} catch (e) {
  login();
  notify(e.message);
}
