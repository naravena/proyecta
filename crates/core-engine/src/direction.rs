//! Arbitration for an explicitly authorized LAN direction session.
use crate::{AppSnapshot, EntityId, ItemKind, Song};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Navigator {
    Operator,
    Director,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Navigation {
    pub session_id: Uuid,
    pub connection_epoch: Uuid,
    pub command_id: Uuid,
    pub expected_revision: String,
    pub entry_id: EntityId,
    pub slide_index: usize,
    #[serde(default)]
    pub change: Change,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Change {
    #[default]
    Navigate,
    Music {
        chart: Option<String>,
        target_key: Option<String>,
    },
    FutureOrder {
        slide_ids: Vec<EntityId>,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rejection {
    Inactive,
    Stopped,
    Stale,
    ReusedId,
    InvalidTarget,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Receipt {
    pub duplicate: bool,
    pub applied_revision: String,
}

pub struct DirectionSession {
    pub id: Uuid,
    pub epoch: Option<Uuid>,
    pub stopped: bool,
    accepted: HashMap<Uuid, (Navigation, u64)>,
}

impl Default for DirectionSession {
    fn default() -> Self {
        Self {
            id: Uuid::new_v4(),
            epoch: None,
            stopped: false,
            accepted: HashMap::new(),
        }
    }
}

impl DirectionSession {
    pub fn reconnect(&mut self) -> Uuid {
        let epoch = Uuid::new_v4();
        self.epoch = Some(epoch);
        self.accepted.clear();
        epoch
    }

    pub fn set_stopped(&mut self, stopped: bool) {
        self.stopped = stopped;
        self.epoch = None;
        self.accepted.clear();
    }

    pub fn navigate(
        &mut self,
        live: &mut AppSnapshot,
        order: Navigation,
    ) -> Result<Receipt, Rejection> {
        if self.stopped {
            return Err(Rejection::Stopped);
        }
        if order.session_id != self.id
            || Some(order.connection_epoch) != self.epoch
            || live.live.is_none()
        {
            return Err(Rejection::Inactive);
        }
        if let Some((old, revision)) = self.accepted.get(&order.command_id) {
            if old != &order {
                return Err(Rejection::ReusedId);
            }
            return Ok(Receipt {
                duplicate: true,
                applied_revision: revision.to_string(),
            });
        }
        if order.expected_revision != live.version.to_string() {
            return Err(Rejection::Stale);
        }
        if self.accepted.len() >= 4096 {
            return Err(Rejection::Inactive);
        }
        match &order.change {
            Change::Navigate => live
                .navigate_live(order.entry_id, order.slide_index, false)
                .map_err(|_| Rejection::InvalidTarget)?,
            change => apply_current_change(live, &order, change)?,
        }
        self.accepted
            .insert(order.command_id, (order, live.version));
        Ok(Receipt {
            duplicate: false,
            applied_revision: live.version.to_string(),
        })
    }
}

fn apply_current_change(
    live: &mut AppSnapshot,
    order: &Navigation,
    change: &Change,
) -> Result<(), Rejection> {
    let active = live.live.as_ref().ok_or(Rejection::Inactive)?;
    if active.entry_id != order.entry_id
        || active.slide_index != order.slide_index
        || live.bible_live.is_some()
    {
        return Err(Rejection::InvalidTarget);
    }
    let entry = live
        .service
        .iter_mut()
        .find(|entry| entry.id == active.entry_id)
        .ok_or(Rejection::InvalidTarget)?;
    match change {
        Change::Music { chart, target_key } => {
            if entry.kind != ItemKind::Song || (chart.is_none() && target_key.is_none()) {
                return Err(Rejection::InvalidTarget);
            }
            let mut song = Song {
                id: entry.id,
                title: entry.title.clone(),
                author: String::new(),
                slides: entry.slides.clone(),
                chords: entry.chords.clone(),
                artist: entry.artist.clone(),
                key: entry.key.clone(),
                bpm: entry.bpm,
                time_signature: entry.time_signature.clone(),
                notes: String::new(),
                source_id: None,
                source_format: None,
                source_metadata: None,
            };
            if let Some(key) = target_key {
                song = crate::rehearsal::song_in_key(&song, key)
                    .map_err(|_| Rejection::InvalidTarget)?;
            }
            if let Some(chart) = chart {
                let slide = song
                    .slides
                    .get_mut(active.slide_index)
                    .ok_or(Rejection::InvalidTarget)?;
                if chart.len() > 8192
                    || (!chart.is_empty() && crate::rehearsal::plain_lyrics(chart) != slide.body)
                {
                    return Err(Rejection::InvalidTarget);
                }
                slide.chords_body = chart.clone();
            }
            entry.key = song.key;
            entry.chords = song.chords;
            entry.slides = song.slides;
        }
        Change::FutureOrder { slide_ids } => {
            let preview_slide = live
                .preview
                .as_ref()
                .filter(|preview| preview.entry_id == entry.id)
                .and_then(|preview| entry.slides.get(preview.slide_index))
                .map(|slide| slide.id);
            let future = entry
                .slides
                .get_mut(active.slide_index + 1..)
                .ok_or(Rejection::InvalidTarget)?;
            let by_id: HashMap<_, _> = future
                .iter()
                .map(|slide| (slide.id, slide.clone()))
                .collect();
            if slide_ids.len() != future.len()
                || slide_ids
                    .iter()
                    .copied()
                    .collect::<std::collections::HashSet<_>>()
                    .len()
                    != future.len()
            {
                return Err(Rejection::InvalidTarget);
            }
            let order = slide_ids
                .iter()
                .map(|id| by_id.get(id).cloned().ok_or(Rejection::InvalidTarget))
                .collect::<Result<Vec<_>, _>>()?;
            future.clone_from_slice(&order);
            if let Some((preview, id)) = live.preview.as_mut().zip(preview_slide) {
                if let Some(index) = entry.slides.iter().position(|slide| slide.id == id) {
                    preview.slide_index = index;
                }
            }
        }
        Change::Navigate => unreachable!(),
    }
    live.last_navigator = Some(Navigator::Director);
    live.bump_version();
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::{BlankMode, ServiceEntry, Slide};

    #[test]
    fn navigation_arbitrates_by_revision_and_respects_blackout_and_reconnection() {
        let mut live = AppSnapshot::default();
        let first = ServiceEntry {
            slides: vec![Slide::text("Una luz")],
            ..Default::default()
        };
        let second = ServiceEntry {
            slides: first.slides.clone(),
            ..Default::default()
        };
        let (first_id, second_id) = (first.id, second.id);
        live.service = vec![first, second];
        live.project_slide(first_id, 0).unwrap();
        live.set_blank_mode(true);
        let mut direction = DirectionSession::default();
        let epoch = direction.reconnect();
        let order = Navigation {
            session_id: direction.id,
            connection_epoch: epoch,
            command_id: Uuid::new_v4(),
            expected_revision: live.version.to_string(),
            entry_id: second_id,
            slide_index: 0,
            change: Change::Navigate,
        };
        let competing = Navigation {
            command_id: Uuid::new_v4(),
            entry_id: first_id,
            ..order.clone()
        };
        assert!(
            !direction
                .navigate(&mut live, order.clone())
                .unwrap()
                .duplicate
        );
        assert_eq!(live.live.as_ref().unwrap().entry_id, second_id);
        assert_eq!(live.preview.as_ref().unwrap().entry_id, first_id);
        assert_eq!(live.blank_mode, BlankMode::Black);
        assert!(
            direction
                .navigate(&mut live, order.clone())
                .unwrap()
                .duplicate
        );
        assert_eq!(
            direction.navigate(&mut live, competing).unwrap_err(),
            Rejection::Stale
        );
        direction.reconnect();
        assert_eq!(
            direction.navigate(&mut live, order.clone()).unwrap_err(),
            Rejection::Inactive
        );
        direction.set_stopped(true);
        assert_eq!(
            direction.navigate(&mut live, order).unwrap_err(),
            Rejection::Stopped
        );
    }

    #[test]
    fn music_and_future_order_leave_the_current_lyric_and_position_intact() {
        let mut live = AppSnapshot::default();
        let entry = ServiceEntry {
            kind: ItemKind::Song,
            key: "C".into(),
            slides: vec![
                Slide::text("Actual"),
                Slide::text("Siguiente"),
                Slide::text("Final"),
            ],
            ..Default::default()
        };
        let entry_id = entry.id;
        let current = entry.slides[0].id;
        let order = vec![entry.slides[2].id, entry.slides[1].id];
        live.service.push(entry);
        live.project_slide(entry_id, 0).unwrap();
        let mut direction = DirectionSession::default();
        let epoch = direction.reconnect();
        let direction_id = direction.id;
        let command = |expected_revision: u64, change| Navigation {
            session_id: direction_id,
            connection_epoch: epoch,
            command_id: Uuid::new_v4(),
            expected_revision: expected_revision.to_string(),
            entry_id,
            slide_index: 0,
            change,
        };
        let music = command(
            live.version,
            Change::Music {
                chart: Some("[D7/F#]Actual".into()),
                target_key: Some("D".into()),
            },
        );
        direction.navigate(&mut live, music).unwrap();
        assert_eq!(live.service[0].key, "D");
        assert_eq!(live.service[0].slides[0].chords_body, "[D7/F#]Actual");
        let invalid = command(
            live.version,
            Change::Music {
                chart: Some("[G]Otra letra".into()),
                target_key: None,
            },
        );
        assert_eq!(
            direction.navigate(&mut live, invalid).unwrap_err(),
            Rejection::InvalidTarget
        );
        let reorder = command(
            live.version,
            Change::FutureOrder {
                slide_ids: order.clone(),
            },
        );
        direction.navigate(&mut live, reorder).unwrap();
        assert_eq!(live.live.as_ref().unwrap().slide_index, 0);
        assert_eq!(live.service[0].slides[0].id, current);
        assert_eq!(live.service[0].slides[0].body, "Actual");
        assert_eq!(
            live.service[0].slides[1..]
                .iter()
                .map(|slide| slide.id)
                .collect::<Vec<_>>(),
            order
        );
    }
}
