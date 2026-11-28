// The 50 GitHub projects in Frame & Signal's Toolbox, vetted on 28 Nov 2026: maintained (updated since Sept 2025),
// and each one's job is built into the app (see NOW below).
// not archived, open-source licensed, and useful for YouTube Shorts research. Numbers below are GitHub's own as of that
// day; "Refresh from GitHub" replaces them with live numbers.
import { AppError } from "./youtube.mjs";

export const TOOLBOX_CHECKED = "2026-11-28T03:20:02.000Z";
export const TOOLBOX = [
 {
  "repo": "yt-dlp/yt-dlp",
  "category": "Get YouTube data",
  "status": "built-in",
  "why": "Reads public channels, exact video stats, captions, comments and search with no sign-in. Frame & Signal installs and verifies it for you.",
  "stars": 211226,
  "forks": 18713,
  "updated": "2026-11-24T18:07:09Z",
  "license": "Unlicense"
 },
 {
  "repo": "yt-dlp/ejs",
  "category": "Get YouTube data",
  "status": "built-in",
  "why": "The JavaScript part YouTube now requires. yt-dlp runs it with Frame & Signal's own Node.",
  "stars": 487,
  "forks": 52,
  "updated": "2026-11-26T23:23:26Z",
  "license": "Unlicense"
 },
 {
  "repo": "jdepoix/youtube-transcript-api",
  "category": "Get YouTube data",
  "status": "optional",
  "why": "Python library for transcripts. Frame & Signal already gets transcripts through yt-dlp.",
  "stars": 8671,
  "forks": 869,
  "updated": "2026-11-09T18:39:21Z",
  "license": "MIT"
 },
 {
  "repo": "egbertbouman/youtube-comment-downloader",
  "category": "Get YouTube data",
  "status": "optional",
  "why": "Python script that downloads every comment without the API.",
  "stars": 1280,
  "forks": 265,
  "updated": "2026-10-15T08:49:15Z",
  "license": "MIT"
 },
 {
  "repo": "LuanRT/YouTube.js",
  "category": "Get YouTube data",
  "status": "optional",
  "why": "JavaScript client for YouTube's internal API: search suggestions, Shorts shelf, channel tabs.",
  "stars": 5445,
  "forks": 460,
  "updated": "2026-11-25T13:03:47Z",
  "license": "MIT"
 },
 {
  "repo": "JuanBindez/pytubefix",
  "category": "Get YouTube data",
  "status": "optional",
  "why": "Simple Python access to video details and captions.",
  "stars": 1658,
  "forks": 213,
  "updated": "2026-11-26T23:26:23Z",
  "license": "MIT"
 },
 {
  "repo": "TeamNewPipe/NewPipeExtractor",
  "category": "Get YouTube data",
  "status": "optional",
  "why": "The Java engine behind NewPipe for reading YouTube without Google services.",
  "stars": 2086,
  "forks": 634,
  "updated": "2026-11-23T09:40:27Z",
  "license": "GPL-3.0"
 },
 {
  "repo": "iv-org/invidious",
  "category": "Get YouTube data",
  "status": "optional",
  "why": "Self-hosted YouTube front end with its own public data API.",
  "stars": 26169,
  "forks": 2928,
  "updated": "2026-11-27T20:44:19Z",
  "license": "AGPL-3.0"
 },
 {
  "repo": "mattwright324/youtube-metadata",
  "category": "Get YouTube data",
  "status": "optional",
  "why": "Web tool that shows every public detail of a video, playlist or channel.",
  "stars": 518,
  "forks": 68,
  "updated": "2026-08-30T18:42:21Z",
  "license": "MIT"
 },
 {
  "repo": "mattwright324/youtube-comment-suite",
  "category": "Get YouTube data",
  "status": "optional",
  "why": "Desktop app to collect and search comments across whole channels.",
  "stars": 323,
  "forks": 55,
  "updated": "2026-08-30T18:30:23Z",
  "license": "MIT"
 },
 {
  "repo": "dermasmid/scrapetube",
  "category": "Get YouTube data",
  "status": "optional",
  "why": "Lists every video on a channel or playlist without an API key.",
  "stars": 530,
  "forks": 75,
  "updated": "2025-09-16T17:49:32Z",
  "license": "MIT"
 },
 {
  "repo": "googleapis/google-api-nodejs-client",
  "category": "Official Google",
  "status": "same-api",
  "why": "Google's official Node client. Frame & Signal calls the same YouTube Data and Analytics APIs directly.",
  "stars": 12295,
  "forks": 2047,
  "updated": "2026-11-18T17:13:27Z",
  "license": "Apache-2.0"
 },
 {
  "repo": "googleapis/google-api-python-client",
  "category": "Official Google",
  "status": "same-api",
  "why": "Google's official Python client for the YouTube Data and Analytics APIs.",
  "stars": 8984,
  "forks": 2594,
  "updated": "2026-11-24T07:45:27Z",
  "license": "Apache-2.0"
 },
 {
  "repo": "youtube/api-samples",
  "category": "Official Google",
  "status": "reference",
  "why": "Official working examples for the YouTube Data, Analytics and Reporting APIs.",
  "stars": 6027,
  "forks": 3041,
  "updated": "2026-11-18T15:29:10Z",
  "license": "NOASSERTION"
 },
 {
  "repo": "flack0x/trendspyg",
  "category": "Google Trends",
  "status": "same-method",
  "why": "Maintained Python library for Google Trends. Frame & Signal reads the same Trends data natively.",
  "stars": 70,
  "forks": 17,
  "updated": "2026-10-01T22:51:19Z",
  "license": "MIT"
 },
 {
  "repo": "yiromo/pytrends-modern",
  "category": "Google Trends",
  "status": "same-method",
  "why": "Maintained successor to the archived pytrends.",
  "stars": 81,
  "forks": 7,
  "updated": "2026-09-05T23:11:15Z",
  "license": "NOASSERTION"
 },
 {
  "repo": "PMassicotte/gtrendsR",
  "category": "Google Trends",
  "status": "optional",
  "why": "Google Trends for R, maintained since 2015.",
  "stars": 373,
  "forks": 109,
  "updated": "2026-08-11T12:21:51Z",
  "license": "NOASSERTION"
 },
 {
  "repo": "akvise/trends-checker",
  "category": "Google Trends",
  "status": "optional",
  "why": "Command-line Google Trends analysis with careful rate limiting.",
  "stars": 405,
  "forks": 36,
  "updated": "2026-04-08T11:09:17Z",
  "license": "MIT"
 },
 {
  "repo": "jmanek/google-news-trends-mcp",
  "category": "Google Trends",
  "status": "mcp",
  "why": "MCP server for Google News and Google Trends.",
  "stars": 89,
  "forks": 16,
  "updated": "2026-08-11T04:27:04Z",
  "license": "MIT"
 },
 {
  "repo": "DIYgod/RSSHub",
  "category": "Google Trends",
  "status": "optional",
  "why": "Turns YouTube channels, playlists and many trend sources into RSS feeds you can follow.",
  "stars": 47434,
  "forks": 10321,
  "updated": "2026-11-28T02:55:43Z",
  "license": "AGPL-3.0"
 },
 {
  "repo": "openai/whisper",
  "category": "Transcribe",
  "status": "optional",
  "why": "OpenAI's speech recognition model. The original.",
  "stars": 113594,
  "forks": 13758,
  "updated": "2026-08-31T17:19:19Z",
  "license": "MIT"
 },
 {
  "repo": "SYSTRAN/faster-whisper",
  "category": "Transcribe",
  "status": "optional",
  "why": "Whisper up to 4x faster with word timings. Good for captioning your renders.",
  "stars": 27074,
  "forks": 2310,
  "updated": "2026-11-25T18:03:50Z",
  "license": "MIT"
 },
 {
  "repo": "ggml-org/whisper.cpp",
  "category": "Transcribe",
  "status": "optional",
  "why": "Whisper in C++: fast on a normal PC, no Python needed.",
  "stars": 55591,
  "forks": 6363,
  "updated": "2026-11-26T10:14:53Z",
  "license": "MIT"
 },
 {
  "repo": "m-bain/whisperX",
  "category": "Transcribe",
  "status": "optional",
  "why": "Whisper with exact word-level timestamps and speaker labels.",
  "stars": 25957,
  "forks": 2639,
  "updated": "2026-11-21T12:32:21Z",
  "license": "BSD-2-Clause"
 },
 {
  "repo": "chidiwilliams/buzz",
  "category": "Transcribe",
  "status": "optional",
  "why": "Desktop app: transcribe and translate audio offline.",
  "stars": 23139,
  "forks": 1722,
  "updated": "2026-11-26T17:09:19Z",
  "license": "MIT"
 },
 {
  "repo": "Purfview/whisper-standalone-win",
  "category": "Transcribe",
  "status": "optional",
  "why": "Ready-to-run Whisper .exe files for Windows.",
  "stars": 3255,
  "forks": 171,
  "updated": "2025-11-07T19:21:55Z",
  "license": "NOASSERTION"
 },
 {
  "repo": "FFmpeg/FFmpeg",
  "category": "Edit and analyse",
  "status": "optional",
  "why": "The video toolkit behind almost everything: convert, cut, measure, extract frames.",
  "stars": 68293,
  "forks": 14769,
  "updated": "2026-11-28T01:59:06Z",
  "license": "NOASSERTION"
 },
 {
  "repo": "Breakthrough/PySceneDetect",
  "category": "Edit and analyse",
  "status": "optional",
  "why": "Finds every cut in a video. Use it on top Shorts to measure their pacing.",
  "stars": 5673,
  "forks": 602,
  "updated": "2026-11-25T01:29:38Z",
  "license": "BSD-3-Clause"
 },
 {
  "repo": "WyattBlue/auto-editor",
  "category": "Edit and analyse",
  "status": "optional",
  "why": "Cuts silence and dead air automatically.",
  "stars": 6191,
  "forks": 787,
  "updated": "2026-11-27T20:01:06Z",
  "license": "Unlicense"
 },
 {
  "repo": "zhouxiaoka/autoclip",
  "category": "Edit and analyse",
  "status": "optional",
  "why": "Local, free OpusClip alternative: turns long videos into Shorts. Also an MCP server.",
  "stars": 17647,
  "forks": 2496,
  "updated": "2026-11-27T16:59:46Z",
  "license": "MIT"
 },
 {
  "repo": "mutonby/openshorts",
  "category": "Edit and analyse",
  "status": "optional",
  "why": "Open-source clip generator: finds the best moments and reframes them to 9:16.",
  "stars": 9992,
  "forks": 2126,
  "updated": "2026-11-27T08:30:45Z",
  "license": "MIT"
 },
 {
  "repo": "Aseiel/VideoHighlighter",
  "category": "Edit and analyse",
  "status": "optional",
  "why": "Local AI video analyser: visual search and automatic highlights.",
  "stars": 514,
  "forks": 72,
  "updated": "2026-11-24T17:07:25Z",
  "license": "AGPL-3.0"
 },
 {
  "repo": "ajayyy/DeArrow",
  "category": "Titles and thumbnails",
  "status": "optional",
  "why": "Crowdsourced replacement titles and thumbnails. Its public data shows what viewers call misleading.",
  "stars": 2374,
  "forks": 86,
  "updated": "2026-11-26T04:33:51Z",
  "license": "GPL-3.0"
 },
 {
  "repo": "ajayyy/SponsorBlock",
  "category": "Titles and thumbnails",
  "status": "optional",
  "why": "Crowdsourced skip segments: shows which parts of videos viewers skip.",
  "stars": 14192,
  "forks": 490,
  "updated": "2026-11-07T14:58:38Z",
  "license": "GPL-3.0"
 },
 {
  "repo": "modelcontextprotocol/inspector",
  "category": "MCP",
  "status": "verified-with",
  "why": "The official MCP testing tool. Frame & Signal's server is checked with it.",
  "stars": 11377,
  "forks": 1590,
  "updated": "2026-11-27T09:36:58Z",
  "license": "NOASSERTION"
 },
 {
  "repo": "modelcontextprotocol/typescript-sdk",
  "category": "MCP",
  "status": "verified-with",
  "why": "The official MCP SDK. Frame & Signal's server is tested with its client.",
  "stars": 13833,
  "forks": 2443,
  "updated": "2026-11-27T11:15:16Z",
  "license": "NOASSERTION"
 },
 {
  "repo": "modelcontextprotocol/servers",
  "category": "MCP",
  "status": "reference",
  "why": "Official reference MCP servers (files, fetch, memory and more).",
  "stars": 92301,
  "forks": 12000,
  "updated": "2026-11-27T10:34:05Z",
  "license": "NOASSERTION"
 },
 {
  "repo": "eat-pray-ai/yutu",
  "category": "MCP",
  "status": "mcp",
  "why": "MCP server and CLI for the whole YouTube API, including uploads and playlists.",
  "stars": 739,
  "forks": 93,
  "updated": "2026-11-27T12:11:29Z",
  "license": "Apache-2.0"
 },
 {
  "repo": "kimtaeyoon83/mcp-server-youtube-transcript",
  "category": "MCP",
  "status": "mcp",
  "why": "MCP server that gives an assistant any video's transcript.",
  "stars": 610,
  "forks": 103,
  "updated": "2026-11-21T10:06:38Z",
  "license": "MIT"
 },
 {
  "repo": "anaisbetts/mcp-youtube",
  "category": "MCP",
  "status": "mcp",
  "why": "Small MCP server for YouTube subtitles, built on yt-dlp.",
  "stars": 555,
  "forks": 64,
  "updated": "2026-08-16T10:30:36Z",
  "license": "MIT"
 },
 {
  "repo": "kevinwatt/yt-dlp-mcp",
  "category": "MCP",
  "status": "mcp",
  "why": "Lets an assistant use yt-dlp: metadata, subtitles, downloads.",
  "stars": 317,
  "forks": 64,
  "updated": "2026-10-29T05:31:43Z",
  "license": "MIT"
 },
 {
  "repo": "jkawamoto/mcp-youtube-transcript",
  "category": "MCP",
  "status": "mcp",
  "why": "Python MCP server for YouTube transcripts.",
  "stars": 501,
  "forks": 77,
  "updated": "2026-11-14T06:08:55Z",
  "license": "MIT"
 },
 {
  "repo": "ZubeidHendricks/youtube-mcp-server",
  "category": "MCP",
  "status": "mcp",
  "why": "MCP server for the YouTube Data API: videos, channels, playlists.",
  "stars": 613,
  "forks": 150,
  "updated": "2026-08-08T22:55:53Z",
  "license": "MIT"
 },
 {
  "repo": "guimatheus92/mcp-video-analyzer",
  "category": "MCP",
  "status": "mcp",
  "why": "Turns any video into key frames, on-screen text and a transcript, so an assistant can see it.",
  "stars": 134,
  "forks": 34,
  "updated": "2026-11-23T19:16:17Z",
  "license": "MIT"
 },
 {
  "repo": "mvanhorn/last30days-skill",
  "category": "AI research",
  "status": "optional",
  "why": "Agent skill that researches a topic across Reddit, X, YouTube and more for the last 30 days.",
  "stars": 76416,
  "forks": 6797,
  "updated": "2026-11-27T06:30:50Z",
  "license": "MIT"
 },
 {
  "repo": "AgriciDaniel/claude-youtube",
  "category": "AI research",
  "status": "optional",
  "why": "Claude skill for channel audits, SEO, retention scripts and thumbnail briefs.",
  "stars": 891,
  "forks": 176,
  "updated": "2026-04-10T17:12:54Z",
  "license": "MIT"
 },
 {
  "repo": "TubeLabHQ/youtube-research-skills",
  "category": "AI research",
  "status": "optional",
  "why": "Outlier finding and niche research skills. Needs a TubeLab account.",
  "stars": 365,
  "forks": 57,
  "updated": "2026-11-21T03:52:37Z",
  "license": "MIT"
 },
 {
  "repo": "glanceapp/glance",
  "category": "Dashboards",
  "status": "optional",
  "why": "Self-hosted dashboard with YouTube, RSS and Reddit widgets.",
  "stars": 38403,
  "forks": 1536,
  "updated": "2026-11-07T15:59:44Z",
  "license": "AGPL-3.0"
 },
 {
  "repo": "jely2002/youtube-dl-gui",
  "category": "Dashboards",
  "status": "optional",
  "why": "Open Video Downloader: a clean app for saving videos to study frame by frame.",
  "stars": 9783,
  "forks": 704,
  "updated": "2026-10-31T23:39:26Z",
  "license": "AGPL-3.0"
 },
 {
  "repo": "oop7/YTSage",
  "category": "Dashboards",
  "status": "optional",
  "why": "Modern yt-dlp desktop app with a clean interface.",
  "stars": 4738,
  "forks": 340,
  "updated": "2026-11-25T07:03:18Z",
  "license": "MIT"
 }
];

