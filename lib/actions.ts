"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import type { MessageKind, Region, Stage } from "@prisma/client";
import { prisma } from "./db";
import { requireUser, clientIp } from "./auth";
import { audit, logActivity } from "./log";
import { normalizeDomain, regionFor, isValidEmailSyntax, emailDomain } from "./domain";
import { changeStage, suppress } from "./agent/common";
import { sendMessage } from "./agent/sender";
import { STAGES } from "./stages";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string, d = 0) => { const n = parseInt(str(f, k).replace(/[,₹\s]/g, ""), 10); return Number.isFinite(n) ? n : d; };
const list = (f: FormData, k: string) => str(f, k).split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
const bool = (f: FormData, k: string) => f.get(k) === "on" || f.get(k) === "true";

async function who() {
  const u = await requireUser();
  return { ...u, ip: await clientIp() };
}

// ------------------------------------------------------------ Leads

export async function setStage(leadId: string, stage: Stage) {
  const u = await who();
  if (!STAGES.some((s) => s.id === stage)) throw new Error("Bad stage");
  await changeStage(leadId, stage, { byUser: true });
  if (stage === "LOST" || stage === "WON") await prisma.lead.update({ where: { id: leadId }, data: { sequenceStopped: true, nextFollowUpAt: null } });
  await audit(u.userId, "lead.stage", "lead", leadId, { stage }, u.ip);
  revalidatePath("/pipeline"); revalidatePath("/leads"); revalidatePath(`/leads/${leadId}`);
}

export async function updateLeadDeal(leadId: string, f: FormData) {
  const u = await who();
  const data = {
    dealValueMonthly: str(f, "dealValueMonthly") ? int(f, "dealValueMonthly") : null,
    revenueCollected: str(f, "revenueCollected") ? int(f, "revenueCollected") : null,
    lostReason: str(f, "lostReason") || null,
    notes: str(f, "notes") || null,
    nextFollowUpAt: str(f, "nextFollowUpAt") ? new Date(str(f, "nextFollowUpAt")) : null,
  };
  await prisma.lead.update({ where: { id: leadId }, data });
  await audit(u.userId, "lead.update", "lead", leadId, data, u.ip);
  revalidatePath(`/leads/${leadId}`);
}

export async function addLeadManually(f: FormData) {
  const u = await who();
  const domain = normalizeDomain(str(f, "website"));
  if (!str(f, "companyName")) throw new Error("Company name is required");
  if (domain && (await prisma.lead.findUnique({ where: { domain } }))) throw new Error("A lead with this website already exists.");
  const country = str(f, "country") || null;
  const lead = await prisma.lead.create({
    data: {
      companyName: str(f, "companyName"), domain, website: domain ? `https://${domain}` : null, country, region: regionFor(country),
      industry: str(f, "industry") || null, source: `Added manually${str(f, "source") ? `: ${str(f, "source")}` : ""}`,
      notes: str(f, "notes") || null, qualification: str(f, "research") === "on" && domain ? "PENDING" : "QUALIFIED",
      stage: str(f, "research") === "on" && domain ? "NEW" : "QUALIFIED",
    },
  });
  await prisma.stageChange.create({ data: { leadId: lead.id, toStage: lead.stage, byUser: true } });
  const email = str(f, "email").toLowerCase();
  if (email && isValidEmailSyntax(email)) {
    await prisma.contact.create({
      data: { leadId: lead.id, email, name: str(f, "contactName") || null, title: str(f, "contactTitle") || null, source: "Added manually by you", emailVerdict: "UNVERIFIED" },
    });
  }
  await audit(u.userId, "lead.create", "lead", lead.id, { companyName: lead.companyName }, u.ip);
  redirect(`/leads/${lead.id}`);
}

