# ArrowVerse Sales Agent: setup guide

This guide takes you from zero to a live, working agent. You don't need to write code.
Allow about 60–90 minutes. Do the steps in order.

You will create five accounts. Keep a private note (not in email or chat) of every key you copy.

| # | Service | What it does | Cost |
|---|---|---|---|
| 1 | Railway | Hosts the dashboard, the 24/7 agent and the database | about $5/month to start |
| 2 | Anthropic (Claude) | Researches companies, scores leads, writes and reads emails | pay per use, roughly $0.50–1 per researched lead |
| 3 | Google Cloud | Lets the agent use your agency Gmail | free |
| 4 | Hunter.io | Finds public decision-maker emails and verifies them | free plan (50 credits) to test; Starter $49/month for 2,000 credits |
| 5 | NeverBounce (optional) | Stricter email verification | pay per check |

---

## Step 1. Put the app online (Railway)

1. Go to https://railway.com and sign up with your GitHub account (`arrowversein-ux`).
2. Click **New Project → Deploy from GitHub repo** and pick **Sales-**. Choose the `main` branch.
3. In the same project click **+ New → Database → PostgreSQL**.
4. Open your app service → **Variables** and add the variables from the table below. For `DATABASE_URL`, type `${{Postgres.DATABASE_URL}}` and Railway fills it in.
5. Open your app service → **Settings → Networking → Generate Domain**. Copy the address (for example `arrowverse-sales.up.railway.app`). Put `https://` + that address into `APP_URL`.
6. Open the **Postgres** service → **Backups** and turn on scheduled backups (if your plan shows the option).

| Variable | Value |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `APP_URL` | `https://your-domain.up.railway.app` |
| `SESSION_SECRET` | a long random string, see below |
| `ENCRYPTION_KEY` | exactly 64 characters of 0-9 and a-f, see below |
| `TZ` and `APP_TIMEZONE` | `Asia/Kolkata` |
| `ADMIN_EMAIL` | the email you'll log in with |
| `ADMIN_NAME` | your name |
| `ADMIN_PASSWORD` | a strong password, 10+ characters |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` |

To make the two random values: open https://www.random.org/strings/ and generate one string of 32 characters (letters and digits) for `SESSION_SECRET`. For `ENCRYPTION_KEY`, generate 64 characters using only `0123456789abcdef`. Never change `ENCRYPTION_KEY` after setup, or Gmail will need reconnecting.

Railway redeploys automatically. Open your domain and log in. After your first successful login, delete the `ADMIN_PASSWORD` variable.

## Step 2. Claude API key (Anthropic)

1. Go to https://console.anthropic.com and create an account (this is separate from claude.ai).
2. **Settings → Billing**: add a card and buy credits. Set a **monthly spend limit** you're comfortable with.
3. **Settings → API keys → Create key**. Copy it.
4. In Railway add `ANTHROPIC_API_KEY` = the key.
5. In the dashboard, open **Settings → Integrations → Claude AI → Test**. It must say "Working".

## Step 3. Connect your agency Gmail (Google Cloud)

First check: is your agency email a **Google Workspace** account (your own domain, like `name@arrowverse.in`, managed in admin.google.com)?
- **Yes (recommended):** choose **Internal** in step 4 below. No Google review is needed, and the connection doesn't expire.
- **No, it's @gmail.com:** choose **External** and keep the app in **Testing**. Google then disconnects it every 7 days and you'd click Reconnect weekly. For a permanent setup, use a Workspace mailbox.

1. Go to https://console.cloud.google.com, signed in as the agency Google account. Create a project called `ArrowVerse Sales Agent`.
2. **APIs & Services → Library**, search **Gmail API**, click **Enable**.
3. **APIs & Services → OAuth consent screen** (or "Google Auth Platform"): click **Get started**.
4. App name `ArrowVerse Sales Agent`, your email as support email. Audience: **Internal** (Workspace) or **External** (then add your Gmail address under **Test users**).
5. **Clients → Create client**: type **Web application**. Under **Authorized redirect URIs** add exactly:
   `https://YOUR-DOMAIN/api/integrations/google/callback` (your Railway address from Step 1).
6. Copy the **Client ID** and **Client secret**. In Railway add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
7. In the dashboard, **Settings → Integrations → Connect Gmail**. Sign in with the agency mailbox and allow access. Then click **Test**.

The agent asks for permission to read, send and label mail in that mailbox only. Tokens are stored encrypted.

## Step 4. Hunter.io (find and verify contacts)

1. Sign up at https://hunter.io with your agency email.
2. Go to **API** in your account (https://hunter.io/api-keys) and copy the key.
3. In Railway add `HUNTER_API_KEY`. Then **Settings → Integrations → Hunter.io → Test**.

Optional, NeverBounce: sign up at https://neverbounce.com, create an API app, copy the key, add `NEVERBOUNCE_API_KEY`. When present, it's used for final verification.

## Step 5. Tell the agent about ArrowVerse

In the dashboard, open **Settings → Sender identity & approved information** and fill in:
- Sender name and title (shown in every email).
- **Company postal address**. Required by anti-spam law in most countries; the agent won't send without it.
- Meeting booking link (Calendly, Google Calendar booking page, etc.).
- Alert email for important conversations.
- **Approved service descriptions**. The AI describes ArrowVerse only from this text.
- **Approved pricing**. Leave empty if you never want prices quoted by email.

## Step 6. Templates and first run

1. **Campaigns → New template**: create one "India – first email" and one "International – first email". Write the rules you want (tone, what to mention). Approve them.
2. **Agent controls**: start with a daily lead target of 5–10 and a daily email limit of 20. Leave **Allow automatic sending** off for the first weeks.
3. Click **Start agent** (top right).
4. Watch **Agent activity**. Within about an hour you'll see research results in **Leads**, and drafted emails in **Inbox → Needs approval**.
5. Read, edit and approve emails. When you're happy with the quality, create a **Campaign**, approve it, tick auto-send, and switch on **Allow automatic sending**.

## Good-to-know

- **Email reputation**: send from your Workspace domain, set up SPF, DKIM and DMARC for the domain (Google Admin → Apps → Gmail → Authenticate email), and keep daily volume modest. Raise limits gradually.
- **Opt-outs** are automatic: unsubscribe links, "unsubscribe / not interested" replies and bounces add the address to the do-not-contact list permanently.
- **Nothing is guessed**: leads show which facts are verified (with a source link), which are estimates and which are unavailable. Only addresses that pass verification are emailed.
- **LinkedIn**: the agent doesn't log in to or scrape LinkedIn. It records a LinkedIn profile link only if one appears in public search results or Hunter's data.
- **If something breaks**: the top bar shows "Worker offline" if the agent stops, and failures appear in **Settings → Integrations**, **Agent controls → Recent errors** and your alert email.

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
Production runs `npm run start:all` (migrations, then dashboard and worker together).
