export interface GlassConfig {
  tintColor: string;
  backgroundOpacity: number;
  blurIntensity: number;
  borderGlowOpacity: number;
  accentColor: string;
  saturation: number;
  borderWidth: number;
  cornerRadius: number;
  shadowIntensity: number;
  noiseTexture: boolean;
  accentGlow: boolean;
  fontFamily: "system" | "geometric" | "mono" | "rounded";
  textBrightness: number;
  animationSpeed: "snappy" | "smooth" | "bouncy" | "instant";
}

export interface PinnedApp {
  id: string;
  name: string;
  path: string;
  customIcon: string | null;
}

export interface DockConfig {
  iconSize: number;
  magnificationScale: number;
  hoverSpreadRadius: number;
  position: "bottom" | "left" | "right";
  autoHide: boolean;
  reserveEdgeWhenTaskbarHidden: boolean;
  pinnedApps: PinnedApp[];
  iconGap: number;
  dockPadding: number;
  edgeMargin: number;
  iconRadius: number;
  showTooltips: boolean;
  showRunningUnpinned: boolean;
  showRecycleBin: boolean;
  showIndicators: boolean;
  indicatorStyle: "dot" | "pill" | "bar";
}

export interface MenuBarConfig {
  height: number;
  floatingMode: boolean;
  clock24h: boolean;
  clockShowSeconds: boolean;
  clockShowDate: boolean;
  showWifi: boolean;
  showBattery: boolean;
  showVolume: boolean;
  showSpotlight: boolean;
  showCpuRam: boolean;
  logoStyle: "blackhole" | "ring" | "diamond" | "command" | "terminal" | "none";
  showActiveApp: boolean;
  showAppMenus: boolean;
  showMediaPill: boolean;
  floatingMargin: number;
}

export interface BehaviorConfig {
  hideWindowsTaskbar: boolean;
  spotlightHotkey: string;
  launchOnStartup: boolean;
  autoHideInFullscreen: boolean;
  clickFocusedToMinimize: boolean;
}

export interface WallpaperConfig {
  currentPath: string;
  fitMode: "fill" | "fit" | "stretch" | "center" | "span";
  slideshowEnabled: boolean;
  slideshowIntervalMinutes: number;
  favorites: string[];
  liveEnabled: boolean;
  liveMode: "shader" | "video";
  liveShader:
    | "blackhole"
    | "cursed_energy"
    | "matrix"
    | "starfield"
    | "aurora"
    | "synthwave"
    | "plasma"
    | "sakura";
  liveVideoPath: string;
  liveSpeed: number;
  liveMuted: boolean;
  liveVolume: number;
  liveBrightness: number;
  autoPauseLiveInFullscreen: boolean;
}

export interface QolConfig {
  showWindowOpacityControl: boolean;
  showAlwaysOnTopPin: boolean;
  showScreenshotPill: boolean;
  caffeineKeepAwake: boolean;
  showDesktopPeekButton: boolean;
  showQuickNotesPill: boolean;
  scrollMenubarVolume: boolean;
  doubleClickMenubarMute: boolean;
  showNetworkSpeedPill: boolean;
  batteryLowAlert: boolean;
  showMenubarMediaControls: boolean;
  showPomodoroPill: boolean;
  pomodoroMinutes: number;
  showWorldClock: boolean;
  worldClockTz: string;
  showStopwatchPill: boolean;
  hourlyClockPulse: boolean;
  nightWarmthTint: boolean;
  showColorPickerPill: boolean;
  showClipboardHistoryPill: boolean;
  showEmojiPickerPill: boolean;
  showRamCleanerPill: boolean;
  hideDesktopIcons: boolean;
  zenStealthMode: boolean;
  showDockPinPlusButton: boolean;
}

export interface AppConfig {
  glass: GlassConfig;
  dock: DockConfig;
  menuBar: MenuBarConfig;
  behavior: BehaviorConfig;
  wallpaper: WallpaperConfig;
  qol: QolConfig;
}

export interface ActiveWindowInfo {
  hwnd: number;
  title: string;
  app_name: string;
  exe_path: string;
  pid: number;
}

export interface RunningApp {
  app_name: string;
  exe_path: string;
  icon_base64: string | null;
  hwnds: number[];
  titles: string[];
  is_focused: boolean;
}

export interface RecycleBinStatus {
  item_count: number;
  size_bytes: number;
  is_empty: boolean;
}

export interface SystemStatus {
  volume: number;
  muted: boolean;
  brightness: number;
  battery_percent: number | null;
  battery_charging: boolean;
  wifi_enabled: boolean;
  bluetooth_enabled: boolean;
  dark_mode: boolean;
  dnd_enabled: boolean;
  cpu_percent: number;
  ram_percent: number;
  net_down_kbps: number;
  net_up_kbps: number;
}

export interface MediaInfo {
  active: boolean;
  title: string;
  artist: string;
  album: string;
  source_app: string;
  is_playing: boolean;
  position_secs: number;
  duration_secs: number;
  thumbnail_base64: string | null;
}

