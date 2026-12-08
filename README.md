<p align="center"><img src="docs/logo/banner.svg" alt="ArkMD" width="100%"></p>

<p align="center">
  <a href="https://github.com/cj0r/arkmd/releases/latest"><img src="https://img.shields.io/github/v/release/cj0r/arkmd?style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/cj0r/arkmd/actions/workflows/tests.yml"><img src="https://github.com/cj0r/arkmd/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-blue?style=flat-square" alt="License: GPL-3.0"></a>
</p>

# ArkMD

A lightweight Markdown viewer and editor for **Android, Linux and Windows**. Open a file, read it with Obsidian-style rendering, and switch to an editor with one tap. No vault, no plugins, no account. *Ark* is Danish and Norwegian for "a sheet of paper".

![ArkMD showing its welcome document in the Nordic theme](docs/screenshots/reader-nordic.png)

> [!WARNING]
> ArkMD **opens, edits and saves your Markdown files in place.** Saving overwrites the original: autosave is off unless you turn it on, and the earlier versions ArkMD keeps are a convenience on one device, not a backup. Keep backups of anything you can't afford to lose, and read the [disclaimer](#disclaimer) before you rely on it.

## Features

- **Reader:** colored headings, callouts (including foldable ones), `==highlights==`, `[[wikilinks]]`, `#tags`, task lists you can tick, tables, footnotes, front matter, syntax-highlighted code blocks and Mermaid diagrams that follow the theme.
- **Find and replace:** Ctrl+F searches in reading and editing mode with match case, whole word and regular expression options; Ctrl+H replaces in the editor, and Replace all is one undo step.
- **Editor:** CodeMirror 6 with live Markdown highlighting, including code inside fenced blocks. One tap (or Ctrl+E) switches between reading and editing and keeps your place. A file's line endings are kept.
- **Tabs:** several files open at once, each with its own text, undo history, cursor and scroll position. Close a tab with its ✕, middle-click, Ctrl+W or the Android back button; switch with Ctrl+Tab. Opening a file that is already open switches to its tab.
- **Formatting panel:** a floating bar that inserts headings, bold, italic, strikethrough, highlight, code, links, lists, tasks, quotes, callouts, code blocks, tables and dividers, so you don't need to know the syntax. Applying a format again removes it. The same formats have keyboard shortcuts (Ctrl+1 to 6 for headings, Ctrl+Shift+8 for bullets, and more; F1 lists them), and Tab steps a heading one level deeper or nests a list item.
- **Outline:** a flyout (Ctrl+Shift+O) lists the document's headings and jumps to the one you pick, while reading or editing.
- **Themes:** 46 dark and light themes (15 of them light), starting with the plain Basic Light and Basic Dark, from over 20 families, including Tokyo Night, Catppuccin, Dracula, GitHub, Gruvbox, Solarized, Everforest, Ayu, One Dark Pro and One Light, Night Owl, Nightfox, VS Code Dark+ and Light+, Material, Nord and more, built from each project's published palette. Add your own from a CSS file of color variables.
- **Fonts:** separate reading and editing fonts: the system font, Fira Sans, Atkinson Hyperlegible, Source Serif 4, Lora, iA Writer Quattro, JetBrains Mono and Meslo LG, with sizes from 14 to 28. On Android, text also follows the system font size.
- **Accessible:** WCAG 2.2 AA contrast by default (text colors below 4.5:1 are adjusted in lightness only; the menu switches back to the official colors), visible keyboard focus, labeled controls and keyboard-operable menus.
- **Settings:** one dialog (More > Settings, or Ctrl+,) grouped into Appearance, Editing and saving, Files, Privacy and history, Recent files (desktop), Updates, Keyboard (desktop) and About.
- **Cloud files:** there is no built-in sign-in. On Android the system file picker lists apps such as Google Drive and OneDrive, and on Windows and Linux you open files from the sync folder of their desktop apps.
- **History and recovery:** the previous text of a file is kept each time you save (More > File history…), unsaved work is restored after a crash, Undo and Redo are in the top bar, and Ctrl+Shift+T reopens a closed tab. Everything stays on the device. ArkMD notices when another program changes an open file, and optional autosave is off by default.
- **Welcome tour:** a document built into the app that shows every kind of formatting ArkMD draws, including twelve Mermaid diagrams. It opens on a fresh install and any time from More > Welcome tour or the home screen.
- **Updates:** Check for updates (More > Support, Settings or About) installs a new release in place on Windows and Linux (the packages ask for an administrator password). On Android it hands the update to the store app that installed ArkMD, or downloads the APK and opens Downloads for Android's installer. An optional daily check and optional beta pre-releases (Settings > Updates > Include beta versions) are both off by default.
- **Links and images (Windows and Linux):** images and Markdown files next to the document open from relative paths and `[[wikilinks]]`; `[text](#heading)` jumps within a page. Insert a picture from the formatting panel, by pasting or by dropping a file: it is copied into an `images` folder next to the document.
- **Print, share and export:** Print (Ctrl+P) and Export as HTML from the More menu on desktop. On Android, Print or save as PDF uses the system print dialog, and Share sends the text to another app.
- **File manager:** the Recent files pane (Ctrl+Shift+R) is a small file manager. It lists recent and pinned files with previews and search (the search also looks inside the folders you add: file names, folder paths and text), and shows the folders you add (**Add a folder**) as trees that expand and collapse in place, to any depth, listing Markdown files only (hidden entries are skipped) and reading a folder only when you open it. Click a file to open it as a tab. On Windows and Linux you can **pin the pane** (the pin button in it, or Settings > Recent files) so it stays open beside the document, and **move a file to the Recycle Bin or Trash** from the pane (the bin button on a file, or the Delete key on a file in a folder tree, or the right-click menu of a file or a tab, which share the same entries: Pin to recent files, Copy file path, Show in File Explorer (Open file location on Linux), Rename file and Move to Recycle Bin (Move to Trash on Linux)), after a confirmation; nothing is ever erased permanently, and a file ArkMD was not given access to cannot be moved. On Android the pane lists recent files and folders the same way, opening and saving files through the folder you picked; a file in an added folder can be deleted after a confirmation that says it cannot be undone, and the pane cannot be pinned open.
- **Files:** Open with and Share on Android (saved in place, no storage permission); `.md`, `.markdown`, `.mdown` and `.mkd` file associations on Linux and Windows; the Recent files pane described above (Ctrl+Shift+R); Save as; Rename file; Open file location (desktop) shows a file in your file manager. A second launch adds its file as a tab in the running window, or opens its own window when Allow multiple windows is on in Settings.
- **Small and private:** about 9 MB for Android and 6.5 MB for the Linux packages. It works offline, has no account and collects no data; it contacts GitHub only when you check for updates (releases, and test versions if you switch on Include beta versions).

