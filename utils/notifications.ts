// Rich push-notification copy, one builder per kind (F15 / D54). Pure — safe to unit
// test. Call sites pass facts (dates, counts, subject); the batch name is appended by
// `notifyBatchStudents`. Never put answers or private data in a notification (F10).

import type { PushPayload } from "./push";

/** The centre's timezone — the server runs in UTC. */
const TZ = process.env.APP_TIMEZONE || "Asia/Kolkata";

/** "Mon 14 Dec, 5:30 PM" in the centre's timezone. */
export function notifyDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("en-IN", {
    timeZone: TZ,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Body = item title, then a " · "-joined detail line (empty parts dropped). */
const body = (title: string, details: (string | null | undefined | false)[]) =>
  [title, details.filter(Boolean).join(" · ")].filter(Boolean).join("\n");

type Base = Pick<PushPayload, "refId" | "url">;

export function homeworkNotice(
  p: Base & { title: string; dueAt?: string | null; questionCount?: number; fileCount?: number }
): PushPayload {
  const due = notifyDate(p.dueAt);
  return {
    ...p,
    type: "homework",
    title: "📝 New homework",
    body: body(p.title, [
      due ? `Due ${due}` : "No deadline",
      p.questionCount ? plural(p.questionCount, "question") : null,
      p.fileCount ? plural(p.fileCount, "file") : null,
    ]),
    actionLabel: "Open homework",
  };
}

export function testPublishedNotice(
  p: Base & { title: string; scheduledAt?: string | null; durationMinutes?: number; questionCount?: number }
): PushPayload {
  const opens = notifyDate(p.scheduledAt);
  return {
    ...p,
    type: "test_published",
    title: "🗓️ New test scheduled",
    body: body(p.title, [
      opens ? `Opens ${opens}` : null,
      p.durationMinutes ? `${p.durationMinutes} min` : null,
      p.questionCount ? plural(p.questionCount, "question") : null,
    ]),
    actionLabel: "View test",
  };
}

export function testLiveNotice(p: Base & { title: string; durationMinutes?: number }): PushPayload {
  return {
    ...p,
    type: "test_live",
    title: "🔴 Test is live now",
    body: body(p.title, [p.durationMinutes ? `${p.durationMinutes} min` : null, "tap to start"]),
    tag: `test-live-${p.refId}`,
    actionLabel: "Start test",
    // Stays on screen until the student acts — it's time-sensitive.
    requireInteraction: true,
  };
}

export function studyMaterialNotice(
  p: Base & { title: string; subjectName?: string | null; fileCount?: number }
): PushPayload {
  return {
    ...p,
    type: "study_material",
    title: p.subjectName ? `📚 New notes · ${p.subjectName}` : "📚 New study material",
    body: body(p.title, [p.fileCount ? plural(p.fileCount, "file") : null]),
    actionLabel: "Open notes",
  };
}
