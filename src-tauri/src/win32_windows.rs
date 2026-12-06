use base64::{engine::general_purpose::STANDARD, Engine};
use image::{ImageBuffer, Rgba};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Cursor;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

#[cfg(windows)]
use windows::{
    core::{PCWSTR, PWSTR},
    Win32::{
        Foundation::{BOOL, HWND, LPARAM, RECT, WPARAM},
        Graphics::{
            Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
            Gdi::{
                CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP,
                BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
            },
        },
        Storage::FileSystem::FILE_ATTRIBUTE_NORMAL,
        System::Threading::{
            AttachThreadInput, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
            TerminateProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
            PROCESS_TERMINATE,
        },
        UI::{
            Input::KeyboardAndMouse::{
                SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
                VIRTUAL_KEY, VK_CONTROL, VK_F11, VK_F5, VK_MENU, VK_OEM_MINUS, VK_OEM_PLUS,
                VK_SHIFT,
            },
            Shell::{
                SHEmptyRecycleBinW, SHGetFileInfoW, SHQueryRecycleBinW, SHFILEINFOW, SHGFI_ICON,
                SHGFI_LARGEICON, SHGFI_USEFILEATTRIBUTES, SHQUERYRBINFO, SHERB_NOCONFIRMATION,
                SHERB_NOPROGRESSUI, SHERB_NOSOUND,
            },
            WindowsAndMessaging::{
                BringWindowToTop, DestroyIcon, EnumWindows, GetAncestor, GetClassNameW,
                GetForegroundWindow, GetIconInfo, GetSystemMetrics, GetWindowLongPtrW,
                GetWindowLongW, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
                IsIconic, IsWindow, IsWindowVisible, IsZoomed, PostMessageW, SetForegroundWindow,
                SetLayeredWindowAttributes, SetWindowLongPtrW, SetWindowPos, ShowWindow, GA_ROOT,
                GWL_EXSTYLE, HWND_NOTOPMOST, HWND_TOP, HWND_TOPMOST, ICONINFO, LWA_ALPHA,
                SM_CXSCREEN, SM_CYSCREEN, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, SW_MAXIMIZE,
                SW_MINIMIZE, SW_RESTORE, WM_CLOSE, WS_EX_APPWINDOW, WS_EX_LAYERED,
                WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
            },
        },
    },
};

static ICON_CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
static LAST_EXTERNAL_HWND: OnceLock<Mutex<isize>> = OnceLock::new();
static RUNNING_APPS_CACHE: OnceLock<Mutex<Vec<RunningApp>>> = OnceLock::new();

fn icon_cache() -> &'static Mutex<HashMap<String, String>> {
    ICON_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn last_hwnd_store() -> &'static Mutex<isize> {
    LAST_EXTERNAL_HWND.get_or_init(|| Mutex::new(0))
}

fn running_apps_cache() -> &'static Mutex<Vec<RunningApp>> {
    RUNNING_APPS_CACHE.get_or_init(|| Mutex::new(Vec::new()))
}

pub fn get_cached_icon_base64(path: &str) -> Option<String> {
    if path.is_empty() {
        return None;
    }
    icon_cache()
        .lock()
        .ok()
        .and_then(|c| c.get(&path.to_lowercase()).cloned())
}

