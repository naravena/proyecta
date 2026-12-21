// @ts-check
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { runSuite, withCleanup } from '../../ensayo/tests/support/runner.mjs';
import { withPlaywrightDiagnostics } from '../../ensayo/tests/support/diagnostics.mjs';
import { startRustBridge } from '../../ensayo/tests/support/bridge.mjs';

const testsDir = dirname(fileURLToPath(import.meta.url));
const desktopWebDir = resolve(testsDir, '../web');
const bridgeBin = resolve(
  testsDir,
  '../../../target/debug/examples/collaboration_bridge' +
    (process.platform === 'win32' ? '.exe' : ''),
);

const server = createServer(async (req, res) => {
  if (req.url === '/') {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(
      '<html lang="es"><body><script type="module">import {openCollaboration} from "/collaboration.js"; window.openShared=(desktop=false)=>openCollaboration(window.native,()=>{},undefined,{desktop});</script></body></html>',
    );
    return;
  }
  if (req.url !== '/collaboration.js' && req.url !== '/collaboration-workspace.js' && req.url !== '/history-model.js' && req.url !== '/history-panel.js' && req.url !== '/history-panel-web.js') {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('content-type', 'text/javascript; charset=utf-8');
  res.end(await readFile(resolve(desktopWebDir, req.url.slice(1))));
});

/** @type {string} */
let baseUrl;
/** @type {import('playwright').Browser} */
let browser;

  await runSuite('UI compartida de colaboración (Desktop/Ensayo)', [
    {
      name: 'Desktop: crear integrante y seleccionar perfil existente',
      fn: async () => {
        const page=await browser.newPage();page.setDefaultTimeout(3000);
        try {
          /** @type {any[]} */ const actions=[];
          const owner='cee12d71-5fee-435d-ac73-c46035ddbec1', member='a35dff07-88ee-45a3-b7ef-02a208c1c151';
          let memberList=[{userId:member,displayName:'John Doe',role:'viewer',version:1,canInvite:true}];
          await page.exposeFunction('invokeShared',(/** @type {string} */ command,/** @type {any} */ {request})=>{
            if(command==='windows_vault')throw new Error('fixture');actions.push(request);
            if(request.action==='documents' || request.action==='drafts')return [];
            if(request.action==='invitationProfiles') return request.token==='b'.repeat(64)
              ?{kind:'individual',profiles:[]}
              :{profiles:memberList.map(m=>({userId:m.userId,displayName:m.displayName}))};
            if(request.action==='account' && request.operation.kind==='members')return {members:memberList,bandMembers:[]};
            if(request.action==='account' && request.operation.kind==='inviteMember')
              return {token:'b'.repeat(64),invitationId:'c'.repeat(64),expiresAt:Date.now()+60_000};
            if(request.action==='account' && request.operation.kind==='sessions')
              return {devices:[{id:owner,label:'Portátil',current:true},{id:member,label:'Tableta',current:false}]};
            if(request.action==='account' && request.operation.kind==='updateMember'){
              memberList=memberList.map(m=>m.userId===request.operation.user?{...m,displayName:request.operation.displayName ?? m.displayName,role:request.operation.role ?? m.role,version:m.version+1}:m);
              return {ok:true};
            }
            if(request.action==='account' && request.operation.kind==='deleteMember'){
              memberList=memberList.filter(m=>m.userId!==request.operation.user);
              return {ok:true};
            }
            if(request.action==='account')return {ok:true};
            return {unlocked:true,profiles:[{id:owner,userId:owner,displayName:'Owner',workspaceName:'Iglesia',base:'https://api.invalid/v1',bands:[]}],active:{id:owner,scope:'scope',connection:'Conectado',pending:[]}};
          });
          await page.goto(baseUrl);
          await page.evaluate(async()=>{ // @ts-ignore synthetic module
            const {mountSharedWorkspace}=await import('/collaboration-workspace.js');mountSharedWorkspace(document.body,{invoke:/** @type {any} */ (window).invokeShared});
          });
          await page.getByRole('button',{name:'Integrantes'}).click();
          await page.getByLabel('Nombre del nuevo integrante').fill('John Doe');
          await page.getByRole('button',{name:'Crear integrante'}).click();
          await page.getByText('John Doe',{exact:true}).waitFor();
          assert(actions.some(a=>a.operation?.kind==='createMember' && a.operation.name==='John Doe'));
          await page.getByLabel('Nombre de John Doe',{exact:true}).fill('John Editado');
          await page.getByLabel('Rol de John Doe',{exact:true}).selectOption('editor');
          const cancelled=page.waitForEvent('dialog');
          const cancelClick=page.getByRole('button',{name:'Guardar cambios'}).click();
          const cancelDialog=await cancelled;
          assert.match(cancelDialog.message(),/John Doe.*Editor/);
          await cancelDialog.dismiss();
          await cancelClick;
          assert.equal(actions.filter(a=>a.operation?.kind==='updateMember').length,0);
          page.once('dialog',d=>d.accept());
          await page.getByRole('button',{name:'Guardar cambios'}).click();
          await page.getByText('John Editado',{exact:true}).waitFor();
          assert.deepEqual(actions.filter(a=>a.operation?.kind==='updateMember').map(a=>a.operation),[
            {kind:'updateMember',user:member,displayName:'John Editado',role:'editor',expectedVersion:1},
          ]);
          await page.getByRole('button',{name:'Generar invitación individual'}).click();
          await page.getByLabel('Vínculo de un uso (privado)').waitFor();
          assert(actions.some(a=>a.operation?.kind==='inviteMember' && a.operation.user===member));
          page.once('dialog',d=>d.accept());
          await page.getByRole('button',{name:'Revocar invitación'}).click();
          await page.getByText('Invitación revocada',{exact:true}).waitFor();
          assert(actions.some(a=>a.operation?.kind==='revokeInvitation' && a.operation.invitation==='c'.repeat(64)));
          await page.getByRole('button',{name:'Mi perfil e iglesia'}).click();
          const more=page.getByText('Vincular otro código o iglesia');if(await more.count())await more.click();
          await page.getByLabel('Código o enlace de invitación').fill('a'.repeat(64));
          await page.getByRole('button',{name:'Comprobar invitación'}).click();
          await page.getByLabel('Perfil existente').selectOption(member);
          assert.equal(await page.getByLabel('Nombre visible',{exact:true}).inputValue(),'John Editado');
          const previousForm=await page.getByLabel('Código o enlace de invitación').elementHandle();
          await page.getByRole('button',{name:'Vincular dispositivo'}).click();
          await previousForm.waitForElementState('hidden');
          assert(actions.some(a=>a.action==='link' && a.profileId===member));
          const linkDetails=page.locator('details:not([open]) > summary').filter({hasText:'Vincular otro código o iglesia'});
          if (await linkDetails.count()) await linkDetails.click();
          await page.getByLabel('Código o enlace de invitación').fill('b'.repeat(64));
          await page.getByRole('button',{name:'Comprobar invitación'}).click();
          await page.getByText('Invitación individual válida.',{exact:false}).waitFor();
          await page.getByLabel('Perfil existente').waitFor({state:'hidden'});
          await page.getByLabel('Nombre visible',{exact:true}).waitFor({state:'hidden'});
          await page.getByRole('button',{name:'Vincular dispositivo'}).click();
          assert(actions.some(a=>a.action==='link' && a.token==='b'.repeat(64) && a.name==='' && !a.profileId && !a.existingProfileId));
          await page.getByRole('button',{name:'Integrantes'}).click();
          await page.getByRole('button',{name:'Cargar integrantes'}).click();
          const cancelledDelete=page.waitForEvent('dialog');
          const deleteClick=page.getByRole('button',{name:'Eliminar integrante'}).click();
          const deleteDialog=await cancelledDelete;
          assert.match(deleteDialog.message(),/Eliminar.*John Editado/);
          await deleteDialog.dismiss();
          await deleteClick;
          assert.equal(actions.filter(a=>a.operation?.kind==='deleteMember').length,0);
          page.once('dialog',d=>d.accept());
          await page.getByRole('button',{name:'Eliminar integrante'}).click();
          assert.deepEqual(actions.filter(a=>a.operation?.kind==='deleteMember').map(a=>a.operation),[
            {kind:'deleteMember',user:member},
          ]);
          await page.getByText('Sin integrantes cargados.').waitFor();
          await page.getByRole('button',{name:'Invitaciones y dispositivos'}).click();
          await page.getByRole('button',{name:'Ver dispositivos'}).click();
          await page.locator('.win-list-row').filter({hasText:'Portátil'}).getByText('Este dispositivo',{exact:false}).waitFor();
          assert.equal(await page.locator('.win-list-row').filter({hasText:'Tableta'}).getByText('Este dispositivo',{exact:false}).count(),0);
        } finally {await page.close();}
      },
    },
    {
      name: 'Android: perfiles nuevos se abren sin clave manual',
      fn: async () => {
        const page=await browser.newPage();page.setDefaultTimeout(3000);
        try {
          let opened=false;
          await page.exposeFunction('invokeShared',(/** @type {string} */ _command,/** @type {any} */ {request})=>{
            if(request.action==='openDeviceProfiles')opened=true;
            return {unlocked:opened,profiles:[],active:null};
          });
          await page.goto(baseUrl);
          await page.evaluate(async ()=>{
            // @ts-ignore Served by the synthetic test server.
            const {openCollaboration}=await import('/collaboration.js');
            await openCollaboration(/** @type {any} */ (window).invokeShared,null,null,{deviceLocal:true});
          });
          await page.getByText('No hay iglesias vinculadas.',{exact:false}).waitFor();
          assert.equal(opened,true);assert.equal(await page.getByLabel('Clave local',{exact:true}).count(),0);
        } finally {await page.close();}
      },
    },
    {
      name: 'Desktop integrado: recuperación de cuenta disponible con bóveda anterior bloqueada',
      fn: async () => {
        const page=await browser.newPage();page.setDefaultTimeout(3000);
        try {
          /** @type {any} */ let recovery;
          await page.exposeFunction('invokeShared',(/** @type {string} */ command,/** @type {any} */ {request})=>{
            if(command==='windows_vault')return {remembered:false,hasVault:true};
            if(request.action==='recoverTemporary'){recovery=request;return {ok:true};}
            return {unlocked:false,profiles:[],active:null};
          });
          await page.goto(baseUrl);
          await page.evaluate(async ()=>{
            // @ts-ignore Served by the synthetic test server.
            const {mountSharedWorkspace}=await import('/collaboration-workspace.js');
            mountSharedWorkspace(document.body,{invoke:/** @type {any} */ (window).invokeShared});
          });
          await page.getByLabel('Identificador de usuario').fill('cee12d71-5fee-435d-ac73-c46035ddbec1');
          await page.getByLabel('Identificador de iglesia').fill('d49e9dd7-c565-4600-9103-d6c30e1ae606');
          await page.getByLabel('Contraseña temporal de soporte').fill('123456789012345');
          await page.getByLabel('Nueva contraseña definitiva').fill('contraseña definitiva de prueba');
          await page.getByRole('button',{name:'Cambiar contraseña temporal'}).click();
          await page.getByRole('status').filter({hasText:'Contraseña restablecida'}).waitFor();
          assert.equal(recovery.action,'recoverTemporary');
        } finally {await page.close();}
      },
    },
    {
      name: 'Desktop integrado: guardar canción local y sincronizar explícitamente',
      fn: async () => {
        const page=await browser.newPage();page.setDefaultTimeout(3000);
        page.on('dialog',dialog=>dialog.accept());
        try {
          /** @type {any[]} */ const actions=[];
          const profileId='cee12d71-5fee-435d-ac73-c46035ddbec1';
          await page.exposeFunction('invokeShared',(/** @type {string} */ command,/** @type {any} */ {request})=>{
            if(command==='windows_vault') throw new Error('No Windows vault in fixture');
            actions.push(request);
            if(request.action==='documents' || request.action==='drafts')return [];
            if(request.action==='prepareSong')return {id:request.id,title:request.title,author:'',slides:[{id:crypto.randomUUID(),body:'Letra'}],chords:''};
            if(request.action==='stageSong' || request.action==='syncLocalSongbook')return {queued:1};
            return {unlocked:true,profiles:[{id:profileId,displayName:'Prueba',workspaceName:'Iglesia',bands:[]}],active:{id:profileId,scope:'scope',connection:'Sincronizado',pending:[]}};
          });
          await page.goto(baseUrl);
          await page.evaluate(async ()=>{
            // @ts-ignore Served by the synthetic test server.
            const {mountSharedWorkspace}=await import('/collaboration-workspace.js');
            mountSharedWorkspace(document.body,{invoke:/** @type {any} */ (window).invokeShared});
          });
          await page.getByRole('button',{name:'Biblioteca y sincronización'}).click();
          await page.getByRole('button',{name:'+ Nueva propuesta'}).click();
          await page.getByLabel('Título',{exact:true}).fill('Canción local');
          await page.getByLabel('Letra y acordes ChordPro').fill('[C]Letra');
          await page.getByRole('button',{name:'Guardar borrador local'}).click();
          await page.getByRole('status').filter({hasText:'Borrador guardado localmente'}).waitFor();
          assert(actions.some(a=>a.action==='stageSong'));assert(!actions.some(a=>a.action==='syncLocalSongbook'));
          await page.getByRole('button',{name:'← Volver'}).click();
          await page.getByRole('button',{name:'Sincronizar cancionero'}).click();
          assert(actions.some(a=>a.action==='syncLocalSongbook'));
        } finally {await page.close();}
      },
    },
    {
      name: 'Desktop integrado: nuevo dispositivo abre perfiles con protección de Windows sin clave local',
      fn: async () => {
        const page=await browser.newPage();page.setDefaultTimeout(3000);
        try {
          let unlocked=false,created=0;
          await page.exposeFunction('invokeShared', (/** @type {string} */ command, /** @type {any} */ {request}) => {
            if(command==='windows_vault') {
              if(request.action==='create'){created++;unlocked=true;}
              return {remembered:unlocked,hasVault:unlocked};
            }
            return {unlocked,profiles:[],active:null};
          });
          await page.goto(baseUrl);
          await page.evaluate(async () => {
            // @ts-ignore Served by the synthetic test server.
            const {mountSharedWorkspace}=await import('/collaboration-workspace.js');
            mountSharedWorkspace(document.body,{invoke:/** @type {any} */ (window).invokeShared});
          });
          await page.getByText('No hay iglesias vinculadas',{exact:false}).waitFor();
          assert.equal(created,1);assert.equal(await page.getByLabel('Clave local',{exact:false}).count(),0);
        } finally {await page.close();}
      },
    },
    {
      name: 'Desktop integrado: recuperación con contraseña temporal de soporte',
      fn: async () => {
        const page=await browser.newPage();
        page.setDefaultTimeout(3000);
        try {
          /** @type {any} */ let recovery;
          await page.exposeFunction('invokeShared', (/** @type {string} */ command, /** @type {any} */ {request}) => {
            if(command==='windows_vault') throw new Error('No Windows vault in fixture');
            if(request.action==='recoverTemporary'){recovery=request;return {ok:true};}
            return {unlocked:true,profiles:[],active:null};
          });
          await page.goto(baseUrl);
          await page.evaluate(async () => {
            // @ts-ignore Served by the synthetic test server.
            const {mountSharedWorkspace}=await import('/collaboration-workspace.js');
            mountSharedWorkspace(document.body,{invoke:/** @type {any} */ (window).invokeShared});
          });
          await page.getByRole('button',{name:'Configuración avanzada'}).click();
          await page.getByLabel('Identificador de usuario').fill('cee12d71-5fee-435d-ac73-c46035ddbec1');
          await page.getByLabel('Identificador de iglesia').fill('d49e9dd7-c565-4600-9103-d6c30e1ae606');
          await page.getByLabel('Contraseña temporal de soporte').fill('123456789012345');
          await page.getByLabel('Nueva contraseña definitiva').fill('contraseña definitiva de prueba');
          await page.getByRole('button',{name:'Cambiar contraseña temporal'}).click();
          await page.getByRole('status').filter({hasText:'Contraseña restablecida'}).waitFor();
          assert.equal(recovery.action,'recoverTemporary');
        } finally {await page.close();}
      },
    },
    {
      name: 'Desktop integrado: instalación nueva oculta clave local incluso tras bloquear',
      fn: async () => {
        const page = await browser.newPage();
        page.setDefaultTimeout(3000);
        try {
          let unlocked = false;
          let hasVault = false;
          await page.exposeFunction('invokeShared', (/** @type {string} */ command, /** @type {any} */ { request }) => {
            if (command === 'windows_vault') {
              if (request.action === 'create') { unlocked = true; hasVault = true; }
              if (request.action === 'unlock') unlocked = true;
              return { remembered: hasVault, hasVault };
            }
            if (request.action === 'lock') unlocked = false;
            return { unlocked, profiles: [], active: null };
          });
          await page.goto(baseUrl);
          await page.evaluate(async () => {
            // @ts-ignore Served by the synthetic test server.
            const { mountSharedWorkspace } = await import('/collaboration-workspace.js');
            mountSharedWorkspace(document.body, { invoke: /** @type {any} */ (window).invokeShared });
          });
          await page.getByText('No hay iglesias vinculadas', { exact: false }).waitFor();
          assert.equal(await page.getByLabel('Clave local', { exact: false }).count(), 0);
          await page.getByRole('button', { name: 'Usar solo este dispositivo' }).click();
          await page.getByText('Modo solo local.',{exact:false}).waitFor();
          assert.equal(await page.getByRole('button', { name: 'Desbloquear con Windows' }).count(),0);
          assert.equal(await page.getByLabel('Clave local', { exact: false }).count(), 0);
        } finally { await page.close(); }
      },
    },
    {
      name: 'Desktop integrado: sesión revocada informa al usuario y permite volver a iniciar sesión',
      fn: async () => {
        const page = await browser.newPage();
        page.setDefaultTimeout(3000);
        try {
          const owner = 'cee12d71-5fee-435d-ac73-c46035ddbec1';
          let revoked = true;
          /** @type {any[]} */ const actions = [];
          await page.exposeFunction('invokeShared', (/** @type {string} */ command, /** @type {any} */ { request }) => {
            if (command === 'windows_vault') return { remembered: true, hasVault: true };
            actions.push(request);
            if (request.action === 'documents' || request.action === 'drafts') return [];
            if (request.action === 'adminLogin') {
              revoked = false;
              return { linkedProfileId: owner };
            }
            return {
              unlocked: true,
              profiles: [{ id: owner, userId: owner, displayName: 'Admin', workspaceName: 'Iglesia', needsAuthentication: revoked, bands: [] }],
              active: {
                id: owner,
                scope: 'scope',
                phase: revoked ? 'reauthorize' : 'complete',
                needsAuthentication: revoked,
                stopped: revoked,
                connection: revoked ? 'Sesión revocada o caducada; vuelve a iniciar sesión' : 'Sincronizado',
                pending: [],
              },
            };
          });
          await page.goto(baseUrl);
          await page.evaluate(async () => {
            // @ts-ignore Served by the synthetic test server.
            const { mountSharedWorkspace } = await import('/collaboration-workspace.js');
            mountSharedWorkspace(document.body, { invoke: /** @type {any} */ (window).invokeShared });
          });
          await page.getByText('Sesión revocada o caducada', { exact: false }).first().waitFor();
          const pill = page.locator('[data-shared="connection"]');
          assert.equal(await pill.evaluate(n => n.classList.contains('is-ok')), false);
          await page.getByRole('button', { name: 'Volver a iniciar sesión' }).click();
          await page.getByLabel('Contraseña del administrador', { exact: true }).fill('contraseña sintética larga');
          await page.getByRole('button', { name: 'Entrar como administrador' }).click();
          await page.getByText('Sincronizado', { exact: false }).first().waitFor();
          assert(actions.some(a => a.action === 'adminLogin'));
        } finally { await page.close(); }
      },
    },
    {
      name: 'Desktop integrado: barra de progreso real, indeterminada, finalización y error sin bloquear',
      fn: async () => {
        const page = await browser.newPage();
        page.setDefaultTimeout(4000);
        try {
          const owner = 'cee12d71-5fee-435d-ac73-c46035ddbec1';
          let phase = 'download';
          /** @type {number | null} */ let downloadedSongs = 12;
          /** @type {number | null} */ let totalSongs = 87;
          let connection = 'Descargando cancionero: 12 de 87 canciones';
          await page.exposeFunction('invokeShared', (/** @type {string} */ command, /** @type {any} */ { request }) => {
            if (command === 'windows_vault') return { remembered: true, hasVault: true };
            if (request.action === 'documents' || request.action === 'drafts') return [];
            return {
              unlocked: true,
              profiles: [{ id: owner, userId: owner, displayName: 'Admin', workspaceName: 'Iglesia', needsAuthentication: false, bands: [] }],
              active: {
                id: owner,
                scope: 'scope',
                phase,
                connection,
                downloadedSongs,
                totalSongs,
                availableSongs: phase === 'complete' ? 87 : 5,
                lastSyncMs: phase === 'complete' ? 1700000000000 : null,
                pending: [],
              },
            };
          });
          await page.goto(baseUrl);
          await page.evaluate(async () => {
            // @ts-ignore Served by the synthetic test server.
            const { mountSharedWorkspace } = await import('/collaboration-workspace.js');
            mountSharedWorkspace(document.body, { invoke: /** @type {any} */ (window).invokeShared });
          });
          await page.getByRole('button', { name: 'Biblioteca y sincronización' }).click();
          const progress = page.locator('progress.shared-progress');
          await progress.waitFor();
          assert.equal(await progress.getAttribute('value'), '12');
          assert.equal(await progress.getAttribute('max'), '87');
          await page.getByText('12 de 87 canciones', { exact: false }).first().waitFor();
          // UI remains interactive while downloading
          await page.getByRole('button', { name: '+ Nueva propuesta' }).click();
          await page.getByRole('button', { name: '← Volver' }).click();
          // Unknown total -> indeterminate progress, no invented percentages
          downloadedSongs = null;
          totalSongs = null;
          connection = 'Descargando cancionero y repertorios';
          await page.waitForFunction(() => {
            const p = document.querySelector('progress.shared-progress');
            return p && !p.hasAttribute('value') && !p.hasAttribute('max');
          });
          // Error state preserves usability and informs clearly
          phase = 'error';
          connection = 'Error al descargar el cancionero; se conserva la copia local';
          await progress.waitFor({ state: 'hidden', timeout: 4000 });
          await page.getByText('Error al descargar el cancionero', { exact: false }).first().waitFor();
          // Completion state
          phase = 'complete';
          downloadedSongs = 87;
          totalSongs = 87;
          connection = 'Sincronizado';
          await page.getByText('87 canciones', { exact: false }).first().waitFor();
        } finally { await page.close(); }
      },
    },
    {
      name: 'Primer arranque sin iglesias y parseo de código de invitación',
      fn: async (caseName) => {
        await withCleanup(async (defer) => {
          const context = await browser.newContext();
          defer(() => context.close());
          await withPlaywrightDiagnostics(context, 'collaboration-ui', caseName, async () => {
          const firstRun = await context.newPage();
          /** @type {any[]} */
          const requests = [];
          await firstRun.exposeFunction('native', (/** @type {any} */ _, /** @type {any} */ { request }) => {
            requests.push(request);
            if (request.action === 'adminLogin') throw new Error('No se pudo iniciar sesión; revisa conexión');
            return { unlocked: true, profiles: [], active: null };
          });
          await firstRun.goto(baseUrl);
          await firstRun.waitForFunction(() => Boolean(/** @type {any} */ (window).openShared));
          await firstRun.evaluate(() => /** @type {any} */ (window).openShared());
          await firstRun.getByText('No hay iglesias vinculadas.', { exact: false }).waitFor();
          assert.equal(
            await firstRun.getByRole('button', { name: 'Abrir perfil y banda' }).count(),
            0,
          );
          assert.equal(
            await firstRun.getByRole('button', { name: 'Actualizar bandas' }).count(),
            0,
          );
          await firstRun.getByText('Entrar como propietario o administrador', { exact: true }).click();
          await firstRun.getByLabel('Contraseña del administrador', { exact: true }).fill('synthetic password');
          await firstRun.getByRole('button', { name: 'Entrar como administrador' }).click();
          const alert = firstRun.getByRole('alert').filter({ hasText: 'No se pudo iniciar sesión' });
          await alert.waitFor();
          assert.equal(await alert.evaluate(node => node === document.activeElement), true);
          await firstRun
            .getByLabel('Código de invitación o dispositivo')
            .fill(`https://api.invalid/v1#${'a'.repeat(64)}`);
          await firstRun.getByLabel('Nombre visible', { exact: true }).fill('Synthetic');
          await firstRun.getByRole('button', { name: 'Vincular', exact: true }).click();
          await alert.waitFor({ state: 'hidden' });
          assert.deepEqual(
            requests.find((r) => r.action === 'link'),
            {
              action: 'link',
              base: 'https://api.invalid/v1',
              token: 'a'.repeat(64),
              name: 'Synthetic',
              label: 'Proyecta',
            },
          );
          });
        });
      },
    },

    {
      name: 'Desktop: secciones, progreso real y recuperación separada de plataforma',
      fn: async (caseName) => {
        await withCleanup(async (defer) => {
          const context = await browser.newContext();
          defer(() => context.close());
          await withPlaywrightDiagnostics(context, 'collaboration-ui', caseName, async () => {
            const page = await context.newPage();
            const userId = 'cee12d71-5fee-435d-ac73-c46035ddbec1';
            let phase = 'download';
            /** @type {Record<string, unknown> | null} */
            let activation = null;
            /** @type {any} */
            let recovery;
            await page.exposeFunction('native', (/** @type {string} */ command, /** @type {any} */ { request }) => {
              if (command === 'windows_vault') throw new Error('No Windows vault in browser fixture');
              if (request.action === 'documents' || request.action === 'drafts') return [];
              if (request.action === 'adminLogin') return {linkedProfileId:userId};
              if (request.action === 'activate') activation = request;
              if (request.action === 'recoverAdminCode' || request.action === 'recoverTemporary') {
                recovery = request;
                return {ok:true};
              }
              return {
                unlocked: true,
                profiles: [{id:userId, userId, displayName:'Perfil de prueba', workspaceName:'Iglesia sintética', base:'https://synthetic.invalid/v1', bands:[]}],
                active: activation ? {
                  id:userId, scope:'synthetic-scope', phase, pending:[],
                  connection:phase === 'download' ? 'Descargando cancionero' : 'Sincronizado',
                  availableSongs:11, lastSyncMs:phase === 'complete' ? 1700000000000 : null,
                } : null,
              };
            });
            await page.goto(baseUrl);
            await page.waitForFunction(() => Boolean(/** @type {any} */ (window).openShared));
            await page.evaluate(() => /** @type {any} */ (window).openShared(true));
            const dialog = page.locator('.shared-dialog');
            const nav = dialog.getByRole('navigation');
            assert.equal(await nav.getByRole('button').count(), 7);
            assert.equal(await dialog.locator('header').getByRole('button', {name:'Actualizar'}).count(), 1);
            await dialog.getByText('Entrar como propietario o administrador', {exact:true}).click();
            await dialog.getByLabel('Iglesia (nombre)', {exact:true}).fill('Iglesia sintética');
            await dialog.getByLabel('Contraseña del administrador', {exact:true}).fill('synthetic password');
            await dialog.getByRole('button', {name:'Entrar como administrador'}).click();
            await nav.getByRole('button', {name:'Biblioteca y sincronización'}).and(nav.locator('[aria-current="page"]')).waitFor();
            assert.deepEqual(activation, {action:'activate', id:userId, band:null});
            const progress = dialog.locator('progress');
            await progress.waitFor();
            assert.equal(await progress.getAttribute('value'), null);
            phase = 'complete';
            await progress.waitFor({state:'hidden',timeout:5000});
            await dialog.getByRole('status').filter({hasText:'11 canciones disponibles'}).waitFor();
            await nav.getByRole('button', {name:'Seguridad y recuperación'}).click();
            assert.equal(await dialog.getByRole('button', {name:'Crear iglesia autorizada'}).count(), 0);
            await dialog.getByText('Recuperar contraseña administrativa', {exact:true}).click();
            await dialog.getByLabel('Identificador de recuperación').fill(userId);
            await dialog.getByLabel('Código de recuperación', {exact:true}).fill('a'.repeat(64));
            await dialog.getByLabel('Nueva contraseña para recuperar la cuenta').fill('contraseña sintética para prueba');
            await dialog.getByRole('button', {name:'Restablecer con código'}).click();
            await dialog.getByRole('status').filter({hasText:'Contraseña restablecida'}).waitFor();
            assert.equal(recovery.userId, userId);
            assert.equal(recovery.action, 'recoverAdminCode');
            await nav.getByRole('button', {name:'Seguridad y recuperación'}).click();
            await dialog.getByLabel('Identificador de recuperación').fill(userId);
            await dialog.getByLabel('Identificador de iglesia').fill('d49e9dd7-c565-4600-9103-d6c30e1ae606');
            await dialog.getByLabel('Contraseña temporal de soporte').fill('123456789012345');
            await dialog.getByLabel('Nueva contraseña definitiva').fill('contraseña definitiva de prueba');
            await dialog.getByRole('button', {name:'Cambiar contraseña temporal'}).click();
            await dialog.getByRole('status').filter({hasText:'Contraseña restablecida'}).waitFor();
            assert.equal(recovery.action,'recoverTemporary');
            await dialog.locator('header').getByRole('button', {name:'Cerrar'}).click();
            await dialog.waitFor({state:'detached'});
          });
        });
      },
    },

    {
      name: 'Bóveda Rust/SQLite real, tono personal aislado, propuestas XSS, confirmaciones y móvil/tablet',
      fn: async (caseName) => {
        await withCleanup(async (defer) => {
          const temporary = await mkdtemp(resolve(tmpdir(), 'proyecta-shared-ui-'));
          defer(() => rm(temporary, { recursive: true, force: true }));
          const bridge = startRustBridge(bridgeBin, [temporary], {
            rawRequest: true,
            label: 'Collaboration',
          });
          defer(bridge.close);
          const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
          defer(() => context.close());
          await withPlaywrightDiagnostics(context, 'collaboration-ui', caseName, async () => {
          const page = await context.newPage();
          /** @type {string[]} */
          const errors = [];
          page.on('pageerror', (e) => errors.push(String(e)));
          page.on('dialog', (d) => d.accept());
          await page.exposeFunction('native', (/** @type {any} */ _, /** @type {any} */ { request }) =>
            bridge.invoke(request),
          );
          await page.goto(baseUrl);
          await page.waitForFunction(() => Boolean(/** @type {any} */ (window).openShared));
          await page.evaluate(() => /** @type {any} */ (window).openShared());

          await page.getByLabel('Clave local', { exact: true }).fill('synthetic local phrase');
          await page.getByRole('button', { name: 'Desbloquear / crear almacén' }).click();
          assert.equal(
            await page
              .getByLabel('Perfil', { exact: true })
              .locator('option:checked')
              .textContent(),
            'Synthetic · Iglesia Sintética',
          );
          await page.getByLabel('Banda', { exact: true }).selectOption({ label: 'Synthetic band' });
          await page.getByRole('button', { name: 'Abrir perfil y banda' }).click();
          await page.getByRole('button', { name: 'Leer / tonalidad personal' }).click();
          await page
            .getByLabel('Tono personal, no modifica el tono global')
            .selectOption('2');
          await page.waitForFunction(() =>
            [...document.querySelectorAll('pre')].some((p) => p.textContent?.includes('[D]Texto')),
          );
          await page.getByRole('button', { name: 'Guardar solo mi tono' }).click();
          assert.equal((await bridge.invoke({ action: 'status' })).active.pending.length, 0);

          await page.getByRole('button', { name: 'Nueva propuesta', exact: true }).click();
          await page
            .getByLabel('Título', { exact: true })
            .fill('<img src=x onerror=alert(1)>');
          await page.getByLabel('Letra y acordes ChordPro').fill('[C]Texto');
          await page.getByRole('button', { name: 'Guardar borrador sin enviar' }).click();
          await page.getByRole('button', { name: 'Enviar propuesta', exact: true }).click();
          await page
            .getByRole('button', { name: 'Confirmar interpretación real', exact: true })
            .click();
          await page
            .getByLabel('Synthetic · instrumento/parte (vacío para no participar)')
            .fill('Voz');
          await page
            .getByRole('button', { name: 'Confirmar explícitamente', exact: true })
            .click();
          await page.getByRole('button', { name: 'Nueva propuesta', exact: true }).waitFor();

          const status = await bridge.invoke({ action: 'status' });
          assert.equal(status.active.pending[0].action, 'song.propose');
          assert.equal(
            status.active.pending[0].document.song.title,
            '<img src=x onerror=alert(1)>',
          );
          const drafts = await bridge.invoke({ action: 'drafts', after: '' });
          assert(drafts.some((/** @type {any} */ d) => d.draft.participants?.[0]?.part === 'Voz'));
          assert.equal(await page.locator('img').count(), 0);
          assert.equal(await page.evaluate(() => localStorage.length), 0);
          assert.deepEqual(errors, []);

          await page.setViewportSize({ width: 1024, height: 768 });
          await page.getByRole('button', { name: 'Usar solo este dispositivo' }).click();
          });
        });
      },
    },
    {
      name: 'Desktop integrado con bridge Rust real: cargar documentos y encolar propuesta',
      fn: async () => {
        await withCleanup(async (defer) => {
          const temporary = await mkdtemp(resolve(tmpdir(), 'proyecta-desktop-bridge-'));
          defer(() => rm(temporary, { recursive: true, force: true }));
          const bridge = startRustBridge(bridgeBin, [temporary], {
            rawRequest: true,
            label: 'CollaborationWorkspace',
          });
          defer(bridge.close);
          const page = await browser.newPage();
          page.setDefaultTimeout(4000);
          defer(() => page.close());
          await page.exposeFunction('native', (/** @type {string} */ command, /** @type {any} */ { request }) => {
            if (command === 'windows_vault') throw new Error('No Windows vault in fixture');
            return bridge.invoke(request);
          });
          await page.goto(baseUrl);
          await page.evaluate(async () => {
            // @ts-ignore Served by the synthetic test server.
            const { mountSharedWorkspace } = await import('/collaboration-workspace.js');
            mountSharedWorkspace(document.body, { invoke: /** @type {any} */ (window).native });
          });
          await page.getByLabel('Clave local (mínimo 12 caracteres)').fill('synthetic local phrase');
          await page.getByRole('button', { name: 'Desbloquear almacén anterior' }).click();
          await page.getByLabel('Ámbito / banda').selectOption({ label: 'Synthetic band' });
          await page.getByRole('button', { name: 'Abrir perfil y banda' }).click();
          await page.getByRole('button', { name: 'Biblioteca y sincronización' }).click();
          await page.getByText('Cancionero oficial (1)', { exact: false }).waitFor();
          await page.getByText('Oficial', { exact: false }).first().waitFor();
          await page.getByRole('button', { name: '+ Nueva propuesta' }).click();
          await page.getByLabel('Título', { exact: true }).fill('Propuesta Desktop real');
          await page.getByLabel('Letra y acordes ChordPro').fill('[C]Letra desde escritorio');
          await page.getByRole('button', { name: 'Enviar propuesta' }).click();
          await page.getByText('Pendientes y conflictos (1)', { exact: false }).waitFor();
          const status = await bridge.invoke({ action: 'status' });
          assert.equal(status.active.pending[0].action, 'song.propose');
          assert.equal(status.active.pending[0].document.song.title, 'Propuesta Desktop real');
        });
      },
    },
    {
      name: 'Desktop Fluent 2 S7.6: historial musical confirmado, confirmación guiada/improvisada, filtros y estadísticas',
      fn: async () => {
        await withCleanup(async (defer) => {
          const temporary = await mkdtemp(resolve(tmpdir(), 'proyecta-desktop-hist-'));
          defer(() => rm(temporary, { recursive: true, force: true }));
          const bridge = startRustBridge(bridgeBin, [temporary], {
            rawRequest: true,
            label: 'CollaborationHistory',
          });
          defer(bridge.close);
          const page = await browser.newPage();
          page.setDefaultTimeout(4000);
          defer(() => page.close());
          await page.exposeFunction('native', (/** @type {string} */ command, /** @type {any} */ { request }) => {
            if (command === 'windows_vault') throw new Error('No Windows vault in fixture');
            return bridge.invoke(request);
          });
          await page.goto(baseUrl);
          await page.evaluate(async () => {
            // @ts-ignore Served by the synthetic test server.
            const { mountSharedWorkspace } = await import('/collaboration-workspace.js');
            const send = /** @type {any} */ (window).native;
            mountSharedWorkspace(document.body, { invoke: async (/** @type {string} */ command, /** @type {any} */ args) => {
              const { request } = args;
              if (request?.action !== 'documents' || request.kind !== 'performance') return send(command, args);
              const { active } = await send(command, { request: { action: 'status' } });
              return Array.from({ length: 101 }, (_, index) => {
                const id = String(index).padStart(3, '0');
                return { document: { id, bandId: active.bandId, eventId: 'offline-event', timezone: 'Europe/Madrid', songId: 'offline-song', songTitle: `Registro ${id}`, performedAt: '2025-01-01T10:00:00Z' } };
              }).filter(({ document }) => document.id > request.after).slice(0, 100);
            } });
          });
          await page.getByLabel('Clave local (mínimo 12 caracteres)').fill('synthetic local phrase');
          await page.getByRole('button', { name: 'Desbloquear almacén anterior' }).click();
          await page.getByLabel('Ámbito / banda').selectOption({ label: 'Synthetic band' });
          await page.getByRole('button', { name: 'Abrir perfil y banda' }).click();
          await page.getByRole('button', { name: 'Historial musical' }).click();
          await page.getByText('Separado del historial local de proyección', { exact: false }).waitFor();
          await page.getByText('Registros 1–100 de 101').waitFor();
          await page.getByRole('button', { name: 'Página siguiente' }).press('Enter');
          await page.getByText('Registros 101–101 de 101').waitFor();
          assert.equal(await page.getByRole('button', { name: 'Página siguiente' }).isDisabled(), true);
          await page.getByText('Registro 000', { exact: true }).waitFor();
          await page.getByRole('button', { name: 'Página anterior' }).press('Enter');
          await page.getByText('Registros 1–100 de 101').waitFor();
          await page.getByRole('button', { name: 'Página siguiente' }).click();
          await page.getByText('Registros 101–101 de 101').waitFor();
          await page.locator('#hist-filter-form select[name="status"]').selectOption('voided-only');
          await page.getByText('Sin interpretaciones confirmadas para los filtros actuales.').waitFor();
          await page.locator('#hist-filter-form select[name="status"]').selectOption('all');
          await page.getByText('Registros 1–100 de 101').waitFor();

          // Confirmar interpretación improvisada con tono desconocido y modulaciones
          await page.getByRole('tab', { name: 'Confirmar' }).click();
          await page.getByLabel('Modulaciones (coma)').fill('A, Bb');
          await page.getByRole('button', { name: 'Confirmar interpretación real' }).click();
          await page.getByText('Pendiente de confirmación del servidor', { exact: false }).waitFor();
          await page.getByText('Tono desconocido (mod: A -> Bb)', { exact: false }).waitFor();

          // Estadísticas deterministas (pending no infla totalConfirmed)
          await page.getByRole('tab', { name: 'Estadísticas' }).click();
          await page.getByText('Pendientes offline (excluidas)', { exact: false }).waitFor();
          await page.getByText('Nunca interpretada', { exact: false }).waitFor();

          // Alta de evento con tipo Reunión
          await page.getByRole('tab', { name: /Eventos/ }).click();
          await page.getByLabel('Nombre del evento').fill('Reunión especial');
          await page.getByLabel('Tipo').selectOption('meeting');
          await page.getByRole('button', { name: 'Crear evento' }).click();
          await page.waitForFunction(() => true);
          const pendingDrafts = await bridge.invoke({ action: 'drafts', after: '' });
          assert(pendingDrafts.some((/** @type {any} */ d) => d.draft?.queuedOperation?.action === 'performance.confirm'));
          assert(pendingDrafts.some((/** @type {any} */ d) => d.draft?.queuedOperation?.action === 'event.write' && d.draft?.kind === 'meeting'));
        });
      },
    },
    {
      name: 'Ensayo: añadir perfil precreado de iglesia lo activa automáticamente y actualiza biblioteca',
      fn: async () => {
        const page = await browser.newPage();
        page.setDefaultTimeout(3000);
        try {
          /** @type {any[]} */
          const actions = [];
          let statusPolls = 0;
          let libraryRefreshCalls = 0;
          const profileId = 'cee12d71-5fee-435d-ac73-c46035ddbec1';
          const memberId = 'a35dff07-88ee-45a3-b7ef-02a208c1c151';
          let linked = false;
          let activated = false;
          await page.exposeFunction('invokeShared', (/** @type {string} */ _command, /** @type {any} */ { request }) => {
            actions.push(request);
            if (request.action === 'openDeviceProfiles') {
              return { unlocked: true, profiles: [], active: null };
            }
            if (request.action === 'invitationProfiles') {
              return { profiles: [{ userId: memberId, displayName: 'Músico Atelier' }] };
            }
            if (request.action === 'link') {
              linked = true;
              return {
                unlocked: true,
                linkedProfileId: profileId,
                profiles: [{ id: profileId, userId: memberId, displayName: 'Músico Atelier', workspaceName: 'Atelier', bands: [] }],
                active: null,
              };
            }
            if (request.action === 'activate') {
              activated = true;
              return {
                unlocked: true,
                profiles: [{ id: profileId, userId: memberId, displayName: 'Músico Atelier', workspaceName: 'Atelier', bands: [] }],
                active: { id: profileId, scope: 'scope', connection: 'Descargando cancionero', phase: 'download', availableSongs: 0, downloadedSongs: 1, totalSongs: 3, pending: [] },
              };
            }
            if (request.action === 'syncStatus') {
              statusPolls++;
              return {
                unlocked: true,
                profiles: [{ id: profileId, userId: memberId, displayName: 'Músico Atelier', workspaceName: 'Atelier', bands: [] }],
                active: { id: profileId, scope: 'scope', connection: 'Sincronizado', phase: 'complete', availableSongs: 3, downloadedSongs: 3, totalSongs: 3, pending: [] },
              };
            }
            if (request.action === 'documents' || request.action === 'drafts') return [];
            return {
              unlocked: true,
              profiles: linked ? [{ id: profileId, userId: memberId, displayName: 'Músico Atelier', workspaceName: 'Atelier', bands: [] }] : [],
              active: activated
                ? { id: profileId, scope: 'scope', connection: statusPolls ? 'Sincronizado' : 'Descargando cancionero', phase: statusPolls ? 'complete' : 'download', availableSongs: statusPolls ? 3 : 0, pending: [] }
                : null,
            };
          });
          await page.exposeFunction('notifyLibraryChange', () => {
            libraryRefreshCalls++;
          });
          await page.goto(baseUrl);
          await page.evaluate(async () => {
            // @ts-ignore Served by the synthetic test server.
            const { openCollaboration } = await import('/collaboration.js');
            await openCollaboration(/** @type {any} */ (window).invokeShared, null, /** @type {any} */ (window).notifyLibraryChange, { deviceLocal: true, focusLink: true });
          });
          await page.getByLabel('Código de invitación o dispositivo').fill('b'.repeat(64));
          await page.getByRole('button', { name: 'Comprobar invitación' }).click();
          await page.getByLabel('Perfil existente').selectOption(memberId);
          assert.equal(await page.getByLabel('Nombre visible', { exact: true }).inputValue(), 'Músico Atelier');
          await page.getByRole('button', { name: 'Vincular' }).click();
          await page.waitForFunction(() => true);
          await page.getByText('3 canciones disponibles', { exact: false }).waitFor({ timeout: 4000 });
          assert(actions.some((a) => a.action === 'link' && a.profileId === memberId));
          assert(actions.some((a) => a.action === 'activate' && a.id === profileId));
          assert(libraryRefreshCalls >= 1);
          assert.equal(await page.getByLabel('Clave local', { exact: true }).count(), 0);
        } finally {
          await page.close();
        }
      },
    },
  ], {
    async setup() {
      await new Promise((done, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
          server.off('error', reject);
          done(undefined);
        });
      });
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Unexpected collaboration server address');
      }
      baseUrl = `http://127.0.0.1:${address.port}/`;
      browser = await chromium.launch({ headless: true });
    },
    async teardown() {
      await withCleanup(async (defer) => {
        if (server.listening) defer(() => new Promise((done, reject) => {
          server.close((error) => error ? reject(error) : done(undefined));
        }));
        defer(() => browser?.close());
      });
    },
  });
