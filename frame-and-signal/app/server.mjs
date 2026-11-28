import http from "node:http";
import { createHash, timingSafeEqual, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { access, copyFile, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDirectory, openStorage, readJson, atomicWrite, randomToken } from "./storage.mjs";
import { AppError, YouTube, defaultWindow, reportWindow, isVideoId } from "./youtube.mjs";
import { checkArguments } from "./mcp-tools.mjs";
import { clientStatus, installClient, removeClient } from "./clients.mjs";
import { PublicTools, channelUrl } from "./public-tools.mjs";
import "./public-extra.mjs";
import { homedir } from "node:os";
import { MediaTools } from "./media-tools.mjs";
import { labService, RESEARCH_TOOLS, LAB_TOOLS } from "./lab.mjs";
import { TOOLBOX, TOOLBOX_CHECKED, STATUS_LABELS, refreshToolbox, currentLabels } from "./toolbox.mjs";

const appDir = dirname(fileURLToPath(import.meta.url));
const publicDir = join(appDir, "public");
const version = "1.0.0";
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://i.ytimg.com https://i9.ytimg.com https://*.ytimg.com https://*.ggpht.com; font-src 'self'; media-src 'self' blob:; connect-src 'self'; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";
const contentTypes = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mcpb": "application/octet-stream" };
const maxJSON = 1024 * 1024;
const maxMedia = 2 * 1024 * 1024 * 1024;
const maximumAge = 30 * 24 * 60 * 60 * 1000;
const clients = ["claude", "chatgpt"];
// Unpublished renders and notes live in their own workspace next to the connected channels.
const DRAFTS = { id: "drafts", title: "Local drafts", handle: "", description: "Your renders and story notes before they are published.", draft: true, stats: {} };
const outOfScope = () => new AppError("This item is outside the channel you approved for this assistant.", 403);
const hash = (input) => createHash("sha256").update(input).digest("hex");
const clean = (value, limit = 200) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const time = (value, d = 0) => Number.isFinite(value) && value >= 0 && value <= 86400 ? value : d;
const fresh = (stamp) => typeof stamp === "string" && Number.isFinite(Date.parse(stamp)) && Date.now() - Date.parse(stamp) < maximumAge;
const mediaName = (id) => /^([a-f\d-]{36})\.(mp4|webm|mov)$/.test(id);

function matching(stored, input) {
  if (typeof stored !== "string" || typeof input !== "string") return false;
  const a = Buffer.from(stored), b = Buffer.from(input);
  return a.length === b.length && timingSafeEqual(a, b);
}

function json(res, result, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(result));
}

function redirect(res, to, headers = {}) {
  res.writeHead(303, { Location: to, "Cache-Control": "no-store", ...headers });
  res.end();
}

async function body(req) {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new AppError("Send JSON for this request.", 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxJSON) throw new AppError("The request is too large.", 413);
    chunks.push(chunk);
  }
  try {
    const result = JSON.parse(Buffer.concat(chunks));
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error();
    return result;
  } catch {
    throw new AppError("Enter a valid JSON object.");
  }
}

