import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { extractQualification, researchCompany, type Qualification } from "../ai";
import { findDecisionMakers, findEmailFor, verifyEmail, hunterConfigured, type FoundContact } from "../contacts";
import { emailDomain, regionFor } from "../domain";
import { getSettings } from "../settings";
import { integrationError, logActivity } from "../log";
import { changeStage, errMsg, isSuppressed } from "./common";

const fact = (f: { value: string; status: string }) => (f.status === "unavailable" ? null : f.value);

/** Pass 1: web research for the next lead waiting. Stored so pass 2 can run in a separate (short) run. */
export async function researchNext() {
  const lead = await prisma.lead.findFirst({
    where: { qualification: "PENDING", attempts: { lt: 3 }, domain: { not: null }, researchNotes: null },
    orderBy: [{ attempts: "asc" }, { createdAt: "asc" }],
  });
  if (!lead) return null;
  await prisma.lead.update({ where: { id: lead.id }, data: { attempts: { increment: 1 } } });
  await changeStage(lead.id, "RESEARCHING");
  await prisma.agentSettings.update({ where: { id: 1 }, data: { currentTask: `Researching ${lead.companyName}` } });
  await logActivity("RESEARCH", `Researching ${lead.companyName}: website, leadership, marketing activity.`, { leadId: lead.id });
  try {
    const r = await researchCompany(lead);
    await prisma.lead.update({ where: { id: lead.id }, data: { researchNotes: r.text.slice(0, 60000) || "(no findings)", researchUrls: r.urls.slice(0, 200), lastError: null } });
  } catch (e) {
    await prisma.lead.update({ where: { id: lead.id }, data: { lastError: errMsg(e) } });
    throw e;
  }
  return lead.id;
}

/** Pass 2: score the researched lead, find and verify contacts, decide qualified or not. */
export async function qualifyNext() {
  const lead = await prisma.lead.findFirst({
    where: { qualification: "PENDING", researchNotes: { not: null } },
    orderBy: { createdAt: "asc" },
  });
  if (!lead) return null;
  const s = await getSettings();
  await prisma.agentSettings.update({ where: { id: 1 }, data: { currentTask: `Scoring ${lead.companyName}` } });

  let q: Qualification;
  try {
    q = await extractQualification(lead.researchNotes!, lead.researchUrls);
  } catch (e) {
    // Bad research: clear it so pass 1 runs again (attempts still limit retries).
    await prisma.lead.update({ where: { id: lead.id }, data: { lastError: errMsg(e), researchNotes: null } });
    if (lead.attempts >= 3) await prisma.lead.update({ where: { id: lead.id }, data: { qualification: "REJECTED", rejectReason: `Research failed 3 times: ${errMsg(e)}` } });
    throw e;
  }

  const provenance: Record<string, unknown> = {};
  for (const k of ["website", "industry", "country", "city", "businessSize", "maturity", "currentMarketing", "budgetEstimate"] as const) {
    provenance[k] = { status: q[k].status, source: q[k].source };
  }

  // ---- Contacts: only sourced addresses, and only VALID ones are ever emailed.
  let contactPoints = 0;
  let contactNote = "No contact search (Hunter not configured).";
  if (hunterConfigured() && lead.domain) {
    await logActivity("VERIFY", `Looking up public decision-maker contacts for ${lead.domain}.`, { leadId: lead.id });
    let found: FoundContact[] = [];
    try {
      found = await findDecisionMakers(lead.domain);
      for (const dm of q.decisionMakers.slice(0, 2)) {
        if (found.some((f) => f.name && f.name.toLowerCase() === dm.name.toLowerCase())) continue;
        const f = await findEmailFor(lead.domain, dm.name).catch(() => null);
        if (f) found.push({ ...f, title: f.title ?? dm.title, sourceUrl: f.sourceUrl ?? dm.source, linkedinUrl: f.linkedinUrl ?? (dm.linkedinUrl || null) });
      }
    } catch (e) {
      await integrationError("HUNTER", e);
    }
    found = found.filter((f) => emailDomain(f.email) === lead.domain || emailDomain(f.email).endsWith("." + lead.domain));
    let primarySet = false;
    let checked = 0;
    for (const f of found) {
      if (checked >= 3 || primarySet) break;
      if (await isSuppressed(f.email)) continue;
      const exists = await prisma.contact.findUnique({ where: { email: f.email } });
      if (exists) continue;
      checked++;
      let v;
      try {
        v = await verifyEmail(f.email);
      } catch (e) {
        await integrationError(process.env.NEVERBOUNCE_API_KEY ? "NEVERBOUNCE" : "HUNTER", e);
        break;
      }
      const isDM = /founder|owner|ceo|director|head|chief|cmo|president|partner|marketing/i.test(f.title ?? "");
      await prisma.contact.create({
        data: {
          leadId: lead.id, name: f.name, title: f.title, email: f.email, emailVerdict: v.verdict, verifiedBy: v.provider,
          verifiedAt: new Date(), source: "Hunter (public web sources)", sourceUrl: f.sourceUrl, confidence: f.confidence,
          linkedinUrl: f.linkedinUrl, isPrimary: v.verdict === "VALID",
        },
      });
      await logActivity("VERIFY", `${f.email} (${f.title ?? "role unknown"}): ${v.verdict.toLowerCase()} via ${v.provider}.`, { leadId: lead.id });
      if (v.verdict === "VALID") {
        primarySet = true;
        contactPoints = isDM ? 10 : 6;
      }
    }
    contactNote = primarySet ? "Verified decision-maker email found." : found.length ? "Contacts found but none verified as deliverable." : "No public contact found.";
  }

  const sc = q.scores;
  const score = Math.max(0, Math.min(100, sc.budgetCapacity + sc.buyingIntent + sc.serviceFit + sc.marketingGap + contactPoints));
  const reject =
    !q.isRealBusiness ? "Could not confirm this is an operating business." :
    q.isCompetitorAgency ? "Marketing agency (competitor)." :
    q.disqualifyReason ? q.disqualifyReason :
    score < s.minLeadScore ? `Score ${score} is below your minimum of ${s.minLeadScore}.` : null;

  const country = fact(q.country) ?? lead.country;
  await prisma.lead.update({
    where: { id: lead.id },
    data: {
      industry: fact(q.industry) ?? lead.industry, country, city: fact(q.city), region: regionFor(country),
      businessSize: fact(q.businessSize), maturity: fact(q.maturity), description: q.description,
      currentMarketing: fact(q.currentMarketing), marketingGaps: q.marketingGaps, servicesNeeded: q.servicesNeeded,
      whyArrowVerse: q.whyArrowVerse, budgetEstimate: fact(q.budgetEstimate), budgetBasis: q.budgetEstimate.source || null,
      score, provenance: provenance as Prisma.InputJsonValue,
      scoreBreakdown: { ...sc, contactReachability: contactPoints, reasoning: q.scoreReasoning, contactNote } as Prisma.InputJsonValue,
      qualification: reject ? "REJECTED" : "QUALIFIED", rejectReason: reject, lastError: null,
    },
  });
  if (reject) {
    await changeStage(lead.id, "NEW", { force: true });
    await logActivity("QUALIFY", `${lead.companyName} not qualified: ${reject}`, { leadId: lead.id });
  } else {
    await changeStage(lead.id, "QUALIFIED");
    await logActivity("QUALIFY", `${lead.companyName} qualified with score ${score}. ${contactNote}`, { leadId: lead.id });
  }
  return { leadId: lead.id, score, rejected: !!reject };
}
