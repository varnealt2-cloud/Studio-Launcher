# Frame & Signal

A local app for YouTube creators. It runs on your own PC, opens in your browser, and keeps your
sign-ins on your machine.

## What it does

| Page | What you get |
|---|---|
| Channels | All your channels side by side, with a revenue comparison |
| Overview | One channel's views, watch time, subscribers and traffic |
| Revenue | Estimated revenue, RPM, CPM, ad and Premium revenue, daily chart, top earning videos, CSV export |
| Videos | Every upload; open one to review it |
| Hook review | Line up your render, captions, story beats and retention |
| Research | Any public channel or video without signing in: exact stats, outliers, transcripts, comments, Google Trends, keyword ideas, a 30-day topic pulse, new uploads of channels you follow |
| Video lab | Measure cuts, pacing, silence and loudness; transcribe; grab frames; remove silence; cut clips and reframe to 9:16 |
| Reports | Per-video reports and evidence exports (JSON, Markdown, CSV) |
| Toolbox | 50 maintained open-source YouTube projects, and where each one's job lives in this app |

Research and the Video lab need no account. Your own analytics and revenue need a one-time Google
sign-in (below).

The first time a feature needs them, the app downloads yt-dlp, FFmpeg and Whisper from their
official releases and checks each against its published SHA-256. Nothing you measure is uploaded.
Finished clips and captions go to `Videos\Frame and Signal`.

## Connect your YouTube channels

Google only lets an app read your private numbers through a sign-in you set up yourself, in your
own free Google Cloud project. There's no way to make that key except on Google's website, so
there are two ways to get it done.

**Let your assistant do it.** If Claude or ChatGPT is connected through Studio Launcher and has a
browser, send it: *Set up my YouTube channels in Frame & Signal.* It reads the steps from the
`youtube_setup` tool and does the clicking. You sign in to Google yourself (it never types your
password), click **Save** if a save box pops up, and say yes to the permissions at the end.

**Or do it yourself** (about five minutes). The Channels page has a button for every step:

1. Create a project at <https://console.cloud.google.com/projectcreate>. Name it "Frame and Signal".
2. Turn on both YouTube APIs at
   <https://console.cloud.google.com/flows/enableapi?apiid=youtube.googleapis.com,youtubeanalytics.googleapis.com>
   (**Next**, then **Enable**).
3. Open <https://console.cloud.google.com/auth/overview> and click **Get started**. App name
   "Frame and Signal", audience **External**, your own email in both boxes.
4. On <https://console.cloud.google.com/auth/branding> add a home page and a privacy link (this
   repo and its [PRIVACY.md](../PRIVACY.md) are fine) plus the domain `github.com`, and save. Then on
   <https://console.cloud.google.com/auth/audience> click **Publish app**. Google won't publish
   without those links, and if you leave the app in Testing it signs you out every 7 days.
5. On <https://console.cloud.google.com/auth/clients/create> pick **Desktop app**, **Create**, then
   **Download JSON** into your Downloads folder. You don't have to do anything with the file:
   Frame & Signal finds it within a few seconds, stores it encrypted and deletes the plain copy.
6. Click **Sign in with Google** on the Channels page. Google warns that it has not verified the
   app; that's expected, because the app is your own. Click **Advanced**, then
   **Go to Frame and Signal**, and tick every box (the revenue box is what shows income).

The sign-in has to finish on the PC that runs the app: Google sends the answer back to that PC only.
For a second channel on another Google account, click **Add channel** and pick that account.

Revenue is only available for channels in the YouTube Partner Program, and only to the channel's
owner. Nobody can see another channel's revenue; YouTube does not share it.

## Assistants

Settings → Assistants decides what Claude or ChatGPT may read: which channels, and whether that
includes analytics, revenue, comments, public research and the Video lab. Revenue is off until you
tick it. Assistants can never change your channel; uploading is deliberately not part of this app.

When you run it through Studio Launcher the tools arrive through the launcher's single `studio`
connection, and the page says so.

## Where things are kept

`%LOCALAPPDATA%\Frame and Signal\data` holds your workspace. Sign-ins and keys are encrypted with
Windows' own protection for your user account (DPAPI), so the file is useless on another PC or
under another Windows user. `...\runtime` holds the downloaded tools.

## For developers

No build step and no npm packages: plain Node (ES modules) and a static front end.

```
app/server.mjs        local HTTP server on 127.0.0.1 (random port, launch secret + cookie), routes
app/youtube.mjs       Google OAuth (Desktop app, PKCE), YouTube Data and Analytics APIs
app/storage.mjs       workspace.json and the DPAPI-encrypted credentials
app/public-tools.mjs  yt-dlp (pinned, verified), channel scans, transcripts, comments, Trends
app/public-extra.mjs  video details, whole-channel lists, feeds, Google News, topic pulse
app/media-tools.mjs   FFmpeg and whisper.cpp (pinned, verified): the Video lab engine
app/lab.mjs           Video lab routes and assistant tools
app/mcp-tools.mjs     the tool list assistants see
app/mcp-bridge.mjs    a stand-alone STDIO MCP server for this app alone
app/public/           the interface
tests/                end-to-end tests against a fake Google and stand-in programs
```

```
node --test tests/app.test.mjs tests/lab.test.mjs   # no network, throwaway data
node tests/dev-fake.mjs                             # prints a link to a session with two fake channels
node app/server.mjs                                 # run it on its own, without the launcher
```
