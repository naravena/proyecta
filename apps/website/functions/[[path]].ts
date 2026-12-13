import { handle, type Env } from '../src/server';
export function onRequest({ request, env }: { request: Request; env: Env }) {
  return handle(request, env);
}
