import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const folder = (name: string) => fileURLToPath(new URL(`./${name}`, import.meta.url));

export default defineConfig({
  resolve: {
    // Mirror the `#core/`, `#glitch/` and `#school/` aliases from tsconfig.json:
    alias: [
      { find: /^#core\//u, replacement: `${folder("core")}/` },
      { find: /^#glitch\//u, replacement: `${folder("glitch")}/` },
      { find: /^#school\//u, replacement: `${folder("school")}/` },
    ],
  },
  test: {
    include: ["{core,glitch,school}/**/*.test.ts"],
  },
});