export async function verifyContactNow(contactId: string) {
  const u = await who();
  const { verifyEmail } = await import("./contacts");
  const c = await prisma.contact.findUniqueOrThrow({ where: { id: contactId } });
  const v = await verifyEmail(c.email);
  const hasPrimary = await prisma.contact.count({ where: { leadId: c.leadId, isPrimary: true } });
  await prisma.contact.update({ where: { id: contactId }, data: { emailVerdict: v.verdict, verifiedBy: v.provider, verifiedAt: new Date(), isPrimary: v.verdict === "VALID" && hasPrimary === 0 ? true : c.isPrimary } });
  await logActivity("VERIFY", `${c.email}: ${v.verdict.toLowerCase()} via ${v.provider} (checked by you).`, { leadId: c.leadId });
  await audit(u.userId, "contact.verify", "contact", contactId, v, u.ip);
  revalidatePath(`/leads/${c.leadId}`);
}

export async function makePrimary(contactId: string) {
  const u = await who();
  const c = await prisma.contact.findUniqueOrThrow({ where: { id: contactId } });
  if (c.emailVerdict !== "VALID") throw new Error("Only verified addresses can be the primary contact.");
  await prisma.contact.updateMany({ where: { leadId: c.leadId }, data: { isPrimary: false } });
  await prisma.contact.update({ where: { id: contactId }, data: { isPrimary: true } });
  await audit(u.userId, "contact.primary", "contact", contactId, undefined, u.ip);
  revalidatePath(`/leads/${c.leadId}`);
}

export async function requalify(leadId: string) {
  const u = await who();
  await prisma.lead.update({ where: { id: leadId }, data: { qualification: "PENDING", attempts: 0, rejectReason: null, researchNotes: null, researchUrls: [] } });
  await audit(u.userId, "lead.requalify", "lead", leadId, undefined, u.ip);
  revalidatePath(`/leads/${leadId}`);
}

export async function approveRejectedLead(leadId: string) {
  const u = await who();
  await prisma.lead.update({ where: { id: leadId }, data: { qualification: "QUALIFIED", rejectReason: null } });
  await changeStage(leadId, "QUALIFIED", { byUser: true });
  await audit(u.userId, "lead.override_qualify", "lead", leadId, undefined, u.ip);
  revalidatePath(`/leads/${leadId}`);
}

/** Privacy erase: removes the lead's personal data and keeps the addresses on the do-not-contact list. */
export async function eraseLead(leadId: string) {
  const u = await who();
  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId }, include: { contacts: true } });
  for (const c of lead.contacts) await suppress(c.email, "data erased on request", "privacy");
  await prisma.emailMessage.deleteMany({ where: { leadId } });
  await prisma.emailThread.deleteMany({ where: { leadId } });
  await prisma.lead.delete({ where: { id: leadId } });
  await audit(u.userId, "lead.erase", "lead", leadId, { companyName: lead.companyName }, u.ip);
  redirect("/leads");
}

// ------------------------------------------------------------ Email

export async function saveAndApprove(messageId: string, f: FormData) {
  const u = await who();
  const subject = str(f, "subject"), bodyText = String(f.get("bodyText") ?? "").trim();
  if (!subject || !bodyText) throw new Error("Subject and body are required");
  const m = await prisma.emailMessage.findUniqueOrThrow({ where: { id: messageId } });
  if (!["DRAFT", "PENDING_APPROVAL", "FAILED"].includes(m.status)) throw new Error("This email can no longer be changed.");
  await prisma.emailMessage.update({ where: { id: messageId }, data: { subject, bodyText, status: "APPROVED", approvedAt: new Date(), approvedBy: u.email, error: null, attempts: 0 } });
  await audit(u.userId, "email.approve", "email", messageId, { to: m.toEmail, edited: subject !== m.subject || bodyText !== m.bodyText }, u.ip);
  const r = await sendMessage(messageId);
  revalidatePath("/inbox"); revalidatePath("/");
  if (!r.ok) return { ok: false, message: `Approved, but not sent yet: ${r.error}` };
  return { ok: true, message: "Sent." };
}

