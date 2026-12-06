import type { Campaign, Lead, Region, Template } from "@prisma/client";
import { prisma } from "../db";
import { writeOutreach } from "../ai";
import { getSettings } from "../settings";
import { logActivity } from "../log";
import { isSuppressed, leadForAI } from "./common";

export const DEFAULT_GUIDANCE: Record<Region, string> = {
  INDIA:
    "Open with one specific observation about their business. Connect it to one or two relevant ArrowVerse services. Close by asking for a 20-minute call this week. Respectful, confident, no hype.",
  INTERNATIONAL:
    "Open with one specific, researched observation. Offer one concrete idea relevant to their growth. Close with a low-pressure request for a 15-minute call. Brief and professional.",
};

const matches = (list: string[], v?: string | null) =>
  list.length === 0 || (!!v && list.some((x) => v.toLowerCase().includes(x.toLowerCase()) || x.toLowerCase().includes(v.toLowerCase())));

export async function campaignFor(lead: Lead) {
  const campaigns = await prisma.campaign.findMany({
    where: { active: true, approved: true, region: lead.region },
    include: { initialTemplate: true, followUpTemplate: true },
    orderBy: { createdAt: "asc" },
  });
  return campaigns.find((c) => matches(c.countries, lead.country) && matches(c.industries, lead.industry)) ?? null;
}

/** Auto-send is allowed only when globally on AND the campaign is approved with auto-send AND its template is approved. */
export function canAutoSend(settingsAutoSend: boolean, c: (Campaign & { initialTemplate: Template }) | null) {
  return !!(settingsAutoSend && c && c.approved && c.autoSend && c.initialTemplate.approved);
}

export async function draftInitialEmails(max = 3) {
  const s = await getSettings();
  const pending = await prisma.emailMessage.count({ where: { status: "PENDING_APPROVAL", direction: "OUTBOUND" } });
  if (pending >= Math.max(10, s.dailyEmailLimit * 2)) return 0; // don't flood the approval queue

  const leads = await prisma.lead.findMany({
    where: {
      qualification: "QUALIFIED", stage: "QUALIFIED", sequenceStopped: false,
      messages: { none: { direction: "OUTBOUND", kind: "INITIAL" } },
      contacts: { some: { emailVerdict: "VALID", isPrimary: true } },
    },
    include: { contacts: { where: { emailVerdict: "VALID", isPrimary: true }, take: 1 } },
    orderBy: [{ score: "desc" }, { createdAt: "asc" }],
    take: max,
  });
  let n = 0;
  for (const lead of leads) {
    const contact = lead.contacts[0];
    if (await isSuppressed(contact.email)) continue;
    const campaign = await campaignFor(lead);
    const fallbackTemplate = campaign ? null : await prisma.template.findFirst({ where: { region: lead.region, kind: "INITIAL", approved: true } });
    const tpl = campaign?.initialTemplate ?? fallbackTemplate;
    await prisma.agentSettings.update({ where: { id: 1 }, data: { currentTask: `Writing email to ${lead.companyName}` } });
    const draft = await writeOutreach({
      kind: "INITIAL", region: lead.region, lead: leadForAI(lead), contactName: contact.name, contactTitle: contact.title,
      templateGuidance: tpl?.guidance ?? DEFAULT_GUIDANCE[lead.region], templateExample: tpl?.exampleBody,
      servicesInfo: s.servicesInfo, senderName: s.senderName || "the ArrowVerse team", senderTitle: s.senderTitle,
      bookingLink: s.bookingLink, previousEmails: [],
    });
    const auto = canAutoSend(s.autoSend, campaign);
    await prisma.emailMessage.create({
      data: {
        leadId: lead.id, contactId: contact.id, campaignId: campaign?.id, direction: "OUTBOUND", kind: "INITIAL",
        status: auto ? "APPROVED" : "PENDING_APPROVAL", approvedBy: auto ? "auto (approved campaign)" : null, approvedAt: auto ? new Date() : null,
        fromEmail: "", toEmail: contact.email, subject: draft.subject, bodyText: draft.body, aiGenerated: true, aiReasoning: draft.reasoning,
        dedupeKey: `initial:${lead.id}`, followUpStep: 0,
      },
    }).catch((e) => { if (!String(e).includes("Unique constraint")) throw e; });
    if (campaign) await prisma.lead.update({ where: { id: lead.id }, data: { campaignId: campaign.id } });
    await logActivity("WRITE", `Wrote a personalised email to ${contact.name ?? contact.email} at ${lead.companyName}${auto ? " (queued to send automatically)" : " (waiting for your approval)"}.`, { leadId: lead.id });
    n++;
  }
  return n;
}
