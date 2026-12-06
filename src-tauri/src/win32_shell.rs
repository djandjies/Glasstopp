use serde::{Deserialize, Serialize};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::sync::Mutex;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[cfg(windows)]
use windows::{
    core::{w, PCWSTR},
    Win32::{
        Foundation::{BOOL, COLORREF, HWND, LPARAM, POINT, RECT, WPARAM},
        Graphics::{
            Dwm::{
                DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
                DWMWCP_ROUND, DWM_WINDOW_CORNER_PREFERENCE,
            },
            Gdi::InvalidateRect,
        },
        System::{
            Power::{
                SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
            },
            Registry::{
                RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY,
                HKEY_CURRENT_USER, KEY_WRITE, REG_SZ,
            },
            Threading::{OpenProcess, WaitForSingleObject, INFINITE, PROCESS_SYNCHRONIZE},
        },
        UI::{
            Input::KeyboardAndMouse::{
                EnableWindow, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
                KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_LWIN,
            },
            Shell::{
                SHAppBarMessage, SHQueryUserNotificationState, ABE_BOTTOM, ABE_LEFT, ABE_RIGHT,
                ABE_TOP, ABM_NEW, ABM_REMOVE, ABM_SETPOS, APPBARDATA,
                QUNS_RUNNING_D3D_FULL_SCREEN,
            },
            WindowsAndMessaging::{
                EnumWindows, FindWindowExW, FindWindowW, GetClassNameW, GetCursorPos,
                GetForegroundWindow, GetSystemMetrics, GetWindowLongPtrW, GetWindowLongW,
                GetWindowRect, GetWindowThreadProcessId, IsWindowVisible, SendMessageTimeoutW,
                SetLayeredWindowAttributes, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow,
                GWL_EXSTYLE, GWL_STYLE, HWND_TOP, LWA_ALPHA, SMTO_NORMAL, SM_CXSCREEN, SM_CYSCREEN,
                SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_HIDE, SW_SHOW,
                SW_SHOWNOACTIVATE, WS_BORDER, WS_CAPTION, WS_CHILD, WS_CLIPSIBLINGS, WS_EX_LAYERED,
                WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_POPUP, WS_THICKFRAME,
                WS_VISIBLE,
            },
        },
    },
};

static TASKBAR_HIDDEN: AtomicBool = AtomicBool::new(false);
static DESKTOP_ICONS_HIDDEN: AtomicBool = AtomicBool::new(false);
static WATCHDOG_PID: AtomicU32 = AtomicU32::new(0);
static REGISTERED_APPBARS: Mutex<Vec<isize>> = Mutex::new(Vec::new());

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenMetrics {
    pub width: i32,
    pub height: i32,
}

pub fn get_primary_screen_metrics() -> ScreenMetrics {
    #[cfg(windows)]
    unsafe {
        ScreenMetrics {
            width: GetSystemMetrics(SM_CXSCREEN),
            height: GetSystemMetrics(SM_CYSCREEN),
        }
    }
    #[cfg(not(windows))]
    ScreenMetrics {
        width: 1920,
        height: 1080,
    }
}

pub fn get_cursor_pos() -> Option<(i32, i32)> {
    #[cfg(windows)]
    unsafe {
        let mut pt = POINT::default();
        if GetCursorPos(&mut pt).is_ok() {
            return Some((pt.x, pt.y));
        }
    }
    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppBarEdge {
    Top,
    Bottom,
    Left,
    Right,
}

pub fn register_appbar(hwnd_raw: isize, edge: AppBarEdge, thickness_px: i32) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let screen = get_primary_screen_metrics();
        let u_edge = match edge {
            AppBarEdge::Top => ABE_TOP,
            AppBarEdge::Bottom => ABE_BOTTOM,
            AppBarEdge::Left => ABE_LEFT,
            AppBarEdge::Right => ABE_RIGHT,
        };

        let mut abd = APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            hWnd: hwnd,
            uCallbackMessage: 0x0400 + 101,
            uEdge: u_edge,
            rc: match edge {
                AppBarEdge::Top => RECT {
                    left: 0,
                    top: 0,
                    right: screen.width,
                    bottom: thickness_px,
                },
                AppBarEdge::Bottom => RECT {
                    left: 0,
                    top: screen.height - thickness_px,
                    right: screen.width,
                    bottom: screen.height,
                },
                AppBarEdge::Left => RECT {
                    left: 0,
                    top: 0,
                    right: thickness_px,
                    bottom: screen.height,
                },
                AppBarEdge::Right => RECT {
                    left: screen.width - thickness_px,
                    top: 0,
                    right: screen.width,
                    bottom: screen.height,
                },
            },
            lParam: LPARAM(0),
        };

        let _ = SHAppBarMessage(ABM_REMOVE, &mut abd);
        SHAppBarMessage(ABM_NEW, &mut abd);
        SHAppBarMessage(ABM_SETPOS, &mut abd);

        if let Ok(mut list) = REGISTERED_APPBARS.lock() {
            if !list.contains(&hwnd_raw) {
                list.push(hwnd_raw);
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (hwnd_raw, edge, thickness_px);
        Ok(())
    }
}

