import { validateCommitMessage } from "../validate-commit-message.ts";
import { execFileSync } from "node:child_process";

let range = process.argv[2] ?? "HEAD~1..HEAD";
const [base] = range.split("..");
if ((/^0+$/u).test(base ?? "")) range = "HEAD~1..HEAD";

const output = execFileSync("git", ["log", "--format=%H%x00%B%x01", range], { encoding: "utf8" });
const commits = output.split("\x01").map((entry) => entry.trim()).filter((entry) => entry !== "");
let failed = false;

for (const entry of commits) {
  const [hash, ...rest] = entry.split("\x00");
  const message = rest.join("\x00");
  const problems = validateCommitMessage(message);
  if (problems.length === 0) continue;
  failed = true;
  const shortHash = (hash ?? "").slice(0, 8);
  const subject = message.split(/\r?\n/u)[0] ?? "";
  process.stderr.write(`${shortHash} "${subject}":\n`);
  for (const problem of problems) process.stderr.write(`  - ${problem}\n`);
}

if (failed) process.exit(1);
process.stdout.write(`Validated ${String(commits.length)} commit message(s).\n`);