// Where each project's job lives inside Frame & Signal: [status, what it is and how it is built in, where to find it].
// Nothing is left as an add-on to install by hand. Where a part is deliberately not built in, the card says so.
const NOW = {
  "yt-dlp/yt-dlp": ["built-in", "Reads public channels, exact video stats, captions, comments and search with no sign-in, and fetches videos to study. Frame & Signal installs and verifies it for you.", "Research · Video lab"],
  "yt-dlp/ejs": ["built-in", "The JavaScript part YouTube now requires. yt-dlp runs it with Frame & Signal's own Node.", "Used automatically"],
  "jdepoix/youtube-transcript-api": ["same-job", "Transcripts of any video. Built in: uploaded or automatic captions, and Whisper when a video has none.", "Research → Videos → open a video · MCP: get_public_transcript, transcribe_video"],
  "egbertbouman/youtube-comment-downloader": ["same-job", "Downloads a video's comments without the API. Built in.", "Research → Videos → open a video · MCP: get_public_comments"],
  "LuanRT/YouTube.js": ["same-job", "Search suggestions, the Shorts shelf and channel tabs from YouTube's own data. Built in.", "Research → Keyword ideas, Channels · MCP: keyword_ideas, list_channel_videos"],
  "JuanBindez/pytubefix": ["same-job", "Video details and captions. Built in.", "Research → Videos → open a video · MCP: get_public_video"],
  "TeamNewPipe/NewPipeExtractor": ["same-job", "Reads YouTube without Google services. Frame & Signal does the same: public data, no sign-in.", "Everything under Research"],
  "iv-org/invidious": ["same-job", "A private YouTube front end with its own data API. Frame & Signal is that for research: public data, no Google account, on your own PC.", "Research · the MCP tools"],
  "mattwright324/youtube-metadata": ["same-job", "Every public detail of a video, playlist or channel. Built in, with tags, hashtags, chapters and caption languages.", "Research → Videos → open a video · MCP: get_public_video"],
  "mattwright324/youtube-comment-suite": ["same-job", "Collects and searches comments across a whole channel. Built in.", "Research → Channels → Read comments · MCP: search_channel_comments"],
  "dermasmid/scrapetube": ["same-job", "Lists every video on a channel or playlist without an API key. Built in.", "Research → Channels → List every video · MCP: list_channel_videos"],
  "youtube/api-samples": ["same-api", "Official examples for the YouTube Data and Analytics APIs. Frame & Signal makes the same calls for your own channels.", "Channels · Revenue · Reports"],
  "PMassicotte/gtrendsR": ["same-method", "Google Trends for R. The same data is built in.", "Research → Google Trends · MCP: google_trends"],
  "akvise/trends-checker": ["same-method", "Google Trends analysis with careful rate limiting. Built in, with the same patient retrying.", "Research → Google Trends · MCP: google_trends, trending_now"],
  "jmanek/google-news-trends-mcp": ["in-mcp", "MCP server for Google News and Google Trends. Both are in Frame & Signal's own MCP tools.", "Research → Topic pulse · MCP: google_news, google_trends, trending_now"],
  "DIYgod/RSSHub": ["same-job", "Turns channels into feeds you can follow. Built in with YouTube's own channel feeds.", "Research → Following · MCP: latest_uploads"],
  "openai/whisper": ["same-job", "OpenAI's speech recognition model. Frame & Signal runs the same model (large-v3 turbo) on your PC.", "Video lab → Transcribe · MCP: transcribe_video"],
  "SYSTRAN/faster-whisper": ["same-job", "A faster Whisper with word timings. Built in: word-by-word times and ready caption files for your renders.", "Video lab → Transcribe · MCP: transcribe_video"],
  "ggml-org/whisper.cpp": ["built-in", "Whisper in C++: fast on a normal PC, no Python needed. Frame & Signal installs and verifies it for you.", "Video lab → Transcribe"],
  "m-bain/whisperX": ["same-job", "Whisper with exact word-level timestamps. Word times are built in. Telling speakers apart is not.", "Video lab → Transcribe · MCP: transcribe_video (words)"],
  "chidiwilliams/buzz": ["same-job", "Desktop app that transcribes audio offline. The Video lab does this on your PC, with nothing uploaded.", "Video lab → Transcribe"],
  "Purfview/whisper-standalone-win": ["same-job", "Ready-to-run Whisper for Windows. Built in: nothing to install by hand.", "Video lab → Transcribe"],
  "FFmpeg/FFmpeg": ["built-in", "The video toolkit behind almost everything: measure, cut, reframe, grab frames. Frame & Signal installs and verifies it for you.", "Video lab"],
  "Breakthrough/PySceneDetect": ["same-job", "Finds every cut in a video to measure its pacing. Built in: cuts, shot lengths and cuts in the first 3 seconds, for your Shorts or any top Short.", "Video lab → Measure pacing and sound · MCP: analyze_video"],
  "WyattBlue/auto-editor": ["same-job", "Cuts silence and dead air automatically. Built in.", "Video lab → Remove silence · MCP: remove_silence"],
  "zhouxiaoka/autoclip": ["same-job", "Turns long videos into Shorts. Built in: YouTube's most-replayed moments, then one click cuts each as a 9:16 clip.", "Research → open a video → Most replayed moments · MCP: video_moments, make_clip"],
  "mutonby/openshorts": ["same-job", "Finds the best moments and reframes them to 9:16. Built in: fill the frame, or keep the whole picture over a blurred background.", "Video lab → Cut a clip · MCP: make_clip"],
  "Aseiel/VideoHighlighter": ["same-job", "Local video analyser with highlights. Built in: frames, transcript and best moments, which an assistant can look through for you.", "Video lab → Show frames · MCP: get_video_frames"],
  "ajayyy/DeArrow": ["same-method", "Clearer video titles written by viewers. The same data is shown for every video you open.", "Research → Videos → open a video · MCP: get_public_video"],
  "ajayyy/SponsorBlock": ["same-method", "Sponsor, intro and filler segments marked by viewers. The same data is shown for every video you open.", "Research → Videos → open a video · MCP: get_public_video"],
  "modelcontextprotocol/servers": ["reference", "The official reference MCP servers. Frame & Signal's own server follows the same design.", "Settings → Assistants"],
  "eat-pray-ai/yutu": ["in-mcp", "MCP server for the whole YouTube API. Reading your channels is built in. Uploading and editing are left out on purpose: an assistant here can never change your channel.", "MCP: list_channels, find_videos, get_channel_summary, get_revenue"],
  "kimtaeyoon83/mcp-server-youtube-transcript": ["in-mcp", "Gives an assistant any video's transcript. In Frame & Signal's own MCP tools.", "MCP: get_public_transcript"],
  "anaisbetts/mcp-youtube": ["in-mcp", "YouTube subtitles for an assistant, built on yt-dlp. In Frame & Signal's own MCP tools.", "MCP: get_public_transcript"],
  "kevinwatt/yt-dlp-mcp": ["in-mcp", "Lets an assistant use yt-dlp: details, subtitles, downloads. In Frame & Signal's own MCP tools.", "MCP: get_public_video, get_public_transcript, save_video"],
  "jkawamoto/mcp-youtube-transcript": ["in-mcp", "YouTube transcripts for an assistant. In Frame & Signal's own MCP tools.", "MCP: get_public_transcript"],
  "ZubeidHendricks/youtube-mcp-server": ["in-mcp", "Videos, channels and playlists for an assistant. In Frame & Signal's own MCP tools, with no API key.", "MCP: search_youtube, scan_public_channel, list_channel_videos, get_public_video"],
  "guimatheus92/mcp-video-analyzer": ["in-mcp", "Turns a video into key frames and a transcript so an assistant can see it. In Frame & Signal's own MCP tools.", "MCP: get_video_frames, transcribe_video, analyze_video"],
  "mvanhorn/last30days-skill": ["same-job", "Researches a topic across the last 30 days. Built in: YouTube, Google News, Hacker News and rising searches. Reddit is read when it answers (it often refuses programs that are not signed in). X is not included: it has no free public search.", "Research → Topic pulse · MCP: topic_pulse"],
  "AgriciDaniel/claude-youtube": ["same-job", "Channel audits, topic research and Shorts plans as an assistant skill. Built in as ready-made requests your assistant offers.", "MCP prompts: Audit a channel · Research a topic · Cut Shorts from a long video"],
  "TubeLabHQ/youtube-research-skills": ["same-job", "Outlier finding and niche research. Built in without an account: every scanned channel gets an outlier score per video.", "Research → Channels → Scan · MCP: scan_public_channel"],
  "glanceapp/glance": ["same-job", "A dashboard with YouTube and feed widgets. Overview and Following do this for your channels and the ones you watch.", "Overview · Research → Following"],
  "jely2002/youtube-dl-gui": ["same-job", "Saves videos to study frame by frame. Built in.", "Video lab → Save a copy · MCP: save_video"],
  "oop7/YTSage": ["same-job", "A clean yt-dlp desktop app. Saving a video to study is built in.", "Video lab → Save a copy · MCP: save_video"],
};
// These map straight onto built-in pages; they only need the line that says where.
const WHERE = {
  "googleapis/google-api-nodejs-client": "Channels · Revenue · Reports",
  "googleapis/google-api-python-client": "Channels · Revenue · Reports",
  "flack0x/trendspyg": "Research → Google Trends · MCP: google_trends",
  "yiromo/pytrends-modern": "Research → Google Trends · MCP: google_trends",
  "modelcontextprotocol/inspector": "Settings → Assistants",
  "modelcontextprotocol/typescript-sdk": "Settings → Assistants",
};
for (const item of TOOLBOX) {
  const now = NOW[item.repo];
  if (now) [item.status, item.why, item.use] = now;
  else if (WHERE[item.repo]) item.use = WHERE[item.repo];
}

