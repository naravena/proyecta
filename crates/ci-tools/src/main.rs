//! Unified CLI entrypoint for repository CI and QA tooling.

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some((subcommand, rest)) = args.split_first() else {
        eprintln!(
            "Usage: proyecta-ci-tools <scope|retry-maven|check-qa|configure-android> [args...]"
        );
        return ExitCode::from(2);
    };

    match subcommand.as_str() {
        "scope" => match proyecta_ci_tools::scope::cli() {
            Ok(()) => ExitCode::SUCCESS,
            Err(err) => {
                eprintln!("{err}");
                ExitCode::FAILURE
            }
        },
        "retry-maven" => {
            let cmd = rest.strip_prefix(&["--".to_string()]).unwrap_or(rest);
            let code = proyecta_ci_tools::retry_maven::cli(cmd);
            ExitCode::from(u8::try_from(code).unwrap_or(1))
        }
        "check-qa" => match proyecta_ci_tools::check_qa::cli(rest) {
            Ok(()) => ExitCode::SUCCESS,
            Err(err) => {
                eprintln!("{err}");
                ExitCode::FAILURE
            }
        },
        "configure-android" => match proyecta_ci_tools::configure_android::cli(rest) {
            Ok(()) => ExitCode::SUCCESS,
            Err(err) => {
                eprintln!("{err}");
                ExitCode::FAILURE
            }
        },
        other => {
            eprintln!("Unknown subcommand: {other}");
            ExitCode::from(2)
        }
    }
}
