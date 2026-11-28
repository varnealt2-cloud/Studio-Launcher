// Research that works without a Google sign-in or API key:
//   - yt-dlp (github.com/yt-dlp/yt-dlp): public channel scans, exact video stats, transcripts, comments, YouTube search
//   - Google Trends (the same web endpoints maintained libraries such as trendspyg and pytrends-modern use)
//   - Google "Trending now" (official RSS feed)
//   - YouTube search autocomplete (keyword ideas)
// Everything here only reads public data.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AppError, isVideoId, isChannelId } from "./youtube.mjs";

// The yt-dlp build shipped with this release, and the SHA-256 published in that release's SHA2-256SUMS.
export const YTDLP_PINNED = {
  version: "2026.11.23",
  files: {
    x64: { name: "yt-dlp.exe", sha256: "622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c" },
    arm64: { name: "yt-dlp_arm64.exe", sha256: "9bb324203d02970b70dab6c9f6a48bd5ff185db7859d562cdacd1dc655ccb72a" },
    ia32: { name: "yt-dlp_x86.exe", sha256: "7761097c234a9b21126dcc586e22c563680978223a94b401cc6fe71eca02463c" },
  },
};
const RELEASES = "https://github.com/yt-dlp/yt-dlp/releases/download/";
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" };
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const exists = (path) => stat(path).then((s) => s.isFile(), () => false);
const text = (value, cap = 300) => typeof value === "string" ? value.slice(0, cap) : "";
const nonNeg = (v) => Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
const isoDay = (yyyymmdd) => /^\d{8}$/.test(yyyymmdd || "") ? yyyymmdd.slice(0, 4) + "-" + yyyymmdd.slice(4, 6) + "-" + yyyymmdd.slice(6) : null;
const median = (values) => {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

/** "@handle", channel URL or channel ID → the channel's base URL. */
export function channelUrl(input) {
  const value = String(input || "").trim();
  if (isChannelId(value)) return "https://www.youtube.com/channel/" + value;
  if (/^@[\w.\-]{3,40}$/u.test(value)) return "https://www.youtube.com/" + value;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    if (!/(^|\.)youtube\.com$/i.test(url.hostname)) return null;
    const [first, second] = url.pathname.split("/").filter(Boolean);
    if (first?.startsWith("@")) return "https://www.youtube.com/" + first;
    if (first === "channel" && isChannelId(second)) return "https://www.youtube.com/channel/" + second;
  } catch {}
  return null;
}

export function videoIdFrom(input) {
  const value = String(input || "").trim();
  if (isVideoId(value)) return value;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    if (url.hostname === "youtu.be") return isVideoId(url.pathname.slice(1)) ? url.pathname.slice(1) : null;
    if (!/(^|\.)youtube\.com$/i.test(url.hostname)) return null;
    const parts = url.pathname.split("/").filter(Boolean);
    const id = parts[0] === "watch" ? url.searchParams.get("v") : ["shorts", "live", "embed"].includes(parts[0]) ? parts[1] : null;
    return isVideoId(id) ? id : null;
  } catch { return null; }
}

/** Google's timed-text (json3) captions → [{start, end, text}] in seconds. */
export function parseJson3(data) {
  const cues = [];
  for (const event of data?.events || []) {
    if (!Array.isArray(event.segs)) continue;
    const words = event.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
    if (!words) continue;
    const start = (event.tStartMs || 0) / 1000;
    cues.push({ start, end: start + (event.dDurationMs || 0) / 1000, text: words.slice(0, 600) });
  }
  return cues;
}

/** Google Trends answers with a ")]}'" guard line before the JSON. */
const trendsJson = (body) => JSON.parse(body.slice(body.indexOf("{")));

export class PublicTools {
  constructor({ runtimeDir, cacheDir = null, transport = fetch, runner = null, node = process.execPath, arch = process.arch }) {
    this.dir = join(runtimeDir, "yt-dlp");
    this.cacheDir = cacheDir;        // public results kept on disk so repeat lookups are instant, even after a restart
    this.memory = new Map();         // key → { saved, value }
    this.inflight = new Map();       // key → promise, so two identical requests share one fetch
    this.videoRows = new Map();      // video id → { saved, row }: a bigger scan reuses what a smaller one just read
    this.progress = null;            // { label, done, total } while a scan runs
    this.verified = null;            // yt-dlp path already checked against its SHA-256 in this session
    this.transport = transport;
    this.runner = runner;
    this.node = node;
    this.arch = ["x64", "arm64", "ia32"].includes(arch) ? arch : "x64";
    this.cookie = null;
    this.installing = null;
  }

