import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaContentBlock, BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import { INBOUND_CATEGORIES, SERVICES } from "./stages";

const MODEL = () => process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
const BETAS = ["server-side-fallback-2026-07-01"];

let _client: Anthropic | null = null;
export function aiConfigured() {
  return !!process.env.ANTHROPIC_API_KEY;
}
function client() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  _client ??= new Anthropic({ maxRetries: 3, timeout: 15 * 60 * 1000 });
  return _client;
}

const GROUND_RULES = `You work for ArrowVerse, a performance marketing agency (Meta Ads, Google Ads, social media management, branding, content creation, product photography, video shoots, influencer marketing, creative design, full digital marketing). Minimum engagement is INR 30,000 per month (about USD 360 / GBP 285 / AED 1,300).

Absolute rules:
- Never invent facts, people, email addresses, phone numbers, budgets, results, case studies or buying intent.
- Every factual claim about a company must come from a source you actually read in this session. Record that source URL.
- If something is not supported by a source, say "unavailable". If you infer something, label it as an estimate and say what it's based on.
- Only use legitimate public sources (company websites, public job postings, business directories, news, public forums and communities, public social pages). Do not attempt to access LinkedIn pages behind a login, and do not scrape sites against their terms. A LinkedIn URL may be recorded only if it appeared in a public search result.`;

/** Runs a research turn with web search + fetch, handling pause_turn. Returns final text plus every URL seen. */
async function research(system: string, prompt: string, maxSearches = 8) {
  const messages: BetaMessageParam[] = [{ role: "user", content: prompt }];
  const urls = new Set<string>();
  let text = "";
  for (let i = 0; i < 4; i++) {
    const msg = await client()
      .beta.messages.stream({
        model: MODEL(),
        max_tokens: 32000,
        betas: BETAS,
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: "high" },
        system,
        tools: [
          { type: "web_search_20260318", name: "web_search", max_uses: maxSearches },
          { type: "web_fetch_20260318", name: "web_fetch", max_uses: maxSearches },
        ],
        messages,
      })
      .finalMessage();
    collectUrls(msg.content, urls);
    text += msg.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
    if (msg.stop_reason === "refusal") throw new Error("The AI declined this research request.");
    if (msg.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: msg.content as never });
  }
  return { text, urls: [...urls] };
}

function collectUrls(blocks: BetaContentBlock[], urls: Set<string>) {
  for (const b of blocks as unknown as Record<string, unknown>[]) {
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content as { url?: string }[]) if (r.url) urls.add(r.url);
    }
    if (b.type === "web_fetch_tool_result") {
      const c = b.content as { url?: string } | undefined;
      if (c?.url) urls.add(c.url);
    }
    if (b.type === "text" && Array.isArray(b.citations)) {
      for (const c of b.citations as { url?: string }[]) if (c.url) urls.add(c.url);
    }
  }
}

async function structured<T extends z.ZodType>(schema: T, system: string, prompt: string, effort: "low" | "medium" | "high" = "medium"): Promise<z.infer<T>> {
  const res = await client().beta.messages.parse({
    model: MODEL(),
    max_tokens: 16000,
    betas: BETAS,
    fallbacks: "default",
    thinking: { type: "adaptive" },
    system,
    messages: [{ role: "user", content: prompt }],
    output_config: { effort, format: betaZodOutputFormat(schema) },
  });
  if (res.stop_reason === "refusal") throw new Error("The AI declined this request.");
  if (!res.parsed_output) throw new Error("The AI returned output that did not match the expected format.");
  return schema.parse(res.parsed_output);
}

// ---------------------------------------------------------------- Discovery

export const CandidateSchema = z.object({
  companies: z.array(
    z.object({
      companyName: z.string(),
      website: z.string().describe("Official website URL. Empty string if not found."),
      country: z.string(),
      industry: z.string(),
      intentSignal: z.string().describe("The concrete buying-intent or need signal, quoted or closely paraphrased from the source."),
      sourceUrl: z.string().describe("URL of the page that shows the signal. Must be a URL you actually read."),
      sourceType: z.enum(["job_posting", "agency_request", "expansion_news", "funding_news", "weak_marketing", "directory", "community_post", "other"]),
    }),
  ),
});
export type Candidate = z.infer<typeof CandidateSchema>["companies"][number];

