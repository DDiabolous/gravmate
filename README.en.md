<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.png" />
    <img alt="GravMate Logo" src="docs/images/logo-light.png" width="112" />
  </picture>

  <h1>GravMate</h1>

  <p><strong>Make Antigravity 2.0 yours with live localization &amp; hot-updated dictionaries, zero-restart multi-account switching, animated themes, an interactive pet, and local usage analytics.</strong></p>

  <p>
    <a href="README.md">简体中文</a> &nbsp;|&nbsp; <strong>English</strong>
  </p>

  <p>
    <a href="https://www.npmjs.com/package/gravmate"><img src="https://img.shields.io/npm/v/gravmate?color=7C8CFF&label=npm" alt="npm version" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-A86BFF.svg" alt="License: Apache 2.0" /></a>
    <a href="https://github.com/DDiabolous/gravmate/releases"><img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-6D7BFF" alt="Platforms" /></a>
    <a href="#key-features"><img src="https://img.shields.io/badge/Antigravity-2.0%2B-EC6AC8" alt="Antigravity 2.0+" /></a>
    <a href="#key-features"><img src="https://img.shields.io/badge/Locales-30-F5B951" alt="Supported Locales" /></a>
    <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-22%2B-339933" alt="Node.js 22+" /></a>
  </p>

  <p>
    <a href="#preview">Preview</a> &nbsp;·&nbsp;
    <a href="#key-features">Key Features</a> &nbsp;·&nbsp;
    <a href="#quick-start">Quick Start</a> &nbsp;·&nbsp;
    <a href="#custom-theme--pet-packs">Theme &amp; Pet Packs</a> &nbsp;·&nbsp;
    <a href="#development--packaging">Development</a>
  </p>
</div>

---

## Preview

<table>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/images/hero-workspace.png" alt="GravMate Dark Mode Workspace with Gemini Starlight Theme, Header Appearance Button, Dual Quota Rings & Pet Companion" width="840" />
      <br />
      <sub><strong>Dark Mode · Gemini Starlight Workspace</strong> — Starfield backdrop, header appearance shortcut, compact dual quota rings, and the Gemini pet</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/images/accounts-panel.png" alt="Dark Mode Multi-Account Manager with Zero-Restart Switching and Dual Quota Rings" width="840" />
      <br />
      <sub><strong>Multi-Account Manager &amp; Zero-Restart Switching</strong> — Unified "My Accounts" card, per-account dual quota rings, browser sign-in &amp; one-click hot-switching</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/images/usage-dashboard.png" alt="Dark Mode Local Usage Analytics Dashboard with 26-Week Heatmap" width="840" />
      <br />
      <sub><strong>Local Usage Analytics Dashboard</strong> — Non-cached tokens, cache hit rate, 26-week activity heatmap &amp; per-model breakdown</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/context-popover.png" alt="Dark Mode Context Window Popover" width="410" />
      <br />
      <sub><strong>Context Window Popover &amp; Throughput</strong><br />Live category breakdown, compaction count, session cost &amp; prismatic composer ring</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/appearance-settings.png" alt="Dark Mode Settings Appearance and Pet Companion Controls" width="410" />
      <br />
      <sub><strong>Appearance &amp; Pet Settings</strong><br />Native-matched controls, 30 interface languages &amp; hot-updated dictionaries, 5 Light/Dark themes &amp; pet modes</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/desktop-manager.png" alt="GravMate Standalone Desktop Manager in Dark Mode" width="360" />
      <br />
      <sub><strong>Standalone Desktop Manager (macOS / Windows)</strong><br />Patch status &amp; version badge, one-click apply / restart / restore, and auto-heal</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/desktop-menu.png" alt="GravMate Menu Bar &amp; System Tray Quick Menu" width="260" />
      <br />
      <sub><strong>Menu Bar / System Tray Quick Menu</strong><br />Quick apply, restart, and toggle auto-heal or launch at login</sub>
    </td>
  </tr>
</table>

---

## Key Features

### Interface languages & dictionary hot-updates

Choose a language under **Settings → Appearance**. Antigravity 2.42.0 provides 30 languages. Version 2.41.3 includes 15 languages and the test pseudo-locale `en-XA`. Changing languages reloads the current window. Other windows pick it up on their next load.

GravMate controls support Simplified Chinese, Traditional Chinese, English, Japanese, and Korean. Chinese, Japanese, and Korean include supplemental translations. Other languages use the official catalog with English plugin controls. Versions without native catalogs retain the original five options.

