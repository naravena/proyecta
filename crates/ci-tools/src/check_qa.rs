//! Check the QA catalogue conventions and regenerate its Markdown index.

use regex::Regex;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const STATUSES: [&str; 5] = [
    "automatizada",
    "parcial",
    "manual",
    "pendiente",
    "bloqueada",
];

fn html_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#x27;"),
            _ => out.push(ch),
        }
    }
    out
}

fn read_normalized(path: &Path) -> Result<String, String> {
    fs::read_to_string(path)
        .map(|s| s.replace("\r\n", "\n"))
        .map_err(|err| format!("failed to read {}: {err}", path.display()))
}

/// Recognize the test declarations used in this repository, not arbitrary source syntax.
pub fn tests_in(relative_path: &str, source: &str) -> Vec<String> {
    static RUST_RE: OnceLock<Regex> = OnceLock::new();
    static TEST_CALL_RE: OnceLock<Regex> = OnceLock::new();
    static NAME_FN_RE: OnceLock<Regex> = OnceLock::new();
    static TEMPLATE_FN_RE: OnceLock<Regex> = OnceLock::new();
    static RUNNER_LABEL_RE: OnceLock<Regex> = OnceLock::new();

    if relative_path.ends_with(".rs") {
        let re = RUST_RE.get_or_init(|| {
            Regex::new(
                r"#\[(?:tokio::)?test(?:\([^\]]*\))?\]\s*(?:#\[[^\]]+\]\s*)*(?:async\s+)?fn\s+(\w+)",
            )
            .unwrap()
        });
        return re
            .captures_iter(source)
            .map(|cap| cap[1].to_string())
            .collect();
    }

    let test_call = TEST_CALL_RE.get_or_init(|| Regex::new(r"(?m)^\s*test\('([^'\n]+)'").unwrap());
    let name_fn = NAME_FN_RE
        .get_or_init(|| Regex::new(r"(?m)^\s*name: '([^'\n]+)',\s*\n\s*(?:async fn|fn:)").unwrap());
    let template_fn = TEMPLATE_FN_RE
        .get_or_init(|| Regex::new(r"(?m)^\s*name: `([^\n`]+)`,\s*\n\s*fn:").unwrap());
    let runner_label =
        RUNNER_LABEL_RE.get_or_init(|| Regex::new(r"(?m)^  \['([^']+)', '\[").unwrap());

    let mut names: Vec<String> = test_call
        .captures_iter(source)
        .map(|cap| cap[1].to_string())
        .collect();
    names.extend(name_fn.captures_iter(source).map(|cap| cap[1].to_string()));
    for cap in template_fn.captures_iter(source) {
        let template = &cap[1];
        for engine in ["chromium", "webkit"] {
            names.push(template.replace("${engineName}", engine));
        }
    }
    if source.contains("test(`runner exit and JUnit: ${label}`") {
        for cap in runner_label.captures_iter(source) {
            names.push(format!("runner exit and JUnit: {}", &cap[1]));
        }
    }
    names
}

fn collect_glob(root: &Path, pattern: &str, out: &mut Vec<PathBuf>) -> Result<(), String> {
    let full_pattern = root.join(pattern).to_string_lossy().replace('\\', "/");
    let entries = glob::glob(&full_pattern)
        .map_err(|err| format!("invalid glob pattern {full_pattern}: {err}"))?;
    for entry in entries {
        let path = entry.map_err(|err| format!("glob error: {err}"))?;
        if path.is_file() {
            out.push(path);
        }
    }
    Ok(())
}

/// Collect all implemented `(relative_path, test_name)` pairs across the repository.
pub fn inventory(root: &Path) -> Result<BTreeSet<(String, String)>, String> {
    let mut files = Vec::new();
    for pattern in [
        "apps/*/src-tauri/src/**/*.rs",
        "crates/*/src/**/*.rs",
        "apps/*/tests/*.mjs",
        "apps/*/tests/*.test.ts",
        "tools/turso/test/*.test.mjs",
    ] {
        collect_glob(root, pattern, &mut files)?;
    }

    let mut implemented = BTreeSet::new();
    for file in files {
        let rel = file
            .strip_prefix(root)
            .map_err(|err| format!("strip_prefix error for {}: {err}", file.display()))?
            .to_string_lossy()
            .replace('\\', "/");
        let source = read_normalized(&file)?;
        for name in tests_in(&rel, &source) {
            implemented.insert((rel.clone(), name));
        }
    }
    Ok(implemented)
}

