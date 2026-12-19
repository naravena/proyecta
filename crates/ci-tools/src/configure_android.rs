//! Apply reproducible Proyecta settings after `bun run android:init` (CLI pinned).

use proyecta_android_scripts::xml::validate_xml;
use regex::Regex;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

const EXPECTED_CERT_SHA256: &str =
    "ec7beffe8f363dd048d0ae2a8d2980d35663d844d16884cf8107e143044e1128";

const MAIN_ACTIVITY_KT: &str = r#"package es.proyecta.ensayo

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
  @Volatile private var webViewRef: WebView? = null
  @Volatile private var pendingLanUrl: String? = null

  private inner class AndroidBridge {
    @JavascriptInterface
    fun setViewerFullscreen(enabled: Boolean) {
      runOnUiThread {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (enabled) controller.hide(WindowInsetsCompat.Type.systemBars())
        else controller.show(WindowInsetsCompat.Type.systemBars())
      }
    }

    @JavascriptInterface
    fun consumePendingLanUrl(): String? {
      val current = pendingLanUrl
      pendingLanUrl = null
      return current
    }
  }

  private fun isProyectaLanUri(raw: String?): Boolean {
    if (raw.isNullOrBlank()) return false
    val uri = runCatching { Uri.parse(raw.trim()) }.getOrNull() ?: return false
    if (uri.scheme != "http" || !uri.userInfo.isNullOrEmpty()) return false
    val host = uri.host ?: return false
    val parts = host.split('.')
    if (parts.size != 4) return false
    val octets = parts.map { it.toIntOrNull() ?: return false }
    if (octets.any { it !in 0..255 }) return false
    val isPrivate = octets[0] == 10
      || (octets[0] == 172 && octets[1] in 16..31)
      || (octets[0] == 192 && octets[1] == 168)
      || octets[0] == 127
      || (octets[0] == 169 && octets[1] == 254)
    if (!isPrivate) return false
    val role = uri.getQueryParameter("role")
    val key = uri.getQueryParameter("key")
    return (role == "remote" || role == "stage") && key != null && key.length == 32 && key.all { it.isDigit() || it in 'a'..'f' || it in 'A'..'F' }
  }

  private fun isHex64(value: String?): Boolean {
    if (value.isNullOrBlank()) return false
    return value.length == 64 && value.all { it.isDigit() || it in 'a'..'f' || it in 'A'..'F' }
  }

  private fun hasInviteToken(uri: Uri): Boolean {
    val frag = uri.fragment?.trim().orEmpty()
    val fragToken = frag.removePrefix("invite=").removePrefix("token=").removePrefix("INVITE=").removePrefix("TOKEN=")
    return isHex64(fragToken)
      || isHex64(uri.getQueryParameter("invite")?.trim())
      || isHex64(uri.getQueryParameter("token")?.trim())
  }

  private fun isProyectaInviteUri(raw: String?): Boolean {
    if (raw.isNullOrBlank()) return false
    val uri = runCatching { Uri.parse(raw.trim()) }.getOrNull() ?: return false
    val scheme = uri.scheme?.lowercase() ?: return false
    val host = uri.host?.lowercase() ?: return false
    if (scheme == "proyecta" && host == "invite") return hasInviteToken(uri)
    if (scheme == "https" && (host == "proyecta-ensayo.pages.dev" || host == "proyecta-ensayo-staging.pages.dev")) {
      return hasInviteToken(uri)
    }
    return false
  }

  private fun captureIntent(intent: Intent?, dispatchLive: Boolean) {
    if (intent?.action != Intent.ACTION_VIEW) return
    val raw = intent.dataString ?: return
    if (!isProyectaLanUri(raw) && !isProyectaInviteUri(raw)) return
    pendingLanUrl = raw
    if (dispatchLive) {
      val webView = webViewRef ?: return
      val quoted = JSONObject.quote(raw)
      webView.post {
        webView.evaluateJavascript("window.__PROYECTA_RECEIVE_LAN_URL__?.($quoted)", null)
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    captureIntent(intent, dispatchLive = false)
    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { view, insets ->
      val padding = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(padding.left, padding.top, padding.right, padding.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    captureIntent(intent, dispatchLive = true)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webViewRef = webView
    webView.addJavascriptInterface(AndroidBridge(), "ProyectaAndroidBridge")
  }
}
"#;

const VECTOR_ICON_XML: &str = r##"<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
<path android:fillColor="#6154C7" android:pathData="M0,0h108v108h-108z"/>
<path android:fillColor="#FFFFFF" android:pathData="M35,29h22c15,0 23,8 23,21s-8,21 -23,21h-9v15h-13zM48,41v18h9c7,0 10,-3 10,-9s-3,-9 -10,-9z"/>
</vector>"##;

fn read_normalized(path: &Path) -> Result<String, String> {
    fs::read_to_string(path)
        .map(|s| s.replace("\r\n", "\n"))
        .map_err(|err| format!("failed to read {}: {err}", path.display()))
}

fn write_text(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("failed to create {}: {err}", parent.display()))?;
    }
    fs::write(path, content).map_err(|err| format!("failed to write {}: {err}", path.display()))
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn user_home_dir() -> Result<PathBuf, String> {
    #[cfg(windows)]
    let var = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"));
    #[cfg(not(windows))]
    let var = std::env::var_os("HOME");

    var.filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "could not determine home directory".to_string())
}

fn prepend_maven_mirror(content: &str, mirror_expr: &str) -> String {
    let mut out = String::with_capacity(content.len() + mirror_expr.len() * 2);
    for line in content.split_inclusive('\n') {
        let indent_len = line
            .bytes()
            .take_while(|b| *b == b' ' || *b == b'\t')
            .count();
        let indent = &line[..indent_len];
        let rest = &line[indent_len..];
        if let Some(after) = rest.strip_prefix("mavenCentral()") {
            out.push_str(indent);
            out.push_str(mirror_expr);
            out.push('\n');
            out.push_str(indent);
            out.push_str("mavenCentral()");
            out.push_str(after);
        } else {
            out.push_str(line);
        }
    }
    out
}

/// Configure the generated Android project under `ensayo_root` using explicit `home_dir` and `validation` flag.
pub fn configure_with_home(
    ensayo_root: &Path,
    home_dir: &Path,
    validation: bool,
) -> Result<(), String> {
    static GRADLE_PROP_RE: OnceLock<Regex> = OnceLock::new();
    static EXECUTABLE_RE: OnceLock<Regex> = OnceLock::new();

    let gradle_prop_re = GRADLE_PROP_RE.get_or_init(|| {
        Regex::new(r"^\s*org\.gradle\.(?:caching|parallel|configuration-cache|workers\.max)\s*=")
            .unwrap()
    });
    let executable_re =
        EXECUTABLE_RE.get_or_init(|| Regex::new(r"val executable = [^\n]+").unwrap());

    let android = ensayo_root.join("src-tauri/gen/android");

    // Keep Gradle optimizations explicit and idempotent after every Tauri init.
    let properties_path = android.join("gradle.properties");
    let settings = if properties_path.exists() {
        read_normalized(&properties_path)?
    } else {
        String::new()
    };
    let lines: Vec<&str> = settings
        .lines()
        .filter(|line| !gradle_prop_re.is_match(line))
        .collect();
    let updated_properties = format!(
        "{}\norg.gradle.caching=true\norg.gradle.parallel=true\norg.gradle.configuration-cache=false\norg.gradle.workers.max=4\n",
        lines.join("\n").trim_end()
    );
    write_text(&properties_path, &updated_properties)?;

    // Prepend Google's official Maven Central mirror to avoid Maven Central 429 rate limits on CI.
    let mirror_url = "https://maven-central.storage-download.googleapis.com/maven2/";
    for rel in [
        "settings.gradle",
        "settings.gradle.kts",
        "build.gradle.kts",
        "buildSrc/build.gradle.kts",
    ] {
        let gradle_file = android.join(rel);
        if !gradle_file.exists() {
            continue;
        }
        let content = read_normalized(&gradle_file)?;
        if content.contains(mirror_url) || !content.contains("mavenCentral()") {
            continue;
        }
        let mirror_expr = if rel.ends_with(".kts") {
            format!("maven {{ url = uri(\"{mirror_url}\") }}")
        } else {
            format!("maven {{ url \"{mirror_url}\" }}")
        };
        write_text(&gradle_file, &prepend_maven_mirror(&content, &mirror_expr))?;
    }

    // Validation builds are unsigned: never generate a replacement for the existing key.
    let keystore = home_dir.join(".android/proyecta-ensayo-preview.jks");
    if !validation {
        if !keystore.exists() {
            return Err("Distribución bloqueada: falta la clave original de Ensayo. Usa PROYECTA_ANDROID_VALIDATION=1 para compilar sin firma.".to_string());
        }
        let output = Command::new("keytool")
            .arg("-exportcert")
            .arg("-keystore")
            .arg(&keystore)
            .arg("-storepass")
            .arg("android")
            .arg("-alias")
            .arg("androiddebugkey")
            .output()
            .map_err(|err| format!("failed to run keytool: {err}"))?;
        if !output.status.success() {
            return Err(format!(
                "keytool failed ({}): {}",
                output.status,
                String::from_utf8_lossy(&output.stderr)
            ));
        }
        if sha256_hex(&output.stdout) != EXPECTED_CERT_SHA256 {
            return Err(
                "Distribución bloqueada: certificado incompatible con las APK existentes."
                    .to_string(),
            );
        }
    }

    let gradle_path = android.join("app/build.gradle.kts");
    let mut text = read_normalized(&gradle_path)?;
    if !validation && !text.contains("proyecta-ensayo-preview.jks") {
        text = text.replace(
            "    buildTypes {",
            r#"    signingConfigs {
        getByName("debug") {
            storeFile = file(System.getProperty("user.home") + "/.android/proyecta-ensayo-preview.jks")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }
    buildTypes {"#,
        );
    }
    text = text
        .replace("compileSdk = 37", "compileSdk = 36")
        .replace("targetSdk = 37", "targetSdk = 36");
    // Preview builds can be installed without store credentials. Keep a separate app ID
    // so these test signatures never conflict with a future production release.
    text = text
        .replace(
            "applicationId = \"es.proyecta.ensayo\"",
            "applicationId = \"es.proyecta.ensayo.preview\"",
        )
        .replace(
            "getByName(\"release\") {\n            signingConfig = signingConfigs.getByName(\"debug\")",
            "getByName(\"release\") {",
        );
    if !validation {
        text = text.replace(
            "getByName(\"release\") {",
            "getByName(\"release\") {\n            signingConfig = signingConfigs.getByName(\"debug\")",
        );
    }
    // HTTP is used only by the native, IP-restricted, local-network download command.
    // The WebView CSP still forbids remote scripts, pages and arbitrary fetch requests.
    text = text.replace(
        "manifestPlaceholders[\"usesCleartextTraffic\"] = \"false\"",
        "manifestPlaceholders[\"usesCleartextTraffic\"] = \"true\"",
    );
    write_text(&gradle_path, &text)?;

    let hook_path = android.join("buildSrc/src/main/java/es/proyecta/ensayo/kotlin/BuildTask.kt");
    let hook_text = read_normalized(&hook_path)?;
    // Tauri init records the invoking package manager (bun, node, cargo...).
    // This hook always passes a JS entry point, so its executable must be Node.
    let hook_text = executable_re
        .replace(&hook_text, r#"val executable = """node""";"#)
        .into_owned();
    let start = hook_text
        .find("        val args = listOf(")
        .ok_or_else(|| format!("missing args list in {}", hook_path.display()))?;
    let end_rel = hook_text[start..]
        .find('\n')
        .ok_or_else(|| format!("missing newline after args list in {}", hook_path.display()))?;
    let end = start + end_rel;
    let hook_updated = format!(
        "{}{}{}",
        &hook_text[..start],
        r#"        val args = listOf("../../../node_modules/@tauri-apps/cli/tauri.js", "android", "android-studio-script");"#,
        &hook_text[end..]
    );
    write_text(&hook_path, &hook_updated)?;

    let activity_path = android.join("app/src/main/java/es/proyecta/ensayo/MainActivity.kt");
    write_text(&activity_path, MAIN_ACTIVITY_KT)?;

    // ML Kit discovers Firebase component registrars from manifest metadata via reflection.
    // Retain their public constructors in optimized APKs, including barcode dependencies.
    let proguard_path = android.join("app/proguard-rules.pro");
    let rules = if proguard_path.exists() {
        read_normalized(&proguard_path)?
    } else {
        String::new()
    };
    let keep_registrars =
        "-keep public class * implements com.google.firebase.components.ComponentRegistrar { public <init>(); }";
    if !rules.contains(keep_registrars) {
        let updated = format!("{}\n{}\n", rules.trim_end(), keep_registrars);
        write_text(&proguard_path, &updated)?;
    }

    let res = android.join("app/src/main/res");
    write_text(&res.join("drawable/proyecta_icon.xml"), VECTOR_ICON_XML)?;

    let manifest_path = android.join("app/src/main/AndroidManifest.xml");
    let mut manifest = read_normalized(&manifest_path)?
        .replace("@mipmap/ic_launcher", "@drawable/proyecta_icon")
        .replace(
            "android:allowBackup=\"true\"",
            "android:allowBackup=\"false\"",
        );
    if !manifest.contains("android.permission.CAMERA") {
        manifest = manifest.replacen(
            "<application",
            "<uses-permission android:name=\"android.permission.CAMERA\" />\n    <application",
            1,
        );
    }
    if !manifest.contains("android:allowBackup=") {
        manifest = manifest.replacen(
            "<application",
            "<application android:allowBackup=\"false\"",
            1,
        );
    }
    if !manifest.contains("android:windowSoftInputMode=") {
        manifest = manifest.replace(
            "android:exported=\"true\">",
            "android:exported=\"true\"\n            android:windowSoftInputMode=\"adjustResize\">",
        );
    }
    if !manifest.contains("android:launchMode=") {
        manifest = manifest.replace(
            "android:windowSoftInputMode=",
            "android:launchMode=\"singleTop\"\n            android:windowSoftInputMode=",
        );
    }
    if !manifest.contains("<data android:scheme=\"http\"") {
        let intent_filter = r#"            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="http" />
            </intent-filter>
        </activity>"#;
        manifest = manifest.replacen("</activity>", intent_filter, 1);
    }
    if !manifest.contains("proyecta-ensayo.pages.dev") {
        let invite_filter = r#"            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" />
                <data android:host="proyecta-ensayo.pages.dev" />
                <data android:host="proyecta-ensayo-staging.pages.dev" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="proyecta" android:host="invite" />
            </intent-filter>
        </activity>"#;
        manifest = manifest.replacen("</activity>", invite_filter, 1);
    }

    let xml = res.join("xml");
    fs::create_dir_all(&xml).map_err(|err| format!("failed to create {}: {err}", xml.display()))?;
    let exclusions: String = ["root", "file", "database", "sharedpref"]
        .iter()
        .map(|domain| format!("<exclude domain=\"{domain}\" path=\".\"/>"))
        .collect();
    write_text(
        &xml.join("proyecta_backup_rules.xml"),
        &format!("<full-backup-content>{exclusions}</full-backup-content>"),
    )?;
    write_text(
        &xml.join("proyecta_data_extraction_rules.xml"),
        &format!(
            "<data-extraction-rules><cloud-backup>{exclusions}</cloud-backup><device-transfer>{exclusions}</device-transfer></data-extraction-rules>"
        ),
    )?;
    if !manifest.contains("android:fullBackupContent=") {
        manifest = manifest.replacen(
            "<application",
            "<application android:fullBackupContent=\"@xml/proyecta_backup_rules\"",
            1,
        );
    }
    if !manifest.contains("android:dataExtractionRules=") {
        manifest = manifest.replacen(
            "<application",
            "<application android:dataExtractionRules=\"@xml/proyecta_data_extraction_rules\"",
            1,
        );
    }
    validate_xml(&manifest)
        .map_err(|err| format!("AndroidManifest.xml inválido tras configurar: {err}"))?;
    write_text(&manifest_path, &manifest)?;

    println!("Android configurado: API 36, APK de pruebas, red local y áreas seguras.");
    Ok(())
}

/// CLI entry point for `configure-android`.
pub fn cli(args: &[String]) -> Result<(), String> {
    let mut root_arg: Option<PathBuf> = None;
    let mut idx = 0;
    while idx < args.len() {
        match args[idx].as_str() {
            "--root" => {
                idx += 1;
                let value = args
                    .get(idx)
                    .ok_or_else(|| "missing value for --root".to_string())?;
                root_arg = Some(PathBuf::from(value));
            }
            other => return Err(format!("unknown argument for configure-android: {other}")),
        }
        idx += 1;
    }

    let ensayo_root = if let Some(root) = root_arg {
        root
    } else {
        let cwd = std::env::current_dir()
            .map_err(|err| format!("failed to read current directory: {err}"))?;
        if cwd.join("src-tauri/gen/android").exists() {
            cwd
        } else {
            crate::repo_root()?.join("apps/ensayo")
        }
    };
    let home = user_home_dir()?;
    let validation = std::env::var("PROYECTA_ANDROID_VALIDATION").ok().as_deref() == Some("1");
    configure_with_home(&ensayo_root, &home, validation)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn run_synthetic_config(validation: bool) {
        let temporary = TempDir::new().expect("tempdir");
        let root = temporary.path();
        let android = root.join("src-tauri/gen/android");

        let files = [
            (
                "app/build.gradle.kts",
                "applicationId = \"es.proyecta.ensayo\"\n    buildTypes {\n        getByName(\"release\") {\n            signingConfig = signingConfigs.getByName(\"debug\")\n        }\n    }",
            ),
            (
                "buildSrc/src/main/java/es/proyecta/ensayo/kotlin/BuildTask.kt",
                "val executable = \"bun\";\n        val args = listOf(\"old\");\n",
            ),
            (
                "app/src/main/AndroidManifest.xml",
                "<?xml version=\"1.0\" encoding=\"utf-8\"?><manifest xmlns:android=\"http://schemas.android.com/apk/res/android\"><application android:allowBackup=\"true\"><activity android:exported=\"true\"></activity></application></manifest>",
            ),
        ];

        for (name, content) in files {
            let path = android.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, content).unwrap();
        }
        fs::create_dir_all(android.join("app/src/main/res/drawable")).unwrap();
        fs::create_dir_all(android.join("app/src/main/java/es/proyecta/ensayo")).unwrap();

        let first = configure_with_home(root, root, validation);
        assert!(!root.join(".android/proyecta-ensayo-preview.jks").exists());

        if !validation {
            let err = first.expect_err("distribution without original key must fail closed");
            assert!(
                err.contains("Distribución bloqueada"),
                "unexpected error: {err}"
            );
            return;
        }

        first.expect("validation configuration should succeed");
        let gradle = android.join("app/build.gradle.kts");
        let expected = fs::read_to_string(&gradle).unwrap();
        assert!(!expected.contains("signingConfig"));
        assert!(expected.contains("es.proyecta.ensayo.preview"));

        configure_with_home(root, root, validation).expect("second validation run should succeed");
        assert_eq!(fs::read_to_string(&gradle).unwrap(), expected);

        let manifest =
            fs::read_to_string(android.join("app/src/main/AndroidManifest.xml")).unwrap();
        assert!(manifest.contains("android.permission.CAMERA"));
        assert!(manifest.contains("android:launchMode=\"singleTop\""));
        assert!(manifest.contains("<data android:scheme=\"http\" />"));
        assert!(manifest.contains("android:autoVerify=\"true\""));
        assert!(manifest.contains("proyecta-ensayo.pages.dev"));
        assert!(manifest.contains("proyecta-ensayo-staging.pages.dev"));
        assert!(manifest.contains("android:scheme=\"proyecta\""));
        assert_eq!(manifest.matches("proyecta-ensayo.pages.dev").count(), 1);
        assert!(validate_xml(&manifest).is_ok());
        let activity = fs::read_to_string(
            android.join("app/src/main/java/es/proyecta/ensayo/MainActivity.kt"),
        )
        .unwrap();
        assert!(activity.contains("isProyectaInviteUri"));

        let proguard = fs::read_to_string(android.join("app/proguard-rules.pro")).unwrap();
        assert_eq!(proguard.matches("ComponentRegistrar").count(), 1);
    }

    #[test]
    fn test_validation_is_unsigned_and_idempotent() {
        run_synthetic_config(true);
    }

    #[test]
    fn test_distribution_without_original_key_fails_closed() {
        run_synthetic_config(false);
    }
}
