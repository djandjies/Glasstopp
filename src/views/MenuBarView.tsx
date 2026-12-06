import React, { useEffect, useState, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Wifi,
  WifiOff,
  Battery,
  BatteryCharging,
  Volume2,
  Volume1,
  VolumeX,
  Search,
  SlidersHorizontal,
  Cpu,
  Command,
  Terminal,
  Diamond,
  CircleDot,
  Music,
  Pin,
  Camera,
  Coffee,
  Monitor,
  StickyNote,
  ClipboardList,
  Smile,
  Pipette,
  Timer,
  Watch,
  EyeOff,
  Sparkles,
  ArrowDownUp,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  SunDim,
  AlertTriangle,
} from "lucide-react";
import { ActiveWindowInfo, MediaInfo, SystemStatus } from "../types";
import { useGlassConfig } from "../lib/useGlassConfig";
import { BlackHoleIcon } from "../components/BlackHoleIcon";

type MenuKey =
  | "system"
  | "app"
  | "file"
  | "edit"
  | "view"
  | "window"
  | "notes"
  | "clipboard"
  | "emoji"
  | "color"
  | "opacity"
  | null;

function formatSpeed(kbps: number): string {
  if (kbps >= 1024) return `${(kbps / 1024).toFixed(1)}M`;
  return `${Math.round(kbps)}K`;
}

