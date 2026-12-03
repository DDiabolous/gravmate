<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.png" />
    <img alt="GravMate Logo" src="docs/images/logo-light.png" width="112" />
  </picture>

  <h1>GravMate</h1>

  <p><strong>All-in-one localization, animated visual themes, interactive pet companion &amp; local usage analytics for Antigravity 2.0</strong></p>

  <p>
    <a href="README.md">简体中文</a> &nbsp;|&nbsp; <strong>English</strong>
  </p>

  <p>
    <a href="https://www.npmjs.com/package/gravmate"><img src="https://img.shields.io/npm/v/gravmate?color=7C8CFF&label=npm" alt="npm version" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-A86BFF.svg" alt="License: MIT" /></a>
    <a href="https://github.com/DDiabolous/gravmate/releases"><img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-6D7BFF" alt="Platforms" /></a>
    <a href="#key-features"><img src="https://img.shields.io/badge/Antigravity-2.0%2B-EC6AC8" alt="Antigravity 2.0+" /></a>
    <a href="#key-features"><img src="https://img.shields.io/badge/Locales-zh--CN%20%7C%20zh--TW%20%7C%20en%20%7C%20ja%20%7C%20ko-F5B951" alt="Supported Locales" /></a>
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
      <img src="docs/images/hero-workspace.png" alt="GravMate Dark Mode Workspace with Gemini Starlight Theme & Pet Companion" width="840" />
      <br />
      <sub><strong>Dark Mode · Gemini Starlight Workspace</strong> — Animated starfield &amp; drifting aura orbs, localized UI, sidebar quota footer &amp; interactive pet companion</sub>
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
      <sub><strong>Appearance &amp; Pet Settings</strong><br />Native-matched controls, live 5-locale switching, 5 Light/Dark themes &amp; pet modes</sub>
    </td>
  </tr>
</table>

---

## Key Features

### 1. Full UI & Native Desktop Localization
- Injects a lightweight runtime via preload script and translates the sidebar, chat area, settings, model prompts, and dynamic step labels in real time using `MutationObserver`.
- Localizes native OS menus, update prompts, installer dialogs, and quit confirmations.
- Switch window UI language instantly in **Settings → Appearance** (`zh-CN` / `zh-TW` / `en` / `ja-JP` / `ko-KR`); native menus follow `apply --locale`.

### 2. Animated Visual Themes & Interactive Pet Companion
- **5 Built-in Light/Dark Themes** (each with independent drifting ambient aura orbs, startup splash, composer frame, and pet bubble, plus custom `.zip` theme pack import):
  | Theme | Visual Style |
  | --- | --- |
  | **Gemini Starlight** (`gemini`) | Flagship animated starfield, drifting starlight aura, prismatic composer ring &amp; top ribbon |
  | **Soft Aurora** (`aurora`) | Sky-cyan, indigo, violet &amp; rose orbs drifting smoothly on independent orbits |
  | **Stellar Orbit** (`orbit`) | Center-softened dot-matrix blueprint with gently wandering corner glows |
  | **Sage Mist** (`forest`) | Lush emerald, mint &amp; dappled morning sunbeam atmosphere |
  | **Amber Glow** (`amber`) | Warm amber, honey-gold, apricot &amp; champagne drifting aura |
- **Gemini Interactive Pet Companion**: Includes custom cola, chips, and headpat actions plus context-aware thinking/tool/completion bubbles, with bidirectional state sync between **In-App (composer top)** and **Floating Desktop Window** modes, plus custom `.zip` pet pack import.
- **Native-Matched Settings UI**: Segmented controls, switches, and dropdowns match native Antigravity Light/Dark metrics down to the pixel.

### 3. Local SQLite Telemetry & Usage Analytics
> Strictly read-only against local `~/.gemini/antigravity/conversations/*.db` — zero data ever leaves your machine.

- **Composer Context Indicator**: Ring gauge, remaining window, category breakdown (history / tools / system / skills / subagents / plugins), compaction count, and estimated session cost.
- **Throughput & Latency**: Live generation speed (`tok/s`), session average, and Time to First Token (TTFT).
- **Per-Turn Reply Badge**: Net token consumption and TTFT with hover details (input / output / cache hit rate / generation &amp; tool time / speed / estimated cost / retries), automatically excluding re-sent historical context on cache misses.
- **Settings → Models &amp; Usage Dashboard**: Today / 7d / 30d / All-time totals, 26-week daily heatmap, 24-hour today strip, and stacked per-model share breakdown.

### 4. Sidebar Quota Footer & Model Picker Cleanup
- Displays live **5-hour and weekly remaining quota** bars with reset countdowns for Gemini and Claude/GPT alongside your account avatar, plan badge, and quick Settings link.
- Hides low-frequency upsell banners inside the model selector while keeping native model &amp; reasoning effort controls intact.

