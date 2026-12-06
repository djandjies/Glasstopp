import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Wifi,
  WifiOff,
  Bluetooth,
  Moon,
  Sun,
  BellOff,
  Volume2,
  VolumeX,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Square,
  RotateCcw,
  RotateCw,
  Music,
  Sliders,
  ChevronRight,
  RefreshCw,
  Lock,
  Check,
  Loader2,
  Settings,
  ExternalLink,
  Disc3,
  Headphones,
  Monitor,
  Speaker,
  Cable,
  AudioLines,
} from "lucide-react";
import { AudioOutputDevice, MediaInfo, SystemStatus, WifiDetails, WifiNetwork } from "../types";
import { useGlassConfig } from "../lib/useGlassConfig";

function formatTime(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? "0" : ""}${rem}`;
}

export const ControlCenterView: React.FC = () => {
  const { config } = useGlassConfig();
  const [tab, setTab] = useState<"main" | "audio" | "music" | "wifi">("main");
  const [audioDevices, setAudioDevices] = useState<AudioOutputDevice[]>([]);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [switchingAudioId, setSwitchingAudioId] = useState<string | null>(null);
  const [audioMsg, setAudioMsg] = useState<string | null>(null);
  const [status, setStatus] = useState<SystemStatus>({
    volume: 60,
    muted: false,
    brightness: 80,
    battery_percent: null,
    battery_charging: true,
    wifi_enabled: true,
    bluetooth_enabled: true,
    dark_mode: true,
    dnd_enabled: false,
    cpu_percent: 0,
    ram_percent: 0,
    net_down_kbps: 0,
    net_up_kbps: 0,
  });
  const [media, setMedia] = useState<MediaInfo>({
    active: false,
    title: "Not Playing",
    artist: "",
    album: "",
    source_app: "",
    is_playing: false,
    position_secs: 0,
    duration_secs: 0,
    thumbnail_base64: null,
  });
  const [localPos, setLocalPos] = useState(0);
  const [wifi, setWifi] = useState<WifiDetails>({
    interfaceName: "Wi-Fi",
    enabled: true,
    connectedSsid: null,
    signal: 0,
    band: "",
    speedMbps: "",
    networks: [],
  });
  const [scanningWifi, setScanningWifi] = useState(false);
  const [connectingSsid, setConnectingSsid] = useState<string | null>(null);
  const [passwordPromptSsid, setPasswordPromptSsid] = useState<string | null>(null);
  const [passwordInput, setPasswordInput] = useState("");
  const [wifiMsg, setWifiMsg] = useState<string | null>(null);

  const brightnessTimerRef = useRef<number | null>(null);

  const refreshWifi = () => {
    setScanningWifi(true);
    invoke<WifiDetails>("get_wifi_details_cmd")
      .then((details) => {
        setWifi(details);
        setStatus((s) => ({ ...s, wifi_enabled: details.enabled }));
      })
      .catch(() => {})
      .finally(() => setScanningWifi(false));
  };

  const refreshMedia = () => {
    invoke<MediaInfo>("get_media_info_cmd")
      .then((m) => {
        setMedia(m);
        setLocalPos(m.position_secs);
      })
      .catch(() => {});
  };

  const refreshAudioDevices = () => {
    setLoadingAudio(true);
    invoke<AudioOutputDevice[]>("list_audio_output_devices_cmd")
      .then(setAudioDevices)
      .catch(() => {})
      .finally(() => setLoadingAudio(false));
  };

  const handleSelectAudioDevice = async (dev: AudioOutputDevice) => {
    setSwitchingAudioId(dev.id);
    setAudioMsg(null);
    try {
      await invoke("set_default_audio_device_cmd", { deviceId: dev.id });
      setAudioDevices((prev) =>
        prev.map((d) => ({ ...d, isDefault: d.id === dev.id }))
      );
      setAudioMsg(`Switched output to ${dev.name}`);
      // Sync master volume for the newly active output device
      invoke<SystemStatus>("get_system_status_cmd").then(setStatus).catch(() => {});
    } catch (err) {
      setAudioMsg(String(err));
    } finally {
      setSwitchingAudioId(null);
    }
  };

  const refreshAll = () => {
    invoke<SystemStatus>("get_system_status_cmd").then(setStatus).catch(() => {});
    refreshMedia();
    refreshWifi();
    refreshAudioDevices();
  };

  useEffect(() => {
    refreshAll();
    const unlistenSys = listen<SystemStatus>("system-status-updated", (e) => {
      setStatus((prev) => ({
        ...e.payload,
        brightness: prev.brightness,
        wifi_enabled: prev.wifi_enabled,
      }));
    });
    const unlistenOpenWifi = listen("cc-open-wifi", () => {
      setTab("wifi");
      refreshWifi();
    });
    const unlistenOpenMusic = listen("cc-open-music", () => {
      setTab("music");
      refreshMedia();
      refreshAudioDevices();
    });
    const unlistenOpenAudio = listen("cc-open-audio", () => {
      setTab("audio");
      refreshAudioDevices();
    });

    const mediaTimer = setInterval(refreshMedia, 3000);
    const onFocus = () => refreshAll();
    window.addEventListener("focus", onFocus);

    return () => {
      clearInterval(mediaTimer);
      window.removeEventListener("focus", onFocus);
      unlistenSys.then((fn) => fn()).catch(() => {});
      unlistenOpenWifi.then((fn) => fn()).catch(() => {});
      unlistenOpenMusic.then((fn) => fn()).catch(() => {});
      unlistenOpenAudio.then((fn) => fn()).catch(() => {});
    };
  }, []);

  // Smoothly tick music position every second while playing
  useEffect(() => {
    if (!media.active || !media.is_playing || media.duration_secs <= 0) return;
    const t = setInterval(() => {
      setLocalPos((p) => (p < media.duration_secs ? p + 1 : p));
    }, 1000);
    return () => clearInterval(t);
  }, [media.active, media.is_playing, media.duration_secs]);

  const commitBrightness = (val: number) => {
    if (brightnessTimerRef.current) {
      window.clearTimeout(brightnessTimerRef.current);
      brightnessTimerRef.current = null;
    }
    invoke("set_brightness_cmd", { percent: val }).catch(() => {});
  };

  const handleBrightnessChange = (val: number) => {
    setStatus((s) => ({ ...s, brightness: val }));
    if (brightnessTimerRef.current) {
      window.clearTimeout(brightnessTimerRef.current);
    }
    brightnessTimerRef.current = window.setTimeout(() => {
      invoke("set_brightness_cmd", { percent: val }).catch(() => {});
      brightnessTimerRef.current = null;
    }, 160);
  };

  const handleConnectWifi = async (net: WifiNetwork, pw?: string) => {
    const isSecured = !net.security.toLowerCase().includes("open");
    if (!net.saved && isSecured && pw === undefined) {
      setPasswordPromptSsid(net.ssid);
      setPasswordInput("");
      setWifiMsg(null);
      return;
    }

    setConnectingSsid(net.ssid);
    setPasswordPromptSsid(null);
    setWifiMsg(`Connecting to ${net.ssid}...`);
    try {
      await invoke<string>("connect_wifi_cmd", {
        ssid: net.ssid,
        password: pw ?? null,
      });
      setWifiMsg(`Connected to ${net.ssid}`);
      setTimeout(refreshWifi, 1200);
    } catch (err) {
      setWifiMsg(String(err));
    } finally {
      setConnectingSsid(null);
    }
  };

  const handleDisconnectWifi = async () => {
    setWifiMsg("Disconnecting...");
    try {
      await invoke("disconnect_wifi_cmd");
      setWifiMsg("Disconnected");
      setTimeout(refreshWifi, 800);
    } catch {
      setWifiMsg(null);
    }
  };

  const sendMedia = (action: string) => {
    invoke("media_control_cmd", { action })
      .then(() => {
        if (action === "seek_forward") setLocalPos((p) => p + 10);
        if (action === "seek_backward") setLocalPos((p) => Math.max(0, p - 10));
        setTimeout(refreshMedia, 350);
      })
      .catch(() => {});
  };

  const accent = config.glass.accentColor;

  const tileStyle = (active: boolean): React.CSSProperties =>
    active
      ? {
          backgroundColor: `${accent}33`,
          borderColor: `${accent}66`,
        }
      : {};

  const progressPct =
    media.duration_secs > 0
      ? Math.min(100, Math.round((localPos / media.duration_secs) * 100))
      : 0;

  const activeAudioDevice = audioDevices.find((d) => d.isDefault) || audioDevices[0] || null;

  const renderAudioIcon = (type: string) => {
    switch (type) {
      case "monitor":
        return <Monitor size={15} />;
      case "headset":
        return <Headphones size={15} />;
      case "virtual":
        return <Cable size={15} />;
      case "digital":
        return <AudioLines size={15} />;
      default:
        return <Speaker size={15} />;
    }
  };

  return (
    <div className="w-full h-full glass-surface-native rounded-2xl p-3 flex flex-col gap-2.5 text-white">
      {/* Top 4-Tab Switcher: Controls | Audio | Music | Wi-Fi */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-black/30 border border-white/10 shrink-0">
        {(
          [
            { id: "main", label: "Controls", icon: <Sliders size={11.5} /> },
            { id: "audio", label: "Audio", icon: <Volume2 size={11.5} /> },
            { id: "music", label: "Music", icon: <Music size={11.5} /> },
            { id: "wifi", label: "Wi-Fi", icon: <Wifi size={11.5} /> },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setTab(t.id);
              if (t.id === "wifi") refreshWifi();
              if (t.id === "music") refreshMedia();
              if (t.id === "audio") refreshAudioDevices();
            }}
            style={tab === t.id ? { backgroundColor: `${accent}44` } : undefined}
            className={`py-1.5 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
              tab === t.id ? "text-white shadow-sm" : "text-white/60 hover:text-white"
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* --- TAB: AUDIO OUTPUT DEVICE SWITCHER --- */}
      {tab === "audio" && (
        <div className="flex-1 flex flex-col gap-2.5 min-h-0">
          {/* Master Volume Card */}
          <div className="glass-panel-subtle rounded-2xl px-3.5 py-2.5 flex flex-col gap-1.5 shrink-0">
            <div className="flex items-center justify-between text-[12px]">
              <button
                onClick={() => {
                  invoke<boolean>("toggle_mute_cmd")
                    .then((muted) => setStatus((s) => ({ ...s, muted })))
                    .catch(() => {});
                }}
                className="font-semibold text-white/90 flex items-center gap-1.5 cursor-pointer hover:text-white"
              >
                {status.muted ? (
                  <VolumeX size={14} className="text-rose-400" />
                ) : (
                  <Volume2 size={14} style={{ color: accent }} />
                )}
                Master Volume
              </button>
              <span className="text-white/60 font-mono text-[11px]">
                {status.muted ? "Muted" : `${status.volume}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={status.muted ? 0 : status.volume}
              onChange={(e) => {
                const val = Number(e.target.value);
                setStatus((s) => ({ ...s, volume: val, muted: val === 0 }));
                invoke("set_volume_cmd", { percent: val }).catch(() => {});
              }}
              className="glass-slider"
            />
          </div>

          {/* Output Devices Header */}
          <div className="flex items-center justify-between px-1 shrink-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">
              Sound Output Device ({audioDevices.length})
            </span>
            <button
              onClick={refreshAudioDevices}
              className="px-2 py-0.5 rounded-lg bg-white/8 hover:bg-white/15 text-[10.5px] text-white/75 flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw size={10.5} className={loadingAudio ? "animate-spin" : ""} />
              Refresh
            </button>
          </div>

          {audioMsg && (
            <div className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 border border-sky-400/30 text-[11px] text-sky-200 truncate shrink-0">
              {audioMsg}
            </div>
          )}

          {/* Device List (Win11 Sound Output style) */}
          <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5 min-h-0">
            {loadingAudio && audioDevices.length === 0 ? (
              <div className="py-10 flex items-center justify-center gap-2 text-[12px] text-white/55">
                <Loader2 size={15} className="animate-spin" />
                Detecting audio devices...
              </div>
            ) : audioDevices.length === 0 ? (
              <div className="py-8 text-center text-[12px] text-white/45">
                No playback devices detected. Click Refresh.
              </div>
            ) : (
              audioDevices.map((dev) => {
                const busy = switchingAudioId === dev.id;
                return (
                  <button
                    key={dev.id}
                    disabled={busy}
                    onClick={() => handleSelectAudioDevice(dev)}
                    style={
                      dev.isDefault
                        ? { backgroundColor: `${accent}24`, borderColor: `${accent}66` }
                        : undefined
                    }
                    className={`relative w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-center gap-2.5 cursor-pointer ${
                      dev.isDefault
                        ? "text-white"
                        : "bg-white/5 hover:bg-white/10 border-white/8 text-white/80"
                    }`}
                  >
                    {dev.isDefault && (
                      <span
                        style={{ backgroundColor: accent }}
                        className="absolute left-1 top-2.5 bottom-2.5 w-1 rounded-full"
                      />
                    )}
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        dev.isDefault ? "bg-white/15 text-white" : "bg-white/8 text-white/65"
                      }`}
                    >
                      {busy ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        renderAudioIcon(dev.deviceType)
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] font-medium leading-snug line-clamp-2">
                        {dev.name}
                      </div>
                      {dev.isDefault && (
                        <div className="text-[10px] text-emerald-300 font-medium">Active Output</div>
                      )}
                    </div>
                    {dev.isDefault && <Check size={14} className="text-emerald-400 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {/* Quick Sound Settings & Volume Mixer Links */}
          <div className="grid grid-cols-2 gap-1.5 shrink-0 pt-1 border-t border-white/10">
            <button
              onClick={() => {
                invoke("launch_target", { target: "ms-settings:apps-volume" }).catch(() => {});
                invoke("hide_control_center").catch(() => {});
              }}
              className="py-1.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/10 text-[11px] font-medium text-white/85 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sliders size={11.5} />
              Volume Mixer
            </button>
            <button
              onClick={() => {
                invoke("launch_target", { target: "ms-settings:sound" }).catch(() => {});
                invoke("hide_control_center").catch(() => {});
              }}
              className="py-1.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/10 text-[11px] font-medium text-white/85 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Settings size={11.5} />
              More Sound Settings
            </button>
          </div>
        </div>
      )}

      {/* --- TAB 1: ACTIVE MUSIC PLAYER --- */}
      {tab === "music" && (
        <div className="flex-1 flex flex-col gap-2.5 min-h-0 overflow-y-auto">
          {/* Album Art + Glow Card */}
          <div className="relative glass-panel-subtle rounded-2xl p-3.5 flex flex-col items-center text-center overflow-hidden">
            {media.active && (
              <div
                style={{
                  background: `radial-gradient(circle at 50% 35%, ${accent}44, transparent 72%)`,
                }}
                className="pointer-events-none absolute inset-0"
              />
            )}

            <div className="w-full flex items-center justify-between mb-2 relative z-10">
              <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/12 text-[10px] font-medium text-white/80 flex items-center gap-1">
                <Disc3 size={11} className={media.is_playing ? "animate-spin" : ""} />
                {media.source_app || "No Source"}
              </span>
              {media.active && (
                <button
                  onClick={() => sendMedia("focus_app")}
                  className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-white/80 flex items-center gap-1 cursor-pointer"
                  title="Focus active music app"
                >
                  Open <ExternalLink size={10} />
                </button>
              )}
            </div>

            {/* Artwork */}
            <div className="relative z-10 w-28 h-28 rounded-2xl bg-black/40 border border-white/15 shadow-xl overflow-hidden flex items-center justify-center mb-2.5">
              {media.thumbnail_base64 ? (
                <img
                  src={media.thumbnail_base64}
                  alt=""
                  className="w-full h-full object-cover"
                />
              ) : (
                <Music size={38} className="text-white/30" />
              )}
            </div>

            {/* Animated Equalizer Bars */}
            {media.active && (
              <div className="relative z-10 flex items-end gap-1 h-3 mb-1.5">
                {[0.5, 1, 0.7, 0.9, 0.4].map((h, i) => (
                  <span
                    key={i}
                    style={{
                      backgroundColor: accent,
                      height: media.is_playing ? `${Math.round(h * 12)}px` : "3px",
                      animationDelay: `${i * 120}ms`,
                    }}
                    className={`w-1 rounded-full transition-all ${
                      media.is_playing ? "animate-pulse" : "opacity-40"
                    }`}
                  />
                ))}
              </div>
            )}

            {/* Track Metadata */}
            <div className="relative z-10 w-full px-1">
              <div className="text-[14px] font-semibold text-white truncate">
                {media.active ? media.title : "Nothing Playing"}
              </div>
              <div className="text-[11.5px] text-white/60 truncate">
                {media.active
                  ? [media.artist, media.album].filter(Boolean).join(" · ") || "Active Media"
                  : "Play music in Spotify, YouTube, or Apple Music"}
              </div>
            </div>

            {/* Timeline Progress Bar */}
            <div className="relative z-10 w-full mt-3">
              <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  style={{ width: `${progressPct}%`, backgroundColor: accent }}
                  className="h-full rounded-full transition-all duration-300"
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-white/45 mt-1">
                <span>{media.duration_secs > 0 ? formatTime(localPos) : "0:00"}</span>
                <span>{media.duration_secs > 0 ? formatTime(media.duration_secs) : "--:--"}</span>
              </div>
            </div>

            {/* Full Transport Controls */}
            <div className="relative z-10 flex items-center justify-center gap-2 mt-2">
              <button
                onClick={() => sendMedia("seek_backward")}
                className="w-8 h-8 rounded-full hover:bg-white/14 flex items-center justify-center text-white/75 cursor-pointer"
                title="Rewind 10s"
              >
                <RotateCcw size={14} />
              </button>
              <button
                onClick={() => sendMedia("previous")}
                className="w-9 h-9 rounded-full hover:bg-white/14 flex items-center justify-center text-white cursor-pointer"
                title="Previous Track"
              >
                <SkipBack size={16} />
              </button>
              <button
                onClick={() => sendMedia("play_pause")}
                style={{ backgroundColor: accent }}
                className="w-11 h-11 rounded-full hover:brightness-110 flex items-center justify-center text-white shadow-lg cursor-pointer"
                title="Play / Pause"
              >
                {media.is_playing ? <Pause size={19} /> : <Play size={19} className="ml-0.5" />}
              </button>
              <button
                onClick={() => sendMedia("next")}
                className="w-9 h-9 rounded-full hover:bg-white/14 flex items-center justify-center text-white cursor-pointer"
                title="Next Track"
              >
                <SkipForward size={16} />
              </button>
              <button
                onClick={() => sendMedia("seek_forward")}
                className="w-8 h-8 rounded-full hover:bg-white/14 flex items-center justify-center text-white/75 cursor-pointer"
                title="Forward 10s"
              >
                <RotateCw size={14} />
              </button>
              <button
                onClick={() => sendMedia("stop")}
                className="w-7 h-7 rounded-full hover:bg-rose-500/25 flex items-center justify-center text-white/60 hover:text-rose-300 cursor-pointer"
                title="Stop"
              >
                <Square size={11} />
              </button>
            </div>
          </div>

          {/* Dedicated Music Volume Slider + Quick Output Switch */}
          <div className="glass-panel-subtle rounded-xl px-3 py-2 flex flex-col gap-1.5">
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => {
                  invoke<boolean>("toggle_mute_cmd")
                    .then((muted) => setStatus((s) => ({ ...s, muted })))
                    .catch(() => {});
                }}
                className="text-white/75 hover:text-white cursor-pointer"
              >
                {status.muted ? <VolumeX size={14} className="text-rose-400" /> : <Volume2 size={14} />}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={status.muted ? 0 : status.volume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setStatus((s) => ({ ...s, volume: val, muted: val === 0 }));
                  invoke("set_volume_cmd", { percent: val }).catch(() => {});
                }}
                className="glass-slider"
              />
              <span className="text-[10.5px] font-mono text-white/55 w-8 text-right">
                {status.muted ? "Mute" : `${status.volume}%`}
              </span>
            </div>
            <button
              onClick={() => {
                setTab("audio");
                refreshAudioDevices();
              }}
              className="flex items-center justify-between text-[10.5px] text-white/60 hover:text-white pt-1 border-t border-white/8 cursor-pointer"
            >
              <span className="truncate flex items-center gap-1.5">
                {renderAudioIcon(activeAudioDevice?.deviceType || "speakers")}
                <span className="truncate">{activeAudioDevice?.name || "Select Audio Output"}</span>
              </span>
              <span className="shrink-0 text-sky-300 flex items-center gap-0.5 ml-2">
                Output <ChevronRight size={11} />
              </span>
            </button>
          </div>

          {/* Quick Music App Launchers */}
          <div className="grid grid-cols-3 gap-1.5 mt-auto">
            {[
              { label: "Spotify", url: "https://open.spotify.com" },
              { label: "YT Music", url: "https://music.youtube.com" },
              { label: "SoundCloud", url: "https://soundcloud.com" },
            ].map((app) => (
              <button
                key={app.label}
                onClick={() => invoke("launch_target", { target: app.url }).catch(() => {})}
                className="py-1.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/10 text-[11px] font-medium text-white/80 cursor-pointer"
              >
                {app.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* --- TAB 2: WI-FI QUICK MENU --- */}
      {tab === "wifi" && (
        <div className="flex-1 flex flex-col gap-2 min-h-0">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] uppercase tracking-wider text-white/50">
              {wifi.interfaceName}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={refreshWifi}
                disabled={scanningWifi}
                className="p-1 rounded-lg hover:bg-white/12 text-white/75 cursor-pointer"
                title="Refresh networks"
              >
                <RefreshCw size={13} className={scanningWifi ? "animate-spin" : ""} />
              </button>
              <button
                onClick={() => {
                  invoke("launch_target", { target: "ms-settings:network-wifi" }).catch(() => {});
                  invoke("hide_control_center").catch(() => {});
                }}
                className="p-1 rounded-lg hover:bg-white/12 text-white/75 cursor-pointer"
                title="Windows Wi-Fi Settings"
              >
                <Settings size={13} />
              </button>
            </div>
          </div>

          {wifi.connectedSsid ? (
            <div
              style={tileStyle(true)}
              className="glass-panel-subtle rounded-xl p-2.5 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  style={{ backgroundColor: accent }}
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-white"
                >
                  <Wifi size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-white truncate flex items-center gap-1">
                    {wifi.connectedSsid}
                    <Check size={12} className="text-emerald-400 shrink-0" />
                  </div>
                  <div className="text-[10.5px] text-white/60 truncate">
                    {wifi.signal}%{wifi.band ? ` · ${wifi.band}` : ""}
                    {wifi.speedMbps ? ` · ${wifi.speedMbps}` : ""}
                  </div>
                </div>
              </div>
              <button
                onClick={handleDisconnectWifi}
                className="px-2 py-1 rounded-lg bg-white/12 hover:bg-rose-500/35 text-[11px] font-medium text-white/90 shrink-0 cursor-pointer"
              >
                Disconnect
              </button>
            </div>
          ) : (
            <div className="glass-panel-subtle rounded-xl px-3 py-2 flex items-center gap-2 text-[12px] text-white/60">
              <WifiOff size={14} />
              <span>Not connected</span>
            </div>
          )}

          {passwordPromptSsid && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const net = wifi.networks.find((n) => n.ssid === passwordPromptSsid);
                if (net) handleConnectWifi(net, passwordInput);
              }}
              className="glass-panel-subtle rounded-xl p-2.5 space-y-1.5 border border-white/20"
            >
              <div className="text-[11px] font-medium text-white/85">
                Password for <strong>{passwordPromptSsid}</strong>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="password"
                  autoFocus
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter password..."
                  className="flex-1 px-2 py-1 rounded-lg bg-black/35 border border-white/15 text-[12px] text-white outline-none"
                />
                <button
                  type="submit"
                  style={{ backgroundColor: accent }}
                  className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium text-white cursor-pointer"
                >
                  Join
                </button>
              </div>
            </form>
          )}

          {wifiMsg && <div className="px-1 text-[11px] text-sky-300 truncate">{wifiMsg}</div>}

          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
            {wifi.networks.length === 0 ? (
              <div className="py-8 text-center text-[12px] text-white/45">
                {scanningWifi ? "Scanning Wi-Fi networks..." : "No networks found"}
              </div>
            ) : (
              wifi.networks.map((net) => {
                const isBusy = connectingSsid === net.ssid;
                const isSecured = !net.security.toLowerCase().includes("open");
                return (
                  <button
                    key={net.ssid}
                    disabled={net.connected || isBusy}
                    onClick={() => handleConnectWifi(net)}
                    className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors ${
                      net.connected
                        ? "bg-white/10 border border-white/15 cursor-default"
                        : "hover:bg-white/12 border border-transparent cursor-pointer"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Wifi
                        size={14}
                        className={
                          net.connected
                            ? "text-sky-400 shrink-0"
                            : net.signal > 0
                              ? "text-white/80 shrink-0"
                              : "text-white/35 shrink-0"
                        }
                      />
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium text-white truncate">
                          {net.ssid}
                        </div>
                        <div className="text-[10px] text-white/45 truncate">
                          {net.connected
                            ? "Connected"
                            : net.signal > 0
                              ? `${net.signal}% · ${net.security}`
                              : "Saved profile"}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {net.saved && !net.connected && (
                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9.5px] text-white/65">
                          Saved
                        </span>
                      )}
                      {isSecured && <Lock size={11} className="text-white/45" />}
                      {isBusy && <Loader2 size={12} className="animate-spin text-sky-400" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* --- TAB 3: MAIN CONTROLS --- */}
      {tab === "main" && (
        <div className="flex-1 flex flex-col gap-2.5 min-h-0 overflow-y-auto pr-0.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => {
                setTab("wifi");
                refreshWifi();
              }}
              style={tileStyle(status.wifi_enabled)}
              className="glass-panel-subtle rounded-2xl p-2.5 flex items-center justify-between gap-2 text-left transition-all cursor-pointer hover:bg-white/12"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  style={status.wifi_enabled ? { backgroundColor: accent } : undefined}
                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                    status.wifi_enabled ? "text-white" : "bg-white/12 text-white/70"
                  }`}
                >
                  <Wifi size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold">Wi-Fi</div>
                  <div className="text-[10.5px] text-white/55 truncate">
                    {wifi.connectedSsid || (status.wifi_enabled ? "Available" : "Off")}
                  </div>
                </div>
              </div>
              <ChevronRight size={13} className="text-white/45 shrink-0" />
            </button>

            <button
              onClick={() => {
                invoke<boolean>("toggle_radio_cmd", { kind: "bluetooth" }).catch(() => {});
                invoke("hide_control_center").catch(() => {});
              }}
              style={tileStyle(status.bluetooth_enabled)}
              className="glass-panel-subtle rounded-2xl p-2.5 flex items-center justify-between gap-2 text-left transition-all cursor-pointer hover:bg-white/12"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  style={status.bluetooth_enabled ? { backgroundColor: accent } : undefined}
                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                    status.bluetooth_enabled ? "text-white" : "bg-white/12 text-white/70"
                  }`}
                >
                  <Bluetooth size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold">Bluetooth</div>
                  <div className="text-[10.5px] text-white/55">Devices</div>
                </div>
              </div>
              <ChevronRight size={13} className="text-white/45 shrink-0" />
            </button>

            <button
              onClick={() => {
                const next = !status.dark_mode;
                setStatus((s) => ({ ...s, dark_mode: next }));
                invoke<boolean>("set_dark_mode_cmd", { dark: next }).catch(() => {});
              }}
              style={tileStyle(status.dark_mode)}
              className="glass-panel-subtle rounded-2xl p-2.5 flex items-center gap-2.5 text-left transition-all cursor-pointer hover:bg-white/10"
            >
              <div
                style={status.dark_mode ? { backgroundColor: accent } : undefined}
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  status.dark_mode ? "text-white" : "bg-white/12 text-white/70"
                }`}
              >
                {status.dark_mode ? <Moon size={14} /> : <Sun size={14} />}
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold">Appearance</div>
                <div className="text-[10.5px] text-white/55">
                  {status.dark_mode ? "Dark Mode" : "Light Mode"}
                </div>
              </div>
            </button>

            <button
              onClick={() => {
                invoke<boolean>("toggle_dnd_cmd")
                  .then((on) => setStatus((s) => ({ ...s, dnd_enabled: on })))
                  .catch(() => {});
              }}
              style={tileStyle(status.dnd_enabled)}
              className="glass-panel-subtle rounded-2xl p-2.5 flex items-center gap-2.5 text-left transition-all cursor-pointer hover:bg-white/10"
            >
              <div
                style={status.dnd_enabled ? { backgroundColor: "#8b5cf6" } : undefined}
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  status.dnd_enabled ? "text-white" : "bg-white/12 text-white/70"
                }`}
              >
                <BellOff size={14} />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold">Focus</div>
                <div className="text-[10.5px] text-white/55">
                  {status.dnd_enabled ? "Do Not Disturb" : "Off"}
                </div>
              </div>
            </button>
          </div>

          {/* Display Brightness */}
          <div className="glass-panel-subtle rounded-2xl px-3.5 py-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold text-white/85 flex items-center gap-1.5">
                <Sun size={13} className="text-amber-300" />
                Display
              </span>
              <span className="text-white/55 font-mono text-[11px]">{status.brightness}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={status.brightness}
              onChange={(e) => handleBrightnessChange(Number(e.target.value))}
              onPointerUp={(e) => commitBrightness(Number((e.target as HTMLInputElement).value))}
              className="glass-slider"
            />
          </div>

          {/* Sound + Output Device Selector */}
          <div className="glass-panel-subtle rounded-2xl px-3.5 py-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <button
                onClick={() => {
                  invoke<boolean>("toggle_mute_cmd")
                    .then((muted) => setStatus((s) => ({ ...s, muted })))
                    .catch(() => {});
                }}
                className="font-semibold text-white/85 flex items-center gap-1.5 cursor-pointer hover:text-white"
              >
                {status.muted ? (
                  <VolumeX size={13} className="text-rose-400" />
                ) : (
                  <Volume2 size={13} className="text-sky-300" />
                )}
                Sound
              </button>
              <div className="flex items-center gap-2">
                <span className="text-white/55 font-mono text-[11px]">
                  {status.muted ? "Muted" : `${status.volume}%`}
                </span>
                <button
                  onClick={() => {
                    setTab("audio");
                    refreshAudioDevices();
                  }}
                  className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-white/80 flex items-center gap-0.5 cursor-pointer"
                  title="Switch Sound Output Device"
                >
                  Output <ChevronRight size={10} />
                </button>
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={status.muted ? 0 : status.volume}
              onChange={(e) => {
                const val = Number(e.target.value);
                setStatus((s) => ({ ...s, volume: val, muted: val === 0 }));
                invoke("set_volume_cmd", { percent: val }).catch(() => {});
              }}
              className="glass-slider"
            />
            {activeAudioDevice && (
              <button
                onClick={() => {
                  setTab("audio");
                  refreshAudioDevices();
                }}
                className="text-[10.5px] text-white/50 hover:text-white/85 truncate text-left cursor-pointer"
              >
                Output: {activeAudioDevice.name}
              </button>
            )}
          </div>

          {/* Clickable Now Playing Mini Card → Opens Full Music Tab */}
          <div
            onClick={() => {
              setTab("music");
              refreshMedia();
            }}
            className="glass-panel-subtle hover:bg-white/10 rounded-2xl p-2.5 flex items-center gap-2.5 cursor-pointer transition-colors"
          >
            <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
              {media.thumbnail_base64 ? (
                <img src={media.thumbnail_base64} alt="" className="w-full h-full object-cover" />
              ) : (
                <Music size={18} className="text-white/45" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[12px] font-semibold text-white truncate">
                {media.active ? media.title : "Not Playing"}
              </div>
              <div className="text-[10.5px] text-white/50 truncate">
                {media.active ? media.artist || media.source_app : "Tap for Music Tab"}
              </div>
            </div>
            <div
              className="flex items-center gap-0.5 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => sendMedia("previous")}
                className="w-7 h-7 rounded-full hover:bg-white/14 flex items-center justify-center cursor-pointer"
              >
                <SkipBack size={13} />
              </button>
              <button
                onClick={() => sendMedia("play_pause")}
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                {media.is_playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
              </button>
              <button
                onClick={() => sendMedia("next")}
                className="w-7 h-7 rounded-full hover:bg-white/14 flex items-center justify-center cursor-pointer"
              >
                <SkipForward size={13} />
              </button>
            </div>
          </div>

          <button
            onClick={() => {
              invoke("hide_control_center").catch(() => {});
              invoke("open_studio").catch(() => {});
            }}
            className="mt-auto w-full py-2 rounded-xl bg-white/8 hover:bg-white/14 border border-white/10 text-[12px] font-medium text-white/80 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Sliders size={13} />
            Open GlassTop Studio
          </button>
        </div>
      )}
    </div>
  );
};
