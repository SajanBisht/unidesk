"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BadgeCheck, LoaderCircle, XCircle } from "lucide-react";
import { apiRequest } from "@/lib/api";

export default function VerifyEmailPage() {
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Verifying your email address…");

  useEffect(() => {
    let active = true;
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      void Promise.resolve().then(() => {
        if (active) {
          setMessage("This email verification link is invalid or incomplete.");
          setStatus("error");
        }
      });
      return () => { active = false; };
    }

    void apiRequest<{ message: string }>("/users/me/verify-email", undefined, {
      method: "POST",
      body: JSON.stringify({ token }),
    })
      .then((result) => {
        if (!active) return;
        setMessage(result.message);
        setStatus("success");
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setMessage(cause instanceof Error ? cause.message : "Unable to verify this email address.");
        setStatus("error");
      });

    return () => { active = false; };
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 py-10 text-[#242633]">
      <section className="w-full max-w-[460px] rounded-2xl border border-[#e8e9ef] bg-white p-7 shadow-sm">
        <div className="mb-7 text-xl font-bold tracking-tight text-[#5b53d6]">UniDesk</div>
        <p className="text-xs font-semibold uppercase tracking-[.13em] text-[#8d90a0]">Account verification</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">{status === "success" ? "Email verified" : status === "error" ? "Verification failed" : "Verifying email"}</h1>
        <div className={`mt-5 flex items-start gap-3 rounded-lg p-4 text-sm ${status === "success" ? "bg-emerald-50 text-emerald-800" : status === "error" ? "bg-rose-50 text-rose-700" : "bg-[#f5f5fb] text-[#555969]"}`} role={status === "loading" ? "status" : status === "error" ? "alert" : "status"}>
          {status === "loading" ? <LoaderCircle size={18} className="mt-0.5 animate-spin" /> : status === "success" ? <BadgeCheck size={18} className="mt-0.5" /> : <XCircle size={18} className="mt-0.5" />}
          <p>{message}</p>
        </div>
        <Link href="/" className="mt-6 flex h-11 items-center justify-center rounded-lg bg-[#5b53d6] text-sm font-semibold text-white hover:bg-[#4d45c3]">Continue to sign in</Link>
      </section>
    </main>
  );
}
