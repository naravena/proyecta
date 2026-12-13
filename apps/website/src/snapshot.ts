import { GitHub, isCiRun } from './github';
import { snapshot } from './qa';

const id = Number(process.argv[2]);
if (!Number.isSafeInteger(id) || id < 1 || !process.env.GITHUB_TOKEN) throw new Error('Se requiere ID autorizado y GITHUB_TOKEN');
const client = new GitHub(process.env.GITHUB_TOKEN);
const run = await client.run(id);
if (!isCiRun(run) || run.status !== 'completed') throw new Error('Ejecución fuera de alcance');
const expectedAttempt = Number(process.argv[3]);
if (run.run_attempt !== expectedAttempt) throw new Error('La ejecución ya corresponde a otro intento');
const data = await snapshot(client, run, new Date().toISOString());
await Bun.write('website-snapshot.json', JSON.stringify(data));
