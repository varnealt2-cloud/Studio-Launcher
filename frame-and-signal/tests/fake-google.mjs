// A stand-in for Google's OAuth, YouTube Data and YouTube Analytics endpoints.
// It answers the same shapes the real APIs return, for two channels:
//   UCaaaaaaaaaaaaaaaaaaaaaa  "Channel A"  monetized
//   UCbbbbbbbbbbbbbbbbbbbbbb  "Channel B"  not in the Partner Program (revenue is refused)
export const A = "UCaaaaaaaaaaaaaaaaaaaaaa";
export const B = "UCbbbbbbbbbbbbbbbbbbbbbb";
const REVENUE_SCOPE = "https://www.googleapis.com/auth/yt-analytics-monetary.readonly";

const channels = {
  [A]: { title: "Channel A", handle: "@channela", playlist: "UUaaaaaaaaaaaaaaaaaaaaaa", videos: ["aaaaaaaaaa1", "aaaaaaaaaa2"], monetized: true, subs: 1200, views: 450000 },
  [B]: { title: "Channel B", handle: "@channelb", playlist: "UUbbbbbbbbbbbbbbbbbbbbbb", videos: ["bbbbbbbbbb1"], monetized: false, subs: 90, views: 3100 },
};
export const PUBLIC = "UCcccccccccccccccccccccc"; // someone else's channel, public data only
channels[PUBLIC] = { title: "Other Creator", handle: "@othercreator", playlist: "UUcccccccccccccccccccccc", videos: ["ccccccccccc"], monetized: true, subs: 50000, views: 9000000 };

const ownerOf = (token) => (/^at-(UC[\w-]{22})/.exec(token || "") || [])[1];

function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function channelItem(id) {
  const c = channels[id];
  return {
    id, snippet: { title: c.title, customUrl: c.handle, description: c.title + " description", thumbnails: { default: { url: "https://i.ytimg.com/vi/x/default.jpg" } } },
    statistics: { viewCount: String(c.views), subscriberCount: String(c.subs), videoCount: String(c.videos.length) },
    contentDetails: { relatedPlaylists: { uploads: c.playlist } },
  };
}

function videoItem(id) {
  const owner = Object.keys(channels).find((c) => channels[c].videos.includes(id));
  return {
    id, snippet: { channelId: owner, channelTitle: channels[owner].title, title: "Video " + id, description: "About " + id, publishedAt: "2026-11-01T10:00:00Z", thumbnails: { default: { url: "https://i.ytimg.com/vi/" + id + "/default.jpg" } } },
    statistics: { viewCount: "1000", likeCount: "50", commentCount: "4" }, contentDetails: { duration: "PT30S" }, status: { privacyStatus: "public", embeddable: true },
  };
}

function table(headers, rows) {
  return { columnHeaders: headers.map((name) => ({ name })), rows };
}

