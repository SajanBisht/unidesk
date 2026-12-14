"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Copy, LoaderCircle } from "lucide-react";
import { apiRequest, User } from "@/lib/api";
import { useAdminSession } from "../../layout";

interface CreateUserResponse {
  user: User;
  temporaryPassword?: string;
}

export default function CreateAdminUserPage() {
  const { token, user: actor } = useAdminSession();
  const router = useRouter();
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [role, setRole] = useState("STUDENT");
  const [passwordMethod, setPasswordMethod] = useState<"generated" | "provided">("generated");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [result, setResult] = useState<CreateUserResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    void apiRequest<Array<{ id: string; name: string; isActive: boolean }>>("/departments", token)
      .then((items) => { if (active) setDepartments(items.filter((item) => item.isActive)); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load departments."); });
    return () => { active = false; };
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setLoading(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        firstName: String(form.get("firstName") ?? "").trim(),
        lastName: String(form.get("lastName") ?? "").trim(),
        email: String(form.get("email") ?? "").trim(),
        institutionalId: String(form.get("institutionalId") ?? "").trim() || undefined,
        role,
        departmentId: String(form.get("departmentId") ?? "") || undefined,
        passwordMethod,
      };
      if (passwordMethod === "provided") body.temporaryPassword = temporaryPassword;
      const created = await apiRequest<CreateUserResponse>("/users", token, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setResult(created);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create the account.");
    } finally {
      setLoading(false);
    }
  }

  async function copyPassword() {
    if (!result?.temporaryPassword) return;
    await navigator.clipboard.writeText(result.temporaryPassword);
    setCopied(true);
  }

  if (result) {
    return (
      <section className="mx-auto max-w-[700px] rounded-xl border border-emerald-100 bg-white p-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><Check size={19} /></div>
        <h2 className="mt-4 text-xl font-bold">Account created</h2>
        <p className="mt-2 text-sm text-[#777b8c]">{result.user.firstName} {result.user.lastName} has been added and will be asked to change their password at first sign-in.</p>
        {result.temporaryPassword && <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4"><p className="text-xs font-bold text-amber-900">Temporary password — share securely once</p><p className="mt-2 break-all font-mono text-sm">{result.temporaryPassword}</p><button onClick={() => void copyPassword()} className="mt-3 inline-flex items-center gap-2 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy password"}</button></div>}
        <div className="mt-5 flex flex-wrap gap-3"><Link href={`/admin/users/${result.user.id}`} className="rounded-lg bg-[#5b53d6] px-4 py-2 text-sm font-semibold text-white">View account</Link><button onClick={() => { setResult(null); setTemporaryPassword(""); }} className="rounded-lg border px-4 py-2 text-sm font-semibold">Create another</button><button onClick={() => router.push("/admin/users")} className="rounded-lg border px-4 py-2 text-sm font-semibold">Back to users</button></div>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-[760px]">
      <Link href="/admin/users" className="inline-flex items-center gap-2 text-xs font-semibold text-[#5149c8] hover:underline"><ArrowLeft size={15} /> Users</Link>
      <h2 className="mt-3 text-2xl font-bold">Create user</h2><p className="mt-1 text-sm text-[#858999]">New accounts must change their password at first sign-in.</p>
      <form onSubmit={submit} className="mt-5 space-y-5 rounded-xl border border-[#e8e9ef] bg-white p-5 md:p-6">
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-semibold">First name<input name="firstName" required maxLength={80} className="form-input" /></label><label className="text-xs font-semibold">Last name<input name="lastName" required maxLength={80} className="form-input" /></label></div>
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-semibold">University email<input name="email" type="email" required maxLength={254} className="form-input" /></label><label className="text-xs font-semibold">Institutional ID <span className="font-normal text-[#9a9dab]">(optional)</span><input name="institutionalId" maxLength={80} className="form-input" /></label></div>
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-semibold">Role<select value={role} onChange={(event) => setRole(event.target.value)} className="form-input">{["STUDENT", "FACULTY", "TECHNICIAN", "ADMINISTRATOR", ...(actor.role === "SUPER_ADMIN" ? ["SUPER_ADMIN"] : [])].map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></label><label className="text-xs font-semibold">Department<select name="departmentId" className="form-input"><option value="">No department</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
        <fieldset><legend className="text-xs font-semibold">Initial password</legend><div className="mt-2 grid gap-2 sm:grid-cols-2"><label className={`rounded-lg border p-3 text-xs ${passwordMethod === "generated" ? "border-[#7770dc] bg-[#f7f6ff]" : "border-[#e8e9ef]"}`}><input type="radio" name="passwordMethod" checked={passwordMethod === "generated"} onChange={() => setPasswordMethod("generated")} className="mr-2" />Generate a secure temporary password</label><label className={`rounded-lg border p-3 text-xs ${passwordMethod === "provided" ? "border-[#7770dc] bg-[#f7f6ff]" : "border-[#e8e9ef]"}`}><input type="radio" name="passwordMethod" checked={passwordMethod === "provided"} onChange={() => setPasswordMethod("provided")} className="mr-2" />I will supply a temporary password</label></div></fieldset>
        {passwordMethod === "provided" && <label className="block text-xs font-semibold">Temporary password<input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={temporaryPassword} onChange={(event) => setTemporaryPassword(event.target.value)} className="form-input" /><span className="mt-1 block font-normal text-[#9a9dab]">Use 12+ characters with uppercase, lowercase, a number, and a symbol.</span></label>}
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2"><Link href="/admin/users" className="rounded-lg border px-4 py-2 text-sm">Cancel</Link><button disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-[#5b53d6] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{loading && <LoaderCircle size={15} className="animate-spin" />}Create account</button></div>
      </form>
    </div>
  );
}
