import { clock, readSubtitles, scanOpening } from "./evidence.js";
import { drawRetention, nearestPoint, drawBars, drawLines } from "./visual.js";

const main = document.querySelector("#main");
const nav = document.querySelector("#sidebar");
const topbar = document.querySelector("#topbar");
const dialog = document.querySelector("#dialog");
const dialogContent = document.querySelector("#dialog-content");
const routes = [
  ["overview", "Overview"], ["channels", "Channels"], ["videos", "Videos"], ["hook", "Hook review"],
  ["revenue", "Revenue"], ["research", "Research"], ["lab", "Video lab"], ["reports", "Reports"], ["toolbox", "Toolbox"], ["settings", "Settings"],
];
const formatter = new Intl.NumberFormat("en-US");
const initialQuery = new URLSearchParams(location.search);
const validRoute = (value) => routes.some(([key]) => key === value);
const prefs = (key) => localStorage.getItem("frame-signal:" + key);
const preference = (key, value) => localStorage.setItem("frame-signal:" + key, value);
const ui = {
  route: validRoute(initialQuery.get("view")) ? initialQuery.get("view") : "hook",
  tab: "youtube", workspace: null, channel: null, videos: [], next: null, item: null, summary: null,
  window: null, filter: "", format: "All formats", sort: "latest", playTime: 0, captions: true, muted: false,
  publicResult: null, publicVideo: null, reference: "", publicComments: null,
  researchSort: "recent", embedded: false, busy: 0, lastNote: initialQuery.get("notice") || "",
  revenue: null, revenueError: "", compare: null, assistantDrafts: {},
};
// ---- Light / dark ----
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
function applyTheme(choice) {
  const resolved = choice === "dark" || (choice === "system" && darkQuery.matches) ? "dark" : "light";
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themeChoice = choice;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", resolved === "dark" ? "#1f1e1d" : "#faf9f5");
  try { localStorage.setItem("frame-signal:theme", choice); } catch {}
}
async function saveTheme(choice) {
  if (!["system", "light", "dark"].includes(choice)) return;
  applyTheme(choice);
  if (ui.workspace) ui.workspace.theme = choice;
  render();
  try { await request("/api/settings", { theme: choice }); } catch (e) { toast(e.message, true); }
}
applyTheme((() => { try { return localStorage.getItem("frame-signal:theme"); } catch { return null; } })() || "system");
darkQuery.addEventListener("change", () => { if ((document.documentElement.dataset.themeChoice || "system") === "system") { applyTheme("system"); render(); } });

const isLive = (channel) => Boolean(channel && !channel.draft);
const liveChannels = () => ui.workspace.channels.filter(isLive);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

const icon = (name) => '<span class="icon i-' + name + '" aria-hidden="true"></span>';
const number = (v) => Number.isFinite(v) ? formatter.format(v) : "—";
const pct = (v) => Number.isFinite(v) ? Number(v.toFixed(1)) + "%" : "—";
const day = (s) => s ? String(s).slice(0, 10) : "—";
const date = (s) => {
  if (typeof s !== "string" || !s) return "—";
  const d = new Date(s + (s.length === 10 ? "T12:00:00" : ""));
  return Number.isFinite(+d) ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(d) : "—";
};
// "Nov 27, 2026 · 6:04 PM" in the PC's own time.
const stamp = (s) => {
  const d = new Date(s);
  return Number.isFinite(+d) ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(d) + " · " +
    new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(d) : "—";
};
const range = (a, b) => date(a) + " – " + date(b);
const checkpoint = (s) => (Number.isInteger(s) ? s : s.toFixed(2)) + "s";
// Money always shows cents, so totals on screen match what YouTube reports.
const money = (v, currency = "USD") => Number.isFinite(v) ? new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) : "—";
const share = (v) => Number.isFinite(v) ? (v * 100).toFixed(1) + "%" : "—";
// 45 → "45 min", 754 → "12.6 h"
const watch = (minutes) => !Number.isFinite(minutes) ? "—" : minutes < 60 ? Math.round(minutes) + " min" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(minutes / 60) + " h";
// 10 → "0:10", 75 → "1:15", 3725 → "1:02:05"
const dur = (seconds) => {
  if (!Number.isFinite(seconds)) return "—";
  const t = Math.round(seconds), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), sec = String(t % 60).padStart(2, "0");
  return h ? h + ":" + String(m).padStart(2, "0") + ":" + sec : m + ":" + sec;
};
const pacific = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
// Quick date ranges. YouTube reports through yesterday (Pacific time); "today" is never complete.
function presetWindow(key) {
  const yesterday = new Date(Date.now() - 86400000);
  const y = pacific(yesterday);
  const back = (days) => pacific(new Date(yesterday.getTime() - (days - 1) * 86400000));
  const [yy, mm] = y.split("-").map(Number);
  const first = (year, month) => year + "-" + String(month).padStart(2, "0") + "-01";
  const last = (year, month) => pacific(new Date(Date.UTC(year, month, 0, 12)));
  const prev = mm === 1 ? [yy - 1, 12] : [yy, mm - 1];
  return {
    "28": { start: back(28), end: y }, "90": { start: back(90), end: y }, "365": { start: back(365), end: y },
    month: { start: first(yy, mm), end: y }, "last-month": { start: first(...prev), end: last(...prev) },
    year: { start: yy + "-01-01", end: y },
  }[key];
}
const presets = [["28", "Last 28 days"], ["90", "Last 90 days"], ["month", "This month"], ["last-month", "Last month"], ["year", "This year"], ["365", "Last 365 days"]];
const ep = (action, text, type = "secondary", glyph = "", more = "") => '<button type="button" class="button ' + type + '" data-action="' + action + '" ' + more + '>' + (glyph ? icon(glyph) : "") + esc(text) + "</button>";
const outside = (url, label, cls = "") => '<a class="' + cls + '" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + '</a>';
const youtubeURL = (id) => "https://www.youtube.com/watch?v=" + encodeURIComponent(id);
const localSource = (v) => v?.draft ? "Local draft" : "YouTube";

function img(source, css = "", alt = "") {
  if (typeof source !== "string" || !/^(?:\/assets\/[a-z0-9.-]+|https:\/\/(?:[\w-]+\.)*(?:ytimg\.com|ggpht\.com)\/)/i.test(source)) return '<span class="image-fallback ' + css + '">' + icon("videos") + "</span>";
  return '<img class="' + css + '" src="' + esc(source) + '" alt="' + esc(alt) + '" loading="lazy">';
}