export interface AudioOutputDevice {
  id: string;
  name: string;
  isDefault: boolean;
  deviceType: "monitor" | "headset" | "speakers" | "digital" | "virtual" | string;
}

export interface WifiNetwork {
  ssid: string;
  signal: number;
  security: string;
  band: string;
  connected: boolean;
  saved: boolean;
}

export interface WifiDetails {
  interfaceName: string;
  enabled: boolean;
  connectedSsid: string | null;
  signal: number;
  band: string;
  speedMbps: string;
  networks: WifiNetwork[];
}

export interface SpotlightItem {
  id: string;
  title: string;
  subtitle: string;
  category: "app" | "window" | "setting" | "file" | "command" | "calc" | "web";
  target: string;
  iconBase64: string | null;
  hwnd: number | null;
}

export interface PublicWallpaper {
  id: string;
  title: string;
  author: string;
  category: string;
  tags: string[];
  resolution: string;
  thumbUrl: string;
  fullUrl: string;
  source: "preset" | "wallhaven" | "reddit";
}

export interface SavedWallpaper {
  id: string;
  name: string;
  path: string;
  previewDataUrl: string | null;
}

export interface SavedLiveVideo {
  id: string;
  name: string;
  path: string;
  ext: string;
  sizeMb: number;
}

export interface PublicLiveWallpaper {
  id: string;
  title: string;
  slug: string;
  resolution: string;
  thumbUrl: string;
  previewUrl: string;
  downloadUrl: string;
  source: string;
}

export interface LiveWallpaperSearchResponse {
  items: PublicLiveWallpaper[];
  totalFound: number;
  expandedQuery: string | null;
  note: string | null;
}

export interface WallpaperSearchResponse {
  items: PublicWallpaper[];
  liveSource: string;
  totalResults: number;
  hasMore: boolean;
  expandedQuery: string | null;
  note: string | null;
}

export const DEFAULT_CONFIG: AppConfig = {
  glass: {
    tintColor: "#16161a",
    backgroundOpacity: 0.65,
    blurIntensity: 24,
    borderGlowOpacity: 0.14,
    accentColor: "#60a5fa",
    saturation: 165,
    borderWidth: 1,
    cornerRadius: 22,
    shadowIntensity: 0.48,
    noiseTexture: false,
    accentGlow: false,
    fontFamily: "system",
    textBrightness: 0.95,
    animationSpeed: "smooth",
  },
  dock: {
    iconSize: 48,
    magnificationScale: 1.65,
    hoverSpreadRadius: 140,
    position: "bottom",
    autoHide: false,
    reserveEdgeWhenTaskbarHidden: false,
    pinnedApps: [],
    iconGap: 8,
    dockPadding: 10,
    edgeMargin: 10,
    iconRadius: 13,
    showTooltips: true,
    showRunningUnpinned: true,
    showRecycleBin: true,
    showIndicators: true,
    indicatorStyle: "dot",
  },
  menuBar: {
    height: 28,
    floatingMode: false,
    clock24h: false,
    clockShowSeconds: false,
    clockShowDate: true,
    showWifi: true,
    showBattery: true,
    showVolume: true,
    showSpotlight: true,
    showCpuRam: false,
    logoStyle: "blackhole",
    showActiveApp: true,
    showAppMenus: true,
    showMediaPill: false,
    floatingMargin: 12,
  },
  behavior: {
    hideWindowsTaskbar: false,
    spotlightHotkey: "Alt+Space",
    launchOnStartup: false,
    autoHideInFullscreen: true,
    clickFocusedToMinimize: true,
  },
  wallpaper: {
    currentPath: "",
    fitMode: "fill",
    slideshowEnabled: false,
    slideshowIntervalMinutes: 30,
    favorites: [],
    liveEnabled: false,
    liveMode: "shader",
    liveShader: "blackhole",
    liveVideoPath: "",
    liveSpeed: 1.0,
    liveMuted: true,
    liveVolume: 0.0,
    liveBrightness: 1.0,
    autoPauseLiveInFullscreen: true,
  },
  qol: {
    showWindowOpacityControl: false,
    showAlwaysOnTopPin: true,
    showScreenshotPill: true,
    caffeineKeepAwake: false,
    showDesktopPeekButton: false,
    showQuickNotesPill: true,
    scrollMenubarVolume: true,
    doubleClickMenubarMute: false,
    showNetworkSpeedPill: false,
    batteryLowAlert: true,
    showMenubarMediaControls: false,
    showPomodoroPill: false,
    pomodoroMinutes: 25,
    showWorldClock: false,
    worldClockTz: "UTC",
    showStopwatchPill: false,
    hourlyClockPulse: false,
    nightWarmthTint: false,
    showColorPickerPill: false,
    showClipboardHistoryPill: true,
    showEmojiPickerPill: false,
    showRamCleanerPill: false,
    hideDesktopIcons: false,
    zenStealthMode: false,
    showDockPinPlusButton: true,
  },
};
