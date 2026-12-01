use tauri::{webview::NewWindowResponse, WebviewWindowBuilder};

#[cfg(all(feature = "mcp", not(debug_assertions)))]
compile_error!("the `mcp` feature must not be built in release");

pub fn run() {
    tauri::Builder::default()
        // must stay first: a second launch just brings the running window forward
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            use tauri::Manager;
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        // restores the window's size and position from the last run
        .plugin(tauri_plugin_window_state::Builder::new().build())
        // updates from GitHub releases, verified against the public key in tauri.conf.json
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        // remembers which files the user picked, so they stay writable after a restart
        .plugin(tauri_plugin_persisted_scope::init())
        // also sends external links to the system browser
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            #[cfg(feature = "mcp")]
            {
                use tauri::Manager;
                app.handle().plugin(
                    tauri_plugin_mcp_bridge::Builder::new()
                        .bind_address("127.0.0.1")
                        .build(),
                )?;
                app.add_capability(include_str!("../mcp-capability.json"))?;
            }
            // Built here rather than from the config so the webview can allow
            // the help window (window.open).
            WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
                .on_new_window(|_, _| NewWindowResponse::Allow)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