/// Validate all Gherkin features + technical inventory and build `TRACEABILITY.md` content.
pub fn matrix(root: &Path) -> Result<(String, String), String> {
    static HEADER_RE: OnceLock<Regex> = OnceLock::new();
    static ANY_SCENARIO_RE: OnceLock<Regex> = OnceLock::new();
    static REF_RE: OnceLock<Regex> = OnceLock::new();
    static ENV_RE: OnceLock<Regex> = OnceLock::new();
    static GIVEN_RE: OnceLock<Regex> = OnceLock::new();
    static WHEN_RE: OnceLock<Regex> = OnceLock::new();
    static THEN_RE: OnceLock<Regex> = OnceLock::new();
    static TECH_ROW_RE: OnceLock<Regex> = OnceLock::new();

    let header_re = HEADER_RE.get_or_init(|| {
        Regex::new(
            r"(?m)^  @(QA-[A-Z]+-\d{3}) @(P[0-2]) @(\w+) @(\w+)\n  (Escenario|Esquema del escenario): (.+)$",
        )
        .unwrap()
    });
    let any_scenario_re = ANY_SCENARIO_RE
        .get_or_init(|| Regex::new(r"(?m)^\s*(?:Escenario|Esquema del escenario):").unwrap());
    let ref_re = REF_RE.get_or_init(|| Regex::new(r"(?m)^    # Prueba: (.+)$").unwrap());
    let env_re = ENV_RE.get_or_init(|| Regex::new(r"(?m)^    # Entorno: (.+)$").unwrap());
    let given_re = GIVEN_RE.get_or_init(|| Regex::new(r"(?m)^    Dad[oa]s? ").unwrap());
    let when_re = WHEN_RE.get_or_init(|| Regex::new(r"(?m)^    Cuando ").unwrap());
    let then_re = THEN_RE.get_or_init(|| Regex::new(r"(?m)^    Entonces ").unwrap());
    let tech_row_re = TECH_ROW_RE
        .get_or_init(|| Regex::new(r"(?m)^\| (QA-TEC-\d{3}) \| [^|]+ \| `([^`]+)` \|").unwrap());

    let qa = root.join("docs/qa");
    let implemented = inventory(root)?;
    let mut seen = BTreeSet::new();
    let mut linked = BTreeSet::new();
    let mut scenarios: BTreeMap<&'static str, usize> = STATUSES.iter().map(|&s| (s, 0)).collect();

    let mut register = |id: &str, refs: &[String]| -> Result<(), String> {
        if !seen.insert(id.to_string()) {
            return Err(format!("ID duplicado: {id}"));
        }
        for r in refs {
            let Some((file, name)) = r.split_once(" :: ") else {
                return Err(format!("{id}: referencia inexistente: {r}"));
            };
            let key = (file.to_string(), name.to_string());
            if !implemented.contains(&key) {
                return Err(format!("{id}: referencia inexistente: {r}"));
            }
            linked.insert(key);
        }
        Ok(())
    };

    let mut feature_files = Vec::new();
    collect_glob(root, "docs/qa/features/*.feature", &mut feature_files)?;
    feature_files.sort();

    let mut rows = Vec::new();
    for path in feature_files {
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| format!("invalid feature filename: {}", path.display()))?;
        let content = read_normalized(&path)?;
        if !content.starts_with("# language: es\n") {
            return Err(format!("{file_name}: falta # language: es"));
        }

        let headers: Vec<_> = header_re.captures_iter(&content).collect();
        let total_scenarios = any_scenario_re.find_iter(&content).count();
        if headers.len() != total_scenarios {
            return Err(format!("{file_name}: falta ID, prioridad, nivel o estado"));
        }

        for (index, cap) in headers.iter().enumerate() {
            let whole = cap.get(0).unwrap();
            let id = &cap[1];
            let priority = &cap[2];
            let level = &cap[3];
            let status = &cap[4];
            let keyword = &cap[5];
            let title = &cap[6];

            let end = headers
                .get(index + 1)
                .map(|next| next.get(0).unwrap().start())
                .unwrap_or(content.len());
            let block = &content[whole.end()..end];

            let refs: Vec<String> = ref_re
                .captures_iter(block)
                .map(|c| c[1].to_string())
                .collect();
            let has_steps =
                given_re.is_match(block) && when_re.is_match(block) && then_re.is_match(block);
            let status_key = STATUSES.iter().copied().find(|&s| s == status);
            if !env_re.is_match(block) || status_key.is_none() || !has_steps {
                return Err(format!("{id}: faltan pasos, estado o entorno"));
            }
            if keyword == "Esquema del escenario" && !block.contains("    Ejemplos:\n") {
                return Err(format!("{id}: faltan ejemplos"));
            }
            if matches!(status, "automatizada" | "parcial" | "bloqueada") && refs.is_empty() {
                return Err(format!("{id}: falta la prueba implementada"));
            }

            register(id, &refs)?;
            *scenarios.get_mut(status_key.unwrap()).unwrap() += 1;

            let cases: Vec<String> = refs
                .iter()
                .map(|r| {
                    let (file, name) = r.split_once(" :: ").unwrap();
                    format!("[`{name}`](../../{file})")
                })
                .collect();
            let cases_col = if cases.is_empty() {
                "—".to_string()
            } else {
                cases.join("<br>")
            };
            rows.push(format!(
                "| {id} | [{}](features/{file_name}) | {priority} | {} | {cases_col} | {status} |",
                html_escape(title),
                level.replace('_', " ")
            ));
        }
    }

    let technical_content = read_normalized(&qa.join("TECHNICAL.md"))?;
    for cap in tech_row_re.captures_iter(&technical_content) {
        register(&cap[1], &[cap[2].to_string()])?;
    }

    let missing: Vec<String> = implemented
        .difference(&linked)
        .map(|(p, n)| format!("{p} :: {n}"))
        .collect();
    if !missing.is_empty() {
        return Err(format!("Pruebas sin inventariar:\n{}", missing.join("\n")));
    }

    let total: usize = scenarios.values().sum();
    let summary = STATUSES
        .iter()
        .map(|&status| format!("{status}: {}", scenarios[status]))
        .collect::<Vec<_>>()
        .join(", ");

    let mut lines = vec![
        "# Matriz de trazabilidad QA".to_string(),
        String::new(),
        "Generada desde [el catálogo Gherkin](features/) por el verificador de QA.".to_string(),
        "Se cuenta una vez cada escenario esquemático, no cada fila de ejemplos.".to_string(),
        "Las pruebas de soporte están en el [inventario técnico](TECHNICAL.md).".to_string(),
        String::new(),
        format!("**Escenarios funcionales ({total}):** {summary}."),
        String::new(),
        "| ID | Escenario | Prioridad | Nivel | Prueba implementada | Cobertura |".to_string(),
        "| --- | --- | --- | --- | --- | --- |".to_string(),
    ];
    lines.extend(rows);
    lines.push(String::new());

    Ok((lines.join("\n"), summary))
}

/// CLI entry point for `check-qa`.
pub fn cli(args: &[String]) -> Result<(), String> {
    let mut write = false;
    for arg in args {
        match arg.as_str() {
            "--write" => write = true,
            other => return Err(format!("unknown argument for check-qa: {other}")),
        }
    }

    let root = crate::repo_root()?;
    let (table, summary) = matrix(&root)?;
    let destination = root.join("docs/qa/TRACEABILITY.md");
    if write {
        fs::write(&destination, table)
            .map_err(|err| format!("failed to write {}: {err}", destination.display()))?;
    } else if !destination.exists() || read_normalized(&destination)? != table {
        return Err(
            "TRACEABILITY.md desactualizada: ejecuta cargo run -p proyecta-ci-tools --locked -- check-qa --write"
                .to_string(),
        );
    }

    println!("{summary}");
    Ok(())
}
