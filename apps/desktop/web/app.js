const tauri = window.__TAURI__;
const invoke = tauri?.core?.invoke;
const listen = tauri?.event?.listen;
const windowLabel = tauri?.window?.getCurrentWindow?.().label;
const view = ["projector", "stage"].includes(windowLabel) ? windowLabel : (document.body.dataset.view || "operator");
let state = null;
let workspace = "library";
let search = "";
let toastTimer = null;
let lanInfo = { running: false, port: null, controlUrls: [], stageUrls: [] };

const app = document.querySelector("#app");
const overlay = document.createElement("div");
overlay.id = "overlay";
document.body.append(overlay);

const esc = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

function entryById(id) { return state?.service?.find((entry) => entry.id === id); }
function currentEntry(cursor) { return cursor ? entryById(cursor.entryId) : null; }
function currentSlide(cursor) { return currentEntry(cursor)?.slides?.[cursor.slideIndex] || null; }
function publicAlert() { return state?.alert && ["projector", "both"].includes(state.alert.destination) ? state.alert : null; }
function privateAlert() { return state?.alert && ["stage", "both"].includes(state.alert.destination) ? state.alert : null; }

function notify(message) {
  let node = document.querySelector(".toast");
  if (!node) { node = document.createElement("div"); node.className = "toast"; document.body.append(node); }
  node.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.remove(), 2800);
}

