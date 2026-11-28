// Tests for the Video lab (FFmpeg, Whisper), the extra public research and their MCP tools.
// The real server runs with stand-in programs and a stand-in internet, in a throwaway folder.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseScores, detectCuts, parseSilences, keepSegments, pacing, captionLines, toSrt, toVtt, replayPeaks, safeName, FFMPEG_PINNED, WHISPER_PINNED, WHISPER_MODEL } from "../app/media-tools.mjs";
import { parseChannelFeed, parseNews } from "../app/public-extra.mjs";
import { TOOLBOX, STATUS_LABELS, currentLabels } from "../app/toolbox.mjs";
import { tools, prompts, checkArguments } from "../app/mcp-tools.mjs";
import { clientStatus } from "../app/clients.mjs";

const appDir = fileURLToPath(new URL("../app/", import.meta.url));
const VIDEO = "abcdEFGH123", CHANNEL = "UCeeeeeeeeeeeeeeeeeeeeee";
let root, out, app, cookie, clip;
const ran = []; // every stand-in program call: [tool, args]

// ---------------- stand-ins ----------------
const scores = () => {
  const lines = [];
  for (let i = 0; i < 600; i++) {
    const t = i / 30;
    const cut = [60, 165, 360].includes(i); // cuts at 2.0 s, 5.5 s and 12.0 s
    lines.push("frame:" + i + " pts:" + i * 512 + " pts_time:" + t.toFixed(4), "lavfi.scene_score=" + (cut ? "0.210000" : i === 300 ? "0.040000" : "0.002000"));
  }
  return lines.join("\n");
};
const WORDS = [[0, 300, " Six"], [300, 700, " giant"], [700, 1200, " bridges"], [1200, 1400, " in"], [1400, 1700, " six"], [1700, 2100, " days."], [2900, 3300, " But"], [3300, 3700, " here's"], [3700, 3900, " the"], [3900, 4400, " thing."], [9000, 9400, " [BLANK_AUDIO]"]];

function mediaRunner(tool, args) {
  ran.push([tool, args]);
  const line = args.join(" ");
  if (tool === "ffprobe") return { stdout: JSON.stringify({ format: { duration: "20.000", size: "2097152", bit_rate: "800000" },
    streams: [{ codec_type: "video", codec_name: "h264", width: 1080, height: 1920, avg_frame_rate: "30/1" }, { codec_type: "audio", codec_name: "aac", channels: 2 }] }) };
  if (tool === "whisper") return { stdout: JSON.stringify({ result: { language: "en" }, transcription: WORDS.map(([from, to, text]) => ({ offsets: { from, to }, text })) }) };
  if (line.includes("metadata=print")) return { stdout: scores() };
  if (line.includes("silencedetect")) return { stderr: "[silencedetect @ 1] silence_start: 3\n[silencedetect @ 1] silence_end: 4.5 | silence_duration: 1.5\n[silencedetect @ 1] silence_start: 10\n[silencedetect @ 1] silence_end: 11 | silence_duration: 1\n" +
    (line.includes("ebur128") ? "[Parsed_ebur128_1 @ 2] Summary:\n\n  Integrated loudness:\n    I:         -16.8 LUFS\n    Threshold: -27.0 LUFS\n\n  True peak:\n    Peak:       -1.2 dBFS\n" : "") };
  return {};
}

const INFO = { id: VIDEO, title: "6 Bridges in 6 Days: Who Did It? #shorts", description: "What happened. #bridges #tech", channel: "Example Channel", channel_id: CHANNEL, uploader_id: "@ExampleChannel", channel_follower_count: 38,
  timestamp: 1795000000, duration: 41, view_count: 1037, like_count: 25, comment_count: 3, tags: ["bridges", "golden gate bridge"], categories: ["Science & Technology"], language: "en",
  formats: [{ vcodec: "avc1", width: 1080, height: 1920, fps: 24 }, { vcodec: "none", acodec: "mp4a" }], subtitles: {}, automatic_captions: { en: [{ ext: "json3", url: "https://captions.test/en" }] },
  chapters: [{ title: "The bridges", start_time: 0, end_time: 300 }, { title: "Who did it", start_time: 300, end_time: 600 }],
  heatmap: Array.from({ length: 100 }, (_, i) => ({ start_time: i * 6, end_time: i * 6 + 6, value: i === 0 ? 1 : i === 55 ? 0.9 : i === 80 ? 0.6 : 0.1 })) };