On startup, GravMate automatically checks for newer remote locale bundles in the background and caches them under `~/.gravmate/locales/`, applying updated translations without requiring a re-patch.

### Multi-account management & zero-restart switching

- **Quick switcher in the sidebar.** Click your account row in the sidebar footer to open the quick account popover, switch between saved accounts, add an account, or jump straight to account settings.
- **Hot-switch without restarting.** In **Settings → My Accounts**, click **Switch** to change accounts seamlessly without restarting Antigravity, preserving your active conversation and history context with native confirmations and a themed transition overlay.
- **Browser sign-in & live quota rings.** Click **+ Add account** at the bottom of the card to sign in via browser OAuth. Each account shows live Gemini and Claude/GPT dual quota rings (hover for 5-hour and weekly reset countdowns), with one-click quota refresh and local credential removal.

### Animated themes and custom appearance

Click the palette button in the window header, or open **Settings → Appearance → Theme** to choose a preset or preview its startup animation. All five themes adapt to light and dark mode, and the **Default** option restores Antigravity’s original appearance.

| Theme | Visual style |
| --- | --- |
| **Gemini Starlight** | Starfield backdrop, glowing composer outline, and starlight ribbon |
| **Soft Aurora** | Slowly drifting cyan, violet, and rose glows |
| **Sakura** | Soft cherry-blossom mist backdrop with sakura petal composer glow |
| **Sage Mist** | Drifting emerald and mint with hints of morning light |
| **Amber Glow** | Warm amber, honey, and champagne glows |

