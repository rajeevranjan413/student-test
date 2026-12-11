"use client";

import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Eye, EyeOff, Info, Loader2 } from "lucide-react";
import { NCMark } from "@/components/layout/NCLogo";

/**
 * Shared, mobile-first UI for the sign-in / registration screens. Always light, to
 * match the marketing site. Phones: a photo header band with the brand + title and a
 * white rounded sheet holding the form. Desktop (lg+): a split screen — photo panel
 * on the left, form on the right.
 */
export function AuthShell({
  title,
  subtitle,
  back = { href: "/", label: "Home" },
  photo = "/home/site/classroom-full.jpg",
  children,
}: {
  title: string;
  subtitle?: string;
  back?: { href: string; label: string } | null;
  photo?: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-dvh bg-white text-slate-900 lg:grid lg:grid-cols-2" style={{ colorScheme: "light" }}>
      {/* Photo panel: header band on phones, left half on desktop */}
      <section className="relative isolate overflow-hidden lg:sticky lg:top-0 lg:h-dvh">
        <Image src={photo} alt="" fill priority sizes="(min-width: 1024px) 50vw, 100vw" className="-z-10 object-cover" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-blue-950/80 via-blue-900/75 to-indigo-950/90 lg:bg-gradient-to-br" />

        <div className="flex flex-col px-5 pb-12 pt-[max(1rem,env(safe-area-inset-top))] text-white sm:px-8 lg:h-full lg:justify-between lg:p-12">
          <div className="flex items-center justify-between gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <NCMark className="h-10 w-10" />
              <span className="flex flex-col leading-none">
                <span className="text-[17px] font-extrabold tracking-tight">Neeraj</span>
                <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-blue-200">
                  Competitive Classes
                </span>
              </span>
            </Link>
            {back && (
              <Link
                href={back.href}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold ring-1 ring-white/20 backdrop-blur transition hover:bg-white/20"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> {back.label}
              </Link>
            )}
          </div>

          <div className="mt-8 lg:mt-0">
            <h1 className="text-[28px] font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-5xl">{title}</h1>
            {subtitle && <p className="mt-2 max-w-md text-[15px] text-blue-100 lg:text-lg">{subtitle}</p>}
          </div>

          <p className="hidden text-sm font-bold uppercase tracking-[0.18em] text-amber-300 lg:block">
            No game · No fame · Only aim
          </p>
        </div>
      </section>

      {/* Form sheet */}
      <section className="relative -mt-6 rounded-t-[1.75rem] bg-white px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-7 shadow-[0_-12px_32px_-16px_rgba(15,23,42,0.35)] sm:px-8 lg:mt-0 lg:flex lg:items-center lg:justify-center lg:rounded-none lg:shadow-none">
        <div className="mx-auto w-full max-w-md">{children}</div>
      </section>
    </main>
  );
}

const inputBase =
  "h-12 w-full rounded-xl border border-slate-300 bg-white pl-11 pr-4 text-base text-slate-900 placeholder:text-slate-400 transition focus:border-blue-600 focus:outline-none focus:ring-4 focus:ring-blue-600/15";

/** Labelled input with a leading icon. 16px text so iOS never zooms on focus. */
export function Field({
  label,
  icon,
  hint,
  ...props
}: { label: string; icon: ReactNode; hint?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}</span>
      <span className="relative block">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 [&>svg]:h-5 [&>svg]:w-5">
          {icon}
        </span>
        <input {...props} className={inputBase} />
      </span>
      {hint && <span className="mt-1.5 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

/** Password input with a show/hide toggle. */
export function PasswordField({
  label,
  icon,
  hint,
  ...props
}: { label: string; icon: ReactNode; hint?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}</span>
      <span className="relative block">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 [&>svg]:h-5 [&>svg]:w-5">
          {icon}
        </span>
        <input {...props} type={show ? "text" : "password"} className={`${inputBase} pr-12`} />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "Hide password" : "Show password"}
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
        >
          {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </span>
      {hint && <span className="mt-1.5 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function SubmitButton({
  loading,
  disabled,
  children,
}: {
  loading?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="submit"
      disabled={loading || disabled}
      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-base font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : children}
    </button>
  );
}

export function Notice({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  const error = tone === "error";
  return (
    <div
      role={error ? "alert" : "status"}
      className={`mb-5 flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-sm ${
        error ? "bg-red-50 text-red-700 ring-1 ring-red-200" : "bg-blue-50 text-blue-800 ring-1 ring-blue-200"
      }`}
    >
      {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <Info className="mt-0.5 h-4 w-4 shrink-0" />}
      <span>{children}</span>
    </div>
  );
}
