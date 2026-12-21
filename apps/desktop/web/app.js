import {actBible, changeBible, loadBible, navigateBible, paintBibleSelection, pickVerse, renderBiblePane} from './bible.js';
import { mountSharedWorkspace } from './collaboration-workspace.js';
import { mountBackupWorkspace, renderStorageRecoveryScreen } from './backup.js';
import { mountDisplays } from './displays.js';
import { mediaControlsMarkup, mountMediaTransport } from './media.js';
const tauri = window.__TAURI__;
const invoke = (cmd, args) => {
  const hook = globalThis.__PROYECTA_TEST_INVOKE__;
  if (typeof hook === "function") return hook(cmd, args, (c, a) => tauri?.core?.invoke(c, a));
  return tauri?.core?.invoke(cmd, args);
};
const convertFileSrc = tauri?.core?.convertFileSrc;
const listen = tauri?.event?.listen;
const windowLabel = tauri?.window?.getCurrentWindow?.().label;
const view = windowLabel?.startsWith("projector") ? "projector" : windowLabel?.startsWith("stage") ? "stage" : (document.body.dataset.view || "operator");
document.documentElement.dataset.windowRole = view;
document.documentElement.dataset.view = view;
document.body.dataset.view = view;
let outputProfile = null;
let outputBlack = false;
let refreshMedia;
let state = null;
let workspace = "service";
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
const defaultUiTheme = { accent: "#5c54d4", background: "#f3f3f3", fontFamily: "Segoe UI", fontScale: 100, density: "comfortable" };
let uiTheme = loadUiTheme();
let installedFonts = ["Segoe UI", "Arial", "Aptos", "Verdana", "Tahoma", "Trebuchet MS", "Georgia"];
let installedFontsLoaded = false;
let searchScope = "all";
let compactLibrary = localStorage.getItem("proyecta-library-compact") === "true";
let serviceSlideMode = loadServiceSlideMode();
const expandedCompactSlides = new Set();
let previewTargetId = localStorage.getItem("proyecta-preview-target") || "auto";
let displayPanelCache = null;
let previousWorkspace = "service";
let displaysHost = null;
let displaysCleanup = null;
let sharedHost = null;
let sharedCleanup = null;
let sharedSyncSummary = null;
let backupsHost = null;
let backupsCleanup = null;
const defaultLayoutPrefs = { sidebarCollapsed: false, sidebarWidth: 204, railWidth: 320, serviceSplit: 0.44 };
let layoutPrefs = loadLayoutPrefs();

function loadLayoutPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem("proyecta-layout-prefs") || "{}");
    return {
      sidebarCollapsed: Boolean(saved.sidebarCollapsed),
      sidebarWidth: Math.min(320, Math.max(150, Number(saved.sidebarWidth) || defaultLayoutPrefs.sidebarWidth)),
      railWidth: Math.min(460, Math.max(240, Number(saved.railWidth) || defaultLayoutPrefs.railWidth)),
      serviceSplit: Math.min(0.7, Math.max(0.25, Number(saved.serviceSplit) || defaultLayoutPrefs.serviceSplit)),
    };
  } catch { return { ...defaultLayoutPrefs }; }
}

function saveLayoutPrefs() {
  try { localStorage.setItem("proyecta-layout-prefs", JSON.stringify(layoutPrefs)); } catch { /* ignore */ }
}

function applyLayoutVars() {
  if (view !== "operator") return;
  const root = document.documentElement.style;
  root.setProperty("--win-sidebar-w", layoutPrefs.sidebarCollapsed ? "54px" : `${layoutPrefs.sidebarWidth}px`);
  root.setProperty("--win-rail-w", `${layoutPrefs.railWidth}px`);
  root.setProperty("--win-service-split", `${Math.round(layoutPrefs.serviceSplit * 100)}%`);
  document.documentElement.dataset.sidebarCollapsed = String(layoutPrefs.sidebarCollapsed);
}

function loadServiceSlideMode() {
  const saved = localStorage.getItem("proyecta-service-slide-mode");
  return ["list", "grid", "compact"].includes(saved) ? saved : "list";
}

function splitReferenceTranslation(raw = "") {
  const trimmed = String(raw || "").trim();
  const idx = trimmed.indexOf(" · ");
  if (idx > 0) {
    const reference = trimmed.slice(0, idx).trim();
    const translation = trimmed.slice(idx + 3).trim();
    if (reference && translation) return { reference, translation, fullReference: trimmed };
  }
  return { reference: trimmed, translation: "", fullReference: trimmed };
}

function resolveBibleSlide(entry, slide) {
  const rawBody = String(slide?.body || "");
  if (entry?.kind !== "bible") {
    const label = String(slide?.label || entry?.title || "").trim();
    return { body: rawBody, reference: label, translation: "", fullReference: label };
  }
  const fullRef = String(slide?.label || entry?.title || "").trim();
  let cleanBody = rawBody;
  for (const candidate of [String(slide?.label || "").trim(), String(entry?.title || "").trim()]) {
    if (!candidate) continue;
    const legacySuffix = `\n\n${candidate}`;
    if (cleanBody.endsWith(legacySuffix)) {
      cleanBody = cleanBody.slice(0, cleanBody.length - legacySuffix.length);
      break;
    }
  }
  const { reference, translation } = splitReferenceTranslation(fullRef);
  return { body: cleanBody, reference, translation, fullReference: fullRef };
}

function buildOutputPreviewTargets() {
  const theme = state?.theme || { backgroundColor: "#050609", textColor: "#ffffff", fontFamily: "Segoe UI", fontSizePx: 64, alignment: "center" };
  const baseTarget = {
    id: "theme:default",
    label: `Tema general (16:9 · ${theme.fontSizePx || 64}px)`,
    width: 1920,
    height: 1080,
    font: theme.fontFamily || "Segoe UI",
    size: Number(theme.fontSizePx) || 64,
    foreground: theme.textColor || "#ffffff",
    background: theme.backgroundColor || "#050609",
    margin: 5,
    align: theme.alignment || "center",
    fields: ["current", "reference", "alert"],
    role: "public",
  };
  const targets = [baseTarget];
  const monitors = displayPanelCache?.monitors || [];
  const assignments = displayPanelCache?.assignments || {};
  const profiles = displayPanelCache?.profiles || {};

  monitors.forEach((mon, idx) => {
    const assignment = mon.id ? assignments[mon.id] : null;
    if (!assignment || assignment.role === "operator") return;
    const profile = profiles[assignment.profile];
    if (!profile) return;
    const roleLabel = assignment.role === "stage" ? "Escenario" : "Público";
    targets.push({
      id: `output:${mon.id}`,
      label: `${idx + 1}. ${mon.name} · ${roleLabel} (${mon.width}×${mon.height})`,
      width: mon.width || 1920,
      height: mon.height || 1080,
      font: profile.font || baseTarget.font,
      size: Number(profile.size) || 44,
      foreground: profile.foreground || "#ffffff",
      background: profile.background || "#11141a",
      margin: Number(profile.margin) ?? 4,
      align: profile.align || "center",
      fields: Array.isArray(profile.fields) ? profile.fields : ["current", "reference", "alert"],
      role: assignment.role,
    });
  });

  Object.entries(profiles).forEach(([pid, profile]) => {
    targets.push({
      id: `profile:${pid}`,
      label: `Perfil: ${profile.name} (16:9 · ${profile.size}px)`,
      width: 1920,
      height: 1080,
      font: profile.font || baseTarget.font,
      size: Number(profile.size) || 44,
      foreground: profile.foreground || "#ffffff",
      background: profile.background || "#11141a",
      margin: Number(profile.margin) ?? 4,
      align: profile.align || "center",
      fields: Array.isArray(profile.fields) ? profile.fields : ["current", "reference", "alert"],
      role: pid === "director" || pid === "musicians" ? "stage" : "public",
    });
  });
  return targets;
}

function resolveStageTarget(preferredId) {
  const targets = buildOutputPreviewTargets();
  if (preferredId && preferredId !== "auto") {
    const exact = targets.find((t) => t.id === preferredId);
    if (exact) return { selected: exact, targets };
  }
  const firstPublicOutput = targets.find((t) => t.id.startsWith("output:") && t.role === "public");
  return { selected: firstPublicOutput || targets[0], targets };
}

function stageViewportMarkup(entry, slide, target, { isBlack = false, emptyText = "Selecciona una diapositiva", previewMedia = false } = {}) {
  const bgImg = safeImageUrl(entry?.backgroundImage || (entry?.kind === "image" ? "" : slide?.imagePath));
  const resolved = slide ? resolveBibleSlide(entry, slide) : null;
  const isBible = entry?.kind === "bible";
  const showRef = !isBlack && slide && target.fields.includes("reference") && isBible && resolved.reference;
  const showNext = !isBlack && target.fields.includes("next") && entry && slide;
  const next = showNext ? nextContent(entry.id === state?.live?.entryId ? state.live : state?.preview) : null;
  const showChords = !isBlack && target.role === "stage" && target.fields.includes("chords") && slide;
  const chords = showChords ? [entry?.key || "", chordChart(slide, entry?.chords)].filter(Boolean).join(" · ") : "";
  const alert = !isBlack && target.fields.includes("alert") ? (target.role === "stage" ? privateAlert() : publicAlert()) : null;

  let bodyHtml = "";
  if (isBlack) {
    bodyHtml = `<div class="stage-black-label">Pantalla negra</div>`;
  } else if (!entry || !slide) {
    bodyHtml = `<div class="stage-empty-label">${esc(emptyText)}</div>`;
  } else if (entry.kind === "image" && slide.imagePath) {
    bodyHtml = imageMarkup(slide.imagePath, "stage-media-image");
  } else if (["audio", "video"].includes(entry.kind)) {
    bodyHtml = (previewMedia ? mediaMarkup(entry, "preview-media", true) : "")
      || `<div class="stage-media-tag">${entry.kind === "video" ? "Vídeo" : "Audio"} · ${esc(entry.title)}</div>`;
  } else {
    bodyHtml = `<div class="stage-slide-body">${esc(resolved.body)}</div>`;
  }

  const refHtml = showRef
    ? `<div class="stage-bible-ref"><span>${esc(resolved.reference)}</span>${resolved.translation ? `<span class="stage-bible-tr">${esc(resolved.translation)}</span>` : ""}</div>`
    : (!isBlack && entry && !isBible && slide ? `<div class="stage-entry-footer">${esc(entry.title)}</div>` : "");
  const chordsHtml = chords ? `<div class="stage-extra-line stage-extra-chords">${esc(chords)}</div>` : "";
  const nextHtml = next ? `<div class="stage-extra-line">Siguiente: ${esc(next.title)}</div>` : "";
  const alertHtml = alert ? `<div class="stage-extra-alert">${esc(alert.text)}</div>` : "";

  const safeFont = String(target.font || "Segoe UI").replace(/["'\\;]/g, "");
  const frameStyle = [
    `width:${target.width}px`,
    `height:${target.height}px`,
    `font-family:'${safeFont}', system-ui, sans-serif`,
    `font-size:${target.size}px`,
    `color:${isBlack ? "#000000" : esc(target.foreground)}`,
    `background-color:${isBlack ? "#000000" : esc(target.background)}`,
    `padding:${Math.round(target.width * (target.margin / 100))}px`,
    `text-align:${esc(target.align)}`,
    !isBlack && bgImg ? `background-image:url('${bgImg.replace(/['"\\]/g, "")}')` : "",
  ].filter(Boolean).join(";");

  return `<div class="stage-aspect-box ${isBlack ? "is-black" : ""}" style="aspect-ratio:${target.width} / ${target.height}" data-stage-w="${target.width}" data-stage-h="${target.height}">
    <div class="stage-virtual-frame" style="${frameStyle}">
      <div class="stage-virtual-inner">${bodyHtml}${chordsHtml}${nextHtml}</div>
      ${refHtml}
      ${alertHtml}
    </div>
  </div>`;
}

function fitStageViewports() {
  for (const box of document.querySelectorAll(".stage-aspect-box")) {
    const frame = box.querySelector(".stage-virtual-frame");
    const targetW = Number(box.dataset.stageW) || 1920;
    const boxW = box.clientWidth;
    if (!frame || !boxW) continue;
    const scale = boxW / targetW;
    frame.style.transform = `scale(${scale})`;
  }
}
window.addEventListener("resize", fitStageViewports);

const app = document.querySelector("#app");
const railWidthKey = "proyecta-rail-width";
const minRailWidth = 240;
const maxRailWidth = 460;
let railWidth = Math.max(minRailWidth, Math.min(maxRailWidth, Number(localStorage.getItem(railWidthKey)) || 320));
let resizePointer = null;
const availableRailWidth = () => Math.min(maxRailWidth, Math.max(minRailWidth, Math.floor(innerWidth * .42)));
function updateSplitterValue() {
  const splitter = app.querySelector(".rail-splitter");
  splitter?.setAttribute("aria-valuemax", availableRailWidth());
  splitter?.setAttribute("aria-valuenow", Math.min(availableRailWidth(), railWidth));
}

function updateRailWidth(width) {
  railWidth = Math.round(Math.max(minRailWidth, Math.min(maxRailWidth, width)));
  document.documentElement.style.setProperty("--live-rail-width", `${railWidth}px`);
  updateSplitterValue();
}
if (view === "operator") {
  updateRailWidth(railWidth);
  window.addEventListener("resize", updateSplitterValue);
}

app.addEventListener("pointerdown", event => {
  const splitter = event.target.closest(".rail-splitter");
  if (!splitter || event.button !== 0) return;
  event.preventDefault();
  splitter.focus();
  resizePointer = event.pointerId;
});
window.addEventListener("pointermove", event => {
  if (resizePointer !== event.pointerId) return;
  const edge = app.querySelector(".v0-workspace")?.getBoundingClientRect().right;
  if (edge !== undefined) updateRailWidth(Math.min(availableRailWidth(), edge - event.clientX));
});
function endRailResize(event) {
  if (resizePointer !== event.pointerId) return;
  resizePointer = null;
  localStorage.setItem(railWidthKey, railWidth);
}
window.addEventListener("pointerup", endRailResize);
window.addEventListener("pointercancel", endRailResize);
window.addEventListener("blur", () => { resizePointer = null; });

const overlay = document.createElement("dialog");
overlay.id = "overlay";
document.body.append(overlay);

let modalOpener;
function openOperatorModal(markup) {
  if (!overlay.open) {
    const active = document.activeElement;
    modalOpener = active.closest("details:not([open])")?.querySelector("summary") || active;
  }
  overlay.innerHTML = markup;
  const heading = overlay.querySelector("h2");
  heading.id = "operator-modal-title";
  overlay.setAttribute("aria-labelledby", heading.id);
  if (!overlay.open) overlay.showModal();
  else overlay.querySelector("button, input, select, textarea")?.focus();
}

function closeOperatorModal() {
  if (!overlay.open) return;
  overlay.close();
  overlay.replaceChildren();
  if (modalOpener?.isConnected) modalOpener.focus();
  else app.querySelector('nav [aria-current="page"]')?.focus();
  modalOpener = null;
}

overlay.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeOperatorModal();
});

