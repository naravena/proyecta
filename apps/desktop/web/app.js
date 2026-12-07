const tauri = window.__TAURI__;
const invoke = tauri ? tauri.core?.invoke : window.proyectaMockInvoke;
const convertFileSrc = tauri?.core?.convertFileSrc;
const listen = tauri?.event?.listen;
const demoMode = !tauri;
const windowLabel = tauri?.window?.getCurrentWindow?.().label;
const view = ["projector", "stage"].includes(windowLabel) ? windowLabel : (document.body.dataset.view || "operator");
let state = null;
let workspace = "library";
let search = "";
let toastTimer = null;
let lanInfo = { running: false, port: null, controlUrls: [], stageUrls: [] };
const defaultPanelOrder = ["preview", "alerts"];
let projectorOpen = false;
let layoutEditing = false;
let panelOrder = loadPanelOrder();
let panelOrderDraft = [...panelOrder];
let draggedPanel = null;
const defaultPanelVisibility = { preview: true, alerts: true };
let panelVisibility = loadPanelVisibility();
let panelVisibilityDraft = { ...panelVisibility };
const defaultUiTheme = { accent: "#24634e", background: "#f2f4f2", fontFamily: "Segoe UI", fontScale: 100, density: "comfortable" };
let uiTheme = loadUiTheme();
let installedFonts = ["Segoe UI", "Arial", "Aptos", "Verdana", "Tahoma", "Trebuchet MS", "Georgia"];
let installedFontsLoaded = false;
let searchScope = "all";
let compactLibrary = localStorage.getItem("proyecta-library-compact") === "true";

const app = document.querySelector("#app");
const overlay = document.createElement("div");
overlay.id = "overlay";
  document.body.append(overlay);
  let activeDialog = null;
  let dialogReturnFocus = null;
  let pendingDialogTrigger = null;
  document.addEventListener("click", (event) => {
    if (overlay.contains(event.target)) return;
    const trigger = event.target.closest("button, a, summary");
    if (trigger) {
      pendingDialogTrigger = {
        element: trigger,
        action: trigger.dataset.action,
        id: trigger.dataset.id,
        detailsClass: trigger.closest("details")?.classList[0],
      };
    }
  }, true);
  const resolveDialogReturnTarget = (descriptor) => {
    if (descriptor?.detailsClass) {
      const details = [...document.querySelectorAll("details")].find((item) => item.classList.contains(descriptor.detailsClass));
      return details?.querySelector("summary") || null;
    }
    if (descriptor?.element?.isConnected && descriptor.element.getClientRects().length) return descriptor.element;
    if (descriptor?.action) {
      return [...document.querySelectorAll("[data-action]")].find((element) =>
        element.dataset.action === descriptor.action && (!descriptor.id || element.dataset.id === descriptor.id)
      ) || null;
    }
    return descriptor?.element?.isConnected ? descriptor.element : null;
  };
  const dialogObserver = new MutationObserver(() => {
    const dialog = overlay.querySelector(".modal");
    if (dialog && dialog !== activeDialog) {
      if (!activeDialog) {
        dialogReturnFocus = pendingDialogTrigger || { element: document.activeElement };
        pendingDialogTrigger = null;
      }
      activeDialog = dialog;
      const title = dialog.querySelector("h2");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      if (title) {
        title.id ||= "active-dialog-title";
        dialog.setAttribute("aria-labelledby", title.id);
      }
      queueMicrotask(() => dialog.querySelector('input:not([type="hidden"]), textarea, select, button, [tabindex]:not([tabindex="-1"])')?.focus());
    } else if (!dialog && activeDialog) {
      activeDialog = null;
      const returnTarget = dialogReturnFocus;
      dialogReturnFocus = null;
      queueMicrotask(() => resolveDialogReturnTarget(returnTarget)?.focus());
    }
  });
dialogObserver.observe(overlay, { childList: true, subtree: true });

const esc = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

function entryById(id) { return state?.service?.find((entry) => entry.id === id); }
function currentEntry(cursor) { return cursor ? entryById(cursor.entryId) : null; }
function currentSlide(cursor) { return currentEntry(cursor)?.slides?.[cursor.slideIndex] || null; }
function chordChart(slide, fallback = "") {
  return String(slide?.chordsBody || fallback || "").split(/\r?\n/).map((line) => line.replace(/^\s*\/\/\s?/, "")).join("\n").trim();
}
function publicAlert() { return state?.alert && ["projector", "both"].includes(state.alert.destination) ? state.alert : null; }
function privateAlert() { return state?.alert && ["stage", "both"].includes(state.alert.destination) ? state.alert : null; }
function safeImageUrl(value) {
  if (typeof value !== "string" || !value) return "";
  if (value.startsWith("data:image/")) return value;
  return convertFileSrc?.(value) || "";
}
function imageMarkup(value, className = "") {
  const src = safeImageUrl(value);
  return src ? `<img class="${className}" src="${esc(src)}" alt="" />` : "";
}
function applyPresentationTheme() {
  const theme = state?.theme || {};
  const root = document.documentElement.style;
  root.setProperty("--projection-background", theme.backgroundColor || "#050609");
  root.setProperty("--projection-color", theme.textColor || "#ffffff");
  root.setProperty("--projection-font", theme.fontFamily || "Segoe UI");
  root.setProperty("--projection-size", `${Math.max(24, Math.min(120, Number(theme.fontSizePx) || 64))}px`);
  root.setProperty("--projection-align", ["left", "center", "right"].includes(theme.alignment) ? theme.alignment : "center");
}

function loadUiTheme() {
  try {
    const saved = JSON.parse(localStorage.getItem("proyecta-ui-theme") || "{}");
    return {
      accent: /^#[0-9a-f]{6}$/i.test(saved.accent || "") ? saved.accent : defaultUiTheme.accent,
      background: /^#[0-9a-f]{6}$/i.test(saved.background || "") ? saved.background : defaultUiTheme.background,
      fontFamily: typeof saved.fontFamily === "string" && saved.fontFamily.trim() && saved.fontFamily.length <= 120 ? saved.fontFamily.trim() : defaultUiTheme.fontFamily,
      fontScale: Math.min(140, Math.max(90, Number(saved.fontScale) || defaultUiTheme.fontScale)),
      density: ["comfortable", "compact"].includes(saved.density) ? saved.density : defaultUiTheme.density,
    };
  } catch { return { ...defaultUiTheme }; }
}

async function loadInstalledFonts() {
  if (!installedFontsLoaded) {
    try {
      const fonts = await invoke("get_installed_fonts");
      if (Array.isArray(fonts) && fonts.length) installedFonts = [...new Set(fonts.filter((font) => typeof font === "string" && font.trim()))];
    } catch { /* Browser preview or older app build: keep the common-font fallback. */ }
    installedFontsLoaded = true;
  }
  return installedFonts;
}

function fontPickerMarkup(id, value, fonts) {
  const options = [...new Set([value, ...fonts])].map((font) => `<option value="${esc(font)}"></option>`).join("");
  return `<input id="${id}" class="field" type="text" list="${id}-list" value="${esc(value)}" autocomplete="off" placeholder="Escribe para buscar una fuente" /><datalist id="${id}-list">${options}</datalist>`;
}

function colorLuminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16) / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function mixColors(first, second, amount) {
  const a = first.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16));
  const b = second.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16));
  return `#${a.map((value, index) => Math.round(value * (1 - amount) + b[index] * amount).toString(16).padStart(2, "0")).join("")}`;
}

