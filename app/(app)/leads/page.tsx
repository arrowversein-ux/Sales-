import Link from "next/link";
import type { Prisma, Stage, Qualification } from "@prisma/client";
import { prisma } from "@/lib/db";
import { STAGES, SERVICES } from "@/lib/stages";
import { PageHeader, ScoreBadge, StageBadge, Empty, fmtDate } from "@/components/ui";

const PAGE = 50;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const where: Prisma.LeadWhereInput = {
    ...(sp.q ? { OR: [{ companyName: { contains: sp.q, mode: "insensitive" } }, { domain: { contains: sp.q, mode: "insensitive" } }, { contacts: { some: { email: { contains: sp.q, mode: "insensitive" } } } }] } : {}),
    ...(sp.country ? { country: sp.country } : {}),
    ...(sp.industry ? { industry: sp.industry } : {}),
    ...(sp.stage ? { stage: sp.stage as Stage } : {}),
    ...(sp.service ? { servicesNeeded: { has: sp.service } } : {}),
    ...(sp.minScore ? { score: { gte: parseInt(sp.minScore, 10) || 0 } } : {}),
    qualification: (sp.qual as Qualification) || { not: "REJECTED" },
  };
  const [leads, total, countries, industries] = await Promise.all([
    prisma.lead.findMany({ where, orderBy: [{ updatedAt: "desc" }], skip: (page - 1) * PAGE, take: PAGE, include: { contacts: { where: { isPrimary: true }, take: 1 } } }),
    prisma.lead.count({ where }),
    prisma.lead.findMany({ where: { country: { not: null } }, distinct: ["country"], select: { country: true }, orderBy: { country: "asc" } }),
    prisma.lead.findMany({ where: { industry: { not: null } }, distinct: ["industry"], select: { industry: true }, orderBy: { industry: "asc" } }),
  ]);
  const qs = (over: Record<string, string>) => "?" + new URLSearchParams(Object.entries({ ...sp, ...over }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <>
      <PageHeader title="Leads" sub={`${total} lead${total === 1 ? "" : "s"} match your filters`}>
        <a href={`/api/leads/export${qs({})}`} className="btn-ghost">Export CSV</a>
        <Link href="/leads/new" className="btn-primary">Add lead</Link>
      </PageHeader>

      <form className="card mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <input name="q" defaultValue={sp.q} placeholder="Search company, site, email" className="input col-span-2" />
        <select name="country" defaultValue={sp.country ?? ""} className="input"><option value="">All countries</option>{countries.map((c) => <option key={c.country}>{c.country}</option>)}</select>
        <select name="industry" defaultValue={sp.industry ?? ""} className="input"><option value="">All industries</option>{industries.map((c) => <option key={c.industry}>{c.industry}</option>)}</select>
        <select name="service" defaultValue={sp.service ?? ""} className="input"><option value="">Any service</option>{SERVICES.map((s) => <option key={s}>{s}</option>)}</select>
        <select name="stage" defaultValue={sp.stage ?? ""} className="input"><option value="">All stages</option>{STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
        <select name="minScore" defaultValue={sp.minScore ?? ""} className="input"><option value="">Any score</option>{[50, 60, 70, 80, 90].map((n) => <option key={n} value={n}>{n}+</option>)}</select>
        <div className="flex gap-2">
          <select name="qual" defaultValue={sp.qual ?? ""} className="input"><option value="">Hide rejected</option><option value="QUALIFIED">Qualified</option><option value="PENDING">Being researched</option><option value="REJECTED">Rejected</option></select>
        </div>
        <div className="col-span-2 flex gap-2 md:col-span-4 xl:col-span-8"><button className="btn-primary">Apply filters</button><Link href="/leads" className="btn-ghost">Clear</Link></div>
      </form>

      {leads.length === 0 ? <Empty title="No leads yet">When the agent is running it adds researched leads here. You can also add one yourself.</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-panel">
          <table className="w-full min-w-[1100px]">
            <thead className="border-b border-line"><tr>
              {["Company", "Contact", "Industry", "Country", "Score", "Services", "Source", "Status", "Last contacted", "Next follow-up"].map((h) => <th key={h} className="th">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-line">
              {leads.map((l) => (
                <tr key={l.id} className="hover:bg-panel2">
                  <td className="td"><Link href={`/leads/${l.id}`} className="font-medium text-white hover:text-accent">{l.companyName}</Link>{l.website && <div className="text-xs text-muted">{l.domain}</div>}</td>
                  <td className="td">{l.contacts[0] ? <><div>{l.contacts[0].name ?? "–"}</div><div className="text-xs text-muted">{l.contacts[0].email}</div></> : <span className="text-xs text-muted">No verified contact</span>}</td>
                  <td className="td">{l.industry ?? "–"}</td>
                  <td className="td">{l.country ?? "–"}</td>
                  <td className="td"><ScoreBadge score={l.score} /></td>
                  <td className="td max-w-48"><div className="flex flex-wrap gap-1">{l.servicesNeeded.slice(0, 2).map((s) => <span key={s} className="chip">{s}</span>)}{l.servicesNeeded.length > 2 && <span className="text-xs text-muted">+{l.servicesNeeded.length - 2}</span>}</div></td>
                  <td className="td max-w-40 truncate text-xs" title={l.source}>{l.source}</td>
                  <td className="td">{l.qualification === "REJECTED" ? <span className="chip text-muted">Rejected</span> : l.qualification === "PENDING" ? <span className="chip">Researching</span> : <StageBadge stage={l.stage} />}</td>
                  <td className="td text-xs">{fmtDate(l.lastContactedAt)}</td>
                  <td className="td text-xs">{fmtDate(l.nextFollowUpAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > PAGE && (
        <div className="mt-4 flex items-center justify-between text-sm text-muted">
          <span>Page {page} of {Math.ceil(total / PAGE)}</span>
          <div className="flex gap-2">
            {page > 1 && <Link className="btn-ghost" href={qs({ page: String(page - 1) })}>Previous</Link>}
            {page * PAGE < total && <Link className="btn-ghost" href={qs({ page: String(page + 1) })}>Next</Link>}
          </div>
        </div>
      )}
    </>
  );
}
