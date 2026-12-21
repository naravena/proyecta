// Native transport only. No session, invitation or unlock phrase is persisted here.
import { renderWebHistoryPanel } from "./history-panel-web.js";

const DEFAULT_API_BASE =
  "https://lntxdblvftapkmxpckly.supabase.co/functions/v1/proyecta/v1";
const DEFAULT_PWA_ORIGIN = "https://proyecta-ensayo.pages.dev";

function extractToken(raw) {
  const clean = String(raw || "")
    .trim()
    .replace(/^(?:invite|token)=/i, "");
  return /^[a-f0-9]{64}$/i.test(clean) ? clean.toLowerCase() : "";
}

function consumeInviteFromLocation() {
  if (typeof window === "undefined" || !window.location) return "";
  const hashToken = extractToken(window.location.hash.slice(1));
  const queryToken = extractToken(
    new URLSearchParams(window.location.search).get("invite"),
  );
  const found = hashToken || queryToken;
  if (found && window.history?.replaceState) {
    window.history.replaceState(null, "", window.location.pathname || "./");
  }
  return found;
}

function parseInviteInput(invitation, advancedBase, advancedToken) {
  let server = (advancedBase || "").trim() || DEFAULT_API_BASE;
  let secret = extractToken(advancedToken);
  const raw = (invitation || "").trim();
  if (raw) {
    const bare = extractToken(raw);
    if (bare) {
      secret = bare;
    } else {
      let address;
      try {
        address = new URL(raw);
      } catch {
        throw new Error(
          "Pega el enlace completo o el código de invitación de 64 caracteres.",
        );
      }
      secret = extractToken(address.hash.slice(1)) ||
        extractToken(address.searchParams.get("invite")) ||
        extractToken(address.searchParams.get("token"));
      const apiParam = address.searchParams.get("api");
      if (apiParam) {
        server = apiParam.trim();
      } else if (
        address.protocol === "https:" && (
          address.pathname === "/v1" ||
          address.pathname === "/functions/v1/proyecta/v1"
        )
      ) {
        address.hash = "";
        address.search = "";
        server = address.href;
      }
    }
  }
  if (!secret) {
    throw new Error("El código de invitación no es válido.");
  }
  return { server, secret };
}