pub fn get_cached_running_apps() -> Vec<RunningApp> {
    running_apps_cache()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveWindowInfo {
    pub hwnd: isize,
    pub title: String,
    pub app_name: String,
    pub exe_path: String,
    pub pid: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunningApp {
    pub app_name: String,
    pub exe_path: String,
    pub icon_base64: Option<String>,
    pub hwnds: Vec<isize>,
    pub titles: Vec<String>,
    pub is_focused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecycleBinStatus {
    pub item_count: i64,
    pub size_bytes: i64,
    pub is_empty: bool,
}

fn pretty_app_name(exe_path: &str, fallback_title: &str) -> String {
    let stem = Path::new(exe_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    if stem.is_empty() {
        return if fallback_title.is_empty() {
            "Desktop".to_string()
        } else {
            fallback_title.to_string()
        };
    }
    match stem.to_lowercase().as_str() {
        "explorer" => "Finder".to_string(),
        "msedge" => "Microsoft Edge".to_string(),
        "chrome" => "Google Chrome".to_string(),
        "firefox" => "Firefox".to_string(),
        "code" => "Visual Studio Code".to_string(),
        "windowsterminal" | "wt" => "Terminal".to_string(),
        "notepad" => "Notepad".to_string(),
        "spotify" => "Spotify".to_string(),
        "discord" => "Discord".to_string(),
        "slack" => "Slack".to_string(),
        "taskmgr" => "Task Manager".to_string(),
        "systemsettings" => "Settings".to_string(),
        "applicationframehost" => {
            if !fallback_title.is_empty() {
                fallback_title.to_string()
            } else {
                "Windows App".to_string()
            }
        }
        _ => {
            let mut chars = stem.chars();
            match chars.next() {
                None => stem.to_string(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        }
    }
}

#[cfg(windows)]
unsafe fn get_window_title(hwnd: HWND) -> String {
    let len = GetWindowTextLengthW(hwnd);
    if len <= 0 {
        return String::new();
    }
    let mut buf = vec![0u16; (len + 1) as usize];
    let copied = GetWindowTextW(hwnd, &mut buf);
    String::from_utf16_lossy(&buf[..copied as usize])
}

#[cfg(windows)]
unsafe fn get_window_class(hwnd: HWND) -> String {
    let mut buf = [0u16; 128];
    let len = GetClassNameW(hwnd, &mut buf);
    if len > 0 {
        String::from_utf16_lossy(&buf[..len as usize])
    } else {
        String::new()
    }
}

#[cfg(windows)]
unsafe fn get_exe_path_from_pid(pid: u32) -> String {
    if pid == 0 {
        return String::new();
    }
    let handle = match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
        Ok(h) => h,
        Err(_) => return String::new(),
    };
    let mut buf = vec![0u16; 1024];
    let mut size = buf.len() as u32;
    let ok = QueryFullProcessImageNameW(
        handle,
        PROCESS_NAME_WIN32,
        PWSTR(buf.as_mut_ptr()),
        &mut size,
    )
    .is_ok();
    let _ = windows::Win32::Foundation::CloseHandle(handle);
    if ok && size > 0 {
        String::from_utf16_lossy(&buf[..size as usize])
    } else {
        String::new()
    }
}

pub fn extract_icon_base64(path: &str) -> Option<String> {
    if path.is_empty() {
        return None;
    }
    let key = path.to_lowercase();
    if let Ok(cache) = icon_cache().lock() {
        if let Some(val) = cache.get(&key) {
            return Some(val.clone());
        }
    }

    #[cfg(windows)]
    let result = unsafe { extract_icon_win32(path) };
    #[cfg(not(windows))]
    let result: Option<String> = None;

    if let Some(ref b64) = result {
        if let Ok(mut cache) = icon_cache().lock() {
            cache.insert(key, b64.clone());
        }
    }
    result
}

/// Safe GDI icon extractor that queries exact bitmap dimensions via GetObjectW before GetDIBits
/// (prevents heap buffer overflows on 48x48/64x64/128x128 high-DPI icons like Spotify!).
#[cfg(windows)]
unsafe fn extract_icon_win32(path: &str) -> Option<String> {
    let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let mut shfi = SHFILEINFOW::default();
    let flags = if Path::new(path).exists() {
        SHGFI_ICON | SHGFI_LARGEICON
    } else {
        SHGFI_ICON | SHGFI_LARGEICON | SHGFI_USEFILEATTRIBUTES
    };
    let res = SHGetFileInfoW(
        PCWSTR(wide.as_ptr()),
        FILE_ATTRIBUTE_NORMAL,
        Some(&mut shfi),
        std::mem::size_of::<SHFILEINFOW>() as u32,
        flags,
    );
    if res == 0 || shfi.hIcon.is_invalid() {
        return None;
    }

    let hicon = shfi.hIcon;
    let mut icon_info = ICONINFO::default();
    if GetIconInfo(hicon, &mut icon_info).is_err() {
        let _ = DestroyIcon(hicon);
        return None;
    }

    let mut png_out: Option<String> = None;

    if !icon_info.hbmColor.is_invalid() {
        let mut bm = BITMAP::default();
        let got_obj = GetObjectW(
            icon_info.hbmColor,
            std::mem::size_of::<BITMAP>() as i32,
            Some(&mut bm as *mut BITMAP as *mut std::ffi::c_void),
        );
        let w = bm.bmWidth;
        let h = bm.bmHeight.abs();

        if got_obj > 0 && w > 0 && h > 0 && w <= 256 && h <= 256 {
            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h, // top-down
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };

            let byte_len = (w as usize)
                .saturating_mul(h as usize)
                .saturating_mul(4);
            let mut pixels = vec![0u8; byte_len];
            let hdc = CreateCompatibleDC(None);
            let copied = GetDIBits(
                hdc,
                icon_info.hbmColor,
                0,
                h as u32,
                Some(pixels.as_mut_ptr() as *mut std::ffi::c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            );
            let _ = DeleteDC(hdc);

            if copied > 0 {
                let mut has_alpha = false;
                for chunk in pixels.chunks_exact_mut(4) {
                    chunk.swap(0, 2);
                    if chunk[3] != 0 {
                        has_alpha = true;
                    }
                }
                if !has_alpha {
                    for chunk in pixels.chunks_exact_mut(4) {
                        if chunk[0] != 0 || chunk[1] != 0 || chunk[2] != 0 {
                            chunk[3] = 255;
                        }
                    }
                }

                if let Some(img) = ImageBuffer::<Rgba<u8>, Vec<u8>>::from_raw(
                    w as u32,
                    h as u32,
                    pixels,
                ) {
                    let mut png_bytes = Vec::new();
                    if img
                        .write_to(&mut Cursor::new(&mut png_bytes), image::ImageFormat::Png)
                        .is_ok()
                    {
                        png_out = Some(format!("data:image/png;base64,{}", STANDARD.encode(png_bytes)));
                    }
                }
            }
        }
    }

    if !icon_info.hbmColor.is_invalid() {
        let _ = DeleteObject(icon_info.hbmColor);
    }
    if !icon_info.hbmMask.is_invalid() {
        let _ = DeleteObject(icon_info.hbmMask);
    }
    let _ = DestroyIcon(hicon);

    png_out
}

/// Returns the currently focused external (non-GlassTop, non-desktop-shell) application window.
pub fn get_active_window() -> ActiveWindowInfo {
    #[cfg(windows)]
    unsafe {
        let own_pid = std::process::id();
        let fg = GetForegroundWindow();
        if !fg.is_invalid() {
            let root = GetAncestor(fg, GA_ROOT);
            let target = if !root.is_invalid() { root } else { fg };
            let mut pid = 0u32;
            GetWindowThreadProcessId(target, Some(&mut pid));
            let cls = get_window_class(target);
            let is_shell_surface = matches!(
                cls.as_str(),
                "Shell_TrayWnd"
                    | "Shell_SecondaryTrayWnd"
                    | "Progman"
                    | "WorkerW"
                    | "NotifyIconOverflowWindow"
                    | "TopLevelWindowForOverflowXamlIsland"
            );
            if pid != 0 && pid != own_pid && !is_shell_surface {
                let title = get_window_title(target);
                let exe_path = get_exe_path_from_pid(pid);
                if !exe_path.is_empty() || !title.is_empty() {
                    if let Ok(mut last) = last_hwnd_store().lock() {
                        *last = target.0 as isize;
                    }
                    return ActiveWindowInfo {
                        hwnd: target.0 as isize,
                        app_name: pretty_app_name(&exe_path, &title),
                        title,
                        exe_path,
                        pid,
                    };
                }
            }
        }

        let saved = last_hwnd_store().lock().map(|g| *g).unwrap_or(0);
        if saved != 0 {
            let hwnd = HWND(saved as *mut _);
            if IsWindow(hwnd).as_bool() {
                let mut pid = 0u32;
                GetWindowThreadProcessId(hwnd, Some(&mut pid));
                let title = get_window_title(hwnd);
                let exe_path = get_exe_path_from_pid(pid);
                return ActiveWindowInfo {
                    hwnd: saved,
                    app_name: pretty_app_name(&exe_path, &title),
                    title,
                    exe_path,
                    pid,
                };
            }
        }

        ActiveWindowInfo {
            hwnd: 0,
            title: String::new(),
            app_name: "Desktop".to_string(),
            exe_path: String::new(),
            pid: 0,
        }
    }
    #[cfg(not(windows))]
    ActiveWindowInfo {
        hwnd: 0,
        title: String::new(),
        app_name: "Desktop".to_string(),
        exe_path: String::new(),
        pid: 0,
    }
}

pub fn list_running_apps() -> Vec<RunningApp> {
    #[cfg(windows)]
    unsafe {
        struct EnumCtx {
            own_pid: u32,
            focused_hwnd: isize,
            items: Vec<(isize, String, String, String)>,
        }

        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam.0 as *mut EnumCtx);
            if !IsWindowVisible(hwnd).as_bool() {
                return BOOL(1);
            }
            let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            let is_tool = (ex_style & WS_EX_TOOLWINDOW.0) != 0;
            let is_app = (ex_style & WS_EX_APPWINDOW.0) != 0;
            let no_activate = (ex_style & WS_EX_NOACTIVATE.0) != 0;
            if (is_tool && !is_app) || no_activate {
                return BOOL(1);
            }

            let mut cloaked: u32 = 0;
            let _ = DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                &mut cloaked as *mut _ as *mut std::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
            if cloaked != 0 {
                return BOOL(1);
            }

            let title = get_window_title(hwnd);
            if title.is_empty() || title == "Program Manager" {
                return BOOL(1);
            }

            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 || pid == ctx.own_pid {
                return BOOL(1);
            }

            let exe_path = get_exe_path_from_pid(pid);
            if exe_path.is_empty() {
                return BOOL(1);
            }
            let lower = exe_path.to_lowercase();
            if lower.ends_with("textinputhost.exe") || lower.ends_with("shellexperiencehost.exe") {
                return BOOL(1);
            }

            let app_name = pretty_app_name(&exe_path, &title);
            ctx.items.push((hwnd.0 as isize, app_name, exe_path, title));
            BOOL(1)
        }

        let active = get_active_window();
        let mut ctx = EnumCtx {
            own_pid: std::process::id(),
            focused_hwnd: active.hwnd,
            items: Vec::new(),
        };

        let _ = EnumWindows(
            Some(enum_proc),
            LPARAM(&mut ctx as *mut EnumCtx as isize),
        );

        let mut grouped: Vec<RunningApp> = Vec::new();
        for (hwnd, app_name, exe_path, title) in ctx.items {
            let key = exe_path.to_lowercase();
            if let Some(existing) = grouped
                .iter_mut()
                .find(|a| a.exe_path.to_lowercase() == key)
            {
                existing.hwnds.push(hwnd);
                existing.titles.push(title);
                if hwnd == ctx.focused_hwnd {
                    existing.is_focused = true;
                }
            } else {
                let icon_base64 = extract_icon_base64(&exe_path);
                grouped.push(RunningApp {
                    app_name,
                    exe_path,
                    icon_base64,
                    hwnds: vec![hwnd],
                    titles: vec![title],
                    is_focused: hwnd == ctx.focused_hwnd,
                });
            }
        }
        if let Ok(mut cache) = running_apps_cache().lock() {
            *cache = grouped.clone();
        }
        grouped
    }
    #[cfg(not(windows))]
    Vec::new()
}

/// Reliably brings a window to the foreground even when called from a background thread or overlay app.
#[cfg(windows)]
unsafe fn force_foreground_window(hwnd: HWND) {
    if IsIconic(hwnd).as_bool() {
        let _ = ShowWindow(hwnd, SW_RESTORE);
    }
    let fg = GetForegroundWindow();
    let cur_tid = GetCurrentThreadId();
    let fg_tid = if !fg.is_invalid() {
        GetWindowThreadProcessId(fg, None)
    } else {
        0
    };
    let target_tid = GetWindowThreadProcessId(hwnd, None);

    let attached_fg = fg_tid != 0 && fg_tid != cur_tid && AttachThreadInput(cur_tid, fg_tid, true).as_bool();
    let attached_target =
        target_tid != 0 && target_tid != cur_tid && target_tid != fg_tid && AttachThreadInput(cur_tid, target_tid, true).as_bool();

    let _ = BringWindowToTop(hwnd);
    let _ = SetForegroundWindow(hwnd);

    if attached_target {
        let _ = AttachThreadInput(cur_tid, target_tid, false);
    }
    if attached_fg {
        let _ = AttachThreadInput(cur_tid, fg_tid, false);
    }
}

pub fn focus_window(hwnd_raw: isize) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        if hwnd_raw == 0 {
            return Err("Invalid window handle".into());
        }
        let hwnd = HWND(hwnd_raw as *mut _);
        if !IsWindow(hwnd).as_bool() {
            return Err("Window no longer exists".into());
        }
        force_foreground_window(hwnd);
        if let Ok(mut last) = last_hwnd_store().lock() {
            *last = hwnd_raw;
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = hwnd_raw;
        Ok(())
    }
}

pub fn minimize_window(hwnd_raw: isize) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        if hwnd_raw == 0 {
            return Err("Invalid window handle".into());
        }
        let hwnd = HWND(hwnd_raw as *mut _);
        if IsWindow(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_MINIMIZE);
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = hwnd_raw;
        Ok(())
    }
}