const esc = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

function entryById(id) { return state?.bibleLive?.id === id && id ? state.bibleLive : state?.service?.find((entry) => entry.id === id); }
function currentEntry(cursor) { return cursor ? entryById(cursor.entryId) : null; }
function currentSlide(cursor) { return currentEntry(cursor)?.slides?.[cursor.slideIndex] || null; }
function projectionStatus(entry, slide) {
  if (!projectorOpen) return { label: "PROYECCIÓN CERRADA", state: "is-closed" };
  if (state?.blankMode === "black") return { label: "PANTALLA NEGRA", state: "is-black" };
  const mediaIsLive = entry && ["audio", "video"].includes(entry.kind);
  if (!entry || (!slide && !mediaIsLive)) return { label: "EN ESPERA", state: "is-idle" };
  return { label: "EN DIRECTO", state: "is-live" };
}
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
  root.setProperty("--projection-font", JSON.stringify(theme.fontFamily || "Segoe UI"));
  document.documentElement.toggleAttribute("data-projection-auto", theme.autoFontSize === true);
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
  const surface = dark ? mixColors(uiTheme.background, "#ffffff", 0.075) : "#ffffff";
  const text = dark ? "#f3f4f8" : "#1b1c1f";
  const muted = dark ? "#b4bac6" : "#5e6470";
  root.setProperty("--bg", uiTheme.background);
  root.setProperty("--ui-bg", uiTheme.background);
  root.setProperty("--surface", surface);
  root.setProperty("--surface-2", mixColors(surface, text, dark ? 0.08 : 0.04));
  root.setProperty("--surface-3", mixColors(surface, text, dark ? 0.14 : 0.08));
  root.setProperty("--hover-bg", mixColors(surface, text, dark ? 0.11 : 0.05));
  root.setProperty("--text", text);
  root.setProperty("--muted", muted);
  root.setProperty("--line", mixColors(surface, text, dark ? 0.2 : 0.11));
  root.setProperty("--accent", uiTheme.accent);
  root.setProperty("--ui-font-family", `"${uiTheme.fontFamily}", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`);
  root.setProperty("--ui-font-scale", String(uiTheme.fontScale / 100));
  root.setProperty("--ui-density", uiTheme.density === "compact" ? "0.78" : "1");
  document.documentElement.dataset.uiDensity = uiTheme.density;
  document.documentElement.dataset.themeMode = dark ? "dark" : "light";
  root.setProperty("--accent-strong", mixColors(uiTheme.accent, dark ? "#ffffff" : "#000000", 0.16));
  root.setProperty("--accent-soft", mixColors(uiTheme.accent, surface, dark ? 0.78 : 0.88));
  root.setProperty("--accent-ink", colorLuminance(uiTheme.accent) > 0.48 ? "#1b1c1f" : "#ffffff");
  root.setProperty("--ok-bg", dark ? "#183927" : "#e8f6ee");
  root.setProperty("--ok-fg", dark ? "#8ce6b0" : "#146336");
  root.setProperty("--warn-bg", dark ? "#3f2e12" : "#fff4df");
  root.setProperty("--warn-fg", dark ? "#ffd37a" : "#804700");
  root.setProperty("--danger-bg", dark ? "#441b20" : "#fdecee");
  root.setProperty("--danger-fg", dark ? "#ff9ca6" : "#9c222e");
  root.setProperty("--shadow-card", dark ? "0 2px 6px rgba(0,0,0,.28)" : "0 1px 3px rgba(0,0,0,.06), 0 4px 12px rgba(0,0,0,.03)");
  root.setProperty("--shadow-flyout", dark ? "0 10px 32px rgba(0,0,0,.55)" : "0 8px 28px rgba(0,0,0,.14)");
  root.setProperty("--glow-one", uiTheme.background);
  root.setProperty("--glow-two", uiTheme.background);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  applyLayoutVars();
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
  const next = nextContent(state.live);
  const status = projectionStatus(liveEntry, liveSlide);
  const { selected: previewTarget, targets: previewTargets } = resolveStageTarget(previewTargetId);
  const { selected: liveTarget } = resolveStageTarget("auto");
  const previewResolved = previewSlide ? resolveBibleSlide(previewEntry, previewSlide) : null;
  const previewSelector = previewTargets.length > 1
    ? `<select class="field v0-preview-select" data-action="select-preview-target" aria-label="Salida para vista previa">${previewTargets.map((t) => `<option value="${esc(t.id)}" ${t.id === previewTarget.id && previewTargetId !== "auto" ? "selected" : ""}>${esc(t.label)}</option>`).join("")}${previewTargetId === "auto" ? `<option value="auto" selected>Automática (${esc(previewTarget.label)})</option>` : `<option value="auto">Automática</option>`}</select>`
    : "";
  const previewFooterText = previewSlide
    ? (previewEntry?.kind === "bible"
      ? [previewResolved.reference, previewResolved.translation].filter(Boolean).join(" · ")
      : (previewSlide.label || ("Diapositiva " + (state.preview.slideIndex + 1))))
    : "";

  const blocks = {
    preview: panelBlock("preview", '<section class="v0-card preview-card"><div class="v0-card-head"><div><span class="v0-eyebrow">VISTA PREVIA</span><strong>' + (previewEntry ? esc(previewEntry.title) : "Sin selección") + '</strong></div><span class="v0-state">NO ESTÁ EN DIRECTO</span></div>' + previewSelector + stageViewportMarkup(previewEntry, previewSlide, previewTarget, { emptyText: "Selecciona una diapositiva", previewMedia: true }) + missingMediaActionsMarkup(previewEntry) + '<div class="v0-card-foot"><span>' + esc(previewFooterText) + '</span>' + (previewSlide ? '<button class="small-btn" data-action="go-live">Proyectar</button>' : "") + '</div>' + (previewEntry ? '<div class="v0-card-tools"><button class="small-btn" data-action="' + (previewSlide?.imagePath ? "clear-slide-background" : "set-slide-background") + '" data-id="' + previewEntry.id + '" data-index="' + state.preview.slideIndex + '">' + (previewSlide?.imagePath ? "Quitar fondo" : "Fondo") + '</button><button class="small-btn" data-action="stage-cue">Indicación privada</button></div>' : "") + '</section>'),
    alerts: panelBlock("alerts", '<section class="v0-card alerts-card"><div class="v0-card-head"><div><span class="v0-eyebrow">AVISOS</span><strong>' + (state.alert ? "Aviso activo" : "Sin avisos") + '</strong></div><button class="small-btn" data-action="send-alert">+ Nuevo</button></div>' + (state.alert ? '<div class="v0-alert-line"><span>' + esc(state.alert.text) + '</span><button class="small-btn alert-dismiss" data-action="clear-alert" aria-label="Quitar aviso activo">Quitar</button></div><small>Destino: ' + esc(state.alert.destination) + '</small>' : '<small>Los avisos aparecerán aquí y en el destino elegido.</small>') + '</section>')
  };
  const order = (layoutEditing ? panelOrderDraft : panelOrder).filter((id) => (layoutEditing ? panelVisibilityDraft : panelVisibility)[id]);
  return '<aside class="right-rail v0-live-rail" aria-label="Estado y vistas de proyección">' +
    '<section class="v0-card live-card"><div class="v0-card-head"><div><span class="v0-eyebrow"><i class="v0-live-dot ' + status.state + '"></i> ' + status.label + '</span><strong>' + (liveEntry ? esc(liveEntry.title) : "Proyección en espera") + '</strong></div><button class="small-btn" data-action="toggle-projector" aria-label="' + (projectorOpen ? "Cerrar" : "Abrir") + ' proyección">' + (projectorOpen ? "Cerrar" : "Abrir") + '</button></div>' + stageViewportMarkup(liveEntry, liveSlide, liveTarget, { isBlack: state.blankMode === "black", emptyText: "La salida está en espera" }) + (['audio', 'video'].includes(liveEntry?.kind) && !liveEntry.mediaMissing ? mediaControlsMarkup : '') + missingMediaActionsMarkup(liveEntry) + '<div class="v0-card-foot"><span>' + (liveEntry ? esc(liveEntry.title) : "Sin diapositiva en directo") + '</span><button class="text-button" data-action="open-stage">Vista de escenario</button></div></section>' +
    order.map((id) => blocks[id]).join("") +
    '<section class="v0-card stage-peek"><div class="v0-card-head"><div><span class="v0-eyebrow">VISTA DE ESCENARIO</span><strong>' + (liveEntry ? "AHORA · " + esc(liveEntry.title) : "Esperando proyección") + '</strong></div><button class="text-button" data-action="open-stage">Abrir</button></div><div class="v0-stage-next"><span>SIGUIENTE</span><strong>' + (next ? esc(next.title) : "Fin del servicio") + '</strong><small>' + (next ? esc(next.body) : "") + '</small></div></section>' +
    '<div class="v0-panel-tools">' + panelEditTools() + '</div></aside>';
}
function renderControlDock(previewEntry, previewSlide, liveEntry) {
  const liveSlide = currentSlide(state.live);
  const status = projectionStatus(liveEntry, liveSlide);
  return '<footer class="v0-control-dock" aria-label="Controles persistentes de proyección">' +
    '<div class="v0-dock-status"><span class="live-indicator ' + status.state + '"><i></i>' + status.label + '</span><strong>' + (liveEntry ? esc(liveEntry.title) : "Sin proyección") + '</strong><span>' + (previewEntry ? "Selección: " + esc(previewEntry.title) + (previewSlide?.label ? " · " + esc(previewSlide.label) : "") : "Selecciona una diapositiva") + '</span></div>' +
    '<div class="v0-dock-controls"><button class="btn" data-action="prev-live" title="Anterior (flecha izquierda)">← Anterior</button><button class="btn primary" data-action="go-live" ' + (previewSlide ? "" : "disabled") + '>Proyectar selección <kbd>Enter</kbd></button><button class="btn" data-action="next-live" title="Siguiente (flecha derecha)">Siguiente →</button><span class="v0-dock-divider"></span><button class="btn ' + (state.blankMode === "black" ? "is-selected" : "") + '" data-action="blank" aria-pressed="' + (state.blankMode === "black") + '">' + (state.blankMode === "black" ? "Mostrar pantalla" : "Pantalla negra") + '</button><button class="btn ' + (projectorOpen ? "is-projector-open" : "") + '" data-action="toggle-projector">' + (projectorOpen ? "Cerrar proyección" : "Abrir proyección") + '</button></div>' +
    '<div class="v0-dock-tools"><button class="small-btn" data-action="send-alert">Aviso</button>' + (state.alert ? '<button class="small-btn alert-dismiss" data-action="clear-alert">Quitar aviso</button>' : "") + (lanInfo.running ? '<button class="small-btn" data-action="director-stop">' + (lanInfo.directorStopped ? 'Reactivar dirección' : 'Parar dirección') + '</button>' : '') + '<span class="v0-shortcut-hint">' + (state.lastNavigator ? 'Último cambio: ' + (state.lastNavigator === 'director' ? 'director' : 'operador') : '← / → · Espacio') + '</span></div></footer>';
}
function notify(message, error = false) {
  document.querySelector(".toast")?.remove();
  const node = document.createElement("div");
  node.className = "toast";
  node.setAttribute("role", error ? "alert" : "status");
  node.textContent = message;
  (overlay.open ? overlay : document.body).append(node);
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
  const director = cards(lanInfo.directorUrls || [], lanInfo.directorQrSvgs || [], "Dirección musical", "Comparte este enlace solo con el director. Sus saltos cambian el directo sin confirmación.");
  const noAddress = !control && !stage ? `<div class="lan-empty"><strong>No se encontró una dirección de esta red</strong><p>Comprueba que el PC está conectado a la Wi-Fi o red local y vuelve a abrir esta ventana.</p></div>` : "";
  openOperatorModal(`<div class="modal-backdrop"><section class="modal lan-modal"><h2>Conectar dispositivos por LAN</h2><p>El móvil o la tablet deben estar en la misma red que este PC. LAN funciona solo en la red local, no por Internet. Para acceso remoto utiliza la app web conectada a la iglesia.</p><div class="lan-access-note"><strong>Acceso privado</strong><span>Comparte cada QR solo con la persona adecuada.</span></div><div class="lan-cards">${control}${stage}${director}</div>${noAddress}<p class="lan-firewall-note">Si Windows pregunta, permite la conexión en redes privadas.</p><div class="modal-footer"><button class="btn" data-modal-cancel>Cerrar</button><button class="btn" data-action="director-stop">${lanInfo.directorStopped ? "Reactivar dirección" : "Parar mando de dirección"}</button><button class="btn danger" data-action="lan-stop">Detener servidor LAN</button></div></section></div>`);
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

let navigationPending = false;
async function navigateVerse(delta) {
  if (navigationPending) return;
  navigationPending = true;
  try {
    const verse = await navigateBible(call, delta, state.live?.entryId);
    render();
    if (verse) {
      const row = document.querySelector(`[data-verse="${CSS.escape(verse)}"]`);
      row?.focus({preventScroll:true});
      row?.scrollIntoView({block:"nearest"});
    }
  } finally { navigationPending = false; }
}

function missingMediaActionsMarkup(entry) {
  if (view !== "operator" || !entry || !["audio", "video"].includes(entry.kind) || !entry.mediaMissing) return "";
  return `<div class="v0-card-tools missing-media-actions" role="status">
    <span>Medio no disponible</span>
    <button type="button" class="small-btn" data-action="retry-media" data-id="${entry.id}">Reintentar</button>
    <button type="button" class="small-btn" data-action="relocate-media" data-id="${entry.id}">Volver a localizar</button>
    <button type="button" class="small-btn" data-action="omit-media" data-id="${entry.id}">Omitir</button>
  </div>`;
}

function mediaMarkup(entry, className, preview = false) {
  const format = entry?.kind;
  if (format !== "audio" && format !== "video") return "";
  const source = entry.mediaMissing ? "" : safeImageUrl(entry.mediaPath);
  if (!source) {
    return view === "operator"
      ? '<span role="status">No se encuentra el archivo de audio o vídeo.</span>'
      : "";
  }
  return `<${format} class="${className}" data-local-media="${esc(entry.id)}" src="${esc(source)}" aria-label="${esc(entry.title)}" preload="metadata" playsinline muted ${preview ? "controls" : ""}></${format}>
    ${view === "operator" ? '<span class="media-error" role="status" hidden></span>' : ""}`;
}

let lastOperatorStateJson = "";
let lastDisplayPanelJson = "";

async function call(name, args = {}) {
  try {
    const result = await invoke(name, args);
    const snapshot = result?.snapshot || result;
    if (view === "operator" && snapshot && typeof snapshot === "object" && "songs" in snapshot
        && (!state || snapshot.version >= state.version)) {
      const nextJson = JSON.stringify(snapshot);
      if (!state || nextJson !== lastOperatorStateJson) {
        lastOperatorStateJson = nextJson;
        const previousState = state;
        state = snapshot;
        render(previousState);
      }
    }
    return result;
  } catch (error) {
    notify(typeof error === "string" ? error : "No se pudo completar la acción", true);
    throw error;
  }
}

function indexForCursor(cursor) {
  return cursor ? state.service.findIndex((entry) => entry.id === cursor.entryId) : -1;
}

function nextContent(cursor) {
  const entry = currentEntry(cursor);
  if (!entry) return null;
  if (cursor.slideIndex + 1 < entry.slides.length) {
    const nextSlide = entry.slides[cursor.slideIndex + 1];
    const resolved = resolveBibleSlide(entry, nextSlide);
    return { title: resolved.fullReference || entry.title, body: resolved.body };
  }
  const index = indexForCursor(cursor);
  const next = index >= 0 ? state.service[index + 1] : null;
  if (!next) return null;
  const firstResolved = next.slides?.[0] ? resolveBibleSlide(next, next.slides[0]) : { body: "" };
  return { title: next.title, body: firstResolved.body };
}

function render(previousState) {
  if (!state) return;
  applyPresentationTheme();
  applyUiTheme();
  const previousMedia = app.querySelector("[data-local-media]");
  if (view !== "operator" && (outputProfile || outputBlack)) renderConfiguredOutput();
  else if (view === "projector") renderProjector();
  else if (view === "stage") renderStage();
  else {
    const focused = document.activeElement;
    const action = focused instanceof HTMLButtonElement && app.contains(focused) && focused.dataset.action;
    const focusSelector = action ? ["action", "id", "index", "delta"].reduce((selector, key) =>
      focused.dataset[key] === undefined ? selector : selector + `[data-${key}="${CSS.escape(focused.dataset[key])}"]`, "button") : null;
    const focusPeers = focusSelector ? [...app.querySelectorAll(focusSelector)] : [];
    const previewOnly = workspace === "service" && previousState?.preview
      && previousState.preview.entryId === state.preview?.entryId
      && JSON.stringify({ ...previousState, preview: state.preview, version: state.version }) === JSON.stringify(state)
      && app.querySelector('[data-action="select-slide"]');
    if (previewOnly) {
      // Keep click targets connected between the first click and native dblclick.
      for (const button of app.querySelectorAll('[data-action="select-slide"]')) {
        const selected = button.dataset.id === state.preview.entryId
          && Number(button.dataset.index) === state.preview.slideIndex;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
        const badges = button.querySelector(".slide-state-badges");
        badges?.querySelector(".is-preview")?.remove();
        if (selected) badges?.insertAdjacentHTML("afterbegin", '<span class="state-badge is-preview">Preview</span>');
      }
      const template = document.createElement("template");
      template.innerHTML = renderControlRail(currentEntry(state.preview), currentSlide(state.preview), currentEntry(state.live), currentSlide(state.live));
      const preview = template.content.querySelector(".preview-card");
      if (preview) app.querySelector(".preview-card")?.replaceWith(preview);
      app.querySelector(".v0-control-dock").outerHTML = renderControlDock(currentEntry(state.preview), currentSlide(state.preview), currentEntry(state.live));
    } else renderOperator();
    if (focusSelector && !focused.isConnected) {
      const peers = app.querySelectorAll(focusSelector);
      if (peers.length === focusPeers.length) peers[focusPeers.indexOf(focused)]?.focus({ preventScroll: true });
    }
    requestAnimationFrame(fitStageViewports);
  }

  void refreshMedia?.();
  const nextMedia = app.querySelector("[data-local-media]");
  if (!nextMedia) return;
  const error = nextMedia.nextElementSibling;
  const media = previousMedia?.src === nextMedia.src
    && previousMedia.dataset.localMedia === nextMedia.dataset.localMedia ? previousMedia : nextMedia;
  if (media === previousMedia) nextMedia.replaceWith(media);
  if (view !== "operator" || !error) return;
  const showError = () => {
    error.hidden = false;
    error.textContent = "No se pudo reproducir el archivo. Comprueba que esté disponible y que Windows admita su formato.";
  };
  media.onerror = showError;
  if (media.error) showError();
}

function renderConfiguredOutput() {
  const blank = outputBlack || (view === "projector" && state.blankMode === "black");
  if (blank || !outputProfile) {
    app.innerHTML = '<main class="projector-view blackout"></main>';
    return;
  }
  const {fields, foreground, background, font, size, margin, align} = outputProfile;
  const entry = currentEntry(state.live);
  const slide = currentSlide(state.live);
  const resolved = slide ? resolveBibleSlide(entry, slide) : { body: "", reference: "", translation: "", fullReference: "" };
  const next = nextContent(state.live);
  const alert = view === "projector" ? publicAlert() : privateAlert();
  const backgroundImage = safeImageUrl(entry?.backgroundImage || (entry?.kind === "image" ? "" : slide?.imagePath));
  const refMarkup = entry?.kind === "bible" && resolved.reference
    ? `<span class="output-ref">${esc(resolved.reference)}</span>${resolved.translation ? ` <span class="output-translation">${esc(resolved.translation)}</span>` : ""}`
    : "";
  const content = {
    current: (view === "projector" ? mediaMarkup(entry, "output-medium") : "")
      || (slide ? (entry?.kind === "image" ? imageMarkup(slide.imagePath, "output-medium") : "") + esc(resolved.body)
        : "Esperando proyección"),
    next: next ? `<strong>${esc(next.title)}</strong><br>${esc(next.body)}` : "",
    reference: refMarkup,
    clock: '<time data-output-clock></time>',
    alert: alert ? esc(alert.text) : "",
  };
  if (view === "stage") {
    const index = indexForCursor(state.live);
    content.song = index < 0 ? "" : esc(state.service.slice(index + 1).find(item => item.kind === "song")?.title);
    content.chords = [esc(entry?.key || ""), esc(chordChart(slide, entry?.chords))].filter(Boolean).join("<br>");
    content.notes = esc(entry?.notes || "");
  }
  const node = document.createElement("main");
  node.className = "configured-output";
  Object.assign(node.style, {
    color: foreground, backgroundColor: background, fontFamily: font, fontSize: size + "px",
    padding: margin + "vw", textAlign: align,
  });
  if (backgroundImage) node.style.backgroundImage = `url("${backgroundImage.replace(/["\\]/g, "")}")`;
  node.innerHTML = fields.filter(field => Object.hasOwn(content, field) && content[field]).map(field =>
    `<div class="${field === "current" ? "output-current" : "output-secondary"}">${content[field]}</div>`
  ).join("");
  app.replaceChildren(node);
  tickOutputClock();
}

function tickOutputClock() {
  const clock = app.querySelector("[data-output-clock]");
  if (clock) clock.textContent = new Date().toLocaleTimeString("es", {hour:"2-digit", minute:"2-digit"});
}

if (view !== "operator") setInterval(tickOutputClock, 1000);

function renderProjector() {
  const cursor = state.live;
  const entry = currentEntry(cursor);
  const slide = currentSlide(cursor);
  const resolved = slide ? resolveBibleSlide(entry, slide) : { body: "", reference: "", translation: "", fullReference: "" };
  const blank = state.blankMode === "black";
  const alert = publicAlert();
  const background = safeImageUrl(entry?.backgroundImage || (entry?.kind === "image" ? "" : slide?.imagePath));
  const footerMarkup = entry?.kind === "bible"
    ? `<span class="bible-ref">${esc(resolved.reference || entry.title)}</span>${resolved.translation ? `<span class="bible-translation"> · ${esc(resolved.translation)}</span>` : ""}`
    : esc(entry?.title || "");
  app.innerHTML = `<main class="projector-view ${blank ? "blackout" : ""}">
    ${!blank && background ? `<div class="projector-image-background" style="background-image:url('${esc(background)}')"></div>` : ""}
    ${!blank && entry?.kind === "image" && slide?.imagePath ? imageMarkup(slide.imagePath, "projector-image") : ""}
    ${!blank ? mediaMarkup(entry, "projector-media") : ""}
    ${!blank && resolved.body && !["audio", "video"].includes(entry?.kind) ? `<div class="projector-content${entry?.kind === "bible" ? " bible-projection" : ""}">${esc(resolved.body)}</div>` : ""}
    ${!blank && entry ? `<div class="projector-footer">${footerMarkup}</div>` : ""}
    ${!blank && alert ? `<div class="alert-banner">${esc(alert.text)}</div>` : ""}
  </main>`;
}

function renderStage() {
  const cursor = state.live;
  const entry = currentEntry(cursor);
  const slide = currentSlide(cursor);
  const resolved = slide ? resolveBibleSlide(entry, slide) : { body: "", reference: "", translation: "", fullReference: "" };
  const next = nextContent(cursor);
  const note = entry?.notes || "Sin notas para este elemento";
  const alert = privateAlert();
  const stageHeading = entry
    ? (entry.kind === "bible"
      ? `${esc(resolved.reference || entry.title)}${resolved.translation ? ` · ${esc(resolved.translation)}` : ""}`
      : `${esc(entry.title)}${slide?.label && slide.label !== entry.title ? ` · ${esc(slide.label)}` : ""}`)
    : "Sin elemento";
  app.innerHTML = `<main class="stage-view">
    <div class="stage-grid">
      <section class="stage-panel stage-current">
        <h2>En vivo · ${stageHeading}</h2>
        <div class="stage-current-text">${slide ? `${imageMarkup(slide.imagePath, "rail-image")}${esc(resolved.body)}` : "Esperando la proyección"}</div>
      </section>
      <section class="stage-panel"><h2>Acordes${entry?.key ? ` · ${esc(entry.key)}` : ""}${entry?.bpm ? ` · ${esc(entry.bpm)} BPM` : ""}${entry?.timeSignature ? ` · ${esc(entry.timeSignature)}` : ""}</h2><div class="stage-chords">${chordChart(slide, entry?.chords) ? esc(chordChart(slide, entry?.chords)) : "Aún no hay acordes en esta canción"}</div></section>
      <section class="stage-panel"><h2>Siguiente</h2><div class="stage-next">${next ? `<strong>${esc(next.title)}</strong><br>${esc(next.body)}` : "Fin del servicio"}</div></section>
      <section class="stage-panel"><h2>Notas privadas</h2><div class="stage-notes">${esc(note)}</div></section>
      ${alert ? `<div class="alert-banner">${esc(alert.text)}</div>` : ""}
    </div>
  </main>`;
}

function renderOperator() {
  const regions = [".v0-main", ".v0-live-rail", ".service-list", ".slide-strip", ".v0-sidebar"];
  const sameWorkspace = app.querySelector(".v0-main")?.dataset.workspace === workspace;
  const offsets = sameWorkspace ? regions.map(selector => {
    const region = app.querySelector(selector);
    return [region?.scrollLeft || 0, region?.scrollTop || 0];
  }) : [];
  if (workspace !== "displays" && displaysCleanup) {
    displaysCleanup();
    displaysCleanup = null;
    displaysHost = null;
  }
  if (workspace !== "shared" && sharedCleanup) {
    sharedCleanup();
    sharedCleanup = null;
    sharedHost = null;
  }
  if (displaysHost?.isConnected) displaysHost.remove();
  if (sharedHost?.isConnected) sharedHost.remove();
  const previewEntry = currentEntry(state.preview);
  const previewSlide = currentSlide(state.preview);
  const liveEntry = currentEntry(state.live);
  const liveSlide = currentSlide(state.live);
  const q = search.trim().toLocaleLowerCase("es");
  const filtered = state.songs.filter((song) => {
    if (!q) return true;
    const fields = { title: song.title, artist: song.artist, author: song.author, lyrics: song.slides.map((slide) => slide.body).join(" ") };
    const haystack = searchScope === "all" ? [fields.title, fields.artist, fields.author, song.key, ...song.slides.map((slide) => slide.body)].join(" ") : fields[searchScope] || "";
    return haystack.toLocaleLowerCase("es").includes(q);
  });
  const isIntegrated = workspace === "displays" || workspace === "shared" || workspace === "backups";
  const page = isIntegrated ? ""
    : workspace === "library" ? renderLibrary(filtered)
    : workspace === "bible" ? renderBiblePane(esc, renderLegacyBible(), liveEntry?.kind === "bible" ? (liveSlide?.label || liveEntry.title) : null, state.live?.entryId)
    : workspace === "reports" ? renderReports()
    : renderService();
  const active = (name) => workspace === name ? " active" : "";
  const collapseBtn = `<button type="button" class="small-btn v0-collapse-btn" data-action="toggle-sidebar" aria-label="${layoutPrefs.sidebarCollapsed ? "Expandir barra lateral" : "Contraer barra lateral"}" aria-expanded="${!layoutPrefs.sidebarCollapsed}" title="${layoutPrefs.sidebarCollapsed ? "Expandir navegación" : "Contraer navegación"}">☰</button>`;

  app.innerHTML = '<div class="shell v0-shell">' +
    '<header class="v0-titlebar"><div class="v0-brand">' + collapseBtn + '<div class="brand-mark">P</div><strong>Proyecta</strong><span class="v0-title-separator">/</span><span class="v0-document-name">' + esc(state.serviceName || "Servicio") + '</span></div><div class="v0-title-actions"><button class="btn' + active("shared") + '" data-action="shared-library">Biblioteca compartida</button><button class="btn" data-action="open-service">Abrir</button><button class="btn primary" data-action="save-service">Guardar</button></div></header>' +
    '<div class="v0-workspace ' + (isIntegrated ? "is-integrated" : "") + ' ' + (layoutPrefs.sidebarCollapsed ? "is-sidebar-collapsed" : "") + '">' +
    '<nav class="v0-sidebar" aria-label="Navegación principal"><div class="v0-nav-group"><span class="v0-nav-caption">OPERACIÓN</span><button class="v0-nav-item' + active("service") + '" data-action="tab-service"' + (workspace === "service" ? ' aria-current="page"' : '') + '><span>▤</span><span>Servicio</span></button><button class="v0-nav-item' + active("library") + '" data-action="tab-library"' + (workspace === "library" ? ' aria-current="page"' : '') + '><span>♫</span><span>Biblioteca</span> <kbd>Ctrl K</kbd></button></div><div class="v0-nav-group"><span class="v0-nav-caption">HERRAMIENTAS</span><button class="v0-nav-item' + active("bible") + '" data-action="tab-bible"' + (workspace === "bible" ? ' aria-current="page"' : '') + '><span>▧</span><span>Biblia</span></button><button class="v0-nav-item' + active("reports") + '" data-action="tab-reports"' + (workspace === "reports" ? ' aria-current="page"' : '') + '><span>▥</span><span>Informes</span></button><button class="v0-nav-item' + active("backups") + '" data-action="tab-backups"' + (workspace === "backups" ? ' aria-current="page"' : '') + '><span>⛁</span><span>Copias</span></button></div><div class="v0-sidebar-spacer"></div><button class="v0-nav-item' + active("displays") + '" data-action="display-manager"' + (workspace === "displays" ? ' aria-current="page"' : '') + '><span>▣</span><span>Pantallas</span></button><button class="v0-nav-item" data-action="lan-toggle"><span>⌁</span><span>Control LAN</span> <i class="v0-lan-dot ' + (lanInfo.running ? "is-running" : "") + '"></i></button><button class="v0-nav-item" data-action="open-stage"><span>◫</span><span>Vista de escenario</span></button><div class="v0-sidebar-tools"><button class="small-btn" data-action="edit-theme">Tema proyección</button><button class="small-btn" data-action="edit-ui-theme">Apariencia</button></div><div class="v0-sidebar-foot"><span>PROYECTA</span><small>Escritorio · local</small></div></nav>' +
    (!layoutPrefs.sidebarCollapsed ? '<div class="win-resizer" data-resize="sidebar" role="separator" aria-orientation="vertical" aria-label="Redimensionar navegación" tabindex="0"></div>' : '') +
    '<main class="v0-main ' + (isIntegrated ? "is-integrated-main" : "") + '" data-workspace="' + workspace + '"><div class="v0-page ' + (workspace === "service" ? "v0-service-page" : workspace === "bible" ? "v0-bible-page" : "v0-content-page") + '">' + page + '</div></main>' +
    (!isIntegrated ? '<div class="win-resizer" data-resize="rail" role="separator" aria-orientation="vertical" aria-label="Redimensionar panel de proyección" aria-valuemin="240" aria-valuemax="460" aria-valuenow="' + layoutPrefs.railWidth + '" tabindex="0"></div>' + renderControlRail(previewEntry, previewSlide, liveEntry, liveSlide) : '') +
    '</div>' + renderControlDock(previewEntry, previewSlide, liveEntry) +
    '<footer class="v0-statusbar"><span><i class="status-dot"></i>Guardado local en este PC · Sin Internet</span><span class="win-statusbar-sync" data-shared-statusbar></span><span>' + state.songs.length + ' canciones · ' + state.service.length + ' elementos</span></footer></div>';
  updateSharedStatusbar();

  if (workspace === "displays" && displaysHost) {
    app.querySelector(".v0-main")?.replaceChildren(displaysHost);
  } else if (workspace === "shared" && sharedHost) {
    app.querySelector(".v0-main")?.replaceChildren(sharedHost);
  } else if (workspace === "backups" && backupsHost) {
    app.querySelector(".v0-main")?.replaceChildren(backupsHost);
  }
  regions.forEach((selector, index) => {
    if (offsets[index]) app.querySelector(selector)?.scrollTo(...offsets[index]);
  });
}

function renderLegacyBible() {
  const modules = state.bibleModules || [];
  if (!modules.length) return "";
  const options = modules.map(module => `<option value="${esc(module.id)}">${esc(module.name)}</option>`).join("");
  return `<div class="bible-search"><h3>Módulos Proyecta anteriores</h3><label for="bible-module">Traducción</label><select class="field" id="bible-module">${options}</select><label for="bible-reference">Referencia</label><div class="bible-reference-row"><input class="field" id="bible-reference" placeholder="Juan 3:16-18" /><button class="btn" data-action="add-bible-passage">Añadir al servicio</button></div></div>`;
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
  return `<div class="heading-row"><div><h1>Biblioteca</h1><div class="subheading">Busca por título, artista, autor o letra y añade canciones al servicio.</div></div><button class="btn primary" data-action="new-song">+ Nueva canción</button><details class="library-tools"><summary class="btn">Importar</summary><div><button class="btn" data-action="import-songbook">Importar cancionero JSON</button><button class="btn" data-action="add-demo-song">Cargar demo</button></div></details></div>
    <div class="library-toolbar"><div class="search-row"><label class="visually-hidden" for="song-search">Buscar canciones</label><input id="song-search" class="field" aria-label="Buscar canciones por título, artista, autor o letra" placeholder="Buscar por título, artista, autor o letra" value="${esc(search)}" /><button class="small-btn" data-action="clear-search" ${search ? "" : "disabled"}>Borrar</button><select id="search-scope" class="field" aria-label="Buscar dentro de"><option value="all" ${searchScope === "all" ? "selected" : ""}>Todos los campos</option><option value="title" ${searchScope === "title" ? "selected" : ""}>Título</option><option value="artist" ${searchScope === "artist" ? "selected" : ""}>Artista</option><option value="author" ${searchScope === "author" ? "selected" : ""}>Autor</option><option value="lyrics" ${searchScope === "lyrics" ? "selected" : ""}>Letra</option></select></div><div class="library-list-tools"><span class="result-count" aria-live="polite">${songs.length} de ${state.songs.length} canciones</span><button class="small-btn" data-action="toggle-library-density" aria-pressed="${compactLibrary}" title="Cambiar densidad de la lista">${compactLibrary ? "Vista cómoda" : "Vista compacta"}</button></div></div><section class="song-list ${compactLibrary ? "is-compact" : ""}" aria-label="Canciones de la biblioteca">${list}</section>`;
}
function renderService() {
  const entries = state.service.map((entry, index) => {
    const selected = state.preview?.entryId === entry.id;
    const live = state.live?.entryId === entry.id;
    const kindLabel = entry.kind === "image" ? "Imagen" : entry.kind === "audio" ? "Audio" : entry.kind === "video" ? "Vídeo" : entry.kind === "bible" ? "Biblia" : entry.kind === "custom-text" ? "Texto" : "Canción";
    return `<article class="service-card ${selected ? "selected" : ""} ${live ? "live" : ""}" data-action="select-entry" data-id="${entry.id}">
      <span class="service-number">${String(index + 1).padStart(2, "0")}</span>
      <span class="service-title">${esc(entry.title)}</span>
      ${live ? '<span class="state-badge is-live">Directo</span>' : ""}
      ${selected ? '<span class="state-badge is-preview">Preview</span>' : ""}
      ${entry.mediaMissing ? '<span class="state-badge is-missing">Ausente</span>' : ""}
      <span class="service-kind">${kindLabel}</span>
      <button class="small-btn" data-action="move-entry" data-id="${entry.id}" data-delta="-1" title="Subir">↑</button><button class="small-btn" data-action="move-entry" data-id="${entry.id}" data-delta="1" title="Bajar">↓</button>${entry.backgroundImage ? `<button class="small-btn" data-action="clear-entry-background" data-id="${entry.id}" title="Quitar fondo">Quitar fondo</button>` : `<button class="small-btn" data-action="set-entry-background" data-id="${entry.id}" title="Asignar fondo">Fondo</button>`}<button class="small-btn" data-action="edit-notes" data-id="${entry.id}" title="Notas privadas">✎</button><button class="small-btn" data-action="remove-entry" data-id="${entry.id}" title="Quitar">×</button>
    </article>`;
  }).join("");
  const selected = currentEntry(state.preview);
  const modeButtons = [
    ["list", "Lista"],
    ["grid", "Cuadrícula"],
    ["compact", "Compacto"],
  ].map(([modeId, label]) => `<button type="button" class="small-btn ${serviceSlideMode === modeId ? "primary" : ""}" data-action="slide-view-mode" data-mode="${modeId}" aria-pressed="${serviceSlideMode === modeId}">${label}</button>`).join("");

  const slideStrip = selected ? `<div class="service-detail">
    <div class="slide-pane-header">
      <h3>Diapositivas · ${esc(selected.title)} <span class="subheading">(clic previsualiza · doble clic proyecta)</span></h3>
      <div class="slide-mode-switch" role="group" aria-label="Modo de visualización de diapositivas">${modeButtons}</div>
    </div>
    <div class="service-toolbar">${selected.backgroundImage ? `<button class="small-btn" data-action="clear-entry-background" data-id="${selected.id}">Quitar fondo del elemento</button>` : `<button class="small-btn" data-action="set-entry-background" data-id="${selected.id}">Asignar fondo al elemento</button>`}</div>
    <div class="slide-strip is-mode-${serviceSlideMode}">
      ${selected.slides.map((slide, i) => {
        const isPreviewSlide = state.preview?.entryId === selected.id && state.preview?.slideIndex === i;
        const isLiveSlide = state.live?.entryId === selected.id && state.live?.slideIndex === i;
        const resolved = resolveBibleSlide(selected, slide);
        const fullText = resolved.body || (slide.imagePath ? "[Imagen]" : "Sin texto");
        const firstLine = fullText.split(/\r?\n/)[0] || fullText;
        const compactKey = `${selected.id}:${i}`;
        const isExpanded = expandedCompactSlides.has(compactKey);
        const canQuickEdit = !["audio", "video", "image"].includes(selected.kind);
        const stateBadges = `${isPreviewSlide ? '<span class="state-badge is-preview">Preview</span>' : ""}${isLiveSlide ? '<span class="state-badge is-live">Directo</span>' : ""}`;
        const headerRow = `<div class="slide-card-head">
          <span class="slide-chip-index">${String(i + 1).padStart(2, "0")}</span>
          ${resolved.reference ? `<strong class="slide-chip-label">${esc(resolved.reference)}${resolved.translation ? ` · ${esc(resolved.translation)}` : ""}</strong>` : ""}
          <span class="slide-state-badges">${stateBadges}</span>
        </div>`;
        const bodyContent = serviceSlideMode === "compact"
          ? `<div class="slide-compact-summary">${esc(firstLine)}</div>${isExpanded ? `<div class="slide-chip-body">${esc(fullText)}</div>` : ""}`
          : `<div class="slide-chip-body">${esc(fullText)}</div>`;
        const secondaryActions = `<div class="slide-card-actions">
          ${serviceSlideMode === "compact" ? `<button type="button" class="small-btn" data-action="toggle-compact-slide" data-compact-key="${esc(compactKey)}" aria-expanded="${isExpanded}">${isExpanded ? "Ocultar" : "Ver texto"}</button>` : ""}
          ${canQuickEdit ? `<button type="button" class="small-btn" data-action="edit-slide" data-id="${selected.id}" data-index="${i}">Editar</button>` : ""}
        </div>`;
        return `<div class="slide-item-wrap ${isPreviewSlide ? "active" : ""} ${isLiveSlide ? "is-live" : ""}">
          <button type="button" class="slide-chip ${isPreviewSlide ? "active" : ""} ${isLiveSlide ? "is-live" : ""}" data-action="select-slide" data-id="${selected.id}" data-index="${i}" aria-pressed="${isPreviewSlide}" ${isLiveSlide ? 'aria-current="true"' : ""}>
            ${headerRow}${bodyContent}
          </button>
          ${secondaryActions}
        </div>`;
      }).join("")}
    </div>
  </div>` : `<div class="empty"><strong>Selecciona un elemento</strong>Elige una canción de la lista para ver sus diapositivas.</div>`;
  return `<div class="heading-row"><div><h1>${esc(state.serviceName || "Servicio")}</h1><div class="subheading">Ordena los elementos y prepara el próximo pase.</div></div><button class="btn" data-action="edit-service-metadata">Datos del servicio</button><button class="btn" data-action="create-service">Nuevo servicio</button></div>
    <div class="service-toolbar"><button class="btn" data-action="new-custom">＋ Diapositiva de texto</button><button class="btn" data-action="add-media">+ Audio/vídeo</button><button class="btn" data-action="add-image">+ Añadir imagen</button><button class="btn" data-action="tab-library">＋ Añadir canción</button></div>
    <div class="service-workbench">
      <section class="service-list-pane"><div class="pane-heading">Elementos del servicio <span>${state.service.length}</span></div>${state.service.length ? `<section class="service-list">${entries}</section>` : `<div class="empty"><strong>El servicio está vacío</strong>Añade canciones o una diapositiva de texto.</div>`}</section>
      <div class="win-resizer" data-resize="service" role="separator" aria-orientation="vertical" aria-label="Redimensionar lista y diapositivas" tabindex="0"></div>
      <section class="service-slide-pane">${slideStrip}</section>
    </div>`;
}

function showSlideQuickEditor(entry, slideIndex) {
  if (!entry || !entry.slides?.[slideIndex]) return;
  const slide = entry.slides[slideIndex];
  const canUpdateLibrary = entry.kind === "song" && Boolean(entry.sourceId);
  openOperatorModal(`<div class="modal-backdrop"><section class="modal">
    <h2>Editar diapositiva · ${esc(entry.title)} (#${slideIndex + 1})</h2>
    <div class="form-row"><label for="quick-slide-label">Etiqueta o sección</label><input id="quick-slide-label" class="field" maxlength="120" value="${esc(slide.label || "")}" placeholder="Verso, Coro, Puente…" /></div>
    <div class="form-row"><label for="quick-slide-body">Texto de la diapositiva</label><textarea id="quick-slide-body" class="field">${esc(slide.body || "")}</textarea></div>
    ${canUpdateLibrary ? `<fieldset class="quick-edit-scope"><legend>Alcance de la edición</legend>
      <label><input type="radio" name="quick-slide-scope" value="service" checked /> Solo en este servicio (corrección local; no modifica otras apariciones ni la biblioteca)</label>
      <label><input type="radio" name="quick-slide-scope" value="library" /> También actualizar la canción en la biblioteca local (canción oficial local; nunca sobrescribe la biblioteca compartida automáticamente)</label>
    </fieldset>` : ""}
    <div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-quick-slide">Guardar cambio</button></div>
  </section></div>`);
  overlay.querySelector("#save-quick-slide").addEventListener("click", async () => {
    const scope = overlay.querySelector('input[name="quick-slide-scope"]:checked')?.value || "service";
    await call("edit_service_slide", {
      id: entry.id,
      slideIndex,
      label: overlay.querySelector("#quick-slide-label").value,
      body: overlay.querySelector("#quick-slide-body").value,
      updateLibrarySong: scope === "library",
    });
    closeOperatorModal();
    notify(scope === "library" ? "Diapositiva y canción local actualizadas" : "Corrección local guardada en el servicio");
  });
}

function showServiceMetadataEditor() {
  openOperatorModal(`<div class="modal-backdrop"><section class="modal"><h2>Datos del servicio</h2><div class="form-row"><label for="service-name">Nombre</label><input id="service-name" class="field" maxlength="100" value="${esc(state.serviceName || "")}" /></div><div class="form-row"><label for="service-date">Fecha</label><input id="service-date" class="field" type="date" value="${esc(state.serviceDate || "")}" /></div><div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-service-metadata">Guardar</button></div></section></div>`);
  overlay.querySelector("#save-service-metadata").addEventListener("click", async () => {
    await call("update_service_metadata", { name: overlay.querySelector("#service-name").value, date: overlay.querySelector("#service-date").value });
    closeOperatorModal();
  });
}

async function showThemeEditor() {
  const fonts = await loadInstalledFonts();
  const theme = state.theme || { backgroundColor: "#050609", textColor: "#ffffff", fontFamily: "Segoe UI", fontSizePx: 64, alignment: "center" };
  openOperatorModal(`<div class="modal-backdrop"><section class="modal"><h2>Tema de proyección</h2><div class="form-grid"><div class="form-row"><label for="theme-background">Fondo</label><input id="theme-background" type="color" class="field color-field" value="${esc(theme.backgroundColor)}" /></div><div class="form-row"><label for="theme-text">Texto</label><input id="theme-text" type="color" class="field color-field" value="${esc(theme.textColor)}" /></div></div><div class="form-row"><label for="theme-font">Tipografía</label>${fontPickerMarkup("theme-font", theme.fontFamily || "Segoe UI", fonts)}</div><div class="form-row"><label for="theme-size">Tamaño: <span id="theme-size-label">${theme.fontSizePx}px</span></label><input id="theme-size" type="range" min="24" max="120" step="2" value="${theme.fontSizePx}" /></div><label><input id="theme-auto" type="checkbox" ${theme.autoFontSize ? "checked" : ""} /> Reducir el tamaño en pantallas pequeñas</label><p id="theme-font-sample">Así se verá el texto</p><p id="theme-font-status" role="status"></p><div class="form-row"><label for="theme-align">Alineación</label><select id="theme-align" class="field"><option value="left" ${theme.alignment === "left" ? "selected" : ""}>Izquierda</option><option value="center" ${theme.alignment === "center" ? "selected" : ""}>Centro</option><option value="right" ${theme.alignment === "right" ? "selected" : ""}>Derecha</option></select></div><div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-theme">Guardar tema</button></div></section></div>`);
  const font = overlay.querySelector("#theme-font");
  const size = overlay.querySelector("#theme-size");
  const sample = overlay.querySelector("#theme-font-sample");
  const fontStatus = overlay.querySelector("#theme-font-status");
  const updateSample = () => {
    const family = font.value.trim().toLowerCase();
    sample.style.fontFamily = `${JSON.stringify(font.value.trim())}, "Segoe UI", sans-serif`;
    sample.style.fontSize = `${Number(size.value) / 4}px`;
    fontStatus.textContent = family && !fonts.some(item => item.toLowerCase() === family)
      ? "Fuente no detectada en este equipo. Se usará una alternativa."
      : "";
    overlay.querySelector("#theme-size-label").textContent = `${size.value}px`;
  };
  font.addEventListener("input", updateSample);
  size.addEventListener("input", updateSample);
  updateSample();
  overlay.querySelector("#save-theme").addEventListener("click", async () => {
    await call("update_presentation_theme", { theme: { backgroundColor: overlay.querySelector("#theme-background").value, textColor: overlay.querySelector("#theme-text").value, fontFamily: font.value.trim(), fontSizePx: Number(size.value), autoFontSize: overlay.querySelector("#theme-auto").checked, alignment: overlay.querySelector("#theme-align").value } });
    closeOperatorModal();
  });
}

async function showUiThemeEditor() {
  const fonts = await loadInstalledFonts();
  const original = { ...uiTheme };
  const draft = { ...uiTheme };
  openOperatorModal(`<div class="modal-backdrop"><section class="modal appearance-modal"><h2>Apariencia de Proyecta</h2><p class="subheading">Estos ajustes afectan a la interfaz de quien opera, no al proyector ni a la vista de escenario.</p>
    <div class="win-actions-row" style="margin-bottom:10px"><button type="button" class="small-btn" id="preset-win11-light">Windows 11 Claro</button><button type="button" class="small-btn" id="preset-win11-dark">Windows 11 Oscuro</button></div>
    <div class="form-grid"><div class="form-row"><label for="ui-accent">Color de acento</label><input id="ui-accent" type="color" class="field color-field" value="${esc(draft.accent)}" /></div><div class="form-row"><label for="ui-background">Fondo de la aplicación</label><input id="ui-background" type="color" class="field color-field" value="${esc(draft.background)}" /></div></div>
    <div class="form-grid"><div class="form-row"><label for="ui-font">Tipografía de la interfaz</label>${fontPickerMarkup("ui-font", draft.fontFamily, fonts)}</div><div class="form-row"><label for="ui-density">Espaciado</label><select id="ui-density" class="field"><option value="comfortable" ${draft.density === "comfortable" ? "selected" : ""}>Cómodo</option><option value="compact" ${draft.density === "compact" ? "selected" : ""}>Compacto</option></select></div></div>
    <div class="form-row"><label for="ui-size">Tamaño del texto: <span id="ui-size-label">${draft.fontScale}%</span></label><input id="ui-size" type="range" min="90" max="140" step="5" value="${draft.fontScale}" /><div class="range-hints"><span>90%</span><span>100%</span><span>140%</span></div></div>
    <div class="appearance-preview" id="appearance-preview"><strong>Vista previa</strong><p>Biblioteca · Cuando amanece</p><button class="btn primary" type="button">Acción principal</button></div>
    <div class="modal-footer"><button class="btn" id="reset-ui-theme">Restablecer valores</button><button class="btn" id="cancel-ui-theme">Cancelar</button><button class="btn primary" id="save-ui-theme">Guardar apariencia</button></div></section></div>`);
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
  overlay.querySelector("#preset-win11-light").addEventListener("click", () => {
    overlay.querySelector("#ui-accent").value = "#5c54d4";
    overlay.querySelector("#ui-background").value = "#f3f3f3";
    preview();
  });
  overlay.querySelector("#preset-win11-dark").addEventListener("click", () => {
    overlay.querySelector("#ui-accent").value = "#8e88f2";
    overlay.querySelector("#ui-background").value = "#202020";
    preview();
  });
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
    closeOperatorModal();
  });
  overlay.querySelector("#save-ui-theme").addEventListener("click", () => {
    localStorage.setItem("proyecta-ui-theme", JSON.stringify(draft));
    uiTheme = { ...draft };
    applyUiTheme();
    closeOperatorModal();
    render();
    notify("Apariencia guardada en este equipo");
  });
}

