#!/usr/bin/env python3
"""Apply reproducible Proyecta settings after `npm run android:init` (CLI pinned)."""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
android = root / 'apps/mobile/src-tauri/gen/android'
gradle = android / 'app/build.gradle.kts'
text = gradle.read_text()
text = text.replace('compileSdk = 37', 'compileSdk = 36').replace('targetSdk = 37', 'targetSdk = 36')
# Preview builds can be installed without store credentials. Keep a separate app ID
# so these test signatures never conflict with a future production release.
text = text.replace('applicationId = "es.proyecta.ensayo"', 'applicationId = "es.proyecta.ensayo.preview"')
text = text.replace('getByName("release") {\n            signingConfig = signingConfigs.getByName("debug")', 'getByName("release") {')
text = text.replace('getByName("release") {', 'getByName("release") {\n            signingConfig = signingConfigs.getByName("debug")')
# HTTP is used only by the native, IP-restricted, local-network download command.
# The WebView CSP still forbids remote scripts, pages and arbitrary fetch requests.
text = text.replace('manifestPlaceholders["usesCleartextTraffic"] = "false"', 'manifestPlaceholders["usesCleartextTraffic"] = "true"')
gradle.write_text(text)
hook = android / 'buildSrc/src/main/java/es/proyecta/ensayo/kotlin/BuildTask.kt'
text = hook.read_text()
# Tauri init records the invoking package manager (npm, node, cargo...).
# This hook always passes a JS entry point, so its executable must be Node.
text = re.sub(r'val executable = [^\n]+', 'val executable = """node""";', text, count=1)
start = text.index('        val args = listOf(')
end = text.index('\n', start)
text = text[:start] + '        val args = listOf("../node_modules/@tauri-apps/cli/tauri.js", "android", "android-studio-script");' + text[end:]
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
if 'android:windowSoftInputMode=' not in text:
    text = text.replace('android:exported="true">', 'android:exported="true"\n            android:windowSoftInputMode="adjustResize">')
manifest.write_text(text)
# Do not leave an unused generated raster icon in the preview package.
print('Android configurado: API 36, APK de pruebas, red local y áreas seguras.')