pub fn close_windows(hwnds: &[isize]) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        for &raw in hwnds {
            if raw == 0 {
                continue;
            }
            let hwnd = HWND(raw as *mut _);
            if IsWindow(hwnd).as_bool() {
                let _ = PostMessageW(hwnd, WM_CLOSE, WPARAM(0), LPARAM(0));
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = hwnds;
        Ok(())
    }
}

pub fn force_quit_windows(hwnds: &[isize]) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        let mut killed_pids = std::collections::HashSet::new();
        for &raw in hwnds {
            if raw == 0 {
                continue;
            }
            let hwnd = HWND(raw as *mut _);
            if !IsWindow(hwnd).as_bool() {
                continue;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid != 0 && pid != std::process::id() && killed_pids.insert(pid) {
                if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) {
                    let _ = TerminateProcess(handle, 1);
                    let _ = windows::Win32::Foundation::CloseHandle(handle);
                }
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = hwnds;
        Ok(())
    }
}

#[cfg(windows)]
unsafe fn send_key_combo(modifier: Option<VIRTUAL_KEY>, key: VIRTUAL_KEY) {
    let make_key = |vk: VIRTUAL_KEY, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                dwFlags: if up {
                    KEYEVENTF_KEYUP
                } else {
                    Default::default()
                },
                ..Default::default()
            },
        },
    };

    // Release any lingering modifiers first
    let clear = [
        make_key(VK_CONTROL, true),
        make_key(VK_MENU, true),
        make_key(VK_SHIFT, true),
    ];
    let _ = SendInput(&clear, std::mem::size_of::<INPUT>() as i32);

    let mut inputs: Vec<INPUT> = Vec::new();
    if let Some(m) = modifier {
        inputs.push(make_key(m, false));
    }
    inputs.push(make_key(key, false));
    inputs.push(make_key(key, true));
    if let Some(m) = modifier {
        inputs.push(make_key(m, true));
    }
    let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
}

