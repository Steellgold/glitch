import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TYPES = ["feat", "fix", "refactor", "perf", "test", "docs", "build", "ci", "chore", "revert"];
export const SCOPES = ["glitch", "school", "shared", "config", "infra", "docs", "deps"];
const HEADER = new RegExp(`^(${TYPES.join("|")})\\((${SCOPES.join("|")})\\)(!)?: ([\\x20-\\x7E]+)$`, "u");
const MAX_SUBJECT_LENGTH = 72;

/** Return the rule violations for one commit message (empty when valid). */
export const validateCommitMessage = (message: string): string[] => {
  const lines = message.replaceAll("\r\n", "\n").split("\n");
  const header = lines.find((line) => line.trim() !== "" && !line.startsWith("#")) ?? "";
  if ((/^(Merge |Revert "|Reapply ")/u).test(header)) return [];
  const problems: string[] = [];
  const match = HEADER.exec(header);
  if (match === null) {
    problems.push("Header must match '<type>(<scope>): <summary>' with a known type and scope.");
    return problems;
  }
  const summary = match[4] ?? "";
  if (summary.length > MAX_SUBJECT_LENGTH) problems.push(`Summary is ${String(summary.length)} characters long (maximum ${String(MAX_SUBJECT_LENGTH)}).`);
  if (!(/^[a-z0-9]/u).test(summary)) problems.push("Summary must start with a lowercase letter or a digit.");
  if ((/[.!]$/u).test(summary)) problems.push("Summary must not end with a period or exclamation mark.");
  if (header.includes(": ") && summary.trim() !== summary) problems.push("Summary must not have leading or trailing spaces.");
  return problems;
};

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const messageFile = process.argv[2];
  if (messageFile === undefined) {
    process.stderr.write("Usage: node --experimental-strip-types scripts/validate-commit-message.ts <commit-message-file>\n");
    process.exit(2);
  }
  const problems = validateCommitMessage(readFileSync(messageFile, "utf8"));
  if (problems.length > 0) {
    process.stderr.write("Commit message rejected:\n");
    for (const problem of problems) process.stderr.write(`- ${problem}\n`);
    process.stderr.write("See docs/commits.md for the convention and examples.\n");
    process.exit(1);
  }
}
