import type { EmailVerdict } from "@prisma/client";
import { isFreeMail, isValidEmailSyntax } from "./domain";

const HUNTER = "https://api.hunter.io/v2";
export const hunterConfigured = () => !!process.env.HUNTER_API_KEY;
export const neverbounceConfigured = () => !!process.env.NEVERBOUNCE_API_KEY;

async function hunterGet(path: string, params: Record<string, string>, attempt = 0): Promise<{ status: number; body: any }> {
  const key = process.env.HUNTER_API_KEY;
  if (!key) throw new Error("HUNTER_API_KEY is not set");
  const res = await fetch(`${HUNTER}/${path}?${new URLSearchParams(params)}`, {
    headers: { "X-API-KEY": key },
    signal: AbortSignal.timeout(60_000),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 3) {
    await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
    return hunterGet(path, params, attempt + 1);
  }
  const body = await res.json().catch(() => ({}));
  if (res.status >= 400) {
    const msg = body?.errors?.[0]?.details ?? body?.errors?.[0]?.id ?? res.statusText;
    throw new Error(`Hunter ${path} ${res.status}: ${msg}`);
  }
  return { status: res.status, body };
}

export async function hunterAccount() {
  const { body } = await hunterGet("account", {});
  return body.data as { email: string; plan_name?: string; requests?: unknown };
}

export type FoundContact = {
  name: string | null;
  title: string | null;
  email: string;
  confidence: number | null;
  sourceUrl: string | null;
  linkedinUrl: string | null;
  seniority: string | null;
};

/** Public, sourced email addresses Hunter has found for decision makers at a domain. */
export async function findDecisionMakers(domain: string): Promise<FoundContact[]> {
  const { body } = await hunterGet("domain-search", {
    domain,
    type: "personal",
    seniority: "senior,executive",
    limit: "10",
  });
  const emails: any[] = body?.data?.emails ?? [];
  const ranked = emails
    .filter((e) => e.value && isValidEmailSyntax(e.value) && !isFreeMail(e.value))
    .map((e) => ({
      name: [e.first_name, e.last_name].filter(Boolean).join(" ") || null,
      title: e.position ?? null,
      email: String(e.value).toLowerCase(),
      confidence: typeof e.confidence === "number" ? e.confidence : null,
      sourceUrl: e.sources?.[0]?.uri ?? null,
      linkedinUrl: e.linkedin ?? null,
      seniority: e.seniority ?? null,
      _rank: rank(e.position, e.department, e.seniority),
    }))
    .sort((a, b) => b._rank - a._rank || (b.confidence ?? 0) - (a.confidence ?? 0));
  return ranked.map(({ _rank, ...c }) => c);
}

function rank(position?: string, department?: string, seniority?: string) {
  const p = `${position ?? ""}`.toLowerCase();
  let r = 0;
  if (/founder|owner|ceo|managing director|\bmd\b|president|proprietor/.test(p)) r += 50;
  if (/cmo|chief marketing|head of marketing|marketing director|vp marketing|growth|brand/.test(p)) r += 45;
  if (/director|head|chief|partner|gm|general manager/.test(p)) r += 20;
  if (department === "marketing" || department === "executive") r += 10;
  if (seniority === "executive") r += 10;
  return r;
}

/** Hunter's finder: only used for a decision maker who is named on a public page we already recorded. */
export async function findEmailFor(domain: string, fullName: string): Promise<FoundContact | null> {
  const { body } = await hunterGet("email-finder", { domain, full_name: fullName });
  const d = body?.data;
  if (!d?.email || !isValidEmailSyntax(d.email) || isFreeMail(d.email)) return null;
  return {
    name: fullName,
    title: d.position ?? null,
    email: String(d.email).toLowerCase(),
    confidence: d.score ?? null,
    sourceUrl: d.sources?.[0]?.uri ?? null,
    linkedinUrl: d.linkedin_url ?? null,
    seniority: null,
  };
}

export type Verification = { verdict: EmailVerdict; provider: string; detail: string };

async function verifyWithHunter(email: string): Promise<Verification> {
  for (let i = 0; i < 4; i++) {
    const { status, body } = await hunterGet("email-verifier", { email });
    if (status === 202) {
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    const s: string = body?.data?.status ?? "unknown";
    const verdict: EmailVerdict =
      s === "valid" ? "VALID" : s === "invalid" || s === "disposable" ? "INVALID" : s === "accept_all" || s === "webmail" ? "RISKY" : "UNKNOWN";
    return { verdict, provider: "hunter", detail: `status=${s} score=${body?.data?.score ?? "?"}` };
  }
  return { verdict: "UNKNOWN", provider: "hunter", detail: "verification timed out" };
}

async function verifyWithNeverBounce(email: string): Promise<Verification> {
  const res = await fetch(
    `https://api.neverbounce.com/v4.2/single/check?${new URLSearchParams({ key: process.env.NEVERBOUNCE_API_KEY!, email, timeout: "20" })}`,
    { signal: AbortSignal.timeout(60_000) },
  );
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok || body.status !== "success") throw new Error(`NeverBounce error: ${body.message ?? body.status ?? res.status}`);
  const r: string = body.result;
  const verdict: EmailVerdict = r === "valid" ? "VALID" : r === "invalid" || r === "disposable" ? "INVALID" : r === "catchall" ? "RISKY" : "UNKNOWN";
  return { verdict, provider: "neverbounce", detail: `result=${r}` };
}

/** NeverBounce first if configured (dedicated verifier), otherwise Hunter. Only VALID addresses are emailed. */
export async function verifyEmail(email: string): Promise<Verification> {
  if (!isValidEmailSyntax(email)) return { verdict: "INVALID", provider: "syntax", detail: "bad syntax" };
  if (neverbounceConfigured()) return verifyWithNeverBounce(email);
  return verifyWithHunter(email);
}
