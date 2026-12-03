<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.png" />
    <img alt="GravMate Logo" src="docs/images/logo-light.png" width="112" />
  </picture>

  <h1>GravMate</h1>

  <p><strong>面向 Antigravity 2.0 的多语言本地化、动态视觉主题、互动宠物伴侣与本地遥测增强套件</strong></p>

  <p>
    <strong>简体中文</strong> &nbsp;|&nbsp; <a href="README.en.md">English</a>
  </p>

  <p>
    <a href="https://www.npmjs.com/package/gravmate"><img src="https://img.shields.io/npm/v/gravmate?color=7C8CFF&label=npm" alt="npm version" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-A86BFF.svg" alt="License: MIT" /></a>
    <a href="https://github.com/DDiabolous/gravmate/releases"><img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-6D7BFF" alt="支持平台" /></a>
    <a href="#核心功能"><img src="https://img.shields.io/badge/Antigravity-2.0%2B-EC6AC8" alt="Antigravity 2.0+" /></a>
    <a href="#核心功能"><img src="https://img.shields.io/badge/Locales-zh--CN%20%7C%20zh--TW%20%7C%20en%20%7C%20ja%20%7C%20ko-F5B951" alt="支持语言" /></a>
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
      <img src="docs/images/hero-workspace.png" alt="GravMate 深色模式完整工作区：Gemini 星耀主题、多语言本地化、侧边栏配额底栏与互动宠物" width="840" />
      <br />
      <sub><strong>深色模式 · Gemini 星耀主题工作区</strong> — 动态星海与漫游光晕、全界面本地化、侧边栏配额底栏与 Gemini 互动宠物</sub>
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
      <sub><strong>外观与宠物伴侣设置</strong><br />原生像素级对齐控件、5 种语言即时切换、5 套双色主题与宠物模式</sub>
    </td>
  </tr>
</table>

---

## 核心功能

### 1. 全界面与桌面原生本地化
- 通过预加载脚本注入轻量运行时，结合 `MutationObserver` 实时翻译侧边栏、对话区、设置页、模型提示及动态步骤文案。
- 同步本地化原生系统菜单、更新提示、安装向导与退出确认弹窗。
- 可在 **设置 → 外观（Settings → Appearance）** 中即时切换 **简体中文 / 繁體中文 / English / 日本語 / 한국어**；桌面原生菜单与弹窗语言由 `apply --locale` 决定。

### 2. 动态视觉主题与互动宠物伴侣
- **5 套内置浅/深双色主题**（独立漫游动态光晕 + 启动动画 + 输入框装饰 + 宠物气泡，支持导入标准 `.zip` 主题包）：
  | 主题 | 视觉风格 |
  | --- | --- |
  | **Gemini 星耀** (`gemini`) | 旗舰深空星海、漫游星辉光晕、棱镜流光输入框与顶部星耀微光丝带 |
  | **柔光极光** (`aurora`) | 天青、靛蓝、紫罗兰与柔粉四色独立轨道缓慢交错流转 |
  | **星轨网格** (`orbit`) | 中心柔化点阵蓝图配合轻盈漫游的角落微光 |
  | **静谧森雾** (`forest`) | 翡翠、薄荷与晨光斑驳的森林薄雾氛围 |
  | **琥珀流光** (`amber`) | 琥珀、蜜金、暖橘与香槟色温润流光 |
- **Gemini 互动宠物伴侣**：内置喝可乐、吃薯片、摸摸头等自定义动作与个性化思考/工具状态气泡，支持 **应用内（输入框上沿）** 与 **系统级桌面悬浮** 双向状态同步，支持导入标准 `.zip` 宠物包。
- **原生级设置控件融合**：外观页分段按钮、开关与下拉菜单按 Antigravity 原生浅/深色采样参数像素级对齐。

### 3. 本地 SQLite 会话遥测与用量统计
> 纯本地只读读取 `~/.gemini/antigravity/conversations/*.db`，不上传任何数据。

- **输入框上下文指示器**：环形占比与剩余空间、分类明细（对话历史 / 工具定义 / 系统提示 / 技能 / 子智能体 / 插件）、压缩次数与会话参考费用。
- **输出吞吐速度**：实时展示最近一次模型调用速度、会话平均 `tok/s` 与首字延迟（TTFT）。
- **每轮回复统计徽章**：展示本轮净消耗 token 与 TTFT，悬浮展开输入 / 输出（含思考）/ 缓存命中率 / 生成耗时 / 工具耗时 / 平均速度 / 参考费用 / 重试次数；**掉缓存重传时自动剔除重传的历史上下文**，仅统计本轮净新增消耗。
- **设置 → 模型本地用量看板**：支持今日 / 7 天 / 30 天 / 全部周期汇总、26 周每日热力图、24 小时分时活跃条与分模型占比明细。

### 4. 侧边栏配额底栏与模型弹窗净化
- 侧边栏底部实时展示 `Gemini` 与 `Claude / GPT` 的 **5 小时 / 每周剩余配额**进度条与重置倒计时，集成真实账号头像、套餐徽章及设置直达入口。
- 隐藏模型选择弹窗底部低频的「查看用量」与升级横幅，保留原生模型列表与思考强度选择体验。

