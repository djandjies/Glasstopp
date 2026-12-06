import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ActiveWindowInfo } from "../types";
import { useGlassConfig } from "../lib/useGlassConfig";

export type MenuPopupKey =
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
  | "opacity";

interface PopupOpenPayload {
  menu: MenuPopupKey;
  activeWin?: ActiveWindowInfo;
}

interface DropdownEntry {
  label?: string;
  shortcut?: string;
  divider?: boolean;
  danger?: boolean;
  onClick?: () => void;
}

const QUICK_EMOJIS = [
  "🔥", "✨", "🚀", "💀", "😭", "😂", "❤️", "👍", "👀", "⚡", "🎮", "🎵",
  "😎", "🤝", "✅", "❌", "⭐", "💎", "🌙", "🌌", "🖤", "🧠", "📌", "🎉",
  "¯\\_(ツ)_/¯", "(╯°□°)╯︵ ┻━┻", "(•_•)", "✨(◕‿◕)✨",
];

const COLOR_SWATCHES = [
  "#ef4444", "#f97316", "#f59e0b", "#eab308", "#84cc16", "#22c55e",
  "#10b981", "#14b8a6", "#06b6d4", "#0ea5e9", "#3b82f6", "#6366f1",
  "#8b5cf6", "#a855f7", "#d946ef", "#ec4899", "#f43f5e", "#ffffff",
  "#e4e4e7", "#a1a1aa", "#52525b", "#27272a", "#16161a", "#000000",
];

