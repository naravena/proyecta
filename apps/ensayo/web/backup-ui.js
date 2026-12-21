// Material Design 3 backup, selective restore, and recovery UI for Ensayo (Android & PWA).
import { state, preference } from './state.js';
import { invoke, hasTauri } from './commands.js';
import { esc } from './format.js';
import { showDialog, closeDialog, notify, applyTheme, showActivity } from './feedback.js';

const KIND_LABELS = {
  manual: 'Manual',
  'auto-daily': 'Automática diaria',
  'pre-migration': 'Pre-migración',
};

const PLATFORM_LABELS = {
  'desktop-windows': 'Desktop Windows',
  'ensayo-android': 'Ensayo Android',
  'ensayo-pwa': 'Ensayo PWA',
};

const FAILURE_LABELS = {
  corrupt: 'Almacenamiento dañado o ilegible',
  'incompatible-version': 'Versión incompatible (más reciente)',
  locked: 'Base bloqueada por otra instancia o pestaña',
  'permission-denied': 'Permisos insuficientes',
  'no-space': 'Espacio o cuota insuficiente',
  'io-error': 'Error de acceso al almacenamiento',
};

function formatBytes(n) {
  const value = Number(n || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function applyRestoredEnsayoUi(prefs) {
  const ui = prefs?.ensayoUi;
  if (!ui || typeof ui !== 'object') return;
  if (typeof ui.dark === 'boolean') {
    state.dark = ui.dark;
    preference.set('ensayo-dark', String(ui.dark));
  }
  if (typeof ui.font === 'number' && ui.font >= 16 && ui.font <= 34) {
    state.fontSize = ui.font;
    preference.set('ensayo-font', String(ui.font));
  }
  applyTheme();
}

function manifestCard(manifest) {
  if (!manifest) return '';
  const c = manifest.contents || {};
  const warnings = manifest.platformWarnings || [];
  return `<div class="cloud-conflict" data-testid="ensayo-backup-manifest">
    <strong>${esc(KIND_LABELS[manifest.kind] || manifest.kind)} · ${esc(PLATFORM_LABELS[manifest.sourcePlatform] || manifest.sourcePlatform)}</strong>
    <p>Formato v${esc(manifest.formatVersion)} · App ${esc(manifest.appVersion)} · ${manifest.encrypted ? 'Cifrada con contraseña' : 'Sin contraseña'}</p>
    <p>Fecha: ${esc(manifest.createdAtIso)} · SHA-256: <code>${esc(String(manifest.payloadSha256 || '').slice(0, 14))}…</code></p>
    <p>${c.songs || 0} canciones · ${c.setlists || 0} repertorios · ${c.personalVariants || 0} variantes propias · Servicio Desktop: ${c.hasService ? 'Sí' : 'No'} · Medios: ${(c.mediaEmbedded || 0) + (c.mediaReferencedOnly || 0)}</p>
    ${warnings.length ? `<p class="helper">${warnings.map(esc).join(' · ')}</p>` : ''}
  </div>`;
}

function saveBytesDownload(bytes, fileName) {
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function backupSectionMarkup() {
  return `<section class="panel" id="backup-section" data-testid="ensayo-backup-section">
    <h2>Copias de seguridad (.proyectabackup)</h2>
    <p>${hasTauri
      ? 'Respalda offline tus canciones propias, repertorios, variantes personales y ajustes sin incluir sesiones ni caché compartida de iglesia. Android mantiene además hasta 7 copias automáticas locales diarias y copias pre-migración.'
      : 'Respalda y restaura offline mediante archivos .proyectabackup compatibles con Desktop y Android. No incluye sesiones ni caché compartida de iglesia.'}</p>
    ${!hasTauri ? `<p class="connection-banner" role="note">El almacenamiento del navegador (IndexedDB) puede ser eliminado por cuota o limpieza del sistema; las copias automáticas en disco solo están disponibles en Desktop y Android. Descarga copias manuales con frecuencia.</p>` : ''}
    <div class="page-actions">
      <button type="button" class="button primary" data-action="open-backup-create">Crear copia</button>
      <button type="button" class="button tonal" data-action="open-backup-restore">Restaurar copia</button>
      <button type="button" class="button" data-action="open-detached-variants">Variantes desvinculadas</button>
    </div>
  </section>`;
}

export async function openBackupCreateDialog() {
  let busy = false;
  let error = '';
  let includePreferences = true;
  let password = '';
  let created = null;
  let fileSavedNote = '';
  let cancelled = false;

  const draw = () => {
    showDialog(`<div class="dialog-heading"><h2>Crear copia .proyectabackup</h2></div>
      <p>Se exportan únicamente tus canciones locales, repertorios, variantes personales${includePreferences ? ' y preferencias visuales' : ''}. Se excluyen tokens, sesiones y cachés compartidas.</p>
      <label class="cloud-option"><input type="checkbox" data-bk-opt="prefs" ${includePreferences ? 'checked' : ''} ${busy ? 'disabled' : ''} /><span>Incluir tema oscuro/claro y tamaño de lectura</span></label>
      <label for="bk-create-pwd">Contraseña opcional (mínimo 8 caracteres)</label>
      <input id="bk-create-pwd" class="field" type="password" value="${esc(password)}" placeholder="Dejar vacío para copia sin contraseña" ${busy ? 'disabled' : ''} />
      <p class="helper">Si activas contraseña (Argon2id + XChaCha20-Poly1305), no existe recuperación si la olvidas.</p>
      ${busy ? `<p role="status">Generando copia portátil… ${hasTauri ? '' : '(WASM offline)'}</p>` : ''}
      ${error ? `<p class="connection-error" role="alert">${esc(error)}</p>` : ''}
      ${fileSavedNote ? `<p class="connection-banner" role="status" data-testid="ensayo-backup-created">${esc(fileSavedNote)}</p>` : ''}
      ${created ? manifestCard(created.manifest) : ''}
      <div class="dialog-actions">
        ${busy && hasTauri ? `<button type="button" class="text-button" data-bk-act="cancel-create">Cancelar</button>` : `<button type="button" class="text-button" data-action="close" ${busy ? 'disabled' : ''}>Cerrar</button>`}
        <button type="button" class="button primary" data-bk-act="run-create" ${busy ? 'disabled' : ''}>${created ? 'Descargar otra vez' : 'Generar y guardar copia'}</button>
      </div>`, 'backup');

    const modal = document.querySelector('#modal');
    modal.querySelector('[data-bk-opt="prefs"]')?.addEventListener('change', (e) => { includePreferences = e.target.checked; });
    modal.querySelector('#bk-create-pwd')?.addEventListener('input', (e) => { password = e.target.value; });
    modal.querySelector('[data-bk-act="cancel-create"]')?.addEventListener('click', () => {
      cancelled = true;
      invoke('backup_cancel').catch(() => {});
    });
    modal.querySelector('[data-bk-act="run-create"]')?.addEventListener('click', async () => {
      if (busy) return;
      error = '';
      fileSavedNote = '';
      cancelled = false;
      busy = true;
      state.filePending = true;
      showActivity('Creando copia de seguridad…');
      draw();
      try {
        if (!created) {
          created = await invoke('backup_create_bytes', {
            args: {
              includePreferences,
              password: password || null,
              uiPreferences: includePreferences ? { dark: state.dark, font: state.fontSize } : null,
            },
          });
        }
        if (cancelled) throw new Error('Creación de copia cancelada.');
        const fileName = `ensayo-${new Date().toISOString().slice(0, 10)}.proyectabackup`;
        if (hasTauri) {
          const path = await invoke('plugin:dialog|save', {
            options: {
              defaultPath: fileName,
              filters: [{ name: 'Copia Proyecta', extensions: ['proyectabackup'] }],
            },
          });
          if (!path) {
            fileSavedNote = 'Guardado en carpeta cancelado; copia generada lista para volver a intentar.';
          } else {
            await invoke('plugin:fs|write_file', new Uint8Array(created.bytes), {
              headers: { path: encodeURIComponent(path), options: '{}' },
            });
            fileSavedNote = `Copia guardada (${formatBytes(created.bytes.length)}): ${path}`;
          }
        } else {
          saveBytesDownload(created.bytes, fileName);
          fileSavedNote = `Descarga iniciada (${fileName}, ${formatBytes(created.bytes.length)}). Guarda el archivo fuera del navegador.`;
        }
        notify('Copia .proyectabackup preparada.');
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      } finally {
        busy = false;
        state.filePending = false;
        showActivity();
        draw();
      }
    });
  };
  draw();
}

export async function openBackupRestoreDialog(renderApp) {
  let busy = false;
  let error = '';
  let localBackups = [];
  let selectedBytes = null;
  let selectedLabel = '';
  let manifest = null;
  let password = '';
  let preview = null;
  let outcome = null;
  let categories = { songs: true, setlists: true, personalVariants: true, detachedVariants: true, singerKeys: true, service: false, media: false, preferences: true };
  let resolutions = {};
  let batchResolution = '';

  if (hasTauri) {
    localBackups = await invoke('backup_list_local').catch(() => []);
  }

  const allConflicts = () => [
    ...(preview?.songsConflicts || []),
    ...(preview?.setlistsConflicts || []),
    ...(preview?.variantsConflicts || []),
    ...(preview?.singerKeysConflicts || []),
  ];

  const inspectSelectedBytes = async (bytes, label) => {
    error = '';
    outcome = null;
    preview = null;
    resolutions = {};
    batchResolution = '';
    selectedBytes = Array.from(bytes);
    selectedLabel = label;
    manifest = await invoke('backup_inspect_bytes', { bytes: selectedBytes });
  };

  const draw = () => {
    const conflicts = allConflicts();
    showDialog(`<div class="dialog-heading"><h2>Restaurar copia .proyectabackup</h2></div>
      <p>La copia local actual se evalúa antes de aplicar cambios. Nunca se reenvía a la iglesia ni se restauran sesiones.</p>
      <div class="page-actions">
        <button type="button" class="button tonal" data-bk-act="pick-file" ${busy ? 'disabled' : ''}>Elegir archivo .proyectabackup</button>
        <input id="bk-restore-file" type="file" accept=".proyectabackup,application/octet-stream" hidden />
      </div>
      ${selectedLabel ? `<p class="helper">Seleccionado: <strong>${esc(selectedLabel)}</strong> (${formatBytes(selectedBytes?.length)})</p>` : ''}
      ${localBackups.length ? `<details class="tech-details"><summary>Copias automáticas locales (${localBackups.length})</summary>
        ${localBackups.map((b) => `<div class="cloud-conflict">
          <strong>${esc(b.fileName)}</strong> · ${esc(KIND_LABELS[b.manifest.kind] || b.manifest.kind)} · ${b.manifest.contents.songs} canciones
          <div class="page-actions"><button type="button" class="button" data-bk-local="${esc(b.fileName)}">Seleccionar</button></div>
        </div>`).join('')}
      </details>` : ''}
      ${manifest ? manifestCard(manifest) : ''}
      ${selectedBytes ? `<label for="bk-restore-pwd">Contraseña ${manifest?.encrypted ? '(obligatoria)' : '(si está cifrada)'}</label>
        <input id="bk-restore-pwd" class="field" type="password" value="${esc(password)}" ${busy ? 'disabled' : ''} />
        <div class="page-actions"><button type="button" class="button primary" data-bk-act="preview" ${busy ? 'disabled' : ''}>Previsualizar cambios</button></div>` : ''}
      ${error ? `<p class="connection-error" role="alert">${esc(error)}</p>` : ''}

      ${preview ? `<div class="cloud-conflict" data-testid="ensayo-backup-preview">
        <strong>Previsualización segura</strong>
        <p>Nuevas: ${preview.songsNew} canc. · ${preview.setlistsNew} rep. · ${preview.variantsMatchedNew} var. · Desvinculadas (sin base): ${preview.variantsDetachedNew}</p>
        <p>Idénticas omitidas: ${preview.songsIdentical + preview.setlistsIdentical + preview.variantsIdentical + preview.singerKeysIdentical} · Conflictos: ${conflicts.length}</p>
        ${(preview.warnings || []).length ? `<p class="helper">${preview.warnings.map(esc).join(' · ')}</p>` : ''}
        <label class="cloud-option"><input type="checkbox" data-bk-cat="songs" ${categories.songs ? 'checked' : ''} /><span>Canciones</span></label>
        <label class="cloud-option"><input type="checkbox" data-bk-cat="setlists" ${categories.setlists ? 'checked' : ''} /><span>Repertorios</span></label>
        <label class="cloud-option"><input type="checkbox" data-bk-cat="personalVariants" ${categories.personalVariants ? 'checked' : ''} /><span>Variantes propias y desvinculadas</span></label>
        <label class="cloud-option"><input type="checkbox" data-bk-cat="preferences" ${categories.preferences ? 'checked' : ''} /><span>Preferencias de lectura</span></label>
        ${conflicts.length ? `<div class="backup-conflicts-mobile">
          <label for="bk-batch-res">Decisión para conflictos (${conflicts.length})</label>
          <select id="bk-batch-res" class="field">
            <option value="" ${!batchResolution ? 'selected' : ''}>Elegir por cada elemento…</option>
            <option value="keep-local" ${batchResolution === 'keep-local' ? 'selected' : ''}>Mantener todas las locales</option>
            <option value="replace-with-backup" ${batchResolution === 'replace-with-backup' ? 'selected' : ''}>Reemplazar todas con la copia</option>
            <option value="keep-both-new-uuid" ${batchResolution === 'keep-both-new-uuid' ? 'selected' : ''}>Conservar ambas (nuevo UUID)</option>
          </select>
          ${conflicts.map((c) => `<div class="cloud-conflict" data-conflict-key="${esc(c.key)}">
            <strong>${esc(c.title)}</strong> <small>(${esc(c.kind)})</small>
            <p>Local: ${esc(c.localSummary)} · Copia: ${esc(c.backupSummary)}</p>
            <select class="field" data-conflict-sel="${esc(c.key)}">
              <option value="" ${!resolutions[c.key] ? 'selected' : ''}>Elige acción…</option>
              <option value="keep-local" ${resolutions[c.key] === 'keep-local' ? 'selected' : ''}>Mantener actual</option>
              <option value="replace-with-backup" ${resolutions[c.key] === 'replace-with-backup' ? 'selected' : ''}>Reemplazar con copia</option>
              <option value="keep-both-new-uuid" ${resolutions[c.key] === 'keep-both-new-uuid' ? 'selected' : ''}>Conservar ambas</option>
            </select>
          </div>`).join('')}
        </div>` : ''}
        <div class="page-actions">
          <button type="button" class="button primary" data-bk-act="apply" ${busy ? 'disabled' : ''}>Confirmar restauración</button>
        </div>
      </div>` : ''}

      ${outcome ? `<div class="connection-banner" role="status" data-testid="ensayo-backup-outcome">
        <strong>Restauración completada sin enviar nada a la iglesia.</strong>
        <p>Añadidas: ${outcome.outcome.songsAdded} canc. · ${outcome.outcome.setlistsAdded} rep. · ${outcome.outcome.variantsAdded} var. · ${outcome.outcome.detachedAdded} desvinculadas · Reemplazadas: ${outcome.outcome.songsReplaced + outcome.outcome.setlistsReplaced} · Duplicadas: ${outcome.outcome.songsDuplicated + outcome.outcome.setlistsDuplicated} · Omitidas: ${outcome.outcome.skippedIdentical}</p>
      </div>` : ''}

      <div class="dialog-actions">
        <button type="button" class="text-button" data-action="close" ${busy ? 'disabled' : ''}>Cerrar</button>
      </div>`, 'backup');

    const modal = document.querySelector('#modal');
    const fileInput = modal.querySelector('#bk-restore-file');
    modal.querySelector('[data-bk-act="pick-file"]')?.addEventListener('click', () => { fileInput.value = ''; fileInput.click(); });
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        await inspectSelectedBytes(new Uint8Array(await file.arrayBuffer()), file.name);
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      draw();
    });
    modal.querySelectorAll('[data-bk-local]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const bytes = await invoke('backup_read_local_bytes', { fileName: btn.dataset.bkLocal });
          await inspectSelectedBytes(bytes, btn.dataset.bkLocal);
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        draw();
      });
    });
    modal.querySelector('#bk-restore-pwd')?.addEventListener('input', (e) => { password = e.target.value; });
    modal.querySelectorAll('[data-bk-cat]').forEach((el) => {
      el.addEventListener('change', () => {
        categories[el.dataset.bkCat] = el.checked;
        if (el.dataset.bkCat === 'personalVariants') categories.detachedVariants = el.checked;
      });
    });
    modal.querySelector('#bk-batch-res')?.addEventListener('change', (e) => {
      batchResolution = e.target.value;
      if (batchResolution) conflicts.forEach((c) => { resolutions[c.key] = batchResolution; });
      draw();
    });
    modal.querySelectorAll('[data-conflict-sel]').forEach((sel) => {
      sel.addEventListener('change', () => {
        if (sel.value) resolutions[sel.dataset.conflictSel] = sel.value;
        else delete resolutions[sel.dataset.conflictSel];
      });
    });
    modal.querySelector('[data-bk-act="preview"]')?.addEventListener('click', async () => {
      error = '';
      outcome = null;
      busy = true;
      draw();
      try {
        preview = await invoke('backup_preview_bytes', {
          args: { bytes: selectedBytes, password: password || null, categories },
        });
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      } finally {
        busy = false;
        draw();
      }
    });
    modal.querySelector('[data-bk-act="apply"]')?.addEventListener('click', async () => {
      error = '';
      busy = true;
      state.filePending = true;
      showActivity('Aplicando restauración local…');
      draw();
      try {
        const res = await invoke('backup_restore_bytes', {
          args: {
            bytes: selectedBytes,
            password: password || null,
            request: {
              categories,
              resolutions,
              batchResolution: batchResolution || null,
              nowMs: Date.now(),
            },
          },
        });
        outcome = res.outcome;
        if (res.library) {
          state.library = res.library;
          state.libraryRevision++;
        }
        if (res.outcome?.restoredPreferences) applyRestoredEnsayoUi(res.outcome.restoredPreferences);
        notify('Restauración aplicada localmente.');
        renderApp?.();
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      } finally {
        busy = false;
        state.filePending = false;
        showActivity();
        draw();
      }
    });
  };
  draw();
}

