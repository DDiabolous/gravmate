# GravMate 标准主题包与宠物包规范（`.zip`）

**简体中文** | [English](theme-spec.en.md)

**GravMate** 支持通过「设置 → 外观」直接导入 **`.zip` 压缩包** 格式的主题包与宠物包：
- **主题包（如 `gemini-theme.zip`）**：导入后自动解压至 `~/.gravmate/themes/<id>/`
- **宠物包（如 `gemini-pet.zip`）**：导入后自动解压至 `~/.gravmate/pets/<id>/`

> 兼容「文件直接放在 `.zip` 根目录」以及「外层套一层文件夹再压缩」，导入时会自动定位 `theme.json` / `pet.json` 并过滤 `__MACOSX` 与 `.DS_Store`。

## 主题包 `.zip` 结构（所有素材均可选）

```text
gemini-theme.zip
├── theme.json            # 必填：主题元信息与各模块配置
├── splash.mp4            # 可选：启动动画/启动图（.mp4 / .webm / .gif / .webp / .png / .jpg / .avif，视频建议 3.5~5s，≤50MB）
├── bg-light.png          # 可选：浅色模式背景（也可仅放 bg.png 通用，≤15MB）
├── bg-dark.png           # 可选：深色模式背景
├── composer-frame.png    # 可选：输入框九宫格边框图（9-slice PNG/WebP）
├── composer-tl.png       # 可选：输入框四角透明贴片（tl / tr / bl / br 任意组合）
├── composer-tr.png
├── bubble-frame.png      # 可选：气泡九宫格边框图（9-slice PNG/WebP）
└── bubble-badge.png      # 可选：气泡右上角小装饰贴片（透明 PNG/WebP）
```

## 宠物包 `.zip` 结构

```text
gemini-pet.zip
├── pet.json              # 必填：id / displayName / description / spritesheetPath / kind / actions
├── spritesheet.png       # 必填：8 列 × 9 行透明精灵图（支持 .webp / .png）
└── actions/              # 可选：扩展互动动作条（每个动作独立 1×N 横向透明条）
    ├── drink-cola.png    # 如 1×6 喝可乐
    ├── eat-chips.png     # 如 1×6 吃薯片
    └── headpat.png       # 如 1×6 摸头享受
```

## `theme.json` 示例

```json
{
  "id": "starlight-idol",
  "displayName": "星辉偶像",
  "description": "含视频启动动画、双色星空背景、九宫格/角标输入框与定制气泡",
  "swatch": "linear-gradient(135deg, #7C8CFF, #F472D0, #F5B951)",
  "splash": {
    "type": "media",
    "file": "splash.mp4",
    "playMode": "full"
  },
  "background": {
    "type": "image",
    "lightFile": "bg-light.png",
    "darkFile": "bg-dark.png",
    "opacity": 0.24,
    "blur": 2
  },
  "composer": {
    "style": "custom",
    "colors": ["#7C8CFF", "#F472D0", "#F5B951"],
    "frameImage": "composer-frame.png",
    "frameSlice": 28,
    "frameWidth": 14,
    "frameOutset": 6,
    "corners": {
      "tl": "composer-tl.png",
      "tr": "composer-tr.png",
      "size": 28
    }
  },
  "bubble": {
    "lightBg": "rgba(255, 252, 255, 0.94)",
    "lightText": "#1e1b4b",
    "lightBorder": "rgba(147, 112, 255, 0.40)",
    "lightShadow": "0 4px 16px rgba(124, 92, 246, 0.18)",
    "darkBg": "rgba(20, 18, 46, 0.94)",
    "darkText": "#f3f0ff",
    "darkBorder": "rgba(244, 114, 208, 0.44)",
    "darkShadow": "0 6px 22px rgba(12, 8, 36, 0.52)",
    "frameImage": "bubble-frame.png",
    "frameSlice": 24,
    "frameWidth": 12,
    "badgeImage": "bubble-badge.png",
    "badgeSize": 20
  }
}
```

## 各字段说明

