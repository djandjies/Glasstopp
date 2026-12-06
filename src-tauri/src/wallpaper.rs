use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[cfg(windows)]
use windows::{
    core::w,
    Win32::{
        System::Registry::{
            RegCloseKey, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE, REG_SZ,
        },
        UI::WindowsAndMessaging::{
            SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_GETDESKWALLPAPER,
            SPI_SETDESKWALLPAPER,
        },
    },
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicWallpaper {
    pub id: String,
    pub title: String,
    pub author: String,
    pub category: String,
    pub tags: Vec<String>,
    pub resolution: String,
    pub thumb_url: String,
    pub full_url: String,
    pub source: String, // "preset" | "wallhaven" | "reddit"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWallpaper {
    pub id: String,
    pub name: String,
    pub path: String,
    pub preview_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedLiveVideo {
    pub id: String,
    pub name: String,
    pub path: String,
    pub ext: String,
    pub size_mb: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicLiveWallpaper {
    pub id: String,
    pub title: String,
    pub slug: String,
    pub resolution: String,
    pub thumb_url: String,
    pub preview_url: String,
    pub download_url: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveWallpaperSearchResponse {
    pub items: Vec<PublicLiveWallpaper>,
    pub total_found: usize,
    pub expanded_query: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperSearchResponse {
    pub items: Vec<PublicWallpaper>,
    pub live_source: String,
    pub total_results: u64,
    pub has_more: bool,
    pub expanded_query: Option<String>,
    pub note: Option<String>,
}

pub fn wallpapers_dir() -> PathBuf {
    let base = dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("GlassTop")
        .join("wallpapers");
    let _ = fs::create_dir_all(&base);
    base
}

pub fn live_videos_dir() -> PathBuf {
    let dir = wallpapers_dir().join("live");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn apply_windows_wallpaper(path: &str, fit: &str) -> Result<(), String> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(format!("Wallpaper file not found: {}", path));
    }

    #[cfg(windows)]
    unsafe {
        let (style_str, tile_str) = match fit {
            "fit" => ("6", "0"),
            "stretch" => ("2", "0"),
            "center" => ("0", "0"),
            "tile" => ("0", "1"),
            "span" => ("22", "0"),
            _ => ("10", "0"),
        };

        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Control Panel\\Desktop"),
            0,
            KEY_WRITE,
            &mut hkey,
        )
        .is_ok()
        {
            let set_sz = |name: windows::core::PCWSTR, val: &str| {
                let wide: Vec<u16> = val.encode_utf16().chain(std::iter::once(0)).collect();
                let bytes =
                    std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
                let _ = RegSetValueExW(hkey, name, 0, REG_SZ, Some(bytes));
            };
            set_sz(w!("WallpaperStyle"), style_str);
            set_sz(w!("TileWallpaper"), tile_str);
            let _ = RegCloseKey(hkey);
        }

        let abs = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
        let clean_str = abs
            .to_string_lossy()
            .strip_prefix(r"\\?\")
            .unwrap_or(&abs.to_string_lossy())
            .to_string();
        let wide_path: Vec<u16> = clean_str.encode_utf16().chain(std::iter::once(0)).collect();

        SystemParametersInfoW(
            SPI_SETDESKWALLPAPER,
            0,
            Some(wide_path.as_ptr() as *mut std::ffi::c_void),
            SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
        )
        .map_err(|e| format!("Failed to set Windows wallpaper: {}", e))?;
    }
    #[cfg(not(windows))]
    let _ = (path, fit);

    Ok(())
}

pub fn get_current_windows_wallpaper() -> Option<String> {
    #[cfg(windows)]
    unsafe {
        let mut buf = vec![0u16; 512];
        if SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            buf.len() as u32,
            Some(buf.as_mut_ptr() as *mut std::ffi::c_void),
            Default::default(),
        )
        .is_ok()
        {
            let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            let s = String::from_utf16_lossy(&buf[..end]);
            if !s.is_empty() {
                return Some(s);
            }
        }
    }
    None
}

pub fn save_custom_wallpaper_bytes(
    filename: &str,
    data_base64: &str,
    fit: &str,
) -> Result<SavedWallpaper, String> {
    let raw_b64 = data_base64
        .split_once(",")
        .map(|(_, b)| b)
        .unwrap_or(data_base64);
    let bytes = STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("Invalid image data: {}", e))?;

    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_lowercase();
    let stem = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("wallpaper")
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>();

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let id = format!("{}-{}", stem, ts);
    let dest = wallpapers_dir().join(format!("{}.{}", id, ext));

    fs::write(&dest, &bytes).map_err(|e| e.to_string())?;
    let path_str = dest.to_string_lossy().to_string();
    apply_windows_wallpaper(&path_str, fit)?;

    Ok(SavedWallpaper {
        id,
        name: stem,
        path: path_str,
        preview_data_url: make_preview_data_url(&dest),
    })
}

/// Copies a local .mp4 / .webm / .gif file into GlassTop's live wallpaper library folder.
pub fn import_live_video_from_path(src_path: &str) -> Result<SavedLiveVideo, String> {
    let clean = src_path.trim().trim_matches('"');
    let src = Path::new(clean);
    if !src.exists() {
        return Err(format!("Video/GIF file not found: {}", clean));
    }
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("mp4")
        .to_lowercase();
    if !matches!(ext.as_str(), "mp4" | "webm" | "gif" | "mov" | "mkv") {
        return Err("Supported live formats: .mp4, .webm, .gif".into());
    }
    let stem = src
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("live_wallpaper")
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>();
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let id = format!("{}-{}", stem, ts);
    let dest = live_videos_dir().join(format!("{}.{}", id, ext));
    fs::copy(src, &dest).map_err(|e| e.to_string())?;
    let size_mb = fs::metadata(&dest)
        .map(|m| (m.len() as f32) / (1024.0 * 1024.0))
        .unwrap_or(0.0);

    Ok(SavedLiveVideo {
        id,
        name: stem.replace('_', " "),
        path: dest.to_string_lossy().to_string(),
        ext,
        size_mb,
    })
}

/// Saves uploaded MP4 / WebM / GIF bytes into `%APPDATA%\GlassTop\wallpapers\live\`.
pub fn save_live_video_bytes(filename: &str, data_base64: &str) -> Result<SavedLiveVideo, String> {
    let raw_b64 = data_base64
        .split_once(",")
        .map(|(_, b)| b)
        .unwrap_or(data_base64);
    let bytes = STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("Invalid video/GIF data: {}", e))?;

    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("mp4")
        .to_lowercase();
    let stem = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("live_wallpaper")
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>();

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let id = format!("{}-{}", stem, ts);
    let dest = live_videos_dir().join(format!("{}.{}", id, ext));
    fs::write(&dest, &bytes).map_err(|e| e.to_string())?;
    let size_mb = (bytes.len() as f32) / (1024.0 * 1024.0);

    Ok(SavedLiveVideo {
        id,
        name: stem.replace('_', " "),
        path: dest.to_string_lossy().to_string(),
        ext,
        size_mb,
    })
}

pub fn list_saved_live_videos() -> Vec<SavedLiveVideo> {
    let dir = live_videos_dir();
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !matches!(ext.as_str(), "mp4" | "webm" | "gif") {
            continue;
        }
        let id = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("live")
            .to_string();
        let size_mb = fs::metadata(&path)
            .map(|m| (m.len() as f32) / (1024.0 * 1024.0))
            .unwrap_or(0.0);
        list.push(SavedLiveVideo {
            name: id.replace('_', " "),
            id,
            path: path.to_string_lossy().to_string(),
            ext,
            size_mb,
        });
    }
    list
}

