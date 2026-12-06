import Nav from "@/components/Nav";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import AgentStatus from "@/components/AgentStatus";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  const [s, approvals, attention, unread, errors, opps] = await Promise.all([
    getSettings(),
    prisma.emailMessage.count({ where: { status: "PENDING_APPROVAL" } }),
    prisma.emailThread.count({ where: { needsAttention: true } }),
    prisma.notification.count({ where: { read: false } }),
    prisma.integration.count({ where: { status: "ERROR" } }),
    prisma.opportunity.count({ where: { status: "NEW" } }),
  ]);
  return (
    <div className="min-h-screen">
      <Nav badges={{ "/inbox": approvals + attention, "/settings": errors, "/opportunities": opps }} />
      <div className="lg:pl-60">
        <AgentStatus running={s.running} heartbeat={s.lastHeartbeatAt?.toISOString() ?? null} task={s.currentTask} unread={unread} />
        <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