### 1. `splash`（启动动画）
- `type`: `"media"`（本地视频/GIF）或 `"builtin"`（复用内置动画）
- `file`: 相对目录内的文件名（`.mp4` / `.webm` / `.gif` / `.webp`）
- `playMode`: `"full"`（播完后 680ms 柔光溶解融入，默认）或 `"until-ready"`（主界面就绪立即融入）
- `preset`: 当 `type: "builtin"` 时可选 `"default" | "gemini" | "aurora" | "sakura" | "forest" | "amber" | "prism" | "minimal"`

### 2. `background`（背景）
- `type`: `"image"` | `"builtin"` | `"none"`
- `lightFile` / `darkFile` / `file`: 支持浅色/深色独立配图或单张通用图，自动叠加 `multiply`（浅色）/ `screen`（深色）保证文字清晰
- `opacity`: `0.05 ~ 0.85`（默认 `0.26`）
- `blur`: `0 ~ 24`（单位 px，默认 `0`）
- `ambientOrbs`: `boolean`（可选，是否开启背景缓慢移动柔光色块；自定义壁纸默认 `false`，内置主题中 `aurora` / `sakura` / `forest` / `amber` 默认 `true`，`gemini` 默认 `false`）

### 3. `composer`（输入框四周装饰）
- **纯 CSS 边框**：`style` 可选 `"starlight" | "aurora" | "sakura" | "forest" | "amber"`，或填 `colors: ["#色1", "#色2", ...]` 自动生成流光渐变环
- **九宫格边框图（9-slice）**：提供 `frameImage`、`frameSlice`（切边像素，默认 `28`）、`frameWidth`（渲染边宽，默认 `14`）、`frameOutset`（向外延展像素，默认 `6`）
- **四角贴片**：`corners` 支持 `tl` / `tr` / `bl` / `br` 透明图与 `size`（默认 `28` px），可与 CSS 环或九宫格叠加

### 4. `bubble`（宠物气泡，应用内与系统级桌宠同步）
- **配色模式**：配置 `lightBg / lightText / lightBorder / lightShadow` 与 `dark*` 即可自动随浅/深色切换
- **九宫格气泡框**：提供 `frameImage`、`frameSlice`（默认 `24`，自动带 `fill` 填充中间区域）、`frameWidth`（默认 `12`）
- **气泡角标贴片**：提供 `badgeImage` 与 `badgeSize`（默认 `20` px），锚定在气泡右上角

---

## 宠物包详细规范（精灵图 & 朝向约定）

### 1. 精灵图画布与动作行定义（8 列 × 9 行）

- **画布尺寸**：推荐 `1536 × 1872`（每格 `192 × 208`，适配 2× Retina 屏）或 `768 × 936`（每格 `96 × 104`），透明背景 `.png` / `.webp`。
- **锚点对齐**：每一帧角色脚底统一对齐至格子底部基线（预留约 4%～6% 底部留白），水平居中，避免动作切换时人物上下跳动。
- **核心朝向铁律**：除向左行走（Row 2）与纯正面拖拽（Row 8）外，**其余所有动作行（Row 0、1、3、4、5、6、7）统一「朝右（或 3/4 微侧朝右）」绘制**，避免站立与坐姿/敲电脑等状态朝向相反，导致输入框左右自动镜像时背对中心。

| 行号 | 状态名 | 推荐帧数 | 规范朝向 | 说明 |
| :--- | :--- | :---: | :---: | :--- |
| Row 0 | `idle` | 7 | **朝右**（或纯正面） | 站立待机 / 呼吸，作为整套精灵图的基准朝向 |
| Row 1 | `walkRight` | 8 | **朝右** | 向右巡逻行走（运行时不额外镜像） |
| Row 2 | `walkLeft` | 8 | **朝左** | 向左巡逻行走（运行时不额外镜像） |
| Row 3 | `happy` | 4 | **朝右**（或纯正面） | 任务完成庆祝 / 开心跳跃 |
| Row 4 | `wave` | 5 | **朝右**（或纯正面） | 悬停招手 / 打招呼 |
| Row 5 | `working` | 8 | **朝右** | 坐姿 / 敲电脑（**必须与 Row 0 朝向一致**） |
| Row 6 | `sleep` | 6 | **朝右** | 长时间静止后打盹 / 趴睡 |
| Row 7 | `angry` | 6 | **朝右**（或纯正面） | 连续点击戳醒 / 嘟嘴生气 |
| Row 8 | `pinched` | 6 | **纯正面** | 鼠标拖拽拎起（纯正面居中，不触发水平翻转） |

