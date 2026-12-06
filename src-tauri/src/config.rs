use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};

fn default_saturation() -> u32 { 165 }
fn default_border_width() -> u32 { 1 }
fn default_corner_radius() -> u32 { 22 }
fn default_shadow_intensity() -> f32 { 0.48 }
fn default_font_family() -> String { "system".to_string() }
fn default_text_brightness() -> f32 { 0.95 }
fn default_animation_speed() -> String { "smooth".to_string() }
fn default_true() -> bool { true }
fn default_icon_gap() -> u32 { 8 }
fn default_dock_padding() -> u32 { 10 }
fn default_dock_margin() -> u32 { 10 }
fn default_icon_radius() -> u32 { 13 }
fn default_indicator_style() -> String { "dot".to_string() }
fn default_logo_style() -> String { "blackhole".to_string() }
fn default_floating_margin() -> u32 { 12 }
fn default_fit_mode() -> String { "fill".to_string() }
fn default_slideshow_mins() -> u32 { 30 }
fn default_world_tz() -> String { "UTC".to_string() }
fn default_pomodoro_mins() -> u32 { 25 }
fn default_live_mode() -> String { "shader".to_string() }
fn default_live_shader() -> String { "blackhole".to_string() }
fn default_one_f32() -> f32 { 1.0 }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlassConfig {
    pub tint_color: String,
    pub background_opacity: f32,
    pub blur_intensity: u32,
    pub border_glow_opacity: f32,
    pub accent_color: String,
    #[serde(default = "default_saturation")]
    pub saturation: u32,
    #[serde(default = "default_border_width")]
    pub border_width: u32,
    #[serde(default = "default_corner_radius")]
    pub corner_radius: u32,
    #[serde(default = "default_shadow_intensity")]
    pub shadow_intensity: f32,
    #[serde(default)]
    pub noise_texture: bool,
    #[serde(default)]
    pub accent_glow: bool,
    #[serde(default = "default_font_family")]
    pub font_family: String,
    #[serde(default = "default_text_brightness")]
    pub text_brightness: f32,
    #[serde(default = "default_animation_speed")]
    pub animation_speed: String, // "snappy" | "smooth" | "bouncy" | "instant"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinnedApp {
    pub id: String,
    pub name: String,
    pub path: String,
    pub custom_icon: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockConfig {
    pub icon_size: u32,
    pub magnification_scale: f32,
    pub hover_spread_radius: u32,
    pub position: String, // "bottom" | "left" | "right"
    pub auto_hide: bool,
    pub reserve_edge_when_taskbar_hidden: bool,
    pub pinned_apps: Vec<PinnedApp>,
    #[serde(default = "default_icon_gap")]
    pub icon_gap: u32,
    #[serde(default = "default_dock_padding")]
    pub dock_padding: u32,
    #[serde(default = "default_dock_margin")]
    pub edge_margin: u32,
    #[serde(default = "default_icon_radius")]
    pub icon_radius: u32,
    #[serde(default = "default_true")]
    pub show_tooltips: bool,
    #[serde(default = "default_true")]
    pub show_running_unpinned: bool,
    #[serde(default = "default_true")]
    pub show_recycle_bin: bool,
    #[serde(default = "default_true")]
    pub show_indicators: bool,
    #[serde(default = "default_indicator_style")]
    pub indicator_style: String, // "dot" | "pill" | "bar"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuBarConfig {
    pub height: u32,
    pub floating_mode: bool,
    pub clock_24h: bool,
    pub clock_show_seconds: bool,
    pub clock_show_date: bool,
    pub show_wifi: bool,
    pub show_battery: bool,
    pub show_volume: bool,
    pub show_spotlight: bool,
    pub show_cpu_ram: bool,
    #[serde(default = "default_logo_style")]
    pub logo_style: String, // "blackhole" | "ring" | "diamond" | "command" | "terminal" | "none"
    #[serde(default = "default_true")]
    pub show_active_app: bool,
    #[serde(default = "default_true")]
    pub show_app_menus: bool,
    #[serde(default)]
    pub show_media_pill: bool,
    #[serde(default = "default_floating_margin")]
    pub floating_margin: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BehaviorConfig {
    pub hide_windows_taskbar: bool,
    pub spotlight_hotkey: String,
    pub launch_on_startup: bool,
    #[serde(default = "default_true")]
    pub auto_hide_in_fullscreen: bool,
    #[serde(default = "default_true")]
    pub click_focused_to_minimize: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperConfig {
    #[serde(default)]
    pub current_path: String,
    #[serde(default = "default_fit_mode")]
    pub fit_mode: String, // "fill" | "fit" | "stretch" | "center" | "span"
    #[serde(default)]
    pub slideshow_enabled: bool,
    #[serde(default = "default_slideshow_mins")]
    pub slideshow_interval_minutes: u32,
    #[serde(default)]
    pub favorites: Vec<String>,
    // Live Wallpaper Engine
    #[serde(default)]
    pub live_enabled: bool,
    #[serde(default = "default_live_mode")]
    pub live_mode: String, // "shader" | "video"
    #[serde(default = "default_live_shader")]
    pub live_shader: String, // "blackhole" | "cursed_energy" | "matrix" | "starfield" | "aurora" | "synthwave" | "plasma" | "sakura"
    #[serde(default)]
    pub live_video_path: String,
    #[serde(default = "default_one_f32")]
    pub live_speed: f32,
    #[serde(default = "default_true")]
    pub live_muted: bool,
    #[serde(default)]
    pub live_volume: f32,
    #[serde(default = "default_one_f32")]
    pub live_brightness: f32,
    #[serde(default = "default_true")]
    pub auto_pause_live_in_fullscreen: bool,
}

impl Default for WallpaperConfig {
    fn default() -> Self {
        Self {
            current_path: String::new(),
            fit_mode: "fill".to_string(),
            slideshow_enabled: false,
            slideshow_interval_minutes: 30,
            favorites: Vec::new(),
            live_enabled: false,
            live_mode: "shader".to_string(),
            live_shader: "blackhole".to_string(),
            live_video_path: String::new(),
            live_speed: 1.0,
            live_muted: true,
            live_volume: 0.0,
            live_brightness: 1.0,
            auto_pause_live_in_fullscreen: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QolConfig {
    // Window & Desktop Productivity (6)
    #[serde(default)]
    pub show_window_opacity_control: bool,
    #[serde(default = "default_true")]
    pub show_always_on_top_pin: bool,
    #[serde(default = "default_true")]
    pub show_screenshot_pill: bool,
    #[serde(default)]
    pub caffeine_keep_awake: bool,
    #[serde(default)]
    pub show_desktop_peek_button: bool,
    #[serde(default = "default_true")]
    pub show_quick_notes_pill: bool,
    // Audio, Media & Hardware (5)
    #[serde(default = "default_true")]
    pub scroll_menubar_volume: bool,
    #[serde(default)]
    pub double_click_menubar_mute: bool,
    #[serde(default)]
    pub show_network_speed_pill: bool,
    #[serde(default = "default_true")]
    pub battery_low_alert: bool,
    #[serde(default)]
    pub show_menubar_media_controls: bool,
    // Clock, Time & Focus (5)
    #[serde(default)]
    pub show_pomodoro_pill: bool,
    #[serde(default = "default_pomodoro_mins")]
    pub pomodoro_minutes: u32,
    #[serde(default)]
    pub show_world_clock: bool,
    #[serde(default = "default_world_tz")]
    pub world_clock_tz: String,
    #[serde(default)]
    pub show_stopwatch_pill: bool,
    #[serde(default)]
    pub hourly_clock_pulse: bool,
    #[serde(default)]
    pub night_warmth_tint: bool,
    // Clipboard, Search & Quick Tools (6)
    #[serde(default)]
    pub show_color_picker_pill: bool,
    #[serde(default = "default_true")]
    pub show_clipboard_history_pill: bool,
    #[serde(default)]
    pub show_emoji_picker_pill: bool,
    #[serde(default)]
    pub show_ram_cleaner_pill: bool,
    #[serde(default)]
    pub hide_desktop_icons: bool,
    #[serde(default)]
    pub zen_stealth_mode: bool,
    #[serde(default = "default_true")]
    pub show_dock_pin_plus_button: bool,
}

impl Default for QolConfig {
    fn default() -> Self {
        Self {
            show_window_opacity_control: false,
            show_always_on_top_pin: true,
            show_screenshot_pill: true,
            caffeine_keep_awake: false,
            show_desktop_peek_button: false,
            show_quick_notes_pill: true,
            scroll_menubar_volume: true,
            double_click_menubar_mute: false,
            show_network_speed_pill: false,
            battery_low_alert: true,
            show_menubar_media_controls: false,
            show_pomodoro_pill: false,
            pomodoro_minutes: 25,
            show_world_clock: false,
            world_clock_tz: "UTC".to_string(),
            show_stopwatch_pill: false,
            hourly_clock_pulse: false,
            night_warmth_tint: false,
            show_color_picker_pill: false,
            show_clipboard_history_pill: true,
            show_emoji_picker_pill: false,
            show_ram_cleaner_pill: false,
            hide_desktop_icons: false,
            zen_stealth_mode: false,
            show_dock_pin_plus_button: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub glass: GlassConfig,
    pub dock: DockConfig,
    pub menu_bar: MenuBarConfig,
    pub behavior: BehaviorConfig,
    #[serde(default)]
    pub wallpaper: WallpaperConfig,
    #[serde(default)]
    pub qol: QolConfig,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            glass: GlassConfig {
                tint_color: "#16161a".to_string(),
                background_opacity: 0.65,
                blur_intensity: 24,
                border_glow_opacity: 0.14,
                accent_color: "#60a5fa".to_string(),
                saturation: 165,
                border_width: 1,
                corner_radius: 22,
                shadow_intensity: 0.48,
                noise_texture: false,
                accent_glow: false,
                font_family: "system".to_string(),
                text_brightness: 0.95,
                animation_speed: "smooth".to_string(),
            },
            dock: DockConfig {
                icon_size: 48,
                magnification_scale: 1.65,
                hover_spread_radius: 140,
                position: "bottom".to_string(),
                auto_hide: false,
                reserve_edge_when_taskbar_hidden: false,
                pinned_apps: detect_default_pinned_apps(),
                icon_gap: 8,
                dock_padding: 10,
                edge_margin: 10,
                icon_radius: 13,
                show_tooltips: true,
                show_running_unpinned: true,
                show_recycle_bin: true,
                show_indicators: true,
                indicator_style: "dot".to_string(),
            },
            menu_bar: MenuBarConfig {
                height: 28,
                floating_mode: false,
                clock_24h: false,
                clock_show_seconds: false,
                clock_show_date: true,
                show_wifi: true,
                show_battery: true,
                show_volume: true,
                show_spotlight: true,
                show_cpu_ram: false,
                logo_style: "blackhole".to_string(),
                show_active_app: true,
                show_app_menus: true,
                show_media_pill: false,
                floating_margin: 12,
            },
            behavior: BehaviorConfig {
                hide_windows_taskbar: false,
                spotlight_hotkey: "Alt+Space".to_string(),
                launch_on_startup: false,
                auto_hide_in_fullscreen: true,
                click_focused_to_minimize: true,
            },
            wallpaper: WallpaperConfig::default(),
            qol: QolConfig::default(),
        }
    }
}

fn detect_default_pinned_apps() -> Vec<PinnedApp> {
    let mut pinned = Vec::new();
    let local_app_data = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let candidates: Vec<(&str, &str, String)> = vec![
        ("finder", "Finder", r"C:\Windows\explorer.exe".to_string()),
        (
            "edge",
            "Microsoft Edge",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe".to_string(),
        ),
        (
            "chrome",
            "Google Chrome",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe".to_string(),
        ),
        (
            "terminal",
            "Terminal",
            format!(r"{}\Microsoft\WindowsApps\wt.exe", local_app_data),
        ),
        (
            "vscode",
            "VS Code",
            format!(r"{}\Programs\Microsoft VS Code\Code.exe", local_app_data),
        ),
        (
            "notepad",
            "Notepad",
            r"C:\Windows\System32\notepad.exe".to_string(),
        ),
        ("settings", "Settings", "ms-settings:".to_string()),
    ];

    for (id, name, path) in candidates {
        if path.starts_with("ms-settings:") || Path::new(&path).exists() {
            pinned.push(PinnedApp {
                id: id.to_string(),
                name: name.to_string(),
                path,
                custom_icon: None,
            });
        }
    }
    pinned
}

pub struct ConfigManager {
    pub path: PathBuf,
    pub state: Arc<Mutex<AppConfig>>,
    _watcher: Option<RecommendedWatcher>,
}

impl ConfigManager {
    pub fn init(app: &AppHandle) -> Self {
        let dir = app.path().app_config_dir().unwrap_or_else(|_| {
            dirs::config_dir()
                .unwrap_or_else(|| PathBuf::from("."))
                .join("GlassTop")
        });
        let _ = fs::create_dir_all(&dir);
        let path = dir.join("config.json");

        let config = if path.exists() {
            fs::read_to_string(&path)
                .ok()
                .and_then(|s| serde_json::from_str::<AppConfig>(&s).ok())
                .unwrap_or_default()
        } else {
            let def = AppConfig::default();
            if let Ok(json) = serde_json::to_string_pretty(&def) {
                let _ = fs::write(&path, json);
            }
            def
        };

        let state = Arc::new(Mutex::new(config));

        let state_clone = Arc::clone(&state);
        let path_clone = path.clone();
        let app_handle = app.clone();

        let watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
            if let Ok(event) = res {
                if event.kind.is_modify() || event.kind.is_create() {
                    if let Ok(contents) = fs::read_to_string(&path_clone) {
                        if let Ok(parsed) = serde_json::from_str::<AppConfig>(&contents) {
                            if let Ok(mut guard) = state_clone.lock() {
                                *guard = parsed.clone();
                            }
                            let _ = app_handle.emit("config-updated", &parsed);
                        }
                    }
                }
            }
        })
        .ok()
        .and_then(|mut w| {
            w.watch(&dir, RecursiveMode::NonRecursive).ok()?;
            Some(w)
        });

        Self {
            path,
            state,
            _watcher: watcher,
        }
    }

    pub fn get(&self) -> AppConfig {
        self.state.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn update(&self, next: AppConfig, app: &AppHandle) -> Result<AppConfig, String> {
        if let Ok(mut guard) = self.state.lock() {
            *guard = next.clone();
        }
        let json = serde_json::to_string_pretty(&next).map_err(|e| e.to_string())?;
        fs::write(&self.path, json).map_err(|e| e.to_string())?;
        let _ = app.emit("config-updated", &next);
        Ok(next)
    }
}
