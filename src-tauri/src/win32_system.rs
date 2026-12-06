use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use sysinfo::{Networks, System};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

use crate::win32_windows::{focus_window, get_cached_running_apps};

#[cfg(windows)]
use windows::{
    core::w,
    Win32::{
        Foundation::{HWND, LPARAM, WPARAM},
        Media::Audio::{
            eConsole, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator,
            MMDeviceEnumerator,
        },
        System::{
            Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
            Power::{GetSystemPowerStatus, SetSuspendState, SYSTEM_POWER_STATUS},
            Registry::{
                RegCloseKey, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
                HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_DWORD,
            },
            Shutdown::LockWorkStation,
        },
        UI::{
            Input::KeyboardAndMouse::{
                SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
                VIRTUAL_KEY, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
                VK_MEDIA_STOP,
            },
            WindowsAndMessaging::{
                SendMessageTimeoutW, HWND_BROADCAST, SMTO_ABORTIFHUNG, WM_SETTINGCHANGE,
            },
        },
    },
};

#[cfg(windows)]
extern "system" {
    fn OpenClipboard(hWndNewOwner: *mut std::ffi::c_void) -> i32;
    fn CloseClipboard() -> i32;
    fn GetClipboardData(uFormat: u32) -> *mut std::ffi::c_void;
    fn GlobalLock(hMem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
    fn GlobalUnlock(hMem: *mut std::ffi::c_void) -> i32;
}

static SYSINFO: OnceLock<Mutex<System>> = OnceLock::new();
static NETWORKS: OnceLock<Mutex<(Networks, Instant)>> = OnceLock::new();
static BRIGHTNESS_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static CACHED_BRIGHTNESS: AtomicU32 = AtomicU32::new(80);
static PENDING_BRIGHTNESS: AtomicU32 = AtomicU32::new(u32::MAX);
static BRIGHTNESS_WORKER_RUNNING: AtomicBool = AtomicBool::new(false);
static CLIPBOARD_HISTORY: OnceLock<Mutex<Vec<String>>> = OnceLock::new();
static RICH_MEDIA_CACHE: OnceLock<Mutex<(Option<MediaInfo>, Instant)>> = OnceLock::new();
static MEDIA_FETCH_RUNNING: AtomicBool = AtomicBool::new(false);
static ALBUM_ART_CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();

fn album_art_cache() -> &'static Mutex<HashMap<String, Option<String>>> {
    ALBUM_ART_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn sysinfo_store() -> &'static Mutex<System> {
    SYSINFO.get_or_init(|| {
        let mut s = System::new();
        s.refresh_cpu_usage();
        s.refresh_memory();
        Mutex::new(s)
    })
}

fn networks_store() -> &'static Mutex<(Networks, Instant)> {
    NETWORKS.get_or_init(|| Mutex::new((Networks::new_with_refreshed_list(), Instant::now())))
}

fn brightness_lock() -> &'static Mutex<()> {
    BRIGHTNESS_LOCK.get_or_init(|| Mutex::new(()))
}

fn clipboard_store() -> &'static Mutex<Vec<String>> {
    CLIPBOARD_HISTORY.get_or_init(|| Mutex::new(Vec::new()))
}

fn rich_media_store() -> &'static Mutex<(Option<MediaInfo>, Instant)> {
    RICH_MEDIA_CACHE.get_or_init(|| Mutex::new((None, Instant::now() - Duration::from_secs(60))))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemStatus {
    pub volume: u32,
    pub muted: bool,
    pub brightness: u32,
    pub battery_percent: Option<u8>,
    pub battery_charging: bool,
    pub wifi_enabled: bool,
    pub bluetooth_enabled: bool,
    pub dark_mode: bool,
    pub dnd_enabled: bool,
    pub cpu_percent: f32,
    pub ram_percent: f32,
    pub net_down_kbps: f32,
    pub net_up_kbps: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaInfo {
    pub active: bool,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub source_app: String,
    pub is_playing: bool,
    pub position_secs: u64,
    pub duration_secs: u64,
    pub thumbnail_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioOutputDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub device_type: String, // "monitor" | "headset" | "speakers" | "digital" | "virtual"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiNetwork {
    pub ssid: String,
    pub signal: u32,
    pub security: String,
    pub band: String,
    pub connected: bool,
    pub saved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiDetails {
    pub interface_name: String,
    pub enabled: bool,
    pub connected_ssid: Option<String>,
    pub signal: u32,
    pub band: String,
    pub speed_mbps: String,
    pub networks: Vec<WifiNetwork>,
}

#[cfg(windows)]
unsafe fn with_audio_endpoint<T, F: FnOnce(&IAudioEndpointVolume) -> Result<T, String>>(
    f: F,
) -> Result<T, String> {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let enumerator: IMMDeviceEnumerator =
        CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
    let device = enumerator
        .GetDefaultAudioEndpoint(eRender, eConsole)
        .map_err(|e| e.to_string())?;
    let endpoint: IAudioEndpointVolume = device
        .Activate(CLSCTX_ALL, None)
        .map_err(|e| e.to_string())?;
    f(&endpoint)
}

pub fn get_volume() -> (u32, bool) {
    #[cfg(windows)]
    unsafe {
        with_audio_endpoint(|ep| {
            let level = ep.GetMasterVolumeLevelScalar().map_err(|e| e.to_string())?;
            let muted = ep.GetMute().map_err(|e| e.to_string())?.as_bool();
            Ok(((level * 100.0).round().clamp(0.0, 100.0) as u32, muted))
        })
        .unwrap_or((50, false))
    }
    #[cfg(not(windows))]
    (50, false)
}

pub fn set_volume(percent: u32) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        let scalar = (percent.min(100) as f32) / 100.0;
        with_audio_endpoint(|ep| {
            ep.SetMasterVolumeLevelScalar(scalar, std::ptr::null())
                .map_err(|e| e.to_string())?;
            if percent > 0 {
                let _ = ep.SetMute(false, std::ptr::null());
            }
            Ok(())
        })
    }
    #[cfg(not(windows))]
    {
        let _ = percent;
        Ok(())
    }
}

