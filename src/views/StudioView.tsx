import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Palette,
  LayoutGrid,
  PanelTop,
  Cpu,
  RotateCcw,
  Upload,
  Trash2,
  X,
  Minus,
  Maximize2,
  FileJson,
  Sparkles,
  Image as ImageIcon,
  Plus,
  ArrowUp,
  ArrowDown,
  FolderOpen,
  Gamepad2,
  Wand2,
  Search,
  Pin,
  Check,
  AppWindow,
} from "lucide-react";
import { AppConfig, GlassConfig, SpotlightItem } from "../types";
import { useGlassConfig } from "../lib/useGlassConfig";
import { BlackHoleIcon } from "../components/BlackHoleIcon";
import { WallpaperEngineTab } from "../components/WallpaperEngineTab";
import { QolAddonsTab } from "../components/QolAddonsTab";

type TabId = "themes" | "glass" | "wallpaper" | "dock" | "menubar" | "qol" | "behavior";

const ACCENT_PRESETS = [
  "#60a5fa",
  "#a78bfa",
  "#34d399",
  "#f472b6",
  "#fbbf24",
  "#fb7185",
  "#22d3ee",
  "#f97316",
];

const TINT_PRESETS = [
  { label: "Obsidian", hex: "#16161a" },
  { label: "Void Black", hex: "#060609" },
  { label: "Midnight", hex: "#0f172a" },
  { label: "Slate", hex: "#1e2028" },
  { label: "Nebula", hex: "#1a1325" },
  { label: "Deep Sea", hex: "#091c24" },
  { label: "Forest", hex: "#0c1d16" },
  { label: "Crimson", hex: "#210e15" },
];

interface ThemePreset {
  name: string;
  tagline: string;
  glass: Partial<GlassConfig>;
  dock?: Partial<AppConfig["dock"]>;
  menuBar?: Partial<AppConfig["menuBar"]>;
}

const THEME_PRESETS: ThemePreset[] = [
  {
    name: "Black Hole Void",
    tagline: "Deep singularity black with luminous photon blue accent",
    glass: {
      tintColor: "#0a0a0f",
      backgroundOpacity: 0.72,
      blurIntensity: 28,
      saturation: 180,
      borderGlowOpacity: 0.16,
      accentColor: "#60a5fa",
      accentGlow: true,
      noiseTexture: false,
      cornerRadius: 22,
    },
    dock: { iconRadius: 14, indicatorStyle: "bar" },
    menuBar: { logoStyle: "blackhole", floatingMode: false },
  },
  {
    name: "macOS Sonoma Dark",
    tagline: "Classic sleek dark frosted charcoal with subtle specular rim",
    glass: {
      tintColor: "#18181d",
      backgroundOpacity: 0.62,
      blurIntensity: 26,
      saturation: 175,
      borderGlowOpacity: 0.15,
      accentColor: "#3b82f6",
      accentGlow: false,
      noiseTexture: false,
      cornerRadius: 22,
    },
    dock: { iconRadius: 13, indicatorStyle: "dot" },
    menuBar: { logoStyle: "blackhole", floatingMode: false },
  },
  {
    name: "Cyberpunk Neon",
    tagline: "High-vibrancy violet glass with glowing magenta accent",
    glass: {
      tintColor: "#140b24",
      backgroundOpacity: 0.7,
      blurIntensity: 22,
      saturation: 220,
      borderGlowOpacity: 0.28,
      accentColor: "#f472b6",
      accentGlow: true,
      noiseTexture: true,
      cornerRadius: 16,
    },
    dock: { iconRadius: 10, indicatorStyle: "bar" },
    menuBar: { logoStyle: "terminal", floatingMode: true },
  },
  {
    name: "Arctic Frosted",
    tagline: "Airy translucent slate with heavy frost grain & cyan rim",
    glass: {
      tintColor: "#142230",
      backgroundOpacity: 0.45,
      blurIntensity: 36,
      saturation: 200,
      borderGlowOpacity: 0.24,
      accentColor: "#22d3ee",
      accentGlow: true,
      noiseTexture: true,
      cornerRadius: 26,
    },
    dock: { iconRadius: 16, indicatorStyle: "pill" },
    menuBar: { logoStyle: "ring", floatingMode: true },
  },
  {
    name: "Emerald Matrix",
    tagline: "Terminal-inspired dark emerald glass with monospace typography",
    glass: {
      tintColor: "#081711",
      backgroundOpacity: 0.78,
      blurIntensity: 18,
      saturation: 160,
      borderGlowOpacity: 0.22,
      accentColor: "#34d399",
      accentGlow: true,
      fontFamily: "mono",
      cornerRadius: 12,
    },
    dock: { iconRadius: 8, indicatorStyle: "bar" },
    menuBar: { logoStyle: "terminal", showCpuRam: true, floatingMode: false },
  },
  {
    name: "Sunset Ember",
    tagline: "Warm obsidian amber glass with fiery orange highlights",
    glass: {
      tintColor: "#1f1210",
      backgroundOpacity: 0.68,
      blurIntensity: 26,
      saturation: 185,
      borderGlowOpacity: 0.2,
      accentColor: "#f97316",
      accentGlow: true,
      cornerRadius: 22,
    },
    dock: { iconRadius: 14, indicatorStyle: "pill" },
    menuBar: { logoStyle: "diamond", floatingMode: true },
  },
  {
    name: "Sakura Glass",
    tagline: "Soft plum translucency with rounded pastel pink glow",
    glass: {
      tintColor: "#211420",
      backgroundOpacity: 0.56,
      blurIntensity: 32,
      saturation: 195,
      borderGlowOpacity: 0.22,
      accentColor: "#fb7185",
      accentGlow: true,
      fontFamily: "rounded",
      cornerRadius: 28,
    },
    dock: { iconRadius: 18, indicatorStyle: "dot" },
    menuBar: { logoStyle: "blackhole", floatingMode: true },
  },
  {
    name: "Pure Ultra-Minimal",
    tagline: "Ultra-clear stealth HUD with razor-thin borders & zero clutter",
    glass: {
      tintColor: "#0d0d10",
      backgroundOpacity: 0.35,
      blurIntensity: 20,
      saturation: 140,
      borderGlowOpacity: 0.1,
      accentColor: "#e4e4e7",
      accentGlow: false,
      noiseTexture: false,
      cornerRadius: 18,
    },
    dock: { iconRadius: 12, indicatorStyle: "dot" },
    menuBar: { logoStyle: "ring", floatingMode: false },
  },
];

