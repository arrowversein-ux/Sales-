import Link from "next/link";
import { prisma } from "@/lib/db";
import { PageHeader, Empty, fmtDate } from "@/components/ui";
import ActionButton from "@/components/ActionButton";
import { markNotificationsRead } from "@/lib/actions";

const TYPES = [
  ["", "Everything"], ["RESEARCH", "Researching"], ["DISCOVERY", "Discovering leads"], ["VERIFY", "Verifying contacts"], ["QUALIFY", "Qualifying"],
  ["WRITE", "Writing emails"], ["SEND", "Sending"], ["RECEIVE", "Receiving replies"], ["FOLLOW_UP", "Following up"], ["INBOX", "Inbox"], ["SYSTEM", "System"], ["INTEGRATION", "Integrations"], ["errors", "Errors only"],
] as const;

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const t = sp.type ?? "";
  const [logs, notes] = await Promise.all([
    prisma.activityLog.findMany({ where: t === "errors" ? { level: { in: ["ERROR", "WARN"] } } : t ? { type: t } : {}, orderBy: { createdAt: "desc" }, take: 200, include: { lead: { select: { id: true, companyName: true } } } }),
    prisma.notification.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  return (
    <>
      <PageHeader title="Agent activity" sub="A live record of everything the agent does. Refreshes automatically." />
      <section id="notifications" className="card mb-6">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-medium text-white">Notifications</h2>{notes.some((n) => !n.read) && <ActionButton action={markNotificationsRead}>Mark all read</ActionButton>}</div>
        {notes.length === 0 ? <p className="text-sm text-muted">No notifications yet.</p> : (
          <ul className="divide-y divide-line">{notes.map((n) => (
            <li key={n.id} className="flex gap-3 py-2.5 text-sm">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? "bg-line" : n.kind.includes("error") || n.kind.includes("failed") ? "bg-bad" : "bg-accent"}`} />
              <div className="min-w-0 flex-1"><div className="text-white">{n.title}</div><div className="whitespace-pre-wrap text-xs text-muted">{n.body}</div></div>
              <div className="shrink-0 text-right text-xs text-muted">{fmtDate(n.createdAt, true)}{n.leadId && <div><Link href={`/leads/${n.leadId}`} className="text-accent">Lead →</Link></div>}</div>
            </li>))}
          </ul>
        )}
      </section>
      <div className="mb-3 flex flex-wrap gap-1.5">{TYPES.map(([id, l]) => <Link key={id} href={id ? `/activity?type=${id}` : "/activity"} className={`rounded-full border px-3 py-1 text-xs ${t === id ? "border-accent bg-accent/15 text-white" : "border-line text-muted hover:text-white"}`}>{l}</Link>)}</div>
      {logs.length === 0 ? <Empty title="No activity yet" /> : (
        <div className="overflow-hidden rounded-xl border border-line bg-panel">
          <ul className="divide-y divide-line">{logs.map((a) => (
            <li key={a.id} className="grid grid-cols-[110px_1fr] gap-3 px-4 py-2.5 text-sm sm:grid-cols-[150px_120px_1fr]">
              <span className="text-xs tabular-nums text-muted">{fmtDate(a.createdAt, true)}</span>
              <span className="hidden text-xs text-muted sm:block">{a.type.replace("_", " ").toLowerCase()}</span>
              <span className={a.level === "ERROR" ? "text-red-300" : a.level === "WARN" ? "text-amber-200" : "text-soft"}>
                {a.message}{a.lead && <> · <Link href={`/leads/${a.lead.id}`} className="text-accent">{a.lead.companyName}</Link></>}
              </span>
            </li>))}
          </ul>
        </div>
      )}
    </>
  );
}
