const invoke = (...args) => window.__TAURI__?.core.invoke(...args);
const roles = { operator: "Operador", public: "Público", stage: "Escenario" };
const presets = { operator: "public", public: "public", stage: "director" };
const fields = {
  current: "Contenido actual",
  next: "Siguiente diapositiva",
  song: "Siguiente canción",
  chords: "Acordes y tonalidad",
  notes: "Notas privadas",
  alert: "Avisos",
  clock: "Reloj",
  reference: "Referencia",
};
const fonts = ["Segoe UI", "Arial", "Georgia", "Verdana", "Tahoma"];
const controls = { open: "Activar", close: "Cerrar", hide: "Ocultar", show: "Mostrar", black: "Negro", restore: "Quitar negro" };
const QUALITY_PRESETS = {
  low: { label: "Baja (60%)", quality: 60 },
  medium: { label: "Equilibrada (78%)", quality: 78 },
  high: { label: "Alta (90%)", quality: 90 },
};
const CAPTURE_STORAGE_KEY = "proyecta-capture-settings";

const escape = text => String(text ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const option = (value, label, active) => `<option value="${escape(value)}" ${String(value) === String(active) ? "selected" : ""}>${escape(label)}</option>`;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function layout(displays) {
  const x = Math.min(...displays.map(display => display.x));
  const y = Math.min(...displays.map(display => display.y));
  const width = Math.max(...displays.map(display => display.x + display.width)) - x;
  const height = Math.max(...displays.map(display => display.y + display.height)) - y;
  return { x, y, width, height };
}

function loadCapturePrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(CAPTURE_STORAGE_KEY) || "{}");
    return {
      fpsMode: saved.fpsMode === "custom" ? "custom" : "auto",
      customFps: Math.min(240, Math.max(1, Number(saved.customFps) || 60)),
      defaultResolution: [160, 320, 640, 960, 1280].includes(Number(saved.defaultResolution)) ? Number(saved.defaultResolution) : 640,
      defaultQuality: Object.hasOwn(QUALITY_PRESETS, saved.defaultQuality) ? saved.defaultQuality : "medium",
      exclusive: Boolean(saved.exclusive),
      enlarged: Boolean(saved.enlarged),
      perMonitor: saved.perMonitor && typeof saved.perMonitor === "object" ? saved.perMonitor : {},
    };
  } catch {
    return {
      fpsMode: "auto",
      customFps: 60,
      defaultResolution: 640,
      defaultQuality: "medium",
      exclusive: false,
      enlarged: false,
      perMonitor: {},
    };
  }
}

function saveCapturePrefs(prefs) {
  try { localStorage.setItem(CAPTURE_STORAGE_KEY, JSON.stringify(prefs)); } catch { /* ignore storage quota errors */ }
}

function monitorKey(display, index) {
  return display?.id || `${display?.x ?? 0},${display?.y ?? 0}#${index}`;
}

export function computeAdaptiveFps(monitors, index, prefs) {
  const display = monitors[index];
  const refreshHz = display?.refreshHz || 60;
  const activeCount = prefs.exclusive ? 1 : Math.max(1, monitors.length);
  if (prefs.fpsMode === "custom") {
    return {
      requestedFps: prefs.customFps,
      refreshHz: display?.refreshHz || null,
      budgetFps: prefs.customFps,
      reason: prefs.customFps > refreshHz ? "refresh" : null,
    };
  }
  const tierCap = activeCount <= 2 ? 60 : activeCount <= 4 ? 30 : 15;
  const budgetFps = Math.max(1, Math.min(refreshHz, tierCap));
  return {
    requestedFps: budgetFps,
    refreshHz: display?.refreshHz || null,
    budgetFps,
    reason: activeCount > 2 ? "budget" : null,
  };
}

export function parseCapturePacket(raw) {
  const u8 = raw instanceof Uint8Array
    ? raw
    : raw instanceof ArrayBuffer
      ? new Uint8Array(raw)
      : Array.isArray(raw)
        ? Uint8Array.from(raw)
        : new Uint8Array(raw?.buffer || raw);
  if (u8.byteLength < 36 || u8[0] !== 80 || u8[1] !== 67 || u8[2] !== 65 || u8[3] !== 80) {
    throw new Error("Paquete de captura inválido");
  }
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const backend = u8[5] === 1 ? "DXGI" : "GDI";
  const hasFrame = (u8[6] & 1) !== 0;
  const quality = u8[7];
  const seq = Number(view.getBigUint64(8, true));
  const width = view.getUint32(16, true);
  const height = view.getUint32(20, true);
  const captureUs = view.getUint32(24, true);
  const scaleUs = view.getUint32(28, true);
  const encodeUs = view.getUint32(32, true);
  const payload = hasFrame ? u8.subarray(36) : null;
  return { backend, hasFrame, quality, seq, width, height, captureUs, scaleUs, encodeUs, payload };
}

