import { dirname } from "node:path";
import { createRuntimeOwner, removeSessionFiles } from "./runtime-owner";
import { resolveDataDir } from "./runtime-path";
import { pruneStaleRuntimes } from "./storage-cleanup";
import { runStandaloneSupervisor } from "./supervisor";

void removeSessionFiles()
  .then(() => createRuntimeOwner())
  .then(runStandaloneSupervisor)
  .then(() =>
    pruneStaleRuntimes(resolveDataDir(), dirname(process.argv[1] ?? "")).catch((error: unknown) => {
      console.warn("[super-browser] could not prune old runtimes:", error);
    }),
  )
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
