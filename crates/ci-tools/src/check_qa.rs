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
            '|' => out.push_str("&#124;"),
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

fn parse_requirements(
    domain: &str,
    content: &str,
) -> Result<BTreeMap<String, Vec<String>>, String> {
    static REQ_ROW: OnceLock<Regex> = OnceLock::new();
    let row = REQ_ROW.get_or_init(|| {
        Regex::new(r"^\| (REQ-([A-Z]+)-[0-9]{3}) \| (confirmado|observado|propuesto|pendiente) \| ([^|]+) \| (—|QA-[A-Z]+-[0-9]{3}(?:, QA-[A-Z]+-[0-9]{3})*) \|$").unwrap()
    });
    let heading = format!("# SPEC-{domain} — ");
    if !content.lines().next().is_some_and(|line| {
        line.strip_prefix(&heading)
            .is_some_and(|title| !title.trim().is_empty())
    }) {
        return Err(format!("SPEC-{domain}: encabezado inválido"));
    }

    let mut requirements = BTreeMap::new();
    for line in content.lines().map(str::trim) {
        if !line
            .strip_prefix('|')
            .is_some_and(|cell| cell.trim_start().starts_with("REQ"))
        {
            continue;
        }
        let Some(cap) = row.captures(line) else {
            return Err(format!("SPEC-{domain}: fila de requisito inválida: {line}"));
        };
        let id = &cap[1];
        if &cap[2] != domain || cap[4].trim().is_empty() {
            return Err(format!("{id}: dominio o comportamiento inválido"));
        }
        let refs: Vec<_> = cap[5]
            .split(", ")
            .filter(|&id| id != "—")
            .map(str::to_string)
            .collect();
        if refs.iter().collect::<BTreeSet<_>>().len() != refs.len() {
            return Err(format!("{id}: escenario duplicado"));
        }
        if requirements.insert(id.to_string(), refs).is_some() {
            return Err(format!("ID de requisito duplicado: {id}"));
        }
    }
    if requirements.is_empty() {
        return Err(format!("SPEC-{domain}: no hay requisitos"));
    }
    Ok(requirements)
}

fn scenario_requirements<'a>(
    id: &str,
    exemption: Option<&str>,
    links: &'a BTreeMap<String, Vec<String>>,
) -> Result<&'a [String], String> {
    match (links.get(id), exemption) {
        (Some(requirements), None) => Ok(requirements),
        (None, Some(reason)) if !reason.trim().is_empty() => Ok(&[]),
        (None, _) => Err(format!(
            "{id}: escenario sin requisito ni motivo documentado"
        )),
        (Some(_), Some(_)) => Err(format!(
            "{id}: tiene requisito y también declara «Sin requisito»"
        )),
    }
}