// A channel picture, or its first letter when there is no picture.
function avatar(channel, css = "") {
  if (typeof channel?.thumbnail === "string" && /^https:\/\/(?:[\w-]+\.)*(?:ytimg\.com|ggpht\.com)\//i.test(channel.thumbnail)) return img(channel.thumbnail, "avatar " + css, "").replace("<img ", '<img data-letter="' + esc((channel.title || "?").trim()[0] || "?") + '" ');
  return '<span class="avatar letter ' + css + '" aria-hidden="true">' + esc((channel?.title || "?").trim()[0] || "?") + "</span>";
}

function toast(message, error = false) {
  if (!message) return;
  const entry = document.createElement("div");
  entry.className = "toast" + (error ? " error" : "");
  entry.textContent = message;
  document.querySelector("#toasts").append(entry);
  setTimeout(() => entry.remove(), error ? 8500 : 4300);
}

async function request(path, data, file = null) {
  const options = file || data !== undefined ? {
    method: "POST",
    headers: { "Content-Type": file ? file.type || "application/octet-stream" : "application/json", "X-Frame-Signal": "desktop" },
    body: file || JSON.stringify(data),
  } : {};
  let response;
  try { response = await fetch(path, options); } catch { throw new Error("Frame & Signal is not running. Start it again from Studio Launcher or its desktop shortcut."); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "This action could not be completed.");
  return result;
}

async function work(task, label) {
  if (ui.busy > 0) return;
  ui.busy++;
  document.body.classList.add("working");
  const status = document.querySelector("#work-status");
  if (status) status.textContent = label || "Working…";
  const pulse = setInterval(() => fetch("/api/progress", { cache: "no-store" }).then((r) => r.json()).then(({ progress }) => {
    const line = document.querySelector("#work-status");
    if (line && progress?.label) line.textContent = progress.label + (progress.total ? ": " + progress.done + (progress.unit === "%" ? "%" : " of " + progress.total + (progress.unit ? " " + progress.unit : "")) : "…");
  }).catch(() => {}), 900);
  try { await task(); } catch (e) { toast(e.message || "This action could not be completed.", true); }
  finally {
    clearInterval(pulse);
    ui.busy--;
    document.body.classList.remove("working");
    const after = document.querySelector("#work-status");
    if (after) after.textContent = "";
  }
}

async function loadWorkspace() {
  ui.workspace = await request("/api/state");
  if (ui.workspace.theme && ui.workspace.theme !== document.documentElement.dataset.themeChoice) applyTheme(ui.workspace.theme);
  ui.window ||= { ...ui.workspace.defaults };
}

async function selectChannel(id, { cached = false } = {}) {
  const channel = ui.workspace.channels.find((c) => c.id === id);
  if (!channel) return;
  ui.channel = channel;
  preference("channel", id);
  ui.item = null;
  ui.summary = null;
  ui.revenue = null;
  ui.revenueError = "";
  ui.summaryError = "";
  ui.videos = [];
  ui.playTime = 0;
  ui.embedded = false;
  ui.filter = "";
  ui.format = "All formats";
  ui.next = null;
  render();
  try {
    const list = await request("/api/videos", { channel: id, cached });
    ui.channel = list.channel;
    ui.videos = list.videos;
    ui.next = list.next;
    const remembered = prefs("video-" + id);
    const video = ui.videos.find((v) => v.id === remembered) || ui.videos[0];
    if (video && ["hook", "reports"].includes(ui.route)) await selectVideo(video.id);
    else render();
  } catch (e) {
    render();
    toast(e.message, true);
  }
}

async function syncVideos(more = false) {
  const list = await request("/api/videos", { channel: ui.channel.id, fresh: !more, more });
  ui.channel = list.channel;
  ui.workspace.channels = ui.workspace.channels.map((ch) => ch.id === list.channel.id ? list.channel : ch);
  ui.videos = list.videos;
  ui.next = list.next;
  if (ui.item && !ui.videos.some((v) => v.id === ui.item.video.id)) ui.item = null;
  const first = ui.item?.video.id || ui.videos[0]?.id;
  if (first && ["hook","reports"].includes(ui.route)) await selectVideo(first);
  else render();
  toast(more ? "More uploads loaded." : "YouTube uploads refreshed.");
}

async function selectVideo(id, route = ui.route) {
  ui.item = await request("/api/video", { channel: ui.channel.id, video: id });
  preference("video-" + ui.channel.id, id);
  ui.playTime = 0;
  ui.embedded = false;
  if (ui.item.report?.start) ui.window = { start: ui.item.report.start, end: ui.item.report.end };
  ui.route = route;
  render();
}

async function navigate(route) {
  if (!validRoute(route)) return;
  if (route === "settings" || route === "channels") await loadWorkspace();
  ui.route = route;
  if (route === "revenue" && isLive(ui.channel) && !ui.revenue) {
    const cached = await request("/api/revenue", { channel: ui.channel.id, cached: true, ...ui.window }).catch(() => null);
    ui.revenue = cached?.revenue || null;
  }
  if (route === "toolbox") await loadWorkspace();
  if (["hook", "reports"].includes(route) && !ui.item && ui.videos[0]) await selectVideo(ui.videos[0].id);
  else render();
  window.scrollTo(0, 0);
}

function chrome() {
  const channel = ui.channel;
  const status = channel?.draft ? "Local drafts" : "YouTube connected";
  nav.innerHTML = [
    '<a class="brand" href="#" data-action="route" data-value="overview" aria-label="Frame & Signal overview">',
    '<img src="/assets/mark.png" width="34" height="34" alt=""><span>Frame <em>&amp;</em> Signal</span></a>',
    '<div class="workspace"><label for="channel-picker">Workspace</label><div class="workspace-picker">',
    avatar(channel, "workspace-letter"),
    '<select id="channel-picker" aria-label="Choose channel">',
    ...ui.workspace.channels.map((c) => '<option value="' + esc(c.id) + '" ' + (c.id === channel?.id ? "selected" : "") + '>' + esc(c.title) + '</option>'),
    "</select></div></div>",
    '<nav class="nav">',
    ...routes.filter(([key]) => key !== "settings").map(([key, label]) => '<button type="button" class="nav-link ' + (ui.route === key ? "current" : "") + '" data-action="route" data-value="' + key + '" aria-label="' + label + '" ' + (ui.route === key ? 'aria-current="page"' : "") + '>' + icon(key) + '<span>' + label + "</span></button>"),
    "</nav>",
    '<div class="sidebar-base"><button type="button" class="nav-link theme-toggle" data-action="theme-toggle" aria-label="Switch between light and dark">' +
      '<span class="theme-glyph" aria-hidden="true"></span><span>' + (document.documentElement.dataset.theme === "dark" ? "Light mode" : "Dark mode") + "</span></button>" +
    '<button type="button" class="nav-link ' + (ui.route === "settings" ? "current" : "") + '" data-action="route" data-value="settings" aria-label="Settings">' + icon("settings") + '<span>Settings</span></button>',
    '<div class="app-status"><span class="status-dot"></span> Running locally <span class="version">v' + esc(ui.workspace.version) + "</span></div></div>",
  ].join("");
  topbar.innerHTML =
    '<div class="breadcrumbs"><span>' + esc(channel?.title || "Workspace") + '</span><span class="crumb-sep">/</span><strong>' + esc(routes.find(([key]) => key === ui.route)?.[1]) + '</strong></div>' +
    '<div class="top-actions"><span id="work-status" aria-live="polite"></span><span class="source-pill ' + (isLive(channel) ? "live" : "") + '">' + esc(status) + "</span>" +
    (ui.workspace.channels.some(isLive) ? ep("route", "Assistants", "secondary wide-action", "assistants", 'data-value="assistants"') :
      ep("route", "Connect YouTube", "primary wide-action", "link", 'data-value="connect"')) + "</div>";
}

function heading(title, subtitle, buttons = "") {
  return '<div class="page-heading"><div><h1>' + esc(title) + '</h1><p>' + esc(subtitle) + '</p></div><div class="page-actions">' + buttons + "</div></div>";
}

function empty(title, copy, action = "") {
  return '<div class="empty"><div class="empty-icon">' + icon("hook") + '</div><h2>' + esc(title) + '</h2><p>' + esc(copy) + '</p>' + action + '</div>';
}

function workspaceNote() {
  if (ui.channel.draft) return '<div class="quiet-note"><span class="status-dot"></span> Local drafts use your renders and notes.</div>';
  return '<div class="quiet-note"><span class="status-dot"></span> Public counters last checked ' + esc(date(ui.channel.observed)) + '.</div>';
}

function statCards(cards) {
  return '<div class="stats-grid">' + cards.map(([title, value, note]) => '<div class="stat-card"><span>' + esc(title) + '</span><strong>' + esc(value) + '</strong><small>' + esc(note) + '</small></div>').join("") + "</div>";
}

const sameWindow = (r) => r && ui.window && r.start === ui.window.start && r.end === ui.window.end;

function performanceBody(c) {
  const r = sameWindow(ui.summary) ? ui.summary : null;
  if (!r) return ui.summaryError ? '<p class="inline-error">' + esc(ui.summaryError) + "</p>" : '<div class="loading-row"><span class="spinner"></span>Loading ' + esc(date(ui.window.start) + " – " + date(ui.window.end)) + "…</div>";
  const m = r.metrics || {};
  const net = Number.isFinite(m.subscribersGained) ? m.subscribersGained - (m.subscribersLost || 0) : null;
  const rev = sameWindow(ui.revenue) ? ui.revenue : null;
  const cards = [
    ["Views", number(m.views), "In this range"],
    ["Watch time", watch(m.estimatedMinutesWatched), number(Math.round(m.estimatedMinutesWatched)) + " minutes"],
    ["Avg. view duration", dur(m.averageViewDuration), pct(m.averageViewPercentage) + " of the video watched"],
    ["Subscribers", net === null ? "—" : (net >= 0 ? "+" : "") + number(net), "+" + number(m.subscribersGained) + " / −" + number(m.subscribersLost)],
  ];
  if (c.revenueAccess !== false) {
    cards.push(["Est. revenue", rev ? money(rev.metrics.estimatedRevenue, rev.currency) : ui.revenueError ? "—" : "…", rev ? "Your share after YouTube's cut" : ui.revenueError ? "Not available" : "Loading"]);
    cards.push(["RPM", rev ? money(rev.metrics.rpm, rev.currency) : ui.revenueError ? "—" : "…", "Revenue per 1,000 views"]);
  }
  const traffic = (r.traffic || []).slice(0, 6);
  const total = traffic.reduce((sum, row) => sum + (row.views || 0), 0) || 1;
  return statCards(cards) +
    (traffic.length ? '<div class="traffic"><h3>Where views came from</h3>' + traffic.map((row) => {
      const share = (row.views || 0) / total * 100;
      return '<div class="traffic-row"><span>' + esc(String(row.insightTrafficSourceType || "").replaceAll("_", " ").toLowerCase()) + '</span><span class="bar"><span data-share="' + share.toFixed(1) + '"></span></span><span class="numeral">' + number(row.views) + "</span></div>";
    }).join("") + "</div>" : "") +
    '<p class="muted report-coverage">' + esc("YouTube Analytics · Pacific time · data through " + date(r.dataThrough)) + "</p>";
}

function overview() {
  const c = ui.channel;
  if (c.draft) {
    return heading(c.title, c.description, ep("new-draft", "New draft", "primary", "plus")) +
      statCards([["Drafts", number(ui.videos.length), "On this PC"], ["Shorts", number(ui.videos.filter((v) => v.format === "Short").length), "Draft format"], ["Long videos", number(ui.videos.filter((v) => v.format === "Long video").length), "Draft format"]]) +
      '<section class="card section-card"><div class="section-title"><div><h2>Recent drafts</h2><p>' + esc(ui.videos.length ? ui.videos.length + " on this PC" : "No drafts yet") + "</p></div>" +
      ep("route", "View all", "secondary", "", 'data-value="videos"') + "</div>" + videoList(ui.videos.slice(0, 6), "own") + "</section>";
  }
  const hero = '<div class="channel-hero">' + avatar(c, "hero") + '<div class="hero-text"><h1>' + esc(c.title) + "</h1><p>" +
    esc([c.handle, number(c.stats?.subscribers) + " subscribers", number(c.stats?.views) + " views", number(c.stats?.videos) + " videos"].filter(Boolean).join(" · ")) +
    '</p><small>Public counters checked ' + esc(date(c.observed)) + '</small></div><div class="page-actions">' + ep("sync", "Sync YouTube", "secondary", "refresh") +
    ep("route", "Revenue", "primary", "revenue", 'data-value="revenue"') + "</div></div>";
  const perf = '<section class="card section-card"><div class="section-title"><div><h2>Performance</h2><p>Owner analytics for the dates below</p></div></div>' +
    presetButtons("channel-report") + '<details class="custom-dates"><summary>Custom dates</summary>' + windows("channel-report", "Update") + "</details>" + performanceBody(c) + "</section>";
  return hero + perf +
    '<section class="card section-card"><div class="section-title"><div><h2>Latest uploads</h2><p>' + esc(ui.videos.length ? ui.videos.length + " loaded" : "No uploads loaded yet. Click Sync YouTube.") + "</p></div>" +
    ep("route", "All videos", "secondary", "", 'data-value="videos"') + "</div>" + videoList(ui.videos.slice(0, 8), "own") + "</section>";
}

function videoList(videos, mode) {
  if (!videos.length) return '<p class="muted list-empty">No videos in this view.</p>';
  const earn = mode === "own" && ui.revenue && ui.revenue.channelId === ui.channel?.id ? new Map(ui.revenue.videos.map((v) => [v.id, v])) : null;
  const cur = ui.revenue?.currency || "USD";
  return '<div class="table-wrap"><table class="video-table"><thead><tr><th>Video</th><th>Published</th><th class="numeral">Views</th><th class="numeral">Duration</th>' +
    (earn ? '<th class="numeral" title="' + esc(range(ui.revenue.start, ui.revenue.end)) + '">Revenue</th><th class="numeral">RPM</th>' : "") + '<th><span class="visually-hidden">Open</span></th></tr></thead><tbody>' +
    videos.map((v) => {
      const action = mode === "own" ? "open-video" : "research-video";
      return '<tr><td><button class="video-link" type="button" data-action="' + action + '" data-value="' + esc(v.id) + '">' +
        img(v.thumbnail, "table-thumb") + '<span><strong>' + esc(v.title) + '</strong><small>' + esc(v.format || v.channelTitle || localSource(v)) + '</small></span></button></td><td>' + esc(date(v.published)) +
        '</td><td class="numeral">' + number(v.views) + '</td><td class="numeral">' + dur(v.duration) +
        (earn ? '</td><td class="numeral">' + money(earn.get(v.id)?.revenue ?? 0, cur) + '</td><td class="numeral">' + money(earn.get(v.id)?.rpm, cur) : "") +
        '</td><td><button type="button" class="icon-button" aria-label="' + esc("Open " + v.title) + '" data-action="' + action + '" data-value="' + esc(v.id) + '">' + icon("forward") + '</button></td></tr>';
    }).join("") + "</tbody></table></div>";
}

function filteredVideos() {
  const search = ui.filter.trim().toLowerCase();
  let videos = ui.videos.filter((v) => (ui.format === "All formats" || v.format === ui.format) && (!search || (v.title + " " + v.description).toLowerCase().includes(search)));
  if (ui.sort === "views") videos.sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  if (ui.sort === "name") videos.sort((a, b) => a.title.localeCompare(b.title));
  return videos;
}

function videosPage() {
  const actions = ep("new-draft", "New draft", "primary", "plus") +
    (!ui.channel.draft ? ep("sync", "Refresh uploads", "secondary", "refresh") : "");
  return heading("Videos", "Open an upload for review or start from a local render.", actions) +
    '<section class="card section-card"><div class="table-controls"><label class="search-input">' + icon("search") + '<input id="video-filter" type="search" placeholder="Search videos" aria-label="Search videos" value="' + esc(ui.filter) + '"></label>' +
    '<label class="select-control"><span>Format</span><select id="video-format">' + ["All formats","Short","Long video"].map((v) => '<option ' + (v === ui.format ? "selected" : "") + '>' + v + "</option>").join("") + '</select></label>' +
    '<label class="select-control"><span>Sort</span><select id="video-sort"><option value="latest"' + (ui.sort === "latest" ? " selected" : "") + '>Upload order</option><option value="views"' + (ui.sort === "views" ? " selected" : "") + '>Most views</option><option value="name"' +
    (ui.sort === "name" ? " selected" : "") + '>Title</option></select></label></div><div id="video-results">' + videoList(filteredVideos(), "own") +
    '</div>' + (ui.next ? '<div class="tail-actions">' + ep("load-more", "Load more uploads", "secondary") + '</div>' : "") + '</section>';
}

function playerSource() {
  return ui.item?.project.media?.url || ui.item?.video.media || "";
}

function videoOptions() {
  return '<select id="video-picker" aria-label="Select video">' + ui.videos.map((v) => '<option value="' + esc(v.id) + '" ' + (v.id === ui.item.video.id ? "selected" : "") + '>' + esc(v.title) + '</option>').join("") + '</select>';
}

function hook() {
  const button = ui.item ? ep("file-media", ui.item.project.media ? "Replace render" : "Add render", "secondary", "plus") +
    ep("hook-scan", "Scan opening", "primary", "scan", playerSource() ? "" : "disabled") : ep("new-draft", "New draft", "primary", "plus");
  const head = heading("Hook review", "See the cut, the words and the audience response in sync.", button);
  if (!ui.item) return head + empty("Choose a video to review", "Open a channel upload, or create a draft from a render on your PC.", ep("route", "Browse videos", "secondary", "videos", 'data-value="videos"'));
  const { project, duration, alignment, video, report } = ui.item;
  const media = playerSource();
  const marks = project.beats || [];
  const label = video.format || project.format || localSource(video);
  const imgStrip = project.stills?.length ? project.stills : [];
  const poster = project.media ? "" : video.thumbnail || "";
  const actual = !video.draft;
  let preview;
  if (media) preview = '<video id="player" preload="metadata" playsinline src="' + esc(media) + '" ' + (poster ? 'poster="' + esc(poster) + '"' : "") + ' aria-label="Local render"></video>';
  else if (actual && video.embeddable && ui.embedded) preview = '<iframe title="' + esc(video.title) + '" src="https://www.youtube-nocookie.com/embed/' + esc(video.id) + '" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
  else preview = '<div class="placeholder">' + (poster ? img(poster, "placeholder-image") : "") + '<div><strong>' + esc(actual ? "Link your original render" : "Add a local render") + '</strong><p>' +
    esc(actual ? "Line up the shot and captions with your retention report." : "MP4, WebM or MOV. Frame & Signal keeps a local copy.") + "</p>" +
    (actual && video.embeddable ? ep("embed", "Preview on YouTube", "secondary", "play") : "") +
    (actual ? outside(youtubeURL(video.id), "Open on YouTube", "stage-link") : "") + "</div></div>";
  const strip = imgStrip.length ? '<div class="filmstrip">' + imgStrip.map((f) => '<button type="button" class="frame" data-action="seek" data-value="' + f.time + '" aria-label="Seek to ' + clock(f.time) + '">' + img(f.image) + '<span>' + clock(f.time) + '</span></button>').join("") + '</div>' : "";
  const clockButtons = [0, 1, 3, 5, 15].filter((s) => !duration || s <= duration).map((s) => ep("seek", s === 0 ? "Start" : s + "s", "time-button", "", 'data-value="' + s + '"')).join("");
  return head + '<div class="hook-grid"><div class="edit-column"><section class="card editor-card">' +
    '<div class="clip-head"><div><div class="clip-select">' + videoOptions() + '</div><div class="clip-meta">' + esc(label) + (duration ? ' <span>·</span> ' + clock(duration) : "") + '</div></div>' +
    '<button type="button" class="icon-button" data-action="route" data-value="videos" aria-label="Open the video library">' + icon("videos") + '</button></div>' +
    '<div class="stage' + (alignment ? " mismatch-stage" : "") + '">' + preview + '<div id="caption-overlay" class="caption-overlay" hidden></div></div>' +
    '<div class="transport"><button type="button" id="play-btn" class="icon-button play-btn" data-action="play" aria-label="Play" ' + (media ? "" : "disabled") + '>' + icon("play") + '</button>' +
    '<output id="playhead-time" class="timecode">00:00.00</output><input type="range" id="playhead" min="0" max="' + (duration || 1) + '" step="0.01" value="0" aria-label="Video playhead" ' + (media ? "" : "disabled") + '>' +
    '<span class="timecode total-time">' + clock(duration, true) + '</span><button type="button" data-action="toggle-cc" class="icon-button cc-button" aria-label="Toggle captions" aria-pressed="' + ui.captions + '">CC</button>' +
    '<button type="button" id="mute-btn" data-action="mute" class="icon-button" aria-label="Toggle sound" aria-pressed="' + ui.muted + '">' + icon(ui.muted ? "mute" : "sound") + '</button></div>' +
    strip + '<div class="edit-rail"><span>Opening checkpoints</span><div>' + clockButtons + '</div></div>' + (alignment ? '<div class="alignment">The render and upload durations differ. Check the cut before comparing its frames with retention.</div>' : "") +
    '</section>' + retentionPanel(report, duration) + '</div><div class="inspector">' +
    '<section class="card section-card beats-card"><div class="section-title"><div><h2>Story beats</h2><p>Jump to a moment in the opening.</p></div>' + ep("add-beat", "Add", "secondary small", "plus") + '</div>' +
    (marks.length ? '<div class="beat-list">' + marks.map((m, i) => '<div class="beat-row"><button type="button" data-action="seek" data-value="' + m.time + '"><span class="beat-time">' + clock(m.time, true) + '</span><span><strong>' + esc(m.label) +
      '</strong><small>' + esc(m.detail) + '</small></span></button><button class="icon-button" type="button" data-action="edit-beat" data-value="' + i + '" aria-label="' + esc("Edit " + m.label) + '">' + icon("edit") + '</button></div>').join("") + '</div>' :
      '<p class="muted state-copy">Mark the first action, the stakes or the payoff.</p>') + '</section>' +
    '<section class="card section-card"><div class="section-title"><div><h2>Transcript</h2><p>' + (project.cues?.length ? project.cues.length + ' timed lines' : "SRT or VTT captions") + '</p></div>' + ep("file-caption", "Import", "secondary small", "upload") + '</div>' +
    (project.cues?.length ? '<div class="cue-list">' + project.cues.slice(0, 150).map((cue) => '<button type="button" class="cue" data-action="seek" data-value="' + cue.start + '"><span>' + clock(cue.start, true) + '</span><span>' + esc(cue.text) + '</span></button>').join("") + '</div>' :
      '<p class="muted state-copy">Import captions to find the spoken line at a timecode.</p>') + '</section>' +
    '<section class="card section-card"><div class="section-title"><div><h2>Cut candidates</h2><p>From the first 15 seconds of the render.</p></div></div>' +
    (project.cuts?.length ? '<div class="cut-list">' + project.cuts.map((cut) => ep("seek", clock(cut, true), "time-button", "", 'data-value="' + cut + '"')).join("") + '</div>' : '<p class="muted state-copy">Scan the opening to look for abrupt visual changes.</p>') + '</section>' +
    '<section class="card section-card notes-card"><div class="section-title"><div><h2>Next edit</h2></div></div><label class="visually-hidden" for="note">What should change in the next cut?</label><textarea id="note" maxlength="6000" rows="3" placeholder="Write one change to test…">' +
    esc(project.notes) + '</textarea>' + ep("save-note", "Save note", "secondary small") + "</section></div></div>";
}

function retentionPanel(report, duration) {
  const curve = report?.retention?.filter((p) => Number.isFinite(p.time)) || [];
  const actual = Boolean(report);
  let meta = actual ? "YouTube Analytics · " + (report.dataThrough ? "through " + date(report.dataThrough) : "latest available") : "YouTube Analytics";
  return '<section class="card section-card retention"><div class="section-title"><div><h2>Audience retention</h2><p>' + esc(meta) + '</p></div>' +
    (!ui.channel.draft ? ep("video-report", report ? "Refresh" : "Load retention", "secondary small", "refresh") : '<span class="indicator"><span></span> Audience watch ratio</span>') + '</div>' +
    (curve.length && duration ? '<canvas id="retention-canvas" role="img" aria-label="Audience watch ratio by video timestamp"></canvas><div class="chart-detail"><output id="chart-marker">Select a time to see the reported ratio.</output>' +
      '<details><summary>Data table</summary><div class="small-table"><table><thead><tr><th>Timestamp</th><th>Watch ratio</th></tr></thead><tbody>' +
      curve.map((point) => '<tr><td><button type="button" class="text-button" data-action="seek" data-value="' + point.time + '">' + clock(point.time, true) + '</button></td><td>' + pct(point.ratio * 100) + '</td></tr>').join("") +
      '</tbody></table></div></details></div>' : '<p class="muted state-copy">' + esc(ui.channel.draft ? "Retention is available after publishing and connecting the upload." :
      report ? "YouTube returned no plottable retention points for this video and date range." : "Load the report for this upload to place retention on the timeline.") + '</p>') +
    (actual && report.warnings?.length ? '<div class="quiet-note minor">' + esc(report.warnings[0]) + '</div>' : "") +
    "</section>";
}

function windows(action, label) {
  return '<form class="date-form" data-form="' + action + '"><label>From<input type="date" name="start" value="' + esc(ui.window.start) + '" required></label>' +
    '<label>Through<input type="date" name="end" value="' + esc(ui.window.end) + '" required></label><button type="submit" class="button primary">' + icon("refresh") + esc(label) + '</button></form>';
}

function reportBody(report, full) {
  if (!report) return '<p class="muted state-copy">No report for this date range.</p>';
  const m = report.metrics || {};
  const picks = [
    ["Engaged views", number(m.engagedViews), "YouTube metric"],
    ["Average viewed", pct(m.averageViewPercentage), "Percentage of video"],
    ["Avg. view duration", dur(m.averageViewDuration), "Time watched"],
    ["Watch time", watch(m.estimatedMinutesWatched), number(Math.round(m.estimatedMinutesWatched)) + " minutes"],
  ];
  const coverage = range(report.start, report.end) + " · data through " + date(report.dataThrough) + " · checked " + stamp(report.observed);
  const traffic = report.traffic || [];
  return '<div class="report-metrics">' + statCards(picks) + '<p class="muted report-coverage">' + esc(coverage) + '</p>' +
   (full ? '<div class="report-extras"><h3>Reported totals</h3><dl><dt>Analytics views</dt><dd>' + number(m.views) + '</dd><dt>Subscribers gained</dt><dd>' + number(m.subscribersGained) +
      '</dd><dt>Subscribers lost</dt><dd>' + number(m.subscribersLost) + '</dd></dl></div>' : "") +
    (traffic.length ? '<div class="report-extras"><h3>Traffic sources</h3><div class="small-table"><table><thead><tr><th>Source</th><th>Views</th><th>Minutes watched</th></tr></thead><tbody>' +
      traffic.map((row) => '<tr><td>' + esc(String(row.insightTrafficSourceType || "").replaceAll("_", " ").toLowerCase()) + '</td><td>' + number(row.views) + '</td><td>' +
      number(row.estimatedMinutesWatched) + '</td></tr>').join("") + "</tbody></table></div></div>" : "") +
    (report.warnings?.length ? '<ul class="minor warnings">' + report.warnings.map((w) => '<li>' + esc(w) + "</li>").join("") + "</ul>" : "") + '</div>';
}

function reports() {
  const h = heading("Reports", "Review the source data and export the evidence for an assistant.", ui.item ? ep("export-json", "Export evidence", "primary", "download") : "");
  if (!ui.item) return h + empty("Open a video for its report", "Choose a video in the active workspace.", ep("route", "Browse videos", "secondary", "videos", 'data-value="videos"'));
  return h + '<section class="card section-card"><div class="section-title"><div><h2>Video performance</h2><p>' + esc(ui.item.source) + '</p></div><div class="report-picker">' + videoOptions() + "</div></div>" +
    (!ui.channel.draft ? windows("video-report", "Load report") : "") +
    reportBody(ui.item.report, true) + '</section>' +
    '<section class="card section-card"><div class="section-title"><div><h2>Export hook evidence</h2><p>Video ID, reporting window, story beats, captions and available retention points.</p></div></div><div class="button-row">' +
    ep("export-json", "Evidence JSON", "secondary", "download") + ep("export-md", "Report Markdown", "secondary", "download") + ep("export-csv", "Metrics CSV", "secondary", "download") + '</div></section>';
}

function presetButtons(form) {
  return '<div class="preset-row" role="group" aria-label="Date range">' + presets.map(([key, label]) => {
    const w = presetWindow(key);
    const on = ui.window && w.start === ui.window.start && w.end === ui.window.end;
    return '<button type="button" class="chip' + (on ? " on" : "") + '" data-action="preset" data-value="' + key + '" data-form-target="' + form + '" aria-pressed="' + on + '">' + label + "</button>";
  }).join("") + "</div>";
}

function addChannelButton(type = "primary") {
  return ui.workspace.clientSaved ? ep("add-channel", "Add channel", type, "plus") : ep("route", "Connect a channel", type, "link", 'data-value="connect"');
}

// The way in: an assistant with a browser does the Google Cloud part, or the person follows the steps.
// Either way the downloaded key is picked up from Downloads by the app, so there is no file to choose.
const AI_ASK = "Set up my YouTube channels in Frame & Signal.";
function connectGuide() {
  const g = "https://console.cloud.google.com/";
  const step = (title, copy, links = "") => "<li><div><strong>" + title + "</strong><p>" + copy + "</p>" + (links ? '<div class="button-row tight">' + links + "</div>" : "") + "</div></li>";
  const go = (path, label) => outside(g + path, label + " ↗", "button secondary small");
  return '<div class="ai-setup"><h3>Let your AI do it</h3>' +
    "<p>In Claude or ChatGPT (connected through Studio Launcher), send this message. It opens Google Cloud in its own browser and does every step. You only sign in to Google, click <em>Save</em> if a save box appears, and approve at the end.</p>" +
    '<div class="copy-line"><code>' + esc(AI_ASK) + "</code>" + ep("copy-ai-ask", "Copy", "primary small", "copy") + "</div>" +
    '<p class="muted state-copy" id="key-wait">Waiting for the Google key in your Downloads folder. This page updates by itself.</p></div>' +
    '<details class="manual-setup"><summary>Do it yourself instead (about 5 minutes)</summary><ol class="guide-steps">' +
    step("Create a free Google Cloud project", "Sign in with the Google account that owns your channel. Name the project <em>Frame and Signal</em> and click <em>Create</em>.",
      go("projectcreate", "Create the project")) +
    step("Turn on the two YouTube APIs", "Click <em>Next</em>, then <em>Enable</em>.",
      outside(g + "flows/enableapi?apiid=youtube.googleapis.com,youtubeanalytics.googleapis.com", "Turn on both APIs ↗", "button secondary small")) +
    step("Set up the sign-in screen", "Click <em>Get started</em>. App name: <em>Frame and Signal</em>. Audience: <em>External</em>. Use your own email in both email boxes. Then on <em>Branding</em> add a home page and privacy link (any page of yours, for example this project's GitHub page) and its domain, and on <em>Audience</em> click <em>Publish app</em>. Left in Testing, Google signs you out every 7 days.",
      go("auth/overview", "Sign-in screen") + go("auth/branding", "Branding") + go("auth/audience", "Audience")) +
    step("Create the key", "Click <em>Create client</em>. Application type: <em>Desktop app</em>. Click <em>Create</em>, then <em>Download JSON</em> into your Downloads folder. Frame & Signal finds it by itself and removes the plain copy once it is stored safely.",
      go("auth/clients/create", "Create the key")) +
    step("Sign in", "When the key is found, a <em>Sign in with Google</em> button appears here. Google says it has not verified the app, which is expected because the app is your own: click <em>Advanced</em>, then <em>Go to Frame and Signal</em>, and tick every box, including revenue.",
      ep("file-oauth", "Or choose the key file yourself", "secondary small", "link")) +
    "</ol></details>";
}

// While the setup card is on screen, notice the key (and channels connected by an assistant) without a reload.
setInterval(async () => {
  if (!ui.workspace || !document.querySelector(".ai-setup, .await-channel")) return;
  try {
    const status = await request("/api/youtube/status", {});
    const before = ui.workspace.clientSaved, count = liveChannels().length;
    if (status.keySaved !== before || status.channels.length !== count) {
      await loadWorkspace();
      render();
      toast(status.channels.length > count ? "Connected " + status.channels.map((c) => c.title).join(", ") + "." : "Google key found. Sign in with Google to connect your channel.");
    }
  } catch {}
}, 3000);

function channelsPage() {
  const live = liveChannels();
  // With nothing connected yet the guide below is the way in, so the page needs no second button.
  const head = heading("Channels", "Every channel you connect stays saved on this PC. Open one to work on it.", live.length || ui.workspace.clientSaved ? addChannelButton() : "");
  if (!live.length) {
    return head + '<section class="card section-card onboarding"><div class="section-title"><div><h2>Connect your first channel</h2>' +
      "<p>A one-time setup of about five minutes. Google requires it so that only you can read your channel’s private numbers.</p></div></div>" +
      (ui.workspace.clientSaved ? '<div class="button-row await-channel">' + ep("add-channel", "Sign in with Google", "primary", "plus") + "</div>" : connectGuide()) + "</section>";
  }
  const cards = live.map((c) => '<article class="card channel-card' + (c.id === ui.channel.id ? " active" : "") + '">' +
    '<div class="channel-head">' + avatar(c, "channel-avatar") + '<div><h2>' + esc(c.title) + '</h2><p>' + esc(c.handle || c.id) + "</p></div></div>" +
    '<dl class="channel-stats"><div><dt>Subscribers</dt><dd>' + number(c.stats?.subscribers) + '</dd></div><div><dt>Views</dt><dd>' + number(c.stats?.views) +
    '</dd></div><div><dt>Videos</dt><dd>' + number(c.stats?.videos) + "</dd></div></dl>" +
    '<p class="channel-foot"><span class="badge ' + (c.revenueAccess === false ? "off" : "on") + '">' + (c.revenueAccess === false ? "Revenue not shared" : "Revenue access") + "</span>" +
    '<small>Checked ' + esc(date(c.observed)) + "</small></p>" +
    '<div class="button-row">' + (c.id === ui.channel.id ? '<span class="badge on">Open now</span>' : ep("open-channel", "Open", "primary small", "", 'data-value="' + esc(c.id) + '"')) +
    ep("channel-revenue", "Revenue", "secondary small", "revenue", 'data-value="' + esc(c.id) + '"') + "</div></article>").join("");
  const cmp = ui.compare;
  const total = cmp ? cmp.rows.reduce((sum, row) => sum + (row.revenue?.metrics.estimatedRevenue || 0), 0) : 0;
  const compare = '<section class="card section-card"><div class="section-title"><div><h2>Compare revenue</h2><p>Every connected channel for the same dates · estimated, USD</p></div></div>' +
    presetButtons("compare") + windows("compare", "Compare channels") +
    (cmp ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Channel</th><th class="numeral">Estimated revenue</th><th class="numeral">RPM</th><th class="numeral">Views</th><th class="numeral">Monetized playbacks</th></tr></thead><tbody>' +
      cmp.rows.map((row) => '<tr><td><button type="button" class="text-button" data-action="channel-revenue" data-value="' + esc(row.channel.id) + '">' + esc(row.channel.title) + "</button></td>" +
        (row.error ? '<td colspan="4" class="muted">' + esc(row.error) + "</td>" :
          '<td class="numeral strong">' + money(row.revenue.metrics.estimatedRevenue) + '</td><td class="numeral">' + money(row.revenue.metrics.rpm) + '</td><td class="numeral">' + number(row.revenue.metrics.views) +
          '</td><td class="numeral">' + number(row.revenue.metrics.monetizedPlaybacks) + "</td>") + "</tr>").join("") +
      '</tbody><tfoot><tr><th>All channels</th><th class="numeral">' + money(cmp.totals?.revenue ?? total) + '</th><th class="numeral">' + money(cmp.totals?.rpm) +
      '</th><th class="numeral">' + number(cmp.totals?.views) + '</th><th class="numeral">' + number(cmp.totals?.monetizedPlaybacks) + '</th></tr></tfoot></table></div><p class="muted report-coverage">' +
      esc(range(cmp.window.start, cmp.window.end) + " · Pacific time · combined RPM = total revenue ÷ total views × 1,000 · Estimates; final payments can differ.") + "</p>" :
      (ui.compareError ? '<p class="inline-error">' + esc(ui.compareError) + "</p>" : '<div class="loading-row"><span class="spinner"></span>Loading every channel…</div>')) + "</section>";
  return head + '<div class="channel-grid">' + cards + "</div>" + (live.length > 0 ? compare : "");
}

function revenuePage() {
  const c = ui.channel;
  const head = heading("Revenue", isLive(c) ? c.title + " · estimated earnings from YouTube Analytics" : "Estimated earnings for the channels you own.",
    isLive(c) && ui.revenue ? ep("export-revenue", "Export CSV", "secondary", "download") : "");
  if (!isLive(c)) {
    const live = liveChannels();
    return head + empty(live.length ? "Choose one of your channels" : "Connect a channel to see revenue",
      live.length ? "Revenue is only available for channels you connected. Pick one in the workspace menu or on the Channels page." :
        "Google shares revenue with the channel owner, for channels in the YouTube Partner Program. Other channels' income is private.",
      live.length ? ep("route", "Open Channels", "primary", "channels", 'data-value="channels"') : addChannelButton());
  }
  const r = sameWindow(ui.revenue) ? ui.revenue : null;
  const controls = '<section class="card section-card">' + presetButtons("revenue") + '<details class="custom-dates"><summary>Custom dates</summary>' + windows("revenue", "Update") + "</details></section>";
  if (!r) {
    return head + controls + (ui.revenueError ? '<div class="notice-card error-card"><h2>Revenue unavailable</h2><p>' + esc(ui.revenueError) + '</p><div class="button-row">' + ep("add-channel", "Reconnect", "secondary", "link") + "</div></div>"
      : c.revenueAccess === false ? '<div class="notice-card error-card"><h2>Revenue wasn’t shared</h2><p>When this channel was connected, the revenue box on Google’s screen wasn’t ticked. Reconnect it and tick every box.</p><div class="button-row">' + ep("add-channel", "Reconnect", "primary", "link") + "</div></div>"
      : '<div class="loading-row"><span class="spinner"></span>Loading revenue for ' + esc(c.title) + "…</div>");
  }
  const cur = r.currency || "USD", m = r.metrics || {};
  const formats = r.formats || [], days = r.days || [], vids = r.videos || [];
  const shown = ui.allVideos ? vids : vids.slice(0, 25);
  const metric = ui.dailyMetric || "revenue";
  const totals = statCards([
      ["Estimated revenue", money(m.estimatedRevenue, cur), "Your share, after YouTube's cut"],
      ["RPM", money(m.rpm, cur), "Revenue per 1,000 views"],
      ["Views", number(m.views), "In this range"],
      ["Monetized playbacks", number(m.monetizedPlaybacks), share(m.monetizedRate) + " of views showed an ad"],
    ]) + statCards([
      ["Ad revenue", money(m.estimatedAdRevenue, cur), m.estimatedRevenue ? share(m.estimatedAdRevenue / m.estimatedRevenue) + " of your revenue" : "From ads"],
      ["YouTube Premium", money(m.estimatedRedPartnerRevenue, cur), m.estimatedRevenue ? share((m.estimatedRedPartnerRevenue || 0) / m.estimatedRevenue) + " of your revenue" : "Premium members"],
      ["CPM", money(m.cpm, cur), "Per 1,000 ad impressions · playback-based " + money(m.playbackBasedCpm, cur)],
      ["Gross revenue", money(m.grossRevenue, cur), "What advertisers paid, before YouTube's share"],
    ]);
  const math = '<details class="math"><summary>How these are calculated</summary><ul>' +
    "<li><strong>RPM</strong> = estimated revenue ÷ views × 1,000 = " + esc(money(m.estimatedRevenue, cur) + " ÷ " + number(m.views) + " × 1,000 = " + money(m.rpm, cur)) + "</li>" +
    "<li><strong>Monetized playbacks</strong> = " + esc(number(m.monetizedPlaybacks) + " ÷ " + number(m.views) + " views = " + share(m.monetizedRate)) + "</li>" +
    "<li><strong>Estimated revenue</strong> = ads " + esc(money(m.estimatedAdRevenue, cur)) + " + Premium " + esc(money(m.estimatedRedPartnerRevenue, cur)) + " + other " + esc(money(m.otherRevenue, cur)) + "</li>" +
    "<li><strong>CPM</strong> and gross revenue come straight from YouTube: they are what advertisers paid, before YouTube's share, so they are usually higher than RPM (YouTube Premium and other income can lift RPM).</li>" +
    (r.checks ? "<li>" + (r.checks.matches ? "✓ The daily figures add up to the total (" + esc(money(r.checks.dailyRevenue, cur)) + ")." : "The daily figures add up to " + esc(money(r.checks.dailyRevenue, cur)) + " against a total of " + esc(money(r.checks.totalRevenue, cur)) + "; recent days may still be finalising.") + "</li>" : "") +
    "<li>All values stay unrounded until they are shown. Estimates; final payments can differ.</li></ul></details>";
  const formatTable = '<section class="card section-card"><div class="section-title"><div><h2>Shorts vs long videos</h2><p>Revenue and RPM by format</p></div></div>' +
    (formats.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Format</th><th class="numeral">Views</th><th class="numeral">Revenue</th><th class="numeral">RPM</th><th>Share of revenue</th></tr></thead><tbody>' +
      formats.map((f) => '<tr><td><strong>' + esc(f.type) + '</strong></td><td class="numeral">' + number(f.views) + '</td><td class="numeral strong">' + money(f.revenue, cur) + '</td><td class="numeral">' + money(f.rpm, cur) +
        '</td><td><span class="share-cell"><span class="bar"><span data-share="' + ((f.share || 0) * 100).toFixed(1) + '"></span></span>' + share(f.share) + "</span></td></tr>").join("") + "</tbody></table></div>" :
      '<p class="muted state-copy">YouTube didn’t split this range by format. The per-video table below still shows each video’s RPM.</p>') + "</section>";
  const daily = '<section class="card section-card"><div class="section-title"><div><h2>Daily</h2><p>' + esc(cur) + ' · Pacific time</p></div><div class="segmented" role="group" aria-label="Chart">' +
    [["revenue", "Revenue"], ["rpm", "RPM"], ["views", "Views"]].map(([k, l]) => '<button type="button" class="seg' + (metric === k ? " on" : "") + '" data-action="daily-metric" data-value="' + k + '" aria-pressed="' + (metric === k) + '">' + l + "</button>").join("") + "</div></div>" +
    (days.length ? '<canvas id="revenue-canvas" role="img" aria-label="Daily ' + esc(metric) + '"></canvas><details class="day-table"><summary>Day by day</summary><div class="small-table"><table class="data-table"><thead><tr><th>Day</th><th class="numeral">Views</th><th class="numeral">Revenue</th><th class="numeral">RPM</th></tr></thead><tbody>' +
      days.slice().reverse().map((d) => "<tr><td>" + esc(date(d.day)) + '</td><td class="numeral">' + number(d.views) + '</td><td class="numeral">' + money(d.revenue, cur) + '</td><td class="numeral">' + money(d.rpm, cur) + "</td></tr>").join("") +
      "</tbody></table></div></details>" : '<p class="muted state-copy">YouTube returned no daily figures for this range.</p>') + "</section>";
  const videos = '<section class="card section-card"><div class="section-title"><div><h2>Revenue by video</h2><p>' + esc(vids.length + (vids.length === 1 ? " video" : " videos") + " earned in this range · highest first") + "</p></div></div>" +
    (vids.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Video</th><th>Format</th><th class="numeral">Revenue</th><th class="numeral">Views</th><th class="numeral">RPM</th></tr></thead><tbody>' +
      shown.map((v) => '<tr><td><button class="video-link" type="button" data-action="open-video" data-value="' + esc(v.id) + '">' + img(v.thumbnail, "table-thumb") +
        "<span><strong>" + esc(v.title) + "</strong><small>" + esc(date(v.published)) + "</small></span></button></td><td>" + esc(v.type || "—") + '</td><td class="numeral strong">' + money(v.revenue, cur) +
        '</td><td class="numeral">' + number(v.views) + '</td><td class="numeral">' + money(v.rpm, cur) + "</td></tr>").join("") + "</tbody></table></div>" +
      (vids.length > 25 ? '<div class="tail-actions">' + ep("all-videos", ui.allVideos ? "Show top 25" : "Show all " + vids.length, "secondary") + "</div>" : "") :
      '<p class="muted state-copy">No per-video revenue in this range.</p>') + "</section>";
  return head + controls + totals +
    '<p class="muted report-coverage">' + esc(range(r.start, r.end) + " · Pacific time · data through " + date(r.dataThrough) + " · checked " + stamp(r.observed)) + "</p>" + math +
    formatTable + daily + videos + (r.warnings?.length ? '<ul class="minor warnings">' + r.warnings.map((w) => "<li>" + esc(w) + "</li>").join("") + "</ul>" : "");
}

// Growth of a tracked channel between its first and latest saved snapshot.
function growth(history = []) {
  if (!history.length) return "";
  if (history.length < 2) return '<p class="minor">First snapshot saved ' + esc(date(history[0].day)) + ". Scan again on a later day to see growth.</p>";
  const first = history[0], last = history.at(-1);
  const delta = (key) => Number.isFinite(last[key]) && Number.isFinite(first[key]) ? last[key] - first[key] : null;
  const signed = (v) => v === null ? "—" : (v >= 0 ? "+" : "") + number(v);
  return '<p class="growth">Since ' + esc(date(first.day)) + ": <strong>" + signed(delta("subscribers")) + "</strong> subscribers · <strong>" + signed(delta("views")) +
    "</strong> views on the scanned videos · <strong>" + signed(delta("videos")) + "</strong> videos</p>";
}

const GEOS = [["", "Worldwide"], ["US", "United States"], ["GB", "United Kingdom"], ["CA", "Canada"], ["AU", "Australia"], ["IN", "India"], ["DE", "Germany"], ["FR", "France"],
  ["ES", "Spain"], ["IT", "Italy"], ["BR", "Brazil"], ["MX", "Mexico"], ["PH", "Philippines"], ["ID", "Indonesia"], ["NG", "Nigeria"], ["ZA", "South Africa"], ["JP", "Japan"], ["KR", "South Korea"],
  ["TR", "Türkiye"], ["PL", "Poland"], ["NL", "Netherlands"], ["SE", "Sweden"], ["AM", "Armenia"], ["RU", "Russia"], ["AE", "United Arab Emirates"]];
const TIMES = [["now 7-d", "Past 7 days"], ["today 1-m", "Past 30 days"], ["today 3-m", "Past 90 days"], ["today 12-m", "Past 12 months"], ["today 5-y", "Past 5 years"]];
const options = (list, current) => list.map(([v, l]) => '<option value="' + esc(v) + '"' + (v === current ? " selected" : "") + ">" + esc(l) + "</option>").join("");
const times = (x) => Number.isFinite(x) ? "×" + (x >= 10 ? x.toFixed(0) : x.toFixed(2)) : "—";

function research() {
  const tab = ui.rtab || "channels";
  const tabs = '<div class="segmented research-tabs" role="tablist" aria-label="Research">' +
    [["channels", "Channels"], ["videos", "Videos"], ["trends", "Google Trends"], ["keywords", "Keyword ideas"], ["pulse", "Topic pulse"], ["following", "Following"]].map(([k, l]) =>
      '<button type="button" role="tab" class="seg' + (tab === k ? " on" : "") + '" data-action="rtab" data-value="' + k + '" aria-selected="' + (tab === k) + '">' + l + "</button>").join("") + "</div>";
  const body = { channels: () => researchChannels() + channelExtras(), videos: researchVideos, trends: researchTrends, keywords: researchKeywords, pulse: researchPulse, following: researchFollowing }[tab]();
  return heading("Research", "Any public channel, video, trend or search. No sign-in or API key needed.") + tabs + body;
}

function researchChannels() {
  const s = ui.scan;
  const saved = ui.workspace.watchlist || [];
  const own = liveChannels().filter((c) => c.handle);
  const quick = [...own.map((c) => [c.handle, c.title]), ...saved.map((w) => [w.query, w.label])].filter(([q], i, all) => all.findIndex(([x]) => x === q) === i);
  const form = '<section class="card section-card"><form class="inline-form" data-form="scan"><label class="grow">Channel<input name="channel" placeholder="@handle or channel link" value="' + esc(ui.scanQuery || "") + '" required maxlength="200"></label>' +
    '<label>Videos per format<select name="limit">' + options([["20", "Newest 20"], ["50", "Newest 50"], ["100", "Newest 100"]], String(ui.scanLimit || 20)) + "</select></label>" +
    '<button class="button primary" type="submit">' + icon("search") + "Scan channel</button></form>" +
    (quick.length ? '<div class="quick-row"><span class="minor">Quick:</span>' + quick.map(([q, l]) => ep("scan-quick", l, "chip", "", 'data-value="' + esc(q) + '"')).join("") + "</div>" : "") +
    '<p class="minor">Reads the channel’s public Shorts and videos with exact views, likes and comments. Results are kept for 15 minutes, so repeat looks are instant.</p>' +
    '<div class="scan-progress" id="scan-progress" hidden><div class="bar"><span></span></div><p></p></div></section>';
  if (!s) return form;
  const sorters = { recent: (a, b) => (b.published || "").localeCompare(a.published || ""), views: (a, b) => (b.views ?? -1) - (a.views ?? -1), outlier: (a, b) => (b.outlier ?? -1) - (a.outlier ?? -1) };
  const rows = s.videos.filter((v) => (ui.scanFormat || "all") === "all" || v.format === ui.scanFormat).sort(sorters[ui.scanSort || "recent"]);
  const isSaved = saved.some((w) => w.channelId && w.channelId === s.channel.id);
  const card = (label, group) => group ? [[label, number(group.count), "Median " + number(Math.round(group.medianViews)) + " views"], ["Median length", dur(group.medianDuration), label], ["Like rate", share(group.likeRate), "Likes ÷ views, " + label]] : [];
  const busy = s.busiestDays?.length ? '<div class="notice-card warn-card"><strong>Many uploads on one day:</strong> ' + s.busiestDays.map(([d, n]) => esc(date(d)) + " (" + n + ")").join(", ") +
    ". Shorts posted on crowded days often get fewer views; spread them out.</div>" : "";
  const table = '<div class="table-wrap"><table class="data-table scan-table"><thead><tr><th>Video</th><th>Format</th><th class="numeral">Views</th><th class="numeral">Likes</th><th class="numeral">Comments</th><th class="numeral">Length</th><th class="numeral" title="Views ÷ the channel’s median for that format">Outlier</th><th></th></tr></thead><tbody>' +
    rows.map((v) => '<tr><td><span class="video-link static">' + img(v.thumbnail, "table-thumb") + "<span><strong>" + esc(v.title) + "</strong><small>" + esc(date(v.published)) + '</small></span></span></td><td>' + esc(v.format) +
      '</td><td class="numeral strong">' + number(v.views) + '</td><td class="numeral">' + number(v.likes) + '<small class="sub">' + share(v.likeRate) + '</small></td><td class="numeral">' + number(v.comments) +
      '</td><td class="numeral">' + dur(v.duration) + '</td><td class="numeral"><span class="outlier ' + (v.outlier >= 2 ? "hot" : v.outlier !== null && v.outlier < 0.5 ? "cold" : "") + '">' + times(v.outlier) + "</span></td><td>" +
      ep("open-public-video", "Hook", "secondary small", "", 'data-value="' + esc(v.id) + '" data-title="' + esc(v.title) + '"') + "</td></tr>").join("") + "</tbody></table></div>";
  return form + '<section class="card section-card"><div class="section-title"><div class="scan-head"><h2>' + esc(s.channel.title) + "</h2><p>" +
    esc([s.channel.handle, number(s.channel.subscribers) + " subscribers", s.videos.length + " videos read", "checked " + stamp(s.observed)].filter(Boolean).join(" · ")) + "</p></div>" +
    '<div class="button-row">' + ep("scan-refresh", "Refresh", "secondary", "refresh") + (isSaved ? '<span class="badge on">Saved</span>' : ep("save-scan", "Save channel", "secondary", "plus")) + outside(s.channel.url, "Open on YouTube ↗", "button secondary") + "</div></div>" +
    statCards([...card("Shorts", s.shorts), ...card("Long videos", s.longs)].slice(0, 6)) + growth(s.history) + busy +
    '<div class="table-controls"><div class="segmented" role="group" aria-label="Sort">' + [["recent", "Newest"], ["views", "Most views"], ["outlier", "Outliers"]].map(([k, l]) =>
      '<button type="button" class="seg' + ((ui.scanSort || "recent") === k ? " on" : "") + '" data-action="scan-sort" data-value="' + k + '">' + l + "</button>").join("") + "</div>" +
    '<div class="segmented" role="group" aria-label="Format">' + [["all", "All"], ["Short", "Shorts"], ["Long video", "Long videos"]].map(([k, l]) =>
      '<button type="button" class="seg' + ((ui.scanFormat || "all") === k ? " on" : "") + '" data-action="scan-format" data-value="' + esc(k) + '">' + l + "</button>").join("") + "</div></div>" +
    (rows.length ? table : '<p class="muted state-copy">No videos in this view.</p>') +
    '<p class="minor">Outlier = views ÷ the channel’s median for that format. ×2 or more is a breakout; under ×0.5 underperformed. ' + esc(s.source) + ".</p></section>";
}

function researchVideos() {
  const r = ui.search;
  const v = ui.pubVideo;
  const form = '<section class="card section-card"><form class="inline-form" data-form="yt-search"><label class="grow">Search YouTube<input name="query" placeholder="What viewers would type, e.g. how bridges are built" value="' + esc(ui.searchQuery || "") + '" maxlength="150" required></label>' +
    '<button class="button primary" type="submit">' + icon("search") + "Search</button></form>" +
    '<form class="inline-form" data-form="open-video-link"><label class="grow">Or open a video<input name="video" placeholder="Paste a YouTube or Shorts link" maxlength="200" required></label><button class="button secondary" type="submit">Open</button></form></section>';
  const results = r ? '<section class="card section-card"><div class="section-title"><div><h2>Results for “' + esc(r.query) + '”</h2><p>' + r.videos.length + " videos · " + esc(r.source) + "</p></div></div>" +
    '<div class="table-wrap"><table class="data-table"><thead><tr><th>Video</th><th>Format</th><th class="numeral">Views</th><th class="numeral">Length</th><th></th></tr></thead><tbody>' +
    r.videos.map((x) => "<tr><td><span class=\"video-link static\"><span><strong>" + esc(x.title) + "</strong><small>" + esc(x.channelTitle) + "</small></span></span></td><td>" + esc(x.format || "Video") + '</td><td class="numeral strong">' + number(x.views) +
      '</td><td class="numeral">' + dur(x.duration) + "</td><td>" + ep("open-public-video", "Open", "secondary small", "", 'data-value="' + esc(x.id) + '" data-title="' + esc(x.title) + '"') + "</td></tr>").join("") +
    "</tbody></table></div></section>" : "";
  let panel = "";
  if (v) {
    const t = ui.transcript, c = ui.comments;
    const hook = t?.cues?.filter((x) => x.start < 3.5) || [];
    panel = '<section class="card section-card"><div class="section-title"><div><h2>' + esc(v.title || v.id) + '</h2><p>' + esc(v.id) + "</p></div><div class=\"button-row\">" +
      outside(youtubeURL(v.id), "Watch on YouTube ↗", "button secondary") + "</div></div>" + detailsHtml() +
      '<div class="two-col"><div><h3>Hook and transcript</h3>' +
      (!t ? '<div class="loading-row"><span class="spinner"></span>Reading captions…</div>' : t.error ? '<p class="inline-error">' + esc(t.error) + "</p>" : !t.cues.length ? '<p class="muted state-copy">' + esc(t.note || "No captions.") + "</p>" :
        (hook.length ? '<div class="hook-box"><span class="minor">First 3 seconds</span><p>' + esc(hook.map((x) => x.text).join(" ")) + "</p></div>" : "") +
        '<p class="minor">' + esc(t.source + " · " + t.cues.length + " lines" + (t.language ? " · " + t.language : "")) + '</p><div class="cue-list tall">' +
        t.cues.map((x) => '<div class="cue static"><span>' + clock(x.start, true) + "</span><span>" + esc(x.text) + "</span></div>").join("") + "</div>") +
      "</div><div><h3>Top comments</h3>" +
      (!c ? '<div class="loading-row"><span class="spinner"></span>Reading comments…</div>' : c.error ? '<p class="inline-error">' + esc(c.error) + "</p>" :
        '<label class="search-input">' + icon("search") + '<input id="comment-filter" type="search" placeholder="Filter comments" value="' + esc(ui.commentFilter || "") + '"></label>' +
        '<p class="minor">' + esc(c.comments.length + " read" + (c.total ? " of " + number(c.total) : "")) + '</p><div class="comment-list" id="comment-list">' + commentsHtml() + "</div>") +
      "</div></div></section>";
  }
  return form + panel + results;
}

function researchTrends() {
  const t = ui.trends;
  const colorsList = ["var(--chart-accent)", "#4f7fb8", "#5f9a6a", "#b48a2c", "#8a62b5"];
  const form = '<section class="card section-card"><form class="trend-form" data-form="trends"><label class="grow">Search terms<input name="keywords" placeholder="Up to 5, separated by commas: animation, cartoon story" value="' + esc(ui.trendTerms || "") + '" maxlength="300" required></label>' +
    '<label>Where<select name="property">' + options([["youtube", "YouTube Search"], ["web", "Google Search"]], ui.trendProp || "youtube") + "</select></label>" +
    '<label>Country<select name="geo">' + options(GEOS, ui.trendGeo ?? "") + "</select></label>" +
    '<label>Time<select name="time">' + options(TIMES, ui.trendTime || "today 12-m") + "</select></label>" +
    '<button class="button primary" type="submit">Compare</button></form></section>';
  let result = "";
  if (t) {
    result = '<section class="card section-card"><div class="section-title"><div><h2>Interest over time</h2><p>' + esc(t.source + " · " + t.geo + " · " + (TIMES.find(([k]) => k === t.time)?.[1] || t.time)) + "</p></div>" + ep("trends-refresh", "Refresh", "secondary small", "refresh") + "</div>" +
      '<div class="legend">' + t.terms.map((term, i) => '<span><i data-color="' + i + '"></i>' + esc(term) + ' <small>avg ' + (Number.isFinite(t.averages[i]) ? t.averages[i].toFixed(1) : "—") + "</small></span>").join("") + "</div>" +
      '<canvas id="trends-canvas" role="img" aria-label="Interest over time"></canvas><p class="minor">' + esc(t.note + " Checked " + stamp(t.observed) + ".") + "</p></section>" +
      '<div class="related-grid">' + t.related.map((rel) => '<section class="card section-card"><div class="section-title"><div><h2>' + esc(rel.keyword) + '</h2><p>Related searches</p></div></div>' +
        (rel.error ? '<p class="inline-error">' + esc(rel.error) + "</p>" :
          '<div class="two-col"><div><h3>Rising</h3>' + (rel.rising.length ? "<ol class=\"rank\">" + rel.rising.slice(0, 15).map((k) => "<li><span>" + esc(k.query) + '</span><b class="rise">' + esc(k.label) + "</b></li>").join("") + "</ol>" : '<p class="muted">Nothing rising yet.</p>') +
          "</div><div><h3>Top</h3>" + (rel.top.length ? '<ol class="rank">' + rel.top.slice(0, 15).map((k) => "<li><span>" + esc(k.query) + "</span><b>" + k.value + "</b></li>").join("") + "</ol>" : '<p class="muted">No data.</p>') + "</div></div>") +
        "</section>").join("") + "</div>";
  }
  const now = ui.trendingNow;
  const trending = '<section class="card section-card"><div class="section-title"><div><h2>Trending now on Google</h2><p>What people are searching for in the last day</p></div>' +
    '<form class="inline-form tight" data-form="trending-now"><select name="geo" aria-label="Country">' + options(GEOS.filter(([g]) => g), ui.nowGeo || "US") + '</select><button class="button secondary small" type="submit">Show</button></form></div>' +
    (now ? '<ol class="trending">' + now.items.map((it) => "<li><div><strong>" + esc(it.title) + "</strong>" + (it.traffic ? ' <span class="badge off">' + esc(it.traffic) + " searches</span>" : "") +
      (it.news.length ? "<small>" + it.news.map((n) => outside(n.url, n.title + (n.source ? " · " + n.source : ""), "news-link")).join("") + "</small>" : "") + "</div>" +
      ep("trend-this", "Compare", "secondary small", "", 'data-value="' + esc(it.title) + '"') + "</li>").join("") + "</ol>" : '<div class="loading-row"><span class="spinner"></span>Loading…</div>') + "</section>";
  return form + result + trending;
}

// The filtered lists are built on their own so typing in a filter redraws only the list.
function ideasHtml() {
  const filter = (ui.kwFilter || "").toLowerCase();
  const list = (ui.keywords?.ideas || []).filter((i) => !filter || i.idea.toLowerCase().includes(filter));
  return list.length ? list.map((i) => '<span class="idea">' + esc(i.idea) + ep("trend-this", "Trend", "text-button", "", 'data-value="' + esc(i.idea) + '"') + "</span>").join("") : '<p class="muted">No ideas match that filter.</p>';
}

function commentsHtml() {
  const filter = (ui.commentFilter || "").toLowerCase();
  const list = (ui.comments?.comments || []).filter((x) => !filter || x.text.toLowerCase().includes(filter));
  return list.length ? list.map((x) => "<article><strong>" + esc(x.author) + (x.creator ? ' <span class="badge on">Creator</span>' : "") +
    "</strong><small>" + number(x.likes) + " likes" + (x.published ? " · " + esc(date(x.published)) : "") + "</small><p>" + esc(x.text) + "</p></article>").join("") : '<p class="muted">' + (filter ? "No comments match that filter." : "No comments yet.") + "</p>";
}

function researchKeywords() {
  const k = ui.keywords;
  return '<section class="card section-card"><form class="inline-form" data-form="keywords"><label class="grow">Topic<input name="seed" placeholder="e.g. sourdough, home gym, why do" value="' + esc(ui.kwSeed || "") + '" maxlength="100" required></label>' +
    '<label class="check"><input type="checkbox" name="expand" ' + (ui.kwExpand === false ? "" : "checked") + '>Expand a–z</label><button class="button primary" type="submit">Find ideas</button></form>' +
    '<p class="minor">These are YouTube’s own search suggestions: real things viewers type, most popular first.</p></section>' +
    (k ? '<section class="card section-card"><div class="section-title"><div><h2>' + number(k.ideas.length) + " ideas for “" + esc(k.seed) + '”</h2><p>' + esc(k.source + " · checked " + stamp(k.observed)) + "</p></div>" +
      ep("copy-keywords", "Copy all", "secondary", "copy") + "</div>" +
      '<label class="search-input">' + icon("search") + '<input id="kw-filter" type="search" placeholder="Filter ideas" value="' + esc(ui.kwFilter || "") + '"></label>' +
      '<div class="idea-list" id="idea-list">' + ideasHtml() + "</div></section>" : "");
}

// ---------------- Research: whole channel, topic pulse, following ----------------
const filterBox = (id, placeholder, value) => '<label class="search-input">' + icon("search") + '<input id="' + id + '" type="search" placeholder="' + esc(placeholder) + '" value="' + esc(value || "") + '"></label>';
const hasWords = (text, filter) => { const t = String(text).toLowerCase(); return String(filter || "").toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w)); };
const openButton = (id, title) => ep("open-public-video", "Open", "secondary small", "", 'data-value="' + esc(id) + '" data-title="' + esc(title) + '"');