export async function openDetachedVariantsDialog(renderApp) {
  let notice = '';
  let error = '';
  let items = await invoke('backup_list_detached').catch(() => []);

  const draw = () => {
    showDialog(`<div class="dialog-heading"><h2>Variantes personales desvinculadas</h2></div>
      <p>Variantes restauradas cuya canción base de la iglesia no está disponible aún en este dispositivo. Puedes re-enlazarlas tras sincronizar o convertirlas en canción propia.</p>
      ${notice ? `<p class="connection-banner" role="status">${esc(notice)}</p>` : ''}
      ${error ? `<p class="connection-error" role="alert">${esc(error)}</p>` : ''}
      ${items.length ? items.map((d) => `<div class="cloud-conflict" data-detached-id="${esc(d.id)}">
        <strong>${esc(d.songTitle || 'Sin título')}</strong> · Tono ${esc(d.singerKey || d.songKey || '—')}
        <p class="helper">Canción base esperada: <code>${esc(d.songId)}</code></p>
        <div class="page-actions">
          <button type="button" class="button primary" data-bk-promote="${esc(d.id)}">Crear canción propia independiente</button>
        </div>
      </div>`).join('') : '<p class="helper">No hay variantes desvinculadas pendientes.</p>'}
      <div class="dialog-actions">
        <button type="button" class="text-button" data-action="close">Cerrar</button>
        <button type="button" class="button tonal" data-bk-act="relink">Re-enlazar con cancionero</button>
      </div>`, 'backup');

    const modal = document.querySelector('#modal');
    modal.querySelector('[data-bk-act="relink"]')?.addEventListener('click', async () => {
      error = '';
      try {
        const relinked = await invoke('backup_relink_detached');
        items = await invoke('backup_list_detached');
        notice = relinked.length ? `Se re-enlazaron ${relinked.length} variantes con el cancionero.` : 'No hay coincidencias nuevas para re-enlazar.';
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      draw();
    });
    modal.querySelectorAll('[data-bk-promote]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        error = '';
        try {
          const [song, library] = await invoke('backup_promote_detached', { detachedId: btn.dataset.bkPromote });
          if (library) {
            state.library = library;
            state.libraryRevision++;
          }
          items = await invoke('backup_list_detached');
          notice = `Canción «${song.title}» creada en tu biblioteca local.`;
          renderApp?.();
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        draw();
      });
    });
  };
  draw();
}

