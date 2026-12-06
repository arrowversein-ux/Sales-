/**
 * One scheduler for both ways of running the agent:
 *  - a 24/7 worker process (VPS / Railway): calls runTick() every 30 seconds, no time limit;
 *  - a timer-driven host (Hostinger web hosting): a cron job calls /api/cron/tick every few minutes,
 *    and each run must finish inside the host's request limit, so it does at most one slow AI task.
 * Job timing is stored in the database so it survives restarts and works when nothing stays running.
 */
import crypto from "node:crypto";
import { prisma } from "../db";
import { getSettings } from "../settings";
import { logActivity, integrationError, integrationOk } from "../log";
import { aiConfigured, pingClaude } from "../ai";
import { hunterAccount, hunterConfigured } from "../contacts";
import { gmailProfile } from "../gmail";
import { runDiscovery, runUpwork } from "./discovery";
import { qualifyNext, researchNext } from "./qualify";
import { draftInitialEmails } from "./outreach";
import { draftFollowUps } from "./followups";
import { sendDue } from "./sender";
import { syncInbox } from "./inbox";
import { errMsg } from "./common";

type Settings = Awaited<ReturnType<typeof getSettings>>;
type Job = { name: string; everyMs: number; slow: boolean; needsRunning: boolean; enabled?: (s: Settings) => boolean; run: () => Promise<unknown> };

const MIN = 60_000;
const jobs: Job[] = [
  { name: "health", everyMs: 30 * MIN, slow: false, needsRunning: false, run: healthCheck },
  { name: "inbox", everyMs: 2 * MIN, slow: false, needsRunning: true, run: syncInbox },
  { name: "send", everyMs: 1 * MIN, slow: false, needsRunning: true, run: sendDue },
  // Slow AI tasks, in priority order: replying and writing first, research after.
  { name: "draft", everyMs: 5 * MIN, slow: true, needsRunning: true, enabled: () => aiConfigured(), run: () => draftInitialEmails(1) },
  { name: "followups", everyMs: 15 * MIN, slow: true, needsRunning: true, enabled: (s) => s.autoFollowUps && aiConfigured(), run: () => draftFollowUps(1) },
  { name: "qualify", everyMs: 2 * MIN, slow: true, needsRunning: true, enabled: () => aiConfigured(), run: qualifyNext },
  { name: "research", everyMs: 2 * MIN, slow: true, needsRunning: true, enabled: () => aiConfigured(), run: researchNext },
  { name: "discovery", everyMs: 60 * MIN, slow: true, needsRunning: true, enabled: (s) => s.autoResearch && aiConfigured(), run: runDiscovery },
  { name: "upwork", everyMs: 6 * 60 * MIN, slow: true, needsRunning: true, enabled: (s) => s.upworkEnabled && aiConfigured(), run: runUpwork },
];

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

const LEASE_MS = 2 * MIN;

/** Only one runner at a time (prevents double sends if a cron run overlaps or two workers start). */
export async function acquireLease(owner: string, holdMs = LEASE_MS): Promise<boolean> {
  await prisma.integration.upsert({ where: { provider: "WORKER_LEASE" }, create: { provider: "WORKER_LEASE", status: "LEASE", cursor: "", lastCheckedAt: new Date(0) }, update: {} });
  const r = await prisma.integration.updateMany({
    where: { provider: "WORKER_LEASE", OR: [{ cursor: owner }, { lastCheckedAt: { lt: new Date(Date.now() - holdMs) } }] },
    data: { cursor: owner, lastCheckedAt: new Date() },
  });
  return r.count === 1;
}
export async function releaseLease(owner: string) {
  await prisma.integration.updateMany({ where: { provider: "WORKER_LEASE", cursor: owner }, data: { lastCheckedAt: new Date(0) } });
}

/**
 * Runs every job that is due. With a time budget (cron mode) it runs all quick jobs plus at most one
 * slow AI job, and skips anything it can't finish in time.
 */
export async function runTick(opts: { owner?: string; budgetMs?: number } = {}) {
  const owner = opts.owner ?? crypto.randomUUID();
  const started = Date.now();
  const budget = opts.budgetMs ?? Infinity;
  const ran: string[] = [];
  if (!(await acquireLease(owner, Number.isFinite(budget) ? budget + 30_000 : LEASE_MS))) return { ran, skipped: "another run is in progress" };
  try {
    let s = await getSettings();
    await prisma.agentSettings.update({ where: { id: 1 }, data: { lastHeartbeatAt: new Date() } });
    const states = Object.fromEntries((await prisma.jobState.findMany()).map((j) => [j.name, j]));
    let slowDone = false;
    for (const job of jobs) {
      if (job.needsRunning && !s.running) continue;
      if (job.enabled && !job.enabled(s)) continue;
      if (job.slow && slowDone && Number.isFinite(budget)) continue;
      if (Date.now() - started > budget * 0.25 && job.slow) continue; // not enough time left for AI work
      const st = states[job.name];
      const backoff = Math.min(60 * MIN, job.everyMs * 2 ** (st?.failures ?? 0));
      if (st && Date.now() - st.lastRunAt.getTime() < backoff) continue;
      await prisma.jobState.upsert({ where: { name: job.name }, create: { name: job.name, lastRunAt: new Date() }, update: { lastRunAt: new Date() } });
      try {
        const result = await job.run();
        await prisma.jobState.update({ where: { name: job.name }, data: { failures: 0 } });
        ran.push(job.name);
        // A slow job that found nothing to do doesn't use up this run's slot.
        if (job.slow && result !== null && result !== 0) slowDone = true;
      } catch (e) {
        const failures = (st?.failures ?? 0) + 1;
        await prisma.jobState.update({ where: { name: job.name }, data: { failures } });
        const msg = errMsg(e);
        await logActivity("SYSTEM", `Task "${job.name}" failed (attempt ${failures}): ${msg}`, { level: "ERROR" });
        if (/anthropic|api key|x-api-key|overloaded|credit balance|authentication_error/i.test(msg)) await integrationError("ANTHROPIC", e);
        if (job.slow) slowDone = true;
      } finally {
        await prisma.agentSettings.update({ where: { id: 1 }, data: { currentTask: null, lastHeartbeatAt: new Date() } }).catch(() => {});
      }
      s = await getSettings(); // you may have paused the agent meanwhile
      if (Date.now() - started > budget) break;
    }
  } finally {
    if (Number.isFinite(budget)) await releaseLease(owner);
  }
  return { ran };
}
