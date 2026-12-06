import { prisma } from "../db";
import { discoverCandidates, findUpworkJobs, CHANNELS } from "../ai";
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
  const slot = Math.floor(Date.now() / 3600_000);
  const countries = rotate(s.targetCountries, 2, slot);
  const industries = rotate(s.targetIndustries, 3, slot * 3);
  const channels = s.discoveryChannels.filter((c) => CHANNELS[c]);
  const channel = channels.length ? channels[slot % channels.length] : "web";
  await logActivity("RESEARCH", `Searching ${CHANNELS[channel].label} for businesses with buying signals in ${countries.join(", ")} (${industries.join(", ")}).`);

  const candidates = await discoverCandidates({ channel, countries, industries, count: Math.min(remaining, 6), excludeDomains: existing.map((e) => e.domain!) });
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
        region: regionFor(c.country), intentSignal: c.intentSignal, source: `${AI_SOURCE_PREFIX} (${channel === "web" ? c.sourceType.replace(/_/g, " ") : channel})`,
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

function rotate<T>(arr: T[], n: number, offset: number): T[] {
  if (arr.length <= n) return arr;
  return Array.from({ length: n }, (_, i) => arr[(offset * n + i) % arr.length]);
}

/** Finds Upwork jobs and lists them for you. The agent never contacts Upwork clients. */
export async function runUpwork() {
  const s = await getSettings();
  if (!s.upworkEnabled || s.upworkKeywords.length === 0) return 0;
  await logActivity("RESEARCH", "Looking for new Upwork jobs that match ArrowVerse's services.");
  const jobs = await findUpworkJobs(s.upworkKeywords);
  let n = 0;
  for (const j of jobs) {
    const r = await prisma.opportunity.upsert({
      where: { url: j.url },
      create: { platform: "Upwork", title: j.title, url: j.url, summary: j.summary, budget: j.budget, postedAt: j.postedAt, fitScore: j.fitScore },
      update: {},
    });
    if (r.createdAt > new Date(Date.now() - 60_000)) n++;
  }
  await logActivity("DISCOVERY", `Found ${n} new Upwork job${n === 1 ? "" : "s"} for you to review.`);
  return n;
}
