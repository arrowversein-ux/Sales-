"use client";
import { useActionState } from "react";

type Result = { ok: boolean; message: string } | null;

/** A <form> bound to a server action that reports success / error inline. */
export default function FormAction({ action, children, className, submitLabel = "Save", submitClass = "btn-primary" }: {
  action: (f: FormData) => Promise<unknown>; children: React.ReactNode; className?: string; submitLabel?: string; submitClass?: string;
}) {
  const [state, run, pending] = useActionState<Result, FormData>(async (_p, f) => {
    try { const r = (await action(f)) as Result | undefined; return r ?? { ok: true, message: "Saved." }; }
    catch (e) { if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e; return { ok: false, message: e instanceof Error ? e.message : "Failed" }; }
  }, null);
  return (
    <form action={run} className={className}>
      {children}
      <div className="mt-4 flex items-center gap-3">
        <button className={submitClass} disabled={pending}>{pending ? "Working…" : submitLabel}</button>
        {state && <span className={`text-sm ${state.ok ? "text-green-400" : "text-red-400"}`}>{state.message}</span>}
      </div>
    </form>
  );
}