function listRowsHtml() {
  const rows = (ui.chList?.videos || []).filter((v) => hasWords(v.title, ui.chListFilter));
  if (!rows.length) return '<p class="muted">No videos match that filter.</p>';
  return '<div class="table-wrap"><table class="data-table"><thead><tr><th>Video</th><th>Format</th><th class="numeral">Views</th><th class="numeral">Length</th><th></th></tr></thead><tbody>' +
    rows.slice(0, 300).map((v) => '<tr><td><span class="video-link static"><span><strong>' + esc(v.title) + "</strong></span></span></td><td>" + esc(v.format) + '</td><td class="numeral">' + number(v.views) +
      '</td><td class="numeral">' + dur(v.durationSeconds) + "</td><td>" + openButton(v.id, v.title) + "</td></tr>").join("") + "</tbody></table></div>" +
    (rows.length > 300 ? '<p class="minor">Showing the first 300 of ' + number(rows.length) + ". Filter to narrow it down.</p>" : "");
}

function channelCommentsHtml() {
  const rows = (ui.chComments?.comments || []).filter((c) => hasWords(c.text, ui.chCommentFilter));
  return rows.length ? rows.slice(0, 200).map((x) => "<article><strong>" + esc(x.author) + (x.creator ? ' <span class="badge on">Creator</span>' : "") + "</strong><small>" + number(x.likes) + " likes · on “" + esc(x.videoTitle) +
    "”</small><p>" + esc(x.text) + "</p></article>").join("") : '<p class="muted">No comments match that filter.</p>';
}

