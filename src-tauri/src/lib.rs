use tauri::{
    menu::{Menu, MenuItem},
    tray::{TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

mod quick_reply;

const INJECTED_CSS: &str = include_str!(concat!(env!("OUT_DIR"), "/bimbam_bundle.css"));
const INJECTED_JS: &str = include_str!(concat!(env!("OUT_DIR"), "/bimbam_bundle.js"));
const MESSENGER_URL: &str = "https://www.facebook.com/messages";
const FACEBOOK_FEED_URL: &str = "https://www.facebook.com/";
const AUTH_HASH_ITERATIONS: std::num::NonZeroU32 =
    std::num::NonZeroU32::new(120_000).expect("PBKDF2 iteration count must be nonzero");
const PIN_SALT: [u8; 16] = [
    0xb8, 0x4a, 0x4f, 0x3c, 0xd2, 0x4d, 0x1c, 0x17, 0xf1, 0x98, 0x03, 0xef, 0x2d, 0x4e, 0xb0,
    0xa1,
];
const PIN_HASH: [u8; 32] = [
    0x58, 0xaf, 0x53, 0xd4, 0x57, 0x1d, 0xe1, 0x41, 0x83, 0x54, 0xc6, 0x2f, 0x84, 0x60, 0xf2,
    0x0d, 0xe4, 0x9e, 0x2b, 0xba, 0x85, 0x70, 0x6e, 0xbb, 0x9f, 0x1b, 0xae, 0xdd, 0x35, 0xbe,
    0x79, 0x66,
];
const RECOVERY_SALT: [u8; 16] = [
    0x54, 0x8e, 0x2d, 0x72, 0x7f, 0x0c, 0xb6, 0x21, 0xb6, 0xe4, 0xa6, 0xf6, 0x0f, 0xd1, 0x2d,
    0x39,
];
const RECOVERY_HASH: [u8; 32] = [
    0x73, 0xa7, 0x97, 0x37, 0xab, 0x19, 0x8b, 0x9c, 0x78, 0xf5, 0x81, 0x5f, 0xc6, 0x94, 0x46,
    0x8b, 0xeb, 0xef, 0x02, 0xbb, 0xaa, 0x2f, 0xf8, 0x23, 0x35, 0x50, 0xd3, 0xfa, 0x2a, 0xb0,
    0xee, 0x86,
];

fn startup_destination(auto_open_feed: bool) -> &'static str {
    if auto_open_feed {
        FACEBOOK_FEED_URL
    } else {
        MESSENGER_URL
    }
}

#[derive(Default)]
struct AuthState {
    auth_page_url: Option<tauri::Url>,
    unlocked: bool,
    pin_verified: bool,
    question_verified: bool,
    failed_attempts: u8,
    blocked_until: Option<Instant>,
}

impl AuthState {
    fn reset_for_reopen(&mut self) {
        self.unlocked = false;
        self.pin_verified = false;
        self.question_verified = false;
        self.failed_attempts = 0;
        self.blocked_until = None;
    }
}

fn verify_auth_credential(credential: &str, recovery: bool) -> bool {
    let (salt, expected) = if recovery {
        (&RECOVERY_SALT[..], &RECOVERY_HASH[..])
    } else {
        (&PIN_SALT[..], &PIN_HASH[..])
    };
    let normalized_credential = if recovery {
        credential.to_lowercase()
    } else {
        credential.to_string()
    };
    ring::pbkdf2::verify(
        ring::pbkdf2::PBKDF2_HMAC_SHA256,
        AUTH_HASH_ITERATIONS,
        salt,
        normalized_credential.as_bytes(),
        expected,
    )
    .is_ok()
}

#[tauri::command]
fn unlock_app(
    auth: State<'_, Mutex<AuthState>>,
    credential: String,
    step: String,
) -> Result<(), String> {
    let mut auth = auth.lock().map_err(|error| error.to_string())?;
    if auth.unlocked {
        return Ok(());
    }
    if step != "password" && step != "question" {
        return Err("Bước xác thực không hợp lệ.".into());
    }
    if step == "question" && !auth.pin_verified {
        return Err("Hãy hoàn tất bước mật khẩu trước.".into());
    }
    if step == "password" && auth.pin_verified {
        return Err("Bước mật khẩu đã hoàn tất.".into());
    }
    if let Some(blocked_until) = auth.blocked_until {
        if Instant::now() < blocked_until {
            return Err("Thử quá nhiều lần. Vui lòng đợi 10 giây.".into());
        }
        auth.blocked_until = None;
        auth.failed_attempts = 0;
    }
    let is_question = step == "question";
    if credential.len() > 128 || !verify_auth_credential(credential.trim(), is_question) {
        auth.failed_attempts = auth.failed_attempts.saturating_add(1);
        if auth.failed_attempts >= 5 {
            auth.failed_attempts = 0;
            auth.blocked_until = Some(Instant::now() + Duration::from_secs(10));
            return Err("Thử quá nhiều lần. Vui lòng đợi 10 giây.".into());
        }
        return Err("Mật khẩu hoặc câu trả lời chưa đúng.".into());
    }

    auth.failed_attempts = 0;
    auth.blocked_until = None;
    if !is_question {
        auth.pin_verified = true;
        return Ok(());
    }

    auth.question_verified = true;
    Ok(())
}

#[tauri::command]
fn finish_unlock(
    app: AppHandle,
    auth: State<'_, Mutex<AuthState>>,
    startup_page: State<'_, StartupPageManager>,
) -> Result<(), String> {
    let mut auth = auth.lock().map_err(|error| error.to_string())?;
    if auth.unlocked {
        return Ok(());
    }
    if !auth.pin_verified || !auth.question_verified {
        return Err("Hãy hoàn tất hai bước xác thực trước.".into());
    }
    let auto_open_feed = startup_page
        .auto_open_feed
        .lock()
        .map_err(|error| error.to_string())?;
    let url = tauri::Url::parse(startup_destination(*auto_open_feed))
        .map_err(|error| error.to_string())?;
    app.get_webview_window("main")
        .ok_or_else(|| "Không tìm thấy cửa sổ chính.".to_string())?
        .navigate(url)
        .map_err(|error| error.to_string())?;
    auth.unlocked = true;
    Ok(())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TabInfo {
    label: String,
    title: String,
}

#[derive(Clone, Serialize)]
struct TabsSnapshot {
    tabs: Vec<TabInfo>,
    active: String,
}

struct TabManager {
    tabs: Mutex<Vec<TabInfo>>,
    active: Mutex<String>,
    next_id: Mutex<u64>,
    tenor_return_targets: Mutex<HashMap<String, String>>,
}

struct ThemeStyles(String);

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct MemoryTrimSettings {
    enabled: bool,
    threshold_mb: u64,
}

impl Default for MemoryTrimSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            threshold_mb: 1024,
        }
    }
}

