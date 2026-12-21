// Desktop-only integrated Fluent 2 workspace for Biblioteca compartida.
// Uses the same Rust `shared_action` IPC without altering apps/shared-web/collaboration.js.
import { createHistoryController } from "./history-panel.js";

const DEFAULT_API_BASE = "https://lntxdblvftapkmxpckly.supabase.co/functions/v1/proyecta/v1";
const DEFAULT_PWA_ORIGIN = "https://proyecta-ensayo.pages.dev";

const NAV_ITEMS = [
  { id: "profile", label: "Mi perfil e iglesia", icon: "◎" },
  { id: "library", label: "Biblioteca y sincronización", icon: "♫" },
  { id: "history", label: "Historial musical", icon: "♪" },
  { id: "groups", label: "Grupos", icon: "◈" },
  { id: "members", label: "Integrantes", icon: "◉" },
  { id: "invites", label: "Invitaciones y dispositivos", icon: "⌁" },
  { id: "security", label: "Seguridad y recuperación", icon: "◈" },
  { id: "advanced", label: "Configuración avanzada", icon: "⚙" },
];

const esc = (v = "") => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function extractToken(raw) {
  const clean = String(raw || "").trim().replace(/^(?:invite|token)=/i, "");
  return /^[a-f0-9]{64}$/i.test(clean) ? clean.toLowerCase() : "";
}

function parseInviteInput(invitation, advancedBase, advancedToken) {
  let server = (advancedBase || "").trim() || DEFAULT_API_BASE;
  let secret = extractToken(advancedToken);
  const raw = (invitation || "").trim();
  if (raw) {
    const bare = extractToken(raw);
    if (bare) secret = bare;
    else {
      let address;
      try { address = new URL(raw); }
      catch { throw new Error("Pega el enlace completo o el código de invitación de 64 caracteres."); }
      secret = extractToken(address.hash.slice(1)) || extractToken(address.searchParams.get("invite"));
      const apiParam = address.searchParams.get("api");
      if (apiParam) server = apiParam.trim();
      else if (address.pathname === "/v1" || address.pathname === "/functions/v1/proyecta/v1") {
        address.hash = "";
        address.search = "";
        server = address.href;
      }
    }
  }
  if (!secret) throw new Error("El código de invitación no es válido.");
  return { server, secret };
}

