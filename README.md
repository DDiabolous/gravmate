# Handsome Antigravity

面向 **Antigravity 2.0（Electron 桌面端）** 的轻量多语言界面适配方案，支持简体中文、繁體中文、日本語、한국어，并保留 English 原文。

## 架构特点

- **窗口和桌面界面本地化**：窗口内译文由预加载脚本或入口 HTML 启动的运行时按 `MutationObserver` 实时替换。补丁也翻译 Antigravity 的原生菜单、更新提示、安装向导和部分远程连接弹窗。
- **可逆切换**：可在「设置 → 外观（Settings → Appearance）」中随时切换简体中文 / 繁體中文 / English / 日本語 / 한국어。窗口内语言即时生效，无需重启。
- **桌面 shell 语言**：原生菜单与弹窗在 `apply` 时按 `--locale` 固化，切换需重新 `apply`。可通过 `restore` 恢复原始英文。
- **备份与一键还原**：首次 `apply` 自动备份原始 `app.asar` 并记录 SHA-256 校验值，随时可通过 `restore` 无损回退。

## 目录结构

```text
packages/
├── runtime/                        # 浏览器渲染层本地化运行时（打包为单个 runtime.js）
│   └── src/
│       ├── i18n/                   # 匹配器、跳过规则、MutationObserver 引擎
│       ├── locales/                # zh-CN / zh-TW / ja-JP / ko-KR / en 词典与插件 UI 文案
│       │   └── <locale>/           # common / sidebar / chat / settings / models / patterns
│       └── ui/settings-language.ts # 「设置 → 外观」语言切换下拉框
└── cli/                            # 轻量补丁管理 CLI（status / sync / apply / restore）
    └── src/desktop-shell-data.ts   # 各语言的桌面菜单与弹窗补丁数据
```

## 快速开始

```bash
# 1. 安装依赖并构建
npm install
npm run build

# 2. 查看当前检测到的 Antigravity 2.0 路径与状态
npm run ha -- status

# 3. 退出 Antigravity，备份并应用补丁，然后重新打开应用
#    默认 zh-CN；可指定 zh-TW / ja-JP / ko-KR 决定桌面菜单与弹窗语言
npm run ha -- apply --locale zh-CN

# 4. 修改词典后，同步新版运行时
npm run sync
# 使用内嵌运行时的版本（如 Antigravity 2.35.2）还需退出应用并刷新补丁
npm run ha -- apply

# 5. 如需还原，先退出 Antigravity
npm run ha -- restore
```

> 若 Antigravity 2.0 未安装在默认 `/Applications/Antigravity.app`，可通过 `--app-path /path/to/Antigravity.app` 指定路径。
