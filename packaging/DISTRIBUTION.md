# Sending a release to the package managers

One workflow, `.github/workflows/distribute.yml`, in the public repository. Nothing here needs a person except one approval click.

```
tag vX.Y.Z  ->  Release workflow  ->  GitHub release, update manifests, F-Droid repo       (already automatic)
                     |
                     +--> Distribute: prepare -> gate (approval) -> winget | Chocolatey | AUR -> summary
```

- **prepare:** only for a stable `X.Y.Z` tag that is a published release with its Windows installer, `.deb` and `SHA256SUMS.txt`; release
  candidates (a `-` in the tag) are skipped. It runs `packaging/update.py` to fill in version, download addresses and checksums, and
  keeps the result as one artifact that every channel uses, so all channels ship identical files.
- **gate:** uses the GitHub environment `distribute`. Add yourself as a required reviewer; each run waits for your approval before anything is published.
- **Dry run:** start the workflow by hand (Actions > Distribute > Run workflow) with the version and "dry run" on (the default). It checks the release,
  fills in the manifests and packs the Chocolatey package, and publishes nothing.

## Already automatic, no job needed
GitHub release files and the in-app update manifests; the own F-Droid repository (`fdroid.yml`); Obtainium and AppImageHub (both read the latest
release). The Scoop bucket `cj0r/scoop-arkmd` updates itself: its Excavator workflow checks for a new release every 4 hours (`checkver` and
`autoupdate` in the manifest) and its CI workflow tests every manifest change on a Windows runner.

## Channels this workflow handles
| Channel | Switch (repository variable) | Secret | Before switching it on |
|---|---|---|---|
| winget | `WINGET_ENABLED` = `true` | `WINGET_TOKEN`: a GitHub token with the `public_repo` scope | The first version must already be merged in microsoft/winget-pkgs (pull request 491938); the action only makes updates. Keep the `cj0r/winget-pkgs` fork. |
| Chocolatey | `CHOCOLATEY_ENABLED` = `true` | `CHOCOLATEY_API_KEY` | The first version pushed by hand and approved. Each version still waits for Chocolatey's moderation. |
| AUR | `AUR_ENABLED` = `true` | `AUR_SSH_PRIVATE_KEY`: an SSH key whose public half is on the AUR account | The AUR account exists, and `arkmd-bin` and `arkmd` have each been created by a first push by hand. The action builds and tests each package in an Arch container before pushing. |

A channel without its variable is skipped, so the workflow is safe to merge before any account exists.

## One-time setup (done by the maintainer in the public repo's Settings)
1. Environments > New environment `distribute` > Required reviewers: yourself.
2. Variables and secrets as in the table, only for channels that are ready. Create them yourself; the keys are never given to anyone else.
3. Run Distribute by hand as a dry run for the current release and read the summary.

## Not in this workflow, on purpose
- **Flathub:** its generative AI policy forbids AI-assisted manifests and AI-opened pull requests; a human submits and maintains it.
- **Microsoft Store:** planned (see `msix/README.md`); add a job when the account and package exist.
- **Google Play:** paused.
- **Release cleanup of old GitHub releases:** a separate, manual step.

## Security
Third-party actions are pinned to full commit hashes (winget-releaser v2, deploy-aur v4.2.0). Tokens have the least scope that works and
live only as repository secrets used by one job each. A push or a secret is never part of a pull request run, and this workflow does not
run from pull requests at all.

## Not tested
The workflow has not run: the public repository does not have it yet (it arrives with the next merge to `main`), the account secrets are not set, and the
third-party actions were not executed. The first dry run will show what needs fixing.