/// Executes a universal Menu Bar action (File / Edit / View / Window) on the last focused external window.
pub fn perform_menu_action(action: &str, top_bar_height: i32) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        let mut target_hwnd_raw = get_active_window().hwnd;
        if target_hwnd_raw == 0 {
            // Fall back to first visible running app if desktop was focused
            if let Some(first_app) = get_cached_running_apps().into_iter().next() {
                if let Some(&h) = first_app.hwnds.first() {
                    target_hwnd_raw = h;
                }
            }
        }
        if target_hwnd_raw == 0 {
            return Ok(());
        }
        let hwnd = HWND(target_hwnd_raw as *mut _);
        if !IsWindow(hwnd).as_bool() {
            return Ok(());
        }

        match action {
            "window_minimize" => {
                let _ = ShowWindow(hwnd, SW_MINIMIZE);
                return Ok(());
            }
            "window_maximize" => {
                force_foreground_window(hwnd);
                if IsZoomed(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                } else {
                    let _ = ShowWindow(hwnd, SW_MAXIMIZE);
                }
                return Ok(());
            }
            "window_tile_left" => {
                let sw = GetSystemMetrics(SM_CXSCREEN);
                let sh = GetSystemMetrics(SM_CYSCREEN);
                let _ = ShowWindow(hwnd, SW_RESTORE);
                let _ = SetWindowPos(
                    hwnd,
                    HWND_TOP,
                    0,
                    top_bar_height,
                    sw / 2,
                    sh - top_bar_height,
                    SWP_SHOWWINDOW,
                );
                force_foreground_window(hwnd);
                return Ok(());
            }
            "window_tile_right" => {
                let sw = GetSystemMetrics(SM_CXSCREEN);
                let sh = GetSystemMetrics(SM_CYSCREEN);
                let _ = ShowWindow(hwnd, SW_RESTORE);
                let _ = SetWindowPos(
                    hwnd,
                    HWND_TOP,
                    sw / 2,
                    top_bar_height,
                    sw / 2,
                    sh - top_bar_height,
                    SWP_SHOWWINDOW,
                );
                force_foreground_window(hwnd);
                return Ok(());
            }
            "window_close" | "file_close_window" => {
                let _ = PostMessageW(hwnd, WM_CLOSE, WPARAM(0), LPARAM(0));
                return Ok(());
            }
            _ => {}
        }

        // Wait briefly for the Menu Bar dropdown to close, then force-focus the target app reliably
        std::thread::sleep(std::time::Duration::from_millis(45));
        force_foreground_window(hwnd);
        std::thread::sleep(std::time::Duration::from_millis(85));

        match action {
            "file_new" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'N' as u16)),
            "file_open" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'O' as u16)),
            "file_save" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'S' as u16)),
            "file_print" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'P' as u16)),
            "file_close_tab" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'W' as u16)),
            "edit_undo" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'Z' as u16)),
            "edit_redo" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'Y' as u16)),
            "edit_cut" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'X' as u16)),
            "edit_copy" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'C' as u16)),
            "edit_paste" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'V' as u16)),
            "edit_select_all" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'A' as u16)),
            "edit_find" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'F' as u16)),
            "view_zoom_in" => send_key_combo(Some(VK_CONTROL), VK_OEM_PLUS),
            "view_zoom_out" => send_key_combo(Some(VK_CONTROL), VK_OEM_MINUS),
            "view_zoom_reset" => send_key_combo(Some(VK_CONTROL), VIRTUAL_KEY(b'0' as u16)),
            "view_fullscreen" => send_key_combo(None, VK_F11),
            "view_refresh" => send_key_combo(None, VK_F5),
            _ => {}
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (action, top_bar_height);
        Ok(())
    }
}