async function showSongEditor(song = null) {
  let expectedScope="local";
  try {const report=await invoke("shared_action",{request:{action:"status"}});expectedScope=report.active?.scope || "local";} catch { /* Local editing remains available; the native guard checks any active scope. */ }
  const lyrics = song ? song.slides.map((slide) => slide.body).join("\n\n") : "";
  const draft = {
    id: song?.id || null, title: song?.title || "", artist: song?.artist || "", author: song?.author || "",
    key: song?.key || "", bpm: song?.bpm || "", timeSignature: song?.timeSignature || "", notes: song?.notes || "",
    chords: song?.chords || "", sourceId: song?.sourceId || null, sourceFormat: song?.sourceFormat || null,
    sourceMetadata: song?.sourceMetadata || null, originalLyrics: lyrics,
    slides: song?.slides ? song.slides.map((slide) => ({ ...slide })) : [],
  };
  openOperatorModal(`<div class="modal-backdrop"><section class="modal"><h2>${song ? "Editar canción" : "Nueva canción"}</h2>
    <div class="form-grid"><div class="form-row"><label for="song-title">Título</label><input id="song-title" class="field" value="${esc(draft.title)}" /></div><div class="form-row"><label for="song-artist">Artista o grupo</label><input id="song-artist" class="field" value="${esc(draft.artist)}" /></div><div class="form-row"><label for="song-author">Autor de la canción</label><input id="song-author" class="field" value="${esc(draft.author)}" /></div></div>
    <div class="form-grid"><div class="form-row"><label for="song-key">Tonalidad</label><input id="song-key" class="field" value="${esc(draft.key)}" placeholder="Ej.: A#" /></div><div class="form-row"><label for="song-bpm">Tempo (BPM)</label><input id="song-bpm" class="field" type="number" min="1" max="300" step="0.1" value="${esc(draft.bpm)}" /></div><div class="form-row"><label for="song-time-signature">Compás</label><input id="song-time-signature" class="field" value="${esc(draft.timeSignature)}" placeholder="Ej.: 4/4" /></div></div>
    <div class="form-row"><label for="song-notes">Notas de la canción</label><textarea id="song-notes" class="field chords">${esc(draft.notes)}</textarea></div>
    <div class="form-row"><label for="song-lyrics">Letra (párrafo en blanco = nueva diapositiva)</label><textarea id="song-lyrics" class="field">${esc(lyrics)}</textarea></div>
    <div class="form-row"><label for="song-chords">Acordes generales (alternativa si no hay acordes por diapositiva)</label><textarea id="song-chords" class="field chords">${esc(draft.chords)}</textarea></div>
    <div class="form-row"><label>Diapositivas y acordes por sección</label><div id="slide-editor" class="slide-editor"></div><button class="small-btn" id="split-lyrics">Separar letra en diapositivas</button></div>
    <div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-song">Guardar canción</button></div>
  </section></div>`);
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
    await call("save_song", { original: song, expectedScope, draft: {
      ...draft, title: overlay.querySelector("#song-title").value, artist: overlay.querySelector("#song-artist").value,
      author: overlay.querySelector("#song-author").value, key: overlay.querySelector("#song-key").value,
      bpm: Number(overlay.querySelector("#song-bpm").value) || null,
      timeSignature: overlay.querySelector("#song-time-signature").value, notes: overlay.querySelector("#song-notes").value,
      chords: overlay.querySelector("#song-chords").value, slides: clean,
    } });
    closeOperatorModal(); notify("Canción guardada");
  });
}
function showCustomTextEditor() {
  openOperatorModal(`<div class="modal-backdrop"><section class="modal"><h2>Diapositiva de texto</h2><div class="form-row"><label for="custom-title">Título del elemento</label><input class="field" id="custom-title" /></div><div class="form-row"><label for="custom-body">Texto</label><textarea class="field" id="custom-body"></textarea></div><div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-custom">Añadir al servicio</button></div></section></div>`);
  overlay.querySelector("#save-custom").addEventListener("click", async () => {
    await call("add_custom_text", { draft: { title: overlay.querySelector("#custom-title").value, body: overlay.querySelector("#custom-body").value } });
    closeOperatorModal(); workspace = "service"; render();
  });
}

