import React, { useState } from "react";
import { Search, Sparkles } from "lucide-react";
import { AppConfig, QolConfig } from "../types";

interface Props {
  config: AppConfig;
  saveConfig: (next: AppConfig) => void;
}

type BooleanQolKey = {
  [K in keyof QolConfig]: QolConfig[K] extends boolean ? K : never;
}[keyof QolConfig];

interface AddonDef {
  key: BooleanQolKey;
  title: string;
  description: string;
  group: "Window & Desktop" | "Audio, Media & Hardware" | "Clock, Focus & Eye-Care" | "Clipboard, Tools & Stealth";
}

const QOL_ADDONS: AddonDef[] = [
  // 1. Window & Desktop Productivity (6)
  {
    key: "showAlwaysOnTopPin",
    title: "Always-On-Top Window Pinner",
    description: "Adds a Pin icon to the Menu Bar to pin/unpin the active Windows app above all other windows.",
    group: "Window & Desktop",
  },
  {
    key: "showWindowOpacityControl",
    title: "Active Window Opacity Dimmer",
    description: "Adds a transparency slider popover in the Menu Bar to make any active Windows app semi-transparent (35%–100%).",
    group: "Window & Desktop",
  },
  {
    key: "showScreenshotPill",
    title: "1-Click Screenshot Snipping Tool",
    description: "Adds a camera icon to the Menu Bar that launches Windows Snipping Tool (ms-screenclip:) instantly.",
    group: "Window & Desktop",
  },
  {
    key: "caffeineKeepAwake",
    title: "Caffeine (Keep Screen Awake)",
    description: "Prevents Windows display sleep and screensavers using SetThreadExecutionState while active.",
    group: "Window & Desktop",
  },
  {
    key: "showDesktopPeekButton",
    title: "Show Desktop Peek Button",
    description: "Adds a monitor icon in the Menu Bar to toggle Show Desktop (Win+D) and reveal your wallpaper.",
    group: "Window & Desktop",
  },
  {
    key: "showQuickNotesPill",
    title: "Quick Notes Scratchpad",
    description: "Adds a sticky-note dropdown in the Menu Bar for instant notes that auto-save to disk.",
    group: "Window & Desktop",
  },

  // 2. Audio, Media & Hardware (5)
  {
    key: "scrollMenubarVolume",
    title: "Scroll Wheel Volume on Menu Bar",
    description: "Scroll your mouse wheel anywhere over the Top Menu Bar to smoothly raise or lower master volume.",
    group: "Audio, Media & Hardware",
  },
  {
    key: "doubleClickMenubarMute",
    title: "Double-Click Menu Bar to Mute",
    description: "Double-click empty space on the Top Menu Bar to toggle system mute on/off.",
    group: "Audio, Media & Hardware",
  },
  {
    key: "showNetworkSpeedPill",
    title: "Live Network Speed Pill (↓/↑)",
    description: "Displays live real-time download and upload bandwidth speeds in the Top Menu Bar.",
    group: "Audio, Media & Hardware",
  },
  {
    key: "batteryLowAlert",
    title: "Low Battery Alert Pill",
    description: "Shows a pulsing amber warning badge in the Menu Bar whenever battery drops below 20% unplugged.",
    group: "Audio, Media & Hardware",
  },
  {
    key: "showMenubarMediaControls",
    title: "Menu Bar Mini Media Transport",
    description: "Adds compact Previous / Play-Pause / Next controls right next to the Now Playing pill in the Menu Bar.",
    group: "Audio, Media & Hardware",
  },

  // 3. Clock, Focus & Eye-Care (5)
  {
    key: "showPomodoroPill",
    title: "Pomodoro Focus Timer Pill",
    description: "Live clickable countdown timer in the Menu Bar (Left-click: Start/Pause, Right-click: Reset).",
    group: "Clock, Focus & Eye-Care",
  },
  {
    key: "showWorldClock",
    title: "Secondary World Clock",
    description: "Displays a second timezone right beside your Menu Bar clock (UTC, Tokyo, London, NYC, etc.).",
    group: "Clock, Focus & Eye-Care",
  },
  {
    key: "showStopwatchPill",
    title: "Quick Stopwatch Pill",
    description: "Compact clickable stopwatch right in the Top Menu Bar (Right-click to reset).",
    group: "Clock, Focus & Eye-Care",
  },
  {
    key: "hourlyClockPulse",
    title: "Hourly Clock Glow Pulse",
    description: "Subtly highlights your Menu Bar clock for 10 seconds at the top of every hour.",
    group: "Clock, Focus & Eye-Care",
  },
  {
    key: "nightWarmthTint",
    title: "Night Warmth Eye-Care Glass Tint",
    description: "Shifts GlassTop's translucent surfaces toward a warm amber evening tint for eye comfort.",
    group: "Clock, Focus & Eye-Care",
  },

  // 4. Clipboard, Tools & Stealth (7)
  {
    key: "showClipboardHistoryPill",
    title: "Clipboard History Viewer (Last 15)",
    description: "Automatically tracks your last 15 copied text snippets with a 1-click re-copy menu in the Menu Bar.",
    group: "Clipboard, Tools & Stealth",
  },
  {
    key: "showEmojiPickerPill",
    title: "Quick Emoji & Kaomoji Picker",
    description: "Adds a smiley popover to the Menu Bar for 1-click copying of favorite emojis and kaomoji.",
    group: "Clipboard, Tools & Stealth",
  },
  {
    key: "showColorPickerPill",
    title: "Quick Color Hex Picker",
    description: "Adds an eyedropper color selector in the Menu Bar to pick any shade and copy its #HEX code.",
    group: "Clipboard, Tools & Stealth",
  },
  {
    key: "showRamCleanerPill",
    title: "1-Click RAM & Trash Cleaner Pill",
    description: "Adds a quick-clean sparkle icon in the Menu Bar to trim memory and empty the Recycle Bin.",
    group: "Clipboard, Tools & Stealth",
  },
  {
    key: "hideDesktopIcons",
    title: "Auto-Hide Desktop Shortcut Icons",
    description: "Hides Windows desktop icons for an ultra-clean wallpaper aesthetic (auto-restored on exit/crash by watchdog).",
    group: "Clipboard, Tools & Stealth",
  },
  {
    key: "zenStealthMode",
    title: "Zen Stealth Menu Bar Mode",
    description: "Strips the Menu Bar down to just the logo + clock for zero-distraction focus.",
    group: "Clipboard, Tools & Stealth",
  },
  {
    key: "showDockPinPlusButton",
    title: "Dock '+' Quick Pin App Button",
    description: "Adds a '+' button on the Dock to browse & pin installed Windows apps in 1 click.",
    group: "Clipboard, Tools & Stealth",
  },
];

