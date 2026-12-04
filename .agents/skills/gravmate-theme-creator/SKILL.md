---
name: gravmate-theme-creator
description: >-
  Create, validate, and package custom GravMate visual theme packs (.zip) for Antigravity 2.0,
  including theme.json, light/dark backgrounds, startup splash media, composer frames/corners,
  and pet bubble styling. Use when the user asks to create, design, convert, or package a
  GravMate theme (创建/制作/打包 GravMate 主题、主题包、壁纸主题).
---

# GravMate Theme Creator

Build a complete, import-ready `<id>-theme.zip` theme pack for GravMate (**Settings → Appearance → Import Theme (.zip)**).

This skill is self-contained and works with any coding agent. Use your available image generation, file editing, and terminal tools.

## Workflow

### 1. Define Theme Direction & Metadata
Confirm or derive from the user's prompt:
- **`id`**: lowercase kebab-case slug (`^[a-z0-9._-]{1,64}$`, e.g. `sakura-dusk`).
- **`displayName`**: short human-readable title (e.g. `樱落暮光` / `Sakura Dusk`).
- **Palette**: 3–4 harmonious accent hex colors plus matched Light & Dark surface tones.
- **Included modules** (all media files are optional; omit unused ones):
  - `bg-light.jpg` & `bg-dark.jpg` (strongly recommended — separate light & dark backgrounds).
  - `splash.jpg` / `splash.mp4` (optional startup splash; or use a builtin preset).
  - `composer-tr.png`, `composer-bl.png` (optional transparent corner stickers) and/or `composer-frame.png` (9-slice frame).
  - `bubble-badge.png` (optional transparent badge pinned to top-right of pet bubbles).

Read `references/theme-schema.md` for exact `theme.json` fields and limits.

### 2. Generate Visual Assets
Read `references/prompt-templates.md` before writing image prompts. Follow these hard rules:
- **Background readability first**: GravMate blends backgrounds with `multiply` (light mode) and `screen` (dark mode). Keep the **center 60% clean, low-contrast, and calm** so code and chat text remain razor sharp; place decorative elements near the corners and edges.
- **No accidental text**: Explicitly forbid text, watermarks, UI chrome, or borders in background and splash prompts.
- **Transparent stickers**: Generate corner stickers and bubble badges on a clean solid background, then strip the background to true alpha transparency (no checkerboard artifacts) and tight-crop before saving as `.png` or `.webp`.
- If no image generation tool is available in your environment, generate a pure-CSS theme (`background.type: "builtin"` or `"none"`, custom `composer.colors`, custom `bubble` palette) or ask the user to supply the image files into the working directory.

### 3. Write `theme.json`
Create a working directory `<theme-id>/` and write `<theme-id>/theme.json` strictly matching `references/theme-schema.md`.
- Always provide both `light*` and `dark*` keys under `bubble` so switching color modes stays legible.
- Keep `background.opacity` balanced (`0.22–0.45` for busy art, `0.60–0.80` for minimalist edge-only art with clean center).

### 4. Validate & Package `.zip`
Run the bundled zero-dependency Node.js packager from the skill directory:

```bash
node scripts/pack-theme.mjs <path-to-theme-dir> [output.zip]
```

The script automatically:
- Validates `theme.json` structure, ID format, and all referenced asset paths.
- Enforces GravMate size limits (`≤ 15 MB` per image, `≤ 50 MB` for splash media).
- Excludes `.DS_Store` and `__MACOSX`, and writes a clean `<id>-theme.zip`.

### 5. Visual QA & Delivery
If your environment supports viewing images, inspect `bg-light.*`, `bg-dark.*`, and any stickers to verify:
- Center area is clean enough for dark text (light mode) and light text (dark mode).
- Stickers have clean transparent edges without white halos.

Report the final `<id>-theme.zip` path and remind the user to import it via **Settings → Appearance → Theme → Import (.zip)**.
