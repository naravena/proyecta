const invoke = window.__TAURI__?.core.invoke;
const roles = {operator:"Operador", public:"Público", stage:"Escenario"};
const presets = {operator:"public", public:"public", stage:"director"};
const fields = {current:"Contenido actual", next:"Siguiente diapositiva", song:"Siguiente canción", chords:"Acordes y tonalidad", notes:"Notas privadas", alert:"Avisos", clock:"Reloj", reference:"Referencia"};
const fonts = ["Segoe UI", "Arial", "Georgia", "Verdana", "Tahoma"];
const controls = {open:"Activar", close:"Cerrar", hide:"Ocultar", show:"Mostrar", black:"Negro", restore:"Quitar negro"};
const escape = text => String(text ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const option = (value, label, active) => `<option value="${escape(value)}" ${value === active ? "selected" : ""}>${escape(label)}</option>`;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function layout(displays) {
  const x = Math.min(...displays.map(display => display.x));
  const y = Math.min(...displays.map(display => display.y));
  const width = Math.max(...displays.map(display => display.x + display.width)) - x;
  const height = Math.max(...displays.map(display => display.y + display.height)) - y;
  return {x, y, width, height};
}

export function mountDisplays(root, {floating = false, onClose} = {}) {
  let panel, geometry = "", selected = "", selectedIndex = -1;
  let mode = floating ? "radar" : "config", enlarged = false, stopped = false, generation = 0;
  let fps = 0, selectedOnly = false, frameIndex = 0, refreshTicket = 0;
  let frameCost = 8;
  const resolutionByMonitor = new Map();
  const frames = new Map();
  const due = new Map();
  const urls = new Map();
  const monitorKey = display => display?.id || `${display?.x}:${display?.y}`;

  root.innerHTML = `
  <header class="screen-header">
    <h2>${floating ? "Monitorización local" : "Pantallas"}</h2>
    <div class="screen-toolbar">
      <button type="button" class="btn" data-screen="rescue">Rescatar cursor</button>
      ${floating ? "" : '<button type="button" class="btn" data-screen="identify">Identificar</button><button type="button" class="btn" data-screen="float">Flotante</button><button type="button" class="btn" data-screen="close">Cerrar panel</button>'}
    </div>
  </header>
  <div class="screen-toolbar" role="group" aria-label="Secciones de pantallas">
    ${floating ? "" : '<button type="button" class="btn" data-mode="config">Asignar salidas</button><button type="button" class="btn" data-mode="profile">Perfil de contenido</button><button type="button" class="btn" data-mode="outputs">Control de salidas</button>'}
    <button type="button" class="btn" data-mode="radar">Radar (sin vídeo)</button>
    <button type="button" class="btn" data-mode="capture">Captura real</button>
  </div>
  <div class="screen-toolbar capture-settings" hidden>
    <label>FPS objetivo <select class="field" data-capture="fps">${[0,2,4,8,15,24,30,45,60,90,120,144,240].map(n => option(n,n || "Automático",0)).join("")}</select></label>
    <label>Calidad del monitor seleccionado <select class="field" data-capture="resolution">${[160,320,640,960,1280].map(n => option(n,n+" px",320)).join("")}</select></label>
    <label><input type="checkbox" data-capture="selected"> Capturar solo el seleccionado</label>
    <label><input type="checkbox" data-capture="enlarge"> Ampliar el seleccionado</label>
    <button type="button" class="btn" data-screen="jump">Saltar al seleccionado</button>
    <output data-capture-display></output>
  </div>
  <p class="screen-mode" role="status"></p><p class="screen-error" role="alert"></p>
  <div class="screen-map-box"><div class="screen-map"></div></div>
  <div class="screen-expanded" hidden></div>
  <div class="screen-configuration"></div>`;
  const map = root.querySelector(".screen-map");
  const config = root.querySelector(".screen-configuration");
  const expanded = root.querySelector(".screen-expanded");

  function error(message = "") { root.querySelector(".screen-error").textContent = message; }

  function clearFrames() {
    generation++;
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
    frames.clear();
    due.clear();
    root.querySelectorAll(".screen-map img, .screen-expanded img").forEach(img => img.remove());
    root.querySelectorAll(".screen-frame-status").forEach(node => { node.textContent = ""; });
  }

  function renderMap() {
    const displays = panel.monitors;
    map.innerHTML = "";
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
      button.title = `${display.name} · ${display.width}×${display.height} · (${display.x}, ${display.y}) · ${Math.round(display.scale * 96)} DPI`;
      button.style.left = (display.x - bounds.x) / bounds.width * 100 + "%";
      button.style.top = (display.y - bounds.y) / bounds.height * 100 + "%";
      button.style.width = display.width / bounds.width * 100 + "%";
      button.style.height = display.height / bounds.height * 100 + "%";
      button.innerHTML = `<span>${index + 1} · ${escape(assignment ? roles[assignment.role] : display.name)}</span><small class="screen-frame-status"></small>`;
      map.append(button);
    });
  }

  function highlight() {
    const display = panel.monitors[selectedIndex];
    const resolution = root.querySelector('[data-capture="resolution"]');
    resolution.value = resolutionByMonitor.get(monitorKey(display)) || 320;
    resolution.disabled = !display;
    const rate = root.querySelector("[data-capture-display]");
    rate.textContent = display ? `${display.name} · ${display.refreshHz ? display.refreshHz.toFixed(1) + " Hz de Windows" : "frecuencia no informada"}` : "";
    const cursor = panel.cursor;
    for (const node of map.querySelectorAll("[data-monitor]")) {
      const index = Number(node.dataset.monitor);
      const display = panel.monitors[index];
      const active = cursor && cursor[0] >= display.x && cursor[0] < display.x + display.width
        && cursor[1] >= display.y && cursor[1] < display.y + display.height;
      node.classList.toggle("cursor-monitor", Boolean(active) && mode !== "config");
      node.setAttribute("aria-pressed", index === selectedIndex);
    }
  }

  function renderProfile(id, creating = false) {
    const host = config.querySelector(".screen-profile-editor");
    if (!host) return;
    const profile = creating ? {...panel.profiles.public, name:"Nuevo perfil"} : panel.profiles[id];
    if (!profile) { host.innerHTML = ""; return; }
    const order = [...profile.fields, ...Object.keys(fields).filter(key => !profile.fields.includes(key))];
    host.innerHTML = `<form class="screen-profile-form">
      <div class="screen-toolbar screen-profile-actions"><button class="btn primary" name="operation" value="${creating ? "new" : "save"}">Guardar perfil</button>
      ${creating ? "" : '<button class="btn" name="operation" value="duplicate">Duplicar perfil</button>'}</div>
      <label>Nombre <input class="field" name="name" maxlength="80" required value="${escape(profile.name)}"></label>
      <label>Fuente <select class="field" name="font">${fonts.map(font => option(font, font, profile.font)).join("")}</select></label>
      <label>Tamaño <input class="field" type="number" name="size" min="16" max="120" required value="${profile.size}"></label>
      <label>Texto <input type="color" name="foreground" value="${escape(profile.foreground)}"></label>
      <label>Fondo <input type="color" name="background" value="${escape(profile.background)}"></label>
      <label>Margen (%) <input class="field" type="number" name="margin" min="0" max="20" required value="${profile.margin}"></label>
      <label>Alineación <select class="field" name="align">${[["left","Izquierda"],["center","Centro"],["right","Derecha"]].map(([key,label]) => option(key,label,profile.align)).join("")}</select></label>
      <fieldset><legend>Elementos en orden de lectura</legend>${order.map(key => `<div class="screen-profile-field">
        <label><input type="checkbox" name="fields" value="${key}" ${profile.fields.includes(key) ? "checked" : ""}> ${fields[key]}</label>
        <button type="button" class="small-btn" data-order="up" aria-label="Subir ${fields[key]}">↑</button>
        <button type="button" class="small-btn" data-order="down" aria-label="Bajar ${fields[key]}">↓</button>
      </div>`).join("")}</fieldset>
    </form>`;
  }

  function renderConfig(profileId) {
    config.hidden = floating || mode === "capture";
    if (config.hidden) return;
    const display = panel.monitors[selectedIndex];
    const assignment = selected ? panel.assignments[selected] : null;
    const state = assignment && panel.active[assignment.slot];
    const assignedProfile = assignment?.profile || "public";
    const editing = profileId || config.querySelector("[data-profile-editor]")?.value || assignedProfile;
    const roleOptions = Object.entries(roles);
    const outputButtons = (target, values) => values.map(control => `<button type="button" class="small-btn" data-control="${control}" data-role="${target}">${controls[control]}</button>`).join("");
    const disconnected = Object.entries(panel.assignments).filter(([id]) => !panel.monitors.some(display => display.id === id));
    config.innerHTML = `
      <section ${mode === "config" ? "" : "hidden"}>
      ${panel.monitors.some(d => d.duplicated) ? '<p role="status">Windows presenta una pantalla duplicada o ambigua. Usa Extender para asignarla de forma independiente.</p>' : ''}
      <div class="screen-toolbar screen-drag-roles">${roleOptions.map(([key,label]) => `<button type="button" class="btn" data-drag-role="${key}" draggable="true">${label}</button>`).join("")}</div>
      ${display ? `<p><strong>Pantalla ${selectedIndex + 1} · ${escape(display.name)}</strong> · ${display.width}×${display.height} · ${display.rotation === null ? (display.width >= display.height ? "horizontal" : "vertical") : display.rotation + "°"} · (${display.x}, ${display.y}) · ${Math.round(display.scale * 96)} DPI</p>` : ""}
      ${selected && !display?.recoverable ? "<p>Esta pantalla se identifica por el conector. Si se desconecta, reactiva la salida manualmente.</p>" : ""}
      ${display && !selected ? '<p>No se puede reconocer esta pantalla inequívocamente.</p>' : ""}
      ${selected ? `<div class="screen-toolbar">
        <label>Salida <select class="field" data-assign="role">${option("", "Sin asignar", assignment?.role || "")}${roleOptions.map(([key,label]) => option(key,label,assignment?.role)).join("")}</select></label>

      </div>` : ""}
      ${disconnected.map(([id,a]) => `<div class="screen-toolbar"><span>${escape(a.name)} · ${roles[a.role]} · desconectada</span><button type="button" class="small-btn" data-forget="${escape(id)}">Quitar asignación</button></div>`).join("")}
      </section>
      <section ${mode === "outputs" ? "" : "hidden"}>
      <h3>Proyección pública y escenario</h3>
      ${assignment?.role === "public" ? `<label><input type="checkbox" data-auto-open ${assignment.autoOpen ? "checked" : ""}> Abrir al proyectar una selección</label>` : ""}
      ${assignment && assignment.role !== "operator" ? `<div class="screen-toolbar"><strong>${state?.enabled ? (state.hidden ? "Oculta" : state.black ? "Activada · negro" : "Activada") : "Cerrada"}</strong>${outputButtons("", Object.keys(controls))}</div>` : ""}
      ${["public","stage"].map(role => `<div class="screen-toolbar"><strong>${roles[role]}</strong>${outputButtons(role, ["open","close","hide","show"])}</div>`).join("")}

      </section>
      <section ${mode === "profile" ? "" : "hidden"}>
        ${assignment && assignment.role !== "operator" ? `<label>Perfil <select class="field" data-assign="profile">${Object.entries(panel.profiles).map(([id,p]) => option(id,p.name,assignedProfile)).join("")}</select></label>` : ""}
      <div class="screen-toolbar"><h3>Perfiles de salida</h3><button type="button" class="btn" data-screen="new-profile">Nuevo perfil</button></div>
      <label>Editar perfil <select class="field" data-profile-editor>${Object.entries(panel.profiles).map(([id,p]) => option(id,p.name,editing)).join("")}</select></label>
      <p>En público solo están disponibles el contenido, la siguiente diapositiva, la referencia, el reloj y los avisos públicos.</p>
      <div class="screen-profile-editor"></div>
      </section>
      <section ${mode === "radar" ? "" : "hidden"}>
      <label>Atajo de rescate: Ctrl + Shift + <select class="field" data-rescue-key>${[0,32,...Array.from({length:26},(_,i) => 65+i)].map(key => option(key,key === 0 ? "Desactivado" : key === 32 ? "Espacio" : String.fromCharCode(key),panel.rescueKey)).join("")}</select></label>
      ${panel.hotkeyConflict ? '<p role="status">El atajo está ocupado. Elige otra tecla o usa Rescatar cursor.</p>' : ""}
      </section>`;
    if (mode === "profile") renderProfile(editing);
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
      }
      renderConfig();
    }
    highlight();
  }

  function changeMode(value) {
    mode = value;
    clearFrames();
    root.querySelector(".capture-settings").hidden = mode !== "capture";
    expanded.hidden = mode !== "capture" || !enlarged;
    root.querySelector(".screen-mode").textContent = {
      config:"Selecciona un monitor o arrastra un tipo de salida hasta él.",
      profile:"Selecciona el monitor y el perfil de contenido que quieres editar.",
      outputs:"Abre, cierra u oculta salidas por monitor o por tipo.",
      radar:"Radar de cursor. Haz clic en una pantalla para llevar el cursor a su centro.",
      capture:"Captura local del escritorio; no es la vista previa de Proyecta. Windows puede ocultar contenido protegido.",
    }[mode];
    for (const button of root.querySelectorAll("[data-mode]")) button.setAttribute("aria-pressed", button.dataset.mode === mode);
    if (panel) { renderConfig(); highlight(); }
  }

  async function send(request) {
    await invoke("change_displays", {request});
    await refresh(true);
  }

  async function assign(index, role, profile = presets[role]) {
    const display = panel.monitors[index];
    if (!display?.id) throw new Error("La pantalla no se reconoce de forma inequívoca");
    selected = display.id;
    selectedIndex = index;
    await send({action:"assign", id:selected, role:role || null, profile});
  }

  async function act(event) {
    const button = event.target.closest("button");
    if (!button || !root.contains(button)) return;
    if (button.dataset.mode) changeMode(button.dataset.mode);
    if (button.dataset.screen === "close") onClose?.();
    if (button.dataset.screen === "float") await invoke("open_radar");
    if (button.dataset.screen === "new-profile") renderProfile("public", true);
    if (button.dataset.screen === "identify") await send({action:"identify"});
    if (button.dataset.screen === "rescue") await invoke("radar_rescue");
    if (button.dataset.screen === "jump") {
      const display = panel.monitors[selectedIndex];
      if (display) await invoke("radar_jump", {x:display.x, y:display.y});
    }
    if (button.dataset.dragRole && selectedIndex >= 0) await assign(selectedIndex, button.dataset.dragRole);
    if (button.dataset.monitor !== undefined) {
      selectedIndex = Number(button.dataset.monitor);
      selected = panel.monitors[selectedIndex]?.id || "";
      if (mode === "radar") {
        const display = panel.monitors[selectedIndex];
        if (display) await invoke("radar_jump", {x:display.x, y:display.y});
      } else if (mode === "capture") {
        if (enlarged || selectedOnly) clearFrames();
      } else renderConfig();
      highlight();
    }
    if (button.dataset.control) {
      await send({action:"output", id:button.dataset.role ? null : selected, role:button.dataset.role || null, control:button.dataset.control});
    }
    if (button.dataset.forget) await send({action:"assign", id:button.dataset.forget, role:null});
    if (button.dataset.order) {
      const row = button.closest(".screen-profile-field");
      if (button.dataset.order === "up" && row.previousElementSibling?.matches(".screen-profile-field")) row.previousElementSibling.before(row);
      if (button.dataset.order === "down" && row.nextElementSibling) row.nextElementSibling.after(row);
    }
  }

  async function change(event) {
    const target = event.target;
    if (target.dataset.capture === "fps") { fps = Number(target.value); due.clear(); }
    if (target.dataset.capture === "resolution") {
      const display = panel.monitors[selectedIndex];
      if (display) resolutionByMonitor.set(monitorKey(display), Number(target.value));
      clearFrames();
    }
    if (target.dataset.capture === "selected") { selectedOnly = target.checked; clearFrames(); }
    if (target.dataset.capture === "enlarge") { enlarged = target.checked; expanded.hidden = !enlarged; clearFrames(); }
    if (target.dataset.assign === "role") await assign(selectedIndex, target.value);
    if (target.dataset.assign === "profile") await assign(selectedIndex, panel.assignments[selected].role, target.value);
    if (target.matches("[data-auto-open]")) await send({action:"autoOpen", id:selected, enabled:target.checked});
    if (target.matches("[data-profile-editor]")) renderProfile(target.value);
    if (target.matches("[data-rescue-key]")) await send({action:"hotkey", key:Number(target.value)});
  }

  async function saveProfile(event) {
    const form = event.target.closest(".screen-profile-form");
    if (!form) return;
    event.preventDefault();
    const data = new FormData(form);
    const profile = {...Object.fromEntries(data), fields:data.getAll("fields"), size:Number(data.get("size")), margin:Number(data.get("margin"))};
    const id = config.querySelector("[data-profile-editor]").value;
    if (event.submitter.value === "duplicate") profile.name = (profile.name + " (copia)").slice(0, 80);
    await send({action:"profile", id:event.submitter.value === "save" ? id : null, profile});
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

  async function captureLoop() {
    while (!stopped) {
      const count = panel?.monitors.length || 0;
      if (mode !== "capture" || !count || document.hidden) { await delay(120); continue; }
      const ticket = generation;
      const started = performance.now();
      let index = -1;
      let next = Infinity;
      for (let offset = 0; offset < count; offset++) {
        const candidate = (frameIndex + offset) % count;
        if (selectedOnly && candidate !== selectedIndex) continue;
        const time = due.get(candidate) || 0;
        if (time <= started) { index = candidate; break; }
        next = Math.min(next, time);
      }
      if (index < 0) { await delay(Math.min(120, next - started)); continue; }
      frameIndex = (index + 1) % count;
      const display = panel.monitors[index];
      const {x, y} = display;
      const goal = Math.min(fps || Infinity, display.refreshHz || 60);
      due.set(index, started + 1000 / goal);
      const large = enlarged && index === selectedIndex;
      const node = map.querySelector(`[data-monitor="${index}"]`);
      const quality = resolutionByMonitor.get(monitorKey(display)) || 320;
      const resolution = large ? Math.min(quality * 2, 1280) : quality;
      let url;
      try {
        const data = await invoke("capture_display", {x, y, resolution});
        if (stopped || ticket !== generation || mode !== "capture" || !node) continue;
        const bytes = Array.isArray(data) ? Uint8Array.from(data) : data;
        url = URL.createObjectURL(new Blob([bytes], {type:"image/bmp"}));
        const img = node.querySelector("img") || new Image();
        img.alt = "";
        img.src = url;
        await img.decode();
        if (stopped || ticket !== generation || !node.isConnected) continue;
        if (!img.isConnected) node.prepend(img);
        if (large) {
          const preview = expanded.querySelector("img") || new Image();
          preview.alt = "Monitor seleccionado ampliado";
          preview.src = url;
          if (!preview.isConnected) expanded.replaceChildren(preview);
        }
        const previous = urls.get(index);
        if (previous) URL.revokeObjectURL(previous);
        urls.set(index, url);
        url = null;
        const now = performance.now();
        const times = [...(frames.get(index) || []).slice(-7), now];
        frames.set(index, times);
        const effective = times.length > 1 ? ((times.length - 1) * 1000 / (now - times[0])).toFixed(1) : "—";
        node.querySelector(".screen-frame-status").textContent =
          `${img.naturalWidth}×${img.naturalHeight} · ${effective} FPS`;
      } catch (failure) {
        if (ticket === generation && node && String(failure) !== "Captura ocupada") {
          node.querySelector("img")?.remove();
          if (large) expanded.replaceChildren();
          if (urls.has(index)) URL.revokeObjectURL(urls.get(index));
          urls.delete(index);
          frames.delete(index);
          node.querySelector(".screen-frame-status").textContent = String(failure);
        }
      } finally {
        if (url) URL.revokeObjectURL(url);
      }
      const time = performance.now() - started;
      frameCost = frameCost * .8 + time * .2;
      const projecting = panel.projectionActive || Object.values(panel.active).some(output => output.enabled && !output.hidden);
      // One in-flight frame and a work/rest ratio based on observed capture/decode cost.
      // During projection, leave more time for rendering and input even at high FPS targets.
      await delay(Math.max(0, frameCost * (projecting ? 2.4 : 1.55) - time));
    }
  }

  changeMode(mode);
  refresh(true).catch(report);
  const poll = setInterval(() => { if (!document.hidden) refresh().catch(report); }, 500);
  captureLoop().catch(report);
  const stop = () => { stopped = true; clearInterval(poll); clearFrames(); window.removeEventListener("pagehide", stop); };
  window.addEventListener("pagehide", stop);
  return stop;
}

const floating = document.querySelector("#floating-radar");
if (floating) mountDisplays(floating, {floating:true});
