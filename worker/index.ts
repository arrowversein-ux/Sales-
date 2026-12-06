/**
 * ArrowVerse 24/7 agent worker for hosts that keep a process running (VPS, Railway).
 * On Hostinger web hosting use the cron URL instead (see SETUP.md).
 *   npm run worker
 */
import crypto from "node:crypto";
import { prisma } from "../lib/db";
import { logActivity } from "../lib/log";
import { runTick } from "../lib/agent/tick";

const OWNER = crypto.randomUUID();
let stopping = false;

async function main() {
  await logActivity("SYSTEM", "Agent worker started.");
  // Keep the lease and heartbeat fresh while long research tasks run.
  setInterval(() => {
    prisma.integration.updateMany({ where: { provider: "WORKER_LEASE", cursor: OWNER }, data: { lastCheckedAt: new Date() } })
      .then(async (r) => { if (r.count) await prisma.agentSettings.update({ where: { id: 1 }, data: { lastHeartbeatAt: new Date() } }); })
      .catch(() => {});
  }, 30_000);
  while (!stopping) {
    try { await runTick({ owner: OWNER }); } catch (e) { console.error("tick failed", e); }
    await new Promise((r) => setTimeout(r, 30_000));
  }
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { stopping = true; setTimeout(() => process.exit(0), 1000); });
main();
