import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { getSession } from "@/lib/auth";
import { googleAuthUrl } from "@/lib/gmail";
import { signState } from "@/lib/crypto";

export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.redirect(new URL("/login", process.env.APP_URL));
  const state = signState(`${s.userId}:${crypto.randomBytes(8).toString("hex")}`);
  const res = NextResponse.redirect(googleAuthUrl(state));
  res.cookies.set("g_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
