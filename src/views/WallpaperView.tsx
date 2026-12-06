import React, { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useGlassConfig } from "../lib/useGlassConfig";

export const WallpaperView: React.FC = () => {
  const { config } = useGlassConfig();
  const [paused, setPaused] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const wp = config.wallpaper;
  const accent = config.glass.accentColor || "#60a5fa";

  useEffect(() => {
    const unlisten = listen<boolean>("wallpaper-paused", (e) => {
      setPaused(Boolean(e.payload));
    });
    return () => {
      unlisten.then((fn) => fn()).catch(() => {});
    };
  }, []);

  // Sync video playback state (pauses immediately when playing fullscreen games!)
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.playbackRate = Math.max(0.25, Math.min(2.0, wp.liveSpeed || 1));
    vid.muted = wp.liveMuted;
    vid.volume = Math.max(0, Math.min(1, wp.liveVolume || 0));
    if (paused || !wp.liveEnabled) {
      vid.pause();
    } else {
      vid.play().catch(() => {});
    }
  }, [paused, wp.liveEnabled, wp.liveSpeed, wp.liveMuted, wp.liveVolume, wp.liveVideoPath]);

  // Real-time 60fps procedural live wallpaper shader renderer
  useEffect(() => {
    if (!wp.liveEnabled || wp.liveMode !== "shader" || paused) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const w = canvas.clientWidth || window.innerWidth || 1920;
      const h = canvas.clientHeight || window.innerHeight || 1080;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resize();
    window.addEventListener("resize", resize);
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let rafId = 0;
    let time = 0;
    let lastTs = performance.now();
    const speed = Math.max(0.25, Math.min(2.0, wp.liveSpeed || 1));

    // Pre-generate particle pools
    const stars = Array.from({ length: 240 }, () => ({
      x: (Math.random() - 0.5) * 2000,
      y: (Math.random() - 0.5) * 1400,
      z: Math.random() * 1400 + 50,
      angle: Math.random() * Math.PI * 2,
      radius: 130 + Math.random() * 760,
      spd: 0.15 + Math.random() * 0.65,
      size: 0.8 + Math.random() * 2.1,
    }));

    const cols = Math.max(40, Math.floor(window.innerWidth / 22));
    const drops = Array.from({ length: cols }, () => Math.random() * -60);
    const glyphs = "アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEF";

    const petals = Array.from({ length: 75 }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      vx: 0.4 + Math.random() * 1.1,
      vy: 0.6 + Math.random() * 1.3,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.04,
      size: 6 + Math.random() * 10,
    }));

    const orbs = Array.from({ length: 7 }, (_, i) => ({
      phase: i * 1.1,
      rx: 0.25 + (i % 3) * 0.15,
      ry: 0.2 + ((i + 1) % 3) * 0.14,
      r: 220 + i * 45,
      hue: (205 + i * 38) % 360,
    }));

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000) * speed;
      lastTs = now;
      time += dt;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;

      if (wp.liveShader === "blackhole") {
        ctx.fillStyle = "rgba(3, 4, 10, 0.24)";
        ctx.fillRect(0, 0, w, h);

        // Orbiting relativistic starfield
        for (const s of stars) {
          s.angle += (s.spd * 22 / Math.max(120, s.radius)) * dt * 2.4;
          const sx = cx + Math.cos(s.angle) * s.radius * 1.35;
          const sy = cy + Math.sin(s.angle) * s.radius * 0.72;
          const alpha = Math.min(0.95, 0.2 + (1 - s.radius / 950) * 0.8);
          ctx.fillStyle = `rgba(210, 232, 255, ${alpha})`;
          ctx.beginPath();
          ctx.arc(sx, sy, s.size, 0, Math.PI * 2);
          ctx.fill();
        }

        // Tilted luminous accretion disk
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.26);
        for (let ring = 0; ring < 5; ring++) {
          const rx = 200 + ring * 55 + Math.sin(time * 1.4 + ring) * 8;
          const ry = 46 + ring * 13;
          const grad = ctx.createLinearGradient(-rx, 0, rx, 0);
          grad.addColorStop(0, "rgba(59, 130, 246, 0.04)");
          grad.addColorStop(0.25, "rgba(147, 197, 253, 0.45)");
          grad.addColorStop(0.5, "rgba(255, 237, 213, 0.82)");
          grad.addColorStop(0.75, `${accent}99`);
          grad.addColorStop(1, "rgba(59, 130, 246, 0.04)");
          ctx.strokeStyle = grad;
          ctx.lineWidth = 7 - ring * 1.1;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        // Outer gravitational lensing halo
        const halo = ctx.createRadialGradient(cx, cy, 88, cx, cy, 240);
        halo.addColorStop(0, "rgba(0,0,0,1)");
        halo.addColorStop(0.45, "rgba(186, 230, 253, 0.85)");
        halo.addColorStop(0.62, `${accent}55`);
        halo.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, 240, 0, Math.PI * 2);
        ctx.fill();

        // Pure black event horizon core
        ctx.fillStyle = "#010103";
        ctx.beginPath();
        ctx.arc(cx, cy, 108, 0, Math.PI * 2);
        ctx.fill();
      } else if (wp.liveShader === "cursed_energy") {
        // JJK-Inspired Hollow Purple + Infinite Void + Crimson Aura
        ctx.fillStyle = "rgba(6, 3, 14, 0.22)";
        ctx.fillRect(0, 0, w, h);

        // Swirling Hollow Purple + Red + Blue energy vortices
        const pulse = 1 + Math.sin(time * 2.2) * 0.08;
        const gPurple = ctx.createRadialGradient(cx, cy, 30, cx, cy, 360 * pulse);
        gPurple.addColorStop(0, "rgba(255, 255, 255, 0.92)");
        gPurple.addColorStop(0.18, "rgba(192, 132, 252, 0.9)");
        gPurple.addColorStop(0.45, "rgba(126, 34, 206, 0.55)");
        gPurple.addColorStop(0.75, "rgba(225, 29, 72, 0.22)");
        gPurple.addColorStop(1, "rgba(6, 3, 14, 0)");
        ctx.fillStyle = gPurple;
        ctx.beginPath();
        ctx.arc(cx, cy, 360 * pulse, 0, Math.PI * 2);
        ctx.fill();

        // Orbiting Lapse Blue & Reversal Red spheres merging
        const orbitR = 140 + Math.sin(time * 1.1) * 45;
        const bx = cx + Math.cos(time * 1.8) * orbitR;
        const by = cy + Math.sin(time * 1.8) * orbitR * 0.55;
        const rx = cx - Math.cos(time * 1.8) * orbitR;
        const ry = cy - Math.sin(time * 1.8) * orbitR * 0.55;

        const blueGlow = ctx.createRadialGradient(bx, by, 4, bx, by, 130);
        blueGlow.addColorStop(0, "rgba(224, 242, 254, 0.95)");
        blueGlow.addColorStop(0.35, "rgba(56, 189, 248, 0.7)");
        blueGlow.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = blueGlow;
        ctx.beginPath();
        ctx.arc(bx, by, 130, 0, Math.PI * 2);
        ctx.fill();

        const redGlow = ctx.createRadialGradient(rx, ry, 4, rx, ry, 130);
        redGlow.addColorStop(0, "rgba(255, 228, 230, 0.95)");
        redGlow.addColorStop(0.35, "rgba(244, 63, 94, 0.7)");
        redGlow.addColorStop(1, "rgba(244, 63, 94, 0)");
        ctx.fillStyle = redGlow;
        ctx.beginPath();
        ctx.arc(rx, ry, 130, 0, Math.PI * 2);
        ctx.fill();

        // Cursed energy embers drifting upward
        for (const s of stars) {
          s.angle += dt * s.spd * 1.5;
          const ex = ((s.x + w) % w) + Math.sin(time + s.angle) * 20;
          const ey = ((s.y - time * (45 + s.spd * 60)) % h + h) % h;
          ctx.fillStyle = s.size > 1.8 ? "rgba(216, 180, 254, 0.8)" : "rgba(244, 63, 94, 0.65)";
          ctx.beginPath();
          ctx.arc(ex, ey, s.size * 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (wp.liveShader === "matrix") {
        ctx.fillStyle = "rgba(4, 9, 8, 0.11)";
        ctx.fillRect(0, 0, w, h);
        ctx.font = "16px monospace";
        for (let i = 0; i < drops.length; i++) {
          const ch = glyphs[Math.floor(Math.random() * glyphs.length)];
          const x = i * 22;
          const y = drops[i] * 22;
          ctx.fillStyle = Math.random() > 0.92 ? "#ffffff" : accent;
          ctx.fillText(ch, x, y);
          drops[i] += 0.55 * speed;
          if (y > h && Math.random() > 0.975) {
            drops[i] = 0;
          }
        }
      } else if (wp.liveShader === "starfield") {
        ctx.fillStyle = "rgba(4, 6, 16, 0.25)";
        ctx.fillRect(0, 0, w, h);
        for (const s of stars) {
          s.z -= 420 * dt;
          if (s.z <= 12) {
            s.x = (Math.random() - 0.5) * 2000;
            s.y = (Math.random() - 0.5) * 1400;
            s.z = 1400;
          }
          const k = 380 / s.z;
          const px = cx + s.x * k;
          const py = cy + s.y * k;
          const pk = 380 / (s.z + 55);
          const lx = cx + s.x * pk;
          const ly = cy + s.y * pk;
          ctx.strokeStyle = `rgba(215, 235, 255, ${Math.min(1, 1.2 - s.z / 1400)})`;
          ctx.lineWidth = Math.max(0.8, (1 - s.z / 1400) * 3);
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(px, py);
          ctx.stroke();
        }
      } else if (wp.liveShader === "aurora") {
        ctx.fillStyle = "#040814";
        ctx.fillRect(0, 0, w, h);
        for (const s of stars.slice(0, 120)) {
          const sx = ((s.x + w) % w);
          const sy = ((s.y + h) % (h * 0.7));
          ctx.fillStyle = `rgba(255,255,255,${0.25 + 0.45 * Math.abs(Math.sin(time + s.angle))})`;
          ctx.fillRect(sx, sy, 1.6, 1.6);
        }
        const bands = [
          { yBase: h * 0.36, color: "rgba(52, 211, 153, 0.34)", amp: 65, freq: 0.0028, shift: 0.6 },
          { yBase: h * 0.44, color: "rgba(56, 189, 248, 0.28)", amp: 85, freq: 0.0021, shift: 1.9 },
          { yBase: h * 0.3, color: "rgba(167, 139, 250, 0.25)", amp: 55, freq: 0.0034, shift: 3.1 },
        ];
        for (const b of bands) {
          ctx.beginPath();
          ctx.moveTo(0, h);
          for (let x = 0; x <= w; x += 28) {
            const y =
              b.yBase +
              Math.sin(x * b.freq + time * 0.7 + b.shift) * b.amp +
              Math.cos(x * b.freq * 0.5 - time * 0.4) * 35;
            ctx.lineTo(x, y);
          }
          ctx.lineTo(w, h);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, b.yBase - 110, 0, h * 0.85);
          grad.addColorStop(0, "rgba(0,0,0,0)");
          grad.addColorStop(0.4, b.color);
          grad.addColorStop(1, "rgba(4,8,20,0)");
          ctx.fillStyle = grad;
          ctx.fill();
        }
      } else if (wp.liveShader === "synthwave") {
        const sky = ctx.createLinearGradient(0, 0, 0, h * 0.58);
        sky.addColorStop(0, "#090418");
        sky.addColorStop(0.65, "#230b38");
        sky.addColorStop(1, "#5c1449");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h);

        const horizon = h * 0.56;
        // Glowing retro sun
        const sunGrad = ctx.createLinearGradient(cx, horizon - 170, cx, horizon + 10);
        sunGrad.addColorStop(0, "#fde047");
        sunGrad.addColorStop(0.5, "#fb7185");
        sunGrad.addColorStop(1, "#a855f7");
        ctx.fillStyle = sunGrad;
        ctx.beginPath();
        ctx.arc(cx, horizon - 30, 145, 0, Math.PI * 2);
        ctx.fill();

        // Ground
        ctx.fillStyle = "#090415";
        ctx.fillRect(0, horizon, w, h - horizon);

        // Moving neon perspective grid
        ctx.strokeStyle = "rgba(232, 121, 249, 0.52)";
        ctx.lineWidth = 1.4;
        for (let i = -14; i <= 14; i++) {
          ctx.beginPath();
          ctx.moveTo(cx + i * 44, horizon);
          ctx.lineTo(cx + i * 240, h);
          ctx.stroke();
        }
        const offset = (time * 0.45) % 1;
        for (let j = 0; j < 14; j++) {
          const p = (j + offset) / 14;
          const y = horizon + Math.pow(p, 2.2) * (h - horizon);
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
      } else if (wp.liveShader === "plasma") {
        ctx.fillStyle = "#0b0c12";
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = "lighter";
        for (const o of orbs) {
          const ox = cx + Math.sin(time * 0.42 + o.phase) * w * o.rx;
          const oy = cy + Math.cos(time * 0.35 + o.phase * 1.3) * h * o.ry;
          const grad = ctx.createRadialGradient(ox, oy, 10, ox, oy, o.r);
          grad.addColorStop(0, `hsla(${(o.hue + time * 12) % 360}, 85%, 62%, 0.42)`);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(ox, oy, o.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = "source-over";
      } else if (wp.liveShader === "sakura") {
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, "#0b091a");
        bg.addColorStop(1, "#1e1129");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        for (const p of petals) {
          p.x += (p.vx + Math.sin(time + p.rot) * 0.4) * speed * 1.6;
          p.y += p.vy * speed * 1.5;
          p.rot += p.vrot * speed;
          if (p.x > w + 20) p.x = -20;
          if (p.y > h + 20) {
            p.y = -20;
            p.x = Math.random() * w;
          }
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = "rgba(251, 182, 206, 0.78)";
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.52, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      ro.disconnect();
    };
  }, [wp.liveEnabled, wp.liveMode, wp.liveShader, wp.liveSpeed, paused, accent]);

  const objectFit: React.CSSProperties["objectFit"] =
    wp.fitMode === "fit"
      ? "contain"
      : wp.fitMode === "stretch"
        ? "fill"
        : wp.fitMode === "center"
          ? "none"
          : "cover";

  const videoSrc =
    wp.liveMode === "video" && wp.liveVideoPath ? convertFileSrc(wp.liveVideoPath) : "";
  const isGif = wp.liveVideoPath.toLowerCase().endsWith(".gif");

  return (
    <div
      style={{ filter: `brightness(${wp.liveBrightness ?? 1})` }}
      className="w-screen h-screen bg-[#06060a] overflow-hidden relative select-none"
    >
      {wp.liveMode === "video" && videoSrc ? (
        isGif ? (
          <img
            src={videoSrc}
            alt=""
            style={{ objectFit }}
            className="w-full h-full"
          />
        ) : (
          <video
            key={videoSrc}
            ref={videoRef}
            src={videoSrc}
            autoPlay
            loop
            playsInline
            muted={wp.liveMuted}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              v.playbackRate = Math.max(0.25, Math.min(2.0, wp.liveSpeed || 1));
              v.muted = wp.liveMuted;
              v.volume = Math.max(0, Math.min(1, wp.liveVolume || 0));
              if (!paused && wp.liveEnabled) {
                v.play().catch(() => {});
              }
            }}
            style={{ objectFit }}
            className="w-full h-full"
          />
        )
      ) : (
        <canvas ref={canvasRef} className="w-full h-full block" />
      )}
    </div>
  );
};
