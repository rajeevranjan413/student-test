# Home page images

Real Neeraj Competitive Classes photos used by the public landing page (`/`) and
the student home banner slider (F12, `/student`). Curated, web-named copies of the
originals in `../org/`. Each slot has a branded gradient fallback, so the page
always looks finished even if a file is missing.

| File               | Where it shows                                   |
|--------------------|--------------------------------------------------|
| `hero.jpg`         | (unused — superseded by `banners/`)              |
| `classroom.jpg`    | Landing gallery — class in session               |
| `banner.jpg`       | Landing gallery (large) + student slide          |
| `toppers.jpg`      | Landing gallery — toppers + student slide        |
| `felicitation.jpg` | Student banner slider                            |
| `teachers-day.jpg` | Student banner slider                            |
| `award.jpg`        | Student banner slider                            |

To swap a photo: replace the file (keep the name), or edit the `BANNERS` array in
`app/(protected)/student/page.tsx` / the `GalleryTile` src in
`app/(protected)/page.tsx`. Prefer landscape JPG/WebP optimized for web; slider
images look best around 1200×420 or wider.

## Marketing page photos (`site/`)

`public/home/site/*.jpg` are web-sized (≤1600 px, JPEG q78) copies of the best
originals in `../org/`, used by the light-only marketing page (`app/(protected)/page.tsx`,
via `next/image`, so Next serves resized versions automatically). Replace a file
(keep its name) to swap a photo; update its width/height in the `GALLERY` list if the
shape changes.

## Student home banner slides (`banners/`)

The default slides on the student home (`/student`) are **art-directed crops** listed in
`utils/defaultBanners.ts` (shared by the page and `GET /api/student/banners`). Each slide
has two files, both centred on the people in the photo:

| Slide          | Source photo                  | Wide (`*-wide.jpg`, 1200:420) | Phone (`*-phone.jpg`, 16:9) |
|----------------|-------------------------------|-------------------------------|-----------------------------|
| `toppers`      | `site/toppers-garland.jpg`    | 1040 × 364                    | 1040 × 585                  |
| `stage`        | `site/stage-group.jpg`        | 1600 × 560                    | 1280 × 720                  |
| `police`       | `site/police-honour.jpg`      | 1280 × 448                    | 1280 × 720                  |
| `classroom`    | `site/classroom-hall.jpg`     | 1600 × 560                    | 1280 × 720                  |
| `celebration`  | `site/celebration.jpg`        | 1600 × 560                    | 1280 × 720                  |
| `teachers-day` | `teachers-day.jpg`            | 1280 × 448                    | 1280 × 720                  |

Crops are never upscaled (a small source gives a smaller, still-sharp file). Phones load
the 16:9 file via `<picture>`; wider screens the 1200:420 one. To swap a slide, export
both shapes (JPEG ~q80) with the subject centred and keep the names, or edit the list.
Slides uploaded by the admin in Settings use one image for both shapes, centre-cropped.

The older single-shape files in this folder (`hero.jpg`, `toppers.jpg`, `banner.jpg`,
`felicitation.jpg`, `award.jpg`, `classroom.jpg`) are no longer used by the slider.

