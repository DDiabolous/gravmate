# Handsome Antigravity

面向 **Antigravity 2.0（Electron 桌面端，支持 macOS / Windows / Linux）** 的轻量多语言界面适配与本地遥测增强套件，支持简体中文、繁體中文、日本語、한국어，并保留 English 原文。

## 主要功能

- **全界面与桌面原生本地化**：
  - 窗口内通过预加载脚本注入轻量运行时，结合 `MutationObserver` 实时翻译侧边栏、对话区、设置页、模型提示及动态步骤文案。
  - 同步本地化原生系统菜单、更新提示、安装向导与退出确认弹窗。
  - 可在「设置 → 外观（Settings → Appearance）」中即时切换 **简体中文 / 繁體中文 / English / 日本語 / 한국어**；桌面原生菜单与弹窗语言由 `apply --locale` 决定。
- **本地 SQLite 会话遥测与用量统计**（纯本地只读读取 `~/.gemini/antigravity/conversations/*.db`）：
  - **输入框上下文指示器**：环形占比与剩余空间、分类明细（对话历史 / 工具定义 / 系统提示 / 技能 / 子智能体 / 插件）、压缩次数与会话参考费用。
  - **输出吞吐速度**：显示最近一次模型调用速度、会话平均 `tok/s` 与首字延迟（TTFT）。
  - **每轮回复统计徽章**：展示本轮净消耗 token 与 TTFT，悬浮展开输入 / 输出（含思考）/ 缓存命中率 / 生成耗时 / 工具耗时 / 平均速度 / 参考费用 / 重试次数；**发生缓存失效重传时自动剔除重传的历史上下文**，仅统计本轮净新增消耗。
  - **设置 → 模型本地用量看板**：支持今日 / 7 天 / 30 天 / 全部周期汇总与分模型消耗明细。
- **侧边栏配额与账号底栏 + 模型弹窗净化**：
  - 侧边栏底部实时展示 `Gemini` 与 `Claude / GPT` 的 **5 小时 / 每周剩余配额**进度条与重置倒计时，集成真实账号头像、套餐徽章及设置直达入口。
  - 隐藏模型选择弹窗底部低频的「查看用量」与升级横幅，保留原生模型列表与思考强度选择体验。
- **自动探测、备份还原与更新后恢复补丁**：
  - 支持 **macOS / Windows / Linux** 自动路径探测与版本读取，首次 `apply` 自动备份原始 `app.asar` 并记录 SHA-256 校验值，支持一键 `restore` 无损还原。
  - CLI 提供 `watch` 与 `autostart`（macOS `LaunchAgent` / Windows 计划任务 / Linux `systemd --user`）。Antigravity 更新覆盖补丁后，监听服务会等应用退出再重新应用。
  - macOS 菜单栏管理器提供应用、还原、正常重启、自动恢复补丁和登录时启动。

## 目录结构

```text
packages/
├── runtime/                        # 浏览器渲染层运行时（打包为单个 runtime.js）
│   └── src/
│       ├── bridge/main-world.ts    # Main World React/Redux 原生配额与账号状态桥
│       ├── i18n/                   # 文本匹配器、跳过规则、MutationObserver 引擎
│       ├── locales/                # en / zh-CN / zh-TW / ja-JP / ko-KR 词典与插件 UI 文案
│       │   └── <locale>/           # common / sidebar / chat / settings / models / patterns / plugin-ui
│       └── ui/                     # 上下文与回复统计、侧边栏配额与账号底栏、设置页语言/用量、模型弹窗净化
├── cli/                            # 跨平台补丁与后台监听 CLI
│   └── src/
│       ├── locator.ts              # macOS / Windows / Linux 安装路径与版本自动探测
│       ├── patcher.ts / backup.ts  # app.asar 备份、注入、校验与无损还原
│       ├── desktop-shell.ts        # 原生桌面菜单与弹窗本地化补丁
│       ├── session-usage-ipc.ts    # 主进程 node:sqlite 只读遥测 IPC
│       └── autostart.ts            # 跨平台更新监听与自启管理（watch / autostart）
└── desktop/                        # macOS 管理器与 DMG 构建脚本
    └── src/                        # Swift + AppKit 界面，调用内置 Node 执行补丁
```

## 快速开始

以下三种入口任选其一。它们修改同一份 Antigravity 安装，正常情况下共用 `~/.handsome-antigravity` 下的备份与补丁状态。切换入口时，请先停止原来的自动恢复服务。

| 方式 | 适用平台 | 使用场景 |
| --- | --- | --- |
| macOS 客户端（DMG） | Apple 芯片 Mac，macOS 13 及以上 | 从菜单栏管理补丁，内置 Node.js |
| npm 包 | macOS / Windows / Linux | 在终端使用，需 Node.js 22 及以上 |
| 克隆仓库 | macOS / Windows / Linux | 修改词典、开发或测试，需 Node.js 22 及以上 |

### macOS 客户端

