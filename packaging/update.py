#!/usr/bin/env python3
"""Update packaging manifests from SHA256SUMS.txt of a GitHub release tag."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = "cj0r/arkmd"
BASE_URL = f"https://github.com/{REPO}"
SEMVER_RE = r"(?:__VERSION__|[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)"
HASH_RE = r"(?:__[A-Z0-9_]+__|[0-9a-fA-F]{64})"


def download_checksums(version: str) -> dict[str, str]:
    tag = f"v{version}"
    with tempfile.TemporaryDirectory() as tmpdir:
        cmd = [
            "gh",
            "release",
            "download",
            tag,
            "-R",
            REPO,
            "-p",
            "SHA256SUMS.txt",
            "-D",
            tmpdir,
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if result.returncode != 0:
            raise RuntimeError(
                f"gh release download failed for {tag}: {result.stderr.strip() or result.stdout.strip()}"
            )
        sums_path = Path(tmpdir) / "SHA256SUMS.txt"
        checksums: dict[str, str] = {}
        for line in sums_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            parts = line.split()
            if len(parts) >= 2 and re.fullmatch(r"[0-9a-fA-F]{64}", parts[0]):
                checksums[parts[1].lstrip("*")] = parts[0].lower()
        return checksums


def sub_checked(pattern: str, repl: str, text: str, path: Path, label: str) -> str:
    new_text, count = re.subn(pattern, repl, text, flags=re.MULTILINE)
    if count == 0:
        raise RuntimeError(f"Pattern not matched ({label}) in {path}")
    return new_text


def update_winget(root: Path, version: str, win_sha: str) -> list[Path]:
    win_asset = f"ArkMD_{version}_x64-setup.exe"
    win_url = f"{BASE_URL}/releases/download/v{version}/{win_asset}"
    rel_url = f"{BASE_URL}/releases/tag/v{version}"
    updated: list[Path] = []

    p_ver = root / "winget" / "cj0r.ArkMD.yaml"
    txt = p_ver.read_text(encoding="utf-8")
    txt = sub_checked(rf"^(PackageVersion:\s*){SEMVER_RE}$", rf"\g<1>{version}", txt, p_ver, "PackageVersion")
    p_ver.write_text(txt, encoding="utf-8")
    updated.append(p_ver)

    p_inst = root / "winget" / "cj0r.ArkMD.installer.yaml"
    txt = p_inst.read_text(encoding="utf-8")
    txt = sub_checked(rf"^(PackageVersion:\s*){SEMVER_RE}$", rf"\g<1>{version}", txt, p_inst, "PackageVersion")
    txt = sub_checked(rf"^(\s*DisplayVersion:\s*){SEMVER_RE}$", rf"\g<1>{version}", txt, p_inst, "DisplayVersion")
    txt = sub_checked(
        r"^(\s*InstallerUrl:\s*)\S+$",
        rf"\g<1>{win_url}",
        txt,
        p_inst,
        "InstallerUrl",
    )
    txt = sub_checked(
        rf"^(\s*InstallerSha256:\s*){HASH_RE}$",
        rf"\g<1>{win_sha.upper()}",
        txt,
        p_inst,
        "InstallerSha256",
    )
    p_inst.write_text(txt, encoding="utf-8")
    updated.append(p_inst)

    p_loc = root / "winget" / "cj0r.ArkMD.locale.en-US.yaml"
    txt = p_loc.read_text(encoding="utf-8")
    txt = sub_checked(rf"^(PackageVersion:\s*){SEMVER_RE}$", rf"\g<1>{version}", txt, p_loc, "PackageVersion")
    txt = sub_checked(
        r"^(ReleaseNotesUrl:\s*)\S+$",
        rf"\g<1>{rel_url}",
        txt,
        p_loc,
        "ReleaseNotesUrl",
    )
    p_loc.write_text(txt, encoding="utf-8")
    updated.append(p_loc)

    return updated


def update_chocolatey(root: Path, version: str, win_sha: str) -> list[Path]:
    win_asset = f"ArkMD_{version}_x64-setup.exe"
    win_url = f"{BASE_URL}/releases/download/v{version}/{win_asset}"
    rel_url = f"{BASE_URL}/releases/tag/v{version}"
    sums_url = f"{BASE_URL}/releases/download/v{version}/SHA256SUMS.txt"
    updated: list[Path] = []

    p_nuspec = root / "chocolatey" / "arkmd.nuspec"
    txt = p_nuspec.read_text(encoding="utf-8")
    txt = sub_checked(rf"(<version>){SEMVER_RE}(</version>)", rf"\g<1>{version}\g<2>", txt, p_nuspec, "version")
    txt = sub_checked(
        r"(<releaseNotes>)[^<]+(</releaseNotes>)",
        rf"\g<1>{rel_url}\g<2>",
        txt,
        p_nuspec,
        "releaseNotes",
    )
    p_nuspec.write_text(txt, encoding="utf-8")
    updated.append(p_nuspec)

    p_inst = root / "chocolatey" / "tools" / "chocolateyinstall.ps1"
    txt = p_inst.read_text(encoding="utf-8")
    txt = sub_checked(
        r"^(\s*url64bit\s*=\s*')[^']+(')$",
        rf"\g<1>{win_url}\g<2>",
        txt,
        p_inst,
        "url64bit",
    )
    txt = sub_checked(
        rf"^(\s*checksum64\s*=\s*'){HASH_RE}(')$",
        rf"\g<1>{win_sha}\g<2>",
        txt,
        p_inst,
        "checksum64",
    )
    p_inst.write_text(txt, encoding="utf-8")
    updated.append(p_inst)

    p_verif = root / "chocolatey" / "tools" / "VERIFICATION.txt"
    txt = p_verif.read_text(encoding="utf-8")
    txt = sub_checked(r"^(\s*- Release:\s*)\S+$", rf"\g<1>{rel_url}", txt, p_verif, "Release")
    txt = sub_checked(r"^(\s*- Installer:\s*)\S+$", rf"\g<1>{win_url}", txt, p_verif, "Installer")
    txt = sub_checked(r"^(\s*- Checksums:\s*)\S+$", rf"\g<1>{sums_url}", txt, p_verif, "Checksums")
    txt = sub_checked(
        rf"^(\s*- Expected SHA-256:\s*){HASH_RE}$",
        rf"\g<1>{win_sha}",
        txt,
        p_verif,
        "Expected SHA-256",
    )
    txt = sub_checked(
        rf"(Get-FileHash -Path )ArkMD_{SEMVER_RE}_x64-setup\.exe( -Algorithm SHA256)",
        rf"\g<1>{win_asset}\g<2>",
        txt,
        p_verif,
        "Get-FileHash",
    )
    p_verif.write_text(txt, encoding="utf-8")
    updated.append(p_verif)

    return updated


def update_scoop(root: Path, version: str, win_sha: str) -> list[Path]:
    win_asset = f"ArkMD_{version}_x64-setup.exe"
    p_scoop = root / "scoop" / "arkmd.json"
    data = json.loads(p_scoop.read_text(encoding="utf-8"))
    data["version"] = version
    data["architecture"]["64bit"]["url"] = f"{BASE_URL}/releases/download/v{version}/{win_asset}#/dl.7z"
    data["architecture"]["64bit"]["hash"] = win_sha
    p_scoop.write_text(json.dumps(data, indent=4) + "\n", encoding="utf-8")
    return [p_scoop]


def update_aur(root: Path, version: str, deb_sha: str) -> list[Path]:
    p_pkg = root / "aur" / "arkmd-bin" / "PKGBUILD"
    txt = p_pkg.read_text(encoding="utf-8")
    old_match = re.search(rf"^pkgver=({SEMVER_RE})$", txt, flags=re.MULTILINE)
    old_ver = old_match.group(1) if old_match else None
    txt = sub_checked(rf"^(pkgver=){SEMVER_RE}$", rf"\g<1>{version}", txt, p_pkg, "pkgver")
    if old_ver != version:
        txt = sub_checked(r"^(pkgrel=)[0-9]+$", r"\g<1>1", txt, p_pkg, "pkgrel")
    txt = sub_checked(
        rf"^(sha256sums=\('){HASH_RE}('\))$",
        rf"\g<1>{deb_sha}\g<2>",
        txt,
        p_pkg,
        "sha256sums",
    )
    p_pkg.write_text(txt, encoding="utf-8")
    return [p_pkg]


def tarball_sha(version: str) -> str:
    """SHA-256 of GitHub's source archive for the tag, which the source package builds from."""
    import hashlib
    import urllib.request
    url = f"https://github.com/cj0r/arkmd/archive/refs/tags/v{version}.tar.gz"
    with urllib.request.urlopen(url, timeout=120) as resp:
        return hashlib.sha256(resp.read()).hexdigest()


