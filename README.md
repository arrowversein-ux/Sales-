# ArrowVerse AI Sales Agent

A 24/7 AI sales department for ArrowVerse: it finds businesses that show real buying signals, researches and scores them, finds and verifies decision-maker emails, writes personalised outreach, manages the Gmail inbox, follows up, and reports everything in one dashboard.

**Start here: [SETUP.md](SETUP.md)** (step-by-step, no coding needed).

## How it works

| Part | Where |
|---|---|
| Dashboard (Next.js) | `app/`, `components/` |
| 24/7 worker (runs even when the dashboard is closed) | `worker/index.ts` |
| Lead discovery (Claude + live web search, every lead has a source URL) | `lib/agent/discovery.ts` |
| Research, scoring 0–100, verified-vs-estimated facts | `lib/agent/qualify.ts`, `lib/ai.ts` |
| Contact discovery and verification (Hunter.io, optional NeverBounce) | `lib/contacts.ts` |
| Personalised email writing, India vs international styles | `lib/agent/outreach.ts`, `lib/agent/followups.ts` |
| Sending with limits, opt-out footer, duplicate protection | `lib/agent/sender.ts` |
| Inbox monitoring, classification, replies, opt-outs, bounces | `lib/agent/inbox.ts` |
| Database schema (PostgreSQL) | `prisma/schema.prisma` |

## Safety rules built in

- Every outbound email waits for approval unless a campaign *and* its templates are approved for auto-send *and* the global switch is on.
- Daily and hourly sending caps; one cold email per minute at most.
- Unsubscribe link + one-click List-Unsubscribe header + postal address on every cold email; no sending until sender identity and address are set.
- Permanent do-not-contact list fed by unsubscribes, "not interested" replies and bounces.
- Only verified addresses are emailed; facts are labelled verified / estimate / unavailable with sources.
- Negotiations, discounts, contracts and unusual requests are always drafted for your approval, never auto-sent.
- API keys live only in server environment variables; Gmail tokens are AES-256-GCM encrypted at rest.
- Login rate limiting, audit log of every action, privacy erase, CSV export.
