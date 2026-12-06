import Link from "next/link";
import { prisma } from "@/lib/db";
import { STAGES } from "@/lib/stages";
import { PageHeader, ScoreBadge } from "@/components/ui";
import StageSelect from "@/components/StageSelect";
import { inr } from "@/lib/metrics";

export default async function PipelinePage() {
  const [groups, counts] = await Promise.all([
    Promise.all(STAGES.map((s) => prisma.lead.findMany({ where: { stage: s.id, qualification: { not: "REJECTED" } }, orderBy: [{ score: "desc" }, { updatedAt: "desc" }], take: 40 }))),
    prisma.lead.groupBy({ by: ["stage"], where: { qualification: { not: "REJECTED" } }, _count: true, _sum: { dealValueMonthly: true } }),
  ]);
  const meta = Object.fromEntries(counts.map((c) => [c.stage, c]));
  return (
    <>
      <PageHeader title="Sales pipeline" sub="Change a lead's status from its card. The agent only moves leads forward; you can move them anywhere." />
      <div className="-mx-4 overflow-x-auto px-4 pb-4 lg:-mx-8 lg:px-8">
        <div className="flex gap-3">
          {STAGES.map((s, i) => (
            <div key={s.id} className="w-64 shrink-0 rounded-xl border border-line bg-navy">
              <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
                <span className="text-sm font-medium text-white">{i + 1}. {s.label}</span>
                <span className="text-xs text-muted">{meta[s.id]?._count ?? 0}</span>
              </div>
              {meta[s.id]?._sum.dealValueMonthly ? <div className="px-3 pt-2 text-xs text-muted">{inr(meta[s.id]!._sum.dealValueMonthly!)}/mo</div> : null}
              <div className="max-h-[70vh] space-y-2 overflow-y-auto p-2">
                {groups[i].map((l) => (
                  <div key={l.id} className="rounded-lg border border-line bg-panel p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/leads/${l.id}`} className="text-sm font-medium text-white hover:text-accent">{l.companyName}</Link>
                      <ScoreBadge score={l.score} />
                    </div>
                    <div className="mt-0.5 text-xs text-muted">{[l.industry, l.country].filter(Boolean).join(" · ") || "–"}</div>
                    <div className="mt-2"><StageSelect leadId={l.id} stage={l.stage} compact /></div>
                  </div>
                ))}
                {groups[i].length === 0 && <div className="px-1 py-4 text-center text-xs text-muted">Empty</div>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
