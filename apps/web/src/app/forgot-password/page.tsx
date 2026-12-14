"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowLeft, LifeBuoy, LoaderCircle, MailCheck } from "lucide-react";
import { apiRequest } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setLoading(true);
    setError("");
    try {
      await apiRequest<{ message: string }>("/auth/forgot-password", undefined, {
        method: "POST",
        body: JSON.stringify({ email: String(form.get("email") ?? "").trim() }),
      });
      setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to submit your request.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 py-10">
      <section className="w-full max-w-[440px] rounded-2xl border border-[#e8e9ef] bg-white p-7 shadow-sm">
        <div className="mb-7 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#5b53d6] text-white"><LifeBuoy size={21} /></span>
          <span className="text-xl font-bold tracking-tight">UniDesk</span>
        </div>
        {sent ? (
          <div role="status" className="text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#eeedff] text-[#5b53d6]"><MailCheck size={23} /></span>
            <h1 className="mt-4 text-2xl font-bold tracking-tight">Check your email</h1>
            <p className="mt-2 text-sm leading-6 text-[#777b8c]">If an active account matches that email and delivery is available, password reset instructions will be sent.</p>
            <Link href="/" className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={16} /> Return to sign in</Link>
          </div>
        ) : (
          <>
            <p className="text-xs font-semibold uppercase tracking-[.13em] text-[#8d90a0]">Account recovery</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight">Forgot your password?</h1>
            <p className="mt-2 text-sm leading-6 text-[#858999]">Enter your university email address. If an active account matches, we’ll send a secure reset link.</p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <label className="block text-xs font-semibold text-[#555969]">
                University email
                <input required type="email" name="email" autoComplete="email" maxLength={254} className="form-input mt-1.5 h-11" />
              </label>
              {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
              <button disabled={loading} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#5b53d6] text-sm font-semibold text-white hover:bg-[#4d45c3] disabled:opacity-60">
                {loading && <LoaderCircle className="animate-spin" size={16} />} Send reset link
              </button>
            </form>
            <Link href="/" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={16} /> Return to sign in</Link>
          </>
        )}
      </section>
    </main>
  );
}
