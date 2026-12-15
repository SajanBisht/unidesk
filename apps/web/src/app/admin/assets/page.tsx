"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Boxes, LoaderCircle, Plus, Search } from "lucide-react";
import { AdminAssetPage, apiRequest, AssetCategory } from "@/lib/api";
import { useAdminSession } from "../layout";

interface Department {
  id: string;
  name: string;
}

const statuses = ["AVAILABLE", "ASSIGNED", "MAINTENANCE", "RETIRED", "LOST"];

function pretty(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function AdminAssetsPage() {
  const { token } = useAdminSession();
  const [data, setData] = useState<AdminAssetPage | null>(null);
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [location, setLocation] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (search) params.set("search", search);
      if (status) params.set("status", status);
      if (categoryId) params.set("categoryId", categoryId);
      if (departmentId) params.set("departmentId", departmentId);
      if (location.trim()) params.set("location", location.trim());
      setData(await apiRequest<AdminAssetPage>(`/assets/admin?${params}`, token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load assets.");
    } finally {
      setLoading(false);
    }
  }, [categoryId, departmentId, location, page, search, status, token]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<AssetCategory[]>("/assets/admin/categories", token),
      apiRequest<Department[]>("/departments", token),
    ]).then(([categoryRows, departmentRows]) => {
      if (active) {
        setCategories(categoryRows);
        setDepartments(departmentRows);
      }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Unable to load asset options.");
    });
    return () => { active = false; };
  }, [token]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchText.trim());
  }

  async function createAsset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/assets/admin", token, {
        method: "POST",
        body: JSON.stringify({
          assetTag: String(form.get("assetTag") ?? ""),
          name: String(form.get("name") ?? ""),
          categoryId: String(form.get("categoryId") ?? ""),
          serialNumber: String(form.get("serialNumber") ?? "") || null,
          location: String(form.get("assetLocation") ?? "") || null,
          purchaseDate: String(form.get("purchaseDate") ?? "") || null,
          warrantyEnd: String(form.get("warrantyEnd") ?? "") || null,
        }),
      });
      formElement.reset();
      setNotice("Asset added to inventory.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create asset.");
    } finally {
      setSaving(false);
    }
  }

  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const category = await apiRequest<AssetCategory>("/assets/admin/categories", token, {
        method: "POST",
        body: JSON.stringify({ name: String(form.get("categoryName") ?? "") }),
      });
      setCategories((rows) => [...rows, category].sort((a, b) => a.name.localeCompare(b.name)));
      setNotice("Asset category created.");
      formElement.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create category.");
    } finally {
      setSaving(false);
    }
  }

  async function updateCategory(category: AssetCategory) {
    const name = window.prompt("Rename asset category", category.name)?.trim();
    if (!name || name === category.name) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await apiRequest<AssetCategory>(`/assets/admin/categories/${category.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      });
      setCategories((rows) => rows.map((row) => row.id === updated.id ? { ...row, ...updated } : row).sort((a, b) => a.name.localeCompare(b.name)));
      setNotice("Asset category updated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update category.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteCategory(category: AssetCategory) {
    if (!window.confirm(`Delete asset category “${category.name}”?`)) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/assets/admin/categories/${category.id}`, token, { method: "DELETE" });
      setCategories((rows) => rows.filter((row) => row.id !== category.id));
      if (categoryId === category.id) setCategoryId("");
      setNotice("Asset category deleted.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to delete category.");
    } finally {
      setSaving(false);
    }
  }

  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 20));
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs text-[#9a9dab]">Administration</p><h2 className="mt-1 text-2xl font-bold">Assets</h2><p className="mt-1 text-sm text-[#858999]">Manage inventory, locations, status, and assignments.</p></div>
      </div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      <section className="mb-4 rounded-xl border border-[#e8e9ef] bg-white p-5">
        <h3 className="text-sm font-bold">Add asset</h3>
        <form onSubmit={createAsset} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-semibold">Asset tag<input required name="assetTag" minLength={2} maxLength={40} className="form-input" /></label>
          <label className="text-xs font-semibold">Name<input required name="name" minLength={2} maxLength={160} className="form-input" /></label>
          <label className="text-xs font-semibold">Category<select required name="categoryId" defaultValue="" className="form-input"><option value="" disabled>Select category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <label className="text-xs font-semibold">Serial number<input name="serialNumber" maxLength={100} className="form-input" /></label>
          <label className="text-xs font-semibold">Location<input name="assetLocation" maxLength={160} className="form-input" /></label>
          <label className="text-xs font-semibold">Purchase date<input type="date" name="purchaseDate" className="form-input" /></label>
          <label className="text-xs font-semibold">Warranty end<input type="date" name="warrantyEnd" className="form-input" /></label>
          <button disabled={saving || !categories.length} className="mt-auto inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#5b53d6] px-4 text-xs font-semibold text-white disabled:opacity-50"><Plus size={14} />Create asset</button>
        </form>
        {!categories.length && <p className="mt-3 text-xs text-[#858999]">Create a category below before adding assets.</p>}
        <form onSubmit={createCategory} className="mt-4 flex max-w-lg flex-wrap items-end gap-2 border-t border-[#eff0f4] pt-4">
          <label className="min-w-[220px] flex-1 text-xs font-semibold">New asset category<input required name="categoryName" minLength={2} maxLength={80} className="form-input" /></label>
          <button disabled={saving} className="h-10 rounded-lg border border-[#e5e6ed] px-4 text-xs font-semibold text-[#5149c8] disabled:opacity-50">Add category</button>
        </form>
        {categories.length > 0 && <div className="mt-4 border-t border-[#eff0f4] pt-4"><h4 className="mb-2 text-xs font-bold text-[#555969]">Manage categories</h4><div className="flex flex-wrap gap-2">{categories.map((category) => <div key={category.id} className="flex items-center gap-2 rounded-lg border border-[#e7e8ef] bg-[#fafbfc] px-2 py-1.5"><span className="text-xs font-medium">{category.name}<span className="ml-1 text-[10px] text-[#9a9dab]">({category._count?.assets ?? 0})</span></span><button type="button" disabled={saving} onClick={() => void updateCategory(category)} className="rounded px-1.5 py-1 text-[11px] font-semibold text-[#5149c8] hover:bg-[#efeffd] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]">Rename</button><button type="button" disabled={saving || Boolean(category._count?.assets)} onClick={() => void deleteCategory(category)} title={category._count?.assets ? "Category contains assets and cannot be deleted" : "Delete category"} className="rounded px-1.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40">Delete</button></div>)}</div></div>}
      </section>
      <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">
        <form onSubmit={submitSearch} className="flex flex-wrap items-center gap-2 border-b border-[#eff0f4] p-4">
          <label className="relative min-w-[190px] flex-1"><span className="sr-only">Search assets</span><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a1a4b1]" /><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Tag, name, serial, or category" className="h-9 w-full rounded-lg border border-[#e5e6ed] pl-9 pr-3 text-xs outline-none focus:border-[#7770dc]" /></label>
          <button className="h-9 rounded-lg border border-[#e5e6ed] px-3 text-xs font-semibold text-[#5149c8]">Search</button>
          <label className="sr-only" htmlFor="asset-status-filter">Filter by status</label><select id="asset-status-filter" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className="h-9 rounded-lg border border-[#e5e6ed] bg-white px-2 text-xs"><option value="">All statuses</option>{statuses.map((value) => <option key={value} value={value}>{pretty(value)}</option>)}</select>
          <label className="sr-only" htmlFor="asset-category-filter">Filter by category</label><select id="asset-category-filter" value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setPage(1); }} className="h-9 rounded-lg border border-[#e5e6ed] bg-white px-2 text-xs"><option value="">All categories</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
          <label className="sr-only" htmlFor="asset-department-filter">Filter by assigned department</label><select id="asset-department-filter" value={departmentId} onChange={(event) => { setDepartmentId(event.target.value); setPage(1); }} className="h-9 rounded-lg border border-[#e5e6ed] bg-white px-2 text-xs"><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select>
          <label className="sr-only" htmlFor="asset-location-filter">Filter by location</label><input id="asset-location-filter" value={location} onChange={(event) => { setLocation(event.target.value); setPage(1); }} placeholder="Location" className="h-9 w-32 rounded-lg border border-[#e5e6ed] px-2 text-xs" />
        </form>
        {loading ? <div role="status" className="p-6"><LoaderCircle className="animate-spin text-[#777b8c]" size={20} /></div> : data?.items.length ? <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left"><thead><tr className="h-10 border-b bg-[#fafbfc] text-[10px] font-semibold uppercase tracking-wider text-[#9a9dab]"><th className="px-5">Asset</th><th>Category</th><th>Status</th><th>Location</th><th>Assigned user / department</th></tr></thead><tbody>{data.items.map((asset) => { const assignment = asset.assignments[0]; return <tr key={asset.id} className="h-14 border-b text-xs last:border-0"><td className="px-5"><Link href={`/admin/assets/${asset.id}`} className="inline-flex items-center gap-2 font-semibold text-[#5149c8] hover:underline"><Boxes size={14} />{asset.assetTag}</Link><span className="ml-2 text-[#777b8c]">{asset.name}</span></td><td>{asset.category.name}</td><td>{pretty(asset.status)}</td><td>{asset.location ?? "—"}</td><td>{assignment ? `${assignment.assignee.firstName} ${assignment.assignee.lastName}${assignment.assignee.department ? ` · ${assignment.assignee.department.name}` : ""}` : "—"}</td></tr>; })}</tbody></table></div> : <p className="p-10 text-center text-sm text-[#9a9dab]">No assets match these filters.</p>}
        <div className="flex items-center justify-between border-t border-[#eff0f4] px-5 py-3 text-xs"><span className="text-[#858999]">{data ? `${data.total} total assets` : " "}</span><div className="flex items-center gap-3"><button disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="rounded border px-3 py-1.5 disabled:opacity-40">Previous</button><span>Page {page} of {pages}</span><button disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)} className="rounded border px-3 py-1.5 disabled:opacity-40">Next</button></div></div>
      </section>
    </div>
  );
}
