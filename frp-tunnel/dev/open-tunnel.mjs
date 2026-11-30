// Temporary: opens a `frp` tunnel exposure against the local daemon, prints the URL, and closes it on Ctrl-C.
// Usage: node dev/open-tunnel.mjs <port> [host=127.0.0.1] [providerId=frp]
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";

const [portArg, host = "127.0.0.1", providerId = "frp"] = process.argv.slice(2);
const port = Number(portArg);
if (!Number.isInteger(port)) {
  console.error("Usage: node dev/open-tunnel.mjs <port> [host] [providerId]");
  process.exit(2);
}

const paseoHome = process.env.PASEO_HOME ?? join(homedir(), ".paseo");
const client = new DaemonClient({
  url: process.env.PASEO_URL ?? "ws://127.0.0.1:6767/ws",
  clientId: `frp-dev-${randomUUID()}`,
  clientType: "cli",
  localCredential: () => readFileSync(join(paseoHome, "local-credential"), "utf8").trim(),
  sessionPermissions: ["daemon.read", "tunnel.manage"],
  reconnect: { enabled: false },
});

const request = (message, responseType) => {
  const requestId = randomUUID();
  return client.sendCorrelatedRequest({
    requestId,
    message: { ...message, requestId },
    responseType,
    timeout: 60_000,
  });
};

await client.connect();
try {
  const { exposure } = await request(
    { type: "tunnel.exposure.open.request", providerId, host, port, label: "frp dev" },
    "tunnel.exposure.open.response",
  );
  console.log(JSON.stringify(exposure, null, 2));
  console.log(`\n${exposure.url ?? "(no url)"}  <- Ctrl-C to close`);
  await new Promise((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  await request(
    { type: "tunnel.exposure.close.request", exposureId: exposure.id },
    "tunnel.exposure.close.response",
  );
  console.log("closed");
} finally {
  await client.close();
}
