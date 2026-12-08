#!/usr/bin/env python3
"""Write .SRCINFO next to a PKGBUILD (a stand-in for `makepkg --printsrcinfo` where makepkg is not installed).

Handles the simple PKGBUILDs in this folder: one package, plain variables and arrays. Usage: srcinfo.py PKGBUILD..."""
import subprocess
import sys
from pathlib import Path

SCALARS = ["pkgdesc", "pkgver", "pkgrel", "epoch", "url", "install", "changelog"]
ARRAYS = ["arch", "groups", "license", "checkdepends", "makedepends", "depends", "optdepends", "provides", "conflicts",
          "replaces", "noextract", "options", "backup", "source", "sha256sums"]


def values(pkgbuild: Path, name: str) -> list[str]:
    script = f'source "{pkgbuild}" >/dev/null 2>&1; printf "%s\\n" "${{{name}[@]}}"'
    out = subprocess.run(["bash", "-c", script], capture_output=True, text=True, check=True).stdout
    return [line for line in out.split("\n") if line != ""]


def srcinfo(pkgbuild: Path) -> str:
    name = values(pkgbuild, "pkgname")[0]
    lines = [f"pkgbase = {name}"]
    for key in SCALARS:
        for v in values(pkgbuild, key):
            lines.append(f"\t{key} = {v}")
    for key in ARRAYS:
        for v in values(pkgbuild, key):
            lines.append(f"\t{key} = {v}")
    lines += ["", f"pkgname = {name}", ""]
    return "\n".join(lines)


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        p = Path(arg).resolve()
        (p.parent / ".SRCINFO").write_text(srcinfo(p), encoding="utf-8")
        print(f"wrote {p.parent / '.SRCINFO'}")
