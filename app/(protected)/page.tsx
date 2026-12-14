import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  MapPin,
  Phone,
  Quote,
  ShieldCheck,
  Trophy,
  Users,
} from "lucide-react";
import { NCMark } from "@/components/layout/NCLogo";
import { MarketingHeader } from "@/components/marketing/MarketingHeader";
import { InstallAppSection } from "@/components/marketing/InstallAppSection";
import { getSiteGallery, getSiteHero } from "@/utils/settings";
import {
  DEFAULT_GALLERY,
  DEFAULT_HERO,
  PLACEHOLDER_PHOTO,
  isRemoved,
  toPhoto,
  type HeroSlot,
  type SitePhoto,
} from "@/utils/siteImages";

/**
 * Public marketing home page (`/`). Visitors only — signed-in users are sent to
 * their dashboard by the proxy. Always LIGHT: it uses explicit light colours (not
 * the theme tokens) so a visitor's dark-mode preference never changes the brochure.
 *
 * The hero and gallery photos are admin-editable at /admin/settings (F25); unset slots
 * fall back to the curated copies in `public/home/site/` (originals in `public/org/`).
 * The page is ISR-cached (`revalidate` below) and the settings save revalidates it.
 */

// Re-read the website photo settings at most every 5 minutes (saving them in admin
// also revalidates "/" immediately).
export const revalidate = 300;

/** Website photos from settings: unset → bundled defaults (also when the DB is
 *  unreachable, e.g. at build time), removed/empty → the placeholder (D47). */
async function loadSitePhotos(): Promise<{ main: SitePhoto; inset: SitePhoto; gallery: SitePhoto[] }> {
  const slot = (s: HeroSlot, fallback: SitePhoto) =>
    s === null ? fallback : isRemoved(s) ? PLACEHOLDER_PHOTO : toPhoto(s);
  try {
    const [hero, gallery] = await Promise.all([getSiteHero(), getSiteGallery()]);
    return {
      main: slot(hero.main, DEFAULT_HERO.main),
      inset: slot(hero.inset, DEFAULT_HERO.inset),
      gallery: !gallery.custom
        ? DEFAULT_GALLERY
        : gallery.items.length > 0
          ? gallery.items.map(toPhoto)
          : [PLACEHOLDER_PHOTO],
    };
  } catch {
    return { main: DEFAULT_HERO.main, inset: DEFAULT_HERO.inset, gallery: DEFAULT_GALLERY };
  }
}

