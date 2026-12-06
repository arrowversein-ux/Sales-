import { prisma } from "@/lib/db";
import { PageHeader, Empty, fmtDate } from "@/components/ui";
import FormAction from "@/components/FormAction";
import ActionButton from "@/components/ActionButton";
import { approveCampaign, approveTemplate, deleteTemplate, saveCampaign, saveTemplate } from "@/lib/actions";
import type { Campaign, Template } from "@prisma/client";

function TemplateForm({ t }: { t?: Template }) {
  return (
    <FormAction action={saveTemplate} submitLabel={t ? "Save (needs re-approval)" : "Create template"} className="space-y-3">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className="label">Name</label><input name="name" defaultValue={t?.name} required className="input" /></div>
        <div><label className="label">Market</label><select name="region" defaultValue={t?.region ?? "INDIA"} className="input"><option value="INDIA">India</option><option value="INTERNATIONAL">International</option></select></div>
        <div><label className="label">Used for</label><select name="kind" defaultValue={t?.kind ?? "INITIAL"} className="input"><option value="INITIAL">First email</option><option value="FOLLOW_UP">Follow-ups</option></select></div>
      </div>
      <div><label className="label">Instructions for the AI</label><textarea name="guidance" rows={4} defaultValue={t?.guidance} required placeholder="Tone, structure, what to mention, what to avoid. The AI writes each email fresh from the lead's research using these rules." className="input" /></div>
      <div><label className="label">Example email (optional, for tone only)</label><textarea name="exampleBody" rows={5} defaultValue={t?.exampleBody ?? ""} className="input" /></div>
    </FormAction>
  );
}

function CampaignForm({ c, templates }: { c?: Campaign; templates: Template[] }) {
  return (
    <FormAction action={saveCampaign} submitLabel={c ? "Save (needs re-approval)" : "Create campaign"} className="space-y-3">
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label">Name</label><input name="name" defaultValue={c?.name} required className="input" /></div>
        <div><label className="label">Market</label><select name="region" defaultValue={c?.region ?? "INDIA"} className="input"><option value="INDIA">India</option><option value="INTERNATIONAL">International</option></select></div>
        <div><label className="label">Countries (blank = all in market)</label><input name="countries" defaultValue={c?.countries.join(", ")} className="input" /></div>
        <div><label className="label">Industries (blank = all)</label><input name="industries" defaultValue={c?.industries.join(", ")} className="input" /></div>
        <div><label className="label">First-email template</label><select name="initialTemplateId" defaultValue={c?.initialTemplateId} required className="input">{templates.filter((t) => t.kind === "INITIAL").map((t) => <option key={t.id} value={t.id}>{t.name}{t.approved ? "" : " (not approved)"}</option>)}</select></div>
        <div><label className="label">Follow-up template</label><select name="followUpTemplateId" defaultValue={c?.followUpTemplateId ?? ""} className="input"><option value="">Default follow-up style</option>{templates.filter((t) => t.kind === "FOLLOW_UP").map((t) => <option key={t.id} value={t.id}>{t.name}{t.approved ? "" : " (not approved)"}</option>)}</select></div>
      </div>
      <div className="flex flex-wrap gap-4 text-sm text-soft">
        <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={c?.active ?? true} className="accent-[#8b7cf6]" /> Active</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="autoSend" defaultChecked={c?.autoSend ?? false} className="accent-[#8b7cf6]" /> Send automatically once approved (within your limits)</label>
      </div>
    </FormAction>
  );
}

export default async function CampaignsPage() {
  const [templates, campaigns] = await Promise.all([
    prisma.template.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.campaign.findMany({ orderBy: { createdAt: "asc" }, include: { initialTemplate: true, followUpTemplate: true, _count: { select: { leads: true } } } }),
  ]);
  return (
    <>
      <PageHeader title="Campaigns & templates" sub="Templates tell the AI how to write. Campaigns decide who gets which style, and whether emails can go out without asking you." />
      <div className="mb-6 rounded-xl border border-line bg-panel2 p-4 text-sm text-soft">
        How approval works: every email waits in <b>Inbox → Needs approval</b> until you approve it. An email can only send automatically when <b>all three</b> are true: auto-sending is switched on in Agent controls, its campaign is approved with auto-send ticked, and the campaign's templates are approved. Editing a template or campaign removes its approval.
      </div>

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-medium text-white">Campaigns</h2>
        <div className="space-y-3">
          {campaigns.length === 0 && <Empty title="No campaigns yet">Without a campaign, the agent still writes emails using your approved templates (or a default style), and every one waits for you.</Empty>}
          {campaigns.map((c) => (
            <details key={c.id} className="card">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-white">{c.name} <span className="ml-2 text-xs text-muted">{c.region === "INDIA" ? "India" : "International"} · {c._count.leads} leads</span></span>
                <span className="flex items-center gap-2">
                  <span className={`chip ${c.approved ? "text-green-300" : "text-amber-300"}`}>{c.approved ? `Approved ${fmtDate(c.approvedAt)}` : "Not approved"}</span>
                  {c.autoSend && <span className="chip">Auto-send</span>}{!c.active && <span className="chip">Inactive</span>}
                  <ActionButton action={approveCampaign.bind(null, c.id, !c.approved)} className={c.approved ? "btn-ghost py-1 text-xs" : "btn-primary py-1 text-xs"}>{c.approved ? "Revoke approval" : "Approve"}</ActionButton>
                </span>
              </summary>
              <div className="mt-4 border-t border-line pt-4"><CampaignForm c={c} templates={templates} /></div>
            </details>
          ))}
          {templates.some((t) => t.kind === "INITIAL") ? (
            <details className="card"><summary className="cursor-pointer font-medium text-accent">+ New campaign</summary><div className="mt-4"><CampaignForm templates={templates} /></div></details>
          ) : <p className="text-sm text-muted">Create a first-email template below before adding a campaign.</p>}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-lg font-medium text-white">Email templates</h2>
        <div className="space-y-3">
          {templates.map((t) => (
            <details key={t.id} className="card">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-white">{t.name} <span className="ml-2 text-xs text-muted">{t.region === "INDIA" ? "India" : "International"} · {t.kind === "INITIAL" ? "first email" : "follow-ups"}</span></span>
                <span className="flex items-center gap-2">
                  <span className={`chip ${t.approved ? "text-green-300" : "text-amber-300"}`}>{t.approved ? "Approved" : "Not approved"}</span>
                  <ActionButton action={approveTemplate.bind(null, t.id, !t.approved)} className={t.approved ? "btn-ghost py-1 text-xs" : "btn-primary py-1 text-xs"}>{t.approved ? "Revoke" : "Approve"}</ActionButton>
                  <ActionButton action={deleteTemplate.bind(null, t.id)} className="btn-danger py-1 text-xs" confirm="Delete this template?">Delete</ActionButton>
                </span>
              </summary>
              <div className="mt-4 border-t border-line pt-4"><TemplateForm t={t} /></div>
            </details>
          ))}
          <details className="card" open={templates.length === 0}><summary className="cursor-pointer font-medium text-accent">+ New template</summary><div className="mt-4"><TemplateForm /></div></details>
        </div>
      </section>
    </>
  );
}
