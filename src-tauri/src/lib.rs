mod commands;
mod config;
mod search;
mod wallpaper;
mod win32_shell;
mod win32_system;
mod win32_windows;

use std::time::{Duration, Instant};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    window::{Color, Effect, EffectsBuilder},
    Emitter, Manager, PhysicalSize, RunEvent, WindowEvent,
};

use commands::{
    apply_layout_from_config, bind_spotlight_hotkey, get_dock_hit_rects,
    sync_live_wallpaper_window, toggle_spotlight_internal,
};
use config::ConfigManager;
use wallpaper::{apply_windows_wallpaper, list_saved_wallpapers};
use win32_shell::{
    configure_overlay_exstyle, enforce_taskbar_hidden_tick, get_cursor_pos,
    get_primary_screen_metrics, is_fullscreen_app_active, restore_shell_state,
    set_caffeine_enabled, set_desktop_icons_hidden, set_dwm_rounded_corners, set_taskbar_hidden,
};
use win32_system::{get_media_info, get_system_status, poll_clipboard_history};
use win32_windows::{get_active_window, list_running_apps};

fn apply_native_acrylic(win: &tauri::WebviewWindow, rounded: bool) {
    #[cfg(windows)]
    {
        let effects = EffectsBuilder::new()
            .effect(Effect::Acrylic)
            .color(Color(22, 22, 26, 165))
            .build();
        let _ = win.set_effects(effects);
        if let Ok(hwnd) = win.hwnd() {
            set_dwm_rounded_corners(hwnd.0 as isize, rounded);
        }
    }
    #[cfg(not(windows))]
    let _ = (win, rounded);
}

pub fn run_watchdog(parent_pid: u32) {
    win32_shell::run_watchdog_process(parent_pid);
}