### 5. 自动探测、无损还原与更新自愈
- 支持 **macOS / Windows / Linux** 自动路径探测与版本读取；首次 `apply` 自动备份原始 `app.asar` 并记录 SHA-256 校验值，支持一键 `restore` 无损还原。
- 提供 `watch` 与 `autostart`（macOS `LaunchAgent` / Windows 计划任务 / Linux `systemd --user`），Antigravity 更新覆盖补丁后自动在应用退出时重新应用。
- 提供免 Node.js 的桌面客户端（macOS 原生 Swift 菜单栏应用、Windows 原生图形安装包）；Linux 平台通过 npm 或源码方式使用。

---

## 快速开始

以下三种入口任选其一，共用 `~/.gravmate` 下的备份与补丁状态。切换入口前请先停止原来的自动恢复服务，且执行 `apply` / `restore` 前需**完全退出 Antigravity**。

| 方式 | 适用平台 | 使用场景 |
| --- | --- | --- |
| **桌面客户端**（免 Node.js） | macOS (DMG) / Windows (EXE) | 开箱即用，内置 Node.js 与图形界面 |
| **npm 包**（`gravmate`） | macOS / Windows / Linux | 终端一键管理（Linux 推荐），需 Node.js 22+ |
| **从源码运行** | macOS / Windows / Linux | 修改词典、二次开发或本地启动，需 Node.js 22+ |

### 方式一：桌面客户端（GravMate）
- **macOS**：打开 `GravMate-0.1.0-macOS-arm64.dmg`，将 **GravMate** 拖入「应用程序」，点击菜单栏猫耳星标图标即可一键应用、还原、重启、开启更新自愈与登录自启。
- **Windows**：直接运行 **`GravMate-0.1.0-Windows-x64-Setup.exe`** 安装使用，免安装 Node.js。
- **Linux**：不提供独立桌面安装包，请使用下方的 **npm 包** 或 **从源码运行** 方式。

> 从 CLI 切换过来时，如已启用后台监听，请先执行 `gravmate autostart uninstall`。

### 方式二：npm 全局安装
```bash
npm install -g gravmate
gravmate status
gravmate apply --locale zh-CN
```
- 还原原始应用：`gravmate restore`
- 卸载 CLI：`gravmate autostart uninstall && npm uninstall -g gravmate`

### 方式三：从源码运行
```bash
git clone https://github.com/DDiabolous/gravmate.git
cd gravmate

# 1. 安装依赖并构建
npm install
npm run build

# 2. 查看检测到的 Antigravity 路径、版本与补丁状态
npm run gravmate -- status

# 3. 备份并应用补丁（默认 zh-CN；可选 zh-TW / ja-JP / ko-KR）
npm run gravmate -- apply --locale zh-CN

# 4. 修改词典或代码后，同步运行时并重新应用补丁
npm run sync
npm run gravmate -- apply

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

支持在 **设置 → 外观** 中直接导入 `.zip` 主题包与宠物包：
- 格式规范与开发指南：[docs/theme-spec.md](docs/theme-spec.md) · [English Spec](docs/theme-spec.en.md)
- 官方标准示例包：[assets/gemini/](assets/gemini/)（含 `gemini-theme.zip`、`gemini-pet.zip` 及完整源码）

## 目录结构

<details>
<summary>点击展开完整目录结构</summary>

```text
assets/gemini/                      # 官方标准示例包（gemini-theme.zip / gemini-pet.zip 及源码）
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
│       └── ui/                     # 外观与主题、互动宠物、原生风格控件、上下文与用量看板、侧边栏底栏
├── cli/                            # 跨平台 CLI（npm 包：gravmate）
│   └── src/
│       ├── locator.ts              # macOS / Windows / Linux 安装路径与版本自动探测
│       ├── patcher.ts / backup.ts  # app.asar 备份、注入、校验与无损还原
│       ├── desktop-shell.ts        # 原生桌面菜单、启动页与弹窗补丁
│       ├── appearance-ipc.ts       # 主进程主题/宠物包导入、桌面悬浮宠物窗口与状态同步 IPC
│       ├── session-usage-ipc.ts    # 主进程 node:sqlite 只读遥测 IPC
│       └── autostart.ts            # 跨平台更新监听与自启管理（watch / autostart）
└── desktop/                        # 免 Node.js 独立客户端（GravMate）
    ├── src/                        # macOS 原生 Swift 菜单栏客户端 + 跨平台 patch-helper.ts
    └── scripts/                    # macOS (.dmg) / Windows (.exe) 打包脚本
```

</details>

## 开发与打包

```bash
# 类型检查、构建、单元测试与同步运行时
npm run typecheck && npm run build && npm test && npm run sync

# 打包 npm 包到 .tmp/npm-dist/gravmate-0.1.0.tgz
npm run pack:cli

# 分别构建 macOS / Windows 客户端到 .tmp/desktop-dist/
npm run build:desktop
npm run build:desktop:win

# 或一次性构建 macOS + Windows 安装包
npm run build:desktop:all
```

产物位于 `.tmp/desktop-dist/`：`GravMate-0.1.0-macOS-arm64.dmg`、`GravMate-0.1.0-Windows-x64-Setup.exe`（均内置校验后的 Node.js 运行时与最新 `runtime.js`）。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
