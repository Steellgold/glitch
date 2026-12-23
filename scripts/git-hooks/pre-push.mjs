import { spawnSync } from "node:child_process";

const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const run = (script) => spawnSync(pnpm, ["run", script], {
  stdio: "inherit",
  shell: process.platform === "win32",
}).status ?? 1;

const typecheck = run("ts:check");
if (typecheck !== 0) process.exit(typecheck);
process.exit(run("test"));
