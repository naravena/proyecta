# Proyecta

Windows-first, offline church presentation software written in Rust. This is an early prototype inspired by the OpenLP workflows selected for the MVP; it is not a complete OpenLP replacement yet.

## Current prototype

- Local song library with title/author/lyric search, editable lyrics and chords.
- Blank paragraphs split lyrics into slides; slide text and order can be edited manually.
- Service creation, open/save as `.lumen`, repeated songs, custom text slides, reorder and private notes.
- Independent preview and live state, keyboard navigation, black screen, alert destinations.
- Separate projector and stage windows; projector targets a second detected monitor.
- App state stored locally in the Windows app-data folder. No cloud service or internet-hosted assets are used.

The LAN browser control and private stage-view code is now present, but still needs a manual check from a second device on Windows. Image handling, service metadata, and installer packaging are not implemented yet. See [docs/MVP-ACCEPTANCE.md](docs/MVP-ACCEPTANCE.md).

The agreed feature roadmap, including offline Bible modules, media, additional outputs, reporting, scheduling, and automation, is in [docs/ROADMAP.md](docs/ROADMAP.md).

## Build on Windows

Install Rust with `rustup` (Cargo is included) and the Visual Studio C++ Build Tools workload. Tauri also needs the WebView2 Runtime, which is present on most current Windows installations.

Open PowerShell in this folder and run:

```powershell
cargo check --workspace
cargo run -p proyecta-desktop
```

If PowerShell says `cargo` is not recognized after installing Rust, close and reopen the terminal so the updated PATH is loaded. Cargo normally lives at `$env:USERPROFILE\.cargo\bin\cargo.exe`.

To make a release build:

```powershell
cargo build --release -p proyecta-desktop
```

The executable will be under `target\release`. An installer/bundle is not configured as a release deliverable yet.

## Basic tests

Run the workspace regression tests with:

```powershell
cargo test --workspace
```

The current tests cover paragraph splitting, repeated songs in a service, preview/live separation, live navigation boundaries, blackout position preservation, service serialization, and LAN privacy filtering. The desktop WebView E2E harness is a separate next step; see [docs/MINIMUM-TESTS.md](docs/MINIMUM-TESTS.md).
