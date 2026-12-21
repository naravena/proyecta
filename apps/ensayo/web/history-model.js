// Pure S7.6 history domain helpers shared between Desktop (Fluent 2) and Ensayo (M3/PWA).
// No DOM, secrets, or persistence side-effects.

export const INSTRUMENT_SUGGESTIONS = ["Voz", "Guitarra", "Bajo", "Batería", "Teclado", "Sonido"];
export const HISTORY_LOCAL_PAGE_SIZE = 100;

export const EVENT_KIND_LABELS = {
  service: "Culto",
  rehearsal: "Ensayo",
  meeting: "Reunión",
  other: "Otro",
};

export function eventKindLabel(kind) {
  return EVENT_KIND_LABELS[kind] || "Otro";
}

export function formatKeyLabel(performedKey, keyChanges = []) {
  const base = performedKey && String(performedKey).trim() ? String(performedKey).trim() : "Tono desconocido";
  const mods = Array.isArray(keyChanges) ? keyChanges.filter((k) => k && String(k).trim()) : [];
  return mods.length ? `${base} (mod: ${mods.join(" -> ")})` : base;
}

export function parseKeyChangesInput(raw) {
  if (!raw || !String(raw).trim()) return [];
  return String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 16);
}

export function toLocalDatetimeInputValue(isoOrDate) {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function toHistoryReferenceDate(now = new Date()) {
  return toLocalDatetimeInputValue(now).slice(0, 10);
}

export function extractPendingHistoryOps(drafts = []) {
  const seen = new Set();
  const confirms = [];
  const voids = [];
  for (const row of drafts) {
    const op = row?.draft?.queuedOperation || row?.queuedOperation;
    if (!op || !op.id || seen.has(op.id)) continue;
    seen.add(op.id);
    if (op.action === "performance.confirm") confirms.push(op);
    else if (op.action === "performance.void") voids.push(op);
  }
  return { confirms, voids };
}

export function mergeConfirmedAndPending({
  performances = [],
  perfVoids = [],
  drafts = [],
  songs = [],
  events = [],
  members = [],
} = {}) {
  const songMap = new Map(songs.map((s) => [s.id, s]));
  const eventMap = new Map(events.map((e) => [e.id, e]));
  const voidMap = new Map(perfVoids.map((v) => [v.id, v]));
  const memberByUser = new Map(members.map((m) => [m.userId, m]));
  const { confirms: pendingConfirms, voids: pendingVoids } = extractPendingHistoryOps(drafts);
  const pendingVoidSet = new Set(pendingVoids.map((v) => v.entityId));

  // Preserve sealed immutable snapshots; only fall back to catalog for legacy rows missing songTitle.
  const sealedRows = performances.map((item) => {
    const v = voidMap.get(item.id);
    const ev = eventMap.get(item.eventId);
    const voided = Boolean(item.voided || v);
    return {
      id: item.id,
      bandId: item.bandId || ev?.bandId || null,
      eventId: item.eventId,
      eventName: item.eventName || ev?.name || item.eventId,
      eventKind: item.eventKind || ev?.kind || "service",
      timezone: item.timezone || ev?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Madrid",
      songId: item.songId,
      revision: Number(item.revision || 1),
      songTitle: item.songTitle || songMap.get(item.songId)?.song?.title || item.songId,
      setlistId: item.setlistId ?? null,
      setlistRevision: item.setlistRevision ?? null,
      setlistEntryId: item.setlistEntryId ?? null,
      improvised: item.improvised !== undefined ? Boolean(item.improvised) : !item.setlistEntryId,
      plannedKey: item.plannedKey ?? null,
      performedKey: item.performedKey ?? null,
      keyChanges: Array.isArray(item.keyChanges) ? item.keyChanges : [],
      performedAt: item.performedAt,
      recordedBy: item.recordedBy ?? null,
      director: item.director ?? null,
      participants: Array.isArray(item.participants) ? item.participants : [],
      singers: Array.isArray(item.singers) ? item.singers : [],
      voided,
      voidReason: item.voidReason || v?.reason || null,
      voidedBy: item.voidedBy || v?.voidedBy || null,
      supersedesPerformanceId: item.supersedesPerformanceId ?? null,
      pending: false,
      pendingVoid: pendingVoidSet.has(item.id),
    };
  });

  const existingIds = new Set(sealedRows.map((r) => r.id));
  const pendingRows = [];
  for (const op of pendingConfirms) {
    if (existingIds.has(op.entityId)) continue;
    const d = op.document || {};
    const ev = eventMap.get(d.eventId);
    const participants = (d.participants || []).map((p) => {
      const m = memberByUser.get(p.userId);
      return { personId: m?.personId || p.userId, displayName: m?.displayName || p.userId, part: p.part };
    });
    const singers = (d.singerIds || []).map((uid) => {
      const m = memberByUser.get(uid);
      return { personId: m?.personId || uid, displayName: m?.displayName || uid };
    });
    const dirMember = d.directorUserId ? memberByUser.get(d.directorUserId) : null;
    pendingRows.push({
      id: op.entityId,
      bandId: d.bandId || ev?.bandId || null,
      eventId: d.eventId,
      eventName: ev?.name || d.eventId,
      eventKind: ev?.kind || "service",
      timezone: ev?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Madrid",
      songId: d.songId,
      revision: Number(d.revision || 1),
      songTitle: songMap.get(d.songId)?.song?.title || d.songId,
      setlistId: d.setlistId ?? null,
      setlistRevision: d.setlistRevision ?? null,
      setlistEntryId: d.setlistEntryId ?? null,
      improvised: d.improvised !== undefined ? Boolean(d.improvised) : !d.setlistEntryId,
      plannedKey: d.plannedKey ?? null,
      performedKey: d.performedKey ?? null,
      keyChanges: Array.isArray(d.keyChanges) ? d.keyChanges : [],
      performedAt: d.performedAt,
      recordedBy: null,
      director: dirMember ? { personId: dirMember.personId || dirMember.userId, displayName: dirMember.displayName } : null,
      participants,
      singers,
      voided: false,
      voidReason: null,
      voidedBy: null,
      supersedesPerformanceId: d.supersedesPerformanceId ?? null,
      pending: true,
      pendingVoid: false,
    });
  }

  return [...pendingRows, ...sealedRows].sort((a, b) => String(b.performedAt).localeCompare(String(a.performedAt)));
}

export function buildCatalogSummary(songs = []) {
  return songs.map((s) => ({
    id: s.id,
    title: s.song?.title || s.id,
    deleted: Boolean(s.deleted),
  }));
}

export function latestPublicationsBySetlist(publications = []) {
  const map = new Map();
  for (const pub of publications) {
    const prev = map.get(pub.setlistId);
    if (!prev || Number(pub.revision) > Number(prev.revision)) map.set(pub.setlistId, pub);
  }
  return map;
}

export function findLinkedPublicationForEvent(event, publications = []) {
  if (!event) return null;
  const bySetlist = latestPublicationsBySetlist(publications);
  if (event.setlistId && bySetlist.has(event.setlistId)) return bySetlist.get(event.setlistId);
  return publications.filter((p) => p.eventId === event.id).sort((a, b) => Number(b.revision) - Number(a.revision))[0] || null;
}

export function buildPlannedAppearances(publications = [], events = []) {
  const planned = [];
  for (const ev of events) {
    const pub = findLinkedPublicationForEvent(ev, publications);
    if (!pub || !Array.isArray(pub.entries)) continue;
    pub.entries.forEach((entry, idx) => {
      planned.push({
        eventId: ev.id,
        eventName: ev.name,
        setlistId: pub.setlistId,
        setlistRevision: Number(pub.revision || 1),
        entryId: entry.id,
        position: Number.isInteger(entry.position) ? entry.position : idx,
        songId: entry.songId,
        revision: Number(entry.revision || 1),
        songTitle: entry.song?.title || entry.songId,
        plannedKey: entry.targetKey || entry.song?.key || null,
      });
    });
  }
  return planned;
}

export function buildRemoteHistoryQuery(filters = {}, bandId = "", after = null, limit = 25) {
  const query = { limit: String(limit), scope: filters.scope === "church" ? "church" : "band" };
  if (query.scope === "band" && bandId) query.bandId = bandId;
  else if (filters.bandId) query.bandId = filters.bandId;
  if (filters.songId) query.songId = filters.songId;
  if (filters.singerPersonId) query.singerPersonId = filters.singerPersonId;
  if (filters.participantPersonId) query.participantPersonId = filters.participantPersonId;
  if (filters.instrumentPart) query.instrument = filters.instrumentPart;
  if (filters.eventId) query.eventId = filters.eventId;
  if (filters.eventKind) query.eventKind = filters.eventKind;
  if (filters.key) query.key = filters.key;
  if (filters.status === "active-only") query.status = "active";
  else if (filters.status === "voided-only") query.status = "voided";
  if (filters.fromLocalDate) query.from = filters.fromLocalDate;
  if (filters.toLocalDate) query.to = filters.toLocalDate;
  if (after) query.after = after;
  return query;
}

export function canVoidRecord(item, actor, activeBandRole) {
  if (!item || item.voided || item.pending || !actor) return false;
  return item.recordedBy === actor.userId || actor.role === "admin" || activeBandRole === "director";
}
