import { expect, it, vi } from "vitest";
import { createPreselection } from "./preselection";

it("preselects once despite synchronous screen updates and later user changes", async () => {
  const preselect = createPreselection();
  const setIsolation = vi.fn(async () => {
    if (setIsolation.mock.calls.length === 1) preselect({ setIsolation }, "worktree");
  });

  preselect({ setIsolation }, "worktree");
  await Promise.resolve();
  preselect({ setIsolation }, "worktree");
  expect(setIsolation.mock.calls).toEqual([["worktree"]]);
});

it("retries on a later screen update after a rejected command", async () => {
  const preselect = createPreselection();
  const setIsolation = vi.fn(async () => {}).mockRejectedValueOnce(new Error("Unavailable"));

  preselect({ setIsolation }, "worktree");
  preselect({ setIsolation }, "worktree");
  expect(setIsolation).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  preselect({ setIsolation }, "worktree");
  expect(setIsolation).toHaveBeenCalledTimes(2);
});
