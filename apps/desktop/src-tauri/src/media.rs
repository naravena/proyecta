use std::time::Instant;

use lumenstage_core::{AppSnapshot, BlankMode, EntityId, ItemKind};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use super::{displays, AppStore};

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Fit {
    #[default]
    Contain,
    Cover,
    Fill,
}

#[derive(Default)]
pub(super) struct Transport {
    entry: Option<EntityId>,
    revision: u64,
    anchor: Option<Instant>,
    position: f64,
    duration: Option<f64>,
    playing: bool,
    failed: bool,
    volume: Option<f64>,
    fit: Fit,
}

impl Transport {
    fn select(&mut self, snapshot: &AppSnapshot) {
        let entry = snapshot.live.as_ref().and_then(|cursor| {
            snapshot
                .service
                .iter()
                .find(|entry| entry.id == cursor.entry_id)
                .filter(|entry| {
                    matches!(entry.kind, ItemKind::Video | ItemKind::Audio) && !entry.media_missing
                })
                .map(|entry| entry.id)
        });
        if entry != self.entry {
            *self = Self {
                entry,
                revision: self.revision.saturating_add(1),
                playing: entry.is_some(),
                volume: self.volume,
                fit: self.fit,
                ..Self::default()
            };
        }
    }

    fn elapsed(&self) -> f64 {
        let elapsed = self.position
            + self
                .anchor
                .map(|anchor| anchor.elapsed().as_secs_f64())
                .unwrap_or_default();
        elapsed.min(self.duration.unwrap_or(f64::MAX))
    }

    fn apply(&mut self, action: Action) {
        let restart_clock = self.anchor.is_some();
        let position = self.elapsed();
        self.revision = self.revision.saturating_add(1);
        match action {
            Action::Play => {
                self.playing = true;
                self.failed = false;
                if self.duration.is_some_and(|duration| position >= duration) {
                    self.position = 0.0;
                } else {
                    self.position = position;
                }
                self.anchor = None;
            }
            Action::Pause => {
                self.position = position;
                self.anchor = None;
                self.playing = false;
            }
            Action::Stop => {
                self.position = 0.0;
                self.anchor = None;
                self.playing = false;
            }
            Action::Seek { seconds } => {
                self.position = seconds.clamp(0.0, self.duration.unwrap_or(position));
                self.anchor = restart_clock.then(Instant::now);
            }
            Action::Volume { level } => self.volume = Some(level.clamp(0.0, 1.0)),
            Action::Fit { fit } => self.fit = fit,
        }
    }

    pub(super) fn clear_failed(&mut self, entry: EntityId) {
        if self.entry == Some(entry) {
            self.failed = false;
            self.anchor = None;
            self.playing = false;
            self.revision = self.revision.saturating_add(1);
        }
    }

    pub(super) fn clear_entry(&mut self, entry: EntityId) {
        if self.entry == Some(entry) {
            *self = Self {
                revision: self.revision.saturating_add(1),
                volume: self.volume,
                fit: self.fit,
                ..Self::default()
            };
        }
    }