export function fakeGoogle({ grantRevenue = true, noSplit = false, log = [] } = {}) {
  return async function transport(url, options = {}) {
    const u = new URL(url);
    const q = Object.fromEntries(u.searchParams);
    const auth = options.headers?.Authorization || "";
    log.push({ host: u.host, path: u.pathname, q, auth: Boolean(auth) });

    if (u.host === "oauth2.googleapis.com") {
      const form = new URLSearchParams(String(options.body));
      if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(form.get("client_id") || "")) return reply(401, { error: "invalid_client" });
      if (form.get("grant_type") === "authorization_code") {
        const channel = form.get("code"); // the test passes the channel id as the code
        if (!channels[channel]) return reply(400, { error: "invalid_grant" });
        const scope = "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly" + (grantRevenue ? " " + REVENUE_SCOPE : "");
        return reply(200, { access_token: "at-" + channel + "-1", refresh_token: "rt-" + channel, expires_in: 3600, scope });
      }
      if (form.get("grant_type") === "refresh_token") {
        return reply(200, { access_token: "at-" + form.get("refresh_token").slice(3) + "-2", expires_in: 3600 });
      }
    }

    if (u.host === "www.googleapis.com" && u.pathname.startsWith("/youtube/v3/")) {
      const endpoint = u.pathname.slice("/youtube/v3/".length);
      if (!auth && !q.key) return reply(403, { error: { message: "The request is missing a valid API key.", errors: [{ reason: "forbidden" }] } });
      if (endpoint === "channels") {
        if (q.mine === "true") { const owner = ownerOf(auth.slice(7)); return reply(200, { items: owner ? [channelItem(owner)] : [] }); }
        const id = q.id || Object.keys(channels).find((c) => channels[c].handle === q.forHandle);
        return reply(200, { items: id && channels[id] ? [channelItem(id)] : [] });
      }
      if (endpoint === "playlistItems") {
        const owner = Object.keys(channels).find((c) => channels[c].playlist === q.playlistId);
        return reply(200, { items: (channels[owner]?.videos || []).map((videoId) => ({ contentDetails: { videoId } })) });
      }
      if (endpoint === "videos") return reply(200, { items: q.id.split(",").filter((id) => Object.values(channels).some((c) => c.videos.includes(id))).map(videoItem) });
      if (endpoint === "search") return reply(200, { items: [{ id: { videoId: "ccccccccccc" } }] });
      if (endpoint === "commentThreads") return reply(200, { items: [{ snippet: { totalReplyCount: 1, topLevelComment: { id: "c1", snippet: { authorDisplayName: "Viewer", textDisplay: "Great hook", likeCount: 3, publishedAt: "2026-11-02T00:00:00Z" } } } }] });
    }

    if (u.host === "youtubeanalytics.googleapis.com") {
      const owner = ownerOf(auth.slice(7));
      const asked = (q.ids || "").replace("channel==", "");
      if (!owner || owner !== asked) return reply(403, { error: { code: 403, message: "Forbidden", errors: [{ reason: "forbidden" }] } });
      const metrics = (q.metrics || "").split(",");
      if (metrics.includes("estimatedRevenue")) {
        if (!channels[owner].monetized || !grantRevenue) return reply(403, { error: { code: 403, message: "Forbidden", errors: [{ reason: "forbidden" }] } });
        // Day x format: Shorts 2.75 over 650 views, long videos 1.00 over 100 views. Per day: 1.50/300 and 2.25/450. Total 3.75/750.
        if (q.dimensions === "day,creatorContentType") return noSplit ? reply(400, { error: { code: 400, message: "Unknown identifier", errors: [{ reason: "badRequest" }] } }) :
          reply(200, table(["day", "creatorContentType", "estimatedRevenue", "views"], [[q.startDate, "SHORTS", 1.0, 250], [q.startDate, "VIDEO_ON_DEMAND", 0.5, 50], [q.endDate, "SHORTS", 1.75, 400], [q.endDate, "VIDEO_ON_DEMAND", 0.5, 50]]));
        if (q.dimensions === "video,creatorContentType") return noSplit ? reply(400, { error: { code: 400, message: "Unknown identifier", errors: [{ reason: "badRequest" }] } }) :
          reply(200, table(["video", "creatorContentType", "estimatedRevenue", "views"], [["aaaaaaaaaa2", "SHORTS", 2.5, 500], ["aaaaaaaaaa1", "VIDEO_ON_DEMAND", 1.25, 250]]));
        if (q.dimensions === "day") return reply(200, table(["day", "estimatedRevenue", "views"], [[q.startDate, 1.5, 300], [q.endDate, 2.25, 450]]));
        if (q.dimensions === "video") return reply(200, table(["video", "estimatedRevenue", "views"], [["aaaaaaaaaa2", 2.5, 500], ["aaaaaaaaaa1", 1.25, 250]]));
        return reply(200, table(metrics, [metrics.map((m) => ({ estimatedRevenue: 3.75, estimatedAdRevenue: 3.0, grossRevenue: 6.0, estimatedRedPartnerRevenue: 0.75, monetizedPlaybacks: 400, playbackBasedCpm: 7.5, adImpressions: 520, cpm: 6.0, views: 750 })[m] ?? 0)]));
      }
      if (q.dimensions === "day") return reply(200, table(["day", "views", "estimatedMinutesWatched"], [[q.endDate, 100, 50]]));
      if (q.dimensions === "insightTrafficSourceType") return reply(200, table(["insightTrafficSourceType", "views", "estimatedMinutesWatched"], [["SHORTS", 600, 300], ["YT_SEARCH", 150, 90]]));
      if (q.dimensions === "elapsedVideoTimeRatio") return reply(200, table(["elapsedVideoTimeRatio", "audienceWatchRatio", "relativeRetentionPerformance"], [[0.1, 0.95, 0.6], [0.5, 0.7, 0.55], [1, 0.4, 0.5]]));
      return reply(200, table(metrics, [metrics.map(() => 10)]));
    }
    return reply(404, { error: { message: "Unknown fake endpoint " + u.host + u.pathname } });
  };
}