function showAlertEditor(destination = null) {
  openOperatorModal(`<div class="modal-backdrop"><section class="modal"><h2>${destination === "stage" ? "Indicación privada al escenario" : "Nuevo aviso"}</h2><div class="form-row"><label for="alert-text">Texto</label><textarea class="field" id="alert-text"></textarea></div>${destination ? `<input type="hidden" id="alert-destination" value="stage" />` : `<div class="form-row"><label for="alert-destination">Destino del aviso</label><select class="field" id="alert-destination"><option value="projector">Proyector (público)</option><option value="stage">Escenario (privado)</option><option value="both">Proyector y escenario</option></select></div>`}<div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="send-alert">Enviar</button></div></section></div>`);
  overlay.querySelector("#send-alert").addEventListener("click", async () => {
    await call("send_alert", { text: overlay.querySelector("#alert-text").value, destination: overlay.querySelector("#alert-destination").value });
    closeOperatorModal(); notify("Aviso enviado");
  });
}

function showNotesEditor(entry) {
  openOperatorModal(`<div class="modal-backdrop"><section class="modal"><h2>Notas privadas · ${esc(entry.title)}</h2><div class="form-row"><label for="entry-notes">Solo visibles en la vista de escenario</label><textarea class="field" id="entry-notes">${esc(entry.notes || "")}</textarea></div><div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-notes">Guardar notas</button></div></section></div>`);
  overlay.querySelector("#save-notes").addEventListener("click", async () => {
    await call("update_service_notes", { id: entry.id, notes: overlay.querySelector("#entry-notes").value });
    closeOperatorModal();
  });
}

