# Releasing

How versions are numbered, how one is released, and how its installers are tried. What each version brought is in the [changelog](../CHANGELOG.md).

- [Choose the number](#choose-the-number)
- [Release a version](#release-a-version)
- [What the release workflow does](#what-the-release-workflow-does)
- [Try the installers](#try-the-installers)
- [Build installers on your computer](#build-installers-on-your-computer)

## Choose the number

The app follows [Semantic Versioning](https://semver.org), and the header shows the version. Releases are small and frequent: each finished batch of work gets its own, once the owner has tested it.

| Part | Goes up when | Commits since the last tag |
| :---: | :--- | :--- |
| **MAJOR** | People must act after updating, or lose something | One with `!` after its type, or a `BREAKING CHANGE:` footer |
| **MINOR** | There is something new, and all else still works | `feat` |
| **PATCH** | Something that existed works better | `fix`, `perf` |
| No release | Nothing changes for people | `docs`, `test`, `refactor`, `chore` |

- The highest part that applies goes up by one, and the parts after it return to 0.
- **MAJOR** means saved data that needs a migration or that the version before can no longer use, a removed feature, or a change of the settings that stops an installation from working.

## Release a version

1. **Change the version** in these files, update the documents that name it, and commit it alone as `chore(release): vX.Y.Z`. `tests/test_tauri_config.py` fails if one differs.
   - `frontend/package.json` and `frontend/package-lock.json`
   - `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`
   - `src/api/app.py`
2. **Add it to the [changelog](../CHANGELOG.md)**, in the same commit.
3. **Merge into `main`**, and wait for CI to pass. To see whether the installers still build, run **Release Desktop App** by hand with **draft** on, and delete the draft afterwards.
4. **Tag that commit on `main`**, and push the tag:

   ```bash
   git tag -a vX.Y.Z
   git push origin vX.Y.Z
   ```

   The message starts with `Release vX.Y.Z` and says what changed. For a MAJOR version, what to do before updating comes first, also on the page of the release.
5. **[Try the installers](#try-the-installers)** once the release is published.

A pushed tag is never moved, deleted or used again. A faulty release is fixed by the next PATCH.

## What the release workflow does

[`release.yml`](../.github/workflows/release.yml) starts with a version tag:

1. It reads that version's section from [`CHANGELOG.md`](../CHANGELOG.md) with `scripts/release_notes.py` (without its title and day, and with whole GitHub addresses for links to `docs/`), appends the links to the changelog and the installation guide, and prepares one draft of a release. If `CHANGELOG.md` has no section for that version, the job stops before anything is built.
2. It builds the installers on Linux (`ubuntu-24.04`), macOS (`macos-latest`) and Windows (`windows-latest`).
3. It publishes the release when all three have succeeded. If one fails, the draft stays.

Each installer carries the service, frozen by PyInstaller in folder mode (`scripts/build_desktop_backend.py`). Nothing is unpacked at a start, so it answers in about 2 seconds and leaves no temporary files. The workflow starts it once on each system (`scripts/smoke_desktop_backend.py`) before it builds the installer.

## Try the installers

Start **Try the Installers** by hand under **Actions** on GitHub ([`installers.yml`](../.github/workflows/installers.yml)), for the latest release or another one. It costs nothing, takes no key, and can only read releases.

On new computers with Ubuntu, Windows (`.exe` and `.msi`) and macOS, `scripts/check_installers.py`:

- installs the release, with the package manager or the silent mode of the installer
- starts it from the menu, and kills it
- updates to it from the release before, and from `v2.3.0`
- removes it
- on Ubuntu and Windows, looks at the installed window, with an empty database and a stand-in for Gemini

The page of the run has a table with the number of each [app test](app-tests.md#let-github-try-the-installers), and what went wrong. The program refuses a computer where the app is in use.

On Windows, it finds the driver of Edge that fits WebView2, or fetches it from Microsoft. It opens the window to that driver with a policy of the computer, which it removes afterwards.

Fedora (`.rpm`) and the `.AppImage` are not tried. What the first run found is under [Open work](open-work.md#the-installer-test-on-github).

## Build installers on your computer

```bash
.venv/bin/pip install -r requirements-build.txt
npm --prefix frontend run tauri:build
```

This freezes the service, and writes the installers of your system to `src-tauri/target/release/bundle/`. For one kind only, add `-- --bundles deb`.
