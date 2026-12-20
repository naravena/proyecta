import { allowAttempt, configured, credentials, endSession, hasSession, startSession, type AuthEnv } from './auth';
import { GitHub } from './github';
import { dashboard, documentation, history, published, quality, reportDetail, reportIndex, runDetail, search, selectedArtifact } from './portal';
import { reports } from './qa';
import { esc, layout } from './view';

export interface Env extends AuthEnv {
  WEBSITE_GITHUB_TOKEN?: string;
  ALLOW_QA_EVIDENCE?: string;
  PLATFORM_API_BASE?: string;
  PLATFORM_ADMIN_TOKEN?: string;
  PLATFORM_WEB_USER?: string;
  PLATFORM_WEB_PASSWORD_HASH?: string;
  PLATFORM_WEB_SESSION_SECRET?: string;
}

const security = {
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
};
const privateHeaders = { ...security, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function html(body: string, status = 200, isPublic = false) {
  return new Response(body, {
    status,
    headers: {
      ...(isPublic ? { ...security, 'Cache-Control': 'public, max-age=300' } : privateHeaders),
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

function redirect(location: string, cookie?: string) {
  const headers = new Headers({ ...privateHeaders, Location: location });
  if (cookie) headers.set('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

function problem(status: number, title: string) {
  return html(layout(title, '<p><a href="/">Volver a Proyecta</a></p>'), status);
}

function login(message = '', status = 200, next = '/admin', action = '/admin/login') {
  return html(layout('Acceso privado', `<form class="login" method="post" action="${esc(action)}">
  ${message ? `<p class="notice" role="alert">${esc(message)}</p>` : ''}<input type="hidden" name="next" value="${esc(next)}">
  <label>Usuario<input name="user" autocomplete="username" maxlength="128" required></label>
  <label>Contraseña<input name="password" type="password" autocomplete="current-password" maxlength="48" required></label>
  <button class="pill dark">Entrar</button></form>`), status);
}

function destination(value: string | null) {
  return value && /^\/admin(?:[/?]|$)/.test(value) && !/[\\\u0000-\u0020]/.test(value) &&
    !/^\/admin\/(?:login|logout)(?:[/?]|$)/.test(value) ? value.slice(0, 1000) : '/admin';
}

async function smallForm(request: Request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded') || !request.body) return null;
  const reader = request.body.getReader();
  const buffer = new Uint8Array(4096);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new URLSearchParams(new TextDecoder().decode(buffer.subarray(0, length)));
      if (length + value.length > buffer.length) {
        await reader.cancel();
        return null;
      }
      buffer.set(value, length);
      length += value.length;
    }
  } finally { reader.releaseLock(); }
}

const deviceSupport = '/admin/churches/devices';
const supportCookie = '__Host-proyecta_device_support';
const isUuid = (value: string | null): value is string =>
  value !== null && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

async function supportDevices(request: Request, url: URL, path: string, env: Env, fetcher: typeof fetch) {
  const auth = {ADMIN_USER:env.PLATFORM_WEB_USER,ADMIN_PASSWORD_HASH:env.PLATFORM_WEB_PASSWORD_HASH,SESSION_SECRET:env.PLATFORM_WEB_SESSION_SECRET};
  if (!configured(auth) || auth.SESSION_SECRET===env.SESSION_SECRET ||
      !env.PLATFORM_API_BASE || !/^[a-f0-9]{64}$/.test(env.PLATFORM_ADMIN_TOKEN || '')) return problem(503,'Soporte de dispositivos no configurado');
  let base: URL;
  try { base=new URL(env.PLATFORM_API_BASE); } catch { return problem(503,'Soporte de dispositivos no configurado'); }
  if (base.protocol!=='https:' || !['/v1','/functions/v1/proyecta/v1'].includes(base.pathname) || base.search || base.hash || base.username || base.password)
    return problem(503,'Soporte de dispositivos no configurado');
  const workspaceId=url.searchParams.get('workspaceId'),userId=url.searchParams.get('userId');
  const memberSelected=isUuid(workspaceId) && isUuid(userId);
  const query=memberSelected ? '?'+new URLSearchParams({workspaceId,userId}) : '';
  const target=memberSelected ? deviceSupport+query : '/admin/churches';
  const authAction=deviceSupport+'/login'+query;
  if (path===deviceSupport+'/login' && request.method==='POST') {
    if (!allowAttempt('device-support:'+(request.headers.get('CF-Connecting-IP') ?? 'local'))) return login('Demasiados intentos.',429,target,authAction);
    const form=await smallForm(request);
    if (!form || !await credentials(auth,form.get('user') ?? '',form.get('password') ?? '')) return login('Credenciales no válidas.',401,target,authAction);
    return redirect(target,await startSession(auth,Date.now(),supportCookie));
  }
  if (!await hasSession(request,auth,Date.now(),supportCookie)) return login('',200,target,authAction);
  if (path===deviceSupport+'/logout' && request.method==='POST') return redirect(target,endSession(supportCookie));
  const headers={Authorization:`Bearer ${env.PLATFORM_ADMIN_TOKEN}`};
  if (path==='/admin/churches' && request.method==='GET') {
    const response=await fetcher(base.href+'/platform/workspaces',{headers,redirect:'error'});
    if (!response.ok) return problem(502,'No se pudieron consultar las iglesias');
    const data=await response.json() as {total:number,workspaces:Array<{id:string,name:string,status:string,members:Array<{userId:string,name:string,role:string,status:string}>}>};
    if (!Array.isArray(data.workspaces)) return problem(502,'Respuesta no válida');
    const churches=data.workspaces.map(w=>`<section><h2>${esc(w.name)}</h2><p>${esc(w.id)} · ${esc(w.status)}</p><ul>${w.members.map(m=>`<li>${esc(m.name)} · ${esc(m.role)} · ${esc(m.status)}${m.status === "active" && w.status === "active" ? ` · <a href="${esc(deviceSupport+"?"+new URLSearchParams({workspaceId:w.id,userId:m.userId}))}">Soporte de la cuenta</a>` : ""}</li>`).join('')}</ul></section>`).join('');
    return html(layout('Iglesias',`<p>Total: ${esc(data.total)}</p>${churches}
      <form method="post" action="${deviceSupport}/logout"><button>Cerrar sesión de soporte</button></form>`));
  }
  if (!memberSelected) return problem(400,'Selecciona una iglesia y un integrante válidos');
  const endpoint=base.href+`/platform/workspaces/${workspaceId}/members/${userId}/devices`;
  if ([deviceSupport+'/add',deviceSupport+'/rename',deviceSupport+'/remove'].includes(path) && request.method==='POST') {
    const form=await smallForm(request);
    if (!form) return problem(400,'Solicitud no válida');
    const collection=base.href+`/platform/workspaces/${workspaceId}/members`;
    const jsonHeaders={...headers,'Content-Type':'application/json'};
    if (path===deviceSupport+'/add') {
      const operationId=form.get('operationId'),displayName=form.get('displayName')?.trim();
      if (!isUuid(operationId) || !displayName) return problem(400,'Introduce el nombre del integrante');
      const created=await fetcher(collection,{method:'POST',headers:{...jsonHeaders,'Idempotency-Key':operationId},body:JSON.stringify({displayName}),redirect:'error'});
      if (!created.ok) return problem(502,'No se pudo crear el integrante');
      const result=await created.json() as {userId:string};
      if (!isUuid(result.userId ?? null)) return problem(502,'Respuesta no válida');
      return redirect(deviceSupport+'?'+new URLSearchParams({workspaceId,userId:result.userId}));
    }
    if (path===deviceSupport+'/remove') {
      if (form.get('confirm')!=='yes') return problem(400,'Confirma la baja del integrante');
      const removed=await fetcher(collection+'/'+userId,{method:'DELETE',headers,redirect:'error'});
      return removed.ok ? redirect('/admin/churches') : problem(502,'No se pudo dar de baja al integrante');
    }
    const displayName=form.get('displayName')?.trim(),expectedVersion=Number(form.get('version'));
    if (!displayName || !Number.isSafeInteger(expectedVersion) || expectedVersion<1) return problem(400,'Nombre o versión no válidos');
    const renamed=await fetcher(collection+'/'+userId,{method:'PATCH',headers:jsonHeaders,body:JSON.stringify({displayName,expectedVersion}),redirect:'error'});
    if (renamed.status===409) return problem(409,'El perfil cambió; abre la cuenta y revisa el nombre actual');
    return renamed.ok ? redirect(target) : problem(502,'No se pudo editar al integrante');
  }
  if (path===deviceSupport+'/reset' && request.method==='POST') {
    const form=await smallForm(request),operation=form?.get('operationId') ?? null;
    if (!isUuid(operation) || form?.get('confirm')!=='yes') return problem(400,'Confirma la identidad antes de restablecer el acceso');
    const response=await fetcher(base.href+'/platform/reset',{method:'POST',
      headers:{...headers,'Content-Type':'application/json','Idempotency-Key':operation},body:JSON.stringify({workspaceId,userId}),redirect:'error'});
    if (!response.ok) return problem(502,'No se pudo restablecer la cuenta');
    const result=await response.json() as {temporaryPassword?:unknown};
    if (typeof result.temporaryPassword!=='string' || !/^\d{15}$/.test(result.temporaryPassword)) return problem(502,'Respuesta no válida');
    return html(layout('Contraseña temporal',`<p>Compártela por el canal privado verificado. Se muestra una sola vez y caduca en 15 minutos.</p>
      <p><strong>${esc(result.temporaryPassword)}</strong></p><p><a href="${esc(target)}">Volver a la cuenta</a></p>`));
  }
  if (path===deviceSupport+'/successor' && request.method==='POST') {
    const form=await smallForm(request);
    if (form?.get('confirm')!=='yes') return problem(400,'Confirma la designación del sucesor');
    const response=await fetcher(base.href+'/platform/admin-transfer',{method:'POST',
      headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({workspaceId,userId}),redirect:'error'});
    if (!response.ok) return problem(502,'No se pudo designar al sucesor');
    const result=await response.json() as {token:string};
    if (typeof result.token!=='string' || !/^[a-f0-9]{64}$/.test(result.token)) return problem(502,'Respuesta no válida');
    return html(layout('Código de relevo',`<p>Compártelo en privado con el sucesor. El titular conserva el cargo hasta la aceptación.</p>
      <p><strong>${esc(result.token)}</strong></p><p><a href="${esc(target)}">Volver a dispositivos</a></p>`));
  }
  if (path===deviceSupport+'/revoke' && request.method==='POST') {
    const form=await smallForm(request);
    const device=form?.get('deviceId') ?? null;
    if (!isUuid(device) || form?.get('confirm')!=='yes') return problem(400,'Confirma qué dispositivo se revoca');
    const response=await fetcher(endpoint+'/'+device,{method:'DELETE',headers,redirect:'error'});
    return response.ok ? redirect(target) : problem(502,'No se pudieron revocar las sesiones');
  }
  if (path!==deviceSupport || request.method!=='GET') return problem(405,'Método no permitido');
  const response=await fetcher(endpoint,{headers,redirect:'error'});
  if (!response.ok) return problem(502,'No se pudieron consultar los dispositivos');
  const {devices,displayName,version,canRemove,canDesignate,canResetPassword}=await response.json() as {
    devices:Array<{id:string,label:string,active:boolean}>,displayName?:string,version?:number,canRemove?:boolean,canDesignate?:boolean,canResetPassword?:boolean,
  };
  if (!Array.isArray(devices)) return problem(502,'Respuesta no válida');
  const revoke=target.replace(deviceSupport,deviceSupport+'/revoke'),logout=target.replace(deviceSupport,deviceSupport+'/logout');
  const rows=devices.map(d=>`<li><strong>${esc(d.label)}</strong> · ${esc(d.id)} · ${d.active?'Con sesión vigente':'Sin sesión vigente'}
    ${d.active?`<form method="post" action="${esc(revoke)}"><input type="hidden" name="deviceId" value="${esc(d.id)}"><label><input type="checkbox" name="confirm" value="yes" required> Revocar las sesiones de «${esc(d.label)}» en esta iglesia</label><button>Revocar sesiones</button></form>`:''}</li>`).join('');
  const successor=target.replace(deviceSupport,deviceSupport+'/successor');
  const reset=target.replace(deviceSupport,deviceSupport+'/reset');
  const accountAction=(action:string)=>esc(target.replace(deviceSupport,deviceSupport+'/'+action));
  return html(layout('Dispositivos del integrante',`<p>Iglesia: ${esc(workspaceId)} · Integrante: ${esc(displayName || userId)}</p>
    ${rows?`<ul>${rows}</ul>`:'<p>No hay dispositivos asociados.</p>'}
    ${canDesignate?`<form method="post" action="${esc(successor)}"><label><input type="checkbox" name="confirm" value="yes" required>
      Designar a «${esc(displayName || userId)}» si el titular no puede hacer el relevo</label><button>Generar código de relevo</button></form>`:''}
    ${canResetPassword?`<form method="post" action="${esc(reset)}"><input type="hidden" name="operationId" value="${crypto.randomUUID()}">
      <label><input type="checkbox" name="confirm" value="yes" required> Verifiqué la identidad de «${esc(displayName || userId)}»</label>
      <button>Generar contraseña temporal</button></form>`:''}
    ${version?`<form method="post" action="${accountAction('rename')}"><input type="hidden" name="version" value="${esc(version)}">
      <label>Nombre del perfil <input name="displayName" maxlength="100" required value="${esc(displayName || '')}"></label><button>Guardar nombre</button></form>`:''}
    ${canRemove?`<form method="post" action="${accountAction('remove')}">
      <label><input type="checkbox" name="confirm" value="yes" required> Dar de baja a «${esc(displayName || userId)}» en esta iglesia</label><button>Dar de baja</button></form>`:''}
    <form method="post" action="${accountAction('add')}"><input type="hidden" name="operationId" value="${crypto.randomUUID()}">
      <label>Nombre de un nuevo integrante de esta iglesia <input name="displayName" maxlength="100" required></label><button>Crear integrante</button></form>
    <form method="post" action="${esc(logout)}"><button>Cerrar sesión de soporte</button></form><p><a href="/admin/churches">Volver a iglesias</a></p>`));
}

export async function handle(request: Request, env: Env, fetcher = fetch): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  try {
    if (path === '/novedades' && request.method === 'GET') return html(await published(new GitHub(undefined, fetcher)), 200, true);
    if (!/^\/admin(?:\/|$)/.test(path)) return problem(404, 'Página no encontrada');
    if (!['GET', 'HEAD', 'POST'].includes(request.method)) return problem(405, 'Método no permitido');
    if (request.method === 'POST' && request.headers.get('Origin') !== url.origin) return problem(403, 'Origen no autorizado');
    if (path==='/admin/churches' || path===deviceSupport || path.startsWith(deviceSupport+'/')) return await supportDevices(request,url,path,env,fetcher);
    if (!configured(env)) return problem(503, 'Acceso privado no configurado');

    if (path === '/admin/login') {
      if (request.method !== 'POST') return login('', 200, destination(url.searchParams.get('next')));
      const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
      if (!allowAttempt(ip)) {
        const response = login('Demasiados intentos. Espera antes de volver a probar.', 429);
        response.headers.set('Retry-After', '600');
        return response;
      }
      const form = await smallForm(request);
      if (!form) return problem(400, 'Solicitud no válida');
      const next = destination(form.get('next'));
      if (!await credentials(env, form.get('user') ?? '', form.get('password') ?? '')) {
        return login('Credenciales no válidas.', 401, next);
      }
      return redirect(next, await startSession(env));
    }

    if (!await hasSession(request, env)) {
      if (/\/(?:artifact|report)\//.test(path) || path.startsWith('/admin/api/')) return problem(401, 'Acceso privado');
      return redirect('/admin/login?' + new URLSearchParams({ next: destination(path + url.search) }));
    }
    if (path === '/admin/logout' && request.method === 'POST') return redirect('/admin/login', endSession());
    if (request.method === 'HEAD') return new Response(null, { headers: privateHeaders });
    if (request.method !== 'GET') return problem(405, 'Método no permitido');
    if (!env.WEBSITE_GITHUB_TOKEN) return problem(503, 'Fuentes de GitHub no configuradas');

    const client = new GitHub(env.WEBSITE_GITHUB_TOKEN, fetcher);
    let result: string | null = null;
    if (path === '/admin') result = await dashboard(client);
    else if (path === '/admin/docs') result = await documentation(client, url.searchParams);
    else if (path === '/admin/traceability') result = await documentation(client, url.searchParams, 'trace');
    else if (path === '/admin/roadmap') result = await documentation(client, url.searchParams, 'roadmap');
    else if (path === '/admin/search') result = await search(client, url.searchParams);
    else if (path === '/admin/reports') result = await reportIndex(client, url.searchParams);
    else if (path === '/admin/qa') result = await quality(client, url.searchParams);
    else if (path === '/admin/actions') result = await history(client, url.searchParams);
    else {
      const match = /^\/admin\/actions\/(\d{1,15})(?:\/(report|artifact)\/(\d{1,15}))?$/.exec(path);
      if (!match) return problem(404, 'Página no encontrada');
      const id = Number(match[1]);
      const evidence = env.ALLOW_QA_EVIDENCE === 'true';
      if (!match[2]) result = await runDetail(client, id, evidence);
      else {
        const artifact = await selectedArtifact(client, id, Number(match[3]));
        if (!artifact) return problem(404, 'Artefacto no disponible');
        if (artifact.expired) return problem(410, 'Artefacto caducado');
        if (match[2] === 'artifact') {
          if (!evidence) return problem(403, 'Descarga de evidencias no autorizada');
          const bytes = await client.archive(artifact);
          return new Response(new Uint8Array(bytes), { headers: { ...privateHeaders, 'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="qa-${artifact.id}.zip"` } });
        }
        if (url.searchParams.get('format') === 'json') {
          const data = await reports(client, artifact);
          return Response.json({ run: id, artifact: artifact.id, reports: data }, { headers: { ...privateHeaders,
            'Content-Disposition': `attachment; filename="qa-${artifact.id}.json"` } });
        }
        result = await reportDetail(client, id, artifact);
      }
    }
    return result ? html(result) : problem(404, 'Página no encontrada');
  } catch (error) {
    console.error('Error de backoffice:', error instanceof Error ? error.name : 'unknown');
    return problem(502, 'No se pudo consultar la fuente de GitHub');
  }
}
