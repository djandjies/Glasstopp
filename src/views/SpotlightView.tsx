import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Search,
  Calculator,
  AppWindow,
  Settings,
  FileText,
  Terminal,
  Globe,
  CornerDownLeft,
  Check,
  Pin,
} from "lucide-react";
import { SpotlightItem } from "../types";
import { useGlassConfig } from "../lib/useGlassConfig";
import { evaluateSpotlightMath } from "../lib/calculator";

export const SpotlightView: React.FC = () => {
  useGlassConfig();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SpotlightItem[]>([]);
  const [lazyIcons, setLazyIcons] = useState<Record<string, string>>({});
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copiedCalc, setCopiedCalc] = useState(false);
  const [pinnedNotice, setPinnedNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reqIdRef = useRef(0);

  const calcResult = useMemo(() => evaluateSpotlightMath(query), [query]);

  useEffect(() => {
    const onFocus = () => {
      setQuery("");
      setSelectedIndex(0);
      setCopiedCalc(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    };
    window.addEventListener("focus", onFocus);
    inputRef.current?.focus();
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  useEffect(() => {
    const myReq = ++reqIdRef.current;
    const trimmed = query.trim();

    const handle = setTimeout(() => {
      invoke<SpotlightItem[]>("search_spotlight_cmd", { query })
        .then((items) => {
          if (reqIdRef.current !== myReq) return;
          const combined: SpotlightItem[] = [...items];
          if (trimmed.length > 0) {
            combined.push({
              id: `web:${trimmed}`,
              title: `Search the web for "${trimmed}"`,
              subtitle: "Open in default browser",
              category: "web",
              target: `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`,
              iconBase64: null,
              hwnd: null,
            });
          }
          setResults(combined);
          setSelectedIndex(0);

          // Lazily resolve any uncached icons off the main thread AFTER text results are already displayed
          const missingPaths = items
            .filter(
              (it) =>
                !it.iconBase64 &&
                !lazyIcons[it.target] &&
                (it.category === "app" || it.category === "file") &&
                !it.target.startsWith("shell:")
            )
            .map((it) => it.target);

          if (missingPaths.length > 0) {
            invoke<Record<string, string>>("resolve_spotlight_icons_cmd", {
              paths: missingPaths,
            })
              .then((resolved) => {
                if (Object.keys(resolved).length > 0) {
                  setLazyIcons((prev) => ({ ...prev, ...resolved }));
                }
              })
              .catch(() => {});
          }
        })
        .catch(() => {});
    }, 25);

    return () => clearTimeout(handle);
  }, [query]);

  const executeItem = async (item: SpotlightItem) => {
    try {
      if (item.category === "window" && item.hwnd) {
        await invoke("focus_window_cmd", { hwnd: item.hwnd });
      } else if (item.category === "command") {
        if (item.target === "cmd:studio") {
          await invoke("open_studio");
        } else if (item.target === "cmd:empty_trash") {
          await invoke("empty_recycle_bin_cmd");
        } else {
          const action = item.target.replace("cmd:", "");
          await invoke("power_action_cmd", { action });
        }
      } else {
        await invoke("launch_target", { target: item.target });
      }
    } catch (err) {
      console.error("Spotlight launch error:", err);
    } finally {
      await invoke("hide_spotlight").catch(() => {});
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      invoke("hide_spotlight").catch(() => {});
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (calcResult && results.length === 0) {
        navigator.clipboard.writeText(calcResult.answer).catch(() => {});
        setCopiedCalc(true);
        return;
      }
      const chosen = results[selectedIndex];
      if (chosen) {
        executeItem(chosen);
      }
    }
  };

  const renderCategoryIcon = (item: SpotlightItem) => {
    const icon = item.iconBase64 || lazyIcons[item.target];
    if (icon) {
      return (
        <img
          src={icon}
          alt=""
          decoding="async"
          className="w-6 h-6 object-contain shrink-0 rounded"
        />
      );
    }
    switch (item.category) {
      case "setting":
        return <Settings size={18} className="text-sky-400 shrink-0" />;
      case "file":
        return <FileText size={18} className="text-amber-300 shrink-0" />;
      case "command":
        return <Terminal size={18} className="text-emerald-400 shrink-0" />;
      case "web":
        return <Globe size={18} className="text-indigo-400 shrink-0" />;
      default:
        return <AppWindow size={18} className="text-white/75 shrink-0" />;
    }
  };

  return (
    <div
      onKeyDown={handleKeyDown}
      className="w-full h-full glass-surface-native rounded-2xl flex flex-col overflow-hidden"
    >
      {/* Search Input Header */}
      <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/12">
        <Search size={20} className="text-white/60 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCopiedCalc(false);
          }}
          placeholder="Spotlight Search — apps, windows, settings, files, math..."
          className="w-full bg-transparent text-[17px] text-white placeholder-white/40 outline-none font-normal"
        />
        <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-white/55 shrink-0">
          ESC
        </span>
      </div>

      {/* Inline Live Math Calculator / Unit Converter */}
      {calcResult && (
        <button
          onClick={() => {
            navigator.clipboard.writeText(calcResult.answer).catch(() => {});
            setCopiedCalc(true);
          }}
          className="mx-3 mt-2.5 px-3.5 py-2.5 rounded-xl bg-white/8 hover:bg-white/12 border border-white/12 flex items-center justify-between cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <Calculator size={16} />
            </div>
            <div className="text-left">
              <div className="text-[11px] uppercase tracking-wider text-white/45">
                {calcResult.kind} · {calcResult.expression}
              </div>
              <div className="text-[19px] font-semibold text-white tracking-tight">
                = {calcResult.answer}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 text-[11.5px] text-white/55">
            {copiedCalc ? (
              <>
                <Check size={13} className="text-emerald-400" />
                <span className="text-emerald-400">Copied</span>
              </>
            ) : (
              <span>Click to copy</span>
            )}
          </div>
        </button>
      )}

      {/* Results List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-0.5">
        {results.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[13px] text-white/40">
            No matching results
          </div>
        ) : (
          results.map((item, idx) => {
            const active = idx === selectedIndex;
            return (
              <button
                key={item.id}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => executeItem(item)}
                className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 text-left cursor-pointer ${
                  active
                    ? "bg-white/16 border border-white/14"
                    : "border border-transparent hover:bg-white/8"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white/8 flex items-center justify-center shrink-0">
                    {renderCategoryIcon(item)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-white truncate">
                      {item.title}
                    </div>
                    <div className="text-[11.5px] text-white/50 truncate">
                      {item.subtitle}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {(item.category === "app" || item.category === "window" || item.category === "file") && (
                    <span
                      role="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        invoke("pin_app_to_dock_cmd", { name: item.title, path: item.target })
                          .then(() => {
                            setPinnedNotice(item.id);
                            setTimeout(() => setPinnedNotice(null), 1500);
                          })
                          .catch(() => {});
                      }}
                      title="Pin to GlassTop Dock"
                      className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-sky-500/35 text-[10.5px] text-white/75 hover:text-white flex items-center gap-1 cursor-pointer"
                    >
                      {pinnedNotice === item.id ? (
                        <>
                          <Check size={10} className="text-emerald-400" /> Pinned
                        </>
                      ) : (
                        <>
                          <Pin size={10} /> Pin
                        </>
                      )}
                    </span>
                  )}
                  <span className="text-[10.5px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/8 text-white/45">
                    {item.category}
                  </span>
                  {active && <CornerDownLeft size={13} className="text-white/60" />}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
