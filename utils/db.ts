// MongoDB access — SERVER ONLY (DECISIONS D38). One pooled client per process,
// cached on `globalThis` so dev hot-reloads don't open a new pool each time.
//
// Documents keep the old column names; `_id` is a UUID string. API JSON exposes it
// as `id` (see `withId`) so every response shape is unchanged from the SQL era.
// There is no RLS: every caller must authorize BEFORE touching the DB (utils/auth.ts).

import dns from "node:dns";
import { randomUUID } from "crypto";
import { MongoClient, MongoServerError, type Collection, type Db, type Document } from "mongodb";

/** Every collection the app uses (names mirror the old tables). */
export type CollectionName =
  | "users"
  | "batches"
  | "student_batches"
  | "quizzes"
  | "questions"
  | "quiz_attempts"
  | "subjects"
  | "study_materials"
  | "study_material_files"
  | "homework"
  | "homework_files"
  | "homework_questions"
  | "homework_attempts"
  | "push_subscriptions"
  | "notification_events"
  | "app_settings"
  | "email_otps";

/** A stored document: string `_id` plus arbitrary fields. */
export type Doc = Document & { _id: string };

/**
 * Some local resolvers refuse the mongodb+srv SRV lookup (querySrv ECONNREFUSED).
 * When MONGODB_DNS_SERVERS is set, resolve the SRV + TXT records ourselves with a
 * dedicated resolver and hand the driver an equivalent standard (seed-list) URI —
 * without touching the process-wide DNS configuration.
 */
async function resolveUri(uri: string): Promise<string> {
  const servers = process.env.MONGODB_DNS_SERVERS?.split(",").map((s) => s.trim()).filter(Boolean);
  if (!servers?.length || !uri.startsWith("mongodb+srv://")) return uri;

  const url = new URL(uri);
  const resolver = new dns.promises.Resolver();
  resolver.setServers(servers);
  const [srv, txt] = await Promise.all([
    resolver.resolveSrv(`_mongodb._tcp.${url.hostname}`),
    resolver.resolveTxt(url.hostname).catch(() => [] as string[][]),
  ]);

  // SRV implies TLS; TXT carries options like authSource / replicaSet.
  const params = new URLSearchParams(txt.map((chunks) => chunks.join("")).join("&"));
  params.set("tls", "true");
  url.searchParams.forEach((v, k) => params.set(k, v)); // explicit URI options win

  const auth = url.username ? `${url.username}:${url.password}@` : "";
  const hosts = srv.map((r) => `${r.name}:${r.port}`).join(",");
  return `mongodb://${auth}${hosts}${url.pathname || "/"}?${params.toString()}`;
}

type Cache = { client?: MongoClient; connecting?: Promise<MongoClient>; indexed?: Promise<void> };
const g = globalThis as unknown as { __mongo?: Cache };
const cache: Cache = (g.__mongo ??= {});

function connect(): Promise<MongoClient> {
  if (cache.client) return Promise.resolve(cache.client);
  if (cache.connecting) return cache.connecting;

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set.");

  cache.connecting = resolveUri(uri)
    .then((resolved) => new MongoClient(resolved, { serverSelectionTimeoutMS: 10000 }).connect())
    .then((client) => {
      cache.client = client;
      return client;
    })
    .catch((err) => {
      cache.connecting = undefined;
      throw err;
    });
  return cache.connecting;
}

/** The app database (name from MONGODB_DB, default `coaching`). Ensures indexes once. */
export async function getDb(): Promise<Db> {
  const client = await connect();
  const db = client.db(process.env.MONGODB_DB || "coaching");
  cache.indexed ??= ensureIndexes(db).catch((err) => {
    cache.indexed = undefined;
    throw err;
  });
  await cache.indexed;
  return db;
}

/** Typed collection handle. */
export async function col<T extends Doc = Doc>(name: CollectionName): Promise<Collection<T>> {
  return (await getDb()).collection<T>(name);
}

/**
 * Idempotent index setup. The unique indexes carry the guarantees the SQL schema
 * had as constraints (single attempt, one enrollment, notification dedupe, …).
 */
