import type { Stage } from "@prisma/client";
import { prisma } from "../db";
import { analyzeInbound, aiConfigured } from "../ai";
import { getMail, listInboxSince, sendGmail, stripQuoted, type ParsedMail } from "../gmail";
import { emailDomain, isFreeMail, normalizeDomain, regionFor } from "../domain";
import { getSettings } from "../settings";
import { integrationError, integrationOk, logActivity, notify } from "../log";
import { changeStage, leadForAI, suppress } from "./common";

const ROUTINE = new Set(["new_inquiry", "service_question", "pricing_question", "meeting_request", "interested"]);
const LEAD_CATEGORIES = new Set(["new_inquiry", "interested", "pricing_question", "service_question", "meeting_request", "negotiation"]);

function isBounce(m: ParsedMail) {
  return /mailer-daemon|postmaster/i.test(m.fromEmail) || /delivery status notification|undeliverable|delivery has failed|returned mail/i.test(m.subject);
}

const failures = new Map<string, number>();

export async function syncInbox() {
  const integ = await prisma.integration.findUnique({ where: { provider: "GOOGLE" } });
  if (!integ || integ.status === "NOT_CONFIGURED" || !integ.secretEnc) return 0;
  const since = integ.cursor ? new Date(integ.cursor) : new Date(Date.now() - 2 * 86400_000);
  let ids: string[];
  try {
    ids = await listInboxSince(new Date(since.getTime() - 10 * 60_000));
    await integrationOk("GOOGLE");
  } catch (e) {
    await integrationError("GOOGLE", e);
    return 0;
  }
  let processed = 0;
  let newest = since;
  let holdAt: Date | null = null; // never move the cursor past an email we failed to process
  for (const id of ids) {
    if (await prisma.emailMessage.findUnique({ where: { gmailMessageId: id }, select: { id: true } })) continue;
    let date: Date | null = null;
    try {
      const m = await getMail(id);
      date = m.date;
      if (m.fromEmail === integ.accountEmail?.toLowerCase()) { if (m.date > newest) newest = m.date; continue; }
      await handleInbound(m);
      if (m.date > newest) newest = m.date;
      processed++;
    } catch (e) {
      const n = (failures.get(id) ?? 0) + 1;
      failures.set(id, n);
      if (n >= 3 && date) {
        // Give up on automatic handling: keep the email for you to read, flagged.
        const m = await getMail(id).catch(() => null);
        if (m) {
          await prisma.emailMessage.create({ data: { direction: "INBOUND", kind: "INBOUND", status: "RECEIVED", fromEmail: m.fromEmail, toEmail: m.to, subject: m.subject, bodyText: m.text.slice(0, 20000), gmailMessageId: m.id, rfcMessageId: m.messageId, receivedAt: m.date, needsHuman: true, needsHumanWhy: "The agent couldn't process this email automatically." } }).catch(() => {});
          await notify("inbox_error", `Couldn't process an email from ${m.fromEmail}`, `Subject: ${m.subject}. Please read it in Gmail.`);
          failures.delete(id);
          continue;
        }
      }
      const d = date ?? since;
      if (!holdAt || d < holdAt) holdAt = d;
      await logActivity("INBOX", `Could not process an incoming email (${id}), will retry: ${e instanceof Error ? e.message : e}`, { level: "ERROR" });
    }
  }
  const cursor = holdAt && holdAt < newest ? new Date(Math.max(since.getTime(), holdAt.getTime() - 1000)) : newest;
  await prisma.integration.update({ where: { provider: "GOOGLE" }, data: { cursor: cursor.toISOString() } });
  return processed;
}