pub fn get_recycle_bin_status() -> RecycleBinStatus {
    #[cfg(windows)]
    unsafe {
        let mut info = SHQUERYRBINFO {
            cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
            ..Default::default()
        };
        if SHQueryRecycleBinW(PCWSTR::null(), &mut info).is_ok() {
            return RecycleBinStatus {
                item_count: info.i64NumItems,
                size_bytes: info.i64Size,
                is_empty: info.i64NumItems == 0,
            };
        }
    }
    RecycleBinStatus {
        item_count: 0,
        size_bytes: 0,
        is_empty: true,
    }
}

pub fn empty_recycle_bin() -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        let _ = SHEmptyRecycleBinW(
            HWND::default(),
            PCWSTR::null(),
            SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND,
        );
    }
    Ok(())
}

pub fn open_recycle_bin() -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg("shell:RecycleBinFolder")
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Toggles Always-On-Top (HWND_TOPMOST) on the currently active external window.
pub fn toggle_active_window_always_on_top() -> Result<bool, String> {
    #[cfg(windows)]
    unsafe {
        let active = get_active_window();
        if active.hwnd == 0 {
            return Err("No active window".into());
        }
        let hwnd = HWND(active.hwnd as *mut _);
        if !IsWindow(hwnd).as_bool() {
            return Err("Window no longer exists".into());
        }
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let is_topmost = (ex & WS_EX_TOPMOST.0) != 0;
        let flag = if is_topmost { HWND_NOTOPMOST } else { HWND_TOPMOST };
        let _ = SetWindowPos(hwnd, flag, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
        Ok(!is_topmost)
    }
    #[cfg(not(windows))]
    Ok(false)
}

/// Sets opacity (30% - 100%) on the currently active external window via WS_EX_LAYERED.
pub fn set_active_window_opacity(percent: u8) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        let active = get_active_window();
        if active.hwnd == 0 {
            return Ok(());
        }
        let hwnd = HWND(active.hwnd as *mut _);
        if !IsWindow(hwnd).as_bool() {
            return Ok(());
        }
        let clamped = percent.clamp(30, 100);
        let alpha = ((clamped as f32 / 100.0) * 255.0).round() as u8;
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | (WS_EX_LAYERED.0 as isize));
        let _ = SetLayeredWindowAttributes(hwnd, windows::Win32::Foundation::COLORREF(0), alpha, LWA_ALPHA);
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = percent;
        Ok(())
    }
}

#[allow(dead_code)]
fn _rect_zero() -> RECT {
    #[cfg(windows)]
    {
        RECT::default()
    }
    #[cfg(not(windows))]
    {
        RECT {}
    }
}
