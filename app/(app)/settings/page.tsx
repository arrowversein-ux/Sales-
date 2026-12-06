import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { aiConfigured } from "@/lib/ai";
import { hunterConfigured, neverbounceConfigured } from "@/lib/contacts";
import { googleConfigured } from "@/lib/gmail";
import { PageHeader, fmtDate } from "@/components/ui";
import FormAction from "@/components/FormAction";
import ActionButton from "@/components/ActionButton";
import { addSuppression, changePassword, disconnectGoogle, removeSuppression, saveIdentity, testIntegration } from "@/lib/actions";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [s, integrations, suppressions, suppressionCount, auditLogs] = await Promise.all([
    getSettings(), prisma.integration.findMany(),
    prisma.suppression.findMany({ orderBy: { createdAt: "desc" }, take: 100 }), prisma.suppression.count(),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 40, include: { user: { select: { email: true } } } }),
  ]);
  const integ = Object.fromEntries(integrations.map((i) => [i.provider, i]));
  const rows = [
    { id: "GOOGLE" as const, name: "Gmail", what: "Sends your emails and reads replies", configured: googleConfigured(), env: "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET" },
    { id: "ANTHROPIC" as const, name: "Claude AI", what: "Researches companies, scores leads, writes and reads emails", configured: aiConfigured(), env: "ANTHROPIC_API_KEY" },
    { id: "HUNTER" as const, name: "Hunter.io", what: "Finds public decision-maker emails and verifies them", configured: hunterConfigured(), env: "HUNTER_API_KEY" },
    { id: "NEVERBOUNCE" as const, name: "NeverBounce (optional)", what: "Extra-strict email verification before sending", configured: neverbounceConfigured(), env: "NEVERBOUNCE_API_KEY" },
  ];
  return (
    <>
      <PageHeader title="Settings" />
      {sp.google === "connected" && <div className="mb-4 rounded-xl border border-good/40 bg-good/5 p-3 text-sm text-green-300">Gmail connected.</div>}
      {sp.google === "error" && <div className="mb-4 rounded-xl border border-bad/40 bg-bad/5 p-3 text-sm text-red-300">Gmail connection failed: {sp.reason}</div>}

      <section className="card mb-6">
        <h2 className="mb-1 font-medium text-white">Integrations</h2>
        <p className="mb-4 text-sm text-muted">API keys are stored only on the server (never in the browser). Gmail access tokens are encrypted in the database.</p>
        <ul className="divide-y divide-line">
          {rows.map((r) => {
            const i = integ[r.id];
            const status = !r.configured ? "Key not set" : r.id === "GOOGLE" && !i?.secretEnc ? "Not connected" : i?.status === "ERROR" ? "Error" : i?.status === "CONNECTED" ? "Working" : "Not tested yet";
            const tone = status === "Working" ? "text-green-300" : status === "Error" ? "text-red-300" : "text-amber-300";
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-white">{r.name} <span className={`ml-2 text-xs ${tone}`}>● {status}</span></div>
                  <div className="text-xs text-muted">{r.what}{i?.accountEmail ? ` · ${i.accountEmail}` : ""}{i?.lastCheckedAt ? ` · checked ${fmtDate(i.lastCheckedAt, true)}` : ""}</div>
                  {!r.configured && <div className="text-xs text-muted">Set {r.env} on your server.</div>}
                  {i?.status === "ERROR" && i.lastError && <div className="mt-1 text-xs text-red-300">{i.lastError}</div>}
                </div>
                <div className="flex gap-2">
                  {r.id === "GOOGLE" && r.configured && <a href="/api/integrations/google/start" className="btn-primary">{i?.secretEnc ? "Reconnect Gmail" : "Connect Gmail"}</a>}
                  {r.id === "GOOGLE" && i?.secretEnc && <ActionButton action={disconnectGoogle} confirm="Disconnect Gmail? The agent will stop sending and reading email.">Disconnect</ActionButton>}
                  {r.configured && (r.id !== "GOOGLE" || i?.secretEnc) && <ActionButton action={testIntegration.bind(null, r.id)}>Test</ActionButton>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card mb-6">
        <h2 className="mb-1 font-medium text-white">Sender identity & approved information</h2>
        <p className="mb-4 text-sm text-muted">The AI only uses what you write here when describing ArrowVerse or answering questions. It never invents services, prices, results or case studies.</p>
        <FormAction action={saveIdentity} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label">Sender name *</label><input name="senderName" defaultValue={s.senderName} className="input" placeholder="Meet ..." /></div>
            <div><label className="label">Sender title</label><input name="senderTitle" defaultValue={s.senderTitle} className="input" placeholder="Founder" /></div>
            <div className="sm:col-span-2"><label className="label">Company postal address * (legally required in sales emails)</label><input name="companyAddress" defaultValue={s.companyAddress} className="input" /></div>
            <div><label className="label">Meeting booking link</label><input name="bookingLink" defaultValue={s.bookingLink} className="input" placeholder="https://calendly.com/..." /></div>
            <div><label className="label">Send me alerts at (email)</label><input name="notifyEmail" type="email" defaultValue={s.notifyEmail} className="input" /></div>
            <div><label className="label">WhatsApp number (with country code)</label><input name="whatsappNumber" defaultValue={s.whatsappNumber} className="input" placeholder="+91 98xxxxxxxx" /><p className="mt-1 text-xs text-muted">Adds a "Chat on WhatsApp" link to every email so interested prospects can message you in one tap.</p></div>
          </div>
          <div><label className="label">Approved service descriptions *</label><textarea name="servicesInfo" rows={8} defaultValue={s.servicesInfo} className="input" placeholder="Describe each service the way you want it explained: what's included, who it's for." /></div>
          <div><label className="label">Approved pricing information</label><textarea name="pricingInfo" rows={5} defaultValue={s.pricingInfo} className="input" placeholder="e.g. Meta Ads management starts at ₹30,000/month plus ad spend. Leave empty and the agent will never quote prices." /></div>
        </FormAction>
      </section>

      <section className="card mb-6">
        <h2 className="mb-1 font-medium text-white">Do-not-contact list <span className="text-sm text-muted">({suppressionCount})</span></h2>
        <p className="mb-4 text-sm text-muted">Anyone who unsubscribes, says they're not interested, or whose address bounces is added automatically and is never emailed again.</p>
        <FormAction action={addSuppression} submitLabel="Add" className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div><label className="label">Email or domain</label><input name="value" required className="input" placeholder="name@company.com or company.com" /></div>
          <div><label className="label">Reason</label><input name="reason" className="input" /></div>
        </FormAction>
        <ul className="mt-4 max-h-72 divide-y divide-line overflow-y-auto">
          {suppressions.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="text-soft">{x.email ?? x.domain} <span className="text-xs text-muted">· {x.reason} · {fmtDate(x.createdAt)}</span></span>
              {x.source === "manual" && <ActionButton action={removeSuppression.bind(null, x.id)} className="btn-ghost py-1 text-xs">Remove</ActionButton>}
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="mb-3 font-medium text-white">Change password</h2>
          <FormAction action={changePassword} submitLabel="Change password" className="space-y-3">
            <div><label className="label">Current password</label><input type="password" name="current" required className="input" /></div>
            <div><label className="label">New password (10+ characters)</label><input type="password" name="next" required minLength={10} className="input" /></div>
          </FormAction>
        </section>
        <section className="card">
          <h2 className="mb-2 font-medium text-white">Data & backups</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-soft">
            <li>Your database host keeps automatic daily backups (see the setup guide).</li>
            <li><a href="/api/leads/export" className="text-accent underline">Download all leads as CSV</a> any time.</li>
            <li>To honour a deletion request, open the lead and use "Erase lead". Their address stays on the do-not-contact list.</li>
          </ul>
        </section>
      </div>

      <section className="card mt-6">
        <h2 className="mb-3 font-medium text-white">Audit log</h2>
        <ul className="max-h-80 space-y-1 overflow-y-auto text-xs">
          {auditLogs.map((a) => <li key={a.id} className="text-muted"><span className="tabular-nums">{fmtDate(a.createdAt, true)}</span> · <span className="text-soft">{a.action}</span> {a.entityId ? `· ${a.entity} ${a.entityId.slice(0, 10)}` : ""} · {a.user?.email ?? "system"}{a.ip ? ` · ${a.ip}` : ""}</li>)}
        </ul>
      </section>
    </>
  );
}
