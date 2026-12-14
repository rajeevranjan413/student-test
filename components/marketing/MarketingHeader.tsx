"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Download, GraduationCap, Menu, Phone, Presentation, Sparkles, X } from "lucide-react";
import { NCMark } from "@/components/layout/NCLogo";
import { InstallTrigger } from "@/components/pwa/InstallApp";

const LINKS = [
  { href: "#programs", label: "Courses" },
  { href: "#gallery", label: "Gallery" },
  { href: "/leaderboard", label: "Results" },
  { href: "#contact", label: "Contact" },
];

/**
 * Header for the public marketing page (always light): a thin announcement strip,
 * then a sticky bar that gains a shadow once the page scrolls. Desktop shows the
 * section links + Call / Install app / Teacher login / Student login / Enroll; phones get install +
 * call buttons and a slide-down menu (with a full-width Install row). Install controls
 * hide once the app is installed (F11).
 */
export function MarketingHeader({ phone, tel }: { phone: string; tel: string }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Lock page scroll while the mobile menu is open.
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <>
      {/* Announcement strip */}
      <div className="bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-600 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-center gap-2 px-4 py-2 text-center text-xs font-medium sm:text-sm">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span>
            Admissions open for new batches ·{" "}
            <a href={tel} className="font-semibold underline decoration-white/50 underline-offset-2 hover:decoration-white">
              Call {phone}
            </a>
          </span>
        </div>
      </div>

      <header
        className={`sticky top-0 z-40 transition-all duration-300 ${
          scrolled || open
            ? "border-b border-slate-200/80 bg-white/95 shadow-[0_6px_24px_-12px_rgba(15,23,42,0.25)] backdrop-blur"
            : "border-b border-transparent bg-white/70 backdrop-blur"
        }`}
      >
        <div className={`mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 transition-all duration-300 sm:px-6 ${scrolled ? "py-2.5" : "py-4"}`}>
          <Link href="/" onClick={close} className="flex min-w-0 items-center gap-2.5">
            <NCMark className={`shrink-0 transition-all duration-300 ${scrolled ? "h-9 w-9" : "h-11 w-11"}`} />
            <span className="flex min-w-0 flex-col leading-none">
              <span className="text-[17px] font-extrabold tracking-tight text-slate-900 sm:text-lg">Neeraj</span>
              <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                Competitive Classes
              </span>
            </span>
          </Link>

          {/* Desktop links */}
          <nav className="hidden items-center gap-1 lg:flex">
            {LINKS.map((l) => (
              <a
                key={l.href}
                href={l.href}
                className="group relative rounded-full px-4 py-2 text-sm font-semibold text-slate-600 transition hover:text-blue-700"
              >
                {l.label}
                <span className="absolute inset-x-4 -bottom-0.5 h-0.5 origin-left scale-x-0 rounded-full bg-blue-600 transition-transform duration-300 group-hover:scale-x-100" />
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <a
              href={tel}
              aria-label={`Call ${phone}`}
              className="hidden items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-blue-700 xl:inline-flex"
            >
              <Phone className="h-4 w-4 text-blue-600" /> {phone}
            </a>
            <InstallTrigger
              render={({ onClick }) => (
                <button
                  type="button"
                  onClick={onClick}
                  aria-label="Install the app"
                  title="Install the app"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-700 transition hover:bg-blue-100 xl:w-auto xl:gap-1.5 xl:px-3.5 xl:text-sm xl:font-semibold"
                >
                  <Download className="h-[18px] w-[18px]" />
                  <span className="hidden xl:inline">Get app</span>
                </button>
              )}
            />
            <Link
              href="/login/teacher"
              className="hidden rounded-full px-3 py-2 text-sm font-semibold text-slate-600 transition hover:text-indigo-700 lg:inline-flex"
            >
              Teacher login
            </Link>
            <Link
              href="/login/student"
              className="hidden rounded-full px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:text-blue-700 hover:ring-blue-300 sm:inline-flex"
            >
              Student login
            </Link>
            <Link
              href="/signup"
              className="hidden items-center gap-1.5 rounded-full bg-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-md shadow-blue-600/25 transition hover:bg-blue-700 sm:inline-flex"
            >
              Enroll now <ArrowRight className="h-4 w-4" />
            </Link>

            {/* Phone controls */}
            <a
              href={tel}
              aria-label={`Call ${phone}`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-700 sm:hidden"
            >
              <Phone className="h-5 w-5" />
            </a>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-slate-800 ring-1 ring-slate-200 transition hover:bg-slate-100 lg:hidden"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile / tablet menu */}
        <div
          className={`overflow-hidden border-t border-slate-100 bg-white transition-[max-height,opacity] duration-300 lg:hidden ${
            open ? "max-h-[40rem] opacity-100" : "max-h-0 opacity-0"
          }`}
        >
          <nav className="mx-auto flex max-w-6xl flex-col px-4 pb-6 pt-2 sm:px-6">
            {LINKS.map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={close}
                className="flex items-center justify-between rounded-xl px-3 py-3.5 text-base font-semibold text-slate-800 hover:bg-slate-50"
              >
                {l.label}
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </a>
            ))}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Link
                href="/login/student"
                onClick={close}
                className="inline-flex items-center justify-center rounded-full px-4 py-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-200"
              >
                <GraduationCap className="mr-1.5 h-4 w-4 text-blue-600" /> Student login
              </Link>
              <Link
                href="/login/teacher"
                onClick={close}
                className="inline-flex items-center justify-center rounded-full px-4 py-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-200"
              >
                <Presentation className="mr-1.5 h-4 w-4 text-indigo-600" /> Teacher login
              </Link>
              <Link
                href="/signup"
                onClick={close}
                className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-full bg-blue-600 px-4 py-3 text-sm font-semibold text-white"
              >
                Enroll now <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <a
              href={tel}
              className="mt-3 inline-flex items-center justify-center gap-2 rounded-full bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-700"
            >
              <Phone className="h-4 w-4" /> Call {phone}
            </a>
            <InstallTrigger
              onDone={close}
              render={({ onClick }) => (
                <button
                  type="button"
                  onClick={onClick}
                  className="mt-3 flex items-center gap-3 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-3 text-left text-white shadow-md shadow-blue-600/20"
                >
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                    <Download className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold">Install the app</span>
                    <span className="block text-xs text-blue-100">Tests, homework &amp; alerts in one tap</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
              )}
            />
          </nav>
        </div>
      </header>
    </>
  );
}
