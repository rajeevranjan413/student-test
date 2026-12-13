// GET/PUT /api/admin/settings — the admin (teacher) reads and writes the runtime
// app settings: the student home banners (F17) and the website hero + gallery
// photos (F25).
//
// Teacher-only. GET returns the current values plus short-lived signed preview URLs
// for the banners; PUT upserts whichever keys are present in the body.

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { AuthError, requireTeacher } from "@/utils/auth";
import {
  MAX_BANNERS,
  MAX_GALLERY,
  MAX_SITE_IMAGE_BYTES,
  SETTINGS_BUCKET,
  SETTINGS_KEYS,
  SITE_IMAGE_PREFIX,
  getBannerItems,
  getSiteGallery,
  getSiteHero,
  referencedUploadKeys,
  setSettingValue,
  type BannerItem,
  type HeroSlot,
  type SiteHero,
  type SiteImage,
} from "@/utils/settings";
import { BUNDLED_PHOTOS, SITE_FILE_RE, isRemoved, siteImageUrl } from "@/utils/siteImages";
import { headObject, removeObjects, signedUrl } from "@/utils/storage";

function handleError(error: unknown) {
  if (error instanceof AuthError)
    return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: 500 }
  );
}

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** Thrown by `parseSiteImage` with a user-facing message. */
class InputError extends Error {}

/** Validate one website photo from the request body (F25). */
async function parseSiteImage(raw: unknown, what: string): Promise<SiteImage> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const key = String(r.key ?? "").trim();
  const alt = String(r.alt ?? "").trim().slice(0, 200);
  // A bundled default photo (fixed allowlist, D47) — no upload to verify.
  const bundled = BUNDLED_PHOTOS.get(key);
  if (bundled) return { key, alt, w: bundled.w, h: bundled.h };
  // Guard the namespace so a photo can't point at any other object (e.g. a note).
  if (!key.startsWith(SITE_IMAGE_PREFIX) || !SITE_FILE_RE.test(key.slice(SITE_IMAGE_PREFIX.length)))
    throw new InputError(`The ${what} image is invalid. Please re-upload it.`);
  const w = Math.round(Number(r.w));
  const h = Math.round(Number(r.h));
  if (!(w > 0 && w <= 10000 && h > 0 && h <= 10000))
    throw new InputError(`The ${what} image size is missing. Please re-upload it.`);
  const head = await headObject({ provider: "r2", path: key });
  if (!head) throw new InputError(`The ${what} image could not be found. Please re-upload it.`);
  if (head.size > MAX_SITE_IMAGE_BYTES) throw new InputError(`The ${what} image is larger than 8 MB.`);
  return { key, alt, w, h };
}

const withUrl = (img: SiteImage) => ({
  ...img,
  url: BUNDLED_PHOTOS.has(img.key) ? img.key : siteImageUrl(img.key),
});
const slotOut = (s: HeroSlot) => (s === null ? null : isRemoved(s) ? { removed: true } : withUrl(s));

/** A hero slot from the body: null = default, `{ removed: true }`, or a photo. */
async function parseSlot(raw: unknown, what: string): Promise<HeroSlot> {
  if (!raw) return null;
  if (typeof raw === "object" && (raw as { removed?: unknown }).removed === true) return { removed: true };
  return parseSiteImage(raw, what);
}

// GET — current settings for the admin screen.
export async function GET() {
  try {
    await requireTeacher();

    const bannerItems = await getBannerItems();

    // Sign a short-lived preview URL per banner (skip any object that has vanished).
    const sign = async (key: string | undefined) => {
      if (!key) return null;
      try {
        return await signedUrl(
          { provider: "r2", path: key },
          { bucket: SETTINGS_BUCKET, mode: "view", fileName: "banner" }
        );
      } catch {
        return null;
      }
    };
    const banners = await Promise.all(
      bannerItems.map(async (b) => ({
        key: b.key,
        alt: b.alt,
        mobileKey: b.mobileKey ?? null,
        url: await sign(b.key),
        mobileUrl: await sign(b.mobileKey),
      }))
    );

    const [hero, gallery] = await Promise.all([getSiteHero(), getSiteGallery()]);

    return NextResponse.json({
      banners,
      maxBanners: MAX_BANNERS,
      siteHero: { main: slotOut(hero.main), inset: slotOut(hero.inset) },
      siteGallery: { custom: gallery.custom, items: gallery.items.map(withUrl) },
      maxGallery: MAX_GALLERY,
    });
  } catch (error) {
    return handleError(error);
  }
}

