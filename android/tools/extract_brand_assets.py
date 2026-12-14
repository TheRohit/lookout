#!/usr/bin/env python3
"""Keep the Android brand marks in step with the web dashboard.

The web dashboard embeds every mark in `router/www/icons.js`; that file is the source of truth.
This script reads it and:

  --check   verifies every Simple Icons path and embedded site favicon has a drawable, and that
            every name appears in the Android name maps. Run in CI.
  --write   rewrites the generated `brand_*.xml` and `brandimg_*.png` files.

The small Kotlin maps are intentionally readable and are not rewritten here; the check keeps
them complete when icons.js gains an app. The paths are Simple Icons 16.39.0 (CC0); the PNGs
are the sites' own favicons and remain their owners' trademarks, used only as labels.
"""

from __future__ import annotations

import argparse
import base64
import json
import re
import sys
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


def entries() -> list[tuple[str, str, str]]:
    """(name, kind, payload) for every mark, kind = path | image."""
    apps, brand = parse()
    out: list[tuple[str, str, str]] = []
    seen: set[str] = set()
    for name, value in list(apps.items()) + list(brand.items()):
        key = slug(name)
        if key in seen:
            continue
        if isinstance(value.get("p"), str) and value["p"]:
            out.append((name, "path", value["p"]))
            seen.add(key)
        elif isinstance(value.get("img"), str) and value["img"].startswith("data:image/"):
            out.append((name, "image", value["img"]))
            seen.add(key)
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


def write_assets() -> int:
    DRAWABLE.mkdir(parents=True, exist_ok=True)
    n = 0
    for name, kind, payload in entries():
        if kind == "path":
            (DRAWABLE / f"brand_{slug(name)}.xml").write_text(vector(payload))
        else:
            match = re.match(r"data:image/(\w+);base64,(.*)", payload, re.S)
            if not match:
                continue
            ext = "png" if match.group(1) == "png" else match.group(1)
            (DRAWABLE / f"brandimg_{slug(name)}.{ext}").write_bytes(base64.b64decode(match.group(2)))
        n += 1
    return n


def check() -> int:
    missing_assets: list[str] = []
    missing_maps: list[str] = []
    icons_kt = (BRAND_DIR / "BrandIcons.kt").read_text() if (BRAND_DIR / "BrandIcons.kt").exists() else ""
    images_kt = (BRAND_DIR / "BrandImages.kt").read_text() if (BRAND_DIR / "BrandImages.kt").exists() else ""
    for name, kind, _ in entries():
        file = DRAWABLE / (f"brand_{slug(name)}.xml" if kind == "path" else f"brandimg_{slug(name)}.png")
        if not file.exists():
            missing_assets.append(str(file.relative_to(APP)))
        if f'"{name}"' not in (icons_kt if kind == "path" else images_kt) and not (
            kind == "image" and f'"{name}"' in images_kt
        ):
            # BrandImages is generated for image marks; a path name lives in BrandIcons.
            missing_maps.append(name)
    # The Google G is a hand-authored multi-colour mark, not a Simple Icons path.
    if not (DRAWABLE / "brand_google_g.xml").exists():
        missing_assets.append("app/src/main/res/drawable/brand_google_g.xml")
    if missing_assets:
        print("Missing brand assets:\n  " + "\n  ".join(missing_assets), file=sys.stderr)
    if missing_maps:
        print("Missing brand names in the Android maps:\n  " + "\n  ".join(missing_maps), file=sys.stderr)
    if missing_assets or missing_maps:
        return 1
    print(f"Brand marks: {len(entries())} names, all present")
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