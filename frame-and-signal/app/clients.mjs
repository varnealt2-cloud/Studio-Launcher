// One-click MCP setup for the desktop assistants.
//
// Claude Desktop reads MCP servers from claude_desktop_config.json ("mcpServers").
// ChatGPT desktop (the Codex-based app) reads them from ~/.codex/config.toml ("[mcp_servers.<name>]").
// Both files belong to the user, so every change here:
//   - keeps everything else in the file exactly as it was,
//   - writes a timestamped backup next to the file first,
//   - only ever adds, updates or removes Frame & Signal's own entry.
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { atomicWrite } from "./storage.mjs";
import { AppError } from "./youtube.mjs";

export const SERVER_NAME = "frame-and-signal";
const TOML_NAME = "frame_and_signal";
// Studio Launcher's single MCP server ("studio") carries Frame & Signal's tools too. When it is set up,
// a second, separate Frame & Signal entry would only list every tool twice.
const STUDIO_MCP = /studio-mcp\.mjs$/i;

const exists = (path) => stat(path).then((s) => s.isFile(), () => false);

/** Where Claude Desktop keeps its config. A packaged (Microsoft Store) install may keep a private copy. */
export async function claudeConfigPath() {
  if (process.env.FRAME_SIGNAL_CLAUDE_CONFIG) return process.env.FRAME_SIGNAL_CLAUDE_CONFIG;
  const roaming = process.env.APPDATA || join(homedir(), "AppData", "Roaming");
  const standard = join(roaming, "Claude", "claude_desktop_config.json");
  const packages = join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Packages");
  try {
    const { readdir } = await import("node:fs/promises");
    for (const name of await readdir(packages)) {
      if (!/^(Claude|AnthropicPBC\.Claude)_/i.test(name)) continue;
      const packaged = join(packages, name, "LocalCache", "Roaming", "Claude", "claude_desktop_config.json");
      if (await exists(packaged)) return packaged;
    }
  } catch {}
  return standard;
}

export function chatgptConfigPath() {
  if (process.env.FRAME_SIGNAL_CODEX_CONFIG) return process.env.FRAME_SIGNAL_CODEX_CONFIG;
  return join(process.env.CODEX_HOME || join(homedir(), ".codex"), "config.toml");
}

async function backup(path) {
  if (!await exists(path)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const copy = path + ".before-frame-signal-" + stamp;
  await copyFile(path, copy);
  return copy;
}

// ---------- Claude Desktop (JSON) ----------

async function readClaude(path) {
  if (!await exists(path)) return {};
  const text = (await readFile(path, "utf8")).replace(/^﻿/, "");
  if (!text.trim()) return {};
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new AppError("Claude Desktop's config file isn't valid JSON, so Frame & Signal left it alone. Fix or remove it, then try again: " + path, 409);
  }
}

async function claudeStatus(path, command, bridge) {
  const data = await readClaude(path).catch(() => null);
  const entry = data?.mcpServers?.[SERVER_NAME];
  const studio = Object.values(data?.mcpServers || {}).some((server) => Array.isArray(server?.args) && server.args.some((arg) => STUDIO_MCP.test(String(arg))));
  return { path, installed: Boolean(entry), current: Boolean(entry && entry.command === command && entry.args?.[0] === bridge && entry.args?.[1] === "claude"), studio };
}

async function installClaude(path, command, bridge) {
  const data = await readClaude(path);
  data.mcpServers = data.mcpServers && typeof data.mcpServers === "object" && !Array.isArray(data.mcpServers) ? data.mcpServers : {};
  data.mcpServers[SERVER_NAME] = { command, args: [bridge, "claude"] };
  await mkdir(dirname(path), { recursive: true });
  const saved = await backup(path);
  await atomicWrite(path, JSON.stringify(data, null, 2) + "\n");
  return saved;
}

async function removeClaude(path) {
  const data = await readClaude(path);
  if (!data.mcpServers?.[SERVER_NAME]) return null;
  const saved = await backup(path);
  delete data.mcpServers[SERVER_NAME];
  await atomicWrite(path, JSON.stringify(data, null, 2) + "\n");
  return saved;
}

// ---------- ChatGPT desktop (TOML) ----------
// Only Frame & Signal's own table is touched: everything from its header up to the next table header.

const tomlString = (value) => "'" + String(value).replaceAll("'", "") + "'"; // literal strings: no escapes needed for Windows paths
const headerRe = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/;

