# Packaging

Package manifests for distributing ArkMD releases published at `https://github.com/cj0r/arkmd/releases`.

## Updating manifests for a new release

After a tag `v<version>` and its `SHA256SUMS.txt` are published on GitHub, run:

```sh
python3 update.py <version>
```

The script downloads `SHA256SUMS.txt` for `v<version>` via `gh` and updates versions, download URLs, and SHA-256 hashes across `winget/`, `chocolatey/`, `scoop/`, and `aur/`.

## Channels

### winget (`winget/`)

- **What it is:** Multi-file YAML manifests (`cj0r.ArkMD`, schema `1.10.0`) for the Windows Package Manager community repository (`microsoft/winget-pkgs`), installing the per-user NSIS setup silently with `/S`.
- **Release update:** `python3 update.py <version>` updates `PackageVersion`, `InstallerUrl`, `InstallerSha256` (uppercase), and `ReleaseNotesUrl` in all three YAML files.
- **Submission:**
  1. Copy the three files into a fork of `microsoft/winget-pkgs` at `manifests/c/cj0r/ArkMD/<version>/`.
  2. Validate on Windows with `winget validate manifests/c/cj0r/ArkMD/<version>/`.
  3. Commit to a branch and open a pull request against `microsoft/winget-pkgs` (or submit subsequent versions via `wingetcreate` / `komac`).

### Chocolatey (`chocolatey/`)

- **What it is:** Chocolatey package definition (`arkmd.nuspec`), silent install/uninstall PowerShell scripts (`tools/chocolateyinstall.ps1`, `tools/chocolateyuninstall.ps1`), and `tools/VERIFICATION.txt` pointing to the x64 NSIS setup.
- **Release update:** `python3 update.py <version>` updates `<version>` and `<releaseNotes>` in `arkmd.nuspec`, `url64bit` and `checksum64` in `tools/chocolateyinstall.ps1`, and the URLs and hash in `tools/VERIFICATION.txt`.
- **Submission:**
  1. In `chocolatey/`, build the package on Windows: `choco pack arkmd.nuspec`.
  2. Test install and uninstall locally: `choco install arkmd -s . -y` and `choco uninstall arkmd -y`.
  3. Push to the Chocolatey Community Repository: `choco push arkmd.<version>.nupkg --source https://push.chocolatey.org/`.

### Scoop (`scoop/arkmd.json`)

- **What it is:** Scoop JSON manifest extracting `arkmd.exe` from the x64 NSIS setup (`#/dl.7z`), removing `$PLUGINSDIR` and `uninstall.exe`, and declaring `checkver` (`github`) and `autoupdate` against `SHA256SUMS.txt`.
- **Release update:** `python3 update.py <version>` updates `version`, `architecture.64bit.url`, and `architecture.64bit.hash`. Scoop's own `autoupdate` can also update a bucket automatically from GitHub releases.
- **Submission:**
  - Own bucket: copy `scoop/arkmd.json` into `bucket/arkmd.json` in a Scoop bucket repository and push; users install with `scoop bucket add <name> <repo-url>` and `scoop install arkmd`.
  - Official `ScoopInstaller/Extras` bucket (once inclusion criteria are met): copy to `bucket/arkmd.json` in a fork and open a pull request.

### AUR (`aur/arkmd-bin/` and `aur/arkmd/`)

Two packages, both for x86_64:

- **`arkmd-bin`:** repackages `ArkMD_<version>_amd64.deb` from the release (unpacks its `data.tar.*`, installs `/usr/bin/arkmd`, `/usr/share/applications/ArkMD.desktop` and the hicolor icons). Depends on `webkit2gtk-4.1` and `gtk3`. Quick to build.
- **`arkmd`:** builds from the release source archive (`npm ci`, `npm run build`, `cargo build --release --features tauri/custom-protocol`). The feature flag makes the binary load the bundled page instead of a development server; the Tauri CLI sets it for the release builds. Needs `cargo`, `nodejs` and `npm` to build and takes several minutes. Conflicts with `arkmd-bin`.