export function mountSharedWorkspace(root, { invoke, openPublication, onClose, onStateChange } = {}) {
  let activeSection = localStorage.getItem("proyecta-shared-section") || "profile";
  if (!NAV_ITEMS.some((n) => n.id === activeSection)) activeSection = "profile";
  let state = null;
  let songs = [], publications = [], setlists = [], proposals = [], events = [], decisions = [], performances = [], perfVoids = [], drafts = [];
  let rosterCache = null;
  let devicesCache = null;
  let selectedProfileId = "";
  let selectedBandId = "";
  let busy = 0;
  let stopped = false;
  let syncNotice = "";
  let activeEditor = null; // { kind: 'song'|'setlist'|'event'|'performance'|'reader', data: ... }
  let hasUnsaved = false;
  let saveCurrentAction = null;
  const bandOperations = new Map();
  let rosterFetching = false;

  const send = (request) => invoke("shared_action", { request });
  const windowsVault = (request) => invoke("windows_vault", { request });
  let windowsVaultState = null;
  let windowsAutoTried = false;
  let windowsAutoFailed = false;
  let reloginTarget = null;
  let syncTimer = null;

  root.innerHTML = `<div class="shared-workspace" aria-label="Biblioteca compartida">
    <header class="win-workspace-header shared-header">
      <div class="win-header-title">
        <h2>Biblioteca compartida</h2>
        <span class="shared-subtitle" data-shared="subtitle">Cargando estado…</span>
      </div>
      <div class="win-header-actions">
        <span class="win-status-pill" data-shared="connection">Comprobando</span>
        <button type="button" class="btn" data-shared="refresh">Actualizar</button>
        <button type="button" class="btn" data-shared="local-only" hidden>Usar solo este dispositivo</button>
        <button type="button" class="btn primary" data-shared="save" hidden>Guardar</button>
        <button type="button" class="btn" data-shared="close" aria-label="Cerrar biblioteca compartida">Cerrar ✕</button>
      </div>
    </header>
    <p class="shared-error" role="alert" tabindex="-1" hidden></p>
    <p class="shared-status-banner" role="status" hidden></p>
    <div class="shared-sync-progress" data-shared="progress-box" hidden>
      <div class="shared-sync-progress-head">
        <span data-shared="progress-label">Descargando cancionero…</span>
        <span data-shared="progress-meta"></span>
      </div>
      <progress class="shared-progress" aria-label="Progreso de descarga del cancionero"></progress>
    </div>
    <div class="shared-reauth-banner" data-shared="reauth-banner" hidden>
      <div>
        <strong>Sesión revocada o caducada</strong>
        <p>Tu sesión dejó de ser válida en el servidor. Los datos locales se conservan, pero debes volver a iniciar sesión.</p>
      </div>
      <button type="button" class="btn primary" data-shared="relogin">Volver a iniciar sesión</button>
    </div>
    <div class="shared-workspace-body">
      <nav class="shared-sidenav" aria-label="Secciones de biblioteca compartida">
        ${NAV_ITEMS.map((item) => `<button type="button" class="shared-nav-item" data-shared-nav="${item.id}"><span>${item.icon}</span><span>${item.label}</span></button>`).join("")}
      </nav>
      <section class="shared-content-area" data-shared="content"></section>
    </div>
  </div>`;

  const subtitleEl = root.querySelector('[data-shared="subtitle"]');
  const connEl = root.querySelector('[data-shared="connection"]');
  const errorEl = root.querySelector(".shared-error");
  const statusEl = root.querySelector(".shared-status-banner");
  const progressBox = root.querySelector('[data-shared="progress-box"]');
  const progressLabelEl = root.querySelector('[data-shared="progress-label"]');
  const progressMetaEl = root.querySelector('[data-shared="progress-meta"]');
  const progressEl = root.querySelector("progress.shared-progress");
  const reauthBanner = root.querySelector('[data-shared="reauth-banner"]');
  const contentEl = root.querySelector('[data-shared="content"]');
  const saveBtn = root.querySelector('[data-shared="save"]');
  const lockBtn = root.querySelector('[data-shared="local-only"]');

  const setError = (err = "") => {
    const msg = err instanceof Error ? err.message : String(err || "");
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
    if (msg) errorEl.focus();
  };

  const setStatus = (msg = "") => {
    syncNotice = msg;
    statusEl.textContent = msg;
    statusEl.hidden = !msg;
  };

  const setSaveAvailability = (enabled, fn = null, label = "Guardar") => {
    hasUnsaved = Boolean(enabled);
    saveCurrentAction = fn;
    saveBtn.hidden = !hasUnsaved;
    saveBtn.textContent = label;
  };

  const setBusy = (delta) => {
    busy = Math.max(0, busy + delta);
    for (const btn of root.querySelectorAll("button")) {
      if (btn.dataset.shared !== "close") btn.disabled = busy > 0 || btn.hasAttribute("data-unavailable");
    }
  };

  const runSafe = (fn) => async () => {
    setError("");
    setBusy(1);
    try { await fn(); }
    catch (err) {
      const msg = err instanceof Error ? err.message : String(err || "");
      if (/caducad|revocad|iniciar sesi/i.test(msg)) {
        try { await refresh(); } catch { /* keep error visible */ }
      }
      setError(err);
    }
    finally { setBusy(-1); }
  };

  async function loadAllKind(kind) {
    const rows = [];
    let after = "";
    for (;;) {
      const page = await send({ action: "documents", kind, after });
      rows.push(...page.map((row) => row.document ?? row));
      if (page.length < 100) return rows;
      after = page[page.length - 1].document?.id ?? page[page.length - 1].id;
    }
  }

  async function loadAllDrafts() {
    const rows = [];
    let after = "";
    for (;;) {
      const page = await send({ action: "drafts", after });
      rows.push(...page);
      if (page.length < 100) return rows;
      after = page[page.length - 1].id;
    }
  }

  async function queueOp(action, entityId, baseVersion, document, scope = state?.active?.scope) {
    const operation = {
      id: crypto.randomUUID(),
      action,
      entityId,
      baseVersion,
      document,
    };
    await send({
      action: "queue",
      scope,
      operation,
      draft: { ...document, queuedOperation: operation },
    });
    setStatus("Operación en cola local; sincronizando cuando haya conexión.");
    await refresh();
  }

  const historyPanel = createHistoryController({
    send,
    queueOp,
    runSafe,
    setStatus,
    requestRender: () => renderWorkspace(),
  });

  async function refresh() {
    if (stopped) return;
    let [report, winState] = await Promise.all([
      send({ action: "status" }),
      windowsVault({ action: "status" }).catch(() => null),
    ]);
    if (stopped) return;
    if (!report.unlocked && winState && !windowsAutoTried && (winState.remembered || !winState.hasVault)) {
      windowsAutoTried = true;
      try {
        winState = await windowsVault({ action: winState.remembered ? "unlock" : "create" });
        windowsAutoFailed = false;
        report = await send({ action: "status" });
      } catch (error) {
        windowsAutoFailed = true;
        setError(error);
      }
    }
    state = report;
    windowsVaultState = winState;
    if (!selectedProfileId || !state.profiles?.some((p) => p.id === selectedProfileId)) {
      selectedProfileId = state.active?.id || state.profiles?.[0]?.id || "";
    }
    const profileObj = state.profiles?.find((p) => p.id === selectedProfileId);
    if (state.active?.id === selectedProfileId) selectedBandId = state.active.bandId || "";
    else if (profileObj && !profileObj.bands?.some((b) => b.id === selectedBandId)) selectedBandId = "";

    if (state.unlocked && state.active) {
      const [s, p, sl, pr, ev, dec, perf, pvoid, dr] = await Promise.all([
        loadAllKind("song"),
        loadAllKind("setlist_publication"),
        loadAllKind("setlist"),
        loadAllKind("proposal"),
        loadAllKind("event"),
        loadAllKind("proposal_decision"),
        loadAllKind("performance"),
        loadAllKind("performance_void"),
        loadAllDrafts(),
      ]);
      if (stopped) return;
      songs = s; publications = p; setlists = sl; proposals = pr; events = ev;
      decisions = dec; performances = perf; perfVoids = pvoid; drafts = dr;
    } else {
      songs = publications = setlists = proposals = events = decisions = performances = perfVoids = drafts = [];
    }
    onStateChange?.();
    renderWorkspace();
    scheduleSyncPoll();
  }

  function applySyncProgress(active) {
    const syncing = Boolean(active && ["authentication", "download", "apply"].includes(active.phase));
    progressBox.hidden = !syncing;
    progressEl.hidden = !syncing;
    if (syncing) {
      const knownTotal = Number.isInteger(active.totalSongs) && active.totalSongs > 0 && Number.isInteger(active.downloadedSongs);
      if (knownTotal) {
        progressEl.max = active.totalSongs;
        progressEl.value = Math.min(active.downloadedSongs, active.totalSongs);
        progressLabelEl.textContent = active.connection || `Descargando cancionero: ${active.downloadedSongs} de ${active.totalSongs} canciones`;
        progressMetaEl.textContent = `${active.downloadedSongs} de ${active.totalSongs} canciones`;
      } else {
        progressEl.removeAttribute("value");
        progressEl.removeAttribute("max");
        progressLabelEl.textContent = active.connection || "Descargando cancionero y repertorios";
        progressMetaEl.textContent = Number.isInteger(active.availableSongs) && active.availableSongs > 0
          ? `${active.availableSongs} canciones en copia local`
          : "";
      }
    }
    const syncTextEl = contentEl.querySelector("#sh-sync-status-text");
    if (syncTextEl && active) {
      const pendingCount = active.pending?.length || 0;
      const songCount = Number.isInteger(active.availableSongs) ? active.availableSongs : songs.length;
      const last = active.lastSyncMs ? ` · Última sincronización: ${new Date(active.lastSyncMs).toLocaleString()}` : "";
      syncTextEl.textContent = `${active.connection} · ${songCount} canciones disponibles · ${publications.length} repertorios publicados · ${pendingCount} pendiente(s)${last}`;
    }
  }

  function scheduleSyncPoll() {
    clearTimeout(syncTimer);
    if (stopped || !state?.unlocked || !state?.active) return;
    const active = state.active;
    if (active.needsAuthentication || active.phase === "reauthorize") return;
    const syncing = ["authentication", "download", "apply"].includes(active.phase);
    const delay = syncing ? 450 : 1200;
    syncTimer = setTimeout(async () => {
      if (stopped || !state?.unlocked || !state?.active || busy > 0) {
        scheduleSyncPoll();
        return;
      }
      const prevPhase = state.active.phase;
      const prevScope = state.active.scope;
      try {
        const nextReport = await send({ action: "syncStatus" });
        if (stopped || !state?.active || nextReport?.active?.scope !== prevScope) return;
        state = { ...state, ...nextReport };
        updateHeader();
        applySyncProgress(state.active);
        if (state.active.needsAuthentication || state.active.phase === "reauthorize") {
          renderWorkspace();
          return;
        }
        if (prevPhase !== "complete" && state.active.phase === "complete") {
          onStateChange?.();
          if (!activeEditor) {
            await refresh();
            return;
          }
        }
      } catch { /* Refresh remains available. */ }
      scheduleSyncPoll();
    }, delay);
  }

  function updateHeader() {
    for (const nav of root.querySelectorAll("[data-shared-nav]")) {
      nav.classList.toggle("active", nav.dataset.sharedNav === activeSection);
      nav.setAttribute("aria-current", nav.dataset.sharedNav === activeSection ? "page" : "false");
    }
    if (!state) return;
    if (lockBtn) lockBtn.hidden = !state.unlocked;
    if (!state.unlocked) {
      subtitleEl.textContent = "Bóveda local bloqueada";
      connEl.textContent = "Bloqueada";
      connEl.className = "win-status-pill is-warn";
      progressBox.hidden = true;
      reauthBanner.hidden = true;
      return;
    }
    const active = state.active;
    const prof = state.profiles?.find((p) => p.id === (active?.id || selectedProfileId));
    const band = prof?.bands?.find((b) => b.id === active?.bandId);
    subtitleEl.textContent = prof
      ? `${prof.displayName} · ${prof.workspaceName || prof.workspaceId}${band ? ` · ${band.name}` : " · Biblioteca de la iglesia"}`
      : "Sin perfil activo";
    const revoked = Boolean(active?.needsAuthentication || active?.phase === "reauthorize" || prof?.needsAuthentication);
    reauthBanner.hidden = !revoked;
    applySyncProgress(active);
    if (!active) {
      connEl.textContent = revoked ? "Sesión revocada · vuelve a iniciar sesión" : state.profiles?.length ? "Sin sesión activa" : "Sin vínculos";
      connEl.className = revoked ? "win-status-pill is-warn" : "win-status-pill";
    } else if (revoked) {
      connEl.textContent = "Sesión revocada · vuelve a iniciar sesión";
      connEl.className = "win-status-pill is-warn";
    } else {
      const pending = active.pending?.length || 0;
      const isError = active.phase === "error";
      const isSyncing = ["authentication", "download", "apply"].includes(active.phase);
      connEl.textContent = pending ? `${active.connection} · ${pending} pendiente(s)` : active.connection;
      connEl.className = `win-status-pill ${isError || isSyncing || pending ? "is-warn" : "is-ok"}`;
    }
  }

  function recoveryCard(includeBase = false) {
    return `<div class="win-card"><div class="win-card-head"><h3>Recuperar acceso con soporte</h3></div>
      <p>Solicita a soporte los identificadores y la contraseña temporal. Esto no desbloquea la bóveda local.</p>
      <div class="win-form-stack">
        ${includeBase ? `<label>Servidor API HTTPS <input class="field" id="sh-rec-base" value="${esc(DEFAULT_API_BASE)}" /></label>` : ""}
        <label>Identificador de usuario <input class="field" id="sh-rec-user" /></label>
        <label>Identificador de iglesia <input class="field" id="sh-rec-workspace" /></label>
        <label>Contraseña temporal de soporte <input class="field" id="sh-rec-temp" type="password" autocomplete="off" /></label>
        <label>Nueva contraseña definitiva <input class="field" id="sh-rec-password" type="password" autocomplete="new-password" /></label>
        <button type="button" class="btn primary" id="sh-rec-submit">Cambiar contraseña temporal</button>
      </div></div>`;
  }
  function bindRecovery(baseSelector) {
    contentEl.querySelector("#sh-rec-submit").onclick = runSafe(async () => {
      const tempEl=contentEl.querySelector("#sh-rec-temp"), passwordEl=contentEl.querySelector("#sh-rec-password");
      const temporaryPassword=tempEl.value, password=passwordEl.value;
      const userId=contentEl.querySelector("#sh-rec-user").value.trim(), workspaceId=contentEl.querySelector("#sh-rec-workspace").value.trim();
      if (!userId || !workspaceId || !/^\d{15}$/.test(temporaryPassword) || password.length<15) throw new Error("Introduce los identificadores, la clave temporal y una contraseña de al menos 15 caracteres.");
      tempEl.value=""; passwordEl.value="";
      await send({action:"recoverTemporary",base:contentEl.querySelector(baseSelector).value.trim() || DEFAULT_API_BASE,userId,workspaceId,temporaryPassword,password});
      setStatus("Contraseña restablecida. Entra de nuevo como administrador.");
    });
  }
  function renderLockedView() {
    setSaveAvailability(false);
    const w = windowsVaultState;
    const legacyVault = Boolean(w && w.hasVault && !w.remembered);
    const showLegacyForm = !w || legacyVault || (w.remembered && windowsAutoFailed);
    const manualForm = showLegacyForm ? `<form class="win-form-stack" id="shared-unlock-form">
        <label>${legacyVault ? "Clave local anterior (mínimo 12 caracteres)" : "Clave local (mínimo 12 caracteres)"} <input class="field" type="password" id="shared-vault-phrase" autocomplete="off" minlength="12" required /></label>
        ${w ? `<label><input type="checkbox" id="shared-win-remember" ${legacyVault ? "checked" : ""} /> Asociar esta clave a mi cuenta de Windows</label>` : ""}
        <div class="win-actions-row"><button type="submit" class="btn ${legacyVault || !w ? "primary" : ""}">Desbloquear almacén anterior</button></div>
      </form>` : "";
    const manualBlock = !manualForm ? "" : (w?.remembered && windowsAutoFailed)
      ? `<details><summary class="btn">Desbloquear con clave local anterior (solo bóvedas heredadas)</summary>${manualForm}</details>`
      : manualForm;
    const winSection = w?.remembered
      ? `<p class="subheading">Tus perfiles están protegidos con tu cuenta de Windows.</p><div class="win-actions-row"><button type="button" class="btn primary" id="shared-win-unlock">Desbloquear con Windows</button></div>`
      : w && !w.hasVault
        ? `<p class="subheading">Proyecta protege los perfiles automáticamente con tu cuenta de Windows sin pedir una contraseña local.</p><div class="win-actions-row"><button type="button" class="btn primary" id="shared-win-create">Abrir perfiles con Windows</button></div>`
        : legacyVault
          ? `<p class="subheading">Se encontró una bóveda anterior protegida con clave local. Introdúcela una vez para conservar tus perfiles y asociarlos a tu cuenta de Windows.</p>`
          : "";
    contentEl.innerHTML = `<div class="win-card shared-narrow-card">
      <h3>${legacyVault ? "Desbloquear bóveda anterior" : "Perfiles de iglesia"}</h3>
      <p class="subheading">La biblioteca local y la proyección de este equipo siguen disponibles sin conexión ni desbloquear perfiles.</p>
      ${winSection}
      ${manualBlock}
    </div>${recoveryCard(true)}`;
    bindRecovery("#sh-rec-base");
    contentEl.querySelector("#shared-win-unlock")?.addEventListener("click", runSafe(async () => {
      await windowsVault({ action: "unlock" });
      windowsAutoFailed = false;
      setStatus("Almacén desbloqueado con Windows.");
      await refresh();
    }));
    contentEl.querySelector("#shared-win-create")?.addEventListener("click", runSafe(async () => {
      await windowsVault({ action: "create" });
      windowsAutoFailed = false;
      setStatus("Perfiles listos con tu cuenta de Windows.");
      await refresh();
    }));
    const unlockForm = contentEl.querySelector("#shared-unlock-form");
    if (unlockForm) unlockForm.onsubmit = (e) => {
      e.preventDefault();
      runSafe(async () => {
        const input = contentEl.querySelector("#shared-vault-phrase");
        const phrase = input.value;
        const remember = Boolean(contentEl.querySelector("#shared-win-remember")?.checked);
        input.value = "";
        if (remember) await windowsVault({ action: "remember", phrase });
        else await send({ action: "unlock", phrase });
        windowsAutoFailed = false;
        setStatus("Almacén desbloqueado localmente.");
        await refresh();
      })();
    };
  }

  function renderProfileSection() {
    setSaveAvailability(false);
    const profiles = state.profiles || [];
    const hasProfiles = profiles.length > 0;
    const hasActive = Boolean(state.active);
    const selectedProfile = profiles.find((p) => p.id === selectedProfileId);
    const bands = selectedProfile?.bands || [];

    const selectedRevoked = Boolean(selectedProfile?.needsAuthentication || (hasActive && state.active?.id === selectedProfileId && state.active?.needsAuthentication));
    const statusBadge = selectedRevoked
      ? `<span class="win-badge is-warn">Sesión revocada o caducada</span>`
      : `<span class="win-badge">${hasActive ? "Sesión activa" : "En espera"}</span>`;

    const activePanel = hasProfiles ? `<div class="win-card">
      <div class="win-card-head"><h3>Perfil e iglesia activos</h3>${statusBadge}</div>
      <div class="win-form-grid">
        <label>Perfil vinculado
          <select class="field" id="shared-profile-select">
            ${profiles.map((p) => `<option value="${esc(p.id)}" ${p.id === selectedProfileId ? "selected" : ""}>${esc(p.displayName)} · ${esc(p.workspaceName || p.workspaceId)}${p.needsAuthentication ? " · vuelve a iniciar sesión" : ""}</option>`).join("")}
          </select>
        </label>
        <label>Ámbito / banda
          <select class="field" id="shared-band-select">
            <option value="" ${!selectedBandId ? "selected" : ""}>Biblioteca de la iglesia</option>
            ${bands.map((b) => `<option value="${esc(b.id)}" ${b.id === selectedBandId ? "selected" : ""}>${esc(b.name)}</option>`).join("")}
          </select>
        </label>
      </div>
      <div class="win-actions-row">
        <button type="button" class="btn primary" id="shared-activate-btn">Abrir perfil y banda</button>
        <button type="button" class="btn" id="shared-refresh-bands-btn">Actualizar bandas</button>
        ${hasActive ? `<button type="button" class="btn" id="shared-reconnect-btn">Sincronizar ahora</button>` : ""}
      </div>
    </div>` : `<div class="win-empty"><strong>No hay iglesias vinculadas</strong>Usa una invitación de tu iglesia o accede en Configuración avanzada.</div>`;

    const inviteCard = `<div class="win-card">
      <div class="win-card-head"><h3>Unirme con código o invitación</h3><span class="win-badge">Habitual</span></div>
      ${hasActive ? `<details><summary class="btn">Vincular otro código o iglesia</summary><div id="shared-link-host" class="win-form-stack"></div></details>` : `<div id="shared-link-host" class="win-form-stack"></div>`}
    </div>`;

    contentEl.innerHTML = `<div class="shared-columns">${activePanel}${inviteCard}</div>`;

    if (hasProfiles) {
      contentEl.querySelector("#shared-profile-select").onchange = (e) => {
        selectedProfileId = e.target.value;
        rosterCache = null;
        renderWorkspace();
      };
      contentEl.querySelector("#shared-band-select").onchange = (e) => {
        selectedBandId = e.target.value;
      };
      contentEl.querySelector("#shared-activate-btn").onclick = runSafe(async () => {
        if (!selectedProfileId) throw new Error("Selecciona un perfil válido.");
        await send({ action: "activate", id: selectedProfileId, band: selectedBandId || null });
        setStatus("Perfil y banda activados.");
        await refresh();
      });
      contentEl.querySelector("#shared-refresh-bands-btn").onclick = runSafe(async () => {
        if (!selectedProfileId) throw new Error("Selecciona un perfil válido.");
        await send({ action: "bands", id: selectedProfileId });
        setStatus("Lista de bandas actualizada.");
        await refresh();
      });
      const recon = contentEl.querySelector("#shared-reconnect-btn");
      if (recon) recon.onclick = runSafe(async () => {
        await send({ action: "reconnect" });
        setStatus("Sincronización solicitada al servidor.");
        await refresh();
      });
    }

    const linkHost = contentEl.querySelector("#shared-link-host");
    linkHost.innerHTML = `
      <label>Código o enlace de invitación <input class="field" id="shared-link-code" type="password" autocomplete="off" /></label>
      <button type="button" class="btn" id="shared-load-profiles">Comprobar invitación</button>
      <div id="shared-legacy-invite">
      <label>Perfil existente <select class="field" id="shared-invite-profile"><option value="">Crear identidad nueva</option></select></label>
      ${hasProfiles ? `<label>Identidad al unirte <select class="field" id="shared-link-existing"><option value="">Nueva identidad en este dispositivo</option>${profiles.map((p) => `<option value="${esc(p.id)}">Unir a ${esc(p.displayName)} (${esc(p.workspaceName || p.workspaceId)})</option>`).join("")}</select></label>` : ""}
        <label>Nombre visible <input class="field" id="shared-link-name" /></label>
      </div>
      <label>Nombre de este dispositivo <input class="field" id="shared-link-label" value="Proyecta" /></label>
      <div class="win-actions-row"><button type="button" class="btn primary" id="shared-link-submit">Vincular dispositivo</button></div>`;
    const codeInput = linkHost.querySelector("#shared-link-code");
    const legacy = linkHost.querySelector("#shared-legacy-invite");
    const inviteProfile = linkHost.querySelector("#shared-invite-profile");
    const existing = linkHost.querySelector("#shared-link-existing");
    const name = linkHost.querySelector("#shared-link-name");
    let individual = false;
    codeInput.oninput = () => {
      individual = false;
      legacy.hidden = false;
      inviteProfile.replaceChildren(new Option("Crear identidad nueva", ""));
      if (existing) existing.value = "";
    };
    linkHost.querySelector('#shared-load-profiles').onclick = runSafe(async () => {
      const raw = codeInput.value;
      const {server,secret}=parseInviteInput(raw,'','');
      const result=await send({action:'invitationProfiles',base:server,token:secret});
      if (raw !== codeInput.value) return;
      individual = result.kind === "individual" || result.kind === "device";
      legacy.hidden = individual;
      inviteProfile.replaceChildren(new Option("Crear identidad nueva", ""));
      if (individual) {
        setStatus(result.kind === "device"
          ? "Vínculo de dispositivo válido. Puedes asociarlo al mismo perfil."
          : "Invitación individual válida. Confirma para incorporar este dispositivo.");
      } else {
        for (const p of result.profiles) inviteProfile.add(new Option(p.displayName, p.userId));
      }
    });
    inviteProfile.onchange = () => { if (inviteProfile.value) name.value = inviteProfile.selectedOptions[0].textContent; };
    linkHost.querySelector("#shared-link-submit").onclick = runSafe(async () => {
      const existingProfileId = individual ? "" : existing?.value;
      const profileId = individual ? "" : inviteProfile.value;
      if(existingProfileId && profileId) throw new Error('Elige un perfil de la iglesia o una identidad vinculada, no ambos.');
      const raw = codeInput.value;
      codeInput.value = "";
      const { server, secret } = parseInviteInput(raw, "", "");
      const linked = await send({
        action: "link",
        base: server,
        token: secret,
        name: individual ? "" : name.value,
        label: linkHost.querySelector("#shared-link-label").value,
        ...(existingProfileId ? { existingProfileId } : {}),
        ...(profileId ? { profileId } : {}),
      });
      if (linked?.linkedProfileId) {
        selectedProfileId = linked.linkedProfileId;
        await send({ action: "activate", id: linked.linkedProfileId, band: null });
      }
      setStatus("Dispositivo vinculado correctamente.");
      await refresh();
    });
  }

  function renderLibrarySection() {
    if (!state.active) {
      setSaveAvailability(false);
      contentEl.innerHTML = `<div class="win-empty"><strong>Selecciona e inicia una sesión</strong>Activa un perfil en «Mi perfil e iglesia» para ver el cancionero oficial, propuestas y repertorios publicados.</div>`;
      return;
    }

    if (activeEditor?.kind === "song") {
      const source = activeEditor.source;
      const recovered = activeEditor.recovered?.draft;
      const draftId = activeEditor.recovered?.id || activeEditor.draftId || crypto.randomUUID();
      activeEditor.draftId = draftId;
      contentEl.innerHTML = `<div class="win-card">
        <div class="win-card-head"><h3>Propuesta de canción</h3><button type="button" class="small-btn" id="shared-editor-back">← Volver</button></div>
        <div class="win-form-grid">
          <label>Título <input class="field" id="sh-song-title" value="${esc(recovered?.title || source?.song.title || "")}" /></label>
          <label>Tonalidad <input class="field" id="sh-song-key" value="${esc(recovered?.key || source?.song.key || "")}" /></label>
        </div>
        <label>Letra y acordes ChordPro <textarea class="field" id="sh-song-chart" rows="12">${esc(recovered?.chart || source?.song.chords || source?.song.slides.map((s) => s.chordsBody || s.body).join("\n\n") || "")}</textarea></label>
        <div class="win-actions-row">
          <button type="button" class="btn" id="sh-song-draft">Guardar borrador local</button>
          <button type="button" class="btn primary" id="sh-song-propose">Enviar propuesta</button>
        </div>
      </div>`;
      const getDraft = () => ({
        editor: "song",
        title: contentEl.querySelector("#sh-song-title").value,
        key: contentEl.querySelector("#sh-song-key").value,
        chart: contentEl.querySelector("#sh-song-chart").value,
        source: source || recovered?.source || null,
      });
      const saveLocal = runSafe(async () => {
        const draft=getDraft(), original=source || recovered?.source || null;
        await send({ action: "saveDraft", scope: state.active.scope, id: draftId, draft });
        const song=await send({action:"prepareSong",title:draft.title,key:draft.key,chart:draft.chart,id:original?.id || draftId,original:original?.song || null});
        await send({action:"stageSong",scope:state.active.scope,song,baseVersion:original?.version || 0,baseRevision:original?.revision || null});
        setStatus("Borrador guardado localmente.");
        setSaveAvailability(false);
      });
      setSaveAvailability(true, saveLocal, "Guardar borrador");
      for (const id of ["#sh-song-title", "#sh-song-key", "#sh-song-chart"]) {
        contentEl.querySelector(id).oninput = () => setSaveAvailability(true, saveLocal, "Guardar borrador");
      }
      contentEl.querySelector("#shared-editor-back").onclick = () => { activeEditor = null; renderWorkspace(); };
      contentEl.querySelector("#sh-song-draft").onclick = saveLocal;
      contentEl.querySelector("#sh-song-propose").onclick = runSafe(async () => {
        const d = getDraft();
        await send({ action: "saveDraft", scope: state.active.scope, id: draftId, draft: d });
        const song = await send({
          action: "prepareSong", title: d.title, key: d.key, chart: d.chart,
          id: source?.id || null, original: source?.song || null,
        });
        activeEditor = null;
        await queueOp("song.propose", crypto.randomUUID(), source?.version || 0, { song, baseRevision: source?.revision || null });
      });
      return;
    }

    if (activeEditor?.kind === "reader") {
      setSaveAvailability(false);
      const { song, targetKey } = activeEditor;
      contentEl.innerHTML = `<div class="win-card">
        <div class="win-card-head"><h3>Lectura personal · ${esc(song.title)}</h3><button type="button" class="small-btn" id="shared-editor-back">← Volver</button></div>
        <div class="win-form-grid">
          <label>Tono personal (semitonos, no modifica el global)
            <select class="field" id="sh-reader-offset">${Array.from({ length: 25 }, (_, i) => `<option value="${i - 12}" ${i - 12 === 0 ? "selected" : ""}>${i - 12} semitonos</option>`).join("")}</select>
          </label>
          <div class="win-actions-row" style="align-self:end"><button type="button" class="btn primary" id="sh-reader-save">Guardar mi tono</button></div>
        </div>
        <pre class="shared-reader-pre" id="sh-reader-chart">Cargando…</pre>
      </div>`;
      contentEl.querySelector("#shared-editor-back").onclick = () => { activeEditor = null; renderWorkspace(); };
      const offsetEl = contentEl.querySelector("#sh-reader-offset");
      const chartEl = contentEl.querySelector("#sh-reader-chart");
      const pref = drafts.find((r) => r.draft.editor === "personalTone" && r.draft.songId === song.id);
      if (pref) offsetEl.value = String(pref.draft.semitones || 0);
      const draw = runSafe(async () => {
        const v = await send({ action: "personalView", song, targetKey, semitones: Number(offsetEl.value) });
        chartEl.textContent = `${v.key}\n\n${v.chords || v.slides.map((s) => s.chordsBody || s.body).join("\n\n")}`;
      });
      offsetEl.onchange = draw;
      contentEl.querySelector("#sh-reader-save").onclick = runSafe(async () => {
        await send({ action: "saveDraft", scope: state.active.scope, id: song.id, draft: { editor: "personalTone", songId: song.id, semitones: Number(offsetEl.value) } });
        setStatus("Tonalidad personal guardada localmente.");
      });
      draw();
      return;
    }

    setSaveAvailability(false);
    const pending = state.active.pending || [];
    const syncBanner = `<div class="win-card shared-sync-banner">
      <div>
        <strong>Estado de sincronización</strong>
        <p class="subheading" id="sh-sync-status-text">${esc(state.active.connection)} · ${Number.isInteger(state.active.availableSongs) ? state.active.availableSongs : songs.length} canciones disponibles · ${publications.length} repertorios publicados · ${pending.length} pendiente(s)</p>
      </div>
      <div class="win-actions-row">
        <button type="button" class="btn primary" id="sh-sync-now">Sincronizar cancionero</button>
        <button type="button" class="btn" id="sh-new-song">+ Nueva propuesta</button>
      </div>
    </div>`;

    const pendingCard = pending.length ? `<div class="win-card">
      <div class="win-card-head"><h3>Pendientes y conflictos (${pending.length})</h3><span class="win-badge is-warn">Requiere atención</span></div>
      ${pending.map((op, i) => `<div class="win-list-row">
        <div><strong>${esc(op.action)}</strong><small>${esc(op.entityId)}</small></div>
        <div class="win-actions-row">
          <button type="button" class="small-btn" data-sh-drop="${i}">Conservar remoto</button>
          <button type="button" class="small-btn primary" data-sh-rebase="${i}">Reenviar</button>
        </div>
      </div>`).join("")}
    </div>` : "";

    const songsCard = `<div class="win-card">
      <div class="win-card-head"><h3>Cancionero oficial (${songs.length})</h3></div>
      <div class="win-list-scroll">
        ${songs.length ? songs.map((entry, i) => `<div class="win-list-row">
          <div><strong>${esc(entry.song?.title || entry.id)}</strong><small>r${entry.revision}${entry.deleted ? " · Papelera" : ""}</small></div>
          <div class="win-actions-row">
            <button type="button" class="small-btn" data-sh-read="${i}">Leer</button>
            <button type="button" class="small-btn" data-sh-edit="${i}">Proponer</button>
            <button type="button" class="small-btn" data-sh-trash="${i}">${entry.deleted ? "Restaurar" : "Papelera"}</button>
          </div>
        </div>`).join("") : `<div class="win-empty">Sin canciones sincronizadas todavía.</div>`}
      </div>
    </div>`;

    const pubsCard = `<div class="win-card">
      <div class="win-card-head"><h3>Repertorios publicados (${publications.length})</h3></div>
      <p class="subheading">Las publicaciones no reemplazan el servicio activo en directo.</p>
      <div class="win-list-scroll">
        ${publications.length ? publications.map((p, i) => `<div class="win-list-row">
          <div><strong>${esc(p.name)}</strong><small>Revisión ${p.revision} · ${p.entries?.length || 0} cantos</small></div>
          <div class="win-actions-row">
            ${openPublication ? `<button type="button" class="small-btn primary" data-sh-open-pub="${i}">Abrir como servicio</button>` : ""}
          </div>
        </div>`).join("") : `<div class="win-empty">Sin repertorios publicados.</div>`}
      </div>
    </div>`;

    const proposalsCard = `<div class="win-card">
      <div class="win-card-head"><h3>Propuestas (${proposals.length})</h3><span class="win-badge">Revisión</span></div>
      <div class="win-list-scroll">
        ${proposals.length ? proposals.map((p, i) => {
          const dec = decisions.find((d) => d.id === p.id)?.decision;
          return `<div class="win-list-row is-column">
            <div class="win-list-row-top"><strong>${esc(p.song.title)}</strong><span class="win-badge">${esc(dec || "Pendiente")}</span></div>
            <pre class="shared-mini-pre">${esc(p.song.slides.map((s) => s.chordsBody || s.body).join("\n\n").slice(0, 300))}</pre>
            ${!dec ? `<div class="win-actions-row">
              <button type="button" class="small-btn primary" data-sh-dec="approve" data-sh-p="${i}">Aprobar</button>
              <button type="button" class="small-btn" data-sh-dec="return" data-sh-p="${i}">Devolver</button>
              <button type="button" class="small-btn danger" data-sh-dec="reject" data-sh-p="${i}">Rechazar</button>
            </div>` : ""}
          </div>`;
        }).join("") : `<div class="win-empty">No hay propuestas pendientes.</div>`}
      </div>
    </div>`;

    const draftsCard = drafts.length ? `<div class="win-card">
      <div class="win-card-head"><h3>Borradores recuperables (${drafts.length})</h3></div>
      <div class="win-list-scroll">
        ${drafts.map((rec, i) => `<div class="win-list-row">
          <div><strong>${esc(rec.draft.title || rec.draft.name || rec.draft.song?.title || "Borrador guardado")}</strong><small>${esc(rec.draft.editor || rec.draft.queuedOperation?.action || "local")}</small></div>
          ${(rec.draft.editor === "song" || rec.draft.song) ? `<button type="button" class="small-btn" data-sh-rec="${i}">Recuperar</button>` : ""}
        </div>`).join("")}
      </div>
    </div>` : "";

    const setlistsCard = state.active.bandId ? `<div class="win-card">
      <div class="win-card-head"><h3>Repertorios borrador (${setlists.length})</h3></div>
      <div class="win-list-scroll">
        ${setlists.map((s, i) => `<div class="win-list-row">
          <div><strong>${esc(s.name)}</strong><small>v${s.version} · ${s.entries?.length || 0} cantos</small></div>
          <div class="win-actions-row">
            <button type="button" class="small-btn primary" data-sh-pub="${i}">Publicar</button>
          </div>
        </div>`).join("") || '<p class="subheading">Sin repertorios borrador en esta banda.</p>'}
      </div>
    </div>` : "";

    const eventsCard = state.active.bandId ? `<div class="win-card">
      <div class="win-card-head"><h3>Eventos e historial (${events.length} / ${performances.length})</h3><button type="button" class="small-btn" id="sh-open-history">Abrir historial y estadísticas →</button></div>
      <div class="win-list-scroll">
        ${events.map((ev) => `<div class="win-list-row"><div><strong>${esc(ev.name)}</strong><small>${esc(ev.startsAt)}</small></div></div>`).join("")}
        ${performances.map((item, i) => {
          const voided = perfVoids.some((v) => v.id === item.id);
          return `<div class="win-list-row">
            <div><strong>${esc(item.songTitle || songs.find((s) => s.id === item.songId)?.song.title || item.songId)}</strong><small>${esc(item.eventName)} · r${item.revision}${voided ? " · Anulada" : ""}</small></div>
            ${!voided ? `<button type="button" class="small-btn danger" data-sh-void="${i}">Anular</button>` : ""}
          </div>`;
        }).join("") || (!events.length ? '<p class="subheading">Sin eventos registrados.</p>' : "")}
      </div>
    </div>` : "";

    contentEl.innerHTML = `${syncBanner}${pendingCard}<div class="shared-columns">${songsCard}${pubsCard}${proposalsCard}${draftsCard}${setlistsCard}${eventsCard}</div>`;

    contentEl.querySelectorAll("[data-sh-rec]").forEach((btn) => {
      const rec = drafts[Number(btn.dataset.shRec)];
      btn.onclick = () => {
        if (rec.draft.editor === "song") activeEditor = { kind: "song", source: null, recovered: rec };
        else if (rec.draft.song) activeEditor = {
          kind: "song",
          source: songs.find((s) => s.id === rec.draft.song.id) || null,
          recovered: { id: crypto.randomUUID(), draft: { editor: "song", title: rec.draft.song.title, key: rec.draft.song.key, chart: rec.draft.song.slides.map((s) => s.chordsBody || s.body).join("\n\n") } },
        };
        renderWorkspace();
      };
    });
    contentEl.querySelectorAll("[data-sh-pub]").forEach((btn) => {
      const s = setlists[Number(btn.dataset.shPub)];
      btn.onclick = runSafe(async () => {
        if (!s.entries?.length) throw new Error("Añade al menos una canción antes de publicar.");
        if (s.entries.some((e) => e.proposalId)) throw new Error("Aprueba las propuestas pendientes antes de publicar.");
        await queueOp("setlist.publish", s.id, s.version, { bandId: state.active.bandId });
      });
    });
    contentEl.querySelector("#sh-open-history")?.addEventListener("click", () => {
      activeSection = "history";
      localStorage.setItem("proyecta-shared-section", activeSection);
      renderWorkspace();
    });
    contentEl.querySelectorAll("[data-sh-void]").forEach((btn) => {
      const item = performances[Number(btn.dataset.shVoid)];
      btn.onclick = runSafe(async () => {
        const reason = prompt("Motivo de anulación o corrección:");
        if (reason === null) return;
        await queueOp("performance.void", item.id, 1, { bandId: state.active.bandId, eventId: item.eventId, reason });
      });
    });

    contentEl.querySelector("#sh-sync-now").onclick = runSafe(async () => {
      const profile=state.profiles.find(p=>p.id===state.active.id);
      if(!confirm(`¿Sincronizar las canciones locales con ${profile?.workspaceName || profile?.workspaceId || "la iglesia activa"}?`)) return;
      const result=await send({ action: "syncLocalSongbook", scope:state.active.scope });
      setStatus(`${result.queued} cambio(s) preparado(s); revisa los pendientes y conflictos.`);
      await refresh();
    });
    contentEl.querySelector("#sh-new-song").onclick = () => { activeEditor = { kind: "song", source: null }; renderWorkspace(); };
    contentEl.querySelectorAll("[data-sh-read]").forEach((btn) => {
      btn.onclick = () => { activeEditor = { kind: "reader", song: songs[Number(btn.dataset.shRead)].song, targetKey: null }; renderWorkspace(); };
    });
    contentEl.querySelectorAll("[data-sh-edit]").forEach((btn) => {
      btn.onclick = () => { activeEditor = { kind: "song", source: songs[Number(btn.dataset.shEdit)] }; renderWorkspace(); };
    });
    contentEl.querySelectorAll("[data-sh-trash]").forEach((btn) => {
      const entry = songs[Number(btn.dataset.shTrash)];
      btn.onclick = runSafe(() => queueOp(entry.deleted ? "song.restore" : "song.trash", entry.id, entry.version, {}));
    });
    contentEl.querySelectorAll("[data-sh-open-pub]").forEach((btn) => {
      const pub = publications[Number(btn.dataset.shOpenPub)];
      btn.onclick = runSafe(async () => {
        if (!confirm("Abrir esta revisión como servicio local. No se permite mientras hay directo activo.")) return;
        await openPublication(pub.id);
        onClose?.();
      });
    });
    contentEl.querySelectorAll("[data-sh-dec]").forEach((btn) => {
      const p = proposals[Number(btn.dataset.shP)];
      const decision = btn.dataset.shDec;
      btn.onclick = runSafe(async () => {
        const autoApprove = decision === "approve" && confirm("¿Confirmar autoaprobación explícita si esta propuesta es tuya? Requiere autorización administrativa.");
        await queueOp("proposal.decide", p.id, 1, { decision, autoApprove });
      });
    });
    contentEl.querySelectorAll("[data-sh-drop]").forEach((btn) => {
      const op = pending[Number(btn.dataset.shDrop)];
      btn.onclick = runSafe(async () => {
        if (!confirm("Se retira el envío pendiente. El borrador original se conserva.")) return;
        await send({ action: "resolve", scope: state.active.scope, id: op.id, replacement: null, draft: {} });
        await refresh();
      });
    });
    contentEl.querySelectorAll("[data-sh-rebase]").forEach((btn) => {
      const op = pending[Number(btn.dataset.shRebase)];
      btn.onclick = runSafe(async () => {
        const remote = (op.action.startsWith("setlist.") ? setlists : op.action.startsWith("event.") ? events : songs)
          .find((s) => s.id === op.entityId || s.id === op.document?.song?.id);
        if (!remote) throw new Error("No hay revisión remota para rebasar.");
        if (!confirm("Reenviar tu borrador sobre la revisión remota descargada.")) return;
        const replacement = { ...op, id: crypto.randomUUID(), baseVersion: remote.version };
        if (op.action === "song.propose" || op.action === "song.sync") {
          if (op.action === "song.propose") replacement.entityId = crypto.randomUUID();
          replacement.document = { ...op.document, baseRevision: remote.revision };
        }
        await send({ action: "resolve", scope: state.active.scope, id: op.id, replacement, draft: replacement.document });
        await refresh();
      });
    });
  }

  function renderGroupsOrMembers(onlyMembers) {
    setSaveAvailability(false);
    const prof = state.profiles?.find((p) => p.id === selectedProfileId);
    if (!prof) {
      contentEl.innerHTML = `<div class="win-empty"><strong>Sin perfil vinculado</strong>Vincula un perfil en «Mi perfil e iglesia» primero.</div>`;
      return;
    }
    const bands = prof.bands || [];
    const currentBand = bands.find((b) => b.id === selectedBandId) || bands[0];
    if (!selectedBandId && currentBand) selectedBandId = currentBand.id;

    if (onlyMembers) {
      const selfMember = rosterCache?.members?.find((m) => m.userId === prof.userId);
      const isAdmin = selfMember ? selfMember.role === "admin" : true;
      contentEl.innerHTML = `<div class="win-card">
        <div class="win-card-head"><h3>Integrantes de la iglesia · ${esc(prof.workspaceName || prof.workspaceId)}</h3><button type="button" class="btn primary" id="sh-load-roster">Cargar integrantes</button></div>
        ${isAdmin ? `<label>Nombre del nuevo integrante <input class="field" id="sh-new-member" maxlength="100" /></label><div class="win-actions-row"><button type="button" class="btn" id="sh-create-member">Crear integrante</button></div>` : '<p class="subheading">Solo un administrador de la iglesia puede añadir, modificar o borrar integrantes.</p>'}
        <div id="sh-church-roster">${rosterCache ? "" : '<p class="subheading">Pulsa «Cargar integrantes» para consultar roles y membresías autorizadas.</p>'}</div>
      </div>`;
      const reloadMembers = async () => {
        rosterCache = await send({ action: "account", id: prof.id, operation: { kind: "members" } });
        try {
          await send({ action: "bands", id: prof.id });
          state = await send({ action: "status" });
        } catch { /* Preserve roster refresh if bands fail offline. */ }
        drawRoster();
      };
      const drawRoster = () => {
        const host = contentEl.querySelector("#sh-church-roster");
        if (!rosterCache?.members?.length) { host.innerHTML = '<p class="subheading">Sin integrantes cargados.</p>'; return; }
        const loadedSelf = rosterCache.members.find((m) => m.userId === prof.userId);
        const canManage = loadedSelf ? loadedSelf.role === "admin" : true;
        const accept = rosterCache.singleAdmin && loadedSelf && !canManage ? `<details>
          <summary>Aceptar relevo de administración</summary>
          <label>Código de relevo <input class="field" id="sh-transfer-code" type="password" /></label>
          <label>Nueva contraseña de administración <input class="field" id="sh-transfer-password" type="password" autocomplete="new-password" /></label>
          <button type="button" class="btn" id="sh-transfer-accept">Aceptar el cargo</button>
        </details>` : "";
        host.innerHTML = accept + rosterCache.members.map((person, idx) => `<div class="win-list-row">
          <div><strong>${esc(person.displayName)}</strong><small>${esc(person.role)}${person.isOwner ? " · Propietario" : ""}</small></div>
          ${canManage && !person.isOwner ? `<div class="win-actions-row">
            <input class="field" data-sh-name="${idx}" value="${esc(person.displayName)}" maxlength="100" aria-label="Nombre de ${esc(person.displayName)}" />
            <select class="field" data-sh-role="${idx}" aria-label="Rol de ${esc(person.displayName)}">
              <option value="viewer" ${person.role === "viewer" ? "selected" : ""}>Lector / miembro</option>
              <option value="editor" ${person.role === "editor" ? "selected" : ""}>Editor</option>
              ${rosterCache.singleAdmin ? "" : `<option value="admin" ${person.role === "admin" ? "selected" : ""}>Administrador</option>`}
            </select>
            <button type="button" class="small-btn primary" data-sh-save-member="${idx}">Guardar cambios</button>
            ${person.canInvite ? `<button type="button" class="small-btn" data-sh-invite-member="${idx}">Generar invitación individual</button><div data-sh-member-invitation="${idx}"></div>` : ""}
            ${rosterCache.canOfferSuccession ? `<button type="button" class="small-btn" data-sh-transfer="${idx}">Proponer relevo</button><div data-sh-transfer-result="${idx}"></div>` : ""}
            ${person.userId !== prof.userId ? `<button type="button" class="small-btn danger" data-sh-delete-member="${idx}">Eliminar integrante</button>` : ""}
          </div>` : ""}
        </div>`).join("");
        const acceptBtn = host.querySelector("#sh-transfer-accept");
        if (acceptBtn) acceptBtn.onclick = runSafe(async () => {
          if (!confirm("¿Aceptar la administración de esta iglesia y cerrar tus sesiones anteriores?")) return;
          const code = host.querySelector("#sh-transfer-code");
          const pw = host.querySelector("#sh-transfer-password");
          const operation = {kind:"acceptSuccession",token:code.value.trim(),password:pw.value};
          pw.value = "";
          await send({action:"account",id:prof.id,operation});
          code.value = "";
          setStatus("Relevo completado. Entra como administrador con tu nueva contraseña.");
        });
        host.querySelectorAll("[data-sh-transfer]").forEach(btn => {
          const idx = Number(btn.dataset.shTransfer);
          const candidate = rosterCache.members[idx];
          btn.onclick = runSafe(async () => {
            if (!confirm(`¿Proponer a «${candidate.displayName}» como nuevo administrador?`)) return;
            const issued = await send({action:"account",id:prof.id,operation:{kind:"offerSuccession",user:candidate.userId}});
            host.querySelector(`[data-sh-transfer-result="${idx}"]`).innerHTML =
              `<label>Código de relevo (compartir en privado) <input class="field" readonly value="${esc(issued.token)}" /></label>`;
          });
        });
        host.querySelectorAll("[data-sh-invite-member]").forEach((btn) => {
          const idx = Number(btn.dataset.shInviteMember);
          const person = rosterCache.members[idx];
          btn.onclick = runSafe(async () => {
            const result = await send({ action: "account", id: prof.id, operation: { kind: "inviteMember", user: person.userId } });
            await showInvitation(prof, result, host.querySelector(`[data-sh-member-invitation="${idx}"]`), person.displayName);
          });
        });
        host.querySelectorAll("[data-sh-save-member]").forEach((btn) => {
          const idx = Number(btn.dataset.shSaveMember);
          const person = rosterCache.members[idx];
          btn.onclick = runSafe(async () => {
            const displayName = host.querySelector(`[data-sh-name="${idx}"]`).value.trim();
            if (!displayName) throw new Error("Introduce un nombre válido para el integrante.");
            const role = host.querySelector(`[data-sh-role="${idx}"]`);
            const roleChanged = role.value !== person.role;
            if (roleChanged && !confirm(`¿Cambiar el rol de «${person.displayName}» a «${role.selectedOptions[0].textContent}»?`)) return;
            await send({
              action: "account",
              id: prof.id,
              operation: { kind: "updateMember", user: person.userId, displayName, ...(roleChanged ? { role: role.value } : {}), expectedVersion: person.version },
            });
            await reloadMembers();
            setMessage(`Integrante actualizado: ${displayName}.`);
          });
        });
        host.querySelectorAll("[data-sh-delete-member]").forEach((btn) => {
          const idx = Number(btn.dataset.shDeleteMember);
          const person = rosterCache.members[idx];
          btn.onclick = runSafe(async () => {
            if (!confirm(`¿Eliminar a «${person.displayName}» de la iglesia? Se retirará de los grupos y se cerrarán sus sesiones activas.`)) return;
            await send({ action: "account", id: prof.id, operation: { kind: "deleteMember", user: person.userId } });
            await reloadMembers();
            setMessage(`Integrante eliminado: ${person.displayName}.`);
          });
        });
      };
      if (rosterCache) drawRoster();
      const createBtn = contentEl.querySelector('#sh-create-member');
      if (createBtn) createBtn.onclick = runSafe(async () => {
        const name=contentEl.querySelector('#sh-new-member').value.trim();
        if(!name) throw new Error('Introduce el nombre del integrante.');
        const key=JSON.stringify(['member',prof.id,name]);if(!bandOperations.has(key))bandOperations.set(key,crypto.randomUUID());
        await send({action:'account',id:prof.id,operation:{kind:'createMember',name,operation:bandOperations.get(key)}});
        bandOperations.delete(key);
        contentEl.querySelector('#sh-new-member').value='';
        await reloadMembers();
        setMessage(`Integrante creado: ${name}.`);
      });
      contentEl.querySelector("#sh-load-roster").onclick = runSafe(async () => {
        rosterCache = await send({ action: "account", id: prof.id, operation: { kind: "members" } });
        renderGroupsOrMembers(true);
      });
      return;
    }

    // Groups workspace
    const bandRoles = rosterCache?.bandMembers?.filter((m) => m.bandId === currentBand?.id) || [];
    const available = (rosterCache?.members || []).filter((m) => !(currentBand?.members || []).some((bm) => bm.userId === m.userId));
    contentEl.innerHTML = `<div class="shared-columns">
      <div class="win-card">
        <div class="win-card-head"><h3>Grupos de alabanza (${bands.length})</h3><button type="button" class="small-btn" id="sh-band-sync">Actualizar</button></div>
        ${bands.length ? `<label>Grupo seleccionado <select class="field" id="sh-group-select">${bands.map((b) => `<option value="${esc(b.id)}" ${b.id === currentBand?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></label>` : `<p class="subheading">No hay grupos creados.</p>`}
        ${currentBand ? `<div class="win-list-scroll" style="margin-top:10px">
          ${(currentBand.members || []).map((m, idx) => {
            const roleInfo = bandRoles.find((r) => r.userId === m.userId);
            const isProt = roleInfo ? (roleInfo.protected || roleInfo.role === "director") : false;
            const administrator = rosterCache?.members.some(person=>person.userId===prof.userId && person.role==="admin");
            const canManage = administrator || bandRoles.some(role=>role.userId===prof.userId && role.role==="director");
            const explicitDirector = rosterCache?.singleAdmin && rosterCache.members.some(person=>person.userId===m.userId && person.role!=="admin");
            return `<div class="win-list-row">
              <div><strong>${esc(m.displayName)}</strong><small>${roleInfo ? esc(roleInfo.role) : "Integrante"}</small></div>
              <div class="win-actions-row">
                ${administrator && roleInfo?.role==="director" && (!roleInfo.protected || explicitDirector) ? `<button type="button" class="small-btn" data-sh-undir="${idx}">Quitar dirección</button>` :
                  administrator && roleInfo && !roleInfo.protected && roleInfo.role!=="director" ? `<button type="button" class="small-btn" data-sh-dir="${idx}">Hacer director</button>` : ""}
                ${canManage && !isProt ? `<button type="button" class="small-btn danger" data-sh-rm="${idx}">Retirar</button>` : ""}
              </div>
            </div>`;
          }).join("") || '<p class="subheading">Sin integrantes en este grupo.</p>'}
        </div>` : ""}
        ${currentBand && available.length ? `<div class="win-actions-row" style="margin-top:10px">
          <select class="field" id="sh-add-member-select">${available.map((m) => `<option value="${esc(m.userId)}">${esc(m.displayName)} (${esc(m.role)})</option>`).join("")}</select>
          <button type="button" class="btn" id="sh-add-member-btn">Añadir</button>
        </div>` : ""}
        <div class="win-actions-row" style="margin-top:10px"><button type="button" class="small-btn" id="sh-load-group-roster">Cargar permisos de roles</button></div>
      </div>
      <div class="win-card">
        <div class="win-card-head"><h3>Crear nuevo grupo</h3><span class="win-badge">Administración</span></div>
        <label>Nombre del grupo <input class="field" id="sh-new-group-name" maxlength="100" /></label>
        <div class="win-actions-row"><button type="button" class="btn primary" id="sh-create-group-btn">Crear grupo</button></div>
      </div>
    </div>`;

    const groupSelect = contentEl.querySelector("#sh-group-select");
    if (groupSelect) groupSelect.onchange = (e) => { selectedBandId = e.target.value; renderWorkspace(); };
    contentEl.querySelector("#sh-band-sync").onclick = runSafe(async () => { await send({ action: "bands", id: prof.id }); await refresh(); });
    contentEl.querySelector("#sh-load-group-roster").onclick = runSafe(async () => {
      rosterCache = await send({ action: "account", id: prof.id, operation: { kind: "members" } });
      renderWorkspace();
    });
    const addBtn = contentEl.querySelector("#sh-add-member-btn");
    if (addBtn && currentBand) addBtn.onclick = runSafe(async () => {
      await send({ action: "account", id: prof.id, operation: { kind: "addBandMember", band: currentBand.id, user: contentEl.querySelector("#sh-add-member-select").value } });
      await send({ action: "bands", id: prof.id });
      rosterCache = await send({ action: "account", id: prof.id, operation: { kind: "members" } });
      await refresh();
    });
    contentEl.querySelector("#sh-create-group-btn").onclick = runSafe(async () => {
      const name = contentEl.querySelector("#sh-new-group-name").value.trim();
      if (!name || name.length > 100) throw new Error("Introduce un nombre de grupo válido.");
      const key = JSON.stringify([prof.id, name]);
      if (!bandOperations.has(key)) bandOperations.set(key, crypto.randomUUID());
      await send({ action: "account", id: prof.id, operation: { kind: "createBand", name, operation: bandOperations.get(key) } });
      bandOperations.delete(key);
      await send({ action: "bands", id: prof.id });
      await refresh();
    });
    contentEl.querySelectorAll("[data-sh-dir]").forEach((btn) => {
      const m = currentBand.members[Number(btn.dataset.shDir)];
      const info = bandRoles.find((r) => r.userId === m.userId);
      btn.onclick = runSafe(async () => {
        if (!confirm(`¿Asignar la dirección de «${currentBand.name}» a «${m.displayName}»?`)) return;
        await send({ action: "account", id: prof.id, operation: { kind: "setBandMemberRole", band: currentBand.id, user: m.userId, role: "director", expectedVersion: info.version } });
        rosterCache = await send({ action: "account", id: prof.id, operation: { kind: "members" } });
        await refresh();
      });
    });
    contentEl.querySelectorAll("[data-sh-undir]").forEach((btn) => {
      const m = currentBand.members[Number(btn.dataset.shUndir)];
      const info = bandRoles.find((r) => r.userId === m.userId);
      btn.onclick = runSafe(async () => {
        if (!confirm(`¿Retirar a «${m.displayName}» la dirección de «${currentBand.name}»?`)) return;
        await send({ action: "account", id: prof.id, operation: { kind: "setBandMemberRole", band: currentBand.id, user: m.userId, role: "member", expectedVersion: info.version } });
        rosterCache = await send({ action: "account", id: prof.id, operation: { kind: "members" } });
        await refresh();
      });
    });
    contentEl.querySelectorAll("[data-sh-rm]").forEach((btn) => {
      const m = currentBand.members[Number(btn.dataset.shRm)];
      btn.onclick = runSafe(async () => {
        if (!confirm("¿Retirar este integrante del grupo?")) return;
        await send({ action: "account", id: prof.id, operation: { kind: "removeBandMember", band: currentBand.id, user: m.userId } });
        await send({ action: "bands", id: prof.id });
        await refresh();
      });
    });
  }

  async function showInvitation(prof, res, box, recipient) {
    const code = new URL(prof.base === DEFAULT_API_BASE ? DEFAULT_PWA_ORIGIN : prof.base);
    code.hash = res.token;
    let qrImg = "";
    try {
      const qr = await send({ action: "qr", text: code.href });
      if (qr?.svg) qrImg = `<img class="lan-qr" src="data:image/svg+xml;base64,${btoa(qr.svg)}" alt="Código QR temporal" style="width:150px;height:150px;margin-top:8px" />`;
    } catch { /* optional */ }
    box.innerHTML = `<div class="win-form-stack" style="margin-top:10px">
      <label>Vínculo de un uso (privado) <input class="field" data-sh-inv-url type="password" readonly value="${esc(code.href)}" /></label>
      <div class="win-actions-row">
        <button type="button" class="small-btn" data-sh-toggle-url>Mostrar / ocultar</button>
        <button type="button" class="small-btn primary" data-sh-copy-url>Copiar código</button>
      </div>
      <small>Caduca: ${esc(new Date(res.expiresAt).toLocaleString())}</small>
      ${qrImg}
    </div>`;
    box.querySelector("[data-sh-toggle-url]").onclick = () => {
      const inp = box.querySelector("[data-sh-inv-url]");
      inp.type = inp.type === "password" ? "text" : "password";
    };
    box.querySelector("[data-sh-copy-url]").onclick = async () => {
      await navigator.clipboard?.writeText(code.href);
      setStatus("Código de vinculación copiado.");
    };
    if (recipient && res.invitationId) {
      const revoke = document.createElement("button");
      revoke.type = "button";
      revoke.className = "small-btn danger";
      revoke.textContent = "Revocar invitación";
      revoke.onclick = runSafe(async () => {
        if (!confirm(`¿Revocar la invitación de «${recipient}»?`)) return;
        await send({ action: "account", id: prof.id, operation: { kind: "revokeInvitation", invitation: res.invitationId } });
        box.textContent = "Invitación revocada";
      });
      box.append(revoke);
    }
  }

  function renderInvitesSection() {
    setSaveAvailability(false);
    const prof = state.profiles?.find((p) => p.id === selectedProfileId);
    if (!prof) {
      contentEl.innerHTML = `<div class="win-empty"><strong>Sin perfil vinculado</strong>Activa un perfil para emitir invitaciones o revisar dispositivos.</div>`;
      return;
    }
    contentEl.innerHTML = `<div class="shared-columns">
      <div class="win-card">
        <div class="win-card-head"><h3>Vincular otro dispositivo</h3></div>
        <div class="win-actions-row">
          <button type="button" class="btn primary" id="sh-gen-device">Generar QR temporal</button>
        </div>
        <div id="sh-invite-result"></div>
      </div>
      <div class="win-card">
        <div class="win-card-head"><h3>Dispositivos vinculados</h3><button type="button" class="small-btn" id="sh-load-devices">Ver dispositivos</button></div>
        <div id="sh-devices-list">${devicesCache?.profileId === prof.id ? "" : '<p class="subheading">Consulta y revoca dispositivos autorizados de tu cuenta.</p>'}</div>
      </div>
    </div>`;

    contentEl.querySelector("#sh-gen-device").onclick = runSafe(async () => {
      const res = await send({ action: "account", id: prof.id, operation: { kind: "deviceLink" } });
      await showInvitation(prof, res, contentEl.querySelector("#sh-invite-result"));
    });

    const drawDevices = () => {
      const host = contentEl.querySelector("#sh-devices-list");
      const devices = devicesCache.devices;
      if (!devices.length) { host.innerHTML = '<p class="subheading">No hay dispositivos.</p>'; return; }
      host.innerHTML = devices.map((d, idx) => `<div class="win-list-row">
        <div><strong>${esc(d.label)}</strong><small>${d.current ? "Este dispositivo · " : ""}${d.revoked_at ? "Revocado" : "No revocado"}</small></div>
        ${!d.revoked_at ? `<button type="button" class="small-btn danger" data-sh-revoke-dev="${idx}">Revocar</button>` : ""}
      </div>`).join("");
      host.querySelectorAll("[data-sh-revoke-dev]").forEach((btn) => {
        const d = devices[Number(btn.dataset.shRevokeDev)];
        btn.onclick = runSafe(async () => {
          if (!confirm("¿Revocar todas las sesiones de este dispositivo?")) return;
          await send({ action: "account", id: prof.id, operation: { kind: "revoke", device: d.id } });
          const result = await send({ action: "account", id: prof.id, operation: { kind: "sessions" } });
          devicesCache = { profileId: prof.id, devices: result.devices || [] };
          await refresh();
        });
      });
    };
    if (devicesCache?.profileId === prof.id) drawDevices();
    contentEl.querySelector("#sh-load-devices").onclick = runSafe(async () => {
      const res = await send({ action: "account", id: prof.id, operation: { kind: "sessions" } });
      devicesCache = { profileId: prof.id, devices: res.devices || [] };
      drawDevices();
    });
  }

  function renderSecuritySection() {
    setSaveAvailability(false);
    const prof = state.profiles?.find((p) => p.id === selectedProfileId);
    contentEl.innerHTML = `<div class="shared-columns">
      <div class="win-card">
        <div class="win-card-head"><h3>Acceso local</h3></div>
        <p class="subheading">Deja de sincronizar y conserva el cancionero local. Puedes volver a abrir un perfil desde «Mi perfil e iglesia».</p>
      </div>
      ${prof ? `<div class="win-card">
        <div class="win-card-head"><h3>Sesión y cambios de seguridad</h3><span class="win-badge">Administración</span></div>
        <details><summary>Iniciar sesión en un perfil que tiene contraseña</summary>
          <label>Contraseña de este perfil <input class="field" id="sh-account-password" type="password" autocomplete="current-password" /></label>
          <button type="button" class="btn" id="sh-account-login">Iniciar sesión en el perfil seleccionado</button>
        </details>
        <p class="subheading">Las operaciones habituales (como crear integrantes, grupos o invitaciones) no piden reforzar sesión. Solo los cambios de seguridad piden contraseña de refuerzo.</p>
        <label>Contraseña administrativa (refuerzo de 5 min para cambios de seguridad) <input class="field" id="sh-stepup-pw" type="password" autocomplete="off" /></label>
        <div class="win-actions-row">
          <button type="button" class="btn primary" id="sh-reinforce-btn">Reforzar sesión</button>
          <button type="button" class="btn danger" id="sh-revoke-self-btn">Revocar sesión actual</button>
        </div>
      </div>` : ""}
    </div>`;
    if (prof) {
      contentEl.querySelector("#sh-account-login").onclick = runSafe(async () => {
        const input = contentEl.querySelector("#sh-account-password");
        const password = input.value;
        input.value = "";
        const linked = await send({action:"accountLogin",id:prof.id,password,label:"Proyecta"});
        if (linked?.linkedProfileId) await send({action:"activate",id:linked.linkedProfileId,band:null});
        await refresh();
      });
      contentEl.querySelector("#sh-reinforce-btn").onclick = runSafe(async () => {
        const inp = contentEl.querySelector("#sh-stepup-pw");
        const pw = inp.value;
        inp.value = "";
        await send({ action: "account", id: prof.id, operation: { kind: "reinforce", password: pw } });
        setStatus("Sesión reforzada temporalmente (5 minutos).");
      });
      contentEl.querySelector("#sh-revoke-self-btn").onclick = runSafe(async () => {
        if (!confirm("¿Revocar esta sesión en el servidor? Los borradores locales se conservan.")) return;
        await send({ action: "account", id: prof.id, operation: { kind: "revoke", device: null } });
        await send({ action: "lock" });
        await refresh();
      });
    }
  }

  function renderAdvancedSection() {
    setSaveAvailability(false);
    const prof = reloginTarget || state.profiles?.find((p) => p.id === selectedProfileId);
    const defaultChurch = reloginTarget?.workspaceName || prof?.workspaceName || "Atelier";
    const defaultName = reloginTarget?.displayName || "";
    const defaultBase = reloginTarget?.base || prof?.base || DEFAULT_API_BASE;
    contentEl.innerHTML = `<div class="shared-columns">
      <div class="win-card">
        <div class="win-card-head"><h3>Acceso como propietario o administrador</h3><span class="win-badge">Avanzado</span></div>
        <div class="win-form-stack">
          <label>Iglesia (nombre) <input class="field" id="sh-adm-church" value="${esc(defaultChurch)}" /></label>
          <label>Nombre visible (opcional si único admin) <input class="field" id="sh-adm-name" value="${esc(defaultName)}" /></label>
          <label>Contraseña del administrador <input class="field" id="sh-adm-pw" type="password" autocomplete="off" /></label>
          <label>Nombre del dispositivo <input class="field" id="sh-adm-label" value="Proyecta" /></label>
          <label>Servidor API HTTPS <input class="field" id="sh-adm-base" value="${esc(defaultBase)}" /></label>
          <div class="win-actions-row"><button type="button" class="btn primary" id="sh-adm-submit">Entrar como administrador</button></div>
        </div>
      </div>
      ${recoveryCard()}
      <div class="win-card">
        <div class="win-card-head"><h3>Crear iglesia adicional</h3><span class="win-badge">Plataforma</span></div>
        <div class="win-form-stack">
          <label>Servidor API <input class="field" id="sh-cw-base" value="${esc(DEFAULT_API_BASE)}" /></label>
          <label>Token de plataforma <input class="field" id="sh-cw-token" type="password" autocomplete="off" /></label>
          <label>Nombre de la iglesia <input class="field" id="sh-cw-church" /></label>
          <label>Nombre visible del propietario <input class="field" id="sh-cw-owner" /></label>
          <label>Contraseña administrativa (mín. 15 caracteres) <input class="field" id="sh-cw-pw" type="password" autocomplete="off" /></label>
          <div class="win-actions-row"><button type="button" class="btn" id="sh-cw-submit">Crear iglesia autorizada</button></div>
        </div>
      </div>
    </div>`;

    contentEl.querySelector("#sh-adm-submit").onclick = runSafe(async () => {
      const pwEl = contentEl.querySelector("#sh-adm-pw");
      const pw = pwEl.value;
      pwEl.value = "";
      const loginRes = await send({
        action: "adminLogin",
        base: contentEl.querySelector("#sh-adm-base").value.trim() || DEFAULT_API_BASE,
        workspaceName: contentEl.querySelector("#sh-adm-church").value.trim(),
        displayName: contentEl.querySelector("#sh-adm-name").value.trim(),
        password: pw,
        label: contentEl.querySelector("#sh-adm-label").value.trim() || "Proyecta",
      });
      reloginTarget = null;
      if (loginRes?.linkedProfileId) {
        selectedProfileId = loginRes.linkedProfileId;
        await send({ action: "activate", id: loginRes.linkedProfileId, band: selectedBandId || null });
      }
      setStatus("Sesión administrativa iniciada.");
      activeSection = "profile";
      await refresh();
    });

    bindRecovery("#sh-adm-base");

    contentEl.querySelector("#sh-cw-submit").onclick = runSafe(async () => {
      const tokEl = contentEl.querySelector("#sh-cw-token");
      const pwEl = contentEl.querySelector("#sh-cw-pw");
      const token = tokEl.value.trim();
      const pw = pwEl.value;
      tokEl.value = "";
      pwEl.value = "";
      await send({
        action: "createWorkspace",
        base: contentEl.querySelector("#sh-cw-base").value.trim() || DEFAULT_API_BASE,
        token,
        workspaceName: contentEl.querySelector("#sh-cw-church").value,
        name: contentEl.querySelector("#sh-cw-owner").value,
        password: pw,
      });
      setStatus("Iglesia adicional creada.");
      activeSection = "profile";
      await refresh();
    });
  }

  function renderWorkspace() {
    updateHeader();
    if (!state) return;
    if (lockBtn) lockBtn.hidden = !state.unlocked;
    if (!state.unlocked) { renderLockedView(); return; }
    switch (activeSection) {
      case "profile": renderProfileSection(); break;
      case "library": renderLibrarySection(); break;
      case "history":
        if (!state.active) {
          setSaveAvailability(false);
          contentEl.innerHTML = `<div class="win-empty"><strong>Selecciona e inicia una sesión</strong>Activa un perfil para consultar historial musical confirmado y estadísticas.</div>`;
          break;
        }
        if (!rosterCache && !rosterFetching) {
          rosterFetching = true;
          void send({ action: "account", id: state.active.id, operation: { kind: "members" } })
            .then((r) => { rosterCache = r; if (!stopped && activeSection === "history") renderWorkspace(); })
            .catch(() => {})
            .finally(() => { rosterFetching = false; });
        }
        historyPanel.render({ contentEl, state, songs, publications, setlists, events, performances, perfVoids, drafts, rosterCache, setSaveAvailability });
        break;
      case "groups": renderGroupsOrMembers(false); break;
      case "members": renderGroupsOrMembers(true); break;
      case "invites": renderInvitesSection(); break;
      case "security": renderSecuritySection(); break;
      case "advanced": renderAdvancedSection(); break;
    }
  }

  root.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-shared-nav]");
    if (nav) {
      activeSection = nav.dataset.sharedNav;
      activeEditor = null;
      localStorage.setItem("proyecta-shared-section", activeSection);
      renderWorkspace();
      return;
    }
    const act = e.target.closest("[data-shared]")?.dataset.shared;
    if (act === "close") { onClose?.(); return; }
    if (act === "refresh") { runSafe(refresh)(); return; }
    if (act === "relogin") {
      const prof = state?.profiles?.find((p) => p.id === (state?.active?.id || selectedProfileId));
      reloginTarget = prof ? { workspaceName: prof.workspaceName || "", displayName: prof.displayName || "", base: prof.base || DEFAULT_API_BASE } : {};
      activeSection = "advanced";
      localStorage.setItem("proyecta-shared-section", activeSection);
      renderWorkspace();
      contentEl.querySelector("#sh-adm-pw")?.focus();
      return;
    }
    if (act === "local-only") { runSafe(async () => { await send({ action: "localOnly" }); setStatus("Modo solo local. Abre un perfil para volver a conectar."); await refresh(); })(); return; }
    if (act === "save" && saveCurrentAction) { saveCurrentAction(); return; }
  });

  runSafe(refresh)();
  return () => { stopped = true; clearTimeout(syncTimer); };
}