const GROUPS = [
  "Window & Desktop",
  "Audio, Media & Hardware",
  "Clock, Focus & Eye-Care",
  "Clipboard, Tools & Stealth",
] as const;

const WORLD_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Paris",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Australia/Sydney",
];

export const QolAddonsTab: React.FC<Props> = ({ config, saveConfig }) => {
  const [filter, setFilter] = useState("");
  const accent = config.glass.accentColor;

  const enabledCount = QOL_ADDONS.filter((a) => config.qol[a.key]).length;
  const q = filter.trim().toLowerCase();

  const toggle = (key: BooleanQolKey) => {
    saveConfig({
      ...config,
      qol: { ...config.qol, [key]: !config.qol[key] },
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-[16px] font-semibold tracking-tight flex items-center gap-2">
            <Sparkles size={16} style={{ color: accent }} />
            Quality-of-Life Addons ({QOL_ADDONS.length})
          </h2>
          <p className="text-[11.5px] text-white/50">
            {enabledCount} of {QOL_ADDONS.length} addons active — every toggle takes effect instantly.
          </p>
        </div>

        <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/8 border border-white/14 w-60">
          <Search size={14} className="text-white/45 shrink-0" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter addons..."
            className="w-full bg-transparent text-[12px] text-white placeholder-white/40 outline-none"
          />
        </div>
      </div>

      {/* Extra Sub-Options for Pomodoro & World Clock when enabled */}
      {(config.qol.showPomodoroPill || config.qol.showWorldClock) && (
        <div className="glass-panel-subtle rounded-2xl p-3.5 flex flex-wrap items-center gap-4">
          {config.qol.showPomodoroPill && (
            <div className="flex items-center gap-2 text-[12px]">
              <span className="text-white/75">Pomodoro Length:</span>
              <select
                value={config.qol.pomodoroMinutes}
                onChange={(e) =>
                  saveConfig({
                    ...config,
                    qol: { ...config.qol, pomodoroMinutes: Number(e.target.value) },
                  })
                }
                className="bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-white text-[12px] outline-none"
              >
                {[15, 25, 30, 45, 50, 60].map((m) => (
                  <option key={m} value={m} className="bg-zinc-900">
                    {m} min
                  </option>
                ))}
              </select>
            </div>
          )}
          {config.qol.showWorldClock && (
            <div className="flex items-center gap-2 text-[12px]">
              <span className="text-white/75">World Clock Timezone:</span>
              <select
                value={config.qol.worldClockTz}
                onChange={(e) =>
                  saveConfig({
                    ...config,
                    qol: { ...config.qol, worldClockTz: e.target.value },
                  })
                }
                className="bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-white text-[12px] outline-none"
              >
                {WORLD_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} className="bg-zinc-900">
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {GROUPS.map((group) => {
        const items = QOL_ADDONS.filter(
          (a) =>
            a.group === group &&
            (!q ||
              a.title.toLowerCase().includes(q) ||
              a.description.toLowerCase().includes(q) ||
              a.group.toLowerCase().includes(q))
        );
        if (items.length === 0) return null;

        return (
          <div key={group} className="space-y-2">
            <div className="text-[11.5px] uppercase tracking-wider text-white/45 font-semibold px-1">
              {group} ({items.length})
            </div>
            <div className="glass-panel-subtle rounded-2xl px-4 py-1">
              {items.map((addon) => {
                const checked = config.qol[addon.key];
                return (
                  <div
                    key={addon.key}
                    className="flex items-center justify-between gap-4 py-2.5 border-b border-white/8 last:border-b-0"
                  >
                    <div>
                      <div className="text-[13px] font-medium text-white/92">{addon.title}</div>
                      <div className="text-[11.5px] text-white/48 mt-0.5">{addon.description}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggle(addon.key)}
                      style={checked ? { backgroundColor: accent } : undefined}
                      className={`w-10 h-5.5 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center ${
                        checked ? "" : "bg-white/18"
                      }`}
                    >
                      <span
                        className={`w-4.5 h-4.5 rounded-full bg-white shadow transition-transform ${
                          checked ? "translate-x-4.5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
