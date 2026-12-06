use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, OnceLock};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

use crate::win32_windows::{
    extract_icon_base64, get_cached_icon_base64, get_cached_running_apps,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotlightItem {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub category: String, // "app" | "window" | "setting" | "file" | "command"
    pub target: String,
    pub icon_base64: Option<String>,
    pub hwnd: Option<isize>,
}

struct IndexedEntry {
    item: SpotlightItem,
    title_lower: String,
    subtitle_lower: String,
    category_boost: i32,
}

static CACHED_INDEX: OnceLock<Mutex<Vec<IndexedEntry>>> = OnceLock::new();

fn index_store() -> &'static Mutex<Vec<IndexedEntry>> {
    CACHED_INDEX.get_or_init(|| Mutex::new(Vec::new()))
}

fn scan_lnk_dir(dir: &Path, depth: usize, out: &mut Vec<SpotlightItem>) {
    if depth > 4 || !dir.exists() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            scan_lnk_dir(&path, depth + 1, out);
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("lnk"))
            .unwrap_or(false)
        {
            let name = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            if name.is_empty() || name.to_lowercase().contains("uninstall") {
                continue;
            }
            let target = path.to_string_lossy().to_string();
            out.push(SpotlightItem {
                id: format!("lnk:{}", target.to_lowercase()),
                title: name,
                subtitle: "Application".to_string(),
                category: "app".to_string(),
                target,
                icon_base64: None,
                hwnd: None,
            });
        }
    }
}

fn scan_user_files(dir: &Path, label: &str, out: &mut Vec<SpotlightItem>) {
    if !dir.exists() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut count = 0;
    for entry in entries.flatten() {
        if count >= 100 {
            break;
        }
        let path = entry.path();
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        if name.is_empty() || name.starts_with('.') || name.eq_ignore_ascii_case("desktop.ini") {
            continue;
        }
        let target = path.to_string_lossy().to_string();
        out.push(SpotlightItem {
            id: format!("file:{}", target.to_lowercase()),
            title: name,
            subtitle: format!("{} · {}", label, if path.is_dir() { "Folder" } else { "File" }),
            category: "file".to_string(),
            target,
            icon_base64: None,
            hwnd: None,
        });
        count += 1;
    }
}

fn built_in_settings_and_commands() -> Vec<SpotlightItem> {
    let settings = vec![
        ("Display Settings", "Brightness, night light, scale", "ms-settings:display"),
        ("Sound Settings", "Output devices, volume mixer", "ms-settings:sound"),
        ("Wi-Fi & Network", "Manage wireless networks", "ms-settings:network-wifi"),
        ("Bluetooth & Devices", "Pair and manage devices", "ms-settings:bluetooth"),
        ("Personalization", "Background, colors, themes", "ms-settings:personalization"),
        ("Apps & Features", "Installed apps and defaults", "ms-settings:appsfeatures"),
        ("Windows Update", "Check for system updates", "ms-settings:windowsupdate"),
        ("Power & Battery", "Sleep, battery usage, power mode", "ms-settings:powersleep"),
        ("Privacy & Security", "Windows Security & permissions", "ms-settings:privacy"),
        ("About This PC", "Device specifications & Windows version", "ms-settings:about"),
        ("Notifications & Focus", "Do Not Disturb & alerts", "ms-settings:notifications"),
        ("Storage", "Disk cleanup & storage sense", "ms-settings:storagesense"),
    ];

    let mut items: Vec<SpotlightItem> = settings
        .into_iter()
        .map(|(title, sub, uri)| SpotlightItem {
            id: format!("setting:{}", uri),
            title: title.to_string(),
            subtitle: sub.to_string(),
            category: "setting".to_string(),
            target: uri.to_string(),
            icon_base64: None,
            hwnd: None,
        })
        .collect();

    let commands = vec![
        ("GlassTop Customization Studio", "Configure glass, dock, wallpapers & menu bar", "cmd:studio"),
        ("Task Manager", "Inspect processes and performance", "cmd:task_manager"),
        ("Lock Screen", "Lock your Windows session", "cmd:lock"),
        ("Sleep", "Put this PC to sleep", "cmd:sleep"),
        ("Restart", "Restart Windows", "cmd:restart"),
        ("Empty Recycle Bin", "Permanently delete items in Recycle Bin", "cmd:empty_trash"),
    ];

    for (title, sub, target) in commands {
        items.push(SpotlightItem {
            id: target.to_string(),
            title: title.to_string(),
            subtitle: sub.to_string(),
            category: "command".to_string(),
            target: target.to_string(),
            icon_base64: None,
            hwnd: None,
        });
    }

    items
}