pub fn toggle_mute() -> Result<bool, String> {
    #[cfg(windows)]
    unsafe {
        with_audio_endpoint(|ep| {
            let muted = ep.GetMute().map_err(|e| e.to_string())?.as_bool();
            ep.SetMute(!muted, std::ptr::null())
                .map_err(|e| e.to_string())?;
            Ok(!muted)
        })
    }
    #[cfg(not(windows))]
    Ok(false)
}

fn classify_audio_device(name: &str) -> String {
    let lower = name.to_lowercase();
    if lower.contains("headset")
        || lower.contains("headphone")
        || lower.contains("earphone")
        || lower.contains("airpods")
        || lower.contains("buds")
        || lower.contains("void")
        || lower.contains("hyperx")
        || lower.contains("arctis")
    {
        "headset".to_string()
    } else if lower.contains("cable")
        || lower.contains("virtual")
        || lower.contains("voicemeeter")
        || lower.contains("steam streaming")
        || lower.contains("vb-audio")
    {
        "virtual".to_string()
    } else if lower.contains("s/pdif") || lower.contains("digital") || lower.contains("optical") {
        "digital".to_string()
    } else if lower.contains("nvidia")
        || lower.contains("amd high definition")
        || lower.contains("hdmi")
        || lower.contains("displayport")
        || lower.contains("ultrawide")
        || lower.contains("monitor")
        || lower.contains("lg ")
        || lower.contains("samsung")
        || lower.contains("asus")
        || lower.contains("dell")
    {
        "monitor".to_string()
    } else {
        "speakers".to_string()
    }
}

pub fn list_audio_output_devices() -> Vec<AudioOutputDevice> {
    #[cfg(windows)]
    {
        let script = r#"
$code = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class GlassAudioEnum {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  class MMDeviceEnumeratorComObject {}

  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IMMDeviceCollection ppDevices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
  }

  [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection {
    int GetCount(out uint pcDevices);
    int Item(uint nDevice, out IMMDevice ppDevice);
  }

  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    int OpenPropertyStore(int stgmAccess, out IPropertyStore ppProperties);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
    int GetState(out int pdwState);
  }

  [StructLayout(LayoutKind.Sequential)]
  struct PROPERTYKEY { public Guid fmtid; public uint pid; }

  [StructLayout(LayoutKind.Sequential)]
  struct PROPVARIANT { public ushort vt; public ushort r1, r2, r3; public IntPtr val; public IntPtr val2; }

  [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    int GetCount(out uint cProps);
    int GetAt(uint iProp, out PROPERTYKEY pkey);
    int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
  }

  public static string List() {
    var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
    IMMDevice defDev;
    string defId = "";
    if (enumerator.GetDefaultAudioEndpoint(0, 0, out defDev) == 0 && defDev != null) {
      defDev.GetId(out defId);
    }
    IMMDeviceCollection col;
    if (enumerator.EnumAudioEndpoints(0, 1, out col) != 0 || col == null) return "";
    uint count;
    col.GetCount(out count);
    var pkey = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
    var lines = new List<string>();
    for (uint i = 0; i < count; i++) {
      IMMDevice dev;
      col.Item(i, out dev);
      string id;
      dev.GetId(out id);
      IPropertyStore store;
      dev.OpenPropertyStore(0, out store);
      PROPVARIANT pv;
      store.GetValue(ref pkey, out pv);
      string name = (pv.vt == 31 && pv.val != IntPtr.Zero) ? Marshal.PtrToStringUni(pv.val) : id;
      lines.Add((id == defId ? "1" : "0") + "|" + id + "|" + name);
    }
    return string.Join("\n", lines);
  }
}
'@
Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue
[GlassAudioEnum]::List()
"#;
        let mut devices = Vec::new();
        if let Some(out) = run_powershell_encoded(script) {
            if out.status.success() {
                let txt = String::from_utf8_lossy(&out.stdout);
                for line in txt.lines() {
                    let parts: Vec<&str> = line.trim().splitn(3, '|').collect();
                    if parts.len() == 3 {
                        let is_default = parts[0] == "1";
                        let id = parts[1].trim().to_string();
                        let name = parts[2].trim().to_string();
                        if !id.is_empty() && !name.is_empty() {
                            devices.push(AudioOutputDevice {
                                device_type: classify_audio_device(&name),
                                id,
                                name,
                                is_default,
                            });
                        }
                    }
                }
            }
        }
        devices.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
        return devices;
    }
    #[cfg(not(windows))]
    Vec::new()
}

