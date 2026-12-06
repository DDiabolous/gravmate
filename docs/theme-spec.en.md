# GravMate Theme & Pet Pack Specification (`.zip`)

**English** | [简体中文](theme-spec.md)

**GravMate** supports importing **`.zip`** theme packs and pet packs directly from **Settings → Appearance**:
- **Theme packs (e.g. `gemini-theme.zip`)**: automatically extracted to `~/.gravmate/themes/<id>/`
- **Pet packs (e.g. `gemini-pet.zip`)**: automatically extracted to `~/.gravmate/pets/<id>/`

> Both flat archives (files directly in the `.zip` root) and single-folder archives (wrapped in one parent directory) are supported. `theme.json` / `pet.json` is located automatically, and `__MACOSX` / `.DS_Store` entries are filtered out.

## Theme Pack `.zip` Layout (all assets optional)

```text
gemini-theme.zip
├── theme.json            # Required: theme metadata & module configuration
├── splash.mp4            # Optional: splash animation/image (.mp4 / .webm / .gif / .webp / .png / .jpg / .avif; video recommended 3.5–5s, ≤50MB)
├── bg-light.png          # Optional: light-mode background (or a single shared bg.png, ≤15MB)
├── bg-dark.png           # Optional: dark-mode background
├── composer-frame.png    # Optional: 9-slice composer border frame (PNG/WebP)
├── composer-tl.png       # Optional: transparent composer corner stickers (any combination of tl / tr / bl / br)
├── composer-tr.png
├── bubble-frame.png      # Optional: 9-slice pet bubble border frame (PNG/WebP)
└── bubble-badge.png      # Optional: small transparent badge anchored to the top-right of the pet bubble (PNG/WebP)
```

## Pet Pack `.zip` Layout

```text
gemini-pet.zip
├── pet.json              # Required: id / displayName / description / spritesheetPath / kind / actions
├── spritesheet.png       # Required: 8 columns × 9 rows transparent spritesheet (.webp / .png)
└── actions/              # Optional: extra interactive action strips (1×N horizontal transparent strip per action)
    ├── drink-cola.png    # e.g. 1×6 drinking cola
    ├── eat-chips.png     # e.g. 1×6 eating chips
    └── headpat.png       # e.g. 1×6 enjoying headpats
```

## `theme.json` Example

