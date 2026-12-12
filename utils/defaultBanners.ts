// Bundled student-home banner slides (F12 / F17 / F20) — shown until the admin
// configures custom banners at /admin/settings, and as the offline fallback. Shared by
// GET /api/student/banners and the student home so the two can never drift.
//
// Each slide is art-directed: `url` is a 1600×560 (1200:420) crop for wide screens and
// `mobileUrl` a 16:9 crop for phones, both centred on the people in the photo. Source
// photos live in public/home/ and public/home/site/; crops are in public/home/banners/
// (see public/home/README.md to regenerate or swap one).

export type BannerSlide = { url: string; alt: string; mobileUrl?: string };

const slide = (name: string, alt: string): BannerSlide => ({
  url: `/home/banners/${name}-wide.jpg`,
  mobileUrl: `/home/banners/${name}-phone.jpg`,
  alt,
});

export const DEFAULT_BANNERS: BannerSlide[] = [
  slide("toppers", "Our toppers, felicitated for their selections"),
  slide("stage", "Selected students on stage at Neeraj Competitive Classes"),
  slide("police", "Honoured by Bihar Police officers"),
  slide("classroom", "Classes in session — no game, no fame, only aim"),
  slide("celebration", "Results day celebrations"),
  slide("teachers-day", "Teacher's Day with Neeraj Sir and the team"),
];