export async function discoverCandidates(opts: { countries: string[]; industries: string[]; count: number; excludeDomains: string[] }) {
  const prompt = `Find up to ${opts.count} real businesses that show a current, concrete signal that they need (or are about to need) outside marketing help.

Target countries: ${opts.countries.join(", ")}
Target industries: ${opts.industries.join(", ")}

Strong signals, in order of preference:
1. Public posts or tenders asking for a digital marketing / ads / social media / branding agency.
2. Public job postings for performance marketing, Meta/Google Ads, social media or brand roles (shows budget and need).
3. Recent expansion, new locations, product launches, or funding announced in news or press releases.
4. Established businesses (clear revenue signals: multiple locations, sizeable team, national distribution) with visibly weak digital marketing.

Ignore: students, freelancers, tiny or hobby businesses, agencies (our competitors), businesses unlikely to afford INR 30,000+/month, and these domains we already have: ${opts.excludeDomains.slice(0, 300).join(", ") || "(none)"}.

Search the web now. For each company, open the source page to confirm the signal is real and recent (within roughly the last 6 months where dates are visible). Then list each company with: name, official website, country, industry, the exact signal, and the source URL. Quality matters far more than quantity: return fewer companies rather than weak or unverified ones.`;
  const r = await research(GROUND_RULES, prompt, 10);
  const parsed = await structured(
    CandidateSchema,
    GROUND_RULES,
    `Extract the companies from this research into the schema. Only include companies whose sourceUrl appears in the list of URLs actually visited. Drop any company without a verifiable source.

URLs actually visited:
${r.urls.join("\n")}

Research notes:
${r.text}`,
    "low",
  );
  const seen = new Set(r.urls.map((u) => u.replace(/\/$/, "")));
  return parsed.companies.filter((c) => c.sourceUrl && seen.has(c.sourceUrl.replace(/\/$/, "")));
}

// ---------------------------------------------------------------- Qualification

const Fact = z.object({
  value: z.string().describe('The value, or "unavailable"'),
  status: z.enum(["verified", "estimated", "unavailable"]),
  source: z.string().describe("Source URL for verified values, or the basis for an estimate. Empty if unavailable."),
});

export const QualificationSchema = z.object({
  isRealBusiness: z.boolean(),
  isCompetitorAgency: z.boolean(),
  website: Fact,
  industry: Fact,
  country: Fact,
  city: Fact,
  businessSize: Fact.describe("Employees / locations / revenue indicators"),
  maturity: Fact.describe("Years operating, stage"),
  description: z.string(),
  currentMarketing: Fact.describe("What they visibly do today: ads, social, content, SEO"),
  marketingGaps: z.string().describe("Specific, observable gaps or opportunities"),
  servicesNeeded: z.array(z.enum(SERVICES)),
  whyArrowVerse: z.string(),
  budgetEstimate: Fact.describe("Ability to pay for marketing services monthly, in the local currency, as an estimate with its basis"),
  decisionMakers: z.array(
    z.object({
      name: z.string(),
      title: z.string(),
      source: z.string().describe("URL where this person and their role were found"),
      linkedinUrl: z.string().describe("Only if it appeared in a public search result; otherwise empty"),
    }),
  ),
  scores: z.object({
    budgetCapacity: z.number().int().min(0).max(30).describe("Realistic ability to pay INR 30k+/month"),
    buyingIntent: z.number().int().min(0).max(25),
    serviceFit: z.number().int().min(0).max(20),
    marketingGap: z.number().int().min(0).max(15),
  }),
  scoreReasoning: z.string(),
  disqualifyReason: z.string().describe("Empty if not disqualified"),
});
export type Qualification = z.infer<typeof QualificationSchema>;

export async function qualifyCompany(lead: { companyName: string; website?: string | null; country?: string | null; intentSignal?: string | null; sourceUrl?: string | null }) {
  const r = await research(
    GROUND_RULES,
    `Research this company as a prospective ArrowVerse client.

Company: ${lead.companyName}
Website: ${lead.website || "unknown"}
Country: ${lead.country || "unknown"}
Discovery signal: ${lead.intentSignal || "none"} (source: ${lead.sourceUrl || "none"})

Visit their website (home, about, team/leadership, contact pages) and search for: company size and age, locations, leadership (founder / CEO / CMO / marketing head and where they're named), current ads and social activity, and anything indicating marketing budget. Note the URL for every fact.`,
    8,
  );
  return structured(
    QualificationSchema,
    GROUND_RULES,
    `Turn this research into a qualification record. Use status "verified" only for facts with a source URL from the visited list. Use "unavailable" when the research doesn't support a value. Do not list decision makers who are not named on a visited page.

Scoring guide: budgetCapacity 25-30 = clearly established, multi-location or well-funded; 0-10 = small or unclear. buyingIntent 20-25 = explicitly seeking an agency or hiring marketing roles now. Be conservative.

URLs actually visited:
${r.urls.join("\n")}

Research notes:
${r.text}`,
    "medium",
  );
}

// ---------------------------------------------------------------- Email writing

export const DraftSchema = z.object({
  subject: z.string(),
  body: z.string().describe("Plain-text email body without signature or footer"),
  reasoning: z.string().describe("One or two sentences on which researched facts were used and why"),
});

