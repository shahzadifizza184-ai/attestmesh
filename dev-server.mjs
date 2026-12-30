// Zero-dependency local server for AttestMesh.
// Serves static files with CORS * and implements /api/llm using the
// deterministic offline demo router. Production uses S3 + CloudFront with
// API Gateway -> Lambda -> Bedrock (key server-side only).
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { routeChat } from "./demo-router.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8123);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function cors(res, extra = {}) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS, POST");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (req.method === "OPTIONS") {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }
  if (url.pathname === "/api/llm" && req.method === "POST") {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const answer = routeChat(body);
      cors(res, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.writeHead(200);
      res.end(JSON.stringify(answer));
    } catch (err) {
      cors(res, { "Content-Type": "application/json; charset=utf-8" });
      res.writeHead(400);
      res.end(JSON.stringify({ error: { message: String(err?.message || err) } }));
    }
    return;
  }
  try {
    const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const target = path.resolve(ROOT, "." + rel);
    if (!target.startsWith(ROOT + path.sep)) {
      cors(res, { "Content-Type": "text/plain; charset=utf-8" });
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const data = await fs.readFile(target);
    const ext = path.extname(target).toLowerCase();
    const agentFile = target.endsWith("agent-manifest.json") || target.endsWith("network.agentic.json");
    cors(res, {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      "Cache-Control": agentFile ? "no-cache" : "public, max-age=60",
    });
    res.writeHead(200);
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    cors(res, { "Content-Type": "text/plain; charset=utf-8" });
    res.writeHead(404);
    res.end("Not found");
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`AttestMesh local server: http://127.0.0.1:${PORT}/`);
});