impl MemoryTrimSettings {
    fn validate(&self) -> Result<(), String> {
        if !(256..=32768).contains(&self.threshold_mb) {
            return Err("Ngưỡng RAM phải từ 256 đến 32768 MB".into());
        }
        Ok(())
    }
}

struct MemoryTrimManager {
    settings: Mutex<MemoryTrimSettings>,
    settings_path: PathBuf,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct StartupPageSettings {
    auto_open_feed: bool,
}

impl Default for StartupPageSettings {
    fn default() -> Self {
        Self {
            auto_open_feed: true,
        }
    }
}

struct StartupPageManager {
    auto_open_feed: Mutex<bool>,
    settings_path: PathBuf,
}

impl StartupPageManager {
    fn load(app: &AppHandle) -> Result<Self, String> {
        let config_dir = app
            .path()
            .app_config_dir()
            .map_err(|error| error.to_string())?;
        fs::create_dir_all(&config_dir).map_err(|error| error.to_string())?;
        let settings_path = config_dir.join("startup-page-settings.json");
        let settings = match fs::read_to_string(&settings_path) {
            Ok(contents) => serde_json::from_str::<StartupPageSettings>(&contents)
                .map_err(|error| format!("Không thể đọc cài đặt trang khởi động: {error}"))?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                StartupPageSettings::default()
            }
            Err(error) => return Err(format!("Không thể đọc cài đặt trang khởi động: {error}")),
        };

        Ok(Self {
            auto_open_feed: Mutex::new(settings.auto_open_feed),
            settings_path,
        })
    }

    fn save(&self, auto_open_feed: bool) -> Result<(), String> {
        let settings = StartupPageSettings { auto_open_feed };
        let serialized = serde_json::to_vec(&settings).map_err(|error| error.to_string())?;
        let temporary_path = self.settings_path.with_extension("json.tmp");
        fs::write(&temporary_path, serialized).map_err(|error| error.to_string())?;
        fs::rename(&temporary_path, &self.settings_path).map_err(|error| error.to_string())
    }
}

