export const repo = 'naravena/proyecta';
export const github = `https://github.com/${repo}`;
export const CI = ['core-tests.yml', 'api.yml', 'web.yml', 'ensayo-android.yml', 'website.yml'];
const evidence = /^(?:desktop|data-contracts|web|ensayo-ui|website)-test-results$|^api-worker-test-results-(?:ubuntu|windows|macos)-latest$/;

export interface Commit { sha: string; commit: { message: string; committer: { date: string } } }
export interface Release { name: string | null; tag_name: string; published_at: string; prerelease: boolean; draft: boolean; assets: { id: number; name: string }[] }
export interface Run { id: number; name: string; path: string; head_sha: string; head_branch: string; event: string; status: string; conclusion: string | null; run_attempt: number; created_at: string; updated_at: string }
export interface Job { id: number; name: string; status: string; conclusion: string | null; started_at: string; completed_at: string | null; steps?: { name: string; conclusion: string | null }[] }
export interface Artifact { id: number; name: string; expired: boolean; size_in_bytes: number; expires_at: string }

export class GitHub {
  private readonly fetcher: typeof fetch;

  constructor(private token?: string, fetcher = fetch) {
    this.fetcher = fetcher.bind(globalThis);
  }

  private async request(path: string, accept = 'application/vnd.github+json') {
    const headers = new Headers({ Accept: accept, 'User-Agent': 'proyecta-website', 'X-GitHub-Api-Version': '2022-11-28' });
    if (this.token) headers.set('Authorization', 'Bearer ' + this.token);
    return this.fetcher(`https://api.github.com/repos/${repo}${path}`, { headers, redirect: 'manual' });
  }

  private async json<T>(path: string): Promise<T> {
    const response = await this.request(path);
    if (!response.ok) throw new Error(`GitHub respondió ${response.status}`);
    return response.json();
  }

  commits() { return this.json<Commit[]>('/commits?sha=main&per_page=8'); }
  async releases() {
    return (await this.json<Release[]>('/releases?per_page=12')).filter(r => !r.draft);
  }

  async documents(sha: string) {
    if (!/^[\da-f]{40}$/.test(sha)) throw new Error('SHA inválido');
    const data = await this.json<{ truncated: boolean; tree: { type: string; path: string }[] }>(`/git/trees/${sha}?recursive=1`);
    if (data.truncated) throw new Error('Índice GitHub incompleto');
    return data.tree.filter(entry => entry.type === 'blob' && (isDoc(entry.path) || isFeature(entry.path))).map(entry => entry.path).sort();
  }

  async file(path: string, sha: string) {
    if ((!isDoc(path) && !isFeature(path)) || !/^[\da-f]{40}$/.test(sha)) throw new Error('Fuente no autorizada');
    const url = path.split('/').map(encodeURIComponent).join('/');
    const response = await this.request(`/contents/${url}?ref=${sha}`, 'application/vnd.github.raw+json');
    if (!response.ok) throw new Error(`GitHub respondió ${response.status}`);
    return response.text();
  }

  async runs() {
    const result = await this.json<{ workflow_runs: Run[] }>('/actions/runs?branch=main&per_page=60');
    return result.workflow_runs.filter(isCiRun);
  }

  async run(id: number): Promise<Run> {
    const { name, path, head_sha, head_branch, event, status, conclusion, run_attempt, created_at, updated_at } =
      await this.json<Run>(`/actions/runs/${id}`);
    return { id, name, path, head_sha, head_branch, event, status, conclusion, run_attempt, created_at, updated_at };
  }
  async jobs(id: number, attempt: number) {
    return (await this.json<{ jobs: Job[] }>(`/actions/runs/${id}/attempts/${attempt}/jobs?per_page=100`)).jobs;
  }

  async artifacts(id: number) {
    const data = await this.json<{ artifacts: Artifact[] }>(`/actions/runs/${id}/artifacts?per_page=100`);
    return data.artifacts.filter(a => evidence.test(a.name) || /^qa-snapshot-\d+-\d+$/.test(a.name));
  }

  async snapshotArtifacts() {
    const data = await this.json<{ workflow_runs: Run[] }>('/actions/workflows/website-snapshot.yml/runs?branch=main&status=success&per_page=10');
    const artifacts: Artifact[] = [];
    for (let offset = 0; offset < data.workflow_runs.length; offset += 5) {
      const results = await Promise.all(data.workflow_runs.slice(offset, offset + 5).map(run => this.artifacts(run.id)));
      artifacts.push(...results.flat());
    }
    return artifacts.filter(artifact => !artifact.expired);
  }

  async archive(artifact: Artifact) {
    if (artifact.expired) throw new Error('Artefacto caducado');
    if (artifact.size_in_bytes > 20_000_000) throw new Error('Artefacto demasiado grande');
    const result = await this.request(`/actions/artifacts/${artifact.id}/zip`);
    const url = new URL(result.headers.get('Location') ?? 'https://invalid.invalid');
    if (result.status !== 302 || url.protocol !== 'https:' ||
      !(url.hostname.endsWith('.blob.core.windows.net') || url.hostname.endsWith('.actions.githubusercontent.com'))) {
      throw new Error('Descarga de artefacto no disponible');
    }
    const archive = await this.fetcher(url, { redirect: 'error' });
    if (!archive.ok) throw new Error(`Artefacto no disponible (${archive.status})`);
    return new Uint8Array(await archive.arrayBuffer());
  }
}

export function isCiRun(run: Run) {
  return run.head_branch === 'main' && ['push', 'workflow_dispatch'].includes(run.event) &&
    CI.includes(run.path.split('@')[0].split('/').pop() ?? '');
}

export const isDoc = (path: string) => /^(?:AGENTS\.md|README\.md|docs\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.md|apps\/website\/README\.md)$/.test(path);
export const isFeature = (path: string) => /^docs\/qa\/features\/[a-z0-9_-]+\.feature$/.test(path);
export const releaseUrl = (tag: string) => `${github}/releases/tag/${encodeURIComponent(tag)}`;