pub fn set_default_audio_device(device_id: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        let escaped = device_id.replace('\'', "''");
        let script = format!(
            r#"
$code = @'
using System;
using System.Runtime.InteropServices;

public class GlassPolicySwitch {{
  [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")]
  class PolicyConfigClient {{}}

  [Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPolicyConfig {{
    int GetMixFormat(string pszDeviceName, IntPtr ppFormat);
    int GetDeviceFormat(string pszDeviceName, bool bDefault, IntPtr ppFormat);
    int ResetDeviceFormat(string pszDeviceName);
    int SetDeviceFormat(string pszDeviceName, IntPtr pEndpointFormat, IntPtr MixFormat);
    int GetProcessingPeriod(string pszDeviceName, bool bDefault, IntPtr pmftDefaultPeriod, IntPtr pmftMinimumPeriod);
    int SetProcessingPeriod(string pszDeviceName, IntPtr pmftPeriod);
    int GetShareMode(string pszDeviceName, IntPtr pMode);
    int SetShareMode(string pszDeviceName, IntPtr mode);
    int GetPropertyValue(string pszDeviceName, bool bFxStore, IntPtr key, IntPtr pv);
    int SetPropertyValue(string pszDeviceName, bool bFxStore, IntPtr key, IntPtr pv);
    int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, int role);
    int SetEndpointVisibility(string pszDeviceName, bool bVisible);
  }}

  public static int SetDefault(string id) {{
    var pc = (IPolicyConfig)new PolicyConfigClient();
    int r0 = pc.SetDefaultEndpoint(id, 0);
    int r1 = pc.SetDefaultEndpoint(id, 1);
    int r2 = pc.SetDefaultEndpoint(id, 2);
    return r0 | r1 | r2;
  }}
}}
'@
Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue
$hr = [GlassPolicySwitch]::SetDefault('{0}')
if ($hr -ne 0) {{ exit 1 }}
"#,
            escaped
        );
        let out = run_powershell_encoded(&script)
            .ok_or_else(|| "Failed to invoke audio switcher".to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err("Windows declined changing default audio output device.".to_string())
        }
    }
    #[cfg(not(windows))]
    {
        let _ = device_id;
        Ok(())
    }
}

pub fn get_brightness() -> u32 {
    CACHED_BRIGHTNESS.load(Ordering::Relaxed)
}

pub fn set_brightness(percent: u32) -> Result<(), String> {
    let clamped = percent.min(100);
    CACHED_BRIGHTNESS.store(clamped, Ordering::Relaxed);
    PENDING_BRIGHTNESS.store(clamped, Ordering::SeqCst);

    if BRIGHTNESS_WORKER_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }

    std::thread::spawn(|| {
        let _guard = brightness_lock().lock();
        loop {
            let target = PENDING_BRIGHTNESS.swap(u32::MAX, Ordering::SeqCst);
            if target == u32::MAX {
                break;
            }
            apply_brightness_isolated(target);
        }
        BRIGHTNESS_WORKER_RUNNING.store(false, Ordering::SeqCst);
    });

    Ok(())
}

#[cfg(windows)]
fn run_powershell_encoded(script: &str) -> Option<std::process::Output> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let utf16_bytes: Vec<u8> = script
        .encode_utf16()
        .flat_map(|u| u.to_le_bytes())
        .collect();
    let encoded = STANDARD.encode(utf16_bytes);
    Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-EncodedCommand",
            &encoded,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()
}

#[cfg(windows)]
fn apply_brightness_isolated(percent: u32) {
    let script = format!(
        r#"
$val = {0}
$m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction SilentlyContinue | Select-Object -First 1
if ($m) {{
  Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{{Timeout=1; Brightness=$val}} -ErrorAction SilentlyContinue | Out-Null
  exit 0
}}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class DdcHelper {{
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct PHYSICAL_MONITOR {{
    public IntPtr hPhysicalMonitor;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
    public string szPhysicalMonitorDescription;
  }}
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT {{ public int X; public int Y; }}
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);
  [DllImport("dxva2.dll", SetLastError=true)] public static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, out uint pdwNumberOfPhysicalMonitors);
  [DllImport("dxva2.dll", SetLastError=true)] public static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, uint dwPhysicalMonitorArraySize, [Out] PHYSICAL_MONITOR[] pPhysicalMonitorArray);
  [DllImport("dxva2.dll", SetLastError=true)] public static extern bool DestroyPhysicalMonitors(uint dwPhysicalMonitorArraySize, [In] PHYSICAL_MONITOR[] pPhysicalMonitorArray);
  [DllImport("dxva2.dll", SetLastError=true)] public static extern bool SetVCPFeature(IntPtr hMonitor, byte bVCPCode, uint dwNewValue);
  public static void SetAll(uint v) {{
    IntPtr hmon = MonitorFromPoint(new POINT {{ X = 0, Y = 0 }}, 1);
    uint count = 0;
    if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hmon, out count) || count == 0) return;
    var mons = new PHYSICAL_MONITOR[count];
    if (!GetPhysicalMonitorsFromHMONITOR(hmon, count, mons)) return;
    try {{
      foreach (var mon in mons) {{ SetVCPFeature(mon.hPhysicalMonitor, 0x10, v); }}
    }} finally {{
      DestroyPhysicalMonitors(count, mons);
    }}
  }}
}}
'@ -ErrorAction SilentlyContinue
try {{ [DdcHelper]::SetAll([uint32]$val) }} catch {{}}
"#,
        percent
    );

    let _ = run_powershell_encoded(&script);
}

#[cfg(not(windows))]
fn apply_brightness_isolated(_percent: u32) {}

pub fn get_battery_status() -> (Option<u8>, bool) {
    #[cfg(windows)]
    unsafe {
        let mut status = SYSTEM_POWER_STATUS::default();
        if GetSystemPowerStatus(&mut status).is_ok() {
            let pct = if status.BatteryLifePercent <= 100 {
                Some(status.BatteryLifePercent)
            } else {
                None
            };
            let charging = status.ACLineStatus == 1 || (status.BatteryFlag & 8) != 0;
            return (pct, charging);
        }
    }
    (None, true)
}