async function ensureIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection("users").createIndex({ email: 1 }, { unique: true }),
    db.collection("users").createIndex({ role: 1, status: 1 }),
    db.collection("email_otps").createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    db.collection("batches").createIndex({ teacher_id: 1, status: 1 }),
    db.collection("student_batches").createIndex({ student_id: 1, batch_id: 1 }, { unique: true }),
    db.collection("student_batches").createIndex({ batch_id: 1 }),
    db.collection("quizzes").createIndex({ batch_id: 1 }),
    db.collection("quizzes").createIndex({ teacher_id: 1 }),
    db.collection("questions").createIndex({ quiz_id: 1, order: 1 }),
    db.collection("quiz_attempts").createIndex({ quiz_id: 1, student_id: 1 }, { unique: true }),
    db.collection("quiz_attempts").createIndex({ student_id: 1 }),
    db.collection("subjects").createIndex({ batch_id: 1 }),
    db.collection("study_materials").createIndex({ subject_id: 1 }),
    db.collection("study_materials").createIndex({ batch_id: 1 }),
    db.collection("study_material_files").createIndex({ material_id: 1, order: 1 }),
    db.collection("homework").createIndex({ batch_id: 1 }),
    db.collection("homework_files").createIndex({ homework_id: 1, order: 1 }),
    db.collection("homework_questions").createIndex({ homework_id: 1, order: 1 }),
    db.collection("homework_attempts").createIndex({ homework_id: 1, student_id: 1 }, { unique: true }),
    db.collection("homework_attempts").createIndex({ student_id: 1 }),
    db.collection("push_subscriptions").createIndex({ endpoint: 1 }, { unique: true }),
    db.collection("push_subscriptions").createIndex({ user_id: 1 }),
    db
      .collection("notification_events")
      .createIndex({ type: 1, ref_id: 1, user_id: 1 }, { unique: true }),
  ]);

  // D39 cleanup: batch / registration codes no longer exist. Idempotent no-ops once done.
  await Promise.all([
    db.collection("batches").dropIndex("secret_pass_1").catch(() => {}),
    db.collection("batches").updateMany(
      { secret_pass: { $exists: true } },
      { $unset: { secret_pass: "" } }
    ),
    db.collection("app_settings").deleteOne({ _id: "registration_secret_pass" as never }),
  ]);
}

/** A new document id (UUID, same format the SQL schema used). */
export const newId = (): string => randomUUID();

/** Current time as an ISO string — timestamps are stored as ISO strings. */
export const nowIso = (): string => new Date().toISOString();

/**
 * Normalize a client-supplied timestamp to a UTC ISO string so stored timestamps
 * compare correctly as strings (range queries, sorts). Null/invalid → null.
 */
export function toIso(value: unknown): string | null {
  if (value == null || value === "") return null;
  const ms = Date.parse(String(value));
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** True for a unique-index violation (the Mongo equivalent of Postgres 23505). */
export function isDuplicateKey(err: unknown): boolean {
  return err instanceof MongoServerError && err.code === 11000;
}

/** Map a stored document to its API shape: `_id` → `id`. */
export function withId<T extends Doc>(doc: T): Omit<T, "_id"> & { id: string } {
  const { _id, ...rest } = doc;
  return { id: _id, ...rest };
}

/** Count documents in `name` grouped by `field`, for the given field values. */
export async function countBy(
  name: CollectionName,
  field: string,
  values: string[]
): Promise<Map<string, number>> {
  if (values.length === 0) return new Map();
  const rows = await (await col(name))
    .aggregate<{ _id: string; n: number }>([
      { $match: { [field]: { $in: values } } },
      { $group: { _id: `$${field}`, n: { $sum: 1 } } },
    ])
    .toArray();
  return new Map(rows.map((r) => [r._id, r.n]));
}

/** Projection helper: `fields("a", "b")` → `{ a: 1, b: 1 }`. */
export function fields(...names: string[]): Record<string, 1> {
  return Object.fromEntries(names.map((n) => [n, 1 as const]));
}

/**
 * Sort that mimics SQL `ORDER BY "order" ASC NULLS LAST, created_at ASC` for
 * question/file lists. Mongo sorts null first, so sort in memory.
 */
export function byOrderThenCreated(a: Document, b: Document): number {
  const ao: number = a.order ?? Number.POSITIVE_INFINITY;
  const bo: number = b.order ?? Number.POSITIVE_INFINITY;
  if (ao !== bo) return ao - bo;
  return String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""));
}