#[cfg(windows)]
fn scan_uwp_apps(out: &mut Vec<SpotlightItem>) {
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-StartApps | ForEach-Object { \"$($_.Name)|$($_.AppID)\" }",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    if let Ok(out_res) = output {
        let text = String::from_utf8_lossy(&out_res.stdout);
        for line in text.lines() {
            if let Some((name, app_id)) = line.split_once('|') {
                let name = name.trim();
                let app_id = app_id.trim();
                if name.is_empty() || app_id.is_empty() {
                    continue;
                }
                if app_id.contains('!') {
                    out.push(SpotlightItem {
                        id: format!("uwp:{}", app_id.to_lowercase()),
                        title: name.to_string(),
                        subtitle: "Windows App".to_string(),
                        category: "app".to_string(),
                        target: format!("shell:AppsFolder\\{}", app_id),
                        icon_base64: None,
                        hwnd: None,
                    });
                }
            }
        }
    }
}

pub fn rebuild_spotlight_index() {
    let mut items = built_in_settings_and_commands();

    if let Ok(prog_data) = std::env::var("PROGRAMDATA") {
        let common_start = PathBuf::from(prog_data)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs");
        scan_lnk_dir(&common_start, 0, &mut items);
    }
    if let Ok(app_data) = std::env::var("APPDATA") {
        let user_start = PathBuf::from(app_data)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs");
        scan_lnk_dir(&user_start, 0, &mut items);
    }

    let mut seen_titles = std::collections::HashSet::new();
    items.retain(|it| {
        if it.category == "app" {
            seen_titles.insert(it.title.to_lowercase())
        } else {
            true
        }
    });

    if let Some(desktop) = dirs::desktop_dir() {
        scan_user_files(&desktop, "Desktop", &mut items);
    }
    if let Some(docs) = dirs::document_dir() {
        scan_user_files(&docs, "Documents", &mut items);
    }
    if let Some(downloads) = dirs::download_dir() {
        scan_user_files(&downloads, "Downloads", &mut items);
    }

    #[cfg(windows)]
    scan_uwp_apps(&mut items);

    let prewarm_targets: Vec<String> = items
        .iter()
        .filter(|i| i.category == "app" && !i.target.starts_with("shell:"))
        .take(50)
        .map(|i| i.target.clone())
        .collect();

    let indexed: Vec<IndexedEntry> = items
        .into_iter()
        .map(|item| {
            let title_lower = item.title.to_lowercase();
            let subtitle_lower = item.subtitle.to_lowercase();
            let category_boost = match item.category.as_str() {
                "app" => 60,
                "command" => 45,
                "setting" => 35,
                _ => 0,
            };
            IndexedEntry {
                item,
                title_lower,
                subtitle_lower,
                category_boost,
            }
        })
        .collect();

    if let Ok(mut guard) = index_store().lock() {
        *guard = indexed;
    }

    // Gently pre-warm top app icons in the background so Spotlight never hits disk while typing
    for target in prewarm_targets {
        let _ = extract_icon_base64(&target);
    }
}

/// Zero-allocation fuzzy scorer operating on pre-lowercased strings.
#[inline]
fn fuzzy_score_lower(q: &str, c: &str) -> Option<i32> {
    if c == q {
        return Some(1000);
    }
    if c.starts_with(q) {
        return Some(850 - (c.len() as i32 - q.len() as i32).min(200));
    }
    if let Some(pos) = c.find(q) {
        return Some(650 - (pos as i32 * 4).min(200));
    }
    let mut q_chars = q.chars().peekable();
    let mut score = 0i32;
    let mut streak = 0i32;
    for ch in c.chars() {
        if let Some(&qc) = q_chars.peek() {
            if ch == qc {
                q_chars.next();
                streak += 1;
                score += 12 + streak * 6;
            } else {
                streak = 0;
            }
        } else {
            break;
        }
    }
    if q_chars.peek().is_none() {
        Some(score.min(500))
    } else {
        None
    }
}

/// Ultra-fast (<2ms) memory-only Spotlight query: never runs EnumWindows or disk icon extraction synchronously!
pub fn query_spotlight(query: &str) -> Vec<SpotlightItem> {
    let q = query.trim().to_lowercase();
    let running = get_cached_running_apps();

    if q.is_empty() {
        let mut results: Vec<SpotlightItem> = running
            .into_iter()
            .take(5)
            .map(|app| SpotlightItem {
                id: format!("win:{}", app.hwnds.first().copied().unwrap_or(0)),
                title: app.app_name,
                subtitle: app
                    .titles
                    .first()
                    .cloned()
                    .unwrap_or_else(|| "Running Window".to_string()),
                category: "window".to_string(),
                target: app.exe_path,
                icon_base64: app.icon_base64,
                hwnd: app.hwnds.first().copied(),
            })
            .collect();

        if let Ok(guard) = index_store().lock() {
            for entry in guard.iter().filter(|e| e.item.category == "command").take(4) {
                results.push(entry.item.clone());
            }
        }
        return results;
    }

    let mut scored: Vec<(i32, SpotlightItem)> = Vec::with_capacity(24);

    // 1. Cached running windows (instant, zero Win32 calls)
    for app in running {
        let title_str = app.titles.first().cloned().unwrap_or_default();
        let name_lower = app.app_name.to_lowercase();
        let title_lower = title_str.to_lowercase();
        let best = fuzzy_score_lower(&q, &name_lower)
            .into_iter()
            .chain(fuzzy_score_lower(&q, &title_lower))
            .max();
        if let Some(s) = best {
            scored.push((
                s + 90,
                SpotlightItem {
                    id: format!("win:{}", app.hwnds.first().copied().unwrap_or(0)),
                    title: app.app_name,
                    subtitle: format!("Switch to Window · {}", title_str),
                    category: "window".to_string(),
                    target: app.exe_path,
                    icon_base64: app.icon_base64,
                    hwnd: app.hwnds.first().copied(),
                },
            ));
        }
    }

    // 2. Indexed apps, settings, files, commands (zero allocations per candidate!)
    if let Ok(guard) = index_store().lock() {
        for entry in guard.iter() {
            let best = fuzzy_score_lower(&q, &entry.title_lower)
                .into_iter()
                .chain(fuzzy_score_lower(&q, &entry.subtitle_lower).map(|s| s - 120))
                .max();
            if let Some(s) = best {
                scored.push((s + entry.category_boost, entry.item.clone()));
            }
        }
    }

    scored.sort_by(|a, b| b.0.cmp(&a.0));
    scored
        .into_iter()
        .take(10)
        .map(|(_, mut item)| {
            // ONLY attach already-cached icons during search — never touch disk synchronously!
            if item.icon_base64.is_none()
                && (item.category == "app" || item.category == "file")
                && !item.target.starts_with("shell:")
            {
                item.icon_base64 = get_cached_icon_base64(&item.target);
            }
            item
        })
        .collect()
}

/// Lists installed Windows apps (Start Menu + UWP) filtered by an optional search query for easy 1-click Dock pinning.
pub fn list_installed_apps(query: &str) -> Vec<SpotlightItem> {
    let q = query.trim().to_lowercase();
    let Ok(guard) = index_store().lock() else {
        return Vec::new();
    };
    let mut apps: Vec<SpotlightItem> = guard
        .iter()
        .filter(|e| e.item.category == "app" && (q.is_empty() || e.title_lower.contains(&q)))
        .take(60)
        .map(|e| {
            let mut it = e.item.clone();
            if it.icon_base64.is_none() && !it.target.starts_with("shell:") {
                it.icon_base64 = get_cached_icon_base64(&it.target);
            }
            it
        })
        .collect();
    apps.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    apps
}

/// Resolves uncached icons asynchronously off the main thread after search results are already rendered.
pub fn resolve_icons_batch(paths: Vec<String>) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for path in paths.into_iter().take(10) {
        if path.is_empty() || path.starts_with("shell:") || path.starts_with("ms-settings:") {
            continue;
        }
        if let Some(b64) = extract_icon_base64(&path) {
            out.insert(path, b64);
        }
    }
    out
}
