import type { EmailMessage } from "@prisma/client";
import { prisma } from "../db";
import { sendGmail } from "../gmail";
import { unsubscribeToken } from "../crypto";
import { getSettings, outboundBlockers } from "../settings";
import { integrationError, logActivity, notify } from "../log";
import { changeStage, isSuppressed } from "./common";

const COLD = ["INITIAL", "FOLLOW_UP"] as const;

export async function sendLimitsState() {
  const s = await getSettings();
  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const [today, hour] = await Promise.all([
    prisma.emailMessage.count({ where: { direction: "OUTBOUND", status: "SENT", kind: { in: [...COLD] }, sentAt: { gte: dayStart } } }),
    prisma.emailMessage.count({ where: { direction: "OUTBOUND", status: "SENT", kind: { in: [...COLD] }, sentAt: { gte: new Date(Date.now() - 3600_000) } } }),
  ]);
  return { today, hour, dailyLimit: s.dailyEmailLimit, hourlyLimit: s.hourlyEmailLimit, canSendCold: today < s.dailyEmailLimit && hour < s.hourlyEmailLimit };
}

export function composeBody(msg: Pick<EmailMessage, "bodyText" | "kind" | "toEmail">, s: Awaited<ReturnType<typeof getSettings>>) {
  const wa = s.whatsappNumber.replace(/\D/g, "");
  const sig = [s.senderName, [s.senderTitle, "ArrowVerse"].filter(Boolean).join(", "), s.bookingLink ? `Book a call: ${s.bookingLink}` : "", wa ? `Chat on WhatsApp: https://wa.me/${wa}` : ""]
    .filter(Boolean).join("\n");
  let text = `${msg.bodyText.trim()}\n\n${sig}`;
  if (msg.kind === "INITIAL" || msg.kind === "FOLLOW_UP") {
    const url = `${process.env.APP_URL?.replace(/\/$/, "")}/unsubscribe/${unsubscribeToken(msg.toEmail)}`;
    text += `\n\n--\nArrowVerse${s.companyAddress ? ` · ${s.companyAddress}` : ""}\nNot interested? Reply "unsubscribe" or use this link and we won't email you again: ${url}`;
  }
  return text;
}

/**
 * Sends one queued message. Safe against double sending: the row is claimed atomically
 * (APPROVED -> SENDING) and the dedupe key is unique.
 */
