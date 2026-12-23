//! Portable versioned backup container and restore planning domain (S7.5-B..D).
use crate::rehearsal::Setlist;
use crate::{PresentationTheme, ServiceEntry, Song};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

pub const FORMAT_ID: &str = "proyecta-backup";
pub const FORMAT_VERSION: u32 = 1;
pub const MIN_BACKUP_PASSWORD_CHARS: usize = 8;
pub const DEFAULT_MEDIA_THRESHOLD_BYTES: u64 = 25 * 1024 * 1024;
pub const DESKTOP_MAX_MEDIA_THRESHOLD_BYTES: u64 = 250 * 1024 * 1024;
pub const MAX_MANIFEST_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_PAYLOAD_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_MEDIA_ENTRY_BYTES: usize = 260 * 1024 * 1024;
pub const MAX_ARCHIVE_ENTRIES: usize = 4096;
pub const MAX_COMPRESSION_RATIO: u64 = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BackupPlatform {
    DesktopWindows,
    EnsayoAndroid,
    EnsayoPwa,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BackupKind {
    Manual,
    AutoDaily,
    PreMigration,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupEncryptionInfo {
    pub algorithm: String,
    pub version: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupContentsSummary {
    pub songs: usize,
    pub setlists: usize,
    pub personal_variants: usize,
    pub detached_variants: usize,
    pub singer_keys: usize,
    pub has_service: bool,
    pub media_embedded: usize,
    pub media_referenced_only: usize,
    pub preferences_included: bool,
    pub display_profiles: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupMediaRef {
    pub id: Uuid,
    pub sha256: String,
    pub name: String,
    pub relative_path: String,
    pub mime: String,
    pub size_bytes: u64,
    pub embedded: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archive_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupManifest {
    pub format: String,
    pub format_version: u32,
    pub backup_id: Uuid,
    pub app_version: String,
    pub created_at_ms: u64,
    pub created_at_iso: String,
    pub source_platform: BackupPlatform,
    pub kind: BackupKind,
    pub encrypted: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub encryption: Option<BackupEncryptionInfo>,
    pub payload_sha256: String,
    #[serde(default)]
    pub payload_uncompressed_bytes: u64,
    pub contents: BackupContentsSummary,
    #[serde(default)]
    pub media: Vec<BackupMediaRef>,
    pub includes_preferences: bool,
    #[serde(default)]
    pub platform_warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupPersonalVariant {
    pub song_id: Uuid,
    pub song_title: String,
    pub song_key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_revision: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_edit_song: Option<Song>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupSingerKey {
    pub song_id: Uuid,
    pub key: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DetachedVariant {
    pub id: Uuid,
    pub song_id: Uuid,
    pub song_title: String,
    pub song_key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub singer_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_revision: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_edit_song: Option<Song>,
    pub detached_at_ms: u64,
    pub source_backup_id: Uuid,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupService {
    pub service_name: String,
    pub service_date: String,
    #[serde(default)]
    pub entries: Vec<ServiceEntry>,
    pub theme: PresentationTheme,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupPreferences {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub desktop_ui: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ensayo_ui: Option<Value>,
    #[serde(default)]
    pub display_profiles: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupPayload {
    pub format_version: u32,
    #[serde(default)]
    pub songs: Vec<Song>,
    #[serde(default)]
    pub setlists: Vec<Setlist>,
    #[serde(default)]
    pub personal_variants: Vec<BackupPersonalVariant>,
    #[serde(default)]
    pub detached_variants: Vec<DetachedVariant>,
    #[serde(default)]
    pub singer_keys: Vec<BackupSingerKey>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub service: Option<BackupService>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preferences: Option<BackupPreferences>,
}

impl Default for BackupPayload {
    fn default() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            songs: Vec::new(),
            setlists: Vec::new(),
            personal_variants: Vec::new(),
            detached_variants: Vec::new(),
            singer_keys: Vec::new(),
            service: None,
            preferences: None,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct BackupEntropy {
    pub salt: [u8; 16],
    pub seed: [u8; 32],
}

#[derive(Debug, Clone)]
pub struct MediaAssetInput {
    pub meta: BackupMediaRef,
    pub bytes: Option<Vec<u8>>,
}

#[derive(Debug, Clone)]
pub struct LoadedBackup {
    pub manifest: BackupManifest,
    pub payload: BackupPayload,
    pub media_bytes: BTreeMap<Uuid, Vec<u8>>,
}

#[derive(Debug, Clone)]
pub struct BackupMetadataArgs {
    pub backup_id: Uuid,
    pub app_version: String,
    pub created_at_ms: u64,
    pub created_at_iso: String,
    pub source_platform: BackupPlatform,
    pub kind: BackupKind,
    pub platform_warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RestoreCategories {
    pub songs: bool,
    pub setlists: bool,
    pub personal_variants: bool,
    pub detached_variants: bool,
    pub singer_keys: bool,
    pub service: bool,
    pub media: bool,
    pub preferences: bool,
}

impl Default for RestoreCategories {
    fn default() -> Self {
        Self {
            songs: true,
            setlists: true,
            personal_variants: true,
            detached_variants: true,
            singer_keys: true,
            service: true,
            media: true,
            preferences: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ConflictResolution {
    KeepLocal,
    ReplaceWithBackup,
    KeepBothNewUuid,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreConflictItem {
    pub key: String,
    pub kind: String,
    pub id: Uuid,
    pub title: String,
    pub local_summary: String,
    pub backup_summary: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreMediaStatus {
    pub id: Uuid,
    pub name: String,
    pub relative_path: String,
    pub sha256: String,
    pub size_bytes: u64,
    pub status: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct LocalRestoreState {
    pub songs: Vec<Song>,
    pub setlists: Vec<Setlist>,
    pub personal_variants: Vec<BackupPersonalVariant>,
    pub detached_variants: Vec<DetachedVariant>,
    pub singer_keys: Vec<BackupSingerKey>,
    pub known_base_song_ids: BTreeSet<Uuid>,
    pub service: Option<BackupService>,
    pub preferences: Option<BackupPreferences>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestorePreview {
    pub manifest: BackupManifest,
    pub target_platform: BackupPlatform,
    pub songs_new: usize,
    pub songs_identical: usize,
    pub songs_conflicts: Vec<RestoreConflictItem>,
    pub setlists_new: usize,
    pub setlists_identical: usize,
    pub setlists_conflicts: Vec<RestoreConflictItem>,
    pub variants_matched_new: usize,
    pub variants_identical: usize,
    pub variants_conflicts: Vec<RestoreConflictItem>,
    pub variants_detached_new: usize,
    pub variants_detached_identical: usize,
    pub singer_keys_new: usize,
    pub singer_keys_identical: usize,
    pub singer_keys_conflicts: Vec<RestoreConflictItem>,
    pub service_status: String,
    pub preferences_status: String,
    pub media: Vec<RestoreMediaStatus>,
    pub missing_dependencies: Vec<String>,
    pub warnings: Vec<String>,
}

impl RestorePreview {
    pub fn has_conflicts(&self) -> bool {
        !self.songs_conflicts.is_empty()
            || !self.setlists_conflicts.is_empty()
            || !self.variants_conflicts.is_empty()
            || !self.singer_keys_conflicts.is_empty()
            || self.service_status == "conflict"
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RestoreApplyRequest {
    pub categories: RestoreCategories,
    pub resolutions: BTreeMap<String, ConflictResolution>,
    pub batch_resolution: Option<ConflictResolution>,
    pub now_ms: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreApplyOutcome {
    pub songs_added: usize,
    pub songs_replaced: usize,
    pub songs_duplicated: usize,
    pub setlists_added: usize,
    pub setlists_replaced: usize,
    pub setlists_duplicated: usize,
    pub variants_added: usize,
    pub variants_replaced: usize,
    pub detached_added: usize,
    pub singer_keys_added: usize,
    pub singer_keys_replaced: usize,
    pub service_applied: bool,
    pub preferences_applied: bool,
    pub skipped_identical: usize,
    pub kept_local_conflicts: usize,
    pub warnings: Vec<String>,
}

fn resolve_conflict(
    request: &RestoreApplyRequest,
    key: &str,
) -> Result<ConflictResolution, String> {
    request
        .resolutions
        .get(key)
        .copied()
        .or(request.batch_resolution)
        .ok_or_else(|| {
            format!("Conflicto sin decisión explícita ({key}); revisa la previsualización")
        })
}

fn same_variant_content(a: &BackupPersonalVariant, b: &BackupPersonalVariant) -> bool {
    a.variant == b.variant
        && a.local_edit_song == b.local_edit_song
        && a.base_revision == b.base_revision
}

fn detached_matches_personal(d: &DetachedVariant, v: &BackupPersonalVariant) -> bool {
    d.song_id == v.song_id
        && d.variant == v.variant
        && d.local_edit_song == v.local_edit_song
        && d.base_revision == v.base_revision
}

fn detached_semantically_equal(a: &DetachedVariant, b: &DetachedVariant) -> bool {
    a.id == b.id
        || (a.song_id == b.song_id
            && a.variant == b.variant
            && a.local_edit_song == b.local_edit_song
            && a.singer_key == b.singer_key)
}

fn effective_base_song_ids(
    local: &LocalRestoreState,
    payload: &BackupPayload,
    include_backup_songs: bool,
) -> BTreeSet<Uuid> {
    let mut ids: BTreeSet<Uuid> = local.songs.iter().map(|s| s.id).collect();
    ids.extend(local.known_base_song_ids.iter().copied());
    if include_backup_songs {
        ids.extend(payload.songs.iter().map(|s| s.id));
    }
    ids
}

pub fn build_restore_preview(
    local: &LocalRestoreState,
    loaded: &LoadedBackup,
    target_platform: BackupPlatform,
    categories: &RestoreCategories,
    existing_media_sha256: &BTreeSet<String>,
) -> RestorePreview {
    let payload = &loaded.payload;
    let mut preview = RestorePreview {
        manifest: loaded.manifest.clone(),
        target_platform,
        songs_new: 0,
        songs_identical: 0,
        songs_conflicts: Vec::new(),
        setlists_new: 0,
        setlists_identical: 0,
        setlists_conflicts: Vec::new(),
        variants_matched_new: 0,
        variants_identical: 0,
        variants_conflicts: Vec::new(),
        variants_detached_new: 0,
        variants_detached_identical: 0,
        singer_keys_new: 0,
        singer_keys_identical: 0,
        singer_keys_conflicts: Vec::new(),
        service_status: "none".into(),
        preferences_status: "none".into(),
        media: Vec::new(),
        missing_dependencies: Vec::new(),
        warnings: loaded.manifest.platform_warnings.clone(),
    };

    let local_songs: BTreeMap<Uuid, &Song> = local.songs.iter().map(|s| (s.id, s)).collect();
    if categories.songs {
        for song in &payload.songs {
            if let Some(existing) = local_songs.get(&song.id) {
                if *existing == song {
                    preview.songs_identical += 1;
                } else {
                    preview.songs_conflicts.push(RestoreConflictItem {
                        key: format!("song:{}", song.id),
                        kind: "song".into(),
                        id: song.id,
                        title: song.title.clone(),
                        local_summary: format!("{} ({})", existing.title, existing.key),
                        backup_summary: format!("{} ({})", song.title, song.key),
                    });
                }
            } else {
                preview.songs_new += 1;
            }
        }
    }

    let available_songs = effective_base_song_ids(local, payload, categories.songs);
    let local_setlists: BTreeMap<Uuid, &Setlist> =
        local.setlists.iter().map(|s| (s.id, s)).collect();
    if categories.setlists {
        for setlist in &payload.setlists {
            for entry in &setlist.entries {
                if !available_songs.contains(&entry.song_id) {
                    preview.missing_dependencies.push(format!(
                        "El repertorio '{}' referencia la canción {} no disponible en local",
                        setlist.name, entry.song_id
                    ));
                }
            }
            if let Some(existing) = local_setlists.get(&setlist.id) {
                if *existing == setlist {
                    preview.setlists_identical += 1;
                } else {
                    preview.setlists_conflicts.push(RestoreConflictItem {
                        key: format!("setlist:{}", setlist.id),
                        kind: "setlist".into(),
                        id: setlist.id,
                        title: setlist.name.clone(),
                        local_summary: format!(
                            "{} ({} temas)",
                            existing.name,
                            existing.entries.len()
                        ),
                        backup_summary: format!(
                            "{} ({} temas)",
                            setlist.name,
                            setlist.entries.len()
                        ),
                    });
                }
            } else {
                preview.setlists_new += 1;
            }
        }
    }

    let local_variants: BTreeMap<Uuid, &BackupPersonalVariant> = local
        .personal_variants
        .iter()
        .map(|v| (v.song_id, v))
        .collect();
    if categories.personal_variants {
        for variant in &payload.personal_variants {
            if available_songs.contains(&variant.song_id) {
                if let Some(existing) = local_variants.get(&variant.song_id) {
                    if same_variant_content(existing, variant) {
                        preview.variants_identical += 1;
                    } else {
                        preview.variants_conflicts.push(RestoreConflictItem {
                            key: format!("variant:{}", variant.song_id),
                            kind: "variant".into(),
                            id: variant.song_id,
                            title: if variant.song_title.is_empty() {
                                "Variante personal".into()
                            } else {
                                variant.song_title.clone()
                            },
                            local_summary: format!("Tono {}", existing.song_key),
                            backup_summary: format!("Tono {}", variant.song_key),
                        });
                    }
                } else {
                    preview.variants_matched_new += 1;
                }
            } else if local
                .detached_variants
                .iter()
                .any(|d| detached_matches_personal(d, variant))
            {
                preview.variants_detached_identical += 1;
            } else {
                preview.variants_detached_new += 1;
            }
        }
    }

    if categories.detached_variants {
        for detached in &payload.detached_variants {
            if local
                .detached_variants
                .iter()
                .any(|d| detached_semantically_equal(d, detached))
            {
                preview.variants_detached_identical += 1;
            } else {
                preview.variants_detached_new += 1;
            }
        }
    }

    let local_keys: BTreeMap<Uuid, &BackupSingerKey> =
        local.singer_keys.iter().map(|k| (k.song_id, k)).collect();
    if categories.singer_keys {
        for singer_key in &payload.singer_keys {
            if !available_songs.contains(&singer_key.song_id) {
                continue;
            }
            if let Some(existing) = local_keys.get(&singer_key.song_id) {
                if existing.key == singer_key.key {
                    preview.singer_keys_identical += 1;
                } else {
                    preview.singer_keys_conflicts.push(RestoreConflictItem {
                        key: format!("key:{}", singer_key.song_id),
                        kind: "singer-key".into(),
                        id: singer_key.song_id,
                        title: format!("Tono personal ({})", singer_key.song_id),
                        local_summary: existing.key.clone(),
                        backup_summary: singer_key.key.clone(),
                    });
                }
            } else {
                preview.singer_keys_new += 1;
            }
        }
    }

    if categories.service {
        if let Some(svc) = &payload.service {
            if target_platform != BackupPlatform::DesktopWindows {
                preview.service_status = "platform-skipped".into();
                preview.warnings.push(
                    "El servicio de proyección de Desktop se omite en esta plataforma".into(),
                );
            } else if let Some(local_svc) = &local.service {
                if local_svc == svc {
                    preview.service_status = "identical".into();
                } else if local_svc.entries.is_empty() && local_svc.service_name.is_empty() {
                    preview.service_status = "new".into();
                } else {
                    preview.service_status = "conflict".into();
                }
            } else {
                preview.service_status = "new".into();
            }
        }
    }

    if categories.preferences {
        if let Some(prefs) = &payload.preferences {
            let applicable = match target_platform {
                BackupPlatform::DesktopWindows => {
                    prefs.desktop_ui.is_some() || !prefs.display_profiles.is_empty()
                }
                BackupPlatform::EnsayoAndroid | BackupPlatform::EnsayoPwa => {
                    prefs.ensayo_ui.is_some()
                }
            };
            preview.preferences_status = if applicable {
                "available".into()
            } else {
                "platform-skipped".into()
            };
        }
    }

    if categories.media {
        for media_ref in &loaded.manifest.media {
            let status = if target_platform != BackupPlatform::DesktopWindows {
                "platform-skipped"
            } else if existing_media_sha256.contains(&media_ref.sha256) {
                "already-local"
            } else if media_ref.embedded {
                "ready-embedded"
            } else {
                "missing-relocatable"
            };
            preview.media.push(RestoreMediaStatus {
                id: media_ref.id,
                name: media_ref.name.clone(),
                relative_path: media_ref.relative_path.clone(),
                sha256: media_ref.sha256.clone(),
                size_bytes: media_ref.size_bytes,
                status: status.into(),
            });
        }
    }

    preview
}

pub fn apply_restore_to_state(
    state: &mut LocalRestoreState,
    loaded: &LoadedBackup,
    target_platform: BackupPlatform,
    request: &RestoreApplyRequest,
    id_alloc: &mut dyn FnMut() -> Uuid,
) -> Result<RestoreApplyOutcome, String> {
    let preview = build_restore_preview(
        state,
        loaded,
        target_platform,
        &request.categories,
        &BTreeSet::new(),
    );
    let mut next = state.clone();
    let mut outcome = RestoreApplyOutcome {
        warnings: preview.warnings,
        ..RestoreApplyOutcome::default()
    };
    let payload = &loaded.payload;

    if request.categories.songs {
        for song in &payload.songs {
            if let Some(pos) = next.songs.iter().position(|s| s.id == song.id) {
                if next.songs[pos] == *song {
                    outcome.skipped_identical += 1;
                } else {
                    match resolve_conflict(request, &format!("song:{}", song.id))? {
                        ConflictResolution::KeepLocal => outcome.kept_local_conflicts += 1,
                        ConflictResolution::ReplaceWithBackup => {
                            next.songs[pos] = song.clone();
                            outcome.songs_replaced += 1;
                        }
                        ConflictResolution::KeepBothNewUuid => {
                            let mut copy = song.clone();
                            copy.id = id_alloc();
                            next.songs.push(copy);
                            outcome.songs_duplicated += 1;
                        }
                    }
                }
            } else {
                next.songs.push(song.clone());
                outcome.songs_added += 1;
            }
        }
    }

    if request.categories.setlists {
        for setlist in &payload.setlists {
            if let Some(pos) = next.setlists.iter().position(|s| s.id == setlist.id) {
                if next.setlists[pos] == *setlist {
                    outcome.skipped_identical += 1;
                } else {
                    match resolve_conflict(request, &format!("setlist:{}", setlist.id))? {
                        ConflictResolution::KeepLocal => outcome.kept_local_conflicts += 1,
                        ConflictResolution::ReplaceWithBackup => {
                            next.setlists[pos] = setlist.clone();
                            outcome.setlists_replaced += 1;
                        }
                        ConflictResolution::KeepBothNewUuid => {
                            let mut copy = setlist.clone();
                            copy.id = id_alloc();
                            for entry in &mut copy.entries {
                                entry.id = id_alloc();
                            }
                            next.setlists.push(copy);
                            outcome.setlists_duplicated += 1;
                        }
                    }
                }
            } else {
                next.setlists.push(setlist.clone());
                outcome.setlists_added += 1;
            }
        }
    }

    let available_songs = effective_base_song_ids(&next, payload, false);
    let singer_by_song: BTreeMap<Uuid, String> = payload
        .singer_keys
        .iter()
        .map(|k| (k.song_id, k.key.clone()))
        .collect();

    if request.categories.personal_variants {
        for variant in &payload.personal_variants {
            if available_songs.contains(&variant.song_id) {
                if let Some(pos) = next
                    .personal_variants
                    .iter()
                    .position(|v| v.song_id == variant.song_id)
                {
                    if same_variant_content(&next.personal_variants[pos], variant) {
                        outcome.skipped_identical += 1;
                    } else {
                        match resolve_conflict(request, &format!("variant:{}", variant.song_id))? {
                            ConflictResolution::KeepLocal => outcome.kept_local_conflicts += 1,
                            ConflictResolution::ReplaceWithBackup
                            | ConflictResolution::KeepBothNewUuid => {
                                next.personal_variants[pos] = variant.clone();
                                outcome.variants_replaced += 1;
                            }
                        }
                    }
                } else {
                    next.personal_variants.push(variant.clone());
                    outcome.variants_added += 1;
                }
            } else if next
                .detached_variants
                .iter()
                .any(|d| detached_matches_personal(d, variant))
            {
                outcome.skipped_identical += 1;
            } else {
                next.detached_variants.push(DetachedVariant {
                    id: id_alloc(),
                    song_id: variant.song_id,
                    song_title: variant.song_title.clone(),
                    song_key: variant.song_key.clone(),
                    variant: variant.variant.clone(),
                    singer_key: singer_by_song.get(&variant.song_id).cloned(),
                    base_revision: variant.base_revision,
                    local_edit_song: variant.local_edit_song.clone(),
                    detached_at_ms: request.now_ms,
                    source_backup_id: loaded.manifest.backup_id,
                });
                outcome.detached_added += 1;
            }
        }
    }

    if request.categories.detached_variants {
        for detached in &payload.detached_variants {
            if next
                .detached_variants
                .iter()
                .any(|d| detached_semantically_equal(d, detached))
            {
                outcome.skipped_identical += 1;
            } else {
                next.detached_variants.push(detached.clone());
                outcome.detached_added += 1;
            }
        }
    }

    if request.categories.singer_keys {
        for singer_key in &payload.singer_keys {
            if !available_songs.contains(&singer_key.song_id) {
                continue;
            }
            if let Some(pos) = next
                .singer_keys
                .iter()
                .position(|k| k.song_id == singer_key.song_id)
            {
                if next.singer_keys[pos] == *singer_key {
                    outcome.skipped_identical += 1;
                } else {
                    match resolve_conflict(request, &format!("key:{}", singer_key.song_id))? {
                        ConflictResolution::KeepLocal => outcome.kept_local_conflicts += 1,
                        ConflictResolution::ReplaceWithBackup
                        | ConflictResolution::KeepBothNewUuid => {
                            next.singer_keys[pos] = singer_key.clone();
                            outcome.singer_keys_replaced += 1;
                        }
                    }
                }
            } else {
                next.singer_keys.push(singer_key.clone());
                outcome.singer_keys_added += 1;
            }
        }
    }

    if request.categories.service && target_platform == BackupPlatform::DesktopWindows {
        if let Some(svc) = &payload.service {
            match preview.service_status.as_str() {
                "identical" => outcome.skipped_identical += 1,
                "new" => {
                    next.service = Some(svc.clone());
                    outcome.service_applied = true;
                }
                "conflict" => match resolve_conflict(request, "service")? {
                    ConflictResolution::KeepLocal => outcome.kept_local_conflicts += 1,
                    ConflictResolution::ReplaceWithBackup | ConflictResolution::KeepBothNewUuid => {
                        next.service = Some(svc.clone());
                        outcome.service_applied = true;
                    }
                },
                _ => {}
            }
        }
    }

    if request.categories.preferences {
        if let Some(prefs) = &payload.preferences {
            let mut updated = next.preferences.clone().unwrap_or_default();
            match target_platform {
                BackupPlatform::DesktopWindows => {
                    if let Some(ui) = &prefs.desktop_ui {
                        updated.desktop_ui = Some(ui.clone());
                        outcome.preferences_applied = true;
                    }
                    if !prefs.display_profiles.is_empty() {
                        for (k, v) in &prefs.display_profiles {
                            updated.display_profiles.insert(k.clone(), v.clone());
                        }
                        outcome.preferences_applied = true;
                    }
                }
                BackupPlatform::EnsayoAndroid | BackupPlatform::EnsayoPwa => {
                    if let Some(ui) = &prefs.ensayo_ui {
                        updated.ensayo_ui = Some(ui.clone());
                        outcome.preferences_applied = true;
                    }
                }
            }
            if outcome.preferences_applied {
                next.preferences = Some(updated);
            }
        }
    }

    *state = next;
    Ok(outcome)
}

pub fn promote_detached_variant_to_song(
    songs: &mut Vec<Song>,
    detached: &mut Vec<DetachedVariant>,
    detached_id: Uuid,
    new_song_id: Uuid,
) -> Result<Song, String> {
    let pos = detached
        .iter()
        .position(|d| d.id == detached_id)
        .ok_or("La variante desvinculada no existe")?;
    let item = detached.remove(pos);
    let mut song = if let Some(mut edit) = item.local_edit_song {
        edit.id = new_song_id;
        edit
    } else {
        let title = if item.song_title.trim().is_empty() {
            "Variante recuperada".to_string()
        } else {
            item.song_title.clone()
        };
        let key = item
            .singer_key
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| item.song_key.clone());
        let chords = item
            .variant
            .as_ref()
            .and_then(|v| serde_json::to_string_pretty(v).ok())
            .unwrap_or_default();
        Song {
            id: new_song_id,
            title: title.clone(),
            author: String::new(),
            artist: String::new(),
            key,
            bpm: None,
            time_signature: "4/4".into(),
            notes: format!("Promovida desde variante personal de {}", item.song_id),
            slides: vec![crate::Slide::text(title)],
            chords,
            source_id: None,
            source_format: None,
            source_metadata: None,
        }
    };
    song.id = new_song_id;
    songs.push(song.clone());
    Ok(song)
}

pub fn relink_detached_variants(
    detached: &mut Vec<DetachedVariant>,
    available_song_ids: &BTreeSet<Uuid>,
) -> Vec<DetachedVariant> {
    let mut matched = Vec::new();
    let mut remaining = Vec::with_capacity(detached.len());
    for item in detached.drain(..) {
        if available_song_ids.contains(&item.song_id) {
            matched.push(item);
        } else {
            remaining.push(item);
        }
    }
    *detached = remaining;
    matched
}

pub fn validate_safe_relative_path(path: &str) -> Result<(), String> {
    if path.is_empty() || path.len() > 512 {
        return Err("Ruta de copia vacía o demasiado larga".into());
    }
    if path.starts_with('/')
        || path.contains('\\')
        || path.contains(':')
        || path.chars().any(|c| c.is_control())
    {
        return Err(format!("Ruta inválida en la copia: {path}"));
    }
    for segment in path.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." {
            return Err(format!("Ruta con salto o segmento inválido: {path}"));
        }
    }
    Ok(())
}

#[cfg(any(feature = "archive", test))]
mod archive_impl {
    use super::*;
    use argon2::Argon2;
    use chacha20poly1305::{
        aead::{Aead, KeyInit, Payload},
        XChaCha20Poly1305,
    };
    use crc32fast::Hasher as Crc32;
    use flate2::{read::DeflateDecoder, write::DeflateEncoder, Compression};
    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    use zeroize::Zeroizing;

    const ENC_ALGORITHM: &str = "argon2id-xchacha20poly1305";
    const PAYLOAD_MAGIC: &[u8] = b"PROYECTA-BACKUP-ENC-1\0";
    const MEDIA_MAGIC: &[u8] = b"PROYECTA-BACKUP-MEDIA-1\0";
    const ZIP_LFH_SIG: u32 = 0x0403_4b50;
    const ZIP_CDH_SIG: u32 = 0x0201_4b50;
    const ZIP_EOCD_SIG: u32 = 0x0605_4b50;

    const FORBIDDEN_SECRET_KEYS: &[&str] = &[
        "session",
        "sessiontoken",
        "bearer",
        "password",
        "passphrase",
        "vault",
        "devicevault",
        "devicekey",
        "windowskey",
        "apikey",
        "secret",
        "privatekey",
        "sharedpublication",
        "projectionhistory",
        "cloudbinding",
        "cloudconfig",
        "apioutbox",
        "apiblockedoperations",
        "revocation",
        "assignments",
        "edid",
        "rescuekey",
    ];

    fn validate_no_forbidden_keys(value: &Value) -> Result<(), String> {
        match value {
            Value::Object(map) => {
                for (k, v) in map {
                    let normalized = k.replace(['_', '-'], "").to_ascii_lowercase();
                    if FORBIDDEN_SECRET_KEYS.contains(&normalized.as_str()) {
                        return Err(format!(
                            "La copia contiene un campo excluido o sensible ({k}) y fue rechazada"
                        ));
                    }
                    validate_no_forbidden_keys(v)?;
                }
            }
            Value::Array(items) => {
                for item in items {
                    validate_no_forbidden_keys(item)?;
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn is_valid_sha256_hex(value: &str) -> bool {
        value.len() == 64
            && value
                .bytes()
                .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    }

    pub fn sha256_hex(bytes: &[u8]) -> String {
        let digest = Sha256::digest(bytes);
        let mut out = String::with_capacity(64);
        for b in digest {
            out.push_str(&format!("{b:02x}"));
        }
        out
    }

    fn derive_key(password: &str, salt: &[u8; 16]) -> Result<Zeroizing<[u8; 32]>, String> {
        let mut key = Zeroizing::new([0u8; 32]);
        Argon2::default()
            .hash_password_into(password.as_bytes(), salt, key.as_mut())
            .map_err(|_| "No se pudo derivar la clave de respaldo")?;
        Ok(key)
    }

    fn derive_nonce(seed: &[u8; 32], label: &[u8], counter: u32) -> [u8; 24] {
        let mut hasher = Sha256::new();
        hasher.update(label);
        hasher.update(seed);
        hasher.update(counter.to_le_bytes());
        let digest = hasher.finalize();
        let mut nonce = [0u8; 24];
        nonce.copy_from_slice(&digest[..24]);
        nonce
    }

    fn encrypt_with_key(
        key: &[u8; 32],
        nonce: &[u8; 24],
        aad: &[u8],
        plaintext: &[u8],
    ) -> Result<Vec<u8>, String> {
        let cipher =
            XChaCha20Poly1305::new_from_slice(key).map_err(|_| "Clave de respaldo no válida")?;
        cipher
            .encrypt(
                nonce.into(),
                Payload {
                    msg: plaintext,
                    aad,
                },
            )
            .map_err(|_| "No se pudo cifrar la entrada de respaldo".into())
    }

    fn decrypt_with_key(
        key: &[u8; 32],
        nonce: &[u8],
        aad: &[u8],
        ciphertext: &[u8],
    ) -> Result<Vec<u8>, String> {
        let cipher =
            XChaCha20Poly1305::new_from_slice(key).map_err(|_| "Clave de respaldo no válida")?;
        cipher
            .decrypt(
                nonce.into(),
                Payload {
                    msg: ciphertext,
                    aad,
                },
            )
            .map_err(|_| {
                "No se pudo descifrar la copia; comprueba la contraseña o la integridad del archivo"
                    .into()
            })
    }

    fn read_u16_le(bytes: &[u8], offset: usize) -> Result<u16, String> {
        let slice = bytes
            .get(offset..offset + 2)
            .ok_or_else(|| "Archivo de copia truncado".to_string())?;
        Ok(u16::from_le_bytes([slice[0], slice[1]]))
    }

    fn read_u32_le(bytes: &[u8], offset: usize) -> Result<u32, String> {
        let slice = bytes
            .get(offset..offset + 4)
            .ok_or_else(|| "Archivo de copia truncado".to_string())?;
        Ok(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
    }

    struct ZipEntryMeta {
        method: u16,
        crc32: u32,
        compressed_size: usize,
        uncompressed_size: usize,
        local_offset: usize,
    }

    fn validate_archive_entry_name(name: &str) -> Result<(), String> {
        validate_safe_relative_path(name)?;
        if name == "manifest.json" || name == "payload.json" || name == "payload.enc" {
            return Ok(());
        }
        if let Some(rest) = name.strip_prefix("media/") {
            if !rest.is_empty() && !rest.contains('/') {
                return Ok(());
            }
        }
        Err(format!("Entrada no permitida en la copia: {name}"))
    }

    fn entry_limit(name: &str) -> usize {
        if name == "manifest.json" {
            MAX_MANIFEST_BYTES
        } else if name == "payload.json" || name == "payload.enc" {
            MAX_PAYLOAD_BYTES + 128
        } else {
            MAX_MEDIA_ENTRY_BYTES + 128
        }
    }

    fn parse_zip_directory(bytes: &[u8]) -> Result<BTreeMap<String, ZipEntryMeta>, String> {
        if bytes.len() < 22 {
            return Err("El archivo está vacío o truncado; no es una copia válida".into());
        }
        let search_start = bytes.len().saturating_sub(22 + 65_535);
        let mut eocd_pos = None;
        for pos in (search_start..=bytes.len() - 22).rev() {
            if read_u32_le(bytes, pos)? == ZIP_EOCD_SIG {
                let comment_len = read_u16_le(bytes, pos + 20)? as usize;
                if pos + 22 + comment_len == bytes.len() {
                    eocd_pos = Some(pos);
                    break;
                }
            }
        }
        let eocd = eocd_pos.ok_or("El archivo no es una copia ZIP válida o está truncado")?;
        if read_u16_le(bytes, eocd + 4)? != 0 || read_u16_le(bytes, eocd + 6)? != 0 {
            return Err("No se admiten copias fragmentadas en múltiples volúmenes".into());
        }
        let entries_disk = read_u16_le(bytes, eocd + 8)? as usize;
        let total_entries = read_u16_le(bytes, eocd + 10)? as usize;
        if entries_disk != total_entries || total_entries > MAX_ARCHIVE_ENTRIES {
            return Err("El índice de la copia es inválido o excede el límite".into());
        }
        let cd_size = read_u32_le(bytes, eocd + 12)? as usize;
        let cd_offset = read_u32_le(bytes, eocd + 16)? as usize;
        if cd_offset.checked_add(cd_size) != Some(eocd) {
            return Err("El directorio central de la copia está corrupto o truncado".into());
        }

        let mut cursor = cd_offset;
        let mut entries = BTreeMap::new();
        for _ in 0..total_entries {
            if cursor + 46 > eocd || read_u32_le(bytes, cursor)? != ZIP_CDH_SIG {
                return Err("Cabecera central corrupta en el archivo de copia".into());
            }
            let flags = read_u16_le(bytes, cursor + 8)?;
            if flags & 0x0001 != 0 {
                return Err("No se admite cifrado ZIP heredado; formato incompatible".into());
            }
            let method = read_u16_le(bytes, cursor + 10)?;
            if method != 0 && method != 8 {
                return Err("Método de compresión no compatible en la copia".into());
            }
            let crc32 = read_u32_le(bytes, cursor + 16)?;
            let compressed_size = read_u32_le(bytes, cursor + 20)? as usize;
            let uncompressed_size = read_u32_le(bytes, cursor + 24)? as usize;
            let name_len = read_u16_le(bytes, cursor + 28)? as usize;
            let extra_len = read_u16_le(bytes, cursor + 30)? as usize;
            let comment_len = read_u16_le(bytes, cursor + 32)? as usize;
            let local_offset = read_u32_le(bytes, cursor + 42)? as usize;

            let name_start = cursor + 46;
            let name_end = name_start + name_len;
            let next_cursor = name_end + extra_len + comment_len;
            if next_cursor > eocd {
                return Err("Entrada central truncada en la copia".into());
            }
            let name = std::str::from_utf8(&bytes[name_start..name_end])
                .map_err(|_| "Nombre de archivo no UTF-8 en la copia".to_string())?;
            validate_archive_entry_name(name)?;
            if entries.contains_key(name) {
                return Err(format!("Entrada duplicada en la copia: {name}"));
            }
            let limit = entry_limit(name);
            if uncompressed_size > limit {
                return Err(format!(
                    "La entrada {name} excede el tamaño máximo permitido"
                ));
            }
            if method == 8
                && uncompressed_size > 65_536
                && (uncompressed_size as u64)
                    > (compressed_size.max(1) as u64) * MAX_COMPRESSION_RATIO
            {
                return Err(format!(
                    "Razón de compresión anómala en {name}; posible archivo manipulado"
                ));
            }
            if local_offset + 30 > cd_offset || read_u32_le(bytes, local_offset)? != ZIP_LFH_SIG {
                return Err(format!("Cabecera local dañada para {name}"));
            }
            entries.insert(
                name.to_string(),
                ZipEntryMeta {
                    method,
                    crc32,
                    compressed_size,
                    uncompressed_size,
                    local_offset,
                },
            );
            cursor = next_cursor;
        }
        if cursor != eocd {
            return Err("El directorio central no coincide con el fin del archivo".into());
        }
        Ok(entries)
    }

    fn extract_zip_entry(bytes: &[u8], name: &str, meta: &ZipEntryMeta) -> Result<Vec<u8>, String> {
        let local = meta.local_offset;
        let name_len = read_u16_le(bytes, local + 26)? as usize;
        let extra_len = read_u16_le(bytes, local + 28)? as usize;
        let local_name_start = local + 30;
        let data_start = local_name_start + name_len + extra_len;
        let data_end = data_start
            .checked_add(meta.compressed_size)
            .ok_or_else(|| "Desbordamiento de tamaño en la copia".to_string())?;
        if data_end > bytes.len() {
            return Err(format!("Entrada {name} truncada en la copia"));
        }
        let local_name = std::str::from_utf8(
            bytes
                .get(local_name_start..local_name_start + name_len)
                .ok_or_else(|| "Cabecera local truncada".to_string())?,
        )
        .map_err(|_| "Nombre local no UTF-8".to_string())?;
        if local_name != name {
            return Err(format!(
                "Inconsistencia de nombre entre índice y cabecera en {name}"
            ));
        }

        let compressed = &bytes[data_start..data_end];
        let limit = entry_limit(name);
        let out = match meta.method {
            0 => {
                if compressed.len() != meta.uncompressed_size || compressed.len() > limit {
                    return Err(format!(
                        "Tamaño inconsistente en entrada sin compresión {name}"
                    ));
                }
                compressed.to_vec()
            }
            8 => {
                let mut decoder = DeflateDecoder::new(compressed).take((limit + 1) as u64);
                let mut decoded = Vec::with_capacity(meta.uncompressed_size.min(limit));
                decoder
                    .read_to_end(&mut decoded)
                    .map_err(|_| format!("Datos comprimidos dañados en {name}"))?;
                if decoded.len() > limit || decoded.len() != meta.uncompressed_size {
                    return Err(format!(
                        "El tamaño descomprimido de {name} no coincide o excede el límite"
                    ));
                }
                if decoded.len() > 65_536
                    && (decoded.len() as u64)
                        > (compressed.len().max(1) as u64) * MAX_COMPRESSION_RATIO
                {
                    return Err(format!(
                        "Descompresión anómala detectada en {name}; archivo rechazado"
                    ));
                }
                decoded
            }
            _ => return Err("Método de compresión no compatible".into()),
        };

        let mut hasher = Crc32::new();
        hasher.update(&out);
        if hasher.finalize() != meta.crc32 {
            return Err(format!("Suma de verificación CRC32 incorrecta en {name}"));
        }
        Ok(out)
    }

    fn write_zip_entries(entries: &[(&str, &[u8], bool)]) -> Result<Vec<u8>, String> {
        let mut out = Vec::new();
        let mut cd = Vec::new();
        for (name, data, compress) in entries {
            validate_archive_entry_name(name)?;
            let offset: u32 = out
                .len()
                .try_into()
                .map_err(|_| "La copia supera el límite máximo del formato".to_string())?;
            let uncomp_len: u32 = data
                .len()
                .try_into()
                .map_err(|_| format!("La entrada {name} supera el tamaño máximo del formato"))?;
            let mut hasher = Crc32::new();
            hasher.update(data);
            let crc = hasher.finalize();

            let (method, compressed) = if *compress {
                let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
                enc.write_all(data)
                    .map_err(|_| format!("Error al comprimir {name}"))?;
                let bytes = enc
                    .finish()
                    .map_err(|_| format!("Error al finalizar compresión de {name}"))?;
                (8u16, bytes)
            } else {
                (0u16, data.to_vec())
            };

            let comp_len: u32 = compressed
                .len()
                .try_into()
                .map_err(|_| format!("Entrada comprimida demasiado grande: {name}"))?;
            let name_bytes = name.as_bytes();
            let name_len: u16 = name_bytes
                .len()
                .try_into()
                .map_err(|_| format!("Nombre demasiado largo: {name}"))?;

            out.extend_from_slice(&ZIP_LFH_SIG.to_le_bytes());
            out.extend_from_slice(&20u16.to_le_bytes());
            out.extend_from_slice(&(1u16 << 11).to_le_bytes());
            out.extend_from_slice(&method.to_le_bytes());
            out.extend_from_slice(&0u32.to_le_bytes());
            out.extend_from_slice(&crc.to_le_bytes());
            out.extend_from_slice(&comp_len.to_le_bytes());
            out.extend_from_slice(&uncomp_len.to_le_bytes());
            out.extend_from_slice(&name_len.to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(name_bytes);
            out.extend_from_slice(&compressed);

            cd.extend_from_slice(&ZIP_CDH_SIG.to_le_bytes());
            cd.extend_from_slice(&20u16.to_le_bytes());
            cd.extend_from_slice(&20u16.to_le_bytes());
            cd.extend_from_slice(&(1u16 << 11).to_le_bytes());
            cd.extend_from_slice(&method.to_le_bytes());
            cd.extend_from_slice(&0u32.to_le_bytes());
            cd.extend_from_slice(&crc.to_le_bytes());
            cd.extend_from_slice(&comp_len.to_le_bytes());
            cd.extend_from_slice(&uncomp_len.to_le_bytes());
            cd.extend_from_slice(&name_len.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u32.to_le_bytes());
            cd.extend_from_slice(&offset.to_le_bytes());
            cd.extend_from_slice(name_bytes);
        }
        let cd_offset: u32 = out
            .len()
            .try_into()
            .map_err(|_| "La copia supera el límite máximo del formato".to_string())?;
        let cd_size: u32 = cd
            .len()
            .try_into()
            .map_err(|_| "El índice de la copia supera el límite máximo".to_string())?;
        let count: u16 = entries
            .len()
            .try_into()
            .map_err(|_| "Demasiadas entradas en la copia".to_string())?;
        out.extend_from_slice(&cd);
        out.extend_from_slice(&ZIP_EOCD_SIG.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&count.to_le_bytes());
        out.extend_from_slice(&count.to_le_bytes());
        out.extend_from_slice(&cd_size.to_le_bytes());
        out.extend_from_slice(&cd_offset.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        Ok(out)
    }

    pub fn sanitize_media_filename(name: &str) -> String {
        let mut clean = String::with_capacity(name.len().min(80));
        for ch in name.chars() {
            if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_') {
                clean.push(ch);
            } else {
                clean.push('_');
            }
            if clean.len() >= 80 {
                break;
            }
        }
        if clean.trim_matches('.').is_empty() {
            "archivo.bin".into()
        } else {
            clean
        }
    }

    fn validate_unique_payload_ids(payload: &BackupPayload) -> Result<(), String> {
        let mut song_ids = BTreeSet::new();
        for song in &payload.songs {
            if !song_ids.insert(song.id) {
                return Err("La copia contiene canciones con identificador UUID duplicado".into());
            }
        }
        let mut setlist_ids = BTreeSet::new();
        for setlist in &payload.setlists {
            if !setlist_ids.insert(setlist.id) {
                return Err(
                    "La copia contiene repertorios con identificador UUID duplicado".into(),
                );
            }
            let mut entry_ids = BTreeSet::new();
            for entry in &setlist.entries {
                if !entry_ids.insert(entry.id) {
                    return Err("La copia contiene apariciones de repertorio duplicadas".into());
                }
            }
        }
        let mut detached_ids = BTreeSet::new();
        for detached in &payload.detached_variants {
            if !detached_ids.insert(detached.id) {
                return Err("La copia contiene variantes desvinculadas duplicadas".into());
            }
        }
        Ok(())
    }

    pub fn pack_backup_archive(
        meta: BackupMetadataArgs,
        payload: &BackupPayload,
        media: &[MediaAssetInput],
        password: Option<&str>,
        entropy: Option<BackupEntropy>,
    ) -> Result<Vec<u8>, String> {
        if payload.format_version != FORMAT_VERSION {
            return Err("Versión de carga no compatible".into());
        }
        validate_unique_payload_ids(payload)?;
        let payload_value =
            serde_json::to_value(payload).map_err(|_| "No se pudo serializar la copia")?;
        validate_no_forbidden_keys(&payload_value)?;
        let payload_json =
            serde_json::to_vec(payload).map_err(|_| "No se pudo codificar la copia")?;
        if payload_json.len() > MAX_PAYLOAD_BYTES {
            return Err("El contenido de datos supera el límite permitido de 64 MiB".into());
        }
        let payload_sha256 = sha256_hex(&payload_json);

        let mut seen_media_ids = BTreeSet::new();
        let mut seen_archive_paths = BTreeSet::new();
        let mut media_refs = Vec::with_capacity(media.len());
        let mut embedded_blobs: Vec<(String, Vec<u8>)> = Vec::new();
        let mut embedded_count = 0usize;
        let mut referenced_count = 0usize;

        for item in media {
            if !seen_media_ids.insert(item.meta.id) {
                return Err("Identificador multimedia duplicado al crear la copia".into());
            }
            validate_safe_relative_path(&item.meta.relative_path)?;
            if !is_valid_sha256_hex(&item.meta.sha256) {
                return Err("Huella SHA-256 multimedia inválida".into());
            }
            if item.meta.embedded {
                let raw = item
                    .bytes
                    .as_ref()
                    .ok_or("Faltan bytes de un recurso multimedia embebido")?;
                if raw.len() > MAX_MEDIA_ENTRY_BYTES || raw.len() as u64 != item.meta.size_bytes {
                    return Err("Tamaño de recurso multimedia inconsistente o excesivo".into());
                }
                if sha256_hex(raw) != item.meta.sha256 {
                    return Err("La huella SHA-256 del recurso multimedia no coincide".into());
                }
                let archive_path = item.meta.archive_path.clone().unwrap_or_else(|| {
                    format!(
                        "media/{}-{}",
                        item.meta.id,
                        sanitize_media_filename(&item.meta.name)
                    )
                });
                validate_archive_entry_name(&archive_path)?;
                if !archive_path.starts_with("media/")
                    || !seen_archive_paths.insert(archive_path.clone())
                {
                    return Err("Ruta de recurso multimedia duplicada o inválida".into());
                }
                embedded_count += 1;
                let mut normalized = item.meta.clone();
                normalized.archive_path = Some(archive_path.clone());
                media_refs.push(normalized);
                embedded_blobs.push((archive_path, raw.clone()));
            } else {
                referenced_count += 1;
                let mut normalized = item.meta.clone();
                normalized.archive_path = None;
                media_refs.push(normalized);
            }
        }

        let display_profiles = payload
            .preferences
            .as_ref()
            .map(|p| p.display_profiles.len())
            .unwrap_or(0);
        let encrypted = password.is_some();
        let manifest = BackupManifest {
            format: FORMAT_ID.into(),
            format_version: FORMAT_VERSION,
            backup_id: meta.backup_id,
            app_version: meta.app_version,
            created_at_ms: meta.created_at_ms,
            created_at_iso: meta.created_at_iso,
            source_platform: meta.source_platform,
            kind: meta.kind,
            encrypted,
            encryption: encrypted.then(|| BackupEncryptionInfo {
                algorithm: ENC_ALGORITHM.into(),
                version: 1,
            }),
            payload_sha256,
            payload_uncompressed_bytes: payload_json.len() as u64,
            contents: BackupContentsSummary {
                songs: payload.songs.len(),
                setlists: payload.setlists.len(),
                personal_variants: payload.personal_variants.len(),
                detached_variants: payload.detached_variants.len(),
                singer_keys: payload.singer_keys.len(),
                has_service: payload.service.is_some(),
                media_embedded: embedded_count,
                media_referenced_only: referenced_count,
                preferences_included: payload.preferences.is_some(),
                display_profiles,
            },
            media: media_refs,
            includes_preferences: payload.preferences.is_some(),
            platform_warnings: meta.platform_warnings,
        };

        let manifest_bytes =
            serde_json::to_vec(&manifest).map_err(|_| "No se pudo serializar el manifiesto")?;
        if manifest_bytes.len() > MAX_MANIFEST_BYTES {
            return Err("El manifiesto supera el límite permitido".into());
        }

        let mut owned_blobs: Vec<(String, Vec<u8>, bool)> = Vec::new();
        owned_blobs.push(("manifest.json".into(), manifest_bytes, true));

        if let Some(pw) = password {
            if pw.chars().count() < MIN_BACKUP_PASSWORD_CHARS {
                return Err(format!(
                    "Usa una contraseña de al menos {MIN_BACKUP_PASSWORD_CHARS} caracteres para cifrar la copia"
                ));
            }
            let entropy =
                entropy.ok_or("Falta entropía aleatoria para cifrar la copia de seguridad")?;
            let key = derive_key(pw, &entropy.salt)?;
            let payload_nonce = derive_nonce(&entropy.seed, b"PROYECTA-PAYLOAD-NONCE", 0);
            let ct = encrypt_with_key(&key, &payload_nonce, b"payload.enc", &payload_json)?;
            let mut enc_blob = Vec::with_capacity(PAYLOAD_MAGIC.len() + 16 + 24 + ct.len());
            enc_blob.extend_from_slice(PAYLOAD_MAGIC);
            enc_blob.extend_from_slice(&entropy.salt);
            enc_blob.extend_from_slice(&payload_nonce);
            enc_blob.extend_from_slice(&ct);
            owned_blobs.push(("payload.enc".into(), enc_blob, false));

            for (idx, (path, raw)) in embedded_blobs.into_iter().enumerate() {
                let nonce = derive_nonce(&entropy.seed, b"PROYECTA-MEDIA-NONCE", (idx as u32) + 1);
                let ct = encrypt_with_key(&key, &nonce, path.as_bytes(), &raw)?;
                let mut blob = Vec::with_capacity(MEDIA_MAGIC.len() + 24 + ct.len());
                blob.extend_from_slice(MEDIA_MAGIC);
                blob.extend_from_slice(&nonce);
                blob.extend_from_slice(&ct);
                owned_blobs.push((path, blob, false));
            }
        } else {
            owned_blobs.push(("payload.json".into(), payload_json, true));
            for (path, raw) in embedded_blobs {
                let compress = raw.len() <= 2 * 1024 * 1024;
                owned_blobs.push((path, raw, compress));
            }
        }

        let entry_refs: Vec<(&str, &[u8], bool)> = owned_blobs
            .iter()
            .map(|(n, b, c)| (n.as_str(), b.as_slice(), *c))
            .collect();
        write_zip_entries(&entry_refs)
    }

    fn inspect_parsed(
        bytes: &[u8],
    ) -> Result<(BackupManifest, BTreeMap<String, ZipEntryMeta>), String> {
        let entries = parse_zip_directory(bytes)?;
        let manifest_meta = entries
            .get("manifest.json")
            .ok_or("La copia no contiene manifest.json")?;
        let manifest_bytes = extract_zip_entry(bytes, "manifest.json", manifest_meta)?;
        let raw_manifest: Value = serde_json::from_slice(&manifest_bytes)
            .map_err(|_| "El manifiesto de la copia no es un JSON válido")?;
        if raw_manifest["format"].as_str() != Some(FORMAT_ID) {
            return Err("El archivo no corresponde a una copia de seguridad de Proyecta".into());
        }
        let ver = raw_manifest["formatVersion"]
            .as_u64()
            .ok_or("Falta la versión de formato en la copia")?;
        if ver == 0 || ver > FORMAT_VERSION as u64 {
            return Err(format!(
                "La versión de copia ({ver}) no es compatible con esta versión de Proyecta (soporta v{FORMAT_VERSION})"
            ));
        }
        let manifest: BackupManifest = serde_json::from_value(raw_manifest)
            .map_err(|_| "Estructura del manifiesto de copia no válida")?;
        if !is_valid_sha256_hex(&manifest.payload_sha256) {
            return Err("El manifiesto contiene una huella SHA-256 inválida".into());
        }
        let expected_payload = if manifest.encrypted {
            match manifest.encryption.as_ref() {
                Some(enc) if enc.algorithm == ENC_ALGORITHM && enc.version == 1 => {}
                _ => return Err("Esquema de cifrado de la copia no compatible".into()),
            }
            "payload.enc"
        } else {
            "payload.json"
        };
        if !entries.contains_key(expected_payload) {
            return Err(format!("Falta la entrada obligatoria {expected_payload}"));
        }
        for media_ref in &manifest.media {
            validate_safe_relative_path(&media_ref.relative_path)?;
            if !is_valid_sha256_hex(&media_ref.sha256) {
                return Err("Referencia multimedia con SHA-256 inválido".into());
            }
            if media_ref.embedded {
                let path = media_ref
                    .archive_path
                    .as_deref()
                    .ok_or("Recurso embebido sin ruta en el manifiesto")?;
                validate_archive_entry_name(path)?;
                if !entries.contains_key(path) {
                    return Err(format!(
                        "Falta recurso embebido declarado en manifiesto: {path}"
                    ));
                }
            }
        }
        Ok((manifest, entries))
    }

    pub fn inspect_backup_archive(bytes: &[u8]) -> Result<BackupManifest, String> {
        Ok(inspect_parsed(bytes)?.0)
    }

    pub fn unpack_backup_archive(
        bytes: &[u8],
        password: Option<&str>,
    ) -> Result<LoadedBackup, String> {
        let (manifest, entries) = inspect_parsed(bytes)?;
        let (payload_json, derived_key) = if manifest.encrypted {
            let pw = password
                .filter(|s| !s.is_empty())
                .ok_or("Esta copia está protegida con contraseña; introdúcela para continuar")?;
            let meta = entries
                .get("payload.enc")
                .ok_or("Falta payload.enc en la copia cifrada")?;
            let blob = extract_zip_entry(bytes, "payload.enc", meta)?;
            let header_len = PAYLOAD_MAGIC.len() + 16 + 24;
            if blob.len() < header_len + 16 || !blob.starts_with(PAYLOAD_MAGIC) {
                return Err("El bloque cifrado de la copia está corrupto o incompleto".into());
            }
            let mut salt = [0u8; 16];
            salt.copy_from_slice(&blob[PAYLOAD_MAGIC.len()..PAYLOAD_MAGIC.len() + 16]);
            let nonce = &blob[PAYLOAD_MAGIC.len() + 16..header_len];
            let key = derive_key(pw, &salt)?;
            let plain = decrypt_with_key(&key, nonce, b"payload.enc", &blob[header_len..])?;
            (plain, Some(key))
        } else {
            let meta = entries
                .get("payload.json")
                .ok_or("Falta payload.json en la copia")?;
            (extract_zip_entry(bytes, "payload.json", meta)?, None)
        };

        if payload_json.len() > MAX_PAYLOAD_BYTES {
            return Err("El contenido descifrado supera el límite permitido".into());
        }
        if sha256_hex(&payload_json) != manifest.payload_sha256 {
            return Err(
                "La comprobación SHA-256 de los datos falló; archivo alterado o corrupto".into(),
            );
        }
        let raw_payload: Value = serde_json::from_slice(&payload_json)
            .map_err(|_| "Los datos de la copia no son JSON válido")?;
        validate_no_forbidden_keys(&raw_payload)?;
        let payload: BackupPayload = serde_json::from_value(raw_payload)
            .map_err(|_| "Estructura de datos de la copia incompatible o corrupta")?;
        if payload.format_version != FORMAT_VERSION {
            return Err("La versión interna de los datos no coincide con el manifiesto".into());
        }
        validate_unique_payload_ids(&payload)?;
        if payload.songs.len() != manifest.contents.songs
            || payload.setlists.len() != manifest.contents.setlists
            || payload.personal_variants.len() != manifest.contents.personal_variants
            || payload.detached_variants.len() != manifest.contents.detached_variants
            || payload.singer_keys.len() != manifest.contents.singer_keys
        {
            return Err("El inventario del manifiesto no coincide con el contenido real".into());
        }

        let mut media_bytes = BTreeMap::new();
        for media_ref in &manifest.media {
            if !media_ref.embedded {
                continue;
            }
            let path = media_ref
                .archive_path
                .as_deref()
                .ok_or("Ruta de recurso ausente")?;
            let meta = entries
                .get(path)
                .ok_or_else(|| format!("Recurso embebido ausente: {path}"))?;
            let raw_entry = extract_zip_entry(bytes, path, meta)?;
            let plain = if let Some(key) = &derived_key {
                let header_len = MEDIA_MAGIC.len() + 24;
                if raw_entry.len() < header_len + 16 || !raw_entry.starts_with(MEDIA_MAGIC) {
                    return Err(format!("Recurso multimedia cifrado dañado: {path}"));
                }
                let nonce = &raw_entry[MEDIA_MAGIC.len()..header_len];
                decrypt_with_key(key, nonce, path.as_bytes(), &raw_entry[header_len..])?
            } else {
                raw_entry
            };
            if plain.len() as u64 != media_ref.size_bytes || sha256_hex(&plain) != media_ref.sha256
            {
                return Err(format!(
                    "Integridad SHA-256 inválida para el recurso {}",
                    media_ref.name
                ));
            }
            media_bytes.insert(media_ref.id, plain);
        }

        Ok(LoadedBackup {
            manifest,
            payload,
            media_bytes,
        })
    }
}

#[cfg(any(feature = "archive", test))]
pub use archive_impl::{
    inspect_backup_archive, pack_backup_archive, sanitize_media_filename, sha256_hex,
    unpack_backup_archive,
};

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rehearsal::SetlistEntry;
    use crate::Slide;
    use crc32fast::Hasher as Crc32;
    use sha2::{Digest, Sha256};

    fn sample_service_song(song: &Song) -> ServiceEntry {
        ServiceEntry {
            id: Uuid::new_v4(),
            source_id: Some(song.id),
            kind: crate::ItemKind::Song,
            title: song.title.clone(),
            slides: song.slides.clone(),
            chords: song.chords.clone(),
            notes: song.notes.clone(),
            background_image: None,
            media_path: None,
            media_missing: false,
            theme: None,
            artist: song.artist.clone(),
            key: song.key.clone(),
            bpm: song.bpm,
            time_signature: song.time_signature.clone(),
        }
    }

    fn sample_payload() -> BackupPayload {
        let song_id = Uuid::from_u128(0x1111_2222_3333_4444_5555_6666_7777_8888);
        let song = Song {
            id: song_id,
            title: "Sublime Gracia".into(),
            author: "John Newton".into(),
            artist: "".into(),
            key: "G".into(),
            bpm: Some(72.0),
            time_signature: "4/4".into(),
            notes: "Entrada suave".into(),
            slides: vec![Slide::text("Sublime gracia del Señor")],
            chords: "[G]Sublime [C]gracia".into(),
            source_id: None,
            source_format: None,
            source_metadata: None,
        };
        let setlist = Setlist {
            id: Uuid::from_u128(0xaaaa_bbbb_cccc_dddd_eeee_ffff_0000_1111),
            name: "Domingo".into(),
            date: "2026-12-21".into(),
            entries: vec![
                SetlistEntry {
                    id: Uuid::new_v4(),
                    song_id,
                    semitones: 0,
                },
                SetlistEntry {
                    id: Uuid::new_v4(),
                    song_id,
                    semitones: 2,
                },
            ],
        };
        let variant = BackupPersonalVariant {
            song_id,
            song_title: "Sublime Gracia".into(),
            song_key: "A".into(),
            variant: Some(serde_json::json!({
                "key": "A",
                "capo": 2,
                "version": 3
            })),
            base_revision: Some(5),
            local_edit_song: None,
        };
        let mut display_profiles = BTreeMap::new();
        display_profiles.insert(
            "public".into(),
            serde_json::json!({ "background": "#05070c", "font": "Segoe UI" }),
        );
        BackupPayload {
            format_version: FORMAT_VERSION,
            songs: vec![song.clone()],
            setlists: vec![setlist],
            personal_variants: vec![variant],
            detached_variants: Vec::new(),
            singer_keys: vec![BackupSingerKey {
                song_id,
                key: "A".into(),
            }],
            service: Some(BackupService {
                service_name: "Culto matutino".into(),
                service_date: "2026-12-21".into(),
                entries: vec![sample_service_song(&song)],
                theme: PresentationTheme::default(),
            }),
            preferences: Some(BackupPreferences {
                desktop_ui: Some(serde_json::json!({ "fontScale": 110 })),
                ensayo_ui: Some(serde_json::json!({ "dark": true, "font": 105 })),
                display_profiles,
            }),
        }
    }

    fn sample_meta() -> BackupMetadataArgs {
        BackupMetadataArgs {
            backup_id: Uuid::from_u128(0x9999_8888_7777_6666_5555_4444_3333_2222),
            app_version: "0.2.0".into(),
            created_at_ms: 1_766_276_666_000,
            created_at_iso: "2026-12-21T00:00:00Z".into(),
            source_platform: BackupPlatform::DesktopWindows,
            kind: BackupKind::Manual,
            platform_warnings: Vec::new(),
        }
    }

    fn sample_media() -> MediaAssetInput {
        let raw = b"PNG-SYNTHETIC-IMAGE-DATA".to_vec();
        let sha = sha256_hex(&raw);
        let id = Uuid::from_u128(0x1234_5678_90ab_cdef_1234_5678_90ab_cdef);
        MediaAssetInput {
            meta: BackupMediaRef {
                id,
                sha256: sha,
                name: "fondo.png".into(),
                relative_path: "fondo.png".into(),
                mime: "image/png".into(),
                size_bytes: raw.len() as u64,
                embedded: true,
                archive_path: Some(format!("media/{id}-fondo.png")),
            },
            bytes: Some(raw),
        }
    }

    fn build_raw_zip(entries: &[(&str, Vec<u8>, bool)]) -> Vec<u8> {
        use flate2::{write::DeflateEncoder, Compression};
        use std::io::Write;
        let mut out = Vec::new();
        let mut cd = Vec::new();
        for (name, data, compress) in entries {
            let offset = out.len() as u32;
            let mut hasher = Crc32::new();
            hasher.update(data);
            let crc = hasher.finalize();
            let (method, compressed) = if *compress {
                let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
                enc.write_all(data).unwrap();
                (8u16, enc.finish().unwrap())
            } else {
                (0u16, data.clone())
            };
            let name_bytes = name.as_bytes();
            out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
            out.extend_from_slice(&20u16.to_le_bytes());
            out.extend_from_slice(&(1u16 << 11).to_le_bytes());
            out.extend_from_slice(&method.to_le_bytes());
            out.extend_from_slice(&0u32.to_le_bytes());
            out.extend_from_slice(&crc.to_le_bytes());
            out.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
            out.extend_from_slice(&(data.len() as u32).to_le_bytes());
            out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(name_bytes);
            out.extend_from_slice(&compressed);

            cd.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
            cd.extend_from_slice(&20u16.to_le_bytes());
            cd.extend_from_slice(&20u16.to_le_bytes());
            cd.extend_from_slice(&(1u16 << 11).to_le_bytes());
            cd.extend_from_slice(&method.to_le_bytes());
            cd.extend_from_slice(&0u32.to_le_bytes());
            cd.extend_from_slice(&crc.to_le_bytes());
            cd.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(data.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&0u32.to_le_bytes());
            cd.extend_from_slice(&offset.to_le_bytes());
            cd.extend_from_slice(name_bytes);
        }
        let cd_offset = out.len() as u32;
        let cd_size = cd.len() as u32;
        out.extend_from_slice(&cd);
        out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
        out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
        out.extend_from_slice(&cd_size.to_le_bytes());
        out.extend_from_slice(&cd_offset.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out
    }

    #[test]
    fn backup_archive_roundtrip_verifies_sha256_and_optional_encryption() {
        let payload = sample_payload();
        let media = sample_media();
        let entropy = BackupEntropy {
            salt: [7u8; 16],
            seed: [9u8; 32],
        };

        let plain_zip = pack_backup_archive(
            sample_meta(),
            &payload,
            std::slice::from_ref(&media),
            None,
            Some(entropy),
        )
        .expect("unencrypted backup must pack");
        let plain_manifest = inspect_backup_archive(&plain_zip).expect("manifest readable");
        assert_eq!(plain_manifest.format, FORMAT_ID);
        assert_eq!(plain_manifest.format_version, FORMAT_VERSION);
        assert!(!plain_manifest.encrypted);
        assert_eq!(plain_manifest.contents.songs, 1);
        assert_eq!(plain_manifest.contents.setlists, 1);
        assert_eq!(plain_manifest.contents.personal_variants, 1);
        assert!(plain_manifest.contents.has_service);
        assert_eq!(plain_manifest.contents.media_embedded, 1);

        let unpacked_plain = unpack_backup_archive(&plain_zip, None).expect("plain unpack");
        assert_eq!(unpacked_plain.payload, payload);
        assert_eq!(
            unpacked_plain.media_bytes.get(&media.meta.id),
            media.bytes.as_ref()
        );

        let err_short = pack_backup_archive(
            sample_meta(),
            &payload,
            std::slice::from_ref(&media),
            Some("corta"),
            Some(entropy),
        )
        .unwrap_err();
        assert!(
            err_short.contains("8 caracteres"),
            "unexpected: {err_short}"
        );

        let encrypted_zip = pack_backup_archive(
            sample_meta(),
            &payload,
            std::slice::from_ref(&media),
            Some("ClaveSegura#2026"),
            Some(entropy),
        )
        .expect("encrypted backup must pack");
        let enc_manifest =
            inspect_backup_archive(&encrypted_zip).expect("encrypted manifest readable");
        assert!(enc_manifest.encrypted);
        assert_eq!(
            enc_manifest.payload_sha256, plain_manifest.payload_sha256,
            "SHA-256 commits to canonical payload before encryption"
        );
        assert!(unpack_backup_archive(&encrypted_zip, None).is_err());
        assert!(unpack_backup_archive(&encrypted_zip, Some("clave-erronea")).is_err());
        let unpacked_enc = unpack_backup_archive(&encrypted_zip, Some("ClaveSegura#2026"))
            .expect("encrypted unpack");
        assert_eq!(unpacked_enc.payload, payload);
        assert_eq!(
            unpacked_enc.media_bytes.get(&media.meta.id),
            media.bytes.as_ref()
        );
        let _ = Sha256::digest(b"ok");
    }

    #[test]
    fn backup_archive_rejects_corrupt_truncated_incompatible_traversal_and_oversized() {
        let payload = sample_payload();
        let valid = pack_backup_archive(sample_meta(), &payload, &[], None, None).unwrap();

        // 1. Corrupt bytes / non-ZIP
        assert!(inspect_backup_archive(b"NOT-A-ZIP").is_err());
        let mut flipped = valid.clone();
        let mid = flipped.len() / 2;
        flipped[mid] ^= 0xff;
        assert!(unpack_backup_archive(&flipped, None).is_err());

        // 2. Truncated archive
        assert!(inspect_backup_archive(&valid[..valid.len() - 12]).is_err());

        // 3. Incompatible formatVersion
        let manifest_bad_ver = serde_json::json!({
            "format": FORMAT_ID,
            "formatVersion": 99,
            "backupId": Uuid::new_v4(),
            "appVersion": "9.9.9",
            "createdAtMs": 1,
            "createdAtIso": "2026-12-21T00:00:00Z",
            "sourcePlatform": "desktop-windows",
            "kind": "manual",
            "encrypted": false,
            "payloadSha256": "0".repeat(64),
            "payloadUncompressedBytes": 2,
            "contents": BackupContentsSummary::default(),
            "media": [],
            "includesPreferences": false
        });
        let incompatible = build_raw_zip(&[
            (
                "manifest.json",
                serde_json::to_vec(&manifest_bad_ver).unwrap(),
                false,
            ),
            ("payload.json", b"{}".to_vec(), false),
        ]);
        let ver_err = inspect_backup_archive(&incompatible).unwrap_err();
        assert!(
            ver_err.contains("versión") || ver_err.contains("compatible"),
            "unexpected version error: {ver_err}"
        );

        // 4. Zip-slip traversal
        let traversal = build_raw_zip(&[
            ("manifest.json", b"{}".to_vec(), false),
            ("../escape.json", b"{}".to_vec(), false),
        ]);
        assert!(inspect_backup_archive(&traversal).is_err());

        // 5. Zip bomb / oversized compression ratio (> 50:1 and > MAX_MANIFEST_BYTES)
        let huge = vec![b'A'; MAX_MANIFEST_BYTES + 128];
        let bomb = build_raw_zip(&[("manifest.json", huge, true)]);
        assert!(inspect_backup_archive(&bomb).is_err());
    }

    #[test]
    fn backup_archive_rejects_embedded_secrets_and_tampered_media() {
        let mut payload = sample_payload();
        payload.preferences = Some(BackupPreferences {
            desktop_ui: Some(serde_json::json!({ "session": "secret-bearer-token" })),
            ensayo_ui: None,
            display_profiles: BTreeMap::new(),
        });
        assert!(pack_backup_archive(sample_meta(), &payload, &[], None, None).is_err());

        let clean_payload = sample_payload();
        let mut bad_media = sample_media();
        bad_media.meta.sha256 = "f".repeat(64);
        assert!(
            pack_backup_archive(sample_meta(), &clean_payload, &[bad_media], None, None).is_err()
        );
    }

    #[test]
    fn restore_preview_and_apply_handles_conflicts_selectivity_and_idempotence() {
        let payload = sample_payload();
        let media = sample_media();
        let archive = pack_backup_archive(
            sample_meta(),
            &payload,
            std::slice::from_ref(&media),
            None,
            None,
        )
        .unwrap();
        let loaded = unpack_backup_archive(&archive, None).unwrap();

        let existing_id = payload.songs[0].id;
        let mut local_song = payload.songs[0].clone();
        local_song.title = "Sublime Gracia (Local Editada)".into();
        let new_local_only = Song {
            id: Uuid::new_v4(),
            title: "Cancion Local Intacta".into(),
            author: String::new(),
            artist: String::new(),
            key: "D".into(),
            bpm: None,
            time_signature: "4/4".into(),
            notes: String::new(),
            slides: vec![Slide::text("Letra local")],
            chords: String::new(),
            source_id: None,
            source_format: None,
            source_metadata: None,
        };

        let mut local_state = LocalRestoreState {
            songs: vec![local_song.clone(), new_local_only.clone()],
            ..LocalRestoreState::default()
        };

        let preview = build_restore_preview(
            &local_state,
            &loaded,
            BackupPlatform::DesktopWindows,
            &RestoreCategories::default(),
            &BTreeSet::new(),
        );
        assert_eq!(preview.songs_conflicts.len(), 1);
        assert_eq!(preview.setlists_new, 1);
        assert!(preview.has_conflicts());

        // Refuses to apply without conflict decision.
        let unresolved = RestoreApplyRequest::default();
        assert!(apply_restore_to_state(
            &mut local_state,
            &loaded,
            BackupPlatform::DesktopWindows,
            &unresolved,
            &mut Uuid::new_v4,
        )
        .is_err());

        // Resolve conflict by keeping both (new UUID), restore everything else.
        let mut resolutions = BTreeMap::new();
        resolutions.insert(
            format!("song:{existing_id}"),
            ConflictResolution::KeepBothNewUuid,
        );
        let req = RestoreApplyRequest {
            categories: RestoreCategories::default(),
            resolutions,
            batch_resolution: None,
            now_ms: 1_766_300_000_000,
        };
        let outcome = apply_restore_to_state(
            &mut local_state,
            &loaded,
            BackupPlatform::DesktopWindows,
            &req,
            &mut Uuid::new_v4,
        )
        .expect("restore with explicit decision succeeds");
        assert_eq!(outcome.songs_duplicated, 1);
        assert_eq!(outcome.setlists_added, 1);
        assert!(local_state.songs.iter().any(|s| s.id == new_local_only.id));
        assert!(local_state
            .songs
            .iter()
            .any(|s| s.id == existing_id && s.title == "Sublime Gracia (Local Editada)"));
        assert_eq!(local_state.songs.len(), 3);
        assert_eq!(local_state.setlists[0].entries.len(), 2);

        // Now test identical-item idempotence when local matches backup directly.
        let mut mirror_state = LocalRestoreState {
            songs: payload.songs.clone(),
            setlists: payload.setlists.clone(),
            personal_variants: payload.personal_variants.clone(),
            singer_keys: payload.singer_keys.clone(),
            service: payload.service.clone(),
            preferences: payload.preferences.clone(),
            ..LocalRestoreState::default()
        };
        let second = apply_restore_to_state(
            &mut mirror_state,
            &loaded,
            BackupPlatform::DesktopWindows,
            &RestoreApplyRequest::default(),
            &mut Uuid::new_v4,
        )
        .expect("identical restore must not trigger conflicts");
        assert_eq!(second.songs_added, 0);
        assert_eq!(second.setlists_added, 0);
        assert!(second.skipped_identical >= 4);
        assert_eq!(mirror_state.songs.len(), 1);
        assert_eq!(mirror_state.setlists.len(), 1);
    }

    #[test]
    fn rejects_duplicate_ids_and_supports_legacy_app_version_compatibility() {
        let mut dup_payload = sample_payload();
        dup_payload.songs.push(dup_payload.songs[0].clone());
        let dup_err = pack_backup_archive(sample_meta(), &dup_payload, &[], None, None)
            .expect_err("duplicate song UUIDs in payload must be rejected");
        assert!(dup_err.contains("duplicado"));

        // Tampered raw archive with duplicate IDs must fail unpack validation too.
        let payload_json = serde_json::to_vec(&dup_payload).unwrap();
        let manifest_json = serde_json::to_vec(&serde_json::json!({
            "format": FORMAT_ID,
            "formatVersion": FORMAT_VERSION,
            "backupId": Uuid::new_v4(),
            "appVersion": "0.1.0",
            "createdAtMs": 1_760_000_000_000u64,
            "createdAtIso": "2026-10-10T00:00:00Z",
            "sourcePlatform": "ensayo-android",
            "kind": "manual",
            "encrypted": false,
            "payloadSha256": sha256_hex(&payload_json),
            "contents": {
                "songs": 2,
                "setlists": 1,
                "personalVariants": 1,
                "detachedVariants": 0,
                "singerKeys": 1,
                "hasService": true,
                "mediaEmbedded": 0,
                "mediaReferencedOnly": 0,
                "preferencesIncluded": true,
                "displayProfiles": 1
            },
            "media": [],
            "includesPreferences": true
        }))
        .unwrap();
        let crafted = build_raw_zip(&[
            ("manifest.json", manifest_json, false),
            ("payload.json", payload_json, true),
        ]);
        assert!(unpack_backup_archive(&crafted, None).is_err());

        // Older appVersion (0.1.0) v1 archive with omitted optional arrays restores cleanly on 0.2.0.
        let mut legacy_meta = sample_meta();
        legacy_meta.app_version = "0.1.0".into();
        let compat_payload = BackupPayload {
            format_version: FORMAT_VERSION,
            songs: vec![sample_payload().songs[0].clone()],
            ..BackupPayload::default()
        };
        let legacy_bytes =
            pack_backup_archive(legacy_meta, &compat_payload, &[], None, None).unwrap();
        let loaded = unpack_backup_archive(&legacy_bytes, None).unwrap();
        assert_eq!(loaded.manifest.app_version, "0.1.0");
        assert_eq!(loaded.payload.songs.len(), 1);
    }
}
