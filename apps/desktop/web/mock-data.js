(() => {
  const key = "proyecta-browser-demo-v1";
  const uid = () => `demo-${Math.random().toString(36).slice(2, 10)}`;
  const slide = (label, body, chordsBody = "") => ({ label, body, chordsBody, backgroundImage: null });
  const seed = {
    songs: [
      { id: "song-luz", title: "Tu luz me guía", artist: "Comunidad", author: "María Ríos", key: "G", bpm: 74, slides: [slide("Verso 1", "En el silencio puedo escuchar\ntu voz llamándome a casa\nse abre el camino frente a mí\ny tu presencia me abraza", "G · D · Em · C"), slide("Coro", "Tu luz me guía, no temeré\ntu amor me encuentra una y otra vez\nmi esperanza está en ti", "C · G · D · Em")], notes: "Entrada suave · sumar voces en el coro", chords: "G · D · Em · C" },
      { id: "song-gracia", title: "Todo es gracia", artist: "Casa Norte", author: "Samuel Ortiz", key: "D", bpm: 68, slides: [slide("Verso", "Cuando no quedan fuerzas\ny el día llega a su fin\ntu gracia es suficiente\ntu paz descansa en mí", "D · A · Bm · G"), slide("Coro", "Todo es gracia, todo es amor\nuna vida nueva nace hoy", "G · D · A · Bm")], notes: "Mantener dinámica íntima", chords: "D · A · Bm · G" },
      { id: "song-camino", title: "En el camino", artist: "Voces del Valle", author: "Elena Cruz", key: "A", bpm: 82, slides: [slide("Verso 1", "Cada paso, cada historia\nva encontrando dirección\ny en el centro de la mesa\nhay lugar para el amor", "A · E · F#m · D"), slide("Puente", "Aquí estamos, aquí vamos\ncon el corazón abierto", "D · A · E")], notes: "", chords: "A · E · F#m · D" },
      { id: "song-paz", title: "Paz en la tormenta", artist: "Comunidad", author: "Lucas Vidal", key: "C", bpm: 70, slides: [slide("Verso", "Aun cuando ruge el viento\ntu voz me da quietud\nrespiro en tu promesa\ny vuelvo a ver la luz", "C · G · Am · F"), slide("Coro", "Hay paz, hay paz\nen medio de la tormenta", "F · C · G · Am")], notes: "", chords: "C · G · Am · F" }
    ],
    serviceName: "Domingo · Una mesa abierta", serviceDate: new Date().toISOString().slice(0, 10),
    service: [
      { id: "entry-welcome", sourceId: null, kind: "custom-text", title: "Bienvenida", slides: [slide("Bienvenida", "Qué bueno que estás aquí\nHay un lugar para ti")], notes: "Dar la bienvenida a quienes vienen por primera vez", chords: "", backgroundImage: null },
      { id: "entry-luz", sourceId: "song-luz", kind: "song", title: "Tu luz me guía", artist: "Comunidad", key: "G", bpm: 74, slides: [slide("Verso 1", "En el silencio puedo escuchar\ntu voz llamándome a casa\nse abre el camino frente a mí\ny tu presencia me abraza", "G · D · Em · C"), slide("Coro", "Tu luz me guía, no temeré\ntu amor me encuentra una y otra vez\nmi esperanza está en ti", "C · G · D · Em")], notes: "Entrada suave · sumar voces en el coro", chords: "G · D · Em · C", backgroundImage: null },
      { id: "entry-gracia", sourceId: "song-gracia", kind: "song", title: "Todo es gracia", artist: "Casa Norte", key: "D", bpm: 68, slides: [slide("Verso", "Cuando no quedan fuerzas\ny el día llega a su fin\ntu gracia es suficiente\ntu paz descansa en mí", "D · A · Bm · G"), slide("Coro", "Todo es gracia, todo es amor\nuna vida nueva nace hoy", "G · D · A · Bm")], notes: "Mantener dinámica íntima", chords: "D · A · Bm · G", backgroundImage: null },
      { id: "entry-reading", sourceId: null, kind: "bible", title: "Salmo 23:1–3", slides: [slide("Salmo 23:1–3", "El Señor es mi pastor; nada me faltará.\nEn verdes pastos me hace descansar.\nJunto a aguas tranquilas me conduce;\nme infunde nuevas fuerzas.")], notes: "Lectura después de la canción", chords: "", backgroundImage: null }
    ],
    preview: { entryId: "entry-luz", slideIndex: 0 }, live: { entryId: "entry-welcome", slideIndex: 0 },
    blankMode: "none", theme: { backgroundColor: "#111820", textColor: "#ffffff", fontFamily: "Segoe UI", fontSizePx: 64, alignment: "center" },
    projectionHistory: [], bibleModules: [], version: 1, alert: null
  };
  const fresh = () => JSON.parse(JSON.stringify(seed));
  let data;
  try { data = JSON.parse(localStorage.getItem(key)) || fresh(); } catch { data = fresh(); }
  const save = () => { try { localStorage.setItem(key, JSON.stringify(data)); } catch {} };
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const notify = () => { data.version += 1; save(); window.dispatchEvent(new CustomEvent("proyecta-demo-state", { detail: clone(data) })); };
  const current = (cursor) => cursor && data.service.find((entry) => entry.id === cursor.entryId);
  const snapshot = () => clone(data);
  const unavailableLan = () => ({ running: false, port: null, controlUrls: [], stageUrls: [], controlQrSvgs: [], stageQrSvgs: [] });
  const createSong = (draft) => {
    const song = { ...draft, id: draft.id || uid(), slides: (draft.slides || []).map((item) => ({ ...item })) };
    const index = data.songs.findIndex((item) => item.id === song.id);
    if (index < 0) data.songs.unshift(song); else data.songs[index] = song;
    notify();
  };
  const addToService = (song) => {
    const entry = { ...clone(song), id: uid(), sourceId: song.id, kind: "song", notes: song.notes || "", backgroundImage: null };
    data.service.push(entry); data.preview = { entryId: entry.id, slideIndex: 0 }; notify();
  };
  window.proyectaMockInvoke = async (command, args = {}) => {
    switch (command) {
      case "get_snapshot": return snapshot();
      case "get_installed_fonts": return ["Segoe UI", "Arial", "Georgia", "Verdana"];
      case "get_lan_status": return unavailableLan();
      case "split_lyrics": return String(args.text || "").split(/\n\s*\n/).map((body) => slide("", body.trim())).filter((item) => item.body);
      case "save_song": createSong(args.draft); return snapshot();
      case "delete_song": data.songs = data.songs.filter((song) => song.id !== args.id); notify(); return snapshot();
      case "add_song_to_service": { const song = data.songs.find((item) => item.id === args.id); if (song) addToService(song); return snapshot(); }
      case "add_demo_song": { if (!data.songs.some((song) => song.id === "demo-song")) createSong({ id: "demo-song", title: "Canción de ejemplo", artist: "Proyecta", key: "C", slides: [slide("Verso", "Esta es una canción de ejemplo\npara probar Proyecta")], notes: "" }); return snapshot(); }
      case "add_custom_text": { const draft = args.draft || {}; const entry = { id: uid(), sourceId: null, kind: "custom-text", title: draft.title || "Texto", slides: [slide("", draft.body || "")], notes: "", chords: "", backgroundImage: null }; data.service.push(entry); data.preview = { entryId: entry.id, slideIndex: 0 }; notify(); return snapshot(); }
      case "update_service_metadata": data.serviceName = args.name; data.serviceDate = args.date; notify(); return snapshot();
      case "update_service_notes": { const entry = data.service.find((item) => item.id === args.id); if (entry) entry.notes = args.notes; notify(); return snapshot(); }
      case "move_service_entry": { const from = data.service.findIndex((item) => item.id === args.id); const to = Math.max(0, Math.min(data.service.length - 1, from + Number(args.delta))); if (from >= 0) [data.service[from], data.service[to]] = [data.service[to], data.service[from]]; notify(); return snapshot(); }
      case "remove_service_entry": data.service = data.service.filter((item) => item.id !== args.id); if (data.preview?.entryId === args.id) data.preview = null; if (data.live?.entryId === args.id) data.live = null; notify(); return snapshot();
      case "select_preview": data.preview = { entryId: args.id, slideIndex: Number(args.slideIndex || 0) }; notify(); return snapshot();
      case "project_slide": data.preview = data.live = { entryId: args.id, slideIndex: Number(args.slideIndex || 0) }; data.blankMode = "none"; notify(); return snapshot();
      case "go_live": if (!data.preview) throw new Error("Selecciona una diapositiva en la vista previa"); data.live = clone(data.preview); data.blankMode = "none"; notify(); return snapshot();
      case "step_live": { const entry = current(data.live); if (entry) { const index = Math.max(0, Math.min(entry.slides.length - 1, data.live.slideIndex + Number(args.delta))); data.live = { ...data.live, slideIndex: index }; notify(); } return snapshot(); }
      case "set_blank": data.blankMode = args.blank ? "black" : "none"; notify(); return snapshot();
      case "update_presentation_theme": data.theme = args.theme; notify(); return snapshot();
      case "toggle_projector": window.dispatchEvent(new CustomEvent("proyecta-demo-projector")); return true;
      case "start_lan": case "stop_lan": return unavailableLan();
      case "send_alert": data.alert = { text: args.text, destination: args.destination }; notify(); return snapshot();
      case "clear_alert": data.alert = null; notify(); return snapshot();
      case "create_service": data.service = []; data.preview = null; data.live = null; data.serviceName = "Nuevo servicio"; notify(); return snapshot();
      case "save_service_as": return "demo/servicio-proyecta.json";
      case "open_service_dialog": return false;
      case "set_service_background": case "clear_service_background": case "set_slide_background": case "clear_slide_background": case "open_stage_window": case "add_image_to_service": case "add_media_to_service": case "import_bible_module": return null;
      default: return null;
    }
  };
})();
