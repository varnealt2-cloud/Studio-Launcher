// The Video lab engine: everything that needs the picture or the sound of a video.
//   - FFmpeg (ffmpeg.org, Windows build by gyan.dev): measure, cut, reframe, grab frames
//   - whisper.cpp (github.com/ggml-org/whisper.cpp) with OpenAI's Whisper large-v3 turbo model: speech to text with word timings
//   - yt-dlp (already built in) to fetch a public video to study
// Each program is downloaded once from its official release, checked against the SHA-256 published with that
// release, and only then used. Finished files go to Videos\Frame and Signal; working files stay in the app's data.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { availableParallelism, constants as osConstants, setPriority } from "node:os";
import { basename, extname, join } from "node:path";
import { AppError } from "./youtube.mjs";
import { videoIdFrom } from "./public-tools.mjs";

export const FFMPEG_PINNED = {
  version: "9.1",
  url: "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
  sha256: "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd",
  size: 119467219,
};
export const WHISPER_PINNED = {
  version: "b5907",
  base: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/",
  files: {
    x64: { name: "whisper-bin-x64.zip", sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b", size: 9168428 },
    arm64: { name: "whisper-bin-win-cpu-arm64.zip", sha256: "4e522946827dcbc517d3cd7ee8d6cfe760e8143076924ac8513622694aa3ccfd", size: 4379517 },
  },
};
export const WHISPER_MODEL = {
  name: "ggml-large-v3-turbo-q5_0.bin", label: "Whisper large-v3 turbo",
  url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
  sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
  size: 574041195,
};

export const MEDIA_TYPES = [".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus"];
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };
const isFile = (path) => stat(path).then((s) => s.isFile(), () => false);
const round = (value, places = 2) => Number.isFinite(value) ? Math.round(value * 10 ** places) / 10 ** places : null;
const clamp = (value, low, high, fallback) => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? fallback : Math.min(high, Math.max(low, Number(value)));
const median = (values) => {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

export function safeName(text, fallback = "video") {
  const name = String(text || "").normalize("NFKC").replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 80);
  return name && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? name : fallback;
}

const stampSrt = (seconds, comma = true) => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n, width = 2) => String(n).padStart(width, "0");
  return pad(Math.floor(ms / 3600000)) + ":" + pad(Math.floor(ms / 60000) % 60) + ":" + pad(Math.floor(ms / 1000) % 60) + (comma ? "," : ".") + pad(ms % 1000, 3);
};

/** Words with times → caption lines of a comfortable length (a new line at a pause, a sentence end, or 42 characters). */
export function captionLines(words, { maxChars = 42, maxGap = 0.6 } = {}) {
  const lines = [];
  let current = null;
  for (const word of words) {
    const text = word.text.trim();
    if (!text) continue;
    const glue = /^[.,!?;:%)\]'’]/.test(text) || (current && /[(\[]$/.test(current.text));
    const startNew = !current || word.start - current.end > maxGap || (current.text + " " + text).length > maxChars || (/[.!?]$/.test(current.text) && !glue);
    if (startNew) {
      current = { start: word.start, end: word.end, text };
      lines.push(current);
    } else {
      current.text += (glue ? "" : " ") + text;
      current.end = word.end;
    }
  }
  return lines.map((l) => ({ start: round(l.start), end: round(Math.max(l.end, l.start + 0.2)), text: l.text }));
}
export const toSrt = (lines) => lines.map((l, i) => (i + 1) + "\n" + stampSrt(l.start) + " --> " + stampSrt(l.end) + "\n" + l.text + "\n").join("\n");
export const toVtt = (lines) => "WEBVTT\n\n" + lines.map((l) => stampSrt(l.start, false) + " --> " + stampSrt(l.end, false) + "\n" + l.text + "\n").join("\n");

/** FFmpeg's per-frame scene scores ("metadata=print") → [{ t, score }]. */
export function parseScores(log) {
  const rows = [];
  let t = null;
  for (const line of log.split(/\r?\n/)) {
    const time = /pts_time:(-?[\d.]+)/.exec(line);
    if (time) { t = Number(time[1]); continue; }
    const score = /scene_score=([\d.]+)/.exec(line);
    if (score && t !== null) { rows.push({ t, score: Number(score[1]) }); t = null; }
  }
  return rows;
}

/**
 * Cuts and hard visual changes: a frame that changes far more than the frames around it.
 * Comparing with the neighbours (not a fixed level) works for live action, animation and motion graphics alike,
 * and a fast pan or zoom is not mistaken for a cut.
 */