function closeModal(event) { if (event.target.closest("[data-modal-cancel]")) closeOperatorModal(); }
overlay.addEventListener("click", closeModal);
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

document.addEventListener("change", async (event) => {
  const bibleField = event.target.dataset.bibleChange;
  if (bibleField) {
    const value = event.target.value;
    try { await changeBible(call, bibleField, value); }
    catch { /* call already reports the error */ }
    finally {
      render();
      if (bibleField === "verse" && value) {
        const verse = document.querySelector(`[data-verse="${CSS.escape(value)}"]`);
        verse?.scrollIntoView({block:"nearest"});
        document.querySelector("#bible-verse")?.focus({preventScroll:true});
      }
    }
    return;
  }
  if (event.target.matches('[data-action="select-preview-target"]')) {
    previewTargetId = event.target.value || "auto";
    localStorage.setItem("proyecta-preview-target", previewTargetId);
    render();
    return;
  }
  if (event.target.id === "search-scope") { searchScope = event.target.value; render(); }
  if (event.target.matches("[data-panel-toggle]")) {
    panelVisibilityDraft[event.target.dataset.panelToggle] = event.target.checked;
    render();
  }
});

document.addEventListener("dragstart", (event) => {
  if (event.target.closest(".screen-panel")) return;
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

function collectDesktopUiPreferences() {
  return {
    uiTheme,
    layoutPrefs,
    panelOrder,
    panelVisibility,
    compactLibrary,
    serviceSlideMode,
    previewTargetId,
    railWidth,
  };
}

function applyRestoredDesktopUiPreferences(prefs) {
  if (!prefs || typeof prefs !== "object") return;
  try {
    if (prefs.uiTheme) localStorage.setItem("proyecta-ui-theme", JSON.stringify(prefs.uiTheme));
    if (prefs.layoutPrefs) localStorage.setItem("proyecta-layout-prefs", JSON.stringify(prefs.layoutPrefs));
    if (Array.isArray(prefs.panelOrder)) localStorage.setItem("proyecta-panel-order", JSON.stringify(prefs.panelOrder));
    if (prefs.panelVisibility) localStorage.setItem("proyecta-panel-visibility", JSON.stringify(prefs.panelVisibility));
    if (typeof prefs.compactLibrary === "boolean") localStorage.setItem("proyecta-library-compact", String(prefs.compactLibrary));
    if (prefs.serviceSlideMode) localStorage.setItem("proyecta-service-slide-mode", String(prefs.serviceSlideMode));
    if (prefs.previewTargetId) localStorage.setItem("proyecta-preview-target", String(prefs.previewTargetId));
    if (prefs.railWidth) localStorage.setItem(railWidthKey, String(prefs.railWidth));
  } catch { /* ignore storage quota errors */ }
  uiTheme = loadUiTheme();
  layoutPrefs = loadLayoutPrefs();
  panelOrder = loadPanelOrder();
  panelOrderDraft = [...panelOrder];
  panelVisibility = loadPanelVisibility();
  panelVisibilityDraft = { ...panelVisibility };
  compactLibrary = localStorage.getItem("proyecta-library-compact") === "true";
  serviceSlideMode = loadServiceSlideMode();
  previewTargetId = localStorage.getItem("proyecta-preview-target") || "auto";
  railWidth = Math.max(minRailWidth, Math.min(maxRailWidth, Number(localStorage.getItem(railWidthKey)) || 320));
  applyUiTheme();
  render();
}

function closeIntegratedWorkspace() {
  if (displaysCleanup) { displaysCleanup(); displaysCleanup = null; }
  displaysHost?.remove();
  displaysHost = null;
  if (sharedCleanup) { sharedCleanup(); sharedCleanup = null; }
  sharedHost?.remove();
  sharedHost = null;
  if (backupsCleanup) { backupsCleanup(); backupsCleanup = null; }
  backupsHost?.remove();
  backupsHost = null;
  workspace = previousWorkspace || "service";
  render();
  refreshDisplayPanelCache();
}

function showDisplayManager() {
  if (!["displays", "shared", "backups"].includes(workspace)) previousWorkspace = workspace;
  if (sharedCleanup) { sharedCleanup(); sharedCleanup = null; sharedHost = null; }
  if (backupsCleanup) { backupsCleanup(); backupsCleanup = null; backupsHost = null; }
  if (!displaysHost) {
    displaysHost = document.createElement("div");
    displaysHost.className = "screen-panel win-integrated-panel";
    displaysCleanup = mountDisplays(displaysHost, { onClose: closeIntegratedWorkspace });
  }
  workspace = "displays";
  render();
}

function showSharedWorkspace() {
  if (!["displays", "shared", "backups"].includes(workspace)) previousWorkspace = workspace;
  if (displaysCleanup) { displaysCleanup(); displaysCleanup = null; displaysHost = null; }
  if (backupsCleanup) { backupsCleanup(); backupsCleanup = null; backupsHost = null; }
  if (!sharedHost) {
    sharedHost = document.createElement("div");
    sharedHost.className = "shared-panel win-integrated-panel";
    sharedCleanup = mountSharedWorkspace(sharedHost, {
      invoke,
      openPublication: async (id) => {
        const result=await call("open_shared_publication",{id});
        if(lanInfo.running)lanInfo=await call("get_lan_status");
        return result;
      },
      onClose: closeIntegratedWorkspace,
      onStateChange: async () => {
        try {
          const snap = await invoke("get_snapshot");
          if (snap && (!state || snap.version >= state.version)) state = snap;
        } catch { /* ignore */ }
      },
    });
  }
  workspace = "shared";
  render();
}

function showBackupWorkspace() {
  if (!["displays", "shared", "backups"].includes(workspace)) previousWorkspace = workspace;
  if (displaysCleanup) { displaysCleanup(); displaysCleanup = null; displaysHost = null; }
  if (sharedCleanup) { sharedCleanup(); sharedCleanup = null; sharedHost = null; }
  if (!backupsHost) {
    backupsHost = document.createElement("div");
    backupsHost.className = "backup-panel win-integrated-panel";
    backupsCleanup = mountBackupWorkspace(backupsHost, {
      invoke,
      listen,
      notify,
      getUiPreferences: collectDesktopUiPreferences,
      applyRestoredPreferences: applyRestoredDesktopUiPreferences,
      onClose: closeIntegratedWorkspace,
      onStateChange: async (nextSnap) => {
        if (nextSnap && (!state || nextSnap.version >= state.version)) {
          state = nextSnap;
          render();
          return;
        }
        await refreshSnapshot();
      },
    });
  }
  workspace = "backups";
  render();
}

document.addEventListener("dblclick", async (event) => {
  const slideBtn = event.target.closest('[data-action="select-slide"]');
  if (slideBtn) {
    try { await call("project_slide", { id: slideBtn.dataset.id, slideIndex: Number(slideBtn.dataset.index) }); }
    catch { /* The IPC error is already visible. */ }
    return;
  }
  const row = event.target.closest("[data-verse]");
  if (!row || event.ctrlKey || event.shiftKey || event.metaKey) return;
  try {
    await pickVerse(call, row.dataset.verse);
    await actBible(call, "bible-project");
  } catch { /* The IPC error is already visible. */ }
  finally { render(); }
});

document.addEventListener("click", async (event) => {
  const row = event.target.closest("[data-verse]");
  if (row) {
    if (event.detail > 1) return;
    try {
      await pickVerse(call, row.dataset.verse, event);
      paintBibleSelection(esc, currentSlide(state.live)?.label || currentEntry(state.live)?.title, state.live?.entryId);
    } catch { /* The IPC error is already visible. */ }
    return;
  }
  if (layoutEditing && event.target.closest("[data-panel]") && !event.target.closest('[data-action="move-panel"]')) return;
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  const id = button.dataset.id;
  button.closest("details")?.removeAttribute("open");
  try {
    switch (action) {
      case "shared-library": showSharedWorkspace(); break;
      case "display-manager": showDisplayManager(); break;
      case "toggle-sidebar":
        layoutPrefs.sidebarCollapsed = !layoutPrefs.sidebarCollapsed;
        saveLayoutPrefs();
        applyLayoutVars();
        render();
        break;
      case "tab-library": workspace = "library"; render(); break;
      case "tab-service": workspace = "service"; render(); break;
      case "tab-reports": workspace = "reports"; render(); break;
      case "tab-backups": showBackupWorkspace(); break;
      case "tab-bible": workspace = "bible"; render(); await loadBible(call); render(); break;
      case "new-song": await showSongEditor(); break;
      case "import-bible": {
        const result = await call("import_bible_module");
        await loadBible(call, result?.translation); render(); break;
      }
      case "bible-prev": case "bible-next": await navigateVerse(action === "bible-next" ? 1 : -1); break;
      case "bible-search": case "bible-delete": case "bible-history": case "bible-add": case "bible-project": case "bible-read": case "bible-stop":
        try { await actBible(call, action, id); } finally { render(); }
        break;
      case "add-bible-passage": { const moduleId = document.querySelector("#bible-module")?.value; const reference = document.querySelector("#bible-reference")?.value || ""; await call("add_bible_passage", { moduleId, reference }); workspace = "service"; render(); break; }
      case "import-songbook": { if (!confirm("Se añadirán las canciones del JSON a la biblioteca; no se borrará ni reemplazará ninguna. ¿Continuar?")) break; const result = await call("import_songbook_json"); if (result) notify("Importación terminada: " + result.imported + " nuevas; " + result.skipped + " duplicadas omitidas."); break; }
      case "add-demo-song": await call("add_demo_song"); notify("Demo song ready"); break;
      case "edit-song": await showSongEditor(state.songs.find((song) => song.id === id)); break;
      case "delete-song": if (confirm("¿Eliminar esta canción de la biblioteca? Los servicios ya preparados conservarán su copia.")) await call("delete_song", { id }); break;
      case "add-song": await call("add_song_to_service", { id }); workspace = "service"; render(); break;
      case "create-service": if (!state.service.length || confirm("¿Crear un servicio nuevo y vaciar el actual?")) { await call("create_service"); if(lanInfo.running)lanInfo=await call("get_lan_status"); workspace = "service"; } break;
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
      case "add-image": await call("add_image_to_service"); workspace = "service"; render(); break;
      case "add-media": await call("add_media_to_service"); workspace = "service"; render(); break;
      case "retry-media": {
        const next = await call("retry_media", { id });
        const item = next?.service?.find((entry) => entry.id === id);
        notify(item && !item.mediaMissing ? "Medio disponible de nuevo" : "El archivo multimedia sigue sin estar disponible");
        break;
      }
      case "relocate-media": {
        const next = await call("relocate_media", { id, path: null });
        notify(next ? "Medio localizado para el servicio actual (usa Guardar si quieres actualizar un archivo .lumen)" : "Localización cancelada; se conserva el servicio actual");
        break;
      }
      case "omit-media": await call("omit_media", { id }); notify("Medio omitido sin perder el servicio"); break;
      case "set-entry-background": await call("set_service_background", { id }); break;
      case "clear-entry-background": await call("clear_service_background", { id }); break;
      case "set-slide-background": await call("set_slide_background", { id, slideIndex: Number(button.dataset.index) }); break;
      case "clear-slide-background": await call("clear_slide_background", { id, slideIndex: Number(button.dataset.index) }); break;
      case "move-entry": await call("move_service_entry", { id, delta: Number(button.dataset.delta) }); break;
      case "remove-entry": await call("remove_service_entry", { id }); break;
      case "select-entry": await call("select_preview", { id, slideIndex: 0 }); break;
      case "select-slide": if (event.detail <= 1) await call("select_preview", { id, slideIndex: Number(button.dataset.index) }); break;
      case "slide-view-mode":
        serviceSlideMode = button.dataset.mode || "list";
        localStorage.setItem("proyecta-service-slide-mode", serviceSlideMode);
        render();
        break;
      case "toggle-compact-slide": {
        const key = button.dataset.compactKey;
        if (expandedCompactSlides.has(key)) expandedCompactSlides.delete(key);
        else expandedCompactSlides.add(key);
        render();
        break;
      }
      case "edit-slide": showSlideQuickEditor(entryById(id), Number(button.dataset.index)); break;
      case "edit-notes": showNotesEditor(entryById(id)); break;
      case "go-live": await call("go_live"); break;
      case "next-live": await call("step_live", { delta: 1 }); break;
      case "prev-live": await call("step_live", { delta: -1 }); break;
      case "blank": await call("set_blank", { blank: state.blankMode !== "black" }); break;
      case "toggle-projector": projectorOpen = await call("toggle_projector"); render(); break;
      case "open-stage": await openStageWindow(); break;
      case "lan-toggle":
        if (lanInfo.running) { showLanLinks(); break; }
        lanInfo = await call("start_lan");
        render();
        if (lanInfo.running) showLanLinks();
        break;
      case "lan-stop":
        lanInfo = await call("stop_lan");
        closeOperatorModal();
        render();
        notify("Control LAN detenido");
        break;
      case "director-stop":
        lanInfo = await call("set_director_stopped", { stopped: !lanInfo.directorStopped });
        if (overlay.querySelector(".lan-modal")) showLanLinks(); else render();
        break;
      case "save-service": { const path = await call("save_service_as"); if (path) notify(`Servicio guardado: ${path}`); break; }
      case "open-service": { const loaded = await call("open_service_dialog"); if (loaded) { if(lanInfo.running)lanInfo=await call("get_lan_status"); workspace = "service"; } render(); break; }
      case "send-alert": showAlertEditor(); break;
      case "stage-cue": showAlertEditor("stage"); break;
      case "clear-alert": await call("clear_alert"); break;
    }
  } catch { /* The command already reported the error to the operator. */ }
});

window.addEventListener("keydown", async (event) => {
  if (!["operator", "projector"].includes(view) || event.altKey || event.defaultPrevented || event.isComposing) return;
  if (view === "operator" && document.querySelector("dialog:modal")) return;
  if (event.target.closest?.("[data-resize]")) return;
  if (event.target.closest(".rail-splitter") && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
    const currentWidth = Math.min(railWidth, availableRailWidth());
    const nextWidth = {ArrowLeft: currentWidth + 16, ArrowRight: currentWidth - 16, Home: minRailWidth, End: availableRailWidth()}[event.key];
    event.preventDefault();
    updateRailWidth(Math.min(availableRailWidth(), nextWidth));
    localStorage.setItem(railWidthKey, railWidth);
    return;
  }
  if (event.key === "Escape" && !event.ctrlKey && !event.metaKey) {
    if (event.repeat) return;
    event.preventDefault();
    try {
      if (view === "projector") await call("close_output");
      else await call("toggle_projector", {close: true});
    } catch { /* IPC reports errors. */ }
    return;
  }
  if (view === "operator" && workspace === "bible" && !overlay.firstElementChild) {
    if (event.isComposing || event.defaultPrevented) return;
    const editing = event.target.closest('input, textarea, select, [contenteditable], [role="textbox"], [role="slider"], [role="tablist"], [role="listbox"], audio, video');
    const find = event.key === "Enter" && event.target.id === "bible-text";
    if (editing && !find) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault(); document.querySelector("#bible-text")?.focus(); return;
    }
    const project = !find && event.key === "Enter" && (!event.target.closest('button, summary, a') || event.target.closest('[data-verse]') || event.ctrlKey || event.metaKey);
    if (project || find) {
      event.preventDefault();
      document.querySelector(project ? '[data-action="bible-project"]' : '[data-action="bible-search"]')?.click();
      return;
    }
    if (!event.ctrlKey && !event.metaKey && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
      event.preventDefault();
      try { await navigateVerse(event.key === "ArrowRight" ? 1 : -1); } catch { /* IPC reports errors. */ }
      return;
    }
    return;
  }
  if (view === "operator" && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    workspace = "library";
    render();
    document.querySelector("#song-search")?.focus();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.target.closest("audio, video, [data-media-controls]")) return;
  if (view === "operator" && layoutEditing) return;
  if (view === "operator" && event.target.closest('input, textarea, select, [contenteditable], [role="textbox"], [role="slider"], [role="listbox"], [role="tablist"]')) return;
  if (event.key === " " && event.target.closest("button, a[href], summary, [role=button]")) return;
  if (["ArrowRight", "ArrowDown", " ", "PageDown"].includes(event.key)) { event.preventDefault(); await call("step_live", { delta: 1 }); }
  if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) { event.preventDefault(); await call("step_live", { delta: -1 }); }
});