function publicRunner(args) {
  const target = args[args.length - 1];
  if (args.includes("-o")) { ran.push(["yt-dlp", args]); return ""; }
  if (target.includes("/results?")) return JSON.stringify({ entries: [{ id: VIDEO, title: "Fresh upload", channel: "Example Channel", view_count: 900, duration: 41, url: "https://www.youtube.com/shorts/" + VIDEO }] });
  if (target.includes("/playlist?list=")) return JSON.stringify({ title: "My playlist", channel: "Example Channel", entries: [{ id: VIDEO, title: "In the list", duration: 400, view_count: 12 }] });
  if (/\/(shorts|videos|streams)$/.test(target)) return JSON.stringify({ channel: "Example Channel", channel_id: CHANNEL, channel_follower_count: 38,
    entries: target.endsWith("/shorts") ? [{ id: VIDEO, title: "6 Bridges in 6 Days", duration: 41, view_count: 1000 }] : target.endsWith("/videos") ? [{ id: "aaaaaaaaaaa", title: "A long one", duration: 600, view_count: 5000 }] : [] });
  return JSON.stringify({ ...INFO, duration: target.includes("longvideo00") ? 600 : INFO.duration, id: target.includes("longvideo00") ? "longvideo00" : VIDEO });
}

const FEED = '<?xml version="1.0"?><feed><title>Example Channel</title><entry><yt:videoId>' + VIDEO + '</yt:videoId><title>6 Bridges &amp; more</title><link rel="alternate" href="https://www.youtube.com/shorts/' + VIDEO +
  '"/><published>2026-11-18T21:08:16+00:00</published><media:group><media:community><media:starRating count="25" average="5.00"/><media:statistics views="1037"/></media:community></media:group></entry></feed>';
const NEWS = '<rss><channel><item><title>Bitcoin climbs again - Example Times</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Fri, 27 Nov 2026 10:00:00 GMT</pubDate><source url="https://example.com">Example Times</source></item></channel></rss>';
const reply = (body, type = "application/json") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200, headers: { "Content-Type": type } });

async function transport(url) {
  const u = String(url);
  if (u.includes("/feeds/videos.xml")) return reply(FEED, "application/xml");
  if (u.includes("news.google.com/rss/search")) return reply(NEWS, "application/xml");
  if (u.includes("sponsor.ajay.app/api/branding")) return reply({ titles: [{ title: "Six bridges, zero builders", votes: 7, locked: false, original: false }, { title: "Original", original: true }] });
  if (u.includes("sponsor.ajay.app/api/skipSegments")) return reply([{ segment: [30.04, 41], category: "selfpromo", votes: 3 }]);
  if (u.includes("captions.test")) return reply({ events: [{ tStartMs: 325000, dDurationMs: 2000, segs: [{ utf8: "this is the replayed part" }] }] });
  if (u.includes("hn.algolia.com")) return reply({ hits: [{ title: "Bridge post-mortem", points: 120, num_comments: 40, created_at: "2026-11-20T10:00:00Z", objectID: "1" }] });
  if (u.includes("reddit.com")) return new Response("blocked", { status: 403 });
  return new Response("{}", { status: 404 });
}

async function call(path, data, raw = null) {
  const headers = { Cookie: cookie };
  if (data !== undefined || raw) Object.assign(headers, { "Content-Type": raw ? "video/mp4" : "application/json", Origin: app.origin, "X-Frame-Signal": "desktop" });
  const res = await fetch(app.origin + path, { method: data === undefined && !raw ? "GET" : "POST", headers, body: raw || (data === undefined ? undefined : JSON.stringify(data)), redirect: "manual" });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function mcp(file, client, messages, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, client], { env: { ...process.env, FRAME_SIGNAL_HOME: root, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let text = "";
    child.stdout.on("data", (d) => { text += d; });
    child.on("error", reject);
    child.on("close", () => resolve(text.split("\n").filter(Boolean).map((l) => JSON.parse(l))));
    for (const [i, m] of messages.entries()) child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i + 1, ...m }) + "\n");
    child.stdin.end();
  });
}
const toolCall = (name, args) => ({ method: "tools/call", params: { name, arguments: args } });
const INIT = { method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } };

