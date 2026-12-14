"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Headset, LoaderCircle, Plus } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useAdminSession } from "../layout";

interface Team {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  lead: { id: string; firstName: string; lastName: string } | null;
  members: Array<{ id: string; userId: string; user: { firstName: string; lastName: string } }>;
  memberCount: number;
  workload: number;
}

export default function SupportTeamsPage() {
  const { token } = useAdminSession();
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setTeams(await apiRequest<Team[]>("/support-teams", token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load support teams.");
    } finally {
      setLoading(false);
    }
  }, [token]);
  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      await apiRequest("/support-teams", token, {
        method: "POST",
        body: JSON.stringify({ name: String(form.get("name") ?? ""), description: String(form.get("description") ?? "") || undefined }),
      });
      formElement.reset();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create support team.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="mb-5"><p className="text-xs text-[#9a9dab]">Administration</p><h2 className="mt-1 text-2xl font-bold">Support teams</h2><p className="mt-1 text-sm text-[#858999]">Manage technician memberships, team leads, and operational workload.</p></div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <section className="mb-4 rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Create support team</h3><form onSubmit={create} className="mt-4 grid gap-3 sm:grid-cols-[1fr_2fr_auto]"><label className="text-xs font-semibold">Team name<input name="name" required minLength={2} maxLength={120} className="form-input" /></label><label className="text-xs font-semibold">Description<input name="description" maxLength={1000} className="form-input" /></label><button disabled={saving} className="mt-auto inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#5b53d6] px-4 text-xs font-semibold text-white disabled:opacity-50">{saving ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}Create team</button></form></section>
      <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">{loading ? <div role="status" className="p-6"><LoaderCircle className="animate-spin text-[#777b8c]" size={20} /></div> : teams.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left"><thead><tr className="h-10 border-b bg-[#fafbfc] text-[10px] uppercase tracking-wider text-[#9a9dab]"><th className="px-5">Team</th><th>Lead</th><th>Technicians</th><th>Incident workload</th><th>Status</th></tr></thead><tbody>{teams.map((team) => <tr key={team.id} className="h-14 border-b text-xs last:border-0"><td className="px-5"><Link href={`/admin/support-teams/${team.id}`} className="inline-flex items-center gap-2 font-semibold text-[#5149c8] hover:underline"><Headset size={14} />{team.name}</Link><span className="mt-1 block max-w-sm truncate text-[11px] text-[#9a9dab]">{team.description}</span></td><td>{team.lead ? `${team.lead.firstName} ${team.lead.lastName}` : "Not assigned"}</td><td>{team.memberCount}</td><td>{team.workload}</td><td>{team.isActive ? "Active" : "Inactive"}</td></tr>)}</tbody></table></div> : <p className="p-10 text-center text-sm text-[#9a9dab]">No support teams. Create a team above.</p>}</section>
    </div>
  );
}