let snapshotRequest = 0;
async function refreshSnapshot({ shouldRender = true } = {}) {
  const request = ++snapshotRequest;
  const frame = view === "operator"
    ? {snapshot: await invoke("get_snapshot")}
    : await invoke("get_output_frame");
  if (request !== snapshotRequest || (state && frame.snapshot.version < state.version)) return;
  if (view === "operator") {
    const nextJson = JSON.stringify(frame.snapshot);
    if (state && nextJson === lastOperatorStateJson) return;
    lastOperatorStateJson = nextJson;
  }
  const previousState = state;
  state = frame.snapshot;
  if (view !== "operator") {
    outputProfile = frame.profile;
    outputBlack = frame.black;
  }
  if (shouldRender) render(previousState);
}

async function refreshDisplayPanelCache({ shouldRender = true } = {}) {
  if (view !== "operator") return;
  try {
    const next = await invoke("display_panel");
    const nextJson = JSON.stringify(next);
    if (nextJson === lastDisplayPanelJson) return;
    lastDisplayPanelJson = nextJson;
    displayPanelCache = next;
    if (shouldRender && state) render();
  } catch { /* display_panel optional in non-desktop browser harnesses */ }
}

async function start() {
  try {
    if (view === "operator") {
      try {
        const diagnostic = await invoke("backup_storage_status");
        if (diagnostic) {
          renderStorageRecoveryScreen({
            root: app,
            diagnostic,
            invoke,
            notify,
            applyRestoredPreferences: applyRestoredDesktopUiPreferences,
            onRecovered: async () => { await start(); },
          });
          return;
        }
      } catch { /* backup_storage_status optional in lightweight browser harnesses */ }
    }
    await listen("engine-state", () => { refreshSnapshot().catch(error => console.error("No se pudo actualizar la vista", error)); });
    if (view === "operator") {
      try { lanInfo = await invoke("get_lan_status"); } catch { /* LAN may be unavailable; desktop mode still works. */ }
      await listen("projector-state", (event) => {
        const nextOpen = Boolean(event.payload);
        if (projectorOpen !== nextOpen) {
          projectorOpen = nextOpen;
          render();
        }
      });
    }
    if (view === "operator" || view === "projector") {
      refreshMedia = mountMediaTransport({app, invoke, listen, operator:view === "operator", reportError:console.error});
    }
    if (view === "operator") {
      await Promise.all([
        refreshSnapshot({ shouldRender: false }),
        refreshDisplayPanelCache({ shouldRender: false }),
      ]);
      render();
    } else {
      await refreshSnapshot();
    }
  } catch (error) {
    console.error("Proyecta startup failed", error);
    const detail = typeof error === "string" ? error : error?.message || String(error);
    app.innerHTML = `<div class="empty"><strong>No se pudo iniciar la aplicación</strong><p>Detalle del error:</p><code>${esc(detail)}</code><p>Envía este detalle para localizar la causa.</p></div>`;
  }
}
start();

