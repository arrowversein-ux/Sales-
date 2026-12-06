"use client";
import { useState } from "react";

export default function UnsubscribeButton({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  if (state === "done") return <p className="text-sm text-green-400">Done. You&apos;ve been unsubscribed.</p>;
  return (
    <>
      <button className="btn-primary" disabled={state === "busy"} onClick={async () => { setState("busy"); const r = await fetch(`/api/unsubscribe/${token}`, { method: "POST" }); setState(r.ok ? "done" : "error"); }}>Confirm unsubscribe</button>
      {state === "error" && <p className="mt-2 text-sm text-red-400">Something went wrong. Reply "unsubscribe" to our email instead.</p>}
    </>
  );
}
