import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/log";

const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  const leads = await prisma.lead.findMany({ include: { contacts: { where: { isPrimary: true }, take: 1 } }, orderBy: { createdAt: "desc" } });
  const head = ["Company", "Website", "Industry", "Country", "City", "Score", "Qualification", "Stage", "Contact name", "Contact title", "Contact email", "Email verified", "Services", "Source", "Source URL", "Last contacted", "Next follow-up", "Monthly deal value (INR)", "Created"];
  const rows = leads.map((l) => {
    const c = l.contacts[0];
    return [l.companyName, l.website, l.industry, l.country, l.city, l.score, l.qualification, l.stage, c?.name, c?.title, c?.email, c?.emailVerdict, l.servicesNeeded.join("; "), l.source, l.sourceUrl, l.lastContactedAt?.toISOString(), l.nextFollowUpAt?.toISOString(), l.dealValueMonthly, l.createdAt.toISOString()].map(esc).join(",");
  });
  await audit(s.userId, "leads.export", "lead", null, { count: leads.length }, req.headers.get("x-forwarded-for"));
  return new Response([head.join(","), ...rows].join("\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="arrowverse-leads-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
