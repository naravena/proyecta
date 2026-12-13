import { XMLParser } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import { GitHub, type Artifact, type Job, type Run } from './github';

export function scenarios(source: string, domain: string) {
  const clean = source.replace(/\r\n/g, '\n');
  const headers = [...clean.matchAll(/^\s*@(?<id>QA-[A-Z]+-\d{3})\s+@(?<priority>P[0-2])\s+@(?<level>\w+)\s+@(?<status>\w+)[ \t]*\n[ \t]*(?:Escenario|Esquema del escenario): (?<title>[^\n]+)/gm)];
  return headers.map((header, index) => {
    const body = clean.slice(header.index! + header[0].length, headers[index + 1]?.index ?? clean.length);
    const { id, priority, level, status, title } = header.groups!;
    return { id, priority, level, status, title, domain, body: body.trim(), refs: [...body.matchAll(/^\s*# Prueba: ([^\n]+)$/gm)].map(m => m[1]) };
  });
}

export function unzipEntries(bytes: Uint8Array, select: (name: string) => boolean, maxBytes: number) {
  let total = 0;
  return unzipSync(bytes, { filter(entry) {
    if (!select(entry.name) || entry.name.split('/').includes('..')) return false;
    total += entry.originalSize;
    if (total > maxBytes) throw new Error('Contenido descomprimido demasiado grande');
    return true;
  } });
}

interface Issue { '@_message'?: string; '#text'?: string }
interface Case { '@_name'?: string; '@_classname'?: string; '@_time'?: string; failure?: Issue; error?: Issue; skipped?: Issue }
interface Suite { testsuite?: Suite | Suite[]; testcase?: Case | Case[] }
const array = <T>(value?: T | T[]) => value === undefined ? [] : Array.isArray(value) ? value : [value];
const seconds = (value?: string) => Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
const xml = new XMLParser({ ignoreAttributes: false, parseTagValue: false, processEntities: false });

export function report(source: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('DTD no permitida');
  const tree = xml.parse(source) as { testsuites?: Suite; testsuite?: Suite | Suite[] };
  if (!tree.testsuites && !tree.testsuite) throw new Error('Informe JUnit inválido');
  function cases(suite: Suite): Case[] {
    return [...array(suite.testcase), ...array(suite.testsuite).flatMap(cases)];
  }
  const tests = (tree.testsuites ? cases(tree.testsuites) : array(tree.testsuite).flatMap(cases)).map(test => {
    const issue = test.error ?? test.failure;
    const result = test.error !== undefined ? 'error' : test.failure !== undefined ? 'fallo' : test.skipped !== undefined ? 'omitido' : 'correcto';
    return { name: test['@_name'] ?? 'Sin nombre', group: test['@_classname'] ?? '', result, duration: seconds(test['@_time']),
      diagnostic: (typeof issue === 'string' ? issue : [issue?.['@_message'], issue?.['#text']].filter(Boolean).join('\n')).slice(0, 8000) };
  });
  return { tests, totals: {
    correctos: tests.filter(test => test.result === 'correcto').length,
    fallidos: tests.filter(test => test.result === 'fallo').length,
    errores: tests.filter(test => test.result === 'error').length,
    omitidos: tests.filter(test => test.result === 'omitido').length,
    segundos: tests.reduce((sum, test) => sum + test.duration, 0),
  } };
}

export async function reports(client: GitHub, artifact: Artifact) {
  const entries = unzipEntries(await client.archive(artifact), name => /\.xml$/i.test(name), 2_500_000);
  return Object.entries(entries).map(([name, bytes]) => ({ name, ...report(strFromU8(bytes)) }));
}

export interface Snapshot {
  schema: 1;
  generatedAt: string;
  run: Run;
  jobs: Pick<Job, 'id' | 'name' | 'conclusion' | 'started_at' | 'completed_at'>[];
  reports: { artifact: string; file?: string; totals?: ReturnType<typeof report>['totals']; unavailable?: boolean }[];
}

export async function snapshot(client: GitHub, run: Run, generatedAt: string): Promise<Snapshot> {
  const [jobs, artifacts] = await Promise.all([client.jobs(run.id, run.run_attempt), client.artifacts(run.id)]);
  const summaries: Snapshot['reports'] = [];
  for (const artifact of artifacts) {
    try {
      const parsed = await reports(client, artifact);
      if (!parsed.length) summaries.push({ artifact: artifact.name, unavailable: true });
      for (const file of parsed) summaries.push({ artifact: artifact.name, file: file.name, totals: file.totals });
    } catch {
      summaries.push({ artifact: artifact.name, unavailable: true });
    }
  }
  return { schema: 1, generatedAt, run, jobs: jobs.map(({ id, name, conclusion, started_at, completed_at }) =>
    ({ id, name, conclusion, started_at, completed_at })), reports: summaries };
}

export async function readSnapshot(client: GitHub, artifact: Artifact) {
  const entries = unzipEntries(await client.archive(artifact), name => name === 'website-snapshot.json', 150_000);
  if (!entries['website-snapshot.json']) throw new Error('Snapshot no disponible');
  const data = JSON.parse(strFromU8(entries['website-snapshot.json'])) as Snapshot;
  if (data.schema !== 1) throw new Error('Versión de snapshot no compatible');
  return data;
}
