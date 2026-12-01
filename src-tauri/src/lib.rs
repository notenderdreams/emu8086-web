use tauri::{webview::NewWindowResponse, WebviewWindowBuilder};

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            // Built here rather than from the config so the webview can allow
            // the help window (window.open) and file saves (<a download>).
            WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
                .on_new_window(|_, _| NewWindowResponse::Allow)
                .on_download(|_, _| true)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
