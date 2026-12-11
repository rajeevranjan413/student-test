// Server-only helpers for the admin "Students" screens (F5). Email and phone are
// contact details — teacher-only, and never returned to a student session.
// Callers must have passed `requireTeacher`.

import { col } from "./db";
import type { UserDoc } from "./auth";

export type Contact = { email: string | null; phone: string | null; active: boolean };

const toContact = (u: Pick<UserDoc, "email" | "phone" | "active">): Contact => ({
  email: u.email ?? null,
  phone: u.phone ?? null,
  active: u.active !== false,
});

/** Map of `user id → { email, phone, active }` for the given users (all when omitted). */
export async function contactsById(ids?: string[]): Promise<Map<string, Contact>> {
  const users = await col<UserDoc>("users");
  const rows = await users
    .find(ids ? { _id: { $in: ids } } : {}, { projection: { email: 1, phone: 1, active: 1 } })
    .toArray();
  return new Map(rows.map((u) => [u._id, toContact(u)]));
}

/** Email + phone + account status for a single user id, or nulls if not found. */
export async function contactFor(userId: string): Promise<Contact> {
  const users = await col<UserDoc>("users");
  const u = await users.findOne({ _id: userId }, { projection: { email: 1, phone: 1, active: 1 } });
  return u ? toContact(u) : { email: null, phone: null, active: true };
}
