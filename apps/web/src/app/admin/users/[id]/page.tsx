"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, LoaderCircle, Mail, ShieldAlert } from "lucide-react";
import { apiRequest, User } from "@/lib/api";
import { useAdminSession } from "../../layout";

interface UserDetails extends User {
  incidents: Array<{ id: string; number: string; title: string; status: string; createdAt: string }>;
  serviceRequests: Array<{ id: string; number: string; status: string; createdAt: string; item: { name: string } }>;
  assetAssignments: Array<{ id: string; assignedAt: string; asset: { assetTag: string; name: string; status: string } }>;
  auditLogs: Array<{ id: string; action: string; entityType: string; createdAt: string }>;
}

function pretty(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function AdminUserDetailsPage() {
  const { token, user: actor } = useAdminSession();
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [user, setUser] = useState<UserDetails | null>(null);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string; isActive: boolean }>>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [account, departmentRows] = await Promise.all([
        apiRequest<UserDetails>(`/users/${id}`, token),
        apiRequest<Array<{ id: string; name: string; isActive: boolean }>>("/departments", token),
      ]);
      setUser(account);
      setDepartments(departmentRows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load account details.");
    } finally {
      setLoading(false);
    }
  }, [id, token]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const form = new FormData(event.currentTarget);
    const body = {
      firstName: String(form.get("firstName") ?? ""),
      lastName: String(form.get("lastName") ?? ""),
      email: String(form.get("email") ?? ""),
      institutionalId: String(form.get("institutionalId") ?? "") || null,
      role: String(form.get("role") ?? user.role),
      departmentId: String(form.get("departmentId") ?? "") || null,
    };
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/users/${id}`, token, { method: "PATCH", body: JSON.stringify(body) });
      setNotice("Account details saved.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update account.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate() {
    if (!user || !window.confirm(`Deactivate ${user.firstName} ${user.lastName}? Their active sessions will be invalidated.`)) return;
    const reason = window.prompt("Reason for deactivation (optional):")?.trim();
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/users/${id}/deactivate`, token, {
        method: "PATCH",
        body: JSON.stringify(reason ? { reason } : {}),
      });
      setNotice("Account deactivated and active sessions invalidated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to deactivate account.");
    } finally {
      setSaving(false);
    }
  }

  async function reactivate() {
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/users/${id}/reactivate`, token, { method: "PATCH" });
      setNotice("Account reactivated. The user must sign in again.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to reactivate account.");
    } finally {
      setSaving(false);
    }
  }

  async function sendReset() {
    if (!user || !window.confirm(`Send a password reset email to ${user.email}?`)) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<{ message: string }>(`/users/${id}/password-reset`, token, { method: "POST" });
      setNotice(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Password reset email was not accepted.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div role="status" className="flex items-center justify-center py-24 text-[#777b8c]"><LoaderCircle className="animate-spin" size={22} aria-label="Loading user" /></div>;
  if (error && !user) return <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error}</p>;
  if (!user) return <p className="text-sm text-[#858999]">Account not found.</p>;

  return (
    <div>
      <Link href="/admin/users" className="inline-flex items-center gap-2 text-xs font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={15} /> Users</Link>
      <div className="mb-5 mt-3 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs text-[#9a9dab]">User account</p><h2 className="mt-1 text-2xl font-bold">{user.firstName} {user.lastName}</h2><p className="mt-1 text-sm text-[#858999]">{user.email}</p></div><div className="flex gap-2">{user.isActive ? <button disabled={saving} onClick={() => void deactivate()} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">Deactivate</button> : <button disabled={saving} onClick={() => void reactivate()} className="rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700 disabled:opacity-50">Reactivate</button>}<button disabled={saving || !user.isActive} onClick={() => void sendReset()} className="inline-flex items-center gap-2 rounded-lg bg-[#5b53d6] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><Mail size={14} /> Send reset email</button></div></div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      {!user.isActive && <p className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><ShieldAlert size={16} /> This account is inactive and cannot authenticate.</p>}
      <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Account information</h3><form onSubmit={save} className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-xs font-semibold">First name<input name="firstName" required maxLength={80} defaultValue={user.firstName} className="form-input" /></label>
        <label className="text-xs font-semibold">Last name<input name="lastName" required maxLength={80} defaultValue={user.lastName} className="form-input" /></label>
        <label className="text-xs font-semibold">Email<input name="email" required type="email" maxLength={254} defaultValue={user.email} className="form-input" /></label>
        <label className="text-xs font-semibold">Institutional ID<input name="institutionalId" maxLength={80} defaultValue={user.institutionalId ?? ""} className="form-input" /></label>
        <label className="text-xs font-semibold">Role<select name="role" defaultValue={user.role} className="form-input">{["STUDENT", "FACULTY", "TECHNICIAN", "ADMINISTRATOR", ...(actor.role === "SUPER_ADMIN" ? ["SUPER_ADMIN"] : [])].map((role) => <option key={role} value={role}>{pretty(role)}</option>)}</select></label>
        <label className="text-xs font-semibold">Department<select name="departmentId" defaultValue={user.department?.id ?? ""} className="form-input"><option value="">No department</option>{departments.filter((department) => department.isActive || department.id === user.department?.id).map((department) => <option key={department.id} value={department.id}>{department.name}{department.isActive ? "" : " (inactive)"}</option>)}</select></label>
        <div className="sm:col-span-2"><button disabled={saving} className="rounded-lg bg-[#5b53d6] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save changes"}</button></div>
      </form><dl className="mt-5 grid gap-3 border-t border-[#eff0f4] pt-4 text-xs sm:grid-cols-3"><div><dt className="text-[#9a9dab]">Created</dt><dd className="mt-1 font-medium">{user.createdAt ? new Date(user.createdAt).toLocaleString() : "—"}</dd></div><div><dt className="text-[#9a9dab]">Last login</dt><dd className="mt-1 font-medium">{user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : "Never"}</dd></div><div><dt className="text-[#9a9dab]">Email verification</dt><dd className="mt-1 font-medium">{user.emailVerifiedAt ? new Date(user.emailVerifiedAt).toLocaleString() : "Not verified"}</dd></div></dl></section>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Recent incidents</h3><div className="mt-3 space-y-2">{user.incidents.length ? user.incidents.map((incident) => <p key={incident.id} className="flex justify-between gap-3 border-b border-[#eff0f4] pb-2 text-xs"><span><strong>{incident.number}</strong> · {incident.title}</span><span className="shrink-0">{pretty(incident.status)}</span></p>) : <p className="text-xs text-[#9a9dab]">No incidents.</p>}</div></section>
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Recent service requests</h3><div className="mt-3 space-y-2">{user.serviceRequests.length ? user.serviceRequests.map((request) => <p key={request.id} className="flex justify-between gap-3 border-b border-[#eff0f4] pb-2 text-xs"><span><strong>{request.number}</strong> · {request.item.name}</span><span>{pretty(request.status)}</span></p>) : <p className="text-xs text-[#9a9dab]">No service requests.</p>}</div></section>
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Active asset assignments</h3><div className="mt-3 space-y-2">{user.assetAssignments.length ? user.assetAssignments.map((assignment) => <p key={assignment.id} className="border-b border-[#eff0f4] pb-2 text-xs"><strong>{assignment.asset.assetTag}</strong> · {assignment.asset.name} · {pretty(assignment.asset.status)}</p>) : <p className="text-xs text-[#9a9dab]">No active assignments.</p>}</div></section>
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Recent administrative activity</h3><div className="mt-3 space-y-2">{user.auditLogs.length ? user.auditLogs.map((activity) => <p key={activity.id} className="flex justify-between gap-3 border-b border-[#eff0f4] pb-2 text-xs"><span>{pretty(activity.action)} · {activity.entityType}</span><time className="shrink-0 text-[#9a9dab]">{new Date(activity.createdAt).toLocaleString()}</time></p>) : <p className="text-xs text-[#9a9dab]">No activity recorded.</p>}</div></section>
      </div>
    </div>
  );
}