### 2. `pet.json` 示例与朝向字段

```json
{
  "id": "gemini",
  "displayName": "Gemini",
  "description": "Playful nekomimi star idol girl with heterochromia and holographic 4-point stars.",
  "spritesheetPath": "spritesheet.png",
  "kind": "person",
  "defaultFacing": "right",
  "rowFacing": {
    "idle": "right",
    "working": "right",
    "sleep": "right",
    "pinched": "front"
  }
}
```

- `defaultFacing`（可选，默认 `"right"`）：声明整套精灵图非行走动作的基准朝向，可选 `"right" | "left" | "front"`。
- `rowFacing`（可选）：按动作名覆盖单行的原始朝向（用于兼容已绘制完成、个别动作朝向不同的既有精灵图）：
  - `"right"`：原图朝右；宠物停靠在输入框右侧（需朝左面向中心）时自动 `scaleX(-1)`
  - `"left"`：原图朝左；宠物停靠在输入框左侧（需朝右面向中心）时自动 `scaleX(-1)`
  - `"front"`：纯正面或含不对称文字/道具，**永不水平翻转**

### 3. 运行时翻转规则

1. **输入框停靠朝向**：停留在输入框左半边时目标朝向为 `"right"`，停留在右半边时目标朝向为 `"left"`（始终面向输入框中央）。
2. **优先级**：`rowFacing[当前状态]` ＞ `defaultFacing` ＞ 自动检测（对比 Row 0 与 Row 1/2）；`walkRight`、`walkLeft` 及标记为 `"front"` 的状态（如 `pinched`）不触发水平镜像。

### 4. 扩展互动动作条（`actions/`，可选）

在基础 8×9 精灵图之外，可在宠物包 `actions/` 目录中放置任意数量的独立 `1×N`（推荐 `1×6` 或 `1×8`）横向透明精灵条，并在 `pet.json` 中通过 `actions` 数组声明：

```json
{
  "actions": [
    {
      "id": "drink-cola",
      "label": "喂可乐",
      "icon": "🥤",
      "file": "actions/drink-cola.png",
      "frames": 6,
      "fps": 8,
      "facing": "right",
      "durationMs": 4200,
      "triggers": ["menu", "idle-random", "on-long-done"],
      "bubbles": ["吨吨吨~ 冰可乐续命成功 ✦", "嗝~ 满血复活！"]
    },
    {
      "id": "eat-chips",
      "label": "投喂薯片",
      "icon": "🍟",
      "file": "actions/eat-chips.png",
      "frames": 6,
      "fps": 8,
      "facing": "right",
      "durationMs": 4500,
      "triggers": ["menu", "idle-random"],
      "bubbles": ["咔嚓咔嚓~ 停不下来啦 ✨"]
    }
  ]
}
```

- `id`：动作唯一标识（推荐如 `drink-cola`、`eat-chips`、`headpat`、`listen-music`）。
- `label` / `icon`：右键宠物弹出胶囊互动菜单时显示的名称与图标。
- `file`：相对路径（推荐放在 `actions/` 目录下，支持 `.png` / `.webp`，单条 ≤ 8MB）。
- `frames` / `fps` / `durationMs`：总帧数（默认 `6`）、帧率（默认 `8`）、播放持续毫秒数（默认 `4000`）。
- `facing`：该动作条原图朝向，可选 `"right" | "left" | "front"`（默认继承 `defaultFacing`）。
- `triggers`：触发源数组，支持：
  - `"menu"`：出现在右键宠物弹出的胶囊互动栏中（主动点击触发）
  - `"idle-random"`：闲置巡逻时按活跃度随机触发
  - `"on-long-done"`：AI 完成较长任务（≥ 25s）时自动触发庆祝
  - `"headpat"`：鼠标在宠物头顶来回轻抚时触发（若未定义专属 `headpat` 动作则自动回退到开心互动）
- `bubbles`：可选，触发该动作时随机冒泡的专属台词数组。
