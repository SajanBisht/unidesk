"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, LoaderCircle, UserPlus } from "lucide-react";
import { apiRequest, UserPage } from "@/lib/api";
import { useAdminSession } from "../../layout";

interface TeamDetails {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  leadId: string | null;
  lead: { id: string; firstName: string; lastName: string } | null;
  members: Array<{ id: string; userId: string; role: string; user: { firstName: string; lastName: string; email: string } }>;
  incidents: Array<{ id: string; number: string; title: string; status: string; priority: string; assignee: { firstName: string; lastName: string } | null }>;
  workload: number;
}

export default function SupportTeamDetailsPage() {
  const { token } = useAdminSession();
  const params = useParams<{ id: string }>();
  const [team, setTeam] = useState<TeamDetails | null>(null);
  const [technicians, setTechnicians] = useState<UserPage["items"]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [details, users] = await Promise.all([
        apiRequest<TeamDetails>(`/support-teams/${params.id}`, token),
        apiRequest<UserPage>("/users?role=TECHNICIAN&isActive=true&pageSize=100", token),
      ]);
      setTeam(details);
      setTechnicians(users.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load support team.");
    }
  }, [params.id, token]);
  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (team?.isActive && form.get("isActive") !== "on" && !window.confirm("Deactivate this team? Existing incidents and memberships will be preserved.")) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/support-teams/${params.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          description: String(form.get("description") ?? ""),
          leadId: String(form.get("leadId") ?? "") || null,
          isActive: form.get("isActive") === "on",
        }),
      });
      setNotice("Support team updated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update team.");
    } finally {
      setSaving(false);
    }
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/support-teams/${params.id}/members`, token, {
        method: "POST",
        body: JSON.stringify({ userId: String(form.get("userId") ?? "") }),
      });
      setNotice("Technician added to the team.");
      formElement.reset();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to add technician.");
    } finally {
      setSaving(false);
    }
  }

  async function removeMember(userId: string) {
    if (!window.confirm("Remove this technician from the team? Existing incident history is preserved.")) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/support-teams/${params.id}/members/${userId}`, token, { method: "DELETE" });
      setNotice("Technician removed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to remove technician.");
    } finally {
      setSaving(false);
    }
  }

  if (!team && !error) return <div role="status" className="py-20 text-center"><LoaderCircle className="mx-auto animate-spin text-[#777b8c]" size={22} /></div>;
  if (error && !team) return <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error}</p>;
  if (!team) return null;

  return (
    <div>
      <Link href="/admin/support-teams" className="inline-flex items-center gap-2 text-xs font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={15} /> Support teams</Link>
      <h2 className="mt-3 text-2xl font-bold">{team.name}</h2><p className="mt-1 text-sm text-[#858999]">{team.workload} incidents in workload</p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      <form onSubmit={update} className="mt-5 grid gap-3 rounded-xl border border-[#e8e9ef] bg-white p-5 sm:grid-cols-2"><label className="text-xs font-semibold">Name<input name="name" required maxLength={120} defaultValue={team.name} className="form-input" /></label><label className="text-xs font-semibold">Description<input name="description" maxLength={1000} defaultValue={team.description ?? ""} className="form-input" /></label><label className="text-xs font-semibold">Team lead<select name="leadId" defaultValue={team.leadId ?? ""} className="form-input"><option value="">No lead</option>{team.members.map((member) => <option key={member.userId} value={member.userId}>{member.user.firstName} {member.user.lastName}</option>)}</select></label><label className="flex items-center gap-2 text-xs font-semibold"><input name="isActive" type="checkbox" defaultChecked={team.isActive} /> Active team</label><div><button disabled={saving} className="rounded-lg bg-[#5b53d6] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save changes"}</button></div></form>
      <section className="mt-4 rounded-xl border border-[#e8e9ef] bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-sm font-bold">Team members</h3><form onSubmit={addMember} className="flex gap-2"><label className="sr-only" htmlFor="add-technician">Add technician</label><select required name="userId" id="add-technician" className="h-9 max-w-[240px] rounded-lg border px-2 text-xs"><option value="">Select technician</option>{technicians.filter((user) => !team.members.some((member) => member.userId === user.id)).map((user) => <option key={user.id} value={user.id}>{user.firstName} {user.lastName} · {user.email}</option>)}</select><button disabled={saving || !team.isActive} className="inline-flex items-center gap-2 rounded-lg border px-3 text-xs font-semibold disabled:opacity-50"><UserPlus size={14} /> Add</button></form></div><div className="mt-4 space-y-2">{team.members.length ? team.members.map((member) => <div key={member.id} className="flex items-center justify-between border-b border-[#eff0f4] pb-2 text-xs last:border-0"><span><strong>{member.user.firstName} {member.user.lastName}</strong><span className="ml-2 text-[#9a9dab]">{member.user.email}</span>{member.role === "LEAD" && <span className="ml-2 rounded bg-[#eeedff] px-2 py-1 text-[10px] font-semibold text-[#5149c8]">Lead</span>}</span><button disabled={saving} onClick={() => void removeMember(member.userId)} className="rounded border px-2 py-1 text-rose-700 disabled:opacity-50">Remove</button></div>) : <p className="text-xs text-[#9a9dab]">No active team members.</p>}</div></section>
      <section className="mt-4 rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Assigned incidents</h3><div className="mt-3 space-y-2">{team.incidents.length ? team.incidents.map((incident) => <p key={incident.id} className="flex flex-wrap justify-between gap-2 border-b border-[#eff0f4] pb-2 text-xs"><span><strong>{incident.number}</strong> · {incident.title}</span><span>{incident.status} · {incident.priority}{incident.assignee ? ` · ${incident.assignee.firstName} ${incident.assignee.lastName}` : ""}</span></p>) : <p className="text-xs text-[#9a9dab]">No incidents assigned to this team.</p>}</div></section>
    </div>
  );
}