export async function openCollaboration(invoke, openPublication, onChange, { desktop = false, webLocal = false, deviceLocal = false, focusLink = false, inviteUrl = "", autoInspectInvite = false, onScanQr = null } = {}) {
  let pendingInviteCode = String(inviteUrl || "").trim() || consumeInviteFromLocation();
  let pendingAutoInspect = Boolean(autoInspectInvite && pendingInviteCode);
  const dialog = document.createElement("dialog");
  dialog.className = desktop ? "shared-dialog shared-dialog-desktop" : "shared-dialog";
  const heading = document.createElement("h2");
  heading.id = `shared-title-${crypto.randomUUID()}`;
  heading.textContent = "Biblioteca compartida";
  dialog.setAttribute("aria-labelledby", heading.id);
  const message = document.createElement("p");
  message.setAttribute("role", "status");
  const syncDetails = document.createElement("p");
  syncDetails.setAttribute("role", "status");
  syncDetails.setAttribute("aria-live", "off");
  syncDetails.hidden = true;
  const alert = document.createElement("p");
  alert.className = "shared-error";
  alert.setAttribute("role", "alert");
  alert.tabIndex = -1;
  const showError = (error) => {
    alert.textContent = error instanceof Error ? error.message : String(error);
  };
  const header = document.createElement("header");
  header.className = "shared-header";
  const actions = document.createElement("div");
  actions.className = "shared-header-actions";
  header.append(heading, actions);
  const progress = document.createElement("progress");
  progress.setAttribute("aria-label", "Actividad de la biblioteca");
  progress.hidden = true;
  const body = document.createElement("div");
  body.className = "shared-content";
  const navigation = document.createElement("nav");
  navigation.setAttribute("aria-label", "Secciones de la biblioteca compartida");
  navigation.className = "shared-navigation";
  const sections = [
    ["profile", "Mi perfil e iglesia"], ["library", "Biblioteca y sincronización"],
    ["groups", "Grupos de alabanza"], ["members", "Integrantes y roles"],
    ["devices", "Invitaciones y dispositivos"], ["security", "Seguridad y recuperación"],
    ["advanced", "Configuración avanzada"],
  ];
  let selectedSection = "profile";
  let panes = new Map();
  function showSection(id) {
    selectedSection = id;
    for (const [key, pane] of panes) pane.hidden = key !== id;
    for (const item of navigation.querySelectorAll("button")) {
      if (item.dataset.section === id) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
  }
  dialog.append(header, message, syncDetails, progress, alert, navigation, body);
  document.body.append(dialog);
  dialog.addEventListener("close", () => {
    onChange?.().catch(() => {});
  });
  let renderVersion = 0;
  let catalogActor, catalogActorScope;
  let state,
    songs = [],
    publications = [],
    setlists = [],
    proposals = [],
    events = [],
    draftId = crypto.randomUUID();
  const send = (request) => invoke("shared_action", { request });
  function updateSync(active, loading = false) {
    if (!active && !loading) return;
    const pending = active?.pending?.length;
    const count = active?.availableSongs;
    const last = active?.lastSyncMs;
    const connection = loading ? "Cargando canciones y repertorios disponibles" : active.connection ?? "";
    if (message.textContent !== connection) message.textContent = connection;
    syncDetails.textContent = [
      Number.isInteger(count) ? `${count} canciones disponibles` : "",
      pending ? `${pending} cambios pendientes` : "",
      last ? `Última sincronización: ${new Date(last).toLocaleString()}` : "",
    ].filter(Boolean).join(" · ");
    syncDetails.hidden = !syncDetails.textContent;
    const syncing = loading || ["authentication", "download", "apply"].includes(active?.phase);
    progress.hidden = !syncing;
    if (syncing) {
      if (Number.isInteger(active?.totalSongs) && active.totalSongs > 0 && Number.isInteger(active?.downloadedSongs)) {
        progress.max = active.totalSongs;
        progress.value = Math.min(active.downloadedSongs, active.totalSongs);
      } else {
        progress.removeAttribute("value");
        progress.removeAttribute("max");
      }
    }
  }
  const statusTimer = setInterval(async () => {
    const scope = state?.active?.scope;
    if (!dialog.open || !scope || busy) return;
    const prevPhase = state?.active?.phase;
    const prevSongs = state?.active?.availableSongs;
    try {
      const current = (await send({action:"syncStatus"})).active;
      if (dialog.open && current?.scope === scope && state?.active?.scope === scope && !busy) {
        updateSync(current);
        if ((prevPhase !== "complete" && current?.phase === "complete") || current?.availableSongs !== prevSongs) {
          onChange?.().catch(() => {});
          if (!desktop && prevPhase !== "complete" && current?.phase === "complete") {
            await refresh();
          }
        }
      }
    } catch { /* Refresh and reconnect remain available. */ }
  }, 1600);
  const windowsVault = (request) => invoke("windows_vault", { request });
  async function finishAuthentication(request) {
    progress.hidden = false;
    message.textContent = "Autenticando con el servidor";
    let linked;
    try {
      linked = await send(request);
    } finally {
      progress.hidden = true;
    }
    if (linked?.linkedProfileId) {
      await send({action:"activate", id:linked.linkedProfileId, band:null});
      if (desktop) selectedSection = "library";
      onChange?.().catch(() => {});
    }
    await refresh();
  }
  let busy = 0;
  const bandOperations = new Map();
  const setBusy = () => {
    for (const control of dialog.querySelectorAll("button"))
      if (!control.matches("[data-always-available]")) control.disabled = busy > 0 || control.hasAttribute("data-unavailable");
  };
  const safely = (fn) => async () => {
    alert.textContent = "";
    busy++;
    setBusy();
    try {
      await fn();
    } catch (error) {
      showError(error);
      alert.focus();
    } finally {
      busy--;
      setBusy();
    }
  };
  const text = (parent, value, tag = "p") => {
    const el = document.createElement(tag);
    el.textContent = value;
    parent.append(el);
    return el;
  };
  const button = (parent, label, fn) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "btn";
    el.textContent = label;
    el.disabled = busy > 0;
    el.onclick = safely(fn);
    parent.append(el);
    return el;
  };
  const field = (parent, label, value = "", type = "text") => {
    const wrapper = document.createElement("label");
    wrapper.textContent = label;
    const input = document.createElement(
      type === "textarea" ? "textarea" : "input",
    );
    if (type !== "textarea") input.type = type;
    input.value = value;
    wrapper.append(input);
    parent.append(wrapper);
    return input;
  };
  const section = (label, area = "library") => {
    const el = document.createElement("section");
    text(el, label, "h3");
    (panes.get(area) || body).append(el);
    return el;
  };
  const select = (parent, label, options) => {
    const wrapper = document.createElement("label");
    wrapper.textContent = label;
    const el = document.createElement("select");
    for (const [value, name] of options) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = name;
      el.append(option);
    }
    el.id = crypto.randomUUID();
    wrapper.htmlFor = el.id;
    parent.append(wrapper, el);
    return el;
  };
  const all = async (kind) => {
    const result = [];
    let after = "";
    for (;;) {
      const rows = await send({ action: "documents", kind, after });
      result.push(...rows.map((row) => row.document));
      if (rows.length < 100) return result;
      after = rows.at(-1).document.id;
    }
  };
  const queue = async (
    action,
    entityId,
    baseVersion,
    document,
    scope = state.active.scope,
  ) => {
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
    message.textContent =
      "Guardado local. Pendiente de autorización y sincronización.";
    await refresh();
  };
  if (desktop) button(actions, "Actualizar", refresh);
  const close = button(actions, "Cerrar", () => dialog.close());
  close.dataset.alwaysAvailable = "";
  dialog.onclose = () => {
    clearInterval(statusTimer);
    dialog.remove();
  };
  dialog.showModal();
  async function allDrafts() {
    const result = [];
    let after = "";
    for (;;) {
      const rows = await send({ action: "drafts", after });
      result.push(...rows);
      if (rows.length < 100) return result;
      after = rows.at(-1).id;
    }
  }
  async function refresh() {
    const version = ++renderVersion;
    const report = await send({ action: "status" });
    if (version !== renderVersion) return;
    state = report;
    progress.hidden = true;
    message.textContent = "";
    syncDetails.hidden = true;
    body.replaceChildren();
    navigation.replaceChildren();
    panes = new Map();
    if (desktop && state.unlocked) {
      for (const [id, label] of sections) {
        if (["groups", "members"].includes(id) && !state.profiles.length) continue;
        const pane = document.createElement("div");
        panes.set(id, pane);
        body.append(pane);
        const item = button(navigation, label, () => showSection(id));
        item.dataset.section = id;
      }
      showSection(panes.has(selectedSection) ? selectedSection : "profile");
    } else {
      selectedSection = "profile";
    }
    const profiles = section("Perfiles y dispositivo", "profile");
    if (!state.unlocked) {
      if (webLocal || deviceLocal) {
        try {
          await send({action:webLocal ? "openLocal" : "openDeviceProfiles"});
          if (version === renderVersion) await refresh();
          return;
        } catch (error) {
          text(profiles, error instanceof Error ? error.message : "No se pudieron abrir los perfiles locales.");
        }
      }
      const windows = desktop ? await windowsVault({ action: "status" }).catch(() => null) : null;
      if (version !== renderVersion) return;
      text(profiles, "La biblioteca de este equipo sigue disponible sin desbloquear las sesiones de la iglesia.");
      if (windows?.remembered) {
        button(profiles, "Desbloquear con Windows", async () => {
          await windowsVault({ action: "unlock" });
          await refresh();
        });
      } else if (windows && !windows.hasVault) {
        text(profiles, "Proyecta protege una nueva bóveda automáticamente con tu cuenta de Windows sin pedir clave local.");
        button(profiles, "Proteger con mi cuenta de Windows", async () => {
          await windowsVault({ action: "create" });
          await refresh();
        });
      }
      if (!windows || (windows.hasVault && !windows.remembered)) {
        const manual = profiles;
        text(manual, "La clave local (mínimo 12 caracteres) no es tu contraseña administrativa y nunca se envía al servidor. Conserva la clave para volver a abrir la bóveda cifrada.");
        const phrase = field(manual, "Clave local", "", "password");
        phrase.autocomplete = "off";
        let remember;
        if (windows) {
          const label = text(manual, "", "label");
          remember = document.createElement("input");
          remember.type = "checkbox";
          remember.checked = true;
          label.append(remember, " Asociar esta clave a mi cuenta de Windows");
        }
        button(manual, "Desbloquear / crear almacén", async () => {
          const value = phrase.value;
          phrase.value = "";
          if (remember?.checked) await windowsVault({ action: "remember", phrase: value });
          else {
            if (deviceLocal) await send({ action: "migrateDeviceProfiles", phrase: value });
            else {
              await send({ action: "unlock", phrase: value });
              if (webLocal) await send({ action: "migrateLocal" });
            }
          }
          await refresh();
        });
      }
      const support = document.createElement("details");
      text(support,"Recuperar cuenta con soporte","summary");
      profiles.append(support);
      text(support,"Esta operación cambia la contraseña de la cuenta en la nube; no desbloquea el almacén anterior.");
      const supportBase=field(support,"Servidor API HTTPS",DEFAULT_API_BASE);
      const supportUser=field(support,"Identificador de usuario");
      const supportWorkspace=field(support,"Identificador de iglesia");
      const supportCode=field(support,"Contraseña temporal de soporte","","password");
      const supportPassword=field(support,"Nueva contraseña definitiva","","password");
      supportCode.autocomplete="off";supportPassword.autocomplete="new-password";
      button(support,"Cambiar contraseña temporal",async()=>{
        const userId=supportUser.value.trim(),workspaceId=supportWorkspace.value.trim(),temporaryPassword=supportCode.value.trim(),password=supportPassword.value;
        if(!userId || !workspaceId || !/^\d{15}$/.test(temporaryPassword) || password.length<15) throw new Error("Introduce los identificadores, la clave temporal y una contraseña de al menos 15 caracteres.");
        supportCode.value="";supportPassword.value="";
        await send({action:"recoverTemporary",base:supportBase.value.trim() || DEFAULT_API_BASE,userId,workspaceId,temporaryPassword,password});
        message.textContent="Contraseña restablecida. Entra de nuevo como administrador.";
      });
      return;
    }
    button(profiles, "Usar solo este dispositivo", async () => {
      await send({ action: "localOnly" });
      await refresh();
      message.textContent = "Modo solo local. Abre un perfil para volver a conectar.";
      onChange?.().catch(() => {});
    });
    const hasProfiles = state.profiles.length > 0;
    if (!hasProfiles) {
      text(profiles, "No hay iglesias vinculadas. Usa una invitación para unirte o cierra este panel para trabajar en la biblioteca local.");
    }
    const profileControls = document.createElement("fieldset");
    profileControls.style.border = "0";
    profileControls.style.padding = "0";
    profileControls.style.margin = "0";
    profileControls.style.minWidth = "0";
    profileControls.hidden = !hasProfiles;
    profileControls.disabled = !hasProfiles;
    profiles.append(profileControls);
    const profile = select(
      profileControls,
      "Perfil",
      state.profiles.map((p) => [
        p.id,
        `${p.displayName} · ${p.workspaceName || p.workspaceId}${p.needsAuthentication ? " · vuelve a iniciar sesión" : ""}`,
      ]),
    );
    if (state.profiles.some((p) => p.id === state.active?.id)) {
      profile.value = state.active.id;
    }
    const band = select(profileControls, "Banda", [["", "Biblioteca de la iglesia"]]);
    function bands() {
      band.replaceChildren();
      for (const [id, name] of [
        ["", "Biblioteca de la iglesia"],
        ...(
          state.profiles.find((p) => p.id === profile.value)?.bands || []
        ).map((b) => [b.id, b.name]),
      ]) {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = name;
        band.append(option);
      }
    }
    const requireProfile = () => {
      if (!profile.value) throw new Error("Selecciona un perfil válido.");
      return profile.value;
    };
    let rosterCache = null;
    profile.onchange = () => {
      rosterCache = null;
      groupAdmin.hidden = true;
      adminSecurity.replaceChildren();
      recoveryCodes.replaceChildren();
      bands();
      showMembers();
    };
    band.onchange = showMembers;
    bands();
    band.value = state.active?.id === profile.value ? state.active.bandId || "" : "";
    button(profileControls, "Abrir perfil y banda", async () => {
      await send({
        action: "activate",
        id: requireProfile(),
        band: band.value || null,
      });
      if (desktop) selectedSection = "library";
      await refresh();
    });
    button(profileControls, "Actualizar bandas", async () => {
      await send({ action: "bands", id: requireProfile() });
      await refresh();
    });
    const groups = document.createElement("details");
    text(groups, "Grupos de alabanza e integrantes", "summary");
    (panes.get("groups") || profileControls).append(groups);
    if (desktop) groups.open = true;
    const groupAdmin = document.createElement("div");
    groupAdmin.hidden = true;
    groups.append(groupAdmin);
    const groupName = field(groupAdmin, "Nombre del grupo");
    button(groupAdmin, "Crear grupo (administración)", async () => {
      const id = requireProfile();
      const name = groupName.value.trim();
      if (!name || name.length > 100) throw new Error("Introduce un nombre de grupo válido.");
      const key = JSON.stringify([id, name]);
      if (!bandOperations.has(key)) bandOperations.set(key, crypto.randomUUID());
      await send({
        action: "account",
        id,
        operation: { kind: "createBand", name, operation: bandOperations.get(key) },
      });
      await send({ action: "bands", id });
      bandOperations.delete(key);
      await refresh();
    });
    const members = document.createElement("div");
    const roster = panes.get("members") || groups;
    roster.append(members);
    const churchMembers = document.createElement("div");
    roster.append(churchMembers);
    async function loadRoster() {
      rosterCache = await send({
        action: "account",
        id: requireProfile(),
        operation: { kind: "members" },
      });
      groupAdmin.hidden = !isChurchAdmin();
      showMembers();
      showChurchMembers();
    }
    const selectedUser = () => state.profiles.find((item) => item.id === profile.value)?.userId;
    const isChurchAdmin = () => rosterCache?.members?.some(member => member.userId === selectedUser() && member.role === "admin");
    button(roster, "Cargar integrantes y roles de la iglesia", loadRoster);
    const newMember = field(roster, "Nombre del nuevo integrante");
    button(roster, "Crear integrante", async () => {
      const name = newMember.value.trim();
      if (!name) throw new Error("Introduce el nombre del integrante.");
      const id=requireProfile(),key=JSON.stringify(["member",id,name]);
      if(!bandOperations.has(key))bandOperations.set(key,crypto.randomUUID());
      await send({action:"account",id,operation:{kind:"createMember",name,operation:bandOperations.get(key)}});
      bandOperations.delete(key);
      newMember.value = "";
      await loadRoster();
    });
    function showMembers() {
      members.replaceChildren();
      const selectedBand = state.profiles.find((p) => p.id === profile.value)
        ?.bands.find((item) => item.id === band.value);
      if (!selectedBand) return;
      const bandRoles = rosterCache?.bandMembers?.filter((m) => m.bandId === selectedBand.id) || [];
      const canManageGroup = isChurchAdmin() || bandRoles.some(role => role.userId === selectedUser() && role.role === "director");
      if (canManageGroup && rosterCache?.members?.length) {
        const available = rosterCache.members.filter(
          (m) => !(selectedBand.members || []).some((bm) => bm.userId === m.userId),
        );
        if (available.length) {
          const addSelect = select(
            members,
            "Añadir integrante de la iglesia al grupo",
            available.map((m) => [m.userId, `${m.displayName} (${m.role})`]),
          );
          button(members, "Añadir al grupo", async () => {
            await send({
              action: "account",
              id: requireProfile(),
              operation: { kind: "addBandMember", band: selectedBand.id, user: addSelect.value },
            });
            await send({ action: "bands", id: requireProfile() });
            await loadRoster();
          });
        }
      }
      for (const member of selectedBand.members || []) {
        const row = document.createElement("div");
        members.append(row);
        const roleInfo = bandRoles.find((r) => r.userId === member.userId);
        const explicitDirector = rosterCache?.singleAdmin && rosterCache.members.some(person=>person.userId===member.userId && person.role!=="admin");
        const isProtected = roleInfo ? (roleInfo.protected || roleInfo.role === "director") : false;
        text(row, `${member.displayName}${roleInfo ? ` · ${roleInfo.role}` : ""}`);
        if (isChurchAdmin() && roleInfo && !roleInfo.protected && roleInfo.role !== "director") {
          button(row, "Hacer director (admin)", async () => {
            if (!confirm(`¿Asignar la dirección de «${selectedBand.name}» a «${member.displayName}»?`)) return;
            await send({
              action: "account",
              id: requireProfile(),
              operation: {
                kind: "setBandMemberRole",
                band: selectedBand.id,
                user: member.userId,
                role: "director",
                expectedVersion: roleInfo.version,
              },
            });
            await loadRoster();
          });
        } else if (isChurchAdmin() && roleInfo?.role === "director" && (!roleInfo.protected || explicitDirector)) {
          button(row, "Quitar dirección (admin)", async () => {
            if (!confirm(`¿Retirar a «${member.displayName}» la dirección de «${selectedBand.name}»?`)) return;
            await send({
              action: "account",
              id: requireProfile(),
              operation: {
                kind: "setBandMemberRole",
                band: selectedBand.id,
                user: member.userId,
                role: "member",
                expectedVersion: roleInfo.version,
              },
            });
            await loadRoster();
          });
        }
        if (canManageGroup && !isProtected) {
          button(row, "Retirar del grupo", async () => {
            if (!confirm("¿Retirar este integrante del grupo?")) return;
            await send({
              action: "account",
              id: requireProfile(),
              operation: { kind: "removeBandMember", band: selectedBand.id, user: member.userId },
            });
            await send({ action: "bands", id: requireProfile() });
            await refresh();
          });
        }
      }
    }
    function showChurchMembers() {
      churchMembers.replaceChildren();
      if (!rosterCache?.members?.length) return;
      text(churchMembers, "Integrantes de la iglesia", "h4");
      if (rosterCache.singleAdmin && !isChurchAdmin()) {
        const succession = document.createElement("details");
        text(succession, "Aceptar relevo de administración", "summary");
        churchMembers.append(succession);
        const code = field(succession, "Código de relevo", "", "password");
        const password = field(succession, "Nueva contraseña de administración", "", "password");
        password.autocomplete = "new-password";
        button(succession, "Aceptar el cargo", async () => {
          if (!confirm("¿Aceptar la administración de esta iglesia y cerrar tus sesiones anteriores?")) return;
          const operation = { kind:"acceptSuccession", token: code.value.trim(), password: password.value };
          password.value = "";
          await send({ action:"account", id:requireProfile(), operation });
          code.value = "";
          message.textContent = "Relevo completado. Entra como administrador con tu nueva contraseña.";
        });
      }
      for (const person of rosterCache.members) {
        const row = document.createElement("div");
        churchMembers.append(row);
        text(row, `${person.displayName} · ${person.role}${person.isOwner ? " · propietario" : ""}`);
        if (isChurchAdmin() && !person.isOwner) {
          if (rosterCache.canOfferSuccession) {
            const output = document.createElement("div");
            row.append(output);
            button(row, "Proponer relevo", async () => {
              if (!confirm(`¿Proponer a «${person.displayName}» como nuevo administrador?`)) return;
              const issued = await send({action:"account",id:requireProfile(),operation:{kind:"offerSuccession",user:person.userId}});
              output.replaceChildren();
              const code = field(output,"Código de relevo (compartir en privado)",issued.token);
              code.readOnly = true;
            });
          }
          if (person.canInvite) {
            const output = document.createElement("div");
            button(row, "Generar invitación individual", () =>
              invitation({ kind: "inviteMember", user: person.userId }, output, person.displayName),
            );
            row.append(output);
          }
          const nameInput = field(row, `Nombre de ${person.displayName}`);
          nameInput.value = person.displayName;
          nameInput.maxLength = 100;
          const roleSelect = select(row, `Rol de ${person.displayName}`, [
            ["viewer", "Lector / miembro"],
            ["editor", "Editor"],
            ...(rosterCache.singleAdmin ? [] : [["admin", "Administrador"]]),
          ]);
          roleSelect.value = person.role;
          button(row, "Guardar cambios", async () => {
            const displayName = nameInput.value.trim();
            if (!displayName) throw new Error("Introduce un nombre válido para el integrante.");
            const roleChanged = roleSelect.value !== person.role;
            if (roleChanged && !confirm(`¿Cambiar el rol de «${person.displayName}» a «${roleSelect.selectedOptions[0].textContent}»?`)) return;
            const id = requireProfile();
            await send({
              action: "account",
              id,
              operation: {
                kind: "updateMember",
                user: person.userId,
                displayName,
                ...(roleChanged ? { role: roleSelect.value } : {}),
                expectedVersion: person.version,
              },
            });
            try { await send({ action: "bands", id }); } catch {}
            await loadRoster();
          });
          if (person.userId !== selectedUser()) {
            button(row, "Eliminar integrante", async () => {
              if (!confirm(`¿Eliminar a «${person.displayName}» de la iglesia?`)) return;
              const id = requireProfile();
              await send({
                action: "account",
                id,
                operation: { kind: "deleteMember", user: person.userId },
              });
              try { await send({ action: "bands", id }); } catch {}
              await loadRoster();
            });
          }
        }
      }
    }
    showMembers();
    const account = document.createElement("details");
    text(account, "Seguridad y sesiones", "summary");
    (panes.get("security") || profileControls).append(account);
    if (desktop) {
      account.open = true;
      account.hidden = !hasProfiles;
      groups.hidden = !hasProfiles;
    }
    const adminSecurity = document.createElement("div");
    const recoveryCodes = document.createElement("div");
    account.append(adminSecurity, recoveryCodes);
    button(account, "Consultar permisos de mi cuenta", async () => {
      const id = requireProfile();
      const actor = await send({action:"account", id, operation:{kind:"profile"}});
      if (profile.value !== id) return;
      adminSecurity.replaceChildren();
      recoveryCodes.replaceChildren();
      text(adminSecurity, `Rol en la iglesia: ${actor.role === "admin" ? "Administrador" : "Integrante"}`);
      if (actor.role !== "admin") return;
      const password = field(adminSecurity, "Contraseña administrativa (refuerzo de cinco minutos)", "", "password");
      password.autocomplete = "current-password";
      button(adminSecurity, "Reforzar sesión", async () => {
        const value = password.value;
        password.value = "";
        await send({action:"account", id, operation:{kind:"reinforce", password:value}});
        message.textContent = "Sesión reforzada temporalmente";
      });
      const nextPassword = field(adminSecurity, "Nueva contraseña administrativa", "", "password");
      nextPassword.autocomplete = "new-password";
      nextPassword.minLength = 15;
      button(adminSecurity, "Cambiar contraseña administrativa", async () => {
        if (nextPassword.value.length < 15) throw new Error("Usa al menos 15 caracteres.");
        if (!confirm("El cambio cerrará las sesiones de esta cuenta. ¿Continuar?")) return;
        const value = nextPassword.value;
        nextPassword.value = "";
        await send({action:"account", id, operation:{kind:"changePassword", password:value}});
        await send({action:"lock"});
        await refresh();
        message.textContent = "Contraseña cambiada. Vuelve a entrar como administrador.";
      });
      if (!actor.owner) return;
      const user = field(adminSecurity, "Identificador para recuperar la cuenta", actor.userId);
      user.readOnly = true;
      button(adminSecurity, "Generar códigos de recuperación", async () => {
        if (!confirm("Los códigos nuevos invalidan los anteriores. ¿Generarlos?")) return;
        const result = await send({action:"account", id, operation:{kind:"recoveryCodes"}});
        if (!Array.isArray(result.codes) || !result.codes.length) throw new Error("El servidor no devolvió códigos.");
        recoveryCodes.replaceChildren();
        const codes = document.createElement("details");
        text(codes, "Mostrar códigos de recuperación", "summary");
        const list = field(codes, "Códigos de un solo uso · guarda una copia fuera de esta aplicación", result.codes.join("\n"), "textarea");
        list.readOnly = true;
        recoveryCodes.append(codes);
      });
    });
    const devicesList = document.createElement("div");
    button(account, "Ver dispositivos revocables", async () => {
      const id = requireProfile();
      const result = await send({
        action: "account",
        id,
        operation: { kind: "sessions" },
      });
      if (profile.value !== id) return;
      devicesList.replaceChildren();
      for (const device of result.devices) {
        const row = document.createElement("div");
        devicesList.append(row);
        text(row, `${device.label}${device.current ? " · Este dispositivo" : ""}${device.revoked_at ? " · revocado" : ""}`);
        if (!device.revoked_at)
          button(row, "Revocar dispositivo", async () => {
            if (confirm(`¿Revocar todas las sesiones de «${device.label}»?`)) {
              await send({
                action: "account",
                id,
                operation: { kind: "revoke", device: device.id },
              });
              await refresh();
            }
          });
      }
    });
    account.append(devicesList);
    button(account, "Revocar sesión actual", async () => {
      if (
        confirm(
          "¿Revocar esta sesión en el servidor? Los borradores locales se conservan.",
        )
      ) {
        await send({
          action: "account",
          id: requireProfile(),
          operation: { kind: "revoke", device: null },
        });
        await send({ action: "lock" });
        await refresh();
      }
    });
    const inviteBox = document.createElement("div");
    const invitation = async (operation, outputBox = inviteBox, recipient) => {
      const id = requireProfile();
      const result = await send({
        action: "account",
        id,
        operation,
      });
      outputBox.replaceChildren();
      const currentBase = state.profiles.find((p) => p.id === id).base;
      const code = new URL(
        currentBase === DEFAULT_API_BASE ? DEFAULT_PWA_ORIGIN : currentBase,
      );
      code.hash = result.token;
      const output = field(
        outputBox,
        "Vínculo temporal de un uso (compartir en privado)",
        code.href,
        "password",
      );
      output.readOnly = true;
      button(outputBox, "Mostrar / ocultar vínculo", () => {
        output.type = output.type === "password" ? "text" : "password";
      });
      if (navigator.clipboard?.writeText) {
        button(outputBox, "Copiar código", async () => {
          await navigator.clipboard.writeText(code.href);
          message.textContent = "Código de vinculación copiado";
        });
      }
      try {
        const qr = await send({ action: "qr", text: code.href });
        if (qr?.svg) {
          const img = document.createElement("img");
          img.alt = "Código QR de vinculación temporal";
          img.src = `data:image/svg+xml;base64,${btoa(qr.svg)}`;
          img.style.width = "160px";
          img.style.height = "160px";
          outputBox.append(img);
        }
      } catch {
        /* QR rendering is optional on web targets without native SVG generator. */
      }
      text(outputBox, `Caduca: ${new Date(result.expiresAt).toLocaleString()}`);
      if (recipient && result.invitationId) {
        button(outputBox, "Revocar invitación", async () => {
          if (!confirm(`¿Revocar la invitación de «${recipient}»?`)) return;
          await send({
            action: "account",
            id,
            operation: { kind: "revokeInvitation", invitation: result.invitationId },
          });
          outputBox.replaceChildren();
          text(outputBox, "Invitación revocada");
        });
      }
    };
    button(account, "Vincular otro dispositivo a mi identidad", () =>
      invitation({ kind: "deviceLink" }),
    );
    account.append(inviteBox);
    const linking = document.createElement("details");
    text(linking, "Unirme con código o invitación", "summary");
    linking.open = !hasProfiles || Boolean(pendingInviteCode) || focusLink;
    (hasProfiles ? panes.get("devices") || profiles : profiles).append(linking);
    if (desktop) linking.open = true;
    text(linking, "Escanea el QR o pega el enlace para comprobar la invitación.");
    if (typeof onScanQr === "function") {
      const scanBtn = button(linking, "Escanear QR de invitación", async () => {
        dialog.close();
        await onScanQr();
      });
      scanBtn.className = "btn primary";
    }
    const code = field(
      linking,
      "Código de invitación o dispositivo",
      pendingInviteCode,
      pendingInviteCode ? "text" : "password",
    );
    code.autocomplete = "off";
    const shouldAutoInspect = pendingAutoInspect;
    pendingInviteCode = "";
    pendingAutoInspect = false;
    const profileChoices = document.createElement("div");
    profileChoices.className = "shared-profile-choices";
    const legacyFields = document.createElement("div");
    const inviteProfile = select(legacyFields, "Perfil existente", [["", "Crear identidad nueva"]]);
    legacyFields.append(profileChoices);
    linking.append(legacyFields);
    let individual = false;
    const renderProfileChoices = (list) => {
      profileChoices.replaceChildren();
      if (!list.length) return;
      text(profileChoices, "Perfiles creados disponibles (toca el tuyo):", "p");
      for (const item of list) {
        const choice = button(profileChoices, item.displayName, () => {
          inviteProfile.value = item.userId;
          name.value = item.displayName;
          for (const btn of profileChoices.querySelectorAll("button")) {
            const active = btn === choice;
            btn.className = active ? "btn primary" : "btn";
            btn.setAttribute("aria-pressed", String(active));
          }
        });
        choice.setAttribute("aria-pressed", String(inviteProfile.value === item.userId));
        if (inviteProfile.value === item.userId) choice.className = "btn primary";
      }
    };
    const inspectProfiles = async () => {
      const inputs = [code, base, token].map(input => input.value);
      const {server,secret}=parseInviteInput(code.value,base.value,token.value);
      const result=await send({action:"invitationProfiles",base:server,token:secret});
      if ([code, base, token].some((input, index) => input.value !== inputs[index])) return;
      individual = result.kind === "individual" || result.kind === "device";
      legacyFields.hidden = individual;
      inviteProfile.replaceChildren(new Option("Crear identidad nueva", ""));
      if (individual) {
        renderProfileChoices([]);
        message.textContent = result.kind === "device"
          ? "Vínculo de dispositivo válido. Puedes asociarlo al mismo perfil."
          : "Invitación individual válida. Confirma para incorporar este dispositivo.";
        return;
      }
      for (const p of result.profiles) inviteProfile.add(new Option(p.displayName,p.userId));
      renderProfileChoices(result.profiles);
      message.textContent = result.profiles.length
        ? `${result.profiles.length} perfil(es) disponibles en la iglesia: ${result.profiles.map(p => p.displayName).join(", ")}. Elige uno o crea identidad nueva.`
        : "No hay perfiles pendientes de asignar; puedes crear una identidad nueva.";
    };
    button(linking, "Comprobar invitación", inspectProfiles);
    if (!desktop && webLocal && typeof navigator !== "undefined" && /android/i.test(navigator.userAgent || "")) {
      button(linking, "Abrir en Proyecta Ensayo (app)", () => {
        const { server, secret } = parseInviteInput(code.value, base.value, token.value);
        const appUrl = new URL("proyecta://invite");
        appUrl.searchParams.set("invite", secret);
        if (server && server !== DEFAULT_API_BASE) appUrl.searchParams.set("api", server);
        window.location.href = appUrl.href;
      });
    }
    if (shouldAutoInspect && code.value.trim()) {
      queueMicrotask(() => { void safely(inspectProfiles)(); });
    }
    const identityLink = hasProfiles
      ? select(legacyFields, "Identidad al unirte", [
          ["", "Nueva identidad en este dispositivo"],
          ...state.profiles.map((p) => [
            p.id,
            `Unir a ${p.displayName} (${p.workspaceName || p.workspaceId})`,
          ]),
        ])
      : null;
    const advanced = document.createElement("details");
    text(advanced, "Configuración avanzada: servidor y token", "summary");
    linking.append(advanced);
    const base = field(
      advanced,
      "API HTTPS (terminada en /v1)",
      DEFAULT_API_BASE,
    );
    const token = field(
      advanced,
      "Invitación o vínculo de dispositivo",
      "",
      "password",
    );
    const name = field(legacyFields, "Nombre visible");
    const label = field(linking, "Nombre de este dispositivo", "Proyecta");
    for (const input of [code, base, token]) input.addEventListener("input", () => {
      individual = false;
      legacyFields.hidden = false;
      inviteProfile.replaceChildren(new Option("Crear identidad nueva", ""));
      renderProfileChoices([]);
      if (identityLink) identityLink.value = "";
    });
    inviteProfile.onchange = () => { if (inviteProfile.value) name.value=inviteProfile.selectedOptions[0].textContent || ""; };
    const linkBtn = button(linking, "Vincular", async () => {
      if (!individual && identityLink?.value && inviteProfile.value) throw new Error("Elige un perfil de la iglesia o una identidad vinculada, no ambos.");
      const invitation = code.value;
      const advancedToken = token.value;
      code.value = "";
      token.value = "";
      const { server, secret } = parseInviteInput(
        invitation,
        base.value,
        advancedToken,
      );
      await finishAuthentication({
        action: "link",
        base: server,
        token: secret,
        name: individual ? "" : name.value,
        label: label.value,
        ...(!individual && identityLink?.value ? { existingProfileId: identityLink.value } : {}),
        ...(!individual && inviteProfile.value ? { profileId: inviteProfile.value } : {}),
      });
    });
    linkBtn.className = "btn primary";
    if (focusLink) queueMicrotask(() => linking.scrollIntoView({ block: "nearest" }));
    const adminAccess = document.createElement("details");
    text(
      adminAccess,
      "Entrar como propietario o administrador",
      "summary",
    );
    profiles.append(adminAccess);
    if (hasProfiles) {
      const passwordAccess = document.createElement("details");
      profiles.append(passwordAccess);
      text(passwordAccess, "Iniciar sesión en un perfil que tiene contraseña", "summary");
      const profilePassword = field(passwordAccess, "Contraseña de este perfil", "", "password");
      profilePassword.autocomplete = "current-password";
      button(passwordAccess,"Iniciar sesión en el perfil seleccionado",async()=>{
        const password=profilePassword.value;
        profilePassword.value="";
        await finishAuthentication({action:"accountLogin",id:requireProfile(),password,label:"Proyecta"});
      });
    }
    const loginChurch = field(adminAccess, "Iglesia (nombre)");
    const loginDisplay = field(
      adminAccess,
      "Nombre visible (opcional si eres único administrador)",
    );
    const loginPassword = field(
      adminAccess,
      "Contraseña del administrador",
      "",
      "password",
    );
    loginPassword.autocomplete = "off";
    const loginLabel = field(
      adminAccess,
      "Dispositivo de administración",
      "Proyecta",
    );
    const loginAdvanced = document.createElement("details");
    text(loginAdvanced, "Configuración avanzada: servidor", "summary");
    adminAccess.append(loginAdvanced);
    const loginBase = field(
      loginAdvanced,
      "Servidor API de acceso",
      DEFAULT_API_BASE,
    );
    button(adminAccess, "Entrar como administrador", async () => {
      const pw = loginPassword.value;
      loginPassword.value = "";
      await finishAuthentication({
        action: "adminLogin",
        base: loginBase.value.trim() || DEFAULT_API_BASE,
        workspaceName: loginChurch.value.trim(),
        displayName: loginDisplay.value.trim(),
        password: pw,
        label: loginLabel.value.trim() || "Proyecta",
      });
    });
    const recover = document.createElement("details");
    text(recover, "Recuperar contraseña administrativa", "summary");
    (panes.get("security") || profiles).append(recover);
    text(recover, "El código es de un solo uso. Recuperar la contraseña revoca las sesiones de la cuenta y no concede autorización para crear iglesias.");
    const recoveryId = field(recover, "Identificador de recuperación");
    const recoveryCode = field(recover, "Código de recuperación", "", "password");
    recoveryCode.autocomplete = "off";
    const recoveryPassword = field(recover, "Nueva contraseña para recuperar la cuenta", "", "password");
    recoveryPassword.autocomplete = "new-password";
    recoveryPassword.minLength = 15;
    button(recover, "Restablecer con código", async () => {
      const userId = recoveryId.value.trim();
      const password = recoveryPassword.value;
      const code = recoveryCode.value.trim();
      if (!userId || !code || password.length < 15) throw new Error("Introduce el identificador, el código y una contraseña de al menos 15 caracteres.");
      recoveryPassword.value = "";
      recoveryCode.value = "";
      await send({action:"recoverAdminCode", base:loginBase.value.trim() || DEFAULT_API_BASE, userId, code, password});
      message.textContent = "Contraseña restablecida. Entra de nuevo como administrador.";
      if (desktop) showSection("profile");
    });
    text(recover, "Si soporte te dio una contraseña temporal, solicita también los identificadores de iglesia y usuario. No desbloquea la bóveda local.");
    const temporaryWorkspace = field(recover, "Identificador de iglesia");
    const temporaryCode = field(recover, "Contraseña temporal de soporte", "", "password");
    const temporaryPassword = field(recover, "Nueva contraseña definitiva", "", "password");
    temporaryCode.autocomplete = "off";
    temporaryPassword.autocomplete = "new-password";
    button(recover, "Cambiar contraseña temporal", async () => {
      const workspaceId = temporaryWorkspace.value.trim(), userId = recoveryId.value.trim();
      const temporary = temporaryCode.value.trim(), password = temporaryPassword.value;
      if (!workspaceId || !userId || !/^\d{15}$/.test(temporary) || password.length < 15) throw new Error("Introduce ambos identificadores, la clave temporal de 15 dígitos y una nueva contraseña de al menos 15 caracteres.");
      temporaryCode.value = ""; temporaryPassword.value = "";
      await send({action:"recoverTemporary",base:loginBase.value.trim() || DEFAULT_API_BASE,workspaceId,userId,temporaryPassword:temporary,password});
      message.textContent = "Contraseña restablecida. Entra de nuevo como administrador.";
      if (desktop) showSection("profile");
    });
    const createChurch = document.createElement("details");
    text(createChurch, "Crear iglesia adicional (autorización de plataforma)", "summary");
    (panes.get("advanced") || linking).append(createChurch);
    const churchBase = field(createChurch, "Servidor API de iglesia", DEFAULT_API_BASE);
    const platformToken = field(createChurch, "Token de plataforma", "", "password");
    platformToken.autocomplete = "off";
    const churchName = field(createChurch, "Nombre de la iglesia");
    const ownerName = field(createChurch, "Nombre visible del propietario");
    const ownerPassword = field(
      createChurch,
      "Contraseña administrativa (mín. 15 caracteres)",
      "",
      "password",
    );
    ownerPassword.autocomplete = "off";
    button(createChurch, "Crear iglesia autorizada", async () => {
      const secret = platformToken.value.trim();
      const pw = ownerPassword.value;
      platformToken.value = "";
      ownerPassword.value = "";
      await send({
        action: "createWorkspace",
        base: churchBase.value.trim() || DEFAULT_API_BASE,
        token: secret,
        workspaceName: churchName.value,
        name: ownerName.value,
        password: pw,
      });
      await refresh();
    });
    if (!state.active) {
      if (desktop) text(panes.get("library"), "Abre un perfil de iglesia para consultar su biblioteca y sincronización.");
      return;
    }
    updateSync(state.active);
    const sync = panes.get("library") || profiles;
    if (desktop) text(sync, "Estado de sincronización", "h3");
    button(sync, "Reconectar", async () => {
      await send({ action: "reconnect" });
      message.textContent = "Sincronización solicitada";
    });
    if (!desktop) button(profiles, "Actualizar vista", refresh);
    updateSync(state.active, true);
    try {
      [songs, publications, setlists, proposals, events] = await Promise.all(
        ["song", "setlist_publication", "setlist", "proposal", "event"].map(all),
      );
    } finally {
      if (version === renderVersion) {
        updateSync({ ...state.active, availableSongs: state.active.availableSongs ?? songs.filter(song => !song.deleted).length });
      }
    }
    if (version !== renderVersion) return;
    if (catalogActorScope !== state.active.scope) catalogActor = null;
    catalogActorScope = state.active.scope;
    let updatedActor;
    try { updatedActor = await send({action:"account",id:state.active.id,operation:{kind:"profile"}}); }
    catch { /* Keep the same scope's last capabilities while offline. */ }
    if (version !== renderVersion) return;
    if (updatedActor) catalogActor=updatedActor;
    const modernCatalog = catalogActor?.catalogPolicy === 2;
    const pending = section("Pendientes y conflictos");
    text(
      pending,
      "Los borradores se conservan incluso al elegir la versión remota. Un conflicto requiere decisión manual.",
    );
    for (const operation of state.active.pending) {
      const row = document.createElement("div");
      pending.append(row);
      text(row, `${operation.action} · ${operation.entityId}`);
      button(row, "Ver borrador pendiente", () =>
        text(
          row,
          operation.document.song?.slides
            ?.map((s) => s.chordsBody || s.body)
            .join("\n\n") ||
            operation.document.entries
              ?.map(
                (e, i) =>
                  `${i + 1}. ${songs.find((s) => s.id === e.songId)?.song.title || e.songId} · ${e.targetKey || "original"}`,
              )
              .join("\n") ||
            operation.document.name ||
            operation.document.music?.chords.map(line=>line.placements.map(chord=>chord.symbol).join(" ")).join("\n") ||
            operation.action,
          "pre",
        ),
      );
      if(state.active.needsAuthentication)continue;
      button(row, "Conservar remoto (retirar pendiente)", async () => {
        if (
          !confirm(
            "Se retira el envío pendiente. El borrador original se conserva.",
          )
        )
          return;
        await send({
          action: "resolve",
          scope: state.active.scope,
          id: operation.id,
          replacement: null,
          draft: {},
        });
        await refresh();
      });
      button(row, "Reenviar con revisión actual", async () => {
        if (operation.action === "catalog.variant.write") {
          const entry = songs.find(song=>song.id===operation.entityId && !song.deleted);
          if (!entry) throw new Error("La canción ya no está disponible.");
          const current = await send({action:"catalog",scope:state.active.scope,song:entry.id,query:{kind:"variants"}});
          if (current.offline) throw new Error("Conecta para revisar la última revisión.");
          await catalogMusic(entry,operation);
          return;
        }
        if (operation.action.startsWith("catalog.")) throw new Error("Revisa el estado actual y crea una nueva operación desde el cancionero.");
        const remote = (
          operation.action.startsWith("setlist.")
            ? setlists
            : operation.action.startsWith("event.")
              ? events
              : songs
        ).find(
          (s) =>
            s.id === operation.entityId || s.id === operation.document.song?.id,
        );
        if (!remote)
          throw new Error(
            "No hay revisión remota para rebasar; conserva el borrador y revisa la biblioteca.",
          );
        if (
          !confirm(
            "Reenviar tu borrador sobre la revisión remota descargada. Revisa antes ambas versiones en la biblioteca.",
          )
        )
          return;
        const replacement = {
          ...operation,
          id: crypto.randomUUID(),
          baseVersion: remote.version,
        };
        if (operation.action === "song.propose" || operation.action === "song.sync") {
          if (operation.action === "song.propose") replacement.entityId = crypto.randomUUID();
          replacement.document = {
            ...operation.document,
            baseRevision: remote.revision,
          };
        }
        await send({
          action: "resolve",
          scope: state.active.scope,
          id: operation.id,
          replacement,
          draft: replacement.document,
        });
        await refresh();
      });
    }
    const catalog = section("Cancionero oficial y papelera");
    for (const entry of songs) {
      const row = document.createElement("div");
      catalog.append(row);
      text(
        row,
        `${entry.song?.title || entry.id} · r${entry.revision}${entry.deleted ? " · Papelera" : ""}`,
      );
      button(row, "Leer / tonalidad personal", () => readSong(entry.song));
      if (!entry.deleted) button(row, "Variantes y tono por cantante", () => catalogMusic(entry));
      if (!modernCatalog) button(row, "Proponer edición", () => compose(entry));
      if (!modernCatalog || catalogActor.role==="admin" || (!entry.deleted && catalogActor.catalogProjector)) button(row, entry.deleted ? "Restaurar" : "Enviar a papelera", async () => {
        let document={};
        if(modernCatalog && catalogActor.role!=="admin"){
          const current=await send({action:"catalog",scope:state.active.scope,song:entry.id,query:{kind:"song"}});
          if(current.creatorUserId!==catalogActor.userId)throw new Error("Solo puedes retirar una canción de tu autoría.");
          if(!confirm(`¿Enviar a papelera «${entry.song.title}»?`))return;
          document={confirmed:true};
        }
        return queue(
          entry.deleted ? "song.restore" : "song.trash",
          entry.id,
          entry.version,
          document,
        );
      });
    }
    if(!modernCatalog)button(catalog, "Nueva propuesta", () => compose());
    else if(catalogActor.role==="admin" || catalogActor.catalogProjector)
      button(catalog,"Publicar canción nueva",()=>compose(null,null,true));
    if(modernCatalog && catalogActor.role==="admin") button(catalog,"Gestionar proyeccionistas",async()=>{
      const scope=state.active.scope;
      const roster=await send({action:"account",id:state.active.id,operation:{kind:"members"}});
      const roles=section("Permisos de proyección");
      for(const member of roster.members.filter(member=>member.role!=="admin")){
        button(roles,`${member.catalogProjector?"Retirar":"Conceder"} permiso · ${member.displayName}`,
          ()=>queue("catalog.projector",member.userId,member.catalogProjectorVersion,{enabled:!member.catalogProjector},scope));
      }
    });
    const decisions = await all("proposal_decision");
    const review = section("Propuestas");
    for (const p of proposals) {
      const row = document.createElement("div");
      review.append(row);
      text(
        row,
        `${p.song.title} · ${decisions.find((d) => d.id === p.id)?.decision || "pendiente"}`,
      );
      text(
        row,
        p.song.slides.map((s) => s.chordsBody || s.body).join("\n\n"),
        "pre",
      );
      if (modernCatalog && catalogActor.role==="admin" && !decisions.some(d=>d.id===p.id))
        button(row,"Revisar como nueva edición",()=>compose(songs.find(song=>song.id===p.songId),{
          id:crypto.randomUUID(),draft:{title:p.song.title,key:p.song.key,chart:p.song.slides.map(s=>s.chordsBody||s.body).join("\n\n")},
        },true));
      if (!modernCatalog && !decisions.some((d) => d.id === p.id))
        for (const [decision, title] of [
          ["approve", "Aprobar"],
          ["reject", "Rechazar"],
          ["return", "Devolver"],
        ])
          button(row, title, async () => {
            const autoApprove =
              decision === "approve" &&
              confirm(
                "¿Confirmar autoaprobación explícita si esta propuesta es tuya? Requiere autorización administrativa.",
              );
            await queue("proposal.decide", p.id, 1, { decision, autoApprove });
          });
    }
    const drafts = section("Borradores recuperables");
    for (const record of await allDrafts()) {
      if (record.draft.editor === "song")
        button(drafts, `Recuperar: ${record.draft.title || "Sin título"}`, () =>
          compose(null, record, modernCatalog),
        );
      else if (record.draft.queuedOperation?.action === "setlist.write")
        button(
          drafts,
          `Recuperar copia de repertorio: ${record.draft.name}`,
          () =>
            editSetlist({
              ...record.draft.queuedOperation.document,
              id: crypto.randomUUID(),
              version: 0,
            }),
        );
      else if (record.draft.song)
        button(drafts, `Recuperar propuesta: ${record.draft.song.title}`, () =>
          compose(null, {
            id: crypto.randomUUID(),
            draft: {
              editor: "song",
              title: record.draft.song.title,
              key: record.draft.song.key,
              chart: record.draft.song.slides
                .map((s) => s.chordsBody || s.body)
                .join("\n\n"),
              source: songs.find((s) => s.id === record.draft.song.id),
            },
          }, modernCatalog),
        );
      else if(record.draft.music){
        const preserved=document.createElement("details");
        drafts.append(preserved);
        text(preserved,`Variante conservada · ${record.draft.music.key || "Sin tonalidad"}`,"summary");
        for(const row of record.draft.music.chords||[])text(preserved,
          row.placements.map(chord=>`${chord.offset}:${chord.symbol}`).join(", "),"pre");
      }
      else
        text(drafts, record.draft.name || "Borrador de operación conservado");
    }
    if (state.active.bandId || catalogActor?.role === "admin") {
      if (state.active.bandId) repertoires();
      const [events, setlists, performances, perfVoids, draftsRows] = await Promise.all([
        state.active.bandId ? all("event") : Promise.resolve([]),
        state.active.bandId ? all("setlist") : Promise.resolve([]),
        state.active.bandId ? all("performance") : Promise.resolve([]),
        state.active.bandId ? all("performance_void") : Promise.resolve([]),
        allDrafts(),
      ]);
      let roster = null;
      try {
        roster = await send({ action: "account", id: state.active.id, operation: { kind: "members" } });
      } catch { /* Offline preserves cached member/singer names. */ }
      await renderWebHistoryPanel({
        host: panes.get("library") || body,
        state,
        songs,
        events,
        publications,
        setlists,
        performances,
        perfVoids,
        drafts: draftsRows,
        roster,
        send,
        queue,
        refresh,
        helpers: { section, field, button, select, text },
      });
    }
    const published = section("Repertorios publicados");
    text(
      published,
      "Las nuevas revisiones no sustituyen el servicio abierto. Cada revisión se abre explícitamente.",
    );
    for (const p of publications) {
      const row = document.createElement("div");
      published.append(row);
      text(row, `${p.name} · revisión ${p.revision}`);
      for (const entry of p.entries)
        button(
          row,
          `${entry.position + 1}. ${entry.song.title} · ${entry.targetKey || entry.song.key}`,
          () => readSong(entry.song, entry.targetKey),
        );
      if (openPublication)
        button(row, "Abrir copia estable", async () => {
          if (
            !confirm(
              "Abrir esta revisión como servicio local. No se permite mientras hay directo activo.",
            )
          )
            return;
          await openPublication(p.id);
          dialog.close();
        });
    }
  }
  async function catalogMusic(entry, recovery = null) {
    const active = state.active;
    const profile = state.profiles.find(item => item.id === active.id);
    if (!profile?.userId) throw new Error("No hay integrante activo");
    const read = query => send({action:"catalog",scope:active.scope,song:entry.id,query});
    const [detail, first, ownKey] = await Promise.all([
      read({kind:"song"}), read({kind:"variants"}), read({kind:"singerKey",singer:profile.userId}),
    ]);
    if (state.active?.scope !== active.scope) throw new Error("El perfil cambió");
    const panel = section(entry.song.title);
    text(panel, detail.offline || first.offline ? "Copia sin conexión · solo tu variante guardada" : "Composición original y variantes autorizadas");
    button(panel, "Leer composición original", () => readSong(detail.song));
    if(detail.originalMusic && detail.originalMusic.structureRevision!==detail.structure?.revision){
      const previous=document.createElement("details");
      panel.append(previous);
      text(previous,"Arreglo original anterior · revisar tras el cambio de letra","summary");
      const music=detail.originalMusic.music;
      if(music.key)text(previous,`Tono original: ${music.key}`);
      if(typeof music.chords==="string" && music.chords)text(previous,music.chords,"pre");
      for(const row of music.sections||[])text(previous,row.chart,"pre");
      if(Array.isArray(music.chords))for(const row of music.chords)text(previous,
        row.placements.map(chord=>`${chord.offset}:${chord.symbol}`).join(", "),"pre");
    }
    if(ownKey.targetKey) button(panel,"Leer original en mi tono",()=>readSong(detail.song,ownKey.targetKey));
    if(detail.canEdit) button(panel,"Editar letra y estructura",()=>editCatalogLyrics(detail,active.scope));
    if(detail.canAdopt) button(panel,"Editar composición original",()=>compose(detail,null,true));
    const preference = field(panel, "Mi tono preferido para esta canción", ownKey.targetKey ?? "");
    button(panel, "Guardar mi tono preferido", async () => {
      if (!preference.value.trim()) throw new Error("Introduce una tonalidad");
      await queue("catalog.singer-key.write",entry.id,ownKey.version,{singerId:profile.userId,targetKey:preference.value.trim()},active.scope);
    });
    const chooseSinger = button(panel, "Consultar otro cantante", async () => {
      const roster = await send({action:"account",id:active.id,operation:{kind:"members"}});
      const choices = (roster.members || []).filter(member => member.userId!==profile.userId);
      if (!choices.length) {text(panel,"No hay otros cantantes disponibles.");return;}
      const picker = select(panel,"Cantante",choices.map(member => [member.userId,member.displayName]));
      button(panel,"Consultar tono guardado",async () => {
        const singer=picker.value;
        const saved=await read({kind:"singerKey",singer});
        text(panel,saved.targetKey ? `Tono guardado: ${saved.targetKey}` : "Sin tono guardado");
        const director=(roster.bandMembers||[]).some(group=>group.userId===profile.userId && group.role==="director"
          && roster.bandMembers.some(member=>member.bandId===group.bandId && member.userId===singer));
        if (detail.canAdopt || director) {
          const value=field(panel,"Tono para el cantante",saved.targetKey??"");
          button(panel,"Guardar tono del cantante",()=>queue("catalog.singer-key.write",entry.id,saved.version,{singerId:singer,targetKey:value.value.trim()},active.scope));
        }
      });
      chooseSinger.remove();
    });
    if (ownKey.offline) chooseSinger.remove();
    if (!detail.structure) {
      text(panel, "Esta canción conserva el formato anterior y todavía no tiene líneas identificadas.");
      if (detail.canEdit && !detail.offline) button(panel,"Habilitar variantes para esta canción",()=>queue(
        "song.sync",entry.id,detail.version,{song:detail.song,baseRevision:detail.revision,sections:newSections(detail.song)},active.scope,
      ));
      return;
    }
    const lines = detail.structure.sections.flatMap(section => section.lines);
    const mine = first.own;
    const renderVariant = variant => send({
      action:"variantView",song:detail.song,sections:detail.structure.sections,
      baseSections:variant.baseSections || detail.structure.sections,music:variant.music,
    });
    const variants = section("Arreglos disponibles");
    const show = page => {
      for (const variant of [...(page.own?[page.own]:[]),...page.variants.filter(variant=>variant.authorUserId!==profile.userId)]) {
        const row = document.createElement("details");
        variants.append(row);
        text(row, `${variant.authorUserId === profile.userId ? "Mi variante" : variant.authorName} · ${variant.music.key || "Sin tonalidad"}`,"summary");
        const old = variant.structureRevision !== detail.structure.revision;
        if (old) text(row,"La letra cambió. Los acordes originales se conservan; revisa su ubicación antes de adoptar.");
        button(row,"Leer variante",async()=>{
          const view=await renderVariant(variant);
          if(view.needsReview.length)text(row,`${view.needsReview.length} líneas con acordes requieren reasignación.`);
          await readSong(view.song);
        });
        const byId=new Map(lines.map(line=>[line.id,line.text]));
        for(const line of variant.music.chords) text(row,
          `${old ? "Anclaje de la revisión anterior" : byId.get(line.lineId)}: ${line.placements.map(chord=>`${chord.symbol} (posición ${chord.offset})`).join(", ")}`);
        if (variant.authorUserId === profile.userId) continue;
        button(row,"Copiar a mi variante",async()=>{
          if (mine && !confirm("¿Crear una revisión de tu variante con este arreglo? Tu revisión anterior se conserva."))return;
          await queue("catalog.variant.copy",entry.id,mine?.revision??0,{authorUserId:variant.authorUserId,revision:variant.revision,replace:Boolean(mine)},active.scope);
        });
        if (detail.canAdopt && !old) button(row,"Adoptar en el original",async()=>{
          if (!confirm(`Se actualizarán los acordes, su posición y el tono (${variant.music.key || "sin tonalidad"}). No cambiarán letra, tempo ni compás. ¿Adoptar?`))return;
          await queue("catalog.variant.adopt",entry.id,detail.version,{authorUserId:variant.authorUserId,revision:variant.revision,confirmed:true},active.scope);
        });
      }
      if (page.next) {
        const more=button(variants,"Ver más variantes",async()=>{const next=await read({kind:"variants",after:page.next});more.remove();show(next);});
      }
    };
    show(first);
    if(mine && !first.offline) button(panel,"Permitir a un administrador consultar mi variante",async()=>{
      const roster=await send({action:"account",id:active.id,operation:{kind:"members"}});
      const sharing=section("Permisos de mi variante");
      for(const administrator of roster.members.filter(member=>member.role==="admin" && member.userId!==profile.userId)){
        const grant=first.grants?.find(item=>item.adminUserId===administrator.userId);
        button(sharing,`${grant?.granted?"Retirar acceso":"Dar acceso"} · ${administrator.displayName}`,()=>queue(
          "catalog.variant.grant",entry.id,grant?.version??0,{adminUserId:administrator.userId,granted:!grant?.granted},active.scope,
        ));
      }
    });
    const edit = async () => {
      const editor=section("Editar mi variante");
      const old=mine?.structureRevision!==detail.structure.revision;
      const recovered=recovery?.document?.structureRevision===detail.structure.revision;
      const initial=recovered ? recovery.document.music : mine?.music;
      if(mine && old && !recovered)text(editor,"Los acordes anteriores siguen conservados arriba. Reasigna aquí los que quieras usar en esta revisión.");
      const key=field(editor,"Tonalidad de mi variante",initial?.key || "");
      let existing=!old || recovered ? initial?.chords || [] : [];
      if(old && mine?.baseSections && !recovered){
        const view=await renderVariant(mine);
        const review=new Set(view.needsReview.map(chord=>chord.lineId));
        existing=mine.music.chords.filter(chord=>!review.has(chord.lineId));
      }
      const entries=new Map(existing.map(chord=>[chord.lineId,chord.placements]));
      const linePicker=select(editor,"Línea",lines.map((line,i)=>[line.id,`${i+1}. ${line.text}`]));
      const positions=field(editor,"Acordes de esta línea (posición:acorde, separados por comas)","","text");
      let selected=linePicker.value;
      const fill=()=>{positions.value=(entries.get(selected)||[]).map(chord=>`${chord.offset}:${chord.symbol}`).join(", ");};
      const capture=()=>{
        const length=Array.from(lines.find(line=>line.id===selected).text).length;
        const placements=positions.value.trim()?positions.value.split(",").map(token=>{
          const match=token.trim().match(/^(\d+):(.+)$/);
          if(!match || Number(match[1])>length)throw new Error(`Usa posiciones entre 0 y ${length}, por ejemplo 0:Cmaj9/E`);
          return {offset:Number(match[1]),symbol:match[2].trim()};
        }).sort((a,b)=>a.offset-b.offset):[];
        entries.set(selected,placements);
      };
      linePicker.onchange=()=>{
        try {capture();selected=linePicker.value;fill();}
        catch(error){linePicker.value=selected;showError(error);}
      };
      fill();
      button(editor,"Guardar mi variante",async()=>{
        capture();
        const document={structureRevision:detail.structure.revision,
          music:{key:key.value.trim(),chords:[...entries].filter(([,placements])=>placements.length).map(([lineId,placements])=>({lineId,placements}))}};
        if(!recovery)return queue("catalog.variant.write",entry.id,mine?.revision??0,document,active.scope);
        const replacement={id:crypto.randomUUID(),action:recovery.action,entityId:entry.id,baseVersion:mine?.revision??0,document};
        await send({action:"resolve",scope:active.scope,id:recovery.id,replacement,draft:{...document,queuedOperation:replacement}});
        await refresh();
      });
      editor.scrollIntoView({block:"nearest"});
    };
    if(recovery)await edit();
    else button(panel,mine?"Editar mi variante":"Crear mi variante",edit);
    panel.scrollIntoView({block:"nearest"});
  }

  function newSections(song) {
    return song.slides.map(slide=>({id:slide.id,label:slide.label||"",lines:slide.body.split("\n").map(text=>({id:crypto.randomUUID(),text}))}));
  }

  function editCatalogLyrics(detail,scope) {
    const panel=section("Letra y estructura compartidas");
    const title=field(panel,"Título",detail.song.title);
    const rows=document.createElement("div");
    panel.append(rows);
    const identity=new Map(detail.structure?.sections.map(section=>[section.id,section]) || []);
    const addSlide=slide=>{
      const row=document.createElement("section");
      rows.append(row);
      const label=field(row,"Nombre de sección",slide.label||"");
      const lines=document.createElement("div");
      row.append(lines);
      const addLine=line=>{
        const item=document.createElement("div");
        lines.append(item);
        const lyric=field(item,"Línea de letra",line.text);
        item.catalogLine=()=>({id:line.id,text:lyric.value});
        button(item,"Subir línea",()=>{if(item.previousElementSibling)lines.insertBefore(item,item.previousElementSibling);});
        button(item,"Bajar línea",()=>{if(item.nextElementSibling)lines.insertBefore(item.nextElementSibling,item);});
        button(item,"Quitar línea",()=>item.remove());
      };
      const known=identity.get(slide.id);
      (known?.lines || slide.body.split("\n").map(text=>({id:crypto.randomUUID(),text}))).forEach(addLine);
      row.catalogSection=()=>({id:slide.id,label:label.value,lines:[...lines.children].map(item=>item.catalogLine())});
      row.catalogSlide=()=>{
        const section=row.catalogSection(),body=section.lines.map(line=>line.text).join("\n");
        return {...slide,label:section.label,body,chordsBody:slide.body!==body?"":slide.chordsBody};
      };
      button(row,"Añadir línea",()=>addLine({id:crypto.randomUUID(),text:""}));
      button(row,"Subir sección",()=>{if(row.previousElementSibling)rows.insertBefore(row,row.previousElementSibling);});
      button(row,"Bajar sección",()=>{if(row.nextElementSibling)rows.insertBefore(row.nextElementSibling,row);});
      button(row,"Quitar sección",()=>row.remove());
    };
    detail.song.slides.forEach(addSlide);
    button(panel,"Añadir sección",()=>addSlide({id:crypto.randomUUID(),label:"",body:"",imagePath:null,chordsBody:""}));
    button(panel,"Guardar para publicar",()=>{
      const song={...detail.song,title:title.value,slides:[...rows.children].map(row=>row.catalogSlide())};
      const sections=[...rows.children].map(row=>row.catalogSection());
      return queue("song.sync",detail.id,detail.version,{song,sections,baseRevision:detail.revision,lyricsOnly:true},scope);
    });
    panel.scrollIntoView({block:"nearest"});
  }

  function compose(source, recovered, catalog = false) {
    const editorScope = state.active.scope;
    const editor = section(catalog ? "Edición del catálogo" : "Propuesta de canción");
    const saved = recovered?.draft;
    draftId = recovered?.id || crypto.randomUUID();
    const currentId = draftId;
    const title = field(
      editor,
      "Título",
      saved?.title || source?.song.title || "",
    );
    const key = field(
      editor,
      "Tonalidad",
      saved?.key || source?.song.key || "",
    );
    const chart = field(
      editor,
      "Letra y acordes ChordPro",
      saved?.chart ||
        (!catalog && source?.song.chords) ||
        source?.song.slides.map((s) => s.chordsBody || s.body).join("\n\n") ||
        "",
      "textarea",
    );
    if(catalog && catalogActor?.role!=="admin"){
      key.readOnly=true;
      key.value="";
      chart.parentElement.firstChild.textContent="Letra sin acordes";
    }
    const draft = () => ({
      editor: "song",
      title: title.value,
      key: key.value,
      chart: chart.value,
      source: source || saved?.source || null,
    });
    // Serialize local autosaves so fast typing cannot commit an older draft last.
    let saving = Promise.resolve();
    const remember = () => {
      const value = draft();
      saving = saving
        .then(() =>
          send({
            action: "saveDraft",
            scope: editorScope,
            id: currentId,
            draft: value,
          }),
        )
        .catch((error) => {
          showError(error);
        });
    };
    for (const input of [title, key, chart])
      input.addEventListener("input", remember);
    button(editor, "Guardar borrador sin enviar", async () => {
      await saving;
      await send({
        action: "saveDraft",
        scope: editorScope,
        id: currentId,
        draft: draft(),
      });
      message.textContent = "Borrador conservado localmente";
    });
    button(editor, catalog ? "Guardar para publicar" : "Enviar propuesta", async () => {
      await saving;
      const original = source || saved?.source;
      await send({
        action: "saveDraft",
        scope: editorScope,
        id: currentId,
        draft: draft(),
      });
      const song = await send({
        action: "prepareSong",
        title: title.value,
        key: key.value,
        chart: chart.value,
        id: original?.id || null,
        original: original?.song || null,
      });
      if(catalog){
        if(catalogActor?.role!=="admin"){
          for(const slide of song.slides)slide.chordsBody="";
          song.chords="";song.bpm=null;song.timeSignature="";song.sourceFormat=null;
        }
        if(original?.structure && !saved){
          const previous=original.song.slides;
          if(previous.length!==song.slides.length || previous.some((slide,i)=>slide.body!==song.slides[i].body))
            throw new Error("La composición no puede cambiar la letra. Usa Editar letra y estructura.");
          song.slides=song.slides.map((slide,i)=>({...previous[i],chordsBody:slide.chordsBody}));
          song.chords="";
        }
        await queue("song.sync",song.id,original?.version||0,
          {song,sections:original?.structure?.sections||newSections(song),baseRevision:original?.revision||null},editorScope);
      }else await queue("song.propose",crypto.randomUUID(),original?.version||0,
        {song,baseRevision:original?.revision||null},editorScope);
    });
    editor.scrollIntoView({ block: "nearest" });
  }
  function repertoires() {
    const panel = section("Repertorios borrador");
    for (const setlist of setlists) {
      const row = document.createElement("div");
      panel.append(row);
      text(row, `${setlist.name} · versión ${setlist.version}`);
      button(row, "Editar orden, repeticiones y tonos", () =>
        editSetlist(setlist),
      );
      if(catalogActor?.catalogPolicy===2)for(const entry of setlist.entries||[]){
        if(entry.singerId!==catalogActor.userId)continue;
        const title=songs.find(song=>song.id===entry.songId)?.song.title || entry.songId;
        button(row,`Elegir mi tono · ${title}`,()=>{
          const scope=state.active.scope,bandId=state.active.bandId;
          const panel=section(`Tono de esta aparición · ${title}`);
          const tone=field(panel,"Tono de esta aparición",entry.targetKey||"");
          button(panel,"Usar mi preferencia como punto de partida",async()=>{
            const preferred=await send({action:"catalog",scope,song:entry.songId,query:{kind:"singerKey",singer:catalogActor.userId}});
            if(preferred.targetKey)tone.value=preferred.targetKey;
            else text(panel,"No hay tono preferido guardado para esta canción.");
          });
          button(panel,"Guardar tono de esta aparición",()=>queue("setlist.singer-key",setlist.id,setlist.version,
            {bandId,entryId:entry.id,targetKey:tone.value.trim()||null},scope));
        });
      }
      button(row, "Publicar revisión", () => {
        if (!setlist.entries?.length) {
          throw new Error("Añade al menos una canción antes de publicar.");
        }
        if (setlist.entries.some((e) => e.proposalId)) {
          throw new Error("Sustituye las propuestas pendientes por revisiones del catálogo antes de publicar.");
        }
        return queue("setlist.publish", setlist.id, setlist.version, {
          bandId: state.active.bandId,
        });
      });
    }
    button(panel, "Nuevo repertorio", () => editSetlist());
  }
  function editSetlist(existing) {
    const panel = section("Editar repertorio");
    const name = field(panel, "Nombre", existing?.name || "");
    const date = field(panel, "Fecha", existing?.date || "", "date");
    const song = select(
      panel,
      "Canción oficial",
      songs.filter((s) => !s.deleted).map((s) => [s.id, s.song.title]),
    );
    let entries = structuredClone(existing?.entries || []);
    const modern=catalogActor?.catalogPolicy===2;
    const profile=state.profiles.find(item=>item.id===state.active.id);
    const group=profile?.bands?.find(item=>item.id===state.active.bandId);
    const canChooseSinger=catalogActor?.role==="admin" || group?.myRole==="director";
    const rows = document.createElement("div");
    panel.append(rows);
    const draw = () => {
      rows.replaceChildren();
      entries.forEach((entry, index) => {
        const row = document.createElement("div");
        rows.append(row);
        text(
          row,
          `${index + 1}. ${songs.find((s) => s.id === entry.songId)?.song.title || entry.songId} · r${entry.revision}`,
        );
        const key = field(
          row,
          modern?"Tono de esta aparición":"Tono global fijado (director/admin)",
          entry.targetKey || "",
        );
        key.oninput = () => {
          entry.targetKey = key.value || null;
        };
        if(modern){
          key.readOnly=!canChooseSinger;
          if(canChooseSinger){
            const singer=select(row,"Cantante que elige el tono",[["","Sin asignar"],...(group?.members||[]).map(member=>[member.userId,member.displayName])]);
            singer.value=entry.singerId||"";
            singer.onchange=()=>{entry.singerId=singer.value||null;};
          }
        }
        button(row, "Subir", () => {
          if (index) {
            [entries[index - 1], entries[index]] = [
              entries[index],
              entries[index - 1],
            ];
            draw();
          }
        });
        button(row, "Repetir", () => {
          entries.splice(index + 1, 0, { ...entry, id: crypto.randomUUID() });
          draw();
        });
        button(row, "Quitar", () => {
          entries.splice(index, 1);
          draw();
        });
      });
    };
    draw();
    button(panel, "Añadir canción", () => {
      const value = songs.find((s) => s.id === song.value);
      if (value) {
        entries.push({
          id: crypto.randomUUID(),
          songId: value.id,
          revision: value.revision,
          proposalId: null,
          targetKey: null,
        });
        draw();
      }
    });
    if(!modern){
    const proposal = select(
      panel,
      "Propuesta para ensayo (no publicable hasta aprobación)",
      proposals.map((p) => [p.id, p.song.title]),
    );
    button(panel, "Añadir propuesta al borrador", () => {
      const value = proposals.find((p) => p.id === proposal.value);
      if (value) {
        entries.push({
          id: crypto.randomUUID(),
          songId: value.songId,
          revision: null,
          proposalId: value.id,
          targetKey: null,
        });
        draw();
      }
    });
    }
    button(panel, "Guardar repertorio", () =>
      queue(
        "setlist.write",
        existing?.id || crypto.randomUUID(),
        existing?.version || 0,
        {
          bandId: state.active.bandId,
          name: name.value,
          date: date.value,
          entries,
        },
      ),
    );
  }
  async function readSong(song, targetKey = null) {
    const scope = state.active.scope;
    const panel = section(`Lectura · ${song.title}`);
    const preference = (await allDrafts()).find(
      (r) => r.draft.editor === "personalTone" && r.draft.songId === song.id,
    );
    const offset = select(
      panel,
      "Tono personal, no modifica el tono global",
      Array.from({ length: 25 }, (_, i) => [
        String(i - 12),
        `${i - 12} semitonos`,
      ]),
    );
    offset.value = String(preference?.draft.semitones || 0);
    const chart = text(panel, "", "pre");
    const draw = async () => {
      const view = await send({
        action: "personalView",
        song,
        targetKey,
        semitones: Number(offset.value),
      });
      chart.textContent = `${view.key}\n\n${view.chords || view.slides.map((s) => s.chordsBody || s.body).join("\n\n")}`;
    };
    offset.onchange = safely(draw);
    await draw();
    button(panel, "Guardar solo mi tono", async () => {
      await send({
        action: "saveDraft",
        scope,
        id: song.id,
        draft: {
          editor: "personalTone",
          songId: song.id,
          semitones: Number(offset.value),
        },
      });
      message.textContent =
        "Tonalidad personal guardada en este perfil y banda, sin envío global";
    });
    panel.scrollIntoView({ block: "nearest" });
  }
  async function eventPanel() {
    const panel = section("Eventos e interpretaciones");
    const profile = state.profiles.find((p) => p.id === state.active.id);
    const people =
      profile.bands.find((b) => b.id === state.active.bandId)?.members || [];
    const participantFields = (parent, confirmSingers = false) => {
      const rows = people.map(person=>{
        const part=field(parent,`${person.displayName} · instrumento/parte (vacío para no participar)`);
        const singer=confirmSingers?field(parent,`${person.displayName} · cantó`,"","checkbox"):null;
        return {person,part,singer};
      });
      return () =>
        rows
          .filter((r) => r.part.value.trim() || r.singer?.checked)
          .map((r) => ({ userId: r.person.userId, part: r.part.value.trim() || "Voz", sang:Boolean(r.singer?.checked) }));
    };
    button(panel, "Nuevo evento", () => {
      const editor = section("Preparar evento");
      const name = field(editor, "Nombre del evento");
      const kind = select(editor, "Tipo", [
        ["rehearsal", "Ensayo"],
        ["service", "Servicio"],
        ["other", "Otro"],
      ]);
      const date = field(editor, "Inicio", "", "datetime-local");
      const timezone = field(
        editor,
        "Zona horaria",
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      );
      const participants = participantFields(editor);
      button(editor, "Guardar evento", () => {
        if (!date.value) throw new Error("Indica la fecha y hora del evento.");
        return queue("event.write", crypto.randomUUID(), 0, {
          bandId: state.active.bandId,
          name: name.value,
          kind: kind.value,
          startsAt: new Date(date.value).toISOString(),
          timezone: timezone.value,
          participants: participants().map(({userId,part})=>({userId,part})),
        });
      });
    });
    for (const event of events) {
      const row = document.createElement("div");
      panel.append(row);
      text(row, `${event.name} · ${event.startsAt}`);
      text(
        row,
        event.participants.map((p) => `${p.displayName}: ${p.part}`).join(", "),
      );
      button(row, "Confirmar interpretación real", () => {
        const editor = section(`Interpretación · ${event.name}`);
        const song = select(
          editor,
          "Canción interpretada",
          songs.filter((s) => !s.deleted).map((s) => [s.id, s.song.title]),
        );
        const key = field(editor, "Tonalidad interpretada");
        const date = field(
          editor,
          "Fecha y hora real",
          new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0, 16),
          "datetime-local",
        );
        const participants = participantFields(editor,catalogActor?.catalogPolicy===2);
        button(editor, "Confirmar explícitamente", async () => {
          const selected = songs.find((s) => s.id === song.value);
          if (!selected) throw new Error("Elige una canción oficial");
          if (!date.value) throw new Error("Indica la fecha y hora real.");
          const selectedParticipants = participants();
          if (!selectedParticipants.length) {
            throw new Error("Indica al menos un integrante participante.");
          }
          if (
            !confirm(
              "¿Confirmar esta interpretación real? No se deduce de los clics ni del directo.",
            )
          )
            return;
          await queue("performance.confirm", crypto.randomUUID(), 0, {
            bandId: state.active.bandId,
            eventId: event.id,
            songId: selected.id,
            revision: selected.revision,
            performedKey: key.value || null,
            performedAt: new Date(date.value).toISOString(),
            participants: selectedParticipants.map(({userId,part})=>({userId,part})),
            ...(catalogActor?.catalogPolicy===2?{singerIds:selectedParticipants.filter(item=>item.sang).map(item=>item.userId)}:{}),
          });
        });
      });
    }
    const history = section("Historial confirmado");
    const voids = await all("performance_void");
    const performances=await all("performance");
    const singerNames=new Map(performances.flatMap(item=>(item.singers||[]).map(singer=>[singer.personId,singer.displayName])));
    const songFilter=select(history,"Filtrar por canción",[
      ["","Todas"],...Array.from(new Set(performances.map(item=>item.songId)),id=>[id,songs.find(song=>song.id===id)?.song.title||id]),
    ]);
    const singerFilter=select(history,"Filtrar por cantante",[["","Todos"],...singerNames]);
    const rows=[];
    function filterHistory(){
      for(const {row,item} of rows)row.hidden=Boolean(
        (songFilter.value && item.songId!==songFilter.value) ||
        (singerFilter.value && !item.singers?.some(singer=>singer.personId===singerFilter.value)));
    }
    songFilter.onchange=filterHistory;
    singerFilter.onchange=filterHistory;
    for (const item of performances) {
      const row = document.createElement("div");
      rows.push({row,item});
      history.append(row);
      text(
        row,
        `${item.eventName} · ${item.performedAt} · ${songs.find((s) => s.id === item.songId)?.song.title || item.songId} · r${item.revision} · ${item.performedKey || "Tono desconocido"}${voids.some((v) => v.id === item.id) ? " · Anulada" : ""}`,
      );
      if(item.singers?.length)text(row,`Cantaron: ${item.singers.map(singer=>singer.displayName).join(", ")}`);
      text(
        row,
        item.participants.map((p) => `${p.displayName}: ${p.part}`).join(", "),
      );
      if (!voids.some((v) => v.id === item.id)) {
        const reason = field(row, "Motivo de anulación/corrección");
        button(row, "Anular sin borrar historial", () =>
          queue("performance.void", item.id, 1, {
            bandId: state.active.bandId,
            eventId: item.eventId,
            reason: reason.value,
          }),
        );
      }
    }
  }
  await refresh();
}
