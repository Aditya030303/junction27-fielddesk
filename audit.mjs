import { randomBytes } from "node:crypto";

// Desk labels come from the X-Desk header: strip control characters and
// angle brackets, collapse whitespace, cap at 40 characters.
export function sanitizeDesk(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
}

let sequence = 0;

// Entry shape is locked by the upgrade contract:
// {id,time,type,role,desk,detail,person,personName,card,activity,activityName}
// The id embeds the timestamp and a per-process sequence so entries created
// in the same millisecond still sort newest-first by insertion order.
export function makeAuditEntry(type, req, fields = {}) {
  const time = Date.now();
  const seq = String(sequence++).padStart(6, "0");
  return {
    id: time + "-" + seq + "-" + randomBytes(4).toString("hex"),
    time,
    type,
    role: req?.role || null,
    desk: sanitizeDesk(req?.desk ?? req?.get?.("X-Desk") ?? ""),
    detail: fields.detail || "",
    person: fields.person || null,
    personName: fields.personName || null,
    card: fields.card || null,
    activity: fields.activity || null,
    activityName: fields.activityName || null,
  };
}

// Write an entry inside an existing transaction (workspace-scoped tx writes
// to the workspace audit group; a raw tx can pass group "eventAudit").
export function auditInTx(tx, type, req, fields = {}, group = "audit") {
  const entry = makeAuditEntry(type, req, fields);
  tx.create(group, entry.id, entry);
  return entry;
}

// Write an entry in its own transaction. `db` is the workspace-scoped store
// for workspace audit, or the raw store with group "eventAudit" for global
// workspace create/delete events.
export async function recordAudit(db, type, req, fields = {}, group = "audit") {
  const entry = makeAuditEntry(type, req, fields);
  await db.transaction((tx) => tx.create(group, entry.id, entry));
  return entry;
}

export function sortAudit(entries) {
  return entries.sort(
    (a, b) => b.time - a.time || String(b.id).localeCompare(String(a.id)),
  );
}
