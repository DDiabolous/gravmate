<div align="center">
  <img alt="GravMate Logo" src="https://raw.githubusercontent.com/DDiabolous/gravmate/main/docs/images/logo-light.png" width="96" />

  <h1>GravMate CLI</h1>

  <p><strong>简体中文</strong> &nbsp;|&nbsp; <a href="#english">English</a></p>

  <p>
    <a href="https://www.npmjs.com/package/gravmate"><img src="https://img.shields.io/npm/v/gravmate?color=7C8CFF&label=npm" alt="npm version" /></a>
    <a href="https://github.com/DDiabolous/gravmate/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-A86BFF.svg" alt="License: Apache 2.0" /></a>
    <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-6D7BFF" alt="支持平台" />
    <img src="https://img.shields.io/badge/Antigravity-2.0%2B-EC6AC8" alt="Antigravity 2.0+" />
    <img src="https://img.shields.io/badge/Node.js-22%2B-339933" alt="Node.js 22+" />
  </p>
</div>

面向 **Antigravity 2.0** 的全能增强伴侣：多语言本地化与词典热更新、多账号免重启切换、视觉主题、互动宠物伴侣、免 TUN 自动代理优化与本地用量统计仪表盘。使用前需安装 Node.js 22 或更高版本。

## 安装与使用

```bash
npm install -g gravmate
gravmate status
```

完全退出 Antigravity（macOS 按 `⌘+Q`）后应用补丁，再重新打开应用：

```bash
gravmate apply --locale zh-CN
```

Windows 上可运行 `gravmate restart` 重启 Antigravity。应用未运行时，该命令会直接打开它。

还原时先退出应用，再运行：

```bash
gravmate restore
```

## 主要特性

- **多语言与词典热更新**：支持 `zh-CN`、`zh-TW`、`ja-JP`、`ko-KR`、`en`，可在「设置 → 外观」即时切换界面语言，后台自动热更新最新词典包；原生菜单和弹窗语言由 `--locale` 指定。
- **多账号免重启切换**：侧边栏快捷切号与「设置 → 我的账号」统一管理，支持通过浏览器 OAuth 登录添加账号、各账号双配额环与保留会话上下文的无感热切换。
- **视觉主题**：内置五套浅色／深色主题（Gemini 星耀、柔光极光、浅樱柔雾、静谧森雾、琥珀流光）与顶栏调色盘快捷入口，可预览启动动画或导入自定义主题 ZIP。
- **互动宠物**：Gemini 会在任务进行时切换动作和气泡，也可喂可乐、喂薯片或摸摸头。支持输入框上沿和桌面悬浮两种模式，可导入宠物 ZIP，或同步兼容的本地 Codex 宠物。
- **本地用量与双配额环**：输入框展示上下文占用，回复旁展示本轮 token 与耗时，「设置 → 模型与用量」展示 26 周活跃及分模型用量；侧边栏底部以紧凑双配额环展示 5 小时与每周配额。
- **代理与补丁管理**：语言服务可跟随系统代理，无需系统级 TUN。首次应用时备份原始应用，支持校验还原，以及 Antigravity 更新后自动恢复补丁。

### 常用管理命令

```bash
gravmate restart                        # 优雅重启或直接打开 Antigravity（Windows）
gravmate pet sync-codex                  # 导入兼容的本地 Codex / npm 宠物
gravmate pet sync-codex --from "/path/to/pet"
gravmate pet list
gravmate autostart install              # 开启更新后自动恢复补丁
gravmate autostart status
gravmate autostart uninstall            # 还原原版前先停止监听
```

## 其他说明

- 安装在自定义目录的应用可用 `--app-path` 指定。
- CLI、源码和独立客户端（macOS `GravMate.app` / Windows `GravMate.exe` / Linux 便携版）共用同一套补丁，任选一个入口即可。
- 如要从 CLI 切换到桌面客户端，请先停止已启用的后台服务（`gravmate autostart uninstall`），或退出前台运行的 `watch`。

[GravMate 源码、截图预览与详细文档](https://github.com/DDiabolous/gravmate)

---

## English

An all-in-one companion for **Antigravity 2.0**: multi-language UI localization with hot-updated dictionaries, zero-restart multi-account switching, visual themes, an interactive pet companion, TUN-free automatic system proxy propagation, and a local usage analytics dashboard. Requires Node.js 22 or later.

### Install & Quick Start

```bash
npm install -g gravmate
gravmate status
```

Fully quit Antigravity (`⌘+Q` on macOS), apply the patch, then relaunch Antigravity:

```bash
gravmate apply --locale zh-CN
```

On Windows, run `gravmate restart` to relaunch Antigravity. If it is closed, the command opens it.

To restore Antigravity to its original state, quit the app first and run:

```bash
gravmate restore
```

### Key Features

- **Multi-Language & Dictionary Hot-Updates**: supports `zh-CN`, `zh-TW`, `ja-JP`, `ko-KR`, and `en`. Switch UI language live in **Settings → Appearance** with automatic background dictionary updates; native menus and dialogs follow `--locale`.
- **Zero-Restart Multi-Account Switching**: quick account switcher in the sidebar and **Settings → My Accounts**, supporting browser OAuth sign-in, per-account dual quota rings, and seamless hot-switching without losing conversation context.
- **Themes**: five light/dark themes (Gemini Starlight, Soft Aurora, Sakura, Sage Mist, Amber Glow) plus a header palette shortcut and default appearance. Preview startup animations or import a custom theme ZIP.
- **Interactive Pets**: Gemini reacts to tasks in progress and can drink cola, eat chips, or respond to a head pat. Switch between the composer and a floating desktop window, sync compatible local Codex pets, or import a pet ZIP.
- **Local Usage & Dual Quota Rings**: see context use at the composer and per-turn tokens and timing on replies. **Settings → Models & Usage** shows a 26-week activity view and per-model usage. The sidebar footer displays compact dual quota rings for 5-hour and weekly quotas.
- **Proxy and Patch Management**: forward proxy settings to Antigravity’s language service without system-wide TUN. Back up and verify the original app, restore it when needed, or automatically reapply the patch after updates.

### Common Commands

```bash
gravmate restart                        # Gracefully relaunch or open Antigravity (Windows)
gravmate pet sync-codex                  # Import compatible local Codex and npm pets
gravmate pet sync-codex --from "/path/to/pet"
gravmate pet list
gravmate autostart install              # Reapply the patch after Antigravity updates
gravmate autostart status
gravmate autostart uninstall            # Stop the watcher before restoring the original app
```

### Notes

- Use `--app-path` if Antigravity is installed in a custom directory.
- The CLI, source build, and standalone desktop apps (`GravMate.app` on macOS / `GravMate.exe` on Windows / portable Linux build) share the exact same patch — pick whichever you prefer.
- Before switching from the CLI to the desktop app, stop any CLI background service (`gravmate autostart uninstall`) or foreground `watch`.

[Source Code, Screenshots & Full Documentation (English)](https://github.com/DDiabolous/gravmate/blob/main/README.en.md)
