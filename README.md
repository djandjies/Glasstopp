# GlassTop

A lightweight, high-performance **macOS-inspired frosted-glass desktop shell & overlay for Windows 10 / 11**, built with **Tauri v2 (Rust + Win32)** and **React 19 + TypeScript + Tailwind CSS v4**.

## Features

- **Frosted Glass Menu Bar**
  - Floating or edge-docked top bar with native Windows `SHAppBarMessage` screen reservation.
  - Dedicated floating popups for the **Black Hole System Menu**, **Active App / Desktop Menu**, **File / Edit / View / Window**, and QoL tools.
  - Live system indicators: Wi-Fi, Battery, Volume / Sound Output switcher, Active Media pill, Clock, and customizable QoL pills.
- **Interactive Magnifying Dock**
  - Parabolic hover magnification, per-region click-through (`WS_EX_TRANSPARENT` / hit-rect sync), and bottom/left/right positioning.
  - Pin any installed app (via 1-click Pin Browser, Spotlight, right-click **Pin to Dock**, or drag-and-drop).
  - Full window controls: Focus, New Window, Minimize, Close App, Force Quit, custom icons, and live Recycle Bin badge.
- **Ultra-Fast Spotlight Search (`Alt+Space`)**
  - Sub-2ms instant search across installed apps, running windows, Windows Settings, live math calculator, and quick web searches.
- **4-Tab Control Center (`Controls` | `Audio` | `Music` | `Wi-Fi`)**
  - **Controls:** Wi-Fi, Bluetooth, Dark/Light Mode, Do Not Disturb, Display Brightness, Sound, and Now Playing mini-card.
  - **Audio:** Native Windows Sound Output Device switcher (speakers, monitors, headsets, virtual cables) + Master Volume & Volume Mixer shortcut.
  - **Music:** Full active music player with album artwork (GSMTC + HD fallback), live timeline, transport & seek controls, and quick launchers.
  - **Wi-Fi:** Live scan of available & saved networks with 1-click connect/disconnect.
- **Wallpaper Engine & Live Wallpapers**
  - **Public Library (1M+):** Search Wallhaven + Reddit with smart anime/gaming alias expansion, aspect-ratio/category filters, and pagination.
  - **Live Wallpapers:** Render 1080p/4K MP4/WebM/GIF videos or 8 built-in 60fps animated shaders behind desktop icons (Windows 10 & Windows 11 24H2/26H2 Raised Desktop), with an online live wallpaper search catalog and **0% GPU auto-pause in fullscreen games**.
- **Customization Studio & 23 QoL Addons**
  - 8 glass theme presets, blur/opacity/accent/typography tuning, Pomodoro timer, Stopwatch, Clipboard History, Quick Notes, Emoji Picker, Color Hex Picker, Window Opacity dimmer, Caffeine mode, Hide Desktop Icons, RAM Cleaner, and more.
- **Crash-Proof Taskbar Watchdog**
  - Native Windows process watchdog automatically restores the Windows taskbar and desktop icons in `<1ms` even if GlassTop is force-ended in Task Manager.

## Building from Source

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+)
- [Rust](https://rustup.rs/) (stable toolchain)
- WebView2 Runtime (pre-installed on Windows 10/11)

### Run in Development
```bash
npm install
npm run tauri dev
```

### Build Windows Installer (`.exe`)
```bash
npm run tauri build -- --bundles nsis
```
The compiled installer is generated at `src-tauri/target/release/bundle/nsis/`.
