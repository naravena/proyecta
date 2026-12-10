// Native transport only. No session, invitation or unlock phrase is persisted here.
export async function openCollaboration(invoke, openPublication) {
  const dialog = document.createElement('dialog');
  dialog.className = 'shared-dialog';
  const heading = document.createElement('h2'); heading.textContent = 'Biblioteca compartida';
  const message = document.createElement('p'); message.setAttribute('role', 'status');
  const body = document.createElement('div');
  dialog.append(heading, message, body); document.body.append(dialog);
  let state, songs = [], publications = [], setlists = [], proposals = [], events = [], draftId = crypto.randomUUID();
  const send = request => invoke('shared_action', {request});
  const safely = fn => async () => { try { await fn(); } catch (error) { message.textContent = String(error); } };
  const text = (parent, value, tag = 'p') => { const el = document.createElement(tag); el.textContent = value; parent.append(el); return el; };
  const button = (parent, label, fn) => { const el = document.createElement('button'); el.type = 'button'; el.className = 'btn'; el.textContent = label; el.onclick = safely(fn); parent.append(el); return el; };
  const field = (parent, label, value = '', type = 'text') => {
    const wrapper = document.createElement('label'); wrapper.textContent = label;
    const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    if (type !== 'textarea') input.type = type; input.value = value; wrapper.append(input); parent.append(wrapper); return input;
  };
  const section = label => { const el = document.createElement('section'); text(el, label, 'h3'); body.append(el); return el; };
  const select = (parent, label, options) => {
    const wrapper = document.createElement('label'); wrapper.textContent = label; const el = document.createElement('select');
    for (const [value, name] of options) {const option = document.createElement('option'); option.value = value; option.textContent = name; el.append(option);}
    wrapper.append(el); parent.append(wrapper); return el;
  };
  const all = async kind => {
    const result = []; let after = '';
    for (;;) { const rows = await send({action:'documents', kind, after}); result.push(...rows.map(row => row.document)); if (rows.length < 100) return result; after = rows.at(-1).document.id; }
  };
  const queue = async (action, entityId, baseVersion, document, scope = state.active.scope) => {
    const operation = {id:crypto.randomUUID(), action, entityId, baseVersion, document};
    await send({action:'queue', scope, operation, draft:document}); message.textContent = 'Guardado local. Pendiente de autorización y sincronización.';
    await refresh();
  };
  button(dialog, 'Cerrar', () => dialog.close());
  dialog.onclose = () => dialog.remove(); dialog.showModal();
  async function refresh() {
    state = await send({action:'status'}); body.replaceChildren();
    const profiles = section('Perfiles y dispositivo');
    if (!state.unlocked) {
      text(profiles, 'Clave exclusivamente local, mínimo 12 caracteres. No se envía al servidor. Conserva esta clave para reabrir las sesiones cifradas.');
      const phrase = field(profiles, 'Clave local', '', 'password'); phrase.autocomplete = 'off';
      button(profiles, 'Desbloquear / crear almacén', async () => { const value = phrase.value; phrase.value = ''; await send({action:'unlock', phrase:value}); await refresh(); }); return;
    }
    button(profiles, 'Bloquear perfiles', async () => {await send({action:'lock'}); await refresh();});
    const profile = select(profiles, 'Perfil', state.profiles.map(p => [p.id, `${p.displayName} · ${p.workspaceId}`]));
    if (state.active) profile.value = state.active.id;
    const band = select(profiles, 'Banda', [['', 'Biblioteca de la iglesia']]);
    function bands() { band.replaceChildren(); for (const [id, name] of [['', 'Biblioteca de la iglesia'], ...(state.profiles.find(p => p.id === profile.value)?.bands || []).map(b => [b.id, b.name])]) {const option=document.createElement('option');option.value=id;option.textContent=name;band.append(option);} }
    profile.onchange = bands; bands(); band.value = state.active?.bandId || '';
    button(profiles, 'Abrir perfil y banda', async () => {await send({action:'activate', id:profile.value, band:band.value || null}); await refresh();});
    button(profiles, 'Actualizar bandas', async () => {await send({action:'bands',id:profile.value}); await refresh();});
    const account=document.createElement('details');text(account,'Seguridad y sesiones','summary');profiles.append(account);
    const password=field(account,'Contraseña administrativa (refuerzo de cinco minutos)','','password');password.autocomplete='off';
    button(account,'Reforzar sesión',async()=>{const value=password.value;password.value='';await send({action:'account',id:profile.value,operation:{kind:'reinforce',password:value}});message.textContent='Sesión reforzada temporalmente';});
    button(account,'Ver dispositivos revocables',async()=>{const result=await send({action:'account',id:profile.value,operation:{kind:'sessions'}});for(const device of result.devices){const row=document.createElement('div');account.append(row);text(row,`${device.label}${device.revoked_at?' · revocado':''}`);if(!device.revoked_at)button(row,'Revocar dispositivo',async()=>{if(confirm('¿Revocar todas las sesiones de este dispositivo?')){await send({action:'account',id:profile.value,operation:{kind:'revoke',device:device.id}});await refresh();}});}});
    button(account,'Revocar sesión actual',async()=>{if(confirm('¿Revocar esta sesión en el servidor? Los borradores locales se conservan.')){await send({action:'account',id:profile.value,operation:{kind:'revoke',device:null}});await send({action:'lock'});await refresh();}});
    const linking = document.createElement('details'); text(linking, 'Vincular otro perfil o dispositivo', 'summary'); profiles.append(linking);
    const base=field(linking,'API HTTPS (terminada en /v1)', 'https://'); const token=field(linking,'Invitación o vínculo de dispositivo','','password');
    const name=field(linking,'Nombre visible'); const label=field(linking,'Nombre de este dispositivo','Proyecta');
    button(linking,'Vincular',async()=>{const secret=token.value;token.value='';await send({action:'link',base:base.value,token:secret,name:name.value,label:label.value});await refresh();});
    if (!state.active) return;
    message.textContent = state.active.connection;
    button(profiles,'Reconectar',async()=>{await send({action:'reconnect'}); message.textContent='Sincronización solicitada';});
    button(profiles,'Actualizar vista',refresh);
    [songs, publications, setlists, proposals, events] = await Promise.all(['song','setlist_publication','setlist','proposal','event'].map(all));
    const pending = section('Pendientes y conflictos');
    text(pending, 'Los borradores se conservan incluso al elegir la versión remota. Un conflicto requiere decisión manual.');
    for (const operation of state.active.pending) {
      const row=document.createElement('div');pending.append(row);text(row,`${operation.action} · ${operation.entityId}`);
      button(row,'Ver borrador pendiente',()=>text(row,operation.document.song?.slides?.map(s=>s.chordsBody||s.body).join('\n\n')||operation.document.entries?.map((e,i)=>`${i+1}. ${songs.find(s=>s.id===e.songId)?.song.title||e.songId} · ${e.targetKey||'original'}`).join('\n')||operation.document.name||operation.action,'pre'));
      button(row,'Conservar remoto (retirar pendiente)',async()=>{if(!confirm('Se retira el envío pendiente. El borrador original se conserva.'))return;await send({action:'resolve',scope:state.active.scope,id:operation.id,replacement:null,draft:{}});await refresh();});
      button(row,'Reenviar con revisión actual',async()=>{
        const remote = (operation.action.startsWith('setlist.') ? setlists : operation.action.startsWith('event.') ? events : songs).find(s=>s.id===operation.entityId || s.id===operation.document.song?.id);
        if(!remote)throw new Error('No hay revisión remota para rebasar; conserva el borrador y revisa la biblioteca.');
        if(!confirm('Reenviar tu borrador sobre la revisión remota descargada. Revisa antes ambas versiones en la biblioteca.'))return;
        const replacement={...operation,id:crypto.randomUUID(),baseVersion:remote.version};
        if(operation.action==='song.propose'){replacement.entityId=crypto.randomUUID();replacement.document={...operation.document,baseRevision:remote.revision};}
        await send({action:'resolve',scope:state.active.scope,id:operation.id,replacement,draft:replacement.document});await refresh();
      });
    }
    const catalog=section('Cancionero oficial y papelera');
    for(const entry of songs){const row=document.createElement('div');catalog.append(row);text(row,`${entry.song?.title || entry.id} · r${entry.revision}${entry.deleted?' · Papelera':''}`);
      button(row,'Ver música fijada',()=>{text(row,entry.song?.slides?.map(s=>s.chordsBody||s.body).join('\n\n')||'', 'pre');});
      button(row,'Proponer edición',()=>compose(entry));
      button(row,entry.deleted?'Restaurar':'Enviar a papelera',()=>queue(entry.deleted?'song.restore':'song.trash',entry.id,entry.version,{}));
    }
    button(catalog,'Nueva propuesta',()=>compose());
    const decisions=await all('proposal_decision');const review=section('Propuestas');
    for(const p of proposals){const row=document.createElement('div');review.append(row);text(row,`${p.song.title} · ${decisions.find(d=>d.id===p.id)?.decision||'pendiente'}`);text(row,p.song.slides.map(s=>s.chordsBody||s.body).join('\n\n'),'pre');
      if(!decisions.some(d=>d.id===p.id))for(const [decision,title] of [['approve','Aprobar'],['reject','Rechazar'],['return','Devolver']])button(row,title,async()=>{
        const autoApprove=decision==='approve'&&confirm('¿Confirmar autoaprobación explícita si esta propuesta es tuya? Requiere autorización administrativa.');
        await queue('proposal.decide',p.id,1,{decision,autoApprove});
      });
    }
    const drafts=section('Borradores recuperables');
    for(const record of await send({action:'drafts'})){
      if(record.draft.editor==='song')button(drafts,`Recuperar: ${record.draft.title||'Sin título'}`,()=>compose(null,record));
      else if(record.draft.song)button(drafts,`Recuperar propuesta: ${record.draft.song.title}`,()=>compose(null,{id:record.id,draft:{editor:'song',title:record.draft.song.title,key:record.draft.song.key,chart:record.draft.song.slides.map(s=>s.chordsBody||s.body).join('\n\n'),source:songs.find(s=>s.id===record.draft.song.id)}}));
      else text(drafts,record.draft.name||'Borrador de operación conservado');
    }
    if(state.active.bandId) repertoires();
    const published=section('Repertorios publicados');
    text(published,'Las nuevas revisiones no sustituyen el servicio abierto. Cada revisión se abre explícitamente.');
    for(const p of publications){const row=document.createElement('div');published.append(row);text(row,`${p.name} · revisión ${p.revision}`);if(openPublication)button(row,'Abrir copia estable',async()=>{if(!confirm('Abrir esta revisión como servicio local. No se permite mientras hay directo activo.'))return;await openPublication(p.id);dialog.close();});}
  }
  function compose(source, recovered) {
    const editorScope=state.active.scope; const editor=section('Propuesta de canción');
    const saved=recovered?.draft;draftId=recovered?.id||crypto.randomUUID();const currentId=draftId;
    const title=field(editor,'Título',saved?.title||source?.song.title||'');const key=field(editor,'Tonalidad',saved?.key||source?.song.key||'');
    const chart=field(editor,'Letra y acordes ChordPro',saved?.chart||source?.song.slides.map(s=>s.chordsBody||s.body).join('\n\n')||'','textarea');
    const draft=()=>({editor:'song',title:title.value,key:key.value,chart:chart.value,source:source||saved?.source||null});
    button(editor,'Guardar borrador sin enviar',async()=>{await send({action:'saveDraft',id:currentId,draft:draft()});message.textContent='Borrador conservado localmente';});
    button(editor,'Enviar propuesta',async()=>{const original=source||saved?.source;
      await send({action:'saveDraft',id:currentId,draft:draft()});
      const song=await send({action:'prepareSong',title:title.value,key:key.value,chart:chart.value,id:original?.id||null});
      await queue('song.propose',crypto.randomUUID(),original?.version||0,{song,baseRevision:original?.revision||null},editorScope);
    });editor.scrollIntoView({block:'nearest'});
  }
  function repertoires(){
    const panel=section('Repertorios borrador');
    for(const setlist of setlists){const row=document.createElement('div');panel.append(row);text(row,`${setlist.name} · versión ${setlist.version}`);button(row,'Editar orden, repeticiones y tonos',()=>editSetlist(setlist));button(row,'Publicar revisión',()=>queue('setlist.publish',setlist.id,setlist.version,{bandId:state.active.bandId}));}
    button(panel,'Nuevo repertorio',()=>editSetlist());
  }
  function editSetlist(existing){
    const panel=section('Editar repertorio');const name=field(panel,'Nombre',existing?.name||'');const date=field(panel,'Fecha',existing?.date||'','date');
    const song=select(panel,'Canción oficial',songs.filter(s=>!s.deleted).map(s=>[s.id,s.song.title]));
    let entries=structuredClone(existing?.entries||[]);const rows=document.createElement('div');panel.append(rows);
    const draw=()=>{rows.replaceChildren();entries.forEach((entry,index)=>{const row=document.createElement('div');rows.append(row);text(row,`${index+1}. ${songs.find(s=>s.id===entry.songId)?.song.title||entry.songId} · r${entry.revision}`);const key=field(row,'Tono global fijado (director/admin)',entry.targetKey||'');key.oninput=()=>{entry.targetKey=key.value||null;};button(row,'Subir',()=>{if(index){[entries[index-1],entries[index]]=[entries[index],entries[index-1]];draw();}});button(row,'Repetir',()=>{entries.splice(index+1,0,{...entry,id:crypto.randomUUID()});draw();});button(row,'Quitar',()=>{entries.splice(index,1);draw();});});};draw();
    button(panel,'Añadir canción',()=>{const value=songs.find(s=>s.id===song.value);if(value){entries.push({id:crypto.randomUUID(),songId:value.id,revision:value.revision,proposalId:null,targetKey:null});draw();}});
    button(panel,'Guardar repertorio',()=>queue('setlist.write',existing?.id||crypto.randomUUID(),existing?.version||0,{bandId:state.active.bandId,name:name.value,date:date.value,entries}));
  }
  await refresh();
}