export function detectCuts(rows, { floor = 0.08, ratio = 4, minGap = 0.3, reach = 12 } = {}) {
  const cuts = [];
  for (let i = 1; i < rows.length; i++) {
    const { t, score } = rows[i];
    if (score < floor || t < 0.05) continue;
    let sum = 0, n = 0;
    for (let j = Math.max(0, i - reach); j <= Math.min(rows.length - 1, i + reach); j++) if (j !== i) { sum += rows[j].score; n++; }
    if (score < ratio * (n ? sum / n : 0) + 0.02) continue;
    const last = cuts[cuts.length - 1];
    if (last && t - last.t < minGap) { if (score > last.score) cuts[cuts.length - 1] = { t, score }; continue; }
    cuts.push({ t, score });
  }
  return cuts.map((c) => round(c.t));
}

/** FFmpeg's silencedetect log → [{start, end}]. */
export function parseSilences(log, duration) {
  const out = [];
  let open = null;
  for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const t = Math.max(0, Number(m[2]));
    if (m[1] === "start") open = t;
    else if (open !== null) { out.push({ start: round(open), end: round(t) }); open = null; }
  }
  if (open !== null && Number.isFinite(duration) && duration > open) out.push({ start: round(open), end: round(duration) });
  return out;
}

/** The parts to keep once the silences are taken out, leaving a short breath around speech. */
export function keepSegments(silences, duration, pad = 0.08) {
  const keep = [];
  const worth = pad + 0.07; // shorter than this is only the breath itself (silence at the very start or end)
  let at = 0;
  for (const s of silences) {
    const end = Math.min(duration, s.start + pad);
    if (end - at > worth) keep.push({ start: round(at, 3), end: round(end, 3) });
    at = Math.max(at, s.end - pad);
  }
  if (duration - at > worth) keep.push({ start: round(at, 3), end: round(duration, 3) });
  return keep;
}

/** How fast a video is cut: the numbers a Shorts editor compares. */
export function pacing(cuts, duration) {
  const edges = [0, ...cuts.filter((t) => t < duration), duration];
  const shots = edges.slice(1).map((t, i) => round(t - edges[i])).filter((s) => s > 0);
  const within = (seconds) => cuts.filter((t) => t <= seconds).length;
  return {
    cuts: cuts.length, shots: shots.length,
    averageShotSeconds: shots.length ? round(duration / shots.length) : null, medianShotSeconds: round(median(shots)),
    longestShotSeconds: shots.length ? Math.max(...shots) : null, shortestShotSeconds: shots.length ? Math.min(...shots) : null,
    cutsPerMinute: duration > 0 ? round(cuts.length / duration * 60, 1) : null,
    cutsInFirst3Seconds: within(3), cutsInFirst10Seconds: within(10), cutsInFirst30Seconds: within(30),
    firstCutAt: cuts[0] ?? null,
  };
}

/** YouTube's "most replayed" graph → the strongest moments, best first, not overlapping. */
export function replayPeaks(heatmap, duration, { count = 5, length = 30 } = {}) {
  const points = (heatmap || []).filter((p) => Number.isFinite(p?.start_time) && Number.isFinite(p?.value));
  if (points.length < 5 || !(duration > 0)) return [];
  const skip = Math.min(duration * 0.04, 20); // the very start is replayed on every video, so it says nothing
  const ranked = points.filter((p) => p.start_time >= skip).sort((a, b) => b.value - a.value);
  const peaks = [];
  for (const p of ranked) {
    const middle = (p.start_time + p.end_time) / 2;
    const start = Math.max(0, Math.min(duration - length, middle - length / 2));
    if (peaks.some((k) => Math.abs(k.start - start) < length)) continue;
    peaks.push({ start: round(start, 1), end: round(Math.min(duration, start + length), 1), peakAt: round(middle, 1), replayScore: round(p.value * 100, 0) });
    if (peaks.length >= count) break;
  }
  return peaks;
}

export class MediaTools {
  constructor({ runtimeDir, workDir, outputDir, pub, transport = fetch, runner = null, arch = process.arch }) {
    this.runtimeDir = runtimeDir;
    this.workDir = workDir;       // downloads to study, sound files, frames (cleared after two days)
    this.outputDir = outputDir;   // finished clips, trimmed copies, captions, saved videos
    this.pub = pub;
    this.transport = transport;
    this.runner = runner;         // tests: (tool, args) => { stdout, stderr }
    this.arch = arch === "arm64" ? "arm64" : "x64";
    this.progress = null;
    this.ready = {};              // program → checked path
    this.installing = {};
    this.jobs = new Map();        // key → { promise, started }
    this.queue = Promise.resolve();
    this.memory = new Map();
  }

  // ---------------- programs ----------------
  paths() {
    const ff = join(this.runtimeDir, "ffmpeg", FFMPEG_PINNED.version);
    const wh = join(this.runtimeDir, "whisper", WHISPER_PINNED.version);
    return { ffmpeg: join(ff, "ffmpeg.exe"), ffprobe: join(ff, "ffprobe.exe"), ffmpegDir: ff, whisperDir: wh, whisper: join(wh, "whisper-cli.exe"), model: join(this.runtimeDir, "whisper", "models", WHISPER_MODEL.name) };
  }