pub fn get_cpu_ram() -> (f32, f32) {
    if let Ok(mut s) = sysinfo_store().lock() {
        s.refresh_cpu_usage();
        s.refresh_memory();
        let cpu = s.global_cpu_usage();
        let total = s.total_memory().max(1) as f32;
        let used = s.used_memory() as f32;
        return (cpu, (used / total) * 100.0);
    }
    (0.0, 0.0)
}

pub fn get_net_speed_kbps() -> (f32, f32) {
    if let Ok(mut guard) = networks_store().lock() {
        let elapsed = guard.1.elapsed().as_secs_f32().max(0.25);
        guard.0.refresh(true);
        guard.1 = Instant::now();
        let mut rx: u64 = 0;
        let mut tx: u64 = 0;
        for (_, net) in guard.0.iter() {
            rx = rx.saturating_add(net.received());
            tx = tx.saturating_add(net.transmitted());
        }
        return ((rx as f32 / 1024.0) / elapsed, (tx as f32 / 1024.0) / elapsed);
    }
    (0.0, 0.0)
}

/// Polls Windows clipboard safely (CF_UNICODETEXT) and stores the last 15 unique text copies in memory.
pub fn poll_clipboard_history() {
    #[cfg(windows)]
    unsafe {
        const CF_UNICODETEXT: u32 = 13;
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return;
        }
        let h_data = GetClipboardData(CF_UNICODETEXT);
        let mut captured: Option<String> = None;
        if !h_data.is_null() {
            let ptr = GlobalLock(h_data) as *const u16;
            if !ptr.is_null() {
                let mut len = 0usize;
                while len < 4096 && *ptr.add(len) != 0 {
                    len += 1;
                }
                let slice = std::slice::from_raw_parts(ptr, len);
                let text = String::from_utf16_lossy(slice).trim().to_string();
                if !text.is_empty() {
                    captured = Some(text);
                }
                GlobalUnlock(h_data);
            }
        }
        CloseClipboard();

        if let Some(txt) = captured {
            if let Ok(mut hist) = clipboard_store().lock() {
                if hist.first().map(|s| s.as_str()) != Some(txt.as_str()) {
                    hist.retain(|s| s != &txt);
                    hist.insert(0, txt);
                    if hist.len() > 15 {
                        hist.truncate(15);
                    }
                }
            }
        }
    }
}