const ToggleRow: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  onChange: (val: boolean) => void;
  accent: string;
}> = ({ label, description, checked, onChange, accent }) => (
  <div className="flex items-center justify-between gap-4 py-2.5 border-b border-white/8 last:border-b-0">
    <div>
      <div className="text-[13px] font-medium text-white/92">{label}</div>
      {description && <div className="text-[11.5px] text-white/48 mt-0.5">{description}</div>}
    </div>
    <button
      type="button"
      onClick={() => onChange(!checked)}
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

const SliderRow: React.FC<{
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (val: number) => void;
}> = ({ label, valueLabel, min, max, step = 1, value, onChange }) => (
  <div className="py-2.5 border-b border-white/8 last:border-b-0">
    <div className="flex items-center justify-between text-[13px] mb-2">
      <span className="font-medium text-white/92">{label}</span>
      <span className="font-mono text-[11.5px] text-white/55">{valueLabel}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="glass-slider"
    />
  </div>
);

export const StudioView: React.FC = () => {
  const { config, saveConfig } = useGlassConfig();
  const [tab, setTab] = useState<TabId>("themes");
  const [configPath, setConfigPath] = useState("");
  const [hotkeyDraft, setHotkeyDraft] = useState(config.behavior.spotlightHotkey);
  const [newAppName, setNewAppName] = useState("");
  const [newAppPath, setNewAppPath] = useState("");
  const [appBrowserQuery, setAppBrowserQuery] = useState("");
  const [installedApps, setInstalledApps] = useState<SpotlightItem[]>([]);
  const [iconTargetId, setIconTargetId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    invoke<string>("get_config_path").then(setConfigPath).catch(() => {});
    const unlisten = listen<string>("studio-open-tab", (e) => {
      const target = e.payload as TabId;
      if (["themes", "glass", "wallpaper", "dock", "menubar", "qol", "behavior"].includes(target)) {
        setTab(target);
      }
    });
    return () => {
      unlisten.then((fn) => fn()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (tab !== "dock") return;
    const h = setTimeout(() => {
      invoke<SpotlightItem[]>("list_installed_apps_cmd", { query: appBrowserQuery })
        .then(setInstalledApps)
        .catch(() => {});
    }, 60);
    return () => clearTimeout(h);
  }, [tab, appBrowserQuery]);

  useEffect(() => {
    setHotkeyDraft(config.behavior.spotlightHotkey);
  }, [config.behavior.spotlightHotkey]);

  const accent = config.glass.accentColor;

  const applyThemePreset = (preset: ThemePreset) => {
    saveConfig({
      ...config,
      glass: { ...config.glass, ...preset.glass },
      dock: { ...config.dock, ...(preset.dock ?? {}) },
      menuBar: { ...config.menuBar, ...(preset.menuBar ?? {}) },
    });
  };

  const handleIconUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !iconTargetId) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) return;
      const next = config.dock.pinnedApps.map((p) =>
        p.id === iconTargetId ? { ...p, customIcon: dataUrl } : p
      );
      saveConfig({ ...config, dock: { ...config.dock, pinnedApps: next } });
      setIconTargetId(null);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const movePinnedApp = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= config.dock.pinnedApps.length) return;
    const next = [...config.dock.pinnedApps];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    saveConfig({ ...config, dock: { ...config.dock, pinnedApps: next } });
  };

  const addPinnedApp = (e: React.FormEvent) => {
    e.preventDefault();
    const path = newAppPath.trim().replace(/^"|"$/g, "");
    if (!path) return;
    const name =
      newAppName.trim() ||
      path
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.(exe|lnk)$/i, "") ||
      "App";
    saveConfig({
      ...config,
      dock: {
        ...config.dock,
        pinnedApps: [
          ...config.dock.pinnedApps,
          { id: `pin-${Date.now()}`, name, path, customIcon: null },
        ],
      },
    });
    setNewAppName("");
    setNewAppPath("");
  };

  const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: "themes", label: "Theme Presets", icon: <Sparkles size={15} /> },
    { id: "glass", label: "Glass & Typography", icon: <Palette size={15} /> },
    { id: "wallpaper", label: "Wallpaper Engine", icon: <ImageIcon size={15} /> },
    { id: "dock", label: "Dock & Pin Apps", icon: <LayoutGrid size={15} /> },
    { id: "menubar", label: "Menu Bar & Widgets", icon: <PanelTop size={15} /> },
    { id: "qol", label: "QoL Addons (23)", icon: <Wand2 size={15} /> },
    { id: "behavior", label: "Behavior & Gaming", icon: <Gamepad2 size={15} /> },
  ];

  return (
    <div className="w-full h-full glass-surface rounded-2xl flex flex-col overflow-hidden text-white">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.ico"
        className="hidden"
        onChange={handleIconUpload}
      />

      {/* Draggable Custom macOS Titlebar with Working Traffic Lights */}
      <div
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          getCurrentWindow().startDragging().catch(() => {});
        }}
        className="h-11 px-4 border-b border-white/10 flex items-center justify-between shrink-0 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-2">
          <button
            onClick={() => invoke("close_studio").catch(() => {})}
            className="w-3.5 h-3.5 rounded-full bg-rose-500 hover:bg-rose-400 flex items-center justify-center group cursor-pointer"
            title="Close Studio"
          >
            <X size={8} className="text-black/80 opacity-0 group-hover:opacity-100" />
          </button>
          <button
            onClick={() => getCurrentWindow().minimize().catch(() => {})}
            className="w-3.5 h-3.5 rounded-full bg-amber-400 hover:bg-amber-300 flex items-center justify-center group cursor-pointer"
            title="Minimize Studio"
          >
            <Minus size={8} className="text-black/80 opacity-0 group-hover:opacity-100" />
          </button>
          <button
            onClick={() => getCurrentWindow().toggleMaximize().catch(() => {})}
            className="w-3.5 h-3.5 rounded-full bg-emerald-400 hover:bg-emerald-300 flex items-center justify-center group cursor-pointer"
            title="Maximize / Restore Studio"
          >
            <Maximize2 size={7} className="text-black/80 opacity-0 group-hover:opacity-100" />
          </button>

          <div className="ml-2.5 flex items-center gap-2">
            <BlackHoleIcon size={17} />
            <span className="text-[13.5px] font-semibold tracking-tight">
              GlassTop Customization Studio
            </span>
          </div>
        </div>

        <button
          onClick={() => invoke("reset_config").catch(() => {})}
          className="px-2.5 py-1 rounded-lg bg-white/8 hover:bg-white/14 border border-white/10 text-[11.5px] text-white/80 flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw size={12} />
          Reset Defaults
        </button>
      </div>

      {/* Main Split Content */}
      <div className="flex-1 flex min-h-0">
        {/* Sidebar */}
        <aside className="w-56 border-r border-white/10 p-3 flex flex-col gap-1 shrink-0 bg-black/18">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                style={
                  active
                    ? { backgroundColor: `${accent}30`, borderColor: `${accent}60` }
                    : undefined
                }
                className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-2.5 text-[13px] font-medium transition-all cursor-pointer border ${
                  active
                    ? "text-white"
                    : "border-transparent text-white/65 hover:text-white hover:bg-white/8"
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}

          <div className="mt-auto p-2.5 rounded-xl bg-white/5 border border-white/8 text-[11px] text-white/50">
            <div className="flex items-center gap-1.5 text-white/75 font-medium mb-1">
              <FileJson size={12} />
              Live Hot-Reload
            </div>
            Every slider, theme &amp; wallpaper updates instantly across all GlassTop overlays.
          </div>
        </aside>

        {/* Settings Panel */}
        <main className="flex-1 overflow-y-auto p-6">
          {tab === "themes" && (
            <div className="space-y-4">
              <div>
                <h2 className="text-[16px] font-semibold tracking-tight">One-Click Theme Presets</h2>
                <p className="text-[12px] text-white/50 mt-0.5">
                  Instantly transform GlassTop's glass tint, blur, borders, glow, and dock style. Fine-tune any detail afterward in the other tabs.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {THEME_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    onClick={() => applyThemePreset(preset)}
                    className="glass-panel-subtle hover:bg-white/10 rounded-2xl p-4 text-left transition-all cursor-pointer group border border-white/10 hover:border-white/25"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[13.5px] font-semibold text-white">
                        {preset.name}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-4 h-4 rounded-full border border-white/30"
                          style={{ backgroundColor: preset.glass.tintColor }}
                        />
                        <span
                          className="w-4 h-4 rounded-full border border-white/30"
                          style={{ backgroundColor: preset.glass.accentColor }}
                        />
                      </div>
                    </div>
                    <p className="text-[11.5px] text-white/55 leading-relaxed">
                      {preset.tagline}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === "glass" && (
            <div className="space-y-4">
              <h2 className="text-[16px] font-semibold tracking-tight">Glass, Borders &amp; Typography</h2>
              <div className="glass-panel-subtle rounded-2xl px-4 py-2">
                <div className="py-2.5 border-b border-white/8">
                  <div className="text-[13px] font-medium mb-2">Glass Tint Color</div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {TINT_PRESETS.map((p) => (
                      <button
                        key={p.hex}
                        onClick={() =>
                          saveConfig({ ...config, glass: { ...config.glass, tintColor: p.hex } })
                        }
                        className={`px-2.5 py-1 rounded-lg border text-[11.5px] flex items-center gap-1.5 cursor-pointer ${
                          config.glass.tintColor.toLowerCase() === p.hex
                            ? "border-white/55 bg-white/15"
                            : "border-white/10 bg-white/5 hover:bg-white/10"
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-white/30"
                          style={{ backgroundColor: p.hex }}
                        />
                        {p.label}
                      </button>
                    ))}
                    <input
                      type="color"
                      value={config.glass.tintColor}
                      onChange={(e) =>
                        saveConfig({
                          ...config,
                          glass: { ...config.glass, tintColor: e.target.value },
                        })
                      }
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                    />
                  </div>
                </div>

                <SliderRow
                  label="Background Opacity"
                  valueLabel={`${Math.round(config.glass.backgroundOpacity * 100)}%`}
                  min={0}
                  max={1}
                  step={0.01}
                  value={config.glass.backgroundOpacity}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, backgroundOpacity: v } })
                  }
                />

                <SliderRow
                  label="Frosted Blur Intensity"
                  valueLabel={`${config.glass.blurIntensity}px`}
                  min={0}
                  max={60}
                  value={config.glass.blurIntensity}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, blurIntensity: v } })
                  }
                />

                <SliderRow
                  label="Backdrop Vibrancy / Saturation"
                  valueLabel={`${config.glass.saturation}%`}
                  min={100}
                  max={250}
                  step={5}
                  value={config.glass.saturation}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, saturation: v } })
                  }
                />

                <SliderRow
                  label="Specular Border Glow Opacity"
                  valueLabel={`${Math.round(config.glass.borderGlowOpacity * 100)}%`}
                  min={0}
                  max={0.6}
                  step={0.01}
                  value={config.glass.borderGlowOpacity}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, borderGlowOpacity: v } })
                  }
                />

                <SliderRow
                  label="Border Thickness"
                  valueLabel={`${config.glass.borderWidth}px`}
                  min={0}
                  max={3}
                  value={config.glass.borderWidth}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, borderWidth: v } })
                  }
                />

                <SliderRow
                  label="Surface Corner Radius"
                  valueLabel={`${config.glass.cornerRadius}px`}
                  min={0}
                  max={32}
                  value={config.glass.cornerRadius}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, cornerRadius: v } })
                  }
                />

                <SliderRow
                  label="Ambient Drop Shadow Intensity"
                  valueLabel={`${Math.round(config.glass.shadowIntensity * 100)}%`}
                  min={0}
                  max={0.9}
                  step={0.02}
                  value={config.glass.shadowIntensity}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, shadowIntensity: v } })
                  }
                />

                <SliderRow
                  label="Text Brightness"
                  valueLabel={`${Math.round(config.glass.textBrightness * 100)}%`}
                  min={0.65}
                  max={1}
                  step={0.01}
                  value={config.glass.textBrightness}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, textBrightness: v } })
                  }
                />

                <div className="py-2.5 border-b border-white/8">
                  <div className="text-[13px] font-medium mb-2">Accent Color</div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    {ACCENT_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        onClick={() =>
                          saveConfig({ ...config, glass: { ...config.glass, accentColor: hex } })
                        }
                        style={{ backgroundColor: hex }}
                        className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                          config.glass.accentColor.toLowerCase() === hex
                            ? "scale-115 ring-2 ring-white ring-offset-2 ring-offset-black/40"
                            : "hover:scale-105"
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      value={config.glass.accentColor}
                      onChange={(e) =>
                        saveConfig({
                          ...config,
                          glass: { ...config.glass, accentColor: e.target.value },
                        })
                      }
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                    />
                  </div>
                </div>

                <ToggleRow
                  label="Ambient Accent Glow Halo"
                  description="Adds a subtle colored aura matching your accent around floating glass surfaces."
                  checked={config.glass.accentGlow}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, accentGlow: v } })
                  }
                  accent={accent}
                />

                <ToggleRow
                  label="Frosted Glass Grain Texture"
                  description="Adds fine micro-noise frost texture over translucent surfaces."
                  checked={config.glass.noiseTexture}
                  onChange={(v) =>
                    saveConfig({ ...config, glass: { ...config.glass, noiseTexture: v } })
                  }
                  accent={accent}
                />

                <div className="py-2.5 border-b border-white/8 flex items-center justify-between">
                  <span className="text-[13px] font-medium">UI Typography Font</span>
                  <div className="flex gap-1.5">
                    {(["system", "geometric", "rounded", "mono"] as const).map((f) => (
                      <button
                        key={f}
                        onClick={() =>
                          saveConfig({ ...config, glass: { ...config.glass, fontFamily: f } })
                        }
                        style={config.glass.fontFamily === f ? { backgroundColor: accent } : undefined}
                        className={`px-2.5 py-1 rounded-lg text-[11.5px] capitalize cursor-pointer ${
                          config.glass.fontFamily === f
                            ? "text-white font-medium"
                            : "bg-white/10 text-white/65 hover:bg-white/16"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-[13px] font-medium">Spring Animation Feel</span>
                  <div className="flex gap-1.5">
                    {(["snappy", "smooth", "bouncy", "instant"] as const).map((spd) => (
                      <button
                        key={spd}
                        onClick={() =>
                          saveConfig({ ...config, glass: { ...config.glass, animationSpeed: spd } })
                        }
                        style={
                          config.glass.animationSpeed === spd
                            ? { backgroundColor: accent }
                            : undefined
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11.5px] capitalize cursor-pointer ${
                          config.glass.animationSpeed === spd
                            ? "text-white font-medium"
                            : "bg-white/10 text-white/65 hover:bg-white/16"
                        }`}
                      >
                        {spd}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "wallpaper" && (
            <WallpaperEngineTab config={config} saveConfig={saveConfig} />
          )}

          {tab === "qol" && (
            <QolAddonsTab config={config} saveConfig={saveConfig} />
          )}

          {tab === "dock" && (
            <div className="space-y-4">
              <h2 className="text-[16px] font-semibold tracking-tight">Dock Studio</h2>
              <div className="glass-panel-subtle rounded-2xl px-4 py-2">
                <SliderRow
                  label="Base Icon Size"
                  valueLabel={`${config.dock.iconSize}px`}
                  min={28}
                  max={80}
                  value={config.dock.iconSize}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, iconSize: v } })
                  }
                />
                <SliderRow
                  label="Magnification Scale Factor"
                  valueLabel={`${config.dock.magnificationScale.toFixed(2)}×`}
                  min={1}
                  max={2.4}
                  step={0.05}
                  value={config.dock.magnificationScale}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, magnificationScale: v } })
                  }
                />
                <SliderRow
                  label="Hover Spread Radius"
                  valueLabel={`${config.dock.hoverSpreadRadius}px`}
                  min={60}
                  max={300}
                  step={5}
                  value={config.dock.hoverSpreadRadius}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, hoverSpreadRadius: v } })
                  }
                />
                <SliderRow
                  label="Icon Spacing / Gap"
                  valueLabel={`${config.dock.iconGap}px`}
                  min={2}
                  max={20}
                  value={config.dock.iconGap}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, iconGap: v } })
                  }
                />
                <SliderRow
                  label="Dock Inner Padding"
                  valueLabel={`${config.dock.dockPadding}px`}
                  min={4}
                  max={24}
                  value={config.dock.dockPadding}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, dockPadding: v } })
                  }
                />
                <SliderRow
                  label="Screen Edge Floating Offset"
                  valueLabel={`${config.dock.edgeMargin}px`}
                  min={0}
                  max={36}
                  value={config.dock.edgeMargin}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, edgeMargin: v } })
                  }
                />
                <SliderRow
                  label="Icon Corner Shape (Square → Circle)"
                  valueLabel={`${config.dock.iconRadius}px`}
                  min={4}
                  max={32}
                  value={config.dock.iconRadius}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, iconRadius: v } })
                  }
                />

                <div className="py-2.5 border-b border-white/8 flex items-center justify-between">
                  <span className="text-[13px] font-medium">Dock Position</span>
                  <div className="flex gap-1.5">
                    {(["bottom", "left", "right"] as const).map((pos) => (
                      <button
                        key={pos}
                        onClick={() =>
                          saveConfig({ ...config, dock: { ...config.dock, position: pos } })
                        }
                        style={
                          config.dock.position === pos ? { backgroundColor: accent } : undefined
                        }
                        className={`px-3 py-1 rounded-lg text-[12px] capitalize cursor-pointer transition-colors ${
                          config.dock.position === pos
                            ? "text-white font-medium"
                            : "bg-white/10 text-white/70 hover:bg-white/16"
                        }`}
                      >
                        {pos}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="py-2.5 border-b border-white/8 flex items-center justify-between">
                  <span className="text-[13px] font-medium">Running Indicator Style</span>
                  <div className="flex gap-1.5">
                    {(["dot", "pill", "bar"] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() =>
                          saveConfig({ ...config, dock: { ...config.dock, indicatorStyle: st } })
                        }
                        style={
                          config.dock.indicatorStyle === st
                            ? { backgroundColor: accent }
                            : undefined
                        }
                        className={`px-3 py-1 rounded-lg text-[12px] capitalize cursor-pointer ${
                          config.dock.indicatorStyle === st
                            ? "text-white font-medium"
                            : "bg-white/10 text-white/70 hover:bg-white/16"
                        }`}
                      >
                        {st === "bar" ? "Glow Bar" : st}
                      </button>
                    ))}
                  </div>
                </div>

                <ToggleRow
                  label="Show App Hover Tooltips"
                  checked={config.dock.showTooltips}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, showTooltips: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show Unpinned Running Apps"
                  checked={config.dock.showRunningUnpinned}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, showRunningUnpinned: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show Running Indicator Dots"
                  checked={config.dock.showIndicators}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, showIndicators: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show Recycle Bin"
                  checked={config.dock.showRecycleBin}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, showRecycleBin: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Auto-Hide Dock"
                  description="Slide the Dock out of view until you hover near the screen edge."
                  checked={config.dock.autoHide}
                  onChange={(v) =>
                    saveConfig({ ...config, dock: { ...config.dock, autoHide: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Reserve Screen Edge When Taskbar Hidden"
                  description="Use SHAppBarMessage so maximized windows snap cleanly above the Dock."
                  checked={config.dock.reserveEdgeWhenTaskbarHidden}
                  onChange={(v) =>
                    saveConfig({
                      ...config,
                      dock: { ...config.dock, reserveEdgeWhenTaskbarHidden: v },
                    })
                  }
                  accent={accent}
                />
              </div>

              {/* Browse Installed Apps to Pin (1-Click, just like Windows Taskbar!) */}
              <div className="glass-panel-subtle rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-[13px] font-semibold flex items-center gap-1.5">
                      <Pin size={13} style={{ color: accent }} />
                      Browse Installed Apps to Pin
                    </div>
                    <div className="text-[11px] text-white/48">
                      1-click pin any installed Windows app to your Dock (or drag any file/folder onto the Dock).
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/8 border border-white/12 w-52">
                    <Search size={12} className="text-white/45 shrink-0" />
                    <input
                      type="text"
                      value={appBrowserQuery}
                      onChange={(e) => setAppBrowserQuery(e.target.value)}
                      placeholder="Search installed apps..."
                      className="w-full bg-transparent text-[11.5px] text-white outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-1">
                  {installedApps.map((item) => {
                    const isPinned = config.dock.pinnedApps.some(
                      (p) => p.path.toLowerCase() === item.target.toLowerCase()
                    );
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/8"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {item.iconBase64 ? (
                            <img src={item.iconBase64} alt="" className="w-5 h-5 object-contain shrink-0" />
                          ) : (
                            <AppWindow size={15} className="text-white/55 shrink-0" />
                          )}
                          <span className="text-[12px] text-white/90 truncate">{item.title}</span>
                        </div>
                        <button
                          onClick={() => {
                            if (isPinned) {
                              const next = config.dock.pinnedApps.filter(
                                (p) => p.path.toLowerCase() !== item.target.toLowerCase()
                              );
                              saveConfig({ ...config, dock: { ...config.dock, pinnedApps: next } });
                            } else {
                              invoke("pin_app_to_dock_cmd", {
                                name: item.title,
                                path: item.target,
                              }).catch(() => {});
                            }
                          }}
                          style={!isPinned ? { backgroundColor: `${accent}cc` } : undefined}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-medium shrink-0 flex items-center gap-1 cursor-pointer ${
                            isPinned
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                              : "text-white hover:brightness-110"
                          }`}
                        >
                          {isPinned ? (
                            <>
                              <Check size={10} /> Pinned
                            </>
                          ) : (
                            <>
                              <Pin size={10} /> Pin
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Pinned Apps Manager */}
              <div className="glass-panel-subtle rounded-2xl p-4 space-y-3">
                <div className="text-[13px] font-semibold">
                  Pinned Apps &amp; Custom Icons
                </div>
                <form onSubmit={addPinnedApp} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newAppName}
                    onChange={(e) => setNewAppName(e.target.value)}
                    placeholder="App name (optional)"
                    className="w-36 px-2.5 py-1.5 rounded-lg bg-white/8 border border-white/12 text-[12px] text-white outline-none"
                  />
                  <input
                    type="text"
                    value={newAppPath}
                    onChange={(e) => setNewAppPath(e.target.value)}
                    placeholder="Path to .exe, .lnk, or ms-settings:..."
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/8 border border-white/12 text-[12px] font-mono text-white outline-none"
                  />
                  <button
                    type="submit"
                    style={{ backgroundColor: accent }}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-medium text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={13} /> Add
                  </button>
                </form>

                <div className="space-y-1.5">
                  {config.dock.pinnedApps.map((app, idx) => (
                    <div
                      key={app.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/8"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate">{app.name}</div>
                        <div className="text-[11px] text-white/45 truncate font-mono">
                          {app.path}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => movePinnedApp(idx, -1)}
                          className="p-1.5 rounded-lg hover:bg-white/14 text-white/65 cursor-pointer"
                          title="Move Up"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          onClick={() => movePinnedApp(idx, 1)}
                          className="p-1.5 rounded-lg hover:bg-white/14 text-white/65 cursor-pointer"
                          title="Move Down"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          onClick={() => {
                            setIconTargetId(app.id);
                            fileInputRef.current?.click();
                          }}
                          className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/18 text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Upload size={11} />
                          Icon
                        </button>
                        <button
                          onClick={() => {
                            const next = config.dock.pinnedApps.filter((p) => p.id !== app.id);
                            saveConfig({ ...config, dock: { ...config.dock, pinnedApps: next } });
                          }}
                          className="p-1.5 rounded-lg hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                          title="Remove"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "menubar" && (
            <div className="space-y-4">
              <h2 className="text-[16px] font-semibold tracking-tight">Menu Bar &amp; Widgets</h2>
              <div className="glass-panel-subtle rounded-2xl px-4 py-2">
                <SliderRow
                  label="Menu Bar Height"
                  valueLabel={`${config.menuBar.height}px`}
                  min={24}
                  max={44}
                  value={config.menuBar.height}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, height: v } })
                  }
                />

                <div className="py-2.5 border-b border-white/8 flex items-center justify-between flex-wrap gap-2">
                  <span className="text-[13px] font-medium">Top-Left System Logo</span>
                  <div className="flex gap-1.5 flex-wrap">
                    {(["blackhole", "ring", "diamond", "command", "terminal", "none"] as const).map(
                      (style) => (
                        <button
                          key={style}
                          onClick={() =>
                            saveConfig({
                              ...config,
                              menuBar: { ...config.menuBar, logoStyle: style },
                            })
                          }
                          style={
                            config.menuBar.logoStyle === style
                              ? { backgroundColor: accent }
                              : undefined
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11.5px] capitalize cursor-pointer ${
                            config.menuBar.logoStyle === style
                              ? "text-white font-medium"
                              : "bg-white/10 text-white/70 hover:bg-white/16"
                          }`}
                        >
                          {style === "blackhole" ? "Black Hole" : style}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <ToggleRow
                  label="Floating Pill Mode"
                  description="Detach the Menu Bar from the top edge with rounded glass corners."
                  checked={config.menuBar.floatingMode}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, floatingMode: v } })
                  }
                  accent={accent}
                />

                {config.menuBar.floatingMode && (
                  <SliderRow
                    label="Floating Horizontal Margin"
                    valueLabel={`${config.menuBar.floatingMargin}px`}
                    min={4}
                    max={80}
                    value={config.menuBar.floatingMargin}
                    onChange={(v) =>
                      saveConfig({
                        ...config,
                        menuBar: { ...config.menuBar, floatingMargin: v },
                      })
                    }
                  />
                )}

                <ToggleRow
                  label="Show Active Application Name"
                  description="Click the app name in the bar to Minimize or Quit the active app."
                  checked={config.menuBar.showActiveApp}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, showActiveApp: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show File / Edit / View / Window Menus"
                  checked={config.menuBar.showAppMenus}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, showAppMenus: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Live Now Playing Media Pill"
                  description="Shows the current song title in the Menu Bar; click to Play / Pause."
                  checked={config.menuBar.showMediaPill}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, showMediaPill: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Live CPU / RAM Mini-Monitor Pill"
                  checked={config.menuBar.showCpuRam}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, showCpuRam: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="24-Hour Clock"
                  checked={config.menuBar.clock24h}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, clock24h: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show Seconds in Clock"
                  checked={config.menuBar.clockShowSeconds}
                  onChange={(v) =>
                    saveConfig({
                      ...config,
                      menuBar: { ...config.menuBar, clockShowSeconds: v },
                    })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show Date in Clock"
                  checked={config.menuBar.clockShowDate}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, clockShowDate: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show Wi-Fi Indicator"
                  checked={config.menuBar.showWifi}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, showWifi: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show Battery Indicator"
                  checked={config.menuBar.showBattery}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, showBattery: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show Volume Indicator"
                  checked={config.menuBar.showVolume}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, showVolume: v } })
                  }
                  accent={accent}
                />
                <ToggleRow
                  label="Show Spotlight Search Icon"
                  checked={config.menuBar.showSpotlight}
                  onChange={(v) =>
                    saveConfig({ ...config, menuBar: { ...config.menuBar, showSpotlight: v } })
                  }
                  accent={accent}
                />
              </div>
            </div>
          )}

          {tab === "behavior" && (
            <div className="space-y-4">
              <h2 className="text-[16px] font-semibold tracking-tight">Behavior, Gaming &amp; Config</h2>
              <div className="glass-panel-subtle rounded-2xl px-4 py-2">
                <ToggleRow
                  label="Auto-Hide Menu Bar & Dock in Fullscreen / Games"
                  description="Automatically hides all GlassTop overlays during fullscreen games, DirectX/Vulkan apps, and fullscreen videos — restores instantly when you Alt+Tab or exit."
                  checked={config.behavior.autoHideInFullscreen}
                  onChange={(v) =>
                    saveConfig({
                      ...config,
                      behavior: { ...config.behavior, autoHideInFullscreen: v },
                    })
                  }
                  accent={accent}
                />

                <ToggleRow
                  label="Hide Native Windows Taskbar (Hover-Proof)"
                  description="Disables Explorer's hover-peek and hides Shell_TrayWnd on all monitors while running; guaranteed automatic restoration on exit or crash."
                  checked={config.behavior.hideWindowsTaskbar}
                  onChange={(v) =>
                    saveConfig({
                      ...config,
                      behavior: { ...config.behavior, hideWindowsTaskbar: v },
                    })
                  }
                  accent={accent}
                />

                <ToggleRow
                  label="Click Focused Dock Icon to Minimize"
                  description="Clicking an already-focused app in the Dock minimizes it; middle-clicking closes any running app."
                  checked={config.behavior.clickFocusedToMinimize}
                  onChange={(v) =>
                    saveConfig({
                      ...config,
                      behavior: { ...config.behavior, clickFocusedToMinimize: v },
                    })
                  }
                  accent={accent}
                />

                <ToggleRow
                  label="Launch GlassTop on Windows Startup"
                  description="Registers GlassTop in HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run."
                  checked={config.behavior.launchOnStartup}
                  onChange={(v) =>
                    saveConfig({
                      ...config,
                      behavior: { ...config.behavior, launchOnStartup: v },
                    })
                  }
                  accent={accent}
                />

                <div className="py-3">
                  <div className="text-[13px] font-medium mb-1">Spotlight Global Hotkey</div>
                  <div className="text-[11.5px] text-white/48 mb-2">
                    Pick a preset or enter a custom Tauri shortcut and click Apply.
                  </div>
                  <div className="flex items-center gap-1.5 mb-2">
                    {["Alt+Space", "Ctrl+Space", "Ctrl+Shift+Space"].map((preset) => (
                      <button
                        key={preset}
                        onClick={() => {
                          setHotkeyDraft(preset);
                          saveConfig({
                            ...config,
                            behavior: { ...config.behavior, spotlightHotkey: preset },
                          });
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/8 hover:bg-white/15 border border-white/10 text-[11px] font-mono cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={hotkeyDraft}
                      onChange={(e) => setHotkeyDraft(e.target.value)}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-white/8 border border-white/14 text-[12.5px] font-mono text-white outline-none focus:border-white/40"
                    />
                    <button
                      onClick={() =>
                        saveConfig({
                          ...config,
                          behavior: { ...config.behavior, spotlightHotkey: hotkeyDraft.trim() },
                        })
                      }
                      style={{ backgroundColor: accent }}
                      className="px-3.5 py-1.5 rounded-lg text-[12px] font-medium text-white cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              </div>

              <div className="glass-panel-subtle rounded-2xl p-4 text-[12px] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-white/85 mb-1 flex items-center gap-1.5">
                    <Cpu size={13} /> Configuration File
                  </div>
                  <div className="font-mono text-[11px] text-white/55 break-all">
                    {configPath || "config.json"}
                  </div>
                </div>
                <button
                  onClick={() => invoke("open_config_folder").catch(() => {})}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-[11.5px] flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <FolderOpen size={13} /> Open Folder
                </button>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
