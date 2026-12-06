"use client";
import type { Stage } from "@prisma/client";
import { useTransition } from "react";
import { setStage } from "@/lib/actions";
import { STAGES } from "@/lib/stages";

export default function StageSelect({ leadId, stage, compact }: { leadId: string; stage: Stage; compact?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <select aria-label="Lead status" disabled={pending} value={stage}
      onChange={(e) => { const v = e.target.value as Stage; start(() => setStage(leadId, v)); }}
      className={`input ${compact ? "py-1 text-xs" : ""} w-auto`}>
      {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
    </select>
  );
}
