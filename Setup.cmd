@echo off
setlocal
title Studio Launcher setup
if not exist "%~dp0setup\setup.ps1" (
  echo Unzip the whole Studio Launcher folder first, then run Setup.cmd from inside it.
  echo.
  pause
  exit /b 1
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup\setup.ps1" %*
if errorlevel 1 (
  echo.
  echo Nothing is broken. Fix what the message above says and run Setup again.
)
echo.
pause