// ---- Public research stand-ins: Google Trends, Trending now, YouTube suggestions, captions, GitHub ----
const guard = (obj) => ")]}'\n" + JSON.stringify(obj);
export function fakePublic(base = fakeGoogle()) {
  return async function transport(url, options = {}) {
    const u = new URL(url);
    const text = (status, body, type = "text/plain") => new Response(body, { status, headers: { "Content-Type": type } });
    if (u.host === "trends.google.com" && u.pathname === "/trends/") return new Response("ok", { status: 200, headers: { "Set-Cookie": "NID=test; Path=/" } });
    if (u.host === "trends.google.com" && u.pathname === "/trends/api/explore") {
      const req = JSON.parse(u.searchParams.get("req"));
      const widgets = [{ id: "TIMESERIES", token: "t1", request: { terms: req.comparisonItem.map((c) => c.keyword) } }, ...req.comparisonItem.map((c, i) => ({ id: "RELATED_QUERIES" + (i ? "_" + i : ""), token: "r" + i, request: { keyword: c.keyword } }))];
      return text(200, guard({ widgets }));
    }
    if (u.pathname === "/trends/api/widgetdata/multiline") {
      const n = JSON.parse(u.searchParams.get("req")).terms.length;
      const timelineData = [[1, 40, 10], [2, 100, 20], [3, 60, 30], [4, 20, 40]].map(([w, a, b2]) => ({ time: String(1767225600 + w * 604800), formattedTime: "Week " + w, value: [a, b2].slice(0, n), isPartial: w === 4 }));
      return text(200, guard({ default: { timelineData } }));
    }
    if (u.pathname === "/trends/api/widgetdata/relatedsearches") {
      const k = JSON.parse(u.searchParams.get("req")).keyword;
      return text(200, guard({ default: { rankedList: [{ rankedKeyword: [{ query: k + " top", value: 100 }] }, { rankedKeyword: [{ query: k + " rising", value: 450, formattedValue: "+450%" }] }] } }));
    }
    if (u.host === "trends.google.com" && u.pathname === "/trending/rss") {
      return text(200, '<?xml version="1.0"?><rss><channel><item><title>big storm</title><ht:approx_traffic>200K+</ht:approx_traffic><pubDate>Fri, 27 Nov 2026 19:00:00 -0800</pubDate>' +
        "<ht:news_item><ht:news_item_title>Storm news</ht:news_item_title><ht:news_item_url>https://news.example/storm</ht:news_item_url><ht:news_item_source>Example</ht:news_item_source></ht:news_item></item>" +
        "<item><title>javascript:alert(1)</title><ht:news_item><ht:news_item_title>x</ht:news_item_title><ht:news_item_url>javascript:alert(1)</ht:news_item_url></ht:news_item></item></channel></rss>", "application/rss+xml");
    }
    if (u.host === "suggestqueries.google.com") {
      const q = u.searchParams.get("q");
      return text(200, JSON.stringify([q, [q, q + " explained", q + " 2026"]]), "application/json");
    }
    if (u.host === "www.youtube.com" && u.pathname === "/api/timedtext") {
      return text(200, JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: "They called it " }, { utf8: "impossible." }] }, { tStartMs: 2000, dDurationMs: 2500, segs: [{ utf8: "Then it held." }] }, { tStartMs: 5000 }] }), "application/json");
    }
    if (u.host === "api.github.com" && u.pathname.startsWith("/repos/")) {
      return text(200, JSON.stringify({ stargazers_count: 4242, forks_count: 42, pushed_at: "2026-11-27T00:00:00Z", archived: false, license: { spdx_id: "MIT" } }), "application/json");
    }
    return base(url, options);
  };
}

