"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Mail, Lock, Loader2, ArrowLeft, GraduationCap, Presentation, Clock, ShieldOff } from "lucide-react";

type Role = "student" | "teacher";

const ROLE_ICON = { student: GraduationCap, teacher: Presentation } as const;

/** Why a correct password still didn't sign the student in (D39). */
type AccountState = { kind: "pending" | "deactivated"; name: string | null };

/**
 * Single-purpose sign-in form. The role is fixed by which page renders it
 * (`/login/student` vs `/login/teacher`) — there is no in-form toggle. That page
 * role is posted as `expectedRole` and the server enforces it: a student's
 * credentials are rejected on the teacher door and vice-versa (403). On success
 * the server still returns the actual role, which we use to pick the dashboard.
 */
export function LoginForm({
  role,
  title,
  subtitle,
  showRegister = false,
}: {
  role: Role;
  title: string;
  subtitle: string;
  showRegister?: boolean;
}) {
  const router = useRouter();
  const Icon = ROLE_ICON[role];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [accountState, setAccountState] = useState<AccountState | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, expectedRole: role }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data.accountState === "pending" || data.accountState === "deactivated") {
          setAccountState({ kind: data.accountState, name: data.name ?? null });
          return;
        }
        throw new Error(data.error || "Failed to login");
      }

      // The server has already confirmed the role matches this door; use the
      // returned role to pick the destination dashboard.
      const destination = data.role === "teacher" ? "/admin" : "/student";
      router.push(destination);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to login");
    } finally {
      setLoading(false);
    }
  };

  if (accountState)
    return (
      <AccountStateScreen
        state={accountState}
        onBack={() => {
          setAccountState(null);
          setPassword("");
        }}
      />
    );

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-start sm:justify-center px-4 py-6 sm:p-6 bg-gray-50 dark:bg-[#09090b] transition-colors duration-300">
      <div className="w-full max-w-md bg-background rounded-2xl border border-gray-200 dark:border-gray-800 shadow-sm p-5 sm:p-8">
        <Link href="/login" className="inline-flex items-center text-sm text-gray-500 hover:text-primary mb-6 transition-colors">
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back
        </Link>

        <div className="text-center mb-6 sm:mb-8">
          <div className="mx-auto h-12 w-12 bg-primary/10 text-primary rounded-full flex items-center justify-center mb-4">
            <Icon className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">{title}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">{subtitle}</p>
        </div>

        {error && (
          <div className="mb-6 p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-sm rounded-lg border border-red-200 dark:border-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1.5">Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-base sm:text-sm bg-transparent border border-gray-300 dark:border-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-foreground"
                placeholder="Enter your email"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-1.5">Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-base sm:text-sm bg-transparent border border-gray-300 dark:border-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-foreground"
                placeholder="Enter your password"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center py-3 sm:py-2.5 px-4 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg font-medium transition-colors disabled:opacity-70"
          >
            {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Sign In"}
          </button>
        </form>

        {showRegister && (
          <p className="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">
            Don&apos;t have an account?{" "}
            <Link href="/signup" className="font-medium text-primary hover:underline">
              Register here
            </Link>
          </p>
        )}

        {role === "teacher" && (
          <p className="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">
            Not a teacher?{" "}
            <Link href="/login/student" className="font-medium text-primary hover:underline">
              Student login
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

/** Full-card screens for a pending request vs a deactivated account (D39). */
function AccountStateScreen({ state, onBack }: { state: AccountState; onBack: () => void }) {
  const pending = state.kind === "pending";
  const first = state.name?.split(" ")[0];
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-start sm:justify-center px-4 py-6 sm:p-6 bg-gray-50 dark:bg-[#09090b] transition-colors duration-300">
      <div
        className={`w-full max-w-md bg-background rounded-2xl border shadow-sm p-5 sm:p-8 text-center ${
          pending ? "border-amber-200 dark:border-amber-900/60" : "border-red-200 dark:border-red-900/60"
        }`}
      >
        <div
          className={`mx-auto h-14 w-14 rounded-full flex items-center justify-center mb-4 ${
            pending
              ? "bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400"
              : "bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400"
          }`}
        >
          {pending ? <Clock className="h-7 w-7" /> : <ShieldOff className="h-7 w-7" />}
        </div>
        <span
          className={`inline-block rounded-full px-3 py-1 text-xs font-semibold mb-3 ${
            pending
              ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
              : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"
          }`}
        >
          {pending ? "Account request pending" : "Account deactivated"}
        </span>
        <h1 className="text-2xl font-bold text-foreground">
          {pending ? `Almost there${first ? `, ${first}` : ""}!` : "Access paused"}
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-3">
          {pending
            ? "Your email is verified and your registration request is with the center. You can sign in as soon as the admin reviews and approves your details."
            : "Your student account has been deactivated by the center. Please contact the center office to have it reactivated."}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-6 inline-flex w-full items-center justify-center py-3 sm:py-2.5 px-4 border border-gray-300 dark:border-gray-700 text-foreground hover:bg-gray-50 dark:hover:bg-gray-800/50 rounded-lg font-medium transition-colors"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to sign in
        </button>
      </div>
    </div>
  );
}