function applyUiTheme() {
  if (view !== "operator") return;
  const root = document.documentElement.style;
  const dark = colorLuminance(uiTheme.background) < 0.42;
  const surface = mixColors(uiTheme.background, dark ? "#ffffff" : "#000000", dark ? 0.1 : 0.025);
  const text = dark ? "#f3f4f8" : "#20232a";
  const muted = dark ? "#adb3c0" : "#747b88";
  root.setProperty("--bg", uiTheme.background);
  root.setProperty("--surface", surface);
  root.setProperty("--surface-2", mixColors(surface, text, dark ? 0.12 : 0.055));
  root.setProperty("--surface-3", mixColors(surface, text, dark ? 0.2 : 0.1));
  root.setProperty("--text", text);
  root.setProperty("--muted", muted);
  root.setProperty("--line", mixColors(surface, text, dark ? 0.28 : 0.12));
  root.setProperty("--accent", uiTheme.accent);
  root.setProperty("--ui-font-family", `"${uiTheme.fontFamily}", system-ui, sans-serif`);
  root.setProperty("--ui-font-scale", String(uiTheme.fontScale / 100));
  root.setProperty("--ui-density", uiTheme.density === "compact" ? "0.78" : "1");
  document.documentElement.dataset.uiDensity = uiTheme.density;
  root.setProperty("--accent-strong", mixColors(uiTheme.accent, dark ? "#ffffff" : "#000000", 0.18));
  root.setProperty("--accent-soft", mixColors(uiTheme.accent, surface, 0.88));
  root.setProperty("--accent-ink", colorLuminance(uiTheme.accent) > 0.48 ? "#20232a" : "#ffffff");
  root.setProperty("--glow-one", mixColors(uiTheme.accent, uiTheme.background, dark ? 0.82 : 0.9));
  root.setProperty("--glow-two", mixColors(uiTheme.background, dark ? "#ffffff" : "#5c9d93", dark ? 0.92 : 0.9));
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

function loadPanelOrder() {
  try {
    const saved = JSON.parse(localStorage.getItem("proyecta-panel-order") || "null");
    if (!Array.isArray(saved)) return [...defaultPanelOrder];
    return [...new Set([...saved.filter((id) => defaultPanelOrder.includes(id)), ...defaultPanelOrder])];
  } catch { return [...defaultPanelOrder]; }
}

function loadPanelVisibility() {
  try {
    const saved = JSON.parse(localStorage.getItem("proyecta-panel-visibility") || "{}");
    return { preview: saved.preview !== false, alerts: saved.alerts !== false };
  } catch { return { ...defaultPanelVisibility }; }
}

function panelEditTools() {
  if (!layoutEditing) return `<div class="rail-layout-toolbar"><span>Vistas y avisos</span><div>${state.alert ? `<button class="small-btn alert-dismiss" data-action="clear-alert" aria-label="Quitar el aviso activo">Quitar aviso activo</button>` : ""}<button class="small-btn" data-action="edit-panel-layout">Personalizar panel</button></div></div>`;
  return `<div class="rail-layout-toolbar is-editing"><span>Orden y visibilidad del panel</span><div class="panel-layout-options"><label><input type="checkbox" data-panel-toggle="preview" ${panelVisibilityDraft.preview ? "checked" : ""}/> Vista previa</label><label><input type="checkbox" data-panel-toggle="alerts" ${panelVisibilityDraft.alerts ? "checked" : ""}/> Avisos</label></div><div><button class="small-btn" data-action="save-panel-layout">Guardar</button><button class="small-btn" data-action="cancel-panel-layout">Cancelar</button><button class="small-btn" data-action="reset-panel-layout">Restablecer</button></div></div>`;
}

function panelBlock(id, content) {
  const index = panelOrderDraft.indexOf(id);
  const moveTools = layoutEditing ? `<div class="panel-drag-handle"><span>Bloque ${index + 1} - usa flechas o arrastra</span><div><button class="small-btn" data-action="move-panel" data-id="${id}" data-delta="-1" aria-label="Mover bloque hacia arriba" title="Mover arriba" ${index === 0 ? "disabled" : ""}>&#8593;</button><button class="small-btn" data-action="move-panel" data-id="${id}" data-delta="1" aria-label="Mover bloque hacia abajo" title="Mover abajo" ${index === panelOrderDraft.length - 1 ? "disabled" : ""}>&#8595;</button></div></div>` : "";
  return `<section class="panel-block ${layoutEditing ? "is-draggable" : ""}" data-panel="${id}" ${layoutEditing ? 'draggable="true"' : ""}>${moveTools}${content}</section>`;
}
function renderControlRail(previewEntry, previewSlide, liveEntry, liveSlide) {
  const blocks = {
    preview: panelBlock("preview", `<div class="service-detail"><h3>Vista previa</h3><div class="live-canvas">${previewSlide ? `${imageMarkup(previewSlide.imagePath, "rail-image")}${esc(previewSlide.body)}` : "Selecciona una diapositiva"}</div><div class="live-title">${previewEntry ? esc(previewEntry.title) : ""}</div>${previewEntry ? `<button class="small-btn" data-action="${previewSlide?.imagePath ? "clear-slide-background" : "set-slide-background"}" data-id="${previewEntry.id}" data-index="${state.preview.slideIndex}">${previewSlide?.imagePath ? "Quitar fondo de diapositiva" : "Fondo de diapositiva"}</button><button class="small-btn" data-action="stage-cue">Enviar indicación privada al escenario</button>` : ""}</div>`),
    alerts: panelBlock("alerts", `<div class="service-detail"><h3>Avisos</h3><button class="btn" data-action="send-alert">+ Nuevo aviso</button>${state.alert ? `<button class="small-btn" data-action="clear-alert">Quitar aviso activo</button>` : ""}</div>`),
  };
  const order = (layoutEditing ? panelOrderDraft : panelOrder).filter((id) => (layoutEditing ? panelVisibilityDraft : panelVisibility)[id]);
  const liveLabel = liveSlide?.label ? ` · ${liveSlide.label}` : "";
  const selectionLabel = previewSlide?.label ? ` · ${previewSlide.label}` : "";
  return `<aside class="right-rail">
    <section class="control-dock" aria-label="Controles de proyección">
      <div class="dock-status"><span class="live-indicator ${liveSlide ? "" : "is-idle"}"><i></i> ${liveSlide ? "EN VIVO" : "EN ESPERA"}</span><strong aria-live="polite">${liveEntry ? `${esc(liveEntry.title)}${esc(liveLabel)}` : "Proyección en espera"}</strong><span class="dock-selection">Selección: ${previewEntry ? `${esc(previewEntry.title)}${esc(selectionLabel)}` : "ninguna"}</span></div>
      <div class="dock-actions">
        <button class="btn" data-action="prev-live" title="Diapositiva anterior (←)">← Anterior</button>
        <button class="btn primary" data-action="go-live" ${previewSlide ? "" : "disabled"}>Proyectar selección</button>
        <button class="btn" data-action="next-live" title="Siguiente diapositiva (→)">Siguiente →</button>
        <button class="small-btn" data-action="blank">${state.blankMode === "black" ? "Restaurar pantalla" : "Pantalla negra"}</button>
        <button class="small-btn ${projectorOpen ? "projection-open" : ""}" data-action="toggle-projector">${projectorOpen ? "Cerrar proyección" : "Abrir proyección"}</button>
        <button class="small-btn" data-action="send-alert">Aviso</button>
        ${state.alert ? `<button class="small-btn alert-dismiss" data-action="clear-alert">Quitar aviso</button>` : ""}
      </div>
      <div class="shortcut-hint" aria-label="Atajos de teclado">Teclado: ← / → o Espacio para cambiar de diapositiva</div>
    </section>
    <details class="dock-more"><summary>Vista previa y opciones del panel</summary><div class="dock-extra">${panelEditTools()}${order.map((id) => blocks[id]).join("")}</div></details>
  </aside>`;
}

function notify(message) {
  let node = document.querySelector(".toast");
  if (!node) { node = document.createElement("div"); node.className = "toast"; node.setAttribute("role", "status"); node.setAttribute("aria-live", "polite"); document.body.append(node); }
  node.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.remove(), 2800);
}