export const MenuBarPopupView: React.FC = () => {
  const { config, saveConfig } = useGlassConfig();
  const [menu, setMenu] = useState<MenuPopupKey>("system");
  const [activeWin, setActiveWin] = useState<ActiveWindowInfo>({
    hwnd: 0,
    title: "",
    app_name: "Desktop",
    exe_path: "",
    pid: 0,
  });
  const [notesText, setNotesText] = useState("");
  const [clipHistory, setClipHistory] = useState<string[]>([]);
  const [pickedColor, setPickedColor] = useState("#60a5fa");
  const [winOpacity, setWinOpacity] = useState(100);

  const hidePopup = () => {
    invoke("hide_menubar_popup").catch(() => {});
  };

  useEffect(() => {
    const unlistenOpen = listen<PopupOpenPayload>("menubar-popup-open", (e) => {
      const nextMenu = e.payload.menu;
      setMenu(nextMenu);
      if (e.payload.activeWin) {
        setActiveWin(e.payload.activeWin);
      } else {
        invoke<ActiveWindowInfo>("get_active_window_cmd").then(setActiveWin).catch(() => {});
      }
      if (nextMenu === "clipboard") {
        invoke<string[]>("get_clipboard_history_cmd").then(setClipHistory).catch(() => {});
      }
      if (nextMenu === "notes") {
        invoke<string>("load_quick_notes_cmd").then(setNotesText).catch(() => {});
      }
    });

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        hidePopup();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unlistenOpen.then((fn) => fn()).catch(() => {});
    };
  }, []);

  const runMenuAction = (action: string) => {
    hidePopup();
    invoke("menu_action_cmd", { action }).catch(() => {});
  };

  const runPower = (action: string) => {
    hidePopup();
    invoke("power_action_cmd", { action }).catch(() => {});
  };

  const quitActiveApp = (force = false) => {
    hidePopup();
    if (!activeWin.hwnd) return;
    const cmd = force ? "force_quit_app_cmd" : "close_app_windows_cmd";
    invoke(cmd, { hwnds: [activeWin.hwnd] }).catch(() => {});
  };

  const isDesktop = !activeWin.hwnd || activeWin.app_name === "Desktop";
  const appLabel = activeWin.app_name || "Desktop";

  const standardMenus: Record<"system" | "app" | "file" | "edit" | "view" | "window", DropdownEntry[]> = {
    system: [
      { label: "About This PC", onClick: () => runPower("about") },
      { divider: true },
      {
        label: "Customization Studio…",
        shortcut: "⌘,",
        onClick: () => {
          hidePopup();
          invoke("open_studio").catch(() => {});
        },
      },
      {
        label: "Wallpaper & Live Engine…",
        onClick: () => {
          hidePopup();
          invoke("open_studio_tab", { tab: "wallpaper" }).catch(() => {});
        },
      },
      {
        label: "QoL Addons (23)…",
        onClick: () => {
          hidePopup();
          invoke("open_studio_tab", { tab: "qol" }).catch(() => {});
        },
      },
      { label: "Task Manager", shortcut: "Ctrl+⇧+Esc", onClick: () => runPower("task_manager") },
      { divider: true },
      { label: "Sleep", onClick: () => runPower("sleep") },
      { label: "Restart…", onClick: () => runPower("restart") },
      { label: "Lock Screen", shortcut: "Win+L", onClick: () => runPower("lock") },
      { divider: true },
      {
        label: "Quit GlassTop",
        danger: true,
        onClick: () => {
          hidePopup();
          invoke("quit_app").catch(() => {});
        },
      },
    ],
    app: isDesktop
      ? [
          {
            label: "Open File Explorer",
            shortcut: "Win+E",
            onClick: () => {
              hidePopup();
              invoke("launch_target", { target: "explorer.exe" }).catch(() => {});
            },
          },
          {
            label: "Change Wallpaper…",
            onClick: () => {
              hidePopup();
              invoke("open_studio_tab", { tab: "wallpaper" }).catch(() => {});
            },
          },
          {
            label: config.qol.hideDesktopIcons ? "Show Desktop Icons" : "Hide Desktop Icons",
            onClick: () => {
              hidePopup();
              saveConfig({
                ...config,
                qol: { ...config.qol, hideDesktopIcons: !config.qol.hideDesktopIcons },
              });
            },
          },
          { divider: true },
          {
            label: "Pin Apps to Dock…",
            onClick: () => {
              hidePopup();
              invoke("open_studio_tab", { tab: "dock" }).catch(() => {});
            },
          },
          {
            label: "Display Settings",
            onClick: () => {
              hidePopup();
              invoke("launch_target", { target: "ms-settings:display" }).catch(() => {});
            },
          },
          { label: "Task Manager", shortcut: "Ctrl+⇧+Esc", onClick: () => runPower("task_manager") },
        ]
      : [
          { label: `Minimize ${appLabel}`, onClick: () => runMenuAction("window_minimize") },
          { label: "Maximize / Restore", onClick: () => runMenuAction("window_maximize") },
          { divider: true },
          { label: "Tile Left Half", onClick: () => runMenuAction("window_tile_left") },
          { label: "Tile Right Half", onClick: () => runMenuAction("window_tile_right") },
          { divider: true },
          {
            label: `Quit ${appLabel}`,
            shortcut: "Alt+F4",
            danger: true,
            onClick: () => quitActiveApp(false),
          },
          {
            label: `Force Quit ${appLabel}`,
            danger: true,
            onClick: () => quitActiveApp(true),
          },
        ],
    file: [
      {
        label: isDesktop ? "New Explorer Window" : "New Window / File",
        shortcut: "Ctrl+N",
        onClick: () => {
          if (isDesktop) {
            hidePopup();
            invoke("launch_target", { target: "explorer.exe" }).catch(() => {});
          } else {
            runMenuAction("file_new");
          }
        },
      },
      { label: "Open…", shortcut: "Ctrl+O", onClick: () => runMenuAction("file_open") },
      { label: "Save", shortcut: "Ctrl+S", onClick: () => runMenuAction("file_save") },
      { divider: true },
      { label: "Print…", shortcut: "Ctrl+P", onClick: () => runMenuAction("file_print") },
      { divider: true },
      { label: "Close Tab", shortcut: "Ctrl+W", onClick: () => runMenuAction("file_close_tab") },
      {
        label: "Close Window",
        shortcut: "Alt+F4",
        danger: true,
        onClick: () => quitActiveApp(false),
      },
    ],
    edit: [
      { label: "Undo", shortcut: "Ctrl+Z", onClick: () => runMenuAction("edit_undo") },
      { label: "Redo", shortcut: "Ctrl+Y", onClick: () => runMenuAction("edit_redo") },
      { divider: true },
      { label: "Cut", shortcut: "Ctrl+X", onClick: () => runMenuAction("edit_cut") },
      { label: "Copy", shortcut: "Ctrl+C", onClick: () => runMenuAction("edit_copy") },
      { label: "Paste", shortcut: "Ctrl+V", onClick: () => runMenuAction("edit_paste") },
      { label: "Select All", shortcut: "Ctrl+A", onClick: () => runMenuAction("edit_select_all") },
      { divider: true },
      { label: "Find…", shortcut: "Ctrl+F", onClick: () => runMenuAction("edit_find") },
    ],
    view: [
      { label: "Zoom In", shortcut: "Ctrl++", onClick: () => runMenuAction("view_zoom_in") },
      { label: "Zoom Out", shortcut: "Ctrl+-", onClick: () => runMenuAction("view_zoom_out") },
      { label: "Actual Size", shortcut: "Ctrl+0", onClick: () => runMenuAction("view_zoom_reset") },
      { divider: true },
      { label: "Toggle Full Screen", shortcut: "F11", onClick: () => runMenuAction("view_fullscreen") },
      { label: "Refresh", shortcut: "F5", onClick: () => runMenuAction("view_refresh") },
    ],
    window: [
      { label: "Minimize", onClick: () => runMenuAction("window_minimize") },
      { label: "Maximize / Restore", onClick: () => runMenuAction("window_maximize") },
      { divider: true },
      { label: "Tile Window to Left", onClick: () => runMenuAction("window_tile_left") },
      { label: "Tile Window to Right", onClick: () => runMenuAction("window_tile_right") },
      { divider: true },
      {
        label: "Show Desktop",
        shortcut: "Win+D",
        onClick: () => {
          hidePopup();
          invoke("toggle_show_desktop_cmd").catch(() => {});
        },
      },
      {
        label: "Close Active Window",
        danger: true,
        onClick: () => quitActiveApp(false),
      },
    ],
  };

  if (menu in standardMenus) {
    const items = standardMenus[menu as keyof typeof standardMenus];
    return (
      <div className="w-full h-full glass-surface-native rounded-xl py-1.5 px-1.5 text-[12.5px] text-white/92 select-none overflow-y-auto">
        {items.map((item, idx) =>
          item.divider ? (
            <div key={idx} className="my-1 mx-2 h-[1px] bg-white/12" />
          ) : (
            <button
              key={idx}
              onClick={item.onClick}
              className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-left transition-colors cursor-pointer outline-none ${
                item.danger
                  ? "text-rose-400 hover:bg-rose-500/25 hover:text-rose-200"
                  : "hover:bg-white/15 text-white/90"
              }`}
            >
              <span className="truncate">{item.label}</span>
              {item.shortcut && (
                <span className="text-[11px] text-white/45 font-mono shrink-0 ml-2">
                  {item.shortcut}
                </span>
              )}
            </button>
          )
        )}
      </div>
    );
  }

  if (menu === "notes") {
    return (
      <div className="w-full h-full glass-surface-native rounded-xl p-3 flex flex-col gap-2 text-white select-none">
        <div className="text-[12px] font-semibold flex items-center justify-between">
          <span>Quick Notes Scratchpad</span>
          <span className="text-[10px] text-white/45">Auto-saved</span>
        </div>
        <textarea
          autoFocus
          value={notesText}
          onChange={(e) => {
            setNotesText(e.target.value);
            invoke("save_quick_notes_cmd", { content: e.target.value }).catch(() => {});
          }}
          placeholder="Jot down anything..."
          className="flex-1 w-full p-2.5 rounded-lg bg-black/35 border border-white/12 text-[12px] text-white outline-none resize-none"
        />
      </div>
    );
  }

  if (menu === "clipboard") {
    return (
      <div className="w-full h-full glass-surface-native rounded-xl p-2.5 flex flex-col gap-1.5 text-white select-none">
        <div className="flex items-center justify-between px-1 shrink-0">
          <span className="text-[12px] font-semibold">Clipboard History</span>
          <button
            onClick={() => {
              invoke("clear_clipboard_history_cmd").catch(() => {});
              setClipHistory([]);
            }}
            className="text-[10.5px] text-rose-400 hover:underline cursor-pointer"
          >
            Clear
          </button>
        </div>
        <div className="flex-1 overflow-y-auto space-y-1">
          {clipHistory.length === 0 ? (
            <div className="py-6 text-center text-[11.5px] text-white/45">
              Copy text anywhere to see it here
            </div>
          ) : (
            clipHistory.map((item, idx) => (
              <button
                key={idx}
                onClick={() => {
                  navigator.clipboard.writeText(item).catch(() => {});
                  hidePopup();
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-left text-[11.5px] text-white/85 truncate cursor-pointer"
              >
                {item}
              </button>
            ))
          )}
        </div>
      </div>
    );
  }

  if (menu === "emoji") {
    return (
      <div className="w-full h-full glass-surface-native rounded-xl p-2.5 text-white select-none overflow-y-auto">
        <div className="text-[11.5px] font-semibold mb-2 px-1">Quick Emojis &amp; Kaomoji</div>
        <div className="flex flex-wrap gap-1">
          {QUICK_EMOJIS.map((em) => (
            <button
              key={em}
              onClick={() => {
                navigator.clipboard.writeText(em).catch(() => {});
                hidePopup();
              }}
              className="px-2 py-1 rounded-lg bg-white/6 hover:bg-white/20 text-[13px] cursor-pointer"
            >
              {em}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (menu === "color") {
    return (
      <div className="w-full h-full glass-surface-native rounded-xl p-3 flex flex-col gap-2.5 text-white select-none">
        <div className="text-[12px] font-semibold flex items-center justify-between">
          <span>Quick Color Hex Picker</span>
          <span className="font-mono text-[11px] text-white/75">{pickedColor.toUpperCase()}</span>
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {COLOR_SWATCHES.map((hex) => (
            <button
              key={hex}
              onClick={() => setPickedColor(hex)}
              style={{ backgroundColor: hex }}
              className={`w-7 h-7 rounded-lg border cursor-pointer transition-transform ${
                pickedColor.toLowerCase() === hex
                  ? "border-white scale-110"
                  : "border-white/20 hover:scale-105"
              }`}
            />
          ))}
        </div>
        <div className="flex items-center gap-2 mt-auto">
          <span
            className="w-7 h-7 rounded-lg border border-white/25 shrink-0"
            style={{ backgroundColor: pickedColor }}
          />
          <input
            type="text"
            value={pickedColor}
            onChange={(e) => setPickedColor(e.target.value)}
            className="flex-1 px-2 py-1 rounded-lg bg-black/35 border border-white/15 font-mono text-[12px] text-white outline-none"
          />
          <button
            onClick={() => {
              navigator.clipboard.writeText(pickedColor.toUpperCase()).catch(() => {});
              hidePopup();
            }}
            style={{ backgroundColor: config.glass.accentColor }}
            className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium text-white cursor-pointer"
          >
            Copy
          </button>
        </div>
      </div>
    );
  }

  // opacity
  return (
    <div className="w-full h-full glass-surface-native rounded-xl p-3 flex flex-col justify-center gap-2 text-white select-none">
      <div className="flex items-center justify-between text-[12px]">
        <span className="font-semibold">Active Window Opacity</span>
        <span className="font-mono text-white/60">{winOpacity}%</span>
      </div>
      <input
        type="range"
        min={35}
        max={100}
        value={winOpacity}
        onChange={(e) => {
          const v = Number(e.target.value);
          setWinOpacity(v);
          invoke("set_active_window_opacity_cmd", { percent: v }).catch(() => {});
        }}
        className="glass-slider"
      />
    </div>
  );
};
