import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const folder = (name: string) => fileURLToPath(new URL(`./${name}`, import.meta.url));

export default defineConfig({
  resolve: {
    // Mirror the `#shared/`, `#glitch/` and `#school/` aliases from tsconfig.json:
    alias: [
      { find: /^#shared\//u, replacement: `${folder("src/shared")}/` },
      { find: /^#glitch\//u, replacement: `${folder("src/bots/glitch")}/` },
      { find: /^#school\//u, replacement: `${folder("src/bots/school")}/` },
    ],
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
