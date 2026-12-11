import Link from "next/link";
import { ChevronRight, GraduationCap, Presentation, UserPlus } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthUI";

/**
 * Login chooser ("Welcome back"). Each role has its own sign-in page
 * (`/login/student`, `/login/teacher`); this screen routes to the right one.
 */
export default function LoginChooserPage() {
  return (
    <AuthShell title="Welcome back 👋" subtitle="Sign in to continue your preparation.">
      <p className="mb-4 text-sm font-semibold text-slate-500">Who&apos;s signing in?</p>

      <div className="space-y-3">
        <Link
          href="/login/student"
          className="group flex items-center gap-4 rounded-2xl border-2 border-slate-200 bg-white p-4 transition hover:border-blue-600 hover:bg-blue-50/50 active:scale-[0.99]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md shadow-blue-600/25">
            <GraduationCap className="h-6 w-6" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold text-slate-900">I&apos;m a student</span>
            <span className="block text-sm text-slate-500">Tests, homework, notes and your rank</span>
          </span>
          <ChevronRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-blue-600" />
        </Link>

        <Link
          href="/login/teacher"
          className="group flex items-center gap-4 rounded-2xl border-2 border-slate-200 bg-white p-4 transition hover:border-indigo-600 hover:bg-indigo-50/50 active:scale-[0.99]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-600/25">
            <Presentation className="h-6 w-6" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold text-slate-900">I&apos;m a teacher</span>
            <span className="block text-sm text-slate-500">Batches, tests, students and results</span>
          </span>
          <ChevronRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-600" />
        </Link>
      </div>

      <div className="mt-8 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
        <p className="text-sm font-semibold text-slate-800">New here?</p>
        <p className="mt-0.5 text-sm text-slate-500">Request a student account — it takes two minutes.</p>
        <Link
          href="/signup"
          className="mt-3 flex h-11 items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-blue-700 ring-1 ring-blue-200 transition hover:bg-blue-50"
        >
          <UserPlus className="h-4 w-4" /> Register as a student
        </Link>
      </div>
    </AuthShell>
  );
}
