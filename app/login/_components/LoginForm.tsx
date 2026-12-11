"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Clock, Lock, Mail, Phone, ShieldOff } from "lucide-react";
import { AuthShell, Field, Notice, PasswordField, SubmitButton } from "@/components/auth/AuthUI";

type Role = "student" | "teacher";

/** Why a correct password still didn't sign the student in (D39). */
type AccountState = { kind: "pending" | "deactivated"; name: string | null };

const CENTER_TEL = "tel:+917870579213";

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
      router.push(data.role === "teacher" ? "/admin" : "/student");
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
    <AuthShell
      title={title}
      subtitle={subtitle}
      back={{ href: "/login", label: "Back" }}
      photo={role === "teacher" ? "/home/site/stage-group.jpg" : "/home/site/classroom-full.jpg"}
    >
      {error && <Notice tone="error">{error}</Notice>}

      <form onSubmit={handleLogin} className="space-y-4">
        <Field
          label="Email"
          icon={<Mail />}
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
        <PasswordField
          label="Password"
          icon={<Lock />}
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Your password"
        />

        {role === "student" && (
          <p className="text-right text-sm">
            <a href={CENTER_TEL} className="font-medium text-slate-500 hover:text-blue-700">
              Forgot password? Call the center
            </a>
          </p>
        )}

        <div className="pt-1">
          <SubmitButton loading={loading}>Sign in</SubmitButton>
        </div>
      </form>

      {showRegister && (
        <p className="mt-8 text-center text-sm text-slate-500">
          New student?{" "}
          <Link href="/signup" className="font-semibold text-blue-700 hover:underline">
            Request an account
          </Link>
        </p>
      )}

      <p className={`${showRegister ? "mt-3" : "mt-8"} text-center text-sm text-slate-500`}>
        {role === "teacher" ? (
          <>
            Not a teacher?{" "}
            <Link href="/login/student" className="font-semibold text-blue-700 hover:underline">
              Student login
            </Link>
          </>
        ) : (
          <>
            Are you a teacher?{" "}
            <Link href="/login/teacher" className="font-semibold text-blue-700 hover:underline">
              Teacher login
            </Link>
          </>
        )}
      </p>
    </AuthShell>
  );
}

/** Full screens for a pending request vs a deactivated account (D39). */
function AccountStateScreen({ state, onBack }: { state: AccountState; onBack: () => void }) {
  const pending = state.kind === "pending";
  const first = state.name?.split(" ")[0];
  return (
    <AuthShell
      title={pending ? `Almost there${first ? `, ${first}` : ""}!` : "Access paused"}
      subtitle={pending ? "Your account request is being reviewed." : "Your account is currently deactivated."}
      back={null}
    >
      <div className="text-center">
        <div
          className={`mx-auto flex h-16 w-16 items-center justify-center rounded-2xl ${
            pending ? "bg-amber-100 text-amber-600" : "bg-red-100 text-red-600"
          }`}
        >
          {pending ? <Clock className="h-8 w-8" /> : <ShieldOff className="h-8 w-8" />}
        </div>
        <span
          className={`mt-4 inline-block rounded-full px-3 py-1 text-xs font-bold ${
            pending ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"
          }`}
        >
          {pending ? "Account request pending" : "Account deactivated"}
        </span>
        <p className="mt-4 text-[15px] leading-relaxed text-slate-600">
          {pending
            ? "Your email is verified and your request is with the center. You can sign in as soon as the admin approves your details."
            : "The center has deactivated your student account. Please contact the center office to have it reactivated."}
        </p>
      </div>

      <div className="mt-8 space-y-3">
        <a
          href={CENTER_TEL}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-base font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-700"
        >
          <Phone className="h-5 w-5" /> Call the center
        </a>
        <button
          type="button"
          onClick={onBack}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl text-base font-semibold text-slate-700 ring-1 ring-slate-300 transition hover:bg-slate-50"
        >
          <ArrowLeft className="h-5 w-5" /> Back to sign in
        </button>
      </div>
    </AuthShell>
  );
}
