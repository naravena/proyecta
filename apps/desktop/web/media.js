export const mediaControlsMarkup = `<div class="v0-card-tools media-controls" data-media-controls>
  <span data-media-status role="status">Esperando salida</span>
  <button type="button" class="small-btn" data-media-command="play">Reproducir</button>
  <button type="button" class="small-btn" data-media-command="pause">Pausa</button>
  <button type="button" class="small-btn" data-media-command="stop">Detener</button>
  <label>Posici\u00f3n <input type="range" min="0" max="0" step="0.1" data-media-control="seek" disabled></label>
  <span data-media-time></span>
  <label>Volumen <input type="range" min="0" max="1" step="0.05" value="1" data-media-control="volume"></label>
  <label>Encuadre <select data-media-control="fit" class="field">
    <option value="contain">Completo</option>
    <option value="cover">Rellenar y recortar</option>
    <option value="fill">Estirar</option>
  </select></label>
</div>`;

const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function mountMediaTransport({app, invoke, listen, operator, reportError}) {
  let pending = false;
  let status = null;
  let rendition = null;
  let lastReport = "";
  let lastRevision = -1;

  async function report(event) {
    if (!status?.audio || !rendition || status.entry !== rendition.dataset.localMedia) return;
    const {entry, revision} = status;
    const key = `${entry}:${revision}:${event.event}`;
    if (lastReport === key) return;
    lastReport = key;
    try {
      await invoke("report_media", {entry, revision, event});
    } catch (error) {
      if (lastReport === key) lastReport = "";
      reportError(error);
    }
  }

  function renderControls(controls) {
    controls.querySelector("[data-media-status]").textContent = status.failed ? "No se pudo reproducir"
      : status.playing ? (status.started ? "Reproduciendo" : "Esperando reproducci\u00f3n")
      : (status.duration && status.position >= status.duration ? "Finalizado" : status.position === 0 ? "Detenido" : "En pausa");
    const seek = controls.querySelector("[data-media-control=seek]");
    seek.disabled = !status.duration;
    seek.max = status.duration || 0;
    if (document.activeElement !== seek) seek.value = status.position;
    controls.querySelector("[data-media-time]").textContent =
      `${clock(status.position)}${status.duration ? " / " + clock(status.duration) : ""}`;
    controls.querySelector("[data-media-control=volume]").value = status.volume;
    controls.querySelector("[data-media-control=fit]").value = status.fit;
  }

  function synchronize(element) {
    if (rendition !== element) {
      rendition = element;
      lastRevision = -1;
      lastReport = "";
      rendition.addEventListener("ended", () => { if (rendition === element) void report({event:"ended"}); });
    }
    element.muted = !status.audio;
    element.volume = status.volume;
    element.style.objectFit = status.fit;
    if (element.error) {
      void report({event:"failed"});
      return;
    }
    if (element.ended && status.playing && lastRevision === status.revision) {
      void report({event:"ended"});
      return;
    }
    if (element.readyState > 0) {
      const explicitChange = lastRevision !== status.revision;
      const threshold = explicitChange ? 0.01 : 0.35;
      if (Math.abs(element.currentTime - status.position) > threshold) element.currentTime = status.position;
      lastRevision = status.revision;
    }
    if (!status.playing || (!status.audio && !status.started)) {
      if (!element.paused) element.pause();
      return;
    }
    if (element.paused) {
      const started = status;
      element.play().catch(error => {
        if (error.name !== "AbortError" && rendition === element && status === started) void report({event:"failed"});
      });
    }
    if (!element.paused && element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      const duration = Number.isFinite(element.duration) ? element.duration : null;
      void report({event:"playing", duration});
    }
  }

  async function refresh() {
    const controls = operator && app.querySelector("[data-media-controls]");
    const element = !operator && app.querySelector("main [data-local-media]");
    if (pending || (!controls && !element)) return;
    pending = true;
    try {
      status = await invoke("media_status");
      if (controls?.isConnected && status.entry) renderControls(controls);
      if (element?.isConnected && status.entry === element.dataset.localMedia) synchronize(element);
    } catch (error) {
      reportError(error);
    } finally {
      pending = false;
    }
  }

  async function control(action) {
    if (!status?.entry) return;
    try {
      await invoke("control_media", {entry:status.entry, action});
      await refresh();
    } catch (error) {
      reportError(error);
    }
  }

  app.addEventListener("click", event => {
    const button = event.target.closest("[data-media-command]");
    if (button) void control({action:button.dataset.mediaCommand});
  });
  app.addEventListener("change", event => {
    const {mediaControl} = event.target.dataset;
    if (mediaControl === "seek") void control({action:"seek", seconds:Number(event.target.value)});
    if (mediaControl === "volume") void control({action:"volume", level:Number(event.target.value)});
    if (mediaControl === "fit") void control({action:"fit", fit:event.target.value});
  });
  listen("media-state", refresh).catch(reportError);
  const interval = setInterval(refresh, 400);
  window.addEventListener("pagehide", () => clearInterval(interval), {once:true});
  return refresh;
}
