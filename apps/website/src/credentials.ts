import { passwordHash } from './auth';
const random = (length: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(length))).toString('hex');
const password = random(24);
console.log('Contraseña (guardar en un gestor): ' + password);
console.log('ADMIN_PASSWORD_HASH=' + await passwordHash(password));
console.log('SESSION_SECRET=' + random(32));
