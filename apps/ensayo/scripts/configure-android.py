#!/usr/bin/env python3
"""Apply reproducible Proyecta settings after `bun run android:init` (CLI pinned)."""
from pathlib import Path
import re
import os
import shutil
import subprocess

root = Path(__file__).resolve().parents[1]
android = root / 'src-tauri/gen/android'
# Keep Gradle optimizations explicit and idempotent after every Tauri init.
properties = android / 'gradle.properties'
settings = properties.read_text() if properties.exists() else ''
names = ['org.gradle.caching', 'org.gradle.parallel']
lines = [line for line in settings.splitlines()
         if not any(re.match(rf'\s*{re.escape(name)}\s*=', line) for name in names)]
settings = '\n'.join(lines).rstrip() + '\n' + ''.join(f'{name}=true\n' for name in names)
properties.write_text(settings)
# Validation builds are unsigned: never generate a replacement for the existing key.
validation = os.environ.get('PROYECTA_ANDROID_VALIDATION') == '1'
keystore = Path.home() / '.android/proyecta-ensayo-preview.jks'
if not validation:
    import hashlib
    if not keystore.exists():
        raise SystemExit('Distribución bloqueada: falta la clave original de Ensayo. Usa PROYECTA_ANDROID_VALIDATION=1 para compilar sin firma.')
    certificate = subprocess.check_output(['keytool', '-exportcert', '-keystore', str(keystore), '-storepass', 'android', '-alias', 'androiddebugkey'])
    if hashlib.sha256(certificate).hexdigest() != 'ec7beffe8f363dd048d0ae2a8d2980d35663d844d16884cf8107e143044e1128':
        raise SystemExit('Distribución bloqueada: certificado incompatible con las APK existentes.')
gradle = android / 'app/build.gradle.kts'
text = gradle.read_text()
if not validation and 'proyecta-ensayo-preview.jks' not in text:
    text = text.replace('    buildTypes {', """    signingConfigs {
        getByName("debug") {
            storeFile = file(System.getProperty("user.home") + "/.android/proyecta-ensayo-preview.jks")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }
    buildTypes {""")
text = text.replace('compileSdk = 37', 'compileSdk = 36').replace('targetSdk = 37', 'targetSdk = 36')
# Preview builds can be installed without store credentials. Keep a separate app ID
# so these test signatures never conflict with a future production release.
text = text.replace('applicationId = "es.proyecta.ensayo"', 'applicationId = "es.proyecta.ensayo.preview"')
text = text.replace('getByName("release") {\n            signingConfig = signingConfigs.getByName("debug")', 'getByName("release") {')
if not validation:
    text = text.replace('getByName("release") {', 'getByName("release") {\n            signingConfig = signingConfigs.getByName("debug")')
# HTTP is used only by the native, IP-restricted, local-network download command.
# The WebView CSP still forbids remote scripts, pages and arbitrary fetch requests.
text = text.replace('manifestPlaceholders["usesCleartextTraffic"] = "false"', 'manifestPlaceholders["usesCleartextTraffic"] = "true"')
gradle.write_text(text)
hook = android / 'buildSrc/src/main/java/es/proyecta/ensayo/kotlin/BuildTask.kt'
text = hook.read_text()
# Tauri init records the invoking package manager (bun, node, cargo...).
# This hook always passes a JS entry point, so its executable must be Node.
text = re.sub(r'val executable = [^\n]+', 'val executable = """node""";', text, count=1)
start = text.index('        val args = listOf(')
end = text.index('\n', start)
text = text[:start] + '        val args = listOf("../../../node_modules/@tauri-apps/cli/tauri.js", "android", "android-studio-script");' + text[end:]
hook.write_text(text)
activity = android / 'app/src/main/java/es/proyecta/ensayo/MainActivity.kt'
activity.write_text('''package es.proyecta.ensayo

import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { view, insets ->
      val padding = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(padding.left, padding.top, padding.right, padding.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }
}
''')
# A compact vector app icon; no generated binaries need to be committed.
res = android / 'app/src/main/res'
(res / 'drawable/proyecta_icon.xml').write_text('''<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
<path android:fillColor="#6154C7" android:pathData="M0,0h108v108h-108z"/>
<path android:fillColor="#FFFFFF" android:pathData="M35,29h22c15,0 23,8 23,21s-8,21 -23,21h-9v15h-13zM48,41v18h9c7,0 10,-3 10,-9s-3,-9 -10,-9z"/>
</vector>''')
manifest = android / 'app/src/main/AndroidManifest.xml'
text = manifest.read_text().replace('@mipmap/ic_launcher', '@drawable/proyecta_icon')
# The private database now stores a runtime Turso token: exclude it from backups.
text = text.replace('android:allowBackup="true"', 'android:allowBackup="false"')
if 'android:allowBackup=' not in text:
    text = text.replace('<application', '<application android:allowBackup="false"', 1)
if 'android:windowSoftInputMode=' not in text:
    text = text.replace('android:exported="true">', 'android:exported="true"\n            android:windowSoftInputMode="adjustResize">')
# Exclude private credentials and SQLite WALs from both cloud and device transfer.
xml = res / 'xml'
xml.mkdir(exist_ok=True)
exclusions = ''.join(f'<exclude domain="{domain}" path="."/>' for domain in ['root','file','database','sharedpref'])
(xml / 'proyecta_backup_rules.xml').write_text('<full-backup-content>'+exclusions+'</full-backup-content>')
(xml / 'proyecta_data_extraction_rules.xml').write_text('<data-extraction-rules><cloud-backup>'+exclusions+'</cloud-backup><device-transfer>'+exclusions+'</device-transfer></data-extraction-rules>')
if 'android:fullBackupContent=' not in text:
    text = text.replace('<application', '<application android:fullBackupContent="@xml/proyecta_backup_rules"', 1)
if 'android:dataExtractionRules=' not in text:
    text = text.replace('<application', '<application android:dataExtractionRules="@xml/proyecta_data_extraction_rules"', 1)
manifest.write_text(text)
# Do not leave an unused generated raster icon in the preview package.
print('Android configurado: API 36, APK de pruebas, red local y áreas seguras.')