A custom ZIP theme can bundle a startup image or video, separate light and dark backgrounds, a composer frame, and pet bubble styling. Try the examples or make your own with an agent skill. See [Custom Theme & Pet Packs](#custom-theme--pet-packs).

### Interactive pets and Codex pet import

- **A companion that reacts to your work.** Gemini changes animations and status bubbles when the AI is thinking, using tools, or finishing a task. Right-click to offer cola, share chips, or give it a head pat.
- **App and Desktop modes.** Keep the pet above the composer or move it to a draggable floating desktop window. Adjust its activity level, hide its speech bubbles, or turn it off.
- **Bring over pets you already have.** In **Settings → Appearance → Pet Companion**, select **Sync Codex Pets** to import compatible pets from `~/.codex/pets`, `$CODEX_HOME/pets` when configured, and detected global npm pet packages. You can also select a pet ZIP or import a local directory with the CLI.

### Context, usage, and quotas

| Where to look | What it shows |
| --- | --- |
| **Composer** | Context used and remaining, a breakdown by category, compactions, estimated session cost, live output speed, and time to first token (TTFT) |
| **Per-turn reply badge** | Net tokens, cache hits, generation and tool time, estimated cost, and retries. When a cache miss causes history to be resent, those historical tokens are excluded from the turn’s net usage |
| **Settings → Models & Usage** | Usage for today, 7 days, 30 days, or all time, plus a 26-week activity heatmap, hourly activity, and per-model shares |
| **Sidebar footer** | Compact dual quota rings for Gemini and Claude/GPT (5-hour and weekly remaining percentages with hover reset countdowns), quick account switcher popover, and a shortcut to Settings |

Usage analytics read the local SQLite conversation database at `~/.gemini/antigravity/conversations/*.db`. Usage data stays on the device. The model picker keeps its native model and reasoning controls while hiding the footer’s usage and upgrade banners.

### Backups and recovery after updates

- **Backup and restore.** GravMate locates Antigravity automatically, backs up the original `app.asar` the first time you apply the patch, and verifies its SHA-256 before restoring. It also recognizes backup manifests from older releases.
- **Reapply after updates.** With `autostart` enabled, the watcher reapplies a patch replaced by an Antigravity update once the app exits. It uses LaunchAgent on macOS, Task Scheduler on Windows, and user-level systemd on Linux.

On Windows, the watcher requires an installation directory writable by the current user. For Antigravity installations in Program Files, apply the patch manually as an administrator.

---

## Quick Start

Choose any of the three entry points below. They manage the same Antigravity installation and share backup/state under `~/.gravmate`. Stop any existing background watcher before switching entry points, and **quit Antigravity completely** before running `apply` or `restore`.

| Method | Platform | Best For |
| --- | --- | --- |
| **Standalone Client** (bundled Node.js) | macOS Apple silicon / Intel · Windows x64 / ARM64 · Linux x64 / ARM64 | Desktop manager (with built-in update check) or portable Linux launcher |
| **npm Package** (`gravmate`) | macOS / Windows / Linux | Terminal workflow (recommended for Linux, requires Node.js 22+) |
| **From Source** | macOS / Windows / Linux | Customizing dictionaries, development &amp; local runs |

### Option 1: Desktop Clients (GravMate)

Check [GitHub Releases](https://github.com/DDiabolous/gravmate/releases) for published installers, or [build a package from source](#development--packaging).

- **macOS (Apple silicon / Intel, macOS 13+)**. Open the DMG for your architecture and drag **GravMate** to Applications. Use the menu bar manager to apply or restore the patch, restart Antigravity, enable automatic re-patching, or check for GravMate updates.
  - **macOS permission note**: Modifying `/Applications/Antigravity.app` requires App Management permission. Enable **GravMate** (or your Terminal app when using the CLI) under **System Settings → Privacy & Security → App Management**.
- **Windows (x64 / ARM64)**. Run Setup.exe and save your work in Antigravity before installing or removing the patch. The manager checks write access and prepares the files before closing Antigravity. If prompted, restart GravMate as administrator and retry. Restoring the original files also turns off automatic recovery. Closing the window keeps the manager in the system tray. Click the tray icon to open the quick menu to open the main window, install the patch, restart Antigravity, toggle recovery, or quit.
- **Linux (x64 / ARM64)**. Download or build and unpack the portable `.tar.xz` archive, then run `./gravmate.sh`. It opens a graphical menu (with update check) if `zenity` is available, or a terminal menu otherwise.

### Option 2: npm Package
```bash
npm install -g gravmate
gravmate status
gravmate apply
```
- Native menus and dialogs keep their original labels. Switch the window language in **Settings → Appearance**, or run `gravmate apply --locale zh-CN` to localize native menus and dialogs.
- Restart / open Antigravity (macOS / Windows / Linux): `gravmate restart`
- Restore original app: `gravmate restore`
- Uninstall CLI: `gravmate autostart uninstall && npm uninstall -g gravmate`

After upgrading GravMate, quit Antigravity, run `gravmate apply`, and reopen the app to load the new runtime. Stop the watcher before restoring the original application.

### Option 3: From Source
```bash
git clone https://github.com/DDiabolous/gravmate.git
cd gravmate

# 1. Install dependencies and build
npm install
npm run build

# 2. Check detected Antigravity installation and patch status
npm run gravmate -- status

# 3. Back up and apply the patch (using Simplified Chinese here)
npm run gravmate -- apply --locale zh-CN

# 4. Sync the latest local payload after changes (with a local signing key, just restart Antigravity without re-applying)
npm run sync

# 5. Restore original Antigravity app losslessly
npm run gravmate -- restore
```

### Automatic Post-Update Re-Patching
```bash
# Install and start login auto-heal watcher (macOS / Windows / Linux)
npm run gravmate -- autostart install --locale zh-CN

# Check watcher status and log path
npm run gravmate -- autostart status

# Stop and uninstall watcher
npm run gravmate -- autostart uninstall

# Or run foreground watcher temporarily
npm run gravmate -- watch
```

<details>
<summary>Custom Installation Path (--app-path)</summary>

- **macOS**: `npm run gravmate -- apply --app-path "/Applications/Antigravity.app"`
- **Windows**: `npm run gravmate -- apply --app-path "C:\Users\<User>\AppData\Local\Programs\Antigravity"` (use an elevated terminal if under `Program Files`)
- **Linux**: `npm run gravmate -- apply --app-path "/opt/Antigravity"` (use `sudo` if under a system directory)

</details>

---

## Custom Theme & Pet Packs

| What you want to do | How |
| --- | --- |
| Try a theme | Download the [Gemini theme ZIP](assets/gemini/gemini-theme.zip) and import it in **Settings → Appearance → Theme** |
| Try a pet | Download the [Gemini pet ZIP](assets/gemini/gemini-pet.zip) and import it in **Settings → Appearance → Pet Companion** |
| Bring over installed Codex pets | Select **Sync Codex Pets**, or run `gravmate pet sync-codex`, then choose the pet in **Active Pet** |
| Import a local pet directory | Run `gravmate pet sync-codex --from "/path/to/pet"`. Use `gravmate pet list` to see installed custom pets |

The repository includes two agent skills. Describe what you want to your agent, then import the ZIP it creates.

- [gravmate-theme-creator](.agents/skills/gravmate-theme-creator/SKILL.md) builds, validates, and packages a theme from a style and palette.
- [gravmate-pet-creator](.agents/skills/gravmate-pet-creator/SKILL.md) creates and assembles an 8×9 spritesheet and optional interactive actions, then validates and packages the pet.

Open this repository in an agent that supports project-level skills, or install the skills using your agent’s instructions. To build a pack by hand, see the [English format specification](docs/theme-spec.en.md) · [中文规范](docs/theme-spec.md).

## Project Structure

<details>
<summary>Click to expand repository layout</summary>

```text
assets/gemini/                      # Official sample packs (gemini-theme.zip / gemini-pet.zip)
locales-dist/                       # Built remote locale bundles for background hot-updates (manifest.json + bundles)
docs/
├── images/                         # Adaptive logos & dark-mode Gemini Starlight screenshots
├── theme-spec.en.md                # Standard Theme & Pet Pack (.zip) Specification (English)
└── theme-spec.md                   # 标准主题包与宠物包 (.zip) 规范文档（中文）
packages/
├── runtime/                        # Renderer runtime bundled into a single runtime.js
│   └── src/
│       ├── assets/                 # Embedded Gemini Starlight theme & pet sprite/action assets
│       ├── bridge/main-world.ts    # Main-world React/Redux bridge for native quota & account state
│       ├── i18n/                   # Text matcher, skip guards, and MutationObserver engine
│       ├── locales/                # en / zh-CN / zh-TW / ja-JP / ko-KR dictionaries & UI copy
│       └── ui/                     # Themes, header shortcut, pet companion, multi-account switcher, dual quota rings, usage dashboard & sidebar footer
├── cli/                            # Cross-platform CLI (npm package: gravmate)
│   └── src/
│       ├── locator.ts              # macOS / Windows / Linux installation & version auto-detection
│       ├── patcher.ts / backup.ts  # app.asar backup, injection, verification, and lossless restore
│       ├── desktop-shell.ts        # Native desktop menu, splash overlay, and dialog patches
│       ├── appearance-ipc.ts       # Theme and pet imports, Codex pet discovery, and floating pet IPC
│       ├── account-switch-ipc.ts   # Multi-account storage, OAuth login, Token/JSON import-export & zero-restart switch IPC
│       ├── locale-hot-update-ipc.ts # Background remote dictionary check & hot-update IPC
│       ├── session-usage-ipc.ts    # Main-process read-only node:sqlite telemetry IPC
│       ├── windows-restart.ts      # Graceful Antigravity restart helper on Windows
│       └── autostart.ts            # Cross-platform watcher & login auto-heal (watch / autostart)
└── desktop/                        # Node.js-free standalone clients (GravMate)
    ├── src/                        # macOS native Swift menu bar app, Windows native client, update checker & patch-helper.ts
    └── scripts/                    # macOS (arm64/x64), Windows, and Linux packaging scripts
```

</details>

## Development & Packaging

```bash
# Typecheck, build, test, and sync runtime
npm run typecheck && npm run build && npm test && npm run sync

# Pack npm tarball to .tmp/npm-dist/gravmate-1.2.2.tgz
npm run pack:cli

# Build macOS (arm64 / x64) / Windows / Linux standalone clients to .tmp/desktop-dist/
npm run build:desktop:mac
npm run build:desktop:mac:x64
npm run build:desktop:win
npm run build:desktop:linux

# Local test builds support the :debug suffix (outputs *-debug.*, excluded from release)
npm run build:desktop:mac:debug
npm run build:desktop:win:debug

# Or build all platform installers at once
npm run build:desktop:all

# Rebuild remote hot-update locale bundles (locales-dist/)
npm run build:locales
```

Desktop packages are written to `.tmp/desktop-dist/` and include Node.js and the built patch.

- macOS (Apple silicon): `GravMate-1.2.2-macOS-arm64.dmg`
- macOS (Intel): `GravMate-1.2.2-macOS-x64.dmg`
- Windows: `GravMate-1.2.2-Windows-x64-Setup.exe`
- Linux: `GravMate-1.2.2-Linux-x64.tar.xz` / `GravMate-1.2.2-Linux-arm64.tar.xz`

## License

Licensed under the [Apache License 2.0](LICENSE).