## Install

Download the file for your platform from the [latest release](https://github.com/cj0r/arkmd/releases/latest). `SHA256SUMS.txt` lists the checksum of each file; [Security](docs/security.md) explains how to check it.

| Platform | File |
|---|---|
| Android 7.0 or newer (arm64) | `ArkMD-<version>-android-arm64.apk` |
| Windows 10 or 11 (64-bit) | `ArkMD_<version>_x64-setup.exe` or `ArkMD_<version>_x64_en-US.msi` |
| Debian, Ubuntu and derivatives | `ArkMD_<version>_amd64.deb` |
| Fedora, openSUSE and derivatives | `ArkMD-<version>-1.x86_64.rpm` |
| Any Linux (x86_64) | `ArkMD_<version>_amd64.AppImage` |
| macOS 10.15 or newer (Intel and Apple Silicon), **experimental and unsupported** | `ArkMD-<version>-macos-universal-experimental.dmg` |

**Android:** open the downloaded file. Android asks once to allow installing from your browser or file manager (Settings > Install unknown apps). Every release is signed with the same key, so a new version installs over the old one and keeps your settings.

**Keeping Android up to date:** ArkMD doesn't install updates itself on Android. Check for updates (More > Support, Settings or About) tells you when a newer version exists. If ArkMD came from F-Droid, Neo Store, Droid-ify or Obtainium, the dialog opens that app at ArkMD so you can update there; otherwise it downloads the file for you and opens Downloads, where you tap the file and choose Install. To have updates fetched in the background, add this repository to [Obtainium](https://obtainium.imranr.dev) (open the link `obtainium://add/https://github.com/cj0r/arkmd` on the phone, or paste `https://github.com/cj0r/arkmd` into Obtainium's Add app screen). Obtainium installs the new APK over the old one, and on recent versions of Android it can do so without asking each time.