async function serveFile(req, res, path, type, { download = "", cache = false, revalidate = false } = {}) {
  const file = await stat(path).catch(() => null);
  if (!file?.isFile()) throw new AppError("This file is unavailable.", 404);
  const etag = '"' + file.size.toString(36) + "-" + Math.round(file.mtimeMs).toString(36) + '"';
  const range = req.headers.range;
  if (revalidate && !range && req.headers["if-none-match"] === etag) {
    res.writeHead(304, { ETag: etag, "Cache-Control": "no-cache" });
    res.end();
    return;
  }
  const headers = { "Content-Type": type, "Content-Length": file.size, "Accept-Ranges": "bytes", "Cache-Control": revalidate ? "no-cache" : cache ? "private, max-age=3600" : "no-store" };
  if (revalidate) headers.ETag = etag;
  if (download) headers["Content-Disposition"] = 'attachment; filename="' + download + '"';
  let start = 0, end = file.size - 1, status = 200;
  if (type.startsWith("video/") && range) {
    const span = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (span && (span[1] || span[2])) {
      start = span[1] ? Number(span[1]) : Math.max(0, file.size - Number(span[2]));
      end = span[1] && span[2] ? Math.min(end, Number(span[2])) : end;
    }
    if (!span || start > end || start >= file.size) {
      res.writeHead(416, { "Content-Range": "bytes */" + file.size });
      res.end();
      return;
    }
    headers["Content-Range"] = "bytes " + start + "-" + end + "/" + file.size;
    headers["Content-Length"] = end - start + 1;
    status = 206;
  }
  res.writeHead(status, headers);
  if (req.method === "HEAD" || !file.size) {
    res.end();
    return;
  }
  const stream = createReadStream(path, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

function trimProject(input, current = {}) {
  const next = { ...current };
  if (Object.hasOwn(input, "notes")) next.notes = clean(input.notes, 6000);
  if (Object.hasOwn(input, "duration")) next.duration = time(input.duration, null);
  if (Object.hasOwn(input, "format")) next.format = ["Short", "Long video"].includes(input.format) ? input.format : null;
  if (Object.hasOwn(input, "beats") && Array.isArray(input.beats)) {
    next.beats = input.beats.slice(0, 200).map((mark) => ({
      time: time(mark?.time), label: clean(mark?.label, 120), detail: clean(mark?.detail, 600),
    })).filter((mark) => mark.label).sort((a, b) => a.time - b.time);
  }
  if (Object.hasOwn(input, "cues") && Array.isArray(input.cues)) {
    next.cues = input.cues.slice(0, 3000).map((cue) => ({
      start: time(cue?.start), end: time(cue?.end), text: clean(cue?.text, 600),
    })).filter((cue) => cue.end > cue.start && cue.text).sort((a, b) => a.start - b.start);
  }
  if (Object.hasOwn(input, "cuts") && Array.isArray(input.cuts)) {
    next.cuts = [...new Set(input.cuts.slice(0, 200).map((t) => time(t, -1)).filter((t) => t >= 0))].sort((a, b) => a - b);
  }
  return next;
}

const keyFor = (channel, videoId) => channel.id + "/" + (videoId || "channel");

function workspaceService(storage, youtube) {
  const reportInFlight = new Map();
  const revenueInFlight = new Map();
  const channelSync = new Map();
  const connectedChannels = () => storage.state.channels.filter((c) => storage.credentials.accounts[c.id]);
  const knownChannels = () => [...connectedChannels(), DRAFTS];
  const getChannel = (id) => {
    const channel = knownChannels().find((c) => c.id === id);
    if (!channel) throw new AppError("Choose a channel in your workspace.", 404);
    return channel;
  };
  const getVideos = (channel) => channel.draft ? storage.state.drafts :
    fresh(storage.state.uploads[channel.id]?.observed) ? storage.state.uploads[channel.id].videos : [];
  const getVideo = (channel, id) => {
    const video = getVideos(channel).find((v) => v.id === id);
    if (!video) throw new AppError("The video is unavailable in this workspace. Refresh uploads or choose another video.", 404);
    return video;
  };
  const getProject = (channel, id) => ({ ...storage.state.projects[keyFor(channel, id)] });
  const selectedReport = (channel, id, start, end) => {
    const reports = storage.state.reports[keyFor(channel, id)] || [];
    return reports.find((entry) => fresh(entry.observed) && (!start || entry.start === start && entry.end === end)) || null;
  };

  async function getReport(channel, videoId, input, force = false) {
    const window = reportWindow(input);
    if (channel.draft) return null;
    const video = videoId ? getVideo(channel, videoId) : null;
    const cached = selectedReport(channel, videoId, window.start, window.end);
    if (cached && (!force || Date.now() - Date.parse(cached.observed) < 60000)) return cached;
    const key = keyFor(channel, videoId) + "/" + window.start + "/" + window.end;
    if (reportInFlight.has(key)) return reportInFlight.get(key);
    const pending = (async () => {
      const report = await youtube.report(channel, video, window);
      await storage.edit((next) => {
        if (!storage.credentials.accounts[channel.id]) throw new AppError("That channel was disconnected.", 401);
        const bucket = keyFor(channel, videoId);
        const old = next.reports[bucket] || [];
        next.reports[bucket] = [report, ...old.filter((item) => fresh(item.observed) && (item.start !== report.start || item.end !== report.end))].slice(0, 5);
      });
      return report;
    })().finally(() => reportInFlight.delete(key));
    reportInFlight.set(key, pending);
    return pending;
  }

  const selectedRevenue = (channel, start, end) =>
    (storage.state.revenue[channel.id] || []).find((entry) => fresh(entry.observed) && (!start || entry.start === start && entry.end === end)) || null;

  async function getRevenue(channel, input, force = false) {
    if (channel.draft) throw new AppError("Revenue is only available for a connected YouTube channel you own.");
    const window = reportWindow(input);
    const currency = /^[A-Z]{3}$/.test(input?.currency || "") ? input.currency : "USD";
    const cached = selectedRevenue(channel, window.start, window.end);
    if (cached && cached.currency === currency && (!force || Date.now() - Date.parse(cached.observed) < 60000)) return cached;
    const key = channel.id + "/" + window.start + "/" + window.end + "/" + currency;
    if (revenueInFlight.has(key)) return revenueInFlight.get(key);
    const pending = (async () => {
      const report = await youtube.revenue(channel, window, currency);
      await storage.edit((next) => {
        if (!storage.credentials.accounts[channel.id]) throw new AppError("That channel was disconnected.", 401);
        const old = next.revenue[channel.id] || [];
        next.revenue[channel.id] = [report, ...old.filter((item) => fresh(item.observed) && (item.start !== report.start || item.end !== report.end))].slice(0, 8);
      });
      return report;
    })().finally(() => revenueInFlight.delete(key));
    revenueInFlight.set(key, pending);
    return pending;
  }

  async function sync(channel, more = false) {
    if (channel.draft) return { videos: getVideos(channel), next: null, channel };
    if (channelSync.has(channel.id)) return channelSync.get(channel.id);
    const pending = (async () => {
      const current = storage.state.uploads[channel.id];
      if (more && !current?.next) return { ...current, videos: getVideos(channel), next: null, channel };
      const updated = more ? channel : await youtube.channel({ type: "channel", id: channel.id }, channel.id);
      const page = await youtube.uploads(updated, more ? current.next : undefined, channel.id);
      if (more) {
        const ids = new Set(current.videos.map((video) => video.id));
        page.videos = [...current.videos, ...page.videos.filter((v) => !ids.has(v.id))];
      }
      await storage.edit((next) => {
        if (!storage.credentials.accounts[channel.id]) throw new AppError("That channel was disconnected.", 401);
        next.channels = next.channels.map((c) => c.id === channel.id ? updated : c);
        next.uploads[channel.id] = page;
      });
      return { ...page, channel: updated };
    })().finally(() => channelSync.delete(channel.id));
    channelSync.set(channel.id, pending);
    return pending;
  }

  function evidence(channel, id, report = selectedReport(channel, id)) {
    const video = getVideo(channel, id);
    const project = getProject(channel, id);
    const duration = video.duration || project.duration || null;
    const alignment = Boolean(video.duration && project.duration && Math.abs(video.duration - project.duration) > Math.max(0.5, 0.015 * video.duration));
    const source = channel.draft ? "Local draft" : "YouTube Data API";
    return { video, project, report, duration, alignment, source };
  }

  return { knownChannels, connectedChannels, getChannel, getVideos, getVideo, getProject, getReport, selectedReport, getRevenue, selectedRevenue, sync, evidence };
}

async function browserOpening(url) {
  let target;
  if (process.platform === "win32") {
    const locations = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    for (const base of locations) {
      const edge = join(base, "Microsoft", "Edge", "Application", "msedge.exe");
      try {
        await access(edge);
        target = [edge, ["--app=" + url]];
        break;
      } catch {}
    }
    if (!target) target = [join(process.env.SystemRoot || "C:\\Windows", "System32", "rundll32.exe"), ["url.dll,FileProtocolHandler", url]];
  } else {
    target = process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  }
  const processChild = spawn(...target, { detached: true, stdio: "ignore", windowsHide: true });
  processChild.on("error", () => process.stderr.write("Your browser could not be opened automatically.\nOpen this local URL: " + url + "\n"));
  processChild.unref();
}

export async function createApp({ root = dataDirectory(), transport = fetch, launch = false, executable = process.execPath, publicRunner = null, runtimeDir = null, exitOnStop = false, mediaRunner = null, outputDir = null } = {}) {
  root = resolve(root);
  const storage = await openStorage(root);
  const youtube = new YouTube(storage, transport);
  // Public research without a sign-in (yt-dlp, Google Trends, YouTube suggestions). yt-dlp lives next to the Node runtime.
  const pub = new PublicTools({ runtimeDir: runtimeDir || join(dirname(resolve(root)), "runtime"), cacheDir: join(root, "cache"), transport, runner: publicRunner, node: executable });
  pub.prune().catch(() => {});
  // The Video lab: FFmpeg and Whisper, also verified downloads. Finished files go to the owner's Videos folder.
  const media = new MediaTools({ runtimeDir: runtimeDir || join(dirname(resolve(root)), "runtime"), workDir: join(root, "lab"),
    outputDir: outputDir || process.env.FRAME_SIGNAL_OUTPUT || join(homedir(), "Videos", "Frame and Signal"), pub, transport, runner: mediaRunner });
  media.prune().catch(() => {});
  const lab = labService({ storage, pub, media, root });
  const remember = (channelId, stats) => storage.edit((next) => {
    const today = new Date().toLocaleDateString("en-CA");
    const history = (next.tracked[channelId] || []).filter((point) => point.day !== today);
    next.tracked[channelId] = [...history, { day: today, ...stats }].slice(-400);
  });
  const ws = workspaceService(storage, youtube);
  const pendingOAuth = new Map();
  const secret = randomToken();
  const browserToken = randomToken();
  const bridgeDir = join(root, "mcp");
  const bridgeEntry = join(bridgeDir, "mcp-bridge.mjs");
  let port, origin, cookie;

  // The Google key (a Desktop OAuth client JSON) is picked up from Downloads, so nobody has to find and choose the file.
  // It is stored encrypted with the rest of the credentials and the plain copy in Downloads is removed.
  const downloads = join(process.env.USERPROFILE || homedir(), "Downloads");
  let keyNotice = "";
  async function importDownloadedKey() {
    if (storage.credentials.client?.client_id) return false;
    const { readdir } = await import("node:fs/promises");
    const names = (await readdir(downloads).catch(() => [])).filter((name) => /^client_secret_[\w.-]+\.apps\.googleusercontent\.com( \(\d+\))?\.json$/i.test(name));
    const found = [];
    for (const name of names) {
      const file = join(downloads, name);
      const info = await stat(file).catch(() => null);
      if (info?.isFile() && info.size < 100 * 1024) found.push({ file, time: info.mtimeMs });
    }
    for (const { file } of found.sort((a, b) => b.time - a.time)) {
      let client;
      try { client = YouTube.readClient(JSON.parse((await readFile(file, "utf8")).replace(/^﻿/, ""))); } catch { continue; }
      await storage.changeCredentials((next) => { next.client = client; });
      await rm(file, { force: true }).catch(() => {});
      keyNotice = "Google key found in Downloads and saved. Sign in with Google to connect your channel.";
      return true;
    }
    return false;
  }
  const setupStatus = () => ({
    keySaved: Boolean(storage.credentials.client?.client_id),
    channels: storage.state.channels.filter((c) => !c.draft).map((c) => ({ id: c.id, title: c.title, revenueAccess: c.revenueAccess !== false })),
    notice: keyNotice,
  });
  const keyWatch = setInterval(() => { importDownloadedKey().catch(() => {}); }, 3000);
  keyWatch.unref();

  const server = http.createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch (error) {
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      const known = error instanceof AppError;
      if (!known) process.stderr.write("Frame & Signal request failed: " + (error.code || error.name) + "\n");
      json(res, { error: known ? error.message : "Frame & Signal could not complete that request." }, known ? error.status : 500);
    }
  });
  server.requestTimeout = 10 * 60 * 1000;
  server.headersTimeout = 15000;
  server.maxHeadersCount = 44;

  async function recordUsage(client, tokenHash, name) {
    await storage.edit((next) => {
      if (!matching(next.grants[client]?.hash, tokenHash)) throw new AppError("This assistant connection was revoked.", 403);
      next.uses[client] = { lastRead: new Date().toISOString(), lastTool: name };
    });
  }

  async function bridge(req, res) {
    const input = await body(req);
    if (!clients.includes(input.client) || req.headers.origin) throw new AppError("This endpoint is for desktop assistants.", 403);
    const bearer = /^Bearer ([\w-]{20,80})$/.exec(req.headers.authorization || "")?.[1];
    const tokenHash = bearer ? hash(bearer) : null;
    const grant = storage.state.grants[input.client];
    if (!grant || !matching(grant.hash, tokenHash)) throw new AppError("Grant this assistant access in Frame & Signal Settings, then try again.", 403);
    let args;
    const name = input.input?.name;
    try {
      args = checkArguments(name, input.input?.arguments);
    } catch (error) {
      throw new AppError(error.message);
    }
    // A grant covers one or more channels. Older grants stored a single channelId.
    const granted = (grant.channelIds || [grant.channelId]).map((id) => { try { return ws.getChannel(id); } catch { return null; } }).filter(Boolean);
    if (!granted.length) throw new AppError("The channels shared with this assistant are no longer connected. Update access in Frame & Signal Settings.", 403);
    const visible = (channel) => ({
      id: channel.id, title: channel.title, handle: channel.handle,
      source: channel.draft ? "Local drafts" : "YouTube Data API",
      stats: channel.draft ? null : channel.stats || null, observed: channel.observed || null,
      revenueShared: Boolean(grant.revenue && !channel.draft),
    });
    // Finds the channel a call is about: the one named, the one holding the video, or the only one shared.
    const pickChannel = () => {
      if (args.channel_id) return granted.find((c) => c.id === args.channel_id) || (() => { throw outOfScope(); })();
      if (args.video_id) return granted.find((c) => ws.getVideos(c).some((v) => v.id === args.video_id)) || (() => { throw outOfScope(); })();
      if (granted.length === 1) return granted[0];
      const real = granted.filter((c) => !c.draft);
      if (real.length === 1) return real[0];
      throw new AppError("Several channels are shared. Call list_channels and pass channel_id.");
    };
    const window = args.start || args.end ? reportWindow({ start: args.start, end: args.end }) : null;
    if (window && (grant.start && window.start < grant.start || grant.end && window.end > grant.end)) throw outOfScope();
    const defaultDates = defaultWindow();
    const scopedWindow = window || (grant.start || grant.end ? { start: grant.start || "2005-02-14", end: grant.end || defaultDates.end } : defaultDates);
    let result;
    if (name === "list_channels") result = { channels: granted.map(visible) };
    if (name === "find_videos") {
      const query = (args.query || "").toLowerCase();
      const scope = args.channel_id ? [pickChannel()] : granted;
      const videos = scope.flatMap((channel) => ws.getVideos(channel).filter((video) => [video.title, video.id].some((s) => (s || "").toLowerCase().includes(query))).map((video) => ({
        id: video.id, title: video.title, channelId: channel.id, duration: video.duration || null, published: video.published || null, format: video.format || null, views: video.views ?? null,
      }))).slice(0, 60);
      result = { channels: scope.map(visible), videos };
    }
    if (name === "get_channel_summary") {
      if (!grant.analytics) throw new AppError("Performance metrics are disabled for this connection.", 403);
      const channel = pickChannel();
      let report = null;
      if (!channel.draft) {
        report = ws.selectedReport(channel, null, scopedWindow.start, scopedWindow.end);
        if (!report || args.refresh) report = await ws.getReport(channel, null, scopedWindow, Boolean(args.refresh));
      }
      result = { channel: visible(channel), window: channel.draft ? null : scopedWindow, report };
    }
    if (name === "get_revenue") {
      if (!grant.revenue) throw new AppError("Revenue is not shared with this assistant. Turn on Revenue for this connection in Frame & Signal Settings.", 403);
      const channel = pickChannel();
      const revenue = ws.selectedRevenue(channel, scopedWindow.start, scopedWindow.end) && !args.refresh
        ? ws.selectedRevenue(channel, scopedWindow.start, scopedWindow.end)
        : await ws.getRevenue(channel, scopedWindow, Boolean(args.refresh));
      result = { channel: visible(channel), note: "Estimated revenue from YouTube Analytics. Final payments can differ.", revenue };
    }
    const publicTools = ["search_youtube", "scan_public_channel", "get_public_transcript", "get_public_comments", "google_trends", "trending_now", "keyword_ideas"];
    if (publicTools.includes(name) && !grant.research) throw new AppError("Public research and trends are turned off for this assistant. Turn on \"Public research & trends\" in Frame & Signal Settings.", 403);
    if (RESEARCH_TOOLS.includes(name) && !grant.research) throw new AppError("Public research and trends are turned off for this assistant. Turn on \"Public research & trends\" in Frame & Signal Settings.", 403);
    // An assistant that may do public research may use the Video lab too, unless the owner unticked it.
    if (LAB_TOOLS.includes(name) && !(grant.lab ?? grant.research)) throw new AppError("The Video lab is turned off for this assistant. Turn on \"Video lab\" in Frame & Signal Settings.", 403);
    if (RESEARCH_TOOLS.includes(name) || LAB_TOOLS.includes(name)) result = await lab.tool(name, args);
    if (name === "search_youtube") result = await pub.search(args.query, args.count ?? 15);
    if (name === "scan_public_channel") {
      const scan = await pub.channelScan(args.channel, { limit: args.limit ?? 20, fresh: args.refresh === true });
      result = { ...scan, videos: scan.videos.slice(0, 60) };
    }
    if (name === "get_public_transcript") {
      const t = await pub.transcript(args.video);
      const from = args.from_seconds ?? 0, to = args.to_seconds ?? 86400;
      result = { ...t, cues: t.cues.filter((c) => c.end >= from && c.start <= to).slice(0, 400) };
    }
    if (name === "get_public_comments") {
      const c = await pub.comments(args.video, args.max ?? 100);
      const q = (args.query || "").toLowerCase();
      result = { ...c, comments: c.comments.filter((x) => !q || x.text.toLowerCase().includes(q)).slice(0, 100) };
    }
    if (name === "google_trends") result = await pub.trends({ keywords: args.keywords, geo: args.geo || "", time: args.time || "today 12-m", property: args.property === "web" ? "web" : "youtube" });
    if (name === "trending_now") result = await pub.trendingNow(args.geo || "US");
    if (name === "keyword_ideas") {
      const k = await pub.keywords(args.seed, { expand: args.expand !== false });
      result = { ...k, ideas: k.ideas.slice(0, 200) };
    }
    if (args.video_id && !result) {
      const channel = pickChannel();
      const visibleChannel = visible(channel);
      const video = ws.getVideos(channel).find((entry) => entry.id === args.video_id);
      if (!video) throw outOfScope();
      let report = grant.analytics ? ws.selectedReport(channel, video.id, scopedWindow.start, scopedWindow.end) : null;
      if (name === "get_video_metrics") {
        if (!grant.analytics) throw new AppError("Performance metrics are disabled for this connection.", 403);
        if (!channel.draft && (!report || args.refresh)) report = await ws.getReport(channel, video.id, scopedWindow, Boolean(args.refresh));
        result = { channel: visibleChannel, videoId: video.id, title: video.title, report };
      }
      if (name === "get_hook_timeline") {
        if (!grant.timeline) throw new AppError("Hook timelines are disabled for this connection.", 403);
        const from = args.from_seconds ?? 0, to = args.to_seconds ?? 15;
        if (from > to) throw new AppError("The timeline end must follow its start.");
        if (!report && grant.analytics && !channel.draft) {
          try { report = await ws.getReport(channel, video.id, scopedWindow); } catch { /* Local evidence is still available. */ }
        }
        const item = ws.evidence(channel, video.id, report);
        const inWindow = (t) => t !== null && t >= from && t <= to;
        result = {
          channel: visibleChannel, videoId: video.id, title: video.title, source: item.source,
          seconds: { from, to }, duration: item.duration, checkAlignment: item.alignment,
          renderVersion: item.project.media?.version || null,
          beats: (item.project.beats || []).filter((m) => inWindow(m.time)).slice(0, 60),
          captions: (item.project.cues || []).filter((cue) => cue.end >= from && cue.start <= to).slice(0, 100),
          candidateCuts: (item.project.cuts || []).filter(inWindow),
          note: item.project.notes || null,
          retention: report ? {
            reportId: report.id, source: report.source, start: report.start, end: report.end, dataThrough: report.dataThrough,
            observed: report.observed || null, points: (report.retention || []).filter((p) => inWindow(p.time)),
          } : null,
        };
      }
      if (name === "search_comments") {
        if (!grant.comments) throw new AppError("Comments are disabled for this connection.", 403);
        if (!isVideoId(video.id)) throw new AppError("Comments require a connected YouTube upload.");
        const data = await youtube.comments(video.id, undefined, channel.id);
        const query = (args.query || "").toLowerCase();
        result = { source: "YouTube Data API", observed: data.observed, videoId: video.id, comments: data.comments.filter((c) => c.text.toLowerCase().includes(query)).slice(0, 20) };
      }
    }
    if (!result) throw new AppError("The requested tool is unavailable.");
    await recordUsage(input.client, tokenHash, name);
    return json(res, result);
  }

  async function storeMedia(req, channel, video) {
    const extension = "." + (new URL(req.url, origin).searchParams.get("ext") || "").toLowerCase();
    const type = contentTypes[extension];
    if (!type?.startsWith("video/")) throw new AppError("Choose an MP4, WebM or MOV render.", 415);
    const expected = Number(req.headers["content-length"] || 0);
    if (expected > maxMedia) throw new AppError("Choose a render under 2 GB.", 413);
    const name = randomUUID() + extension;
    const saved = join(root, "media", name);
    let received = 0, prior = null;
    const limit = new Transform({ transform(chunk, _, done) {
      received += chunk.length;
      done(received > maxMedia ? new Error("Media exceeds 2 GB") : null, chunk);
    } });
    try {
      await pipeline(req, limit, createWriteStream(saved + ".upload", { flags: "wx", mode: 0o600 }));
      if (!received || expected && received !== expected) throw new AppError("The render upload was incomplete.");
      await rename(saved + ".upload", saved);
      const project = await storage.edit((next) => {
        ws.getVideo(ws.getChannel(channel.id), video.id);
        const key = keyFor(channel, video.id);
        const current = ws.getProject(channel, video.id);
        prior = current.media?.file;
        const update = { ...current, cuts: [], stills: [], duration: null, media: { file: name, url: "/media/" + name, bytes: received, version: new Date().toISOString() } };
        next.projects[key] = update;
        return update;
      });
      if (prior && mediaName(prior)) await rm(join(root, "media", prior), { force: true }).catch(() => {});
      return project;
    } catch (error) {
      await rm(saved, { force: true }).catch(() => {});
      throw error;
    } finally {
      await rm(saved + ".upload", { force: true }).catch(() => {});
    }
  }

  async function handle(req, res) {
    res.setHeader("Content-Security-Policy", csp);
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    if (req.headers.host !== "127.0.0.1:" + port) throw new AppError("Use the local Frame & Signal address.", 403);
    const url = new URL(req.url, origin);
    const route = url.pathname;
    const isGet = req.method === "GET" || req.method === "HEAD";
    if (route === "/launch" && req.method === "GET") {
      if (!matching(secret, url.searchParams.get("k"))) throw new AppError("Open Frame & Signal from its desktop shortcut.", 403);
      return redirect(res, "/", { "Set-Cookie": cookie + "=" + browserToken + "; Path=/; HttpOnly; SameSite=Strict" });
    }
    if (route === "/health" && req.method === "GET") {
      if (!matching(secret, req.headers["x-frame-signal-session"])) throw new AppError("The app is running locally.", 403);
      return json(res, { running: true, version });
    }
    // Studio Launcher (or any local launcher) closes the app with the session secret it reads from session.json.
    if (route === "/stop" && req.method === "POST") {
      if (!matching(secret, req.headers["x-frame-signal-session"])) throw new AppError("The app is running locally.", 403);
      json(res, { ok: true });
      setTimeout(shutdown, 90).unref();
      return;
    }
    // Studio Launcher's assistant connector (and any local launcher) can check the Google setup and start a sign-in.
    // It never sees the Google key itself: that is picked up from the Downloads folder by the app.
    if (route === "/session/youtube" && req.method === "POST") {
      if (!matching(secret, req.headers["x-frame-signal-session"]) || req.headers.origin) throw new AppError("The app is running locally.", 403);
      const input = await body(req);
      await importDownloadedKey().catch(() => {});
      if (input.action === "connect") {
        if (!storage.credentials.client?.client_id) throw new AppError("No Google key yet. Create the Desktop client in Google Cloud and download its JSON into the Downloads folder; Frame & Signal picks it up by itself.");
        const pending = youtube.beginOAuth(null, origin);
        pendingOAuth.set(pending.state, pending);
        return json(res, { url: pending.url, note: "Open this link in a browser on this PC. After Google's screen, the browser returns to Frame & Signal and the channel is saved." });
      }
      return json(res, setupStatus());
    }
    if (route === "/" && req.method === "GET" && url.searchParams.has("state") &&
      (url.searchParams.has("code") || url.searchParams.has("error"))) {
      const state = url.searchParams.get("state");
      const entry = pendingOAuth.get(state);
      pendingOAuth.delete(state);
      if (!entry || entry.expires < Date.now()) return redirect(res, "/?view=settings&notice=" + encodeURIComponent("Google sign-in expired. Start again in Settings."));
      let notice, view = "settings";
      try {
        const code = url.searchParams.get("code");
        if (!code || url.searchParams.has("error")) throw new AppError("Google sign-in was cancelled. You can reconnect from Settings.");
        const channels = await youtube.finishOAuth(entry, code);
        notice = "Connected " + channels.map((c) => c.title).join(", ") + "." +
          (channels.some((c) => !c.revenueAccess) ? " Revenue wasn't shared; reconnect and tick the revenue box to see earnings." : "");
        view = "channels";
      } catch (error) {
        notice = error instanceof AppError ? error.message : "Frame & Signal could not finish Google sign-in.";
      }
      // A browser that was not opened by the launcher (an assistant's browser, for example) gets a plain answer page:
      // the app itself stays locked to the launcher's window, and that window updates by itself.
      const signedIn = (req.headers.cookie || "").split(";").map((s) => s.trim()).some((s) => s.startsWith(cookie + "=") && matching(browserToken, s.slice(cookie.length + 1)));
      if (!signedIn) {
        const safe = notice.replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" });
        res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Frame &amp; Signal</title>' +
          '<body style="font:16px system-ui,sans-serif;max-width:560px;margin:12vh auto;padding:0 16px;color:#1f1e1d;background:#faf9f5">' +
          "<h1 style=\"font-size:22px\">Frame &amp; Signal</h1><p>" + safe + "</p><p>You can close this window. Frame &amp; Signal shows the channel by itself.</p></body>");
        return;
      }
      return redirect(res, "/?view=" + view + "&notice=" + encodeURIComponent(notice), { "Set-Cookie": cookie + "=" + browserToken + "; Path=/; HttpOnly; SameSite=Strict" });
    }
    if (route === "/bridge" && req.method === "POST") return bridge(req, res);

    const authCookie = (req.headers.cookie || "").split(";").map((s) => s.trim()).find((s) => s.startsWith(cookie + "="))?.slice(cookie.length + 1);
    if (!matching(browserToken, authCookie)) {
      if (route === "/" && isGet) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        res.end("Open Frame & Signal using its launcher.");
        return;
      }
      throw new AppError("Open Frame & Signal using its launcher.", 403);
    }

    if (isGet && (/^\/assets\/[a-z0-9.-]+$/.test(route) || ["/", "/theme.css", "/ui.js", "/visual.js", "/evidence.js"].includes(route))) {
      const name = route === "/" ? "index.html" : route.slice(1);
      const type = contentTypes[extname(name)];
      if (!type) throw new AppError("File type unavailable.", 404);
      return serveFile(req, res, join(publicDir, name), type, { revalidate: true });
    }
    if (isGet && route.startsWith("/media/")) {
      const file = route.slice(7);
      if (!mediaName(file) || !Object.values(storage.state.projects).some((p) => p.media?.file === file)) throw new AppError("That render is unavailable.", 404);
      return serveFile(req, res, join(root, "media", file), contentTypes[extname(file)]);
    }
    if (isGet && route === "/api/progress") return json(res, { progress: pub.progress || media.progress });
    if (isGet && route === "/api/state") {
      const grants = Object.fromEntries(clients.map((client) => {
        const grant = storage.state.grants[client];
        if (!grant) return [client, { enabled: false }];
        const { hash: _private, ...publicGrant } = grant;
        return [client, { ...publicGrant, enabled: true, ...storage.state.uses[client] }];
      }));
      const installs = await clientStatus(executable, bridgeEntry).catch(() => ({ claude: null, chatgpt: null }));
      return json(res, { version, channels: ws.knownChannels(), defaults: defaultWindow(), keySet: Boolean(storage.credentials.key),
        clientSaved: Boolean(storage.credentials.client?.client_id), theme: storage.state.settings?.theme || "system",
        watchlist: storage.state.watchlist, tracked: storage.state.tracked,
        toolbox: storage.state.toolbox ? { ...storage.state.toolbox, items: currentLabels(storage.state.toolbox.items) } : { items: TOOLBOX, checked: TOOLBOX_CHECKED, snapshot: true }, statusLabels: STATUS_LABELS,
        ytdlp: await pub.status(), lab: await lab.state(),
        assistants: { grants, installs, command: executable, args: [bridgeEntry, "chatgpt"], claudeArgs: [bridgeEntry, "claude"] } });
    }
    if (!isGet && (req.method !== "POST" || req.headers.origin !== origin || req.headers["x-frame-signal"] !== "desktop")) throw new AppError("This operation requires the Frame & Signal workspace.", 403);
    if (req.method !== "POST" || !route.startsWith("/api/")) throw new AppError("This page is unavailable.", 404);

    if (route === "/api/media") return json(res, { project: await (async () => {
      const channel = ws.getChannel(url.searchParams.get("channel"));
      const video = ws.getVideo(channel, url.searchParams.get("video"));
      return storeMedia(req, channel, video);
    })() });

    if (route === "/api/lab/upload") return json(res, { file: (await lab.upload(req, url)).id, lab: await lab.state() });

    const data = await body(req);
    if (route.startsWith("/api/lab/") || ["/api/public/video", "/api/public/list", "/api/public/channel-comments", "/api/feed", "/api/news", "/api/pulse"].includes(route)) {
      const result = await lab.api(route, data);
      if (result !== undefined) return json(res, result);
    }
    if (route === "/api/youtube/status") {
      await importDownloadedKey().catch(() => {});
      return json(res, setupStatus());
    }
    if (route === "/api/youtube/key") {
      const value = clean(data.key, 100);
      if (value && !/^[A-Za-z0-9_-]{25,100}$/.test(value)) throw new AppError("Paste the API key from your Google Cloud project.");
      await storage.changeCredentials((next) => { next.key = value; });
      return json(res, { ok: true, keySet: Boolean(value) });
    }
    if (route === "/api/youtube/connect") {
      for (const [state, attempt] of pendingOAuth) {
        if (Date.now() > attempt.expires || pendingOAuth.size > 6) pendingOAuth.delete(state);
      }
      // No file means "add another channel" with the Google client saved from the first sign-in.
      const pending = youtube.beginOAuth(data.client || null, origin);
      pendingOAuth.set(pending.state, pending);
      return json(res, { url: pending.url });
    }
    if (route === "/api/youtube/disconnect") {
      const channel = ws.getChannel(data.channel);
      if (channel.draft) throw new AppError("Only connected channels can be disconnected.");
      await storage.changeCredentials((next) => { delete next.accounts[channel.id]; });
      await storage.edit((next) => {
        next.channels = next.channels.filter((c) => c.id !== channel.id);
        delete next.uploads[channel.id];
        for (const key of Object.keys(next.reports)) if (key.startsWith(channel.id + "/")) delete next.reports[key];
        delete next.revenue[channel.id];
        for (const client of clients) {
          const grant = next.grants[client];
          if (!grant) continue;
          const ids = (grant.channelIds || [grant.channelId]).filter((id) => id !== channel.id);
          if (ids.length) next.grants[client] = { ...grant, channelIds: ids, channelId: undefined };
          else { delete next.grants[client]; delete next.uses[client]; }
        }
      });
      return json(res, { ok: true });
    }
    if (route === "/api/revenue") {
      const channel = ws.getChannel(data.channel);
      if (data.cached) return json(res, { revenue: ws.selectedRevenue(channel, data.start, data.end) });
      return json(res, { revenue: await ws.getRevenue(channel, data, true) });
    }
    if (route === "/api/revenue/all") {
      // Every connected channel for the same dates, so they can be compared side by side.
      const window = reportWindow(data);
      const rows = await Promise.all(ws.connectedChannels().map(async (channel) => {
        try {
          const cached = data.refresh ? null : ws.selectedRevenue(channel, window.start, window.end);
          return { channel: { id: channel.id, title: channel.title, thumbnail: channel.thumbnail }, revenue: cached || await ws.getRevenue(channel, window) };
        } catch (error) {
          return { channel: { id: channel.id, title: channel.title, thumbnail: channel.thumbnail }, error: error instanceof AppError ? error.message : "Could not load revenue." };
        }
      }));
      // Combined figures are summed first and divided once, so the overall RPM is weighted by views
      // (averaging each channel's RPM would overstate small channels).
      const ok = rows.filter((row) => row.revenue);
      const revenue = ok.reduce((sum, row) => sum + (row.revenue.metrics.estimatedRevenue || 0), 0);
      const views = ok.reduce((sum, row) => sum + (row.revenue.metrics.views || 0), 0);
      const playbacks = ok.reduce((sum, row) => sum + (row.revenue.metrics.monetizedPlaybacks || 0), 0);
      return json(res, { window, rows, totals: { channels: ok.length, revenue, views, monetizedPlaybacks: playbacks, rpm: views > 0 ? revenue / views * 1000 : null } });
    }
    if (route === "/api/settings") {
      const theme = ["system", "light", "dark"].includes(data.theme) ? data.theme : null;
      if (!theme) throw new AppError("Choose System, Light or Dark.");
      await storage.edit((next) => { next.settings = { ...next.settings, theme }; });
      return json(res, { ok: true, theme });
    }
    if (route === "/api/assistants/install") {
      if (!clients.includes(data.client)) throw new AppError("Choose a desktop assistant.");
      const result = data.remove ? await removeClient(data.client) : await installClient(data.client, executable, bridgeEntry);
      return json(res, { ok: true, path: result.path, backup: result.backup });
    }
    if (route === "/api/videos") {
      const channel = ws.getChannel(data.channel);
      const cached = { channel, videos: ws.getVideos(channel), next: fresh(storage.state.uploads[channel.id]?.observed) ? storage.state.uploads[channel.id]?.next : null,
        observed: fresh(storage.state.uploads[channel.id]?.observed) ? storage.state.uploads[channel.id]?.observed : null };
      if (data.fresh || data.more || (!channel.draft && !cached.observed)) {
        if (data.cached !== true) return json(res, await ws.sync(channel, Boolean(data.more)));
      }
      return json(res, cached);
    }
    if (route === "/api/video") {
      const channel = ws.getChannel(data.channel);
      return json(res, ws.evidence(channel, data.video));
    }
    if (route === "/api/report") {
      const channel = ws.getChannel(data.channel);
      const id = clean(data.video, 48);
      if (id) ws.getVideo(channel, id);
      if (data.cached) return json(res, { report: ws.selectedReport(channel, id, data.start, data.end) });
      return json(res, { report: await ws.getReport(channel, id, data, true) });
    }
    if (route === "/api/drafts") {
      const title = clean(data.title, 150);
      if (!title) throw new AppError("Name your draft.");
      const video = { id: "draft-" + randomToken(10), channelId: "drafts", title, format: data.format === "Long video" ? "Long video" : "Short", draft: true, observed: new Date().toISOString() };
      await storage.edit((next) => { next.drafts.unshift(video); });
      return json(res, { video });
    }
    if (route === "/api/project") {
      const channel = ws.getChannel(data.channel);
      const video = ws.getVideo(channel, data.video);
      const project = await storage.edit((next) => {
        const current = ws.getProject(channel, video.id);
        const update = trimProject(data, current);
        next.projects[keyFor(channel, video.id)] = update;
        return update;
      });
      return json(res, { project });
    }
    if (route === "/api/watchlist") {
      const query = clean(data.query, 220);
      if (!query) throw new AppError("Choose something to save to the watchlist.");
      await storage.edit((next) => {
        if (data.remove) {
          next.watchlist = next.watchlist.filter((item) => item.query !== query);
        } else if (!next.watchlist.some((item) => item.query === query)) {
          const channelId = typeof data.channelId === "string" && /^UC[\w-]{22}$/.test(data.channelId) ? data.channelId : null;
          next.watchlist = [{ query, label: clean(data.label, 140) || query, channelId, saved: new Date().toISOString() }, ...next.watchlist].slice(0, 70);
          if (channelId && data.stats && typeof data.stats === "object") {
            const today = new Date().toLocaleDateString("en-CA");
            const num = (v) => Number.isFinite(v) ? v : null;
            const history = (next.tracked[channelId] || []).filter((point) => point.day !== today);
            next.tracked[channelId] = [...history, { day: today, views: num(data.stats.views), subscribers: num(data.stats.subscribers), videos: num(data.stats.videos) }];
          }
        }
      });
      return json(res, { watchlist: storage.state.watchlist });
    }
    if (route === "/api/public/channel") {
      const scan = await pub.channelScan(clean(data.channel, 200), { limit: data.limit, fresh: data.refresh === true });
      if (scan.channel.id && !scan.cached) {
        await remember(scan.channel.id, { subscribers: scan.channel.subscribers, views: scan.videos.reduce((s, v) => s + (v.views || 0), 0), videos: scan.videos.length });
      }
      return json(res, { ...scan, history: scan.channel.id ? storage.state.tracked[scan.channel.id] || [] : [] });
    }
    if (route === "/api/public/transcript") return json(res, await pub.transcript(clean(data.video, 200), "en", { fresh: data.refresh === true }));
    if (route === "/api/public/comments") return json(res, await pub.comments(clean(data.video, 200), data.max, { fresh: data.refresh === true }));
    if (route === "/api/public/search") return json(res, await pub.search(clean(data.query, 150), data.count));
    if (route === "/api/trends") return json(res, await pub.trends({ keywords: Array.isArray(data.keywords) ? data.keywords.map((k) => clean(k, 100)) : clean(data.keywords, 100), geo: clean(data.geo, 6), time: clean(data.time, 20) || "today 12-m", property: data.property === "web" ? "web" : "youtube", fresh: data.refresh === true }));
    if (route === "/api/trends/now") return json(res, await pub.trendingNow(clean(data.geo, 2) || "US"));
    if (route === "/api/keywords") return json(res, await pub.keywords(clean(data.seed, 100), { expand: data.expand !== false }));
    if (route === "/api/toolbox/refresh") {
      const fresh = await refreshToolbox(transport);
      await storage.edit((next) => { next.toolbox = fresh; });
      return json(res, { toolbox: fresh });
    }
    if (route === "/api/ytdlp") {
      if (data.update) return json(res, { ytdlp: { ...await pub.update(), ...await pub.status() } });
      await pub.ensure();
      return json(res, { ytdlp: await pub.status() });
    }
    if (route === "/api/assistants") {
      const client = data.client;
      if (!clients.includes(client)) throw new AppError("Choose a desktop assistant.");
      if (data.revoke) {
        await storage.edit((next) => { delete next.grants[client]; delete next.uses[client]; });
        await rm(join(root, "pair-" + client + ".json"), { force: true }).catch(() => {});
      } else {
        const requested = Array.isArray(data.channels) ? data.channels : data.channel ? [data.channel] : [];
        const channelIds = [...new Set(requested.filter((id) => typeof id === "string"))].slice(0, 50).map((id) => ws.getChannel(id).id);
        if (!channelIds.length) throw new AppError("Choose at least one channel to share.");
        const limit = data.start || data.end ? reportWindow({ start: data.start || "2005-02-14", end: data.end }) : { start: null, end: null };
        const token = randomToken();
        await atomicWrite(join(root, "pair-" + client + ".json"), JSON.stringify({ token }));
        await storage.edit((next) => {
          next.grants[client] = { channelIds, hash: hash(token), granted: new Date().toISOString(),
            analytics: data.analytics === true, timeline: data.timeline === true, comments: data.comments === true, research: data.research === true,
            revenue: data.revenue === true, lab: data.lab === true, start: data.start ? limit.start : null, end: data.end ? limit.end : null };
          delete next.uses[client];
        });
      }
      return json(res, { ok: true });
    }
    if (route === "/api/quit") {
      json(res, { ok: true });
      setTimeout(shutdown, 90).unref();
      return;
    }
    throw new AppError("This operation is unavailable.", 404);
  }

  // Two launch clicks reuse the active local instance if it has already started.
  const sessionPath = join(root, "session.json");
  if (launch) {
    const existing = await readJson(sessionPath).catch(() => null);
    if (existing?.secret && Number.isInteger(existing.port) && existing.port > 0 && existing.port <= 65535) {
      try {
        const existingOrigin = "http://127.0.0.1:" + existing.port;
        const result = await fetch(existingOrigin + "/health", { headers: { "x-frame-signal-session": existing.secret }, signal: AbortSignal.timeout(1600) });
        if (result.ok && (await result.json()).running) {
          const url = existingOrigin + "/launch?k=" + existing.secret;
          await browserOpening(url);
          return { reused: true, url };
        }
      } catch {}
    }
  }

  await mkdir(bridgeDir, { recursive: true, mode: 0o700 });
  await Promise.all(["mcp-bridge.mjs", "mcp-tools.mjs"].map((name) => copyFile(join(appDir, name), join(bridgeDir, name))));
  if (Object.values(storage.state.reports).some((bucket) => bucket.some((record) => !fresh(record.observed))) ||
    Object.values(storage.state.uploads).some((slot) => !fresh(slot.observed))) {
    await storage.edit((s) => {
      for (const [id, slot] of Object.entries(s.uploads)) if (!fresh(slot.observed)) delete s.uploads[id];
      for (const [id, bucket] of Object.entries(s.reports)) {
        s.reports[id] = bucket.filter((record) => fresh(record.observed));
        if (!s.reports[id].length) delete s.reports[id];
      }
    });
  }
  await new Promise((done, error) => {
    server.once("error", error);
    server.listen(0, "127.0.0.1", () => { server.removeListener("error", error); done(); });
  });
  port = server.address().port;
  origin = "http://127.0.0.1:" + port;
  cookie = "frame_signal_" + port;
  await atomicWrite(sessionPath, JSON.stringify({ port, secret, pid: process.pid }));
  const url = origin + "/launch?k=" + secret;
  let shuttingDown;
  async function close() {
    if (shuttingDown) return shuttingDown;
    shuttingDown = (async () => {
      if ((await readJson(sessionPath).catch(() => null))?.secret === secret) await rm(sessionPath, { force: true });
      await new Promise((done) => { server.close(done); server.closeIdleConnections(); });
    })();
    return shuttingDown;
  }
  // Closes the service; the real app also ends its process so a long lookup cannot keep it alive.
  function shutdown() {
    const waited = new Promise((done) => setTimeout(done, 1500).unref());
    Promise.race([close().catch(() => {}), waited]).then(() => { if (exitOnStop) process.exit(0); });
  }
  if (launch) await browserOpening(url);
  return { url, origin, close, bridgeEntry, root };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const options = process.argv.slice(2);
  try {
    // --background: started by a launcher that opens the browser itself. Nothing secret is printed.
    const background = options.includes("--background");
    const app = await createApp({ launch: !background && !options.includes("--no-open"), exitOnStop: true });
    if (!app.reused) {
      process.stdout.write("Frame & Signal " + version + " is running locally. Use Settings > Quit to close it.\n");
      if (options.includes("--no-open") && !background) process.stdout.write(app.url + "\n");
      process.once("SIGINT", () => app.close());
      process.once("SIGTERM", () => app.close());
    }
  } catch (error) {
    process.stderr.write("Frame & Signal could not start. " + error.message + "\n");
    process.exitCode = 1;
  }
}