pub fn unregister_appbar(hwnd_raw: isize) {
    #[cfg(windows)]
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let mut abd = APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            hWnd: hwnd,
            ..Default::default()
        };
        let _ = SHAppBarMessage(ABM_REMOVE, &mut abd);
        if let Ok(mut list) = REGISTERED_APPBARS.lock() {
            list.retain(|&h| h != hwnd_raw);
        }
    }
    #[cfg(not(windows))]
    let _ = hwnd_raw;
}

pub fn unregister_all_appbars() {
    let hwnds: Vec<isize> = REGISTERED_APPBARS
        .lock()
        .map(|mut list| std::mem::take(&mut *list))
        .unwrap_or_default();
    for h in hwnds {
        unregister_appbar(h);
    }
}

#[cfg(windows)]
unsafe fn collect_taskbar_hwnds() -> Vec<HWND> {
    let mut hwnds = Vec::new();
    if let Ok(tray) = FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()) {
        if !tray.is_invalid() {
            hwnds.push(tray);
        }
    }
    let mut prev = HWND::default();
    loop {
        match FindWindowExW(
            HWND::default(),
            prev,
            w!("Shell_SecondaryTrayWnd"),
            PCWSTR::null(),
        ) {
            Ok(h) if !h.is_invalid() => {
                hwnds.push(h);
                prev = h;
            }
            _ => break,
        }
    }
    hwnds
}

/// Spawns a tiny native Rust watchdog child (`glasstop.exe --watchdog <pid>`) that waits on GlassTop's
/// kernel handle via `WaitForSingleObject(INFINITE)` at 0.0% CPU.
/// Even if GlassTop crashes or is force-killed in Task Manager (`TerminateProcess`), the taskbar and
/// desktop icons snap back visible in <1ms!
#[cfg(windows)]
pub fn ensure_failsafe_watchdog() {
    if WATCHDOG_PID.load(Ordering::SeqCst) != 0 {
        return;
    }
    if let Ok(exe) = std::env::current_exe() {
        let own_pid = std::process::id().to_string();
        if let Ok(child) = Command::new(exe)
            .args(["--watchdog", &own_pid])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            WATCHDOG_PID.store(child.id(), Ordering::SeqCst);
        }
    }
}

/// Entry point executed by the `--watchdog <parent_pid>` child process.
pub fn run_watchdog_process(parent_pid: u32) {
    #[cfg(windows)]
    unsafe {
        if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, parent_pid) {
            let _ = WaitForSingleObject(handle, INFINITE);
            let _ = windows::Win32::Foundation::CloseHandle(handle);
        }
        // Parent exited (cleanly, crashed, or killed in Task Manager) — immediately restore taskbar & desktop icons!
        for h in collect_taskbar_hwnds() {
            let _ = EnableWindow(h, true);
            let _ = ShowWindow(h, SW_SHOW);
        }
        let _ = set_desktop_icons_hidden(false);
    }
    #[cfg(not(windows))]
    let _ = parent_pid;
}

#[cfg(not(windows))]
pub fn ensure_failsafe_watchdog() {}

pub fn set_taskbar_hidden(hide: bool) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        if hide {
            ensure_failsafe_watchdog();
        }
        let cmd = if hide { SW_HIDE } else { SW_SHOW };
        TASKBAR_HIDDEN.store(hide, Ordering::SeqCst);
        for h in collect_taskbar_hwnds() {
            let _ = ShowWindow(h, cmd);
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = hide;
        Ok(())
    }
}

