import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Search,
  Upload,
  Check,
  Loader2,
  Heart,
  Trash2,
  Sparkles,
  Image as ImageIcon,
  RefreshCw,
  Globe,
  Film,
  Play,
  Volume2,
  VolumeX,
  PauseCircle,
  Plus,
} from "lucide-react";
import {
  AppConfig,
  LiveWallpaperSearchResponse,
  PublicLiveWallpaper,
  PublicWallpaper,
  SavedLiveVideo,
  SavedWallpaper,
  WallpaperSearchResponse,
} from "../types";

interface Props {
  config: AppConfig;
  saveConfig: (next: AppConfig) => void;
}

const CATEGORIES = [
  "All",
  "Anime",
  "Gaming",
  "Space",
  "Cyberpunk",
  "Abstract",
  "Nature",
  "Minimal",
  "Architecture",
  "Automotive",
];

const QUICK_SEARCH_CHIPS = [
  "Jujutsu Kaisen",
  "Gojo",
  "Solo Leveling",
  "Demon Slayer",
  "One Piece",
  "Cyberpunk",
  "Black Hole",
  "Fortnite",
  "Elden Ring",
];

const FIT_MODES: { id: AppConfig["wallpaper"]["fitMode"]; label: string }[] = [
  { id: "fill", label: "Fill" },
  { id: "fit", label: "Fit" },
  { id: "span", label: "Span (Ultrawide)" },
  { id: "stretch", label: "Stretch" },
  { id: "center", label: "Center" },
];

const LIVE_SHADERS: {
  id: AppConfig["wallpaper"]["liveShader"];
  name: string;
  desc: string;
  gradient: string;
}[] = [
  {
    id: "blackhole",
    name: "Event Horizon Black Hole",
    desc: "Swirling relativistic accretion disk & orbiting stars",
    gradient: "radial-gradient(circle at 50% 50%, #000 22%, #93c5fd 38%, #1e3a8a 60%, #03040a 100%)",
  },
  {
    id: "cursed_energy",
    name: "Cursed Energy Void (JJK)",
    desc: "Hollow Purple, Lapse Blue & Reversal Red aura",
    gradient: "radial-gradient(circle at 50% 50%, #e9d5ff 12%, #9333ea 38%, #e11d48 64%, #06030e 100%)",
  },
  {
    id: "matrix",
    name: "Neon Matrix Rain",
    desc: "Glowing digital katakana streams matching your accent",
    gradient: "linear-gradient(180deg, #04120c 0%, #065f46 55%, #10b981 100%)",
  },
  {
    id: "starfield",
    name: "Deep Space Warp",
    desc: "3D hyperspace starlight streaks through dark cosmos",
    gradient: "radial-gradient(circle at 50% 50%, #38bdf8 8%, #1e1b4b 55%, #040610 100%)",
  },
  {
    id: "aurora",
    name: "Aurora Borealis",
    desc: "Flowing northern lights ribbons over a starry night",
    gradient: "linear-gradient(135deg, #040814 0%, #059669 45%, #38bdf8 75%, #7c3aed 100%)",
  },
  {
    id: "synthwave",
    name: "Cyberpunk Synthwave",
    desc: "Retro glowing sunset & moving neon perspective grid",
    gradient: "linear-gradient(180deg, #1e0a3c 0%, #ec4899 52%, #090415 54%, #a855f7 100%)",
  },
  {
    id: "plasma",
    name: "Liquid Glass Orbs",
    desc: "Drifting iridescent frosted plasma spheres",
    gradient: "radial-gradient(circle at 30% 35%, #38bdf8 0%, #818cf8 45%, #0b0c12 100%)",
  },
  {
    id: "sakura",
    name: "Sakura Night Petals",
    desc: "Drifting glowing cherry blossom petals at twilight",
    gradient: "linear-gradient(160deg, #0b091a 0%, #4c1d3d 60%, #f9a8d4 100%)",
  },
];

