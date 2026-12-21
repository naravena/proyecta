// Desktop-only integrated Fluent 2 workspace for S7.5 backups, selective restore, and recovery.
const esc = (v = "") =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));

const KIND_LABELS = {
  manual: "Manual",
  "auto-daily": "Automática diaria",
  "pre-migration": "Pre-migración",
};

const PLATFORM_LABELS = {
  "desktop-windows": "Desktop Windows",
  "ensayo-android": "Ensayo Android",
  "ensayo-pwa": "Ensayo PWA",
};

const FAILURE_LABELS = {
  corrupt: "Archivo dañado o ilegible",
  "incompatible-version": "Versión más reciente",
  locked: "Base bloqueada por otro proceso",
  "permission-denied": "Permisos insuficientes",
  "no-space": "Sin espacio suficiente",
  "io-error": "Error de acceso al almacenamiento",
};

function formatBytes(n) {
  const value = Number(n || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function renderManifestCard(manifest) {
  if (!manifest) return "";
  const c = manifest.contents || {};
  return `<div class="backup-manifest-card" data-testid="backup-manifest-card">
    <div class="backup-badges">
      <span class="state-badge">${esc(KIND_LABELS[manifest.kind] || manifest.kind)}</span>
      <span class="state-badge">${esc(PLATFORM_LABELS[manifest.sourcePlatform] || manifest.sourcePlatform)}</span>
      <span class="state-badge">Formato v${esc(manifest.formatVersion)} · App ${esc(manifest.appVersion)}</span>
      <span class="state-badge">${manifest.encrypted ? "Cifrada con contraseña" : "Sin cifrado"}</span>
    </div>
    <p class="subheading">Creada: ${esc(manifest.createdAtIso)} · Huella SHA-256: <code>${esc(String(manifest.payloadSha256 || "").slice(0, 16))}…</code></p>
    <p><strong>Contenido:</strong> ${c.songs || 0} canciones · ${c.setlists || 0} repertorios · ${c.personalVariants || 0} variantes propias · ${c.singerKeys || 0} tonos · Servicio: ${c.hasService ? "Sí" : "No"} · Medios embebidos: ${c.mediaEmbedded || 0} · Solo referencia: ${c.mediaReferencedOnly || 0} · Preferencias: ${c.preferencesIncluded ? "Sí" : "No"}</p>
    ${(manifest.platformWarnings || []).length ? `<p class="warn-banner">${manifest.platformWarnings.map(esc).join(" · ")}</p>` : ""}
  </div>`;
}

function renderConflictRow(conflict, resolutions) {
  const current = resolutions[conflict.key] || "";
  return `<div class="conflict-row" data-conflict-key="${esc(conflict.key)}">
    <div>
      <strong>${esc(conflict.title)}</strong> <span class="state-badge">${esc(conflict.kind)}</span>
      <div class="subheading">Local: ${esc(conflict.localSummary)} · Copia: ${esc(conflict.backupSummary)}</div>
    </div>
    <select class="field" data-conflict-select="${esc(conflict.key)}" aria-label="Decisión para ${esc(conflict.title)}">
      <option value="" ${!current ? "selected" : ""}>Elegir decisión…</option>
      <option value="keep-local" ${current === "keep-local" ? "selected" : ""}>Mantener actual</option>
      <option value="replace-with-backup" ${current === "replace-with-backup" ? "selected" : ""}>Reemplazar con la copia</option>
      <option value="keep-both-new-uuid" ${current === "keep-both-new-uuid" ? "selected" : ""}>Conservar ambas (nuevo UUID)</option>
    </select>
  </div>`;
}

export function renderStorageRecoveryScreen({
  root,
  diagnostic,
  invoke,
  onRecovered,
  applyRestoredPreferences,
  notify,
}) {
  const state = {
    diagnostic,
    selectedPath: diagnostic?.availableBackups?.[0]?.path || "",
    password: "",
    busy: false,
    error: "",
  };

  const draw = () => {
    const d = state.diagnostic || {};
    const backups = d.availableBackups || [];
    root.innerHTML = `<main class="recovery-screen" data-testid="desktop-recovery-screen">
      <section class="backup-card recovery-card">
        <div class="backup-badges">
          <span class="state-badge danger-badge">${esc(FAILURE_LABELS[d.kind] || d.kind || "Error")}</span>
          <span class="state-badge">Original preservado intacto</span>
        </div>
        <h1>${esc(d.title || "No se pudo abrir la biblioteca local")}</h1>
        <p>${esc(d.message || "")}</p>
        <p class="subheading">Archivo afectado: <code>${esc(d.originalPath || "")}</code></p>
        <div class="warn-banner" role="note">${esc(d.limitsNotice || "")}</div>
        ${state.error ? `<p class="danger-banner" role="alert">${esc(state.error)}</p>` : ""}

        <div class="win-actions-row">
          <button type="button" class="btn primary" data-rec="retry" ${state.busy ? "disabled" : ""}>Reintentar apertura</button>
          ${d.canRestoreOrStartFresh ? `<button type="button" class="btn" data-rec="fresh" ${state.busy ? "disabled" : ""}>Iniciar espacio local separado</button>` : ""}
        </div>

        ${d.canRestoreOrStartFresh ? `<hr class="backup-sep" />
        <h2>Restaurar desde una copia verificada</h2>
        ${backups.length ? `<div class="backup-list">${backups.map((b) => `<label class="backup-pick-row">
          <input type="radio" name="rec-backup-choice" value="${esc(b.path)}" ${state.selectedPath === b.path ? "checked" : ""} />
          <span><strong>${esc(b.fileName)}</strong> · ${esc(KIND_LABELS[b.manifest?.kind] || b.manifest?.kind)} · ${esc(b.manifest?.createdAtIso)} (${b.manifest?.contents?.songs || 0} canciones)</span>
        </label>`).join("")}</div>` : `<p class="subheading">No se detectaron copias automáticas locales en esta carpeta.</p>`}
        <div class="form-grid" style="margin-top:10px">
          <div class="form-row">
            <label for="rec-file-path">Ruta del archivo <code>.proyectabackup</code></label>
            <div class="win-actions-row"><input id="rec-file-path" class="field" value="${esc(state.selectedPath)}" placeholder="Selecciona un archivo .proyectabackup" /><button type="button" class="btn" data-rec="pick">Examinar…</button></div>
          </div>
          <div class="form-row">
            <label for="rec-password">Contraseña (solo si la copia está cifrada)</label>
            <input id="rec-password" class="field" type="password" value="${esc(state.password)}" placeholder="Opcional" />
          </div>
        </div>
        <div class="win-actions-row">
          <button type="button" class="btn primary" data-rec="restore" ${state.busy || !state.selectedPath ? "disabled" : ""}>Verificar, guardar original en cuarentena y restaurar</button>
        </div>` : ""}
      </section>
    </main>`;

    root.querySelectorAll('input[name="rec-backup-choice"]').forEach((el) => {
      el.addEventListener("change", () => {
        state.selectedPath = el.value;
        const pathInput = root.querySelector("#rec-file-path");
        if (pathInput) pathInput.value = state.selectedPath;
        const btn = root.querySelector('[data-rec="restore"]');
        if (btn) btn.disabled = !state.selectedPath || state.busy;
      });
    });
    root.querySelector("#rec-file-path")?.addEventListener("input", (e) => {
      state.selectedPath = e.target.value;
    });
    root.querySelector("#rec-password")?.addEventListener("input", (e) => {
      state.password = e.target.value;
    });
    root.querySelectorAll("[data-rec]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = btn.dataset.rec;
        state.error = "";
        let finished = false;
        try {
          if (action === "pick") {
            const picked = await invoke("backup_pick_open_path");
            if (picked) {
              state.selectedPath = picked;
              draw();
            }
            return;
          }
          state.busy = true;
          draw();
          if (action === "retry") {
            const res = await invoke("backup_retry_open");
            if (res.recovered) {
              finished = true;
              notify?.("Almacenamiento abierto correctamente");
              await onRecovered(res);
              return;
            }
            state.diagnostic = res.diagnostic || state.diagnostic;
          } else if (action === "fresh") {
            const res = await invoke("backup_recover_fresh");
            finished = true;
            notify?.(`Espacio local nuevo creado; original conservado en ${res.quarantinedTo || "cuarentena"}`);
            await onRecovered(res);
            return;
          } else if (action === "restore") {
            const res = await invoke("backup_recover_from_file", {
              args: {
                path: state.selectedPath,
                password: state.password || null,
                request: { batchResolution: "replace-with-backup" },
                relocatedMedia: {},
              },
            });
            finished = true;
            if (res.restoredPreferences?.desktopUi) applyRestoredPreferences?.(res.restoredPreferences.desktopUi);
            notify?.(`Copia restaurada; original conservado en ${res.quarantinedTo || "cuarentena"}`);
            await onRecovered(res);
            return;
          }
        } catch (err) {
          state.error = typeof err === "string" ? err : err?.message || String(err);
        } finally {
          state.busy = false;
          if (!finished) draw();
        }
      });
    });
  };

  draw();
}