impl MemoryTrimManager {
    fn load(app: &AppHandle) -> Result<Self, String> {
        let config_dir = app
            .path()
            .app_config_dir()
            .map_err(|error| error.to_string())?;
        fs::create_dir_all(&config_dir).map_err(|error| error.to_string())?;
        let settings_path = config_dir.join("memory-trim-settings.json");
        let settings = match fs::read_to_string(&settings_path) {
            Ok(contents) => serde_json::from_str::<MemoryTrimSettings>(&contents)
                .map_err(|error| format!("Không thể đọc cài đặt tối ưu RAM: {error}"))?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                MemoryTrimSettings::default()
            }
            Err(error) => return Err(format!("Không thể đọc cài đặt tối ưu RAM: {error}")),
        };
        settings.validate()?;

        Ok(Self {
            settings: Mutex::new(settings),
            settings_path,
        })
    }

    fn save(&self, settings: &MemoryTrimSettings) -> Result<(), String> {
        let serialized = serde_json::to_vec(settings).map_err(|error| error.to_string())?;
        let temporary_path = self.settings_path.with_extension("json.tmp");
        fs::write(&temporary_path, serialized).map_err(|error| error.to_string())?;
        fs::rename(&temporary_path, &self.settings_path).map_err(|error| error.to_string())
    }
}

impl Default for TabManager {
    fn default() -> Self {
        Self {
            tabs: Mutex::new(vec![TabInfo {
                label: "main".into(),
                title: "Messenger".into(),
            }]),
            active: Mutex::new("main".into()),
            next_id: Mutex::new(1),
            tenor_return_targets: Mutex::new(HashMap::new()),
        }
    }
}

fn tabs_snapshot(state: &TabManager) -> Result<TabsSnapshot, String> {
    Ok(TabsSnapshot {
        tabs: state.tabs.lock().map_err(|error| error.to_string())?.clone(),
        active: state
            .active
            .lock()
            .map_err(|error| error.to_string())?
            .clone(),
    })
}

fn emit_tabs(app: &AppHandle, state: &TabManager) -> Result<(), String> {
    app.emit("bimbam:tabs-updated", tabs_snapshot(state)?)
        .map_err(|error| error.to_string())
}

fn parse_tab_url(value: &str) -> Result<tauri::Url, String> {
    let url = value
        .parse::<tauri::Url>()
        .map_err(|error| format!("Địa chỉ không hợp lệ: {error}"))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("Chỉ hỗ trợ trang web HTTP hoặc HTTPS".into());
    }
    Ok(url)
}

fn parse_tenor_gif_url(value: &str) -> Result<tauri::Url, String> {
    let url = value
        .parse::<tauri::Url>()
        .map_err(|error| format!("Liên kết GIF không hợp lệ: {error}"))?;
    if url.scheme() != "https"
        || url.host_str() != Some("tenor.com")
        || !url.path().starts_with("/view/")
    {
        return Err("Chỉ chấp nhận liên kết GIF từ trang Tenor.".into());
    }
    Ok(url)
}

#[tauri::command]
fn list_tabs(state: State<'_, TabManager>) -> Result<TabsSnapshot, String> {
    tabs_snapshot(&state)
}

#[tauri::command]
fn get_memory_trim_settings(
    state: State<'_, MemoryTrimManager>,
) -> Result<MemoryTrimSettings, String> {
    state
        .settings
        .lock()
        .map_err(|error| error.to_string())
        .map(|settings| settings.clone())
}

#[tauri::command]
fn set_memory_trim_settings(
    state: State<'_, MemoryTrimManager>,
    enabled: bool,
    threshold_mb: u64,
) -> Result<(), String> {
    let settings = MemoryTrimSettings {
        enabled,
        threshold_mb,
    };
    settings.validate()?;
    let mut current = state
        .settings
        .lock()
        .map_err(|error| error.to_string())?;
    state.save(&settings)?;
    *current = settings;
    Ok(())
}

#[tauri::command]
fn get_auto_open_feed(state: State<'_, StartupPageManager>) -> Result<bool, String> {
    state
        .auto_open_feed
        .lock()
        .map_err(|error| error.to_string())
        .map(|enabled| *enabled)
}

#[tauri::command]
fn set_auto_open_feed(
    state: State<'_, StartupPageManager>,
    enabled: bool,
) -> Result<(), String> {
    let mut current = state
        .auto_open_feed
        .lock()
        .map_err(|error| error.to_string())?;
    state.save(enabled)?;
    *current = enabled;
    Ok(())
}