```json
{
  "id": "starlight-idol",
  "displayName": "Starlight Idol",
  "description": "Video splash, dual-mode starlight background, 9-slice/corner composer frame, and custom pet bubble.",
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

## Field Reference

### 1. `splash` (Startup Splash)
- `type`: `"media"` (local video/GIF/image) or `"builtin"` (reuse a built-in animation)
- `file`: relative filename inside the pack (`.mp4` / `.webm` / `.gif` / `.webp`)
- `playMode`: `"full"` (plays through then dissolves over 680ms, default) or `"until-ready"` (dissolves as soon as the main UI is ready)
- `preset`: when `type: "builtin"`, one of `"default" | "gemini" | "aurora" | "sakura" | "forest" | "amber" | "prism" | "minimal"`

### 2. `background` (App Background)
- `type`: `"image"` | `"builtin"` | `"none"`
- `lightFile` / `darkFile` / `file`: separate light/dark images or a single shared image; automatically blended with `multiply` (light) / `screen` (dark) to keep text legible
- `opacity`: `0.05` – `0.85` (default `0.26`)
- `blur`: `0` – `24` (in px, default `0`)
- `ambientOrbs`: `boolean` (optional; enables slow drifting ambient glow clouds — defaults to `false` for custom image themes, `true` for `aurora`/`sakura`/`forest`/`amber`, and `false` for `gemini`)

### 3. `composer` (Composer Input Decoration)
- **Pure CSS ring**: `style` can be `"starlight" | "aurora" | "sakura" | "forest" | "amber"`, or provide `colors: ["#color1", "#color2", ...]` to generate a flowing prismatic gradient ring
- **9-slice border frame**: provide `frameImage`, `frameSlice` (slice inset in px, default `28`), `frameWidth` (rendered border width, default `14`), `frameOutset` (outward expansion in px, default `6`)
- **Corner stickers**: `corners` supports transparent `tl` / `tr` / `bl` / `br` images and `size` (default `28` px); can be layered with CSS rings or 9-slice frames

### 4. `bubble` (Pet Speech Bubble — synced across In-App & Desktop modes)
- **Color scheme**: set `lightBg / lightText / lightBorder / lightShadow` and `dark*` to automatically follow light/dark mode
- **9-slice bubble frame**: provide `frameImage`, `frameSlice` (default `24`, automatically uses `fill` for the center area), `frameWidth` (default `12`)
- **Corner badge**: provide `badgeImage` and `badgeSize` (default `20` px), anchored to the top-right corner of the bubble

---

## Pet Pack Specification (Spritesheet & Facing Conventions)

### 1. Spritesheet Canvas & Row Layout (8 Columns × 9 Rows)

- **Canvas size**: recommended `1536 × 1872` (`192 × 208` per cell for 2× Retina displays) or `768 × 936` (`96 × 104` per cell), transparent `.png` / `.webp`.
- **Anchor alignment**: align the character's feet to a consistent bottom baseline in every cell (leaving ~4%–6% bottom margin), horizontally centered, to prevent vertical jitter between states.
- **Core facing rule**: except for walking left (Row 2) and front-facing drag (Row 8), **draw all other action rows (Rows 0, 1, 3, 4, 5, 6, 7) facing right (or 3/4 right)**. This ensures idle, working, sleeping, and celebratory poses never face opposite directions when mirrored at the left/right edges of the composer.

| Row | State | Recommended Frames | Canonical Facing | Description |
| :--- | :--- | :---: | :---: | :--- |
| Row 0 | `idle` | 7 | **Right** (or front) | Standing idle / breathing; baseline facing for the sheet |
| Row 1 | `walkRight` | 8 | **Right** | Walking right during patrol (never mirrored at runtime) |
| Row 2 | `walkLeft` | 8 | **Left** | Walking left during patrol (never mirrored at runtime) |
| Row 3 | `happy` | 4 | **Right** (or front) | Task completion celebration / happy jump |
| Row 4 | `wave` | 5 | **Right** (or front) | Hover greeting / waving |
| Row 5 | `working` | 8 | **Right** | Sitting / typing (**must match Row 0 facing**) |
| Row 6 | `sleep` | 6 | **Right** | Dozing / sleeping after prolonged inactivity |
| Row 7 | `angry` | 6 | **Right** (or front) | Poked repeatedly / pouting |
| Row 8 | `pinched` | 6 | **Front** | Picked up / dragged by the mouse (front-facing, no flip) |

### 2. `pet.json` Example & Facing Fields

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

- `defaultFacing` (optional, default `"right"`): declares the baseline facing for non-walk states (`"right" | "left" | "front"`).
- `rowFacing` (optional): overrides the source facing for individual rows (useful when adapting existing sheets whose rows face different directions):
  - `"right"`: source faces right; automatically flipped with `scaleX(-1)` when docked on the right side of the composer (facing inward/left)
  - `"left"`: source faces left; automatically flipped with `scaleX(-1)` when docked on the left side of the composer (facing inward/right)
  - `"front"`: purely front-facing or contains asymmetric text/props; **never horizontally flipped**

### 3. Runtime Flipping Rules

1. **Composer docking direction**: when resting on the left half of the composer, the target facing is `"right"`; on the right half, the target facing is `"left"` (always facing toward the center of the composer).
2. **Precedence**: `rowFacing[state]` > `defaultFacing` > auto-detection (comparing Row 0 against Rows 1/2). `walkRight`, `walkLeft`, and states marked `"front"` (such as `pinched`) are never horizontally mirrored.

### 4. Extended Interactive Action Strips (`actions/`, optional)

Beyond the core 8×9 spritesheet, you can include any number of standalone `1×N` (recommended `1×6` or `1×8`) horizontal transparent sprite strips under `actions/` and register them in `pet.json` via the `actions` array:

```json
{
  "actions": [
    {
      "id": "drink-cola",
      "label": "Give Cola",
      "icon": "🥤",
      "file": "actions/drink-cola.png",
      "frames": 6,
      "fps": 8,
      "facing": "right",
      "durationMs": 4200,
      "triggers": ["menu", "idle-random", "on-long-done"],
      "bubbles": ["Gulp gulp~ Iced cola saved my life ✦", "Aah~ Back to full HP!"]
    },
    {
      "id": "eat-chips",
      "label": "Feed Chips",
      "icon": "🍟",
      "file": "actions/eat-chips.png",
      "frames": 6,
      "fps": 8,
      "facing": "right",
      "durationMs": 4500,
      "triggers": ["menu", "idle-random"],
      "bubbles": ["Crunch crunch~ Can't stop eating ✨"]
    }
  ]
}
```

- `id`: unique action identifier (e.g. `drink-cola`, `eat-chips`, `headpat`, `listen-music`).
- `label` / `icon`: label and emoji/icon displayed in the right-click capsule interaction menu.
- `file`: relative path inside the pack (recommended under `actions/`, supports `.png` / `.webp`, ≤ 8MB per strip).
- `frames` / `fps` / `durationMs`: frame count (default `6`), frame rate (default `8`), and playback duration in milliseconds (default `4000`).
- `facing`: source facing of the strip — `"right" | "left" | "front"` (inherits `defaultFacing` by default).
- `triggers`: array of trigger sources:
  - `"menu"`: appears in the right-click capsule menu for manual triggering
  - `"idle-random"`: randomly triggered while patrolling idle according to activity level
  - `"on-long-done"`: automatically triggered to celebrate when the AI finishes a long task (≥ 25s)
  - `"headpat"`: triggered when the user gently rubs the cursor back and forth over the pet's head (falls back to a happy reaction if not defined)
- `bubbles`: optional array of custom speech bubble lines picked randomly when the action triggers.
