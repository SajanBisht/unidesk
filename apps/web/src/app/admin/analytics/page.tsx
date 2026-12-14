"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useAdminSession } from "../layout";

type Grouping = "day" | "week" | "month";
type AnalyticsData = {
  startDate: string;
  endDate: string;
  grouping: Grouping;
  incidentTrend: Array<{ date: string; created: number; resolved: number }>;
  sla: { total: number; resolvedWithin: number; breached: number; atRisk: number; compliance: number | null };
  resolution: {
    averageMinutes: number | null;
    byPriority: Array<{ priority: string; averageMinutes: number; count: number }>;
    overTime: Array<{ period: string; averageMinutes: number; count: number }>;
  };
};

function dayString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function periodRange(value: string, grouping: Grouping) {
  const start = new Date(value);
  const end = new Date(start);
  if (grouping === "day") end.setUTCDate(end.getUTCDate() + 1);
  else if (grouping === "week") end.setUTCDate(end.getUTCDate() + 7);
  else end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(end.getUTCDate() - 1);
  return { from: dayString(start), to: dayString(end) };
}

function incidentsHref(filters: Record<string, string>) {
  const params = new URLSearchParams({ view: "Incidents", ...filters });
  return `/?${params.toString()}`;
}

export default function AdminAnalyticsPage() {
  const { token } = useAdminSession();
  const router = useRouter();
  const [preset, setPreset] = useState("30");
  const [grouping, setGrouping] = useState<Grouping>("day");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [resolutionView, setResolutionView] = useState<"priority" | "time">("priority");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const rangeReady = preset !== "custom" || Boolean(customStart && customEnd);

  const range = useCallback(() => {
    const end = new Date();
    end.setUTCHours(0, 0, 0, 0);
    const start = new Date(end);
    if (preset === "custom") return { startDate: customStart, endDate: customEnd };
    if (preset === "year") start.setUTCMonth(0, 1);
    else start.setUTCDate(start.getUTCDate() - (Number(preset) - 1));
    return { startDate: dayString(start), endDate: dayString(end) };
  }, [customEnd, customStart, preset]);

  useEffect(() => {
    if (preset === "custom" && (!customStart || !customEnd)) return;
    let active = true;
    const currentRange = range();
    const params = new URLSearchParams({ ...currentRange, grouping });
    queueMicrotask(() => {
      if (active) {
        setLoading(true);
        setError("");
      }
    });
    void apiRequest<AnalyticsData>(`/admin/analytics?${params}`, token)
      .then((result) => { if (active) setData(result); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load analytics."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [customEnd, customStart, grouping, preset, range, token]);

  const dateLabel = (value: string) => new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  const trendMetricHref = (value: string, resolved: boolean) => {
    const period = periodRange(value, grouping);
    return incidentsHref(resolved
      ? { resolvedFrom: period.from, resolvedTo: period.to }
      : { createdFrom: period.from, createdTo: period.to });
  };
  const resolutionHref = (value: string) => {
    const days = periodRange(value, grouping);
    return incidentsHref({ resolvedFrom: days.from, resolvedTo: days.to });
  };
  const slaMetricHref = (filter: string) => incidentsHref({
    [filter]: "true",
    createdFrom: data?.startDate ?? "",
    createdTo: data?.endDate ?? "",
  });

  return (
    <div>
      <div className="mb-5"><p className="text-xs text-[#9a9dab]">Administration</p><h2 className="mt-1 text-2xl font-bold">Analytics</h2><p className="mt-1 text-sm text-[#858999]">Incident flow, SLA outcomes, and completed resolution time.</p></div>
      <section className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-[#e8e9ef] bg-white p-4">
        <label className="text-xs font-semibold">Date range<select value={preset} onChange={(event) => setPreset(event.target.value)} className="form-input mt-1 min-w-36"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="year">This year</option><option value="custom">Custom range</option></select></label>
        {preset === "custom" && <><label className="text-xs font-semibold">From<input type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} className="form-input mt-1" /></label><label className="text-xs font-semibold">To<input type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} className="form-input mt-1" /></label></>}
        <label className="text-xs font-semibold">Grouping<select value={grouping} onChange={(event) => setGrouping(event.target.value as Grouping)} className="form-input mt-1"><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></label>
        {data && rangeReady && <span className="ml-auto text-xs text-[#858999]">{loading && <span role="status" className="mr-3">Updating…</span>}UTC · {data.startDate} through {data.endDate}</span>}
      </section>
      {!rangeReady && <p role="status" className="mb-4 rounded-lg border border-[#e8e9ef] bg-white p-4 text-sm text-[#858999]">Choose both dates to load the custom range.</p>}
      {error && <p role="alert" className="mb-4 rounded-lg border border-rose-100 bg-white p-4 text-sm text-rose-700"><AlertCircle className="mr-2 inline" size={16} />{error}</p>}
      {loading && !data ? <div role="status" className="rounded-xl border bg-white p-10 text-center"><LoaderCircle className="mx-auto animate-spin text-[#5b53d6]" /></div> : data && rangeReady && <>
        <section className="rounded-xl border border-[#e8e9ef] bg-white p-5">
          <div className="mb-4"><h3 className="text-sm font-bold">Incident trends</h3><p className="mt-1 text-xs text-[#9a9dab]">Incidents created and resolved within the selected period.</p></div>
          {data.incidentTrend.length ? <div className="h-[300px]"><ResponsiveContainer width="100%" height="100%"><LineChart data={data.incidentTrend} onClick={(event) => { const date = event?.activeLabel; if (typeof date === "string") router.push(trendMetricHref(date, event.activeDataKey === "resolved")); }}><CartesianGrid stroke="#f0f1f5" vertical={false} /><XAxis dataKey="date" tickFormatter={dateLabel} tick={{ fontSize: 10, fill: "#858999" }} /><YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#858999" }} /><Tooltip labelFormatter={(value) => dateLabel(String(value))} /><Line type="monotone" dataKey="created" name="Created" stroke="#5b53d6" strokeWidth={2} activeDot={{ r: 5, cursor: "pointer" }} /><Line type="monotone" dataKey="resolved" name="Resolved" stroke="#16a37b" strokeWidth={2} activeDot={{ r: 5, cursor: "pointer" }} /></LineChart></ResponsiveContainer></div> : <p className="py-16 text-center text-sm text-[#9a9dab]">No incident activity in this period.</p>}
          <nav aria-label="Incident trend data links" className="sr-only">{data.incidentTrend.flatMap((point) => [
            <Link key={`${point.date}-created`} href={trendMetricHref(point.date, false)}>View {point.created} incidents created on {dateLabel(point.date)}</Link>,
            <Link key={`${point.date}-resolved`} href={trendMetricHref(point.date, true)}>View {point.resolved} incidents resolved on {dateLabel(point.date)}</Link>,
          ])}</nav>
        </section>
        <section className="mt-4 rounded-xl border border-[#e8e9ef] bg-white p-5">
          <div className="mb-4"><h3 className="text-sm font-bold">SLA performance</h3><p className="mt-1 text-xs text-[#9a9dab]">Based on SLA tracking records attached to incidents created in this period.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {[["Tracked incidents", data.sla.total, null], ["Resolved within SLA", data.sla.resolvedWithin, "slaWithin"], ["Breached", data.sla.breached, "slaBreached"], ["At risk (next 24 hours)", data.sla.atRisk, "slaAtRisk"], ["Compliance", data.sla.compliance === null ? "—" : `${data.sla.compliance}%`, null]].map(([label, value, filter]) => filter ? <Link key={String(label)} href={slaMetricHref(String(filter))} className="rounded-lg bg-[#f8f8fb] p-4 transition hover:bg-[#efeffd]"><span className="text-xs text-[#858999]">{label}</span><strong className="mt-2 block text-2xl">{value}</strong></Link> : <div key={String(label)} className="rounded-lg bg-[#f8f8fb] p-4"><span className="text-xs text-[#858999]">{label}</span><strong className="mt-2 block text-2xl">{value}</strong></div>)}
          </div>
          <div className="mt-5 h-[220px]"><ResponsiveContainer width="100%" height="100%"><BarChart data={[{ name: "Within SLA", count: data.sla.resolvedWithin }, { name: "Breached", count: data.sla.breached }, { name: "At risk", count: data.sla.atRisk }]} onClick={(event) => { const label = event?.activeLabel; if (label === "Within SLA") router.push(slaMetricHref("slaWithin")); else if (label === "Breached") router.push(slaMetricHref("slaBreached")); else if (label === "At risk") router.push(slaMetricHref("slaAtRisk")); }}><CartesianGrid stroke="#f0f1f5" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 11, fill: "#858999" }} /><YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#858999" }} /><Tooltip /><Bar dataKey="count" name="Incidents" fill="#5b53d6" radius={[4, 4, 0, 0]} cursor="pointer" /></BarChart></ResponsiveContainer></div>
        </section>
        <section className="mt-4 rounded-xl border border-[#e8e9ef] bg-white p-5">
          <div className="mb-4"><h3 className="text-sm font-bold">Average resolution time</h3><p className="mt-1 text-xs text-[#9a9dab]">Elapsed time from incident creation to resolution, for incidents resolved during the selected period.</p></div>
          <div className="mb-5 rounded-lg bg-[#f8f8fb] p-4"><span className="text-xs text-[#858999]">Overall average</span><strong className="mt-1 block text-2xl">{data.resolution.averageMinutes === null ? "—" : `${Math.round(data.resolution.averageMinutes / 60 * 10) / 10} hours`}</strong></div>
          <div className="mt-4 flex gap-2"><button type="button" aria-pressed={resolutionView === "priority"} onClick={() => setResolutionView("priority")} className={`rounded-lg px-3 py-2 text-xs font-semibold ${resolutionView === "priority" ? "bg-[#efeffd] text-[#5149c8]" : "border text-[#777b8c]"}`}>By priority</button><button type="button" aria-pressed={resolutionView === "time"} onClick={() => setResolutionView("time")} className={`rounded-lg px-3 py-2 text-xs font-semibold ${resolutionView === "time" ? "bg-[#efeffd] text-[#5149c8]" : "border text-[#777b8c]"}`}>Over time</button></div>
          {resolutionView === "priority" ? data.resolution.byPriority.length ? <div className="mt-3 h-[250px]"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.resolution.byPriority} onClick={(event) => { const priority = event?.activeLabel; if (typeof priority === "string") router.push(incidentsHref({ priority, resolvedOnly: "true", resolvedFrom: data.startDate, resolvedTo: data.endDate })); }}><CartesianGrid stroke="#f0f1f5" vertical={false} /><XAxis dataKey="priority" tick={{ fontSize: 10, fill: "#858999" }} /><YAxis tick={{ fontSize: 10, fill: "#858999" }} /><Tooltip /><Bar dataKey="averageMinutes" name="Average minutes" fill="#7169dc" radius={[4, 4, 0, 0]} cursor="pointer" /></BarChart></ResponsiveContainer></div> : <p className="py-16 text-center text-sm text-[#9a9dab]">No resolved incidents in this period.</p> : data.resolution.overTime.length ? <div className="mt-3 h-[250px]"><ResponsiveContainer width="100%" height="100%"><LineChart data={data.resolution.overTime} onClick={(event) => { const date = event?.activeLabel; if (typeof date === "string") router.push(resolutionHref(date)); }}><CartesianGrid stroke="#f0f1f5" vertical={false} /><XAxis dataKey="period" tickFormatter={dateLabel} tick={{ fontSize: 10, fill: "#858999" }} /><YAxis tick={{ fontSize: 10, fill: "#858999" }} /><Tooltip /><Line type="monotone" dataKey="averageMinutes" name="Average minutes" stroke="#5b53d6" strokeWidth={2} activeDot={{ r: 5, cursor: "pointer" }} /></LineChart></ResponsiveContainer></div> : <p className="py-16 text-center text-sm text-[#9a9dab]">No resolution data in this period.</p>}
          {resolutionView === "priority" && <nav aria-label="Resolution time by priority links" className="sr-only">{data.resolution.byPriority.map((row) => <Link key={row.priority} href={incidentsHref({ priority: row.priority, resolvedOnly: "true", resolvedFrom: data.startDate, resolvedTo: data.endDate })}>View {row.count} resolved {row.priority.toLowerCase()} priority incidents</Link>)}</nav>}
          {resolutionView === "time" && <nav aria-label="Resolution time trend links" className="sr-only">{data.resolution.overTime.map((row) => <Link key={row.period} href={resolutionHref(row.period)}>View {row.count} incidents resolved on {dateLabel(row.period)}</Link>)}</nav>}
        </section>
      </>}
    </div>
  );
}