function tableName(line) {
  const m = headerRe.exec(line);
  return m ? m[1].replace(/\s+/g, "") : null;
}

/** Splits a TOML file into the tables that belong to Frame & Signal and the rest. */
function ourTables(text, extra = []) {
  const lines = text.split(/\r?\n/);
  const ranges = [];
  const names = [TOML_NAME, ...extra];
  let current = null;
  lines.forEach((line, i) => {
    const name = tableName(line);
    if (name === null) return;
    if (current) { current.end = i; ranges.push(current); current = null; }
    const own = names.some((server) => name === "mcp_servers." + server || name.startsWith("mcp_servers." + server + "."));
    if (own) current = { start: i, end: lines.length };
  });
  if (current) ranges.push(current);
  return { lines, ranges };
}

/** Other server tables that already point at Frame & Signal's bridge (for example one added by hand). */
function manualEntries(text) {
  const names = [];
  let section = null;
  for (const line of text.split(/\r?\n/)) {
    const name = tableName(line);
    if (name !== null) { section = name; continue; }
    if (section?.startsWith("mcp_servers.") && !section.startsWith("mcp_servers." + TOML_NAME) && /mcp-bridge\.mjs/i.test(line)) {
      const server = section.split(".")[1];
      if (!names.includes(server)) names.push(server);
    }
  }
  return names;
}

async function chatgptStatus(path, command, bridge) {
  const text = await exists(path) ? await readFile(path, "utf8").catch(() => "") : "";
  const { lines, ranges } = ourTables(text);
  const block = ranges.map((r) => lines.slice(r.start, r.end).join("\n")).join("\n");
  const current = block.includes(tomlString(command)) && block.includes(tomlString(bridge)) && /["']chatgpt["']/.test(block);
  const studio = text.split(/\r?\n/).some((line) => !/^\s*#/.test(line) && /studio-mcp\.mjs["']/i.test(line));
  return { path, installed: ranges.length > 0, current, manual: manualEntries(text), studio };
}

async function installChatGPT(path, command, bridge) {
  const original = await exists(path) ? await readFile(path, "utf8") : "";
  // Entries added by hand for the same bridge are replaced too, so ChatGPT doesn't list the tools twice.
  const { lines, ranges } = ourTables(original, manualEntries(original));
  const keep = lines.filter((_, i) => !ranges.some((r) => i >= r.start && i < r.end));
  while (keep.length && !keep.at(-1).trim()) keep.pop();
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const block = [
    "[mcp_servers." + TOML_NAME + "]",
    "command = " + tomlString(command),
    "args = [" + tomlString(bridge) + ", 'chatgpt']",
    "startup_timeout_sec = 30",
  ];
  const next = (keep.length ? keep.join(eol) + eol + eol : "") + block.join(eol) + eol;
  await mkdir(dirname(path), { recursive: true });
  const saved = await backup(path);
  await atomicWrite(path, next);
  return saved;
}

async function removeChatGPT(path) {
  if (!await exists(path)) return null;
  const original = await readFile(path, "utf8");
  const { lines, ranges } = ourTables(original, manualEntries(original));
  if (!ranges.length) return null;
  const saved = await backup(path);
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const keep = lines.filter((_, i) => !ranges.some((r) => i >= r.start && i < r.end));
  while (keep.length && !keep.at(-1).trim()) keep.pop();
  await atomicWrite(path, keep.length ? keep.join(eol) + eol : "");
  return saved;
}

// ---------- public ----------

export async function clientStatus(command, bridge) {
  const [claude, chatgpt] = await Promise.all([
    claudeStatus(await claudeConfigPath(), command, bridge),
    chatgptStatus(chatgptConfigPath(), command, bridge),
  ]);
  return { claude, chatgpt };
}

export async function installClient(client, command, bridge) {
  if (client === "claude") return { backup: await installClaude(await claudeConfigPath(), command, bridge), path: await claudeConfigPath() };
  if (client === "chatgpt") return { backup: await installChatGPT(chatgptConfigPath(), command, bridge), path: chatgptConfigPath() };
  throw new AppError("Choose a desktop assistant.");
}

export async function removeClient(client) {
  if (client === "claude") return { backup: await removeClaude(await claudeConfigPath()), path: await claudeConfigPath() };
  if (client === "chatgpt") return { backup: await removeChatGPT(chatgptConfigPath()), path: chatgptConfigPath() };
  throw new AppError("Choose a desktop assistant.");
}
