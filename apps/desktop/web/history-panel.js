// Desktop Fluent 2 modular panel for S7.6 Confirmed Musical History & Statistics.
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

const esc = (v = "") =>
  String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function createHistoryController({ send, queueOp, runSafe, setStatus, requestRender }) {
  let subTab = "list"; // "list" | "confirm" | "stats" | "events"
  let remotePage = null; // { items, nextCursor, scope } when loaded via /sync/history
  let extraRemoteItems = [];
  let activeScope;
  let filters = {
    scope: "band",
    songId: "",
    singerPersonId: "",
    participantPersonId: "",
    instrumentPart: "",
    eventId: "",
    eventKind: "",
    key: "",
    status: "all",
    fromLocalDate: "",
    toLocalDate: "",
  };
  let correctionSource = null; // { voidId, eventId, songId, revision, performedKey, keyChanges, participants, singers, directorUserId }

  async function computeLocalView({ state, songs, publications, events, performances, perfVoids, drafts, bandMembers }) {
    const merged = mergeConfirmedAndPending({ performances, perfVoids, drafts, songs, events, members: bandMembers });
    const catalog = buildCatalogSummary(songs);
    const planned = buildPlannedAppearances(publications, events);
    const filterPayload = {
      bandId: filters.scope === "band" ? state.active?.bandId || null : null,
      songId: filters.songId || null,
      singerPersonId: filters.singerPersonId || null,
      participantPersonId: filters.participantPersonId || null,
      instrumentPart: filters.instrumentPart || null,
      eventId: filters.eventId || null,
      eventKind: filters.eventKind || null,
      key: filters.key || null,
      status: filters.status === "active-only" || filters.status === "voided-only" || filters.status === "pending-only" ? filters.status : "all",
      fromLocalDate: filters.fromLocalDate || null,
      toLocalDate: filters.toLocalDate || null,
      includePending: filters.status !== "voided-only",
      offset: 0,
      limit: HISTORY_LOCAL_PAGE_SIZE,
    };
    const queryPage = (offset) => send({ action: "historyQuery", records: merged, filter: { ...filterPayload, offset } });
    const [paged, stats] = await Promise.all([
      queryPage(0),
      send({ action: "historyStats", records: merged, catalog, planned, filter: filterPayload, referenceLocalDate: toHistoryReferenceDate() }),
    ]);
    return { paged, stats, queryPage };
  }

  function render(args, focusSelector) {
    const { contentEl, state, songs, publications, setlists, events, performances, perfVoids, drafts, rosterCache, setSaveAvailability } = args;
    setSaveAvailability(false);
    const activeBandId = state.active?.bandId || "";
    const scope = JSON.stringify([state.active?.id, state.active?.scope, activeBandId]);
    if (scope !== activeScope) {
      activeScope = scope;
      remotePage = null;
      extraRemoteItems = [];
      correctionSource = null;
      filters.scope = "band";
    }
    const activeProf = state.profiles?.find((p) => p.id === state.active?.id);
    const activeBandObj = activeProf?.bands?.find((b) => b.id === activeBandId);
    const selfMember = rosterCache?.members?.find((m) => m.userId === activeProf?.userId);
    const actor = { userId: activeProf?.userId, role: selfMember?.role || "viewer" };
    const bandMemberRole = rosterCache?.bandMembers?.find((bm) => bm.bandId === activeBandId && bm.userId === activeProf?.userId)?.role || activeBandObj?.role || "member";
    const isAdmin = actor.role === "admin";
    const rawBandMembers = (rosterCache?.members || []).filter((m) => !activeBandId || !rosterCache?.bandMembers?.length || rosterCache.bandMembers.some((bm) => (!bm.bandId || bm.bandId === activeBandId) && bm.userId === m.userId));
    const bandMembers = rawBandMembers.length ? rawBandMembers : (activeProf?.userId ? [{ userId: activeProf.userId, personId: activeProf.userId, displayName: activeProf.displayName || "Mi usuario" }] : []);
    const peopleOptions = new Map();
    for (const m of bandMembers) {
      if (m.personId) peopleOptions.set(m.personId, m.displayName);
      else peopleOptions.set(m.userId, m.displayName);
    }
    for (const p of performances) {
      for (const s of p.singers || []) if (s.personId && !peopleOptions.has(s.personId)) peopleOptions.set(s.personId, s.displayName);
      for (const pt of p.participants || []) if (pt.personId && !peopleOptions.has(pt.personId)) peopleOptions.set(pt.personId, pt.displayName);
    }

    if (!activeBandId && !(isAdmin && filters.scope === "church")) {
      contentEl.innerHTML = `<div class="win-empty"><strong>Selecciona una banda en «Grupos»</strong>${isAdmin ? 'O cambia el alcance a vista global de iglesia para consultar todas las bandas.' : "Activa una banda para registrar eventos, confirmar interpretaciones y consultar el historial."}${isAdmin ? `<div class="win-actions-row" style="justify-content:center;margin-top:10px"><button type="button" class="btn primary" id="hist-force-church">Consultar vista de iglesia</button></div>` : ""}</div>`;
      contentEl.querySelector("#hist-force-church")?.addEventListener("click", () => { filters.scope = "church"; render({ contentEl, state, songs, publications, setlists, events, performances, perfVoids, drafts, rosterCache, setSaveAvailability }); });
      return;
    }

    contentEl.innerHTML = `<div class="win-card">
      <div class="win-card-head">
        <div>
          <h3>Historial musical confirmado</h3>
          <small class="shared-subtitle">Separado del historial local de proyección (Informes), del servicio activo y de los repertorios previstos.</small>
        </div>
        <div class="screen-mode-tabs" role="tablist" aria-label="Vistas de historial musical">
          <button type="button" class="small-btn" role="tab" aria-selected="${subTab === "list"}" data-hist-tab="list">Registros</button>
          <button type="button" class="small-btn" role="tab" aria-selected="${subTab === "confirm"}" data-hist-tab="confirm">Confirmar</button>
          <button type="button" class="small-btn" role="tab" aria-selected="${subTab === "stats"}" data-hist-tab="stats">Estadísticas</button>
          <button type="button" class="small-btn" role="tab" aria-selected="${subTab === "events"}" data-hist-tab="events">Eventos (${events.length})</button>
        </div>
      </div>
      <div id="hist-body"><p class="shared-subtitle">Calculando historial determinista…</p></div>
    </div>`;

    contentEl.querySelectorAll("[data-hist-tab]").forEach((btn) => {
      btn.onclick = () => {
        subTab = btn.dataset.histTab;
        if (subTab !== "confirm") correctionSource = null;
        render({ contentEl, state, songs, publications, setlists, events, performances, perfVoids, drafts, rosterCache, setSaveAvailability });
      };
    });

    const host = contentEl.querySelector("#hist-body");
    void computeLocalView({ state, songs, publications, events, performances, perfVoids, drafts, bandMembers }).then(({ paged, stats, queryPage }) => {
      if (!host.isConnected) return;
      if (subTab === "list") {
        renderList(host, { state, songs, events, paged, queryPage, offset: 0, peopleOptions, isAdmin, actor, activeBandRole: bandMemberRole, rerender: (selector) => render(args, selector) });
        if (focusSelector) host.querySelector(focusSelector)?.focus({ preventScroll: true });
      }
      else if (subTab === "confirm") renderConfirm(host, { state, songs, events, publications, bandMembers, rerender: () => (requestRender ? requestRender() : render({ contentEl, state, songs, publications, setlists, events, performances, perfVoids, drafts, rosterCache, setSaveAvailability })) });
      else if (subTab === "stats") renderStats(host, stats);
      else if (subTab === "events") renderEvents(host, { state, events, setlists, publications, bandMembers, rerender: () => (requestRender ? requestRender() : render({ contentEl, state, songs, publications, setlists, events, performances, perfVoids, drafts, rosterCache, setSaveAvailability })) });
    }).catch((err) => {
      if (host.isConnected) host.innerHTML = `<div class="shared-error">${esc(err instanceof Error ? err.message : String(err))}</div>`;
    });
  }

  function renderList(host, view) {
    const { state, songs, events, paged, queryPage, offset, peopleOptions, isAdmin, actor, activeBandRole, rerender } = view;
    const items = remotePage ? [...remotePage.items, ...extraRemoteItems] : paged.items;
    const pendingCount = paged.items.filter((i) => i.pending).length;
    const songChoices = songs.map((s) => `<option value="${esc(s.id)}" ${filters.songId === s.id ? "selected" : ""}>${esc(s.song?.title || s.id)}${s.deleted ? " (retirada)" : ""}</option>`).join("");
    const peopleHtml = [...peopleOptions.entries()].map(([pid, name]) => `<option value="${esc(pid)}">${esc(name)}</option>`).join("");

    host.innerHTML = `
      <form class="win-form-grid hist-filters" id="hist-filter-form">
        <label>Canción<select class="field" name="songId"><option value="">Todas</option>${songChoices}</select></label>
        <label>Cantante<select class="field" name="singerPersonId"><option value="">Todos</option>${peopleHtml}</select></label>
        <label>Participante<select class="field" name="participantPersonId"><option value="">Todos</option>${peopleHtml}</select></label>
        <label>Instrumento / parte<input class="field" name="instrumentPart" list="hist-parts-list" value="${esc(filters.instrumentPart)}" placeholder="Ej. Voz, Teclado" /></label>
        <label>Evento<select class="field" name="eventId"><option value="">Todos</option>${events.map((e) => `<option value="${esc(e.id)}" ${filters.eventId === e.id ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select></label>
        <label>Tipo de evento<select class="field" name="eventKind">
          <option value="">Todos</option>
          <option value="service" ${filters.eventKind === "service" ? "selected" : ""}>Culto</option>
          <option value="rehearsal" ${filters.eventKind === "rehearsal" ? "selected" : ""}>Ensayo</option>
          <option value="meeting" ${filters.eventKind === "meeting" ? "selected" : ""}>Reunión</option>
          <option value="other" ${filters.eventKind === "other" ? "selected" : ""}>Otro</option>
        </select></label>
        <label>Tono real o modulación<input class="field" name="key" value="${esc(filters.key)}" placeholder="Ej. G o __unknown__" /></label>
        <label>Estado<select class="field" name="status">
          <option value="all" ${filters.status === "all" ? "selected" : ""}>Vigentes y anulados</option>
          <option value="active-only" ${filters.status === "active-only" ? "selected" : ""}>Solo vigentes</option>
          <option value="voided-only" ${filters.status === "voided-only" ? "selected" : ""}>Solo anulados</option>
          <option value="pending-only" ${filters.status === "pending-only" ? "selected" : ""}>Solo pendientes offline</option>
        </select></label>
        <label>Desde<input class="field" type="date" name="fromLocalDate" value="${esc(filters.fromLocalDate)}" /></label>
        <label>Hasta<input class="field" type="date" name="toLocalDate" value="${esc(filters.toLocalDate)}" /></label>
        ${isAdmin ? `<label>Alcance<select class="field" name="scope">
          <option value="band" ${filters.scope === "band" ? "selected" : ""}>Banda activa</option>
          <option value="church" ${filters.scope === "church" ? "selected" : ""}>Toda la iglesia (admin)</option>
        </select></label>` : ""}
      </form>
      <datalist id="hist-parts-list">${INSTRUMENT_SUGGESTIONS.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist>
      <div class="win-actions-row">
        <button type="button" class="small-btn primary" id="hist-query-remote">Consultar servidor (paginado)</button>
        <button type="button" class="small-btn" id="hist-reset-filters">Limpiar filtros</button>
        <span class="shared-subtitle">${remotePage ? "Vista servidor paginada" : "Vista caché local + cola"} · ${items.length} registro(s)${pendingCount ? ` · ${pendingCount} pendiente(s) de confirmación del servidor` : ""}</span>
      </div>
      <div class="win-list-scroll hist-rows" id="hist-rows-list">
        ${items.length ? items.map((item, idx) => {
          const allowVoid = canVoidRecord(item, actor, activeBandRole);
          const badges = [
            `<span class="win-badge">${esc(eventKindLabel(item.eventKind))}</span>`,
            item.improvised ? `<span class="win-badge">Improvisada</span>` : `<span class="win-badge">Prevista${item.plannedKey ? ` (${esc(item.plannedKey)})` : ""}</span>`,
            item.pending ? `<span class="win-badge is-warn">Pendiente de confirmación del servidor</span>` : "",
            item.pendingVoid ? `<span class="win-badge is-warn">Anulación pendiente offline</span>` : "",
            item.voided ? `<span class="win-badge is-danger">Anulada: ${esc(item.voidReason || "Sin motivo")}</span>` : "",
            item.supersedesPerformanceId ? `<span class="win-badge">Corrección de ${esc(item.supersedesPerformanceId.slice(0, 8))}</span>` : "",
          ].filter(Boolean).join(" ");
          const singersTxt = (item.singers || []).map((s) => s.displayName).join(", ") || "Sin cantantes asignados";
          const partsTxt = (item.participants || []).map((p) => `${p.displayName} (${p.part})`).join(", ") || "—";
          return `<div class="win-list-row is-column">
            <div class="win-list-row-top">
              <div><strong>${esc(item.songTitle)}</strong> <small>r${item.revision} · ${esc(formatKeyLabel(item.performedKey, item.keyChanges))}</small></div>
              <div class="win-actions-row">${badges}</div>
            </div>
            <small>${esc(item.eventName)} · ${esc(item.performedAt)} (${esc(item.timezone)})${item.director ? ` · Dir: ${esc(item.director.displayName)}` : ""}</small>
            <small>Cantantes: ${esc(singersTxt)} · Participantes: ${esc(partsTxt)}</small>
            ${allowVoid && !item.pendingVoid ? `<div class="win-actions-row">
              <button type="button" class="small-btn danger" data-h-void="${idx}">Anular</button>
              <button type="button" class="small-btn" data-h-correct="${idx}">Anular y emitir corrección</button>
            </div>` : ""}
          </div>`;
        }).join("") : `<div class="win-empty">Sin interpretaciones confirmadas para los filtros actuales.</div>`}
      </div>
      ${remotePage?.nextCursor ? `<div class="win-actions-row"><button type="button" class="btn" id="hist-load-more">Ver más resultados</button></div>` : ""}
      ${!remotePage && paged.totalMatched > HISTORY_LOCAL_PAGE_SIZE ? `<div class="win-actions-row" aria-label="Paginación local" role="group">
        <button type="button" class="small-btn" id="hist-prev" ${offset === 0 ? "disabled data-unavailable" : ""}>Página anterior</button>
        <span tabindex="-1" id="hist-page" role="status">Registros ${offset + 1}–${offset + items.length} de ${paged.totalMatched}</span>
        <button type="button" class="small-btn" id="hist-next" ${paged.nextOffset == null ? "disabled data-unavailable" : ""}>Página siguiente</button>
      </div>` : ""}
    `;

    const form = host.querySelector("#hist-filter-form");
    form.singerPersonId.value = filters.singerPersonId;
    form.participantPersonId.value = filters.participantPersonId;
    form.onchange = (event) => {
      remotePage = null;
      extraRemoteItems = [];
      const field = event.target.name;
      filters[field] = event.target.value;
      rerender(`#hist-filter-form [name="${CSS.escape(field)}"]`);
    };

    host.querySelector("#hist-reset-filters").onclick = () => {
      remotePage = null;
      extraRemoteItems = [];
      filters = { scope: "band", songId: "", singerPersonId: "", participantPersonId: "", instrumentPart: "", eventId: "", eventKind: "", key: "", status: "all", fromLocalDate: "", toLocalDate: "" };
      rerender("#hist-reset-filters");
    };

    for (const [selector, target] of [["#hist-prev", offset - HISTORY_LOCAL_PAGE_SIZE], ["#hist-next", paged.nextOffset]]) {
      const link = host.querySelector(selector);
      if (!link || target == null || target < 0) continue;
      link.onclick = runSafe(async () => {
        const page = await queryPage(target);
        if (!link.isConnected) return;
        renderList(host, { ...view, paged: page, offset: target });
        (host.querySelector(selector + ":enabled") || host.querySelector("#hist-page"))?.focus();
      });
    }

    host.querySelector("#hist-query-remote").onclick = runSafe(async () => {
      const query = buildRemoteHistoryQuery(filters, state.active?.bandId || "", null, 25);
      const res = await send({ action: "historyRemote", query });
      if (!host.isConnected) return;
      remotePage = res;
      extraRemoteItems = [];
      setStatus(`Historial consultado en servidor: ${res.items.length} registro(s).`);
      renderList(host, view);
    });

    host.querySelector("#hist-load-more")?.addEventListener("click", runSafe(async () => {
      const query = buildRemoteHistoryQuery(filters, state.active?.bandId || "", remotePage.nextCursor, 25);
      const res = await send({ action: "historyRemote", query });
      if (!host.isConnected) return;
      extraRemoteItems.push(...res.items);
      remotePage = { ...remotePage, nextCursor: res.nextCursor };
      renderList(host, view);
    }));

    host.querySelectorAll("[data-h-void]").forEach((btn) => {
      const item = items[Number(btn.dataset.hVoid)];
      btn.onclick = runSafe(async () => {
        const reason = prompt(`Motivo para anular «${item.songTitle}» (se conservará el registro original):`);
        if (reason === null || !reason.trim()) return;
        await queueOp("performance.void", item.id, 1, { bandId: item.bandId || state.active.bandId, eventId: item.eventId, reason: reason.trim() });
      });
    });

    host.querySelectorAll("[data-h-correct]").forEach((btn) => {
      const item = items[Number(btn.dataset.hCorrect)];
      btn.onclick = runSafe(async () => {
        const reason = prompt(`Motivo de anulación para emitir corrección enlazada de «${item.songTitle}»:`);
        if (reason === null || !reason.trim()) return;
        await queueOp("performance.void", item.id, 1, { bandId: item.bandId || state.active.bandId, eventId: item.eventId, reason: reason.trim() });
        correctionSource = item;
        subTab = "confirm";
        host.closest(".win-card")?.parentElement?.querySelector('[data-hist-tab="confirm"]')?.click();
      });
    });
  }

  function renderConfirm(host, { state, songs, events, publications, bandMembers, rerender }) {
    const activeSongs = songs.filter((s) => !s.deleted && s.song);
    if (!events.length || !activeSongs.length) {
      host.innerHTML = `<div class="win-empty">Necesitas al menos un evento en la banda y canciones sincronizadas para confirmar interpretaciones.</div>`;
      return;
    }
    const defaultEventId = correctionSource?.eventId || events[0]?.id || "";
    const memberRows = bandMembers.map((m, idx) => `
      <div class="win-list-row" data-pm-row="${idx}">
        <label style="flex-direction:row;align-items:center;gap:6px;flex:1">
          <input type="checkbox" name="pm-include" value="${esc(m.userId)}" checked />
          <span>${esc(m.displayName)}</span>
        </label>
        <input class="field" style="max-width:130px" name="pm-part" list="hist-parts-list" value="${esc(m.userId === correctionSource?.participants?.[0]?.personId ? correctionSource.participants[0].part : "Voz")}" />
        <label style="flex-direction:row;align-items:center;gap:4px">
          <input type="checkbox" name="pm-sang" value="${esc(m.userId)}" />
          <small>Cantó</small>
        </label>
      </div>`).join("");

    host.innerHTML = `
      ${correctionSource ? `<div class="shared-status-banner">Emitiendo corrección enlazada de <strong>${esc(correctionSource.songTitle)}</strong> (${esc(correctionSource.id.slice(0, 8))}). Se encola detrás de la anulación. <button type="button" class="small-btn" id="hc-cancel-corr">Cancelar enlace</button></div>` : ""}
      <div class="shared-columns">
        <div class="win-card">
          <div class="win-card-head"><h4>${correctionSource ? "Registro corregido" : "Confirmación manual (individual / improvisada)"}</h4></div>
          <div class="win-form-stack">
            <label>Evento<select class="field" id="hc-event">${events.map((e) => `<option value="${esc(e.id)}" ${e.id === defaultEventId ? "selected" : ""}>${esc(e.name)} (${esc(eventKindLabel(e.kind))})</option>`).join("")}</select></label>
            <label>Canción oficial<select class="field" id="hc-song">${activeSongs.map((s) => `<option value="${esc(s.id)}" ${s.id === correctionSource?.songId ? "selected" : ""}>${esc(s.song.title)}</option>`).join("")}</select></label>
            <div class="win-form-grid">
              <label>Tono real (vacío = desconocido)<input class="field" id="hc-key" value="${esc(correctionSource?.performedKey || "")}" placeholder="Ej. G o vacío" /></label>
              <label>Modulaciones (coma)<input class="field" id="hc-mods" value="${esc((correctionSource?.keyChanges || []).join(", "))}" placeholder="Ej. A, Bb" /></label>
            </div>
            <div class="win-form-grid">
              <label>Fecha y hora real<input class="field" id="hc-at" type="datetime-local" value="${esc(toLocalDatetimeInputValue(correctionSource?.performedAt))}" /></label>
              <label>Director musical (opcional)<select class="field" id="hc-dir"><option value="">Sin director especificado</option>${bandMembers.map((m) => `<option value="${esc(m.userId)}">${esc(m.displayName)}</option>`).join("")}</select></label>
            </div>
            <div><strong style="font-size:12px">Participantes y cantantes explícitos</strong>${memberRows}</div>
            <datalist id="hist-parts-list">${INSTRUMENT_SUGGESTIONS.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist>
            <button type="button" class="btn primary" id="hc-submit">${correctionSource ? "Confirmar corrección enlazada" : "Confirmar interpretación real"}</button>
          </div>
        </div>
        <div class="win-card">
          <div class="win-card-head"><h4>Confirmación guiada desde repertorio</h4></div>
          <p class="subheading">Las apariciones aparecen desmarcadas por defecto; no se deducen de la proyección.</p>
          <div id="hc-guided-list"></div>
        </div>
      </div>
    `;

    host.querySelector("#hc-cancel-corr")?.addEventListener("click", () => { correctionSource = null; rerender(); });

    const collectPeople = () => {
      const participants = [];
      const singerIds = [];
      host.querySelectorAll("[data-pm-row]").forEach((row) => {
        const inc = row.querySelector('[name="pm-include"]');
        const part = row.querySelector('[name="pm-part"]')?.value.trim() || "Voz";
        const sang = row.querySelector('[name="pm-sang"]')?.checked;
        if (inc?.checked) {
          participants.push({ userId: inc.value, part });
          if (sang) singerIds.push(inc.value);
        }
      });
      return { participants, singerIds };
    };

    const drawGuided = () => {
      const ev = events.find((e) => e.id === host.querySelector("#hc-event").value);
      const pub = findLinkedPublicationForEvent(ev, publications);
      const guidedEl = host.querySelector("#hc-guided-list");
      if (!pub || !pub.entries?.length) {
        guidedEl.innerHTML = `<p class="shared-subtitle">El evento seleccionado no tiene un repertorio publicado vinculado.</p>`;
        return;
      }
      guidedEl.innerHTML = `<p class="shared-subtitle">${esc(pub.name)} · r${pub.revision}</p>` +
        pub.entries.map((e, i) => `
          <div class="win-list-row" data-gd-row="${i}">
            <label style="flex-direction:row;align-items:center;gap:6px;flex:1">
              <input type="checkbox" name="gd-check" />
              <span>${i + 1}. ${esc(e.song?.title || e.songId)}</span>
            </label>
            <input class="field" style="max-width:95px" name="gd-key" value="${esc(e.targetKey || e.song?.key || "")}" placeholder="Tono" />
          </div>`).join("") +
        `<div class="win-actions-row"><button type="button" class="btn primary" id="hc-guided-submit">Confirmar marcadas</button></div>`;

      guidedEl.querySelector("#hc-guided-submit").onclick = runSafe(async () => {
        const { participants, singerIds } = collectPeople();
        if (!participants.length) throw new Error("Selecciona al menos un participante.");
        const rows = [...guidedEl.querySelectorAll("[data-gd-row]")];
        const selected = rows.map((r, i) => ({ checked: r.querySelector('[name="gd-check"]').checked, key: r.querySelector('[name="gd-key"]').value.trim(), entry: pub.entries[i] })).filter((x) => x.checked);
        if (!selected.length) throw new Error("Marca manualmente las apariciones que realmente se interpretaron.");
        const dirVal = host.querySelector("#hc-dir").value || null;
        const when = new Date(host.querySelector("#hc-at").value).toISOString();
        for (const item of selected) {
          await queueOp("performance.confirm", crypto.randomUUID(), 0, {
            bandId: state.active.bandId,
            eventId: ev.id,
            songId: item.entry.songId,
            revision: Number(item.entry.revision || 1),
            setlistId: pub.setlistId,
            setlistRevision: Number(pub.revision),
            setlistEntryId: item.entry.id,
            improvised: false,
            plannedKey: item.entry.targetKey || item.entry.song?.key || null,
            performedKey: item.key || null,
            keyChanges: [],
            performedAt: when,
            participants,
            singerIds,
            ...(dirVal ? { directorUserId: dirVal } : {}),
          });
        }
      });
    };

    host.querySelector("#hc-event").onchange = drawGuided;
    drawGuided();

    host.querySelector("#hc-submit").onclick = runSafe(async () => {
      const { participants, singerIds } = collectPeople();
      if (!participants.length) throw new Error("Selecciona al menos un participante.");
      const songObj = activeSongs.find((s) => s.id === host.querySelector("#hc-song").value);
      const dirVal = host.querySelector("#hc-dir").value || null;
      const keyVal = host.querySelector("#hc-key").value.trim() || null;
      const keyChanges = parseKeyChangesInput(host.querySelector("#hc-mods").value);
      const when = new Date(host.querySelector("#hc-at").value).toISOString();
      const doc = {
        bandId: state.active.bandId,
        eventId: host.querySelector("#hc-event").value,
        songId: songObj.id,
        revision: Number(songObj.revision || 1),
        improvised: correctionSource ? Boolean(correctionSource.improvised) : true,
        performedKey: keyVal,
        keyChanges,
        performedAt: when,
        participants,
        singerIds,
        ...(dirVal ? { directorUserId: dirVal } : {}),
        ...(correctionSource ? { supersedesPerformanceId: correctionSource.id } : {}),
      };
      await queueOp("performance.confirm", crypto.randomUUID(), 0, doc);
      correctionSource = null;
      subTab = "list";
      rerender();
    });
  }

  function renderStats(host, stats) {
    host.innerHTML = `
      <div class="win-form-grid">
        <div class="win-card"><strong>${stats.totalConfirmed}</strong><small class="shared-subtitle">Interpretaciones confirmadas (${esc(stats.historyStatus)})</small></div>
        <div class="win-card"><strong>${stats.distinctEvents}</strong><small class="shared-subtitle">Eventos con historial confirmado</small></div>
        <div class="win-card"><strong>${stats.distinctSongsPerformed} / ${stats.activeCatalogSongs}</strong><small class="shared-subtitle">Canciones usadas del catálogo activo</small></div>
        <div class="win-card"><strong>${stats.totalVoided} / ${stats.totalPending}</strong><small class="shared-subtitle">Anuladas / Pendientes offline (excluidas)</small></div>
      </div>
      <div class="shared-columns" style="margin-top:12px">
        <div class="win-card">
          <div class="win-card-head"><h4>Uso de canciones</h4></div>
          <div class="win-list-scroll">
            ${stats.songUsage.map((u) => `<div class="win-list-row"><div><strong>${esc(u.songTitle)}</strong><small>${u.neverPerformed ? "Nunca interpretada" : `Última: ${esc(u.lastLocalDate || "—")} (${u.daysSinceLast ?? "?"} d)`}</small></div><span class="win-badge">${u.confirmedCount}</span></div>`).join("") || '<p class="shared-subtitle">Sin canciones activas en catálogo.</p>'}
          </div>
        </div>
        <div class="win-card">
          <div class="win-card-head"><h4>Tonos reales por cantante y partes</h4></div>
          <div class="win-list-scroll">
            ${stats.singerKeyHistories.map((sk) => `<div class="win-list-row"><div><strong>${esc(sk.singerName)} · ${esc(sk.songTitle)}</strong><small>${sk.modalKey ? `Moda: ${esc(sk.modalKey)}` : "Sin tono conocido"}${sk.keyTie ? " (empate)" : ""} · Desconocidos: ${sk.unknownCount}</small></div><span class="win-badge">${sk.totalPerformances}</span></div>`).join("") || '<p class="shared-subtitle">Sin cantantes registrados.</p>'}
            ${stats.instrumentParticipation.map((ip) => `<div class="win-list-row"><div><strong>${esc(ip.displayPart)}</strong><small>${esc(ip.musicianNames.join(", "))}</small></div><span class="win-badge">${ip.performanceCount} act.</span></div>`).join("")}
          </div>
        </div>
        <div class="win-card">
          <div class="win-card-head"><h4>Calendario (fecha local DST) y periodos</h4></div>
          <div class="win-list-scroll">
            ${stats.monthlyComparisons.map((m) => `<div class="win-list-row"><div><strong>Mes ${esc(m.period)}</strong><small>${m.eventCount} evento(s) · Δ ${m.deltaCount >= 0 ? "+" : ""}${m.deltaCount} vs anterior</small></div><span class="win-badge">${m.confirmedCount}</span></div>`).join("") || '<p class="shared-subtitle">Sin periodos mensuales.</p>'}
            ${stats.calendarDays.map((d) => `<div class="win-list-row"><div><strong>${esc(d.date)}</strong><small>${d.eventCount} evento(s)</small></div><span class="win-badge">${d.confirmedCount}</span></div>`).join("")}
          </div>
        </div>
        <div class="win-card">
          <div class="win-card-head"><h4>Previsto vs. Real por evento</h4></div>
          <div class="win-list-scroll">
            ${stats.plannedVsActual.map((pva) => `<div class="win-list-row is-column">
              <div><strong>${esc(pva.eventName)}</strong> <small>(${esc(pva.setlistId.slice(0, 8))})</small></div>
              <small>Confirmadas previstas: ${pva.matchedPlannedCount}/${pva.plannedCount} · Omitidas: ${pva.omittedEntries.length} · Improvisadas: ${pva.improvisedCount}</small>
              ${pva.keyDifferences.length ? `<small>Cambios de tono: ${pva.keyDifferences.map((k) => `${k.songTitle}: ${k.plannedKey || "?"} -> ${k.performedKey || "?"}`).join("; ")}</small>` : ""}
            </div>`).join("") || '<p class="shared-subtitle">Sin eventos con repertorio publicado vinculado.</p>'}
          </div>
        </div>
      </div>
    `;
  }

  function renderEvents(host, { state, events, setlists, bandMembers, rerender }) {
    host.innerHTML = `<div class="shared-columns">
      <div class="win-card">
        <div class="win-card-head"><h4>Nuevo evento musical</h4></div>
        <div class="win-form-stack">
          <label>Nombre del evento<input class="field" id="hev-name" placeholder="Culto dominical / Reunión de oración" /></label>
          <div class="win-form-grid">
            <label>Tipo<select class="field" id="hev-kind">
              <option value="service">Culto / Servicio</option>
              <option value="rehearsal">Ensayo</option>
              <option value="meeting">Reunión</option>
              <option value="other">Otro</option>
            </select></label>
            <label>Zona horaria IANA<input class="field" id="hev-tz" value="${esc(Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Madrid")}" /></label>
          </div>
          <div class="win-form-grid">
            <label>Inicio<input class="field" id="hev-at" type="datetime-local" value="${esc(toLocalDatetimeInputValue())}" /></label>
            <label>Director musical (opcional)<select class="field" id="hev-dir"><option value="">Sin asignar</option>${bandMembers.map((m) => `<option value="${esc(m.userId)}">${esc(m.displayName)}</option>`).join("")}</select></label>
          </div>
          <label>Repertorio vinculado (opcional)<select class="field" id="hev-setlist"><option value="">Ninguno</option>${setlists.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select></label>
          <button type="button" class="btn primary" id="hev-submit">Crear evento</button>
        </div>
      </div>
      <div class="win-card">
        <div class="win-card-head"><h4>Eventos registrados (${events.length})</h4></div>
        <div class="win-list-scroll">
          ${events.map((ev) => `<div class="win-list-row"><div><strong>${esc(ev.name)}</strong><small>${esc(eventKindLabel(ev.kind))} · ${esc(ev.startsAt)} · ${esc(ev.timezone)}${ev.director ? ` · Dir: ${esc(ev.director.displayName)}` : ""}</small></div></div>`).join("") || '<p class="shared-subtitle">Sin eventos en esta banda.</p>'}
        </div>
      </div>
    </div>`;

    host.querySelector("#hev-submit").onclick = runSafe(async () => {
      const evName = host.querySelector("#hev-name").value.trim();
      if (!evName) throw new Error("Indica un nombre para el evento.");
      const dirVal = host.querySelector("#hev-dir").value || null;
      const slVal = host.querySelector("#hev-setlist").value || null;
      const participants = [{ userId: bandMembers[0]?.userId || state.active.id, part: "Voz" }];
      await queueOp("event.write", crypto.randomUUID(), 0, {
        bandId: state.active.bandId,
        name: evName,
        kind: host.querySelector("#hev-kind").value,
        startsAt: new Date(host.querySelector("#hev-at").value).toISOString(),
        timezone: host.querySelector("#hev-tz").value.trim() || "Europe/Madrid",
        participants,
        ...(dirVal ? { directorUserId: dirVal } : {}),
        ...(slVal ? { setlistId: slVal } : {}),
      });
      rerender();
    });
  }

  return { render };
}
