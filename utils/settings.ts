// Application settings — the runtime, admin-editable key-value store (F17).
// SERVER ONLY: import this only from Route Handlers. Callers must already be
// authorized (teacher for writes; the banner read is safe to expose to any authed
// user because it returns only images, never the raw settings document; the website
// photo readers feed the public home page + its referenced-only image route, F25).

import { col, type Doc } from "./db";
import { SITE_IMAGE_PREFIX, type SiteImage } from "./siteImages";

export { SITE_IMAGE_PREFIX, type SiteImage };

/** Setting keys stored as `app_settings._id`. */
export const SETTINGS_KEYS = {
  studentBanners: "student_banners",
  siteHero: "site_hero",
  siteGallery: "site_gallery",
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

// ---------------------------------------------------------------------------
// Website photos (F25): the public home page's hero + gallery images.


/** Max gallery photos the admin can configure. */
export const MAX_GALLERY = 12;

/** Max bytes per website photo (they are resized in the browser first). */
export const MAX_SITE_IMAGE_BYTES = 8 * 1024 * 1024;


export type SiteHero = { main: SiteImage | null; inset: SiteImage | null };

function toSiteImage(raw: unknown): SiteImage | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== "string" || !r.key.startsWith(SITE_IMAGE_PREFIX)) return null;
  const w = Number(r.w);
  const h = Number(r.h);
  return {
    key: r.key,
    alt: typeof r.alt === "string" ? r.alt : "",
    w: Number.isFinite(w) && w > 0 ? Math.round(w) : 1600,
    h: Number.isFinite(h) && h > 0 ? Math.round(h) : 1200,
  };
}

/** The configured hero slots (null = use the bundled photo). */
export async function getSiteHero(): Promise<SiteHero> {
  const raw = (await getSettingValue(SETTINGS_KEYS.siteHero)) as Record<string, unknown> | null;
  return { main: toSiteImage(raw?.main), inset: toSiteImage(raw?.inset) };
}

/** The configured gallery (empty = use the bundled gallery). */
export async function getSiteGallery(): Promise<SiteImage[]> {
  const raw = (await getSettingValue(SETTINGS_KEYS.siteGallery)) as { items?: unknown } | null;
  const items = Array.isArray(raw?.items) ? raw.items : [];
  return items.map(toSiteImage).filter((x): x is SiteImage => x !== null);
}
