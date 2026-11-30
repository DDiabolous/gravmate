# Handsome Antigravity CLI

为 Antigravity 2.0 提供多语言界面补丁与本地用量统计。使用前需安装 Node.js 22 或更高版本。

```bash
npm install -g @handsome-antigravity/cli
handsome-antigravity status
```

退出 Antigravity 后，用下面的命令应用补丁，再重新打开应用。

```bash
handsome-antigravity apply --locale zh-CN
```

可以在「设置 → 外观」切换窗口语言。原生菜单和弹窗的语言由 `--locale` 决定，支持 `zh-CN`、`zh-TW`、`ja-JP` 和 `ko-KR`。还原时先退出应用，再运行 `handsome-antigravity restore`。所有命令也可以用 `ha` 调用。

安装在自定义目录的应用可用 `--app-path` 指定。CLI、源码和 macOS 菜单栏管理器共用一套补丁，任选一个入口即可。如果要从 CLI 切换到管理器，请先停止已启用的后台服务（`handsome-antigravity autostart uninstall`），或退出前台运行的 `watch`。 [Handsome Antigravity 源码和使用说明](https://github.com/DDiabolous/handsome-antigravity)
