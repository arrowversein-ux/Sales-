"use client";
import { useTransition, useState } from "react";

/** Button that runs a server action and shows progress + errors. */
export default function ActionButton({ action, children, className = "btn-ghost", confirm: confirmText }: { action: () => Promise<unknown>; children: React.ReactNode; className?: string; confirm?: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  return (
    <span className="inline-flex flex-col">
      <button type="button" className={className} disabled={pending}
        onClick={() => { if (confirmText && !window.confirm(confirmText)) return; setErr(""); start(async () => { try { const r = (await action()) as { ok?: boolean; message?: string } | undefined; if (r && r.ok === false) setErr(r.message ?? "Failed"); } catch (e) { setErr(e instanceof Error ? e.message : "Failed"); } }); }}>
        {pending ? "Working…" : children}
      </button>
      {err && <span className="mt-1 text-xs text-red-400">{err}</span>}
    </span>
  );
}