#[tauri::command]
fn select_tenor_gif(
    app: AppHandle,
    window: tauri::WebviewWindow,
    state: State<'_, TabManager>,
    gif_url: String,
) -> Result<(), String> {
    let source_url = window.url().map_err(|error| error.to_string())?;
    if source_url.scheme() != "https" || source_url.host_str() != Some("tenor.com") {
        return Err("Chỉ có thể chọn GIF từ trang Tenor.".into());
    }
    let gif_url = parse_tenor_gif_url(&gif_url)?;
    let source_label = window.label().to_string();
    let return_label = state
        .tenor_return_targets
        .lock()
        .map_err(|error| error.to_string())?
        .get(&source_label)
        .cloned()
        .unwrap_or_else(|| "main".into());
    let target_label = if app.get_webview_window(&return_label).is_some() {
        return_label
    } else {
        "main".into()
    };
    let target = app
        .get_webview_window(&target_label)
        .ok_or_else(|| "Không tìm thấy cửa sổ Messenger.".to_string())?;
    let target_url = target.url().map_err(|error| error.to_string())?;
    if target_url.host_str() != Some("www.facebook.com")
        || !target_url.path().starts_with("/messages/")
    {
        return Err("Mở cuộc trò chuyện Messenger trước khi chọn GIF.".into());
    }
    state
        .tenor_return_targets
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&source_label);

    target.show().map_err(|error| error.to_string())?;
    target.set_focus().map_err(|error| error.to_string())?;
    *state
        .active
        .lock()
        .map_err(|error| error.to_string())? = target_label.clone();

    window.close().map_err(|error| error.to_string())?;
    target
        .emit("bimbam:send-tenor-gif", gif_url.to_string())
        .map_err(|error| error.to_string())?;
    emit_tabs(&app, &state)
}

fn should_trim_memory(settings: &MemoryTrimSettings, available_bytes: u64) -> bool {
    settings.enabled
        && available_bytes <= settings.threshold_mb.saturating_mul(1024 * 1024)
}

fn start_memory_trim_monitor(app: AppHandle) {
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(60));

        let settings = match app
            .state::<MemoryTrimManager>()
            .settings
            .lock()
            .map(|settings| settings.clone())
        {
            Ok(settings) => settings,
            Err(error) => {
                eprintln!("Không thể đọc cài đặt tối ưu RAM: {error}");
                continue;
            }
        };
        if !settings.enabled {
            continue;
        }

        let available_bytes = match available_memory_bytes() {
            Ok(available_bytes) => available_bytes,
            Err(error) => {
                eprintln!("Không thể kiểm tra RAM khả dụng: {error}");
                continue;
            }
        };
        if should_trim_memory(&settings, available_bytes) {
            if let Err(error) = trim_current_process_memory() {
                eprintln!("Không thể tối ưu bộ nhớ của app: {error}");
            }
        }
    });
}

fn available_memory_bytes() -> Result<u64, String> {
    let mut system = sysinfo::System::new();
    system.refresh_memory();
    Ok(system.available_memory())
}

