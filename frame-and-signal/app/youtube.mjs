import { createHash } from "node:crypto";
import { randomToken } from "./storage.mjs";

const DATA = "https://www.googleapis.com/youtube/v3/";
const REPORTS = "https://youtubeanalytics.googleapis.com/v2/reports";
const TOKEN = "https://oauth2.googleapis.com/token";
const READ_SCOPES = ["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/yt-analytics.readonly"];
const REVENUE_SCOPE = "https://www.googleapis.com/auth/yt-analytics-monetary.readonly";
const SCOPES = [...READ_SCOPES, REVENUE_SCOPE];
const channelsPart = "snippet,statistics,contentDetails";
const videoPart = "snippet,statistics,contentDetails,status";

export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const text = (value, cap) => typeof value === "string" ? value.slice(0, cap) : "";
export const isVideoId = (value) => typeof value === "string" && /^[\w-]{11}$/.test(value);
export const isChannelId = (value) => typeof value === "string" && /^UC[\w-]{22}$/.test(value);
const utcStamp = () => new Date().toISOString();
const pacificDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });

export function defaultWindow() {
  const end = new Date(Date.now() - 86400000);
  const start = new Date(end.getTime() - 27 * 86400000);
  return { start: pacificDay.format(start), end: pacificDay.format(end) };
}

function validDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function reportWindow(input = {}) {
  const fallback = defaultWindow();
  const start = input.start || fallback.start, end = input.end || fallback.end;
  if (!validDay(start) || !validDay(end) || end < start || start < "2005-02-14" || end > pacificDay.format(new Date())) {
    throw new AppError("Choose a valid report date range through today, Pacific time.");
  }
  return { start, end };
}


function durationSeconds(duration) {
  const match = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(duration || "");
  if (!match) return null;
  return (+match[1] || 0) * 86400 + (+match[2] || 0) * 3600 + (+match[3] || 0) * 60 + (+match[4] || 0);
}

