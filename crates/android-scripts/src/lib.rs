pub mod adb;
pub mod xml;

pub mod configure {
    use std::path::{Path, PathBuf};

    /// Return the monorepo root containing `crates/android-scripts`.
    pub fn default_repo_root() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(2)
            .expect("workspace root")
            .to_path_buf()
    }
}