function showLanLinks() {
  const cards = (urls, qrSvgs, title, note) => urls.map((url, index) => {
    const qr = qrSvgs[index];
    return `<article class="lan-link-card"><div class="lan-card-heading"><strong>${title}</strong><span>${esc(url.split("/")[2] || "")}</span></div><p>${note}</p>${qr ? `<img class="lan-qr" src="data:image/svg+xml;base64,${btoa(qr)}" alt="Código QR para abrir ${title.toLocaleLowerCase("es")}" />` : `<div class="lan-qr-unavailable" role="status">No se pudo generar el QR. Copia el enlace.</div>`}<div class="lan-link-url"><input aria-label="Dirección de ${title.toLocaleLowerCase("es")}" readonly value="${esc(url)}" /><button class="small-btn" data-copy-url="${esc(url)}">Copiar enlace</button></div></article>`;
  }).join("");
  const control = cards(lanInfo.controlUrls, lanInfo.controlQrSvgs || [], "Control remoto", "Escanea con el móvil conectado a la misma red.");
  const stage = cards(lanInfo.stageUrls, lanInfo.stageQrSvgs || [], "Vista de escenario", "Abre la vista privada para quien dirige la reunión.");
  const noAddress = !control && !stage ? `<div class="lan-empty"><strong>No se encontró una dirección de esta red</strong><p>Comprueba que el PC está conectado a la Wi-Fi o red local y vuelve a abrir esta ventana.</p></div>` : "";
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal lan-modal"><h2>Conectar dispositivos por LAN</h2><p>El móvil o la tablet deben estar en la misma red que este PC. No se necesita Internet.</p><div class="lan-access-note"><strong>Acceso privado</strong><span>El QR de control permite manejar la proyección. Comparte cada QR solo con la persona adecuada.</span></div><div class="lan-cards">${control}${stage}</div>${noAddress}<p class="lan-firewall-note">Si Windows pregunta, permite la conexión en redes privadas.</p><div class="modal-footer"><button class="btn" data-modal-cancel>Cerrar</button><button class="btn danger" data-action="lan-stop">Detener servidor LAN</button></div></section></div>`;
}

async function copyLanUrl(button) {
  const url = button.dataset.copyUrl;
  try {
    await navigator.clipboard.writeText(url);
    notify("Enlace copiado");
  } catch {
    const input = button.parentElement.querySelector("input");
    input?.select();
    document.execCommand("copy");
    notify("Selecciona y copia el enlace");
  }
}

async function call(name, args = {}) {
  try {
    const result = await invoke(name, args);
    const snapshot = result?.snapshot || result;
    if (snapshot && typeof snapshot === "object" && "songs" in snapshot) {
      state = snapshot;
      render();
    }
    return result;
  } catch (error) {
    notify(typeof error === "string" ? error : "No se pudo completar la acción");
    throw error;
  }
}

function indexForCursor(cursor) {
  return cursor ? state.service.findIndex((entry) => entry.id === cursor.entryId) : -1;
}

function nextContent(cursor) {
  const entry = currentEntry(cursor);
  if (!entry) return null;
  if (cursor.slideIndex + 1 < entry.slides.length) return { title: entry.title, body: entry.slides[cursor.slideIndex + 1].body };
  const index = indexForCursor(cursor);
  const next = state.service[index + 1];
  return next ? { title: next.title, body: next.slides?.[0]?.body || "" } : null;
}

function render() {
  if (!state) return;
  applyPresentationTheme();
  applyUiTheme();
  if (view === "projector") renderProjector();
  else if (view === "stage") renderStage();
  else renderOperator();
}

function renderProjector() {
  const cursor = state.live;
  const entry = currentEntry(cursor);
  const slide = currentSlide(cursor);
  const blank = state.blankMode === "black";
  const alert = publicAlert();
  const background = safeImageUrl(entry?.backgroundImage || (entry?.kind === "image" ? "" : slide?.imagePath));
  const mediaSrc = entry?.mediaMissing ? "" : safeImageUrl(entry?.mediaPath);
  app.innerHTML = `<main class="projector-view ${blank ? "blackout" : ""}">
    ${!blank && background ? `<div class="projector-image-background" style="background-image:url('${esc(background)}')"></div>` : ""}
    ${!blank && entry?.kind === "image" && slide?.imagePath ? imageMarkup(slide.imagePath, "projector-image") : ""}
    ${!blank && entry?.kind === "video" && mediaSrc ? `<video class="projector-video" src="${esc(mediaSrc)}" controls autoplay playsinline></video>` : ""}
    ${!blank && entry?.kind === "audio" && mediaSrc ? `<div class="projector-audio"><strong>${esc(entry.title)}</strong><audio src="${esc(mediaSrc)}" controls autoplay></audio></div>` : ""}
    ${!blank && entry?.mediaMissing ? `<div class="projector-content media-missing">No se encuentra el archivo de medio: ${esc(entry.title)}</div>` : ""}
    ${!blank && slide?.body && !["audio", "video"].includes(entry?.kind) ? `<div class="projector-content">${esc(slide.body)}</div>` : ""}
    ${!blank && entry ? `<div class="projector-footer">${esc(entry.title)}</div>` : ""}
    ${!blank && alert ? `<div class="alert-banner">${esc(alert.text)}</div>` : ""}
  </main>`;
}

function renderStage() {
  const cursor = state.live;
  const entry = currentEntry(cursor);
  const slide = currentSlide(cursor);
  const next = nextContent(cursor);
  const note = entry?.notes || "Sin notas para este elemento";
  const alert = privateAlert();
  app.innerHTML = `<main class="stage-view">
    <div class="stage-grid">
      <section class="stage-panel stage-current">
        <h2>En vivo · ${entry ? `${esc(entry.title)}${slide?.label ? ` · ${esc(slide.label)}` : ""}` : "Sin elemento"}</h2>
        <div class="stage-current-text">${slide ? `${imageMarkup(slide.imagePath, "rail-image")}${esc(slide.body)}` : "Esperando la proyección"}</div>
      </section>
      <section class="stage-panel"><h2>Acordes${entry?.key ? ` · ${esc(entry.key)}` : ""}${entry?.bpm ? ` · ${esc(entry.bpm)} BPM` : ""}${entry?.timeSignature ? ` · ${esc(entry.timeSignature)}` : ""}</h2><div class="stage-chords">${chordChart(slide, entry?.chords) ? esc(chordChart(slide, entry?.chords)) : "Aún no hay acordes en esta canción"}</div></section>
      <section class="stage-panel"><h2>Siguiente</h2><div class="stage-next">${next ? `<strong>${esc(next.title)}</strong><br>${esc(next.body)}` : "Fin del servicio"}</div></section>
      <section class="stage-panel"><h2>Notas privadas</h2><div class="stage-notes">${esc(note)}</div></section>
      ${alert ? `<div class="alert-banner">${esc(alert.text)}</div>` : ""}
    </div>
  </main>`;
}

