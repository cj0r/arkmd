#!/usr/bin/env python3
"""Write node-sources.json for flatpak-builder from an npm package-lock.json (lockfile version 2 or 3, standard library only).

The build has no network access, so each package in the lock file is an archive source with the integrity hash the lock
records, unpacked straight into app/node_modules/<path> (the lock file gives the exact tree). The build then runs the
front-end build tool directly (`node node_modules/vite/bin/vite.js build`) and never calls npm. Platform-specific
optional packages (native binaries for esbuild, rollup and so on) are listed for Linux only, with the matching
architecture so flatpak-builder fetches the right one on x86_64 and aarch64.

Usage: gen_node_sources.py ../../app/package-lock.json [-o node-sources.json] [--prefix app]
"""
import argparse
import base64
import json
import sys

ARCH = {"x64": "x86_64", "arm64": "aarch64"}


def sources(lock_path: str, prefix: str) -> list[dict]:
    with open(lock_path, encoding="utf-8") as f:
        lock = json.load(f)
    if lock.get("lockfileVersion", 0) < 2:
        sys.exit("the lock file needs lockfileVersion 2 or 3")
    out = []
    for path, p in sorted(lock["packages"].items()):
        if not path or p.get("link"):
            continue
        if "os" in p and "linux" not in p["os"]:
            continue
        if "libc" in p and "glibc" not in p["libc"]:
            continue
        cpus = p.get("cpu")
        if cpus and not any(c in ARCH for c in cpus):
            continue
        url, integrity = p.get("resolved"), p.get("integrity", "")
        if not url or not integrity.startswith("sha512-"):
            sys.exit(f"{path}: needs a resolved URL and a sha512 integrity value")
        entry = {"type": "archive", "archive-type": "tar-gzip", "url": url,
                 "sha512": base64.b64decode(integrity[7:]).hex(), "strip-components": 1,
                 "dest": f"{prefix}/{path}"}
        if cpus:
            entry["only-arches"] = sorted({ARCH[c] for c in cpus if c in ARCH})
        out.append(entry)
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("lock")
    ap.add_argument("-o", "--output", default="node-sources.json")
    ap.add_argument("--prefix", default="app")
    args = ap.parse_args()
    entries = sources(args.lock, args.prefix)
    with open(args.output, "w", encoding="utf-8") as f:
        json.dump(entries, f, indent=4)
        f.write("\n")
    print(f"wrote {args.output}: {len(entries)} packages")
