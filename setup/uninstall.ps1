# Takes Studio Launcher off this PC again: the shortcuts and the "studio" entry in Claude / ChatGPT.
# Your own data is not touched. What is left, and where, is listed at the end.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Node = Join-Path $Root "runtime\node\node.exe"

if (Get-Process -Name "Studio Launcher" -ErrorAction SilentlyContinue) {
    Write-Host "Close the Studio Launcher window first (its Quit button), then run this again." -ForegroundColor Yellow
    exit 1
}
foreach ($place in @([Environment]::GetFolderPath("Desktop"), [Environment]::GetFolderPath("Programs"))) {
    if ($place) { Remove-Item -LiteralPath (Join-Path $place "Studio Launcher.lnk") -Force -ErrorAction SilentlyContinue }
}
Write-Host "Shortcuts removed."
if (Test-Path -LiteralPath $Node) {
    Write-Host "Assistants:"
    & $Node (Join-Path $Root "mcp\connect.mjs") remove
}
Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA "StudioLauncher") -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "To finish, delete this folder:" -ForegroundColor Green
Write-Host "  $Root"
Write-Host "Your own data stays until you delete it yourself:"
Write-Host "  $env:LOCALAPPDATA\Frame and Signal   (channels, sign-ins, research tools)"
Write-Host "  $env:LOCALAPPDATA\PromptStudio       (prompts, characters, keys)"
