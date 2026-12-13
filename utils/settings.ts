// Application settings — the runtime, admin-editable key-value store (F17).
// SERVER ONLY: import this only from Route Handlers. Callers must already be
// authorized (teacher for writes; the banner read is safe to expose to any authed
// user because it returns only images, never the raw settings document; the website
// photo readers feed the public home page + its referenced-only image route, F25).

import { col, type Doc } from "./db";
import {
  BUNDLED_PHOTOS,
  SITE_IMAGE_PREFIX,
  isBundledKey,
  isRemoved,
  type HeroSlot,
  type SiteImage,
} from "./siteImages";

export { SITE_IMAGE_PREFIX, type HeroSlot, type SiteImage };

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

/** One configured banner slide: wide `key`, optional 16:9 phone crop `mobileKey` (D48). */
export type BannerItem = { key: string; alt: string; mobileKey?: string };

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
    const mobileKey = (it as { mobileKey?: unknown }).mobileKey;
    if (typeof key !== "string" || !key) return [];
    return [
      {
        key,
        alt: typeof alt === "string" ? alt : "",
        ...(typeof mobileKey === "string" && mobileKey ? { mobileKey } : {}),
      },
    ];
  });
}

// ---------------------------------------------------------------------------
// Website photos (F25): the public home page's hero + gallery images.


/** Max gallery photos the admin can configure. */
export const MAX_GALLERY = 12;

/** Max bytes per website photo (they are resized in the browser first). */
export const MAX_SITE_IMAGE_BYTES = 8 * 1024 * 1024;


export type SiteHero = { main: HeroSlot; inset: HeroSlot };

/** The gallery as stored: `custom: false` ⇒ show the bundled defaults (D47). */
export type SiteGallery = { custom: boolean; items: SiteImage[] };

function toSiteImage(raw: unknown): SiteImage | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== "string") return null;
  const alt = typeof r.alt === "string" ? r.alt : "";
  // A bundled default photo (allowlisted path) — its true size comes from the list.
  const bundled = BUNDLED_PHOTOS.get(r.key);
  if (bundled) return { key: r.key, alt, w: bundled.w, h: bundled.h };
  if (!r.key.startsWith(SITE_IMAGE_PREFIX)) return null;
  const w = Number(r.w);
  const h = Number(r.h);
  return {
    key: r.key,
    alt,
    w: Number.isFinite(w) && w > 0 ? Math.round(w) : 1600,
    h: Number.isFinite(h) && h > 0 ? Math.round(h) : 1200,
  };
}

function toSlot(raw: unknown): HeroSlot {
  if (raw && typeof raw === "object" && (raw as { removed?: unknown }).removed === true)
    return { removed: true };
  return toSiteImage(raw);
}

/** The configured hero slots (null = bundled photo, removed = placeholder). */
export async function getSiteHero(): Promise<SiteHero> {
  const raw = (await getSettingValue(SETTINGS_KEYS.siteHero)) as Record<string, unknown> | null;
  return { main: toSlot(raw?.main), inset: toSlot(raw?.inset) };
}

/**
 * The configured gallery. Missing, or the pre-D47 reset shape (`items: []` without
 * `custom`), means "bundled defaults"; `custom: true` with no items means "placeholder".
 */
export async function getSiteGallery(): Promise<SiteGallery> {
  const raw = (await getSettingValue(SETTINGS_KEYS.siteGallery)) as
    | { items?: unknown; custom?: unknown }
    | null;
  const items = (Array.isArray(raw?.items) ? raw.items : [])
    .map(toSiteImage)
    .filter((x): x is SiteImage => x !== null);
  const custom = raw?.custom === true || items.length > 0;
  return { custom, items };
}

/** Every uploaded (R2) key the website currently uses — bundled paths excluded. */
export function referencedUploadKeys(hero: SiteHero, gallery: SiteGallery): string[] {
  const slots = [hero.main, hero.inset].filter(
    (s): s is SiteImage => !!s && !isRemoved(s)
  );
  return [...slots, ...gallery.items].map((i) => i.key).filter((k) => !isBundledKey(k));
}
