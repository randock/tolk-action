# Tolk Action

Use `randock/tolk-action@v1` to run the pinned Tolk CLI on a repository's own runner.
The commands are `gate` (default), `refresh`, `sync-pr`, `scope-close` and `capture`.
Gate publishes the required commit status `tolk/gate` on the PR head. Its
single comment contains the CLI message, committed drafts and translations,
missing texts and the branch link supplied by the engine. Fork PRs skip before
download and credential use. Waiting leaves the job green. The status is pending
for blocking waits and success for report-only waits.

Connect your repository with the [getting-started guide](docs/getting-started.md).
Look up file formats, configuration defaults, commands and API key permissions in the
[repository and CLI reference](docs/repository-reference.md).

## Install the CLI on macOS or Linux

Run this in a terminal on an Intel or Arm64 Mac, or on x86-64 or Arm64 Linux:

```sh
curl -fsSL https://tolk.nameshift.com/install.sh | sh
```

If the initial download fails, the pipeline may still report success. Check for the
installer’s success message and run `tolk --help`. The installer needs curl and either sha256sum or shasum. It verifies the signed
manifest and the platform binary for CLI v0.5.0, then installs it at
`$HOME/.local/bin/tolk`. Installation runs as your usual user. To put the CLI
on your PATH, add this line to `~/.zshrc` or `~/.bashrc` and run it in your
current shell:

```sh
export PATH="$HOME/.local/bin:$PATH"
tolk --help
```

## CLI v0.5.0 push behavior

A plain `tolk push` now queues scheduled batch work and returns without waiting.
Use `tolk status`, `tolk pull` and `tolk cost --push UUID` to follow it. It refuses
an unavailable batch route before submission and never falls back to direct calls.
`--batch` was removed. Use `tolk push --instant` for immediate direct work; it
warns on stderr before submission. Carbon instant input/output token rates are
twice Carbon batch rates; other direct models have their own prices.

A gate waiting for machine-level texts or a reviewer's now can independently
make shared work urgent at direct prices. Older CLI versions through v0.4.0 keep
their direct-by-default behavior. Check `tolk push --help` before using --instant.
Updating the CLI does not change the engine's provider settings or open its hold.
The Action command interface is unchanged; explicit older CLI versions still work.

## Install the Action

Copy the [workflow files](workflows/) to `.github/workflows/` and set
`TOLK_TOKEN` to an API key with the **Repository sync** permissions. A source key covers
one repository. A project or organisation key can cover several. The CLI sends
the `source` slug from each checkout’s `tolk.yaml` as `Tolk-Source`. The download uses no release
credential. Install your extractor's dependencies before running the Action.
Gate runs on PR changes, including a change of base. Main refreshes with the
previous 50 commits. Close checks out the default branch and reads its own run's
creation time, including on reruns. The templates grant each job its required
permissions. The main job runs sync-pr after refresh. The dispatch workflow also runs it when Tolk sends a delivery.
Enable “Allow GitHub Actions to create and approve pull requests” in the repository's Actions settings.
The runner needs Git, Node and Ruby (including Psych), as provided on GitHub's Ubuntu runners.

Sync checks out the default branch's current tip, pulls the latest catalogue entries,
and builds one signed commit on that tip using GitHub's createCommitOnBranch API.
It updates the sync branch with a lease, opens or updates its PR, and publishes
`tolk/gate` on the signed head. If main already has everything, it closes the open PR.
The default workflow token does not start other workflows on its commits. For
additional required checks, supply a repository-owned GitHub App token using
`github-token`. Only the repository runner receives that credential.

Inputs and defaults are listed in [action.yml](action.yml). `levels` accepts
`en=none,nl=machine`. Set `on-waiting` to `fail` or `report` to override
the base policy, or `comment: false` to publish only the status and annotations.
Outputs are `verdict`, `rule`, JSON `levels` and the distinct ID count for each
answer (`not-pushed`, `behind`, `blocked`, `no-picture`, `not-pulled`, `waiting`).
An offline pass succeeds. If the judging call cannot reach the engine, the
Action publishes an error status. Protect the branch by requiring `tolk/gate`.

## Upload screen pictures

Use a release that includes E5 capture support. Check out the same PR head
used by the gate, run your capture script against mock data, and run the
Action with `command: capture`, `folder` pointing to the images and
`captures.json`, and `mock-data: true`. Give the key the `uploadCaptures` permission.
A nightly main job can use the same command. Keep the capture job separate
from the required gate status and skip PRs from forks before running the
capture script.

## Fixture setup

The fixture and customer repositories use the same workflows and the
same public CLI release. Store the API key as `TOLK_TOKEN` in GitHub Actions secrets. Release
assets are downloaded anonymously. The workflow's own GitHub token reports
the verdict, comment and annotations. The CLI reads the engine settings from
the checked-out configuration.

For a separately authorized private build, the installer can read a step-local
`TOLK_RELEASE_TOKEN` with Contents: read on `randock/tolk-action` only.
The shipped templates omit it. The installer sends this credential only to
the GitHub release API and verifies the same signature and checksums.

## Release

1. Build the CLI using the reviewed Tolk revision and its CLI release candidate
   workflow. Independently reproduce all six binaries and check their SHA-256
   values against the candidate manifest. Review and commit that manifest as
   `checksums/vX.Y.Z.txt` in this Action and pin its version in `action.yml`.
2. Follow the [Tolk CLI release procedure](https://github.com/randock/tolk#reproducing-a-cli-release)
   to sign the manifest on the approved immutable source tag in the private engine repository. The installer checks
   the pinned Cosign v3.1.4 verifier before use, verifies the complete manifest
   against the exact Tolk workflow and version tag with the GitHub Actions issuer,
   then checks the selected binary. Windows on Arm uses the x64 Cosign build
   under emulation and the native arm64 Tolk CLI. Both download routes require
   the signature bundle.
3. After independent review and green CI for the exact Action head, land the
   reviewed PR through the project’s release process. Independently verify the signed
   candidate and inspect the Action repository’s public contents before making
   this repository public. Create a draft GitHub release here at tag `cli-vX.Y.Z`
   on the reviewed revision. Upload the six raw binaries, `SHA256SUMS` and `SHA256SUMS.sigstore.json`
   from the verified build, and record both source revisions and the build run.
   Publish the draft after all eight assets are attached. Download them anonymously,
   verify the bundle and check every pinned digest. GitHub locks assets on publication
   for releases created since immutable releases were enabled. Supersede a bad
   release with a new version. Update the shell installer pins and its commit URL
   alongside the Action pins for each new CLI version.
4. Create the immutable Action release tag (initially `v1.0.0`). Verify the
   release through an authorized consuming repository before updating the
   floating `v1` tag to that same reviewed commit. Use an expected-old-SHA
   lease when moving an existing major tag.

Run `node --test` to exercise the installer, all gate states, annotations,
comment updates and branch deletion without credentials or a remote engine.

Run `node scripts/check-signature.mjs` to verify a published upstream test
manifest and exercise rejection with the real pinned verifier.