pub fn delete_saved_live_video(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    let dir = live_videos_dir();
    if p.starts_with(&dir) && p.exists() {
        fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn make_preview_data_url(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if meta.len() > 4_000_000 {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => "image/jpeg",
    };
    Some(format!("data:{};base64,{}", mime, STANDARD.encode(bytes)))
}

pub fn list_saved_wallpapers() -> Vec<SavedWallpaper> {
    let dir = wallpapers_dir();
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "bmp" | "webp") {
            continue;
        }
        let id = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("wallpaper")
            .to_string();
        list.push(SavedWallpaper {
            name: id.replace('_', " "),
            id,
            path: path.to_string_lossy().to_string(),
            preview_data_url: make_preview_data_url(&path),
        });
    }
    list
}

pub fn delete_saved_wallpaper(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    let dir = wallpapers_dir();
    if p.starts_with(&dir) && p.exists() {
        fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Smart alias expansion for popular anime & gaming abbreviations so "jjk", "aot", "csm", "fn", etc. return hundreds of hits!
fn expand_search_aliases(raw: &str) -> (String, Option<String>) {
    let trimmed = raw.trim().to_lowercase();
    let mapped = match trimmed.as_str() {
        "jjk" => Some("jujutsu kaisen"),
        "gojo" => Some("gojo satoru"),
        "sukuna" => Some("ryomen sukuna"),
        "aot" | "snk" => Some("attack on titan"),
        "csm" => Some("chainsaw man"),
        "ds" | "kny" => Some("demon slayer"),
        "mha" | "bnha" => Some("my hero academia"),
        "dbz" | "dbs" => Some("dragon ball"),
        "op" => Some("one piece"),
        "hxh" => Some("hunter x hunter"),
        "jjba" | "jojo" => Some("jojo bizarre adventure"),
        "sao" => Some("sword art online"),
        "solo" | "sl" => Some("solo leveling"),
        "frieren" => Some("sousou no frieren"),
        "eva" => Some("evangelion"),
        "fma" | "fmab" => Some("fullmetal alchemist"),
        "fn" => Some("fortnite"),
        "val" => Some("valorant"),
        "lol" => Some("league of legends"),
        "mc" => Some("minecraft"),
        "elden" => Some("elden ring"),
        "gta" => Some("grand theft auto"),
        "cod" => Some("call of duty"),
        "cyberpunk" => Some("cyberpunk 2077"),
        _ => None,
    };
    match mapped {
        Some(expanded) => (expanded.to_string(), Some(expanded.to_string())),
        None => (trimmed, None),
    }
}

fn url_encode_query(q: &str) -> String {
    q.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c.to_string()
            } else if c == ' ' {
                "+".to_string()
            } else {
                format!("%{:02X}", c as u8)
            }
        })
        .collect()
}

