const originalSongs = [
  { title: "Luz en el camino", author: "Elena Ríos", lyrics: "Cuando amanece sobre el valle\ntu voz despierta mi canción\n\nEn cada paso encuentro calma\ntu luz me guía con amor\n\nHoy caminamos juntos\ncon esperanza y gratitud\n\nLa noche queda atrás\ny nace un nuevo día", key: "Re", bpm: 82, notes: "Entrada suave. Repetir el último verso si la congregación lo necesita.", chords: "D              A\nCuando amanece sobre el valle\nBm             G\ntu voz despierta mi canción" },
  { title: "Gracia que sostiene", author: "Mateo Solís", lyrics: "En medio de la tormenta\nhay una voz que da paz\n\nSu gracia nunca se acaba\nnos vuelve a levantar", key: "Sol", bpm: 76, notes: "" },
  { title: "Oración de la mañana", author: "Texto original", lyrics: "Danos hoy serenidad\npara escuchar y comprender\n\nDanos manos generosas\ny un corazón dispuesto a servir", key: "", bpm: null, notes: "" },
];
const makeSlides = lyrics => lyrics.split(/\n\s*\n/).filter(Boolean).map((body, i) => ({ body, label: `Parte ${i + 1}` }));
const song = (title, author, lyrics, key, bpm, notes = "", chords = "") => ({ id: crypto.randomUUID(), type: "song", title, author, slides: makeSlides(lyrics), key, bpm, notes, chords });
let service = [
  song("Luz en el camino", "Elena Ríos · Canción", originalSongs[0].lyrics, "Re", 82, originalSongs[0].notes, originalSongs[0].chords),
  { id: crypto.randomUUID(), type: "text", title: "Bienvenida", author: "Texto · 1 diapositiva", slides: [{ body: "Qué bueno es encontrarnos.\nComencemos con gratitud.", label: "Bienvenida" }], notes: "" },
  song("Gracia que sostiene", "Mateo Solís · Canción", originalSongs[1].lyrics, "Sol", 76),
  { id: crypto.randomUUID(), type: "image", title: "Anuncios de la semana", author: "Imagen · demostración visual", slides: [{ body: "Encuentro comunitario · miércoles 19:00", label: "Anuncios" }], notes: "" },
  { id: crypto.randomUUID(), type: "text", title: "Despedida", author: "Texto · 1 diapositiva", slides: [{ body: "Vayan en paz,\ny compartan esperanza.", label: "Despedida" }], notes: "" },
];
let selectedEntry = 0;
let selectedSlide = 0;
let liveEntry = -1;
let liveSlide = -1;
let projectorOpen = false;
let blackout = false;
let alertData = null;
let themeChoice = "windows";
let uiSettings = { color: "#426b8a", font: "Segoe UI", size: 100 };
let toastTimer;
const $ = selector => document.querySelector(selector);
const esc = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icons = { song: "♫", text: "T", image: "▧", video: "▶", audio: "◖" };
function selected() { return service[selectedEntry] || null; }
function currentSlide() { return selected()?.slides[selectedSlide] || null; }
function render() {
  document.body.className = `theme-${themeChoice}`;
  document.querySelectorAll(".design-option[data-theme]").forEach(option => option.classList.toggle("selected", option.dataset.theme === themeChoice));
  document.documentElement.style.setProperty("--accent", uiSettings.color);
  document.documentElement.style.setProperty("--accent-dark", uiSettings.color);
  document.documentElement.style.setProperty("--ui-font", `"${uiSettings.font}", "Segoe UI", sans-serif`);
  document.documentElement.style.setProperty("--projection-size", `${uiSettings.size}%`);
  const list = $("#serviceList");
  list.innerHTML = service.length ? service.map((entry, index) => `<button class="service-item ${index === selectedEntry ? "selected" : ""}" data-entry="${index}" role="option" aria-selected="${index === selectedEntry}" draggable="true"><span class="order-index">${String(index + 1).padStart(2, "0")}</span><span class="item-type-icon" aria-hidden="true">${icons[entry.type] || "•"}</span><span class="item-copy"><strong>${esc(entry.title)}</strong><small>${esc(entry.author)} · ${entry.slides.length} ${entry.slides.length === 1 ? "diapositiva" : "diapositivas"}</small></span>${liveEntry === index ? '<span class="item-live">LIVE</span>' : ""}<span class="item-actions"><span class="item-action" data-move="up" data-index="${index}" title="Mover arriba" aria-label="Mover arriba">↑</span><span class="item-action" data-move="down" data-index="${index}" title="Mover abajo" aria-label="Mover abajo">↓</span><span class="item-action" data-remove="${index}" title="Quitar" aria-label="Quitar elemento">×</span></span></button>`).join("") : `<div class="empty-state">El servicio está vacío.<br>Añade una canción o un texto para comenzar.</div>`;
  $("#serviceCount").textContent = service.length;
  const entry = selected();
  const slides = entry?.slides || [];
  $("#slidesTitle").innerHTML = `Diapositivas <span class="count-badge">${slides.length}</span>`;
  $("#slideKicker").textContent = entry ? `ELEMENTO ${selectedEntry + 1} DE ${service.length} · ${entry.type === "song" ? "CANCIÓN" : entry.type === "image" ? "IMAGEN" : "TEXTO"}` : "SIN ELEMENTO SELECCIONADO";
  $("#slidesGrid").innerHTML = slides.length ? slides.map((slide, i) => `<button class="slide-tile ${i === selectedSlide ? "selected" : ""} ${liveEntry === selectedEntry && liveSlide === i ? "live-tile" : ""}" data-slide="${i}" role="option" aria-selected="${i === selectedSlide}" draggable="true"><span class="slide-top"><span>${String(i + 1).padStart(2, "0")} · ${esc(slide.label || "Diapositiva")}</span><span class="slide-more">···</span></span><span class="slide-copy">${esc(slide.body)}</span><span class="slide-footer">${i + 1} de ${slides.length}</span></button>`).join("") : `<div class="empty-state">Este elemento no tiene diapositivas todavía.<br>Añade contenido para continuar.</div>`;
  $("#previewTitle").textContent = entry ? entry.title : "Servicio vacío";
  $("#previewSurface").textContent = currentSlide()?.body || "Sin selección";
  $("#previewPosition").textContent = currentSlide() ? `Diapositiva ${selectedSlide + 1} de ${slides.length}` : "—";
  const live = liveEntry >= 0 ? service[liveEntry] : null;
  const liveContent = live?.slides[liveSlide];
  $("#liveTitle").textContent = live ? live.title : "Todavía no hay contenido";
  $("#livePosition").textContent = liveContent ? `Diapositiva ${liveSlide + 1} de ${live.slides.length}` : "Sin diapositiva en directo";
  const surface = $("#liveSurface");
  surface.className = `projector-surface ${liveContent && !blackout ? "has-content" : ""} ${blackout ? "blackout" : ""}`;
  surface.textContent = blackout ? "Pantalla negra activa" : liveContent?.body || "";
  if (!liveContent && !blackout) surface.innerHTML = '<div class="surface-empty"><span class="screen-symbol">▭</span><span>La salida está en espera</span><small>Selecciona una diapositiva y pulsa Proyectar</small></div>';
  $("#stageNow").textContent = liveContent ? `${live.title} · ${liveContent.body.replace(/\n/g, " / ")}` : "Esperando proyección";
  const nextSlide = live && liveSlide + 1 < live.slides.length ? live.slides[liveSlide + 1].body : liveEntry >= 0 && service[liveEntry + 1] ? `${service[liveEntry + 1].title} · ${service[liveEntry + 1].slides[0]?.body || ""}` : "Fin del servicio";
  $("#stageNext").textContent = nextSlide;
  $("#projectorState").classList.toggle("open", projectorOpen);
  $("#projectorState span").textContent = projectorOpen ? "Proyección abierta" : "Proyección cerrada";
  $("#projectorToggle").textContent = projectorOpen ? "Cerrar proyección" : "Abrir proyección";
  $(".expand-button").setAttribute("aria-label", projectorOpen ? "Cerrar proyección" : "Abrir proyección");
  $(".expand-button").title = projectorOpen ? "Cerrar proyección" : "Abrir proyección";
  $("#blackoutLabel").textContent = blackout ? "Restaurar pantalla" : "Pantalla negra";
  $(".blackout-button").classList.toggle("is-black", blackout);
  $("#alertStrip").hidden = !alertData;
  if (alertData) { $("#alertText").textContent = alertData.text; $("#alertDestination").textContent = alertData.destination === "Escenario" ? "Aviso privado · solo escenario" : alertData.destination === "Ambos" ? "En proyección y escenario" : "Se mostrará en directo"; }
  $("[data-action='go-live']").disabled = !currentSlide();
  $("#runtimeLabel").textContent = `Duración estimada · ${Math.max(1, service.length * 4 + 4)} min`;
}
function toast(message) { const node = $("#toast"); node.textContent = message; node.classList.add("visible"); clearTimeout(toastTimer); toastTimer = setTimeout(() => node.classList.remove("visible"), 2100); }
function openDialog(title, description, content, buttons = "", wide = false) {
  $("#overlay").innerHTML = `<section class="dialog ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-labelledby="dialogTitle"><header class="dialog-header"><div><h2 id="dialogTitle">${title}</h2><p>${description}</p></div><button class="dialog-close" data-close aria-label="Cerrar">×</button></header><div class="dialog-content">${content}</div>${buttons ? `<footer class="dialog-footer">${buttons}</footer>` : ""}</section>`;
  $("#overlay").hidden = false;
  $("#overlay").querySelector(".dialog-close").focus();
}
function closeDialog() { $("#overlay").hidden = true; $("#overlay").innerHTML = ""; }
const cancelButton = '<button class="button" data-close>Cancelar</button>';
function libraryDialog() {
  const results = originalSongs.map((s, i) => `<button class="library-song" data-library-song="${i}"><span class="song-cover">♫</span><span><strong>${esc(s.title)}</strong><small>${esc(s.author)} · ${s.key ? `Tonalidad ${esc(s.key)} · ` : ""}${s.lyrics.split(/\n\s*\n/).length} diapositivas</small></span><span class="song-add">Añadir ＋</span></button>`).join("");
  openDialog("Biblioteca de canciones", "Busca por título, autor o una frase de la letra. Biblioteca local; funciona sin Internet.", `<label class="field-label" for="songSearch">Buscar canciones</label><div class="search-field"><span>⌕</span><input class="field" id="songSearch" placeholder="Prueba «luz», «Elena» o una frase…" autocomplete="off" /></div><div class="library-results" id="libraryResults">${results}</div>`, '<button class="button" data-close>Listo</button>', true);
  $("#songSearch").addEventListener("input", e => { const q = e.target.value.toLocaleLowerCase("es"); [...$("#libraryResults").querySelectorAll(".library-song")].forEach((row, i) => row.hidden = !`${originalSongs[i].title} ${originalSongs[i].author} ${originalSongs[i].lyrics}`.toLocaleLowerCase("es").includes(q)); });
}
function stageDialog() {
  const e = liveEntry >= 0 ? service[liveEntry] : null; const s = e?.slides[liveSlide];
  const next = e && liveSlide + 1 < e.slides.length ? e.slides[liveSlide + 1].body : liveEntry >= 0 ? service[liveEntry + 1]?.slides[0]?.body : "";
  openDialog("Vista de escenario", "Información privada para quien opera. Las notas y acordes no aparecen en la salida pública.", `<div class="stage-dialog-grid"><div class="stage-box"><h3>AHORA · ${esc(e?.title || "En espera")}</h3><p>${esc(s?.body || "No hay contenido en directo")}</p></div><div class="stage-box next"><h3>SIGUIENTE</h3><p>${esc(next || "Fin del servicio")}</p></div><div class="stage-box"><h3>ACORDES · ${esc(e?.key || "Sin tonalidad")}${e?.bpm ? ` · ${e.bpm} BPM` : ""}</h3><p class="chord-content">${esc(e?.chords || "Aún no hay acordes anotados")}</p></div><div class="stage-box private"><h3>NOTAS PRIVADAS</h3><p>${esc(e?.notes || "Sin notas privadas para este elemento")}</p></div></div>`, '<button class="button" data-close>Cerrar vista</button>', true);
}
function qrMarkup() { let seed = 23; const matrix = Array.from({ length: 21 }, (_, y) => Array.from({ length: 21 }, (_, x) => { seed = (seed * 9301 + 49297) % 233280; const finder = (ox, oy) => x >= ox && x < ox + 7 && y >= oy && y < oy + 7 && (x === ox || x === ox + 6 || y === oy || y === oy + 6 || (x >= ox + 2 && x <= ox + 4 && y >= oy + 2 && y <= oy + 4)); return finder(0, 0) || finder(14, 0) || finder(0, 14) || (seed % 3 === 0); })); return `<div class="lan-qr-demo" role="img" aria-label="Código QR de demostración; no conecta con una red">${matrix.flat().map(dark => `<span class="qr-pixel ${dark ? "dark" : ""}"></span>`).join("")}</div>`; }
function lanDialog() {
  openDialog("Acceso desde la red local", "Una ventana rápida para abrir el control o recuperar el QR. En la app real, el servicio se inicia dentro de Proyecta y no necesita Internet.", `<div class="lan-modal-top">${qrMarkup()}<div><strong>QR de demostración</strong>Este código es solo visual y no abre un servicio real. El acceso LAN real se servirá desde el equipo anfitrión.</div></div><div class="lan-detail"><div class="lan-detail-row"><span>Control remoto</span><strong>Disponible en la misma Wi-Fi</strong></div><div class="lan-detail-row"><span>Vista de escenario</span><strong>Acceso privado del operador</strong></div><div class="lan-detail-row"><span>Dirección de ejemplo</span><span class="lan-link">http://192.168.1.24:8080</span></div><div class="lan-detail-row"><span>Estado</span><strong><span class="status-dot" style="display:inline-block;vertical-align:middle;margin-right:5px"></span>Demostración local</strong></div></div>`, '<button class="button" data-close>Cerrar</button><button class="button primary" data-action="lan-copy">Copiar dirección</button>');
}
function settingsDialog() {
  const body = `<div class="settings-grid"><div><label class="field-label" for="themeColor">Color de interfaz</label><div class="color-control"><input id="themeColor" type="color" value="${uiSettings.color}"/><input class="field" id="themeHex" value="${uiSettings.color}" aria-label="Código hexadecimal del color"/></div></div><div><label class="field-label" for="themeFont">Tipografía</label><select class="field" id="themeFont"><option ${uiSettings.font === "Segoe UI" ? "selected" : ""}>Segoe UI</option><option ${uiSettings.font === "Arial" ? "selected" : ""}>Arial</option><option ${uiSettings.font === "Verdana" ? "selected" : ""}>Verdana</option><option ${uiSettings.font === "Georgia" ? "selected" : ""}>Georgia</option></select></div><div><label class="field-label" for="themeSize">Tamaño de texto</label><div class="size-control"><input id="themeSize" type="range" min="90" max="125" value="${uiSettings.size}"/><output id="themeSizeValue">${uiSettings.size}%</output></div></div><div><span class="field-label">Vista</span><div class="radio-row"><button class="radio-chip ${themeChoice === "windows" ? "active" : ""}" data-theme="windows">Clara</button><button class="radio-chip ${themeChoice === "console" ? "active" : ""}" data-theme="console">Consola</button></div></div></div>`;
  openDialog("Apariencia de la interfaz", "Personaliza la consola del operador. El tema de proyección se configura por separado en la aplicación real.", body, '<button class="button" data-close>Cancelar</button><button class="button primary" data-action="save-settings">Aplicar cambios</button>');
  $("#themeColor").addEventListener("input", e => $("#themeHex").value = e.target.value);
  $("#themeHex").addEventListener("input", e => { if (/^#[\da-f]{6}$/i.test(e.target.value)) $("#themeColor").value = e.target.value; });
  $("#themeSize").addEventListener("input", e => $("#themeSizeValue").textContent = `${e.target.value}%`);
}
function addDialog() {
  openDialog("Añadir al servicio", "Elige un tipo de contenido. Los cambios de este prototipo viven solo en esta sesión.", `<div class="modal-grid"><button class="add-type" data-add-type="song"><span>♫</span><span><strong>Canción de biblioteca</strong><small>Elige una canción local</small></span></button><button class="add-type" data-add-type="text"><span>T</span><span><strong>Diapositiva de texto</strong><small>Escribe un título y un mensaje</small></span></button><button class="add-type" data-add-type="image"><span>▧</span><span><strong>Imagen</strong><small>Elemento visual de ejemplo</small></span></button><button class="add-type" data-add-type="video"><span>▶</span><span><strong>Audio o vídeo</strong><small>Marcador de medio local</small></span></button></div>`, '<button class="button" data-close>Cancelar</button>');
}
function textEditor() {
  openDialog("Nueva diapositiva de texto", "Una idea breve y legible en la pantalla. El prototipo no guarda en disco.", `<label class="field-label" for="newTitle">Título del elemento</label><input class="field" id="newTitle" value="Palabras de bienvenida" maxlength="80"/><label class="field-label" for="newBody">Texto de la diapositiva</label><textarea class="field" id="newBody" maxlength="500" placeholder="Escribe aquí el texto que se mostrará…">Nos alegra compartir este momento contigo.</textarea>`, `${cancelButton}<button class="button primary" data-action="confirm-text">Añadir al servicio</button>`);
  $("#newTitle").focus();
}
function editSlideDialog() {
  if (!currentSlide()) return toast("Selecciona una diapositiva primero");
  openDialog("Editar diapositiva", "El texto se actualiza en este servicio de demostración.", `<label class="field-label" for="editBody">Contenido</label><textarea class="field" id="editBody" maxlength="500">${esc(currentSlide().body)}</textarea>`, `${cancelButton}<button class="button primary" data-action="save-slide">Guardar cambios</button>`);
}
function requestAlert() {
  openDialog("Nuevo aviso", "Elige quién debe verlo. Los avisos de escenario son privados y no aparecen en la pantalla pública.", `<label class="field-label" for="alertMessage">Mensaje</label><input class="field" id="alertMessage" maxlength="90" placeholder="Ej.: En cinco minutos comenzamos"/><label class="field-label" for="alertTarget">Destino del aviso</label><select class="field" id="alertTarget"><option>Proyección</option><option>Escenario</option><option>Ambos</option></select>`, `${cancelButton}<button class="button primary" data-action="create-alert">Mostrar aviso</button>`);
}
function moveEntry(index, direction) { const target = index + direction; if (target < 0 || target >= service.length) return; [service[index], service[target]] = [service[target], service[index]]; if (selectedEntry === index) selectedEntry = target; else if (selectedEntry === target) selectedEntry = index; if (liveEntry === index) liveEntry = target; else if (liveEntry === target) liveEntry = index; render(); }
function addText(title, body) { service.push({ id: crypto.randomUUID(), type: "text", title, author: "Texto · 1 diapositiva", slides: [{ body, label: "Texto" }], notes: "" }); selectedEntry = service.length - 1; selectedSlide = 0; render(); }
function clickAction(action, target) {
  switch (action) {
    case "go-live": if (currentSlide()) { liveEntry = selectedEntry; liveSlide = selectedSlide; blackout = false; render(); toast("Diapositiva enviada al directo"); } break;
    case "prev-live": if (liveEntry >= 0) { if (liveSlide > 0) liveSlide--; else if (liveEntry > 0) { liveEntry--; liveSlide = Math.max(0, service[liveEntry].slides.length - 1); } render(); } break;
    case "next-live": if (liveEntry >= 0) { if (liveSlide < service[liveEntry].slides.length - 1) liveSlide++; else if (liveEntry < service.length - 1) { liveEntry++; liveSlide = 0; } render(); } break;
    case "blank": blackout = !blackout; render(); toast(blackout ? "Salida en negro; posición conservada" : "Proyección restaurada"); break;
    case "toggle-projector": projectorOpen = !projectorOpen; render(); toast(projectorOpen ? "Ventana de proyección abierta · demostración" : "Ventana de proyección cerrada"); break;
    case "move-up": moveEntry(selectedEntry, -1); break;
    case "move-down": moveEntry(selectedEntry, 1); break;
    case "duplicate-item": if (selected()) { const copy = structuredClone(selected()); copy.id = crypto.randomUUID(); copy.title += " · copia"; service.splice(selectedEntry + 1, 0, copy); selectedEntry++; render(); toast("Elemento repetido en el servicio"); } break;
    case "add-item": addDialog(); break;
    case "open-settings": settingsDialog(); break;
    case "send-alert": requestAlert(); break;
    case "save-service": toast("Servicio guardado en esta demostración"); break;
    case "open-service": toast("Este servicio de ejemplo ya está abierto"); break;
    case "rename-service": toast("Nombre del servicio · Reunión del domingo"); break;
    case "service-menu": openDialog("Opciones del servicio", "Acciones de preparación para la reunión.", `<div class="modal-grid"><button class="add-type" data-action="save-service"><span>▣</span><span><strong>Guardar servicio</strong><small>Conservar cambios localmente</small></span></button><button class="add-type" data-action="rename-service"><span>✎</span><span><strong>Editar datos</strong><small>Nombre, fecha y hora</small></span></button></div>`, '<button class="button" data-close>Cerrar</button>'); break;
    case "slide-menu": openDialog("Diapositiva", "Acciones para la diapositiva seleccionada.", `<div class="modal-grid"><button class="add-type" data-action="edit-slide"><span>✎</span><span><strong>Editar texto</strong><small>Modificar esta diapositiva</small></span></button><button class="add-type" data-action="duplicate-slide"><span>▣</span><span><strong>Duplicar diapositiva</strong><small>Crear una copia dentro del elemento</small></span></button></div>`, '<button class="button" data-close>Cerrar</button>'); break;
    case "duplicate-slide": if (currentSlide()) { service[selectedEntry].slides.splice(selectedSlide + 1, 0, { ...currentSlide(), label: "Copia" }); selectedSlide++; render(); closeDialog(); toast("Diapositiva duplicada"); } break;
    case "edit-slide": closeDialog(); editSlideDialog(); break;
    case "save-slide": service[selectedEntry].slides[selectedSlide].body = $("#editBody").value.trim(); render(); closeDialog(); toast("Diapositiva actualizada"); break;
    case "add-slide": openDialog("Añadir diapositiva", "Añade una estrofa o bloque de texto a este elemento.", '<label class="field-label" for="slideBody">Texto</label><textarea class="field" id="slideBody" maxlength="500" placeholder="Escribe el contenido…"></textarea>', `${cancelButton}<button class="button primary" data-action="confirm-slide">Añadir diapositiva</button>`); break;
    case "confirm-slide": { const body = $("#slideBody").value.trim(); if (!body) return toast("Escribe algo para la diapositiva"); service[selectedEntry].slides.push({ body, label: "Nueva parte" }); selectedSlide = service[selectedEntry].slides.length - 1; render(); closeDialog(); toast("Diapositiva añadida"); break; }
    case "confirm-text": { const title = $("#newTitle").value.trim(), body = $("#newBody").value.trim(); if (!title || !body) return toast("Completa el título y el texto"); addText(title, body); closeDialog(); toast("Texto añadido al servicio"); break; }
    case "create-alert": { const text = $("#alertMessage").value.trim(); if (!text) return toast("Escribe el mensaje del aviso"); alertData = { text, destination: $("#alertTarget").value }; render(); closeDialog(); toast("Aviso enviado · " + alertData.destination.toLocaleLowerCase("es")); break; }
    case "clear-alert": alertData = null; render(); toast("Aviso cerrado"); break;
    case "save-settings": uiSettings.color = $("#themeHex").value; uiSettings.font = $("#themeFont").value; uiSettings.size = Number($("#themeSize").value); render(); closeDialog(); toast("Apariencia actualizada"); break;
    case "lan-copy": navigator.clipboard?.writeText("http://192.168.1.24:8080").catch(() => {}); closeDialog(); toast("Dirección de ejemplo copiada"); break;
    default: break;
  }
}
document.addEventListener("click", event => {
  const theme = event.target.closest("[data-theme]"); if (theme) { themeChoice = theme.dataset.theme; render(); if (!$("#overlay").hidden) { const active = $("#overlay").querySelectorAll("[data-theme]"); active.forEach(button => button.classList.toggle("active", button.dataset.theme === themeChoice)); } return; }
  const modal = event.target.closest("[data-modal]"); if (modal) { const name = modal.dataset.modal; if (name === "library") libraryDialog(); else if (name === "stage") stageDialog(); else if (name === "lan") lanDialog(); else if (name === "bible") openDialog("Biblia", "Módulo secundario. La aplicación permite importar módulos JSON locales; la validación y el soporte de formatos adicionales continúan pendientes.", '<div class="empty-state">La Biblia no ocupa un lugar principal en este prototipo.<br>En Proyecta, la importación JSON de un capítulo ya está implementada.</div>', '<button class="button" data-close>Cerrar</button>'); else if (name === "reports") openDialog("Informes", "Consulta local de uso de canciones.", '<div class="empty-state">El historial básico de canciones enviadas al directo ya existe en Proyecta.<br>Los filtros y la exportación de informes aún están pendientes.</div>', '<button class="button" data-close>Cerrar</button>'); return; }
  if (event.target.closest("[data-close]")) { closeDialog(); return; }
  const librarySong = event.target.closest("[data-library-song]"); if (librarySong) { const s = originalSongs[Number(librarySong.dataset.librarySong)]; service.push(song(s.title, `${s.author} · Canción`, s.lyrics, s.key, s.bpm, s.notes, s.chords)); selectedEntry = service.length - 1; selectedSlide = 0; closeDialog(); render(); toast("Canción añadida al servicio"); return; }
  const addType = event.target.closest("[data-add-type]"); if (addType) { const type = addType.dataset.addType; if (type === "song") { closeDialog(); libraryDialog(); } else if (type === "text") textEditor(); else { const title = type === "image" ? "Imagen de bienvenida" : "Medio local · demostración"; service.push({ id: crypto.randomUUID(), type, title, author: type === "image" ? "Imagen · vista de ejemplo" : "Vídeo · archivo local (sin reproducir)", slides: [{ body: type === "image" ? "Fondo visual de la reunión" : "Vista previa del medio local", label: type === "image" ? "Imagen" : "Medio" }], notes: "" }); selectedEntry = service.length - 1; selectedSlide = 0; closeDialog(); render(); toast("Elemento de demostración añadido"); } return; }
  const remove = event.target.closest("[data-remove]"); if (remove) { const index = Number(remove.dataset.remove); service.splice(index, 1); if (liveEntry === index) { liveEntry = -1; liveSlide = -1; } else if (liveEntry > index) liveEntry--; selectedEntry = Math.min(Math.max(0, index - (index < selectedEntry ? 0 : 1)), Math.max(0, service.length - 1)); selectedSlide = 0; render(); toast("Elemento quitado del servicio"); return; }
  const move = event.target.closest("[data-move]"); if (move) { event.stopPropagation(); moveEntry(Number(move.dataset.index), move.dataset.move === "up" ? -1 : 1); return; }
  const entry = event.target.closest(".service-item"); if (entry) { selectedEntry = Number(entry.dataset.entry); selectedSlide = 0; render(); return; }
  const slide = event.target.closest("[data-slide]"); if (slide) { selectedSlide = Number(slide.dataset.slide); render(); return; }
  const action = event.target.closest("[data-action]"); if (action) { const actionName = action.dataset.action; clickAction(actionName, action); return; }
  if (event.target === $("#overlay")) closeDialog();
});
$(".nav-item[data-nav='service']").addEventListener("click", () => toast("Ya estás en Servicio"));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("#overlay").hidden) { closeDialog(); return; }
  if (!$("#overlay").hidden) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); libraryDialog(); return; }
  if (event.key === "ArrowDown") { event.preventDefault(); if (service.length) { if (event.altKey) moveEntry(selectedEntry, 1); else { selectedEntry = Math.min(selectedEntry + 1, service.length - 1); selectedSlide = 0; render(); } } }
  else if (event.key === "ArrowUp") { event.preventDefault(); if (service.length) { if (event.altKey) moveEntry(selectedEntry, -1); else { selectedEntry = Math.max(0, selectedEntry - 1); selectedSlide = 0; render(); } } }
  else if (event.key === "ArrowRight" || event.code === "Space") { event.preventDefault(); clickAction("next-live"); }
  else if (event.key === "ArrowLeft") { event.preventDefault(); clickAction("prev-live"); }
  else if (event.key === "Enter") { event.preventDefault(); clickAction("go-live"); }
  else if (event.key.toLowerCase() === "b") clickAction("blank");
});
let draggedEntry = null;
document.addEventListener("dragstart", event => { const item = event.target.closest(".service-item"); if (item) draggedEntry = Number(item.dataset.entry); else { const tile = event.target.closest(".slide-tile"); if (tile) event.dataTransfer.setData("text/slide", tile.dataset.slide); } });
document.addEventListener("dragover", event => { if (event.target.closest(".service-item") || event.target.closest(".slide-tile")) event.preventDefault(); });
document.addEventListener("drop", event => { const item = event.target.closest(".service-item"); if (item && draggedEntry !== null) { event.preventDefault(); const to = Number(item.dataset.entry); const [moved] = service.splice(draggedEntry, 1); service.splice(to, 0, moved); selectedEntry = to; draggedEntry = null; render(); return; } const tile = event.target.closest(".slide-tile"); if (tile && event.dataTransfer.getData("text/slide")) { event.preventDefault(); const from = Number(event.dataTransfer.getData("text/slide")), to = Number(tile.dataset.slide); const slides = service[selectedEntry].slides; const [moved] = slides.splice(from, 1); slides.splice(to, 0, moved); selectedSlide = to; render(); } });
render();
