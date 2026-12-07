# ArrowVerse Sales Agent: setup guide

This guide takes you from zero to a live, working agent. You don't need to write code.
Allow about 60–90 minutes. Do the steps in order.

You will set up these services. Keep a private note (not in email or chat) of every key you copy.

| # | Service | What it does | Cost |
|---|---|---|---|
| 1 | Hostinger (your Business plan) | Runs the dashboard and the agent | already paid |
| 2 | Supabase | The database | free plan |
| 3 | Anthropic (Claude) | Researches companies, scores leads, writes and reads emails | pay per use (the only part that can't be free) |
| 4 | Google Cloud | Lets the agent use arrowverse.in@gmail.com | free |
| 5 | Hunter.io | Finds public decision-maker emails and verifies them | free plan: 50 credits a month |
| 6 | NeverBounce (optional) | Stricter email verification | pay per check |

---

## Step 1a. Free database (Supabase)

1. Go to https://supabase.com, sign up, and click **New project**. Name it `arrowverse`, choose a strong database password (save it), and pick the region **Mumbai** (or the nearest one).
2. When it's ready, click **Connect** at the top. Open the **ORMs → Prisma** tab (or "Connection string").
3. Copy the two connection strings and put your database password in place of `[YOUR-PASSWORD]`:
   - **Transaction pooler** (port **6543**). Add `?pgbouncer=true&connection_limit=1` to the end. This is `DATABASE_URL`.
   - **Session pooler** (port **5432**). This is `DIRECT_URL`.

The free Supabase database pauses after a week with no activity. The agent uses it every few minutes, so it stays awake.

## Step 1b. Put the app online (Hostinger Business)

1. In hPanel, go to **Websites → Add website → Node.js web app** (Hostinger may call it "Deploy Node.js app").
2. Choose **Import from GitHub**, connect your GitHub account, and pick **arrowversein-ux/Sales-**, branch `main`.
3. Build settings:
   - Framework: **Next.js**
   - Node.js version: **22**
   - Build script: **build:hostinger**
   - Output directory: **.next** (leave as is)
4. **Environment variables**: add every variable from the table below.
5. Click **Deploy**. Hostinger gives you an address (or connect a domain such as `app.arrowverse.in`). Set `APP_URL` to that address with `https://`, then redeploy.

| Variable | Value |
|---|---|
| `DATABASE_URL` | Supabase transaction pooler string (port 6543, ends with `?pgbouncer=true&connection_limit=1`) |
| `DIRECT_URL` | Supabase session pooler string (port 5432) |
| `APP_URL` | `https://your-app-address` |
| `SESSION_SECRET` | a long random string, see below |
| `ENCRYPTION_KEY` | exactly 64 characters of 0-9 and a-f, see below |
| `CRON_SECRET` | another long random string (letters and digits only) |
| `TZ` and `APP_TIMEZONE` | `Asia/Kolkata` |
| `ADMIN_EMAIL` | the email you'll log in with |
| `ADMIN_NAME` | your name |
| `ADMIN_PASSWORD` | a strong password, 10+ characters |
| `ANTHROPIC_RESEARCH_MODEL` | optional. Default `claude-haiku-5-5` (low cost). Set `claude-opus-5-5` for the best research. |
| `ANTHROPIC_WRITING_MODEL` | optional. Default `claude-opus-5-5` (best emails). Set `claude-haiku-5-5` to spend the least. |
| `AI_TIMEOUT_MS` | `60000` |
| `AI_MAX_SEARCHES` | `4` |
| `CRON_BUDGET_MS` | `100000` |

To make the random values: open https://www.random.org/strings/ and generate a 32-character string (letters and digits) for `SESSION_SECRET`, and another for `CRON_SECRET`. For `ENCRYPTION_KEY`, generate 64 characters using only `0123456789abcdef`. Never change `ENCRYPTION_KEY` after setup, or Gmail will need reconnecting.

Open your app address and log in. After your first successful login, delete the `ADMIN_PASSWORD` variable and redeploy.

## Step 1c. Wake the agent every 5 minutes (cron)

Hostinger's Business plan stops programs that run all the time, so the agent works in short runs started by a timer.

1. In hPanel go to **Advanced → Cron Jobs**.
2. Choose **Custom** and enter this command (with your address and your `CRON_SECRET`):
   `curl -s "https://YOUR-APP-ADDRESS/api/cron/tick?key=YOUR_CRON_SECRET" > /dev/null`
3. Set it to run **every 5 minutes** and save.

If your plan doesn't allow custom cron commands, use the free https://cron-job.org instead: create a job with the same URL, every 5 minutes.

Each run checks the inbox, sends anything approved and due, and does one AI task (write an email, research a company, or search for new leads). With a run every 5 minutes, expect roughly 5–10 fully researched leads a day.

## Step 2. Claude API key (Anthropic)

By default the agent uses the low-cost Claude Haiku 5.5 to find and research leads (most of the AI cost) and Claude Opus 5.5 to write emails and replies (what prospects actually read). You can change either at any time with the two `ANTHROPIC_..._MODEL` variables from Step 1b, then redeploy.

1. Go to https://console.anthropic.com and create an account (this is separate from claude.ai).
2. **Settings → Billing**: add a card and buy a small amount of credit (for example $10 to start). Set a **monthly spend limit** so it can never cost more than you decide.
3. **Settings → API keys → Create key**. Copy it.
4. In Hostinger add the environment variable `ANTHROPIC_API_KEY` = the key, and redeploy.
5. In the dashboard, open **Settings → Integrations → Claude AI → Test**. It must say "Working".

## Step 3. Connect your agency Gmail (Google Cloud)

Your agency mailbox is **arrowverse.in@gmail.com**, a personal Gmail account. That works, with one limit: Google only allows a personal Gmail connection like this in "Testing" mode, and Testing connections expire after 7 days. When that happens, the dashboard and your alert email tell you, and you click **Settings → Integrations → Reconnect Gmail** (about 30 seconds). Emails that are waiting just stay queued until you reconnect; nothing is lost.

To remove the weekly reconnect later, move to **Google Workspace** with your own domain (for example `meet@arrowverse.in`). Then choose **Internal** in step 4 and the connection never expires. Workspace also makes your emails look more established and land in inboxes more reliably.

1. Go to https://console.cloud.google.com, signed in as the agency Google account. Create a project called `ArrowVerse Sales Agent`.
2. **APIs & Services → Library**, search **Gmail API**, click **Enable**.
3. **APIs & Services → OAuth consent screen** (or "Google Auth Platform"): click **Get started**.
4. App name `ArrowVerse Sales Agent`, `arrowverse.in@gmail.com` as support email. Audience: **External**. Leave the app in **Testing** (don't click Publish), then open **Audience → Test users → Add users** and add `arrowverse.in@gmail.com`.
5. **Clients → Create client**: type **Web application**. Under **Authorized redirect URIs** add exactly:
   `https://YOUR-APP-ADDRESS/api/integrations/google/callback` (your Hostinger address from Step 1b).
6. Copy the **Client ID** and **Client secret**. In Hostinger add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and redeploy.
7. In the dashboard, **Settings → Integrations → Connect Gmail**. Sign in as arrowverse.in@gmail.com. Google warns "Google hasn't verified this app". That's expected for your own private app: click **Continue**, tick all the boxes, and allow. Then click **Test**.

The agent asks for permission to read, send and label mail in that mailbox only. Tokens are stored encrypted.

## Step 4. Hunter.io (find and verify contacts)

1. Sign up at https://hunter.io with your agency email.
2. Go to **API** in your account (https://hunter.io/api-keys) and copy the key.
3. In Hostinger add `HUNTER_API_KEY` and redeploy. Then **Settings → Integrations → Hunter.io → Test**.

Optional, NeverBounce: sign up at https://neverbounce.com, create an API app, copy the key, add `NEVERBOUNCE_API_KEY`. When present, it's used for final verification.

## Step 5. Tell the agent about ArrowVerse

In the dashboard, open **Settings → Sender identity & approved information** and fill in:
- Sender name and title (shown in every email).
- **Company postal address**. Required by anti-spam law in most countries; the agent won't send without it.
- Meeting booking link (Calendly, Google Calendar booking page, etc.).
- Alert email for important conversations.
- Your WhatsApp number, so every email carries a "Chat on WhatsApp" link.
- **Approved service descriptions**. The AI describes ArrowVerse only from this text.
- **Approved pricing**. Leave empty if you never want prices quoted by email.

## Step 6. Templates and first run

1. **Campaigns → New template**: create one "India – first email" and one "International – first email". Write the rules you want (tone, what to mention). Approve them.
2. **Agent controls**: start with a daily lead target of 5–10 and a daily email limit of 20. Choose where to look for leads (open web, LinkedIn, Reddit, Facebook, Instagram) and whether to find Upwork jobs. Leave **Allow automatic sending** off for the first weeks.
3. Click **Start agent** (top right).
4. Watch **Agent activity**. Within about an hour you'll see research results in **Leads**, and drafted emails in **Inbox → Needs approval**.
5. Read, edit and approve emails. When you're happy with the quality, create a **Campaign**, approve it, tick auto-send, and switch on **Allow automatic sending**.

## Good-to-know

- **Email reputation**: from a personal @gmail.com address, keep cold emails to about 20–30 a day and raise slowly. Personal Gmail has a daily sending cap and can suspend accounts that look like bulk mail. If you move to Workspace on your own domain, also set up SPF, DKIM and DMARC (Google Admin → Apps → Gmail → Authenticate email).
- **Opt-outs** are automatic: unsubscribe links, "unsubscribe / not interested" replies and bounces add the address to the do-not-contact list permanently.
- **Nothing is guessed**: leads show which facts are verified (with a source link), which are estimates and which are unavailable. Only addresses that pass verification are emailed.
- **LinkedIn, Facebook, Instagram, Reddit**: the agent reads only what appears in public web search. It never logs in to or scrapes these apps (that gets accounts banned), and it contacts businesses at their official email address.
- **Upwork**: matching jobs appear under **Opportunities** for you to open and bid on. The agent never contacts Upwork clients, because Upwork suspends accounts that take clients off the platform.
- **WhatsApp**: the agent doesn't send cold WhatsApp messages. WhatsApp bans numbers for that, and Indian anti-spam rules apply. Prospects can message you through the WhatsApp link in every email.
- **If something breaks**: the top bar shows "Worker offline" if no run has happened for 11 minutes (check the cron job), and failures appear in **Settings → Integrations**, **Agent controls → Recent errors** and your alert email.

## For a developer

```bash
cp .env.example .env      # fill in values
npm install
npx prisma migrate dev
npm run setup:admin -- you@example.com "Your Name" "a-strong-password"
npm run dev               # dashboard on http://localhost:3000
npm run worker            # the 24/7 agent, in a second terminal
npm test                  # logic tests (needs DATABASE_URL)
```
Hosting options:
- **Hostinger web hosting / any host without long-running processes**: build script `build:hostinger`, plus a cron job calling `/api/cron/tick?key=CRON_SECRET` every 5 minutes.
- **VPS or Railway**: set `DIRECT_URL` (same as `DATABASE_URL` outside Supabase), `npm run build`, then `npm run start:all` (migrations, then dashboard and the 24/7 worker together). `railway.json` is included.
