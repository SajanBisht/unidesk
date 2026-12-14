"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, LoaderCircle, Save } from "lucide-react";
import { apiRequest, AssetCategory, UserPage } from "@/lib/api";
import { useAdminSession } from "../../layout";

interface Department {
  id: string;
  name: string;
  isActive: boolean;
}

interface AssetDetails {
  id: string;
  assetTag: string;
  name: string;
  categoryId: string;
  category: { id: string; name: string };
  serialNumber: string | null;
  status: string;
  location: string | null;
  purchaseDate: string | null;
  warrantyEnd: string | null;
  assignments: Array<{
    id: string;
    assignedAt: string;
    returnedAt: string | null;
    notes: string | null;
    assignee: {
      id: string;
      firstName: string;
      lastName: string;
      email: string;
      role: string;
      department: { id: string; name: string } | null;
    };
  }>;
  histories: Array<{ id: string; action: string; details: string | null; createdAt: string }>;
}

interface AssignableUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  department?: { id?: string; name: string } | null;
}

const statuses = ["AVAILABLE", "MAINTENANCE", "RETIRED", "LOST"];

function pretty(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function dateInput(value: string | null) {
  return value ? value.slice(0, 10) : "";
}

export default function AdminAssetDetailsPage() {
  const { token } = useAdminSession();
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [asset, setAsset] = useState<AssetDetails | null>(null);
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<AssignableUser[]>([]);
  const [departmentId, setDepartmentId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [assetRow, categoryRows, departmentRows] = await Promise.all([
        apiRequest<AssetDetails>(`/assets/admin/${id}`, token),
        apiRequest<AssetCategory[]>("/assets/admin/categories", token),
        apiRequest<Department[]>("/departments", token),
      ]);
      setAsset(assetRow);
      setCategories(categoryRows);
      setDepartments(departmentRows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load asset details.");
    } finally {
      setLoading(false);
    }
  }, [id, token]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  useEffect(() => {
    if (asset?.status !== "AVAILABLE") return;
    let active = true;
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ page: "1", pageSize: "100", isActive: "true" });
      if (departmentId) query.set("departmentId", departmentId);
      if (userSearch.trim()) query.set("search", userSearch.trim());
      void apiRequest<UserPage>(`/users?${query}`, token)
        .then((result) => { if (active) setUsers(result.items); })
        .catch((cause: unknown) => {
          if (active) setError(cause instanceof Error ? cause.message : "Unable to load assignable users.");
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [asset?.status, departmentId, token, userSearch]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!asset) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/assets/admin/${id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          assetTag: String(form.get("assetTag") ?? ""),
          name: String(form.get("name") ?? ""),
          categoryId: String(form.get("categoryId") ?? ""),
          serialNumber: String(form.get("serialNumber") ?? "") || null,
          location: String(form.get("location") ?? "") || null,
          purchaseDate: String(form.get("purchaseDate") ?? "") || null,
          warrantyEnd: String(form.get("warrantyEnd") ?? "") || null,
        }),
      });
      setNotice("Asset details saved.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save asset details.");
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/assets/admin/${id}/status`, token, {
        method: "PATCH",
        body: JSON.stringify({ status: String(form.get("status") ?? "") }),
      });
      setNotice("Asset status updated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update asset status.");
    } finally {
      setSaving(false);
    }
  }

  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assigneeId) {
      setError("Select an active user to assign this asset.");
      return;
    }
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/assets/admin/${id}/assign`, token, {
        method: "POST",
        body: JSON.stringify({
          assigneeId,
          notes: String(form.get("notes") ?? "") || undefined,
        }),
      });
      setAssigneeId("");
      setNotice("Asset assigned.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to assign asset.");
    } finally {
      setSaving(false);
    }
  }

  async function returnAsset() {
    if (!window.confirm("Return this asset and make it available again?")) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/assets/admin/${id}/return`, token, { method: "POST" });
      setNotice("Asset returned and marked available.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to return asset.");
    } finally {
      setSaving(false);
    }
  }

  const activeAssignment = asset?.assignments.find((assignment) => assignment.returnedAt === null);
  const visibleUsers = users.filter((user) => !departmentId || user.department?.id === departmentId);
  const canMakeAvailable = asset?.status !== "RETIRED" && asset?.status !== "LOST";

  if (loading && !asset) {
    return <div role="status" className="p-8"><LoaderCircle className="animate-spin text-[#777b8c]" size={20} /></div>;
  }

  if (!asset) {
    return <div>{error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}<Link href="/admin/assets" className="mt-4 inline-flex items-center gap-2 text-sm text-[#5149c8]"><ArrowLeft size={15} />Back to assets</Link></div>;
  }

  return (
    <div>
      <Link href="/admin/assets" className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={14} />Assets</Link>
      <div className="mb-5"><p className="text-xs text-[#9a9dab]">Asset inventory</p><h2 className="mt-1 text-2xl font-bold">{asset.assetTag} · {asset.name}</h2><p className="mt-1 text-sm text-[#858999]">{asset.category.name} · {pretty(asset.status)}</p></div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      <div className="grid gap-4 xl:grid-cols-[1.2fr_.8fr]">
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5">
          <h3 className="text-sm font-bold">Asset details</h3>
          <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">Asset tag<input required name="assetTag" defaultValue={asset.assetTag} minLength={2} maxLength={40} className="form-input" /></label>
            <label className="text-xs font-semibold">Name<input required name="name" defaultValue={asset.name} minLength={2} maxLength={160} className="form-input" /></label>
            <label className="text-xs font-semibold">Category<select required name="categoryId" defaultValue={asset.categoryId} className="form-input">{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label className="text-xs font-semibold">Serial number<input name="serialNumber" defaultValue={asset.serialNumber ?? ""} maxLength={100} className="form-input" /></label>
            <label className="text-xs font-semibold">Location<input name="location" defaultValue={asset.location ?? ""} maxLength={160} className="form-input" /></label>
            <label className="text-xs font-semibold">Purchase date<input type="date" name="purchaseDate" defaultValue={dateInput(asset.purchaseDate)} className="form-input" /></label>
            <label className="text-xs font-semibold">Warranty end<input type="date" name="warrantyEnd" defaultValue={dateInput(asset.warrantyEnd)} className="form-input" /></label>
            <button disabled={saving} className="mt-auto inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#5b53d6] px-4 text-xs font-semibold text-white disabled:opacity-50"><Save size={14} />Save changes</button>
          </form>
        </section>
        <div className="space-y-4">
          <section className="rounded-xl border border-[#e8e9ef] bg-white p-5">
            <h3 className="text-sm font-bold">Status</h3>
            <p className="mt-1 text-xs text-[#858999]">Current: {pretty(asset.status)}</p>
            {activeAssignment ? <div className="mt-3 rounded-lg bg-[#f7f8fc] p-3 text-xs"><strong>Assigned to {activeAssignment.assignee.firstName} {activeAssignment.assignee.lastName}</strong><span className="mt-1 block text-[#858999]">{activeAssignment.assignee.email}{activeAssignment.assignee.department ? ` · ${activeAssignment.assignee.department.name}` : ""}</span><button type="button" disabled={saving} onClick={() => void returnAsset()} className="mt-3 rounded-lg border border-[#e5e6ed] px-3 py-2 font-semibold text-[#5149c8] disabled:opacity-50">Return asset</button></div> : <form onSubmit={changeStatus} className="mt-3 flex items-end gap-2"><label className="flex-1 text-xs font-semibold">Set status<select name="status" defaultValue={asset.status} className="form-input">{statuses.filter((status) => status !== "AVAILABLE" || canMakeAvailable).map((status) => <option key={status} value={status}>{pretty(status)}</option>)}</select></label><button disabled={saving} className="h-10 rounded-lg border border-[#e5e6ed] px-3 text-xs font-semibold text-[#5149c8] disabled:opacity-50">Update</button></form>}
          </section>
          {!activeAssignment && asset.status === "AVAILABLE" && <section className="rounded-xl border border-[#e8e9ef] bg-white p-5">
            <h3 className="text-sm font-bold">Assign to a user</h3>
            <p className="mt-1 text-xs text-[#858999]">Filter active users by department, then choose the assignee.</p>
            <form onSubmit={assign} className="mt-3 space-y-3">
              <label className="block text-xs font-semibold">Department<select value={departmentId} onChange={(event) => { setDepartmentId(event.target.value); setAssigneeId(""); }} className="form-input"><option value="">All departments</option>{departments.filter((department) => department.isActive).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
              <label className="block text-xs font-semibold">Search users<input value={userSearch} onChange={(event) => setUserSearch(event.target.value)} placeholder="Name, email, or ID" className="form-input" /></label>
              <label className="block text-xs font-semibold">Active user<select required value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} className="form-input"><option value="">Select a user</option>{visibleUsers.map((user) => <option key={user.id} value={user.id}>{user.firstName} {user.lastName} · {user.department?.name ?? "No department"} · {user.email}</option>)}</select></label>
              <label className="block text-xs font-semibold">Assignment notes<textarea name="notes" maxLength={500} rows={2} className="form-input" /></label>
              <button disabled={saving || !visibleUsers.length} className="h-10 rounded-lg bg-[#5b53d6] px-4 text-xs font-semibold text-white disabled:opacity-50">Assign asset</button>
            </form>
          </section>}
        </div>
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Assignment history</h3><div className="mt-3 space-y-3">{asset.assignments.length ? asset.assignments.map((assignment) => <div key={assignment.id} className="border-b border-[#eff0f4] pb-3 text-xs last:border-0"><strong>{assignment.assignee.firstName} {assignment.assignee.lastName}</strong><span className="ml-2 text-[#858999]">{assignment.assignee.department?.name ?? "No department"}</span><p className="mt-1 text-[#858999]">Assigned {new Date(assignment.assignedAt).toLocaleString()}{assignment.returnedAt ? ` · returned ${new Date(assignment.returnedAt).toLocaleString()}` : " · active"}</p>{assignment.notes && <p className="mt-1 text-[#777b8c]">{assignment.notes}</p>}</div>) : <p className="text-xs text-[#9a9dab]">No assignments have been recorded.</p>}</div></section>
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5"><h3 className="text-sm font-bold">Asset history</h3><div className="mt-3 space-y-3">{asset.histories.length ? asset.histories.map((history) => <div key={history.id} className="border-b border-[#eff0f4] pb-3 text-xs last:border-0"><strong>{pretty(history.action)}</strong><span className="ml-2 text-[#858999]">{new Date(history.createdAt).toLocaleString()}</span>{history.details && <p className="mt-1 text-[#777b8c]">{history.details}</p>}</div>) : <p className="text-xs text-[#9a9dab]">No history recorded.</p>}</div></section>
      </div>
    </div>
  );
}