export async function writeOutreach(input: {
  kind: "INITIAL" | "FOLLOW_UP";
  region: "INDIA" | "INTERNATIONAL";
  step?: number;
  lead: Record<string, unknown>;
  contactName?: string | null;
  contactTitle?: string | null;
  templateGuidance: string;
  templateExample?: string | null;
  servicesInfo: string;
  senderName: string;
  senderTitle: string;
  bookingLink: string;
  previousEmails: { subject: string; body: string; date: string }[];
}) {
  const regional =
    input.region === "INDIA"
      ? "Indian market: warm, respectful and direct. Rupee context is fine. Mention that ArrowVerse is India-based and can visit or shoot on location where relevant. Keep it under 150 words."
      : "International market: concise, value-first and low-pressure. Mention remote collaboration and time-zone-friendly reporting. No rupee figures. Keep it under 130 words.";
  return structured(
    DraftSchema,
    `${GROUND_RULES}

You write cold sales emails as ${input.senderName}${input.senderTitle ? `, ${input.senderTitle}` : ""} at ArrowVerse. ${regional}

Rules for every email:
- It must reference specific researched facts about this business, so it could not be sent to anyone else.
- Never claim results, client names, case studies, guarantees, awards or statistics. Never state prices.
- Only describe services using the approved service information below.
- One clear call to action: a short call${input.bookingLink ? ` booked at ${input.bookingLink}` : ""}.
- No signature, no unsubscribe line, no address: those are added automatically.
- Plain text, no markdown, no emojis, no fake urgency.

Approved service information:
${input.servicesInfo}

Approved template guidance (follow it):
${input.templateGuidance}
${input.templateExample ? `\nApproved example (for tone only, never copy):\n${input.templateExample}` : ""}`,
    `Write ${input.kind === "INITIAL" ? "the first outreach email" : `follow-up number ${input.step} (the prospect has not replied)`}.
Recipient: ${input.contactName || "unknown name (use a neutral greeting such as 'Hi there' or the team name)"}${input.contactTitle ? `, ${input.contactTitle}` : ""}

Researched lead record (only use fields marked verified, or clearly framed estimates):
${JSON.stringify(input.lead, null, 2)}

${input.previousEmails.length ? `Emails already sent to this prospect (do not repeat their angle, phrasing or subject):\n${input.previousEmails.map((e) => `--- ${e.date}\nSubject: ${e.subject}\n${e.body}`).join("\n")}` : ""}
${input.kind === "FOLLOW_UP" ? "A follow-up should be shorter than the original, add one new useful angle or observation, and offer an easy way to say no." : ""}`,
    "medium",
  );
}

// ---------------------------------------------------------------- Inbox

export const InboundSchema = z.object({
  category: z.enum(INBOUND_CATEGORIES),
  sentiment: z.enum(["positive", "neutral", "negative"]),
  summary: z.string().describe("One-sentence summary of what the sender wants"),
  requirements: z.string().describe("Client requirements mentioned, or empty"),
  isSeriousProspect: z.boolean(),
  needsHuman: z.boolean().describe("True for negotiation, discounts, contracts, custom pricing, complaints, legal, unusual requests, or anything not answerable from approved info"),
  needsHumanReason: z.string(),
  suggestedStage: z.enum(["NONE", "REPLIED", "INTERESTED", "MEETING_SCHEDULED", "NEGOTIATION", "LOST"]),
  shouldReply: z.boolean().describe("False for out-of-office, bounces, unsubscribes, spam, or messages needing no reply"),
  replyBody: z.string().describe("Suggested plain-text reply without signature. Empty if shouldReply is false."),
});
export type InboundAnalysis = z.infer<typeof InboundSchema>;

export async function analyzeInbound(input: {
  from: string;
  subject: string;
  body: string;
  thread: { direction: string; date: string; body: string }[];
  lead?: Record<string, unknown> | null;
  servicesInfo: string;
  pricingInfo: string;
  senderName: string;
  bookingLink: string;
}) {
  return structured(
    InboundSchema,
    `${GROUND_RULES}

You manage the sales inbox for ArrowVerse on behalf of ${input.senderName}. Classify each incoming email and draft a professional reply.

- Answer service questions only from the approved service information.
- Quote prices only if they appear in the approved pricing information, and exactly as written. Otherwise say pricing depends on scope and offer a call, and set needsHuman = true.
- Never promise results, timelines, discounts, contract terms or deliverables that aren't in the approved info. Anything like that means needsHuman = true.
- If the sender asks to stop, unsubscribe, or says not interested: category unsubscribe / not_interested, no sales reply.
- For interest or meeting requests, offer the booking link${input.bookingLink ? ` (${input.bookingLink})` : ""}.

Approved service information:
${input.servicesInfo || "(none provided: treat all service questions as needsHuman)"}

Approved pricing information:
${input.pricingInfo || "(none provided: never quote prices)"}`,
    `From: ${input.from}
Subject: ${input.subject}

${input.body.slice(0, 12000)}

Earlier messages in this conversation (oldest first):
${input.thread.map((m) => `[${m.direction} ${m.date}] ${m.body.slice(0, 2000)}`).join("\n---\n") || "(none)"}

Known lead record:
${input.lead ? JSON.stringify(input.lead).slice(0, 4000) : "(not a known lead)"}`,
    "medium",
  );
}

/** Cheap connectivity test used by the Integrations page. */
export async function pingClaude() {
  const res = await client().messages.create({
    model: MODEL(),
    max_tokens: 64,
    output_config: { effort: "low" },
    messages: [{ role: "user", content: "Reply with the single word OK." }],
  });
  return res.content.some((b) => b.type === "text");
}
