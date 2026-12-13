import { getSiteGallery, getSiteHero } from "@/utils/settings";
import { SITE_FILE_RE, SITE_IMAGE_PREFIX } from "@/utils/siteImages";
import { readObject } from "@/utils/storage";

/**
 * GET /api/public/site-images/[file] — stream a website photo (home hero / gallery,
 * F25 / D45) from the private R2 bucket. Public, read-only, and narrow:
 *   - the name must be a `<uuid>.<ext>` under `settings/site/` (no traversal);
 *   - the key must be CURRENTLY referenced by the hero or gallery setting, so nothing
 *     else in the bucket (notes, homework, removed photos) is reachable here.
 * Keys are unique per upload, so the response is cached for a year as immutable.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!SITE_FILE_RE.test(file)) return new Response("Not found", { status: 404 });
  const key = `${SITE_IMAGE_PREFIX}${file}`;

  try {
    const [hero, gallery] = await Promise.all([getSiteHero(), getSiteGallery()]);
    const referenced =
      hero.main?.key === key || hero.inset?.key === key || gallery.some((g) => g.key === key);
    if (!referenced) return new Response("Not found", { status: 404 });

    const obj = await readObject({ provider: "r2", path: key });
    if (!obj) return new Response("Not found", { status: 404 });

    const headers = new Headers({
      "Content-Type": obj.contentType?.startsWith("image/") ? obj.contentType : "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    });
    if (obj.size) headers.set("Content-Length", String(obj.size));
    return new Response(obj.body, { headers });
  } catch {
    return new Response("Unavailable", { status: 503 });
  }
}
