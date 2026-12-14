"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertCircle, Building2, Boxes, Headset, TicketCheck, Users } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useAdminSession } from "./layout";

interface AdminDashboardData {
  users: { total: number; active: number; inactive: number };
  roleDistribution: Array<{ role: string; count: number }>;
  departments: { total: number; distribution: Array<{ id: string; name: string; _count: { users: number; incidents: number } }> };
  supportTeams: { total: number; active: number };
  assets: number;
  incidents: { open: number; byStatus: Array<{ status: string; count: number }> };
  pendingServiceRequests: number;
  slaBreaches: number;
  recentActivities: Array<{ id: string; action: string; entityType: string; entityId: string | null; createdAt: string; actor: { firstName: string; lastName: string } | null }>;
  recentUsers: Array<{ id: string; firstName: string; lastName: string; email: string; role: string; createdAt: string }>;
}

interface AdminAnalytics {
  userGrowth: Array<{ date: string; count: number }>;
  incidentTrend: Array<{ date: string; created: number; resolved: number }>;
}

function pretty(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const { token, user } = useAdminSession();
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<AdminDashboardData>("/admin/dashboard", token),
      apiRequest<AdminAnalytics>("/admin/analytics", token),
    ])
      .then(([dashboard, trends]) => {
        if (active) {
          setData(dashboard);
          setAnalytics(trends);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load administration data.");
      });
    return () => { active = false; };
  }, [token]);

  if (error) return <div role="alert" className="rounded-xl border border-rose-100 bg-white p-5 text-sm text-rose-700"><AlertCircle className="mr-2 inline" size={16} />{error}</div>;
  if (!data || !analytics) return <div role="status" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, index) => <div key={index} className="h-28 animate-pulse rounded-xl border border-[#e8e9ef] bg-white" />)}</div>;

  const cards = [
    { label: "Total users", value: data.users.total, note: `${data.users.active} active · ${data.users.inactive} inactive`, icon: Users, href: "/admin/users" },
    { label: "Departments", value: data.departments.total, note: "Across the university", icon: Building2, href: "/admin/departments" },
    { label: "Support teams", value: data.supportTeams.total, note: `${data.supportTeams.active} active`, icon: Headset, href: "/admin/support-teams" },
    { label: "Open incidents", value: data.incidents.open, note: `${data.slaBreaches} SLA breaches`, icon: TicketCheck, href: "/?view=Incidents&open=true" },
    { label: "Pending requests", value: data.pendingServiceRequests, note: "Awaiting fulfilment", icon: Boxes, href: "/?view=Service%20Requests&requestStatus=pending" },
    { label: "Assets", value: data.assets, note: "In inventory", icon: Boxes, href: "/?view=Assets" },
  ];

  return (
    <div>
      <div className="mb-6"><p className="text-xs font-medium text-[#9a9dab]">Administration</p><h2 className="mt-1 text-2xl font-bold tracking-tight">System overview</h2><p className="mt-1 text-sm text-[#858999]">Live statistics and account activity from UniDesk.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(({ label, value, note, icon: Icon, href }) => <Link key={label} href={href} className="rounded-xl border border-[#e8e9ef] bg-white p-4 transition hover:border-[#c7c3f4] hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]"><div className="flex items-center justify-between"><span className="text-xs font-medium text-[#858999]">{label}</span><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#eeedff] text-[#5b53d6]"><Icon size={16} /></span></div><p className="mt-4 text-3xl font-bold tracking-tight">{value}</p><p className="mt-1 text-xs text-[#9a9dab]">{note}</p></Link>)}
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5">
          <h3 className="text-sm font-bold">New account growth</h3><p className="mt-1 text-xs text-[#9a9dab]">Accounts created over the last 30 days</p>
          <div className="mt-4 h-[250px]">{analytics.userGrowth.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={analytics.userGrowth} onClick={(event) => { const date = event?.activeLabel; if (typeof date === "string") { const day = date.slice(0, 10); router.push(`/admin/users?createdFrom=${day}&createdTo=${day}`); } }}><defs><linearGradient id="admin-users" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#5b53d6" stopOpacity={0.2} /><stop offset="95%" stopColor="#5b53d6" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="#f0f1f5" vertical={false} /><XAxis dataKey="date" tickFormatter={(value: string) => new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#9a9dab" }} minTickGap={30} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#9a9dab" }} /><Tooltip /><Area type="monotone" dataKey="count" name="Accounts" stroke="#5b53d6" fill="url(#admin-users)" activeDot={{ r: 6, cursor: "pointer" }} /></AreaChart></ResponsiveContainer> : <p className="py-16 text-center text-sm text-[#9a9dab]">No account data in this period.</p>}</div>
          <nav aria-label="Account growth data links" className="sr-only">{analytics.userGrowth.map((point) => { const day = point.date.slice(0, 10); return <Link key={point.date} href={`/admin/users?createdFrom=${day}&createdTo=${day}`}>View {point.count} accounts created on {day}</Link>; })}</nav>
        </section>
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5">
          <h3 className="text-sm font-bold">Incident statistics</h3><p className="mt-1 text-xs text-[#9a9dab]">Open workload and current status counts</p>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">{data.incidents.byStatus.map((row) => <Link key={row.status} href={`/?view=Incidents&status=${row.status}`} className="rounded-lg bg-[#f8f8fb] p-3 transition hover:bg-[#efeffd] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]"><span className="flex items-center gap-2 text-xs text-[#858999]"><TicketCheck size={14} />{pretty(row.status)}</span><strong className="mt-2 block text-xl">{row.count}</strong></Link>)}</div>
          <h4 className="mb-3 mt-6 text-xs font-bold uppercase tracking-wider text-[#9a9dab]">Role distribution</h4>
          <div className="space-y-3">{data.roleDistribution.map((row) => { const content = <><div className="mb-1 flex justify-between text-xs"><span>{pretty(row.role)}</span><span className="font-semibold">{row.count}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-[#eff0f5]"><div className="h-full rounded-full bg-[#7169dc]" style={{ width: `${data.users.total ? (row.count / data.users.total) * 100 : 0}%` }} /></div></>; return row.role === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN" ? <div key={row.role} aria-label="Super Admin account count"><span className="mb-1 block text-xs">{pretty(row.role)} · restricted</span><div className="h-1.5 overflow-hidden rounded-full bg-[#eff0f5]"><div className="h-full rounded-full bg-[#7169dc]" style={{ width: `${data.users.total ? (row.count / data.users.total) * 100 : 0}%` }} /></div></div> : <Link key={row.role} href={`/admin/users?role=${row.role}`} className="block rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]">{content}</Link>; })}</div>
        </section>
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Department distribution</h3><div className="mt-4 space-y-3">{data.departments.distribution.length ? data.departments.distribution.map((department) => <Link key={department.id} href={`/admin/departments/${department.id}`} className="flex items-center justify-between border-b border-[#eff0f4] pb-3 last:border-0 hover:text-[#5149c8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]"><span className="text-sm font-medium">{department.name}</span><span className="text-xs text-[#858999]">{department._count.users} users · {department._count.incidents} incidents</span></Link>) : <p className="text-sm text-[#9a9dab]">No departments configured.</p>}</div></section>
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Recent accounts</h3><div className="mt-4 space-y-3">{data.recentUsers.length ? data.recentUsers.map((account) => <Link href={`/admin/users/${account.id}`} key={account.id} className="flex items-center justify-between border-b border-[#eff0f4] pb-3 last:border-0 hover:text-[#5149c8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]"><div><p className="text-sm font-semibold">{account.firstName} {account.lastName}</p><p className="text-xs text-[#9a9dab]">{account.email}</p></div><div className="text-right"><p className="text-xs">{pretty(account.role)}</p><p className="mt-1 text-[10px] text-[#9a9dab]">{new Date(account.createdAt).toLocaleDateString()}</p></div></Link>) : <p className="text-sm text-[#9a9dab]">No accounts yet.</p>}</div></section>
      </div>
      <section className="mt-4 rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Recent administrative activity</h3><div className="mt-4 space-y-3">{data.recentActivities.length ? data.recentActivities.map((event) => {
        const href = event.entityId && event.entityType.toLowerCase().includes("incident")
          ? `/?view=Incidents&incidentId=${event.entityId}`
          : event.entityId && event.entityType.toLowerCase().includes("user")
            ? `/admin/users/${event.entityId}`
            : event.entityId && event.entityType.toLowerCase().includes("department")
              ? `/admin/departments/${event.entityId}`
              : event.entityId && event.entityType.toLowerCase().includes("team")
                ? `/admin/support-teams/${event.entityId}`
                  : event.entityId && event.entityType.toLowerCase().includes("asset")
                    ? `/?view=Assets&assetId=${event.entityId}`
                    : event.entityId && event.entityType.toLowerCase().includes("servicerequest")
                      ? `/?view=Service%20Requests&requestId=${event.entityId}`
                  : null;
        const content = <div className="flex items-start justify-between gap-4 border-b border-[#eff0f4] pb-3 last:border-0"><div><p className="text-sm font-medium">{pretty(event.action)}</p><p className="mt-1 text-xs text-[#9a9dab]">{event.actor ? `${event.actor.firstName} ${event.actor.lastName}` : "System"} · {event.entityType}</p></div><time className="shrink-0 text-[11px] text-[#9a9dab]">{new Date(event.createdAt).toLocaleString()}</time></div>;
        return href ? <Link key={event.id} href={href} className="block hover:text-[#5149c8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]">{content}</Link> : <div key={event.id}>{content}</div>;
      }) : <p className="text-sm text-[#9a9dab]">No administrative activity recorded.</p>}</div></section>
    </div>
  );
}
