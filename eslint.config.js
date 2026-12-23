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
}, {
  // Copied formatter tooling uses Prettier's loose AST types and Node's test runner:
  files: ["scripts/format-style.ts"],
  rules: {
    "@typescript-eslint/no-unnecessary-condition": "off",
    "@typescript-eslint/strict-boolean-expressions": "off",
    "no-restricted-syntax": "off",
  },
}, {
  files: ["scripts/format.ts"],
  rules: {
    "@typescript-eslint/no-unsafe-argument": "off",
    "@typescript-eslint/no-unsafe-assignment": "off",
    "@typescript-eslint/no-unsafe-member-access": "off",
    "@typescript-eslint/no-unsafe-return": "off",
    "@typescript-eslint/restrict-template-expressions": "off",
    "@typescript-eslint/strict-boolean-expressions": "off",
  },
}, {
  files: ["scripts/format.test.ts"],
  rules: {
    "@typescript-eslint/no-floating-promises": "off",
    "@typescript-eslint/restrict-template-expressions": "off",
  },
}, {
  // Prettier's project formatter owns layout; keep ESLint for logic and types:
  files: ["src/**/*.ts"],
  rules: {
    "@stylistic/brace-style": "off",
    "@stylistic/comma-dangle": "off",
    "@stylistic/implicit-arrow-linebreak": "off",
    "@stylistic/indent": "off",
    "@stylistic/indent-binary-ops": "off",
    "@stylistic/multiline-ternary": "off",
    "@stylistic/nonblock-statement-body-position": "off",
    "@stylistic/operator-linebreak": "off",
    "@stylistic/quote-props": "off",
    "@stylistic/quotes": "off",
    "@stylistic/wrap-regex": "off",
    "antfu/consistent-list-newline": "off",
  },
});
