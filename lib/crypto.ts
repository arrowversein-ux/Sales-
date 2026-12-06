import crypto from "node:crypto";

function key(): Buffer {
  const hex = process.env.ENCRYPTION_KEY ?? "";
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error("ENCRYPTION_KEY must be 64 hex characters");
  return Buffer.from(hex, "hex");
}

export function encryptJson(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

export function decryptJson<T>(payload: string): T {
  const [iv, tag, data] = payload.split(".").map((p) => Buffer.from(p, "base64url"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8")) as T;
}

function hmac(input: string): string {
  return crypto.createHmac("sha256", process.env.SESSION_SECRET ?? "").update(input).digest("base64url").slice(0, 22);
}

/** Signed, non-guessable unsubscribe token for an email address. */
export function unsubscribeToken(email: string): string {
  const e = Buffer.from(email.toLowerCase()).toString("base64url");
  return `${e}.${hmac("unsub:" + email.toLowerCase())}`;
}

export function readUnsubscribeToken(token: string): string | null {
  const [e, sig] = token.split(".");
  if (!e || !sig) return null;
  const email = Buffer.from(e, "base64url").toString("utf8");
  const expected = hmac("unsub:" + email.toLowerCase());
  if (sig.length !== expected.length) return null;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? email : null;
}

export function signState(value: string): string {
  return `${value}.${hmac("state:" + value)}`;
}
export function verifyState(signed: string): string | null {
  const i = signed.lastIndexOf(".");
  if (i < 0) return null;
  const v = signed.slice(0, i);
  return hmac("state:" + v) === signed.slice(i + 1) ? v : null;
}