pub fn enforce_taskbar_hidden_tick() {
    if !TASKBAR_HIDDEN.load(Ordering::SeqCst) {
        return;
    }
    #[cfg(windows)]
    unsafe {
        for h in collect_taskbar_hwnds() {
            if IsWindowVisible(h).as_bool() {
                let _ = ShowWindow(h, SW_HIDE);
            }
        }
    }
}

/// Safely hides or restores Windows desktop icons (`SHELLDLL_DefView`).
pub fn set_desktop_icons_hidden(hide: bool) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        if hide {
            ensure_failsafe_watchdog();
        }
        DESKTOP_ICONS_HIDDEN.store(hide, Ordering::SeqCst);
        let cmd = if hide { SW_HIDE } else { SW_SHOW };

        // Check Progman first
        if let Ok(progman) = FindWindowW(w!("Progman"), PCWSTR::null()) {
            if !progman.is_invalid() {
                if let Ok(def) = FindWindowExW(progman, HWND::default(), w!("SHELLDLL_DefView"), PCWSTR::null()) {
                    if !def.is_invalid() {
                        let _ = ShowWindow(def, cmd);
                        return Ok(());
                    }
                }
            }
        }

        // Otherwise locate SHELLDLL_DefView under WorkerW
        struct Ctx {
            found: HWND,
        }
        unsafe extern "system" fn find_defview(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam.0 as *mut Ctx);
            if let Ok(def) = FindWindowExW(hwnd, HWND::default(), w!("SHELLDLL_DefView"), PCWSTR::null()) {
                if !def.is_invalid() {
                    ctx.found = def;
                    return BOOL(0);
                }
            }
            BOOL(1)
        }
        let mut ctx = Ctx {
            found: HWND::default(),
        };
        let _ = EnumWindows(Some(find_defview), LPARAM(&mut ctx as *mut Ctx as isize));
        if !ctx.found.is_invalid() {
            let _ = ShowWindow(ctx.found, cmd);
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = hide;
        Ok(())
    }
}

/// Prevents Windows display sleep & screensaver (Caffeine mode).
pub fn set_caffeine_enabled(enabled: bool) {
    #[cfg(windows)]
    unsafe {
        if enabled {
            let _ = SetThreadExecutionState(ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED);
        } else {
            let _ = SetThreadExecutionState(ES_CONTINUOUS);
        }
    }
    #[cfg(not(windows))]
    let _ = enabled;
}

/// Toggles Show Desktop (Win+D) cleanly.
pub fn toggle_show_desktop() {
    #[cfg(windows)]
    unsafe {
        let make = |vk: VIRTUAL_KEY, up: bool| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    dwFlags: if up { KEYEVENTF_KEYUP } else { Default::default() },
                    ..Default::default()
                },
            },
        };
        let inputs = [
            make(VK_LWIN, false),
            make(VIRTUAL_KEY(b'D' as u16), false),
            make(VIRTUAL_KEY(b'D' as u16), true),
            make(VK_LWIN, true),
        ];
        let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