export function mountDisplays(root, { floating = false, onClose } = {}) {
  let panel, geometry = "", selected = "", selectedIndex = -1;
  let mode = floating ? "radar" : "config", stopped = false, generation = 0;
  let refreshTicket = 0;
  const prefs = loadCapturePrefs();
  const telemetry = new Map();
  let activePumps = new Map();

  root.innerHTML = floating ? `<div class="screen-workspace is-floating">
    <div class="screen-toolbar">
      <button type="button" class="btn" data-mode="radar">Radar (sin vídeo)</button>
      <button type="button" class="btn" data-mode="capture">Captura real</button>
      <button type="button" class="btn" data-screen="rescue">Rescatar cursor</button>
    </div>
    <div class="screen-toolbar capture-settings" hidden>
      <label>Modo FPS
        <select class="field" data-capture="fps-mode">
          ${option("auto", "Automático (adaptable)", prefs.fpsMode)}
          ${option("custom", "Personalizado", prefs.fpsMode)}
        </select>
      </label>
      <label data-capture-custom-wrap ${prefs.fpsMode === "custom" ? "" : "hidden"}>FPS solicitado
        <input class="field" type="number" min="1" max="240" step="1" data-capture="custom-fps" value="${prefs.customFps}" />
      </label>
      <label>Resolución (<span data-capture="monitor-target">Global</span>)
        <select class="field" data-capture="resolution">
          ${[160, 320, 640, 960, 1280].map(n => option(n, n + " px", prefs.defaultResolution)).join("")}
        </select>
      </label>
      <label>Calidad (<span data-capture="monitor-quality-target">Global</span>)
        <select class="field" data-capture="quality">
          ${Object.entries(QUALITY_PRESETS).map(([k, v]) => option(k, v.label, prefs.defaultQuality)).join("")}
        </select>
      </label>
      <label><input type="checkbox" data-capture="exclusive" ${prefs.exclusive ? "checked" : ""}> Capturar solo seleccionado</label>
      <label><input type="checkbox" data-capture="enlarge" ${prefs.enlarged ? "checked" : ""}> Ampliar seleccionado</label>
    </div>
    <p class="screen-mode" role="status"></p>
    <div class="screen-capture-telemetry" role="status" hidden></div>
    <p class="screen-error" role="alert"></p>
    <div class="screen-map-box"><div class="screen-map"></div></div>
    <div class="screen-expanded" hidden></div>
    <div class="screen-configuration" hidden></div>
  </div>` : `<div class="screen-workspace">
    <header class="win-workspace-header screen-topbar">
      <div class="win-header-title">
        <h2>Pantallas y salidas</h2>
        <p class="screen-mode" role="status"></p>
      </div>
      <div class="win-header-actions">
        <div class="screen-mode-tabs" role="group" aria-label="Modo de pantallas">
          <button type="button" class="btn" data-mode="config">Asignar salidas</button>
          <button type="button" class="btn" data-mode="radar">Radar (sin vídeo)</button>
          <button type="button" class="btn" data-mode="capture">Captura real</button>
        </div>
        <button type="button" class="btn" data-screen="identify">Identificar</button>
        <button type="button" class="btn" data-screen="rescue">Rescatar cursor</button>
        <button type="button" class="btn" data-screen="float">Flotante</button>
        <button type="button" class="btn" data-screen="close" aria-label="Cerrar pantallas">Cerrar ✕</button>
      </div>
    </header>
    <p class="screen-error" role="alert"></p>
    <div class="screen-workspace-grid">
      <aside class="screen-left-pane" aria-label="Monitores detectados">
        <div class="win-card-head"><h3>Monitores</h3><span class="win-badge" data-screen-count>0</span></div>
        <div class="screen-monitor-list"></div>
      </aside>
      <section class="screen-center-pane" aria-label="Distribución física y monitorización">
        <div class="screen-toolbar capture-settings" hidden>
          <label>Modo FPS
            <select class="field" data-capture="fps-mode">
              ${option("auto", "Automático (adaptable)", prefs.fpsMode)}
              ${option("custom", "Personalizado", prefs.fpsMode)}
            </select>
          </label>
          <label data-capture-custom-wrap ${prefs.fpsMode === "custom" ? "" : "hidden"}>FPS solicitado
            <input class="field" type="number" min="1" max="240" step="1" data-capture="custom-fps" value="${prefs.customFps}" />
          </label>
          <label>Resolución (<span data-capture="monitor-target">Global</span>)
            <select class="field" data-capture="resolution">
              ${[160, 320, 640, 960, 1280].map(n => option(n, n + " px", prefs.defaultResolution)).join("")}
            </select>
          </label>
          <label>Calidad (<span data-capture="monitor-quality-target">Global</span>)
            <select class="field" data-capture="quality">
              ${Object.entries(QUALITY_PRESETS).map(([k, v]) => option(k, v.label, prefs.defaultQuality)).join("")}
            </select>
          </label>
          <label><input type="checkbox" data-capture="exclusive" ${prefs.exclusive ? "checked" : ""}> Solo seleccionado</label>
          <label><input type="checkbox" data-capture="enlarge" ${prefs.enlarged ? "checked" : ""}> Ampliar</label>
        </div>
        <div class="screen-capture-telemetry" role="status" hidden></div>
        <div class="screen-map-box"><div class="screen-map"></div></div>
        <div class="screen-expanded" hidden></div>
      </section>
      <aside class="screen-right-pane" aria-label="Inspector de pantalla">
        <div class="screen-configuration"></div>
      </aside>
    </div>
  </div>`;

  const monitorListEl = root.querySelector(".screen-monitor-list");
  const countBadge = root.querySelector("[data-screen-count]");

  const map = root.querySelector(".screen-map");
  const config = root.querySelector(".screen-configuration");
  const expanded = root.querySelector(".screen-expanded");
  const telemetryBox = root.querySelector(".screen-capture-telemetry");
  const resSelect = root.querySelector('[data-capture="resolution"]');
  const qualSelect = root.querySelector('[data-capture="quality"]');
  const fpsModeSelect = root.querySelector('[data-capture="fps-mode"]');
  const customFpsWrap = root.querySelector("[data-capture-custom-wrap]");
  const customFpsInput = root.querySelector('[data-capture="custom-fps"]');
  const monitorTargetLabel = root.querySelector('[data-capture="monitor-target"]');
  const monitorQualityLabel = root.querySelector('[data-capture="monitor-quality-target"]');

  function error(message = "") { root.querySelector(".screen-error").textContent = message; }

  function monitorCaptureSettings(index) {
    const display = panel?.monitors?.[index];
    const key = monitorKey(display, index);
    const custom = prefs.perMonitor[key] || {};
    const baseRes = Number(custom.resolution) || prefs.defaultResolution;
    const resolution = prefs.enlarged && index === selectedIndex ? Math.max(baseRes, Math.min(1280, baseRes * 2)) : baseRes;
    const qualityKey = custom.quality && Object.hasOwn(QUALITY_PRESETS, custom.quality) ? custom.quality : prefs.defaultQuality;
    return {
      key,
      baseRes,
      resolution,
      qualityKey,
      quality: QUALITY_PRESETS[qualityKey].quality,
    };
  }

  function syncCaptureControlsForSelected() {
    if (!panel?.monitors?.length || selectedIndex < 0) {
      monitorTargetLabel.textContent = "Global";
      monitorQualityLabel.textContent = "Global";
      resSelect.value = String(prefs.defaultResolution);
      qualSelect.value = prefs.defaultQuality;
      return;
    }
    const { baseRes, qualityKey } = monitorCaptureSettings(selectedIndex);
    const shortName = `M${selectedIndex + 1}`;
    monitorTargetLabel.textContent = shortName;
    monitorQualityLabel.textContent = shortName;
    resSelect.value = String(baseRes);
    qualSelect.value = qualityKey;
  }

  function stopWorkers() {
    invoke?.("capture_stop", { x: null, y: null }).catch(() => {});
  }

  function clearFrames() {
    generation++;
    activePumps.clear();
    telemetry.clear();
    stopWorkers();
    root.querySelectorAll(".screen-map canvas, .screen-expanded canvas").forEach(node => node.remove());
    root.querySelectorAll(".screen-frame-status").forEach(node => { node.textContent = ""; });
    telemetryBox.innerHTML = "";
  }

  function ensureCanvas(container, altLabel = "") {
    let canvas = container.querySelector("canvas");
    if (!canvas) {
      canvas = document.createElement("canvas");
      if (altLabel) canvas.setAttribute("aria-label", altLabel);
      container.prepend(canvas);
    }
    return canvas;
  }

  function drawBitmap(canvas, bitmap) {
    if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
    }
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }

  function renderTelemetrySummary() {
    renderMonitorList();
    if (mode !== "capture" || !panel?.monitors?.length) {
      telemetryBox.hidden = true;
      return;
    }
    telemetryBox.hidden = false;
    const focusIndex = selectedIndex >= 0 ? selectedIndex : 0;
    const display = panel.monitors[focusIndex];
    const plan = computeAdaptiveFps(panel.monitors, focusIndex, prefs);
    const stat = telemetry.get(focusIndex) || {};
    const avgPipelineMs = stat.avgTotalMs || 0;
    const maxSustainable = avgPipelineMs > 0 ? Math.floor(1000 / avgPipelineMs) : null;
    let throttleText = "Rendimiento fluido";
    let throttleClass = "is-ok";
    if (stat.staticIdle) {
      throttleText = "Sin cambios en pantalla (reutilización DXGI)";
      throttleClass = "is-idle";
    } else if (plan.reason === "refresh" || (stat.presentedFps && plan.requestedFps > (plan.refreshHz || 60) && stat.presentedFps < plan.requestedFps)) {
      throttleText = `Limitado por refresco (${plan.refreshHz || 60} Hz)`;
      throttleClass = "is-warn";
    } else if (maxSustainable && maxSustainable < plan.budgetFps && stat.presentedFps > 0 && stat.presentedFps < plan.budgetFps * 0.85) {
      throttleText = `Limitado por rendimiento (~${maxSustainable} FPS máx., ${avgPipelineMs.toFixed(1)} ms/frame)`;
      throttleClass = "is-warn";
    } else if (plan.reason === "budget") {
      throttleText = `Presupuesto adaptado (${panel.monitors.length} monitores)`;
      throttleClass = "is-ok";
    }

    const activeCount = prefs.exclusive ? 1 : panel.monitors.length;
    const stageText = stat.lastBreakdown
      ? `Cap ${stat.lastBreakdown.capMs} ms · Esc ${stat.lastBreakdown.scaleMs} ms · Enc ${stat.lastBreakdown.encMs} ms · IPC ${stat.lastBreakdown.ipcMs} ms · Dec ${stat.lastBreakdown.decMs} ms · Pint ${stat.lastBreakdown.paintMs} ms · ${stat.lastBreakdown.kb} KB (${stat.backend})`
      : "Iniciando captura…";

    telemetryBox.innerHTML = `
      <div class="capture-metrics-row">
        <span><strong>M${focusIndex + 1} · ${escape(display.name)}</strong></span>
        <span>Solicitado: <strong>${prefs.fpsMode === "auto" ? `Auto (${plan.budgetFps} FPS)` : `${plan.requestedFps} FPS`}</strong></span>
        <span>Refresco: <strong>${plan.refreshHz ? `${plan.refreshHz} Hz` : "N/D"}</strong></span>
        <span>Efectivo: <strong>${stat.presentedFps ? `${stat.presentedFps.toFixed(1)} FPS` : "—"}</strong></span>
        <span>Activos: <strong>${activeCount}/${panel.monitors.length}</strong></span>
        <span class="capture-throttle ${throttleClass}">${escape(throttleText)}</span>
      </div>
      <div class="capture-metrics-detail">${escape(stageText)}</div>`;
  }

  function renderMonitorList() {
    if (!monitorListEl || !panel) return;
    const displays = panel.monitors || [];
    if (countBadge) countBadge.textContent = String(displays.length);
    monitorListEl.innerHTML = displays.map((d, index) => {
      const assignment = d.id ? panel.assignments[d.id] : null;
      const outState = assignment && panel.active[assignment.slot];
      const stateLabel = assignment
        ? (assignment.role === "operator" ? "Operador" : (outState?.enabled ? (outState.hidden ? "Oculta" : outState.black ? "Negro" : "Activa") : "Cerrada"))
        : "Sin asignar";
      const stat = telemetry.get(index);
      const fpsLabel = mode === "capture" && stat?.presentedFps ? ` · ${stat.presentedFps.toFixed(0)} FPS` : "";
      return `<button type="button" class="screen-list-item ${index === selectedIndex ? "active" : ""}" data-select-monitor="${index}" aria-pressed="${index === selectedIndex}">
        <div class="screen-list-item-head"><strong>${index + 1} · ${escape(d.name)}</strong><span class="win-badge">${escape(assignment ? roles[assignment.role] : "Libre")}</span></div>
        <small>${d.width}×${d.height}${d.refreshHz ? ` · ${d.refreshHz} Hz` : ""} · ${stateLabel}${fpsLabel}</small>
      </button>`;
    }).join("") || '<p class="subheading">No hay monitores activos.</p>';
  }

  function renderMap() {
    const displays = panel.monitors;
    map.innerHTML = "";
    renderMonitorList();
    if (!displays.length) {
      map.textContent = "Windows no detecta ninguna pantalla";
      return;
    }
    const bounds = layout(displays);
    map.style.aspectRatio = bounds.width + " / " + bounds.height;
    map.style.maxWidth = 56 * bounds.width / bounds.height + "vh";
    displays.forEach((display, index) => {
      const assignment = panel.assignments[display.id];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "screen-tile";
      button.dataset.monitor = index;
      const hz = display.refreshHz ? ` · ${display.refreshHz} Hz` : "";
      button.title = `${display.name} · ${display.width}×${display.height}${hz} · (${display.x}, ${display.y}) · ${Math.round(display.scale * 96)} DPI`;
      button.style.left = (display.x - bounds.x) / bounds.width * 100 + "%";
      button.style.top = (display.y - bounds.y) / bounds.height * 100 + "%";
      button.style.width = display.width / bounds.width * 100 + "%";
      button.style.height = display.height / bounds.height * 100 + "%";
      button.innerHTML = `<span class="screen-tile-badge">${index + 1} · ${escape(assignment ? roles[assignment.role] : display.name)}${display.refreshHz ? ` · ${display.refreshHz}Hz` : ""}</span><small class="screen-frame-status"></small>`;
      map.append(button);
    });
  }

  function highlight() {
    syncCaptureControlsForSelected();
    const cursor = panel.cursor;
    for (const node of root.querySelectorAll("[data-select-monitor]")) {
      const index = Number(node.dataset.selectMonitor);
      node.classList.toggle("active", index === selectedIndex);
      node.setAttribute("aria-pressed", index === selectedIndex);
    }
    for (const node of map.querySelectorAll("[data-monitor]")) {
      const index = Number(node.dataset.monitor);
      const display = panel.monitors[index];
      const active = cursor && display && cursor[0] >= display.x && cursor[0] < display.x + display.width
        && cursor[1] >= display.y && cursor[1] < display.y + display.height;
      node.classList.toggle("cursor-monitor", Boolean(active) && mode !== "config");
      node.setAttribute("aria-pressed", index === selectedIndex);
    }
  }

  function renderProfile(id, creating = false) {
    const host = config.querySelector(".screen-profile-editor");
    if (!host) return;
    const profile = creating ? { ...panel.profiles.public, name: "Nuevo perfil" } : panel.profiles[id];
    if (!profile) { host.innerHTML = ""; return; }
    const order = [...profile.fields, ...Object.keys(fields).filter(key => !profile.fields.includes(key))];
    host.innerHTML = `<form class="screen-profile-form">
      <div class="screen-toolbar screen-profile-actions"><button class="btn primary" name="operation" value="${creating ? "new" : "save"}">Guardar perfil</button>
      ${creating ? "" : '<button class="btn" name="operation" value="duplicate">Duplicar perfil</button>'}</div>
      <label>Nombre <input class="field" name="name" maxlength="80" required value="${escape(profile.name)}"></label>
      <label><input type="checkbox" name="useTheme" ${profile.useTheme !== false ? "checked" : ""}> En público, usar el tema de la canción/general (desmarcar para usar el estilo de este perfil)</label>
      <label>Fuente <select class="field" name="font">${fonts.map(font => option(font, font, profile.font)).join("")}</select></label>
      <label>Tamaño <input class="field" type="number" name="size" min="16" max="120" required value="${profile.size}"></label>
      <label>Texto <input type="color" name="foreground" value="${escape(profile.foreground)}"></label>
      <label>Fondo <input type="color" name="background" value="${escape(profile.background)}"></label>
      <label>Margen (%) <input class="field" type="number" name="margin" min="0" max="20" required value="${profile.margin}"></label>
      <label>Alineación <select class="field" name="align">${[["left", "Izquierda"], ["center", "Centro"], ["right", "Derecha"]].map(([key, label]) => option(key, label, profile.align)).join("")}</select></label>
      <fieldset><legend>Elementos en orden de lectura</legend>${order.map(key => `<div class="screen-profile-field">
        <label><input type="checkbox" name="fields" value="${key}" ${profile.fields.includes(key) ? "checked" : ""}> ${fields[key]}</label>
        <button type="button" class="small-btn" data-order="up" aria-label="Subir ${fields[key]}">↑</button>
        <button type="button" class="small-btn" data-order="down" aria-label="Bajar ${fields[key]}">↓</button>
      </div>`).join("")}</fieldset>
    </form>`;
  }

  function renderConfig(profileId) {
    renderMonitorList();
    if (floating) { config.hidden = true; return; }
    config.hidden = false;
    const display = panel.monitors[selectedIndex];
    const assignment = selected ? panel.assignments[selected] : null;
    const state = assignment && panel.active[assignment.slot];
    const assignedProfile = assignment?.profile || "public";
    const editing = profileId || config.querySelector("[data-profile-editor]")?.value || assignedProfile;
    const roleOptions = Object.entries(roles);
    const outputButtons = (target, values) => values.map(control => `<button type="button" class="small-btn" data-control="${control}" data-role="${target}">${controls[control]}</button>`).join("");
    const disconnected = Object.entries(panel.assignments).filter(([id]) => !panel.monitors.some(display => display.id === id));
    config.innerHTML = `
      ${panel.monitors.some(d => d.duplicated) ? '<p role="status">Windows presenta una pantalla duplicada o ambigua. Usa Extender para asignarla de forma independiente.</p>' : ""}
      <div class="win-card">
        <div class="win-card-head"><h3>${display ? `Pantalla ${selectedIndex + 1} · ${escape(display.name)}` : "Sin selección"}</h3></div>
        ${display ? `<p class="subheading">${display.width}×${display.height}${display.refreshHz ? ` · ${Number(display.refreshHz).toFixed(1).replace(/\.0$/, "")} Hz` : ""} · ${display.rotation === null ? (display.width >= display.height ? "horizontal" : "vertical") : display.rotation + "°"} · (${display.x}, ${display.y}) · ${Math.round(display.scale * 96)} DPI</p>` : ""}
        ${selected && !display?.recoverable ? "<p class='subheading'>Se identifica por conector. Si se desconecta, reactiva manualmente.</p>" : ""}
        ${display && !selected ? '<p class="subheading">No se puede reconocer inequívocamente.</p>' : ""}
        <div class="screen-toolbar screen-drag-roles"><span class="subheading">Asignar rápido:</span>${roleOptions.map(([key, label]) => `<button type="button" class="small-btn" data-drag-role="${key}" draggable="true">${label}</button>`).join("")}</div>
        ${selected ? `<div class="win-form-grid">
          <label>Salida <select class="field" data-assign="role">${option("", "Sin asignar", assignment?.role || "")}${roleOptions.map(([key, label]) => option(key, label, assignment?.role)).join("")}</select></label>
          ${assignment && assignment.role !== "operator" ? `<label>Perfil <select class="field" data-assign="profile">${Object.entries(panel.profiles).map(([id, p]) => option(id, p.name, assignedProfile)).join("")}</select></label>` : ""}
        </div>` : ""}
        ${assignment?.role === "public" ? `<label><input type="checkbox" data-auto-open ${assignment.autoOpen ? "checked" : ""}> Abrir al proyectar una selección</label>` : ""}
        ${assignment && assignment.role !== "operator" ? `<div class="screen-toolbar"><strong>${state?.enabled ? (state.hidden ? "Oculta" : state.black ? "Activada · negro" : "Activada") : "Cerrada"}</strong>${outputButtons("", Object.keys(controls))}</div>` : ""}
      </div>
      <div class="win-card">
        <div class="win-card-head"><h3>Control rápido por tipo</h3></div>
        ${["public", "stage"].map(role => `<div class="screen-toolbar"><strong>${roles[role]}</strong>${outputButtons(role, ["open", "close", "hide", "show"])}</div>`).join("")}
        ${disconnected.map(([id, a]) => `<div class="screen-toolbar"><span>${escape(a.name)} · ${roles[a.role]} · desconectada</span><button type="button" class="small-btn" data-forget="${escape(id)}">Quitar</button></div>`).join("")}
        <label>Atajo de rescate: Ctrl + Shift + <select class="field" data-rescue-key>${[0, 32, ...Array.from({ length: 26 }, (_, i) => 65 + i)].map(key => option(key, key === 0 ? "Desactivado" : key === 32 ? "Espacio" : String.fromCharCode(key), panel.rescueKey)).join("")}</select></label>
        ${panel.hotkeyConflict ? '<p role="status">El atajo está ocupado. Elige otra tecla o usa Rescatar cursor.</p>' : ""}
      </div>
      <details class="win-card" ${mode === "config" ? "open" : ""}>
        <summary class="win-card-head" style="cursor:pointer"><h3>Perfiles de salida</h3><button type="button" class="small-btn" data-screen="new-profile">Nuevo perfil</button></summary>
        <label style="margin-top:8px">Editar perfil <select class="field" data-profile-editor>${Object.entries(panel.profiles).map(([id, p]) => option(id, p.name, editing)).join("")}</select></label>
        <p class="subheading">En público solo están disponibles contenido, siguiente, referencia, reloj y avisos públicos.</p>
        <div class="screen-profile-editor"></div>
      </details>`;
    renderProfile(config.querySelector("[data-profile-editor]").value);
  }

  async function pumpMonitor(index, ticket) {
    let lastSeq = 0;
    const frameTimestamps = [];
    let emaTotalMs = 0;

    while (!stopped && ticket === generation && mode === "capture") {
      const displays = panel?.monitors || [];
      const display = displays[index];
      if (!display || document.hidden || (prefs.exclusive && index !== selectedIndex)) {
        await delay(100);
        continue;
      }
      const node = map.querySelector(`[data-monitor="${index}"]`);
      if (!node) {
        await delay(80);
        continue;
      }

      const plan = computeAdaptiveFps(displays, index, prefs);
      let effectiveTarget = plan.budgetFps;
      if (prefs.fpsMode === "auto" && emaTotalMs > 0) {
        const sustainable = Math.max(5, Math.floor(850 / emaTotalMs));
        effectiveTarget = Math.min(effectiveTarget, sustainable);
      }
      const settings = monitorCaptureSettings(index);
      const tReqStart = performance.now();

      try {
        const raw = await invoke("capture_display", {
          x: display.x,
          y: display.y,
          resolution: settings.resolution,
          quality: settings.quality,
          fps: effectiveTarget,
          lastSeq,
        });
        if (stopped || ticket !== generation || mode !== "capture") break;
        const tIpcDone = performance.now();
        const packet = parseCapturePacket(raw);
        const backendTotalMs = (packet.captureUs + packet.scaleUs + packet.encodeUs) / 1000;
        const ipcMs = Math.max(0, tIpcDone - tReqStart - backendTotalMs);

        if (packet.hasFrame && packet.payload) {
          lastSeq = packet.seq;
          const tDecStart = performance.now();
          const bitmap = await createImageBitmap(new Blob([packet.payload], { type: "image/jpeg" }));
          if (stopped || ticket !== generation || mode !== "capture") {
            bitmap.close();
            break;
          }
          const tDecDone = performance.now();

          await new Promise(resolve => requestAnimationFrame(resolve));
          if (stopped || ticket !== generation || mode !== "capture") {
            bitmap.close();
            break;
          }
          const tPaintStart = performance.now();
          drawBitmap(ensureCanvas(node), bitmap);
          if (prefs.enlarged && index === selectedIndex) {
            expanded.hidden = false;
            drawBitmap(ensureCanvas(expanded, "Monitor ampliado"), bitmap);
          }
          bitmap.close();
          const tPaintDone = performance.now();

          const status = node.querySelector(".screen-frame-status");
          if (status) status.textContent = "";

          const now = performance.now();
          frameTimestamps.push(now);
          while (frameTimestamps.length && now - frameTimestamps[0] > 1500) frameTimestamps.shift();
          const presentedFps = frameTimestamps.length >= 2
            ? ((frameTimestamps.length - 1) * 1000) / Math.max(1, frameTimestamps[frameTimestamps.length - 1] - frameTimestamps[0])
            : (frameTimestamps.length === 1 ? 1 : 0);

          const totalFrameMs = tPaintDone - tReqStart;
          emaTotalMs = emaTotalMs ? emaTotalMs * 0.7 + totalFrameMs * 0.3 : totalFrameMs;
          telemetry.set(index, {
            backend: packet.backend,
            presentedFps,
            avgTotalMs: emaTotalMs,
            staticIdle: false,
            lastBreakdown: {
              capMs: (packet.captureUs / 1000).toFixed(1),
              scaleMs: (packet.scaleUs / 1000).toFixed(1),
              encMs: (packet.encodeUs / 1000).toFixed(1),
              ipcMs: ipcMs.toFixed(1),
              decMs: (tDecDone - tDecStart).toFixed(1),
              paintMs: (tPaintDone - tPaintStart).toFixed(1),
              kb: Math.max(1, Math.round(packet.payload.byteLength / 1024)),
            },
          });
          const badge = node.querySelector(".screen-tile-badge");
          if (badge) {
            const assignment = panel.assignments[display.id];
            badge.textContent = `${index + 1} · ${assignment ? roles[assignment.role] : display.name} · ${presentedFps.toFixed(0)} FPS`;
          }
        } else {
          const prev = telemetry.get(index) || {};
          telemetry.set(index, { ...prev, staticIdle: packet.seq > 0, lastSeq: packet.seq });
        }
        renderTelemetrySummary();
      } catch (failure) {
        if (ticket === generation && mode === "capture") {
          node.querySelector("canvas")?.remove();
          const status = node.querySelector(".screen-frame-status");
          if (status) status.textContent = String(failure);
          await delay(250);
        }
      }

      const elapsed = performance.now() - tReqStart;
      const targetInterval = 1000 / Math.max(1, effectiveTarget);
      if (elapsed < targetInterval) {
        await delay(targetInterval - elapsed);
      }
    }
  }

  function syncCapturePumps() {
    if (stopped || mode !== "capture" || !panel?.monitors?.length) return;
    const ticket = generation;
    panel.monitors.forEach((display, index) => {
      const shouldRun = !prefs.exclusive || index === selectedIndex;
      if (shouldRun && !activePumps.has(index)) {
        const promise = pumpMonitor(index, ticket).finally(() => {
          if (activePumps.get(index) === promise) activePumps.delete(index);
        });
        activePumps.set(index, promise);
      } else if (!shouldRun && activePumps.has(index)) {
        activePumps.delete(index);
        invoke?.("capture_stop", { x: display.x, y: display.y }).catch(() => {});
        const tile = map.querySelector(`[data-monitor="${index}"]`);
        tile?.querySelector("canvas")?.remove();
      }
    });
    renderTelemetrySummary();
  }

  async function refresh(redraw = false) {
    const ticket = ++refreshTicket;
    const next = await invoke("display_panel");
    if (stopped || ticket !== refreshTicket) return;
    const key = JSON.stringify([next.monitors, next.assignments]);
    panel = next;
    error(panel.error || "");
    if (key !== geometry || redraw) {
      if (key !== geometry) {
        clearFrames();
        selectedIndex = selected ? panel.monitors.findIndex(d => d.id === selected) : -1;
        if (selectedIndex < 0) {
          selectedIndex = panel.monitors.length ? 0 : -1;
          selected = panel.monitors[selectedIndex]?.id || "";
        }
        geometry = key;
        renderMap();
        syncCaptureControlsForSelected();
      }
      renderConfig();
      if (mode === "capture") syncCapturePumps();
    }
    highlight();
  }

  function changeMode(value) {
    mode = value;
    clearFrames();
    root.querySelector(".capture-settings").hidden = mode !== "capture";
    expanded.hidden = mode !== "capture" || !prefs.enlarged;
    telemetryBox.hidden = mode !== "capture";
    root.querySelector(".screen-mode").textContent = {
      config: "Selecciona un monitor o arrastra un tipo de salida hasta él.",
      radar: "Radar de cursor. Haz clic en una pantalla para llevar el cursor a su centro.",
      capture: "Captura hardware local (DXGI/GPU). Solo reside en este PC.",
    }[mode];
    for (const button of root.querySelectorAll("[data-mode]")) button.setAttribute("aria-pressed", button.dataset.mode === mode);
    if (panel) {
      renderConfig();
      highlight();
      if (mode === "capture") syncCapturePumps();
    }
  }

  async function send(request) {
    await invoke("change_displays", { request });
    await refresh(true);
  }

  async function assign(index, role, profile = presets[role]) {
    const display = panel.monitors[index];
    if (!display?.id) throw new Error("La pantalla no se reconoce de forma inequívoca");
    selected = display.id;
    selectedIndex = index;
    await send({ action: "assign", id: selected, role: role || null, profile });
  }

  async function act(event) {
    const button = event.target.closest("button");
    if (!button || !root.contains(button)) return;
    if (button.dataset.mode) changeMode(button.dataset.mode);
    if (button.dataset.screen === "close") onClose?.();
    if (button.dataset.screen === "float") await invoke("open_radar");
    if (button.dataset.screen === "new-profile") renderProfile("public", true);
    if (button.dataset.screen === "identify") await send({ action: "identify" });
    if (button.dataset.screen === "rescue") await invoke("radar_rescue");
    if (button.dataset.screen === "jump") {
      const display = panel.monitors[selectedIndex];
      if (display) await invoke("radar_jump", {x:display.x, y:display.y});
    }
    if (button.dataset.dragRole && selectedIndex >= 0) await assign(selectedIndex, button.dataset.dragRole);
    if (button.dataset.selectMonitor !== undefined) {
      selectedIndex = Number(button.dataset.selectMonitor);
      selected = panel.monitors[selectedIndex]?.id || "";
      syncCaptureControlsForSelected();
      renderConfig();
      highlight();
      if (mode === "capture" && (prefs.enlarged || prefs.exclusive)) {
        clearFrames();
        syncCapturePumps();
      } else if (mode === "capture") {
        renderTelemetrySummary();
      }
      return;
    }
    if (button.dataset.monitor !== undefined) {
      selectedIndex = Number(button.dataset.monitor);
      selected = panel.monitors[selectedIndex]?.id || "";
      syncCaptureControlsForSelected();
      if (mode === "config") renderConfig();
      else {
        if (mode === "capture") {
          if (prefs.enlarged || prefs.exclusive) {
            clearFrames();
            syncCapturePumps();
          } else {
            renderTelemetrySummary();
          }
        }
        const display = panel.monitors[selectedIndex];
        if (display) await invoke("radar_jump", { x: display.x, y: display.y });
      }
      highlight();
    }
    if (button.dataset.control) {
      await send({ action: "output", id: button.dataset.role ? null : selected, role: button.dataset.role || null, control: button.dataset.control });
    }
    if (button.dataset.forget) await send({ action: "assign", id: button.dataset.forget, role: null });
    if (button.dataset.order) {
      const row = button.closest(".screen-profile-field");
      if (button.dataset.order === "up" && row.previousElementSibling?.matches(".screen-profile-field")) row.previousElementSibling.before(row);
      if (button.dataset.order === "down" && row.nextElementSibling) row.nextElementSibling.after(row);
    }
  }

  async function change(event) {
    const target = event.target;
    if (target.dataset.capture === "fps-mode") {
      prefs.fpsMode = target.value === "custom" ? "custom" : "auto";
      customFpsWrap.hidden = prefs.fpsMode !== "custom";
      saveCapturePrefs(prefs);
      renderTelemetrySummary();
    }
    if (target.dataset.capture === "custom-fps") {
      prefs.customFps = Math.min(240, Math.max(1, Number(target.value) || 60));
      target.value = String(prefs.customFps);
      saveCapturePrefs(prefs);
      renderTelemetrySummary();
    }
    if (target.dataset.capture === "resolution") {
      const value = Number(target.value);
      if (selectedIndex >= 0 && panel?.monitors?.[selectedIndex]) {
        const key = monitorKey(panel.monitors[selectedIndex], selectedIndex);
        prefs.perMonitor[key] = { ...(prefs.perMonitor[key] || {}), resolution: value };
      } else {
        prefs.defaultResolution = value;
      }
      saveCapturePrefs(prefs);
      renderTelemetrySummary();
    }
    if (target.dataset.capture === "quality") {
      const value = Object.hasOwn(QUALITY_PRESETS, target.value) ? target.value : "medium";
      if (selectedIndex >= 0 && panel?.monitors?.[selectedIndex]) {
        const key = monitorKey(panel.monitors[selectedIndex], selectedIndex);
        prefs.perMonitor[key] = { ...(prefs.perMonitor[key] || {}), quality: value };
      } else {
        prefs.defaultQuality = value;
      }
      saveCapturePrefs(prefs);
      renderTelemetrySummary();
    }
    if (target.dataset.capture === "exclusive") {
      prefs.exclusive = target.checked;
      saveCapturePrefs(prefs);
      if (mode === "capture") {
        clearFrames();
        syncCapturePumps();
      }
    }
    if (target.dataset.capture === "enlarge") {
      prefs.enlarged = target.checked;
      expanded.hidden = mode !== "capture" || !prefs.enlarged;
      saveCapturePrefs(prefs);
      if (mode === "capture") {
        clearFrames();
        syncCapturePumps();
      }
    }
    if (target.dataset.assign === "role") await assign(selectedIndex, target.value);
    if (target.dataset.assign === "profile") await assign(selectedIndex, panel.assignments[selected].role, target.value);
    if (target.matches("[data-auto-open]")) await send({action:"autoOpen", id:selected, enabled:target.checked});
    if (target.matches("[data-profile-editor]")) renderProfile(target.value);
    if (target.matches("[data-rescue-key]")) await send({ action: "hotkey", key: Number(target.value) });
  }

  async function saveProfile(event) {
    const form = event.target.closest(".screen-profile-form");
    if (!form) return;
    event.preventDefault();
    const data = new FormData(form);
    const profile = { ...Object.fromEntries(data), useTheme: data.has("useTheme"), fields: data.getAll("fields"), size: Number(data.get("size")), margin: Number(data.get("margin")) };
    const id = config.querySelector("[data-profile-editor]").value;
    if (event.submitter.value === "duplicate") profile.name = (profile.name + " (copia)").slice(0, 80);
    await send({ action: "profile", id: event.submitter.value === "save" ? id : null, profile });
  }

  const report = failure => { if (!stopped) error(failure.message || String(failure)); };
  root.addEventListener("click", event => act(event).catch(report));
  root.addEventListener("change", event => change(event).catch(report));
  root.addEventListener("submit", event => saveProfile(event).catch(report));
  root.addEventListener("dragstart", event => {
    const role = event.target.closest("[data-drag-role]")?.dataset.dragRole;
    if (role) event.dataTransfer.setData("application/x-proyecta-output", role);
  });
  root.addEventListener("dragover", event => {
    if (event.target.closest("[data-monitor]") && event.dataTransfer.types.includes("application/x-proyecta-output")) event.preventDefault();
  });
  root.addEventListener("drop", event => {
    const tile = event.target.closest("[data-monitor]");
    const role = event.dataTransfer.getData("application/x-proyecta-output");
    if (!tile || !Object.hasOwn(roles, role)) return;
    event.preventDefault();
    assign(Number(tile.dataset.monitor), role).catch(report);
  });

  changeMode(mode);
  refresh(true).catch(report);
  const poll = setInterval(() => { if (!document.hidden) refresh().catch(report); }, 500);
  const stop = () => { stopped = true; clearInterval(poll); clearFrames(); window.removeEventListener("pagehide", stop); };
  window.addEventListener("pagehide", stop);
  return stop;
}

const floating = document.querySelector("#floating-radar");
if (floating) mountDisplays(floating, { floating: true });