pub fn get_clipboard_history() -> Vec<String> {
    clipboard_store()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

pub fn clear_clipboard_history() {
    if let Ok(mut g) = clipboard_store().lock() {
        g.clear();
    }
}

pub fn notes_file_path() -> PathBuf {
    let dir = dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("GlassTop");
    let _ = fs::create_dir_all(&dir);
    dir.join("quick_notes.txt")
}

pub fn load_quick_notes() -> String {
    fs::read_to_string(notes_file_path()).unwrap_or_default()
}

pub fn save_quick_notes(content: &str) -> Result<(), String> {
    fs::write(notes_file_path(), content).map_err(|e| e.to_string())
}

pub fn quick_clean_memory() -> Result<String, String> {
    #[cfg(windows)]
    {
        let _ = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "[System.GC]::Collect(); Clear-RecycleBin -Force -ErrorAction SilentlyContinue",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
    Ok("Triggered memory cleanup & Recycle Bin trim".to_string())
}

pub fn get_wifi_details() -> WifiDetails {
    #[cfg(windows)]
    {
        let run_netsh = |args: &[&str]| -> String {
            Command::new("netsh")
                .args(args)
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
                .unwrap_or_default()
        };

        let iface_out = run_netsh(&["wlan", "show", "interfaces"]);
        let mut interface_name = "Wi-Fi".to_string();
        let mut connected_ssid: Option<String> = None;
        let mut connected_signal: u32 = 0;
        let mut connected_band = String::new();
        let mut speed_mbps = String::new();
        let mut is_connected = false;
        let mut radio_on = !iface_out.contains("There is no wireless interface");

        for line in iface_out.lines() {
            let trimmed = line.trim();
            if let Some((k, v)) = trimmed.split_once(':') {
                let key = k.trim().to_lowercase();
                let val = v.trim();
                match key.as_str() {
                    "name" => {
                        if !val.is_empty() {
                            interface_name = val.to_string();
                        }
                    }
                    "state" => {
                        is_connected = val.eq_ignore_ascii_case("connected");
                        if val.to_lowercase().contains("disconnected") {
                            radio_on = true;
                        }
                    }
                    "radio status" => {
                        if val.to_lowercase().contains("off") {
                            radio_on = false;
                        }
                    }
                    "ssid" => {
                        if is_connected && !val.is_empty() {
                            connected_ssid = Some(val.to_string());
                        }
                    }
                    "signal" => {
                        connected_signal = val.trim_end_matches('%').trim().parse().unwrap_or(0);
                    }
                    "band" => connected_band = val.to_string(),
                    "receive rate (mbps)" => speed_mbps = format!("{} Mbps", val),
                    _ => {}
                }
            }
        }

        let profiles_out = run_netsh(&["wlan", "show", "profiles"]);
        let mut saved_set: HashSet<String> = HashSet::new();
        for line in profiles_out.lines() {
            if let Some((_, v)) = line.split_once(':') {
                let name = v.trim();
                if !name.is_empty() && line.to_lowercase().contains("profile") {
                    saved_set.insert(name.to_string());
                }
            }
        }

        let nets_out = run_netsh(&["wlan", "show", "networks", "mode=bssid"]);
        let mut networks: Vec<WifiNetwork> = Vec::new();
        let mut cur_ssid = String::new();
        let mut cur_auth = "Open".to_string();
        let mut cur_signal: u32 = 0;
        let mut cur_band = String::new();

        let flush = |networks: &mut Vec<WifiNetwork>,
                     ssid: &mut String,
                     auth: &mut String,
                     sig: &mut u32,
                     band: &mut String| {
            let s = ssid.trim().to_string();
            if !s.is_empty() {
                if let Some(existing) = networks.iter_mut().find(|n| n.ssid == s) {
                    if *sig > existing.signal {
                        existing.signal = *sig;
                    }
                    if existing.band.is_empty() && !band.is_empty() {
                        existing.band = band.clone();
                    }
                } else {
                    let is_conn = connected_ssid.as_deref() == Some(s.as_str());
                    let is_saved = saved_set.contains(&s);
                    networks.push(WifiNetwork {
                        ssid: s,
                        signal: *sig,
                        security: auth.clone(),
                        band: band.clone(),
                        connected: is_conn,
                        saved: is_saved,
                    });
                }
            }
            ssid.clear();
            *auth = "Open".to_string();
            *sig = 0;
            band.clear();
        };

        for line in nets_out.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with("SSID ") {
                flush(&mut networks, &mut cur_ssid, &mut cur_auth, &mut cur_signal, &mut cur_band);
                if let Some((_, v)) = trimmed.split_once(':') {
                    cur_ssid = v.trim().to_string();
                }
            } else if let Some((k, v)) = trimmed.split_once(':') {
                let key = k.trim().to_lowercase();
                let val = v.trim();
                match key.as_str() {
                    "authentication" => cur_auth = val.to_string(),
                    "signal" => {
                        let parsed = val.trim_end_matches('%').trim().parse().unwrap_or(0);
                        if parsed > cur_signal {
                            cur_signal = parsed;
                        }
                    }
                    "band" => {
                        if cur_band.is_empty() {
                            cur_band = val.to_string();
                        }
                    }
                    _ => {}
                }
            }
        }
        flush(&mut networks, &mut cur_ssid, &mut cur_auth, &mut cur_signal, &mut cur_band);

        if let Some(ref conn) = connected_ssid {
            if !networks.iter().any(|n| &n.ssid == conn) {
                networks.push(WifiNetwork {
                    ssid: conn.clone(),
                    signal: connected_signal,
                    security: "Secured".to_string(),
                    band: connected_band.clone(),
                    connected: true,
                    saved: true,
                });
            }
        }

        for saved_name in &saved_set {
            if !networks.iter().any(|n| &n.ssid == saved_name) {
                networks.push(WifiNetwork {
                    ssid: saved_name.clone(),
                    signal: 0,
                    security: "Saved Profile".to_string(),
                    band: String::new(),
                    connected: false,
                    saved: true,
                });
            }
        }

        networks.sort_by(|a, b| {
            b.connected
                .cmp(&a.connected)
                .then_with(|| (b.signal > 0).cmp(&(a.signal > 0)))
                .then_with(|| b.signal.cmp(&a.signal))
                .then_with(|| a.ssid.cmp(&b.ssid))
        });

        WifiDetails {
            interface_name,
            enabled: radio_on || is_connected,
            connected_ssid,
            signal: connected_signal,
            band: connected_band,
            speed_mbps,
            networks,
        }
    }
    #[cfg(not(windows))]
    WifiDetails {
        interface_name: "Wi-Fi".to_string(),
        enabled: true,
        connected_ssid: None,
        signal: 0,
        band: String::new(),
        speed_mbps: String::new(),
        networks: Vec::new(),
    }
}

pub fn connect_wifi_network(ssid: &str, password: Option<&str>) -> Result<String, String> {
    #[cfg(windows)]
    {
        if let Some(pw) = password {
            if !pw.is_empty() {
                let esc = |s: &str| {
                    s.replace('&', "&amp;")
                        .replace('<', "&lt;")
                        .replace('>', "&gt;")
                        .replace('"', "&quot;")
                        .replace('\'', "&apos;")
                };
                let xml = format!(
                    r#"<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>{0}</name>
  <SSIDConfig><SSID><name>{0}</name></SSID></SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM><security><authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption><sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>{1}</keyMaterial></sharedKey></security></MSM>
</WLANProfile>"#,
                    esc(ssid),
                    esc(pw)
                );
                let tmp = std::env::temp_dir().join("glasstop_wifi_profile.xml");
                fs::write(&tmp, xml).map_err(|e| e.to_string())?;
                let arg = format!("filename={}", tmp.to_string_lossy());
                let _ = Command::new("netsh")
                    .args(["wlan", "add", "profile", &arg])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output();
                let _ = fs::remove_file(&tmp);
            }
        }

        let name_arg = format!("name={}", ssid);
        let ssid_arg = format!("ssid={}", ssid);
        let output = Command::new("netsh")
            .args(["wlan", "connect", &name_arg, &ssid_arg])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;

        let out_str = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if output.status.success() {
            Ok(out_str)
        } else {
            Err(if out_str.is_empty() {
                "Could not connect — check password or saved profile.".to_string()
            } else {
                out_str
            })
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (ssid, password);
        Ok("Connected".to_string())
    }
}

pub fn disconnect_wifi() -> Result<(), String> {
    #[cfg(windows)]
    {
        let _ = Command::new("netsh")
            .args(["wlan", "disconnect"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    Ok(())
}

pub fn toggle_radio(kind_str: &str) -> Result<bool, String> {
    #[cfg(windows)]
    {
        let uri = if kind_str == "wifi" {
            "ms-settings:network-wifi"
        } else {
            "ms-settings:bluetooth"
        };
        let _ = open_uri(uri);
        Ok(true)
    }
    #[cfg(not(windows))]
    {
        let _ = kind_str;
        Ok(false)
    }
}

pub fn is_dark_mode() -> bool {
    #[cfg(windows)]
    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            0,
            KEY_READ,
            &mut hkey,
        )
        .is_ok()
        {
            let mut val: u32 = 0;
            let mut size = std::mem::size_of::<u32>() as u32;
            let ok = RegQueryValueExW(
                hkey,
                w!("AppsUseLightTheme"),
                None,
                None,
                Some(&mut val as *mut u32 as *mut u8),
                Some(&mut size),
            )
            .is_ok();
            let _ = RegCloseKey(hkey);
            if ok {
                return val == 0;
            }
        }
    }
    true
}

pub fn set_dark_mode(dark: bool) -> Result<bool, String> {
    #[cfg(windows)]
    unsafe {
        let mut hkey = HKEY::default();
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            0,
            KEY_WRITE,
            &mut hkey,
        )
        .ok()
        .map_err(|e| e.to_string())?;

        let light_val: u32 = if dark { 0 } else { 1 };
        let bytes = light_val.to_le_bytes();
        let _ = RegSetValueExW(hkey, w!("AppsUseLightTheme"), 0, REG_DWORD, Some(&bytes));
        let _ = RegSetValueExW(hkey, w!("SystemUsesLightTheme"), 0, REG_DWORD, Some(&bytes));
        let _ = RegCloseKey(hkey);

        let param: Vec<u16> = "ImmersiveColorSet\0".encode_utf16().collect();
        let _ = SendMessageTimeoutW(
            HWND_BROADCAST,
            WM_SETTINGCHANGE,
            WPARAM(0),
            LPARAM(param.as_ptr() as isize),
            SMTO_ABORTIFHUNG,
            200,
            None,
        );
        Ok(dark)
    }
    #[cfg(not(windows))]
    Ok(dark)
}

pub fn is_dnd_enabled() -> bool {
    #[cfg(windows)]
    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings"),
            0,
            KEY_READ,
            &mut hkey,
        )
        .is_ok()
        {
            let mut val: u32 = 0;
            let mut size = std::mem::size_of::<u32>() as u32;
            let ok = RegQueryValueExW(
                hkey,
                w!("NOC_GLOBAL_SETTING_TOASTS_ENABLED"),
                None,
                None,
                Some(&mut val as *mut u32 as *mut u8),
                Some(&mut size),
            )
            .is_ok();
            let _ = RegCloseKey(hkey);
            if ok {
                return val == 0;
            }
        }
    }
    false
}

