# Flatpak / Flathub Packaging Draft

Manifest and submission notes for publishing ArkMD (`io.github.cj0r.ArkMD`) on Flathub.

## 1. Generate offline sources

Flathub builds run with no network access. Two scripts in this folder generate the source lists from the lock files, with
only the Python standard library (no flatpak-builder-tools needed):

```sh
python3 gen_cargo_sources.py ../../app/src-tauri/Cargo.lock    # -> cargo-sources.json (crates.io archives + checksums)
python3 gen_node_sources.py ../../app/package-lock.json        # -> node-sources.json (npm tarballs, Linux packages only)
```

The Rust crates are unpacked into `cargo/vendor` with the checksums Cargo recorded. The npm packages are unpacked into
`app/node_modules` and the build runs `node node_modules/vite/bin/vite.js build` directly, so npm is never called.
`gen_node_sources.py` lists the native optional packages (esbuild, rollup, the Tauri CLI) for Linux only, with
`only-arches` set so x86_64 and aarch64 each get their own. Regenerate both files for every release and commit them with the manifest.

Checked here: the generated Rust list has 568 crates (four sampled checksums matched a fresh download), and the front end
was rebuilt from only the 69 x86_64 packages in `node-sources.json` with the standard Vite build. The Flatpak build
itself has not been run.

Also replace `COMMIT_SHA_OF_V1_0_0` in `io.github.cj0r.ArkMD.yaml` with the commit hash of the target release tag
(`git rev-parse v1.0.0^{commit}`).

## 2. Build and test locally

Install the runtime, SDK, extensions, and `org.flatpak.Builder` from Flathub:

```sh
flatpak install flathub \
  org.gnome.Platform//50 \
  org.gnome.Sdk//50 \
  org.freedesktop.Sdk.Extension.rust-stable//25.08 \
  org.freedesktop.Sdk.Extension.node22//25.08 \
  org.flatpak.Builder
```

Confirm the exact Freedesktop SDK extension branch (`25.08` or matching branch for `org.gnome.Platform//50`) if `flatpak install` reports a different branch.

Build and install locally in user scope:

```sh
flatpak run --command=flathub-build org.flatpak.Builder \
  --install --user \
  build-dir io.github.cj0r.ArkMD.yaml
```

Or with host `flatpak-builder`:

```sh
flatpak-builder --force-clean --user --install --repo=repo \
  build-dir io.github.cj0r.ArkMD.yaml
```

Run the installed Flatpak:

```sh
flatpak run io.github.cj0r.ArkMD
```

Test opening files, relative links and local images, adding a folder, renaming, moving a file to Trash, and clicking external links.

## 3. Lint before submission

Validate the AppStream MetaInfo file, the manifest, and the built OSTree repository:

```sh
appstreamcli validate --pedantic ../linux/io.github.cj0r.ArkMD.metainfo.xml

flatpak run --command=flatpak-builder-lint org.flatpak.Builder \
  appstream ../linux/io.github.cj0r.ArkMD.metainfo.xml

flatpak run --command=flatpak-builder-lint org.flatpak.Builder \
  manifest io.github.cj0r.ArkMD.yaml

flatpak run --command=flatpak-builder-lint org.flatpak.Builder \
  repo repo
```

`flatpak-builder-lint` treats both errors and warnings as fatal in Flathub CI.

## 4. Submit to Flathub (`new-pr` branch flow)

1. Fork `https://github.com/flathub/flathub`.
2. Check out a new branch starting from the `new-pr` branch (not `master`):
   ```sh
   git fetch origin new-pr
   git checkout -b io.github.cj0r.ArkMD origin/new-pr
   ```
3. Copy `io.github.cj0r.ArkMD.yaml`, `cargo-sources.json`, `node-sources.json` (and `io.github.cj0r.ArkMD.metainfo.xml` if it is not yet inside the tagged release) into the root of that branch.
4. Commit and push to the fork, then open a pull request against `flathub/flathub` targeting the `new-pr` branch.
5. Wait for Flathub Bot test builds and human reviewer feedback. Once merged, Flathub creates `https://github.com/flathub/io.github.cj0r.ArkMD` for future updates.
6. Verify ownership of `io.github.cj0r.ArkMD` on Flathub using GitHub account verification for `cj0r`.

## 5. Known blockers and required follow-ups