export const MenuBarView: React.FC = () => {
  const { config, saveConfig } = useGlassConfig();
  const [activeWin, setActiveWin] = useState<ActiveWindowInfo>({
    hwnd: 0,
    title: "",
    app_name: "Desktop",
    exe_path: "",
    pid: 0,
  });
  const [status, setStatus] = useState<SystemStatus>({
    volume: 60,
    muted: false,
    brightness: 80,
    battery_percent: null,
    battery_charging: true,
    wifi_enabled: true,
    bluetooth_enabled: false,
    dark_mode: true,
    dnd_enabled: false,
    cpu_percent: 0,
    ram_percent: 0,
    net_down_kbps: 0,
    net_up_kbps: 0,
  });
  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const [now, setNow] = useState<Date>(() => new Date());
  const [pinnedTop, setPinnedTop] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  // Pomodoro state
  const [pomoLeft, setPomoLeft] = useState(config.qol.pomodoroMinutes * 60);
  const [pomoRunning, setPomoRunning] = useState(false);

  // Stopwatch state
  const [swSecs, setSwSecs] = useState(0);
  const [swRunning, setSwRunning] = useState(false);

  const menuAnchorRef = useRef<Record<string, number>>({});
  const openMenuRef = useRef<MenuKey>(null);
  const lastClosedRef = useRef<{ key: MenuKey; ts: number }>({ key: null, ts: 0 });
  const wheelLockRef = useRef(0);

  useEffect(() => {
    openMenuRef.current = openMenu;
  }, [openMenu]);

  useEffect(() => {
    setPomoLeft(config.qol.pomodoroMinutes * 60);
    setPomoRunning(false);
  }, [config.qol.pomodoroMinutes]);

  useEffect(() => {
    invoke<ActiveWindowInfo>("get_active_window_cmd").then(setActiveWin).catch(() => {});
    invoke<SystemStatus>("get_system_status_cmd").then(setStatus).catch(() => {});

    const unlistenWin = listen<ActiveWindowInfo>("active-window-changed", (e) => {
      setActiveWin(e.payload);
    });
    const unlistenSys = listen<SystemStatus>("system-status-updated", (e) => {
      setStatus(e.payload);
    });
    const unlistenMedia = listen<MediaInfo>("media-info-updated", (e) => {
      setMedia(e.payload);
    });
    const unlistenPopupClosed = listen("menubar-popup-closed", () => {
      lastClosedRef.current = { key: openMenuRef.current, ts: Date.now() };
      setOpenMenu(null);
    });

    const timer = setInterval(() => setNow(new Date()), 1000);

    return () => {
      clearInterval(timer);
      unlistenWin.then((fn) => fn()).catch(() => {});
      unlistenSys.then((fn) => fn()).catch(() => {});
      unlistenMedia.then((fn) => fn()).catch(() => {});
      unlistenPopupClosed.then((fn) => fn()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!pomoRunning && !swRunning) return;
    const t = setInterval(() => {
      if (pomoRunning) setPomoLeft((prev) => (prev > 0 ? prev - 1 : 0));
      if (swRunning) setSwSecs((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [pomoRunning, swRunning]);

  const popupSpecs: Record<
    Exclude<MenuKey, null>,
    { width: number; height: number; alignRight: boolean }
  > = {
    system: { width: 236, height: 346, alignRight: false },
    app: { width: 236, height: 264, alignRight: false },
    file: { width: 236, height: 252, alignRight: false },
    edit: { width: 236, height: 280, alignRight: false },
    view: { width: 236, height: 206, alignRight: false },
    window: { width: 236, height: 256, alignRight: false },
    notes: { width: 296, height: 270, alignRight: true },
    clipboard: { width: 296, height: 300, alignRight: true },
    emoji: { width: 268, height: 230, alignRight: true },
    color: { width: 272, height: 248, alignRight: true },
    opacity: { width: 256, height: 92, alignRight: true },
  };

  const togglePopup = (key: Exclude<MenuKey, null>, switchOnly = false) => {
    if (!switchOnly) {
      if (openMenu === key) {
        setOpenMenu(null);
        invoke("hide_menubar_popup").catch(() => {});
        return;
      }
      // If clicking the same menu button caused popup blur-close right before this click, keep closed
      if (lastClosedRef.current.key === key && Date.now() - lastClosedRef.current.ts < 250) {
        lastClosedRef.current = { key: null, ts: 0 };
        return;
      }
    }
    const spec = popupSpecs[key];
    const anchorX = menuAnchorRef.current[key] ?? 8;
    setOpenMenu(key);
    invoke("open_menubar_popup", {
      menu: key,
      anchorX,
      alignRight: spec.alignRight,
      width: spec.width,
      height: spec.height,
    }).catch(() => {});
  };

  const handleWheelVolume = (e: React.WheelEvent) => {
    if (!config.qol.scrollMenubarVolume || openMenu) return;
    const nowMs = Date.now();
    if (nowMs - wheelLockRef.current < 60) return;
    wheelLockRef.current = nowMs;
    const delta = e.deltaY < 0 ? 4 : -4;
    const next = Math.max(0, Math.min(100, status.volume + delta));
    setStatus((s) => ({ ...s, volume: next, muted: next === 0 }));
    invoke("set_volume_cmd", { percent: next }).catch(() => {});
  };

  const formatClock = () => {
    const timeOpts: Intl.DateTimeFormatOptions = {
      hour: "numeric",
      minute: "2-digit",
      second: config.menuBar.clockShowSeconds ? "2-digit" : undefined,
      hour12: !config.menuBar.clock24h,
    };
    const timeStr = now.toLocaleTimeString([], timeOpts);
    if (!config.menuBar.clockShowDate) return timeStr;
    const dateStr = now.toLocaleDateString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
    return `${dateStr}  ${timeStr}`;
  };

  const formatWorldClock = () => {
    try {
      const tz = config.qol.worldClockTz || "UTC";
      const label = tz.split("/").pop()?.replace("_", " ") ?? tz;
      const t = now.toLocaleTimeString([], {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
        hour12: !config.menuBar.clock24h,
      });
      return `${label} ${t}`;
    } catch {
      return "";
    }
  };

  const renderLogo = () => {
    switch (config.menuBar.logoStyle) {
      case "none":
        return null;
      case "ring":
        return <CircleDot size={14} className="text-white" />;
      case "diamond":
        return <Diamond size={13.5} className="text-white" />;
      case "command":
        return <Command size={13.5} className="text-white" />;
      case "terminal":
        return <Terminal size={13.5} className="text-white" />;
      case "blackhole":
      default:
        return <BlackHoleIcon size={15} />;
    }
  };

  const VolumeIcon = status.muted || status.volume === 0 ? VolumeX : status.volume < 50 ? Volume1 : Volume2;
  const setAnchor = (key: string) => (el: HTMLButtonElement | null) => {
    if (el) menuAnchorRef.current[key] = el.offsetLeft;
  };

  const isZen = config.qol.zenStealthMode;
  const isHourlyPulse = config.qol.hourlyClockPulse && now.getMinutes() === 0 && now.getSeconds() < 10;
  const lowBattery =
    config.qol.batteryLowAlert &&
    status.battery_percent !== null &&
    !status.battery_charging &&
    status.battery_percent <= 20;

  return (
    <div className="w-full h-full flex flex-col select-none">
      <div
        onWheel={handleWheelVolume}
        onDoubleClick={(e) => {
          if (!config.qol.doubleClickMenubarMute) return;
          if ((e.target as HTMLElement).closest("button")) return;
          invoke<boolean>("toggle_mute_cmd")
            .then((muted) => setStatus((s) => ({ ...s, muted })))
            .catch(() => {});
        }}
        style={{
          height: `${config.menuBar.height}px`,
          borderRadius: config.menuBar.floatingMode
            ? `${Math.min(18, config.glass.cornerRadius)}px`
            : "0px",
        }}
        className={`w-full flex items-center justify-between px-3 text-[12.5px] font-medium text-white/92 shrink-0 ${
          config.menuBar.floatingMode ? "glass-surface" : "glass-surface border-x-0 border-t-0"
        }`}
      >
        {/* Left: System Logo + Active App + Universal Menus */}
        <div className="flex items-center gap-0.5 h-full">
          {config.menuBar.logoStyle !== "none" && (
            <button
              ref={setAnchor("system")}
              onClick={() => togglePopup("system")}
              className={`h-[22px] px-2 rounded-md flex items-center justify-center transition-colors cursor-pointer outline-none ${
                openMenu === "system" ? "bg-white/22" : "hover:bg-white/12"
              }`}
              title="GlassTop System Menu"
            >
              {renderLogo()}
            </button>
          )}

          {!isZen && config.menuBar.showActiveApp && (
            <button
              ref={setAnchor("app")}
              onClick={() => togglePopup("app")}
              onMouseEnter={() => {
                if (openMenu && ["system", "file", "edit", "view", "window"].includes(openMenu)) {
                  togglePopup("app", true);
                }
              }}
              className={`h-[22px] px-2 rounded-md font-semibold tracking-tight text-white max-w-[170px] truncate cursor-pointer transition-colors outline-none ${
                openMenu === "app" ? "bg-white/22" : "hover:bg-white/12"
              }`}
              title="Active Application Actions"
            >
              {activeWin.app_name || "Desktop"}
            </button>
          )}

          {!isZen &&
            config.menuBar.showAppMenus &&
            (["file", "edit", "view", "window"] as const).map((key) => (
              <button
                key={key}
                ref={setAnchor(key)}
                onClick={() => togglePopup(key)}
                onMouseEnter={() => {
                  if (openMenu && ["system", "app", "file", "edit", "view", "window"].includes(openMenu) && openMenu !== key) {
                    togglePopup(key, true);
                  }
                }}
                className={`h-[22px] px-2.5 rounded-md capitalize text-white/85 transition-colors cursor-pointer outline-none ${
                  openMenu === key ? "bg-white/22 text-white" : "hover:bg-white/12 hover:text-white"
                }`}
              >
                {key}
              </button>
            ))}
        </div>

        {/* Right: QoL Addon Pills + System Indicators + Clock */}
        <div className="flex items-center gap-1 h-full">
          {copiedNotice && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/30 text-emerald-300 text-[10.5px]">
              {copiedNotice}
            </span>
          )}

          {!isZen && (
            <>
              {/* Media Pill + Optional Mini Transport Controls */}
              {(config.menuBar.showMediaPill || config.qol.showMenubarMediaControls) && media?.active && (
                <div className="flex items-center gap-1 px-2 h-[20px] rounded-full bg-white/10 border border-white/12 text-[11px] text-white/90">
                  {config.qol.showMenubarMediaControls && (
                    <button
                      onClick={() => invoke("media_control_cmd", { action: "previous" }).catch(() => {})}
                      className="hover:text-white text-white/70 cursor-pointer"
                    >
                      <SkipBack size={10} />
                    </button>
                  )}
                  <button
                    onClick={() => invoke("open_music_panel").catch(() => {})}
                    className="flex items-center gap-1 max-w-[140px] cursor-pointer"
                    title="Open Active Music Tab"
                  >
                    <Music size={10.5} className="shrink-0" style={{ color: config.glass.accentColor }} />
                    <span className="truncate">{media.title}</span>
                  </button>
                  {config.qol.showMenubarMediaControls && (
                    <>
                      <button
                        onClick={() => invoke("media_control_cmd", { action: "play_pause" }).catch(() => {})}
                        className="hover:text-white text-white/85 cursor-pointer"
                      >
                        {media.is_playing ? <Pause size={10} /> : <Play size={10} />}
                      </button>
                      <button
                        onClick={() => invoke("media_control_cmd", { action: "next" }).catch(() => {})}
                        className="hover:text-white text-white/70 cursor-pointer"
                      >
                        <SkipForward size={10} />
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Pomodoro Focus Timer Pill */}
              {config.qol.showPomodoroPill && (
                <button
                  onClick={() => setPomoRunning((r) => !r)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setPomoRunning(false);
                    setPomoLeft(config.qol.pomodoroMinutes * 60);
                  }}
                  className={`flex items-center gap-1 px-2 h-[20px] rounded-full border text-[10.5px] font-mono cursor-pointer ${
                    pomoRunning
                      ? "bg-rose-500/25 border-rose-400/40 text-rose-200"
                      : "bg-white/8 border-white/10 text-white/80 hover:bg-white/14"
                  }`}
                  title="Pomodoro Timer (Left-click: Start/Pause, Right-click: Reset)"
                >
                  <Timer size={10.5} />
                  <span>
                    {Math.floor(pomoLeft / 60)}:{String(pomoLeft % 60).padStart(2, "0")}
                  </span>
                </button>
              )}

              {/* Stopwatch Pill */}
              {config.qol.showStopwatchPill && (
                <button
                  onClick={() => setSwRunning((r) => !r)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSwRunning(false);
                    setSwSecs(0);
                  }}
                  className="flex items-center gap-1 px-2 h-[20px] rounded-full bg-white/8 hover:bg-white/14 border border-white/10 text-[10.5px] font-mono text-white/80 cursor-pointer"
                  title="Stopwatch (Click: Start/Pause, Right-click: Reset)"
                >
                  <Watch size={10.5} />
                  <span>
                    {Math.floor(swSecs / 60)}:{String(swSecs % 60).padStart(2, "0")}
                  </span>
                </button>
              )}

              {/* Network Speed Pill */}
              {config.qol.showNetworkSpeedPill && (
                <div className="flex items-center gap-1 px-2 h-[20px] rounded-full bg-white/8 border border-white/10 text-[10.5px] font-mono text-white/80">
                  <ArrowDownUp size={10} style={{ color: config.glass.accentColor }} />
                  <span>↓{formatSpeed(status.net_down_kbps)}</span>
                  <span>↑{formatSpeed(status.net_up_kbps)}</span>
                </div>
              )}

              {/* CPU/RAM Pill */}
              {config.menuBar.showCpuRam && (
                <div className="flex items-center gap-1 px-2 h-[20px] rounded-full bg-white/8 border border-white/10 text-[10.5px] text-white/80 font-mono">
                  <Cpu size={10.5} style={{ color: config.glass.accentColor }} />
                  <span>{Math.round(status.cpu_percent)}%</span>
                  <span className="opacity-35">|</span>
                  <span>{Math.round(status.ram_percent)}%</span>
                </div>
              )}

              {/* Quick Utility Icon Buttons (QoL Addons) */}
              {config.qol.caffeineKeepAwake && (
                <button
                  onClick={() =>
                    saveConfig({ ...config, qol: { ...config.qol, caffeineKeepAwake: false } })
                  }
                  className="h-[22px] px-1.5 rounded-md bg-amber-500/25 text-amber-300 cursor-pointer"
                  title="Caffeine Active (Screen stays awake) — click to disable"
                >
                  <Coffee size={13} />
                </button>
              )}

              {config.qol.showAlwaysOnTopPin && (
                <button
                  onClick={() => {
                    invoke<boolean>("toggle_always_on_top_cmd")
                      .then((on) => setPinnedTop(on))
                      .catch(() => {});
                  }}
                  className={`h-[22px] px-1.5 rounded-md cursor-pointer transition-colors ${
                    pinnedTop ? "bg-sky-500/30 text-sky-300" : "hover:bg-white/12 text-white/80"
                  }`}
                  title="Pin Active Window Always-On-Top"
                >
                  <Pin size={13} />
                </button>
              )}

              {config.qol.showWindowOpacityControl && (
                <button
                  ref={setAnchor("opacity")}
                  onClick={() => togglePopup("opacity")}
                  className={`h-[22px] px-1.5 rounded-md cursor-pointer outline-none ${
                    openMenu === "opacity" ? "bg-white/20" : "hover:bg-white/12 text-white/80"
                  }`}
                  title="Active Window Opacity Dimmer"
                >
                  <SunDim size={14} />
                </button>
              )}

              {config.qol.showScreenshotPill && (
                <button
                  onClick={() => invoke("power_action_cmd", { action: "screenshot" }).catch(() => {})}
                  className="h-[22px] px-1.5 rounded-md hover:bg-white/12 text-white/80 cursor-pointer outline-none"
                  title="Quick Screenshot Snip"
                >
                  <Camera size={13} />
                </button>
              )}

              {config.qol.showQuickNotesPill && (
                <button
                  ref={setAnchor("notes")}
                  onClick={() => togglePopup("notes")}
                  className={`h-[22px] px-1.5 rounded-md cursor-pointer outline-none ${
                    openMenu === "notes" ? "bg-white/20" : "hover:bg-white/12 text-white/80"
                  }`}
                  title="Quick Notes Scratchpad"
                >
                  <StickyNote size={13} />
                </button>
              )}

              {config.qol.showClipboardHistoryPill && (
                <button
                  ref={setAnchor("clipboard")}
                  onClick={() => togglePopup("clipboard")}
                  className={`h-[22px] px-1.5 rounded-md cursor-pointer outline-none ${
                    openMenu === "clipboard" ? "bg-white/20" : "hover:bg-white/12 text-white/80"
                  }`}
                  title="Clipboard History"
                >
                  <ClipboardList size={13} />
                </button>
              )}

              {config.qol.showEmojiPickerPill && (
                <button
                  ref={setAnchor("emoji")}
                  onClick={() => togglePopup("emoji")}
                  className={`h-[22px] px-1.5 rounded-md cursor-pointer outline-none ${
                    openMenu === "emoji" ? "bg-white/20" : "hover:bg-white/12 text-white/80"
                  }`}
                  title="Quick Emoji & Kaomoji Picker"
                >
                  <Smile size={13} />
                </button>
              )}

              {config.qol.showColorPickerPill && (
                <button
                  ref={setAnchor("color")}
                  onClick={() => togglePopup("color")}
                  className={`h-[22px] px-1.5 rounded-md cursor-pointer outline-none ${
                    openMenu === "color" ? "bg-white/20" : "hover:bg-white/12 text-white/80"
                  }`}
                  title="Quick Color Hex Picker"
                >
                  <Pipette size={13} />
                </button>
              )}

              {config.qol.showRamCleanerPill && (
                <button
                  onClick={() => {
                    invoke("quick_clean_memory_cmd").catch(() => {});
                    setCopiedNotice("Cleaned!");
                    setTimeout(() => setCopiedNotice(null), 1200);
                  }}
                  className="h-[22px] px-1.5 rounded-md hover:bg-white/12 text-emerald-300 cursor-pointer"
                  title="Quick Clean RAM & Recycle Bin"
                >
                  <Sparkles size={13} />
                </button>
              )}

              {config.qol.showDesktopPeekButton && (
                <button
                  onClick={() => invoke("toggle_show_desktop_cmd").catch(() => {})}
                  className="h-[22px] px-1.5 rounded-md hover:bg-white/12 text-white/80 cursor-pointer"
                  title="Show Desktop (Win+D)"
                >
                  <Monitor size={13} />
                </button>
              )}

              {/* Music Tab Direct Button */}
              <button
                onClick={() => invoke("open_music_panel").catch(() => {})}
                className="h-[22px] px-1.5 rounded-md hover:bg-white/12 transition-colors cursor-pointer text-white/85"
                title="Active Music Player"
              >
                <Music size={13} />
              </button>

              {config.menuBar.showWifi && (
                <button
                  onClick={() => invoke("open_wifi_panel").catch(() => {})}
                  className="h-[22px] px-1.5 rounded-md hover:bg-white/12 transition-colors cursor-pointer text-white/85"
                  title="Wi-Fi Networks"
                >
                  {status.wifi_enabled ? <Wifi size={14} /> : <WifiOff size={14} className="text-white/45" />}
                </button>
              )}

              {lowBattery && (
                <div className="flex items-center gap-1 px-2 h-[20px] rounded-full bg-amber-500/30 border border-amber-400/50 text-amber-200 text-[10.5px] animate-pulse">
                  <AlertTriangle size={10.5} />
                  Low {status.battery_percent}%
                </div>
              )}

              {config.menuBar.showBattery && status.battery_percent !== null && !lowBattery && (
                <div
                  className="flex items-center gap-1 px-1.5 h-[22px] rounded-md text-[11.5px] text-white/85"
                  title={`Battery: ${status.battery_percent}%${status.battery_charging ? " (Charging)" : ""}`}
                >
                  <span>{status.battery_percent}%</span>
                  {status.battery_charging ? (
                    <BatteryCharging size={15} className="text-emerald-400" />
                  ) : (
                    <Battery size={15} />
                  )}
                </div>
              )}

              {config.menuBar.showVolume && (
                <button
                  onClick={() => invoke("open_audio_panel").catch(() => {})}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    invoke<boolean>("toggle_mute_cmd")
                      .then((muted) => setStatus((s) => ({ ...s, muted })))
                      .catch(() => {});
                  }}
                  className="h-[22px] px-1.5 rounded-md hover:bg-white/12 transition-colors cursor-pointer text-white/85"
                  title={`Sound Output & Volume: ${status.muted ? "Muted" : `${status.volume}%`} (Right-click to mute)`}
                >
                  <VolumeIcon size={14} />
                </button>
              )}

              {config.menuBar.showSpotlight && (
                <button
                  onClick={() => invoke("toggle_spotlight").catch(() => {})}
                  className="h-[22px] px-1.5 rounded-md hover:bg-white/12 transition-colors cursor-pointer text-white/85"
                  title={`Spotlight (${config.behavior.spotlightHotkey})`}
                >
                  <Search size={13.5} />
                </button>
              )}

              <button
                onClick={() => invoke("toggle_control_center").catch(() => {})}
                className="h-[22px] px-1.5 rounded-md hover:bg-white/12 transition-colors cursor-pointer text-white/85"
                title="Control Center"
              >
                <SlidersHorizontal size={13.5} />
              </button>

              {config.qol.showWorldClock && (
                <span className="px-1.5 text-[11px] text-white/60 font-mono">
                  {formatWorldClock()}
                </span>
              )}
            </>
          )}

          {isZen && (
            <button
              onClick={() =>
                saveConfig({ ...config, qol: { ...config.qol, zenStealthMode: false } })
              }
              className="h-[22px] px-1.5 rounded-md bg-white/12 text-white/80 cursor-pointer"
              title="Exit Zen Stealth Mode"
            >
              <EyeOff size={13} />
            </button>
          )}

          <button
            onClick={() => invoke("toggle_control_center").catch(() => {})}
            className={`h-[22px] px-2 rounded-md hover:bg-white/12 transition-colors cursor-pointer outline-none text-[12px] tracking-tight text-white/95 font-medium ${
              isHourlyPulse ? "ring-1 ring-sky-400 bg-sky-500/20" : ""
            }`}
          >
            {formatClock()}
          </button>
        </div>
      </div>
    </div>
  );
};
