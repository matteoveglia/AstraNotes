#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Error reporting is optional: a missing/invalid DSN must not stop the app
    // from building or launching. Avoid logging the DSN itself.
    let _guard = option_env!("ASTRANOTES_EMBEDDED_SENTRY_DSN")
        .filter(|dsn| !dsn.is_empty())
        .and_then(|dsn| match dsn.parse::<sentry::types::Dsn>() {
            Ok(dsn) => Some(dsn),
            Err(_) => {
                eprintln!("Sentry reporting disabled: invalid DSN");
                None
            }
        })
        .map(|dsn| {
            sentry::init(sentry::ClientOptions {
                dsn: Some(dsn),
                release: sentry::release_name!(),
                ..Default::default()
            })
        });

    app_lib::run();
}