function renderOperator() {
  const previewEntry = currentEntry(state.preview);
  const previewSlide = currentSlide(state.preview);
  const liveEntry = currentEntry(state.live);
  const liveSlide = currentSlide(state.live);
  const q = search.trim().toLocaleLowerCase("es");
  const filtered = state.songs.filter((song) => {
    if (!q) return true;
    const fields = { title: song.title, artist: song.artist, author: song.author, key: song.key, lyrics: song.slides.map((slide) => slide.body).join(" ") };
    const haystack = searchScope === "all" ? [fields.title, fields.artist, fields.author, fields.key, fields.lyrics].join(" ") : fields[searchScope] || "";
    return haystack.toLocaleLowerCase("es").includes(q);
  });

  app.innerHTML = `<div class="shell">
    <header class="topbar">
      <a class="brand" href="#inicio" aria-label="Proyecta, inicio"><div class="brand-mark" aria-hidden="true">P</div><div class="brand-name">Proyecta<span class="brand-caption">PRESENTACIONES</span></div></a>
      <nav class="top-nav" aria-label="Secciones principales">
        <button data-action="tab-library" class="${workspace === "library" ? "active" : ""}">Biblioteca</button>
        <button data-action="tab-bible" class="${workspace === "bible" ? "active" : ""}">Biblia</button><button data-action="tab-reports" class="${workspace === "reports" ? "active" : ""}">Informes</button><button data-action="tab-service" class="${workspace === "service" ? "active" : ""}">Servicio <span class="service-kind">${state.service.length}</span></button>
      </nav>
      <div class="top-actions" aria-label="Acciones principales">
        ${demoMode ? `<span class="pill demo-status" role="status">DEMO · guardado en este navegador</span>` : `<span class="pill local-status">Local · sin Internet</span>`}
        <button class="btn ${projectorOpen ? "projection-open" : ""}" data-action="toggle-projector" aria-pressed="${projectorOpen}" title="Abrir o cerrar la ventana de proyección">${projectorOpen ? "Cerrar proyección" : "Abrir proyección"}</button>
        <button class="btn" data-action="open-service">Abrir servicio</button>
        <button class="btn primary" data-action="save-service">Guardar servicio</button>
        <button class="btn lan-access-button" data-action="lan-toggle">${lanInfo.running ? "LAN activa · Ver QR" : "Conectar por LAN"}</button>
        <details class="top-tools"><summary class="btn">Más opciones</summary><div class="top-tools-menu">
          <button class="btn" data-action="open-stage">Vista de escenario</button>
          <button class="btn" data-action="edit-theme">Tema de proyección</button>
          <button class="btn" data-action="edit-ui-theme">Apariencia</button>
        </div></details>
      </div>
    </header>
    <div class="workspace">
      <main class="main-area ${workspace === "service" ? "service-main" : ""}">${workspace === "library" ? renderLibrary(filtered) : workspace === "bible" ? renderBible() : workspace === "reports" ? renderReports() : renderService()}</main>
      ${renderControlRail(previewEntry, previewSlide, liveEntry, liveSlide)}
    </div>
    <footer class="statusbar"><span><i class="status-dot"></i>${demoMode ? "Demo sin conexión · Guardado en este navegador" : "Guardado local en este PC · Sin conexión a Internet"}</span><span>${state.songs.length} canciones · ${state.service.length} elementos</span></footer>
  </div>`;
}

function renderBible() {
  const modules = state.bibleModules || [];
  if (!modules.length) {
    return `<div class="heading-row"><div><h1>Biblia sin conexión</h1><div class="subheading">Importa un módulo local en formato JSON. Proyecta no descarga ni distribuye traducciones.</div></div></div><div class="empty"><strong>No hay módulos importados</strong>Usa una traducción que tengas derecho a utilizar y que esté convertida al formato Proyecta.<p><button class="btn primary" data-action="import-bible">Importar módulo bíblico</button></p><span class="subheading">Formato JSON de importación: consulta docs/BIBLE-MODULE.md en el repositorio.</span></div>`;
  }
  const options = modules.map((module) => `<option value="${module.id}">${esc(module.name)}</option>`).join("");
  return `<div class="heading-row"><div><h1>Biblia sin conexión</h1><div class="subheading">Busca una referencia y añádela al servicio sin depender de Internet.</div></div><button class="btn" data-action="import-bible">Importar módulo</button></div><div class="bible-search"><label for="bible-module">Traducción</label><select class="field" id="bible-module">${options}</select><label for="bible-reference">Referencia</label><div class="bible-reference-row"><input class="field" id="bible-reference" placeholder="Juan 3:16-18" /><button class="btn primary" data-action="add-bible-passage">Añadir al servicio</button></div><p class="subheading">Las referencias pueden incluir un libro, capítulo y versículo o rango dentro del mismo capítulo.</p></div><div class="service-detail"><h3>Módulos locales instalados</h3>${modules.map((module) => `<div class="report-row"><strong>${esc(module.name)}</strong><span>${module.books.length} libros</span></div>`).join("")}</div>`;
}

function renderReports() {
  const counts = new Map();
  for (const record of state.projectionHistory || []) {
    const current = counts.get(record.songId) || { title: record.title, count: 0, last: 0 };
    current.count += 1;
    current.last = Math.max(current.last, record.timestampMs || 0);
    counts.set(record.songId, current);
  }
  const rows = [...counts.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, "es"));
  const table = rows.length ? `<div class="report-list">${rows.map((row, index) => `<article class="report-row"><span class="service-number">${index + 1}</span><strong>${esc(row.title)}</strong><span>${row.count} proyecciones</span><time>${row.last ? new Date(row.last).toLocaleDateString("es-ES") : "—"}</time></article>`).join("")}</div>` : `<div class="empty"><strong>Aún no hay historial</strong>Al enviar una canción al directo aparecerá aquí.</div>`;
  return `<div class="heading-row"><div><h1>Historial e informes</h1><div class="subheading">Uso local de canciones proyectadas en este equipo.</div></div></div>${table}`;
}

