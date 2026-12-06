import { prisma } from "./db";

export async function getSettings() {
  return prisma.agentSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

/** What's missing before outbound email may go out at all (legal sender identity + opt-out). */
export async function outboundBlockers(): Promise<string[]> {
  const s = await getSettings();
  const out: string[] = [];
  if (!s.senderName.trim()) out.push("Sender name is not set (Settings → Sender identity).");
  if (!s.companyAddress.trim()) out.push("Company postal address is not set. It is legally required in marketing emails.");
  if (!s.servicesInfo.trim()) out.push("Approved service descriptions are not set.");
  const g = await prisma.integration.findUnique({ where: { provider: "GOOGLE" } });
  if (!g || g.status !== "CONNECTED") out.push("Gmail is not connected.");
  return out;
}
