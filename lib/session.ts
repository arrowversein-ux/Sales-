import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "av_session";
const enc = () => new TextEncoder().encode(process.env.SESSION_SECRET ?? "");

export async function createSessionToken(userId: string, email: string): Promise<string> {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(enc());
}

export async function verifySessionToken(token: string | undefined) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, enc());
    return { userId: payload.sub as string, email: payload.email as string };
  } catch {
    return null;
  }
}
