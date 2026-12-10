# Brave Discord Presence

Lightweight, customizable **Discord Rich Presence** for **Brave** (and Chromium browsers like Chrome, Edge, Vivaldi, and Opera) with a standalone local companion app.

## Features

- **No Node.js or Discord App Setup Required:** Standalone Windows executable bundles Node.js + Discord RPC, and ships with a shared `Brave Browser` Discord Application ID out of the box.
- **Customizable Appearance & Live Preview:** Edit Line 1, Line 2, images (`Site icon`, `Brave logo`, `Custom URL`, `Discord asset name`, `None`), tooltips, presets, and timer behavior separately for **Browsing** (New Tab / `brave://` / `file://`) and **Website** cards.
- **Privacy Controls:** Excluded websites (blocklist), allowlist mode, **Site-Name-Only** mode (hide page titles per site), **Private Browsing Mode**, and automatic **Incognito/Private** hiding.
- **Audio-Aware Idle Detection:** Keeps presence active when a tab is playing audio (`audible`), with configurable idle timeout (`0s–15m` or infinite) and optional `"Idle in Brave"` status.
- **1-Hour Pause & Keyboard Shortcuts:** `Alt+Shift+P` (`Command+Shift+P` on macOS) to pause/resume, `Alt+Shift+H` (`Command+Shift+H` on macOS) to pause for 1 hour.
- **Heartbeat & Auto-Recovery:** 60-second heartbeat clears stale statuses and recovers activity automatically if the companion restarts.
- **Themes & Backups:** **Dark Mode**, **Original**, and **Light Mode** themes, plus JSON settings export/import.

---

## Installation (Windows 10 / 11 — No Node.js Required)

### 1. Download
- Download the latest release ZIP (or clone this repository and extract it).

### 2. Install or Run Portable
- **One-Click Install (Recommended):**
  1. Double-click **`Install-Windows.bat`** at the root of the folder.
  2. It installs `brave-discord-companion.exe` to `%LOCALAPPDATA%\BraveDiscordPresence`, starts it silently in the background, and enables auto-start on boot.
- **Portable Mode (No Installation):**
  - Double-click **`Start-Background.vbs`** (silent background) or **`Start-Portable.bat`** (console window).

### 3. Load the Extension in Brave
*(Brave requires loading unpacked extensions manually once.)*
1. Open **`brave://extensions`** in Brave.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select:
   - `%LOCALAPPDATA%\BraveDiscordPresence\extension` (if you used `Install-Windows.bat`), **or**
   - the `extension` folder inside this repository.
4. Pin **Brave Presence** from the 🧩 Extensions toolbar icon.

---

## Linux & macOS Installation

1. Build the standalone binary (requires Node.js 22+ on the build machine, or download a release artifact):
   ```bash
   cd companion && npm ci && cd ..
   node packaging/build-sea.mjs
   ```
2. Run the OS installer:
   - **Linux:** `bash install-linux.sh` (or `bash packaging/linux/build-deb.sh` for `.deb`)
   - **macOS:** `bash install-macos.sh` (or `bash packaging/macos/build-dmg.sh` for `.dmg`)
3. Load the `extension` folder in `brave://extensions` with **Developer mode** enabled.

---

## Run from Source (Optional, Requires Node.js 20+)

1. Double-click `companion/start.bat` (or run `node companion/server.js`).
2. Load `extension` in `brave://extensions`.

---

## Troubleshooting

- **Nothing shows on Discord:**
  - Make sure the **Discord desktop app** is running (browser Discord has no local RPC).
  - In Discord, enable **User Settings → Activity Privacy → Share your detected activities with others**.
  - Click the **Brave Presence** icon in Brave's toolbar to verify it says **Connected to Discord**.
- **Want to change the bold "Brave Browser" title on the Discord card?**
  - Discord fixes the bold header to the Application Name in the [Discord Developer Portal](https://discord.com/developers/applications). To customize it, create an app there with your preferred name and paste its **Application ID** into **Options → Companion, Shortcuts & Backup → Discord App ID**, or use **Member List Status Text** in Options to show Line 1/Line 2 in server member lists.
- **Change keyboard shortcuts:**
  - Visit `brave://extensions/shortcuts` (or click **Customize** in **Options**).