**F-Droid repository:** ArkMD also has its own repository for F-Droid, Droid-ify and Neo Store, with the same signed APKs as the releases. Add `https://cj0r.github.io/arkmd/fdroid/repo` to your client (or open the link on the [repository page](https://cj0r.github.io/arkmd/)). Check that the client shows this signing fingerprint before you accept it: `6B:BB:C5:DB:95:A4:2C:2B:E7:5D:58:28:42:03:23:64:AB:E7:D0:11:F3:7B:64:09:3B:2C:B6:DC:7A:0A:2C:72`. The client then keeps ArkMD up to date in the background.

**Windows:** run the installer. The installers aren't code-signed, so Windows SmartScreen may show a warning; choose **More info**, then **Run anyway**.

**macOS (experimental and unsupported):** the macOS build has not been run on a Mac by the maintainer, and it is not signed or notarized by Apple, so macOS blocks it at first. Open the `.dmg`, drag ArkMD to Applications, then open it with right-click > **Open** (on newer macOS versions: **System Settings** > **Privacy & Security** > **Open Anyway**). It has no in-app updater: download new versions from the releases page. Features that rely on desktop integration (file associations, the clipboard picture paste, Show in Finder) may not work. Problems are welcome as [issues](https://github.com/cj0r/arkmd/issues).

**Linux:** install the package with your package manager, for example `sudo apt install ./ArkMD_<version>_amd64.deb` or `sudo dnf install ./ArkMD-<version>-1.x86_64.rpm`. The packages need WebKitGTK 4.1, which the package manager installs. For the AppImage, make it executable (`chmod +x ArkMD_*.AppImage`) and run it; if FUSE 2 isn't installed, start it with `--appimage-extract-and-run`. On Arch-based distributions, use the AppImage or build from source.

More in [Getting started](docs/getting-started.md).

## Code signing policy

The Windows installers are not signed yet. ArkMD has applied for free code signing from [SignPath.io](https://signpath.io) (certificate by [SignPath Foundation](https://signpath.org)). Until it is granted, Windows SmartScreen shows a warning on first run (see Install above), and this section will be updated when signing starts.

Once signing is in place, the Windows installers (`setup.exe` and `.msi`) will be built from this repository on GitHub Actions and signed before release, and each release will need the maintainer's approval in SignPath. Roles: author, reviewer and approver are the maintainer, [cj0r](https://github.com/cj0r); changes from others are reviewed by the maintainer before they are merged.

Privacy: ArkMD does not transfer any information to other networked systems unless you ask it to. The only requests it makes are update checks to GitHub that you start or turn on in Settings, and images from the web that you choose to load. See [Privacy](docs/privacy.md).

## Screenshots

| Editing, with the formatting panel | A light theme |
|---|---|
| ![Editor with the formatting panel, in Gruvbox Dark](docs/screenshots/editor-gruvbox.png) | ![Tables and code in the Basic Light theme](docs/screenshots/reader-basic-light.png) |
| **Editing** (Gruvbox Dark): the floating panel formats the selection. | **Basic Light**: one of 46 themes, dark and light. |

| Outline of the headings | Settings |
|---|---|
| ![The outline flyout, in Catppuccin Mocha](docs/screenshots/outline-catppuccin-mocha.png) | ![The settings dialog, in Everforest Dark](docs/screenshots/settings-everforest.png) |
| **Outline** (Catppuccin Mocha): jump to any heading, while reading or editing. | **Settings** (Everforest Dark): theme, fonts, history and updates in one place. |

## User guide

[Getting started](docs/getting-started.md) · [Reading and editing](docs/reading-and-editing.md) · [Supported Markdown](docs/supported-markdown.md) · [Files and saving](docs/files-and-saving.md) · [Themes and fonts](docs/appearance.md) · [Security](docs/security.md) · [Privacy](docs/privacy.md) · [Troubleshooting](docs/troubleshooting.md)

## Build from source

ArkMD is one [Tauri 2](https://tauri.app) app: a Rust shell in `app/src-tauri/`, a plain JavaScript front end in `app/src/`, and the reader page, themes and fonts in `shared/web/`.

```bash
cd app
npm ci
npm test                 # unit tests
npx tauri dev            # desktop app with live reload
npx tauri build          # installers and packages in app/src-tauri/target/release/bundle/
```

Linux needs `webkit2gtk-4.1`, `libsoup3`, `gtk3`, `librsvg` and `openssl` development packages.

For Android you also need JDK 17, the Android SDK (platform 37 and build-tools 36) and NDK, and the Rust Android target:

```bash
rustup target add aarch64-linux-android
npx tauri android build --apk --split-per-abi --target aarch64
```

Set `NDK_HOME` to the NDK folder. Builds are signed with the key named in the file that `ARKMD_KEYSTORE_PROPS` points to (lines `storeFile`, `storePassword`, `keyAlias`, `keyPassword`); without it the APK is signed with the debug key.

```
app/                 the app: src/ (front end), src-tauri/ (Rust shell, Tauri config, Android project)
shared/web/          reader page, themes.json, fonts, welcome.md (the built-in welcome tour)
tools/               gen_themes.py, build_fonts.py, gen_notices.py, version.py
samples/             feature-tour.md (a document that uses every supported feature), custom-theme.css (an example theme)
```

## Disclaimer

**ArkMD is provided "as is", without warranty of any kind, express or implied.** The [LICENSE](LICENSE) has the full legal text. In plain terms:

- **You use it entirely at your own risk.** The author and contributors accept no responsibility or liability for lost, overwritten, truncated or corrupted files, lost unsaved changes, wrong rendering, exposed information, security incidents or any other damage from using or misusing it.
- **It writes to your files.** Save overwrites the original file, and so does the optional autosave, which is off by default. ArkMD keeps recent earlier versions of a file on the device (file history, which you can switch off), but that is a convenience, not a backup: it can be cleared, it is lost with the app's data, and it doesn't cover a file changed outside ArkMD. Saving rewrites the whole file. On Windows and Linux it writes a temporary file and replaces the original in one step, so a crash or a full disk leaves the old file; on Android, or when the connection to a synced or network folder drops during a save, the file can be left incomplete. Save as writes a copy instead. Keep independent backups of anything you can't afford to lose.
- **ArkMD can delete a file when you ask.** On Windows and Linux, delete asks first and moves the file to the system Recycle Bin or Trash, from where you can restore it; if the system cannot use a bin for that location (a network share, for example), nothing is deleted. On Android, deleting a file inside an added folder deletes it permanently and cannot be undone; ArkMD asks first and says so. Check what you delete before you confirm; an open tab for the file is closed, and its unsaved changes are lost.
- **Unsaved changes can be lost.** Closing a tab or the window asks first. ArkMD saves a draft of unsaved work every few seconds and offers to restore it after a crash, but a draft isn't a saved file, it can be missing if the device fails at the wrong moment, and discarding changes deletes it.
- **ArkMD can change a file you only meant to open.** Files are saved as UTF-8 and a leading byte-order mark is dropped; a file in another encoding (such as Latin-1 or UTF-16) opens only as an unsaved copy, so the original is not changed. A file that mixes line-ending styles is saved with one style. Check the result before you trust it with documents you can't recreate.
- **Review documents before you trust them.** ArkMD turns raw HTML off and opens links in your system browser, but a link can lead somewhere you don't expect, and a document that points to an image on the web makes ArkMD load that image from its server if you choose to load it (images from the web are hidden until you tap Load images, unless you change Settings > Privacy and history > Remote images), like any browser would.
- **Install releases from this repository only,** and check the checksums. The Windows installers aren't code-signed, and on Android you allow installs from your browser or file manager yourself. Securing your device, and following the terms of the services and licenses of anything you open with it, is up to you.
- **ArkMD isn't affiliated with or endorsed by** Obsidian, or by the authors of the themes, fonts and libraries it includes. "Obsidian-style" describes how it looks; names belong to their owners.

It's a hobby project maintained on a best-effort basis, with no guarantee of support or fixes, and it shouldn't be the only safeguard for irreplaceable notes. Report security problems privately, as [SECURITY.md](SECURITY.md) describes, rather than in a public issue.

## AI-assisted development

ArkMD is developed with the help of AI coding tools (Claude). AI-generated code, tests and documentation are reviewed and tested by the maintainer before they're merged, and the maintainer is responsible for everything in a release. Even so, AI-assisted code can contain mistakes that review and testing miss, which is one more reason to follow the disclaimer above: keep backups of your files. ArkMD has been tested on Android (a phone and an emulator), in a Linux container, and on Windows 11 in a virtual machine. Before each release the Windows installer is also installed and started on a Windows runner in GitHub Actions. Screen reader support has been checked with automated accessibility tests only, not with a screen reader such as TalkBack, and the macOS build hasn't been run on a Mac. If you find a bug, please [open an issue](https://github.com/cj0r/arkmd/issues).

## Support the project

If ArkMD is useful to you, you can support its development. Every bit is appreciated.

<p>
  <a href="https://ko-fi.com/cj000r"><img src="https://img.shields.io/badge/Ko--fi-F16061?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support on Ko-fi"></a>
  <a href="https://www.buymeacoffee.com/cj0r"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me a Coffee"></a>
</p>

## Contributing and license

Bug reports and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md), [SUPPORT.md](SUPPORT.md) (what is supported and how releases work), and [SECURITY.md](SECURITY.md) for reporting a security problem privately. What changed in each release is in [CHANGELOG.md](CHANGELOG.md).

ArkMD is free software under the [GNU General Public License v3.0](LICENSE). The components it bundles, including the fonts, are under their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