function updateSharedStatusbar() {
  const host = app.querySelector("[data-shared-statusbar]");
  if (!host) return;
  const active = sharedSyncSummary?.active;
  if (!active) { host.replaceChildren(); return; }
  const syncing = ["authentication", "download", "apply"].includes(active.phase);
  if (syncing) {
    const label = document.createElement("span");
    const known = Number.isInteger(active.totalSongs) && active.totalSongs > 0 && Number.isInteger(active.downloadedSongs);
    label.textContent = known ? `Descargando cancionero: ${active.downloadedSongs} de ${active.totalSongs}` : (active.connection || "Descargando cancionero…");
    const bar = document.createElement("progress");
    bar.className = "win-statusbar-progress";
    bar.setAttribute("aria-label", "Progreso de descarga del cancionero");
    if (known) {
      bar.max = active.totalSongs;
      bar.value = Math.min(active.downloadedSongs, active.totalSongs);
    }
    host.replaceChildren(label, bar);
    return;
  }
  if (active.needsAuthentication || active.phase === "reauthorize") {
    host.textContent = "Sesión compartida revocada · vuelve a iniciar sesión";
    return;
  }
  if (active.phase === "error") {
    host.textContent = "Error al descargar cancionero · copia local conservada";
    return;
  }
  host.replaceChildren();
}

