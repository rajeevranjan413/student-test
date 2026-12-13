import webpush from "web-push";
import { col, newId, nowIso, type Doc } from "@/utils/db";

/**
 * Web Push (VAPID) fan-out — SERVER ONLY. Powers student notifications (F15).
 *
 * Every public entry point is **best-effort**: it never throws, so a push failure
 * can never break the teacher action (creating homework / a test / a note) that
 * triggered it. It also **no-ops cleanly** when VAPID isn't configured, so the app
 * builds and runs exactly as before without keys. See docs/DECISIONS.md D30.
 */

export type NotificationType =
  | "homework"
  | "study_material"
  | "test_published"
  | "test_live";

export type PushPayload = {
  /** Event kind — also the dedupe key with `refId` + user (notification_events). */
  type: NotificationType;
  /** The subject row id (homework / material / quiz) the event is about. */
  refId: string;
  /** Notification title. */
  title: string;
  /** Notification body — the item name; NEVER answers or private data (F10). */
  body: string;
  /** Deep link opened / focused when the notification is tapped. */
  url: string;
  /** Optional collapse tag so repeats of the same item replace, not stack. */
  tag?: string;
  /** Label of the main action button (D54), e.g. "Open homework". */
  actionLabel?: string;
  /** Keep the notification on screen until the student acts (test is live). */
  requireInteraction?: boolean;
};

let vapidReady: boolean | null = null;

/** Configure web-push once from env. Returns false (and disables push) if unset. */
function ensureVapid(): boolean {
  if (vapidReady !== null) return vapidReady;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@example.com";
  if (!publicKey || !privateKey) {
    vapidReady = false;
    return false;
  }
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidReady = true;
  } catch {
    vapidReady = false;
  }
  return vapidReady;
}

/** Notify every student enrolled in a batch. Best-effort; never throws. */
export async function notifyBatchStudents(
  batchId: string,
  payload: PushPayload
): Promise<void> {
  try {
    if (!ensureVapid()) return;
    const enrollments = await (await col("student_batches"))
      .find({ batch_id: batchId }, { projection: { student_id: 1 } })
      .toArray();
    const studentIds = enrollments.map((r) => r.student_id as string).filter(Boolean);
    if (studentIds.length === 0) return;
    // Append the batch name to the detail line (D54) — one lookup per fan-out.
    const batch = await (await col("batches")).findOne({ _id: batchId }, { projection: { name: 1 } });
    const batchName = (batch?.name as string | undefined)?.trim();
    const withBatch = batchName
      ? {
          ...payload,
          body: payload.body.includes("\n")
            ? `${payload.body} · ${batchName}`
            : `${payload.body}\n${batchName}`,
        }
      : payload;
    await notifyUsers(studentIds, withBatch);
  } catch {
    // Swallow — a notification failure must never break the triggering action.
  }
}

type SubscriptionDoc = Doc & { endpoint: string; p256dh: string; auth: string };

/**
 * Notify a set of users. Dedupes on (type, ref_id, user_id) via notification_events
 * so each user is pushed at most once per event, then delivers to each of their
 * device subscriptions, pruning any endpoint the push service reports as gone.
 */
export async function notifyUsers(
  userIds: string[],
  payload: PushPayload
): Promise<void> {
  try {
    if (!ensureVapid()) return;
    if (userIds.length === 0) return;

    // Claim the dedupe rows with insert-only upserts: the operations that actually
    // inserted are exactly the users who haven't been notified for this event yet.
    const uniqueIds = Array.from(new Set(userIds));
    const claim = await (await col("notification_events")).bulkWrite(
      uniqueIds.map((uid) => ({
        updateOne: {
          filter: { type: payload.type, ref_id: payload.refId, user_id: uid },
          update: { $setOnInsert: { _id: newId(), created_at: nowIso() } },
          upsert: true,
        },
      })),
      { ordered: false }
    );
    const targetIds = Object.keys(claim.upsertedIds).map((i) => uniqueIds[Number(i)]);
    if (targetIds.length === 0) return;

    const subsCol = await col<SubscriptionDoc>("push_subscriptions");
    const subs = await subsCol
      .find({ user_id: { $in: targetIds } }, { projection: { endpoint: 1, p256dh: 1, auth: 1 } })
      .toArray();
    if (subs.length === 0) return;

    const body = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url,
      tag: payload.tag ?? `${payload.type}-${payload.refId}`,
      // Rendering hints for the service worker (D54) — all optional/additive.
      type: payload.type,
      actionLabel: payload.actionLabel,
      requireInteraction: payload.requireInteraction ?? false,
      timestamp: Date.now(),
    });

    const stale: string[] = [];
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            body
          );
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          // 404/410 → the endpoint is gone; drop it so we stop trying.
          if (code === 404 || code === 410) stale.push(s._id);
        }
      })
    );

    if (stale.length > 0) {
      await subsCol.deleteMany({ _id: { $in: stale } });
    }
  } catch {
    // Best-effort — swallow.
  }
}
