// Material Design 3 / responsive shared web panel for S7.6 Confirmed Musical History & Statistics.
import {
  HISTORY_LOCAL_PAGE_SIZE,
  INSTRUMENT_SUGGESTIONS,
  buildCatalogSummary,
  buildPlannedAppearances,
  buildRemoteHistoryQuery,
  canVoidRecord,
  eventKindLabel,
  findLinkedPublicationForEvent,
  formatKeyLabel,
  mergeConfirmedAndPending,
  parseKeyChangesInput,
  toHistoryReferenceDate,
  toLocalDatetimeInputValue,
} from "./history-model.js";

export async function renderWebHistoryPanel({
  host,
  state,
  songs,
  events,
  publications,
  setlists,
  performances,
  perfVoids,
  drafts,
  roster,
  send,
  queue,
  refresh,
  helpers,
}) {
  const { field, button, select, text } = helpers;
  const subSection = (label, parent = host) => {
    const el = document.createElement("section");
    text(el, label, "h3");
    parent.append(el);
    return el;
  };
  const profile = state.profiles.find((p) => p.id === state.active.id);
  const bandInfo = profile?.bands?.find((b) => b.id === state.active.bandId);
  const rawPeople = (roster?.members || []).filter(
    (m) => !state.active.bandId || !roster?.bandMembers?.length || roster.bandMembers.some((bm) => (!bm.bandId || bm.bandId === state.active.bandId) && bm.userId === m.userId),
  );
  const people = rawPeople.length
    ? rawPeople
    : bandInfo?.members?.length
      ? bandInfo.members
      : [{ userId: profile?.userId || state.active.id, personId: profile?.userId || state.active.id, displayName: profile?.displayName || "Mi usuario" }];
  const selfMember = roster?.members?.find((m) => m.userId === profile?.userId);
  const actor = { userId: profile?.userId, role: selfMember?.role || "viewer" };
  const activeBandRole = roster?.bandMembers?.find((bm) => bm.bandId === state.active.bandId && bm.userId === profile?.userId)?.role || bandInfo?.role || "member";
  const isAdmin = actor.role === "admin";

  const evSection = state.active.bandId ? subSection("Eventos e interpretaciones reales") : null;
  if (evSection) {
  text(evSection, "El historial musical confirmado es independiente de las diapositivas proyectadas, del servicio activo y de las publicaciones.");

  const createEv = subSection("Nuevo evento musical", evSection);
  const evName = field(createEv, "Nombre del evento");
  const evKind = select(createEv, "Tipo de evento", [
    ["service", "Culto / Servicio"],
    ["rehearsal", "Ensayo"],
    ["meeting", "Reunión"],
    ["other", "Otro"],
  ]);
  const evDate = field(createEv, "Fecha y hora de inicio");
  evDate.type = "datetime-local";
  evDate.value = toLocalDatetimeInputValue();
  const evTz = field(createEv, "Zona horaria IANA");
  evTz.value = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Madrid";
  const evDir = select(createEv, "Director musical (opcional)", [
    ["", "Sin especificar"],
    ...people.map((p) => [p.userId, p.displayName]),
  ]);
  const evSetlist = select(createEv, "Repertorio vinculado (opcional)", [
    ["", "Ninguno"],
    ...setlists.map((s) => [s.id, s.name]),
  ]);

  const participantControls = (parent, ariaSuffix = "instrumento/parte") => {
    const listId = `parts-${crypto.randomUUID().slice(0, 8)}`;
    const dl = document.createElement("datalist");
    dl.id = listId;
    for (const opt of INSTRUMENT_SUGGESTIONS) {
      const o = document.createElement("option");
      o.value = opt;
      dl.append(o);
    }
    parent.append(dl);
    const rows = people.map((person) => {
      const wrap = document.createElement("div");
      wrap.className = "cloud-option";
      const incLabel = document.createElement("label");
      const inc = document.createElement("input");
      inc.type = "checkbox";
      inc.checked = true;
      incLabel.append(inc, ` ${person.displayName}`);
      const part = document.createElement("input");
      part.placeholder = "Instrumento / parte (ej. Voz)";
      part.setAttribute("aria-label", `${person.displayName} · ${ariaSuffix}`);
      part.setAttribute("list", listId);
      part.value = "Voz";
      const sangLabel = document.createElement("label");
      const sang = document.createElement("input");
      sang.type = "checkbox";
      sangLabel.append(sang, " Cantó");
      wrap.append(incLabel, part, sangLabel);
      parent.append(wrap);
      return { userId: person.userId, inc, part, sang };
    });
    return () =>
      rows
        .filter((r) => r.inc.checked && r.part.value.trim())
        .map((r) => ({ userId: r.userId, part: r.part.value.trim(), sang: r.sang.checked }));
  };

  const evParts = participantControls(createEv, "parte en evento");
  button(createEv, "Guardar evento", async () => {
    if (!evName.value.trim()) throw new Error("Indica un nombre para el evento.");
    if (!evDate.value) throw new Error("Indica fecha y hora del evento.");
    const selectedParts = evParts().map(({ userId, part }) => ({ userId, part }));
    await queue("event.write", crypto.randomUUID(), 0, {
      bandId: state.active.bandId,
      name: evName.value.trim(),
      kind: evKind.value,
      startsAt: new Date(evDate.value).toISOString(),
      timezone: evTz.value.trim() || "Europe/Madrid",
      participants: selectedParts.length ? selectedParts : [{ userId: people[0].userId, part: "Voz" }],
      ...(evDir.value ? { directorUserId: evDir.value } : {}),
      ...(evSetlist.value ? { setlistId: evSetlist.value } : {}),
    });
  });

  const confirmSection = subSection("Confirmar interpretación manual", evSection);
  const openManualConfirm = (event, prefill = null) => {
    const editor = subSection(
      prefill ? `Corregir interpretación · ${prefill.songTitle}` : `Confirmar en · ${event.name}`,
      confirmSection,
    );
    const activeSongs = songs.filter((s) => s.deleted !== true && s.song);
    const songSel = select(
      editor,
      "Canción oficial",
      activeSongs.map((s) => [s.id, `${s.song.title} (r${s.revision})`]),
    );
    if (prefill?.songId) songSel.value = prefill.songId;
    const keyInput = field(editor, "Tono real (vacío = tono desconocido)");
    keyInput.value = prefill?.performedKey || "";
    const modsInput = field(editor, "Modulaciones separadas por coma (opcional)");
    modsInput.value = (prefill?.keyChanges || []).join(", ");
    const whenInput = field(editor, "Fecha y hora real");
    whenInput.type = "datetime-local";
    whenInput.value = toLocalDatetimeInputValue(prefill?.performedAt || event.startsAt);
    const dirSel = select(editor, "Director musical (opcional)", [
      ["", "Sin especificar"],
      ...people.map((p) => [p.userId, p.displayName]),
    ]);
    const getPeople = participantControls(editor, "instrumento/parte (vacío para no participar)");
    button(editor, prefill ? "Confirmar corrección enlazada" : "Confirmar explícitamente", async () => {
      const selected = songs.find((s) => s.id === songSel.value);
      if (!selected) throw new Error("Elige una canción oficial");
      if (!whenInput.value) throw new Error("Indica la fecha y hora real.");
      const picked = getPeople();
      if (!picked.length) throw new Error("Selecciona al menos un participante.");
      if (!confirm("¿Confirmar esta interpretación real? No se deduce de proyecciones ni publicaciones.")) return;
      await queue("performance.confirm", crypto.randomUUID(), 0, {
        bandId: state.active.bandId,
        eventId: event.id,
        songId: selected.id,
        revision: Number(selected.revision || 1),
        improvised: prefill ? Boolean(prefill.improvised) : true,
        performedKey: keyInput.value.trim() || null,
        keyChanges: parseKeyChangesInput(modsInput.value),
        performedAt: new Date(whenInput.value).toISOString(),
        participants: picked.map(({ userId, part }) => ({ userId, part })),
        singerIds: picked.filter((x) => x.sang).map((x) => x.userId),
        ...(dirSel.value ? { directorUserId: dirSel.value } : {}),
        ...(prefill ? { supersedesPerformanceId: prefill.id } : {}),
      });
    });

    const linkedPub = findLinkedPublicationForEvent(event, publications);
    if (!prefill && linkedPub?.entries?.length) {
      const batchBox = subSection(`Confirmar desde repertorio: ${linkedPub.name} (r${linkedPub.revision})`, editor);
      text(batchBox, "Marca manualmente las canciones que realmente se tocaron (todas comienzan desmarcadas).");
      const entryChecks = linkedPub.entries.map((entry, idx) => {
        const line = document.createElement("div");
        line.className = "cloud-option";
        const lbl = document.createElement("label");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = false;
        lbl.append(cb, ` ${idx + 1}. ${entry.song?.title || entry.songId}`);
        const k = document.createElement("input");
        k.value = entry.targetKey || entry.song?.key || "";
        k.placeholder = "Tono";
        line.append(lbl, k);
        batchBox.append(line);
        return { cb, k, entry };
      });
      button(batchBox, "Confirmar seleccionadas del repertorio", async () => {
        const chosen = entryChecks.filter((e) => e.cb.checked);
        if (!chosen.length) throw new Error("Marca manualmente al menos una canción del repertorio.");
        const picked = getPeople();
        if (!picked.length) throw new Error("Selecciona al menos un participante.");
        const when = new Date(whenInput.value).toISOString();
        for (const item of chosen) {
          await queue("performance.confirm", crypto.randomUUID(), 0, {
            bandId: state.active.bandId,
            eventId: event.id,
            songId: item.entry.songId,
            revision: Number(item.entry.revision || 1),
            setlistId: linkedPub.setlistId,
            setlistRevision: Number(linkedPub.revision),
            setlistEntryId: item.entry.id,
            improvised: false,
            plannedKey: item.entry.targetKey || item.entry.song?.key || null,
            performedKey: item.k.value.trim() || null,
            keyChanges: [],
            performedAt: when,
            participants: picked.map(({ userId, part }) => ({ userId, part })),
            singerIds: picked.filter((x) => x.sang).map((x) => x.userId),
            ...(dirSel.value ? { directorUserId: dirSel.value } : {}),
          });
        }
      });
    }
  };

  for (const event of events) {
    const row = document.createElement("div");
    row.className = "connection-banner";
    evSection.append(row);
    text(row, `${event.name} (${eventKindLabel(event.kind)}) · ${event.startsAt} (${event.timezone})`);
    button(row, "Confirmar interpretación real", () => openManualConfirm(event, null));
  }
  }

  // Consult history + Statistics
  const historyBox = subSection("Historial confirmado y estadísticas", host);
  const merged = mergeConfirmedAndPending({ performances, perfVoids, drafts, songs, events, members: people });
  const catalog = buildCatalogSummary(songs);
  const planned = buildPlannedAppearances(publications, events);

  const singerOpts = new Map();
  for (const row of merged) for (const s of row.singers || []) if (s.personId) singerOpts.set(s.personId, s.displayName);

  const scopeSel = isAdmin
    ? select(historyBox, "Alcance", [
        ["band", "Banda activa"],
        ["church", "Toda la iglesia (solo admin)"],
      ])
    : null;
  const songFilter = select(historyBox, "Filtrar por canción", [
    ["", "Todas"],
    ...Array.from(new Set(merged.map((m) => m.songId)), (id) => [
      id,
      merged.find((m) => m.songId === id)?.songTitle || id,
    ]),
  ]);
  const singerFilter = select(historyBox, "Filtrar por cantante", [
    ["", "Todos"],
    ...singerOpts.entries(),
  ]);
  const kindFilter = select(historyBox, "Tipo de evento", [
    ["", "Todos"],
    ["service", "Culto"],
    ["rehearsal", "Ensayo"],
    ["meeting", "Reunión"],
    ["other", "Otro"],
  ]);
  const keyFilter = field(historyBox, "Filtrar por tono o __unknown__");
  const instFilter = field(historyBox, "Filtrar por instrumento/parte");
  const statusFilter = select(historyBox, "Estado", [
    ["all", "Vigentes y anulados"],
    ["active-only", "Solo vigentes"],
    ["voided-only", "Solo anulados"],
    ["pending-only", "Solo pendientes offline"],
  ]);
  const fromFilter = field(historyBox, "Desde (YYYY-MM-DD)");
  const toFilter = field(historyBox, "Hasta (YYYY-MM-DD)");

  const rowsHost = document.createElement("div");
  const statsHost = document.createElement("div");
  historyBox.append(rowsHost, statsHost);

  let serverItems = null;
  let serverCursor = null;

  let localOffset = 0;
  let renderVersion = 0;
  const getFilter = () => ({
    scope: scopeSel?.value || "band",
    bandId: (scopeSel?.value || "band") === "band" ? state.active.bandId || null : null,
    songId: songFilter.value || null,
    singerPersonId: singerFilter.value || null,
    instrumentPart: instFilter.value.trim() || null,
    eventKind: kindFilter.value || null,
    key: keyFilter.value.trim() || null,
    status: statusFilter.value,
    fromLocalDate: fromFilter.value.trim() || null,
    toLocalDate: toFilter.value.trim() || null,
    includePending: statusFilter.value !== "voided-only",
    offset: localOffset,
    limit: HISTORY_LOCAL_PAGE_SIZE,
  });

  const drawResults = async (focusPage = false) => {
    const version = ++renderVersion;
    const f = getFilter();
    const [paged, stats] = await Promise.all([
      send({ action: "historyQuery", records: merged, filter: f }),
      send({ action: "historyStats", records: merged, catalog, planned, filter: f, referenceLocalDate: toHistoryReferenceDate() }),
    ]);
    if (version !== renderVersion) return;
    const list = serverItems ?? paged.items;
    rowsHost.replaceChildren();
    text(rowsHost, `${serverItems ? "Servidor paginado" : "Local + cola"}: ${list.length} registro(s)`);
    if (!list.length) text(rowsHost, "Sin interpretaciones confirmadas para estos filtros.");
    for (const item of list) {
      const card = document.createElement("div");
      card.className = "connection-banner";
      rowsHost.append(card);
      const statusTag = item.pending
        ? " · Pendiente de confirmación del servidor"
        : item.voided
          ? ` · Anulada (${item.voidReason || "sin motivo"})`
          : "";
      text(card, `${item.songTitle} (r${item.revision}) · ${formatKeyLabel(item.performedKey, item.keyChanges)}${statusTag}`);
      text(card, `${item.eventName} (${eventKindLabel(item.eventKind)}) · ${item.performedAt} (${item.timezone})`);
      text(card, `Cantantes: ${(item.singers || []).map((s) => s.displayName).join(", ") || "—"} | Participantes: ${(item.participants || []).map((p) => `${p.displayName}: ${p.part}`).join(", ") || "—"}`);
      if (canVoidRecord(item, actor, activeBandRole)) {
        const reason = field(card, "Motivo de anulación o corrección");
        button(card, "Anular sin borrar historial", () =>
          queue("performance.void", item.id, 1, { bandId: item.bandId || state.active.bandId, eventId: item.eventId, reason: reason.value }),
        );
        button(card, "Anular y emitir corrección", async () => {
          if (!reason.value.trim()) throw new Error("Indica un motivo antes de anular y corregir.");
          await queue("performance.void", item.id, 1, { bandId: item.bandId || state.active.bandId, eventId: item.eventId, reason: reason.value.trim() });
          const targetEvent = events.find((e) => e.id === item.eventId) || { id: item.eventId, name: item.eventName, startsAt: item.performedAt };
          openManualConfirm(targetEvent, item);
        });
      }
    }
    if (!serverItems && paged.totalMatched > HISTORY_LOCAL_PAGE_SIZE) {
      const pager = document.createElement("div");
      pager.setAttribute("role", "group");
      pager.setAttribute("aria-label", "Paginación local");
      rowsHost.append(pager);
      const move = async (offset) => {
        localOffset = offset;
        await drawResults(true);
      };
      button(pager, "Página anterior", () => move(f.offset - HISTORY_LOCAL_PAGE_SIZE));
      const summary = document.createElement("span");
      summary.setAttribute("role", "status");
      summary.tabIndex = -1;
      summary.textContent = `Registros ${f.offset + 1}–${f.offset + list.length} de ${paged.totalMatched}`;
      pager.append(summary);
      button(pager, "Página siguiente", () => move(paged.nextOffset));
      const [previous, next] = pager.querySelectorAll("button");
      previous.toggleAttribute("data-unavailable", f.offset === 0);
      next.toggleAttribute("data-unavailable", paged.nextOffset == null);
      previous.disabled ||= f.offset === 0;
      next.disabled ||= paged.nextOffset == null;
      if (focusPage) summary.focus();
    }
    if (serverCursor) {
      button(rowsHost, "Ver más resultados", async () => {
        const version = renderVersion;
        const next = await send({ action: "historyRemote", query: buildRemoteHistoryQuery(getFilter(), state.active.bandId, serverCursor, 25) });
        if (version !== renderVersion) return;
        serverItems = [...(serverItems || []), ...next.items];
        serverCursor = next.nextCursor;
        await drawResults();
      });
    }

    statsHost.replaceChildren();
    const stSec = subSection("Estadísticas musicales deterministas", statsHost);
    text(stSec, `Confirmadas: ${stats.totalConfirmed} · Eventos: ${stats.distinctEvents} · Canciones usadas: ${stats.distinctSongsPerformed}/${stats.activeCatalogSongs} · Anuladas: ${stats.totalVoided} · Pendientes offline: ${stats.totalPending}`);
    for (const u of stats.songUsage.slice(0, 12)) {
      text(stSec, `${u.songTitle}: ${u.confirmedCount} (${u.neverPerformed ? "Nunca interpretada" : `última ${u.lastLocalDate || "—"}`})`);
    }
    for (const sk of stats.singerKeyHistories.slice(0, 12)) {
      text(stSec, `${sk.singerName} · ${sk.songTitle}: ${sk.modalKey ? `moda ${sk.modalKey}` : "desconocido"}${sk.keyTie ? " (empate)" : ""} · desc: ${sk.unknownCount}`);
    }
    for (const ip of stats.instrumentParticipation) {
      text(stSec, `${ip.displayPart}: ${ip.performanceCount} actuaciones (${ip.musicianNames.join(", ")})`);
    }
    for (const pva of stats.plannedVsActual) {
      text(stSec, `Previsto vs real (${pva.eventName}): ${pva.matchedPlannedCount}/${pva.plannedCount} previstas · ${pva.omittedEntries.length} omitidas · ${pva.improvisedCount} improvisadas`);
    }
  };

  button(historyBox, "Consultar historial en servidor", async () => {
    const version = renderVersion;
    const res = await send({ action: "historyRemote", query: buildRemoteHistoryQuery(getFilter(), state.active.bandId, null, 25) });
    if (version !== renderVersion) return;
    serverItems = res.items;
    serverCursor = res.nextCursor;
    await drawResults();
  });

  const onFilterChange = () => {
    localOffset = 0;
    serverItems = null;
    serverCursor = null;
    void drawResults();
  };
  for (const ctrl of [scopeSel, songFilter, singerFilter, kindFilter, statusFilter].filter(Boolean)) ctrl.onchange = onFilterChange;
  for (const inp of [keyFilter, instFilter, fromFilter, toFilter]) inp.onchange = onFilterChange;

  await drawResults();
}
