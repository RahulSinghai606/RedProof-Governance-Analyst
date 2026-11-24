// RedProof Voice — custom Node server: Next.js console + Gemini Live WebSocket bridge
// in ONE process, so lib/bus.ts and lib/store.ts singletons (globalThis Symbol.for keys)
// are shared between the WS bridge and the Next route handlers (/api/stream SSE etc.).
//
//   dev:   node server.mjs
//   prod:  next build && NODE_ENV=production node server.mjs
import { createServer } from "node:http";
import next from "next";
import { tsImport } from "tsx/esm/api";
import { WebSocketServer } from "ws";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "0.0.0.0";

// TypeScript voice engine loaded through tsx's scoped loader (does not hook Next's own imports).
const { handleVoiceSocket, LIVE_MODEL, LIVE_LOCATION } = await tsImport("./lib/voice/bridge.ts", import.meta.url);

const app = next({ dev, hostname: host === "0.0.0.0" ? "localhost" : host, port });
const handle = app.getRequestHandler();
await app.prepare();
const nextUpgrade = app.getUpgradeHandler();

const server = createServer((req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, live: { model: LIVE_MODEL, location: LIVE_LOCATION } }));
    return;
  }
  handle(req, res);
});

const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1 << 20 });
let live = 0;
server.on("upgrade", (req, socket, head) => {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  if (pathname === "/ws/live") {
    wss.handleUpgrade(req, socket, head, (ws) => {
      live++;
      ws.on("close", () => live--);
      handleVoiceSocket(ws, req);
    });
  } else {
    nextUpgrade(req, socket, head); // Next dev HMR etc.
  }
});

// keep idle sockets alive behind Cloud Run / proxies
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.readyState === 1) ws.ping();
  }
}, 20_000).unref();

server.listen(port, host, () => {
  console.log(`> RedProof Voice ready on http://${host === "0.0.0.0" ? "localhost" : host}:${port} (${dev ? "dev" : "production"})`);
  console.log(`> Gemini Live bridge ws://…/ws/live?agent=command|sahayak  model=${LIVE_MODEL} location=${LIVE_LOCATION}`);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    for (const ws of wss.clients) ws.close(1001, "server shutdown");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
void live;