function renderLibrary(songs) {
  const list = songs.length ? songs.map((song) => `<article class="song-card">
    <div class="song-meta"><div class="song-title">${esc(song.title)}</div><div class="song-author">${song.artist ? `Artista: ${esc(song.artist)}` : "Artista sin indicar"}${song.author ? ` · Autor: ${esc(song.author)}` : ""}${song.key ? ` · ${esc(song.key)}` : ""}${song.bpm ? ` · ${esc(song.bpm)} BPM` : ""} · ${song.slides.length} diapositivas</div><div class="song-snippet">${esc(song.slides[0]?.body || "Sin letra")}</div></div>
    <div class="card-actions"><button class="small-btn" data-action="edit-song" data-id="${song.id}">Editar</button><button class="small-btn primary" data-action="add-song" data-id="${song.id}">+ Servicio</button><button class="small-btn" data-action="delete-song" data-id="${song.id}">Eliminar</button></div>
  </article>`).join("") : `<div class="empty"><strong>${state.songs.length ? "No hay resultados" : "Tu biblioteca está vacía"}</strong>${state.songs.length ? "Prueba otra búsqueda." : "Crea una canción para empezar a preparar el servicio."}</div>`;
  return `<div class="heading-row"><div><h1>Biblioteca</h1><div class="subheading">Busca por título, artista, autor, tonalidad o letra y añade canciones al servicio.</div></div><button class="btn primary" data-action="new-song">+ Nueva canción</button><details class="library-tools"><summary class="btn">Importar</summary><div><button class="btn" data-action="import-songbook">Importar cancionero JSON</button><button class="btn" data-action="add-demo-song">Cargar demo</button></div></details></div>
    <div class="library-toolbar"><div class="search-row"><label class="visually-hidden" for="song-search">Buscar canciones</label><input id="song-search" class="field" aria-label="Buscar canciones por título, artista, autor, tonalidad o letra" placeholder="Buscar por título, artista, autor, tonalidad o letra" value="${esc(search)}" /><button class="small-btn" data-action="clear-search" ${search ? "" : "disabled"}>Borrar</button><select id="search-scope" class="field" aria-label="Buscar dentro de"><option value="all" ${searchScope === "all" ? "selected" : ""}>Todos los campos</option><option value="title" ${searchScope === "title" ? "selected" : ""}>Título</option><option value="artist" ${searchScope === "artist" ? "selected" : ""}>Artista</option><option value="author" ${searchScope === "author" ? "selected" : ""}>Autor</option><option value="key" ${searchScope === "key" ? "selected" : ""}>Tonalidad</option><option value="lyrics" ${searchScope === "lyrics" ? "selected" : ""}>Letra</option></select></div><div class="library-list-tools"><span class="result-count" aria-live="polite">${songs.length} de ${state.songs.length} canciones</span><button class="small-btn" data-action="toggle-library-density" aria-pressed="${compactLibrary}" title="Cambiar densidad de la lista">${compactLibrary ? "Vista cómoda" : "Vista compacta"}</button></div></div><section class="song-list ${compactLibrary ? "is-compact" : ""}" aria-label="Canciones de la biblioteca">${list}</section>`;
}
function renderService() {
  const entries = state.service.map((entry, index) => {
    const selected = state.preview?.entryId === entry.id;
    const live = state.live?.entryId === entry.id;
    return `<article class="service-card ${selected ? "selected" : ""} ${live ? "live" : ""}" data-action="select-entry" data-id="${entry.id}">
      <span class="service-number">${String(index + 1).padStart(2, "0")}</span><span class="service-title">${esc(entry.title)}</span><span class="service-kind">${entry.kind === "image" ? "Imagen" : entry.kind === "image" ? "Imagen" : entry.kind === "audio" ? "Audio" : entry.kind === "video" ? "Vídeo" : entry.kind === "bible" ? "Biblia" : entry.kind === "custom-text" ? "Texto" : "Canción"}</span>
      <button class="small-btn" data-action="move-entry" data-id="${entry.id}" data-delta="-1" title="Subir">↑</button><button class="small-btn" data-action="move-entry" data-id="${entry.id}" data-delta="1" title="Bajar">↓</button>${entry.backgroundImage ? `<button class="small-btn" data-action="clear-entry-background" data-id="${entry.id}" title="Quitar fondo">Quitar fondo</button>` : `<button class="small-btn" data-action="set-entry-background" data-id="${entry.id}" title="Asignar fondo">Fondo</button>`}<button class="small-btn" data-action="edit-notes" data-id="${entry.id}" title="Notas privadas">✎</button><button class="small-btn" data-action="remove-entry" data-id="${entry.id}" title="Quitar">×</button>
    </article>`;
  }).join("");
  const selected = currentEntry(state.preview);
  const slideStrip = selected ? `<div class="service-detail"><h3>Diapositivas · ${esc(selected.title)} <span class="subheading">(clic para proyectar)</span></h3><div class="service-toolbar">${selected.backgroundImage ? `<button class="small-btn" data-action="clear-entry-background" data-id="${selected.id}">Quitar fondo del elemento</button>` : `<button class="small-btn" data-action="set-entry-background" data-id="${selected.id}">Asignar fondo al elemento</button>`}</div><div class="slide-strip">${selected.slides.map((slide, i) => `<button class="slide-chip ${state.preview?.slideIndex === i ? "active" : ""} ${state.live?.entryId === selected.id && state.live?.slideIndex === i ? "is-live" : ""}" data-action="select-slide" data-id="${selected.id}" data-index="${i}"><span class="slide-chip-index">${String(i + 1).padStart(2, "0")}</span>${slide.label ? `<strong>${esc(slide.label)}</strong>` : ""}<span>${esc(slide.body.slice(0, 150))}</span></button>`).join("")}</div></div>` : `<div class="empty"><strong>Selecciona un elemento</strong>Elige una canción de la lista para ver sus diapositivas.</div>`;
  return `<div class="heading-row"><div><h1>${esc(state.serviceName || "Servicio")}</h1><div class="subheading">Ordena los elementos y prepara el próximo pase.</div></div><button class="btn" data-action="edit-service-metadata">Datos del servicio</button><button class="btn" data-action="create-service">Nuevo servicio</button></div>
    <div class="service-toolbar"><button class="btn" data-action="new-custom">＋ Diapositiva de texto</button><button class="btn" data-action="add-media">+ Audio/vídeo</button><button class="btn" data-action="add-image">+ Añadir imagen</button><button class="btn" data-action="tab-library">＋ Añadir canción</button></div>
    <div class="service-workbench">
      <section class="service-list-pane"><div class="pane-heading">Elementos del servicio <span>${state.service.length}</span></div>${state.service.length ? `<section class="service-list">${entries}</section>` : `<div class="empty"><strong>El servicio está vacío</strong>Añade canciones o una diapositiva de texto.</div>`}</section>
      <section class="service-slide-pane">${slideStrip}</section>
    </div>`;
}

function showServiceMetadataEditor() {
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal"><h2>Datos del servicio</h2><div class="form-row"><label for="service-name">Nombre</label><input id="service-name" class="field" maxlength="100" value="${esc(state.serviceName || "")}" /></div><div class="form-row"><label for="service-date">Fecha</label><input id="service-date" class="field" type="date" value="${esc(state.serviceDate || "")}" /></div><div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-service-metadata">Guardar</button></div></section></div>`;
  overlay.querySelector("#save-service-metadata").addEventListener("click", async () => {
    await call("update_service_metadata", { name: overlay.querySelector("#service-name").value, date: overlay.querySelector("#service-date").value });
    overlay.innerHTML = "";
  });
}

async function showThemeEditor() {
  const fonts = await loadInstalledFonts();
  const theme = state.theme || { backgroundColor: "#050609", textColor: "#ffffff", fontFamily: "Segoe UI", fontSizePx: 64, alignment: "center" };
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal"><h2>Tema de proyección</h2><div class="form-grid"><div class="form-row"><label for="theme-background">Fondo</label><input id="theme-background" type="color" class="field color-field" value="${esc(theme.backgroundColor)}" /></div><div class="form-row"><label for="theme-text">Texto</label><input id="theme-text" type="color" class="field color-field" value="${esc(theme.textColor)}" /></div></div><div class="form-row"><label for="theme-font">Tipografía</label>${fontPickerMarkup("theme-font", theme.fontFamily || "Segoe UI", fonts)}</div><div class="form-row"><label for="theme-size">Tamaño: <span id="theme-size-label">${theme.fontSizePx}px</span></label><input id="theme-size" type="range" min="24" max="120" step="2" value="${theme.fontSizePx}" /></div><div class="form-row"><label for="theme-align">Alineación</label><select id="theme-align" class="field"><option value="left" ${theme.alignment === "left" ? "selected" : ""}>Izquierda</option><option value="center" ${theme.alignment === "center" ? "selected" : ""}>Centro</option><option value="right" ${theme.alignment === "right" ? "selected" : ""}>Derecha</option></select></div><div class="form-row"><label>Vista previa en el proyector</label><div class="projection-preview" id="projection-preview" aria-label="Vista previa de la tipografía y colores del proyector">Tu palabra guía cada paso</div></div><div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-theme">Guardar tema</button></div></section></div>`;
  const previewTheme = () => {
    const sample = overlay.querySelector("#projection-preview");
    sample.style.backgroundColor = overlay.querySelector("#theme-background").value;
    sample.style.color = overlay.querySelector("#theme-text").value;
    sample.style.fontFamily = `${JSON.stringify(overlay.querySelector("#theme-font").value)}, system-ui, sans-serif`;
    sample.style.fontSize = `${Number(overlay.querySelector("#theme-size").value)}px`;
    sample.style.textAlign = overlay.querySelector("#theme-align").value;
  };
  overlay.querySelectorAll("#theme-background, #theme-text, #theme-font, #theme-align").forEach((field) => {
    field.addEventListener("input", previewTheme);
    field.addEventListener("change", previewTheme);
  });
  overlay.querySelector("#theme-size").addEventListener("input", (event) => {
    overlay.querySelector("#theme-size-label").textContent = `${event.target.value}px`;
    previewTheme();
  });
  previewTheme();
  overlay.querySelector("#save-theme").addEventListener("click", async () => {
    await call("update_presentation_theme", { theme: { backgroundColor: overlay.querySelector("#theme-background").value, textColor: overlay.querySelector("#theme-text").value, fontFamily: overlay.querySelector("#theme-font").value, fontSizePx: Number(overlay.querySelector("#theme-size").value), alignment: overlay.querySelector("#theme-align").value } });
    overlay.innerHTML = "";
  });
}

