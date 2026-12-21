use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EventKind {
    Service,
    Rehearsal,
    Meeting,
    Other,
}

impl EventKind {
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "service" | "culto" | "servicio" => Self::Service,
            "rehearsal" | "ensayo" => Self::Rehearsal,
            "meeting" | "reunion" | "reunión" => Self::Meeting,
            _ => Self::Other,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Service => "service",
            Self::Rehearsal => "rehearsal",
            Self::Meeting => "meeting",
            Self::Other => "other",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoricalPerson {
    pub person_id: String,
    pub display_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoricalParticipant {
    pub person_id: String,
    pub display_name: String,
    pub part: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfirmedPerformance {
    pub id: String,
    #[serde(default)]
    pub band_id: Option<String>,
    pub event_id: String,
    pub event_name: String,
    pub event_kind: EventKind,
    pub timezone: String,
    pub song_id: String,
    pub revision: u64,
    #[serde(default)]
    pub song_title: String,
    #[serde(default)]
    pub setlist_id: Option<String>,
    #[serde(default)]
    pub setlist_revision: Option<u64>,
    #[serde(default)]
    pub setlist_entry_id: Option<String>,
    #[serde(default = "default_improvised")]
    pub improvised: bool,
    #[serde(default)]
    pub planned_key: Option<String>,
    #[serde(default)]
    pub performed_key: Option<String>,
    #[serde(default)]
    pub key_changes: Vec<String>,
    pub performed_at: String,
    #[serde(default)]
    pub local_date: Option<String>,
    #[serde(default)]
    pub recorded_by: Option<String>,
    #[serde(default)]
    pub director: Option<HistoricalPerson>,
    #[serde(default)]
    pub participants: Vec<HistoricalParticipant>,
    #[serde(default)]
    pub singers: Vec<HistoricalPerson>,
    #[serde(default)]
    pub voided: bool,
    #[serde(default)]
    pub void_reason: Option<String>,
    #[serde(default)]
    pub voided_by: Option<String>,
    #[serde(default)]
    pub supersedes_performance_id: Option<String>,
    #[serde(default)]
    pub pending: bool,
}

fn default_improvised() -> bool {
    true
}

impl ConfirmedPerformance {
    pub fn effective_local_date(&self) -> String {
        if let Some(d) = self.local_date.as_deref() {
            if is_valid_iso_date(d) {
                return d.to_string();
            }
        }
        local_date_in_timezone(&self.performed_at, &self.timezone)
            .unwrap_or_else(|| self.performed_at.chars().take(10).collect())
    }

    pub fn is_active_confirmed(&self) -> bool {
        !self.voided && !self.pending
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSongSummary {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub deleted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedSetlistAppearance {
    pub event_id: String,
    pub event_name: String,
    pub setlist_id: String,
    pub setlist_revision: u64,
    pub entry_id: String,
    pub position: usize,
    pub song_id: String,
    pub revision: u64,
    pub song_title: String,
    #[serde(default)]
    pub planned_key: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum RecordStatusFilter {
    #[default]
    All,
    ActiveOnly,
    VoidedOnly,
    PendingOnly,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HistoryFilter {
    #[serde(default)]
    pub band_id: Option<String>,
    #[serde(default)]
    pub song_id: Option<String>,
    #[serde(default)]
    pub singer_person_id: Option<String>,
    #[serde(default)]
    pub participant_person_id: Option<String>,
    #[serde(default)]
    pub instrument_part: Option<String>,
    #[serde(default)]
    pub event_id: Option<String>,
    #[serde(default)]
    pub event_kind: Option<EventKind>,
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default)]
    pub status: RecordStatusFilter,
    #[serde(default)]
    pub from_local_date: Option<String>,
    #[serde(default)]
    pub to_local_date: Option<String>,
    #[serde(default = "default_true")]
    pub include_pending: bool,
    #[serde(default)]
    pub offset: usize,
    #[serde(default)]
    pub limit: Option<usize>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PagedHistory {
    pub items: Vec<ConfirmedPerformance>,
    pub total_matched: usize,
    pub next_offset: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarDayBucket {
    pub date: String,
    pub confirmed_count: usize,
    pub event_count: usize,
    pub song_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongUsageStat {
    pub song_id: String,
    pub song_title: String,
    pub confirmed_count: usize,
    pub last_performed_at: Option<String>,
    pub last_local_date: Option<String>,
    pub days_since_last: Option<i64>,
    pub never_performed: bool,
    pub deleted_in_catalog: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SingerKeyHistoryStat {
    pub singer_person_id: String,
    pub singer_name: String,
    pub song_id: String,
    pub song_title: String,
    pub modal_key: Option<String>,
    pub key_tie: bool,
    pub key_counts: BTreeMap<String, usize>,
    pub unknown_count: usize,
    pub total_performances: usize,
    pub last_local_date: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstrumentParticipationStat {
    pub normalized_part: String,
    pub display_part: String,
    pub performance_count: usize,
    pub distinct_event_count: usize,
    pub musician_names: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodComparisonStat {
    pub period: String,
    pub confirmed_count: usize,
    pub event_count: usize,
    pub distinct_songs: usize,
    pub previous_period: Option<String>,
    pub previous_count: usize,
    pub delta_count: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OmittedPlannedItem {
    pub entry_id: String,
    pub song_id: String,
    pub song_title: String,
    pub planned_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedKeyDifference {
    pub performance_id: String,
    pub entry_id: String,
    pub song_title: String,
    pub planned_key: Option<String>,
    pub performed_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedVsActualEventStat {
    pub event_id: String,
    pub event_name: String,
    pub setlist_id: String,
    pub planned_count: usize,
    pub matched_planned_count: usize,
    pub omitted_entries: Vec<OmittedPlannedItem>,
    pub improvised_count: usize,
    pub key_differences: Vec<PlannedKeyDifference>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryStatistics {
    pub history_status: String,
    pub total_confirmed: usize,
    pub total_voided: usize,
    pub total_pending: usize,
    pub distinct_events: usize,
    pub distinct_songs_performed: usize,
    pub active_catalog_songs: usize,
    pub calendar_days: Vec<CalendarDayBucket>,
    pub song_usage: Vec<SongUsageStat>,
    pub most_played: Vec<SongUsageStat>,
    pub least_played: Vec<SongUsageStat>,
    pub never_performed: Vec<SongUsageStat>,
    pub singer_key_histories: Vec<SingerKeyHistoryStat>,
    pub instrument_participation: Vec<InstrumentParticipationStat>,
    pub monthly_comparisons: Vec<PeriodComparisonStat>,
    pub yearly_comparisons: Vec<PeriodComparisonStat>,
    pub planned_vs_actual: Vec<PlannedVsActualEventStat>,
}

pub fn normalize_instrument_part(raw: &str) -> String {
    let collapsed = raw
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase();
    match collapsed.as_str() {
        "teclado" | "teclado/piano" | "piano" => "teclado".to_string(),
        "bateria" | "batería" => "batería".to_string(),
        "guitarra"
        | "guitarra acústica"
        | "guitarra acustica"
        | "guitarra eléctrica"
        | "guitarra electrica" => collapsed,
        other => other.to_string(),
    }
}

pub fn display_instrument_part(raw: &str) -> String {
    let norm = normalize_instrument_part(raw);
    match norm.as_str() {
        "voz" => "Voz".into(),
        "guitarra" => "Guitarra".into(),
        "bajo" => "Bajo".into(),
        "batería" => "Batería".into(),
        "teclado" => "Teclado".into(),
        "sonido" => "Sonido".into(),
        "" => "Sin parte".into(),
        _ => {
            let trimmed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
            let mut chars = trimmed.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => "Sin parte".into(),
            }
        }
    }
}

fn is_valid_iso_date(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && s[0..4].parse::<i64>().is_ok()
        && s[5..7].parse::<u32>().is_ok()
        && s[8..10].parse::<u32>().is_ok()
}

/// Howard Hinnant civil-from-days / days-from-civil algorithm (Gregorian calendar).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m as u32, d as u32)
}

fn day_of_week(days_since_epoch: i64) -> i64 {
    // 1970-01-01 was Thursday (4 with Sunday = 0)
    (days_since_epoch + 4).rem_euclid(7)
}

fn last_sunday_utc_secs(year: i64, month: i64, hour_utc: i64) -> i64 {
    let next_month = if month == 12 { 1 } else { month + 1 };
    let next_year = if month == 12 { year + 1 } else { year };
    let last_day = days_from_civil(next_year, next_month, 1) - 1;
    let dow = day_of_week(last_day);
    (last_day - dow) * 86_400 + hour_utc * 3600
}

fn nth_sunday_utc_secs(year: i64, month: i64, nth: i64, hour_utc: i64) -> i64 {
    let first = days_from_civil(year, month, 1);
    let dow = day_of_week(first);
    let offset = (7 - dow) % 7 + (nth - 1) * 7;
    (first + offset) * 86_400 + hour_utc * 3600
}

fn timezone_offset_seconds(iana: &str, utc_secs: i64) -> i64 {
    let days = utc_secs.div_euclid(86_400);
    let (year, _, _) = civil_from_days(days);
    match iana.trim() {
        "UTC" | "Etc/UTC" | "Atlantic/Reykjavik" => 0,
        "Europe/London" | "Europe/Lisbon" | "Atlantic/Canary" => {
            let start = last_sunday_utc_secs(year, 3, 1);
            let end = last_sunday_utc_secs(year, 10, 1);
            if utc_secs >= start && utc_secs < end {
                3600
            } else {
                0
            }
        }
        "Europe/Madrid" | "Europe/Paris" | "Europe/Berlin" | "Europe/Rome" | "Europe/Brussels"
        | "Europe/Amsterdam" => {
            let start = last_sunday_utc_secs(year, 3, 1);
            let end = last_sunday_utc_secs(year, 10, 1);
            if utc_secs >= start && utc_secs < end {
                7200
            } else {
                3600
            }
        }
        "Europe/Athens" | "Europe/Bucharest" => {
            let start = last_sunday_utc_secs(year, 3, 1);
            let end = last_sunday_utc_secs(year, 10, 1);
            if utc_secs >= start && utc_secs < end {
                10800
            } else {
                7200
            }
        }
        "America/New_York" | "America/Toronto" => {
            let start = nth_sunday_utc_secs(year, 3, 2, 7);
            let end = nth_sunday_utc_secs(year, 11, 1, 6);
            if utc_secs >= start && utc_secs < end {
                -4 * 3600
            } else {
                -5 * 3600
            }
        }
        "America/Chicago" => {
            let start = nth_sunday_utc_secs(year, 3, 2, 8);
            let end = nth_sunday_utc_secs(year, 11, 1, 7);
            if utc_secs >= start && utc_secs < end {
                -5 * 3600
            } else {
                -6 * 3600
            }
        }
        "America/Denver" => {
            let start = nth_sunday_utc_secs(year, 3, 2, 9);
            let end = nth_sunday_utc_secs(year, 11, 1, 8);
            if utc_secs >= start && utc_secs < end {
                -6 * 3600
            } else {
                -7 * 3600
            }
        }
        "America/Los_Angeles" => {
            let start = nth_sunday_utc_secs(year, 3, 2, 10);
            let end = nth_sunday_utc_secs(year, 11, 1, 9);
            if utc_secs >= start && utc_secs < end {
                -7 * 3600
            } else {
                -8 * 3600
            }
        }
        "America/Mexico_City" | "America/Guatemala" | "America/Bogota" | "America/Lima" => {
            if iana.trim() == "America/Bogota" || iana.trim() == "America/Lima" {
                -5 * 3600
            } else {
                -6 * 3600
            }
        }
        "America/Argentina/Buenos_Aires" | "America/Sao_Paulo" => -3 * 3600,
        "America/Santiago" => -4 * 3600,
        _ => 0,
    }
}

pub fn parse_rfc3339_utc_seconds(raw: &str) -> Option<(i64, bool)> {
    let s = raw.trim();
    if s.len() < 19 || (s.as_bytes()[10] != b'T' && s.as_bytes()[10] != b' ') {
        return None;
    }
    let y: i64 = s[0..4].parse().ok()?;
    let mo: i64 = s[5..7].parse().ok()?;
    let d: i64 = s[8..10].parse().ok()?;
    let h: i64 = s[11..13].parse().ok()?;
    let mi: i64 = s[14..16].parse().ok()?;
    let se: i64 = s[17..19].parse().ok()?;
    let rest = &s[19..];
    let after_frac = if let Some(stripped) = rest.strip_prefix('.') {
        let digits = stripped.bytes().take_while(|b| b.is_ascii_digit()).count();
        &stripped[digits..]
    } else {
        rest
    };
    let (explicit_offset, is_utc_z) = if after_frac.is_empty() || after_frac == "Z" {
        (0, true)
    } else if after_frac.len() >= 6 && (after_frac.starts_with('+') || after_frac.starts_with('-'))
    {
        let sign = if after_frac.starts_with('-') { -1 } else { 1 };
        let oh: i64 = after_frac[1..3].parse().ok()?;
        let om: i64 = after_frac[4..6].parse().ok()?;
        (sign * (oh * 3600 + om * 60), false)
    } else {
        return None;
    };
    let naive_secs = days_from_civil(y, mo, d) * 86_400 + h * 3600 + mi * 60 + se;
    Some((naive_secs - explicit_offset, is_utc_z))
}

pub fn local_date_in_timezone(rfc3339: &str, timezone: &str) -> Option<String> {
    let (utc_secs, _) = parse_rfc3339_utc_seconds(rfc3339)?;
    let offset = timezone_offset_seconds(timezone, utc_secs);
    let local_days = (utc_secs + offset).div_euclid(86_400);
    let (y, m, d) = civil_from_days(local_days);
    Some(format!("{y:04}-{m:02}-{d:02}"))
}

pub fn date_days_between(older_iso_date: &str, newer_iso_date: &str) -> Option<i64> {
    if !is_valid_iso_date(older_iso_date) || !is_valid_iso_date(newer_iso_date) {
        return None;
    }
    let d1 = days_from_civil(
        older_iso_date[0..4].parse().ok()?,
        older_iso_date[5..7].parse().ok()?,
        older_iso_date[8..10].parse().ok()?,
    );
    let d2 = days_from_civil(
        newer_iso_date[0..4].parse().ok()?,
        newer_iso_date[5..7].parse().ok()?,
        newer_iso_date[8..10].parse().ok()?,
    );
    Some(d2 - d1)
}

pub fn matches_filter(item: &ConfirmedPerformance, filter: &HistoryFilter) -> bool {
    if !filter.include_pending && item.pending {
        return false;
    }
    if let Some(band) = filter.band_id.as_deref().filter(|v| !v.is_empty()) {
        if item.band_id.as_deref() != Some(band) {
            return false;
        }
    }
    if let Some(song) = filter.song_id.as_deref().filter(|v| !v.is_empty()) {
        if item.song_id != song {
            return false;
        }
    }
    if let Some(singer) = filter.singer_person_id.as_deref().filter(|v| !v.is_empty()) {
        if !item.singers.iter().any(|s| s.person_id == singer) {
            return false;
        }
    }
    if let Some(participant) = filter
        .participant_person_id
        .as_deref()
        .filter(|v| !v.is_empty())
    {
        if !item.participants.iter().any(|p| p.person_id == participant) {
            return false;
        }
    }
    if let Some(part) = filter.instrument_part.as_deref().filter(|v| !v.is_empty()) {
        let want = normalize_instrument_part(part);
        if !item
            .participants
            .iter()
            .any(|p| normalize_instrument_part(&p.part) == want)
        {
            return false;
        }
    }
    if let Some(ev) = filter.event_id.as_deref().filter(|v| !v.is_empty()) {
        if item.event_id != ev {
            return false;
        }
    }
    if let Some(kind) = filter.event_kind {
        if item.event_kind != kind {
            return false;
        }
    }
    if let Some(key_filter) = filter.key.as_deref().filter(|v| !v.is_empty()) {
        if key_filter == "__unknown__" {
            if item.performed_key.is_some() {
                return false;
            }
        } else {
            let want = key_filter.trim().to_ascii_lowercase();
            let matches_main = item
                .performed_key
                .as_deref()
                .is_some_and(|k| k.trim().to_ascii_lowercase() == want);
            let matches_change = item
                .key_changes
                .iter()
                .any(|k| k.trim().to_ascii_lowercase() == want);
            if !matches_main && !matches_change {
                return false;
            }
        }
    }
    match filter.status {
        RecordStatusFilter::All => {}
        RecordStatusFilter::ActiveOnly => {
            if item.voided || item.pending {
                return false;
            }
        }
        RecordStatusFilter::VoidedOnly => {
            if !item.voided {
                return false;
            }
        }
        RecordStatusFilter::PendingOnly => {
            if !item.pending {
                return false;
            }
        }
    }
    let local_date = item.effective_local_date();
    if let Some(from) = filter.from_local_date.as_deref().filter(|v| !v.is_empty()) {
        if local_date.as_str() < from {
            return false;
        }
    }
    if let Some(to) = filter.to_local_date.as_deref().filter(|v| !v.is_empty()) {
        if local_date.as_str() > to {
            return false;
        }
    }
    true
}

pub fn query_confirmed_history(
    records: &[ConfirmedPerformance],
    filter: &HistoryFilter,
) -> PagedHistory {
    let mut matched: Vec<ConfirmedPerformance> = records
        .iter()
        .filter(|item| matches_filter(item, filter))
        .cloned()
        .collect();
    matched.sort_by(|a, b| {
        b.performed_at
            .cmp(&a.performed_at)
            .then_with(|| b.id.cmp(&a.id))
    });
    let total_matched = matched.len();
    let limit = filter.limit.unwrap_or(50).clamp(1, 100);
    let offset = filter.offset.min(total_matched);
    let end = (offset + limit).min(total_matched);
    let items = matched[offset..end].to_vec();
    let next_offset = if end < total_matched { Some(end) } else { None };
    PagedHistory {
        items,
        total_matched,
        next_offset,
    }
}

pub fn compute_history_statistics(
    records: &[ConfirmedPerformance],
    catalog: &[CatalogSongSummary],
    planned: &[PlannedSetlistAppearance],
    filter: &HistoryFilter,
    reference_local_date: Option<&str>,
) -> HistoryStatistics {
    let mut period_filter = filter.clone();
    period_filter.status = RecordStatusFilter::All;
    period_filter.include_pending = true;
    period_filter.limit = None;
    period_filter.offset = 0;

    let scoped: Vec<&ConfirmedPerformance> = records
        .iter()
        .filter(|r| matches_filter(r, &period_filter))
        .collect();

    let mut active_records: Vec<&ConfirmedPerformance> = Vec::new();
    let mut total_voided = 0usize;
    let mut total_pending = 0usize;
    for r in &scoped {
        if r.pending {
            total_pending += 1;
        } else if r.voided {
            total_voided += 1;
        } else {
            active_records.push(*r);
        }
    }

    let catalog_map: BTreeMap<&str, &CatalogSongSummary> =
        catalog.iter().map(|s| (s.id.as_str(), s)).collect();
    let active_catalog_songs = catalog.iter().filter(|s| !s.deleted).count();

    let distinct_events: BTreeSet<&str> =
        active_records.iter().map(|r| r.event_id.as_str()).collect();
    let distinct_songs_performed: BTreeSet<&str> =
        active_records.iter().map(|r| r.song_id.as_str()).collect();

    // 1. Calendar days grouped in event's historical timezone local date.
    let mut day_map: BTreeMap<String, (usize, BTreeSet<String>, BTreeSet<String>)> =
        BTreeMap::new();
    for r in &active_records {
        let day = r.effective_local_date();
        let entry = day_map.entry(day).or_default();
        entry.0 += 1;
        entry.1.insert(r.event_id.clone());
        entry.2.insert(r.song_id.clone());
    }
    let calendar_days = day_map
        .into_iter()
        .map(|(date, (confirmed_count, evs, songs))| CalendarDayBucket {
            date,
            confirmed_count,
            event_count: evs.len(),
            song_ids: songs.into_iter().collect(),
        })
        .collect();

    // 2. Song usage stats: every active song in catalog + historical deleted songs present in records.
    struct SongAcc {
        title: String,
        deleted: bool,
        count: usize,
        last_at: Option<String>,
        last_date: Option<String>,
    }
    let mut song_acc: BTreeMap<String, SongAcc> = BTreeMap::new();
    for song in catalog {
        if !song.deleted {
            song_acc.insert(
                song.id.clone(),
                SongAcc {
                    title: song.title.clone(),
                    deleted: false,
                    count: 0,
                    last_at: None,
                    last_date: None,
                },
            );
        }
    }
    for r in &active_records {
        let local_date = r.effective_local_date();
        let entry = song_acc.entry(r.song_id.clone()).or_insert_with(|| {
            let cat = catalog_map.get(r.song_id.as_str());
            let title = if !r.song_title.trim().is_empty() {
                r.song_title.clone()
            } else if let Some(c) = cat {
                c.title.clone()
            } else {
                r.song_id.clone()
            };
            SongAcc {
                title,
                deleted: cat.is_some_and(|c| c.deleted),
                count: 0,
                last_at: None,
                last_date: None,
            }
        });
        entry.count += 1;
        if entry
            .last_at
            .as_deref()
            .is_none_or(|prev| r.performed_at.as_str() > prev)
        {
            entry.last_at = Some(r.performed_at.clone());
            entry.last_date = Some(local_date);
        }
    }

    let mut song_usage: Vec<SongUsageStat> = song_acc
        .into_iter()
        .map(|(song_id, acc)| {
            let days_since_last = match (acc.last_date.as_deref(), reference_local_date) {
                (Some(last), Some(today)) => date_days_between(last, today),
                _ => None,
            };
            SongUsageStat {
                song_id,
                song_title: acc.title,
                confirmed_count: acc.count,
                last_performed_at: acc.last_at,
                last_local_date: acc.last_date,
                days_since_last,
                never_performed: acc.count == 0,
                deleted_in_catalog: acc.deleted,
            }
        })
        .collect();
    song_usage.sort_by(|a, b| {
        b.confirmed_count
            .cmp(&a.confirmed_count)
            .then_with(|| b.last_local_date.cmp(&a.last_local_date))
            .then_with(|| a.song_title.cmp(&b.song_title))
    });

    let most_played: Vec<SongUsageStat> = song_usage
        .iter()
        .filter(|s| s.confirmed_count > 0)
        .take(10)
        .cloned()
        .collect();
    let mut least_played: Vec<SongUsageStat> = song_usage
        .iter()
        .filter(|s| s.confirmed_count > 0 && !s.deleted_in_catalog)
        .cloned()
        .collect();
    least_played.sort_by(|a, b| {
        a.confirmed_count
            .cmp(&b.confirmed_count)
            .then_with(|| a.last_local_date.cmp(&b.last_local_date))
            .then_with(|| a.song_title.cmp(&b.song_title))
    });
    least_played.truncate(10);
    let mut never_performed: Vec<SongUsageStat> = song_usage
        .iter()
        .filter(|s| s.never_performed && !s.deleted_in_catalog)
        .cloned()
        .collect();
    never_performed.sort_by(|a, b| a.song_title.cmp(&b.song_title));

    // 3. Singer key histories (modal excludes unknown keys; reports unknown_count and ties explicitly).
    struct SingerSongAcc {
        singer_name: String,
        song_title: String,
        key_counts: BTreeMap<String, usize>,
        unknown_count: usize,
        total_performances: usize,
        last_local_date: String,
    }
    let mut singer_acc: BTreeMap<(String, String), SingerSongAcc> = BTreeMap::new();
    for r in &active_records {
        let local_date = r.effective_local_date();
        let resolved_title = if !r.song_title.trim().is_empty() {
            r.song_title.clone()
        } else {
            catalog_map
                .get(r.song_id.as_str())
                .map(|c| c.title.clone())
                .unwrap_or_else(|| r.song_id.clone())
        };
        for singer in &r.singers {
            let key = (singer.person_id.clone(), r.song_id.clone());
            let acc = singer_acc.entry(key).or_insert_with(|| SingerSongAcc {
                singer_name: singer.display_name.clone(),
                song_title: resolved_title.clone(),
                key_counts: BTreeMap::new(),
                unknown_count: 0,
                total_performances: 0,
                last_local_date: local_date.clone(),
            });
            acc.total_performances += 1;
            if local_date > acc.last_local_date {
                acc.last_local_date = local_date.clone();
            }
            if let Some(pk) = r
                .performed_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                *acc.key_counts.entry(pk.to_string()).or_insert(0) += 1;
            } else {
                acc.unknown_count += 1;
            }
        }
    }
    let mut singer_key_histories: Vec<SingerKeyHistoryStat> = singer_acc
        .into_iter()
        .map(|((singer_person_id, song_id), acc)| {
            let max_freq = acc.key_counts.values().copied().max().unwrap_or(0);
            let top_keys: Vec<String> = if max_freq > 0 {
                acc.key_counts
                    .iter()
                    .filter(|(_, count)| **count == max_freq)
                    .map(|(k, _)| k.clone())
                    .collect()
            } else {
                Vec::new()
            };
            let key_tie = top_keys.len() > 1;
            let modal_key = if top_keys.len() == 1 {
                Some(top_keys[0].clone())
            } else {
                None
            };
            SingerKeyHistoryStat {
                singer_person_id,
                singer_name: acc.singer_name,
                song_id,
                song_title: acc.song_title,
                modal_key,
                key_tie,
                key_counts: acc.key_counts,
                unknown_count: acc.unknown_count,
                total_performances: acc.total_performances,
                last_local_date: acc.last_local_date,
            }
        })
        .collect();
    singer_key_histories.sort_by(|a, b| {
        b.total_performances
            .cmp(&a.total_performances)
            .then_with(|| a.singer_name.cmp(&b.singer_name))
            .then_with(|| a.song_title.cmp(&b.song_title))
    });

    // 4. Instrument participation: unique (performance_id, normalized_part) pairs, never inflating global totals.
    struct PartAcc {
        display: String,
        perf_ids: BTreeSet<String>,
        event_ids: BTreeSet<String>,
        musicians: BTreeSet<String>,
    }
    let mut part_acc: BTreeMap<String, PartAcc> = BTreeMap::new();
    for r in &active_records {
        for p in &r.participants {
            let norm = normalize_instrument_part(&p.part);
            if norm.is_empty() {
                continue;
            }
            let acc = part_acc.entry(norm.clone()).or_insert_with(|| PartAcc {
                display: display_instrument_part(&p.part),
                perf_ids: BTreeSet::new(),
                event_ids: BTreeSet::new(),
                musicians: BTreeSet::new(),
            });
            acc.perf_ids.insert(r.id.clone());
            acc.event_ids.insert(r.event_id.clone());
            acc.musicians.insert(p.display_name.clone());
        }
    }
    let mut instrument_participation: Vec<InstrumentParticipationStat> = part_acc
        .into_iter()
        .map(|(normalized_part, acc)| InstrumentParticipationStat {
            normalized_part,
            display_part: acc.display,
            performance_count: acc.perf_ids.len(),
            distinct_event_count: acc.event_ids.len(),
            musician_names: acc.musicians.into_iter().collect(),
        })
        .collect();
    instrument_participation.sort_by(|a, b| {
        b.performance_count
            .cmp(&a.performance_count)
            .then_with(|| a.display_part.cmp(&b.display_part))
    });

    // 5. Monthly and yearly comparisons (grouped by historical event timezone local date).
    let monthly_comparisons = build_period_comparisons(&active_records, true);
    let yearly_comparisons = build_period_comparisons(&active_records, false);

    // 6. Planned vs Actual per event.
    let mut by_event_planned: BTreeMap<String, Vec<&PlannedSetlistAppearance>> = BTreeMap::new();
    for p in planned {
        by_event_planned
            .entry(p.event_id.clone())
            .or_default()
            .push(p);
    }
    let mut by_event_actual: BTreeMap<String, Vec<&ConfirmedPerformance>> = BTreeMap::new();
    for r in &active_records {
        by_event_actual
            .entry(r.event_id.clone())
            .or_default()
            .push(r);
    }
    let mut planned_vs_actual = Vec::new();
    for (event_id, mut entries) in by_event_planned {
        entries.sort_by_key(|e| e.position);
        let event_name = entries[0].event_name.clone();
        let setlist_id = entries[0].setlist_id.clone();
        let planned_ids: BTreeSet<&str> = entries.iter().map(|e| e.entry_id.as_str()).collect();
        let actuals = by_event_actual.get(&event_id).cloned().unwrap_or_default();

        let mut matched_entry_ids = BTreeSet::new();
        let mut improvised_count = 0usize;
        let mut key_differences = Vec::new();

        for r in &actuals {
            if let Some(eid) = r.setlist_entry_id.as_deref() {
                if planned_ids.contains(eid) && !r.improvised {
                    matched_entry_ids.insert(eid.to_string());
                    let planned_entry = entries.iter().find(|e| e.entry_id == eid);
                    let p_key = r
                        .planned_key
                        .clone()
                        .or_else(|| planned_entry.and_then(|e| e.planned_key.clone()));
                    if p_key != r.performed_key {
                        key_differences.push(PlannedKeyDifference {
                            performance_id: r.id.clone(),
                            entry_id: eid.to_string(),
                            song_title: if !r.song_title.is_empty() {
                                r.song_title.clone()
                            } else {
                                planned_entry
                                    .map(|e| e.song_title.clone())
                                    .unwrap_or_default()
                            },
                            planned_key: p_key,
                            performed_key: r.performed_key.clone(),
                        });
                    }
                    continue;
                }
            }
            improvised_count += 1;
        }

        let omitted_entries = entries
            .iter()
            .filter(|e| !matched_entry_ids.contains(&e.entry_id))
            .map(|e| OmittedPlannedItem {
                entry_id: e.entry_id.clone(),
                song_id: e.song_id.clone(),
                song_title: e.song_title.clone(),
                planned_key: e.planned_key.clone(),
            })
            .collect();

        planned_vs_actual.push(PlannedVsActualEventStat {
            event_id,
            event_name,
            setlist_id,
            planned_count: entries.len(),
            matched_planned_count: matched_entry_ids.len(),
            omitted_entries,
            improvised_count,
            key_differences,
        });
    }

    HistoryStatistics {
        history_status: if active_records.is_empty() {
            "empty_history".into()
        } else {
            "has_confirmed_history".into()
        },
        total_confirmed: active_records.len(),
        total_voided,
        total_pending,
        distinct_events: distinct_events.len(),
        distinct_songs_performed: distinct_songs_performed.len(),
        active_catalog_songs,
        calendar_days,
        song_usage,
        most_played,
        least_played,
        never_performed,
        singer_key_histories,
        instrument_participation,
        monthly_comparisons,
        yearly_comparisons,
        planned_vs_actual,
    }
}

fn build_period_comparisons(
    records: &[&ConfirmedPerformance],
    monthly: bool,
) -> Vec<PeriodComparisonStat> {
    let mut map: BTreeMap<String, (usize, BTreeSet<String>, BTreeSet<String>)> = BTreeMap::new();
    for r in records {
        let local_date = r.effective_local_date();
        let period: String = if monthly {
            local_date.chars().take(7).collect()
        } else {
            local_date.chars().take(4).collect()
        };
        if (monthly && period.len() != 7) || (!monthly && period.len() != 4) {
            continue;
        }
        let acc = map.entry(period).or_default();
        acc.0 += 1;
        acc.1.insert(r.event_id.clone());
        acc.2.insert(r.song_id.clone());
    }

    let ordered: Vec<(String, usize, usize, usize)> = map
        .into_iter()
        .map(|(p, (c, evs, songs))| (p, c, evs.len(), songs.len()))
        .collect();

    let mut out = Vec::with_capacity(ordered.len());
    for (idx, (period, confirmed_count, event_count, distinct_songs)) in ordered.iter().enumerate()
    {
        let (previous_period, previous_count) = if idx > 0 {
            (Some(ordered[idx - 1].0.clone()), ordered[idx - 1].1)
        } else {
            (None, 0)
        };
        out.push(PeriodComparisonStat {
            period: period.clone(),
            confirmed_count: *confirmed_count,
            event_count: *event_count,
            distinct_songs: *distinct_songs,
            previous_period,
            previous_count,
            delta_count: (*confirmed_count as i64) - (previous_count as i64),
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_page_boundaries_preserve_order_filters_and_totals() {
        for count in [99, 100, 101, 1400] {
            let records: Vec<_> = (0..count)
                .map(|index| {
                    let mut row = mk_perf(
                        &format!("{index:04}"),
                        "event",
                        if index % 2 == 0 { "even" } else { "odd" },
                        Some("C"),
                        "2026-03-29T22:30:00Z",
                        "Europe/Madrid",
                    );
                    row.voided = index % 11 == 0;
                    row
                })
                .collect();
            for song in [None, Some("even")] {
                let mut filter = HistoryFilter {
                    song_id: song.map(str::to_string),
                    limit: Some(100),
                    ..HistoryFilter::default()
                };
                let expected: Vec<_> = records
                    .iter()
                    .rev()
                    .filter(|row| song.is_none_or(|id| row.song_id == id))
                    .collect();
                let mut ids = Vec::new();
                loop {
                    let page = query_confirmed_history(&records, &filter);
                    assert_eq!(page.total_matched, expected.len());
                    assert_eq!(page.items.len(), (expected.len() - filter.offset).min(100));
                    ids.extend(page.items.into_iter().map(|row| row.id));
                    assert_eq!(
                        page.next_offset,
                        (ids.len() < expected.len()).then_some(ids.len())
                    );
                    let Some(next) = page.next_offset else { break };
                    filter.offset = next;
                }
                assert!(ids
                    .iter()
                    .map(String::as_str)
                    .eq(expected.iter().map(|row| row.id.as_str())));
                let stats =
                    compute_history_statistics(&records, &[], &[], &filter, Some("2026-03-31"));
                assert_eq!(
                    stats.total_voided,
                    expected.iter().filter(|row| row.voided).count()
                );
                assert_eq!(stats.total_confirmed, expected.len() - stats.total_voided);
                assert!(stats
                    .song_usage
                    .iter()
                    .all(|song| song.days_since_last == Some(1)));
            }
        }
    }

    fn mk_perf(
        id: &str,
        event_id: &str,
        song_id: &str,
        key: Option<&str>,
        at: &str,
        tz: &str,
    ) -> ConfirmedPerformance {
        ConfirmedPerformance {
            id: id.into(),
            band_id: Some("band-1".into()),
            event_id: event_id.into(),
            event_name: "Culto".into(),
            event_kind: EventKind::Service,
            timezone: tz.into(),
            song_id: song_id.into(),
            revision: 1,
            song_title: format!("Title {song_id}"),
            setlist_id: None,
            setlist_revision: None,
            setlist_entry_id: None,
            improvised: true,
            planned_key: None,
            performed_key: key.map(str::to_string),
            key_changes: Vec::new(),
            performed_at: at.into(),
            local_date: None,
            recorded_by: Some("user-1".into()),
            director: None,
            participants: vec![
                HistoricalParticipant {
                    person_id: "p1".into(),
                    display_name: "Ana".into(),
                    part: "guitarra".into(),
                },
                HistoricalParticipant {
                    person_id: "p2".into(),
                    display_name: "Luis".into(),
                    part: "Voz".into(),
                },
            ],
            singers: vec![HistoricalPerson {
                person_id: "p2".into(),
                display_name: "Luis".into(),
            }],
            voided: false,
            void_reason: None,
            voided_by: None,
            supersedes_performance_id: None,
            pending: false,
        }
    }

    #[test]
    fn domain_statistics_preserve_snapshots_dst_dates_unknown_keys_and_participant_dedup() {
        // 2026-03-29 in Europe/Madrid transitions from +01:00 to +02:00 at 01:00Z.
        // 2026-03-28T23:30:00Z is already 2026-03-29 00:30 CET (+01:00) in Madrid.
        let mut r1 = mk_perf(
            "p-1",
            "ev-1",
            "s-1",
            Some("G"),
            "2026-03-28T23:30:00Z",
            "Europe/Madrid",
        );
        r1.setlist_id = Some("set-1".into());
        r1.setlist_entry_id = Some("entry-1".into());
        r1.improvised = false;
        r1.planned_key = Some("F".into());

        // Same song sung second time on the same day with unknown key + 2 singers.
        let mut r2 = mk_perf(
            "p-2",
            "ev-1",
            "s-1",
            None,
            "2026-03-29T10:00:00Z",
            "Europe/Madrid",
        );
        r2.singers.push(HistoricalPerson {
            person_id: "p1".into(),
            display_name: "Ana".into(),
        });

        // Voided record must NOT count toward active statistics.
        let mut r_void = mk_perf(
            "p-3",
            "ev-1",
            "s-2",
            Some("D"),
            "2026-03-29T11:00:00Z",
            "Europe/Madrid",
        );
        r_void.voided = true;
        r_void.void_reason = Some("Error".into());

        // Pending offline record must NOT count toward confirmed statistics.
        let mut r_pending = mk_perf(
            "p-4",
            "ev-2",
            "s-2",
            Some("C"),
            "2026-04-05T10:00:00Z",
            "Europe/Madrid",
        );
        r_pending.pending = true;

        let catalog = vec![
            CatalogSongSummary {
                id: "s-1".into(),
                title: "Gracia".into(),
                deleted: false,
            },
            CatalogSongSummary {
                id: "s-2".into(),
                title: "Luz".into(),
                deleted: false,
            },
            CatalogSongSummary {
                id: "s-3".into(),
                title: "Nueva Nunca Cantada".into(),
                deleted: false,
            },
        ];
        let planned = vec![
            PlannedSetlistAppearance {
                event_id: "ev-1".into(),
                event_name: "Culto".into(),
                setlist_id: "set-1".into(),
                setlist_revision: 1,
                entry_id: "entry-1".into(),
                position: 0,
                song_id: "s-1".into(),
                revision: 1,
                song_title: "Gracia".into(),
                planned_key: Some("F".into()),
            },
            PlannedSetlistAppearance {
                event_id: "ev-1".into(),
                event_name: "Culto".into(),
                setlist_id: "set-1".into(),
                setlist_revision: 1,
                entry_id: "entry-2".into(),
                position: 1,
                song_id: "s-3".into(),
                revision: 1,
                song_title: "Nueva Nunca Cantada".into(),
                planned_key: Some("C".into()),
            },
        ];

        let stats = compute_history_statistics(
            &[r1, r2, r_void, r_pending],
            &catalog,
            &planned,
            &HistoryFilter::default(),
            Some("2026-04-10"),
        );

        assert_eq!(stats.total_confirmed, 2);
        assert_eq!(stats.total_voided, 1);
        assert_eq!(stats.total_pending, 1);
        // Both r1 and r2 fall on local date 2026-03-29 in Europe/Madrid.
        assert_eq!(stats.calendar_days.len(), 1);
        assert_eq!(stats.calendar_days[0].date, "2026-03-29");
        assert_eq!(stats.calendar_days[0].confirmed_count, 2);

        // Multiple participants must NOT multiply global or instrument counts.
        assert_eq!(stats.instrument_participation.len(), 2);
        assert_eq!(stats.instrument_participation[0].performance_count, 2);

        // Unknown key is excluded from modal key and tracked separately.
        let luis_stat = stats
            .singer_key_histories
            .iter()
            .find(|s| s.singer_person_id == "p2" && s.song_id == "s-1")
            .unwrap();
        assert_eq!(luis_stat.modal_key.as_deref(), Some("G"));
        assert_eq!(luis_stat.unknown_count, 1);
        assert_eq!(luis_stat.total_performances, 2);

        // Never performed distinguishes s-2 (only voided/pending) and s-3 from active catalog.
        assert_eq!(stats.never_performed.len(), 2);
        // Planned vs actual compares entry-1 matched with key diff F->G, entry-2 omitted, r2 improvised.
        assert_eq!(stats.planned_vs_actual.len(), 1);
        assert_eq!(stats.planned_vs_actual[0].matched_planned_count, 1);
        assert_eq!(stats.planned_vs_actual[0].omitted_entries.len(), 1);
        assert_eq!(stats.planned_vs_actual[0].improvised_count, 1);
        assert_eq!(stats.planned_vs_actual[0].key_differences.len(), 1);
        assert_eq!(stats.song_usage[0].days_since_last, Some(12));
    }

    #[test]
    fn multi_year_synthetic_history_volume_scales_deterministically() {
        let mut records = Vec::with_capacity(1400);
        let keys = ["C", "D", "E", "F", "G", "A", "Bb"];
        let catalog: Vec<CatalogSongSummary> = (0..52)
            .map(|s| CatalogSongSummary {
                id: format!("song-{s:02}"),
                title: format!("Himno Sintético {s:02}"),
                deleted: false,
            })
            .collect();

        // 5 years (260 weeks * 5 songs = 1300 active) + 100 voided records across 12 musicians.
        for week in 0..260usize {
            let year = 2021 + (week / 52);
            let month = ((week % 52) * 12 / 52) + 1;
            let day = (week % 28) + 1;
            let ev_id = format!("ev-{week:03}");
            let ev_date = format!("{year:04}-{month:02}-{day:02}T10:00:00Z");
            for slot in 0..5usize {
                let song_idx = (week * 5 + slot) % 50; // leave song-50 & song-51 never performed
                let singer_idx = (week + slot) % 6;
                let performed_key = if (week + slot) % 13 == 0 {
                    None
                } else {
                    Some(keys[(week + slot) % keys.len()].to_string())
                };
                records.push(ConfirmedPerformance {
                    id: format!("p-{week:03}-{slot}"),
                    band_id: Some("band-1".into()),
                    event_id: ev_id.clone(),
                    event_name: format!("Culto #{week}"),
                    event_kind: if week % 3 == 0 {
                        EventKind::Service
                    } else if week % 3 == 1 {
                        EventKind::Rehearsal
                    } else {
                        EventKind::Meeting
                    },
                    timezone: "Europe/Madrid".into(),
                    song_id: format!("song-{song_idx:02}"),
                    revision: 1,
                    song_title: format!("Himno Sintético {song_idx:02}"),
                    setlist_id: None,
                    setlist_revision: None,
                    setlist_entry_id: None,
                    improvised: slot == 4,
                    planned_key: None,
                    performed_key,
                    key_changes: vec![],
                    performed_at: ev_date.clone(),
                    local_date: None,
                    recorded_by: Some("user-1".into()),
                    director: None,
                    participants: vec![
                        HistoricalParticipant {
                            person_id: format!("m-{singer_idx}"),
                            display_name: format!("Cantante {singer_idx}"),
                            part: "Voz".into(),
                        },
                        HistoricalParticipant {
                            person_id: format!("g-{}", slot % 4),
                            display_name: format!("Músico {}", slot % 4),
                            part: "Guitarra".into(),
                        },
                        HistoricalParticipant {
                            person_id: "t-0".into(),
                            display_name: "Pianista 0".into(),
                            part: "Teclado".into(),
                        },
                    ],
                    singers: vec![HistoricalPerson {
                        person_id: format!("m-{singer_idx}"),
                        display_name: format!("Cantante {singer_idx}"),
                    }],
                    voided: false,
                    void_reason: None,
                    voided_by: None,
                    supersedes_performance_id: None,
                    pending: false,
                });
            }
        }
        for v in 0..100usize {
            records.push(ConfirmedPerformance {
                id: format!("v-{v:03}"),
                band_id: Some("band-1".into()),
                event_id: "ev-void".into(),
                event_name: "Culto anulado".into(),
                event_kind: EventKind::Service,
                timezone: "Europe/Madrid".into(),
                song_id: "song-50".into(),
                revision: 1,
                song_title: "Himno Sintético 50".into(),
                setlist_id: None,
                setlist_revision: None,
                setlist_entry_id: None,
                improvised: true,
                planned_key: None,
                performed_key: Some("C".into()),
                key_changes: vec![],
                performed_at: "2025-12-01T10:00:00Z".into(),
                local_date: None,
                recorded_by: Some("user-1".into()),
                director: None,
                participants: vec![],
                singers: vec![],
                voided: true,
                void_reason: Some("Anulada sintética".into()),
                voided_by: Some("user-1".into()),
                supersedes_performance_id: None,
                pending: false,
            });
        }

        let t0 = std::time::Instant::now();
        let page = query_confirmed_history(
            &records,
            &HistoryFilter {
                status: RecordStatusFilter::ActiveOnly,
                limit: Some(50),
                ..HistoryFilter::default()
            },
        );
        let query_ms = t0.elapsed().as_millis();

        let t1 = std::time::Instant::now();
        let stats = compute_history_statistics(
            &records,
            &catalog,
            &[],
            &HistoryFilter::default(),
            Some("2026-01-01"),
        );
        let stats_ms = t1.elapsed().as_millis();
        eprintln!(
            "S7.6-J synthetic 5y benchmark (1400 records): query_ms={query_ms}, stats_ms={stats_ms}"
        );

        assert_eq!(page.total_matched, 1300);
        assert_eq!(page.items.len(), 50);
        assert_eq!(stats.total_confirmed, 1300);
        assert_eq!(stats.total_voided, 100);
        assert_eq!(stats.distinct_songs_performed, 50);
        assert_eq!(stats.never_performed.len(), 2);
        // 3 instruments each participated in all 1300 active performances (not 3900).
        assert!(stats
            .instrument_participation
            .iter()
            .all(|i| i.performance_count == 1300));
    }
}
