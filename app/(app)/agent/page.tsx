import Link from "next/link";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { sendLimitsState } from "@/lib/agent/sender";
import { PageHeader, fmtDate, ago } from "@/components/ui";
import FormAction from "@/components/FormAction";
import ActionButton from "@/components/ActionButton";
import { saveAgentControls, setRunning } from "@/lib/actions";
import { CHANNELS } from "@/lib/ai";

function Toggle({ name, label, help, on }: { name: string; label: string; help: string; on: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-panel2 p-3">
      <input type="checkbox" name={name} defaultChecked={on} className="mt-1 h-4 w-4 accent-[#8b7cf6]" />
      <span><span className="block text-sm font-medium text-white">{label}</span><span className="block text-xs text-muted">{help}</span></span>
    </label>
  );
}

export default async function AgentPage() {
  const [s, lim, errors, pending, approvedCampaigns] = await Promise.all([
    getSettings(), sendLimitsState(),
    prisma.activityLog.findMany({ where: { level: "ERROR" }, orderBy: { createdAt: "desc" }, take: 15 }),
    prisma.emailMessage.count({ where: { status: "PENDING_APPROVAL" } }),
    prisma.campaign.count({ where: { approved: true, active: true, autoSend: true } }),
  ]);
  const alive = s.lastHeartbeatAt && Date.now() - s.lastHeartbeatAt.getTime() < 11 * 60_000;
  return (
    <>
      <PageHeader title="Agent control center" sub="Decide what the agent does on its own and where it needs you.">
        <ActionButton action={setRunning.bind(null, !s.running)} className={s.running ? "btn-ghost" : "btn-primary"}>{s.running ? "Pause agent" : "Start agent"}</ActionButton>
      </PageHeader>

      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <div className="card"><div className="text-xs text-muted">Status</div><div className="mt-1 font-medium text-white">{!alive ? "Worker offline" : s.running ? "Running" : "Paused"}</div><div className="text-xs text-muted">Last heartbeat {ago(s.lastHeartbeatAt)}</div></div>
        <div className="card"><div className="text-xs text-muted">Cold emails today</div><div className="mt-1 font-medium text-white">{lim.today} / {lim.dailyLimit}</div><div className="text-xs text-muted">{lim.hour} / {lim.hourlyLimit} this hour</div></div>
        <div className="card"><div className="text-xs text-muted">Waiting for your approval</div><div className="mt-1 font-medium text-white">{pending}</div><Link href="/inbox?view=approvals" className="text-xs text-accent">Review →</Link></div>
        <div className="card"><div className="text-xs text-muted">Campaigns allowed to auto-send</div><div className="mt-1 font-medium text-white">{approvedCampaigns}</div><Link href="/campaigns" className="text-xs text-accent">Manage →</Link></div>
      </div>

      <FormAction action={saveAgentControls} submitLabel="Save controls" className="card space-y-6">
        <div className="grid gap-3 md:grid-cols-2">
          <Toggle name="autoResearch" label="Automatic lead research" help="Search the web for businesses with buying signals, up to your daily target." on={s.autoResearch} />
          <Toggle name="autoFollowUps" label="Automatic follow-ups" help="Write follow-ups when prospects don't reply. Stops the moment they reply or opt out." on={s.autoFollowUps} />
          <Toggle name="autoSend" label="Allow automatic sending" help="Master switch. Even when on, only campaigns you approved with auto-send enabled send without asking you." on={s.autoSend} />
          <Toggle name="autoReplyRoutine" label="Auto-reply to routine inquiries" help="Send answers to simple service, pricing (from your approved price list) and meeting questions. Negotiations, discounts and unusual requests always wait for you." on={s.autoReplyRoutine} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div><label className="label">Daily lead target</label><input name="dailyLeadTarget" type="number" min={0} max={200} defaultValue={s.dailyLeadTarget} className="input" /></div>
          <div><label className="label">Daily cold email limit</label><input name="dailyEmailLimit" type="number" min={0} max={500} defaultValue={s.dailyEmailLimit} className="input" /><p className="mt-1 text-xs text-muted">Start low (20–30) on a new mailbox.</p></div>
          <div><label className="label">Hourly email limit</label><input name="hourlyEmailLimit" type="number" min={0} max={60} defaultValue={s.hourlyEmailLimit} className="input" /></div>
          <div><label className="label">Minimum lead score</label><input name="minLeadScore" type="number" min={0} max={100} defaultValue={s.minLeadScore} className="input" /></div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="label">Where to look for leads</label>
            <div className="space-y-2">
              {Object.entries(CHANNELS).map(([id, c]) => (
                <label key={id} className="flex items-center gap-2 text-sm text-soft"><input type="checkbox" name="discoveryChannels" value={id} defaultChecked={s.discoveryChannels.includes(id)} className="accent-[#8b7cf6]" /> {c.label[0].toUpperCase() + c.label.slice(1)}</label>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">The agent only reads what appears in public web search. It never logs in to LinkedIn, Facebook, Instagram or Reddit, and it contacts businesses through their official email, not inside those apps.</p>
          </div>
          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-white"><input type="checkbox" name="upworkEnabled" defaultChecked={s.upworkEnabled} className="accent-[#8b7cf6]" /> Find Upwork jobs for me to bid on</label>
            <label className="label mt-3">Upwork search keywords (one per line)</label>
            <textarea name="upworkKeywords" rows={5} defaultValue={s.upworkKeywords.join("\n")} className="input" />
            <p className="mt-1 text-xs text-muted">Jobs appear under Opportunities. The agent never contacts Upwork clients: Upwork only allows that through a proposal, which you send yourself.</p>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <div><label className="label">Target countries (one per line)</label><textarea name="targetCountries" rows={7} defaultValue={s.targetCountries.join("\n")} className="input" /></div>
          <div><label className="label">Target industries (one per line)</label><textarea name="targetIndustries" rows={7} defaultValue={s.targetIndustries.join("\n")} className="input" /></div>
          <div><label className="label">Follow-up schedule (days after previous email)</label><input name="followUpDays" defaultValue={s.followUpDays.join(", ")} className="input" /><p className="mt-1 text-xs text-muted">e.g. "3, 7, 14" sends up to three follow-ups. Each one is written fresh and never repeats earlier emails.</p></div>
        </div>
      </FormAction>

      <div className="card mt-6">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-medium text-white">Recent errors</h2><Link href="/activity?type=errors" className="text-sm text-accent">Full log →</Link></div>
        {errors.length === 0 ? <p className="text-sm text-muted">No errors.</p> : <ul className="space-y-1.5 text-sm">{errors.map((e) => <li key={e.id} className="text-red-300"><span className="mr-2 text-xs text-muted">{fmtDate(e.createdAt, true)}</span>{e.message}</li>)}</ul>}
      </div>
    </>
  );
}
