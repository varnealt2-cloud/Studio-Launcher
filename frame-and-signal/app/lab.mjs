// The Video lab and the extra research: what the app's pages call, and what assistants call through MCP.
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { basename, dirname, extname, join } from "node:path";
import { AppError } from "./youtube.mjs";
import { MEDIA_TYPES } from "./media-tools.mjs";

/** Assistant tools that need "Public research & trends". */
export const RESEARCH_TOOLS = ["get_public_video", "list_channel_videos", "search_channel_comments", "latest_uploads", "google_news", "topic_pulse", "video_moments"];
/** Assistant tools that need "Video lab". */
export const LAB_TOOLS = ["list_lab_files", "analyze_video", "transcribe_video", "get_video_frames", "make_clip", "remove_silence", "save_video"];

const maxUpload = 4 * 1024 * 1024 * 1024;
const clean = (value, limit = 200) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const words = (query) => String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
const matches = (textValue, list) => { const t = textValue.toLowerCase(); return list.every((w) => t.includes(w)); };

export function labService({ storage, pub, media, root }) {
  const uploads = join(root, "lab", "uploads");
  const files = () => Array.isArray(storage.state.lab) ? storage.state.lab : [];
  const shown = (f) => ({ id: f.id, name: f.name, sizeMB: f.sizeMB, added: f.added, folder: f.uploaded ? "Copied into Frame & Signal" : dirname(f.path) });

  function source(input) {
    if (input?.file) {
      const found = files().find((f) => f.id === input.file);
      if (!found) throw new AppError("That file is not in the Video lab. The owner adds files on the Video lab page; list_lab_files shows them.", 404);
      return { path: found.path, name: found.name };
    }
    if (clean(input?.video)) return { video: clean(input.video) };
    throw new AppError("Choose a file from the Video lab, or give a YouTube video link.");
  }

  async function register(path, name, uploaded) {
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) throw new AppError("That file was not found. Check the path: " + path, 404);
    const entry = { id: randomBytes(4).toString("hex"), name: clean(name, 160) || basename(path), path, sizeMB: Math.round(info.size / 104857.6) / 10, added: new Date().toISOString(), uploaded };
    await storage.edit((next) => { next.lab = [entry, ...(Array.isArray(next.lab) ? next.lab : []).filter((f) => f.path !== path)].slice(0, 60); });
    return entry;
  }

  /** The owner points at a file on this PC. It stays where it is. */
  async function add(input) {
    const path = clean(input, 600).replace(/^"+|"+$/g, "");
    if (!/^[A-Za-z]:[\\/]/.test(path)) throw new AppError("Paste the file's full path, for example C:\\Users\\You\\Videos\\short.mp4. (Hold Shift, right-click the file, then choose Copy as path.)");
    if (!MEDIA_TYPES.includes(extname(path).toLowerCase())) throw new AppError("Choose a video or audio file: " + MEDIA_TYPES.join(", ").replaceAll(".", ""));
    return register(path, basename(path), false);
  }

  /** The owner drops a file in through the browser. It is copied into the app's own folder. */
  async function upload(req, url) {
    const name = clean(url.searchParams.get("name"), 160).replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").trim() || "video.mp4";
    const extension = extname(name).toLowerCase();
    if (!MEDIA_TYPES.includes(extension)) throw new AppError("Choose a video or audio file.", 415);
    const expected = Number(req.headers["content-length"] || 0);
    if (expected > maxUpload) throw new AppError("Choose a file under 4 GB, or add it by its path instead.", 413);
    await mkdir(uploads, { recursive: true, mode: 0o700 });
    const saved = join(uploads, randomBytes(8).toString("hex") + extension);
    let received = 0;
    const limit = new Transform({ transform(chunk, _, done) { received += chunk.length; done(received > maxUpload ? new Error("too large") : null, chunk); } });
    try {
      await pipeline(req, limit, createWriteStream(saved + ".upload", { flags: "wx", mode: 0o600 }));
      if (!received || expected && received !== expected) throw new AppError("The upload was incomplete. Try again.");
      await rename(saved + ".upload", saved);
    } catch (error) {
      await rm(saved + ".upload", { force: true }).catch(() => {});
      throw error instanceof AppError ? error : new AppError("The upload did not finish. Try again.");
    }
    return register(saved, name, true);
  }

  async function remove(id) {
    const found = files().find((f) => f.id === id);
    if (!found) return;
    await storage.edit((next) => { next.lab = (next.lab || []).filter((f) => f.id !== id); });
    if (found.uploaded && dirname(found.path) === uploads) await rm(found.path, { force: true }).catch(() => {});
  }

  const state = async () => ({ files: files().map(shown), tools: await media.status() });
  const followed = () => (storage.state.watchlist || []).map((w) => w.channelId || w.query).filter((q) => /^UC[\w-]{22}$/.test(q) || /^@[\w.\-]{3,40}$/u.test(q) || /youtube\.com\//i.test(q));

  /** Routes used by the app's own pages. Returns undefined for a route that is not ours. */
  async function api(route, data) {
    if (route === "/api/lab/add") { await add(data.path); return state(); }
    if (route === "/api/lab/remove") { await remove(clean(data.id, 20)); return state(); }
    if (route === "/api/lab/install") {
      if (data.what === "whisper") await media.ensureWhisper(); else await media.ensureFfmpeg();
      return state();
    }
    if (route === "/api/lab/open") {
      await mkdir(media.outputDir, { recursive: true });
      spawn("explorer.exe", [media.outputDir], { detached: true, stdio: "ignore", windowsHide: false }).unref();
      return { ok: true, folder: media.outputDir };
    }
    if (route === "/api/lab/analyze") return media.analyze(source(data));
    if (route === "/api/lab/transcribe") return media.transcribe(source(data), { language: clean(data.language, 5) || "auto" });
    if (route === "/api/lab/frames") return media.frames(source(data), { count: data.count, from: data.from, to: data.to });
    if (route === "/api/lab/clip") return media.clip(source(data), { start: Number(data.start), end: Number(data.end), vertical: data.vertical });
    if (route === "/api/lab/trim") return media.removeSilence(source(data), { minSilence: data.minSilence });
    if (route === "/api/lab/save") return media.save(clean(data.video), { height: data.height });
    if (route === "/api/lab/moments") return media.moments(clean(data.video), { count: data.count, length: data.length });
    if (route === "/api/public/video") return pub.videoDetails(clean(data.video), { fresh: data.refresh === true });
    if (route === "/api/public/list") return pub.channelList(clean(data.channel, 300), { limit: data.limit, fresh: data.refresh === true });
    if (route === "/api/public/channel-comments") return pub.channelComments(clean(data.channel), { videos: data.videos, perVideo: data.perVideo, fresh: data.refresh === true });
    if (route === "/api/feed") {
      const channels = Array.isArray(data.channels) && data.channels.length ? data.channels.map((c) => clean(c)) : followed();
      if (!channels.length) return { channels: [], latest: [], empty: true };
      return pub.feed(channels, { fresh: data.refresh === true });
    }
    if (route === "/api/news") return pub.news(clean(data.query, 120), { geo: clean(data.geo, 2), days: data.days });
    if (route === "/api/pulse") return pub.pulse(clean(data.topic, 120), { geo: clean(data.geo, 2) });
    return undefined;
  }

  /** Tools assistants call. Long jobs answer within about 2.5 minutes, or say they are still working. */
  async function tool(name, args) {
    const wait = 150000;
    if (name === "get_public_video") return pub.videoDetails(args.video);
    if (name === "list_channel_videos") {
      const list = await pub.channelList(args.channel, { limit: args.limit ?? 300 });
      const q = words(args.query);
      const videos = list.videos.filter((v) => !q.length || matches(v.title, q));
      return { ...list, matching: q.length ? videos.length : undefined, videos: videos.slice(0, 500) };
    }
    if (name === "search_channel_comments") {
      const all = await pub.channelComments(args.channel, { videos: args.videos ?? 8, perVideo: 60 });
      const q = words(args.query);
      const found = all.comments.filter((c) => !q.length || matches(c.text, q));
      return { ...all, matching: found.length, comments: found.slice(0, 120) };
    }
    if (name === "latest_uploads") {
      const channels = Array.isArray(args.channels) && args.channels.length ? args.channels : followed();
      if (!channels.length) throw new AppError("Name channels (@handles), or have the owner save channels to the watchlist in Research.");
      return pub.feed(channels);
    }
    if (name === "google_news") return pub.news(args.query, { geo: args.geo, days: args.days });
    if (name === "topic_pulse") return pub.pulse(args.topic, { geo: args.geo });
    if (name === "video_moments") return media.moments(args.video, { count: args.count, length: args.clip_seconds });
    if (name === "list_lab_files") return { files: files().map(shown), tools: await media.status(), note: "The owner adds files on the Video lab page. Use a file's id as the file argument, or pass a YouTube link as video." };
    if (name === "analyze_video") {
      const r = await media.analyze(source(args), { wait });
      return r.working ? r : { ...r, cutTimes: r.cutTimes?.slice(0, 200), silenceTimes: r.silenceTimes?.slice(0, 100) };
    }
    if (name === "transcribe_video") {
      const r = await media.transcribe(source(args), { wait, language: args.language });
      if (r.working) return r;
      const from = args.from_seconds ?? 0, to = args.to_seconds ?? 86400;
      const inWindow = (x) => x.end >= from && x.start <= to;
      return { ...r, lines: r.lines.filter(inWindow).slice(0, 800), words: args.words === true ? r.words.filter(inWindow).slice(0, 1500) : undefined, text: r.text.slice(0, 20000) };
    }
    if (name === "get_video_frames") {
      const r = await media.frames(source(args), { wait, count: args.count ?? 6, from: args.from_seconds, to: args.to_seconds, width: 480 });
      if (r.working) return r;
      return { ...r, frames: r.frames.map((f) => ({ atSeconds: f.at })), mcp_images: r.frames.map((f) => ({ data: f.data, mimeType: f.mimeType })) };
    }
    if (name === "make_clip") return media.clip(source(args), { wait, start: args.start_seconds, end: args.end_seconds, vertical: args.vertical });
    if (name === "remove_silence") return media.removeSilence(source(args), { wait, minSilence: args.shortest_pause_seconds });
    if (name === "save_video") return media.save(args.video, { wait, height: args.height });
    return undefined;
  }

  return { state, api, upload, tool };
}