async function showUiThemeEditor() {
  const fonts = await loadInstalledFonts();
  const original = { ...uiTheme };
  const draft = { ...uiTheme };
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal appearance-modal"><h2>Apariencia de Proyecta</h2><p class="subheading">Estos ajustes afectan a la interfaz de quien opera, no al proyector ni a la vista de escenario.</p>
    <div class="form-grid"><div class="form-row"><label for="ui-accent">Color de acento</label><input id="ui-accent" type="color" class="field color-field" value="${esc(draft.accent)}" /></div><div class="form-row"><label for="ui-background">Fondo de la aplicación</label><input id="ui-background" type="color" class="field color-field" value="${esc(draft.background)}" /></div></div>
    <div class="form-grid"><div class="form-row"><label for="ui-font">Tipografía de la interfaz</label>${fontPickerMarkup("ui-font", draft.fontFamily, fonts)}</div><div class="form-row"><label for="ui-density">Espaciado</label><select id="ui-density" class="field"><option value="comfortable" ${draft.density === "comfortable" ? "selected" : ""}>Cómodo</option><option value="compact" ${draft.density === "compact" ? "selected" : ""}>Compacto</option></select></div></div>
    <div class="form-row"><label for="ui-size">Tamaño del texto: <span id="ui-size-label">${draft.fontScale}%</span></label><input id="ui-size" type="range" min="90" max="140" step="5" value="${draft.fontScale}" /><div class="range-hints"><span>90%</span><span>100%</span><span>140%</span></div></div>
    <div class="appearance-preview" id="appearance-preview"><strong>Vista previa</strong><p>Biblioteca · Cuando amanece</p><button class="btn primary" type="button">Acción principal</button></div>
    <div class="modal-footer"><button class="btn" id="reset-ui-theme">Restablecer valores</button><button class="btn" id="cancel-ui-theme">Cancelar</button><button class="btn primary" id="save-ui-theme">Guardar apariencia</button></div></section></div>`;
  const preview = () => {
    draft.accent = overlay.querySelector("#ui-accent").value;
    draft.background = overlay.querySelector("#ui-background").value;
    draft.fontFamily = overlay.querySelector("#ui-font").value;
    draft.fontScale = Number(overlay.querySelector("#ui-size").value);
    draft.density = overlay.querySelector("#ui-density").value;
    overlay.querySelector("#ui-size-label").textContent = `${draft.fontScale}%`;
    uiTheme = { ...draft };
    applyUiTheme();
    const sample = overlay.querySelector("#appearance-preview");
    sample.style.fontFamily = `"${draft.fontFamily}", system-ui, sans-serif`;
    sample.style.fontSize = `calc(14px * ${draft.fontScale / 100})`;
  };
  overlay.querySelectorAll("#ui-accent, #ui-background, #ui-font, #ui-density, #ui-size").forEach((field) => field.addEventListener("input", preview));
  overlay.querySelectorAll("#ui-accent, #ui-background, #ui-font, #ui-density, #ui-size").forEach((field) => field.addEventListener("change", preview));
  preview();
  overlay.querySelector("#reset-ui-theme").addEventListener("click", () => {
    Object.assign(draft, defaultUiTheme);
    overlay.querySelector("#ui-accent").value = draft.accent;
    overlay.querySelector("#ui-background").value = draft.background;
    overlay.querySelector("#ui-font").value = draft.fontFamily;
    overlay.querySelector("#ui-density").value = draft.density;
    overlay.querySelector("#ui-size").value = draft.fontScale;
    preview();
  });
  overlay.querySelector("#cancel-ui-theme").addEventListener("click", () => {
    uiTheme = original;
    applyUiTheme();
    overlay.innerHTML = "";
  });
  overlay.querySelector("#save-ui-theme").addEventListener("click", () => {
    localStorage.setItem("proyecta-ui-theme", JSON.stringify(draft));
    uiTheme = { ...draft };
    applyUiTheme();
    overlay.innerHTML = "";
    render();
    notify("Apariencia guardada en este equipo");
  });
}

function showSongEditor(song = null) {
  const lyrics = song ? song.slides.map((slide) => slide.body).join("\n\n") : "";
  const draft = {
    id: song?.id || null, title: song?.title || "", artist: song?.artist || "", author: song?.author || "",
    key: song?.key || "", bpm: song?.bpm || "", timeSignature: song?.timeSignature || "", notes: song?.notes || "",
    chords: song?.chords || "", sourceId: song?.sourceId || null, sourceFormat: song?.sourceFormat || null,
    sourceMetadata: song?.sourceMetadata || null, originalLyrics: lyrics,
    slides: song?.slides ? song.slides.map((slide) => ({ ...slide })) : [],
  };
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal"><h2>${song ? "Editar canción" : "Nueva canción"}</h2>
    <div class="form-grid"><div class="form-row"><label for="song-title">Título</label><input id="song-title" class="field" value="${esc(draft.title)}" /></div><div class="form-row"><label for="song-artist">Artista o grupo</label><input id="song-artist" class="field" value="${esc(draft.artist)}" /></div><div class="form-row"><label for="song-author">Autor de la canción</label><input id="song-author" class="field" value="${esc(draft.author)}" /></div></div>
    <div class="form-grid"><div class="form-row"><label for="song-key">Tonalidad</label><input id="song-key" class="field" value="${esc(draft.key)}" placeholder="Ej.: A#" /></div><div class="form-row"><label for="song-bpm">Tempo (BPM)</label><input id="song-bpm" class="field" type="number" min="1" max="300" step="0.1" value="${esc(draft.bpm)}" /></div><div class="form-row"><label for="song-time-signature">Compás</label><input id="song-time-signature" class="field" value="${esc(draft.timeSignature)}" placeholder="Ej.: 4/4" /></div></div>
    <div class="form-row"><label for="song-notes">Notas de la canción</label><textarea id="song-notes" class="field chords">${esc(draft.notes)}</textarea></div>
    <div class="form-row"><label for="song-lyrics">Letra (párrafo en blanco = nueva diapositiva)</label><textarea id="song-lyrics" class="field">${esc(lyrics)}</textarea></div>
    <div class="form-row"><label for="song-chords">Acordes generales (alternativa si no hay acordes por diapositiva)</label><textarea id="song-chords" class="field chords">${esc(draft.chords)}</textarea></div>
    <div class="form-row"><label>Diapositivas y acordes por sección</label><div id="slide-editor" class="slide-editor"></div><button class="small-btn" id="split-lyrics">Separar letra en diapositivas</button></div>
    <div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-song">Guardar canción</button></div>
  </section></div>`;
  const drawSlides = () => {
    const host = overlay.querySelector("#slide-editor");
    host.innerHTML = draft.slides.map((slide, index) => `<div class="slide-editor-row"><div class="slide-editor-content"><input class="field" data-slide-label="${index}" value="${esc(slide.label || "")}" placeholder="Etiqueta de sección (verso, coro...)" /><textarea class="field" data-slide-index="${index}" placeholder="Letra">${esc(slide.body)}</textarea><textarea class="field chords" data-slide-chords="${index}" placeholder="Acordes y anotaciones de esta sección">${esc(slide.chordsBody || "")}</textarea></div><span class="slide-actions"><button class="small-btn" data-slide-move="-1" data-index="${index}" aria-label="Mover diapositiva arriba">↑</button><button class="small-btn" data-slide-move="1" data-index="${index}" aria-label="Mover diapositiva abajo">↓</button></span></div>`).join("") || `<div class="subheading">Aún no hay diapositivas separadas.</div>`;
    host.querySelectorAll("textarea[data-slide-index]").forEach((input) => input.addEventListener("input", () => { draft.slides[Number(input.dataset.slideIndex)].body = input.value; }));
    host.querySelectorAll("input[data-slide-label]").forEach((input) => input.addEventListener("input", () => { draft.slides[Number(input.dataset.slideLabel)].label = input.value; }));
    host.querySelectorAll("textarea[data-slide-chords]").forEach((input) => input.addEventListener("input", () => { draft.slides[Number(input.dataset.slideChords)].chordsBody = input.value; }));
    host.querySelectorAll("button[data-slide-move]").forEach((button) => button.addEventListener("click", () => {
      const from = Number(button.dataset.index); const to = from + Number(button.dataset.slideMove);
      if (to < 0 || to >= draft.slides.length) return;
      [draft.slides[from], draft.slides[to]] = [draft.slides[to], draft.slides[from]]; drawSlides();
    }));
  };
  drawSlides();
  overlay.querySelector("#split-lyrics").addEventListener("click", async () => {
    draft.slides = await call("split_lyrics", { text: overlay.querySelector("#song-lyrics").value });
    drawSlides();
  });
  overlay.querySelector("#save-song").addEventListener("click", async () => {
    const text = overlay.querySelector("#song-lyrics").value;
    if (text !== draft.originalLyrics || (!draft.slides.length && text.trim())) {
      draft.slides = await call("split_lyrics", { text });
    }
    const clean = draft.slides.map((slide) => ({ ...slide, body: slide.body.trim() })).filter((slide) => slide.body);
    await call("save_song", { draft: {
      ...draft, title: overlay.querySelector("#song-title").value, artist: overlay.querySelector("#song-artist").value,
      author: overlay.querySelector("#song-author").value, key: overlay.querySelector("#song-key").value,
      bpm: Number(overlay.querySelector("#song-bpm").value) || null,
      timeSignature: overlay.querySelector("#song-time-signature").value, notes: overlay.querySelector("#song-notes").value,
      chords: overlay.querySelector("#song-chords").value, slides: clean,
    } });
    overlay.innerHTML = ""; notify("Canción guardada");
  });
}
function showCustomTextEditor() {
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal"><h2>Diapositiva de texto</h2><div class="form-row"><label>Título del elemento</label><input class="field" id="custom-title" /></div><div class="form-row"><label>Texto</label><textarea class="field" id="custom-body"></textarea></div><div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-custom">Añadir al servicio</button></div></section></div>`;
  overlay.querySelector("#save-custom").addEventListener("click", async () => {
    await call("add_custom_text", { draft: { title: overlay.querySelector("#custom-title").value, body: overlay.querySelector("#custom-body").value } });
    overlay.innerHTML = ""; workspace = "service"; render();
  });
}

function showAlertEditor(destination = null) {
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal"><h2>${destination === "stage" ? "Indicación privada al escenario" : "Nuevo aviso"}</h2><div class="form-row"><label>Texto</label><textarea class="field" id="alert-text"></textarea></div>${destination ? `<input type="hidden" id="alert-destination" value="stage" />` : `<div class="form-row"><label>Destino del aviso</label><select class="field" id="alert-destination"><option value="projector">Proyector (público)</option><option value="stage">Escenario (privado)</option><option value="both">Proyector y escenario</option></select></div>`}<div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="send-alert">Enviar</button></div></section></div>`;
  overlay.querySelector("#send-alert").addEventListener("click", async () => {
    await call("send_alert", { text: overlay.querySelector("#alert-text").value, destination: overlay.querySelector("#alert-destination").value });
    overlay.innerHTML = ""; notify("Aviso enviado");
  });
}

