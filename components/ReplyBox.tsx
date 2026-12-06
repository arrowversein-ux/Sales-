"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { composeReply } from "@/lib/actions";

export default function ReplyBox({ threadId, to }: { threadId: string; to: string }) {
  const [b, setB] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="space-y-2">
      <label className="label">Write your own reply to {to}</label>
      <textarea value={b} onChange={(e) => setB(e.target.value)} rows={5} className="input" />
      <div className="flex items-center gap-3">
        <button disabled={pending || !b.trim()} className="btn-primary" onClick={() => start(async () => {
          const f = new FormData(); f.set("bodyText", b); f.set("to", to);
          try { const r = await composeReply(threadId, f); setMsg({ ok: r.ok, text: r.message }); if (r.ok) setB(""); router.refresh(); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" }); }
        })}>{pending ? "Sending…" : "Send reply"}</button>
        {msg && <span className={`text-sm ${msg.ok ? "text-green-400" : "text-red-400"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