def update_aur_source(root: Path, version: str) -> list[Path]:
    """The source-built package: version, release number and the archive's checksum; then both .SRCINFO files."""
    import subprocess
    p_pkg = root / "aur" / "arkmd" / "PKGBUILD"
    txt = p_pkg.read_text(encoding="utf-8")
    old_match = re.search(rf"^pkgver=({SEMVER_RE})$", txt, flags=re.MULTILINE)
    old_ver = old_match.group(1) if old_match else None
    txt = sub_checked(rf"^(pkgver=){SEMVER_RE}$", rf"\g<1>{version}", txt, p_pkg, "pkgver")
    if old_ver != version:
        txt = sub_checked(r"^(pkgrel=)[0-9]+$", r"\g<1>1", txt, p_pkg, "pkgrel")
    txt = sub_checked(rf"^(sha256sums=\('){HASH_RE}('\))$", rf"\g<1>{tarball_sha(version)}\g<2>", txt, p_pkg, "sha256sums")
    p_pkg.write_text(txt, encoding="utf-8")
    bin_pkg = root / "aur" / "arkmd-bin" / "PKGBUILD"
    subprocess.run([sys.executable, str(root / "aur" / "srcinfo.py"), str(p_pkg), str(bin_pkg)], check=True, stdout=subprocess.DEVNULL)
    return [p_pkg, p_pkg.parent / ".SRCINFO", bin_pkg.parent / ".SRCINFO"]


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Update ArkMD packaging manifests from a GitHub release.")
    parser.add_argument("version", help="Release version without leading 'v' (e.g. 1.0.0)")
    args = parser.parse_args(argv)
    version = args.version.lstrip("v")

    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?", version):
        print(f"Invalid version: {version}", file=sys.stderr)
        return 2

    root = Path(__file__).resolve().parent
    checksums = download_checksums(version)

    win_asset = f"ArkMD_{version}_x64-setup.exe"
    deb_asset = f"ArkMD_{version}_amd64.deb"
    missing = [name for name in (win_asset, deb_asset) if name not in checksums]
    if missing:
        print(f"Missing entries in SHA256SUMS.txt for v{version}: {', '.join(missing)}", file=sys.stderr)
        return 1

    win_sha = checksums[win_asset]
    deb_sha = checksums[deb_asset]

    updated: list[Path] = []
    updated.extend(update_winget(root, version, win_sha))
    updated.extend(update_chocolatey(root, version, win_sha))
    updated.extend(update_scoop(root, version, win_sha))
    updated.extend(update_aur(root, version, deb_sha))
    updated.extend(update_aur_source(root, version))

    print(f"Updated {len(updated)} files for v{version}:")
    print(f"  {win_asset}: {win_sha}")
    print(f"  {deb_asset}: {deb_sha}")
    for path in updated:
        print(f"  - {path.relative_to(root)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
