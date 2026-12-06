import { prisma } from "@/lib/db";

export async function GET() {
  try {
    const s = await prisma.agentSettings.findUnique({ where: { id: 1 }, select: { lastHeartbeatAt: true, running: true } });
    const workerAlive = !!s?.lastHeartbeatAt && Date.now() - s.lastHeartbeatAt.getTime() < 11 * 60_000;
    return Response.json({ ok: true, db: true, workerAlive, running: !!s?.running });
  } catch {
    return Response.json({ ok: false, db: false }, { status: 503 });
  }
}
