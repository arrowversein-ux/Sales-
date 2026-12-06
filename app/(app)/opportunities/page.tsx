import Link from "next/link";
import { prisma } from "@/lib/db";
import { PageHeader, Empty, fmtDate } from "@/components/ui";
import ActionButton from "@/components/ActionButton";
import { setOpportunityStatus } from "@/lib/actions";

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const status = ["NEW", "APPLIED", "DISMISSED"].includes(sp.status ?? "") ? sp.status! : "NEW";
  const items = await prisma.opportunity.findMany({ where: { status }, orderBy: [{ fitScore: "desc" }, { createdAt: "desc" }], take: 100 });
  return (
    <>
      <PageHeader title="Opportunities" sub="Jobs the agent found on platforms where you reply yourself, like Upwork. Open a job, send your proposal there, then mark it applied." />
      <div className="mb-4 flex gap-2">{[["NEW", "New"], ["APPLIED", "Applied"], ["DISMISSED", "Dismissed"]].map(([id, l]) => <Link key={id} href={`/opportunities?status=${id}`} className={status === id ? "btn-primary" : "btn-ghost"}>{l}</Link>)}</div>
      {items.length === 0 ? <Empty title="Nothing here yet">With Upwork search switched on in Agent controls, new jobs appear here every few hours.</Empty> : (
        <ul className="space-y-3">
          {items.map((o) => (
            <li key={o.id} className="card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <a href={o.url} target="_blank" rel="noreferrer" className="font-medium text-white hover:text-accent">{o.title} ↗</a>
                  <div className="mt-0.5 text-xs text-muted">{o.platform} · budget {o.budget ?? "unavailable"} · posted {o.postedAt ?? "unavailable"} · found {fmtDate(o.createdAt)}</div>
                  <p className="mt-2 text-sm text-soft">{o.summary}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  {o.fitScore != null && <span className="chip">Fit {o.fitScore}/100</span>}
                  <div className="flex gap-2">
                    {status !== "APPLIED" && <ActionButton action={setOpportunityStatus.bind(null, o.id, "APPLIED")} className="btn-primary py-1 text-xs">Mark applied</ActionButton>}
                    {status !== "DISMISSED" && <ActionButton action={setOpportunityStatus.bind(null, o.id, "DISMISSED")} className="btn-ghost py-1 text-xs">Dismiss</ActionButton>}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