async function handleInbound(m: ParsedMail) {
  const s = await getSettings();
  const text = stripQuoted(m.text) || m.text;

  // Find the conversation and lead this belongs to.
  let thread = await prisma.emailThread.findUnique({ where: { gmailThreadId: m.threadId } });
  let leadId = thread?.leadId ?? null;
  let contact = await prisma.contact.findUnique({ where: { email: m.fromEmail } });
  if (!leadId && contact) leadId = contact.leadId;
  if (!leadId && !isFreeMail(m.fromEmail)) {
    const byDomain = await prisma.lead.findUnique({ where: { domain: emailDomain(m.fromEmail) } });
    leadId = byDomain?.id ?? null;
  }

  // Bounces: mark the address invalid and never email it again.
  if (isBounce(m)) {
    const original = thread ? await prisma.emailMessage.findFirst({ where: { threadId: thread.id, direction: "OUTBOUND", status: "SENT" }, orderBy: { sentAt: "desc" } }) : null;
    await prisma.emailMessage.create({
      data: { direction: "INBOUND", kind: "INBOUND", status: "RECEIVED", category: "bounce", fromEmail: m.fromEmail, toEmail: m.to, subject: m.subject, bodyText: text.slice(0, 20000), gmailMessageId: m.id, rfcMessageId: m.messageId, receivedAt: m.date, threadId: thread?.id, leadId },
    });
    if (original) {
      await prisma.emailMessage.update({ where: { id: original.id }, data: { error: "Bounced" } });
      await prisma.contact.updateMany({ where: { email: original.toEmail }, data: { emailVerdict: "INVALID", isPrimary: false } });
      await suppress(original.toEmail, "bounced", "bounce");
      await logActivity("RECEIVE", `Email to ${original.toEmail} bounced. Address marked invalid.`, { leadId, level: "WARN" });
    }
    return;
  }

  const history = thread
    ? await prisma.emailMessage.findMany({ where: { threadId: thread.id, status: { in: ["SENT", "RECEIVED"] } }, orderBy: { createdAt: "asc" }, take: 12 })
    : [];
  const lead = leadId ? await prisma.lead.findUnique({ where: { id: leadId } }) : null;

  if (!aiConfigured()) {
    await prisma.emailMessage.create({ data: { direction: "INBOUND", kind: "INBOUND", status: "RECEIVED", fromEmail: m.fromEmail, toEmail: m.to, subject: m.subject, bodyText: text.slice(0, 20000), gmailMessageId: m.id, rfcMessageId: m.messageId, receivedAt: m.date, threadId: thread?.id, leadId, needsHuman: true, needsHumanWhy: "AI not configured" } });
    return;
  }

  const a = await analyzeInbound({
    from: m.from, subject: m.subject, body: text,
    thread: history.map((h) => ({ direction: h.direction, date: (h.sentAt ?? h.receivedAt ?? h.createdAt).toISOString(), body: h.bodyText })),
    lead: lead ? leadForAI(lead) : null, servicesInfo: s.servicesInfo, pricingInfo: s.pricingInfo, senderName: s.senderName || "ArrowVerse", bookingLink: s.bookingLink,
  });

  // A genuine new enquiry from someone we don't know becomes a lead.
  if (!leadId && LEAD_CATEGORIES.has(a.category) && a.isSeriousProspect) {
    const domain = isFreeMail(m.fromEmail) ? null : normalizeDomain(emailDomain(m.fromEmail));
    const name = m.from.replace(/<[^>]+>/, "").replace(/"/g, "").trim() || m.fromEmail;
    const created = await prisma.lead.create({
      data: {
        companyName: domain ?? name, domain, website: domain ? `https://${domain}` : null, source: "Inbound email",
        intentSignal: a.summary, qualification: "QUALIFIED", stage: "REPLIED", region: regionFor(null), notes: a.requirements || null,
        provenance: { contact: { status: "verified", source: "They emailed us directly" } },
      },
    });
    await prisma.stageChange.create({ data: { leadId: created.id, toStage: "REPLIED" } });
    leadId = created.id;
    if (!contact) {
      contact = await prisma.contact.create({
        data: { leadId, email: m.fromEmail, name, emailVerdict: "VALID", verifiedBy: "inbound", verifiedAt: new Date(), source: "Inbound email", isPrimary: true },
      });
    }
    await logActivity("INBOX", `New inquiry from ${m.fromEmail}: ${a.summary}`, { leadId });
  }

  if (!thread) {
    thread = await prisma.emailThread.create({ data: { gmailThreadId: m.threadId, leadId, subject: m.subject, lastMessageAt: m.date } });
  }
  const inbound = await prisma.emailMessage.create({
    data: {
      threadId: thread.id, leadId, contactId: contact?.id, direction: "INBOUND", kind: "INBOUND", status: "RECEIVED",
      fromEmail: m.fromEmail, toEmail: m.to, subject: m.subject, bodyText: text.slice(0, 20000), gmailMessageId: m.id,
      rfcMessageId: m.messageId, receivedAt: m.date, category: a.category, sentiment: a.sentiment, aiReasoning: a.summary,
      needsHuman: a.needsHuman, needsHumanWhy: a.needsHumanReason || null,
    },
  });
  await logActivity("RECEIVE", `Email from ${m.fromEmail} sorted as "${a.category.replace(/_/g, " ")}" (${a.sentiment}). ${a.summary}`, { leadId });

  // Opt-outs and negatives: stop all contact.
  if (a.category === "unsubscribe" || a.category === "not_interested") {
    await suppress(m.fromEmail, a.category === "unsubscribe" ? "asked to unsubscribe" : "replied not interested", "reply");
    if (leadId) {
      await prisma.lead.update({ where: { id: leadId }, data: { lostReason: a.category === "unsubscribe" ? "Unsubscribed" : "Not interested" } });
      await changeStage(leadId, "LOST");
    }
  } else if (leadId && a.category !== "out_of_office" && a.category !== "spam_or_irrelevant") {
    // Any real reply stops the automated sequence.
    await prisma.lead.update({ where: { id: leadId }, data: { sequenceStopped: true, nextFollowUpAt: null } });
    await prisma.emailMessage.updateMany({
      where: { leadId, kind: "FOLLOW_UP", status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED"] } },
      data: { status: "CANCELLED", error: "Prospect replied" },
    });
    await changeStage(leadId, "REPLIED");
    if (a.suggestedStage !== "NONE" && a.suggestedStage !== "REPLIED" && a.suggestedStage !== "LOST") await changeStage(leadId, a.suggestedStage as Stage);
  } else if (leadId && a.category === "out_of_office") {
    await prisma.lead.updateMany({ where: { id: leadId, nextFollowUpAt: { not: null } }, data: { nextFollowUpAt: new Date(Date.now() + 5 * 86400_000) } });
  }

  // Suggested reply: auto-approved only for routine questions when you've switched that on.
  if (a.shouldReply && a.replyBody.trim()) {
    const pricingOk = a.category !== "pricing_question" || !!s.pricingInfo.trim();
    const auto = s.autoReplyRoutine && !a.needsHuman && ROUTINE.has(a.category) && pricingOk;
    await prisma.emailMessage.create({
      data: {
        threadId: thread.id, leadId, contactId: contact?.id, direction: "OUTBOUND", kind: "REPLY", status: auto ? "APPROVED" : "PENDING_APPROVAL",
        approvedBy: auto ? "auto (routine reply)" : null, approvedAt: auto ? new Date() : null, fromEmail: "", toEmail: m.fromEmail,
        subject: m.subject.toLowerCase().startsWith("re:") ? m.subject : `Re: ${m.subject}`, bodyText: a.replyBody, aiGenerated: true,
        aiReasoning: a.needsHuman ? `Needs you: ${a.needsHumanReason}` : a.summary, replyToMessageId: inbound.id, inReplyToId: m.messageId,
        dedupeKey: `reply:${inbound.id}`,
      },
    });
  }

  const important = a.isSeriousProspect || a.needsHuman || ["interested", "meeting_request", "negotiation", "new_inquiry"].includes(a.category);
  await prisma.emailThread.update({ where: { id: thread.id }, data: { lastMessageAt: m.date, category: a.category, needsAttention: important, leadId: thread.leadId ?? leadId } });
  if (important) {
    const title = a.needsHuman ? `Needs your reply: ${m.fromEmail}` : `Interested prospect: ${m.fromEmail}`;
    await notify(a.needsHuman ? "needs_approval" : "hot_lead", title, `${a.summary}${a.needsHumanReason ? `\nWhy you: ${a.needsHumanReason}` : ""}`, leadId);
    if (s.notifyEmail) {
      await sendGmail({
        to: s.notifyEmail, subject: `[ArrowVerse Agent] ${title}`, fromName: "ArrowVerse Sales Agent",
        text: `${a.summary}\n\nCategory: ${a.category.replace(/_/g, " ")}\n${a.needsHumanReason ? `Why it needs you: ${a.needsHumanReason}\n` : ""}\nOpen the inbox: ${process.env.APP_URL}/inbox?thread=${thread.id}`,
      }).catch((e) => logActivity("INBOX", `Could not send notification email: ${e instanceof Error ? e.message : e}`, { level: "WARN" }));
    }
  }
}