    fn report(&mut self, revision: u64, event: PlayerEvent) -> bool {
        if revision != self.revision {
            return false;
        }
        match event {
            PlayerEvent::Playing { duration } if self.playing => {
                self.duration = duration.filter(|value| value.is_finite() && *value > 0.0);
                if self.anchor.is_none() {
                    self.anchor = Some(Instant::now());
                } else {
                    return false;
                }
            }
            PlayerEvent::Ended if self.playing => {
                self.position = self.duration.unwrap_or_else(|| self.elapsed());
                self.anchor = None;
                self.playing = false;
            }
            PlayerEvent::Failed if !self.failed => {
                self.position = self.elapsed();
                self.anchor = None;
                self.playing = false;
                self.failed = true;
            }
            _ => return false,
        }
        true
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Status {
    entry: Option<EntityId>,
    revision: u64,
    position: f64,
    duration: Option<f64>,
    playing: bool,
    started: bool,
    failed: bool,
    volume: f64,
    fit: Fit,
    audio: bool,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub(super) enum Action {
    Play,
    Pause,
    Stop,
    Seek { seconds: f64 },
    Volume { level: f64 },
    Fit { fit: Fit },
}

#[derive(Deserialize)]
#[serde(tag = "event", rename_all = "camelCase")]
pub(super) enum PlayerEvent {
    Playing { duration: Option<f64> },
    Ended,
    Failed,
}

fn leader(app: &AppHandle) -> Option<String> {
    app.webview_windows()
        .into_iter()
        .filter(|(label, window)| {
            (label == "projector" || label.starts_with("projector-"))
                && window.is_visible().unwrap_or(false)
                && !displays::output_settings(app, label).1
        })
        .map(|(label, _)| label)
        .min()
}

fn with_transport<T>(
    store: &AppStore,
    f: impl FnOnce(&mut Transport, bool) -> T,
) -> Result<T, String> {
    let snapshot = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
    let mut transport = store.media.lock().map_err(|_| "Reproductor bloqueado")?;
    transport.select(&snapshot);
    Ok(f(&mut transport, snapshot.blank_mode == BlankMode::Black))
}

#[tauri::command]
pub(super) fn media_status(
    app: AppHandle,
    window: WebviewWindow,
    store: State<'_, AppStore>,
) -> Result<Status, String> {
    let master = leader(&app);
    with_transport(&store, |transport, black| {
        let visible = !black && master.is_some();
        if !visible && transport.anchor.is_some() {
            transport.position = transport.elapsed();
            transport.anchor = None;
            transport.revision = transport.revision.saturating_add(1);
        }
        Status {
            entry: transport.entry,
            revision: transport.revision,
            position: transport.elapsed(),
            duration: transport.duration,
            playing: transport.playing,
            started: transport.anchor.is_some(),
            failed: transport.failed,
            volume: transport.volume.unwrap_or(1.0),
            fit: transport.fit,
            audio: visible && master.as_deref() == Some(window.label()),
        }
    })
}

#[tauri::command]
pub(super) fn control_media(
    app: AppHandle,
    window: WebviewWindow,
    store: State<'_, AppStore>,
    entry: EntityId,
    action: Action,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Control multimedia exclusivo del operador".into());
    }
    let changed = with_transport(&store, |transport, _| {
        if transport.entry != Some(entry) {
            return false;
        }
        transport.apply(action);
        true
    })?;
    if changed {
        app.emit("media-state", ())
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub(super) fn report_media(
    app: AppHandle,
    window: WebviewWindow,
    store: State<'_, AppStore>,
    entry: EntityId,
    revision: u64,
    event: PlayerEvent,
) -> Result<(), String> {
    if leader(&app).as_deref() != Some(window.label()) {
        return Ok(());
    }
    let changed = with_transport(&store, |transport, black| {
        !black && transport.entry == Some(entry) && transport.report(revision, event)
    })?;
    if changed {
        app.emit("media-state", ())
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stopped_and_seeked_transport_ignores_stale_player_reports() {
        let mut transport = Transport {
            playing: true,
            ..Transport::default()
        };
        assert!(transport.report(
            0,
            PlayerEvent::Playing {
                duration: Some(5.0)
            }
        ));
        transport.apply(Action::Seek { seconds: 2.0 });
        assert!(!transport.report(0, PlayerEvent::Ended));
        assert!(transport.elapsed() >= 2.0);
        transport.apply(Action::Pause);
        assert!(transport.anchor.is_none());
        assert!(!transport.playing);
        transport.apply(Action::Stop);
        assert_eq!(transport.elapsed(), 0.0);
        assert_eq!(transport.duration, Some(5.0));
    }

    #[test]
    fn missing_media_recovery_and_late_events_preserve_transport_state() {
        let missing_id = EntityId::new_v4();
        let next_id = EntityId::new_v4();
        let mut snapshot = AppSnapshot {
            service: vec![
                lumenstage_core::ServiceEntry {
                    id: missing_id,
                    kind: ItemKind::Video,
                    title: "Video ausente".into(),
                    media_path: Some("C:\\inaccesible\\video.mp4".into()),
                    media_missing: true,
                    ..Default::default()
                },
                lumenstage_core::ServiceEntry {
                    id: next_id,
                    kind: ItemKind::Video,
                    title: "Video bueno".into(),
                    media_path: Some("C:\\ok\\video.mp4".into()),
                    media_missing: false,
                    ..Default::default()
                },
            ],
            live: Some(lumenstage_core::Cursor {
                entry_id: missing_id,
                slide_index: 0,
            }),
            ..Default::default()
        };

        let mut transport = Transport::default();
        transport.select(&snapshot);
        assert!(transport.entry.is_none());

        // Switch to good entry and simulate failure then recovery.
        snapshot.live = Some(lumenstage_core::Cursor {
            entry_id: next_id,
            slide_index: 0,
        });
        transport.select(&snapshot);
        let first_rev = transport.revision;
        assert_eq!(transport.entry, Some(next_id));
        assert!(transport.report(first_rev, PlayerEvent::Failed));
        assert!(transport.failed);

        transport.clear_failed(next_id);
        assert!(!transport.failed);
        assert!(!transport.playing);
        // Late Failed/Ended event from the previous revision is ignored.
        assert!(!transport.report(first_rev, PlayerEvent::Failed));
        assert!(!transport.report(first_rev, PlayerEvent::Ended));
        assert!(!transport.failed);

        // Relocating/omitting previous entry does not corrupt a newly selected entry.
        transport.clear_entry(missing_id);
        assert_eq!(transport.entry, Some(next_id));
    }
}
