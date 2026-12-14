"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Building2, LoaderCircle, Plus } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useAdminSession } from "../layout";

interface Department {
  id: string;
  name: string;
  code: string;
  type: string;
  isActive: boolean;
  _count: { users: number; incidents: number };
}

export default function DepartmentsPage() {
  const { token } = useAdminSession();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setDepartments(await apiRequest<Department[]>("/departments", token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load departments.");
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
      await apiRequest("/departments", token, {
        method: "POST",
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          code: String(form.get("code") ?? ""),
          type: String(form.get("type") ?? "ACADEMIC"),
        }),
      });
      formElement.reset();
      setNotice("Department created.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create department.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(department: Department) {
    const action = department.isActive ? "Deactivate" : "Reactivate";
    if (!window.confirm(`${action} ${department.name}?`)) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/departments/${department.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !department.isActive }),
      });
      setNotice(`${department.name} ${department.isActive ? "deactivated" : "reactivated"}. Existing records are preserved.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Unable to ${action.toLowerCase()} department.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="mb-5"><p className="text-xs text-[#9a9dab]">Administration</p><h2 className="mt-1 text-2xl font-bold">Departments</h2><p className="mt-1 text-sm text-[#858999]">Manage organization units without deleting historical records.</p></div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      <section className="mb-4 rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Add department</h3><form onSubmit={create} className="mt-4 grid gap-3 sm:grid-cols-[1.4fr_.6fr_1fr_auto]"><label className="text-xs font-semibold">Name<input required name="name" minLength={2} maxLength={120} className="form-input" /></label><label className="text-xs font-semibold">Code<input required name="code" minLength={2} maxLength={20} className="form-input" /></label><label className="text-xs font-semibold">Type<select name="type" className="form-input"><option value="ACADEMIC">Academic</option><option value="IT">IT</option><option value="ADMINISTRATIVE">Administrative</option></select></label><button disabled={saving} className="mt-auto inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#5b53d6] px-4 text-xs font-semibold text-white disabled:opacity-50">{saving ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}Create</button></form></section>
      <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">
        {loading ? <div role="status" className="p-6"><LoaderCircle className="animate-spin text-[#777b8c]" size={20} /></div> : departments.length ? <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left"><thead><tr className="h-10 border-b bg-[#fafbfc] text-[10px] uppercase tracking-wider text-[#9a9dab]"><th className="px-5">Department</th><th>Type</th><th>Users</th><th>Incidents</th><th>Status</th><th /></tr></thead><tbody>{departments.map((department) => <tr key={department.id} className="h-14 border-b text-xs last:border-0"><td className="px-5"><Link href={`/admin/departments/${department.id}`} className="inline-flex items-center gap-2 font-semibold text-[#5149c8] hover:underline"><Building2 size={14} />{department.name}</Link><span className="ml-2 text-[#9a9dab]">{department.code}</span></td><td>{department.type}</td><td>{department._count.users}</td><td>{department._count.incidents}</td><td>{department.isActive ? "Active" : "Inactive"}</td><td className="pr-5 text-right"><button disabled={saving} onClick={() => void toggle(department)} className="rounded border px-3 py-1.5 font-semibold disabled:opacity-50">{department.isActive ? "Deactivate" : "Reactivate"}</button></td></tr>)}</tbody></table></div> : <p className="p-10 text-center text-sm text-[#9a9dab]">No departments yet. Create one above.</p>}
      </section>
    </div>
  );
}
