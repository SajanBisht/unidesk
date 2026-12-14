"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, LifeBuoy, LoaderCircle } from "lucide-react";
import { apiRequest } from "@/lib/api";

interface ChangePasswordResponse {
  accessToken: string;
  message: string;
}

export default function ChangePasswordPage() {
  const router = useRouter();
  const [token] = useState<string | null>(() =>
    typeof window === "undefined" ? null : window.sessionStorage.getItem("unidesk.accessToken"),
  );
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) router.replace("/");
  }, [router, token]);

  const checks = [
    { label: "At least 12 characters", valid: password.length >= 12 },
    { label: "An uppercase and a lowercase letter", valid: /[A-Z]/.test(password) && /[a-z]/.test(password) },
    { label: "A number", valid: /\d/.test(password) },
    { label: "A symbol", valid: /[^A-Za-z0-9]/.test(password) },
  ];
  const passwordValid = checks.every((check) => check.valid);
  const confirmationValid = confirmation.length > 0 && password === confirmation;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setError("");
    if (!passwordValid || !confirmationValid) {
      setError("Enter a strong password and make sure both password fields match.");
      return;
    }
    setLoading(true);
    try {
      const response = await apiRequest<ChangePasswordResponse>("/users/me/change-password", token, {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword: password, confirmPassword: confirmation }),
      });
      window.sessionStorage.setItem("unidesk.accessToken", response.accessToken);
      router.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update your password.");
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
        <p className="text-xs font-semibold uppercase tracking-[.13em] text-[#8d90a0]">Account security</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Change your password</h1>
        <p className="mt-2 text-sm leading-6 text-[#858999]">Set a strong password before continuing to your workspace.</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <label className="block text-xs font-semibold text-[#555969]">
            Current password
            <input required type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="form-input mt-1.5 h-11" />
          </label>
          <label className="block text-xs font-semibold text-[#555969]">
            New password
            <span className="relative mt-1.5 block">
              <input required minLength={12} maxLength={128} type={showPasswords ? "text" : "password"} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className="form-input mt-0 h-11 pr-11" />
              <button type="button" aria-label={showPasswords ? "Hide passwords" : "Show passwords"} onClick={() => setShowPasswords((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-[#777b8c]">{showPasswords ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </span>
          </label>
          <ul aria-label="Password requirements" className="space-y-1 text-xs">
            {checks.map((check) => <li key={check.label} className={check.valid ? "text-emerald-700" : "text-[#8d90a0]"}>{check.valid ? "✓" : "○"} {check.label}</li>)}
          </ul>
          <label className="block text-xs font-semibold text-[#555969]">
            Confirm new password
            <span className="relative mt-1.5 block">
              <input required minLength={12} maxLength={128} type={showPasswords ? "text" : "password"} autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="form-input mt-0 h-11 pr-11" />
              <button type="button" aria-label={showPasswords ? "Hide passwords" : "Show passwords"} onClick={() => setShowPasswords((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-[#777b8c]">{showPasswords ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </span>
            {confirmation && !confirmationValid && <span className="mt-1 block font-normal text-rose-700">Passwords do not match.</span>}
          </label>
          {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <button disabled={loading || !token || !passwordValid || !confirmationValid} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#5b53d6] text-sm font-semibold text-white hover:bg-[#4d45c3] disabled:opacity-60">
            {loading && <LoaderCircle className="animate-spin" size={16} />} Update password
          </button>
        </form>
        <Link href="/" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={16} /> Return to sign in</Link>
      </section>
    </main>
  );
}