const CENTER_NAME = "Neeraj Competitive Classes";
const CENTER_MOTTO = "No game · No fame · Only aim";
const CENTER_PHONE = "+91 78705 79213";
const CENTER_TEL = "tel:+917870579213";
const CENTER_ADDRESS = "Near Sanichar Bazar, Ambedkar Nagar, Nabinagar, Bihar";
const MAPS_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
  `${CENTER_NAME}, ${CENTER_ADDRESS}`
)}`;

const EXAMS = ["Railway", "SSC GD", "Bank", "BSSC", "Bihar Police", "Daroga (SI)", "Defence", "UP / Jharkhand Police"];

const FEATURES = [
  { icon: Users, title: "Faculty of Patna", body: "Learn directly from Neeraj Sir and an experienced team of mentors." },
  { icon: ClipboardCheck, title: "Weekly tests", body: "Exam-pattern mock tests with instant scores and answer review." },
  { icon: Trophy, title: "Live leaderboard", body: "See where you stand after every test — friendly competition keeps you going." },
  { icon: CalendarClock, title: "Fixed batch timings", body: "Morning and evening batches that fit around school, college and work." },
];

const PROGRAMS = [
  { icon: BookOpen, title: "Foundation", body: "Concepts from the basics — the strongest start for Railway, SSC and Police exams." },
  { icon: ClipboardCheck, title: "SSC GD · Railway Group-D", body: "Full-length timed mocks, speed practice and doubt clearing every week." },
  { icon: ShieldCheck, title: "Bihar Police · Daroga · Defence", body: "Focused, high-yield preparation with regular tests and personal guidance." },
];

const btnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-full bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-700";
const btnGhost =
  "inline-flex items-center justify-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 transition hover:border-blue-600 hover:text-blue-700";

function SectionTitle({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600">{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">{title}</h2>
      {body && <p className="mt-3 text-slate-600">{body}</p>}
    </div>
  );
}

export default async function HomePage() {
  const { main, inset, gallery } = await loadSitePhotos();
  return (
    <main className="min-h-dvh bg-white text-slate-900" style={{ colorScheme: "light" }}>
      <MarketingHeader phone={CENTER_PHONE} tel={CENTER_TEL} />

      {/* ── Hero ───────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-gradient-to-b from-blue-50 via-white to-white">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-blue-200/40 blur-3xl" />
        <div className="pointer-events-none absolute -left-24 top-1/2 h-80 w-80 rounded-full bg-amber-100/60 blur-3xl" />

        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-12 sm:px-6 lg:grid-cols-2 lg:pb-24 lg:pt-20">
          <div>
            <h1 className=" text-4xl font-extrabold leading-[1.1] tracking-tight text-slate-900 sm:text-5xl lg:text-6xl">
              Your government job starts{" "}
              <span className="bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent">right here.</span>
            </h1>
            <p className="mt-3 text-sm font-bold uppercase tracking-[0.18em] text-amber-600">{CENTER_MOTTO}</p>
            <p className="mt-5 max-w-xl text-lg text-slate-600">
              Coaching for Railway, SSC, Bank and Police exams by Neeraj Sir (Faculty of Patna) —
              with weekly mock tests and a live leaderboard to track your progress.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/signup" className={btnPrimary}>
                Enroll now <ArrowRight className="h-4 w-4" />
              </Link>
              <a href={CENTER_TEL} className={btnGhost}>
                <Phone className="h-4 w-4" /> Call {CENTER_PHONE}
              </a>
            </div>
            <ul className="mt-8 grid max-w-md grid-cols-2 gap-x-6 gap-y-2 text-sm text-slate-600">
              {["Experienced faculty", "Weekly mock tests", "Doubt-clearing sessions", "Real selections every year"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" /> {t}
                </li>
              ))}
            </ul>
          </div>

          {/* Photo collage */}
          <div className="relative mx-auto w-full max-w-lg lg:max-w-none">
            <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] shadow-2xl shadow-blue-900/20 ring-1 ring-black/5">
              <Image
                src={main.src}
                alt={main.alt}
                fill
                priority
                unoptimized={main.custom}
                sizes="(min-width: 1024px) 560px, 100vw"
                className="object-cover"
              />
            </div>
            <div className="absolute -bottom-8 -left-4 w-40 overflow-hidden rounded-2xl border-4 border-white shadow-xl sm:-left-8 sm:w-52">
              <div className="relative aspect-[16/10]">
                <Image src={inset.src} alt={inset.alt} fill unoptimized={inset.custom} sizes="208px" className="object-cover" />
              </div>
            </div>
            <div className="absolute -right-3 -top-6 rounded-2xl bg-white px-4 py-3 shadow-xl ring-1 ring-black/5 sm:-right-6">
              <p className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                <Trophy className="h-4 w-4 text-amber-500" /> Police · Army · SSC
              </p>
              <p className="text-xs text-slate-500">Selections every year</p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Exams strip ────────────────────────────────────────────────────── */}
      <section className="border-y border-slate-100 bg-slate-50">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-2 px-4 py-6 sm:px-6">
          <span className="mr-2 text-xs font-bold uppercase tracking-[0.18em] text-slate-500">We prepare you for</span>
          {EXAMS.map((e) => (
            <span key={e} className="rounded-full bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-slate-200">
              {e}
            </span>
          ))}
        </div>
      </section>

      {/* ── Why us ─────────────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <SectionTitle eyebrow="Why choose us" title="Everything you need to get selected" />
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-3xl bg-slate-50 p-6 ring-1 ring-slate-100 transition hover:-translate-y-1 hover:bg-white hover:shadow-xl hover:shadow-slate-200/70">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-md shadow-blue-600/30">
                <f.icon className="h-6 w-6" />
              </span>
              <h3 className="mt-5 text-lg font-bold text-slate-900">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Meet Neeraj Sir ────────────────────────────────────────────────── */}
      <section className="bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[2fr_3fr]">
          <div className="relative mx-auto aspect-[4/5] w-full max-w-sm overflow-hidden rounded-[2rem] ring-4 ring-white/10">
            <Image
              src="/home/site/neeraj-sir.jpg"
              alt="Neeraj Sir at Neeraj Competitive Classes"
              fill
              sizes="(min-width: 1024px) 384px, 90vw"
              className="object-cover object-bottom"
            />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">Meet your mentor</p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Neeraj Sir · Faculty of Patna</h2>
            <Quote className="mt-6 h-8 w-8 text-amber-300" />
            <p className="mt-2 text-xl font-medium leading-relaxed text-blue-50">
              Hard work with the right guidance always pays off. We prepare every student
              like they are the next selection — because they are.
            </p>
            <div className="mt-8 grid max-w-md grid-cols-3 gap-4 text-center">
              {[
                ["Police", "& Defence"],
                ["Railway", "& SSC"],
                ["Bank", "& BSSC"],
              ].map(([a, b]) => (
                <div key={a} className="rounded-2xl bg-white/10 px-2 py-4 ring-1 ring-white/10">
                  <p className="text-lg font-extrabold">{a}</p>
                  <p className="text-xs text-blue-200">{b}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Results poster ─────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            <SectionTitle eyebrow="Our results" title="Real students. Real selections." />
            <p className="mt-4 text-center text-slate-600 lg:text-left">
              Every year our students join Bihar Police, the Army, SSC and more. Their photos
              hang on our wall — yours could be next.
            </p>
            <div className="mt-6 flex justify-center lg:justify-start">
              <Link href="/leaderboard" className={btnGhost}>
                <Trophy className="h-4 w-4" /> See this week&apos;s leaderboard
              </Link>
            </div>
          </div>
          <div className="relative overflow-hidden rounded-[2rem] shadow-2xl shadow-slate-300 ring-1 ring-black/5">
            <Image
              src="/home/site/selections-poster.jpg"
              alt="Poster of students selected from Neeraj Competitive Classes"
              width={960}
              height={722}
              sizes="(min-width: 1024px) 560px, 100vw"
              className="h-auto w-full"
            />
          </div>
        </div>
      </section>

      {/* ── Programs ───────────────────────────────────────────────────────── */}
      <section id="programs" className="scroll-mt-20 bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionTitle eyebrow="Courses" title="Pick your batch" body="Join the track that matches your goal." />
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {PROGRAMS.map((p) => (
              <div key={p.title} className="flex flex-col rounded-3xl bg-white p-7 shadow-sm ring-1 ring-slate-100">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
                  <p.icon className="h-6 w-6" />
                </span>
                <h3 className="mt-5 text-xl font-bold text-slate-900">{p.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{p.body}</p>
                <Link href="/signup" className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:gap-2.5 transition-all">
                  Join this batch <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Gallery ────────────────────────────────────────────────────────── */}
      <section id="gallery" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
        <SectionTitle eyebrow="Gallery" title="Life at the center" body="Classes, celebrations and proud moments." />
        <div className="mt-12 columns-2 gap-4 md:columns-3 [&>*]:mb-4">
          {gallery.map((g) => (
            <div key={g.src} className="group overflow-hidden rounded-2xl ring-1 ring-black/5 break-inside-avoid">
              <Image
                src={g.src}
                alt={g.alt}
                width={g.w}
                height={g.h}
                unoptimized={g.custom}
                sizes="(min-width: 768px) 360px, 50vw"
                className="h-auto w-full transition duration-500 group-hover:scale-105"
              />
            </div>
          ))}
        </div>
      </section>

      {/* ── Get the app (F11) ── */}
      <InstallAppSection />

      {/* ── Closing CTA ────────────────────────────────────────────────────── */}
      <section className="px-4 pb-20 sm:px-6">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem]">
          <Image src="/home/site/group-banner.jpg" alt="" fill sizes="100vw" className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-r from-blue-950/90 via-blue-900/80 to-indigo-900/60" />
          <div className="relative px-6 py-14 text-center text-white sm:px-12 sm:py-20">
            <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Start your preparation today</h2>
            <p className="mx-auto mt-3 max-w-xl text-blue-100">
              Register online in two minutes — we&apos;ll confirm your admission and add you to your batch.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/signup" className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-blue-800 shadow-lg transition hover:bg-blue-50">
                Enroll now <ArrowRight className="h-4 w-4" />
              </Link>
              <a href={CENTER_TEL} className="inline-flex items-center justify-center gap-2 rounded-full border border-white/40 px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10">
                <Phone className="h-4 w-4" /> Call us
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ── Footer ─────────────────────────────────────────────────────────── */}
      <footer id="contact" className="scroll-mt-20 border-t border-slate-200 bg-slate-50">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
          <div>
            <div className="flex items-center gap-2.5">
              <NCMark className="h-9 w-9" />
              <span className="font-extrabold text-slate-900">{CENTER_NAME}</span>
            </div>
            <p className="mt-3 max-w-xs text-sm text-slate-600">
              Competitive-exam coaching run by Neeraj Sir (Faculty of Patna). {CENTER_MOTTO}.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Visit or call</h3>
            <ul className="mt-3 space-y-3 text-sm text-slate-600">
              <li>
                <a href={CENTER_TEL} className="flex items-center gap-2 hover:text-blue-700">
                  <Phone className="h-4 w-4 text-blue-600" /> {CENTER_PHONE}
                </a>
              </li>
              <li>
                <a href={MAPS_URL} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 hover:text-blue-700">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" /> {CENTER_ADDRESS}
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Quick links</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li><Link href="/signup" className="hover:text-blue-700">Enroll / Register</Link></li>
              <li><Link href="/login/student" className="hover:text-blue-700">Student login</Link></li>
              <li><Link href="/leaderboard" className="hover:text-blue-700">Leaderboard</Link></li>
              <li><a href="#app" className="hover:text-blue-700">Get the app</a></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-200 py-5 text-center text-xs text-slate-500">
          © {new Date().getFullYear()} {CENTER_NAME}. All rights reserved. ·{" "}
          <Link href="/login/teacher" className="hover:text-slate-700">Staff</Link>
        </div>
      </footer>
    </main>
  );
}
