// GET /api/student/banners — the slides for the student home carousel (F12/F17).
//
// Any authenticated user. Reads the `student_banners` setting server-side and returns
// ONLY short-lived signed image URLs — never the raw settings document (which also
// holds the registration code). When the admin has
// not configured any banners the response is the bundled public/home/* defaults, so
// the student home looks the same until the admin customizes it.

import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/utils/auth";
import { SETTINGS_BUCKET, getBannerItems } from "@/utils/settings";
import { signedUrl } from "@/utils/storage";
import { DEFAULT_BANNERS } from "@/utils/defaultBanners";

export async function GET() {
  try {
    await requireUser();
    const items = await getBannerItems();

    if (items.length === 0) {
      return NextResponse.json({ banners: DEFAULT_BANNERS, source: "default" });
    }

    // Sign each configured slide; drop any whose object has gone missing.
    const signed = await Promise.all(
      items.map(async (b) => {
        try {
          const sign = (path: string) =>
            signedUrl({ provider: "r2", path }, { bucket: SETTINGS_BUCKET, mode: "view", fileName: "banner" });
          const url = await sign(b.key);
          // Optional 16:9 phone crop (D48); the slider serves it via <picture>.
          const mobileUrl = b.mobileKey ? await sign(b.mobileKey).catch(() => undefined) : undefined;
          return { url, alt: b.alt, ...(mobileUrl ? { mobileUrl } : {}) };
        } catch {
          return null;
        }
      })
    );
    const banners = signed.filter(
      (b): b is { url: string; alt: string; mobileUrl?: string } => b !== null
    );

    // If every configured object failed to sign, fall back to the bundled set.
    if (banners.length === 0) {
      return NextResponse.json({ banners: DEFAULT_BANNERS, source: "default" });
    }

    return NextResponse.json({ banners, source: "custom" });
  } catch (error) {
    if (error instanceof AuthError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
