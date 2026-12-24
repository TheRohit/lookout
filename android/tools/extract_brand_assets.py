#!/usr/bin/env python3
"""Keep the Android brand marks in step with the web dashboard.

The web dashboard embeds every mark in `router/www/icons.js`; that file is the source of truth.
This script reads it and:

  --check   verifies every Simple Icons path and embedded site favicon has a drawable whose
            content matches the source, and that every name appears in the Android name maps.
            Run in CI.
  --write   rewrites the generated `brand_*.xml` and `brandimg_*.png` files.

Vector and image marks live in separate namespaces, so an app path named "Airtel" and a brand
favicon named "airtel" both produce their own resource. Case aliases in the same namespace that
carry the same payload collapse to one resource; if two entries share a namespace and slug with
different payloads, the earlier entry (apps before brand) wins, matching the Kotlin maps that point
both names at the same resource.

The paths are Simple Icons 16.39.0 (CC0); the PNGs are the sites' own favicons and remain their
owners' trademarks, used only as labels.
"""

from __future__ import annotations

import argparse
import base64
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]          # repository root
ICONS = ROOT / "router" / "www" / "icons.js"
APP = Path(__file__).resolve().parents[1]            # android/
DRAWABLE = APP / "app" / "src" / "main" / "res" / "drawable"
BRAND_DIR = APP / "app" / "src" / "main" / "java" / "dev" / "rohitm" / "lookout" / "ui" / "brand"


def slug(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")
    if not s or s[0].isdigit():
        s = "x_" + s
    return s


def parse() -> tuple[dict, dict]:
    source = ICONS.read_text()
    apps = json.loads(re.search(r"window\.LOOKOUT_APPS=(\{.*?\});", source, re.S).group(1))
    brand = json.loads(re.search(r"window\.LOOKOUT_BRAND=(\{.*?\});", source, re.S).group(1))
    return apps, brand


def mark(value: dict) -> tuple[str, str] | None:
    if isinstance(value.get("p"), str) and value["p"]:
        return "path", value["p"]
    if isinstance(value.get("img"), str) and value["img"].startswith("data:image/"):
        return "image", value["img"]
    return None


def source_marks() -> list[tuple[str, str, str]]:
    """(name, kind, payload) for every named mark in icons.js, including case aliases."""
    apps, brand = parse()
    out: list[tuple[str, str, str]] = []
    for name, value in list(apps.items()) + list(brand.items()):
        found = mark(value)
        if found is not None:
            out.append((name, found[0], found[1]))
    return out


def entries() -> list[tuple[str, str, str]]:
    """(name, kind, payload) for every unique resource, kind = path | image."""
    out: list[tuple[str, str, str]] = []
    seen: set[tuple[str, str]] = set()
    for name, kind, payload in source_marks():
        key = (kind, slug(name))
        if key in seen:
            continue
        seen.add(key)
        out.append((name, kind, payload))
    return out


def vector(path: str) -> str:
    path = path.replace("&", "&amp;").replace('"', "&quot;")
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="24dp" android:height="24dp"\n'
        '    android:viewportWidth="24" android:viewportHeight="24">\n'
        f'    <path android:fillColor="#FFFFFFFF" android:pathData="{path}"/>\n'
        '</vector>\n'
    )


def image_bytes(payload: str) -> bytes | None:
    match = re.match(r"data:image/(\w+);base64,(.*)", payload, re.S)
    if not match:
        return None
    return base64.b64decode(match.group(2))


def image_ext(payload: str) -> str:
    match = re.match(r"data:image/(\w+);base64,", payload)
    if match is None or match.group(1) == "png":
        return "png"
    return match.group(1)


def file_path(kind: str, name: str, payload: str) -> Path:
    if kind == "path":
        return DRAWABLE / f"brand_{slug(name)}.xml"
    return DRAWABLE / f"brandimg_{slug(name)}.{image_ext(payload)}"


def write_assets() -> int:
    DRAWABLE.mkdir(parents=True, exist_ok=True)
    n = 0
    for name, kind, payload in entries():
        target = file_path(kind, name, payload)
        if kind == "path":
            target.write_text(vector(payload))
        else:
            data = image_bytes(payload)
            if data is None:
                continue
            target.write_bytes(data)
        n += 1
    return n


def check() -> int:
    missing_assets: list[str] = []
    outdated_assets: list[str] = []
    missing_maps: list[str] = []
    icons_path = BRAND_DIR / "BrandIcons.kt"
    images_path = BRAND_DIR / "BrandImages.kt"
    icons_kt = icons_path.read_text() if icons_path.exists() else ""
    images_kt = images_path.read_text() if images_path.exists() else ""
    entries_list = entries()
    for name, kind, payload in entries_list:
        file = file_path(kind, name, payload)
        rel = str(file.relative_to(APP))
        if not file.exists():
            missing_assets.append(rel)
        elif kind == "path":
            if file.read_text() != vector(payload):
                outdated_assets.append(rel)
        else:
            expected = image_bytes(payload)
            if expected is None or file.read_bytes() != expected:
                outdated_assets.append(rel)
    icon_keys = set(re.findall(r'"([^"]+)" to R\.drawable', icons_kt))
    image_keys = set(re.findall(r'"([^"]+)" to R\.drawable', images_kt))
    icon_keys_folded = {k.casefold() for k in icon_keys}
    image_keys_folded = {k.casefold() for k in image_keys}
    for name, kind, _ in source_marks():
        known = icon_keys_folded if kind == "path" else image_keys_folded
        if name.casefold() not in known and name not in missing_maps:
            missing_maps.append(name)
    # The Google G is a hand-authored multi-colour mark, not a Simple Icons path.
    if not (DRAWABLE / "brand_google_g.xml").exists():
        missing_assets.append("app/src/main/res/drawable/brand_google_g.xml")
    if missing_assets:
        print("Missing brand assets:\n  " + "\n  ".join(missing_assets), file=sys.stderr)
    if outdated_assets:
        print(
            "Brand assets out of date with icons.js (run --write):\n  " + "\n  ".join(outdated_assets),
            file=sys.stderr,
        )
    if missing_maps:
        print("Missing brand names in the Android maps:\n  " + "\n  ".join(missing_maps), file=sys.stderr)
    if missing_assets or outdated_assets or missing_maps:
        return 1
    counts = Counter(kind for _, kind, _ in entries_list)
    print(
        f"Brand marks: {counts['path']} Simple Icons paths, {counts['image']} images, "
        "all present and matching icons.js"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--write", action="store_true", help="rewrite the drawables from icons.js")
    group.add_argument("--check", action="store_true", help="verify assets and name maps (default)")
    args = parser.parse_args()
    if args.write:
        print(f"Wrote {write_assets()} brand marks")
        return 0
    return check()


if __name__ == "__main__":
    raise SystemExit(main())