  // ---------------- yt-dlp ----------------
  async current() {
    try { return JSON.parse(await readFile(join(this.dir, "current.json"), "utf8")); } catch { return null; }
  }

  async status() {
    const current = await this.current();
    const path = current?.path;
    return { installed: Boolean(path && await exists(path)), version: current?.version || null, pinned: YTDLP_PINNED.version, checked: current?.installed || null };
  }

  async download(url) {
    const res = await this.transport(url, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(180000) });
    if (!res.ok) throw new AppError("Could not download yt-dlp (HTTP " + res.status + "). Check your internet connection.", 502);
    return Buffer.from(await res.arrayBuffer());
  }

  async install(version, name, expected) {
    const bytes = await this.download(RELEASES + version + "/" + name);
    if (sha256(bytes) !== expected) throw new AppError("The downloaded yt-dlp did not match its published SHA-256 checksum, so it was not used.", 502);
    const folder = join(this.dir, version);
    await mkdir(folder, { recursive: true });
    const path = join(folder, "yt-dlp.exe");
    await writeFile(path + ".part", bytes);
    await rename(path + ".part", path);
    const record = { version, path, sha256: expected, installed: new Date().toISOString() };
    await writeFile(join(this.dir, "current.json"), JSON.stringify(record));
    return record;
  }

  /** The verified yt-dlp on this PC, downloading the pinned build on first use. */
  async ensure() {
    if (this.runner) return "test-runner";
    if (this.verified && await exists(this.verified)) return this.verified;
    const current = await this.current();
    if (current?.path && await exists(current.path)) {
      if (sha256(await readFile(current.path)) === current.sha256) return this.verified = current.path;
    }
    this.verified = null;
    if (!this.installing) {
      const file = YTDLP_PINNED.files[this.arch];
      this.installing = this.install(YTDLP_PINNED.version, file.name, file.sha256).finally(() => { this.installing = null; });
    }
    return (await this.installing).path;
  }

  /** Newest yt-dlp release, verified against the SHA2-256SUMS published with it. */
  async update() {
    const res = await this.transport("https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest", { headers: { ...UA, Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new AppError("GitHub did not answer (HTTP " + res.status + "). Try again later.", 502);
    const release = await res.json();
    const version = String(release.tag_name || "");
    if (!/^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/.test(version)) throw new AppError("GitHub returned an unexpected yt-dlp release.", 502);
    const current = await this.current();
    if (current?.version === version && await exists(current.path)) return { ...current, updated: false };
    const sums = (await this.download(RELEASES + version + "/SHA2-256SUMS")).toString("utf8");
    const name = YTDLP_PINNED.files[this.arch].name;
    const line = sums.split(/\r?\n/).find((l) => l.trim().endsWith(" " + name));
    const expected = line?.split(/\s+/)[0];
    if (!/^[a-f0-9]{64}$/.test(expected || "")) throw new AppError("The release has no checksum for " + name + ".", 502);
    this.verified = null;
    return { ...await this.install(version, name, expected), updated: true };
  }

  // ---------------- cache ----------------
  cacheFile(key) { return this.cacheDir ? join(this.cacheDir, sha256(Buffer.from(key)).slice(0, 40) + ".json") : null; }

  /**
   * Returns a saved result younger than `ttl` (marked cached, with its time), otherwise makes a new one.
   * `fresh` skips the saved copy. `keep` decides whether a new result is worth saving.
   */
  async cached(key, ttl, make, { fresh = false, keep = () => true } = {}) {
    if (!fresh) {
      let hit = this.memory.get(key);
      if (!hit && this.cacheDir) {
        try { hit = JSON.parse(await readFile(this.cacheFile(key), "utf8")); } catch { hit = null; }
      }
      if (hit && Number.isFinite(hit.saved) && Date.now() - hit.saved < ttl) {
        this.memory.set(key, hit);
        return { ...hit.value, cached: true, cachedAt: new Date(hit.saved).toISOString() };
      }
    }
    if (this.inflight.has(key)) return this.inflight.get(key);
    const pending = (async () => {
      const value = await make();
      if (keep(value)) {
        const entry = { saved: Date.now(), value };
        this.memory.set(key, entry);
        if (this.memory.size > 300) this.memory.delete(this.memory.keys().next().value);
        if (this.cacheDir) {
          try {
            await mkdir(this.cacheDir, { recursive: true });
            const file = this.cacheFile(key);
            await writeFile(file + ".part", JSON.stringify(entry));
            await rename(file + ".part", file);
          } catch {}
        }
      }
      return value;
    })().finally(() => this.inflight.delete(key));
    this.inflight.set(key, pending);
    return pending;
  }

  /** Removes saved results older than a week. */
  async prune(maxAge = 7 * 24 * 3600 * 1000) {
    if (!this.cacheDir) return 0;
    let removed = 0;
    for (const name of await readdir(this.cacheDir).catch(() => [])) {
      const file = join(this.cacheDir, name);
      const info = await stat(file).catch(() => null);
      if (info && Date.now() - info.mtimeMs > maxAge) { await rm(file, { force: true }).catch(() => {}); removed++; }
    }
    return removed;
  }

  async run(args, timeout = 240000, onRow = null) {
    if (this.runner) {
      const out = await this.runner(args);
      if (onRow) for (const line of out.split(/\r?\n/)) if (line.trim().startsWith("{")) onRow();
      return out;
    }
    const exe = await this.ensure();
    const full = ["--ignore-config", "--no-warnings", "--no-progress", "--js-runtimes", "node:" + this.node, ...args];
    return new Promise((resolve, reject) => {
      const child = spawn(exe, full, { windowsHide: true });
      let out = "", err = "", size = 0, seen = 0;
      const timer = setTimeout(() => { child.kill(); reject(new AppError("YouTube took too long to answer. Try again.", 504)); }, timeout);
      child.stdout.on("data", (chunk) => {
        size += chunk.length;
        if (size >= 80 * 1024 * 1024) return;
        out += chunk;
        if (!onRow) return;
        // One finished video = one complete line of JSON.
        for (let at = out.indexOf("\n", seen); at !== -1; at = out.indexOf("\n", seen)) { if (out.slice(seen, at).trimStart().startsWith("{")) onRow(); seen = at + 1; }
      });
      child.stderr.on("data", (chunk) => { err = (err + chunk).slice(-2000); });
      child.on("error", () => { clearTimeout(timer); reject(new AppError("yt-dlp could not start.", 500)); });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0 || out.trim()) return resolve(out);
        const line = err.split(/\r?\n/).filter((l) => /ERROR/.test(l)).pop() || "";
        reject(new AppError(/not exist|unavailable|404/i.test(line) ? "YouTube could not find that channel or video." :
          /sign in|bot/i.test(line) ? "YouTube asked to confirm this isn't a bot. Try again in a few minutes." :
          "yt-dlp could not read that from YouTube." + (line ? " (" + line.replace(/^ERROR:\s*/, "").slice(0, 160) + ")" : ""), 502));
      });
    });
  }

  async json(args, timeout, onRow) {
    const out = await this.run(args, timeout, onRow);
    return out.split(/\r?\n/).filter((l) => l.trim().startsWith("{")).map((l) => JSON.parse(l));
  }

  /** Every public Short and video on a channel, with exact numbers for the newest ones and an outlier score. */
  async channelScan(input, { limit = 40, fresh = false } = {}) {
    const base = channelUrl(input);
    if (!base) throw new AppError("Enter a channel @handle or link, for example @examplechannel.");
    const cap = Math.max(1, Math.min(200, Number(limit) || 40));
    return this.cached("scan/" + base.toLowerCase() + "/" + cap, 15 * 60 * 1000, () => this.scanNow(base, cap, fresh), { fresh });
  }

  /** Exact numbers for many videos at once: several yt-dlp readers side by side, skipping what was read minutes ago. */
  async details(ids, fresh = false) {
    const recent = (id) => { const hit = this.videoRows.get(id); return hit && Date.now() - hit.saved < 10 * 60 * 1000 ? hit.row : null; };
    const need = fresh ? ids : ids.filter((id) => !recent(id));
    this.progress = { label: "Reading videos", done: ids.length - need.length, total: ids.length };
    if (need.length) {
      const readers = Math.min(6, Math.max(1, Math.ceil(need.length / 2)));
      const chunks = Array.from({ length: readers }, (_, r) => need.filter((_, i) => i % readers === r));
      const results = await Promise.allSettled(chunks.map((chunk) => this.json(
        ["--skip-download", "-j", "--extractor-args", "youtube:skip=dash,hls,translated_subs", ...chunk.map((id) => "https://www.youtube.com/watch?v=" + id)],
        30000 + chunk.length * 8000, () => { if (this.progress) this.progress.done++; })));
      if (results.every((r) => r.status === "rejected")) throw results[0].reason;
      const saved = Date.now();
      for (const r of results) if (r.status === "fulfilled") for (const row of r.value) if (isVideoId(row.id)) this.videoRows.set(row.id, { saved, row });
      if (this.videoRows.size > 3000) for (const key of [...this.videoRows.keys()].slice(0, 1000)) this.videoRows.delete(key);
    }
    return ids.map((id) => this.videoRows.get(id)?.row).filter(Boolean);
  }

  async scanNow(base, cap, fresh = false) {
    this.progress = { label: "Finding the channel's videos", done: 0, total: 0 };
    try { return await this.scanSteps(base, cap, fresh); } finally { this.progress = null; }
  }

  async scanSteps(base, cap, fresh) {
    const tabs = await Promise.allSettled(["shorts", "videos"].map((tab) => this.json(["--flat-playlist", "-J", "--playlist-end", String(cap), base + "/" + tab], 120000)));
    const listings = tabs.map((t, i) => ({ format: i ? "Long video" : "Short", data: t.status === "fulfilled" ? t.value[0] : null }));
    const any = listings.find((l) => l.data);
    if (!any) throw new AppError("YouTube could not find that channel.", 404);
    const head = any.data;
    const ids = [];
    const formatOf = new Map();
    for (const { format, data } of listings) for (const e of data?.entries || []) if (isVideoId(e.id) && !formatOf.has(e.id)) { formatOf.set(e.id, format); ids.push(e.id); }
    // Exact numbers come from each video's own page (the channel lists round them).
    const details = ids.length ? await this.details(ids, fresh) : [];
    const videos = details.filter((d) => isVideoId(d.id)).map((d) => ({
      id: d.id, title: text(d.title), format: formatOf.get(d.id) || (d.duration && d.duration <= 180 ? "Short" : "Long video"),
      views: nonNeg(d.view_count), likes: nonNeg(d.like_count), comments: nonNeg(d.comment_count), duration: nonNeg(d.duration),
      published: isoDay(d.upload_date), thumbnail: typeof d.thumbnail === "string" && /^https:\/\/i\.ytimg\.com\//.test(d.thumbnail) ? d.thumbnail : null,
    }));
    for (const format of ["Short", "Long video"]) {
      const group = videos.filter((v) => v.format === format);
      const mid = median(group.map((v) => v.views));
      for (const v of group) {
        v.outlier = mid && v.views !== null ? v.views / mid : null;
        v.likeRate = v.views ? (v.likes ?? 0) / v.views : null;
      }
    }
    videos.sort((a, b) => (b.published || "").localeCompare(a.published || ""));
    const shorts = videos.filter((v) => v.format === "Short"), longs = videos.filter((v) => v.format === "Long video");
    const summary = (group) => group.length ? { count: group.length, views: group.reduce((s, v) => s + (v.views || 0), 0), medianViews: median(group.map((v) => v.views)),
      medianDuration: median(group.map((v) => v.duration)), likeRate: (() => { const views = group.reduce((s, v) => s + (v.views || 0), 0); return views ? group.reduce((s, v) => s + (v.likes || 0), 0) / views : null; })() } : null;
    // Uploads on the same day: lower-performing Shorts often share a day with others.
    const perDay = {};
    for (const v of videos) if (v.published) perDay[v.published] = (perDay[v.published] || 0) + 1;
    return {
      source: "yt-dlp (public data, no sign-in)", observed: new Date().toISOString(),
      channel: { id: isChannelId(head.channel_id) ? head.channel_id : null, title: text(head.channel || head.uploader || head.title), handle: text(head.uploader_id || ""), subscribers: nonNeg(head.channel_follower_count), url: base },
      videos, shorts: summary(shorts), longs: summary(longs), busiestDays: Object.entries(perDay).filter(([, n]) => n > 2).sort((a, b) => b[1] - a[1]).slice(0, 5),
    };
  }

  async video(input) {
    const id = videoIdFrom(input);
    if (!id) throw new AppError("Enter a YouTube video link or ID.");
    const [d] = await this.json(["--skip-download", "-J", "https://www.youtube.com/watch?v=" + id], 90000);
    if (!d) throw new AppError("YouTube could not find that video.", 404);
    return d;
  }

  /** Captions as timed lines. Uses uploaded captions first, then YouTube's automatic ones. */
  async transcript(input, language = "en", { fresh = false } = {}) {
    const id = videoIdFrom(input);
    if (!id) throw new AppError("Enter a YouTube video link or ID.");
    // Captions rarely change; a video without captions yet is asked again next time.
    return this.cached("transcript/" + id + "/" + language, 24 * 60 * 60 * 1000, () => this.transcriptNow(id, language), { fresh, keep: (t) => t.cues.length > 0 });
  }

  async transcriptNow(input, language) {
    const d = await this.video(input);
    const pick = (tracks) => {
      if (!tracks) return null;
      const key = Object.keys(tracks).find((k) => k === language) || Object.keys(tracks).find((k) => k.startsWith(language)) || Object.keys(tracks).find((k) => k.endsWith("-orig"));
      return key ? { key, track: tracks[key].find((t) => t.ext === "json3") } : null;
    };
    const chosen = pick(d.subtitles) || pick(d.automatic_captions);
    if (!chosen?.track?.url) return { videoId: d.id, title: text(d.title), source: null, cues: [], note: "This video has no captions yet." };
    const res = await this.transport(chosen.track.url, { headers: UA, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new AppError("YouTube did not return the captions (HTTP " + res.status + ").", 502);
    const cues = parseJson3(await res.json());
    return { videoId: d.id, title: text(d.title), duration: nonNeg(d.duration), language: chosen.key, source: d.subtitles?.[chosen.key] ? "Uploaded captions" : "Automatic captions", cues };
  }

  async comments(input, max = 100, { fresh = false } = {}) {
    const id = videoIdFrom(input);
    if (!id) throw new AppError("Enter a YouTube video link or ID.");
    const n = Math.max(1, Math.min(500, Number(max) || 100));
    return this.cached("comments/" + id + "/" + n, 15 * 60 * 1000, () => this.commentsNow(id, n), { fresh });
  }

  async commentsNow(id, n) {
    const [d] = await this.json(["--skip-download", "-J", "--write-comments", "--extractor-args", "youtube:max_comments=" + n + ",all," + n + ",0;comment_sort=top", "https://www.youtube.com/watch?v=" + id], 180000);
    const comments = (d?.comments || []).filter((c) => c.parent === "root" || !c.parent).map((c) => ({
      author: text(c.author, 120), text: text(c.text, 1500), likes: nonNeg(c.like_count), replies: 0, published: c.timestamp ? new Date(c.timestamp * 1000).toISOString() : null, creator: Boolean(c.author_is_uploader),
    }));
    return { videoId: id, title: text(d?.title), total: nonNeg(d?.comment_count), comments, source: "yt-dlp (public data, no sign-in)" };
  }

  async search(query, count = 20) {
    const q = String(query || "").trim().slice(0, 150);
    if (q.length < 2) throw new AppError("Enter something to search for.");
    const n = Math.max(1, Math.min(50, Number(count) || 20));
    return this.cached("search/" + q.toLowerCase() + "/" + n, 30 * 60 * 1000, () => this.searchNow(q, n));
  }

  async searchNow(q, n) {
    const [d] = await this.json(["--flat-playlist", "-J", "ytsearch" + n + ":" + q], 90000);
    return {
      query: q, source: "yt-dlp (public YouTube search)",
      videos: (d?.entries || []).filter((e) => isVideoId(e.id)).map((e) => ({ id: e.id, title: text(e.title), channelTitle: text(e.channel || e.uploader), views: nonNeg(e.view_count), duration: nonNeg(e.duration),
        format: /\/shorts\//.test(e.url || "") || (e.duration && e.duration <= 60) ? "Short" : null })),
    };
  }

  // ---------------- Google Trends ----------------
  async trendsFetch(url, attempt = 0) {
    if (!this.cookie) {
      this.cookieRequest ||= this.transport("https://trends.google.com/trends/?geo=US", { headers: UA, signal: AbortSignal.timeout(20000) }).catch(() => null)
        .then((home) => (home?.headers?.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ")).finally(() => { this.cookieRequest = null; });
      this.cookie = await this.cookieRequest;
    }
    let res;
    try { res = await this.transport(url, { headers: { ...UA, Cookie: this.cookie || "" }, signal: AbortSignal.timeout(25000) }); }
    catch { throw new AppError("Could not reach Google Trends. Check your internet connection.", 503); }
    if (res.status === 429 && attempt < 2) {
      this.cookie = null;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      return this.trendsFetch(url, attempt + 1);
    }
    if (res.status === 429) throw new AppError("Google Trends is limiting requests right now. Wait a minute and try again.", 429);
    if (!res.ok) throw new AppError("Google Trends did not answer (HTTP " + res.status + ").", 502);
    return trendsJson(await res.text());
  }

  /** Interest over time (0–100, relative) for up to 5 terms, plus top and rising related searches. */
  async trends({ keywords, geo = "", time = "today 12-m", property = "youtube", fresh = false } = {}) {
    const terms = [...new Set((Array.isArray(keywords) ? keywords : [keywords]).map((k) => String(k || "").trim().slice(0, 100)).filter(Boolean))].slice(0, 5);
    if (!terms.length) throw new AppError("Enter at least one search term.");
    const g = String(geo || "").toUpperCase();
    if (g && !/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(g)) throw new AppError("Use a two-letter country code, like US or GB, or leave it empty for worldwide.");
    const times = ["now 1-d", "now 7-d", "today 1-m", "today 3-m", "today 12-m", "today 5-y"];
    if (!times.includes(time)) throw new AppError("Choose a time range Google Trends supports.");
    const gprop = property === "youtube" ? "youtube" : "";
    return this.cached("trends/" + JSON.stringify([terms.map((t) => t.toLowerCase()), g, time, gprop]), 60 * 60 * 1000, () => this.trendsNow(terms, g, time, gprop), { fresh, keep: (t) => t.points.length > 0 });
  }

  async trendsNow(terms, g, time, gprop) {
    const req = { comparisonItem: terms.map((keyword) => ({ keyword, geo: g, time })), category: 0, property: gprop };
    const explore = await this.trendsFetch("https://trends.google.com/trends/api/explore?hl=en-US&tz=0&req=" + encodeURIComponent(JSON.stringify(req)));
    const widgets = explore.widgets || [];
    const timeline = widgets.find((w) => w.id === "TIMESERIES");
    const relWidgets = widgets.filter((w) => w.id.startsWith("RELATED_QUERIES"));
    // The chart and each term's related searches are separate requests: ask for them side by side.
    const widget = (kind, w) => this.trendsFetch("https://trends.google.com/trends/api/widgetdata/" + kind + "?hl=en-US&tz=0&req=" + encodeURIComponent(JSON.stringify(w.request)) + "&token=" + w.token);
    const [line, ...relatedResults] = await Promise.all([
      timeline ? widget("multiline", timeline) : null,
      ...relWidgets.map((w) => widget("relatedsearches", w).then((value) => ({ value }), (error) => ({ error }))),
    ]);
    const points = (line?.default?.timelineData || []).map((p) => ({ time: new Date(Number(p.time) * 1000).toISOString(), label: text(p.formattedTime, 60), values: (p.value || []).map(Number), partial: Boolean(p.isPartial) }));
    const related = relatedResults.map((r, i) => {
      if (r.error) return { keyword: terms[i] || terms[0], top: [], rising: [], error: r.error.message };
      const lists = r.value?.default?.rankedList || [];
      return {
        keyword: terms[i] || terms[0],
        top: (lists[0]?.rankedKeyword || []).slice(0, 25).map((k) => ({ query: text(k.query, 120), value: Number(k.value) })),
        rising: (lists[1]?.rankedKeyword || []).slice(0, 25).map((k) => ({ query: text(k.query, 120), value: Number(k.value), label: text(k.formattedValue, 20) })),
      };
    });
    const averages = terms.map((_, i) => { const v = points.filter((p) => !p.partial).map((p) => p.values[i]).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; });
    return { source: "Google Trends" + (gprop ? " · YouTube Search" : " · Web Search"), terms, geo: g || "Worldwide", time, property: gprop || "web", points, averages, related, observed: new Date().toISOString(),
      note: "Values are relative interest (100 = the peak for these terms in this range), not search counts." };
  }

  /** What people are searching for right now in a country (Google's official Trending Now feed). */
  async trendingNow(geo = "US") {
    const g = String(geo || "US").toUpperCase();
    if (!/^[A-Z]{2}$/.test(g)) throw new AppError("Use a two-letter country code, like US or GB.");
    return this.cached("now/" + g, 10 * 60 * 1000, () => this.trendingNowFetch(g), { keep: (t) => t.items.length > 0 });
  }

  async trendingNowFetch(g) {
    const res = await this.transport("https://trends.google.com/trending/rss?geo=" + g, { headers: UA, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!res?.ok) throw new AppError("Google Trends did not answer. Try again shortly.", 502);
    const xml = await res.text();
    const tag = (block, name) => { const m = new RegExp("<" + name + ">([\\s\\S]*?)</" + name + ">").exec(block); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim() : ""; };
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 30).map(([, block]) => ({
      title: tag(block, "title").slice(0, 160), traffic: tag(block, "ht:approx_traffic").slice(0, 20), published: tag(block, "pubDate").slice(0, 60),
      news: [...block.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/g)].slice(0, 3).map(([, n]) => ({ title: tag(n, "ht:news_item_title").slice(0, 200), source: tag(n, "ht:news_item_source").slice(0, 80), url: tag(n, "ht:news_item_url").slice(0, 500) }))
        .filter((n) => /^https:\/\//.test(n.url)),
    })).filter((i) => i.title);
    return { source: "Google Trends · Trending now", geo: g, items, observed: new Date().toISOString() };
  }

  /** YouTube search autocomplete for a seed, optionally expanded with a–z ("seed a", "seed b", …). */
  async keywords(seed, { expand = true, language = "en" } = {}) {
    const q = String(seed || "").trim().slice(0, 100);
    if (q.length < 2) throw new AppError("Enter a topic or the start of a search.");
    const hl = /^[a-z]{2}$/.test(language) ? language : "en";
    return this.cached("keywords/" + q.toLowerCase() + "/" + Boolean(expand) + "/" + hl, 12 * 60 * 60 * 1000, () => this.keywordsNow(q, expand, hl), { keep: (k) => k.ideas.length > 0 });
  }

  async keywordsNow(q, expand, hl) {
    const ask = async (query) => {
      const res = await this.transport("https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=" + hl + "&q=" + encodeURIComponent(query), { headers: UA, signal: AbortSignal.timeout(15000) }).catch(() => null);
      if (!res?.ok) return [];
      const data = await res.json().catch(() => null);
      return Array.isArray(data?.[1]) ? data[1].map((s) => String(s).slice(0, 150)) : [];
    };
    const seen = new Map();
    const add = (list, from) => { for (const s of list) if (!seen.has(s)) seen.set(s, from); };
    add(await ask(q), q);
    if (expand) {
      const letters = "abcdefghijklmnopqrstuvwxyz".split("");
      for (let i = 0; i < letters.length; i += 6) {
        const batch = letters.slice(i, i + 6);
        const results = await Promise.all(batch.map((l) => ask(q + " " + l)));
        results.forEach((list, j) => add(list, q + " " + batch[j]));
      }
      add(await ask("how " + q), "how " + q);
      add(await ask("why " + q), "why " + q);
    }
    return { seed: q, source: "YouTube search suggestions", ideas: [...seen].map(([idea, from]) => ({ idea, from })), observed: new Date().toISOString() };
  }
}
