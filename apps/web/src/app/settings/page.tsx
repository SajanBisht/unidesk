"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, LoaderCircle, Save } from "lucide-react";
import { apiRequest, notifyProfileUpdated, User } from "@/lib/api";

type ThemePreference = "light" | "dark" | "system";

export default function AccountSettingsPage() {
  const router = useRouter();
  const [token] = useState<string | null>(() =>
    typeof window === "undefined" ? null : window.sessionStorage.getItem("unidesk.accessToken"),
  );
  const [profile, setProfile] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [theme, setTheme] = useState<ThemePreference>("system");

  useEffect(() => {
    queueMicrotask(() => {
      const saved = window.localStorage.getItem("unidesk.theme");
      if (saved === "light" || saved === "dark" || saved === "system") setTheme(saved);
    });
  }, []);

  function updateTheme(value: ThemePreference) {
    setTheme(value);
    window.localStorage.setItem("unidesk.theme", value);
    document.documentElement.dataset.theme = value;
  }

  useEffect(() => {
    if (!token) {
      router.replace("/");
      return;
    }
    void apiRequest<User>("/users/me", token)
      .then(setProfile)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Unable to load account settings."))
      .finally(() => setLoading(false));
  }, [router, token]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const form = new FormData(event.currentTarget);
    setError("");
    setNotice("");
    setSavingProfile(true);
    try {
      const updated = await apiRequest<User>("/users/me", token, {
        method: "PATCH",
        body: JSON.stringify({
          firstName: String(form.get("firstName") ?? "").trim(),
          lastName: String(form.get("lastName") ?? "").trim(),
          institutionalId: String(form.get("institutionalId") ?? "").trim() || null,
        }),
      });
      setProfile(updated);
      notifyProfileUpdated(updated);
      setNotice("Profile details updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update your profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function changeEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setError("");
    setNotice("");
    setSavingEmail(true);
    try {
      const result = await apiRequest<{ message: string }>("/users/me/change-email", token, {
        method: "POST",
        body: JSON.stringify({
          email: String(form.get("email") ?? "").trim(),
          currentPassword: String(form.get("currentPassword") ?? ""),
        }),
      });
      formElement.reset();
      const updated = await apiRequest<User>("/users/me", token);
      setProfile(updated);
      notifyProfileUpdated(updated);
      setNotice(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to request an email change.");
    } finally {
      setSavingEmail(false);
    }
  }

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc]" role="status"><LoaderCircle className="animate-spin text-[#5b53d6]" /></main>;
  if (!profile || !token) return <main className="mx-auto max-w-xl px-4 py-16"><p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error || "Account settings unavailable."}</p><Link href="/" className="mt-4 inline-block text-sm font-semibold text-[#5149c8]">Return to UniDesk</Link></main>;

  return (
    <main className="min-h-screen bg-[#f7f8fc] px-4 py-8 text-[#242633] sm:px-6">
      <div className="mx-auto max-w-3xl">
        <Link href="/profile" className="inline-flex items-center gap-2 text-sm font-semibold text-[#5149c8]"><ArrowLeft size={16} /> My Profile</Link>
        <div className="mb-6 mt-5"><p className="text-xs font-semibold uppercase tracking-[.13em] text-[#8d90a0]">Account</p><h1 className="mt-1 text-2xl font-bold tracking-tight">Account Settings</h1></div>
        {error && <p role="alert" className="mb-4 rounded-lg border border-rose-100 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
        <section className="mb-4 rounded-2xl border border-[#e8e9ef] bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold">Appearance</h2><p className="mt-1 text-xs text-[#858999]">Choose a theme or follow your device setting. Your choice is saved on this browser.</p>
          <label className="mt-4 block max-w-sm text-xs font-semibold text-[#555969]">Theme preference<select value={theme} onChange={(event) => updateTheme(event.target.value as ThemePreference)} className="form-input mt-1.5 h-11"><option value="light">Light</option><option value="dark">Dark</option><option value="system">System default</option></select></label>
        </section>
        <section className="rounded-2xl border border-[#e8e9ef] bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold">Profile details</h2><p className="mt-1 text-xs text-[#858999]">Role, department and account permissions are managed by an administrator.</p>
          <form onSubmit={saveProfile} className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-[#555969]">First name<input name="firstName" required maxLength={80} defaultValue={profile.firstName} className="form-input mt-1.5 h-11" /></label>
            <label className="text-xs font-semibold text-[#555969]">Last name<input name="lastName" required maxLength={80} defaultValue={profile.lastName} className="form-input mt-1.5 h-11" /></label>
            <label className="text-xs font-semibold text-[#555969] sm:col-span-2">Institutional ID<input name="institutionalId" maxLength={80} defaultValue={profile.institutionalId ?? ""} className="form-input mt-1.5 h-11" /><span className="mt-1 block font-normal text-[#9a9dab]">This identifier is unique and will be normalized when saved.</span></label>
            <button disabled={savingProfile} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#5b53d6] px-4 text-xs font-semibold text-white disabled:opacity-60 sm:col-span-2 sm:justify-self-start">{savingProfile ? <LoaderCircle size={15} className="animate-spin" /> : <Save size={15} />} Save profile</button>
          </form>
        </section>
        <section className="mt-4 rounded-2xl border border-[#e8e9ef] bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold">Change email address</h2>
          <p className="mt-1 text-xs leading-5 text-[#858999]">Your current sign-in email remains active until you verify the new address. We’ll ask for your current password to confirm this request.</p>
          <p className="mt-3 text-sm">Current email: <strong>{profile.email}</strong> · {profile.emailVerifiedAt ? "Verified" : "Not verified"}</p>
          {profile.pendingEmail && <p className="mt-2 text-xs text-amber-700">Pending verification: {profile.pendingEmail}</p>}
          <form onSubmit={changeEmail} className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-[#555969]">New email address<input name="email" type="email" required maxLength={254} autoComplete="email" className="form-input mt-1.5 h-11" /></label>
            <label className="text-xs font-semibold text-[#555969]">Current password<input name="currentPassword" type="password" required maxLength={128} autoComplete="current-password" className="form-input mt-1.5 h-11" /></label>
            <button disabled={savingEmail} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#d9d8f4] px-4 text-xs font-semibold text-[#5149c8] disabled:opacity-60 sm:col-span-2 sm:justify-self-start">{savingEmail && <LoaderCircle size={15} className="animate-spin" />} Send verification link</button>
          </form>
        </section>
        <section className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e8e9ef] bg-white p-6 shadow-sm">
          <div><h2 className="text-base font-bold">Password</h2><p className="mt-1 text-xs text-[#858999]">Update your password and sign out other active sessions.</p></div>
          <Link href="/change-password" className="rounded-lg border border-[#e5e6ed] px-4 py-2.5 text-xs font-semibold hover:bg-[#f8f8fb]">Change password</Link>
        </section>
      </div>
    </main>
  );
}
