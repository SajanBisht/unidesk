"use client";

import Link from "next/link";
import { Suspense, useEffect, useState, FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, LifeBuoy, LoaderCircle, ShieldCheck } from "lucide-react";
import { apiRequest } from "@/lib/api";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  const checks = [
    { label: "At least 12 characters", valid: password.length >= 12 },
    { label: "An uppercase and a lowercase letter", valid: /[A-Z]/.test(password) && /[a-z]/.test(password) },
    { label: "A number", valid: /\d/.test(password) },
    { label: "A symbol", valid: /[^A-Za-z0-9]/.test(password) },
  ];
  const passwordValid = checks.every((check) => check.valid);
  const confirmationValid = confirmPassword.length > 0 && password === confirmPassword;

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => router.replace("/"), 1800);
    return () => window.clearTimeout(timer);
  }, [router, success]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!token) {
      setError("This reset link is invalid or has expired. Request a new one.");
      return;
    }
    if (!passwordValid) {
      setError("Choose a password that meets all the requirements.");
      return;
    }
    if (!confirmationValid) {
      setError("The passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      await apiRequest<{ message: string }>("/auth/reset-password", undefined, {
        method: "POST",
        body: JSON.stringify({ token, password }),
      });
      setSuccess(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to reset your password.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 py-10">
      <section className="w-full max-w-[460px] rounded-2xl border border-[#e8e9ef] bg-white p-7 shadow-sm">
        <div className="mb-7 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#5b53d6] text-white"><LifeBuoy size={21} /></span>
          <span className="text-xl font-bold tracking-tight">UniDesk</span>
        </div>
        {success ? (
          <div role="status" className="text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><ShieldCheck size={24} /></span>
            <h1 className="mt-4 text-2xl font-bold tracking-tight">Password updated</h1>
            <p className="mt-2 text-sm text-[#777b8c]">Your password has been reset. Redirecting you to sign in…</p>
            <Link href="/" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={16} /> Sign in now</Link>
          </div>
        ) : (
          <>
            <p className="text-xs font-semibold uppercase tracking-[.13em] text-[#8d90a0]">Secure account recovery</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight">Set a new password</h1>
            <p className="mt-2 text-sm text-[#858999]">Choose a strong password you have not used before.</p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <label className="block text-xs font-semibold text-[#555969]">
                New password
                <span className="relative mt-1.5 block">
                  <input required minLength={12} maxLength={128} type={showPassword ? "text" : "password"} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className="form-input mt-0 h-11 pr-11" />
                  <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-[#777b8c]">{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                </span>
              </label>
              <ul aria-label="Password requirements" className="space-y-1 text-xs">
                {checks.map((check) => <li key={check.label} className={check.valid ? "text-emerald-700" : "text-[#8d90a0]"}>{check.valid ? "✓" : "○"} {check.label}</li>)}
              </ul>
              <label className="block text-xs font-semibold text-[#555969]">
                Confirm new password
                <span className="relative mt-1.5 block">
                  <input required minLength={12} maxLength={128} type={showConfirmPassword ? "text" : "password"} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="form-input mt-0 h-11 pr-11" />
                  <button type="button" aria-label={showConfirmPassword ? "Hide confirmation" : "Show confirmation"} onClick={() => setShowConfirmPassword((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-[#777b8c]">{showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                </span>
                {confirmPassword && !confirmationValid && <span className="mt-1 block font-normal text-rose-700">Passwords do not match.</span>}
              </label>
              {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
              <button disabled={loading || !passwordValid || !confirmationValid || !token} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#5b53d6] text-sm font-semibold text-white hover:bg-[#4d45c3] disabled:opacity-60">
                {loading && <LoaderCircle className="animate-spin" size={16} />} Reset password
              </button>
            </form>
            {!token && <p role="alert" className="mt-4 text-sm text-rose-700">This reset link is invalid or has expired. Request a new one.</p>}
            <Link href="/forgot-password" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={16} /> Request another reset link</Link>
          </>
        )}
      </section>
    </main>
  );
}

export default function ResetPasswordPage() {
  return <Suspense fallback={<main className="flex min-h-screen items-center justify-center text-[#777b8c]"><LoaderCircle className="animate-spin" size={22} aria-label="Loading reset form" /></main>}><ResetPasswordForm /></Suspense>;
}
