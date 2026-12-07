#!/usr/bin/env python3
"""
Generate colour schemes for Zenbot Rig (parts + sit-full + 19 expressions) while
preserving skin tones, blush, crisp line art, and white highlights.

Design mirrors DeepSeek whale's multi-scheme model palette:
- aurora  (default, in-place)
- crimson (Neon Crimson #FF2E55)
- claude  (Terracotta   #D97757)
- qwen    (Violet       #7F69F0)
- minimax (Magenta Rose #D92D7A)
- harness (Obsidian     #555555)
- chatgpt (Silver Mono  #303030)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RIG_ROOT = ROOT / "assets" / "characters" / "zenbot" / "rig"
SCHEMES_ROOT = RIG_ROOT / "schemes"

SCHEMES = [
    {
        "id": "crimson",
        "label": "绯红 Neon",
        "accent": "#FF2E55",
        "mode": "hue_map",
        "target_hue_deg": 348.0,
        "hue_span_scale": 0.48,
        "sat_scale": 1.12,
        "val_scale": 0.98,
    },
    {
        "id": "claude",
        "label": "赤陶",
        "accent": "#D97757",
        "mode": "hue_map",
        "target_hue_deg": 18.0,
        "hue_span_scale": 0.42,
        "sat_scale": 0.96,
        "val_scale": 1.00,
    },
    {
        "id": "qwen",
        "label": "紫韵",
        "accent": "#7F69F0",
        "mode": "hue_map",
        "target_hue_deg": 258.0,
        "hue_span_scale": 0.55,
        "sat_scale": 1.06,
        "val_scale": 0.99,
    },
    {
        "id": "minimax",
        "label": "玫红橙",
        "accent": "#D92D7A",
        "mode": "hue_map",
        "target_hue_deg": 328.0,
        "hue_span_scale": 0.52,
        "sat_scale": 1.08,
        "val_scale": 1.00,
    },
    {
        "id": "harness",
        "label": "暗夜纯黑",
        "accent": "#555555",
        "mode": "monochrome",
        "sat_scale": 0.14,
        "val_scale": 0.62,
        "tint_hue_deg": 220.0,
    },
    {
        "id": "chatgpt",
        "label": "银白",
        "accent": "#303030",
        "mode": "monochrome",
        "sat_scale": 0.12,
        "val_scale": 1.06,
        "tint_hue_deg": 210.0,
    },
]


def rgb_to_hsv_np(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    maxc = np.maximum(np.maximum(r, g), b)
    minc = np.minimum(np.minimum(r, g), b)
    v = maxc
    deltac = maxc - minc
    s = np.where(maxc > 1e-6, deltac / np.maximum(maxc, 1e-6), 0.0)

    h = np.zeros_like(maxc)
    mask = deltac > 1e-6
    rc = np.where(mask, (maxc - r) / np.maximum(deltac, 1e-6), 0.0)
    gc = np.where(mask, (maxc - g) / np.maximum(deltac, 1e-6), 0.0)
    bc = np.where(mask, (maxc - b) / np.maximum(deltac, 1e-6), 0.0)

    h = np.where(mask & (r == maxc), bc - gc, h)
    h = np.where(mask & (g == maxc), 2.0 + rc - bc, h)
    h = np.where(mask & (b == maxc), 4.0 + gc - rc, h)
    h = (h / 6.0) % 1.0
    return h, s, v


def hsv_to_rgb_np(h: np.ndarray, s: np.ndarray, v: np.ndarray) -> np.ndarray:
    h6 = (h % 1.0) * 6.0
    i = np.floor(h6).astype(np.int32) % 6
    f = h6 - np.floor(h6)
    p = v * (1.0 - s)
    q = v * (1.0 - f * s)
    t = v * (1.0 - (1.0 - f) * s)

    r = np.choose(i, [v, q, p, p, t, v])
    g = np.choose(i, [t, v, v, q, p, p])
    b = np.choose(i, [p, p, t, v, v, q])
    return np.stack([r, g, b], axis=-1)


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    k = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return k * k * (3.0 - 2.0 * k)


def recolor_image(im: Image.Image, scheme: dict) -> Image.Image:
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    rgb = arr[..., :3] / 255.0
    alpha = arr[..., 3]

    h, s, v = rgb_to_hsv_np(rgb)
    h_deg = h * 360.0

    # Cool blue/cyan/violet accent & hair gradient mask (protects warm skin & blush)
    cool_lo = smoothstep(155.0, 178.0, h_deg)
    cool_hi = 1.0 - smoothstep(295.0, 325.0, h_deg)
    sat_gate = smoothstep(0.08, 0.22, s)
    # Keep very dark outline strokes neutral
    dark_gate = smoothstep(0.14, 0.28, v)
    weight = cool_lo * cool_hi * sat_gate * dark_gate * (alpha > 0).astype(np.float32)

    if scheme["mode"] == "hue_map":
        base_center = 212.0
        target_deg = scheme["target_hue_deg"]
        span = scheme["hue_span_scale"]
        new_h_deg = (target_deg + (h_deg - base_center) * span) % 360.0
        new_h = new_h_deg / 360.0
        new_s = np.clip(s * scheme["sat_scale"], 0.0, 1.0)
        new_v = np.clip(v * scheme["val_scale"], 0.0, 1.0)
    else:
        new_h = np.full_like(h, scheme["tint_hue_deg"] / 360.0)
        new_s = np.clip(s * scheme["sat_scale"], 0.0, 1.0)
        new_v = np.clip(v * scheme["val_scale"], 0.0, 1.0)

    recolored_rgb = hsv_to_rgb_np(new_h, new_s, new_v)
    out_rgb = rgb * (1.0 - weight[..., None]) + recolored_rgb * weight[..., None]

    out = np.empty_like(arr, dtype=np.uint8)
    out[..., :3] = np.clip(np.round(out_rgb * 255.0), 0, 255).astype(np.uint8)
    out[..., 3] = np.clip(np.round(alpha), 0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def main():
    manifest_path = RIG_ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    source_files: set[str] = set()
    for part in manifest.get("parts", []):
        if part.get("file"):
            source_files.add(part["file"])
    for expr in manifest.get("expressions", {}).values():
        if isinstance(expr, dict) and expr.get("file"):
            source_files.add(expr["file"])

    generated = {}
    for scheme in SCHEMES:
        sid = scheme["id"]
        count = 0
        for rel in sorted(source_files):
            src = RIG_ROOT / rel
            if not src.exists():
                raise FileNotFoundError(f"missing source asset: {src}")
            dst = SCHEMES_ROOT / sid / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            im = Image.open(src).convert("RGBA")
            recolor_image(im, scheme).save(dst, "PNG")
            count += 1
        generated[sid] = count

    print(json.dumps({"ok": True, "schemes": generated}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}), file=sys.stderr)
        sys.exit(1)
