"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, LoaderCircle } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useAdminSession } from "../../layout";

interface DepartmentDetails {
  id: string;
  name: string;
  code: string;
  type: string;
  isActive: boolean;
  users: Array<{ id: string; firstName: string; lastName: string; email: string; role: string; isActive: boolean }>;
  incidents: Array<{ id: string; number: string; title: string; status: string; priority: string; createdAt: string }>;
  assignedAssets: Array<{ id: string; assetTag: string; name: string; status: string }>;
}

export default function DepartmentDetailsPage() {
  const { token } = useAdminSession();
  const params = useParams<{ id: string }>();
  const [department, setDepartment] = useState<DepartmentDetails | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      setDepartment(await apiRequest<DepartmentDetails>(`/departments/${params.id}`, token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load department.");
    }
  }, [params.id, token]);
  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (department?.isActive && form.get("isActive") !== "on" && !window.confirm("Deactivate this department? Existing users and records will be preserved.")) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/departments/${params.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          code: String(form.get("code") ?? ""),
          type: String(form.get("type") ?? ""),
          isActive: form.get("isActive") === "on",
        }),
      });
      setNotice("Department updated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update department.");
    } finally {
      setSaving(false);
    }
  }

  if (!department && !error) return <div role="status" className="py-20 text-center"><LoaderCircle className="mx-auto animate-spin text-[#777b8c]" size={22} /></div>;
  if (error && !department) return <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error}</p>;
  if (!department) return null;

  return (
    <div>
      <Link href="/admin/departments" className="inline-flex items-center gap-2 text-xs font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={15} /> Departments</Link>
      <h2 className="mt-3 text-2xl font-bold">{department.name}</h2>
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      <form onSubmit={save} className="mt-5 grid gap-3 rounded-xl border border-[#e8e9ef] bg-white p-5 sm:grid-cols-2"><label className="text-xs font-semibold">Name<input name="name" required maxLength={120} defaultValue={department.name} className="form-input" /></label><label className="text-xs font-semibold">Code<input name="code" required maxLength={20} defaultValue={department.code} className="form-input" /></label><label className="text-xs font-semibold">Type<select name="type" defaultValue={department.type} className="form-input"><option value="ACADEMIC">Academic</option><option value="IT">IT</option><option value="ADMINISTRATIVE">Administrative</option></select></label><label className="flex items-center gap-2 text-xs font-semibold"><input name="isActive" type="checkbox" defaultChecked={department.isActive} /> Active</label><div><button disabled={saving} className="rounded-lg bg-[#5b53d6] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save changes"}</button></div></form>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Users ({department.users.length})</h3><div className="mt-3 space-y-2">{department.users.length ? department.users.map((user) => <p key={user.id} className="flex justify-between gap-3 border-b pb-2 text-xs"><span>{user.firstName} {user.lastName} · {user.email}</span><span>{user.role.replaceAll("_", " ")}{user.isActive ? "" : " · inactive"}</span></p>) : <p className="text-xs text-[#9a9dab]">No users.</p>}</div></section>
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Incidents ({department.incidents.length})</h3><div className="mt-3 space-y-2">{department.incidents.length ? department.incidents.map((incident) => <p key={incident.id} className="flex justify-between gap-3 border-b pb-2 text-xs"><span><strong>{incident.number}</strong> · {incident.title}</span><span>{incident.status} · {incident.priority}</span></p>) : <p className="text-xs text-[#9a9dab]">No incidents.</p>}</div></section>
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Assigned assets ({department.assignedAssets.length})</h3><div className="mt-3 space-y-2">{department.assignedAssets.length ? department.assignedAssets.map((asset) => <p key={asset.id} className="border-b pb-2 text-xs"><strong>{asset.assetTag}</strong> · {asset.name} · {asset.status}</p>) : <p className="text-xs text-[#9a9dab]">No assigned assets.</p>}</div></section>
      </div>
    </div>
  );
}