pub fn is_fullscreen_app_active() -> bool {
    #[cfg(windows)]
    unsafe {
        if let Ok(state) = SHQueryUserNotificationState() {
            if state == QUNS_RUNNING_D3D_FULL_SCREEN {
                return true;
            }
        }

        let fg = GetForegroundWindow();
        if fg.is_invalid() {
            return false;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(fg, Some(&mut pid));
        if pid == 0 || pid == std::process::id() {
            return false;
        }

        let mut class_buf = [0u16; 128];
        let class_len = GetClassNameW(fg, &mut class_buf);
        if class_len > 0 {
            let class_name = String::from_utf16_lossy(&class_buf[..class_len as usize]);
            if matches!(
                class_name.as_str(),
                "Progman"
                    | "WorkerW"
                    | "Shell_TrayWnd"
                    | "Shell_SecondaryTrayWnd"
                    | "Windows.UI.Core.CoreWindow"
            ) {
                return false;
            }
        }

        let style = GetWindowLongW(fg, GWL_STYLE) as u32;
        let has_caption = (style & WS_CAPTION.0) == WS_CAPTION.0;
        if has_caption {
            return false;
        }

        let mut rect = RECT::default();
        if GetWindowRect(fg, &mut rect).is_ok() {
            let screen = get_primary_screen_metrics();
            if rect.left <= 0
                && rect.top <= 0
                && rect.right >= screen.width
                && rect.bottom >= screen.height
            {
                return true;
            }
        }
        false
    }
    #[cfg(not(windows))]
    false
}

/// Guaranteed cleanup called on exit, panic, or tray quit.
pub fn restore_shell_state() {
    let wp = WALLPAPER_HWND.load(Ordering::SeqCst);
    if wp != 0 {
        detach_wallpaper_from_desktop(wp);
    }
    if TASKBAR_HIDDEN.load(Ordering::SeqCst) {
        let _ = set_taskbar_hidden(false);
    }
    if DESKTOP_ICONS_HIDDEN.load(Ordering::SeqCst) {
        let _ = set_desktop_icons_hidden(false);
    }
    set_caffeine_enabled(false);
    unregister_all_appbars();
}

static WALLPAPER_ATTACHED: AtomicBool = AtomicBool::new(false);
static WALLPAPER_HWND: AtomicIsize = AtomicIsize::new(0);

/// Attaches the GlassTop live wallpaper window behind desktop icons using the Win32 Progman/WorkerW layer.
/// Properly supports BOTH:
/// - Windows 11 24H2 / 25H2 / 26H2 Raised Desktop (parented to Progman with WS_EX_LAYERED immediately behind SHELLDLL_DefView)
/// - Windows 10 / Windows 11 23H2 Classic Desktop (parented to sibling WorkerW behind SHELLDLL_DefView)
pub fn attach_wallpaper_to_desktop(hwnd_raw: isize) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        WALLPAPER_HWND.store(hwnd_raw, Ordering::SeqCst);
        if WALLPAPER_ATTACHED.load(Ordering::SeqCst) {
            return Ok(());
        }
        let hwnd = HWND(hwnd_raw as *mut _);
        let screen = get_primary_screen_metrics();

        let progman = FindWindowW(w!("Progman"), PCWSTR::null())
            .map_err(|_| "Could not find Progman desktop window".to_string())?;
        if progman.is_invalid() {
            return Err("Invalid Progman handle".into());
        }

        // Ask Explorer to spawn the WorkerW wallpaper layer behind desktop icons
        let _ = SendMessageTimeoutW(
            progman,
            0x052C,
            WPARAM(0x0D),
            LPARAM(0x01),
            SMTO_NORMAL,
            1000,
            None,
        );
        // Second classic message ensures WorkerW is created across all Win10/11 builds
        let _ = SendMessageTimeoutW(
            progman,
            0x052C,
            WPARAM(0),
            LPARAM(0),
            SMTO_NORMAL,
            500,
            None,
        );

        // Check if SHELLDLL_DefView is a direct child of Progman (Windows 11 24H2 / 25H2 / 26H2 Raised Desktop)
        let direct_defview =
            FindWindowExW(progman, HWND::default(), w!("SHELLDLL_DefView"), PCWSTR::null())
                .unwrap_or_default();

        // Convert to borderless child window so Windows composites it inside the desktop hierarchy cleanly
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let remove_mask = (WS_POPUP.0 | WS_CAPTION.0 | WS_THICKFRAME.0 | WS_BORDER.0) as isize;
        let new_style = (style & !remove_mask) | ((WS_CHILD.0 | WS_VISIBLE.0 | WS_CLIPSIBLINGS.0) as isize);
        let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, new_style);

        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let new_ex = ex_style
            | ((WS_EX_LAYERED.0 | WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0 | WS_EX_TRANSPARENT.0)
                as isize);
        let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_ex);
        // Critical on Windows 11 24H2/26H2 Raised Desktop: layered alpha=255 enables DWM compositing under DefView!
        let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0), 255, LWA_ALPHA);

        if !direct_defview.is_invalid() {
            // Windows 11 24H2 / 25H2 / 26H2 Raised Desktop:
            // Parent directly to Progman and insert immediately AFTER SHELLDLL_DefView
            // (so desktop icons sit ON TOP of our live wallpaper, and static WorkerW sits BELOW it!)
            let _ = SetParent(hwnd, progman);
            let _ = SetWindowPos(
                hwnd,
                direct_defview,
                0,
                0,
                screen.width,
                screen.height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED,
            );
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            let _ = InvalidateRect(progman, None, BOOL(1));
        } else {
            // Windows 10 / Windows 11 23H2 Classic Desktop:
            // Find the top-level WorkerW sibling sitting directly behind the WorkerW holding SHELLDLL_DefView
            struct WorkerCtx {
                workerw: HWND,
            }
            unsafe extern "system" fn find_workerw(top: HWND, lparam: LPARAM) -> BOOL {
                let ctx = &mut *(lparam.0 as *mut WorkerCtx);
                if let Ok(defview) =
                    FindWindowExW(top, HWND::default(), w!("SHELLDLL_DefView"), PCWSTR::null())
                {
                    if !defview.is_invalid() {
                        if let Ok(w) =
                            FindWindowExW(HWND::default(), top, w!("WorkerW"), PCWSTR::null())
                        {
                            if !w.is_invalid() {
                                ctx.workerw = w;
                                return BOOL(0);
                            }
                        }
                    }
                }
                BOOL(1)
            }

            let mut ctx = WorkerCtx {
                workerw: HWND::default(),
            };
            let _ = EnumWindows(Some(find_workerw), LPARAM(&mut ctx as *mut WorkerCtx as isize));

            let parent = if !ctx.workerw.is_invalid() {
                ctx.workerw
            } else {
                progman
            };

            let _ = SetParent(hwnd, parent);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOP,
                0,
                0,
                screen.width,
                screen.height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED,
            );
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            let _ = InvalidateRect(parent, None, BOOL(1));
        }

        WALLPAPER_ATTACHED.store(true, Ordering::SeqCst);
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = hwnd_raw;
        Ok(())
    }
}

