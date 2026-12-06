use base64::{engine::general_purpose::STANDARD, Engine};
use std::fs;
use std::path::Path;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

use crate::config::{AppConfig, ConfigManager, PinnedApp};
use crate::search::{list_installed_apps, query_spotlight, resolve_icons_batch, SpotlightItem};
use crate::wallpaper::{
    apply_windows_wallpaper, delete_saved_live_video, delete_saved_wallpaper,
    download_and_apply_wallpaper, download_live_wallpaper, get_current_windows_wallpaper,
    import_live_video_from_path, list_saved_live_videos, list_saved_wallpapers,
    save_custom_wallpaper_bytes, save_live_video_bytes, search_public_live_wallpapers,
    search_public_wallpapers, LiveWallpaperSearchResponse, SavedLiveVideo, SavedWallpaper,
    WallpaperSearchResponse,
};
use crate::win32_shell::{
    attach_wallpaper_to_desktop, detach_wallpaper_from_desktop, get_primary_screen_metrics,
    register_appbar, restore_shell_state, set_caffeine_enabled, set_desktop_icons_hidden,
    set_dwm_rounded_corners, set_launch_on_startup, set_taskbar_hidden, toggle_show_desktop,
    unregister_appbar, AppBarEdge,
};
use crate::win32_system::{
    clear_clipboard_history, connect_wifi_network, disconnect_wifi, get_clipboard_history,
    get_full_system_status, get_media_info, get_wifi_details, list_audio_output_devices,
    load_quick_notes, media_control, open_uri, quick_clean_memory, run_power_action,
    save_quick_notes, set_brightness, set_dark_mode, set_default_audio_device, set_volume,
    toggle_dnd, toggle_mute, toggle_radio, AudioOutputDevice, MediaInfo, SystemStatus, WifiDetails,
};
use crate::win32_windows::{
    close_windows, empty_recycle_bin, extract_icon_base64, focus_window, force_quit_windows,
    get_active_window, get_recycle_bin_status, list_running_apps, minimize_window,
    open_recycle_bin, perform_menu_action, set_active_window_opacity,
    toggle_active_window_always_on_top, ActiveWindowInfo, RecycleBinStatus, RunningApp,
};

/// Screen-space physical pixel rects `(left, top, right, bottom)` where the Dock should capture mouse input.
static DOCK_HIT_RECTS: OnceLock<Mutex<Vec<(i32, i32, i32, i32)>>> = OnceLock::new();

