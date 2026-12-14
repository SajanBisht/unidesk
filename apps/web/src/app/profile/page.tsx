"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, BadgeCheck, CircleUserRound, LoaderCircle, Settings } from "lucide-react";
import { apiRequest, notifyProfileUpdated, User } from "@/lib/api";

function displayRole(role: User["role"]) {
  return role.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const token = window.sessionStorage.getItem("unidesk.accessToken");
    if (!token) {
      router.replace("/");
      return () => { active = false; };
    }
    const load = async () => {
      try {
        const user = await apiRequest<User>("/users/me", token);
        if (active) {
          setProfile(user);
          notifyProfileUpdated(user);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load your profile.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [router]);

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc]" role="status"><LoaderCircle className="animate-spin text-[#5b53d6]" /></main>;
  if (!profile) return <main className="mx-auto max-w-xl px-4 py-16"><p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error || "Profile unavailable."}</p><Link href="/" className="mt-4 inline-block text-sm font-semibold text-[#5149c8]">Return to UniDesk</Link></main>;

  const rows = [
    ["First name", profile.firstName],
    ["Last name", profile.lastName],
    ["Email address", profile.email],
    ["Institutional ID", profile.institutionalId || "Not provided"],
    ["Role", displayRole(profile.role)],
    ["Department", profile.department?.name || "Not assigned"],
    ["Account created", profile.createdAt ? new Date(profile.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "Unavailable"],
  ];

  return (
    <main className="min-h-screen bg-[#f7f8fc] px-4 py-8 text-[#242633] sm:px-6">
      <div className="mx-auto max-w-3xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-[#5149c8]"><ArrowLeft size={16} /> Workspace</Link>
        <div className="mb-6 mt-5 flex items-center justify-between gap-4">
          <div><p className="text-xs font-semibold uppercase tracking-[.13em] text-[#8d90a0]">Account</p><h1 className="mt-1 text-2xl font-bold tracking-tight">My Profile</h1></div>
          <Link href="/settings" className="inline-flex items-center gap-2 rounded-lg bg-[#5b53d6] px-4 py-2.5 text-xs font-semibold text-white"><Settings size={15} /> Account Settings</Link>
        </div>
        {error && <p role="alert" className="mb-4 rounded-lg border border-rose-100 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        <section className="overflow-hidden rounded-2xl border border-[#e8e9ef] bg-white shadow-sm">
          <div className="flex items-center gap-4 border-b border-[#eff0f4] p-6">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#eeedff] text-[#5b53d6]"><CircleUserRound size={28} /></span>
            <div className="min-w-0"><h2 className="text-lg font-bold">{profile.firstName} {profile.lastName}</h2><p className="text-sm text-[#858999]">{profile.email}</p></div>
            <span className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${profile.emailVerifiedAt ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}><BadgeCheck size={13} />{profile.emailVerifiedAt ? "Verified" : "Not verified"}</span>
          </div>
          {profile.pendingEmail && <p className="border-b border-[#eff0f4] bg-amber-50 px-6 py-3 text-xs text-amber-800">Email change awaiting verification: <strong>{profile.pendingEmail}</strong></p>}
          <dl className="grid gap-x-8 sm:grid-cols-2">
            {rows.map(([label, value]) => <div key={label} className="border-b border-[#eff0f4] px-6 py-4 last:border-0"><dt className="text-[11px] font-semibold uppercase tracking-wider text-[#9a9dab]">{label}</dt><dd className="mt-1 break-words text-sm font-medium">{value}</dd></div>)}
            <div className="px-6 py-4"><dt className="text-[11px] font-semibold uppercase tracking-wider text-[#9a9dab]">Email verification</dt><dd className="mt-1 text-sm font-medium">{profile.emailVerifiedAt ? `Verified ${new Date(profile.emailVerifiedAt).toLocaleDateString()}` : "Verify your address in Account Settings."}</dd></div>
          </dl>
        </section>
      </div>
    </main>
  );
}
