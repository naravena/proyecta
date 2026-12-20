// El enlace y su clave permanecen exclusivamente en memoria, fuera del estado y del DOM.
let session = null;
let generation = 0;
let seq = 0;

function parseLink(value) {
  const url = new URL(value);
  const octets = url.hostname.split('.').map(Number);
  const privateIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname) && octets.every(n => n <= 255) &&
    (octets[0] === 10 || octets[0] === 127 || (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 169 && octets[1] === 254));
  const role = url.searchParams.get('role');
  const key = url.searchParams.get('key');
  if (url.protocol !== 'http:' || !privateIp || url.username || url.password || url.pathname !== '/' || url.hash ||
      !['remote', 'stage'].includes(role) || !/^[0-9a-f]{32}$/i.test(key || '') ||
      [...url.searchParams.keys()].some(k => !['role', 'key'].includes(k)) || url.searchParams.getAll('key').length !== 1 || url.searchParams.getAll('role').length !== 1) {
    throw new Error('Usa un enlace privado de Control o Escenario de Proyecta.');
  }
  return { origin: url.origin, hostLabel: url.host, role, key };
}

async function request(current, path, command) {
  const url = new URL(path, current.origin);
  url.searchParams.set('role', current.role);
  url.searchParams.set('key', current.key);
  const response = await fetch(url, { method: command ? 'POST' : 'GET', headers: command ? { 'content-type': 'application/json' } : {},
    body: command ? JSON.stringify(command) : undefined, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (response.status === 403) {
    const err = new Error('El enlace ha caducado o no corresponde al rol indicado.');
    err.status = 403;
    throw err;
  }
  if (!response.ok) throw new Error('No se pudo acceder al PC. Revisa el enlace y la conexión.');
  return response.json();
}

export async function connect(value) {
  const current = parseLink(value);
  const revision = ++generation;
  const order = ++seq;
  const snapshot = await request(current, '/api/state');
  if (generation !== revision) throw new Error('La conexión fue cancelada.');
  seq = Math.max(seq, order);
  session = current;
  return { session: { connected: true, role: current.role, hostLabel: current.hostLabel }, snapshot: normalize(snapshot, current) };
}
function normalize(snapshot, current) {
  return { ...snapshot, hostLabel: current.hostLabel, role: current.role,
    outputs: [{ id: 'projector', label: 'Principal', description: 'Proyección principal' }, { id: 'stage', label: 'Escenario', description: 'Retorno de escenario' }],
    service: (snapshot.service || []).map(entry => current.role === 'stage' ? entry : { ...entry, notes: '' }) };
}
export async function refresh() {
  const current = session;
  if (!current) throw new Error('No hay conexión activa.');
  const order = ++seq;
  const result = await request(current, '/api/state');
  if (session !== current || order !== seq) throw new Error('La respuesta quedó obsoleta.');
  return normalize(result, current);
}
export async function action(command) {
  const current = session;
  if (!current || current.role !== 'remote') throw new Error('Escenario es solo lectura.');
  const order = ++seq;
  const result = await request(current, '/api/action', command);
  if (session !== current) throw new Error('La conexión cambió.');
  seq = Math.max(seq, order);
  return normalize(result, current);
}
export function disconnect() { generation++; seq++; session = null; }
