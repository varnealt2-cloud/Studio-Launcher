// Prompt Studio's helper: a tiny server for this PC only. No dependencies.
//
//   GET  /            serves "Prompt Studio.html" from this folder
//   GET  /app/...     the page's own files (3D figure, textures, scripts)
//   GET  /api/ping    health check
//   GET  /api/state   returns the saved settings file
//   PUT  /api/state   saves it (keys, characters, history, spend ledger)
//   POST /api/relay   forwards ONE request to an allow-listed AI provider and returns the answer
//                     (browsers are not allowed to call some provider endpoints directly)
//
// It listens on 127.0.0.1 only, refuses requests whose Host or Origin is not this server, and only
// relays to the hosts in ALLOWED. Keys are never logged or printed.
//
//   node helper.mjs [--port 8189] [--data <folder>]
import http from "node:http";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 1 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
const PORT = Number(arg("--port", "8189"));
const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE = join(HERE, "Prompt Studio.html");
const APP = join(HERE, "app");
const DATA = arg("--data", "") || join(process.env.LOCALAPPDATA || homedir(), "PromptStudio");
const STATE = join(DATA, "state.json");
const ALLOWED = new Set(["api.anthropic.com", "openrouter.ai", "generativelanguage.googleapis.com", "api.openai.com", "api.x.ai"]);
const OWN = new Set(["127.0.0.1:" + PORT, "localhost:" + PORT]);
const MAX_BODY = 40 * 1024 * 1024;
const TYPES = {
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".glb": "model/gltf-binary", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".webp": "image/webp", ".hdr": "application/octet-stream", ".ktx2": "image/ktx2", ".woff2": "font/woff2",
};

function send(res, code, body, type = "application/json; charset=utf-8", cache = "no-store") {
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  res.writeHead(code, { "Content-Type": type, "Content-Length": bytes.length, "Cache-Control": cache, "X-Content-Type-Options": "nosniff" });
  res.end(bytes);
}

function ours(req) {
  if (!OWN.has(String(req.headers.host || "").toLowerCase())) return false;
  const origin = req.headers.origin;
  return origin === undefined || [...OWN].some((host) => origin.toLowerCase() === "http://" + host);
}

function body(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error("request too large")); req.destroy(); } else parts.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(parts)));
    req.on("error", reject);
  });
}

// Writes go one after another, each to a temporary file first, so a crash never leaves half a file.
let saving = Promise.resolve();
function save(bytes) {
  saving = saving.catch(() => {}).then(async () => {
    await mkdir(DATA, { recursive: true });
    await writeFile(STATE + ".tmp", bytes);
    await rename(STATE + ".tmp", STATE);
  });
  return saving;
}

async function relay(request) {
  const url = new URL(String(request.url));
  if (url.protocol !== "https:" || !ALLOWED.has(url.hostname.toLowerCase())) return { refused: "host not allowed: " + url.hostname };
  const method = String(request.method || "GET").toUpperCase();
  if (!["GET", "POST"].includes(method)) return { refused: "method not allowed" };
  const skip = new Set(["host", "content-length", "origin", "referer", "cookie"]);
  const headers = Object.fromEntries(Object.entries(request.headers || {}).filter(([k]) => !skip.has(k.toLowerCase())).map(([k, v]) => [k, String(v)]));
  if (!Object.keys(headers).some((k) => k.toLowerCase() === "user-agent")) headers["User-Agent"] = "PromptStudio/1";
  const answer = await fetch(url, { method, headers, body: typeof request.body === "string" && method === "POST" ? request.body : undefined, signal: AbortSignal.timeout(300000), redirect: "error" });
  return { status: answer.status, body: await answer.text() };
}

const server = http.createServer(async (req, res) => {
  try {
    if (!ours(req)) return send(res, 403, { error: "forbidden" });
    const path = new URL(req.url, "http://127.0.0.1").pathname;

    if (req.method === "GET") {
      if (path === "/" || path === "/index.html") {
        const page = await readFile(PAGE).catch(() => null);
        return page ? send(res, 200, page, TYPES[".html"]) : send(res, 404, "Prompt Studio.html is missing next to helper.mjs", "text/plain");
      }
      if (path.startsWith("/app/")) {
        const full = normalize(join(APP, decodeURIComponent(path.slice(5))));
        const type = TYPES[extname(full).toLowerCase()];
        const info = full.startsWith(APP + sep) && type ? await stat(full).catch(() => null) : null;
        if (!info?.isFile()) return send(res, 404, { error: "not found" });
        return send(res, 200, await readFile(full), type, "no-cache");
      }
      if (path === "/api/ping") return send(res, 200, { ok: true, helper: 1 });
      if (path === "/api/state") return send(res, 200, await readFile(STATE).catch(() => "{}"));
      return send(res, 404, { error: "not found" });
    }

    if (req.method === "PUT" && path === "/api/state") {
      const raw = await body(req);
      try { JSON.parse(raw.toString("utf8")); } catch (error) { return send(res, 400, { error: "bad json: " + error.message }); }
      await save(raw);
      return send(res, 200, { ok: true });
    }

    if (req.method === "POST" && path === "/api/relay") {
      try {
        const answer = await relay(JSON.parse((await body(req)).toString("utf8")));
        return answer.refused ? send(res, 400, { error: answer.refused }) : send(res, 200, answer);
      } catch (error) {
        return send(res, 200, { status: 0, body: "", error: error.name + ": " + error.message });
      }
    }
    send(res, 404, { error: "not found" });
  } catch {
    if (!res.headersSent) send(res, 500, { error: "the helper hit an error" });
  }
});

server.on("error", () => process.exit(0)); // the port is taken: another copy is already running
server.listen(PORT, "127.0.0.1");
