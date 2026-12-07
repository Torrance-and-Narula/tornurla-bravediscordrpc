@echo off
title Brave Discord Rich Presence Companion
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo Node.js was not found in PATH. Install Node.js 20+ from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\@xhayper\discord-rpc" (
  echo Installing @xhayper/discord-rpc...
  call npm install
  if %errorlevel% neq 0 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

echo Starting Brave Discord Presence companion...
node server.js
pause