before(async () => {
  root = await mkdtemp(join(tmpdir(), "fs-lab-"));
  out = join(root, "finished");
  const { createApp } = await import("../app/server.mjs");
  app = await createApp({ root: join(root, "data"), transport, launch: false, publicRunner, mediaRunner, outputDir: out, runtimeDir: join(root, "runtime") });
  root = join(root, "data");
  cookie = (await fetch(app.url, { redirect: "manual" })).headers.get("set-cookie").split(";")[0];
  clip = join(root, "my short.mp4");
  await writeFile(clip, "not really a video");
});
after(async () => { await app.close(); await rm(join(root, ".."), { recursive: true, force: true }); });

// ---------------- the measuring maths ----------------
test("cuts are frames that change far more than their neighbours, not frames above a fixed level", () => {
  const rows = parseScores(scores());
  assert.equal(rows.length, 600);
  assert.deepEqual(detectCuts(rows), [2, 5.5, 12]);
  // a fast pan: every frame changes a lot, so none stands out and none is called a cut
  assert.deepEqual(detectCuts(Array.from({ length: 90 }, (_, i) => ({ t: i / 30, score: 0.12 }))), []);
  // a two-frame transition counts once, at its stronger frame
  assert.deepEqual(detectCuts([...Array.from({ length: 40 }, (_, i) => ({ t: i / 30, score: 0.001 })), { t: 1.34, score: 0.15 }, { t: 1.37, score: 0.19 }, ...Array.from({ length: 40 }, (_, i) => ({ t: 1.4 + i / 30, score: 0.001 }))]), [1.37]);
  const p = pacing([2, 5.5, 12], 20);
  assert.deepEqual([p.cuts, p.shots, p.averageShotSeconds, p.longestShotSeconds, p.cutsInFirst3Seconds, p.cutsInFirst10Seconds, p.firstCutAt, p.cutsPerMinute], [3, 4, 5, 8, 1, 2, 2, 9]);
});

test("silences become the parts to keep, with a breath left around speech", () => {
  const silences = parseSilences("silence_start: 3\nsilence_end: 4.5 | x\nsilence_start: 10\nsilence_end: 11\nsilence_start: 19.2\n", 20);
  assert.deepEqual(silences, [{ start: 3, end: 4.5 }, { start: 10, end: 11 }, { start: 19.2, end: 20 }]);
  const keep = keepSegments(silences, 20);
  assert.deepEqual(keep, [{ start: 0, end: 3.08 }, { start: 4.42, end: 10.08 }, { start: 10.92, end: 19.28 }]);
  assert.ok(Math.abs(keep.reduce((s, k) => s + k.end - k.start, 0) - 17.1) < 1e-9);
  // silence at the very start and the very end leaves no sliver behind
  assert.deepEqual(keepSegments([{ start: 0, end: 1 }, { start: 9, end: 10 }], 10), [{ start: 0.92, end: 9.08 }]);
});

test("words become caption lines and valid SRT and WebVTT", () => {
  const words = WORDS.slice(0, 10).map(([a, b, text]) => ({ start: a / 1000, end: b / 1000, text }));
  const lines = captionLines(words);
  assert.deepEqual(lines.map((l) => l.text), ["Six giant bridges in six days.", "But here's the thing."]);
  assert.deepEqual([lines[0].start, lines[0].end, lines[1].start], [0, 2.1, 2.9]);
  assert.equal(toSrt(lines), "1\n00:00:00,000 --> 00:00:02,100\nSix giant bridges in six days.\n\n2\n00:00:02,900 --> 00:00:04,400\nBut here's the thing.\n");
  assert.ok(toVtt(lines).startsWith("WEBVTT\n\n00:00:00.000 --> 00:00:02.100\n"));
  assert.ok(captionLines([{ start: 0, end: 1, text: "a".repeat(30) }, { start: 1, end: 2, text: "b".repeat(30) }]).length === 2, "long lines wrap at 42 characters");
});

