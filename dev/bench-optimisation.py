#!/usr/bin/env python3
"""Measure a Lookout checkout: python3 dev/bench-optimisation.py [--checkout PATH].

Use a built lookout-test image (24.10.4 by default). Pass an unchanged checkout
for the baseline, then the candidate checkout; keep the image and host fixed.
"""

import argparse
from collections import Counter
import gzip
import json
import os
from pathlib import Path
import re
import shutil
import statistics
import subprocess
from tempfile import TemporaryDirectory
import time


HERE = Path(__file__).resolve().parent


def measure(args):
    root = args.checkout.resolve()
    platform = subprocess.check_output(
        ["docker", "image", "inspect", args.image, "--format", "{{.Os}}/{{.Architecture}}"],
        text=True,
    ).strip()
    container = [
        "docker", "run", "--rm", "--init", "--platform", platform, "-v", f"{root}:/src:ro",
        "-v", f"{HERE}:/bench:ro", "-w", "/src", args.image,
    ]
    cases = {"stock": "generic/jio-pppoe", "airtel": "airtel-real"}
    results = {"image": args.image, "replay": {}}
    with TemporaryDirectory() as temp:
        for case, fixture in cases.items():
            for pace, ticks in (("active", 30), ("idle", 6)):
                result = subprocess.check_output(
                    container + ["lua", "/bench/bench-optimisation.lua", "replay", fixture, pace, str(ticks)],
                    text=True,
                )
                counts = Counter(line.split(maxsplit=1)[0] for line in result.splitlines() if line)
                results["replay"][f"{case}_{pace}"] = {
                    "scheduled_ticks_per_minute": ticks,
                    "shellouts": sum(counts[k] for k in ("cmd", "miss-cmd", "exec")),
                    "iw_station_reads": sum("_station_dump" in line for line in result.splitlines()),
                    "hostapd_client_reads": sum("get_clients" in line for line in result.splitlines()),
                    "uci_topology_reads": sum(
                        re.search(r"uci_-q_show_(firewall|dhcp)$", line) is not None
                        for line in result.splitlines()
                    ),
                }
        lua = os.environ.get("LUA", "lua5.1")
        results["lua"] = subprocess.check_output([lua, "-v"], stderr=subprocess.STDOUT, text=True).strip()
        results["cpu"] = subprocess.check_output(
            [lua, str(HERE / "bench-optimisation.lua"), "cpu"], cwd=root, text=True,
        ).splitlines()
        results["state_polls"] = subprocess.check_output(
            container + ["lua", "/bench/bench-optimisation.lua", "poll"], text=True,
        ).strip()
        samples = []
        for _ in range(5):
            dest = Path(temp) / "stage"
            start = time.perf_counter()
            subprocess.run(["sh", "packaging/stage.sh", "airtel-aot5222zy", str(dest)], cwd=root, check=True)
            samples.append((time.perf_counter() - start) * 1000)
            shutil.rmtree(dest)
        results["stage_median_ms"] = round(statistics.median(samples), 2)
    www = root / "router/www"
    html = (www / "index.html").read_bytes()
    eager, deferred = set(), set()
    for attr, path in re.findall(rb'(src|href|data-src|data-href)="([a-zA-Z0-9_.-]+\.(?:js|css))(?:\?[^"]*)?"', html):
        (deferred if attr.startswith(b"data-") else eager).add(path.decode())
    def sizes(files):
        return {"raw": sum(map(len, files)), "gzip": sum(len(gzip.compress(b, mtime=0)) for b in files)}
    results["dashboard"] = {
        "eager": sizes([html] + [(www / name).read_bytes() for name in sorted(eager)]),
        "deferred": sizes([(www / name).read_bytes() for name in sorted(deferred - eager)]),
    }
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkout", type=Path, default=HERE.parent)
    parser.add_argument("--image", default="lookout-test:24.10.4")
    print(json.dumps(measure(parser.parse_args()), indent=2))
