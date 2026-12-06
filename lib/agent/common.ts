import type { Lead, Stage } from "@prisma/client";
import { prisma } from "../db";
import { emailDomain } from "../domain";
import { stageIndex } from "../stages";
import { logActivity } from "../log";

export async function isSuppressed(email: string) {
  const e = email.toLowerCase();
  const hit = await prisma.suppression.findFirst({ where: { OR: [{ email: e }, { domain: emailDomain(e) }] } });
  return !!hit;
}

export async function suppress(email: string, reason: string, source: string) {
  const e = email.toLowerCase();
  await prisma.suppression.upsert({ where: { email: e }, create: { email: e, reason, source }, update: {} });
  // Stop everything queued to this address.
  await prisma.emailMessage.updateMany({
    where: { toEmail: e, direction: "OUTBOUND", status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED"] } },
    data: { status: "CANCELLED", error: `Cancelled: ${reason}` },
  });
  const contacts = await prisma.contact.findMany({ where: { email: e }, select: { leadId: true } });
  for (const c of contacts) {
    await prisma.lead.update({ where: { id: c.leadId }, data: { sequenceStopped: true, nextFollowUpAt: null } });
  }
  await logActivity("INBOX", `Added ${e} to the do-not-contact list (${reason}).`);
}

/** Moves a lead's stage. Automatic moves only go forward; manual moves can go anywhere. */
export async function changeStage(leadId: string, to: Stage, opts: { byUser?: boolean; force?: boolean } = {}) {
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { stage: true } });
  if (!lead || lead.stage === to) return false;
  if (!opts.byUser && !opts.force) {
    if (lead.stage === "WON" || lead.stage === "LOST") return false;
    if (to !== "LOST" && stageIndex(to) < stageIndex(lead.stage)) return false;
  }
  await prisma.$transaction([
    prisma.lead.update({ where: { id: leadId }, data: { stage: to, ...(to === "WON" ? { wonAt: new Date() } : {}) } }),
    prisma.stageChange.create({ data: { leadId, fromStage: lead.stage, toStage: to, byUser: !!opts.byUser } }),
  ]);
  return true;
}

/** The lead record as shown to the AI: verified facts plus clearly labelled estimates. */
export function leadForAI(lead: Lead) {
  return {
    company: lead.companyName,
    website: lead.website,
    industry: lead.industry,
    country: lead.country,
    city: lead.city,
    description: lead.description,
    businessSize: lead.businessSize,
    currentMarketing: lead.currentMarketing,
    marketingGaps: lead.marketingGaps,
    servicesNeeded: lead.servicesNeeded,
    whyArrowVerse: lead.whyArrowVerse,
    intentSignal: lead.intentSignal,
    provenance: lead.provenance,
  };
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