Release update: `python3 update.py <version>` rewrites `pkgver`, resets `pkgrel=1`, fills the checksums (the `.deb` for `arkmd-bin`, the tag's source archive for `arkmd`) and regenerates both `.SRCINFO` files with `aur/srcinfo.py`. `srcinfo.py` stands in for `makepkg --printsrcinfo` where makepkg is not installed; run the real command on Arch before the first push and compare.

First submission, per package:

1. Create an AUR account and add an SSH public key to it.
2. `git clone ssh://aur@aur.archlinux.org/<package>.git` (an empty repository for a new name).
3. Copy `PKGBUILD` and `.SRCINFO` into it, build with `makepkg -si` in a clean Arch chroot or container, and fix anything it reports. Run `namcap PKGBUILD` and `namcap` on the built package.
4. Commit and push to `master`. Later releases: run `update.py`, copy the two files, commit, push.

The official Arch repositories (`extra`) need a package maintainer (a Trusted User or developer) to sponsor the package, which in practice follows once the AUR package has users and votes.

## Test results (1.0.0, unsigned installer)

- `winget validate --manifest` passes on the three winget files.
- `winget install --manifest <folder> --silent` downloads the installer, verifies the hash and runs it with `/S`. With an unsigned installer, Windows SmartScreen blocks it ("Windows protected your PC") until the user chooses Run anyway, so a silent install does not finish by itself. A signed installer is required before submitting to winget or Chocolatey.
- After the install the file associations, the uninstall entry and the install folder are correct.
- `winget uninstall` on that install opens the interactive uninstaller instead of running silently: the installer registers only `UninstallString`, not `QuietUninstallString`. Registering `QuietUninstallString` (`"<install folder>\uninstall.exe" /S`) in the installer hook would fix it.
- Not run: `choco pack` and `choco install`, the Scoop manifest, `makepkg` and `namcap` for both AUR packages (no Arch system was available); the `bsdtar` unpacking of the `.deb` in `arkmd-bin` was not run, only its member name (`data.tar.gz`) was checked.

## Review against each channel's current rules and tests on the Windows machine

- **winget:** manifests are on schema 1.28.0 (the latest) with `AppsAndFeaturesEntries` for the registry entry the installer
  writes (`DisplayName` ArkMD, `Publisher` arkmd, `DisplayVersion` as the release); `winget validate` passes. Unsigned installers
  are allowed; the validation pipeline runs a SmartScreen check and a Defender scan, a false positive is appealed with
  Microsoft and re-run by a moderator. The Microsoft CLA must be signed once on the submitting GitHub account. PR title:
  `New package: cj0r.ArkMD version 1.0.0`, path `manifests/c/cj0r/ArkMD/1.0.0/`.
- **Chocolatey:** the nuspec was changed to pass the package validator (a `projectUrl` different from `projectSourceUrl`,
  `packageSourceUrl`, `iconUrl`, `copyright`). The package scanner sends the installer to VirusTotal; a hit on an unsigned
  installer holds the package for a moderator. Tested on the Windows machine with Chocolatey 2.7.5: `choco pack` builds the package, installing from the local folder downloads the installer, the hash matches and the silent install works (the per-user install also works from an elevated `choco`), and `choco uninstall` removes the program, the file associations and the registry entries. The first run of the uninstall failed because the scripts matched installed programs by `ArkMD*` and a second program called `ArkMD Test` was present, so the script refused to guess; the scripts now match the exact name `ArkMD`. Not run: the community repository's own scan and moderation.
- **Scoop:** the installer extracts with 7-Zip the way Scoop does (exit code 0, `arkmd.exe` present, plus `$PLUGINSDIR` and
  `uninstall.exe` that the manifest removes). Own bucket: no gate; the official Extras bucket needs a package request,
  popularity and maintainer approval. Not run: Scoop itself.
- **AppImageHub:** a one-line pull request adds `data/ArkMD` containing the repository URL. The AppImage passes the structural
  checks; it lacks `usr/share/metainfo` (a recommendation) and starts in a dark theme (a warning, because the list expects a
  light default or a theme that follows the system).
- **Obtainium:** `obtainium://add/https://github.com/cj0r/arkmd` works today; the release has exactly one APK, so no filter is needed.
- **Flathub: do not submit the files in `flatpak/`.** Flathub's generative AI policy says manifests must not contain
  AI-generated or AI-assisted content (disclosure does not exempt them) and that AI tools must not open or automate
  submission pull requests or write their commit messages and replies. A Flathub submission would have to be written
  and submitted by hand by the maintainer, and Flathub also expects a longer development history. The files here are
  working notes only.

## Published

- **Scoop bucket:** https://github.com/cj0r/scoop-arkmd (public). Each release: run `python3 update.py <version>`, copy
  `scoop/arkmd.json` to `bucket/arkmd.json` in a clone of that repository, commit and push. Install: `scoop bucket add arkmd
  https://github.com/cj0r/scoop-arkmd`, then `scoop install arkmd/arkmd`. Scoop itself has not been run against it yet.
- **AppImageHub:** pull request https://github.com/AppImage/appimage.github.io/pull/12767 adds `data/ArkMD`. Its automated test
  posts a screenshot or an error; comment `/retest` after a new release.

## Automation
`DISTRIBUTION.md` describes the Distribute workflow that sends each stable release to winget, Chocolatey and the AUR after one approval; the Scoop bucket,
the F-Droid repository, Obtainium and AppImageHub update themselves.
