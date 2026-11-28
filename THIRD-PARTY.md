# Third-party work

## Shipped in this repository

| What | Where | Licence |
|---|---|---|
| [three.js](https://threejs.org) r187, with its OrbitControls, GLTFLoader, HDRLoader, RoomEnvironment and utils add-ons | `prompt-studio/app/vendor/three` | MIT (`prompt-studio/licenses/three.js-MIT.txt`) |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) decoder | `prompt-studio/app/vendor/three/addons/libs` | MIT |
| [Lucide](https://lucide.dev) icons | `prompt-studio/app/icons.json` | ISC (`prompt-studio/licenses/lucide-icons-ISC.txt`) |
| [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) font | `prompt-studio/app/fonts` | SIL Open Font License 1.1 (`prompt-studio/licenses/schibsted-grotesk-OFL.txt`) |
| The 3D figure, its skin, hair, eye, brow and lash textures | `prompt-studio/app/fig` | Built from [MakeHuman](http://www.makehumancommunity.org) base mesh, targets and system assets, which are CC0 |
| [Roboto](https://github.com/googlefonts/roboto) font | `frame-and-signal/app/public/assets` | Apache 2.0 (`frame-and-signal/Roboto-License.txt`) |

`Studio Launcher.exe` is built from `launcher/` and links these Rust crates statically:
[egui / eframe](https://github.com/emilk/egui) (MIT or Apache 2.0, including its default fonts
Ubuntu Light under the Ubuntu Font Licence, Hack under MIT, Noto Emoji under the SIL Open Font
License and emoji-icon-font under MIT),
[uiautomation](https://github.com/leexgone/uiautomation-rs) (Apache 2.0),
[windows-sys](https://github.com/microsoft/windows-rs) (MIT or Apache 2.0), and their
dependencies as listed in `launcher/Cargo.lock`.

## Downloaded on your PC, not shipped here

Setup and the tools fetch these from their publishers. Each keeps its own licence.

| What | Publisher | Licence |
|---|---|---|
| [Node.js](https://nodejs.org) | OpenJS Foundation | MIT |
| [uv](https://github.com/astral-sh/uv) | Astral | MIT or Apache 2.0 |
| [Python](https://www.python.org) | Python Software Foundation | PSF |
| [ComfyUI](https://github.com/Comfy-Org/ComfyUI) | Comfy Org | GPL 3.0 |
| [PyTorch](https://pytorch.org) and ComfyUI's other Python packages | their authors | BSD 3-Clause and others |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | yt-dlp contributors | Unlicense |
| [FFmpeg](https://ffmpeg.org), Windows build by [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) | FFmpeg contributors | GPL 3.0 |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | ggml.org | MIT |
| Whisper large-v3 turbo model | OpenAI | MIT |

## Data sources Frame & Signal reads

YouTube Data and Analytics APIs (with your own sign-in), public YouTube pages through yt-dlp,
Google Trends, Google News, YouTube's channel feeds, Hacker News (Algolia API), Reddit, and
[SponsorBlock / DeArrow](https://sponsor.ajay.app) (community data, CC BY-NC-SA 4.0).

The Toolbox page lists 50 open-source YouTube projects for reference. None of their code is
included here.
