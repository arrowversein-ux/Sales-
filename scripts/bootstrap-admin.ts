/** On first start, creates the admin login from ADMIN_EMAIL / ADMIN_PASSWORD if no user exists yet. */
import bcrypt from "bcryptjs";
import { prisma } from "../lib/db";

async function main() {
  await prisma.agentSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  if ((await prisma.user.count()) > 0) return;
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "";
  if (!email || password.length < 10) {
    console.warn("[setup] No admin user yet. Set ADMIN_EMAIL and ADMIN_PASSWORD (10+ characters) and restart.");
    return;
  }
  await prisma.user.create({ data: { email, name: process.env.ADMIN_NAME || "Admin", passwordHash: await bcrypt.hash(password, 12) } });
  console.log(`[setup] Admin login created for ${email}. You can now remove ADMIN_PASSWORD from the environment.`);
}
main().finally(() => prisma.$disconnect());
