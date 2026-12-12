// Friendly, relative time copy for the student screens (F20). Pure + browser-safe:
// every function takes `now` so a page can re-render on its own clock tick.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Whole calendar days from `now` to `t` (0 = today, 1 = tomorrow, -1 = yesterday). */
export function calendarDaysUntil(t: number, now = Date.now()): number {
  return Math.round((startOfDay(t) - startOfDay(now)) / DAY);
}

/** "5:30 PM" in the viewer's locale. */
export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** "Mon, 14 Dec, 5:30 PM" — compact absolute date-time. */
export function shortDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "14 Dec 2026" — compact absolute date. */
export function shortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString([], {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "in 3 h", "in 12 min", "Today, 5:30 PM", "Tomorrow, 9:00 AM", "Mon, 14 Dec, …". */
export function opensLabel(iso: string | null, now = Date.now()): string {
  if (!iso) return "soon";
  const t = new Date(iso).getTime();
  const diff = t - now;
  if (diff <= 0) return "now";
  if (diff < HOUR) return `in ${Math.max(1, Math.round(diff / MIN))} min`;
  if (diff < 6 * HOUR) return `in ${Math.round(diff / HOUR)} h`;
  const days = calendarDaysUntil(t, now);
  if (days === 0) return `today, ${clockTime(iso)}`;
  if (days === 1) return `tomorrow, ${clockTime(iso)}`;
  return shortDateTime(iso);
}

export type DueTone = "overdue" | "today" | "soon" | "later";
export type DueInfo = { label: string; tone: DueTone };

/** Due-date urgency for homework: Overdue · Due today · Due tomorrow · Due in N days. */
export function dueInfo(iso: string | null, now = Date.now()): DueInfo | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  const days = calendarDaysUntil(t, now);
  if (t < now) {
    const late = Math.max(1, -days);
    return {
      label: days === 0 ? "Overdue (today)" : `Overdue by ${late} d`,
      tone: "overdue",
    };
  }
  if (days === 0) return { label: `Due today, ${clockTime(iso)}`, tone: "today" };
  if (days === 1) return { label: "Due tomorrow", tone: "soon" };
  if (days <= 3) return { label: `Due in ${days} days`, tone: "soon" };
  return { label: `Due ${shortDate(iso)}`, tone: "later" };
}

/** antd Tag colour for a due tone. */
export const DUE_TAG_COLOR: Record<DueTone, string> = {
  overdue: "red",
  today: "volcano",
  soon: "gold",
  later: "default",
};

/** Time-of-day greeting for the home hero. */
export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/** "09:30" (stored HH:MM[:SS]) → "9:30 AM". Null-safe. */
export function formatTimeOfDay(hhmm: string | null | undefined): string | null {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h)) return null;
  const d = new Date();
  d.setHours(h, Number.isNaN(m) ? 0 : m, 0, 0);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
