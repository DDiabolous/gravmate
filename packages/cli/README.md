<div align="center">
  <img alt="GravMate Logo" src="https://raw.githubusercontent.com/DDiabolous/gravmate/main/docs/images/logo-light.png" width="96" />

  <h1>GravMate CLI</h1>

  <p><strong>简体中文</strong> &nbsp;|&nbsp; <a href="#english">English</a></p>

  <p>
    <a href="https://www.npmjs.com/package/gravmate"><img src="https://img.shields.io/npm/v/gravmate?color=7C8CFF&label=npm" alt="npm version" /></a>
    <a href="https://github.com/DDiabolous/gravmate/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-A86BFF.svg" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-6D7BFF" alt="支持平台" />
    <img src="https://img.shields.io/badge/Antigravity-2.0%2B-EC6AC8" alt="Antigravity 2.0+" />
    <img src="https://img.shields.io/badge/Node.js-22%2B-339933" alt="Node.js 22+" />
  </p>
</div>

面向 **Antigravity 2.0** 的全能增强伴侣：多语言界面本地化、视觉主题、互动宠物伴侣、免 TUN 自动代理优化与本地用量统计仪表盘。使用前需安装 Node.js 22 或更高版本。

## 安装与使用

```bash
npm install -g gravmate
gravmate status
```

完全退出 Antigravity（macOS 按 `⌘+Q`）后应用补丁，再重新打开应用：

```bash
gravmate apply --locale zh-CN
```

还原时先退出应用，再运行：

```bash
gravmate restore
```

## 主要特性

- **多语言本地化**：支持 `zh-CN`、`zh-TW`、`ja-JP`、`ko-KR`、`en`，可在「设置 → 外观」即时切换界面语言；原生菜单和弹窗语言由 `--locale` 指定。
- **视觉主题系统**：内置「Gemini 星耀」「柔光极光」「星轨网格」「静谧森雾」四套浅/深双色主题，支持导入标准 `.zip` 主题包（含启动图、背景、输入框边框与气泡角标）。
- **互动宠物伴侣**：内置 Gemini 宠物（含喝可乐、吃薯片、摸摸头等动作），支持输入框上沿与系统级桌面悬浮两种模式双向同步，支持导入标准 `.zip` 宠物包。
- **本地用量统计**：在输入框实时展示上下文占用、单轮耗时/吞吐，并在「设置 → 模型与用量」提供 26 周热力图、24 小时分时活跃与模型占比分析。
- **自动代理优化（免 TUN）**：自动识别系统代理并注入语言服务子进程，无需开启全局 TUN 模式即可正常联网。

## 其他说明

- 安装在自定义目录的应用可用 `--app-path` 指定。
- CLI、源码和独立客户端（macOS `GravMate.app` / Windows `GravMate.exe` / Linux 便携版）共用同一套补丁，任选一个入口即可。
- 如要从 CLI 切换到桌面客户端，请先停止已启用的后台服务（`gravmate autostart uninstall`），或退出前台运行的 `watch`。

[GravMate 源码、截图预览与详细文档](https://github.com/DDiabolous/gravmate)

---

## English

An all-in-one companion for **Antigravity 2.0**: multi-language UI localization, visual themes, an interactive pet companion, TUN-free automatic system proxy propagation, and a local usage analytics dashboard. Requires Node.js 22 or later.

### Install & Quick Start

```bash
npm install -g gravmate
gravmate status
```

Fully quit Antigravity (`⌘+Q` on macOS), apply the patch, then relaunch Antigravity:

```bash
gravmate apply --locale zh-CN
```

To restore Antigravity to its original state, quit the app first and run:

```bash
gravmate restore
```

### Key Features

- **Multi-Language Localization**: supports `zh-CN`, `zh-TW`, `ja-JP`, `ko-KR`, and `en`. Switch UI language live in **Settings → Appearance**; native menus and dialogs follow `--locale`.
- **Visual Theme System**: includes 4 dual-mode (light/dark) built-in themes (**Gemini Starlight**, **Soft Aurora**, **Orbit Grid**, **Quiet Forest**) plus `.zip` theme pack import (splash, backgrounds, composer frames, bubble badges).
- **Interactive Pet Companion**: built-in Gemini pet with custom actions (cola, chips, headpat), bidirectional sync between In-App composer mode and system-level Desktop floating mode, and `.zip` pet pack import.
- **Local Usage Analytics**: live context meter and per-turn duration/throughput in the composer, plus a 26-week heatmap, 24-hour activity chart, and model breakdown in **Settings → Models & Usage**.
- **TUN-Free Auto Proxy**: automatically detects your system proxy and propagates it to the `language_server` sidecar so Antigravity connects cleanly without system-wide TUN mode.

### Notes

- Use `--app-path` if Antigravity is installed in a custom directory.
- The CLI, source build, and standalone desktop apps (`GravMate.app` on macOS / `GravMate.exe` on Windows / portable Linux build) share the exact same patch — pick whichever you prefer.
- Before switching from the CLI to the desktop app, stop any CLI background service (`gravmate autostart uninstall`) or foreground `watch`.

[Source Code, Screenshots & Full Documentation (English)](https://github.com/DDiabolous/gravmate/blob/main/README.en.md)
