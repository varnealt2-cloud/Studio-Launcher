import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export function dataDirectory() {
  if (process.env.FRAME_SIGNAL_HOME) return process.env.FRAME_SIGNAL_HOME;
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Frame and Signal", "data");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Frame and Signal");
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "frame-and-signal");
}

export function randomToken(size = 32) {
  return randomBytes(size).toString("base64url");
}

export async function readJson(path, fallback = null) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

export async function atomicWrite(path, data) {
  const temporary = path + "." + randomToken(9) + ".tmp";
  try {
    await writeFile(temporary, data, { flag: "wx", mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

const windowsPowerShell = () => join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

function dpapi(method, input) {
  const script = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; " +
    "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); " +
    "$r=[Security.Cryptography.ProtectedData]::" + method +
    "($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); " +
    "[Console]::Out.Write([Convert]::ToBase64String($r))";
  return new Promise((resolve, reject) => {
    const child = spawn(windowsPowerShell(), ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 10000 });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.resume();
    child.on("error", reject);
    child.on("close", (code) => code === 0 && output ? resolve(output.trim()) : reject(new Error("Windows could not open the Frame & Signal credential store.")));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

async function privateKey(root) {
  const path = join(root, "secrets.key");
  try {
    await writeFile(path, randomBytes(32), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  return readFile(path);
}

async function protect(root, data) {
  const text = Buffer.from(JSON.stringify(data));
  if (process.platform === "win32") return "dpapi:" + await dpapi("Protect", text.toString("base64"));
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await privateKey(root), iv);
  const encrypted = Buffer.concat([cipher.update(text), cipher.final()]);
  return "local:" + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

async function unprotect(root, data) {
  if (data.startsWith("dpapi:")) return JSON.parse(Buffer.from(await dpapi("Unprotect", data.slice(6)), "base64"));
  if (!data.startsWith("local:")) throw new Error("Unrecognized Frame & Signal credential store.");
  const bytes = Buffer.from(data.slice(6), "base64");
  const cipher = createDecipheriv("aes-256-gcm", await privateKey(root), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]));
}

export async function openStorage(root) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  await mkdir(join(root, "media"), { recursive: true, mode: 0o700 });
  const file = join(root, "workspace.json");
  const secretFile = join(root, "credentials.dat");
  const defaults = { channels: [], uploads: {}, projects: {}, reports: {}, revenue: {}, drafts: [], watchlist: [], tracked: {}, grants: {}, uses: {}, settings: {}, lab: [] };
  let state = { ...defaults, ...await readJson(file, {}) };
  let credentials = { key: "", accounts: {} };
  try {
    credentials = await unprotect(root, await readFile(secretFile, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  let awaitingWrite = Promise.resolve();
  function serialized(run) {
    const step = awaitingWrite.then(run);
    awaitingWrite = step.catch(() => {});
    return step;
  }

  return {
    get state() { return state; },
    get credentials() { return credentials; },
    edit(change) {
      return serialized(async () => {
        const next = structuredClone(state);
        const result = change(next);
        await atomicWrite(file, JSON.stringify(next));
        state = next;
        return result;
      });
    },
    changeCredentials(change) {
      return serialized(async () => {
        const next = structuredClone(credentials);
        change(next);
        await atomicWrite(secretFile, await protect(root, next));
        credentials = next;
      });
    },
  };
}
