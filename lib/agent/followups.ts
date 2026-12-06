import { prisma } from "../db";
import { writeOutreach } from "../ai";
import { getSettings } from "../settings";
import { logActivity } from "../log";
import { canAutoSend, campaignFor, DEFAULT_GUIDANCE } from "./outreach";
import { isSuppressed, leadForAI } from "./common";

export async function draftFollowUps(max = 3) {
  const s = await getSettings();
  if (!s.autoFollowUps) return 0;
  const leads = await prisma.lead.findMany({
    where: { stage: "CONTACTED", sequenceStopped: false, nextFollowUpAt: { lte: new Date() }, followUpsSent: { lt: s.followUpDays.length } },
    include: {
      messages: { orderBy: { createdAt: "asc" } },
      contacts: { where: { isPrimary: true, emailVerdict: "VALID" }, take: 1 },
    },
    take: max,
  });
  let n = 0;
  for (const lead of leads) {
    const contact = lead.contacts[0];
    const sent = lead.messages.filter((m) => m.direction === "OUTBOUND" && m.status === "SENT");
    const lastOut = sent.at(-1);
    const repliedAfter = lead.messages.some((m) => m.direction === "INBOUND" && lastOut && m.createdAt > lastOut.createdAt);
    const queued = lead.messages.some((m) => m.direction === "OUTBOUND" && ["PENDING_APPROVAL", "APPROVED", "SENDING"].includes(m.status));
    if (!contact || !lastOut || repliedAfter || queued || (await isSuppressed(contact.email))) {
      await prisma.lead.update({ where: { id: lead.id }, data: { nextFollowUpAt: null, ...(repliedAfter ? { sequenceStopped: true } : {}) } });
      continue;
    }
    const step = lead.followUpsSent + 1;
    const campaign = await campaignFor(lead);
    const tpl = campaign?.followUpTemplate ?? (await prisma.template.findFirst({ where: { region: lead.region, kind: "FOLLOW_UP", approved: true } }));
    const draft = await writeOutreach({
      kind: "FOLLOW_UP", step, region: lead.region, lead: leadForAI(lead), contactName: contact.name, contactTitle: contact.title,
      templateGuidance: tpl?.guidance ?? DEFAULT_GUIDANCE[lead.region], templateExample: tpl?.exampleBody, servicesInfo: s.servicesInfo,
      senderName: s.senderName || "the ArrowVerse team", senderTitle: s.senderTitle, bookingLink: s.bookingLink,
      previousEmails: sent.map((m) => ({ subject: m.subject, body: m.bodyText, date: (m.sentAt ?? m.createdAt).toDateString() })),
    });
    const auto = canAutoSend(s.autoSend, campaign) && !!campaign?.followUpTemplate?.approved;
    await prisma.emailMessage.create({
      data: {
        leadId: lead.id, contactId: contact.id, campaignId: campaign?.id, threadId: lastOut.threadId, replyToMessageId: lastOut.id,
        direction: "OUTBOUND", kind: "FOLLOW_UP", status: auto ? "APPROVED" : "PENDING_APPROVAL",
        approvedBy: auto ? "auto (approved campaign)" : null, approvedAt: auto ? new Date() : null,
        fromEmail: "", toEmail: contact.email, subject: lastOut.subject.startsWith("Re:") ? lastOut.subject : `Re: ${lastOut.subject}`,
        bodyText: draft.body, aiGenerated: true, aiReasoning: draft.reasoning, followUpStep: step, dedupeKey: `followup:${lead.id}:${step}`,
      },
    }).catch((e) => { if (!String(e).includes("Unique constraint")) throw e; });
    await prisma.lead.update({ where: { id: lead.id }, data: { nextFollowUpAt: null } });
    await logActivity("FOLLOW_UP", `Wrote follow-up #${step} for ${lead.companyName}${auto ? " (queued to send)" : " (waiting for your approval)"}.`, { leadId: lead.id });
    n++;
  }
  return n;
}
