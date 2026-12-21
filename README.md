<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.png" />
    <img alt="GravMate Logo" src="docs/images/logo-light.png" width="112" />
  </picture>

  <h1>GravMate</h1>

  <p><strong>让 Antigravity 2.0 更顺手。多语言界面与词典热更新、免重启无感切号、双色动态主题、互动桌宠与本地用量配额一览。</strong></p>

  <p>
    <strong>简体中文</strong> &nbsp;|&nbsp; <a href="README.en.md">English</a>
  </p>

  <p>
    <a href="https://www.npmjs.com/package/gravmate"><img src="https://img.shields.io/npm/v/gravmate?color=7C8CFF&label=npm" alt="npm version" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-A86BFF.svg" alt="License: Apache 2.0" /></a>
    <a href="https://github.com/DDiabolous/gravmate/releases"><img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-6D7BFF" alt="支持平台" /></a>
    <a href="#核心功能"><img src="https://img.shields.io/badge/Antigravity-2.0%2B-EC6AC8" alt="Antigravity 2.0+" /></a>
    <a href="#核心功能"><img src="https://img.shields.io/badge/Locales-30-F5B951" alt="支持语言" /></a>
    <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-22%2B-339933" alt="Node.js 22+" /></a>
  </p>

  <p>
    <a href="#界面预览">界面预览</a> &nbsp;·&nbsp;
    <a href="#核心功能">核心功能</a> &nbsp;·&nbsp;
    <a href="#快速开始">快速开始</a> &nbsp;·&nbsp;
    <a href="#自定义主题与宠物包">主题与宠物包</a> &nbsp;·&nbsp;
    <a href="#开发与打包">开发与打包</a>
  </p>
</div>

---

## 界面预览

<table>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/images/hero-workspace.png" alt="GravMate 深色模式完整工作区：Gemini 星耀主题、多语言本地化、顶栏外观入口、侧边栏双配额环与互动宠物" width="840" />
      <br />
      <sub><strong>深色模式 · Gemini 星耀主题工作区</strong> — 星海背景、顶栏外观快捷入口、侧边栏双配额环与 Gemini 互动宠物</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/images/accounts-panel.png" alt="深色模式多账号无感切换管理面板与双配额环" width="840" />
      <br />
      <sub><strong>多账号管理与免重启热切换</strong> — 「我的账号」统一卡片、各账号双配额环、浏览器登录添加与一键无感切换</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/images/usage-dashboard.png" alt="深色模式本地用量统计看板与 26 周活跃热力图" width="840" />
      <br />
      <sub><strong>本地用量统计看板</strong> — 非缓存消耗、缓存命中率、26 周活跃热力图与分模型占比明细</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/context-popover.png" alt="深色模式上下文窗口详情弹窗与实时吞吐" width="410" />
      <br />
      <sub><strong>上下文窗口指示器与实时吞吐</strong><br />分类占比、压缩次数、会话参考费用与棱镜流光输入框</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/appearance-settings.png" alt="深色模式外观与宠物伴侣设置面板" width="410" />
      <br />
      <sub><strong>外观与宠物伴侣设置</strong><br />原生像素级对齐控件、30 种语言与词典热更新、5 套双色主题与宠物模式</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/desktop-manager.png" alt="GravMate 独立桌面管理器深色模式窗口" width="360" />
      <br />
      <sub><strong>独立桌面端管理器（macOS / Windows）</strong><br />补丁状态与版本标识、一键应用 / 重启 / 还原、自动恢复</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/desktop-menu.png" alt="GravMate 菜单栏与系统托盘快捷菜单" width="260" />
      <br />
      <sub><strong>菜单栏 / 系统托盘快捷菜单</strong><br />随时一键应用、重启、切换自动恢复与开机自启</sub>
    </td>
  </tr>
</table>

---

## 核心功能

### 界面语言与词典热更新

在 **设置 → 外观** 选择界面语言。Antigravity 2.42.0 提供 30 种语言。2.41.3 自带 15 种语言，另有测试用伪语言 `en-XA`。切换后会刷新当前窗口，其他窗口下次加载时生效。

