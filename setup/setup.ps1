# Studio Launcher setup. Run it through Setup.cmd (double-click), or from PowerShell:
#
#   setup.ps1                          asks two questions
#   setup.ps1 -ComfyUI install         install ComfyUI without asking
#   setup.ps1 -ComfyUI skip            leave ComfyUI out for now
#   setup.ps1 -ComfyUI "D:\ComfyUI"    use a ComfyUI you already have (the folder with main.py)
#   setup.ps1 -Assistants yes|no       connect Claude / ChatGPT without asking
#   setup.ps1 -NoShortcut -NoStart     for unattended runs
#
# Everything is downloaded from the publisher's own site over HTTPS. Node.js and uv are also checked
# against the SHA-256 their publishers list for that exact version. Safe to run again at any time:
# finished steps are skipped.
param(
    [string]$ComfyUI = "ask",
    [string]$Assistants = "ask",
    [switch]$NoShortcut,
    [switch]$NoStart
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
trap {
    Write-Host ""
    Write-Host ("Setup stopped: " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
$Root = Split-Path -Parent $PSScriptRoot

# ---- pinned downloads -------------------------------------------------------------------------
$NodeVersion = "v24.22.3"
$NodeSha = @{
    x64   = "86fc4785327db5f5c7558dc6156c543b433c313e813a222e088086222ab4afa6"
    arm64 = "172e320db179ce416fc012b96b9917dacfb442beb081de57c4deaed7b5a24644"
}
$UvVersion = "0.13.10"
$UvFile = @{
    x64   = @("uv-x86_64-pc-windows-msvc.zip", "297b3881fe1adfb922becc2c1613202abb41dc83ea5ff43d472aa087ca1f8683")
    arm64 = @("uv-aarch64-pc-windows-msvc.zip", "f223bcd3fa010174ffeeb885cc1d5334bb81388640c65baa5b8b42b47017337e")
}
$ComfyVersion = "v0.46.0"
$PythonVersion = "3.12"
# ------------------------------------------------------------------------------------------------

$Arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64" -or $env:PROCESSOR_ARCHITEW6432 -eq "ARM64") { "arm64" } else { "x64" }
$Curl = Join-Path $env:SystemRoot "System32\curl.exe"
$Tar = Join-Path $env:SystemRoot "System32\tar.exe"
$Node = Join-Path $Root "runtime\node\node.exe"
$Uv = Join-Path $Root "runtime\uv\uv.exe"
$Comfy = Join-Path $Root "comfyui"
$Settings = Join-Path $env:LOCALAPPDATA "StudioLauncher"

function Say([string]$Text, [string]$Color = "Gray") { Write-Host $Text -ForegroundColor $Color }
function Step([string]$Text) { Write-Host ""; Write-Host $Text -ForegroundColor Cyan }
function Fail([string]$Text) { throw $Text }

function Get-Verified([string]$Url, [string]$Dest, [string]$Sha, [string]$Label) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Dest) | Out-Null
    $part = "$Dest.part"
    Say "  Downloading $Label ..."
    & $Curl --fail --location --proto "=https" --proto-redir "=https" --retry 3 --connect-timeout 30 --progress-bar --output $part $Url
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $part)) {
        Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
        Fail "Could not download $Label. Check your internet connection and run Setup again."
    }
    if ($Sha) {
        $got = (Get-FileHash -LiteralPath $part -Algorithm SHA256).Hash.ToLower()
        if ($got -ne $Sha) {
            Remove-Item -LiteralPath $part -Force
            Fail "The downloaded $Label did not match its published SHA-256 checksum, so it was not used. Run Setup again."
        }
    }
    Move-Item -LiteralPath $part -Destination $Dest -Force
}

function Test-Runs([string]$Exe, [string[]]$Arguments) {
    if (-not (Test-Path -LiteralPath $Exe)) { return $false }
    try { & $Exe @Arguments *> $null; return ($LASTEXITCODE -eq 0) } catch { return $false }
}

# ---- 0. this PC --------------------------------------------------------------------------------
Say ""
Say "Studio Launcher setup" "White"
Say "Folder: $Root"

if ([Environment]::OSVersion.Version.Build -lt 17763) { Fail "Studio Launcher needs Windows 10 (version 1809 or newer) or Windows 11." }
if (-not [Environment]::Is64BitOperatingSystem) { Fail "Studio Launcher needs 64-bit Windows." }
if (-not (Test-Path -LiteralPath $Curl) -or -not (Test-Path -LiteralPath $Tar)) { Fail "Windows' own curl.exe and tar.exe were not found. Install the latest Windows updates and run Setup again." }
try {
    $probe = Join-Path $Root "runtime\.write-test"
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $probe) | Out-Null
    Set-Content -LiteralPath $probe -Value "ok"
    Remove-Item -LiteralPath $probe -Force
} catch {
    Fail "This folder cannot be written to. Move the Studio Launcher folder somewhere like Documents (not Program Files) and run Setup again."
}

