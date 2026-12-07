# GravMate `theme.json` Schema Reference

## Package Structure
```text
<id>-theme.zip
├── theme.json            # Required
├── splash.webp / .mp4    # Optional (<= 50 MB; .mp4 .webm .gif .webp .png .jpg .avif)
├── bg-light.webp         # Optional (<= 15 MB; 2560×1440 WebP recommended; .png .jpg .avif supported)
├── bg-dark.webp          # Optional (<= 15 MB; 2560×1440 WebP recommended)
├── composer-frame.png    # Optional 9-slice composer border
├── composer-tl.png       # Optional corner stickers (tl / tr / bl / br)
├── composer-tr.png
├── composer-bl.png
├── composer-br.png
├── bubble-frame.png      # Optional 9-slice bubble border
└── bubble-badge.png      # Optional top-right bubble ornament
```

## Full `theme.json` Example
```json
{
  "id": "sakura-dusk",
  "displayName": "樱落暮光",
  "description": "柔和樱粉与暮蓝双色氛围背景、流光输入框与樱花角标",
  "swatch": "linear-gradient(135deg, #2b1d4a, #f472b6 55%, #fbbf24)",
  "splash": {
    "type": "media",
    "file": "splash.jpg",
    "playMode": "until-ready"
  },
  "background": {
    "type": "image",
    "lightFile": "bg-light.webp",
    "darkFile": "bg-dark.webp",
    "opacity": 0.72,
    "blur": 0
  },
  "composer": {
    "style": "custom",
    "colors": ["#F472B6", "#C084FC", "#818CF8", "#FBBF24"],
    "sparkle": true,
    "corners": {
      "tr": "composer-tr.png",
      "bl": "composer-bl.png",
      "size": 28
    }
  },
  "bubble": {
    "lightBg": "rgba(255, 248, 252, 0.94)",
    "lightText": "#3b1730",
    "lightBorder": "rgba(244, 114, 182, 0.42)",
    "lightShadow": "0 4px 16px rgba(244, 114, 182, 0.18)",
    "darkBg": "rgba(32, 18, 40, 0.93)",
    "darkText": "#fdf2f8",
    "darkBorder": "rgba(244, 114, 182, 0.48)",
    "darkShadow": "0 6px 22px rgba(12, 6, 20, 0.54)",
    "badgeImage": "bubble-badge.png",
    "badgeSize": 18
  }
}
```

## Field Rules

| Field | Required | Values / Constraints |
| :--- | :---: | :--- |
| `id` | Yes | `^[a-zA-Z0-9._-]{1,64}$`, recommend lowercase kebab-case |
| `displayName` | Yes | Short theme name shown in Settings dropdown |
| `description` | No | Brief summary of visual style |
| `swatch` | No | CSS gradient or color for preview swatch |
| `splash.type` | No | `"media"` \| `"builtin"` |
| `splash.file` | If `media` | Relative path inside zip (`.mp4/.webm/.gif/.webp/.png/.jpg/.jpeg/.avif`, `<= 50 MB`) |
| `splash.playMode` | No | `"full"` (play to completion, default) \| `"until-ready"` (dissolve when app ready) |
| `splash.preset` | If `builtin` | `"default" \| "gemini" \| "aurora" \| "sakura" \| "forest" \| "amber" \| "prism" \| "minimal"` |
| `background.type` | No | `"image"` \| `"builtin"` \| `"none"` |
| `background.lightFile` / `darkFile` / `file` | If `image` | Relative path (`<= 15 MB`); `lightFile`/`darkFile` override `file` per color scheme |
| `background.opacity` | No | Number `0.05` – `0.85` (default `0.26`) |
| `background.blur` | No | Number `0` – `24` px (default `0`) |
| `background.ambientOrbs` | No | Boolean — enable slow drifting ambient glow clouds (default `false` for custom image themes; `true` for `aurora`/`sakura`/`forest`/`amber`, `false` for `gemini`) |
| `composer.style` | No | `"default" \| "starlight" \| "aurora" \| "sakura" \| "forest" \| "amber" \| "custom" \| "image"` |
| `composer.colors` | No | Array of 2–5 hex colors for flowing border gradient |
| `composer.frameImage` | No | 9-slice border PNG/WebP (`frameSlice` default `28`, `frameWidth` default `14`, `frameOutset` default `6`) |
| `composer.corners` | No | `{ tl?, tr?, bl?, br?, size? }` (`size` default `28` px) |
| `bubble.*` | No | `lightBg`, `lightText`, `lightBorder`, `lightShadow`, `darkBg`, `darkText`, `darkBorder`, `darkShadow`, `frameImage`, `frameSlice`, `frameWidth`, `badgeImage`, `badgeSize` |
