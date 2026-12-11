#!/usr/bin/env python3
"""Reproducible benchmark runner for Lookout optimizations.

Usage:
  python3 dev/bench-optimisation.py --checkout /path/to/repo [--out results.json]
"""
import argparse
import gzip
import json
import os
import re
import statistics
import subprocess
import sys
import tempfile
import time


def run_cmd(cmd, cwd=None, env=None):
    p = subprocess.run(cmd, cwd=cwd, env=env, text=True, capture_output=True)
    if p.returncode != 0:
        raise RuntimeError(f"Command failed ({p.returncode}): {' '.join(cmd)}\n{p.stderr}\n{p.stdout}")
    return p.stdout


def measure_assets(checkout):
    www = os.path.join(checkout, "router", "www")
    idx_path = os.path.join(www, "index.html")
    with open(idx_path, "rb") as f:
        html = f.read()
    text = html.decode("utf-8")

    # Eager local scripts and stylesheets referenced directly in index.html
    # (scripts inside <template> are deferred/lazy-loaded, not fetched on cold load)
    eager_text = re.sub(r'<template\b[^>]*>.*?</template>', '', text, flags=re.S)
    eager = []
    for m in re.finditer(r'<script\b[^>]*\bsrc="([^"]+)"', eager_text):
        src = m.group(1).split("?")[0]
        if not src.startswith(("http://", "https://", "//")):
            eager.append(src)
    for m in re.finditer(r'<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"', eager_text):
        href = m.group(1).split("?")[0]
        if not href.startswith(("http://", "https://", "//")):
            eager.append(href)
    for m in re.finditer(r'<link\b[^>]*\bhref="([^"]+)"[^>]*\brel="stylesheet"', eager_text):
        href = m.group(1).split("?")[0]
        if not href.startswith(("http://", "https://", "//")) and href not in eager:
            eager.append(href)

    raw_total = len(html)
    gz_total = len(gzip.compress(html))
    seen = set()
    for rel in eager:
        if rel in seen:
            continue
        seen.add(rel)
        p = os.path.join(www, rel)
        if os.path.isfile(p):
            with open(p, "rb") as f:
                data = f.read()
            raw_total += len(data)
            gz_total += len(gzip.compress(data))

    # Deferred view scripts (local .js files in www/ not in eager, excluding setup.js and jsqr)
    all_js = sorted(
        f for f in os.listdir(www)
        if f.endswith(".js") and f not in seen and f not in ("setup.js", "jsqr-1.4.0.min.js")
    )
    def_raw = 0
    def_gz = 0
    for rel in all_js:
        with open(os.path.join(www, rel), "rb") as f:
            data = f.read()
        def_raw += len(data)
        def_gz += len(gzip.compress(data))

    return {
        "eager_count": len(seen),
        "cold_raw_bytes": raw_total,
        "cold_gz_bytes": gz_total,
        "deferred_scripts": all_js,
        "deferred_raw_bytes": def_raw,
        "deferred_gz_bytes": def_gz,
    }


def measure_stage(checkout, runs=10):
    stage = os.path.join(checkout, "packaging", "stage.sh")
    times = []
    for _ in range(runs):
        with tempfile.TemporaryDirectory() as td:
            t0 = time.perf_counter()
            run_cmd(["sh", stage, "airtel-aot5222zy", td], cwd=checkout)
            times.append((time.perf_counter() - t0) * 1000.0)
    return {
        "stage_airtel_median_ms": round(statistics.median(times), 2),
        "stage_airtel_min_ms": round(min(times), 2),
    }


def measure_cpu(checkout, bench_lua):
    out = run_cmd(["lua5.1", bench_lua, "cpu", checkout])
    res = {}
    for line in out.strip().splitlines():
        parts = line.split()
        if len(parts) == 4:
            k, med, p95, kb = parts
            res[k] = {"median_ms": float(med), "p95_ms": float(p95), "heap_delta_kb": float(kb)}
    return res


def measure_replay(checkout, bench_lua, image):
    res = {}
    cases = [
        ("stock_active", "tests/fixtures/generic/jio-pppoe", "active"),
        ("stock_idle", "tests/fixtures/generic/jio-pppoe", "idle"),
        ("airtel_active", "tests/fixtures/airtel-real", "active"),
        ("airtel_idle", "tests/fixtures/airtel-real", "idle"),
    ]
    for name, fx, mode in cases:
        sh_cmd = (
            f"t=$(mktemp -d) && mkdir -p \"$t/base/data\" \"$t/run\" && "
            f"cp -R /src/{fx}/data/. \"$t/base/data/\" 2>/dev/null || true; "
            f"cp -R /src/{fx}/run/. \"$t/run/\" 2>/dev/null || true; "
            f"TZ=IST-5:30 LOOKOUT_REPLAY=/src/{fx} LOOKOUT_BASE=\"$t/base\" LOOKOUT_RUN=\"$t/run\" "
            f"lua /bench.lua replay /src /src/{fx} {mode}"
        )
        cmd = [
            "docker", "run", "--rm", "--platform", "linux/aarch64_generic",
            "-v", f"{checkout}:/src:ro",
            "-v", f"{bench_lua}:/bench.lua:ro",
            "-w", "/src",
            image,
            "sh", "-c", sh_cmd,
        ]
        out = run_cmd(cmd)
        for line in out.strip().splitlines():
            if line.startswith("replay "):
                _, tot, uci, wifi = line.split()
                res[name] = {"total": int(tot), "uci_fw_dhcp": int(uci), "wifi_sta": int(wifi)}
    return res


def measure_viewer(checkout, bench_lua, image):
    cmd = [
        "docker", "run", "--rm", "--platform", "linux/aarch64_generic",
        "-v", f"{checkout}:/src:ro",
        "-v", f"{bench_lua}:/bench.lua:ro",
        "-w", "/src",
        image,
        "lua", "/bench.lua", "viewer", "/src",
    ]
    out = run_cmd(cmd)
    for line in out.strip().splitlines():
        if line.startswith("viewer_writes "):
            return int(line.split()[1])
    raise RuntimeError(f"Unexpected viewer output: {out}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--checkout", default=".")
    ap.add_argument("--image", default="lookout-test:24.10.4")
    ap.add_argument("--out", default=None)
    ap.add_argument("--skip-docker", action="store_true")
    args = ap.parse_args()

    checkout = os.path.abspath(args.checkout)
    bench_lua = os.path.abspath(os.path.join(os.path.dirname(__file__), "bench-optimisation.lua"))

    rev = run_cmd(["git", "rev-parse", "--short", "HEAD"], cwd=checkout).strip()
    data = {
        "rev": rev,
        "assets": measure_assets(checkout),
        "stage": measure_stage(checkout),
        "cpu": measure_cpu(checkout, bench_lua),
    }
    if not args.skip_docker:
        data["replay"] = measure_replay(checkout, bench_lua, args.image)
        data["viewer_writes_per_min"] = measure_viewer(checkout, bench_lua, args.image)

    js = json.dumps(data, indent=2)
    if args.out:
        with open(args.out, "w") as f:
            f.write(js + "\n")
    print(js)


if __name__ == "__main__":
    main()
