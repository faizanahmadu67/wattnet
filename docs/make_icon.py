"""Draws app/icon.png (512x512): a lightning bolt over up and down arrows."""
import struct
import zlib

SIZE = 512
BOLT = [(290, 56), (130, 290), (236, 290), (196, 456), (382, 204), (268, 204)]
UP = [(96, 96), (150, 170), (116, 170), (116, 238), (76, 238), (76, 170), (42, 170)]
DOWN = [(416, 416), (362, 342), (396, 342), (396, 274), (436, 274), (436, 342), (470, 342)]
SHAPES = [(BOLT, (245, 165, 36)), (UP, (169, 139, 255)), (DOWN, (78, 161, 255))]


def inside(x, y, poly):
    hit = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


def pixel(x, y):
    r = 110
    cx, cy = min(max(x, r), SIZE - r), min(max(y, r), SIZE - r)
    if (x - cx) ** 2 + (y - cy) ** 2 > r * r:
        return (0, 0, 0, 0)
    for poly, color in SHAPES:
        if inside(x, y, poly):
            return (*color, 255)
    return (11, 16, 32, 255)


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


raw = b"".join(b"\0" + bytes(c for x in range(SIZE) for c in pixel(x + .5, y + .5)) for y in range(SIZE))
with open("app/icon.png", "wb") as f:
    f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))
