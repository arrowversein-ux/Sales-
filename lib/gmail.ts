import { google, type gmail_v1 } from "googleapis";
import { prisma } from "./db";
import { decryptJson, encryptJson } from "./crypto";

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/userinfo.email",
  "openid",
];

export const googleConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const redirectUri = () => `${process.env.APP_URL?.replace(/\/$/, "")}/api/integrations/google/callback`;

function oauth() {
  if (!googleConfigured()) throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set");
  return new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, redirectUri());
}

export function googleAuthUrl(state: string) {
  return oauth().generateAuthUrl({ access_type: "offline", prompt: "consent", scope: GOOGLE_SCOPES, state, include_granted_scopes: true });
}

type StoredTokens = { refresh_token: string; access_token?: string | null; expiry_date?: number | null };

export async function completeGoogleAuth(code: string) {
  const client = oauth();
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) throw new Error("Google did not return a refresh token. Remove the app's access at myaccount.google.com/permissions and connect again.");
  client.setCredentials(tokens);
  const profile = await google.gmail({ version: "v1", auth: client }).users.getProfile({ userId: "me" });
  const email = profile.data.emailAddress ?? "";
  await prisma.integration.upsert({
    where: { provider: "GOOGLE" },
    create: { provider: "GOOGLE", status: "CONNECTED", accountEmail: email, secretEnc: encryptJson(tokens), lastCheckedAt: new Date() },
    update: { status: "CONNECTED", accountEmail: email, secretEnc: encryptJson(tokens), lastError: null, lastCheckedAt: new Date(), cursor: null },
  });
  return email;
}

export async function gmailClient(): Promise<{ gmail: gmail_v1.Gmail; email: string }> {
  const row = await prisma.integration.findUnique({ where: { provider: "GOOGLE" } });
  if (!row?.secretEnc || !row.accountEmail) throw new Error("Gmail is not connected");
  const tokens = decryptJson<StoredTokens>(row.secretEnc);
  const client = oauth();
  client.setCredentials(tokens);
  client.on("tokens", async (t) => {
    const merged = { ...tokens, ...t, refresh_token: t.refresh_token ?? tokens.refresh_token };
    await prisma.integration.update({ where: { provider: "GOOGLE" }, data: { secretEnc: encryptJson(merged) } });
  });
  return { gmail: google.gmail({ version: "v1", auth: client }), email: row.accountEmail };
}

function encodeHeader(v: string) {
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`;
}

export function buildMime(o: {
  from: string; fromName?: string; to: string; subject: string; text: string;
  inReplyTo?: string | null; references?: string | null; listUnsubscribe?: string | null; messageId: string;
}) {
  const headers = [
    `From: ${o.fromName ? `${encodeHeader(o.fromName)} <${o.from}>` : o.from}`,
    `To: ${o.to}`,
    `Subject: ${encodeHeader(o.subject)}`,
    `Message-ID: ${o.messageId}`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
  ];
  if (o.inReplyTo) headers.push(`In-Reply-To: ${o.inReplyTo}`);
  if (o.references || o.inReplyTo) headers.push(`References: ${o.references ?? o.inReplyTo}`);
  if (o.listUnsubscribe) {
    headers.push(`List-Unsubscribe: <${o.listUnsubscribe}>`);
    headers.push("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
  }
  const body = Buffer.from(o.text.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
  return Buffer.from(headers.join("\r\n") + "\r\n\r\n" + body).toString("base64url");
}

export async function sendGmail(o: {
  to: string; subject: string; text: string; fromName?: string;
  threadId?: string | null; inReplyTo?: string | null; references?: string | null; listUnsubscribe?: string | null;
}) {
  const { gmail, email } = await gmailClient();
  const messageId = `<${crypto.randomUUID()}@${email.split("@")[1]}>`;
  const raw = buildMime({ ...o, from: email, messageId });
  const res = await gmail.users.messages.send({ userId: "me", requestBody: { raw, threadId: o.threadId ?? undefined } });
  return { gmailMessageId: res.data.id!, gmailThreadId: res.data.threadId!, rfcMessageId: messageId, from: email };
}

export type ParsedMail = {
  id: string; threadId: string; from: string; fromEmail: string; to: string; subject: string;
  date: Date; text: string; messageId: string | null; inReplyTo: string | null; references: string | null;
  labelIds: string[]; autoSubmitted: boolean;
};

function decode(data?: string | null) {
  return data ? Buffer.from(data, "base64url").toString("utf8") : "";
}

function extractText(part?: gmail_v1.Schema$MessagePart): { plain: string; html: string } {
  if (!part) return { plain: "", html: "" };
  let plain = "", html = "";
  if (part.mimeType === "text/plain") plain += decode(part.body?.data);
  else if (part.mimeType === "text/html") html += decode(part.body?.data);
  for (const p of part.parts ?? []) {
    const r = extractText(p);
    plain += r.plain;
    html += r.html;
  }
  return { plain, html };
}

export function htmlToText(html: string) {
  return html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Remove quoted history ("On ... wrote:") so the AI and the inbox see only the new text. */
export function stripQuoted(text: string) {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  for (const l of lines) {
    if (/^On .+wrote:\s*$/.test(l) || /^-{2,}\s*Original Message/i.test(l) || /^From: .+/.test(l) && out.length > 2) break;
    if (l.startsWith(">")) continue;
    out.push(l);
  }
  return out.join("\n").trim();
}

export async function getMail(id: string): Promise<ParsedMail> {
  const { gmail } = await gmailClient();
  const { data } = await gmail.users.messages.get({ userId: "me", id, format: "full" });
  const h = (n: string) => data.payload?.headers?.find((x) => x.name?.toLowerCase() === n.toLowerCase())?.value ?? null;
  const from = h("From") ?? "";
  const fromEmail = (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
  const { plain, html } = extractText(data.payload);
  return {
    id: data.id!, threadId: data.threadId!, from, fromEmail, to: h("To") ?? "", subject: h("Subject") ?? "(no subject)",
    date: new Date(Number(data.internalDate ?? Date.now())), text: plain || htmlToText(html),
    messageId: h("Message-ID") ?? h("Message-Id"), inReplyTo: h("In-Reply-To"), references: h("References"),
    labelIds: data.labelIds ?? [],
    autoSubmitted: !!h("Auto-Submitted") && h("Auto-Submitted") !== "no",
  };
}

/** IDs of inbox messages received after `since` (Gmail's `after:` has second precision). */
export async function listInboxSince(since: Date): Promise<string[]> {
  const { gmail } = await gmailClient();
  const ids: string[] = [];
  let pageToken: string | undefined;
  const q = `in:inbox after:${Math.floor(since.getTime() / 1000)}`;
  do {
    const res = await gmail.users.messages.list({ userId: "me", q, maxResults: 100, pageToken });
    for (const m of res.data.messages ?? []) if (m.id) ids.push(m.id);
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken && ids.length < 500);
  return ids.reverse();
}

export async function gmailProfile() {
  const { gmail } = await gmailClient();
  return (await gmail.users.getProfile({ userId: "me" })).data;
}