export async function sendMessage(id: string): Promise<{ ok: boolean; error?: string }> {
  const pre = await prisma.emailMessage.findUnique({ where: { id }, select: { kind: true } });
  if (!pre) return { ok: false, error: "Message not found." };
  const blockers = await outboundBlockers();
  if (blockers.length) {
    const error = `Waiting to send: ${blockers.join(" ")}`;
    await prisma.emailMessage.update({ where: { id }, data: { error } });
    return { ok: false, error };
  }
  if (COLD.includes(pre.kind as (typeof COLD)[number])) {
    const lim = await sendLimitsState();
    if (!lim.canSendCold) {
      const error = `Sending limit reached (${lim.today}/${lim.dailyLimit} today, ${lim.hour}/${lim.hourlyLimit} this hour). It will go out when allowed.`;
      await prisma.emailMessage.update({ where: { id }, data: { error } });
      return { ok: false, error };
    }
  }
  const claimed = await prisma.emailMessage.updateMany({ where: { id, status: "APPROVED" }, data: { status: "SENDING", attempts: { increment: 1 } } });
  if (claimed.count === 0) return { ok: false, error: "Message is not approved or is already being sent." };
  const msg = await prisma.emailMessage.findUniqueOrThrow({ where: { id }, include: { lead: true, thread: true } });
  const fail = async (error: string, final = true) => {
    await prisma.emailMessage.update({ where: { id }, data: { status: final ? "FAILED" : "APPROVED", error } });
    return { ok: false, error };
  };

  if (await isSuppressed(msg.toEmail)) {
    await prisma.emailMessage.update({ where: { id }, data: { status: "CANCELLED", error: "Recipient is on the do-not-contact list." } });
    return { ok: false, error: "Recipient is on the do-not-contact list." };
  }
  if (COLD.includes(msg.kind as (typeof COLD)[number])) {
    if (msg.kind === "FOLLOW_UP" && msg.lead?.sequenceStopped) {
      await prisma.emailMessage.update({ where: { id }, data: { status: "CANCELLED", error: "Prospect replied or opted out." } });
      return { ok: false, error: "Prospect replied or opted out." };
    }
  }

  const s = await getSettings();
  const replyTo = msg.replyToMessageId ? await prisma.emailMessage.findUnique({ where: { id: msg.replyToMessageId } }) : null;
  try {
    const sent = await sendGmail({
      to: msg.toEmail, subject: msg.subject, text: composeBody(msg, s), fromName: s.senderName || "ArrowVerse",
      threadId: msg.thread?.gmailThreadId, inReplyTo: replyTo?.rfcMessageId ?? msg.inReplyToId,
      listUnsubscribe: COLD.includes(msg.kind as never) ? `${process.env.APP_URL?.replace(/\/$/, "")}/api/unsubscribe/${unsubscribeToken(msg.toEmail)}` : null,
    });
    const thread = await prisma.emailThread.upsert({
      where: { gmailThreadId: sent.gmailThreadId },
      create: { gmailThreadId: sent.gmailThreadId, leadId: msg.leadId, subject: msg.subject, lastMessageAt: new Date() },
      update: { lastMessageAt: new Date(), needsAttention: false },
    });
    await prisma.emailMessage.update({
      where: { id },
      data: { status: "SENT", sentAt: new Date(), gmailMessageId: sent.gmailMessageId, rfcMessageId: sent.rfcMessageId, fromEmail: sent.from, threadId: thread.id, error: null },
    });
    if (msg.leadId) {
      const followUpsSent = msg.kind === "FOLLOW_UP" ? (msg.followUpStep ?? 1) : msg.kind === "INITIAL" ? 0 : undefined;
      const nextDays = followUpsSent !== undefined ? s.followUpDays[followUpsSent] : undefined;
      await prisma.lead.update({
        where: { id: msg.leadId },
        data: {
          lastContactedAt: new Date(),
          ...(followUpsSent !== undefined ? { followUpsSent, nextFollowUpAt: nextDays ? new Date(Date.now() + nextDays * 86400_000) : null } : {}),
        },
      });
      if (msg.kind === "INITIAL") await changeStage(msg.leadId, "CONTACTED");
    }
    await logActivity("SEND", `Sent ${msg.kind.toLowerCase().replace("_", "-")} email to ${msg.toEmail}: "${msg.subject}"`, { leadId: msg.leadId });
    return { ok: true };
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    await integrationError("GOOGLE", e);
    const final = msg.attempts + 1 >= 3;
    if (final) await notify("send_failed", `Email to ${msg.toEmail} failed`, err, msg.leadId);
    return fail(`Gmail send failed: ${err}`, !final);
  }
}

/** Worker step: send approved messages that are due, one cold email per tick (natural spacing), all due replies. */
export async function sendDue() {
  const due = await prisma.emailMessage.findMany({
    where: { direction: "OUTBOUND", status: "APPROVED", OR: [{ scheduledFor: null }, { scheduledFor: { lte: new Date() } }] },
    orderBy: [{ kind: "desc" }, { approvedAt: "asc" }],
    take: 20,
  });
  let coldSent = 0, sent = 0;
  for (const m of due) {
    const cold = COLD.includes(m.kind as never);
    if (cold && coldSent >= 1) continue;
    const r = await sendMessage(m.id);
    if (r.ok) { sent++; if (cold) coldSent++; }
    else if (r.error?.startsWith("Waiting to send")) break; // setup incomplete: nothing can go out
  }
  return sent;
}