pub fn preset_public_wallpapers() -> Vec<PublicWallpaper> {
    let raw: Vec<(&str, &str, &str, &str, &[&str], &str, &str)> = vec![
        (
            "bh-event-horizon",
            "Event Horizon Singularity",
            "Deep Space",
            "Space",
            &["black hole", "space", "cosmos", "dark", "nebula", "minimal"],
            "3840x2160",
            "https://images.unsplash.com/photo-1462331940025-496dfbfc7564",
        ),
        (
            "space-deep-nebula",
            "Carina Cosmic Nebula",
            "Unsplash Space",
            "Space",
            &["space", "nebula", "stars", "galaxy", "purple", "cosmic"],
            "3840x2160",
            "https://images.unsplash.com/photo-1451187580459-43490279c0fa",
        ),
        (
            "space-milky-way",
            "Obsidian Milky Way",
            "Unsplash Space",
            "Space",
            &["milky way", "night", "stars", "space", "sky", "ultrawide"],
            "3840x2160",
            "https://images.unsplash.com/photo-1419242902214-272b3f66ee7a",
        ),
        (
            "space-eclipse",
            "Solar Corona Eclipse",
            "Unsplash Space",
            "Space",
            &["eclipse", "black hole", "ring", "dark", "minimal", "space"],
            "3840x2160",
            "https://images.unsplash.com/photo-1504333638930-c8787321eee0",
        ),
        (
            "space-aurora-void",
            "Aurora Borealis Night",
            "Unsplash Nature",
            "Space",
            &["aurora", "northern lights", "green", "night", "sky", "nature"],
            "3840x2160",
            "https://images.unsplash.com/photo-1531366936337-7c912a4589a7",
        ),
        (
            "abstract-dark-glass",
            "Liquid Obsidian Waves",
            "Unsplash 3D",
            "Abstract",
            &["abstract", "dark", "3d", "glass", "minimal", "black", "macos"],
            "3840x2160",
            "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe",
        ),
        (
            "abstract-silk-ribbon",
            "Iridescent Glass Ribbon",
            "Unsplash 3D",
            "Abstract",
            &["abstract", "ribbon", "3d", "gradient", "dark", "ultrawide"],
            "3840x2160",
            "https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4",
        ),
        (
            "abstract-violet-prism",
            "Ultraviolet Fluid Prism",
            "Unsplash 3D",
            "Abstract",
            &["purple", "violet", "fluid", "abstract", "neon", "glass"],
            "3840x2160",
            "https://images.unsplash.com/photo-1614850523459-c2f4c699c52e",
        ),
        (
            "abstract-blue-mesh",
            "Deep Cobalt Gradient",
            "Unsplash Abstract",
            "Abstract",
            &["blue", "dark", "minimal", "gradient", "clean", "macos"],
            "3840x2160",
            "https://images.unsplash.com/photo-1557682250-33bd709cbe85",
        ),
        (
            "abstract-crimson-fold",
            "Crimson Velvet Geometry",
            "Unsplash 3D",
            "Abstract",
            &["red", "crimson", "dark", "abstract", "3d", "waves"],
            "3840x2160",
            "https://images.unsplash.com/photo-1579546929518-9e396f3cc809",
        ),
        (
            "cyber-tokyo-rain",
            "Neon Tokyo Rain",
            "Unsplash Cyberpunk",
            "Cyberpunk",
            &["cyberpunk", "tokyo", "neon", "rain", "night", "city", "japan", "anime"],
            "3840x2160",
            "https://images.unsplash.com/photo-1503899036084-c55cdd92da26",
        ),
        (
            "cyber-shinjuku-glow",
            "Shinjuku Midnight Alley",
            "Unsplash Cyberpunk",
            "Cyberpunk",
            &["cyberpunk", "neon", "street", "city", "japan", "purple", "pink", "anime"],
            "3840x2160",
            "https://images.unsplash.com/photo-1542051841857-5f90071e7989",
        ),
        (
            "cyber-blade-skyline",
            "Futuristic Night Skyline",
            "Unsplash Urban",
            "Cyberpunk",
            &["city", "skyline", "cyberpunk", "night", "lights", "ultrawide"],
            "3840x2160",
            "https://images.unsplash.com/photo-1519501025264-65ba15a82390",
        ),
        (
            "nature-alpine-dusk",
            "Alpine Peaks at Dusk",
            "Unsplash Mountains",
            "Nature",
            &["mountains", "macos", "nature", "dusk", "snow", "landscape"],
            "3840x2160",
            "https://images.unsplash.com/photo-1506905925346-21bda4d32df4",
        ),
        (
            "nature-yosemite-night",
            "Yosemite Starry Ridge",
            "Unsplash Nature",
            "Nature",
            &["yosemite", "macos", "mountains", "night", "stars", "dark"],
            "3840x2160",
            "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b",
        ),
        (
            "nature-misty-forest",
            "Emerald Misty Pines",
            "Unsplash Forest",
            "Nature",
            &["forest", "trees", "mist", "fog", "green", "dark", "moody"],
            "3840x2160",
            "https://images.unsplash.com/photo-1448375240586-882707db888b",
        ),
        (
            "nature-iceland-black",
            "Iceland Black Sand Coast",
            "Unsplash Iceland",
            "Nature",
            &["iceland", "ocean", "black", "moody", "minimal", "nature"],
            "3840x2160",
            "https://images.unsplash.com/photo-1476610182048-b716b8518aae",
        ),
        (
            "nature-fuji-twilight",
            "Mount Fuji Twilight",
            "Unsplash Japan",
            "Nature",
            &["fuji", "japan", "mountain", "purple", "twilight", "lake", "anime"],
            "3840x2160",
            "https://images.unsplash.com/photo-1490806843957-31f4c9a91c65",
        ),
        (
            "minimal-dark-topo",
            "Obsidian Topography",
            "Unsplash Minimal",
            "Minimal",
            &["minimal", "dark", "black", "clean", "texture", "monochrome"],
            "3840x2160",
            "https://images.unsplash.com/photo-1550684848-fac1c5b4e853",
        ),
        (
            "minimal-carbon-arch",
            "Brutalist Glass Architecture",
            "Unsplash Architecture",
            "Architecture",
            &["architecture", "building", "glass", "dark", "minimal", "lines"],
            "3840x2160",
            "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab",
        ),
        (
            "cars-midnight-gt",
            "Midnight Supercar Silhouette",
            "Unsplash Automotive",
            "Automotive",
            &["car", "cars", "supercar", "dark", "night", "neon", "automotive"],
            "3840x2160",
            "https://images.unsplash.com/photo-1503376780353-7e6692767b70",
        ),
    ];

    raw.into_iter()
        .map(|(id, title, author, category, tags, res, base)| PublicWallpaper {
            id: id.to_string(),
            title: title.to_string(),
            author: author.to_string(),
            category: category.to_string(),
            tags: tags.iter().map(|t| t.to_string()).collect(),
            resolution: res.to_string(),
            thumb_url: format!("{}?auto=format&fit=crop&w=640&q=75", base),
            full_url: format!("{}?auto=format&fit=crop&w=3840&q=90", base),
            source: "preset".to_string(),
        })
        .collect()
}

