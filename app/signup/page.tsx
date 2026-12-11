"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BookOpen, Camera, Check, Clock, Lock, Mail, Phone, User, X } from "lucide-react";
import { formatBatchTiming } from "@/utils/batch";
import { fileToAvatarDataUrl } from "@/utils/avatar";
import { AuthShell, Field, Notice, PasswordField, SubmitButton } from "@/components/auth/AuthUI";

type Batch = { id: string; name: string; start_time?: string | null; end_time?: string | null };
type Step = "details" | "otp" | "done";

/**
 * Student account request (F19 / D39): details → email OTP → "request submitted".
 * The account stays pending until the admin approves it.
 */
export default function SignupPage() {
  const [step, setStep] = useState<Step>("details");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [fetchingBatches, setFetchingBatches] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/public/batches");
        if (res.ok) setBatches(await res.json());
      } catch (err) {
        console.error("Failed to fetch batches", err);
      } finally {
        setFetchingBatches(false);
      }
    })();
  }, []);

  // Resend countdown.
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const pickAvatar = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      setAvatar(await fileToAvatarDataUrl(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "That image could not be used.");
    }
  };

  const toggleBatch = (id: string) =>
    setBatchIds((prev) => (prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id]));

  const sendOtp = async () => {
    setLoading(true);
    setError("");
    setInfo("");
    try {
      const res = await fetch("/api/auth/register/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.retryAfter) setCooldown(data.retryAfter);
        throw new Error(data.error || "Could not send the code.");
      }
      setStep("otp");
      setOtp("");
      setCooldown(data.resendAfter ?? 60);
      setInfo(`We sent a 6-digit code to ${email}. It expires in ${data.expiresInMinutes ?? 10} minutes.`);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the code.");
    } finally {
      setLoading(false);
    }
  };

  const handleDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (batchIds.length === 0) {
      setError("Please choose at least one batch.");
      return;
    }
    await sendOtp();
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, phone, email, password, batchIds, avatar, otp }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Registration failed");
      setStep("done");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  if (step === "done")
    return (
      <AuthShell title="Request submitted 🎉" subtitle="We'll let you know once you're approved." back={null}>
        <div className="text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
            <Clock className="h-8 w-8" />
          </div>
          <p className="mt-5 text-[15px] leading-relaxed text-slate-600">
            Thanks, <span className="font-semibold text-slate-900">{fullName.split(" ")[0] || "student"}</span>! Your
            email is verified and your account request has been sent to the center. You can sign in once the
            admin approves it.
          </p>
        </div>
        <Link
          href="/login/student"
          className="mt-8 flex h-12 w-full items-center justify-center rounded-xl bg-blue-600 text-base font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-700"
        >
          Go to student login
        </Link>
      </AuthShell>
    );

  return (
    <AuthShell
      title={step === "otp" ? "Check your email" : "Join the center"}
      subtitle={
        step === "otp"
          ? "Enter the 6-digit code to verify your email."
          : "Request a student account — the center will review it."
      }
      back={{ href: "/login", label: "Sign in" }}
      photo="/home/site/toppers-garland.jpg"
    >
      {/* Progress */}
      <div className="mb-6">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
          <span>Step {step === "otp" ? 2 : 1} of 2</span>
          <span className="normal-case tracking-normal text-slate-700">
            {step === "otp" ? "Verify email" : "Your details"}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <span className="h-1.5 rounded-full bg-blue-600" />
          <span className={`h-1.5 rounded-full ${step === "otp" ? "bg-blue-600" : "bg-slate-200"}`} />
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {info && !error && <Notice tone="info">{info}</Notice>}

      {step === "details" ? (
        <form onSubmit={handleDetails} className="space-y-4">
          {/* Profile picture */}
          <div className="flex items-center gap-4 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Choose profile picture"
                className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-slate-300 bg-white text-slate-400 transition hover:border-blue-600 hover:text-blue-600"
              >
                {avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatar} alt="Profile preview" className="h-full w-full object-cover" />
                ) : (
                  <Camera className="h-6 w-6" />
                )}
              </button>
              {avatar && (
                <button
                  type="button"
                  onClick={() => setAvatar(null)}
                  aria-label="Remove picture"
                  className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800">Profile photo</p>
              <p className="text-xs text-slate-500">Optional — helps the center recognise you.</p>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="mt-1 text-sm font-semibold text-blue-700"
              >
                {avatar ? "Change photo" : "Add photo"}
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                pickAvatar(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>

          <Field
            label="Full name"
            icon={<User />}
            required
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g. Rahul Kumar"
          />
          <Field
            label="Phone number"
            icon={<Phone />}
            type="tel"
            required
            inputMode="tel"
            autoComplete="tel"
            pattern="\+?[0-9\s\-]{10,18}"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="98765 43210"
          />
          <Field
            label="Email"
            icon={<Mail />}
            type="email"
            required
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            hint="We'll send a verification code here."
          />

          {/* Batches */}
          <div>
            <span className="mb-1.5 block text-sm font-semibold text-slate-700">
              Your batches{" "}
              <span className="font-normal text-slate-500">
                {batchIds.length ? `· ${batchIds.length} selected` : "· pick all you attend"}
              </span>
            </span>
            {fetchingBatches ? (
              <p className="flex items-center gap-2 rounded-xl bg-slate-50 px-4 py-4 text-sm text-slate-500">
                <BookOpen className="h-4 w-4" /> Loading batches…
              </p>
            ) : batches.length === 0 ? (
              <p className="flex items-center gap-2 rounded-xl bg-slate-50 px-4 py-4 text-sm text-slate-500">
                <BookOpen className="h-4 w-4" /> No batches are open right now.
              </p>
            ) : (
              <div className="grid gap-2">
                {batches.map((b) => {
                  const on = batchIds.includes(b.id);
                  const timing = formatBatchTiming(b.start_time, b.end_time);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => toggleBatch(b.id)}
                      aria-pressed={on}
                      className={`flex min-h-12 items-center gap-3 rounded-xl border-2 px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
                        on ? "border-blue-600 bg-blue-50" : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${
                          on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"
                        }`}
                      >
                        {on && <Check className="h-4 w-4" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[15px] font-semibold text-slate-900">{b.name}</span>
                        {timing && <span className="block text-xs text-slate-500">{timing}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <PasswordField
            label="Create a password"
            icon={<Lock />}
            required
            minLength={6}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 6 characters"
          />

          <div className="pt-2">
            <SubmitButton loading={loading} disabled={batchIds.length === 0}>
              Continue — send code
            </SubmitButton>
          </div>

          <p className="pt-2 text-center text-sm text-slate-500">
            Already have an account?{" "}
            <Link href="/login/student" className="font-semibold text-blue-700 hover:underline">
              Sign in
            </Link>
          </p>
        </form>
      ) : (
        <form onSubmit={handleVerify} className="space-y-5">
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-slate-700">Verification code</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
              maxLength={6}
              pattern="\d{6}"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              placeholder="••••••"
              className="h-16 w-full rounded-2xl border-2 border-slate-300 bg-white text-center font-mono text-3xl tracking-[0.6em] text-slate-900 placeholder:text-slate-300 focus:border-blue-600 focus:outline-none focus:ring-4 focus:ring-blue-600/15"
            />
          </label>

          <SubmitButton loading={loading} disabled={otp.length !== 6}>
            Verify &amp; submit request
          </SubmitButton>

          <div className="flex items-center justify-between text-sm">
            <button
              type="button"
              onClick={() => {
                setStep("details");
                setError("");
                setInfo("");
              }}
              className="font-medium text-slate-500 hover:text-slate-800"
            >
              ← Change details
            </button>
            {cooldown > 0 ? (
              <span className="text-slate-400">Resend in {cooldown}s</span>
            ) : (
              <button type="button" onClick={sendOtp} disabled={loading} className="font-semibold text-blue-700 hover:underline">
                Resend code
              </button>
            )}
          </div>
          <p className="text-center text-xs text-slate-500">Can&apos;t find it? Check your spam folder.</p>
        </form>
      )}
    </AuthShell>
  );
}
