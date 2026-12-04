# GravMate `pet.json` & Spritesheet Specification

## Package Structure
```text
<id>-pet.zip
├── pet.json              # Required metadata & action definitions
├── spritesheet.webp      # Required 8-column x 9-row transparent spritesheet (.webp or .png, <= 15 MB)
└── actions/              # Optional 1xN horizontal transparent action strips
    ├── drink-tea.webp
    └── headpat.webp
```

## Spritesheet Canvas & Row Map (8 Columns × 9 Rows)
- **Recommended canvas**: `1536 × 1872` (`192 × 208` per cell, crisp on 2× Retina displays) or `768 × 936` (`96 × 104` per cell).
- **Anchor**: Align character feet to the bottom baseline of each cell (~5% bottom margin), horizontally centered.

| Row | State | Recommended Frames | Required Facing | Meaning |
| :--- | :--- | :---: | :---: | :--- |
| Row 0 | `idle` | 7 | **Right** (or Front) | Standing idle / breathing |
| Row 1 | `walkRight` | 8 | **Right** | Walking right (never mirrored) |
| Row 2 | `walkLeft` | 8 | **Left** | Walking left (never mirrored; can mirror Row 1) |
| Row 3 | `happy` | 4 | **Right** (or Front) | Task completion celebration |
| Row 4 | `wave` | 5 | **Right** (or Front) | Hover greeting / waving |
| Row 5 | `working` | 8 | **Right** | Sitting / typing / working |
| Row 6 | `sleep` | 6 | **Right** | Napping after idle timeout |
| Row 7 | `angry` | 6 | **Right** (or Front) | Poked repeatedly / annoyed |
| Row 8 | `pinched` | 6 | **Front** | Picked up / dragged by cursor |

## `pet.json` Example
```json
{
  "id": "mochi-cat",
  "displayName": "Mochi",
  "description": "Sleepy cream cat companion with tea-sipping and headpat animations.",
  "spritesheetPath": "spritesheet.webp",
  "kind": "animal",
  "defaultFacing": "right",
  "rowFacing": {
    "idle": "right",
    "working": "right",
    "sleep": "right",
    "pinched": "front"
  },
  "actions": [
    {
      "id": "drink-tea",
      "label": "喂奶茶",
      "icon": "🧋",
      "file": "actions/drink-tea.webp",
      "frames": 6,
      "fps": 7,
      "facing": "right",
      "durationMs": 4200,
      "triggers": ["menu", "idle-random", "on-long-done"],
      "bubbles": [
        "吸溜~ 奶茶续命成功 ✨",
        "满血复活，继续写代码！"
      ]
    },
    {
      "id": "headpat",
      "label": "摸摸头",
      "icon": "🖐️",
      "file": "actions/headpat.webp",
      "frames": 6,
      "fps": 7,
      "facing": "right",
      "durationMs": 3600,
      "triggers": ["menu", "headpat"],
      "bubbles": [
        "呼噜噜~ 好舒服呀 ✨"
      ]
    }
  ]
}
```

## `rows.json` Input Format for `scripts/assemble-sheet.py`
```json
{
  "cellWidth": 192,
  "cellHeight": 208,
  "rows": {
    "0": { "file": "raw/row0_idle.png", "frames": 7 },
    "1": { "file": "raw/row1_walkRight.png", "frames": 8 },
    "2": { "mirrorFrom": 1 },
    "3": { "file": "raw/row3_happy.png", "frames": 4 },
    "4": { "file": "raw/row4_wave.png", "frames": 5 },
    "5": { "file": "raw/row5_working.png", "frames": 8 },
    "6": { "file": "raw/row6_sleep.png", "frames": 6 },
    "7": { "file": "raw/row7_angry.png", "frames": 6 },
    "8": { "file": "raw/row8_pinched.png", "frames": 6 }
  }
}
```
