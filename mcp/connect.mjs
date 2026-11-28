// Connects (or disconnects) the Studio MCP server to the assistants found on this PC.
//
//   node connect.mjs add       add "studio" to Claude Desktop, Claude Code and ChatGPT, where installed
//   node connect.mjs remove    take it out again
//   node connect.mjs status    only report
//
// Each settings file belongs to another app, so this script keeps everything else in it exactly as it
// was, saves a dated copy next to it before any change, and only ever touches its own "studio" entry.
import { spawnSync } from "node:child_process";
import { copyFile, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "studio";
const action = ["add", "remove", "status"].includes(process.argv[2]) ? process.argv[2] : "status";
const node = process.execPath;
const server = join(dirname(fileURLToPath(import.meta.url)), "studio-mcp.mjs");
const roaming = process.env.APPDATA || join(homedir(), "AppData", "Roaming");
const local = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");

const isDir = (path) => stat(path).then((s) => s.isDirectory(), () => false);
const isFile = (path) => stat(path).then((s) => s.isFile(), () => false);
const say = (app, text) => console.log("  " + (app + ":").padEnd(16) + text);

async function backup(path) {
  if (!await isFile(path)) return;
  await copyFile(path, path + ".before-studio-" + new Date().toISOString().replace(/[:.]/g, "-"));
}
async function replaceFile(path, text) {
  await writeFile(path + ".tmp", text);
  await rename(path + ".tmp", path);
}

// ---------------- Claude Desktop: claude_desktop_config.json ----------------
// The Microsoft Store build keeps its settings in its own package folder.
async function claudeFolder() {
  for (const name of await readdir(join(local, "Packages")).catch(() => [])) {
    if (!/^(Claude|AnthropicPBC\.Claude)_/i.test(name)) continue;
    const packaged = join(local, "Packages", name, "LocalCache", "Roaming", "Claude");
    if (await isDir(packaged)) return packaged;
  }
  const standard = join(roaming, "Claude");
  return await isDir(standard) ? standard : null;
}

async function claudeDesktop() {
  const folder = await claudeFolder();
  if (!folder) return say("Claude Desktop", "not installed, skipped");
  const path = join(folder, "claude_desktop_config.json");
  let data = {};
  if (await isFile(path)) {
    const text = (await readFile(path, "utf8")).replace(/^﻿/, "");
    try { data = text.trim() ? JSON.parse(text) : {}; } catch { return say("Claude Desktop", "its settings file is not valid JSON, so it was left alone (" + path + ")"); }
    if (!data || typeof data !== "object" || Array.isArray(data)) return say("Claude Desktop", "its settings file has an unexpected shape, so it was left alone");
  }
  const servers = data.mcpServers && typeof data.mcpServers === "object" && !Array.isArray(data.mcpServers) ? data.mcpServers : {};
  const now = servers[NAME];
  const current = Boolean(now && now.command === node && now.args?.[0] === server);
  if (action === "status") return say("Claude Desktop", current ? "connected" : now ? "connected to another copy of Studio Launcher" : "not connected");
  if (action === "add" && current) return say("Claude Desktop", "already connected");
  if (action === "remove" && !now) return say("Claude Desktop", "was not connected");
  await backup(path);
  if (action === "add") servers[NAME] = { command: node, args: [server, "claude"] }; else delete servers[NAME];
  data.mcpServers = servers;
  await replaceFile(path, JSON.stringify(data, null, 2) + "\n");
  say("Claude Desktop", action === "add" ? "connected. Restart Claude Desktop to see the tools" : "disconnected");
}

// ---------------- ChatGPT desktop / Codex: ~/.codex/config.toml ----------------
// Only our own table is touched: from its header up to the next table header.
const header = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/;
const quote = (value) => "'" + String(value).replaceAll("'", "") + "'"; // TOML literal string: Windows paths need no escaping

async function chatgpt() {
  const folder = process.env.CODEX_HOME || join(homedir(), ".codex");
  if (!await isDir(folder)) return say("ChatGPT", "not installed, skipped");
  const path = join(folder, "config.toml");
  const text = await isFile(path) ? await readFile(path, "utf8") : "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const kept = [], ours = [];
  let inOurs = false;
  for (const line of text.split(/\r?\n/)) {
    const table = header.exec(line)?.[1];
    if (table) inOurs = table === "mcp_servers." + NAME || table.startsWith("mcp_servers." + NAME + ".");
    (inOurs ? ours : kept).push(line);
  }
  const current = ours.some((l) => l.includes(quote(server))) && ours.some((l) => l.includes(quote(node)));
  if (action === "status") return say("ChatGPT", current ? "connected" : ours.length ? "connected to another copy of Studio Launcher" : "not connected");
  if (action === "add" && current) return say("ChatGPT", "already connected");
  if (action === "remove" && !ours.length) return say("ChatGPT", "was not connected");
  while (kept.length && !kept.at(-1).trim()) kept.pop();
  const block = ["[mcp_servers." + NAME + "]", "command = " + quote(node), "args = [" + quote(server) + ", 'chatgpt']", "startup_timeout_sec = 30"];
  const next = action === "add" ? (kept.length ? kept.join(eol) + eol + eol : "") + block.join(eol) + eol : kept.length ? kept.join(eol) + eol : "";
  await backup(path);
  await replaceFile(path, next);
  say("ChatGPT", action === "add" ? "connected. Restart ChatGPT to see the tools" : "disconnected");
}

// ---------------- Claude Code: its own command does the editing ----------------
function claudeCode() {
  const run = (args) => spawnSync("claude " + args, { shell: true, encoding: "utf8", windowsHide: true, timeout: 60000 });
  const found = spawnSync("where claude", { shell: true, encoding: "utf8", windowsHide: true });
  if (found.status !== 0) return say("Claude Code", "not installed, skipped");
  const now = run("mcp get " + NAME);
  const listed = now.status === 0;
  const current = listed && (now.stdout || "").includes(server);
  if (action === "status") return say("Claude Code", current ? "connected" : listed ? "connected to another copy of Studio Launcher" : "not connected");
  if (action === "add" && current) return say("Claude Code", "already connected");
  if (action === "remove" && !listed) return say("Claude Code", "was not connected");
  if (listed) run("mcp remove " + NAME + " -s user");
  if (action === "remove") return say("Claude Code", "disconnected");
  const added = run('mcp add --scope user ' + NAME + ' -- "' + node + '" "' + server + '" claude');
  say("Claude Code", added.status === 0 ? "connected" : "could not be connected automatically. Run:  claude mcp add --scope user " + NAME + ' -- "' + node + '" "' + server + '" claude');
}

for (const step of [claudeDesktop, chatgpt, claudeCode]) {
  try { await step(); } catch (error) { say(step.name, "skipped after an error (" + error.message + ")"); }
}
