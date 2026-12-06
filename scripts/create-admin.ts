/** Create or reset the admin login:  npm run setup:admin -- you@arrowverse.in "Your Name" "a-strong-password" */
import bcrypt from "bcryptjs";
import { prisma } from "../lib/db";

async function main() {
  const [email, name, password] = process.argv.slice(2);
  if (!email || !name || !password || password.length < 10) {
    console.error('Usage: npm run setup:admin -- email "Full Name" "password (10+ characters)"');
    process.exit(1);
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.upsert({ where: { email: email.toLowerCase() }, create: { email: email.toLowerCase(), name, passwordHash }, update: { name, passwordHash } });
  await prisma.agentSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  console.log(`Admin ready: ${email}`);
}
main().finally(() => prisma.$disconnect());