export async function saveDraft(messageId: string, f: FormData) {
  const u = await who();
  await prisma.emailMessage.update({ where: { id: messageId }, data: { subject: str(f, "subject"), bodyText: String(f.get("bodyText") ?? "").trim() } });
  await audit(u.userId, "email.edit", "email", messageId, undefined, u.ip);
  revalidatePath("/inbox");
  return { ok: true, message: "Draft saved." };
}

export async function rejectMessage(messageId: string) {
  const u = await who();
  await prisma.emailMessage.update({ where: { id: messageId }, data: { status: "REJECTED" } });
  await audit(u.userId, "email.reject", "email", messageId, undefined, u.ip);
  revalidatePath("/inbox");
}

export async function composeReply(threadId: string, f: FormData) {
  const u = await who();
  const thread = await prisma.emailThread.findUniqueOrThrow({ where: { id: threadId }, include: { messages: { orderBy: { createdAt: "desc" } } } });
  const lastIn = thread.messages.find((m) => m.direction === "INBOUND");
  const to = (str(f, "to") || lastIn?.fromEmail || thread.messages.find((m) => m.direction === "OUTBOUND")?.toEmail || "").toLowerCase();
  if (!isValidEmailSyntax(to)) throw new Error("No valid recipient");
  const msg = await prisma.emailMessage.create({
    data: {
      threadId, leadId: thread.leadId, direction: "OUTBOUND", kind: "REPLY", status: "APPROVED", approvedAt: new Date(), approvedBy: u.email,
      fromEmail: "", toEmail: to, subject: thread.subject.toLowerCase().startsWith("re:") ? thread.subject : `Re: ${thread.subject}`,
      bodyText: String(f.get("bodyText") ?? "").trim(), replyToMessageId: lastIn?.id, inReplyToId: lastIn?.rfcMessageId,
    },
  });
  await prisma.emailThread.update({ where: { id: threadId }, data: { needsAttention: false } });
  await audit(u.userId, "email.compose", "email", msg.id, { to }, u.ip);
  const r = await sendMessage(msg.id);
  revalidatePath("/inbox");
  return r.ok ? { ok: true, message: "Sent." } : { ok: false, message: `Not sent: ${r.error}` };
}

export async function markThreadHandled(threadId: string) {
  await who();
  await prisma.emailThread.update({ where: { id: threadId }, data: { needsAttention: false } });
  revalidatePath("/inbox");
}

// ------------------------------------------------------------ Agent settings

export async function setRunning(running: boolean) {
  const u = await who();
  await prisma.agentSettings.update({ where: { id: 1 }, data: { running } });
  await logActivity("SYSTEM", running ? "Agent started by you." : "Agent paused by you.");
  await audit(u.userId, running ? "agent.start" : "agent.pause", "agent", null, undefined, u.ip);
  revalidatePath("/", "layout");
}

export async function saveAgentControls(f: FormData) {
  const u = await who();
  const data = {
    autoResearch: bool(f, "autoResearch"), autoFollowUps: bool(f, "autoFollowUps"), autoSend: bool(f, "autoSend"), autoReplyRoutine: bool(f, "autoReplyRoutine"),
    dailyLeadTarget: Math.max(0, Math.min(200, int(f, "dailyLeadTarget", 10))),
    dailyEmailLimit: Math.max(0, Math.min(500, int(f, "dailyEmailLimit", 20))),
    hourlyEmailLimit: Math.max(0, Math.min(60, int(f, "hourlyEmailLimit", 5))),
    minLeadScore: Math.max(0, Math.min(100, int(f, "minLeadScore", 65))),
    targetCountries: list(f, "targetCountries"), targetIndustries: list(f, "targetIndustries"),
    discoveryChannels: f.getAll("discoveryChannels").map(String),
    upworkEnabled: bool(f, "upworkEnabled"), upworkKeywords: list(f, "upworkKeywords"),
    followUpDays: list(f, "followUpDays").map((x) => parseInt(x, 10)).filter((n) => n > 0 && n < 120).slice(0, 6),
  };
  await prisma.agentSettings.update({ where: { id: 1 }, data });
  await audit(u.userId, "agent.settings", "agent", null, data, u.ip);
  revalidatePath("/agent");
  return { ok: true, message: "Saved." };
}