test("most-replayed peaks skip the always-replayed start and never overlap", () => {
  const peaks = replayPeaks(INFO.heatmap, 600, { count: 3, length: 30 });
  assert.deepEqual(peaks.slice(0, 2).map((p) => [p.start, p.end, p.replayScore]), [[318, 348, 90], [468, 498, 60]]);
  assert.ok(peaks.every((p, i) => peaks.every((q, j) => i === j || Math.abs(p.start - q.start) >= 30)));
  assert.deepEqual(replayPeaks([], 600), []);
});

test("file names are safe on Windows, and the pinned downloads carry real SHA-256 fingerprints", () => {
  assert.equal(safeName('6 Bridges: "Who?" <did> it/again|now*'), "6 Bridges Who did it again now");
  assert.equal(safeName("CON"), "video");
  assert.equal(safeName("  ...  "), "video");
  for (const hash of [FFMPEG_PINNED.sha256, WHISPER_MODEL.sha256, ...Object.values(WHISPER_PINNED.files).map((f) => f.sha256)]) assert.match(hash, /^[a-f0-9]{64}$/);
  assert.match(FFMPEG_PINNED.url, /^https:\/\/github\.com\/GyanD\/codexffmpeg\/releases\/download\//);
  assert.match(WHISPER_PINNED.base, /^https:\/\/github\.com\/ggml-org\/whisper\.cpp\/releases\/download\//);
  assert.match(WHISPER_MODEL.url, /^https:\/\/huggingface\.co\/ggerganov\/whisper\.cpp\//);
});

test("feeds and news are read from their XML", () => {
  assert.deepEqual(parseChannelFeed(FEED), [{ id: VIDEO, title: "6 Bridges & more", published: "2026-11-18T21:08:16.000Z", views: 1037, likes: 25, format: "Short" }]);
  assert.deepEqual(parseNews(NEWS), [{ title: "Bitcoin climbs again", source: "Example Times", published: "2026-11-27T10:00:00.000Z", url: "https://news.google.com/rss/articles/abc" }]);
});

// ---------------- the Video lab through the app ----------------
test("the owner adds a file by its path; bad paths are refused in plain words", async () => {
  assert.match((await call("/api/lab/add", { path: "short.mp4" })).body.error, /full path/);
  assert.match((await call("/api/lab/add", { path: "C:\\Windows\\System32\\cmd.exe" })).body.error, /video or audio file/);
  assert.equal((await call("/api/lab/add", { path: join(root, "missing.mp4") })).status, 404);
  const added = await call("/api/lab/add", { path: '"' + clip + '"' }); // Windows "Copy as path" adds the quotes
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.deepEqual(added.body.files.map((f) => f.name), ["my short.mp4"]);
  assert.ok(added.body.tools.ffmpeg.installed && added.body.tools.whisper.installed && added.body.tools.outputDir === out);
  const state = (await call("/api/state")).body;
  assert.equal(state.lab.files.length, 1);
  assert.ok(!JSON.stringify(state.lab).includes(clip), "the page gets the folder, never more than it shows");
});

test("a file dropped in through the browser is copied into the app and can be removed again", async () => {
  const up = await call("/api/lab/upload?name=" + encodeURIComponent("take 2.mp4"), undefined, Buffer.from("video bytes"));
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.deepEqual(up.body.lab.files.map((f) => f.name), ["take 2.mp4", "my short.mp4"]);
  assert.equal((await call("/api/lab/upload?name=notes.txt", undefined, Buffer.from("x"))).status, 415);
  const after = await call("/api/lab/remove", { id: up.body.file });
  assert.deepEqual(after.body.files.map((f) => f.name), ["my short.mp4"]);
});

test("measuring a video reports cuts, pacing, silence and loudness against YouTube's level", async () => {
  const id = (await call("/api/state")).body.lab.files[0].id;
  const r = (await call("/api/lab/analyze", { file: id })).body;
  assert.deepEqual([r.durationSeconds, r.width, r.height, r.shape, r.framesPerSecond], [20, 1080, 1920, "vertical", 30]);
  assert.deepEqual(r.cutTimes, [2, 5.5, 12]);
  assert.deepEqual([r.pacing.cuts, r.pacing.averageShotSeconds, r.pacing.cutsInFirst3Seconds], [3, 5, 1]);
  assert.deepEqual([r.sound.silences, r.sound.silentSeconds, r.sound.silentShare, r.sound.longestSilenceSeconds, r.sound.loudnessLUFS, r.sound.truePeakDb], [2, 2.5, 12.5, 1.5, -16.8, -1.2]);
  assert.match(r.sound.youtubeNote, /Quieter than YouTube's -14 LUFS level by 2\.8 dB/);
  const calls = ran.filter(([tool]) => tool === "ffmpeg").length;
  await call("/api/lab/analyze", { file: id });
  assert.equal(ran.filter(([tool]) => tool === "ffmpeg").length, calls, "the same file is not measured twice");
});

test("transcribing gives caption lines, the first 3 seconds, words per minute and saved caption files", async () => {
  const id = (await call("/api/state")).body.lab.files[0].id;
  const r = (await call("/api/lab/transcribe", { file: id })).body;
  assert.deepEqual(r.lines.map((l) => l.text), ["Six giant bridges in six days.", "But here's the thing."]);
  assert.equal(r.hook, "Six giant bridges in six days. But here's");
  assert.deepEqual([r.wordCount, r.wordsPerMinute, r.language], [10, 30, "en"]);
  assert.ok(!r.text.includes("BLANK_AUDIO"));
  assert.equal(await readFile(join(out, "my short.srt"), "utf8"), toSrt(r.lines));
  assert.ok((await readFile(join(out, "my short.vtt"), "utf8")).startsWith("WEBVTT"));
  const whisper = ran.find(([tool]) => tool === "whisper")[1];
  assert.ok(whisper.includes("-sow") && whisper.includes("-ml") && whisper.includes("-oj"));
});

test("a clip is cut and reframed to 9:16; silence removal keeps only the spoken parts", async () => {
  const id = (await call("/api/state")).body.lab.files[0].id;
  const made = (await call("/api/lab/clip", { file: id, start: 2, end: 8, vertical: "crop" })).body;
  assert.equal(made.saved, join(out, "my short 00m02s short.mp4"));
  const args = ran.filter(([tool, a]) => tool === "ffmpeg" && a.includes(made.saved)).pop()[1];
  assert.deepEqual([args[args.indexOf("-ss") + 1], args[args.indexOf("-t") + 1]], ["2", "6"]);
  assert.match(args[args.indexOf("-vf") + 1], /crop=.*scale=1080:1920/);
  const blur = (await call("/api/lab/clip", { file: id, start: 0, end: 5, vertical: "blur" })).body;
  assert.match(ran.filter(([tool, a]) => tool === "ffmpeg" && a.includes(blur.saved)).pop()[1].join(" "), /boxblur.*overlay/);
  assert.match((await call("/api/lab/clip", { file: id, start: 5, end: 5.2 })).body.error, /half a second/);
  assert.equal((await call("/api/lab/clip", { file: id, start: 12, end: 700 })).body.toSeconds, 20, "an end past the video means the end of the video");
  assert.match((await call("/api/lab/clip", { file: id, start: 700, end: 800 })).body.error, /half a second/);
  const tight = (await call("/api/lab/trim", { file: id })).body;
  assert.deepEqual([tight.originalSeconds, tight.newSeconds, tight.removedSeconds, tight.cuts], [20, 17.82, 2.18, 2]);
  const trim = ran.filter(([tool, a]) => tool === "ffmpeg" && a.includes(tight.saved)).pop()[1];
  assert.match(trim[trim.indexOf("-af") + 1], /^aselect='between\(t,0,3\.08\)\+between\(t,4\.42,10\.08\)\+between\(t,10\.92,20\)',asetpts/);
});

test("frames come back as pictures; a public video is fetched through yt-dlp with FFmpeg merging it", async () => {
  const id = (await call("/api/state")).body.lab.files[0].id;
  const r = (await call("/api/lab/frames", { file: id, count: 4 })).body;
  assert.deepEqual(r.frames.map((f) => f.at), [2.5, 7.5, 12.5, 17.5]);
  assert.ok(r.frames.every((f) => f.mimeType === "image/jpeg" && f.data));
  const failed = await call("/api/lab/analyze", { video: "https://www.youtube.com/shorts/" + VIDEO });
  assert.equal(failed.status, 502, "the stand-in yt-dlp makes no file, and the app says so instead of pretending");
  const fetchArgs = ran.find(([tool]) => tool === "yt-dlp")[1];
  assert.ok(fetchArgs.includes("--ffmpeg-location") && fetchArgs[fetchArgs.indexOf("-S") + 1].startsWith("res:720"), "vertical Shorts are fetched by their shorter side");
});

// ---------------- more public research ----------------
test("every detail of a video comes with DeArrow titles and SponsorBlock segments", async () => {
  const d = (await call("/api/public/video", { video: VIDEO })).body;
  assert.deepEqual([d.views, d.likes, d.comments, d.likeRate, d.format, d.durationSeconds], [1037, 25, 3, 2.41, "Short", 41]);
  assert.deepEqual(d.hashtags, ["#shorts", "#bridges", "#tech"]);
  assert.deepEqual(d.picture, { width: 1080, height: 1920, framesPerSecond: 24, shape: "vertical" });
  assert.deepEqual(d.community.dearrowTitles, [{ title: "Six bridges, zero builders", votes: 7, locked: false }]);
  assert.deepEqual(d.community.sponsorSegments, [{ kind: "selfpromo", start: 30, end: 41, votes: 3 }]);
  assert.ok(d.mostReplayed && d.captions.automatic && d.chapters.length === 2);
});

test("the whole channel is listed across Shorts, videos and live streams; playlists too", async () => {
  const list = (await call("/api/public/list", { channel: "@examplechannel" })).body;
  assert.deepEqual([list.kind, list.count, list.shorts, list.longVideos, list.liveStreams, list.channelId], ["channel", 2, 1, 1, 0, CHANNEL]);
  const playlist = (await call("/api/public/list", { channel: "https://www.youtube.com/playlist?list=PL1234567890abcdef" })).body;
  assert.deepEqual([playlist.kind, playlist.title, playlist.videos[0].title], ["playlist", "My playlist", "In the list"]);
  assert.match((await call("/api/public/list", { channel: "not a channel" })).body.error, /channel .* or a playlist link/);
});

test("followed channels, news and the 30-day pulse read real feeds, and a refusing source says so", async () => {
  const feed = (await call("/api/feed", { channels: [CHANNEL] })).body;
  assert.deepEqual(feed.latest.map((v) => [v.id, v.views, v.channel]), [[VIDEO, 1037, "Example Channel"]]);
  assert.equal((await call("/api/feed", {})).body.empty, true, "an empty watchlist is not an error");
  const news = (await call("/api/news", { query: "bitcoin", days: 3 })).body;
  assert.deepEqual([news.items.length, news.items[0].source, news.days], [1, "Example Times", 3]);
  const pulse = (await call("/api/pulse", { topic: "bridges" })).body;
  assert.equal(pulse.youtube.videos[0].title, "Fresh upload");
  assert.equal(pulse.hackerNews.stories[0].points, 120);
  assert.equal(pulse.news.headlines.length, 1);
  assert.match(pulse.reddit.error, /Reddit did not answer/);
  assert.deepEqual(pulse.x, { available: false, why: "X (Twitter) no longer has a free public search, so it is not read." });
});

test("most-replayed moments carry what is said there and the chapter they fall in", async () => {
  const m = (await call("/api/lab/moments", { video: "longvideo00", count: 2 })).body;
  assert.deepEqual(m.moments.map((x) => [x.start, x.end, x.replayScore, x.chapter]), [[318, 348, 90, "Who did it"], [468, 498, 60, "Who did it"]]);
  assert.equal(m.moments[0].said, "this is the replayed part");
});

// ---------------- assistants ----------------
test("the tool list is complete, typed, and marks which tools save files", () => {
  assert.equal(tools.length, 28);
  for (const name of ["get_public_video", "list_channel_videos", "search_channel_comments", "latest_uploads", "google_news", "topic_pulse", "video_moments", "list_lab_files", "analyze_video", "transcribe_video", "get_video_frames", "make_clip", "remove_silence", "save_video"]) {
    assert.ok(tools.some((t) => t.name === name), name);
  }
  assert.deepEqual(tools.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name).sort(), ["make_clip", "remove_silence", "save_video", "transcribe_video"]);
  assert.throws(() => checkArguments("make_clip", { file: "ab12", start_seconds: 1 }), /end_seconds/);
  assert.throws(() => checkArguments("make_clip", { file: "ab12", start_seconds: 1, end_seconds: 5, vertical: "sideways" }), /vertical/);
  assert.throws(() => checkArguments("latest_uploads", { channels: Array(30).fill("@x") }), /channels/);
  assert.equal(prompts.length, 3);
});

test("through MCP: lab tools need the Video lab permission, frames arrive as pictures, prompts are offered", async () => {
  const bridge = join(root, "mcp", "mcp-bridge.mjs");
  await call("/api/assistants", { client: "chatgpt", channels: ["drafts"], research: true, lab: false });
  let r = await mcp(bridge, "chatgpt", [INIT, toolCall("list_lab_files", {}), toolCall("google_news", { query: "bitcoin" })]);
  assert.match(r[1].result.content[0].text, /Video lab is turned off/);
  assert.equal(JSON.parse(r[2].result.content[0].text).items.length, 1);
  await call("/api/assistants", { client: "chatgpt", channels: ["drafts"], research: false, lab: true });
  r = await mcp(bridge, "chatgpt", [INIT, toolCall("topic_pulse", { topic: "bridges" })]);
  assert.match(r[1].result.content[0].text, /Public research and trends are turned off/);

  await call("/api/assistants", { client: "chatgpt", channels: ["drafts"], research: true, lab: true });
  r = await mcp(bridge, "chatgpt", [INIT, { method: "tools/list" }, toolCall("list_lab_files", {}), { method: "prompts/list" }, { method: "prompts/get", params: { name: "channel_audit", arguments: { channel: "@examplechannel" } } }]);
  assert.ok(r[0].result.capabilities.prompts);
  assert.equal(r[1].result.tools.length, 28);
  const file = JSON.parse(r[2].result.content[0].text).files[0];
  assert.equal(file.name, "my short.mp4");
  assert.deepEqual(r[3].result.prompts.map((p) => p.name), ["channel_audit", "topic_research", "shorts_from_video"]);
  assert.match(r[4].result.messages[0].content.text, /@examplechannel.*scan_public_channel/);

  r = await mcp(bridge, "chatgpt", [INIT, toolCall("get_video_frames", { file: file.id, count: 3 }), toolCall("analyze_video", { file: file.id }), toolCall("transcribe_video", { file: file.id, to_seconds: 2.5 }),
    toolCall("make_clip", { file: file.id, start_seconds: 1, end_seconds: 6, vertical: "blur" }), toolCall("analyze_video", { file: "nope" }), toolCall("video_moments", { video: "longvideo00" })]);
  const frames = r[1].result;
  assert.deepEqual(frames.content.map((c) => c.type), ["text", "image", "image", "image"]);
  assert.ok(!frames.content[0].text.includes("mcp_images") && !("mcp_images" in frames.structuredContent));
  assert.deepEqual(JSON.parse(frames.content[0].text).frames.map((f) => f.atSeconds), [3.33, 10, 16.67]);
  assert.equal(JSON.parse(r[2].result.content[0].text).pacing.cuts, 3);
  const spoken = JSON.parse(r[3].result.content[0].text);
  assert.deepEqual([spoken.lines.length, spoken.words], [1, undefined]);
  assert.ok(JSON.parse(r[4].result.content[0].text).saved.startsWith(out), "clips are saved only in the output folder");
  assert.ok(r[5].result.isError && /not in the Video lab/.test(r[5].result.content[0].text));
  assert.ok(JSON.parse(r[6].result.content[0].text).moments.length >= 2);
  const state = (await call("/api/state")).body;
  assert.equal(state.assistants.grants.chatgpt.lastTool, "video_moments");
});

test("an older grant without a Video lab choice follows its research permission", async () => {
  const server = await readFile(join(appDir, "server.mjs"), "utf8");
  assert.ok(server.includes("!(grant.lab ?? grant.research)"), "no Video lab choice saved (an older grant) means: same as public research");
  const bridge = join(root, "mcp", "mcp-bridge.mjs");
  await call("/api/assistants", { client: "claude", channels: ["drafts"], research: true, lab: false });
  const r = await mcp(bridge, "claude", [INIT, toolCall("list_lab_files", {})]);
  assert.match(r[1].result.content[0].text, /Video lab is turned off/, "an explicit no is respected");
});

// ---------------- Toolbox and the single Studio MCP ----------------
test("every Toolbox card says where its job is built in, also for a Toolbox saved by an older version", () => {
  assert.equal(TOOLBOX.length, 50);
  assert.ok(TOOLBOX.every((t) => STATUS_LABELS[t.status] && t.use && t.why));
  assert.deepEqual(Object.keys(STATUS_LABELS).filter((k) => /optional|^mcp$/.test(k)), []);
  const old = [{ repo: "FFmpeg/FFmpeg", status: "optional", why: "old text", stars: 5 }, { repo: "someone/unknown", status: "optional" }];
  const now = currentLabels(old);
  assert.deepEqual([now[0].status, now[0].stars, now[0].use], ["built-in", 5, "Video lab"]);
  assert.deepEqual(now[1], old[1]);
});

test("the Assistants page recognises Studio Launcher's single MCP in Claude's and ChatGPT's settings", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fs-studio-"));
  const claude = join(dir, "claude.json"), codex = join(dir, "config.toml");
  await writeFile(claude, JSON.stringify({ mcpServers: { studio: { command: "C:\\node.exe", args: ["C:\\launcher\\mcp\\studio-mcp.mjs", "claude"] } } }));
  await writeFile(codex, "[mcp_servers.studio]\ncommand = 'C:\\node.exe'\nargs = ['C:\\launcher\\mcp\\studio-mcp.mjs', 'chatgpt']\n");
  Object.assign(process.env, { FRAME_SIGNAL_CLAUDE_CONFIG: claude, FRAME_SIGNAL_CODEX_CONFIG: codex });
  let status = await clientStatus("C:\\node.exe", "C:\\bridge.mjs");
  assert.deepEqual([status.claude.studio, status.claude.installed, status.chatgpt.studio, status.chatgpt.installed], [true, false, true, false]);
  await writeFile(claude, JSON.stringify({ mcpServers: { other: { command: "x", args: ["y.mjs"] } } }));
  await writeFile(codex, "# args = ['C:\\launcher\\mcp\\studio-mcp.mjs']\n[mcp_servers.other]\ncommand = 'x'\n");
  status = await clientStatus("C:\\node.exe", "C:\\bridge.mjs");
  assert.deepEqual([status.claude.studio, status.chatgpt.studio], [false, false]);
  delete process.env.FRAME_SIGNAL_CLAUDE_CONFIG; delete process.env.FRAME_SIGNAL_CODEX_CONFIG;
  await rm(dir, { recursive: true, force: true });
  const ui = await readFile(join(appDir, "public", "ui.js"), "utf8");
  assert.ok(ui.includes("Connected through Studio Launcher") && ui.includes('["lab", "Video lab"]'));
  await mkdir(dir, { recursive: true }).then(() => rm(dir, { recursive: true, force: true }));
});
