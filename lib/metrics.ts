import { Prisma } from "@prisma/client";
import { prisma } from "./db";

const ENGAGED = ["INTERESTED", "MEETING_SCHEDULED", "PROPOSAL_SENT", "NEGOTIATION", "WON"] as const;

async function distinctLeadsReached(stages: readonly string[], since?: Date) {
  const rows = await prisma.stageChange.findMany({
    where: { toStage: { in: stages as never }, ...(since ? { createdAt: { gte: since } } : {}) },
    distinct: ["leadId"], select: { leadId: true },
  });
  return rows.length;
}

export async function overview(since?: Date) {
  const created = since ? { createdAt: { gte: since } } : {};
  const sentWhere = { direction: "OUTBOUND" as const, status: "SENT" as const, ...(since ? { sentAt: { gte: since } } : {}) };
  const replyWhere = { direction: "INBOUND" as const, leadId: { not: null }, category: { notIn: ["bounce", "out_of_office", "spam_or_irrelevant"] }, ...created };
  const [leads, qualified, sent, bounced, replies, positive, interested, meetings, proposals, won, lost, revenue] = await Promise.all([
    prisma.lead.count({ where: created }),
    prisma.lead.count({ where: { qualification: "QUALIFIED", ...created } }),
    prisma.emailMessage.count({ where: sentWhere }),
    prisma.emailMessage.count({ where: { ...sentWhere, error: "Bounced" } }),
    prisma.emailMessage.count({ where: replyWhere }),
    prisma.emailMessage.count({ where: { ...replyWhere, sentiment: "positive" } }),
    distinctLeadsReached(ENGAGED, since),
    distinctLeadsReached(["MEETING_SCHEDULED"], since),
    distinctLeadsReached(["PROPOSAL_SENT"], since),
    prisma.lead.count({ where: { stage: "WON", ...(since ? { wonAt: { gte: since } } : {}) } }),
    prisma.lead.count({ where: { stage: "LOST", ...(since ? { updatedAt: { gte: since } } : {}) } }),
    prisma.lead.aggregate({ where: { stage: "WON" }, _sum: { dealValueMonthly: true, revenueCollected: true } }),
  ]);
  return {
    leads, qualified, sent, delivered: sent - bounced, bounced, replies, positive, interested, meetings, proposals, won, lost,
    mrr: revenue._sum.dealValueMonthly ?? 0, revenue: revenue._sum.revenueCollected ?? 0,
  };
}

export type Period = "day" | "week" | "month";
const SPAN: Record<Period, string> = { day: "30 days", week: "12 weeks", month: "12 months" };

export async function series(period: Period) {
  const unit = Prisma.raw(`'${period}'`);
  const span = Prisma.raw(`'${SPAN[period]}'`);
  const tz = process.env.APP_TIMEZONE || "Asia/Kolkata";
  const rows = await prisma.$queryRaw<{ bucket: Date; leads: bigint; qualified: bigint; sent: bigint; replies: bigint; positive: bigint; meetings: bigint; won: bigint }[]>`
    with b as (
      select generate_series(date_trunc(${unit}, (now() at time zone ${tz}) - interval ${span}), date_trunc(${unit}, now() at time zone ${tz}), ('1 ' || ${unit})::interval) as bucket
    )
    select b.bucket,
      (select count(*) from "Lead" l where date_trunc(${unit}, (l."createdAt" at time zone 'UTC') at time zone ${tz}) = b.bucket) as leads,
      (select count(*) from "Lead" l where l.qualification = 'QUALIFIED' and date_trunc(${unit}, (l."createdAt" at time zone 'UTC') at time zone ${tz}) = b.bucket) as qualified,
      (select count(*) from "EmailMessage" m where m.direction = 'OUTBOUND' and m.status = 'SENT' and date_trunc(${unit}, (m."sentAt" at time zone 'UTC') at time zone ${tz}) = b.bucket) as sent,
      (select count(*) from "EmailMessage" m where m.direction = 'INBOUND' and m."leadId" is not null and coalesce(m.category,'') not in ('bounce','out_of_office','spam_or_irrelevant') and date_trunc(${unit}, (m."createdAt" at time zone 'UTC') at time zone ${tz}) = b.bucket) as replies,
      (select count(*) from "EmailMessage" m where m.direction = 'INBOUND' and m."leadId" is not null and m.sentiment = 'positive' and date_trunc(${unit}, (m."createdAt" at time zone 'UTC') at time zone ${tz}) = b.bucket) as positive,
      (select count(distinct s."leadId") from "StageChange" s where s."toStage" = 'MEETING_SCHEDULED' and date_trunc(${unit}, (s."createdAt" at time zone 'UTC') at time zone ${tz}) = b.bucket) as meetings,
      (select count(*) from "Lead" l where l.stage = 'WON' and date_trunc(${unit}, (l."wonAt" at time zone 'UTC') at time zone ${tz}) = b.bucket) as won
    from b order by b.bucket`;
  return rows.map((r) => ({
    bucket: r.bucket.toISOString(),
    leads: Number(r.leads), qualified: Number(r.qualified), sent: Number(r.sent), replies: Number(r.replies),
    positive: Number(r.positive), meetings: Number(r.meetings), won: Number(r.won),
  }));
}

export async function breakdown(field: "country" | "industry") {
  const col = Prisma.raw(`l."${field}"`);
  const rows = await prisma.$queryRaw<{ key: string | null; leads: bigint; qualified: bigint; contacted: bigint; replied: bigint; won: bigint; mrr: bigint | null }[]>`
    select coalesce(${col}, 'Unknown') as key,
      count(*) as leads,
      count(*) filter (where l.qualification = 'QUALIFIED') as qualified,
      count(*) filter (where l."lastContactedAt" is not null) as contacted,
      count(*) filter (where exists (select 1 from "EmailMessage" m where m."leadId" = l.id and m.direction = 'INBOUND' and coalesce(m.category,'') not in ('bounce','out_of_office','spam_or_irrelevant'))) as replied,
      count(*) filter (where l.stage = 'WON') as won,
      sum(l."dealValueMonthly") filter (where l.stage = 'WON') as mrr
    from "Lead" l group by 1 order by leads desc limit 15`;
  return rows.map((r) => ({ key: r.key ?? "Unknown", leads: Number(r.leads), qualified: Number(r.qualified), contacted: Number(r.contacted), replied: Number(r.replied), won: Number(r.won), mrr: Number(r.mrr ?? 0) }));
}

export async function campaignStats() {
  const campaigns = await prisma.campaign.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, region: true, active: true, approved: true, autoSend: true } });
  return Promise.all(
    campaigns.map(async (c) => {
      const leadIds = (await prisma.emailMessage.findMany({ where: { campaignId: c.id, status: "SENT" }, distinct: ["leadId"], select: { leadId: true } })).map((x) => x.leadId!).filter(Boolean);
      const [sent, replied, positive, won] = await Promise.all([
        prisma.emailMessage.count({ where: { campaignId: c.id, status: "SENT" } }),
        prisma.lead.count({ where: { id: { in: leadIds }, messages: { some: { direction: "INBOUND", category: { notIn: ["bounce", "out_of_office"] } } } } }),
        prisma.lead.count({ where: { id: { in: leadIds }, messages: { some: { direction: "INBOUND", sentiment: "positive" } } } }),
        prisma.lead.count({ where: { id: { in: leadIds }, stage: "WON" } }),
      ]);
      return { ...c, prospects: leadIds.length, sent, replied, positive, won };
    }),
  );
}

export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");
export const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