export const WallpaperEngineTab: React.FC<Props> = ({ config, saveConfig }) => {
  const [subTab, setSubTab] = useState<"library" | "live" | "saved">("library");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [ratio, setRatio] = useState<"all" | "ultrawide" | "16x9">("all");
  const [sort, setSort] = useState<"relevance" | "favorites" | "toplist" | "date_added" | "random">("relevance");
  const [page, setPage] = useState(1);
  const [publicItems, setPublicItems] = useState<PublicWallpaper[]>([]);
  const [totalResults, setTotalResults] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [sourceLabel, setSourceLabel] = useState("Wallhaven");
  const [expandedAlias, setExpandedAlias] = useState<string | null>(null);
  const [savedItems, setSavedItems] = useState<SavedWallpaper[]>([]);
  const [liveVideos, setLiveVideos] = useState<SavedLiveVideo[]>([]);
  const [liveQuery, setLiveQuery] = useState("");
  const [liveCatalog, setLiveCatalog] = useState<PublicLiveWallpaper[]>([]);
  const [liveSearching, setLiveSearching] = useState(false);
  const [liveExpandedAlias, setLiveExpandedAlias] = useState<string | null>(null);
  const [liveCatalogNote, setLiveCatalogNote] = useState<string | null>(null);
  const [hoveredLiveId, setHoveredLiveId] = useState<string | null>(null);
  const [localVideoPathInput, setLocalVideoPathInput] = useState("");
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const uploadImgRef = useRef<HTMLInputElement | null>(null);
  const uploadVideoRef = useRef<HTMLInputElement | null>(null);
  const searchSeqRef = useRef(0);
  const liveSearchSeqRef = useRef(0);

  const accent = config.glass.accentColor;

  const refreshSaved = () => {
    invoke<SavedWallpaper[]>("list_saved_wallpapers_cmd")
      .then(setSavedItems)
      .catch(() => {});
    invoke<SavedLiveVideo[]>("list_saved_live_videos_cmd")
      .then(setLiveVideos)
      .catch(() => {});
  };

  const runSearch = (
    qVal: string,
    catVal: string,
    ratioVal: string,
    sortVal: string,
    pageNum: number,
    append: boolean
  ) => {
    const seq = ++searchSeqRef.current;
    if (append) setLoadingMore(true);
    else setSearching(true);
    setStatusMsg(null);

    invoke<WallpaperSearchResponse>("search_public_wallpapers_cmd", {
      query: qVal,
      category: catVal,
      ratio: ratioVal,
      sort: sortVal,
      page: pageNum,
      includeLive: true,
    })
      .then((res) => {
        if (searchSeqRef.current !== seq) return;
        setPublicItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setTotalResults(res.totalResults);
        setHasMore(res.hasMore);
        setSourceLabel(res.liveSource);
        setExpandedAlias(res.expandedQuery);
        setPage(pageNum);
        if (res.note) setStatusMsg(res.note);
      })
      .catch(() => setStatusMsg("Could not reach wallpaper library."))
      .finally(() => {
        if (searchSeqRef.current === seq) {
          setSearching(false);
          setLoadingMore(false);
        }
      });
  };

  useEffect(() => {
    refreshSaved();
  }, []);

  const runLiveSearch = (qVal: string) => {
    const seq = ++liveSearchSeqRef.current;
    setLiveSearching(true);
    setLiveCatalogNote(null);
    invoke<LiveWallpaperSearchResponse>("search_public_live_wallpapers_cmd", { query: qVal })
      .then((res) => {
        if (liveSearchSeqRef.current !== seq) return;
        setLiveCatalog(res.items);
        setLiveExpandedAlias(res.expandedQuery);
        setLiveCatalogNote(res.note);
      })
      .catch(() => {
        if (liveSearchSeqRef.current === seq) {
          setLiveCatalogNote("Could not reach the online live wallpaper catalog.");
        }
      })
      .finally(() => {
        if (liveSearchSeqRef.current === seq) {
          setLiveSearching(false);
        }
      });
  };

  // Auto-search live wallpapers whenever the Live tab opens or user types!
  useEffect(() => {
    if (subTab !== "live") return;
    const t = window.setTimeout(() => {
      runLiveSearch(liveQuery);
    }, 320);
    return () => window.clearTimeout(t);
  }, [subTab, liveQuery]);

  const handleDownloadAndPlayLive = async (item: PublicLiveWallpaper) => {
    setApplyingId(`live-${item.id}`);
    setStatusMsg(`Downloading HD live wallpaper "${item.title}"...`);
    try {
      const saved = await invoke<SavedLiveVideo>("download_and_apply_live_wallpaper_cmd", {
        id: item.id,
        title: item.title,
        downloadUrl: item.downloadUrl,
        previewUrl: item.previewUrl,
      });
      setStatusMsg(`Now playing live wallpaper "${saved.name}"!`);
      refreshSaved();
    } catch (err) {
      setStatusMsg(`Download failed: ${String(err)}`);
    } finally {
      setApplyingId(null);
    }
  };

  // Auto-run live multi-source search cleanly (debounced 420ms while typing!)
  useEffect(() => {
    if (subTab !== "library") return;
    const delay = query.trim().length > 0 ? 420 : 120;
    const handle = setTimeout(() => {
      runSearch(query, category, ratio, sort, 1, false);
    }, delay);
    return () => clearTimeout(handle);
  }, [query, category, ratio, sort, subTab]);

  const handleApplyPublic = async (item: PublicWallpaper) => {
    setApplyingId(item.id);
    setStatusMsg(`Downloading "${item.title}"...`);
    try {
      await invoke<SavedWallpaper>("download_and_apply_wallpaper_cmd", {
        url: item.fullUrl,
        id: item.id,
      });
      setStatusMsg(`Applied "${item.title}"!`);
      refreshSaved();
    } catch (err) {
      setStatusMsg(`Failed: ${String(err)}`);
    } finally {
      setApplyingId(null);
    }
  };

  const handleUploadCustomImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setApplyingId("upload-img");
    setStatusMsg(`Applying "${file.name}"...`);
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) {
        setApplyingId(null);
        return;
      }
      try {
        await invoke<SavedWallpaper>("upload_custom_wallpaper_cmd", {
          filename: file.name,
          dataBase64: dataUrl,
        });
        setStatusMsg(`Custom wallpaper "${file.name}" applied!`);
        refreshSaved();
        setSubTab("saved");
      } catch (err) {
        setStatusMsg(`Failed: ${String(err)}`);
      } finally {
        setApplyingId(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleUploadLiveVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 75 * 1024 * 1024) {
      setStatusMsg("Large file (>75MB): paste its file path below for instant zero-RAM import!");
      e.target.value = "";
      return;
    }
    setApplyingId("upload-video");
    setStatusMsg(`Importing live wallpaper "${file.name}"...`);
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) {
        setApplyingId(null);
        return;
      }
      try {
        await invoke<SavedLiveVideo>("upload_live_video_cmd", {
          filename: file.name,
          dataBase64: dataUrl,
        });
        setStatusMsg(`Live wallpaper "${file.name}" active!`);
        refreshSaved();
      } catch (err) {
        setStatusMsg(`Failed: ${String(err)}`);
      } finally {
        setApplyingId(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleImportLiveVideoPath = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = localVideoPathInput.trim();
    if (!p) return;
    setApplyingId("import-path");
    setStatusMsg("Importing live video/GIF...");
    try {
      const saved = await invoke<SavedLiveVideo>("import_live_video_path_cmd", { path: p });
      setLocalVideoPathInput("");
      setStatusMsg(`Live wallpaper "${saved.name}" active!`);
      refreshSaved();
    } catch (err) {
      setStatusMsg(String(err));
    } finally {
      setApplyingId(null);
    }
  };

  const activateShader = (shaderId: AppConfig["wallpaper"]["liveShader"]) => {
    saveConfig({
      ...config,
      wallpaper: {
        ...config.wallpaper,
        liveEnabled: true,
        liveMode: "shader",
        liveShader: shaderId,
      },
    });
    setStatusMsg(`Live shader "${shaderId}" active behind desktop!`);
  };

  const activateSavedVideo = (vid: SavedLiveVideo) => {
    saveConfig({
      ...config,
      wallpaper: {
        ...config.wallpaper,
        liveEnabled: true,
        liveMode: "video",
        liveVideoPath: vid.path,
      },
    });
    setStatusMsg(`Playing live wallpaper "${vid.name}"!`);
  };

  const handleApplySaved = async (item: SavedWallpaper) => {
    setApplyingId(item.id);
    try {
      await invoke("apply_local_wallpaper_cmd", { path: item.path });
      setStatusMsg(`Applied "${item.name}"!`);
    } catch (err) {
      setStatusMsg(`Failed: ${String(err)}`);
    } finally {
      setApplyingId(null);
    }
  };

  const toggleFavorite = (path: string) => {
    const exists = config.wallpaper.favorites.includes(path);
    const next = exists
      ? config.wallpaper.favorites.filter((f) => f !== path)
      : [...config.wallpaper.favorites, path];
    saveConfig({ ...config, wallpaper: { ...config.wallpaper, favorites: next } });
  };

  return (
    <div className="space-y-4">
      <input
        ref={uploadImgRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp"
        className="hidden"
        onChange={handleUploadCustomImage}
      />
      <input
        ref={uploadVideoRef}
        type="file"
        accept="video/mp4,video/webm,image/gif,.mp4,.webm,.gif"
        className="hidden"
        onChange={handleUploadLiveVideo}
      />

      {/* Top Header + Quick Uploads */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-[16px] font-semibold tracking-tight flex items-center gap-2">
            <Sparkles size={16} style={{ color: accent }} />
            Wallpaper Engine &amp; Live Backgrounds
          </h2>
          <p className="text-[11.5px] text-white/50">
            Search 1,000,000+ Anime/Gaming/4K wallpapers or run 60fps Live Video, GIF &amp; Animated Shader wallpapers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => uploadVideoRef.current?.click()}
            disabled={applyingId === "upload-video"}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/18 border border-white/14 text-[12px] font-medium text-white flex items-center gap-1.5 cursor-pointer"
          >
            {applyingId === "upload-video" ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Film size={13} style={{ color: accent }} />
            )}
            Upload Live MP4/GIF
          </button>
          <button
            onClick={() => uploadImgRef.current?.click()}
            disabled={applyingId === "upload-img"}
            style={{ backgroundColor: accent }}
            className="px-3 py-1.5 rounded-xl text-[12px] font-medium text-white flex items-center gap-1.5 cursor-pointer hover:brightness-110 shadow-md"
          >
            {applyingId === "upload-img" ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Upload size={13} />
            )}
            Upload Image
          </button>
        </div>
      </div>

      {/* 3 Sub-Tabs: Public Image Library | Live Wallpapers | My Saved */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex gap-1 bg-black/25 p-1 rounded-xl border border-white/10">
          <button
            onClick={() => setSubTab("library")}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              subTab === "library"
                ? "bg-white/16 text-white"
                : "text-white/60 hover:text-white"
            }`}
          >
            <Globe size={13} />
            Public Library (1M+)
          </button>
          <button
            onClick={() => setSubTab("live")}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              subTab === "live"
                ? "bg-white/16 text-white"
                : "text-white/60 hover:text-white"
            }`}
          >
            <Film size={13} />
            Live Wallpapers
            {config.wallpaper.liveEnabled && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
            )}
          </button>
          <button
            onClick={() => {
              setSubTab("saved");
              refreshSaved();
            }}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              subTab === "saved"
                ? "bg-white/16 text-white"
                : "text-white/60 hover:text-white"
            }`}
          >
            <ImageIcon size={13} />
            My Saved ({savedItems.length})
          </button>
        </div>

        {statusMsg && (
          <span className="text-[11.5px] text-sky-300 truncate max-w-[320px]">{statusMsg}</span>
        )}
      </div>

      {/* --- SUB-TAB 1: LIVE WALLPAPERS (MP4/WebM/GIF + 8 SHADERS) --- */}
      {subTab === "live" && (
        <div className="space-y-4">
          {/* Master Controls */}
          <div className="glass-panel-subtle rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[13.5px] font-semibold flex items-center gap-2">
                  Live Wallpaper Engine
                  {config.wallpaper.liveEnabled && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[10px] text-emerald-300">
                      ACTIVE
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] text-white/50">
                  Renders hardware-accelerated MP4/WebM/GIF videos or 60fps shaders directly behind desktop icons.
                </div>
              </div>
              <button
                onClick={() =>
                  saveConfig({
                    ...config,
                    wallpaper: {
                      ...config.wallpaper,
                      liveEnabled: !config.wallpaper.liveEnabled,
                    },
                  })
                }
                style={config.wallpaper.liveEnabled ? { backgroundColor: accent } : undefined}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center ${
                  config.wallpaper.liveEnabled ? "" : "bg-white/18"
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    config.wallpaper.liveEnabled ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-white/10">
              <div>
                <div className="flex justify-between text-[12px] mb-1.5">
                  <span className="text-white/80">Playback Speed</span>
                  <span className="font-mono text-white/55">{config.wallpaper.liveSpeed.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={2}
                  step={0.05}
                  value={config.wallpaper.liveSpeed}
                  onChange={(e) =>
                    saveConfig({
                      ...config,
                      wallpaper: { ...config.wallpaper, liveSpeed: Number(e.target.value) },
                    })
                  }
                  className="glass-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-[12px] mb-1.5">
                  <span className="text-white/80">Wallpaper Brightness</span>
                  <span className="font-mono text-white/55">
                    {Math.round(config.wallpaper.liveBrightness * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={1.2}
                  step={0.05}
                  value={config.wallpaper.liveBrightness}
                  onChange={(e) =>
                    saveConfig({
                      ...config,
                      wallpaper: { ...config.wallpaper, liveBrightness: Number(e.target.value) },
                    })
                  }
                  className="glass-slider"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-white/10 text-[12px]">
              <label className="flex items-center gap-2 text-white/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.wallpaper.autoPauseLiveInFullscreen}
                  onChange={(e) =>
                    saveConfig({
                      ...config,
                      wallpaper: {
                        ...config.wallpaper,
                        autoPauseLiveInFullscreen: e.target.checked,
                      },
                    })
                  }
                  className="accent-sky-400 cursor-pointer"
                />
                <PauseCircle size={13} className="text-emerald-400" />
                Auto-Pause in Games / Fullscreen (0% GPU while gaming)
              </label>

              <button
                onClick={() =>
                  saveConfig({
                    ...config,
                    wallpaper: { ...config.wallpaper, liveMuted: !config.wallpaper.liveMuted },
                  })
                }
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/16 flex items-center gap-1.5 text-[11.5px] cursor-pointer"
              >
                {config.wallpaper.liveMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                {config.wallpaper.liveMuted ? "Video Audio Muted" : "Video Audio On"}
              </button>
            </div>
          </div>

          {/* Searchable Online Animated Live Wallpaper Library (MotionBGs HD/4K MP4) */}
          <div className="glass-panel-subtle rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="text-[13px] font-semibold flex items-center gap-1.5">
                  <Globe size={14} style={{ color: accent }} />
                  Search Online Live Wallpapers (1080p / 4K Animated MP4)
                </div>
                <div className="text-[11px] text-white/50">
                  Search anime (JJK, Gojo, Sukuna, Solo Leveling), gaming, cyberpunk, cars, and space — hover to preview, click to download &amp; play!
                </div>
              </div>
              {liveCatalog.length > 0 && (
                <span className="text-[11px] text-white/50">
                  {liveCatalog.length} live videos{liveExpandedAlias ? ` · "${liveExpandedAlias}"` : ""}
                </span>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runLiveSearch(liveQuery);
              }}
              className="flex gap-2"
            >
              <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl bg-black/30 border border-white/12">
                <Search size={14} className="text-white/50 shrink-0" />
                <input
                  value={liveQuery}
                  onChange={(e) => setLiveQuery(e.target.value)}
                  placeholder="Search live wallpapers (e.g. jjk, gojo, sukuna, solo leveling, cyberpunk, cars)..."
                  className="flex-1 bg-transparent outline-none text-[12.5px] text-white placeholder:text-white/40"
                />
                {liveQuery && (
                  <button
                    type="button"
                    onClick={() => setLiveQuery("")}
                    className="text-[11px] text-white/45 hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={liveSearching}
                style={{ backgroundColor: accent }}
                className="px-3.5 py-2 rounded-xl text-[12px] font-medium text-white flex items-center gap-1.5 cursor-pointer hover:brightness-110"
              >
                {liveSearching ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                Search Live
              </button>
            </form>

            {/* Quick Live Search Chips */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                "JJK",
                "Gojo",
                "Sukuna",
                "Solo Leveling",
                "Demon Slayer",
                "Cyberpunk",
                "Black Hole",
                "Cars",
                "Valorant",
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setLiveQuery(chip)}
                  className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors cursor-pointer ${
                    liveQuery.toLowerCase() === chip.toLowerCase()
                      ? "bg-white/20 border-white/30 text-white"
                      : "bg-white/6 hover:bg-white/14 border-white/10 text-white/75"
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>

            {liveCatalogNote && (
              <div className="text-[11.5px] text-amber-300/85 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3 py-2">
                {liveCatalogNote}
              </div>
            )}

            {liveSearching && liveCatalog.length === 0 ? (
              <div className="py-8 flex items-center justify-center gap-2 text-[12px] text-white/55">
                <Loader2 size={15} className="animate-spin" />
                Searching animated live wallpapers...
              </div>
            ) : liveCatalog.length > 0 ? (
              <div className="grid grid-cols-3 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
                {liveCatalog.map((item) => {
                  const busy = applyingId === `live-${item.id}`;
                  const isHover = hoveredLiveId === item.id;
                  return (
                    <div
                      key={item.id}
                      onMouseEnter={() => setHoveredLiveId(item.id)}
                      onMouseLeave={() => setHoveredLiveId((prev) => (prev === item.id ? null : prev))}
                      className="group relative rounded-xl overflow-hidden border border-white/12 bg-black/40 aspect-video"
                    >
                      {isHover ? (
                        <video
                          src={item.previewUrl}
                          poster={item.thumbUrl}
                          autoPlay
                          loop
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          src={item.thumbUrl}
                          alt={item.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      )}

                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[9.5px] font-semibold text-emerald-300 border border-emerald-400/30 flex items-center gap-1">
                        <Film size={9} />
                        {item.resolution}
                      </span>

                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-2 pt-6 flex items-end justify-between gap-1.5">
                        <div className="text-[11px] font-medium text-white truncate">
                          {item.title}
                        </div>
                        <button
                          disabled={busy}
                          onClick={() => handleDownloadAndPlayLive(item)}
                          style={{ backgroundColor: accent }}
                          className="px-2 py-1 rounded-lg text-[10px] font-semibold text-white shrink-0 flex items-center gap-1 cursor-pointer hover:brightness-110 shadow"
                        >
                          {busy ? (
                            <Loader2 size={10} className="animate-spin" />
                          ) : (
                            <Play size={10} />
                          )}
                          {busy ? "Loading" : "Play"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* 8 Built-In 60fps Animated Shaders */}
          <div>
            <div className="text-[12.5px] font-semibold mb-2">
              Built-In 60fps Animated Live Shaders (Zero Download)
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {LIVE_SHADERS.map((sh) => {
                const active =
                  config.wallpaper.liveEnabled &&
                  config.wallpaper.liveMode === "shader" &&
                  config.wallpaper.liveShader === sh.id;
                return (
                  <button
                    key={sh.id}
                    onClick={() => activateShader(sh.id)}
                    className={`rounded-2xl overflow-hidden border text-left transition-all cursor-pointer group ${
                      active
                        ? "border-sky-400 ring-1 ring-sky-400/60"
                        : "border-white/12 hover:border-white/30"
                    }`}
                  >
                    <div
                      style={{ background: sh.gradient }}
                      className="h-20 w-full relative flex items-end p-2.5"
                    >
                      {active && (
                        <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-emerald-500/85 text-[10px] font-semibold text-white flex items-center gap-1">
                          <Check size={10} /> Playing
                        </span>
                      )}
                      <div className="bg-black/45 backdrop-blur-sm px-2 py-0.5 rounded-lg text-[12px] font-semibold text-white">
                        {sh.name}
                      </div>
                    </div>
                    <div className="px-3 py-2 bg-black/30 text-[11px] text-white/60">
                      {sh.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Video / GIF Importer & Saved Live Videos */}
          <div className="glass-panel-subtle rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="text-[13px] font-semibold">My Custom Live Videos &amp; GIFs</div>
                <div className="text-[11px] text-white/48">
                  Upload any .mp4, .webm, or .gif (or paste a full local path for huge 4K videos).
                </div>
              </div>
              <button
                onClick={() => uploadVideoRef.current?.click()}
                style={{ backgroundColor: accent }}
                className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Upload size={12} /> Choose MP4 / WebM / GIF
              </button>
            </div>

            <form onSubmit={handleImportLiveVideoPath} className="flex items-center gap-2">
              <input
                type="text"
                value={localVideoPathInput}
                onChange={(e) => setLocalVideoPathInput(e.target.value)}
                placeholder='Paste path to local .mp4 / .webm / .gif (e.g. C:\Videos\gojo_4k.mp4)'
                className="flex-1 px-3 py-1.5 rounded-lg bg-white/8 border border-white/12 text-[12px] font-mono text-white outline-none"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-white/12 hover:bg-white/20 text-[12px] font-medium flex items-center gap-1 cursor-pointer"
              >
                <Plus size={13} /> Import Path
              </button>
            </form>

            {liveVideos.length > 0 && (
              <div className="space-y-1.5">
                {liveVideos.map((vid) => {
                  const isPlaying =
                    config.wallpaper.liveEnabled &&
                    config.wallpaper.liveMode === "video" &&
                    config.wallpaper.liveVideoPath === vid.path;
                  return (
                    <div
                      key={vid.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/6 border border-white/10"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate">{vid.name}</div>
                        <div className="text-[10.5px] text-white/45 font-mono">
                          .{vid.ext} · {vid.sizeMb.toFixed(1)} MB
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => activateSavedVideo(vid)}
                          style={{ backgroundColor: isPlaying ? "#10b981" : accent }}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-white flex items-center gap-1 cursor-pointer"
                        >
                          <Play size={10} /> {isPlaying ? "Playing" : "Play"}
                        </button>
                        <button
                          onClick={() => {
                            invoke("delete_saved_live_video_cmd", { path: vid.path })
                              .then(refreshSaved)
                              .catch(() => {});
                          }}
                          className="p-1.5 rounded-lg hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- SUB-TAB 2: MASSIVE SEARCHABLE PUBLIC IMAGE LIBRARY (WALLHAVEN + REDDIT) --- */}
      {subTab === "library" && (
        <div className="space-y-3">
          {/* Search Bar + Sort + Ratio */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runSearch(query, category, ratio, sort, 1, false);
            }}
            className="flex items-center gap-2"
          >
            <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl bg-white/8 border border-white/14 focus-within:border-white/35">
              {searching ? (
                <Loader2 size={15} className="text-sky-400 animate-spin shrink-0" />
              ) : (
                <Search size={15} className="text-white/50 shrink-0" />
              )}
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ANY anime, game, or theme (jjk, gojo, solo leveling, demon slayer, cyberpunk, space)..."
                className="w-full bg-transparent text-[12.5px] text-white placeholder-white/40 outline-none"
              />
            </div>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
              className="bg-white/10 border border-white/14 rounded-xl px-2.5 py-2 text-[11.5px] text-white outline-none cursor-pointer"
            >
              <option value="relevance" className="bg-zinc-900">Best Match</option>
              <option value="favorites" className="bg-zinc-900">Most Popular</option>
              <option value="toplist" className="bg-zinc-900">Top Rated (1Y)</option>
              <option value="date_added" className="bg-zinc-900">Newest</option>
              <option value="random" className="bg-zinc-900">Random</option>
            </select>

            <select
              value={ratio}
              onChange={(e) => setRatio(e.target.value as typeof ratio)}
              className="bg-white/10 border border-white/14 rounded-xl px-2.5 py-2 text-[11.5px] text-white outline-none cursor-pointer"
            >
              <option value="all" className="bg-zinc-900">All Ratios</option>
              <option value="ultrawide" className="bg-zinc-900">Ultrawide 21:9</option>
              <option value="16x9" className="bg-zinc-900">16:9 Widescreen</option>
            </select>

            <button
              type="submit"
              disabled={searching}
              style={{ backgroundColor: accent }}
              className="px-3 py-2 rounded-xl text-[12px] font-medium text-white flex items-center gap-1.5 cursor-pointer shrink-0 hover:brightness-110"
            >
              <RefreshCw size={13} className={searching ? "animate-spin" : ""} />
              Search
            </button>
          </form>

          {/* Quick Popular Anime / Gaming Chips */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10.5px] uppercase tracking-wider text-white/40 mr-1">
              Trending:
            </span>
            {QUICK_SEARCH_CHIPS.map((chip) => (
              <button
                key={chip}
                onClick={() => setQuery(chip)}
                className="px-2 py-0.5 rounded-lg bg-white/7 hover:bg-white/16 border border-white/10 text-[11px] text-white/80 cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategory(cat)}
                  style={
                    category === cat
                      ? { backgroundColor: `${accent}44`, borderColor: `${accent}88` }
                      : undefined
                  }
                  className={`px-2.5 py-1 rounded-full text-[11.5px] border cursor-pointer transition-colors ${
                    category === cat
                      ? "text-white font-medium"
                      : "bg-white/5 border-white/10 text-white/65 hover:bg-white/10"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="text-[11px] text-white/50">
              {totalResults > 0 ? `${totalResults.toLocaleString()} results` : ""} · {sourceLabel}
              {expandedAlias && (
                <span className="ml-1.5 text-sky-300">
                  (matched "{expandedAlias}")
                </span>
              )}
            </div>
          </div>

          {/* Wallpaper Grid */}
          <div className="grid grid-cols-3 gap-3">
            {publicItems.map((item) => {
              const isApplying = applyingId === item.id;
              return (
                <div
                  key={item.id}
                  className="group relative rounded-xl overflow-hidden bg-black/40 border border-white/12 aspect-video"
                >
                  <img
                    src={item.thumbUrl}
                    alt={item.title}
                    loading="lazy"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent opacity-85 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-2.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="px-1.5 py-0.5 rounded bg-black/60 border border-white/15 text-[10px] font-mono text-white/85">
                        {item.resolution}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-black/60 text-[9.5px] uppercase tracking-wider text-white/65">
                        {item.source}
                      </span>
                    </div>
                    <div className="flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-semibold text-white truncate">
                          {item.title}
                        </div>
                        <div className="text-[10px] text-white/55 truncate">
                          {item.category}
                        </div>
                      </div>
                      <button
                        onClick={() => handleApplyPublic(item)}
                        disabled={isApplying}
                        style={{ backgroundColor: accent }}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-white shrink-0 cursor-pointer hover:brightness-110 flex items-center gap-1 shadow"
                      >
                        {isApplying ? <Loader2 size={11} className="animate-spin" /> : "Apply"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination: Load More */}
          {hasMore && !searching && (
            <div className="flex justify-center pt-1">
              <button
                onClick={() => runSearch(query, category, ratio, sort, page + 1, true)}
                disabled={loadingMore}
                className="px-5 py-2 rounded-xl bg-white/10 hover:bg-white/18 border border-white/15 text-[12px] font-medium text-white flex items-center gap-2 cursor-pointer"
              >
                {loadingMore ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Loading Page {page + 1}...
                  </>
                ) : (
                  <>Load More Wallpapers (Page {page + 1})</>
                )}
              </button>
            </div>
          )}

          {publicItems.length === 0 && !searching && (
            <div className="glass-panel-subtle rounded-2xl p-8 text-center text-[12.5px] text-white/50">
              No wallpapers found for "{query}". Try a broader term or switch Aspect Ratio to "All Ratios".
            </div>
          )}
        </div>
      )}

      {/* --- SUB-TAB 3: MY SAVED STATIC WALLPAPERS + FIT / SLIDESHOW --- */}
      {subTab === "saved" && (
        <div className="space-y-3">
          <div className="glass-panel-subtle rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[12px] font-medium text-white/75 mr-1">Fit Mode:</span>
              {FIT_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() =>
                    saveConfig({
                      ...config,
                      wallpaper: { ...config.wallpaper, fitMode: m.id },
                    })
                  }
                  style={config.wallpaper.fitMode === m.id ? { backgroundColor: accent } : undefined}
                  className={`px-2.5 py-1 rounded-lg text-[11.5px] cursor-pointer transition-colors ${
                    config.wallpaper.fitMode === m.id
                      ? "text-white font-medium"
                      : "bg-white/8 text-white/65 hover:bg-white/14"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 text-[12px] text-white/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.wallpaper.slideshowEnabled}
                  onChange={(e) =>
                    saveConfig({
                      ...config,
                      wallpaper: { ...config.wallpaper, slideshowEnabled: e.target.checked },
                    })
                  }
                  className="accent-sky-400 cursor-pointer"
                />
                Auto-Rotate
              </label>
              {config.wallpaper.slideshowEnabled && (
                <select
                  value={config.wallpaper.slideshowIntervalMinutes}
                  onChange={(e) =>
                    saveConfig({
                      ...config,
                      wallpaper: {
                        ...config.wallpaper,
                        slideshowIntervalMinutes: Number(e.target.value),
                      },
                    })
                  }
                  className="bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-[11.5px] text-white outline-none"
                >
                  <option value={5}>Every 5 min</option>
                  <option value={15}>Every 15 min</option>
                  <option value={30}>Every 30 min</option>
                  <option value={60}>Every 1 hour</option>
                  <option value={180}>Every 3 hours</option>
                </select>
              )}
            </div>
          </div>

          {savedItems.length === 0 ? (
            <div className="glass-panel-subtle rounded-2xl p-8 text-center text-[12.5px] text-white/50">
              No saved static wallpapers yet. Upload an image or apply one from the Public Library!
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {savedItems.map((item) => {
                const isCurrent =
                  !config.wallpaper.liveEnabled && config.wallpaper.currentPath === item.path;
                const isFav = config.wallpaper.favorites.includes(item.path);
                return (
                  <div
                    key={item.id}
                    className={`group relative rounded-xl overflow-hidden bg-black/40 border aspect-video ${
                      isCurrent ? "border-sky-400 ring-1 ring-sky-400/60" : "border-white/12"
                    }`}
                  >
                    {item.previewDataUrl ? (
                      <img
                        src={item.previewDataUrl}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-white/30">
                        <ImageIcon size={24} />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30 p-2.5 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        {isCurrent ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/80 text-[10px] font-semibold flex items-center gap-1">
                            <Check size={10} /> Active
                          </span>
                        ) : (
                          <span />
                        )}
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => toggleFavorite(item.path)}
                            className={`p-1.5 rounded-lg bg-black/55 hover:bg-black/80 cursor-pointer ${
                              isFav ? "text-rose-400" : "text-white/60"
                            }`}
                            title="Favorite for Auto-Rotate"
                          >
                            <Heart size={12} fill={isFav ? "currentColor" : "none"} />
                          </button>
                          <button
                            onClick={() => {
                              invoke("delete_saved_wallpaper_cmd", { path: item.path })
                                .then(refreshSaved)
                                .catch(() => {});
                            }}
                            className="p-1.5 rounded-lg bg-black/55 hover:bg-rose-500/70 text-white/70 hover:text-white cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-white truncate">
                          {item.name}
                        </span>
                        <button
                          onClick={() => handleApplySaved(item)}
                          style={{ backgroundColor: accent }}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-white shrink-0 cursor-pointer"
                        >
                          Apply
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