if (view === 'operator') {
  const sharedSignal = request => invoke('shared_action', {request}).catch(() => {});
  window.addEventListener('online', () => sharedSignal({action:'reconnect'}));
  document.addEventListener('visibilitychange', () => sharedSignal({action:'foreground',active:!document.hidden}));
}
if (view === 'operator') {
  let sharedPollTimer = null;
  const pollSharedStatus = async () => {
    clearTimeout(sharedPollTimer);
    let nextDelay = 30000;
    if (!document.hidden) {
      try {
        const report = await invoke('shared_action', {request:{action:'status'}});
        sharedSyncSummary = report;
        updateSharedStatusbar();
        const control = document.querySelector('[data-action="shared-library"]');
        if (control) control.textContent = report.newPublicationAvailable ? 'Nueva revisión disponible · directo sin cambios' : 'Biblioteca compartida';
        if (["authentication", "download", "apply"].includes(report?.active?.phase)) nextDelay = 1200;
      } catch { /* Local projection never depends on collaboration. */ }
    }
    sharedPollTimer = setTimeout(pollSharedStatus, nextDelay);
  };
  sharedPollTimer = setTimeout(pollSharedStatus, 3000);

  document.addEventListener("pointerdown", (event) => {
    const resizer = event.target.closest("[data-resize]");
    if (!resizer) return;
    event.preventDefault();
    const kind = resizer.dataset.resize;
    const startX = event.clientX;
    const startSidebar = layoutPrefs.sidebarWidth;
    const startRail = layoutPrefs.railWidth;
    const workbench = resizer.closest(".service-workbench");
    const workbenchRect = workbench?.getBoundingClientRect();
    const startRatio = layoutPrefs.serviceSplit;
    resizer.classList.add("is-dragging");
    const move = (e) => {
      const dx = e.clientX - startX;
      if (kind === "sidebar") layoutPrefs.sidebarWidth = Math.min(320, Math.max(150, Math.round(startSidebar + dx)));
      else if (kind === "rail") {
        layoutPrefs.railWidth = Math.min(460, Math.max(240, Math.round(startRail - dx)));
        resizer.setAttribute("aria-valuenow", String(layoutPrefs.railWidth));
      }
      else if (kind === "service" && workbenchRect?.width) {
        layoutPrefs.serviceSplit = Math.min(0.7, Math.max(0.25, startRatio + dx / workbenchRect.width));
      }
      applyLayoutVars();
      fitStageViewports();
    };
    const up = () => {
      resizer.classList.remove("is-dragging");
      saveLayoutPrefs();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });

  document.addEventListener("keydown", (event) => {
    const resizer = event.target.closest?.("[data-resize]");
    if (!resizer || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.key === "ArrowRight" ? 16 : -16;
    const kind = resizer.dataset.resize;
    if (kind === "sidebar") layoutPrefs.sidebarWidth = Math.min(320, Math.max(150, layoutPrefs.sidebarWidth + step));
    else if (kind === "rail") {
      layoutPrefs.railWidth = Math.min(460, Math.max(240, layoutPrefs.railWidth - step));
      resizer.setAttribute("aria-valuenow", String(layoutPrefs.railWidth));
    }
    else if (kind === "service") layoutPrefs.serviceSplit = Math.min(0.7, Math.max(0.25, layoutPrefs.serviceSplit + (event.key === "ArrowRight" ? 0.03 : -0.03)));
    applyLayoutVars();
    saveLayoutPrefs();
    fitStageViewports();
  });
}
