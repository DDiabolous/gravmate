---
name: gravmate-pet-creator
description: >-
  Create, assemble, validate, and package custom GravMate interactive pet packs (.zip) for
  Antigravity 2.0, including an aligned 8x9 transparent spritesheet, optional 1xN interactive
  action strips, and pet.json. Use when the user asks to create, design, convert, or package a
  GravMate pet or desktop companion (创建/制作/打包 GravMate 宠物、桌宠、宠物包、精灵图).
---

# GravMate Pet Creator

Build a complete, import-ready `<id>-pet.zip` pet pack for GravMate (**Settings → Appearance → Pet Companion → Import Pet (.zip)**).

This skill is self-contained and works with any coding agent. Use your available image generation, file editing, and terminal tools.

## Core Strategy (Do NOT Skip)

Never ask an image model to paint all 72 frames of an `8×9` transparent spritesheet in a single shot — it causes misaligned cells, inconsistent proportions, wrong facing directions, and fake checkerboard backgrounds.

Instead, follow this **4-stage pipeline**:
1. **Character Reference**: Generate 1 crisp chibi character reference sheet first.
2. **Row-by-Row Strips**: Generate each animation row as a separate `1×N` horizontal strip on a flat solid background (chroma green `#00FF00` or pure white `#FFFFFF`), reusing the character reference image.
3. **Deterministic Assembly (`scripts/assemble-sheet.py`)**: Strip background to true alpha, normalize character height across frames, anchor feet to the bottom 5% baseline, center horizontally, assemble the exact `1536×1872` (`192×208` per cell) `spritesheet.webp`, and emit `preview-grid.png`.
4. **QA & Package (`scripts/pack-pet.mjs`)**: Visually inspect `preview-grid.png`, write `pet.json`, validate, and pack `<id>-pet.zip`.

## Facing Iron Rule

Read `references/pet-schema.md` for all 9 rows. Keep these facing rules strict:
- **Rows 0, 1, 3, 4, 5, 6, 7** (`idle`, `walkRight`, `happy`, `wave`, `working`, `sleep`, `angry`): **face RIGHT** (or 3/4 right).
- **Row 2** (`walkLeft`): **face LEFT** — `assemble-sheet.py` can auto-mirror `walkRight` into `walkLeft` with zero inconsistency unless the character has asymmetric props.
- **Row 8** (`pinched` / dragged by mouse): **face FRONT** (centered, never flipped at runtime).

## Workflow

### 1. Define Pet Concept & Metadata
Confirm or derive:
- **`id`**: lowercase kebab-case (`^[a-z0-9._-]{1,64}$`, e.g. `mochi-cat`).
- **`displayName`**: short name shown in Settings (e.g. `年糕猫` / `Mochi`).
- **`kind`**: `"person"` | `"animal"` | `"creature"` | `"robot"`.
- **Optional custom actions** (1–4 fun interactions, e.g. `drink-tea`, `eat-snack`, `headpat`), each with `label`, `icon`, `triggers`, and 2–3 in-character `bubbles`.

### 2. Generate Reference & Action Strips
Read `references/prompt-templates.md` for battle-tested prompts.
- Generate `raw/character-ref.png` first and confirm visual style with the user (or inspect it yourself).
- Generate each row strip (`raw/row0_idle.png`, `raw/row1_walkRight.png`, `raw/row3_happy.png`, `raw/row4_wave.png`, `raw/row5_working.png`, `raw/row6_sleep.png`, `raw/row7_angry.png`, `raw/row8_pinched.png`) using `raw/character-ref.png` as reference.
- Optionally generate custom `1×6` action strips (`raw/action_<id>.png`).
- If no image generation tool is available, ask the user to provide the strip images or an existing `8×9` spritesheet.

### 3. Assemble & Align Spritesheet
Run the bundled Python script (requires `Pillow`: `pip install pillow`):

```bash
python3 scripts/assemble-sheet.py sheet \
  --config <path-to-rows.json> \
  --out <pet-dir>/spritesheet.webp \
  --preview <pet-dir>/preview-grid.png
```

For each custom action strip (`1×N`):

```bash
python3 scripts/assemble-sheet.py strip \
  --input raw/action_drink-tea.png \
  --frames 6 \
  --out <pet-dir>/actions/drink-tea.webp
```

If your environment supports viewing images, inspect `<pet-dir>/preview-grid.png` and verify:
- Every row has clean transparent edges (no background halo).
- Feet stay aligned along the bottom baseline across frames without vertical jitter.
- Facing matches the Facing Iron Rule.

### 4. Write `pet.json` & Package `.zip`
Write `<pet-dir>/pet.json` following `references/pet-schema.md`, then run the zero-dependency packager:

```bash
node scripts/pack-pet.mjs <pet-dir> [output.zip]
```

Report the final `<id>-pet.zip` path and remind the user to import it via **Settings → Appearance → Pet Companion → Import Pet (.zip)**.
