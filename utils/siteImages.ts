// Website photos (F25) — client-safe shapes, URLs and bundled defaults, shared by the
// public home page, the admin settings screen and the server settings helpers.

/** Key prefix (under the settings bucket) for website photos. */
export const SITE_IMAGE_PREFIX = "settings/site/";

/** One website photo: an R2 key (custom) or a bundled `/home/site/*` path (default). */
export type SiteImage = { key: string; alt: string; w: number; h: number };

/** A photo ready to render: a URL plus size + alt, and whether it's a custom upload. */
export type SitePhoto = { src: string; alt: string; w: number; h: number; custom: boolean };

/** `<uuid>.<ext>` — the only file names the public image route will serve. */
export const SITE_FILE_RE = /^[0-9a-f-]{36}\.(jpe?g|png|webp)$/i;

/** Public URL for a stored website photo key. */
export function siteImageUrl(key: string): string {
  return `/api/public/site-images/${encodeURIComponent(key.slice(SITE_IMAGE_PREFIX.length))}`;
}

const local = (src: string, w: number, h: number, alt: string): SitePhoto => ({
  src,
  w,
  h,
  alt,
  custom: false,
});

/** Bundled hero photos (public/home/site), used when a slot isn't customised. */
export const DEFAULT_HERO: { main: SitePhoto; inset: SitePhoto } = {
  main: local(
    "/home/site/toppers-garland.jpg",
    1040,
    780,
    "Selected students honoured with garlands at Neeraj Competitive Classes"
  ),
  inset: local("/home/site/police-honour.jpg", 1280, 720, "A police officer honouring a student"),
};

/** Bundled gallery, used when the admin hasn't configured one. */
export const DEFAULT_GALLERY: SitePhoto[] = [
  local("/home/site/classroom-full.jpg", 1600, 1200, "A full classroom during a lecture"),
  local("/home/site/officer-felicitation.jpg", 540, 1204, "A police officer felicitating a selected student"),
  local("/home/site/celebration.jpg", 1600, 1200, "Students celebrating their results"),
  local("/home/site/toppers-gift.jpg", 1200, 1600, "Toppers honoured with garlands and gifts"),
  local("/home/site/stage-group.jpg", 1600, 1200, "Selected students with the faculty on stage"),
  local("/home/site/classroom-hall.jpg", 1600, 1200, "Students attending class in the main hall"),
  local("/home/site/felicitation-day.jpg", 1280, 960, "Felicitation day at the center"),
  local("/home/site/award.jpg", 1200, 1600, "Neeraj Sir presenting an award to a student"),
];

/**
 * Allowlist of bundled photos that may be stored as a `SiteImage.key` (D47), so the
 * defaults can be removed/reordered like uploads. Keyed by path → its true size.
 */
export const BUNDLED_PHOTOS: ReadonlyMap<string, SitePhoto> = new Map(
  [DEFAULT_HERO.main, DEFAULT_HERO.inset, ...DEFAULT_GALLERY].map((p) => [p.src, p])
);

export const isBundledKey = (key: string) => BUNDLED_PHOTOS.has(key);

/** A stored photo → something renderable (bundled paths stay optimisable). */
export const toPhoto = (img: SiteImage): SitePhoto =>
  isBundledKey(img.key)
    ? { src: img.key, alt: img.alt, w: img.w, h: img.h, custom: false }
    : { src: siteImageUrl(img.key), alt: img.alt, w: img.w, h: img.h, custom: true };

/** A bundled photo as a stored entry (the editor lists defaults this way). */
export const bundledAsImage = (p: SitePhoto): SiteImage => ({ key: p.src, alt: p.alt, w: p.w, h: p.h });

/** Shown wherever no photo is set (removed hero slot, emptied gallery). SVG → unoptimized. */
export const PLACEHOLDER_PHOTO: SitePhoto = {
  src: "/home/placeholder.svg",
  w: 1600,
  h: 1200,
  alt: "Photos coming soon",
  custom: true,
};

/** A hero slot as stored: default (null), removed, or a photo. */
export type HeroSlot = SiteImage | null | { removed: true };
export const isRemoved = (s: HeroSlot): s is { removed: true } =>
  !!s && typeof s === "object" && "removed" in s && s.removed === true;

/**
 * Browser-only: shrink a picked photo to ≤ `max` px on its longest side as a JPEG, and
 * report its final size. Keeps the public page fast whatever the admin uploads.
 */
export async function resizeForWeb(
  file: File,
  max = 2000,
  quality = 0.85
): Promise<{ file: File; w: number; h: number }> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`"${file.name}" could not be read as an image.`));
      el.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image processing isn't supported in this browser.");
    ctx.fillStyle = "#fff"; // flatten transparency for JPEG
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
    if (!blob) throw new Error(`"${file.name}" could not be processed.`);
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return { file: new File([blob], name, { type: "image/jpeg" }), w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}
