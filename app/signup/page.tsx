"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  GraduationCap,
  Mail,
  Lock,
  User,
  Phone,
  Loader2,
  ArrowLeft,
  BookOpen,
  Camera,
  X,
  ShieldCheck,
  Clock,
} from "lucide-react";
import { formatBatchTiming } from "@/utils/batch";
import { fileToAvatarDataUrl } from "@/utils/avatar";

type Batch = { id: string; name: string; start_time?: string | null; end_time?: string | null };
type Step = "details" | "otp" | "done";

const inputClass =
  "w-full pl-10 pr-4 py-2.5 text-base sm:text-sm bg-transparent border border-gray-300 dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-primary text-foreground";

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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the code.");
    } finally {
      setLoading(false);
    }
  };

  const handleDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (batchIds.length === 0) {
      setError("Please select at least one batch.");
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-start sm:justify-center px-4 py-6 sm:p-6 bg-gray-50 dark:bg-[#09090b] transition-colors duration-300">
      <div className="w-full max-w-md bg-background rounded-2xl border border-gray-200 dark:border-gray-800 shadow-sm p-5 sm:p-8">
        {step === "done" ? (
          <div className="text-center">
            <div className="mx-auto h-14 w-14 bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded-full flex items-center justify-center mb-4">
              <Clock className="h-7 w-7" />
            </div>
            <h1 className="text-2xl font-bold text-foreground">Request submitted</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-3">
              Thanks, {fullName.split(" ")[0] || "student"}! Your email is verified and your
              account request has been sent to the center. You&apos;ll be able to sign in once
              the admin approves it.
            </p>
            <Link
              href="/login/student"
              className="mt-6 inline-flex w-full items-center justify-center py-3 sm:py-2.5 px-4 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg font-medium transition-colors"
            >
              Go to student login
            </Link>
          </div>
        ) : (
          <>
            {step === "details" ? (
              <Link href="/login" className="inline-flex items-center text-sm text-gray-500 hover:text-primary mb-6 transition-colors">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Login
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setStep("details");
                  setError("");
                  setInfo("");
                }}
                className="inline-flex items-center text-sm text-gray-500 hover:text-primary mb-6 transition-colors"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                Edit details
              </button>
            )}

            <div className="text-center mb-6 sm:mb-8">
              <div className="mx-auto h-12 w-12 bg-primary/10 text-primary rounded-full flex items-center justify-center mb-4">
                {step === "otp" ? <ShieldCheck className="h-6 w-6" /> : <GraduationCap className="h-6 w-6" />}
              </div>
              <h1 className="text-2xl font-bold text-foreground">
                {step === "otp" ? "Verify your email" : "Student Registration"}
              </h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
                {step === "otp"
                  ? "Enter the code we emailed you to submit your request"
                  : "Request an account — the center will review it"}
              </p>
            </div>

            {error && (
              <div className="mb-6 p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-sm rounded-lg border border-red-200 dark:border-red-800">
                {error}
              </div>
            )}
            {info && !error && (
              <div className="mb-6 p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 text-sm rounded-lg border border-blue-200 dark:border-blue-800">
                {info}
              </div>
            )}

            {step === "details" ? (
              <form onSubmit={handleDetails} className="space-y-4">
                <div className="flex flex-col items-center gap-2">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="h-24 w-24 sm:h-20 sm:w-20 rounded-full border-2 border-dashed border-gray-300 dark:border-gray-700 flex items-center justify-center overflow-hidden bg-gray-50 dark:bg-gray-900 hover:border-primary transition-colors"
                      aria-label="Choose profile picture"
                    >
                      {avatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={avatar} alt="Profile preview" className="h-full w-full object-cover" />
                      ) : (
                        <Camera className="h-7 w-7 text-gray-400" />
                      )}
                    </button>
                    {avatar && (
                      <button
                        type="button"
                        onClick={() => setAvatar(null)}
                        className="absolute -top-1 -right-1 h-6 w-6 rounded-full bg-gray-800 text-white flex items-center justify-center"
                        aria-label="Remove picture"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <span className="text-xs text-gray-500 dark:text-gray-400">Profile picture (optional)</span>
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

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Full Name</label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                    <input type="text" required autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputClass} placeholder="John Doe" />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Phone No.</label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                    <input type="tel" required autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} pattern="\+?[0-9\s\-]{10,18}" className={inputClass} placeholder="9876543210" />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Email</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                    <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="student@example.com" />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Select Batches</label>
                  <div className="rounded-lg border border-gray-300 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-800 max-h-52 overflow-y-auto">
                    {fetchingBatches ? (
                      <p className="flex items-center gap-2 px-3 py-3 text-sm text-gray-500 dark:text-gray-400">
                        <BookOpen className="h-4 w-4" /> Loading batches…
                      </p>
                    ) : batches.length === 0 ? (
                      <p className="flex items-center gap-2 px-3 py-3 text-sm text-gray-500 dark:text-gray-400">
                        <BookOpen className="h-4 w-4" /> No batches available
                      </p>
                    ) : (
                      batches.map((batch) => {
                        const timing = formatBatchTiming(batch.start_time, batch.end_time);
                        return (
                          <label
                            key={batch.id}
                            className="flex items-center gap-3 px-3 py-3 sm:py-2.5 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
                          >
                            <input
                              type="checkbox"
                              checked={batchIds.includes(batch.id)}
                              onChange={(e) =>
                                setBatchIds((prev) =>
                                  e.target.checked ? [...prev, batch.id] : prev.filter((id) => id !== batch.id)
                                )
                              }
                              className="h-5 w-5 sm:h-4 sm:w-4 rounded border-gray-300 text-primary focus:ring-primary"
                            />
                            <span className="text-sm text-foreground">
                              {batch.name}
                              {timing && <span className="text-gray-500 dark:text-gray-400"> ({timing})</span>}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">Pick every batch you attend.</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                    <input type="password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} className={inputClass} placeholder="Create a password" />
                  </div>
                </div>

                <button type="submit" disabled={loading || batchIds.length === 0} className="w-full flex items-center justify-center py-3 sm:py-2.5 px-4 mt-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg font-medium transition-colors disabled:opacity-70">
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Send verification code"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerify} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Verification code</label>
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
                    className="w-full px-4 py-3 bg-transparent border border-gray-300 dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-primary text-foreground text-center text-2xl tracking-[0.5em] font-mono"
                    placeholder="••••••"
                  />
                </div>

                <button type="submit" disabled={loading || otp.length !== 6} className="w-full flex items-center justify-center py-3 sm:py-2.5 px-4 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg font-medium transition-colors disabled:opacity-70">
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Verify & submit request"}
                </button>

                <p className="text-center text-sm text-gray-500 dark:text-gray-400">
                  Didn&apos;t get it?{" "}
                  {cooldown > 0 ? (
                    <span>Resend in {cooldown}s</span>
                  ) : (
                    <button type="button" onClick={sendOtp} disabled={loading} className="font-medium text-primary hover:underline">
                      Resend code
                    </button>
                  )}
                </p>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
