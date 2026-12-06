/** Normalise a website or URL to a bare registrable-ish domain for duplicate detection. */
export function normalizeDomain(input?: string | null): string | null {
  if (!input) return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;
  if (!/^https?:\/\//.test(s)) s = "https://" + s;
  try {
    const host = new URL(s).hostname.replace(/^www\./, "");
    if (!host.includes(".")) return null;
    return host;
  } catch {
    return null;
  }
}

export function emailDomain(email: string): string {
  return email.split("@")[1]?.toLowerCase() ?? "";
}

const FREE_MAIL = new Set([
  "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "icloud.com", "aol.com",
  "proton.me", "protonmail.com", "rediffmail.com", "yahoo.co.in", "zoho.com", "gmx.com", "mail.com",
]);
export const isFreeMail = (email: string) => FREE_MAIL.has(emailDomain(email));

export const isValidEmailSyntax = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);

export function regionFor(country?: string | null) {
  return country && /^(india|in|bharat)$/i.test(country.trim()) ? ("INDIA" as const) : ("INTERNATIONAL" as const);
}

export function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