pub fn run() {
    // Ensure no older/zombie GlassTop main instance is holding the WebView2 data lock
    // (skip any --watchdog child process so it exits naturally after restoring shell state)
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let own_pid = std::process::id();
        let ps = format!(
            "Get-CimInstance Win32_Process -Filter \"Name='glasstop.exe'\" -ErrorAction SilentlyContinue | Where-Object {{ $_.ProcessId -ne {} -and ($_.CommandLine -notmatch '--watchdog') }} | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }}",
            own_pid
        );
        let _ = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps])
            .creation_flags(0x08000000)
            .output();
    }

    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        restore_shell_state();
        prev_hook(info);
    }));

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            commands::set_dock_hit_rects,
            commands::get_config,
            commands::get_config_path,
            commands::open_config_folder,
            commands::update_config,
            commands::reset_config,
            commands::toggle_spotlight,
            commands::hide_spotlight,
            commands::toggle_control_center,
            commands::open_wifi_panel,
            commands::open_music_panel,
            commands::open_audio_panel,
            commands::hide_control_center,
            commands::open_studio,
            commands::open_studio_tab,
            commands::close_studio,
            commands::open_menubar_popup,
            commands::hide_menubar_popup,
            commands::set_menubar_dropdown_height,
            commands::get_active_window_cmd,
            commands::get_running_apps_cmd,
            commands::extract_icon_cmd,
            commands::read_image_as_data_url,
            commands::focus_window_cmd,
            commands::minimize_window_cmd,
            commands::close_app_windows_cmd,
            commands::force_quit_app_cmd,
            commands::launch_target,
            commands::pin_dropped_path,
            commands::menu_action_cmd,
            commands::get_recycle_bin_cmd,
            commands::open_recycle_bin_cmd,
            commands::empty_recycle_bin_cmd,
            commands::get_system_status_cmd,
            commands::set_volume_cmd,
            commands::toggle_mute_cmd,
            commands::list_audio_output_devices_cmd,
            commands::set_default_audio_device_cmd,
            commands::set_brightness_cmd,
            commands::toggle_radio_cmd,
            commands::get_wifi_details_cmd,
            commands::connect_wifi_cmd,
            commands::disconnect_wifi_cmd,
            commands::set_dark_mode_cmd,
            commands::toggle_dnd_cmd,
            commands::get_media_info_cmd,
            commands::media_control_cmd,
            commands::power_action_cmd,
            commands::search_spotlight_cmd,
            commands::resolve_spotlight_icons_cmd,
            commands::list_installed_apps_cmd,
            commands::pin_app_to_dock_cmd,
            commands::toggle_always_on_top_cmd,
            commands::set_active_window_opacity_cmd,
            commands::toggle_show_desktop_cmd,
            commands::get_clipboard_history_cmd,
            commands::clear_clipboard_history_cmd,
            commands::load_quick_notes_cmd,
            commands::save_quick_notes_cmd,
            commands::quick_clean_memory_cmd,
            commands::search_public_wallpapers_cmd,
            commands::search_public_live_wallpapers_cmd,
            commands::download_and_apply_live_wallpaper_cmd,
            commands::download_and_apply_wallpaper_cmd,
            commands::upload_custom_wallpaper_cmd,
            commands::upload_live_video_cmd,
            commands::import_live_video_path_cmd,
            commands::list_saved_live_videos_cmd,
            commands::delete_saved_live_video_cmd,
            commands::apply_local_wallpaper_cmd,
            commands::list_saved_wallpapers_cmd,
            commands::delete_saved_wallpaper_cmd,
            commands::get_current_wallpaper_cmd,
            commands::quit_app,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let cfg_mgr = ConfigManager::init(&handle);
            let cfg = cfg_mgr.get();
            app.manage(cfg_mgr);

            if let Some(menubar) = app.get_webview_window("menubar") {
                apply_native_acrylic(&menubar, cfg.menu_bar.floating_mode);
                if let Ok(hwnd) = menubar.hwnd() {
                    configure_overlay_exstyle(hwnd.0 as isize, false);
                }
                menubar.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                    }
                });
            }
            if let Some(popup) = app.get_webview_window("menubar-menu") {
                apply_native_acrylic(&popup, true);
                if let Ok(hwnd) = popup.hwnd() {
                    configure_overlay_exstyle(hwnd.0 as isize, false);
                }
                let p_handle = handle.clone();
                let p_win = popup.clone();
                popup.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = p_win.hide();
                        let _ = p_handle.emit("menubar-popup-closed", ());
                    }
                    WindowEvent::Focused(false) => {
                        let _ = p_win.hide();
                        let _ = p_handle.emit("menubar-popup-closed", ());
                    }
                    _ => {}
                });
            }
            if let Some(dock) = app.get_webview_window("dock") {
                if let Ok(hwnd) = dock.hwnd() {
                    configure_overlay_exstyle(hwnd.0 as isize, false);
                }
                // Start click-through outside the pill until cursor enters pill hit-rect
                let _ = dock.set_ignore_cursor_events(true);
                dock.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                    }
                });
            }
            if let Some(spotlight) = app.get_webview_window("spotlight") {
                apply_native_acrylic(&spotlight, true);
                if let Ok(hwnd) = spotlight.hwnd() {
                    configure_overlay_exstyle(hwnd.0 as isize, false);
                }
                let s_clone = spotlight.clone();
                spotlight.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = s_clone.hide();
                    }
                    WindowEvent::Focused(false) => {
                        let _ = s_clone.hide();
                    }
                    _ => {}
                });
            }
            if let Some(cc) = app.get_webview_window("control-center") {
                apply_native_acrylic(&cc, true);
                if let Ok(hwnd) = cc.hwnd() {
                    configure_overlay_exstyle(hwnd.0 as isize, false);
                }
                let cc_clone = cc.clone();
                cc.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = cc_clone.hide();
                    }
                    WindowEvent::Focused(false) => {
                        let _ = cc_clone.hide();
                    }
                    _ => {}
                });
            }
            if let Some(studio) = app.get_webview_window("studio") {
                apply_native_acrylic(&studio, true);
                let st_clone = studio.clone();
                studio.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = st_clone.hide();
                    }
                });
            }

            if let Some(wp) = app.get_webview_window("wallpaper") {
                let _ = wp.set_ignore_cursor_events(true);
                wp.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                    }
                });
            }

            apply_layout_from_config(&handle, &cfg);
            sync_live_wallpaper_window(&handle, &cfg);
            if cfg.behavior.hide_windows_taskbar {
                let _ = set_taskbar_hidden(true);
            }
            if cfg.qol.hide_desktop_icons {
                let _ = set_desktop_icons_hidden(true);
            }
            if cfg.qol.caffeine_keep_awake {
                set_caffeine_enabled(true);
            }
            if cfg.behavior.launch_on_startup {
                let _ = win32_shell::set_launch_on_startup(true);
            }

            let _ = bind_spotlight_hotkey(&handle, &cfg.behavior.spotlight_hotkey);

            // Windows System Tray safety net
            let studio_item =
                MenuItem::with_id(app, "tray_studio", "Customization Studio", true, None::<&str>)?;
            let spotlight_item =
                MenuItem::with_id(app, "tray_spotlight", "Open Spotlight", true, None::<&str>)?;
            let restore_tb_item = MenuItem::with_id(
                app,
                "tray_restore_taskbar",
                "Restore Windows Taskbar",
                true,
                None::<&str>,
            )?;
            let quit_item =
                MenuItem::with_id(app, "tray_quit", "Quit GlassTop", true, None::<&str>)?;
            let tray_menu = Menu::with_items(
                app,
                &[&studio_item, &spotlight_item, &restore_tb_item, &quit_item],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("GlassTop Desktop Overlay")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "tray_studio" => {
                        if let Some(w) = app.get_webview_window("studio") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "tray_spotlight" => {
                        toggle_spotlight_internal(app);
                    }
                    "tray_restore_taskbar" => {
                        let _ = set_taskbar_hidden(false);
                    }
                    "tray_quit" => {
                        restore_shell_state();
                        app.exit(0);
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app);

            // Build Spotlight index in background
            std::thread::spawn(|| {
                search::rebuild_spotlight_index();
            });

            // Ultra-lightweight cursor hit-test thread (45ms) for TRUE per-region Dock click-through
            let hit_handle = handle.clone();
            std::thread::spawn(move || {
                let mut currently_ignoring = true;
                loop {
                    if let Some((cx, cy)) = get_cursor_pos() {
                        let rects = get_dock_hit_rects();
                        let pad = 16;
                        let mut over_interactive = rects.iter().any(|&(l, t, r, b)| {
                            cx >= l - pad && cx <= r + pad && cy >= t - pad && cy <= b + pad
                        });

                        // Also wake dock when cursor touches screen edge if auto_hide is enabled
                        if !over_interactive {
                            if let Some(mgr) = hit_handle.try_state::<ConfigManager>() {
                                let c = mgr.get();
                                if c.dock.auto_hide {
                                    let screen = get_primary_screen_metrics();
                                    over_interactive = match c.dock.position.as_str() {
                                        "left" => cx <= 10,
                                        "right" => cx >= screen.width - 10,
                                        _ => cy >= screen.height - 10,
                                    };
                                }
                            }
                        }

                        let should_ignore = !over_interactive;
                        if should_ignore != currently_ignoring {
                            currently_ignoring = should_ignore;
                            let h = hit_handle.clone();
                            let _ = hit_handle.run_on_main_thread(move || {
                                if let Some(dock) = h.get_webview_window("dock") {
                                    let _ = dock.set_ignore_cursor_events(should_ignore);
                                }
                            });
                        }
                    }
                    std::thread::sleep(Duration::from_millis(45));
                }
            });

            // Background watcher: active window, taskbar hover suppression, fullscreen game auto-hide, status, slideshow
            let bg_handle = handle.clone();
            std::thread::spawn(move || {
                let mut last_hwnd: isize = -1;
                let mut overlays_hidden_for_fullscreen = false;
                let mut fs_streak: u8 = 0;
                let mut non_fs_streak: u8 = 0;
                let mut tick: u64 = 0;
                let mut last_slideshow = Instant::now();
                let mut slideshow_idx: usize = 0;

                loop {
                    // 1. Gently keep native taskbar hidden if Explorer peeks it on hover
                    enforce_taskbar_hidden_tick();

                    // 2. Fullscreen game / video auto-hide — strictly dispatched on main thread!
                    let cfg_opt = bg_handle.try_state::<ConfigManager>().map(|m| m.get());
                    if let Some(ref current_cfg) = cfg_opt {
                        let fs_now =
                            current_cfg.behavior.auto_hide_in_fullscreen && is_fullscreen_app_active();
                        if fs_now {
                            fs_streak = fs_streak.saturating_add(1);
                            non_fs_streak = 0;
                        } else {
                            non_fs_streak = non_fs_streak.saturating_add(1);
                            fs_streak = 0;
                        }

                        if fs_streak >= 2 && !overlays_hidden_for_fullscreen {
                            overlays_hidden_for_fullscreen = true;
                            if current_cfg.wallpaper.auto_pause_live_in_fullscreen {
                                let _ = bg_handle.emit("wallpaper-paused", true);
                            }
                            let h = bg_handle.clone();
                            let _ = bg_handle.run_on_main_thread(move || {
                                if let Some(mb) = h.get_webview_window("menubar") {
                                    let _ = mb.hide();
                                }
                                if let Some(dk) = h.get_webview_window("dock") {
                                    let _ = dk.hide();
                                }
                                if let Some(cc) = h.get_webview_window("control-center") {
                                    let _ = cc.hide();
                                }
                                if let Some(pop) = h.get_webview_window("menubar-menu") {
                                    let _ = pop.hide();
                                }
                            });
                        } else if non_fs_streak >= 2 && overlays_hidden_for_fullscreen {
                            overlays_hidden_for_fullscreen = false;
                            let _ = bg_handle.emit("wallpaper-paused", false);
                            let h = bg_handle.clone();
                            let _ = bg_handle.run_on_main_thread(move || {
                                if let Some(mb) = h.get_webview_window("menubar") {
                                    let _ = mb.show();
                                }
                                if let Some(dk) = h.get_webview_window("dock") {
                                    let _ = dk.show();
                                }
                            });
                        }

                        // 3. Wallpaper slideshow rotation
                        if current_cfg.wallpaper.slideshow_enabled {
                            let interval_secs =
                                (current_cfg.wallpaper.slideshow_interval_minutes.max(1) as u64) * 60;
                            if last_slideshow.elapsed().as_secs() >= interval_secs {
                                last_slideshow = Instant::now();
                                let pool: Vec<String> =
                                    if !current_cfg.wallpaper.favorites.is_empty() {
                                        current_cfg.wallpaper.favorites.clone()
                                    } else {
                                        list_saved_wallpapers()
                                            .into_iter()
                                            .map(|w| w.path)
                                            .collect()
                                    };
                                if !pool.is_empty() {
                                    slideshow_idx = (slideshow_idx + 1) % pool.len();
                                    let next_path = &pool[slideshow_idx];
                                    let _ = apply_windows_wallpaper(
                                        next_path,
                                        &current_cfg.wallpaper.fit_mode,
                                    );
                                }
                            }
                        }
                    }

                    // 4. Foreground active window tracking
                    let active = get_active_window();
                    if active.hwnd != last_hwnd {
                        last_hwnd = active.hwnd;
                        let _ = bg_handle.emit("active-window-changed", &active);
                    }

                    // 5. Running apps, clipboard history, lightweight system status, and optional media pill
                    if tick % 4 == 0 {
                        let apps = list_running_apps();
                        let _ = bg_handle.emit("running-apps-updated", &apps);
                        poll_clipboard_history();
                    }
                    if tick % 7 == 0 {
                        let status = get_system_status();
                        let _ = bg_handle.emit("system-status-updated", &status);
                        if cfg_opt
                            .as_ref()
                            .map(|c| c.menu_bar.show_media_pill || c.qol.show_menubar_media_controls)
                            .unwrap_or(false)
                        {
                            let media = get_media_info();
                            let _ = bg_handle.emit("media-info-updated", &media);
                        }
                    }

                    tick = tick.wrapping_add(1);
                    std::thread::sleep(Duration::from_millis(300));
                }
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building GlassTop");

    app.run(|_app_handle, event| {
        if let RunEvent::Exit | RunEvent::ExitRequested { .. } = event {
            restore_shell_state();
        }
    });
}