fn fetch_json_url(url: &str) -> Option<serde_json::Value> {
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-4",
        "-sL",
        "--max-time",
        "12",
        "-H",
        "User-Agent: GlassTop/0.4 (Windows Desktop Wallpaper Engine)",
        url,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }
    serde_json::from_slice::<serde_json::Value>(&output.stdout).ok()
}

/// Multi-source public wallpaper search:
/// 1. Wallhaven API v1 (1,000,000+ SFW HD/4K/Ultrawide wallpapers with full relevance/favorites sorting & pagination)
/// 2. Reddit Public JSON (r/Animewallpaper + r/wallpapers + r/WidescreenWallpaper) for trending anime & games
/// 3. Built-in curated 4K presets
pub fn search_public_wallpapers(
    query: &str,
    category: &str,
    ratio: &str,
    sort: &str,
    page: u32,
    include_live: bool,
) -> WallpaperSearchResponse {
    let (expanded_q, alias_used) = expand_search_aliases(query);
    let cat = category.trim().to_lowercase();
    let page_num = page.max(1);

    let mut results: Vec<PublicWallpaper> = Vec::new();
    let mut total_results: u64 = 0;
    let mut has_more = false;
    let mut sources: Vec<&str> = Vec::new();
    let mut note: Option<String> = None;

    // Include presets on page 1 when browsing or when presets match
    if page_num == 1 && !include_live {
        results = preset_public_wallpapers()
            .into_iter()
            .filter(|w| {
                let cat_ok = cat.is_empty() || cat == "all" || w.category.to_lowercase() == cat;
                if !cat_ok {
                    return false;
                }
                if expanded_q.is_empty() {
                    return true;
                }
                w.title.to_lowercase().contains(&expanded_q)
                    || w.category.to_lowercase().contains(&expanded_q)
                    || w.tags.iter().any(|t| t.to_lowercase().contains(&expanded_q))
            })
            .collect();
        return WallpaperSearchResponse {
            total_results: results.len() as u64,
            has_more: true,
            items: results,
            live_source: "preset".to_string(),
            expanded_query: alias_used,
            note: None,
        };
    }

    // 1. Wallhaven Public API v1 (searches the ENTIRE database using sorting=relevance / favorites / toplist / random!)
    let sorting = match sort {
        "favorites" => "favorites",
        "toplist" => "toplist",
        "date_added" => "date_added",
        "random" => "random",
        _ => {
            if expanded_q.is_empty() {
                "favorites"
            } else {
                "relevance"
            }
        }
    };

    let mut wh_url = format!(
        "https://wallhaven.cc/api/v1/search?purity=100&sorting={}&page={}",
        sorting, page_num
    );
    if sorting == "toplist" {
        wh_url.push_str("&topRange=1y");
    }

    let mut effective_q = expanded_q.clone();
    match cat.as_str() {
        "anime" => wh_url.push_str("&categories=010"),
        "gaming" => {
            wh_url.push_str("&categories=110");
            if effective_q.is_empty() {
                effective_q = "video games".to_string();
            }
        }
        "space" | "abstract" | "nature" | "minimal" | "cyberpunk" | "architecture" | "automotive" => {
            wh_url.push_str("&categories=111");
            if effective_q.is_empty() {
                effective_q = cat.clone();
            }
        }
        _ => wh_url.push_str("&categories=111"),
    }

    if !effective_q.is_empty() {
        wh_url.push_str("&q=");
        wh_url.push_str(&url_encode_query(&effective_q));
    }

    if ratio == "ultrawide" {
        wh_url.push_str("&ratios=21x9,32x9");
    } else if ratio == "16x9" {
        wh_url.push_str("&ratios=16x9,16x10");
    }

    if let Some(json) = fetch_json_url(&wh_url) {
        if let Some(meta) = json.get("meta") {
            total_results = meta.get("total").and_then(|v| v.as_u64()).unwrap_or(0);
            let last_page = meta.get("last_page").and_then(|v| v.as_u64()).unwrap_or(1);
            has_more = (page_num as u64) < last_page;
        }
        if let Some(arr) = json.get("data").and_then(|d| d.as_array()) {
            sources.push("Wallhaven");
            for item in arr {
                let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let full_url = item.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let thumb_url = item
                    .get("thumbs")
                    .and_then(|t| t.get("large").or_else(|| t.get("small")))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let resolution = item
                    .get("resolution")
                    .and_then(|v| v.as_str())
                    .unwrap_or("HD")
                    .to_string();
                let item_cat = item
                    .get("category")
                    .and_then(|v| v.as_str())
                    .unwrap_or("General")
                    .to_string();
                let views = item.get("views").and_then(|v| v.as_u64()).unwrap_or(0);

                if !id.is_empty() && !full_url.is_empty() && !thumb_url.is_empty() {
                    results.push(PublicWallpaper {
                        id: format!("wh-{}", id),
                        title: if !effective_q.is_empty() {
                            format!("{} · #{}", effective_q, id)
                        } else {
                            format!("Wallhaven #{}", id)
                        },
                        author: format!("{} views", views),
                        category: item_cat,
                        tags: vec![resolution.clone()],
                        resolution,
                        thumb_url,
                        full_url,
                        source: "wallhaven".to_string(),
                    });
                }
            }
        }
    }

    // 2. Reddit Public JSON supplement on page 1 when searching a specific query (awesome for brand-new anime like JJK/Solo Leveling/Frieren!)
    if page_num == 1 && !effective_q.is_empty() {
        let sub = if cat == "anime" || alias_used.is_some() {
            "Animewallpaper+wallpapers"
        } else if ratio == "ultrawide" {
            "WidescreenWallpaper+wallpapers"
        } else {
            "wallpapers+Animewallpaper"
        };
        let reddit_url = format!(
            "https://www.reddit.com/r/{}/search.json?q={}&restrict_sr=1&sort=top&t=all&limit=14",
            sub,
            url_encode_query(&effective_q)
        );
        if let Some(rjson) = fetch_json_url(&reddit_url) {
            if let Some(children) = rjson
                .get("data")
                .and_then(|d| d.get("children"))
                .and_then(|c| c.as_array())
            {
                let mut added_reddit = 0;
                for ch in children {
                    let Some(d) = ch.get("data") else { continue };
                    if d.get("over_18").and_then(|v| v.as_bool()).unwrap_or(false) {
                        continue;
                    }
                    let url = d.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    let lower_u = url.to_lowercase();
                    if !(lower_u.ends_with(".jpg")
                        || lower_u.ends_with(".jpeg")
                        || lower_u.ends_with(".png"))
                    {
                        continue;
                    }
                    let id = d.get("id").and_then(|v| v.as_str()).unwrap_or("");
                    let title = d.get("title").and_then(|v| v.as_str()).unwrap_or("Wallpaper");
                    let thumb = d
                        .get("preview")
                        .and_then(|p| p.get("images"))
                        .and_then(|imgs| imgs.get(0))
                        .and_then(|i| i.get("resolutions"))
                        .and_then(|res| res.as_array())
                        .and_then(|arr| arr.get(2).or_else(|| arr.last()))
                        .and_then(|r| r.get("url"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.replace("&amp;", "&"))
                        .unwrap_or_else(|| url.to_string());
                    let w = d
                        .get("preview")
                        .and_then(|p| p.get("images"))
                        .and_then(|imgs| imgs.get(0))
                        .and_then(|i| i.get("source"))
                        .and_then(|s| s.get("width"))
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);
                    let h = d
                        .get("preview")
                        .and_then(|p| p.get("images"))
                        .and_then(|imgs| imgs.get(0))
                        .and_then(|i| i.get("source"))
                        .and_then(|s| s.get("height"))
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);

                    if !id.is_empty() {
                        results.push(PublicWallpaper {
                            id: format!("rd-{}", id),
                            title: title.chars().take(48).collect(),
                            author: "Reddit Community".to_string(),
                            category: if cat.is_empty() || cat == "all" {
                                "Community".to_string()
                            } else {
                                category.to_string()
                            },
                            tags: vec![],
                            resolution: if w > 0 && h > 0 {
                                format!("{}x{}", w, h)
                            } else {
                                "HD".to_string()
                            },
                            thumb_url: thumb,
                            full_url: url.to_string(),
                            source: "reddit".to_string(),
                        });
                        added_reddit += 1;
                        if added_reddit >= 8 {
                            break;
                        }
                    }
                }
                if added_reddit > 0 {
                    sources.push("Reddit");
                    total_results += added_reddit as u64;
                }
            }
        }
    }

    // Fallback to presets if live APIs were unreachable
    if results.is_empty() && page_num == 1 {
        results = preset_public_wallpapers();
        total_results = results.len() as u64;
        sources.push("Presets");
        note = Some("Offline or search timed out — showing built-in presets.".to_string());
    }

    WallpaperSearchResponse {
        items: results,
        live_source: if sources.is_empty() {
            "preset".to_string()
        } else {
            sources.join(" + ")
        },
        total_results,
        has_more,
        expanded_query: alias_used,
        note,
    }
}

