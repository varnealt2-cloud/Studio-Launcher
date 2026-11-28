// Runs Frame & Signal on an empty data folder (first launch), with the fake Google. Prints the launch URL.
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeGoogle } from "./fake-google.mjs";
process.env.FRAME_SIGNAL_CLAUDE_CONFIG = join(tmpdir(), "fs-fresh-claude.json");
process.env.FRAME_SIGNAL_CODEX_CONFIG = join(tmpdir(), "fs-fresh-codex.toml");
const { createApp } = await import("../app/server.mjs");
const app = await createApp({ root: await mkdtemp(join(tmpdir(), "fs-fresh-")), transport: fakeGoogle(), launch: false });
console.log("URL " + app.url);
