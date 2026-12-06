/**
 * ArrowVerse 24/7 agent worker. Runs as its own process (separate from the dashboard),
 * so the agent keeps working when nobody has the dashboard open.
 *   npm run worker
 */
import crypto from "node:crypto";
import { prisma } from "../lib/db";
import { getSettings } from "../lib/settings";
import { logActivity, integrationError, integrationOk } from "../lib/log";
import { aiConfigured, pingClaude } from "../lib/ai";
import { hunterAccount, hunterConfigured } from "../lib/contacts";
import { gmailProfile } from "../lib/gmail";
import { runDiscovery } from "../lib/agent/discovery";
import { qualifyNext } from "../lib/agent/qualify";
import { draftInitialEmails } from "../lib/agent/outreach";
import { draftFollowUps } from "../lib/agent/followups";
import { sendDue } from "../lib/agent/sender";
import { syncInbox } from "../lib/agent/inbox";
import { errMsg } from "../lib/agent/common";

const WORKER_ID = crypto.randomUUID();
const TICK_MS = 30_000;
const lastRun: Record<string, number> = {};
const failures: Record<string, number> = {};

type Job = { name: string; everyMs: number; needsRunning: boolean; enabled?: (s: Awaited<ReturnType<typeof getSettings>>) => boolean; run: () => Promise<unknown> };

const jobs: Job[] = [
  { name: "health", everyMs: 30 * 60_000, needsRunning: false, run: healthCheck },
  { name: "inbox", everyMs: 2 * 60_000, needsRunning: true, run: syncInbox },
  { name: "send", everyMs: 60_000, needsRunning: true, run: sendDue },
  { name: "qualify", everyMs: 2 * 60_000, needsRunning: true, enabled: () => aiConfigured(), run: qualifyNext },
  { name: "draft", everyMs: 5 * 60_000, needsRunning: true, enabled: () => aiConfigured(), run: () => draftInitialEmails(3) },
  { name: "followups", everyMs: 15 * 60_000, needsRunning: true, enabled: (s) => s.autoFollowUps && aiConfigured(), run: () => draftFollowUps(3) },
  { name: "discovery", everyMs: 60 * 60_000, needsRunning: true, enabled: (s) => s.autoResearch && aiConfigured(), run: runDiscovery },
];

/** Only one worker may act at a time (prevents double sends if two copies are started). */
async function holdLease(): Promise<boolean> {
  const stale = new Date(Date.now() - 2 * 60_000);
  await prisma.integration.upsert({ where: { provider: "WORKER_LEASE" }, create: { provider: "WORKER_LEASE", status: "LEASE", cursor: WORKER_ID, lastCheckedAt: new Date() }, update: {} });
  const r = await prisma.integration.updateMany({
    where: { provider: "WORKER_LEASE", OR: [{ cursor: WORKER_ID }, { lastCheckedAt: { lt: stale } }] },
    data: { cursor: WORKER_ID, lastCheckedAt: new Date() },
  });
  return r.count === 1;
}

async function healthCheck() {
  const g = await prisma.integration.findUnique({ where: { provider: "GOOGLE" } });
  if (g?.secretEnc) {
    try { const p = await gmailProfile(); await integrationOk("GOOGLE", p.emailAddress ?? undefined); } catch (e) { await integrationError("GOOGLE", e); }
  }
  if (aiConfigured()) {
    try { await pingClaude(); await integrationOk("ANTHROPIC"); } catch (e) { await integrationError("ANTHROPIC", e); }
  }
  if (hunterConfigured()) {
    try { const a = await hunterAccount(); await integrationOk("HUNTER", a.email); } catch (e) { await integrationError("HUNTER", e); }
  }
}

async function tick() {
  if (!(await holdLease())) return;
  const s = await getSettings();
  await prisma.agentSettings.update({ where: { id: 1 }, data: { lastHeartbeatAt: new Date() } });
  for (const job of jobs) {
    if (job.needsRunning && !s.running) continue;
    if (job.enabled && !job.enabled(s)) continue;
    // Back off exponentially after repeated failures (max 1 hour).
    const backoff = Math.min(60 * 60_000, job.everyMs * 2 ** (failures[job.name] ?? 0));
    if (Date.now() - (lastRun[job.name] ?? 0) < backoff) continue;
    lastRun[job.name] = Date.now();
    try {
      await job.run();
      failures[job.name] = 0;
    } catch (e) {
      failures[job.name] = (failures[job.name] ?? 0) + 1;
      const msg = errMsg(e);
      await logActivity("SYSTEM", `Task "${job.name}" failed (attempt ${failures[job.name]}): ${msg}`, { level: "ERROR" });
      if (/anthropic|api key|x-api-key|overloaded|credit balance|authentication_error/i.test(msg)) await integrationError("ANTHROPIC", e);
    } finally {
      await prisma.agentSettings.update({ where: { id: 1 }, data: { currentTask: null, lastHeartbeatAt: new Date() } }).catch(() => {});
    }
    // Re-read in case you paused the agent mid-tick.
    if (job.needsRunning && !(await getSettings()).running) break;
  }
}

let stopping = false;
async function main() {
  await logActivity("SYSTEM", "Agent worker started.");
  // Keep the lease and heartbeat fresh while long research tasks run.
  setInterval(() => {
    prisma.integration.updateMany({ where: { provider: "WORKER_LEASE", cursor: WORKER_ID }, data: { lastCheckedAt: new Date() } })
      .then(async (r) => { if (r.count) await prisma.agentSettings.update({ where: { id: 1 }, data: { lastHeartbeatAt: new Date() } }); })
      .catch(() => {});
  }, 30_000);
  while (!stopping) {
    try { await tick(); } catch (e) { console.error("tick failed", e); }
    await new Promise((r) => setTimeout(r, TICK_MS));
  }
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { stopping = true; setTimeout(() => process.exit(0), 1000); });
main();