function channelExtras() {
  const l = ui.chList, c = ui.chComments;
  const prefill = esc(ui.wholeQuery || ui.scanQuery || "");
  return '<section class="card section-card"><div class="section-title"><div><h2>The whole channel</h2><p>Every video in one list, or what the audience says across the newest videos.</p></div></div>' +
    '<form class="inline-form" data-form="whole-channel"><label class="grow">Channel or playlist<input name="channel" placeholder="@handle, channel link or playlist link" value="' + prefill + '" maxlength="300" required></label>' +
    '<button class="button secondary" type="submit" name="what" value="list">List every video</button><button class="button secondary" type="submit" name="what" value="comments">Read comments</button></form></section>' +
    (l ? '<section class="card section-card"><div class="section-title"><div><h2>' + esc(l.title || "Videos") + " · " + number(l.count) + " videos</h2><p>" +
      esc(l.kind === "channel" ? number(l.shorts) + " Shorts · " + number(l.longVideos) + " long videos · " + number(l.liveStreams) + " live streams" : "Playlist" + (l.channel ? " by " + l.channel : "")) +
      " · checked " + esc(stamp(l.observed)) + "</p></div></div>" + filterBox("chlist-filter", "Filter by title", ui.chListFilter) + (l.note ? '<p class="minor">' + esc(l.note) + "</p>" : "") +
      '<div id="chlist-rows">' + listRowsHtml() + "</div></section>" : "") +
    (c ? '<section class="card section-card"><div class="section-title"><div><h2>Comments across ' + esc(c.channel?.title || "the channel") + "</h2><p>" + number(c.total) + " top comments from the " + c.videos.length +
      " newest videos, most liked first</p></div></div>" + filterBox("chcomment-filter", "Search the comments", ui.chCommentFilter) + '<div class="comment-list" id="chcomment-list">' + channelCommentsHtml() + "</div></section>" : "");
}