GravMate 插件界面支持简体中文、繁體中文、English、日本語和 한국어。中日韩文提供术语优化与漏译补充。其余语言仅使用官方词典，插件界面使用英文。没有原生词典的版本仍提供原有五种选项。

应用启动时会在后台自动检查最新远程词典包并缓存至 `~/.gravmate/locales/`，无需重新应用补丁即可即时生效。

### 多账号管理与免重启无感切换

- **侧边栏快捷切号**。点击侧边栏底部账号即可弹出「我的账号」快捷面板，在已保存的账号间一键切换，或直接添加账号、打开账号设置。
- **免重启热切换**。在 **设置 → 我的账号** 中点击「切换」，无需重启 Antigravity，自动保留当前会话与历史上下文，并带有原生确认框与主题过渡遮罩。
- **浏览器登录与双配额环**。点击卡片底部「+ 添加账号」通过浏览器完成 OAuth 登录；每个账号旁实时展示 Gemini 与 Claude / GPT 双配额环（悬停查看 5 小时与每周重置倒计时），并支持一键刷新全部账号配额或移除本地凭据。

### 动态主题与自定义外观

点击窗口顶部栏的调色盘图标，或在 **设置 → 外观 → 主题** 中切换预设与预览启动动画。五套主题均适配浅色和深色模式，也可以随时切回「原生默认」。

| 主题 | 视觉风格 |
| --- | --- |
| **Gemini 星耀** | 星海背景、流光输入框和顶部星辉丝带 |
| **幻彩极光** | 青蓝、靛紫和柔粉色光晕缓慢漫游 |
| **浅樱柔雾** | 柔粉樱雾背景、樱瓣流光输入框与柔和光晕 |
| **静谧森屿** | 翡翠、薄荷与晨光色的动态薄雾 |
| **琥珀暖阳** | 暖金、蜜橙与香槟色的流动光晕 |

