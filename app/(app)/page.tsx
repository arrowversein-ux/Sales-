import Link from "next/link";
import { prisma } from "@/lib/db";
import { overview, inr, pct } from "@/lib/metrics";
import { outboundBlockers, getSettings } from "@/lib/settings";
import { aiConfigured } from "@/lib/ai";
import { hunterConfigured } from "@/lib/contacts";
import { sendLimitsState } from "@/lib/agent/sender";
import { PageHeader, Stat, ScoreBadge, StageBadge, ago } from "@/components/ui";

export default async function OverviewPage() {
  const [o, blockers, s, limits, hot, approvals, recent] = await Promise.all([
    overview(), outboundBlockers(), getSettings(), sendLimitsState(),
    prisma.lead.findMany({ where: { stage: { in: ["INTERESTED", "MEETING_SCHEDULED", "PROPOSAL_SENT", "NEGOTIATION", "REPLIED"] } }, orderBy: { updatedAt: "desc" }, take: 6 }),
    prisma.emailMessage.count({ where: { status: "PENDING_APPROVAL" } }),
    prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  const setup = [
    ...blockers,
    ...(!aiConfigured() ? ["The Claude API key is not set, so the agent can't research or write."] : []),
    ...(!hunterConfigured() ? ["The Hunter.io key is not set, so the agent can't find or verify contacts."] : []),
  ];
  return (
    <>
      <PageHeader title="Overview" sub="Every number here comes from your stored data.">
        <Link href="/inbox?view=approvals" className="btn-primary">Review approvals{approvals ? ` (${approvals})` : ""}</Link>
      </PageHeader>

      {setup.length > 0 && (
        <div className="mb-6 rounded-xl border border-warn/40 bg-warn/5 p-4">
          <div className="text-sm font-semibold text-amber-200">Finish setup before the agent can work fully</div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-soft">{setup.map((b) => <li key={b}>{b}</li>)}</ul>
          <Link href="/settings" className="mt-3 inline-block text-sm text-accent hover:underline">Go to Settings →</Link>
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
        <Stat label="Leads discovered" value={o.leads} />
        <Stat label="Qualified leads" value={o.qualified} hint={pct(o.qualified, o.leads) + " of discovered"} />
        <Stat label="Emails sent" value={o.sent} hint={`${limits.today}/${limits.dailyLimit} cold emails today`} />
        <Stat label="Emails delivered" value={o.delivered} hint={`${o.bounced} bounced`} />
        <Stat label="Replies received" value={o.replies} hint={pct(o.replies, o.sent) + " reply rate"} />
        <Stat label="Positive responses" value={o.positive} />
        <Stat label="Interested prospects" value={o.interested} />
        <Stat label="Meetings booked" value={o.meetings} />
        <Stat label="Proposals sent" value={o.proposals} />
        <Stat label="Deals won" value={o.won} />
        <Stat label="Deals lost" value={o.lost} />
        <Stat label="Revenue collected" value={inr(o.revenue)} hint="From amounts you enter on won deals" />
        <Stat label="Monthly recurring revenue" value={inr(o.mrr)} hint="Sum of monthly value of won deals" />
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-medium text-white">Prospects to watch</h2><Link href="/pipeline" className="text-sm text-accent">Pipeline →</Link></div>
          {hot.length === 0 ? <p className="text-sm text-muted">No replies or interested prospects yet.</p> : (
            <ul className="divide-y divide-line">
              {hot.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                  <Link href={`/leads/${l.id}`} className="min-w-0"><div className="truncate text-sm text-white">{l.companyName}</div><div className="text-xs text-muted">{l.country ?? "–"} · {l.industry ?? "–"}</div></Link>
                  <div className="flex items-center gap-2"><ScoreBadge score={l.score} /><StageBadge stage={l.stage} /></div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-medium text-white">Latest agent activity</h2><Link href="/activity" className="text-sm text-accent">All activity →</Link></div>
          {recent.length === 0 ? <p className="text-sm text-muted">Nothing yet. Start the agent when setup is complete.</p> : (
            <ul className="space-y-2">
              {recent.map((a) => (
                <li key={a.id} className="flex gap-3 text-sm">
                  <span className="w-16 shrink-0 text-xs text-muted">{ago(a.createdAt)}</span>
                  <span className={a.level === "ERROR" ? "text-red-300" : a.level === "WARN" ? "text-amber-200" : "text-soft"}>{a.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      <p className="mt-6 text-xs text-muted">Agent is {s.running ? "running" : "paused"}. Auto-send is {s.autoSend ? "on (only for approved campaigns)" : "off: every outbound email waits for your approval"}.</p>
    </>
  );
}
