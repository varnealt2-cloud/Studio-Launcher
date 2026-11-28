// More public research, all without a sign-in or API key. These are the jobs the Toolbox projects do, built in:
//   - every public detail of a video, with DeArrow's community titles and SponsorBlock's segments
//   - the full list of a channel's or playlist's videos (what scrapetube does)
//   - comments across a channel's recent videos (what youtube-comment-suite does)
//   - new uploads of followed channels from YouTube's own feeds (what RSSHub and Glance show)
//   - Google News headlines, and a 30-day pulse of a topic across YouTube, Reddit, Hacker News and the news
import { PublicTools, channelUrl, videoIdFrom } from "./public-tools.mjs";
import { AppError, isVideoId, isChannelId } from "./youtube.mjs";

const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" };
const text = (value, cap = 300) => typeof value === "string" ? value.slice(0, cap) : "";
const nonNeg = (v) => Number.isFinite(Number(v)) && Number(v) >= 0 && v !== null && v !== "" ? Number(v) : null;
const isoDay = (yyyymmdd) => /^\d{8}$/.test(yyyymmdd || "") ? yyyymmdd.slice(0, 4) + "-" + yyyymmdd.slice(4, 6) + "-" + yyyymmdd.slice(6) : null;
const unescape = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
const tag = (block, name) => { const m = new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">").exec(block); return m ? unescape(m[1]) : ""; };
const attr = (block, name, attribute) => { const m = new RegExp("<" + name + "\\s[^>]*?" + attribute + '="([^"]*)"').exec(block); return m ? unescape(m[1]) : ""; };
const isoDate = (value) => { const d = new Date(value); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const country = (geo) => /^[A-Za-z]{2}$/.test(geo || "") ? geo.toUpperCase() : "US";

/** YouTube's feed for one channel → its newest uploads. */
export function parseChannelFeed(xml) {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    id: tag(e, "yt:videoId"), title: tag(e, "title").slice(0, 200), published: isoDate(tag(e, "published")),
    views: nonNeg(attr(e, "media:statistics", "views")), likes: nonNeg(attr(e, "media:starRating", "count")),
    format: /\/shorts\//.test(attr(e, "link", "href")) ? "Short" : null,
  })).filter((v) => isVideoId(v.id));
}

/** A Google News search feed → headlines. */
export function parseNews(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, e]) => {
    const source = tag(e, "source").slice(0, 80);
    const title = tag(e, "title").slice(0, 240);
    return { title: source && title.endsWith(" - " + source) ? title.slice(0, -source.length - 3) : title, source, published: isoDate(tag(e, "pubDate")), url: tag(e, "link").slice(0, 600) };
  }).filter((n) => n.title && /^https:\/\//.test(n.url));
}

