import { prisma } from "../db";
import { discoverCandidates } from "../ai";
import { normalizeDomain, regionFor, startOfDay } from "../domain";
import { getSettings } from "../settings";
import { logActivity } from "../log";

export const AI_SOURCE_PREFIX = "AI web research";

export async function runDiscovery() {
  const s = await getSettings();
  const today = await prisma.lead.count({ where: { createdAt: { gte: startOfDay() }, source: { startsWith: AI_SOURCE_PREFIX } } });
  const remaining = s.dailyLeadTarget - today;
  if (remaining <= 0) return { created: 0, skipped: 0, reason: "daily target reached" };

  const existing = await prisma.lead.findMany({ where: { domain: { not: null } }, select: { domain: true }, orderBy: { createdAt: "desc" }, take: 300 });
  // Rotate focus so every run doesn't search the same market.
  const countries = rotate(s.targetCountries, 2);
  const industries = rotate(s.targetIndustries, 3);
  await logActivity("RESEARCH", `Searching the web for businesses with buying signals in ${countries.join(", ")} (${industries.join(", ")}).`);

  const candidates = await discoverCandidates({ countries, industries, count: Math.min(remaining, 8), excludeDomains: existing.map((e) => e.domain!) });
  let created = 0, skipped = 0;
  for (const c of candidates) {
    const domain = normalizeDomain(c.website);
    if (!domain) { skipped++; continue; }
    const dup = await prisma.lead.findFirst({
      where: { OR: [{ domain }, { companyName: { equals: c.companyName.trim(), mode: "insensitive" } }] },
      select: { id: true },
    });
    const blocked = await prisma.suppression.findUnique({ where: { domain } });
    if (dup || blocked) { skipped++; continue; }
    const lead = await prisma.lead.create({
      data: {
        companyName: c.companyName.trim(), domain, website: `https://${domain}`, country: c.country, industry: c.industry,
        region: regionFor(c.country), intentSignal: c.intentSignal, source: `${AI_SOURCE_PREFIX} (${c.sourceType.replace(/_/g, " ")})`,
        sourceUrl: c.sourceUrl, stage: "NEW",
      },
    });
    await prisma.stageChange.create({ data: { leadId: lead.id, toStage: "NEW" } });
    await logActivity("DISCOVERY", `Found ${lead.companyName} (${c.country}): ${c.intentSignal}`, { leadId: lead.id, meta: { sourceUrl: c.sourceUrl } });
    created++;
  }
  await logActivity("RESEARCH", `Research run finished: ${created} new leads, ${skipped} duplicates or unusable results skipped.`);
  return { created, skipped };
}

let cursor = 0;
function rotate<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(arr[(cursor + i) % arr.length]);
  cursor = (cursor + n) % arr.length;
  return out;
}
