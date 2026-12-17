import {handle as handleApi} from './api.generated.js';

const names = [
  'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'BOOTSTRAP_TOKEN',
  'RATE_LIMIT_KEY', 'ALLOWED_ORIGIN', 'RP_ID', 'PLATFORM_ADMIN_TOKEN',
] as const;
const env = Object.fromEntries(names.map(name => [name, Deno.env.get(name) ?? '']));

export function handle(request: Request) {
  const url = new URL(request.url);
  const mount = ['/functions/v1/proyecta', '/proyecta'].find(
    prefix => url.pathname.startsWith(prefix + '/v1/'),
  );
  if (!mount) return new Response(null, {status: 404});
  // Supabase terminates public TLS; the internal request can use HTTP.
  // Do not infer the public scheme from client-supplied forwarding headers.
  url.protocol = 'https:';
  url.pathname = url.pathname.slice(mount.length);

  // Until a trusted gateway identity is documented, use a shared ceiling.
  // Clients cannot bypass it by forging IP or rotating an invalid bearer.
  return handleApi(new Request(url, request), env, 'supabase-shared');
}

Deno.serve(handle);
