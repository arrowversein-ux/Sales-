import FormAction from "@/components/FormAction";
import { addLeadManually } from "@/lib/actions";
import { PageHeader } from "@/components/ui";

export default function NewLeadPage() {
  return (
    <>
      <PageHeader title="Add a lead" sub="For prospects you found yourself, such as referrals or events." />
      <FormAction action={addLeadManually} submitLabel="Add lead" className="card max-w-2xl space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label">Company name *</label><input name="companyName" required className="input" /></div>
          <div><label className="label">Website</label><input name="website" placeholder="example.com" className="input" /></div>
          <div><label className="label">Country</label><input name="country" className="input" /></div>
          <div><label className="label">Industry</label><input name="industry" className="input" /></div>
          <div><label className="label">Contact name</label><input name="contactName" className="input" /></div>
          <div><label className="label">Contact title</label><input name="contactTitle" className="input" /></div>
          <div className="sm:col-span-2"><label className="label">Contact email</label><input name="email" type="email" className="input" /><p className="mt-1 text-xs text-muted">It will be marked "not checked" until you verify it on the lead page.</p></div>
          <div className="sm:col-span-2"><label className="label">Where did this lead come from?</label><input name="source" placeholder="e.g. Referral from Rahul" className="input" /></div>
          <div className="sm:col-span-2"><label className="label">Notes</label><textarea name="notes" rows={3} className="input" /></div>
        </div>
        <label className="flex items-center gap-2 text-sm text-soft"><input type="checkbox" name="research" defaultChecked className="accent-[#8b7cf6]" /> Let the agent research and score this company</label>
      </FormAction>
    </>
  );
}