  async status() {
    const p = this.paths();
    const [ffmpeg, whisper, model] = await Promise.all([isFile(p.ffmpeg), isFile(p.whisper), isFile(p.model)]);
    return {
      ffmpeg: { installed: this.runner ? true : ffmpeg, version: FFMPEG_PINNED.version, downloadMB: Math.round(FFMPEG_PINNED.size / 1048576) },
      whisper: { installed: this.runner ? true : whisper && model, version: WHISPER_PINNED.version, model: WHISPER_MODEL.label, downloadMB: Math.round((WHISPER_PINNED.files[this.arch].size + WHISPER_MODEL.size) / 1048576) },
      outputDir: this.outputDir,
    };
  }

  /** Downloads to a file while hashing it, so even a large model never sits in memory. */
  async fetchFile(url, dest, expected, label) {
    await mkdir(join(dest, ".."), { recursive: true });
    const res = await this.transport(url, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(30 * 60 * 1000) });
    if (!res.ok || !res.body) throw new AppError("Could not download " + label + " (HTTP " + res.status + "). Check your internet connection.", 502);
    const total = Number(res.headers.get("content-length")) || 0;
    const hash = createHash("sha256");
    const part = dest + ".part";
    const file = createWriteStream(part);
    let done = 0;
    try {
      for await (const chunk of res.body) {
        hash.update(chunk);
        done += chunk.length;
        this.progress = { label: "Downloading " + label, done: Math.round(done / 1048576), total: Math.round(total / 1048576) || null, unit: "MB" };
        if (!file.write(chunk)) await new Promise((drained) => file.once("drain", drained));
      }
      await new Promise((closed, failed) => { file.once("error", failed); file.end(closed); });
    } catch (error) {
      file.destroy();
      await rm(part, { force: true }).catch(() => {});
      throw error instanceof AppError ? error : new AppError("The download of " + label + " was interrupted. Try again.", 502);
    }
    if (hash.digest("hex") !== expected) {
      await rm(part, { force: true }).catch(() => {});
      throw new AppError("The downloaded " + label + " did not match its published SHA-256 checksum, so it was not used.", 502);
    }
    await rename(part, dest);
  }

  async unzip(zip, folder) {
    await mkdir(folder, { recursive: true });
    const tar = join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
    const done = await this.spawn(tar, ["-xf", zip, "-C", folder], { timeout: 180000 });
    if (done.code !== 0) throw new AppError("Windows could not unpack the download.", 500);
  }

  async find(folder, name, depth = 3) {
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      const path = join(folder, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === name) return path;
      if (entry.isDirectory() && depth > 0) {
        const found = await this.find(path, name, depth - 1);
        if (found) return found;
      }
    }
    return null;
  }

  once(key, make) {
    if (!this.installing[key]) this.installing[key] = make().finally(() => { this.installing[key] = null; this.progress = null; });
    return this.installing[key];
  }

  /** The verified FFmpeg on this PC, downloading the pinned build on first use. */
  async ensureFfmpeg() {
    if (this.runner) return this.paths();
    const p = this.paths();
    if (this.ready.ffmpeg || await isFile(p.ffmpeg) && await isFile(p.ffprobe)) { this.ready.ffmpeg = true; return p; }
    await this.once("ffmpeg", async () => {
      const zip = join(p.ffmpegDir, "download.zip");
      await this.fetchFile(FFMPEG_PINNED.url, zip, FFMPEG_PINNED.sha256, "FFmpeg");
      this.progress = { label: "Unpacking FFmpeg" };
      const temp = join(p.ffmpegDir, "unpacked");
      await this.unzip(zip, temp);
      for (const name of ["ffmpeg.exe", "ffprobe.exe"]) {
        const found = await this.find(temp, name);
        if (!found) throw new AppError("The FFmpeg download did not contain " + name + ".", 500);
        await rename(found, join(p.ffmpegDir, name));
      }
      await rm(temp, { recursive: true, force: true }).catch(() => {});
      await rm(zip, { force: true }).catch(() => {});
      await writeFile(join(p.ffmpegDir, "installed.json"), JSON.stringify({ version: FFMPEG_PINNED.version, sha256: FFMPEG_PINNED.sha256, source: FFMPEG_PINNED.url, installed: new Date().toISOString() }));
    });
    this.ready.ffmpeg = true;
    return p;
  }

  /** The verified whisper.cpp program and Whisper model, downloaded on first use. */
  async ensureWhisper() {
    if (this.runner) return this.paths();
    const p = this.paths();
    if (this.ready.whisper || await isFile(p.whisper) && await isFile(p.model)) { this.ready.whisper = true; return p; }
    await this.once("whisper", async () => {
      if (!await isFile(p.whisper)) {
        const file = WHISPER_PINNED.files[this.arch];
        const zip = join(p.whisperDir, "download.zip");
        await this.fetchFile(WHISPER_PINNED.base + file.name, zip, file.sha256, "the speech-to-text program");
        const temp = join(p.whisperDir, "unpacked");
        await this.unzip(zip, temp);
        const exe = await this.find(temp, "whisper-cli.exe");
        if (!exe) throw new AppError("The whisper.cpp download did not contain whisper-cli.exe.", 500);
        // the program needs the libraries that sit next to it
        const from = join(exe, "..");
        for (const name of await readdir(from)) if (/^whisper-cli\.exe$|\.dll$/i.test(name)) await rename(join(from, name), join(p.whisperDir, name));
        await rm(temp, { recursive: true, force: true }).catch(() => {});
        await rm(zip, { force: true }).catch(() => {});
      }
      if (!await isFile(p.model)) await this.fetchFile(WHISPER_MODEL.url, p.model, WHISPER_MODEL.sha256, "the Whisper speech model");
      await writeFile(join(p.whisperDir, "installed.json"), JSON.stringify({ version: WHISPER_PINNED.version, model: WHISPER_MODEL.name, modelSha256: WHISPER_MODEL.sha256, installed: new Date().toISOString() }));
    });
    this.ready.whisper = true;
    return p;
  }

  // ---------------- running programs ----------------
  spawn(exe, args, { timeout = 600000, onErr = null, cwd = undefined } = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(exe, args, { windowsHide: true, cwd });
      // Below-normal priority: a long cut or transcription never makes the PC feel slow.
      try { setPriority(child.pid, osConstants.priority.PRIORITY_BELOW_NORMAL); } catch {}
      let stdout = "", stderr = "";
      const timer = setTimeout(() => { child.kill(); reject(new AppError("That took too long and was stopped.", 504)); }, timeout);
      child.stdout.on("data", (chunk) => { if (stdout.length < 40 * 1024 * 1024) stdout += chunk; });
      child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4 * 1024 * 1024); onErr?.(String(chunk)); });
      child.on("error", () => { clearTimeout(timer); reject(new AppError("A video tool could not start.", 500)); });
      child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    });
  }

  async tool(name, args, options = {}) {
    if (this.runner) return { code: 0, stdout: "", stderr: "", ...await this.runner(name, args) };
    const p = name === "whisper" ? await this.ensureWhisper() : await this.ensureFfmpeg();
    return this.spawn(p[name], args, options);
  }

  async ffmpeg(args, { label = null, duration = null, timeout = 30 * 60 * 1000 } = {}) {
    const onErr = label && duration ? (chunk) => {
      const m = /time=(\d+):(\d+):([\d.]+)/.exec(chunk);
      if (m) this.progress = { label, done: Math.min(100, Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) / duration * 100)), total: 100, unit: "%" };
    } : null;
    if (label) this.progress = { label };
    const done = await this.tool("ffmpeg", ["-hide_banner", "-nostdin", "-y", ...args], { timeout, onErr });
    if (done.code !== 0) {
      const line = done.stderr.split(/\r?\n/).filter((l) => l.trim() && !/^\s*(frame|size|video:)/.test(l)).pop() || "";
      throw new AppError("FFmpeg could not process that file." + (line ? " (" + line.trim().slice(0, 160) + ")" : ""), 422);
    }
    return done;
  }

  /** One heavy job at a time; a second request for the same thing joins the first. */
  job(key, make) {
    const known = this.jobs.get(key);
    if (known) return known;
    const run = this.queue.then(make, make);
    this.queue = run.catch(() => {});
    const tracked = run.finally(() => { this.jobs.delete(key); this.progress = null; });
    this.jobs.set(key, tracked);
    return tracked;
  }

  /** Waits up to `wait` ms; a longer job keeps going and reports that it is still working. */
  async within(key, make, wait) {
    const pending = this.job(key, make);
    if (!wait) return pending;
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve({ working: true }), wait); });
    try {
      const result = await Promise.race([pending, late]);
      if (result?.working) {
        pending.catch(() => {});
        return { working: true, progress: this.progress, hint: "Still working. Call again with the same arguments to get the result." };
      }
      return result;
    } finally { clearTimeout(timer); }
  }

  async remembered(key, make) {
    if (this.memory.has(key)) return this.memory.get(key);
    const file = join(this.workDir, "results", createHash("sha256").update(key).digest("hex").slice(0, 40) + ".json");
    try { const saved = JSON.parse(await readFile(file, "utf8")); this.memory.set(key, saved); return saved; } catch {}
    const value = await make();
    this.memory.set(key, value);
    if (this.memory.size > 60) this.memory.delete(this.memory.keys().next().value);
    try { await mkdir(join(file, ".."), { recursive: true }); await writeFile(file, JSON.stringify(value)); } catch {}
    return value;
  }

  async prune(maxAge = 2 * 24 * 3600 * 1000) {
    for (const folder of ["fetched", "sound", "frames", "results"]) {
      for (const name of await readdir(join(this.workDir, folder)).catch(() => [])) {
        const path = join(this.workDir, folder, name);
        const info = await stat(path).catch(() => null);
        if (info && Date.now() - info.mtimeMs > maxAge) await rm(path, { recursive: true, force: true }).catch(() => {});
      }
    }
  }

  // ---------------- where a video comes from ----------------
  /** A file on this PC (already checked by the caller) or a public YouTube video fetched at up to 720p to study. */
  async resolve(source) {
    if (source?.path) {
      const info = await stat(source.path).catch(() => null);
      if (!info?.isFile()) throw new AppError("That file is no longer there: " + basename(source.path), 404);
      return { path: source.path, name: source.name || basename(source.path), key: source.path + "|" + info.size + "|" + Math.round(info.mtimeMs), local: true };
    }
    const id = videoIdFrom(source?.video);
    if (!id) throw new AppError("Choose a file from the Video lab, or give a YouTube video link.");
    const folder = join(this.workDir, "fetched");
    await mkdir(folder, { recursive: true });
    const path = join(folder, id + ".mp4");
    if (!await isFile(path)) {
      this.progress = { label: "Fetching the video from YouTube" };
      const { ffmpegDir } = await this.ensureFfmpeg();
      // "res" is the shorter side, so a vertical Short is fetched at 720x1280 just like a 1280x720 video.
      await this.pub.run(["-f", "bv*+ba/b", "-S", "res:720,vcodec:h264,ext:mp4:m4a", "--merge-output-format", "mp4", "--ffmpeg-location", ffmpegDir,
        "--no-playlist", "--max-filesize", "2000M", "-o", path, "https://www.youtube.com/watch?v=" + id], 20 * 60 * 1000);
      if (!await isFile(path)) throw new AppError("YouTube did not let that video be fetched.", 502);
    }
    return { path, name: id, key: "yt|" + id, videoId: id, local: false };
  }

  async probe(path) {
    const done = await this.tool("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path], { timeout: 60000 });
    let data;
    try { data = JSON.parse(done.stdout); } catch { throw new AppError("That file is not a video or audio file FFmpeg can read.", 422); }
    const video = (data.streams || []).find((s) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
    const audio = (data.streams || []).find((s) => s.codec_type === "audio");
    const duration = Number(data.format?.duration) || Number(video?.duration) || Number(audio?.duration) || 0;
    if (!(duration > 0)) throw new AppError("That file has no readable length.", 422);
    const [n, d] = String(video?.avg_frame_rate || "0/1").split("/").map(Number);
    const rotated = Math.abs(Number(video?.side_data_list?.find((s) => s.rotation !== undefined)?.rotation || 0)) % 180 === 90;
    const width = video ? (rotated ? video.height : video.width) : null, height = video ? (rotated ? video.width : video.height) : null;
    return {
      durationSeconds: round(duration), sizeMB: round(Number(data.format?.size) / 1048576, 1), bitrateKbps: Math.round(Number(data.format?.bit_rate) / 1000) || null,
      width, height, shape: !video ? "audio only" : height > width ? "vertical" : height === width ? "square" : "horizontal",
      framesPerSecond: d ? round(n / d, 2) : null, videoCodec: video?.codec_name || null, audioCodec: audio?.codec_name || null,
      audioChannels: audio?.channels || null, hasVideo: Boolean(video), hasAudio: Boolean(audio),
    };
  }

  // ---------------- measuring ----------------
  /** Cuts and pacing, silences, and loudness against YouTube's playback level. */
  analyze(source, { wait = 0, threshold = 0.08 } = {}) {
    const t = clamp(threshold, 0.03, 0.9, 0.08);
    return this.within("analyze|" + JSON.stringify(source) + "|" + t, async () => {
      const src = await this.resolve(source);
      return this.remembered("analyze|" + src.key + "|" + t, async () => {
        const info = await this.probe(src.path);
        const out = { file: src.name, videoId: src.videoId || null, ...info };
        if (info.hasVideo) {
          // Long videos are read at 10 frames a second, which still places a cut within a tenth of a second.
          const sample = info.durationSeconds > 1200 ? "fps=10," : "";
          const log = (await this.ffmpeg(["-i", src.path, "-an", "-vf", sample + "scale=320:-2,select='gte(scene,0)',metadata=print:file=-", "-f", "null", "-"],
            { label: "Finding the cuts", duration: info.durationSeconds })).stdout;
          const cuts = detectCuts(parseScores(log), { floor: t });
          out.pacing = pacing(cuts, info.durationSeconds);
          out.cutTimes = cuts.slice(0, 600);
        }
        if (info.hasAudio) {
          const log = (await this.ffmpeg(["-i", src.path, "-vn", "-af", "silencedetect=noise=-35dB:d=0.35,ebur128=peak=true", "-f", "null", "-"],
            { label: "Listening for silence and loudness", duration: info.durationSeconds })).stderr;
          const silences = parseSilences(log, info.durationSeconds);
          const silent = silences.reduce((sum, s) => sum + (s.end - s.start), 0);
          const tail = log.slice(log.lastIndexOf("Summary:"));
          const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(tail)?.[1]);
          const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(tail)?.[1]);
          out.sound = {
            silences: silences.length, silentSeconds: round(silent), silentShare: round(silent / info.durationSeconds * 100, 1),
            longestSilenceSeconds: silences.length ? round(Math.max(...silences.map((s) => s.end - s.start))) : 0,
            firstSoundAt: silences[0]?.start === 0 ? silences[0].end : 0,
            loudnessLUFS: Number.isFinite(lufs) ? lufs : null, truePeakDb: Number.isFinite(peak) ? peak : null,
            // YouTube plays everything at about -14 LUFS: louder uploads are turned down, quieter ones stay quiet.
            youtubeNote: !Number.isFinite(lufs) ? null : lufs > -13 ? "Louder than YouTube's -14 LUFS level, so YouTube turns it down by about " + round(lufs + 14, 1) + " dB."
              : lufs < -16 ? "Quieter than YouTube's -14 LUFS level by " + round(-14 - lufs, 1) + " dB. YouTube does not turn quiet videos up, so it will sound quiet next to others."
              : "Right at YouTube's -14 LUFS playback level.",
          };
          out.silenceTimes = silences.slice(0, 400);
        }
        out.method = "FFmpeg " + FFMPEG_PINNED.version + ": cuts and hard visual changes (a frame that changes at least 4 times more than its neighbours), silences (-35 dB, 0.35 s) and EBU R128 loudness";
        return out;
      });
    }, wait);
  }

  /** Speech to text with word timings. Saves .srt, .vtt and .txt next to each other in the output folder. */
  transcribe(source, { wait = 0, language = "auto" } = {}) {
    const lang = /^[a-z]{2,3}$/.test(language || "") ? language : "auto";
    return this.within("transcribe|" + JSON.stringify(source) + "|" + lang, async () => {
      const src = await this.resolve(source);
      return this.remembered("transcribe|" + src.key + "|" + lang + "|" + WHISPER_MODEL.name, async () => {
        const info = await this.probe(src.path);
        if (!info.hasAudio) throw new AppError("That file has no sound to transcribe.", 422);
        if (info.durationSeconds > 3 * 3600) throw new AppError("Transcription is limited to 3 hours per file.", 422);
        const p = await this.ensureWhisper();
        const folder = join(this.workDir, "sound");
        await mkdir(folder, { recursive: true });
        const base = join(folder, createHash("sha256").update(src.key).digest("hex").slice(0, 24));
        await this.ffmpeg(["-i", src.path, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", base + ".wav"], { label: "Preparing the sound", duration: info.durationSeconds });
        this.progress = { label: "Transcribing with Whisper", done: 0, total: 100, unit: "%" };
        const threads = String(Math.max(2, Math.min(8, availableParallelism() - 2)));
        const done = await this.tool("whisper", ["-m", p.model, "-f", base + ".wav", "-l", lang, "-t", threads, "-ml", "1", "-sow", "-oj", "-of", base, "-pp"], {
          timeout: 3 * 3600 * 1000, cwd: this.runner ? undefined : p.whisperDir,
          onErr: (chunk) => { const m = /progress\s*=\s*(\d+)%/.exec(chunk); if (m) this.progress = { label: "Transcribing with Whisper", done: Number(m[1]), total: 100, unit: "%" }; },
        });
        let data;
        try { data = this.runner ? JSON.parse(done.stdout) : JSON.parse(await readFile(base + ".json", "utf8")); } catch {
          throw new AppError("Whisper could not transcribe that file." + (done.stderr ? " (" + done.stderr.trim().split(/\r?\n/).pop().slice(0, 160) + ")" : ""), 422);
        }
        await rm(base + ".wav", { force: true }).catch(() => {});
        await rm(base + ".json", { force: true }).catch(() => {});
        const words = (data.transcription || []).map((w) => ({ start: round(w.offsets?.from / 1000), end: round(w.offsets?.to / 1000), text: String(w.text || "").trim() }))
          .filter((w) => w.text && Number.isFinite(w.start) && !/^\[.*\]$|^\(.*\)$/.test(w.text));
        const lines = captionLines(words);
        const text = lines.map((l) => l.text).join(" ");
        const name = safeName(src.local ? basename(src.name, extname(src.name)) : src.name);
        await mkdir(this.outputDir, { recursive: true });
        const files = { srt: join(this.outputDir, name + ".srt"), vtt: join(this.outputDir, name + ".vtt"), txt: join(this.outputDir, name + ".txt") };
        await writeFile(files.srt, toSrt(lines));
        await writeFile(files.vtt, toVtt(lines));
        await writeFile(files.txt, text + "\n");
        return {
          file: src.name, videoId: src.videoId || null, durationSeconds: info.durationSeconds, language: data.result?.language || lang,
          wordCount: words.length, wordsPerMinute: round(words.length / info.durationSeconds * 60, 0),
          firstWordAt: words[0]?.start ?? null, hook: words.filter((w) => w.start < 3.5).map((w) => w.text).join(" "),
          lines, words: words.slice(0, 6000), text: text.slice(0, 60000), saved: files,
          method: "whisper.cpp " + WHISPER_PINNED.version + " with OpenAI's " + WHISPER_MODEL.label + " model, on this PC",
        };
      });
    }, wait);
  }

  /** A few pictures from the video, small enough for an assistant to look at. */
  frames(source, { count = 6, from = null, to = null, width = 480, wait = 0 } = {}) {
    const n = clamp(count, 1, 12, 6), w = clamp(width, 160, 960, 480);
    return this.within("frames|" + JSON.stringify(source) + "|" + n + "|" + from + "|" + to + "|" + w, async () => {
      const src = await this.resolve(source);
      const info = await this.probe(src.path);
      if (!info.hasVideo) throw new AppError("That file has no picture.", 422);
      const a = clamp(from, 0, info.durationSeconds, 0), b = clamp(to, a, info.durationSeconds, info.durationSeconds);
      const span = Math.max(0.1, b - a);
      const times = Array.from({ length: n }, (_, i) => round(a + (n === 1 ? 0 : span * (i + 0.5) / n)));
      const folder = join(this.workDir, "frames", createHash("sha256").update(src.key).digest("hex").slice(0, 24));
      await mkdir(folder, { recursive: true });
      const out = [];
      for (const [i, t] of times.entries()) {
        this.progress = { label: "Grabbing frames", done: i, total: n };
        const file = join(folder, t + "-" + w + ".jpg");
        if (!await isFile(file)) await this.ffmpeg(["-ss", String(t), "-i", src.path, "-frames:v", "1", "-vf", "scale=" + w + ":-2", "-q:v", "6", file], { timeout: 60000 });
        const bytes = this.runner ? Buffer.from("frame") : await readFile(file);
        out.push({ at: t, data: bytes.toString("base64"), mimeType: "image/jpeg" });
      }
      return { file: src.name, videoId: src.videoId || null, durationSeconds: info.durationSeconds, width: info.width, height: info.height, frames: out };
    }, wait);
  }

  // ---------------- making files ----------------
  async output(name, suffix, ext = ".mp4") {
    await mkdir(this.outputDir, { recursive: true });
    let path = join(this.outputDir, safeName(name) + suffix + ext);
    for (let i = 2; await isFile(path) && i < 200; i++) path = join(this.outputDir, safeName(name) + suffix + " " + i + ext);
    return path;
  }

  /** A clip from start to end, optionally reframed to 9:16 for Shorts. */
  clip(source, { start, end, vertical = "none", wait = 0 } = {}) {
    const mode = ["crop", "blur"].includes(vertical) ? vertical : "none";
    return this.within("clip|" + JSON.stringify(source) + "|" + start + "|" + end + "|" + mode, async () => {
      const src = await this.resolve(source);
      const info = await this.probe(src.path);
      const a = clamp(start, 0, info.durationSeconds, NaN), b = clamp(end, 0, info.durationSeconds, NaN);
      if (!Number.isFinite(a) || !Number.isFinite(b) || b - a < 0.5) throw new AppError("Give a start and an end at least half a second apart, inside the video.");
      if (b - a > 600) throw new AppError("A clip can be up to 10 minutes long.");
      const filters = mode === "crop" ? ["-vf", "crop='min(iw,ih*9/16)':ih,scale=1080:1920:flags=lanczos,setsar=1"]
        : mode === "blur" ? ["-filter_complex", "[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2[bg];[b]scale=1080:-2:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]", "-map", "[v]", "-map", "0:a?"]
        : [];
      const path = await this.output(src.local ? basename(src.name, extname(src.name)) : src.name, " " + stampSrt(a).slice(3, 8).replace(":", "m") + "s" + (mode === "none" ? " clip" : " short"));
      await this.ffmpeg(["-ss", String(a), "-i", src.path, "-t", String(round(b - a, 3)), ...filters, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", path], { label: "Cutting the clip", duration: b - a });
      const made = await this.probe(path);
      return { saved: path, folder: this.outputDir, fromSeconds: a, toSeconds: b, ...made, reframed: mode === "none" ? null : mode === "crop" ? "Cropped to 9:16 around the middle" : "9:16 with a blurred background" };
    }, wait);
  }

  /** A copy with the silent gaps taken out (the job auto-editor does). */
  removeSilence(source, { wait = 0, minSilence = 0.5, noiseDb = -35 } = {}) {
    const min = clamp(minSilence, 0.2, 5, 0.5), noise = clamp(noiseDb, -60, -20, -35);
    return this.within("trim|" + JSON.stringify(source) + "|" + min + "|" + noise, async () => {
      const src = await this.resolve(source);
      const info = await this.probe(src.path);
      if (!info.hasAudio) throw new AppError("That file has no sound, so there is no silence to remove.", 422);
      if (info.durationSeconds > 3600) throw new AppError("Silence removal is limited to one hour per file.", 422);
      const log = (await this.ffmpeg(["-i", src.path, "-vn", "-af", "silencedetect=noise=" + noise + "dB:d=" + min, "-f", "null", "-"], { label: "Listening for silence", duration: info.durationSeconds })).stderr;
      const silences = parseSilences(log, info.durationSeconds);
      let keep = keepSegments(silences, info.durationSeconds);
      if (!silences.length) return { saved: null, note: "No silence longer than " + min + " s was found, so nothing was cut.", ...info };
      if (keep.length > 350) throw new AppError("This file has too many separate pauses to cut in one pass. Raise the shortest silence to remove.", 422);
      const expr = keep.map((k) => "between(t," + k.start + "," + k.end + ")").join("+");
      const path = await this.output(src.local ? basename(src.name, extname(src.name)) : src.name, " tight");
      const kept = keep.reduce((sum, k) => sum + (k.end - k.start), 0);
      const video = info.hasVideo ? ["-vf", "select='" + expr + "',setpts=N/FRAME_RATE/TB", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"] : ["-vn"];
      await this.ffmpeg(["-i", src.path, ...video, "-af", "aselect='" + expr + "',asetpts=N/SR/TB", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", info.hasVideo ? path : path.replace(/\.mp4$/, ".m4a")],
        { label: "Cutting out the silence", duration: info.durationSeconds });
      const saved = info.hasVideo ? path : path.replace(/\.mp4$/, ".m4a");
      return { saved, folder: this.outputDir, originalSeconds: info.durationSeconds, newSeconds: round(kept), removedSeconds: round(info.durationSeconds - kept), cuts: silences.length,
        method: "FFmpeg silencedetect (" + noise + " dB, pauses of " + min + " s or longer), with a short breath kept around speech" };
    }, wait);
  }

  /** Saves a public video (up to the chosen height) to study frame by frame. */
  save(video, { wait = 0, height = 1080 } = {}) {
    const id = videoIdFrom(video);
    if (!id) throw new AppError("Give a YouTube video link.");
    const h = [360, 480, 720, 1080, 1440, 2160].includes(Number(height)) ? Number(height) : 1080;
    return this.within("save|" + id + "|" + h, async () => {
      const { ffmpegDir } = await this.ensureFfmpeg();
      await mkdir(this.outputDir, { recursive: true });
      this.progress = { label: "Saving the video from YouTube" };
      // The file name is decided here, from the title, so nothing has to be read back from yt-dlp's output.
      const d = await this.pub.video(id);
      const base = join(this.outputDir, safeName(d.title, id).replaceAll("%", "") + " [" + id + "]");
      await this.pub.run(["-f", "bv*+ba/b", "-S", "res:" + h + ",vcodec:h264,ext:mp4:m4a", "--merge-output-format", "mp4", "--ffmpeg-location", ffmpegDir, "--no-playlist",
        "-o", base + ".%(ext)s", "https://www.youtube.com/watch?v=" + id], 30 * 60 * 1000);
      const path = base + ".mp4";
      if (!await isFile(path)) throw new AppError("YouTube did not let that video be saved.", 502);
      return { saved: path, folder: this.outputDir, videoId: id, ...await this.probe(path), note: "Saved for your own study. Reuse someone else's footage only with their permission." };
    }, wait);
  }

  /** Where viewers rewind: YouTube's own most-replayed data, matched with what is said there. */
  async moments(video, { count = 5, length = 30 } = {}) {
    const id = videoIdFrom(video);
    if (!id) throw new AppError("Give a YouTube video link.");
    const n = clamp(count, 1, 10, 5), len = clamp(length, 10, 90, 30);
    return this.pub.cached("moments/" + id + "/" + n + "/" + len, 6 * 3600 * 1000, async () => {
      const d = await this.pub.video(id);
      const duration = Number(d.duration) || 0;
      const peaks = replayPeaks(d.heatmap, duration, { count: n, length: len });
      const cues = peaks.length ? (await this.pub.transcript(id).catch(() => ({ cues: [] }))).cues || [] : [];
      const chapters = (d.chapters || []).map((c) => ({ title: String(c.title || "").slice(0, 120), start: c.start_time, end: c.end_time }));
      return {
        videoId: id, title: String(d.title || "").slice(0, 200), durationSeconds: duration, views: d.view_count ?? null,
        moments: peaks.map((p) => ({ ...p, chapter: chapters.find((c) => p.peakAt >= c.start && p.peakAt < c.end)?.title || null,
          said: cues.filter((c) => c.start >= p.start - 1 && c.start < p.end).map((c) => c.text).join(" ").slice(0, 700) })),
        chapters: chapters.slice(0, 60),
        source: "YouTube's most-replayed graph (public data read with yt-dlp)",
        note: peaks.length ? "replayScore is 0-100 relative to this video's most replayed point." : "YouTube shows no most-replayed data for this video. It appears only once a video has enough views.",
      };
    });
  }
}