# ---- 1. Node.js --------------------------------------------------------------------------------
Step "1 of 4  Node.js (runs Frame & Signal, Prompt Studio and the assistant connection)"
if (Test-Runs $Node @("--version")) {
    Say "  Already here."
} else {
    Get-Verified "https://nodejs.org/dist/$NodeVersion/win-$Arch/node.exe" $Node $NodeSha[$Arch] "Node.js $NodeVersion (about 90 MB)"
    if (-not (Test-Runs $Node @("--version"))) { Fail "Node.js was downloaded but would not start." }
    Say "  Ready."
}

# ---- 2. ComfyUI --------------------------------------------------------------------------------
Step "2 of 4  ComfyUI"

function Test-ComfyReady([string]$Folder) {
    if (-not (Test-Path -LiteralPath (Join-Path $Folder "main.py"))) { return $false }
    $own = @((Join-Path $Folder ".venv\Scripts\python.exe"), (Join-Path $Folder "venv\Scripts\python.exe"), (Join-Path (Split-Path -Parent $Folder) "python_embeded\python.exe"))
    foreach ($python in $own) { if (Test-Runs $python @("-c", "import torch")) { return $true } }
    return $false
}

function Install-Comfy {
    $free = [math]::Floor((Get-PSDrive -Name $Root.Substring(0, 1)).Free / 1GB)
    if ($free -lt 15) { Fail "ComfyUI needs about 15 GB of free space on drive $($Root.Substring(0, 1)): (there are $free GB). Free some space, or move this folder to a bigger drive, and run Setup again." }
    if ($Root.Length -gt 90) { Say "  Note: this folder's path is long. If the install fails, move the folder closer to the drive root (for example C:\StudioLauncher) and run Setup again." "Yellow" }

    if (-not (Test-Runs $Uv @("--version"))) {
        $zip = Join-Path $Root "runtime\uv\uv.zip"
        Get-Verified "https://github.com/astral-sh/uv/releases/download/$UvVersion/$($UvFile[$Arch][0])" $zip $UvFile[$Arch][1] "uv $UvVersion (Python installer, 16 MB)"
        & $Tar -xf $zip -C (Split-Path -Parent $zip)
        Remove-Item -LiteralPath $zip -Force
        if (-not (Test-Runs $Uv @("--version"))) { Fail "uv was downloaded but would not start." }
    }

    if (-not (Test-Path -LiteralPath (Join-Path $Comfy "main.py"))) {
        $zip = Join-Path $Root "runtime\comfyui.zip"
        $unpacked = Join-Path $Root "runtime\comfyui-unpacked"
        Get-Verified "https://github.com/Comfy-Org/ComfyUI/archive/refs/tags/$ComfyVersion.zip" $zip "" "ComfyUI $ComfyVersion"
        if (Test-Path -LiteralPath $unpacked) { Remove-Item -LiteralPath $unpacked -Recurse -Force }
        New-Item -ItemType Directory -Force -Path $unpacked | Out-Null
        & $Tar -xf $zip -C $unpacked
        $inner = Get-ChildItem -LiteralPath $unpacked -Directory | Select-Object -First 1
        if (-not $inner -or -not (Test-Path -LiteralPath (Join-Path $inner.FullName "main.py"))) { Fail "The ComfyUI download could not be unpacked." }
        if (Test-Path -LiteralPath $Comfy) { Remove-Item -LiteralPath $Comfy -Recurse -Force }
        Move-Item -LiteralPath $inner.FullName -Destination $Comfy
        Remove-Item -LiteralPath $unpacked -Recurse -Force
        Remove-Item -LiteralPath $zip -Force
    }

    # Python itself stays inside this folder too.
    $env:UV_PYTHON_INSTALL_DIR = Join-Path $Root "runtime\python"
    $python = Join-Path $Comfy ".venv\Scripts\python.exe"
    if (-not (Test-Runs $python @("--version"))) {
        Say "  Setting up Python $PythonVersion ..."
        & $Uv venv (Join-Path $Comfy ".venv") --python $PythonVersion --clear --quiet
        if ($LASTEXITCODE -ne 0) { Fail "Python could not be set up. Run Setup again; if it keeps failing, move this folder to a shorter path." }
    }
    Say "  Installing what ComfyUI needs. This is the long part (several GB). Leave this window open."
    & $Uv pip install --python $python --requirement (Join-Path $Comfy "requirements.txt") --torch-backend auto
    if ($LASTEXITCODE -ne 0) { Fail "ComfyUI's packages could not be installed. Check your internet connection and free disk space, then run Setup again (it continues where it stopped)." }

    $gpu = (& $python -c "import torch; print('yes' if torch.cuda.is_available() else 'no')" 2>$null | Select-Object -Last 1)
    $note = Join-Path $Comfy "studio-cpu.txt"
    if ($gpu -eq "yes") {
        Remove-Item -LiteralPath $note -Force -ErrorAction SilentlyContinue
        Say "  Ready. It will use your NVIDIA graphics card."
    } else {
        Set-Content -LiteralPath $note -Value "No NVIDIA graphics card was found when Setup ran, so ComfyUI starts with --cpu. Delete this file after adding one and running Setup again."
        Say "  Ready, but no NVIDIA graphics card was found: ComfyUI will run on the processor, which is slow." "Yellow"
    }
    Say "  ComfyUI comes without models. Put a checkpoint into comfyui\models\checkpoints before you generate."
}

