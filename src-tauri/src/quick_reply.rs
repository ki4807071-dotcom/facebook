use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};
#[cfg(target_os = "windows")]
use tauri::Emitter;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct QuickReplyTarget {
    pub conversation_id: String,
    pub created_at_ms: u64,
}

#[derive(Default)]
pub struct QuickReplyState(pub Mutex<Option<QuickReplyTarget>>);

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

pub fn set_pending_target(app: &AppHandle, conversation_id: &str) {
    if let Ok(mut target) = app.state::<QuickReplyState>().0.lock() {
        *target = Some(QuickReplyTarget {
            conversation_id: conversation_id.to_string(),
            created_at_ms: now_ms(),
        });
    }
}

#[cfg(target_os = "windows")]
pub fn clear_pending_target(app: &AppHandle) {
    if let Ok(mut target) = app.state::<QuickReplyState>().0.lock() {
        *target = None;
    }
}

#[cfg(target_os = "windows")]
pub fn show_toast_with_activation(
    app: &AppHandle,
    title: &str,
    body: &str,
    conversation_id: String,
) -> Result<(), String> {
    use tauri_winrt_notification::{Duration, Toast};

    let handle = app.clone();
    Toast::new("com.bimbimbambam.desktop")
        .title(title)
        .text1(body)
        .duration(Duration::Short)
        .on_activated(move |action| {
            clear_pending_target(&handle);
            let _ = handle.emit("quick-reply://activate", conversation_id.clone());
            if let Some(window) = handle.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            let _ = action;
            Ok(())
        })
        .show()
        .map_err(|error| format!("toast failed: {error}"))
}