function detailsHtml() {
  const d = ui.details;
  if (!d) return '<div class="loading-row"><span class="spinner"></span>Reading the video’s details…</div>';
  if (d.error) return '<p class="inline-error">' + esc(d.error) + "</p>";
  const m = ui.moments;
  const community = (d.community?.dearrowTitles?.length ? '<div><h3>Clearer titles viewers suggested</h3><ul class="plain-list">' + d.community.dearrowTitles.map((t) => "<li>" + esc(t.title) + ' <small class="minor">' + number(t.votes) + " votes</small></li>").join("") + "</ul></div>" : "") +
    (d.community?.sponsorSegments?.length ? '<div><h3>Segments viewers marked</h3><ul class="plain-list">' + d.community.sponsorSegments.map((s) => "<li>" + esc(s.kind) + ' <small class="minor">' + clock(s.start, true) + " – " + clock(s.end, true) + "</small></li>").join("") + "</ul></div>" : "");
  return statCards([
    ["Views", number(d.views), d.format + (d.picture ? " · " + d.picture.width + "×" + d.picture.height : "")],
    ["Likes", number(d.likes), d.likeRate !== null ? d.likeRate + "% of viewers" : "Like rate unknown"],
    ["Comments", number(d.comments), d.channel?.title || ""],
    ["Published", date(d.published), dur(d.durationSeconds) + " long"],
  ]) +
    (d.tags.length || d.hashtags.length ? '<div class="idea-list">' + [...d.hashtags, ...d.tags].slice(0, 30).map((t) => '<span class="idea">' + esc(t) + "</span>").join("") + "</div>" : '<p class="minor">This video has no tags or hashtags.</p>') +
    '<p class="minor">' + esc((d.captions.uploaded.length ? "Captions uploaded: " + d.captions.uploaded.slice(0, 8).join(", ") : d.captions.automatic ? "Automatic captions only" : "No captions") +
      (d.chapters.length ? " · " + d.chapters.length + " chapters" : "") + (d.mostReplayed ? " · has a most-replayed graph" : "")) + "</p>" +
    (community ? '<div class="two-col">' + community + '</div><p class="minor">' + esc(d.community.source) + "</p>" : "") +
    '<div class="button-row">' + ep("video-moments", "Most replayed moments", "secondary", "scan") + ep("lab-use-video", "Study in Video lab", "secondary", "forward", 'data-value="' + esc(d.id) + '"') + "</div>" +
    (m ? (m.error ? '<p class="inline-error">' + esc(m.error) + "</p>" : momentsHtml(m)) : "");
}

function momentsHtml(m) {
  if (!m.moments.length) return '<p class="muted state-copy">' + esc(m.note) + "</p>";
  return '<div class="moment-list">' + m.moments.map((x, i) => '<article class="moment"><div><strong>' + (i + 1) + ". " + clock(x.start, true) + " – " + clock(x.end, true) + '</strong> <span class="badge on">Replay ' + number(x.replayScore) + "</span>" +
    (x.chapter ? ' <small class="minor">' + esc(x.chapter) + "</small>" : "") + "<p>" + esc(x.said || "No captions for this part.") + "</p></div>" +
    ep("lab-cut-moment", "Cut as a Short", "secondary small", "", 'data-value="' + esc(m.videoId) + '" data-start="' + x.start + '" data-end="' + x.end + '"') + "</article>").join("") + '</div><p class="minor">' + esc(m.source + ". " + m.note) + "</p>";
}

function researchPulse() {
  const p = ui.pulse;
  const form = '<section class="card section-card"><form class="inline-form" data-form="pulse"><label class="grow">Topic<input name="topic" placeholder="e.g. electric cars, sourdough, mars rover" value="' + esc(ui.pulseTopic || "") + '" maxlength="120" required></label>' +
    '<label>Country<input name="geo" value="' + esc(ui.pulseGeo || "US") + '" maxlength="2" size="3"></label><button class="button primary" type="submit">' + icon("search") + "Check the last 30 days</button></form>" +
    '<p class="minor">Reads the month’s most viewed YouTube uploads, top Reddit posts, Hacker News stories, Google News and rising Google searches for the topic. X (Twitter) has no free public search, so it is not included.</p></section>';
  if (!p) return form;
  const part = (title, note, data, body) => '<section class="card section-card"><div class="section-title"><div><h2>' + title + "</h2><p>" + esc(note) + "</p></div></div>" + (data.error ? '<p class="inline-error">' + esc(data.error) + "</p>" : body()) + "</section>";
  const links = (rows, line) => rows.length ? '<ul class="plain-list links">' + rows.map(line).join("") + "</ul>" : '<p class="muted">Nothing found in the last 30 days.</p>';
  return form +
    part("YouTube this month", "Uploaded in the last month, most viewed first", p.youtube, () => p.youtube.videos.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Video</th><th>Format</th><th class="numeral">Views</th><th></th></tr></thead><tbody>' +
      p.youtube.videos.slice(0, 20).map((v) => '<tr><td><span class="video-link static"><span><strong>' + esc(v.title) + "</strong><small>" + esc(v.channel) + "</small></span></span></td><td>" + esc(v.format) + '</td><td class="numeral strong">' + number(v.views) + "</td><td>" + openButton(v.id, v.title) + "</td></tr>").join("") +
      "</tbody></table></div>" : '<p class="muted">No uploads found this month.</p>') +
    part("Rising Google searches", "Related searches growing fastest this month", p.searches, () => p.searches.rising.length ? '<div class="idea-list">' + p.searches.rising.map((r) => '<span class="idea">' + esc(r.query) + ' <small class="minor">' + esc(r.label || "") + "</small>" + ep("trend-this", "Trend", "text-button", "", 'data-value="' + esc(r.query) + '"') + "</span>").join("") + "</div>" : '<p class="muted">Google shows no rising searches for this topic yet.</p>') +
    part("In the news", "Google News, last 30 days", p.news, () => links(p.news.headlines, (n) => "<li>" + outside(n.url, n.title) + ' <small class="minor">' + esc(n.source + " · " + date(n.published)) + "</small></li>")) +
    part("Reddit", "Top posts of the month", p.reddit, () => links(p.reddit.posts, (r) => "<li>" + outside(r.url, r.title) + ' <small class="minor">r/' + esc(r.subreddit) + " · " + number(r.upvotes) + " upvotes · " + number(r.comments) + " comments</small></li>")) +
    part("Hacker News", "Stories of the month", p.hackerNews, () => links(p.hackerNews.stories, (h) => "<li>" + outside(h.url, h.title) + ' <small class="minor">' + number(h.points) + " points · " + number(h.comments) + " comments</small></li>"));
}

function researchFollowing() {
  const f = ui.feed;
  const saved = ui.workspace.watchlist || [];
  if (!saved.length) return empty("You are not following any channel yet", "Scan a channel on the Channels tab and press “Save to watchlist”. Its new uploads then show up here.", ep("rtab", "Go to Channels", "primary", "", 'data-value="channels"'));
  const headRow = '<section class="card section-card"><div class="section-title"><div><h2>New from the channels you follow</h2><p>' + saved.length + " in your watchlist" + (f?.observed ? " · checked " + esc(stamp(f.observed)) : "") +
    "</p></div>" + ep("feed-refresh", "Refresh", "secondary", "refresh") + "</div>";
  if (!f) return headRow + '<div class="loading-row"><span class="spinner"></span>Reading YouTube’s feeds…</div></section>';
  if (f.error) return headRow + '<p class="inline-error">' + esc(f.error) + "</p></section>";
  const failed = f.channels.filter((c) => c.error);
  return headRow + (f.latest.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>Video</th><th>Published</th><th class="numeral">Views</th><th></th></tr></thead><tbody>' +
    f.latest.map((v) => '<tr><td><span class="video-link static"><span><strong>' + esc(v.title) + "</strong><small>" + esc(v.channel) + (v.format ? " · " + v.format : "") + "</small></span></span></td><td>" + esc(stamp(v.published)) +
      '</td><td class="numeral strong">' + number(v.views) + "</td><td>" + openButton(v.id, v.title) + "</td></tr>").join("") + "</tbody></table></div>" : '<p class="muted state-copy">No uploads found in the feeds.</p>') +
    (failed.length ? '<p class="minor">Could not read: ' + esc(failed.map((c) => c.channel).join(", ")) + "</p>" : "") +
    '<p class="minor">From YouTube’s own channel feeds. Views in a feed can lag a few hours behind the video page.</p></section>';
}

