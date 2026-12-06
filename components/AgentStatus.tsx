"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { setRunning } from "@/lib/actions";

export default function AgentStatus({ running, heartbeat, task, unread }: { running: boolean; heartbeat: string | null; task: string | null; unread: number }) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = setInterval(() => { setNow(Date.now()); router.refresh(); }, 20_000); return () => clearInterval(t); }, [router]);
  const alive = heartbeat ? now - new Date(heartbeat).getTime() < 11 * 60_000 : false;
  const state = !alive ? { t: "Worker offline", c: "bg-bad" } : running ? { t: task ?? "Running · waiting for next task", c: "bg-good animate-pulse" } : { t: "Paused", c: "bg-warn" };
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line bg-navy/60 px-4 py-2 text-sm lg:px-8">
      <div className="flex min-w-0 items-center gap-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${state.c}`} />
        <span className="truncate text-soft">{state.t}</span>
        {!alive && <span className="hidden text-xs text-muted sm:inline">· the background worker isn't running, so nothing happens automatically</span>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Link href="/activity#notifications" className="relative rounded-lg px-2 py-1 text-muted hover:text-white" aria-label="Notifications">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 8a6 6 0 1112 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4" /></svg>
          {unread > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-accent px-1 text-[10px] font-bold text-white">{unread}</span>}
        </Link>
        <button disabled={busy} onClick={async () => { setBusy(true); await setRunning(!running); setBusy(false); router.refresh(); }} className={running ? "btn-ghost py-1.5" : "btn-primary py-1.5"}>
          {running ? "Pause agent" : "Start agent"}
        </button>
      </div>
    </div>
  );
}