export function renderMobileRecoveryScreen(root, { diagnostic, onRecovered }) {
  let busy = false;
  let error = '';
  let localBackups = [];
  let selectedBytes = null;
  let selectedLabel = '';
  let selectedLocalName = '';
  let password = '';

  if (hasTauri) {
    invoke('backup_list_local').then((items) => { localBackups = items || []; draw(); }).catch(() => {});
  }

  const draw = () => {
    const label = FAILURE_LABELS[diagnostic?.kind] || 'Almacenamiento local no disponible';
    root.innerHTML = `<main class="connections" style="padding:1.25rem;max-width:44rem;margin:auto" data-testid="ensayo-recovery-screen">
      <h1>Recuperación segura de biblioteca</h1>
      <div class="panel">
        <p class="connection-error" role="alert"><strong>${esc(label)}:</strong> ${esc(diagnostic?.message || 'Error al abrir la base local.')}</p>
        <p><strong>El almacenamiento original se conserva intacto.</strong> Antes de restaurar o crear un espacio nuevo se guarda una copia de cuarentena para diagnóstico.</p>
        ${diagnostic?.databasePath ? `<p class="helper">Origen: <code>${esc(diagnostic.databasePath)}</code></p>` : ''}
        <div class="page-actions">
          <button type="button" class="button" data-rec="retry" ${busy ? 'disabled' : ''}>Reintentar apertura</button>
          <button type="button" class="button danger" data-rec="fresh" ${busy ? 'disabled' : ''}>Iniciar espacio local separado</button>
        </div>
      </div>

      <div class="panel">
        <h2>Restaurar desde copia verificada</h2>
        <div class="page-actions">
          <button type="button" class="button tonal" data-rec="pick-file" ${busy ? 'disabled' : ''}>Elegir .proyectabackup…</button>
          <input id="rec-file-input" type="file" accept=".proyectabackup,application/octet-stream" hidden />
        </div>
        ${selectedLabel ? `<p class="helper">Seleccionado: <strong>${esc(selectedLabel)}</strong></p>` : ''}
        ${localBackups.length ? `<div class="cards">${localBackups.map((b) => `<div class="cloud-conflict">
          <strong>${esc(b.fileName)}</strong> · ${esc(KIND_LABELS[b.manifest.kind] || b.manifest.kind)} · ${b.manifest.contents.songs} canciones
          <div class="page-actions"><button type="button" class="button" data-rec-local="${esc(b.fileName)}">Seleccionar local</button></div>
        </div>`).join('')}</div>` : ''}
        <label for="rec-pwd">Contraseña de la copia (si está cifrada)</label>
        <input id="rec-pwd" class="field" type="password" value="${esc(password)}" ${busy ? 'disabled' : ''} />
        ${error ? `<p class="connection-error" role="alert">${esc(error)}</p>` : ''}
        <div class="page-actions">
          <button type="button" class="button primary" data-rec="restore" ${busy || (!selectedBytes && !selectedLocalName) ? 'disabled' : ''}>Preservar original y restaurar copia</button>
        </div>
      </div>
    </main>`;

    const fileInput = root.querySelector('#rec-file-input');
    root.querySelector('[data-rec="pick-file"]')?.addEventListener('click', () => { fileInput.value = ''; fileInput.click(); });
    fileInput?.addEventListener('change', async () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      selectedBytes = Array.from(new Uint8Array(await f.arrayBuffer()));
      selectedLabel = f.name;
      selectedLocalName = '';
      draw();
    });
    root.querySelectorAll('[data-rec-local]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedLocalName = btn.dataset.recLocal;
        selectedBytes = null;
        selectedLabel = btn.dataset.recLocal;
        draw();
      });
    });
    root.querySelector('#rec-pwd')?.addEventListener('input', (e) => { password = e.target.value; });

    root.querySelector('[data-rec="retry"]')?.addEventListener('click', async () => {
      busy = true; error = ''; let finished = false; draw();
      try {
        const res = await invoke('backup_retry_open');
        if (res.recovered) { finished = true; await onRecovered(res); return; }
        if (res.diagnostic) diagnostic = res.diagnostic;
        error = diagnostic?.message || 'Sigue sin poder abrirse el almacenamiento.';
      } catch (err) { error = err instanceof Error ? err.message : String(err); }
      finally { busy = false; if (!finished) draw(); }
    });
    root.querySelector('[data-rec="fresh"]')?.addEventListener('click', async () => {
      busy = true; error = ''; draw();
      try {
        const res = await invoke('backup_recover_fresh');
        notify(`Espacio separado creado (original en ${res.quarantinedTo || 'cuarentena'}).`);
        await onRecovered(res);
      } catch (err) { error = err instanceof Error ? err.message : String(err); busy = false; draw(); }
    });
    root.querySelector('[data-rec="restore"]')?.addEventListener('click', async () => {
      busy = true; error = ''; draw();
      try {
        const res = selectedLocalName
          ? await invoke('backup_recover_from_local', {
              fileName: selectedLocalName,
              password: password || null,
              request: { batchResolution: 'replace-with-backup', nowMs: Date.now() },
            })
          : await invoke('backup_recover_from_bytes', {
              args: {
                bytes: selectedBytes,
                password: password || null,
                request: { batchResolution: 'replace-with-backup', nowMs: Date.now() },
              },
            });
        if (res.restoredPreferences) applyRestoredEnsayoUi(res.restoredPreferences);
        notify(`Copia restaurada (original en ${res.quarantinedTo || 'cuarentena'}).`);
        await onRecovered(res);
      } catch (err) { error = err instanceof Error ? err.message : String(err); busy = false; draw(); }
    });
  };
  draw();
}