export function mountBackupWorkspace(
  host,
  { invoke, listen, onClose, onStateChange, getUiPreferences, applyRestoredPreferences, notify },
) {
  let disposed = false;
  let unlistenProgress = null;

  const model = {
    tab: "create",
    creating: false,
    progress: null,
    createResult: null,
    createError: "",
    createOpts: {
      includeService: true,
      includeMedia: true,
      mediaMaxBytes: 25 * 1024 * 1024,
      includePreferences: true,
      password: "",
    },
    localBackups: [],
    selectedPath: "",
    restorePassword: "",
    manifest: null,
    preview: null,
    categories: {
      songs: true,
      setlists: true,
      personalVariants: true,
      detachedVariants: true,
      singerKeys: true,
      service: true,
      media: true,
      preferences: true,
    },
    resolutions: {},
    batchResolution: "",
    relocatedMedia: {},
    restoreResult: null,
    restoreError: "",
    detached: [],
    detachedNotice: "",
  };

  const loadSideData = async () => {
    try {
      const [locals, detached] = await Promise.all([
        invoke("backup_list_local"),
        invoke("backup_list_detached"),
      ]);
      if (disposed) return;
      model.localBackups = locals || [];
      model.detached = detached || [];
      render();
    } catch { /* ignore when storage not ready */ }
  };

  if (listen) {
    Promise.resolve(
      listen("backup-progress", (ev) => {
        if (disposed) return;
        model.progress = ev.payload;
        render();
      }),
    ).then((fn) => {
      if (disposed) fn?.();
      else unlistenProgress = fn;
    }).catch(() => {});
  }

  const render = () => {
    if (disposed) return;
    const p = model.preview;
    const conflicts = [
      ...(p?.songsConflicts || []),
      ...(p?.setlistsConflicts || []),
      ...(p?.variantsConflicts || []),
      ...(p?.singerKeysConflicts || []),
    ];
    if (p?.serviceStatus === "conflict") {
      conflicts.push({
        key: "service",
        kind: "service",
        id: "00000000-0000-0000-0000-000000000000",
        title: "Servicio local activo",
        localSummary: "Servicio actual en Desktop",
        backupSummary: "Servicio guardado en la copia",
      });
    }

    host.innerHTML = `<div class="backup-workspace" data-testid="desktop-backup-workspace">
      <div class="heading-row">
        <div>
          <h1>Copias de seguridad locales</h1>
          <div class="subheading">Respaldo portátil offline de biblioteca, repertorios, variantes propias, servicio y preferencias. Nunca incluye sesiones ni caché de iglesia.</div>
        </div>
        <button type="button" class="btn" data-bk="close">Volver</button>
      </div>

      <div class="backup-tabs" role="tablist">
        <button type="button" class="btn ${model.tab === "create" ? "primary" : ""}" data-bk-tab="create">Crear copia</button>
        <button type="button" class="btn ${model.tab === "restore" ? "primary" : ""}" data-bk-tab="restore">Restaurar (${model.localBackups.length} locales)</button>
        <button type="button" class="btn ${model.tab === "detached" ? "primary" : ""}" data-bk-tab="detached">Variantes desvinculadas (${model.detached.length})</button>
      </div>

      ${model.tab === "create" ? `<section class="backup-card" data-testid="backup-create-panel">
        <h2>Crear nueva copia <code>.proyectabackup</code></h2>
        <div class="backup-checks">
          <label><input type="checkbox" data-bk-opt="includeService" ${model.createOpts.includeService ? "checked" : ""} /> Incluir servicio actual y tema de proyección</label>
          <label><input type="checkbox" data-bk-opt="includeMedia" ${model.createOpts.includeMedia ? "checked" : ""} /> Embeber imágenes y medios recuperables (los que superen el límite guardan huella SHA-256 para relocalizar)</label>
          <label><input type="checkbox" data-bk-opt="includePreferences" ${model.createOpts.includePreferences ? "checked" : ""} /> Incluir preferencias visuales y perfiles de pantalla (excluye monitores hardware EDID)</label>
        </div>
        <div class="form-grid" style="margin-top:10px">
          <div class="form-row">
            <label for="bk-media-limit">Umbral de multimedia embebida</label>
            <select id="bk-media-limit" class="field" ${!model.createOpts.includeMedia ? "disabled" : ""}>
              <option value="${25 * 1024 * 1024}" ${model.createOpts.mediaMaxBytes === 25 * 1024 * 1024 ? "selected" : ""}>Estándar portable (hasta 25 MB por archivo)</option>
              <option value="${250 * 1024 * 1024}" ${model.createOpts.mediaMaxBytes === 250 * 1024 * 1024 ? "selected" : ""}>Desktop extendido (hasta 250 MB por archivo)</option>
            </select>
          </div>
          <div class="form-row">
            <label for="bk-create-password">Contraseña opcional (mínimo 8 caracteres)</label>
            <input id="bk-create-password" class="field" type="password" value="${esc(model.createOpts.password)}" placeholder="Dejar vacío para copia sin contraseña" />
            <small class="subheading">Si cifras la copia, guárdala bien: no existe recuperación sin la contraseña.</small>
          </div>
        </div>
        ${model.progress ? `<div class="backup-progress-row" role="status"><progress max="${model.progress.total || 4}" value="${model.progress.current || 0}"></progress><span>${esc(model.progress.detail || model.progress.stage)}</span></div>` : ""}
        ${model.createError ? `<p class="danger-banner" role="alert">${esc(model.createError)}</p>` : ""}
        <div class="win-actions-row">
          <button type="button" class="btn primary" data-bk="create" ${model.creating ? "disabled" : ""}>Guardar copia de seguridad…</button>
          ${model.creating ? `<button type="button" class="btn" data-bk="cancel">Cancelar</button>` : ""}
        </div>
        ${model.createResult ? `<div class="ok-banner" data-testid="backup-create-result">
          <strong>Copia creada correctamente</strong> en <code>${esc(model.createResult.path)}</code> (${formatBytes(model.createResult.bytesWritten)}).
          ${renderManifestCard(model.createResult.manifest)}
        </div>` : ""}
      </section>` : ""}

      ${model.tab === "restore" ? `<section class="backup-card" data-testid="backup-restore-panel">
        <h2>Seleccionar copia para inspeccionar y restaurar</h2>
        <div class="win-actions-row">
          <button type="button" class="btn" data-bk="pick-open">Elegir archivo .proyectabackup…</button>
          <span class="subheading">${model.selectedPath ? esc(model.selectedPath) : "Ningún archivo seleccionado"}</span>
        </div>
        ${model.localBackups.length ? `<details style="margin-top:8px"><summary>Copias automáticas locales y pre-migración (${model.localBackups.length})</summary>
          <div class="backup-list">${model.localBackups.map((b) => `<div class="backup-pick-row">
            <span><strong>${esc(b.fileName)}</strong> · ${esc(KIND_LABELS[b.manifest.kind] || b.manifest.kind)} · ${esc(b.manifest.createdAtIso)} (${b.manifest.contents.songs} canciones)</span>
            <button type="button" class="small-btn" data-bk-local="${esc(b.path)}">Seleccionar</button>
          </div>`).join("")}</div>
        </details>` : ""}

        ${renderManifestCard(model.manifest)}

        <div class="form-grid" style="margin-top:10px">
          <div class="form-row">
            <label for="bk-restore-password">Contraseña de la copia ${model.manifest?.encrypted ? "(requerida)" : "(si está cifrada)"}</label>
            <input id="bk-restore-password" class="field" type="password" value="${esc(model.restorePassword)}" placeholder="Introduce contraseña" />
          </div>
          <div class="form-row" style="align-self:end">
            <button type="button" class="btn primary" data-bk="preview" ${!model.selectedPath ? "disabled" : ""}>Previsualizar restauración</button>
          </div>
        </div>
        ${model.restoreError ? `<p class="danger-banner" role="alert">${esc(model.restoreError)}</p>` : ""}

        ${p ? `<div class="backup-preview-box" data-testid="backup-preview-box">
          <h3>Previsualización (antes de modificar nada)</h3>
          <div class="backup-badges">
            <span class="state-badge ok-badge">Nuevas: ${p.songsNew} canc. · ${p.setlistsNew} rep. · ${p.variantsMatchedNew} var.</span>
            <span class="state-badge">Idénticas (se omiten): ${p.songsIdentical + p.setlistsIdentical + p.variantsIdentical + p.singerKeysIdentical}</span>
            <span class="state-badge ${conflicts.length ? "danger-badge" : ""}">Conflictos: ${conflicts.length}</span>
            ${p.variantsDetachedNew ? `<span class="state-badge warn-badge">Variantes sin base → desvinculadas: ${p.variantsDetachedNew}</span>` : ""}
          </div>
          ${(p.missingDependencies || []).length ? `<div class="warn-banner">${p.missingDependencies.map(esc).join("<br />")}</div>` : ""}
          ${(p.warnings || []).length ? `<div class="warn-banner">${p.warnings.map(esc).join("<br />")}</div>` : ""}

          <div class="backup-checks" style="margin-top:8px">
            <label><input type="checkbox" data-bk-cat="songs" ${model.categories.songs ? "checked" : ""} /> Canciones</label>
            <label><input type="checkbox" data-bk-cat="setlists" ${model.categories.setlists ? "checked" : ""} /> Repertorios</label>
            <label><input type="checkbox" data-bk-cat="personalVariants" ${model.categories.personalVariants ? "checked" : ""} /> Variantes propias</label>
            <label><input type="checkbox" data-bk-cat="service" ${model.categories.service ? "checked" : ""} /> Servicio local</label>
            <label><input type="checkbox" data-bk-cat="media" ${model.categories.media ? "checked" : ""} /> Recursos multimedia</label>
            <label><input type="checkbox" data-bk-cat="preferences" ${model.categories.preferences ? "checked" : ""} /> Preferencias visuales y pantallas</label>
          </div>

          ${(p.media || []).length ? `<div class="backup-media-list">
            <h4>Recursos multimedia en la copia</h4>
            ${p.media.map((m) => `<div class="backup-pick-row">
              <span>${esc(m.name)} (${formatBytes(m.sizeBytes)}) · Estado: <strong>${esc(model.relocatedMedia[m.id] ? `Relocalizado (${model.relocatedMedia[m.id]})` : m.status)}</strong></span>
              ${m.status === "missing-relocatable" ? `<button type="button" class="small-btn" data-bk-relocate="${esc(m.id)}">Relocalizar…</button>` : ""}
            </div>`).join("")}
          </div>` : ""}

          ${conflicts.length ? `<div class="backup-conflicts">
            <div class="heading-row">
              <h4>Conflictos que requieren decisión</h4>
              <div class="win-actions-row">
                <select class="field" id="bk-batch-conflict" aria-label="Aplicar a todos los conflictos">
                  <option value="" ${!model.batchResolution ? "selected" : ""}>Acción en lote…</option>
                  <option value="keep-local" ${model.batchResolution === "keep-local" ? "selected" : ""}>Mantener actuales</option>
                  <option value="replace-with-backup" ${model.batchResolution === "replace-with-backup" ? "selected" : ""}>Reemplazar con copia</option>
                  <option value="keep-both-new-uuid" ${model.batchResolution === "keep-both-new-uuid" ? "selected" : ""}>Conservar ambas (nuevo UUID)</option>
                </select>
              </div>
            </div>
            ${conflicts.map((c) => renderConflictRow(c, model.resolutions)).join("")}
          </div>` : ""}

          <div class="win-actions-row" style="margin-top:12px">
            <button type="button" class="btn primary" data-bk="apply-restore">Confirmar y restaurar selección</button>
          </div>
        </div>` : ""}

        ${model.restoreResult ? `<div class="ok-banner" data-testid="backup-restore-result">
          <strong>Restauración completada sin modificar caché ni colas compartidas.</strong>
          Añadidas: ${model.restoreResult.outcome.songsAdded} canciones, ${model.restoreResult.outcome.setlistsAdded} repertorios, ${model.restoreResult.outcome.variantsAdded} variantes, ${model.restoreResult.outcome.detachedAdded} desvinculadas ·
          Reemplazadas: ${model.restoreResult.outcome.songsReplaced + model.restoreResult.outcome.setlistsReplaced} ·
          Duplicadas con nuevo UUID: ${model.restoreResult.outcome.songsDuplicated + model.restoreResult.outcome.setlistsDuplicated} ·
          Omitidas por idénticas: ${model.restoreResult.outcome.skippedIdentical}.
        </div>` : ""}
      </section>` : ""}

      ${model.tab === "detached" ? `<section class="backup-card" data-testid="backup-detached-panel">
        <div class="heading-row">
          <div><h2>Variantes personales desvinculadas</h2><p class="subheading">Variantes cuya canción original de iglesia no está en local. Se re-enlazan automáticamente al volver a sincronizar o puedes independizarlas.</p></div>
          <button type="button" class="btn" data-bk="relink">Re-enlazar con cancionero</button>
        </div>
        ${model.detachedNotice ? `<p class="ok-banner" role="status">${esc(model.detachedNotice)}</p>` : ""}
        ${model.detached.length ? model.detached.map((d) => `<div class="backup-pick-row">
          <div><strong>${esc(d.songTitle || "Sin título")}</strong> · Tono ${esc(d.singerKey || d.songKey || "—")} · Canción base <code>${esc(d.songId)}</code></div>
          <button type="button" class="small-btn primary" data-bk-promote="${esc(d.id)}">Crear canción propia independiente</button>
        </div>`).join("") : `<p class="subheading">No hay variantes desvinculadas pendientes.</p>`}
      </section>` : ""}
    </div>`;

    host.querySelector('[data-bk="close"]')?.addEventListener("click", () => onClose?.());
    host.querySelectorAll("[data-bk-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        model.tab = btn.dataset.bkTab;
        render();
        if (model.tab !== "create") void loadSideData();
      });
    });

    host.querySelectorAll("[data-bk-opt]").forEach((el) => {
      el.addEventListener("change", () => {
        model.createOpts[el.dataset.bkOpt] = el.checked;
        render();
      });
    });
    host.querySelector("#bk-media-limit")?.addEventListener("change", (e) => {
      model.createOpts.mediaMaxBytes = Number(e.target.value);
    });
    host.querySelector("#bk-create-password")?.addEventListener("input", (e) => {
      model.createOpts.password = e.target.value;
    });
    host.querySelector("#bk-restore-password")?.addEventListener("input", (e) => {
      model.restorePassword = e.target.value;
    });

    host.querySelector('[data-bk="create"]')?.addEventListener("click", async () => {
      model.creating = true;
      model.createError = "";
      model.createResult = null;
      model.progress = { stage: "preparing", current: 0, total: 4, detail: "Preparando copia…" };
      render();
      try {
        const res = await invoke("backup_create", {
          args: {
            targetPath: null,
            includeService: model.createOpts.includeService,
            includeMedia: model.createOpts.includeMedia,
            mediaMaxBytes: model.createOpts.mediaMaxBytes,
            includePreferences: model.createOpts.includePreferences,
            password: model.createOpts.password || null,
            uiPreferences: model.createOpts.includePreferences ? getUiPreferences?.() : null,
          },
        });
        if (res) {
          model.createResult = res;
          notify?.("Copia de seguridad guardada");
          void loadSideData();
        }
      } catch (err) {
        model.createError = typeof err === "string" ? err : err?.message || String(err);
      } finally {
        model.creating = false;
        model.progress = null;
        render();
      }
    });
    host.querySelector('[data-bk="cancel"]')?.addEventListener("click", async () => {
      await invoke("backup_cancel").catch(() => {});
    });

    const inspectSelected = async (path) => {
      model.selectedPath = path;
      model.manifest = null;
      model.preview = null;
      model.restoreError = "";
      model.restoreResult = null;
      model.resolutions = {};
      model.batchResolution = "";
      model.relocatedMedia = {};
      try {
        model.manifest = await invoke("backup_inspect", { path });
      } catch (err) {
        model.restoreError = typeof err === "string" ? err : err?.message || String(err);
      }
      render();
    };

    host.querySelector('[data-bk="pick-open"]')?.addEventListener("click", async () => {
      const picked = await invoke("backup_pick_open_path");
      if (picked) await inspectSelected(picked);
    });
    host.querySelectorAll("[data-bk-local]").forEach((btn) => {
      btn.addEventListener("click", () => inspectSelected(btn.dataset.bkLocal));
    });

    host.querySelector('[data-bk="preview"]')?.addEventListener("click", async () => {
      model.restoreError = "";
      model.restoreResult = null;
      try {
        model.preview = await invoke("backup_preview", {
          args: {
            path: model.selectedPath,
            password: model.restorePassword || null,
            categories: model.categories,
          },
        });
      } catch (err) {
        model.restoreError = typeof err === "string" ? err : err?.message || String(err);
      }
      render();
    });

    host.querySelectorAll("[data-bk-cat]").forEach((el) => {
      el.addEventListener("change", () => {
        model.categories[el.dataset.bkCat] = el.checked;
      });
    });
    host.querySelector("#bk-batch-conflict")?.addEventListener("change", (e) => {
      model.batchResolution = e.target.value;
      if (model.batchResolution) {
        conflicts.forEach((c) => { model.resolutions[c.key] = model.batchResolution; });
      }
      render();
    });
    host.querySelectorAll("[data-conflict-select]").forEach((sel) => {
      sel.addEventListener("change", () => {
        if (sel.value) model.resolutions[sel.dataset.conflictSelect] = sel.value;
        else delete model.resolutions[sel.dataset.conflictSelect];
      });
    });
    host.querySelectorAll("[data-bk-relocate]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const picked = await invoke("backup_pick_media_path");
        if (picked) {
          model.relocatedMedia[btn.dataset.bkRelocate] = picked;
          render();
        }
      });
    });

    host.querySelector('[data-bk="apply-restore"]')?.addEventListener("click", async () => {
      model.restoreError = "";
      try {
        const res = await invoke("backup_restore", {
          args: {
            path: model.selectedPath,
            password: model.restorePassword || null,
            request: {
              categories: model.categories,
              resolutions: model.resolutions,
              batchResolution: model.batchResolution || null,
              nowMs: Date.now(),
            },
            relocatedMedia: model.relocatedMedia,
          },
        });
        model.restoreResult = res.outcome;
        if (res.outcome?.restoredPreferences?.desktopUi) {
          applyRestoredPreferences?.(res.outcome.restoredPreferences.desktopUi);
        }
        await onStateChange?.(res.snapshot);
        await loadSideData();
        notify?.("Restauración completada");
      } catch (err) {
        model.restoreError = typeof err === "string" ? err : err?.message || String(err);
      }
      render();
    });

    host.querySelector('[data-bk="relink"]')?.addEventListener("click", async () => {
      const relinked = await invoke("backup_relink_detached");
      model.detachedNotice = relinked.length
        ? `Se re-enlazaron ${relinked.length} variantes con tu cancionero.`
        : "No hay coincidencias nuevas para re-enlazar.";
      await loadSideData();
    });
    host.querySelectorAll("[data-bk-promote]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const song = await invoke("backup_promote_detached", { detachedId: btn.dataset.bkPromote });
        model.detachedNotice = `Canción '${song.title}' creada en tu biblioteca local.`;
        await onStateChange?.();
        await loadSideData();
      });
    });
  };

  render();
  void loadSideData();

  return () => {
    disposed = true;
    unlistenProgress?.();
  };
}