1. 打开 DMG，将 **Handsome Antigravity** 拖进「应用程序」。从菜单栏的拼图图标选择「打开面板」。如需生成 DMG，见下方的 [macOS 打包](#macos-打包)。
2. 点击「应用插件」。如果 Antigravity 正在运行，操作会排队，等它正常退出后再写入。想立即生效，可以接着点「重启 Antigravity」，管理器会在它正常退出后应用补丁，再重新打开。
3. 按需开启「自动恢复补丁」和「登录时启动」。前者在 Antigravity 更新覆盖补丁后等待它退出再恢复，后者在登录 macOS 后启动管理器。关闭窗口后，管理器仍会留在菜单栏。

从 CLI 切换过来时，如已设置后台监听，请用原来的 CLI 执行 `autostart uninstall`。如果通过 `watch` 启动了前台监听，按 `Ctrl+C` 停止。

卸载前，从菜单栏选择「还原原版」，按提示退出 Antigravity，并等待「已还原原版」。还原会关闭自动恢复补丁。如果开启了「登录时启动」，也可在退出管理器前关闭。直接删除管理器会保留已经写入 Antigravity 的补丁。

### npm 包

先安装 CLI 并查看检测结果。完全退出 Antigravity 后再应用补丁，然后重新打开应用。

```bash
npm install -g @handsome-antigravity/cli
handsome-antigravity status
handsome-antigravity apply --locale zh-CN
```

需要还原时，先完全退出 Antigravity，再执行 `handsome-antigravity restore`。如要卸载 CLI，用 `npm uninstall -g @handsome-antigravity/cli`。如果启用了后台监听，先执行 `handsome-antigravity autostart uninstall`。

### 从源码运行

执行 `apply` 或 `restore` 前请完全退出 Antigravity，包括托盘和后台进程。

```bash
git clone https://github.com/DDiabolous/handsome-antigravity.git
cd handsome-antigravity

# 1. 安装依赖并构建
npm install
npm run build

# 2. 查看当前检测到的 Antigravity 安装路径、版本与补丁状态
npm run ha -- status

# 3. 备份并应用补丁（默认 zh-CN；可选 zh-TW / ja-JP / ko-KR）
npm run ha -- apply --locale zh-CN

# 4. 修改词典或代码后，同步运行时并重新应用补丁
npm run sync
npm run ha -- apply

# 5. 如需无损还原原始应用
npm run ha -- restore
```

### CLI 后台自动恢复补丁

Antigravity 更新覆盖 `app.asar` 后，CLI 后台监听服务会等 Antigravity 退出再重新应用补丁。以下示例用仓库内的 CLI。通过 npm 安装的用户可用 `handsome-antigravity` 代替 `npm run ha --`。

```bash
# 安装并立即启动开机自启监听服务（支持 macOS / Windows / Linux）
npm run ha -- autostart install --locale zh-CN

# 查看自动监听服务状态与日志路径
npm run ha -- autostart status

# 停止并卸载后台监听服务
npm run ha -- autostart uninstall

# 或仅在前台临时运行监听
npm run ha -- watch
```

### 手动指定安装路径（可选）

如果 Antigravity 安装在非默认位置，CLI 支持通过 `--app-path` 指定安装目录或 `app.asar` 路径。

- **macOS**：`npm run ha -- apply --app-path "/Applications/Antigravity.app"`
- **Windows**：`npm run ha -- apply --app-path "C:\Users\<用户名>\AppData\Local\Programs\Antigravity"`（若安装在 `Program Files` 下，请使用管理员终端执行）
- **Linux**：`npm run ha -- apply --app-path "/opt/Antigravity"`（若安装在系统目录，请使用 `sudo` 执行）

## 开发与测试

```bash
npm run typecheck && npm run build && npm test && npm run sync
```

## npm 打包

从仓库根目录运行以下命令。打包会构建 CLI 并将预编译的运行时放入同一个 npm 包。

```bash
npm pack --workspace=packages/cli --dry-run
npm pack --workspace=packages/cli
```

## macOS 打包

在 Apple 芯片 Mac 上安装 Xcode 命令行工具和 Node.js 22 或更高版本，然后从仓库根目录运行。

```bash
npm ci
npm run build:desktop
```

DMG 生成在 `.tmp/desktop-dist/`，例如 `Handsome-Antigravity-0.1.0-macOS-arm64.dmg`。构建脚本会校验并内置 Node.js，还会打包当前源码构建的运行时。此命令生成的是采用临时签名、尚未经过 Apple 公证的本地试用包。

## Windows 和 Linux 桌面端计划

Windows 和 Linux 目前可使用 CLI，桌面客户端尚未提供。计划保留 macOS 原生版，用 Tauri 2 为 Windows 和 Linux 共用小窗口与托盘菜单，并复用现有的 TypeScript 补丁、备份和还原逻辑。

| 顺序 | 首版目标 | 验证重点 |
| --- | --- | --- |
| 1 | Windows 11 x64，`.exe` 安装包 | 托盘、登录启动、正常退出和重启、`app.asar` 文件占用及写入权限 |
| 2 | Ubuntu 24.04 x64，`.deb` 安装包 | 托盘和登录启动、从应用菜单打开面板、正常退出和重启、安装目录权限 |

两个版本都计划沿用 Mac 的操作顺序。点击「应用插件」后，如果 Antigravity 正在运行，先排队。选择重启后，等它正常退出、写入补丁，再重新打开。每个平台先用实际安装包验证应用、还原和更新后的恢复流程。
