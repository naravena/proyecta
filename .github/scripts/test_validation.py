import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from retry_maven import run, transient_download
from scope import classify, select


class Validation(unittest.TestCase):
    def test_web_production_deploy_requires_validated_main_push(self):
        workflow = Path('.github/workflows/web.yml').read_text(encoding='utf-8')
        self.assertIn('environment: website-production', workflow)
        self.assertIn('needs: [scope, web]', workflow)
        self.assertIn("github.event_name == 'push' && github.ref == 'refs/heads/main'", workflow)
        self.assertIn("needs.scope.outputs.web == 'true'", workflow)
        self.assertLess(workflow.index('bun run test:pwa'), workflow.index('name: Upload validated web build'))
        self.assertLess(workflow.index('bun run test:pwa-api'), workflow.index('name: Upload validated web build'))
        self.assertIn('uses: actions/download-artifact@v8', workflow)
        self.assertIn('wrangler@4.172.1 pages deploy', workflow)
        self.assertIn('--project-name=proyecta-ensayo --branch=main', workflow)

    def test_real_push_and_pr_diffs_select_transitive_consumers(self):
        cases = {
            'apps/ensayo/tests/local-api.test.mjs': ('web',),
            'docs/STATUS.md': (),
            'apps/website/src/server.ts': ('web',),
            'apps/ensayo/functions/admin/[[path]].ts': ('web',),
            'apps/ensayo/tests/backoffice.test.ts': ('web',),
            '.github/workflows/website.yml': (),
            '.github/workflows/website-publish.yml': (),
            '.github/workflows/website-snapshot.yml': (),
            'contracts/openapi.yaml': ('native', 'desktop', 'ensayo', 'sync', 'web', 'api', 'full'),
            'apps/shared-web/collaboration.js': ('desktop', 'ensayo', 'web'),
            'apps/api/src/sync.ts': ('ensayo', 'web', 'api'),
            'crates/core-engine/src/lib.rs': ('native', 'desktop', 'ensayo', 'sync', 'web'),
            'apps/desktop/tests/collaboration.mjs': ('ensayo',),
            'apps/desktop/tests/e2e.mjs': ('desktop',),
            'apps/ensayo/tests/web.mjs': ('web',),
            'apps/ensayo/src-tauri/icons/icon.png': ('web',),
            'crates/turso-sync/src/lib.rs': ('native', 'ensayo', 'sync'),
            'apps/ensayo/scripts/configure-android.py': ('ensayo', 'android'),
            'apps/ensayo/package.json': ('ensayo', 'web', 'android'),
            '.github/workflows/api.yml': ('native', 'desktop', 'ensayo', 'sync', 'web', 'api', 'full'),
            'new-component/file': ('native', 'desktop', 'ensayo', 'sync', 'web', 'api', 'full'),
        }
        with TemporaryDirectory() as work:
            def git(*args):
                return subprocess.check_output(['git', '-C', work, *args], text=True).strip()

            def diff(command, **kwargs):
                return subprocess.run(command, cwd=work, **kwargs)

            git('init', '-q', '-b', 'main')
            git('config', 'user.email', 'qa@example.invalid')
            git('config', 'user.name', 'Synthetic QA')
            git('config', 'commit.gpgsign', 'false')
            git('commit', '-qm', 'base', '--allow-empty')
            base = git('rev-parse', 'HEAD')
            git('commit', '-qm', 'advance main', '--allow-empty')
            ahead = Path(work, 'apps', 'api', 'src', 'main-only.ts')
            ahead.parent.mkdir(parents=True)
            ahead.touch()
            git('add', '.')
            git('commit', '-qm', 'main-only')
            main = git('rev-parse', 'HEAD')
            for path, expected in cases.items():
                with self.subTest(path=path):
                    git('checkout', '--detach', '-q', base)
                    changed = Path(work, path)
                    changed.parent.mkdir(parents=True, exist_ok=True)
                    changed.touch()
                    git('add', '.')
                    git('commit', '-qm', 'change')
                    head = git('rev-parse', 'HEAD')
                    for name, event in (
                        ('push', {'ref': 'refs/heads/main', 'before': base}),
                        ('pull_request', {'pull_request': {
                            'base': {'sha': main, 'ref': 'main'}, 'head': {'sha': head},
                        }}),
                    ):
                        with self.subTest(event=name):
                            self.assertEqual({k for k, v in select(event, name, diff).items() if v},
                                             set(expected))

    def test_fallback_and_regression_do_not_imply_packaging(self):
        for result in (
            select({'before': '0' * 40}, 'push'),
            select({'before': 'missing'}, 'push'),
            select({'before': 'HEAD'}, 'push',
                   lambda *a, **k: subprocess.CompletedProcess(a, 0, b'incomplete')),
            select({'before': 'HEAD', 'head_commit': {'message': '[full-ci]'}}, 'push'),
            select({}, 'workflow_dispatch'),
        ):
            self.assertTrue(result['full'] and result['web'] and result['api'])
            self.assertFalse(result['android'])
        self.assertTrue(select({'inputs': {'package_android': 'true'}}, 'workflow_dispatch')['android'])
        self.assertFalse(classify(['apps/ensayo/src-tauri/src/lib.rs'])['android'])

    def test_only_maven_downloads_retry(self):
        self.assertTrue(transient_download("Could not GET 'https://repo.maven.apache.org/maven2/a.jar'. Received status code 429 from server"))
        for message in ['Compilation failed', 'HTTP 429', "Could not GET 'https://evil.test/a'. Received status code 429", "Could not GET 'https://repo.maven.apache.org/maven2/a.jar'. Received status code 404"]:
            self.assertFalse(transient_download(message))

    def test_bounded_retries_preserve_exit(self):
        calls, delays = [], []
        def execute(command, **kwargs):
            calls.append(command)
            return subprocess.CompletedProcess(command, 7, "Could not GET 'https://repo.maven.apache.org/maven2/a'. Received status code 429\n")
        self.assertEqual(run(['synthetic'], execute, delays.append), 7)
        self.assertEqual(delays, [30, 60])
        self.assertEqual(len(calls), 3)
        calls.clear()
        def compile_failure(command, **kwargs):
            calls.append(command)
            return subprocess.CompletedProcess(command, 2, 'Compilation failed\n')
        self.assertEqual(run(['synthetic'], compile_failure, delays.append), 2)
        self.assertEqual(len(calls), 1)


if __name__ == '__main__':
    unittest.main()
