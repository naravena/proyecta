import { handle, type Env } from '../../../website/src/server';

export async function handleAdmin(request: Request, env: Env, fetcher: typeof fetch = fetch) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (path === '/admin') return new Response(null, { status: 303, headers: { Location: '/admin/churches', 'Cache-Control': 'private, no-store' } });
  const supportPath = /^\/admin\/churches\/devices(?:\/(?:login|logout|revoke|successor|reset|add|rename|remove))?$/.test(path);
  if (!supportPath && !['/admin/login', '/admin/logout', '/admin/churches'].includes(path)) {
    return new Response('No encontrado', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (path === '/admin/login' && !url.searchParams.has('next') && request.method !== 'POST') {
    url.searchParams.set('next', '/admin/churches');
    request = new Request(url, request);
  }
  return handle(request, env, fetcher);
}

export const onRequest = ({ request, env }: { request: Request; env: Env }) => handleAdmin(request, env);
