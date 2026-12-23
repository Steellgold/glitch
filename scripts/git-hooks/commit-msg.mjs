import { validateCommitMessage } from "./commit-format.mjs";
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (file === undefined) process.exit(0);

const problems = validateCommitMessage(readFileSync(file, "utf8"));
if (problems.length === 0) process.exit(0);

process.stderr.write("Commit message rejected:\n");
for (const problem of problems) process.stderr.write(`- ${problem}\n`);
process.stderr.write("See docs/commits.md for the convention and examples.\n");
process.exit(1);
