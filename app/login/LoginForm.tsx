"use client";
import { useState } from "react";

export default function LoginForm() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: f.get("email"), password: f.get("password") }) });
    if (res.ok) window.location.href = "/";
    else { setError((await res.json().catch(() => ({}))).error ?? "Login failed"); setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="card space-y-4">
      <h1 className="text-lg font-semibold text-white">Sign in</h1>
      <div><label className="label">Email</label><input name="email" type="email" required className="input" autoComplete="username" /></div>
      <div><label className="label">Password</label><input name="password" type="password" required className="input" autoComplete="current-password" /></div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
