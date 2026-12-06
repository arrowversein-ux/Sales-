import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PageHeader, ScoreBadge, VerdictBadge, Provenance, fmtDate } from "@/components/ui";
import StageSelect from "@/components/StageSelect";
import ActionButton from "@/components/ActionButton";
import FormAction from "@/components/FormAction";
import { approveRejectedLead, eraseLead, makePrimary, requalify, updateLeadDeal, verifyContactNow } from "@/lib/actions";
import { stageLabel } from "@/lib/stages";

type Prov = Record<string, { status?: string; source?: string }>;

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lead = await prisma.lead.findUnique({
    where: { id },
    include: {
      contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      messages: { orderBy: { createdAt: "asc" } },
      stageChanges: { orderBy: { createdAt: "desc" }, take: 20 },
      activities: { orderBy: { createdAt: "desc" }, take: 30 },
      campaign: true,
    },
  });
  if (!lead) notFound();
  const p = (lead.provenance ?? {}) as Prov;
  const sb = (lead.scoreBreakdown ?? {}) as Record<string, number | string>;
  const Row = ({ label, value, k }: { label: string; value?: string | null; k?: string }) => (
    <div className="grid grid-cols-3 gap-3 py-2">
      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
      <dd className="col-span-2 text-sm text-soft">{value || <span className="text-muted">Unavailable</span>}{k && <Provenance {...(p[k] ?? {})} />}</dd>
    </div>
  );

  return (
    <>
      <div className="mb-2 text-sm"><Link href="/leads" className="text-muted hover:text-white">← Leads</Link></div>
      <PageHeader title={lead.companyName} sub={`${lead.industry ?? "Industry unknown"} · ${[lead.city, lead.country].filter(Boolean).join(", ") || "Location unknown"} · added ${fmtDate(lead.createdAt)}`}>
        <ScoreBadge score={lead.score} />
        <StageSelect leadId={lead.id} stage={lead.stage} />
      </PageHeader>

      {lead.qualification === "REJECTED" && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel2 p-4 text-sm">
          <span className="text-soft">The agent didn't qualify this lead: {lead.rejectReason}</span>
          <span className="flex gap-2"><ActionButton action={approveRejectedLead.bind(null, lead.id)}>Qualify anyway</ActionButton><ActionButton action={requalify.bind(null, lead.id)}>Research again</ActionButton></span>
        </div>
      )}
      {lead.lastError && <div className="mb-4 rounded-xl border border-bad/40 bg-bad/5 p-3 text-sm text-red-300">Last research attempt failed: {lead.lastError}</div>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <section className="card">
            <h2 className="mb-2 font-medium text-white">Research</h2>
            <dl className="divide-y divide-line">
              <Row label="Website" value={lead.website} k="website" />
              <Row label="Industry" value={lead.industry} k="industry" />
              <Row label="Country / city" value={[lead.city, lead.country].filter(Boolean).join(", ")} k="country" />
              <Row label="Business size" value={lead.businessSize} k="businessSize" />
              <Row label="Maturity" value={lead.maturity} k="maturity" />
              <Row label="About" value={lead.description} />
              <Row label="Current marketing" value={lead.currentMarketing} k="currentMarketing" />
              <Row label="Marketing gaps" value={lead.marketingGaps} />
              <Row label="Services needed" value={lead.servicesNeeded.join(", ")} />
              <Row label="Why ArrowVerse" value={lead.whyArrowVerse} />
              <Row label="Est. budget" value={lead.budgetEstimate} k="budgetEstimate" />
              <Row label="Buying signal" value={lead.intentSignal} />
              <div className="grid grid-cols-3 gap-3 py-2"><dt className="text-xs uppercase tracking-wide text-muted">Lead source</dt><dd className="col-span-2 text-sm text-soft">{lead.source}{lead.sourceUrl && <> · <a className="text-accent underline" href={lead.sourceUrl} target="_blank" rel="noreferrer">view source</a></>}</dd></div>
            </dl>
          </section>

          <section className="card">
            <h2 className="mb-3 font-medium text-white">Contacts</h2>
            {lead.contacts.length === 0 ? <p className="text-sm text-muted">No public, verifiable contact found yet.</p> : (
              <ul className="divide-y divide-line">
                {lead.contacts.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <div className="text-sm text-white">{c.name ?? "Name unavailable"} {c.isPrimary && <span className="chip ml-1">Primary</span>}</div>
                      <div className="text-xs text-muted">{c.title ?? "Role unavailable"} · {c.email}</div>
                      <div className="mt-0.5 text-[11px] text-muted">Source: {c.source}{c.sourceUrl && <> · <a href={c.sourceUrl} className="underline" target="_blank" rel="noreferrer">page</a></>}{c.confidence != null && ` · confidence ${c.confidence}%`}{c.verifiedBy && ` · checked by ${c.verifiedBy} ${fmtDate(c.verifiedAt)}`}{c.linkedinUrl && <> · <a href={c.linkedinUrl} className="underline" target="_blank" rel="noreferrer">LinkedIn</a></>}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <VerdictBadge v={c.emailVerdict} />
                      <ActionButton action={verifyContactNow.bind(null, c.id)} className="btn-ghost py-1 text-xs">Verify</ActionButton>
                      {!c.isPrimary && c.emailVerdict === "VALID" && <ActionButton action={makePrimary.bind(null, c.id)} className="btn-ghost py-1 text-xs">Make primary</ActionButton>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <div className="mb-3 flex items-center justify-between"><h2 className="font-medium text-white">Communication history</h2><Link href="/inbox" className="text-sm text-accent">Open inbox →</Link></div>
            {lead.messages.length === 0 ? <p className="text-sm text-muted">No emails yet.</p> : (
              <ol className="space-y-3">
                {lead.messages.map((m) => (
                  <li key={m.id} className={`rounded-lg border p-3 ${m.direction === "INBOUND" ? "border-accent/30 bg-accent/5" : "border-line bg-panel2"}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                      <span>{m.direction === "INBOUND" ? `From ${m.fromEmail}` : `To ${m.toEmail}`} · {m.kind.replace("_", "-").toLowerCase()}{m.category && ` · ${m.category.replace(/_/g, " ")}`}</span>
                      <span>{m.status.replace("_", " ").toLowerCase()} · {fmtDate(m.sentAt ?? m.receivedAt ?? m.createdAt, true)}</span>
                    </div>
                    <div className="mt-1 text-sm font-medium text-white">{m.subject}</div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-soft">{m.bodyText.slice(0, 1200)}</p>
                    {m.error && <p className="mt-1 text-xs text-red-300">{m.error}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <div className="space-y-4">
          <section className="card">
            <h2 className="mb-2 font-medium text-white">Lead score {lead.score ?? "–"}/100</h2>
            {lead.score == null ? <p className="text-sm text-muted">Not scored yet.</p> : (
              <ul className="space-y-1.5 text-sm">
                {([["Ability to pay ₹30k+/mo", "budgetCapacity", 30], ["Buying intent", "buyingIntent", 25], ["Service fit", "serviceFit", 20], ["Marketing gap", "marketingGap", 15], ["Reachable decision maker", "contactReachability", 10]] as const).map(([l, k, max]) => (
                  <li key={k}>
                    <div className="flex justify-between text-xs text-muted"><span>{l}</span><span className="tabular-nums text-soft">{sb[k] ?? 0}/{max}</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-panel2"><div className="h-1.5 rounded-full bg-accent" style={{ width: `${(Number(sb[k] ?? 0) / max) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
            {sb.reasoning && <p className="mt-3 text-xs text-muted">{String(sb.reasoning)}</p>}
          </section>

          <section className="card">
            <h2 className="mb-3 font-medium text-white">Deal</h2>
            <FormAction action={updateLeadDeal.bind(null, lead.id)} className="space-y-3">
              <div><label className="label">Monthly value (₹)</label><input name="dealValueMonthly" defaultValue={lead.dealValueMonthly ?? ""} inputMode="numeric" className="input" /></div>
              <div><label className="label">Revenue collected so far (₹)</label><input name="revenueCollected" defaultValue={lead.revenueCollected ?? ""} inputMode="numeric" className="input" /></div>
              <div><label className="label">Next follow-up</label><input type="date" name="nextFollowUpAt" defaultValue={lead.nextFollowUpAt?.toISOString().slice(0, 10) ?? ""} className="input" /></div>
              <div><label className="label">Lost reason</label><input name="lostReason" defaultValue={lead.lostReason ?? ""} className="input" /></div>
              <div><label className="label">Notes</label><textarea name="notes" rows={4} defaultValue={lead.notes ?? ""} className="input" /></div>
            </FormAction>
          </section>

          <section className="card text-sm">
            <h2 className="mb-2 font-medium text-white">Status history</h2>
            <ul className="space-y-1 text-xs text-muted">{lead.stageChanges.map((s) => <li key={s.id}>{fmtDate(s.createdAt, true)} · {s.fromStage ? `${stageLabel(s.fromStage)} → ` : ""}<span className="text-soft">{stageLabel(s.toStage)}</span>{s.byUser ? " (you)" : " (agent)"}</li>)}</ul>
            {lead.campaign && <p className="mt-3 text-xs text-muted">Campaign: {lead.campaign.name}</p>}
            <p className="mt-1 text-xs text-muted">Follow-ups sent: {lead.followUpsSent}{lead.sequenceStopped ? " · sequence stopped" : ""}</p>
          </section>

          <section className="card text-sm">
            <h2 className="mb-2 font-medium text-white">Agent log for this lead</h2>
            <ul className="max-h-64 space-y-1.5 overflow-y-auto text-xs">{lead.activities.map((a) => <li key={a.id} className={a.level === "ERROR" ? "text-red-300" : "text-muted"}>{fmtDate(a.createdAt, true)} · {a.message}</li>)}</ul>
          </section>

          <ActionButton action={eraseLead.bind(null, lead.id)} className="btn-danger w-full" confirm="Erase this lead and its emails permanently? Their addresses stay on the do-not-contact list.">Erase lead (privacy request)</ActionButton>
        </div>
      </div>
    </>
  );
}
