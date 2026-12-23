import { execFileSync, spawnSync } from "node:child_process";

const staged = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR"], { encoding: "utf8" })
  .split(/\r?\n/u)
  .map((file) => file.trim())
  .filter((file) => (/\.(ts|js)$/u).test(file));

if (staged.length === 0) process.exit(0);

const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const result = spawnSync(pnpm, ["exec", "eslint", "--max-warnings=0", ...staged], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(result.status ?? 1);