pub fn download_and_apply_wallpaper(
    url: &str,
    id: &str,
    fit: &str,
) -> Result<SavedWallpaper, String> {
    let clean_id: String = id
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let ext = if url.to_lowercase().contains(".png") {
        "png"
    } else {
        "jpg"
    };
    let dest = wallpapers_dir().join(format!("{}.{}", clean_id, ext));
    let dest_str = dest.to_string_lossy().to_string();

    if !dest.exists() || fs::metadata(&dest).map(|m| m.len()).unwrap_or(0) < 1024 {
        let mut cmd = Command::new("curl.exe");
        cmd.args([
            "-4",
            "-sL",
            "--max-time",
            "45",
            "-H",
            "User-Agent: GlassTop/0.4",
            "-o",
            &dest_str,
            url,
        ]);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let output = cmd.output().map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err("Failed to download wallpaper image".into());
        }
        let size = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
        if size < 1024 {
            let _ = fs::remove_file(&dest);
            return Err("Downloaded wallpaper file was empty or invalid".into());
        }
    }

    apply_windows_wallpaper(&dest_str, fit)?;

    Ok(SavedWallpaper {
        name: clean_id.replace('_', " "),
        id: clean_id,
        path: dest_str,
        preview_data_url: make_preview_data_url(&dest),
    })
}

