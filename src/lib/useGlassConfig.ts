import { useEffect, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { AppConfig, DEFAULT_CONFIG } from "../types";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length === 6) {
    const num = parseInt(clean, 16);
    if (!Number.isNaN(num)) {
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }
  }
  return [22, 22, 26];
}

const FONT_MAP: Record<AppConfig["glass"]["fontFamily"], string> = {
  system: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable", "Segoe UI", sans-serif',
  geometric: '"Inter", "Segoe UI Variable Display", "Century Gothic", "Trebuchet MS", sans-serif',
  mono: '"JetBrains Mono", "Cascadia Code", "Consolas", monospace',
  rounded: '"SF Pro Rounded", "Nunito", "Segoe UI", ui-rounded, sans-serif',
};

const NOISE_SVG = `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.06'/%3E%3C/svg%3E")`;

function mergeWithDefaults(partial: Partial<AppConfig>): AppConfig {
  return {
    glass: { ...DEFAULT_CONFIG.glass, ...(partial.glass ?? {}) },
    dock: { ...DEFAULT_CONFIG.dock, ...(partial.dock ?? {}) },
    menuBar: { ...DEFAULT_CONFIG.menuBar, ...(partial.menuBar ?? {}) },
    behavior: { ...DEFAULT_CONFIG.behavior, ...(partial.behavior ?? {}) },
    wallpaper: { ...DEFAULT_CONFIG.wallpaper, ...(partial.wallpaper ?? {}) },
    qol: { ...DEFAULT_CONFIG.qol, ...(partial.qol ?? {}) },
  };
}

export function applyGlassCssVars(config: AppConfig) {
  const root = document.documentElement;
  let [r, g, b] = hexToRgb(config.glass.tintColor);
  if (config.qol.nightWarmthTint) {
    r = Math.min(255, r + 24);
    g = Math.min(255, g + 10);
    b = Math.max(0, b - 10);
  }
  root.style.setProperty("--glass-tint-r", String(r));
  root.style.setProperty("--glass-tint-g", String(g));
  root.style.setProperty("--glass-tint-b", String(b));
  root.style.setProperty("--glass-opacity", String(config.glass.backgroundOpacity));
  root.style.setProperty("--glass-blur", `${config.glass.blurIntensity}px`);
  root.style.setProperty("--glass-saturation", `${config.glass.saturation}%`);
  root.style.setProperty("--glass-border-opacity", String(config.glass.borderGlowOpacity));
  root.style.setProperty("--glass-border-width", `${config.glass.borderWidth}px`);
  root.style.setProperty("--glass-radius", `${config.glass.cornerRadius}px`);
  root.style.setProperty("--glass-shadow-alpha", String(config.glass.shadowIntensity));
  root.style.setProperty("--glass-accent", config.glass.accentColor);
  root.style.setProperty(
    "--glass-accent-glow",
    config.glass.accentGlow ? `0 0 24px ${config.glass.accentColor}44` : "0 0 0 transparent"
  );
  root.style.setProperty("--glass-text-alpha", String(config.glass.textBrightness));
  root.style.setProperty("--glass-font", FONT_MAP[config.glass.fontFamily] ?? FONT_MAP.system);
  root.style.setProperty("--glass-noise", config.glass.noiseTexture ? NOISE_SVG : "none");
}

export function useGlassConfig() {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);

  useEffect(() => {
    let mounted = true;
    invoke<AppConfig>("get_config")
      .then((cfg) => {
        if (mounted) {
          const merged = mergeWithDefaults(cfg);
          setConfig(merged);
          applyGlassCssVars(merged);
        }
      })
      .catch(() => {
        applyGlassCssVars(DEFAULT_CONFIG);
      });

    const unlistenPromise = listen<AppConfig>("config-updated", (event) => {
      const merged = mergeWithDefaults(event.payload);
      setConfig(merged);
      applyGlassCssVars(merged);
    });

    return () => {
      mounted = false;
      unlistenPromise.then((fn) => fn()).catch(() => {});
    };
  }, []);

  const saveConfig = useCallback(async (next: AppConfig) => {
    setConfig(next);
    applyGlassCssVars(next);
    try {
      await invoke("update_config", { config: next });
    } catch (err) {
      console.error("Failed to save config:", err);
    }
  }, []);

  return { config, saveConfig };
}
