"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Search, UserPlus } from "lucide-react";
import { apiRequest, UserPage } from "@/lib/api";
import { useAdminSession } from "../layout";

const roles = ["STUDENT", "FACULTY", "TECHNICIAN", "ADMINISTRATOR", "SUPER_ADMIN"];

function label(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function AdminUsersPage() {
  const { token, user: actor } = useAdminSession();
  const [data, setData] = useState<UserPage | null>(null);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [isActive, setIsActive] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "20", sortBy, sortOrder });
      if (search) params.set("search", search);
      if (role) params.set("role", role);
      if (departmentId) params.set("departmentId", departmentId);
      if (isActive) params.set("isActive", isActive);
      const result = await apiRequest<UserPage>(`/users?${params}`, token);
      setData(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load users.");
    } finally {
      setLoading(false);
    }
  }, [departmentId, isActive, page, role, search, sortBy, sortOrder, token]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  useEffect(() => {
    let active = true;
    void apiRequest<Array<{ id: string; name: string }>>("/departments", token)
      .then((items) => { if (active) setDepartments(items); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load departments."); });
    return () => { active = false; };
  }, [token]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchText.trim());
  }

  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 20));
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs text-[#9a9dab]">Administration</p><h2 className="mt-1 text-2xl font-bold">Users</h2><p className="mt-1 text-sm text-[#858999]">Provision, review, and manage account access.</p></div><Link href="/admin/users/new" className="inline-flex items-center gap-2 rounded-lg bg-[#5b53d6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#4d45c3]"><UserPlus size={16} /> Create user</Link></div>
      {error && <p role="alert" className="mb-4 rounded-lg border border-rose-100 bg-white p-3 text-sm text-rose-700">{error}</p>}
      <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">
        <form onSubmit={submitSearch} className="flex flex-wrap items-center gap-2 border-b border-[#eff0f4] p-4">
          <label className="relative min-w-[200px] flex-1"><span className="sr-only">Search users</span><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a1a4b1]" /><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Name, email, or institutional ID" className="h-9 w-full rounded-lg border border-[#e5e6ed] pl-9 pr-3 text-xs outline-none focus:border-[#7770dc]" /></label>
          <button className="h-9 rounded-lg border border-[#e5e6ed] px-3 text-xs font-semibold text-[#5149c8]">Search</button>
          <label className="sr-only" htmlFor="user-role-filter">Filter by role</label><select id="user-role-filter" value={role} onChange={(event) => { setRole(event.target.value); setPage(1); }} className="h-9 rounded-lg border border-[#e5e6ed] bg-white px-2 text-xs"><option value="">All roles</option>{roles.filter((value) => actor.role === "SUPER_ADMIN" || value !== "SUPER_ADMIN").map((value) => <option key={value} value={value}>{label(value)}</option>)}</select>
          <label className="sr-only" htmlFor="user-department-filter">Filter by department</label><select id="user-department-filter" value={departmentId} onChange={(event) => { setDepartmentId(event.target.value); setPage(1); }} className="h-9 rounded-lg border border-[#e5e6ed] bg-white px-2 text-xs"><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select>
          <label className="sr-only" htmlFor="user-status-filter">Filter by account status</label><select id="user-status-filter" value={isActive} onChange={(event) => { setIsActive(event.target.value); setPage(1); }} className="h-9 rounded-lg border border-[#e5e6ed] bg-white px-2 text-xs"><option value="">All statuses</option><option value="true">Active</option><option value="false">Inactive</option></select>
          <label className="sr-only" htmlFor="user-sort">Sort users by</label><select id="user-sort" value={sortBy} onChange={(event) => { setSortBy(event.target.value); setPage(1); }} className="h-9 rounded-lg border border-[#e5e6ed] bg-white px-2 text-xs"><option value="name">Name</option><option value="email">Email</option><option value="role">Role</option><option value="createdAt">Created date</option></select>
          <button type="button" aria-label={`Sort ${sortOrder === "asc" ? "ascending" : "descending"}`} onClick={() => setSortOrder((value) => value === "asc" ? "desc" : "asc")} className="h-9 rounded-lg border border-[#e5e6ed] px-3 text-xs">{sortOrder === "asc" ? "↑" : "↓"}</button>
        </form>
        {loading ? <div role="status" className="space-y-2 p-5"><div className="h-10 animate-pulse rounded bg-[#f4f4f8]" /><div className="h-10 animate-pulse rounded bg-[#f4f4f8]" /><div className="h-10 animate-pulse rounded bg-[#f4f4f8]" /></div> : data?.items.length ? <div className="overflow-x-auto"><table className="w-full min-w-[940px] text-left"><thead><tr className="h-10 border-b bg-[#fafbfc] text-[10px] font-semibold uppercase tracking-wider text-[#9a9dab]"><th className="px-5">User</th><th>Institutional ID</th><th>Role</th><th>Department</th><th>Status</th><th>Email verified</th><th>Created</th></tr></thead><tbody>{data.items.map((account) => <tr key={account.id} className="h-14 border-b text-xs last:border-0"><td className="px-5"><Link href={`/admin/users/${account.id}`} className="font-semibold text-[#5149c8] hover:underline">{account.firstName} {account.lastName}</Link><span className="mt-0.5 block text-[11px] text-[#9a9dab]">{account.email}</span></td><td>{account.institutionalId ?? "—"}</td><td>{label(account.role)}</td><td>{account.department?.name ?? "—"}</td><td><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${account.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{account.isActive ? "Active" : "Inactive"}</span></td><td>{account.emailVerifiedAt ? new Date(account.emailVerifiedAt).toLocaleDateString() : "Not verified"}</td><td>{account.createdAt ? new Date(account.createdAt).toLocaleDateString() : "—"}</td></tr>)}</tbody></table></div> : <div className="p-12 text-center"><p className="text-sm font-semibold">No users found</p><p className="mt-1 text-xs text-[#9a9dab]">Try changing or clearing the filters.</p></div>}
        <div className="flex items-center justify-between border-t border-[#eff0f4] px-5 py-3 text-xs"><span className="text-[#858999]">{data ? `${data.total} total users` : " "}</span><div className="flex items-center gap-3"><button disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="rounded border px-3 py-1.5 disabled:opacity-40">Previous</button><span>Page {page} of {pages}</span><button disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)} className="rounded border px-3 py-1.5 disabled:opacity-40">Next</button></div></div>
      </section>
    </div>
  );
}
