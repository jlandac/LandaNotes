use std::process::{Child, Command};
use std::sync::Mutex;
use tauri::Manager;

struct BackendProcess(Mutex<Option<Child>>);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            // In production builds, spawn the local Node server if available
            #[cfg(not(debug_assertions))]
            {
                if let Ok(child) = Command::new("node")
                    .arg("apps/server/dist/index.js")
                    .spawn()
                {
                    app.manage(BackendProcess(Mutex::new(Some(child))));
                } else {
                    app.manage(BackendProcess(Mutex::new(None)));
                }
            }
            #[cfg(debug_assertions)]
            {
                app.manage(BackendProcess(Mutex::new(None)));
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                if let Some(state) = window.app_handle().try_state::<BackendProcess>() {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(mut child) = guard.take() {
                            let _ = child.kill();
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running LandaNotes desktop application");
}
