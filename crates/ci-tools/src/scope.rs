//! Select validation jobs from the complete Git diff, independently of packaging.

use serde_json::Value;
use std::collections::BTreeSet;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::Path;
use std::process::Command;

pub const VALIDATIONS: [&str; 6] = ["native", "desktop", "ensayo", "sync", "web", "api"];
const DOCS: [&str; 5] = [
    "AGENTS.md",
    "README.md",
    ".gitattributes",
    ".gitignore",
    ".graphifyignore",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopeSelection {
    pub native: bool,
    pub desktop: bool,
    pub ensayo: bool,
    pub sync: bool,
    pub web: bool,
    pub api: bool,
    pub android: bool,
    pub full: bool,
}

impl ScopeSelection {
    /// Return the ordered list of output pairs for `GITHUB_OUTPUT`.
    pub fn as_pairs(&self) -> [(&'static str, bool); 8] {
        [
            ("native", self.native),
            ("desktop", self.desktop),
            ("ensayo", self.ensayo),
            ("sync", self.sync),
            ("web", self.web),
            ("api", self.api),
            ("android", self.android),
            ("full", self.full),
        ]
    }

    /// Return the set of active job/flag names.
    pub fn active_keys(&self) -> BTreeSet<&'static str> {
        self.as_pairs()
            .into_iter()
            .filter_map(|(key, enabled)| enabled.then_some(key))
            .collect()
    }
}

#[derive(Debug, Clone)]
pub struct DiffOutput {
    pub status_ok: bool,
    pub stdout: Vec<u8>,
}

/// Classify changed repository paths into affected CI validation jobs.
pub fn classify<S: AsRef<str>>(
    paths: &[S],
    mut full: bool,
    mut package_android: bool,
) -> ScopeSelection {
    let mut selected = BTreeSet::new();

    for raw_path in paths {
        let path = raw_path.as_ref();
        if path.starts_with("apps/website/src/")
            || matches!(
                path,
                "apps/website/package.json"
                    | "apps/website/bun.lock"
                    | "apps/website/public/assets/site.css"
            )
        {
            selected.insert("web");
            continue;
        }
        if path.starts_with("apps/website/")
            || matches!(
                path,
                ".github/workflows/website.yml"
                    | ".github/workflows/website-publish.yml"
                    | ".github/workflows/website-snapshot.yml"
            )
        {
            continue;
        }
        if path.starts_with("docs/") || DOCS.contains(&path) || path.ends_with("/AGENTS.md") {
            continue;
        }

        if path == "crates/ci-tools/src/configure_android.rs" {
            selected.extend(["native", "ensayo"]);
            package_android = true;
        } else if path.starts_with("crates/ci-tools/")
            || path.starts_with("contracts/")
            || path.starts_with(".github/")
            || matches!(
                path,
                "Cargo.toml" | "Cargo.lock" | "package.json" | "bun.lock"
            )
        {
            full = true;
        } else if path.starts_with("crates/core-engine/") {
            selected.extend(["native", "desktop", "ensayo", "sync", "web"]);
        } else if path.starts_with("crates/ensayo-web/")
            || matches!(
                path,
                "tools/build-ensayo-web.mjs" | "apps/ensayo/src-tauri/icons/icon.png"
            )
        {
            selected.insert("web");
        } else if path.starts_with("crates/turso-sync/") {
            selected.extend(["native", "ensayo", "sync"]);
        } else if path.starts_with("crates/songbook-store/") {
            selected.extend(["native", "desktop", "ensayo"]);
        } else if path.starts_with("apps/api/")
            || path.starts_with("database/")
            || path.starts_with("supabase/")
            || path.starts_with("tools/turso/")
        {
            // Includes Desktop/Ensayo shared-client collaboration.
            selected.extend(["api", "ensayo", "web"]);
        } else if path.starts_with("apps/ensayo/scripts/")
            || matches!(
                path,
                "tools/build-android-local.mjs"
                    | "apps/ensayo/src-tauri/tauri.conf.json"
                    | "apps/ensayo/package.json"
            )
            || path.starts_with("apps/ensayo/src-tauri/gen/android/")
        {
            selected.insert("ensayo");
            if path == "apps/ensayo/package.json" {
                selected.insert("web");
            }
            package_android = true;
        } else if path.starts_with("apps/ensayo/src-tauri/") {
            selected.extend(["native", "ensayo"]);
        } else if path.starts_with("apps/desktop/src-tauri/") {
            selected.extend(["native", "desktop", "ensayo"]);
        } else if path == "apps/desktop/tests/collaboration.mjs" {
            selected.insert("ensayo");
        } else if path.starts_with("apps/desktop/tests/") {
            selected.insert("desktop");
        } else if path.starts_with("apps/desktop/") {
            selected.extend(["desktop", "ensayo"]);
        } else if path.starts_with("apps/shared-web/")
            || path.starts_with("apps/ensayo/tests/support/")
            || matches!(
                path,
                "tools/sync-client-assets.mjs" | "apps/ensayo/tests/tsconfig.json"
            )
        {
            selected.extend(["desktop", "ensayo", "web"]);
        } else if path.starts_with("apps/ensayo/functions/")
            || path == "apps/ensayo/tests/backoffice.test.ts"
        {
            selected.insert("web");
        } else if path.starts_with("apps/ensayo/web/") {
            selected.extend(["ensayo", "web"]);
        } else if matches!(
            path,
            "apps/ensayo/tests/web.mjs"
                | "apps/ensayo/tests/wasm.mjs"
                | "apps/ensayo/tests/local-api.test.mjs"
        ) {
            selected.insert("web");
        } else if path.starts_with("apps/ensayo/tests/") {
            selected.insert("ensayo");
        } else {
            full = true;
        }
    }

    let has = |job: &str| full || selected.contains(job);
    ScopeSelection {
        native: has("native"),
        desktop: has("desktop"),
        ensayo: has("ensayo"),
        sync: has("sync"),
        web: has("web"),
        api: has("api"),
        android: package_android,
        full,
    }
}

/// Run `git diff` in `cwd` (or current directory when `None`).
pub fn run_git_diff(args: &[&str], cwd: Option<&Path>) -> DiffOutput {
    let mut cmd = Command::new("git");
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    cmd.args(args);
    match cmd.output() {
        Ok(out) => DiffOutput {
            status_ok: out.status.success(),
            stdout: out.stdout,
        },
        Err(_) => DiffOutput {
            status_ok: false,
            stdout: Vec::new(),
        },
    }
}

/// Select validation jobs from a GitHub Actions event payload and event name.
pub fn select_with<F>(event: &Value, event_name: &str, mut git_diff: F) -> ScopeSelection
where
    F: FnMut(&[&str]) -> DiffOutput,
{
    let pr = event.get("pull_request");
    let base = if event_name == "pull_request" {
        pr.and_then(|p| p.get("base"))
            .and_then(|b| b.get("sha"))
            .and_then(Value::as_str)
    } else {
        event.get("before").and_then(Value::as_str)
    };

    if event_name == "workflow_dispatch" {
        let package_android = event
            .get("inputs")
            .and_then(|inputs| inputs.get("package_android"))
            .is_some_and(|v| v.as_bool() == Some(true) || v.as_str() == Some("true"));
        return classify::<&str>(&[], true, package_android);
    }

    let full = event
        .get("head_commit")
        .and_then(|hc| hc.get("message"))
        .and_then(Value::as_str)
        .is_some_and(|msg| msg.contains("[full-ci]"));

    let zero_sha = "0".repeat(40);
    let Some(base) = base.filter(|s| !s.is_empty() && *s != zero_sha) else {
        return classify::<&str>(&[], true, false);
    };

    let pr_range: String;
    let diff = if event_name == "pull_request" {
        let Some(head) = pr
            .and_then(|p| p.get("head"))
            .and_then(|h| h.get("sha"))
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
        else {
            return classify::<&str>(&[], true, false);
        };
        pr_range = format!("{base}...{head}");
        git_diff(&["diff", "--name-only", "--no-renames", "-z", &pr_range])
    } else {
        git_diff(&["diff", "--name-only", "--no-renames", "-z", base, "HEAD"])
    };

    if !diff.status_ok || (!diff.stdout.is_empty() && !diff.stdout.ends_with(&[0])) {
        return classify::<&str>(&[], true, false);
    }

    let paths: Vec<String> = diff
        .stdout
        .split(|&b| b == 0)
        .filter(|slice| !slice.is_empty())
        .map(|slice| String::from_utf8_lossy(slice).into_owned())
        .collect();
    classify(&paths, full, false)
}

/// CLI entry point for `scope`: reads `GITHUB_EVENT_PATH`/`GITHUB_EVENT_NAME` and appends to `GITHUB_OUTPUT`.
pub fn cli() -> Result<(), String> {
    let event_path =
        std::env::var("GITHUB_EVENT_PATH").map_err(|_| "GITHUB_EVENT_PATH is not set")?;
    let event_name =
        std::env::var("GITHUB_EVENT_NAME").map_err(|_| "GITHUB_EVENT_NAME is not set")?;
    let output_path = std::env::var("GITHUB_OUTPUT").map_err(|_| "GITHUB_OUTPUT is not set")?;

    let raw = std::fs::read_to_string(&event_path)
        .map_err(|err| format!("failed to read {event_path}: {err}"))?;
    let event: Value =
        serde_json::from_str(&raw).map_err(|err| format!("invalid event JSON: {err}"))?;

    let selection = select_with(&event, &event_name, |args| run_git_diff(args, None));
    let mut out = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&output_path)
        .map_err(|err| format!("failed to open {output_path}: {err}"))?;
    for (key, value) in selection.as_pairs() {
        writeln!(out, "{key}={value}")
            .map_err(|err| format!("failed to write {output_path}: {err}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::BTreeSet;
    use tempfile::TempDir;

    fn git(work: &Path, args: &[&str]) -> String {
        let output = Command::new("git")
            .arg("-C")
            .arg(work)
            .args(args)
            .output()
            .expect("git command should spawn");
        assert!(
            output.status.success(),
            "git {:?} failed: {}",
            args,
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    #[test]
    fn test_real_push_and_pr_diffs_select_transitive_consumers() {
        let cases: &[(&str, &[&str])] = &[
            ("apps/ensayo/tests/local-api.test.mjs", &["web"]),
            ("docs/STATUS.md", &[]),
            ("apps/website/src/server.ts", &["web"]),
            ("apps/ensayo/functions/admin/[[path]].ts", &["web"]),
            ("apps/ensayo/tests/backoffice.test.ts", &["web"]),
            (".github/workflows/website.yml", &[]),
            (".github/workflows/website-publish.yml", &[]),
            (".github/workflows/website-snapshot.yml", &[]),
            (
                "contracts/openapi.yaml",
                &["native", "desktop", "ensayo", "sync", "web", "api", "full"],
            ),
            (
                "apps/shared-web/collaboration.js",
                &["desktop", "ensayo", "web"],
            ),
            ("apps/api/src/sync.ts", &["ensayo", "web", "api"]),
            (
                "crates/core-engine/src/lib.rs",
                &["native", "desktop", "ensayo", "sync", "web"],
            ),
            ("apps/desktop/tests/collaboration.mjs", &["ensayo"]),
            ("apps/desktop/tests/e2e.mjs", &["desktop"]),
            ("apps/ensayo/tests/web.mjs", &["web"]),
            ("apps/ensayo/src-tauri/icons/icon.png", &["web"]),
            (
                "crates/turso-sync/src/lib.rs",
                &["native", "ensayo", "sync"],
            ),
            ("tools/build-android-local.mjs", &["ensayo", "android"]),
            (
                "crates/ci-tools/src/configure_android.rs",
                &["native", "ensayo", "android"],
            ),
            (
                "crates/ci-tools/src/scope.rs",
                &["native", "desktop", "ensayo", "sync", "web", "api", "full"],
            ),
            ("apps/ensayo/package.json", &["ensayo", "web", "android"]),
            (
                ".github/workflows/api.yml",
                &["native", "desktop", "ensayo", "sync", "web", "api", "full"],
            ),
            (
                "new-component/file",
                &["native", "desktop", "ensayo", "sync", "web", "api", "full"],
            ),
        ];

        let workers = std::thread::available_parallelism()
            .map(|n| n.get().min(4))
            .unwrap_or(2)
            .max(1);
        let chunk_size = cases.len().div_ceil(workers);

        std::thread::scope(|s| {
            for chunk in cases.chunks(chunk_size) {
                s.spawn(move || {
                    let work = TempDir::new().expect("tempdir");
                    let work_path = work.path();

                    git(work_path, &["init", "-q", "-b", "main"]);
                    git(work_path, &["config", "user.email", "qa@example.invalid"]);
                    git(work_path, &["config", "user.name", "Synthetic QA"]);
                    git(work_path, &["config", "commit.gpgsign", "false"]);
                    git(work_path, &["commit", "-qm", "base", "--allow-empty"]);
                    let base = git(work_path, &["rev-parse", "HEAD"]);

                    git(
                        work_path,
                        &["commit", "-qm", "advance main", "--allow-empty"],
                    );
                    let ahead = work_path.join("apps/api/src/main-only.ts");
                    std::fs::create_dir_all(ahead.parent().unwrap()).unwrap();
                    std::fs::File::create(&ahead).unwrap();
                    git(work_path, &["add", "."]);
                    git(work_path, &["commit", "-qm", "main-only"]);
                    let main = git(work_path, &["rev-parse", "HEAD"]);

                    for &(path, expected) in chunk {
                        git(work_path, &["checkout", "--detach", "-q", &base]);
                        let changed = work_path.join(path);
                        std::fs::create_dir_all(changed.parent().unwrap()).unwrap();
                        std::fs::File::create(&changed).unwrap();
                        git(work_path, &["add", "."]);
                        git(work_path, &["commit", "-qm", "change"]);
                        let head = git(work_path, &["rev-parse", "HEAD"]);

                        let expected_set: BTreeSet<&str> = expected.iter().copied().collect();
                        let push_event = json!({ "ref": "refs/heads/main", "before": base });
                        let pr_event = json!({
                            "pull_request": {
                                "base": { "sha": main, "ref": "main" },
                                "head": { "sha": head }
                            }
                        });

                        for (name, event) in [("push", &push_event), ("pull_request", &pr_event)] {
                            let selected = select_with(event, name, |args| {
                                run_git_diff(args, Some(work_path))
                            });
                            assert_eq!(
                                selected.active_keys(),
                                expected_set,
                                "mismatch for path={path} event={name}"
                            );
                        }
                    }
                });
            }
        });
    }

    #[test]
    fn test_fallback_and_regression_do_not_imply_packaging() {
        let zero_before = json!({ "before": "0".repeat(40) });
        let missing_before = json!({ "before": "missing" });
        let incomplete_diff = json!({ "before": "HEAD" });
        let full_ci_marker = json!({
            "before": "HEAD",
            "head_commit": { "message": "[full-ci]" }
        });
        let dispatch = json!({});

        let real_diff = |args: &[&str]| run_git_diff(args, None);
        let results = [
            select_with(&zero_before, "push", real_diff),
            select_with(&missing_before, "push", real_diff),
            select_with(&incomplete_diff, "push", |_| DiffOutput {
                status_ok: true,
                stdout: b"incomplete".to_vec(),
            }),
            select_with(&full_ci_marker, "push", real_diff),
            select_with(&dispatch, "workflow_dispatch", real_diff),
        ];

        for result in results {
            assert!(result.full && result.web && result.api);
            assert!(!result.android);
        }

        let android_dispatch = json!({ "inputs": { "package_android": "true" } });
        assert!(select_with(&android_dispatch, "workflow_dispatch", real_diff).android);
        assert!(!classify(&["apps/ensayo/src-tauri/src/lib.rs"], false, false).android);
    }
}
