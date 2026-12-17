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

function login(message = '', status = 200, next = '/admin') {
  return html(layout('Acceso privado', `<form class="login" method="post" action="/admin/login">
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

export async function handle(request: Request, env: Env, fetcher = fetch): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  try {
    if (path === '/novedades' && request.method === 'GET') return html(await published(new GitHub(undefined, fetcher)), 200, true);
    if (!/^\/admin(?:\/|$)/.test(path)) return problem(404, 'Página no encontrada');
    if (!['GET', 'HEAD', 'POST'].includes(request.method)) return problem(405, 'Método no permitido');
    if (request.method === 'POST' && request.headers.get('Origin') !== url.origin) return problem(403, 'Origen no autorizado');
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
    if (path === '/admin/churches' || path === '/admin/churches/reset') {
      if (!env.PLATFORM_API_BASE || !/^[a-f0-9]{64}$/.test(env.PLATFORM_ADMIN_TOKEN || '')) return problem(503, 'Backoffice no configurado');
      let base: URL;
      try { base = new URL(env.PLATFORM_API_BASE); } catch { return problem(503, 'Backoffice no configurado'); }
      if (base.protocol !== 'https:' || !['/v1','/functions/v1/proyecta/v1'].includes(base.pathname) || base.search || base.hash || base.username || base.password) return problem(503, 'Backoffice no configurado');
      const headers = { Authorization: `Bearer ${env.PLATFORM_ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
      if (path === '/admin/churches/reset' && request.method === 'POST') {
        const form=await smallForm(request), workspaceId=form?.get('workspaceId'),userId=form?.get('userId'),operationId=form?.get('operationId');
        if (!workspaceId || !userId || !operationId || !/^[a-f0-9-]{36}$/i.test(workspaceId) || !/^[a-f0-9-]{36}$/i.test(userId) || !/^[a-f0-9-]{36}$/i.test(operationId)) return problem(400,'Solicitud no válida');
        const response=await fetcher(base.href+'/platform/reset',{method:'POST',headers:{...headers,'Idempotency-Key':operationId},body:JSON.stringify({workspaceId,userId}),redirect:'error'});
        if (!response.ok) return problem(502,'No se pudo restablecer la cuenta');
        const data=await response.json() as {temporaryPassword?:unknown};
        if (typeof data.temporaryPassword !== 'string' || !/^\d{15}$/.test(data.temporaryPassword)) return problem(502,'Respuesta no válida');
        return html(layout('Contraseña temporal',`<p>Comunica esta contraseña de 15 dígitos por un canal seguro. Se muestra una sola vez y caduca en 15 minutos.</p><p><strong>${esc(data.temporaryPassword)}</strong></p><p>La contraseña de la bóveda local no cambia.</p><p><a href="/admin/churches">Volver a iglesias</a></p>`));
      }
      if (path !== '/admin/churches' || request.method !== 'GET') return problem(405,'Método no permitido');
      const response=await fetcher(base.href+'/platform/workspaces',{headers,redirect:'error'});
      if (!response.ok) { console.error('Backoffice API status:', response.status); return problem(502,'No se pudieron consultar las iglesias'); }
      const data=await response.json() as {total:number,workspaces:Array<{id:string,name:string,status:string,members:Array<{userId:string,name:string,role:string,status:string}>}>};
      if (!Array.isArray(data.workspaces)) return problem(502,'Respuesta no válida');
      const churches=data.workspaces.map(w=>`<section><h2>${esc(w.name)}</h2><p>${esc(w.id)} · ${esc(w.status)}</p><ul>${w.members.map(m=>`<li>${esc(m.name)} · ${esc(m.userId)} · ${esc(m.role)} · ${esc(m.status)}${m.role==='admin' && m.status==='active' && w.status==='active' ? `<form method="post" action="/admin/churches/reset"><input type="hidden" name="workspaceId" value="${esc(w.id)}"><input type="hidden" name="userId" value="${esc(m.userId)}"><input type="hidden" name="operationId" value="${crypto.randomUUID()}"><button>Generar contraseña temporal</button></form>`:''}</li>`).join('')}</ul></section>`).join('');
      return html(layout('Iglesias',`<p>Total: ${esc(data.total)}</p><p>Comprueba la identidad de la persona antes de restablecer su acceso. Este reset no desbloquea la bóveda local.</p>${churches}`));
    }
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
