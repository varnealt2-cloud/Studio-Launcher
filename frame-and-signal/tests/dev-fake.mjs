// Runs Frame & Signal against the fake Google with two channels already connected, for UI checks.
// Uses a throwaway data folder and throwaway Claude/ChatGPT config files. Prints the launch URL.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeGoogle, A, B } from "./fake-google.mjs";

const root = await mkdtemp(join(tmpdir(), "fs-dev-"));
const configs = await mkdtemp(join(tmpdir(), "fs-dev-config-"));
process.env.FRAME_SIGNAL_CLAUDE_CONFIG = join(configs, "claude_desktop_config.json");
process.env.FRAME_SIGNAL_CODEX_CONFIG = join(configs, "config.toml");
await writeFile(process.env.FRAME_SIGNAL_CLAUDE_CONFIG, JSON.stringify({ mcpServers: { "remotion-studio": { command: "node", args: ["x"] } } }, null, 2));
const { createApp } = await import("../app/server.mjs");
const app = await createApp({ root, transport: fakeGoogle(), launch: false });
const launch = await fetch(app.url, { redirect: "manual" });
const cookie = launch.headers.get("set-cookie").split(";")[0];
const post = (path, data) => fetch(app.origin + path, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: app.origin, "X-Frame-Signal": "desktop" }, body: JSON.stringify(data) }).then((r) => r.json());
for (const [channel, client] of [[A, { installed: { client_id: "1-dev.apps.googleusercontent.com", client_secret: "dev" } }], [B, null]]) {
  const { url } = await post("/api/youtube/connect", client ? { client } : {});
  const state = new URL(url).searchParams.get("state");
  await fetch(app.origin + "/?state=" + state + "&code=" + channel, { headers: { Cookie: cookie }, redirect: "manual" });
}
await post("/api/videos", { channel: A, fresh: true });
await post("/api/videos", { channel: B, fresh: true });
console.log("DATA " + root);
console.log("CONFIGS " + configs);
console.log("URL " + app.url);
