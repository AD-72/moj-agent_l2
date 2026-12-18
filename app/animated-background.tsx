"use client";

import { useEffect, useRef } from "react";

interface NodePoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  accent: boolean;
}

interface PulseEdge {
  a: number;
  b: number;
  t: number;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

function parseCssColor(raw: string, fallback: RgbColor): RgbColor {
  const value = raw.trim();
  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      const r = Number.parseInt(hex[0] + hex[0], 16);
      const g = Number.parseInt(hex[1] + hex[1], 16);
      const b = Number.parseInt(hex[2] + hex[2], 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return { r, g, b };
    }
    if (hex.length >= 6) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return { r, g, b };
    }
  }
  const rgbMatch = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return {
      r: Number.parseInt(rgbMatch[1], 10),
      g: Number.parseInt(rgbMatch[2], 10),
      b: Number.parseInt(rgbMatch[3], 10),
    };
  }
  return fallback;
}

function rgba(c: RgbColor, alpha: number): string {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha.toFixed(3)})`;
}

function readPaletteColors(): { primary: RgbColor; accent: RgbColor; isDark: boolean } {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  const themeAttr = root.dataset.theme;
  const isDark =
    themeAttr === "dark" ||
    (themeAttr !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  const primary = parseCssColor(computed.getPropertyValue("--primary"), {
    r: 30,
    g: 58,
    b: 138,
  });
  const accent = parseCssColor(computed.getPropertyValue("--accent"), {
    r: 180,
    g: 83,
    b: 9,
  });

  return { primary, accent, isDark };
}

// Opcja 3: „Konstelacje Wiedzy” — żywa sieć węzłów, impulsów świetlnych i pierścieni orbitalnych
// zsynchronizowana z aktualną paletą kolorystyczną i trybem jasnym/ciemnym.
export default function AnimatedBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let nodes: NodePoint[] = [];
    let pulses: PulseEdge[] = [];
    let lastPulseAt = 0;
    let ringAngle = 0;
    let rafId = 0;
    let palette = readPaletteColors();

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const MAX_DIST = 160;

    function buildNodes() {
      const targetCount = Math.min(68, Math.max(32, Math.round((width * height) / 22_000)));
      nodes = Array.from({ length: targetCount }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.42,
        vy: (Math.random() - 0.5) * 0.42,
        r: i % 6 === 0 ? 4.2 : i % 3 === 0 ? 3.2 : 2.3,
        accent: i % 4 === 0,
      }));
    }

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (nodes.length === 0) {
        buildNodes();
      } else {
        for (const n of nodes) {
          n.x = Math.min(width - 8, Math.max(8, n.x));
          n.y = Math.min(height - 8, Math.max(8, n.y));
        }
      }
    }

    function drawOrbitalRings(cx: number, cy: number, outerR: number, innerR: number, reverse = false) {
      const dir = reverse ? -1 : 1;
      ctx!.save();
      ctx!.translate(cx, cy);
      ctx!.rotate(ringAngle * dir);
      ctx!.strokeStyle = rgba(palette.primary, palette.isDark ? 0.2 : 0.14);
      ctx!.lineWidth = 1.4;
      ctx!.setLineDash([7, 9]);
      ctx!.beginPath();
      ctx!.arc(0, 0, outerR, 0, Math.PI * 2);
      ctx!.stroke();

      ctx!.setLineDash([]);
      ctx!.strokeStyle = rgba(palette.accent, palette.isDark ? 0.24 : 0.17);
      ctx!.beginPath();
      ctx!.arc(0, 0, innerR, 0, Math.PI * 2);
      ctx!.stroke();
      ctx!.restore();
    }

    function drawFrame(now: number) {
      ctx!.clearRect(0, 0, width, height);

      if (!reducedMotion) {
        ringAngle += 0.0018;
      }

      // Dwa delikatne pierścienie geometryczne w otwartych narożnikach ekranu
      drawOrbitalRings(width * 0.84, height * 0.22, 110, 74, false);
      drawOrbitalRings(width * 0.26, height * 0.78, 86, 56, true);

      // Ruch węzłów
      if (!reducedMotion) {
        for (const n of nodes) {
          n.x += n.vx;
          n.y += n.vy;
          if (n.x < 8 || n.x > width - 8) n.vx *= -1;
          if (n.y < 8 || n.y > height - 8) n.vy *= -1;
        }
      }

      // Połączenia między bliskimi węzłami
      const activePairs: Array<[number, number]> = [];
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const dist = Math.hypot(dx, dy);
          if (dist < MAX_DIST) {
            const strength = 1 - dist / MAX_DIST;
            const hasAccent = nodes[i].accent || nodes[j].accent;
            const lineAlpha = strength * (palette.isDark ? 0.48 : 0.34);
            ctx!.strokeStyle = rgba(
              hasAccent ? palette.accent : palette.primary,
              hasAccent ? lineAlpha * 0.85 : lineAlpha,
            );
            ctx!.lineWidth = 1.2;
            ctx!.beginPath();
            ctx!.moveTo(nodes[i].x, nodes[i].y);
            ctx!.lineTo(nodes[j].x, nodes[j].y);
            ctx!.stroke();
            if (activePairs.length < 40) activePairs.push([i, j]);
          }
        }
      }

      // Wędrujące złote impulsy światła wzdłuż połączeń
      if (!reducedMotion && activePairs.length > 0 && now - lastPulseAt > 550) {
        lastPulseAt = now;
        const [a, b] = activePairs[Math.floor(Math.random() * activePairs.length)];
        pulses.push({ a, b, t: 0 });
      }

      for (let p = pulses.length - 1; p >= 0; p -= 1) {
        const pulse = pulses[p];
        pulse.t += 0.028;
        if (pulse.t >= 1) {
          pulses.splice(p, 1);
          continue;
        }
        const na = nodes[pulse.a];
        const nb = nodes[pulse.b];
        if (!na || !nb) continue;
        const px = na.x + (nb.x - na.x) * pulse.t;
        const py = na.y + (nb.y - na.y) * pulse.t;

        ctx!.fillStyle = rgba(palette.accent, palette.isDark ? 0.28 : 0.22);
        ctx!.beginPath();
        ctx!.arc(px, py, 7.5, 0, Math.PI * 2);
        ctx!.fill();

        ctx!.fillStyle = rgba(palette.accent, 0.92);
        ctx!.beginPath();
        ctx!.arc(px, py, 3, 0, Math.PI * 2);
        ctx!.fill();
      }

      // Węzły wiedzy
      for (const node of nodes) {
        ctx!.fillStyle = rgba(
          node.accent ? palette.accent : palette.primary,
          node.accent
            ? palette.isDark
              ? 0.78
              : 0.65
            : palette.isDark
              ? 0.72
              : 0.56,
        );
        ctx!.beginPath();
        ctx!.arc(node.x, node.y, node.r, 0, Math.PI * 2);
        ctx!.fill();
      }
    }

    function loop(now: number) {
      drawFrame(now);
      if (!reducedMotion && !document.hidden) {
        rafId = requestAnimationFrame(loop);
      }
    }

    function start() {
      cancelAnimationFrame(rafId);
      if (reducedMotion) {
        drawFrame(performance.now());
      } else if (!document.hidden) {
        rafId = requestAnimationFrame(loop);
      }
    }

    const syncPalette = () => {
      palette = readPaletteColors();
      if (reducedMotion) drawFrame(performance.now());
    };

    const observer = new MutationObserver(syncPalette);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-palette"],
    });

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    mediaQuery.addEventListener("change", syncPalette);

    const handleVisibility = () => {
      if (!document.hidden && !reducedMotion) {
        start();
      } else {
        cancelAnimationFrame(rafId);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    window.addEventListener("resize", resize);
    resize();
    start();

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      mediaQuery.removeEventListener("change", syncPalette);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div className="edu-bg" aria-hidden="true">
      <div className="edu-bg-orb edu-bg-orb-1" />
      <div className="edu-bg-orb edu-bg-orb-2" />
      <canvas ref={canvasRef} className="edu-bg-canvas" />
    </div>
  );
}