// ---------------- Video lab ----------------
const labSource = () => ui.labPick?.video ? { video: ui.labPick.video } : ui.labPick?.file ? { file: ui.labPick.file } : null;
const secs = (v) => Number.isFinite(v) ? (Math.round(v * 100) / 100) + " s" : "—";
function parseTime(value) {
  const parts = String(value || "").trim().split(":").map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return NaN;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function savedCard(title, r, lines) {
  return '<div class="notice-card saved-card"><strong>' + esc(title) + "</strong>" + (r.saved ? "<code>" + esc(typeof r.saved === "string" ? r.saved : Object.values(r.saved).join("\n")) + "</code>" : "") +
    '<p class="minor">' + esc(lines.filter(Boolean).join(" · ")) + "</p>" + (r.saved ? ep("lab-open", "Open the folder", "secondary small", "forward") : "") + "</div>";
}

function labResults() {
  const r = ui.labOut || {};
  let html = "";
  if (r.analyze) {
    const a = r.analyze, p = a.pacing, s = a.sound;
    html += '<section class="card section-card"><div class="section-title"><div><h2>Pacing and sound</h2><p>' + esc(a.method) + "</p></div></div>" +
      statCards([
        ["Length", dur(a.durationSeconds), (a.width ? a.width + "×" + a.height + " · " : "") + a.shape + (a.framesPerSecond ? " · " + a.framesPerSecond + " fps" : "")],
        ...(p ? [["Cuts", number(p.cuts), p.cutsPerMinute + " per minute"], ["Average shot", secs(p.averageShotSeconds), "Median " + secs(p.medianShotSeconds) + " · longest " + secs(p.longestShotSeconds)],
          ["First cut", p.firstCutAt === null ? "None" : secs(p.firstCutAt), p.cutsInFirst3Seconds + (p.cutsInFirst3Seconds === 1 ? " cut" : " cuts") + " in the first 3 s · " + p.cutsInFirst10Seconds + " in the first 10 s"]] : []),
        ...(s ? [["Loudness", s.loudnessLUFS === null ? "—" : s.loudnessLUFS + " LUFS", s.truePeakDb === null ? "" : "Peak " + s.truePeakDb + " dB"], ["Silence", s.silentShare + "%", s.silences + " pauses · longest " + secs(s.longestSilenceSeconds)]] : []),
      ]) + (s?.youtubeNote ? '<div class="quiet-note">' + esc(s.youtubeNote) + "</div>" : "") +
      (a.cutTimes?.length ? '<details class="day-table"><summary>Every cut</summary><div class="idea-list">' + a.cutTimes.map((t) => '<span class="idea">' + clock(t, true) + "</span>").join("") + "</div></details>" : "") + "</section>";
  }
  if (r.transcribe) {
    const t = r.transcribe;
    html += '<section class="card section-card"><div class="section-title"><div><h2>Transcript</h2><p>' + esc(number(t.wordCount) + " words · " + t.wordsPerMinute + " per minute · " + t.method) + "</p></div>" + ep("lab-copy-text", "Copy text", "secondary", "copy") + "</div>" +
      (t.hook ? '<div class="hook-box"><span class="minor">First 3 seconds</span><p>' + esc(t.hook) + "</p></div>" : "") +
      '<div class="cue-list tall">' + t.lines.map((x) => '<div class="cue static"><span>' + clock(x.start, true) + "</span><span>" + esc(x.text) + "</span></div>").join("") + "</div>" +
      savedCard("Captions saved", t, ["SubRip (.srt), WebVTT (.vtt) and plain text"]) + "</section>";
  }
  if (r.frames) {
    html += '<section class="card section-card"><div class="section-title"><div><h2>Frames</h2><p>Evenly spread across the video</p></div></div><div class="frame-grid">' +
      r.frames.frames.map((f) => '<figure><img alt="Frame at ' + clock(f.at, true) + '" src="data:' + esc(f.mimeType) + ";base64," + esc(f.data) + '"><figcaption>' + clock(f.at, true) + "</figcaption></figure>").join("") + "</div></section>";
  }
  if (r.moments) html += '<section class="card section-card"><div class="section-title"><div><h2>Most replayed moments</h2><p>' + esc(r.moments.title) + "</p></div></div>" + momentsHtml(r.moments) + "</section>";
  const made = [];
  if (r.clip) made.push(savedCard("Clip saved", r.clip, [dur(r.clip.durationSeconds) + " long", r.clip.width + "×" + r.clip.height, r.clip.reframed]));
  if (r.trim) made.push(r.trim.saved ? savedCard("Tighter copy saved", r.trim, [secs(r.trim.removedSeconds) + " of silence removed in " + r.trim.cuts + " cuts", dur(r.trim.originalSeconds) + " → " + dur(r.trim.newSeconds)]) : '<div class="quiet-note">' + esc(r.trim.note) + "</div>");
  if (r.save) made.push(savedCard("Video saved", r.save, [r.save.width + "×" + r.save.height, r.save.sizeMB + " MB", r.save.note]));
  if (made.length) html += '<section class="card section-card"><div class="section-title"><div><h2>Saved files</h2></div></div>' + made.join("") + "</section>";
  return html;
}

function lab() {
  const L = ui.workspace.lab || { files: [], tools: {} };
  const t = L.tools || {};
  const pick = ui.labPick || {};
  const head = heading("Video lab", "Measure, transcribe and cut videos on this PC with FFmpeg and Whisper. Nothing is uploaded anywhere.", ep("lab-open", "Open output folder", "secondary", "forward"));
  const missing = [!t.ffmpeg?.installed && ["ffmpeg", "Install FFmpeg now"], !t.whisper?.installed && ["whisper", "Install Whisper now"]].filter(Boolean);
  const engines = '<section class="card section-card"><div class="section-title"><div><h2>Built-in engines</h2><p>Each is downloaded once from its official release and checked against the published SHA-256.</p></div></div>' +
    statCards([
      ["FFmpeg " + (t.ffmpeg?.version || ""), t.ffmpeg?.installed ? "Ready" : "Not installed yet", t.ffmpeg?.installed ? "Cuts, pacing, loudness, frames, clips" : "Installs on first use · " + (t.ffmpeg?.downloadMB || "?") + " MB"],
      ["Whisper", t.whisper?.installed ? "Ready" : "Not installed yet", t.whisper?.installed ? (t.whisper.model + " model, runs on this PC") : "Installs on first use · " + (t.whisper?.downloadMB || "?") + " MB"],
      ["yt-dlp", ui.workspace.ytdlp?.installed ? "Ready" : "Installs on first use", "Fetches public videos to study"],
    ]) + (missing.length ? '<div class="button-row">' + missing.map(([what, label]) => ep("lab-install", label, "secondary", "download", 'data-value="' + what + '"')).join("") + "</div>" : "") + "</section>";
  const fileRows = L.files.map((f) => '<div class="lab-file' + (pick.file === f.id ? " on" : "") + '"><button type="button" class="lab-pick" data-action="lab-pick" data-value="' + esc(f.id) + '"><strong>' + esc(f.name) + "</strong><small>" +
    esc(f.sizeMB + " MB · " + f.folder) + "</small></button>" + ep("lab-remove", "Remove", "text-button", "", 'data-value="' + esc(f.id) + '"') + "</div>").join("");
  const choose = '<section class="card section-card"><div class="section-title"><div><h2>Choose a video</h2><p>One of your own files, or any public YouTube video.</p></div></div>' +
    (L.files.length ? '<div class="lab-files">' + fileRows + "</div>" : '<p class="muted state-copy">No files added yet.</p>') +
    '<form class="inline-form" data-form="lab-add"><label class="grow">Add a file from this PC<input name="path" placeholder="C:\\Users\\You\\Videos\\my-short.mp4" maxlength="600" required></label><button class="button secondary" type="submit">Add</button>' +
    ep("lab-upload", "Choose a file…", "secondary", "upload") + "</form>" +
    '<p class="minor">Tip: hold Shift, right-click the file in Windows, choose “Copy as path” and paste it here. The file stays where it is.</p>' +
    '<form class="inline-form" data-form="lab-video"><label class="grow">Or a YouTube video<input name="video" placeholder="Paste a YouTube or Shorts link" maxlength="200" value="' + esc(pick.video || "") + '" required></label><button class="button secondary" type="submit">Use this video</button></form></section>';
  if (!labSource()) return head + engines + choose;
  const name = pick.video ? "YouTube video " + pick.video : (L.files.find((f) => f.id === pick.file)?.name || "File");
  const run = (what, label, glyph) => ep("lab-run", label, "secondary", glyph, 'data-value="' + what + '"');
  const actionsCard = '<section class="card section-card"><div class="section-title"><div><h2>' + esc(name) + "</h2><p>Pick what to do. Long videos can take a few minutes; the PC stays usable meanwhile.</p></div></div>" +
    '<div class="button-row">' + run("analyze", "Measure pacing and sound", "scan") + run("transcribe", "Transcribe", "comments") + run("frames", "Show frames", "videos") +
    (pick.video ? run("moments", "Most replayed moments", "hook") + run("save", "Save a copy", "download") : run("trim", "Remove silence", "edit")) + "</div>" +
    '<form class="inline-form" data-form="lab-clip"><label>From<input name="start" placeholder="0:05" size="6" required></label><label>To<input name="end" placeholder="0:35" size="6" required></label>' +
    '<label>Shape<select name="vertical">' + options([["none", "Keep as it is"], ["crop", "9:16, fill the frame"], ["blur", "9:16, blurred background"]], ui.labShape || "none") + '</select></label><button class="button primary" type="submit">Cut a clip</button></form>' +
    '<p class="minor">Times as seconds (12.5) or minutes:seconds (1:05). Finished files go to ' + esc(t.outputDir || "Videos\\Frame and Signal") + ".</p></section>";
  return head + choose + actionsCard + labResults() + engines;
}

function toolbox() {
  const tb = ui.workspace.toolbox;
  const labels = ui.workspace.statusLabels || {};
  const y = ui.workspace.ytdlp || {};
  const groups = [...new Set(tb.items.map((i) => i.category))];
  const head = heading("Toolbox", "50 trusted, maintained GitHub projects for YouTube research. The job each one does is built into Frame & Signal; every card says where.", ep("toolbox-refresh", "Refresh from GitHub", "secondary", "refresh"));
  const engine = '<section class="card section-card"><div class="section-title"><div><h2>Built-in research engine</h2><p>yt-dlp, installed and checked against its published SHA-256</p></div>' +
    ep("ytdlp-update", "Check for update", "secondary", "refresh") + "</div>" +
    statCards([["yt-dlp", y.installed ? y.version : "Not yet installed", y.installed ? "Verified · installed " + date(y.checked) : "Installs on first use"],
      ["FFmpeg", ui.workspace.lab?.tools?.ffmpeg?.installed ? ui.workspace.lab.tools.ffmpeg.version : "Installs on first use", "Pacing, loudness, frames, clips · Video lab"],
      ["Whisper", ui.workspace.lab?.tools?.whisper?.installed ? "Ready" : "Installs on first use", "Speech to text on this PC · Video lab"],
      ["Google Trends", "Built in", "Interest, related and trending searches"], ["Keyword ideas", "Built in", "YouTube search suggestions"], ["News and topic pulse", "Built in", "Google News, Reddit, Hacker News"]]) + "</section>";
  return head + '<p class="muted report-coverage">' + esc((tb.snapshot ? "GitHub numbers as of " : "Live from GitHub, checked ") + stamp(tb.checked) + (tb.partial ? " · some repos kept their earlier numbers (GitHub rate limit)" : "")) + "</p>" + engine +
    groups.map((g) => '<section class="card section-card"><div class="section-title"><div><h2>' + esc(g) + "</h2></div></div>" + '<div class="tool-list">' +
      tb.items.filter((i) => i.category === g).map((i) => '<article class="tool"><div class="tool-head">' + outside("https://github.com/" + i.repo, i.repo, "tool-name") +
        '<span class="badge ' + (["built-in", "same-method", "same-api", "same-job", "in-mcp", "verified-with", "reference"].includes(i.status) ? "on" : i.status === "mcp" ? "warn" : "off") + '">' + esc(labels[i.status] || i.status) + "</span></div>" +
        "<p>" + esc(i.why) + "</p>" + (i.use ? '<p class="tool-use">' + icon("forward") + esc(i.use) + "</p>" : "") + '<small>★ ' + number(i.stars) + " · " + number(i.forks) + " forks · updated " + esc(date(i.updated)) + " · " + esc(i.license === "NOASSERTION" ? "custom licence" : i.license) +
        (i.archived ? " · archived" : "") + "</small></article>").join("") + "</div></section>").join("");
}

function settings() {
  const label = {
    youtube: "Connect your channels and manage access.",
    assistants: "Let Claude Desktop or ChatGPT read the channels you choose.",
    app: "Manage the app on this computer.",
  }[ui.tab];
  const tabs = '<div class="tabs" aria-label="Settings sections">' + [["youtube","YouTube"],["assistants","Assistants"],["app","App"]].map(([key, title]) =>
    '<button type="button" class="' + (ui.tab === key ? "active" : "") + '" data-action="settings-tab" data-value="' + key + '" ' +
    (ui.tab === key ? 'aria-current="page"' : "") + '>' + title + '</button>').join("") + '</div>';
  return heading("Settings", label) + tabs + (ui.tab === "youtube" ? youtubeSettings() : ui.tab === "assistants" ? assistantSettings() : appSettings());
}

function youtubeSettings() {
  const accounts = liveChannels();
  const saved = ui.workspace.clientSaved;
  return '<div class="settings-grid"><section class="card section-card"><div class="section-title"><div><h2>Your YouTube channels</h2><p>' +
    (accounts.length ? accounts.length + " connected · saved on this PC" : "Sign in once per channel. Each one stays saved.") + '</p></div></div>' +
    (saved ? '<div class="button-row">' + ep("add-channel", "Add channel", "primary", "plus") + ep("file-oauth", "Use a different sign-in file", "secondary", "link") +
      outside("https://console.cloud.google.com/auth/clients", "Google Cloud ↗", "button secondary") + "</div>" : connectGuide()) +
    (saved ? '<p class="muted state-copy">Your Google client is saved, so adding a channel goes straight to Google. For a Brand Account channel, pick it on Google’s account screen.</p>' : "") +
    '<div class="account-list">' +
    (accounts.length ? accounts.map((c) => '<div><span class="account-name">' + avatar(c, "mini-avatar") + '<span><strong>' + esc(c.title) + '</strong><small>' + esc(c.handle || c.id) +
      '</small><span><span class="badge ' + (c.revenueAccess === false ? "off" : "on") + '">' + (c.revenueAccess === false ? "Revenue not shared" : "Revenue access") + '</span></span></span></span>' +
      '<span class="button-row tight">' + (saved ? ep("add-channel", "Reconnect", "secondary small", "", 'title="Sign in again, for example to grant revenue access"') : "") +
      ep("disconnect", "Disconnect", "secondary small", "", 'data-value="' + esc(c.id) + '"') + '</span></div>').join("") :
      '<p class="muted">No channels yet. Sign in with the Google account that owns the channel.</p>') + '</div></section>' +
    '<section class="card section-card"><div class="section-title"><div><h2>Public research key</h2><p>Optional when a YouTube channel is connected.</p></div></div>' +
    '<form class="key-form" data-form="save-key"><label>YouTube Data API key<input type="password" name="key" autocomplete="off" maxlength="110" required placeholder="Paste your restricted API key"></label>' +
    '<div class="button-row"><button type="submit" class="button primary">Save key</button>' + (ui.workspace.keySet ? ep("remove-key", "Remove saved key", "secondary") : "") + '</div></form>' +
    '<p class="muted state-copy">' + (ui.workspace.keySet ? "A key is saved on this computer." : "Lets Research look up public channels without a connected account. Restrict the key to the YouTube Data API v3.") + '</p></section></div>';
}

// What the user has ticked but not saved yet survives a re-render (for example after saving the other card).
function assistantValues(client, grant) {
  const draft = ui.assistantDrafts[client];
  if (draft) return draft;
  const defaults = { timeline: true, analytics: true, comments: false, research: false, revenue: false, lab: false };
  const live = liveChannels().map((c) => c.id);
  return {
    channels: grant.enabled ? (grant.channelIds || [grant.channelId]).filter((id) => ui.workspace.channels.some((c) => c.id === id)) : live,
    ...Object.fromEntries(Object.keys(defaults).map((k) => [k, grant.enabled ? Boolean(k === "lab" ? grant.lab ?? grant.research : grant[k]) : defaults[k]])),
    start: grant.start || "", end: grant.end || "",
  };
}

function installCard(client) {
  const claude = client === "claude";
  const name = claude ? "Claude Desktop" : "ChatGPT";
  const status = ui.workspace.assistants.installs?.[client];
  if (status?.studio && !status.installed) {
    return '<div class="assistant-steps"><div class="install-row"><h3>Connect ' + name + '</h3><span class="badge on">Connected through Studio Launcher</span></div>' +
      '<p class="muted">' + name + " reaches Frame &amp; Signal through Studio Launcher’s single MCP server, together with ComfyUI and Prompt Studio. There is nothing else to set up. What it may read is decided by the boxes above.</p>" +
      (status.path ? '<p class="minor">Config file: <code>' + esc(status.path) + "</code></p>" : "") + "</div>";
  }
  const manual = status?.manual?.length ? '<p class="minor">ChatGPT also has a hand-added entry (' + esc(status.manual.join(", ")) + '). Setting up replaces it so the tools appear once.</p>' : "";
  const state = !status ? '<span class="badge off">Status unknown</span>' : status.current ? '<span class="badge on">Set up</span>' : status.installed ? '<span class="badge warn">Needs update</span>' : '<span class="badge off">Not set up</span>';
  const how = claude ? "Restart Claude Desktop after setup. Frame &amp; Signal’s tools then appear in every chat."
    : "Restart ChatGPT after setup. In a Work thread, the Frame &amp; Signal tools appear under Plugins → MCPs. If they don’t, start the thread in a local project.";
  const manualSteps = claude
    ? '<p>Or add it by hand: Claude → <strong>Settings → Developer → Edit Config</strong>. Under <strong>mcpServers</strong>, add an entry with the command and the two arguments below.</p>' +
      '<label class="setup-value">Command<code>' + esc(ui.workspace.assistants.command) + '</code></label><label class="setup-value">Arguments, in order<code>' + ui.workspace.assistants.claudeArgs.map(esc).join("<br>") + "</code></label>"
    : '<p>Or add it by hand: ChatGPT → <strong>Settings → Plugins → MCPs → Add → Add MCP server</strong>. Choose <strong>STDIO</strong>, then paste the command and the two arguments below.</p>' +
      '<label class="setup-value">Command<code>' + esc(ui.workspace.assistants.command) + '</code></label><label class="setup-value">Arguments, in order<code>' +
      ui.workspace.assistants.args.map(esc).join("<br>") + '</code></label><div class="button-row">' + ep("copy-command", "Copy command", "secondary small", "copy") + ep("copy-args", "Copy arguments", "secondary small", "copy") + "</div>";
  return '<div class="assistant-steps"><div class="install-row"><h3>Connect ' + name + "</h3>" + state + "</div>" +
    '<p class="muted">' + how + "</p>" + manual + '<div class="button-row">' +
    ep("install-client", status?.current ? "Set up again" : "Set up " + name, status?.current ? "secondary" : "primary", "link", 'data-value="' + client + '"') +
    (status?.installed ? ep("uninstall-client", "Remove", "secondary", "", 'data-value="' + client + '"') : "") + "</div>" +
    (status?.path ? '<p class="minor">Config file: <code>' + esc(status.path) + "</code></p>" : "") +
    '<details class="manual"><summary>Set it up by hand instead</summary>' + manualSteps + "</details></div>";
}

function assistantSettings() {
  const fields = [["timeline", "Hook timelines", "Captions, beats, cuts and retention"], ["analytics", "Analytics", "Views, watch time, subscribers, traffic"],
    ["revenue", "Revenue", "Estimated earnings, RPM, CPM, top videos"], ["comments", "Comments", "Public comments on your videos"], ["research", "Public research & trends", "Any public channel or video, Google Trends, news, topic pulse, keyword ideas"],
    ["lab", "Video lab", "Measure, transcribe and cut videos. Saves files only to Videos\\Frame and Signal"]];
  return (liveChannels().length ? "" : '<div class="quiet-note">No YouTube channel is connected yet. Connect one under YouTube first; until then assistants can only read Local drafts.</div>') +
    '<div class="quiet-note">Assistants read what you tick here and can never change your YouTube channel. With Video lab on, they can also save clips and captions into your Videos folder. Keep Frame &amp; Signal running while you use them; what you share is sent to that assistant.</div>' +
    '<div class="settings-grid assistant-grid">' + ["claude", "chatgpt"].map((client) => {
      const grant = ui.workspace.assistants.grants[client];
      const values = assistantValues(client, grant);
      const clientName = client === "claude" ? "Claude Desktop" : "ChatGPT desktop";
      const channelBoxes = ui.workspace.channels.map((c) => '<label class="check"><input type="checkbox" name="channels" value="' + esc(c.id) + '" ' +
        (values.channels.includes(c.id) ? "checked" : "") + ">" + esc(c.title) + "</label>").join("");
      const fieldsHtml = fields.map(([key, title, hint]) => '<label class="check"><input type="checkbox" name="' + key + '" ' + (values[key] ? "checked" : "") + ">" +
        "<span>" + title + "<small>" + hint + "</small></span></label>").join("");
      const status = grant.lastRead ? "Last read " + stamp(grant.lastRead) + (grant.lastTool ? " · " + grant.lastTool.replaceAll("_", " ") : "") :
        grant.enabled ? "Access on · waiting for the first read" : "Access off";
      return '<section class="card section-card"><div class="section-title"><div><h2>' + clientName + "</h2><p>" + esc(status) + '</p></div><span class="client-dot ' +
        (grant.lastRead ? "verified" : grant.enabled ? "pending" : "") + '" aria-hidden="true"></span></div>' +
        '<form class="assistant-form" data-form="grant" data-client="' + client + '"><fieldset><legend>Channels it can read</legend><div class="check-grid">' + channelBoxes + "</div></fieldset>" +
        "<fieldset><legend>What it can see</legend>" + fieldsHtml + "</fieldset>" +
        '<details class="permission-dates"' + (values.start || values.end ? " open" : "") + '><summary>Limit reporting dates</summary><div class="date-form"><label>From<input type="date" name="start" value="' + esc(values.start) + '"></label>' +
        '<label>Through<input type="date" name="end" value="' + esc(values.end) + '"></label></div></details><div class="button-row"><button class="button primary" type="submit">' +
        (grant.enabled ? "Save access" : "Allow read access") + "</button>" + (grant.enabled ? ep("revoke", "Turn off access", "secondary", "", 'data-value="' + client + '"') : "") +
        (ui.assistantDrafts[client] ? '<span class="minor unsaved">Unsaved changes</span>' : "") + "</div></form>" + installCard(client) + "</section>";
    }).join("") + '</div><section class="card section-card first-read"><h2>Check a connection</h2><p>Ask the assistant: “Use Frame &amp; Signal to list my channels, then show last month’s revenue for the first one.” Then refresh to see the read recorded here.</p>' +
    ep("assistant-refresh", "Refresh access status", "secondary", "refresh") + "</section>";
}

function appSettings() {
  const choice = ui.workspace.theme || "system";
  return '<div class="settings-grid"><section class="card section-card"><div class="section-title"><div><h2>Appearance</h2><p>Light, dark, or follow Windows.</p></div></div><div class="segmented wide" role="group" aria-label="Theme">' +
    [["system", "System"], ["light", "Light"], ["dark", "Dark"]].map(([k, l]) => '<button type="button" class="seg' + (choice === k ? " on" : "") + '" data-action="theme-set" data-value="' + k + '" aria-pressed="' + (choice === k) + '">' + l + "</button>").join("") +
    "</div></section>" + '<section class="card section-card"><div class="section-title"><div><h2>Frame &amp; Signal</h2><p>Windows · v' + esc(ui.workspace.version) + "</p></div></div>" +
    '<p class="state-copy muted">Channels, projects, imported renders and saved sign-ins stay under your Windows user account. Sign-ins are encrypted with Windows’ own protection. Closing this window leaves the local service running for assistants.</p>' +
    ep("quit", "Quit Frame & Signal", "secondary") + "</section></div>";
}

let chartPick = () => null;
let resizeWatcher;

// When the app is stopped (Studio Launcher, Settings or Windows), say so instead of leaving dead buttons.
// The page title changes too, so a launcher can tell a live tab from a closed one.
let closed = false;
function showClosed() {
  if (closed) return;
  closed = true;
  document.title = "Frame & Signal (closed)";
  if (dialog.open) dialog.close();
  document.body.classList.remove("working");
  document.querySelector("#app").innerHTML = '<div class="quit-state"><div class="empty-icon">' + icon("hook") + "</div><h1>Frame &amp; Signal is closed</h1>" +
    "<p>Start it again from Studio Launcher or the Frame &amp; Signal shortcut on your desktop. You can close this tab.</p></div>";
}

let missedBeats = 0;
setInterval(() => {
  if (closed) return;
  fetch("/api/progress", { cache: "no-store" }).then(() => { missedBeats = 0; }, () => { if (++missedBeats >= 2) showClosed(); });
}, 4000);

function render() {
  if (!ui.channel || closed) return;
  document.title = (routes.find(([key]) => key === ui.route)?.[1] || "Workspace") + " · Frame & Signal";
  resizeWatcher?.disconnect();
  chrome();
  const builders = { overview, channels: channelsPage, videos: videosPage, hook, revenue: revenuePage, research, lab, reports, toolbox, settings };
  main.innerHTML = builders[ui.route]();
  if (ui.route === "hook") bindHook();
  if (ui.route === "revenue") bindRevenue();
  if (ui.route === "research" && ui.rtab === "trends") bindTrends();
  for (const bar of main.querySelectorAll("[data-share]")) bar.style.width = bar.dataset.share + "%";
  autoload();
  autoloadResearch();
}

// Pages fetch what they show on their own, once per channel and date range. Failures show inline and are not retried in a loop.
const inFlight = new Set();
function autoload() {
  const c = ui.channel;
  if (!ui.workspace || !c || !ui.window) return;
  const run = (key, task, fail) => {
    if (inFlight.has(key)) return;
    inFlight.add(key);
    task().catch((error) => fail(error.message || "Could not load this.")).finally(() => { inFlight.delete(key); if (ui.channel?.id === c.id) render(); });
  };
  const w = ui.window, tag = c.id + "/" + w.start + "/" + w.end;
  if (isLive(c) && ui.route === "overview" && !sameWindow(ui.summary) && !ui.summaryError) {
    run("summary/" + tag, async () => {
      let r = (await request("/api/report", { channel: c.id, cached: true, ...w })).report;
      if (!r) r = (await request("/api/report", { channel: c.id, ...w })).report;
      if (ui.channel.id !== c.id) return;
      ui.summary = r || null;
      if (!r) ui.summaryError = "YouTube returned no analytics for these dates.";
    }, (msg) => { if (ui.channel.id === c.id) ui.summaryError = msg; });
  }
  if (isLive(c) && ["overview", "revenue", "videos"].includes(ui.route) && c.revenueAccess !== false && !sameWindow(ui.revenue) && !ui.revenueError) {
    run("revenue/" + tag, async () => {
      let r = (await request("/api/revenue", { channel: c.id, cached: true, ...w })).revenue;
      if (!r) r = (await request("/api/revenue", { channel: c.id, ...w })).revenue;
      if (ui.channel.id === c.id) ui.revenue = r;
    }, (msg) => { if (ui.channel.id === c.id) ui.revenueError = msg; });
  }
  if (ui.route === "channels" && liveChannels().length && !ui.compare && !ui.compareError) {
    run("compare/" + w.start + "/" + w.end, async () => { ui.compare = await request("/api/revenue/all", { ...w }); }, (msg) => { ui.compareError = msg; });
  }
}

function bindTrends() {
  const canvas = document.querySelector("#trends-canvas");
  const t = ui.trends;
  for (const dot of main.querySelectorAll(".legend i[data-color]")) dot.classList.add("c" + dot.dataset.color);
  if (!canvas || !t?.points?.length) return;
  const paint = () => drawLines(canvas, t.points, t.terms.length);
  resizeWatcher = new ResizeObserver(paint);
  resizeWatcher.observe(canvas);
  paint();
}

function bindRevenue() {
  const canvas = document.querySelector("#revenue-canvas");
  if (!canvas || !ui.revenue?.days?.length) return;
  const metric = ui.dailyMetric || "revenue";
  const paint = () => drawBars(canvas, ui.revenue.days.map((d) => ({ label: d.day, value: metric === "views" ? d.views : metric === "rpm" ? (d.rpm ?? 0) : d.revenue })),
    metric === "views" ? (v) => number(Math.round(v)) : (v) => money(v, ui.revenue.currency));
  resizeWatcher = new ResizeObserver(paint);
  resizeWatcher.observe(canvas);
  paint();
}

function bindHook() {
  const player = document.querySelector("#player");
  if (player) {
    player.muted = ui.muted;
    player.addEventListener("loadedmetadata", () => {
      const max = document.querySelector("#playhead");
      max.max = player.duration || 1;
      if (ui.playTime) player.currentTime = Math.min(ui.playTime, player.duration);
      document.querySelector(".total-time").textContent = clock(player.duration, true);
      updateTime();
    });
    player.addEventListener("timeupdate", updateTime);
    player.addEventListener("play", () => setPlayButton(true));
    player.addEventListener("pause", () => setPlayButton(false));
    player.addEventListener("ended", () => setPlayButton(false));
    player.addEventListener("error", () => toast("This browser could not play the render. Try a standard H.264 MP4 or WebM.", true));
    player.addEventListener("click", () => play());
  }
  const canvas = document.querySelector("#retention-canvas");
  if (canvas) {
    canvas.addEventListener("click", (event) => {
      const point = chartPick(event.clientX);
      if (point) seek(point.time);
    });
    resizeWatcher = new ResizeObserver(() => paintChart());
    resizeWatcher.observe(canvas);
  }
  updateTime();
}

function setPlayButton(active) {
  const button = document.querySelector("#play-btn");
  if (button) {
    button.innerHTML = icon(active ? "pause" : "play");
    button.setAttribute("aria-label", active ? "Pause" : "Play");
  }
}

function paintChart() {
  const chart = document.querySelector("#retention-canvas");
  if (!chart || ui.route !== "hook" || !ui.item) return;
  const points = (ui.item.report?.retention || []).filter((point) => Number.isFinite(point.time));
  chartPick = drawRetention(chart, points, ui.item.duration, ui.playTime);
  const output = document.querySelector("#chart-marker");
  const p = nearestPoint(points, ui.playTime);
  if (p && output) output.textContent = clock(p.time, true) + " · " + pct(p.ratio * 100) + " watch ratio";
}

function updateTime() {
  const player = document.querySelector("#player");
  if (player?.readyState) ui.playTime = player.currentTime;
  const ctrl = document.querySelector("#playhead");
  const stamp = document.querySelector("#playhead-time");
  if (ctrl) ctrl.value = ui.playTime;
  if (stamp) stamp.textContent = clock(ui.playTime, true);
  const overlay = document.querySelector("#caption-overlay");
  const cue = ui.item?.project.cues?.find((c) => ui.playTime >= c.start && ui.playTime < c.end);
  if (overlay) {
    overlay.hidden = !player || !ui.captions || !cue;
    overlay.textContent = cue?.text || "";
  }
  paintChart();
}

function seek(value) {
  const player = document.querySelector("#player");
  ui.playTime = Math.max(0, Number(value) || 0);
  if (player?.readyState) player.currentTime = Math.min(ui.playTime, player.duration);
  updateTime();
}

async function play() {
  const player = document.querySelector("#player");
  if (!player) return;
  if (player.paused) {
    try { await player.play(); } catch { toast("This render could not be played.", true); }
  } else player.pause();
}

function modal(title, html) {
  dialogContent.innerHTML = '<div class="dialog-head"><h2>' + esc(title) + '</h2><button type="button" class="icon-button" aria-label="Close" data-action="close-dialog">' + icon("close") + '</button></div>' + html;
  if (!dialog.open) dialog.showModal();
}

function closeDialog() {
  if (dialog.open) dialog.close();
}

function filePick(accept, callback) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.addEventListener("change", () => {
    const file = input.files[0];
    if (file) callback(file);
  }, { once: true });
  input.click();
}