function showNotesEditor(entry) {
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal"><h2>Notas privadas · ${esc(entry.title)}</h2><div class="form-row"><label>Solo visibles en la vista de escenario</label><textarea class="field" id="entry-notes">${esc(entry.notes || "")}</textarea></div><div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-notes">Guardar notas</button></div></section></div>`;
  overlay.querySelector("#save-notes").addEventListener("click", async () => {
    await call("update_service_notes", { id: entry.id, notes: overlay.querySelector("#entry-notes").value });
    overlay.innerHTML = "";
  });
}

function closeModal(event) {
  if (event.target.closest("[data-modal-cancel]")) overlay.innerHTML = "";
}
overlay.addEventListener("click", closeModal);
overlay.addEventListener("keydown", (event) => {
  if (!activeDialog) return;
  if (event.key === "Escape") {
    event.preventDefault();
    const cancel = activeDialog.querySelector("[data-modal-cancel], #cancel-ui-theme");
    if (cancel) cancel.click();
    else overlay.innerHTML = "";
    return;
  }
  if (event.key !== "Tab") return;
  const focusable = [...activeDialog.querySelectorAll('input:not([type="hidden"]), textarea, select, button, [tabindex]:not([tabindex="-1"])')]
    .filter((element) => !element.disabled && element.getClientRects().length);
  if (!focusable.length) { event.preventDefault(); return; }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});
overlay.addEventListener("click", (event) => {
  const copyButton = event.target.closest("[data-copy-url]");
  if (copyButton) copyLanUrl(copyButton);
});

async function openStageWindow() {
  await call("open_stage_window");
}

document.addEventListener("input", (event) => {
  if (event.target.id === "song-search") { search = event.target.value; render(); const field = document.querySelector("#song-search"); field?.focus(); field?.setSelectionRange(search.length, search.length); }
});

document.addEventListener("change", (event) => {
  if (event.target.id === "search-scope") { searchScope = event.target.value; render(); }
  if (event.target.matches("[data-panel-toggle]")) {
    panelVisibilityDraft[event.target.dataset.panelToggle] = event.target.checked;
    render();
  }
});

document.addEventListener("dragstart", (event) => {
  const panel = event.target.closest("[data-panel]");
  if (!layoutEditing || !panel || event.target.closest("button, input, textarea, select")) { event.preventDefault(); return; }
  draggedPanel = panel.dataset.panel;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", draggedPanel);
  panel.classList.add("is-dragging");
});

document.addEventListener("dragover", (event) => {
  const target = event.target.closest("[data-panel]");
  if (!layoutEditing || !draggedPanel || !target || target.dataset.panel === draggedPanel) return;
  event.preventDefault();
  document.querySelectorAll("[data-panel].is-drop-target").forEach((node) => node.classList.remove("is-drop-target"));
  target.classList.add("is-drop-target");
});

document.addEventListener("drop", (event) => {
  const target = event.target.closest("[data-panel]");
  if (!layoutEditing || !draggedPanel || !target || target.dataset.panel === draggedPanel) return;
  event.preventDefault();
  const from = panelOrderDraft.indexOf(draggedPanel);
  let to = panelOrderDraft.indexOf(target.dataset.panel);
  if (event.clientY > target.getBoundingClientRect().top + target.offsetHeight / 2) to += 1;
  const [moved] = panelOrderDraft.splice(from, 1);
  if (from < to) to -= 1;
  panelOrderDraft.splice(to, 0, moved);
  draggedPanel = null;
  render();
});

document.addEventListener("dragend", () => {
  draggedPanel = null;
  document.querySelectorAll("[data-panel].is-dragging, [data-panel].is-drop-target").forEach((node) => node.classList.remove("is-dragging", "is-drop-target"));
});

document.addEventListener("click", async (event) => {
  if (layoutEditing && event.target.closest("[data-panel]") && !event.target.closest('[data-action="move-panel"]')) return;
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  const id = button.dataset.id;
  button.closest("details")?.removeAttribute("open");
  try {
    switch (action) {
      case "tab-library": workspace = "library"; render(); break;
      case "tab-service": workspace = "service"; render(); break;
      case "tab-reports": workspace = "reports"; render(); break;
      case "tab-bible": workspace = "bible"; render(); break;
      case "new-song": showSongEditor(); break;
      case "import-bible": workspace = "bible"; render(); if (demoMode) notify("Importa un módulo bíblico JSON desde la app de escritorio."); else await call("import_bible_module"); break;
      case "add-bible-passage": { if (demoMode) { notify("Las lecturas offline requieren un módulo bíblico importado en escritorio."); break; } const moduleId = document.querySelector("#bible-module")?.value; const reference = document.querySelector("#bible-reference")?.value || ""; await call("add_bible_passage", { moduleId, reference }); workspace = "service"; render(); break; }
      case "import-songbook": { if (demoMode) { notify("La importación de cancioneros JSON requiere la app de escritorio."); break; } if (!confirm("Se añadirán las canciones del JSON a la biblioteca; no se borrará ni reemplazará ninguna. ¿Continuar?")) break; const result = await call("import_songbook_json"); if (result) notify("Importación terminada: " + result.imported + " nuevas; " + result.skipped + " duplicadas omitidas."); break; }
      case "add-demo-song": await call("add_demo_song"); notify("Canción de ejemplo añadida a la biblioteca"); break;
      case "edit-song": showSongEditor(state.songs.find((song) => song.id === id)); break;
      case "delete-song": if (confirm("¿Eliminar esta canción de la biblioteca? Los servicios ya preparados conservarán su copia.")) await call("delete_song", { id }); break;
      case "add-song": await call("add_song_to_service", { id }); workspace = "service"; render(); break;
      case "create-service": if (!state.service.length || confirm("¿Crear un servicio nuevo y vaciar el actual?")) { await call("create_service"); workspace = "service"; } break;
      case "new-custom": showCustomTextEditor(); break;
      case "edit-service-metadata": showServiceMetadataEditor(); break;
      case "edit-theme": showThemeEditor(); break;
      case "edit-ui-theme": showUiThemeEditor(); break;
      case "edit-panel-layout": layoutEditing = true; panelOrderDraft = [...panelOrder]; panelVisibilityDraft = { ...panelVisibility }; render(); break;
      case "save-panel-layout": panelOrder = [...panelOrderDraft]; panelVisibility = { ...panelVisibilityDraft }; localStorage.setItem("proyecta-panel-order", JSON.stringify(panelOrder)); localStorage.setItem("proyecta-panel-visibility", JSON.stringify(panelVisibility)); layoutEditing = false; render(); notify("Panel personalizado"); break;
      case "cancel-panel-layout": layoutEditing = false; panelOrderDraft = [...panelOrder]; panelVisibilityDraft = { ...panelVisibility }; render(); break;
      case "reset-panel-layout": panelOrderDraft = [...defaultPanelOrder]; panelVisibilityDraft = { ...defaultPanelVisibility }; render(); break;
      case "clear-search": search = ""; render(); document.querySelector("#song-search")?.focus(); break;
      case "toggle-library-density": compactLibrary = !compactLibrary; localStorage.setItem("proyecta-library-compact", String(compactLibrary)); render(); break;
      case "move-panel": {
        const from = panelOrderDraft.indexOf(id);
        const to = from + Number(button.dataset.delta);
        if (from >= 0 && to >= 0 && to < panelOrderDraft.length) {
          const [moved] = panelOrderDraft.splice(from, 1);
          panelOrderDraft.splice(to, 0, moved);
          render();
        }
        break;
      }
      case "add-image": if (demoMode) { notify("La selección de imágenes del disco requiere la app de escritorio."); break; } await call("add_image_to_service"); workspace = "service"; render(); break;
      case "add-media": if (demoMode) { notify("La selección de audio y vídeo del disco requiere la app de escritorio."); break; } await call("add_media_to_service"); workspace = "service"; render(); break;
      case "set-entry-background": await call("set_service_background", { id }); break;
      case "clear-entry-background": await call("clear_service_background", { id }); break;
      case "set-slide-background": await call("set_slide_background", { id, slideIndex: Number(button.dataset.index) }); break;
      case "clear-slide-background": await call("clear_slide_background", { id, slideIndex: Number(button.dataset.index) }); break;
      case "move-entry": await call("move_service_entry", { id, delta: Number(button.dataset.delta) }); break;
      case "remove-entry": await call("remove_service_entry", { id }); break;
      case "select-entry": await call("select_preview", { id, slideIndex: 0 }); break;
      case "select-slide": await call("project_slide", { id, slideIndex: Number(button.dataset.index) }); break;
      case "edit-notes": showNotesEditor(entryById(id)); break;
      case "go-live": await call("go_live"); break;
      case "next-live": await call("step_live", { delta: 1 }); break;
      case "prev-live": await call("step_live", { delta: -1 }); break;
      case "blank": await call("set_blank", { blank: state.blankMode !== "black" }); break;
      case "toggle-projector": projectorOpen = await call("toggle_projector"); render(); break;
      case "open-stage": await openStageWindow(); break;
      case "lan-toggle":
        if (demoMode) { notify("El servidor LAN y los QR requieren la app de escritorio."); break; }
        if (lanInfo.running) { showLanLinks(); break; }
        lanInfo = await call("start_lan");
        render();
        if (lanInfo.running) showLanLinks();
        break;
      case "lan-stop":
        lanInfo = await call("stop_lan");
        overlay.innerHTML = "";
        render();
        notify("Control LAN detenido");
        break;
      case "save-service": { if (demoMode) { notify("Los cambios se guardan en este navegador; exportar .lumen requiere escritorio."); break; } const path = await call("save_service_as"); if (path) notify(`Servicio guardado: ${path}`); break; }
      case "open-service": { if (demoMode) { notify("Abrir un archivo .lumen requiere la app de escritorio."); break; } const loaded = await call("open_service_dialog"); if (loaded) workspace = "service"; render(); break; }
      case "send-alert": showAlertEditor(); break;
      case "stage-cue": showAlertEditor("stage"); break;
      case "clear-alert": await call("clear_alert"); break;
    }
  } catch { /* The command already reported the error to the operator. */ }
});

window.addEventListener("keydown", async (event) => {
  if (!["operator", "projector"].includes(view) || event.altKey || event.ctrlKey || event.metaKey) return;
  if (view === "operator" && layoutEditing) return;
  if (view === "operator" && (overlay.firstElementChild || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName))) return;
  if (view === "projector" && event.key === "Escape") { event.preventDefault(); await call("toggle_projector"); return; }
  if (["ArrowRight", "ArrowDown", " ", "PageDown"].includes(event.key)) { event.preventDefault(); await call("step_live", { delta: 1 }); }
  if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) { event.preventDefault(); await call("step_live", { delta: -1 }); }
});

async function start() {
  try {
    state = await call("get_snapshot");
    try { lanInfo = await invoke("get_lan_status"); } catch { /* LAN may be unavailable; desktop mode still works. */ }
    if (listen) {
      await listen("projector-state", (event) => { projectorOpen = Boolean(event.payload); if (view === "operator") render(); });
      await listen("engine-state", (event) => { state = event.payload; render(); });
    }
    render();
  } catch (error) {
    console.error("Proyecta startup failed", error);
    const detail = typeof error === "string" ? error : error?.message || String(error);
    app.innerHTML = `<div class="empty"><strong>No se pudo iniciar la aplicación</strong><p>Detalle del error:</p><code>${esc(detail)}</code><p>Envía este detalle para localizar la causa.</p></div>`;
  }
}
start();
