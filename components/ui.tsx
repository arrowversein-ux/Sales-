import type { Stage, EmailVerdict } from "@prisma/client";
import { stageLabel } from "@/lib/stages";

export function PageHeader({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="h1">{title}</h1>{sub && <p className="sub mt-1">{sub}</p>}</div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1.5 text-2xl font-semibold tabular-nums text-white">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

const STAGE_TONE: Partial<Record<Stage, string>> = {
  WON: "border-good/40 bg-good/10 text-green-300", LOST: "border-line bg-panel2 text-muted",
  INTERESTED: "border-accent/50 bg-accent/15 text-violet-200", MEETING_SCHEDULED: "border-accent/50 bg-accent/15 text-violet-200",
  NEGOTIATION: "border-accent/50 bg-accent/15 text-violet-200", PROPOSAL_SENT: "border-accent/50 bg-accent/15 text-violet-200",
};
export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`chip ${STAGE_TONE[stage] ?? ""}`}>{stageLabel(stage)}</span>;
}

export function ScoreBadge({ score }: { score: number | null }) {
  if (score == null) return <span className="text-xs text-muted">–</span>;
  const tone = score >= 75 ? "text-green-300 border-good/40" : score >= 60 ? "text-amber-300 border-warn/40" : "text-muted border-line";
  return <span className={`inline-flex min-w-9 justify-center rounded-md border px-1.5 py-0.5 text-xs font-semibold tabular-nums ${tone}`}>{score}</span>;
}

export function VerdictBadge({ v }: { v: EmailVerdict }) {
  const map: Record<EmailVerdict, [string, string]> = {
    VALID: ["✓ Verified", "text-green-300 border-good/40"], RISKY: ["! Risky", "text-amber-300 border-warn/40"],
    INVALID: ["✕ Invalid", "text-red-300 border-bad/40"], UNKNOWN: ["? Unknown", "text-muted border-line"], UNVERIFIED: ["Not checked", "text-muted border-line"],
  };
  return <span className={`chip ${map[v][1]}`}>{map[v][0]}</span>;
}

export function Provenance({ status, source }: { status?: string; source?: string }) {
  if (!status) return null;
  const t = status === "verified" ? ["Verified", "text-green-300"] : status === "estimated" ? ["Estimate", "text-amber-300"] : ["Unavailable", "text-muted"];
  const isUrl = source?.startsWith("http");
  return (
    <span className={`ml-2 text-[11px] ${t[1]}`} title={source}>
      {isUrl ? <a href={source} target="_blank" rel="noreferrer" className="underline decoration-dotted">{t[0]}</a> : t[0]}
      {!isUrl && source ? <span className="text-muted"> · {source}</span> : null}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line p-8 text-center"><div className="text-sm font-medium text-soft">{title}</div>{children && <div className="mt-1 text-sm text-muted">{children}</div>}</div>;
}

export function fmtDate(d?: Date | null, withTime = false) {
  if (!d) return "–";
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}), timeZone: process.env.APP_TIMEZONE || "Asia/Kolkata" });
}

export function ago(d?: Date | null) {
  if (!d) return "never";
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
