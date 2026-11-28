// End-to-end tests: the real Frame & Signal server, a fake Google, a throwaway data folder,
// and throwaway Claude / ChatGPT config files. Nothing here touches real accounts or real configs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fakeGoogle, fakePublic, fakeYtDlp, A, B, PUBLIC } from "./fake-google.mjs";

const appDir = fileURLToPath(new URL("../app/", import.meta.url));
let root, app, cookie, configDir;
const googleLog = [];

const CLIENT = { installed: { client_id: "123-test.apps.googleusercontent.com", client_secret: "test-secret", redirect_uris: ["http://localhost"] } };

async function call(path, data) {
  const headers = { Cookie: cookie };
  if (data !== undefined) Object.assign(headers, { "Content-Type": "application/json", Origin: app.origin, "X-Frame-Signal": "desktop" });
  const res = await fetch(app.origin + path, { method: data === undefined ? "GET" : "POST", headers, body: data === undefined ? undefined : JSON.stringify(data), redirect: "manual" });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function signIn(channelId, client = CLIENT) {
  const start = await call("/api/youtube/connect", client ? { client } : {});
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const google = new URL(start.body.url);
  assert.equal(google.origin, "https://accounts.google.com");
  assert.match(google.searchParams.get("scope"), /yt-analytics-monetary\.readonly/);
  assert.equal(google.searchParams.get("code_challenge_method"), "S256");
  const back = await fetch(app.origin + "/?state=" + google.searchParams.get("state") + "&code=" + channelId, { headers: { Cookie: cookie }, redirect: "manual" });
  assert.equal(back.status, 303);
  return decodeURIComponent(back.headers.get("location"));
}

function bridge(client, messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(appDir, "mcp-bridge.mjs"), client], { env: { ...process.env, FRAME_SIGNAL_HOME: root }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.on("error", reject);
    child.on("close", () => resolve(out.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))));
    child.stdin.end(messages.map((m, i) => JSON.stringify({ jsonrpc: "2.0", id: i + 1, ...m })).join("\n") + "\n");
  });
}
const tool = (name, args = {}) => ({ method: "tools/call", params: { name, arguments: args } });
const toolResult = (reply) => reply.result.isError ? { error: reply.result.content[0].text } : reply.result.structuredContent;

before(async () => {
  root = await mkdtemp(join(tmpdir(), "fs-test-"));
  configDir = await mkdtemp(join(tmpdir(), "fs-config-"));
  process.env.FRAME_SIGNAL_CLAUDE_CONFIG = join(configDir, "claude_desktop_config.json");
  process.env.FRAME_SIGNAL_CODEX_CONFIG = join(configDir, "config.toml");
  const { createApp } = await import("../app/server.mjs");
  app = await createApp({ root, transport: fakePublic(fakeGoogle({ log: googleLog })), launch: false, publicRunner: fakeYtDlp() });
  const launch = await fetch(app.url, { redirect: "manual" });
  cookie = launch.headers.get("set-cookie").split(";")[0];
});

after(async () => {
  await app?.close();
  await rm(root, { recursive: true, force: true });
  await rm(configDir, { recursive: true, force: true });
});

test("a fresh install has no demo data: only Local drafts until a channel is connected", async () => {
  const state = await call("/api/state");
  assert.equal(state.status, 200);
  assert.equal(state.body.version, "1.0.0");
  assert.deepEqual(state.body.channels.map((c) => c.id), ["drafts"]);
  assert.equal(state.body.clientSaved, false);
  const demo = await call("/api/videos", { channel: "sample-held" });
  assert.equal(demo.status, 404);
  const asset = await fetch(app.origin + "/assets/radio.mp4", { headers: { Cookie: cookie } });
  assert.equal(asset.status, 404);
});

test("a wrong client file is refused before anything is sent to Google", async () => {
  const r = await call("/api/youtube/connect", { client: { web: { client_id: "nope" } } });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Desktop app/);
  const none = await call("/api/youtube/connect", {});
  assert.equal(none.status, 400);
  assert.match(none.body.error, /client JSON/);
});

test("signing in connects a channel and saves the Google client", async () => {
  const notice = await signIn(A);
  assert.match(notice, /Connected Channel A/);
  const state = (await call("/api/state")).body;
  assert.equal(state.clientSaved, true);
  assert.deepEqual(state.channels.map((c) => c.id), [A, "drafts"]);
  assert.equal(state.channels[0].revenueAccess, true);
  // The credentials file is encrypted: no token or secret is readable on disk.
  const raw = await readFile(join(root, "credentials.dat"), "utf8");
  assert.ok(!raw.includes("test-secret") && !raw.includes("rt-" + A));
  const workspace = await readFile(join(root, "workspace.json"), "utf8");
  assert.ok(!workspace.includes("test-secret") && !workspace.includes("rt-" + A));
});

