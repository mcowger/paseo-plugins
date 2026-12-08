import { defineConfig } from "vitest/config";

/** Smoke tests launch a real Chromium through the plugin runtime; they are not part of `npm test`. */
export default defineConfig({
  test: {
    include: ["test/**/*.smoke.test.ts"],
    exclude: ["**/node_modules/**", "test/browser-tabs.smoke.test.ts", "test/video.smoke.test.ts"],
    testTimeout: 30_000,
  },
});