/// Detaches the live wallpaper window cleanly when Live Wallpaper mode is disabled.
pub fn detach_wallpaper_from_desktop(hwnd_raw: isize) {
    #[cfg(windows)]
    unsafe {
        if !WALLPAPER_ATTACHED.swap(false, Ordering::SeqCst) {
            return;
        }
        let hwnd = HWND(hwnd_raw as *mut _);
        let _ = ShowWindow(hwnd, SW_HIDE);
        let _ = SetParent(hwnd, HWND::default());
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let restored = (style & !(WS_CHILD.0 as isize)) | (WS_POPUP.0 as isize);
        let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, restored);
        if let Ok(progman) = FindWindowW(w!("Progman"), PCWSTR::null()) {
            if !progman.is_invalid() {
                let _ = InvalidateRect(progman, None, BOOL(1));
            }
        }
    }
    #[cfg(not(windows))]
    let _ = hwnd_raw;
}

pub fn is_wallpaper_attached() -> bool {
    WALLPAPER_ATTACHED.load(Ordering::SeqCst)
}

pub fn set_dwm_rounded_corners(hwnd_raw: isize, rounded: bool) {
    #[cfg(windows)]
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let pref: DWM_WINDOW_CORNER_PREFERENCE = if rounded {
            DWMWCP_ROUND
        } else {
            DWMWCP_DONOTROUND
        };
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &pref as *const _ as *const std::ffi::c_void,
            std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
        );
    }
    #[cfg(not(windows))]
    let _ = (hwnd_raw, rounded);
}

pub fn configure_overlay_exstyle(hwnd_raw: isize, no_activate: bool) {
    #[cfg(windows)]
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let mut new_style = ex_style | (WS_EX_TOOLWINDOW.0 as isize);
        if no_activate {
            new_style |= WS_EX_NOACTIVATE.0 as isize;
        }
        let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_style);
    }
    #[cfg(not(windows))]
    let _ = (hwnd_raw, no_activate);
}

pub fn set_launch_on_startup(enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        let mut hkey = HKEY::default();
        let status = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
            0,
            KEY_WRITE,
            &mut hkey,
        );
        if status.is_err() {
            return Err("Failed to open Windows Run registry key".into());
        }

        let res = if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .to_string();
            let quoted = format!("\"{}\"", exe);
            let wide: Vec<u16> = quoted.encode_utf16().chain(std::iter::once(0)).collect();
            let bytes =
                std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
            RegSetValueExW(hkey, w!("GlassTop"), 0, REG_SZ, Some(bytes))
        } else {
            RegDeleteValueW(hkey, w!("GlassTop"))
        };

        let _ = RegCloseKey(hkey);
        if res.is_err() && enabled {
            return Err("Failed to update startup registry value".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        Ok(())
    }
}

#[allow(dead_code)]
pub fn _wparam_zero() -> WPARAM {
    #[cfg(windows)]
    {
        WPARAM(0)
    }
    #[cfg(not(windows))]
    {
        0
    }
}