test("a second channel is added without choosing the client file again, and both stay saved", async () => {
  const notice = await signIn(B, null);
  assert.match(notice, /Connected Channel B/);
  const state = (await call("/api/state")).body;
  assert.deepEqual(state.channels.map((c) => c.id), [A, B, "drafts"]);
});

test("each channel's uploads load from its own account", async () => {
  const a = await call("/api/videos", { channel: A, fresh: true });
  assert.deepEqual(a.body.videos.map((v) => v.id), ["aaaaaaaaaa1", "aaaaaaaaaa2"]);
  const b = await call("/api/videos", { channel: B, fresh: true });
  assert.deepEqual(b.body.videos.map((v) => v.id), ["bbbbbbbbbb1"]);
});

test("channel analytics load for a date range", async () => {
  const r = await call("/api/report", { channel: A, start: "2026-10-01", end: "2026-10-28" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.report.start, "2026-10-01");
  assert.equal(r.body.report.traffic[0].insightTrafficSourceType, "SHORTS");
});

test("revenue loads for a monetized channel, with RPM and top earning videos", async () => {
  const r = await call("/api/revenue", { channel: A, start: "2026-10-01", end: "2026-10-28" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rev = r.body.revenue;
  assert.equal(rev.metrics.estimatedRevenue, 3.75);
  assert.equal(rev.metrics.estimatedAdRevenue, 3);
  assert.equal(rev.metrics.views, 750);
  assert.equal(rev.metrics.rpm, 5); // 3.75 / 750 * 1000
  assert.equal(rev.currency, "USD");
  assert.deepEqual(rev.days.map((d) => d.revenue), [1.5, 2.25]);
  assert.equal(rev.videos[0].id, "aaaaaaaaaa2");
  assert.equal(rev.videos[0].title, "Video aaaaaaaaaa2");
  // Cached afterwards
  const cached = await call("/api/revenue", { channel: A, start: "2026-10-01", end: "2026-10-28", cached: true });
  assert.equal(cached.body.revenue.id, rev.id);
});

test("revenue for a channel outside the Partner Program explains why, instead of failing silently", async () => {
  const r = await call("/api/revenue", { channel: B, start: "2026-10-01", end: "2026-10-28" });
  assert.equal(r.status, 403);
  assert.match(r.body.error, /Partner Program/);
});

test("all channels' revenue can be compared, one failing channel doesn't hide the others", async () => {
  const r = await call("/api/revenue/all", { start: "2026-10-01", end: "2026-10-28" });
  assert.equal(r.status, 200);
  const byId = Object.fromEntries(r.body.rows.map((row) => [row.channel.id, row]));
  assert.equal(byId[A].revenue.metrics.estimatedRevenue, 3.75);
  assert.match(byId[B].error, /Partner Program/);
});

test("revenue is refused for samples and drafts", async () => {
  const r = await call("/api/revenue", { channel: "drafts", start: "2026-10-01", end: "2026-10-28" });
  assert.equal(r.status, 400);
});

test("saved channels: a scanned channel can be saved to the watchlist once", async () => {
  const first = await call("/api/watchlist", { query: "@othercreator", label: "Other Creator", channelId: PUBLIC });
  assert.equal(first.body.watchlist[0].channelId, PUBLIC);
  const again = await call("/api/watchlist", { query: "@othercreator", label: "Other Creator", channelId: PUBLIC });
  assert.equal(again.body.watchlist.length, 1);
  await call("/api/watchlist", { query: "@othercreator", remove: true });
});

test("one-click setup writes Claude's config, keeps other servers, and makes a backup", async () => {
  const path = process.env.FRAME_SIGNAL_CLAUDE_CONFIG;
  await writeFile(path, JSON.stringify({ mcpServers: { "remotion-studio": { command: "node", args: ["x.js"] } }, theme: "dark" }));
  const r = await call("/api/assistants/install", { client: "claude" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const data = JSON.parse(await readFile(path, "utf8"));
  assert.deepEqual(data.mcpServers["remotion-studio"], { command: "node", args: ["x.js"] });
  assert.equal(data.theme, "dark");
  assert.equal(data.mcpServers["frame-and-signal"].args[1], "claude");
  assert.match(data.mcpServers["frame-and-signal"].args[0], /mcp-bridge\.mjs$/);
  assert.ok((await readdir(configDir)).some((f) => f.startsWith("claude_desktop_config.json.before-frame-signal-")));
  const state = (await call("/api/state")).body;
  assert.equal(state.assistants.installs.claude.current, true);
  // Removing takes out only Frame & Signal.
  await call("/api/assistants/install", { client: "claude", remove: true });
  const after = JSON.parse(await readFile(path, "utf8"));
  assert.ok(!after.mcpServers["frame-and-signal"] && after.mcpServers["remotion-studio"]);
});

test("Claude setup refuses to touch a broken config file", async () => {
  const path = process.env.FRAME_SIGNAL_CLAUDE_CONFIG;
  await writeFile(path, "{ not json");
  const r = await call("/api/assistants/install", { client: "claude" });
  assert.equal(r.status, 409);
  assert.equal(await readFile(path, "utf8"), "{ not json");
  await writeFile(path, "{}");
});

test("one-click setup writes ChatGPT's TOML, replaces a hand-added copy, keeps everything else", async () => {
  const path = process.env.FRAME_SIGNAL_CODEX_CONFIG;
  const original = [
    'model = "gpt"',
    "",
    "[mcp_servers.ghidra]",
    'url = "http://127.0.0.1:8080/mcp"',
    "",
    "[mcp_servers.frame_-_signal]",
    "enabled = true",
    "command = 'C:\\x\\node.exe'",
    "args = ['C:\\x\\mcp-bridge.mjs', \"chatgpt\"]",
    "",
    "[windows]",
    'sandbox = "unelevated"',
    "",
  ].join("\r\n");
  await writeFile(path, original);
  const r = await call("/api/assistants/install", { client: "chatgpt" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const text = await readFile(path, "utf8");
  assert.match(text, /\[mcp_servers\.ghidra\]\r\nurl = "http:\/\/127\.0\.0\.1:8080\/mcp"/);
  assert.match(text, /\[windows\]\r\nsandbox = "unelevated"/);
  assert.match(text, /^model = "gpt"/);
  assert.ok(!text.includes("frame_-_signal"), "hand-added duplicate is replaced");
  assert.equal(text.match(/\[mcp_servers\.frame_and_signal\]/g).length, 1);
  assert.match(text, /args = \['.+mcp-bridge\.mjs', 'chatgpt'\]/);
  assert.ok(text.includes("\r\n"), "keeps Windows line endings");
  // Installing twice doesn't duplicate it.
  await call("/api/assistants/install", { client: "chatgpt" });
  assert.equal((await readFile(path, "utf8")).match(/\[mcp_servers\.frame_and_signal\]/g).length, 1);
  const state = (await call("/api/state")).body;
  assert.equal(state.assistants.installs.chatgpt.current, true);
  await call("/api/assistants/install", { client: "chatgpt", remove: true });
  const removed = await readFile(path, "utf8");
  assert.ok(!removed.includes("frame_and_signal") && removed.includes("[mcp_servers.ghidra]") && removed.includes("[windows]"));
});

test("assistants: one grant shares several channels and the bridge answers about each", async () => {
  const g = await call("/api/assistants", { client: "claude", channels: [A, B], timeline: true, analytics: true, revenue: true });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  const replies = await bridge("claude", [
    { method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
    { method: "tools/list" },
    tool("list_channels"),
    tool("find_videos", { query: "video" }),
    tool("get_revenue", { channel_id: A, start: "2026-10-01", end: "2026-10-28" }),
    tool("get_revenue", { channel_id: B, start: "2026-10-01", end: "2026-10-28" }),
    tool("get_channel_summary", { channel_id: B, start: "2026-10-01", end: "2026-10-28" }),
    tool("get_video_metrics", { video_id: "bbbbbbbbbb1", start: "2026-10-01", end: "2026-10-28" }),
    tool("get_revenue", {}),
  ]);
  const names = replies[1].result.tools.map((t) => t.name);
  assert.ok(names.includes("get_revenue") && names.includes("get_channel_summary"));
  assert.deepEqual(toolResult(replies[2]).channels.map((c) => c.id), [A, B]);
  assert.deepEqual(toolResult(replies[3]).videos.map((v) => v.channelId).sort(), [A, A, B]);
  assert.equal(toolResult(replies[4]).revenue.metrics.estimatedRevenue, 3.75);
  assert.match(toolResult(replies[5]).error, /Partner Program/);
  assert.equal(toolResult(replies[6]).channel.id, B);
  assert.equal(toolResult(replies[7]).channel.id, B, "the video's own channel is used");
  assert.match(toolResult(replies[8]).error, /Several channels are shared/);
  const state = (await call("/api/state")).body;
  assert.equal(state.assistants.grants.claude.lastTool, "get_video_metrics", "the last successful read is recorded");
});

test("assistants: channels and permissions that weren't shared stay out of reach", async () => {
  await call("/api/assistants", { client: "chatgpt", channels: [A], timeline: true, analytics: true, revenue: false });
  const replies = await bridge("chatgpt", [
    tool("list_channels"),
    tool("get_channel_summary", { channel_id: B }),
    tool("get_video_metrics", { video_id: "bbbbbbbbbb1" }),
    tool("get_revenue", { channel_id: A }),
  ]);
  assert.deepEqual(toolResult(replies[0]).channels.map((c) => c.id), [A]);
  assert.match(toolResult(replies[1]).error, /outside the channel/);
  assert.match(toolResult(replies[2]).error, /outside the channel/);
  assert.match(toolResult(replies[3]).error, /Revenue is not shared/);
});

test("disconnecting one assistant leaves the other working", async () => {
  await call("/api/assistants", { client: "chatgpt", revoke: true });
  const chat = await bridge("chatgpt", [tool("list_channels")]);
  assert.match(toolResult(chat[0]).error, /grant access/i);
  const claude = await bridge("claude", [tool("list_channels")]);
  assert.equal(toolResult(claude[0]).channels.length, 2);
});

test("disconnecting a channel removes it from assistant grants but keeps the rest", async () => {
  const r = await call("/api/youtube/disconnect", { channel: B });
  assert.equal(r.status, 200);
  const state = (await call("/api/state")).body;
  assert.deepEqual(state.channels.map((c) => c.id), [A, "drafts"]);
  assert.deepEqual(state.assistants.grants.claude.channelIds, [A]);
  const claude = await bridge("claude", [tool("list_channels")]);
  assert.deepEqual(toolResult(claude[0]).channels.map((c) => c.id), [A]);
});

test("the API refuses requests from other web pages", async () => {
  const res = await fetch(app.origin + "/api/revenue", { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: "https://evil.example", "X-Frame-Signal": "desktop" }, body: "{}" });
  assert.equal(res.status, 403);
  const noCookie = await fetch(app.origin + "/api/state");
  assert.equal(noCookie.status, 403);
});

test("every interface script parses as a browser module", async () => {
  const { execFileSync } = await import("node:child_process");
  for (const file of ["ui.js", "visual.js", "evidence.js"]) {
    const source = await readFile(join(appDir, "public", file));
    execFileSync(process.execPath, ["--input-type=module", "--check"], { input: source });
  }
});

test("revenue maths: RPM overall, per day, per format and per video are exact", async () => {
  const r = (await call("/api/revenue", { channel: A, start: "2026-09-01", end: "2026-09-28" })).body.revenue;
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " ≠ " + b);
  // Overall: 3.75 / 750 × 1000 = 5.00; monetized playbacks 400 of 750 views
  close(r.metrics.rpm, 5);
  close(r.metrics.monetizedRate, 400 / 750);
  // Breakdown: 3.75 total = 3.00 ads + 0.75 Premium + 0 other
  close(r.metrics.otherRevenue, 0);
  // Per day: 1.50/300 and 2.25/450 → both RPM 5.00, and they add up to the total
  assert.deepEqual(r.days.map((d) => [d.revenue, d.views]), [[1.5, 300], [2.25, 450]]);
  r.days.forEach((d) => close(d.rpm, 5));
  assert.equal(r.checks.matches, true);
  close(r.checks.difference, 0);
  // Per format: Shorts 2.75/650 → 4.2308; long videos 1.00/100 → 10.00; shares 73.3% / 26.7%
  const f = Object.fromEntries(r.formats.map((x) => [x.type, x]));
  close(f.Shorts.rpm, 2.75 / 650 * 1000);
  close(f["Long videos"].rpm, 10);
  close(f.Shorts.share + f["Long videos"].share, 1);
  assert.equal(r.formats[0].type, "Shorts", "highest earning format first");
  // Per video: 2.50/500 → 5.00 and 1.25/250 → 5.00, with format labels
  assert.deepEqual(r.videos.map((v) => [v.id, v.type]), [["aaaaaaaaaa2", "Shorts"], ["aaaaaaaaaa1", "Long videos"]]);
  r.videos.forEach((v) => close(v.rpm, 5));
});

test("revenue maths: combined RPM across channels is weighted by views, not averaged", async () => {
  const all = (await call("/api/revenue/all", { start: "2026-09-01", end: "2026-09-28" })).body;
  assert.equal(all.totals.channels, 1);
  assert.equal(all.totals.revenue, 3.75);
  assert.equal(all.totals.views, 750);
  assert.equal(all.totals.rpm, 5);
});

test("revenue maths: when Google refuses the format split, days and videos still add up", async () => {
  const { YouTube } = await import("../app/youtube.mjs");
  const storage = { credentials: { accounts: { [A]: { client_id: "1-x.apps.googleusercontent.com", client_secret: "s", access: "at-" + A + "-1", refresh: "rt-" + A, expires: Date.now() + 3600e3 } } }, changeCredentials: async () => {} };
  const yt = new YouTube(storage, fakeGoogle({ noSplit: true }));
  const r = await yt.revenue({ id: A, title: "Channel A" }, { start: "2026-09-01", end: "2026-09-28" });
  assert.deepEqual(r.formats, []);
  assert.deepEqual(r.days.map((d) => d.revenue), [1.5, 2.25]);
  assert.equal(r.checks.matches, true);
  assert.equal(r.videos.length, 2);
  assert.equal(r.metrics.rpm, 5);
});

test("RPM helper refuses to divide by zero views", async () => {
  const { rpm, contentType } = await import("../app/youtube.mjs");
  assert.equal(rpm(1, 0), null);
  assert.equal(rpm(null, 100), null);
  assert.equal(rpm(0, 100), 0);
  assert.equal(contentType("SHORTS"), "Shorts");
  assert.equal(contentType("videoOnDemand"), "Long videos");
  assert.equal(contentType("LIVE_STREAM"), "Live");
});

test("the theme choice is saved", async () => {
  assert.equal((await call("/api/state")).body.theme, "system");
  assert.equal((await call("/api/settings", { theme: "dark" })).status, 200);
  assert.equal((await call("/api/state")).body.theme, "dark");
  assert.equal((await call("/api/settings", { theme: "purple" })).status, 400);
  await call("/api/settings", { theme: "system" });
});

// ---------------- Public research (no sign-in): yt-dlp, Google Trends, suggestions, Toolbox ----------------
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " ≠ " + b);

test("channel scan: exact numbers, outliers against the median, crowded upload days, growth snapshot", async () => {
  const r = await call("/api/public/channel", { channel: "@somecreator", limit: 20 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = r.body;
  assert.equal(s.channel.title, "Some Creator");
  assert.equal(s.channel.subscribers, 777);
  assert.equal(s.shorts.count, 5);
  assert.equal(s.longs.count, 1);
  // Shorts views 1000, 5000, 1500, 200, 1200 → median 1200
  assert.equal(s.shorts.medianViews, 1200);
  const by = Object.fromEntries(s.videos.map((v) => [v.id, v]));
  near(by.sssssssssa2.outlier, 5000 / 1200);
  near(by.sssssssssa4.outlier, 200 / 1200);
  near(by.lllllllllb1.outlier, 1);
  near(by.sssssssssa2.likeRate, 100 / 5000);
  near(s.shorts.likeRate, (20 + 100 + 30 + 4 + 25) / (1000 + 5000 + 1500 + 200 + 1200));
  assert.equal(by.sssssssssa2.format, "Short");
  assert.equal(by.sssssssssa2.published, "2026-11-11");
  assert.deepEqual(s.busiestDays, [["2026-11-11", 4]]);
  assert.equal(s.history.length, 1);
  assert.equal(s.history[0].subscribers, 777);
});

test("channel scan: bad input and unknown channels give clear errors", async () => {
  assert.equal((await call("/api/public/channel", { channel: "not a channel" })).status, 400);
  const missing = await call("/api/public/channel", { channel: "@nobody" });
  assert.equal(missing.status, 404);
  assert.match(missing.body.error, /could not find/i);
});

test("public transcript: json3 captions become timed lines; empty events are skipped", async () => {
  const t = (await call("/api/public/transcript", { video: "https://www.youtube.com/shorts/sssssssssa2" })).body;
  assert.equal(t.source, "Automatic captions");
  assert.equal(t.language, "en-orig");
  assert.deepEqual(t.cues.map((c) => [c.start, c.end, c.text]), [[0, 2, "They called it impossible."], [2, 4.5, "Then it held."]]);
});

test("public comments: top-level only, creator replies flagged", async () => {
  const c = (await call("/api/public/comments", { video: "sssssssssa2", max: 50 })).body;
  assert.deepEqual(c.comments.map((x) => x.author), ["@fan", "@somecreator"]);
  assert.equal(c.comments[1].creator, true);
  assert.equal(c.total, 2);
});

test("YouTube search without a key", async () => {
  const r = (await call("/api/public/search", { query: "blackout", count: 5 })).body;
  assert.equal(r.videos[0].id, "sssssssssa2");
  assert.equal(r.videos[0].format, "Short");
});

test("Google Trends: averages leave out the unfinished last period; related searches per term", async () => {
  const t = (await call("/api/trends", { keywords: ["animation", "cartoon"], time: "today 3-m", geo: "us" })).body;
  assert.equal(t.geo, "US");
  assert.equal(t.property, "youtube");
  assert.equal(t.points.length, 4);
  assert.equal(t.points[3].partial, true);
  near(t.averages[0], (40 + 100 + 60) / 3);
  near(t.averages[1], (10 + 20 + 30) / 3);
  assert.deepEqual(t.related.map((r) => r.rising[0].label), ["+450%", "+450%"]);
  assert.equal(t.related[1].top[0].query, "cartoon top");
  assert.equal((await call("/api/trends", { keywords: ["x"], geo: "USA!" })).status, 400);
  assert.equal((await call("/api/trends", { keywords: ["x"], time: "forever" })).status, 400);
});

test("Trending now: items, traffic and news links; unsafe links are dropped", async () => {
  const n = (await call("/api/trends/now", { geo: "US" })).body;
  assert.equal(n.items[0].title, "big storm");
  assert.equal(n.items[0].traffic, "200K+");
  assert.equal(n.items[0].news[0].url, "https://news.example/storm");
  assert.deepEqual(n.items[1].news, []);
});

test("keyword ideas: seed plus a–z and how/why expansions, no duplicates", async () => {
  const k = (await call("/api/keywords", { seed: "blackout" })).body;
  const ideas = k.ideas.map((i) => i.idea);
  assert.equal(new Set(ideas).size, ideas.length);
  assert.ok(ideas.includes("blackout explained") && ideas.includes("blackout z 2026") && ideas.includes("why blackout"));
  const plain = (await call("/api/keywords", { seed: "blackout", expand: false })).body;
  assert.equal(plain.ideas.length, 3);
});

test("Toolbox: 50 vetted repos, and a refresh pulls live numbers from GitHub", async () => {
  const state = (await call("/api/state")).body;
  assert.equal(state.toolbox.items.length, 50);
  assert.equal(new Set(state.toolbox.items.map((i) => i.repo)).size, 50);
  assert.ok(state.toolbox.items.every((i) => i.stars > 0 && i.updated >= "2025-09" && i.why && i.category));
  assert.equal(state.toolbox.items.filter((i) => i.status === "built-in").map((i) => i.repo).sort().join(), "FFmpeg/FFmpeg,ggml-org/whisper.cpp,yt-dlp/ejs,yt-dlp/yt-dlp");
  // Nothing is an add-on to install by hand: every card has a label the app knows and says where its job lives.
  assert.ok(state.toolbox.items.every((i) => state.statusLabels[i.status] && i.use), "every Toolbox card is built in somewhere");
  assert.ok(!state.toolbox.items.some((i) => ["optional", "mcp"].includes(i.status)));
  const fresh = (await call("/api/toolbox/refresh", {})).body.toolbox;
  assert.ok(fresh.items.every((i) => i.stars === 4242 && i.live));
});

test("yt-dlp is only used when its download matches the published SHA-256", async () => {
  const { PublicTools } = await import("../app/public-tools.mjs");
  const { createHash } = await import("node:crypto");
  const bytes = Buffer.from("pretend yt-dlp binary");
  const good = createHash("sha256").update(bytes).digest("hex");
  const sums = good + "  yt-dlp.exe\n" + "0".repeat(64) + "  yt-dlp_x86.exe\n";
  const transport = async (url) => {
    if (String(url).endsWith("/releases/latest")) return new Response(JSON.stringify({ tag_name: "2099.01.01" }), { status: 200 });
    if (String(url).endsWith("/SHA2-256SUMS")) return new Response(sums, { status: 200 });
    return new Response(bytes, { status: 200 });
  };
  const dir = await mkdtemp(join(tmpdir(), "fs-ytdlp-"));
  const tools = new PublicTools({ runtimeDir: dir, transport, arch: "x64" });
  await assert.rejects(tools.install("2026.11.23", "yt-dlp.exe", "f".repeat(64)), /did not match/);
  assert.equal((await tools.status()).installed, false);
  const updated = await tools.update();
  assert.equal(updated.version, "2099.01.01");
  assert.equal(updated.updated, true);
  assert.deepEqual(await readFile(updated.path), bytes);
  assert.equal((await tools.status()).installed, true);
  await rm(dir, { recursive: true, force: true });
});

test("MCP: public research and trends tools answer through the bridge, and respect the permission", async () => {
  await call("/api/assistants", { client: "chatgpt", channels: [A], research: true });
  const replies = await bridge("chatgpt", [
    { method: "tools/list" },
    tool("scan_public_channel", { channel: "@somecreator", limit: 10 }),
    tool("google_trends", { keywords: ["animation", "cartoon"], time: "today 3-m" }),
    tool("keyword_ideas", { seed: "blackout", expand: false }),
    tool("trending_now", { geo: "US" }),
    tool("get_public_transcript", { video: "sssssssssa2", to_seconds: 1 }),
    tool("get_public_comments", { video: "sssssssssa2", query: "1965" }),
    tool("search_youtube", { query: "blackout" }),
    tool("google_trends", { keywords: "animation" }),
  ]);
  const names = replies[0].result.tools.map((t) => t.name);
  for (const n of ["scan_public_channel", "google_trends", "keyword_ideas", "trending_now", "get_public_transcript", "get_public_comments", "search_youtube"]) assert.ok(names.includes(n), n);
  assert.equal(toolResult(replies[1]).channel.subscribers, 777);
  near(toolResult(replies[2]).averages[1], 20);
  assert.equal(toolResult(replies[3]).ideas.length, 3);
  assert.equal(toolResult(replies[4]).items[0].title, "big storm");
  assert.deepEqual(toolResult(replies[5]).cues.map((c) => c.text), ["They called it impossible."]);
  assert.deepEqual(toolResult(replies[6]).comments.map((c) => c.author), ["@fan"]);
  assert.equal(toolResult(replies[7]).videos.length, 1);
  assert.match(toolResult(replies[8]).error, /Invalid argument: keywords/);
  await call("/api/assistants", { client: "chatgpt", channels: [A], research: false });
  const off = await bridge("chatgpt", [tool("google_trends", { keywords: ["x"] })]);
  assert.match(toolResult(off[0]).error, /turned off/);
  await call("/api/assistants", { client: "chatgpt", revoke: true });
});

// ---------------- Speed: caching, parallel readers, progress, revalidation ----------------
test("scans: videos are read by several readers at once, saved results are reused, Refresh reads again", async () => {
  const { PublicTools } = await import("../app/public-tools.mjs");
  const dir = await mkdtemp(join(tmpdir(), "fs-cache-"));
  const log = [];
  const tools = new PublicTools({ runtimeDir: dir, cacheDir: join(dir, "cache"), transport: fakePublic(), runner: fakeYtDlp(log) });
  const detailCalls = () => log.filter((args) => args.includes("-j")).length;
  const first = await tools.channelScan("@somecreator", { limit: 20 });
  assert.equal(first.cached, undefined);
  assert.equal(first.videos.length, 6);
  assert.equal(detailCalls(), 3, "6 videos are split across 3 readers");
  assert.equal(tools.progress, null, "progress is cleared when the scan ends");
  const calls = log.length;
  const again = await tools.channelScan("@somecreator", { limit: 20 });
  assert.equal(again.cached, true);
  assert.ok(Date.parse(again.cachedAt) <= Date.now());
  assert.deepEqual(again.videos, first.videos);
  assert.equal(log.length, calls, "a saved result needs no yt-dlp call");
  // A bigger scan lists the channel again but reuses the videos it read a moment ago.
  await tools.channelScan("@somecreator", { limit: 50 });
  assert.equal(detailCalls(), 3);
  // Refresh reads everything again.
  const fresh = await tools.channelScan("@somecreator", { limit: 20, fresh: true });
  assert.equal(fresh.cached, undefined);
  assert.equal(detailCalls(), 6);
  // A new session (app restart) still has the saved result on disk.
  const later = new PublicTools({ runtimeDir: dir, cacheDir: join(dir, "cache"), transport: fakePublic(), runner: async () => { throw new Error("should not be called"); } });
  assert.equal((await later.channelScan("@somecreator", { limit: 20 })).cached, true);
  // Clean-up removes saved files older than the given age (here: all of them).
  assert.equal((await readdir(join(dir, "cache"))).length, 2);
  assert.equal(await later.prune(-60000), 2);
  assert.equal((await readdir(join(dir, "cache"))).length, 0);
  await rm(dir, { recursive: true, force: true });
});

test("two identical requests at the same moment share one fetch; empty results are not saved", async () => {
  const { PublicTools } = await import("../app/public-tools.mjs");
  let fetches = 0;
  const base = fakePublic();
  const tools = new PublicTools({ runtimeDir: tmpdir(), transport: async (url, options) => { if (String(url).includes("/trends/api/explore")) fetches++; return base(url, options); }, runner: fakeYtDlp() });
  const [a, b] = await Promise.all([tools.trends({ keywords: ["animation"] }), tools.trends({ keywords: ["animation"] })]);
  assert.equal(fetches, 1);
  assert.deepEqual(a.points, b.points);
  assert.equal((await tools.trends({ keywords: ["Animation"] })).cached, true, "the saved result ignores capital letters");
  assert.equal(fetches, 1);
  await tools.trends({ keywords: ["animation"], fresh: true });
  assert.equal(fetches, 2);
  // keep() refuses empty results, so a failed lookup is asked again next time.
  let made = 0;
  await tools.cached("empty", 60000, async () => { made++; return { items: [] }; }, { keep: (v) => v.items.length > 0 });
  await tools.cached("empty", 60000, async () => { made++; return { items: [] }; }, { keep: (v) => v.items.length > 0 });
  assert.equal(made, 2);
});

test("scan progress is reported while idle as nothing, and static files revalidate with 304", async () => {
  assert.deepEqual((await call("/api/progress")).body, { progress: null });
  const first = await fetch(app.origin + "/ui.js", { headers: { Cookie: cookie } });
  assert.equal(first.status, 200);
  const etag = first.headers.get("etag");
  assert.ok(etag);
  await first.arrayBuffer();
  const second = await fetch(app.origin + "/ui.js", { headers: { Cookie: cookie, "If-None-Match": etag } });
  assert.equal(second.status, 304);
  const changed = await fetch(app.origin + "/ui.js", { headers: { Cookie: cookie, "If-None-Match": '"other"' } });
  assert.equal(changed.status, 200);
  await changed.arrayBuffer();
});

// ---------------- Launcher: background start, clean stop, closed-tab detection ----------------
test("a launcher stops the app with the session secret; a wrong secret is refused", async () => {
  const { createApp } = await import("../app/server.mjs");
  const dir = await mkdtemp(join(tmpdir(), "fs-stop-"));
  const second = await createApp({ root: dir, transport: fakePublic(), launch: false, publicRunner: fakeYtDlp() });
  const session = JSON.parse(await readFile(join(dir, "session.json"), "utf8"));
  const stop = (secret) => fetch(second.origin + "/stop", { method: "POST", headers: { "x-frame-signal-session": secret } });
  assert.equal((await stop("wrong")).status, 403);
  assert.equal((await fetch(second.origin + "/stop", { headers: { "x-frame-signal-session": session.secret } })).status, 403, "GET never stops the app");
  assert.equal((await stop(session.secret)).status, 200);
  await new Promise((done) => setTimeout(done, 400));
  await assert.rejects(readFile(join(dir, "session.json"), "utf8"), "the session file is removed");
  await assert.rejects(fetch(second.origin + "/health", { headers: { "x-frame-signal-session": session.secret } }));
  await rm(dir, { recursive: true, force: true });
});

test("started with --background the real app prints no secret, answers /health and exits on /stop", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fs-bg-"));
  const child = spawn(process.execPath, [join(appDir, "server.mjs"), "--background"], { env: { ...process.env, FRAME_SIGNAL_HOME: dir }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const exited = new Promise((done) => child.on("close", done));
  let session = null;
  for (let i = 0; i < 80 && !session; i++) {
    await new Promise((done) => setTimeout(done, 100));
    session = await readFile(join(dir, "session.json"), "utf8").then(JSON.parse, () => null);
  }
  assert.ok(session, "session.json appears: " + out);
  const health = await fetch("http://127.0.0.1:" + session.port + "/health", { headers: { "x-frame-signal-session": session.secret } });
  const answer = await health.json();
  if (answer.version !== "1.0.0") child.kill(); // never leave a stray app behind a failed check
  assert.deepEqual(answer, { running: true, version: "1.0.0" });
  assert.ok(!out.includes(session.secret) && !out.includes("/launch"), "the launch link is not written to the log");
  await fetch("http://127.0.0.1:" + session.port + "/stop", { method: "POST", headers: { "x-frame-signal-session": session.secret } });
  const code = await Promise.race([exited, new Promise((done) => setTimeout(() => done("still running"), 6000))]);
  if (code === "still running") child.kill();
  assert.equal(code, 0);
  await rm(dir, { recursive: true, force: true });
});

test("the connect guide links every Google step and the page tells a closed app from a live one", async () => {
  const ui = await readFile(join(appDir, "public", "ui.js"), "utf8");
  for (const part of ["projectcreate", "flows/enableapi?apiid=youtube.googleapis.com,youtubeanalytics.googleapis.com", "Set up my YouTube channels in Frame & Signal.", "auth/branding", "auth/audience", "auth/clients", "Publish app", "Desktop app"]) {
    assert.ok(ui.includes(part), part);
  }
  assert.ok(ui.includes('document.title = "Frame & Signal (closed)"'));
  assert.ok(ui.includes('" · Frame & Signal"'));
});
