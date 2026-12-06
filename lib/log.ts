import type { LogLevel, Prisma } from "@prisma/client";
import { prisma } from "./db";

export type ActivityType =
  | "RESEARCH" | "DISCOVERY" | "VERIFY" | "QUALIFY" | "WRITE" | "SEND"
  | "RECEIVE" | "FOLLOW_UP" | "INBOX" | "SYSTEM" | "INTEGRATION";

export async function logActivity(
  type: ActivityType,
  message: string,
  opts: { level?: LogLevel; leadId?: string | null; meta?: Prisma.InputJsonValue } = {},
) {
  try {
    await prisma.activityLog.create({
      data: { type, message: message.slice(0, 2000), level: opts.level ?? "INFO", leadId: opts.leadId ?? null, meta: opts.meta },
    });
  } catch (e) {
    console.error("[log] failed", e);
  }
  const line = `[${new Date().toISOString()}] ${type} ${opts.level ?? "INFO"}: ${message}`;
  if (opts.level === "ERROR") console.error(line);
  else console.log(line);
}

export async function audit(
  userId: string | null,
  action: string,
  entity: string,
  entityId?: string | null,
  detail?: Prisma.InputJsonValue,
  ip?: string | null,
) {
  await prisma.auditLog.create({ data: { userId, action, entity, entityId: entityId ?? null, detail, ip: ip ?? null } });
}

export async function notify(kind: string, title: string, body: string, leadId?: string | null) {
  await prisma.notification.create({ data: { kind, title, body: body.slice(0, 4000), leadId: leadId ?? null } });
}

/** Record an integration failure: marks the integration, logs it and raises a dashboard notification (once per hour). */
export async function integrationError(provider: string, err: unknown) {
  let msg = err instanceof Error ? err.message : String(err);
  if (provider === "GOOGLE" && /invalid_grant|token has been expired or revoked/i.test(msg)) {
    msg = "Gmail connection expired. Go to Settings → Integrations and click Reconnect Gmail. (Personal @gmail.com connections expire every 7 days while the Google app is in Testing.)";
  }
  const existing = await prisma.integration.findUnique({ where: { provider } });
  await prisma.integration.upsert({
    where: { provider },
    create: { provider, status: "ERROR", lastError: msg, lastCheckedAt: new Date() },
    update: { status: "ERROR", lastError: msg, lastCheckedAt: new Date() },
  });
  await logActivity("INTEGRATION", `${provider} failed: ${msg}`, { level: "ERROR" });
  const recent = await prisma.notification.findFirst({
    where: { kind: "integration_error", title: { contains: provider }, createdAt: { gt: new Date(Date.now() - 3600_000) } },
  });
  if (!recent || existing?.status !== "ERROR") {
    await notify("integration_error", `${provider} integration failed`, msg);
  }
}

export async function integrationOk(provider: string, accountEmail?: string) {
  await prisma.integration.upsert({
    where: { provider },
    create: { provider, status: "CONNECTED", accountEmail, lastCheckedAt: new Date() },
    update: { status: "CONNECTED", lastError: null, lastCheckedAt: new Date(), ...(accountEmail ? { accountEmail } : {}) },
  });
}
