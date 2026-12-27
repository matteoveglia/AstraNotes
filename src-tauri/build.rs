use std::{env, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-env-changed=SENTRY_TAURI");
    println!("cargo:rerun-if-changed=../.env");

    // An explicit environment value (including an empty one) overrides the
    // optional development .env file. Only embed the DSN, never the whole file.
    let dsn = env::var("SENTRY_TAURI").ok().or_else(|| {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.env");
        dotenvy::from_path_iter(path)
            .ok()?
            .filter_map(Result::ok)
            .find_map(|(key, value)| (key == "SENTRY_TAURI").then_some(value))
    });
    // Reject control characters before emission to Cargo's build protocol.
    // Use a separate compiler-only key so option_env! cannot accidentally pick
    // up an unvalidated value from the process environment.
    let dsn = dsn
        .as_deref()
        .map(str::trim)
        .filter(|dsn| !dsn.chars().any(char::is_control))
        .unwrap_or_default();
    println!("cargo:rustc-env=ASTRANOTES_EMBEDDED_SENTRY_DSN={dsn}");

    tauri_build::build()
}