/** A Toolbox saved by an earlier version keeps its GitHub numbers but shows today's labels. */
export const currentLabels = (items) => items.map((item) => {
  const now = TOOLBOX.find((t) => t.repo === item.repo);
  return now ? { ...item, status: now.status, why: now.why, use: now.use } : item;
});

export const STATUS_LABELS = {
  "built-in": "Built into Frame & Signal",
  "same-job": "Same job built in",
  "same-method": "Same data built in",
  "same-api": "Same API built in",
  "in-mcp": "In Frame & Signal's MCP",
  "verified-with": "Used to verify Frame & Signal",
  "reference": "Reference design followed",
};

/** Live stars, forks and last update for every repo, straight from the GitHub API (no sign-in, 60 requests an hour). */
export async function refreshToolbox(transport = fetch) {
  const out = [];
  let limited = false;
  for (let i = 0; i < TOOLBOX.length; i += 10) {
    const batch = await Promise.all(TOOLBOX.slice(i, i + 10).map(async (item) => {
      if (limited) return item;
      try {
        const res = await transport("https://api.github.com/repos/" + item.repo, { headers: { Accept: "application/vnd.github+json", "User-Agent": "Frame-and-Signal" }, signal: AbortSignal.timeout(15000) });
        if (res.status === 403 || res.status === 429) { limited = true; return item; }
        if (!res.ok) return { ...item, missing: res.status === 404 };
        const d = await res.json();
        return { ...item, stars: d.stargazers_count, forks: d.forks_count, updated: d.pushed_at, archived: Boolean(d.archived), license: d.license?.spdx_id || item.license, live: true };
      } catch { return item; }
    }));
    out.push(...batch);
  }
  if (!out.some((item) => item.live)) throw new AppError(limited ? "GitHub limits how often the Toolbox can refresh without a sign-in. Try again in an hour." : "Could not reach GitHub. Check your internet connection.", limited ? 429 : 503);
  return { items: out, checked: new Date().toISOString(), partial: out.some((item) => !item.live) };
}
