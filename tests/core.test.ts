/**
 * Logic tests that need only the database (no paid APIs).
 *   DATABASE_URL=... npm test
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { normalizeDomain, regionFor, isFreeMail } from "../lib/domain";
import { unsubscribeToken, readUnsubscribeToken, encryptJson, decryptJson, signState, verifyState } from "../lib/crypto";
import { buildMime, stripQuoted, htmlToText } from "../lib/gmail";
import { prisma } from "../lib/db";
import { changeStage, isSuppressed, suppress } from "../lib/agent/common";
import { sendMessage, composeBody } from "../lib/agent/sender";
import { canAutoSend } from "../lib/agent/outreach";
import { getSettings } from "../lib/settings";

process.env.SESSION_SECRET ||= "test-secret-test-secret-test-secret";
process.env.ENCRYPTION_KEY ||= "0".repeat(64);
process.env.APP_URL ||= "https://app.example.com";

const tag = `t${Date.now()}`;
after(async () => {
  await prisma.lead.deleteMany({ where: { companyName: { startsWith: tag } } });
  await prisma.suppression.deleteMany({ where: { email: { contains: tag } } });
  await prisma.emailMessage.deleteMany({ where: { OR: [{ toEmail: { contains: tag } }, { leadId: null, toEmail: "d@dup.com" }] } });
  await prisma.$disconnect();
});

test("domain normalisation and duplicate keys", () => {
  assert.equal(normalizeDomain("https://www.Acme.co.in/about?x=1"), "acme.co.in");
  assert.equal(normalizeDomain("acme.com"), "acme.com");
  assert.equal(normalizeDomain("not a site"), null);
  assert.equal(regionFor("India"), "INDIA");
  assert.equal(regionFor("United Kingdom"), "INTERNATIONAL");
  assert.equal(isFreeMail("someone@gmail.com"), true);
});

test("unsubscribe tokens can't be forged", () => {
  const t = unsubscribeToken("Ceo@Acme.com");
  assert.equal(readUnsubscribeToken(t), "ceo@acme.com");
  const [e] = t.split(".");
  assert.equal(readUnsubscribeToken(`${Buffer.from("other@acme.com").toString("base64url")}.${t.split(".")[1]}`), null);
  assert.equal(readUnsubscribeToken(`${e}.AAAAAAAAAAAAAAAAAAAAAA`), null);
  assert.equal(verifyState(signState("abc:1")), "abc:1");
  assert.equal(verifyState("abc:1.bad"), null);
});

test("token encryption round-trips and detects tampering", () => {
  const enc = encryptJson({ refresh_token: "secret" });
  assert.deepEqual(decryptJson(enc), { refresh_token: "secret" });
  const parts = enc.split(".");
  parts[2] = Buffer.from("tampered").toString("base64url");
  assert.throws(() => decryptJson(parts.join(".")));
});

test("MIME message has threading and one-click unsubscribe headers", () => {
  const raw = Buffer.from(buildMime({ from: "me@av.in", fromName: "Meet", to: "a@b.com", subject: "Héllo", text: "Hi\nthere", inReplyTo: "<x@y>", listUnsubscribe: "https://u", messageId: "<m@av.in>" }), "base64url").toString();
  assert.match(raw, /Subject: =\?UTF-8\?B\?/);
  assert.match(raw, /In-Reply-To: <x@y>/);
  assert.match(raw, /References: <x@y>/);
  assert.match(raw, /List-Unsubscribe: <https:\/\/u>/);
  assert.match(raw, /List-Unsubscribe-Post: List-Unsubscribe=One-Click/);
});

test("quoted history and HTML are stripped from replies", () => {
  assert.equal(stripQuoted("Sounds good, call Tuesday?\n\nOn Mon, 1 Dec 2026 at 10:00, Meet wrote:\n> old text"), "Sounds good, call Tuesday?");
  assert.equal(htmlToText("<p>Hello<br>World &amp; co</p>"), "Hello\nWorld & co");
});

test("agent only moves stages forward; you can move anywhere", async () => {
  const lead = await prisma.lead.create({ data: { companyName: `${tag} Stage Co`, source: "test", stage: "INTERESTED" } });
  assert.equal(await changeStage(lead.id, "CONTACTED"), false);
  assert.equal(await changeStage(lead.id, "MEETING_SCHEDULED"), true);
  assert.equal(await changeStage(lead.id, "CONTACTED", { byUser: true }), true);
  assert.equal((await prisma.stageChange.count({ where: { leadId: lead.id } })), 2);
});

test("opt-out cancels queued emails, stops follow-ups and blocks sending", async () => {
  const email = `ceo-${tag}@acme-test.com`;
  const lead = await prisma.lead.create({ data: { companyName: `${tag} Optout Co`, source: "test", stage: "CONTACTED", nextFollowUpAt: new Date() } });
  await prisma.contact.create({ data: { leadId: lead.id, email, source: "test", emailVerdict: "VALID", isPrimary: true } });
  const m = await prisma.emailMessage.create({ data: { leadId: lead.id, direction: "OUTBOUND", kind: "FOLLOW_UP", status: "APPROVED", fromEmail: "", toEmail: email, subject: "s", bodyText: "b" } });
  await suppress(email, "asked to unsubscribe", "reply");
  assert.equal(await isSuppressed(email), true);
  assert.equal((await prisma.emailMessage.findUniqueOrThrow({ where: { id: m.id } })).status, "CANCELLED");
  const l = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
  assert.equal(l.sequenceStopped, true);
  assert.equal(l.nextFollowUpAt, null);
});

test("nothing sends while setup is incomplete (no Gmail / no sender identity)", async () => {
  const lead = await prisma.lead.create({ data: { companyName: `${tag} Block Co`, source: "test" } });
  const m = await prisma.emailMessage.create({ data: { leadId: lead.id, direction: "OUTBOUND", kind: "INITIAL", status: "APPROVED", fromEmail: "", toEmail: `x-${tag}@blockco.com`, subject: "s", bodyText: "b" } });
  const r = await sendMessage(m.id);
  assert.equal(r.ok, false);
  assert.match(r.error ?? "", /Gmail is not connected/);
  assert.equal((await prisma.emailMessage.findUniqueOrThrow({ where: { id: m.id } })).status, "APPROVED", "stays queued, not lost");
});

test("auto-send needs global switch + approved campaign with auto-send + approved template", () => {
  const c = { approved: true, autoSend: true, initialTemplate: { approved: true } } as never;
  assert.equal(canAutoSend(true, c), true);
  assert.equal(canAutoSend(false, c), false);
  assert.equal(canAutoSend(true, null), false);
  assert.equal(canAutoSend(true, { approved: true, autoSend: true, initialTemplate: { approved: false } } as never), false);
  assert.equal(canAutoSend(true, { approved: false, autoSend: true, initialTemplate: { approved: true } } as never), false);
});

test("cold emails carry address and unsubscribe link; replies don't", async () => {
  const s = { ...(await getSettings()), senderName: "Meet", senderTitle: "Founder", companyAddress: "Ahmedabad, India", bookingLink: "" };
  const cold = composeBody({ bodyText: "Hello", kind: "INITIAL", toEmail: "a@b.com" }, s);
  assert.match(cold, /Ahmedabad, India/);
  assert.match(cold, /\/unsubscribe\//);
  const reply = composeBody({ bodyText: "Hello", kind: "REPLY", toEmail: "a@b.com" }, s);
  assert.doesNotMatch(reply, /unsubscribe/);
});

test("duplicate emails are impossible (unique dedupe key)", async () => {
  const lead = await prisma.lead.create({ data: { companyName: `${tag} Dup Co`, source: "test" } });
  const data = { leadId: lead.id, direction: "OUTBOUND" as const, kind: "INITIAL" as const, status: "PENDING_APPROVAL" as const, fromEmail: "", toEmail: "d@dup.com", subject: "s", bodyText: "b", dedupeKey: `initial:${lead.id}` };
  await prisma.emailMessage.create({ data });
  await assert.rejects(prisma.emailMessage.create({ data }));
});

test("only one runner at a time (cron overlap / two workers)", async () => {
  const { acquireLease, releaseLease } = await import("../lib/agent/tick");
  await prisma.integration.deleteMany({ where: { provider: "WORKER_LEASE" } });
  assert.equal(await acquireLease("a", 60_000), true);
  assert.equal(await acquireLease("b", 60_000), false);
  await releaseLease("a");
  assert.equal(await acquireLease("b", 60_000), true);
  await releaseLease("b");
});
