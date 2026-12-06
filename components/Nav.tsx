"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const ITEMS = [
  { href: "/", label: "Overview", icon: "M3 12l9-9 9 9M5 10v10h14V10" },
  { href: "/leads", label: "Leads", icon: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM4 21v-1a6 6 0 0116 0v1" },
  { href: "/pipeline", label: "Pipeline", icon: "M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v5h-4z" },
  { href: "/opportunities", label: "Opportunities", icon: "M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z" },
  { href: "/inbox", label: "Inbox", icon: "M3 7l9 6 9-6M4 5h16v14H4z" },
  { href: "/activity", label: "Agent activity", icon: "M3 12h4l3-8 4 16 3-8h4" },
  { href: "/analytics", label: "Analytics", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { href: "/campaigns", label: "Campaigns", icon: "M4 6h16M4 12h10M4 18h7" },
  { href: "/agent", label: "Agent controls", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12h2M3 12h2M12 3v2M12 19v2" },
  { href: "/settings", label: "Settings", icon: "M4 6h10M18 6h2M4 18h4M12 18h8M14 4v4M8 16v4" },
];

export default function Nav({ badges }: { badges: Record<string, number> }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
  const links = (
    <nav className="space-y-0.5">
      {ITEMS.map((i) => (
        <Link key={i.href} href={i.href} onClick={() => setOpen(false)}
          className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${active(i.href) ? "bg-accent/15 text-white" : "text-muted hover:bg-panel2 hover:text-white"}`}>
          <svg viewBox="0 0 24 24" className={`h-4 w-4 ${active(i.href) ? "text-accent" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={i.icon} /></svg>
          <span className="flex-1">{i.label}</span>
          {badges[i.href] ? <span className="rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white">{badges[i.href]}</span> : null}
        </Link>
      ))}
    </nav>
  );
  return (
    <>
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-line bg-navy px-3 py-5 lg:flex">
        <Brand />
        <div className="mt-6 flex-1">{links}</div>
        <form action="/api/auth/logout" method="post"><button className="w-full rounded-lg px-3 py-2 text-left text-sm text-muted hover:text-white">Sign out</button></form>
      </aside>
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-navy/95 px-4 py-3 backdrop-blur lg:hidden">
        <Brand />
        <button onClick={() => setOpen(!open)} className="btn-ghost px-2.5" aria-label="Menu">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={() => setOpen(false)}>
          <div className="h-full w-64 border-r border-line bg-navy p-4" onClick={(e) => e.stopPropagation()}>
            <Brand /><div className="mt-6">{links}</div>
            <form action="/api/auth/logout" method="post" className="mt-4"><button className="px-3 text-sm text-muted">Sign out</button></form>
          </div>
        </div>
      )}
    </>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-1">
      <img src="/logo.svg" alt="" className="h-8 w-8" />
      <div className="leading-tight"><div className="text-sm font-semibold text-white">ArrowVerse</div><div className="text-[11px] text-muted">AI Sales Department</div></div>
    </Link>
  );
}