async function getReport(channelWide, window = ui.window) {
  const result = await request("/api/report", { channel: ui.channel.id, video: channelWide ? null : ui.item?.video.id, ...window });
  ui.window = window;
  if (channelWide) ui.summary = result.report;
  else if (ui.item) ui.item.report = result.report;
  render();
  toast(result.report ? "Report loaded." : "No report is available for this selection.");
}

async function saveProject(values) {
  const result = await request("/api/project", { channel: ui.channel.id, video: ui.item.video.id, ...values });
  ui.item.project = result.project;
  if (values.duration !== undefined) ui.item.duration = ui.item.video.duration || result.project.duration;
  closeDialog();
  render();
}


function beatDialog(index = null) {
  const beat = index !== null ? ui.item.project.beats[index] : null;
  modal(beat ? "Edit story beat" : "Add story beat", '<form class="stacked-form" data-form="beat" data-index="' + (index ?? "") + '">' +
    '<label>Label<input name="label" value="' + esc(beat?.label) + '" maxlength="120" placeholder="First visual payoff" required></label><label>Time in seconds<input type="number" name="time" min="0" max="86400" step=".01" value="' +
    (beat?.time ?? ui.playTime).toFixed(2) + '" required></label><label>Note<textarea name="detail" maxlength="600" rows="3">' + esc(beat?.detail) +
    '</textarea></label><div class="button-row"><button class="button primary" type="submit">Save beat</button>' +
    (beat ? ep("remove-beat", "Delete beat", "secondary", "", 'data-value="' + index + '"') : "") + '</div></form>');
}

function draftDialog() {
  modal("New draft", '<form class="stacked-form" data-form="draft"><label>Title<input name="title" maxlength="150" placeholder="Name your story" required></label>' +
    '<label>Format<select name="format"><option>Short</option><option>Long video</option></select></label><button class="button primary" type="submit">Create draft</button></form>');
}

function confirmation(title, copy, action, value = "") {
  modal(title, '<p class="state-copy">' + esc(copy) + '</p><div class="button-row">' + ep(action, title, "primary", "", 'data-value="' + esc(value) + '"') + ep("close-dialog", "Cancel", "secondary") + '</div>');
}

