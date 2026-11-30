// Temporary: tiny HTTP server for trying the frp tunnel provider. Delete with its paseo.json entry.
import { createServer } from "node:http";

const port = Number(process.env.PASEO_PORT ?? process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";

createServer((req, res) => {
  res.setHeader("content-type", "text/plain");
  res.end(
    `frp dummy server\n${req.method} ${req.url}\nhost: ${req.headers.host}\n${new Date().toISOString()}\n`,
  );
}).listen(port, host, () => console.log(`dummy server on http://${host}:${port}`));
