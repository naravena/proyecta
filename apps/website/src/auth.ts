export interface AuthEnv {
  ADMIN_USER?: string;
  ADMIN_PASSWORD_HASH?: string;
  SESSION_SECRET?: string;
}
const encoder = new TextEncoder();
const cookie = '__Host-proyecta_admin';
const lifetime = 60 * 60 * 4;
const toHex = (value: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(value), byte => byte.toString(16).padStart(2, '0')).join('');

export async function passwordHash(password: string, salt = toHex(crypto.getRandomValues(new Uint8Array(24)))) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`proyecta-password-v1:${salt}:${password}`));
  return `sha256:${salt}:${toHex(digest)}`;
}

export function configured(env: AuthEnv) {
  return Boolean(env.ADMIN_USER && env.SESSION_SECRET && /^[a-f0-9]{64}$/.test(env.SESSION_SECRET) &&
    /^sha256:[a-f0-9]{48}:[a-f0-9]{64}$/.test(env.ADMIN_PASSWORD_HASH ?? ''));
}

function equal(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function credentials(env: AuthEnv, user: string, password: string) {
  if (!configured(env) || !/^[a-f0-9]{48}$/.test(password) || user.length > 128) return false;
  const expected = env.ADMIN_PASSWORD_HASH!;
  const verified = equal(await passwordHash(password, expected.split(':')[1]), expected);
  return equal(env.ADMIN_USER!, user) && verified;
}

async function signingKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function sessionCookie(value: string, maxAge: number, name = cookie) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

export async function startSession(env: AuthEnv, now = Date.now(), name = cookie) {
  const expiry = Math.floor(now / 1000) + lifetime;
  const nonce = toHex(crypto.getRandomValues(new Uint8Array(18)));
  const body = `${expiry}.${nonce}`;
  const mac = await crypto.subtle.sign('HMAC', await signingKey(env.SESSION_SECRET!), encoder.encode(body));
  return sessionCookie(`${body}.${toHex(mac)}`, lifetime, name);
}

export const endSession = (name = cookie) => sessionCookie('', 0, name);

export async function hasSession(request: Request, env: AuthEnv, now = Date.now(), name = cookie) {
  if (!configured(env)) return false;
  const token = request.headers.get('Cookie')?.split(/;\s*/).find(part => part.startsWith(name + '='))?.slice(name.length + 1);
  const match = /^(\d{10})\.([a-f0-9]{36})\.([a-f0-9]{64})$/.exec(token ?? '');
  if (!match || Number(match[1]) <= Math.floor(now / 1000)) return false;
  const mac = Uint8Array.from(match[3].match(/../g)!, pair => parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', await signingKey(env.SESSION_SECRET!), mac, encoder.encode(`${match[1]}.${match[2]}`));
}

const attempts = new Map<string, { until: number; count: number }>();
const windowMs = 10 * 60_000;

export function allowAttempt(ip: string, now = Date.now()) {
  let attempt = attempts.get(ip);
  if (!attempt || attempt.until <= now) {
    if (attempts.size >= 4096) {
      for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
      if (attempts.size >= 4096) return false;
    }
    attempt = { until: now + windowMs, count: 0 };
    attempts.set(ip, attempt);
  }
  attempt.count++;
  return attempt.count <= 5;
}