### 5. Auto-Detection, Lossless Backup & Post-Update Auto-Heal
- Automatically locates Antigravity across **macOS / Windows / Linux**, backs up the original `app.asar` with SHA-256 verification on first `apply`, and restores losslessly via `restore`.
- Includes `watch` and `autostart` (`LaunchAgent` on macOS, Task Scheduler on Windows, `systemd --user` on Linux) to automatically re-apply after Antigravity updates.
- Standalone Node.js-free desktop managers for macOS (native Swift menu bar app) and Windows (native WinForms EXE installer); Linux is supported via npm or running from source.

---

## Quick Start

Choose any of the three entry points below. They manage the same Antigravity installation and share backup/state under `~/.gravmate`. Stop any existing background watcher before switching entry points, and **quit Antigravity completely** before running `apply` or `restore`.

| Method | Platform | Best For |
| --- | --- | --- |
| **Desktop Client** (No Node.js needed) | macOS (DMG) / Windows (EXE) | Out-of-the-box GUI with bundled Node.js |
| **npm Package** (`gravmate`) | macOS / Windows / Linux | Terminal workflow (recommended for Linux, requires Node.js 22+) |
| **From Source** | macOS / Windows / Linux | Customizing dictionaries, development &amp; local runs |

### Option 1: Desktop Clients (GravMate)
- **macOS**: Open `GravMate-0.1.0-macOS-arm64.dmg`, drag **GravMate** to Applications, and click the cat-ear star icon in the menu bar for one-click apply, restore, restart, auto-heal, and launch-at-login.
- **Windows**: Run **`GravMate-0.1.0-Windows-x64-Setup.exe`** to install. No Node.js installation required.
- **Linux**: No standalone desktop package is provided — use the **npm package** or **From Source** option below.

### Option 2: npm Package
```bash
npm install -g gravmate
gravmate status
gravmate apply --locale zh-CN
```
- Restore original app: `gravmate restore`
- Uninstall CLI: `gravmate autostart uninstall && npm uninstall -g gravmate`

### Option 3: From Source
```bash
git clone https://github.com/DDiabolous/gravmate.git
cd gravmate

# 1. Install dependencies and build
npm install
npm run build

# 2. Check detected Antigravity installation and patch status
npm run gravmate -- status

# 3. Backup and apply patch (locales: zh-CN / zh-TW / ja-JP / ko-KR)
npm run gravmate -- apply --locale zh-CN

# 4. Sync runtime after local changes and re-apply
npm run sync
npm run gravmate -- apply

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

Import custom `.zip` theme or pet packs directly from **Settings → Appearance**:
- Format specification: [docs/theme-spec.en.md](docs/theme-spec.en.md) · [中文规范](docs/theme-spec.md)
- Official reference packs: [assets/gemini/](assets/gemini/) (`gemini-theme.zip`, `gemini-pet.zip`, and sources)

## Project Structure

<details>
<summary>Click to expand repository layout</summary>

```text
assets/gemini/                      # Official sample packs (gemini-theme.zip / gemini-pet.zip & sources)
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
│       └── ui/                     # Appearance/themes, pet companion, native-matched UI, usage dashboard, sidebar footer
├── cli/                            # Cross-platform CLI (npm package: gravmate)
│   └── src/
│       ├── locator.ts              # macOS / Windows / Linux installation & version auto-detection
│       ├── patcher.ts / backup.ts  # app.asar backup, injection, verification, and lossless restore
│       ├── desktop-shell.ts        # Native desktop menu, splash overlay, and dialog patches
│       ├── appearance-ipc.ts       # Main-process theme/pet import, floating desktop pet & state sync IPC
│       ├── session-usage-ipc.ts    # Main-process read-only node:sqlite telemetry IPC
│       └── autostart.ts            # Cross-platform watcher & login auto-heal (watch / autostart)
└── desktop/                        # Node.js-free standalone clients (GravMate)
    ├── src/                        # macOS native Swift menu bar app + cross-platform patch-helper.ts
    └── scripts/                    # macOS (.dmg) / Windows (.exe) packaging scripts
```

</details>

## Development & Packaging

```bash
# Typecheck, build, test, and sync runtime
npm run typecheck && npm run build && npm test && npm run sync

# Pack npm tarball to .tmp/npm-dist/gravmate-0.1.0.tgz
npm run pack:cli

# Build macOS / Windows standalone clients to .tmp/desktop-dist/
npm run build:desktop
npm run build:desktop:win

# Or build both macOS & Windows installers at once
npm run build:desktop:all
```

Outputs in `.tmp/desktop-dist/`: `GravMate-0.1.0-macOS-arm64.dmg` and `GravMate-0.1.0-Windows-x64-Setup.exe`.

## License

Licensed under the [MIT License](LICENSE).