function showLanLinks() {
  const control = lanInfo.controlUrls.map((url) => `<label class="lan-link"><span>Control remoto</span><input readonly value="${esc(url)}" /><button class="small-btn" data-copy-url="${esc(url)}">Copiar</button></label>`).join("");
  const stage = lanInfo.stageUrls.map((url) => `<label class="lan-link"><span>Vista de escenario</span><input readonly value="${esc(url)}" /><button class="small-btn" data-copy-url="${esc(url)}">Copiar</button></label>`).join("");
  const noAddress = !control && !stage ? `<p>No detecté una dirección IPv4 privada. Comprueba que el PC esté conectado a la red local y vuelve a iniciar el servidor.</p>` : "";
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal"><h2>Control local de Proyecta</h2><p>Conecta el móvil o la tablet a la misma red Wi-Fi. No hace falta Internet. Comparte cada enlace solo con quien deba tener ese acceso.</p><p>Si Windows pregunta por el Firewall, permite la conexión en redes privadas.</p>${control || ""}${stage || ""}${noAddress}<div class="modal-footer"><button class="btn" data-modal-cancel>Cerrar</button><button class="btn danger" data-action="lan-stop">Detener servidor</button></div></section></div>`;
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
    if (result && typeof result === "object" && "songs" in result) {
      state = result;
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
  app.innerHTML = `<main class="projector-view ${blank ? "blackout" : ""}">
    ${!blank && slide ? `<div class="projector-content">${esc(slide.body)}</div>` : ""}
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
        <h2>En vivo · ${entry ? esc(entry.title) : "Sin elemento"}</h2>
        <div class="stage-current-text">${slide ? esc(slide.body) : "Esperando la proyección"}</div>
      </section>
      <section class="stage-panel"><h2>Acordes</h2><div class="stage-chords">${entry?.chords ? esc(entry.chords) : "Aún no hay acordes en esta canción"}</div></section>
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
  const filtered = state.songs.filter((song) => !q || [song.title, song.author, ...song.slides.map((s) => s.body)].join(" ").toLocaleLowerCase("es").includes(q));

  app.innerHTML = `<div class="shell">
    <header class="topbar">
      <div class="brand"><div class="brand-mark">P</div><div class="brand-name">Proyecta<span class="brand-caption">PRESENTACIONES</span></div></div>
      <nav class="top-nav">
        <button data-action="tab-library" class="${workspace === "library" ? "active" : ""}">Biblioteca</button>
        <button data-action="tab-service" class="${workspace === "service" ? "active" : ""}">Servicio <span class="service-kind">${state.service.length}</span></button>
      </nav>
      <div class="top-actions">
        <span class="pill">Sin Internet · local</span>
        <button class="btn" data-action="open-stage">Escenario</button>
        <button class="btn" data-action="lan-toggle">${lanInfo.running ? "Control LAN activo" : "Control LAN"}</button>
        <button class="btn" data-action="close-projector">Cerrar proyección</button><button class="btn" data-action="open-projector">Proyección</button>
        <button class="btn" data-action="open-service">Abrir</button>
        <button class="btn primary" data-action="save-service">Guardar servicio</button>
      </div>
    </header>
    <div class="workspace">
      <main class="main-area">${workspace === "library" ? renderLibrary(filtered) : renderService()}</main>
      <aside class="right-rail">
        <div class="live-head"><span class="eyebrow">VISTA EN VIVO</span><button class="small-btn" data-action="blank">${state.blankMode === "black" ? "Restaurar" : "Pantalla negra"}</button></div>
        <div class="live-canvas ${state.blankMode === "black" ? "blackout" : ""}">${state.blankMode === "black" ? "" : (liveSlide ? esc(liveSlide.body) : "Sin diapositiva en vivo")}</div>
        <div class="live-title">${liveEntry ? esc(liveEntry.title) : "La proyección está en espera"}</div>
        <div class="live-controls">
          <button class="btn" data-action="prev-live">← Anterior</button>
          <button class="btn" data-action="next-live">Siguiente →</button>
          <button class="btn primary" data-action="go-live">Enviar vista previa a proyección</button>
        </div>
        <div class="service-detail">
          <h3>Vista previa</h3>
          <div class="live-canvas">${previewSlide ? esc(previewSlide.body) : "Selecciona una diapositiva"}</div>
          <div class="live-title">${previewEntry ? esc(previewEntry.title) : ""}</div>
          ${previewEntry ? `<button class="small-btn" data-action="stage-cue">Enviar indicación privada al escenario</button>` : ""}
        </div>
        <div class="service-detail"><h3>Avisos</h3><button class="btn" data-action="send-alert">＋ Nuevo aviso</button>${state.alert ? `<button class="small-btn" data-action="clear-alert">Quitar aviso activo</button>` : ""}</div>
      </aside>
    </div>
    <footer class="statusbar"><span><i class="status-dot"></i>Guardado local en este PC · Sin conexión a Internet</span><span>${state.songs.length} canciones · ${state.service.length} elementos</span></footer>
  </div>`;
}

function renderLibrary(songs) {
  const list = songs.length ? songs.map((song) => `<article class="song-card">
    <div class="song-meta"><div class="song-title">${esc(song.title)}</div><div class="song-author">${esc(song.author || "Sin autor")} · ${song.slides.length} diapositivas</div><div class="song-snippet">${esc(song.slides[0]?.body || "Sin letra")}</div></div>
    <div class="card-actions"><button class="small-btn" data-action="edit-song" data-id="${song.id}">Editar</button><button class="small-btn primary" data-action="add-song" data-id="${song.id}">＋ Servicio</button><button class="small-btn" data-action="delete-song" data-id="${song.id}">Eliminar</button></div>
  </article>`).join("") : `<div class="empty"><strong>${state.songs.length ? "No hay resultados" : "Tu biblioteca está vacía"}</strong>${state.songs.length ? "Prueba otra búsqueda." : "Crea una canción para empezar a preparar el servicio."}</div>`;
  return `<div class="heading-row"><div><h1>Biblioteca</h1><div class="subheading">Crea canciones y busca por título, autor o letra.</div></div><button class="btn" data-action="add-demo-song">Cargar demo</button><button class="btn primary" data-action="new-song">＋ Nueva canción</button></div>
    <div class="search-row"><input id="song-search" class="field" placeholder="Buscar canciones…" value="${esc(search)}" /></div><section class="song-list">${list}</section>`;
}

function renderService() {
  const entries = state.service.map((entry, index) => {
    const selected = state.preview?.entryId === entry.id;
    const live = state.live?.entryId === entry.id;
    return `<article class="service-card ${selected ? "selected" : ""} ${live ? "live" : ""}" data-action="select-entry" data-id="${entry.id}">
      <span class="service-number">${String(index + 1).padStart(2, "0")}</span><span class="service-title">${esc(entry.title)}</span><span class="service-kind">${entry.kind === "custom-text" ? "Texto" : "Canción"}</span>
      <button class="small-btn" data-action="move-entry" data-id="${entry.id}" data-delta="-1" title="Subir">↑</button><button class="small-btn" data-action="move-entry" data-id="${entry.id}" data-delta="1" title="Bajar">↓</button><button class="small-btn" data-action="edit-notes" data-id="${entry.id}" title="Notas privadas">✎</button><button class="small-btn" data-action="remove-entry" data-id="${entry.id}" title="Quitar">×</button>
    </article>`;
  }).join("");
  const selected = currentEntry(state.preview);
  const slideStrip = selected ? `<div class="service-detail"><h3>Diapositivas · ${esc(selected.title)}</h3><div class="slide-strip">${selected.slides.map((slide, i) => `<button class="slide-chip ${state.preview?.slideIndex === i ? "active" : ""}" data-action="select-slide" data-id="${selected.id}" data-index="${i}">${i + 1}. ${esc(slide.body.slice(0, 100))}</button>`).join("")}</div></div>` : "";
  return `<div class="heading-row"><div><h1>Servicio</h1><div class="subheading">Ordena los elementos y prepara el próximo pase.</div></div><button class="btn" data-action="create-service">Nuevo servicio</button></div>
    <div class="service-toolbar"><button class="btn" data-action="new-custom">＋ Diapositiva de texto</button><button class="btn" data-action="tab-library">＋ Añadir canción</button></div>
    ${state.service.length ? `<section class="service-list">${entries}</section>` : `<div class="empty"><strong>El servicio está vacío</strong>Añade canciones desde la biblioteca o crea una diapositiva de texto.</div>`}
    ${slideStrip}`;
}

function showSongEditor(song = null) {
  const lyrics = song ? song.slides.map((slide) => slide.body).join("\n\n") : "";
  const draft = { id: song?.id || null, title: song?.title || "", author: song?.author || "", chords: song?.chords || "", originalLyrics: lyrics, slides: song?.slides ? [...song.slides] : [] };
  overlay.innerHTML = `<div class="modal-backdrop"><section class="modal"><h2>${song ? "Editar canción" : "Nueva canción"}</h2>
    <div class="form-grid"><div class="form-row"><label for="song-title">Título</label><input id="song-title" class="field" value="${esc(draft.title)}" /></div><div class="form-row"><label for="song-author">Autor</label><input id="song-author" class="field" value="${esc(draft.author)}" /></div></div>
    <div class="form-row"><label for="song-lyrics">Letra (párrafo en blanco = nueva diapositiva)</label><textarea id="song-lyrics" class="field">${esc(lyrics)}</textarea></div>
    <div class="form-row"><label>Acordes (se mostrarán en la vista de escenario)</label><textarea id="song-chords" class="field chords">${esc(draft.chords)}</textarea></div>
    <div class="form-row"><label>Orden manual de diapositivas</label><div id="slide-editor" class="slide-editor"></div><button class="small-btn" id="split-lyrics">Separar letra en diapositivas</button></div>
    <div class="modal-footer"><button class="btn" data-modal-cancel>Cancelar</button><button class="btn primary" id="save-song">Guardar canción</button></div>
  </section></div>`;
  const drawSlides = () => {
    const host = overlay.querySelector("#slide-editor");
    host.innerHTML = draft.slides.map((slide, index) => `<div class="slide-editor-row"><textarea class="field" data-slide-index="${index}">${esc(slide.body)}</textarea><span class="slide-actions"><button class="small-btn" data-slide-move="-1" data-index="${index}">↑</button><button class="small-btn" data-slide-move="1" data-index="${index}">↓</button></span></div>`).join("") || `<div class="subheading">Aún no hay diapositivas separadas.</div>`;
    host.querySelectorAll("textarea[data-slide-index]").forEach((input) => input.addEventListener("input", () => { draft.slides[Number(input.dataset.slideIndex)].body = input.value; }));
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
    // Re-parse changed source lyrics, while preserving manual slide edits/order
    // when the source textarea itself has not changed.
    if (text !== draft.originalLyrics || (!draft.slides.length && text.trim())) {
      draft.slides = await call("split_lyrics", { text });
    }
    const clean = draft.slides.map((slide) => ({ ...slide, body: slide.body.trim() })).filter((slide) => slide.body);
    await call("save_song", { draft: { ...draft, title: overlay.querySelector("#song-title").value, author: overlay.querySelector("#song-author").value, chords: overlay.querySelector("#song-chords").value, slides: clean } });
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

function closeModal(event) { if (event.target.closest("[data-modal-cancel]")) overlay.innerHTML = ""; }
overlay.addEventListener("click", closeModal);
overlay.addEventListener("click", (event) => {
  const copyButton = event.target.closest("[data-copy-url]");
  if (copyButton) copyLanUrl(copyButton);
});

async function openWindow(which) {
  await call(which === "projector" ? "open_projector" : "open_stage_window");
}

document.addEventListener("input", (event) => {
  if (event.target.id === "song-search") { search = event.target.value; render(); const field = document.querySelector("#song-search"); field?.focus(); field?.setSelectionRange(search.length, search.length); }
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  const id = button.dataset.id;
  try {
    switch (action) {
      case "tab-library": workspace = "library"; render(); break;
      case "tab-service": workspace = "service"; render(); break;
      case "new-song": showSongEditor(); break;
      case "add-demo-song": await call("add_demo_song"); notify("Demo song ready"); break;
      case "edit-song": showSongEditor(state.songs.find((song) => song.id === id)); break;
      case "delete-song": if (confirm("¿Eliminar esta canción de la biblioteca? Los servicios ya preparados conservarán su copia.")) await call("delete_song", { id }); break;
      case "add-song": await call("add_song_to_service", { id }); workspace = "service"; render(); break;
      case "create-service": if (!state.service.length || confirm("¿Crear un servicio nuevo y vaciar el actual?")) { await call("create_service"); workspace = "service"; } break;
      case "new-custom": showCustomTextEditor(); break;
      case "move-entry": await call("move_service_entry", { id, delta: Number(button.dataset.delta) }); break;
      case "remove-entry": await call("remove_service_entry", { id }); break;
      case "select-entry": await call("select_preview", { id, slideIndex: 0 }); break;
      case "select-slide": await call("select_preview", { id, slideIndex: Number(button.dataset.index) }); break;
      case "edit-notes": showNotesEditor(entryById(id)); break;
      case "go-live": await call("go_live"); break;
      case "next-live": await call("step_live", { delta: 1 }); break;
      case "prev-live": await call("step_live", { delta: -1 }); break;
      case "blank": await call("set_blank", { blank: state.blankMode !== "black" }); break;
      case "open-projector": await openWindow("projector"); break;
      case "close-projector": await call("close_projector"); break;
      case "open-stage": await openWindow("stage"); break;
      case "lan-toggle":
        lanInfo = await call(lanInfo.running ? "stop_lan" : "start_lan");
        render();
        if (lanInfo.running) showLanLinks(); else notify("Control LAN detenido");
        break;
      case "lan-stop":
        lanInfo = await call("stop_lan");
        overlay.innerHTML = "";
        render();
        notify("Control LAN detenido");
        break;
      case "save-service": { const path = await call("save_service_as"); if (path) notify(`Servicio guardado: ${path}`); break; }
      case "open-service": { const loaded = await call("open_service_dialog"); if (loaded) workspace = "service"; render(); break; }
      case "send-alert": showAlertEditor(); break;
      case "stage-cue": showAlertEditor("stage"); break;
      case "clear-alert": await call("clear_alert"); break;
    }
  } catch { /* The command already reported the error to the operator. */ }
});

window.addEventListener("keydown", async (event) => {
  if (!["operator", "projector"].includes(view) || event.altKey || event.ctrlKey || event.metaKey) return;
  if (view === "operator" && (overlay.firstElementChild || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName))) return;
  if (view === "projector" && event.key === "Escape") { event.preventDefault(); await call("close_projector"); return; }
  if (["ArrowRight", "ArrowDown", " ", "PageDown"].includes(event.key)) { event.preventDefault(); await call("step_live", { delta: 1 }); }
  if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) { event.preventDefault(); await call("step_live", { delta: -1 }); }
});

async function start() {
  try {
    state = await call("get_snapshot");
    try { lanInfo = await invoke("get_lan_status"); } catch { /* LAN may be unavailable; desktop mode still works. */ }
    await listen("engine-state", (event) => { state = event.payload; render(); });
    render();
  } catch (error) {
    console.error("Proyecta startup failed", error);
    const detail = typeof error === "string" ? error : error?.message || String(error);
    app.innerHTML = `<div class="empty"><strong>No se pudo iniciar la aplicación</strong><p>Detalle del error:</p><code>${esc(detail)}</code><p>Envía este detalle para localizar la causa.</p></div>`;
  }
}
start();
