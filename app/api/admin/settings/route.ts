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
  setSettingValue,
  type BannerItem,
  type SiteHero,
  type SiteImage,
} from "@/utils/settings";
import { SITE_FILE_RE, siteImageUrl } from "@/utils/siteImages";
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
  // Guard the namespace so a photo can't point at any other object (e.g. a note).
  if (!key.startsWith(SITE_IMAGE_PREFIX) || !SITE_FILE_RE.test(key.slice(SITE_IMAGE_PREFIX.length)))
    throw new InputError(`The ${what} image is invalid. Please re-upload it.`);
  const alt = String(r.alt ?? "").trim().slice(0, 200);
  const w = Math.round(Number(r.w));
  const h = Math.round(Number(r.h));
  if (!(w > 0 && w <= 10000 && h > 0 && h <= 10000))
    throw new InputError(`The ${what} image size is missing. Please re-upload it.`);
  const head = await headObject({ provider: "r2", path: key });
  if (!head) throw new InputError(`The ${what} image could not be found. Please re-upload it.`);
  if (head.size > MAX_SITE_IMAGE_BYTES) throw new InputError(`The ${what} image is larger than 8 MB.`);
  return { key, alt, w, h };
}

const withUrl = (img: SiteImage | null) => (img ? { ...img, url: siteImageUrl(img.key) } : null);

// GET — current settings for the admin screen.
export async function GET() {
  try {
    await requireTeacher();

    const bannerItems = await getBannerItems();

    // Sign a short-lived preview URL per banner (skip any object that has vanished).
    const banners = await Promise.all(
      bannerItems.map(async (b) => {
        try {
          const url = await signedUrl(
            { provider: "r2", path: b.key },
            { bucket: SETTINGS_BUCKET, mode: "view", fileName: "banner" }
          );
          return { key: b.key, alt: b.alt, url };
        } catch {
          return { key: b.key, alt: b.alt, url: null };
        }
      })
    );

    const [hero, gallery] = await Promise.all([getSiteHero(), getSiteGallery()]);

    return NextResponse.json({
      banners,
      maxBanners: MAX_BANNERS,
      siteHero: { main: withUrl(hero.main), inset: withUrl(hero.inset) },
      siteGallery: gallery.map(withUrl),
      maxGallery: MAX_GALLERY,
    });
  } catch (error) {
    return handleError(error);
  }
}

// PUT — upsert the settings present in the body:
//   { banners?: { key: string, alt?: string }[],
//     siteHero?: { main: SiteImage | null, inset: SiteImage | null },
//     siteGallery?: SiteImage[] }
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
        if (!key) return bad("Each banner needs an uploaded image.");
        // Guard the key namespace so a caller can't point a banner at some other
        // object (e.g. a private note) via a hand-crafted key.
        if (!key.startsWith(`${SETTINGS_BUCKET}/banners/`))
          return bad("A banner image key is invalid.");
        items.push({ key, alt });
      }

      // Every referenced object must actually exist in R2 (the browser uploaded it).
      for (const it of items) {
        const head = await headObject({ provider: "r2", path: it.key });
        if (!head) return bad("An uploaded banner image could not be found. Please re-upload.");
      }

      // Best-effort delete of objects for slides that were removed.
      const previous = await getBannerItems();
      const keptKeys = new Set(items.map((i) => i.key));
      const orphans = previous
        .filter((p) => !keptKeys.has(p.key))
        .map((p) => ({ provider: "r2" as const, path: p.key }));
      if (orphans.length > 0) await removeObjects(SETTINGS_BUCKET, orphans);

      await setSettingValue(SETTINGS_KEYS.studentBanners, { items }, user.id);
    }

    // --- Website photos (F25) -------------------------------------------------
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    if (has("siteHero") || has("siteGallery")) {
      const [prevHero, prevGallery] = await Promise.all([getSiteHero(), getSiteGallery()]);
      let nextHero: SiteHero = prevHero;
      let nextGallery: SiteImage[] = prevGallery;
      try {
        if (has("siteHero")) {
          const raw = (body.siteHero ?? {}) as Record<string, unknown>;
          nextHero = {
            main: raw.main ? await parseSiteImage(raw.main, "main hero") : null,
            inset: raw.inset ? await parseSiteImage(raw.inset, "corner hero") : null,
          };
        }
        if (has("siteGallery")) {
          if (!Array.isArray(body.siteGallery)) return bad("The gallery must be a list.");
          if (body.siteGallery.length > MAX_GALLERY)
            return bad(`The gallery can have at most ${MAX_GALLERY} photos.`);
          nextGallery = [];
          for (const [i, it] of (body.siteGallery as unknown[]).entries())
            nextGallery.push(await parseSiteImage(it, `gallery #${i + 1}`));
        }
      } catch (err) {
        if (err instanceof InputError) return bad(err.message);
        throw err;
      }

      if (has("siteHero")) await setSettingValue(SETTINGS_KEYS.siteHero, nextHero, user.id);
      if (has("siteGallery"))
        await setSettingValue(SETTINGS_KEYS.siteGallery, { items: nextGallery }, user.id);

      // Best-effort delete of photos no longer used anywhere on the site.
      const keep = new Set(
        [nextHero.main, nextHero.inset, ...nextGallery].flatMap((x) => (x ? [x.key] : []))
      );
      const orphans = [prevHero.main, prevHero.inset, ...prevGallery]
        .flatMap((x) => (x && !keep.has(x.key) ? [{ provider: "r2" as const, path: x.key }] : []));
      if (orphans.length > 0) await removeObjects(SETTINGS_BUCKET, orphans).catch(() => {});

      // Show the change on the public home page right away (it is ISR-cached).
      revalidatePath("/");
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