pub fn toggle_dnd() -> Result<bool, String> {
    #[cfg(windows)]
    unsafe {
        let current_dnd = is_dnd_enabled();
        let next_dnd = !current_dnd;
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings"),
            0,
            KEY_WRITE,
            &mut hkey,
        )
        .is_ok()
        {
            let toasts_enabled: u32 = if next_dnd { 0 } else { 1 };
            let bytes = toasts_enabled.to_le_bytes();
            let _ = RegSetValueExW(
                hkey,
                w!("NOC_GLOBAL_SETTING_TOASTS_ENABLED"),
                0,
                REG_DWORD,
                Some(&bytes),
            );
            let _ = RegCloseKey(hkey);
            return Ok(next_dnd);
        }
        let _ = open_uri("ms-settings:quiethours");
        Ok(next_dnd)
    }
    #[cfg(not(windows))]
    Ok(false)
}

pub fn get_system_status() -> SystemStatus {
    let (volume, muted) = get_volume();
    let brightness = get_brightness();
    let (battery_percent, battery_charging) = get_battery_status();
    let dark_mode = is_dark_mode();
    let dnd_enabled = is_dnd_enabled();
    let (cpu_percent, ram_percent) = get_cpu_ram();
    let (net_down_kbps, net_up_kbps) = get_net_speed_kbps();

    SystemStatus {
        volume,
        muted,
        brightness,
        battery_percent,
        battery_charging,
        wifi_enabled: true,
        bluetooth_enabled: true,
        dark_mode,
        dnd_enabled,
        cpu_percent,
        ram_percent,
        net_down_kbps,
        net_up_kbps,
    }
}

pub fn get_full_system_status() -> SystemStatus {
    let mut s = get_system_status();
    let wifi = get_wifi_details();
    s.wifi_enabled = wifi.enabled;
    s
}