pub fn get_dock_hit_rects() -> Vec<(i32, i32, i32, i32)> {
    DOCK_HIT_RECTS
        .get_or_init(|| Mutex::new(Vec::new()))
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub fn set_dock_hit_rects(rects: Vec<[f64; 4]>, window: WebviewWindow) {
    let pos = window.outer_position().unwrap_or(PhysicalPosition::new(0, 0));
    let scale = window.scale_factor().unwrap_or(1.0);
    let converted: Vec<(i32, i32, i32, i32)> = rects
        .into_iter()
        .map(|[l, t, r, b]| {
            (
                pos.x + (l * scale).round() as i32,
                pos.y + (t * scale).round() as i32,
                pos.x + (r * scale).round() as i32,
                pos.y + (b * scale).round() as i32,
            )
        })
        .collect();
    if let Ok(mut guard) = DOCK_HIT_RECTS.get_or_init(|| Mutex::new(Vec::new())).lock() {
        *guard = converted;
    }
}

#[tauri::command]
pub fn get_config(mgr: State<'_, ConfigManager>) -> AppConfig {
    mgr.get()
}

#[tauri::command]
pub fn get_config_path(mgr: State<'_, ConfigManager>) -> String {
    mgr.path.to_string_lossy().to_string()
}

#[tauri::command]
pub fn open_config_folder(mgr: State<'_, ConfigManager>) -> Result<(), String> {
    if let Some(parent) = mgr.path.parent() {
        #[cfg(windows)]
        {
            Command::new("explorer.exe")
                .arg(parent)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn update_config(
    config: AppConfig,
    app: AppHandle,
    mgr: State<'_, ConfigManager>,
) -> Result<AppConfig, String> {
    let prev = mgr.get();
    let saved = mgr.update(config.clone(), &app)?;

    if prev.behavior.hide_windows_taskbar != saved.behavior.hide_windows_taskbar {
        let _ = set_taskbar_hidden(saved.behavior.hide_windows_taskbar);
    }
    if prev.qol.hide_desktop_icons != saved.qol.hide_desktop_icons {
        let _ = set_desktop_icons_hidden(saved.qol.hide_desktop_icons);
    }
    if prev.qol.caffeine_keep_awake != saved.qol.caffeine_keep_awake {
        set_caffeine_enabled(saved.qol.caffeine_keep_awake);
    }
    if prev.behavior.launch_on_startup != saved.behavior.launch_on_startup {
        let _ = set_launch_on_startup(saved.behavior.launch_on_startup);
    }
    if prev.behavior.spotlight_hotkey != saved.behavior.spotlight_hotkey {
        let _ = bind_spotlight_hotkey(&app, &saved.behavior.spotlight_hotkey);
    }
    if prev.wallpaper.fit_mode != saved.wallpaper.fit_mode
        && !saved.wallpaper.current_path.is_empty()
    {
        let p = saved.wallpaper.current_path.clone();
        let f = saved.wallpaper.fit_mode.clone();
        std::thread::spawn(move || {
            let _ = apply_windows_wallpaper(&p, &f);
        });
    }

    apply_layout_from_config(&app, &saved);
    sync_live_wallpaper_window(&app, &saved);
    Ok(saved)
}

/// Attaches or detaches the live wallpaper window behind Windows desktop icons via WorkerW.
/// MUST be called on the main UI thread.
pub fn sync_live_wallpaper_window(app: &AppHandle, cfg: &AppConfig) {
    if let Some(wp) = app.get_webview_window("wallpaper") {
        let _ = wp.set_ignore_cursor_events(true);
        if cfg.wallpaper.live_enabled {
            let screen = get_primary_screen_metrics();
            if !crate::win32_shell::is_wallpaper_attached() {
                let _ = wp.set_position(PhysicalPosition::new(0, 0));
                let _ = wp.set_size(PhysicalSize::new(screen.width as u32, screen.height as u32));
                let _ = wp.show();
                if let Ok(hwnd) = wp.hwnd() {
                    let _ = attach_wallpaper_to_desktop(hwnd.0 as isize);
                }
                // Re-sync WebView2 bounds after parenting so ultrawide monitors fill edge-to-edge
                let _ = wp.set_size(PhysicalSize::new(screen.width as u32, screen.height as u32));
            }
        } else {
            if let Ok(hwnd) = wp.hwnd() {
                detach_wallpaper_from_desktop(hwnd.0 as isize);
            }
            let _ = wp.hide();
        }
    }
}

#[tauri::command]
pub fn reset_config(app: AppHandle, mgr: State<'_, ConfigManager>) -> Result<AppConfig, String> {
    let def = AppConfig::default();
    update_config(def, app, mgr)
}

pub fn bind_spotlight_hotkey(app: &AppHandle, hotkey: &str) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let app_handle = app.clone();
    gs.on_shortcut(hotkey, move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            toggle_spotlight_internal(&app_handle);
        }
    })
    .map_err(|e| e.to_string())
}

/// MUST only be called from the main UI thread!
pub fn apply_layout_from_config(app: &AppHandle, cfg: &AppConfig) {
    let screen = get_primary_screen_metrics();
    let bar_h = cfg.menu_bar.height.clamp(24, 48) as i32;

    if let Some(menubar) = app.get_webview_window("menubar") {
        if cfg.menu_bar.floating_mode {
            let margin_x = cfg.menu_bar.floating_margin.clamp(0, 80) as i32;
            let margin_y = 6;
            let _ = menubar.set_position(PhysicalPosition::new(margin_x, margin_y));
            let _ = menubar.set_size(PhysicalSize::new(
                (screen.width - margin_x * 2).max(400) as u32,
                bar_h as u32,
            ));
            if let Ok(hwnd) = menubar.hwnd() {
                set_dwm_rounded_corners(hwnd.0 as isize, true);
                let _ = register_appbar(hwnd.0 as isize, AppBarEdge::Top, bar_h + margin_y + 4);
            }
        } else {
            let _ = menubar.set_position(PhysicalPosition::new(0, 0));
            let _ = menubar.set_size(PhysicalSize::new(screen.width as u32, bar_h as u32));
            if let Ok(hwnd) = menubar.hwnd() {
                set_dwm_rounded_corners(hwnd.0 as isize, false);
                let _ = register_appbar(hwnd.0 as isize, AppBarEdge::Top, bar_h);
            }
        }
    }

    if let Some(dock) = app.get_webview_window("dock") {
        let is_vertical = cfg.dock.position == "left" || cfg.dock.position == "right";
        // Give generous transparent headroom above/beside the pill so right-click menus NEVER clip!
        // Empty transparent area outside the pill & open menu is 100% click-through via set_dock_hit_rects.
        let dock_thick = if is_vertical {
            ((cfg.dock.icon_size as f32 * cfg.dock.magnification_scale) as i32 + 240).max(320)
        } else {
            ((cfg.dock.icon_size as f32 * cfg.dock.magnification_scale) as i32 + 340).max(460)
        };
        let reserve_thick =
            (cfg.dock.icon_size as i32 + (cfg.dock.dock_padding as i32 * 2) + 8).max(60);

        if is_vertical {
            let h = (screen.height - bar_h - 32).max(400);
            let x = if cfg.dock.position == "left" {
                0
            } else {
                screen.width - dock_thick
            };
            let _ = dock.set_size(PhysicalSize::new(dock_thick as u32, h as u32));
            let _ = dock.set_position(PhysicalPosition::new(x, bar_h + 16));
        } else {
            let w = (screen.width - 40).min(1600).max(600);
            let x = (screen.width - w) / 2;
            let bottom_offset = if cfg.behavior.hide_windows_taskbar {
                0
            } else {
                48
            };
            let y = screen.height - dock_thick - bottom_offset;
            let _ = dock.set_size(PhysicalSize::new(w as u32, dock_thick as u32));
            let _ = dock.set_position(PhysicalPosition::new(x, y));
        }

        if let Ok(hwnd) = dock.hwnd() {
            let raw = hwnd.0 as isize;
            if cfg.behavior.hide_windows_taskbar
                && cfg.dock.reserve_edge_when_taskbar_hidden
                && !cfg.dock.auto_hide
            {
                let edge = match cfg.dock.position.as_str() {
                    "left" => AppBarEdge::Left,
                    "right" => AppBarEdge::Right,
                    _ => AppBarEdge::Bottom,
                };
                let _ = register_appbar(raw, edge, reserve_thick);
            } else {
                unregister_appbar(raw);
            }
        }
    }

    if let Some(cc) = app.get_webview_window("control-center") {
        let cc_w = 376;
        let x = (screen.width - cc_w - 12).max(0);
        let y = bar_h + if cfg.menu_bar.floating_mode { 14 } else { 8 };
        let _ = cc.set_position(PhysicalPosition::new(x, y));
    }
}

pub fn toggle_spotlight_internal(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("spotlight") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
        } else {
            let screen = get_primary_screen_metrics();
            let w = 680;
            let x = (screen.width - w) / 2;
            let y = (screen.height / 5).max(80);
            let _ = win.set_position(PhysicalPosition::new(x, y));
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

#[tauri::command]
pub fn toggle_spotlight(app: AppHandle) {
    toggle_spotlight_internal(&app);
}

#[tauri::command]
pub fn hide_spotlight(app: AppHandle) {
    if let Some(win) = app.get_webview_window("spotlight") {
        let _ = win.hide();
    }
}

#[tauri::command]
pub fn toggle_control_center(app: AppHandle, mgr: State<'_, ConfigManager>) {
    if let Some(win) = app.get_webview_window("control-center") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
        } else {
            let cfg = mgr.get();
            let screen = get_primary_screen_metrics();
            let x = (screen.width - 376 - 12).max(0);
            let y = cfg.menu_bar.height as i32 + if cfg.menu_bar.floating_mode { 14 } else { 8 };
            let _ = win.set_position(PhysicalPosition::new(x, y));
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

#[tauri::command]
pub fn open_wifi_panel(app: AppHandle, mgr: State<'_, ConfigManager>) {
    use tauri::Emitter;
    if let Some(win) = app.get_webview_window("control-center") {
        let cfg = mgr.get();
        let screen = get_primary_screen_metrics();
        let x = (screen.width - 376 - 12).max(0);
        let y = cfg.menu_bar.height as i32 + if cfg.menu_bar.floating_mode { 14 } else { 8 };
        let _ = win.set_position(PhysicalPosition::new(x, y));
        let _ = win.show();
        let _ = win.set_focus();
        let _ = app.emit("cc-open-wifi", ());
    }
}

#[tauri::command]
pub fn open_music_panel(app: AppHandle, mgr: State<'_, ConfigManager>) {
    use tauri::Emitter;
    if let Some(win) = app.get_webview_window("control-center") {
        let cfg = mgr.get();
        let screen = get_primary_screen_metrics();
        let x = (screen.width - 376 - 12).max(0);
        let y = cfg.menu_bar.height as i32 + if cfg.menu_bar.floating_mode { 14 } else { 8 };
        let _ = win.set_position(PhysicalPosition::new(x, y));
        let _ = win.show();
        let _ = win.set_focus();
        let _ = app.emit("cc-open-music", ());
    }
}

#[tauri::command]
pub fn open_audio_panel(app: AppHandle, mgr: State<'_, ConfigManager>) {
    use tauri::Emitter;
    if let Some(win) = app.get_webview_window("control-center") {
        let cfg = mgr.get();
        let screen = get_primary_screen_metrics();
        let x = (screen.width - 376 - 12).max(0);
        let y = cfg.menu_bar.height as i32 + if cfg.menu_bar.floating_mode { 14 } else { 8 };
        let _ = win.set_position(PhysicalPosition::new(x, y));
        let _ = win.show();
        let _ = win.set_focus();
        let _ = app.emit("cc-open-audio", ());
    }
}

#[tauri::command]
pub fn open_studio_tab(tab: String, app: AppHandle) {
    use tauri::Emitter;
    if let Some(win) = app.get_webview_window("studio") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        let _ = app.emit("studio-open-tab", tab);
    }
}

#[tauri::command]
pub fn hide_control_center(app: AppHandle) {
    if let Some(win) = app.get_webview_window("control-center") {
        let _ = win.hide();
    }
}

#[tauri::command]
pub fn open_studio(app: AppHandle) {
    if let Some(win) = app.get_webview_window("studio") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

#[tauri::command]
pub fn close_studio(app: AppHandle) {
    if let Some(win) = app.get_webview_window("studio") {
        let _ = win.hide();
    }
}

#[tauri::command]
pub fn open_menubar_popup(
    menu: String,
    anchor_x: f64,
    align_right: bool,
    width: u32,
    height: u32,
    app: AppHandle,
    mgr: State<'_, ConfigManager>,
) {
    use tauri::Emitter;
    if let Some(popup) = app.get_webview_window("menubar-menu") {
        let cfg = mgr.get();
        let screen = get_primary_screen_metrics();
        let scale = app
            .get_webview_window("menubar")
            .and_then(|m| m.scale_factor().ok())
            .unwrap_or(1.0);
        let phys_w = ((width as f64) * scale).round() as i32;
        let phys_h = ((height as f64) * scale).round() as i32;
        let margin_x = if cfg.menu_bar.floating_mode {
            cfg.menu_bar.floating_margin.clamp(0, 80) as i32
        } else {
            0
        };
        let raw_x = if align_right {
            screen.width - phys_w - margin_x - 12
        } else {
            margin_x + (anchor_x * scale).round() as i32
        };
        let x = raw_x.clamp(6, (screen.width - phys_w - 6).max(6));
        let bar_h = cfg.menu_bar.height as i32;
        let y = bar_h + if cfg.menu_bar.floating_mode { 12 } else { 6 };

        let _ = popup.set_size(PhysicalSize::new(phys_w.max(180) as u32, phys_h.max(70) as u32));
        let _ = popup.set_position(PhysicalPosition::new(x, y));
        let active_win = get_active_window();
        let _ = app.emit(
            "menubar-popup-open",
            serde_json::json!({
                "menu": menu,
                "activeWin": active_win,
            }),
        );
        let _ = popup.show();
        let _ = popup.set_focus();
    }
}

#[tauri::command]
pub fn hide_menubar_popup(app: AppHandle) {
    use tauri::Emitter;
    if let Some(popup) = app.get_webview_window("menubar-menu") {
        let _ = popup.hide();
    }
    let _ = app.emit("menubar-popup-closed", ());
}

#[tauri::command]
pub fn set_menubar_dropdown_height(app: AppHandle, height: u32, mgr: State<'_, ConfigManager>) {
    let cfg = mgr.get();
    let screen = get_primary_screen_metrics();
    if let Some(menubar) = app.get_webview_window("menubar") {
        let margin_x = cfg.menu_bar.floating_margin.clamp(0, 80) as i32;
        let w = if cfg.menu_bar.floating_mode {
            (screen.width - margin_x * 2).max(400) as u32
        } else {
            screen.width as u32
        };
        let target_h = height.max(cfg.menu_bar.height);
        let _ = menubar.set_size(PhysicalSize::new(w, target_h));
    }
}

#[tauri::command]
pub fn get_active_window_cmd() -> ActiveWindowInfo {
    get_active_window()
}

#[tauri::command]
pub async fn get_running_apps_cmd() -> Vec<RunningApp> {
    tauri::async_runtime::spawn_blocking(list_running_apps)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn extract_icon_cmd(path: String) -> Option<String> {
    if path.starts_with("data:image/") {
        return Some(path);
    }
    tauri::async_runtime::spawn_blocking(move || extract_icon_base64(&path))
        .await
        .ok()
        .flatten()
}

#[tauri::command]
pub fn read_image_as_data_url(path: String) -> Result<String, String> {
    let p = Path::new(&path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_lowercase();
    if ext == "ico" || ext == "exe" || ext == "lnk" {
        return extract_icon_base64(&path).ok_or_else(|| "Failed to extract icon".into());
    }
    let bytes = fs::read(p).map_err(|e| e.to_string())?;
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        _ => "image/png",
    };
    Ok(format!("data:{};base64,{}", mime, STANDARD.encode(bytes)))
}

#[tauri::command]
pub fn focus_window_cmd(hwnd: isize) -> Result<(), String> {
    focus_window(hwnd)
}

#[tauri::command]
pub fn minimize_window_cmd(hwnd: isize) -> Result<(), String> {
    minimize_window(hwnd)
}

#[tauri::command]
pub fn close_app_windows_cmd(hwnds: Vec<isize>) -> Result<(), String> {
    close_windows(&hwnds)
}

#[tauri::command]
pub fn force_quit_app_cmd(hwnds: Vec<isize>) -> Result<(), String> {
    force_quit_windows(&hwnds)
}

#[tauri::command]
pub fn launch_target(target: String) -> Result<(), String> {
    if target.starts_with("ms-settings:")
        || target.starts_with("http://")
        || target.starts_with("https://")
    {
        return open_uri(&target);
    }
    #[cfg(windows)]
    {
        if target.starts_with("shell:") {
            Command::new("explorer.exe")
                .arg(&target)
                .spawn()
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
        let p = Path::new(&target);
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if ext == "exe" {
            Command::new(&target)
                .spawn()
                .map_err(|e| e.to_string())?;
        } else {
            Command::new("cmd")
                .args(["/C", "start", "", &target])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn pin_dropped_path(
    path: String,
    app: AppHandle,
    mgr: State<'_, ConfigManager>,
) -> Result<AppConfig, String> {
    let mut cfg = mgr.get();
    let norm = path.trim().to_string();
    if norm.is_empty() {
        return Ok(cfg);
    }
    if cfg
        .dock
        .pinned_apps
        .iter()
        .any(|a| a.path.eq_ignore_ascii_case(&norm))
    {
        return Ok(cfg);
    }
    let name = Path::new(&norm)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("App")
        .to_string();
    let id = format!(
        "pin-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    );
    cfg.dock.pinned_apps.push(PinnedApp {
        id,
        name,
        path: norm,
        custom_icon: None,
    });
    mgr.update(cfg, &app)
}

#[tauri::command]
pub async fn menu_action_cmd(action: String, app: AppHandle) -> Result<(), String> {
    let bar_h = app
        .try_state::<ConfigManager>()
        .map(|m| m.get().menu_bar.height as i32)
        .unwrap_or(28);
    tauri::async_runtime::spawn_blocking(move || perform_menu_action(&action, bar_h))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_recycle_bin_cmd() -> RecycleBinStatus {
    tauri::async_runtime::spawn_blocking(get_recycle_bin_status)
        .await
        .unwrap_or(RecycleBinStatus {
            item_count: 0,
            size_bytes: 0,
            is_empty: true,
        })
}

#[tauri::command]
pub fn open_recycle_bin_cmd() -> Result<(), String> {
    open_recycle_bin()
}

#[tauri::command]
pub async fn empty_recycle_bin_cmd() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(empty_recycle_bin)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_system_status_cmd() -> SystemStatus {
    tauri::async_runtime::spawn_blocking(get_full_system_status)
        .await
        .unwrap_or(SystemStatus {
            volume: 60,
            muted: false,
            brightness: 80,
            battery_percent: None,
            battery_charging: true,
            wifi_enabled: true,
            bluetooth_enabled: false,
            dark_mode: true,
            dnd_enabled: false,
            cpu_percent: 0.0,
            ram_percent: 0.0,
            net_down_kbps: 0.0,
            net_up_kbps: 0.0,
        })
}

#[tauri::command]
pub async fn set_volume_cmd(percent: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || set_volume(percent))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn toggle_mute_cmd() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(toggle_mute)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_brightness_cmd(percent: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || set_brightness(percent))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn toggle_radio_cmd(kind: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || toggle_radio(&kind))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_wifi_details_cmd() -> WifiDetails {
    tauri::async_runtime::spawn_blocking(get_wifi_details)
        .await
        .unwrap_or(WifiDetails {
            interface_name: "Wi-Fi".to_string(),
            enabled: false,
            connected_ssid: None,
            signal: 0,
            band: String::new(),
            speed_mbps: String::new(),
            networks: Vec::new(),
        })
}

#[tauri::command]
pub async fn connect_wifi_cmd(ssid: String, password: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        connect_wifi_network(&ssid, password.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn disconnect_wifi_cmd() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(disconnect_wifi)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_dark_mode_cmd(dark: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || set_dark_mode(dark))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn toggle_dnd_cmd() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(toggle_dnd)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_media_info_cmd() -> MediaInfo {
    tauri::async_runtime::spawn_blocking(get_media_info)
        .await
        .unwrap_or(MediaInfo {
            active: false,
            title: "Not Playing".to_string(),
            artist: String::new(),
            album: String::new(),
            source_app: String::new(),
            is_playing: false,
            position_secs: 0,
            duration_secs: 0,
            thumbnail_base64: None,
        })
}

#[tauri::command]
pub async fn media_control_cmd(action: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media_control(&action))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn power_action_cmd(action: String) -> Result<(), String> {
    run_power_action(&action)
}

#[tauri::command]
pub async fn search_spotlight_cmd(query: String) -> Vec<SpotlightItem> {
    tauri::async_runtime::spawn_blocking(move || query_spotlight(&query))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn resolve_spotlight_icons_cmd(
    paths: Vec<String>,
) -> std::collections::HashMap<String, String> {
    tauri::async_runtime::spawn_blocking(move || resolve_icons_batch(paths))
        .await
        .unwrap_or_default()
}

// --- Wallpaper Engine Commands ---

#[tauri::command]
pub async fn search_public_wallpapers_cmd(
    query: String,
    category: String,
    ratio: String,
    sort: String,
    page: u32,
    include_live: bool,
) -> WallpaperSearchResponse {
    tauri::async_runtime::spawn_blocking(move || {
        search_public_wallpapers(&query, &category, &ratio, &sort, page, include_live)
    })
    .await
    .unwrap_or(WallpaperSearchResponse {
        items: Vec::new(),
        live_source: "preset".to_string(),
        total_results: 0,
        has_more: false,
        expanded_query: None,
        note: Some("Search failed".to_string()),
    })
}

#[tauri::command]
pub async fn upload_live_video_cmd(
    filename: String,
    data_base64: String,
    app: AppHandle,
) -> Result<SavedLiveVideo, String> {
    let saved = tauri::async_runtime::spawn_blocking(move || {
        save_live_video_bytes(&filename, &data_base64)
    })
    .await
    .map_err(|e| e.to_string())??;

    if let Some(mgr) = app.try_state::<ConfigManager>() {
        let mut cfg = mgr.get();
        cfg.wallpaper.live_enabled = true;
        cfg.wallpaper.live_mode = "video".to_string();
        cfg.wallpaper.live_video_path = saved.path.clone();
        let updated = mgr.update(cfg, &app)?;
        let app_clone = app.clone();
        let _ = app.run_on_main_thread(move || {
            sync_live_wallpaper_window(&app_clone, &updated);
        });
    }
    Ok(saved)
}

#[tauri::command]
pub async fn import_live_video_path_cmd(
    path: String,
    app: AppHandle,
) -> Result<SavedLiveVideo, String> {
    let saved = tauri::async_runtime::spawn_blocking(move || import_live_video_from_path(&path))
        .await
        .map_err(|e| e.to_string())??;

    if let Some(mgr) = app.try_state::<ConfigManager>() {
        let mut cfg = mgr.get();
        cfg.wallpaper.live_enabled = true;
        cfg.wallpaper.live_mode = "video".to_string();
        cfg.wallpaper.live_video_path = saved.path.clone();
        let updated = mgr.update(cfg, &app)?;
        let app_clone = app.clone();
        let _ = app.run_on_main_thread(move || {
            sync_live_wallpaper_window(&app_clone, &updated);
        });
    }
    Ok(saved)
}

#[tauri::command]
pub async fn list_saved_live_videos_cmd() -> Vec<SavedLiveVideo> {
    tauri::async_runtime::spawn_blocking(list_saved_live_videos)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub fn delete_saved_live_video_cmd(path: String) -> Result<(), String> {
    delete_saved_live_video(&path)
}

#[tauri::command]
pub async fn download_and_apply_wallpaper_cmd(
    url: String,
    id: String,
    app: AppHandle,
) -> Result<SavedWallpaper, String> {
    let fit = app
        .try_state::<ConfigManager>()
        .map(|m| m.get().wallpaper.fit_mode)
        .unwrap_or_else(|| "fill".to_string());

    let saved = tauri::async_runtime::spawn_blocking(move || {
        download_and_apply_wallpaper(&url, &id, &fit)
    })
    .await
    .map_err(|e| e.to_string())??;

    if let Some(mgr) = app.try_state::<ConfigManager>() {
        let mut cfg = mgr.get();
        cfg.wallpaper.current_path = saved.path.clone();
        if cfg.wallpaper.live_enabled {
            cfg.wallpaper.live_enabled = false;
            let updated = mgr.update(cfg, &app)?;
            let app_clone = app.clone();
            let _ = app.run_on_main_thread(move || {
                sync_live_wallpaper_window(&app_clone, &updated);
            });
        } else {
            let _ = mgr.update(cfg, &app);
        }
    }

    Ok(saved)
}

#[tauri::command]
pub async fn upload_custom_wallpaper_cmd(
    filename: String,
    data_base64: String,
    app: AppHandle,
) -> Result<SavedWallpaper, String> {
    let fit = app
        .try_state::<ConfigManager>()
        .map(|m| m.get().wallpaper.fit_mode)
        .unwrap_or_else(|| "fill".to_string());

    let saved = tauri::async_runtime::spawn_blocking(move || {
        save_custom_wallpaper_bytes(&filename, &data_base64, &fit)
    })
    .await
    .map_err(|e| e.to_string())??;

    if let Some(mgr) = app.try_state::<ConfigManager>() {
        let mut cfg = mgr.get();
        cfg.wallpaper.current_path = saved.path.clone();
        if cfg.wallpaper.live_enabled {
            cfg.wallpaper.live_enabled = false;
            let updated = mgr.update(cfg, &app)?;
            let app_clone = app.clone();
            let _ = app.run_on_main_thread(move || {
                sync_live_wallpaper_window(&app_clone, &updated);
            });
        } else {
            let _ = mgr.update(cfg, &app);
        }
    }
    Ok(saved)
}

#[tauri::command]
pub async fn apply_local_wallpaper_cmd(path: String, app: AppHandle) -> Result<(), String> {
    let fit = app
        .try_state::<ConfigManager>()
        .map(|m| m.get().wallpaper.fit_mode)
        .unwrap_or_else(|| "fill".to_string());
    let path_clone = path.clone();

    tauri::async_runtime::spawn_blocking(move || apply_windows_wallpaper(&path_clone, &fit))
        .await
        .map_err(|e| e.to_string())??;

    if let Some(mgr) = app.try_state::<ConfigManager>() {
        let mut cfg = mgr.get();
        cfg.wallpaper.current_path = path;
        if cfg.wallpaper.live_enabled {
            cfg.wallpaper.live_enabled = false;
            let updated = mgr.update(cfg, &app)?;
            let app_clone = app.clone();
            let _ = app.run_on_main_thread(move || {
                sync_live_wallpaper_window(&app_clone, &updated);
            });
        } else {
            let _ = mgr.update(cfg, &app);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn list_saved_wallpapers_cmd() -> Vec<SavedWallpaper> {
    tauri::async_runtime::spawn_blocking(list_saved_wallpapers)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub fn delete_saved_wallpaper_cmd(path: String) -> Result<(), String> {
    delete_saved_wallpaper(&path)
}

#[tauri::command]
pub fn get_current_wallpaper_cmd() -> Option<String> {
    get_current_windows_wallpaper()
}

#[tauri::command]
pub async fn list_installed_apps_cmd(query: String) -> Vec<SpotlightItem> {
    tauri::async_runtime::spawn_blocking(move || list_installed_apps(&query))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub fn pin_app_to_dock_cmd(
    name: String,
    path: String,
    app: AppHandle,
    mgr: State<'_, ConfigManager>,
) -> Result<AppConfig, String> {
    let mut cfg = mgr.get();
    let norm = path.trim().to_string();
    if norm.is_empty() {
        return Ok(cfg);
    }
    if cfg
        .dock
        .pinned_apps
        .iter()
        .any(|a| a.path.eq_ignore_ascii_case(&norm))
    {
        return Ok(cfg);
    }
    let id = format!(
        "pin-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    );
    cfg.dock.pinned_apps.push(PinnedApp {
        id,
        name: if name.trim().is_empty() {
            Path::new(&norm)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("App")
                .to_string()
        } else {
            name.trim().to_string()
        },
        path: norm,
        custom_icon: None,
    });
    mgr.update(cfg, &app)
}

#[tauri::command]
pub fn toggle_always_on_top_cmd() -> Result<bool, String> {
    toggle_active_window_always_on_top()
}

#[tauri::command]
pub fn set_active_window_opacity_cmd(percent: u8) -> Result<(), String> {
    set_active_window_opacity(percent)
}

#[tauri::command]
pub fn toggle_show_desktop_cmd() {
    toggle_show_desktop();
}

#[tauri::command]
pub fn get_clipboard_history_cmd() -> Vec<String> {
    get_clipboard_history()
}

#[tauri::command]
pub fn clear_clipboard_history_cmd() {
    clear_clipboard_history();
}

#[tauri::command]
pub fn load_quick_notes_cmd() -> String {
    load_quick_notes()
}

#[tauri::command]
pub fn save_quick_notes_cmd(content: String) -> Result<(), String> {
    save_quick_notes(&content)
}

#[tauri::command]
pub fn quick_clean_memory_cmd() -> Result<String, String> {
    quick_clean_memory()
}

#[tauri::command]
pub async fn list_audio_output_devices_cmd() -> Vec<AudioOutputDevice> {
    tauri::async_runtime::spawn_blocking(list_audio_output_devices)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn set_default_audio_device_cmd(device_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || set_default_audio_device(&device_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn search_public_live_wallpapers_cmd(query: String) -> LiveWallpaperSearchResponse {
    tauri::async_runtime::spawn_blocking(move || search_public_live_wallpapers(&query))
        .await
        .unwrap_or_else(|_| LiveWallpaperSearchResponse {
            items: vec![],
            total_found: 0,
            expanded_query: None,
            note: Some("Search task interrupted.".into()),
        })
}

#[tauri::command]
pub async fn download_and_apply_live_wallpaper_cmd(
    id: String,
    title: String,
    download_url: String,
    preview_url: String,
    app: AppHandle,
    mgr: State<'_, ConfigManager>,
) -> Result<SavedLiveVideo, String> {
    let saved = tauri::async_runtime::spawn_blocking(move || {
        download_live_wallpaper(&id, &title, &download_url, &preview_url)
    })
    .await
    .map_err(|e| e.to_string())??;

    let mut cfg = mgr.get();
    cfg.wallpaper.live_enabled = true;
    cfg.wallpaper.live_mode = "video".to_string();
    cfg.wallpaper.live_video_path = saved.path.clone();
    let updated = mgr.update(cfg, &app)?;
    let app_c = app.clone();
    let _ = app.run_on_main_thread(move || {
        sync_live_wallpaper_window(&app_c, &updated);
    });
    Ok(saved)
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    restore_shell_state();
    app.exit(0);
}
