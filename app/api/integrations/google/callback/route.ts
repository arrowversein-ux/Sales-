import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { completeGoogleAuth } from "@/lib/gmail";
import { verifyState } from "@/lib/crypto";
import { audit, logActivity } from "@/lib/log";

export async function GET(req: NextRequest) {
  const base = process.env.APP_URL ?? req.nextUrl.origin;
  const fail = (reason: string) => NextResponse.redirect(new URL(`/settings?google=error&reason=${encodeURIComponent(reason)}`, base));
  const s = await getSession();
  if (!s) return NextResponse.redirect(new URL("/login", base));
  const state = req.nextUrl.searchParams.get("state") ?? "";
  if (!state || state !== req.cookies.get("g_state")?.value || !verifyState(state)?.startsWith(s.userId + ":")) return fail("Security check failed. Please try again.");
  const err = req.nextUrl.searchParams.get("error");
  if (err) return fail(err);
  try {
    const email = await completeGoogleAuth(req.nextUrl.searchParams.get("code") ?? "");
    await audit(s.userId, "integration.connect", "integration", "GOOGLE", { email });
    await logActivity("INTEGRATION", `Gmail connected (${email}).`);
    const res = NextResponse.redirect(new URL("/settings?google=connected", base));
    res.cookies.delete("g_state");
    return res;
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Unknown error");
  }
}
