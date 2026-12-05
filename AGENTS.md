# Proyecta agent guide

## Product constraints

- Windows is the first supported desktop target.
- Core projection and local data must work with no Internet connection.
- LAN features may use a router or local hotspot, but must not depend on cloud services.
- The Rust domain model is authoritative; frontends send commands and render snapshots.
- Never expose private stage notes or stage-only alerts on the public projector.
- Keep preview and live state separate.

## Change boundaries

- Keep projection state transitions in `crates/core-engine` and UI code out of that crate.
- Tauri commands are adapters; do not put domain rules in command handlers.
- Do not add a dependency for functionality already provided by the selected framework.
- Generated frontend contracts must be reproducible and checked into source control.
- Agents should own disjoint files. Coordinate before changing domain contracts or IPC events.

## MVP development order

1. Local song and service workflow.
2. Preview/live projection and second-monitor window.
3. Stage view, manual chords, and private cues.
4. LAN browser remote and stage view.
5. Image items/backgrounds, alerts, and remaining polish.

Do not claim a criterion is complete until its behavior exists in the app.
