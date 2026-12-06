import crypto from "node:crypto";
import { runTick } from "@/lib/agent/tick";

// Called by a cron job every few minutes on hosts that don't keep a process running (Hostinger web hosting).
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = new URL(req.url).searchParams.get("key") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (secret.length < 16 || given.length !== secret.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}

async function handle(req: Request) {
  if (!authorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const budgetMs = Number(process.env.CRON_BUDGET_MS || 100_000);
  const result = await runTick({ budgetMs });
  return Response.json({ ok: true, ...result });
}
export const GET = handle;
export const POST = handle;
