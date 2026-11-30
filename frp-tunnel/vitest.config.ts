import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const stub = fileURLToPath(new URL("./test/stubs/plugin-sdk.ts", import.meta.url));

/** Host-provided SDK entry points resolve to a stub with a real execCommand. */
export default defineConfig({
  resolve: {
    alias: {
      "@getpaseo/plugin/server": stub,
      "@getpaseo/plugin": stub,
    },
  },
  test: { include: ["**/*.test.ts"], exclude: ["node_modules/**"] },
});
