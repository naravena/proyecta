import subprocess
import unittest
from retry_maven import run, transient_download
from scope import classify


class Validation(unittest.TestCase):
    def test_shared_clients_validate_both_consumers_without_packaging(self):
        for path in ['apps/shared-web/collaboration.js','tools/sync-client-assets.mjs','apps/desktop/tests/collaboration.mjs']:
            result = classify([path], False)
            self.assertTrue(result['ui'])
            self.assertFalse(result['android'])
            self.assertFalse(result['full'])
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

    def test_backend_and_docs_never_package(self):
        for paths in [['apps/api/src/sync.ts'], ['docs/STATUS.md'], ['crates/turso-sync/src/lib.rs']]:
            result = classify(paths, False)
            self.assertFalse(result['android'])
            self.assertFalse(result['full'])
        self.assertTrue(classify(['crates/core-engine/src/lib.rs'], False)['native'])
        self.assertTrue(classify([], True)['android'])
        self.assertTrue(classify(['apps/ensayo/scripts/configure-android.py'], False)['android'])


if __name__ == '__main__':
    unittest.main()
