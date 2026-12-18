import { ExternalAccountClient } from "google-auth-library";
import { getVercelOidcToken } from "@vercel/oidc";
import { Firestore } from "@google-cloud/firestore";
import { mkdirSync } from "node:fs";

export async function openStore() {
  if (process.env.FIREBASE_PROJECT_ID) {
    const db = new Firestore({
      projectId: process.env.FIREBASE_PROJECT_ID,
      ...(process.env.GCP_AUDIENCE
        ? {
            authClient: ExternalAccountClient.fromJSON({
              type: "external_account",
              audience: process.env.GCP_AUDIENCE,
              subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
              token_url: "https://sts.googleapis.com/v1/token",
              subject_token_supplier: {
                getSubjectToken: () => getVercelOidcToken(),
              },
            }),
          }
        : {}),
    });
    const ref = (group, id) => db.collection(group).doc(id);
    return {
      clear: async (group) => {
        while (true) {
          const snap = await db.collection(group).limit(400).get();
          if (snap.empty) return;
          const batch = db.batch();
          for (const doc of snap.docs) batch.delete(doc.ref);
          await batch.commit();
        }
      },
      list: async (group) =>
        (await db.collection(group).get()).docs.map((doc) => doc.data()),
      get: async (group, id) => (await ref(group, id).get()).data(),
      delete: async (group, id) => {
        await ref(group, id).delete();
      },
      transaction: (fn) =>
        db.runTransaction(async (tx) =>
          fn({
            get: async (group, id) => (await tx.get(ref(group, id))).data(),
            set: (group, id, value) =>
              tx.set(ref(group, id), value, { merge: true }),
            create: (group, id, value) => tx.create(ref(group, id), value),
            delete: (group, id) => tx.delete(ref(group, id)),
          }),
        ),
    };
  }
  if (process.env.VERCEL || process.env.NODE_ENV === "production")
    throw new Error("Configure Firestore before opening the event workspace.");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = process.env.LOCAL_DATA_DIR || ".data";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dir + "/desk.sqlite");
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS docs (bucket TEXT, id TEXT, body TEXT NOT NULL, PRIMARY KEY(bucket,id))",
  );
  const read = db.prepare("SELECT body FROM docs WHERE bucket=? AND id=?");
  const put = db.prepare("INSERT OR REPLACE INTO docs VALUES(?,?,?)");
  const add = db.prepare("INSERT INTO docs VALUES(?,?,?)");
  const get = (group, id) => JSON.parse(read.get(group, id)?.body || "null");
  const remove = db.prepare("DELETE FROM docs WHERE bucket=? AND id=?");
  const local = {
    get,
    set: (group, id, value) =>
      put.run(group, id, JSON.stringify({ ...get(group, id), ...value })),
    create: (group, id, value) => add.run(group, id, JSON.stringify(value)),
    delete: (group, id) => remove.run(group, id),
  };
  let queue = Promise.resolve();
  return {
    clear: (g) =>
      queue.then(() => db.prepare("DELETE FROM docs WHERE bucket=?").run(g)),
    get: (g, id) => queue.then(() => get(g, id)),
    delete: (g, id) => queue.then(() => remove.run(g, id)),
    list: (g) =>
      queue.then(() =>
        db
          .prepare("SELECT body FROM docs WHERE bucket=?")
          .all(g)
          .map((row) => JSON.parse(row.body)),
      ),
    transaction(fn) {
      const job = queue.then(async () => {
        db.exec("BEGIN IMMEDIATE");
        try {
          const result = await fn(local);
          db.exec("COMMIT");
          return result;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      });
      queue = job.catch(() => {});
      return job;
    },
  };
}