#[cfg(target_os = "windows")]
fn trim_current_process_memory() -> Result<(), String> {
    use windows_sys::Win32::{
        Foundation::GetLastError,
        System::{ProcessStatus::EmptyWorkingSet, Threading::GetCurrentProcess},
    };

    if unsafe { EmptyWorkingSet(GetCurrentProcess()) } == 0 {
        return Err(format!("Windows error {}", unsafe { GetLastError() }));
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn trim_current_process_memory() -> Result<(), String> {
    unsafe extern "C" {
        fn malloc_trim(pad: usize) -> i32;
    }

    unsafe {
        malloc_trim(0);
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn trim_current_process_memory() -> Result<(), String> {
    use std::ffi::c_void;

    #[link(name = "System")]
    unsafe extern "C" {
        fn malloc_default_zone() -> *mut c_void;
        fn malloc_zone_pressure_relief(zone: *mut c_void, goal: usize) -> usize;
    }

    unsafe {
        malloc_zone_pressure_relief(malloc_default_zone(), 0);
    }
    Ok(())
}

#[tauri::command]
fn create_tab(
    app: AppHandle,
    state: State<'_, TabManager>,
    theme: State<'_, ThemeStyles>,
    url: String,
) -> Result<String, String> {
    let parsed_url = parse_tab_url(&url)?;
    let title = parsed_url.host_str().unwrap_or("Trang mới").to_string();
    let label = {
        let mut next_id = state
            .next_id
            .lock()
            .map_err(|error| error.to_string())?;
        let label = format!("tab-{next_id}");
        *next_id += 1;
        label
    };

    let active_label = state
        .active
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    let active_window = app
        .get_webview_window(&active_label)
        .or_else(|| app.get_webview_window("main"))
        .ok_or_else(|| "Không tìm thấy cửa sổ đang mở".to_string())?;
    let scale = active_window.scale_factor().map_err(|error| error.to_string())?;
    let position = active_window
        .outer_position()
        .map_err(|error| error.to_string())?;
    let size = active_window
        .inner_size()
        .map_err(|error| error.to_string())?;
    let is_tenor_tab = parsed_url.host_str() == Some("tenor.com");

    let new_window =
        tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::External(parsed_url))
            .title(format!("{title} — BimBimBamBam"))
            .position(position.x as f64 / scale, position.y as f64 / scale)
            .inner_size(size.width as f64 / scale, size.height as f64 / scale)
            .skip_taskbar(true)
            .visible(false)
            .initialization_script(&build_init_script(&theme.0))
            .on_navigation(|target_url| is_blocked_tracker(target_url.as_str()))
            .build()
            .map_err(|error| error.to_string())?;

    if let Err(error) = new_window.show() {
        let _ = new_window.close();
        return Err(error.to_string());
    }
    if let Err(error) = new_window.set_focus() {
        let _ = new_window.close();
        return Err(error.to_string());
    }

    if is_tenor_tab {
        state
            .tenor_return_targets
            .lock()
            .map_err(|error| error.to_string())?
            .insert(label.clone(), active_label.clone());
    }
    state
        .tabs
        .lock()
        .map_err(|error| error.to_string())?
        .push(TabInfo {
            label: label.clone(),
            title,
        });
    *state
        .active
        .lock()
        .map_err(|error| error.to_string())? = label.clone();
    emit_tabs(&app, &state)?;
    Ok(label)
}

#[tauri::command]
fn switch_tab(app: AppHandle, state: State<'_, TabManager>, label: String) -> Result<(), String> {
    let exists = state
        .tabs
        .lock()
        .map_err(|error| error.to_string())?
        .iter()
        .any(|tab| tab.label == label);
    if !exists {
        return Err("Không tìm thấy trang cần chuyển".into());
    }

    let target = app
        .get_webview_window(&label)
        .ok_or_else(|| "Cửa sổ trang không còn tồn tại".to_string())?;
    target.show().map_err(|error| error.to_string())?;
    target.set_focus().map_err(|error| error.to_string())?;
    *state
        .active
        .lock()
        .map_err(|error| error.to_string())? = label;
    emit_tabs(&app, &state)
}

#[tauri::command]
fn close_tab(app: AppHandle, state: State<'_, TabManager>, label: String) -> Result<(), String> {
    if label == "main" {
        return Err("Không thể đóng trang Messenger mặc định".into());
    }
    let next_label = {
        let mut tabs = state.tabs.lock().map_err(|error| error.to_string())?;
        let index = tabs
            .iter()
            .position(|tab| tab.label == label)
            .ok_or_else(|| "Không tìm thấy trang cần đóng".to_string())?;
        tabs.remove(index);
        tabs.get(index.saturating_sub(1))
            .map(|tab| tab.label.clone())
            .unwrap_or_else(|| "main".into())
    };

    let was_active = *state
        .active
        .lock()
        .map_err(|error| error.to_string())?
        == label;
    state
        .tenor_return_targets
        .lock()
        .map_err(|error| error.to_string())?
        .retain(|tenor_label, return_label| tenor_label != &label && return_label != &label);
    if was_active {
        let next = app
            .get_webview_window(&next_label)
            .ok_or_else(|| "Không tìm thấy trang để chuyển tới".to_string())?;
        next.show().map_err(|error| error.to_string())?;
        next.set_focus().map_err(|error| error.to_string())?;
        *state
            .active
            .lock()
            .map_err(|error| error.to_string())? = next_label;
    }
    if let Some(window) = app.get_webview_window(&label) {
        window.close().map_err(|error| error.to_string())?;
    }
    emit_tabs(&app, &state)
}

fn build_init_script(custom_css: &str) -> String {
    let injected_css = format!("{INJECTED_CSS}\n{custom_css}");
    let escaped_css = serde_json::to_string(&injected_css)
        .expect("failed to encode injected CSS as a JavaScript string");
    let app_version = serde_json::to_string(env!("CARGO_PKG_VERSION"))
        .expect("failed to encode app version as a JavaScript string");
    format!(
        r#"
(function() {{
  window.BimBam = window.BimBam || {{}};
  window.BimBam.appVersion = {app_version};
  function injectStyles() {{
    if (document.getElementById('bimbam-pro-style')) return;
    const style = document.createElement('style');
    style.id = 'bimbam-pro-style';
    style.textContent = {escaped_css};
    (document.head || document.documentElement).appendChild(style);
  }}
  if (document.documentElement) {{
    injectStyles();
  }}
  window.addEventListener('DOMContentLoaded', injectStyles, {{ once: true }});
}})();
{INJECTED_JS}
"#
    )
}

fn is_blocked_tracker(url: &str) -> bool {
    const BLOCKED_PATTERNS: [&str; 5] = [
        "pixel.facebook.com",
        "/ajax/bz",
        "/logging/",
        "impression",
        "cavalry",
    ];
    !BLOCKED_PATTERNS.iter().any(|pattern| url.contains(pattern))
}

#[derive(Deserialize, Serialize)]
struct LatestGitHubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
}

#[derive(Deserialize)]
struct GitHubApiError {
    message: String,
}

#[tauri::command]
async fn get_latest_release() -> Result<LatestGitHubRelease, String> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }

    let response = reqwest::Client::builder()
        .user_agent(concat!("BimBimBamBam/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|error| format!("Không thể khởi tạo kết nối GitHub: {error}"))?
        .get("https://api.github.com/repos/ki4807071-dotcom/facebook/releases/latest")
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| format!("Không thể kết nối đến GitHub: {error}"))?;

    if !response.status().is_success() {
        let status = response.status();
        let message = response
            .json::<GitHubApiError>()
            .await
            .map(|error| error.message)
            .unwrap_or_default();
        return Err(if message.is_empty() {
            format!("GitHub API trả về HTTP {status}")
        } else {
            format!("GitHub API trả về HTTP {status}: {message}")
        });
    }

    let release = response
        .json::<LatestGitHubRelease>()
        .await
        .map_err(|error| format!("Không thể đọc thông tin bản phát hành GitHub: {error}"))?;
    if release.tag_name.trim().is_empty() {
        return Err("GitHub không trả về mã phiên bản bản phát hành.".into());
    }

    Ok(release)
}

#[tauri::command]
async fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;

    let url = parse_tab_url(&url)?;
    app.opener()
        .open_url(url.to_string(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn get_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;

    app.autolaunch().is_enabled().map_err(|error| error.to_string())
}

#[tauri::command]
fn set_autostart_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;

    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    }
    .map_err(|error| error.to_string())
}

