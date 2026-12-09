"""Signing guards: synthetic Android project, never a real keystore or device."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


class AndroidConfigTests(unittest.TestCase):
    def test_validation_is_unsigned_and_idempotent(self):
        self.configure(validation=True)

    def test_distribution_without_original_key_fails_closed(self):
        self.configure(validation=False)

    def configure(self, *, validation):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            script = root / 'scripts/configure-android.py'
            script.parent.mkdir()
            shutil.copyfile(Path(__file__).parents[1] / 'scripts/configure-android.py', script)
            android = root / 'src-tauri/gen/android'
            files = {
                'app/build.gradle.kts': 'applicationId = "es.proyecta.ensayo"\n    buildTypes {\n        getByName("release") {\n            signingConfig = signingConfigs.getByName("debug")\n        }\n    }',
                'buildSrc/src/main/java/es/proyecta/ensayo/kotlin/BuildTask.kt': 'val executable = "bun";\n        val args = listOf("old");\n',
                'app/src/main/AndroidManifest.xml': '<application android:allowBackup="true"><activity android:exported="true"></activity></application>',
            }
            for name, content in files.items():
                path = android / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding='utf-8')
            (android / 'app/src/main/res/drawable').mkdir(parents=True)
            (android / 'app/src/main/java/es/proyecta/ensayo').mkdir(parents=True)
            env = dict(os.environ, USERPROFILE=str(root), HOME=str(root),
                       PROYECTA_ANDROID_VALIDATION='1' if validation else '0',
                       PYTHONUTF8='1')
            def execute():
                return subprocess.run([sys.executable, str(script)], env=env,
                                      capture_output=True, text=True, encoding='utf-8')
            first = execute()
            self.assertFalse((root / '.android/proyecta-ensayo-preview.jks').exists())
            if not validation:
                self.assertNotEqual(first.returncode, 0)
                self.assertIn('Distribución bloqueada', first.stderr)
                return
            self.assertEqual(first.returncode, 0, first.stderr)
            gradle = android / 'app/build.gradle.kts'
            expected = gradle.read_text(encoding='utf-8')
            self.assertNotIn('signingConfig', expected)
            self.assertIn('es.proyecta.ensayo.preview', expected)
            second = execute()
            self.assertEqual(second.returncode, 0, second.stderr)
            self.assertEqual(gradle.read_text(encoding='utf-8'), expected)


if __name__ == '__main__':
    unittest.main()