Object.assign(PublicTools.prototype, {
  async page(url, timeout = 20000, headers = {}) {
    const res = await this.transport(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(timeout) }).catch(() => null);
    return res?.ok ? res : null;
  },

  /** Community data: DeArrow's clearer titles and SponsorBlock's sponsor, intro and filler segments. */
  async community(id) {
    const [branding, segments] = await Promise.all([
      this.page("https://sponsor.ajay.app/api/branding?videoID=" + id, 8000).then((r) => r?.json()).catch(() => null),
      this.page("https://sponsor.ajay.app/api/skipSegments?videoID=" + id + "&categories=" + encodeURIComponent(JSON.stringify(["sponsor", "selfpromo", "interaction", "intro", "outro", "preview", "filler", "music_offtopic"])), 8000).then((r) => r?.json()).catch(() => null),
    ]);
    return {
      dearrowTitles: (branding?.titles || []).filter((t) => t && !t.original && typeof t.title === "string").slice(0, 5).map((t) => ({ title: t.title.replace(/>/g, "").trim().slice(0, 200), votes: nonNeg(t.votes) ?? 0, locked: Boolean(t.locked) })),
      sponsorSegments: (Array.isArray(segments) ? segments : []).filter((s) => Array.isArray(s?.segment)).slice(0, 30)
        .map((s) => ({ kind: text(s.category, 30), start: Math.round(s.segment[0] * 10) / 10, end: Math.round(s.segment[1] * 10) / 10, votes: nonNeg(s.votes) ?? 0 })).sort((a, b) => a.start - b.start),
      source: "DeArrow and SponsorBlock (community-submitted, sponsor.ajay.app)",
    };
  },

  /** Every public detail of one video. */
  async videoDetails(input, { fresh = false } = {}) {
    const id = videoIdFrom(input);
    if (!id) throw new AppError("Enter a YouTube video link or ID.");
    return this.cached("details/" + id, 30 * 60 * 1000, async () => {
      const [d, community] = await Promise.all([this.video(id), this.community(id)]);
      const formats = (d.formats || []).filter((f) => f.vcodec && f.vcodec !== "none" && f.height);
      const best = formats.sort((a, b) => (b.height - a.height) || ((b.fps || 0) - (a.fps || 0)))[0];
      const vertical = best ? best.height > best.width : null;
      const thumb = typeof d.thumbnail === "string" && /^https:\/\/i\.ytimg\.com\//.test(d.thumbnail) ? d.thumbnail : null;
      return {
        id: d.id, title: text(d.title, 300), description: text(d.description, 6000),
        channel: { id: isChannelId(d.channel_id) ? d.channel_id : null, title: text(d.channel || d.uploader), handle: text(d.uploader_id || ""), subscribers: nonNeg(d.channel_follower_count), verified: Boolean(d.channel_is_verified) },
        published: d.timestamp ? new Date(d.timestamp * 1000).toISOString() : isoDay(d.upload_date), durationSeconds: nonNeg(d.duration),
        format: d.duration && d.duration <= 180 && vertical ? "Short" : d.live_status === "is_live" ? "Live" : d.was_live ? "Past live stream" : "Long video",
        views: nonNeg(d.view_count), likes: nonNeg(d.like_count), comments: nonNeg(d.comment_count),
        likeRate: d.view_count ? Math.round((d.like_count || 0) / d.view_count * 10000) / 100 : null,
        tags: (d.tags || []).slice(0, 60).map((t) => text(t, 80)), categories: (d.categories || []).slice(0, 5).map((t) => text(t, 60)), language: text(d.language || "", 12) || null,
        hashtags: [...new Set((String(d.title || "") + " " + String(d.description || "")).match(/#[\p{L}\p{N}_]{2,40}/gu) || [])].slice(0, 30),
        picture: best ? { width: best.width, height: best.height, framesPerSecond: best.fps || null, shape: vertical ? "vertical" : best.height === best.width ? "square" : "horizontal" } : null,
        captions: { uploaded: Object.keys(d.subtitles || {}).filter((k) => k !== "live_chat").slice(0, 40), automatic: Object.keys(d.automatic_captions || {}).some((k) => k.endsWith("-orig") || k === "en") },
        chapters: (d.chapters || []).slice(0, 80).map((c) => ({ title: text(c.title, 120), start: c.start_time, end: c.end_time })),
        mostReplayed: Array.isArray(d.heatmap) && d.heatmap.length > 0,
        ageRestricted: (d.age_limit || 0) >= 18, availability: text(d.availability || "public", 30), thumbnail: thumb,
        community, source: "yt-dlp (public data, no sign-in)", observed: new Date().toISOString(),
      };
    }, { fresh });
  },

  /** The whole list of a channel's Shorts and videos, or of a playlist. Fast: titles, lengths and rounded views only. */
  async channelList(input, { limit = 500, fresh = false } = {}) {
    const cap = Math.max(1, Math.min(3000, Math.round(Number(limit) || 500)));
    const value = String(input || "").trim();
    let playlist = null;
    try { playlist = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value).searchParams.get("list"); } catch {}
    if (!playlist && /^(PL|UU|FL|OL|RD)[\w-]{10,60}$/.test(value)) playlist = value;
    const base = playlist ? null : channelUrl(value);
    if (!playlist && !base) throw new AppError("Enter a channel (@handle or link) or a playlist link.");
    return this.cached("list/" + (playlist || base) + "/" + cap, 30 * 60 * 1000, async () => {
      const row = (e, format) => ({ id: e.id, title: text(e.title), durationSeconds: nonNeg(e.duration), views: nonNeg(e.view_count),
        format: format || (/\/shorts\//.test(e.url || "") ? "Short" : e.duration && e.duration <= 60 ? "Short" : "Long video") });
      this.progress = { label: "Listing videos" };
      try {
        if (playlist) {
          const [d] = await this.json(["--flat-playlist", "-J", "--playlist-end", String(cap), "https://www.youtube.com/playlist?list=" + playlist], 240000);
          if (!d) throw new AppError("YouTube could not find that playlist.", 404);
          const videos = (d.entries || []).filter((e) => isVideoId(e.id)).map((e) => row(e));
          return { kind: "playlist", title: text(d.title), channel: text(d.channel || d.uploader), count: videos.length, listedAll: videos.length < cap, videos, source: "yt-dlp (public data, no sign-in)", observed: new Date().toISOString() };
        }
        const tabs = await Promise.allSettled(["shorts", "videos", "streams"].map((tab) => this.json(["--flat-playlist", "-J", "--playlist-end", String(cap), base + "/" + tab], 240000)));
        const formats = ["Short", "Long video", "Live stream"];
        const head = tabs.find((t) => t.status === "fulfilled" && t.value[0])?.value[0];
        if (!head) throw new AppError("YouTube could not find that channel.", 404);
        const seen = new Set(), videos = [];
        tabs.forEach((t, i) => { for (const e of t.status === "fulfilled" ? t.value[0]?.entries || [] : []) if (isVideoId(e.id) && !seen.has(e.id)) { seen.add(e.id); videos.push(row(e, formats[i])); } });
        const count = (format) => videos.filter((v) => v.format === format).length;
        return { kind: "channel", title: text(head.channel || head.uploader || head.title), channelId: isChannelId(head.channel_id) ? head.channel_id : null, subscribers: nonNeg(head.channel_follower_count),
          count: videos.length, shorts: count("Short"), longVideos: count("Long video"), liveStreams: count("Live stream"), listedAll: videos.length < cap, videos,
          note: "Views here are YouTube's rounded numbers. Scan the channel for exact views, likes and dates.", source: "yt-dlp (public data, no sign-in)", observed: new Date().toISOString() };
      } finally { this.progress = null; }
    }, { fresh });
  },

  /** Top comments from a channel's most recent videos, read together so they can be searched as one. */
  async channelComments(input, { videos = 8, perVideo = 60, fresh = false } = {}) {
    const n = Math.max(1, Math.min(20, Math.round(Number(videos) || 8))), per = Math.max(10, Math.min(200, Math.round(Number(perVideo) || 60)));
    const base = channelUrl(String(input || "").trim());
    if (!base) throw new AppError("Enter a channel: @handle, link or channel ID.");
    return this.cached("channel-comments/" + base + "/" + n + "/" + per, 30 * 60 * 1000, async () => {
      const scan = await this.channelScan(base, { limit: Math.max(n, 10), fresh });
      const picked = scan.videos.filter((v) => (v.comments ?? 1) > 0).slice(0, n);
      const out = [], perVideoCounts = [];
      try {
        // Three videos at a time: quick, without hammering YouTube.
        let done = 0;
        for (let i = 0; i < picked.length; i += 3) {
          this.progress = { label: "Reading comments", done, total: picked.length };
          const batch = picked.slice(i, i + 3);
          const read = await Promise.all(batch.map((v) => this.comments(v.id, per, { fresh }).catch(() => null)));
          batch.forEach((v, j) => {
            perVideoCounts.push({ videoId: v.id, title: v.title, format: v.format, views: v.views, commentsOnYouTube: v.comments, read: read[j]?.comments.length ?? 0 });
            for (const row of read[j]?.comments || []) out.push({ ...row, videoId: v.id, videoTitle: v.title });
          });
          done += batch.length;
        }
      } finally { this.progress = null; }
      out.sort((a, b) => (b.likes || 0) - (a.likes || 0));
      return { channel: scan.channel, videos: perVideoCounts, total: out.length, comments: out, source: "yt-dlp (public data, no sign-in): top comments of the channel's newest videos", observed: new Date().toISOString() };
    }, { fresh });
  },

  /** The channel ID behind an @handle or link (kept for a month: it never changes). */
  async channelId(input) {
    const value = String(input || "").trim();
    if (isChannelId(value)) return value;
    const base = channelUrl(value);
    if (!base) throw new AppError("Enter a channel: @handle, link or channel ID.");
    const direct = /\/channel\/(UC[\w-]{22})$/.exec(base)?.[1];
    if (direct) return direct;
    const found = await this.cached("channel-id/" + base.toLowerCase(), 30 * 24 * 3600 * 1000, async () => {
      for (const tab of ["videos", "shorts"]) {
        const [d] = await this.json(["--flat-playlist", "-J", "--playlist-end", "1", base + "/" + tab], 60000).catch(() => []);
        if (isChannelId(d?.channel_id)) return { id: d.channel_id };
      }
      return { id: null };
    }, { keep: (v) => Boolean(v.id) });
    if (!found.id) throw new AppError("YouTube could not find that channel.", 404);
    return found.id;
  },

  /** The newest uploads of up to 25 channels, from YouTube's own feeds. Views in a feed can lag by a few hours. */
  async feed(channels, { fresh = false } = {}) {
    const list = [...new Set((Array.isArray(channels) ? channels : [channels]).map((c) => String(c || "").trim()).filter(Boolean))].slice(0, 25);
    if (!list.length) throw new AppError("Name at least one channel.");
    const rows = await Promise.all(list.map((entry) => this.cached("feed/" + entry.toLowerCase(), 10 * 60 * 1000, async () => {
      const id = await this.channelId(entry);
      const res = await this.page("https://www.youtube.com/feeds/videos.xml?channel_id=" + id);
      if (!res) throw new AppError("YouTube did not return that channel's feed.", 502);
      const xml = await res.text();
      return { channel: entry, channelId: id, title: tag(xml.split("<entry>")[0], "title").slice(0, 160), uploads: parseChannelFeed(xml) };
    }, { fresh, keep: (v) => v.uploads.length > 0 }).catch((error) => ({ channel: entry, error: error instanceof AppError ? error.message : "Could not read this channel's feed.", uploads: [] }))));
    const latest = rows.flatMap((r) => r.uploads.map((u) => ({ ...u, channel: r.title || r.channel }))).sort((a, b) => (b.published || "").localeCompare(a.published || "")).slice(0, 60);
    return { channels: rows.map((r) => ({ channel: r.channel, channelId: r.channelId || null, title: r.title || null, uploads: r.uploads.length, error: r.error })), latest,
      source: "YouTube channel feeds (official, public)", observed: new Date().toISOString() };
  },

  /** Google News headlines for a topic from the last days. */
  async news(query, { geo = "US", days = 7 } = {}) {
    const q = String(query || "").trim().slice(0, 120);
    if (q.length < 2) throw new AppError("Enter a topic.");
    const g = country(geo), d = Math.max(1, Math.min(30, Math.round(Number(days) || 7)));
    return this.cached("news/" + q.toLowerCase() + "/" + g + "/" + d, 15 * 60 * 1000, async () => {
      const res = await this.page("https://news.google.com/rss/search?q=" + encodeURIComponent(q + " when:" + d + "d") + "&hl=en-" + g + "&gl=" + g + "&ceid=" + g + ":en");
      if (!res) throw new AppError("Google News did not answer. Try again shortly.", 502);
      const items = parseNews(await res.text()).sort((a, b) => (b.published || "").localeCompare(a.published || "")).slice(0, 40);
      return { query: q, geo: g, days: d, items, source: "Google News", observed: new Date().toISOString() };
    }, { keep: (v) => v.items.length > 0 });
  },

  /** What people made, posted and wrote about a topic in the last 30 days. */
  async pulse(topic, { geo = "US" } = {}) {
    const q = String(topic || "").trim().slice(0, 120);
    if (q.length < 2) throw new AppError("Enter a topic.");
    const g = country(geo);
    return this.cached("pulse/" + q.toLowerCase() + "/" + g, 30 * 60 * 1000, async () => {
      const since = Math.floor(Date.now() / 1000) - 30 * 86400;
      const part = (label, make) => make().catch((error) => ({ error: error instanceof AppError ? error.message : label + " did not answer." }));
      const [youtube, reddit, hackerNews, news, searches] = await Promise.all([
        part("YouTube", async () => {
          // "EgIIBA==" is YouTube's own "uploaded this month" filter.
          const [d] = await this.json(["--flat-playlist", "-J", "--playlist-end", "25", "https://www.youtube.com/results?search_query=" + encodeURIComponent(q) + "&sp=EgIIBA%253D%253D"], 90000);
          const videos = (d?.entries || []).filter((e) => isVideoId(e.id)).map((e) => ({ id: e.id, title: text(e.title), channel: text(e.channel || e.uploader), views: nonNeg(e.view_count), durationSeconds: nonNeg(e.duration),
            format: /\/shorts\//.test(e.url || "") || (e.duration && e.duration <= 60) ? "Short" : "Long video" })).sort((a, b) => (b.views || 0) - (a.views || 0));
          return { videos, note: "Uploaded in the last month, most viewed first." };
        }),
        part("Reddit", async () => {
          const res = await this.page("https://www.reddit.com/search.json?q=" + encodeURIComponent(q) + "&sort=top&t=month&limit=20&raw_json=1", 15000, { Accept: "application/json" });
          if (!res) throw new AppError("Reddit did not answer (it often refuses programs that are not signed in).");
          const data = await res.json();
          return { posts: (data?.data?.children || []).map((c) => c.data).filter(Boolean).map((p) => ({ title: text(p.title, 300), subreddit: text(p.subreddit, 60), upvotes: nonNeg(p.score), comments: nonNeg(p.num_comments),
            published: p.created_utc ? new Date(p.created_utc * 1000).toISOString() : null, url: "https://www.reddit.com" + text(p.permalink, 300) })).slice(0, 20) };
        }),
        part("Hacker News", async () => {
          const res = await this.page("https://hn.algolia.com/api/v1/search?query=" + encodeURIComponent(q) + "&tags=story&hitsPerPage=15&numericFilters=" + encodeURIComponent("created_at_i>" + since));
          if (!res) throw new AppError("Hacker News did not answer.");
          const data = await res.json();
          return { stories: (data?.hits || []).map((h) => ({ title: text(h.title, 300), points: nonNeg(h.points), comments: nonNeg(h.num_comments), published: isoDate(h.created_at), url: "https://news.ycombinator.com/item?id=" + h.objectID }))
            .sort((a, b) => (b.points || 0) - (a.points || 0)) };
        }),
        part("Google News", async () => ({ headlines: (await this.news(q, { geo: g, days: 30 })).items.slice(0, 20) })),
        part("Google Trends", async () => {
          const t = await this.trends({ keywords: [q], geo: g, time: "today 1-m", property: "web" });
          const related = t.related?.[0] || t.terms?.[0]?.related || {};
          return { rising: (related.rising || []).slice(0, 12), top: (related.top || []).slice(0, 12) };
        }),
      ]);
      return { topic: q, geo: g, window: "last 30 days", youtube, reddit, hackerNews, news, searches,
        x: { available: false, why: "X (Twitter) no longer has a free public search, so it is not read." }, observed: new Date().toISOString() };
    }, { keep: (v) => !v.youtube.error || !v.news.error });
  },
});
