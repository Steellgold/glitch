import { eslintConfig } from "@bluzzi/eslint-config";

const noZod = { name: "zod", message: "Use Schema from effect." };
/** @param {string[]} forbidden @param {string} message */
const restrictBots = (forbidden, message) => ({
  "no-restricted-imports": ["error", {
    paths: [noZod],
    patterns: [{ group: forbidden, message }],
  }],
});

export default eslintConfig({}, {
  files: ["src/**/*.ts"],
  rules: {
    // Allow Effect generators and callbacks that forward SDK promises:
    "func-names": ["error", "always", { generators: "never" }],
    "@typescript-eslint/promise-function-async": "off",
    // Keep each Effect service with the tagged errors it produces:
    "max-classes-per-file": "off",
    // Zod stays installed only as a peer dependency of the AI SDK:
    "no-restricted-imports": ["error", { paths: [noZod] }],
    "no-restricted-syntax": [
      "error",
      {
        selector: "CallExpression[callee.property.name='forEach']:not([callee.object.name='Effect'])",
        message: "Use a for loop for array iteration.",
      },
      {
        selector: "SwitchStatement",
        message: "Use early returns or a lookup instead of a switch statement.",
      },
      {
        selector: "CallExpression[callee.property.name='then']",
        message: "Lift the Promise into Effect instead of chaining .then().",
      },
      {
        selector: "CallExpression[callee.property.name='catch']:not([callee.object.name='Effect'])",
        message: "Use Effect error handling for Promise rejections.",
      },
    ],
  },
}, {
  files: ["src/shared/**/*.ts"],
  rules: restrictBots(["#glitch/*", "#school/*"], "Shared code must not import a bot family."),
}, {
  files: ["src/bots/glitch/**/*.ts"],
  rules: restrictBots(["#school/*"], "Bot families must not import each other."),
}, {
  files: ["src/bots/school/**/*.ts"],
  rules: restrictBots(["#glitch/*"], "Bot families must not import each other."),
});
