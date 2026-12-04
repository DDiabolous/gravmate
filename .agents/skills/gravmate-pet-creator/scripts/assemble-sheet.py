#!/usr/bin/env python3
"""
Assemble & normalize GravMate pet spritesheets (8x9) and custom action strips (1xN).
Requires Pillow: pip install pillow

Usage:
  python3 assemble-sheet.py sheet --config rows.json --out spritesheet.webp [--preview preview-grid.png]
  python3 assemble-sheet.py strip --input raw.png --frames 6 --out actions/drink-tea.webp
"""
import argparse
import json
import os
import sys
from collections import deque

try:
    from PIL import Image, ImageDraw, ImageOps
except ImportError:
    print("Error: Pillow is required. Install it with: pip install pillow", file=sys.stderr)
    sys.exit(1)

COLS = 8
ROWS = 9
ROW_NAMES = ["idle", "walkRight", "walkLeft", "happy", "wave", "working", "sleep", "angry", "pinched"]


def remove_solid_bg(img: Image.Image, tolerance: int = 42) -> Image.Image:
    """Flood-fill background removal from the 4 corners, preserving interior pixels."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    # If image already has substantial transparency, keep existing alpha
    transparent_corners = sum(1 for (x, y) in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)] if px[x, y][3] < 20)
    if transparent_corners >= 3:
        return rgba

    # Sample corner background color (average of opaque corners)
    samples = [px[x, y][:3] for (x, y) in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]]
    bg_r = sum(c[0] for c in samples) // len(samples)
    bg_g = sum(c[1] for c in samples) // len(samples)
    bg_b = sum(c[2] for c in samples) // len(samples)

    visited = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.append((x, 0))
        q.append((x, h - 1))
    for y in range(h):
        q.append((0, y))
        q.append((w - 1, y))

    tol_sq = tolerance * tolerance * 3
    while q:
        x, y = q.popleft()
        idx = y * w + x
        if visited[idx]:
            continue
        r, g, b, a = px[x, y]
        dr, dg, db = r - bg_r, g - bg_g, b - bg_b
        if a < 20 or (dr * dr + dg * dg + db * db) <= tol_sq:
            visited[idx] = 1
            px[x, y] = (0, 0, 0, 0)
            if x > 0:
                q.append((x - 1, y))
            if x + 1 < w:
                q.append((x + 1, y))
            if y > 0:
                q.append((x, y - 1))
            if y + 1 < h:
                q.append((x, y + 1))

    # Mild green-spill suppression on semi-edge pixels if background was chroma green
    if bg_g > 180 and bg_r < 90 and bg_b < 90:
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a > 0 and g > max(r, b) + 35:
                    px[x, y] = (r, max(r, b), b, a)

    return rgba


def slice_strip(img: Image.Image, frames: int, tolerance: int) -> list[Image.Image]:
    clean = remove_solid_bg(img, tolerance)
    w, h = clean.size
    step = w / frames
    out = []
    for i in range(frames):
        x0 = round(i * step)
        x1 = round((i + 1) * step)
        cell = clean.crop((x0, 0, x1, h))
        out.append(cell)
    return out


def normalize_frame(frame: Image.Image, cell_w: int, cell_h: int, target_fill: float = 0.84, bottom_margin: float = 0.05) -> Image.Image:
    """Crop to character bounding box, scale uniformly, align feet to bottom baseline, center X."""
    canvas = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    bbox = frame.getbbox()
    if not bbox:
        return canvas
    cropped = frame.crop(bbox)
    cw, ch = cropped.size
    max_w = cell_w * 0.90
    max_h = cell_h * target_fill
    scale = min(max_w / max(1, cw), max_h / max(1, ch))
    nw = max(1, round(cw * scale))
    nh = max(1, round(ch * scale))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    dx = (cell_w - nw) // 2
    dy = cell_h - round(cell_h * bottom_margin) - nh
    dy = max(0, min(cell_h - nh, dy))
    canvas.paste(resized, (dx, dy), resized)
    return canvas


def build_sheet(config_path: str, out_path: str, preview_path: str | None, tolerance: int) -> None:
    base_dir = os.path.dirname(os.path.abspath(config_path))
    with open(config_path, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    cell_w = int(cfg.get("cellWidth", 192))
    cell_h = int(cfg.get("cellHeight", 208))
    rows_cfg = cfg.get("rows", {})

    sheet = Image.new("RGBA", (cell_w * COLS, cell_h * ROWS), (0, 0, 0, 0))
    row_frames: dict[int, list[Image.Image]] = {}

    for r in range(ROWS):
        spec = rows_cfg.get(str(r))
        if not spec:
            continue
        if "mirrorFrom" in spec:
            continue
        src_path = os.path.join(base_dir, spec["file"])
        frames = min(COLS, max(1, int(spec.get("frames", 6))))
        img = Image.open(src_path)
        raw_frames = slice_strip(img, frames, tolerance)
        norm = [normalize_frame(fr, cell_w, cell_h) for fr in raw_frames]
        row_frames[r] = norm

    # Resolve mirrorFrom rows (e.g., Row 2 walkLeft mirrored from Row 1 walkRight)
    for r in range(ROWS):
        spec = rows_cfg.get(str(r))
        if spec and "mirrorFrom" in spec:
            src_row = int(spec["mirrorFrom"])
            if src_row in row_frames:
                row_frames[r] = [ImageOps.mirror(fr) for fr in row_frames[src_row]]

    for r, frames in row_frames.items():
        for c, fr in enumerate(frames[:COLS]):
            sheet.paste(fr, (c * cell_w, r * cell_h), fr)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    save_kwargs = {"quality": 92, "method": 6} if out_path.lower().endswith(".webp") else {}
    sheet.save(out_path, **save_kwargs)
    print(f"OK: assembled {sheet.size[0]}x{sheet.size[1]} spritesheet -> {out_path}")

    if preview_path:
        bg = Image.new("RGBA", sheet.size, (26, 28, 38, 255))
        bg.alpha_composite(sheet)
        draw = ImageDraw.Draw(bg)
        for r in range(ROWS):
            y = r * cell_h
            draw.line([(0, y), (sheet.size[0], y)], fill=(120, 130, 160, 180), width=1)
            baseline = y + cell_h - round(cell_h * 0.05)
            draw.line([(0, baseline), (sheet.size[0], baseline)], fill=(52, 211, 153, 140), width=1)
            draw.text((6, y + 4), f"R{r} {ROW_NAMES[r]}", fill=(255, 255, 255, 220))
        for c in range(1, COLS):
            x = c * cell_w
            draw.line([(x, 0), (x, sheet.size[1])], fill=(120, 130, 160, 120), width=1)
        os.makedirs(os.path.dirname(os.path.abspath(preview_path)), exist_ok=True)
        bg.save(preview_path)
        print(f"OK: saved QA preview grid -> {preview_path}")


def build_strip(input_path: str, frames: int, out_path: str, cell_w: int, cell_h: int, tolerance: int) -> None:
    img = Image.open(input_path)
    raw = slice_strip(img, frames, tolerance)
    strip = Image.new("RGBA", (cell_w * frames, cell_h), (0, 0, 0, 0))
    for i, fr in enumerate(raw):
        norm = normalize_frame(fr, cell_w, cell_h)
        strip.paste(norm, (i * cell_w, 0), norm)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    save_kwargs = {"quality": 92, "method": 6} if out_path.lower().endswith(".webp") else {}
    strip.save(out_path, **save_kwargs)
    print(f"OK: normalized 1x{frames} strip ({strip.size[0]}x{strip.size[1]}) -> {out_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="GravMate pet spritesheet assembler")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_sheet = sub.add_parser("sheet", help="Assemble 8x9 spritesheet from rows.json")
    p_sheet.add_argument("--config", required=True)
    p_sheet.add_argument("--out", required=True)
    p_sheet.add_argument("--preview", default=None)
    p_sheet.add_argument("--tolerance", type=int, default=42)

    p_strip = sub.add_parser("strip", help="Normalize a single 1xN action strip")
    p_strip.add_argument("--input", required=True)
    p_strip.add_argument("--frames", type=int, required=True)
    p_strip.add_argument("--out", required=True)
    p_strip.add_argument("--cell-width", type=int, default=192)
    p_strip.add_argument("--cell-height", type=int, default=208)
    p_strip.add_argument("--tolerance", type=int, default=42)

    args = parser.parse_args()
    if args.cmd == "sheet":
        build_sheet(args.config, args.out, args.preview, args.tolerance)
    else:
        build_strip(args.input, args.frames, args.out, args.cell_width, args.cell_height, args.tolerance)


if __name__ == "__main__":
    main()
