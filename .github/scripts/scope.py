"""Component selection shared by native validation workflows. Unknown input => full."""
import json
import os
import subprocess


def classify(paths, full):
    native = any(p.startswith(('crates/', 'contracts/fixtures/', 'apps/desktop/src-tauri/', 'apps/ensayo/src-tauri/')) or p in ('Cargo.toml', 'Cargo.lock') for p in paths)
    ui = any(p.startswith(('apps/desktop/web/', 'apps/desktop/tests/', 'apps/shared-web/', 'apps/ensayo/web/', 'apps/ensayo/tests/')) or p in ('bun.lock', 'package.json', 'tools/sync-client-assets.mjs') for p in paths)
    config = any(p.startswith('.github/scripts/') or p in ('.github/workflows/core-tests.yml', '.github/workflows/ensayo-android.yml') for p in paths)
    android = full or any(p.startswith(('apps/ensayo/src-tauri/gen/android/', 'apps/ensayo/scripts/')) or p == 'apps/ensayo/src-tauri/tauri.conf.json' for p in paths)
    apps = any(p.startswith(('apps/desktop/src-tauri/', 'apps/ensayo/src-tauri/')) for p in paths)
    return dict(native=full or native or config, ui=full or ui or config, android=android, full=full or apps)


if __name__ == '__main__':
    event = json.load(open(os.environ['GITHUB_EVENT_PATH'], encoding='utf-8'))
    base = event.get('pull_request', {}).get('base', {}).get('sha') or event.get('before')
    branch = os.environ.get('GITHUB_BASE_REF') or os.environ['GITHUB_REF_NAME']
    full = branch in ('main', 'feat/ecosystem-integration') or os.environ['GITHUB_EVENT_NAME'] == 'workflow_dispatch' or '[full-ci]' in (event.get('head_commit') or {}).get('message', '')
    if not base or base == '0' * 40:
        paths, full = [], True
    else:
        result = subprocess.run(['git', 'diff', '--name-only', base, 'HEAD'], capture_output=True, text=True)
        paths = result.stdout.splitlines()
        full = full or result.returncode != 0
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
        for key, value in classify(paths, full).items():
            print(f'{key}={str(value).lower()}', file=out)