/** Answers yt-dlp command lines with the JSON shapes the real yt-dlp prints. */
export function fakeYtDlp(log = []) {
  const video = (id, views, likes, duration, day) => ({ id, title: "Clip " + id, view_count: views, like_count: likes, comment_count: 3, duration, upload_date: day, thumbnail: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" });
  const all = {
    sssssssssa1: video("sssssssssa1", 1000, 20, 40, "20261110"), sssssssssa2: video("sssssssssa2", 5000, 100, 35, "20261111"),
    sssssssssa3: video("sssssssssa3", 1500, 30, 38, "20261111"), sssssssssa4: video("sssssssssa4", 200, 4, 41, "20261111"),
    sssssssssa5: video("sssssssssa5", 1200, 25, 33, "20261111"), lllllllllb1: video("lllllllllb1", 300, 9, 420, "20261101"),
  };
  return async function run(args) {
    log.push(args);
    const urls = args.filter((a) => /^https:|^ytsearch/.test(a));
    if (args.includes("--flat-playlist") && urls[0]?.startsWith("ytsearch")) {
      return JSON.stringify({ entries: [{ id: "sssssssssa2", title: "Clip sssssssssa2", channel: "Someone", view_count: 5000, duration: 35, url: "https://www.youtube.com/shorts/sssssssssa2" }] });
    }
    if (args.includes("--flat-playlist")) {
      const tab = urls[0].split("/").pop();
      if (urls[0].includes("@nobody")) throw new Error("not found");
      const entries = tab === "shorts" ? ["sssssssssa1", "sssssssssa2", "sssssssssa3", "sssssssssa4", "sssssssssa5"].map((id) => ({ id })) : [{ id: "lllllllllb1" }];
      return JSON.stringify({ channel: "Some Creator", channel_id: "UCdddddddddddddddddddddd", uploader_id: "@somecreator", channel_follower_count: 777, entries });
    }
    if (args.includes("--write-comments")) {
      return JSON.stringify({ id: "sssssssssa2", title: "Clip sssssssssa2", comment_count: 2, comments: [
        { author: "@fan", text: "Do one about the 1965 blackout", like_count: 12, timestamp: 1795000000, parent: "root" },
        { author: "@reply", text: "yes", like_count: 1, timestamp: 1795000001, parent: "abc" },
        { author: "@somecreator", text: "Next week!", like_count: 30, timestamp: 1795000002, parent: "root", author_is_uploader: true }] });
    }
    if (args.includes("-J")) {
      return JSON.stringify({ ...all.sssssssssa2, automatic_captions: { "en-orig": [{ ext: "srv1", url: "https://www.youtube.com/api/timedtext?x=1" }, { ext: "json3", url: "https://www.youtube.com/api/timedtext?fmt=json3" }] } });
    }
    return urls.map((u) => all[new URL(u).searchParams.get("v")]).filter(Boolean).map((v) => JSON.stringify(v)).join("\n");
  };
}