自定义主题包可以组合启动图或视频、独立的浅色／深色背景、输入框边框和宠物气泡。可用示例包试装，也可以用仓库内的 Agent Skill 制作自己的主题包。见[自定义主题与宠物包](#自定义主题与宠物包)。

### 互动宠物与 Codex 宠物同步

- **陪你等任务完成**。内置 Gemini 会随 AI 思考、工具调用和任务完成切换动作或状态气泡。右键点击可喂可乐、喂薯片或摸摸头。
- **应用内与桌面两种模式**。宠物可以待在输入框上沿，也可以切换到可拖动的桌面悬浮窗。可调节活跃度、关闭气泡或暂时隐藏宠物。
- **把已有宠物带过来**。在 **设置 → 外观 → 宠物伴侣** 点击「同步 Codex 宠物」，从 `~/.codex/pets`、设定后的 `$CODEX_HOME/pets` 和检测到的全局 npm 宠物包导入兼容的本地宠物。也可以手动选取宠物 ZIP，或使用 CLI 导入指定目录。

### 上下文、用量与配额

| 在哪里看 | 可以看到什么 |
| --- | --- |
| **输入框** | 上下文占比与剩余空间、历史消息和工具等分类占用、压缩次数、会话参考费用，以及实时输出速度和首字延迟（TTFT） |
| **每轮回复** | 本轮净消耗 token、缓存命中率、生成与工具耗时、参考费用和重试次数。掉缓存后的历史上下文重传会从本轮净新增用量中剔除 |
| **设置 → 模型与用量** | 今日、7 天、30 天与全部用量汇总，26 周活跃热力图、24 小时分时活跃和分模型占比 |
| **侧边栏底部** | Gemini 与 Claude / GPT 紧凑双配额环（5 小时与每周剩余百分比、悬停查看重置倒计时），以及快捷账号切换面板与设置入口 |

用量统计只读本地 SQLite 会话数据库 `~/.gemini/antigravity/conversations/*.db`，统计数据保留在本机。模型选择器保留原生模型与思考强度选项，并隐藏底部的用量和升级横幅。

### 备份与更新自动恢复

- **备份与无损还原**。自动探测安装位置。首次应用时备份原始 `app.asar`，还原前校验 SHA-256，并兼容旧版备份清单。
- **更新后自动恢复**。启用 `autostart` 后，监听器等 Antigravity 退出再重新应用被更新覆盖的补丁。支持 macOS LaunchAgent、Windows 计划任务和 Linux 用户级 systemd。

Windows 自动恢复需要当前用户有权写入 Antigravity 安装目录。安装在 Program Files 时，请以管理员身份手动应用补丁。

---

## 快速开始

以下三种入口任选其一，共用 `~/.gravmate` 下的备份与补丁状态。切换入口前请先停止原来的自动恢复服务，使用 CLI 执行 `apply` / `restore` 前需**完全退出 Antigravity**。

| 方式 | 适用平台 | 使用场景 |
| --- | --- | --- |
| **独立客户端**（免装 Node.js） | macOS Apple 芯片 / Intel · Windows x64 / ARM64 · Linux x64 / ARM64 | 图形管理器（内置检查更新）或 Linux 便携脚本 |
| **npm 包**（`gravmate`） | macOS / Windows / Linux | 终端一键管理（Linux 推荐），需 Node.js 22+ |
| **从源码运行** | macOS / Windows / Linux | 修改词典、二次开发或本地启动，需 Node.js 22+ |

### 方式一：桌面客户端（GravMate）

在 [GitHub Releases](https://github.com/DDiabolous/gravmate/releases) 查看已发布的安装包，也可以按[开发与打包](#开发与打包)自行构建。

- **macOS（Apple 芯片 / Intel，macOS 13+）**：打开对应架构的 DMG，将 **GravMate** 拖入「应用程序」，从菜单栏打开管理器。可在 Antigravity 运行时安装补丁，安装成功后自动重启，安装失败时保持原运行状态。安装和卸载前都会检查写入权限。如需授权，主窗口会收起。请在独立授权弹窗中点击「前往系统设置」，在「隐私与安全 → App 管理」中开启 GravMate。若系统提示，请选择「退出并重新打开」。管理器每 3 秒静默检测一次，60 秒内获得权限会自动继续原操作，超时后可手动重新检测。切换到其他应用时窗口会收起，后台检测和补丁任务会继续。需要授权时，菜单栏会显示橙点，点击「查看授权步骤」即可重新打开弹窗。卸载通过权限检查后才会退出 Antigravity，还原成功后才关闭自动恢复。
  - **首次使用权限说明**：macOS 修改 `/Applications/Antigravity.app` 需要应用管理权限，请在 **系统设置 → 隐私与安全 → App 管理** 中开启 **GravMate** 的开关（使用 npm CLI 时则开启对应终端应用的开关）。
- **Windows（x64 / ARM64）**：运行 Setup.exe，保存 Antigravity 中的工作后再安装或卸载补丁。管理器会先检查写入权限并准备文件，再退出正在运行的 Antigravity。若提示权限不足，可选择「以管理员身份重新启动」后重试。卸载成功后会关闭自动恢复。关闭窗口后，管理器继续驻留系统托盘。点击托盘图标可打开快捷菜单，快速打开主界面、安装补丁、重启应用、切换自动恢复，或退出管理器。
- **Linux（x64 / ARM64）**：下载或构建便携包（`.tar.xz`），解压后运行 `./gravmate.sh`。已安装 `zenity` 时显示图形菜单（支持检查更新），否则使用终端菜单。

> 从 CLI 切换过来时，如已启用后台监听，请先执行 `gravmate autostart uninstall`。

### 方式二：npm 全局安装
```bash
npm install -g gravmate
gravmate status
gravmate apply
```
- 保留原生菜单和弹窗文案，可在「设置 → 外观」切换窗口语言。需要汉化原生菜单和弹窗时，运行 `gravmate apply --locale zh-CN`。
- 优雅重启 / 打开 Antigravity（支持 macOS / Windows / Linux）：`gravmate restart`
- 还原原始应用：`gravmate restore`
- 卸载 CLI：`gravmate autostart uninstall && npm uninstall -g gravmate`

更新 GravMate 后，完全退出 Antigravity，再执行 `gravmate apply` 并重新打开应用，让新运行时生效。若要切回官方原版，先关闭自动恢复服务，再还原补丁。

### 方式三：从源码运行
```bash
git clone https://github.com/DDiabolous/gravmate.git
cd gravmate

# 1. 安装依赖并构建
npm install
npm run build

# 2. 查看检测到的 Antigravity 路径、版本与补丁状态
npm run gravmate -- status

# 3. 备份并应用补丁（这里选用简体中文）
npm run gravmate -- apply --locale zh-CN

# 4. 修改词典或代码后，一键同步最新本地补丁（有本地签名密钥时重启 Antigravity 即可生效，无需重新 apply）
npm run sync

# 5. 无损还原原始应用
npm run gravmate -- restore
```

### CLI 后台自动恢复补丁
> 通过 npm 全局安装的用户可直接用 `gravmate` 代替 `npm run gravmate --`。

```bash
# 安装并启动开机自启监听服务（macOS / Windows / Linux）
npm run gravmate -- autostart install --locale zh-CN

# 查看监听服务状态与日志路径
npm run gravmate -- autostart status

# 停止并卸载后台监听服务
npm run gravmate -- autostart uninstall

# 或仅在前台临时运行监听
npm run gravmate -- watch
```

<details>
<summary>手动指定非默认安装路径（--app-path）</summary>

- **macOS**：`npm run gravmate -- apply --app-path "/Applications/Antigravity.app"`
- **Windows**：`npm run gravmate -- apply --app-path "C:\Users\<用户名>\AppData\Local\Programs\Antigravity"`（若在 `Program Files` 下请使用管理员终端）
- **Linux**：`npm run gravmate -- apply --app-path "/opt/Antigravity"`（系统目录请使用 `sudo`）

</details>

---

## 自定义主题与宠物包

| 你想做什么 | 操作 |
| --- | --- |
| 试用现成主题 | 下载 [Gemini 主题 ZIP](assets/gemini/gemini-theme.zip)，在 **设置 → 外观 → 主题** 点击导入 |
| 试用现成宠物 | 下载 [Gemini 宠物 ZIP](assets/gemini/gemini-pet.zip)，在 **设置 → 外观 → 宠物伴侣** 点击导入 |
| 导入已安装的 Codex 宠物 | 点击 **同步 Codex 宠物**，或执行 `gravmate pet sync-codex`，再在「当前宠物」中选择 |
| 导入本地宠物目录 | 执行 `gravmate pet sync-codex --from "/path/to/pet"`。用 `gravmate pet list` 查看已安装的自定义宠物 |

仓库提供两个 Agent Skills。把想要的外观或角色告诉你的 Agent，再将它生成的 ZIP 导回 GravMate。

- [gravmate-theme-creator](.agents/skills/gravmate-theme-creator/SKILL.md) 根据配色和风格构建主题素材，校验并打包。
- [gravmate-pet-creator](.agents/skills/gravmate-pet-creator/SKILL.md) 根据角色设定制作动画，组装 8×9 精灵图和可选互动动作，再校验并打包。

在支持项目级 Skills 的 Agent 中打开仓库即可使用。也可以按所用 Agent 的方式安装这两个 Skill。手动制作资源包时参阅 [中文格式规范](docs/theme-spec.md) · [English spec](docs/theme-spec.en.md)。

## 目录结构

<details>
<summary>点击展开完整目录结构</summary>

```text
assets/gemini/                      # 官方标准示例包（gemini-theme.zip / gemini-pet.zip）
locales-dist/                       # 远程词典热更新构建产物（manifest.json 与各语言 bundle）
docs/
├── images/                         # 浅/深双色 Logo 与深色星耀主题文档截图
├── theme-spec.md                   # 标准主题包与宠物包 (.zip) 规范文档（中文）
└── theme-spec.en.md                # Standard Theme & Pet Pack (.zip) Specification (English)
packages/
├── runtime/                        # 浏览器渲染层运行时（打包为单个 runtime.js）
│   └── src/
│       ├── assets/                 # 内置 Gemini 星耀与宠物精灵图/动作资源
│       ├── bridge/main-world.ts    # Main World React/Redux 原生配额与账号状态桥
│       ├── i18n/                   # 文本匹配器、跳过规则、MutationObserver 引擎
│       ├── locales/                # en / zh-CN / zh-TW / ja-JP / ko-KR 词典与插件 UI 文案
│       └── ui/                     # 外观与主题、顶栏快捷入口、互动宠物、多账号热切换、双配额环、用量看板与侧边栏底栏
├── cli/                            # 跨平台 CLI（npm 包：gravmate）
│   └── src/
│       ├── locator.ts              # macOS / Windows / Linux 安装路径与版本自动探测
│       ├── patcher.ts / backup.ts  # app.asar 备份、注入、校验与无损还原
│       ├── desktop-shell.ts        # 原生桌面菜单、启动页与弹窗补丁
│       ├── appearance-ipc.ts       # 主题与宠物包导入、Codex 宠物导入、桌宠窗口与状态 IPC
│       ├── account-switch-ipc.ts   # 多账号凭据存储、OAuth 授权、Token/JSON 导入导出与免重启热切换 IPC
│       ├── locale-hot-update-ipc.ts # 远程词典包后台检查与热更新 IPC
│       ├── session-usage-ipc.ts    # 主进程 node:sqlite 只读遥测 IPC
│       ├── windows-restart.ts      # Windows 优雅重启 Antigravity 命令
│       └── autostart.ts            # 跨平台更新监听与自启管理（watch / autostart）
└── desktop/                        # 免 Node.js 独立客户端（GravMate）
    ├── src/                        # macOS 原生 Swift 菜单栏客户端、Windows 原生客户端、更新检测与 patch-helper.ts
    └── scripts/                    # macOS (arm64/x64)、Windows 和 Linux 打包脚本
```

</details>

## 开发与打包

```bash
# 类型检查、构建、单元测试与同步运行时
npm run typecheck && npm run build && npm test && npm run sync

# 打包 npm 包到 .tmp/npm-dist/gravmate-1.2.2.tgz
npm run pack:cli

# 分别构建 macOS (arm64 / x64) / Windows / Linux 客户端到 .tmp/desktop-dist/
npm run build:desktop:mac
npm run build:desktop:mac:x64
npm run build:desktop:win
npm run build:desktop:linux

# 本地测试可追加 :debug 后缀（输出 *-debug.*，不参与发布）
npm run build:desktop:mac:debug
npm run build:desktop:win:debug

# 或一次性构建全平台安装包
npm run build:desktop:all

# 单独更新远程词典热更新包（locales-dist/）
npm run build:locales
```

**macOS 固定签名**：首次在本机运行 `bash packages/desktop/scripts/setup-macos-signing.sh`，在登录钥匙串创建有效期 10 年的自签名证书。之后普通、调试和发布构建均自动复用该证书签署 GravMate 和内置 Node。未配置证书时仍使用临时签名。可通过 `GRAVMATE_MAC_SIGN_IDENTITY` 显式指定 Developer ID 证书指纹，或设置为 `-` 使用临时签名。

首次切换签名后可能需要在「系统设置 → 隐私与安全 → App 管理」重新允许 GravMate。请保留原证书及私钥，同名新证书无法延续身份。自签名适合本机使用，不能替代公开分发所需的 Developer ID 签名和公证。请勿把私钥放入仓库或安装包。

桌面产物位于 `.tmp/desktop-dist/`，均包含 Node.js 运行时和构建好的补丁。

- macOS（Apple 芯片）：`GravMate-1.2.2-macOS-arm64.dmg`
- macOS（Intel）：`GravMate-1.2.2-macOS-x64.dmg`
- Windows：`GravMate-1.2.2-Windows-x64-Setup.exe`
- Linux：`GravMate-1.2.2-Linux-x64.tar.xz` / `GravMate-1.2.2-Linux-arm64.tar.xz`

## 开源协议

本项目采用 [Apache License 2.0](LICENSE) 开源。
