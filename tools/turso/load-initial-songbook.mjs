import { readFile } from 'node:fs/promises';
import { createClient } from '@libsql/client';
import { executeImport, describeImportError } from './initial-import.mjs';

let client;
try {
  const url=process.env.TURSO_DATABASE_URL?.trim();
  const authToken=process.env.TURSO_AUTH_TOKEN?.trim();
  if(url!=='libsql://proyecta-dev-naravena.aws-eu-west-1.turso.io') throw new Error('Invalid target');
  if(!authToken) {
    console.error('Falta el secreto TURSO_AUTH_TOKEN de lectura y escritura en el repositorio.');
    process.exitCode=1;
  } else {
    const sql=await readFile(new URL('../../database/imports/proyecta-inicial.sql',import.meta.url),'utf8');
    client=createClient({url,authToken});
    const total=await executeImport(client,sql);
    console.log(`Carga inicial completada. Canciones activas en la base: ${total}. Las canciones ya existentes se han conservado.`);
  }
} catch(error) {
  // Show the bounded SQL/transport error, stripping credentials; never dump a request.
  console.error(describeImportError(error,process.env.TURSO_AUTH_TOKEN?.trim()));
  console.error('No se pudo confirmar la carga. Revisa el esquema de la base, los permisos del token y la conexión. La operación se puede repetir sin duplicar canciones.');
  process.exitCode=1;
} finally {client?.close();}
