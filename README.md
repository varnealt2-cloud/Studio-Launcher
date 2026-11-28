# Studio Launcher

One small window that starts, opens and stops three local tools, so you don't have to keep
three terminals and three bookmarks around:

- **ComfyUI** for pictures and video on your own graphics card
- **Prompt Studio** for writing the prompts
- **Frame & Signal** for the YouTube side: your channels, revenue, research and a video lab

It also gives Claude and ChatGPT one connection to all three, if you want that.

![The launcher window](docs/launcher.png)

Windows 10 and 11 only. Everything runs on your PC.

## Install

1. Click **Code → Download ZIP** at the top of this page (or grab it from Releases) and unzip it
   somewhere you can write to. `Documents` is fine. `Program Files` is not.
2. Double-click **Setup.cmd**.
3. Answer its two questions (below). When it says Done, there is a **Studio Launcher** icon on
   your desktop.

Windows will probably warn you the first time, because none of this is signed with a paid
certificate. On the blue "Windows protected your PC" box, click **More info**, then **Run anyway**.
If you'd rather not trust a download, the launcher's source is in `launcher/` and builds with one
command (see the bottom of this page).

### What Setup asks

**ComfyUI.** Three choices:

- *Install it for me.* Downloads ComfyUI and everything it needs into this folder. Roughly 3 GB
  to download and 4.5 GB on disk, a few minutes on a fast connection. It picks the right PyTorch
  for your card by itself.
- *I already have ComfyUI.* Paste the folder that has `main.py` in it. Nothing gets copied or
  changed; the launcher just starts yours. A normal install (`venv` or `.venv`) works. The
  official portable build should too, but I've only tested the first kind.
- *Skip.* The other two tools work without it. Run Setup again when you want it.

**Claude and ChatGPT.** Yes adds one entry called `studio` to Claude Desktop, Claude Code and
ChatGPT, whichever of them you have. It saves a copy of each settings file first. No is fine too.

Setup is safe to run again. It skips whatever is already done, so if a download dies halfway,
just start it again.

### What gets downloaded

Nothing is bundled that I didn't have to bundle. Setup fetches the rest from where it's published:

| What | From | Checked |
|---|---|---|
| Node.js 24 | nodejs.org | SHA-256 |
| uv (installs Python) | github.com/astral-sh/uv | SHA-256 |
| Python 3.12 | through uv | by uv |
| ComfyUI 0.46.0 | github.com/Comfy-Org/ComfyUI | HTTPS only |
| PyTorch and friends | PyPI / pytorch.org, through uv | by uv |

Frame & Signal later downloads yt-dlp, FFmpeg and Whisper the first time you use a feature that
needs them, each checked against its published SHA-256.

## Using it

Start a tool, and it opens in your browser when it's ready. **Open** brings its tab back.
**Stop** stops it. Closing the launcher stops everything it started, so nothing is left running
in the background eating VRAM.

**Log** next to a tool shows what it printed, which is the first place to look when something
won't start.

### ComfyUI

A fresh install has no models. Put a checkpoint in `comfyui\models\checkpoints` (or use
ComfyUI's own model manager) before you queue anything.

No NVIDIA card? Setup notices and ComfyUI runs on the processor. It works, slowly.

To switch to a different ComfyUI later, run Setup again, or put its folder path on one line in
`%LOCALAPPDATA%\StudioLauncher\comfyui-path.txt`. Delete that file to go back to the built-in one.

### Prompt Studio

Pick a body, clothes, place, light and camera, and it writes the prompt in the style Krea 2,
Z-Image or MOSS like. There's a 3D figure that follows your choices, saved characters, a history,
and a 3D-model mode for image-to-3D prompts. It can also ask an AI model to polish the pose and
setting if you give it an API key (Anthropic, OpenRouter, Gemini, OpenAI or xAI). Keys stay in a
file on your PC.

It can write prompts for adult pictures. It is for adults, about adults: every person it
describes is 18 or older, and it strips words that say otherwise.

### Frame & Signal

Too much to fit here; see [frame-and-signal/README.md](frame-and-signal/README.md). Research and
the video lab work straight away. Your own analytics and revenue need a one-time Google sign-in.
Your assistant can set that up for you in its browser, or the app walks you through it.

## Claude and ChatGPT

If you said yes in Setup, restart the assistant and it has a `studio` server with these tools:

| Tools | What they do |
|---|---|
| `studio_status`, `studio_start`, `studio_stop` | See what's running; start or stop a tool (the launcher window has to be open for start and stop) |
| `comfy_*` | Status, installed models, node info, recent runs, run a workflow, look at the result, cancel |
| `prompt_studio_*` | Read your recent prompts, saved characters and spend. Read-only, and never your keys |
| `youtube_setup`, `youtube_connect` | Set up the Google sign-in for your channels and connect them (the assistant needs a browser for the Google Cloud part) |
| everything else | Frame & Signal: channels, revenue, public YouTube research, Google Trends, the video lab |

All tools are always listed. If the program behind one isn't running, it says so instead of
failing weirdly.

What an assistant may read from Frame & Signal is set in Frame & Signal itself, under
Settings → Assistants. Revenue is off until you turn it on.

## Where your stuff lives

This folder holds the programs. Your own data is kept per Windows user, outside it:

| Folder | What |
|---|---|
| `%LOCALAPPDATA%\Frame and Signal` | Channels, sign-ins (encrypted by Windows for your account), downloaded research tools |
| `%LOCALAPPDATA%\PromptStudio` | Prompts, characters, API keys |
| `%LOCALAPPDATA%\StudioLauncher` | Logs and the optional ComfyUI path |
| `Videos\Frame and Signal` | Clips and captions the video lab makes |

Nothing is sent anywhere except the requests you'd expect: YouTube and Google when you research,
Google when you sign in, and an AI provider if you gave Prompt Studio a key.

## Moving, updating, removing

- **Moving the folder:** run Setup again afterwards. ComfyUI's Python remembers where it was
  installed and needs redoing; Setup does that.
- **Updating:** download the new ZIP, unzip it over the old folder, run Setup.
- **Removing:** run **Uninstall.cmd**, then delete the folder. It takes away the shortcuts and the
  `studio` entry. Your data in the folders above stays until you delete it yourself.

## When something doesn't work

- **A card says "Run Setup.cmd once".** Do that. It means Node.js or ComfyUI isn't there yet.
- **ComfyUI stops right after starting.** Click **Log**. Nine times out of ten it's a custom node
  that wants a package, or not enough VRAM for the model.
- **"Port already in use".** Something else is on 8188 (ComfyUI) or 8189 (Prompt Studio),
  usually a copy you started by hand. Close it.
- **Setup fails in the long ComfyUI step.** Check free disk space, then run it again. If the
  folder sits very deep (a long path), move it closer to the drive root, like `C:\StudioLauncher`.
- **The assistant doesn't show the tools.** Restart it fully (quit from the tray, not just the
  window). Then ask it to call `studio_status`.

## Building the launcher yourself

The window is one Rust file. With [Rust](https://rustup.rs) installed:

```
cd launcher
cargo build --release
copy target\release\studio-launcher.exe "..\Studio Launcher.exe"
```

The rest (Prompt Studio, Frame & Signal, the MCP server) is plain JavaScript with no build step
and no npm packages. Frame & Signal has tests: `node --test frame-and-signal/tests/app.test.mjs
frame-and-signal/tests/lab.test.mjs`.

## Credits

Built on a lot of other people's work. The list, with licences, is in
[THIRD-PARTY.md](THIRD-PARTY.md).