export async function saveIdentity(f: FormData) {
  const u = await who();
  const data = {
    senderName: str(f, "senderName"), senderTitle: str(f, "senderTitle"), companyAddress: str(f, "companyAddress"), bookingLink: str(f, "bookingLink"),
    notifyEmail: str(f, "notifyEmail"), whatsappNumber: str(f, "whatsappNumber").replace(/[^\d+]/g, ""), servicesInfo: String(f.get("servicesInfo") ?? "").trim(), pricingInfo: String(f.get("pricingInfo") ?? "").trim(),
  };
  await prisma.agentSettings.update({ where: { id: 1 }, data });
  await audit(u.userId, "settings.identity", "settings", null, { ...data, servicesInfo: "(updated)", pricingInfo: "(updated)" }, u.ip);
  revalidatePath("/settings");
  return { ok: true, message: "Saved." };
}

// ------------------------------------------------------------ Templates & campaigns

export async function saveTemplate(f: FormData) {
  const u = await who();
  const id = str(f, "id");
  const data = { name: str(f, "name"), region: str(f, "region") as Region, kind: str(f, "kind") as MessageKind, guidance: String(f.get("guidance") ?? "").trim(), exampleBody: String(f.get("exampleBody") ?? "").trim() || null };
  if (!data.name || !data.guidance) throw new Error("Name and guidance are required");
  // Any edit removes approval: you must re-approve changed templates.
  const t = id
    ? await prisma.template.update({ where: { id }, data: { ...data, approved: false, approvedAt: null } })
    : await prisma.template.create({ data });
  await audit(u.userId, id ? "template.update" : "template.create", "template", t.id, { name: t.name }, u.ip);
  revalidatePath("/campaigns");
}

export async function approveTemplate(id: string, approved: boolean) {
  const u = await who();
  await prisma.template.update({ where: { id }, data: { approved, approvedAt: approved ? new Date() : null } });
  await audit(u.userId, approved ? "template.approve" : "template.unapprove", "template", id, undefined, u.ip);
  revalidatePath("/campaigns");
}

export async function deleteTemplate(id: string) {
  const u = await who();
  const used = await prisma.campaign.count({ where: { OR: [{ initialTemplateId: id }, { followUpTemplateId: id }] } });
  if (used) throw new Error("This template is used by a campaign.");
  await prisma.template.delete({ where: { id } });
  await audit(u.userId, "template.delete", "template", id, undefined, u.ip);
  revalidatePath("/campaigns");
}

export async function saveCampaign(f: FormData) {
  const u = await who();
  const id = str(f, "id");
  const data = {
    name: str(f, "name"), region: str(f, "region") as Region, countries: list(f, "countries"), industries: list(f, "industries"),
    initialTemplateId: str(f, "initialTemplateId"), followUpTemplateId: str(f, "followUpTemplateId") || null, active: bool(f, "active"), autoSend: bool(f, "autoSend"),
  };
  if (!data.name || !data.initialTemplateId) throw new Error("Name and first-email template are required");
  const c = id
    ? await prisma.campaign.update({ where: { id }, data: { ...data, approved: false, approvedAt: null } })
    : await prisma.campaign.create({ data });
  await audit(u.userId, id ? "campaign.update" : "campaign.create", "campaign", c.id, data, u.ip);
  revalidatePath("/campaigns");
}

export async function approveCampaign(id: string, approved: boolean) {
  const u = await who();
  const c = await prisma.campaign.findUniqueOrThrow({ where: { id }, include: { initialTemplate: true } });
  if (approved && !c.initialTemplate.approved) throw new Error("Approve the campaign's first-email template first.");
  await prisma.campaign.update({ where: { id }, data: { approved, approvedAt: approved ? new Date() : null } });
  await audit(u.userId, approved ? "campaign.approve" : "campaign.unapprove", "campaign", id, undefined, u.ip);
  revalidatePath("/campaigns");
}

// ------------------------------------------------------------ Suppression, notifications, account