/// Cached HD album art fallback via iTunes Search API when GSMTC omits a thumbnail.
fn lookup_hd_album_art(title: &str, artist: &str) -> Option<String> {
    let clean_t = title.trim();
    let clean_a = artist.trim();
    if clean_t.is_empty() {
        return None;
    }
    let cache_key = format!("{}|{}", clean_t.to_lowercase(), clean_a.to_lowercase());
    if let Ok(guard) = album_art_cache().lock() {
        if let Some(cached) = guard.get(&cache_key) {
            return cached.clone();
        }
    }

    let raw_term = if clean_a.is_empty() {
        clean_t.to_string()
    } else {
        format!("{} {}", clean_t, clean_a)
    };
    let mut encoded = String::new();
    for b in raw_term.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => {
                encoded.push(b as char);
            }
            b' ' => encoded.push('+'),
            _ => encoded.push_str(&format!("%{:02X}", b)),
        }
    }

    let url = format!(
        "https://itunes.apple.com/search?term={}&media=music&limit=1",
        encoded
    );
    let mut cmd = Command::new("curl.exe");
    cmd.args(["-4", "-sL", "--max-time", "5", &url]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut found_url: Option<String> = None;
    if let Ok(out) = cmd.output() {
        if out.status.success() {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
                if let Some(art) = val
                    .get("results")
                    .and_then(|r| r.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|item| item.get("artworkUrl100"))
                    .and_then(|v| v.as_str())
                {
                    found_url = Some(art.replace("100x100bb", "600x600bb"));
                }
            }
        }
    }

    if let Ok(mut guard) = album_art_cache().lock() {
        if guard.len() > 80 {
            guard.clear();
        }
        guard.insert(cache_key, found_url.clone());
    }
    found_url
}

/// Triggers an isolated out-of-process PowerShell GSMTC metadata refresh (Title, Artist, Album, Status, Timeline, Album Art)
/// so GlassTop gets rich album artwork & timestamps with ZERO risk of crashing glasstop.exe!
#[cfg(windows)]
fn trigger_isolated_gsmtc_refresh() {
    if MEDIA_FETCH_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    std::thread::spawn(|| {
        let script = r#"
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  Function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(2000) | Out-Null
    $netTask.Result
  }
  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
  [Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  $sess = $mgr.GetCurrentSession()
  if (-not $sess) { exit 0 }
  $props = Await ($sess.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $pb = $sess.GetPlaybackInfo()
  $tl = $sess.GetTimelineProperties()
  $thumbB64 = ""
  if ($props.Thumbnail) {
    try {
      $stream = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
      if ($stream -and $stream.Size -gt 0 -and $stream.Size -lt 2500000) {
        $netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream.GetInputStreamAt(0))
        $ms = New-Object System.IO.MemoryStream
        $netStream.CopyTo($ms)
        $bytes = $ms.ToArray()
        $ms.Dispose()
        $netStream.Dispose()
        if ($bytes.Length -gt 64) {
          $ct = [string]$stream.ContentType
          if ([string]::IsNullOrWhiteSpace($ct)) { $ct = "image/jpeg" }
          $thumbB64 = "data:" + $ct + ";base64," + [Convert]::ToBase64String($bytes)
        }
      }
    } catch {}
  }
  $obj = @{
    active = $true
    title = [string]$props.Title
    artist = [string]$props.Artist
    album = [string]$props.AlbumTitle
    source_app = [string]$sess.SourceAppUserModelId
    is_playing = ($pb.PlaybackStatus.ToString() -eq "Playing")
    position_secs = [uint64][Math]::Max(0, $tl.Position.TotalSeconds)
    duration_secs = [uint64][Math]::Max(0, $tl.EndTime.TotalSeconds)
    thumbnail_base64 = if ($thumbB64) { $thumbB64 } else { $null }
  }
  $obj | ConvertTo-Json -Compress
} catch {}
"#;
        if let Some(out) = run_powershell_encoded(script) {
            if out.status.success() {
                let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if let Ok(mut info) = serde_json::from_str::<MediaInfo>(&txt) {
                    // Clean up source_app display name (e.g. "SpotifyAB.SpotifyMusic_..." -> "Spotify")
                    let lower = info.source_app.to_lowercase();
                    info.source_app = if lower.contains("spotify") {
                        "Spotify".to_string()
                    } else if lower.contains("chrome") {
                        "Google Chrome".to_string()
                    } else if lower.contains("msedge") || lower.contains("edge") {
                        "Microsoft Edge".to_string()
                    } else if lower.contains("firefox") {
                        "Firefox".to_string()
                    } else if lower.contains("applemusic") {
                        "Apple Music".to_string()
                    } else if lower.contains("vlc") {
                        "VLC".to_string()
                    } else if info.source_app.is_empty() {
                        "Media".to_string()
                    } else {
                        info.source_app
                            .split('.')
                            .next()
                            .unwrap_or("Media")
                            .to_string()
                    };
                    // Fallback to cached HD iTunes artwork if GSMTC thumbnail was missing
                    if info
                        .thumbnail_base64
                        .as_deref()
                        .map(|s| s.is_empty())
                        .unwrap_or(true)
                        && !info.title.is_empty()
                    {
                        info.thumbnail_base64 = lookup_hd_album_art(&info.title, &info.artist);
                    }
                    if let Ok(mut guard) = rich_media_store().lock() {
                        *guard = (Some(info), Instant::now());
                    }
                }
            }
        }
        MEDIA_FETCH_RUNNING.store(false, Ordering::SeqCst);
    });
}