fn html_unescape_basic(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

fn fetch_html_url(url: &str) -> Option<String> {
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-4",
        "-sL",
        "--max-time",
        "14",
        "-H",
        "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 GlassTop/0.5",
        url,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8(output.stdout).ok()
}

fn parse_motionbgs_cards(html: &str) -> Vec<PublicLiveWallpaper> {
    let mut items = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();
    let needle = "<a title=\"";
    let mut pos = 0;

    while let Some(rel) = html[pos..].find(needle) {
        let start = pos + rel + needle.len();
        pos = start;

        let Some(title_end_rel) = html[start..].find('"') else {
            break;
        };
        let raw_title = &html[start..start + title_end_rel];
        let after_title = start + title_end_rel + 1;

        // Expect ` href=/<slug>>` right after title
        let window_end = (after_title + 950).min(html.len());
        let chunk = &html[after_title..window_end];

        if !chunk.contains("<figure><picture>") {
            continue;
        }
        let Some(href_idx) = chunk.find("href=/") else {
            continue;
        };
        let slug_start = href_idx + 6;
        let slug_end = chunk[slug_start..]
            .find(|c: char| c == '>' || c == ' ' || c == '"' || c == '\'')
            .map(|i| slug_start + i)
            .unwrap_or(slug_start);
        let slug = chunk[slug_start..slug_end].trim_matches('/').to_string();
        if slug.is_empty() || slug.contains(':') || slug.contains('/') {
            continue;
        }

        // Extract `/media/<id>/<filename>.jpg`
        let Some(media_idx) = chunk.find("/media/") else {
            continue;
        };
        let after_media = &chunk[media_idx + 7..];
        let Some(slash_idx) = after_media.find('/') else {
            continue;
        };
        let id = &after_media[..slash_idx];
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        if !seen_ids.insert(id.to_string()) {
            continue;
        }

        let rest = &after_media[slash_idx + 1..];
        let Some(jpg_idx) = rest.find(".jpg") else {
            continue;
        };
        let jpg_file = &rest[..jpg_idx + 4];
        if jpg_file.is_empty() || jpg_file.contains(' ') || jpg_file.contains('<') {
            continue;
        }

        let clean_title = html_unescape_basic(raw_title)
            .replace(" live wallpaper", "")
            .replace(" Live Wallpaper", "")
            .trim()
            .to_string();
        let resolution = if jpg_file.contains("3840x2160") || jpg_file.contains("4k") {
            "4K Live".to_string()
        } else {
            "1080p Live".to_string()
        };

        items.push(PublicLiveWallpaper {
            id: id.to_string(),
            title: if clean_title.is_empty() {
                slug.replace('-', " ")
            } else {
                clean_title
            },
            slug: slug.clone(),
            resolution,
            thumb_url: format!("https://motionbgs.com/i/c/546x308/media/{}/{}", id, jpg_file),
            preview_url: format!("https://motionbgs.com/media/{}/{}.960x540.mp4", id, slug),
            download_url: format!("https://motionbgs.com/dl/hd/{}/", id),
            source: "MotionBGs".to_string(),
        });

        if items.len() >= 36 {
            break;
        }
    }

    items
}

/// Searches thousands of animated 1080p/4K MP4 live wallpapers (anime, gaming, cars, space, cyberpunk, etc.)
/// with automatic anime/gaming alias expansion (e.g. "jjk" -> "jujutsu kaisen").
pub fn search_public_live_wallpapers(query: &str) -> LiveWallpaperSearchResponse {
    let (effective_q, alias_used) = expand_search_aliases(query);
    let url = if effective_q.is_empty() {
        "https://motionbgs.com/".to_string()
    } else {
        format!(
            "https://motionbgs.com/search?q={}",
            url_encode_query(&effective_q)
        )
    };

    let mut items = Vec::new();
    let mut note = None;

    if let Some(html) = fetch_html_url(&url) {
        items = parse_motionbgs_cards(&html);
        if items.is_empty() && !effective_q.is_empty() {
            // Try fallback first word if full phrase had no hits
            if let Some(first_word) = effective_q.split_whitespace().next() {
                if first_word != effective_q {
                    let fb_url = format!(
                        "https://motionbgs.com/search?q={}",
                        url_encode_query(first_word)
                    );
                    if let Some(fb_html) = fetch_html_url(&fb_url) {
                        items = parse_motionbgs_cards(&fb_html);
                    }
                }
            }
        }
        if items.is_empty() {
            note = Some(format!(
                "No animated live wallpapers matched \"{}\". Try shorter keywords like \"gojo\", \"jjk\", \"cyberpunk\", or \"cars\".",
                query.trim()
            ));
        }
    } else {
        note = Some("Could not reach the online live wallpaper catalog — check internet connection or use Built-In 60fps Shaders below.".to_string());
    }

    let total_found = items.len();
    LiveWallpaperSearchResponse {
        items,
        total_found,
        expanded_query: alias_used,
        note,
    }
}

fn download_mp4_to(url: &str, dest: &Path) -> bool {
    let dest_str = dest.to_string_lossy().to_string();
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-4",
        "-sL",
        "--max-time",
        "75",
        "-H",
        "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 GlassTop/0.5",
        "-H",
        "Referer: https://motionbgs.com/",
        "-o",
        &dest_str,
        url,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let Ok(output) = cmd.output() else {
        return false;
    };
    if !output.status.success() {
        let _ = fs::remove_file(dest);
        return false;
    }

    let Ok(meta) = fs::metadata(dest) else {
        return false;
    };
    if meta.len() < 40_000 {
        let _ = fs::remove_file(dest);
        return false;
    }

    // Verify valid MP4/ISOBMFF header ("ftyp" in first 32 bytes) so we never save an HTML error page
    if let Ok(bytes) = fs::read(dest) {
        let head = &bytes[..bytes.len().min(32)];
        if head.windows(4).any(|w| w == b"ftyp") {
            return true;
        }
    }
    let _ = fs::remove_file(dest);
    false
}

/// Downloads an online live wallpaper MP4 into GlassTop's live library folder (with automatic preview fallback).
pub fn download_live_wallpaper(
    id: &str,
    title: &str,
    download_url: &str,
    preview_url: &str,
) -> Result<SavedLiveVideo, String> {
    let clean_stem: String = title
        .chars()
        .take(36)
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let clean_id: String = id.chars().filter(|c| c.is_alphanumeric()).collect();
    let file_id = format!("live-{}-{}", clean_stem.trim_matches('_'), clean_id);
    let dest = live_videos_dir().join(format!("{}.mp4", file_id));

    let already_ok = dest.exists()
        && fs::metadata(&dest).map(|m| m.len()).unwrap_or(0) >= 40_000;

    if !already_ok {
        let ok = download_mp4_to(download_url, &dest)
            || (!preview_url.is_empty() && download_mp4_to(preview_url, &dest));
        if !ok {
            return Err("Failed to download live wallpaper video (network or server error).".into());
        }
    }

    let size_mb = fs::metadata(&dest)
        .map(|m| (m.len() as f32) / (1024.0 * 1024.0))
        .unwrap_or(0.0);

    Ok(SavedLiveVideo {
        id: file_id,
        name: title.trim().to_string(),
        path: dest.to_string_lossy().to_string(),
        ext: "mp4".to_string(),
        size_mb,
    })
}