### Screenshots missing from MetaInfo

`../linux/io.github.cj0r.ArkMD.metainfo.xml` currently has no `<screenshots>` block. Flathub requires `<screenshots>` for graphical apps:

- Direct HTTPS image URLs pinned to a release tag or commit (not a moving branch such as `main`), e.g. `https://raw.githubusercontent.com/cj0r/arkmd/<tag-or-commit>/...`.
- Captured on Linux with native window decorations, rounded corners, and shadows (not maximized), window size at most 1000x700 px (or 2000x1400 px HiDPI), showing real document content.
- At least one English screenshot (3 to 6 recommended), with a one-sentence `<caption>` on each.

### Tauri identifier (`app.arkmd`) vs. Flatpak ID (`io.github.cj0r.ArkMD`)

`app/src-tauri/tauri.conf.json` sets `"identifier": "app.arkmd"`, and `app/src-tauri/src/lib.rs` hardcodes `app.arkmd` when looking up the `multiple-instances` marker under `XDG_CONFIG_HOME`.

- **Data directories:** Inside Flatpak, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, and `XDG_CACHE_HOME` are automatically redirected to `~/.var/app/io.github.cj0r.ArkMD/{config,data,cache}`. Tauri creates an `app.arkmd` subdirectory inside those sandboxed folders (e.g. `~/.var/app/io.github.cj0r.ArkMD/config/app.arkmd`). This works without permission conflicts, though Flatpak data is isolated from non-Flatpak `.deb` or AppImage installs (which use `~/.config/app.arkmd` and `~/.local/share/app.arkmd`).
- **Desktop integration:** `app/src-tauri/linux/arkmd.desktop` sets `StartupWMClass=arkmd`, while the Flatpak desktop entry is `io.github.cj0r.ArkMD.desktop`. Verify on Wayland and X11 that the window icon matches the launcher icon; if Wayland shows a generic icon, the GTK application ID or `StartupWMClass` may need alignment.

### In-app updater must be disabled in Flatpak builds

Flathub manages updates through Flatpak and recommends disabling in-app self-updaters (and Tauri's updater cannot replace read-only `/app/bin/arkmd`).

Current behavior in the codebase (no code was changed in this draft):

- `app/src-tauri/src/lib.rs`: On `#[cfg(desktop)]`, `run()` unconditionally registers `tauri_plugin_updater::Builder::new().build()`, `tauri_plugin_process::init()`, and the `check_beta_update` / `install_beta_update` commands.
- `app/src/platform.js`: `desktopImpl.update` is unconditionally defined on desktop and is only cleared on macOS (`if (isMac) platform.update = null;`).
- `app/src/updates.js`: Pure version/manifest helpers only; does not control whether the desktop updater is enabled.
- `app/src/main.js`: All update UI (`Settings > Updates`, `Check for updates` buttons in Support/About/Settings, the update badge/banner, and automatic update checks) already hides cleanly when `platform.update` is `null`.

Required code change before shipping on Flathub:

1. In `app/src/platform.js`: Set `platform.update = null` when a build-time flag is set (for example `import.meta.env?.VITE_DISABLE_UPDATER === "1"`), or query a small Tauri command that checks `std::env::var_os("FLATPAK_ID").is_some()`.
2. In `app/src-tauri/src/lib.rs`: Skip registering `tauri_plugin_updater` when `std::env::var_os("FLATPAK_ID").is_some()` (or behind a Cargo feature) and make `check_beta_update` / `install_beta_update` return an error when updates are disabled.
3. Pass `VITE_DISABLE_UPDATER: '1'` (or the Cargo feature) in `io.github.cj0r.ArkMD.yaml`.

### Filesystem sandbox and Trash

- The manifest currently requests `--filesystem=home` so relative wikilinks, sibling local images, added folder trees (`tauri-plugin-persisted-scope`), and in-place rename continue working. See comments in `io.github.cj0r.ArkMD.yaml` for the full comparison with portals-only mode.
- Because Flatpak redirects `XDG_DATA_HOME` to `~/.var/app/io.github.cj0r.ArkMD/data`, the Rust `trash` crate moves deleted files into the sandbox's private Trash directory rather than the host file manager's Trash. Moving files to the host Trash from inside Flatpak requires using the `org.freedesktop.portal.Trash` D-Bus portal when `FLATPAK_ID` is set.
