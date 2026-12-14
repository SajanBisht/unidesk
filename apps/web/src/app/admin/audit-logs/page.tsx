"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useAdminSession } from "../layout";

interface AuditPage {
  items: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    metadata: unknown;
    createdAt: string;
    actor: { firstName: string; lastName: string; email: string; role: string } | null;
  }>;
  total: number;
  page: number;
  pageSize: number;
}

export default function AuditLogsPage() {
  const { token } = useAdminSession();
  const [data, setData] = useState<AuditPage | null>(null);
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "25" });
      if (action) params.set("action", action);
      setData(await apiRequest<AuditPage>(`/admin/audit-logs?${params}`, token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load audit history.");
    } finally {
      setLoading(false);
    }
  }, [action, page, token]);
  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setAction(search.trim());
  }

  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / 25));
  return (
    <div>
      <div className="mb-5"><p className="text-xs text-[#9a9dab]">Administration</p><h2 className="mt-1 text-2xl font-bold">Audit logs</h2><p className="mt-1 text-sm text-[#858999]">Read-only record of privileged and administrative activity.</p></div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">
        <form onSubmit={filter} className="flex gap-2 border-b border-[#eff0f4] p-4"><label className="relative max-w-md flex-1"><span className="sr-only">Filter by action</span><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a1a4b1]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter by action" className="h-9 w-full rounded-lg border border-[#e5e6ed] pl-9 pr-3 text-xs" /></label><button className="rounded-lg border px-3 text-xs font-semibold text-[#5149c8]">Filter</button></form>
        {loading ? <div role="status" className="p-6"><LoaderCircle className="animate-spin text-[#777b8c]" size={20} /></div> : data?.items.length ? <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left"><thead><tr className="h-10 border-b bg-[#fafbfc] text-[10px] uppercase tracking-wider text-[#9a9dab]"><th className="px-5">Action</th><th>Actor</th><th>Target</th><th>Details</th><th>Timestamp</th></tr></thead><tbody>{data.items.map((row) => <tr key={row.id} className="border-b text-xs last:border-0"><td className="px-5 py-3 font-semibold">{row.action.replaceAll("_", " ")}</td><td>{row.actor ? <>{row.actor.firstName} {row.actor.lastName}<span className="mt-0.5 block text-[10px] text-[#9a9dab]">{row.actor.email}</span></> : "System"}</td><td>{row.entityType}{row.entityId ? <span className="ml-1 text-[#9a9dab]">{row.entityId}</span> : ""}</td><td className="max-w-[260px] truncate pr-3 text-[#777b8c]">{row.metadata ? JSON.stringify(row.metadata) : "—"}</td><td className="pr-5">{new Date(row.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div> : <p className="p-10 text-center text-sm text-[#9a9dab]">No audit records match this filter.</p>}
        <div className="flex items-center justify-between border-t border-[#eff0f4] px-5 py-3 text-xs"><span className="text-[#858999]">{data?.total ?? 0} records</span><div className="flex items-center gap-3"><button disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="rounded border px-3 py-1.5 disabled:opacity-40">Previous</button><span>Page {page} of {pageCount}</span><button disabled={page >= pageCount || loading} onClick={() => setPage((value) => value + 1)} className="rounded border px-3 py-1.5 disabled:opacity-40">Next</button></div></div>
      </section>
    </div>
  );
}
