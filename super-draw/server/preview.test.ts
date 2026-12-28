import { afterEach, expect, it, vi } from "vitest";
import { renderScenePng } from "./preview";

afterEach(() => {
  vi.unstubAllEnvs();
});

it("reports browser startup failure and allows subsequent requests", async () => {
  vi.stubEnv("SUPER_DRAW_CHROMIUM_PATH", process.execPath);
  await expect(renderScenePng("{}")).rejects.toMatchObject({
    name: "PathError",
    message: expect.stringContaining("Chromium exited early"),
  });
  vi.stubEnv("SUPER_DRAW_CHROMIUM_PATH", "/nonexistent/retry-chromium");
  await expect(renderScenePng("{}")).rejects.toMatchObject({
    name: "PathError",
    message: expect.stringContaining("/nonexistent/retry-chromium"),
  });
});

it("explains how to get a browser when the configured one is missing", async () => {
  vi.stubEnv("SUPER_DRAW_CHROMIUM_PATH", "/nonexistent/chromium");
  await expect(renderScenePng("{}")).rejects.toMatchObject({
    name: "PathError",
    message: expect.stringMatching(/does not exist.*playwright.*install/s),
  });
});
