//! Retry only positively identified transient Maven download failures.

use regex::Regex;
use std::io::{self, Read, Write};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::thread;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct ExecResult {
    pub exit_code: i32,
    pub output: String,
}

/// Return `true` when any failure block reports a transient HTTP status from Maven Central.
pub fn transient_download(output: &str) -> bool {
    static BLOCK_START_RE: OnceLock<Regex> = OnceLock::new();
    static MAVEN_HOST_RE: OnceLock<Regex> = OnceLock::new();
    static STATUS_RE: OnceLock<Regex> = OnceLock::new();

    let block_start = BLOCK_START_RE
        .get_or_init(|| Regex::new(r"Could not (?:GET|HEAD|get resource|resolve)").unwrap());
    let maven_host = MAVEN_HOST_RE.get_or_init(|| {
        Regex::new(r"https://(?:repo\.maven\.apache\.org/maven2|repo1\.maven\.org/maven2)/")
            .unwrap()
    });
    let status_re = STATUS_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:status code|HTTP(?:/\d(?:\.\d)?)?)[: ]+(?:429|502|503|504)\b").unwrap()
    });

    let mut boundaries: Vec<usize> = block_start.find_iter(output).map(|m| m.start()).collect();
    if boundaries.first().copied() != Some(0) {
        boundaries.insert(0, 0);
    }
    boundaries.push(output.len());

    boundaries.windows(2).any(|w| {
        let block = &output[w[0]..w[1]];
        maven_host.is_match(block) && status_re.is_match(block)
    })
}

/// Run `command` up to 3 attempts using injectable execution and sleep hooks.
pub fn run_with<E, S>(command: &[String], mut execute: E, mut sleep: S) -> i32
where
    E: FnMut(&[String]) -> ExecResult,
    S: FnMut(u64),
{
    for attempt in 0..3_u64 {
        let result = execute(command);
        print!("{}", result.output);
        let _ = io::stdout().flush();

        if result.exit_code == 0 || attempt == 2 || !transient_download(&result.output) {
            return result.exit_code;
        }

        let delay = 30 * (attempt + 1);
        println!(
            "Maven download transient failure; retry {}/2 in {}s",
            attempt + 1,
            delay
        );
        let _ = io::stdout().flush();
        sleep(delay);
    }
    unreachable!("loop always returns on attempt == 2")
}

/// Execute an external command capturing combined stdout and stderr in order.
pub fn execute_command(command: &[String]) -> ExecResult {
    let Some((program, args)) = command.split_first() else {
        return ExecResult {
            exit_code: 2,
            output: "retry-maven: missing command\n".to_string(),
        };
    };

    let (mut reader, writer) = match io::pipe() {
        Ok(pair) => pair,
        Err(err) => {
            return ExecResult {
                exit_code: 1,
                output: format!("retry-maven: failed to create pipe: {err}\n"),
            };
        }
    };
    let stderr_writer = match writer.try_clone() {
        Ok(w) => w,
        Err(err) => {
            return ExecResult {
                exit_code: 1,
                output: format!("retry-maven: failed to clone pipe writer: {err}\n"),
            };
        }
    };

    let mut child = match Command::new(program)
        .args(args)
        .stdout(Stdio::from(writer))
        .stderr(Stdio::from(stderr_writer))
        .spawn()
    {
        Ok(child) => child,
        Err(err) => {
            return ExecResult {
                exit_code: 127,
                output: format!("retry-maven: failed to spawn {program}: {err}\n"),
            };
        }
    };

    let mut bytes = Vec::new();
    let _ = reader.read_to_end(&mut bytes);
    let status = child.wait();
    let exit_code = status.ok().and_then(|s| s.code()).unwrap_or(1);
    ExecResult {
        exit_code,
        output: String::from_utf8_lossy(&bytes).into_owned(),
    }
}

/// CLI entry point for `retry-maven`.
pub fn cli(args: &[String]) -> i32 {
    run_with(args, execute_command, |secs| {
        thread::sleep(Duration::from_secs(secs))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_only_maven_downloads_retry() {
        assert!(transient_download(
            "Could not GET 'https://repo.maven.apache.org/maven2/a.jar'. Received status code 429 from server"
        ));
        for message in [
            "Compilation failed",
            "HTTP 429",
            "Could not GET 'https://evil.test/a'. Received status code 429",
            "Could not GET 'https://repo.maven.apache.org/maven2/a.jar'. Received status code 404",
        ] {
            assert!(
                !transient_download(message),
                "expected non-retryable for: {message}"
            );
        }
    }

    #[test]
    fn test_bounded_retries_preserve_exit() {
        let mut calls: Vec<Vec<String>> = Vec::new();
        let mut delays: Vec<u64> = Vec::new();
        let cmd = vec!["synthetic".to_string()];

        let exit = run_with(
            &cmd,
            |command| {
                calls.push(command.to_vec());
                ExecResult {
                    exit_code: 7,
                    output: "Could not GET 'https://repo.maven.apache.org/maven2/a'. Received status code 429\n".to_string(),
                }
            },
            |delay| delays.push(delay),
        );
        assert_eq!(exit, 7);
        assert_eq!(delays, vec![30, 60]);
        assert_eq!(calls.len(), 3);

        calls.clear();
        let exit = run_with(
            &cmd,
            |command| {
                calls.push(command.to_vec());
                ExecResult {
                    exit_code: 2,
                    output: "Compilation failed\n".to_string(),
                }
            },
            |delay| delays.push(delay),
        );
        assert_eq!(exit, 2);
        assert_eq!(calls.len(), 1);
    }
}
