"""Select validation jobs from the complete Git diff, independently of packaging."""
import json
import os
import subprocess


VALIDATIONS = ('native', 'desktop', 'ensayo', 'sync', 'web', 'api')
DOCS = ('AGENTS.md', 'README.md', '.gitattributes', '.gitignore', '.graphifyignore')


def classify(paths, full=False, package_android=False):
    selected = set()
    for path in paths:
        if path.startswith('apps/website/src/') or path in ('apps/website/package.json', 'apps/website/bun.lock', 'apps/website/public/assets/site.css'):
            selected.add('web')
            continue
        if path.startswith('apps/website/') or path in (
            '.github/workflows/website.yml', '.github/workflows/website-publish.yml',
            '.github/workflows/website-snapshot.yml',
        ):
            continue
        if path.startswith('docs/') or path in DOCS or path.endswith('/AGENTS.md'):
            continue
        if path.startswith(('contracts/', '.github/')) or path in ('Cargo.toml', 'Cargo.lock', 'package.json', 'bun.lock'):
            full = True
        elif path.startswith('crates/core-engine/'):
            selected.update(('native', 'desktop', 'ensayo', 'sync', 'web'))
        elif path.startswith('crates/ensayo-web/') or path in ('tools/build-ensayo-web.mjs', 'apps/ensayo/src-tauri/icons/icon.png'):
            selected.add('web')
        elif path.startswith('crates/turso-sync/'):
            selected.update(('native', 'ensayo', 'sync'))
        elif path.startswith('crates/songbook-store/'):
            selected.update(('native', 'desktop', 'ensayo'))
        elif path.startswith(('apps/api/', 'database/', 'supabase/', 'tools/turso/')):
            selected.update(('api', 'ensayo', 'web'))  # Includes Desktop/Ensayo shared-client collaboration.
        elif path.startswith('apps/ensayo/scripts/') or path in (
            'tools/build-android-local.mjs', 'apps/ensayo/src-tauri/tauri.conf.json',
            'apps/ensayo/package.json',
        ) or path.startswith('apps/ensayo/src-tauri/gen/android/'):
            selected.add('ensayo')
            if path == 'apps/ensayo/package.json':
                selected.add('web')
            package_android = True
        elif path.startswith('apps/ensayo/src-tauri/'):
            selected.update(('native', 'ensayo'))
        elif path.startswith('apps/desktop/src-tauri/'):
            selected.update(('native', 'desktop', 'ensayo'))
        elif path == 'apps/desktop/tests/collaboration.mjs':
            selected.add('ensayo')
        elif path.startswith('apps/desktop/tests/'):
            selected.add('desktop')
        elif path.startswith('apps/desktop/'):
            selected.update(('desktop', 'ensayo'))
        elif path.startswith(('apps/shared-web/', 'apps/ensayo/tests/support/')) or path in (
            'tools/sync-client-assets.mjs', 'apps/ensayo/tests/tsconfig.json',
        ):
            selected.update(('desktop', 'ensayo', 'web'))
        elif path.startswith('apps/ensayo/functions/') or path == 'apps/ensayo/tests/backoffice.test.ts':
            selected.add('web')
        elif path.startswith('apps/ensayo/web/'):
            selected.update(('ensayo', 'web'))
        elif path in ('apps/ensayo/tests/web.mjs', 'apps/ensayo/tests/wasm.mjs', 'apps/ensayo/tests/local-api.test.mjs'):
            selected.add('web')
        elif path.startswith('apps/ensayo/tests/'):
            selected.add('ensayo')
        else:
            full = True
    return {**{job: full or job in selected for job in VALIDATIONS}, 'android': package_android, 'full': full}


def select(event, event_name, git=subprocess.run):
    pr = event.get('pull_request', {})
    base = pr.get('base', {}).get('sha') if event_name == 'pull_request' else event.get('before')
    inputs = event.get('inputs') or {}
    if event_name == 'workflow_dispatch':
        return classify([], True, inputs.get('package_android') in (True, 'true'))
    full = '[full-ci]' in (event.get('head_commit') or {}).get('message', '')
    if not base or base == '0' * 40:
        return classify([], True)
    revisions = [base, 'HEAD']
    if event_name == 'pull_request':
        head = pr.get('head', {}).get('sha')
        if not head:
            return classify([], True)
        revisions = [f'{base}...{head}']
    diff = git(['git', 'diff', '--name-only', '--no-renames', '-z', *revisions],
               capture_output=True)
    if diff.returncode or (diff.stdout and not diff.stdout.endswith(b'\0')):
        return classify([], True)
    return classify([p.decode('utf-8', errors='replace') for p in diff.stdout.split(b'\0') if p], full)


if __name__ == '__main__':
    with open(os.environ['GITHUB_EVENT_PATH'], encoding='utf-8') as source:
        event = json.load(source)
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
        for key, value in select(event, os.environ['GITHUB_EVENT_NAME']).items():
            print(f'{key}={str(value).lower()}', file=out)
