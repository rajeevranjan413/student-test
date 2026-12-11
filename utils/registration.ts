// Student registration helpers — SERVER ONLY (D39): email OTPs and input validation
// shared by the register routes and the admin student-edit route.

import { createHash, randomInt } from "crypto";
import { col, type Doc } from "./db";

export const OTP_TTL_MS = 10 * 60 * 1000; // code valid for 10 minutes
export const OTP_RESEND_MS = 60 * 1000; // one send per minute per email
export const OTP_MAX_ATTEMPTS = 5;

/** Max stored size of a profile picture data URI (the client resizes to ≤256 px). */
export const MAX_AVATAR_CHARS = 150 * 1024;

type OtpDoc = Doc & {
  code_hash: string;
  attempts: number;
  sent_at: string;
  expires_at: Date;
};

const hashCode = (email: string, code: string) =>
  createHash("sha256").update(`${email}:${code}`).digest("hex");

export const normalizeEmail = (v: unknown) => String(v ?? "").trim().toLowerCase();

export const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

/** Digits with an optional leading +, 10–15 digits once spaces/dashes are removed. */
export function normalizePhone(v: unknown): string | null {
  const raw = String(v ?? "").replace(/[\s()-]/g, "");
  return /^\+?\d{10,15}$/.test(raw) ? raw : null;
}

/** Accept only a small inline JPEG/PNG/WebP data URI (or nothing). */
export function validateAvatar(v: unknown): { ok: true; value: string | null } | { ok: false } {
  if (v == null || v === "") return { ok: true, value: null };
  if (typeof v !== "string") return { ok: false };
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) return { ok: false };
  if (v.length > MAX_AVATAR_CHARS) return { ok: false };
  return { ok: true, value: v };
}

/**
 * Create (or replace) the OTP for an email. Returns the plain code to send, or the
 * seconds to wait when a code was sent less than a minute ago.
 */
export async function issueOtp(
  email: string
): Promise<{ code: string } | { retryAfter: number }> {
  const otps = await col<OtpDoc>("email_otps");
  const existing = await otps.findOne({ _id: email });
  if (existing) {
    const wait = Date.parse(existing.sent_at) + OTP_RESEND_MS - Date.now();
    if (wait > 0) return { retryAfter: Math.ceil(wait / 1000) };
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const now = Date.now();
  await otps.updateOne(
    { _id: email },
    {
      $set: {
        code_hash: hashCode(email, code),
        attempts: 0,
        sent_at: new Date(now).toISOString(),
        expires_at: new Date(now + OTP_TTL_MS),
      },
    },
    { upsert: true }
  );
  return { code };
}

/** Undo an issued code (e.g. the email failed to send) so the user can retry at once. */
export async function discardOtp(email: string) {
  await (await col<OtpDoc>("email_otps")).deleteOne({ _id: email });
}

/**
 * Check a code. A correct code is consumed; a wrong one counts an attempt and the
 * code is voided after OTP_MAX_ATTEMPTS. Returns an error message, or null when valid.
 */
export async function verifyOtp(email: string, code: unknown): Promise<string | null> {
  const otps = await col<OtpDoc>("email_otps");
  const doc = await otps.findOne({ _id: email });
  if (!doc || doc.expires_at.getTime() < Date.now())
    return "The verification code has expired. Please request a new one.";
  if (doc.attempts >= OTP_MAX_ATTEMPTS)
    return "Too many wrong attempts. Please request a new code.";

  if (hashCode(email, String(code ?? "").trim()) !== doc.code_hash) {
    await otps.updateOne({ _id: email }, { $inc: { attempts: 1 } });
    const left = OTP_MAX_ATTEMPTS - doc.attempts - 1;
    return left > 0
      ? `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} left.`
      : "Too many wrong attempts. Please request a new code.";
  }

  await otps.deleteOne({ _id: email });
  return null;
}

/** The ids among `batchIds` that exist and are active (order preserved, de-duplicated). */
export async function activeBatchIds(batchIds: string[]): Promise<string[]> {
  const ids = Array.from(new Set(batchIds.filter((v) => typeof v === "string" && v)));
  if (ids.length === 0) return [];
  const found = await (await col("batches"))
    .find({ _id: { $in: ids }, status: "active" }, { projection: { _id: 1 } })
    .toArray();
  const ok = new Set(found.map((b) => b._id));
  return ids.filter((id) => ok.has(id));
}