fn validate_scenario_references(
    links: &BTreeMap<String, Vec<String>>,
    scenarios: &BTreeSet<String>,
) -> Result<(), String> {
    for (id, requirements) in links {
        if !scenarios.contains(id) {
            return Err(format!(
                "{}: escenario inexistente: {id}",
                requirements.join(", ")
            ));
        }
    }
    Ok(())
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

    let mut files = Vec::new();
    collect_glob(root, "docs/specs/*.md", &mut files)?;
    files.sort();
    let mut requirements = BTreeMap::new();
    let mut links: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut spec_count = 0;
    for file in files {
        let stem = file
            .file_stem()
            .and_then(|name| name.to_str())
            .ok_or("nombre de especificación inválido")?;
        if matches!(stem, "README" | "TEMPLATE") {
            continue;
        }
        spec_count += 1;
        for (id, refs) in parse_requirements(&stem.to_ascii_uppercase(), &read_normalized(&file)?)?
        {
            for scenario in &refs {
                links.entry(scenario.clone()).or_default().push(id.clone());
            }
            if requirements
                .insert(id.clone(), (stem.to_string(), refs))
                .is_some()
            {
                return Err(format!("ID de requisito duplicado: {id}"));
            }
        }
    }
    if requirements.is_empty() {
        return Err("No hay especificaciones con requisitos".to_string());
    }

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
    let mut scenario_files = BTreeMap::new();
    let mut unlinked = Vec::new();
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
            let environments: Vec<_> = env_re.captures_iter(block).collect();
            if environments.len() != 1 || status_key.is_none() || !has_steps {
                return Err(format!("{id}: faltan pasos, estado o entorno"));
            }
            if keyword == "Esquema del escenario" && !block.contains("    Ejemplos:\n") {
                return Err(format!("{id}: faltan ejemplos"));
            }
            if matches!(status, "automatizada" | "parcial" | "bloqueada") && refs.is_empty() {
                return Err(format!("{id}: falta la prueba implementada"));
            }

            let mut exemptions = block
                .lines()
                .filter_map(|line| line.strip_prefix("    # Sin requisito:"));
            let exemption = exemptions.next().map(str::trim);
            if exemptions.next().is_some() {
                return Err(format!("{id}: motivo «Sin requisito» duplicado"));
            }
            let scenario_reqs = scenario_requirements(id, exemption, &links)?;
            if let Some(reason) = exemption {
                unlinked.push(format!("- {id}: {}", html_escape(reason)));
            }
            let requirement_column = scenario_reqs
                .iter()
                .map(|req| format!("[{req}](../specs/{}.md)", requirements[req].0))
                .collect::<Vec<_>>()
                .join(", ");
            let mut environment = html_escape(&environments[0][1]);
            if let Some(test_env) = block
                .lines()
                .find_map(|line| line.strip_prefix("    # Entorno de prueba: "))
            {
                environment.push_str(&format!("<br>Prueba: {}", html_escape(test_env)));
            }
            register(id, &refs)?;
            scenario_files.insert(id.to_string(), file_name.to_string());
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
                "| {id} | [{}](features/{file_name}) | {priority} | {} | {cases_col} | {status} | {environment} | {requirement_column} |",
                html_escape(title),
                level.replace('_', " ")
            ));
        }
    }

    validate_scenario_references(&links, &scenario_files.keys().cloned().collect())?;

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

    let gaps: Vec<_> = requirements
        .iter()
        .filter(|(_, (_, refs))| refs.is_empty())
        .map(|(id, _)| id.as_str())
        .collect();
    let linked_count = total - unlinked.len();
    let mut lines = vec![
        "# Matriz de trazabilidad QA".to_string(),
        String::new(),
        "Generada desde [las especificaciones](../specs/) y [el catálogo Gherkin](features/) por el verificador de QA.".to_string(),
        "La cobertura declarada no constituye un resultado de ejecución.".to_string(),
        "Se cuenta una vez cada escenario esquemático, no cada fila de ejemplos.".to_string(),
        "Las pruebas de soporte están en el [inventario técnico](TECHNICAL.md).".to_string(),
        String::new(),
        format!("**Escenarios funcionales ({total}):** {summary}."),
        String::new(),
        format!("**SDD:** {spec_count} especificaciones, {} requisitos, {linked_count} escenarios vinculados, {} sin requisito y {} requisitos sin escenario.", requirements.len(), unlinked.len(), gaps.len()),
        String::new(),
        "## Escenarios → requisitos".to_string(),
        String::new(),
        "| ID | Escenario | Prioridad | Nivel | Prueba implementada | Cobertura | Entorno | Requisitos |".to_string(),
        "| --- | --- | --- | --- | --- | --- | --- | --- |".to_string(),
    ];
    lines.extend(rows);
    lines.extend([
        String::new(),
        "## Requisitos → escenarios".to_string(),
        String::new(),
        "| Requisito | Escenarios |".to_string(),
        "| --- | --- |".to_string(),
    ]);
    for (id, (stem, refs)) in &requirements {
        let scenarios = if refs.is_empty() {
            "Sin escenario".to_string()
        } else {
            refs.iter()
                .map(|qa| format!("[{qa}](features/{})", scenario_files[qa]))
                .collect::<Vec<_>>()
                .join(", ")
        };
        lines.push(format!("| [{id}](../specs/{stem}.md) | {scenarios} |"));
    }
    lines.extend([
        String::new(),
        format!(
            "**Sin escenario:** {}.",
            if gaps.is_empty() {
                "ninguno".to_string()
            } else {
                gaps.join(", ")
            }
        ),
        String::new(),
        "### Escenarios sin requisito y motivo".to_string(),
        String::new(),
    ]);
    if unlinked.is_empty() {
        lines.push("Ninguno.".to_string());
    } else {
        lines.extend(unlinked);
    }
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

#[cfg(test)]
mod sdd_tests {
    use super::*;

    #[test]
    fn sdd_parses_multiple_scenarios_and_explicit_gap() {
        let requirements = parse_requirements(
            "ID",
            "# SPEC-ID — Identity\n\n| REQ-ID-001 | confirmado | Rule | QA-AUT-001, QA-AUT-002 |\n| REQ-ID-002 | observado | Gap | — |",
        )
        .unwrap();
        assert_eq!(requirements["REQ-ID-001"], ["QA-AUT-001", "QA-AUT-002"]);
        assert!(requirements["REQ-ID-002"].is_empty());
    }

    #[test]
    fn sdd_rejects_duplicate_wrong_domain_and_malformed_rows() {
        let valid = "| REQ-ID-001 | observado | Rule | QA-AUT-001 |";
        let invalid = [
            format!("{valid}\n{valid}"),
            valid.replace("REQ-ID", "REQ-OTHER"),
            valid.replace("observado", "implementado"),
            valid.replace("QA-AUT-001", "QA-AUT-001, QA-AUT-001"),
            valid.replace("QA-AUT-001", "QA-AUT-01"),
            valid.replace("QA-AUT-001", ""),
        ];
        for rows in invalid {
            assert!(
                parse_requirements("ID", &format!("# SPEC-ID — Identity\n{rows}")).is_err(),
                "{rows}"
            );
        }
    }

    #[test]
    fn sdd_rejects_unknown_scenarios_and_contradictory_exemptions() {
        let scenario = "QA-AUT-001";
        let links = BTreeMap::from([(scenario.to_string(), vec!["REQ-ID-001".to_string()])]);
        assert!(scenario_requirements(scenario, Some("technical"), &links).is_err());
        assert!(scenario_requirements(scenario, None, &links).is_ok());
        assert!(scenario_requirements("QA-AUT-002", None, &links).is_err());
        assert!(scenario_requirements("QA-AUT-002", Some("technical"), &links).is_ok());
        assert!(validate_scenario_references(&links, &BTreeSet::new()).is_err());
        assert!(
            validate_scenario_references(&links, &BTreeSet::from([scenario.to_string()])).is_ok()
        );
    }
}
