"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rejectMessage, saveAndApprove, saveDraft } from "@/lib/actions";

export default function MessageEditor({ id, to, subject, body, kind, reasoning, needsHuman, error }: {
  id: string; to: string; subject: string; body: string; kind: string; reasoning?: string | null; needsHuman?: boolean; error?: string | null;
}) {
  const [s, setS] = useState(subject);
  const [b, setB] = useState(body);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(error ? { ok: false, text: error } : null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const fd = () => { const f = new FormData(); f.set("subject", s); f.set("bodyText", b); return f; };
  const run = (fn: () => Promise<{ ok: boolean; message: string } | void>) => start(async () => {
    try { const r = await fn(); if (r) setMsg({ ok: r.ok, text: r.message }); router.refresh(); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" }); }
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span className="chip">{kind.replace("_", "-").toLowerCase()}</span><span>To: <span className="text-soft">{to}</span></span>
      </div>
      {reasoning && <div className={`rounded-lg border p-3 text-xs ${needsHuman ? "border-warn/40 bg-warn/5 text-amber-200" : "border-line bg-panel2 text-muted"}`}><span className="font-semibold">AI note: </span>{reasoning}</div>}
      <div><label className="label">Subject</label><input value={s} onChange={(e) => setS(e.target.value)} className="input" /></div>
      <div><label className="label">Message</label><textarea value={b} onChange={(e) => setB(e.target.value)} rows={14} className="input font-[inherit] leading-relaxed" /></div>
      <p className="text-xs text-muted">Your signature{kind === "INITIAL" || kind === "FOLLOW_UP" ? ", company address and unsubscribe link are" : " is"} added automatically when sent.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={pending} className="btn-primary" onClick={() => run(() => saveAndApprove(id, fd()))}>{pending ? "Working…" : "Approve & send"}</button>
        <button disabled={pending} className="btn-ghost" onClick={() => run(() => saveDraft(id, fd()))}>Save draft</button>
        <button disabled={pending} className="btn-danger" onClick={() => run(async () => { await rejectMessage(id); return { ok: true, message: "Rejected. It won't be sent." }; })}>Reject</button>
        {msg && <span className={`text-sm ${msg.ok ? "text-green-400" : "text-red-400"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
