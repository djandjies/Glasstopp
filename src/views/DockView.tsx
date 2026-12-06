import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { motion, AnimatePresence } from "framer-motion";
import { Trash2, AppWindow, Settings2, XCircle, Minus, ExternalLink, Skull, Plus, Pin } from "lucide-react";
import { PinnedApp, RecycleBinStatus, RunningApp } from "../types";
import { useGlassConfig } from "../lib/useGlassConfig";

interface DockEntry {
  key: string;
  id?: string;
  name: string;
  path: string;
  icon: string | null;
  pinned: boolean;
  running: boolean;
  focused: boolean;
  hwnds: number[];
}

interface ContextMenuState {
  x: number;
  y: number;
  entry?: DockEntry;
  isTrash?: boolean;
}

export const DockView: React.FC = () => {
  const { config, saveConfig } = useGlassConfig();
  const [runningApps, setRunningApps] = useState<RunningApp[]>([]);
  const [iconMap, setIconMap] = useState<Record<string, string>>({});
  const [trash, setTrash] = useState<RecycleBinStatus>({
    item_count: 0,
    size_bytes: 0,
    is_empty: true,
  });
  const [cursorAxis, setCursorAxis] = useState<number | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [dockHovered, setDockHovered] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [iconPickTarget, setIconPickTarget] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const isVertical = config.dock.position === "left" || config.dock.position === "right";

  // Report exact Dock pill & context menu bounds to Rust so empty transparent space is 100% click-through!
  useEffect(() => {
    const syncHitRects = () => {
      const rects: [number, number, number, number][] = [];
      if (pillRef.current) {
        const r = pillRef.current.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          rects.push([r.left, r.top, r.right, r.bottom]);
        }
      }
      if (menuRef.current) {
        const m = menuRef.current.getBoundingClientRect();
        if (m.width > 0 && m.height > 0) {
          rects.push([m.left, m.top, m.right, m.bottom]);
        }
      }
      invoke("set_dock_hit_rects", { rects }).catch(() => {});
    };

    const raf = requestAnimationFrame(syncHitRects);
    const ro = new ResizeObserver(syncHitRects);
    if (pillRef.current) ro.observe(pillRef.current);
    if (menuRef.current) ro.observe(menuRef.current);
    const interval = setInterval(syncHitRects, 400);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      clearInterval(interval);
    };
  }, [config.dock, runningApps.length, contextMenu, dockHovered]);

  useEffect(() => {
    invoke<RunningApp[]>("get_running_apps_cmd").then(setRunningApps).catch(() => {});
    invoke<RecycleBinStatus>("get_recycle_bin_cmd").then(setTrash).catch(() => {});

    const unlistenApps = listen<RunningApp[]>("running-apps-updated", (e) => {
      setRunningApps(e.payload);
    });

    const trashTimer = setInterval(() => {
      invoke<RecycleBinStatus>("get_recycle_bin_cmd").then(setTrash).catch(() => {});
    }, 5000);

    let unlistenDrop: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "drop") {
          for (const filePath of event.payload.paths) {
            if (filePath.trim()) {
              invoke("pin_dropped_path", { path: filePath }).catch(() => {});
            }
          }
        }
      })
      .then((fn) => {
        unlistenDrop = fn;
      })
      .catch(() => {});

    return () => {
      clearInterval(trashTimer);
      unlistenApps.then((fn) => fn()).catch(() => {});
      if (unlistenDrop) unlistenDrop();
    };
  }, []);

  useEffect(() => {
    for (const app of config.dock.pinnedApps) {
      if (app.customIcon) continue;
      const key = app.path.toLowerCase();
      if (!iconMap[key] && !app.path.startsWith("ms-settings:")) {
        invoke<string | null>("extract_icon_cmd", { path: app.path })
          .then((b64) => {
            if (b64) {
              setIconMap((prev) => ({ ...prev, [key]: b64 }));
            }
          })
          .catch(() => {});
      }
    }
  }, [config.dock.pinnedApps, iconMap]);

  const entries: DockEntry[] = [];
  const seenPaths = new Set<string>();

  for (const pin of config.dock.pinnedApps) {
    const norm = pin.path.toLowerCase();
    seenPaths.add(norm);
    const match = runningApps.find((r) => r.exe_path.toLowerCase() === norm);
    entries.push({
      key: `pin:${pin.id}`,
      id: pin.id,
      name: pin.name,
      path: pin.path,
      icon: pin.customIcon || match?.icon_base64 || iconMap[norm] || null,
      pinned: true,
      running: Boolean(match),
      focused: Boolean(match?.is_focused),
      hwnds: match?.hwnds ?? [],
    });
  }

  if (config.dock.showRunningUnpinned) {
    for (const run of runningApps) {
      const norm = run.exe_path.toLowerCase();
      if (seenPaths.has(norm)) continue;
      seenPaths.add(norm);
      entries.push({
        key: `run:${norm}`,
        name: run.app_name,
        path: run.exe_path,
        icon: run.icon_base64,
        pinned: false,
        running: true,
        focused: run.is_focused,
        hwnds: run.hwnds,
      });
    }
  }

  const getScale = (key: string): number => {
    if (cursorAxis === null) return 1;
    const el = itemRefs.current[key];
    if (!el) return 1;
    const rect = el.getBoundingClientRect();
    const center = isVertical ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
    const dist = Math.abs(cursorAxis - center);
    const radius = Math.max(60, config.dock.hoverSpreadRadius);
    if (dist >= radius) return 1;
    const normalized = 1 - dist / radius;
    const parabolic = normalized * normalized;
    return 1 + (config.dock.magnificationScale - 1) * parabolic;
  };

  const springTransition = (() => {
    switch (config.glass.animationSpeed) {
      case "instant":
        return { duration: 0.01 };
      case "snappy":
        return { type: "spring" as const, stiffness: 580, damping: 36, mass: 0.4 };
      case "bouncy":
        return { type: "spring" as const, stiffness: 360, damping: 18, mass: 0.65 };
      default:
        return { type: "spring" as const, stiffness: 420, damping: 28, mass: 0.55 };
    }
  })();

  const handleEntryClick = (entry: DockEntry) => {
    setContextMenu(null);
    if (entry.running && entry.hwnds.length > 0) {
      if (entry.focused && config.behavior.clickFocusedToMinimize) {
        invoke("minimize_window_cmd", { hwnd: entry.hwnds[0] }).catch(() => {});
      } else {
        invoke("focus_window_cmd", { hwnd: entry.hwnds[0] }).catch(() => {});
      }
    } else {
      invoke("launch_target", { target: entry.path }).catch(() => {});
    }
  };

  const handleCloseApp = (entry: DockEntry, force = false) => {
    setContextMenu(null);
    if (!entry.running || entry.hwnds.length === 0) return;
    const cmd = force ? "force_quit_app_cmd" : "close_app_windows_cmd";
    invoke(cmd, { hwnds: entry.hwnds })
      .then(() => {
        setTimeout(() => {
          invoke<RunningApp[]>("get_running_apps_cmd").then(setRunningApps).catch(() => {});
        }, 250);
      })
      .catch(() => {});
  };

  const toggleKeepInDock = (entry: DockEntry) => {
    setContextMenu(null);
    if (entry.pinned) {
      const next: PinnedApp[] = config.dock.pinnedApps.filter(
        (p) => p.path.toLowerCase() !== entry.path.toLowerCase()
      );
      saveConfig({ ...config, dock: { ...config.dock, pinnedApps: next } });
    } else {
      const next: PinnedApp[] = [
        ...config.dock.pinnedApps,
        {
          id: `pin-${Date.now()}`,
          name: entry.name,
          path: entry.path,
          customIcon: null,
        },
      ];
      saveConfig({ ...config, dock: { ...config.dock, pinnedApps: next } });
    }
  };

  const handleIconFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !iconPickTarget) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) return;
      const next = config.dock.pinnedApps.map((p) =>
        p.path.toLowerCase() === iconPickTarget.toLowerCase() ? { ...p, customIcon: dataUrl } : p
      );
      saveConfig({ ...config, dock: { ...config.dock, pinnedApps: next } });
      setIconPickTarget(null);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const hiddenShift = config.dock.autoHide && !dockHovered && !contextMenu;
  const baseSize = config.dock.iconSize;
  const edgePad = `${config.dock.edgeMargin}px`;

  const containerStyle: React.CSSProperties =
    config.dock.position === "left"
      ? { paddingLeft: edgePad }
      : config.dock.position === "right"
        ? { paddingRight: edgePad }
        : { paddingBottom: edgePad };

  const containerAlign =
    config.dock.position === "left"
      ? "items-center justify-start"
      : config.dock.position === "right"
        ? "items-center justify-end"
        : "items-end justify-center";

  const hiddenTransform = hiddenShift
    ? config.dock.position === "left"
      ? { x: -(baseSize + config.dock.dockPadding * 2 + config.dock.edgeMargin + 12) }
      : config.dock.position === "right"
        ? { x: baseSize + config.dock.dockPadding * 2 + config.dock.edgeMargin + 12 }
        : { y: baseSize + config.dock.dockPadding * 2 + config.dock.edgeMargin + 12 }
    : { x: 0, y: 0 };

  const renderIndicator = (entry: DockEntry) => {
    if (!config.dock.showIndicators || !entry.running) {
      return <div className="h-1.5 mt-0.5" />;
    }
    const accent = config.glass.accentColor;
    if (config.dock.indicatorStyle === "bar") {
      return (
        <div className="h-1.5 flex items-center justify-center mt-0.5">
          <span
            style={
              entry.focused
                ? { backgroundColor: accent, boxShadow: `0 0 8px ${accent}` }
                : undefined
            }
            className={`rounded-full transition-all ${
              entry.focused ? "w-4 h-1" : "w-2.5 h-0.5 bg-white/55"
            }`}
          />
        </div>
      );
    }
    if (config.dock.indicatorStyle === "pill") {
      return (
        <div className="h-1.5 flex items-center justify-center mt-0.5">
          <span
            className={`rounded-full transition-all ${
              entry.focused
                ? "w-3 h-1 bg-white shadow-[0_0_8px_rgba(255,255,255,0.95)]"
                : "w-1.5 h-1 bg-white/55"
            }`}
          />
        </div>
      );
    }
    return (
      <div className="h-1.5 flex items-center justify-center mt-0.5">
        <span
          className={`rounded-full transition-all ${
            entry.focused
              ? "w-1.5 h-1.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.95)]"
              : "w-1 h-1 bg-white/60"
          }`}
        />
      </div>
    );
  };

  // Position context menu cleanly ABOVE the bottom dock pill (or beside left/right dock) with zero clipping!
  const menuW = 192;
  const menuH = contextMenu?.isTrash
    ? 88
    : contextMenu?.entry?.running
      ? 295
      : contextMenu?.entry
        ? 185
        : 52;
  const pillRect = pillRef.current?.getBoundingClientRect();
  const menuLeft = contextMenu
    ? config.dock.position === "left"
      ? Math.min((pillRect?.right ?? 80) + 10, window.innerWidth - menuW - 8)
      : config.dock.position === "right"
        ? Math.max(8, (pillRect?.left ?? window.innerWidth - 80) - menuW - 10)
        : Math.max(8, Math.min(contextMenu.x - menuW / 2, window.innerWidth - menuW - 8))
    : 0;
  const menuTop = contextMenu
    ? config.dock.position === "bottom"
      ? Math.max(8, (pillRect?.top ?? window.innerHeight - 90) - menuH - 10)
      : Math.max(8, Math.min(contextMenu.y - 24, window.innerHeight - menuH - 8))
    : 0;

  return (
    <div
      style={containerStyle}
      className={`w-full h-full flex ${containerAlign} relative`}
      onClick={() => setContextMenu(null)}
      onMouseEnter={() => setDockHovered(true)}
      onMouseLeave={() => {
        setDockHovered(false);
        setCursorAxis(null);
        setHoveredKey(null);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,.ico"
        className="hidden"
        onChange={handleIconFileSelected}
      />

      {/* Floating Frosted-Glass Dock Pill */}
      <motion.div
        ref={pillRef}
        animate={hiddenTransform}
        transition={{ type: "spring", stiffness: 360, damping: 30 }}
        onMouseMove={(e) => setCursorAxis(isVertical ? e.clientY : e.clientX)}
        onMouseLeave={() => {
          setCursorAxis(null);
          setHoveredKey(null);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY });
        }}
        style={{
          borderRadius: `${config.glass.cornerRadius}px`,
          padding: `${config.dock.dockPadding}px`,
          gap: `${config.dock.iconGap}px`,
        }}
        className={`glass-surface flex ${
          isVertical ? "flex-col items-center" : "flex-row items-end"
        }`}
      >
        {entries.map((entry) => {
          const scale = getScale(entry.key);
          const dim = Math.round(baseSize * scale);
          return (
            <div key={entry.key} className="relative flex flex-col items-center">
              <AnimatePresence>
                {config.dock.showTooltips && hoveredKey === entry.key && !contextMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 4, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 3, scale: 0.95 }}
                    transition={{ duration: 0.12 }}
                    className={`pointer-events-none absolute z-30 whitespace-nowrap px-2.5 py-1 rounded-lg glass-surface text-[11.5px] font-medium text-white/95 ${
                      config.dock.position === "left"
                        ? "left-full ml-3 top-1/2 -translate-y-1/2"
                        : config.dock.position === "right"
                          ? "right-full mr-3 top-1/2 -translate-y-1/2"
                          : "bottom-full mb-2.5"
                    }`}
                  >
                    {entry.name}
                    {entry.running && (
                      <span className="ml-1.5 text-[10px] text-white/45">
                        (mid-click to close)
                      </span>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              <motion.button
                ref={(el) => {
                  itemRefs.current[entry.key] = el;
                }}
                animate={{ width: dim, height: dim }}
                transition={springTransition}
                style={{ borderRadius: `${config.dock.iconRadius}px` }}
                onClick={() => handleEntryClick(entry)}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    if (entry.running) {
                      handleCloseApp(entry, false);
                    } else {
                      invoke("launch_target", { target: entry.path }).catch(() => {});
                    }
                  }
                }}
                onMouseEnter={() => setHoveredKey(entry.key)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu({ x: e.clientX, y: e.clientY, entry });
                }}
                className="flex items-center justify-center bg-white/8 hover:bg-white/14 border border-white/10 shadow-md overflow-hidden cursor-pointer active:scale-95 transition-colors"
              >
                {entry.icon ? (
                  <img
                    src={entry.icon}
                    alt={entry.name}
                    draggable={false}
                    className="w-[74%] h-[74%] object-contain drop-shadow"
                  />
                ) : entry.path.startsWith("ms-settings:") ? (
                  <Settings2 size={Math.round(dim * 0.52)} className="text-sky-300" />
                ) : (
                  <AppWindow size={Math.round(dim * 0.52)} className="text-white/80" />
                )}
              </motion.button>

              {renderIndicator(entry)}
            </div>
          );
        })}

        {/* Quick "+" Pin App Button on Dock */}
        {config.qol.showDockPinPlusButton && (
          <div className="relative flex flex-col items-center">
            <AnimatePresence>
              {config.dock.showTooltips && hoveredKey === "pin-plus" && !contextMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className={`pointer-events-none absolute z-30 whitespace-nowrap px-2.5 py-1 rounded-lg glass-surface text-[11.5px] font-medium text-white/95 ${
                    config.dock.position === "left"
                      ? "left-full ml-3 top-1/2 -translate-y-1/2"
                      : config.dock.position === "right"
                        ? "right-full mr-3 top-1/2 -translate-y-1/2"
                        : "bottom-full mb-2.5"
                  }`}
                >
                  Pin App to Dock…
                </motion.div>
              )}
            </AnimatePresence>
            {(() => {
              const scale = getScale("pin-plus");
              const dim = Math.round(baseSize * scale);
              return (
                <motion.button
                  ref={(el) => {
                    itemRefs.current["pin-plus"] = el;
                  }}
                  animate={{ width: dim, height: dim }}
                  transition={springTransition}
                  style={{ borderRadius: `${config.dock.iconRadius}px` }}
                  onClick={() => invoke("open_studio_tab", { tab: "dock" }).catch(() => {})}
                  onMouseEnter={() => setHoveredKey("pin-plus")}
                  className="flex items-center justify-center bg-white/6 hover:bg-white/16 border border-dashed border-white/25 shadow-md cursor-pointer"
                  title="Browse & Pin Installed Apps"
                >
                  <Plus size={Math.round(dim * 0.44)} className="text-white/75" />
                </motion.button>
              );
            })()}
            <div className="h-1.5 mt-0.5" />
          </div>
        )}

        {config.dock.showRecycleBin && (
          <>
            <div
              className={
                isVertical
                  ? "w-8 h-[1px] bg-white/15 my-0.5"
                  : "h-9 w-[1px] bg-white/15 mx-0.5 self-center"
              }
            />

            <div className="relative flex flex-col items-center">
              <AnimatePresence>
                {config.dock.showTooltips && hoveredKey === "trash" && !contextMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className={`pointer-events-none absolute z-30 whitespace-nowrap px-2.5 py-1 rounded-lg glass-surface text-[11.5px] font-medium text-white/95 ${
                      config.dock.position === "left"
                        ? "left-full ml-3 top-1/2 -translate-y-1/2"
                        : config.dock.position === "right"
                          ? "right-full mr-3 top-1/2 -translate-y-1/2"
                          : "bottom-full mb-2.5"
                    }`}
                  >
                    Recycle Bin {trash.is_empty ? "(Empty)" : `(${trash.item_count})`}
                  </motion.div>
                )}
              </AnimatePresence>

              {(() => {
                const scale = getScale("trash");
                const dim = Math.round(baseSize * scale);
                return (
                  <motion.button
                    ref={(el) => {
                      itemRefs.current["trash"] = el;
                    }}
                    animate={{ width: dim, height: dim }}
                    transition={springTransition}
                    style={{ borderRadius: `${config.dock.iconRadius}px` }}
                    onClick={() => invoke("open_recycle_bin_cmd").catch(() => {})}
                    onMouseEnter={() => setHoveredKey("trash")}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setContextMenu({ x: e.clientX, y: e.clientY, isTrash: true });
                    }}
                    className="relative flex items-center justify-center bg-white/8 hover:bg-white/14 border border-white/10 shadow-md cursor-pointer"
                  >
                    <Trash2
                      size={Math.round(dim * 0.52)}
                      className={trash.is_empty ? "text-white/65" : "text-sky-300"}
                    />
                    {!trash.is_empty && (
                      <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-sky-500 text-[10px] font-semibold text-white flex items-center justify-center shadow">
                        {trash.item_count > 99 ? "99+" : trash.item_count}
                      </span>
                    )}
                  </motion.button>
                );
              })()}
              <div className="h-1.5 mt-0.5" />
            </div>
          </>
        )}
      </motion.div>

      {/* Dock Right-Click Context Menu */}
      {contextMenu && (
        <div
          ref={menuRef}
          onClick={(e) => e.stopPropagation()}
          style={{ left: menuLeft, top: menuTop, width: menuW }}
          className="fixed z-50 rounded-xl glass-surface py-1 px-1 text-[12px] text-white/90 max-h-[calc(100vh-16px)] overflow-y-auto"
        >
          {contextMenu.isTrash ? (
            <>
              <button
                onClick={() => {
                  setContextMenu(null);
                  invoke("open_recycle_bin_cmd").catch(() => {});
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-white/15 cursor-pointer"
              >
                Open Recycle Bin
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  invoke("empty_recycle_bin_cmd")
                    .then(() => invoke<RecycleBinStatus>("get_recycle_bin_cmd").then(setTrash))
                    .catch(() => {});
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-rose-400 hover:bg-rose-500/20 cursor-pointer"
              >
                Empty Recycle Bin
              </button>
            </>
          ) : contextMenu.entry ? (
            <>
              <div className="px-2.5 py-1 text-[11px] font-semibold text-white/50 truncate border-b border-white/10 mb-1">
                {contextMenu.entry.name}
              </div>
              <button
                onClick={() => handleEntryClick(contextMenu.entry!)}
                className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-white/15 cursor-pointer flex items-center gap-2"
              >
                <ExternalLink size={12} className="text-white/60" />
                {contextMenu.entry.running ? "Focus Window" : "Open"}
              </button>
              {contextMenu.entry.running && (
                <>
                  <button
                    onClick={() => {
                      const target = contextMenu.entry!.path;
                      setContextMenu(null);
                      invoke("launch_target", { target }).catch(() => {});
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-white/15 cursor-pointer flex items-center gap-2"
                  >
                    <AppWindow size={12} className="text-white/60" />
                    New Window
                  </button>
                  <button
                    onClick={() => {
                      const hwnd = contextMenu.entry!.hwnds[0];
                      setContextMenu(null);
                      if (hwnd) invoke("minimize_window_cmd", { hwnd }).catch(() => {});
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-white/15 cursor-pointer flex items-center gap-2"
                  >
                    <Minus size={12} className="text-white/60" />
                    Minimize
                  </button>
                  <div className="my-1 mx-2 h-[1px] bg-white/12" />
                  <button
                    onClick={() => handleCloseApp(contextMenu.entry!, false)}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left text-rose-400 hover:bg-rose-500/25 hover:text-rose-200 cursor-pointer flex items-center gap-2 font-medium"
                  >
                    <XCircle size={12} />
                    Close App
                  </button>
                  <button
                    onClick={() => handleCloseApp(contextMenu.entry!, true)}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left text-rose-300/80 hover:bg-rose-500/30 hover:text-rose-100 cursor-pointer flex items-center gap-2"
                  >
                    <Skull size={12} />
                    Force Quit
                  </button>
                </>
              )}
              <div className="my-1 mx-2 h-[1px] bg-white/12" />
              <button
                onClick={() => toggleKeepInDock(contextMenu.entry!)}
                className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-white/15 cursor-pointer flex items-center gap-2"
              >
                <Pin size={12} className="text-white/60" />
                {contextMenu.entry.pinned ? "Unpin from Dock" : "Pin to Dock"}
              </button>
              {contextMenu.entry.pinned && (
                <button
                  onClick={() => {
                    setIconPickTarget(contextMenu.entry!.path);
                    setContextMenu(null);
                    fileInputRef.current?.click();
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-white/15 cursor-pointer"
                >
                  Change Icon…
                </button>
              )}
              <button
                onClick={() => {
                  setContextMenu(null);
                  invoke("open_studio").catch(() => {});
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-white/15 cursor-pointer"
              >
                Dock Preferences…
              </button>
            </>
          ) : (
            <button
              onClick={() => {
                setContextMenu(null);
                invoke("open_studio").catch(() => {});
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-white/15 cursor-pointer"
            >
              Customization Studio…
            </button>
          )}
        </div>
      )}
    </div>
  );
};
