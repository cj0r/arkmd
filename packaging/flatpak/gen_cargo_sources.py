#!/usr/bin/env python3
"""Write cargo-sources.json for flatpak-builder from a Cargo.lock (standard library only).

flatpak-builder builds without network access, so every crate is listed as an archive source with the checksum Cargo
already recorded in the lock file, unpacked into cargo/vendor, with the .cargo-checksum.json Cargo expects and a config that
points crates.io at that folder. Only crates.io registry packages are supported (the lock file has no git dependencies).

Usage: gen_cargo_sources.py ../../app/src-tauri/Cargo.lock [-o cargo-sources.json]
"""
import argparse
import json
import sys
import tomllib

REGISTRY = "registry+https://github.com/rust-lang/crates.io-index"


def sources(lock_path: str) -> list[dict]:
    with open(lock_path, "rb") as f:
        packages = tomllib.load(f)["package"]
    out: list[dict] = []
    for p in sorted(packages, key=lambda x: (x["name"], x["version"])):
        src = p.get("source")
        if src is None:                       # the application itself
            continue
        if src != REGISTRY:
            sys.exit(f"unsupported source for {p['name']} {p['version']}: {src}")
        name, version, checksum = p["name"], p["version"], p["checksum"]
        dest = f"cargo/vendor/{name}-{version}"
        out.append({"type": "archive", "archive-type": "tar-gzip",
                    "url": f"https://static.crates.io/crates/{name}/{name}-{version}.crate",
                    "sha256": checksum, "dest": dest})
        out.append({"type": "inline", "contents": json.dumps({"package": checksum, "files": {}}),
                    "dest": dest, "dest-filename": ".cargo-checksum.json"})
    out.append({"type": "inline", "dest": "cargo", "dest-filename": "config.toml",
                "contents": '[source.vendored-sources]\ndirectory = "cargo/vendor"\n\n[source.crates-io]\nreplace-with = "vendored-sources"\n'})
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("lock")
    ap.add_argument("-o", "--output", default="cargo-sources.json")
    args = ap.parse_args()
    entries = sources(args.lock)
    with open(args.output, "w", encoding="utf-8") as f:
        json.dump(entries, f, indent=4)
        f.write("\n")
    print(f"wrote {args.output}: {(len(entries) - 1) // 2} crates")