const stat = (value) => value !== undefined && /^\d+$/.test(String(value)) ? Number(value) : null;
const image = (images) => ["maxres", "high", "medium", "default"].map((key) => images?.[key]?.url).find((url) => /^https:\/\/(?:[\w-]+\.)*(?:ytimg\.com|ggpht\.com)\//i.test(url || "")) || null;

export function channelProfile(item) {
  return {
    id: item.id,
    title: text(item.snippet?.title, 300),
    handle: text(item.snippet?.customUrl, 150),
    description: text(item.snippet?.description, 2500),
    thumbnail: image(item.snippet?.thumbnails),
    playlist: item.contentDetails?.relatedPlaylists?.uploads || null,
    stats: {
      views: stat(item.statistics?.viewCount),
      subscribers: item.statistics?.hiddenSubscriberCount ? null : stat(item.statistics?.subscriberCount),
      videos: stat(item.statistics?.videoCount),
    },
    observed: utcStamp(),
  };
}

function videoProfile(item) {
  return {
    id: item.id,
    channelId: item.snippet?.channelId || "",
    channelTitle: text(item.snippet?.channelTitle, 300),
    title: text(item.snippet?.title, 300),
    description: text(item.snippet?.description, 6000),
    tags: Array.isArray(item.snippet?.tags) ? item.snippet.tags.slice(0, 65) : [],
    thumbnail: image(item.snippet?.thumbnails),
    published: item.snippet?.publishedAt || null,
    duration: durationSeconds(item.contentDetails?.duration),
    views: stat(item.statistics?.viewCount),
    likes: stat(item.statistics?.likeCount),
    commentCount: stat(item.statistics?.commentCount),
    visibility: item.status?.privacyStatus || null,
    embeddable: item.status?.embeddable !== false,
    observed: utcStamp(),
  };
}

function parseColumns(report) {
  const headers = report.columnHeaders?.map((header) => header.name) || [];
  return (report.rows || []).map((row) => Object.fromEntries(headers.map((name, i) => [name, row[i]])));
}

// Revenue arithmetic. Values stay unrounded; only the screen rounds them.
export const num = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
export const rpm = (revenue, views) => revenue !== null && revenue !== undefined && views > 0 ? revenue / views * 1000 : null;
const round2 = (v) => Math.round(v * 100) / 100;
export function contentType(value) {
  const v = String(value || "").toLowerCase();
  if (v.includes("short")) return "Shorts";
  if (v.includes("live")) return "Live";
  if (v.includes("story")) return "Stories";
  if (v.includes("demand") || v.includes("video")) return "Long videos";
  return "Other";
}

function safeProviderMessage(payload, status) {
  const provider = payload?.error;
  const reason = typeof provider === "object" && provider ? provider.errors?.[0]?.reason : "";
  const known = {
    quotaExceeded: "The YouTube project reached its quota. Try again after the quota resets.",
    dailyLimitExceeded: "The YouTube project reached its quota. Try again after the quota resets.",
    accessNotConfigured: "Enable the matching YouTube API in the Google Cloud project for these credentials.",
    commentsDisabled: "This video’s comments are disabled.",
    videoNotFound: "YouTube could not find that video.",
    channelNotFound: "YouTube could not find that channel.",
    forbidden: "Google denied this request. Check the channel you authorized and the API settings.",
    insufficientPermissions: "Reconnect the channel and tick every read-only permission Google asks for.",
  };
  if (known[reason]) return known[reason];
  if (provider === "invalid_grant") return "Google could not refresh or complete consent. Reconnect the correct channel in Settings.";
  if (provider === "invalid_client") return "Google rejected the client file. Download a new Desktop app OAuth JSON from your Google Cloud project.";
  const message = typeof provider?.message === "string" ? provider.message : "";
  if (/api key not valid|api_key_invalid/i.test(message)) return "Google rejected the Data API key. Check the key and its restrictions.";
  if (/has not been used|it is disabled|service_disabled/i.test(message)) return known.accessNotConfigured;
  if (status === 401) return "Google needs you to reconnect the channel.";
  if (status === 429) return "YouTube is limiting requests. Try again shortly.";
  if (status >= 500) return "YouTube is temporarily unavailable. Try again shortly.";
  return "Google declined this request (HTTP " + status + "). Check the channel, reporting dates and API permissions.";
}

export class YouTube {
  constructor(storage, transport = fetch) {
    this.storage = storage;
    this.transport = transport;
    this.refreshing = new Map();
  }

  async request(base, params, options = {}) {
    const url = new URL(base);
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== null && value !== undefined && value !== "") url.searchParams.set(key, String(value));
    }
    let response;
    try {
      response = await this.transport(url, { ...options, redirect: "error", signal: AbortSignal.timeout(17000) });
    } catch {
      throw new AppError("Could not reach Google. Check your internet connection and try again.", 503);
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new AppError(safeProviderMessage(body, response.status), response.status >= 400 && response.status < 600 ? response.status : 502);
    return body;
  }

  token(fields) {
    return this.request(TOKEN, {}, { method: "POST", body: new URLSearchParams(fields) });
  }

  static readClient(client) {
    const installed = client?.installed;
    if (typeof installed?.client_id !== "string" || !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(installed.client_id) ||
      typeof installed.client_secret !== "string" || !installed.client_secret || installed.client_secret.length > 300) {
      throw new AppError("Choose the OAuth client JSON for a Google Cloud Desktop app.");
    }
    return { client_id: installed.client_id, client_secret: installed.client_secret };
  }

  /** Starts Google sign-in. With no file, the client saved from an earlier sign-in is reused. */
  beginOAuth(client, redirect) {
    const secret = client ? YouTube.readClient(client) : this.storage.credentials.client;
    if (!secret?.client_id) throw new AppError("Choose the OAuth client JSON from your Google Cloud project first.");
    const state = randomToken();
    const verifier = randomToken(48);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: secret.client_id, redirect_uri: redirect, response_type: "code", scope: SCOPES.join(" "),
      access_type: "offline", prompt: "consent select_account", state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    });
    return { url: url.href, state, verifier, secret, redirect, expires: Date.now() + 10 * 60 * 1000 };
  }

  async finishOAuth(pending, code) {
    const grant = await this.token({ ...pending.secret, code, code_verifier: pending.verifier, redirect_uri: pending.redirect, grant_type: "authorization_code" });
    if (!grant.access_token || !grant.refresh_token) {
      throw new AppError("Google did not return an offline refresh token. Reconnect and approve the consent prompt.");
    }
    const query = await this.request(DATA + "channels", { part: channelsPart, mine: "true", maxResults: 50 }, { headers: { Authorization: "Bearer " + grant.access_token } });
    const channels = (query.items || []).filter((item) => isChannelId(item.id)).map(channelProfile);
    if (!channels.length) throw new AppError("Google signed you in, but it returned no YouTube channel. Choose the owner or Brand Account in the consent window.");
    // Google returns the scopes the person actually ticked on the consent screen.
    const granted = typeof grant.scope === "string" ? grant.scope.split(/\s+/) : SCOPES;
    const revenue = granted.includes(REVENUE_SCOPE);
    const credentials = {
      ...pending.secret, access: grant.access_token, refresh: grant.refresh_token, expires: Date.now() + (Number(grant.expires_in) || 3600) * 1000,
    };
    await this.storage.changeCredentials((secrets) => {
      secrets.client = { ...pending.secret };
      for (const channel of channels) secrets.accounts[channel.id] = { ...credentials };
    });
    const stamp = utcStamp();
    await this.storage.edit((state) => {
      const connected = new Map(state.channels.map((channel) => [channel.id, channel]));
      for (const channel of channels) {
        const before = connected.get(channel.id);
        connected.set(channel.id, { ...before, ...channel, revenueAccess: revenue, connected: before?.connected || stamp });
      }
      state.channels = [...connected.values()];
    });
    return channels.map((channel) => ({ ...channel, revenueAccess: revenue }));
  }

  async access(channelId, force = false) {
    const account = this.storage.credentials.accounts[channelId];
    if (!account) throw new AppError("Connect this YouTube channel in Settings.", 401);
    if (!force && Date.now() < account.expires - 60_000) return account.access;
    if (this.refreshing.has(channelId)) return this.refreshing.get(channelId);
    const refresh = (async () => {
      const result = await this.token({ client_id: account.client_id, client_secret: account.client_secret, refresh_token: account.refresh, grant_type: "refresh_token" });
      if (!result.access_token) throw new AppError("Google did not return a refreshed token. Reconnect the channel.", 401);
      await this.storage.changeCredentials((secrets) => {
        if (secrets.accounts[channelId]?.refresh !== account.refresh) throw new AppError("This channel was disconnected.", 401);
        secrets.accounts[channelId] = { ...account, access: result.access_token, refresh: result.refresh_token || account.refresh, expires: Date.now() + (Number(result.expires_in) || 3600) * 1000 };
      });
      return result.access_token;
    })().finally(() => this.refreshing.delete(channelId));
    this.refreshing.set(channelId, refresh);
    return refresh;
  }

  async authorized(base, params, channelId) {
    const access = await this.access(channelId);
    try {
      return await this.request(base, params, { headers: { Authorization: "Bearer " + access } });
    } catch (error) {
      if (error.status !== 401) throw error;
      const renewed = await this.access(channelId, true);
      return this.request(base, params, { headers: { Authorization: "Bearer " + renewed } });
    }
  }

  async data(endpoint, params, ownerChannel) {
    if (ownerChannel) return this.authorized(DATA + endpoint, params, ownerChannel);
    const { key, accounts } = this.storage.credentials;
    if (key) return this.request(DATA + endpoint, { ...params, key });
    const connected = Object.keys(accounts)[0];
    if (connected) return this.authorized(DATA + endpoint, params, connected);
    throw new AppError("Connect a YouTube account or add a YouTube Data API key in Settings.", 428);
  }

  async videos(ids, owner) {
    if (!ids.length) return [];
    const result = await this.data("videos", { part: videoPart, id: ids.join(",") }, owner);
    return (result.items || []).filter((item) => isVideoId(item.id)).map(videoProfile);
  }

  async channel(reference, owner) {
    const filter = reference.type === "handle" ? { forHandle: reference.id } : { id: reference.id };
    const result = await this.data("channels", { part: channelsPart, ...filter }, owner);
    const item = result.items?.find((entry) => isChannelId(entry.id));
    if (!item) throw new AppError("No channel matched that link or handle.", 404);
    return channelProfile(item);
  }

  async uploads(channel, page, owner) {
    if (!channel.playlist) return { videos: [], next: null, observed: utcStamp() };
    const list = await this.data("playlistItems", { part: "contentDetails", playlistId: channel.playlist, maxResults: 32, pageToken: page }, owner);
    const ids = (list.items || []).map((item) => item.contentDetails?.videoId).filter(isVideoId);
    const videos = await this.videos(ids, owner);
    const byId = new Map(videos.map((video) => [video.id, video]));
    return { videos: ids.map((id) => byId.get(id)).filter((video) => video && video.channelId === channel.id && (owner || video.visibility === "public")), next: list.nextPageToken || null, observed: utcStamp() };
  }

  async comments(id, page, owner) {
    if (!isVideoId(id)) throw new AppError("Choose a YouTube video first.");
    const result = await this.data("commentThreads", { part: "snippet", videoId: id, textFormat: "plainText", order: "relevance", maxResults: 35, pageToken: page }, owner);
    return {
      comments: (result.items || []).map((item) => {
        const top = item.snippet?.topLevelComment?.snippet;
        return { id: item.snippet?.topLevelComment?.id, author: text(top?.authorDisplayName, 150), text: text(top?.textDisplay, 1300), likes: stat(top?.likeCount), published: top?.publishedAt, replies: item.snippet?.totalReplyCount || 0 };
      }).filter((comment) => comment.text),
      next: result.nextPageToken || null,
      observed: utcStamp(),
    };
  }

  /**
   * Owner revenue for one channel. Google only returns these figures to the channel owner, for channels in the
   * YouTube Partner Program, and only when the revenue permission was ticked at sign-in.
   */
  async revenue(channel, window, currency = "USD") {
    const params = { ids: "channel==" + channel.id, startDate: window.start, endDate: window.end, currency };
    const analytics = (overrides) => this.authorized(REPORTS, { ...params, ...overrides }, channel.id);
    const full = "estimatedRevenue,estimatedAdRevenue,grossRevenue,estimatedRedPartnerRevenue,monetizedPlaybacks,playbackBasedCpm,adImpressions,cpm,views";
    const basic = "estimatedRevenue,estimatedAdRevenue,grossRevenue,monetizedPlaybacks,playbackBasedCpm,cpm,views";
    let totals;
    try {
      try {
        totals = await analytics({ metrics: full });
      } catch (error) {
        if (error.status !== 400) throw error;
        totals = await analytics({ metrics: basic });
      }
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        throw new AppError("YouTube did not share revenue for " + channel.title + ". Revenue needs a channel in the YouTube Partner Program, " +
          "signed in as its owner, with the revenue permission ticked. Reconnect the channel in Settings to grant it.", 403);
      }
      throw error;
    }
    // Daily figures split by format (Shorts, long videos, live). If Google refuses the split, fall back to plain daily rows.
    const tryBoth = async (first, second) => { try { return { rows: parseColumns(await analytics(first)), split: true }; } catch (e) {
      if (e.status !== 400) throw e; return { rows: parseColumns(await analytics(second)), split: false }; } };
    const related = await Promise.allSettled([
      tryBoth({ dimensions: "day,creatorContentType", metrics: "estimatedRevenue,views", sort: "day" }, { dimensions: "day", metrics: "estimatedRevenue,views", sort: "day" }),
      tryBoth({ dimensions: "video,creatorContentType", metrics: "estimatedRevenue,views", sort: "-estimatedRevenue", maxResults: 200 },
        { dimensions: "video", metrics: "estimatedRevenue,views", sort: "-estimatedRevenue", maxResults: 200 }),
    ]);
    const result = (i) => related[i].status === "fulfilled" ? related[i].value : { rows: [], split: false };
    const warnings = related.map((item, i) => item.status === "rejected" ? ["Daily revenue", "Revenue by video"][i] + ": " + item.reason.message : null).filter(Boolean);
    const metrics = parseColumns(totals)[0] || {};
    const views = num(metrics.views);
    const earned = num(metrics.estimatedRevenue);

    // Days: one row per date, formats added together.
    const dayMap = new Map();
    const typeMap = new Map();
    for (const row of result(0).rows) {
      const d = dayMap.get(row.day) || { day: row.day, revenue: 0, views: 0 };
      d.revenue += num(row.estimatedRevenue) ?? 0;
      d.views += num(row.views) ?? 0;
      dayMap.set(row.day, d);
      if (result(0).split) {
        const type = contentType(row.creatorContentType);
        const t = typeMap.get(type) || { type, revenue: 0, views: 0 };
        t.revenue += num(row.estimatedRevenue) ?? 0;
        t.views += num(row.views) ?? 0;
        typeMap.set(type, t);
      }
    }
    const days = [...dayMap.values()].sort((x, y) => x.day.localeCompare(y.day)).map((d) => ({ ...d, rpm: rpm(d.revenue, d.views) }));
    const formats = [...typeMap.values()].filter((t) => t.views || t.revenue).sort((x, y) => y.revenue - x.revenue)
      .map((t) => ({ ...t, rpm: rpm(t.revenue, t.views), share: earned ? t.revenue / earned : null }));

    // Videos: every earning video Google returns (up to 200), with its own RPM.
    let videos = result(1).rows.filter((row) => isVideoId(row.video)).map((row) => {
      const revenue = num(row.estimatedRevenue) ?? 0, v = num(row.views) ?? 0;
      return { id: row.video, type: row.creatorContentType ? contentType(row.creatorContentType) : null, revenue, views: v, rpm: rpm(revenue, v) };
    });
    if (videos.length) {
      try {
        const details = new Map();
        for (let i = 0; i < videos.length; i += 50) {
          for (const v of await this.videos(videos.slice(i, i + 50).map((x) => x.id), channel.id)) details.set(v.id, v);
        }
        videos = videos.map((v) => {
          const d = details.get(v.id);
          return { ...v, title: d?.title || v.id, thumbnail: d?.thumbnail || null, published: d?.published || null,
            type: v.type || (d?.duration && d.duration <= 180 ? "Shorts" : d?.duration ? "Long videos" : null) };
        });
      } catch (error) {
        warnings.push("Video titles: " + error.message);
      }
    }

    // Cross-check: the daily rows should add up to the total. YouTube rounds each row, so allow a cent per day.
    const dailySum = days.reduce((sum, d) => sum + d.revenue, 0);
    const checks = earned === null || !days.length ? null : {
      dailyRevenue: round2(dailySum), totalRevenue: round2(earned), difference: round2(dailySum - earned),
      matches: Math.abs(dailySum - earned) <= Math.max(0.02, days.length * 0.01),
    };
    if (checks && !checks.matches) warnings.push("The daily rows add up to " + checks.dailyRevenue + " but the total is " + checks.totalRevenue + ". YouTube is probably still finalising recent days.");
    const ad = num(metrics.estimatedAdRevenue), premium = num(metrics.estimatedRedPartnerRevenue);
    const other = earned !== null && ad !== null ? earned - ad - (premium ?? 0) : null;
    const monetized = num(metrics.monetizedPlaybacks);
    return {
      id: "revenue-" + randomToken(12),
      source: "YouTube Analytics API",
      channelId: channel.id,
      currency,
      ...window,
      dataThrough: days.filter((d) => d.views || d.revenue).at(-1)?.day || null,
      observed: utcStamp(),
      metrics: {
        estimatedRevenue: earned,
        estimatedAdRevenue: ad,
        estimatedRedPartnerRevenue: premium,
        otherRevenue: other !== null && Math.abs(other) >= 0.005 ? other : 0,
        grossRevenue: num(metrics.grossRevenue),
        monetizedPlaybacks: monetized,
        monetizedRate: monetized !== null && views ? monetized / views : null,
        adImpressions: num(metrics.adImpressions),
        cpm: num(metrics.cpm),
        playbackBasedCpm: num(metrics.playbackBasedCpm),
        views,
        rpm: rpm(earned, views),
      },
      formats,
      days,
      videos,
      checks,
      warnings,
    };
  }

  async report(channel, video, window) {
    const params = { ids: "channel==" + channel.id, startDate: window.start, endDate: window.end, filters: video ? "video==" + video.id : undefined };
    const analytics = (overrides) => this.authorized(REPORTS, { ...params, ...overrides }, channel.id);
    const metrics = "views,engagedViews,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost";
    let metricList = metrics;
    let totals;
    try {
      totals = await analytics({ metrics: metricList });
    } catch (error) {
      if (error.status !== 400) throw error;
      metricList = metrics.replace("engagedViews,", "");
      totals = await analytics({ metrics: metricList });
    }
    const daily = analytics({ dimensions: "day", metrics: "views,estimatedMinutesWatched", sort: "-day", maxResults: 1 });
    const retention = video ? analytics({ dimensions: "elapsedVideoTimeRatio", metrics: "audienceWatchRatio,relativeRetentionPerformance", sort: "elapsedVideoTimeRatio" }) : null;
    const traffic = analytics({ dimensions: "insightTrafficSourceType", metrics: "views,estimatedMinutesWatched", sort: "-views", maxResults: 20 });
    const related = await Promise.allSettled([daily, retention, traffic]);
    const records = (i) => related[i].status === "fulfilled" && related[i].value ? parseColumns(related[i].value) : [];
    const warnings = related.map((item, i) => item.status === "rejected" ? ["Latest reported day", "Retention", "Traffic sources"][i] + ": " + item.reason.message : null).filter(Boolean);
    const retentionRows = records(1).filter((row) => Number.isFinite(row.elapsedVideoTimeRatio) && Number.isFinite(row.audienceWatchRatio));
    return {
      id: "report-" + randomToken(12),
      source: "YouTube Analytics API",
      channelId: channel.id,
      videoId: video?.id || null,
      ...window,
      dataThrough: records(0)[0]?.day || null,
      observed: utcStamp(),
      metrics: parseColumns(totals)[0] || {},
      retention: retentionRows.map((row) => ({
        elapsed: row.elapsedVideoTimeRatio, time: video.duration ? row.elapsedVideoTimeRatio * video.duration : null,
        ratio: row.audienceWatchRatio, relative: row.relativeRetentionPerformance,
      })),
      traffic: records(2),
      warnings,
    };
  }
}
