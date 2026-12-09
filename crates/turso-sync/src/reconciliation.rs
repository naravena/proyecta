//! Reconciliation primitives for the HTTPS adapter; legacy transport is unchanged.
use lumenstage_core::Song;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// No clocks or last-writer-wins. Musical content is one atomic group: merging
/// key/chords/slides independently could produce a musically invalid document.
/// Inputs must already have passed domain validation and authorization.
pub fn merge_song(
    base: Option<&Song>,
    local: Option<&Song>,
    remote: Option<&Song>,
) -> Result<Option<Song>, &'static str> {
    let mut identities = [base, local, remote].into_iter().flatten().map(|s| s.id);
    if let Some(id) = identities.next() {
        if identities.any(|other| other != id) {
            return Err("identity mismatch");
        }
    }
    if local == remote || remote == base {
        return Ok(local.cloned());
    }
    if local == base {
        return Ok(remote.cloned());
    }
    let (Some(base), Some(local), Some(remote)) = (base, local, remote) else {
        return Err("delete/edit or concurrent creation");
    };
    fn music(song: &Song) -> Song {
        let mut result = song.clone();
        result.title.clear();
        result.author.clear();
        result.artist.clear();
        result.notes.clear();
        result
    }
    let (b, l, r) = (music(base), music(local), music(remote));
    let mut result = if l == r || r == b {
        local.clone()
    } else if l == b {
        remote.clone()
    } else {
        return Err("incompatible musical changes");
    };
    fn field<'a>(b: &str, l: &'a str, r: &'a str) -> Result<&'a str, &'static str> {
        if l == r || r == b {
            Ok(l)
        } else if l == b {
            Ok(r)
        } else {
            Err("same field changed")
        }
    }
    result.title = field(&base.title, &local.title, &remote.title)?.into();
    result.author = field(&base.author, &local.author, &remote.author)?.into();
    result.artist = field(&base.artist, &local.artist, &remote.artist)?.into();
    result.notes = field(&base.notes, &local.notes, &remote.notes)?.into();
    Ok(Some(result))
}

/// One gate per client instance, shared by timer/save/open/reconnect triggers.
/// The RAII guard also releases on cancellation or early error.
#[derive(Default)]
pub struct SyncGate(AtomicBool);
pub struct SyncLease<'a>(&'a AtomicBool);
impl SyncGate {
    pub fn try_start(&self) -> Option<SyncLease<'_>> {
        self.0
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .ok()
            .map(|_| SyncLease(&self.0))
    }
}
impl Drop for SyncLease<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

pub const FOREGROUND_INTERVAL: Duration = Duration::from_secs(30);
/// Equal-jitter capped exponential delay (1s to 5min). Entropy supplied by the
/// adapter, not derived from document data or the client's wall clock.
pub fn retry_delay(attempt: u32, entropy: u64) -> Duration {
    let cap = (1000_u64 << attempt.min(9)).min(300_000);
    Duration::from_millis(cap / 2 + entropy % (cap / 2 + 1))
}

#[cfg(test)]
mod tests {
    use super::*;
    use lumenstage_core::rehearsal::parse_chordpro;

    fn song() -> Song {
        parse_chordpro("{title: Test}\n{key: C}\n[C]Una luz", "test.cho").unwrap()
    }

    #[test]
    fn compatible_changes_converge_without_changing_ids_or_musical_content() {
        let base = song();
        let mut local = base.clone();
        local.title = "Local title".into();
        let mut remote = base.clone();
        remote.notes = "Remote note".into();
        let merged = merge_song(Some(&base), Some(&local), Some(&remote))
            .unwrap()
            .unwrap();
        assert_eq!(merged.title, local.title);
        assert_eq!(merged.notes, remote.notes);
        assert_eq!(merged.slides, base.slides);
        assert_eq!(merged.id, base.id);
        assert_eq!(
            Some(merged),
            merge_song(Some(&base), Some(&remote), Some(&local)).unwrap()
        );
    }

    #[test]
    fn conflicting_edits_deletes_and_coupled_music_require_manual_resolution() {
        let base = song();
        let mut local = base.clone();
        local.title = "Local".into();
        let mut remote = base.clone();
        remote.title = "Remote".into();
        assert!(merge_song(Some(&base), Some(&local), Some(&remote)).is_err());
        assert!(merge_song(Some(&base), None, Some(&remote)).is_err());
        assert!(merge_song(Some(&base), Some(&local), None).is_err());
        local = base.clone();
        remote = base.clone();
        local.key = "D".into();
        remote.chords = "[E]Changed".into();
        assert!(merge_song(Some(&base), Some(&local), Some(&remote)).is_err());
        assert!(merge_song(None, Some(&local), Some(&remote)).is_err());
    }

    #[test]
    fn replay_and_unchanged_side_preserve_deletions_and_exact_content() {
        let base = song();
        assert_eq!(merge_song(Some(&base), None, Some(&base)), Ok(None));
        assert_eq!(merge_song(Some(&base), Some(&base), None), Ok(None));
        assert_eq!(merge_song(Some(&base), None, None), Ok(None));
        assert_eq!(
            merge_song(None, Some(&base), Some(&base)),
            Ok(Some(base.clone()))
        );
    }

    #[test]
    fn overlapping_triggers_are_excluded_and_cancellation_releases_gate() {
        let gate = SyncGate::default();
        let first = gate.try_start().unwrap();
        std::thread::scope(|s| {
            let second = s.spawn(|| gate.try_start().is_none());
            assert!(second.join().unwrap());
        });
        drop(first);
        assert!(gate.try_start().is_some());
        for attempt in [0, 1, 8, 9, u32::MAX] {
            for entropy in [0, 1, u64::MAX] {
                let delay = retry_delay(attempt, entropy);
                assert!(delay >= Duration::from_millis(500));
                assert!(delay <= Duration::from_secs(300));
            }
        }
        assert_ne!(retry_delay(5, 0), retry_delay(5, 1));
    }
}