#[tauri::command]
fn show_message_notification(
    app: AppHandle,
    sender: String,
    conversation_id: Option<String>,
) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;

    let sender = sender.trim();
    let sender = if sender.is_empty() {
        "người gửi".to_string()
    } else {
        sender.chars().take(80).collect()
    };
    if let Some(conversation_id) = conversation_id
        .as_deref()
        .map(str::trim)
        .filter(|conversation_id| !conversation_id.is_empty())
    {
        quick_reply::set_pending_target(&app, conversation_id);

        #[cfg(target_os = "windows")]
        {
            return quick_reply::show_toast_with_activation(
                &app,
                "BimBimBamBam",
                &format!("Ê Sigma, bạn nhận tin nhắn mới từ {sender}"),
                conversation_id.to_string(),
            );
        }

        #[cfg(not(target_os = "windows"))]
        {
            let _ = conversation_id;
        }
    }

    app.notification()
        .builder()
        .title("BimBimBamBam")
        .body(format!("Ê Sigma, bạn nhận tin nhắn mới từ {sender}"))
        .show()
        .map_err(|error| error.to_string())
}

fn load_custom_theme_css(app: &AppHandle) -> Result<String, String> {
    const MAX_THEME_SIZE: u64 = 256 * 1024;
    let explicit_path = std::env::var_os("BIMBAM_THEME_CSS").map(PathBuf::from);
    let path = match explicit_path.as_ref() {
        Some(path) => path.clone(),
        None => app
            .path()
            .resource_dir()
            .map_err(|error| error.to_string())?
            .join("themes/custom.css"),
    };

    match fs::metadata(&path) {
        Ok(metadata) if metadata.len() > MAX_THEME_SIZE => {
            Err(format!("Tệp theme vượt quá giới hạn 256 KiB: {}", path.display()))
        }
        Ok(_) => fs::read_to_string(&path)
            .map_err(|error| format!("Không thể đọc theme {}: {error}", path.display())),
        Err(error)
            if explicit_path.is_none() && error.kind() == std::io::ErrorKind::NotFound =>
        {
            Ok(String::new())
        }
        Err(error) => Err(format!("Không thể đọc theme {}: {error}", path.display())),
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(TabManager::default())
        .manage(quick_reply::QuickReplyState::default())
        .manage(Mutex::new(AuthState::default()))
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            get_latest_release,
            unlock_app,
            finish_unlock,
            get_auto_open_feed,
            set_auto_open_feed,
            select_tenor_gif,
            get_autostart_enabled,
            set_autostart_enabled,
            get_memory_trim_settings,
            set_memory_trim_settings,
            show_message_notification,
            list_tabs,
            create_tab,
            switch_tab,
            close_tab
        ])
        .setup(move |app| {
            let memory_trim = MemoryTrimManager::load(app.handle())
                .map_err(std::io::Error::other)?;
            app.manage(memory_trim);
            let startup_page =
                StartupPageManager::load(app.handle()).map_err(std::io::Error::other)?;
            app.manage(startup_page);
            start_memory_trim_monitor(app.handle().clone());
            let custom_css =
                load_custom_theme_css(app.handle()).map_err(std::io::Error::other)?;
            app.manage(ThemeStyles(custom_css));

            let show_item =
                MenuItem::with_id(app, "show", "Hiện BimBimBamBam", true, None::<&str>)?;
            let update_item =
                MenuItem::with_id(app, "check-update", "Kiểm tra cập nhật", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Thoát", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &update_item, &quit_item])?;

            let _tray = TrayIconBuilder::new()
                .icon(
                    tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png"))
                        .expect("failed to load tray icon"),
                )
                .menu(&tray_menu)
                .tooltip("BimBimBamBam")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "check-update" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                            let _ = window.emit("bimbam-check-update", ());
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { .. } = event {
                        if let Some(window) = tray.app_handle().get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                })
                .build(app)?;

            let init_script = build_init_script(&app.state::<ThemeStyles>().0);
            let url = tauri::WebviewUrl::App("index.html".into());
            let window = tauri::WebviewWindowBuilder::new(app, "main", url)
                .title("BimBimBamBam")
                .inner_size(1140.0, 760.0)
                .min_inner_size(640.0, 460.0)
                .initialization_script(&init_script)
                .on_navigation(|target_url| is_blocked_tracker(target_url.as_str()));

            #[cfg(target_os = "macos")]
            let window = window.transparent(true);

            let _window = window.build()?;
            let auth_page_url = _window.url().map_err(std::io::Error::other)?;
            let auth_state = app.state::<Mutex<AuthState>>();
            auth_state
                .lock()
                .map_err(|error| std::io::Error::other(error.to_string()))?
                .auth_page_url = Some(auth_page_url);

            #[cfg(target_os = "macos")]
            {
                use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};
                let _ = apply_vibrancy(&_window, NSVisualEffectMaterial::Sidebar, None, None);
            }

            #[cfg(target_os = "windows")]
            {
                use window_vibrancy::apply_mica;
                let _ = apply_mica(&_window, Some(true));
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Focused(true) = event {
                let app = window.app_handle();
                if let Some(state) = app.try_state::<TabManager>() {
                    let is_tab = match state.tabs.lock() {
                        Ok(tabs) => tabs.iter().any(|tab| tab.label == window.label()),
                        Err(error) => {
                            eprintln!("Không thể đọc danh sách tab: {error}");
                            false
                        }
                    };
                    if is_tab {
                        match state.active.lock() {
                            Ok(mut active) if *active != window.label() => {
                                *active = window.label().to_string();
                                drop(active);
                                if let Err(error) = emit_tabs(&app, &state) {
                                    eprintln!("Không thể đồng bộ tab đang mở: {error}");
                                }
                            }
                            Err(error) => {
                                eprintln!("Không thể đọc tab đang mở: {error}");
                            }
                            _ => {}
                        }
                    }
                }
                if let Some(state) = app.try_state::<quick_reply::QuickReplyState>() {
                    if let Ok(target) = state.0.lock() {
                        if let Some(target) = target.as_ref() {
                            if quick_reply::now_ms().saturating_sub(target.created_at_ms) < 120_000 {
                                let _ = app.emit(
                                    "quick-reply://pending-banner",
                                    target.conversation_id.clone(),
                                );
                            }
                        }
                    }
                }
            }

            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let result = (|| -> Result<(), String> {
                        let auth_state = window.app_handle().state::<Mutex<AuthState>>();
                        let mut auth = auth_state.lock().map_err(|error| error.to_string())?;
                        let auth_page_url = auth
                            .auth_page_url
                            .clone()
                            .ok_or_else(|| "Không tìm thấy trang mở khóa.".to_string())?;
                        let webview = window
                            .app_handle()
                            .get_webview_window(window.label())
                            .ok_or_else(|| "Không tìm thấy cửa sổ chính.".to_string())?;
                        webview
                            .navigate(auth_page_url)
                            .map_err(|error| error.to_string())?;
                        auth.reset_for_reopen();
                        webview.hide().map_err(|error| error.to_string())
                    })();
                    if let Err(error) = result {
                        eprintln!("Không thể khóa ứng dụng trước khi ẩn cửa sổ: {error}");
                    }
                } else {
                    let app = window.app_handle();
                    if let Some(state) = app.try_state::<TabManager>() {
                        if let Ok(mut tabs) = state.tabs.lock() {
                            tabs.retain(|tab| tab.label != window.label());
                            if let Ok(mut active) = state.active.lock() {
                                if *active == window.label() {
                                    let next_label = tabs
                                        .last()
                                        .map(|tab| tab.label.clone())
                                        .unwrap_or_else(|| "main".into());
                                    *active = next_label.clone();
                                    if let Some(next) = app.get_webview_window(&next_label) {
                                        let _ = next.show();
                                        let _ = next.set_focus();
                                    }
                                }
                            }
                            let _ = emit_tabs(&app, &state);
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running BimBimBamBam");
}

#[cfg(test)]
mod tests {
    use super::{
        parse_tenor_gif_url, should_trim_memory, startup_destination, verify_auth_credential,
        AuthState, MemoryTrimSettings, StartupPageSettings, FACEBOOK_FEED_URL, MESSENGER_URL,
    };

    #[test]
    fn startup_destination_uses_the_saved_feed_preference() {
        let settings = StartupPageSettings::default();
        assert!(settings.auto_open_feed);
        assert_eq!(startup_destination(settings.auto_open_feed), FACEBOOK_FEED_URL);
        assert_eq!(startup_destination(false), MESSENGER_URL);
    }

    #[test]
    fn accepts_only_tenor_gif_share_links() {
        assert!(parse_tenor_gif_url("https://tenor.com/view/cat-gif-123").is_ok());
        assert!(parse_tenor_gif_url("https://tenor.com/search/cat-gifs").is_err());
        assert!(parse_tenor_gif_url("https://example.com/view/cat-gif-123").is_err());
        assert!(parse_tenor_gif_url("http://tenor.com/view/cat-gif-123").is_err());
    }

    #[test]
    fn resets_authentication_when_reopening_window() {
        let mut auth = AuthState {
            unlocked: true,
            pin_verified: true,
            question_verified: true,
            failed_attempts: 3,
            blocked_until: Some(std::time::Instant::now()),
            ..AuthState::default()
        };

        auth.reset_for_reopen();

        assert!(!auth.unlocked);
        assert!(!auth.pin_verified);
        assert!(!auth.question_verified);
        assert_eq!(auth.failed_attempts, 0);
        assert!(auth.blocked_until.is_none());
    }

    #[test]
    fn verifies_configured_authentication_steps() {
        assert!(verify_auth_credential("161111", false));
        assert!(verify_auth_credential("Ngân", true));
        assert!(!verify_auth_credential("161112", false));
        assert!(!verify_auth_credential("người khác", true));
    }

    #[test]
    fn trims_when_available_memory_is_at_or_below_threshold() {
        let settings = MemoryTrimSettings::default();
        let threshold_bytes = settings.threshold_mb * 1024 * 1024;

        assert!(should_trim_memory(&settings, threshold_bytes));
        assert!(!should_trim_memory(&settings, threshold_bytes + 1));
    }

    #[test]
    fn does_not_trim_when_disabled() {
        let settings = MemoryTrimSettings {
            enabled: false,
            threshold_mb: 1024,
        };

        assert!(!should_trim_memory(&settings, 0));
    }

    #[test]
    fn rejects_thresholds_outside_supported_range() {
        assert!(MemoryTrimSettings {
            enabled: true,
            threshold_mb: 255,
        }
        .validate()
        .is_err());
        assert!(MemoryTrimSettings {
            enabled: true,
            threshold_mb: 256,
        }
        .validate()
        .is_ok());
        assert!(MemoryTrimSettings {
            enabled: true,
            threshold_mb: 32769,
        }
        .validate()
        .is_err());
    }
}
