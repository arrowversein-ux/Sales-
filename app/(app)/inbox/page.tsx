import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { PageHeader, Empty, StageBadge, ScoreBadge, fmtDate } from "@/components/ui";
import MessageEditor from "@/components/MessageEditor";
import ReplyBox from "@/components/ReplyBox";
import ActionButton from "@/components/ActionButton";
import { markThreadHandled } from "@/lib/actions";

const VIEWS = [
  { id: "approvals", label: "Needs approval" },
  { id: "attention", label: "Needs attention" },
  { id: "queued", label: "Approved, queued" },
  { id: "all", label: "All conversations" },
  { id: "failed", label: "Failed" },
] as const;

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const view = (sp.view ?? (sp.thread ? "all" : "approvals")) as (typeof VIEWS)[number]["id"];
  const counts = await Promise.all([
    prisma.emailMessage.count({ where: { status: "PENDING_APPROVAL" } }),
    prisma.emailThread.count({ where: { needsAttention: true } }),
    prisma.emailMessage.count({ where: { status: { in: ["APPROVED", "SENDING"] } } }),
    prisma.emailThread.count(),
    prisma.emailMessage.count({ where: { status: "FAILED" } }),
  ]);

  let items: { key: string; href: string; title: string; sub: string; date: Date; flag?: string }[] = [];
  if (view === "approvals" || view === "failed" || view === "queued") {
    const status = view === "approvals" ? ["PENDING_APPROVAL" as const] : view === "failed" ? ["FAILED" as const] : ["APPROVED" as const, "SENDING" as const];
    const msgs = await prisma.emailMessage.findMany({ where: { status: { in: status } }, include: { lead: true }, orderBy: { createdAt: "asc" }, take: 100 });
    items = msgs.map((m) => ({ key: m.id, href: `/inbox?view=${view}&msg=${m.id}`, title: m.lead?.companyName ?? m.toEmail, sub: `${m.kind.replace("_", "-").toLowerCase()} · ${m.subject}`, date: m.createdAt, flag: m.needsHuman || m.aiReasoning?.startsWith("Needs you") ? "needs you" : m.error && view === "queued" ? "waiting" : undefined }));
  } else {
    const where: Prisma.EmailThreadWhereInput = view === "attention" ? { needsAttention: true } : {};
    const threads = await prisma.emailThread.findMany({ where, include: { lead: true, messages: { orderBy: { createdAt: "desc" }, take: 1 } }, orderBy: { lastMessageAt: "desc" }, take: 100 });
    items = threads.map((t) => ({ key: t.id, href: `/inbox?view=${view}&thread=${t.id}`, title: t.lead?.companyName ?? t.messages[0]?.fromEmail ?? t.subject, sub: `${t.category ? t.category.replace(/_/g, " ") + " · " : ""}${t.subject}`, date: t.lastMessageAt, flag: t.needsAttention ? "attention" : undefined }));
  }

  const selectedMsg = sp.msg ? await prisma.emailMessage.findUnique({ where: { id: sp.msg }, include: { lead: { include: { contacts: { where: { isPrimary: true } } } } } }) : null;
  const thread = sp.thread ? await prisma.emailThread.findUnique({ where: { id: sp.thread }, include: { lead: true, messages: { orderBy: { createdAt: "asc" } } } }) : null;
  const lead = selectedMsg?.lead ?? thread?.lead ?? null;
  const previous = selectedMsg?.leadId ? await prisma.emailMessage.findMany({ where: { leadId: selectedMsg.leadId, id: { not: selectedMsg.id }, status: { in: ["SENT", "RECEIVED"] } }, orderBy: { createdAt: "asc" } }) : [];

  return (
    <>
      <PageHeader title="Inbox" sub="Every email the agent sends, receives or wants to send. Nothing cold goes out without your approval unless you've approved a campaign for auto-send." />
      <div className="mb-4 flex flex-wrap gap-2">
        {VIEWS.map((v, i) => <Link key={v.id} href={`/inbox?view=${v.id}`} className={view === v.id ? "btn-primary" : "btn-ghost"}>{v.label} <span className="opacity-70">{counts[i]}</span></Link>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <div className="max-h-[75vh] overflow-y-auto rounded-xl border border-line bg-panel">
          {items.length === 0 ? <div className="p-6"><Empty title="Nothing here" /></div> : (
            <ul className="divide-y divide-line">
              {items.map((it) => (
                <li key={it.key}>
                  <Link href={it.href} className={`block px-4 py-3 hover:bg-panel2 ${it.key === sp.msg || it.key === sp.thread ? "bg-panel2" : ""}`}>
                    <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium text-white">{it.title}</span><span className="shrink-0 text-[11px] text-muted">{fmtDate(it.date)}</span></div>
                    <div className="mt-0.5 truncate text-xs text-muted">{it.sub}</div>
                    {it.flag && <span className="mt-1 inline-block rounded bg-warn/15 px-1.5 text-[10px] font-semibold uppercase text-amber-300">{it.flag}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-4">
          {!selectedMsg && !thread && <div className="card"><Empty title="Select an email">Pick something from the list to read, edit or approve it.</Empty></div>}

          {selectedMsg && (
            <div className="card">
              {["PENDING_APPROVAL", "FAILED", "DRAFT"].includes(selectedMsg.status) ? (
                <MessageEditor id={selectedMsg.id} to={selectedMsg.toEmail} subject={selectedMsg.subject} body={selectedMsg.bodyText} kind={selectedMsg.kind}
                  reasoning={selectedMsg.aiReasoning} needsHuman={selectedMsg.aiReasoning?.startsWith("Needs you")} error={selectedMsg.error} />
              ) : (
                <div><div className="text-xs text-muted">{selectedMsg.status === "APPROVED" ? "approved · queued to send" : selectedMsg.status.toLowerCase()} · {fmtDate(selectedMsg.sentAt ?? selectedMsg.createdAt, true)}</div>{selectedMsg.error && <p className="mt-1 text-sm text-amber-300">{selectedMsg.error}</p>}<div className="mt-1 font-medium text-white">{selectedMsg.subject}</div><p className="mt-2 whitespace-pre-wrap text-sm text-soft">{selectedMsg.bodyText}</p></div>
              )}
              {previous.length > 0 && (
                <details className="mt-4"><summary className="cursor-pointer text-sm text-muted">Earlier emails with this lead ({previous.length})</summary>
                  <ul className="mt-2 space-y-2">{previous.map((m) => <li key={m.id} className="rounded-lg border border-line bg-panel2 p-3 text-xs"><div className="text-muted">{m.direction === "INBOUND" ? "Received" : "Sent"} {fmtDate(m.sentAt ?? m.receivedAt ?? m.createdAt, true)} · {m.subject}</div><p className="mt-1 whitespace-pre-wrap text-soft">{m.bodyText.slice(0, 800)}</p></li>)}</ul>
                </details>
              )}
            </div>
          )}

          {thread && (
            <div className="card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-medium text-white">{thread.subject}</h2>
                {thread.needsAttention && <ActionButton action={markThreadHandled.bind(null, thread.id)}>Mark handled</ActionButton>}
              </div>
              {thread.messages.map((m) => (
                <div key={m.id} className={`rounded-lg border p-3 ${m.direction === "INBOUND" ? "border-accent/30 bg-accent/5" : "border-line bg-panel2"}`}>
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-muted">
                    <span>{m.direction === "INBOUND" ? `From ${m.fromEmail}` : `To ${m.toEmail}`}{m.category && ` · ${m.category.replace(/_/g, " ")}`}{m.sentiment && ` · ${m.sentiment}`}</span>
                    <span>{m.status === "PENDING_APPROVAL" ? "AI draft · waiting for you" : m.status.toLowerCase()} · {fmtDate(m.sentAt ?? m.receivedAt ?? m.createdAt, true)}</span>
                  </div>
                  {m.status === "PENDING_APPROVAL" ? (
                    <div className="mt-3"><MessageEditor id={m.id} to={m.toEmail} subject={m.subject} body={m.bodyText} kind={m.kind} reasoning={m.aiReasoning} needsHuman={m.aiReasoning?.startsWith("Needs you")} /></div>
                  ) : (
                    <>
                      {m.aiReasoning && m.direction === "INBOUND" && <p className="mt-1 text-xs text-accent">AI summary: {m.aiReasoning}{m.needsHumanWhy && ` · Needs you: ${m.needsHumanWhy}`}</p>}
                      <p className="mt-2 whitespace-pre-wrap text-sm text-soft">{m.bodyText}</p>
                      {m.error && <p className="mt-1 text-xs text-red-300">{m.error}</p>}
                    </>
                  )}
                </div>
              ))}
              <ReplyBox threadId={thread.id} to={thread.messages.findLast((m) => m.direction === "INBOUND")?.fromEmail ?? thread.messages[0]?.toEmail ?? ""} />
            </div>
          )}

          {lead && (
            <div className="card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/leads/${lead.id}`} className="font-medium text-white hover:text-accent">{lead.companyName} →</Link>
                <div className="flex items-center gap-2"><ScoreBadge score={lead.score} /><StageBadge stage={lead.stage} /></div>
              </div>
              <p className="mt-2 text-sm text-muted">{lead.description ?? lead.intentSignal ?? ""}</p>
              {lead.marketingGaps && <p className="mt-2 text-sm text-soft"><span className="text-muted">Opportunities: </span>{lead.marketingGaps}</p>}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
