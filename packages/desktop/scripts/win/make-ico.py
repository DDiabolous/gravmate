#!/usr/bin/env python3
"""Pack multiple square PNG files into a multi-resolution Windows .ico file."""
import struct
import sys
from pathlib import Path


def png_dimensions(data: bytes) -> tuple[int, int]:
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Not a PNG file")
    w, h = struct.unpack(">II", data[16:24])
    return w, h


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit("Usage: make-ico.py <output.ico> <icon16.png> [icon32.png ...]")
    out_path = Path(sys.argv[1])
    images: list[tuple[int, int, bytes]] = []
    for src in sys.argv[2:]:
        data = Path(src).read_bytes()
        w, h = png_dimensions(data)
        images.append((w, h, data))

    header = struct.pack("<HHH", 0, 1, len(images))
    entries = bytearray()
    offset = 6 + 16 * len(images)
    for w, h, data in images:
        bw = 0 if w >= 256 else w
        bh = 0 if h >= 256 else h
        entries.extend(struct.pack("<BBBBHHII", bw, bh, 0, 0, 1, 32, len(data), offset))
        offset += len(data)

    payload = bytearray(header)
    payload.extend(entries)
    for _, _, data in images:
        payload.extend(data)
    out_path.write_bytes(payload)


if __name__ == "__main__":
    main()