export async function addSuppression(f: FormData) {
  const u = await who();
  const v = str(f, "value").toLowerCase();
  if (v.includes("@")) await suppress(v, str(f, "reason") || "added manually", "manual");
  else if (normalizeDomain(v)) await prisma.suppression.upsert({ where: { domain: normalizeDomain(v)! }, create: { domain: normalizeDomain(v)!, reason: str(f, "reason") || "added manually", source: "manual" }, update: {} });
  else throw new Error("Enter an email address or a domain");
  await audit(u.userId, "suppression.add", "suppression", v, undefined, u.ip);
  revalidatePath("/settings");
}

export async function removeSuppression(id: string) {
  const u = await who();
  const s = await prisma.suppression.findUniqueOrThrow({ where: { id } });
  if (s.source !== "manual") throw new Error("Opt-outs and bounces can't be removed: the person asked not to be contacted, or the address doesn't work.");
  await prisma.suppression.delete({ where: { id } });
  await audit(u.userId, "suppression.remove", "suppression", id, { email: s.email, domain: s.domain }, u.ip);
  revalidatePath("/settings");
}

export async function markNotificationsRead() {
  await who();
  await prisma.notification.updateMany({ where: { read: false }, data: { read: true } });
  revalidatePath("/", "layout");
}

export async function changePassword(f: FormData) {
  const u = await who();
  const user = await prisma.user.findUniqueOrThrow({ where: { id: u.userId } });
  if (!(await bcrypt.compare(str(f, "current"), user.passwordHash))) return { ok: false, message: "Current password is wrong." };
  if (str(f, "next").length < 10) return { ok: false, message: "New password must be at least 10 characters." };
  await prisma.user.update({ where: { id: u.userId }, data: { passwordHash: await bcrypt.hash(str(f, "next"), 12) } });
  await audit(u.userId, "user.password", "user", u.userId, undefined, u.ip);
  return { ok: true, message: "Password changed." };
}

export async function disconnectGoogle() {
  const u = await who();
  await prisma.integration.update({ where: { provider: "GOOGLE" }, data: { status: "NOT_CONFIGURED", secretEnc: null, accountEmail: null } });
  await audit(u.userId, "integration.disconnect", "integration", "GOOGLE", undefined, u.ip);
  revalidatePath("/settings");
}

export { emailDomain };

export async function testIntegration(provider: "ANTHROPIC" | "HUNTER" | "NEVERBOUNCE" | "GOOGLE") {
  const u = await who();
  const { integrationError, integrationOk } = await import("./log");
  try {
    if (provider === "ANTHROPIC") { const { pingClaude } = await import("./ai"); await pingClaude(); await integrationOk(provider); }
    if (provider === "HUNTER") { const { hunterAccount } = await import("./contacts"); const a = await hunterAccount(); await integrationOk(provider, a.email); }
    if (provider === "NEVERBOUNCE") {
      const r = await fetch(`https://api.neverbounce.com/v4.2/account/info?key=${encodeURIComponent(process.env.NEVERBOUNCE_API_KEY ?? "")}`);
      const b = await r.json(); if (b.status !== "success") throw new Error(b.message ?? "NeverBounce key rejected"); await integrationOk(provider);
    }
    if (provider === "GOOGLE") { const { gmailProfile } = await import("./gmail"); const p = await gmailProfile(); await integrationOk(provider, p.emailAddress ?? undefined); }
    await audit(u.userId, "integration.test", "integration", provider, { ok: true }, u.ip);
    revalidatePath("/settings");
    return { ok: true, message: "Connected and working." };
  } catch (e) {
    await integrationError(provider, e);
    revalidatePath("/settings");
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export async function setOpportunityStatus(id: string, status: "NEW" | "APPLIED" | "DISMISSED") {
  const u = await who();
  await prisma.opportunity.update({ where: { id }, data: { status } });
  await audit(u.userId, "opportunity.status", "opportunity", id, { status }, u.ip);
  revalidatePath("/opportunities");
}
