import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { createSessionToken, SESSION_COOKIE } from "@/lib/session";
import { audit } from "@/lib/log";

export async function POST(req: Request) {
  const { email, password } = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const key = `${ip}:${(email ?? "").toLowerCase()}`;
  // Rate limit: 5 failed attempts per 15 minutes per IP+email.
  const fails = await prisma.loginAttempt.count({ where: { key, success: false, createdAt: { gt: new Date(Date.now() - 15 * 60_000) } } });
  if (fails >= 5) return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  const user = email ? await prisma.user.findUnique({ where: { email: email.toLowerCase() } }) : null;
  const ok = !!user && !!password && (await bcrypt.compare(password, user.passwordHash));
  await prisma.loginAttempt.create({ data: { key, success: ok } });
  if (!ok || !user) return NextResponse.json({ error: "Wrong email or password." }, { status: 401 });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(user.id, "login", "user", user.id, undefined, ip);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(user.id, user.email), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 7 * 86400,
  });
  return res;
}
