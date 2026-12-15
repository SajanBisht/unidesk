"use client";

import Link from "next/link";
import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Building2, ChartNoAxesCombined, ClipboardList, LayoutDashboard, LoaderCircle, LogOut, UserRound, Settings, ChevronDown, Users, Wrench, Boxes } from "lucide-react";
import { apiRequest, User } from "@/lib/api";

interface AdminSession {
  token: string;
  user: User;
}

const AdminSessionContext = createContext<AdminSession | null>(null);

export function useAdminSession() {
  const session = useContext(AdminSessionContext);
  if (!session) throw new Error("Admin pages must be rendered inside the admin layout.");
  return session;
}

const links = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/departments", label: "Departments", icon: Building2 },
  { href: "/admin/support-teams", label: "Support teams", icon: Wrench },
  { href: "/admin/assets", label: "Assets", icon: Boxes },
  { href: "/admin/analytics", label: "Analytics", icon: ChartNoAxesCombined },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSession] = useState<AdminSession | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    const token = window.sessionStorage.getItem("unidesk.accessToken");
    if (!token) {
      router.replace("/");
      return () => { active = false; };
    }

    void apiRequest<User>("/auth/me", token)
      .then((user) => {
        if (!active) return;
        if (user.mustChangePassword) {
          router.replace("/change-password");
        } else if (user.role !== "ADMINISTRATOR" && user.role !== "SUPER_ADMIN") {
          router.replace("/");
        } else {
          setSession({ token, user });
        }
      })
      .catch(() => {
        if (active) {
          window.sessionStorage.removeItem("unidesk.accessToken");
          router.replace("/");
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => { active = false; };
  }, [router]);

  function signOut() {
    window.sessionStorage.removeItem("unidesk.accessToken");
    router.replace("/");
  }

  if (checking || !session) {
    return <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] text-[#777b8c]" role="status"><LoaderCircle className="animate-spin" size={22} aria-label="Checking administrator access" /></main>;
  }

  const nav = session.user.role === "SUPER_ADMIN"
    ? [...links, { href: "/admin/audit-logs", label: "Audit logs", icon: ClipboardList }]
    : links;

  return (
    <AdminSessionContext.Provider value={session}>
      <div className="min-h-screen bg-[#f7f8fc] text-[#171a24]">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col border-r border-[#e8e9ef] bg-white md:flex">
          <Link href="/admin" aria-label="Go to UniDesk administrator dashboard" className="flex h-[72px] items-center gap-3 border-b border-[#eff0f4] px-5 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6] hover:bg-[#fafbfc]">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#5b53d6] text-white"><LayoutDashboard size={19} /></span>
            <span><strong className="block text-sm">UniDesk Admin</strong><span className="text-[10px] text-[#9a9dab]">Administration</span></span>
          </Link>
          <nav aria-label="Administration" className="flex-1 space-y-1 p-3">
            {nav.map(({ href, label, icon: Icon }) => {
              const selected = href === "/admin" ? pathname === href : pathname.startsWith(href);
              return <Link key={href} href={href} aria-current={selected ? "page" : undefined} className={`flex h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6] ${selected ? "bg-[#efeffd] text-[#5951cf]" : "text-[#777b8c] hover:bg-[#f7f7fb]"}`}><Icon size={17} />{label}</Link>;
            })}
          </nav>
          <details className="group relative border-t border-[#eff0f4] p-4">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]">
              <span className="min-w-0 flex-1"><strong className="block truncate text-xs">{session.user.firstName} {session.user.lastName}</strong><span className="mt-1 block text-[10px] text-[#9a9dab]">{session.user.role.replaceAll("_", " ")}</span></span>
              <ChevronDown size={15} className="text-[#8b8e9e] transition group-open:rotate-180" />
            </summary>
            <nav aria-label="Account menu" className="absolute bottom-full left-3 right-3 z-50 mb-2 rounded-xl border border-[#e8e9ef] bg-white p-2 shadow-lg">
              <Link href="/profile" className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#555969] hover:bg-[#f7f7fb]"><UserRound size={15} /> My Profile</Link>
              <Link href="/settings" className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#555969] hover:bg-[#f7f7fb]"><Settings size={15} /> Account Settings</Link>
              <Link href="/change-password" className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#555969] hover:bg-[#f7f7fb]"><LogOut size={15} /> Change Password</Link>
              <button onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50"><LogOut size={15} /> Sign Out</button>
            </nav>
          </details>
        </aside>
        <main className="md:ml-[232px]">
          <header className="sticky top-0 z-20 flex h-[72px] items-center border-b border-[#eaebf0] bg-white/95 px-5 backdrop-blur md:px-8">
            <h1 className="text-sm font-bold">Administration</h1>
            <div className="ml-auto flex items-center gap-3"><span className="hidden text-xs text-[#8d90a0] sm:inline">{session.user.email}</span><button onClick={signOut} aria-label="Sign out" className="rounded-md p-2 text-[#777b8c] hover:bg-[#f3f3f8] md:hidden"><LogOut size={16} /></button></div>
          </header>
          <nav aria-label="Mobile administration" className="flex gap-2 overflow-x-auto border-b border-[#eaebf0] bg-white px-3 py-2 md:hidden">
            {nav.map(({ href, label }) => <Link key={href} href={href} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${pathname === href || (href !== "/admin" && pathname.startsWith(href)) ? "bg-[#efeffd] text-[#5951cf]" : "text-[#777b8c]"}`}>{label}</Link>)}
          </nav>
          <div className="mx-auto max-w-[1500px] px-4 py-6 md:px-8">{children}</div>
        </main>
      </div>
    </AdminSessionContext.Provider>
  );
}
