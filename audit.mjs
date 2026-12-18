import { randomBytes } from "node:crypto";

let sequence = 0;

// Entry shape:
// {id,time,type,role,detail,person,personName,card,activity,activityName}
// Entries written by older versions may carry extra legacy fields; the
// audit list response maps known fields only, so they keep listing fine.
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
