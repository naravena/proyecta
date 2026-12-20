//! Repository CI, QA traceability, and Android configuration tooling.

pub mod check_qa;
pub mod configure_android;
pub mod retry_maven;
pub mod scope;

use std::path::{Path, PathBuf};

/// Resolve the repository root from the current working directory or crate manifest path.
pub fn repo_root() -> Result<PathBuf, String> {
    if let Ok(cwd) = std::env::current_dir() {
        for ancestor in cwd.ancestors() {
            if ancestor.join("Cargo.toml").is_file()
                && ancestor.join("docs/qa/TECHNICAL.md").is_file()
            {
                return Ok(ancestor.to_path_buf());
            }
        }
    }

    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    manifest_dir
        .parent()
        .and_then(Path::parent)
        .map(Path::to_path_buf)
        .ok_or_else(|| "could not resolve repository root".to_string())
}

#[cfg(test)]
mod tests {
    use super::repo_root;

    #[test]
    fn test_web_production_deploy_requires_validated_main_push() {
        let root = repo_root().expect("repository root");
        let workflow = std::fs::read_to_string(root.join(".github/workflows/web.yml"))
            .expect("read .github/workflows/web.yml")
            .replace("\r\n", "\n");

        assert!(workflow.contains("environment: website-production"));
        assert!(workflow.contains("needs: [scope, web]"));
        assert!(workflow.contains("github.event_name == 'push' && github.ref == 'refs/heads/main'"));
        assert!(workflow.contains("needs.scope.outputs.web == 'true'"));

        let upload_idx = workflow
            .find("name: Upload validated web build")
            .expect("upload step must exist");
        let pwa_idx = workflow
            .find("bun run test:pwa")
            .expect("test:pwa step must exist");
        let pwa_api_idx = workflow
            .find("bun run test:pwa-api")
            .expect("test:pwa-api step must exist");
        assert!(pwa_idx < upload_idx);
        assert!(pwa_api_idx < upload_idx);
        let upload = workflow[upload_idx..]
            .split("\n      - uses:")
            .next()
            .expect("validated web upload block");
        assert!(upload.contains("include-hidden-files: true"));

        assert!(workflow.contains("uses: actions/download-artifact@v8"));
        let association_idx = workflow
            .find("test -s apps/ensayo/web/.well-known/assetlinks.json")
            .expect("downloaded Android App Links declaration must be checked");
        let publish_idx = workflow
            .find("name: Publish validated build to Cloudflare Pages")
            .expect("publish step must exist");
        assert!(association_idx < publish_idx);
        assert!(workflow.contains("wrangler@4.172.1 pages deploy"));
        assert!(workflow.contains("--project-name=proyecta-ensayo --branch=main"));
    }
}
