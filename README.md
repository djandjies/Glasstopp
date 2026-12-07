# GlassTop

A macOS-style frosted glass desktop overlay for Windows 10 and 11, built with Tauri v2, Rust, and React.

It gives you a clean top menu bar, a magnifying dock, Spotlight search, a Control Center, and a built-in live wallpaper engine without feeling heavy on your PC.

## Download

Grab the latest Windows installer (`GlassTop_*_x64-setup.exe`) from the [Releases](https://github.com/djandjies/glasstopp/releases) page and run it.

Requires Windows 10 or 11 (64-bit).

## What's in it

### Menu Bar
- Floating or edge-docked top bar that reserves screen space so maximized windows don't go behind it
- Working app and system dropdowns (active window controls, File/Edit/View/Window, power menu)
- Live status icons and optional mini widgets (Wi-Fi, battery, volume, now playing, weather, crypto, clock, Pomodoro, notes, clipboard history, and more)

### Dock
- Smooth hover magnification, bottom/left/right placement, and auto-hide support
- Pin any installed app from the pin browser, Spotlight, right-click menu, or drag and drop
- Window controls right from the dock (focus, new window, minimize, close, force quit) plus a live Recycle Bin icon

### Control Center
- Quick toggles for Wi-Fi, Bluetooth, Dark/Light mode, Focus (Do Not Disturb), screen brightness, and volume
- Audio tab with a Windows output device switcher (speakers, headset, monitor, etc.) and a 5-channel ambient sound mixer (rain, wind, fireplace, etc.)
- Music tab with album art, timeline, and playback controls for whatever is playing on your PC
- Built-in Wi-Fi scanner and quick connect

### Spotlight (`Alt+Space`)
- Fast search across installed apps, open windows, and Windows settings
- Built-in calculator, quick web search, and system actions

### Live Wallpapers & Desktop Widgets
- 18 built-in 60fps shaders plus support for custom MP4/WebM/GIF videos rendered behind your desktop icons
- Searchable static and live wallpaper library right inside GlassTop Studio
- Optional desktop overlays (clock, music player, weather, system stats)
- Automatically pauses when you're in a fullscreen game or video

### Studio & Safety
- GlassTop Studio lets you tweak themes, blur, opacity, accents, widgets, shortcuts, and save profile snapshots
- Works cleanly across 100% to 200% Windows display scaling and auto-adjusts when you switch monitors
- Runs a detached watchdog in the background so your Windows taskbar and desktop icons always restore if GlassTop exits or gets closed in Task Manager

## Building from source

You'll need:
- [Node.js](https://nodejs.org/) (v18+)
- [Rust](https://rustup.rs/) (stable)
- WebView2 Runtime (already included on Windows 10/11)

Run in dev mode:
```bash
npm install
npm run tauri dev
```

Build the Windows installer:
```bash
npm run tauri build -- --bundles nsis
```

The `.exe` installer will show up in `src-tauri/target/release/bundle/nsis/`.