function exportEvidence(format) {
  if (!ui.item) return;
  const { video, project, report, source } = ui.item;
  const evidence = {
    schema: "frame-and-signal/1", exportedAt: new Date().toISOString(), channel: { id: ui.channel.id, title: ui.channel.title },
    video: { id: video.id, title: video.title, duration: ui.item.duration, format: video.format || project.format || null },
    source, report, beats: project.beats || [], captions: project.cues || [], cutCandidates: project.cuts || [],
    nextEdit: project.notes || "", linkedRenderVersion: project.media?.version || null,
    checkAlignment: ui.item.alignment,
  };
  let text, mime;
  if (format === "csv") {
    const csv = (v) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
    text = "video_id,metric,value,source,from,through,data_through\r\n" +
      Object.entries(report?.metrics || {}).map(([name, value]) => [video.id, name, value, report.source, report.start, report.end, report.dataThrough].map(csv).join(",")).join("\r\n");
    mime = "text/csv";
  } else if (format === "md") {
    const safe = (x) => String(x ?? "").replace(/[\r\n]+/g, " ").replace(/[\\*_<>#\x60[\]]/g, "\\$&");
    text = "# " + safe(video.title) + "\n\n" + safe(ui.channel.title) + " · " + safe(source) + " · " + video.id + "\n\n## Report\n\n" +
      (report ? safe(report.source) + " · " + day(report.start) + " to " + day(report.end) + " · Data through " + day(report.dataThrough) + "\n\n" +
        Object.entries(report.metrics || {}).map(([key, value]) => "- " + key + " " + value).join("\n") : "No report in this workspace.") +
      "\n\n## Story beats\n\n" + evidence.beats.map((b) => "- " + clock(b.time, true) + " " + safe(b.label) + " — " + safe(b.detail)).join("\n") +
      "\n\n## Captions\n\n" + evidence.captions.map((c) => "- " + clock(c.start, true) + "–" + clock(c.end, true) + " " + safe(c.text)).join("\n") +
      "\n\n## Next edit\n\n" + safe(project.notes) + "\n";
    mime = "text/markdown";
  } else {
    text = JSON.stringify(evidence, null, 2);
    mime = "application/json";
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: mime }));
  link.download = "frame-and-signal-" + video.id + "." + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function clipboard(text) {
  await navigator.clipboard.writeText(text);
  toast("Copied.");
}

const actions = {
  route: (value) => work(() => {
    if (value === "assistants" || value === "connect") ui.tab = value === "assistants" ? "assistants" : "youtube";
    return navigate(value === "assistants" || value === "connect" ? "settings" : value);
  }),
  sync: () => work(() => syncVideos(), "Syncing YouTube uploads…"),
  "load-more": () => work(() => syncVideos(true), "Loading more uploads…"),
  "open-video": (id) => work(() => selectVideo(id, "hook")),
  "new-draft": draftDialog,
  seek,
  play,
  mute: () => {
    ui.muted = !ui.muted;
    const player = document.querySelector("#player");
    if (player) player.muted = ui.muted;
    const button = document.querySelector("#mute-btn");
    if (button) {
      button.innerHTML = icon(ui.muted ? "mute" : "sound");
      button.setAttribute("aria-pressed", ui.muted);
    }
  },
  "toggle-cc": () => {
    ui.captions = !ui.captions;
    document.querySelector(".cc-button").setAttribute("aria-pressed", ui.captions);
    updateTime();
  },
  embed: () => { ui.embedded = true; render(); },
  "file-media": () => filePick(".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime", (file) => work(async () => {
    if (file.size > 2 * 1024 * 1024 * 1024) throw new Error("Choose a render under 2 GB.");
    const ext = file.name.split(".").at(-1).toLowerCase();
    if (!["mp4","webm","mov"].includes(ext)) throw new Error("Choose an MP4, WebM or MOV render.");
    const params = new URLSearchParams({ channel: ui.channel.id, video: ui.item.video.id, ext });
    const response = await request("/api/media?" + params, {}, file);
    ui.item.project = response.project;
    ui.playTime = 0;
    render();
    toast("Render linked.");
  }, "Importing the render…")),
  "hook-scan": () => work(async () => {
    const source = playerSource();
    if (!source) throw new Error("Add a render before scanning.");
    const scan = await scanOpening(source);
    await saveProject({ duration: scan.duration, cuts: scan.cuts });
    toast(scan.cuts.length ? scan.cuts.length + " cut candidate" + (scan.cuts.length === 1 ? "" : "s") + " found." : "The scan found no abrupt visual changes in the opening.");
  }, "Scanning the first 15 seconds…"),
  "file-caption": () => filePick(".srt,.vtt", (file) => work(async () => {
    if (file.size > 1024 * 1024) throw new Error("Choose an SRT or VTT under 1 MB.");
    const cues = readSubtitles(await file.text());
    if (!cues.length) throw new Error("The file contains no readable SRT or VTT timestamp ranges.");
    await saveProject({ cues: cues.slice(0, 1000) });
    toast("Caption lines imported.");
  })),
  "add-beat": () => beatDialog(),
  "edit-beat": (i) => beatDialog(Number(i)),
  "close-dialog": closeDialog,
  "remove-beat": (i) => work(() => saveProject({ beats: ui.item.project.beats.filter((_, index) => index !== Number(i)) })),
  "save-note": () => work(async () => {
    await saveProject({ notes: document.querySelector("#note").value });
    toast("Next-edit note saved.");
  }),
  "video-report": () => work(() => getReport(false), "Loading YouTube Analytics…"),
  "export-json": () => exportEvidence("json"),
  "export-md": () => exportEvidence("md"),
  "export-csv": () => exportEvidence("csv"),
  rtab: (value) => { ui.rtab = value; render(); autoloadResearch(); },
  "video-moments": () => work(async () => {
    try { ui.moments = await request("/api/lab/moments", { video: ui.pubVideo.id }); } catch (e) { ui.moments = { error: e.message }; }
    render();
  }, "Reading the most-replayed graph…"),
  "feed-refresh": () => work(async () => { ui.feed = await request("/api/feed", { refresh: true }); render(); }, "Reading YouTube’s feeds…"),
  "lab-use-video": (id) => { ui.labPick = { video: youtubeURL(id) }; ui.labOut = {}; navigate("lab"); },
  "lab-pick": (id) => { ui.labPick = { file: id }; ui.labOut = {}; render(); },
  "lab-remove": (id) => work(async () => {
    ui.workspace.lab = await request("/api/lab/remove", { id });
    if (ui.labPick?.file === id) { ui.labPick = null; ui.labOut = {}; }
    render();
  }),
  "lab-upload": () => filePick("video/*,audio/*,.mkv,.mov", (file) => work(async () => {
    const r = await request("/api/lab/upload?name=" + encodeURIComponent(file.name), undefined, file);
    ui.workspace.lab = r.lab; ui.labPick = { file: r.file }; ui.labOut = {};
    render();
  }, "Copying the file into Frame & Signal…")),
  "lab-install": (what) => work(async () => { ui.workspace.lab = await request("/api/lab/install", { what }); render(); toast((what === "whisper" ? "Whisper" : "FFmpeg") + " is installed and verified."); }, "Downloading and checking…"),
  "lab-open": () => request("/api/lab/open", {}).catch((e) => toast(e.message, true)),
  "lab-run": (what) => labRun(what, {}),
  "lab-cut-moment": (video, button) => { ui.labPick = { video: youtubeURL(video) }; ui.labOut = { moments: ui.labOut?.moments || ui.moments }; ui.route = "lab"; preference("route", "lab");
    labRun("clip", { start: Number(button.dataset.start), end: Number(button.dataset.end), vertical: "crop" }); },
  "lab-copy-text": () => clipboard(ui.labOut?.transcribe?.text || ""),
  "scan-quick": (value) => runScan(value, ui.scanLimit || 20),
  "scan-refresh": () => runScan(ui.scanQuery, ui.scanLimit || 20, true),
  "trends-refresh": () => runTrends({ keywords: ui.trendTerms, property: ui.trendProp, geo: ui.trendGeo, time: ui.trendTime }, true),
  "scan-sort": (value) => { ui.scanSort = value; render(); },
  "scan-format": (value) => { ui.scanFormat = value; render(); },
  "save-scan": () => work(async () => {
    const s = ui.scan;
    ui.workspace.watchlist = (await request("/api/watchlist", { query: s.channel.handle || s.channel.url, label: s.channel.title, channelId: s.channel.id })).watchlist;
    render();
    toast("Saved " + s.channel.title + ". Scan it again any day to see its growth.");
  }),
  "open-public-video": (id, button) => openPublicVideo(id, button?.dataset.title || ""),
  "trend-this": (term) => { ui.rtab = "trends"; ui.trendTerms = term; runTrends({ keywords: term, property: ui.trendProp || "youtube", geo: ui.trendGeo ?? "", time: ui.trendTime || "today 12-m" }); },
  "copy-keywords": () => work(() => clipboard(ui.keywords.ideas.map((i) => i.idea).join("\n"))),
  "toolbox-refresh": () => work(async () => {
    ui.workspace.toolbox = (await request("/api/toolbox/refresh", {})).toolbox;
    render();
    toast("Toolbox updated from GitHub.");
  }, "Checking GitHub…"),
  "ytdlp-update": () => work(async () => {
    const out = await request("/api/ytdlp", { update: true });
    ui.workspace.ytdlp = out.ytdlp;
    render();
    toast(out.ytdlp.updated ? "yt-dlp updated to " + out.ytdlp.version + " and verified." : "yt-dlp " + out.ytdlp.version + " is the newest version.");
  }, "Checking yt-dlp…"),
  "daily-metric": (value) => { if (["revenue", "rpm", "views"].includes(value)) { ui.dailyMetric = value; render(); } },
  "all-videos": () => { ui.allVideos = !ui.allVideos; render(); },
  "theme-toggle": () => saveTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"),
  "theme-set": (value) => saveTheme(value),
  "add-channel": () => work(async () => {
    const out = await request("/api/youtube/connect", {});
    const url = new URL(out.url);
    if (url.origin !== "https://accounts.google.com") throw new Error("Google sign-in returned an unexpected link.");
    location.assign(url.href);
  }, "Opening Google sign-in…"),
  "open-channel": (id) => work(async () => {
    ui.route = "overview";
    await selectChannel(id);
  }, "Opening channel…"),
  "channel-revenue": (id) => work(async () => {
    if (ui.channel.id !== id) await selectChannel(id);
    await navigate("revenue");
  }, "Opening revenue…"),
  preset: (key, button) => {
    const w = presetWindow(key);
    if (!w) return;
    ui.window = w;
    ui.summaryError = ""; ui.revenueError = ""; ui.compareError = "";
    const form = document.querySelector('form[data-form="' + button?.dataset.formTarget + '"]');
    if (!form) return render();
    form.elements.start.value = w.start;
    form.elements.end.value = w.end;
    form.requestSubmit();
  },
  "export-revenue": () => {
    const r = ui.revenue;
    if (!r) return;
    const csv = (v) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
    const lines = [["channel_id", "channel", "from", "through", "currency", "metric", "value"].join(",")];
    for (const [k, v] of Object.entries(r.metrics)) lines.push([ui.channel.id, ui.channel.title, r.start, r.end, r.currency, k, v].map(csv).join(","));
    lines.push("", ["format", "estimated_revenue", "views", "rpm", "share_of_revenue"].join(","));
    for (const f of r.formats || []) lines.push([f.type, f.revenue, f.views, f.rpm, f.share].map(csv).join(","));
    lines.push("", ["day", "estimated_revenue", "views", "rpm"].join(","));
    for (const d of r.days) lines.push([d.day, d.revenue, d.views, d.rpm].map(csv).join(","));
    lines.push("", ["video_id", "title", "format", "estimated_revenue", "views", "rpm"].join(","));
    for (const v of r.videos) lines.push([v.id, v.title, v.type, v.revenue, v.views, v.rpm].map(csv).join(","));
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv" }));
    link.download = "revenue-" + (ui.channel.handle || ui.channel.id).replace(/[^\w-]+/g, "") + "-" + r.start + "-to-" + r.end + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  },
  "install-client": (client) => work(async () => {
    const out = await request("/api/assistants/install", { client });
    await loadWorkspace();
    render();
    toast((client === "claude" ? "Claude Desktop" : "ChatGPT") + " is set up. Restart it to load Frame & Signal." + (out.backup ? " A backup of its config was saved." : ""));
  }, "Setting up…"),
  "uninstall-client": (client) => work(async () => {
    await request("/api/assistants/install", { client, remove: true });
    await loadWorkspace();
    render();
    toast("Removed from " + (client === "claude" ? "Claude Desktop" : "ChatGPT") + ". Restart it to finish.");
  }),
  "settings-tab": (value) => {
    if (["youtube","assistants","app"].includes(value)) { ui.tab = value; render(); }
  },
  "file-oauth": () => filePick(".json,application/json", (file) => work(async () => {
    if (file.size > 100 * 1024) throw new Error("Choose the Desktop app OAuth JSON from Google Cloud.");
    let client;
    try { client = JSON.parse((await file.text()).replace(/^\uFEFF/, "")); } catch { throw new Error("This file is not valid JSON."); }
    const out = await request("/api/youtube/connect", { client });
    const url = new URL(out.url);
    if (url.origin !== "https://accounts.google.com") throw new Error("Google sign-in returned an unexpected link.");
    location.assign(url.href);
  }, "Opening Google sign-in…")),
  "remove-key": () => work(async () => {
    await request("/api/youtube/key", { key: "" });
    await loadWorkspace();
    render();
    toast("Saved key removed.");
  }),
  disconnect: (id) => confirmation("Disconnect channel", "Remove this channel’s Google credentials and cached reports from Frame & Signal?", "confirm-disconnect", id),
  "confirm-disconnect": (id) => work(async () => {
    await request("/api/youtube/disconnect", { channel: id });
    closeDialog();
    await loadWorkspace();
    if (ui.channel.id === id) await selectChannel(ui.workspace.channels[0].id);
    else render();
    toast("Channel disconnected.");
  }),
  "copy-ai-ask": () => work(async () => { await clipboard(AI_ASK); toast("Copied. Paste it into Claude or ChatGPT."); }),
  "copy-command": () => work(() => clipboard(ui.workspace.assistants.command)),
  "copy-args": () => work(() => clipboard(ui.workspace.assistants.args.join("\n"))),
  "assistant-refresh": () => work(async () => { await loadWorkspace(); render(); }),
  revoke: (client) => work(async () => {
    await request("/api/assistants", { client, revoke: true });
    delete ui.assistantDrafts[client];
    await loadWorkspace();
    render();
    toast("Access turned off for " + (client === "claude" ? "Claude Desktop" : "ChatGPT") + ".");
  }),
  quit: () => confirmation("Quit Frame & Signal", "Close the local service and pause MCP connections until you open the app again?", "confirm-quit"),
  "confirm-quit": () => work(async () => {
    await request("/api/quit", {});
    closeDialog();
    showClosed();
  }),
};

const forms = {
  "video-report": (data) => work(() => getReport(false, data), "Loading YouTube Analytics…"),
  "channel-report": (data) => {
    ui.window = { start: data.start, end: data.end };
    ui.summaryError = ""; ui.revenueError = "";
    render();
  },
  beat: (data, form) => work(() => {
    const marks = [...(ui.item.project.beats || [])];
    const item = { time: Number(data.time), label: data.label, detail: data.detail };
    if (form.dataset.index !== "") marks[Number(form.dataset.index)] = item;
    else marks.push(item);
    return saveProject({ beats: marks });
  }),
  draft: (data) => work(async () => {
    const { video } = await request("/api/drafts", data);
    closeDialog();
    ui.route = "hook";
    await selectChannel("drafts");
    await selectVideo(video.id);
    toast("Draft created. Add your render when ready.");
  }),
  "save-key": (data) => work(async () => {
    await request("/api/youtube/key", data);
    await loadWorkspace();
    render();
    toast("Research key saved.");
  }),
  grant: (data, form) => work(async () => {
    const values = assistantForm(form);
    if (!values.channels.length) throw new Error("Tick at least one channel to share.");
    await request("/api/assistants", { ...values, client: form.dataset.client });
    delete ui.assistantDrafts[form.dataset.client];
    await loadWorkspace();
    render();
    toast("Access saved for " + (form.dataset.client === "claude" ? "Claude Desktop" : "ChatGPT") + ".");
  }),
  scan: (data) => runScan(data.channel.trim(), Number(data.limit) || 20),
  "whole-channel": (data, form) => work(async () => {
    const what = document.activeElement?.value === "comments" || form.dataset.last === "comments" ? "comments" : "list";
    ui.wholeQuery = data.channel.trim();
    if (what === "comments") { ui.chComments = await request("/api/public/channel-comments", { channel: ui.wholeQuery, videos: 8 }); ui.chCommentFilter = ""; }
    else { ui.chList = await request("/api/public/list", { channel: ui.wholeQuery, limit: 1000 }); ui.chListFilter = ""; }
    render();
  }, "Reading the channel from YouTube…"),
  pulse: (data) => work(async () => {
    ui.pulseTopic = data.topic.trim(); ui.pulseGeo = (data.geo || "US").toUpperCase();
    ui.pulse = await request("/api/pulse", { topic: ui.pulseTopic, geo: ui.pulseGeo });
    render();
  }, "Checking the last 30 days…"),
  "lab-add": (data) => work(async () => {
    ui.workspace.lab = await request("/api/lab/add", { path: data.path });
    ui.labPick = { file: ui.workspace.lab.files[0]?.id }; ui.labOut = {};
    render();
  }),
  "lab-video": (data) => { ui.labPick = { video: data.video.trim() }; ui.labOut = {}; render(); },
  "lab-clip": (data) => {
    const start = parseTime(data.start), end = parseTime(data.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return toast("Enter a start and a later end, like 0:05 and 0:35.", true);
    ui.labShape = data.vertical;
    return labRun("clip", { start, end, vertical: data.vertical });
  },
  "yt-search": (data) => work(async () => {
    ui.searchQuery = data.query.trim();
    ui.search = await request("/api/public/search", { query: ui.searchQuery, count: 20 });
    render();
  }, "Searching YouTube…"),
  "open-video-link": (data) => openPublicVideo(data.video.trim(), ""),
  trends: (data) => runTrends(data),
  "trending-now": (data) => work(async () => { ui.nowGeo = data.geo; ui.trendingNow = await request("/api/trends/now", { geo: data.geo }); render(); }, "Loading Google Trends…"),
  keywords: (data) => work(async () => {
    ui.kwSeed = data.seed.trim(); ui.kwExpand = data.expand === "on"; ui.kwFilter = "";
    ui.keywords = await request("/api/keywords", { seed: ui.kwSeed, expand: ui.kwExpand });
    render();
  }, "Asking YouTube for suggestions…"),
  revenue: (data) => work(async () => {
    ui.window = { start: data.start, end: data.end };
    try {
      ui.revenue = (await request("/api/revenue", { channel: ui.channel.id, ...ui.window })).revenue;
      ui.revenueError = "";
    } catch (error) {
      ui.revenue = null;
      ui.revenueError = error.message;
    }
    render();
  }, "Loading revenue…"),
  compare: (data) => work(async () => {
    ui.window = { start: data.start, end: data.end };
    ui.compare = await request("/api/revenue/all", { ...ui.window, refresh: true });
    render();
  }, "Loading every channel…"),
};

// Runs one Video lab job on the chosen video and shows what it made.
const labLabels = { analyze: "Measuring pacing and sound…", transcribe: "Transcribing with Whisper…", frames: "Grabbing frames…", trim: "Cutting out the silence…", clip: "Cutting the clip…", save: "Saving the video…", moments: "Reading the most-replayed graph…" };
function labRun(what, extra) {
  const source = labSource();
  if (!source) return toast("Choose a video first.", true);
  return work(async () => {
    if (ui.route !== "lab") render();
    const body = what === "moments" || what === "save" ? { video: source.video, ...extra } : { ...source, ...extra };
    const result = await request("/api/lab/" + what, body);
    ui.labOut = { ...(ui.labOut || {}), [what]: result };
    ui.workspace.lab = (await request("/api/state")).lab;
    render();
  }, labLabels[what]);
}

function runScan(channel, limit, refresh = false) {
  return work(async () => {
    ui.scanQuery = channel; ui.scanLimit = limit; ui.rtab = "channels";
    render();
    // Show how far along the scan is while it runs.
    const show = (progress) => {
      const box = document.querySelector("#scan-progress");
      if (!box) return;
      box.hidden = false;
      const share = progress?.total ? Math.min(100, progress.done / progress.total * 100) : 4;
      box.querySelector(".bar > span").style.width = share + "%";
      box.querySelector("p").textContent = progress?.total ? progress.label + ": " + progress.done + " of " + progress.total : (progress?.label || "Contacting YouTube") + "…";
    };
    show(null);
    const timer = setInterval(() => request("/api/progress").then((r) => show(r.progress)).catch(() => {}), 500);
    try { ui.scan = await request("/api/public/channel", { channel, limit, refresh }); } finally { clearInterval(timer); }
    await loadWorkspace();
    render();
  }, "Reading the channel from YouTube…");
}

function runTrends(data, refresh = false) {
  return work(async () => {
    const keywords = String(data.keywords || "").split(",").map((k) => k.trim()).filter(Boolean).slice(0, 5);
    ui.trendTerms = keywords.join(", "); ui.trendProp = data.property || "youtube"; ui.trendGeo = data.geo ?? ""; ui.trendTime = data.time || "today 12-m";
    ui.trends = await request("/api/trends", { keywords, property: ui.trendProp, geo: ui.trendGeo, time: ui.trendTime, refresh });
    render();
  }, "Asking Google Trends…");
}

function openPublicVideo(input, title) {
  return work(async () => {
    ui.route = "research"; ui.rtab = "videos"; ui.pubVideo = { id: input, title }; ui.transcript = null; ui.comments = null; ui.commentFilter = ""; ui.details = null; ui.moments = null;
    render();
    const [t, c, d] = await Promise.allSettled([request("/api/public/transcript", { video: input }), request("/api/public/comments", { video: input, max: 100 }), request("/api/public/video", { video: input })]);
    ui.details = d.status === "fulfilled" ? d.value : { error: d.reason.message };
    ui.transcript = t.status === "fulfilled" ? t.value : { error: t.reason.message, cues: [] };
    ui.comments = c.status === "fulfilled" ? c.value : { error: c.reason.message, comments: [] };
    ui.pubVideo = { id: ui.transcript.videoId || ui.comments.videoId || input, title: ui.transcript.title || ui.comments.title || title };
    render();
  }, "Reading captions and comments…");
}

function autoloadResearch() {
  if (ui.route === "research" && ui.rtab === "following" && !ui.feed && (ui.workspace.watchlist || []).length) {
    request("/api/feed", {}).then((r) => { ui.feed = r; if (ui.route === "research" && ui.rtab === "following") render(); }).catch((e) => { ui.feed = { error: e.message }; if (ui.route === "research") render(); });
  }
  if (ui.route === "research" && ui.rtab === "trends" && !ui.trendingNow) {
    request("/api/trends/now", { geo: ui.nowGeo || "US" }).then((r) => { ui.trendingNow = r; if (ui.route === "research") render(); }).catch((e) => { ui.trendingNow = { items: [], error: e.message }; });
  }
}

function assistantForm(form) {
  const flags = ["timeline", "analytics", "revenue", "comments", "research", "lab"];
  return {
    channels: [...form.querySelectorAll('input[name="channels"]:checked')].map((box) => box.value),
    ...Object.fromEntries(flags.map((field) => [field, Boolean(form.querySelector('input[name="' + field + '"]')?.checked)])),
    start: form.querySelector('input[name="start"]')?.value || "", end: form.querySelector('input[name="end"]')?.value || "",
  };
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const run = actions[button.dataset.action];
  if (!run) return;
  event.preventDefault();
  if (ui.busy && !["play","seek","mute","toggle-cc","close-dialog"].includes(button.dataset.action)) return;
  run(button.dataset.value ?? "", button);
});

document.addEventListener("submit", (event) => {
  if (!event.target.dataset.form) return;
  event.preventDefault();
  const run = forms[event.target.dataset.form];
  if (event.submitter?.value) event.target.dataset.last = event.submitter.value;
  if (run && !ui.busy) run(Object.fromEntries(new FormData(event.target)), event.target);
});

document.addEventListener("change", (event) => {
  const input = event.target;
  if (input.id === "channel-picker") work(() => selectChannel(input.value), "Opening workspace…");
  if (input.id === "video-picker") work(() => selectVideo(input.value));
  if (input.id === "video-format") { ui.format = input.value; render(); }
  if (input.id === "video-sort") { ui.sort = input.value; render(); }
  if (input.id === "research-sort") { ui.researchSort = input.value; render(); }
  const assistant = input.closest?.(".assistant-form");
  if (assistant) {
    ui.assistantDrafts[assistant.dataset.client] = assistantForm(assistant);
    if (!assistant.querySelector(".unsaved")) assistant.querySelector(".button-row")?.insertAdjacentHTML("beforeend", '<span class="minor unsaved">Unsaved changes</span>');
  }
});

document.addEventListener("input", (event) => {
  const field = event.target;
  if (field.id === "playhead") seek(field.value);
  if (field.id === "kw-filter") {
    ui.kwFilter = field.value;
    const list = document.querySelector("#idea-list");
    if (list) list.innerHTML = ideasHtml();
  }
  if (field.id === "chlist-filter") {
    ui.chListFilter = field.value;
    const rows = document.querySelector("#chlist-rows");
    if (rows) rows.innerHTML = listRowsHtml();
  }
  if (field.id === "chcomment-filter") {
    ui.chCommentFilter = field.value;
    const list = document.querySelector("#chcomment-list");
    if (list) list.innerHTML = channelCommentsHtml();
  }
  if (field.id === "comment-filter") {
    ui.commentFilter = field.value;
    const list = document.querySelector("#comment-list");
    if (list) list.innerHTML = commentsHtml();
  }
  if (field.id === "video-filter") {
    ui.filter = field.value;
    document.querySelector("#video-results").innerHTML = videoList(filteredVideos(), "own");
  }
});

// A thumbnail that fails to load (deleted video, offline) becomes the neutral placeholder.
document.addEventListener("error", (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || image.dataset.fallback) return;
  image.dataset.fallback = "1";
  const box = document.createElement("span");
  if (image.dataset.letter) {
    box.className = image.className + " letter";
    box.textContent = image.dataset.letter;
  } else {
    box.className = "image-fallback " + image.className;
    box.innerHTML = icon("videos");
  }
  image.replaceWith(box);
}, true);

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    work(async () => {
      await navigate("videos");
      document.querySelector("#video-filter")?.focus();
    });
  }
  if (ui.route === "hook" && event.code === "Space" && event.target === document.body && !dialog.open) {
    event.preventDefault();
    play();
  }
});

async function initialize() {
  try {
    await loadWorkspace();
    let first = prefs("channel");
    if (!ui.workspace.channels.some((channel) => channel.id === first)) first = ui.workspace.channels[0].id;
    // First run: nothing connected yet, so start where the channel gets connected.
    if (!liveChannels().length && !initialQuery.get("view")) ui.route = "channels";
    await selectChannel(first, { cached: ui.route === "settings" });
    if (ui.lastNote) {
      toast(ui.lastNote);
      history.replaceState(null, "", "/");
    }
  } catch (error) {
    main.innerHTML = empty("Could not open your workspace", error.message, '<a class="button secondary" href="/">Try again</a>');
  }
}

initialize();
