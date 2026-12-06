import Link from "next/link";
import { breakdown, campaignStats, inr, overview, pct, series, type Period } from "@/lib/metrics";
import { PageHeader, Stat, Empty } from "@/components/ui";
import { Bars, TrendLines } from "@/components/Charts";

const SINCE: Record<Period, number> = { day: 1, week: 7, month: 30 };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const period = (["day", "week", "month"].includes(sp.period ?? "") ? sp.period : "day") as Period;
  const since = new Date(Date.now() - SINCE[period] * 86400_000);
  const [o, all, s, countries, industries, camps] = await Promise.all([overview(since), overview(), series(period), breakdown("country"), breakdown("industry"), campaignStats()]);
  const label = { day: "Last 24 hours", week: "Last 7 days", month: "Last 30 days" }[period];
  return (
    <>
      <PageHeader title="Analytics & reports" sub="Daily, weekly and monthly performance from your stored data.">
        {(["day", "week", "month"] as const).map((p) => <Link key={p} href={`/analytics?period=${p}`} className={period === p ? "btn-primary" : "btn-ghost"}>{p === "day" ? "Daily" : p === "week" ? "Weekly" : "Monthly"}</Link>)}
      </PageHeader>

      <h2 className="mb-2 text-sm font-medium text-muted">{label}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Leads found" value={o.leads} />
        <Stat label="Qualified" value={o.qualified} />
        <Stat label="Emails sent" value={o.sent} />
        <Stat label="Response rate" value={pct(o.replies, o.sent)} hint={`${o.replies} replies`} />
        <Stat label="Positive rate" value={pct(o.positive, o.replies)} hint={`${o.positive} positive`} />
        <Stat label="Meeting conversion" value={pct(o.meetings, o.replies)} hint={`${o.meetings} meetings`} />
        <Stat label="Deals won" value={o.won} />
      </div>
      <p className="mt-2 text-xs text-muted">All time: client acquisition rate {pct(all.won, all.qualified)} of qualified leads · MRR {inr(all.mrr)} · revenue collected {inr(all.revenue)}.</p>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="card"><h3 className="mb-3 text-sm font-medium text-white">Lead generation</h3><TrendLines data={s} period={period} series={[{ key: "leads", label: "Discovered" }, { key: "qualified", label: "Qualified" }]} /></div>
        <div className="card"><h3 className="mb-3 text-sm font-medium text-white">Email performance</h3><TrendLines data={s} period={period} series={[{ key: "sent", label: "Sent" }, { key: "replies", label: "Replies" }, { key: "positive", label: "Positive" }]} /></div>
        <div className="card"><h3 className="mb-3 text-sm font-medium text-white">Meetings and deals won</h3><TrendLines data={s} period={period} series={[{ key: "meetings", label: "Meetings" }, { key: "won", label: "Won" }]} /></div>
        <div className="card"><h3 className="mb-3 text-sm font-medium text-white">Leads by country</h3>{countries.length ? <Bars data={countries} xKey="key" yKey="leads" label="Leads" /> : <Empty title="No data yet" />}</div>
      </div>

      {[["Country-wise performance", countries], ["Industry-wise performance", industries]].map(([title, rows]) => (
        <div key={title as string} className="card mt-4 overflow-x-auto">
          <h3 className="mb-3 text-sm font-medium text-white">{title as string}</h3>
          <table className="w-full min-w-[640px]"><thead><tr>{["", "Leads", "Qualified", "Contacted", "Replied", "Reply rate", "Won", "MRR"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{(rows as Awaited<ReturnType<typeof breakdown>>).map((r) => (
              <tr key={r.key}><td className="td text-white">{r.key}</td><td className="td tabular-nums">{r.leads}</td><td className="td tabular-nums">{r.qualified}</td><td className="td tabular-nums">{r.contacted}</td><td className="td tabular-nums">{r.replied}</td><td className="td tabular-nums">{pct(r.replied, r.contacted)}</td><td className="td tabular-nums">{r.won}</td><td className="td tabular-nums">{inr(r.mrr)}</td></tr>
            ))}</tbody></table>
          {(rows as unknown[]).length === 0 && <p className="text-sm text-muted">No data yet.</p>}
        </div>
      ))}

      <div className="card mt-4 overflow-x-auto">
        <h3 className="mb-3 text-sm font-medium text-white">Campaign performance</h3>
        {camps.length === 0 ? <p className="text-sm text-muted">No campaigns yet. <Link href="/campaigns" className="text-accent">Create one →</Link></p> : (
          <table className="w-full min-w-[640px]"><thead><tr>{["Campaign", "Region", "Prospects", "Emails sent", "Replied", "Reply rate", "Positive", "Won"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{camps.map((c) => (
              <tr key={c.id}><td className="td text-white">{c.name}</td><td className="td">{c.region === "INDIA" ? "India" : "International"}</td><td className="td tabular-nums">{c.prospects}</td><td className="td tabular-nums">{c.sent}</td><td className="td tabular-nums">{c.replied}</td><td className="td tabular-nums">{pct(c.replied, c.prospects)}</td><td className="td tabular-nums">{c.positive}</td><td className="td tabular-nums">{c.won}</td></tr>
            ))}</tbody></table>
        )}
      </div>
    </>
  );
}