/// Returns rich media info immediately (using cached isolated GSMTC metadata + instant Win32 Spotify/YouTube fallback).
pub fn get_media_info() -> MediaInfo {
    #[cfg(windows)]
    {
        let needs_refresh = rich_media_store()
            .lock()
            .map(|g| g.1.elapsed() >= Duration::from_secs(4))
            .unwrap_or(true);
        if needs_refresh {
            trigger_isolated_gsmtc_refresh();
        }
        if let Ok(guard) = rich_media_store().lock() {
            if let Some(ref cached) = guard.0 {
                if cached.active && !cached.title.is_empty() {
                    return cached.clone();
                }
            }
        }
    }

    // Instant Win32 fallback (Spotify / YouTube window titles)
    let apps = get_cached_running_apps();
    for app in &apps {
        if app.exe_path.to_lowercase().ends_with("spotify.exe") {
            let title_raw = app.titles.first().cloned().unwrap_or_default();
            let paused_titles = ["spotify", "spotify free", "spotify premium"];
            let is_paused =
                paused_titles.contains(&title_raw.to_lowercase().as_str()) || title_raw.is_empty();
            if !is_paused {
                if let Some((artist, track)) = title_raw.split_once(" - ") {
                    return MediaInfo {
                        active: true,
                        title: track.trim().to_string(),
                        artist: artist.trim().to_string(),
                        album: "Spotify".to_string(),
                        source_app: "Spotify".to_string(),
                        is_playing: true,
                        position_secs: 0,
                        duration_secs: 0,
                        thumbnail_base64: app.icon_base64.clone(),
                    };
                }
            } else {
                return MediaInfo {
                    active: true,
                    title: "Spotify".to_string(),
                    artist: "Paused".to_string(),
                    album: String::new(),
                    source_app: "Spotify".to_string(),
                    is_playing: false,
                    position_secs: 0,
                    duration_secs: 0,
                    thumbnail_base64: app.icon_base64.clone(),
                };
            }
        }
    }

    for app in &apps {
        for t in &app.titles {
            if t.contains(" - YouTube") {
                let clean = t.split(" - YouTube").next().unwrap_or(t).trim().to_string();
                if !clean.is_empty() && clean != "YouTube" {
                    return MediaInfo {
                        active: true,
                        title: clean,
                        artist: "YouTube".to_string(),
                        album: app.app_name.clone(),
                        source_app: "YouTube".to_string(),
                        is_playing: true,
                        position_secs: 0,
                        duration_secs: 0,
                        thumbnail_base64: app.icon_base64.clone(),
                    };
                }
            }
        }
    }

    MediaInfo {
        active: false,
        title: "Not Playing".to_string(),
        artist: String::new(),
        album: String::new(),
        source_app: String::new(),
        is_playing: false,
        position_secs: 0,
        duration_secs: 0,
        thumbnail_base64: None,
    }
}

pub fn focus_active_media_app() -> Result<(), String> {
    let apps = get_cached_running_apps();
    for needle in ["spotify.exe", "applemusic", "vlc.exe", "chrome.exe", "msedge.exe"] {
        if let Some(app) = apps.iter().find(|a| a.exe_path.to_lowercase().contains(needle)) {
            if let Some(&hwnd) = app.hwnds.first() {
                return focus_window(hwnd);
            }
        }
    }
    Ok(())
}

pub fn media_control(action: &str) -> Result<(), String> {
    if action == "focus_app" {
        return focus_active_media_app();
    }
    #[cfg(windows)]
    {
        if action == "seek_forward" || action == "seek_backward" {
            let delta: i64 = if action == "seek_forward" { 10 } else { -10 };
            let script = format!(
                r#"
try {{
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]
  Function Await($WinRtTask, $ResultType) {{ $t = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask)); $t.Wait(1500) | Out-Null; $t.Result }}
  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  $sess = $mgr.GetCurrentSession()
  if ($sess) {{
    $tl = $sess.GetTimelineProperties()
    $target = [TimeSpan]::FromSeconds([Math]::Max(0, $tl.Position.TotalSeconds + ({0})))
    $sess.TryChangePlaybackPositionAsync($target.Ticks).AsTask().Wait(1500) | Out-Null
  }}
}} catch {{}}
"#,
                delta
            );
            std::thread::spawn(move || {
                let _ = run_powershell_encoded(&script);
            });
            return Ok(());
        }

        unsafe {
            let vk: VIRTUAL_KEY = match action {
                "play_pause" => VK_MEDIA_PLAY_PAUSE,
                "next" => VK_MEDIA_NEXT_TRACK,
                "previous" => VK_MEDIA_PREV_TRACK,
                "stop" => VK_MEDIA_STOP,
                _ => return Ok(()),
            };
            let inputs = [
                INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: vk,
                            ..Default::default()
                        },
                    },
                },
                INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: vk,
                            dwFlags: KEYEVENTF_KEYUP,
                            ..Default::default()
                        },
                    },
                },
            ];
            let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
        }
        // Invalidate cache so next poll grabs fresh track/status
        if let Ok(mut g) = rich_media_store().lock() {
            g.1 = Instant::now() - Duration::from_secs(60);
        }
    }
    #[cfg(not(windows))]
    let _ = action;
    Ok(())
}

pub fn open_uri(uri: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/C", "start", "", uri])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    let _ = uri;
    Ok(())
}

pub fn run_power_action(action: &str) -> Result<(), String> {
    #[cfg(windows)]
    match action {
        "lock" => unsafe {
            LockWorkStation().map_err(|e| e.to_string())?;
        },
        "sleep" => unsafe {
            SetSuspendState(false, false, false);
        },
        "restart" => {
            Command::new("shutdown")
                .args(["/r", "/t", "0"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "task_manager" => {
            Command::new("taskmgr.exe")
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "about" => {
            open_uri("ms-settings:about")?;
        }
        "screenshot" => {
            open_uri("ms-screenclip:")?;
        }
        _ => return Err(format!("Unknown power action: {}", action)),
    }
    #[cfg(not(windows))]
    let _ = action;
    Ok(())
}

#[allow(dead_code)]
fn _unused_hwnd() -> HWND {
    #[cfg(windows)]
    {
        HWND::default()
    }
    #[cfg(not(windows))]
    {
        0
    }
}