// PUT — upsert the settings present in the body:
//   { banners?: { key: string, alt?: string, mobileKey?: string }[],
//     siteHero?: { main: Slot, inset: Slot }   (Slot = SiteImage | null | { removed: true }),
//     siteGallery?: { custom: boolean, items: SiteImage[] } }
export async function PUT(request: Request) {
  try {
    const { user } = await requireTeacher();
    const body = await request.json().catch(() => ({}));

    // --- Student banners -----------------------------------------------------
    if (Object.prototype.hasOwnProperty.call(body, "banners")) {
      const raw = body.banners;
      if (!Array.isArray(raw)) return bad("Banners must be a list.");
      if (raw.length > MAX_BANNERS)
        return bad(`You can configure at most ${MAX_BANNERS} banner images.`);

      // Normalize + validate each item.
      const items: BannerItem[] = [];
      for (const it of raw) {
        const key = String(it?.key ?? "").trim();
        const alt = String(it?.alt ?? "").trim();
        const mobileKey = String(it?.mobileKey ?? "").trim();
        if (!key) return bad("Each banner needs an uploaded image.");
        // Guard the key namespace so a caller can't point a banner at some other
        // object (e.g. a private note) via a hand-crafted key.
        const ok = (k: string) => k.startsWith(`${SETTINGS_BUCKET}/banners/`);
        if (!ok(key) || (mobileKey && !ok(mobileKey)))
          return bad("A banner image key is invalid.");
        items.push({ key, alt, ...(mobileKey ? { mobileKey } : {}) });
      }

      // Every referenced object must actually exist in R2 (the browser uploaded it).
      for (const it of items) {
        for (const k of [it.key, it.mobileKey]) {
          if (!k) continue;
          const head = await headObject({ provider: "r2", path: k });
          if (!head) return bad("An uploaded banner image could not be found. Please re-upload.");
        }
      }

      // Best-effort delete of objects (wide + phone crops) no longer used.
      const allKeys = (list: BannerItem[]) => list.flatMap((b) => (b.mobileKey ? [b.key, b.mobileKey] : [b.key]));
      const previous = await getBannerItems();
      const keptKeys = new Set(allKeys(items));
      const orphans = allKeys(previous)
        .filter((k) => !keptKeys.has(k))
        .map((k) => ({ provider: "r2" as const, path: k }));
      if (orphans.length > 0) await removeObjects(SETTINGS_BUCKET, orphans);

      await setSettingValue(SETTINGS_KEYS.studentBanners, { items }, user.id);
    }

    // --- Website photos (F25) -------------------------------------------------
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    if (has("siteHero") || has("siteGallery")) {
      const [prevHero, prevGallery] = await Promise.all([getSiteHero(), getSiteGallery()]);
      let nextHero: SiteHero = prevHero;
      let nextGallery = prevGallery;
      try {
        if (has("siteHero")) {
          const raw = (body.siteHero ?? {}) as Record<string, unknown>;
          nextHero = {
            main: await parseSlot(raw.main, "main hero"),
            inset: await parseSlot(raw.inset, "corner hero"),
          };
        }
        if (has("siteGallery")) {
          const g = body.siteGallery as { custom?: unknown; items?: unknown };
          const list = Array.isArray(g?.items) ? (g.items as unknown[]) : null;
          if (!list) return bad("The gallery must be a list.");
          if (list.length > MAX_GALLERY) return bad(`The gallery can have at most ${MAX_GALLERY} photos.`);
          const items: SiteImage[] = [];
          for (const [i, it] of list.entries()) items.push(await parseSiteImage(it, `gallery #${i + 1}`));
          // custom:false (reset) always means "bundled defaults", whatever was sent.
          nextGallery = g.custom === false ? { custom: false, items: [] } : { custom: true, items };
        }
      } catch (err) {
        if (err instanceof InputError) return bad(err.message);
        throw err;
      }

      if (has("siteHero")) await setSettingValue(SETTINGS_KEYS.siteHero, nextHero, user.id);
      if (has("siteGallery")) await setSettingValue(SETTINGS_KEYS.siteGallery, nextGallery, user.id);

      // Best-effort delete of uploads no longer used anywhere on the site (bundled
      // default photos are never touched).
      const keep = new Set(referencedUploadKeys(nextHero, nextGallery));
      const orphans = referencedUploadKeys(prevHero, prevGallery)
        .filter((k) => !keep.has(k))
        .map((k) => ({ provider: "r2" as const, path: k }));
      if (orphans.length > 0) await removeObjects(SETTINGS_BUCKET, orphans).catch(() => {});

      // Show the change on the public home page right away (it is ISR-cached).
      revalidatePath("/");
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