$pathNote = Join-Path $Settings "comfyui-path.txt"
$named = if (Test-Path -LiteralPath $pathNote) { (Get-Content -LiteralPath $pathNote -TotalCount 1).Trim().Trim('"') } else { "" }
$choice = $ComfyUI
if ($choice -eq "ask") {
    if ($named -and (Test-Path -LiteralPath (Join-Path $named "main.py"))) {
        Say "  Using your own ComfyUI at $named"
        $choice = "keep"
    } elseif (Test-ComfyReady $Comfy) {
        Say "  Already installed."
        $choice = "keep"
    } else {
        Say "  ComfyUI makes pictures and video on your graphics card."
        Say "    1  Install it for me           (downloads several GB, 5 to 20 minutes)"
        Say "    2  I already have ComfyUI      (you tell me where it is)"
        Say "    3  Skip it for now             (run Setup again whenever you want it)"
        do { $answer = (Read-Host "  Type 1, 2 or 3 and press Enter").Trim() } until ($answer -in @("1", "2", "3"))
        $choice = @{ "1" = "install"; "2" = "existing"; "3" = "skip" }[$answer]
        if ($choice -eq "existing") {
            Say "  Paste the folder that contains ComfyUI's main.py (tip: Shift + right-click the folder, Copy as path)."
            $choice = (Read-Host "  Folder").Trim().Trim('"')
        }
    }
}
if ($choice -eq "install") {
    Remove-Item -LiteralPath $pathNote -Force -ErrorAction SilentlyContinue
    Install-Comfy
} elseif ($choice -eq "skip") {
    Say "  Skipped. The ComfyUI card in the launcher will say it is not set up yet."
} elseif ($choice -ne "keep") {
    $folder = $choice
    if (-not (Test-Path -LiteralPath (Join-Path $folder "main.py"))) {
        # the official portable build has ComfyUI one level down
        $inner = Join-Path $folder "ComfyUI"
        if (Test-Path -LiteralPath (Join-Path $inner "main.py")) { $folder = $inner } else { Fail "There is no main.py in $folder. Run Setup again and give the folder that contains ComfyUI's main.py." }
    }
    New-Item -ItemType Directory -Force -Path $Settings | Out-Null
    [IO.File]::WriteAllText($pathNote, $folder, (New-Object Text.UTF8Encoding $false))
    if (Test-ComfyReady $folder) { Say "  Using your ComfyUI at $folder" } else { Say "  Saved $folder, but no working Python was found next to it (looked for .venv, venv and python_embeded). Start it the way you normally do once, then try the launcher." "Yellow" }
}

# ---- 3. shortcuts ------------------------------------------------------------------------------
Step "3 of 4  Shortcuts"
$Exe = Join-Path $Root "Studio Launcher.exe"
if (-not (Test-Path -LiteralPath $Exe)) { Fail "'Studio Launcher.exe' is missing from this folder. Download Studio Launcher again." }
if ($NoShortcut) {
    Say "  Skipped."
} else {
    $shell = New-Object -ComObject WScript.Shell
    foreach ($place in @([Environment]::GetFolderPath("Desktop"), [Environment]::GetFolderPath("Programs"))) {
        if (-not $place) { continue }
        $link = $shell.CreateShortcut((Join-Path $place "Studio Launcher.lnk"))
        $link.TargetPath = $Exe
        $link.WorkingDirectory = $Root
        $link.Description = "Start, open and stop ComfyUI, Prompt Studio and Frame & Signal"
        $link.Save()
    }
    Say "  Added to your desktop and Start menu."
}

# ---- 4. assistants -----------------------------------------------------------------------------
Step "4 of 4  Claude and ChatGPT (optional)"
$connect = $Assistants
if ($connect -eq "ask") {
    Say "  Studio Launcher can show its tools to Claude Desktop, Claude Code and ChatGPT on this PC."
    Say "  It adds one entry called 'studio' to each app's settings and keeps a copy of the old file."
    $answer = (Read-Host "  Connect them now? Y or N").Trim()
    $connect = if ($answer -match "^(n|no)$") { "no" } else { "yes" }
}
if ($connect -eq "yes") {
    & $Node (Join-Path $Root "mcp\connect.mjs") add
} else {
    Say "  Skipped. To connect later, run Setup again."
}

Write-Host ""
Say "Done. Start 'Studio Launcher' from your desktop." "Green"
if (-not $NoStart) { Start-Process -FilePath $Exe -WorkingDirectory $Root }
