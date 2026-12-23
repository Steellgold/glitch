export const TYPES = ["feat", "fix", "refactor", "perf", "test", "docs", "build", "ci", "chore", "revert"];
export const SCOPES = ["glitch", "school", "shared", "config", "infra", "docs", "deps"];
const HEADER = new RegExp(`^(${TYPES.join("|")})\\((${SCOPES.join("|")})\\)(!)?: ([\\x20-\\x7E]+)$`, "u");
const MAX_SUBJECT_LENGTH = 72;

/**
 * Return the list of rule violations for one commit message (empty when valid)
 * @param {string} message
 * @returns {string[]}
 */
export const validateCommitMessage = (message) => {
  const lines = message.replaceAll("\r\n", "\n").split("\n");
  const header = lines.find((line) => line.trim() !== "" && !line.startsWith("#")) ?? "";
  if ((/^(Merge |Revert "|Reapply ")/u).test(header)) return [];
  /** @type {string[]} */
  const problems = [];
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
