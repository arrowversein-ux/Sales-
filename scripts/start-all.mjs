// Production entry point: applies database migrations, then runs the dashboard
// and the 24/7 agent worker side by side. If either stops, the process exits so
// the host restarts both.
import { spawn, spawnSync } from "node:child_process";

const mig = spawnSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit" });
if (mig.status !== 0) process.exit(mig.status ?? 1);
spawnSync("npx", ["tsx", "scripts/bootstrap-admin.ts"], { stdio: "inherit" });

const kids = [
  spawn("npx", ["next", "start", "-p", process.env.PORT || "3000"], { stdio: "inherit" }),
  spawn("npx", ["tsx", "worker/index.ts"], { stdio: "inherit" }),
];
for (const k of kids) k.on("exit", (code) => { for (const o of kids) if (o !== k) o.kill("SIGTERM"); process.exit(code ?? 1); });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => kids.forEach((k) => k.kill(sig)));
