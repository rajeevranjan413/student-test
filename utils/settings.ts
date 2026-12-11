// Application settings — the runtime, admin-editable key-value store (F17).
// SERVER ONLY: import this only from Route Handlers. Callers must already be
// authorized (teacher for writes; the banner read is safe to expose to any authed
// user because it returns only images, never the raw settings document).

import { col, type Doc } from "./db";

/** Setting keys stored as `app_settings._id`. */
export const SETTINGS_KEYS = {
  studentBanners: "student_banners",
} as const;

/** The R2 logical bucket / key prefix root for settings-owned uploads (banners). */
export const SETTINGS_BUCKET = "settings";

/** Max number of banner slides the admin can configure. */
export const MAX_BANNERS = 8;

/** One configured banner slide as stored in the settings document. */
export type BannerItem = { key: string; alt: string };

type SettingDoc = Doc & { value: unknown; updated_at: string; updated_by: string | null };

/** Read a raw setting value. Returns null when the setting is absent. */
export async function getSettingValue(key: string): Promise<unknown | null> {
  const doc = await (await col<SettingDoc>("app_settings")).findOne({ _id: key });
  return doc?.value ?? null;
}

/** Upsert a setting value, stamping who changed it. */
export async function setSettingValue(
  key: string,
  value: unknown,
  userId: string
): Promise<void> {
  await (await col<SettingDoc>("app_settings")).updateOne(
    { _id: key },
    { $set: { value, updated_at: new Date().toISOString(), updated_by: userId } },
    { upsert: true }
  );
}

/** Read the configured banner list (empty array when unset or malformed). */
export async function getBannerItems(): Promise<BannerItem[]> {
  const raw = await getSettingValue(SETTINGS_KEYS.studentBanners);
  const items =
    raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
      ? (raw as { items: unknown[] }).items
      : [];
  return items.flatMap((it) => {
    if (!it || typeof it !== "object") return [];
    const key = (it as { key?: unknown }).key;
    const alt = (it as { alt?: unknown }).alt;
    if (typeof key !== "string" || !key) return [];
    return [{ key, alt: typeof alt === "string" ? alt : "" }];
  });
}
