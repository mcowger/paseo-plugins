import { defineConfig } from "vitest/config";

/** Gates that need explicit runtime paths or an opt-in video runtime: `test:tabs` and `test:video`. */
export default defineConfig({
  test: {
    include: ["test/browser-tabs.smoke.test.ts", "test/video.smoke.test.ts"],
    testTimeout: 30_000,
  },
});
