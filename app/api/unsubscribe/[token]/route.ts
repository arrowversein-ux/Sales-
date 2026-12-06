import { NextResponse } from "next/server";
import { readUnsubscribeToken } from "@/lib/crypto";
import { suppress } from "@/lib/agent/common";
import { prisma } from "@/lib/db";
import { changeStage } from "@/lib/agent/common";

/** One-click unsubscribe (RFC 8058) and the confirm button on the unsubscribe page. */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const email = readUnsubscribeToken(token);
  if (!email) return NextResponse.json({ error: "Invalid link" }, { status: 400 });
  await suppress(email, "unsubscribed via link", "unsubscribe");
  const contacts = await prisma.contact.findMany({ where: { email: email.toLowerCase() } });
  for (const c of contacts) {
    await prisma.lead.update({ where: { id: c.leadId }, data: { lostReason: "Unsubscribed" } });
    await changeStage(c.leadId, "LOST");
  }
  return NextResponse.json({ ok: true });
}
